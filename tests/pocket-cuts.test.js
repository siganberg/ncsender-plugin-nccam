import test from 'node:test';
import assert from 'node:assert/strict';
import { Earcut } from 'three/src/extras/Earcut.js';
import * as N from '../src/core/index.js';
import { LIBRARY } from './helpers.js';

// How far below what is already cut there each feed move across x = 45 goes (the neck's middle), deepest first
function neckBite(op, top) {
  let low = top, worst = 0, a = null;
  for (const m of op.moves) {
    if (a && !m.r && (a.x - 45) * (m.x - 45) <= 0 && Math.abs(m.x - a.x) > 1e-6) { worst = Math.max(worst, low - m.z); low = Math.min(low, m.z); }
    a = m;
  }
  assert.ok(low < top - 11, 'the neck is cut to the floor');
  return worst;
}

// A plate with one pocket (and islands standing in it to the top), as a mesh
function pocketPlate([w, d, h], pocket, islands, floor) {
  const pos = [], idx = [], ids = new Map();
  const v = ([x, y], z) => { const k = `${x.toFixed(5)},${y.toFixed(5)},${z}`; if (!ids.has(k)) { ids.set(k, pos.length / 3); pos.push(x, y, z); } return ids.get(k); };
  const flat = (outer, holes, z, up) => {
    const pts = [...outer, ...holes.flat()], starts = holes.map((_, i) => outer.length + holes.slice(0, i).flat().length), t = Earcut.triangulate(pts.flat(), starts, 2);
    for (let i = 0; i < t.length; i += 3) {
      const a = pts[t[i]]; let b = pts[t[i + 1]], c = pts[t[i + 2]];
      if ((((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) > 0) !== up) [b, c] = [c, b];
      idx.push(v(a, z), v(b, z), v(c, z));
    }
  };
  const walls = (loop, lo, hi, solidInside) => {
    const l = (N.clip.loopArea(loop) > 0) === solidInside ? loop : loop.slice().reverse();
    l.forEach((a, i) => { const b = l[(i + 1) % l.length]; idx.push(v(a, lo), v(b, lo), v(b, hi), v(a, lo), v(b, hi), v(a, hi)); });
  };
  const plate = [[0, 0], [w, 0], [w, d], [0, d]];
  flat(plate, [], 0, false); walls(plate, 0, h, true); flat(plate, [pocket], h, true); walls(pocket, floor, h, false); flat(pocket, islands, floor, true);
  for (const l of islands) { walls(l, floor, h, true); flat(l, [], h, true); }
  return N.orient({ positions: Float64Array.from(pos), indices: Uint32Array.from(idx), faces: [], solids: 1, names: [] }, 'top');
}

test('a pocket\'s neck barely wider than the bit is cleared in step-downs, not by the finishing pass at full depth', () => {
  const tools = N.normalizeTools(LIBRARY);
  for (const finish of ['balanced', 'smooth']) for (const w of [6.45, 6.6]) {
    const bell = [[10, 10], [30, 10], [30, 20 - w / 2], [60, 20 - w / 2], [60, 10], [80, 10], [80, 30], [60, 30], [60, 20 + w / 2], [30, 20 + w / 2], [30, 30], [10, 30]];
    const mesh = pocketPlate([90, 40, 18], bell, [], 6);
    const op = N.toolpaths(N.plan(mesh, tools, { ...N.defaultJob(N.analyze(mesh)), finish })).ops.find((o) => o.kind === 'pocket');
    assert.equal(op.tool.diameter, 6.35);
    const bite = neckBite(op, 18);
    assert.ok(bite <= op.feeds.stepdown + 1e-6, `${finish}, ${w} mm: ${bite.toFixed(2)} mm in one pass, step-down ${op.feeds.stepdown.toFixed(2)}`);
  }
});

test('letters standing in a pocket: a link between clearing rings that a letter blocks goes over it, not through it', () => {
  const E = [[0, 0], [26, 0], [26, 8], [8, 8], [8, 18], [22, 18], [22, 24], [8, 24], [8, 32], [26, 32], [26, 40], [0, 40]];
  const L = [[34, 0], [60, 0], [60, 8], [42, 8], [42, 40], [34, 40]];
  const letters = [E, L].map((l) => l.map(([x, y]) => [x + 25, y + 25])), tools = N.normalizeTools(LIBRARY);
  for (const lip of [5, 8]) {
    const mesh = pocketPlate([110, 90, 12], N.clip.offset(letters, lip).find((l) => N.clip.loopArea(l) > 0), letters, 2);
    const p = N.toolpaths(N.plan(mesh, tools, N.defaultJob(N.analyze(mesh))));
    assert.ok(p.ops.some((o) => o.kind === 'pocket'));
    assert.equal(N.simulate(p, 0.25).collisions.length, 0, `pocket ${lip} mm round the letters`);
  }
});

test('a small pocket or hole the roughing pass only just fits is stepped down too, not plunged by the finishing pass', () => {
  const tools = N.normalizeTools(LIBRARY);
  const square = (w) => [[15, 15], [15 + w, 15], [15 + w, 15 + w], [15, 15 + w]];
  const round = (w, sides) => Array.from({ length: sides }, (_, i) => [20 + (w / 2) * Math.cos((2 * Math.PI * i) / sides), 20 + (w / 2) * Math.sin((2 * Math.PI * i) / sides)]);
  const cases = [6.74, 6.75, 6.76, 6.77].map((w) => [`square ${w} mm`, square(w)]);
  for (const [w, sides] of [[6.76, 96], [6.78, 126], [6.8, 32], [6.8, 40], [6.8, 48]]) cases.push([`round ${w} mm, ${sides} sides`, round(w, sides)]);
  for (const [name, outline] of cases) {
    const mesh = pocketPlate([40, 40, 18], outline, [], 6);
    const job = { ...N.defaultJob(N.analyze(mesh)), finish: 'balanced' };
    const find = (p) => p.ops.find((o) => ['pocket', 'hole'].includes(o.kind) && o.enabled !== false);
    const op = find(N.toolpaths(N.plan(mesh, tools, { ...job, toolOverride: { [find(N.plan(mesh, tools, job)).id]: 1 } })));
    assert.equal(op.tool.diameter, 6.35);
    // The bit covers the middle all along, so each move may go one step-down under the lowest before it
    let low = 18, worst = 0;
    for (const m of op.moves) if (!m.r) { worst = Math.max(worst, low - m.z); low = Math.min(low, m.z); }
    assert.ok(low < 6 + 1e-6, 'cut to the floor');
    assert.ok(worst <= op.feeds.stepdown + 1e-6, `${name}: ${worst.toFixed(2)} mm at once, step-down ${op.feeds.stepdown.toFixed(2)}`);
  }
});
