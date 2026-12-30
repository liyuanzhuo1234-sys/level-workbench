# AI_MAP_SPEC v1 (+ v1.5 Gameplay Extensions) & Safe Patch Contract

Authoritative specification synced 1:1 with `map-validate.js`, `map-geometry.js`, `workbench.js`, `workbench-3d.js`, and `brain-entry.js`.

## 1. Coordinate System & Core Skeleton

- **Units**: meters (`m`). **Axes**: `+X` East, `+Z` North, `+Y` Elevation (matches Unity left-handed Y-up meters).
- **Required top-level fields**: `schemaVersion: 1`, `meta` (`units: "m"`, `bounds`, `provenance`, `player` with 6 base numeric fields + optional `meta.designIntent`, `meta.player.climb`, `meta.player.jump`), `floors[]`, `rooms[]`, `routes[]` (exactly one `kind: "main"`).
- All v1.5 extensions are **100% backward-compatible** with `AI_MAP_SPEC v1` and upstream 63-rule validation (`map-validate.js` / `tools/validate_ai_map.py`).

## 2. Player Capabilities (`meta.player`)

```json
"player": {
  "radius": 0.35,
  "height": 1.8,
  "eyeHeight": 1.65,
  "walkSpeed": 4.0,
  "runSpeed": 5.8,
  "stepHeight": 0.25,
  "rollDistance": 3.0,
  "rollDuration": 0.3,
  "interactionRange": 2.4,
  "climb": {
    "enabled": true,
    "minHeight": 0.3,
    "maxHeight": 1.2,
    "detectDistance": 0.6,
    "duration": 0.45,
    "maxSlopeDeg": 30,
    "minLedgeDepth": 0.55,
    "headroom": 1.8,
    "allowChained": true,
    "triggerMode": "manual",
    "allowGenericObstacles": true,
    "requireClimbableTag": false
  },
  "jump": {
    "enabled": false,
    "primaryParam": "targetHeight",
    "targetHeight": 0.8,
    "gravity": 9.81,
    "fallGravityMultiplier": 1.6,
    "airControl": 0.75,
    "allowRunJump": true,
    "maxFallSpeed": 18,
    "jumpBufferSec": 0.12,
    "coyoteTimeSec": 0.10,
    "variableJumpHeight": true,
    "earlyReleaseCut": 0.5,
    "allowDoubleJump": false,
    "fixedTickHz": 60
  }
}
```

- **Jumping is STRICTLY OFF by default** (`jump.enabled: false`). Never enable jumping unless the user explicitly turns it on or requests a jumping level.
- `primaryParam`: `"targetHeight"` derives `initialVelocity = sqrt(2 * gravity * targetHeight)`; `"initialVelocity"` derives `targetHeight`. They never overwrite each other circularly.
- Existing maps with legacy player metrics (e.g. `height: 1.7`) preserve their authored numbers cleanly.

## 3. Movable Crates, Climbable Platforms & Capability Connections

- **Movable Crate** (`objects[]` with `kind: "movable-crate"` or `movable.enabled: true`):
  ```json
  {
    "id": "cr_light1",
    "name": "Light Crate (10kg)",
    "kind": "movable-crate",
    "floorId": "1F",
    "solid": true,
    "walkable": true,
    "climbable": true,
    "height": 1.0,
    "baseHeight": 0,
    "movable": {
      "enabled": true,
      "weight": 10,
      "pushable": true,
      "carryable": true,
      "activatesPressurePlate": true,
      "pushSpeed": 2.4,
      "carrySpeedMultiplier": 0.8,
      "stackable": true,
      "initialPosition": [5, 6, 0],
      "resetPosition": [5, 6, 0]
    },
    "points": [[4.5, 5.5], [5.5, 5.5], [5.5, 6.5], [4.5, 6.5]]
  }
  ```
  - Heavy crate preset: `weight: 40`, `pushable: true`, `carryable: false`, `pushSpeed: 1.5`.
