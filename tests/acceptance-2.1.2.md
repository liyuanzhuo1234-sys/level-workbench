# Acceptance Record — 2.1.2 Heatmap Binding, Causal Prereqs, Optional Exclusion & Fixed Heat Scale

Date: 2026-12-31

## Reproduced root causes (verified before fixing)
1. Two touching terrain patches both `layer: 0` keyed `l0:<surfaceId>` separately, while enemy source matched first `li` with `layer===0` and searched ±2 cells only on that `li` -> enemy deep on patch 2 had `seedIdx = -1` (heat 0), though computing patch 2 alone worked. With `surfaceIds=[bridge]`, ground layers were skipped and under-bridge enemy fell through to bridge `li`, seeding bridge cells overhead.
2. Topological sort looked up prerequisite enemies via `candidateSpawn` only -> initial deployed enemy groups absent -> no edge from initial wave 1 beat to wave 2 beat, so `ready.sort(by route s)` placed entrance-near wave 2 before far wave 1.
3. `initEnemies` did not filter `branch` or route distance -> optional enemy 90m from main route produced a main curve combat stage.
4. `heatField` colored by `value / res.max` (per-field auto max) and had no wave enemy-set selector.

## Automated verification (all headless, no user desktop input)
- All 8 repository suites pass (`spatial`, `nextgen`, `brain-and-routing`, `editor`, `refactor-acceptance`, `pacing-unified`, `visual-export-integrity`, `browser-acceptance` with `LW_BROWSER_CHANNEL=msedge`).
- New permanent regression assertions in `tests/pacing-unified.cjs`:
  - Touching patches A & B (`layer: 0`), enemy only on B: heat > 0 on B and spreads along grid onto A near seam.
  - Bridge-only `surfaceIds: ['bridge']` with under-bridge enemy: all heat values ≤ 0.01; adding bridge enemy produces heat; ground-only filter heats ground from ground enemy.
  - Far initial wave (`init1, init2` at z=80) `kill_all` prerequisite for wave `w2a` at entrance (z=10), `clear_room` prerequisite for `w3a`: `t1 < t2 < t3` and array index order matches causal order; `storyNode.prereqs` also covered.
  - Optional enemy (`branch: 'optional'`) and untagged enemy on optional route 90m away excluded from main curve (`excludedOptionalCount >= 2`), main enemies retained.
  - Wave-specific heat via `enemyIds` and `stageId` localizes heat to chosen wave's position and not other waves'.
  - Browser: `#heatWaveSelect` switches `opening` -> specific wave -> `follow`, rendered heat overlay image href changes when wave changes, heat legend states fixed scale (`固定`); `heatField` uses fixed `value / 10` scale (`max = 10`, `scaleFixed: true`).

## Notes / scope
- Main curve excludes optional/off-route enemies by default; spatial heatmap default `热力：跟随选中节点` / `开局部署` remains a spatial map field (explicit `全部敌人` available in dropdown).
- True circular dependencies in user-authored trigger data fall back to route-order placement for unresolvable nodes and set `causalCycleFallback: true` in `pacingSummary` so callers can flag data cycles honestly.
