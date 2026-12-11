import { cronAuthorized } from "@/lib/auth";
import { q } from "@/lib/db";
import { settleEndedShowcase, startShowcase } from "@/lib/engine";

// Starts the public paper run: /api/cron/showcase?budget=10000&days=7
// Refuses while a run is in progress unless &restart is passed.
export async function POST(req: Request) {
  if (!cronAuthorized(req)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const url = new URL(req.url);
  // ?settle: settle markets that resolved during a finished run and correct its final result.
  if (url.searchParams.has("settle")) return Response.json(await settleEndedShowcase());
  const budget = Math.min(1_000_000, Math.max(100, Number(url.searchParams.get("budget")) || 10_000));
  const days = Math.min(30, Math.max(1, Number(url.searchParams.get("days")) || 7));
  const running = await q("SELECT 1 FROM showcase WHERE ends_at > now()");
  if (running.length && !url.searchParams.has("restart")) {
    return Response.json({ error: "a run is already in progress; pass restart to replace it" }, { status: 409 });
  }
  return Response.json(await startShowcase(budget, days));
}
