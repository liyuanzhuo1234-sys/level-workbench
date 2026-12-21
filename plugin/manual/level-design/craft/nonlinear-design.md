# Craft Module: Nonlinear & Systemic Level Design

Load when designing loops, hubs, Swiss-cheese multi-entrance compounds, immersive-sim sandboxes, or systemic trigger webs.

## 1. Core Spatial Topologies (Choose by Gameplay Goal)
- **Linear / String-of-Pearls**: tight pacing control, dramatic framing, strong narrative timing (Narrative, Horror corridors, focused Tutorials).
- **Loop / Figure-8**: connects deep spaces back to earlier rooms; eliminates tedious backtracking and creates chase/flank dynamism (ARPG, Horror chases, FPS/TPS).
- **Hub-and-Spoke (with Cross-Links)**: central landmark anchor branching to 2–4 distinct wings that interlock via shortcuts (Metroidvania, Souls-like hubs, Puzzle temples).
- **Swiss-Cheese / Web (Multi-Entry Compound)**: every key room has `2–4` distinct access vectors (ground gate, flank alley, `2F` catwalk/stair, `B1` tunnel) supporting stealth, assault, and vertical approaches simultaneously (Stealth, Extraction, Immersive Sim).

## 2. Designing Meaningful Loops (Not Redundant Parallel Hallways)
Two paths between Room A and Room B are only interesting if they offer **different risk/verb profiles**:
- Path 1 (Main Hall): short, fast, well-lit, directly guarded (`combat` or exposed sightline).
- Path 2 (Service Wing / `2F` Balcony / `B1` Drain): slightly longer or gated by a switch/plate, darker or tighter, rewards observation with a flank angle, stealth bypass, or loot!
- Never build two functionally identical empty corridors side-by-side.

## 3. Systemic Trigger & Event Intersections (`links[]` + `events[]`)
Make the space react dynamically to player choices in 3D Walkthrough:
- **Multi-Solution Gating (`require: "any"`)**: let a locked vault open EITHER by sneaking to the security console (`interact` `F` key) OR by defeating the captain (`kill` `F` key)!
- **Multi-Lock Synthesis (`require: "all"`)**: require activating two wings' switches (`from: ["sw_west", "sw_east"]`) to unseal the central sanctum.
- **Guard Manipulation (`move_npc` / `alert_npc`)**: allow an interactive distraction switch to pull a patrol away from a choke point (`move_npc`), creating emergent stealth openings.
- **Dynamic Escape Loop**: crossing a vault trigger (`enter_zone` or `interact`) opens a new return shortcut while alerting guards (`alert_npc`) or spawning blockers.

## 4. Hard Constraint: Freedom Without Soft-Locks
Nonlinear freedom increases the risk of accidental sequence breaks or lock deadlocks:
- Always verify `metrics.progression.noDeadlock === true` (`designDiagnostics.hardConstraints.ok === true`) after every patch!
- Test both primary AND alternate entry sequences mentally (and in 3D Walkthrough with `↺ 重置试玩`) to confirm no one-way drop or locked door can trap the player.
