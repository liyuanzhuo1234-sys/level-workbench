# Changelog

## [2.5.3] - 2027-01-01

- Apply main quest prerequisites to repeatable NPC conversations in both the interaction prompt and the F key handler. Keep repeatable interactions available during their own step.
- Restore companion destinations from completed dialogue actions and eligible dialogue completion rules when starting mid-story. Preserve explicit dialogue handoffs without triggering a later conversation on the same NPC or adding synthetic playback records.

## [2.5.2] - 2027-01-01

- Keep an NPC's linear main quest dialogues on the current step in both the editor and offline player. Prefer the nearby quest target and respect all-of conditions on repeatable interactions.
- Commit an NPC death before callbacks, clear implicit escort failures on recovery, and preserve finished steps. Hidden actors cannot fulfill live companion goals.
- Cancel obsolete movement and synchronize the camera and player on teleports, including skipped cutscenes.
- Reconstruct authored friendly positions and pending objective lines when testing from a later node. No historical F hits are synthesized.
- Flag potential duplicate names on interactive friendlies and exclude non-interactive all-of gates from the list of F targets.

## [2.5.1] - 2026-12-31

- Route agent planning, map generation and editing to direct NPC interaction examples.
- Check interaction sources, quest guidance and likely marker proxies during preflight. Keep ambiguous cases available for review.
- Capture the selected entity and fired rule in editor and offline play. Replay interactive steps for flow verification when earlier evidence lacks these fields.

## [2.5.0] - 2026-12-31

- Added live objective text, combat controls, per-line dialogue presentation and style verification in editor and offline play.
- Routed short briefs to design references and added SBS TSV parsing and selected-map POI art search.

## [2.4.2] - 2026-12-31

- Search the reachable interaction area once, reuse exhausted regions behind locked doors and hide guidance when F already selects the target.
- Check ordered source coverage including skipped and duplicate dialogue lines. Report uncovered offsets in the source.
- Exclude flow documents and internal checklists from ordinary playable HTML. To retain them for internal use, explicitly set both includeDebugTools and includeFlowAudit.

## [2.4.1] - 2026-12-31

- Track dialogue requirements, trigger provenance and runtime line completion separately. Missing manifests are unverified.
- Route quest guidance to reachable interaction positions around solid props.
- Accept explicit semantic space plans, exclude negated areas and validate each binding.
- Honor one-shot VFX timing during play and offline export. Reserve looping effects for persistent cues.

## [2.4.0] - 2026-12-31

- Route short genre briefs through the design manual and relevant craft chapters. Offer original gameplay decisions and report structural gaps without blocking intentional exceptions.
- Add independent quest guidance and player trail controls for the editor and offline HTML. Keep preset routes hidden by default in HTML.
- Keep permanent props visible after interaction. Separate the interaction state from model presence.
- Support verbatim dialogue sequences, flow audits, NPC guidance and escort objectives, indoor and outdoor bindings, visual planning and import preflight.
- Batch state changes, update door and bridge meshes incrementally and reuse navigation graphs across dynamic obstacle changes.

## [2.1.3] - 2026-12-31

- Optional concept contest (AI Co-Design toolbar, or prefix `竞稿模式：` / `/contest`): one AI session, exactly three short and materially different pitches, weighted agent-judgment rubric and capability feasibility screening; only the selected design is built. No extra model sessions, no three full maps, no offline fake competition. Default Discuss/Draft workflows remain unchanged. Contest selection is persisted with the session and map writes are gated until selection and restricted to the winning map key.

## [2.1.2] - 2026-12-31

### P0 / P1 Fixes from Repro Reports
- **Heatmap surface/layer binding & multi-membership grid**:
  - `computeHeat` now keeps ALL walkable surfaces at a grid `(x, z)` column (`cellLayers[]` + per-layer `layerY`) rather than dropping all but the topmost surface, so bridges and ground beneath coexist.
  - Terrain propagation domains group by physical `layer` (`tl:<layer>`), letting touching terrain patches on the same physical layer propagate heat across their shared seam via path distance (previously splitting keys by `surfaceId` prevented enemy sources on patch 2 from finding patch 1 `li` cells, yielding max heat 0).
  - Enemy and hazard sources bind to their actual ground-surface hit at their feet (`resolveSourceGround`: exact `e.surfaceId` first, otherwise closest-height walkable surface within 3.5m; seed cell must also match `|layerY - footY| <= 2.0m` and Dijkstra steps limit adjacent height jump to 1.2m). When `surfaceIds` filter is given (e.g. only bridge), sources whose ground surface is outside the filter are skipped completely — under-bridge enemies contribute strictly 0 to bridge heat.
  - `computeHeat` accepts wave-specific enemy sets: `opts.enemyIds` (explicit array), `opts.stageId`, `opts.stageIndex` or `opts.storyNodeId` (resolves via `planBeats`, includes `initialHidden` wave enemies). `includeHazards` is now opt-in (`true` to include AoE hazard sources).
- **Causal spawn order with initial enemy prerequisites**: `planBeats` topological ordering now builds an enemy-ownership map from `candidateSpawn`, `enemyIds` AND `objKillIds` (covering initial deployed enemy clusters, previously excluded from `spawnedInBeat` checks). Kill-based triggers (`kill`, `kill_all`, `clear_room`) add edges from the owning initial/wave beat to the triggered beat; `node_enter`/`node_complete`/`cutscene_end` triggers and `storyNodes.prereqs` link through `beatsForNode` (covering merged node beats). Kahn topological sort uses real in-degree updates (cycle-fallback flagged as `causalCycleFallback`), so a far wave 1 must precede wave 2 near the entrance when wave 2 requires wave 1's kills.
- **Main curve vs optional route separation**: `planBeats` classifies optional-side enemies (`branch !== 'main'`, closer to `optional`/`branch`/`side` routes than main route, or off main route beyond `meta.pacing.branchMaxRouteDist` default 22m without a main story `kill_enemies` objective) and excludes them (plus optional side story nodes and optional-only spawn rules) from the main golden-path curve. Reports `excludedOptionalCount` in `compute` and `pacingSummary`.
- **Fixed 0–10 heat color scale & wave-selectable heatmap in editor**: `heatField` normalizes color strictly on fixed `0–10` (`value / 10`, fixed alpha ramp, `field.max = 10`, `scaleFixed: true`) instead of `value / res.max`. Added `#heatWaveSelect` dropdown in pacing panel header (`热力：跟随选中节点` default, `热力：开局部署`, `热力：全部敌人`, and each wave/beat option). In `follow` mode, clicking a bottom story node or curve badge updates the heatmap enemy set to that node's linked wave (`heatField` cache key includes wave selection). Legend shows a fixed `0→10` gradient bar.
- Regression tests for all four repro scenarios added to `tests/pacing-unified.cjs` (engine + headless browser dropdown/heatmap change).

## [2.1.1] - 2026-12-31

