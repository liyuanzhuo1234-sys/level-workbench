# Craft Module: Risk-Reward & Economy Placement

Load when placing optional branches, loot/caches, tactical vantage points, shortcuts, or extraction stakes.

## 1. Make Stakes Legible BEFORE Commitment
Great risk-reward requires an **informed choice**, not a blind gamble:
- Let players *glimpse* both the **Prize** (gold `loot`, unlocked shortcut gate, elevated `2F` vantage, story shrine) AND the **Cost/Danger** (patrolling guard cone, elite enemy silhouette, exposed crossing, alarm switch) from a safe doorway or `openEdges` peek before committing!

## 2. The 6 Types of Valid Payoffs (Never Assume Material Loot Only!)
Optional branches do NOT always need a treasure chest (`kind: "loot"`). Pick the payoff that fits your `Design Intent` (`branchPayoffTypes`):
1. **Material / Economy (`loot`)**: supplies, ammo, gear, high-value extraction items (ARPG, Extraction, Survival Horror).
2. **Spatial Shortcut (`shortcut`)**: one-way `closed` door unlocked from the branch side via `links[]`, cutting future traversal time in half (Metroidvania, ARPG, Horror).
3. **Tactical Advantage (`flank` / `vantage`)**: high-ground `2F` firing angle (`openEdges`) or rear flank behind an enemy's cover (FPS/TPS, Stealth, Extraction).
4. **Systemic Leverage (`interaction` / `intel`)**: fuse box shutting down an alarm, switch luring a guard away (`move_npc`), or perch revealing patrol routes (Stealth, Puzzle).
5. **Safety / Sanctuary (`safety`)**: lockable safe room, breather alcove, or alternate quiet escape exit (Horror, Extraction).
6. **Aesthetic / Narrative (`vista` / `lore` / `story_beat`)**: breathtaking skyline framing or environmental storytelling vignette (`show_message`) (Narrative Exploration, Open World).

## 3. Sizing Optional Challenge vs. Critical Path
- **Critical path**: comfortable ~70% of player capability (clear navigation, fair cover, reliable sightlines).
- **Optional risk branch**: push toward ~90–95% of capability (tighter flank timing, guarded elite, exposed crossing, or multi-step trigger), keeping detour travel compact so it rejoins the main loop smoothly without dead backtracking.

## 4. Risk-Reward Anti-Patterns to Catch in Critic Review
- **Unlegible trap**: player enters an innocent side room and gets ambushed with no telegraph and no escape loop.
- **Dead-end backtracking chore**: a 25m linear side tunnel with no return loop or shortcut back to the golden path.
- **Zero-risk jackpot**: placing the richest reward in a quiet corner with neither combat/stealth risk nor puzzle/navigation effort.
