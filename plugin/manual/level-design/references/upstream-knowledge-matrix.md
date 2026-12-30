# Upstream Knowledge Coverage Matrix (Awesome Gamedev Agent Skills)

- **Upstream Repository**: `https://github.com/gamedev-skills/awesome-gamedev-agent-skills`
- **Pinned Commit**: `523eb36dee00ab9c4c1d7a5eff1406e49ea5bc10` (`2026-12-04 19:48:46 +0545`)
- **License / Attribution**: Apache-2.0 (verbatim `external-skills/LICENSE` & `external-skills/NOTICE`)
- **Preserved Scope**: All **79** upstream `SKILL.md` files, **109** `references/*.md` files, **18** `scripts/*` files, and **5** `router/*` files preserved 100% verbatim.
- **On-Demand Runtime Access**: Never load all 79 skills into context. Use `query_knowledge_skills({ mode: 'route' })` to select 1–4 relevant skills, then `query_knowledge_skills({ mode: 'read', skillIds: [...] })` to load verbatim upstream text on demand.
- **Provenance Boundary**: Every upstream skill is tagged `source: upstream:awesome-gamedev-agent-skills`; Level Workbench adaptations live in `manual/level-design/` and never silently replace or delete upstream knowledge.

## 1. Priority Deep-Adapted Skills (Level Workbench v1.5.3)

