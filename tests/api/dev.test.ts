import { describe, expect, it } from "vitest";

import { ADMIN_EMAIL, ADMIN_PASSWORD } from "../helpers/env";
import { api, chat, login, register, uniqueEmail } from "../helpers/http";

describe("espace développeur", () => {
  it("refuse les traces à un usager", async () => {
    const user = await register(uniqueEmail("dev"));
    const response = await api("/api/dev/traces", {
      cookie: user.cookie,
    });
    expect(response.status).toBe(403);
  });

  it("refuse le monitoring à un usager", async () => {
    const user = await register(uniqueEmail("monitor"));
    const response = await api("/api/admin/monitoring", {
      cookie: user.cookie,
    });
    expect(response.status).toBe(403);
  });

  it("trace une décision du superviseur", async () => {
    const marker = `trace-${Date.now()}`;
    const result = await chat(
      `${marker} : quel est le tarif du ticket simple ?`
    );
    expect(result.status).toBe(200);

    const admin = await login(ADMIN_EMAIL, ADMIN_PASSWORD);
    const response = await api("/api/dev/traces?limit=50", {
      cookie: admin.cookie,
    });

    expect(response.status).toBe(200);
    expect(response.json.summary.total24h).toBeGreaterThanOrEqual(1);

    const trace = response.json.traces.find((item: { query: string }) =>
      item.query.includes(marker)
    );
    expect(trace).toBeTruthy();
    expect(trace.intent).toBe("info");
    expect(trace.route).toBe("knowledge");
    expect(trace.provider).toBe("tram");
    expect(trace.status).toBe("ok");
  });

  it("trace une décision de l'assistant général", async () => {
    const marker = `general-trace-${Date.now()}`;
    const response = await api("/api/chat/general", {
      method: "POST",
      body: {
        message: `${marker} : comment aller de Casa Port à Rabat ?`,
        locale: "fr",
        sessionId: `dev-${Date.now()}`,
      },
    });
    expect(response.status).toBe(200);

    const admin = await login(ADMIN_EMAIL, ADMIN_PASSWORD);
    const traces = await api("/api/dev/traces?provider=general", {
      cookie: admin.cookie,
    });

    expect(traces.status).toBe(200);
    const trace = traces.json.traces.find((item: { query: string }) =>
      item.query.includes(marker)
    );
    expect(trace).toBeTruthy();
    expect(trace.channel).toBe("general");
    expect(trace.intent).toBe("intermodal");
  });

  it("expose les KPI de monitoring à un admin", async () => {
    await chat(`monitor-${Date.now()} : quel est le tarif du ticket ?`);

    const admin = await login(ADMIN_EMAIL, ADMIN_PASSWORD);
    const response = await api("/api/admin/monitoring", {
      cookie: admin.cookie,
    });

    expect(response.status).toBe(200);
    expect(response.json.kpis.runs).toBeGreaterThanOrEqual(1);
    expect(response.json.kpis.successRate).toBeGreaterThan(0);
    expect(response.json.pricing.currency).toBe("USD");
    expect(Array.isArray(response.json.byProvider)).toBe(true);
    expect(Array.isArray(response.json.byHour)).toBe(true);
    expect(response.json.byHour).toHaveLength(24);
    expect(Array.isArray(response.json.logs)).toBe(true);
  });
});
