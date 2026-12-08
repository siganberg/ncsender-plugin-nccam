import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIBRARY } from './helpers.js';
import * as N from '../src/core/index.js';

const tools = N.normalizeTools([...LIBRARY, { id: 9, toolId: 9, toolNumber: null, name: 'Pen', type: 'pen', diameter: 1, dimensions: { flute_length: 2 } }]);
const enc = (s) => new TextEncoder().encode(s);
const svg = (body, head = 'width="100mm" height="50mm" viewBox="0 0 200 100"') => N.drawingFromFile(enc(`<?xml version="1.0"?><!-- c --><svg xmlns="http://www.w3.org/2000/svg" ${head}>${body}</svg>`), 'a.svg');
const dxf = (ents, header = '') => N.drawingFromFile(enc(`0\nSECTION\n2\nHEADER\n${header}0\nENDSEC\n0\nSECTION\n2\nENTITIES\n${ents}0\nENDSEC\n0\nEOF\n`), 'a.dxf');
const close = (a, b, tol = 0.02) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const length = (p) => { let s = 0; for (let i = 1; i < p.pts.length + (p.closed ? 1 : 0); i++) { const a = p.pts[i - 1], b = p.pts[i % p.pts.length]; s += Math.hypot(b[0] - a[0], b[1] - a[1]); } return s; };

test('only .svg and .dxf are drawings', () => {
  assert.equal(N.drawingFromFile(enc('solid'), 'a.stl'), null);
});

test('svg: sized by width/height over the viewBox, Y up, corner at 0', () => {
  const d = svg('<rect x="20" y="10" width="100" height="40"/><line x1="20" y1="10" x2="20" y2="90"/>');
  // 200 units = 100 mm: the rect is 50 x 20 mm, the line 40 mm tall
  close(d.size[0], 50); close(d.size[1], 40);
  const rect = d.paths.find((p) => p.closed);
  assert.equal(rect.pts.length, 4);
  // The rect is at the top of the file, so at the top (high Y) here
  close(Math.min(...rect.pts.map((p) => p[1])), 20);
  close(Math.max(...rect.pts.map((p) => p[1])), 40);
});

test('svg: no size means CSS pixels; units on lengths', () => {
  const d = svg('<line x1="0" y1="0" x2="96" y2="0"/><line x1="0" y1="0" x2="0" y2="1in"/>', '');
  close(d.size[0], 25.4); close(d.size[1], 25.4);
});

test('svg: circle, ellipse and rounded rect are smooth closed lines', () => {
  const d = svg('<circle cx="50" cy="50" r="20"/>', 'width="100mm" height="100mm" viewBox="0 0 100 100"');
  assert.equal(d.paths.length, 1);
  assert.ok(d.paths[0].closed);
  close(d.size[0], 40); close(d.size[1], 40);
  close(length(d.paths[0]), 2 * Math.PI * 20, 0.05);
  for (const [x, y] of d.paths[0].pts) close(Math.hypot(x - 20, y - 20), 20, 0.011);
  const r = svg('<rect x="0" y="0" width="40" height="20" rx="5"/>', 'width="100mm" height="100mm" viewBox="0 0 100 100"');
  close(length(r.paths[0]), 2 * (30 + 10) + 2 * Math.PI * 5, 0.05);
});

test('svg: path commands, curves, arcs with packed flags, transforms and use', () => {
  const d = svg(`<defs><path id="p" d="M0 0h10v10h-10z"/></defs>
    <g transform="translate(10 10) scale(2)"><use href="#p" x="5" y="0"/></g>
    <path d="M0,0 C0,10 10,10 10,0 S20,-10 20,0 q5 5 10 0 t10 0"/>
    <path d="M50 50a10 10 0 1010 10"/>
    <text x="0" y="0">hi</text>`, 'width="100mm" height="100mm" viewBox="0 0 100 100"');
  const sq = d.paths.find((p) => p.closed);
  // The 10 x 10 square, scaled 2: 20 x 20
  close(length(sq), 80);
  assert.equal(d.paths.length, 3);
  assert.equal(d.notes.length, 1);
  // The arc: three quarters of a 10 mm circle
  const arc = d.paths.find((p) => !p.closed && Math.abs(length(p) - 1.5 * Math.PI * 10) < 0.1);
  assert.ok(arc);
});

