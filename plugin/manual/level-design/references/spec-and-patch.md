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

## 6. NPC Faction & Behavior Schema, NPC Triggers/Actions & Story State Objectives (v2.2)

NPC 与敌人统一存放在 `enemies[]`，复用同一移动与多层 A* 寻路体系（不新增独立友方数组）。

```jsonc
// enemies[] item
{
  "id": "npc_villager", "name": "引路村民", "floorId": "1F", "surfaceId": "ts_village", "center": [2, 3],
  "tier": "normal", "branch": "main", "speed": 3.6, "hp": 120,
  "faction": "friendly", // friendly | neutral | hostile (默认 hostile；有 behavior.mode 未写 faction 默认 friendly)
  "behavior": {
    "mode": "lead",               // idle | lead (别名 guide) | follow | wait | escort | patrol
    "routePoints": [[10, 3], [22, 5, 0], { "point": [30, 8], "stay": { "message": "断桥未修好，等机关开启", "waitFor": { "ruleId": "ev_fix_bridge" } } }, [42, 12]],
    "routeId": "rt_guide_alt",    // 可选，引用 routes[].id（routePoints 非空优先）
    "toPoint": [42, 12],          // 或 toRoomId / toSurfaceId（终点/等待点）
    "speed": 3.6,                 // 默认 enemy.speed 或 3.2
    "followDistance": 2.6,        // follow 保持间距
    "followRange": 12,            // 进出跟随范围事件默认判定距离
    "waitDistance": 10,           // lead/escort 玩家掉队停等阈值
    "resumeDistance": 7,          // 玩家回到此距离内继续（须 < waitDistance）
    "arriveRadius": 1.2,          // 到达判定半径
    "timeoutSec": 0,              // 行为总超时秒数（>0 超时判失败）
    "blockTimeoutSec": 3,         // 持续 blocked 多少秒触发 npc_blocked（onUnreachable:"fail" 时也判失败）
    "lagTimeoutSec": 0,           // 掉队等待超过多少秒判 lag_timeout（0 无限等）
    "onPlayerLag": "wait",        // wait | continue
    "onUnreachable": "wait",      // wait（blocked 周期重寻路，恢复后自动继续） | fail
    "damageable": false,          // escort 默认 true；其余友方默认 false
    "failOnDeath": false,         // escort 默认 true
    "failOnHpPercent": 0,         // 低于该生命百分比判 injured 失败（0–100，默认 0）
    "nextMode": "follow"          // 可选：完成后自动切到指定模式；默认停在 arrived
  }
}
```

### 6.1 运行时统一行为状态 `aiState`
`idle`（待命）/ `moving`（移动）/ `following`（跟随）/ `waiting`（等待，`waitReason` 为 `player_lag` / `stay` / `point_wait` / `timeout_wait`）/ `blocked`（受阻，自动周期重寻路）/ `arrived`（到达）/ `failed`（失败，`failedReason` 为 `npc_dead` / `injured` / `lag_timeout` / `timeout` / `unreachable`）。

### 6.2 新增触发器（写在 `events[]`，`from` 为 NPC 实体 ID 数组）
`npc_arrived`、`npc_follow_range_enter`、`npc_follow_range_leave`、`npc_behavior_complete`、`npc_blocked`、`npc_escort_failed`、`npc_behavior_failed`。
- `npc_arrived.triggerConfig`: `toPoint` ([x,z]) / `radius` / `roomId` / `surfaceId` / `mode`（空间过滤在 NPC 到达指定处时即触发，支持沿途检查点；无空间过滤时在行为终点 `arrived` 触发）。只看 NPC 真实位置，玩家位置不影响触发。
- `npc_follow_range_*` 的 `triggerConfig.distance`（别名 `radius`）指定判定距离。
- `repeatable`（默认 false）控制是否可反复触发；支持通用 `delaySec`、`require` ("all"/"any")。

