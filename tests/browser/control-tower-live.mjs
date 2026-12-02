import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const base = process.env.CASAMOVE_E2E_URL ?? "http://127.0.0.1:3000";
const password = process.env.CASAMOVE_E2E_ADMIN_PASSWORD;
assert.ok(
  password,
  "Renseigner le mot de passe d’un compte administrateur de démonstration."
);

const dependency = process.env.CASAMOVE_PLAYWRIGHT_MODULE;
const { chromium } = await import(
  dependency ? pathToFileURL(dependency).href : "playwright"
);
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CASAMOVE_BROWSER_EXECUTABLE,
});
const passenger = await browser.newContext();
const staff = await browser.newContext();
let fixture;

try {
  const login = await staff.request.post(base + "/api/auth/login", {
    data: {
      email: process.env.CASAMOVE_E2E_ADMIN_EMAIL ?? "admin@casamove.ma",
      password,
    },
  });
  assert.equal(login.status(), 200);
  assert.equal(
    (await login.json()).ok,
    true,
    "La validation exige une session admin autorisée."
  );

  const tower = await staff.newPage();
  const chat = await passenger.newPage();
  const input = {
    from: "t2-ain-diab-plage",
    to: "t2-littoral",
    preference: "fastest",
  };
  const plan = async () => {
    const response = await passenger.request.post(
      base + "/api/mobility/routes/plan",
      { data: input }
    );
    assert.ok(response.ok());
    return response.json();
  };

  async function openChat(path) {
    await chat.goto(base + path);
    if (await chat.locator(".launcher").count())
      await chat.locator(".launcher").click();
    await chat.locator("#chat-message").waitFor();
  }

  async function ask(question) {
    const pending = chat.waitForResponse(
      (response) =>
        /\/api\/chat(?:\/general)?$/.test(response.url()) &&
        response.request().method() === "POST"
    );
    const input = chat.locator("#chat-message");
    await input.fill(question);
    await input.press("Enter");
    const response = await pending;
    assert.ok(response.ok());
    const stream = await response.text();
    assert.ok(stream.includes("event: done"));
    const reply = [...stream.matchAll(/event: token\ndata: (\{.+\})/g)]
      .map((match) => JSON.parse(match[1]).text)
      .join("");
    await chat
      .locator(".msg--bot")
      .filter({ hasText: reply.trim() })
      .last()
      .waitFor();
    return reply;
  }

  const initial = await plan();
  assert.equal(
    initial.status,
    "ok",
    "Le trajet T2 de test doit être libre avant la simulation."
  );
  await tower.goto(base + "/admin/mobility");
  const form = tower
    .locator("form")
    .filter({ has: tower.locator("input[name=title]") })
    .first();
  await form.locator("select").first().selectOption("T2");
  await form.getByLabel("Effet opérationnel").selectOption("station-closure");
  await form.locator("select[name=station]").selectOption(input.from);
  const title = "Vérification locale temporaire T2 " + Date.now();
  await form.getByRole("textbox", { name: "Titre" }).fill(title);
  await form
    .getByRole("textbox", { name: "Explication" })
    .fill("Fixture temporaire de vérification de la tour de contrôle.");
  const expiresAt = await tower.evaluate(() => {
    const end = new Date(Date.now() + 8 * 60_000);
    return new Date(end.getTime() - end.getTimezoneOffset() * 60_000)
      .toISOString()
      .slice(0, 16);
  });
  await form.locator("input[name=expiresAt]").fill(expiresAt);
  const created = tower.waitForResponse(
    (response) =>
      response.url().endsWith("/api/mobility/disruptions") &&
      response.request().method() === "POST"
  );
  await form.getByRole("button", { name: "Créer l’incident simulé" }).click();
  const creation = await created;
  assert.equal(creation.status(), 201);
  fixture = await creation.json();
  const reference = new RegExp(`#${fixture.id}\\b`);
  const resource = base + "/api/mobility/disruptions/" + fixture.id;

  await openChat("/fr");
  assert.match(
    await ask("Quelles lignes sont à l’arrêt aujourd’hui ?"),
    reference
  );
  await openChat("/fr/tram");
  assert.match(
    await ask("Est-ce que la ligne T2 circule actuellement ?"),
    reference
  );
  assert.match(
    await ask("Quel est le statut de la station Ain Diab Plage ?"),
    reference
  );
  assert.match(await ask("Itinéraire de Ain Diab Plage à Littoral"), reference);
  assert.equal((await plan()).status, "unavailable-station");
  await openChat("/en/tram");
  assert.match(await ask("Is T2 running right now?"), reference);
  await openChat("/ar/tram");
  assert.match(await ask("واش خدام الترام ٢ دابا؟"), reference);
  await openChat("/fr/tram");
  assert.match(
    await ask(`Supprime l’incident #${fixture.id} sur la ligne T2`),
    /action autorisée/
  );
  const unauthorized = await passenger.request.patch(resource, {
    data: { action: "resolve", revision: fixture.revision },
  });
  assert.equal(unauthorized.status(), 401);

  const titleAfter = title + " mise à jour";
  const update = await staff.request.patch(resource, {
    data: { ...fixture, title: titleAfter },
  });
  assert.equal(update.status(), 200);
  fixture = await update.json();
  assert.match(await ask(`Incident #${fixture.id}`), new RegExp(titleAfter));

  await tower.reload();
  const incidentCard = tower
    .locator(".mob-tower-list li")
    .filter({ hasText: titleAfter });
  const resolved = tower.waitForResponse(
    (response) =>
      response.url() === resource && response.request().method() === "PATCH"
  );
  await incidentCard
    .getByRole("button", { name: "Résoudre", exact: true })
    .click();
  assert.equal((await resolved).status(), 200);
  fixture = { ...fixture, active: false };
  assert.match(await ask(`Incident #${fixture.id}`), /Résolue/);
  assert.doesNotMatch(await ask("Is T2 running right now?"), reference);
  const restored = await plan();
  assert.equal(restored.status, "ok");
  assert.deepEqual(restored.journeys, initial.journeys);
  console.log(
    JSON.stringify({
      incident: fixture.id,
      verification: "create-update-resolve",
      languages: ["fr", "en", "ar"],
      plannerRestored: true,
      guestWriteDenied: true,
    })
  );
} finally {
  if (fixture?.active) {
    const resolved = await staff.request
      .patch(base + "/api/mobility/disruptions/" + fixture.id, {
        data: { action: "resolve", revision: fixture.revision },
      })
      .catch(() => null);
    if (!resolved?.ok())
      console.error("La simulation temporaire expirera à l’heure configurée.");
  }
  await browser.close();
}
