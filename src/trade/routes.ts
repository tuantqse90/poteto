// /v1/trade/*: the token list, a Jupiter quote, and the build → relay → status steps of a swap the person signs.
import { Hono } from "hono";
import { TradeError } from "./amounts";
import { TRADE_CHAINS, type TradeChain } from "./chains";
import { solBalances, solBuild, solQuote, solSend, solStatus, solTokens } from "./solana";

export const trade = new Hono();

const fail = (c: any, e: unknown) => {
  if (e instanceof TradeError) return c.json({ error: "trade", message: e.message }, e.status);
  return c.json({ error: "upstream", message: String((e as Error)?.message ?? e).replace(/(https?|wss?):\/\/\S+/g, "[endpoint]").slice(0, 200) }, 502);
};
const chainOf = (v: string | undefined): TradeChain => {
  const k = String(v ?? "").toLowerCase();
  if (!(TRADE_CHAINS as string[]).includes(k)) throw new TradeError(`chain must be one of ${TRADE_CHAINS.join(", ")}`);
  return k as TradeChain;
};
const slip = (v: string | undefined) => { const n = Math.round(Number(v ?? 50)); return Number.isFinite(n) && n >= 1 && n <= 1000 ? n : 50; };

trade.get("/chains", (c) => c.json({ chains: [{ key: "solana", name: "Solana", kind: "solana", provider: "Jupiter" }] }));

trade.get("/tokens", async (c) => {
  try {
    chainOf(c.req.query("chain") ?? "solana");
    return c.json({ chain: "solana", tokens: await solTokens((c.req.query("q") ?? "").trim().toLowerCase()) });
  } catch (e) { return fail(c, e); }
});

trade.get("/quote", async (c) => {
  try {
    chainOf(c.req.query("chain") ?? "solana");
    return c.json(await solQuote(c.req.query("in") ?? "", c.req.query("out") ?? "", c.req.query("amount") ?? "", slip(c.req.query("slippageBps"))));
  } catch (e) { return fail(c, e); }
});

trade.post("/sol/build", async (c) => {
  try {
    const b = await c.req.json().catch(() => ({}));
    return c.json(await solBuild(String(b.quoteId ?? ""), String(b.user ?? "")));
  } catch (e) { return fail(c, e); }
});

trade.post("/sol/send", async (c) => {
  try {
    const b = await c.req.json().catch(() => ({}));
    return c.json(await solSend(String(b.transaction ?? "")));
  } catch (e) { return fail(c, e); }
});

// what the connected wallet holds of the tokens on the ticket (read only: a public address in, public balances out)
trade.get("/sol/balances", async (c) => {
  try {
    return c.json(await solBalances(c.req.query("owner") ?? "", (c.req.query("mints") ?? "").split(",")));
  } catch (e) { return fail(c, e); }
});

trade.get("/sol/status", async (c) => {
  try {
    const sig = c.req.query("sig") ?? "";
    if (!/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(sig)) throw new TradeError("sig must be a Solana signature");
    return c.json(await solStatus(sig));
  } catch (e) { return fail(c, e); }
});
