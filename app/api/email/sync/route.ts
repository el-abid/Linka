import type { NextRequest } from "next/server";

import { emailConfigured, emailConfig } from "@/lib/agent/email/config";
import { emailQueueStatus } from "@/lib/agent/email/outbox";
import { runEmailSync } from "@/lib/agent/email/sync";
import { getCurrentUser, isAdmin } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function authorized(request: NextRequest): Promise<boolean> {
  const secret = emailConfig().syncSecret;
  const header = request.headers.get("authorization");
  if (secret && header === `Bearer ${secret}`) return true;

  const user = await getCurrentUser();
  return Boolean(user && isAdmin(user));
}

export async function GET(request: NextRequest) {
  if (!(await authorized(request))) {
    return Response.json({ error: "forbidden" }, { status: 403 });
  }

  const queue = await emailQueueStatus();
  return Response.json({
    configured: emailConfigured(),
    selfAddress: emailConfig().selfAddress,
    ...queue,
  });
}

export async function POST(request: NextRequest) {
  if (!(await authorized(request))) {
    return Response.json({ error: "forbidden" }, { status: 403 });
  }

  const result = await runEmailSync();
  return Response.json(result, { status: result.locked ? 409 : 200 });
}
