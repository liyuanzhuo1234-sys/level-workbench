# Licenses, Attribution & Knowledge Sources

Required Notice: Copyright 2026 关卡形态要乐奈 (lchm2th@foxmail.com)

Original project by 关卡形态要乐奈: [BlockoutBench](https://github.com/BlockoutBench/BlockoutBench). See [upstream terms](BlockoutBench/LICENSE.md), [third-party notices](BlockoutBench/THIRD_PARTY_NOTICES.md) and [modifications](CHANGELOG.md).

## 1. Level Workbench Plugin (v1.0.0–v1.5.11)
Cindy plugin adapter, 2D/3D gameplay prototyping mechanics (3-mode pressure plates, movable push/carry/stackable crates, configurable climbing, disabled-by-default 60Hz jumping & measurement), dynamic capability reachability analyzer, 3-tier diagnostics, 3-mode Design Critic, semantic Skill Router, and built-in maps (`mechanics-gauntlet`, `metrics-gym`).

## 2. Upstream BlockoutBench Core
Core `AI_MAP_SPEC v1`, 63-rule schema validator (`map-validate.js` / `tools/validate_ai_map.py`), 2D/3D workbench viewer, wall-occluded pacing, and relative-layout benchmark derive from BlockoutBench:
- Code: [PolyForm Noncommercial License 1.0.0](BlockoutBench/LICENSES/PolyForm-Noncommercial-1.0.0.md).
- Docs & sample maps (`showcase`, `ai-sample`, `sample-multifloor`, `sample-mechanisms`): CC BY-NC 4.0.

## 3. Upstream Awesome Gamedev Agent Skills (Apache-2.0)
- Repository: `https://github.com/gamedev-skills/awesome-gamedev-agent-skills`
- Website: `https://gamedev-skills.github.io/awesome-gamedev-agent-skills/`
- Pinned Commit: `523eb36dee00ab9c4c1d7a5eff1406e49ea5bc10` (`2026-12-04`)
- License: Apache License 2.0 — verbatim copies preserved in `external-skills/LICENSE` and `external-skills/NOTICE`.
- All 79 upstream `SKILL.md` files, references, scripts, router, and templates are preserved verbatim in `external-skills/upstream-skills-archive.json` (and untouched directory layout in `BlockoutBench/external-skills/awesome-gamedev-agent-skills/`). Level Workbench adaptations live separately under `manual/level-design/`.

## 4. Bundled Third-Party Runtime
- `vendor/three.min.js` — Three.js (MIT License).