- **Story chip <-> pacing curve <-> map cursor linkage**: clicking a bottom `#ngStoryStrip` story node jumps the curve cursor to that node's linked time span (with persistent highlighted span band and active numbered badge on the curve), moves the 2D map circle cursor and 3D ring onto the node's position (gently centers 2D map only when node is off-screen), and keeps the pin when hovering away from the chart. Clicking numbered curve badges (`1, 2…`) reverse-selects the bottom story pill via `workbench:pace-link-node`. Blank chart click clears pin. Hover tooltip shows nearby story node tag names.
- **Unified Story–Emotion Tags**: `storyNode.emotionTag = { tag: "emotion:<id>", role, peakHint }` links story nodes to curve `m.emotionNodes` / `m.stages[].emotionTag` by the same string tag (times computed live, never cached into map JSON). Shared `syncStoryEmotionTags` auto-stamps tags idempotently in `applyAiPatch`, `persistMap` (all save/import/patch paths) and `LevelPipeline.buildOfflineDraftFromBrief` without breaking story review fingerprints. LLM generation/patch prompts and manuals updated so stories placed at locations are authored as `storyNodes` with position + playable actions and linked by tag.
- **Narrative & interaction micro-beats**: non-combat `storyNodes` (`intro`/`explore`/`interact`/`dialogue`/cutscene) and non-combat `interact`/`pressure_plate` rules generate gentle bell-shaped `narrative` curve beats (`discover` ~2.7, `interact` ~3.1, `story` ~3.8 target) integrated through the same Booth integrator (instead of flat ~0 travel baselines). Node and matching trigger rule merge into one beat; hazard corridors are not double-counted. `pacingSummary` exposes `nodeMarkers` and `emotionNodes`.

## [2.1.0] - 2026-12-30

### Time-domain Emotional Pacing Rebuild (Plan C)
- Replaced meter-based spatial initial-enemy curve and equal-width wave-index bars with a **real-time (seconds) emotional intensity model** grounded in Booth's *Left 4 Dead* intensity system (GDC 2009) and Schell's interest curves: virtual timeline built from travel speed, HP/effective-DPS fight estimates, actual cutscene durations, hazard-corridor traversal and `finale` resolution.
- Intensity integrates over time (`0–10` scale): rises on engagement and AoE/phase mechanic pressure, releases slowly while engaged (`tauHoldSec`), decays exponentially only during disengaged travel (`tauRelaxSec`); Boss cutscene + spawn + kill node + `boss_phase` rules merge into a single Boss encounter with ordered sub-phases so 50%-HP mechanics surge inside the fight, followed by a natural `resolution` drop.
- Beat ordering uses actual encounter positions (spawned enemy / hazard centroids) on the golden route plus causal topological edges, never remote trigger-switch positions.
- **Measured telemetry curve**: 3D walk playtest records `view3d.playtestTrace` (time, HP damage taken, nearby kills, engaging enemies, cutscene flag); `ViewerPacing.computeMeasuredTrace` integrates a real measured intensity curve and overlays it in blue alongside the orange predicted curve and purple dashed Schell reference curve in the editor. `validate_and_analyze` accepts optional `playtestTrace` and returns `pacingSummary.measured`.
- **Diagnostics**: added `fun-curve`-inspired structural diagnostics (`MISSING_HOOK`, `FLAT_ZONE`, `NO_RELIEF`, `EARLY_CLIMAX`, `LONG_TAIL`, `NO_ESCALATION`, `FATIGUE_RISK`, `DOWNTIME_RISK`, `SUSTAINED_PEAK`, `CURIOSITY_GAP`) and `healthScore` (0–100); MIT attribution in `plugin/THIRD_PARTY_NOTICES.md`.
- **Spatial heatmap**: `computeHeat` rebuilt as layer-isolated, wall-occluded Dijkstra Influence Map (`0–10` bounded field) instead of Euclidean `exp(-d/λ)` circles; walls block spread, doorways transmit, bridge heat never leaks to under-bridge layers.
- **Editor UI**: `#paceModeBtn` toggles `当前：时间曲线` ↔ `当前：节拍分段` on the same seconds axis; fixed `0–10` vertical scale, `m:ss` ticks, diagnostic summary/note tooltip, hover synchronization with 2D map and 3D ring. Agent `pacingSummary` updated (`curveUnit: "s"`, `durationSec`, `peakAtTimeSec`, `stages[].tStart/tEnd/durationSec`, `healthScore`, `diagnostics`) and matches UI 1:1.
- **Mechanic Pressure Channels (QTE / barrage / parkour / pursuit / stealth / special)**: shared `DEFAULT_MECHANIC_PROFILES` catalog (`ViewerPacing.MECHANIC_PROFILES`) with characteristic pulse waveforms and per-mechanic `tauUpSec`/`tauHoldSec` feeding the same Booth integrator. Explicit `mechanics`/`tags` declarations (not soft title keywords) create standalone mechanic segments on one carrier entity; `pacingPressure` overrides wave bounds; `meta.pacing.mechanicProfiles` registers custom profiles and `meta.pacing.extraBeats` schedules explicit beats without engine code edits. Hazard-weighted fusion of profile wave & spatial AoE pressure prevents stacking blowups.
- **Narrow-bridge confinement**: `barrage` corridors estimate real perpendicular walkable width on the player's physical layer (`estimateWalkableWidth`) and compute `confinement = clamp(sqrt(9 / widthM), 1, 1.95)`; exposed in `stages[]` / `pacingSummary` as `walkableWidthM` and `confinement`. On `starfall-hollow-1230` the meteor bridge registers as `barrage` (width ~4.5m, confinement ~1.41, segment peak ~6.9) below the Boss climax (~8.36).
- **Generator, runtime, curve and critic share one architecture**: `LevelPipeline.buildOfflineDraftFromBrief` runs `applyRequestedMechanicsToDraft` across all branches (builds real interaction QTE levers, `damage_area` meteor corridors, jump-enabled platforms with `meta.player.jump.enabled`, chaser `spawn_wave`s on the golden route; rolls back & records honest `offlineLimitations` if hard validation would regress). `buildGenerationPrompt`/`buildPatchPrompt` instruct the same fields; `plan_design_intent` returns `mechanicIntents`; `evaluateDesignDiagnostics` merges curve diagnostics into the shared `designHeuristics` ledger (honoring `acceptedHeuristics` and `flat_dread`/`front_loaded` intent) and exposes `designDiagnostics.pacingCurve` + `criticBrief.pacingCurve` used by all `run_design_critic` modes. `runOneShotPipeline.pacingSummary` updated to time-domain fields. Measured telemetry also records `jmp` (jump liftoffs) and `ddg` (dodge rolls via `dodgeTimer`) integrated into the blue curve.
- - `tests/pacing-unified.cjs` rewritten to cover the time-domain engine, cross-layer smooth decay, measured trace integration, diagnostics rules, wall/layer influence map behavior, Agent consistency, and headless browser UI + 3D playtest telemetry overlay. All 8 test suites pass.

## [2.0.5] - 2026-12-30

- Stage pressure `p` now evaluates peak pressure over the stage's ±12m route encounter window (plus `meanP`) instead of a single route anchor point, removing arbitrary anchor-to-boss distance jumps.
- Add scripted telegraphed AoE hazard pressure from `damage_area` actions (`hazardCount`, `hazardPressure`) so mechanic-driven `boss_phase` / meteor phases register peaks even with zero enemy spawns.
- Cutscene-spawned bosses (`spawn_wave` inside cutscene signals) create spawn stages; `finale` story nodes appear as `resolution` beats whose pressure drops naturally once the boss is defeated. Story node sorting uses `step` only when both stages declare one.