| Skill ID | User Demand | AI_MAP_SPEC Translation | Workbench Tools | Programmatic Checks | Engine-Only (Not Simulated Here) | Status | Verification |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `level-design` | Core level layout, pacing curves, gating order, teaching loops, playtest-by-proxy | meta.player, routes[], links[], events[], connections[], meta.designIntent | plan_design_intent, measure_player_metrics, validate_and_analyze, run_design_critic | Dynamic reachability BFS, state-space soft-lock, one-way drop trap, pacing heuristics | Art lighting passes, baked static CSG meshes, audio mix cues | `integrated_tool_and_check` | check_knowledge_and_diagnostics.cjs + check_v15_backend.cjs + check_v151_reachability_and_safety.cjs + check_v15_3d_gameplay.cjs + check_v151_3d_combined_physics.cjs |
| `platformer` | Jump arc feel, fixed-tick jump measurement, coyote time, jump buffer, variable jump height | meta.player.jump (default OFF!), meta.player.climb, platforms | measure_player_metrics, 3D Walkthrough 60Hz fixed-step controller | 60Hz Euler apex/reach simulation (distinguishing 3D meters vs 2D pixel tiles) | 2D sprite animation, wall-slide friction curves, apex hang boost | `integrated_tool_and_check` | check_v15_backend.cjs + check_v151_reachability_and_safety.cjs + check_v15_3d_gameplay.cjs + check_v151_3d_combined_physics.cjs (30/60/120fps parity + jump disabled default) |
| `puzzle` | Push-box Sokoban rules, discrete state resolvers, deadlock checks, undo/reset, difficulty ordering | objects[].movable, links[], pressure-plate modes (hold/latch/toggle), mechanics-gauntlet | 3D Walkthrough crate push/carry/stack + Reset Playtest + 2D Undo/Rollback | Bounded state-space reachability & crate-assisted climb/weight solver (honest manual flag when complex) | Match-3 cascade boards, Sudoku/Nonogram unique-deduction solvers | `integrated_tool_and_check` | check_v15_backend.cjs + check_v151_reachability_and_safety.cjs + check_v15_3d_gameplay.cjs + check_v151_3d_combined_physics.cjs (3-mode plates, crates, AND/OR, gauntlet) |
| `physics-tuning` | Fixed physics timestep, anti-tunnelling sweeps, mass/weight thresholds, stack stability | meta.player.jump.fixedTickHz, movable.weight/stackable, triggerConfig.minWeight | workbench-3d.js fixed-step accumulator, sub-stepped capsule & crate collision | Sub-step wall anti-tunnelling, crate-wall/door/player overlap rejection, headroom check | Full commercial rigid-body solver, continuous angular torque, joints/ragdolls | `integrated_tool_and_check` | check_v15_backend.cjs + check_v151_reachability_and_safety.cjs + check_v15_3d_gameplay.cjs + check_v151_3d_combined_physics.cjs (wall clipping, headroom, multi-fps) |
| `input-systems` | Conflict-free action mapping, input buffering, keyboard usability | meta.player.jump.jumpBufferSec, meta.player.climb.triggerMode | 3D Walkthrough WASD/Shift/F/G/E/Space conflict-free bindings + live HUD keycaps | UI E2E tests verify no key collision between 2D/3D free-cam and Walkthrough | Gamepad remapping, analog deadzones, haptics, steam input | `integrated_runtime` | check_triggers_walkthrough.cjs + check_v15_backend.cjs + check_v151_reachability_and_safety.cjs + check_v15_3d_gameplay.cjs + check_v151_3d_combined_physics.cjs |
| `game-ai` | Enemy patrol paths, wall-occluded stealth sight cones, alert convergence, multi-floor pathfinding | enemies[].facing/sightRange/sightAngle/initialHidden, events[] (move_npc/alert_npc/spawn_npc) | 3D Walkthrough stealth raycast cones + multi-floor A* NPC patrol/chase | validateTriggerRules checks enemy refs & destinations; stealth heuristic checks sight cones | Full steering/avoidance crowds, dynamic cover evaluation, GOAP | `integrated_runtime` | check_triggers_walkthrough.cjs |
| `ai-behavior-trees-utility-ai` | Structured boss phase logic, squad tactics, sensory state transitions | enemies[].tier/mechanic, events[] scripted combat triggers | Design reasoning & encounter authoring (no runtime BT interpreter in whitebox) | None (design reasoning only) | Runtime Behavior Tree / Blackboard / Utility AI evaluator | `design_reasoning_adapted` | query_knowledge_skills verbatim read + Skill Router test |
| `fps-shooter` | Sightlines, cover spacing, 3-lane arenas, choke points, flank loops | rooms[], objects[kind=cover], routes[], enemies[] | Wall-occluded pacing heatmap, 2D/3D sightline inspection | Arena cover density heuristic, loop count heuristic, doorway camp heuristic | Ballistics, recoil, hitscan/projectile netcode, weapon balance | `integrated_heuristic` | check_knowledge_and_diagnostics.cjs |
| `rpg` | Quest flow, dungeon loop pacing, progression gating, combat escalations | rooms[].beat/role, routes[], links[], events[], meta.designIntent | 12-dim Design Critic quest flow review, multi-floor dungeon layout | Lock/key state-space progression, pacing sawtooth heuristic | Stat formulas, inventory databases, equipment trees, skill systems | `integrated_heuristic` | check_knowledge_and_diagnostics.cjs |
| `roguelike` | Modular room pacing, risk-reward branch choices, encounter escalations | rooms[], optional routes[].payoff, enemies[] | Design reasoning & room-template whiteboxing | Floor-aware branch payoff audit, loop topology metrics | Seeded dungeon generators, meta-progression, run RNG tables | `design_reasoning_adapted` | query_knowledge_skills verbatim read |
| `survival-crafting` | Resource loops, safe-zone contrast, extraction risk gradients | objects[kind=loot|extract], routes[], enemies[] | Exit distance heatmap, pacing curve | Branch payoff audit, extraction reachability | Crafting recipes, hunger/stamina loops, base building persistence | `design_reasoning_adapted` | query_knowledge_skills verbatim read |
| `camera-systems` | First-person eye height, framing overlooks, sightline composition, 3D inspection views | meta.player.eyeHeight, rooms[].openEdges/wallHeight | 3D Perspective / Overview / First-Person Walkthrough cameras, Deep Review 3D screenshots | 3D free camera regression & walkthrough eye-height alignment | Cinemachine blends, spring-arm collision smoothing, lock-on tracking | `integrated_runtime` | check_free_camera.cjs + check_v15_backend.cjs + check_v151_reachability_and_safety.cjs + check_v15_3d_gameplay.cjs + check_v151_3d_combined_physics.cjs |
| `game-feel` | Telegraphing, immediate tactile/HUD feedback, climb duration, jump arcs | meta.player.climb.duration, events[show_message], plate press depression & tint | 3D Walkthrough live prompts, banners, plate animations, climb arc | Visual prompt & banner assertions in Playwright tests | Hitstop, camera shake, VFX particles, procedural SFX | `integrated_runtime` | check_triggers_walkthrough.cjs + check_v15_backend.cjs + check_v151_reachability_and_safety.cjs + check_v15_3d_gameplay.cjs + check_v151_3d_combined_physics.cjs |
| `dialogue-systems` | Environmental narrative triggers, story beats along traversal, show_message banners | events[actions: show_message], rooms[].beat, routes[].payoff[kind=lore] | Triggerable narrative banners in 3D Walkthrough | validateTriggerRules requires non-empty show_message text | Yarn/Ink branching dialogue graphs, voiceover localization, relationship flags | `partial_event_support` | check_v15_backend.cjs + check_v151_reachability_and_safety.cjs + check_v15_3d_gameplay.cjs + check_v151_3d_combined_physics.cjs |
| `procedural-gen` | Clarifying authored pacing beats vs procedural room variety | meta.designIntent, relative layout expansion | Offline seed layout builder (level-pipeline.js) | Post-generation geometry snap & validation | WFC, BSP/cellular automata runtime dungeon generators | `design_reasoning_adapted` | check_pipeline.cjs |
| `game-ui-ux` | Diegetic prompts, HUD clarity, onboarding cognitive load, light/dark themes | meta.kindLegend, meta.legendLabels | 4-mode onboarding nav, contextual prompt bars, Player Metrics & Reachability layers | CSP, locale & light/dark UI Playwright regressions | In-game HUD prefabs, accessibility remapping, gamepad navigation trees | `integrated_ui` | check_upgrades_ui.cjs |
| `unity-physics` | Unity Collider/Trigger/Rigidbody mapping for exported whitebox | buildUnityWhiteboxSpec (BoxCollider/MeshCollider/isTrigger/movable/playerMetrics) | export_whitebox(format='unity') | check_unity_glb.cjs verifies colliders, triggers & exportCapabilityBoundary | Unity C# MonoBehaviour runtime scripts to bind plates/crates/climbing/jumping | `structured_export_metadata` | check_unity_glb.cjs |
| `unity-navmesh` | Unity NavMesh Walkable/CarveObstacle tags for doors, platforms & stairs | buildUnityWhiteboxSpec navMesh field | export_whitebox(format='unity') | check_unity_glb.cjs | Unity AI Navigation package baking & OffMeshLink generation | `structured_export_metadata` | check_unity_glb.cjs |
| `unity-input-system` | Mapping whitebox controls to Unity Input Actions | exportCapabilityBoundary notes | Design & engine handoff guidance | None | Unity .inputactions assets & PlayerInput component | `engine_handoff_guidance` | query_knowledge_skills verbatim read |
| `unreal-blueprints` | Restoring links/events/movable crates in Unreal Engine | buildUeWhiteboxSpec (cm scale + links + events + playerMetrics) | export_whitebox(format='ue') | UE preflight check (stair bottom, bounds, non-rect shapes) | UE Blueprint Actor graphs & Sequencer | `structured_export_metadata` | check_cindy_plugin.cjs |
| `unreal-behavior-trees` | UE AI Behavior Tree / EQS handoff for level encounters | enemies[] metadata | Design handoff guidance | None | UE BT/Blackboard/EQS/StateTree assets | `engine_handoff_guidance` | query_knowledge_skills verbatim read |
| `godot-3d-essentials` | Godot 3D CSG/StaticBody3D/CharacterBody3D whiteboxing & baking | GLB static mesh export + AI_MAP_SPEC JSON | export_whitebox(format='glb'|'json') | check_unity_glb.cjs | Godot .tscn scene assembly & CSG baking | `engine_handoff_guidance` | check_unity_glb.cjs |
| `godot-physics` | Godot 3D CharacterBody3D/RigidBody3D & fixed physics tick handoff | meta.player.jump.fixedTickHz, measureJumpMetrics | measure_player_metrics | 60Hz fixed-tick parity test | Godot Jolt/PhysicsServer3D runtime bodies | `engine_handoff_guidance` | query_knowledge_skills verbatim read |

