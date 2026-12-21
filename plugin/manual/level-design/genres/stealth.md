# Genre Playbook: Stealth & Infiltration

Load when designing ghost/predator infiltration missions, guard-patrol courtyards, heist spaces, or alarm-escalation layouts.

## 1. Core Fantasy & Player Verbs
- Observe → Plan → Execute → Adapt under pressure. Players want to feel clever by reading sightlines, timing patrols, using cover pockets, creating distractions, and escaping cleanly if spotted.

## 2. Spatial Metrics & Topology Signature
- **Observation Perch Opening**: start with a safe vantage spot (`openingStyle: "observation_perch"`, e.g., `2F` balcony with `openEdges` or doorway shadow cover) where the player can study 1–2 guard cones BEFORE stepping into danger.
- **Cover Pockets & Shadow Rhythms**: alternate exposed sightline lanes (`3–5m` crossings) with solid hiding cover (`solid: true`, `height >= 1.5m`) spaced `4–7m` apart so players move in crisp 1–2s bursts between patrol gaps.
- **Multi-Path ("Swiss Cheese") Connectivity**: every guarded room needs `>= 2` paths (e.g., ground cover route + flanking side corridor / vent / `2F` overhead catwalk) so ghost (0-kill) AND predator (takedown) playstyles both thrive.
- **Alarm Recovery Loop**: if spotted, the player needs a loop to break line-of-sight and reset—never trap them in a dead-end stealth funnel with no escape.

## 3. Pacing & Legitimate Heuristic Overrides
- `pacingProfile: "tension_pockets"`, `combatFocus: "optional_avoidable"`, `combatCoverStyle: "tactical_dense"`, `branchPayoffTypes: ["flank", "intel", "shortcut", "interaction"]`.
- **Zero-Kill Completion**: combat pressure curves may look unusual because enemies are hazards to *avoid* rather than fight head-on.
- **Flank/Distraction Side Paths**: a side room whose payoff is a fuse box (`interact -> move_npc` pulling a guard away) or an elevated vantage point is top-tier stealth design even without loot.

## 4. Mapping to `AI_MAP_SPEC v1` & Playable 3D Events (Live in 3D Walkthrough!)
- **Wall-Occluded Vision Cones**: author `events[]` with `triggerType: "stealth_sight"`, `enemy.facing` (deg), `sightRange` (`7–10m`), `sightAngle` (`55–75°`), `holdSec` (`1.0–1.5s`) -> `actions: [{ type: "alert_npc", targetId/roomId }, { type: "show_message", text: "..." }]`. Solid walls & `solid: true` covers physically block the cone in 3D Walkthrough!
- **Distraction / Lure Switch**: `kind: "interaction"` (`F` key) -> `events[]` `{ type: "move_npc", targetId: "e_guard", toRoomId: "r_lure" }` to draw a guard off a chokepoint!
- **Security Alarm Lockdown**: `stealth_sight` -> `links[]` setting escape `door` to `closed` + `show_message`, forcing player to hit an override switch (`interact`) or take the vent bypass!
- **Silent Takedown**: walking behind a guard and pressing **`F`** simulates a stealth takedown (`kill` trigger) to test predator routes.

## 5. Stealth Critic Checks
- Can a ghost player complete the entire level with 0 kills using cover pockets, timing, and flanks?
- Are all `stealth_sight` cones readable in 2D and 3D, with real solid cover (`height >= 1.5m`) allowing fair bypasses?
- Does triggering an alarm create an exciting adaptation/escape loop rather than an instant brick wall?