test('svg: hidden and defs content are not drawn; nothing left is an error', () => {
  assert.throws(() => svg('<g display="none"><rect width="5" height="5"/></g><defs><rect width="5" height="5"/></defs>'), /no lines/);
});

test('dxf: loose lines join into one closed outline', () => {
  const L = (a, b, c, e) => `0\nLINE\n8\n0\n10\n${a}\n20\n${b}\n11\n${c}\n21\n${e}\n`;
  const d = dxf(L(0, 0, 30, 0) + L(30, 20, 0, 20) + L(30, 0, 30, 20) + L(0, 0, 0, 20));
  assert.equal(d.paths.length, 1);
  assert.ok(d.paths[0].closed);
  assert.equal(d.paths[0].pts.length, 4);
  assert.deepEqual(d.size, [30, 20]);
  assert.ok(d.unitless);
});

test('dxf: inches, circle, arc, bulged polyline, spline, block insert', () => {
  const d = dxf('0\nCIRCLE\n10\n1\n20\n1\n40\n1\n', '9\n$INSUNITS\n70\n1\n');
  assert.ok(!d.unitless);
  close(d.size[0], 50.8); close(d.size[1], 50.8);

  // A slot: two straight sides and two half-circle ends (bulge 1)
  const slot = dxf('0\nLWPOLYLINE\n90\n4\n70\n1\n10\n0\n20\n0\n10\n20\n20\n0\n42\n1\n10\n20\n20\n10\n10\n0\n20\n10\n42\n1\n', '9\n$INSUNITS\n70\n4\n');
  assert.ok(slot.paths[0].closed);
  close(slot.size[0], 30); close(slot.size[1], 10);
  close(length(slot.paths[0]), 40 + Math.PI * 10, 0.05);

  const arc = dxf('0\nARC\n10\n0\n20\n0\n40\n10\n50\n270\n51\n90\n');
  close(arc.size[0], 10); close(arc.size[1], 20);
  close(length(arc.paths[0]), Math.PI * 10, 0.05);

  // A quarter circle as a rational quadratic spline
  const w = Math.SQRT1_2;
  const sp = dxf(`0\nSPLINE\n70\n4\n71\n2\n40\n0\n40\n0\n40\n0\n40\n1\n40\n1\n40\n1\n41\n1\n41\n${w}\n41\n1\n10\n10\n20\n0\n10\n10\n20\n10\n10\n0\n20\n10\n`);
  close(length(sp.paths[0]), (Math.PI * 10) / 2, 0.05);

  const blk = N.drawingFromFile(enc('0\nSECTION\n2\nBLOCKS\n0\nBLOCK\n2\nB\n10\n0\n20\n0\n0\nLINE\n10\n0\n20\n0\n11\n10\n21\n0\n0\nENDBLK\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n0\nINSERT\n2\nB\n10\n5\n20\n5\n41\n2\n42\n2\n50\n90\n0\nINSERT\n2\nB\n10\n0\n20\n0\n0\nENDSEC\n0\nEOF\n'), 'b.dxf');
  // One line 10 along X, one 20 up Y from (5, 5)
  close(blk.size[0], 10); close(blk.size[1], 25);

  assert.throws(() => N.drawingFromFile(enc('AutoCAD Binary DXF\r\n\x1a\0'), 'x.dxf'), /binary/i);
});

test('place: resize and half turn keep the corner at 0', () => {
  const d = dxf('0\nLINE\n10\n0\n20\n0\n11\n30\n21\n10\n');
  const t = N.placeDrawing(d, [-2, 0, 0, -1]);
  assert.deepEqual(t.size, [60, 10]);
  assert.deepEqual(t.paths[0].pts, [[60, 10], [0, 0]]);
});

