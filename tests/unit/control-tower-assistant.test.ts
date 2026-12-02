import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  mobilityAction,
  relevantIncidentNotice,
  respondToMobility,
} from "@/lib/agent/mobility-assistant";
import { readJourneyContext } from "@/lib/mobility/conversation-types";
import {
  planIntermodal,
  planOperationalIntermodal,
} from "@/lib/mobility/intermodal";
import type { Incident } from "@/lib/mobility/store";

const reads = vi.hoisted(() => ({
  networkStatus: vi.fn(),
  readPublishedIncident: vi.fn(),
}));
vi.mock("@/lib/mobility/store", () => reads);

const timestamp = "2026-12-02T10:00:00.000Z";
const original: Incident = {
  id: 48,
  line: "T3",
  station: "t3-dar-attouzani",
  endStation: "t3-bd-mohammed-vi",
  category: "operations",
  severity: "major",
  effect: "segment-closure",
  active: true,
  source: "simulation",
  published: true,
  title: "Fermeture de test",
  description: "Consulter la correspondance proposée.",
  expiresAt: null,
  updatedAt: timestamp,
  createdAt: timestamp,
  resolvedAt: null,
  revision: 1,
};
const other: Incident = {
  ...original,
  id: 49,
  line: "T1",
  station: "t1-sidi-moumen",
  endStation: null,
  effect: "station-closure",
  title: "Arrêt T1 de test",
};
const context = readJourneyContext(null);

function snapshot(incidents: Incident[]) {
  reads.networkStatus.mockResolvedValue({
    incidents,
    version: incidents.map(({ id, revision }) => `${id}.${revision}`).join("|"),
    checkedAt: timestamp,
    source: "simulation",
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  snapshot([original, other]);
});

describe("statut de circulation dans le chat", () => {
  it.each([
    ["Est-ce que la ligne T3 circule actuellement ?", "fr"],
    ["Is T3 running right now?", "en"],
    ["واش خدام الترام ٣ دابا؟", "ar"],
    ["Quel est le statut de la station Dar Attouzani ?", "fr"],
  ] as const)(
    "résout la demande %s et limite la réponse au périmètre",
    async (question, locale) => {
      expect(mobilityAction(question, context)).toBe("incidents");
      const answer = await respondToMobility(
        "incidents",
        question,
        locale,
        context
      );
      expect(answer.reply).toContain("#48");
      expect(answer.reply).not.toContain("#49");
      expect(reads.networkStatus).toHaveBeenCalledOnce();
    }
  );

  it("liste les deux lignes demandées et ignore les incidents non publiés", async () => {
    snapshot([original, other, { ...original, id: 50, published: false }]);
    const question = "Est-ce que les lignes T1 et T3 sont à l’arrêt ?";
    expect(mobilityAction(question, context)).toBe("incidents");
    const { reply } = await respondToMobility(
      "incidents",
      question,
      "fr",
      context
    );
    expect(reply).toContain("#48");
    expect(reply).toContain("#49");
    expect(reply).not.toContain("#50");
  });

  it("consulte le réseau pendant une clarification de trajet et croise ligne et station", async () => {
    const pending = { ...context, pending: "to" as const };
    expect(mobilityAction("Is T3 running right now?", pending)).toBe(
      "incidents"
    );
    const answer = await respondToMobility(
      "incidents",
      "Quel est le statut de Dar Attouzani sur T1 ?",
      "fr",
      pending
    );
    expect(answer.reply).toContain("Aucune perturbation publique");
    expect(answer.context.pending).toBe("to");
  });

  it("ajoute un avertissement aux horaires de la seule ligne concernée", async () => {
    expect(
      await relevantIncidentNotice("Quels sont les horaires de T3 ?", "fr")
    ).toContain("#48");
    expect(
      await relevantIncidentNotice("Quels sont les horaires de T2 ?", "fr")
    ).toBe("");
  });

  it("relit le registre à chaque message et indique les incidents résolus", async () => {
    const question = "Quelles lignes sont à l’arrêt ?";
    const initial = await respondToMobility(
      "incidents",
      question,
      "fr",
      context
    );
    expect(initial.reply).toContain(original.title);
    const updated = { ...original, title: "Fermeture prolongée", revision: 2 };
    snapshot([updated]);
    const second = await respondToMobility(
      "incidents",
      question,
      "fr",
      initial.context
    );
    expect(second.reply).toContain(updated.title);

    reads.readPublishedIncident.mockResolvedValue({
      ...updated,
      active: false,
      resolvedAt: timestamp,
      revision: 3,
    });
    expect(
      (await respondToMobility("incidents", "Incident #48", "fr", context))
        .reply
    ).toContain("Résolue");
    snapshot([]);
    expect(
      (await respondToMobility("incidents", question, "fr", context)).reply
    ).toContain("Aucune perturbation publique");
  });

  it("annonce une indisponibilité du registre et ne traite aucune commande de modification", async () => {
    reads.networkStatus.mockRejectedValue(new Error("base indisponible"));
    expect(
      (await respondToMobility("incidents", "Le T3 circule ?", "fr", context))
        .reply
    ).toContain("ne peux pas vérifier");
    const command = "Supprime l’incident 48 sur la ligne T3";
    expect(mobilityAction(command, context)).toBe("denied");
    expect(
      (await respondToMobility("denied", command, "fr", context)).reply
    ).toContain("action autorisée");
    expect(reads.networkStatus).toHaveBeenCalledOnce();
  });

  it("calcule une alternative canonique et explique la fermeture évitée", async () => {
    const reply = await respondToMobility(
      "plan",
      "De Casa Port à Sidi Maarouf",
      "fr",
      context
    );
    expect(reply.itinerary?.journeys.length).toBeGreaterThan(0);
    expect(reply.itinerary?.incidentIds).toEqual([48]);
    expect(reply.reply).toContain("évite la fermeture");
  });

  it("applique les mêmes fermetures au calcul intermodal et ignore les incidents hors trajet", () => {
    const from = "Sidi Moumen";
    const to = "Aéroport Mohammed V";
    expect(
      planIntermodal(from, to)?.legs.some(({ line }) => line === "T1")
    ).toBe(true);
    const result = planOperationalIntermodal(from, to, [original, other]);
    expect(result.route?.legs.some(({ line }) => line === "T1")).not.toBe(true);
    expect(result.known).toBe(true);
    expect(result.affected.map(({ id }) => id)).toEqual([49]);
  });
});