### 6.3 新增动作（写在 `actions[]`）
| type | 必填 | 可选字段 |
|---|---|---|
| `set_npc_behavior` | `targetId` | `mode` 及所有 behavior 参数覆盖（routePoints/routeId/toPoint/toRoomId/followDistance/waitDistance/speed/arriveRadius/timeoutSec/lagTimeoutSec/stay/nextMode 等，也可包在 `behaviorPatch` 里）；立即切换运行时 mode 与 aiState |
| `start_npc_behavior` | `targetId` | 同 `set_npc_behavior`；不传 mode 则按地图配置启动 |
| `pause_npc_behavior` | `targetId` | 无（原地暂停，`paused:true`、`aiState:"idle"`，冻结超时与掉队计时） |
| `resume_npc_behavior` | `targetId` | 无（解除暂停继续剩余行动；对存活失败/中断 NPC 可重新出发） |
| `damage_npc` | `targetId` | `damage`（默认 25，真实扣血） |

### 6.4 `storyNodes` 真实 NPC 状态目标与失败
- `objectives[]` 支持：`enter_zone`、`kill_enemies`、`activate_trigger`、`interact`、`complete_cutscene`、`npc_arrived` (`npcId`, 可选 `point`/`radius`/`roomId`/`surfaceId`/`mode`)、`escort_complete` (`npcId`)、`npc_behavior_complete` (`npcId`, 可选 `mode`)、`npc_alive` (`npcId`)。未知 `type` 报 schema 错误且运行时绝不自动完成。
- 失败：`storyNodes[].failOnNpcFail`（NPC id 或数组）、`onFailActions`；节点失败进入 `getStorySnapshot().failed`，复活并重启该 NPC 行为会自动清除对应失败标记以支持重试。
- 旧地图无 `behavior`/`faction` 的 `enemies` 完全走旧有警戒、追击与移动逻辑，保持兼容。

## 7. 运行时能力目录与预检契约、Bidirectional Space Plan (v2.2)

- **能力目录同源生成**：`G.ACTION_SPECS`、`G.TRIGGER_RULE_SPECS` 同时被 `validateTriggerRules` 和 `G.getRuntimeCapabilityCatalog(opts)` 使用；目录包含 `allActionTypes`、`allTriggerTypes`、`actions[]`（requiredFields/optionalFields/fields/example/invalidAliasesToAvoid）、`triggers[]`（fromRule/triggerConfigFields/example）与 `commonMistakes`。
- **预检错误即指南**：动作 `type` 未知时 `msg` 与 `suggestion` 直接给出正确替代（如 `set_state` → `set_object_state`（targetId, state）或 `set_door`（targetId, state）），`correctExample` 用地图真实存在的 ID 填充。引用字段（`targetId`、`nodeId`、`cutsceneId` 等）与 `set_object_state.state` 不存在都会作为硬约束报错，并列出可用 ID/状态。`spawn_wave` 混入 friendly/neutral NPC 报 `spawn-wave-nonhostile`；`kill_all` 无非敌对来源报 `kill-all-no-hostile-source`。
- **局部修复 surgicalPatch**：`preflight.surgicalPatch` 形如 `{ "upsertEvents": [{ "id": "ev_x", "actions": [/* 完整修正后的 actions 数组 */] }] }`。由于 `mergeEntityFields` 对实体字段做深合并（数组整体替换），未列出的 `from`、`triggerType`、`triggerConfig`、`to` 保持不变；提交 `apply_patch` 时设 `mergeMode:"merge"`、`autoSnap:false`、`expectedRevision` 即可只改出错字段。对空间段错误则只 patch `meta.spacePlan`、对应 Room/terrain.surfaces 或 door 字段。

### 7.1 `meta.spacePlan` 与双向空间硬约束
- `meta.spacePlan.segments[]`：`{ "id", "label", "semantics": "outdoor_terrain" | "indoor_room", "spaceId" }`（`meta.spacePlan.segments` 非空时优先于 `meta.designIntent.spaceSemantics.segments`）。
- 硬错误码：`space-segment-unbound`、`space-segment-id-unknown`、`space-outdoor-uses-room`、`space-outdoor-surface-unwalkable`、`space-indoor-not-room`、`indoor-segment-missing-room`、`space-indoor-room-type`、`space-indoor-room-roof`、`space-indoor-room-noroof`、`space-indoor-room-wallless`、`space-indoor-room-all-open`、`space-segment-no-walkable-ground`、`space-seam-indoor-outdoor-unreachable`、`space-seam-unreachable`。
- 旧地图（两者都无）不触发段绑定硬校验、不自动重构；仅给非阻断警告 `outdoor-room-name-suspect`。


## 对白与主线指引

