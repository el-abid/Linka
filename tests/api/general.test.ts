import { describe, expect, it } from "vitest";
import {
  api,
  chat,
  login,
  parseSse,
  register,
  uniqueEmail,
} from "../helpers/http";
import { ADMIN_EMAIL, ADMIN_PASSWORD } from "../helpers/env";

async function general(
  message: string,
  options: {
    cookie?: string;
    intentHint?: "complaint";
    journeyContext?: unknown;
    currentPath?: string;
  } = {}
) {
  const result = await api("/api/chat/general", {
    method: "POST",
    cookie: options.cookie,
    body: {
      message,
      locale: "fr",
      intentHint: options.intentHint,
      journeyContext: options.journeyContext,
      currentPath: options.currentPath,
      sessionId: `general-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    },
  });

  const events = parseSse(result.text);
  const reply = events
    .filter((event) => event.event === "token")
    .map((event) => event.data.text)
    .join("");
  const sources =
    events.find((event) => event.event === "sources")?.data.sources ?? [];
  const ticket = events.find((event) => event.event === "ticket")?.data.ticket;
  const link = events.find((event) => event.event === "link")?.data;

  return { status: result.status, reply, sources, ticket, link, events };
}

describe("agent général intermodal", () => {
  it("planifie Sidi Moumen vers l'aéroport Mohammed V", async () => {
    const result = await general(
      "Comment aller de Sidi Moumen à l'aéroport Mohammed V ?"
    );
    expect(result.status).toBe(200);
    expect(result.reply).toContain("Itinéraire");
    expect(result.reply).toContain("Aéroport Mohammed V");
    expect(result.reply).toMatch(/Tram|Train|Bus/);
    expect(result.sources.length).toBeGreaterThan(0);
  });

  it("planifie Casa Voyageurs vers Rabat en train", async () => {
    const result = await general("Comment aller de Casa Voyageurs à Rabat ?");
    expect(result.reply).toContain("Rabat Ville");
    expect(result.reply).toContain("ONCF");
  });

  it("route un trajet tram et busway vers le graphe connecté et relie les traces", async () => {
    const first = await general("Comment aller de Casa Port à Sidi Maarouf ?");
    const mobility = first.events.find(
      ({ event }) => event === "mobility"
    )?.data;
    const id = first.events.find(({ event }) => event === "meta")?.data
      .correlationId;
    expect(mobility?.itinerary?.input).toMatchObject({
      from: "t3-casa-port",
      to: "bw1-sidi-maarouf",
    });
    const followUp = await general(
      "Calcule un itinéraire avec moins de correspondances",
      { journeyContext: mobility.context }
    );
    expect(
      followUp.events.find(({ event }) => event === "mobility")?.data.itinerary
        .input.preference
    ).toBe("fewest-transfers");

    const admin = await login(ADMIN_EMAIL, ADMIN_PASSWORD);
    const report = await api("/api/dev/traces?limit=20", {
      cookie: admin.cookie,
    });
    const trace = report.json.traces.find(
      (item: { metadata: { correlationId?: string } }) =>
        item.metadata.correlationId === id
    );
    expect(trace).toMatchObject({ query: "", reply: "", provider: "tram" });
    const activity = await api(`/api/admin/activity?id=${id}`, {
      cookie: admin.cookie,
    });
    expect(activity.json.detail.events).toContainEqual(
      expect.objectContaining({ name: "plan_journey" })
    );
  });

  it("préserve les choix Casabus même si le contexte du dernier trajet concernait le tram", async () => {
    const result = await chat("Quelles lignes desservent Sidi Maarouf ?", {
      provider: "bus",
      journeyContext: {
        from: "t3-casa-port",
        to: "bw1-sidi-maarouf",
        pending: "to",
      },
    });
    expect(result.reply).toContain("L006");
    expect(result.events.some(({ event }) => event === "mobility")).toBe(false);
  });

  it("passe la main à l'agent bus pour une question opérateur", async () => {
    const result = await general("Quelles lignes desservent Sidi Maarouf ?");
    expect(result.reply).toContain("L006");
    expect(result.reply.toLowerCase()).toContain("sidi maarouf");
  });

  it("répond à une question hors périmètre par l'aide générale", async () => {
    const result = await general("Quelle est la capitale du Maroc ?");
    expect(result.reply.toLowerCase()).toContain("assistant");
  });

  it("guide la navigation avec la page courante et un lien direct", async () => {
    const here = await general("Que puis-je faire sur cette page ?", {
      currentPath: "/fr/tram/network",
    });
    expect(here.link).toEqual({
      href: "/fr/tram/network",
      label: "Ouvrir Réseau",
    });

    const map = await general("Où voir le plan du réseau ?");
    expect(map.link).toEqual({
      href: "/fr/tram/network",
      label: "Ouvrir Réseau",
    });
  });

  it("crée une réclamation CasaMove depuis l'assistant général", async () => {
    const user = await register(uniqueEmail("general-complaint"));
    const result = await general(
      "Je veux signaler une insulte à la station Casa Port hier",
      { cookie: user.cookie, intentHint: "complaint" }
    );

    expect(result.status).toBe(200);
    expect(result.ticket?.number).toMatch(/^CM-\d{4}-\d{6}$/);
    expect(result.ticket?.status).toBe("pending");
    expect(result.ticket?.provider).toBe("tram");
    expect(result.reply.toLowerCase()).toContain("réclamation");
  });

  it("expose une carte d'agent A2A pour le bus", async () => {
    const card = await api("/api/agents/bus");
    expect(card.status).toBe(200);
    expect(card.json.name).toBe("Casabus");
    expect(card.json.protocol).toBe("a2a-subset");
    expect(card.json.capabilities).toContain("information");
  });
});
