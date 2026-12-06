## What's Changed

### 🐛 Fixes
- **3D parts drill their round holes.** A part cut in 3D never looked for holes, so a round hole straight through (a knob's bolt hole) was left to the smaller end mill's cleanup and stayed uncut when no end mill was narrow and long enough, even with a drill of its size in the Tool Library. Such holes are now drilled from the top with that drill.
- **The 3D switch stays once turned off.** Turning off **Cut curved faces in 3D** on some parts (sloped faces that then read as chamfers) hid the switch, and reopening the part never brought it back. It now stays, to turn 3D back on.