- **Climbable High Platform**: `kind: "platform"`, `solid: true`, `walkable: true`, `climbable: true`, `height: 2.0`.
- **Optional explicit capability links** (`connections[]`): `{ from: "r_a", to: "r_b", mode: "climb"|"jump"|"one_way_drop"|"crate_assisted_climb"|"teleport", oneWay?: true, note?: "..." }`.
- **Optional branch payoff declaration** (`routes[].payoff`): `{ kind: "loot"|"interaction"|"vista"|"lore"|"shortcut"|"vantage"|"flank"|"safety", targetId?: "o_id_or_room_id", note?: "..." }` — verified floor- and elevation-aware!

## 4. Unified Triggers, 3-Mode Pressure Plates & Strict Event Validation

- **`links[]`**: Door (`open`/`closed`) or stateful object (`states[].id`) transitions (plus optional `actions[]`).
- **`events[]`**: Pure scripted events (`move_npc`, `alert_npc`, `spawn_npc`, `teleport_player`, `show_message`). Must be an array when present!
- **Pressure Plate `triggerConfig` (Canonical 3 Modes)**:
  - `plateMode`: `"hold"` (active while pressed; resets when all valid actors leave) | `"latch"` (activates once and stays active forever!) | `"toggle"` (flips state once on each rising edge; standing continuously never re-toggles).
  - Always persist BOTH `plateMode` AND explicit boolean `releaseReset` (`true` for `"hold"`, `false` for `"latch"`/`"toggle"`). Legacy maps using only `releaseReset: false` automatically migrate to `plateMode: "latch"`.
  - `activator`: `"any"` | `"player"` | `"crate"` | `"weight"`.
  - `minWeight`: non-negative kg threshold (e.g. `35` requires a 40kg heavy crate or multiple crates summing >= 35kg).
  - `verticalTolerance`: vertical contact window in meters (default `0.45m` — checks floor/elevation, NOT naive 2D XY!).
- **Strict Hard-Constraint Rules Enforced by `validateTriggerRules(data)`** (shared across Agent, 2D, 3D & Pipeline):
  1. `data.events` must be an array (non-array -> `events-not-array`).
  2. `teleport_player` MUST specify valid existing `toRoomId` or `[x, z]` `toPoint`.
  3. `move_npc` MUST specify valid existing enemy `targetId` AND valid `toRoomId` or `toPoint`.
  4. `show_message` MUST specify non-empty string `text`.
  5. `kill` triggers MUST bind only to `enemy` entities; `clear_room` MUST bind only to `room` entities; `pressure_plate` MUST NOT bind to enemies.
  6. Every `from[]`, `to[]`, `targetId`, `roomId`, `toRoomId` must reference an existing, non-deleted entity of matching type and valid state.
  7. `plateMode` and `releaseReset` must not contradict each other (`plateMode: "latch"` with `releaseReset: true` is rejected).

## 4b. Architecture: Indoor / Outdoor, Roofs, Wall Types, Doors & Windows

The map itself states the building; the 3D views only choose how much of it to show.
One resolver in `map-geometry.js` (`resolveRoomEdges`, `wallRuns`, `buildWallLayout`, `resolveRoomCover`) feeds the 2D plan, 3D view, walk collision, pacing / proximity occlusion, validation and UE / Unity / GLB export.

**Height terms (never mix them):**

| Field | Meaning |
|---|---|
| `floors[].height` | Storey height (floor-to-floor space). Default full wall height when a room has no `wallHeight`. |
| `rooms[].wallHeight` | The room's default perimeter wall height. Absent → floor height (fallback 3 m). `0` → no perimeter walls (legacy open room). |
| `rooms[].edgeOverrides[]` | Per-edge exceptions `{ "edgeIndex": i, "type": "wall"|"low_wall"|"railing"|"open", "height"?: m }`. Edge `i` runs `points[i] → points[i+1]`; rect rooms from `size`/`attach` are 0 south, 1 east, 2 north, 3 west. Defaults: `wall` = room height, `low_wall` 1.0 m, `railing` 1.05 m. Wins over `wallHeight` and the legacy `openEdges` for that edge. |
| `rooms[].ceilingHeight` | Optional declared clear height under the ceiling / roof (validated against the real roof geometry). |
| `objects[kind="roof"].baseHeight` | Where the roof / ceiling slab actually sits. Roof GEOMETRY lives only here (or in the slab of a room on a higher floor) — never twice. |

