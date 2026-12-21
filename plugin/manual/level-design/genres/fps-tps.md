# Genre Playbook: FPS / TPS (Tactical Shooter & PvP Arenas)

Load when designing ranged combat arenas, cover shooters, 3-lane/cloverleaf PvP maps, or vertical gunfight spaces.

## 1. Core Fantasy & Player Verbs
- Sightline management, peek/re-peek micro-positioning, cover-to-cover bounding, crossfire setups, high-ground control, and flank rotation timing.

## 2. Spatial Metrics & Topology Signature
- **Cover sizing**:
  - Waist/crouch cover: `height: 1.1–1.3m`, `width: 2.0–3.0m`, `solid: true`.
  - Full standing cover / pillars: `height: 2.2–3.0m`, `solid: true`.
  - **Cover-to-cover bounding gap**: `4–7m` (~1–1.5s sprint) so players can advance safely between suppressive bursts.
- **Sightline discipline**: break ultra-long spawn-to-spawn sightlines (`> 25–30m`) with staggered cover, bends, or central structures; reserve 1–2 deliberate sniper lanes with risky flanks.
- **Signature topologies**:
  - **3-Lane / Cloverleaf (PvP)**: Mid contested power lane + 2 flank lanes + cross-connectors every `12–18m` so rotations take `3–5s`.
  - **Cover-Triangle Rooms (PvE)**: Entrance cover → mid flanking cover (left/right) → elevated backline enemy perch (`2F` with `openEdges`).
- **High-ground trade-off**: 2F overlooks MUST have a vulnerability (exposed stair flank, destructible/open back, or narrow cover) so high ground is contested, not invincible.

## 3. Pacing & Legitimate Heuristic Overrides
- **PvP / Symmetric Arena**: `pacingProfile: "symmetric_pvp"`, `openingStyle: "hot_drop"` — do NOT expect a late-half climax or quiet pre-climax rest corridor; balance rotation times and sightline fairness across both sides instead!
- **Hot-Drop Breach (PvE)**: `openingStyle: "cold_open"` — kicking a door straight into an active crossfire is valid if immediate entry cover exists within `<= 2.5m`.
- **Flank-Only Side Lane**: `branchPayoffTypes: ["flank", "vantage"]` — tactical high ground or crossfire angle IS the reward (no loot box required).

## 4. Mapping to `AI_MAP_SPEC v1` & Playable 3D Events
- **Wall-Occluded Pacing**: keep `wallOcclusion: true` to inspect real line-of-sight crossfire zones vs. safe reload pockets.
- **PvP Control Point / Domination**: `kind: "extract"` or `"trigger-zone"` in Mid with `triggerType: "capture_point"` (`holdSec: 3.0`) -> `show_message` + unlock shortcut `gate` or `teleport_player` back to spawn!
- **Breachable / Toggleable Blast Doors**: `interaction` button (`triggerType: "interact"`, `toggle: true`) closing a sniper lane or opening a flank shutter.
- **Reinforcement Push**: `enter_zone` or `kill` -> `move_npc` flanking from a side connector room.

## 5. FPS/TPS Critic Checks
- Does every combat space offer at least 2 viable engagement angles (avoiding pure doorway stalemate)?
- In 3D Walkthrough (`1.65m` eye height), can you read enemy silhouettes over waist-high cover without unwanted pixel-peeks?
- In PvP layouts, are spawn-to-objective travel times balanced and free of instant spawn-camp sightlines?
