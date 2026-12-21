# Craft Module: Environmental Storytelling

Load when embedding silent worldbuilding, spatial history, narrative clues, and emotional resonance directly into whitebox geometry.

## 1. Show What Happened Through Spatial Evidence (Not Exposition Walls)
Even in a grey/colored whitebox blockout, layout and prop arrangement tell stories before a single art asset is modeled:
- **Indexical Storytelling (Cause → Trace)**:
  - A barricaded doorway (`solid: true` crates stacked directly against a `closed` door) tells of a last stand without a word of dialogue.
  - A broken flank wall (`openEdges`) next to scattered cover and an enemy cluster reveals *how* attackers breached the compound.
  - A lone `loot` or `interaction` artifact sitting beside an isolated safe alcove implies a survivor's hideout.

## 2. Three Layers of Spatial Narrative in Whitebox
1. **Macro Architecture (Original Purpose)**: Why was this building built before the game's conflict? (Symmetrical temple nave, functional industrial warehouse loading bay, hospital ward wing). Give rooms authentic functional adjacency (loading dock → storage → office, not random disconnected boxes).
2. **Meso Disruption (What Changed)**: How did disaster, war, or faction takeover warp the original layout? (Collapsed stair forcing a detour through `B1`, fortified sandbag `cover` lines facing the main gate, sealed quarantine `gate` dividing the wing).
3. **Micro Vignettes (Human Scale)**: Small prop clusters (`bench`, `table`, `altar`, `interaction` terminal) paired with concise `room.beat`, `object.note`, or playable `show_message` inspect triggers (`F` key).

## 3. Functional Authenticity Improves Gameplay Readability
- When rooms reflect plausible real-world or lore functions (guardroom overlooks main gate; generator room powers the security door via `floor-inlay` cables; vault sits behind layered checkpoints), players **intuitively predict** where switches, keys, and shortcuts live!
- Use `meta.kindLegend` to define semantic prop archetypes (e.g., `"barricade"`, `"generator"`, `"shrine"`, `"evidence"`) so 2D labels and 3D inspection immediately communicate story roles.

## 4. Authoring Playable Micro-Story Beats
- Attach `kind: "interaction"` (`F` key) + `events[]` `show_message` to 1–3 key environmental focal points so playtesters in 3D Walkthrough can walk up, inspect a vignette, and feel the narrative rhythm alongside spatial traversal.
- Place optional lore vignettes in quiet alcoves or vista overlooks (`branchPayoffTypes: ["lore", "vista"]`) to reward attentive explorers without needing combat or loot.
