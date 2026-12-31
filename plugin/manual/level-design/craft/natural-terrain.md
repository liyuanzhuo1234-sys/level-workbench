# Craft Module: Natural 3D Terrain & Freeform Landforms

Load when designing outdoor wilderness, forest valleys, rivers/creeks, cliffs, hillsides, winding caves, arched bridges, overhangs, or hybrid terrain + architecture levels. Breaks the "grid of rectangular rooms" habit.

## 1. Provenance & Evidence Scope
- **Primary full-text studied**:
  - Amit Patel (Red Blob Games), *Making Maps with Noise Functions* (`terrain-from-noise`): frequency/wavelength, uncorrelated multi-octave FBM, power redistribution (`pow`) for flat valleys vs sharp peaks, ridges, terraces, biome/moisture layering.
  - Amit Patel (Red Blob Games), *Noisy Edges* (`noisy-edges`): recursive quadrilateral midpoint displacement along the dual axis (`amplitude: 0.14–0.25`, `levels: 1–3`) to hide straight polygonal boundaries naturally.
  - *Dungeon Architect Docs — How It Works*: separating layout flow from landscape blending, voxel carving, and decoration layers.
- **Abstract / citation scope**:
  - van der Linden, Lopes, Bidarra (AIIDE-13 / IDP13): gameplay-action-graph constraints first, geometry synthesis second.

## 2. Generation Order: Gameplay First, Geometry Second
Never start by dumping random Perlin noise and hoping a level emerges:
1. **Fix key anchors & action flow**: place spawn, sightline overlooks, choke crossings (bridges/passes), combat clearings, and climax landmarks along a purposeful spline (`terrain.splines[]`).
2. **Shape macro landform**: apply slope gradient + `flatZones` for combat arenas/courtyards + road flattening (`flattenRoads: true`) **before** river carving (`carveRivers: true`) so bridges span genuine recessed creekbeds.
3. **Break artificial silhouettes**: apply `noisyPolygon` / organic concave polygons to caverns, riverbanks, and forest clearings so natural areas never look like disguised rectangles.
4. **Add multi-layer 3D structures**: bridges (`kind: "bridge", layer: 1`), cave overhangs (`kind: "overhang", layer: 2`), and recessed riverbeds/chasms (`layer: 0` or `-1`) using explicit 3D `mesh: { vertices, triangles }` or stacked `surfaces[]`.

## 3. Unified `terrain` Data Model (`AI_MAP_SPEC` Extension)
`data.terrain = { surfaces: [...], splines: [...] }`:
- **`surfaces[]` authoring forms** (all compiled by `WorkbenchTerrain.compileTerrain` into one shared visual + collision triangle mesh):
  1. `points` + `elevationProfile` (`baseY`, `slopeX`, `slopeZ`, `noiseAmp`, `noiseFreq`, `octaves`, `exponent`, `ridge`, `terraceSteps`, `flatZones`, `bumps`, `seed`): continuous sculpted terrain inside any concave/curved polygon.
  2. `heightfield: { origin: [x,z], cellSize, cols, rows, heights: [...] }` (optionally clipped by `points`): direct grid elevation editing.
  3. `mesh: { vertices: [[x,y,z],...], triangles: [[i,j,k],...] }`: freeform 3D geometry for arched bridges, cave ceilings, rock overhangs, and multi-deck spaces.
  4. `points: [[x,z,y],...]` + `elevation`: lightweight sloped ramps, terraces, and organic cave floors.
- **Key surface fields**: `id`, `name`, `kind` (`ground`|`slope`|`bridge`|`cave_floor`|`cave_ceiling`|`cliff`|`riverbed`|`overhang`|`platform`|`road`), `walkable`, `solid`, `layer`, `borderStyle` (`open`|`cliff`|`wall`|`railing`|`cave_wall`), `maxSlopeDeg` (default `38–42°`), `material: { color, style, roughness }`.
- **Mixing with `rooms[]`**: Hybrid maps freely combine `terrain.surfaces[]` (hills, valleys, courtyards) with `rooms[]` (roofed buildings with doors & windows). Match approach elevation cleanly at the threshold (`flatZones` at doorway `y`).

