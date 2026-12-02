import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { expect, it } from "vitest";
import { generateTotpCode } from "@/lib/auth/totp";
import { TEST_DB_URL } from "../helpers/env";
import { api, login, register, uniqueEmail } from "../helpers/http";

it("exige le TOTP pour ouvrir une nouvelle session admin qui peut consulter les traces", async () => {
  const email = uniqueEmail("mfa-admin");
  const password = randomUUID() + "Aa1!";
  const registration = await register(email, password);
  expect(registration.status).toBe(200);

  const db = new Client({ connectionString: TEST_DB_URL });
  await db.connect();
  try {
    await db.query("UPDATE users SET role='admin' WHERE email=$1", [email]);
  } finally {
    await db.end();
  }

  const admin = await login(email, password);
  const setup = await api("/api/admin/security/mfa/setup", {
    method: "POST",
    cookie: admin.cookie,
    body: {},
  });
  expect(setup.status).toBe(200);
  const policy = await api("/api/admin/security/mfa/enable", {
    method: "POST",
    cookie: admin.cookie,
    body: { code: generateTotpCode(setup.json.secret) },
  });
  expect(policy.status).toBe(200);
  expect(policy.json.recoveryCodes).toHaveLength(8);

  const challenge = await login(email, password);
  expect(challenge.json.mfaRequired).toBe(true);
  expect(challenge.cookie).toBe("");
  expect((await api("/api/admin/activity")).status).toBe(401);

  const complete = await api("/api/auth/mfa/verify", {
    method: "POST",
    body: {
      challenge: challenge.json.challenge,
      code: generateTotpCode(setup.json.secret),
    },
  });
  expect(complete.status).toBe(200);
  expect(
    (await api("/api/admin/activity", { cookie: complete.cookie })).status
  ).toBe(200);
  expect(
    (await api("/api/admin/monitoring", { cookie: complete.cookie })).status
  ).toBe(200);
});
