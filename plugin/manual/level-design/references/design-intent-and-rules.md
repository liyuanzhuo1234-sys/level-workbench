# Design Intent Contract & 3-Tier Rule Taxonomy

Read this before Stage 1 planning so every design decision, diagnostic, and critique is anchored to **this level's specific intent** instead of a generic template.

## 1. Structured `Design Intent` (`meta.designIntent`)

Before generating whitebox geometry, establish and persist a compact `Design Intent` via `plan_design_intent` (and embed it in `meta.designIntent`):

```json
{
  "genre": "stealth",
  "subgenre": "urban infiltration",
  "goal": "Infiltrate a two-story courtyard mansion, bypass or distract patrols, unlock the vault, and exfiltrate via the balcony.",
  "playerCapabilities": ["walk", "sprint", "crouch_cover", "interact_F", "stealth_takedown"],
  "coreLoop": "Observe patrol cone from perch -> exploit flank/distraction -> interact with vault switch -> escape under heightened alert",
  "targetEmotions": ["tense observation", "clever mastery", "exhilarating escape"],
  "topology": "hub-and-loop courtyard with 2F balcony overlook and unlockable return shortcut",
  "pacingProfile": "tension_pockets",
  "openingStyle": "observation_perch",
  "combatFocus": "optional_avoidable",
  "combatCoverStyle": "tactical_dense",
  "branchPayoffTypes": ["flank", "intel", "shortcut"],
  "keyConstraints": ["2 floors max", "single 5-minute vertical slice", "must be completable ghost-style (0 kills)"],
  "creativeOverrides": ["Vault room intentionally has no cover so triggering alarm forces immediate escape rather than a shootout"],
  "acceptedHeuristics": [
    { "code": "arena-cover-density", "rationale": "Vault chamber is intentionally bare to punish alarm exposure and encourage stealth." }
  ]
}
```

### Supported Profile Values (Recognized by Programmatic Diagnostics)
- **`genre`**: `arpg` | `fps-tps` | `open-world` | `stealth` | `horror` | `puzzle` | `metroidvania` | `extraction` | `narrative-exploration`
- **`pacingProfile`**:
  - `sawtooth` (classic warmup → build → breather → late climax)
  - `front_loaded` (cold open / immediate hot hook → exploration → aftermath)
  - `dread_and_spike` (Horror sustained low dread punctuated by sudden shocks/chases)
  - `flat_dread` / `wave_arena` (relentless survival / horde / boss rush)
  - `tension_pockets` (Stealth safe observation pockets alternating with high-risk patrol zones)
  - `teaching_escalation` (Puzzle isolated rule → twist → synthesis)
  - `loop_and_gate` (Metroidvania hub return & shortcut unfolding)
  - `risk_gradient` (Extraction outer safe ring → hot core → tense exfil)
  - `symmetric_pvp` (balanced lanes, contested mid, mirrored spawns)
  - `freeform_poi` / `emotional_arc` (Open-World / Narrative non-combat arcs)
- **`openingStyle`**: `safe_teach` | `cold_open` | `hot_drop` | `ambush` | `observation_perch` | `vista_anchor` | `teaser_loop` | `atmosphere_hook` | `hot_or_quiet_drop`
- **`combatFocus`**: `primary` | `optional_avoidable` | `none_or_light`
- **`combatCoverStyle`**: `tactical_dense` | `selective` | `minimal` | `none`
- **`branchPayoffTypes`**: any subset of `loot`, `interaction`, `extract`, `shortcut`, `flank`, `vantage`, `vista`, `lore`, `story_beat`, `intel`, `safety`, `ability_gate`

## 2. Detailed 3-Tier Rule Taxonomy

| Tier | What Belongs Here | Diagnostics Field | Required Action |
|---|---|---|---|
| **Hard Constraints** | Schema validity (`AI_MAP_SPEC v1`), unique IDs, `events[]` referential validity, doors on room edges, physical clearance (`door-narrow`, `route-clearance`, `blocked-room-pocket`), no unintended `room-overlap`, explicit `stairs[].bottom`, zero state-space deadlocks (`metrics.progression.noDeadlock`), no disconnected `unreachable-rooms`. | `designDiagnostics.hardConstraints` (`blocking: true`) | **MUST FIX** before delivery (within `<= 3` passes). Never justify away a soft-lock or broken ID. |
| **Design Heuristics** | Opening intensity (`opening-intensity`), climax ratio (`climax-position`), pre-climax breather (`pre-climax-breather`), sustained high-intensity (`sustained-high-intensity`), material branch loot (`optional-branch-payoff`), combat room cover (`arena-cover-density`), doorway enemy proximity (`doorway-enemy-proximity`), loop count (`topology-no-loops`), stealth sight cone presence (`stealth-no-sight-cones`). | `designDiagnostics.designHeuristics` (`blocking: false`) | **EVALUATE IN CONTEXT**: fix if unintentional; keep if aligned with genre/intent; document rationale via `acceptedHeuristics` if deliberately subverted. |
| **Creative Intent** | Intentional subversion of norms to produce a specific player feeling: cold-open ambush in Horror, zero-cover bullet-hell boss duel, scenic-vista-only side trail in Narrative, linear haunted corridor with no loops, forced one-way drop into an escape sprint. | `meta.designIntent` + `acceptedHeuristics[]` | **PROTECT & AMPLIFY**: verify during Design Critic review that the space actually *delivers* the intended emotion rather than looking accidental. |

## 3. When to Push Back vs. Accept Creative Overrides
- **Accept & document**: The override serves a coherent player fantasy and is supported by spatial cues (e.g., an intentional Horror doorway ambush is telegraphed by sound/lighting/narrowing ceiling; a vista-only detour frames a memorable landmark via `openEdges`).
- **Push back gently**: The user asks for something that creates an unintended soft-lock, unreadable confusion, or contradicts their own stated emotion (e.g., asking for "tense fair stealth" while placing enemies in a single dead-end corridor with zero cover and zero alternate routes). Explain the trade-off clearly and offer 2 concrete options.
