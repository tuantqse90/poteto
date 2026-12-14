import { describe, expect, it } from "bun:test";
import { age, checkLines, summarize, usd, verdictOf } from "../src/check";
import type { PoolRow, TokenInfo } from "../src/market";

const NOW = Date.UTC(2026, 11, 14, 12);
const flow = { buys: null, sells: null, buyers: null, sellers: null };
const zero = { m5: null, m15: null, m30: null, h1: null, h6: null, h24: null };
const pool = (o: Partial<PoolRow> = {}): PoolRow => ({
  pool: "pool", name: "X / SOL", dex: null, dexName: null, mint: "mint", symbol: "X", tokenName: null, image: null, quoteMint: null, quoteSymbol: "SOL",
  priceUsd: 1, liquidityUsd: 1_200_000, fdvUsd: null, marketCapUsd: null, change: zero, volumeUsd: { ...zero, h24: 3_400_000 },
  tx: { m5: flow, m15: flow, m30: flow, h1: flow, h6: flow, h24: flow }, buyShare1hPct: null, createdAt: NOW - 214 * 86_400_000, ...o,
});
const info = (o: Partial<TokenInfo> = {}): TokenInfo => ({
  mint: "mint", name: "X", symbol: "X", image: null, coingeckoId: null, holders: 12_431, top10Pct: 18.2, gtScore: 81.4, verified: true,
  noMintAuthority: true, noFreezeAuthority: true, honeypot: false, devHoldingPct: null, categories: [], graduated: null, graduatedAt: null, graduationPct: null, graduationPool: null,
  twitter: null, website: null, ...o,
});
const by = (lines: ReturnType<typeof checkLines>, id: string) => lines.find((l) => l.id === id)!;

