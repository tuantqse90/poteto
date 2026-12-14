// The trade ticket: one dark card in the chat that buys or sells a token. Jupiter quotes the route, the person's own
// wallet signs. The server builds the transaction and relays only what it built; no key ever reaches this page or the server.
import { esc, fmtPrice, fmtUsd, icon, pctText, shortId, sleep, tlogo, USDC, SOL } from "./lib.js";

const SOLSCAN = "https://solscan.io/tx/";
/** What a token is bought with or sold for. */
const CCY = {
  [USDC]: { mint: USDC, symbol: "USDC", presets: ["10", "25", "100"], money: true },
  [SOL]: { mint: SOL, symbol: "SOL", presets: ["0.1", "0.5", "1"], money: false },
};
const SLIPS = [50, 100, 300]; // basis points
const FEE_RESERVE = 10_000_000n; // lamports kept back when SOL itself is spent
const LOW_SOL = 2_000_000n;      // under this a wallet cannot pay for a swap

const b64ToBytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const bytesToB64 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
const extensions = () => [["Phantom", window.phantom?.solana], ["Solflare", window.solflare], ["Backpack", window.backpack]].filter(([, p]) => p);
const cancelled = (e) => e?.code === 4001 || /user rejected|rejected the request|denied|cancel/i.test(e?.message ?? "");
const compact = (v) => { const n = Number(v); if (!Number.isFinite(n)) return String(v); return n >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e4 ? n.toLocaleString("en-US", { maximumFractionDigits: 0 }) : n >= 1 ? n.toLocaleString("en-US", { maximumFractionDigits: 3 }) : String(+n.toPrecision(4)); };
// amounts stay decimal strings and whole units: a share of a balance is cut on the integer, never on a float
const toRaw = (s, d) => { s = String(s ?? ""); if (!/^\d*\.?\d*$/.test(s) || !s || s === ".") return null; const [i, f = ""] = s.split("."); return BigInt((i || "0") + f.slice(0, d).padEnd(d, "0")); };
const fromRaw = (raw, d) => { const s = raw.toString().padStart(d + 1, "0"); const i = s.slice(0, s.length - d), f = d ? s.slice(s.length - d).replace(/0+$/, "") : ""; return f ? `${i}.${f}` : i; };

// ── the wallet, shared by every ticket on the page ──
let wallet = null; // { name, provider, key }
let held = null;   // the last balance request: { key, at, p }
const tickets = new Set(); // what each ticket runs when the wallet changes
const hooked = new WeakSet();
const walletChanged = () => { held = null; for (const f of [...tickets]) f(); };
async function connect(name) {
  const p = extensions().find(([n]) => n === name)?.[1];
  if (!p) throw new Error(`${name} is not in this browser.`);
  await p.connect();
  wallet = { name, provider: p, key: p.publicKey.toString() };
  if (!hooked.has(p)) {
    hooked.add(p);
    p.on?.("accountChanged", (pk) => { if (wallet?.provider !== p) return; wallet = pk ? { name, provider: p, key: pk.toString() } : null; walletChanged(); });
    p.on?.("disconnect", () => { if (wallet?.provider !== p) return; wallet = null; walletChanged(); });
  }
  walletChanged();
}
/** What the wallet holds of these mints (and of SOL), asked once for the tickets that want the same thing. */
function balances(mints, fresh = false) {
  if (!wallet) return Promise.resolve(null);
  const key = `${wallet.key}|${[...mints].sort().join(",")}`;
  if (!fresh && held?.key === key && Date.now() - held.at < 15_000) return held.p;
  const p = fetch(`/v1/trade/sol/balances?owner=${wallet.key}&mints=${mints.join(",")}`).then((r) => (r.ok ? r.json() : null)).then((j) => (j?.sol ? j : null)).catch(() => null);
  held = { key, at: Date.now(), p };
  return p;
}

export function confetti(x, y, n = 70) {
  const colors = ["#6B4BFF", "#FFD271", "#12A866", "#F0508A", "#3B9EFF", "#17132B"];
  for (let i = 0; i < n; i++) {
    const el = document.createElement("i"); el.className = "confetti";
    const a = Math.random() * Math.PI * 2, d = 120 + Math.random() * 420;
    el.style.cssText = `background:${colors[i % colors.length]};--x0:${x}px;--y0:${y}px;--x1:${x + Math.cos(a) * d}px;--y1:${y + Math.sin(a) * d * .8 + 260}px;--r:${(Math.random() * 4 - 2).toFixed(2)}turn;--d:${(1.2 + Math.random() * .9).toFixed(2)}s`;
    document.body.append(el); el.addEventListener("animationend", () => el.remove());
  }
}

