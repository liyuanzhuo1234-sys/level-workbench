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

## 4. Using Unified Spatial & Stage Pacing Tools Properly
Always read `pacingSummary` alongside `meta.designIntent.pacingProfile`. Pacing numbers are **predictive diagnostics of your design**, never actual playtest telemetry and never a mandate to force every level into a 60%-peak sawtooth.

`ViewerPacing` (shared verbatim by the editor panel, 2D/3D heatmaps and Agent `validate_and_analyze` / `import_map` `pacingSummary`) supports **rooms, freeform terrain, slopes, bridges, caves and multi-floor hybrids** — never treat it as a room-only module:
- **Spatial curve (`pacingSummary` top-level `peakValue`/`peakAtM`/`restSegments` and editor `空间曲线`)**: evaluates ONLY initially deployed enemies (excludes `initialHidden` enemies and `spawn_npc` targets) along real route ground samples (`WorkbenchTerrain.sampleAllLayersAt` for true slope/bridge elevation and `layer`). Distance decay uses **3D distance** and a **continuous vertical coupling factor** `exp(-max(0, dy-1)/verticalLambda)` (tunable via `meta.pacing.verticalLambda`, default `2.2`): identical model for same-layer and cross-layer pressure (open mezzanines couple downward; deep chasm floors far below a bridge stay negligible). Unified occlusion (`WorkbenchSpatial.collectUnifiedBlockers` with `wallOcclusion: true`) covers room walls, closed doors, terrain cave walls/cliffs, independent walls and solid props.
- **Stage / wave curve (`pacingSummary.stages` / `stageCount` / `stagePeakValue` and editor `波次节奏`)**: models progression in causal order from `events[]`/`links[]` (`spawn_npc`, `spawn_wave`, `move_npc`, `kill`/`kill_all` prerequisites, `boss_phase`), cutscene `signal` spawn actions and `storyNodes` (`kill_enemies` objectives, `prereqs`, cutscene spawns, `finale` resolution nodes). Unspawned waves never inflate opening pressure; repeated waves at the same spot appear as separate ordered stage beats (`waveCount`, `activeCount`, `p`) on the stage axis. Every stage carries `basis: "predicted"` — never label these curves as playtest recordings.
- **Stage intensity model (`p`)**: each non-opening stage's `p` is the **peak pressure over the route encounter window (±12 m around its route anchor)** combining alive-enemy pressure (same engine as spatial curve) plus **scripted telegraphed AoE hazard pressure** from `damage_area` actions (`hazardPressure`, `hazardCount`; derived from `damage` and `radius`). This makes mechanic-heavy boss phases (e.g. meteor `damage_area` phases with zero enemy spawns) register real peaks instead of single-point distance jitter. `meanP` reports window mean. When the last beat is a `finale` story node, it appears as a `resolution` stage whose pressure naturally drops once the boss is removed from `alive` (dramatic release). Note: `空间曲线` intentionally excludes all `initialHidden`/wave-spawned bosses — view boss pressure in `波次节奏`.
- **Pressure heatmap (`ViewerPacing.computeHeat` / 2D & 3D heatmap layer)**: computed by the exact same pressure function, drawn only on walkable rooms and walkable terrain triangles (never void/abyss), separated by floor (`floorId`) and by physical layer (`surfaceIds` / `layer`). In 3D heat drapes each bridge/slope/ground layer on its own triangles so bridge and under-bridge heat do not overwrite each other. Pass `stageIndex` to preview a specific wave's field.
- When authoring multi-wave encounters, wire real triggers (`enter_zone`/`kill_all` `from` referencing prior wave enemy IDs, `boss_phase` with `hpPercent`) and set wave enemies `initialHidden: true`; the causal graph only orders waves from actual trigger relationships, never hardcoded three peaks.
