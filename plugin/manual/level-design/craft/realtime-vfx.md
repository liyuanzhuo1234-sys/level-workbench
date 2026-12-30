# Craft Module: Real-Time VFX & Combat Readability

Load when authoring magic circles, converging particles, embers, mist/fog volumes, shockwave rings, energy beams, weapon slash arcs, or combat telegraph warning zones.

## 1. Provenance & Evidence Scope
- **Primary full-text studied**:
  - Blizzard *Diablo IV Quarterly Update — December 2021* (`Daniel Briggs`, Lead VFX Artist): "Gameplay First" philosophy, primary/secondary/tertiary visual read hierarchy, animated damage payloads aligned to VFX frames, artistic lighting contrast overrides over strict PBR so combat cues stay legible in both daylight and darkness.
  - Upstream skills referenced on demand: `shader-programming`, `game-feel`, `performance-optimization`, `threejs-materials-lighting`.

## 2. The Visual Read Hierarchy (Gameplay First)
Every real-time effect must know its tier in the frame:
1. **Primary Read (Highest Contrast, Never Obscured)**: Lethal boss/enemy attack telegraphs (`kind: "telegraph"`), player dodge/hit feedback, interactive shrine activation bursts. Telegraphs remain visible even in Pure Whitebox mode!
2. **Secondary Read (Medium Contrast)**: Active magic circles (`magic_circle`), expanding boss phase waves (`ring_wave`), weapon slash arcs (`slash_arc`), beam cues (`beam_trail`) guiding objective state changes.
3. **Tertiary Read (Low-Opacity Atmosphere)**: Ground mist (`fog_patch`, opacity `<= 0.35`), ambient forest spores or courtyard embers (`embers`, `particles`). Keep ambient saturation and brightness restrained so red/amber combat warnings pop instantly.

## 3. Animated Payload Alignment
- Sync telegraph fill duration (`enemy.telegraphSec` / `damage_area.telegraphSec`) directly with the expanding inner warning ring so the player sees **exact** impact timing and radius (`aoeRadius`) before damage resolves.
- Pair melee attacks and enemy hits with brief directional slash arcs and impact ring bursts (`0.25–0.35s`) for crisp game feel without cluttering subsequent frames.

## 4. Declarative Schema (`data.vfx[]`) & Unified Triggers
- **Fields**: `id`, `name`, `kind` (`particles`|`magic_circle`|`ring_wave`|`beam_trail`|`fog_patch`|`telegraph`|`embers`|`aura`|`slash_arc`), `position: [x, z, y]`, `groundSnap: true`, `radius`, `count`, `color`, `secondaryColor`, `size`, `speed`, `opacity`, `loop`, `active` (initial on/off), `seed`.
- **Event & Cutscene Control**: Any VFX node can start dormant (`active: false`) and be activated/stopped via unified `events[]` (`{ type: "set_vfx", targetId: "vfx_id", active: true }`) or a cutscene `vfx` track (`{ type: "vfx", targetId, t, endT, action: "start" }`).

## 5. Performance & Safety Budgets (Hard Limits)
- Single emitter capped at `<= 300` particles; total map particles recommended `<= 2400` (`ART_BUDGET_LIMITS`).
- Never embed raw executable JS or untrusted shader strings inside map JSON (`validateNextGen` rejects code keys).
- All VFX textures/geometries dispose cleanly on map reload or scene rebuild.
