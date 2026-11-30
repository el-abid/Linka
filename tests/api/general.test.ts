import { describe, expect, it } from "vitest";
import { api, parseSse, register, uniqueEmail } from "../helpers/http";

async function general(
  message: string,
  options: { cookie?: string; intentHint?: "complaint" } = {}
) {
  const result = await api("/api/chat/general", {
    method: "POST",
    cookie: options.cookie,
    body: {
      message,
      locale: "fr",
      intentHint: options.intentHint,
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

  return { status: result.status, reply, sources, ticket, events };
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
    const result = await general(
      "Comment aller de Casa Voyageurs à Rabat ?"
    );
    expect(result.reply).toContain("Rabat Ville");
    expect(result.reply).toContain("ONCF");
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
