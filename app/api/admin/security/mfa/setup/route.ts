import type { NextRequest } from "next/server";

import { startMfaSetup } from "@/lib/auth/mfa";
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

  const limited = await checkRateLimits([
    {
      key: bucketKey("mfa:setup:user", String(user.id)),
      limit: 10,
      windowSeconds: 300,
    },
    {
      key: bucketKey("mfa:setup:ip", clientIp(request)),
      limit: 20,
      windowSeconds: 300,
    },
  ]);

  if (limited) return rateLimitResponse(limited);

  const setup = await startMfaSetup(user.id);
  if (!setup) {
    return Response.json({ error: "mfa_already_enabled" }, { status: 409 });
  }

  return Response.json(setup, {
    headers: { "Cache-Control": "no-store" },
  });
}
