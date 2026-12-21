# Genre Playbook: Extraction / PvPvE ("搜打撤")

Load when designing loot-and-extract zones, risk-gradient compounds, Tarkov/Arena-Breakout-style raid slices, or contested exfil spaces.

## 1. Core Fantasy & Player Verbs
- Risk-vs-reward calculation, acoustic & sightline tension, deciding when to push deeper for high-tier loot vs. rotating out alive, choosing loud high-value hot zones vs. quiet "rat" flank routes, and surviving tense extraction countdowns.

## 2. Spatial Metrics & Topology Signature
- **Concentric / Layered Risk Gradient**:
  - **Outer Ring (Entry / Low Risk)**: quiet perimeter rooms, basic supply caches, multiple entry vectors, clear orientation sightlines toward the central compound.
  - **Mid Layer (Connectors & Rat Routes)**: narrow service corridors, side alleys, `B1` tunnels, or `2F` rafters enabling stealthy bypasses around main choke points (`loopCount >= 2` essential!).
  - **Hot Core (High-Value Vault / Boss)**: rich `loot` concentration + high-tier guards + multiple sightlines/entrances (3+ doors/overlooks so holding the vault creates paranoia, not a single-door camp!).
- **Multi-Exit Extraction Architecture**:
  - Provide **>= 2 extraction options** when scale permits: e.g., a **Standard Public Extract** (open courtyard with exposed sightlines and `capture_point` countdown) AND a **Conditional Tactical Extract** (closer/safer, requires pulling a power switch `interact` or clearing a key gate first!).
- **No Unfair Spawn-Choke Camping**: ensure perimeter entry zones have immediate cover and 2+ exit directions.

## 3. Pacing & Legitimate Heuristic Overrides
- `pacingProfile: "risk_gradient"`, `openingStyle: "hot_or_quiet_drop"`, `combatCoverStyle: "tactical_dense"`, `branchPayoffTypes: ["loot", "extract", "flank", "intel"]`.
- **Extract Climax**: tension often spikes *after* looting when carrying value back to an exposed `extract` pad—climax does NOT have to be a traditional boss room!
- **Multiple Equal Loops**: do NOT force a single linear golden path; players should invent their own raid route (perimeter rat run vs. core rush).

## 4. Mapping to `AI_MAP_SPEC v1` & Playable 3D Events (Live in 3D Walkthrough!)
- **Timed Extraction Pad**: `kind: "extract"` (`o_extract_1`) + `events[]` `triggerType: "capture_point"` (`holdSec: 4.0`) -> `show_message: "Extraction Complete!"` (optionally paired with `alert_npc` or `spawn_npc` to simulate loud exfil siren attracting nearby squads!).
- **Powered Tactical Extract**: power switch (`sw_power`, `interact` `F` key) in a separate wing -> `links[]` opens `d_secret_extract` + `events[]` `show_message: "B1 Emergency Extract Powered!"`.
- **Locked High-Value Key Room**: `door.initial: "closed"` guarding rich `loot` + `interaction` keycard terminal in an alternate wing.
- Use Level Workbench's **Exit Distance** layer (`exits`) and **Wall-Occluded Pacing** (`wallOcclusion: true`) to verify extraction reachability and crossfire sightlines!

## 5. Extraction Critic Checks
- Is there a genuine strategic choice between a safer perimeter loot route and a contested high-value core?
- Does the Hot Core have `>= 3` entry/flank angles so it stays dynamic instead of a 1-door stalemate?
- Does triggering extraction create palpable spatial vulnerability (exposed angles vs. limited cover) with a fair escape/reposition option?
