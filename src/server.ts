// HTTP: the page, the chat stream, the pre-buy check, swap quotes and market data.
import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import { ask, type AskEvent } from "./agent";
import { config, providerName, viaLabel } from "./config";
import { allowToday, readShare, refundAsk, saveFeedback, saveShare, session, spendAsk } from "./store";
import { cleanShare } from "./share";
import { CATS, suggestions, type Cat } from "./suggest";
import { ledger } from "./rpc/ledger";
import { activeTools } from "./tools";
import { trade } from "./trade/routes";
import { logos } from "./logos";
import { market } from "./marketRoutes";
import { check } from "./checkRoutes";
import { cgPlan } from "./coingecko";

export const app = new Hono();

const SESSION_RE = /^[A-Za-z0-9:_-]{8,120}$/;
const sessionOf = (h: string | undefined) => (h && SESSION_RE.test(h) ? h : null);
const AskBody = z.object({
  question: z.string().trim().min(1).max(2000),
  history: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(8000) })).max(12).optional(),
});

app.get("/v1/config", (c) => c.json({
  appName: config.appName(),
  asks: { free: config.freeAsks(), unlimited: config.unlimitedAsks() },
  tools: activeTools().map((t) => ({ name: t.name, via: viaLabel(t.via, t.provider) })),
}));

app.get("/v1/session", (c) => {
  const id = sessionOf(c.req.header("x-session"));
  if (!id) return c.json({ error: "bad_session", message: "send X-Session (8-120 chars: letters, digits, : _ -)" }, 400);
  return c.json(session(id));
});

app.get("/v1/suggest", async (c) => {
  const cat = String(c.req.query("cat") ?? "trending") as Cat;
  if (!(CATS as readonly string[]).includes(cat)) return c.json({ error: "bad_request", message: `cat must be one of ${CATS.join(", ")}` }, 400);
  return c.json({ cat, items: await suggestions(cat) }, 200, { "Cache-Control": "public, max-age=120" });
});

app.post("/v1/share", async (c) => {
  const id = sessionOf(c.req.header("x-session"));
  const raw = await c.req.text();
  if (!id || raw.length > 400_000) return c.json({ error: "bad_request", message: "send X-Session and a chat under 400 KB" }, 400);
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return c.json({ error: "bad_request", message: "not JSON" }, 400); }
  const share = cleanShare(body);
  if (!share) return c.json({ error: "bad_request", message: "nothing to share" }, 400);
  const sid = saveShare(id, JSON.stringify(share));
  if (!sid) return c.json({ error: "rate_limited", message: "Too many shared chats today." }, 429);
  return c.json({ id: sid, url: `${new URL(c.req.url).origin.replace(/^http:\/\/(?!localhost|127\.)/, "https://")}/?s=${sid}` });
});
app.get("/v1/share/:id", (c) => {
  const id = c.req.param("id");
  const body = /^[0-9a-f]{12}$/.test(id) ? readShare(id) : null;
  return body ? c.body(body, 200, { "Content-Type": "application/json", "Cache-Control": "public, max-age=300" }) : c.json({ error: "not_found" }, 404);
});

app.post("/v1/feedback", async (c) => {
  const id = sessionOf(c.req.header("x-session"));
  const b = await c.req.json().catch(() => ({}));
  const rating = b.rating === "up" || b.rating === "down" ? b.rating : null;
  const question = typeof b.question === "string" ? b.question.trim() : "";
  if (!id || !rating || !question) return c.json({ error: "bad_request", message: "send X-Session, question and rating up | down" }, 400);
  saveFeedback(id, question, rating);
  return c.json({ ok: true });
});

app.post("/v1/ask", async (c) => {
  const parsed = AskBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "bad_request", message: "body must be { question, history? }" }, 400);
  const id = sessionOf(c.req.header("x-session"));
  if (!id) return c.json({ error: "bad_session", message: "send X-Session (8-120 chars: letters, digits, : _ -)" }, 400);
  if (session(id).freeLeft <= 0 && !config.unlimitedAsks()) return c.json({ error: "no_asks_left", message: "This session has used its free asks.", session: session(id) }, 429);
  // the reverse proxy sets X-Forwarded-For to the caller's address; without a proxy everyone is "local"
  const addr = (c.req.header("x-forwarded-for") ?? "").split(",")[0]!.trim().slice(0, 64) || "local";
  if (!allowToday(`ip:${addr}`, config.asksPerAddressDaily())) return c.json({ error: "too_many", message: "Too many questions from this network today. Come back tomorrow.", session: session(id) }, 429);
  if (!allowToday("all", config.asksDaily())) return c.json({ error: "too_many", message: "Poteto has answered its limit for today. Come back tomorrow.", session: session(id) }, 429);
  const spent = spendAsk(id);
  if (!spent.ok) return c.json({ error: "no_asks_left", message: "This session has used its free asks.", session: session(id) }, 429);
  c.header("X-Session", id);
  return streamSSE(c, async (stream) => {
    let failed = false;
    // one writer at a time; a ping every 15 s keeps proxies from cutting a turn whose tool runs long
    let chain: Promise<unknown> = Promise.resolve();
    const write = (event: string, data: unknown) => (chain = chain.then(() => stream.writeSSE({ event, data: JSON.stringify(data) })).catch(() => {}));
    const beat = setInterval(() => { void write("ping", {}); }, 15_000);
    try {
      await ask(parsed.data.question, parsed.data.history ?? [], async (e: AskEvent) => {
        if (e.type === "error") failed = true;
        await write(e.type, e.type === "answer" ? { ...e, session: session(id) } : e);
      }, { session: id });
      if (failed) refundAsk(id, spent.source!);
      await write("done", { session: session(id) });
    } finally { clearInterval(beat); }
  });
});

app.route("/v1/check", check); // the pre-buy check: nine yes / no lines about a token, each with the CoinGecko figure behind it
app.route("/v1/trade", trade); // the trade ticket: Jupiter quote, wallet balances, build, relay, status; the person's own wallet signs
app.route("/v1/market", market); // Solana market data from CoinGecko: trending, new pools, token, candles, usage
app.route("/v1/logo", logos); // a token's real picture

app.get("/v1/status", (c) => c.json({ rpc: ledger() }));

// The page must never be served stale by a CDN; assets carry ?v= so they can be cached briefly.
app.use("/*", async (c, next) => {
  await next();
  const p = new URL(c.req.url).pathname;
  if (p === "/" || p.endsWith(".html")) c.header("Cache-Control", "no-cache");
  else if (/\.(js|css)$/.test(p)) c.header("Cache-Control", "public, max-age=300");
});
app.use("/*", serveStatic({ root: "./public" }));

if (import.meta.main) {
  const port = config.port();
  Bun.serve({ port, fetch: app.fetch, idleTimeout: 120 });
  console.log(`${config.appName()} on http://localhost:${port} · Solana RPC ${providerName(config.solanaRpcUrl())} · CoinGecko ${cgPlan()}`);
}
