# Genre Playbook: ARPG / Action-RPG

Load when designing melee/dodge action dungeons, Souls-like interconnected wings, hack-and-slash stages, or boss arenas.

## 1. Core Fantasy & Player Verbs
- Spatial positioning, stamina/roll spacing (`meta.player.rollDistance`), target prioritization, reading enemy windups, and earning shortcuts back to checkpoints/bonfires.

## 2. Spatial Metrics & Topology Signature
- **Standard skirmish arena**: short edge `>= 8–10m` (at least `2.5–3×` `rollDistance`) so dodge rolls never jam against walls or corner cameras.
- **Boss / climax arena**: `>= 12–16m` across, clean sightlines to boss silhouette, perimeter margin free of sticky debris; pillars (`column`, `solid: true`) spaced `>= 4.5m` apart to break ranged attacks without trapping camera movement.
- **Corridors**: `>= 2.8–3.5m` wide (tight `2.2m` only for deliberate choke tension).
- **Signature topology**: **Interlocking shortcut loops** — push deep into a dangerous wing, then unlock a one-way return door (`initial: "closed"`, unlocked from the far side via `interact` `links[]`) leading back to the central checkpoint hub.

## 3. Pacing & Legitimate Heuristic Overrides
- Standard dungeon wing often uses a **sawtooth** curve with a sanctuary/bonfire breather before a boss.
- **Valid Creative Overrides**:
  - **Open Boss-Rush / Duel Arena**: `combatCoverStyle: "minimal"` — intentionally omit cover pillars so dodge timing and spatial footwork take center stage.
  - **Gauntlet / Ambush Trap**: `enter_zone -> spawn_npc` + lock door behind player (`set_door: closed`) + `clear_room -> open` for a deliberate wave-lock encounter.
  - **Shortcut-Only Side Wing**: `branchPayoffTypes: ["shortcut", "loot"]` — a side route whose real prize is bypassing a deadly main hall.

## 4. Mapping to `AI_MAP_SPEC v1` & Playable 3D Events
- **Checkpoints / Bonfires**: `kind: "interaction"` in a calm hub room (`wallHeight` normal, wall-occluded from adjacent fights).
- **One-way return shortcut**: `door.initial: "closed"` + `sw_shortcut` on the far side (`triggerType: "interact"`).
- **Lock-in wave arena**: `trigger-zone` inside arena (`enter_zone -> close entrance door + spawn_npc`) paired with `clear_room -> open exit & entrance doors`.
- **Vertical plunge / elevation ambush**: `2F` gallery with `openEdges` overlooking `1F` arena (`stairs` with explicit `bottom`).

## 5. ARPG Critic Checks
- Can the player roll cleanly in all 4 directions inside every combat room without clipping solid props?
- Do mixed enemy tiers (`normal` + `elite`/`boss`) create a spatial positioning choice (e.g., flank ranged threat while kiting melee)?
- Does unlocking a shortcut create an "aha, it loops right back here!" moment of spatial coherence?
