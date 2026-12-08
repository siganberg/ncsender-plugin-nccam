// A drawing (an SVG or DXF, see vector.js) to a plan: one operation that
// follows every line with the tool's centre on it, to a set depth. The plan
// has the same shape as a part's (plan.js), so the toolpaths, the G-code,
// the run time and the preview treat it the same.
import { feeds, materialKey, spins } from './tools.js';
import { len } from './units.js';
import { stockBox, zeroPoint } from './plan.js';

export const TRACE = { depth: 1, min: 0.1, max: 25, thickness: 12 };

// Bits that can follow a line: not drills, surfacing or shaped bits, thread
// mills or lasers
const NOT_TRACING = new Set(['drill', 'surfacing', 'threadmill', 'laser', 'profile', 'bullnose']);
// Sharpest V-bit first, then a pen or knife, then the smallest round or flat bit
const RANK = { vbit: 0, chamfer: 0, pen: 1, 'drag knife': 2, ball: 3, flat: 4 };
export function traceTools(tools) {
  return tools.filter((t) => !NOT_TRACING.has(t.kind)).sort((a, b) => (RANK[a.kind] ?? 5) - (RANK[b.kind] ?? 5) || (a.angle || 0) - (b.angle || 0) || a.diameter - b.diameter);
}

export function drawingAnalysis(drawing, thickness = 0) {
  let length = 0;
  for (const p of drawing.paths) for (let i = 1; i < p.pts.length + (p.closed ? 1 : 0); i++) {
    const a = p.pts[i - 1], b = p.pts[i % p.pts.length];
    length += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return { drawing: true, size: [drawing.size[0], drawing.size[1], thickness], top: thickness, lines: drawing.paths.length, length };
}

// How wide the bit cuts at this depth (a V-bit's cone, a ball's round end)
export function traceWidth(tool, depth) {
  if (tool.kind === 'vbit' || tool.kind === 'chamfer') return Math.min(tool.diameter, 2 * depth * Math.tan(((tool.angle || 90) * Math.PI) / 360));
  if (tool.kind === 'ball') { const r = tool.diameter / 2; return depth >= r ? tool.diameter : 2 * Math.sqrt(depth * (2 * r - depth)); }
  return tool.diameter;
}

// The most a tooth may bite along a line (mm): a shallow line removes so
// little that this, not the bit's usual feed, is what limits it
const TRACE_CHIP = { softwood: 0.15, hardwood: 0.12, mdf: 0.15, foam: 0.2, hdpe: 0.12, acrylic: 0.08, polycarbonate: 0.08, aluminum: 0.02 };
// What the bit removes at this depth, seen end on (mm²)
function traceArea(tool, depth) {
  const w = traceWidth(tool, depth);
  if (tool.kind === 'vbit' || tool.kind === 'chamfer') return (w * depth) / 2;
  if (tool.kind === 'ball') return (w * depth * 2) / 3;
  return w * depth;
}

export function planDrawing(drawing, tools, job, limits = {}) {
  job = { ...job, material: materialKey(job.material) };
  const L = (v, d) => len(v, job.units, d);
  const thickness = Math.max(0.1, Number(job.stock?.thickness) || TRACE.thickness);
  const analysis = drawingAnalysis(drawing, thickness);
  const stock = stockBox(analysis, job);
  const warnings = (drawing.notes || []).map((text) => ({ kind: 'drawing', text }));
  const asked = Number(job.trace?.depth) > 0 ? Number(job.trace.depth) : TRACE.depth;
  const depth = Math.min(asked, thickness);
  if (asked > thickness + 1e-9) warnings.push({ kind: 'drawing', text: `The depth is more than the stock's thickness, so the lines are cut ${L(depth)} deep (through).` });

  const choices = traceTools(tools);
  const tool = choices.find((t) => t.id === job.toolOverride?.trace) || choices[0];
  const ops = [];
  if (!tool) warnings.push({ kind: 'notool', text: 'No bit in your Tool Library can trace lines. Add a V-bit, an end mill, a ball end mill, a pen or a drag knife.' });
  else {
    const still = !spins(tool);
    // A V-bit or ball only cuts as wide as it is at this depth: its speeds
    // are those of a bit that wide, and no smaller than a 3 mm one (its
    // tip is far stronger than an end mill that thin)
    const like = still ? tool : { ...tool, diameter: Math.min(tool.diameter, Math.max(3, traceWidth(tool, depth))) };
    const f = feeds(like, job.material, job.finish, limits);
    const top = limits.maxFeed || Infinity;
    // The feed: a pen or knife at a drawing pace; a cutter as much faster
    // than its usual feed as the line is lighter than its usual cut, up to
    // what a tooth may bite and the machine's max rate
    let auto = Math.min(top, 2000);
    if (!still) {
      const passes = Math.max(1, Math.ceil(depth / f.stepdown - 1e-6));
      const lighter = (like.diameter * f.stepdown) / Math.max(1e-6, traceArea(tool, depth / passes));
      auto = Math.min(top, Math.max(f.feed, Math.min(f.feed * lighter, f.rpm * (tool.flutes || 2) * (TRACE_CHIP[job.material] ?? 0.1))));
    }
    // ncCAM's own values, from the material and the bit
    const suggested = {
      rpm: f.rpm, feed: Math.round(auto), stepdown: still ? Infinity : f.stepdown,
      plunge: Math.round(Math.min(limits.maxPlunge || Infinity, 1200, Math.max(f.plunge, auto * 0.3))),
    };
    // Manual: any of them typed by the user instead, within the machine's limits
    const t = job.trace?.manual ? job.trace : {};
    const typed = (v, most = Infinity, least = 0) => (Number(v) > 0 ? Math.max(least, Math.min(most, Number(v))) : null);
    const own = {
      feed: typed(t.feed, top), plunge: typed(t.plunge, limits.maxPlunge || top),
      stepdown: still ? null : typed(t.stepdown, tool.fluteLength > 0 ? tool.fluteLength : Infinity, 0.01),
      rpm: still ? null : typed(t.rpm, limits.maxRpm || Infinity, limits.minRpm || 0),
    };
    const n = analysis.lines;
    ops.push({
      id: 'trace', kind: 'trace', label: n > 1 ? `Trace ${n.toLocaleString('en-US')} lines` : 'Trace the line', tool, enabled: !job.disabled?.trace,
      zTop: stock.top, zBottom: stock.top - depth, lines: drawing.paths, count: n,
      feeds: {
        ...f, rpm: Math.round(own.rpm ?? suggested.rpm), feed: Math.round(own.feed ?? suggested.feed),
        // An untyped plunge follows the feed in use
        plunge: Math.round(own.plunge ?? (own.feed ? Math.min(limits.maxPlunge || Infinity, 1200, Math.max(f.plunge, own.feed * 0.3)) : suggested.plunge)),
        stepdown: own.stepdown ?? suggested.stepdown,
      },
      suggested, manual: !!job.trace?.manual,
      detail: `${L(analysis.length, job.units === 'in' ? 1 : 0)} of lines \u00b7 ${L(depth, job.units === 'in' ? 3 : 1)} deep${still ? '' : ` \u00b7 ${L(traceWidth(tool, depth), job.units === 'in' ? 3 : 1)} wide`}`,
    });
    if (!still && tool.fluteLength > 0 && tool.fluteLength + 1e-6 < depth) warnings.push({ kind: 'drawing', text: `${tool.name} cuts ${L(tool.fluteLength)} deep at most, less than the ${L(depth)} asked for.` });
  }
  return { analysis, stock, zero: zeroPoint(stock, job.zero), ops, warnings, job, drawing: true };
}
