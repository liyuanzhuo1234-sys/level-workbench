# Priority Upstream Skills — Level Workbench v1.5.0 Adaptation Guide

This document explains how Level Workbench adapts the highest-priority skills from **Awesome Gamedev Agent Skills** (`https://github.com/gamedev-skills/awesome-gamedev-agent-skills`, Apache-2.0, commit `523eb36dee00ab9c4c1d7a5eff1406e49ea5bc10`).

**Provenance Rule**: This file contains Level Workbench **adaptations**. The **100% verbatim original `SKILL.md`, `references/*.md`, `scripts/*`, and `router/*`** for ALL 79 skills are preserved untouched in `external-skills/` and readable on demand via `query_knowledge_skills({ mode: "read", skillIds: [...] })`.

## 1. Level Design (`level-design` + `references/pacing-and-flow.md`)

- **Absorbed Directly**:
  - Measure real controller metrics before sizing gaps/ledges -> `measure_player_metrics` + `G.measureJumpMetrics` (60Hz fixed-step).
  - Author beats & tension curves -> `rooms[].beat`, wall-occluded pacing heatmap, sawtooth heuristics (downgraded to Tier-2 Design Heuristics so non-traditional genres can override cleanly).
  - State-space reachability & one-way drop trap detection -> `analyzeDynamicReachability` (tracks unlocked states, crate weights, one-way return paths).
  - Four-step Kishōtenketsu teaching loop (Introduce -> Develop -> Twist -> Test) -> exemplified in built-in `mechanics-gauntlet`.
  - Playtest-by-proxy protocol -> `designDiagnostics.playtestPrompts` & `run_design_critic`.

## 2. Platformer (`platformer` + `references/feel-tuning.md` + `scripts/jump_tuner.py`)

- **2D-to-3D Translation Boundary**: Upstream `jump_tuner.py` targets 2D tile-based platformers (`height: 3.5 tiles`, `tile: 16px`, `apex_time: 0.35s`). In 3D human-scale meters (`1.8m` character), a `3.5×` body-height jump would be `6.3m` (superhero scale!). Level Workbench defaults to grounded 3D whitebox parameters (`targetHeight: 0.8m`, `gravity: 9.81 m/s²`, **disabled by default**) while faithfully adopting fixed-tick Euler simulation, fall gravity multiplier, coyote time, jump buffering, variable jump height, and measured vs formula apex comparison.

## 3. Puzzle (`puzzle` + `references/board-and-resolution.md`)

- **Absorbed**: Clean separation of data model vs view, undo/reset from day one (`Ctrl+Z`, revision rollback, `Reset Playtest`), Sokoban dead-corner awareness (in 3D crate puzzles, avoid corner traps unless crates are carryable or resettable), bounded state-space reachability solver with honest `manual_verification_required` fallback when complexity grows.

## 4. Physics Tuning (`physics-tuning`) & Input Systems (`input-systems`)

- **Absorbed**: Fixed timestep accumulator (`60Hz`) decoupled from variable render framerate, sub-stepped segment anti-tunnelling sweeps, explicit weight/mass thresholds on pressure plates (`minWeight`), stackable crate vertical support checks, conflict-free action bindings (`WASD` / `Shift` / `F` / `G` / `E` / `Space`), and jump input buffering.
- **Engine-Only Gap**: Commercial rigid-body impulses, angular rotation/toppling, joints, and gamepad deadzone curves remain engine-side concerns.

## 5. Game AI (`game-ai`) & Behavior Trees / Utility AI (`ai-behavior-trees-utility-ai`)

- **Absorbed**: Wall- and cover-occluded stealth sight cones (`stealth_sight`), multi-floor A* NPC movement/patrol (`move_npc`), room/individual alert convergence (`alert_npc`), and ambush spawns (`spawn_npc`).
- **Design-Reasoning Only**: Multi-phase Behavior Tree / Blackboard / Utility AI trees can be planned in `designNotes` and `enemies[].mechanic`, then implemented in Unity/UE/Godot.

## 6. Genres (`fps-tps` / `fps-shooter`, `rpg`, `roguelike`, `survival-crafting`)

- Mapped cleanly to Level Workbench genre playbooks (`genres/fps-tps.md`, `genres/arpg.md`, `genres/extraction.md`) + craft modules (`craft/combat-encounters.md`, `craft/risk-reward.md`, `craft/quest-and-pacing.md`), calibrated via `meta.designIntent` so no single genre's heuristic bullies another genre!

## 7. Camera Systems, Game Feel, Dialogue, Procedural Gen & Game UI/UX

- **Camera Systems**: Eye-height calibration (`meta.player.eyeHeight`), overlook framing (`openEdges`), 3D Perspective/Overview/Walkthrough views, and Deep Review screenshot capture.
- **Game Feel**: Smooth animated climb arc (`climb.duration`), live plate depression & color feedback, context keycap prompts (`#gl3dPrompt`), and event banners (`#gl3dBanner`).
- **Dialogue Systems**: Event-triggered narrative banners (`show_message`) and floor-verified `lore` branch payoffs (full branching dialogue graphs remain engine-side).
- **Procedural Gen**: Offline seed generator (`level-pipeline.js`) explicitly separated from authored pacing beats.
- **Game UI/UX**: 4-mode onboarding nav, collapsible Player Metrics & Reachability layers, strict CSP, bilingual `en`/`zh-CN`, Light/Dark themes.

## 8. Engine Handoff Skills (`unity-*`, `unreal-*`, `godot-*`)

- **Unity (`unity-physics`, `unity-navmesh`, `unity-input-system`)**: `export_whitebox(format="unity")` emits left-handed Y-up meters, BoxCollider/MeshCollider/isTrigger hints, NavMesh Walkable/CarveObstacle hints, `playerMetrics`, `measuredJump`, `movable`, `climbable`, `links`, and `events`. Runtime gameplay scripts must be bound in Unity C#.
- **Unreal (`unreal-blueprints`, `unreal-behavior-trees`, `unreal-enhanced-input`)**: `export_whitebox(format="ue")` emits centimeter geometry + structured `links`, `events`, and `playerMetrics`. Blueprints/C++ must restore live logic in UE.
- **Godot (`godot-3d-essentials`, `godot-physics`, `godot-gdscript-headless-testing`)**: Export `.glb` for static geometry + `.json` for structured gameplay metadata; use Godot headless scripts for in-engine regression parity.