## 2. Scope Conflicts & 2D-vs-3D Adaptation Boundaries

- **2D Platformer vs 3D Whitebox (`platformer` vs `level-design`)**: Upstream `platformer/scripts/jump_tuner.py` works in 2D pixel tiles (`--height 3.5 --tile 16`). Level Workbench operates in 3D meters (`meta.player.jump`, default `0.8m` height, `9.81 m/s²`, **disabled by default**). Never copy 2D tile heights directly into 3D whitebox rooms.
- **Sawtooth Pacing vs Genre Overrides (`level-design/references/pacing-and-flow.md`)**: Upstream recommends rising sawtooth + teach-first + rest-before-climax as a default baseline. Level Workbench classifies these as **Design Heuristics** (Tier 2), NOT universal Hard Constraints, so Horror cold-opens, Symmetric PvP, Bullet-Hell arenas, and Narrative Exploration are never wrongly blocked.
- **Static GLB / JSON Export vs Engine Runtime (`unity-*`, `unreal-*`, `godot-*`)**: GLB exports static geometry ONLY. Unity/UE JSON exports geometry + structured interactive metadata (`playerMetrics`, `movable`, `climbable`, `links`, `events`). Live engine gameplay still requires engine-side importer scripts/Blueprints/GDScript.

## 3. Complete 79-Skill Verbatim Catalog Inventory

