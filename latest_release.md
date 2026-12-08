## What's Changed

### ✨ New Features
- **Open a drawing (SVG or DXF) and trace it.** ncCAM now takes vector drawings as well as 3D parts. A drawing gets its own short wizard: Drawing, Stock & Zero, Trace, Preview & Load. The bit follows the centre of every line to the depth you set, which is what you want for V-carved lines, engraving, pen plots and drag knives.

![A drawing opened in ncCAM](https://raw.githubusercontent.com/siganberg/ncsender-plugin-nccam/main/docs/screenshots/drawing.png)

- **Resize and turn the drawing.** Type a new width or height and the drawing scales with it. A DXF with no units can be switched to inches with one press.
- **Pick the bit and the depth.** V-bits, chamfer bits, pens, drag knives, ball and flat end mills from your Tool Library can trace. With a V-bit, ncCAM shows how wide the line comes out at that depth.
- **Fast feeds for shallow lines.** A shallow line removes very little material, so ncCAM suggests a much higher feed for it, up to your machine's maximum rate.
- **Manual speeds and feeds.** Turn on "Manual speeds and feeds" to type your own feed, plunge, depth per pass and spindle speed. ncCAM's suggestion stays visible, and one press goes back to it.

![Trace step with manual speeds and feeds](https://raw.githubusercontent.com/siganberg/ncsender-plugin-nccam/main/docs/screenshots/trace.png)

- **Preview before you load.** The preview shows the lines being cut into the stock, the same as for 3D parts.

![Preview of the traced drawing](https://raw.githubusercontent.com/siganberg/ncsender-plugin-nccam/main/docs/screenshots/trace-preview.png)

### 🐛 Fixes
- **Size fields no longer cut off long numbers.** The width, depth and height fields are wider.