**Space semantics (required on every new room):**

- `spaceType`: `indoor` | `outdoor` | `semi_outdoor` (covered walkway, porch, terrace, railed courtyard).
- `roofCoverage`: `open` (sky) | `covered` (roof / upper slab over ≥ 60 % of the footprint) | `partial` (canopy, eaves, part-roofed platform).
- Examples: courtyard `outdoor + open`; ordinary room `indoor + covered`; covered arcade `semi_outdoor + covered`; half-roofed viewing deck `semi_outdoor + partial`.
- Decide per space from the theme. A sky court keeps the sky; a roofed atrium remains a shared vertical volume. Taller hall walls do not create a roof; use a real overhead surface for a lower tunnel ceiling. Protected balconies and covered walkways may use `railing` or `low_wall` sides. Coverage percentages are validator tolerances, not a measure of daylight or a real-building standard. See [architectural grammar](architectural-grammar.md) for the design decisions, not a second field schema.

**Doors and windows** share one wall-opening locator but are different structures:

- `doors[]` (unchanged): full-height opening up to the clear height (`height`, default 2.4 m, capped by the wall), lintel above, leaf when closed. Gameplay (open / closed, links, passage) is unchanged.
- `windows[]` (new, static): `{ "id", "name", "floorId", "points": [[x,z],[x,z]], "width"?, "sillHeight": 0.9, "height": 1.2, "frameColor"?: "#RRGGBB", "glassColor"?: "#RRGGBB" }`. The host wall keeps a solid sill below and a head above; the band between renders as glass + frame. Relative placement: `"onEdge": { "roomId", "edgeIndex" }` or `"between": [roomA, roomB]`, plus `"at": 0..1`.
- Windows are architecture only: no opening, vaulting, shooting-through or sight-line change. Collision and passability stay exactly as for a solid wall. Windows only cut `wall` / `low_wall` runs (not railings, open edges or door openings).
- Independent `objects[kind="wall"]` keep `height` / `baseHeight` and gain optional `wallType`: `wall` | `low_wall` | `railing`. Do NOT rebuild a facade from sill / lintel wall objects — use `windows[]` on the room edge.

**3D presentation (data is never rewritten):** Perspective and Isometric show a 1.2 m section preview of every wall (doors, windows and railings stay recognisable; Isometric has a separate **Show walls** toggle). Walk shows true wall heights, glass and frames, railings, opaque roofs and the sky over open spaces.

**Validation (warnings, never blocking legacy maps):** `room-space-missing` / `arch-undeclared`, `room-roof-missing` (covered or partial without roof geometry), `room-roof-unexpected` (open but roofed), `room-ceiling-mismatch`, `window-off-wall`, `window-too-tall`, `window-door-overlap`, `window-overlap`, `door-no-wall`, `roof-overlap`, `wall-object-duplicates-room-wall`; invalid values / `edgeIndex` out of range are errors.

```json
{
  "rooms": [
    { "id": "r_hall", "floorId": "1F", "size": [14, 12], "at": [7, 6], "status": "planned",
      "spaceType": "indoor", "roofCoverage": "covered", "wallHeight": 6, "ceilingHeight": 5.8 },
    { "id": "r_deck", "floorId": "1F", "size": [8, 6], "attach": { "to": "r_hall", "side": "E" }, "status": "planned",
      "spaceType": "semi_outdoor", "roofCoverage": "partial", "wallHeight": 0,
      "edgeOverrides": [{ "edgeIndex": 1, "type": "railing" }, { "edgeIndex": 2, "type": "low_wall", "height": 1.1 }] }
  ],
  "windows": [
    { "id": "w_hall_n", "name": "大厅北窗", "onEdge": { "roomId": "r_hall", "edgeIndex": 2 }, "at": 0.5, "width": 2.4, "sillHeight": 1.0, "height": 1.8 }
  ],
  "objects": [
    { "id": "o_roof_hall", "kind": "roof", "floorId": "1F", "baseHeight": 5.8, "height": 0.2, "solid": true, "points": [[0,0],[14,0],[14,12],[0,12]] },
    { "id": "o_deck_canopy", "kind": "roof", "floorId": "1F", "baseHeight": 3.0, "height": 0.2, "solid": true, "points": [[14,3],[18,3],[18,9],[14,9]] }
  ]
}
```

