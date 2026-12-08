// Vector files read into a drawing: lines in mm, X right and Y up, the
// drawing's lower left corner at 0, 0.
//   { paths: [{ pts: [[x, y], ...], closed }], size: [w, h], notes: [], unitless }
// SVG (shapes, paths, groups, transforms, <use>) and ASCII DXF (lines,
// polylines with bulges, circles, arcs, ellipses, splines, block inserts).
// Curves become short straight moves, no further than TOL from the curve.

const TOL = 0.01; // mm
const MAX_POINTS = 2e6;

export function drawingFromFile(bytes, name = '') {
  const kind = /\.svg$/i.test(name) ? 'svg' : /\.dxf$/i.test(name) ? 'dxf' : null;
  if (!kind) return null;
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (kind === 'dxf' && new TextDecoder('latin1').decode(u8.subarray(0, 22)).startsWith('AutoCAD Binary DXF')) throw new Error('This is a binary DXF. Save it again as an ASCII (text) DXF.');
  const text = new TextDecoder().decode(u8);
  const d = kind === 'svg' ? readSvg(text) : readDxf(text);
  return { ...finish(d.paths, kind), notes: d.notes, unitless: !!d.unitless, kind };
}

// ---------- shared geometry ----------

// 2D affine [a, b, c, d, e, f]: x' = a x + c y + e, y' = b x + d y + f
const ID = [1, 0, 0, 1, 0, 0];
const mulT = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
// How much a transform can stretch a length
const stretch = (m) => Math.max(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3]), 1e-9);

// Points of an ellipse's arc from angle a0 to a1 (radians, either way),
// turned by `rot`, in the caller's coordinates; `scale` is what one of its
// units is in mm.
function arcPoints(cx, cy, rx, ry, rot, a0, a1, scale = 1) {
  const r = Math.max(rx, ry) * scale;
  const step = r > TOL ? 2 * Math.acos(Math.max(-1, 1 - TOL / r)) : Math.PI / 2;
  const n = Math.max(2, Math.min(720, Math.ceil(Math.abs(a1 - a0) / step)));
  const c = Math.cos(rot), s = Math.sin(rot), out = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n, x = rx * Math.cos(a), y = ry * Math.sin(a);
    out.push([cx + x * c - y * s, cy + x * s + y * c]);
  }
  return out;
}

// A cubic Bezier's points after its start, in mm (the points are in mm)
function cubicPoints(p0, p1, p2, p3) {
  const dd = Math.max(Math.hypot(p0[0] - 2 * p1[0] + p2[0], p0[1] - 2 * p1[1] + p2[1]), Math.hypot(p1[0] - 2 * p2[0] + p3[0], p1[1] - 2 * p2[1] + p3[1]));
  const n = Math.max(1, Math.min(400, Math.ceil(Math.sqrt((0.75 * dd) / TOL))));
  const out = [];
  for (let i = 1; i <= n; i++) {
    const t = i / n, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    out.push([a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]]);
  }
  return out;
}

// Points a line can lose without moving more than tol (Douglas-Peucker)
function thin(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop();
    const [ax, ay] = pts[i], [bx, by] = pts[j];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
    let far = -1, most = tol;
    for (let k = i + 1; k < j; k++) {
      const d = len > 1e-12 ? Math.abs((pts[k][0] - ax) * dy - (pts[k][1] - ay) * dx) / len : Math.hypot(pts[k][0] - ax, pts[k][1] - ay);
      if (d > most) { most = d; far = k; }
    }
    if (far > 0) { keep[far] = 1; stack.push([i, far], [far, j]); }
  }
  return pts.filter((_, k) => keep[k]);
}

const JOIN = 0.02; // mm: ends this close are the same point
const near = (a, b, tol = JOIN) => Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol;