function program(d, change = (j) => j, lib = tools) {
  const job = change(N.defaultJob(N.drawingAnalysis(d)));
  const p = N.toolpaths(N.planDrawing(d, lib, job));
  return { p, job, g: N.gcode(p, { name: 'a.svg' }) };
}

test('trace: a V-bit follows every line at the depth, no rapids in material', () => {
  const d = svg('<rect x="10" y="10" width="60" height="30"/><line x1="10" y1="60" x2="70" y2="60"/><circle cx="40" cy="80" r="8"/>', 'width="100mm" height="100mm" viewBox="0 0 100 100"');
  const { p, g } = program(d);
  assert.deepEqual(p.ops.map((o) => o.kind), ['trace']);
  const op = p.ops[0];
  assert.equal(op.tool.kind, 'vbit');
  assert.equal(p.stock.thickness, 12);
  // The stock is the drawing's size, zero on its corner
  close(p.stock.width, 60); close(p.stock.depth, 78);
  const cut = op.moves.filter((m) => !m.r);
  assert.equal(Math.min(...cut.map((m) => m.z)), 11);
  assert.ok(op.moves.filter((m) => m.r).every((m) => m.z >= 12.99));
  assert.equal(N.simulate(p, 0.25).collisions.length, 0);
  assert.match(g, /M6 T2/);
  assert.match(g, /Z-1(\s|$)/m);
  assert.ok(!/Z-1\.\d*[1-9]/.test(g) && !/Z-[2-9]/.test(g), 'nothing below the depth');
  // Feed along the lines covers their length (rect 180 + line 60 + circle)
  let len = 0;
  for (let i = 1; i < op.moves.length; i++) { const a = op.moves[i - 1], b = op.moves[i]; if (!b.r && Math.abs(a.z - 11) < 1e-6 && Math.abs(b.z - 11) < 1e-6) len += Math.hypot(b.x - a.x, b.y - a.y); }
  close(len, 180 + 60 + 2 * Math.PI * 8, 0.1);
  assert.ok(N.runTime(p) > 0);
});

test('trace: deep lines take several passes, an open line there and back', () => {
  const d = dxf('0\nLINE\n10\n0\n20\n0\n11\n50\n21\n0\n0\nLINE\n10\n0\n20\n10\n11\n50\n21\n10\n');
  const { p } = program(d, (j) => ({ ...j, trace: { depth: 6 }, toolOverride: { trace: 3 } }));
  const op = p.ops[0];
  assert.equal(op.tool.diameter, 3.175);
  const depths = [...new Set(op.moves.filter((m) => !m.r).map((m) => +m.z.toFixed(3)))].sort((a, b) => b - a);
  assert.ok(depths.length >= 2);
  assert.equal(depths[depths.length - 1], 6);
  // One lift per line, not per pass
  assert.equal(op.moves.filter((m, i) => m.r && i && !op.moves[i - 1].r).length, 2);
  assert.equal(N.simulate(p, 0.25).collisions.length, 0);
});

test('trace: deeper than the stock is cut through, no deeper; a pen draws without the spindle', () => {
  const d = dxf('0\nCIRCLE\n10\n0\n20\n0\n40\n10\n');
  const deep = program(d, (j) => ({ ...j, stock: { ...j.stock, thickness: 3 }, trace: { depth: 5 } }));
  assert.equal(deep.p.ops[0].zBottom, 0);
  assert.ok(deep.p.warnings.some((w) => /thickness/.test(w.text)));
  const pen = program(d, (j) => ({ ...j, toolOverride: { trace: 9 } }));
  assert.ok(!/M3 S/.test(pen.g));
  assert.equal(new Set(pen.p.ops[0].moves.filter((m) => !m.r).map((m) => m.z)).size, 1);
});

