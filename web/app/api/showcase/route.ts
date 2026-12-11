import { q } from "@/lib/db";
import { buildPlan, computeEquity, getLeaderboard, markPrice, type CopiedPosition, type Settings } from "@/lib/engine";
import type { TraderPosition } from "@/lib/polymarket";

// Public, read-only view of the one-week paper run. No account details are exposed.
export async function GET() {
  const [run] = await q<{ user_id: number; budget: number; starts_at: string; ends_at: string }>(
    "SELECT user_id, budget, starts_at, ends_at FROM showcase WHERE id = 1",
  );
  if (!run) return Response.json({ run: null });

  const [settings] = await q<Settings>("SELECT * FROM settings WHERE user_id = $1", [run.user_id]);
  const cached = await q<{ address: string; data: TraderPosition[] }>("SELECT address, data FROM trader_positions");
  const positionsByTrader = new Map(cached.map((c) => [c.address, c.data]));
  const ended = new Date(run.ends_at) <= new Date();

  const snapshots = await q<{ at: string; equity: number }>(
    "SELECT at, equity FROM equity_snapshots WHERE user_id = $1 ORDER BY at",
    [run.user_id],
  );
  // Once the week is over, the final snapshot is the result; before that, mark to market now.
  const live = ended ? null : await computeEquity(settings, positionsByTrader);
  const equity = live?.equity ?? snapshots.at(-1)?.equity ?? run.budget;
  const series = live ? [...snapshots, { at: new Date().toISOString(), equity }] : snapshots;

  const rows = await q<CopiedPosition>(
    "SELECT * FROM copied_positions WHERE user_id = $1 AND mode = 'paper' ORDER BY opened_at DESC",
    [run.user_id],
  );
  const marks = new Map<string, number>();
  for (const c of cached) for (const p of c.data) marks.set(p.asset, p.curPrice);
  const open = await Promise.all(rows
    .filter((p) => p.status === "open")
    .map(async (p) => {
      const price = await markPrice(p, marks);
      return {
        title: p.title,
        outcome: p.outcome,
        trader: p.trader_name,
        cost: p.cost_usd,
        value: p.shares * price,
        openedAt: p.opened_at,
      };
    }));
  const closed = rows
    .filter((p) => p.status !== "open")
    .map((p) => ({ title: p.title, outcome: p.outcome, trader: p.trader_name, pnl: p.proceeds_usd - p.cost_usd }));

  const orders = await q(
    `SELECT side, title, outcome, trader_name, usd, shares, price, created_at FROM orders
     WHERE user_id = $1 AND ok ORDER BY created_at DESC LIMIT 50`,
    [run.user_id],
  );
  const [{ n: trades }] = await q<{ n: number }>(
    "SELECT count(*)::int AS n FROM orders WHERE user_id = $1 AND ok",
    [run.user_id],
  );

  const traders = await getLeaderboard(settings.period);
  const plan = buildPlan(settings, traders, positionsByTrader);

  return Response.json({
    run: { startsAt: run.starts_at, endsAt: run.ends_at, budget: run.budget, ended },
    strategy: {
      leaderboard: settings.period,
      weighting: settings.weighting,
      maxTraders: settings.top_traders,
      maxPositions: settings.top_positions,
    },
    equity,
    series,
    open,
    closed,
    wins: closed.filter((c) => c.pnl > 0).length,
    losses: closed.filter((c) => c.pnl < 0).length,
    trades,
    orders,
    following: plan.followed.map((f) => ({ name: f.trader.name, address: f.trader.address, weight: f.weight, pnl: f.trader.pnl })),
  });
}
