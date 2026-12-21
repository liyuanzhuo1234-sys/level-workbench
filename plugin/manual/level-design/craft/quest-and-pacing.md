# Craft Module: Quest Flow, Mission Structure & Pacing Curves

Load when designing mission progression, multi-objective beats, non-standard pacing curves, or mid-level twists.

## 1. Choose the Pacing Curve to Fit the Experience (Not Always Sawtooth!)
Every level needs *intentional* intensity modulation, not one hardcoded template:
- **Classic Sawtooth (`sawtooth`)**: `Orient → Warmup → Build → Breather → Late Climax → Decompress`. Best for traditional ARPG, action-adventure, and linear PvE campaigns.
- **Cold Open / Front-Loaded (`front_loaded`)**: Immediate high-stakes hook in the opening 15–20% (breach, chase, ambush) → fall back to sanctuary/investigation → methodical rebuild. Great for Horror, cinematic set-pieces, and hot-drop shooters!
- **Dread & Spike (`dread_and_spike`)**: Long quiet anticipation (`0` combat pressure) punctured by brief violent spikes and retreats to safety. Signature of Survival Horror.
- **Tension Pockets (`tension_pockets`)**: Safe observation perches alternating with tense patrol zones. Signature of Stealth.
- **Risk Gradient (`risk_gradient`)**: Player chooses when to escalate by pushing from outer ring to Hot Core, followed by a tense extraction exit. Signature of Extraction ("搜打撤").
- **Flat High / Wave Escalation (`flat_dread` / `wave_arena`)**: Sustained wave defense or Boss-Rush arena where pacing shifts via enemy composition and arena state changes rather than empty rest corridors.
- **Emotional / Spatial Arc (`emotional_arc`)**: Non-combat arc driven by spatial scale (tight → grand), revelation beats, and quiet reflection. Signature of Narrative Exploration.

## 2. Three-Layer Quest & Objective Framing
Keep players motivated at every timescale:
- **Macro Goal**: the single visible/understood reason the level exists ("Reach the summit bell", "Extract with the vault core", "Escape the ward").
- **Meso Sub-Goals (2–3 beats)**: concrete spatial milestones ("Restore generator power in West Wing" → "Cross courtyard" → "Open main gate").
- **Micro Affordances**: immediate next step visible within `5–15m` (next doorway, switch cable, patrol gap, staircase).

## 3. Mid-Level Twists That Transform Familiar Space
The most memorable missions recontextualize spaces the player already learned:
- **Infiltration → Escape Flip**: reaching the objective (`interact` `F` key) unlocks the vault AND triggers `events[]` (`spawn_npc` / `alert_npc` + `show_message`), turning the quiet entry route into a frantic extraction run!
- **False Summit / Goal Shift**: reaching the teased door reveals it's barred from the other side, redirecting the player through a `B1` service loop or `2F` rafters.
- **Environment State Shift**: activating a central mechanism toggles multiple `links[]` (`gate` / `door`), physically opening new sightlines and shortcuts across the hub.

## 4. Using Wall-Occluded Pacing Tools Properly
Always read `pacingSummary` (`wallOcclusion: true`) alongside `meta.designIntent.pacingProfile`. Treat pacing numbers as **diagnostics of your chosen curve**, never as a mandate to force every level into a 60%-peak sawtooth.