## [2.0.4] - 2026-12-30

### P0 — Unified Spatial & Stage Pacing + Terrain Heatmaps
- `ViewerPacing` now uses `WorkbenchTerrain.sampleAllLayersAt` for true route/enemy ground elevation and physical `layer` (bridge vs ground below), replacing the fixed 0.65m floor-elevation filter. Occlusion uses `WorkbenchSpatial.collectUnifiedBlockers` (room walls, doors, terrain cave walls/cliffs, independent walls and solid props).
- Universal smooth cross-layer & same-layer coupling: 3D distance + continuous `verticalLambda` factor + occlusion, configurable via `meta.pacing.verticalLambda`.
- Stage/wave analysis derived from `events`/`links` (`spawn_npc`, `spawn_wave`, `move_npc`, `kill`/`kill_all`, `boss_phase`), cutscene `signal` spawn actions and `storyNodes`. Unspawned waves never count in opening pressure; repeated waves at the same spot appear as separate causal stage beats. All curves marked `basis: "predicted"`.
- `ViewerPacing.computeHeat` draws heat only on walkable rooms and walkable terrain triangles, separated by floor and layer. 3D heat drapes each terrain layer on its own triangles. Editor panel adds `空间曲线 / 波次节奏` toggle while keeping hover, peak and rest analysis. Agent `pacingSummary` uses the identical engine/parameters and includes stage summaries.

### P1 — Art-shaped Whitebox Objects (`objects[].visual`)
- Fit visual strictly inside the actual `points` polygon (interior center search + binary scale) rather than circumscribed bounding rectangle; `rotationY` pre-rotates components and pure scale→rotation→translation hierarchy prevents shear. Explicit `overhang: true` (or `fit: false`) marks non-collision overhangs such as tree canopies.
- `visual` shares `art[]` component whitelist, 32-component cap, forbidden code-key checks and art budget. Movable crate skins follow live crate meshes; stateful gates follow `present`; `pressure-plate` keeps native feedback. Fixed movable crate ground support on freeform terrain (`supportSurfaceForBox` now samples `WorkbenchTerrain.sampleSurfaceAt`). Added read-only `view3d.visualAudit()`.

### P2 — HTML Export Consistency
- Preserve `terrain.surfaces[].floorId` and `objects[].visual` gameplay/visual fields. Explicit nested whitelist for `visual`, `components` and `material` strips internal notes/memos (`notes`, `internalReviewMemo`) while preserving all rendering parameters. Verified offline via `file://` with network disabled.

### Regression Tests
- New `tests/pacing-unified.cjs` and `tests/visual-export-integrity.cjs`; original Node suites (`spatial`, `nextgen`, `brain-and-routing`, `editor`, `refactor-acceptance`) unchanged and passing. `browser-acceptance.cjs` accepts optional `LW_BROWSER_CHANNEL` override (default `chrome`).

## [2.0.1] - 2026-12-30

- Add freeform surfaces to the editor selection, placement, inspector, undo and review workflow. Polygon handles and brushes edit the map data used by the 3D view.
- Share layer selection and blocker queries across walking, click movement and enemy pursuit. Track explicit edges, support gaps, overrides and geometry changes in terrain navigation. Report search limits separately from replay verification.
- Separate offline spatial intent from the three reference maps. Report unsupported requests and preserve noncombat intent.
- Restore previews and cancelled sequences, synchronize the player at handoff, and fix reset position and travel distance.
- Whitelist playable data, escape map labels, preserve trigger types and refresh changed doors in offline HTML. Omit unrelated map builders and editing pipeline modules.
- See tests/refactor-acceptance.cjs and tests/browser-acceptance.cjs in the repository for the mixed-level regression and offline WebGL checks.

## [2.0.0] - 2026-12-30

### Major Upgrade — Unified 3D Terrain, Isometric ARPG, Procedural Art/VFX, Real-Time Cutscenes & Standalone Offline Playable HTML Export

- **Unified Freeform 3D Terrain Engine (`lib/core.js`, `lib/procedural-art-vfx.js`, `lib/workbench-3d.js`, `lib/workbench.js`)**:
  - Added `WorkbenchTerrain` supporting irregular concave polygons, noisy organic edges, Catmull-Rom road/river/cliff splines, continuous FBM elevation profiles, explicit heightfields, free triangle meshes, and multi-layer walkable surfaces (bridges over creekbeds, cave overhangs, subterranean basins).
  - Unified terrain compilation, ground height sampling (`sampleSurfaceAt`), steep-slope/cliff collision (`buildTerrainColliders`), automatic entity regrounding (`regroundEntitiesOnTerrain`), non-destructive elevation sculpting (`applyTerrainEdit`), 2D SVG terrain/spline preview, 3D vertex-colored meshes, and GLB triangle export (`MapGlbExporter`).
  - Added 3 seed-parameterized non-rectangular offline archetypes (`forest_valley`, `winding_cave`, `narrative_courtyard`) while preserving all 24 existing architectural briefs and all 5 built-in maps with zero regression.
- **Decoupled Player Runtime & Diablo-Style Oblique/Isometric ARPG Mode (`lib/workbench-3d.js`, `lib/core.js`)**:
  - Decoupled player world state (`x`, `z`, `footY`, `yaw`, `hp`, trail, story progress) from active camera projection. Supports seamless live switching between First-Person and Isometric ARPG (`V` key or toolbar) plus Perspective/Orthographic toggle without resetting world or player state.
  - Added articulated 3D hero proxy (idle/walk/attack slash/dodge roll/hit flash), screen-space WASD + ground/enemy click-to-move/attack, visual-only foreground roof/overhang cutaway (physics/enemy LOS unchanged), and configurable lightweight ARPG combat (melee arc, dodge i-frames, telegraphed enemy attacks, wave spawns, `kill_all`/`boss_phase` triggers).
- **Declarative Procedural 3D Art & Real-Time VFX (`lib/procedural-art-vfx.js`, `lib/core.js`)**:
  - Added schema-validated `art[]` (composable primitives, curves/extrusions, instanced route-avoiding scatter, point lights, safe declarative animations, explicit `collision.solid` vs pure decoration) and `vfx[]` (particles/embers/fog/aura, rotating magic circles, ring waves, beam trails, animated combat telegraphs).
  - Enforced strict no-arbitrary-JS security validation and particle/instance budgets (`ART_BUDGET_LIMITS`) plus a non-destructive pure-whitebox view toggle (`美术/特效`).
- **Real-Time Cutscene Sequencer, Story Nodes & Planner Review Workflow (`lib/core.js`, `lib/workbench-3d.js`, `lib/nextgen-ui.js`)**:
  - Added unified multi-track `cutscenes[]` (`camera`, `entity`, `vfx`, `subtitle`, `signal` tracks) with play, pause, timeline scrub, replay, stop, and idempotent skip (`onceOnSkip` prevents duplicate rewards/spawns and guarantees player control restoration).
  - Added `storyNodes[]` supporting continuous play from start/selected node, single-node preview, live walked trail/distance/time telemetry with configurable `m/s` speed override, and persistent planner review status (`pending` / `approved` / `needs_revision` / `needs_recheck`) + memos with automatic fingerprint-based invalidation (`approved` → `needs_recheck`) when related geometry/events change.
