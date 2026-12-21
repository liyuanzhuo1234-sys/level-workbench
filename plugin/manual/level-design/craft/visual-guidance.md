# Craft Module: Visual Guidance & Affordances (Guidance Without Walls)

Load when solving navigation confusion, designing organic wayfinding, or reducing dependence on minimaps and floating quest markers.

## 1. The Core Principle: Pull, Don't Push
Invisible walls and locked dummy doors *push* players away and feel artificial. Strong level design *pulls* the player's eye toward the intended destination using architecture, contrast, and framing.

## 2. The 5 Spatial Guidance Tools (Mapped to `AI_MAP_SPEC v1`)
1. **Landmarks / Weenies (Long-Range Anchors)**:
   - Place a distinct vertical object (`height: 4–12m`, contrasting color) visible from multiple rooms or over `wallHeight: 0` / `openEdges` walls.
   - Make the silhouette asymmetric so players instantly know which side of the landmark they are approaching from.
2. **Leading Lines (`kind: "floor-inlay"`)**:
   - Draw carpets, power cables, rail tracks, or stonework axes (`solid: false`, `height: 0.025`) along floors pointing directly into doorways, stairs, or from a switch (`interaction`) to the `door`/`gate` it controls!
3. **Portal Framing & Sightline Alignment**:
   - Offset or align doorways deliberately: align a doorway axis with the next objective/staircase when you want effortless forward pull; stagger doors when you want to slow players down or conceal a reveal.
   - Frame upper-floor goals through `openEdges` balconies before the player finds the stairs up.
4. **Consistent Color & Shape Language**:
   - Establish one clear semantic palette per map (documented in `meta.kindLegend`): e.g., teal = interactive F-key switches, gold = loot/payoff, amber = trigger pads, crimson = hazards/enemies, muted neutral = architecture.
5. **Contrast & Negative Space**:
   - Clear a clean `2–3m` visual margin around key doors, switches, and staircases so important affordances pop out cleanly from wall clutter.

## 3. Distinguishing Critical Path vs. Optional Paths Visually
- **Primary path**: wider doorway (`2.4–3.0m`), central alignment, strong `floor-inlay` axis, direct sightline to landmark.
- **Optional / secret path**: narrower or off-axis doorway (`1.8–2.0m`), tucked behind a pillar, elevated via a side stair, or subtly hinted by a partial glimpse of a `loot` / `interaction` glint through an `openEdges` gap.

## 4. 3D Walkthrough Verification Test
Enter 3D Walkthrough (`1.65m` eye height), stop at every junction with more than 1 exit, and ask: *"Without reading room names, which exit draws my eye first—and is that the exit I want the player to notice first?"*