| # | Skill ID | Category | Refs | Scripts | Workbench Integration Tier | SHA-256 (16) |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `ai-behavior-trees-utility-ai` | `disciplines` | 4 | 0 | `design_reasoning_adapted` | `d16da2b8b09893d8` |
| 2 | `audio-design` | `disciplines` | 1 | 0 | `design_guidance_verbatim` | `91d838af21f090f5` |
| 3 | `camera-systems` | `disciplines` | 1 | 0 | `integrated_runtime` | `21c572deed67fcff` |
| 4 | `create-game-assets` | `disciplines` | 4 | 3 | `design_guidance_verbatim` | `64149a73a3fc1fad` |
| 5 | `dialogue-systems` | `disciplines` | 2 | 0 | `partial_event_support` | `f96604a99dade2c1` |
| 6 | `game-ai` | `disciplines` | 2 | 0 | `integrated_runtime` | `5b36c3d22fbe60b3` |
| 7 | `game-feel` | `disciplines` | 1 | 0 | `integrated_runtime` | `a34fd80a3c6b55df` |
| 8 | `game-ui-ux` | `disciplines` | 1 | 0 | `integrated_ui` | `206590066489cad0` |
| 9 | `input-systems` | `disciplines` | 1 | 0 | `integrated_runtime` | `3fccea4c4d810615` |
| 10 | `level-design` | `disciplines` | 1 | 0 | `integrated_tool_and_check` | `aa5d7a8f97987e12` |
| 11 | `performance-optimization` | `disciplines` | 1 | 0 | `design_guidance_verbatim` | `09d4aecbc31544e8` |
| 12 | `physics-tuning` | `disciplines` | 1 | 0 | `integrated_tool_and_check` | `0a1731f575267054` |
| 13 | `procedural-gen` | `disciplines` | 2 | 0 | `design_reasoning_adapted` | `9b6d6c8e64313b1d` |
| 14 | `save-systems` | `disciplines` | 1 | 0 | `design_guidance_verbatim` | `84620777d23dd018` |
| 15 | `shader-programming` | `disciplines` | 1 | 0 | `design_guidance_verbatim` | `6030cc5f4abbded4` |
| 16 | `ebitengine-game` | `ebitengine` | 15 | 3 | `engine_reference_only` | `1714b14fc05484b2` |
| 17 | `card-game` | `genres` | 1 | 0 | `design_guidance_verbatim` | `d1e7eeddf0467aeb` |
| 18 | `fps-shooter` | `genres` | 1 | 0 | `integrated_heuristic` | `d8650c874bb25651` |
| 19 | `platformer` | `genres` | 1 | 1 | `integrated_tool_and_check` | `3ab3e898b1785eb9` |
| 20 | `puzzle` | `genres` | 1 | 0 | `integrated_tool_and_check` | `c361d9b010c4ad74` |
| 21 | `roguelike` | `genres` | 1 | 0 | `design_reasoning_adapted` | `3eb0d258f59cb4e3` |
| 22 | `rpg` | `genres` | 1 | 0 | `integrated_heuristic` | `d62e3327dba436b6` |
| 23 | `survival-crafting` | `genres` | 1 | 0 | `design_reasoning_adapted` | `371227f620b439b0` |
| 24 | `tower-defense` | `genres` | 1 | 1 | `design_guidance_verbatim` | `ade7127027da2981` |
| 25 | `visual-novel` | `genres` | 1 | 0 | `design_guidance_verbatim` | `f8267b3698778203` |
| 26 | `godot-2d-movement` | `godot` | 1 | 0 | `engine_reference_only` | `9c3ef74766690863` |
| 27 | `godot-3d-essentials` | `godot` | 1 | 0 | `engine_handoff_guidance` | `34ab112dc5b00b39` |
| 28 | `godot-animation` | `godot` | 1 | 0 | `engine_reference_only` | `ed3e5c471c268639` |
| 29 | `godot-audio` | `godot` | 1 | 0 | `engine_reference_only` | `28bd5fc92c87ae26` |
| 30 | `godot-csharp` | `godot` | 1 | 0 | `engine_reference_only` | `96d2099fa22bc328` |
| 31 | `godot-export` | `godot` | 1 | 0 | `engine_reference_only` | `c717d70d041288f1` |
| 32 | `godot-gdscript` | `godot` | 1 | 0 | `engine_reference_only` | `8a6ff7ee8bbb9b39` |
| 33 | `godot-gdscript-headless-testing` | `godot` | 0 | 0 | `engine_reference_only` | `60e3b0715f359cca` |
| 34 | `godot-multiplayer` | `godot` | 1 | 0 | `engine_reference_only` | `4ae9c91d56b752f6` |
| 35 | `godot-nodes-scenes` | `godot` | 1 | 1 | `engine_reference_only` | `427233a865e26be8` |
| 36 | `godot-physics` | `godot` | 1 | 0 | `engine_handoff_guidance` | `af68a114f0713f7b` |
| 37 | `godot-resources` | `godot` | 1 | 0 | `engine_reference_only` | `8d5221a909216e01` |
| 38 | `godot-shaders` | `godot` | 1 | 0 | `engine_reference_only` | `59fe1cef5831c425` |
| 39 | `godot-signals-groups` | `godot` | 1 | 0 | `engine_reference_only` | `d6e8e087f3534c93` |
| 40 | `godot-tilemap` | `godot` | 1 | 0 | `engine_reference_only` | `dfe249e2daed8f75` |
| 41 | `godot-ui-control` | `godot` | 1 | 0 | `engine_reference_only` | `aaca3aa929d5889d` |
| 42 | `bevy-ecs` | `other-engines` | 1 | 0 | `engine_reference_only` | `611736c318c68cc4` |
| 43 | `defold-core` | `other-engines` | 2 | 1 | `engine_reference_only` | `49824c113635554a` |
| 44 | `love2d-core` | `other-engines` | 1 | 0 | `engine_reference_only` | `5a6a855c02e682d3` |
| 45 | `pygame-core` | `other-engines` | 1 | 0 | `engine_reference_only` | `20c2119e15c32d86` |
| 46 | `roblox-characters` | `other-engines` | 1 | 0 | `engine_reference_only` | `0d36f7720af74577` |
| 47 | `roblox-datastores` | `other-engines` | 1 | 0 | `engine_reference_only` | `07a1647d6d69acc6` |
| 48 | `roblox-luau` | `other-engines` | 1 | 0 | `engine_reference_only` | `870f8e32bfabb358` |
| 49 | `roblox-networking` | `other-engines` | 1 | 0 | `engine_reference_only` | `17da856242097764` |
| 50 | `roblox-physics` | `other-engines` | 1 | 0 | `engine_reference_only` | `9f440f059f568a5b` |
| 51 | `roblox-simulator-economy` | `other-engines` | 2 | 3 | `engine_reference_only` | `0539324fe816f8f0` |
| 52 | `roblox-studio-workflow` | `other-engines` | 2 | 0 | `engine_reference_only` | `96c6976e66ad1e13` |
| 53 | `roblox-ui` | `other-engines` | 2 | 0 | `engine_reference_only` | `f1876f484c5b0d2c` |
| 54 | `unity-animation` | `unity` | 1 | 0 | `engine_reference_only` | `3ccf24b7d3ae81f4` |
| 55 | `unity-build-pipeline` | `unity` | 1 | 0 | `engine_reference_only` | `4f1ca081cea6529d` |
| 56 | `unity-build-size` | `unity` | 5 | 2 | `engine_reference_only` | `d607ef8114ca8663` |
| 57 | `unity-csharp-scripting` | `unity` | 2 | 1 | `engine_reference_only` | `7051dd1e3d2f500e` |
| 58 | `unity-input-system` | `unity` | 1 | 0 | `engine_handoff_guidance` | `1a6c7344b41d1deb` |
| 59 | `unity-navmesh` | `unity` | 0 | 0 | `structured_export_metadata` | `a34561f4b2f3c349` |
| 60 | `unity-physics` | `unity` | 2 | 0 | `structured_export_metadata` | `c87fcc9a7e726515` |
| 61 | `unity-scriptableobjects` | `unity` | 1 | 0 | `engine_reference_only` | `f7804e8de5533466` |
| 62 | `unity-tilemap-2d` | `unity` | 0 | 0 | `engine_reference_only` | `3cbaf9f6c08ce024` |
| 63 | `unreal-behavior-trees` | `unreal` | 1 | 0 | `engine_handoff_guidance` | `b3385ac5ab1ad8f4` |
| 64 | `unreal-blueprints` | `unreal` | 1 | 0 | `structured_export_metadata` | `ad0acb70e4b30e5c` |
| 65 | `unreal-cpp-gameplay` | `unreal` | 1 | 0 | `engine_reference_only` | `5d43cc4c5791c9b6` |
| 66 | `unreal-enhanced-input` | `unreal` | 1 | 0 | `engine_reference_only` | `e61c28c998700c2e` |
| 67 | `unreal-niagara` | `unreal` | 0 | 0 | `engine_reference_only` | `b1a8f779f6bf3031` |
| 68 | `unreal-packaging` | `unreal` | 0 | 0 | `engine_reference_only` | `301eb2da6530dc29` |
| 69 | `phaser-arcade-physics` | `web-engines` | 1 | 0 | `engine_reference_only` | `f819282a817d17ee` |
| 70 | `phaser-core` | `web-engines` | 1 | 0 | `engine_reference_only` | `96078eb6153ebe2a` |
| 71 | `pixijs-rendering` | `web-engines` | 1 | 0 | `engine_reference_only` | `6d3172b4dcfdff37` |
| 72 | `threejs-gltf-loading` | `web-engines` | 1 | 0 | `engine_reference_only` | `53cde522165a263c` |
| 73 | `threejs-materials-lighting` | `web-engines` | 1 | 0 | `engine_reference_only` | `1384f42a7b05571e` |
| 74 | `threejs-scene-setup` | `web-engines` | 1 | 0 | `engine_reference_only` | `9ad1167784df0a99` |
| 75 | `game-docs` | `workflows` | 5 | 1 | `design_guidance_verbatim` | `210b192c944357ca` |
| 76 | `game-jam` | `workflows` | 0 | 0 | `design_guidance_verbatim` | `8d773d1332678bff` |
| 77 | `itch-publish` | `workflows` | 1 | 0 | `design_guidance_verbatim` | `b99896e6da57e110` |
| 78 | `prototype-fast` | `workflows` | 0 | 0 | `design_guidance_verbatim` | `7ec735cb0d87631e` |
| 79 | `steam-publish` | `workflows` | 1 | 1 | `design_guidance_verbatim` | `f66aa9261d5e152b` |

