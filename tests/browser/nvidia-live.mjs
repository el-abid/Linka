import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const base = process.env.CASAMOVE_E2E_URL ?? "http://127.0.0.1:3328";
const adminPassword = process.env.CASAMOVE_E2E_ADMIN_PASSWORD;
const passengerPassword = process.env.CASAMOVE_E2E_PASSENGER_PASSWORD;
assert.ok(
  adminPassword && passengerPassword,
  "Utiliser les comptes de la base de démonstration isolée."
);

const modulePath = process.env.CASAMOVE_PLAYWRIGHT_MODULE;
const { chromium } = await import(
  modulePath ? pathToFileURL(modulePath).href : "playwright"
);
const browser = await chromium.launch({
  executablePath: process.env.CASAMOVE_BROWSER_EXECUTABLE,
  headless: true,
});

function parseSse(stream) {
  return stream.split("\n\n").flatMap((block) => {
    const event = block.match(/^event: (.+)$/m)?.[1];
    const payload = block.match(/^data: (.+)$/m)?.[1];
    return event && payload ? [{ event, value: JSON.parse(payload) }] : [];
  });
}

async function signIn(context, email, password) {
  const response = await context.request.post(base + "/api/auth/login", {
    data: { email, password },
  });
  assert.equal(response.status(), 200);
  assert.equal((await response.json()).ok, true);
}

async function send(page, message) {
  const pending = page.waitForResponse(
    (response) =>
      /\/api\/chat(?:\/general)?$/.test(response.url()) &&
      response.request().method() === "POST"
  );
  const input = page.locator("#chat-message");
  await input.fill(message);
  await input.press("Enter");
  const response = await pending;
  assert.equal(response.status(), 200);
  const events = parseSse(await response.text());
  assert.ok(
    events.some(({ event }) => event === "done"),
    "La réponse SSE doit se terminer."
  );
  const id = response.headers()["x-correlation-id"];
  assert.ok(id);
  assert.equal(
    events.find(({ event }) => event === "meta")?.value.correlationId,
    id
  );
  const reply = events
    .filter(({ event }) => event === "token")
    .map(({ value }) => value.text)
    .join("");
  assert.ok(reply.trim(), "Le chat doit afficher une réponse.");
  await page
    .locator(".msg--bot")
    .filter({ hasText: reply.trim() })
    .last()
    .waitFor();
  return { id, reply, events };
}