- **Standalone Offline Playable HTML Exporter (`lib/html-exporter.js`, `main.js`, `sync_manual_bundle.cjs`)**:
  - Added unified `export_whitebox({ format: 'html' })` and UI `🎮 独立 HTML 试玩版 (.html)` exporting a single self-contained offline HTML file (~1.7 MB, zero external CDN/network dependencies) bundling Three.js r128, `core.js`, `procedural-art-vfx.js`, `workbench-3d.js`, pure-playtest HUD/story drawer/cutscene overlay, and map JSON.
  - Added explicit `exportCapabilityBoundary` across `html`, `glb`, `unity`, `ue`, and `json` exports so engine-side limits are always stated honestly.
- **Expanded Knowledge Base & Semantic Routing (`manual/level-design/`, `lib/core.js`, `main.js`)**:
  - Added 5 original next-gen modules (`genres/isometric-arpg.md`, `craft/natural-terrain.md`, `craft/procedural-3d-art.md`, `craft/realtime-vfx.md`, `craft/interactive-cinematics.md`) grounded in primary industry sources while preserving all 79 verbatim upstream skills and narrow-edit scope isolation.
  - Retained Three.js r128 UMD vendor for full compatibility with `workbench-3d.js` and single-file offline HTML export; documented the r128 vs r187 reference boundary in `upstream-knowledge-matrix.md` and `craft/procedural-3d-art.md`.
  - Extended `sync_manual_bundle.cjs` to sync and `--check` 36 manual files plus embedded `WORKBENCH_HTML_RUNTIME` into `main.js` from single source files.

## [1.6.0] - 2026-12-21

- Adapt offline footprints, entrance courts, gallery connections, lock ordering and projecting balconies to a brief. Expose spatial planning and route samples in co-design.
- Stage floor-scoped window, balcony and cover edits or a Cindy task proposal, validate the candidate and commit via one undo snapshot.
- Add regression tests for layout, selection boundaries, proposal transport and 2D interaction.

## [1.5.11] - 2026-12-10

- Large maps simplify distant small cover props and room labels, and generate detailed outlines as the camera approaches their chunks. The 3D toolbar toggle restores full detail for inspection.
- Batch ladder hatch trims and the ghosted floor plates shown during single-floor inspection.
- Adapt render resolution during sustained slow frames and restore it when the viewport is idle.

## [1.5.10] - 2026-12-10

- Batch opaque floor plates, steps, doors and static props into spatial groups while preserving entity picking and edit handles.
- Reuse the directional shadow map while the camera moves. Invalidate it when the scene or a moving shadow caster changes, and dispose old shadow targets on rebuild.
- Reuse walk geometry, floor blockers and entity indexes across playtest frames. Skip distant climb candidates and offscreen labels early.

## [1.5.9] - 2026-12-08

### Added & Fixed (Precision Knowledge Routing, Bilingual Search, Honest Export/Import, Vertical Boundary Physics & Knowledge Sufficiency)
- **Unified 5-Scope Knowledge Router & No ARPG Fallback (`lib/core.js`, `main.js`)**:
  - Added `classifyTaskScope` unifying scope detection across `property_edit`, `component_edit`, `local_mechanism_edit`, `full_level_design`, and `full_review`, shared by both `routeArchitectureSections` and `routeSkillsSemantic`.
  - Added `detectExplicitGenreId` + neutral `NEUTRAL_DESIGN_PROFILE` (`general`, `genreDetected: false`) so pure architectural or narrow component edits (e.g., editing a window, designing a church or hospital with an atrium, adjusting enemy patrol speed) never fall back to `arpg` or auto-read `combat-encounters.md` / full stealth playbooks.
  - Replaced fixed 42% playbook budget split with priority-driven dynamic allocation in `readRoutedManuals`, preventing irrelevant genre playbooks from truncating building/spatial sections; expanded `UPSTREAM_SEMANTIC_RULES` to 46 rules and excluded default `playerCapabilities` (`walk`, `sprint`, `interact_F`, `climb`) from hijacking upstream skill slots.
- **Bilingual Word-Boundary Search, Task-Matched Upstream Previews & Knowledge Sufficiency Assessment (`main.js`, `MANUAL.md`, `ghost.json`, `locales/`)**:
  - Added `query_knowledge_skills({ mode: "search", query, scope })` with concept-group bilingual ZH↔EN expansion (covering `门禁`, `权限`, `软锁`, `触发器`, `中庭`, `窗户`, `潜行 视锥`, `音效`, etc.) and ASCII word-boundary matching to eliminate substring polysemy false hits (`door` vs `indoor`/`outdoor`, `lock` vs `blockout`, `gate` vs `navigate`).
  - Upgraded `buildUpstreamSkillPreview` to select the highest-scoring task-relevant section (`previewSource: "task_matched_section"`) when matched and explicitly mark `isPreviewOnly: true` + `previewNote`.
  - Embedded the **Knowledge Sufficiency Assessment** principle in Plugin Context (`buildCoDesignPrompt`), `MANUAL.md`, `ghost.json`, and tool notes, and integrated search logging into `skill_audit_log.json` with strict 5-stage separation (`recommended`, `search`, `preview`, `read`, `applied_decision`).
- **Bias-Free Contextual Design Critic Heuristics (`lib/core.js`, `main.js`, `design-critic.md`)**:
  - Refactored `analyzeLevelExploitsAndSecurity` into neutral factual `progressionContext` (`nearbyDoorSwitches`, `floorProgressionSummary`, `routeBypassObservation`, `progressionMetrics`) and wired contextual checks (`nearby-door-switch`, `route-gate-bypass-review`) strictly into Tier-2 Design Heuristics calibrated by genre and Design Intent.
  - Removed false `"Shortest Path"` wording (explicitly `isGloballyShortestProven: false`), renamed `keycardCarriers`/`keycardTakedownUnlocks` to `killTriggeredEnemies`/`killTriggerUnlocks`, recognized teaching/opening/ordinary/return/optional switch contexts, and added an explicit non-bloat note against inflating enemy/lock counts.
- **Physics-Consistent Vertical Boundary Reachability (`lib/core.js`)**:
  - Replaced hardcoded `1.2m` / `1.8m` thresholds in vertical drop/climb checks with `checkVerticalBoundary` reusing authoritative `resolveRoomEdges`, `openingCuts` (open doors), `collectFloorOpenings` (stair/ladder cutouts), `resolveRuntimeObject` (dynamic/stateful roofs wired to `openGates`), and player metrics (`pm.height`, `pm.stepHeight`), plus `resolveVerticalCrossingPts` for balconies overlapping lower atria.