## 3. Level Workbench v2.0.0 Next-Gen Local Modules & Three.js r128 Compatibility Boundary

In v2.0.0, five original local knowledge modules were added under `manual/level-design/` (distinct from the 79 verbatim upstream skills above, which remain untouched):

| Local Module | Domain | Primary Runtime / Spec Integration | Cross-Routed Upstream Skills |
| --- | --- | --- | --- |
| `genres/isometric-arpg.md` | Diablo-style oblique/isometric ARPG level & encounter design | `meta.camera`, `meta.combat`, `enemies[]`, `events[]`, `workbench-3d.js` isometric follow/cutaway/click-to-move | `camera-systems`, `game-feel`, `game-ai`, `level-design` |
| `craft/natural-terrain.md` | Freeform 3D terrain, continuous elevation, multi-layer bridges/caves | `terrain.surfaces[]`, `terrain.splines[]`, `WorkbenchTerrain` in `core.js` | `procedural-gen`, `level-design` |
| `craft/procedural-3d-art.md` | Declarative procedural 3D props, instanced scatter, lights & pure-whitebox toggle | `art[]`, `WorkbenchProceduralArt` in `procedural-art-vfx.js`, `ART_BUDGET_LIMITS` | `create-game-assets`, `threejs-scene-setup`, `threejs-materials-lighting`, `performance-optimization` |
| `craft/realtime-vfx.md` | Declarative particles, magic circles, telegraphs, trails, fog & auras | `vfx[]`, `createVfxRuntime` in `procedural-art-vfx.js`, `set_vfx` event action | `shader-programming`, `game-feel`, `threejs-materials-lighting`, `performance-optimization` |
| `craft/interactive-cinematics.md` | Multi-track real-time cutscenes, story flow nodes & planner review | `cutscenes[]`, `storyNodes[]`, `WorkbenchNextGen` sequencer & idempotent skip | `camera-systems`, `game-feel`, `narrative-design` |

### Three.js r128 vs Upstream r187 Reference Boundary
- **Runtime Vendor**: Level Workbench bundles `vendor/three.min.js` (**Three.js r128**, UMD global `THREE`).
- **Why r128 Is Retained**: r128 natively supports every v2.0.0 feature (`BufferGeometry`, `InstancedMesh`, `ExtrudeGeometry`, `TubeGeometry`, `LatheGeometry`, `CatmullRomCurve3`, `OrthographicCamera`, `CanvasTexture`, `PointsMaterial`, `ShaderMaterial`, `PointLight`) while allowing zero-bundler, single-file offline standalone HTML export (`export_whitebox({ format: 'html' })`).
- **Compatibility Rule**: Upstream `threejs-*` skills reference newer ESM-only r187 APIs (such as `outputColorSpace = SRGBColorSpace`, `WebGPURenderer`, `CapsuleGeometry`, `three/addons/...`). Never paste r187-only imports or classes into runtime code; translate to r128 equivalents (`BufferGeometry`, `CylinderGeometry` + `SphereGeometry`, `outputEncoding`, UMD `THREE.*`).
