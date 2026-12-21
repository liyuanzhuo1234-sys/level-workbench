# Craft Module: Gameplay Teaching & Onboarding

Load when introducing a new mechanic, enemy archetype, trigger system, or traversal skill cleanly without tutorial text popups.

## 1. The 4-Step Kishōtenketsu Teaching Loop
Classic Nintendo level craft (Koichi Hayashida) — ideal whenever a level debuts a new mechanic or enemy rule:
1. **Introduce (Ki — Safe Sandbox)**: Present the mechanic completely alone in a calm, forgiving room where failure is cheap or impossible (e.g., 1 `interaction` switch right next to 1 closed `door` connected by a `floor-inlay` line; or 1 lone `normal` enemy with ample space).
2. **Develop (Shō — Intentional Practice)**: Increase scale, distance, or add a second familiar element (e.g., 2 switches `require: "all"` across a room, or a pressure plate with `releaseReset: true` requiring a sprint/object).
3. **Twist (Ten — Spatial Recombination)**: Flip the spatial context—elevation (`2F` overlook), line-of-sight occlusion (`stealth_sight` + cover), timing (`delaySec`), or combining two taught mechanics in a surprising way.
4. **Test (Ketsu — Mastery Under Stakes)**: Deploy the mechanic inside the climax encounter or escape sequence where the player proves mastery under real pressure.

## 2. Silent Affordance Rules (Show Before Telling)
- **Single-variable clarity**: In the Introduce room, strip away competing threats and side doors so the player's attention naturally locks onto the new object.
- **Immediate visible feedback**: When teaching triggers (`interact`, `pressure_plate`, `capture_point`), position the target door/gate/NPC **inside the player's camera frame** at the moment of activation so cause-and-effect requires zero text explanation!
- **Safe failure boundary**: Never debut a lethal mechanic, instant-alarm stealth cone, or boss gimmick for the first time inside a high-stakes room where failure feels unfair.

## 3. Respecting Player Expertise (When to Compress Onboarding)
- **Early-game / Tutorial levels**: give each of the 4 steps its own distinct room.
- **Late-game / Skill-check / Horror cold-open levels**: you may intentionally compress Steps 1–2 into a single quick refresher beat or subvert expectations on purpose (document via `meta.designIntent.openingStyle`!).

## 4. Playtest Check in 3D Walkthrough
Walk through the Introduce room in 3D Walkthrough (`1.65m` eye height) pretending you don't know the map JSON: *"Without reading a prompt, can I figure out what to press or where to stand within 5 seconds?"*