- **Direct File Import & Honest Native Export Feedback (`main.js`, `lib/workbench.js`, `main-view.js`, `main-view.html`, `ghost.json`)**:
  - Added `import_map` (`workdirPath` / `libraryPath` / `dataPath`) for direct file import without inline JSON pasting; separated UI import canvas loading from async host persistence feedback while keeping `expectedRevision` conflict protection intact.
  - Declared `"library": true` (`minCindyVersion: "0.1.169"`) for native OS Save As + Reveal-in-Folder + Copy JSON, and fixed `export-file` so write failures across both plugin `data` and `library` truthfully return `ok: false, status: "failed", method: "none", backupSaved: false, dataPath: null, libraryPath: null`.

## [1.5.8 · Knowledge maintenance] - 2026-12-08

- Freestanding wall objects use their wall style in plan view. Guardrail rails/posts follow the footprint rather than the world-aligned bounding box. Default heights are shared with the matching room-edge style; explicit map/state heights are not migrated.
- One-click partial roofs are generated against the room polygon, not its bounding rectangle. If no safe footprint can be produced, the operation reports the problem before writing the map or its undo history.
- Explicit compound building designs may read one building program and one key space type, without widening the character budget or the routing for unrelated local tasks. Existing design knowledge and all five built-in maps are preserved.
- The two READMEs, manifest and current audit describe the 1.5.8 release. The READMEs identify maintainable bundle inputs and the reproducible sync/check workflow; historical audit entries remain labelled as such.

## [1.5.8 · Architecture] - 2026-12-08

### Added & Unified (Architectural Space Expression)
- **One authoritative resolver (`map-geometry.js`)**: `resolveRoomWallHeight` / `resolveRoomEdges` / typed `wallRuns` / `buildWallLayout` / `wallRunPieces` / `resolveRoomCover` / `resolveRoomArchitecture`. The 2D plan, 3D view, walk collision, pacing & proximity occlusion, validation and UE / Unity / GLB export all read the same result. Height terms: `floors[].height` = storey height and the default full wall; `rooms[].wallHeight` = room default (absent → storey height, `0` → no perimeter wall); `edgeOverrides` = per-edge exception; `ceilingHeight` = declared clear height; roof geometry only in `objects[kind="roof"]` or upper-floor slabs.
- **Removed conflicting wall rules**: the 3D view no longer caps unspecified walls at `min(2.4, 0.8 × storey)`; door clear height defaults to 2.4 m everywhere (3D used none, exports used 2.4); collinear walls of different heights are no longer raised to the tallest one (shared edges still merge once, strongest structure / tallest wins).
- **New room fields**: `spaceType` (`indoor` / `outdoor` / `semi_outdoor`), `roofCoverage` (`open` / `covered` / `partial`), `ceilingHeight`, `edgeOverrides[{ edgeIndex, type: wall|low_wall|railing|open, height? }]` (legacy `openEdges` still honoured). Wall objects gain `wallType` (`wall` / `low_wall` / `railing`).
- **`windows[]`**: static wall openings `{ points, width, sillHeight, height, frameColor?, glassColor? }` sharing the door locator (`openingCuts`); walls keep a solid sill + head, the band renders as glass + frame. Relative placement `onEdge` / `between` + `at`. Never changes collision or passability. Patch key `upsertWindows`; included in edit-context slices, bounds, outlines, deletion and undo.
- **3D presentation**: Perspective & Isometric keep the 1.2 m section preview (dark cut face; low walls keep their cap; railings = posts + rails; door frames; windows show glass, or a blue mark on the cut face when above the section). Isometric gets a separate **Show walls** toggle (display only). Walk shows true heights, glass & frames, opaque roofs, every floor (upper slabs are ceilings), a sky backdrop and wall-occluded room labels; leaving walk restores the editing presentation.
- **2D / inspector**: schema style marks railings, low walls and explicit open edges; plan style uses typed runs and window symbols. Room inspector has a **建筑结构** section (space type, roof, default wall height / follow storey, ceiling height, measured roof cover with one-click roof, collapsible per-edge overrides). Window and wall-object inspectors; `＋ 窗户` placement in 2D and 3D; windows draggable along walls in 2D and 3D.
- **Validation**: errors for invalid `spaceType` / `roofCoverage` / `ceilingHeight` / `edgeOverrides` (index range, type, height, duplicates) / windows / `wallType`; warnings `room-space-missing` (or one `arch-undeclared` summary on legacy maps), `room-space-roof-mismatch`, `room-roof-missing`, `room-roof-unexpected`, `room-ceiling-mismatch`, `room-edge-conflict`, `window-off-wall`, `window-too-tall`, `window-door-overlap`, `window-overlap`, `door-no-wall`, `roof-overlap`, `wall-object-duplicates-room-wall`.
- **AI generation**: generation / patch prompts, session context, tool descriptions, `spec-and-patch.md §4b` and `MANUAL.md` require explicit architecture per room; `validate_and_analyze` returns an `architectureSummary`; the offline draft template now produces declared spaces, roofs, railings / low walls and windows.
- **Built-in maps**: all 5 maps declare every room; Twin Towers' sill / lintel / facade wall objects (27) became 6 real windows on room walls; the Cathedral's stone-rail wall objects (6) became per-edge low walls, with new roofs (nave vault, crypt vaults with stairwell notches, gallery, porch, gatehouse), tall nave / choir windows and rooftop parapets; Showcase, Mechanics Gauntlet and Metrics Gym got roofs, windows and open-air railings / parapets. Reachability, topology, one-way traps and nav fingerprints are identical to before.

## [1.5.3] - 2026-12-07

### Fixed & Upgraded (Deepened Unified Gameplay Architecture — Follow-Up to v1.5.2 Independent Review)
- **P0-1 Unified Jump Horizontal + Vertical Physics, Measurement & Solver (`map-geometry.js`, `workbench-3d.js`, `main-view.js`)**:
  - Defined explicit shared horizontal motion model `JUMP_HORIZONTAL_MODEL = 'air_control_speed_multiplier'` and `computePlayerHorizontalSpeed(rawPlayer, { grounded, sprinting, carrySpeedMultiplier, assumeJumpEnabled })`, consumed identically by `workbench-3d.js:walkSpeed()`, `stepJumpTick`, `simulateJumpArc`, `measureJumpMetrics`, `canJumpAcross`, and `brain-entry.js:measure_player_metrics`.
  - Moved walk-mode horizontal movement (`walkKeyboardMoveDirWorld` + `stepPlaytest(dt, moveDirWorld)`) into the same fixed-timestep `physAccum` loop as vertical jump integration (`stepPhysicsFixed`) for exact 30/60/120fps vertical AND horizontal determinism.
  - Removed the artificial `+pm.radius * 1.4` (`+0.49m`) collider overhang bonus in `measureJumpMetrics` so reported gaps never exceed real 3D room landing; when `airControl = 0`, active `standJumpDistanceM / runJumpDistanceM / effectiveGap* === 0`; when `jump.enabled = false`, active measured jump capabilities strictly report `0` while tuning previews live separately under `previewWhenEnabled`.
