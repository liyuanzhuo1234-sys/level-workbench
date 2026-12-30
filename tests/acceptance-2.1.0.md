# Acceptance Record — 2.1.0 Time-Domain Emotional Pacing & Mechanic Channels

Date: 2026-12-30

## Verified (automated, headless, no user input/focus interference)
All 8 repository test suites executed via headless Node/Edge (`channel: msedge`, `--enable-unsafe-swiftshader`) and passed with exit code 0:
- `tests/spatial.cjs`, `tests/nextgen.cjs`, `tests/brain-and-routing.cjs`, `tests/editor.cjs`, `tests/refactor-acceptance.cjs`, `tests/pacing-unified.cjs`, `tests/visual-export-integrity.cjs`, `tests/browser-acceptance.cjs` (`LW_BROWSER_CHANNEL=msedge`).
- `plugin/sync_manual_bundle.cjs --check` parity check: `mapsOk`, `coreOk`, `manualOk`, `htmlRuntimeOk`, `parity: true`.

Key behaviors asserted:
1. **Time-domain Booth model**: horizontal axis is real estimated seconds (`curveUnit: "s"`, `scale: "0-10"`, `basis: "predicted"`), duration responds to `travelSpeedMps`, travel relief decays toward baseline without pre-heating next enemy pack, boss cutscene + spawn + kill node + `boss_phase` merge into one boss encounter whose phase-2 intensity exceeds phase 1, `finale` produces a `resolution` drop.
2. **Cross-layer smooth coupling**: intensity decays monotonically across vertical separations (probe dy = 1.5m / 3m / 5m) with continuous `verticalLambda` factor and wall occlusion; never hard-zeroes across layers.
3. **Measured telemetry**: `computeMeasuredTrace` integrates damage, kills, jump (`jmp`) and dodge (`ddg`) events and decays on disengagement; real 3D walk steps in headless browser recorded 80+ telemetry samples (including jump & `performPlayerDodge` signals) and auto-overlaid the blue `.wb-pace-measured` curve on the 2D panel.
4. **Dijkstra Influence Map heat**: wall segments block propagation into adjacent closed room while `wallOcclusion: false` transmits heat; `floorId`/`surfaceIds` separation; 3D heat planes build from the field.
5. **Diagnostics & intent alignment**: `fun-curve` MIT-derived rules (`MISSING_HOOK`, `FLAT_ZONE`, `NO_RELIEF`, `EARLY_CLIMAX`, `CURIOSITY_GAP`, etc.) produce `healthScore` and appear in `pacingSummary`, shared `designHeuristics` (`curve-*` codes, honoring `acceptedHeuristics` and `flat_dread`/`front_loaded` profiles), and `criticBrief.pacingCurve` (`run_design_critic` verified to include it).
6. **Mechanic channels & generator/runtime/critic coherence**:
   - Narrow corridor (3.5m walkable width, `confinement` ~1.6) `barrage` peaks higher than wide hall (14m, `confinement` 1.0) under identical AoE patterns, and stays below global boss climax.
   - QTE, parkour, custom `mechanicProfiles` (`dance`) and `extraBeats` produce single non-fragmented mechanic segments with expected waveform peaks; soft title text alone does not spawn ghost beats.
   - `LevelPipeline.buildOfflineDraftFromBrief` with mechanic briefs creates playable carriers (`mechanicsAdded`, 0 schema errors, 0 event errors, jump enabled for parkour); curve derives exactly one segment per generated mechanic from those same entities. Plain briefs are unchanged.
   - `plan_design_intent` returns `mechanicIntents`; saved generated maps pass `validate_and_analyze` and `run_design_critic` with `pacingCurve`.
7. **Real user map read-only check (`starfall-hollow-1230`)**: computed L ≈ 166s, waves escalate `3.9 -> 4.0 -> 6.1 -> 6.3`, meteor bridge appears as `barrage` at ~`6.9` (`widthM` ~4.5m, `confinement` ~1.41), Boss climax peaks ~`8.36` with resolution drop to ~`2.5`; `healthScore` ~77 with honest findings (`MISSING_HOOK`, `CURIOSITY_GAP`).

## Honest boundaries / not automated
- Predicted curves model expected emotional intensity from geometry, triggers, HP/DPS estimates and declared mechanic profiles; they are not substitutes for real human playtests. Blue measured curves reflect the specific session/path taken in 3D walk.
- `special` / custom abstract minigames (e.g. full rhythm-game judgement, vehicle physics) receive playable whitebox interaction carriers (timed interaction/AoE) and shared profile curves; deep genre-specific mini-game rules are not auto-implemented and are explicitly noted in `offlineLimitations`.
- System-native "Save As" final mouse click-to-save remains deferred for manual user confirmation while the user is using the computer (unchanged from 2.0.4 acceptance notes).
