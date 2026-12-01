import type { NextRequest } from "next/server";

import { verifyPassword } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/session";
import { createMfaChallenge } from "@/lib/auth/mfa";
import { ensureDb, pool } from "@/lib/db";
import {
  MAX_EMAIL_LENGTH,
  MAX_PASSWORD_LENGTH,
} from "@/lib/security/input";
import {
  bucketKey,
  checkRateLimits,
  clientIp,
  rateLimitResponse,
} from "@/lib/security/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type LoginRow = {
  id: number;
  password_hash: string;
  role: "admin" | "user";
  mfa_enabled: boolean;
};

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);

  const email =
    typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  const next =
    typeof body?.next === "string" &&
    body.next.startsWith("/") &&
    !body.next.startsWith("//")
      ? body.next
      : "/fr";

  if (!email || !password) {
    return Response.json({ error: "missing_credentials" }, { status: 400 });
  }

  if (email.length > MAX_EMAIL_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    return Response.json({ error: "invalid_credentials" }, { status: 400 });
  }

  const ip = clientIp(request);
  const limited = await checkRateLimits([
    { key: bucketKey("login:ip", ip), limit: 10, windowSeconds: 900 },
    { key: bucketKey("login:email", email), limit: 10, windowSeconds: 900 },
  ]);

  if (limited) return rateLimitResponse(limited);

  await ensureDb();

  const { rows } = await pool.query<LoginRow>(
    `SELECT id, password_hash, role, mfa_enabled FROM users WHERE email = $1`,
    [email]
  );

  const user = rows[0];
  if (!user || !verifyPassword(password, user.password_hash)) {
    return Response.json({ error: "invalid_credentials" }, { status: 401 });
  }

  if (user.role === "admin" && user.mfa_enabled) {
    const challenge = await createMfaChallenge(user.id);
    return Response.json({
      mfaRequired: true,
      challenge: challenge.token,
      expiresAt: challenge.expiresAt,
    });
  }

  await createSession(user.id);

  return Response.json({
    ok: true,
    role: user.role,
    redirect: user.role === "admin" ? "/admin" : next,
  });
}