- **P0-2 Real Goal Validator, Level Completion Conditions & Replayable Solution Trace (`map-geometry.js`, `brain-entry.js`)**:
  - Added `extractLevelGoals(data)`, `validateLevelGoals(data)`, and independent shared-rule trace replayer `verifySolutionTrace(data, trace)` (strictly rejecting forged doors, absent goals, disconnected regions, and unknown step types).
  - Expanded solver output to a 6-level reachability taxonomy: `roomStates`, `regionReachability`, `entityReachability`, `interactionReachability`, `goalValidation`, and `levelClearability` (`confirmed_clearable` / `potentially_clearable` / `manual_verification_required` / `unclearable`, plus `fullGameplayVerified`, `solutionTrace`, and `traceVerification`).
  - Stopped treating `reachedRooms.size >= playableRoomCount` as sufficient for completion (a 1-room level split by an unclimbable wall now truthfully reports `goal.status = 'unreachable'`, `levelClearability.status = 'unclearable'`, `fullGameplayVerified = false`, and emits the `goal-unreachable` hard constraint in Brain diagnostics).
- **P0-3 True Multi-Capability Component Composition, `CAPABILITY_REGISTRY` & Full 3D Routing (`map-geometry.js`, `workbench-3d.js`, `map-validate.js`, `validate_ai_map.py`, `AI_GUIDE.md`, `brain-entry.js`)**:
  - Added explicit `CAPABILITY_REGISTRY` documenting precedence (`existence(states.present)` > `carried_exclusion` > `active_state_overrides` > `live_pose` > `base_defaults`), composable components, and incompatible combinations.
  - Added `object-capability-incompatible` as the 64th synchronized validation rule across JS (`map-validate.js`), Python (`tools/validate_ai_map.py`), `AI_GUIDE.md` (64/64 parity), and Brain tools (rejecting `movable.enabled` on non-physical/volume/goal kinds or non-4-vertex concave/rotated footprints).
  - Rewrote `resolveRuntimeObject` so stateful `present: false` and state flags (`solid`, `walkable`, `climbable`, `height`, `baseHeight`, `points`, `movable`) ALWAYS take precedence over `liveCrates`, and routed ALL 3D crate/climb/plate/blocker/HUD systems (`rebuildMeshes`, `updateDynamicCrateVisual`, `syncStatefulCratesAfterStateChange`, `tryPushCrate`, `stepWalkCapsule`, `findNearestGrabbableCrate`, `tryWalkCrateAction`, `groundHeightAt`, `supportSurfaceForBox`, `collectWalkBlockers`, `evaluatePressurePlatePhysical`, `findBestClimbCandidate`) through `getObjectCapabilities` / `resolveRuntimeObject`.
- **P1 Spatial Solver Reliability & Zero Hardcoded `stepHeight` (`map-geometry.js`, `workbench-3d.js`)**:
  - `analyzeIntraRoomNavigation` now checks real `simulateJumpArc` horizontal reach against `obsSpan + 2 * radius` and `canStandOn` before letting players cross low non-standable obstacles (wide non-standable low slabs remain solid walls even when jump apex exceeds their height).
  - Upgraded crates to real axis-aligned rectangular footprints (`width × depth`) across intra-room navigation, directional `doorAxis` / `stairAxis` doorway & stair clearance checks, and 3D combined player + carried rectangular crate wall collision (`stepWalkCapsule`).
  - Added `checkCratesFitOnPlate` verifying physical vertical stacking (with ceiling clearance) or non-overlapping side-by-side contact packing when multiple crates share one pressure plate.
  - Removed hardcoded `0.25m` `stepHeight` clamps in `groundHeightAt` and `supportSurfaceForBox` (and `0.45m` in push vertical check).
- **P1 Solver Performance & Agent Verification Loop (`map-geometry.js`, `brain-entry.js`)**:
  - Upgraded `analyzeDynamicReachability` to goal-directed Best-First binary max-heap search (`scoreState`), memoized `computeOpenTargets`, `plateFitCache`, `traceNavCache`, O(1) analytic rectangle landing (`findValidPolygonLandingSpot`), and O(1) static ground-object skip in `getCeilingHeightAt`. `mechanics-gauntlet.json` now solves 8/8 rooms + `confirmed_clearable` + 19-step independently verified `solutionTrace` in ~49–185ms (`61 states`, `budgetExceeded: false`) with zero dropped physical checks.
  - Connected `capabilityRegistry`, `goalValidation`, `levelClearability`, `solutionTrace`, and `traceVerification` into `plan_design_intent`, `evaluateDesignDiagnostics`, `measure_player_metrics`, and `criticBrief`.
- **Verification**: Added standalone suite `tools/check_v153_unified_architecture.cjs` and bundled `level-workbench-1.5.3-tests.zip` (15/15 automated algorithm + simulated-host browser suites passing against cleanly extracted plugin ZIP; real Cindy Desktop & live-LLM multi-turn runs explicitly noted as pending manual acceptance in `AUDIT.md`).

## [1.5.2] - 2026-12-07

### Fixed (Unified Gameplay Framework & Independent Review Fixes across Runtime, Validator, Solver & Agent)
- **P0-A Unified Object Capability & Initial Pose Parity (`map-geometry.js`, `workbench-3d.js`)**: Added `getObjectCapabilities(data, object, opts)` and upgraded `resolveRuntimeObject` to resolve canonical `movable.initialPosition` consistently across Runtime, Validator, and Solver. Fixed `analyzeDynamicReachability` so immovable crates (`movable.enabled: true, pushable: false, carryable: false`) NEVER move within their home room or reposition as stepping stones (`if (!c.caps.canMove) continue;`), while crates initially placed overlapping a pressure plate activate it at `t = 0` (matching 3D runtime 1:1). Also suppressed false push/carry HUD prompts on immovable crates in 3D Walkthrough.
- **P0-B Unified Exact 2D Polygon Geometry for Non-Rectangles & Concave/L-Shapes (`map-geometry.js`, `workbench-3d.js`)**: Added exact 2D polygon geometry primitives (`boxToPolygonPoints`, `pointToBoxDistance`, `segmentsIntersect2D`, `closestPointOnSegment`, `closestPointOnPolygonEdge`, `polygonEdgeDistance`, `pointToPolygonDistance`, `polygonsOverlapOrNear`, `findValidPolygonLandingSpot`) using AABB strictly as an O(1) coarse pre-filter. Upgraded `evaluateClimbCandidate` to compute exact edge gap, true strictly-interior `landingPos`, inscribed ledge depth (rejecting empty L-notches & skinny L-arms), multi-point capsule headroom, and ascent trajectory collision against all active solid obstacles. Upgraded `workbench-3d.js:evaluatePressurePlatePhysical` to exact polygon distance/overlap for both players and crates (eliminating AABB false triggers in concave plate notches).
- **P0-C Intra-Room Spatial Partitioning & Player vs Crate Navigation (`map-geometry.js`)**: Added `analyzeIntraRoomNavigation(data, room, opts)` performing dual-radius 2D connected-component analysis per room against exact polygon obstacles and solid non-open room walls, distinguishing player (`allowClimbOver: true`, `pm.radius`) from crates (`allowClimbOver: false`, crate width & height) and tracking stateful interior gates. Integrated region-aware connectivity into `walkReachable` and `analyzeDynamicReachability` state signatures & transitions so same `roomId` never implies connectivity; borderline razor-edge clearances conservatively report `manual_verification_required` (never `confirmed_reachable`) and populate `uncertainIntraRoomPaths`.
- **P1-A Jump Parameter Boundary Semantics (`workbench-3d.js`)**: Separated immediate jump input (`executeJumpIfReady(pm, { immediate: true })`) from pre-landing jump buffering (`jumpBufferSec > 0`), fixing `jumpBufferSec = 0` so normal grounded jumps work immediately while disabling pre-landing buffering; gated coyote jumps strictly by `coyoteTimeSec > 0`; removed the `Math.max(0.25, pm.jump.airControl)` floor clamp in `walkSpeed()` so `airControl = 0` yields exact `0` airborne steering speed.
- **P1-B Unified External Map Update & Unsaved-Edit Protection (`main-view.js`, `brain-entry.js`)**: Routed ALL external/host map update pathways (`map-updated`, `focus-canvas`, `hydrateFromHost`, `conflict-load-latest`, `rollback`) through a single `applyIncomingMapUpdate(...)` guard in `main-view.js`, and enriched `brain-entry.js` `focus-canvas` & `offline-seed` broadcasts with `revision`, `lastEditor`, and `source`. Incoming `focus-canvas` (`open_canvas`) can never silently overwrite unsaved local edits (triggers `#saveConflictBar` + non-destructive `focusId` highlight), automatically flushes outgoing dirty maps before switching maps, and rejects stale-revision downgrades.
- **Verification**: Added comprehensive standalone regression + real 3D WebGL + real `main.js` Brain suite `tools/check_v152_unified_framework.cjs` and bundled `level-workbench-1.5.2-tests.zip` (14/14 suites passing against cleanly extracted plugin ZIP; `level-workbench-1.5.1.*` preserved untouched).

