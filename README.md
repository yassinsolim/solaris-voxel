# Solaris Voxel

A destructible voxel sandbox, ray traced in the browser with WebGL2.

**Play it: https://yassinsolim.github.io/solaris-voxel/**

![Neon Rain Alley at night](docs/neon.webp)

Six small worlds of 128×64×128 voxels, or a `.vox` model of your own, and five tools to take them apart. Everything on screen and in the speakers is made
by code: there are no models, textures or sound files, and no runtime dependencies.

| | |
|---|---|
| ![Mediterranean Citadel](docs/citadel.webp) | ![Industrial Teardown Yard after a blast](docs/yard.webp) |
| ![Floating Sky Sanctuary](docs/sanctuary.webp) | ![Citadel at night](docs/citadel-night.webp) |
| ![The suspension bridge falling into its canyon](docs/bridge.webp) | ![Water running down the glass skyscraper](docs/plaza.webp) |

## Controls

| Input | Orbit | First person |
|---|---|---|
| Click | use the tool at the pointer | capture the mouse, then use the tool |
| Drag | turn the camera | look around |
| Right click | detonate charges (drag to pan) | detonate charges |
| Scroll | zoom | next or previous tool |
| `WASD`, `Space`, `Shift` | move the camera | move, up or jump, down or sprint |

`1`-`5` pick a tool, `E` detonates, `C` changes the camera, `G` turns gravity on for walking, `R` rebuilds the world,
`F` lets the islands of the Sky Sanctuary fall or float, `M` mutes, `H` hides the interface. Touch works too: drag, pinch and tap.

1. **Rocket** leaves a crater, sets off fuel barrels and scorches the edge.
2. **C4** sticks to any surface and goes off when you say so.
3. **Cutter** melts a line through anything while you hold the button (in orbit view, hold still for a moment first).
4. **Build** places spheres or cubes of twelve materials.
5. **Chisel** removes voxels without a blast.

Whatever loses its last connection to the ground falls and breaks up: blow both towers of the bridge, or the columns and
core of the skyscraper. Water runs out of broken tanks and fountains. Blasts and the cutter set wood on fire, and water
puts it out.

**Save .vox** downloads the world as it stands for MagicaVoxel. **Open .vox**, or dropping a file on the page, loads one.
The file must hold a single model of at most 128×128×64 voxels and 16 MB. Colours saved from here come back as the same
materials; any other colour becomes the nearest plain one. Files stay in the browser.

## How it works

- **Tracing.** The world is an `R8UI` 3D texture of material ids. The fragment shader walks it with the Amanatides-Woo
  algorithm, first over a 16×8×16 map of 8³ bricks to skip empty space, then voxel by voxel
  (`src/renderer/shaders.ts`).
- **Light.** Shadow rays go to the sun or moon, reflection rays leave water, gold, glass and wet ground, and
  ambient occlusion comes from the voxels around each face. Explosions are point lights. Neon and lamps feed a coarse
  32×16×32 light volume that is computed on the CPU with occlusion, a few emitters per frame, so the glow catches up
  shortly after a change (`src/renderer/lightVolume.ts`).
- **Changes.** An edit marks the z slices it touches, and only those are uploaded.
- **Collapse.** A flood fill from the voxels next to a change looks for the ground (`y = 0`) or for an anchor that holds
  up a floating island. Pieces that reach neither drop as whole bodies, without rotation. A hard landing splits them
  into fragments, then into debris and loose rubble (`src/sim/structure.ts`, `src/sim/rubble.ts`).
- **Water.** A cellular automaton moves whole voxels down, or sideways towards a drop within six voxels. Only cells next
  to a change are looked at, and a step stops after 768 cells or 0.7 ms (`src/sim/fluid.ts`).
- **Fire.** Burning voxels spread over exposed wood, light the scene with up to four flickering lights, and leave
  charcoal (`src/sim/fire.ts`).
- **Debris.** Up to 512 chunks bounce off the voxels. They are instanced cubes, so they do not appear in reflections
  or cast shadows.

## Performance

GPU time per frame for all passes, at 1600×900 and 100% resolution on an RTX 5080 (Chromium, timer queries, each
world's opening view), measured before the bridge and the plaza were added:

| Neon | Citadel | Yard | Sanctuary |
|---|---|---|---|
| 1.04 ms | 0.75 ms | 0.55 ms | 0.86 ms |

No slower GPU has been measured. The Auto resolution setting is there for those: it lowers the traced size when frames
take longer than 19 ms and raises it again when there is room.

## Development

Needs Node 24 and a browser with WebGL2.

```sh
npm ci
npm run dev
npm test            # unit tests
npm run build
npx playwright install chromium
npm run test:e2e    # drives the built site; GPU=1 uses the real GPU on Windows instead of SwiftShader
```
