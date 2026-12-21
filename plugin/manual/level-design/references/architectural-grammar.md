# Architectural grammar for a playable whitebox

Read the section named by the task. The field contract is [spec-and-patch §4b](spec-and-patch.md#4b-architecture-indoor--outdoor-roofs-wall-types-doors--windows). Terms below describe design intent, not additional JSON keys. A = implementation constraint; B = design principle; C = optional design move; D = real-world reference only. Only the existing validator decides its own errors/warnings.

## Spatial ontology

Start with the inhabited **volume**, not the wall mesh. What is underfoot, at the sides and overhead? What can a player **see** versus **reach**? For every new room choose `spaceType` and `roofCoverage` independently. Use a footprint for the floor, edge treatments for the perimeter, doors/windows in eligible walls and a roof object or real upper slab for overhead. A polygon can be an outdoor activity area without a perimeter wall. Use can change at an invisible threshold; the spatial-science idea of a boundary need not mean a collider.

| Design term | Decide from the evidence, not the name |
|---|---|
| Interior / exterior / semi-outdoor | Enclosed occupied volume / exposed ground / a transition that shelters or encloses only some sides. Declare the role with `spaceType` and the top independently with `roofCoverage`. A covered arcade can be open-sided; a walled yard can see the sky. |
| Atrium / light well / courtyard | An atrium organizes adjoining floors around a shared volume; it can have a roof. A light well is a vertical void bringing sky/light into the plan and need not be a circulation hub or even accessible. A courtyard is an outdoor room defined by buildings or edges; decide how it is entered. A gallery roof or bridge may cover part without closing the whole. |
| Corridor / porch | A corridor connects destinations; it need not be narrow or windowless. A porch mediates approach and entry: shelter the footprint actually used, leave appropriate sides open, and frame the next threshold. |
| Balcony / viewing deck / gallery | Occupied ledge, destination for looking, or route around a void. Provide an actual floor, access/return and a deliberate outer edge. Do not use the visual openness of a railing as a passage. |
| Basement / double-height hall | A basement is below a reference level, not necessarily low, dark or roofed. A double-height room is a continuous void: place upper floors at the sides, not a second polygon spanning the void. Check the section. |

For a new room write its use, approach, side treatment, top and a sight/pass relationship. Then encode only supported pieces: floor and room footprint → perimeter/edges → door or window in a wall → roof footprint or actual upper slab. The name never generates these relations. For instance, keep a sky shaft empty above a court; place the walkway footprint *beside* it and put a railing on the walkway's own edge. [Origins and limits: 1, 4, 6, 9](architectural-sources.md).

## Walls and boundaries

First distinguish **room perimeter**, **one exceptional side**, and **freestanding partition**. Change the room's `wallHeight` for all default sides, one `edgeOverrides` entry for a single side, or `objects[kind="wall"]` with `wallType`, `height` and `baseHeight` for an independent wall. Do not change the storey or all walls to lower a single parapet. Read the existing polygon, selected ID and (for a shared edge) the neighbour before patching. Preserve other override entries when replacing the array; preserve legacy `openEdges` outside the edit.

- **Wall** encloses or partitions. **Low wall** is solid across its face (a half wall or a shorter parapet uses the same type with different heights). **Railing** marks the edge with posts and rails so the player can visually read what is beyond. **Open** supplies no edge barrier of its own; the neighbour or an independent object can still block it. Do not encode a railing by shortening a solid wall.
- Resolution: per-edge exception first; otherwise a legacy open edge is open; otherwise room default (zero removes that room's perimeter), then storey height when unspecified. A neighbouring room's stronger shared run can still prevail. Inspect the resolved run rather than stacking duplicate walls. In low-wall previews a tall wall may *look* unchanged; check actual height in Walk or export.
- A column is a discrete vertical element, not a wall; the built-ins use `kind:"column"`. Leave playable width between columns. A beam spans between supports; a lintel spans an opening; an arch redirects loads around an opening in real building design (D). A rectangular lintel is not a curved arch or a structural analysis. Describe beam/arch/vault intent and, where useful, use existing whitebox masses as a **clearly labelled approximation**. Do not invent parametric arch or beam types. [Origins: 2, 3, 8](architectural-sources.md).
- A visually solid edge alone is not proof of impassability at every height. In particular, the Walk perimeter blocker skips runs at or below 0.4 m; do not promise that a low sill will stop a player or that every analysis path models that exception. Check the actual route if it matters.

## Doors and windows

Decide whether the threshold must admit a body, permit a view while stopping a body, or do neither. A door has a passable opening when open and retains the existing interactive door logic. A window is a **static band cut from a real room wall**, not a door, a decorative rectangle or a hole in the navigation graph.

1. Read the actual floor, host wall segment and resolved height. Choose a solid room boundary (`wall` or `low_wall`); an open edge, railing or independent wall object is not a window host. Both endpoints must lie along the host span and leave room for the jambs. Exclude existing doors/windows at that span. Door openings take precedence in geometry.
2. Door: use `doors[]` and its existing width/height/state. Default clear height is 2.4 m, capped by host wall height. The side frames and lintel express the opening; don't insert a blocking wall behind an open door. Window: use `windows[]`; sill is relative to the floor, head = `sillHeight + height`. Keep the band within the host. The lower wall, glazed opening/frame and wall above are derived. Optional frame/glass colors affect appearance, not physics.
3. A new window may use absolute `points`, or `onEdge`/`between` with `at` and width; inspect the expanded result and `upsertWindows` only for this task. Example: a 0.9 m sill and 1.2 m opening give a 2.1 m head, not a 1.2 m head. Compare it to the *local* wall, not the tallest wall on that floor. For a request targeting an independent wall, explain the unsupported host and offer a valid perimeter span rather than silently converting the map.

At eye height a player may see a destination across glass but cannot cross it. Do not infer enemy LOS, daylight simulation or a new passage from visible glazing. [Origins: 2–4](architectural-sources.md).

## Roofs and floors

Floor = support underfoot; a slab above can be another room's floor **and** this room's top. Roof = actual overhead footprint; ceiling = inner overhead surface or declared clear height. A canopy is a limited roof footprint sheltering part of an approach/deck, not a full room roof. Use `objects[kind="roof"]` with `points`, `floorId`, `baseHeight` and thickness `height`, or rely on the existing upper slab. Do not add both for the same surface. World roof underside = its floor elevation + baseHeight. Compare with the *occupied* floor elevation for clear height. Neither `roofCoverage` nor `ceilingHeight` creates any surface.

Trace the envelope in section: ground → edge/wall → roof/slab → opposite edge. At a porch the top continues past an open side; at a sky court it stops at the perimeter; in a mezzanine it covers the strip underneath, not the entire hall. Keep stair/ladder wells and their landings clear; an explicit roof object can cap a floor opening. A glass-roofed atrium in real life is **covered**, not open: use available roof geometry, and record unrepresented transparent or curved construction as design intent. Edit-mode translucency is not a sky opening or a roof-material feature. [Origins: 1–3, 6, 9](architectural-sources.md).

## Vertical relationships and scale

Read `floors[].elevation` as the world datum; `floors[].height` supplies the default full wall, not the actual height of every room nor proof of a slab. For two levels subtract their elevations. Read the local wall/edge and overhead geometry separately. Model circulation around the void, a real vertical connector with unobstructed mouths, and protection on exposed occupied edges. A bridge proposal needs supported walkable geometry and actual exits at both ends; a drawn route line provides neither.

Use metres and the map's resolved `meta.player`. For a straight approach compare free width, *after* columns and frames, to twice the capsule radius plus movement margin; compare clearance under the lintel/slab to player height. Check turns and carried-object envelopes separately. Place a sill relative to actual eye height for a view; guard height is not proof of vaultability. Corridor width, stair rise/run and landing area follow the use, player movement and stair footprint between actual floors, not copied code dimensions. Walk both approaches; measure jump/climb only if part of the intent. Do not assume a staircase instantaneously connects each floor it passes.

Examples, not building codes: for a 0.35 m radius, 0.70 m is only the bare diameter, **not** a recommended doorway; with 1.8 m player height a 1.6 m overhead obstruction is not fixed by labelling the room tall. A taller nave reads as tall only if the roof/upper slab leaves the intended clear volume. [Scale, drawing and form sources: 2, 6–8](architectural-sources.md).