## [1.5.1] - 2026-12-07

### Fixed (P0 Real-Playtest Fixes — Stateful Runtime Geometry, Pressure Plate Inspector, Property Bindings & Save Queue)
- **P0-1 Unified Runtime Stateful Object State (`map-geometry.js`, `workbench-3d.js`)**: Introduced `resolveRuntimeObject(data, obj, { overrides, liveCrates })` and expanded `resolveObject` (`points`, `solid`, `baseHeight`, `height`, `floorId`, `walkable`, `climbable`, `slopeDeg`, `present`) as the single source of truth across climbing (`evaluateClimbCandidate`), overhead headroom (`getCeilingHeightAt`), landing blockers, standing support (`groundHeightAt`, `supportSurfaceForBox`), collision (`collectWalkBlockers`), triggers (`sourceContainsPlayer`, `evaluatePressurePlatePhysical`), and 3D visuals. Moving `o_ding` in `sample-mechanisms` (or ANY stateful object generically) immediately invalidates old positions and updates climb/collision/support at the new position; standing on a moving/vanishing platform drops the player cleanly (`recheckPlayerSupportAfterStateChange`).
- **P0-2 Direct In-Place Editing of Existing Pressure Plates & Trigger Rules (`workbench.js`, `workbench.css`, `workbench-3d.js`)**: Selecting any pressure plate or trigger source now renders clearly separated **「本物件属性」**, **「已绑定触发规则（逐条直接编辑，保留原 ID）」** (editing `plateMode`, `activator`, `minWeight`, `releaseReset`, `repeatable`, `delaySec`, `require`, `targetId`/`targetState`, `actions[]` in place without creating duplicates), and a collapsed **「＋ 新增一条触发规则」** `<details>` section. Added `delaySec` & explicit `repeatable: false` support on `pressure_plate` rules in 3D, plus automatic 3D playtest cache reset & `state.revision` bump on `commitMapMutation` and `loadMap`.
- **P0-3 Systemic Entity Property Binding Audit & Fixes (`workbench.js`, `map-geometry.js`)**: Fixed 2D drag/resize/dimension edits on movable crates to sync `movable.initialPosition` & `resetPosition` (fixing 3D crate spawning at old positions); added stateful object `initialState` and per-state property editors (`present`/`solid`/`walkable`/`climbable`/`baseHeight`/`height`) and synced base edits with active state overrides; added Room `kind`/`width`/`depth`, Door `height`, Enemy `sightRange`/`sightAngle`/`hp`/`speed`; fixed `qeObjClimb` checkbox default display; eliminated all `Number(...) || default` bugs that clobbered explicit `0` values (`wallHeight`, `facing`, `minWeight`, `delaySec`, `stepHeight`, `coyoteTimeSec`); committed active inputs on map switch before changing `state.key` and preserved initial `#map=` hash across host hydration reloads.
- **P0-4 Per-Map Serialized Save Queue, Visible Save Feedback & Multi-Window Sync (`main-view.html`, `main-view.css`, `main-view.js`, `brain-entry.js`)**: Replaced the single global `saveDebounce` + silent `catch {}` with a per-map serialized save queue (`mapSaveQueues`) using deep-cloned snapshots, automatic flush before map switches / entering 3D / AI Co-Design / Critic / page hide / unload, a live header `#saveStateBadge` (`未保存` / `正在保存…` / `已保存 rev N` / `保存失败` + `#saveRetryBtn` / `版本冲突` + `#saveConflictBar`), unsaved local edit protection against incoming `map-updated`, and `originClientId`-tagged `map-updated` broadcasts on user UI saves to live-sync `mainView` ↔ `taskView`.

### Fixed (Stability, Dynamic Reachability, Concurrency Security & 3D Physics)
- **Concrete Resource-Aware Dynamic Reachability Solver (`map-geometry.js`, `brain-entry.js`)**: Fixed single-crate multi-plate reuse bug (`analyzeDynamicReachability`) where one crate could satisfy two separated `hold` pressure plates simultaneously. Replaced aggregate weight checks with a concrete state-space solver tracking player room, player-on-plate occupancy, per-crate concrete locations (`room:*`, `plate:*`, `step:*`), physical plate-bridging & stepping-stone overlap exclusivity, `hold`/`latch`/`toggle` states, crate door/corridor/stair transport clearance, player-leaving-plate door-closing dynamics, return-path traps (`returnBlockedRooms`), and full physical validation (gap, `deltaY`, ceiling headroom, ledge depth) of explicit `connections[]`. Explicitly distinguishes `confirmed_reachable`, `potentially_reachable`, `unreachable`, and `manual_verification_required`.
- **Trusted Auto-Repair Budget Enforcement (`brain-entry.js`)**: Stopped trusting model-supplied `origin: "user_requested"` to reset or bypass auto-repair budgets. Agent `rollbackToRevision`, key renaming/recreation, and concurrent `Promise.all` calls are all serialized and budget-enforced; budget resets occur ONLY on trusted user UI edits/actions or trusted host new-turn events (`host-context-changed` / `user-turn-started` / host-injected `session_context.turn_id`).
- **Mandatory `expectedRevision`, Serialized Write Locking & Trusted Overwrite Grants (`brain-entry.js`)**: Modifying any existing saved map via `apply_patch` or `create_or_update_map` now requires integer `expectedRevision` (`REVISION_REQUIRED`), re-verified inside `withStorageLock` right before persistence. Raw Agent `forceOverwrite: true` is rejected (`UNTRUSTED_FORCE_OVERWRITE`); conflict override requires a single-use UI-issued `overwriteToken` (`grant-overwrite`). History snapshot, design intent, and session binding write failures are explicitly surfaced (`historyDegraded: true`, `rollbackCapability: "degraded"`, `persistenceWarnings`).
- **Skill Usage Closed Loop (`map-geometry.js`, `brain-entry.js`, `main-view.js`)**: Supports active Agent `semanticClassification` directly (`classificationSource: "agent_semantic"`, zero extra LLM calls) while transparently labeling fallback scoring as `heuristic_keyword_fallback` (never misrepresented as an independent LLM classifier). Added TOC listing (`listSections: true`), targeted `file` + `section` + `maxChars` bounded reading in `query_knowledge_skills`, strict separation of `recommended` vs `read` vs `applied_decision` audit logs, and `appliedSkills` design-decision attribution in generation & Design Critic.
- **3D Combined Gameplay Physics & Parameter Audit (`workbench-3d.js`, `map-geometry.js`)**: Wired previously unlinked UI parameters (`climb.allowChained`, `jump.allowRunJump`, `climb.maxSlopeDeg`) in both 3D runtime and reachability/jump analysis; added gravity settling (`settleFloatingCrates`) when unstacking crates, pushing crates off platform edges, or retracting dynamic pads; blocked push-only crates from climbing stairs; enforced carried-crate footprint width against narrow doorways/corridors.
- **Clean Release Packaging (`tools/sync_cindy_plugin.py`)**: Removed accidental `示例.zip` from plugin directory and added an automated check forbidding any `.zip`/`.cindy`/`.bak` files inside the plugin package plus strict `main.js` ↔ `lib/core.js` sync verification. Added standalone reproducible test suite ZIP (`level-workbench-1.5.1-tests.zip`).

