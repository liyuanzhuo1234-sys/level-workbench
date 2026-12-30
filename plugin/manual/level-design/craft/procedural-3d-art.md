# Craft Module: Procedural 3D Art & Modular Atmosphere

Load when generating natural-language procedural 3D props, foliage, ruins, altars, glowing crystals, archways, lighting, or instanced biome scattering inside Level Workbench, while preserving clean pure-whitebox toggleability.

## 1. Provenance & Evidence Scope
- **Primary full-text studied**:
  - Blizzard *Diablo IV Quarterly Update — March 2022* (`Chris Ryder`, `Brian Fletcher`, `Matt McDaid`, `Chaz Head`, `Ben Hutchings`): believability over realism, grounded palettes leaving visual headroom for combat, culture-kit dressing layers, foreground parallax framing, selective lighting & depth silhouettes.
  - *Dungeon Architect Docs — How It Works*: layout/marker/theme separation so visual dressing never corrupts playable layout.
  - Upstream skills referenced on demand via `query_knowledge_skills`: `create-game-assets`, `procedural-gen`, `threejs-scene-setup`, `threejs-materials-lighting`, `performance-optimization`.

## 2. Three.js r128 Compatibility Boundary (Important)
- Level Workbench ships **Three.js r128** (`plugin/vendor/three.min.js`, UMD global `THREE`) so both the Cindy panel and offline single-file HTML exports run with zero external CDN or bundler dependencies.
- Upstream Three.js skills in `external-skills/` reference newer r18x ESM patterns. When translating them into Level Workbench:
  - Use r128-verified geometries (`BoxGeometry`, `CylinderGeometry`, `ConeGeometry`, `SphereGeometry`, `TorusGeometry`, `DodecahedronGeometry`, `OctahedronGeometry`, `ExtrudeGeometry`, `LatheGeometry`, `TubeGeometry`, `CatmullRomCurve3`, `BufferGeometry`, `InstancedMesh`, `CanvasTexture`, `Points`, `PointLight`).
  - Do NOT assume r150+ APIs (`CapsuleGeometry`, `material.colorSpace`, ESM-only addons) exist without a fallback.

## 3. Declarative Composable Schema (`data.art[]`)
Never emit arbitrary executable JS (`eval`, `code`, `script`, `fn` keys are rejected by `WorkbenchNextGen.validateNextGen`). Instead compose props declaratively via `data.art[]`:
- **Core fields**: `id`, `name`, `kind` (`prop`|`foliage`|`ruin`|`altar`|`crystal`|`scatter`|`light`|`fog_volume`|`arch`|`statue`|`brazier`|`tree`|`rock`|`custom_composite`), `position: [x, z, y]`, `rotation: [rx, ry, rz]`, `scale: [sx, sy, sz]`, `groundSnap: true`, `seed`, `visible`.
- **Composable `components[]`**: array of `{ shape, offset, rotation, scale, radius, height, width, size, count, points, profile }` supporting `box`, `cylinder`, `cone`, `sphere`, `torus`, `extrude`, `lathe`, `tube`, `twisted_trunk`, `branch_canopy`, `rock_cluster`, `ring_runes`, `glow_core`, `arch_span`, `crystal_spire`.
- **Instanced `scatter`**: `{ areaPolygon, count, minSpacing, avoidRouteMargin, scaleRange, yawRandom, template: "twisted_tree"|"rock_cluster" }` rendered via `THREE.InstancedMesh` so forests and boulder fields run smoothly while keeping playable routes clear.
- **Materials, Lights & Safe Animation**: `material: { color, accent, emissive, emissiveIntensity, roughness, metalness, opacity }`, `light: { type: "point", color, intensity, distance, flicker }`, `animation: { type: "rotate"|"bob"|"pulse"|"sway", speed, amplitude }`.

## 4. Gameplay Collision & Objects-vs-Effects Boundary (Hard Discipline)

**Decision rule: "Is this a THING in the world, or an EFFECT happening in the world?"**