// Lines that meet end to end become one, so the tool doesn't lift between
// them (a DXF outline is often loose segments).
export function joinPaths(paths) {
  const open = paths.filter((p) => !p.closed), out = paths.filter((p) => p.closed);
  const cell = (v) => Math.round(v / (JOIN * 4));
  const ends = new Map();
  const put = (pt, i) => { const k = `${cell(pt[0])},${cell(pt[1])}`; (ends.get(k) || ends.set(k, []).get(k)).push(i); };
  open.forEach((p, i) => { put(p.pts[0], i); put(p.pts[p.pts.length - 1], i); });
  const used = new Uint8Array(open.length);
  // An unused line with an end at pt: [index, whether it starts there]
  const find = (pt) => {
    const cx = cell(pt[0]), cy = cell(pt[1]);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const i of ends.get(`${cx + dx},${cy + dy}`) || []) {
        if (used[i]) continue;
        const q = open[i].pts;
        if (near(q[0], pt)) return [i, true];
        if (near(q[q.length - 1], pt)) return [i, false];
      }
    }
    return null;
  };
  for (let i = 0; i < open.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    let pts = open[i].pts.slice();
    for (let side = 0; side < 2; side++) {
      for (let m; !near(pts[0], pts[pts.length - 1]) || pts.length < 3;) {
        m = find(pts[pts.length - 1]);
        if (!m) break;
        used[m[0]] = 1;
        const add = m[1] ? open[m[0]].pts : open[m[0]].pts.slice().reverse();
        pts = pts.concat(add.slice(1));
      }
      pts.reverse(); // then the other end
    }
    const closed = pts.length > 3 && near(pts[0], pts[pts.length - 1]);
    out.push({ pts: closed ? pts.slice(0, -1) : pts, closed });
  }
  return out;
}

// Cleans the lines, joins them and moves the drawing's corner to 0, 0
function finish(raw, kind) {
  let paths = [];
  let count = 0;
  for (const p of raw) {
    let pts = p.pts.filter((q) => Number.isFinite(q[0]) && Number.isFinite(q[1]));
    pts = pts.filter((q, i) => i === 0 || !near(q, pts[i - 1], 1e-6));
    let closed = !!p.closed;
    if (pts.length > 2 && near(pts[0], pts[pts.length - 1], 1e-6)) { pts.pop(); closed = true; }
    if (pts.length < 2) continue;
    if (closed && pts.length < 3) closed = false;
    pts = closed ? thin([...pts, pts[0]], TOL / 2).slice(0, -1) : thin(pts, TOL / 2);
    if (pts.length < 2) continue;
    count += pts.length;
    if (count > MAX_POINTS) throw new Error('This drawing has too much detail for ncCAM. Simplify it and export it again.');
    paths.push({ pts, closed });
  }
  if (!paths.length) throw new Error(`This ${kind.toUpperCase()} file has no lines to trace${kind === 'svg' ? ' (text and pictures must be converted to paths first)' : ''}.`);
  paths = joinPaths(paths);
  return placeDrawing({ paths }, [1, 0, 0, 1]);
}

// The drawing through a 2x2 [a, b, c, d] (x' = a x + b y, y' = c x + d y),
// its corner back at 0, 0
export function placeDrawing(drawing, m = [1, 0, 0, 1]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const moved = drawing.paths.map((p) => ({
    closed: p.closed,
    pts: p.pts.map(([x, y]) => {
      const X = m[0] * x + m[1] * y, Y = m[2] * x + m[3] * y;
      if (X < minX) minX = X; if (X > maxX) maxX = X;
      if (Y < minY) minY = Y; if (Y > maxY) maxY = Y;
      return [X, Y];
    }),
  }));
  for (const p of moved) for (const q of p.pts) { q[0] -= minX; q[1] -= minY; }
  return { ...drawing, paths: moved, size: [maxX - minX, maxY - minY] };
}

// A thin board the drawing's size, for the 3D view (the lines go on top)
export function sheetMesh(w, d, t) {
  const positions = new Float32Array([0, 0, 0, w, 0, 0, w, d, 0, 0, d, 0, 0, 0, t, w, 0, t, w, d, t, 0, d, t]);
  const indices = new Uint32Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]);
  return { positions, indices };
}