收到流程先用 flowSource 独立保存原文要求，再生成 meta.flowManifest 和事件。flowSource.text 必须按文档顺序逐字保留所有对白原句及重复出现次数。逐句核对原文覆盖，查看 sourceCoverage.uncovered 中的行号及字符范围。混合叙述中无法归属的内容须人工复核，禁止从已生成的清单反推原文。普通 HTML 默认排除原文和审查清单，保留实际台词。仅当用户明确要求内部调试保留原件时，同时设 includeDebugTools:true 和 includeFlowAudit:true。地图 JSON 仍含原文。items 每项记录 id、kind、required。对白另给 verbatimLines、已指定的 triggerType 和 sourceId。不要从成品反推原文。预检只证明静态连接。实际触发后调用 view3d.getFlowPlayback()，交给 validate_and_analyze 的 flowPlayback。核对 flowAudit.status 和 pending，只有 verified 代表提交的需求和实播记录一致。无清单、无原件、调试预览或未播完都不能声明完整。

完整流程或原话须先逐项提取到 meta.flowManifest.items[]，每项 {id,kind:interaction|dialogue|cutscene|state_change|beat,summary,status:"implemented",bindings:{eventIds,dialogueIds,cutsceneIds,storyNodeIds,actionIds}}，只填写相关真实 ID 数组。对白逐句保留 verbatimLines:[{speaker,text}]，禁止缩写漏句。用 dialogues:[{id,lines:[{speaker,speakerId?,text,durationSec?}],advanceMode:"duration"或"interact",walkAndTalk,onCompleteActions,nextDialogueId?}] 和 play_dialogue(dialogueId)，dialogue_complete.from=[对白ID]，目标 complete_dialogue(dialogueId)。无法实现标 status:"missing" + missingReason，列出 flowAudit.missingRequired。主线任务/剧情/交互主动编排 storyNodes(branch:"main",step,prereqs,position,objectives)，HTML 默认隐藏路线并开启 meta.questGuide 动态寻路虚线，每步 guideTargetId 指向实际交互物/NPC/门，retryTargetId 指向失败救援点。用 upsertDialogues/upsertStoryNodes 局部修补。

每个交互、对白、演出和状态变化分别登记。required 默认 true。interaction 绑定 interact 事件，dialogue 绑定 dialogueIds，演出绑定 cutsceneIds。每项原文与绑定序列按顺序、说话人与标点逐字比对。先保存原始清单，再生成运行时内容，禁止根据已生成的台词倒推清单。静态检查后试玩，每个必需事件核对 firedRules、dialogueHistory、任务状态和现场变化。

示例：{"id":"dlg_1","trigger":{"type":"interact","sourceId":"guard"},"lines":[{"speaker":"守卫","speakerId":"guard","text":"跟紧我。","durationSec":3}],"walkAndTalk":true,"advanceMode":"duration","onCompleteActions":[{"type":"set_door","targetId":"gate","state":"open"}]}。trigger 也可选 npc_arrived、enter_zone、node_enter 或省略后从事件 actions 调用 {"type":"play_dialogue","dialogueId":"dlg_1"}，不要重复绑定。interact 推进按 F；nextDialogueId 接下一段，禁止循环。

当需求提到 MMO、找路、任务文档或分段剧情，主动逐步设计可达目标。先定位玩家必须操作的机关，再把开门、过桥或护送目的地作为下一步。用 interact 或 activate_trigger 的 targetId，剧情用 position，跟随移动人物用 guideTargetId。失败补救用 retryTargetId。目标不可达时隐藏虚线，避免穿墙。主线完成后隐藏，侧线不抢导航；仅明确要求关闭时设 meta.questGuide:false。


## 常驻任务物件与提示特效

绞盘、祭坛、泉水等常驻机关必须有 objects 实体和 visual 模型。休眠或使用后用 states[].interactable:false 禁用交互，present 保持 true。只关闭提示特效，重新可用时设 interactable:true。仅确需移除的物件用 present:false。

例如绞盘的 states 为 [{"id":"idle","present":true,"interactable":false},{"id":"ready","present":true,"interactable":true}]。到达任务阶段用 set_object_state 切到 ready，交互后切回 idle。实测待机、可用、已用和重置四阶段，关掉特效时仍要能看见道具。移动轨迹和主线任务指引是两个独立的显示开关。
