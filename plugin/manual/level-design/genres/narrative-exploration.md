# Genre Playbook: Narrative Exploration & Atmospheric Adventure

Load when designing walking simulators, story-driven exploration chapters, environmental storytelling vignettes, or calm/reflective zero-combat spaces.

## 1. Core Fantasy & Player Verbs
- Presence, curiosity, emotional resonance, piecing together history from physical space, quiet discovery, and letting architectural scale, light, and framing carry the narrative instead of exposition dumps.

## 2. Spatial Metrics & Topology Signature
- **Emotional Pacing Through Scale (Compression & Release)**:
  - Narrow intimate passages (`2.0–2.6m`, lower ceilings `2.6–3.0m`) create introspection, memory, or claustrophobia.
  - Sudden thresholds opening into tall vertical halls or `wallHeight: 0` / `openEdges` cliff vistas (`height: 6–10m`) deliver awe, relief, or revelation!
- **Threshold Story Framing**: position every doorway so the exact first frame visible upon stepping through reveals a **composed tableau** (an altar, fallen statue, overgrown courtyard, distant tower, or intimate prop cluster).
- **Curiosity Detours (Non-Material Payoffs)**: optional alcoves, balconies, and side rooms reward exploration with a **new perspective** on the main landmark, an environmental clue (`interaction` inspect point -> `show_message`), or a quiet vista—never force arbitrary loot chests!
- **Gentle Flow Without Invisible Walls**: guide movement subtly with `floor-inlay` paths, warm/cool room color progression, and water edges so exploration feels effortless and unhurried.

## 3. Pacing & Legitimate Heuristic Overrides (CRITICAL!)
Narrative exploration **legitimately overrides** combat-centric heuristics:
- `pacingProfile: "emotional_arc"`, `openingStyle: "atmosphere_hook"`, `combatFocus: "none_or_light"`, `combatCoverStyle: "none"`, `branchPayoffTypes: ["vista", "lore", "story_beat"]`.
- **Zero Enemies / Zero Combat**: `enemies: []` is completely valid! Evaluate pacing by **spatial scale shifts, threshold reveals, and narrative beats** (`room.beat`, `room.role`) instead of combat pressure.
- **No Loot Required**: side trails ending in a balcony vista (`openEdges`) or inspectable story artifact (`show_message`) are first-class payoffs.
- **Linear or Semi-Open Flow**: linear choreography is often *better* than loops when timing a specific emotional reveal.

## 4. Mapping to `AI_MAP_SPEC v1` & Playable 3D Events
- **Inspectable Story Artifacts**: `kind: "interaction"` (`F` key) -> `events[]` `show_message` displaying concise environmental clues or character reflections in 3D Walkthrough!
- **Walk-Through Story Beats**: `trigger-zone` (`enter_zone`) at dramatic thresholds -> `show_message` or `move_npc` (e.g., a guide/companion NPC walking ahead into the next courtyard!).
- **Architectural Transformation**: `interact` (`F` key) on a relic -> opens a massive `gate` revealing a sunlit `wallHeight: 0` courtyard vista!
- **Rich `room.beat` & `meta.designNotes`**: document the emotional arc of every room so both 2D review and 3D Walkthrough read like a storyboard.

## 5. Narrative Exploration Critic Checks
- Walking through in 3D Walkthrough (`1.65m` eye height), does every major doorway frame a compelling silhouette or vista instead of a blank wall?
- Do room proportions (width, ceiling height, enclosure vs. open sky) shift meaningfully to mirror the intended emotional arc?
- Can a player feel what happened in this place from spatial layout and props alone—even without reading any `show_message` text?