// ---------- SVG ----------

const SVG_UNITS = { px: 25.4 / 96, mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6, q: 0.25 };
// Not drawn where they stand (or not lines at all)
const SVG_SKIP = new Set(['defs', 'clippath', 'mask', 'pattern', 'marker', 'symbol', 'metadata', 'style', 'script', 'title', 'desc', 'filter', 'lineargradient', 'radialgradient', 'foreignobject', 'switch']);

function xmlTree(text) {
  const clean = text.replace(/<!--[\s\S]*?-->/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '').replace(/<\?[\s\S]*?\?>/g, '').replace(/<!DOCTYPE[^>[]*(\[[\s\S]*?\])?[^>]*>/gi, '');
  const root = { tag: '#root', attrs: {}, children: [] };
  const stack = [root];
  const re = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  for (let m; (m = re.exec(clean));) {
    const tag = m[2].replace(/^svg:/, '').toLowerCase();
    if (m[1]) {
      for (let i = stack.length - 1; i > 0; i--) if (stack[i].tag === tag) { stack.length = i; break; }
      continue;
    }
    const attrs = {};
    for (const a of m[3].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1].toLowerCase()] = a[2] ?? a[3];
    const node = { tag, attrs, children: [] };
    stack[stack.length - 1].children.push(node);
    if (!m[4]) stack.push(node);
  }
  return root;
}

const numbers = (s) => (String(s || '').match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || []).map(Number);

