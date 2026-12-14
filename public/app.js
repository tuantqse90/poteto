// Poteto, the page: a home with the tokens trending on CoinGecko in orbit, one chat whose lookups tick in row by row, and
// a trade ticket in the chat that buys or sells the token, a board beside it with the pre-buy check. Chats stay in this browser.
import { $, esc, store, icon, fmtPrice, fmtUsd, safeUrl, shortId, pctText, B58, QUOTES, USDC, SOL, mintOf, tlogo, md } from "./lib.js";
import { vizHtml, mountChart } from "./viz.js";
import { mountPotato, potato } from "./potato.js";
import { ticketSkeleton, tradeTicket } from "./swap.js";

// ── state ──
const SESSION = (() => { let s = store.get("poteto_session", null); if (!s) { s = "web:" + crypto.randomUUID(); store.set("poteto_session", s); } return s; })();
let threads = store.get("poteto_threads", []); // [{ id, title, at, turns: [{ q, a, focus }] }]
let current = null, busy = false, cat = "trending";
const saveThreads = () => store.set("poteto_threads", threads.slice(0, 40));
const thread = () => threads.find((t) => t.id === current) ?? null;
const pots = {};
const mood = (name, ms) => { for (const p of Object.values(pots)) p?.mood(name, ms); };
const paintIcons = (root = document) => root.querySelectorAll("[data-i]").forEach((el) => { if (!el.firstChild) el.innerHTML = icon(el.dataset.i); });
const MINT_RE = new RegExp(`(?<![1-9A-HJ-NP-Za-km-z])${B58}(?![1-9A-HJ-NP-Za-km-z])`, "g");
const mintsIn = (text) => [...new Set(String(text ?? "").match(MINT_RE) ?? [])].filter((m) => !QUOTES.has(m));

function toast(msg) {
  document.querySelector(".toast")?.remove();
  const el = document.createElement("div"); el.className = "toast"; el.textContent = msg;
  document.body.append(el); setTimeout(() => el.remove(), 2200);
}

