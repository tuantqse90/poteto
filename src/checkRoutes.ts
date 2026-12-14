// GET /v1/check/:mint — the pre-buy check for one Solana token: its main pool on CoinGecko, CoinGecko's token info, and the
// nine lines counted from them (src/check.ts). Two CoinGecko requests, both listed in `sources` with a link anyone can open.
import { Hono } from "hono";
import { ATTRIBUTION, CgError, type CgSource } from "./coingecko";
import { tokenInfo, tokenPools } from "./market";
import { checkLines, summarize, verdictOf } from "./check";

export const check = new Hono();
const ADDR = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const sourceOf = (n: number, s: CgSource) => ({ n, label: `CoinGecko · ${s.endpoint}`, url: s.open, at: s.at });

check.get("/:mint", async (c) => {
  const mint = c.req.param("mint");
  if (!ADDR.test(mint)) return c.json({ error: "bad_mint", message: "send a Solana mint address" }, 400);
  try {
    const [pools, info] = await Promise.all([tokenPools(mint), tokenInfo(mint).catch(() => null)]);
    const pool = pools.data[0] ?? null;
    // no pool on CoinGecko means nothing to count: a wallet, a mint that never traded, or a stablecoin asked by its own address
    if (!pool) return c.json({ error: "not_found", message: "CoinGecko lists no pool for this token" }, 404);
    const lines = checkLines(pools.data, info?.data ?? null);
    return c.json({
      mint, symbol: pool?.symbol ?? info?.data.symbol ?? null, name: info?.data.name ?? pool?.tokenName ?? null, image: info?.data.image ?? pool?.image ?? null,
      pool: pool ? { address: pool.pool, name: pool.name, dex: pool.dexName, priceUsd: pool.priceUsd, change1hPct: pool.change.h1, change24hPct: pool.change.h24, marketCapUsd: pool.marketCapUsd, fdvUsd: pool.fdvUsd } : null,
      market: summarize(pools.data), verdict: verdictOf(lines), lines,
      sources: [sourceOf(1, pools.source), ...(info ? [sourceOf(2, info.source)] : [])],
      at: pools.at, attribution: ATTRIBUTION,
    }, 200, { "Cache-Control": "public, max-age=20" });
  } catch (e) {
    const status = e instanceof CgError ? (e.status === 404 ? 404 : e.status === 429 ? 429 : 502) : 500;
    return c.json({ error: status === 404 ? "not_found" : status === 429 ? "rate_limited" : "unavailable", message: String((e as Error)?.message ?? e).slice(0, 160) }, status);
  }
});
