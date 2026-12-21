# Craft Module: Combat Encounter Design

Load when authoring combat rooms, enemy compositions, cover geometry, flanking dynamics, waves, or boss encounters.

## 1. An Encounter Is a Spatial Problem, Not a Hitpoint Check
Every combat room should pose a distinct **positioning question** ("Do I rush the sniper on 2F or clear the melee rusher first?", "Do I hold the pillar or flank via the side door?") rather than repeating the same flat room with higher HP.

## 2. Enemy Role Synergy (The Combat Triangle)
Combine `enemyType` and `tier` (`normal`/`elite`/`boss`) so enemy behaviors interact spatially:
- **Anchor / Heavy (`elite`/`boss`)**: holds center or objective; forces player movement.
- **Flanker / Rusher (`normal`)**: flushes player out of static cover; creates urgency.
- **Ranged / Sniper / Support (`normal`/`elite`)**: punishes open-ground movement from backline or `2F` `openEdges` overlook; rewards flanking.
- Avoid placing 5 identical enemies in a single clump—stagger depth (`front / mid / back`) and lateral spread (`left / right`) to create dynamic target priority.

## 3. Cover Geometry & Engagement Shapes
- **Match cover to `Design Intent`**:
  - *Tactical Shooter / Stealth*: cover triangles (entry cover + left/right flank pockets + mid islands), waist height `1.1–1.3m` for crouching fire, full pillars `2.2m+` for hard breaks, spaced `4–7m` apart.
  - *ARPG Melee*: sparse pillars (`>= 4.5m` gaps) preserving generous dodge-roll arcs (`>= 3× rollDistance`).
  - *Bullet-Hell / Open Duel*: `combatCoverStyle: "minimal"` — intentional open floor where spacing & timing are the sole defense.
- **Anti-Doorway-Stalemate Rule**: if players can safely kill every enemy while standing backward in the entrance doorway, the arena fails! Fix by offsetting sightlines inside the room, placing ranged enemies behind angled cover, or adding a flanker / lock-in wave (`enter_zone -> close door` + `clear_room -> open`).

## 4. Choreography With Playable Triggers (`events[]`)
- **Two-Stage Escalation**: initial visible patrol + hidden flank wave (`initialHidden: true`, triggered via `enter_zone` or `kill` -> `spawn_npc` + `move_npc`) so the room shifts tactically mid-fight!
- **Environmental Advantage**: place a switch (`interact` `F` key) closing a flank shutter (`set_door: closed`) or opening a shortcut behind enemy lines (`set_object_state`).
- **Doorway Proximity**: keeping enemies `>= 2.5m` from doors avoids accidental unfair doorway hits—unless an explicit Horror/Ambush intent telegraphs a threshold scare!
