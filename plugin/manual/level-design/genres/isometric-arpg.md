# Genre Playbook: Isometric ARPG Levels & Encounters

Load when designing Diablo-style top-down / oblique isometric Action-RPG levels, wilderness valleys, cavern dungeons, hack-and-slash arenas, monster families, or overhead quest flows. Keep distinct from Souls-like third/first-person duel layouts (`genres/arpg.md`).

## 1. Provenance & Evidence Scope
- **Primary full-text studied**:
  - Blizzard *Diablo IV Quarterly Update — February 2020* (`Candace Thomas`, Monster Families & Archetypes; `Angela Del Priore`, Isometric UI & Bottom-Screen Visibility).
  - Blizzard *Diablo IV Quarterly Update — March 2022* (`Brian Fletcher`, `Chaz Head`, `Ben Hutchings`, Fixed-Camera Framing, Tile-Sets, Culture Kits, Tile-Set Transition Scenes).
  - Blizzard *Diablo IV Quarterly Update — December 2021* (`Daniel Briggs`, Gameplay-First VFX Hierarchy & Animated Payloads).
  - *Dungeon Architect Docs — How It Works* (Flow Graph → Layout → Markers → Theme separation, deterministic seeds).
- **Abstract / secondary-summary scope (explicitly NOT claimed as full video/paper read)**:
  - Ed Hanes, *Diablo Dungeon Design* (YouTube talk metadata & public structural summary: cardinal tiles, spine + branches, gizmo density pacing).
  - Harrison Pink, *GDC 2024: The View from Above: Designing Compelling Quests for Diablo IV* (official GDC Vault abstract & metadata: emotional storytelling from a high overhead camera).
  - R. van der Linden, R. Lopes, R. Bidarra, *Designing Procedurally Generated Levels* (AAAI AIIDE-13 / IDP13 abstract & citation: gameplay-action-graph constraints driving layout before geometry).

## 2. Camera Geometry & Screen Visibility Budget
- **Oblique camera framing**: Configure `meta.camera = { defaultPlayMode: "isometric_arpg", isometric: { pitchDeg: 48–56, yawDeg: 40–45, distance: 16–22, projection: "perspective"|"orthographic", fov: 36–40, occlusionFade: true, roofCutaway: true } }`.
- **Asymmetric screen sightline**: An oblique camera sees farther "up-screen" (north-east/north-west depending on `yawDeg`) than "down-screen". Place long-range ambush threats, landmarks, and primary path reveals along the upper half of the camera axis rather than directly at the bottom edge of the screen.
- **Foreground clarity**: Use `roofCutaway: true` and `occlusionFade: true` as purely visual presentation policies—never delete collision walls or alter AI line-of-sight just to make the camera clear.

## 3. Action-Graph-First Topology (Not Rectangular Templates)
- Decide **player beats, pacing, terrain slope, sightlines, and objective dependencies first**, then generate organic terrain or hybrid architecture.
- **Match structure to user intent (Heuristic, never forced)**:
  - *Linear narrative stage*: single critical spine with dramatic compression/release and set-piece encounters; do NOT invent fake side branches just to satisfy a checklist.
  - *Exploration / Dungeon run*: main spine + 1–2 meaningful optional alcoves/loops (`routes[].kind: "optional"`, explicit `payoff`) + landmark vista before climax.
  - *Tile-set / Biome transition*: connect contrasting zones (e.g. hillside forest → stone courtyard → indoor sanctum, or dry crypt → flooded cavern) via a memorable threshold or bridge.
- **Space metrics (Heuristics)**:
  - Travel corridors / cave passages: `>= 3.6–5.0m` wide so dodge rolls and pack kiting remain fluid (tight `2.6m` bottlenecks only for intentional choke pressure).
  - Skirmish clearings / chambers: `>= 10–14m` across (`>= 3×` `meta.combat.dodgeDistance`).
  - Boss arenas: `>= 14–18m` across with clean outer perimeter for kiting telegraphed AoEs.

## 4. Monster Families & Encounter Synergy
Derived from Diablo IV's monster-family philosophy, compose packs by **functional combat roles** rather than identical HP sponges:
- **Swarmer (`archetype: "swarmer"`)**: fast, lower HP, pressures player movement and rewards sweeping AoE slashes.
- **Melee Shield / Guard (`archetype: "melee"`)**: holds frontage, protects ranged backline, forces flanking or repositioning.
- **Ranged / Caster (`archetype: "ranged"`)**: attacks from `8–10m` with clear ground telegraph; creates a positional dilemma with frontline guards.
- **Bruiser (`archetype: "bruiser"`)**: high HP, slow windup (`telegraphSec: 0.9–1.1s`), heavy AoE (`aoeRadius: 2.6–3.4m`) that punishes standing still.
- **Boss (`tier: "boss"`, `archetype: "boss"`)**: multi-phase encounter wired via unified `events[]` (`triggerType: "boss_phase"`, `hpPercent: 50` → `spawn_npc`/`spawn_wave` + `set_vfx` + `show_message`).

## 5. Mapping to `AI_MAP_SPEC` & Unified Runtime
- **Objects vs. VFX (Hard Boundary)**: Boulders/rocks on walkable ground, tree trunks, pillars, carts, clue props (scarves, relics, letters) and interactables are **`objects[]`** (`kind: "cover"` with `solid: true` for blockers; `kind: "interaction"` + `interact` event for clues), with `object.visual` supplying their rock/tree/scarf art shape while `points`/`height` drive real collision and 2D editing. Only fire, meteors, smoke, fog, magic circles, particles and unreachable backdrop rocks go in `vfx[]` / `art[]`. Never make a clue prop out of plain colored boxes or `art` — it must be clickable by name and trigger-ready.
- Configure `meta.camera` + `meta.combat` (`enabled: true`, `attackDamage`, `attackRange`, `dodgeDistance`, `dodgeInvulnSec`).
- Author enemies on either `rooms[]` (`roomId`) OR freeform `terrain.surfaces[]` (`surfaceId`).
- Wire lock-in waves, boss phases, shrine triggers, and cutscenes through `events[]` / `links[]` (`enter_zone`, `interact`, `kill_all`, `boss_phase`, `node_enter`, `cutscene_end`)—never hardcode per-room scripts.

## 6. Hard Constraints vs. Design Heuristics
- **Hard Constraints (Tier 1)**: Every route and story node must land on walkable rooms or terrain (`slopeDeg <= maxSlopeDeg`); cliff/cave borders match collision; no orphaned event/cutscene/enemy IDs; boss phase & wave triggers validate cleanly.
- **Design Heuristics (Tier 2)**: Screen-upward reveal framing, mixed monster archetypes per encounter, dodge clearance `>= 3×` roll distance, breather pockets between peaks. Always subordinate to explicit user intent.

## 7. Critic & Playtest Verification
- Playtest in **both** `isometric_arpg` and `first_person` (`V` key) to confirm state continuity, roof cutaway readability, click-to-move terrain landing, and telegraphed attack fairness.