## [1.5.0] - 2026-12-07

### Fixed (Code Review & Pressure Plate Bugs)
- **Enforced Auto-Repair Budget (`brain-entry.js`)**: Replaced advisory-only `recordPatchPass` with persisted, session-scoped programmatic budget enforcement (`repair_budgets.json`, default 3 passes, user-configurable 1–12). Failed `VALIDATION_FAILED` calls consume budget; recreating/renaming maps cannot bypass it; user-initiated edits reset cleanly.
- **Field-Level Patch Safety & Concurrency (`map-geometry.js`, `brain-entry.js`)**: Upgraded `applyAiPatch` from whole-entity replacement to recursive field-level deep merge (`mergeMode: "merge"` default), with explicit replacement (`_replace: true`, `replaceIds`, `mergeMode: "replace"`), explicit deletion (`null`, `_unset`), monotonic revisions, 15-snapshot rollback (`rollbackToRevision`), and `expectedRevision` conflict detection.
- **Unified Trigger & Event Validation (`map-geometry.js`)**: Upgraded `validateTriggerRules` (shared by Agent, 2D, 3D, Pipeline) to catch non-array `events`, missing `teleport_player` / `move_npc` destinations, empty `show_message` text, wrong entity types for `kill`/`clear_room`/`pressure_plate`, missing/deleted/mismatched targets, and conflicting `plateMode` / `releaseReset`.
- **Checked FS Persistence & Hard Constraint Export Gate (`brain-entry.js`, `main-view.js`)**: Every write checks actual host return status (`writeFsChecked`), rolls back map file on partial index write failure, prevents `export_whitebox` from reporting success on write errors, and requires explicit user confirmation before exporting maps with unresolved Hard Constraints.
- **Pressure Plate Reset Bug (`workbench.js`, `workbench-3d.js`, `map-geometry.js`)**: Fixed bug where unchecking "reset on leave" omitted `releaseReset` while 3D runtime treated `undefined !== false` as reset-on-leave. Added 3 canonical modes (`hold`, `latch`, `toggle` on rising edge), activator/weight rules, vertical contact checks, and declarative multi-source AND/OR target recomputation.
- **Doc & Tool Consistency**: Made `patch` optional in `apply_patch` when passing `acceptedHeuristics`, `designIntent`, or `rollbackToRevision`; aligned `ghost.json`, `locales/`, `MANUAL.md`, and `spec-and-patch.md` 1:1.
- **Floor-Aware Branch Payoff Validation (`brain-entry.js`)**: Fixed bug where upper-floor loot falsely satisfied lower-floor optional branches; added explicit `routes[].payoff` validation.

### Added (Gameplay Prototyping, Knowledge & Review)
- **Movable Push / Carry / Stackable Crates**: Full 2D presets (`+ Light Crate`, `+ Heavy Crate`, `+ Platform`, `+ Plate`), Inspector editor (size, weight, solid, pushable, carryable, climbable, walkable, plate activation, push speed, carry speed multiplier, stackable), and 3D Walkthrough interaction (`WASD` push, `G` carry/drop with anti-clipping & stacking).
- **Configurable Climbing & Disabled-By-Default Jumping**: Unified Player Metrics sidebar panel, `E` smooth animated mantling with real foot-to-top `deltaY` and headroom checks, crate-assisted climbing (`1m` crate -> `2m` platform), disabled-by-default `Space` jumping, and shared 60Hz fixed-timestep `measure_player_metrics` tool.
- **Dynamic Capability-Aware Reachability & 2D Overlay Layer**: Bounded state-space solver distinguishing 9 traversal modes + honest `manual_verification_required` flag + 2D `Reachability` overlay layer + Inspector climb readiness cards.
- **Full 79-Skill Awesome Gamedev Agent Skills Integration**: Preserved verbatim commit `523eb36dee00ab9c4c1d7a5eff1406e49ea5bc10` in `external-skills/`, generated 79-skill `upstream-knowledge-matrix.md`, added `query_knowledge_skills` (`route`/`list`/`read`/`audit`) with LLM-semantic-first routing (fixing "horror puzzle + boss -> ARPG" regex hijack) and real persisted `skill_audit_log.json`.
- **3-Mode Design Critic (`run_design_critic`)**: `light_self_review`, `independent_agent` (genuine isolated Cindy task; never impersonates self-review if unavailable), and `deep_review` (playtest telemetry + real 3D WebGL screenshot attachments).
- **Two Built-In Playable Maps**: `mechanics-gauntlet` (7-stage Kishōtenketsu course) and `metrics-gym` (rapid metric tuning gym).

## [1.4.0] - 2026-12-07
- Systematic AI level designer knowledge base (9 genres × 9 craft modules), 3-tier diagnostics, Design Intent (`plan_design_intent`), and 5-dimension Critic packet.

## [1.3.0] - 2026-12-07
- 7 trigger types × 7 live playable 3D Walkthrough events, wall-occluded stealth cones, F-key interact/kill, Reset Playtest.

## [1.2.0] - 2026-12-07
- 4-mode beginner UI, 2D visual building/resizing/linking, 3D stair climbing fix & multi-floor A* minimap navigation.

## [1.1.0] - 2026-12-07
- Native Cindy `pickModel` + reasoning effort, `agent.tasks` co-design sessions, side-by-side `taskView`.

## [1.0.0] - 2026-12-07
- Initial BlockoutBench Cindy plugin with Unity/UE/GLB whitebox export and wall-occluded pacing.
