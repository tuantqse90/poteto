// The pre-buy check: nine plain lines about one Solana token, each with the CoinGecko figure behind it. No model is
// involved, so the same token and the same data always give the same lines. A line is ok, warn, bad or unknown (CoinGecko
// has no figure); the verdict is counted from the lines, never guessed.
import type { PoolRow, TokenInfo } from "./market";

export type Level = "ok" | "warn" | "bad" | "unknown";
/** `src`: 1 = the pools request, 2 = the token info request (the numbers in the response's `sources`). */
export interface CheckLine { id: string; label: string; level: Level; value: string; note: string; src: 1 | 2 }
export interface Verdict { level: "ok" | "warn" | "bad"; label: string; pass: number; warn: number; fail: number; unknown: number }

export const usd = (v: number): string => (v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}K` : `$${v.toFixed(0)}`);
const int = (v: number): string => Math.round(v).toLocaleString("en-US");
export const age = (ms: number): string => {
  const m = Math.max(1, Math.round(ms / 60_000));
  if (m < 60) return `${m} minute${m === 1 ? "" : "s"}`;
  if (m < 2880) { const h = Math.round(m / 60); return `${h} hour${h === 1 ? "" : "s"}`; }
  const d = Math.round(m / 1440);
  return d < 730 ? `${d} days` : `${(d / 365).toFixed(1)} years`;
};

const NONE = "CoinGecko has no figure";
/** A figure against two bars: at or past `good` is ok, at or past `fair` is warn, else bad. `rising` false flips it (lower is better). */
function grade(v: number | null, good: number, fair: number, rising = true): Level {
  if (v == null) return "unknown";
  if (rising) return v >= good ? "ok" : v >= fair ? "warn" : "bad";
  return v <= good ? "ok" : v <= fair ? "warn" : "bad";
}
const pick = (level: Level, ok: string, warn: string, bad: string): string => (level === "ok" ? ok : level === "warn" ? warn : level === "bad" ? bad : NONE);

/** What the token's pools add up to: liquidity and 24 hour volume over every pool CoinGecko returned, and its oldest pool. */
export interface PoolsSummary { pools: number; liquidityUsd: number | null; volume24hUsd: number | null; firstPoolAt: number | null }
export function summarize(rows: PoolRow[]): PoolsSummary {
  const sum = (xs: (number | null)[]) => { const ys = xs.filter((x): x is number => x != null); return ys.length ? ys.reduce((a, b) => a + b, 0) : null; };
  const born = rows.map((r) => r.createdAt).filter((x): x is number => x != null);
  return { pools: rows.length, liquidityUsd: sum(rows.map((r) => r.liquidityUsd)), volume24hUsd: sum(rows.map((r) => r.volumeUsd.h24)), firstPoolAt: born.length ? Math.min(...born) : null };
}

/** The lines for one token from its pools and CoinGecko's token info (either may be missing). */
export function checkLines(rows: PoolRow[], info: TokenInfo | null, now = Date.now()): CheckLine[] {
  const m = summarize(rows);
  const liq = m.liquidityUsd, vol = m.volume24hUsd;
  const ageMs = m.firstPoolAt != null ? now - m.firstPoolAt : null;
  const inPools = m.pools > 1 ? ` in ${m.pools} pools` : "";
  const liqL = grade(liq, 100_000, 20_000), volL = grade(vol, 50_000, 5_000);
  const holdL = grade(info?.holders ?? null, 1_000, 200), topL = grade(info?.top10Pct ?? null, 30, 50, false);
  const ageL = grade(ageMs, 7 * 86_400_000, 86_400_000), scoreL = grade(info?.gtScore ?? null, 70, 40);
  const auth = (renounced: boolean | null | undefined): Level => (renounced == null ? "unknown" : renounced ? "ok" : "warn");
  const mintL = auth(info?.noMintAuthority), freezeL = auth(info?.noFreezeAuthority);
  const honeyL: Level = info?.honeypot == null ? "unknown" : info.honeypot ? "bad" : "ok";
  const state = (l: Level) => (l === "unknown" ? "Unknown" : l === "ok" ? "Renounced" : "Active");
  return [
    { id: "liquidity", label: "Liquidity", level: liqL, value: liq == null ? "Unknown" : `${usd(liq)}${inPools}`, src: 1,
      note: pick(liqL, "Deep enough to sell into", "Thin: a big sell moves the price", "Very thin: you may not get out") },
    { id: "volume", label: "Traded in 24 hours", level: volL, value: vol == null ? "Unknown" : usd(vol), src: 1,
      note: pick(volL, "An active market", "A quiet market", "Almost nobody is trading it") },
    { id: "age", label: "Trading since", level: ageL, value: ageMs == null ? "Unknown" : `${age(ageMs)} ago`, src: 1,
      note: pick(ageL, "It has traded for a while", "Only days old", "Launched within a day") },
    { id: "holders", label: "Holders", level: holdL, value: info?.holders == null ? "Unknown" : int(info.holders), src: 2,
      note: pick(holdL, "Widely held", "Few holders", "Very few holders") },
    { id: "top10", label: "Top 10 wallets", level: topL, value: info?.top10Pct == null ? "Unknown" : `${info.top10Pct.toFixed(1)}%`, src: 2,
      note: pick(topL, "Supply is spread out", "Concentrated (pools and exchanges count too)", "A few wallets hold most of it") },
    { id: "mint", label: "Mint authority", level: mintL, value: state(mintL), src: 2,
      note: pick(mintL, "Nobody can print more", "The issuer can print more", "") },
    { id: "freeze", label: "Freeze authority", level: freezeL, value: state(freezeL), src: 2,
      note: pick(freezeL, "Nobody can freeze your tokens", "The issuer can freeze tokens", "") },
    { id: "honeypot", label: "Sell block", level: honeyL, value: honeyL === "unknown" ? "Unknown" : honeyL === "ok" ? "None reported" : "Reported", src: 2,
      note: pick(honeyL, "Selling is not blocked", "", "Reported as a honeypot: you may not be able to sell") },
    { id: "score", label: "CoinGecko trust score", level: scoreL, value: info?.gtScore == null ? "Unknown" : `${Math.round(info.gtScore)} / 100`, src: 2,
      note: pick(scoreL, "A good score", "A middling score", "A low score") },
  ];
}

/** Counted from the lines: a reported sell block or two failed lines is high risk; one failed line or three warnings is a
 *  caution; and so is a check where fewer than half the lines pass, because too little is known to call it clean.
 *  Otherwise the checks came back clean. */
export function verdictOf(lines: CheckLine[]): Verdict {
  const n = (l: Level) => lines.filter((x) => x.level === l).length;
  const pass = n("ok"), warn = n("warn"), fail = n("bad"), unknown = n("unknown");
  const honeypot = lines.some((x) => x.id === "honeypot" && x.level === "bad");
  const level = honeypot || fail >= 2 ? "bad" : fail === 1 || warn >= 3 || pass * 2 < lines.length ? "warn" : "ok";
  return { level, label: level === "bad" ? "High risk" : level === "warn" ? "Be careful" : "Checks out", pass, warn, fail, unknown };
}
