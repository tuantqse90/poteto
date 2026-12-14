// Tables, post feeds and charts a tool returned, drawn as plain SVG at the box's real width.
import { esc, fmtPrice, fmtUsd, safeUrl, signOf } from "./lib.js";

// Table numbers: whole figures with separators from 1,000 up, four significant digits under 1 (a $0.000003692 price stays
// readable), up to four decimals in between.
const cell = (v) => (v == null ? "" : typeof v === "number" ? (!Number.isFinite(v) ? "" : v === 0 ? "0" : Math.abs(v) >= 1000 ? v.toLocaleString("en-US", { maximumFractionDigits: 0 }) : Math.abs(v) >= 1 ? v.toLocaleString("en-US", { maximumFractionDigits: 4 }) : v.toLocaleString("en-US", { maximumSignificantDigits: 4 })) : String(v));
// ── charts (Chord's line / bar / donut viz) as plain SVG, drawn at the box's real width (no stretched text) ──
const PALETTE = ["var(--accent)", "#17A862", "#F2A20C", "#3B9EFF", "#F0508A", "#17132B"];
const vfmt = (n, unit) => (n == null || !Number.isFinite(n) ? "" : unit === "usd" || (unit === "price" && Math.abs(n) >= 1000) ? fmtUsd(n) : unit === "pct" ? `${n.toFixed(Math.abs(n) >= 10 ? 0 : 1)}%` : unit === "price" ? fmtPrice(n) : Math.abs(n) >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : Math.abs(n) >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : Math.abs(n) < 1 && n !== 0 ? `${+n.toPrecision(3)}` : `${+n.toFixed(2)}`);
const xfmt = (s) => String(s ?? "").replace(/^(\d{2,4}-\d{2}(?:-\d{2})?)T(\d{2}:\d{2}).*$/, "$1 $2").slice(0, 16);
/** A one-series line: its last value and the move from its first value (not for percentages). */
function chartStats(v) {
  if (v.kind !== "line" || (v.series ?? []).length !== 1) return null;
  const vals = (v.series[0].values ?? []).filter((x) => x != null && Number.isFinite(x));
  if (vals.length < 2) return null;
  const first = vals[0], last = vals[vals.length - 1];
  return { last, chg: v.unit !== "pct" && first > 0 ? (last / first - 1) * 100 : null };
}
const CH = 200;
// Axis labels of sub-cent prices in the terminal style: $0.000003881 → $0.0₅3881 (five zeros after the point).
const tiny = (t) => String(t).replace(/^(-?\$?)0\.(0{4,})(\d+)$/, (_, p, z, d) => `${p}0.0${[...String(z.length)].map((c) => "₀₁₂₃₄₅₆₇₈₉"[c]).join("")}${d}`);
function chartSvg(v, W = 640) {
  const H = CH, R = 10, T = 10, B = 24;
  const xs = v.x ?? [], series = (v.series ?? []).slice(0, 6);
  const n = xs.length || Math.max(0, ...series.map((s) => s.values?.length ?? 0));
  if (!n || !series.length) return null;
  let vals = series.flatMap((s) => (s.values ?? []).filter((x) => x != null && Number.isFinite(x)));
  if (v.kind === "bar" && v.stacked) vals = Array.from({ length: n }, (_, i) => series.reduce((a, s) => a + (s.values?.[i] ?? 0), 0)).concat(0);
  if (v.kind === "bar") vals.push(0);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return null;
  if (lo === hi) { lo -= Math.abs(lo) * 0.05 || 1; hi += Math.abs(hi) * 0.05 || 1; }
  const pad = (hi - lo) * 0.06; if (v.kind === "line") { lo -= pad; hi += pad; }
  const ticks = [0, 1, 2, 3].map((k) => lo + ((hi - lo) * k) / 3);
  const tl = ticks.map((t) => tiny(vfmt(t, v.unit)));
  const L = Math.ceil(Math.max(...tl.map((t) => t.length)) * 6.4) + 12;
  const y = (val) => T + (H - T - B) * (1 - (val - lo) / (hi - lo));
  const xw = (W - L - R) / n, xc = (i) => L + xw * (i + 0.5);
  const st = chartStats(v);
  const one = st ? (st.chg != null && st.chg < 0 ? "var(--bad)" : "var(--ok)") : null;
  let g = ticks.map((t, k) => `<line x1="${L}" x2="${W - R}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}" class="grid"/><text x="${L - 8}" y="${(y(t) + 3.5).toFixed(1)}" text-anchor="end">${esc(tl[k])}</text>`).join("");
  const lab = (W < 440 ? [0, n - 1] : [0, Math.floor((n - 1) / 2), n - 1]).filter((v2, i, a) => a.indexOf(v2) === i);
  g += lab.map((i, k) => `<text x="${(k === 0 ? Math.max(L, xc(i) - xw / 2) : k === lab.length - 1 && i === n - 1 ? W - R : xc(i)).toFixed(1)}" y="${H - 7}" text-anchor="${k === 0 && lab.length > 1 ? "start" : i === n - 1 ? "end" : "middle"}">${esc(xfmt(xs[i]))}</text>`).join("");
  if (v.kind === "line") {
    g += series.map((s, k) => { const pts = (s.values ?? []).map((val, i) => (val == null ? null : `${xc(i).toFixed(1)},${y(val).toFixed(1)}`)).filter(Boolean); return pts.length ? `<polyline fill="none" stroke="${one ?? PALETTE[k]}" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round" points="${pts.join(" ")}"/>` : ""; }).join("");
  } else {
    const bw = Math.max(1.5, (xw * 0.72) / (v.stacked ? 1 : series.length));
    for (let i = 0; i < n; i++) {
      let base = 0;
      series.forEach((s, k) => {
        const val = s.values?.[i]; if (val == null || !Number.isFinite(val)) return;
        const from = v.stacked ? base : 0, to = v.stacked ? base + val : val; if (v.stacked) base += val;
        const x0 = v.stacked ? xc(i) - bw / 2 : xc(i) - (bw * series.length) / 2 + bw * k;
        g += `<rect x="${x0.toFixed(1)}" y="${Math.min(y(from), y(to)).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1, Math.abs(y(to) - y(from))).toFixed(1)}" fill="${series.length > 1 ? PALETTE[k] : val < 0 ? "var(--bad)" : PALETTE[0]}" rx="1.5"/>`;
      });
    }
    g += `<line x1="${L}" x2="${W - R}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" class="zero"/>`;
  }
  return { svg: `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(v.title)}">${g}</svg>`, geo: { L, R, T, B, H, W, n, xw, lo, hi, line: v.kind === "line", one } };
}
function chartBox(v, i) {
  const series = (v.series ?? []).slice(0, 6);
  const drawn = chartSvg(v);
  if (!drawn) return "";
  const st = chartStats(v);
  const legend = series.length > 1 ? `<div class="vleg">${series.map((s, k) => `<span><i style="background:${PALETTE[k]}"></i>${esc(s.name)}</span>`).join("")}</div>` : "";
  const head = st ? `<span class="vlast"><b>${esc(vfmt(st.last, v.unit))}</b>${st.chg != null ? `<small class="${st.chg >= 0 ? "up" : "down"}">${st.chg > 0 ? "+" : ""}${st.chg.toFixed(2)}%</small>` : ""}</span>` : "";
  return `<div class="viz chart" data-vi="${i}"><div class="vh"><span class="vt1">${esc(v.title)}</span>${head}</div><div class="vplot">${drawn.svg}<span class="vxh" hidden></span><span class="vdot" hidden></span><div class="vtip" hidden></div></div>${legend}</div>`;
}
const chartRO = typeof ResizeObserver === "function" ? new ResizeObserver((es) => { for (const e of es) if (e.target._chart) drawChart(e.target._chart); }) : null;
function drawChart(node) {
  const plot = node.querySelector(".vplot"); const W = Math.round(plot?.clientWidth ?? 0);
  if (!W || W === node._w || !node._v) return;
  const d = chartSvg(node._v, W); if (!d) return;
  node._w = W; node._geo = d.geo;
  plot.querySelector("svg")?.remove(); plot.insertAdjacentHTML("afterbegin", d.svg);
}
/** Hover (or touch) a chart: a crosshair, the point and its value with its x label. */
export function mountChart(node, v) {
  node._v = v;
  node.querySelector(".vplot")._chart = node;
  if (chartRO) chartRO.observe(node.querySelector(".vplot")); else drawChart(node);
  const plot = node.querySelector(".vplot"), xh = plot.querySelector(".vxh"), dot = plot.querySelector(".vdot"), tip = plot.querySelector(".vtip");
  const hide = () => { xh.hidden = dot.hidden = tip.hidden = true; };
  plot.addEventListener("pointerleave", hide);
  plot.addEventListener("pointermove", (e) => {
    const g = node._geo; if (!g) return;
    const px = e.clientX - plot.getBoundingClientRect().left;
    const i = Math.max(0, Math.min(g.n - 1, Math.floor((px - g.L) / g.xw)));
    const x = g.L + g.xw * (i + 0.5);
    const series = (v.series ?? []).slice(0, 6);
    const vals = series.map((s) => s.values?.[i]).map((val) => (val == null || !Number.isFinite(val) ? null : val));
    if (vals.every((val) => val == null)) return hide();
    xh.hidden = false; xh.style.left = `${x}px`;
    const first = vals.find((val) => val != null);
    if (g.line && series.length === 1 && first != null) { dot.hidden = false; dot.style.left = `${x}px`; dot.style.top = `${g.T + (g.H - g.T - g.B) * (1 - (first - g.lo) / (g.hi - g.lo))}px`; dot.style.background = g.one; } else dot.hidden = true;
    tip.innerHTML = `<small>${esc(xfmt(v.x?.[i]))}</small>${series.map((s, k) => (vals[k] == null ? "" : `<span>${series.length > 1 ? `<i style="background:${PALETTE[k]}"></i>${esc(s.name)} ` : ""}<b>${esc(vfmt(vals[k], v.unit))}</b></span>`)).join("")}`;
    tip.hidden = false;
    const tw = tip.offsetWidth;
    tip.style.left = `${Math.max(g.L, Math.min(g.W - g.R - tw, x + 10 + tw > g.W - g.R ? x - tw - 10 : x + 10))}px`;
  });
}
function donutSvg(v) {
  const sl = (v.slices ?? []).filter((x) => x.value > 0).slice(0, 8);
  const tot = sl.reduce((a, x) => a + x.value, 0);
  if (!tot) return "";
  let a0 = -Math.PI / 2, g = "";
  const C = 90, r1 = 80, r0 = 52;
  sl.forEach((x, k) => {
    const a1 = a0 + (x.value / tot) * Math.PI * 2, big = a1 - a0 > Math.PI ? 1 : 0;
    const p = (r, a) => `${(C + r * Math.cos(a)).toFixed(2)},${(C + r * Math.sin(a)).toFixed(2)}`;
    g += sl.length === 1 ? `<circle cx="${C}" cy="${C}" r="${(r0 + r1) / 2}" fill="none" stroke="${PALETTE[k]}" stroke-width="${r1 - r0}"/>` : `<path d="M${p(r1, a0)} A${r1},${r1} 0 ${big} 1 ${p(r1, a1)} L${p(r0, a1)} A${r0},${r0} 0 ${big} 0 ${p(r0, a0)} Z" fill="${PALETTE[k % PALETTE.length]}"/>`;
    a0 = a1;
  });
  return `<div class="viz chart donut"><div class="vh">${esc(v.title)}</div><div class="dw"><svg viewBox="0 0 180 180" role="img" aria-label="${esc(v.title)}">${g}</svg><div class="vleg col">${sl.map((x, k) => `<span><i style="background:${PALETTE[k % PALETTE.length]}"></i>${esc(x.name)} <b>${v.unit === "usd" ? fmtUsd(x.value) : `${((x.value / tot) * 100).toFixed(1)}%`}</b></span>`).join("")}</div></div></div>`;
}
export function vizHtml(v, vi) {
  if (v?.kind === "line" || v?.kind === "bar") return chartBox(v, vi);
  if (v?.kind === "donut") return donutSvg(v);
  if (v?.kind !== "table") return "";
  if (v.posts?.items?.length) {
    return `<div class="viz posts"><div class="vh">${esc(v.posts.label ?? v.title)}</div>${v.posts.items.slice(0, 8).map((p) => {
      const href = safeUrl(p.url);
      const stats = [p.likes != null && `${cell(p.likes)} likes`, p.reposts != null && `${cell(p.reposts)} reposts`, p.views != null && `${cell(p.views)} views`].filter(Boolean).join(" · ");
      return `<a class="post" ${href ? `href="${esc(href)}" target="_blank" rel="noopener"` : ""}><b>${esc(p.name)}</b> <small>@${esc(p.handle)}${p.followers != null ? ` · ${cell(p.followers)} followers` : ""}</small><span>${esc(String(p.text ?? "").slice(0, 280))}</span>${stats ? `<small>${esc(stats)}</small>` : ""}</a>`;
    }).join("")}</div>`;
  }
  const links = Array.isArray(v.links) && v.links.some(Boolean);
  const rows = (v.rows ?? []).slice(0, 25).map((r, i) => `<tr>${r.map((c, j) => {
    const href = links && j === (v.linkCol ?? 0) ? safeUrl(v.links[i]) : null;
    const cls = [v.align?.[j] === "r" && "r", typeof c === "string" && signOf(c.trim())].filter(Boolean).join(" ");
    return `<td${cls ? ` class="${cls}"` : ""}>${href ? `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(cell(c))}</a>` : esc(cell(c))}</td>`;
  }).join("")}</tr>`).join("");
  const nr = (v.rows ?? []).length;
  return `<details class="viz"${links ? " open" : ""}><summary><span class="vt1">${esc(v.title)}</span><small>${nr} row${nr === 1 ? "" : "s"}</small></summary><div class="vt"><table><tr>${(v.columns ?? []).map((c, j) => `<th${v.align?.[j] === "r" ? ' class="r"' : ""}>${esc(c)}</th>`).join("")}</tr>${rows}</table></div></details>`;
}