try {
  const staff = await browser.newContext();
  const rider = await browser.newContext();
  await signIn(
    staff,
    process.env.CASAMOVE_E2E_ADMIN_EMAIL ?? "admin@casamove.ma",
    adminPassword
  );
  await signIn(
    rider,
    process.env.CASAMOVE_E2E_PASSENGER_EMAIL ?? "usager@casamove.ma",
    passengerPassword
  );

  const status = await (
    await staff.request.get(base + "/api/health/status")
  ).json();
  assert.equal(status.llm.enabled, true);
  assert.equal(status.embeddings.enabled, true);
  assert.ok(status.embeddings.loaded && status.embeddings.vectors > 0);
  const page = await rider.newPage();

  async function openChat(path) {
    await page.goto(base + path);
    await page.getByRole("button", { name: "Ouvrir l'assistant" }).click();
  }

  async function verify(result, agent, { supervisor = true } = {}) {
    const detail = await staff.request.get(
      base + "/api/admin/activity?id=" + result.id
    );
    assert.equal(detail.status(), 200);
    const { events } = (await detail.json()).detail;
    const successfulModels = events.filter(
      ({ kind, name, status }) =>
        kind === "model" && name === "nvidia_chat" && status === "completed"
    );
    const belongsTo = (event, name) => {
      const parent = events.find(({ id }) => id === event.parent);
      return parent && (parent.name === name || belongsTo(parent, name));
    };
    assert.ok(
      successfulModels.some((event) => belongsTo(event, agent)),
      `Inference NVIDIA absente pour ${agent}`
    );
    if (supervisor) {
      assert.ok(
        successfulModels.some((event) => belongsTo(event, "supervisor")),
        "Inference NVIDIA absente pour le superviseur"
      );
    }
    assert.ok(
      !events.some(
        ({ name, status }) =>
          name === "nvidia_unavailable" ||
          (name === "nvidia_chat" && status === "failed")
      )
    );
    const report = await staff.request.get(base + "/api/dev/traces?limit=30");
    assert.equal(report.status(), 200);
    const trace = (await report.json()).traces.find(
      ({ metadata }) => metadata.correlationId === result.id
    );
    assert.equal(trace?.model, status.llm.model);
    assert.equal(trace.llmCalls, successfulModels.length);
    assert.ok(trace.promptTokens > 0 && trace.completionTokens > 0);
    return {
      agent,
      llmCalls: trace.llmCalls,
      completionTokens: trace.completionTokens,
      traceStatus: trace.status,
    };
  }

  await openChat("/fr/tram");
  const greeting = await send(page, "Bonjour, qui es-tu ?");
  const conversation = await verify(greeting, "conversation");
  const fare = await send(
    page,
    "Quel est le prix du ticket simple du tramway ?"
  );
  assert.match(fare.reply, /8\s*(?:DH|dirhams?)/i);
  assert.ok(
    fare.events
      .find(({ event }) => event === "sources")
      ?.value.sources.some(({ id }) => id === "fares")
  );
  const knowledge = await verify(fare, "knowledge");
  const pass = await send(
    page,
    "Quel est le statut de mon abonnement étudiant ?"
  );
  const support = await verify(pass, "support");

  await page.getByRole("button", { name: "Réclamation", exact: true }).click();
  const report = await send(
    page,
    "Je souhaite signaler que le tram T3 avait 25 minutes de retard hier à 8 heures à Casa Port. Cas de test."
  );
  const ticket = report.events.find(({ event }) => event === "ticket")?.value
    .ticket;
  assert.match(ticket?.number ?? "", /^CM-\d{4}-\d{6}$/);
  assert.equal(ticket.status, "pending");
  assert.ok(
    ticket.draft?.trim(),
    "Le modèle doit produire un brouillon utilisable."
  );
  assert.doesNotMatch(
    ticket.draft,
    /nous avons bien reçu votre signalement concernant «/i
  );
  assert.ok(report.events.some(({ event }) => event === "hitl"));
  const complaint = await verify(report, "complaint", { supervisor: false });
  assert.equal(complaint.traceStatus, "hitl");
  const decision = await staff.request.post(
    base + `/api/tickets/${ticket.number}/decision`,
    {
      data: {
        action: "approve",
        comment: "Validation du scénario de démonstration NVIDIA.",
      },
    }
  );
  assert.equal(decision.status(), 200);
  const approved = await decision.json();
  assert.equal(approved.ticket.status, "in_progress");
  assert.ok(
    approved.messages.some(
      ({ role, body }) => role === "agent" && body === ticket.draft
    )
  );

  await openChat("/fr/bus");
  const bus = await send(page, "Quelles lignes desservent Sidi Maarouf ?");
  assert.match(bus.reply, /L006/);
  const casabus = await verify(bus, "knowledge");

  await openChat("/fr");
  const portal = await send(page, "Quelles lignes desservent Sidi Maarouf ?");
  assert.match(portal.reply, /L006/);
  const general = await verify(portal, "knowledge");
  const agentResponse = await rider.request.post(base + "/api/agents/bus", {
    data: { message: "Quelles lignes desservent Sidi Maarouf ?", locale: "fr" },
  });
  assert.equal(agentResponse.status(), 200);
  assert.match((await agentResponse.json()).reply, /L006/);
  const id = agentResponse.headers()["x-correlation-id"];
  assert.ok(id);
  const agentHttp = await verify({ id }, "knowledge");

  console.log(
    JSON.stringify(
      {
        model: status.llm.model,
        runs: [conversation, knowledge, support, complaint, casabus, general],
        agentHttp,
        reviewApproved: true,
      },
      null,
      2
    )
  );
} finally {
  await browser.close();
}
