import { getMfaStatus } from "@/lib/auth/mfa";
import { getCurrentUser, isAdmin } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user || !isAdmin(user)) {
    return Response.json({ error: "forbidden" }, { status: 403 });
  }

  return Response.json(await getMfaStatus(user.id), {
    headers: { "Cache-Control": "no-store" },
  });
}
