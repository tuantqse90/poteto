// The buy box: a Jupiter quote for an amount, then the person's own wallet signs. The server builds the transaction and
// relays only what it built; no key ever reaches this page or the server.
import { esc, shortId, sleep, tlogo, USDC, SOL } from "./lib.js";

const SOLSCAN = "https://solscan.io/tx/";
const b64ToBytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const bytesToB64 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
const extensions = () => [["Phantom", window.phantom?.solana], ["Solflare", window.solflare], ["Backpack", window.backpack]].filter(([, p]) => p);
const cancelled = (e) => e?.code === 4001 || /user rejected|rejected the request|denied|cancel/i.test(e?.message ?? "");
/** The connected wallet, shared by every buy box on the page. */
let wallet = null; // { name, provider, key }

const compact = (v) => { const n = Number(v); if (!Number.isFinite(n)) return String(v); return n >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e4 ? n.toLocaleString("en-US", { maximumFractionDigits: 0 }) : n >= 1 ? n.toLocaleString("en-US", { maximumFractionDigits: 3 }) : String(+n.toPrecision(4)); };
const PRESETS = { [USDC]: ["10", "25", "100"], [SOL]: ["0.1", "0.5", "1"] };

export function confetti(x, y, n = 70) {
  const colors = ["#6B4BFF", "#FFD271", "#12A866", "#F0508A", "#3B9EFF", "#17132B"];
  for (let i = 0; i < n; i++) {
    const el = document.createElement("i"); el.className = "confetti";
    const a = Math.random() * Math.PI * 2, d = 120 + Math.random() * 420;
    el.style.cssText = `background:${colors[i % colors.length]};--x0:${x}px;--y0:${y}px;--x1:${x + Math.cos(a) * d}px;--y1:${y + Math.sin(a) * d * .8 + 260}px;--r:${(Math.random() * 4 - 2).toFixed(2)}turn;--d:${(1.2 + Math.random() * .9).toFixed(2)}s`;
    document.body.append(el); el.addEventListener("animationend", () => el.remove());
  }
}

/**
 * A buy box inside `el`. `out` is the token bought ({ mint, symbol, logo }), `pay` the token paid (USDC unless the chat
 * priced something else), `amount` in whole units of the token paid, `risk` the check's verdict level.
 */
