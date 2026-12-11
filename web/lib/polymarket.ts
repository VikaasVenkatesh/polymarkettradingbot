const DATA_API = "https://data-api.polymarket.com/v2"; // v1 was retired in November 2026
const CLOB_API = "https://clob.polymarket.com";
const GAMMA_API = "https://gamma-api.polymarket.com";

export type Trader = { rank: number; address: string; name: string; pnl: number; volume: number };

export type TraderPosition = {
  asset: string;
  conditionId: string;
  title: string;
  outcome: string;
  size: number;
  avgPrice: number;
  curPrice: number;
  currentValue: number;
  redeemable: boolean;
  endDate?: string;
};

export type Book = {
  bids: { price: number; size: number }[]; // best first
  asks: { price: number; size: number }[]; // best first
  tickSize: string;
  negRisk: boolean;
  minOrderSize: number;
};

async function getJson(url: string, timeoutMs = 10_000): Promise<unknown> {
  let res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
  // Rate limited: back off once before giving up.
  if (res.status === 429) {
    await new Promise((r) => setTimeout(r, 2000));
    res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
  }
  if (!res.ok) throw new Error(`${res.status} from ${new URL(url).pathname}`);
  return res.json();
}

export const PERIODS = ["DAY", "WEEK", "MONTH", "ALL"] as const;
export type Period = (typeof PERIODS)[number];

/** The most profitable traders over the period, as shown on polymarket.com/leaderboard. */
export async function fetchLeaderboard(period: Period, limit: number): Promise<Trader[]> {
  const res = (await getJson(
    `${DATA_API}/leaderboard?time_period=${period}&order_by=PNL&limit=${limit}`,
  )) as { data?: Record<string, unknown>[] };
  return (res.data ?? []).map((r, i) => ({
    rank: i + 1,
    address: String(r.user_id).toLowerCase(),
    name: String(r.user_name || r.user_id).slice(0, 40),
    pnl: Number(r.pnl) || 0,
    volume: Number(r.volume) || 0,
  }));
}

/** All of a trader's open positions, largest first. Throws if the request fails. */
export async function fetchTraderPositions(address: string): Promise<TraderPosition[]> {
  const res = (await getJson(
    `${DATA_API}/positions?user=${address}&status=OPEN&limit=500&sort_by=CURRENT_VALUE&sort_direction=DESC`,
    25_000, // traders with hundreds of positions can take well over ten seconds
  )) as { data?: Record<string, unknown>[] };
  if (!Array.isArray(res.data)) throw new Error("unexpected positions payload");
  return res.data.map((r) => ({
    asset: String(r.token_id),
    conditionId: String(r.condition_id),
    title: String(r.title ?? "Unknown market"),
    outcome: String(r.outcome ?? ""),
    size: Number(r.current_size) || 0,
    avgPrice: Number(r.avg_price) || 0,
    curPrice: Number(r.current_price) || 0,
    currentValue: Number(r.current_value) || 0,
    redeemable: Boolean(r.redeemable),
    endDate: r.end_date ? String(r.end_date) : undefined,
  }));
}

/** Order book for a token, or null when the market no longer has one (resolved). */
export async function fetchBook(tokenId: string): Promise<Book | null> {
  const res = await fetch(`${CLOB_API}/book?token_id=${tokenId}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${res.status} from /book`);
  const b = (await res.json()) as Record<string, unknown>;
  const side = (rows: unknown, dir: 1 | -1) =>
    ((rows as { price: string; size: string }[]) ?? [])
      .map((l) => ({ price: Number(l.price), size: Number(l.size) }))
      .sort((x, y) => dir * (x.price - y.price));
  return {
    bids: side(b.bids, -1),
    asks: side(b.asks, 1),
    tickSize: String(b.tick_size ?? "0.01"),
    negRisk: Boolean(b.neg_risk),
    minOrderSize: Number(b.min_order_size) || 0,
  };
}

/** Midpoint price for a token, or null when there is no live order book. */
export async function fetchMidpoint(tokenId: string): Promise<number | null> {
  try {
    const m = (await getJson(`${CLOB_API}/midpoint?token_id=${tokenId}`)) as Record<string, unknown>;
    const mid = Number(m.mid);
    return Number.isFinite(mid) && m.mid !== undefined ? mid : null;
  } catch {
    return null;
  }
}

/** Final payout per share (1 or 0) once a market has resolved, otherwise null. */
export async function fetchResolution(conditionId: string, outcome: string): Promise<number | null> {
  return (await fetchResult(conditionId, outcome))?.payout ?? null;
}

/** A resolved market's payout per share for this outcome, and when it closed. */
export async function fetchResult(
  conditionId: string,
  outcome: string,
): Promise<{ payout: number; closedAt: string | null } | null> {
  const markets = (await getJson(`${GAMMA_API}/markets?condition_ids=${conditionId}&closed=true`)) as Record<string, unknown>[];
  const m = markets?.[0];
  if (!m || !m.closed) return null;
  try {
    const outcomes = JSON.parse(String(m.outcomes)) as string[];
    const prices = (JSON.parse(String(m.outcomePrices)) as string[]).map(Number);
    const price = prices[outcomes.indexOf(outcome)];
    // Only trust a settled 1/0 price; anything in between is still disputed.
    const payout = price >= 0.99 ? 1 : price <= 0.01 ? 0 : null;
    if (payout === null) return null;
    const closedAt = m.closedTime ? new Date(String(m.closedTime)).toISOString() : null;
    return { payout, closedAt };
  } catch {
    return null;
  }
}

export type Geo = { blocked: boolean; country: string };

/** Whether Polymarket accepts orders from wherever this server is running. */
export async function fetchGeoblock(): Promise<Geo> {
  try {
    const g = (await getJson("https://polymarket.com/api/geoblock")) as Record<string, unknown>;
    return { blocked: Boolean(g.blocked), country: String(g.country ?? "?") };
  } catch {
    // Fail closed: if we can't confirm the region is allowed, don't trade.
    return { blocked: true, country: "unknown" };
  }
}
