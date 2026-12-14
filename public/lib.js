// Shared helpers of the page: escaping, local storage, figures, token pictures and the markdown renderer.
export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const store = {
  get: (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── icons (24px stroke set) ──
const P = {
  up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  ne: '<path d="M7 17 17 7M8 7h9v9"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  chats: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  "chev-d": '<path d="m6 9 6 6 6-6"/>',
  copy: '<path d="M8 8h11v11H8zM5 16V5h11"/>',
  good: '<path d="M7 11v9H4v-9h3Zm0 0 4-7a2 2 0 0 1 3 2l-1 5h5a2 2 0 0 1 2 2.3l-1.2 6A2 2 0 0 1 16.8 20H7"/>',
  bad: '<path d="M17 13V4h3v9h-3Zm0 0-4 7a2 2 0 0 1-3-2l1-5H6a2 2 0 0 1-2-2.3l1.2-6A2 2 0 0 1 7.2 4H17"/>',
  share: '<path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v13"/>',
  retry: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5"/>',
  wallet: '<rect x="3" y="6" width="18" height="14" rx="3"/><path d="M3 10h18"/><path d="M16 15h2"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  flip: '<path d="M8 4v16M8 20l-4-4M8 20l4-4M16 20V4M16 4l-4 4M16 4l4 4"/>',
  sel: '<path d="m8 10 4-4 4 4M8 14l4 4 4-4"/>',
};
export const icon = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] ?? ""}</svg>`;

// ── figures ──
export const fmtPrice = (p) => (p == null || !Number.isFinite(p) ? "—" : p >= 1000 ? `$${p.toLocaleString("en-US", { maximumFractionDigits: 2 })}` : p >= 1 ? `$${p.toFixed(p >= 100 ? 2 : 3)}` : p >= 1e-6 ? `$${p.toPrecision(4)}` : p > 0 ? `$${p.toFixed(Math.min(20, 3 - Math.floor(Math.log10(p))))}` : "$0");
export const fmtUsd = (n) => (n == null ? "—" : Math.abs(n) >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : Math.abs(n) >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : Math.abs(n) >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : `$${n.toFixed(2)}`);
export const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
export const safeUrl = (u) => (/^https:\/\//.test(String(u ?? "")) ? String(u) : null);
export const shortId = (s) => (s && s.length > 14 ? `${s.slice(0, 4)}…${s.slice(-4)}` : s ?? "");
export const pctText = (v, digits = 2) => (v == null || !Number.isFinite(v) ? "" : `${v > 0 ? "+" : ""}${v.toFixed(Math.abs(v) >= 100 ? 0 : digits)}%`);
export const B58 = "[1-9A-HJ-NP-Za-km-z]{32,44}";
export const QUOTES = new Set(["EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"]);
export const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const SOL = "So11111111111111111111111111111111111111112";

// ── token pictures: a Solana mint goes through this site's /v1/logo/solana/<mint>; every picture sits on a monogram
// (two letters on a hue taken from the mint) that stays when the image fails ──
const CHORD_SOL_LOGO = new RegExp(`^https://api\\.getchord\\.xyz/v1/logo/solana/(${B58})(?:[?#].*)?$`);
const SOL_HREF = new RegExp(`/(?:trade|token)/(${B58})(?:\\?[^#]*chain=solana|$)`);
const SOL_ID = new RegExp(`^sol:(${B58})$`);
const BARE = new RegExp(`^(${B58})$`);
export const mintOf = (...xs) => { for (const x of xs) { const s = String(x ?? ""); const m = CHORD_SOL_LOGO.exec(s) ?? SOL_HREF.exec(s) ?? SOL_ID.exec(s) ?? BARE.exec(s); if (m) return m[1]; } return null; };
const hueOf = (s) => { let h = 7; for (const ch of String(s ?? "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h % 360; };
const initials = (sym) => (String(sym ?? "").replace(/^\$/, "").replace(/[^\p{L}\p{N}]/gu, "").slice(0, 2) || "?").toUpperCase();
/** A token picture. `logo` may be a third-party URL; `hints` may carry the mint (bare, sol:<mint> or a token link). The
 *  third-party picture is tried first when there is one (CoinGecko's image is the one the data came with), the same-origin
 *  route second; both over a monogram. */
export function tlogo(sym, logo, ...hints) {
  const mint = mintOf(logo, ...hints);
  const own = mint ? `/v1/logo/solana/${mint}` : null;
  const third = safeUrl(logo) && !CHORD_SOL_LOGO.test(String(logo)) ? logo : null;
  const src = third ?? own;
  const alt = own && third ? own : null;
  return `<span class="tlogo" style="--mh:${hueOf(mint ?? sym)}"><b>${esc(initials(sym))}</b>${src ? `<img data-tl src="${esc(src)}"${alt ? ` data-alt="${esc(alt)}"` : ""} alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}</span>`;
}
document.addEventListener("load", (e) => { if (e.target instanceof HTMLImageElement && e.target.hasAttribute("data-tl")) e.target.classList.add("on"); }, true);
document.addEventListener("error", (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.hasAttribute("data-tl")) return;
  const alt = img.dataset.alt;
  if (alt) { img.removeAttribute("data-alt"); img.src = alt; } else img.remove();
}, true);

// ── markdown (escaped first; model text never becomes HTML) ──
let hN = 0;
export const plain = (h) => String(h ?? "").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").trim();
const FIG = /^[~≈]?[+\u2212-]?\$?\d[\d,]*(?:\.\d+)?\s?(?:[kKMBT]|%|x|×|bps)?$/;
const isFig = (t) => t.split(/\s*\/\s*/).every((x) => FIG.test(x));
export const signOf = (t) => (/^[+]\$?\d/.test(t) ? "up" : /^[\u2212-]\$?\d/.test(t) ? "down" : "");
const ADDR = /^(?:[1-9A-HJ-NP-Za-km-z]{2,8}(?:…|\.\.\.)[1-9A-HJ-NP-Za-km-z]{2,8}|0x[0-9a-fA-F]{2,8}(?:…|\.\.\.)[0-9a-fA-F]{2,8})$/;
export function md(text) {
  // a long dash between two clauses reads as a comma; one standing alone in a table cell stays
  // a figure printed to sixteen places is trimmed to four significant digits
  // a "TL;DR" line standing alone says nothing: the answer already leads
  text = String(text ?? "").replace(/^[ \t]*(?:#{1,4}[ \t]*)?(?:\*\*)?TL;?DR:?(?:\*\*)?:?[ \t]*$\n?/gim, "");
  text = String(text ?? "").replace(/(?<![\w.])(\d+)\.(\d{7,})(?![\w])/g, (m) => { const n = Number(m); return !Number.isFinite(n) || n === 0 ? m : n >= 1 ? String(+n.toFixed(4)) : n.toFixed(Math.min(20, 3 - Math.floor(Math.log10(n)))); });
  const lines = esc(String(text ?? "").replace(/([\w)%.\]"'*`]) ?— ?(?=[\w("'$*`])/g, "$1, ")).split("\n");
  const out = []; let list = null, olist = null, table = null;
  const inline = (s) => s.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/`([^`]+)`/g, "<code>$1</code>");
  const flush = () => {
    if (list) { out.push(`<ul>${list.map((l) => `<li>${inline(l)}</li>`).join("")}</ul>`); list = null; }
    if (olist) { out.push(`<ol>${olist.map((l) => `<li>${inline(l)}</li>`).join("")}</ol>`); olist = null; }
    if (table) {
      const rows = table.filter((r) => !/^\s*\|?\s*:?-{2,}/.test(r)).map((r) => r.replace(/^\s*\||\|\s*$/g, "").split("|").map((c) => inline(c.trim())));
      let [head, ...body] = rows;
      if (head.every((c) => !c.trim())) { head = null; }
      // Figures line up: a column that is mostly numbers is right-aligned; signed figures take the up / down colour;
      // shortened addresses are set in mono.
      const ncol = Math.max(head?.length ?? 0, ...body.map((r) => r.length));
      const numCol = Array.from({ length: ncol }, (_, j) => { const xs = body.map((r) => plain(r[j])).filter(Boolean); return xs.length > 0 && xs.filter(isFig).length / xs.length >= 0.6; });
      const td = (c, j) => { const t = plain(c), cls = [numCol[j] && "r", signOf(t), ADDR.test(t) && "addr"].filter(Boolean).join(" "); return `<td${cls ? ` class="${cls}"` : ""}>${c}</td>`; };
      out.push(`<div class="tbl"><table>${head ? `<thead><tr>${head.map((c, j) => `<th${numCol[j] ? ' class="r"' : ""}>${c}</th>`).join("")}</tr></thead>` : ""}<tbody>${body.map((r) => `<tr>${r.map(td).join("")}</tr>`).join("")}</tbody></table></div>`);
      table = null;
    }
  };
  for (const l of lines) {
    if (/^\s*\|.*\|\s*$/.test(l)) { if (list || olist) flush(); (table ??= []).push(l); continue; }
    if (/^\s*[-*•]\s+/.test(l)) { if (table || olist) flush(); (list ??= []).push(l.replace(/^\s*[-*•]\s+/, "")); continue; }
    if (/^\s*\d+[.)]\s+/.test(l)) { if (table || list) flush(); (olist ??= []).push(l.replace(/^\s*\d+[.)]\s+/, "")); continue; }
    flush();
    if (/^#{1,4}\s+/.test(l)) out.push(`<h3 id="h${++hN}">${inline(l.replace(/^#{1,4}\s+/, ""))}</h3>`);
    else if (l.trim()) out.push(`<p>${inline(l)}</p>`);
  }
  flush();
  return out.join("");
}
