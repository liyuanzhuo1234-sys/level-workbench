# Design Critic Protocol (3 Modes × 12 Dimensions)

Professional level review requires separating creative authorship from critical judgment and verifying objective geometry/capabilities alongside subjective player experience.

## 1. Three Explicit Review Modes (`run_design_critic`)

1. **`light_self_review` (Default — Fast, Low Token Cost)**:
   - Current Agent reviews its own draft using the 12-dimension `criticBrief`, `dynamicReachability`, `branchPayoffAudit`, and `designHeuristics`.
   - Always clearly labeled `isIndependentAgent: false` — never misrepresented as independent review.
2. **`independent_agent` (Isolated Second Agent — Initial Milestone / Major Structural Edit / Final Delivery)**:
   - Spawns a **brand-new isolated Cindy task** (`cindy.tasks.create` + `cindy.tasks.send`) carrying ONLY the map JSON, active `Design Intent`, dynamic reachability report, diagnostics, and 12-dimension critic prompt — **zero designer self-defense chat history**.
   - **Strict Honesty Policy**: If Cindy host `cindy.tasks` API is unavailable or denies creation, `run_design_critic` returns `errorCode: "INDEPENDENT_CRITIC_UNAVAILABLE"` (`independentAvailable: false`). Level Workbench NEVER disguises self-review as independent review!
3. **`deep_review` (Multi-Modal + Telemetry)**:
   - Runs an isolated independent Critic task enriched with:
     - Full map topology & dynamic reachability graph
     - Real 3D Walkthrough WebGL PNG screenshots (captured via `view3d.captureScreenshot()` and attached via `attachments` when host supports image attachments; otherwise explicitly states attachment skip reason)
     - Real `playtestLog` telemetry (doors toggled, crates moved/carried, climbs attempted/succeeded, jumps performed)

Avoid invoking `independent_agent` or `deep_review` after tiny cosmetic tweaks to control model token cost.

## 2. Twelve Review Dimensions

1. **Design Intent Fidelity (`intent_fidelity`)** — Does the level deliver the target emotions, pacing profile, and creative overrides defined in `meta.designIntent` rather than falling back to a generic template?
2. **Gameplay Expression (`gameplay_expression`)** — Do rooms, sightlines, crates, plates, climbs, jumps, and triggers actively amplify the core loop?
3. **Spatial Composition & Memorability (`spatial_memorability`)** — Distinct silhouettes, compression/release, vertical hierarchy, framed vistas, memorable landmarks.
4. **Visual Guidance (`visual_guidance`)** — Light/contrast, leading lines, color coding, landmarks guiding players without invisible-wall railroading.
5. **Teaching & Twist Loop (`teaching_and_twist`)** — Safe introduction → deliberate development → contextual twist → capstone test (Kishōtenketsu).
6. **Quest & Task Flow (`quest_and_task_flow`)** — Clear objectives, legible lock/key and mechanism order, reasonable backtracking, satisfying closure.
7. **Risk & Reward (`risk_reward`)** — Floor-aware branch verification: every optional branch delivers either a same-floor material reward OR an explicitly declared, reachable non-material payoff (`vista`, `lore`, `shortcut`, `vantage`, `flank`, `safety`).
8. **Nonlinear Exploration (`nonlinear_exploration`)** — Meaningful alternate paths, loops, shortcuts, or justified linearity per genre.
9. **Dynamic Reachability & Metrics (`dynamic_reachability`)** — Validated against measured 60Hz jump/climb/crate/mechanism capabilities; distinguishes walk-unreachable from true soft-lock; flags complex puzzles honestly as `manual_verification_required`.
10. **Mechanism Combinations (`mechanism_combinations`)** — Do `hold`/`latch`/`toggle` plates, crate weights, AND/OR rules, and verticality combine into "aha" moments rather than disconnected busywork?
11. **Creative Innovation (`creative_innovation`)** — Any memorable spatial reversal, subversion, or clever cross-mechanic twist?
12. **User Playtest Feedback Loop (`user_playtest_feedback`)** — Map real 3D Walkthrough user reports (confusion spots, awkward climbs, missed sightlines) back to specific entity IDs and minimal patches.

## 3. Floor-Aware Branch Payoff Verification

- Material rewards (`loot`, `interaction`, `extract`) satisfy an optional/secret route ONLY when on the **same floor** (or within `|endY - objY| <= 1.5m`) and within `3.5m` horizontally. A 2F chest directly above a 1F corridor no longer falsely satisfies the 1F branch!
- Non-material branch payoffs (`vista`, `lore`, `shortcut`, `flank`, `vantage`, `safety`) can be declared per route via `routes[].payoff: { kind, targetId?, note }`, and `targetId` is verified for existence, floor match, and reachability.

## 4. Contextual Progression Heuristics & Non-Bloat Discipline

- `criticBrief.progressionContext` reports neutral factual counts (`nearbyDoorSwitches`, `floorProgressionSummary`, `routeBypassObservation`, `progressionMetrics`). Its derived checks (`nearby-door-switch`, `route-gate-bypass-review`) live strictly in **Tier 2 (Design Heuristics)**, calibrated by genre and `meta.designIntent` — never as universal rules or blocking errors.
- **Nearby switches are NOT automatically defects**: teaching beats, ordinary building doors, return/shortcut latches, optional wings, and intentionally low-friction controls are completely valid.
- **Sample traces are NOT proven globally shortest**: solver-returned `solutionTrace` is a verified completion witness, not a global shortest-path proof; distinguish intentional multi-route / ghost / shortcut freedom from unintended exploits.
- **Neutral trigger terminology**: enemies referenced by `kill` trigger rules are counted as `killTriggeredEnemies` / `killTriggerUnlocks` (covering boss gates, combat encounters, or infiltration drops alike — never assumed to be "keycard carriers").
- **Zero-bloat rule**: higher counts of enemies, switches, or locked doors do NOT mean better level design. Never add extra enemies, mechanisms, or locks solely to inflate counts.