test('trace: no bit that can trace is said, with nothing planned', () => {
  const d = dxf('0\nCIRCLE\n10\n0\n20\n0\n40\n10\n');
  const p = N.planDrawing(d, N.normalizeTools([LIBRARY[2]]), N.defaultJob(N.drawingAnalysis(d)));
  assert.equal(p.ops.length, 0);
  assert.ok(p.warnings.some((w) => w.kind === 'notool'));
});

test('trace: custom stock centres the drawing; zero follows the stock', () => {
  const d = dxf('0\nLINE\n10\n0\n20\n0\n11\n50\n21\n20\n');
  const { p, g } = program(d, (j) => ({ ...j, stock: { ...j.stock, fit: false, width: 100, depth: 60, thickness: 18 } }));
  assert.equal(p.stock.minX, -25); assert.equal(p.stock.minY, -20); assert.equal(p.stock.top, 18);
  assert.match(g, /X25 Y20/);
});

test('trace: a shallow line runs far faster than the bit\u2019s usual feed; Manual values win, within the machine\u2019s limits', () => {
  const d = dxf('0\nLINE\n10\n0\n20\n0\n11\n200\n21\n0\n');
  const lib = N.normalizeTools([{ id: 8, toolId: 8, name: '30° V-bit', type: 'v-bit', diameter: 6.35, dimensions: { taper_angle: 15 } }, LIBRARY[1]]);
  const limits = { maxRpm: 24000, minRpm: 8000, maxFeed: 12000, maxPlunge: 3000 };
  const at = (trace, id = 8, material = 'mdf') => N.planDrawing(d, lib, { ...N.defaultJob(N.drawingAnalysis(d)), material, trace, toolOverride: { trace: id } }, limits).ops[0];
  const shallow = at({ depth: 0.3 });
  assert.ok(shallow.feeds.feed >= 4000, `shallow ${shallow.feeds.feed}`);
  assert.deepEqual({ ...shallow.suggested }, { rpm: shallow.feeds.rpm, feed: shallow.feeds.feed, stepdown: shallow.feeds.stepdown, plunge: shallow.feeds.plunge });
  // An end mill slows as the line gets deeper
  assert.ok(at({ depth: 3 }, 3).feeds.feed < at({ depth: 0.3 }, 3).feeds.feed);
  // Aluminum stays gentle on the tip
  assert.ok(at({ depth: 0.3 }, 8, 'aluminum').feeds.feed <= 1000);
  // Typed values count only with Manual on
  assert.equal(at({ depth: 0.3, feed: 10000 }).feeds.feed, shallow.feeds.feed);
  const m = at({ depth: 3, manual: true, feed: 10000, plunge: 2000, stepdown: 0.5, rpm: 12000 });
  assert.deepEqual([m.feeds.feed, m.feeds.plunge, m.feeds.stepdown, m.feeds.rpm], [10000, 2000, 0.5, 12000]);
  assert.equal(m.suggested.feed, at({ depth: 3 }).feeds.feed);
  const over = at({ depth: 0.3, manual: true, feed: 50000, plunge: 9000, rpm: 99000 });
  assert.deepEqual([over.feeds.feed, over.feeds.plunge, over.feeds.rpm], [12000, 3000, 24000]);
  assert.equal(at({ depth: 0.3, manual: true, rpm: 100 }).feeds.rpm, 8000);
  // Manual with nothing typed is ncCAM's own
  assert.deepEqual(at({ depth: 0.3, manual: true }).feeds, shallow.feeds);
  const p = N.toolpaths(N.planDrawing(d, lib, { ...N.defaultJob(N.drawingAnalysis(d)), trace: { depth: 3, manual: true, feed: 10000, stepdown: 0.5, rpm: 12000 }, toolOverride: { trace: 8 } }, limits));
  const g = N.gcode(p, {});
  assert.match(g, /F10000/);
  assert.match(g, /M3 S12000/);
  assert.equal(new Set(p.ops[0].moves.filter((x) => !x.r).map((x) => x.z.toFixed(3))).size, 6);
});
