# Level Workbench v2.5.1

Plan who the player approaches before scripting a conversation. Preflight flags marker stand-ins and conflicting quest targets. Playtests record the entity selected with F. Existing maps stay editable. Replay interactive steps to supply fresh evidence.

Start a new design with a short brief. The [design manual](manual/level-design/MANUAL.md) routes the agent to genre and craft guidance. The editor and offline HTML offer independent quest guidance and movement trail controls. Use `states[].interactable` to disable an interaction while keeping its model visible.

Adapted for Cindy from [BlockoutBench](https://github.com/BlockoutBench/BlockoutBench) by **关卡形态要乐奈**. See the [original license](BlockoutBench/LICENSE.md) and [changes](CHANGELOG.md), including large-map rendering improvements in v1.5.10 and v1.5.11.

Required Notice: Copyright 2026 关卡形态要乐奈 (lchm2th@foxmail.com)

AI-Driven 3D Level, Terrain, Gameplay, Procedural Art/VFX, Real-Time Cutscene & Standalone Playable HTML Prototyping Workbench for **Cindy** (`minCindyVersion: 0.1.169`).

## v2.0.0 · Next-Gen 3D Terrain, Isometric ARPG, Procedural Art/VFX, Cutscenes & Standalone Offline HTML

- **Freeform 3D Terrain & Multi-Layer Navigation**: Irregular concave polygons, organic noisy edges, Catmull-Rom road/river/cliff splines, continuous elevation profiles, heightfields, triangle meshes, and multi-layer bridges/caves/overhangs unified across 2D SVG, 3D WebGL, collision, entity regrounding, sculpting, and GLB export.
- **Diablo-Style Isometric ARPG & Seamless Dual-Camera Runtime**: Switch live between First-Person and Isometric ARPG (perspective or orthographic) without losing player position, HP, or story progress. Includes an articulated 3D hero proxy, click-to-move/attack, visual-only roof cutaway, melee/dodge/telegraph combat, and 3 non-rectangular seed-parameterized archetypes (`forest_valley`, `winding_cave`, `narrative_courtyard`) alongside all 5 original built-in maps and 24 architectural plans.
- **Declarative Procedural 3D Art & Real-Time VFX**: Composable geometry, instanced scatter, lights, particles, rotating magic circles, ring waves, trails, and combat telegraphs with strict no-eval safety validation, budget caps, explicit solid-vs-decorative collision flags, and a pure-whitebox view toggle.
- **Multi-Track Real-Time Cutscenes & Planner Review**: Timeline sequencer (camera, entity, VFX, subtitle, signal tracks) with play/pause/scrub/skip (idempotent state commit, guaranteed control restoration), continuous vs single-node story testing, walked trajectory/distance/time telemetry, and persistent node review statuses (`pending` / `approved` / `needs_revision` / `needs_recheck` with automatic invalidation on edits).
- **Standalone Offline Playable HTML Export**: Export any level as a single self-contained ~1.7 MB offline `.html` file bundling Three.js r128 + unified runtime + pure-playtest UI (`export_whitebox({ format: 'html' })` or UI Export menu). No Cindy, Unity, or internet connection required to playtest.
- **Honest Export Capability Boundaries**:
  - **Standalone HTML**: Full offline 3D terrain, FP/Isometric playtest, combat, triggers, procedural art, VFX, story nodes, and cutscenes.
  - **GLB**: Static 3D whitebox geometry + compiled terrain meshes; excludes runtime logic, particles, and cutscenes.
  - **Unity / UE Export & Legacy Importers**: Exports structured whitebox geometry/metadata only; the standalone v1.5.9 Unity/Unreal importer scripts do **not** implement v2.0.0 terrain profiles, procedural art/VFX, ARPG combat, or cutscene runtime playback.
  - **Source JSON (`AI_MAP_SPEC`)**: Complete lossless roundtrip of all v1 and v2.0.0 fields (backward-compatible with legacy maps).

## v1.6.0 · Architecture and circulation

Compare a single-floor linear warehouse with a two-floor stealth hospital using the offline seed. Check the courtyard detour, balcony stairs, entry sequence and objective approach. Co-design includes spatial guidance and samples of rooms along routes. Playtest actual visibility and traversal.

In Build → Local edit, choose a floor and drag a box. Preview an exterior window, an upper balcony with a door and railings (allow a free 4 × 2.4 m bay), or cover changes. Ask AI creates a Cindy task using the selected items, adjacent geometry and instructions. Keep the selection open. Only enclosed rooms, doors, windows, objects and enemies can be changed. Stairs, rules and other floors remain locked. Dashed outlines mark the original, solid outlines show the proposal. Apply to commit a single undo step, or cancel. Built-in maps open as copies on apply.

## v1.5.9 — precision knowledge routing, bilingual search, honest export/import & vertical reachability

- **Unified 5-Scope Knowledge Router & Zero ARPG Fallback**: Distinguishes `property_edit`, `component_edit`, `local_mechanism_edit`, `full_level_design`, and `full_review`. Pure architectural or narrow component edits (e.g., editing a window, designing a church or hospital with an atrium, tweaking enemy patrol speed) never fall back to `arpg` or combat playbooks; budget is allocated dynamically by explicit user priority rather than fixed category ratios.
- **Bilingual Word-Boundary Knowledge Search & Knowledge Sufficiency Assessment**: `query_knowledge_skills({ mode: "search", query, scope })` searches across all 31 local manuals, architecture/spatial guides, and 79 upstream Awesome Gamedev skills using concept-group word-boundary matching (resolving Chinese terms such as `门禁`, `窗户`, `中庭`, `潜行 视锥` while curbing substring polysemy). Auto-delivered `upstreamPreviews` extract task-matched sections and are explicitly labeled `isPreviewOnly: true`. Manuals, tool descriptions, and Co-Design prompts embed the **Knowledge Sufficiency Assessment** principle, and the knowledge audit strictly separates `recommended`, `search`, `preview`, `read`, and `applied_decision`.
- **Direct Map Import & Honest Native Export**: Added `import_map` (`workdirPath` / `libraryPath` / `dataPath`) so large maps load directly without inline JSON pasting; UI import now separates canvas loading from async host persistence (retaining revision conflict protection). Declared `"library": true` for native OS Save As + Reveal-in-Folder + Copy JSON, with truthful 5-state reporting (`saved`, `cancelled`, `backup_only`, browser download fallback, `failed` — never claiming backup success when both data and library writes fail).
- **Consistent Vertical Boundary Reachability & Bias-Free Critic Heuristics**: Cross-floor reachability reuses authoritative `resolveRoomEdges`, `openingCuts`, `collectFloorOpenings`, `resolveRuntimeObject` (supporting dynamic/stateful roofs), and player metrics (`pm.height`, `pm.stepHeight`) with zero hardcoded `1.2m`/`1.8m` thresholds. Design Critic progression checks (`nearby-door-switch`, `route-gate-bypass-review`, neutral `progressionContext`) run strictly inside Tier-2 Design Heuristics calibrated by genre and Design Intent, avoiding false shortest-path or keycard-carrier claims.

## Architecture & built-in maps (v1.5.8+)

The five built-in maps are **Fog Harbor** (`showcase`), **Mechanics Gauntlet**, **Metrics Gym**, **Twin Towers** and **Broken Bell Church**. Room edges and freestanding wall objects are different: use `rooms[].edgeOverrides` for one room edge, or `objects[kind="wall"]` with `wallType` for a separate partition or guardrail. Omitted heights inherit the wall's style; explicit heights and object states remain part of the map. Check actual height in Walk rather than measuring a cutaway preview.

For a partially covered room, the inspector's one-click roof stays within its footprint; a failed construction leaves the map untouched. An explicit compound design such as “hospital with an atrium” can read a primary building section and one space section together; editing one window does not load hospital design. See [the manual](manual/level-design/MANUAL.md), [changes](CHANGELOG.md) and [what was actually tested](AUDIT.md).

## Development inputs

In this distribution the browser loads the five-map registry from `lib/maps.js`. The Cindy background entry `main.js` embeds that same registry, the shared `lib/core.js` and the Markdown from `manual/level-design/`. Edit the registry/core/Markdown inputs, **not both copies**. The registry's `tools/build.py` / `maps/manifest.json` header describes the upstream layout; this release does not ship that upstream tree. No map is regenerated from older sample files.

From the unpacked plugin root, using Node.js (verified with Node 22; no npm install):

~~~sh
node sync_manual_bundle.cjs
node sync_manual_bundle.cjs --check
~~~

The first command rebuilds the map/core/manual sections inside the shipped `main.js`. The second does not write files and exits nonzero on drift. Rebuilding an already synchronized tree is a no-op. To package the source, keep `ghost.json` at the archive root; keep the release ZIP outside that directory.

## Earlier release: v1.5.1

- **Concrete Resource-Aware Dynamic Reachability Solver**: Tracks concrete player & per-crate locations (`room`, `plate`, `step`), prevents a single crate from simultaneously pressing separated `hold` plates or acting as a distant stepping stone, checks door/corridor/stair crate clearance, validates physical metrics (`gap`, `deltaY`, `headroom`, `ledgeDepth`) on explicit `connections[]`, detects return-path traps, and cleanly distinguishes `confirmed_reachable`, `potentially_reachable`, `unreachable`, and `manual_verification_required`.
- **Trusted Budget & Concurrent Revision Safety**: Model-supplied `origin: "user_requested"` and Agent `rollbackToRevision` can no longer reset or bypass auto-repair budgets (resets require trusted UI actions or host new-turn events). Modifying existing maps requires `expectedRevision` inside a serialized write lock (`withStorageLock`); raw Agent `forceOverwrite` is rejected without a single-use UI `overwriteToken`; failed history/intent/binding writes report explicit degradation warnings (`historyDegraded`, `rollbackCapability: "degraded"`).
- **Closed-Loop Skill Usage & Honest Audit**: Active Agent `semanticClassification` runs first (zero extra LLM calls) with transparent `heuristic_keyword_fallback` labeling; `query_knowledge_skills` supports `listSections`, `file`, `section`, and `maxChars` budgeting; `recommended`, `read`, and `applied_decision` events are audited separately.
- **Live 3D Combined Physics & Zero Dead Parameters**: Verified every UI player-metric parameter (`allowChained`, `allowRunJump`, `airControl`, `variableJumpHeight`, `allowDoubleJump`, `carrySpeedMultiplier`, etc.) drives real 3D physics + analysis; fixed crate unstacking/platform-edge/retracting-pad gravity settling, stair push blocking, and carried-crate narrow-passage blocking.

## Highlights from v1.5.0

1. **Engineering & Data-Safety Hardening**:
   - **Repair attempts** can continue without a fixed count limit. Map validation and revision checks apply to each edit.
   - **Field-Level Merge Patching + Revisions + Rollback + Conflict Detection**: `apply_patch` defaults to safe deep field merging (unmentioned fields stay intact; explicit `_replace: true` / `replaceIds` / `mergeMode: "replace"` for full replacement; `null` / `_unset` for field deletion), monotonic `revision` tracking, 15-snapshot rollback history, and `expectedRevision` optimistic conflict detection between manual 2D edits and Agent patches.
   - **Unified Trigger & Event Validation**: Shared `validateTriggerRules` catches non-array `events`, missing `teleport_player` / `move_npc` destinations, blank `show_message` text, wrong entity types on `kill`/`clear_room`/`pressure_plate`, deleted targets, and conflicting plate configs.
   - **Checked FS Persistence & Hard Constraint Export Gate**: Every file/index/export write verifies actual return status with rollback on partial index failures; exporting maps with unresolved Hard Constraints requires explicit user confirmation.
2. **Fixed 3-Mode Pressure Plates & Multi-Source AND/OR**:
   - Fixed root cause where unchecked `releaseReset` omitted the field while 3D runtime treated `undefined !== false` as reset-on-leave.
   - Supports **Hold** (`hold`), **Latch / No-Reset** (`latch`), and **Toggle** (`toggle`, rising-edge only — never flickers per frame!), plus `activator` (`any`/`player`/`crate`/`weight`), `minWeight`, vertical contact tolerance, and full declarative AND/OR target recalculation across multiple sources.
3. **Movable Push / Carry / Stackable Crates**:
   - Configurable width/depth/height, weight, solid collision, pushable, carryable, climbable, walkable, pressure-plate activation, push speed, carry speed multiplier, stackability, and reset position.
   - Built-in Light Crate (`1×1×1m`, `10kg`, push + carry) and Heavy Crate (`1.2×1.2×1.0m`, `40kg`, push-only) presets.
   - 3D Walkthrough (`WASD` push, `G` grab/carry/drop) blocks wall/door/obstacle/player clipping and supports crate stacking and standing on crates.
4. **Configurable Climbing & Disabled-By-Default Jumping + 60Hz Measurement**:
   - Unified **Player Metrics** panel in the sidebar (`height`, `radius`, `eyeHeight`, `walkSpeed`, `runSpeed`, `stepHeight`, full `climb.*` and `jump.*` knobs).
   - **Jumping is STRICTLY OFF by default** on all legacy and new maps; climbing (`E`) is independent of jumping (`Space`).
   - Shared 60Hz fixed-timestep Euler controller + **`measure_player_metrics`** tool measuring real apex, short hop, stand/run gap reach, airtime, height-delta table, collider overhang, and ceiling clipping (frame-rate independent across 30/60/120fps).
5. **Dynamic Capability-Aware Reachability & 2D Overlay Layer**:
   - Distinguishes walk, stairs, auto-step, climb, jump, one-way drop, crate-assisted climb, mechanism unlock, teleport, `manual_verification_required` (bounded state budget), and truly unreachable rooms.
6. **Full 79-Skill Awesome Gamedev Agent Skills Integration & Semantic Router**:
   - Preserves all **79 verbatim skills**, references, scripts, router, `LICENSE`, and `NOTICE` from commit `523eb36dee00ab9c4c1d7a5eff1406e49ea5bc10` (`external-skills/`), accessed on demand via **`query_knowledge_skills`** (`route` / `list` / `read` / `audit`) with an honest, real persisted skill audit log.
7. **3-Mode Design Critic & Floor-Aware Branch Payoffs**:
   - `run_design_critic` supports `light_self_review`, `independent_agent` (spawns a genuinely isolated Cindy task; never disguises self-review if unavailable), and `deep_review` (adds playtest telemetry + 3D WebGL PNG screenshot attachments).
   - Fixed floor-aware optional branch reward verification + explicit `routes[].payoff` declarations.
8. **Two New Built-In Playable Maps**:
   - **`mechanics-gauntlet`**: 7-stage Kishōtenketsu puzzle course (3 plate modes, light/heavy crates, 2m crate-assisted climb, multi-plate weight AND lock, optional jump challenge wing).
   - **`metrics-gym`**: Rapid technical tuning gym (0.5m–2.0m ledges, low-ceiling headroom trap, light/heavy/stackable crates, 3-mode plates, jump pads).

## 3D Walkthrough Controls

- `WASD` (+ `Shift` Sprint): Move & push pushable crates
- `F`: Interact with switches / defeat enemies (non-walk 3D keeps `F` as focus)
- `G`: Grab / carry / drop carryable crates
- `E`: Climb / mantle ledges or crates (non-walk 3D keeps `E` as fly-up)
- `Space`: Jump (only when `Enable Jump` is turned ON in Player Metrics)
- Minimap click: Multi-floor A* auto-navigation

## Export Capability Boundaries

- **GLB (`.glb`)**: Static 3D whitebox meshes **ONLY** — does NOT contain pressure-plate, crate, climb, or jump runtime logic.
- **Unity / UE Whitebox (`.json`)**: Exports whitebox geometry + structured `playerMetrics`, `measuredJump`, `movable`, `climbable`, `links`, and `events` metadata. Runtime gameplay must be bound via engine-side importer scripts/Blueprints.
- **Map JSON (`.json`)**: Full `AI_MAP_SPEC v1` (+ v1.5 extensions), live-playable inside Level Workbench 3D Walkthrough.

## Sources & Licenses

See [LICENSE.md](LICENSE.md), `external-skills/LICENSE`, `external-skills/NOTICE`, and `manual/level-design/references/upstream-knowledge-matrix.md`.

## v2.2.0 NPC Companion Behaviors, Indoor/Outdoor Space Semantics & Proactive Art/VFX

- **General NPC behavior orchestration** on existing `enemies[]` entities and multi-layer A* pathfinding (no parallel movement system): `faction` (`friendly`/`neutral`/`hostile`) and `behavior` (`mode`: `idle`/`lead`(`guide`)/`follow`/`wait`/`escort`/`patrol`, routePoints/routeId/toPoint, followDistance, waitDistance, arriveRadius, speed, timeouts, segmented `stay` with message/cutscene/waitFor/onArriveActions, failure policies). Runtime `aiState` in 7 states: `idle`/`moving`/`following`/`waiting`/`blocked`/`arrived`/`failed`. Friendly NPCs never chase/attack the player, never trigger sight alarms, never enter enemy waves, `clear_room` counts or heat maps, and can be talked to via `interact` events.
- **Triggers, actions & real quest outcomes**: `npc_arrived` (NPC position only — player arriving early never completes an escort), `npc_follow_range_enter`/`leave`, `npc_behavior_complete`, `npc_blocked`, `npc_escort_failed`, `npc_behavior_failed`; actions `set_npc_behavior`, `start_npc_behavior`, `pause_npc_behavior`, `resume_npc_behavior`, `damage_npc`. Story objectives `npc_arrived`/`escort_complete`/`npc_behavior_complete`/`npc_alive` and `failOnNpcFail` + `onFailActions`. Pacing/heat exclude friendly NPCs and report NPC route-based durations with `durationEstimated` flags.
- **Editor & export parity**: select an NPC to edit faction, behavior mode, distances, timeouts, route and stay conditions in the inspector; routes render in 2D and 3D with draggable/click-addable waypoints on rooms or free terrain. First-person and isometric ARPG share identical rules; saved maps, AI re-editing and exported standalone offline HTML keep full behavior; legacy maps without new fields are unchanged.
- **Bidirectional dark-fantasy space semantics**: outdoor flow (forest/canyon/wilderness/riverbank/open ruins) must use free landforms `terrain.surfaces` (no roofless/hidden-wall Room bypass); explicit interiors (temple inner sanctum/hall/basement) must be real `spaceType:"indoor"` Rooms (roof geometry + walls + doors) and never swallowed by terrain. Each design-stage flow segment binds a real `spaceId` in `meta.spacePlan.segments`; validation enforces binding, type matching and seam reachability without auto-restructuring legacy maps.
- **Live runtime capability catalog & preflight surgical repair**: `plan_design_intent` returns `capabilityCatalog` generated directly from runtime validation specs plus `npcBehaviorCapability`, `spaceSemantics`, `artVfxPlan`. `import_map`, `create_or_update_map` and `apply_patch` preflight JSON before formal save (invalid action names such as `set_state` return correct `set_object_state`/`set_door` examples with required `targetId`/`state`; referenced objects/states/story nodes are verified). Failures include `fieldErrors[].correctExample` and a self-verified `surgicalPatch` for fixing ONLY the failing fields via `apply_patch`, plus `preflightOnly:true` dry-run.
- **Proactive procedural art/VFX & cutscene orchestration**: `artVfxPlan` and `WorkbenchArtVfxDirector` bind space atmosphere, gameplay feedback, story performance and visual guidance to real events/world states with start/end/reset lifecycle; editor auto-builds a clickable 美术 / 特效需求表 (locate & preview cutscene/VFX, formal asset replacement needs) and `visualCompleteness` checks with quiet-segment exemptions.

**Developer build**: edit `src/brain-entry.js` (brain), `plugin/lib/core.js` (geometry/spatial/pacing/pipeline), `plugin/lib/art-vfx-orchestration.js` (art/VFX section source) and manuals under `plugin/manual/level-design/`. Run `npm run build` (`node scripts/build-core.cjs && node scripts/build-plugin.cjs`) to assemble `plugin/main.js` with pre-write syntax checks and official bundle parity checks.
