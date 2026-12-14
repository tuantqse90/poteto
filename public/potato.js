// Poteto, the mascot: one SVG potato with soft 3D shading. Its eyes follow the pointer, it blinks, and it has four moods:
// idle, think (looking up while the chat works), happy (the checks came back clean) and worry (they did not).
let n = 0;

/** The potato as an SVG string. `mini` drops the fine detail for avatar sizes. */
export function potato({ mini = false } = {}) {
  const id = `pt${++n}`;
  const body = "M121 30C162 26 200 58 206 106C212 152 190 198 142 208C97 217 48 198 37 149C26 100 63 36 121 30Z";
  return `<svg class="potato${mini ? " mini" : ""}" viewBox="0 0 240 240" aria-hidden="true">
  <defs>
    <radialGradient id="${id}b" cx="36%" cy="27%" r="86%">
      <stop offset="0" stop-color="#FFF0BF"/><stop offset=".34" stop-color="#FFD271"/><stop offset=".68" stop-color="#F3A63A"/><stop offset="1" stop-color="#C9731F"/>
    </radialGradient>
    <linearGradient id="${id}s" x1="0" y1="0" x2="0" y2="1"><stop offset=".45" stop-color="#8C3F0A" stop-opacity="0"/><stop offset="1" stop-color="#8C3F0A" stop-opacity=".42"/></linearGradient>
    <radialGradient id="${id}r" cx="84%" cy="80%" r="42%"><stop offset="0" stop-color="#FFE3FF" stop-opacity=".75"/><stop offset="1" stop-color="#FFE3FF" stop-opacity="0"/></radialGradient>
    <linearGradient id="${id}l" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#2E9E4F"/><stop offset="1" stop-color="#9BEB6B"/></linearGradient>
    <clipPath id="${id}c"><path d="${body}"/></clipPath>
    <filter id="${id}f" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="${mini ? 5 : 7}"/></filter>
    <filter id="${id}g" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="9"/></filter>
  </defs>
  <ellipse class="p-shadow" cx="122" cy="224" rx="62" ry="9" fill="#3A2A8C" opacity=".2" filter="url(#${id}g)"/>
  <g class="p-all">
    <g class="p-sprout">
      <path d="M128 36C127 26 130 18 137 12" fill="none" stroke="#2E9E4F" stroke-width="5" stroke-linecap="round"/>
      <path d="M137 13C141 2 156 -2 168 4C164 17 150 22 137 13Z" fill="url(#${id}l)"/>
      <path d="M135 15C126 8 112 9 105 18C114 27 128 26 135 15Z" fill="url(#${id}l)"/>
    </g>
    <path d="${body}" fill="url(#${id}b)"/>
    <g clip-path="url(#${id}c)">
      <path d="${body}" fill="url(#${id}s)"/>
      <path d="${body}" fill="url(#${id}r)"/>
      <ellipse cx="88" cy="70" rx="40" ry="24" fill="#fff" opacity=".62" transform="rotate(-28 88 70)" filter="url(#${id}f)"/>
      ${mini ? "" : `<g opacity=".5"><ellipse cx="172" cy="92" rx="5" ry="3.2" fill="#B8691C" transform="rotate(24 172 92)"/><ellipse cx="62" cy="158" rx="5.4" ry="3.4" fill="#B8691C" transform="rotate(-18 62 158)"/><ellipse cx="160" cy="176" rx="4.6" ry="3" fill="#A85A14" transform="rotate(12 160 176)"/></g>`}
      <ellipse class="p-cheek" cx="74" cy="142" rx="13" ry="8" fill="#FF7D7D" opacity=".34" filter="url(#${id}f)"/>
      <ellipse class="p-cheek" cx="170" cy="138" rx="13" ry="8" fill="#FF7D7D" opacity=".34" filter="url(#${id}f)"/>
    </g>
    <g class="p-face">
      <g class="p-brows" fill="none" stroke="#3B220B" stroke-width="5" stroke-linecap="round">
        <path class="p-brow l" d="M84 96C89 91 97 90 103 93"/><path class="p-brow r" d="M139 91C145 88 153 89 158 94"/>
      </g>
      <g class="p-eyes">
        <g class="p-eye l"><ellipse cx="96" cy="120" rx="9" ry="12.5" fill="#2B1808"/><circle cx="99.5" cy="114.5" r="3.4" fill="#fff"/></g>
        <g class="p-eye r"><ellipse cx="148" cy="118" rx="9" ry="12.5" fill="#2B1808"/><circle cx="151.5" cy="112.5" r="3.4" fill="#fff"/></g>
      </g>
      <g class="p-arcs" fill="none" stroke="#2B1808" stroke-width="6" stroke-linecap="round">
        <path d="M86 123C91 113 101 113 106 123"/><path d="M138 121C143 111 153 111 158 121"/>
      </g>
      <path class="p-mouth" d="M112 144C117 150 127 150 132 143" fill="none" stroke="#3B220B" stroke-width="4.5" stroke-linecap="round"/>
      <path class="p-drop" d="M182 62C188 71 190 76 186 81C182 85 176 82 176 76C176 71 179 67 182 62Z" fill="#8FD3FF"/>
    </g>
  </g>
</svg>`;
}

const live = new Set();
let wired = false;
function wire() {
  if (wired) return; wired = true;
  let raf = 0, px = innerWidth / 2, py = innerHeight / 2;
  const paint = () => {
    raf = 0;
    for (const el of live) {
      if (!el.isConnected) { live.delete(el); continue; }
      const r = el.getBoundingClientRect();
      if (!r.width) continue;
      const dx = px - (r.left + r.width / 2), dy = py - (r.top + r.height * 0.5);
      const d = Math.hypot(dx, dy) || 1, k = Math.min(1, d / 260);
      el.style.setProperty("--ex", ((dx / d) * 7 * k).toFixed(2));
      el.style.setProperty("--ey", ((dy / d) * 6 * k).toFixed(2));
    }
  };
  addEventListener("pointermove", (e) => { px = e.clientX; py = e.clientY; if (!raf) raf = requestAnimationFrame(paint); }, { passive: true });
}

/** Put a potato in `el`; its eyes follow the pointer from then on. Returns `{ mood(name) }`. */
export function mountPotato(el, opts) {
  el.innerHTML = potato(opts);
  const svg = el.firstElementChild;
  live.add(svg); wire();
  return {
    el: svg,
    /** idle | think | happy | worry. `forMs` goes back to idle after a while. */
    mood(name, forMs) {
      svg.classList.remove("is-think", "is-happy", "is-worry");
      if (name && name !== "idle") svg.classList.add(`is-${name}`);
      clearTimeout(svg._t);
      if (forMs) svg._t = setTimeout(() => svg.classList.remove("is-think", "is-happy", "is-worry"), forMs);
    },
    hop() { svg.classList.remove("hop"); void svg.getBoundingClientRect(); svg.classList.add("hop"); },
  };
}
