# Craft Module: Spatial Composition & Architecture

Load when shaping memorable room proportions, multi-floor weaving, compression-and-release thresholds, and 3D silhouettes.

## 1. Break the "Grid of Identical Boxes" Trap
Monotonous rectangular rooms feel lifeless even with valid metrics. Differentiate spaces deliberately along 4 axes:
- **Plan silhouette**: mix rectangles with L-shapes, T-junctions, octagons/chamfered halls, courtyards (`wallHeight: 0`), and split-level balconies (`openEdges`).
- **Proportion ratio**: contrast narrow linear corridors (`1:4` aspect) against intimate square chambers (`1:1`), sweeping transverse galleries (`3:1`), and grand radial hubs.
- **Vertical volume**: vary the actual underside of a roof or upper slab across connected spaces. A 2.6 m tunnel can open into a 7 m atrium; changing only the perimeter `wallHeight` changes the wall, not the clear height. These are illustrative contrasts, not thresholds.
- **Enclosure vs. openness**: alternate solid-walled rooms with open-air yards, colonnades, or multi-floor overlooks.

## 2. Compression & Release (Architectural Pacing)
Borrowed from classical architecture (Christopher Totten, *An Architectural Approach to Level Design*):
- **Compress** before a reveal: for example, narrow the corridor (2.2–2.6 m), lower the real lintel/roof while keeping player clearance, or bend the passage so the next hall stays hidden until the threshold.
- **Release** at the threshold: a 12 m-wide hall with 6 m of actual overhead clearance, or an unroofed yard with a framed landmark, can release the tension. These are alternatives; removing a perimeter wall alone does not open the sky. An altar or hero prop is an artistic role, not a new simulation type.

## 3. Foreground / Midground / Background Layering
At the player's resolved eye height (often 1.65 m), compose depth in three illustrative bands:
- **Foreground (`1–4m`)**: doorway frame, flanking pillars, or low waist cover grounding the player's scale.
- **Midground (`5–14m`)**: the active gameplay space (patrol lane, cover cluster, puzzle mechanism, or staircase).
- **Background (`15m+`)**: distant elevated goal, `2F` `openEdges` gallery, locked vault gate, or towering silhouette anchoring long-term orientation.

## 4. Multi-Floor Spatial Weaving
- Avoid "pancake stacks" where `1F` and `2F` are isolated boxes connected only by a hidden corner stairwell.
- Carve visual overlap using `openEdges` on `2F` overlooking a double-height `1F` atrium so players can see below/above, spot enemies or switches across floors, and build a unified 3D mental map.
- Set the stair's low-end direction deliberately (the four cardinal directions **and** their 45° intermediates are supported). Check both landings; 1.5 m is a design target, not a guarantee for every player or carried object. Prefer a railing to an unguarded open edge when the overlook is a protected route.

## Circulation and thresholds

Start with a sentence describing what the player should **do, see, and understand next**. Then choose the architectural device. For example, “recognize the destination before finding a way there” could use a window onto a court, a stair landing or a gap between columns. These are not interchangeable: glass blocks passage, the landing changes elevation, and an open bay may admit the player. Pick the device that preserves the intended route. This is a game design decision, not a request for new mechanics.

In plan, name the approach, threshold, decision point, destination and way back. Mark adjacencies as **must connect**, **may see but not reach**, or **should be separate**. Group service spaces away from a quiet public focus; let a corridor be a place for a turn, pause or reveal instead of leftover width. At an indoor/outdoor transition decide separately where shelter ends and where movement changes. In section, pair each preview of the next floor with a real way to reach it, unless its inaccessibility is intentional and legible.

Use a central volume when the goal is reunion/orientation; use a linear sequence when order matters; use branches or a loop when choices and return matter. Test by walking the approach in reverse. At facade scale, repeated bays or column spacing set rhythm; a wider opening at the important threshold can break it. Compare the mass to a familiar door or player, articulate the corner/recess and distinguish light or texture **intent** from supported geometry. Avoid detail that competes with the next player decision. Fold this into the existing genre, visual-guidance, nonlinear-design and pacing choices, not a second recipe. [Sources 4 and 8](../references/architectural-sources.md).