// ── home: the tokens trending on CoinGecko, in orbit round the potato ──
const orbit = { items: [], raf: 0, t: 0, last: 0, speed: 1 };
async function initOrbit() {
  const r = await fetch("/v1/market/trending?window=1h").then((x) => x.json()).catch(() => null);
  const seen = new Set();
  const pools = (r?.pools ?? []).filter((p) => p.symbol && p.mint && !QUOTES.has(p.mint) && !seen.has(p.mint) && seen.add(p.mint));
  const phone = innerWidth < 700;
  const rings = phone ? [4, 6] : [5, 6, 7];
  const list = pools.slice(0, rings.reduce((a, b) => a + b, 0));
  $("orbit").innerHTML = "";
  orbit.items = [];
  let k = 0;
  rings.forEach((count, ring) => {
    for (let i = 0; i < count && k < list.length; i++, k++) {
      const p = list[k];
      const el = document.createElement("button");
      el.type = "button"; el.className = "orb";
      const ch = p.change?.h1;
      el.dataset.tip = `${p.symbol}${ch != null ? `  ${pctText(ch, 1)} in 1h` : ""}`;
      el.setAttribute("aria-label", `Check ${p.symbol}`);
      el.innerHTML = tlogo(p.symbol, p.image, p.mint);
      el.addEventListener("click", () => send(`Check ${p.symbol} (${p.mint}) before I buy it.`));
      $("orbit").append(el);
      orbit.items.push({ el, ring, a0: (i / count) * Math.PI * 2 + ring * 0.9, born: performance.now() + 250 + k * 70 });
    }
  });
  if (!orbit.raf) { orbit.last = performance.now(); orbit.raf = requestAnimationFrame(spin); }
}
function spin(now) {
  orbit.raf = 0;
  if ($("home").hidden) return;
  const dt = Math.min(64, now - orbit.last) / 1000; orbit.last = now;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  orbit.speed += (((document.querySelector(".orb:hover") || still) ? 0 : 1) - orbit.speed) * Math.min(1, dt * 6);
  orbit.t += dt * orbit.speed;
  const stage = $("orbit").parentElement, W = stage.clientWidth, H = stage.clientHeight, rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  const phone = innerWidth < 700;
  // wide, flat rings: each passes behind the head and in front of the feet, never across the face
  const rx = Math.min(W * 0.46, rem * 50), ry = H * 0.42;
  const fr = phone ? [0.62, 1] : [0.44, 0.72, 1], fy = phone ? [0.74, 1] : [0.66, 0.83, 1], sp = [0.2, -0.13, 0.09];
  for (const it of orbit.items) {
    const age = Math.max(0, Math.min(1, (now - it.born) / 1100)), e = 1 - Math.pow(1 - age, 3);
    const a = it.a0 + orbit.t * sp[it.ring] + (1 - e) * 2.4;
    const f = fr[it.ring] * e, depth = Math.sin(a);
    const x = Math.cos(a) * rx * f, y = depth * ry * fy[it.ring] * e;
    const s = (0.74 + 0.34 * (depth + 1) / 2) * (0.4 + 0.6 * e);
    it.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${s.toFixed(3)})`;
    it.el.style.zIndex = depth > 0 ? 6 + Math.round(depth * 10) : 4;
    it.el.style.setProperty("--o", (depth > 0 ? 1 : 0.72 + 0.28 * (depth + 1)).toFixed(2));
    if (age > 0 && !it.on) { it.on = true; it.el.classList.add("on"); }
  }
  orbit.raf = requestAnimationFrame(spin);
}

const CATS = [["trending", "Trending"], ["new", "New"], ["solana", "Solana"]];
const sugCache = new Map();
const figs = (html) => html.replace(/(^|[\s(])([+−-]?(?:\$\d[\d,]*(?:\.\d+)?[kKMB]?|\d[\d,]*(?:\.\d+)?%))(?=[\s.,;:)?!]|$)/g, '$1<span class="fig">$2</span>');
async function renderSugs() {
  const want = cat, hit = sugCache.get(want);
  $("cats").innerHTML = CATS.map(([id, label]) => `<button type="button" role="tab" class="cat${id === cat ? " on" : ""}" data-cat="${id}">${label}</button>`).join("");
  if (!hit || Date.now() - hit.at > 60_000) {
    if (!hit) $("sugs").innerHTML = `<div class="sug sk"><span class="tlogo"></span><span class="sgt"><span class="sk-l" style="width:90%"></span><span class="sk-l" style="width:60%;margin-top:.5rem"></span></span></div>`.repeat(4);
    const r = await fetch(`/v1/suggest?cat=${want}`).then((x) => x.json()).catch(() => ({ items: [] }));
    sugCache.set(want, { at: Date.now(), items: r.items ?? [] });
  }
  if (want !== cat) return;
  const items = sugCache.get(want).items.slice(0, 4);
  $("sugs").innerHTML = items.map((x, i) => `<button type="button" class="sug" style="--i:${i}" data-s="${i}">${x.pill ? tlogo(x.pill.symbol, x.pill.logo, mintsIn(x.q)[0]) : `<span class="tlogo pot">${potato({ mini: true })}</span>`}<span class="sgt">${x.pill ? `<b>${esc(x.pill.symbol)}</b> ` : ""}${figs(esc(x.text))}</span></button>`).join("");
  $("sugs").onclick = (e) => { const b = e.target.closest("[data-s]"); if (b) send(items[Number(b.dataset.s)].q); };
}

// ── views ──
function showHome() {
  current = null;
  $("chat").hidden = true; $("home").hidden = false; $("home").classList.remove("leaving");
  $("newBtn").hidden = true; $("shareBtn").hidden = true;
  document.title = "Poteto AI Trading";
  for (const it of orbit.items) { it.born = performance.now() + 100; }
  if (!orbit.raf) { orbit.last = performance.now(); orbit.raf = requestAnimationFrame(spin); }
  renderSugs(); $("qHome").focus();
}
function showChat() {
  if (!$("chat").hidden) return;
  const home = $("home");
  $("newBtn").hidden = false;
  if (home.hidden) { $("chat").hidden = false; return; }
  home.classList.add("leaving");
  setTimeout(() => { home.hidden = true; }, 300);
  $("chat").hidden = false;
}
const setShare = () => { const t = thread(); $("shareBtn").hidden = !(t && t.turns.some((x) => x.a)); document.title = t ? `${t.title} · Poteto` : "Poteto AI Trading"; };
function asks(s) {
  if (!s) return;
  const el = $("asks");
  el.hidden = !!s.unlimited;
  el.innerHTML = `<b>${s.freeLeft}</b><span>ask${s.freeLeft === 1 ? "" : "s"} left</span>`;
}

/** What scrolls the chat: the thread column on a wide screen, the whole view on a narrow one. */
const scrollBox = () => (matchMedia("(max-width: 1180px)").matches ? $("chat") : $("scroller"));
/** The pill above the composer on a narrow screen: what the board holds, one tap away. */
function setPeek(html, level = "") {
  const el = $("peek");
  el.hidden = !html; el.className = `peek ${level}${el.classList.contains("away") ? " away" : ""}`; el.innerHTML = html ? `${html}${icon("chev-d")}` : "";
}

// ── the work rows ──
const TICK = `<svg class="tick" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m7.5 12.3 3 3 6-6.5"/></svg>`;
const CROSS = `<svg class="tick" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m8.5 8.5 7 7m0-7-7 7" style="stroke-dasharray:22;stroke-dashoffset:22"/></svg>`;
const PAST = { Reading: "Read", Scanning: "Scanned", Ranking: "Ranked", Pricing: "Priced", Asking: "Asked", Searching: "Searched", Running: "Ran", Checking: "Checked", Screening: "Screened", Explaining: "Explained", Mapping: "Mapped", Planning: "Planned", Comparing: "Compared", Verifying: "Verified", Listing: "Listed", Finding: "Found", Calculating: "Calculated", Saving: "Saved", Updating: "Updated", Logging: "Logged", Closing: "Closed", Looking: "Looked" };
const past = (label) => { const [w, ...rest] = String(label ?? "").split(" "); return [PAST[w] ?? w, ...rest].join(" "); };
const VIA_COLOR = { CoinGecko: "#8DC63F", Jupiter: "#1FCFAE", GoPlus: "#12B4A6", "Solana RPC": "#9945FF", DexScreener: "#17132B", Hyperliquid: "#50D2C1", DefiLlama: "#2172E5", Polymarket: "#2E5CFF", Calculator: "#A6A2BD" };
const viaHtml = (via) => (via ? `<span class="via"><i style="--c:${VIA_COLOR[via.split(" · ")[0]] ?? "#A6A2BD"}"></i>${esc(via.split(" · ")[0])}</span>` : "");
const LONG_ID = /^(?:[1-9A-HJ-NP-Za-km-z]{32,88}|0x[0-9a-fA-F]{40,64})$/;
const idChip = (d) => (!d || d === "solana" ? "" : LONG_ID.test(d) ? `<span class="idc" title="${esc(d)}">${esc(shortId(d))}</span>` : d.length <= 26 ? `<span class="idc">${esc(d)}</span>` : "");
const tidy = (s) => String(s).replace(/\d+\.\d{3,}/g, (m) => Number(m).toLocaleString("en-US", { maximumFractionDigits: 2 })).replace(/(?<![\w.])\d{5,}(?![\w.])/g, (m) => Number(m).toLocaleString("en-US"));
const sumOf = (s) => { const t = s.summary ? tidy(s.summary) : ""; return t && /\d/.test(t) && t.length <= 58 ? t : ""; };
const runRow = (s) => `<span class="spin"></span><span class="lbl">${esc(s.label)}</span>${idChip(s.detail)}<span class="res">${viaHtml(s.via)}</span>`;
const doneRow = (s) => (s.ok === false
  ? `${CROSS}<span class="lbl">${esc(s.label)}</span>${idChip(s.detail)}<span class="res"><span class="err">${esc(String(s.summary ?? "failed").slice(0, 80))}</span>${viaHtml(s.via)}</span>`
  : `${TICK}<span class="lbl">${esc(past(s.label))}</span>${idChip(s.detail)}<span class="res">${sumOf(s) ? `<b>${esc(sumOf(s))}</b>` : ""}${viaHtml(s.via)}</span>`);
const secs = (ms) => `${(ms / 1000).toFixed(1)}s`;

function turnEls(question) {
  const q = document.createElement("div"); q.className = "uq"; q.textContent = question;
  const root = document.createElement("div"); root.className = "bot";
  root.innerHTML = `<span class="av"></span><div class="bbody"><div class="tk-slot"></div><button type="button" class="found" hidden aria-expanded="false"></button><div class="rows"></div><div class="ans" hidden><div class="md"></div></div><div class="follow"></div><div class="acts"></div></div>`;
  $("thread").append(q, root);
  const f = (c) => root.querySelector(c);
  const pot = mountPotato(f(".av"), { mini: true });
  return { question, root, pot, tk: f(".tk-slot"), found: f(".found"), rows: f(".rows"), ans: f(".ans"), body: f(".md"), follow: f(".follow"), acts: f(".acts") };
}
const setBody = (el, html, drafting = false) => { el.body.innerHTML = html; el.body.classList.toggle("drafting", drafting && !!html); el.ans.hidden = !html; };

function paintAnswer(el, a, turn, { fresh = false } = {}) {
  const steps = a.steps ?? [];
  el.rows.innerHTML = steps.map((s) => `<div class="row ${s.ok === false ? "bad" : "done"}">${doneRow(s)}</div>`).join("");
  el.rows.classList.add("folded");
  if (steps.length) {
    const srcs = new Set(steps.map((s) => String(s.via ?? "").split(" · ")[0]).filter(Boolean)).size;
    el.found.hidden = false; el.found.setAttribute("aria-expanded", "false");
    el.found.innerHTML = `${TICK}<span>${steps.length} lookup${steps.length === 1 ? "" : "s"}, ${srcs} source${srcs === 1 ? "" : "s"}, ${secs(a.elapsedMs ?? 0)}</span><small></small><span class="chev">${icon("chev-d")}</span>`;
    el.found.onclick = () => { const open = el.rows.classList.toggle("folded"); el.found.setAttribute("aria-expanded", String(!open)); };
  } else el.found.hidden = true;
  setBody(el, md(a.text ?? ""));
  if (a.clarify) {
    const c = a.clarify;
    el.follow.innerHTML = c.options.map((o, i) => `<button type="button" style="--i:${i}" data-q="${i}">${esc(o.label)}</button>`).join("");
    el.follow.onclick = (e) => { const b = e.target.closest("[data-q]"); if (b && !busy) send(c.options[Number(b.dataset.q)].label); };
  } else {
    const fu = (a.followUps ?? []).map((x) => String(x).replace(/\s*\u2014\s*/g, ", ")); // a long dash in a suggestion reads as a comma
    el.follow.innerHTML = fu.map((x, i) => `<button type="button" style="--i:${fresh ? i : 0}" data-q="${i}">${esc(x)}</button>`).join("");
    el.follow.onclick = (e) => { const b = e.target.closest("[data-q]"); if (b && !busy) send(fu[Number(b.dataset.q)]); };
  }
  el.acts.innerHTML = [["copy", "Copy"], ["good", "Good answer"], ["bad", "Bad answer"], ["retry", "Ask again"]].map(([k, t]) => `<button type="button" data-a="${k}" title="${t}" aria-label="${t}" class="${a.rating === k ? "on" : ""}">${icon(k)}</button>`).join("");
  el.acts.onclick = async (e) => {
    const b = e.target.closest("[data-a]"); if (!b) return;
    const k = b.dataset.a;
    if (k === "copy") { await navigator.clipboard?.writeText(a.text).catch(() => {}); toast("Answer copied"); }
    else if (k === "good" || k === "bad") {
      a.rating = a.rating === k ? null : k; saveThreads();
      el.acts.querySelectorAll("[data-a=good],[data-a=bad]").forEach((x) => x.classList.toggle("on", x.dataset.a === a.rating));
      if (a.rating) fetch("/v1/feedback", { method: "POST", headers: { "Content-Type": "application/json", "X-Session": SESSION }, body: JSON.stringify({ question: el.question, rating: a.rating === "good" ? "up" : "down" }) }).catch(() => {});
    } else if (k === "retry" && !busy) send(el.question);
  };
}

// ── the board ──
let boardTurn = null, boardSeq = 0, boardMint = null;
const LV = { ok: icon("up").replace(/<path[^>]*>/, '<path d="m6 12.5 4 4 8-9"/>'), warn: "!", bad: icon("close"), unknown: "?" };
/** Tokens the lookups found, from their cards: Solana tokens with a mint, each once. */
function findsOf(a) {
  const out = [], seen = new Set();
  for (const c of (a?.cards ?? []).flat()) {
    if (c?.kind !== "token") continue;
    const mint = c.chain === "solana" && c.address ? c.address : mintOf(c.href, c.logo);
    if (!mint || QUOTES.has(mint) || seen.has(mint)) continue;
    seen.add(mint); out.push({ mint, symbol: c.symbol, name: c.name, logo: c.logo, price: c.price, change: c.change24hPct });
  }
  for (const c of a?.assets ?? []) {
    const mint = mintOf(c.id, c.href, c.logo);
    if (!mint || QUOTES.has(mint) || seen.has(mint)) continue;
    seen.add(mint); out.push({ mint, symbol: c.symbol, name: c.label ?? c.symbol, logo: c.logo, price: c.price, change: c.change24hPct });
  }
  return out.slice(0, 6);
}
function sparkSvg(candles) {
  const xs = candles.map((c) => c.c).filter((v) => Number.isFinite(v));
  if (xs.length < 4) return "";
  const lo = Math.min(...xs), hi = Math.max(...xs), W = 400, H = 84, pad = 8;
  const y = (v) => pad + (H - 2 * pad) * (1 - (v - lo) / ((hi - lo) || 1));
  const pts = xs.map((v, i) => `${((i / (xs.length - 1)) * W).toFixed(1)},${y(v).toFixed(1)}`);
  const up = xs[xs.length - 1] >= xs[0], col = up ? "var(--ok)" : "var(--bad)", id = `sp${++boardSeq}`;
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".28"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs><path d="M0,${H} L${pts.join(" L")} L${W},${H} Z" fill="url(#${id})"/><polyline points="${pts.join(" ")}" fill="none" stroke="${col}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`;
}
const section = (id) => { let el = $("board").querySelector(`[data-sec="${id}"]`); if (!el) { el = document.createElement("div"); el.dataset.sec = id; el.style.display = "contents"; $("board").append(el); } return el; };
const syncCols = () => $("cols").classList.toggle("solo", ![...$("board").children].some((x) => x.children.length));

/** One token's pre-buy check, remembered for 20 seconds so the list and the card share a request. */
const checks = new Map();
function checkOf(mint) {
  const hit = checks.get(mint);
  if (hit && Date.now() - hit.at < 20_000) return hit.p;
  const p = fetch(`/v1/check/${mint}`).then((r) => (r.ok ? r.json() : null)).then((j) => (j?.lines ? j : null)).catch(() => null);
  checks.set(mint, { at: Date.now(), p });
  return p;
}
/** A verdict beside each token the answer found: two at a time, in the order listed. */
async function rateFinds(root, finds) {
  let i = 0;
  const next = async () => {
    while (i < finds.length) {
      const f = finds[i++], j = await checkOf(f.mint);
      const el = root.querySelector(`.find[data-mint="${f.mint}"] .vb`);
      if (!el) continue;
      if (!j) { el.remove(); continue; }
      el.className = `vb ${j.verdict.level}`; el.textContent = `${j.verdict.pass}/${j.lines.length}`; el.title = j.verdict.label;
    }
  };
  await Promise.all([next(), next()]);
}

/** Show the check for one token on the board: the header and a loading card at once, then the lines as they come. */
async function focusOn(turn, focus) {
  turn.focus = { mint: focus.mint, symbol: focus.symbol ?? null, logo: focus.logo ?? null }; saveThreads();
  boardTurn = turn; boardMint = focus.mint;
  const seq = ++boardSeq, sec = section("focus");
  const sym = focus.symbol ?? shortId(focus.mint);
  sec.innerHTML = `<div class="card tok"><div class="tok-h">${tlogo(sym, focus.logo, focus.mint)}<div class="tok-n"><b>${esc(sym)}</b><div><button type="button" data-copy="${esc(focus.mint)}" title="Copy the address">${esc(shortId(focus.mint))}${icon("copy")}</button></div></div><div class="tok-p"><b><span class="sk-l" style="width:6rem;height:1.4rem"></span></b></div></div><div class="spark"></div></div>
    <div class="card chk loading"><div class="chk-h"><div class="chk-t"><small>Pre-buy check</small><b>Checking</b></div><div class="ring"><svg viewBox="0 0 48 48"><circle class="t" cx="24" cy="24" r="20"/><circle class="v" cx="24" cy="24" r="20"/></svg><span></span></div></div>${`<div class="chk-sk"><i></i><span class="sk-l"></span></div>`.repeat(5)}</div>`;
  syncCols();
  for (const el of $("board").querySelectorAll(".find")) el.classList.toggle("on", el.dataset.mint === focus.mint);
  if (scrollBox() === $("scroller")) $("board").scrollTo({ top: 0, behavior: "smooth" });
  const j = await checkOf(focus.mint);
  if (seq !== boardSeq) return;
  if (!j) {
    // CoinGecko lists no pool for it (a wallet, a fresh mint): nothing to check, so nothing is shown
    sec.innerHTML = ""; turn.focus = null; boardMint = null; saveThreads(); syncCols(); return;
  }
  const symbol = j.symbol ?? sym, p = j.pool, v = j.verdict, ch = p?.change24hPct;
  turn.focus = { mint: focus.mint, symbol, logo: j.image ?? focus.logo ?? null }; saveThreads();
  const tok = sec.querySelector(".tok");
  const cap = p?.marketCapUsd ?? p?.fdvUsd;
  tok.querySelector(".tok-h").innerHTML = `${tlogo(symbol, j.image ?? focus.logo, focus.mint)}<div class="tok-n"><b title="${esc(j.name ?? symbol)}">${esc(symbol)}</b><div><button type="button" data-copy="${esc(focus.mint)}" title="Copy the address">${esc(shortId(focus.mint))}${icon("copy")}</button>${cap != null ? `<span>${fmtUsd(cap)} market cap</span>` : ""}</div></div><div class="tok-p"><b>${fmtPrice(p?.priceUsd)}</b>${ch != null ? `<span class="chg ${ch >= 0 ? "up" : "down"}">${pctText(ch)} today</span>` : ""}</div>`;
  const chk = sec.querySelector(".chk");
  chk.className = `card chk done ${v.level}`;
  const total = j.lines.length;
  // what needs a look comes first, as full rows with the reason; the rest is a grid of ticks
  const rank = { bad: 0, warn: 1 };
  const flagged = j.lines.filter((l) => l.level in rank).sort((a, b) => rank[a.level] - rank[b.level]);
  const rest = j.lines.filter((l) => !(l.level in rank));
  chk.innerHTML = `<div class="chk-h"><div class="chk-t"><small>Pre-buy check</small><b>${esc(v.label)}</b></div><div class="ring" title="${v.pass} of ${total} lines pass"><svg viewBox="0 0 48 48"><circle class="t" cx="24" cy="24" r="20"/><circle class="v" cx="24" cy="24" r="20"/></svg><span>${v.pass}/${total}</span></div></div>
    ${flagged.map((l, i) => `<div class="cw ${l.level}" style="--i:${i}"><span class="lv">${LV[l.level]}</span><span class="cn"><b>${esc(l.label)}</b><small>${esc(l.note)}</small></span><span class="cv">${esc(l.value)}</span></div>`).join("")}
    <div class="chk-g">${rest.map((l, i) => `<div class="cc ${l.level}" style="--i:${flagged.length + i}" title="${esc(l.note)}"><span class="lv">${LV[l.level]}</span><span><small>${esc(l.label)}</small><b>${esc(l.level === "unknown" ? "No figure" : l.value)}</b></span></div>`).join("")}</div>
    <div class="chk-f"><span>CoinGecko</span>${j.sources.map((x) => (safeUrl(x.url) ? `<a href="${esc(x.url)}" target="_blank" rel="noopener" title="${esc(x.label)}">request ${x.n}</a>` : "")).join("")}<span class="at">${new Date(j.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span></div>`;
  requestAnimationFrame(() => { const ring = chk.querySelector(".ring .v"); if (ring) ring.style.strokeDashoffset = String(125.7 * (1 - v.pass / total)); });
  setPeek(`${tlogo(symbol, j.image ?? focus.logo, focus.mint)}<span>${esc(v.label)}</span><small>${v.pass}/${total}</small>`, v.level);
  mood(v.level === "ok" ? "happy" : v.level === "bad" ? "worry" : "idle", busy ? 2600 : 3600);
  if (v.level === "ok") for (const pt of Object.values(pots)) pt?.hop();
  if (p?.address) {
    const c = await fetch(`/v1/market/pool/${p.address}/ohlcv?tf=hour&aggregate=1&limit=48`).then((x) => x.json()).catch(() => null);
    if (seq !== boardSeq) return;
    const rows = [...(c?.candles ?? [])].sort((a, b) => a.t - b.t);
    const svg = sparkSvg(rows);
    const slot = tok.querySelector(".spark");
    if (svg && slot) slot.outerHTML = svg; else slot?.remove();
  } else tok.querySelector(".spark")?.remove();
}

// ── the trade ticket: one on the page, in the bot message of the turn that brought the token up ──
const elsOf = new WeakMap(); // a turn's elements
let ticket = null, ticketSeq = 0; // { turn, mint, slot, h, want }
const SELLS = /\b(sell|selling|dump|cash out|exit|unload|take profits?)\b/i;
const TRADES = /\b(buy|buying|ape|swap|purchase|sell|selling|dump|cash out|exit|unload|take profits?)\b/i;
/** What a priced swap, or the wording of the question, asks of the ticket. */
function ticketWant(mint, swap, side) {
  const i = swap?.tokenIn?.address, o = swap?.tokenOut?.address, cur = (m) => m === USDC || m === SOL;
  if (o === mint && i) return cur(i) ? { side: "buy", ccy: i, amount: String(swap.amount) } : { side: "buy" };
  if (i === mint && o) return { side: "sell", amount: String(swap.amount), ...(cur(o) ? { ccy: o } : {}) };
  return side ? { side } : null;
}
function dropTicket() {
  ticketSeq++;
  if (!ticket) return;
  ticket.h?.destroy(); ticket.slot.innerHTML = ""; ticket = null;
}
async function ticketFor(turn, focus, { swap = null, side = null, reveal = false } = {}) {
  const el = elsOf.get(turn);
  if (!el || !focus?.mint || QUOTES.has(focus.mint)) return;
  const want = ticketWant(focus.mint, swap, side);
  if (ticket && ticket.turn === turn && ticket.mint === focus.mint) {
    if (want) { if (ticket.h) ticket.h.set(want); else ticket.want = { ...ticket.want, ...want }; }
    if (reveal) ticket.slot.scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  dropTicket();
  const seq = ticketSeq, mine = ticket = { turn, mint: focus.mint, slot: el.tk, h: null, want: want ?? {} };
  el.tk.innerHTML = ticketSkeleton();
  if (reveal) el.tk.scrollIntoView({ behavior: "smooth", block: "center" });
  const j = await checkOf(focus.mint);
  if (seq !== ticketSeq) return;
  if (!j) return dropTicket(); // CoinGecko lists no pool for it: nothing was checked, so nothing is traded here
  const saved = turn.tk?.mint === focus.mint ? turn.tk : {}, w = mine.want, p = j.pool, v = j.verdict;
  mine.h = tradeTicket(el.tk, {
    token: { mint: focus.mint, symbol: j.symbol ?? focus.symbol ?? shortId(focus.mint), name: j.name, logo: j.image ?? focus.logo ?? null, priceUsd: p?.priceUsd ?? null, change24hPct: p?.change24hPct ?? null },
    verdict: { level: v.level, label: v.label, pass: v.pass, total: j.lines.length },
    side: w.side ?? saved.side ?? "buy", ccy: w.ccy ?? saved.ccy ?? USDC,
    amount: w.amount ?? (w.side && w.side !== saved.side ? null : saved.amount ?? null),
    onChange: (st) => { turn.tk = { mint: focus.mint, ...st }; saveThreads(); },
    onVerdict: () => showCheck(turn, { mint: focus.mint, symbol: j.symbol ?? focus.symbol, logo: j.image ?? focus.logo }),
    onDone: () => { mood("happy", 4200); for (const pt of Object.values(pots)) pt?.hop(); },
  });
}
/** The ticket's verdict was pressed: bring that token's check into view. */
function showCheck(turn, focus) {
  const chk = boardMint === focus.mint ? $("board").querySelector(".chk") : null;
  if (!chk) focusOn(boardTurn ?? turn, focus);
  else { chk.classList.remove("pulse"); void chk.offsetWidth; chk.classList.add("pulse"); }
  if (scrollBox() === $("scroller")) $("board").scrollTo({ top: 0, behavior: "smooth" });
  else $("board").scrollIntoView({ behavior: "smooth", block: "start" });
}

/** The rest of the board once the answer is in: tokens the lookups found, charts and tables, sources. */
function paintBoard(turn) {
  boardTurn = turn;
  const a = turn.a, finds = a ? findsOf(a) : [];
  const fs = section("finds");
  const showFinds = finds.length >= 2 || (finds.length === 1 && !turn.focus);
  fs.innerHTML = showFinds ? `<div class="card finds"><div class="finds-h">${TICK}<b>Found ${finds.length} token${finds.length === 1 ? "" : "s"}</b></div>${finds.map((f, i) => `<button type="button" class="find${turn.focus?.mint === f.mint ? " on" : ""}" style="--i:${i}" data-mint="${esc(f.mint)}" data-n="${i}">${tlogo(f.symbol, f.logo, f.mint)}<span><b>${esc(f.symbol)}</b><small>${f.name && f.name !== f.symbol ? esc(f.name) : esc(shortId(f.mint))}</small></span><span class="fp"><b>${fmtPrice(f.price)}</b>${f.change != null ? `<small class="${f.change >= 0 ? "up" : "down"}">${pctText(f.change)}</small>` : ""}</span><span class="vb wait">0/0</span></button>`).join("")}</div>` : "";
  fs.onclick = (e) => {
    const b = e.target.closest(".find"); if (!b) return;
    const f = finds[Number(b.dataset.n)];
    focusOn(turn, f); ticketFor(turn, f, { reveal: scrollBox() === $("scroller") });
  };
  if (showFinds) rateFinds(fs, finds);
  if (showFinds && !turn.focus) setPeek(`<span style="padding-left:.5rem">Found ${finds.length} tokens</span>`);
  const vs = section("viz");
  const vz = (a?.viz ?? []).map((v, i) => vizHtml(v, i)).filter(Boolean);
  vs.innerHTML = vz.length ? `<div class="card box">${vz.join("")}</div>` : "";
  vs.querySelectorAll(".viz.chart[data-vi]").forEach((n) => mountChart(n, a.viz[Number(n.dataset.vi)]));
  const ss = section("src");
  const seenSrc = new Set();
  const srcs = (a?.sources ?? []).filter((s) => s.label && !seenSrc.has(s.label) && seenSrc.add(s.label));
  ss.innerHTML = srcs.length ? `<div class="card box"><h4>${srcs.length} source${srcs.length === 1 ? "" : "s"}</h4><div class="srcs">${srcs.map((s) => (safeUrl(s.url) ? `<a class="src" href="${esc(s.url)}" target="_blank" rel="noopener">${icon("link")}<span>${esc(s.label)}</span></a>` : `<span class="src"><span>${esc(s.label)}</span></span>`)).join("")}</div></div>` : "";
  syncCols();
}
function clearBoard() { $("board").innerHTML = ""; boardSeq++; boardTurn = null; boardMint = null; setPeek(""); for (const id of ["focus", "finds", "viz", "src"]) section(id); syncCols(); }
/** The token a finished turn is about, when the question did not name one: the one a priced swap buys or sells, else the
 *  only token found. */
function focusFromAnswer(turn) {
  const a = turn.a; if (!a) return null;
  const major = (m) => QUOTES.has(m) || m === SOL;
  for (const sw of a.swaps ?? []) {
    const i = sw?.tokenIn, o = sw?.tokenOut; if (!i?.address || !o?.address) continue;
    const t = !major(o.address) ? o : !major(i.address) ? i : o.address === SOL ? o : i.address === SOL ? i : null;
    if (t) return { focus: { mint: t.address, symbol: t.symbol, logo: t.logoURI }, swap: sw };
  }
  const finds = findsOf(a);
  return finds.length === 1 ? { focus: finds[0] } : null;
}

// ── one question ──
async function send(question) {
  question = String(question ?? "").trim();
  if (!question || busy) return;
  busy = true; document.body.classList.add("busy"); for (const f of ["askHome", "askChat"]) $(f).classList.add("busy");
  if (!current) {
    const t = { id: crypto.randomUUID(), title: question.length > 64 ? `${question.slice(0, 62)}…` : question, at: Date.now(), turns: [] };
    threads.unshift(t); current = t.id; dropTicket(); $("thread").innerHTML = ""; clearBoard();
  }
  const th = thread();
  const history = th.turns.filter((x) => x.a).slice(-3).flatMap((x) => [{ role: "user", content: x.q }, { role: "assistant", content: x.a.historyText ?? x.a.text }]);
  const turn = { q: question, a: null, focus: null };
  th.turns.push(turn); th.at = Date.now(); saveThreads();
  showChat(); setShare();
  const el = turnEls(question);
  elsOf.set(turn, el);
  mood("think"); el.pot.mood("think");
  // the token named in the question is checked at once, beside the chat
  const named = mintsIn(question)[0];
  const before = th.turns[th.turns.length - 2]?.focus ?? null;
  if (named || !before) clearBoard();
  const sells = SELLS.test(question);
  // the ticket lands with the check, above the research
  if (named) { focusOn(turn, { mint: named }); ticketFor(turn, { mint: named }, { side: sells ? "sell" : null }); }
  const t0 = Date.now(), live = new Map();
  const pend = document.createElement("div"); pend.className = "row run";
  pend.innerHTML = `<span class="spin"></span><span class="lbl">Thinking</span><span class="secs">0.0s</span>`;
  el.rows.append(pend);
  let running = 0, drafting = false;
  const syncPend = () => { pend.hidden = running > 0 || drafting; };
  const tick = setInterval(() => { pend.querySelector(".secs").textContent = secs(Date.now() - t0); }, 100);
  const sc = scrollBox(); const pin = () => { sc.scrollTop = sc.scrollHeight; };
  const nearEnd = () => sc.scrollHeight - sc.scrollTop - sc.clientHeight < 160;
  pin();
  const keyOf = (e) => `${e.round}|${e.tool}|${e.detail ?? ""}`;
  const stepsSeen = [];
  try {
    const res = await fetch("/v1/ask", { method: "POST", headers: { "Content-Type": "application/json", "X-Session": SESSION }, body: JSON.stringify({ question, history }) });
    if (res.status === 429) { const j = await res.json().catch(() => ({})); pend.remove(); setBody(el, `<p>${esc(j.message ?? "This session has used its free asks.")}</p>`); asks(j.session); turn.err = j.message; return; }
    if (!res.ok || !res.body) { pend.remove(); turn.err = `Request failed (${res.status}).`; setBody(el, `<p class="err">${esc(turn.err)}</p>`); return; }
    const reader = res.body.getReader(), dec = new TextDecoder(); let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const block = buf.slice(0, i); buf = buf.slice(i + 2);
        const ev = /^event: (.*)$/m.exec(block)?.[1], data = /^data: (.*)$/m.exec(block)?.[1];
        if (!ev || !data) continue;
        const e = JSON.parse(data), atEnd = nearEnd();
        if (ev === "draft") {
          drafting = !!e.text; setBody(el, e.text ? md(e.text) : "", true); syncPend();
        } else if (ev === "status") {
          const row = document.createElement("div"); row.className = "row run"; row.innerHTML = runRow(e);
          el.rows.insertBefore(row, pend); (live.get(keyOf(e)) ?? live.set(keyOf(e), []).get(keyOf(e))).push(row);
          running++; syncPend();
        } else if (ev === "step") {
          let row = live.get(keyOf(e))?.shift();
          if (!row) { row = document.createElement("div"); el.rows.insertBefore(row, pend); } else running = Math.max(0, running - 1);
          row.className = `row ${e.ok === false ? "bad" : "done"}`; row.innerHTML = doneRow(e);
          stepsSeen.push(e); syncPend();
        } else if (ev === "answer" || ev === "clarify") {
          clearInterval(tick); pend.remove();
          const cards = (e.steps ?? []).map((x) => stepsSeen.find((y) => y.tool === x.tool && y.round === x.round && (y.detail ?? null) === (x.detail ?? null))?.cards ?? []);
          turn.a = ev === "clarify"
            ? { text: e.text, historyText: e.historyText, clarify: e.clarify, steps: e.steps ?? [], elapsedMs: e.elapsedMs, sources: [], cards: [] }
            : { text: e.text, sources: e.sources ?? [], steps: e.steps ?? [], elapsedMs: e.elapsedMs, swaps: e.swaps ?? [], viz: e.viz ?? [], followUps: e.followUps ?? [], cards, assets: e.assets ?? [] };
          paintAnswer(el, turn.a, turn, { fresh: true });
          if (turn.focus) {
            const m = turn.focus.mint, sw = (turn.a.swaps ?? []).find((x) => x?.tokenOut?.address === m || x?.tokenIn?.address === m);
            if (sw) ticketFor(turn, turn.focus, { swap: sw });
          } else {
            // no token named: the swap it priced or the one token it found; a list clears the card; else the chat is still about the same token
            const f = focusFromAnswer(turn);
            if (f) { focusOn(turn, f.focus); ticketFor(turn, f.focus, { swap: f.swap, side: sells ? "sell" : null }); }
            else if (findsOf(turn.a).length >= 2) { section("focus").innerHTML = ""; boardSeq++; boardMint = null; setPeek(""); }
            else if (before) { turn.focus = before; if (TRADES.test(question)) ticketFor(turn, before, { side: sells ? "sell" : "buy" }); }
          }
          paintBoard(turn); asks(e.session);
        } else if (ev === "error") {
          clearInterval(tick); pend.remove(); turn.err = e.message; setBody(el, `<p class="err">${esc(e.message)}</p>`);
        } else if (ev === "done") asks(e.session);
        if (atEnd && ev !== "answer") pin();
      }
    }
  } catch (err) {
    pend.remove(); turn.err = `Connection lost: ${err.message}`; setBody(el, `<p class="err">${esc(turn.err)}</p>`);
  } finally {
    clearInterval(tick);
    busy = false; document.body.classList.remove("busy"); for (const f of ["askHome", "askChat"]) $(f).classList.remove("busy");
    el.pot.mood("idle"); if (!document.querySelector(".potato.is-happy, .potato.is-worry")) mood("idle");
    saveThreads(); setShare();
    el.root.previousElementSibling?.scrollIntoView({ behavior: "smooth", block: "start" });
    $("qChat").focus();
  }
}