## 5. Field-Level Safe Patch Semantics, Revisions & Rollback (`apply_patch`)

- **Supported Patch Collection Keys**: `meta`, `terrain` (`upsertTerrainSurfaces`, `replaceTerrainSurfaces`, `upsertTerrainSplines`, `replaceTerrainSplines`), `upsertFloors`, `upsertRooms`, `upsertDoors`, `upsertWindows`, `upsertObjects`, `upsertEnemies`, `upsertRoutes`, `upsertStairs`, `upsertWater`, `upsertLinks`, `upsertEvents`, `upsertArt`, `upsertVfx`, `upsertStoryNodes`, `upsertCutscenes`, `removeIds` (cascade-cleans dependent links/events), `replaceIds`, and explicit `replaceRooms` / `replaceObjects` / `replaceLinks` / `replaceEvents` / `replaceArt` / `replaceVfx` / `replaceStoryNodes` / `replaceCutscenes`.

## 4c. Next-Gen Extensions (`terrain`, `meta.camera`, `meta.combat`, `art[]`, `vfx[]`, `storyNodes[]`, `cutscenes[]`)

All v2 extensions are optional and 100% backward-compatible with `AI_MAP_SPEC v1` maps:
- **`terrain`**: `{ surfaces: [{ id, name, kind, floorId?, walkable, solid, layer, borderStyle, edgeOverrides?, maxSlopeDeg, points?, elevation?, elevationProfile?, heightfield?, mesh?, gridStep?, material? }], splines: [...] }` (`floorId` is optional for floor-filtering of terrain surfaces and is preserved by standalone HTML export). Compiles into one authoritative visual & collision mesh (`WorkbenchTerrain`). Maps with walkable `terrain.surfaces[]` do not require rectangular `rooms[]`; enemies may bind via `surfaceId` or `roomId`.
- **`objects[].visual` & `meta.pacing`**: `objects[].visual` adds an art look to standard `objects[]` while keeping collision/footprint/interaction/state in `objects[]` (`points`, `height`, `solid`, `states`); validated with the same component rules as `art.components`. `meta.pacing` tunes `ViewerPacing` time-domain Booth model & Dijkstra influence heat (`weights`, `lambda`, `verticalLambda`, `travelSpeedMps`, `dpsEfficiency`, `fightTimeFactor`, `minRestSec`, `tauUpSec`, `tauHoldSec`, `tauRelaxSec`, `saturation`, `influenceLambda`, `branchMaxRouteDist` default 22m for excluding far optional-route enemies from main curve); `computeHeat` takes optional `enemyIds`/`stageId`/`stageIndex`/`storyNodeId` and uses a fixed 0–10 color scale in editor; `validate_and_analyze` optionally accepts `playtestTrace` (`{ samples: [{ t, dmg, kill, eng, cs }] }` from `view3d.playtestTrace`) to integrate measured intensity. `storyNodes[].emotionTag` (`{ tag: "emotion:<nodeId>", role, peakHint }`) links story graph nodes to curve `emotionNodes` by shared tag and is auto-maintained by `syncStoryEmotionTags` on `applyAiPatch`/`persistMap`/offline generation (do not hand-edit time coordinates into it). Entity `mechanics` (`["qte"|"barrage"|"parkour"|"pursuit"|"stealth"|"special"|<customKey>]`) and `pacingPressure` (`{ durationSec?, peak?, base?, rampSec? }`) on `storyNodes`/`events` declare playable mechanic segments shared with runtime; `meta.pacing.mechanicProfiles` registers custom mechanic profiles and `meta.pacing.extraBeats` schedules explicit curve beats (both preserved in patch/export). Standalone HTML export preserves `terrain.surfaces[].floorId`, `objects[].visual` (`preset`, `fit`, `overhang`, material/scale/rotation params and whitelisted `components` params) and strips nested internal notes/memos (`notes`, `internalReviewMemo`, `review`, unknown fields are never copied).
- **`meta.camera` & `meta.combat`**: Configure default playtest camera (`first_person` | `isometric_arpg`, oblique pitch/yaw/distance/perspective-or-orthographic, visual roof cutaway) and lightweight ARPG combat (attack damage/range/arc, dodge distance/invuln frames, enemy `archetype`/`telegraphSec`/`aoeRadius`).
- **`art[]` & `vfx[]`**: Declarative composable procedural 3D assets (`components[]`, `scatter`, `material`, `light`, `animation`, explicit `collision.solid`) and real-time VFX (`particles`, `magic_circle`, `ring_wave`, `beam_trail`, `fog_patch`, `embers`, `aura`, `telegraph`). Arbitrary JS/code fields are rejected; budgets are validated strictly.
- **`storyNodes[]` & `cutscenes[]`**: Reactive quest/story nodes (prereqs, objectives, `review: { status, memo, fingerprint }` with auto-invalidation to `needs_recheck` when related map elements change) and real-time multi-track cutscenes (`camera`, `entity_transform`, `vfx`, `light`, `subtitle`, `signal` with `onceOnSkip: true`).
- **Unified Trigger & Action Extensions**: `kill_all`, `node_enter`, `node_complete`, `cutscene_end`, `boss_phase` triggers; `play_cutscene`, `set_vfx`, `set_art_visible`, `complete_node`, `unlock_node`, `spawn_wave`, `damage_area`, `set_camera_mode` actions.
- **Default `mergeMode: "merge"` (Field-Level Safe Merge)**:
  - Updating `{ "id": "r_hall", "name": "Renamed Hall" }` in `upsertRooms` **preserves** `points`, `floorId`, `wallHeight`, `beat`, `color`, and all unmentioned fields!
  - Nested plain objects (`triggerConfig`, `movable`, `meta.player`, `meta.player.climb`, `meta.player.jump`, `meta.designIntent`) merge recursively so updating `{ triggerConfig: { delaySec: 1 } }` NEVER erases `plateMode: "latch"` or `releaseReset: false`!
  - Arrays (`points`, `states`, `from`, `to`, `actions`) replace atomically when explicitly provided and stay untouched when omitted.
  - To delete a field explicitly: pass `fieldName: null` or `_unset: ["fieldName"]`.
