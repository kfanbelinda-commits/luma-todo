/* Looseleaf Ink, adapted from https://github.com/kevintngo/looseleaf.
 * Copyright (c) 2026 Looseleaf contributors. MIT; see warm-assets/LICENSE-looseleaf.txt.
 */
(function(global){
"use strict";
const __modules = {};
// === types.ts ===
__modules["types"] = (function(){
const __exp = {};
return __exp;
})();
// === rng.ts ===
__modules["rng"] = (function(){
const __exp = {};
const AVALANCHE = 0x9e3779b9
function avalanche(h        )         {
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return h >>> 0
}
function hashSeed(s                 )         {
  if (typeof s === 'number') return (Number.isFinite(s) ? avalanche(s >>> 0) : 0) || AVALANCHE
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return avalanche(h) || AVALANCHE
}
function derive(base        , name        )         {
  let h = (0x811c9dc5 ^ base) >>> 0
  h = Math.imul(h, 0x01000193)
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return avalanche(h) || AVALANCHE
}
function build(base        )      {
  let s = base
  let spare                = null
  const next = ()         => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const rng = next
  rng.seed = base
  rng.range = (a, b) => a + (b - a) * next()
  rng.int = (a, b) => a + Math.floor(next() * (b - a + 1))
  rng.chance = (p) => next() < p
  rng.sign = () => (next() < 0.5 ? -1 : 1)
  rng.pick = (arr) => arr[Math.floor(next() * arr.length)]
  rng.gauss = (mean = 0, sd = 1) => {
    if (spare !== null) {
      const v = spare
      spare = null
      return mean + sd * v
    }
    let u = 0
    while (u === 0) u = next()
    const r = Math.sqrt(-2 * Math.log(u))
    const a = 2 * Math.PI * next()
    spare = r * Math.sin(a)
    return mean + sd * r * Math.cos(a)
  }
  rng.fork = (name) => build(derive(base, String(name)))
  return rng
}
function makeRng(seed                 )      {
  return build(hashSeed(seed))
}
const clamp = (v        , a        , b        )         => (v < a ? a : v > b ? b : v)
const lerp = (a        , b        , t        )         => a + (b - a) * t
const smooth = (t        )         => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))
if (typeof hashSeed !== 'undefined') __exp["hashSeed"] = hashSeed;
if (typeof makeRng !== 'undefined') __exp["makeRng"] = makeRng;
if (typeof clamp !== 'undefined') __exp["clamp"] = clamp;
if (typeof lerp !== 'undefined') __exp["lerp"] = lerp;
if (typeof smooth !== 'undefined') __exp["smooth"] = smooth;
return __exp;
})();
// === noise.ts ===
__modules["noise"] = (function(){
const __exp = {};
function noise1(rng     , length        , wavelength        )                        {
  const n = Math.max(6, Math.ceil(length / wavelength) + 6)
  const k = new Float64Array(n)
  for (let i = 0; i < n; i++) k[i] = rng() * 2 - 1
  const off = rng() * wavelength
  const maxI = n - 3
  return (s) => {
    const u = (s + off) / wavelength
    const fl = Math.floor(u)
    const i = Math.max(1, Math.min(maxI, fl + 1))
    const t = fl + 1 > maxI ? 1 : u - fl
    const p0 = k[i - 1], p1 = k[i], p2 = k[i + 1], p3 = k[i + 2]
    return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t)
  }
}
function wander(rng     , ...periods          )                        {
  const ph = periods.map(() => rng() * Math.PI * 2)
  return (x) => {
    let v = 0
    for (let i = 0; i < periods.length; i++) v += Math.sin((x / periods[i]) * Math.PI * 2 + ph[i]) / (i + 1)
    return v * 0.62
  }
}
if (typeof noise1 !== 'undefined') __exp["noise1"] = noise1;
if (typeof wander !== 'undefined') __exp["wander"] = wander;
return __exp;
})();
// === paint.ts ===
__modules["paint"] = (function(){
const __exp = {};
const PAINT_KEYS                      = [
  'ink', 'ink-soft', 'ink-you', 'pencil', 'pencil-mark', 'red', 'green', 'marker', 'hi', 'focus',
  'paper', 'paper-shade', 'slip', 'card', 'graph', 'kraft', 'check', 'photo', 'desk', 'desk-deep',
  'rule-blue', 'rule-red', 'pad', 'pad-rule', 'check-rule',
  'ink-muted', 'pencil-text', 'orange-text', 'hi-deep', 'tape', 'tape-edge',
  'tomato', 'tangerine', 'lemon', 'grass', 'teal', 'sky', 'grape', 'bubblegum',
  'sticky-yellow', 'sticky-green', 'sticky-orange', 'sticky-pink', 'sticky-blue',
  'current',
]
const KNOWN = new Set        (PAINT_KEYS)
const BLEND = 'var(--ll-blend)'
function paint(key          )         {
  if (key === 'current') return 'currentColor'
  if (!KNOWN.has(key)) throw new Error(`ink: unknown paint key "${key}"`)
  return `var(--ll-${key})`
}
function fmtUnits(k        , q   )         {
  if (k === 0) return '0'
  const neg = k < 0
  const a = neg ? -k : k
  const whole = Math.floor(a / q)
  const frac = a - whole * q
  let s = whole === 0 ? '' : String(whole)
  if (frac !== 0) {
    const digits = q === 10 ? 1 : 2
    const f = String(frac * (10 ** digits / q)).padStart(digits, '0').replace(/0+$/, '')
    s += '.' + f
  }
  return neg ? '-' + s : s
}
function n(v        , q    = 20)         {
  return Number.isFinite(v) ? fmtUnits(Math.round(v * q), q) : '0'
}
function esc(s        )         {
  return s.replace(/[&<>"']/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : '&#39;'))
}
if (typeof PAINT_KEYS !== 'undefined') __exp["PAINT_KEYS"] = PAINT_KEYS;
if (typeof BLEND !== 'undefined') __exp["BLEND"] = BLEND;
if (typeof paint !== 'undefined') __exp["paint"] = paint;
if (typeof fmtUnits !== 'undefined') __exp["fmtUnits"] = fmtUnits;
if (typeof n !== 'undefined') __exp["n"] = n;
if (typeof esc !== 'undefined') __exp["esc"] = esc;
return __exp;
})();
// === geom.ts ===
__modules["geom"] = (function(){
const __exp = {};
const { fmtUnits } = __modules["paint"];const { clamp } = __modules["rng"];const { noise1 } = __modules["noise"];const TAU = Math.PI * 2
const TIERS                        = {
  hi: { q: 20, tol: 0.085, stepK: 1 },
  lo: { q: 10, tol: 0.16, stepK: 1.5 },
}
const mixPt = (a    , b    , t        )     => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
function seg(x1        , y1        , x2        , y2        , bow = 0, cnt = 8)       {
  const dx = x2 - x1, dy = y2 - y1
  const len = Math.hypot(dx, dy) || 1
  const nx = -dy / len, ny = dx / len
  const out       = []
  for (let i = 0; i <= cnt; i++) {
    const t = i / cnt
    const b = bow * Math.sin(Math.PI * t)
    out.push([x1 + dx * t + nx * b, y1 + dy * t + ny * b])
  }
  return out
}
function densify(pts      , step = 1.5)       {
  const out       = [[pts[0][0], pts[0][1]]]
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i]
    const c = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step))
    for (let k = 1; k <= c; k++) out.push(mixPt(a, b, k / c))
  }
  return out
}
function spline(pts      , step = 1.5)       {
  if (pts.length < 3) return densify(pts, step)
  const out       = []
  const first = pts[0], second = pts[1], last = pts[pts.length - 1], prev = pts[pts.length - 2]
  const P       = [[first[0] - (second[0] - first[0]), first[1] - (second[1] - first[1])], ...pts, [last[0] + (last[0] - prev[0]), last[1] + (last[1] - prev[1])]]
  for (let i = 1; i < P.length - 2; i++) {
    const p0 = P[i - 1], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2]
    const d01 = Math.max(1e-3, Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) ** 0.5)
    const d12 = Math.max(1e-3, Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) ** 0.5)
    const d23 = Math.max(1e-3, Math.hypot(p3[0] - p2[0], p3[1] - p2[1]) ** 0.5)
    const cnt = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step))
    const t1 = d01, t2 = d01 + d12, t3 = d01 + d12 + d23
    for (let k = 0; k < cnt; k++) {
      const u = t1 + (t2 - t1) * (k / cnt)
      const A1 = mixPt(p0, p1, u / t1)
      const A2 = mixPt(p1, p2, (u - t1) / (t2 - t1))
      const A3 = mixPt(p2, p3, (u - t2) / (t3 - t2))
      const B1 = mixPt(A1, A2, u / t2)
      const B2 = mixPt(A2, A3, (u - t1) / (t3 - t1))
      out.push(mixPt(B1, B2, (u - t1) / (t2 - t1)))
    }
  }
  out.push([last[0], last[1]])
  return out
}
function fillet(pts      , r        )       {
  if (pts.length < 3 || r <= 0) return pts
  const out       = [pts[0]]
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1]
    const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const l2 = Math.hypot(c[0] - b[0], c[1] - b[1]) || 1
    const rr = Math.min(r, l1 * 0.45, l2 * 0.45)
    const p1     = [b[0] + ((a[0] - b[0]) / l1) * rr, b[1] + ((a[1] - b[1]) / l1) * rr]
    const p2     = [b[0] + ((c[0] - b[0]) / l2) * rr, b[1] + ((c[1] - b[1]) / l2) * rr]
    for (let k = 0; k <= 5; k++) {
      const t = k / 5, u = 1 - t
      out.push([u * u * p1[0] + 2 * u * t * b[0] + t * t * p2[0], u * u * p1[1] + 2 * u * t * b[1] + t * t * p2[1]])
    }
  }
  out.push(pts[pts.length - 1])
  return out
}
function rounded(verts      , rad        , rng     , per = 5)       {
  const out       = [[verts[0][0], verts[0][1]]]
  for (let i = 1; i < verts.length - 1; i++) {
    const P = verts[i - 1], V = verts[i], N = verts[i + 1]
    const l1 = Math.hypot(P[0] - V[0], P[1] - V[1]) || 1
    const l2 = Math.hypot(N[0] - V[0], N[1] - V[1]) || 1
    const r = Math.min(rad * (0.75 + rng() * 0.5), l1 * 0.48, l2 * 0.48)
    if (r < 0.6) {
      out.push([V[0], V[1]])
      continue
    }
    const a     = [V[0] + ((P[0] - V[0]) / l1) * r, V[1] + ((P[1] - V[1]) / l1) * r]
    const b     = [V[0] + ((N[0] - V[0]) / l2) * r, V[1] + ((N[1] - V[1]) / l2) * r]
    const k = 0.9 + rng() * 0.1
    const c     = [V[0] * k + ((a[0] + b[0]) / 2) * (1 - k), V[1] * k + ((a[1] + b[1]) / 2) * (1 - k)]
    for (let j = 0; j <= per; j++) {
      const t = j / per, u = 1 - t
      out.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]])
    }
  }
  const e = verts[verts.length - 1]
  out.push([e[0], e[1]])
  return out
}
function pathLength(pts      )         {
  let L = 0
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
  return L
}
function resample(P      , step        )            {
  const cum = [0]
  for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]))
  const L = cum[cum.length - 1]
  const cnt = Math.max(2, Math.round(L / step) + 1)
  const X = new Float64Array(cnt), Y = new Float64Array(cnt), S = new Float64Array(cnt)
  let j = 0
  for (let i = 0; i < cnt; i++) {
    const s = (L * i) / (cnt - 1)
    while (j < P.length - 2 && cum[j + 1] < s) j++
    const seglen = cum[j + 1] - cum[j] || 1
    const t = clamp((s - cum[j]) / seglen, 0, 1)
    const a = P[j], b = P[Math.min(j + 1, P.length - 1)]
    X[i] = a[0] + (b[0] - a[0]) * t
    Y[i] = a[1] + (b[1] - a[1]) * t
    S[i] = s
  }
  return { X, Y, S, L }
}
function simplifyClosed(pts      , tol        )       {
  const m = pts.length
  if (m < 12 || tol <= 0) return pts
  let far = 0, fd = -1
  for (let i = 1; i < m; i++) {
    const d = (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2
    if (d > fd) { fd = d; far = i }
  }
  const keep = new Uint8Array(m)
  keep[0] = keep[far] = 1
  const rec = (a        , b        )       => {
    const len = (b - a + m) % m
    if (len < 2) return
    const ax = pts[a][0], ay = pts[a][1], bx = pts[b][0], by = pts[b][1]
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1e-9
    let md = -1, mi = -1
    for (let k = 1; k < len; k++) {
      const i = (a + k) % m
      const t = Math.max(0, Math.min(1, ((pts[i][0] - ax) * dx + (pts[i][1] - ay) * dy) / l2))
      const d = Math.hypot(pts[i][0] - (ax + t * dx), pts[i][1] - (ay + t * dy))
      if (d > md) { md = d; mi = i }
    }
    if (md > tol) { keep[mi] = 1; rec(a, mi); rec(mi, b) }
  }
  rec(0, far)
  rec(far, 0)
  const out       = []
  for (let i = 0; i < m; i++) if (keep[i]) out.push(pts[i])
  return out
}
class PathWriter {
  d = ''
          cmd = ''
          px = 0
          py = 0
          sx = 0
          sy = 0
          lastNum = ''
                   q
  constructor(q   ) {
    this.q = q
  }
          u(v        )         {
    return Number.isFinite(v) ? Math.round(v * this.q) : 0
  }
          num(k        )       {
    const s = fmtUnits(k, this.q)
    if (this.lastNum) {
      const c = s.charCodeAt(0)
      if (!(c === 45 || (c === 46 && this.lastNum.includes('.')))) this.d += ' '
    }
    this.d += s
    this.lastNum = s
  }
          letter(c        )       {
    if (this.cmd !== c) {
      this.d += c
      this.cmd = c
      this.lastNum = ''
    }
  }
  M(x        , y        )       {
    const X = this.u(x), Y = this.u(y)
    this.d += 'M'
    this.cmd = 'M'
    this.lastNum = ''
    this.num(X)
    this.num(Y)
    this.px = this.sx = X
    this.py = this.sy = Y
    return this
  }
  L(x        , y        )       {
    const X = this.u(x), Y = this.u(y)
    this.letter('l')
    this.num(X - this.px)
    this.num(Y - this.py)
    this.px = X
    this.py = Y
    return this
  }
  Q(cx        , cy        , x        , y        )       {
    const CX = this.u(cx), CY = this.u(cy), X = this.u(x), Y = this.u(y)
    this.letter('q')
    this.num(CX - this.px)
    this.num(CY - this.py)
    this.num(X - this.px)
    this.num(Y - this.py)
    this.px = X
    this.py = Y
    return this
  }
  Z()       {
    this.d += 'z'
    this.cmd = 'z'
    this.lastNum = ''
    this.px = this.sx
    this.py = this.sy
    return this
  }
}
function smoothClosed(pts      , cfg         )         {
  const p = simplifyClosed(pts, cfg.tol)
  const m = p.length
  if (m < 3) return ''
  const w = new PathWriter(cfg.q)
  w.M((p[m - 1][0] + p[0][0]) / 2, (p[m - 1][1] + p[0][1]) / 2)
  for (let i = 0; i < m; i++) {
    const a = p[i], b = p[(i + 1) % m]
    w.Q(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
  }
  return w.Z().d
}
function simplePath(pts      , cfg         )         {
  const p = simplifyClosed(pts, cfg.tol)
  if (p.length < 3) return ''
  const w = new PathWriter(cfg.q)
  w.M(p[0][0], p[0][1])
  for (let i = 1; i < p.length; i++) w.L(p[i][0], p[i][1])
  return w.Z().d
}
function polyPath(pts      , q    = 20)         {
  if (pts.length < 3) return ''
  const w = new PathWriter(q)
  w.M(pts[0][0], pts[0][1])
  for (let i = 1; i < pts.length; i++) w.L(pts[i][0], pts[i][1])
  return w.Z().d
}
function area(pts      )         {
  let a = 0
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length]
    a += p[0] * q[1] - q[0] * p[1]
  }
  return a / 2
}
function bboxOf(pts               )       {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const p of pts) {
    if (p[0] < x0) x0 = p[0]
    if (p[0] > x1) x1 = p[0]
    if (p[1] < y0) y0 = p[1]
    if (p[1] > y1) y1 = p[1]
  }
  return [x0, y0, x1, y1]
}
function centroid(poly      )     {
  let a = 0, cx = 0, cy = 0
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i]
    const [x1, y1] = poly[(i + 1) % poly.length]
    const c = x0 * y1 - x1 * y0
    a += c
    cx += (x0 + x1) * c
    cy += (y0 + y1) * c
  }
  if (Math.abs(a) < 1e-6) {
    const b = bboxOf(poly)
    return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]
  }
  return [cx / (3 * a), cy / (3 * a)]
}
function inside(pts      , x        , y        )          {
  let c = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j]
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) c = !c
  }
  return c
}
function xform(pts      , o                                                                                   = {})       {
  const { dx = 0, dy = 0, rot = 0, sx = 1, sy = sx } = o
  const [cx, cy] = o.about ?? centroid(pts)
  const c = Math.cos(rot), s = Math.sin(rot)
  return pts.map(([x, y]) => {
    const px = (x - cx) * sx, py = (y - cy) * sy
    return [cx + px * c - py * s + dx, cy + px * s + py * c + dy]
  })
}
function roundRectPoly(x        , y        , w        , h        , r = 0, per = 5)       {
  r = Math.min(r, w / 2, h / 2)
  if (r < 0.3) return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
  const pts       = []
  const arc = (cx        , cy        , a0        )       => {
    for (let i = 0; i <= per; i++) {
      const a = a0 + (i / per) * (Math.PI / 2)
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r])
    }
  }
  arc(x + w - r, y + r, -Math.PI / 2)
  arc(x + w - r, y + h - r, 0)
  arc(x + r, y + h - r, Math.PI / 2)
  arc(x + r, y + r, Math.PI)
  return pts
}
function rectPoly(x        , y        , w        , h        , r = 0, per = 5)       {
  return roundRectPoly(x, y, w, h, r, per)
}
function pillPoly(x        , y        , w        , h        , per = 7)       {
  return roundRectPoly(x, y, w, h, h / 2, per)
}
function ellipsePoly(cx        , cy        , rx        , ry        , cnt = 28, rot = 0)       {
  const pts       = []
  const c = Math.cos(rot), s = Math.sin(rot)
  for (let i = 0; i < cnt; i++) {
    const a = (i / cnt) * TAU
    const x = Math.cos(a) * rx, y = Math.sin(a) * ry
    pts.push([cx + x * c - y * s, cy + x * s + y * c])
  }
  return pts
}
function densifyClosed(pts      , step = 4)       {
  const out       = []
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length]
    const c = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step))
    for (let k = 0; k < c; k++) out.push([a[0] + ((b[0] - a[0]) * k) / c, a[1] + ((b[1] - a[1]) * k) / c])
  }
  return out
}
function wobblePoly(pts      , rng     , amp        , wl = 24)       {
  const m = pts.length
  const cum = [0]
  for (let i = 1; i <= m; i++) cum.push(cum[i - 1] + Math.hypot(pts[i % m][0] - pts[i - 1][0], pts[i % m][1] - pts[i - 1][1]))
  const f = noise1(rng, cum[m], wl), g = noise1(rng, cum[m], wl * 0.3)
  const sg = area(pts) >= 0 ? 1 : -1
  return pts.map((p, i) => {
    const a = pts[(i + m - 1) % m], b = pts[(i + 1) % m]
    const tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty) || 1
    const off = amp * (f(cum[i]) + 0.3 * g(cum[i]))
    return [p[0] + (ty / l) * off * sg, p[1] - (tx / l) * off * sg]
  })
}
function offsetPoly(pts      , d        , dx = 0, dy = 0)       {
  const m = pts.length
  const sg = area(pts) > 0 ? 1 : -1
  const nrm = (a    , b    )     => {
    const tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty) || 1
    return [(ty / l) * sg, (-tx / l) * sg]
  }
  return pts.map((p, i) => {
    const a = pts[(i + m - 1) % m], b = pts[(i + 1) % m]
    const n1 = nrm(a, p), n2 = nrm(p, b)
    let nx = n1[0] + n2[0], ny = n1[1] + n2[1]
    const l = Math.hypot(nx, ny) || 1
    nx /= l
    ny /= l
    const c = Math.max(0.5, nx * n1[0] + ny * n1[1])
    return [p[0] + (nx * d) / c + dx, p[1] + (ny * d) / c + dy]
  })
}
function scanSpans(poly      , angle        , gap        , rng     , o                                                      = {})         {
  const { jitter = 0.12, inset = 0, even = true } = o
  const bb = bboxOf(poly)
  const cx = (bb[0] + bb[2]) / 2, cy = (bb[1] + bb[3]) / 2
  const ux = Math.cos(angle), uy = Math.sin(angle)
  const vx = -uy, vy = ux
  let pmin = Infinity, pmax = -Infinity
  for (const [x, y] of poly) {
    const p = (x - cx) * vx + (y - cy) * vy
    if (p < pmin) pmin = p
    if (p > pmax) pmax = p
  }
  const offs           = []
  if (even) {
    let lo = pmin + inset, hi = pmax - inset
    if (hi <= lo) lo = hi = (pmin + pmax) / 2
    const rows = hi > lo ? Math.max(1, Math.round((hi - lo) / gap) + 1) : 1
    const step = rows > 1 ? (hi - lo) / (rows - 1) : 0
    for (let r = 0; r < rows; r++) offs.push(rows > 1 ? lo + r * step + (r > 0 && r < rows - 1 ? (rng() - 0.5) * step * jitter * 2 : 0) : (pmin + pmax) / 2)
  } else {
    let p = pmin + gap * rng.range(0.2, 0.9)
    while (p < pmax) {
      offs.push(p)
      p += gap * (1 + (rng() - 0.5) * 2 * jitter)
    }
  }
  const spans         = []
  offs.forEach((off, row) => {
    const ox = cx + vx * off, oy = cy + vy * off
    const ts           = []
    for (let i = 0; i < poly.length; i++) {
      const [x0, y0] = poly[i]
      const [x1, y1] = poly[(i + 1) % poly.length]
      const d0 = (x0 - ox) * vx + (y0 - oy) * vy
      const d1 = (x1 - ox) * vx + (y1 - oy) * vy
      if ((d0 <= 0 && d1 > 0) || (d1 <= 0 && d0 > 0)) {
        const t = d0 / (d0 - d1)
        ts.push((x0 + (x1 - x0) * t - ox) * ux + (y0 + (y1 - y0) * t - oy) * uy)
      }
    }
    ts.sort((p, q) => p - q)
    for (let k = 0; k + 1 < ts.length; k += 2) {
      if (ts[k + 1] - ts[k] < 0.8) continue
      spans.push({ row, a: [ox + ux * ts[k], oy + uy * ts[k]], b: [ox + ux * ts[k + 1], oy + uy * ts[k + 1]], len: ts[k + 1] - ts[k] })
    }
  })
  return spans
}
if (typeof TAU !== 'undefined') __exp["TAU"] = TAU;
if (typeof TIERS !== 'undefined') __exp["TIERS"] = TIERS;
if (typeof seg !== 'undefined') __exp["seg"] = seg;
if (typeof densify !== 'undefined') __exp["densify"] = densify;
if (typeof spline !== 'undefined') __exp["spline"] = spline;
if (typeof fillet !== 'undefined') __exp["fillet"] = fillet;
if (typeof rounded !== 'undefined') __exp["rounded"] = rounded;
if (typeof pathLength !== 'undefined') __exp["pathLength"] = pathLength;
if (typeof resample !== 'undefined') __exp["resample"] = resample;
if (typeof simplifyClosed !== 'undefined') __exp["simplifyClosed"] = simplifyClosed;
if (typeof PathWriter !== 'undefined') __exp["PathWriter"] = PathWriter;
if (typeof smoothClosed !== 'undefined') __exp["smoothClosed"] = smoothClosed;
if (typeof simplePath !== 'undefined') __exp["simplePath"] = simplePath;
if (typeof polyPath !== 'undefined') __exp["polyPath"] = polyPath;
if (typeof area !== 'undefined') __exp["area"] = area;
if (typeof bboxOf !== 'undefined') __exp["bboxOf"] = bboxOf;
if (typeof centroid !== 'undefined') __exp["centroid"] = centroid;
if (typeof inside !== 'undefined') __exp["inside"] = inside;
if (typeof xform !== 'undefined') __exp["xform"] = xform;
if (typeof roundRectPoly !== 'undefined') __exp["roundRectPoly"] = roundRectPoly;
if (typeof rectPoly !== 'undefined') __exp["rectPoly"] = rectPoly;
if (typeof pillPoly !== 'undefined') __exp["pillPoly"] = pillPoly;
if (typeof ellipsePoly !== 'undefined') __exp["ellipsePoly"] = ellipsePoly;
if (typeof densifyClosed !== 'undefined') __exp["densifyClosed"] = densifyClosed;
if (typeof wobblePoly !== 'undefined') __exp["wobblePoly"] = wobblePoly;
if (typeof offsetPoly !== 'undefined') __exp["offsetPoly"] = offsetPoly;
if (typeof scanSpans !== 'undefined') __exp["scanSpans"] = scanSpans;
return __exp;
})();
// === textures.generated.ts ===
__modules["textures.generated"] = (function(){
const __exp = {};
const GRAIN_TILES                                   = {
  felt: { w: 64, h: 64, href: "" }, marker: { w: 64, h: 64, href: "" },
  graphite: { w: 64, h: 64, href: "" }, waxy: { w: 64, h: 64, href: "" }, stamp: { w: 64, h: 64, href: "" }
};
if (typeof GRAIN_TILES !== 'undefined') __exp["GRAIN_TILES"] = GRAIN_TILES;
return __exp;
})();
// === textures-paper.generated.ts ===
__modules["textures-paper.generated"] = (function(){
const __exp = {};
const PAPER_RELIEF            = { w: 64, h: 64, href: "" };
const PAPER_SLIP            = { w: 64, h: 64, href: "" };
const PAPER_FIBRE            = { w: 64, h: 64, href: "" };
const PAPER_CLOUD            = { w: 64, h: 64, href: "" };
const PAPER_LINEN            = { w: 64, h: 64, href: "" };
const PAPER_KRAFT            = { w: 64, h: 64, href: "" };
const PAPER_TILES                                   = {
  relief: PAPER_RELIEF, slip: PAPER_SLIP, fibre: PAPER_FIBRE, cloud: PAPER_CLOUD, linen: PAPER_LINEN, kraft: PAPER_KRAFT
};
if (typeof PAPER_RELIEF !== 'undefined') __exp["PAPER_RELIEF"] = PAPER_RELIEF;
if (typeof PAPER_SLIP !== 'undefined') __exp["PAPER_SLIP"] = PAPER_SLIP;
if (typeof PAPER_FIBRE !== 'undefined') __exp["PAPER_FIBRE"] = PAPER_FIBRE;
if (typeof PAPER_CLOUD !== 'undefined') __exp["PAPER_CLOUD"] = PAPER_CLOUD;
if (typeof PAPER_LINEN !== 'undefined') __exp["PAPER_LINEN"] = PAPER_LINEN;
if (typeof PAPER_KRAFT !== 'undefined') __exp["PAPER_KRAFT"] = PAPER_KRAFT;
if (typeof PAPER_TILES !== 'undefined') __exp["PAPER_TILES"] = PAPER_TILES;
return __exp;
})();
// === textures.ts ===
__modules["textures"] = (function(){
const __exp = {};
const { GRAIN_TILES } = __modules["textures.generated"];const { PAPER_TILES, PAPER_RELIEF, PAPER_SLIP, PAPER_FIBRE, PAPER_CLOUD, PAPER_LINEN, PAPER_KRAFT } = __modules["textures-paper.generated"];const GRAIN_KINDS = ['felt', 'marker', 'graphite', 'waxy', 'stamp']
const GRAIN_VARIANTS = 6
function grainPhase(variant        )                                                    {
  const v = ((Math.trunc(variant) % GRAIN_VARIANTS) + GRAIN_VARIANTS) % GRAIN_VARIANTS
  const rots = [0, 90, 180, 270, 0, 180]
  return { x: (v * 0.618034) % 1, y: (v * 0.381966 + 0.17) % 1, rot: rots[v] }
}
const idPrefix = (p         ) => p ?? 'll'
const num = (v        ) => String(Math.round(v * 100) / 100)
function grainMaskId(kind               , variant         , prefix         )         {
  if (variant === undefined) return `${idPrefix(prefix)}-${kind}`
  return `${idPrefix(prefix)}-${kind}-${((Math.trunc(variant) % GRAIN_VARIANTS) + GRAIN_VARIANTS) % GRAIN_VARIANTS}`
}
const grainMaskUrl = (kind               , variant         , prefix         ) => `url(#${grainMaskId(kind, variant, prefix)})`
const grainVariantFor = (seed        )         => (Math.imul(seed | 0, 0x9e3779b1) >>> 7) % GRAIN_VARIANTS
const DEFAULT_REGION = { x: -2048, y: -2048, width: 8192, height: 8192 }
function svgMaskDefs(o                  = {})         {
  const kinds = o.kinds ?? GRAIN_KINDS
  const p = idPrefix(o.prefix)
  const region = o.region ?? DEFAULT_REGION
  const maskAttrs = region === 'bbox' ? 'x="-0.1" y="-0.1" width="1.2" height="1.2"' : `maskUnits="userSpaceOnUse" x="${region.x}" y="${region.y}" width="${region.width}" height="${region.height}"`
  const fill = region === 'bbox' ? { x: -4000, y: -4000, width: 9000, height: 9000 } : region
  let s = ''
  for (const kind of kinds) {
    const t = GRAIN_TILES[kind]
    s += `<image id="${p}-${kind}-img" width="${t.css}" height="${t.css}" href="${t.uri}"/>`
    for (let v = 0; v < GRAIN_VARIANTS; v++) {
      const ph = grainPhase(v)
      const tf = ` patternTransform="translate(${num(ph.x * t.css)} ${num(ph.y * t.css)})${ph.rot ? ` rotate(${ph.rot})` : ''}"`
      s += `<pattern id="${p}-${kind}-pat-${v}" width="${t.css}" height="${t.css}" patternUnits="userSpaceOnUse"${tf}><use href="#${p}-${kind}-img"/></pattern>`
    }
    const rect = (v        ) => `<rect x="${fill.x}" y="${fill.y}" width="${fill.width}" height="${fill.height}" fill="url(#${p}-${kind}-pat-${v})"/>`
    s += `<mask id="${p}-${kind}" ${maskAttrs}>${rect(0)}</mask>`
    for (let v = 0; v < GRAIN_VARIANTS; v++) s += `<mask id="${p}-${kind}-${v}" ${maskAttrs}>${rect(v)}</mask>`
  }
  return s
}
const PAPER_STOCKS = {
  paper: 'var(--ll-paper)',
  slip: 'var(--ll-slip)',
  card: 'var(--ll-card)',
  graph: 'var(--ll-graph)',
  check: 'var(--ll-check)',
  kraft: 'var(--ll-kraft)',
  yellow: 'var(--ll-sticky-yellow)',
  green: 'var(--ll-sticky-green)',
  orange: 'var(--ll-sticky-orange)',
  pink: 'var(--ll-sticky-pink)',
  blue: 'var(--ll-sticky-blue)',
}
function hash32(seed                 )         {
  let h = 0x811c9dc5
  const s = String(seed)
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  return h >>> 0
}
function offsetFor(seed                             , i        , w        , h        )         {
  if (seed === undefined) return '0 0'
  const a = hash32(`${seed}:${i}`)
  return `${-(a % Math.round(w))}px ${-((a >>> 11) % Math.round(h))}px`
}
const url = (uri        ) => `url(${uri})`
const tileSize = (t           ) => `${t.cssWidth}px ${t.cssHeight}px`
function paperBackground(stock             = 'paper', o                         = {})               {
  const cold = (o.tooth ?? (stock === 'paper' ? 'cold' : 'fine')) === 'cold'
  const on = { relief: cold && stock !== 'kraft', slip: !cold && stock !== 'kraft', fibre: true, cloud: true, kraft: stock === 'kraft', ...o.layers }
  const order                  = (['fibre', 'kraft', 'relief', 'slip', 'cloud']         ).filter((n) => on[n])
  const byName = { relief: PAPER_RELIEF, slip: PAPER_SLIP, fibre: PAPER_FIBRE, cloud: PAPER_CLOUD, kraft: PAPER_KRAFT }
  const tiles = order.map((n) => byName[n] )
  const color = (PAPER_STOCKS                          )[stock] ?? stock
  return {
    backgroundColor: color,
    backgroundImage: tiles.map((t) => url(t.uri)).join(', '),
    backgroundSize: tiles.map(tileSize).join(', '),
    backgroundPosition: tiles.map((t, i) => offsetFor(o.seed, i, t.cssWidth, t.cssHeight)).join(', '),
    backgroundRepeat: tiles.map(() => 'repeat').join(', '),
  }
}
function deskBackground(o                        = {})               {
  const v = o.vignette ?? 0.05
  const vig = `radial-gradient(ellipse 92% 82% at 50% 40%, rgb(var(--ll-shade) / 0) 52%, rgb(var(--ll-shade) / ${v}) 100%)`
  const linen = PAPER_LINEN
  return {
    backgroundColor: 'var(--ll-desk)',
    backgroundImage: [vig, url(linen.uri)].join(', '),
    backgroundSize: ['100% 100%', tileSize(linen)].join(', '),
    backgroundPosition: ['0 0', offsetFor(o.seed, 0, linen.cssWidth, linen.cssHeight)].join(', '),
    backgroundRepeat: ['no-repeat', 'repeat'].join(', '),
  }
}
function styleToCss(s              )         {
  return `background-color:${s.backgroundColor};background-image:${s.backgroundImage};background-size:${s.backgroundSize};background-position:${s.backgroundPosition};background-repeat:${s.backgroundRepeat}`
}
const paperCss = (stock             , o                         ) => styleToCss(paperBackground(stock, o))
const deskCss = (o                        ) => styleToCss(deskBackground(o))
function textureCssVars(names                           = ['relief', 'slip', 'fibre', 'cloud', 'mottle', 'linen', 'kraft'])         {
  return `:root{${names.map((n) => `--ll-tex-${n}:${url(PAPER_TILES[n].uri)}`).join(';')}}`
}
const PATTERN_OFFSETS = [
  [0, 0],
  [67, 113],
  [131, 29],
  [23, 171],
]
function svgPatternDefs(o                     = {})         {
  const names = o.tiles ?? (['relief', 'slip', 'fibre', 'cloud', 'mottle', 'linen', 'kraft']         )
  const p = idPrefix(o.prefix)
  let s = ''
  for (const name of names) {
    const t = PAPER_TILES[name]
    s += `<image id="${p}-tex-${name}-img" width="${t.cssWidth}" height="${t.cssHeight}" href="${t.uri}"/>`
    PATTERN_OFFSETS.forEach(([x, y], i) => {
      const id = i === 0 ? `${p}-tex-${name}` : `${p}-tex-${name}-${i}`
      const tf = i === 0 ? '' : ` patternTransform="translate(${x} ${y})"`
      s += `<pattern id="${id}" width="${t.cssWidth}" height="${t.cssHeight}" patternUnits="userSpaceOnUse"${tf}><use href="#${p}-tex-${name}-img"/></pattern>`
    })
  }
  return s
}
function inkDefsSvg(o                                        = {})         {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>${svgMaskDefs(o)}${o.paper ? svgPatternDefs({ prefix: o.prefix }) : ''}</defs></svg>`
}
function textureBytes() {
  const of = (uri        , png        )               => ({ png, base64: uri.length })
  const masks = Object.fromEntries(GRAIN_KINDS.map((k) => [k, of(GRAIN_TILES[k].uri, GRAIN_TILES[k].bytes)]))
  const paper = Object.fromEntries((Object.keys(PAPER_TILES)                   ).map((k) => [k, of(PAPER_TILES[k].uri, PAPER_TILES[k].bytes)]))
  const sum = (r                              ) => Object.values(r).reduce((a, b) => ({ png: a.png + b.png, base64: a.base64 + b.base64 }), { png: 0, base64: 0 })
  return { masks, paper, totals: { masks: sum(masks), paper: sum(paper) } }
}
if (typeof GRAIN_TILES !== 'undefined') __exp["GRAIN_TILES"] = GRAIN_TILES;
if (typeof PAPER_TILES !== 'undefined') __exp["PAPER_TILES"] = PAPER_TILES;
if (typeof GRAIN_KINDS !== 'undefined') __exp["GRAIN_KINDS"] = GRAIN_KINDS;
if (typeof GRAIN_VARIANTS !== 'undefined') __exp["GRAIN_VARIANTS"] = GRAIN_VARIANTS;
if (typeof grainPhase !== 'undefined') __exp["grainPhase"] = grainPhase;
if (typeof grainMaskId !== 'undefined') __exp["grainMaskId"] = grainMaskId;
if (typeof grainMaskUrl !== 'undefined') __exp["grainMaskUrl"] = grainMaskUrl;
if (typeof grainVariantFor !== 'undefined') __exp["grainVariantFor"] = grainVariantFor;
if (typeof svgMaskDefs !== 'undefined') __exp["svgMaskDefs"] = svgMaskDefs;
if (typeof PAPER_STOCKS !== 'undefined') __exp["PAPER_STOCKS"] = PAPER_STOCKS;
if (typeof paperBackground !== 'undefined') __exp["paperBackground"] = paperBackground;
if (typeof deskBackground !== 'undefined') __exp["deskBackground"] = deskBackground;
if (typeof styleToCss !== 'undefined') __exp["styleToCss"] = styleToCss;
if (typeof paperCss !== 'undefined') __exp["paperCss"] = paperCss;
if (typeof deskCss !== 'undefined') __exp["deskCss"] = deskCss;
if (typeof textureCssVars !== 'undefined') __exp["textureCssVars"] = textureCssVars;
if (typeof PATTERN_OFFSETS !== 'undefined') __exp["PATTERN_OFFSETS"] = PATTERN_OFFSETS;
if (typeof svgPatternDefs !== 'undefined') __exp["svgPatternDefs"] = svgPatternDefs;
if (typeof inkDefsSvg !== 'undefined') __exp["inkDefsSvg"] = inkDefsSvg;
if (typeof textureBytes !== 'undefined') __exp["textureBytes"] = textureBytes;
return __exp;
})();
// === pens.ts ===
__modules["pens"] = (function(){
const __exp = {};
const BASE          = {
  kind: 'felt', color: 'ink', grain: 'felt', cls: 'std',
  W: 1.7, alpha: 0.92,
  wob: { amp: 0.8, wl: 80, tr: 0.16 }, step: 1.8,
  halo: 0, bleed: 1, core: 0.3, pool: 1, feather: 0, skip: 0, swell: 0.4, dir: 0,
  dryAmt: 0, dryWl: 7, gaps: 0, dens: 0.5, taper: 1,
  smear: 0, waxy: false,
  nib: 0, edge: 0.2, wet: 0.2, cutK: 0.22,
}
const felt = (color          , o                   = {})          => ({
  ...BASE, kind: 'felt', grain: 'felt', color,
  halo: 0.14, bleed: 1.05, core: 0.36, pool: 1, feather: 0.5, skip: 0.3, swell: 0.4, dir: 0.06, dens: 0.5, ...o,
})
const pencil = (color          , o                   = {})          => ({
  ...BASE, kind: 'pencil', grain: o.waxy ? 'waxy' : 'graphite', color,
  W: 1.5, alpha: 0.95, wob: { amp: 0.6, wl: 110, tr: 0.12 }, step: 1.3, smear: 0.22, dens: 0.5, ...o,
})
const marker = (color          , o                   = {})          => ({
  ...BASE, kind: 'marker', grain: 'marker', color,
  W: 9, alpha: 0.62, nib: -0.75, edge: 0.3, wet: 0.22, bleed: 1, wob: { amp: 0.9, wl: 90, tr: 0.1 }, step: 2.2, cutK: 0.22, ...o,
})
const FELTS                                                                      = {
  ink: felt('ink'),
  blue: felt('ink-you', { W: 1.85, alpha: 0.9, wob: { amp: 0.9, wl: 70, tr: 0.18 }, halo: 0.16, bleed: 1.2, core: 0.32, pool: 1.1, feather: 0.6, skip: 0.25 }),
  redfelt: felt('red', { W: 1.75, alpha: 0.9, halo: 0.14, bleed: 1, core: 0.32 }),
  greenfelt: felt('green', { W: 1.75, alpha: 0.9, halo: 0.14, bleed: 1, core: 0.32 }),
  focus: felt('focus', { W: 2.2, alpha: 0.95, wob: { amp: 0.9, wl: 70, tr: 0.16 }, halo: 0.16, bleed: 1.2, core: 0.3, skip: 0.15 }),
}
const PENCILS                                                                        = {
  pencil: pencil('pencil'),
  red: pencil('red', { alpha: 0.9, smear: 0.26, waxy: true }),
  green: pencil('green', { alpha: 0.9, smear: 0.26, waxy: true }),
  orange: pencil('tangerine', { alpha: 0.9, smear: 0.28, waxy: true }),
  bluepencil: pencil('ink-you', { W: 1.4, alpha: 0.88, smear: 0.26, waxy: true }),
}
function withClass(p         , cls                  )          {
  if (p.kind === 'felt') {
    return cls === 'fine'
      ? { ...p, cls, W: p.W * 0.68, alpha: Math.min(0.96, p.alpha + 0.02), wob: { amp: p.wob.amp * 0.7, wl: p.wob.wl * 1.2, tr: p.wob.tr * 0.6 }, step: 1.6, halo: p.halo * 0.55, bleed: p.bleed * 0.6, core: p.core * 0.8, pool: p.pool * 0.7, feather: p.feather * 0.4, skip: p.skip * 0.4, swell: 0.18, dir: 0, dens: 0.3 }
      : { ...p, cls, W: p.W * 2, alpha: p.alpha - 0.02, wob: { amp: p.wob.amp * 1.1, wl: p.wob.wl * 1.1, tr: p.wob.tr * 0.75 }, step: 2.2, halo: p.halo * 0.85, bleed: p.bleed * 1.2, core: p.core * 1.1, pool: p.pool * 1.15, feather: p.feather * 1.1, skip: 0.15, swell: 0.8, dir: 0.38, dryAmt: 0.55, dryWl: 7, gaps: 0.5, dens: 0.8, taper: 1.6 }
  }
  return cls === 'fine'
    ? { ...p, cls, W: p.W * 0.68, alpha: p.alpha * 0.92, smear: p.smear * 0.8, wob: { ...p.wob, amp: p.wob.amp * 0.8 }, step: 1.1 }
    : { ...p, cls, W: p.W * 1.9, alpha: p.alpha * 0.88, smear: p.smear * 1.4, dir: 0.14, dryAmt: 0.25, step: 1.6 }
}
const ACCENTS                    = ['tomato', 'tangerine', 'lemon', 'grass', 'teal', 'sky', 'grape', 'bubblegum']
function build()                           {
  const out = {}
  const base                               = { ...FELTS, ...PENCILS }
  for (const k of Object.keys(base)                 ) {
    out[k] = base[k]
    out[`${k}.fine`] = withClass(base[k], 'fine')
    out[`${k}.brush`] = withClass(base[k], 'brush')
  }
  out.terracotta = marker('marker')
  out.hi = marker('hi', { kind: 'hl', W: 14, alpha: 0.52, nib: 1.45, edge: 0.14, wet: 0.2, bleed: 0.6, wob: { amp: 0.5, wl: 160, tr: 0.05 }, step: 2.4, cutK: 0.28 })
  for (const c of ACCENTS) {
    out[`m_${c}`] = marker(c)
    out[`f_${c}`] = felt(c)
  }
  return out
}
const PENS                                     = build()
function pen(p                   , over                   )          {
  const base = typeof p === 'string' ? PENS[p] : p
  if (!base) throw new Error(`ink: unknown pen "${String(p)}"`)
  return over ? { ...base, ...over, wob: { ...base.wob, ...over.wob } } : base
}
if (typeof PENS !== 'undefined') __exp["PENS"] = PENS;
if (typeof pen !== 'undefined') __exp["pen"] = pen;
return __exp;
})();
// === pen.ts ===
__modules["pen"] = (function(){
const __exp = {};
const { clamp, smooth } = __modules["rng"];const { noise1 } = __modules["noise"];const { PathWriter, TAU, TIERS, densify, fillet, resample, smoothClosed, spline } = __modules["geom"];const { pen: resolvePen } = __modules["pens"];const wrap = (a        )         => (a > Math.PI ? a - TAU : a < -Math.PI ? a + TAU : a)
class Sink {
  bb       = [Infinity, Infinity, -Infinity, -Infinity]
           cfg
  constructor(cfg         ) {
    this.cfg = cfg
  }
  grow(x        , y        )       {
    const b = this.bb
    if (x < b[0]) b[0] = x
    if (x > b[2]) b[2] = x
    if (y < b[1]) b[1] = y
    if (y > b[3]) b[3] = y
  }
  poly(pts      )         {
    for (const p of pts) this.grow(p[0], p[1])
    return smoothClosed(pts, this.cfg)
  }
}
function blobPts(cx        , cy        , r        , jag        , rnd              , nv = 10, sx = 1, sy = 1, rot = 0)       {
  const pts       = []
  const a0 = rnd() * TAU
  for (let i = 0; i < nv; i++) {
    const a = a0 + (i / nv) * TAU
    const rr = r * (1 + jag * (rnd() * 2 - 1))
    const x = Math.cos(a) * rr * sx, y = Math.sin(a) * rr * sy
    pts.push([cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)])
  }
  return pts
}
function ribbon(g     , lo              , ro              , a        , b        , capS = true, capE = true)       {
  const { X, Y, NX, NY, TX, TY, capN } = g
  const pts       = []
  for (let i = a; i <= b; i++) pts.push([X[i] + NX[i] * lo[i], Y[i] + NY[i] * lo[i]])
  if (capE) {
    const r = (lo[b] + ro[b]) / 2
    for (let k = 1; k <= capN; k++) {
      const ph = (k / (capN + 1)) * Math.PI
      const c = Math.cos(ph), s = Math.sin(ph)
      const w = c >= 0 ? lo[b] : ro[b]
      pts.push([X[b] + NX[b] * w * c + TX[b] * r * s, Y[b] + NY[b] * w * c + TY[b] * r * s])
    }
  }
  for (let i = b; i >= a; i--) pts.push([X[i] - NX[i] * ro[i], Y[i] - NY[i] * ro[i]])
  if (capS) {
    const r = (lo[a] + ro[a]) / 2
    for (let k = 1; k <= capN; k++) {
      const ph = (k / (capN + 1)) * Math.PI
      const c = Math.cos(ph), s = Math.sin(ph)
      const w = c >= 0 ? ro[a] : lo[a]
      pts.push([X[a] - NX[a] * w * c - TX[a] * r * s, Y[a] - NY[a] * w * c - TY[a] * r * s])
    }
  }
  return pts
}
function clampInner(g     , lo              , ro              )       {
  const { N, seg, turn } = g
  for (let i = 0; i < N; i++) {
    const k = Math.abs(turn[i]) / (4 * seg)
    if (k < 1e-3) continue
    const lim = 0.85 / k
    if (turn[i] > 0) ro[i] = Math.min(ro[i], lim)
    else lo[i] = Math.min(lo[i], lim)
  }
}
function prepare(pts      , P         , rng     , o            , cfg         )      {
  let raw = 0
  for (let i = 1; i < pts.length; i++) raw += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
  const step0 = Math.max(P.step * cfg.stepK * (o.simple ? 1.8 : 1), raw / 6000)
  const dense = o.poly ? densify(o.round ? fillet(pts, o.round) : pts, step0) : spline(pts, step0)
  let L0 = 0
  for (let i = 1; i < dense.length; i++) L0 += Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1])
  const step = L0 < 30 ? Math.max(0.7, Math.min(step0, L0 / 22)) : step0
  const { X, Y, S, L } = resample(dense, step)
  const N = X.length
  const rn = rng.fork('noise')
  const nLow = noise1(rn, L, P.wob.wl), nMid = noise1(rn, L, P.wob.wl * 0.3), nTr = noise1(rn, L, 4.5)
  const nW9 = noise1(rn, L, 9), nP40 = noise1(rn, L, 40), nDry = noise1(rn, L, 26), nFlow = noise1(rn, L, 18)
  const r2 = rng.fork('noise2')
  const nDens = noise1(r2, L, 55), nTooth = noise1(r2, L, P.dryWl), nGap = noise1(r2, L, 9)
  const wob = o.raw ? 0 : (o.wobble ?? 1)
  if (wob > 0 && N > 2) {
    const amp = P.wob.amp * wob * clamp(L / 120, 0.2, 1.4)
    const tr = P.wob.tr * wob
    const dx = new Float64Array(N), dy = new Float64Array(N)
    for (let i = 0; i < N; i++) {
      const a = Math.max(0, i - 1), b = Math.min(N - 1, i + 1)
      const tx = X[b] - X[a], ty = Y[b] - Y[a]
      const l = Math.hypot(tx, ty) || 1
      const off = amp * (nLow(S[i]) + 0.3 * nMid(S[i])) + tr * nTr(S[i])
      dx[i] = (ty / l) * off
      dy[i] = (-tx / l) * off
    }
    for (let i = 0; i < N; i++) {
      X[i] += dx[i]
      Y[i] += dy[i]
    }
  }
  const TX = new Float64Array(N), TY = new Float64Array(N), NX = new Float64Array(N), NY = new Float64Array(N)
  const th = new Float64Array(N)
  for (let i = 0; i < N; i++) {
    const a = Math.max(0, i - 1), b = Math.min(N - 1, i + 1)
    const tx = X[b] - X[a], ty = Y[b] - Y[a]
    const l = Math.hypot(tx, ty) || 1
    TX[i] = tx / l
    TY[i] = ty / l
    NX[i] = TY[i]
    NY[i] = -TX[i]
    th[i] = Math.atan2(ty, tx)
  }
  const turn = new Float64Array(N)
  for (let i = 0; i < N; i++) {
    const a = Math.max(0, i - 2), b = Math.min(N - 1, i + 2)
    turn[i] = wrap(th[b] - th[a]) * (4 / Math.max(1, b - a))
  }
  const seg = L / (N - 1) || 1
  const endMode = o.end ?? (rng.fork('end')() < 0.5 ? 'pool' : 'flick')
  const V = new Float64Array(N)
  for (let i = 0; i < N; i++) {
    const vA = Math.min(1, Math.sqrt((S[i] + 0.6) / 9))
    const vD = endMode === 'flick' ? 1 : Math.min(1, Math.sqrt((L - S[i] + 0.6) / 11))
    const vC = 1 / (1 + (Math.abs(turn[i]) / (4 * seg)) * 5)
    V[i] = Math.min(vA, vD, vC)
  }
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 1; i < N; i++) V[i] = Math.min(V[i], V[i - 1] * 0.55 + V[i] * 0.45 + 0.08)
    for (let i = N - 2; i >= 0; i--) V[i] = Math.min(V[i], V[i + 1] * 0.55 + V[i] * 0.45 + 0.08)
  }
  const sp = o.speed ?? 1
  for (let i = 0; i < N; i++) V[i] = clamp(V[i] * sp, 0, 1)
  const startMode = o.start ?? (rng.fork('start')() < 0.8 ? 'pool' : 'soft')
  return { X, Y, S, TX, TY, NX, NY, th, turn, V, L, N, seg, nW9, nP40, nDry, nFlow, nDens, nTooth, nGap, endMode, startMode, capN: o.simple ? 1 : 3 }
}
function runs(cut                   , N        )                          {
  if (!cut) return [[0, N - 1]]
  const out                          = []
  let a = -1
  for (let i = 0; i <= N; i++) {
    const c = i === N || cut[i] === 1
    if (!c && a < 0) a = i
    if (c && a >= 0) {
      if (i - 1 - a >= 1) out.push([a, i - 1])
      a = -1
    }
  }
  return out
}
function lineStroke(pts      , P         , rng     , o            , cfg         , lo         )               {
  const g = prepare(pts, P, rng, o, cfg)
  const { X, Y, S, L, N, V, turn } = g
  const sink = new Sink(o.simple ? { ...cfg, tol: cfg.tol * 2.2 } : cfg)
  const felt = P.kind === 'felt'
  const W = P.W * (o.width ?? 1)
  const alpha = (o.alpha ?? 1) * P.alpha
  const layers                = []
  const rl = rng.fork('layers')
  const hw = new Float64Array(N)
  const taper = Math.min(L * 0.35, (2.5 + 3.5 * W) * P.taper)
  const dryK = o.dry ?? 1
  const cut = P.gaps > 0 && !o.simple ? new Uint8Array(N) : null
  for (let i = 0; i < N; i++) {
    const toEnd = L - S[i]
    const press = o.press ? o.press(S[i] / L) : 1
    let h
    if (felt) {
      h = 0.5 * W * (0.8 + P.swell * (1 - V[i])) * press * (1 + 0.1 * g.nW9(S[i])) * (1 + 0.07 * g.nP40(S[i]))
      h *= 1 + P.dir * Math.sin(g.th[i])
      h *= 1 + 0.08 * P.dens * g.nDens(S[i])
      h *= 1 + 0.16 * Math.exp(-S[i] / 2.5)
      if (g.endMode === 'flick' && toEnd < taper) h *= 0.3 + 0.7 * Math.pow(Math.max(0, toEnd) / taper, 0.75)
      if (P.skip > 0 && V[i] > 0.9) {
        const dry = g.nDry(S[i])
        const t = 1 - 0.55 * P.skip * dryK
        if (dry > t) h *= Math.max(0.42, 1 - (dry - t) * 5)
      }
    } else {
      const pr = 0.86 + 0.18 * g.nP40(S[i]) + 0.1 * (1 - V[i])
      const t0 = Math.min(0.3 * L, 5), t1 = Math.min(0.4 * L, g.endMode === 'flick' ? 9 : 5)
      let e = 1
      if (S[i] < t0) e *= 0.5 + 0.5 * (S[i] / t0)
      if (toEnd < t1) e *= 0.4 + 0.6 * (Math.max(0, toEnd) / t1)
      h = Math.max(0.15, 0.5 * W * e * pr * press * (1 + 0.1 * g.nW9(S[i])))
      h *= 1 + P.dir * Math.sin(g.th[i])
    }
    if (P.dryAmt > 0 && V[i] > 0.55) {
      const d = g.nTooth(S[i])
      if (d > 0.5) h *= 1 - 0.62 * P.dryAmt * dryK * smooth((d - 0.5) / 0.22)
    }
    if (cut && S[i] > 4 && toEnd > 4 && V[i] > 0.8 && g.nGap(S[i]) > 1.05 - 0.6 * P.gaps * dryK) cut[i] = 1
    hw[i] = Math.max(0.12, h)
  }
  if (cut) {
    for (let i = 0; i < N; i++) {
      if (cut[i] !== 1) continue
      let j = i
      while (j < N && cut[j] === 1) j++
      if (j - i < 3) for (let k = i; k < j; k++) cut[k] = 0
      i = j
    }
  }
  const mkLane = (fnL                       , fnR                        = fnL, pieces                          = [[0, N - 1]])         => {
    const l = new Float64Array(N), r = new Float64Array(N)
    for (let i = 0; i < N; i++) {
      l[i] = fnL(i)
      r[i] = fnR(i)
    }
    clampInner(g, l, r)
    let d = ''
    for (const [a, b] of pieces) d += sink.poly(ribbon(g, l, r, a, b, true, true))
    return d
  }
  const color           = o.color ?? P.color
  const pieces = runs(cut, N)
  const solid = o.alpha ?? 1
  if (felt) {
    const bleed = P.bleed
    if (P.halo > 0 && !o.simple) {
      const nH1 = noise1(rl, L, 7), nH2 = noise1(rl, L, 7)
      let ja = 0.5, jb = 0.5
      const A = new Float64Array(N), B = new Float64Array(N)
      for (let i = 0; i < N; i++) {
        ja = 0.5 * ja + 0.5 * rl()
        jb = 0.5 * jb + 0.5 * rl()
        const soak = 0.4 * (1 - V[i])
        A[i] = hw[i] + bleed * (0.4 + 0.85 * Math.max(0, nH1(S[i])) + 0.4 * ja + soak)
        B[i] = hw[i] + bleed * (0.4 + 0.85 * Math.max(0, nH2(S[i])) + 0.4 * jb + soak)
      }
      layers.push({ k: 'halo', d: mkLane((i) => A[i], (i) => B[i]), fill: color, op: P.halo * (lo ? 0.85 : 0.55) })
      if (!lo) {
        let jc = 0.5
        const C = new Float64Array(N)
        for (let i = 0; i < N; i++) {
          jc = 0.4 * jc + 0.6 * rl()
          C[i] = hw[i] + bleed * (0.25 + 0.55 * jc)
        }
        layers.push({ k: 'halo', d: mkLane((i) => C[i]), fill: color, op: P.halo })
        const cnt = Math.floor((L / 3.2) * P.feather * (0.6 + 0.8 * rl()))
        const hp = new PathWriter(cfg.q)
        for (let c = 0; c < cnt; c++) {
          const i = 1 + Math.floor(rl() * (N - 2))
          const side = rl() < 0.5 ? 1 : -1
          const ang = (rl() - 0.5) * 2.2
          const nx = g.NX[i] * side, ny = g.NY[i] * side
          const dx = nx * Math.cos(ang) - ny * Math.sin(ang), dy = nx * Math.sin(ang) + ny * Math.cos(ang)
          const len = hw[i] + bleed * (0.5 + rl() * rl() * 1.8)
          const bx = X[i] + nx * hw[i] * 0.5, by = Y[i] + ny * hw[i] * 0.5
          const bw = 0.22 + 0.3 * rl()
          const tx = g.TX[i] * bw, ty = g.TY[i] * bw
          const tip     = [X[i] + dx * len, Y[i] + dy * len]
          sink.grow(tip[0], tip[1])
          hp.M(bx + tx, by + ty).L(tip[0], tip[1]).L(bx - tx, by - ty).Z()
        }
        if (hp.d) layers.push({ k: 'hair', d: hp.d, fill: color, op: Math.min(1, P.halo * 1.6) })
      }
    }
    const jit = new Float64Array(N)
    for (let i = 0; i < N; i++) jit[i] = lo ? 1 : 1 + 0.07 * (rl() - 0.5)
    layers.push({ k: 'body', d: mkLane((i) => hw[i] * jit[i], (i) => hw[i] * jit[N - 1 - i], pieces), fill: color, op: alpha })
    if (!o.simple) {
      const core = new Float64Array(N)
      let any = false
      for (let i = 0; i < N; i++) {
        const dn = 1 + 0.6 * P.dens * g.nDens(S[i] + 17)
        core[i] = cut && cut[i] ? 0 : 0.72 * hw[i] * Math.max(Math.pow(1 - V[i], 1.2), 0.8 * (0.5 + 0.5 * g.nFlow(S[i])) - 0.1) * dn
        if (core[i] > 0.18) any = true
        else core[i] = 0
      }
      let cd = any ? mkLane((i) => core[i]) : ''
      let pd = ''
      let hd2 = ''
      const pool = (i        , k        , jag        )       => {
        const r = hw[i] * k * P.pool
        pd += sink.poly(blobPts(X[i], Y[i], r, jag, rl, 11))
        if (P.halo > 0 && !lo) hd2 += sink.poly(blobPts(X[i], Y[i], r + bleed * 1.5, 0.2, rl, 12))
      }
      if (g.startMode === 'pool') pool(0, 1.05 + 0.25 * rl(), 0.14)
      if (g.endMode === 'pool') pool(N - 1, 0.95 + 0.3 * rl(), 0.14)
      let lastPool = -9
      for (let i = 2; i < N - 2; i++) {
        if (Math.abs(turn[i]) > 1.35 && i - lastPool > 4) {
          pool(i, 0.6 + 0.25 * Math.min(1, Math.abs(turn[i]) - 1.35), 0.14)
          lastPool = i
        }
      }
      if (lo) {
        cd += pd
        pd = ''
      }
      if (cd) layers.push({ k: 'core', d: cd, fill: color, op: P.core * solid })
      if (hd2) layers.push({ k: 'halo', d: hd2, fill: color, op: P.halo * 0.9 })
      if (pd) layers.push({ k: 'pool', d: pd, fill: color, op: Math.min(1, P.core * 1.1) * solid })
    }
  } else {
    if (!o.simple) layers.push({ k: 'smear', d: mkLane((i) => hw[i] * 1.2), fill: color, op: P.smear * solid })
    layers.push({ k: 'body', d: mkLane((i) => hw[i] * (1 + 0.12 * (lo ? 0 : rl() - 0.5)), (i) => hw[i] * (1 + 0.12 * (lo ? 0 : rl() - 0.5)), pieces), fill: color, op: alpha })
    if (!o.simple) {
      const nc = noise1(rl, L, 40)
      layers.push({ k: 'core', d: mkLane((i) => (hw[i] > 0.3 ? hw[i] * 0.55 * (0.7 + 0.3 * nc(S[i] + 13)) * (1 + 0.4 * P.dens * g.nDens(S[i] + 5)) : 0)), fill: color, op: alpha * 0.55 })
    }
  }
  return { kind: P.kind, layers, bbox: sink.bb, len: L, end: [X[N - 1], Y[N - 1]], start: [X[0], Y[0]] }
}
function markerStroke(pts      , P         , rng     , o            , cfg         , lo         )               {
  const g = prepare(pts, P, rng, { ...o, start: o.start ?? 'pool' }, cfg)
  const { X, Y, S, L, N } = g
  const sink = new Sink(cfg)
  const W = P.W * (o.width ?? 1)
  const alpha = (o.alpha ?? 1) * P.alpha
  const rl = rng.fork('layers')
  const hl = P.kind === 'hl'
  const color           = o.color ?? P.color
  const hwA = new Float64Array(N)
  const nM = noise1(rl, L, 14), nE = noise1(rl, L, 3.5), nE2 = noise1(rl, L, 3.5)
  const taper = Math.min(0.25 * L, 0.5 * W)
  const cutLen = Math.min(W * P.cutK, L * 0.4)
  const slantA = rl() < 0.5 ? 1 : -1
  const lo_ = new Float64Array(N), ro_ = new Float64Array(N)
  for (let i = 0; i < N; i++) {
    const ang = Math.atan2(g.TY[i], g.TX[i])
    const chisel = hl ? 0.8 + 0.2 * Math.abs(Math.sin(ang - P.nib)) : 0.5 + 0.5 * Math.abs(Math.sin(ang - P.nib))
    let hw = 0.5 * W * chisel * (o.press ? o.press(S[i] / L) : 1) * (1 + 0.06 * nM(S[i]))
    if (g.endMode === 'flick' && L - S[i] < taper) hw *= 0.6 + 0.4 * ((L - S[i]) / taper)
    hwA[i] = hw
    let a = hw * (1 + 0.35 * P.edge * nE(S[i]) * 0.5)
    let b = hw * (1 + 0.35 * P.edge * nE2(S[i]) * 0.5)
    if (S[i] < cutLen) {
      const c = 1 - 0.6 * (1 - S[i] / cutLen)
      if (slantA > 0) a *= c
      else b *= c
    }
    if (L - S[i] < cutLen) {
      const c = 1 - 0.6 * (1 - (L - S[i]) / cutLen)
      if (slantA > 0) b *= c
      else a *= c
    }
    lo_[i] = a
    ro_[i] = b
  }
  const layers                = []
  const lane = (l2                       , r2                       )         => {
    const a = new Float64Array(N), b = new Float64Array(N)
    for (let i = 0; i < N; i++) {
      a[i] = l2(i)
      b[i] = r2(i)
    }
    clampInner(g, a, b)
    return sink.poly(ribbon(g, a, b, 0, N - 1, false, false))
  }
  layers.push({ k: 'halo', d: lane((i) => lo_[i] + P.bleed * (0.5 + 0.5 * nE(S[i] + 9)), (i) => ro_[i] + P.bleed * (0.5 + 0.5 * nE2(S[i] + 9))), fill: color, op: alpha * P.wet })
  let body = lane((i) => lo_[i], (i) => ro_[i])
  const rw1 = hl ? 0.55 : 0.8
  const rim = lane((i) => lo_[i], (i) => -lo_[i] + rw1 * (0.6 + 0.8 * rl())) + lane((i) => -ro_[i] + rw1 * (0.6 + 0.8 * rl()), (i) => ro_[i])
  let rule
  const extra                = []
  if (!hl && !lo && L > 6) {
    const nS = noise1(rl, L, 30)
    for (let s = 0; s < 2; s++) {
      const base = (rl() - 0.5) * 0.9
      const off = (i        )         => hwA[i] * (base + 0.25 * nS(S[i] + s * 40))
      extra.push({ k: 'streak', d: lane((i) => Math.max(0.1, 0.3 + off(i)), (i) => Math.max(0.1, 0.3 - off(i))), fill: color, op: P.edge * 0.5 })
    }
    const nGap = noise1(rl, L, 11)
    let sd = ''
    let inSlit = false, sIdx = 0
    for (let i = 0; i < N; i++) {
      const dry = Math.max(0, nGap(S[i] + 31) - (g.V[i] > 0.8 ? 0.3 : 0.5))
      if (dry > 0.3 && !inSlit) { inSlit = true; sIdx = i }
      if ((dry <= 0.3 || i === N - 1) && inSlit) {
        inSlit = false
        if (i - sIdx > 4) {
          const off = hwA[sIdx] * (rl() - 0.5) * 0.7
          const top       = [], bot       = []
          for (let j = sIdx; j < i; j++) {
            const tt = (j - sIdx) / (i - sIdx)
            const wdt = 0.28 * Math.sin(Math.PI * tt)
            top.push([X[j] + g.NX[j] * (off + wdt), Y[j] + g.NY[j] * (off + wdt)])
            bot.unshift([X[j] + g.NX[j] * (off - wdt), Y[j] + g.NY[j] * (off - wdt)])
          }
          sd += smoothClosed([...top, ...bot], cfg)
        }
      }
    }
    if (sd) {
      body += sd
      rule = 'evenodd'
    }
  }
  layers.push({ k: 'body', d: body, fill: color, op: alpha, rule })
  layers.push({ k: 'rim', d: rim, fill: color, op: P.edge })
  layers.push(...extra)
  return { kind: P.kind, layers, bbox: sink.bb, len: L, end: [X[N - 1], Y[N - 1]], start: [X[0], Y[0]] }
}
function stroke(pointsIn      , penIn                   , rng     , o             = {})               {
  const P = resolvePen(penIn)
  const tier = o.tier ?? 'lo'
  const cfg = TIERS[tier]
  const pts = pointsIn.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])).map((p)     => [clamp(p[0], -1e5, 1e5), clamp(p[1], -1e5, 1e5)])
  if (pts.length === 0) return { kind: P.kind, layers: [], bbox: [0, 0, 0, 0], len: 0, start: [0, 0], end: [0, 0] }
  if (pts.length < 2) return dot(pts[0][0], pts[0][1], P.W * 0.6, P, rng, o)
  return P.kind === 'marker' || P.kind === 'hl' ? markerStroke(pts, P, rng, o, cfg, tier === 'lo') : lineStroke(pts, P, rng, o, cfg, tier === 'lo')
}
function dot(cx        , cy        , r        , penIn                   , rng     , o             = {})               {
  const P = resolvePen(penIn)
  const tier = o.tier ?? 'lo'
  const cfg = TIERS[tier]
  const sink = new Sink(cfg)
  const rl = rng.fork('dot')
  const color           = o.color ?? P.color
  const layers                = []
  const rr = r * (o.width ?? 1)
  if (P.kind === 'felt') {
    if (P.halo > 0 && tier === 'hi') layers.push({ k: 'halo', d: sink.poly(blobPts(cx, cy, rr + P.bleed * 1.4, 0.2, rl, 12)), fill: color, op: P.halo * 0.9 })
    layers.push({ k: 'body', d: sink.poly(blobPts(cx, cy, rr, 0.09, rl, 11)), fill: color, op: P.alpha * (o.alpha ?? 1) })
    layers.push({ k: 'pool', d: sink.poly(blobPts(cx + rr * 0.05, cy, rr * 0.7, 0.1, rl, 9)), fill: color, op: P.core })
  } else {
    if (tier === 'hi') layers.push({ k: 'smear', d: sink.poly(blobPts(cx, cy, rr * 1.15, 0.1, rl, 10)), fill: color, op: P.smear || 0.2 })
    layers.push({ k: 'body', d: sink.poly(blobPts(cx, cy, rr, 0.12, rl, 10)), fill: color, op: P.alpha * (o.alpha ?? 1) })
  }
  return { kind: P.kind === 'hl' || P.kind === 'marker' ? 'felt' : P.kind, layers, bbox: sink.bb, len: 0, end: [cx, cy], start: [cx, cy] }
}
if (typeof blobPts !== 'undefined') __exp["blobPts"] = blobPts;
if (typeof stroke !== 'undefined') __exp["stroke"] = stroke;
if (typeof dot !== 'undefined') __exp["dot"] = dot;
return __exp;
})();
// === builder.ts ===
__modules["builder"] = (function(){
const __exp = {};
const { BLEND, esc, n, paint } = __modules["paint"];const { hashSeed, makeRng } = __modules["rng"];const { TIERS, smoothClosed } = __modules["geom"];const { dot: penDot, stroke: penStroke } = __modules["pen"];const { pen: resolvePen } = __modules["pens"];const GRAINS                       = ['felt', 'marker', 'graphite', 'waxy', 'stamp']
const MASK_VARIANTS = 6
function maskId(grain           , variant        )         {
  return `ll-${grain}-${((variant % MASK_VARIANTS) + MASK_VARIANTS) % MASK_VARIANTS}`
}
const MASK_IDS                    = GRAINS.flatMap((g) => Array.from({ length: MASK_VARIANTS }, (_, v) => maskId(g, v)))
function maskPhase(variant        )                                                    {
  const v = ((variant % MASK_VARIANTS) + MASK_VARIANTS) % MASK_VARIANTS
  const rots = [0, 90, 180, 270, 0, 180]
  return { x: (v * 0.618034) % 1, y: (v * 0.381966 + 0.17) % 1, rot: rots[v] }
}
class Scope {
  buckets                                    = {}
           attrs
  constructor(attrs             ) {
    this.attrs = attrs
  }
  add(mat          , item      )       {
    ;(this.buckets[mat] ??= []).push(item)
  }
}
const ORDER                      = ['under', 'wash', 'hl', 'marker', 'pencil', 'waxy', 'text', 'felt', 'stamp', 'top']
const GRAIN_OF                                       = { marker: 'marker', pencil: 'graphite', waxy: 'waxy', text: 'felt', felt: 'felt', stamp: 'stamp' }
const BLENDED                        = new Set(['hl', 'marker'])
const SUBTLE                         = new Set(['marker', 'felt'])
const mergeOpts = (a                        , b                        )             => {
  if (!a) return b ?? {}
  if (!b) return a
  return { ...a, ...b, width: (a.width ?? 1) * (b.width ?? 1), alpha: (a.alpha ?? 1) * (b.alpha ?? 1) }
}
class Ink {
           rng
           seed
           tier
           grain
           calm
           knobs
           variant
                   tag
          count = 0
          defCount = 0
                   roots = new Map                  ()
          leaned = false
          cur
          bb       = [Infinity, Infinity, -Infinity, -Infinity]
  constructor(seed                 , opts             = {}) {
    this.rng = makeRng(seed)
    this.seed = this.rng.seed
    this.calm = opts.calm ?? false
    this.tier = this.calm ? 'lo' : (opts.tier ?? 'lo')
    this.grain = opts.grain ?? true
    this.knobs = { wobble: 1, misreg: 1, bleed: 1, width: 1, ...opts.knobs }
    if (this.calm) {
      this.knobs.wobble *= 0.3
      this.knobs.misreg = 0
      this.knobs.width *= 0.85
    }
    this.variant = this.seed % MASK_VARIANTS
    this.tag = this.seed.toString(36)
    this.cur = this.rootOf('rest')
  }
  lean()       {
    this.leaned = true
  }
          rootOf(name           )        {
    let s = this.roots.get(name)
    if (!s) this.roots.set(name, (s = new Scope()))
    return s
  }
  next(name        )      {
    return this.rng.fork(`${name}:${this.count++}`)
  }
  grow(bb      )       {
    const b = this.bb
    if (bb[0] < b[0]) b[0] = bb[0]
    if (bb[1] < b[1]) b[1] = bb[1]
    if (bb[2] > b[2]) b[2] = bb[2]
    if (bb[3] > b[3]) b[3] = bb[3]
  }
  layer(name           , fn            )       {
    const prev = this.cur
    this.cur = this.rootOf(name)
    try {
      fn()
    } finally {
      this.cur = prev
    }
  }
  group(attrs            , fn            , at           = 'top')       {
    const scope = new Scope(attrs)
    this.cur.add(at, { scope })
    const prev = this.cur
    this.cur = scope
    try {
      fn()
    } finally {
      this.cur = prev
    }
  }
  part(name        , fn                                         , at           = 'wash')       {
    const attrs             = { part: name }
    this.group(attrs, () => {
      const off = fn()
      if (off) attrs.vars = { mx: off.dx, my: off.dy }
    }, at)
  }
  clipDef(d        )         {
    const id = `ll-c${hashSeed(d).toString(36)}`
    this.cur.add('under', { raw: `<clipPath id="${id}"><path d="${d}"/></clipPath>` })
    return id
  }
  define(fn            )         {
    const id = `ll-${this.tag}-${this.defCount++}`
    const scope = new Scope()
    const prev = this.cur
    this.cur = scope
    try {
      fn()
    } finally {
      this.cur = prev
    }
    this.cur.add('under', { raw: `<defs><g id="${id}">${this.emitScope(scope)}</g></defs>` })
    return id
  }
  use(id        , o                                                 = {}, at           = 'top')       {
    const xy = (o.x ? ` x="${n(o.x)}"` : '') + (o.y ? ` y="${n(o.y)}"` : '')
    this.cur.add(at, { raw: `<use href="#${id}"${xy}${o.transform ? ` transform="${o.transform}"` : ''}/>` })
  }
  stroke(pts      , penIn                    = 'ink', o             = {})               {
    let P = resolvePen(penIn)
    if (this.knobs.bleed !== 1) P = { ...P, bleed: P.bleed * this.knobs.bleed }
    const r = this.next('s')
    const jr = r.fork('jit')
    const width = (o.width ?? 1) * this.knobs.width * (1 + jr.gauss(0, 0.05))
    const alpha = (o.alpha ?? 1) * (this.tier === 'hi' ? Math.min(1.08, Math.max(0.92, 1 + jr.gauss(0, 0.04))) : 1)
    const res = penStroke(pts, P, r, { ...o, tier: this.tier, wobble: (o.wobble ?? 1) * this.knobs.wobble, width, alpha })
    return this.put(res, P)
  }
  lines(lines        , penIn                    = 'ink', o             )       {
    for (const l of lines) this.stroke(l.pts, l.pen ?? penIn, mergeOpts(l.o, o))
  }
  dot(cx        , cy        , r        , penIn                    = 'ink', o             = {})       {
    const P = resolvePen(penIn)
    const res = penDot(cx, cy, r, P, this.next('d'), { ...o, tier: this.tier, width: (o.width ?? 1) * this.knobs.width })
    this.put(res, P)
  }
          put(res              , P         )               {
    for (const L of res.layers) {
      const item           = { d: L.d, fill: L.fill, op: L.op, rule: L.rule }
      let mat
      if (P.kind === 'felt') mat = (L.k === 'halo' || L.k === 'hair') && !this.leaned ? 'wash' : 'felt'
      else if (P.kind === 'pencil') mat = P.waxy ? 'waxy' : 'pencil'
      else mat = P.kind === 'marker' ? 'marker' : 'hl'
      this.cur.add(mat, item)
    }
    this.grow(res.bbox)
    return res
  }
  flat(material          , d        , fill          , op = 1, extra                                                                                   = {})       {
    if (!d) return
    this.cur.add(material, { d, fill, op, rule: extra.rule, stroke: extra.stroke, sw: extra.sw, clip: extra.clip })
    if (extra.bbox) this.grow(extra.bbox)
  }
  poly(material          , pts      , fill          , op = 1)       {
    if (pts.length < 3) return
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const p of pts) {
      if (p[0] < x0) x0 = p[0]
      if (p[0] > x1) x1 = p[0]
      if (p[1] < y0) y0 = p[1]
      if (p[1] > y1) y1 = p[1]
    }
    this.flat(material, smoothClosed(pts, TIERS[this.tier]), fill, op, { bbox: [x0, y0, x1, y1] })
  }
  raw(svg        , material           = 'text')       {
    if (svg) this.cur.add(material, { raw: svg })
  }
  text(x        , y        , s        , o                                                                                                         = { size: 16 })       {
    const attrs = `x="${n(x)}" y="${n(y)}" font-size="${n(o.size)}" fill="${paint(o.fill ?? 'ink')}" font-family="${esc(o.font ?? 'var(--font-hand, cursive)')}"` +
      (o.anchor ? ` text-anchor="${o.anchor}"` : '') + (o.weight ? ` font-weight="${o.weight}"` : '')
    this.raw(`<text ${attrs}>${esc(s)}</text>`, 'text')
  }
          itemNodes(items        )          {
    const q = this.tier === 'lo' ? 50 : 100
    const merged = new Map                  ()
    const seq                          = []
    for (const it of items) {
      if ('raw' in it) {
        seq.push({ t: 'raw', s: it.raw })
      } else if ('scope' in it) {
        seq.push(this.groupNode(it.scope))
      } else if (it.rule || it.stroke) {
        seq.push(it)
      } else {
        const op = Math.round(it.op * q) / q
        const key = `${it.fill}|${op}|${it.clip ?? ''}`
        const m = merged.get(key)
        if (m) m.d += it.d
        else {
          const c = { ...it, op }
          merged.set(key, c)
          seq.push(c)
        }
      }
    }
    const out          = []
    for (const it of seq) {
      if ('t' in it) {
        out.push(it)
        continue
      }
      const op = n(it.op, 100)
      const clip = it.clip ? ` clip-path="url(#${it.clip})"` : ''
      if (it.stroke) {
        out.push({ t: 'raw', s: `<path d="${it.d}" fill="none" stroke="${paint(it.stroke)}" stroke-width="${n(it.sw ?? 1)}" stroke-linecap="round" stroke-linejoin="round"${it.op < 0.995 ? ` stroke-opacity="${op}"` : ''}${clip}/>` })
      } else {
        out.push({ t: 'raw', s: `<path d="${it.d}" fill="${paint(it.fill)}"${it.op < 0.995 ? ` fill-opacity="${op}"` : ''}${it.rule ? ` fill-rule="${it.rule}"` : ''}${clip}/>` })
      }
    }
    return out
  }
          scopeNodes(scope       )          {
    const out          = []
    for (const mat of ORDER) {
      const items = scope.buckets[mat]
      if (!items || !items.length) continue
      const kids = this.itemNodes(items)
      const grain = this.grain ? GRAIN_OF[mat] : undefined
      const blend = BLENDED.has(mat)
      if (!grain && !blend) out.push(...kids)
      else out.push({ t: 'mat', grain, blend, kids })
    }
    return out
  }
          groupNode(scope       )        {
    const a = scope.attrs ?? {}
    const kids = this.scopeNodes(scope)
    let pre = ''
    let attrs = ''
    if (a.clip) {
      const id = `ll-c${hashSeed(a.clip).toString(36)}`
      pre = `<clipPath id="${id}"><path d="${a.clip}"/></clipPath>`
      attrs += ` clip-path="url(#${id})"`
    }
    if (a.transform) attrs += ` transform="${a.transform}"`
    if (a.opacity !== undefined && a.opacity < 1) attrs += ` opacity="${n(a.opacity, 100)}"`
    if (a.id) attrs += ` id="${esc(a.id)}"`
    if (a.part) attrs += ` data-part="${esc(a.part)}"`
    if (a.hideOn) attrs += ` data-hide-on="${esc(a.hideOn)}"`
    if (a.mask) attrs += ` mask="url(#${esc(a.mask)})"`
    if (a.vars) attrs += ` style="${Object.entries(a.vars).map(([k, v]) => `--${k}:${n(v)}`).join(';')}"`
    const plain = !a.clip && !a.transform && !(a.opacity !== undefined && a.opacity < 1) && !a.id && !a.mask
    return { t: 'grp', pre, open: `<g${attrs}>`, kids, plain }
  }
          static subtle(nd       )                                     {
    return nd.t === 'mat' && !!nd.grain && SUBTLE.has(nd.grain) && nd.kids.every((k) => k.t === 'raw')
  }
          static pure(nd       )          {
    return nd.t === 'grp' && nd.plain && !nd.pre && nd.kids.length > 0 && nd.kids.every((k) => Ink.subtle(k) || Ink.pure(k))
  }
          static bare(nd       )          {
    if (nd.t === 'mat') return nd.kids
    if (nd.t === 'grp') return [{ ...nd, kids: nd.kids.flatMap((k) => Ink.bare(k)) }]
    return [nd]
  }
          static grainsIn(nd       , into                                              )       {
    if (nd.t === 'mat') into.push({ grain: nd.grain, blend: nd.blend })
    else if (nd.t === 'grp') for (const k of nd.kids) Ink.grainsIn(k, into)
  }
          leanMerge(nodes         )          {
    const out          = []
    let run          = []
    const flush = ()       => {
      if (run.length < 2) {
        out.push(...run)
      } else {
        const found                                               = []
        for (const r of run) Ink.grainsIn(r, found)
        out.push({ t: 'mat', grain: found.some((f) => f.grain === 'marker') ? 'marker' : 'felt', blend: found.some((f) => f.blend), kids: run.flatMap((r) => Ink.bare(r)) })
      }
      run = []
    }
    for (const nd of nodes) {
      if (Ink.subtle(nd) || Ink.pure(nd)) {
        run.push(nd)
      } else {
        flush()
        out.push(nd.t === 'grp' ? { ...nd, kids: this.leanMerge(nd.kids) } : nd)
      }
    }
    flush()
    return out
  }
          static join(nodes         )          {
    const out          = []
    for (const nd of nodes) {
      const last = out[out.length - 1]
      if (nd.t === 'mat' && last && last.t === 'mat' && last.grain === nd.grain && last.blend === nd.blend) last.kids = [...last.kids, ...nd.kids]
      else out.push(nd.t === 'mat' ? { ...nd } : nd)
    }
    return out.map((nd) => (nd.t === 'grp' ? { ...nd, kids: Ink.join(nd.kids) } : nd))
  }
          print(nodes         )         {
    let out = ''
    for (const nd of nodes) {
      if (nd.t === 'raw') out += nd.s
      else if (nd.t === 'grp') out += `${nd.pre}${nd.open}${this.print(nd.kids)}</g>`
      else {
        const mask = nd.grain ? ` mask="url(#${maskId(nd.grain, this.variant)})"` : ''
        const style = nd.blend ? ` style="mix-blend-mode:${BLEND}"` : ''
        out += `<g${mask}${style}>${this.print(nd.kids)}</g>`
      }
    }
    return out
  }
          emitScope(scope       )         {
    let nodes = this.scopeNodes(scope)
    if (this.leaned && this.grain) nodes = this.leanMerge(nodes)
    return this.print(Ink.join(nodes))
  }
  toSvg(o                                                              )            {
    const names = [...this.roots.keys()].filter((k) => !o.layers || o.layers.includes(k))
    const parts                                     = {}
    for (const name of names) parts[name] = this.emitScope(this.roots.get(name)         )
    const b = this.bb
    const fin = (v        )         => (Number.isFinite(v) ? v : 0)
    const bbox       = [fin(b[0]), fin(b[1]), fin(b[2]), fin(b[3])]
    const excursion = Math.max(0, -bbox[0], -bbox[1], bbox[2] - o.w, bbox[3] - o.h)
    const pad = o.pad ?? Math.max(2, Math.ceil(excursion) + 1)
    const svg = names.length === 1 ? (parts[names[0]]          ) : names.map((k) => `<g data-layer="${k}">${parts[k]}</g>`).join('')
    return { svg, w: o.w, h: o.h, pad, layers: names, parts, bbox }
  }
}
function inkViewBox(res                                       )         {
  return `${n(-res.pad)} ${n(-res.pad)} ${n(res.w + 2 * res.pad)} ${n(res.h + 2 * res.pad)}`
}
if (typeof GRAINS !== 'undefined') __exp["GRAINS"] = GRAINS;
if (typeof MASK_VARIANTS !== 'undefined') __exp["MASK_VARIANTS"] = MASK_VARIANTS;
if (typeof maskId !== 'undefined') __exp["maskId"] = maskId;
if (typeof MASK_IDS !== 'undefined') __exp["MASK_IDS"] = MASK_IDS;
if (typeof maskPhase !== 'undefined') __exp["maskPhase"] = maskPhase;
if (typeof Ink !== 'undefined') __exp["Ink"] = Ink;
if (typeof inkViewBox !== 'undefined') __exp["inkViewBox"] = inkViewBox;
return __exp;
})();
// === shapes.ts ===
__modules["shapes"] = (function(){
const __exp = {};
const { clamp } = __modules["rng"];const { TAU, seg } = __modules["geom"];const { n } = __modules["paint"];const { pen } = __modules["pens"];const dirv = (a    , b    )     => {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]
}
function put(ink     , salt        , gen                      , defaultPen         , o           )       {
  ink.lines(gen(ink.next(salt)), o.pen ?? defaultPen, o.opts)
}
function chain(vs      , bows          , rad        , rng     , cnt = 14)       {
  const E = vs.length - 1
  const d       = [], len           = []
  for (let i = 0; i < E; i++) {
    d.push(dirv(vs[i], vs[i + 1]))
    len.push(Math.hypot(vs[i + 1][0] - vs[i][0], vs[i + 1][1] - vs[i][1]))
  }
  const rv           = new Array(E + 1).fill(0)
  for (let j = 1; j < E; j++) {
    const r = Math.min(rad * (0.75 + rng() * 0.5), len[j - 1] * 0.45, len[j] * 0.45)
    rv[j] = r < 0.6 ? 0 : r
  }
  const out       = []
  for (let i = 0; i < E; i++) {
    const s     = [vs[i][0] + d[i][0] * rv[i], vs[i][1] + d[i][1] * rv[i]]
    const e     = [vs[i + 1][0] - d[i][0] * rv[i + 1], vs[i + 1][1] - d[i][1] * rv[i + 1]]
    const pts = seg(s[0], s[1], e[0], e[1], bows[i] || 0, Math.max(2, Math.ceil(Math.hypot(e[0] - s[0], e[1] - s[1]) / cnt)))
    if (i > 0 && rv[i] === 0) pts.shift()
    out.push(...pts)
    if (i < E - 1 && rv[i + 1] > 0) {
      const V = vs[i + 1], r = rv[i + 1]
      const a = e
      const b     = [V[0] + d[i + 1][0] * r, V[1] + d[i + 1][1] * r]
      const k = 0.9 + rng() * 0.1
      const c     = [V[0] * k + ((a[0] + b[0]) / 2) * (1 - k), V[1] * k + ((a[1] + b[1]) / 2) * (1 - k)]
      for (let j = 1; j < 4; j++) {
        const t = j / 4, u = 1 - t
        out.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]])
      }
    }
  }
  return out
}
const RULER             = { poly: true, raw: true, start: 'soft', end: 'soft', speed: 1, dry: 0 }
function lineLines(x1        , y1        , x2        , y2        )         {
  return [{ pts: [[x1, y1], [x2, y2]], o: RULER }]
}
function line(ink     , x1        , y1        , x2        , y2        , o            = {})       {
  put(ink, 'line', () => lineLines(x1, y1, x2, y2), 'pencil', o)
}
function squiggleLines(rng     , x        , y        , w        , o                                            = {})         {
  const h = o.h ?? 12
  const amp = clamp(h * 0.2, 1.4, 3.2) * (o.amp ?? 1), wl = clamp(h * 1.1, 10, 18) * (o.wl ?? 1)
  const p1 = rng.range(0, TAU), p2 = rng.range(0, TAU), p3 = rng.range(0, TAU)
  const drift = rng.gauss(0, 0.6)
  const build = (xa        , xb        )       => {
    const pts       = []
    let ph = rng.range(0, TAU)
    for (let xx = xa; xx <= xb; xx += 1.8) {
      ph += (1.8 / wl) * TAU * (1 + 0.22 * Math.sin(xx / 37 + p1) + 0.1 * Math.sin(xx / 11 + p2))
      const a = amp * (0.72 + 0.28 * Math.sin(xx / 53 + p3) + 0.12 * Math.sin(xx / 17 + p1))
      pts.push([xx, y + Math.sin(ph) * a + drift * Math.sin(((xx - x) / w) * Math.PI)])
    }
    return pts.filter((_, i) => i % 2 === 0)
  }
  if (w > 300) {
    const m = x + w * rng.range(0.46, 0.6)
    return [
      { pts: build(x, m + 3), o: { start: 'soft', end: 'soft', wobble: 0.5, speed: 1.1 } },
      { pts: build(m - 3, x + w), o: { start: 'soft', end: 'flick', wobble: 0.5, speed: 1.1 } },
    ]
  }
  return [{ pts: build(x, x + w), o: { end: 'flick', wobble: 0.5, speed: 1.1 } }]
}
function squiggle(ink     , x        , y        , w        , o                                                        = {})       {
  put(ink, 'sq', (r) => squiggleLines(r, x, y, w, o), 'ink', o)
}
function underlineLines(rng     , x        , y        , w        , o                                          = {})         {
  if (o.kind === 'wavy') return squiggleLines(rng, x, y, w, { h: 7, amp: 0.85 })
  const out         = [{ pts: [[x, y], [x + w, y]], o: RULER }]
  if (o.kind === 'double') out.push({ pts: [[x, y + 3.6], [x + w, y + 3.6]], o: RULER })
  return out
}
function underline(ink     , x        , y        , w        , o                                                      = {})       {
  put(ink, 'ul', (r) => underlineLines(r, x, y, w, o), 'ink', o)
}
function strikeLines(rng     , x        , y        , w        , o                       = {})         {
  const tilt = rng.gauss(0, 0.012) * w
  const x1 = x - rng.range(1, 3), x2 = x + w + rng.range(0, 3)
  const so             = { start: 'soft', end: 'flick', speed: 1.25, wobble: 0.6 }
  const out         = [{ pts: seg(x1, y + tilt / 2, x2, y - tilt / 2, rng.gauss(0, 0.003) * w, Math.max(3, Math.ceil(w / 16))), o: so }]
  if (o.double) out.push({ pts: seg(x1 + 2, y + 2.5, x2 - 1, y + 1.5 - tilt, 0, 6), o: so })
  return out
}
function strike(ink     , x        , y        , w        , o                                   = {})       {
  put(ink, 'st', (r) => strikeLines(r, x, y, w, o), 'red', o)
}
function boxLines(rng     , x        , y        , w        , h        , o          = {})         {
  const k = o.loose ?? 1
  const m = Math.min(w, h)
  const jc = clamp(0.012 * m, 0.12, 0.4) * k
  const tilt = rng.gauss(0, 0.0012) * k
  const rad = o.corner ?? clamp(m * 0.09, 0.9, 3.4)
  const C = (px        , py        , sy        )     => [px + rng.gauss(0, jc), py + rng.gauss(0, jc) + sy * tilt * w]
  const TL = C(x, y, 0), TR = C(x + w, y, 1), BR = C(x + w, y + h, 1), BL = C(x, y + h, 0)
  const lift = (l        )         => rng.range(0.05, 0.32) * clamp(l / 110, 0.3, 1.2) * k
  const drift = (l        )         => rng.gauss(0, 0.1) * clamp(l / 40, 0.4, 1) * k
  const t0 = rng.range(0.35, 0.65)
  const S     = [TL[0] + (TR[0] - TL[0]) * t0, TL[1] + (TR[1] - TL[1]) * t0]
  const run = Math.min(0.06 * w, rng.range(1.6, 2.6))
  const vs       = [S, TR, BR, BL, TL, [S[0] + run, S[1]]]
  const bows = [-lift(w * (1 - t0)), drift(h), lift(w), drift(h), -lift(w * t0 + run)]
  return [{ pts: chain(vs, bows, rad, rng), o: { speed: 1, wobble: 0.28 * (o.wobble ?? 1), dry: 0, end: 'soft', start: 'soft' } }]
}
function box(ink     , x        , y        , w        , h        , o                      = {})       {
  put(ink, 'box', (r) => boxLines(r, x, y, w, h, o), 'ink', o)
}
function loopLines(rng     , cx        , cy        , rx        , ry        , o                                                                                                     = {})         {
  if (o.clean) {
    const a0 = o.a0 ?? rng.range(-2.9, -1.8)
    const steps = Math.max(24, Math.ceil((rx + ry) * 0.6))
    const turn = 1 + 2.2 / Math.max(6, Math.PI * (rx + ry))
    const ph = rng.range(0, TAU)
    const pts       = []
    for (let i = 0; i <= steps; i++) {
      const a = a0 + (i / steps) * turn * TAU
      const kk = 1 + 0.006 * Math.sin(2 * a + ph)
      pts.push([cx + Math.cos(a) * rx * kk, cy + Math.sin(a) * ry * kk])
    }
    return [{ pts, o: { end: 'soft', start: 'soft', wobble: 0.25, speed: 1, dry: 0 } }]
  }
  const turns = o.turns ?? rng.range(1.05, 1.18)
  const a0 = o.a0 ?? rng.range(-2.9, -1.8)
  const tilt = rng.gauss(0, 0.05) * (o.loose ?? 1)
  const drift = o.drift ?? rng.range(-0.07, 0.05)
  const breathe = o.breathe ?? 0.035
  const ph = rng.range(0, TAU)
  const steps = Math.max(16, Math.ceil((rx + ry) * turns * 0.5))
  const pts       = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, a = a0 + t * turns * TAU
    const kk = 1 + breathe * Math.sin(2 * a + ph) + drift * t
    const ex = Math.cos(a) * rx * kk, ey = Math.sin(a) * ry * kk
    pts.push([cx + ex * Math.cos(tilt) - ey * Math.sin(tilt), cy + ex * Math.sin(tilt) + ey * Math.cos(tilt)])
  }
  return [{ pts, o: { end: 'flick', start: 'pool', wobble: 0.7, speed: 1 } }]
}
function loop(ink     , cx        , cy        , rx        , ry        , o                                                                                                 = {})       {
  put(ink, 'loop', (r) => loopLines(r, cx, cy, rx, ry, o), 'ink', o)
}
function arrowLines(rng     , x1        , y1        , x2        , y2        , o                                                                                                       = {})         {
  const len = Math.hypot(x2 - x1, y2 - y1)
  const bow = (o.curve ?? rng.range(-0.1, 0.1)) * len
  let shaft = seg(x1, y1, x2, y2, bow, Math.max(6, Math.ceil(len / 8)))
  if (o.curl) {
    const m = Math.floor(shaft.length * 0.5), pm = shaft[m], pn = shaft[m + 1] || pm
    const d0 = dirv(pm, pn), r0 = Math.min(9, len * 0.09)
    const loopPts       = []
    for (let i = 0; i <= 14; i++) {
      const a = -Math.PI / 2 + (i / 14) * TAU
      const lx = Math.cos(a) * r0, ly = Math.sin(a) * r0 * 1.15 + r0 * 1.15
      loopPts.push([pm[0] + d0[0] * lx * 1.1 + d0[1] * (ly - r0 * 1.15), pm[1] + d0[1] * lx * 1.1 - d0[0] * (ly - r0 * 1.15)])
    }
    shaft = [...shaft.slice(0, m), ...loopPts, ...shaft.slice(m + 1)]
  }
  const out         = [{ pts: shaft, o: { end: 'flick', start: 'pool' } }]
  const style = o.head ?? 'v'
  if (style === 'none') return out
  const p = shaft[shaft.length - 1], q = shaft[shaft.length - 3] || shaft[0]
  const d = dirv(q, p)
  const hl = o.headLen ?? clamp(len * 0.2, 6, 12)
  const s1 = rng.range(0.42, 0.6), s2 = rng.range(0.42, 0.6)
  const tip     = [p[0] + rng.gauss(0, 0.3), p[1] + rng.gauss(0, 0.3)]
  const rot = (a        , l        )     => [tip[0] - (d[0] * Math.cos(a) - d[1] * Math.sin(a)) * l, tip[1] - (d[0] * Math.sin(a) + d[1] * Math.cos(a)) * l]
  const b1 = rot(s1, hl), b2 = rot(-s2, hl * rng.range(0.85, 1.1))
  if (style === 'v') {
    out.push({ pts: [b1, seg(b1[0], b1[1], tip[0], tip[1], rng.gauss(0, 0.3), 3)[1], tip, seg(tip[0], tip[1], b2[0], b2[1], rng.gauss(0, 0.3), 3)[1], b2], o: { end: 'flick', start: 'soft', wobble: 0.5 } })
  } else if (style === 'two') {
    out.push({ pts: seg(b1[0], b1[1], tip[0], tip[1], 0.3, 4), o: { end: 'pool', start: 'soft', wobble: 0.5 } })
    out.push({ pts: seg(tip[0], tip[1], b2[0], b2[1], -0.3, 4), o: { end: 'flick', start: 'soft', wobble: 0.5 } })
  } else if (style === 'open') {
    out.push({ pts: [b1, tip, b2], o: { end: 'soft', start: 'soft', wobble: 0.4, poly: true } })
  } else {
    const toward = (a    , b    , t        )     => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
    out.push({ pts: [b1, tip, b2, toward(b1, tip, 0.12)], o: { end: 'pool', wobble: 0.3, width: 1.1 } })
    const c     = [(b1[0] + b2[0] + tip[0]) / 3, (b1[1] + b2[1] + tip[1]) / 3]
    out.push({ pts: [toward(b1, c, 0.35), toward(b2, c, 0.3), toward(tip, c, 0.3), c], o: { end: 'pool', wobble: 0.2, width: 1.3 } })
  }
  return out
}
function arrow(ink     , x1        , y1        , x2        , y2        , o                                                                                                                   = {})       {
  put(ink, 'arrow', (r) => arrowLines(r, x1, y1, x2, y2, o), 'ink', o)
}
function checkLines(rng     , x        , y        , s        )         {
  const a     = [x + s * rng.range(0, 0.1), y + s * rng.range(0.45, 0.58)]
  const b     = [x + s * rng.range(0.32, 0.42), y + s * rng.range(0.86, 0.96)]
  const c     = [x + s * rng.range(0.9, 1.02), y + s * rng.range(0, 0.1)]
  const mid     = [b[0] + (c[0] - b[0]) * 0.45 - s * 0.05, b[1] + (c[1] - b[1]) * 0.45 + s * 0.02]
  return [{ pts: [...seg(a[0], a[1], b[0], b[1], s * 0.03, 4), mid, c], o: { start: 'pool', end: 'flick', speed: 1.1, wobble: 0.5 } }]
}
function check(ink     , x        , y        , s        , o            = {})       {
  put(ink, 'check', (r) => checkLines(r, x, y, s), 'greenfelt', o)
}
function crossLines(rng     , x        , y        , s        )         {
  const j = ()         => rng.gauss(0, 0.04 * s)
  return [
    { pts: seg(x + j(), y + j(), x + s + j(), y + s + j(), rng.gauss(0, 0.03 * s), 5), o: { end: 'flick', wobble: 0.5 } },
    { pts: seg(x + s + j(), y + j(), x + j(), y + s + j(), rng.gauss(0, 0.03 * s), 5), o: { end: 'flick', wobble: 0.5 } },
  ]
}
function cross(ink     , x        , y        , s        , o            = {})       {
  put(ink, 'cross', (r) => crossLines(r, x, y, s), 'redfelt', o)
}
function asteriskLines(rng     , cx        , cy        , s        )         {
  const out         = []
  for (let k = 0; k < 3; k++) {
    const a = Math.PI / 2 + (k * Math.PI) / 3 + rng.gauss(0, 0.07)
    const l = 0.5 * s * rng.range(0.85, 1)
    const c     = [cx + rng.gauss(0, 0.03 * s), cy + rng.gauss(0, 0.03 * s)]
    out.push({ pts: seg(c[0] - Math.cos(a) * l, c[1] - Math.sin(a) * l, c[0] + Math.cos(a) * l, c[1] + Math.sin(a) * l, rng.gauss(0, 0.3), 4), o: { end: 'flick', wobble: 0.4 } })
  }
  return out
}
function asterisk(ink     , cx        , cy        , s        , o            = {})       {
  put(ink, 'ast', (r) => asteriskLines(r, cx, cy, s), 'redfelt', o)
}
function spiralLines(rng     , cx        , cy        , r0        , o                                                      = {})         {
  const turns = o.turns ?? 2.3
  const steps = o.steps ?? 26
  const a0 = rng.range(0, TAU)
  const pts       = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const r = r0 * (1 - (o.shrink ?? 0.78) * t)
    const a = a0 + t * turns * TAU + rng.range(0, 0.2)
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.94])
  }
  return [{ pts, o: { end: 'pool', start: 'soft', wobble: 0.3, speed: 0.9 } }]
}
function spiral(ink     , cx        , cy        , r        , o                                                                  = {})       {
  put(ink, 'spiral', (rg) => spiralLines(rg, cx, cy, r, o), 'ink', o)
}
function starLines(rng     , cx        , cy        , r        )         {
  const pts       = []
  const a0 = -Math.PI / 2 + rng.gauss(0, 0.06)
  for (let i = 0; i <= 5; i++) {
    const a = a0 + ((i * 2) % 5) * (TAU / 5)
    const rr = r * rng.range(0.9, 1.05)
    pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr])
  }
  pts.push([pts[0][0] + rng.gauss(0, 0.05 * r) + 0.1 * r, pts[0][1] + 0.18 * r])
  return [{ pts, o: { poly: true, wobble: 0.5, end: 'flick' } }]
}
function star(ink     , cx        , cy        , r        , o            = {})       {
  put(ink, 'star', (rg) => starLines(rg, cx, cy, r), 'ink', o)
}
function tallyLines(rng     , x        , y        , count        , gh        )                                   {
  const step = 0.26 * gh, gw = 1.05 * gh + 6
  const lines         = []
  let gx = x
  let left = count
  while (left > 0) {
    const n5 = Math.min(5, left)
    left -= n5
    const up = Math.min(4, n5)
    for (let i = 0; i < up; i++) {
      const lx = gx + i * step + rng.gauss(0, 0.35)
      lines.push({ pts: seg(lx + rng.gauss(0.4, 0.4), y + rng.gauss(0, 0.5), lx - rng.gauss(0.3, 0.3), y + gh + rng.gauss(0, 0.6), rng.gauss(0, 0.4), 4), o: { end: rng.chance(0.5) ? 'flick' : 'pool', speed: 1.15, wobble: 0.5 } })
    }
    if (n5 === 5) lines.push({ pts: seg(gx - 0.55 * step, y + 0.78 * gh + rng.gauss(0, 0.6), gx + 3.55 * step, y + 0.2 * gh + rng.gauss(0, 0.6), rng.gauss(0, 0.5), 5), o: { end: 'flick', speed: 1.25, wobble: 0.5 } })
    gx += gw
  }
  return { lines, width: gx - x }
}
function tally(ink     , x        , y        , count        , gh        , o            = {})         {
  const t = tallyLines(ink.next('tally'), x, y, count, gh)
  ink.lines(t.lines, o.pen ?? 'ink', o.opts)
  return t.width
}
function bracketLines(rng     , x        , y        , h        , o                                                        = {})         {
  const d = o.dir ?? 1
  const tip = clamp(h * 0.12, 3, 9)
  const kind = o.kind ?? 'square'
  const so             = { end: 'flick', wobble: 0.5 }
  if (kind === 'square') {
    const rad = Math.min(0.35 * tip, 2.2)
    const pts       = [
      [x + d * tip * rng.range(0.85, 1.1), y + rng.gauss(0, 0.5)],
      [x + d * rad, y + rng.gauss(0, 0.2)],
      [x + rng.gauss(0, 0.2), y + rad],
      ...seg(x + rng.gauss(0, 0.2), y + rad, x + rng.gauss(0, 0.6), y + h - rad, rng.gauss(0, 0.004) * h, 6).slice(1),
      [x + d * rad, y + h + rng.gauss(0, 0.2)],
      [x + d * tip * rng.range(0.85, 1.15), y + h + rng.gauss(0, 0.6)],
    ]
    return [{ pts, o: so }]
  }
  if (kind === 'curly') {
    const m = y + h * rng.range(0.47, 0.53)
    return [{ pts: [[x + d * tip, y], [x + 0.35 * d * tip, y + 0.06 * h], [x + 0.3 * d * tip, m - 0.12 * h], [x - 0.15 * d * tip, m], [x + 0.3 * d * tip, m + 0.12 * h], [x + 0.35 * d * tip, y + h * 0.94], [x + d * tip, y + h]], o: so }]
  }
  const pts       = []
  for (let i = 0; i <= 12; i++) {
    const t = i / 12
    pts.push([x + d * tip * (1 - Math.sin(Math.PI * t)), y + h * t])
  }
  return [{ pts, o: so }]
}
function bracket(ink     , x        , y        , h        , o                                                                    = {})       {
  put(ink, 'br', (r) => bracketLines(r, x, y, h, o), 'pencil', o)
}
function cloudLines(rng     , cx        , cy        , w        , h        , o                     = {})         {
  const rx = w / 2, ry = h / 2
  const bumps = clamp(Math.round((Math.PI * (rx + ry)) / clamp(0.32 * Math.min(w, h), 9, 26)), 6, 40)
  const a0 = -Math.PI / 2 + rng.gauss(0, 0.3)
  const sizes = Array.from({ length: bumps }, () => rng.range(0.75, 1.25))
  const tot = sizes.reduce((a, b) => a + b, 0)
  const pts       = []
  let a = a0
  const P = (ang        )     => [cx + Math.cos(ang) * rx, cy + Math.sin(ang) * ry]
  for (let i = 0; i < bumps + 1; i++) {
    const i2 = i % bumps
    const da = (sizes[i2] / tot) * TAU
    const p0 = P(a), p1 = P(a + da)
    const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1])
    const bulge = Math.min(0.42 * L, o.bulge ?? L * 0.3) * rng.range(0.8, 1.1)
    const nx = (p0[0] + p1[0]) / 2 - cx, ny = (p0[1] + p1[1]) / 2 - cy
    const nl = Math.hypot(nx, ny) || 1
    for (let k = i === 0 ? 0 : 1; k <= 6; k++) {
      const t = k / 6, b = Math.sin(Math.PI * t) * bulge
      pts.push([p0[0] + (p1[0] - p0[0]) * t + (nx / nl) * b, p0[1] + (p1[1] - p0[1]) * t + (ny / nl) * b])
    }
    a += da
  }
  pts.push([pts[1][0] + 1.5, pts[1][1] + 0.6])
  return [{ pts, o: { end: 'flick', wobble: 0.5, speed: 1.05 } }]
}
function cloud(ink     , cx        , cy        , w        , h        , o                                 = {})       {
  put(ink, 'cloud', (r) => cloudLines(r, cx, cy, w, h, o), 'pencil', o)
}
function scribbleLines(rng     , x        , y        , w        , h        )         {
  const step = Math.max(2.2, 0.28 * h)
  const nn = Math.max(3, Math.round(w / step))
  const lean = rng.gauss(0.18, 0.08) * h
  const pts       = []
  for (let k = 0; k <= nn; k++) {
    const up = k % 2 === 0
    pts.push([clamp(x + (k / nn) * w + rng.gauss(0, 0.18 * step) + (up ? -lean / 2 : lean / 2), x, x + w), up ? y + rng.range(0, 0.2) * h : y + rng.range(0.8, 1) * h])
  }
  return [{ pts, o: { end: 'flick', speed: 1.3, wobble: 0.6 } }]
}
function scribble(ink     , x        , y        , w        , h        , o            = {})       {
  put(ink, 'scrib', (r) => scribbleLines(r, x, y, w, h), 'red', o)
}
function burstLines(rng     , cx        , cy        , r        , o                    = {})         {
  const k = o.rays ?? 10
  const a0 = rng.range(0, TAU)
  const out         = []
  for (let i = 0; i < k; i++) {
    const a = a0 + (i / k) * TAU + rng.gauss(0, 0.07)
    const r0 = r * rng.range(0.42, 0.52), r1 = r * (i % 2 ? rng.range(0.78, 0.9) : rng.range(0.98, 1.1))
    out.push({ pts: seg(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0, cx + Math.cos(a) * r1, cy + Math.sin(a) * r1, rng.gauss(0, 0.25), 3), o: { end: 'flick', start: 'soft', wobble: 0.3, speed: 1.2 } })
  }
  return out
}
function burst(ink     , cx        , cy        , r        , o                                = {})       {
  put(ink, 'burst', (rg) => burstLines(rg, cx, cy, r, o), 'redfelt', o)
}
function focusRingLines(rng     , x        , y        , w        , h        , o                = {})         {
  const gap = o.gap ?? 4
  const out         = []
  const rect = (o.shape ?? 'rect') === 'rect'
  const X = x - gap, Y = y - gap, W = w + gap * 2, H = h + gap * 2
  if (rect) {
    const R = (o.r ?? 4) + gap
    out.push(...boxLines(rng.fork('ring'), X, Y, W, H, { corner: R }))
  } else {
    out.push(...loopLines(rng.fork('ring'), x + w / 2, y + h / 2, W / 2, H / 2, { clean: true }))
  }
  if (o.ticks === true) {
    const tr = rng.fork('ticks')
    if (rect) {
      const cs                                          = [[X, Y, -1, -1], [X + W, Y, 1, -1], [X + W, Y + H, 1, 1], [X, Y + H, -1, 1]]
      const inset = ((o.r ?? 4) + gap) * (1 - Math.SQRT1_2)
      for (const [cx, cy, sx, sy] of cs) {
        if (tr() < 0.15) continue
        const a = Math.atan2(sy, sx) + tr.gauss(0, 0.15)
        const r0 = 2 + inset, r1 = r0 + 3 + tr() * 2.5
        out.push({ pts: seg(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0, cx + Math.cos(a) * r1, cy + Math.sin(a) * r1, 0.3, 3), o: { end: 'flick', start: 'soft', wobble: 0.3, width: 0.8 } })
      }
    } else {
      const cx = x + w / 2, cy = y + h / 2
      for (const base of [-0.75 * Math.PI, 0.25 * Math.PI]) {
        const a = base + tr.gauss(0, 0.2)
        const ex = Math.cos(a), ey = Math.sin(a)
        const r0 = Math.hypot(ex * (W / 2), ey * (H / 2)) + 2, r1 = r0 + 3 + tr() * 2.5
        out.push({ pts: seg(cx + ex * r0, cy + ey * r0, cx + ex * r1, cy + ey * r1, 0.3, 3), o: { end: 'flick', start: 'soft', wobble: 0.3, width: 0.8 } })
      }
    }
  }
  return out
}
function focusRing(ink     , x        , y        , w        , h        , o                            = {})       {
  put(ink, 'focus', (r) => focusRingLines(r, x, y, w, h, o), 'focus', o)
}
function dashedBoxLines(rng     , x        , y        , w        , h        , o                                              = {})         {
  const r = Math.min(o.r ?? 4, w / 2, h / 2)
  const cornerPts       = []
  const per = 5
  const arc = (cx        , cy        , a0        )       => {
    for (let i = 0; i <= per; i++) {
      const a = a0 + (i / per) * (Math.PI / 2)
      cornerPts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r])
    }
  }
  if (r < 0.5) cornerPts.push([x, y], [x + w, y], [x + w, y + h], [x, y + h])
  else {
    arc(x + w - r, y + r, -Math.PI / 2)
    arc(x + w - r, y + h - r, 0)
    arc(x + r, y + h - r, Math.PI / 2)
    arc(x + r, y + r, Math.PI)
  }
  const closed = [...cornerPts, cornerPts[0]]
  const cum = [0]
  for (let i = 1; i < closed.length; i++) cum.push(cum[i - 1] + Math.hypot(closed[i][0] - closed[i - 1][0], closed[i][1] - closed[i - 1][1]))
  const per_ = cum[cum.length - 1]
  const at = (d        )     => {
    d = ((d % per_) + per_) % per_
    let i = 1
    while (i < cum.length - 1 && cum[i] < d) i++
    const t = (d - cum[i - 1]) / (cum[i] - cum[i - 1] || 1)
    return [closed[i - 1][0] + (closed[i][0] - closed[i - 1][0]) * t, closed[i - 1][1] + (closed[i][1] - closed[i - 1][1]) * t]
  }
  const dash = o.dash ?? clamp(Math.min(w, h) * 0.3, 5, 9), gap = o.gap ?? dash * 0.55
  const count = Math.max(4, Math.round(per_ / (dash + gap)))
  const step = per_ / count
  const len = step * (dash / (dash + gap))
  const d0 = rng() * step
  const out         = []
  for (let i = 0; i < count; i++) {
    const d = d0 + i * step
    const pts       = []
    for (let k = 0; k <= 4; k++) pts.push(at(d + (len * k) / 4))
    out.push({ pts, o: { ...RULER, simple: true } })
  }
  return out
}
function dashedBox(ink     , x        , y        , w        , h        , o                                                          = {})       {
  const P = pen(o.pen ?? 'pencil')
  const color = o.opts?.color ?? P.color
  const sw = P.W * 0.85 * (o.opts?.width ?? 1) * ink.knobs.width
  let d = ''
  for (const l of dashedBoxLines(ink.next('dash'), x, y, w, h, o)) d += 'M' + l.pts.map((p) => `${n(p[0], 100)} ${n(p[1], 100)}`).join('L')
  ink.flat(P.kind === 'pencil' ? 'pencil' : 'felt', d, color, P.alpha * (o.opts?.alpha ?? 1), { stroke: color, sw, bbox: [x - sw, y - sw, x + w + sw, y + h + sw] })
}
if (typeof chain !== 'undefined') __exp["chain"] = chain;
if (typeof RULER !== 'undefined') __exp["RULER"] = RULER;
if (typeof lineLines !== 'undefined') __exp["lineLines"] = lineLines;
if (typeof line !== 'undefined') __exp["line"] = line;
if (typeof squiggleLines !== 'undefined') __exp["squiggleLines"] = squiggleLines;
if (typeof squiggle !== 'undefined') __exp["squiggle"] = squiggle;
if (typeof underlineLines !== 'undefined') __exp["underlineLines"] = underlineLines;
if (typeof underline !== 'undefined') __exp["underline"] = underline;
if (typeof strikeLines !== 'undefined') __exp["strikeLines"] = strikeLines;
if (typeof strike !== 'undefined') __exp["strike"] = strike;
if (typeof boxLines !== 'undefined') __exp["boxLines"] = boxLines;
if (typeof box !== 'undefined') __exp["box"] = box;
if (typeof loopLines !== 'undefined') __exp["loopLines"] = loopLines;
if (typeof loop !== 'undefined') __exp["loop"] = loop;
if (typeof arrowLines !== 'undefined') __exp["arrowLines"] = arrowLines;
if (typeof arrow !== 'undefined') __exp["arrow"] = arrow;
if (typeof checkLines !== 'undefined') __exp["checkLines"] = checkLines;
if (typeof check !== 'undefined') __exp["check"] = check;
if (typeof crossLines !== 'undefined') __exp["crossLines"] = crossLines;
if (typeof cross !== 'undefined') __exp["cross"] = cross;
if (typeof asteriskLines !== 'undefined') __exp["asteriskLines"] = asteriskLines;
if (typeof asterisk !== 'undefined') __exp["asterisk"] = asterisk;
if (typeof spiralLines !== 'undefined') __exp["spiralLines"] = spiralLines;
if (typeof spiral !== 'undefined') __exp["spiral"] = spiral;
if (typeof starLines !== 'undefined') __exp["starLines"] = starLines;
if (typeof star !== 'undefined') __exp["star"] = star;
if (typeof tallyLines !== 'undefined') __exp["tallyLines"] = tallyLines;
if (typeof tally !== 'undefined') __exp["tally"] = tally;
if (typeof bracketLines !== 'undefined') __exp["bracketLines"] = bracketLines;
if (typeof bracket !== 'undefined') __exp["bracket"] = bracket;
if (typeof cloudLines !== 'undefined') __exp["cloudLines"] = cloudLines;
if (typeof cloud !== 'undefined') __exp["cloud"] = cloud;
if (typeof scribbleLines !== 'undefined') __exp["scribbleLines"] = scribbleLines;
if (typeof scribble !== 'undefined') __exp["scribble"] = scribble;
if (typeof burstLines !== 'undefined') __exp["burstLines"] = burstLines;
if (typeof burst !== 'undefined') __exp["burst"] = burst;
if (typeof focusRingLines !== 'undefined') __exp["focusRingLines"] = focusRingLines;
if (typeof focusRing !== 'undefined') __exp["focusRing"] = focusRing;
if (typeof dashedBoxLines !== 'undefined') __exp["dashedBoxLines"] = dashedBoxLines;
if (typeof dashedBox !== 'undefined') __exp["dashedBox"] = dashedBox;
return __exp;
})();
// === fills.ts ===
__modules["fills"] = (function(){
const __exp = {};
const { clamp } = __modules["rng"];const { noise1 } = __modules["noise"];const { TAU, area, bboxOf, centroid, densifyClosed, offsetPoly, scanSpans, seg, wobblePoly, xform } = __modules["geom"];const { pen: resolvePen } = __modules["pens"];function misreg(poly      , rng     , amt = 3, o                                                  = {})       {
  const ang = (o.bias ?? 0.75) + rng.gauss(0, 0.5)
  const k = amt * rng.range(0.7, 1.15)
  const b = bboxOf(poly)
  const bw = b[2] - b[0], bh = b[3] - b[1]
  const keep = Math.min(1, 120 / Math.max(bw, bh, 1))
  const sc = 1 + rng.gauss(0, 0.012) * keep + (o.grow ?? 0) / Math.max(10, Math.min(bw, bh))
  return xform(poly, {
    dx: Math.cos(ang) * k,
    dy: Math.sin(ang) * k,
    rot: clamp(rng.gauss(0, 0.014), -0.03, 0.03) * (o.tilt ?? 1) * Math.min(1, 40 / Math.max(20, Math.max(bw, bh))),
    sx: sc,
    sy: sc + rng.gauss(0, 0.01) * keep,
  })
}
const defaultMis = (poly      )         => {
  const b = bboxOf(poly)
  return clamp(Math.min(b[2] - b[0], b[3] - b[1]) * 0.11, 1.6, 6)
}
const shiftOf = (from      , to      )         => {
  const a = centroid(from), b = centroid(to)
  return { dx: b[0] - a[0], dy: b[1] - a[1] }
}
function laid(_ink     , poly      , _mis                            , _salt = 'mr')       {
  return poly
}
function rough(poly      , rng     , amt = 0.8, step = 4)       {
  const pts = densifyClosed(poly, step)
  let per = 0
  for (let i = 0; i < pts.length; i++) per += Math.hypot(pts[(i + 1) % pts.length][0] - pts[i][0], pts[(i + 1) % pts.length][1] - pts[i][1])
  const nz = noise1(rng, per + 60, 22), nz2 = noise1(rng, per + 60, 6)
  const sgn = area(pts) >= 0 ? 1 : -1
  let s = 0
  return pts.map((p, i) => {
    const q = pts[(i + 1) % pts.length], r = pts[(i - 1 + pts.length) % pts.length]
    const tx = q[0] - r[0], ty = q[1] - r[1]
    const l = Math.hypot(tx, ty) || 1
    if (i) s += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1])
    const off = amt * (nz(s) * 0.8 + nz2(s) * 0.5)
    return [p[0] + (ty / l) * sgn * off, p[1] - (tx / l) * sgn * off]
  })
}
function solidFill(ink     , poly      , color          , o                                                                          = {})         {
  const rng = ink.next('solid')
  const inner = o.inset ? offsetPoly(poly, -o.inset, 0, 0) : poly
  ink.poly(o.material ?? 'marker', rough(inner, rng, o.rough ?? 0.1, 4), color, o.alpha ?? 0.94)
  return { dx: 0, dy: 0 }
}
function flatFill(ink     , poly      , color          , alpha = 0.5, material           = 'marker')       {
  if (poly.length < 3) return
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const p of poly) {
    if (p[0] < x0) x0 = p[0]
    if (p[0] > x1) x1 = p[0]
    if (p[1] < y0) y0 = p[1]
    if (p[1] > y1) y1 = p[1]
  }
  const d = 'M' + poly.map((p) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`).join('L') + 'Z'
  ink.flat(material, d, color, alpha, { bbox: [x0, y0, x1, y1] })
}
const solidAlpha = (alpha                    , fallback        , passes = 1)         => clamp((alpha ?? fallback) * (passes > 1 ? 1.14 : 1.08), 0.3, 0.96)
const MAX_BAND_POINTS = 72
function bandPoly(a    , b    , width        , rng     , chisel = 0.34, maxPts = MAX_BAND_POINTS)       {
  const dx = b[0] - a[0], dy = b[1] - a[1]
  const L = Math.hypot(dx, dy) || 1
  const ux = dx / L, uy = dy / L, nx = -uy, ny = ux
  const hw = width / 2
  const sk = Math.min(0.45 * L, chisel * width) * (rng() < 0.5 ? 1 : -1)
  const amp = clamp(0.035 * width + 0.0022 * L, 0.12, 0.65)
  const p1 = rng() * TAU, p2 = rng() * TAU, p3 = rng() * TAU, p4 = rng() * TAU
  const cnt = clamp(Math.ceil(L / 4), 3, maxPts)
  const left       = [], right       = []
  for (let i = 0; i <= cnt; i++) {
    const t = i / cnt
    const wl = amp * (Math.sin(5.1 * t + p1) + 0.4 * Math.sin(13.7 * t + p2))
    const wr = amp * (Math.sin(5.1 * t + p3) + 0.4 * Math.sin(13.7 * t + p4))
    const cx = a[0] + dx * t, cy = a[1] + dy * t
    left.push([cx + nx * (hw + wl), cy + ny * (hw + wl)])
    right.push([cx - nx * (hw + wr), cy - ny * (hw + wr)])
  }
  left[0] = [left[0][0] + ux * sk, left[0][1] + uy * sk]
  right[0] = [right[0][0] - ux * sk, right[0][1] - uy * sk]
  left[cnt] = [left[cnt][0] + ux * sk, left[cnt][1] + uy * sk]
  right[cnt] = [right[cnt][0] - ux * sk, right[cnt][1] - uy * sk]
  return left.concat(right.reverse())
}
function bandFill(ink     , poly      , color          , o           = {})         {
  return solidFill(ink, poly, color, { alpha: solidAlpha(o.alpha, 0.85, o.passes ?? 1), material: o.material })
}
function clipFill(ink     , poly      , color          , o           = {})         {
  return solidFill(ink, poly, color, { alpha: solidAlpha(o.alpha, 0.92), rough: Math.min(o.rough ?? 0.3, 0.3), material: o.material, inset: 0 })
}
function blobFill(ink     , poly      , color          , o           = {})         {
  const rng = ink.next('blob')
  const at = laid(ink, poly, o.mis)
  ink.poly(o.material ?? 'marker', rough(at, rng, Math.min(o.rough ?? 0.1, 0.12), 4), color, Math.max(o.alpha ?? 0.9, 0.92))
  return shiftOf(poly, at)
}
function wash(ink     , poly      , color          , o                                                                                           = {})         {
  const rng = ink.next('wash')
  const b = bboxOf(poly)
  const size = Math.max(b[2] - b[0], b[3] - b[1])
  const dn = o.shift ?? 0.007 * size + 0.3
  const P = wobblePoly(densifyClosed(offsetPoly(poly, -(o.inset ?? 0.9), dn * 0.85 * ink.knobs.misreg, dn * ink.knobs.misreg), 4), rng, (o.wobble ?? 0.7) * ink.knobs.wobble, 18)
  ink.poly(o.material ?? 'marker', P, color, o.alpha ?? 0.5)
  return { dx: dn * 0.85 * ink.knobs.misreg, dy: dn * ink.knobs.misreg }
}
function loosen(a    , b    , rng     , over        , under        , cap = 0.3)           {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
  const t     = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]
  const ext = ()         => (rng() < 0.3 ? -rng() * under : rng() * over)
  const e0 = Math.max(ext(), -cap * L), e1 = Math.max(ext(), -cap * L)
  return [[a[0] - t[0] * e0, a[1] - t[1] * e0], [b[0] + t[0] * e1, b[1] + t[1] * e1]]
}
function hatch(ink     , region                                         , o            = {})       {
  const rng = ink.next('hatch')
  const poly       = region.length === 4 && typeof region[0] === 'number'
    ? ((r                                  ) => [[r[0], r[1]], [r[0] + r[2], r[1]], [r[0] + r[2], r[1] + r[3]], [r[0], r[1] + r[3]]]        )(region                                    )
    : (region        )
  const gap = o.gap ?? 4
  const a0 = (o.angle ?? 60) + rng.gauss(0, 1.2)
  const tones = o.tones ?? (o.cross ? 2 : 1)
  const crossOff = typeof o.cross === 'number' ? o.cross : 78
  const passes = [a0, ...(tones >= 2 ? [a0 + crossOff] : []), ...(tones >= 3 ? [a0 + crossOff / 2 + 8] : [])]
  passes.forEach((deg, pi) => {
    const g = gap * (pi ? 1.3 : 1)
    const spans = scanSpans(poly, (deg * Math.PI) / 180, g, rng, { jitter: 0.15, even: false })
    const lines         = []
    let flip = false
    for (const sp of spans) {
      if (o.skip && rng.chance(o.skip)) continue
      let [la, lb] = loosen(sp.a, sp.b, rng, o.over ?? 1.6, o.under ?? 1.4)
      flip = !flip
      if (flip) [la, lb] = [lb, la]
      const mid     = [(la[0] + lb[0]) / 2 + rng.gauss(0, 0.25), (la[1] + lb[1]) / 2 + rng.gauss(0, 0.25)]
      lines.push({ pts: [la, mid, lb], o: { simple: true, end: 'flick', start: rng.chance(0.4) ? 'pool' : 'soft', speed: 1.3, wobble: 0.5, width: (o.width ?? 1) * rng.range(0.85, 1.15), alpha: o.alpha ?? 0.85 } })
    }
    ink.lines(lines, o.pen ?? 'pencil', o.opts)
  })
}
function edgeBand(ink     , x        , y        , w        , h        , side                       , o                                                                                                            = {})       {
  const R = ink.next('edge')
  const thick = o.thick ?? 4
  const gap = o.gap ?? 2.6
  const horiz = side === 'b' || side === 't'
  const len = horiz ? w : h
  const dirSign = side === 'b' || side === 'r' ? 1 : -1
  const inset = o.inset ?? 2
  let t = R.range(0, gap) + inset
  const end = len - inset
  let inCluster = R.int(3, 7), cl = 0
  const lines         = []
  while (t < end) {
    const fade = Math.min(1, t / 9, (len - t) / 9)
    const bell = 0.55 + 0.45 * Math.sin((Math.PI * (cl + 0.5)) / inCluster)
    const L = thick * (0.45 + 0.55 * fade) * bell * R.range(0.65, 1.2)
    const lean = R.range(0.55, 1.2) * L
    let p0    , p1
    if (horiz) {
      const by = side === 'b' ? y + h : y
      const x0 = x + t
      p0 = [x0 + R.gauss(0, 0.3), by - dirSign * R.range(0, 1)]
      p1 = [x0 - lean * 0.7, by + dirSign * L]
    } else {
      const bx = side === 'r' ? x + w : x
      const y0 = y + t
      p0 = [bx - dirSign * R.range(0, 1), y0 + R.gauss(0, 0.3)]
      p1 = [bx + dirSign * L, y0 + lean * 0.7]
    }
    lines.push({ pts: seg(p0[0], p0[1], p1[0], p1[1], R.gauss(0, 0.2), 3), o: { simple: true, start: 'soft', end: 'flick', speed: 1.5, wobble: 0.5, alpha: o.alpha ?? 0.82, width: o.width ?? 0.62 } })
    cl++
    t += gap * R.range(0.75, 1.3)
    if (cl >= inCluster) {
      cl = 0
      inCluster = R.int(3, 7)
      t += gap * R.range(0.8, 2.2)
    }
  }
  ink.lines(lines, o.pen ?? 'ink.fine')
}
function stipple(ink     , x        , y        , w        , h        , count        , o                                              = {})       {
  const R = ink.next('stip')
  const lines         = []
  for (let i = 0; i < count; i++) {
    const px = x + R() * w, py = y + R() * h
    lines.push({ pts: [[px, py], [px + R.range(-0.5, 0.5), py + R.range(0.2, 0.9)]], o: { simple: true, width: R.range(0.8, 1.5), start: 'pool', end: 'pool', wobble: 0, alpha: o.alpha } })
  }
  ink.lines(lines, o.pen ?? 'ink.fine')
}
function contourArcs(ink     , cx        , cy        , rx        , ry        , o                                                                        = {})       {
  const cnt = o.n ?? 4
  const lines         = []
  for (let i = 0; i < cnt; i++) {
    const t = (i + 0.6) / (cnt + 0.2)
    const y = cy - ry + 2 * ry * t
    const half = rx * Math.sqrt(Math.max(0, 1 - Math.pow((y - cy) / ry, 2)))
    const bulge = ry * 0.28 * (1 - t) + 1
    lines.push({ pts: seg(cx - half * 0.92, y, cx + half * 0.92, y, bulge * (o.dir ?? 1), 6), o: { simple: true, width: 0.75, start: 'soft', end: 'flick', speed: 1.3, wobble: 0.5, alpha: o.alpha } })
  }
  ink.lines(lines, o.pen ?? 'ink.fine')
}
function highlight(ink     , x        , y        , w        , h        , o                                                             = {})       {
  const rng = ink.next('hl')
  const cy = y + h / 2
  const x1 = x - (1 + rng() * 3), x2 = x + w + 1 + rng() * 4
  const y1 = cy + rng.gauss(0, 0.04 * h), y2 = cy + rng.gauss(0, 0.05 * h) - 0.004 * w
  const mid     = [(x1 + x2) / 2, (y1 + y2) / 2 + rng.gauss(0, 0.04 * h)]
  const P = resolvePen(o.pen ?? 'hi')
  ink.stroke([[x1, y1], mid, [x2, y2]], P, { width: (h * (o.k ?? 0.86)) / P.W, end: rng() < 0.5 ? 'flick' : 'pool', start: 'pool', wobble: 0.6, ...o.opts })
}
function polyFill(ink     , poly      , color          , o               = {})         {
  return solidFill(ink, poly, color, { alpha: clamp((o.alpha ?? 0.5) * 1.8, 0.3, 0.96) })
}
function sweepFill(ink     , x        , y        , w        , h        , color          , o                                                                          = {})         {
  return solidFill(ink, [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], color, { alpha: clamp((o.alpha ?? 0.48) * 1.9, 0.3, 0.96) })
}
if (typeof misreg !== 'undefined') __exp["misreg"] = misreg;
if (typeof defaultMis !== 'undefined') __exp["defaultMis"] = defaultMis;
if (typeof rough !== 'undefined') __exp["rough"] = rough;
if (typeof solidFill !== 'undefined') __exp["solidFill"] = solidFill;
if (typeof flatFill !== 'undefined') __exp["flatFill"] = flatFill;
if (typeof bandPoly !== 'undefined') __exp["bandPoly"] = bandPoly;
if (typeof bandFill !== 'undefined') __exp["bandFill"] = bandFill;
if (typeof clipFill !== 'undefined') __exp["clipFill"] = clipFill;
if (typeof blobFill !== 'undefined') __exp["blobFill"] = blobFill;
if (typeof wash !== 'undefined') __exp["wash"] = wash;
if (typeof hatch !== 'undefined') __exp["hatch"] = hatch;
if (typeof edgeBand !== 'undefined') __exp["edgeBand"] = edgeBand;
if (typeof stipple !== 'undefined') __exp["stipple"] = stipple;
if (typeof contourArcs !== 'undefined') __exp["contourArcs"] = contourArcs;
if (typeof highlight !== 'undefined') __exp["highlight"] = highlight;
if (typeof polyFill !== 'undefined') __exp["polyFill"] = polyFill;
if (typeof sweepFill !== 'undefined') __exp["sweepFill"] = sweepFill;
return __exp;
})();
global.LooseleafInkCore = Object.assign(
  {},
  __modules['rng'],
  __modules['geom'],
  __modules['pens'],
  __modules['builder'],
  __modules['shapes'],
  __modules['fills']
);
})(typeof window !== 'undefined' ? window : globalThis);
