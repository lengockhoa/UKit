// audit-script.mjs — in-page DOM audit. Serialized and evaluated inside the page (no imports, no closures).
// Returns { findings:[{rule,severity,selector,rect,detail}], unknownContrast:n }. Objective checks only.
export function auditInPage(opts) {
  const findings = []; let unknownContrast = 0; const MAXPER = 12; const counts = {};
  const add = (rule, severity, el, detail) => {
    counts[rule] = (counts[rule] || 0) + 1; if (counts[rule] > MAXPER) return;
    let rect = null, selector = null;
    if (el && el.getBoundingClientRect) { const r = el.getBoundingClientRect(); rect = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; selector = sel(el); }
    findings.push({ rule, severity, selector, rect, detail });
  };
  const sel = (el) => {
    if (el === document.documentElement) return 'html'; if (el.id) return `${el.tagName.toLowerCase()}#${CSS.escape(el.id)}`;
    const parts = []; let e = el;
    while (e && e.nodeType === 1 && parts.length < 4 && e !== document.body) {
      let s = e.tagName.toLowerCase(); const c = (typeof e.className === 'string' ? e.className : '').trim().split(/\s+/).filter(Boolean).slice(0, 2);
      if (c.length) s += `.${c.map((x) => CSS.escape(x)).join('.')}`;
      if (e.parentElement) { const same = [...e.parentElement.children].filter((x) => x.tagName === e.tagName); if (same.length > 1) s += `:nth-of-type(${same.indexOf(e) + 1})`; }
      parts.unshift(s); if (e.id) break; e = e.parentElement;
    }
    return parts.join(' > ');
  };
  // checkVisibility also sees what the computed style of the element cannot: the content of a closed <details> keeps its size.
  const visible = (el) => { const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility !== 'visible' || parseFloat(cs.opacity) === 0 || el.checkVisibility?.() === false) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const all = [...document.body.querySelectorAll('*')].slice(0, 3000);
  const vis = all.filter((e) => !['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'META', 'LINK'].includes(e.tagName) && visible(e));

  const accName = (el) => {
    const t = (v) => (v || '').replace(/\s+/g, ' ').trim();
    if (t(el.getAttribute('aria-label'))) return 'aria-label';
    const lb = el.getAttribute('aria-labelledby');
    if (lb && lb.split(/\s+/).some((id) => { const n = document.getElementById(id); return n && t(n.textContent); })) return 'aria-labelledby';
    if (el.labels && [...el.labels].some((l) => t(l.textContent))) return 'label';
    if (t(el.getAttribute('title'))) return 'title';
    if (el.tagName === 'INPUT' && ['submit', 'button', 'reset'].includes(el.type) && t(el.value)) return 'value';
    if (el.tagName === 'INPUT' && ['submit', 'reset'].includes(el.type) && !el.hasAttribute('value')) return 'browser default';
    if (el.tagName === 'INPUT' && el.type === 'image' && t(el.alt)) return 'alt';
    if (t(el.textContent)) return 'text';
    if ([...el.querySelectorAll('img[alt]')].some((i) => t(i.alt)) || [...el.querySelectorAll('svg title')].some((x) => t(x.textContent))) return 'content';
    return null;
  };

  // 1. page-level
  const de = document.documentElement;
  if (de.scrollWidth > window.innerWidth + 1) {
    const culprit = vis.find((e) => e.getBoundingClientRect().right > window.innerWidth + 1) || de;
    add('horizontal-overflow', 'error', culprit, `scrollWidth ${de.scrollWidth} > viewport ${window.innerWidth}`);
  }
  if (!de.getAttribute('lang')) add('missing-lang', 'warn', de, '<html> has no lang attribute');
  if (!document.querySelector('meta[name="viewport"]')) add('missing-viewport-meta', 'warn', de, 'no <meta name="viewport">');

  // 1b. table wider than its nearest scroll/clip ancestor at desktop width (page-level overflow is horizontal-overflow above)
  if (window.innerWidth >= 1024) {
    for (const t of [...document.querySelectorAll('table')].filter(visible).slice(0, 20)) {
      let box = t.parentElement; while (box && box !== document.body && box !== de) { const c = getComputedStyle(box); if (/(auto|scroll|hidden|clip)/.test(c.overflowX)) break; box = box.parentElement; }
      if (!box || box === document.body || box === de) continue; // page-level case is reported by horizontal-overflow
      const scrolls = /(auto|scroll)/.test(getComputedStyle(box).overflowX);
      const tw = Math.max(t.scrollWidth, Math.round(t.getBoundingClientRect().width)), cw = box.clientWidth;
      if (tw <= cw + 4) continue;
      const cells = t.querySelectorAll('th'); const last = ((cells[cells.length - 1] || {}).textContent || '').replace(/\s+/g, ' ').trim().slice(0, 30);
      add('table-overflow', 'warn', t, `table is ${tw}px wide in a ${cw}px container at ${window.innerWidth}px: ${tw - cw}px of columns${last ? ` (last: '${last}')` : ''} ${scrolls ? 'are off-screen until the user scrolls horizontally' : 'are clipped and unreachable'}; reduce column widths, move row actions into an overflow menu, or truncate long text`);
    }
  }

  // 2. clipped text (visually-hidden / sr-only text is intentionally clipped: 1-2px box or clip/clip-path set)
  const srOnly = (e, cs) => { const r = e.getBoundingClientRect(); return r.width <= 2 || r.height <= 2 || (cs.clip && cs.clip !== 'auto') || /inset\(\s*50%/.test(cs.clipPath || ''); };
  for (const e of vis) {
    const cs = getComputedStyle(e);
    if (srOnly(e, cs)) continue;
    if ((cs.overflowX === 'hidden' || cs.overflow === 'hidden') && e.scrollWidth > e.clientWidth + 1 && cs.textOverflow !== 'ellipsis' && !e.getAttribute('title') && (e.textContent || '').trim()) add('clipped-text', 'warn', e, `scrollWidth ${e.scrollWidth} > clientWidth ${e.clientWidth}, overflow hidden, no ellipsis/title`);
  }

  // 3. interactive checks
  const interactive = vis.filter((e) => e.matches('a[href],button,input:not([type=hidden]),select,textarea,[role=button],[tabindex]:not([tabindex="-1"])'));
  const ir = interactive.slice(0, 250).map((e) => [e, e.getBoundingClientRect()]);
  for (let i = 0; i < ir.length; i++) for (let j = i + 1; j < ir.length; j++) {
    const [a, ra] = ir[i], [b, rb] = ir[j]; if (a.contains(b) || b.contains(a)) continue;
    const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left), h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
    if (w > 0 && h > 0 && (w * h) / Math.min(ra.width * ra.height, rb.width * rb.height) > 0.3) add('overlapping-controls', 'error', a, `overlaps ${sel(b)} by ${Math.round((w * h) / Math.min(ra.width * ra.height, rb.width * rb.height) * 100)}%`);
  }
  if (opts.mobile) for (const [e, r] of ir) { if (getComputedStyle(e).display === 'inline' && e.tagName === 'A') continue; if (r.width < 24 || r.height < 24) add('touch-target-size', 'error', e, `${Math.round(r.width)}x${Math.round(r.height)} CSS px < 24x24 (WCAG 2.2 SC 2.5.8)`); }
  for (const e of interactive) {
    const isField = ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.tagName) && !['submit', 'button', 'reset', 'image'].includes(e.type);
    if (accName(e)) continue;
    if (isField) add('form-label', 'error', e, `${e.tagName.toLowerCase()}${e.type ? `[type=${e.type}]` : ''} has no label, aria-label or title`);
    else if (['A', 'BUTTON', 'INPUT'].includes(e.tagName) || e.getAttribute('role') === 'button') add('control-name', 'error', e, 'interactive control has no accessible name');
  }
  for (const img of document.querySelectorAll('img')) if (!img.hasAttribute('alt') && !['presentation', 'none'].includes(img.getAttribute('role')) && visible(img)) add('image-alt', 'error', img, 'img without alt attribute');

  // 4. headings
  let prev = 0; for (const h of vis.filter((e) => /^H[1-6]$/.test(e.tagName))) { const l = +h.tagName[1]; if (prev && l > prev + 1) add('heading-order', 'warn', h, `h${prev} followed by h${l}`); prev = l; }

  // 5. contrast
  // Computed colours keep their authored space (Tailwind v4 is oklch): rgb, oklab, oklch and color(srgb) are read, others are null.
  const parse = (c) => {
    const m = /^(rgba?|oklab|oklch|color)\(([^)]*)\)/.exec(String(c).trim()); if (!m) return null;
    const w = m[2].split(/[ ,/]+/).filter(Boolean); const space = m[1] === 'color' ? w.shift() : m[1];
    const n = (v, full = 1) => (v === undefined || v === 'none' ? 0 : v.endsWith('%') ? (parseFloat(v) / 100) * full : parseFloat(v));
    const a = w[3] === undefined ? 1 : n(w[3]);
    const enc = (v) => 255 * Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
    if (space === 'rgb' || space === 'rgba') return { r: n(w[0], 255), g: n(w[1], 255), b: n(w[2], 255), a };
    if (space === 'srgb') return { r: 255 * n(w[0]), g: 255 * n(w[1]), b: 255 * n(w[2]), a };
    if (space === 'srgb-linear') return { r: enc(n(w[0])), g: enc(n(w[1])), b: enc(n(w[2])), a };
    if (space !== 'oklab' && space !== 'oklch') return null;
    const L = n(w[0]); let x = n(w[1], 0.4); let y = n(w[2], 0.4);
    if (space === 'oklch') { const h = (n(w[2]) * Math.PI) / 180; y = x * Math.sin(h); x *= Math.cos(h); }
    const l = (L + 0.3963377774 * x + 0.2158037573 * y) ** 3, s = (L - 0.0894841775 * x - 1.291485548 * y) ** 3, md = (L - 0.1055613458 * x - 0.0638541728 * y) ** 3;
    return { r: enc(4.0767416621 * l - 3.3077115913 * md + 0.2309699292 * s), g: enc(-1.2684380046 * l + 2.6097574011 * md - 0.3413193965 * s), b: enc(-0.0041960863 * l - 0.7034186147 * md + 1.707614701 * s), a };
  };
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const blend = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
  const bgOf = (el) => {
    const stack = []; for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.backgroundImage !== 'none') return null; const c = parse(cs.backgroundColor); if (!c && cs.backgroundColor) return null; if (c && c.a > 0) { stack.push(c); if (c.a === 1) break; } }
    let base = { r: 255, g: 255, b: 255, a: 1 }; for (let i = stack.length - 1; i >= 0; i--) base = blend(stack[i], base); return base;
  };
  let checked = 0;
  for (const e of vis) {
    if (checked >= 400) break;
    if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue; checked++;
    const cs = getComputedStyle(e); const fg = parse(cs.color); const bg = bgOf(e);
    if (!fg || !bg) { unknownContrast++; continue; }
    const f = fg.a < 1 ? blend(fg, bg) : fg; const l1 = lum(f), l2 = lum(bg); const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    const px = parseFloat(cs.fontSize); const large = px >= 24 || (px >= 18.66 && parseInt(cs.fontWeight, 10) >= 700); const need = large ? 3 : 4.5;
    if (ratio < need) add('low-contrast', 'error', e, `contrast ${ratio.toFixed(2)}:1 < ${need}:1 (${cs.color} on rgb(${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)}))`);
  }

  // 6. focus styles (heuristic) + reduced motion
  // Unreadable sheets (file:// or cross-origin) cannot prove absence, so they suppress the heuristic instead of a false warning.
  let focusRule = false, unreadable = 0; for (const ss of document.styleSheets) { try { for (const r of ss.cssRules) if (/:focus/.test(r.cssText)) { focusRule = true; break; } } catch (_) { unreadable++; } if (focusRule) break; }
  if (!focusRule && !unreadable && interactive.length) add('focus-style-missing', 'warn', de, 'heuristic: no stylesheet rule uses :focus/:focus-visible (browser default may still apply)');
  if (opts.reducedMotion) for (const e of vis) { const cs = getComputedStyle(e); if (cs.animationName !== 'none' && cs.animationName && parseFloat(cs.animationDuration) > 0.01) add('reduced-motion', 'error', e, `animation ${cs.animationName} runs ${cs.animationDuration} despite prefers-reduced-motion`); }
  return { findings, unknownContrast, suppressed: Object.fromEntries(Object.entries(counts).filter(([, n]) => n > MAXPER).map(([k, n]) => [k, n - MAXPER])) };
}

