import { readActivity } from "@/lib/agent/activity";
import { getCurrentUser, isAdmin } from "@/lib/auth/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store" };
const error = (code: string, status: number) =>
  Response.json({ error: code }, { status, headers });

export async function GET(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) return error("sign-in", 401);
    if (!isAdmin(user)) return error("forbidden", 403);
    const params = new URL(request.url).searchParams;
    const id = params.get("id");
    if (id && !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))
      return error("invalid-id", 400);
    const filters = Object.fromEntries(
      ["agent", "status", "tool", "kind"].flatMap((key) => {
        const value = params.get(key);
        return value && /^[a-z_-]{1,60}$/.test(value) ? [[key, value]] : [];
      })
    );
    for (const key of ["after", "before"]) {
      const value = params.get(key);
      if (!value) continue;
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        !Number.isFinite(Date.parse(value))
      )
        return error("invalid-date", 400);
      filters[key] = value;
    }
    const result = await readActivity({ id: id ?? undefined, ...filters });
    return Response.json(result, {
      headers,
      status: "detail" in result && !result.detail ? 404 : 200,
    });
  } catch {
    return error("service-unavailable", 503);
  }
}
