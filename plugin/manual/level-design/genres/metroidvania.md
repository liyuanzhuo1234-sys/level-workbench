# Genre Playbook: Metroidvania & Interconnected Worlds

Load when designing ability-gated exploration wings, interconnected multi-floor hubs, teaser vistas, and rewarding backtracking loops.

## 1. Core Fantasy & Player Verbs
- Mental map building, spotting unreachable teasing ledges/doors, earning a key/switch/ability in another wing, returning with new mastery, and cracking open shortcuts that collapse travel time into a cohesive spatial puzzle box.

## 2. Spatial Metrics & Topology Signature
- **Central Hub + Interlocking Spokes (`loopCount >= 2`)**: every wing should eventually loop back to the hub or an adjacent wing via an unlockable one-way shortcut (`initial: "closed"` door opened from the far side).
- **Teaser First, Payoff Later**: show a locked vault, high `2F` gallery (`openEdges`), or sealed gate **early** along the hub so the player forms a mental bookmark—then place the unlock mechanism in a distinct wing with clear visual/color identity.
- **Distinct Biome/Wing Coding**: give each wing a unique room color palette, silhouette proportion, and landmark prop so players orient effortlessly during backtracking without opening a map.
- **Vertical Weaving**: connect `B1 ↔ 1F ↔ 2F` with at least 2 distinct vertical routes (e.g., main staircase + unlockable elevator/shortcut stair) so vertical backtracking feels brisk, not tedious.

## 3. Pacing & Legitimate Heuristic Overrides
- `pacingProfile: "loop_and_gate"`, `openingStyle: "teaser_loop"`, `branchPayoffTypes: ["shortcut", "ability_gate", "loot", "lore"]`.
- **Non-Monotonic Pacing**: players revisit earlier rooms with stronger capabilities or newly opened paths; do NOT assume a single linear warmup → climax line!
- **Shortcut / Ability-Gate Detours**: a branch ending in a return shortcut lever or a teased locked gate (with clear visual telegraph) is core Metroidvania design, not an "unrewarded branch".

## 4. Mapping to `AI_MAP_SPEC v1` & Playable 3D Events
- **Ability / Key Gate**: `door.initial: "closed"` or stateful barrier `gate` unlocked by an `interaction` relic/terminal (`F` key) located in another wing (`links[]` — verify `metrics.progression.noDeadlock === true`!).
- **One-Way Shortcut**: closed door directly linking deep Wing B back to Hub `r_hub`, unlocked via `sw_shortcut` on the Wing B side (`links[]`).
- **Backtracking Twist**: trigger `events[]` (`interact` on relic -> `spawn_npc` or `move_npc`) so the walk back through a previously cleared corridor introduces a fresh ambush or changed state!
- **Fast-Travel / Elevator**: `interaction` (`F` key) -> `events[]` `teleport_player` between `B1` and `2F` hub anchor!

## 5. Metroidvania Critic Checks
- Does the hub tease at least one future destination visually (`openEdges`, closed gate, or landmark) within the first 15 seconds?
- Does backtracking feel transformed (via unlocked shortcuts or newly triggered world states) rather than running down an empty hallway twice?
- Can every wing be recognized instantaneously by silhouette, elevation, and color coding?