/** In-page perf observers; installed with Page.addScriptToEvaluateOnNewDocument so every navigation starts fresh. */
export function perfObserverSource() {
  return `(() => { const P = window.__ukitPerf = { lcp: null, cls: null, longTasks: null, inp: null, supported: {} };
    const obs = (type, fn, extra) => { try { if (!(PerformanceObserver.supportedEntryTypes || []).includes(type)) return false; new PerformanceObserver((l) => l.getEntries().forEach(fn)).observe(Object.assign({ type, buffered: true }, extra || {})); return true; } catch (e) { return false; } };
    const inp = (e) => { if (e.interactionId > 0) P.inp = Math.max(P.inp || 0, e.duration); };
    if (obs('largest-contentful-paint', (e) => { P.lcp = e.startTime; })) P.supported.lcp = true;
    if (obs('layout-shift', (e) => { if (!e.hadRecentInput) P.cls = (P.cls || 0) + e.value; })) { P.supported.cls = true; P.cls = P.cls || 0; }
    const evOk = obs('event', inp, { durationThreshold: 16 }); const fiOk = obs('first-input', inp); if (evOk || fiOk) P.supported.inp = true;
    if (obs('longtask', () => { P.longTasks = (P.longTasks || 0) + 1; })) { P.supported.longtask = true; P.longTasks = P.longTasks || 0; }
  })();`;
}

