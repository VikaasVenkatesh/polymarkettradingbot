"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type Point = { at: string; equity: number };
type Showcase = {
  run: { startsAt: string; endsAt: string; budget: number; ended: boolean } | null;
  strategy: { leaderboard: string; weighting: string; maxTraders: number; maxPositions: number };
  equity: number;
  series: Point[];
  open: { title: string; outcome: string; trader: string; cost: number; value: number; openedAt: string }[];
  closed: { title: string; outcome: string; trader: string; pnl: number }[];
  wins: number;
  losses: number;
  trades: number;
  orders: { side: string; title: string; outcome: string; trader_name: string; usd: number; shares: number; price: number; created_at: string }[];
  following: { name: string; address: string; weight: number; pnl: number }[];
  fetchedAt: number;
};

const usd = (n: number, digits = 2) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits });
const signed = (n: number) => `${n >= 0 ? "+" : "−"}${usd(Math.abs(n))}`;
const pct = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(n).toFixed(2)}%`;
const day = (iso: string) => new Date(iso).toLocaleDateString([], { month: "short", day: "numeric" });
const stamp = (iso: string) => new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const PERIOD: Record<string, string> = { DAY: "today's", WEEK: "weekly", MONTH: "monthly", ALL: "all-time" };

function EquityChart({ series, budget, start, end }: { series: Point[]; budget: number; start: string; end: string }) {
  const W = 760, H = 260, L = 92, R = 32, T = 16, B = 30;
  const svg = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);

  const t0 = new Date(start).getTime();
  const t1 = new Date(end).getTime();
  const values = series.map((p) => p.equity).concat(budget);
  const pad = Math.max(budget * 0.005, (Math.max(...values) - Math.min(...values)) * 0.15);
  const lo = Math.min(...values) - pad;
  const hi = Math.max(...values) + pad;
  const x = (iso: string) => L + ((new Date(iso).getTime() - t0) / (t1 - t0)) * (W - L - R);
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);

  const ticks = Array.from({ length: 4 }, (_, i) => lo + ((hi - lo) * (i + 0.5)) / 4);
  const days = Array.from({ length: Math.round((t1 - t0) / 86_400_000) + 1 }, (_, i) => new Date(t0 + i * 86_400_000).toISOString());
  const path = series.map((p, i) => `${i ? "L" : "M"}${x(p.at).toFixed(1)},${y(p.equity).toFixed(1)}`).join(" ");

  function move(e: React.PointerEvent) {
    const box = svg.current!.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    let best = 0;
    series.forEach((p, i) => {
      if (Math.abs(x(p.at) - px) < Math.abs(x(series[best].at) - px)) best = i;
    });
    setHover(best);
  }

  const h = hover !== null ? series[hover] : null;
  return (
    <div className="chart-wrap">
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="chart" onPointerMove={move} onPointerLeave={() => setHover(null)} role="img"
        aria-label={`Portfolio value over the week, now ${usd(series.at(-1)?.equity ?? budget)}`}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="grid" />
            <text x={L - 8} y={y(v) + 4} className="axis" textAnchor="end">{usd(v, 0)}</text>
          </g>
        ))}
        {days.map((d) => (
          <text key={d} x={x(d)} y={H - 8} className="axis" textAnchor="middle">{day(d)}</text>
        ))}
        <line x1={L} x2={W - R} y1={y(budget)} y2={y(budget)} className="baseline" />
        <text x={W - R} y={y(budget) - 6} className="axis" textAnchor="end">Start {usd(budget, 0)}</text>
        <path d={path} className="line" />
        {series.length > 0 && <circle cx={x(series.at(-1)!.at)} cy={y(series.at(-1)!.equity)} r={4} className="dot" />}
        {h && (
          <g>
            <line x1={x(h.at)} x2={x(h.at)} y1={T} y2={H - B} className="cross" />
            <circle cx={x(h.at)} cy={y(h.equity)} r={5} className="dot" />
          </g>
        )}
        <rect x={L} y={T} width={W - L - R} height={H - T - B} fill="transparent" />
      </svg>
      {h && (
        <div className="tip" style={{ left: `${(x(h.at) / W) * 100}%` }}>
          <div className="muted small">{stamp(h.at)}</div>
          <div><strong>{usd(h.equity)}</strong> <span className="muted">{pct(((h.equity - budget) / budget) * 100)}</span></div>
        </div>
      )}
    </div>
  );
}

export default function ShowcasePage() {
  const [data, setData] = useState<Showcase | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/showcase", { cache: "no-store" });
      if (!res.ok) throw new Error(`Could not load (${res.status})`);
      setData({ ...(await res.json()), fetchedAt: Date.now() });
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const timer = setInterval(load, 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [load]);

  const daily = useMemo(() => {
    if (!data?.series.length) return [];
    const byDay = new Map<string, Point>();
    for (const p of data.series) byDay.set(day(p.at), p);
    return [...byDay.entries()];
  }, [data]);

  if (error && !data) return <main className="auth"><p className="error">{error}</p></main>;
  if (!data) return <main className="auth"><p className="muted">Loading…</p></main>;
  if (!data.run) return <main className="auth"><h1>No paper run yet</h1><p className="muted">Check back soon.</p></main>;

  const { run } = data;
  const pnl = data.equity - run.budget;
  const elapsed = Math.min(1, (data.fetchedAt - new Date(run.startsAt).getTime()) / (new Date(run.endsAt).getTime() - new Date(run.startsAt).getTime()));
  const totalDays = Math.round((new Date(run.endsAt).getTime() - new Date(run.startsAt).getTime()) / 86_400_000);
  const dayNum = Math.min(totalDays, Math.floor(elapsed * totalDays) + 1);

  return (
    <main className="shell showcase">
      <div className="topbar">
        <h1>Polymarket Copy Trader</h1>
        <Link className="button" href="/">Paper trade it yourself</Link>
      </div>

      <section className="hero">
        <span className={`pill ${run.ended ? "" : "on"}`}>{run.ended ? "FINISHED" : `LIVE · DAY ${dayNum} OF ${totalDays}`}</span>
        <h2>{totalDays}-day paper run</h2>
        <p className="muted">
          The algorithm trading {usd(run.budget, 0)} of paper money against live Polymarket prices, {day(run.startsAt)} to {day(run.endsAt)}.
          It follows the top traders on Polymarket&apos;s {PERIOD[data.strategy.leaderboard]} profit leaderboard and copies their largest positions.
        </p>
        <div className="progress"><div style={{ width: `${elapsed * 100}%` }} /></div>
      </section>

      <div className="tiles">
        <div className="tile"><div className="label">Portfolio value</div><div className="value">{usd(data.equity)}</div></div>
        <div className="tile"><div className="label">Return</div><div className={`value ${pnl >= 0 ? "good" : "bad"}`}>{pct((pnl / run.budget) * 100)}</div></div>
        <div className="tile"><div className="label">Profit / loss</div><div className={`value ${pnl >= 0 ? "good" : "bad"}`}>{signed(pnl)}</div></div>
        <div className="tile"><div className="label">Trades</div><div className="value">{data.trades}</div></div>
        <div className="tile"><div className="label">Closed: won / lost</div><div className="value">{data.wins} / {data.losses}</div></div>
      </div>

      <section className="card">
        <h2>Portfolio value</h2>
        <p className="muted small">Marked to market every hour. Updates automatically.</p>
        <EquityChart series={data.series} budget={run.budget} start={run.startsAt} end={run.endsAt} />
        <details className="small">
          <summary className="muted">View as table</summary>
          <table>
            <thead><tr><th>Day</th><th className="num">Value</th><th className="num">Return</th></tr></thead>
            <tbody>
              {daily.map(([d, p]) => (
                <tr key={d}><td>{d}</td><td className="num">{usd(p.equity)}</td><td className="num">{pct(((p.equity - run.budget) / run.budget) * 100)}</td></tr>
              ))}
            </tbody>
          </table>
        </details>
      </section>

      <div className="split">
        <section className="card">
          <h2>Traders being copied</h2>
          <p className="muted small">Weighted by profit, no trader above 40% of the budget.</p>
          {data.following.length ? data.following.map((t) => (
            <div key={t.address} className="weight-row">
              <div className="weight-label">
                <a href={`https://polymarket.com/profile/${t.address}`} target="_blank" rel="noreferrer">{t.name.length > 24 ? `${t.name.slice(0, 12)}…` : t.name}</a>
                <span className="num">{(t.weight * 100).toFixed(1)}%</span>
              </div>
              <div className="bar"><div style={{ width: `${t.weight * 100}%` }} /></div>
            </div>
          )) : <p className="empty">Waiting for the first scan.</p>}
        </section>
        <section className="card">
          <h2>How the algorithm works</h2>
          <ol className="steps">
            <li><strong>Pick traders.</strong> Walk Polymarket&apos;s profit leaderboard in rank order, up to {data.strategy.maxTraders} traders. Anyone with nothing worth copying is replaced by the next.</li>
            <li><strong>Weight them.</strong> Bigger winners get a bigger share of the budget, capped at 40% each.</li>
            <li><strong>Copy their positions.</strong> Each share is split across that trader&apos;s {data.strategy.maxPositions} largest open positions, sized by value. Only markets that settle within 60 days and cost 90¢ or less, and no more than 10% of the budget in any one market.</li>
            <li><strong>Follow every move.</strong> Every five minutes it buys what they buy and sells when they exit.</li>
          </ol>
        </section>
      </div>

      <section className="card">
        <h2>Open positions</h2>
        {data.open.length ? (
          <div className="scroll"><table>
            <thead><tr><th>Market</th><th>Outcome</th><th>Copied from</th><th className="num">Cost</th><th className="num">Value</th><th className="num">P&amp;L</th></tr></thead>
            <tbody>{data.open.map((p, i) => (
              <tr key={i}><td className="wrap">{p.title}</td><td>{p.outcome}</td><td>{p.trader}</td><td className="num">{usd(p.cost)}</td><td className="num">{usd(p.value)}</td>
                <td className={`num ${p.value - p.cost >= 0 ? "good" : "bad"}`}>{signed(p.value - p.cost)}</td></tr>
            ))}</tbody>
          </table></div>
        ) : <p className="empty">No open positions.</p>}
      </section>

      <section className="card">
        <h2>Trade log</h2>
        {data.orders.length ? (
          <div className="scroll"><table>
            <thead><tr><th>Time</th><th>Action</th><th>Market</th><th className="num">Price</th><th className="num">Total</th></tr></thead>
            <tbody>{data.orders.map((o, i) => (
              <tr key={i}><td className="small" style={{ whiteSpace: "nowrap" }}>{stamp(o.created_at)}</td>
                <td>{o.side === "SETTLE" ? "Settled" : o.side === "BUY" ? "Bought" : "Sold"}</td>
                <td className="wrap">{o.title} <span className="muted">· {o.outcome} · via {o.trader_name}</span></td>
                <td className="num">{o.side === "SETTLE" ? "—" : `${(o.price * 100).toFixed(1)}¢`}</td><td className="num">{usd(o.usd)}</td></tr>
            ))}</tbody>
          </table></div>
        ) : <p className="empty">No trades yet.</p>}
      </section>

      <p className="small muted footnote">
        Paper trading: no real money is used. Fills are simulated against Polymarket&apos;s live order book. Past results do not
        predict future returns and nothing here is investment advice.
      </p>
    </main>
  );
}