- **Explicit Full Replacement**:
  - Pass entity-level `_replace: true`, patch-level `replaceIds: ["id"]`, collection-level `replaceRooms`/`replaceObjects`/etc., or tool-level `mergeMode: "replace"`.
- **Justifying Heuristics WITHOUT Geometry Changes**:
  - `patch` is **OPTIONAL** when passing `acceptedHeuristics`, `designIntent`, or `rollbackToRevision`!
  ```json
  {
    "key": "my-horror-map",
    "expectedRevision": 3,
    "acceptedHeuristics": [
      { "code": "opening-intensity", "rationale": "Intentional cold-open ambush requested by user." }
    ]
  }
  ```
- **Concurrency, Mandatory Revision Checking, Trusted Overwrite & Rollback**:
  - Modifying ANY existing saved map via `apply_patch` or `create_or_update_map` **REQUIRES** integer `expectedRevision` (from `get_map` / `get_edit_context`). Omitting it returns `REVISION_REQUIRED`.
  - All map, index, history, budget, intent, and binding mutations execute inside a serialized async write lock (`withStorageLock`) and re-check `expectedRevision` immediately before persisting.
  - Raw Agent `forceOverwrite: true` is **rejected** (`UNTRUSTED_FORCE_OVERWRITE`); conflict override requires a single-use UI-issued `overwriteToken` (`grant-overwrite`).
  - Restore any previous version via `apply_patch({ key, expectedRevision, rollbackToRevision: 2 })`.
  - If history snapshot persistence fails while the main map saves, the response explicitly sets `historyDegraded: true`, `rollbackCapability: "degraded"`, and `persistenceWarnings`.
- **Drafts vs Clean Maps**:
  - Pass `allowDraft: true` to save a work-in-progress map that still has Hard Constraints. The response sets `hardConstraintsPassed: false` and `draftStatus: "draft_with_hard_constraints"`. Never describe such a draft as passing all Hard Constraints.
