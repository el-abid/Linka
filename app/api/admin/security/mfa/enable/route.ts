import type { NextRequest } from "next/server";

import { enableMfa } from "@/lib/auth/mfa";
import { getCurrentUser, isAdmin } from "@/lib/auth/session";
import {
  bucketKey,
  checkRateLimits,
  clientIp,
  rateLimitResponse,
} from "@/lib/security/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !isAdmin(user)) {
    return Response.json({ error: "forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const code = typeof body?.code === "string" ? body.code.trim() : "";

  if (code.length < 6 || code.length > 32) {
    return Response.json({ error: "invalid_code" }, { status: 400 });
  }

  const limited = await checkRateLimits([
    {
      key: bucketKey("mfa:enable:user", String(user.id)),
      limit: 10,
      windowSeconds: 300,
    },
    {
      key: bucketKey("mfa:enable:ip", clientIp(request)),
      limit: 20,
      windowSeconds: 300,
    },
  ]);

  if (limited) return rateLimitResponse(limited);

  const recoveryCodes = await enableMfa(user.id, code);
  if (!recoveryCodes) {
    return Response.json({ error: "invalid_code" }, { status: 400 });
  }

  return Response.json(
    { ok: true, recoveryCodes },
    { headers: { "Cache-Control": "no-store" } }
  );
}