// ── chats kept in this browser ──
const ago = (ms) => { const s = (Date.now() - ms) / 1000; return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : new Date(ms).toLocaleDateString(); };
function openThread(id) {
  const t = threads.find((x) => x.id === id); if (!t) return;
  current = id; dropTicket(); $("thread").innerHTML = ""; clearBoard();
  showChat(); $("home").hidden = true;
  for (const turn of t.turns) {
    const el = turnEls(turn.q);
    elsOf.set(turn, el);
    if (turn.a) paintAnswer(el, turn.a, turn); else setBody(el, `<p class="err">${esc(turn.err ?? "No answer.")}</p>`);
  }
  const last = [...t.turns].reverse().find((x) => x.a);
  if (last) {
    if (last.focus) {
      focusOn(last, last.focus);
      // the ticket goes back where it was: the last turn that held one for this token
      ticketFor([...t.turns].reverse().find((x) => x.a && x.tk?.mint === last.focus.mint) ?? last, last.focus);
    }
    paintBoard(last);
  }
  setShare();
  requestAnimationFrame(() => { scrollBox().scrollTop = scrollBox().scrollHeight; });
}
function openDrawer() {
  const scrim = document.createElement("div"); scrim.className = "scrim";
  const d = document.createElement("aside"); d.className = "drawer";
  const close = () => { scrim.remove(); d.remove(); };
  const paint = () => {
    d.innerHTML = `<div class="drawer-h"><b>Chats</b><button type="button" class="x" aria-label="Close">${icon("close")}</button></div><div class="threads">${threads.length ? threads.map((t) => `<div class="th${t.id === current ? " on" : ""}" role="button" tabindex="0" data-t="${t.id}"><span><b>${esc(t.title)}</b><small>${ago(t.at)} · ${t.turns.length} question${t.turns.length === 1 ? "" : "s"}</small></span><button type="button" class="del" data-del="${t.id}" aria-label="Delete this chat">${icon("trash")}</button></div>`).join("") : `<div class="empty">No chats yet</div>`}</div>`;
  };
  paint();
  d.addEventListener("click", (e) => {
    const del = e.target.closest("[data-del]");
    if (del) { threads = threads.filter((t) => t.id !== del.dataset.del); saveThreads(); if (current === del.dataset.del) showHome(); paint(); return; }
    const t = e.target.closest("[data-t]"); if (t && !busy) { close(); openThread(t.dataset.t); return; }
    if (e.target.closest(".x")) close();
  });
  scrim.addEventListener("click", close);
  document.body.append(scrim, d);
}
async function share() {
  const t = thread(); if (!t) return;
  const r = await fetch("/v1/share", { method: "POST", headers: { "Content-Type": "application/json", "X-Session": SESSION }, body: JSON.stringify({ title: t.title, turns: t.turns.filter((x) => x.a).map((x) => ({ q: x.q, a: x.a })) }) }).catch(() => null);
  const j = r ? await r.json().catch(() => null) : null;
  if (!r?.ok || !j?.url) return toast(j?.message ?? "Could not share this chat");
  await navigator.clipboard?.writeText(j.url).catch(() => {});
  toast("Link copied");
}
async function openShared(id) {
  const j = await fetch(`/v1/share/${id}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!j?.turns?.length) return toast("That shared chat is gone");
  let carry = null; // a follow-up keeps the token the chat was about
  const t = { id: crypto.randomUUID(), title: j.title, at: Date.now(), turns: j.turns.map((x) => { const m = mintsIn(x.q)[0]; if (m) carry = { mint: m }; return { q: x.q, a: { ...x.a, cards: [], swaps: [] }, focus: carry }; }) };
  threads.unshift(t); saveThreads(); history.replaceState(null, "", "/"); openThread(t.id);
}

// ── wiring ──
const grow = (ta) => { ta.style.height = "auto"; ta.style.height = `${Math.min(ta.scrollHeight, 160)}px`; ta.closest(".ask").classList.toggle("ready", !!ta.value.trim()); };
for (const [form, ta] of [["askHome", "qHome"], ["askChat", "qChat"]]) {
  $(form).addEventListener("submit", (e) => { e.preventDefault(); const v = $(ta).value; if (busy || !v.trim()) return; $(ta).value = ""; grow($(ta)); send(v); });
  $(ta).addEventListener("input", () => grow($(ta)));
  $(ta).addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $(form).requestSubmit(); } });
}
$("cats").addEventListener("click", (e) => { const b = e.target.closest("[data-cat]"); if (b && b.dataset.cat !== cat) { cat = b.dataset.cat; renderSugs(); } });
$("newBtn").addEventListener("click", () => { if (!busy) showHome(); });
$("brand").addEventListener("click", (e) => { e.preventDefault(); if (!busy) showHome(); });
$("chatsBtn").addEventListener("click", openDrawer);
$("shareBtn").addEventListener("click", share);
$("peek").addEventListener("click", () => $("board").scrollIntoView({ behavior: "smooth", block: "start" }));
// the pill steps aside once the board itself is on screen
$("chat").addEventListener("scroll", () => $("peek").classList.toggle("away", $("board").getBoundingClientRect().top < innerHeight * 0.75), { passive: true });
$("heroPotato").addEventListener("click", () => { pots.hero.hop(); pots.hero.mood("happy", 1200); });
document.addEventListener("click", async (e) => {
  const c = e.target.closest("[data-copy]");
  if (c) { await navigator.clipboard?.writeText(c.dataset.copy).catch(() => {}); toast("Address copied"); }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") document.querySelector(".scrim")?.click(); });
let wide = innerWidth;
addEventListener("resize", () => { if (Math.abs(innerWidth - wide) > 200) { wide = innerWidth; if (!$("home").hidden) initOrbit(); } });

(async function boot() {
  paintIcons();
  pots.brand = mountPotato($("brandPotato"), { mini: true });
  pots.hero = mountPotato($("heroPotato"));
  pots.dock = mountPotato($("dockPotato"), { mini: true });
  renderSugs(); initOrbit();
  fetch("/v1/session", { headers: { "X-Session": SESSION } }).then((r) => r.json()).then(asks).catch(() => {});
  const shared = new URLSearchParams(location.search).get("s");
  if (shared && /^[0-9a-f]{12}$/.test(shared)) openShared(shared); else $("qHome").focus();
})();