export function buyBox(el, { out, pay = { mint: USDC, symbol: "USDC" }, amount = "25", risk = null, onDone } = {}) {
  const presets = PRESETS[pay.mint] ?? [];
  const S = { amount: String(amount), quote: null, err: null, seq: 0, busy: false, picking: false, done: false };
  el.innerHTML = `<div class="buy-h"><b>Buy ${esc(out.symbol)}</b><small>with ${esc(pay.symbol)}</small></div>
    <div class="amts">${presets.map((a) => `<button type="button" class="amt" data-a="${a}">${pay.mint === USDC ? "$" : ""}${a}${pay.mint === USDC ? "" : ` ${esc(pay.symbol)}`}</button>`).join("")}<input class="amt-in" inputmode="decimal" placeholder="${presets.length ? "Other" : "Amount"}" aria-label="Amount of ${esc(pay.symbol)}"></div>
    <div class="quote"></div>
    <button type="button" class="cta"><i class="fill"></i><span></span></button>
    <div class="wallets" hidden></div>
    <p class="note"></p>`;
  const q = (s) => el.querySelector(s);
  const cta = q(".cta"), fill = q(".fill"), label = cta.querySelector("span"), note = q(".note"), box = q(".quote"), input = q(".amt-in");
  const say = (html, cls = "") => { note.className = `note ${cls}`; note.innerHTML = html; };
  const idle = () => say(wallet ? `${esc(wallet.name)} ${esc(shortId(wallet.key))} signs. Poteto never holds funds.` : "You sign in your own wallet. Poteto never holds funds.");

  function paint() {
    el.querySelectorAll(".amt").forEach((b) => b.classList.toggle("on", b.dataset.a === S.amount));
    if (!presets.includes(S.amount) && document.activeElement !== input) input.value = S.amount;
    const qt = S.quote;
    box.className = `quote${S.err || (qt && qt.priceImpactPct >= 5) ? " bad" : ""}`;
    box.innerHTML = S.err ? `<div class="q1"><b>No quote</b><small>${esc(S.err)}</small></div>`
      : !qt ? `<div class="q1"><span class="sk-l" style="width:55%;height:1.1rem"></span><span class="sk-l" style="width:80%;margin-top:.5rem"></span></div>`
      : `${tlogo(out.symbol, out.logo ?? qt.tokenOut?.logoURI, out.mint)}<div class="q1"><b>${esc(compact(qt.amountOut))} ${esc(out.symbol)}</b><small>${qt.priceImpactPct >= 5 ? "High price impact: " : ""}${Number(qt.priceImpactPct).toFixed(2)}% price impact, ${esc(qt.provider ?? "Jupiter")}${qt.route?.length ? ` via ${esc(qt.route.slice(0, 2).join(", "))}` : ""}</small></div>`;
    if (S.busy || S.done) return;
    cta.disabled = !qt;
    cta.classList.remove("done"); fill.style.width = "0";
    label.textContent = wallet ? `${risk === "bad" ? "Buy anyway" : "Buy"} with ${wallet.name}` : "Connect wallet";
  }

  async function quote() {
    const seq = ++S.seq;
    S.quote = null; S.err = null; paint();
    if (!(Number(S.amount) > 0)) { S.err = "Enter an amount."; paint(); return; }
    const r = await fetch(`/v1/trade/quote?chain=solana&in=${pay.mint}&out=${out.mint}&amount=${encodeURIComponent(S.amount)}&slippageBps=50`).catch(() => null);
    if (seq !== S.seq) return;
    const j = r ? await r.json().catch(() => null) : null;
    if (!r?.ok || !j?.quoteId) S.err = j?.message ?? "Jupiter did not answer."; else S.quote = j;
    paint();
  }

  async function connect(name) {
    const p = extensions().find(([n]) => n === name)?.[1];
    if (!p) throw new Error(`${name} is not in this browser.`);
    await p.connect();
    wallet = { name, provider: p, key: p.publicKey.toString() };
    q(".wallets").hidden = true; idle(); paint();
  }

  const stepTo = (i, text) => { label.textContent = `${text} ${i} of 4`; fill.style.width = `${i * 25}%`; };
  async function buy() {
    S.busy = true; cta.disabled = true;
    try {
      stepTo(1, "Preparing");
      await quote(); // a fresh quote: the one on screen may have expired
      if (!S.quote) throw new Error(S.err ?? "no quote");
      label.textContent = "Preparing 1 of 4"; fill.style.width = "25%";
      const br = await fetch("/v1/trade/sol/build", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ quoteId: S.quote.quoteId, user: wallet.key }) });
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
          S.done = true; cta.classList.add("done"); label.textContent = "Swap confirmed";
          say(`Done: ${link}`, "ok");
          const r = cta.getBoundingClientRect(); confetti(r.left + r.width / 2, r.top);
          onDone?.(sent.signature);
          return;
        }
      }
      say(`Not confirmed after a minute. Check ${link} before trying again.`, "bad");
    } catch (e) {
      say(cancelled(e) ? "Cancelled in the wallet. Nothing was sent." : esc(String(e?.message ?? e).slice(0, 180)), cancelled(e) ? "" : "bad");
    } finally { S.busy = false; paint(); }
  }

  el.addEventListener("click", async (e) => {
    const a = e.target.closest(".amt"); if (a && !S.busy) { S.amount = a.dataset.a; input.value = ""; S.done = false; quote(); return; }
    const w = e.target.closest("[data-w]");
    if (w) { try { await connect(w.dataset.w); } catch (err) { say(cancelled(err) ? "Connection cancelled." : esc(String(err?.message ?? err).slice(0, 160)), cancelled(err) ? "" : "bad"); } return; }
    if (!e.target.closest(".cta") || S.busy || cta.disabled) return;
    if (S.done) { S.done = false; quote(); return; }
    if (wallet) return buy();
    const ext = extensions();
    if (!ext.length) return say(`No Solana wallet in this browser. <a href="https://phantom.com/download" target="_blank" rel="noopener">Get Phantom</a>, then come back.`, "bad");
    if (ext.length === 1) { try { await connect(ext[0][0]); } catch (err) { say(cancelled(err) ? "Connection cancelled." : esc(String(err?.message ?? err).slice(0, 160)), cancelled(err) ? "" : "bad"); } return; }
    const list = q(".wallets"); list.hidden = false;
    list.innerHTML = ext.map(([n]) => `<button type="button" data-w="${n}"><i></i>${n}</button>`).join("");
  });
  let deb = 0;
  input.addEventListener("input", () => {
    input.value = input.value.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1");
    clearTimeout(deb);
    deb = setTimeout(() => { if (input.value && !S.busy) { S.amount = input.value; S.done = false; quote(); } }, 350);
  });

  idle(); quote();
  return { requote: quote, setRisk(level) { risk = level; paint(); } };
}
