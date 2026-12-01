import type { NextRequest } from "next/server";

import { verifyMfaChallenge } from "@/lib/auth/mfa";
import { createSession } from "@/lib/auth/session";
import {
  bucketKey,
  checkRateLimits,
  clientIp,
  rateLimitResponse,
} from "@/lib/security/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const challenge =
    typeof body?.challenge === "string" ? body.challenge.trim() : "";
  const code = typeof body?.code === "string" ? body.code.trim() : "";

  if (
    challenge.length < 20 ||
    challenge.length > 200 ||
    code.length < 6 ||
    code.length > 32
  ) {
    return Response.json({ error: "invalid_mfa_code" }, { status: 400 });
  }

  const ip = clientIp(request);
  const limited = await checkRateLimits([
    { key: bucketKey("mfa:verify:ip", ip), limit: 10, windowSeconds: 300 },
    {
      key: bucketKey("mfa:verify:challenge", challenge),
      limit: 10,
      windowSeconds: 300,
    },
  ]);

  if (limited) return rateLimitResponse(limited);

  const result = await verifyMfaChallenge(challenge, code);
  if (!result.ok || !result.userId) {
    return Response.json({ error: "invalid_mfa_code" }, { status: 401 });
  }

  await createSession(result.userId);

  return Response.json(
    { ok: true, redirect: "/admin" },
    { headers: { "Cache-Control": "no-store" } }
  );
}
