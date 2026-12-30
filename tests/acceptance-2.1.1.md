# Acceptance Record — 2.1.1 Story–Curve Linkage & Unified Tags

Date: 2026-12-31

## Automated (headless, no desktop/focus interference)
- All 8 repository test suites passed (`spatial`, `nextgen`, `brain-and-routing`, `editor`, `refactor-acceptance`, `pacing-unified`, `visual-export-integrity`, and `browser-acceptance` with `LW_BROWSER_CHANNEL=msedge`), including new assertions in `tests/pacing-unified.cjs` for:
  - `applyAiPatch` stamping `emotionTag` on new `storyNodes` and curve `emotionNodes` matching by the exact `tag` string with non-zero gentle peak;
  - bottom `#ngStoryStrip` click moving curve cursor (`state.paceCursor.s` == `nodeMarkers[].t`), setting `state.pacePinnedNodeId`, highlight band and 2D map dot (`#wbPaceCursor` dot `cx/cy` == node `x/-z`);
  - reverse click on curve badge syncing `.ng-pill.active` on bottom strip.
- Real `starfall-hollow-1230` read-only verification in headless Playwright:
  - All 10 bottom story pills have matching curve badges and linked `emotionNodes` tags; clicking each of the 10 synchronizes curve cursor, highlight span, active badge, active bottom pill, and 2D map circle position.
  - Hovering curve then leaving restores the pinned story node cursor; toggling `时间曲线`/`节拍分段` preserves pin & cursor; clicking blank chart clears pin.
  - Gentle narrative micro-beats appear on real map: e.g. `#1 沿红围巾的线索进洞` ~1.9–2.3/10 at ~3–4s and `查看小满的围巾` ~2.6/10 at ~10–12s (non-zero gentle swells), combat/Boss peaks unchanged in relative hierarchy.
- Tag unification through Agent write tools (simulated host storage):
  - `create_or_update_map` and `apply_patch` (adding a new storyNode at a specific position) persist `emotionTag` with correct `role` and deterministic `tag` (`emotion:<id>`).
  - Story review `pending` statuses are not invalidated by tag stamping; `ViewerPacing` `emotionNodes` resolves every `storyNode.emotionTag.tag` with non-zero gentle intensity.
- `plugin/sync_manual_bundle.cjs --check` parity `true`.

## Notes / honest limits
- For story beats placed immediately after high-arousal fights, instantaneous curve `I` can still carry residual decay from the preceding segment (Booth memory); cursor on `narrative` nodes targets the local arch crest of the node span rather than the segment edge.
- `syncStoryEmotionTags` does not invent storyNodes for rooms lacking them; stories placed by Agent/generator must be authored as `storyNodes` (prompts & manuals instruct this), while bare non-combat `interact` rules still create gentle curve micro-bumps.
