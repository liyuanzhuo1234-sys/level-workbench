# Genre Playbook: Puzzle & Mechanical Spaces

Load when designing switch/gate puzzles, pressure-plate contraptions, signal relays, spatial riddles, or Portal/Zelda-style test chambers.

## 1. Core Fantasy & Player Verbs
- Observation, hypothesis formation, clean cause-and-effect experimentation, reversible trial-and-error, and the unmistakable **"Aha!"** moment when a hidden spatial relationship clicks.

## 2. Spatial Metrics & Topology Signature
- **Trigger-to-Target Sightline (Golden Rule of Puzzle Readability)**: whenever the player interacts with a switch, steps on a pressure plate, or moves a relay box, they should **see** the resulting gate/door/platform react from that exact spot (via `openEdges`, window gaps, or aligned doorways) OR trace a clear `floor-inlay` cable connecting source to target!
- **4-Step Teaching Progression (Kishōtenketsu)**:
  1. **Chamber 1 (Introduce)**: isolated single mechanic (1 switch → 1 door, zero distractors).
  2. **Chamber 2 (Develop)**: combine 2 instances (`require: "all"` dual switches or pressure plate + gate).
  3. **Chamber 3 (Twist)**: verticality (`2F` overlook), line-of-sight blocking (`meta.proximity` + movable stateful crate), or timing (`delaySec` / `releaseReset`).
  4. **Chamber 4 (Synthesis)**: test full mastery in one cohesive space.
- **Reversible Failure**: mistakes should reset cleanly (`releaseReset: true`, `toggle: true`, or `↺ 重置试玩`) — never trap the player in an unsolvable state!

## 3. Pacing & Legitimate Heuristic Overrides
- `pacingProfile: "teaching_escalation"`, `combatFocus: "none_or_light"`, `combatCoverStyle: "none"`, `branchPayoffTypes: ["interaction", "shortcut", "lore"]`.
- **Zero Enemies Is Valid**: combat pacing metrics will be flat `0`—measure pacing by **cognitive escalation & insight beats**, NOT enemy density!
- **No Cover Needed**: keep puzzle chambers visually clean so players read mechanisms without visual clutter.

## 4. Mapping to `AI_MAP_SPEC v1` & Playable 3D Events (Live in 3D Walkthrough!)
- **Floor Cables**: draw `kind: "floor-inlay"` strips connecting `sw_1` to `d_gate` so cause-and-effect reads visually in 3D without text!
- **Dual-State Gates & Movable Crates**: use `objects[].states` (`closed`/`open` or `slot_n`/`slot_s` like `sample-mechanisms.json`) controlled by `links[]` (`require: "all" | "any"`).
- **Pressure Plates with Release Reset**: `kind: "pressure-plate"` + `triggerType: "pressure_plate"`, `triggerConfig: { releaseReset: true }` (opens gate while standing on plate, closes when stepping off).
- **Timed Gate Rush**: `triggerType: "interact"` with `delaySec` or `toggle: true` + `show_message`.
- **State-Space Solvability (Hard Constraint)**: always verify `metrics.progression.noDeadlock === true` so no key/switch sits behind its own locked door!

## 5. Puzzle Critic Checks
- From each switch or plate in 3D Walkthrough, can you visually spot what changed (via sightline or `floor-inlay` wire)?
- Does each chamber introduce ONE clear new insight instead of repeating the same lock-and-key chore?
- Is there any unintentional way to soft-lock or skip the core puzzle insight?