## 4. Visual vs. Collision Consistency (Hard Rule)
- Rendering, player ground sampling (`WorkbenchTerrain.sampleSurfaceAt`), cliff/cave-wall collision (`buildTerrainColliders`), NPC movement, click-to-move raycasting, and GLB/HTML export all consume the **exact same compiled triangles**.
- Steep faces exceeding `maxSlopeDeg` automatically become non-walkable blockers; never allow a walkable visual road to exceed `maxSlopeDeg` or a cliff to lack boundary collision.
- After any terrain sculpt or vertex edit (`WorkbenchTerrain.applyTerrainEdit`), automatically re-ground affected `routes[]`, `art[]`, `vfx[]`, `storyNodes[]`, and terrain-hosted `enemies[]`.

## 4b. Boulders, Trees & Props on Terrain: Use `objects[]` with `visual`
- Boulders on walkable slopes, rock formations acting as cover, tree trunks and ground props belong in `objects[]` (`kind: "cover"`, `solid: true`, `walkable: false`, `climbable: false`, `groundSnap: true` + `surfaceId` / `elevation` from `sampleSurfaceAt`) with `object.visual` (`components` rock/tree shapes, `fit: "box"` for rocks so visual stays inside `points`).
- Set `points` to the true blocker footprint: rock outline rectangle for boulders, a small trunk square (`~0.8m × 0.8m`) for trees (with `visual.fit: false` so the canopy spreads wider overhead without blocking movement). Never place object centers over non-walkable void.
- Reserve `art[]` / `scatter` for non-physical atmosphere and unreachable background scenery (distant cliff spires, fog wisps, floating spores, emissive wall veins); reserve `vfx[]` for fire, meteors, smoke and impacts.

## 5. Verification Checklist
- Can the player walk smoothly across slopes, ascend/descend ramps, cross a `layer: 1` bridge over a `layer: 0` creekbed, and stay blocked at cliffs & cave walls?
- Does modifying elevation via `applyTerrainEdit` or `apply_patch` keep props, nodes, and routes grounded with zero floating or sunken geometry?

## 6. 室内外空间语义强制规范（暗黑式关卡硬约束）与自由地形上的 NPC 行为

1. **户外语义决定自由地块**：森林、山谷、峡谷、河岸、荒野、露天遗迹等户外流程（含其中的道路、战斗区与剧情节点）必须使用 `terrain.surfaces`（`walkable:true`），不得用 Room 替代——哪怕把 Room 设为 `roofCoverage:"open"`（无顶）、`wallHeight:0` 或开放边绕过也不允许。Design Intent 阶段由 `parseSpaceSemanticsForBrief` 与 Agent 共同识别段语义，写入 `meta.spacePlan.segments` 绑定真实 `spaceId`。
2. **室内语义决定 Room**：神殿内殿、神殿内部、地下大厅、地下室、封闭神殿等明确建筑内部空间必须用 `rooms`（`spaceType:"indoor"`、`roofCoverage:"covered"`、`wallHeight>0`、`objects` 中 `kind:"roof"` 几何覆盖），不能被一块户外地形面吞掉。
3. **室内外连续拼接（共用寻路、碰撞、触发、NPC 行为与编辑）**：
   - 在 Room 外墙上放置 `doors`：门中点精确在房间边线上、`floorId` 一致、`width` ≥ 1.8m、`initial:"open"` 或有可达开门规则；门上方净空足够（屋顶 `baseHeight` ≥ 门 `height`）。
   - 室外自由地形面延伸到门口门槛（与 Room 边贴合或轻微搭接 ≤0.5m，同高差 <0.22m 自动合并层），两侧高差 ≤0.45m；多块相邻自由地块之间用 `borderStyle:"open"` 或把共享边 `edgeOverrides` 设为 `{ kind:"open" }` 保证边界无悬崖线阻挡，并让相邻地块 `elevationProfile` 在接缝处高程一致。
   - 拼接完成后 `validate_and_analyze` 会自动做接缝寻路硬校验（`space-seam-indoor-outdoor-unreachable` / `space-seam-unreachable` 指出具体断缝并要求修复）。
4. **自由地形上的 NPC 同伴**：
   - NPC 放在 `enemies[]`：写 `surfaceId`（所在可行走地形面 id）+ `floorId`（无需 roomId），`center:[x,z]` 落在地形多边形内。室内房间里的 NPC 则写 `roomId` + `floorId`。
   - NPC `behavior.routePoints` 可直接写室内外地形上的坐标（2D 或 3D `[x,z,y]`），多层 A* 与统一碰撞/贴地采样让 NPC 沿坡道、桥梁、楼梯穿过室内外地形而不穿墙、不悬空、不瞬移。编辑器的“地图点选追加路线点”和巡逻点点选同样支持直接点击自由地形地面。
