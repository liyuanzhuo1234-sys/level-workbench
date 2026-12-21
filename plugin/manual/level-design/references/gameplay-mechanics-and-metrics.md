# Gameplay Mechanics, Fixed-Step Metrics, Dynamic Reachability & Export Boundaries

## 1. Pressure Plates (3 Canonical Modes + Weight/Actor Rules)

Every `pressure_plate` rule uses `normalizePressurePlateConfig(triggerConfig)` identically across 2D Inspector, Patching, Validation, and 3D Walkthrough:

1. **Hold (`plateMode: "hold"`, `releaseReset: true`)**: Active while pressed by valid actor(s) meeting `minWeight`; resets only when **all** valid actors leave (e.g., player steps off while a crate remains on the plate -> stays active!).
2. **Latch (`plateMode: "latch"`, `releaseReset: false`)**: One-shot permanent activation on first valid press; never resets when player or crate leaves.
3. **Toggle (`plateMode: "toggle"`, `releaseReset: false`, `toggle: true`)**: Flips logical state once on each rising edge (`unpressed -> pressed`). Standing continuously on the plate never re-toggles per frame.

- **3-Layer State Separation**: Physical contact (floor + vertical contact `verticalTolerance`, NOT naive 2D XY!) -> Logical activation -> Declarative target recalculation across ALL rules targeting a door/object using full `AND` / `OR` (`require: "all" | "any"`). Releasing Plate A never closes a door still held open by Plate B!
- **Activators & Weight**: `activator`: `"any"` | `"player"` | `"crate"` | `"weight"` + `minWeight` (kg). Multiple crates on the same plate accumulate weight.

## 2. Movable Crates (Push / Carry / Stack)

- Default Light Crate: `1m × 1m × 1m`, `10kg`, `pushable: true`, `carryable: true`, `climbable: true`, `walkable: true`, `stackable: true`, `activatesPressurePlate: true`.
- Default Heavy Crate: `1.2m × 1.2m × 1.0m`, `40kg`, `pushable: true`, `carryable: false`, `pushSpeed: 1.5`.
- **3D Walkthrough Controls (Zero Conflicts)**:
  - `WASD` (+ `Shift` sprint): Walk & push pushable crates along valid ground.
  - `G`: Grab / carry / drop carryable crates (ray-clamped against walls; drop blocked if intersecting wall, closed door, solid obstacle, or player body; stacks cleanly on `stackable` crates!).
  - `E`: Climb / mantle ledges or crates (non-walk 3D free-cam keeps `E` as fly-up).
  - `F`: Interact with switches / defeat enemies (non-walk 3D keeps `F` as focus).
  - `Space`: Jump (**ONLY when `meta.player.jump.enabled === true`**).

## 3. Configurable Climbing (Mantling & Crate-Assisted Verticality)

- Initial tunable prototype defaults (NOT rigid universal standards): `height: 1.8m`, `radius: 0.35m`, `stepHeight: 0.25m`, `climb.minHeight: 0.3m`, `climb.maxHeight: 1.2m`, `detectDistance: 0.6m`, `duration: 0.45s`, `minLedgeDepth: 0.55m`, `headroom: 1.8m`.
- Climbing ALWAYS calculates `deltaY = targetTopY - playerFootY` (never raw object height), checks horizontal distance, `climbable` / `allowGenericObstacles` / `requireClimbableTag`, top standability, active mechanism state, **standing headroom** against roofs/upper floors/solid overhangs, and animates smoothly over `climb.duration`.
- **Crate-Assisted Climb**: With `climb.maxHeight = 1.2m` and a `2.0m` platform, direct climb from floor (`deltaY = 2.0m`) is rejected; moving a `1.0m` crate beside the platform allows Floor -> Crate (`+1.0m`) -> Platform (`+1.0m`)! Moving the crate away invalidates the climb immediately.

## 4. Disabled-By-Default Jumping & 60Hz Real Measurement (`measure_player_metrics`)

- `meta.player.jump.enabled` is **`false` by default** on all legacy and new maps. Disabling jump never disables climbing.
- Both 3D Walkthrough and `measure_player_metrics` execute the **exact same fixed-timestep Euler step (`G.stepJumpTick`, default 60Hz)** so 30fps, 60fps, and 120fps produce identical apex height and horizontal reach.
- Never rely solely on ideal `h = v²/(2g)`: discrete ticking, fall gravity multiplier (`1.6x`), capsule radius overhang, coyote time, and low ceilings all alter true reach.
- **2D vs 3D Warning**: Do NOT copy 2D pixel/tile platformer jump values (e.g., `3.5 tiles` from `platformer/scripts/jump_tuner.py`) blindly into 3D meter whiteboxes!
- Tunable design heuristics: ~70% of measured reach for conservative main-path jumps, ~95% for optional high-skill jumps — always adjustable by genre, pad depth, and Design Intent.

## 5. Dynamic Capability-Aware Reachability (`analyzeDynamicReachability`)

Distinguishes 9 transition modes (`walk`, `stairs`, `auto_step`, `climb`, `jump`, `one_way_drop`, `crate_assisted_climb`, `mechanism_unlock`, `teleport`) within a bounded state budget (`maxStates: 400`, `maxTimeMs: 120`):
- Walk-unreachable rooms reachable via climb/jump/crate/mechanism/teleport are NOT misclassified as deadlocks.
- Complex multi-crate puzzles exceeding solver budget are honestly tagged `manual_verification_required` (never faked as solved!).
- One-way drops without a path back to start or exit are flagged as Hard Constraint `one-way-drop-trap`.

## 6. Export Format Capability Boundaries

| Export Format | Static Geometry | Structured Interactive Data | Playable Runtime Included? |
| --- | --- | --- | --- |
| `.glb` (glTF 2.0) | Yes (baked 3D meshes) | **No** | **No** — static whitebox mesh ONLY |
| Unity Whitebox `.json` | Yes (left-handed Y-up m) | Yes (`playerMetrics`, `measuredJump`, `movable`, `climbable`, `links`, `events`, `isTrigger`) | **No** — requires Unity importer / C# scripts to bind runtime behavior |
| UE Whitebox `.json` | Yes (cm scale) | Yes (`playerMetrics`, `measuredJump`, `links`, `events`) | **No** — requires UE Blueprint / C++ runtime binding |
| Map Source `.json` | Yes | Yes (full `AI_MAP_SPEC v1` + v1.5) | Playable inside **Level Workbench 3D Walkthrough** |