describe("pre-buy check", () => {
  it("a deep, old, widely held token with both authorities renounced checks out, every line with its figure", () => {
    const lines = checkLines([pool()], info(), NOW);
    expect(lines.map((l) => l.id)).toEqual(["liquidity", "volume", "age", "holders", "top10", "mint", "freeze", "honeypot", "score"]);
    expect(lines.every((l) => l.level === "ok")).toBe(true);
    expect(by(lines, "liquidity").value).toBe("$1.20M");
    expect(by(lines, "volume").value).toBe("$3.40M");
    expect(by(lines, "age").value).toBe("214 days ago");
    expect(by(lines, "holders").value).toBe("12,431");
    expect(by(lines, "top10").value).toBe("18.2%");
    expect(by(lines, "mint").value).toBe("Renounced");
    expect(by(lines, "score").value).toBe("81 / 100");
    expect(verdictOf(lines)).toEqual({ level: "ok", label: "Checks out", pass: 9, warn: 0, fail: 0, unknown: 0 });
  });

  it("the bars: liquidity 100k / 20k, volume 50k / 5k, holders 1,000 / 200, top 10 at 30% / 50%, age 7 days / 1 day, score 70 / 40", () => {
    const lvl = (p: Partial<PoolRow>, i: Partial<TokenInfo>, id: string) => by(checkLines([pool(p)], info(i), NOW), id).level;
    expect([lvl({ liquidityUsd: 100_000 }, {}, "liquidity"), lvl({ liquidityUsd: 99_999 }, {}, "liquidity"), lvl({ liquidityUsd: 19_999 }, {}, "liquidity")]).toEqual(["ok", "warn", "bad"]);
    expect([lvl({ volumeUsd: { ...zero, h24: 50_000 } }, {}, "volume"), lvl({ volumeUsd: { ...zero, h24: 5_000 } }, {}, "volume"), lvl({ volumeUsd: { ...zero, h24: 4_999 } }, {}, "volume")]).toEqual(["ok", "warn", "bad"]);
    expect([lvl({}, { holders: 1_000 }, "holders"), lvl({}, { holders: 200 }, "holders"), lvl({}, { holders: 199 }, "holders")]).toEqual(["ok", "warn", "bad"]);
    expect([lvl({}, { top10Pct: 30 }, "top10"), lvl({}, { top10Pct: 50 }, "top10"), lvl({}, { top10Pct: 50.1 }, "top10")]).toEqual(["ok", "warn", "bad"]);
    expect([lvl({ createdAt: NOW - 7 * 86_400_000 }, {}, "age"), lvl({ createdAt: NOW - 86_400_000 }, {}, "age"), lvl({ createdAt: NOW - 3 * 3_600_000 }, {}, "age")]).toEqual(["ok", "warn", "bad"]);
    expect([lvl({}, { gtScore: 70 }, "score"), lvl({}, { gtScore: 40 }, "score"), lvl({}, { gtScore: 39.9 }, "score")]).toEqual(["ok", "warn", "bad"]);
  });

  it("an active authority is a warning, not a failure (stablecoins keep both); two warnings still check out", () => {
    const lines = checkLines([pool()], info({ noMintAuthority: false, noFreezeAuthority: false }), NOW);
    expect([by(lines, "mint").level, by(lines, "mint").value, by(lines, "mint").note]).toEqual(["warn", "Active", "The issuer can print more"]);
    expect(by(lines, "freeze").note).toBe("The issuer can freeze tokens");
    expect(verdictOf(lines)).toMatchObject({ level: "ok", pass: 7, warn: 2 });
  });

  it("verdict: one failed line or three warnings is a caution; two failed lines or a reported sell block is high risk", () => {
    expect(verdictOf(checkLines([pool({ liquidityUsd: 5_000 })], info(), NOW))).toMatchObject({ level: "warn", label: "Be careful", fail: 1 });
    expect(verdictOf(checkLines([pool({ liquidityUsd: 50_000, volumeUsd: { ...zero, h24: 10_000 } })], info({ holders: 500 }), NOW))).toMatchObject({ level: "warn", warn: 3, fail: 0 });
    expect(verdictOf(checkLines([pool({ liquidityUsd: 5_000, createdAt: NOW - 3_600_000 })], info(), NOW))).toMatchObject({ level: "bad", label: "High risk", fail: 2 });
    // four passes and five lines with no figure: nothing failed, but too little is known to say it checks out
    const thin = checkLines([pool()], info(), NOW).map((l, i) => (i < 4 ? l : { ...l, level: "unknown" as const }));
    expect(thin.every((l) => l.level === "ok" || l.level === "unknown")).toBe(true);
    expect(verdictOf(thin)).toMatchObject({ level: "warn", label: "Be careful", pass: 4, fail: 0, unknown: 5 });
    expect(verdictOf(thin.map((l, i) => (i === 4 ? { ...l, level: "ok" as const } : l)))).toMatchObject({ level: "ok", pass: 5, unknown: 4 });
    const honey = checkLines([pool()], info({ honeypot: true }), NOW);
    expect(by(honey, "honeypot").value).toBe("Reported");
    expect(verdictOf(honey)).toMatchObject({ level: "bad", fail: 1 });
  });

  it("what CoinGecko does not know is shown as unknown, and a token nothing is known about never checks out", () => {
    const noInfo = checkLines([pool()], null, NOW);
    expect(noInfo.filter((l) => l.level === "unknown").map((l) => l.id)).toEqual(["holders", "top10", "mint", "freeze", "honeypot", "score"]);
    expect(by(noInfo, "holders").note).toBe("CoinGecko has no figure");
    expect(verdictOf(noInfo)).toMatchObject({ level: "warn", label: "Be careful", pass: 3, unknown: 6 }); // three passes of nine: too little is known
    expect(verdictOf(checkLines([], null, NOW))).toMatchObject({ level: "warn", pass: 0, unknown: 9 });
  });

  it("liquidity and volume add up over every pool CoinGecko returned; the age is the oldest pool's", () => {
    const rows = [pool({ liquidityUsd: 60_000, volumeUsd: { ...zero, h24: 30_000 }, createdAt: NOW - 2 * 86_400_000 }), pool({ liquidityUsd: 50_000, volumeUsd: { ...zero, h24: 25_000 }, createdAt: NOW - 30 * 86_400_000 }), pool({ liquidityUsd: null, volumeUsd: zero, createdAt: null })];
    expect(summarize(rows)).toEqual({ pools: 3, liquidityUsd: 110_000, volume24hUsd: 55_000, firstPoolAt: NOW - 30 * 86_400_000 });
    const lines = checkLines(rows, info(), NOW);
    expect([by(lines, "liquidity").level, by(lines, "liquidity").value]).toEqual(["ok", "$110.0K in 3 pools"]);
    expect([by(lines, "volume").level, by(lines, "age").value]).toEqual(["ok", "30 days ago"]);
    expect(summarize([])).toEqual({ pools: 0, liquidityUsd: null, volume24hUsd: null, firstPoolAt: null });
  });

  it("figures read the way a person says them", () => {
    expect([usd(950), usd(48_200), usd(1_234_567), usd(2_500_000_000)]).toEqual(["$950", "$48.2K", "$1.23M", "$2.50B"]);
    expect([age(40_000), age(12 * 60_000), age(3 * 3_600_000), age(5 * 86_400_000), age(900 * 86_400_000)]).toEqual(["1 minute", "12 minutes", "3 hours", "5 days", "2.5 years"]);
  });
});