/** In-page palette facts (not a score). Serialized and evaluated in the page: no imports, no closures. */
export function paletteInPage(opts) {
  // Computed colours keep their authored space (Tailwind v4 is oklch): rgb, oklab, oklch and color(srgb) are read, others are null.
  const parse = (c) => {
    const m = /^(rgba?|oklab|oklch|color)\(([^)]*)\)/.exec(String(c).trim()); if (!m) return null;
    const w = m[2].split(/[ ,/]+/).filter(Boolean); const space = m[1] === 'color' ? w.shift() : m[1];
    const n = (v, full = 1) => (v === undefined || v === 'none' ? 0 : v.endsWith('%') ? (parseFloat(v) / 100) * full : parseFloat(v));
    const a = w[3] === undefined ? 1 : n(w[3]);
    const enc = (v) => 255 * Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
    if (space === 'rgb' || space === 'rgba') return { r: n(w[0], 255), g: n(w[1], 255), b: n(w[2], 255), a };
    if (space === 'srgb') return { r: 255 * n(w[0]), g: 255 * n(w[1]), b: 255 * n(w[2]), a };
    if (space === 'srgb-linear') return { r: enc(n(w[0])), g: enc(n(w[1])), b: enc(n(w[2])), a };
    if (space !== 'oklab' && space !== 'oklch') return null;
    const L = n(w[0]); let x = n(w[1], 0.4); let y = n(w[2], 0.4);
    if (space === 'oklch') { const h = (n(w[2]) * Math.PI) / 180; y = x * Math.sin(h); x *= Math.cos(h); }
    const l = (L + 0.3963377774 * x + 0.2158037573 * y) ** 3, s = (L - 0.0894841775 * x - 1.291485548 * y) ** 3, md = (L - 0.1055613458 * x - 0.0638541728 * y) ** 3;
    return { r: enc(4.0767416621 * l - 3.3077115913 * md + 0.2309699292 * s), g: enc(-1.2684380046 * l + 2.6097574011 * md - 0.3413193965 * s), b: enc(-0.0041960863 * l - 0.7034186147 * md + 1.707614701 * s), a };
  };
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = ({ r, g, b }) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  const chroma = ({ r, g, b }) => { // OKLab chroma from sRGB
    const R = lin(r), G = lin(g), B = lin(b);
    const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B), m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B), s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
    const a = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s, bb = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
    return Math.sqrt(a * a + bb * bb);
  };
  const hex = (c) => `#${[c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
  const blend = (t, b) => ({ r: t.r * t.a + b.r * (1 - t.a), g: t.g * t.a + b.g * (1 - t.a), b: t.b * t.a + b.b * (1 - t.a), a: 1 });
  // `unsure`: an image or an unreadable colour lies behind the element, so a contrast against the result would be a guess.
  const bgOf = (el) => { const st = []; let unsure = false; for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); const c = parse(cs.backgroundColor); if (cs.backgroundImage !== 'none' || (!c && cs.backgroundColor)) unsure = true; if (c && c.a > 0) { st.push(c); if (c.a === 1) break; } } let base = { r: 255, g: 255, b: 255, a: 1 }; for (let i = st.length - 1; i >= 0; i--) base = blend(st[i], base); return { ...base, unsure }; };
  const ratio = (a, b) => { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
  const visible = (el) => { const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility !== 'visible' || parseFloat(cs.opacity) === 0 || el.checkVisibility?.() === false) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const text = new Map(), bgs = new Map(), all = new Map();
  const bump = (m, c) => { if (!c || c.a === 0) return; const k = hex(c); m.set(k, (m.get(k) || 0) + 1); all.set(k, c); };
  let n = 0;
  for (const e of document.body.querySelectorAll('*')) {
    if (++n > 3000) break; if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'META', 'LINK'].includes(e.tagName) || !visible(e)) continue;
    const cs = getComputedStyle(e);
    if ([...e.childNodes].some((x) => x.nodeType === 3 && x.textContent.trim())) { const f = parse(cs.color); if (f) bump(text, f.a < 1 ? blend(f, bgOf(e)) : f); }
    const b = parse(cs.backgroundColor); if (b && b.a > 0) bump(bgs, b.a < 1 ? blend(b, bgOf(e.parentElement || e)) : b);
  }
  const top = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([color, count]) => ({ color, count }));
  const chromatic = [...all.entries()].map(([k, c]) => [k, chroma(c)]);
  const focusables = [...document.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea,[tabindex]:not([tabindex="-1"]),summary')].filter(visible).slice(0, 20);
  const sig = (e) => { const c = getComputedStyle(e); return [c.outlineStyle, c.outlineWidth, c.outlineColor, c.boxShadow].join('|'); };
  const selOf = (e) => (e.id ? `${e.tagName.toLowerCase()}#${e.id}` : e.tagName.toLowerCase());
  const focusIndicator = [];
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  for (const e of focusables) {
    e.blur(); const before = sig(e); const bg = bgOf(e);
    try { e.focus({ focusVisible: true }); } catch (_) { e.focus(); }
    const cs = getComputedStyle(e); const after = sig(e); const changed = before !== after;
    let color = null; const hasOutline = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0;
    if (hasOutline) color = parse(cs.outlineColor); else { const m = /(?:rgba?|oklab|oklch|color)\([^)]+\)/.exec(cs.boxShadow); if (m && cs.boxShadow !== 'none') color = parse(m[0]); }
    const fc = color && color.a < 1 ? blend(color, bg) : color;
    focusIndicator.push({ selector: selOf(e), changed, outline: hasOutline ? `${cs.outlineWidth} ${cs.outlineStyle} ${cs.outlineColor}` : 'none', boxShadow: cs.boxShadow === 'none' ? null : cs.boxShadow, contrast: fc && !bg.unsure ? Math.round(ratio(fc, bg) * 100) / 100 : null });
    e.blur();
  }
  // restore the sequential-focus starting point so a later Tab pass begins at the document start
  try { const rg = document.createRange(); rg.setStart(document.body, 0); rg.collapse(true); const sl = getSelection(); sl.removeAllRanges(); sl.addRange(rg); sl.removeAllRanges(); window.scrollTo(0, 0); } catch (_) { /* best effort */ }
  return { textColors: top(text), backgroundColors: top(bgs), accentCount: chromatic.filter(([, c]) => c > 0.04).length, highChroma: chromatic.filter(([, c]) => c > 0.15).length, focusIndicator };
}
