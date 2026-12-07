# The 3D scene views (#71)

An experiment: five clearly different ways to put the game's flat paper puppets into a real 3D world, so they can
be compared in play. Open the game with `?scene=1` to `?scene=5`, and press V (keyboard) or Select / Back
(gamepad) to go to the next one. Without `?scene` nothing in this folder is loaded and the game draws as before.
The galleries (`?gallery`, `?fx`, `?sounds`) always use the flat view.

The simulation is the same in every view: the core runs on its 2D ground plane and knows nothing about them.
Trees and rocks are looks only; nothing collides with them.

| View | Paper | Camera | Files |
| --- | --- | --- | --- |
| 1 Billboards | Cards that turn to the camera, tipped back a share of its pitch | Perspective, 40 degrees | `scene1.js`, `scene1.wgsl` |
| 2 Pop-up book | Cards fixed upright on the page, in layers | Perspective, low, fixed angle | `scene2.js`, `scene2.wgsl` |
| 3 Cardboard cutouts | Thick board that writes depth, lit and shadowed by a shadow map | Perspective, turned a little | `scene3.js`, `scene3.wgsl` |
| 4 Tabletop | The flat art undistorted: upright cards stretched to undo the pitch | Orthographic, steep, fixed | `scene4.js`, `scene4.wgsl` |
| 5 Paper world | Thin sheets that write depth, among paper trees and rocks that break | Perspective | `scene5.js`, `scene5.wgsl` |

Each view's own header comment says how it handles movement, attacks, occlusion and ground contact.

## How it fits together

- `index.js` picks the view, cycles it, and gives `src/main.js` the two things that depend on the camera: where
  the mouse points on the ground, and where a floating number goes on the page.
- `kit.js` and `kit.wgsl` are what the views share: the camera maths, the ground's height, where each room's
  props stand, each puppet's motion worked out from the core's animation records, and the frame (ground, ground
  marks, shadows, props, then the paper in the core's order). `mesh.js` builds the props' meshes in code.
- A view is one `sceneN.js` (its camera, props, and `advance`, which poses every puppet each frame) and one
  `sceneN.wgsl` (the hooks `kit.wgsl` calls: `sheetWorld`, `sheetShade`, `decalWorld`, `propWorld`,
  `fs_terrain`, `fs_prop`). A view's shader is the flat renderer's (`src/content.wgsl`, `src/shader.wgsl`),
  then `kit.wgsl`, then its own, so the paper is drawn by the same `paperColor` as the flat game.
- The core's side is small and knows no view: a note per instance (`jr_notes_ptr`) and a wider cull
  (`jr_set_cull`). See the gotcha in [docs/README.md](../../docs/README.md).

## Removing a view, or all of them

To remove one view, delete its two files, renumber the rest so they run from 1, and lower `COUNT` in
`index.js`. To remove the experiment, delete this folder, `tools/scene-shots.mjs`, the `scenes` lines in
`src/main.js` and the scene loop in `tools/smoke.mjs`. The notes in the core can stay or go with it.
