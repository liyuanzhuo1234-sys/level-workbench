# Level Design Core Principles (3-Tier Context-Aware Overview)

This summary anchors general level design craft to `AI_MAP_SPEC v1`. Always apply these principles through the **3-Tier Rule Taxonomy** (`Hard Constraints` vs. `Design Heuristics` vs. `Creative Intent` — see `references/design-intent-and-rules.md`) and load the specific **Genre Playbook** (`genres/*.md`) + **1–2 Craft Modules** (`craft/*.md`) for the task at hand.

## 1. Metrics First (Hard Foundation)
- Derive every doorway, corridor, stair, cover piece, and arena from real `meta.player` metrics (`radius`, `height`, `walkSpeed`, `rollDistance`, `interactionRange`).
- **Baseline Heuristic**: critical traversal targets ~70% of player capability (comfortable clearance); optional skill spaces push toward ~90–95%. Always check eye-level feel (`1.65m`) in 3D **Walkthrough** mode.

## 2. Space Serves Intent (Not One Universal Curve)
- Every room should earn its footprint through a clear `beat` and `role` tied to `meta.designIntent`.
- **Pacing is genre-dependent**:
  - Classic action/adventure often uses a **sawtooth curve** (`Introduce → Build → Breather → Climax → Release`).
  - Horror may use **cold opens**, **flat dread**, and **sanctuary contrast**.
  - Stealth uses **safe observation perches** alternating with **high-risk sightline pockets**.
  - Extraction uses **outer-to-inner risk gradients** and tense exit bottlenecks.
  - Narrative exploration uses **emotional arcs** where vistas, spatial framing, and silence—not combat—form peaks.

## 3. State-Space Solvability vs. Nonlinear Agency
- **Hard Constraint**: Model gating as `(currentRoom, unlockedStates)` so every critical closed door/gate has a reachable trigger *before* it (`metrics.progression.noDeadlock === true`).
- **Heuristic**: Loops, flank routes, vertical bypasses, and unlockable return shortcuts amplify agency in Stealth, Metroidvania, Extraction, and FPS/TPS, whereas tightly authored linear sequences can heighten Horror dread or Narrative focus.

## 4. Guidance Without Invisible Walls
- Before adding walls or text, guide players spatially using **5 visual tools** (detailed in `craft/visual-guidance.md`):
  1. Landmarks & silhouettes visible across thresholds (`openEdges`, tall structures).
  2. Leading lines (`kind: "floor-inlay"` rails, carpets, architectural axes).
  3. Compression-and-release thresholds (tight entry opening into dramatic hall).
  4. Consistent color/shape coding (`interaction`, `trigger-zone`, `loot`, `extract`).
  5. Sightline framing that reveals goals or threats before commitment.

## 5. Modular Deep Dives (Load On Demand)
- Need genre specifics? Load `level-design/genres/<genre>.md` (`arpg`, `fps-tps`, `open-world`, `stealth`, `horror`, `puzzle`, `metroidvania`, `extraction`, `narrative-exploration`).
- Need craft depth? Load 1–2 from `level-design/craft/` (`spatial-composition`, `visual-guidance`, `combat-encounters`, `player-psychology`, `environmental-storytelling`, `quest-and-pacing`, `onboarding-and-teaching`, `risk-reward`, `nonlinear-design`).
