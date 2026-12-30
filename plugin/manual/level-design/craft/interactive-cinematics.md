# Craft Module: Interactive Narrative, Quest Flows & Real-Time Cutscenes

Load when designing story beats, quest progression nodes, in-world real-time cutscenes, camera handoffs, planner review checklists, or linear vs. branching narrative stages.

## 1. Provenance & Evidence Scope
- **Abstract / metadata scope**:
  - Harrison Pink, *GDC 2024: The View from Above: Designing Compelling Quests for Diablo IV* (official GDC Vault abstract & metadata: balancing worldbuilding with personal, emotionally legible quest beats from an isometric camera).
- **Upstream & local modules paired**: `camera-systems`, `craft/quest-and-pacing.md`, `craft/environmental-storytelling.md`, `craft/visual-guidance.md`.

## 2. Story Flows Are Reactive Graphs, Not Fixed Timelines
- Players move at different speeds, linger to inspect props, or take side branches. Never hardcode absolute wall-clock timers for quest beats.
- Model progression via `data.storyNodes[]`:
  - `id`, `step`, `title`, `kind` (`intro`|`explore`|`combat`|`interact`|`dialogue`|`boss`|`cutscene`|`branch`|`finale`), `branch` (`main`|`side`), `description`, `position: [x, z, y]`, `roomId` or `surfaceId`, `triggerRadius`, `prereqs: [nodeId,...]`, `linearLock` (true only when design intent requires strict linear gating), `objectives[]` (`enter_zone`, `kill_enemies`, `activate_trigger`, `complete_cutscene`), `cutsceneId`, `onEnterActions[]`, `onCompleteActions[]`.
- **Two distinct test modes**:
  - *Continuous play* (`startStoryFromStart()` or `startStoryFromNode(id)`): marks earlier prereqs complete so designers can test from any mid-story node seamlessly through subsequent nodes.
  - *Single-node preview* (`previewStoryNode(id)`): isolates evaluation to the selected node without accidentally triggering downstream beats.

## 3. Unified Real-Time Cutscene Sequencer (`data.cutscenes[]`)
Cutscenes execute directly inside the live 3D level—referencing real map entities, terrain, procedural art, and VFX by stable ID (never separate videos or disconnected scripts):
- **Core fields**: `id`, `name`, `duration` (`0 < s <= 300`), `skippable: true|false`, `once: true|false`, `returnControl: true`, `tracks[]`.
- **Supported tracks**:
  - `camera`: `keyframes: [{ t, pos: [x, z, y], lookAt: [x, z, y], fov, ease: "linear"|"easeInOut"|"easeIn"|"easeOut"|"step", cut?: true }]`
  - `entity_transform`: `{ targetId: "player"|enemyId|artId, keyframes: [{ t, pos, rotY, scale, action, ease }] }`
  - `vfx`: `{ targetId: vfxId, t, endT, action: "start"|"stop"|"burst" }`
  - `light`: `{ targetId: artId, keyframes: [{ t, intensity, color, ease }] }`
  - `subtitle`: `{ t, endT, speaker, text, mood: "normal"|"alert" }`
  - `signal`: `{ t, onceOnSkip: true, actions: [...] }` (unified event actions: `set_door`, `set_object_state`, `spawn_npc`, `alert_npc`, `set_vfx`, `complete_node`, `show_message`, etc.)

## 4. Idempotent Skip & Control-Handoff Discipline (Hard Rule)
- Skipping a cutscene (`Space` / `Esc` / button) MUST:
  1. Execute every unfired `signal` track with `onceOnSkip !== false` **exactly once** so doors open, bosses spawn/alert, and VFX ignite cleanly.
  2. Never duplicate rewards, double-spawn enemies, or leave `cutscene.active === true`.
  3. Immediately restore player control in whichever view (`first_person` or `isometric_arpg`) was active before the cutscene, with smooth camera continuity.
- Editor preview (`previewOnly: true`) plays, pauses, scrubs, and stops without mutating permanent playtest completion flags.

## 5. Planner Review Lifecycle & Auto-Invalidation
- Each `storyNodes[].review` stores `{ status: "pending"|"approved"|"needs_revision"|"needs_recheck", memo, updatedAt, fingerprint }`.
- Whenever an edit (`apply_patch` or interactive terrain/entity edit) modifies terrain, rooms, enemies, objects, art, VFX, or cutscenes affecting an `approved` node's fingerprint, `WorkbenchNextGen.invalidateAffectedStoryReviews` automatically transitions it to `needs_recheck` so stale approvals never hide regressions.
