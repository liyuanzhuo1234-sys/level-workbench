# Genre Playbook: Open World & Zone Exploration

Load when designing open-air zones, camps/outposts, landmark-driven hubs, or sandbox exploration slices.

## 1. Core Fantasy & Player Verbs
- Self-directed curiosity, horizon reading, choosing approach angles (stealth/frontal/high-ground), discovering micro-stories, and natural navigation without staring at a minimap.

## 2. Spatial Metrics & Topology Signature
- **Weenies & Landmark Hierarchy**:
  - **Macro landmark (1)**: towering central silhouette (`height: 8–14m`, e.g., watchtower, monolith, ruined spire) visible from every outer approach.
  - **Meso POIs (2–4)**: distinct sub-zones around the macro landmark (gatehouse, camp, ravine, shrine), spaced `15–25m` apart in a whitebox vertical slice.
  - **Micro affordances**: `floor-inlay` dirt paths, campfires, ruined walls, and crates leading the eye organically.
- **Triangle of Interest**: from any arrival point, frame 1 primary objective + 1 secondary curiosity + 1 safe vantage point simultaneously without blocking walls (`wallHeight: 0` outdoor zones + low terrain walls/ruins).
- **360° Approach / Multi-Entry Outpost**: never force a single gate into an open-world camp; provide a front gate, a broken-wall gap (`openEdges`), and a high-ground rock/balcony overlook.

## 3. Pacing & Legitimate Heuristic Overrides
- `pacingProfile: "freeform_poi"`, `openingStyle: "vista_anchor"`, `branchPayoffTypes: ["vista", "lore", "loot", "vantage"]`.
- **Non-linear peak**: players may tackle POIs in any order—do NOT force a strict second-half golden-path climax or mandatory corridor breather.
- **Scenic / Lore Detours**: an overlook cliff or ruined campfire with zero loot is a great open-world payoff if it frames the macro landmark cleanly.

## 4. Mapping to `AI_MAP_SPEC v1` & Playable 3D Events
- Use `wallHeight: 0` on outdoor terrain rooms and sculpt ruined walls/cliffs as explicit `objects[]` (`solid: true`) or partial-enclosure rooms with `openEdges`.
- Place the arrival vantage point slightly higher (`2F` ridge at `+3–4m` elevation with `openEdges`) overlooking the `1F` camp/valley below so 3D Walkthrough immediately frames the vista!
- **Dynamic Camp Patrols**: `enter_zone` on the valley floor -> `move_npc` (`patrol: true`) between outer watchposts.
- **Camp Liberation / Signal Tower**: `interaction` at the central tower (`F` key) or `clear_room` -> `show_message` ("Outpost Claimed") + unlock supply vault!

## 5. Open-World Critic Checks
- Standing at the entry vista in 3D Walkthrough, can you spot the macro landmark and at least 2 distinct approach routes immediately?
- Does every POI have a distinct silhouette and reason to visit (vantage, story, combat challenge, or reward)?
- Are outdoor boundaries shaped naturally (water, cliffs, walls) rather than awkward boxy rectangles?
