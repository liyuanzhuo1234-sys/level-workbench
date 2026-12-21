# Genre Playbook: Horror & Survival Horror

Load when designing dread-driven corridors, survival-horror mansions/hospitals, chase sequences, or tense resource-scarce spaces.

## 1. Core Fantasy & Player Verbs
- Vulnerability, dread of the unknown, cautious peeking around blind corners, rationing scarce resources, retreating to a cherished safe room, and surviving sudden escalation/chases.

## 2. Spatial Metrics & Topology Signature
- **Deliberate Compression & Claustrophobia**: a 1.8–2.4 m corridor and a 2.6–3.0 m actual roof/slab underside are optional ways to create intimacy and dread. Lowering only `wallHeight` lowers the perimeter, not the ceiling. Preserve the hard requirement of playable clearance; size doors to the actual capsule, with margin (e.g. 2.2× radius or wider).
- **Blind Corners & Acoustic Sightlines**: L-shaped and T-shaped corridors, partial obstructions, and recessed alcoves hide threats until late commitment—contrast with occasional wide dark atriums where the player feels painfully exposed.
- **Sanctuary Hub + Interconnected Loop**: a recognizable **Safe Room** (calm color, single defendable door, resupply/save prop) linked via unlockable shortcuts to terrifying wings so dread has a meaningful baseline to contrast against.
- **Chase Topology**: if a stalker/chase beat exists, the corridor MUST loop back with at least 1 alternate escape door or throwable/closable barrier so the player isn't cornered in a dead end.

## 3. Pacing & Legitimate Heuristic Overrides (CRITICAL!)
Horror **deliberately breaks** many standard action-level heuristics:
- **Cold Open / Immediate Ambush**: `openingStyle: "cold_open"`, `pacingProfile: "dread_and_spike"` or `"front_loaded"` — starting with an immediate scare or chase before reaching the first safe room is a classic horror device.
- **Flat Dread / Long Quiet Stretches**: long enemy-free stretches (`15–25m`) filled with environmental storytelling and audio/visual tension build far more fear than constant combat!
- **Minimal Cover**: `combatCoverStyle: "minimal"` — forcing vulnerability rather than comfy shooter waist-cover heightens survival dread.
- **Doorway Ambush**: an intentional scare enemy near a threshold (`doorway-enemy-proximity`) is valid IF telegraphed via environmental clues/lighting and survivable; justify it via `acceptedHeuristics`!
- **Lore / Safety Payoffs**: `branchPayoffTypes: ["lore", "safety", "shortcut", "loot"]` — a side room containing a safe lockable door or a disturbing story clue is a complete payoff.

## 4. Mapping to `AI_MAP_SPEC v1` & Playable 3D Events
- **Jump-Scare / Behind-You Ambush**: `trigger-zone` mid-corridor (`enter_zone`) -> `spawn_npc` (`initialHidden: true` enemy behind or around corner) + `alert_npc` + `show_message` ("Something stepped out of the dark...")!
- **Stalker Patrol**: `stealth_sight` with `alert_npc` chasing player across rooms via multi-floor A*.
- **Locking Escape / Power Cut**: interacting with generator (`interact` `F` key) unlocks main exit door (`links[]`) while simultaneously spawning/alerting a pursuer (`events[]`) to turn a quiet hall into a frantic escape!

## 5. Horror Critic Checks
- Does tension fluctuate through contrast (tight vs. exposed, sanctuary vs. threat, quiet anticipation vs. sudden shock) rather than constant monster spam?
- Are scares earned through spatial framing and environmental cues rather than cheap unavoidable soft-locks?
- Does the space feel unnerving at `1.65m` eye height in 3D Walkthrough (ceiling height, blind corners, retreating paths)?
