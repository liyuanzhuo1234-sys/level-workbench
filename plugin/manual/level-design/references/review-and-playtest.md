# Automated Diagnostics & Playtest-by-Proxy Guide

Synced 1:1 with `validate_and_analyze`, `brain-entry.js`, and 3D Walkthrough (`workbench-3d.js`).

## 1. Exact Automated Output Contract (`validate_and_analyze`)

Call `validate_and_analyze({ key, wallOcclusion: true })` and inspect the 3 tiers cleanly:

1. **Tier 1 — Hard Constraints (`designDiagnostics.hardConstraints`)** — **MUST be `ok === true`**:
   - `validation.errors.length === 0` (63-rule `AI_MAP_SPEC v1` validator).
   - `events[]` referential integrity (`checks.eventsValid === true`).
   - State-space solvability (`metrics.progression.noDeadlock === true` / `checks.lockOrderSolvable === true`, zero `deadlockedLinks` & zero `lockedOffRooms`).
   - Physical reachability & clearance: zero `unreachable-rooms`, zero `blocked-room-pocket`, zero `door-narrow`, `door-off-boundary`, `room-overlap`, `door-closed-unlinked`, `route-clearance`, and zero `missing-stair-bottom`.
2. **Tier 2 — Design Heuristics (`designDiagnostics.designHeuristics`)** — **Non-blocking, Intent-Calibrated**:
   - Inspect each item's `status`:
     - `"aligned_with_intent"` — already matches declared `meta.designIntent` (no action needed).
     - `"justified_by_intent"` — explicitly accepted via `acceptedHeuristics` (no action needed).
     - `"review"` — decide thoughtfully whether to refine via `apply_patch` OR justify via `apply_patch({ acceptedHeuristics: [{ code, rationale }] })`.
   - **Never** run blind repair loops trying to zero out non-blocking heuristic items that conflict with Creative Intent!
3. **Tier 3 — Intent Alignment & Critic Packet (`designDiagnostics.intentAlignment`, `designDiagnostics.criticBrief`)**:
   - Confirm `intentAlignment.hasDesignIntent === true`.
   - Feed `criticBrief` + `pacingSummary` (`mainLengthM`, `peakValue`, `peakAtM`, `peakRatio`, `restSegments`, `wallOcclusion`) into the **Independent Design Critic** (`references/design-critic.md`).

## 2. Playtest-by-Proxy Questions (Tailored to 3D Walkthrough & Triggers)

Because an AI cannot physically experience spatial scale, sightlines, or timing feel, end each iteration by asking the user **2–3 concrete, mappable questions** they can verify on the side-by-side **Level Canvas** (2D + 3D `walk` mode):
- **Eye-Level Scale & Framing**: "Walk from entry to the main landmark in 3D Walkthrough (`1.65m` eye height) — do doorways, ceilings, and `openEdges` overlooks read cleanly, or did any corner feel cramped/empty?"
- **Navigation Without Text**: "At the main hub/junction, did visual anchors (`floor-inlay` lines, landmarks, sightlines) pull your eye naturally toward the right options?"
- **Interactive Playtest (`F` Key / Zones / Stealth)**: "Walk up to switches and enemies and press `F`, step on trigger zones/plates, and test stealth sight cones (click `↺ 重置试玩` to replay) — does every trigger-to-outcome chain feel intuitive and rewarding?"
- **Intent & Emotion Check**: "Did the pacing curve actually evoke `[targetEmotions]` from our Design Intent, or did any beat run too long / end too abruptly?"

## 3. Symptom → Surgical `apply_patch` Mapping

| User / Critic Symptom | Surgical Fix (`apply_patch`) |
|---|---|
| "Lost / missed side route or objective" | Add `floor-inlay` leading line, align door on sightline, add tall hub landmark object, or open an `openEdges` overlook toward the goal. |
| "Unintended combat fatigue" | Remove enemies from a connector room (`removeIds`) to carve a `6–8m` breather, or switch optional skirmishers to `branch: "optional"`. |
| "Unfair doorway ambush (unintentional)" | Move enemies `>= 2.5m` back from door via `upsertEnemies` and place waist-high cover (`solid: true`, height `1.2–1.4m`). |
| "Side branch feels pointless" | Add genre-appropriate payoff: `loot`/`interaction` (ARPG/Extraction), unlockable return shortcut door + `links[]` (Metroidvania/Stealth), or `openEdges` vista + landmark (Narrative/Open-World). |
| "Corridor/arena feels tight in 3D Walkthrough" | Identify the obstruction first: widen the actual passage, adjust the door opening or move the actual underside of a roof/slab. Raising `wallHeight` alone does not raise headroom. Prior examples (3 m corridor, 2.2 m door width, 2.6 m overhead clearance, 10 m arena short side) are options, not universal minima. See [section and enclosure checks](architectural-validation.md#roof-and-enclosure-review). |
| "Stealth patrol feels unreadable or impossible" | Adjust `enemy.facing` / `sightRange`, add a `solid: true` cover pocket (`height >= 1.5m`) for hiding, or add an `interact -> move_npc` distraction switch! |
| "Heuristic warning is actually intentional" | Pass `acceptedHeuristics: [{ code, rationale }]` in `apply_patch` instead of warping the level! |
