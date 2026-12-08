# ncCAM

An ncSender plugin that turns a 3D part (STEP, STL, 3MF) or a drawing (SVG, DXF) into G-code.

1. **Model**: open a `.step`/`.stp` file and pick the side that faces up (or click a face).
   ncCAM finds the pockets, holes, steps and outline.
2. **Stock & Zero**: material, stock size, where X/Y/Z zero is, holding tabs.
3. **Operations**: one row per operation, each with a tool picked from the Tool Library.
   Switch any off or pick another tool; choose Fast, Balanced or Smooth.
4. **Preview & Load**: the cut plays on a model of the stock as material is removed,
   with checks (fast moves into material, machine travel, tool length). Load it into
   ncSender; with **Save to File Manager** on (remembered, as in QuickCut) it's also
   saved to File Manager › ncCAM.

Length fields take any unit, whatever the machine uses: `1/4"`, `6mm`, `1-1/2 in`,
or a sum like `12mm+1/4"` ([ncsender-unit-input](https://github.com/tmuka/ncsender-unit-input)).
Up/Down step the value (Shift 10, Alt 0.1).

## Drawings (SVG, DXF)

Open an `.svg` or `.dxf` and the wizard becomes **Drawing → Stock & Zero → Trace →
Preview & Load**. The tool follows every line, centred on it, to the depth you set:
engraving, scoring, V-grooves, pen and drag-knife work. Pick any V-bit, end mill,
ball end mill, pen or drag knife from the Tool Library.

- SVG: paths, rectangles, circles, ellipses, lines, polylines, polygons, groups,
  transforms and `<use>`. Sized from `width`/`height` and the `viewBox` (else 96 px
  per inch). Text and pictures aren't traced: convert text to paths first.
- DXF (ASCII): lines, polylines (with arcs), circles, arcs, ellipses, splines and
  blocks. Units from `$INSUNITS`, else millimetres. Lines that meet end to end are
  joined so the tool doesn't lift between them.
- The stock is the drawing's own size by default, so zero is on the drawing's
  edge; switch that off to type the board's size and the drawing sits in the middle.

Filling shapes (pockets) and cutting them out from a drawing aren't done yet.

## What it cuts

2.5D parts cut from the top in one setup: flat floors and vertical walls. Sloped or
curved faces and undercuts are reported, not cut in 3D (yet).

- Flatten the top when the stock is taller than the part
- Pockets (with islands), steps, openings: offset clearing, ramp entry, climb milling
- Pocket corners too tight for the first end mill: a smaller one cleans them
- Holes: a drill of the same size, otherwise an end mill spirals down
- Cut-out around the outline, 0.3 mm into the spoilboard, with tabs
- Balanced and Smooth leave 0.2 mm on the walls, then a finishing pass

The G-code uses only G0/G1, G4, M3/M5, M6 and M30, so it runs on grblHAL, FluidNC
and classic Grbl. T numbers follow Settings → Tool Changer → Tool Numbering.

## Development

```
npm install
npm test            # core tests: plans and cuts the fixtures on a heightmap
npm run build       # src/ -> lib/nccam.js (+ the STEP reader's wasm)
node dev/serve.mjs  # http://localhost:8777: the dialog with a fake ncSender API
node dev/ui-run.mjs # headless walkthrough, screenshots in dist/shots
```

- `src/core`: the CAM core (no DOM): mesh, slicing, planning, toolpaths, G-code, heightmap sim
- `src/engine.js`: runs in a Web Worker: STEP reading (occt-import-js) and planning
- `src/ui`: the wizard and the three.js view
- `tests/fixtures`: STEP parts made by `freecadcmd dev/make-fixtures.py`

STEP reading: [occt-import-js](https://github.com/kovacsv/occt-import-js) (Open CASCADE, LGPL-2.1).
