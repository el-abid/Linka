import type { NextRequest } from "next/server";

import { getTraceSummary, listAgentTraces } from "@/lib/agent/traces";
import { getCurrentUser, isAdmin } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!isAdmin(user)) {
    return Response.json({ error: "forbidden" }, { status: 403 });
  }

  const limit = Number(request.nextUrl.searchParams.get("limit") ?? 80);
  const provider = request.nextUrl.searchParams.get("provider");
  const intent = request.nextUrl.searchParams.get("intent");
  const status = request.nextUrl.searchParams.get("status");

  const [traces, summary] = await Promise.all([
    listAgentTraces({
      limit: Number.isFinite(limit) ? limit : 80,
      provider: provider && provider !== "all" ? provider : null,
      intent: intent && intent !== "all" ? intent : null,
      status: status && status !== "all" ? status : null,
    }),
    getTraceSummary(),
  ]);

  return Response.json({ traces, summary });
}