function svgLength(s, fallback = 0) {
  const m = String(s ?? '').trim().match(/^([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)\s*([a-zA-Z%]*)$/);
  if (!m) return fallback;
  if (m[2] === '%') return fallback;
  // em and ex have no size without a font: taken as px
  return Number(m[1]) * ((SVG_UNITS[m[2].toLowerCase()] ?? SVG_UNITS.px) / SVG_UNITS.px);
}

function svgTransform(s) {
  let m = ID;
  for (const t of String(s || '').matchAll(/(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/gi)) {
    const v = numbers(t[2]);
    let n = ID;
    switch (t[1].toLowerCase()) {
      case 'matrix': if (v.length >= 6) n = v.slice(0, 6); break;
      case 'translate': n = [1, 0, 0, 1, v[0] || 0, v[1] || 0]; break;
      case 'scale': n = [v[0] ?? 1, 0, 0, v[1] ?? v[0] ?? 1, 0, 0]; break;
      case 'rotate': {
        const a = ((v[0] || 0) * Math.PI) / 180, c = Math.cos(a), s2 = Math.sin(a), cx = v[1] || 0, cy = v[2] || 0;
        n = [c, s2, -s2, c, cx - c * cx + s2 * cy, cy - s2 * cx - c * cy];
        break;
      }
      case 'skewx': n = [1, 0, Math.tan(((v[0] || 0) * Math.PI) / 180), 1, 0, 0]; break;
      case 'skewy': n = [1, Math.tan(((v[0] || 0) * Math.PI) / 180), 0, 1, 0, 0]; break;
    }
    m = mulT(m, n);
  }
  return m;
}

const hidden = (a) => a.display === 'none' || a.visibility === 'hidden' || /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)/.test(a.style || '');

// One path's `d` as lines, in mm (m: user units to mm)
function svgPath(d, m, out) {
  const s = String(d || '');
  let i = 0;
  const ws = () => { while (i < s.length && /[\s,]/.test(s[i])) i++; };
  const num = () => {
    ws();
    const r = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(s.slice(i, i + 40));
    if (!r) return NaN;
    i += r[0].length;
    return Number(r[0]);
  };
  // An arc's flags are single digits that may run into the next number
  const flag = () => { ws(); const c = s[i]; if (c === '0' || c === '1') { i++; return c === '1'; } return NaN; };
  const k = stretch(m);
  let cur = null, x = 0, y = 0, sx = 0, sy = 0, cmd = '', lx = 0, ly = 0, last = '';
  const start = () => { if (cur && cur.pts.length > 1) out.push(cur); cur = { pts: [apply(m, x, y)], closed: false }; };
  const to = (nx, ny) => { if (!cur) start(); cur.pts.push(apply(m, nx, ny)); x = nx; y = ny; };
  for (let guard = 0; guard < 1e7; guard++) {
    ws();
    if (i >= s.length) break;
    if (/[A-Za-z]/.test(s[i])) cmd = s[i++];
    else if (!cmd) break;
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
    const ox = rel ? x : 0, oy = rel ? y : 0;
    if (C === 'Z') {
      if (cur) { cur.closed = true; if (cur.pts.length > 1) out.push(cur); cur = null; }
      x = sx; y = sy; last = 'Z'; cmd = '';
      continue;
    }
    if (C === 'M') {
      const nx = num() + ox, ny = num() + oy;
      if (!Number.isFinite(nx + ny)) break;
      x = sx = nx; y = sy = ny;
      start();
      cmd = rel ? 'l' : 'L'; last = 'M';
      continue;
    }
    if (!cur) start(); // after a Z the next segment starts where it closed
    if (C === 'L') { const nx = num() + ox, ny = num() + oy; if (!Number.isFinite(nx + ny)) break; to(nx, ny); }
    else if (C === 'H') { const nx = num() + ox; if (!Number.isFinite(nx)) break; to(nx, y); }
    else if (C === 'V') { const ny = num() + oy; if (!Number.isFinite(ny)) break; to(x, ny); }
    else if (C === 'C' || C === 'S' || C === 'Q' || C === 'T') {
      let x1, y1, x2, y2;
      if (C === 'C') { x1 = num() + ox; y1 = num() + oy; x2 = num() + ox; y2 = num() + oy; }
      else if (C === 'S') { [x1, y1] = last === 'C' ? [2 * x - lx, 2 * y - ly] : [x, y]; x2 = num() + ox; y2 = num() + oy; }
      else if (C === 'Q') { x1 = num() + ox; y1 = num() + oy; }
      else [x1, y1] = last === 'Q' ? [2 * x - lx, 2 * y - ly] : [x, y];
      const nx = num() + ox, ny = num() + oy;
      if (!Number.isFinite(nx + ny + x1 + y1)) break;
      let c1, c2;
      if (C === 'C' || C === 'S') { c1 = [x1, y1]; c2 = [x2, y2]; lx = x2; ly = y2; }
      else { c1 = [x + (2 / 3) * (x1 - x), y + (2 / 3) * (y1 - y)]; c2 = [nx + (2 / 3) * (x1 - nx), ny + (2 / 3) * (y1 - ny)]; lx = x1; ly = y1; }
      if (!Number.isFinite(c2[0] + c2[1])) break;
      cur.pts.push(...cubicPoints(apply(m, x, y), apply(m, c1[0], c1[1]), apply(m, c2[0], c2[1]), apply(m, nx, ny)));
      x = nx; y = ny;
    } else if (C === 'A') {
      let rx = Math.abs(num()), ry = Math.abs(num());
      const phi = (num() * Math.PI) / 180, large = flag(), sweep = flag(), nx = num() + ox, ny = num() + oy;
      if (!Number.isFinite(rx + ry + phi + nx + ny) || large !== !!large || sweep !== !!sweep) break;
      if (rx < 1e-12 || ry < 1e-12) to(nx, ny);
      else if (Math.abs(nx - x) > 1e-12 || Math.abs(ny - y) > 1e-12) {
        // Endpoints to centre (the SVG spec's own conversion)
        const c = Math.cos(phi), sn = Math.sin(phi);
        const dx = (x - nx) / 2, dy = (y - ny) / 2, xp = c * dx + sn * dy, yp = -sn * dx + c * dy;
        const lam = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);
        if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
        const q = Math.max(0, rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp) / (rx * rx * yp * yp + ry * ry * xp * xp);
        const f = (large === sweep ? -1 : 1) * Math.sqrt(q);
        const cxp = (f * rx * yp) / ry, cyp = (-f * ry * xp) / rx;
        const cx = c * cxp - sn * cyp + (x + nx) / 2, cy = sn * cxp + c * cyp + (y + ny) / 2;
        const a0 = Math.atan2((yp - cyp) / ry, (xp - cxp) / rx);
        let da = Math.atan2((-yp - cyp) / ry, (-xp - cxp) / rx) - a0;
        if (sweep && da < 0) da += 2 * Math.PI;
        if (!sweep && da > 0) da -= 2 * Math.PI;
        const pts = arcPoints(cx, cy, rx, ry, phi, a0, a0 + da, k).slice(1);
        pts[pts.length - 1] = [nx, ny];
        for (const p of pts) cur.pts.push(apply(m, p[0], p[1]));
        x = nx; y = ny;
      }
    } else break; // not a path command: stop with what was read
    last = C;
  }
  if (cur && cur.pts.length > 1) out.push(cur);
}

