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

## 4. Gameplay Collision vs. Pure Decoration (Hard Discipline)
- Every `art[]` item explicitly declares `collision: { solid: true|false, walkable, occludesView, interactive, radius, height }`.
- **Decorative foliage, trees along sightlines, braziers, and scattered rocks default to `collision.solid: false`** so atmospheric dressing NEVER accidentally creates invisible snags or blocks dodge rolls.
- Gameplay-significant props (pillars, shrines, crystal cover) set `collision.solid: true` with explicit `radius` and `height`, automatically feeding `WorkbenchProceduralArt.collectArtColliders` into unified collision.

## 5. Budgets & Pure Whitebox Parity
- Respect `ART_BUDGET_LIMITS`: `<= 180` art items, `<= 32` components per item, `<= 400` instances per scatter group (`<= 1600` total).
- Toggling `美术/特效` ↔ `纯白盒` (`view3d.setShowArtVfx(false)`) hides decorative art cleanly without mutating map JSON or breaking gameplay colliders.