| Belongs in `objects[]` (物件层 — 与方块/掩体/门/开关同一套底层) | Belongs in `art[]` / `vfx[]` (程序化美术/特效层) |
|---|---|
| Boulders on playable ground, rock cover, tree trunks, pillars, statues, carts, crates, props | Fireballs, meteors, flames, fire tails, smoke, fog, embers, dust motes |
| Story clues & inspectable items: **scarves, letters, keys, relics, weapons**, chests, switches, shrines | Magic circles, runes, beams, shockwaves, spell glow, aura, particles |
| Anything the player may click to see its name, attach `links`/`events` triggers, or collide with | Unreachable backdrop rocks/abyss spires, distant non-walkable foliage, wall-embedded glow veins |

- **Never put a named clue prop (like a red scarf) or playable-area boulder in `art[]` with `solid: false`**: it then looks like an untouchable effect — unclickable, trigger-less, walk-through. Put it in `objects[]` (`kind: "interaction"`, `solid: false` for floor clues; `kind: "cover"`, `solid: true` for boulders/props) with a concrete `object.name` (e.g. `红围巾`), plus an `interact` event in `events[]` (`from: [object.id]`, `actions: [{ type: "show_message", text: ... }]` or `set_door` / `spawn_wave` / `play_cutscene`) so pressing F on it works through the standard object interaction system.
- **Art-shaped objects must look like the thing**: a `红围巾` must be modeled with folded cloth strips, a knot, hanging tail, cream stripes and fringe (`visual.components` of rotated thin boxes), never a flat solid-red rectangle that looks like an error placeholder block.
- Every `art[]` item still explicitly declares `collision: { solid: true|false, ... }`, and `art` defaults to `collision.solid: false` so pure effects NEVER accidentally block dodges.
- Gameplay-significant props (pillars, shrines, crystal cover) set `collision.solid: true` with explicit `radius` and `height`, automatically feeding `WorkbenchProceduralArt.collectArtColliders` into unified collision.
- Rock/prop footprints may use a matching square/rectangular box instead of a circle: `collision: { solid: true, size: [sx, sz] }` (or `[sx, sy, sz]`, taking `size[0]` and `size[2]`), with optional `offset: [dx, dz]` and `yaw` (radians), or local-offset polygon `collision.points: [[dx, dz], ...]`; `height` is measured upward from `position[2]` and must exceed `stepHeight` for capsule blocking. Omit `size`/`points` to keep the legacy radius octagon. `scatter` items never generate a single-position collider; place solid individual rocks along route edges so cover never seals the critical path.

### Art-shaped whitebox components (`objects[].visual`)
When a rock, tree, pillar, prop, or clue must behave like legacy level whitebox (2D plan selection, polygon footprint collision, `solid`/`walkable`/`height`, F-interaction via `interact` events, `links`/`events` state overrides, A* reachability and JSON/GLB/Unity/UE export) rather than decorative `art[]`, author a normal `objects[]` entry (`kind: "cover"` for solid boulders/trunks/pillars, `kind: "interaction"` for inspectable clues with `solid: false`) and attach an optional visual-only descriptor:
- `object.visual = { components?: [...same declarative shapes as art.components...], preset?: "rock"|"tree", color?, accent?, roughness?, fit?: "box"|false, scale?, rotationY? }`.
- `fit: "box"` (default) scales the visual mesh strictly inside the object's live `points` footprint rectangle and `[0..height]` — so resizing the 2D footprint resizes both art mesh and collider and visible rock never protrudes outside collision. Use `fit: false` for tree canopies where `points` is the small trunk footprint and `scale` controls canopy spread.
- Collision, ground-snapping (`groundSnap` + `surfaceId`), reachability and whitebox-mode rendering remain 100% owned by `objects[]`. With `showArtVfx: false` (纯白盒), art-shaped objects automatically render as plain whitebox geometry with identical collision.

## 5. Budgets & Pure Whitebox Parity
- Respect `ART_BUDGET_LIMITS`: `<= 180` art items, `<= 32` components per item, `<= 400` instances per scatter group (`<= 1600` total).
- Toggling `美术/特效` ↔ `纯白盒` (`view3d.setShowArtVfx(false)`) hides decorative art cleanly without mutating map JSON or breaking gameplay colliders.