/** The shape of a ticket while the token's check is still on its way. */
export const ticketSkeleton = () => `<div class="tkt sk" aria-hidden="true"><div class="tkt-in"><div class="tk-main"><div class="tk-h"><span class="sk-d c"></span><span class="sk-d" style="width:9rem;height:1.5rem"></span></div><span class="sk-d f"></span><span class="sk-d f s"></span></div><div class="tk-stub"><span class="sk-d" style="height:2.6rem"></span><span class="sk-d" style="width:70%"></span><span class="sk-d" style="width:85%"></span><span class="sk-d" style="width:60%"></span><span class="sk-d b"></span></div></div></div>`;

/**
 * A trade ticket inside `host`.
 * `token` is the token traded ({ mint, symbol, name, logo, priceUsd, change24hPct }), `verdict` its pre-buy check
 * ({ level, label, pass, total }), `side` "buy" or "sell", `ccy` the mint it is bought with or sold for (USDC or SOL),
 * `amount` whole units of what is paid. `onChange` hears every change of side, currency or amount.
 */
export function tradeTicket(host, { token, verdict = null, side = "buy", ccy = USDC, amount = null, onChange, onVerdict, onDone } = {}) {
  const tokIsSol = token.mint === SOL;
  const S = {
    side: side === "sell" ? "sell" : "buy", ccy: !tokIsSol && CCY[ccy] ? ccy : USDC, amt: { buy: "25", sell: "" }, pct: null, wantPct: null, slip: 50,
    quote: null, err: null, seq: 0, busy: false, done: null, msg: null, bal: undefined, // bal: undefined = not asked, null = no answer
  };
  S.amt.buy = CCY[S.ccy].presets[1];
  if (amount != null && Number(amount) > 0) S.amt[S.side] = String(amount);

  const ch = token.change24hPct;
  host.innerHTML = `<div class="tkt" data-side="${S.side}"><div class="tkt-in">
    <div class="tk-main">
      <div class="tk-h">${tlogo(token.symbol, token.logo, token.mint)}<div class="tk-n"><b title="${esc(token.name ?? token.symbol)}">${esc(token.symbol)}</b><span>${token.priceUsd != null ? `<span>${esc(fmtPrice(token.priceUsd))}</span>` : ""}${ch != null && Number.isFinite(ch) ? `<i class="${ch >= 0 ? "up" : "down"}">${esc(pctText(ch))}</i>` : ""}</span></div>
        <div class="tk-seg" role="tablist" aria-label="Buy or sell"><i></i><button type="button" role="tab" data-side="buy">Buy</button><button type="button" role="tab" data-side="sell">Sell</button></div></div>
      <div class="tk-f pay"><div class="tk-l"><span>You pay</span><button type="button" class="tk-bal" title="Use all of it" hidden></button></div>
        <div class="tk-r"><input class="tk-amt" inputmode="decimal" autocomplete="off" spellcheck="false" placeholder="0" aria-label="Amount you pay"><span class="tk-ts" data-slot="pay"></span></div>
        <div class="tk-ps"></div></div>
      <button type="button" class="tk-flip" title="Switch between buying and selling" aria-label="Switch between buying and selling">${icon("flip")}</button>
      <div class="tk-f get"><div class="tk-l"><span>You get</span><span class="tk-usd"></span></div>
        <div class="tk-r"><b class="tk-out"></b><span class="tk-ts" data-slot="get"></span></div></div>
    </div>
    <div class="tk-stub">
      <button type="button" class="tk-v" title="Open the pre-buy check"></button>
      <dl class="tk-d"></dl>
      <button type="button" class="tk-cta"><i class="fill"></i><span></span></button>
      <div class="tk-ws" hidden></div>
      <p class="tk-note"></p>
      <div class="tk-rc" hidden></div>
    </div></div></div>`;
  const root = host.firstElementChild, q = (s) => root.querySelector(s);
  const input = q(".tk-amt"), out = q(".tk-out"), usd = q(".tk-usd"), ps = q(".tk-ps"), balBtn = q(".tk-bal"), dl = q(".tk-d");
  const cta = q(".tk-cta"), fill = cta.querySelector(".fill"), label = cta.querySelector("span"), note = q(".tk-note"), ws = q(".tk-ws"), rc = q(".tk-rc"), vEl = q(".tk-v");

  const payMint = () => (S.side === "buy" ? S.ccy : token.mint), getMint = () => (S.side === "buy" ? token.mint : S.ccy);
  const paySym = () => (S.side === "buy" ? CCY[S.ccy].symbol : token.symbol), getSym = () => (S.side === "buy" ? token.symbol : CCY[S.ccy].symbol);
  const balOf = (mint) => (!S.bal ? S.bal : mint === SOL ? S.bal.sol : S.bal.tokens?.[mint] ?? null);
  /** What can be spent of the token paid: all of it, less a little SOL for the fee when SOL itself is paid. */
  const spendable = (b) => { const raw = BigInt(b.raw); return payMint() !== SOL ? raw : raw > FEE_RESERVE ? raw - FEE_RESERVE : 0n; };
  const changed = () => onChange?.({ side: S.side, ccy: S.ccy, amount: S.amt[S.side] });
  const say = (html, cls = "") => { S.msg = html ? { html, cls } : null; paintNote(); };
  const fit = () => { const n = input.value.length; input.dataset.len = n > 15 ? "3" : n > 9 ? "2" : "1"; };

  function paintVerdict() {
    const v = verdict;
    vEl.hidden = !v;
    if (v) { vEl.className = `tk-v ${v.level}`; vEl.innerHTML = `<i></i><span>${esc(v.label)}</span><small>${v.pass}/${v.total}</small>`; }
  }
  function paintSide() {
    root.dataset.side = S.side;
    for (const b of root.querySelectorAll(".tk-seg button")) { const on = b.dataset.side === S.side; b.classList.toggle("on", on); b.setAttribute("aria-selected", String(on)); }
    const c = CCY[S.ccy];
    const tok = `<span class="tk-tok">${tlogo(token.symbol, token.logo, token.mint)}<b>${esc(token.symbol)}</b></span>`;
    const cur = tokIsSol ? `<span class="tk-tok">${tlogo(c.symbol, null, c.mint)}<b>${c.symbol}</b></span>`
      : `<button type="button" class="tk-tok sw" data-ccy title="Switch between USDC and SOL" aria-label="${c.symbol}: switch between USDC and SOL">${tlogo(c.symbol, null, c.mint)}<b>${c.symbol}</b>${icon("sel")}</button>`;
    q('[data-slot="pay"]').innerHTML = S.side === "buy" ? cur : tok;
    q('[data-slot="get"]').innerHTML = S.side === "buy" ? tok : cur;
    input.value = S.amt[S.side]; fit();
    paintPresets(); paintBal();
  }
  function paintPresets() {
    const c = CCY[S.ccy];
    ps.innerHTML = S.side === "buy"
      ? c.presets.map((a) => `<button type="button" class="tk-p${S.amt.buy === a ? " on" : ""}" data-a="${a}">${c.money ? "$" : ""}${a}${c.money ? "" : " SOL"}</button>`).join("")
      : [25, 50, 100].map((p) => `<button type="button" class="tk-p${S.pct === p ? " on" : ""}" data-p="${p}">${p === 100 ? "Max" : `${p}%`}</button>`).join("");
  }
  function paintBal() {
    const b = wallet ? balOf(payMint()) : undefined;
    balBtn.hidden = !wallet || b === null;
    balBtn.textContent = b ? `Balance ${compact(b.amount)} ${paySym()}` : "Balance";
    balBtn.classList.toggle("load", !!wallet && b === undefined);
  }
  function paintQuote({ fresh = false } = {}) {
    const qt = S.quote, has = Number(S.amt[S.side]) > 0, loading = has && !qt && !S.err;
    out.classList.toggle("load", loading); out.classList.toggle("zero", !qt && !loading);
    out.textContent = qt ? compact(qt.amountOut) : loading ? "0000" : "0";
    out.title = qt ? `${qt.amountOut} ${getSym()}` : "";
    if (fresh && qt) { out.classList.remove("in"); void out.offsetWidth; out.classList.add("in"); }
    usd.textContent = qt?.valueUsd != null && Number.isFinite(qt.valueUsd) ? `about ${fmtUsd(qt.valueUsd)}` : "";
    const each = qt ? (S.side === "buy" ? Number(qt.amountIn) / Number(qt.amountOut) : Number(qt.amountOut) / Number(qt.amountIn)) : null;
    const price = each == null || !Number.isFinite(each) || each <= 0 ? null : CCY[S.ccy].money ? fmtPrice(each) : `${fmtPrice(each).replace("$", "")} SOL`;
    const imp = qt?.priceImpactPct == null ? null : Number(qt.priceImpactPct);
    const row = (k, v, cls = "") => `<div><dt>${k}</dt><dd class="${cls}"${v ? ` title="${esc(v)}"` : ""}>${v ? esc(v) : `<i class="${loading ? "sk" : "no"}"></i>`}</dd></div>`;
    dl.innerHTML = row("Price", price) + row("Price impact", imp == null ? null : `${imp.toFixed(2)}%`, imp >= 5 ? "bad" : imp >= 1 ? "warn" : "")
      + row("Minimum", qt ? `${compact(qt.minAmountOut)} ${getSym()}` : null)
      + `<div><dt>Slippage</dt><dd><button type="button" class="tk-slip" title="Change the slippage limit" aria-label="Slippage limit ${S.slip / 100}%, change">${S.slip / 100}%</button></dd></div>`
      + row("Route", qt ? [qt.provider ?? "Jupiter", ...(qt.route ?? []).slice(0, 2)].join(", ") : null);
  }
  function paintCta() {
    if (S.busy) return;
    const has = Number(S.amt[S.side]) > 0, b = wallet ? balOf(payMint()) : undefined;
    const short = !!b && has && (toRaw(S.amt[S.side], b.decimals) ?? 0n) > BigInt(b.raw);
    let text, off = false;
    if (!wallet) text = "Connect wallet";
    else if (S.side === "sell" && b && BigInt(b.raw) === 0n) { text = `No ${token.symbol} in this wallet`; off = true; }
    else if (!has) { text = "Enter an amount"; off = true; }
    else if (short) { text = `Not enough ${paySym()}`; off = true; }
    else if (S.err) { text = "No quote"; off = true; }
    else if (!S.quote) { text = "Getting a quote"; off = true; }
    else text = S.side === "sell" ? `Sell ${token.symbol}` : verdict?.level === "bad" ? "Buy anyway" : `Buy ${token.symbol}`;
    cta.disabled = off; cta.classList.remove("busy"); cta.dataset.kind = wallet ? "" : "plain";
    label.textContent = text; fill.style.width = "0";
  }
  function paintNote() {
    if (S.msg) { note.className = `tk-note ${S.msg.cls}`; note.innerHTML = S.msg.html; return; }
    if (S.err) { note.className = "tk-note bad"; note.textContent = S.err; return; }
    const low = !!wallet && !!S.bal && BigInt(S.bal.sol.raw) < LOW_SOL;
    note.className = `tk-note${low ? " warn" : ""}`;
    note.textContent = low ? "This wallet has almost no SOL for the network fee." : wallet ? `${wallet.name} ${shortId(wallet.key)} signs. Poteto never holds funds.` : "Your own wallet signs. Poteto never holds funds.";
  }
  const paintAll = (o) => { paintQuote(o); paintCta(); paintNote(); };

  async function quote() {
    const seq = ++S.seq, a = S.amt[S.side];
    S.quote = null; S.err = null; paintAll();
    if (!(Number(a) > 0)) return;
    const r = await fetch(`/v1/trade/quote?chain=solana&in=${payMint()}&out=${getMint()}&amount=${encodeURIComponent(a)}&slippageBps=${S.slip}`).catch(() => null);
    if (seq !== S.seq) return;
    const j = r ? await r.json().catch(() => null) : null;
    if (seq !== S.seq) return;
    if (!r?.ok || !j?.quoteId) S.err = String(j?.message ?? "Jupiter did not answer.").replace(/^Jupiter: /, "").slice(0, 120); else S.quote = j;
    paintAll({ fresh: true });
  }
  async function loadBal(fresh = false) {
    if (!wallet) { S.bal = undefined; paintBal(); paintCta(); paintNote(); return; }
    const key = wallet.key;
    const j = await balances([USDC, token.mint].filter((m) => m !== SOL), fresh);
    if (wallet?.key !== key) return;
    S.bal = j; paintBal(); paintCta(); paintNote();
  }
  /** A share of what the wallet holds of the token paid. False when the balance is not known. */
  function setPct(p) {
    const b = balOf(payMint()); if (!b) return false;
    const raw = (spendable(b) * BigInt(p)) / 100n;
    S.pct = p; S.amt[S.side] = raw > 0n ? fromRaw(raw, b.decimals) : ""; input.value = S.amt[S.side]; fit();
    return true;
  }
  async function pickPct(p) {
    if (!wallet) { S.wantPct = p; return ensureWallet(); }
    if (S.bal === undefined) await loadBal();
    if (!setPct(p)) return say("Could not read this wallet's balance. Type an amount instead.", "warn");
    S.msg = null; changed(); paintPresets(); quote();
  }
  function setSide(next) {
    if (next === S.side) return;
    S.side = next; S.msg = null; changed(); paintSide(); quote();
  }
  async function tryConnect(name) {
    try { await connect(name); ws.hidden = true; }
    catch (err) { say(cancelled(err) ? "Connection cancelled." : esc(String(err?.message ?? err).slice(0, 160)), cancelled(err) ? "" : "bad"); }
  }
  function ensureWallet() {
    const ext = extensions();
    if (!ext.length) return say(`No Solana wallet in this browser. <a href="https://phantom.com/download" target="_blank" rel="noopener">Get Phantom</a>, then come back.`, "bad");
    if (ext.length === 1) return tryConnect(ext[0][0]);
    ws.hidden = false; ws.innerHTML = ext.map(([n]) => `<button type="button" data-w="${n}"><i></i>${n}</button>`).join("");
  }
  /** Runs in every ticket when the wallet connects, switches account or leaves. */
  async function onWallet() {
    S.bal = undefined; ws.hidden = true; if (!S.busy) S.msg = null;
    paintBal(); paintCta(); paintNote();
    await loadBal();
    if (S.wantPct && wallet && !S.busy) { const p = S.wantPct; S.wantPct = null; if (setPct(p)) { changed(); paintPresets(); quote(); } }
  }

  const stepTo = (i, text) => { label.textContent = `${text} ${i} of 4`; fill.style.width = `${i * 25}%`; };
  async function trade() {
    S.busy = true; S.msg = null; root.classList.add("busy"); cta.disabled = true; cta.classList.add("busy");
    const sideNow = S.side, paid = `${compact(S.amt[sideNow])} ${paySym()}`;
    try {
      stepTo(1, "Preparing");
      await quote(); // a fresh quote: the one on screen may have expired
      if (!S.quote) throw new Error(S.err ?? "no quote");
      const qt = S.quote;
      const br = await fetch("/v1/trade/sol/build", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ quoteId: qt.quoteId, user: wallet.key }) });
      const built = await br.json();
      if (!br.ok) throw new Error(built.message ?? "could not prepare the swap");
      stepTo(2, `Confirm in ${wallet.name}`);
      const web3 = await import("https://esm.sh/@solana/web3.js@1.98.0?bundle");
      const tx = web3.VersionedTransaction.deserialize(b64ToBytes(built.transaction));
      const signed = bytesToB64((await wallet.provider.signTransaction(tx)).serialize());
      stepTo(3, "Sending");
      const sr = await fetch("/v1/trade/sol/send", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ transaction: signed }) });
      const sent = await sr.json();
      if (!sr.ok) throw new Error(sent.message ?? "the network refused the transaction");
      stepTo(4, "Confirming");
      const link = `<a href="${SOLSCAN}${esc(sent.signature)}" target="_blank" rel="noopener">${esc(shortId(sent.signature))} on Solscan</a>`;
      say(`Sent: ${link}`);
      for (let i = 0; i < 45; i++) {
        await sleep(1500);
        const st = await fetch(`/v1/trade/sol/status?sig=${sent.signature}`).then((x) => x.json()).catch(() => null);
        if (st?.error) throw new Error(`The swap failed on chain: ${st.error}`);
        if (st?.status === "confirmed" || st?.status === "finalized") {
          const r = cta.getBoundingClientRect();
          S.done = { side: sideNow, link, paid, got: `${compact(qt.amountOut)} ${sideNow === "buy" ? token.symbol : CCY[S.ccy].symbol}` };
          paintDone(); confetti(r.left + r.width / 2, r.top);
          onDone?.(sent.signature);
          setTimeout(() => loadBal(true), 2500);
          return;
        }
      }
      say(`Not confirmed after a minute. Check ${link} before trying again.`, "bad");
    } catch (e) {
      say(cancelled(e) ? "Cancelled in the wallet. Nothing was sent." : esc(String(e?.message ?? e).slice(0, 180)), cancelled(e) ? "" : "bad");
    } finally { S.busy = false; root.classList.remove("busy"); paintCta(); }
  }
  function paintDone() {
    const d = S.done;
    root.classList.toggle("done", !!d); rc.hidden = !d;
    rc.innerHTML = d ? `<span class="tk-stamp">Filled</span><b>${d.side === "buy" ? "Bought" : "Sold"} ${esc(token.symbol)}</b><small>${esc(d.paid)} for about ${esc(d.got)}</small>${d.link}<button type="button" class="tk-again">Trade again</button>` : "";
  }

  root.addEventListener("click", (e) => {
    const t = e.target;
    if (t.closest(".tk-v")) return void onVerdict?.();
    if (t.closest(".tk-again")) { S.done = null; S.msg = null; paintDone(); return void quote(); }
    const w = t.closest("[data-w]"); if (w) return void tryConnect(w.dataset.w);
    if (S.busy || S.done) return;
    const sb = t.closest(".tk-seg [data-side]"); if (sb) return setSide(sb.dataset.side);
    if (t.closest(".tk-flip")) return setSide(S.side === "buy" ? "sell" : "buy");
    if (t.closest("[data-ccy]")) {
      S.ccy = S.ccy === USDC ? SOL : USDC; S.amt.buy = CCY[S.ccy].presets[1]; S.msg = null;
      changed(); paintSide(); return void quote();
    }
    const a = t.closest(".tk-p[data-a]"); if (a) { S.amt.buy = a.dataset.a; input.value = a.dataset.a; fit(); S.msg = null; changed(); paintPresets(); return void quote(); }
    const p = t.closest(".tk-p[data-p]"); if (p) return void pickPct(Number(p.dataset.p));
    if (t.closest(".tk-bal")) return void pickPct(100);
    if (t.closest(".tk-slip")) { S.slip = SLIPS[(SLIPS.indexOf(S.slip) + 1) % SLIPS.length]; return void quote(); }
    if (t.closest(".tk-cta")) { if (!cta.disabled) wallet ? trade() : ensureWallet(); return; }
    if (t.closest(".tk-f.pay") && !t.closest("button")) input.focus();
  });
  let deb = 0;
  input.addEventListener("input", () => {
    input.value = input.value.replace(/,/g, ".").replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1");
    S.amt[S.side] = input.value; S.pct = null; S.msg = null; S.seq++; S.quote = null; S.err = null;
    fit(); paintPresets(); paintAll();
    clearTimeout(deb); deb = setTimeout(() => { changed(); quote(); }, 350);
  });
  input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !cta.disabled && !S.busy) cta.click(); });

  tickets.add(onWallet);
  paintVerdict(); paintSide(); changed();
  if (wallet) loadBal();
  quote();
  return {
    /** Set by the chat: the side, the currency and the amount a question asked for. */
    set(p = {}) {
      if (S.busy) return;
      if (p.side === "buy" || p.side === "sell") S.side = p.side;
      if (p.ccy && CCY[p.ccy] && !tokIsSol) { if (p.ccy !== S.ccy) S.amt.buy = CCY[p.ccy].presets[1]; S.ccy = p.ccy; }
      if (p.amount != null && Number(p.amount) > 0) { S.amt[S.side] = String(p.amount); S.pct = null; }
      S.done = null; S.msg = null; paintDone(); changed(); paintSide(); quote();
    },
    destroy() { tickets.delete(onWallet); clearTimeout(deb); S.seq++; },
  };
}