function readSvg(text) {
  const tree = xmlTree(text);
  const svg = (function find(n) { if (n.tag === 'svg') return n; for (const c of n.children) { const r = find(c); if (r) return r; } return null; })(tree);
  if (!svg) throw new Error('This isn’t an SVG file ncCAM can read.');
  const ids = new Map();
  (function index(n) { if (n.attrs.id) ids.set(n.attrs.id, n); n.children.forEach(index); })(tree);

  // The page: user units to mm. Width and height give the real size of the
  // viewBox; without them a unit is a CSS pixel (1/96 in).
  const vb = numbers(svg.attrs.viewbox);
  const w = svgLength(svg.attrs.width, NaN), h = svgLength(svg.attrs.height, NaN);
  let kx = SVG_UNITS.px, ky = SVG_UNITS.px, tx = 0, ty = 0;
  if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
    if (w > 0) kx = (w * SVG_UNITS.px) / vb[2];
    if (h > 0) ky = (h * SVG_UNITS.px) / vb[3];
    if (w > 0 && !(h > 0)) ky = kx;
    if (h > 0 && !(w > 0)) kx = ky;
    tx = -vb[0]; ty = -vb[1];
  }
  // Y down in the file, up on the machine
  const page = mulT([kx, 0, 0, -ky, 0, 0], [1, 0, 0, 1, tx, ty]);

  const paths = [], notes = new Set();
  const shape = (pts, closed, m) => paths.push({ pts: pts.map(([x, y]) => apply(m, x, y)), closed });
  const walk = (n, m, depth, viaUse = false) => {
    if (depth > 24 || hidden(n.attrs)) return;
    if (n.tag === 'text') { notes.add('Text isn’t traced: convert it to paths (outlines) in your drawing program and export again.'); return; }
    if (n.tag === 'image') { notes.add('Pictures inside the SVG aren’t traced, only its lines.'); return; }
    if (SVG_SKIP.has(n.tag) && !(viaUse && n.tag === 'symbol')) return;
    if (n !== svg || viaUse) m = mulT(m, svgTransform(n.attrs.transform));
    const a = n.attrs, L = (k) => svgLength(a[k], 0), k = stretch(m);
    switch (n.tag) {
      case 'path': svgPath(a.d, m, paths); break;
      case 'line': shape([[L('x1'), L('y1')], [L('x2'), L('y2')]], false, m); break;
      case 'polyline': case 'polygon': {
        const v = numbers(a.points), pts = [];
        for (let i = 0; i + 1 < v.length; i += 2) pts.push([v[i], v[i + 1]]);
        if (pts.length > 1) shape(pts, n.tag === 'polygon', m);
        break;
      }
      case 'circle': case 'ellipse': {
        const rx = n.tag === 'circle' ? L('r') : L('rx'), ry = n.tag === 'circle' ? rx : L('ry');
        if (rx > 0 && ry > 0) shape(arcPoints(L('cx'), L('cy'), rx, ry, 0, 0, 2 * Math.PI, k).slice(0, -1), true, m);
        break;
      }
      case 'rect': {
        const x = L('x'), y = L('y'), rw = L('width'), rh = L('height');
        if (!(rw > 0 && rh > 0)) break;
        let rx = a.rx != null ? L('rx') : a.ry != null ? L('ry') : 0, ry = a.ry != null ? L('ry') : rx;
        rx = Math.min(rx, rw / 2); ry = Math.min(ry, rh / 2);
        if (!(rx > 0 && ry > 0)) { shape([[x, y], [x + rw, y], [x + rw, y + rh], [x, y + rh]], true, m); break; }
        const q = Math.PI / 2;
        shape([
          ...arcPoints(x + rw - rx, y + ry, rx, ry, 0, -q, 0, k), ...arcPoints(x + rw - rx, y + rh - ry, rx, ry, 0, 0, q, k),
          ...arcPoints(x + rx, y + rh - ry, rx, ry, 0, q, 2 * q, k), ...arcPoints(x + rx, y + ry, rx, ry, 0, 2 * q, 3 * q, k),
        ], true, m);
        break;
      }
      case 'use': {
        const ref = ids.get(String(a.href ?? a['xlink:href'] ?? '').replace(/^#/, ''));
        if (ref) walk(ref, mulT(m, [1, 0, 0, 1, L('x'), L('y')]), depth + 1, true);
        break;
      }
      default: for (const c of n.children) walk(c, m, depth + 1);
    }
  };
  walk(svg, page, 0);
  return { paths, notes: [...notes] };
}

// ---------- DXF ----------

// $INSUNITS to mm
const DXF_UNITS = { 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000, 8: 25.4e-6, 9: 0.0254, 10: 914.4, 13: 0.001, 14: 100 };

function readDxf(text) {
  const lines = text.split(/\r\n|\r|\n/);
  const pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = parseInt(lines[i], 10);
    if (!Number.isFinite(code)) throw new Error('This isn’t a DXF file ncCAM can read (save it as an ASCII DXF).');
    pairs.push([code, lines[i + 1].trim()]);
  }
  // Records: everything from one code 0 to the next
  const recs = [];
  for (const [code, value] of pairs) {
    if (code === 0) recs.push({ type: value.toUpperCase(), g: [] });
    else if (recs.length) recs[recs.length - 1].g.push([code, value]);
  }
  const get = (r, code, fallback = 0) => { const p = r.g.find((x) => x[0] === code); const v = p ? Number(p[1]) : NaN; return Number.isFinite(v) ? v : fallback; };
  const str = (r, code) => r.g.find((x) => x[0] === code)?.[1] ?? '';
  const all = (r, code) => r.g.filter((x) => x[0] === code).map((x) => Number(x[1]));

  let section = '', unit = null, block = null, poly = null, wantUnit = false;
  const blocks = new Map(), top = [];
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i];
    if (r.type === 'SECTION') {
      section = str(r, 2).toUpperCase();
      // Header variables: a code 9 name, then its value
      let name = '';
      if (section === 'HEADER') for (const [code, value] of r.g) {
        if (code === 9) name = value.toUpperCase();
        else if (name === '$INSUNITS' && code === 70) { unit = DXF_UNITS[parseInt(value, 10)] ?? null; wantUnit = true; }
      }
      continue;
    }
    if (r.type === 'ENDSEC') { section = ''; continue; }
    if (section === 'BLOCKS') {
      if (r.type === 'BLOCK') { block = { base: [get(r, 10), get(r, 20)], ents: [] }; blocks.set(str(r, 2), block); continue; }
      if (r.type === 'ENDBLK') { block = null; continue; }
    } else if (section !== 'ENTITIES') continue;
    const list = section === 'BLOCKS' ? block?.ents : top;
    if (!list) continue;
    // An old-style polyline is a POLYLINE, its VERTEX records, then SEQEND
    if (r.type === 'POLYLINE') { poly = { type: 'POLYLINE', g: r.g, verts: [] }; list.push(poly); continue; }
    if (r.type === 'VERTEX') { if (poly) poly.verts.push(r); continue; }
    if (r.type === 'SEQEND') { poly = null; continue; }
    poly = null;
    list.push(r);
  }

  const paths = [], notes = new Set();
  // From p to q with a bulge (tan of a quarter of the arc's angle; + is
  // counter-clockwise): the points after p
  const bulgeTo = (p, q, b, k) => {
    const chord = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (!b || chord < 1e-12) return [q];
    const theta = 4 * Math.atan(b), r = chord / (2 * Math.sin(Math.abs(theta) / 2));
    const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
    const h = r * Math.cos(theta / 2) * Math.sign(b);
    const cx = mx - ((q[1] - p[1]) / chord) * h, cy = my + ((q[0] - p[0]) / chord) * h;
    const a0 = Math.atan2(p[1] - cy, p[0] - cx);
    const pts = arcPoints(cx, cy, r, r, 0, a0, a0 + theta, k).slice(1);
    pts[pts.length - 1] = q;
    return pts;
  };
  const polyline = (verts, closed, m, k) => {
    if (verts.length < 2) return;
    const pts = [[verts[0].x, verts[0].y]];
    const n = closed ? verts.length : verts.length - 1;
    for (let i = 0; i < n; i++) {
      const a = verts[i], b = verts[(i + 1) % verts.length];
      pts.push(...bulgeTo([a.x, a.y], [b.x, b.y], a.bulge, k));
    }
    if (closed) pts.pop();
    paths.push({ pts: pts.map(([x, y]) => apply(m, x, y)), closed });
  };
  // A spline's points: its NURBS curve, or straight through its fit points
  const spline = (r) => {
    const deg = Math.max(1, get(r, 71, 3)), knots = all(r, 40), xs = all(r, 10), ys = all(r, 20), ws = all(r, 41);
    const n = Math.min(xs.length, ys.length);
    if (n < 2 || knots.length < n + deg + 1) {
      const fx = all(r, 11), fy = all(r, 21);
      return fx.length > 1 ? fx.map((x, i) => [x, fy[i]]) : xs.map((x, i) => [x, ys[i]]);
    }
    const at = (u) => {
      let s = deg;
      while (s < n - 1 && u >= knots[s + 1]) s++;
      const d = [];
      for (let j = 0; j <= deg; j++) { const i = s - deg + j, w = ws[i] > 0 ? ws[i] : 1; d.push([xs[i] * w, ys[i] * w, w]); }
      for (let lvl = 1; lvl <= deg; lvl++) for (let j = deg; j >= lvl; j--) {
        const i = s - deg + j, den = knots[i + deg - lvl + 1] - knots[i], a = den > 1e-12 ? (u - knots[i]) / den : 0;
        d[j] = [d[j - 1][0] * (1 - a) + d[j][0] * a, d[j - 1][1] * (1 - a) + d[j][1] * a, d[j - 1][2] * (1 - a) + d[j][2] * a];
      }
      return [d[deg][0] / d[deg][2], d[deg][1] / d[deg][2]];
    };
    const pts = [], u0 = knots[deg], u1 = knots[n];
    for (let s = deg; s < n; s++) {
      const a = knots[s], b = knots[s + 1];
      if (b - a < 1e-12) continue;
      for (let i = 0; i < 24; i++) pts.push(at(a + ((b - a) * i) / 24));
    }
    pts.push(at(u1 - (u1 - u0) * 1e-12));
    return pts;
  };

  const draw = (ents, m, depth) => {
    const k = stretch(m);
    for (const r of ents) {
      if (get(r, 67) === 1) continue; // paper space: the sheet's frame and title block
      // Drawn on a plane facing down: its X is mirrored
      const flip = get(r, 230, 1) < 0 ? mulT(m, [-1, 0, 0, 1, 0, 0]) : m;
      switch (r.type) {
        case 'LINE': paths.push({ pts: [apply(m, get(r, 10), get(r, 20)), apply(m, get(r, 11), get(r, 21))], closed: false }); break;
        case 'CIRCLE': { const rad = get(r, 40); if (rad > 0) paths.push({ pts: arcPoints(get(r, 10), get(r, 20), rad, rad, 0, 0, 2 * Math.PI, k).slice(0, -1).map(([x, y]) => apply(flip, x, y)), closed: true }); break; }
        case 'ARC': {
          const rad = get(r, 40), a0 = (get(r, 50) * Math.PI) / 180;
          let a1 = (get(r, 51, 360) * Math.PI) / 180;
          while (a1 <= a0 + 1e-12) a1 += 2 * Math.PI;
          if (rad > 0) paths.push({ pts: arcPoints(get(r, 10), get(r, 20), rad, rad, 0, a0, a1, k).map(([x, y]) => apply(flip, x, y)), closed: false });
          break;
        }
        case 'ELLIPSE': {
          const mx = get(r, 11), my = get(r, 21), rx = Math.hypot(mx, my), ry = rx * get(r, 40, 1), a0 = get(r, 41, 0);
          let a1 = get(r, 42, 2 * Math.PI);
          while (a1 <= a0 + 1e-12) a1 += 2 * Math.PI;
          if (!(rx > 0 && ry > 0)) break;
          const full = a1 - a0 > 2 * Math.PI - 1e-6;
          const pts = arcPoints(get(r, 10), get(r, 20), rx, ry, Math.atan2(my, mx), a0, a1, k);
          paths.push({ pts: (full ? pts.slice(0, -1) : pts).map(([x, y]) => apply(m, x, y)), closed: full });
          break;
        }
        case 'LWPOLYLINE': {
          const verts = [];
          for (const [code, value] of r.g) {
            if (code === 10) verts.push({ x: Number(value), y: 0, bulge: 0 });
            else if (code === 20 && verts.length) verts[verts.length - 1].y = Number(value);
            else if (code === 42 && verts.length) verts[verts.length - 1].bulge = Number(value);
          }
          polyline(verts, (get(r, 70) & 1) === 1, flip, k);
          break;
        }
        case 'POLYLINE': {
          if (get(r, 70) & 64) break; // a polyface mesh: not lines
          polyline(r.verts.map((v) => ({ x: get(v, 10), y: get(v, 20), bulge: get(v, 42) })), (get(r, 70) & 1) === 1, flip, k);
          break;
        }
        case 'SPLINE': { const pts = spline(r); if (pts.length > 1) paths.push({ pts: pts.map(([x, y]) => apply(m, x, y)), closed: (get(r, 70) & 1) === 1 }); break; }
        case 'INSERT': {
          const b = blocks.get(str(r, 2));
          if (!b || depth > 16) break;
          const a = (get(r, 50) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), sx = get(r, 41, 1) || 1, sy = get(r, 42, 1) || 1;
          const place = mulT(mulT(flip, [c * sx, s * sx, -s * sy, c * sy, get(r, 10), get(r, 20)]), [1, 0, 0, 1, -b.base[0], -b.base[1]]);
          draw(b.ents, place, depth + 1);
          break;
        }
        case 'TEXT': case 'MTEXT': notes.add('Text isn’t traced: explode it to lines in your drawing program and export again.'); break;
        default: break; // points, hatches, dimensions, pictures: nothing to trace
      }
    }
  };
  draw(top, [unit || 1, 0, 0, unit || 1, 0, 0], 0);
  return { paths, notes: [...notes], unitless: !wantUnit || !unit };
}
