# Architectural review: evidence before correction

Use the existing [critic](design-critic.md) and [review/playtest](review-and-playtest.md); this is an architectural lens, not a replacement validator. Consult the [field contract](spec-and-patch.md) for accepted inputs. Never rewrite the map to match a photograph or a real construction code.

## Whole-building review

Identify the intent and revision first. Follow **one player route** from arrival through the main destination to the return. Refer to floor and entity IDs. Read resolved fields and actual geometry rather than interpreting editing opacity or room names. Review the same features three ways (a method from the [City Tech drawing exercises](architectural-sources.md), not three new editor modes):

| Question | Evidence to inspect | A discriminating counterexample |
|---|---|---|
| **Plan:** Which spaces adjoin, what is visible, where can the player pass? | Room polygons, resolved perimeter runs, door/window spans, entrances, route branches and actual clear width. Trace the route in both directions. | A visible courtyard on the other side of glass is not a traversable shortcut. A route polyline through a wall is not a door. |
| **Section:** What supports the feet, what covers the head, what remains a void? | At the *same* plan coordinate record floor elevations, occupied polygon, underside of roof/upper slab, landing headroom and protected edges. Include the void centre *and* the gallery strip. | An upper polygon covering the whole hall silently closes a proposed light well. A high wall beside a hall does not give it a ceiling. |
| **Elevation:** Do the openings and divisions read on the actual facade? | Compare aligned wall spans, sill/head/lintel, columns and roof line to the plan IDs and section datums. Check from the intended player's eye level using Walk, not just the low-wall overview. | A neat rhythm in elevation is not evidence of an opening when the window is hosted on a railing. A deliberate break can reveal the entrance. |

Report each finding as **entity + intent + observable evidence + disposition + smallest next action**. Distinguish (1) **must fix**: schema/geometry failure or a demonstrable failure of the promised use, e.g. the intended window has no host or the only promised route has no connector; state whether the engine actually reported an *error*, a *warning*, or neither. (2) **Consider**: viable level but a confusing entry, poor view or unnecessary repeated bay; offer a reversible choice. (3) **Accept with rationale**: supported intentional exception (ruined nave under open sky, open parapet break for a bridge, asymmetric courtyard). Do not “repair” it solely for being unusual. Unknown visibility, clearance or gameplay remains **not verified** until measured/played; never upgrade a warning to a schema error. A schema pass does not certify design quality or real building safety.

## Roof and enclosure review

Read the target room and its declared space role, roof coverage and optional clear height. Compare its occupied footprint against active roof objects and **all** actual higher-room slabs above it, using their elevations, not their names or floor ordering. Inspect the area under a bridge, the centre and one edge separately. A roof at a higher storey can serve the lower room; a canopy over a margin does not make the whole yard indoors. Check mouths of stairs/ladders against separate overhead objects. Use `validate_and_analyze` for warnings, and inspect actual geometry for narrow wells, voids and overlaps.

The coverage measurement samples the footprint; thresholds in the validator are tolerances, **not** definitions of indoor/outdoor or exact proof that a region sees sky. The existing implementation warns for declared `covered` below 60% sampled cover, `partial` below 1%, and `open` above 50%; overlapping elevations and tiny holes merit a section check even with no warning. Declared ceiling height does not create or move an obstruction. A claimed ordinary covered interior with no overhead surface fails its **design intent**; a deliberately roofless ruin is a different intent. Report the discrepancy before proposing a local roof or amended declaration. Do not change storeys, player physics or unrelated rooms to silence a warning.

## Opening review

For a single opening read only the relevant wall/window spec and the current span. Check floor, eligible host, endpoints, neighbouring doors, sill + opening height and use at eye level. Is a glass pane expected to show the next space or a door expected to reach it? Inspect a closed and an open door if access matters; inspect the real pane in Walk (a high window can be only a blue mark in the editing section). No line of sight, enemy detection or passability test is replaced by this visual check.

Examples: `window-height` on a nonpositive height is a schema **error**. `window-off-wall` or `window-too-tall` is a **warning**; fix the intended window's host or vertical band instead of making every wall taller. Two rooms on a shared edge are not themselves evidence of two facade walls. An intentionally solid display niche is not an invalid window: describe it as a niche rather than writing a fabricated window field.
