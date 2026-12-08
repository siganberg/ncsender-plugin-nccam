// The ncCAM wizard: Model, Stock & Zero, Operations, Preview & Load.
import { Color } from 'three';
import * as N from '../core/index.js';
import { Viewer, OP_COLORS, STOCK_COLORS } from './viewer.js';
import * as store from './store.js';
import { wireUnitFields, wireSteppers, textToMm, formatMm } from 'ncsender-unit-input';

const STEPS = ['Model', 'Stock & Zero', 'Operations', 'Preview & Load'];
// A drawing (SVG, DXF) has its own flow: no side to pick, one operation
const DRAWING_STEPS = ['Drawing', 'Stock & Zero', 'Trace', 'Preview & Load'];
const FILES = '.step,.stp,.stl,.3mf,.svg,.dxf,.STEP,.STP,.STL,.3MF,.SVG,.DXF';
const SIDES = [['top', 'Top'], ['bottom', 'Bottom'], ['front', 'Front'], ['back', 'Back'], ['left', 'Left'], ['right', 'Right']];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clock = (sec) => { const s = Math.max(0, Math.round(sec)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

const svg = (body, size = 18, extra = '') => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${body}</svg>`;
// Chamfer width: default and range, in mm
const CHAMFER = { size: 1, min: 0.5, max: 6, step: 0.5 };

const ICONS = {
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  next: svg('<path d="M9 6l6 6-6 6"/>', 16, 'stroke-width="2.4"'),
  part: svg('<path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M12 22V12M21 7l-9 5-9-5"/>', 20),
  upload: svg('<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>', 28),
  info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 8h.01M11 12h1v5h1"/>'),
  warn: svg('<path d="M12 3l10 18H2z"/><path d="M12 10v4M12 17h.01"/>'),
  check: svg('<path d="M5 12l5 5 9-10"/>', 12, 'stroke-width="3.2"'),
  cross: svg('<path d="M6 6l12 12M18 6L6 18"/>', 12, 'stroke-width="3.2"'),
  play: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4l13 8-13 8z"/></svg>',
  pause: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
  load: svg('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>', 16, 'stroke-width="2.4"'),
  face: svg('<path d="M3 9h18M3 15h18"/>'),
  pocket: svg('<rect x="4" y="6" width="16" height="12" rx="2"/>'),
  corners: svg('<path d="M4 10V6a2 2 0 012-2h4M20 14v4a2 2 0 01-2 2h-4"/>'),
  hole: svg('<circle cx="8" cy="12" r="3"/><circle cx="16" cy="12" r="3"/>'),
  drill: svg('<path d="M12 3v14M8 13l4 8 4-8"/>'),
  step: svg('<path d="M3 18h6v-6h6V6h6"/>'),
  cutout: svg('<rect x="3" y="5" width="18" height="14" rx="2" stroke-dasharray="3 2.5"/>'),
  rough3d: svg('<path d="M3 19h4v-4h3v-4h4v4h3v4h4"/>'),
  finish3d: svg('<path d="M3 18c3 0 4-9 9-9s6 9 9 9"/>'),
  thread: svg('<path d="M8 4h8M8 8l8-2M8 12l8-2M8 16l8-2M8 20h8M8 4v16M16 4v16"/>'),
  chamfer: svg('<path d="M4 20V9l5-5h11v16z"/><path d="M9 4v5H4" stroke-dasharray="2 2"/>'),
  rest3d: svg('<path d="M3 19h4v-4h3v-4h4v4h3v4h4"/><circle cx="12" cy="17" r="1.5"/>'),
  trace: svg('<path d="M4 18c2-9 5-12 8-6s5 4 8-6"/>'),
};

const SIDE_ICONS = {
  top: '<path d="M12 3l9 5-9 5-9-5z" fill="currentColor" fill-opacity=".35"/><path d="M3 8v8l9 5 9-5V8"/>',
  bottom: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M3 16l9-5 9 5" stroke-dasharray="2 2"/>',
  front: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 8v8l9 5V13z" fill="currentColor" fill-opacity=".35"/><path d="M21 8v8l-9 5"/>',
  back: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 3v8" stroke-dasharray="2 2"/>',
  left: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 8v8l9 5V13z" fill="currentColor" fill-opacity=".2"/><path d="M21 8v8l-9 5"/>',
  right: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 8v8l9 5"/><path d="M21 8v8l-9 5V13z" fill="currentColor" fill-opacity=".35"/>',
};

export function mountApp(root, host, engine) {
  const api = {
    get: async (p) => { const r = await fetch(host.base + p); if (!r.ok) throw new Error(`${p}: ${r.status}`); return r.json(); },
    post: (p, body) => fetch(host.base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    put: (p, body) => fetch(host.base + p, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  };
  // ncSender keeps the plugin's settings (Save to File Manager's switch, as
  // QuickCut keeps its own); a PUT replaces them all
  const SETTINGS = '/api/plugins/com.ncsender.nccam/settings';
  let prefs = {};
  // false when ncSender didn't keep it
  const savePrefs = async (patch) => {
    const next = { ...prefs, ...patch };
    try {
      const res = await api.put(SETTINGS, next);
      if (!res.ok) throw new Error(`ncSender said ${res.status}`);
      prefs = next;
      return true;
    } catch (e) {
      console.warn('[ncCAM] settings save failed:', e);
      return false;
    }
  };

  const S = {
    step: 1, maxStep: 1,
    fileName: '', loading: '', error: '',
    up: 'top', analysis: null, part: null,
    // A drawing's lines as they sit now ({ paths, size }); null for a 3D part
    drawing: null,
    // Size: scale in the file's X, Y, Z; lock keeps them together
    scale: null, rot: null, lock: true, fileSize: null, meshKind: null,
    tools: [], numbering: 'slot', safeZ: null, safeZCommand: false, connected: false, units: 'mm',
    limits: {}, travel: null,
    job: null, plan: null, planning: false, result: null, simChecks: null,
    toast: '',
    recent: [], partKey: null,
  };
  const viewer = new Viewer();
  // A slot past the magazine is still a change by hand
  const inMagazine = (t) => !!t.toolNumber && (!S.slots || t.toolNumber <= S.slots);
  // Sizes in the user's units (ncSender's Units setting); mm inside
  const n = (v, d) => N.units.num(v, S.units, d);
  const L = (v, d) => N.units.len(v, S.units, d);
  // Length fields take any unit (1/4", 6mm, 1in+4mm: ncsender-unit-input,
  // as QuickCut): shown and read in the machine's units, kept in mm
  const imperial = () => S.units === 'in';
  const fmt = (mm) => formatMm(mm, imperial());
  const mmOf = (t) => { const v = textToMm(t.value, imperial()); return v != null && Number.isFinite(v) && v > 0 ? v : null; };
  let planSeq = 0;

  // ---------- startup ----------
  // Whether ncSender runs $SAFEZ; a program waits for the answer (5 s at most)
  const safeZReady = N.ncSenderHasSafeZ(host.base).then((ok) => { S.safeZCommand = ok; });
  (async () => {
    const [settings, tools, fw, state, mine] = await Promise.all([
      api.get('/api/settings').catch(() => ({})),
      api.get('/api/tools').catch(() => []),
      api.get('/api/firmware').catch(() => null),
      api.get('/api/server-state').catch(() => null),
      api.get(SETTINGS).catch(() => null),
    ]);
    prefs = mine && typeof mine === 'object' ? mine : {};
    S.saveToFm = !!prefs.saveToFileManager;
    S.units = N.units.unitsFrom(settings?.unitsPreference);
    S.numbering = settings?.tool?.numbering === 'toolId' ? 'toolId' : 'slot';
    S.slots = Math.max(0, Number(settings?.tool?.count) || 0);
    const probe = settings?.tool?.probe ? Number(settings?.tool?.probeToolNumber) || 99 : null;
    const sz = Number(settings?.safeZHeight);
    S.safeZ = Number.isFinite(sz) ? sz : null;
    S.tools = N.normalizeTools(Array.isArray(tools) ? tools : tools?.tools);
    S.numbering = N.makeNumbering(S.numbering, S.tools, S.slots, probe);
    const fs = fw?.settings || {};
    const val = (k) => { const v = parseFloat(fs[k]?.value); return Number.isFinite(v) && v > 0 ? v : null; };
    S.limits = { ...N.spindleRange(fs), maxFeed: Math.min(val('110') || Infinity, val('111') || Infinity, Infinity), maxPlunge: val('112') || undefined };
    if (!Number.isFinite(S.limits.maxFeed)) delete S.limits.maxFeed;
    S.maxRapid = Math.min(val('110') || 5000, val('111') || 5000);
    if (val('130') && val('131')) S.travel = { x: val('130'), y: val('131'), z: val('132') };
    S.connected = !!state?.machineState?.connected;
    render();
    S.recent = await store.recent();
    if (S.recent.length && !S.part && !S.loading) openRecent(S.recent[0].key);
  })();

  // ---------- engine calls ----------
  // last: the saved part to open again ({ name, bytes, upPath, job })
  // Each open supersedes the one before: an older one stops at its next step
  let loadSeq = 0;
  async function openFile(file, last = null) {
    if (!file && !last) return;
    const seq = ++loadSeq, gone = () => seq !== loadSeq;
    const name = last ? last.name : file.name;
    S.fileName = name; S.loading = `Reading ${name}…`; S.error = ''; S.plan = null; S.result = null; S.analysis = null; S.part = null;
    // Nothing of the file before is shown while this one is read
    const wasDrawing = !!S.drawing;
    S.drawing = null;
    S.step = 1; S.maxStep = 1;
    render();
    try {
      const bytes = last ? last.bytes : await file.arrayBuffer();
      if (gone()) return;
      // The same file opened again: its settings from last time
      const key = store.partKey(name, bytes);
      if (!last && S.recent.some((r) => r.key === key)) {
        const kept = await store.load(`part:${key}`);
        if (gone()) return;
        if (kept?.bytes && sameBytes(kept.bytes, bytes)) last = { ...kept, bytes };
      }
      S.bytes = bytes.slice(0); S.partKey = key;
      S.lock = last?.lock ?? true;
      const info = await engine('load', { bytes, name, scale: last?.scale }, [bytes]);
      if (gone()) return;
      S.sides = info.sides; S.fileSize = info.fileSize; S.meshKind = info.mesh || null; S.scale = info.scale; S.unitless = !!info.unitless;
      // A drawing after a part (or a part after a drawing): none of the job carries over
      if (!!info.drawing !== wasDrawing) S.job = null;
      if (last?.upPath?.length) {
        S.job = null;
        for (const up of last.upPath) { await orient(up, true); if (gone()) return; }
        S.job = { ...N.defaultJob(S.analysis), ...last.job };
        await replan();
      } else {
        await orient(info.best);
      }
      if (gone()) return;
      remember();
    } catch (e) {
      if (gone()) return;
      S.error = e.message || String(e);
      S.fileName = '';
    }
    S.loading = '';
    render();
  }

  // A new size, the part kept as it sits and the job kept. by: [x, y, z]
  // along the machine's axes; scale: a whole size in the file's axes
  let sizing = Promise.resolve();
  function rescale(change) {
    sizing = sizing.then(async () => {
      S.loading = `Resizing the ${S.drawing ? 'drawing' : 'part'}\u2026`; render();
      try {
        const r = await engine('rescale', change);
        S.sides = r.sides; S.scale = r.scale; S.rot = r.rot;
        takeShown(r);
        // A clicked face's direction changes with an uneven resize: keep how
        // the part sits now instead of the clicks that got it there
        if ((S.upPath || []).some((u) => Array.isArray(u) || u?.rot)) S.upPath = [{ rot: r.rot }];
        const keep = S.job;
        S.job = { ...N.defaultJob(S.analysis), ...keep, stock: keep.stock.fit ? { ...N.defaultJob(S.analysis).stock, ...(S.drawing ? { thickness: keep.stock.thickness } : {}) } : keep.stock };
        S.result = null; S.maxStep = Math.min(S.maxStep, 3);
        await replan();
        remember();
      } catch (e) { S.error = e.message || String(e); }
      S.loading = '';
      render();
    });
    return sizing;
  }

  // How the part was turned: a side, then any clicked faces or turns from
  // the axis arrows ({ turn: 'around' | 'over' }), replayed on reopen.
  // `quiet` skips the busy overlay (the arrows animate instead).
  const OPPOSITE = { top: 'bottom', bottom: 'top', front: 'back', back: 'front', left: 'right', right: 'left' };
  async function orient(up, replaying = false, quiet = false) {
    if (!quiet) { S.loading = 'Turning the part…'; render(); }
    const turn = up && !Array.isArray(up) && typeof up === 'object' && !up.rot;
    const r = await (turn ? engine('turn', { how: up.turn }) : engine(Array.isArray(up) ? 'tilt' : 'orient', Array.isArray(up) ? { normal: up } : { up }));
    return applyTurn(up, r, replaying);
  }

  function applyTurn(up, r, replaying) {
    const turn = up && !Array.isArray(up) && typeof up === 'object' && !up.rot;
    S.rot = r.rot;
    if (turn) S.up = up.turn === 'over' ? (OPPOSITE[S.up] || 'custom') : S.up;
    else if (up?.rot) S.up = S.up || 'custom';
    else S.up = Array.isArray(up) ? 'custom' : up;
    S.upPath = turn || Array.isArray(up) ? [...(S.upPath || []), up] : [up];
    takeShown(r);
    if (replaying) { S.loading = ''; return; }
    const keep = S.job;
    S.job = N.defaultJob(r.analysis);
    // A drawing turned is the same job: its depth, bit and stock stay
    if (keep && S.drawing) Object.assign(S.job, { ...keep, stock: keep.stock.fit ? { ...S.job.stock, thickness: keep.stock.thickness } : keep.stock });
    else if (keep) Object.assign(S.job, { material: keep.material, finish: keep.finish, zero: keep.zero, tabs: keep.tabs, chamfer: keep.chamfer, drillPilots: keep.drillPilots, stock: { ...S.job.stock, fit: keep.stock.fit, margin: keep.stock.margin, extraTop: keep.stock.extraTop } });
    S.loading = '';
    return replan();
  }

  // What the engine shows of the file as it sits now: a part's mesh, or a
  // drawing's lines (its board for the view is made here, see syncSheet)
  function takeShown(r) {
    if (r.drawing) { S.drawing = r.drawing; S.part = null; S.analysis = r.analysis; syncSheet(); return; }
    S.drawing = null;
    S.part = { positions: r.positions, indices: r.indices };
    S.analysis = r.analysis;
  }
  // A drawing is shown on a board as thick as the stock
  function syncSheet() {
    if (!S.drawing) return;
    const T = Math.max(0.1, S.job?.stock?.thickness || N.TRACE.thickness), [w, d] = S.drawing.size;
    if (S.part && S.analysis.size[2] === T) return;
    S.analysis = { ...S.analysis, size: [w, d, T], top: T };
    S.part = N.sheetMesh(w, d, T);
  }

  // An axis arrow on Where is zero: X or Y turns the part half a turn on the
  // table, Z turns it over. The part spins in the view while the engine
  // turns it, and the turned part replaces it once the spin ends.
  let turning = false;
  async function turnPart(axis) {
    if (turning || !S.part) return;
    turning = true;
    const up = { turn: axis === 'z' ? 'over' : 'around' };
    try {
      const [r] = await Promise.all([engine('turn', { how: up.turn }), viewer.spin(axis === 'z' ? 'x' : 'z')]);
      await applyTurn(up, r, false);
    } catch (e) {
      S.error = e.message || String(e);
      render();
    }
    turning = false;
  }

  async function replan(paths = false) {
    syncSheet();
    if (!S.part) return;
    const seq = ++planSeq;
    S.planning = true;
    if (paths) S.result = null;
    render();
    if (paths) await safeZReady;
    const started = performance.now();
    try {
      const r = await engine('plan', {
        tools: S.tools, job: { ...S.job, units: S.units }, limits: S.limits, paths,
        gcodeOptions: { name: S.fileName, numbering: S.numbering, safeZHeightMm: S.safeZ, safeZCommand: S.safeZCommand },
        timing: { maxRapid: S.maxRapid || 5000 },
      });
      if (seq !== planSeq) return;
      // How long this took here: a small computer gets a note when it's slow
      S.slow = slowNote(performance.now() - started, paths) ?? (paths ? null : S.slow);
      S.plan = r.plan;
      remember();
      if (paths) { S.result = r; S.simChecks = null; }
    } catch (e) {
      if (seq === planSeq) S.error = e.message || String(e);
    }
    if (seq === planSeq) { S.planning = false; render(); }
  }

  // ncCAM works in the browser that shows it. On a small computer (a
  // Raspberry Pi running ncSender) planning can take a while; ncSender's
  // own page opened from a laptop's browser plans there instead.
  const SLOW = { plan: 6000, paths: 15000, tip: 5000, long: 10000 };
  const smallHere = () => {
    const small = /aarch64|arm64|armv\d|raspberry/i.test(navigator.userAgent || '') || (navigator.hardwareConcurrency || 8) <= 4;
    const here = /^(localhost|127\.|\[?::1)/.test(location.hostname || 'localhost') || !/^https?:$/.test(location.protocol);
    return small && here;
  };
  function slowNote(ms, paths) {
    if (!smallHere() || ms < (paths ? SLOW.paths : SLOW.plan)) return null;
    return `${paths ? 'Making the toolpaths' : 'Planning'} took ${Math.round(ms / 1000)} s on this small computer. ncCAM runs in the browser that shows it: open ncSender in a browser on a laptop or desktop (this machine's address, port 8090) and it works there, usually several times faster. Programs still save to this machine.`;
  }

  // Busy: a spinner, the seconds so far (quietly), and on a small computer,
  // after a few seconds, where it would be faster
  function busyBox(label, style = '') {
    return `<div class="ncc-busy" ${style ? `style="${style}"` : ''}><div class="ncc-busy-in"><div class="ncc-busy-row"><span class="ncc-spin"></span>${esc(label)}<span class="ncc-elapsed" data-elapsed></span></div>
      <div class="ncc-busy-tip" data-longtip hidden>A detailed part takes a while the first time (a minute or more for a large STL). ncCAM keeps what it works out, so most changes afterwards are quick.</div>
      <div class="ncc-busy-tip" data-slowtip hidden>Slow for your parts? Open ncSender in a browser on a laptop or desktop (this machine's address, port 8090): ncCAM works there, usually several times faster.</div></div></div>`;
  }
  let busyStart = null;
  const ticker = setInterval(() => {
    // Closed: let this instance go
    if (!root.isConnected) { clearInterval(ticker); return; }
    const busy = S.loading || S.planning || (S.result && !S.simChecks && S.step === 4);
    if (!busy) { busyStart = null; return; }
    busyStart ??= performance.now();
    const ms = performance.now() - busyStart, sec = Math.floor(ms / 1000);
    root.querySelectorAll('[data-elapsed]').forEach((e) => { e.textContent = sec >= 2 ? ` ${sec} s` : ''; });
    if (ms >= SLOW.tip && smallHere()) root.querySelectorAll('[data-slowtip]').forEach((e) => { e.hidden = false; });
    if (ms >= SLOW.long) root.querySelectorAll('[data-longtip]').forEach((e) => { e.hidden = false; });
  }, 500);

  // The part and its settings for next time, first in the recent parts
  let saveTimer = null;
  function remember() {
    if (!S.bytes || !S.job) return;
    clearTimeout(saveTimer);
    const record = { name: S.fileName, bytes: S.bytes, upPath: S.upPath, job: S.job, scale: S.scale, lock: S.lock, savedAt: Date.now() };
    const key = S.partKey, first = S.recent[0]?.key !== key;
    saveTimer = setTimeout(async () => {
      S.recent = await store.keep(record, S.recent, key);
      if (first) render();
    }, 400);
  }
  async function openRecent(key) {
    const kept = await store.load(`part:${key}`);
    if (kept?.bytes) return openFile(null, kept);
    S.recent = await store.forget(key, S.recent);
    S.error = 'That part is no longer kept in this browser.';
    render();
  }
  function sameBytes(a, b) {
    if (a.byteLength !== b.byteLength) return false;
    const x = new Uint8Array(a), y = new Uint8Array(b);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
    return true;
  }
  // Recent parts other than the one open
  function recentList() {
    const open = S.bytes ? S.partKey : null;
    return S.recent.filter((r) => r.key !== open);
  }
  function when(ms) {
    const d = (Date.now() - ms) / 86400000;
    if (d < 1) return 'today';
    if (d < 2) return 'yesterday';
    if (d < 30) return `${Math.floor(d)} days ago`;
    return new Date(ms).toLocaleDateString();
  }

  // ---------- rendering ----------
  let steppers = null;
  // Step, least and most of the - value + fields, in the units shown
  const stepSpec = (el, imp) => {
    if (el.dataset.tabcount !== undefined) return { step: 1, min: 1, max: 12 };
    if (el.dataset.tabsize) return imp ? { step: 0.02, min: 0.02, max: 0.4 } : { step: 0.5, min: 0.5, max: 10 };
    if (el.dataset.chamfersize !== undefined) return imp ? { step: 0.02, min: 0.02, max: 0.236 } : { step: 0.5, min: 0.5, max: 6 };
    if (el.dataset.traceDepth !== undefined) return imp ? { step: 0.005, min: 0.005, max: 1 } : { step: 0.1, min: 0.1, max: 25 };
    if (el.dataset.traceSet === 'feed' || el.dataset.traceSet === 'plunge') return imp ? { step: 5, min: 1 } : { step: 100, min: 10 };
    if (el.dataset.traceSet === 'stepdown') return imp ? { step: 0.005, min: 0.005, max: 1 } : { step: 0.1, min: 0.1, max: 25 };
    if (el.dataset.traceRpm !== undefined) return { step: 500, min: 0 };
    return { step: imp ? 0.0625 : 1, min: 0 };
  };
  function render() {
    if (!root.isConnected) return;
    const scrolled = root.querySelector('[data-keep-scroll]');
    const keepTop = scrolled ? scrolled.scrollTop : 0;
    // On a tall dialog the page itself scrolls: a tap on + must not throw it
    // back to the top. Only on the same step.
    const body = root.querySelector('.ncc-body');
    const bodyTop = body && root.dataset.step === String(S.step) ? body.scrollTop : 0;
    root.dataset.step = S.step;
    const step = S.step;
    const dw = !!S.drawing;
    const lede = (dw ? [
      'The tool follows every line of the drawing, centred on it.',
      'Pick the material and how thick it is. ncCAM sets the speeds and feeds.',
      'Pick the bit and how deep the lines go.',
      'Watch the cut play through. When it looks right, load it.',
    ] : [
      'Drop a 3D part (STEP, STL, 3MF) or a drawing (SVG, DXF). ncCAM finds what to cut for you.',
      'Pick the material. ncCAM sets the speeds, feeds and depth of each pass.',
      'Tools are picked from your Tool Library. Change any of them, or just continue.',
      'Watch the cut play through. When it looks right, load it.',
    ])[step - 1];
    const title = [dw ? 'Your drawing' : S.part ? 'Your part' : 'Open your part', dw ? 'What are you cutting it on?' : 'What are you cutting it from?', dw ? 'Trace the lines' : 'Here’s the plan', S.simChecks && !S.simChecks.ok ? 'Check the warnings' : 'Ready to cut'][step - 1];
    root.innerHTML = `
      <nav class="ncc-rail" aria-label="Steps">
        <div class="ncc-rail-head"><div class="ncc-eyebrow">Plugin</div><div class="ncc-rail-title">ncCAM<span class="ncc-beta">Beta</span></div><div class="ncc-rail-sub">3D parts and drawings to G-code</div></div>
        <div class="ncc-steps">${(dw ? DRAWING_STEPS : STEPS).map((name, i) => {
          const n = i + 1, cls = n === step ? 'on' : n < S.maxStep || (n < step) ? 'done' : '';
          return `<button class="ncc-step ${cls}" type="button" data-go="${n}" ${n <= S.maxStep ? '' : 'disabled'}><span class="ncc-num">${cls === 'done' ? '✓' : n}</span>${esc(name)}</button>`;
        }).join('')}</div>
        <button class="ncc-close" type="button" data-act="close">${ICONS.close}Close</button>
      </nav>
      <section class="ncc-main">
        <div class="ncc-top">
          <div><h1>${esc(title)}</h1><p class="ncc-lede">${esc(lede)}</p></div>
          <div class="ncc-conn"><span class="ncc-dot ${S.connected ? 'ok' : ''}"></span>${S.connected ? 'Connected' : 'Not connected'}</div>
        </div>
        <div class="ncc-body ${step === 3 ? 'fixed' : ''}">${[stepModel, stepStock, stepOps, stepPreview][step - 1]()}</div>
        <div class="ncc-foot">${footer()}</div>
      </section>
      ${S.toast ? `<div class="ncc-toast" role="status">${esc(S.toast)}</div>` : ''}`;
    const again = root.querySelector('[data-keep-scroll]');
    if (again) again.scrollTop = keepTop;
    // - value + buttons on the length fields (wired again for each redraw)
    if (steppers) steppers.unwire();
    steppers = wireSteppers(root, { selector: 'input[data-unit], input[data-tabcount], input[data-trace-rpm]', imperial, stepOf: stepSpec });
    const slot = root.querySelector('[data-viewer]');
    if (slot) {
      slot.replaceWith(viewer.el);
      const busy = S.loading || (step === 4 && !S.result) ? busyBox(S.loading || 'Making toolpaths…') : '';
      viewer.el.querySelectorAll('.ncc-busy, .ncc-overlay').forEach((e) => e.remove());
      viewer.el.insertAdjacentHTML('beforeend', (step === 1 ? modelOverlay() : step === 4 ? previewOverlay() : '') + busy);
      viewer.fit();
      if (step === 1) showPartView();
      if (step === 2) showZeroView();
      if (step === 3) showOpsView();
      if (step === 4 && S.result) showPreview();
    }
    // After the viewer is in place, so the page is as tall as it was
    const body2 = root.querySelector('.ncc-body');
    if (body2 && bodyTop) body2.scrollTop = bodyTop;
  }

  function footer() {
    const back = `<button class="ncc-back" type="button" data-go="${S.step - 1}" ${S.step > 1 ? '' : 'disabled'}>Back</button>`;
    if (S.step === 1) return `${back}<button class="ncc-next" type="button" data-go="2" ${S.plan && S.plan.ops.length && !S.loading ? '' : 'disabled'}>Next: Stock ${ICONS.next}</button>`;
    if (S.step === 2) return `${back}<button class="ncc-next" type="button" data-go="3">Next: ${S.drawing ? 'Trace' : 'Operations'} ${ICONS.next}</button>`;
    if (S.step === 3) {
      const any = S.plan && S.plan.ops.some((o) => o.enabled);
      return `${back}<button class="ncc-next" type="button" data-go="4" ${any && !S.planning ? '' : 'disabled'}>Make toolpaths ${ICONS.next}</button>`;
    }
    const bad = S.simChecks && !S.simChecks.ok;
    return `${back}${bad ? '<span class="ncc-foot-note ncc-bad">Fix the problems above before loading.</span>' : ''}<button class="ncc-next" type="button" data-act="load" ${S.result && S.simChecks && !bad ? '' : 'disabled'}>${ICONS.load}Load into ncSender</button>`;
  }

  // ---------- step 1 ----------
  function stepModel() {
    if (!S.part && !S.loading) {
      return `<div class="ncc-drop" data-drop>
        <div class="ncc-drop-icon">${ICONS.upload}</div>
        <h2>Drop a 3D part or a drawing here</h2>
        <p>A 3D part: export it from Fusion, Onshape, FreeCAD or SolidWorks as <strong>.step</strong>, or open a mesh: <strong>.stl</strong> or <strong>.3mf</strong>. A drawing: <strong>.svg</strong> or <strong>.dxf</strong> (from Inkscape, Illustrator, LibreCAD or your CAD's sketch export), and the tool traces its lines.</p>
        <label class="ncc-btn" style="display: inline-flex; align-items: center; gap: 8px">Open file<input type="file" accept="${FILES}" data-file hidden></label>
        ${S.error ? `<div class="ncc-hint bad" style="max-width: 520px">${ICONS.warn}<span>${esc(S.error)}</span></div>` : ''}
        ${recentList().length ? `<div class="ncc-recent"><div class="ncc-recent-h">Recent parts <span>kept in this browser</span></div>
          ${recentList().map((r) => `<div class="ncc-recent-row"><button class="ncc-recent-open" type="button" data-recent-open="${esc(r.key)}"><span class="ncc-file-name">${esc(r.name)}</span><span class="ncc-file-sub">${when(r.savedAt)}</span></button><button class="ncc-recent-x" type="button" data-forget="${esc(r.key)}" aria-label="Forget ${esc(r.name)}" title="Forget">${ICONS.close}</button></div>`).join('')}</div>` : ''}
        ${S.tools.length ? '' : `<div class="ncc-hint" style="max-width: 520px">${ICONS.info}<span>Your Tool Library is empty. Add your end mills in Settings → Tool Library so ncCAM can pick them.</span></div>`}
      </div>`;
    }
    const a = S.analysis;
    if (S.drawing) return stepDrawing();
    return `
      <div class="ncc-card ncc-viewcard ncc-grow">
        <div class="ncc-file">
          <div style="display: flex; align-items: center; gap: 12px; min-width: 0">
            <div class="ncc-drop-icon" style="width: 38px; height: 38px; border-radius: 10px">${ICONS.part}</div>
            <div style="min-width: 0"><div class="ncc-file-name">${esc(S.fileName)}</div>
            <div class="ncc-file-sub ncc-mono">${a ? `${n(a.size[0])} × ${n(a.size[1])} × ${L(a.size[2])}` : '&nbsp;'}</div></div>
          </div>
          <div style="display: flex; gap: 8px; align-items: center">
          ${recentList().length ? `<select class="ncc-select ncc-recent-pick" data-recent aria-label="Recent parts" ${S.loading ? 'disabled' : ''}><option value="">Recent parts…</option>${recentList().map((r) => `<option value="${esc(r.key)}">${esc(r.name)} · ${when(r.savedAt)}</option>`).join('')}</select>` : ''}
          <label class="ncc-btn muted" style="white-space: nowrap">Open another file<input type="file" accept="${FILES}" data-file hidden></label>
          </div>
        </div>
        <div data-viewer></div>
      </div>
      <div class="ncc-col ncc-side">
        ${sizeCard()}
        <div class="ncc-card">
          <div class="ncc-label">Which side faces up?</div>
          <div class="ncc-picks">${SIDES.map(([k, label]) => {
            const ok = !S.sides || S.sides[k].reachable;
            return `<button class="ncc-pick ${S.up === k ? 'sel' : ''}" type="button" data-up="${k}" ${ok ? '' : 'disabled'} ${ok ? '' : `title="With the ${label.toLowerCase()} up, some faces point down and the tool can\u2019t reach them"`}>${svg(SIDE_ICONS[k], 24, 'stroke-width="1.8"')}${label}${ok ? '' : '<small>Can\u2019t reach</small>'}</button>`;
          }).join('')}</div>
          <div class="ncc-row-sub">Or click a flat face on the model to put it on top.</div>
        </div>
        ${foundCard()}
        ${planHints(true)}
      </div>`;
  }

  // Step 1 for a drawing: its lines on a board, its size, what was found
  function stepDrawing() {
    const a = S.analysis, p = S.drawing.paths, closed = p.filter((x) => x.closed).length;
    const row = (text) => `<div class="ncc-row"><span style="display: flex; align-items: center; gap: 8px"><span class="ncc-swatch" style="background: ${OP_COLORS.trace}"></span>${esc(text)}</span><span class="ncc-ok">✓</span></div>`;
    const notes = (S.plan?.warnings || []).map((x) => `<div class="ncc-hint ${x.kind === 'notool' ? 'bad' : ''}">${x.kind === 'notool' ? ICONS.warn : ICONS.info}<span>${esc(x.text)}</span></div>`).join('');
    return `
      <div class="ncc-card ncc-viewcard ncc-grow">
        <div class="ncc-file">
          <div style="display: flex; align-items: center; gap: 12px; min-width: 0">
            <div class="ncc-drop-icon" style="width: 38px; height: 38px; border-radius: 10px">${ICONS.trace}</div>
            <div style="min-width: 0"><div class="ncc-file-name">${esc(S.fileName)}</div>
            <div class="ncc-file-sub ncc-mono">${n(a.size[0])} × ${L(a.size[1])}</div></div>
          </div>
          <div style="display: flex; gap: 8px; align-items: center">
          ${recentList().length ? `<select class="ncc-select ncc-recent-pick" data-recent aria-label="Recent parts" ${S.loading ? 'disabled' : ''}><option value="">Recent parts…</option>${recentList().map((r) => `<option value="${esc(r.key)}">${esc(r.name)} · ${when(r.savedAt)}</option>`).join('')}</select>` : ''}
          <label class="ncc-btn muted" style="white-space: nowrap">Open another file<input type="file" accept="${FILES}" data-file hidden></label>
          </div>
        </div>
        <div data-viewer></div>
      </div>
      <div class="ncc-col ncc-side">
        ${sizeCard()}
        <div class="ncc-card"><div class="ncc-label">Found in this drawing</div><div class="ncc-found">
          ${row(`${p.length.toLocaleString()} line${p.length > 1 ? 's' : ''}, ${L(a.length, S.units === 'in' ? 1 : 0)} in all`)}
          ${closed ? row(`${closed.toLocaleString()} closed shape${closed > 1 ? 's' : ''}`) : ''}
        </div></div>
        ${notes}
        <div class="ncc-hint">${ICONS.info}<span>The tool follows each line, centred on it: good for engraving, V-carving along a line, scoring and pen drawings. Filling shapes and cutting them out aren’t done from a drawing yet.</span></div>
      </div>`;
  }

  // The part's size in the file's X, Y, Z: typed in, together or each alone
  function sizeCard() {
    if (!S.fileSize || !S.analysis) return '';
    const val = (k) => fmt(S.analysis.size[k]);
    // The resize along the machine's axes as the part sits now
    const M = S.scale || [1, 0, 0, 0, 1, 0, 0, 0, 1], R = S.rot || [1, 0, 0, 0, 1, 0, 0, 0, 1];
    const mul = (a, b) => Array.from({ length: 9 }, (_, k) => a[(k / 3 | 0) * 3] * b[k % 3] + a[(k / 3 | 0) * 3 + 1] * b[3 + k % 3] + a[(k / 3 | 0) * 3 + 2] * b[6 + k % 3]);
    const K = mul(mul(R, M), [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]]);
    const even = [1, 2, 3, 5, 6, 7].every((i) => Math.abs(K[i]) < 1e-6);
    const pct = [K[0], K[4], K[8]].map((v) => `${Math.round(v * 1000) / 10}%`);
    const same = even && Math.abs(K[0] - K[4]) < 1e-9 && Math.abs(K[0] - K[8]) < 1e-9;
    const scaled = !(same && Math.abs(K[0] - 1) < 1e-9);
    // An STL has no unit: a whole part under about 12 across was likely drawn in inches
    const inches = !scaled && (S.meshKind === 'stl' ? Math.max(...S.fileSize) < 12 : S.meshKind === 'dxf' && S.unitless);
    const axes = S.drawing ? ['X', 'Y'] : ['X', 'Y', 'Z'];
    return `<div class="ncc-card">
        ${toggleRow('lock', 'Keep the proportions', !scaled ? 'As in the file' : same ? `Scaled to ${pct[0]}` : even ? `Scaled ${pct.join(' \u00d7 ')}` : 'Stretched', S.lock)}
        <div class="ncc-fields ncc-size">${axes.map((a, k) => `<div class="ncc-field"><label for="ncc-size${k}">${a} (${S.units})</label><input id="ncc-size${k}" class="ncc-input ncc-mono" type="text" data-unit="length" data-min="0" autocomplete="off" spellcheck="false" data-size="${k}" value="${val(k)}"></div>`).join('')}</div>
        <div class="ncc-row-sub">${S.drawing ? 'The drawing as it sits now, edge to edge.' : 'The part as it sits now, side up chosen: Z is its height.'}${scaled ? ' <button type="button" class="ncc-link" data-scale="reset">Back to the file\u2019s size</button>' : ''}</div>
        ${inches ? `<div class="ncc-hint">${ICONS.info}<span>${S.meshKind === 'dxf' ? 'This DXF doesn’t say its unit, so it is read as millimetres.' : `Only ${n(Math.max(...S.fileSize))} across: STL files have no unit, so this may have been drawn in inches.`} <button type="button" class="ncc-link" data-scale="inch">Make it inches (\u00d7 25.4)</button></span></div>` : ''}
      </div>`;
  }

  function foundCard() {
    // Still working: a spinner and the seconds so far, so a long first look doesn't seem stuck
    const working = (text) => `<div class="ncc-row-sub ncc-working"><span class="ncc-spin sm"></span>${text}<span class="ncc-elapsed" data-elapsed></span></div>`;
    if (!S.plan) return `<div class="ncc-card"><div class="ncc-label">Found in this part</div>${S.planning ? `${working('Looking for pockets, holes, threads and surfaces\u2026')}
      <div class="ncc-row-sub" data-longtip hidden>A detailed part takes a while the first time (a minute or more for a large STL). It\u2019s still working while the circle turns.</div>` : ''}</div>`;
    // The same feature more than once is one line: "5 pockets, through"
    const groups = new Map();
    for (const o of S.plan.ops.filter((x) => x.kind !== 'face' && x.kind !== 'corners' && x.kind !== 'finish3d' && x.kind !== 'rest3d' && x.id !== 'chamfer' && !x.pilot)) {
      const name = featureName(o);
      const g = groups.get(name) || { o, name, n: 0 };
      g.n += o.count || 1;
      groups.set(name, g);
    }
    const label = (g) => (g.n < 2 ? g.name : g.name.replace(/^(Pocket|Step), /, (_, w) => `${g.n} ${w.toLowerCase()}s, `));
    return `<div class="ncc-card"><div class="ncc-label">Found in this part</div>${S.planning ? working('Updating for your changes\u2026') : ''}<div class="ncc-found">${[...groups.values()].map((g) =>
      `<div class="ncc-row"><span style="display: flex; align-items: center; gap: 8px"><span class="ncc-swatch" style="background: ${OP_COLORS[g.o.kind]}"></span>${esc(label(g))}</span><span class="ncc-ok">✓</span></div>`).join('') || '<div class="ncc-row-sub">Nothing to cut from this side.</div>'}</div></div>`;
  }

  function featureName(o) {
    const d = o.detail.replace(/ · (spiral|from the pilot)$/, '');
    if (o.kind === 'cutout') return `Outline, ${L(o.zTop)} cut-out`;
    if (o.kind === 'rough3d') return `3D surface, ${L(o.zTop)} tall`;
    if (o.kind === 'hole' || o.kind === 'drill') return `${o.centers.length > 1 ? `${o.centers.length} holes` : 'Hole'}, ${d}`;
    if (o.kind === 'step') return `Step, ${d}`;
    if (o.kind === 'thread') return `${o.count > 1 ? `${o.count} ${o.thread.name} threads` : `${o.thread.name} thread`}, ${L(o.thread.zHigh - o.thread.zLow)} deep`;
    if (o.kind === 'chamfer') return `${o.count > 1 ? `${o.count} chamfers` : 'Chamfer'}, ${L(o.size)} \u00d7 ${Math.round(o.angle * 10) / 10}\u00b0`;
    return `Pocket, ${d.split(' · ').pop()}`;
  }

  function planHints(modelStep) {
    if (!S.plan) return '';
    const slow = !modelStep && S.slow ? `<div class="ncc-hint">${ICONS.info}<span>${esc(S.slow)}</span></div>` : '';
    const w = S.plan.warnings.filter((x) => !modelStep || x.kind === 'spindle' || x.kind === 'undercut' || x.kind === 'sloped' || x.kind === 'edges' || x.kind === 'surface3d');
    if (!w.length && modelStep) return `<div class="ncc-hint">${ICONS.info}<span>Everything can be cut from the top in one setup.</span></div>`;
    return slow + w.map((x) => `<div class="ncc-hint ${x.kind === 'notool' || x.kind === 'noball' ? 'bad' : ''}">${x.kind === 'notool' || x.kind === 'noball' ? ICONS.warn : ICONS.info}<span>${esc(x.text)}</span></div>`).join('');
  }

  function modelOverlay() {
    if (S.drawing) return '<div class="ncc-overlay bl"><span class="ncc-chip">Drag to rotate</span><span class="ncc-chip">Scroll to zoom</span></div>';
    if (!S.plan) return '';
    const kinds = [...new Set(S.plan.ops.filter((o) => o.kind !== 'face' && o.kind !== 'corners' && o.kind !== 'finish3d' && o.kind !== 'rest3d' && o.id !== 'chamfer').map((o) => o.kind))];
    const label = { pocket: 'Pockets', hole: 'Holes', drill: 'Holes', step: 'Steps', cutout: 'Outline', rough3d: '3D surface', chamfer: 'Chamfers', thread: 'Threads' };
    return `<div class="ncc-overlay tr">${kinds.map((k) => `<span class="ncc-chip"><span class="ncc-swatch" style="background: ${OP_COLORS[k]}"></span>${label[k]}</span>`).join('')}</div>
      <div class="ncc-overlay bl"><span class="ncc-chip">Drag to rotate</span><span class="ncc-chip">Scroll to zoom</span><span class="ncc-chip">Click a face to put it on top</span></div>`;
  }

  // The drawing's lines on top of its board
  const drawingLines = (opacity = 1) => [{ lines: S.drawing.paths, z: S.analysis.size[2] + 0.05, color: OP_COLORS.trace, opacity }];

  let shownPart = null;
  function showPartView() {
    if (!S.part) return;
    shownResult = null; shownZero = null;
    const key = S.part.positions;
    const overlays = S.drawing ? drawingLines() : (S.plan?.ops || []).filter((o) => o.kind !== 'face' && o.kind !== 'corners').flatMap((o) => {
      if (o.kind === 'cutout') return [{ loops: o.region, z: o.zTop + 0.05, color: OP_COLORS.cutout, dashed: true }];
      if (o.kind === 'chamfer') return o.id === 'chamfer' ? [] : o.show.map((v) => ({ loops: v.loops, z: v.z + 0.05, color: OP_COLORS.chamfer }));
      if (o.centers && !o.region) return [{ loops: o.centers.map((c) => circle(c)), z: o.zTop + 0.05, color: OP_COLORS[o.kind] }];
      return [{ loops: o.region, z: o.zTop + 0.05, color: OP_COLORS[o.kind] }];
    });
    viewer.keepCamera = shownPart === key;
    viewer.showPart(S.part, overlays);
    shownPart = key;
    viewer.onFrame = null;
    viewer.onPick = S.drawing ? null : async (n) => {
      if (S.loading) return;
      const back = S.up;
      try {
        await orient(n);
        // A face that leaves undercuts goes back to the side it was on
        if (S.analysis.undercut && back !== 'custom' && (!S.sides || S.sides[back]?.reachable)) {
          await orient(back);
          flash('With that face up, some of the part can\u2019t be reached from the top.');
        }
      } catch (e) { S.error = e.message; render(); }
    };
  }

  // ---------- step 2 ----------
  function stepStock() {
    const j = S.job, st = S.plan?.stock || N.stockBox(S.analysis, j);
    const mats = Object.entries(N.MATERIALS).map(([k, m]) => `<button class="ncc-pick ncc-mat ${j.material === k ? 'sel' : ''}" type="button" data-material="${k}"><span class="ncc-mat-swatch" style="background: ${STOCK_COLORS[k]}"></span>${esc(m.name)}<small>${esc(m.note)}</small></button>`).join('');
    const field = (key, label, value) => `<div class="ncc-field"><label for="ncc-${key}">${label}</label><input id="ncc-${key}" class="ncc-input ncc-mono" type="text" data-unit="length" data-min="0" autocomplete="off" spellcheck="false" data-stock="${key}" value="${fmt(value)}" ${j.stock.fit && !(S.drawing && key === 'thickness') ? 'disabled' : ''}></div>`;
    // Two even columns: what the stock is on the left, where zero is on the right
    return `
      <div class="ncc-col ncc-half">
        <div class="ncc-card ncc-mat-card"><div class="ncc-label">Material</div><div class="ncc-picks ncc-mats">${mats}</div></div>
        <div class="ncc-card">
          ${S.drawing ? toggleRow('fit', 'Size the stock to the drawing', j.stock.fit ? 'Zero is on the drawing’s own edges. Set how thick the material is.' : 'The drawing sits in the middle of the stock.', j.stock.fit)
    : toggleRow('fit', 'Size the stock to the part', `Adds ${L(j.stock.margin)} on every side and ${L(j.stock.extraTop)} on top`, j.stock.fit)}
          <div class="ncc-fields">${field('width', `Width X (${S.units})`, st.width)}${field('depth', `Depth Y (${S.units})`, st.depth)}${field('thickness', `Thickness Z (${S.units})`, st.thickness)}</div>
        </div>
        ${S.drawing ? '' : `<div class="ncc-card">
          ${toggleRow('tabs', 'Leave tabs to hold the part', j.tabs.enabled ? `${n(tabSize().height)} \u00d7 ${L(tabSize().length)}, so the part stays put until you cut it free` : 'The part comes loose at the end', j.tabs.enabled)}
          ${j.tabs.enabled ? `<div class="ncc-row"><span class="ncc-row-title" style="font-weight: 500">Number of tabs</span><input class="ncc-input ncc-mono" type="text" inputmode="numeric" autocomplete="off" data-tabcount aria-label="Number of tabs" value="${j.tabs.count}"></div>
          ${tabStepper('height', 'Tab thickness')}
          ${tabStepper('length', 'Tab length')}` : ''}
        </div>`}
      </div>
      <div class="ncc-col ncc-half">
        <div class="ncc-card ncc-zero-card"><div class="ncc-label">Where is zero?</div>${zeroPicker(st)}
          <div style="font-size: 14px">X Y zero: <strong>${esc(zeroName(j.zero.xy))}</strong> of the stock</div>
          <div class="ncc-seg" role="group" aria-label="Z zero">
            <button type="button" class="${j.zero.z === 'top' ? 'sel' : ''}" data-z="top">Z0 on top of stock</button>
            <button type="button" class="${j.zero.z === 'bed' ? 'sel' : ''}" data-z="bed">Z0 on the bed</button>
          </div>
        </div>
      </div>`;
  }

  const toggleRow = (key, title, sub, on) => `<div class="ncc-row"><div class="ncc-row-text"><div class="ncc-row-title">${esc(title)}</div><div class="ncc-row-sub">${esc(sub)}</div></div><button class="ncc-toggle" type="button" role="switch" aria-checked="${on}" aria-label="${esc(title)}" data-toggle="${key}"></button></div>`;

  function zeroName(xy) {
    return { 'back-left': 'back left corner', 'back-center': 'back edge, middle', 'back-right': 'back right corner', 'left-center': 'left edge, middle', center: 'center', 'right-center': 'right edge, middle', 'front-left': 'front left corner', 'front-center': 'front edge, middle', 'front-right': 'front right corner' }[xy];
  }

  // Tab size: the job's, or the material's defaults (older saved jobs)
  const tabSize = () => ({ ...N.tabDefaults(S.job.material), ...Object.fromEntries(['height', 'length'].filter((k) => S.job.tabs[k] != null).map((k) => [k, S.job.tabs[k]])) });
  // Steps of 0.5 mm, or 0.02 in on a 0.01 in grid
  const tab = () => (S.units === 'in' ? { min: 0.508, max: 10.16, step: 0.508, grid: 0.254 } : { min: 0.5, max: 10, step: 0.5, grid: 0.1 });
  function tabStepper(key, title) {
    const v = tabSize()[key];
    return `<div class="ncc-row"><span class="ncc-row-title" style="font-weight: 500">${title}</span><input class="ncc-input ncc-mono" type="text" data-unit="length" data-min="0" autocomplete="off" spellcheck="false" data-tabsize="${key}" aria-label="${title} (${S.units})" value="${fmt(v)}"></div>`;
  }

  // The zero picker is the 3D view (showZeroView); this is its slot
  function zeroPicker(st) {
    return `<div class="ncc-zero"><div data-viewer></div></div>
      <div class="ncc-row-sub ncc-mono" style="text-align: center; margin: 0">${n(st.width)} \u00d7 ${n(st.depth)} \u00d7 ${L(st.thickness)} stock \u00b7 tap a point for zero, an arrow to turn the ${S.drawing ? 'drawing' : 'part'}</div>`;
  }

  let shownZero = null;
  function showZeroView() {
    const st = S.plan?.stock || N.stockBox(S.analysis, S.job);
    const points = N.ZERO_POINTS.map((key) => ({ key, ...N.zeroPoint(st, { xy: key, z: 'top' }) }));
    const accent = getComputedStyle(root).getPropertyValue('--color-accent').trim() || '#4c6ef5';
    // Same stock: keep the camera where the operator turned it
    const key = `${S.part?.positions?.length}|${st.width}|${st.depth}|${st.thickness}|${S.drawing ? S.drawing.paths.length : ''}`;
    viewer.keepCamera = shownZero === key;
    // A drawing: its lines on the stock's top, no board inside the stock
    viewer.showZero({ stock: st, part: S.drawing ? null : S.part, points, selected: S.job.zero.xy, zFace: S.job.zero.z, color: STOCK_COLORS[S.job.material], accent });
    if (S.drawing) viewer.addLines(S.drawing.paths, st.top + 0.05, OP_COLORS.trace);
    shownZero = key;
    shownPart = null; shownResult = null;
    viewer.onPick = null;
    viewer.onMarker = (k) => { if (k !== S.job.zero.xy) { S.job.zero.xy = k; changed(); } };
    viewer.onAxis = (a) => turnPart(a);
  }

  // ---------- step 3 ----------
  function stepOps() {
    const p = S.plan;
    if (!p) return busyBox('Planning\u2026', 'position: static; flex: 1');
    const rows = p.ops.map((o) => {
      const choices = toolChoices(o);
      // While a new plan runs (a minute or more on a big 3D part) the rows
      // are the old plan's: show the tool just picked, not the one before
      const asked = S.planning ? S.job.toolOverride?.[o.id] : null;
      const pick = asked != null && choices.some((t) => t.id === asked) ? asked : o.tool.id;
      return `<div class="ncc-op ${o.enabled ? '' : 'off'} ${S.focusOp === o.id ? 'focus' : ''}" data-focus="${o.id}">
        <div class="ncc-op-icon" style="background: color-mix(in srgb, ${OP_COLORS[o.kind]} 16%, transparent); color: ${OP_COLORS[o.kind]}">${ICONS[o.kind] || ICONS.pocket}</div>
        <div class="ncc-op-text"><div class="ncc-op-title">${esc(o.label)}</div><div class="ncc-op-sub ncc-mono">${esc(o.detail)}</div></div>
        <select class="ncc-select" data-tool="${o.id}" aria-label="Tool for ${esc(o.label)}">${choices.map((t) => `<option value="${t.id}" ${t.id === pick ? 'selected' : ''}>T${N.toolNumber(t, S.numbering)} \u00b7 ${esc(t.name)}</option>`).join('')}</select>
        <button class="ncc-toggle" type="button" role="switch" aria-checked="${o.enabled}" aria-label="${esc(o.label)}" data-op="${o.id}"></button>
      </div>`;
    }).join('');
    const used = N.toolsUsed(p);
    // Speeds of the tool that does most of the cutting
    const count = new Map();
    for (const o of p.ops) if (o.enabled && o.kind !== 'face') count.set(o.tool.id, (count.get(o.tool.id) || 0) + 1);
    const main = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
    const mainOp = p.ops.find((o) => o.enabled && o.tool.id === main) || p.ops.find((o) => o.enabled);
    const f = mainOp?.feeds;
    const pair = `<div class="ncc-pair">
          <div class="ncc-card"><div class="ncc-label">Finish</div>
            <div class="ncc-seg" role="group" aria-label="Finish">${Object.entries(N.FINISHES).map(([k, v]) => `<button type="button" class="${S.job.finish === k ? 'sel' : ''}" data-finish="${k}">${v.name}</button>`).join('')}</div>
            <div class="ncc-row-sub">${S.drawing ? { fast: 'A faster feed and deeper passes.', balanced: 'The feed and depth per pass for this material.', smooth: 'A slower feed and lighter passes, for cleaner lines.' }[S.job.finish] : ''}</div>
            <div class="ncc-row-sub" ${S.drawing ? 'hidden' : ''}>${p.ops.some((o) => o.kind === 'finish3d') ? `3D: passes spaced for ${L(N.RIDGE_3D[S.job.finish], S.units === 'in' ? 4 : 2)} ridges${S.job.finish === 'fast' ? '; flat walls without a finishing pass' : ''}.` : ''} ${{ fast: 'Bigger steps, no finishing pass.', balanced: `Leaves ${L(0.2, S.units === 'in' ? 3 : 1)} on the walls, then a clean finishing pass.`, smooth: 'Lighter steps and a finishing pass, for the best walls.' }[S.job.finish]}</div>
            ${f ? `<div class="ncc-mono ncc-row-sub" style="line-height: 1.6">${esc(mainOp.tool.name)}<br>${esc(N.MATERIALS[S.job.material].name)} \u00b7 ${f.rpm.toLocaleString()} RPM<br>${S.units === 'in' ? `${n(f.feed, 1)} in/min` : `${f.feed.toLocaleString()} mm/min`} \u00b7 ${L(f.stepdown, S.units === 'in' ? 3 : 2)} per pass</div>` : ''}
          </div>
          <div class="ncc-card"><div class="ncc-label">Tools for this job</div>
            ${used.map((t) => `<div class="ncc-row"><span style="min-width: 0"><span class="ncc-mono" style="color: var(--color-accent)">T${N.toolNumber(t, S.numbering)}</span> ${esc(t.name)}</span><span class="ncc-slot ${inMagazine(t) ? '' : 'hand'}">${inMagazine(t) ? `Slot ${t.toolNumber}` : 'By hand'}</span></div>`).join('') || '<div class="ncc-row-sub">No operations switched on.</div>'}
            ${used.some((t) => !t.toolNumber) ? `<div class="ncc-row-sub">By hand: not in the magazine, so you\u2019ll be asked to load it.</div>` : ''}
          </div>
        </div>`;
    // Landscape: list | drawing over Finish + Tools. Portrait: the drawing
    // stays on top and only the list (Finish + Tools at its end) scrolls.
    return `<div class="ncc-plan">
        <div class="ncc-plan-list" data-keep-scroll="ops">${S.drawing ? `<div class="ncc-ops">${rows}</div>${depthCard()}` : `${threeD()}<div class="ncc-ops">${rows}</div>${chamferCard()}${pilotCard()}`}${planHints(false)}<div class="ncc-plan-pair-in">${pair}</div></div>
        <div class="ncc-card ncc-viewcard ncc-plan-view"><div data-viewer></div></div>
        <div class="ncc-plan-pair">${pair}</div>
      </div>`;
  }

  // How deep the lines go (a drawing)
  function depthCard() {
    const depth = S.job.trace?.depth > 0 ? S.job.trace.depth : N.TRACE.depth;
    const op = S.plan.ops.find((o) => o.kind === 'trace');
    const still = op && !N.spins(op.tool);
    const sub = !op ? '' : still ? `${op.tool.name} doesn’t spin: it is pressed this far below the top, no further than its Max plunge in the Tool Library.`
      : op.tool.kind === 'vbit' || op.tool.kind === 'chamfer' ? `With ${op.tool.name} the lines come out ${L(N.traceWidth(op.tool, op.zTop - op.zBottom), S.units === 'in' ? 3 : 1)} wide: deeper is wider.`
        : `The lines come out ${L(N.traceWidth(op.tool, op.zTop - op.zBottom), S.units === 'in' ? 3 : 1)} wide, the bit’s own width.`;
    // Speeds and feeds: ncCAM's for the material and the bit, or (Manual) typed
    const rate = (v) => (S.units === 'in' ? `${n(v, 1)} in/min` : `${Math.round(v).toLocaleString()} mm/min`);
    const perMin = (v) => String(S.units === 'in' ? Math.round((v / N.units.INCH) * 10) / 10 : Math.round(v));
    const manual = !!S.job.trace?.manual, f = op?.feeds, sg = op?.suggested;
    const line = (v) => [rate(v.feed), `plunge ${rate(v.plunge)}`, ...(still ? [] : [`${L(v.stepdown, S.units === 'in' ? 3 : 2)} per pass`, `${Math.round(v.rpm).toLocaleString()} RPM`])].join(' \u00b7 ');
    const input = (id, label, attrs, value) => `<div class="ncc-field"><label for="ncc-${id}">${label}</label><input id="ncc-${id}" class="ncc-input ncc-mono" type="text" autocomplete="off" spellcheck="false" ${attrs} value="${value}"></div>`;
    const differs = manual && sg && (f.feed !== sg.feed || f.plunge !== sg.plunge || f.rpm !== sg.rpm || (!still && Math.abs(f.stepdown - sg.stepdown) > 1e-6));
    return `<div class="ncc-card" style="margin-top: 10px">
        <div class="ncc-fields ncc-size">${input('depth', `Depth (${S.units})`, 'data-unit="length" data-min="0" data-trace-depth', fmt(depth))}</div>
        <div class="ncc-row-sub">${esc(sub)}</div>
      </div>
      ${op ? `<div class="ncc-card" style="margin-top: 10px">
        ${toggleRow('manual', 'Manual speeds and feeds', manual ? `ncCAM suggests ${line(sg)}` : `From ${N.MATERIALS[S.job.material].name} and ${op.tool.name}: ${line(sg)}`, manual)}
        ${manual ? `<div class="ncc-fields ncc-size">
          ${input('feed', `Feed (${S.units}/min)`, 'data-unit="feed" data-min="0" data-trace-set="feed"', perMin(f.feed))}
          ${input('plunge', `Plunge (${S.units}/min)`, 'data-unit="feed" data-min="0" data-trace-set="plunge"', perMin(f.plunge))}
          ${still ? '' : input('stepdown', `Depth per pass (${S.units})`, 'data-unit="length" data-min="0" data-trace-set="stepdown"', fmt(Math.min(f.stepdown, op.zTop - op.zBottom)))}
          ${still ? '' : input('rpm', 'Spindle (RPM)', 'inputmode="numeric" data-trace-rpm', Math.round(f.rpm))}
        </div>
        <div class="ncc-row-sub">Kept within your machine\u2019s limits${S.limits.maxFeed ? ` (max rate ${rate(S.limits.maxFeed)}${S.limits.maxRpm ? `, spindle ${Math.round(S.limits.maxRpm).toLocaleString()} RPM` : ''})` : ''}.${differs ? ' <button type="button" class="ncc-link" data-trace-reset>Back to ncCAM\u2019s values</button>' : ''}</div>` : ''}
      </div>` : ''}`;
  }

  // Drill pilot holes when it's faster: shown when the part has holes and
  // the Tool Library has a drill
  function pilotCard() {
    if (!S.plan.ops.some((o) => o.kind === 'hole' || o.pilot) || !S.tools.some((t) => t.kind === 'drill')) return '';
    const on = S.job.drillPilots !== false, used = S.plan.ops.some((o) => o.pilot);
    const sub = !on ? 'Off: a drill pilots a hole only when it\u2019s just under the hole\u2019s size.' : used ? 'A drill takes the middle first where that\u2019s faster, tool change included; an end mill then cuts the hole to size.' : 'On: no hole here is faster with a pilot, so an end mill cuts each one.';
    return `<div class="ncc-card" style="margin-top: 10px">
        <div class="ncc-row"><div class="ncc-row-text"><div class="ncc-row-title">Drill pilot holes when it\u2019s faster</div><div class="ncc-row-sub">${esc(sub)}</div></div><button class="ncc-toggle" type="button" role="switch" aria-checked="${on}" aria-label="Drill pilot holes when it\u2019s faster" data-toggle="pilots"></button></div>
      </div>`;
  }

  // Chamfer the top edges: an option for 2.5D parts, cut with a V-bit
  function chamferCard() {
    const c = S.job.chamfer, on = c?.size > 0;
    const size = on ? c.size : CHAMFER.size;
    const edges = c?.edges || 'all';
    const sub = !on ? 'Off: edges stay sharp.' : S.plan.ops.some((o) => o.kind === 'chamfer') ? 'A V-bit runs along each top edge of a flat face, after the cut-out.' : 'No edge can be chamfered: see the notes below.';
    return `<div class="ncc-card" style="margin-top: 10px">
        <div class="ncc-row"><div class="ncc-row-text"><div class="ncc-row-title">Add Chamfer to top surfaces</div><div class="ncc-row-sub">${esc(sub)}</div></div><button class="ncc-toggle" type="button" role="switch" aria-checked="${on}" aria-label="Add Chamfer to top surfaces" data-toggle="chamfer"></button></div>
        ${on ? `<div class="ncc-row"><span class="ncc-row-title" style="font-weight: 500">Width</span><input class="ncc-input ncc-mono" type="text" data-unit="length" data-min="0" autocomplete="off" spellcheck="false" data-chamfersize aria-label="Chamfer width (${S.units})" value="${fmt(size)}"></div>
        <div class="ncc-seg" role="group" aria-label="Which edges">${Object.entries({ all: 'All edges', outside: 'Outside', inside: 'Pockets & holes' }).map(([k, v]) => `<button type="button" class="${edges === k ? 'sel' : ''}" data-chamfer-edges="${k}">${v}</button>`).join('')}</div>` : ''}
      </div>`;
  }

  // Curved faces cut in 3D, or left square: shown when the part has any
  function threeD() {
    // What was asked for (or chosen from the shape), and whether it could be done
    const on = !!S.plan.mode3d, done = !!S.plan.did3d;
    if (!(S.plan.offer3d ?? (on || (S.plan.curved ?? S.plan.analysis.sloped)))) return '';
    return `<div class="ncc-op" style="margin-bottom: 10px">
        <div class="ncc-op-icon" style="background: color-mix(in srgb, ${OP_COLORS.finish3d} 16%, transparent); color: ${OP_COLORS.finish3d}">${ICONS.finish3d}</div>
        <div class="ncc-op-text"><div class="ncc-op-title">Cut curved faces in 3D</div><div class="ncc-op-sub">${!on ? 'Off: sloped and curved faces are left square.' : done ? 'Roughed in layers, then a ball end mill follows the surface.' : 'On, but no end mill is long enough: cut in 2.5D for now.'}</div></div>
        <button class="ncc-toggle" type="button" role="switch" aria-checked="${on}" aria-label="Cut curved faces in 3D" data-toggle="3d"></button>
      </div>`;
  }

  // Step 3's view: every operation on the part in its color; the tapped one
  // stands out, the rest fade.
  function showOpsView() {
    const ops = (S.plan?.ops || []).filter((o) => o.enabled && o.kind !== 'face');
    const overlays = S.drawing ? (ops.length ? drawingLines() : drawingLines(0.25)) : ops.flatMap((o) => {
      const dim = S.focusOp && S.focusOp !== o.id;
      if (o.kind === 'chamfer') return o.show.map((v) => ({ loops: v.loops, z: v.z + 0.05, color: OP_COLORS.chamfer, opacity: dim ? 0.2 : 1, top: v.z }));
      const loops = o.region || (o.centers || []).map((c) => circle(c));
      return { loops, z: o.kind === 'cutout' ? o.zTop + 0.05 : Math.max(o.zBottom, 0) + 0.05, color: OP_COLORS[o.kind], dashed: o.kind === 'cutout', opacity: dim ? 0.2 : 1, top: o.zTop };
    });
    viewer.keepCamera = shownPart === S.part?.positions;
    viewer.showPart(S.part, overlays);
    shownPart = S.part?.positions;
    shownResult = null; shownZero = null;
    viewer.onFrame = null; viewer.onMarker = null; viewer.onPick = null;
  }

  function toolChoices(o) {
    if (o.kind === 'trace') return N.traceTools(S.tools);
    const kinds = o.kind === 'drill' ? ['drill'] : o.kind === 'face' ? ['surfacing', 'flat'] : o.kind === 'finish3d' ? ['ball', 'bullnose', 'flat'] : o.kind === 'chamfer' ? ['vbit', 'chamfer'] : o.kind === 'thread' ? ['threadmill'] : ['flat'];
    const list = S.tools.filter((t) => kinds.includes(t.kind) && (o.angle == null || Math.abs(t.angle / 2 - o.angle) <= 1.5)).sort((a, b) => b.diameter - a.diameter);
    return list.some((t) => t.id === o.tool.id) ? list : [o.tool, ...list];
  }

  // ---------- step 4 ----------
  function stepPreview() {
    const r = S.result;
    const p = r?.plan;
    const used = p ? N.toolsUsed(p) : [];
    const changes = p ? p.ops.filter((o) => o.enabled).reduce((n, o, i, a) => n + (i > 0 && a[i - 1].tool.id !== o.tool.id ? 1 : 0), 0) : 0;
    return `
      <div class="ncc-card ncc-viewcard ncc-grow">
        <div data-viewer></div>
        <div class="ncc-play" data-playbar>${playbar()}</div>
      </div>
      <div class="ncc-col ncc-side">
        <div class="ncc-card ncc-stats">
          <div class="ncc-stat"><b class="ncc-mono">${p ? Math.max(1, Math.round(r.seconds / 60)) : '–'}<span> min</span></b><span>Run time</span></div>
          <div class="ncc-stat"><b class="ncc-mono">${used.length || '–'}</b><span>Tools</span></div>
          <div class="ncc-stat"><b class="ncc-mono">${p ? changes : '–'}</b><span>Tool changes</span></div>
        </div>
        <div class="ncc-card"><div class="ncc-label">Checked</div>${checks()}</div>
        ${S.slow ? `<div class="ncc-hint">${ICONS.info}<span>${esc(S.slow)}</span></div>` : ''}
        <div class="ncc-card">
          <div class="ncc-mono ncc-row-sub" style="margin: 0">${esc(programName())}${r ? ` · ${(r.gcode.split('\n').length - 1).toLocaleString()} lines` : ''}</div>
          <div class="ncc-row" title="Also save each program you load to File Manager › ncCAM"><div class="ncc-row-text"><div class="ncc-row-title">Save to File Manager</div><div class="ncc-row-sub">${S.saveToFm ? 'Load into ncSender also saves it in ncCAM.' : 'Off: only loaded.'}</div></div><button class="ncc-toggle" type="button" role="switch" aria-checked="${!!S.saveToFm}" aria-label="Save to File Manager" data-toggle="savefm"></button></div>
        </div>
      </div>`;
  }

  const programName = () => `${(S.fileName || 'part').replace(/\.(step|stp|stl|3mf|svg|dxf)$/i, '')}.nc`;

  function checks() {
    const c = S.simChecks;
    if (!c) return `<div class="ncc-row-sub">${S.result ? 'Checking…' : 'Waiting for the toolpaths…'}<span class="ncc-elapsed" data-elapsed></span></div>`;
    return c.items.map((i) => `<div class="ncc-check"><span class="ncc-ck ${i.state}">${i.state === 'bad' ? ICONS.cross : i.state === 'info' ? '!' : ICONS.check}</span><span>${esc(i.text)}</span></div>`).join('');
  }

  // ---------- playback ----------
  const PLAY = { ops: [], moves: null, opOf: null, cum: null, total: 0, t: 0, i: 1, playing: false, speed: 5, hm: null, stamps: [], colors: [], cursor: null, goal: null };

  function playbar() {
    if (!S.result) return '';
    const p = S.result.plan;
    const ops = p.ops.filter((o) => o.enabled && o.track);
    const total = PLAY.total || 1;
    const cur = ops[Math.max(0, PLAY.opIndexAt?.(PLAY.t) ?? 0)];
    return `<button class="ncc-playbtn" type="button" data-act="play" aria-label="${PLAY.playing ? 'Pause' : 'Play'}">${PLAY.playing ? ICONS.pause : ICONS.play}</button>
      <div class="ncc-track">
        <div class="ncc-bar" data-scrub role="slider" aria-label="Position in the program" aria-valuemin="0" aria-valuemax="${Math.round(total)}" aria-valuenow="${Math.round(PLAY.t)}">
          ${ops.map((o) => `<i style="width: ${((o.seconds || 0) / total) * 100}%; background: ${OP_COLORS[o.kind]}"></i>`).join('')}
          <b style="width: ${(PLAY.t / total) * 100}%"></b><em style="left: ${(PLAY.t / total) * 100}%"></em>
        </div>
        <div class="ncc-row" style="font-size: 12px; color: var(--color-text-secondary)"><span data-pb="step">${stepText(ops, cur)}</span><span class="ncc-mono" data-pb="clock">${clock(PLAY.t)} / ${clock(total)}</span></div>
      </div>
      <div class="ncc-seg" style="padding: 3px" role="group" aria-label="Speed">${[[1, 'Slow'], [5, 'Normal'], [25, 'Fast']].map(([v, l]) => `<button type="button" style="padding: 6px 8px" class="${PLAY.speed === v ? 'sel' : ''}" data-speed="${v}">${l}</button>`).join('')}</div>`;
  }

  function previewOverlay() {
    return `<div class="ncc-overlay tr">
      <button class="ncc-chip ${viewer.paths?.visible !== false && S.showPaths ? 'on' : ''}" type="button" data-act="paths">Toolpaths</button>
      ${S.drawing ? '' : `<button class="ncc-chip ${S.showPart ? 'on' : ''}" type="button" data-act="ghost">Part</button>`}
    </div>`;
  }

  let shownResult = null;
  function showPreview() {
    if (shownResult === S.result) { syncOverlays(); return; }
    shownResult = S.result;
    shownPart = null; shownZero = null;
    viewer.onMarker = null; viewer.onPick = null;
    const p = S.result.plan;
    const ops = p.ops.filter((o) => o.enabled && o.track);
    // A coarser grid on a small computer: half the cutting to show
    const cell = N.HeightMap.cellFor(p.stock, smallHere() ? 380 * 380 : 520 * 520);
    PLAY.ops = ops;
    PLAY.hm = N.edgeMap(new N.HeightMap(p.stock, cell));
    PLAY.colors = p.ops.map((o) => new Color(OP_COLORS[o.kind]));
    PLAY.stamps = p.ops.map((o) => N.toolStamp(o.tool, cell));
    // One list of moves with the time each one ends
    let n = 0;
    for (const o of ops) n += o.track.length / 4;
    PLAY.moves = new Float32Array(n * 4); PLAY.opOf = new Uint16Array(n); PLAY.cum = new Float64Array(n);
    let k = 0, t = 0, prev = null;
    const rapid = S.maxRapid || 5000;
    for (const o of ops) {
      const oi = p.ops.indexOf(o);
      for (let i = 0; i < o.track.length; i += 4, k++) {
        PLAY.moves.set(o.track.subarray(i, i + 4), k * 4);
        PLAY.opOf[k] = oi;
        if (prev) {
          const d = Math.hypot(o.track[i] - prev[0], o.track[i + 1] - prev[1], o.track[i + 2] - prev[2]);
          t += (d / (o.track[i + 3] > 0 ? o.track[i + 3] : rapid)) * 60;
        }
        prev = [o.track[i], o.track[i + 1], o.track[i + 2]];
        PLAY.cum[k] = t;
      }
    }
    PLAY.total = t;
    PLAY.opIndexAt = (time) => { const i = Math.min(n - 1, lowerBound(PLAY.cum, time)); return ops.indexOf(p.ops[PLAY.opOf[i]]); };
    PLAY.t = 0; PLAY.i = 1; PLAY.cursor = null; PLAY.toolOp = -1; PLAY.snaps = []; PLAY.goal = null; PLAY.cutT = 0;
    viewer.showStock(PLAY.hm, STOCK_COLORS[p.job.material] || STOCK_COLORS.mdf, S.drawing ? null : S.part);
    // Fit the stock and everywhere a cutting edge goes (a facing bit runs
    // well past a small part's edges), so the bit never fills the view
    {
      const hm = PLAY.hm, lo = [hm.x0, hm.y0, hm.bottom], hi = [hm.x0 + (hm.nx - 1) * hm.cell, hm.y0 + (hm.ny - 1) * hm.cell, hm.top];
      for (const o of ops) {
        const r = o.tool.diameter / 2;
        for (let i = 0; i < o.track.length; i += 4) {
          if (o.track[i + 3] === 0) continue;
          lo[0] = Math.min(lo[0], o.track[i] - r); hi[0] = Math.max(hi[0], o.track[i] + r);
          lo[1] = Math.min(lo[1], o.track[i + 1] - r); hi[1] = Math.max(hi[1], o.track[i + 1] + r);
        }
      }
      viewer.frame(lo, hi);
    }
    viewer.showPaths(ops);
    S.showPaths = S.showPaths ?? false;
    syncOverlays();
    placeTool(0);
    // Speed so the whole job plays in about 40 s at 20x
    // Slow is the machine's own pace, Normal 5x, Fast 25x; a long job is
    // sped up so Normal never takes more than 10 minutes
    PLAY.speed = 5;
    PLAY.rate = Math.max(1, PLAY.total / 600 / 5);
    viewer.onFrame = frame;
    runChecks(p);
    // Waits for Play: the uncut stock first
    PLAY.playing = false;
    updatePlaybar();
  }

  function syncOverlays() {
    if (viewer.paths) viewer.paths.visible = !!S.showPaths;
    if (viewer.partGhost) viewer.partGhost.visible = !!S.showPart;
  }

  function lowerBound(arr, v) {
    let lo = 0, hi = arr.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] < v) lo = m + 1; else hi = m; }
    return lo;
  }

  const moveAt = (k) => ({ x: PLAY.moves[k * 4], y: PLAY.moves[k * 4 + 1], z: PLAY.moves[k * 4 + 2], r: PLAY.moves[k * 4 + 3] === 0 });

  // Cuts everything up to time t, or what fits before `deadline` (then the
  // rest on the next frames); returns the rows that changed and whether it
  // got to t.
  function advance(t, deadline = Infinity) {
    const hm = PLAY.hm, n = PLAY.cum.length;
    let j0 = Infinity, j1 = -1;
    const touch = (a, b, oi) => {
      const rad = (S.result.plan.ops[oi].tool.diameter / 2) / hm.cell + 3;
      const ja = Math.floor((Math.min(a.y, b.y) - hm.y0) / hm.cell - rad), jb = Math.ceil((Math.max(a.y, b.y) - hm.y0) / hm.cell + rad);
      j0 = Math.min(j0, Math.max(0, ja)); j1 = Math.max(j1, Math.min(hm.ny - 1, jb));
    };
    let count = 0;
    while (PLAY.i < n && PLAY.cum[PLAY.i] <= t) {
      if ((++count & 31) === 0 && performance.now() > deadline) { PLAY.cutT = PLAY.cum[PLAY.i - 1]; return [j0, j1, false]; }
      // The stock as it is at each operation's start and every tenth of the
      // program: going back replays only from the nearest
      if (!PLAY.cursor && (PLAY.opOf[PLAY.i] !== PLAY.opOf[PLAY.i - 1] || Math.floor((PLAY.cum[PLAY.i] / PLAY.total) * 10) > Math.floor((PLAY.cum[PLAY.i - 1] / PLAY.total) * 10))) snapshot();
      const a = PLAY.cursor || moveAt(PLAY.i - 1), b = moveAt(PLAY.i), oi = PLAY.opOf[PLAY.i];
      if (!b.r) { N.cutMoveExact(hm, S.result.plan.ops[oi].tool, a, b, oi); touch(a, b, oi); }
      PLAY.cursor = null;
      PLAY.i++;
    }
    // Part way along the next move
    if (PLAY.i < n && t > PLAY.cum[PLAY.i - 1]) {
      const a = PLAY.cursor || moveAt(PLAY.i - 1), b = moveAt(PLAY.i), oi = PLAY.opOf[PLAY.i];
      const t0 = PLAY.cum[PLAY.i - 1], f = (t - t0) / (PLAY.cum[PLAY.i] - t0 || 1);
      const start = moveAt(PLAY.i - 1);
      const m = { x: start.x + (b.x - start.x) * f, y: start.y + (b.y - start.y) * f, z: start.z + (b.z - start.z) * f };
      if (!b.r) { N.cutMoveExact(hm, S.result.plan.ops[oi].tool, a, m, oi); touch(a, m, oi); }
      PLAY.cursor = m;
    }
    PLAY.cutT = t;
    return [j0, j1, true];
  }

  function placeTool(t) {
    const n = PLAY.cum.length;
    if (!n) return;
    const i = Math.min(n - 1, lowerBound(PLAY.cum, t));
    const oi = PLAY.opOf[i];
    if (oi !== PLAY.toolOp) {
      const op = S.result.plan.ops[oi];
      viewer.setTool(op.tool, op.zTop - op.zBottom);
      PLAY.toolOp = oi;
    }
    // Where the tool is at t (the stock may still be catching up)
    const a = moveAt(Math.max(0, i - 1)), b = moveAt(i), t0 = i > 0 ? PLAY.cum[i - 1] : 0;
    const f = i > 0 ? Math.max(0, Math.min(1, (t - t0) / (PLAY.cum[i] - t0 || 1))) : 1;
    viewer.moveTool(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, a.z + (b.z - a.z) * f);
  }

  let lastFrame = 0, lastBar = 0, lastStock = 0;
  const dirty = [Infinity, -1];
  // ms of cutting a frame: little while dragging (it stays smooth), a lot
  // once let go (it catches up about as fast as cutting it all at once)
  const CUT_BUDGET = { drag: 12, catchUp: 250 };
  function frame(now) {
    const dt = lastFrame ? Math.min(0.1, (now - lastFrame) / 1000) : 0;
    lastFrame = now;
    if (!PLAY.cum) return;
    if (PLAY.playing) { PLAY.t = Math.min(PLAY.total, PLAY.t + dt * PLAY.speed * PLAY.rate); PLAY.goal = PLAY.t; }
    if (PLAY.goal == null) return;
    // The stock catches up a slice a frame, so the view never freezes
    const [j0, j1, done] = advance(PLAY.goal, performance.now() + (PLAY.dragging || PLAY.playing ? CUT_BUDGET.drag : CUT_BUDGET.catchUp));
    // Redrawing the stock costs as much as cutting: while catching up, a
    // few times a second; playing, every frame
    dirty[0] = Math.min(dirty[0], j0); dirty[1] = Math.max(dirty[1], j1);
    if (done || PLAY.playing || now - lastStock > 250) {
      viewer.refreshStock(dirty[0], dirty[1], PLAY.colors);
      dirty[0] = Infinity; dirty[1] = -1; lastStock = now;
    }
    if (done) PLAY.goal = null;
    if (!PLAY.playing) return;
    placeTool(PLAY.t);
    if (PLAY.t >= PLAY.total) { PLAY.playing = false; updatePlaybar(); }
    else if (now - lastBar > 200) { lastBar = now; updatePlaybar(); }
  }

  // The stock as it is when each operation starts, so going back only
  // replays from the nearest one
  const SNAP_KEYS = ['h', 'op', 'sx', 'sy', 'wx', 'wy', 'gap', 'deep'];
  function snapshot() {
    if (PLAY.snaps.some((sn) => sn.i === PLAY.i)) return;
    PLAY.snaps.push({ i: PLAY.i, data: SNAP_KEYS.map((k) => PLAY.hm[k].slice()) });
  }

  function seek(t) {
    t = Math.max(0, Math.min(PLAY.total, t));
    // Going back from where the stock is cut to: from the nearest snapshot
    if (t < (PLAY.cutT ?? 0)) {
      const sn = PLAY.snaps.filter((x) => PLAY.cum[x.i - 1] <= t).sort((a, b) => b.i - a.i)[0];
      if (sn) { SNAP_KEYS.forEach((k, q) => PLAY.hm[k].set(sn.data[q])); PLAY.i = sn.i; }
      else {
        PLAY.hm.h.fill(PLAY.hm.top); PLAY.hm.op.fill(0); PLAY.hm.sx.fill(0); PLAY.hm.sy.fill(0); PLAY.hm.wx.fill(0); PLAY.hm.wy.fill(0); PLAY.hm.gap.fill(Infinity); PLAY.hm.deep.fill(-Infinity);
        PLAY.i = 1;
      }
      PLAY.cursor = null;
      PLAY.cutT = PLAY.i > 1 ? PLAY.cum[PLAY.i - 1] : 0;
      viewer.refreshStock(0, PLAY.hm.ny - 1, PLAY.colors);
    }
    // The tool and the bar go there now; the stock follows a slice a frame
    PLAY.goal = t;
    PLAY.t = t;
    placeTool(t);
    updatePlaybar();
  }

  const stepText = (ops, cur) => (cur ? `Step ${ops.indexOf(cur) + 1} of ${ops.length} · ${esc(cur.label)} · T${N.toolNumber(cur.tool, S.numbering)}` : '');

  // Built once per program, then only the moving parts change: replacing
  // the buttons every frame lost clicks that pressed one copy and released
  // on the next.
  function updatePlaybar() {
    const bar = root.querySelector('[data-playbar]');
    if (!bar) return;
    if (bar._result !== S.result || bar._total !== PLAY.total || !bar.querySelector('[data-scrub]')) { bar.innerHTML = playbar(); bar._result = S.result; bar._total = PLAY.total; return; }
    const ops = S.result.plan.ops.filter((o) => o.enabled && o.track);
    const total = PLAY.total || 1, pct = `${(PLAY.t / total) * 100}%`;
    const cur = ops[Math.max(0, PLAY.opIndexAt?.(PLAY.t) ?? 0)];
    const scrub = bar.querySelector('[data-scrub]');
    scrub.querySelector('b').style.width = pct;
    scrub.querySelector('em').style.left = pct;
    scrub.setAttribute('aria-valuenow', String(Math.round(PLAY.t)));
    const set = (el, v) => { if (el && el.innerHTML !== v) el.innerHTML = v; };
    set(bar.querySelector('[data-pb="step"]'), stepText(ops, cur));
    set(bar.querySelector('[data-pb="clock"]'), `${clock(PLAY.t)} / ${clock(total)}`);
    const play = bar.querySelector('[data-act="play"]');
    const label = PLAY.playing ? 'Pause' : 'Play';
    if (play.getAttribute('aria-label') !== label) { play.setAttribute('aria-label', label); play.innerHTML = PLAY.playing ? ICONS.pause : ICONS.play; }
    for (const btn of bar.querySelectorAll('[data-speed]')) btn.classList.toggle('sel', +btn.dataset.speed === PLAY.speed);
  }

  // The whole program cut once, up front, for the checks.
  function runChecks(p) {
    setTimeout(() => {
      if (S.result?.plan !== p) return;
      // Simulated in the engine's worker with the toolpaths, off this page
      const collisions = S.result?.collisions || [];
      const items = [];
      items.push(collisions.length
        ? { state: 'bad', text: `${collisions.length} fast move${collisions.length > 1 ? 's go' : ' goes'} into the material (${[...new Set(collisions.map((c) => p.ops.find((o) => o.id === c.op)?.label))].join(', ')}).` }
        : { state: 'ok', text: 'No fast moves through the material' });
      if (S.travel) {
        const fits = p.stock.width <= S.travel.x && p.stock.depth <= S.travel.y;
        items.push(fits ? { state: 'ok', text: 'The stock fits inside your machine’s travel' } : { state: 'bad', text: `The stock is bigger than your machine’s travel (${n(S.travel.x)} × ${L(S.travel.y)}).` });
      }
      const used = N.toolsUsed(p);
      items.push(used.every((t) => t.fluteLength)
        ? { state: 'ok', text: 'Every tool is long enough for its depth' }
        : { state: 'info', text: 'Some tools have no cutting length in the Tool Library, so their depth isn’t checked.' });
      const cut = p.ops.find((o) => o.kind === 'cutout' && o.enabled);
      if (cut) items.push({ state: 'ok', text: `The cut-out goes ${L(p.job.throughDepth, S.units === 'in' ? 3 : 1)} into the spoilboard${p.job.tabs.enabled ? `, with ${p.job.tabs.count} tabs` : ''}` });
      if (p.warnings.some((w) => w.kind === 'undercut')) items.push({ state: 'info', text: 'Some features are on the other side. Cut this side, then turn the part over and make a program for that side. Pins (the Spoilboard Toolbox plugin can set them up) put it back in the same place.' });
      S.simChecks = { ok: !items.some((i) => i.state === 'bad'), items };
      render();
    }, 50);
  }

  // ---------- events ----------
  const go = (n) => {
    if (n < 1 || n > 4 || n > S.maxStep + 1) return;
    if (n === 4 && S.step !== 4) { PLAY.playing = false; S.step = 4; S.maxStep = 4; render(); replan(true); return; }
    S.step = n; S.maxStep = Math.max(S.maxStep, n);
    if (n !== 4) PLAY.playing = false;
    render();
  };

  const changed = () => { S.maxStep = Math.min(S.maxStep, Math.max(S.step, 3)); S.result = null; replan(false); };

  root.addEventListener('click', (e) => {
    const row = e.target.closest('[data-focus]');
    if (row && !e.target.closest('button, select')) { S.focusOp = S.focusOp === row.dataset.focus ? null : row.dataset.focus; render(); return; }
    const t = e.target.closest('button, [data-scrub]');
    if (!t || t.disabled) return;
    const d = t.dataset;
    if (d.go) return go(+d.go);
    if (d.up) return orient(d.up).catch((err) => { S.error = err.message; render(); });
    if (d.material) { S.job.material = d.material; Object.assign(S.job.tabs, N.tabDefaults(d.material)); return changed(); }
    if (d.zero) { S.job.zero.xy = d.zero; return changed(); }
    if (d.z) { S.job.zero.z = d.z; return changed(); }
    if (d.finish) { S.job.finish = d.finish; return changed(); }
    if (d.toggle === 'fit') {
      const st = S.plan?.stock;
      S.job.stock.fit = !S.job.stock.fit;
      if (!S.job.stock.fit && st) Object.assign(S.job.stock, { width: st.width, depth: st.depth, thickness: st.thickness });
      return changed();
    }
    if (d.traceReset !== undefined) { S.job.trace = { depth: S.job.trace?.depth, manual: true }; return changed(); }
    if (d.toggle === 'manual') { S.job.trace = { ...S.job.trace, manual: !S.job.trace?.manual }; return changed(); }
    if (d.toggle === 'lock') { S.lock = !S.lock; remember(); return render(); }
    if (d.scale === 'reset') return rescale({ scale: [1, 1, 1] });
    if (d.scale === 'inch') return rescale({ scale: [N.units.INCH, N.units.INCH, N.units.INCH] });
    if (d.toggle === 'tabs') { S.job.tabs.enabled = !S.job.tabs.enabled; return changed(); }
    if (d.toggle === 'pilots') { S.job.drillPilots = S.job.drillPilots === false; return changed(); }
    if (d.toggle === 'savefm') {
      S.saveToFm = !S.saveToFm;
      render();
      // Not kept: on for this program only, and said so
      return savePrefs({ saveToFileManager: S.saveToFm }).then((ok) => ok || flash('Couldn’t remember Save to File Manager for next time.'));
    }
    if (d.toggle === 'chamfer') {
      const c = S.job.chamfer || {};
      S.job.chamfer = c.size > 0 ? { ...c, last: c.size, size: 0 } : { edges: 'all', ...c, size: c.last || CHAMFER.size };
      return changed();
    }
    if (d.chamferEdges) { S.job.chamfer.edges = d.chamferEdges; return changed(); }
    if (d.toggle === '3d') { S.job.surface3d = !S.plan?.mode3d; S.job.disabled = {}; S.job.toolOverride = {}; return changed(); }
    if (d.op) { S.job.disabled[d.op] = !S.job.disabled[d.op]; return changed(); }
    if (d.speed) { PLAY.speed = +d.speed; return updatePlaybar(); }
    if (d.act === 'play') {
      if (PLAY.t >= PLAY.total) seek(0);
      PLAY.playing = !PLAY.playing; lastFrame = 0;
      return updatePlaybar();
    }
    if (d.act === 'paths') { S.showPaths = !S.showPaths; syncOverlays(); t.classList.toggle('on', S.showPaths); return; }
    if (d.act === 'ghost') { S.showPart = !S.showPart; syncOverlays(); t.classList.toggle('on', S.showPart); return; }
    if (d.act === 'close') return close();
    if (d.recentOpen) return openRecent(d.recentOpen);
    if (d.forget) return store.forget(d.forget, S.recent).then((l) => { S.recent = l; render(); });
    if (d.act === 'load') return loadProgram(t);
  });

  // Scrubbing the bar
  root.addEventListener('pointerdown', (e) => {
    const bar = e.target.closest('[data-scrub]');
    if (!bar || !PLAY.cum) return;
    const was = PLAY.playing;
    PLAY.playing = false;
    PLAY.dragging = true;
    // The bar is redrawn on every seek, so measure the one on screen now;
    // at most one seek per frame while dragging
    const at = (x) => { const r = root.querySelector('[data-scrub]').getBoundingClientRect(); if (r.width > 0) seek(((x - r.left) / r.width) * PLAY.total); };
    at(e.clientX);
    let pending = null;
    const move = (ev) => {
      if (pending === null) requestAnimationFrame(() => { const x = pending; pending = null; at(x); });
      pending = ev.clientX;
    };
    const up = () => { PLAY.dragging = false; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); PLAY.playing = was && PLAY.t < PLAY.total; lastFrame = 0; updatePlaybar(); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  });

  root.addEventListener('change', (e) => {
    const t = e.target;
    // A unit field commits each value once: Enter commits it, then the
    // browser's own change event can follow before the dialog redraws
    if (t.matches('input[data-unit]')) {
      if (t.dataset.done === t.value) return;
      t.dataset.done = t.defaultValue = t.value;
    }
    if (t.matches('[data-file]')) return openFile(t.files[0]);
    // Typed or stepped: the number of tabs, a tab's size, the chamfer's width
    if (t.dataset.tabcount !== undefined) {
      const v = Math.round(parseFloat(t.value.replace(',', '.')));
      if (!Number.isFinite(v)) return render();
      S.job.tabs.count = Math.max(1, Math.min(12, v));
      return changed();
    }
    if (t.dataset.tabsize) {
      const v = mmOf(t), k = tab();
      if (!v) return render();
      S.job.tabs[t.dataset.tabsize] = Math.max(k.min, Math.min(k.max, Math.round(v / k.grid) * k.grid));
      return changed();
    }
    if (t.dataset.chamfersize !== undefined) {
      const v = mmOf(t), c = S.job.chamfer;
      if (!v) return render();
      c.size = Math.max(CHAMFER.min, Math.min(CHAMFER.max, v)); c.last = c.size;
      return changed();
    }
    if (t.matches('[data-recent]')) return t.value && openRecent(t.value);
    if (t.dataset.tool) { S.job.toolOverride[t.dataset.tool] = +t.value || t.value; return changed(); }
    if (t.dataset.size) {
      const k = +t.dataset.size, v = mmOf(t);
      if (!(v && S.analysis?.size[k] > 0)) return render();
      const f = v / S.analysis.size[k];
      if (Math.abs(f - 1) < 1e-9) return render();
      return rescale({ by: S.lock ? [f, f, f] : [0, 1, 2].map((i) => (i === k ? f : 1)) });
    }
    if (t.dataset.traceSet) {
      const v = textToMm(t.value, imperial(), t.dataset.traceSet === 'stepdown' ? 'length' : 'feed');
      if (v > 0) S.job.trace = { ...S.job.trace, [t.dataset.traceSet]: t.dataset.traceSet === 'stepdown' ? v : Math.round(v) };
      return changed();
    }
    if (t.dataset.traceRpm !== undefined) {
      const v = Math.round(parseFloat(t.value.replace(',', '.')));
      if (v > 0) S.job.trace = { ...S.job.trace, rpm: v };
      return changed();
    }
    if (t.hasAttribute('data-trace-depth')) {
      const v = mmOf(t);
      if (v) S.job.trace = { ...S.job.trace, depth: Math.max(N.TRACE.min, Math.min(N.TRACE.max, v)) };
      return changed();
    }
    if (t.dataset.stock) {
      const v = mmOf(t);
      if (v) S.job.stock[t.dataset.stock] = v;
      return changed();
    }
  });

  // Unit fields: typed units become the machine's on leaving or Enter, and
  // arrow keys step. A stepped value commits on leaving or Enter (the
  // browser's change event only follows typing). A change that was already
  // committed redrew the dialog, so its old field isn't here any more.
  wireUnitFields(root, { imperial });
  const commitUnit = (t) => { if (t?.isConnected && t.matches('input[data-unit]') && t.value !== t.defaultValue) t.dispatchEvent(new Event('change', { bubbles: true })); };
  root.addEventListener('focusout', (e) => commitUnit(e.target));
  root.addEventListener('keydown', (e) => { if (e.key === 'Enter') commitUnit(e.target); });

  root.addEventListener('dragover', (e) => { const z = e.target.closest('[data-drop]'); if (z) { e.preventDefault(); z.classList.add('over'); } });
  root.addEventListener('dragleave', (e) => { const z = e.target.closest('[data-drop]'); if (z) z.classList.remove('over'); });
  root.addEventListener('drop', (e) => {
    const z = e.target.closest('[data-drop]');
    if (!z) return;
    e.preventDefault();
    openFile(e.dataTransfer.files[0]);
  });

  function flash(text) {
    S.toast = text; render();
    setTimeout(() => { if (S.toast === text) { S.toast = ''; render(); } }, 2600);
  }

  // Loads the program; with Save to File Manager on, also saves it (as
  // QuickCut: the free name is looked up while it loads, and the save is
  // done before the dialog closes, or it would be abandoned)
  async function loadProgram(btn) {
    btn.disabled = true;
    const saving = !!S.saveToFm;
    const lookup = saving ? freePath(programName()).catch((e) => e) : null;
    try {
      const res = await api.post('/api/gcode-files/load-temp', { filename: programName(), content: S.result.gcode });
      if (!res.ok) throw new Error(`ncSender said ${res.status}`);
      if (saving) {
        try {
          const path = await lookup;
          if (path instanceof Error) throw path;
          const saved = await api.post('/api/gcode-files/file/save', { path, content: S.result.gcode });
          if (!saved.ok) throw new Error(`save failed (${saved.status})`);
        } catch (e) {
          alert(`The program was loaded, but saving it to File Manager failed: ${e.message}`);
        }
      }
      close();
    } catch (e) {
      btn.disabled = false;
      flash(`Couldn’t load the program: ${e.message}`);
    }
  }

  // The first name not taken in File Manager's ncCAM folder, from one
  // listing (asking for each name logged a 404 for every free one)
  async function freePath(name) {
    const stem = name.replace(/\.nc$/, '');
    const taken = new Set();
    const walk = (list) => { for (const e of list || []) { if (e.type === 'folder') walk(e.children); else taken.add(e.path); } };
    walk((await api.get('/api/gcode-files'))?.tree);
    for (let n = 1; n < 1000; n++) {
      const path = `ncCAM/${n < 2 ? name : `${stem} (${n}).nc`}`;
      if (!taken.has(path)) return path;
    }
    throw new Error('too many saved copies');
  }

  function close() {
    PLAY.playing = false;
    window.postMessage({ type: 'close-plugin-dialog' }, '*');
  }

  render();
  // For the headless checks in dev/
  window.__nccam = { S, PLAY, viewer, seek: (t) => seek(t) };
}

function circle(c, n = 48) {
  return Array.from({ length: n }, (_, i) => [c.x + (c.d / 2) * Math.cos((i / n) * 2 * Math.PI), c.y + (c.d / 2) * Math.sin((i / n) * 2 * Math.PI)]);
}
