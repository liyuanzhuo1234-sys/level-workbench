# Art / VFX Active Orchestration & Requirement Table Protocol

> **Scope**: Proactive procedural art, real-time VFX and real-time cutscene orchestration for Level Workbench. Governs `planArtVfxForBrief`, `composeArtVfxForMap` and `analyzeArtVfxCompleteness` (`window.WorkbenchArtVfxDirector` / `root.WorkbenchArtVfxDirector`).

## 1. Proactive Orchestration Principles

普通交互或过任务节点无需总加光圈。优先改变物件状态与场景。必要的瞬时反馈使用 loop:false 和 durationSec，ring_wave 默认单次。仅有明确持续用途的标记才允许循环，并在交互、离开或任务结束时显式关闭。战斗预警保留正确时长。

Designing a level means authoring **spatial atmosphere, gameplay feedback, narrative performance and visual guidance at the same time as terrain, enemies and routes** — never as an optional polish pass after greybox is declared "done".

1. **Bind to real events or world state, never random decoration particles.** Every gameplay- or story-triggered effect must be started and stopped by the same declarative mechanism the player actually triggers (`events[]` / `links[]` actions, `storyNodes[].onEnterActions` / `onCompleteActions`, NPC stay actions, or cutscene `vfx` / `signal` tracks).
2. **Start / End / Reset closed loop.**
   - *Start*: transient loop emitters that fire on an event MUST be authored with `active: false` (and revealed props with `visible: false`), otherwise they are already playing before the trigger happens. Open via `{ "type": "set_vfx", "targetId": "...", "active": true }`, `{ "type": "set_art_visible", "targetId": "...", "visible": true }` or a cutscene `vfx` track.
   - *End*: every loop VFX opened by an event needs an explicit OFF path — cutscene `vfx` track `endT` boundary (evaluated every frame as `startT <= t <= endT`, switching emitters off after `endT`), a final cutscene `signal` with `set_vfx { active: false }` and `onceOnSkip: true`, a `node_complete` action, or a `node_enter` rule for the next node (ideal for landmark guide beams: illuminate during leg A, turn off upon entering leg B).
   - *Reset*: `resetPlaytest()` re-initializes playtest and rebuilds VFX / Art runtimes from map `vfx[].active` / `art[].visible` defaults. Event actions never mutate the map JSON `active`/`visible` fields (runtime `setActive`/`setVisible` only touch live scene objects), so resetting playtest restores every initial state in both editor and standalone HTML.
3. **Four visual demand categories**:
   | Category key | Chinese label | Examples | Primary placeholder choice |
   |---|---|---|---|
   | `space_atmosphere` | 空间氛围 | 谷地雾气、飘落余烬/雪片/孢子、斜射光束、遗迹发光晶石 | `fog_patch` (opacity <= 0.3), low-saturation `embers`/`particles`, `crystal` with emissive + point light |
   | `gameplay_feedback` | 玩法反馈 | 机关启动、区域解锁、攻击/陷阱预警、目标状态变化 | `magic_circle`, `ring_wave`, plus native `damage_area` telegraph red ring for damaging warnings |
   | `story_performance` | 剧情表现 | NPC 施法、封印解除、环境变化、关键道具出现 | short `cutscene` (camera + `vfx` track + `subtitle` + `signal`), `set_art_visible` reveal of `crystal`/`altar` prop |
   | `visual_guidance` | 视觉引导 | 远景地标、目的地高空光柱、入口与可交互物辨识 | `beam_trail` vertical beam (`active:false` until node enter, turned off on next node enter), ground `magic_circle` |

## 2. Runtime Facts You Must Respect (Verified Against Renderer)

- **Plan coordinates are `[x, z, y]`**: `position[0] = plan x`, `position[1] = plan z`, `position[2] = height y`. In Three.js world space the runtime places art/VFX at `(x, y, -z)`. Camera track `pos` and `lookAt` also use `[x, z, y]`.
- **`groundSnap: true` alone does not re-sample ground in `buildArtItem` / `createVfxRuntime`**: both read `position[2]` directly. Always compute `y` from `WorkbenchTerrain.sampleSurfaceAt` or room/floor elevation and write it into `position[2]` alongside `groundSnap: true`.
- **`node.cutsceneId` is metadata, NOT an auto-play trigger**: in 3D `stepStoryNodes` it is only checked for `complete_cutscene` objectives. A cutscene plays on node entry only if `node.onEnterActions` contains `{ "type": "play_cutscene", "cutsceneId": "..." }` (or an event action plays it).
- **Static `vfx[]` kinds `telegraph` and `slash_arc` have no persistent emitter mesh in `createVfxRuntime`**: use `ring_wave` / `magic_circle` for persistent ground rings and the `damage_area` event action (`gl.vfxRuntime.spawnTelegraph`) for real expanding red combat telegraph rings. `damage_area` telegraphs stay visible even in Pure Whitebox mode.
- **Editor preview (`previewOnly: true`) skips `signal` tracks by design** so preview cannot mutate gameplay state. Therefore a previewable VFX cutscene MUST reference its effect in a `type: "vfx"` track (`t`, `endT`) in addition to using `signal` for committed gameplay actions. `entity_transform` and `light` tracks also execute during preview.

## 3. Custom Metadata Fields Contract

Custom metadata is declarative only (never executable; none of the forbidden keys `eval/code/script/js/fn/functionBody/shaderCode` are used). Fields added on generated collections:

### `art[]` items
- `intentCategory`: `'space_atmosphere' | 'gameplay_feedback' | 'story_performance' | 'visual_guidance'`
- `visualIntent`: string — what the art prop communicates narratively or functionally.
- `assetHint`: object `{ assetType: string, description: string, priority: 'high' | 'medium' | 'low' }`

### `vfx[]` items
- `intentCategory`: same 4 category enum values.
- `purpose`: string — the visual intent of this emitter (why it exists and what player takeaway it drives).
- `assetHint`: object `{ assetType: string, description: string, priority: 'high' | 'medium' | 'low' }`

### Example
```json
{
  "id": "avd_vfx_sn_gate_abc12",
  "kind": "magic_circle",
  "position": [10.5, 10.5, 0.06],
  "groundSnap": true,
  "radius": 2.8,
  "count": 36,
  "color": "#39f0d8",
  "opacity": 0.86,
  "loop": true,
  "active": false,
  "intentCategory": "gameplay_feedback",
  "purpose": "机关启动反馈：以青色旋转法阵确认古铜拉杆已生效",
  "assetHint": {
    "assetType": "机关激活法阵序列帧材质",
    "description": "带亮边与扩散波纹的符文环，支持开启高亮后回落常亮",
    "priority": "medium"
  }
}
```

No new fields are required on `storyNodes[]`, `cutscenes[]` or `meta` — bindings live in standard `onEnterActions` / `onCompleteActions` / `events[].actions` / `cutscenes[].tracks`. The requirement table is derived live from map state so it never goes stale.

## 4. API Contracts (`WorkbenchArtVfxDirector`)

### `planArtVfxForBrief(brief, designIntent = null, opts = {})`
Returns `{ version, brief, categories: { space_atmosphere, gameplay_feedback, story_performance, visual_guidance }, categoryList, suggestions, bindingDiscipline, quietSegments, assetRequirements, budgetGuidance, summary }`.
- Each category holds `{ category, label, requested, priority, designNote, suggestions[] }` where suggestions specify concrete `vfxKind` (or `vfx.kind` semantics), parameters, `artKind` where relevant, cutscene track shapes, declarative start/end `binding` suggestions and `formalAssetNeed`.
- `quietSegments` identifies explicit low-pressure passages (`无战斗`, `纯探索`, `安静`, `喘息`, `漫步`, `观景`, `peaceful`, `quiet`, `vista`, etc.) with an explicit reason why burst VFX are unnecessary.

### `composeArtVfxForMap(mapData, brief = '', opts = {})`
- **Pure function**: deep-clones `mapData` and returns a new map object; the input object is never mutated.
- Composes missing gameplay feedback, story performance cutscenes and guidance beams, binds them to the real trigger rule's `actions` and/or node `onEnterActions`, adds closing `vfx` track `endT` windows + `signal` `set_vfx active:false` tracks, and (when atmosphere requested) region-bound `space_atmosphere` emitters turned on at node entry and off on the next node entry.
- Budget-constrained (`opts.maxNewVfx` default 22, `maxNewArt` default 10, `maxNewCutscenes` default 8) and idempotent (re-calling on its output adds nothing; verified by deep JSON equality).
- Runs `root.WorkbenchValidate.validate` (or `WorkbenchNextGen.validateNextGen` fallback in stripped standalone HTML runtimes) and `WorkbenchGeometry.validateTriggerRules` self-checks, rolling back its additions if they would introduce new errors.
- Non-enumerable diagnostic property `out.artVfxReport` reports `{ addedVfx, addedArt, addedCutscenes, addedEvents, validationErrorCount, triggerRuleErrorCount, warnings, completeness }` without polluting JSON serialization or equality checks.

### `analyzeArtVfxCompleteness(mapData, opts = {})`
Returns:
- `completenessScore` (`0..1`): `boundCount / requiredCount`; `1` when `requiredCount === 0`. Quiet segments are **excluded from the denominator**.
- `summary`: `{ requiredCount, boundCount, missingCount, quietExemptCount, decorOnlyUnboundCount }`. `decorOnlyUnboundCount` counts VFX emitters not referenced by any `set_vfx` action or cutscene `vfx` track anywhere.
- `requirementTable[]`: each row contains:
  - `id`, `storyNodeId`, `storyNodeTitle`, `category`, `title`
  - `position`: `[x, z, y]` (plan coordinates, ground height in index 2)
  - `triggerCondition`: `{ description: '<中文人话触发说明>', triggerType, ruleId, sourceIds: [...], actionType }`
  - `durationSec`: `{ value, estimated, note }` — `estimated: true` for dynamic event-driven loops whose lifetime depends on player dwell/completion; `false` for fixed cutscene track windows or `damage_area.telegraphSec`.
  - `visualIntent`: string
  - `placeholder`: `{ present, kindLabels: [...], artIds: [...], vfxIds: [...], cutsceneIds: [...] }`
  - `boundByEvent`: boolean — true ONLY when a positive activation action (`set_vfx active:true`, `set_art_visible visible:true`, `damage_area`, or `play_cutscene` with tracks) or cutscene `vfx` track attached to this trigger source controls it. Nearby unreferenced particles are listed in `placeholder` for transparency but keep `boundByEvent: false`.
  - `formalAssetNeed`: `{ needed, assetType, description, priority: 'high'|'medium'|'low', notes }`
  - `status`: `'bound' | 'missing_feedback' | 'quiet_no_fx_needed'`, `reason`, `locateId` (preferably a real selectable object/enemy/room/event ID).
  - `suggestedPlaceholder`: `{ vfxKind, vfxParams, actionType, note }` (feeds Tier-2 heuristics).
- `missingItems`: rows with `status === 'missing_feedback'` (used by `evaluateDesignDiagnostics` Tier-2 heuristic `visual-feedback-incomplete` — non-blocking!).
- `quietSegments`: exempt quiet/exploration nodes with `storyNodeId`, `title`, `position`, `reason`, `matchedKeywords`.
- `budget`: `{ artCount, maxArtItems, vfxCount, maxVfxItems, scatterInstances, maxScatterInstances, totalParticlesEstimate, maxTotalParticles, ok, ... }`.

### `formatRequirementTableMarkdown(table)`
Formats a compact Chinese markdown table summarizing node, category, trigger, duration (marking 估计值), binding status and formal asset priority — useful in Agent design plans and review reports.

## 5. Editor Requirement Table Panel & Acceptance Standard

In the editor (`nextgen-ui.js` inside `#ngPlannerPanel`), the「美术 / 特效需求表」panel dynamically injects DOM with `.avd-` scoped styles. It shows the visual completeness score, bound/missing/quiet counts and budget usage, filterable requirement cards with all fields above, plus:
- **🎯 定位**: calls `wb.locate(id)` when exported, otherwise `wb.select(id)` + `wb.linkStoryNodeToPacing(storyNodeId)` and 3D `focus`/`lookAt` when exposed.
- **▶ 预览演出**: calls `wb.view3d.playCutscene(cutsceneId, { previewOnly: true, force: true })` after entering 3D mode if needed.
- **✨ 预览特效**: calls runtime `previewVfx` when available or a temporary non-persisted preview cutscene that is immediately removed from `data.cutscenes` and deterministically switches emitters back off afterwards — never writing undo snapshots or mutating saved map state.

**Definition of Done for Art Handoff**: an artist who has never read the design doc can press Play on the Demo, read the requirement table cards, click ▶ Preview to see WHEN an effect appears and WHAT emotion/state change it expresses, and know exactly WHICH formal asset to build (type, priority, replace-placeholder notes) — without asking the designer or programmer.


## 常驻任务物件与提示特效

绞盘、祭坛、泉水等常驻机关必须有 objects 实体和 visual 模型。休眠或使用后用 states[].interactable:false 禁用交互，present 保持 true。只关闭提示特效，重新可用时设 interactable:true。仅确需移除的物件用 present:false。

例如绞盘的 states 为 [{"id":"idle","present":true,"interactable":false},{"id":"ready","present":true,"interactable":true}]。到达任务阶段用 set_object_state 切到 ready，交互后切回 idle。实测待机、可用、已用和重置四阶段，关掉特效时仍要能看见道具。移动轨迹和主线任务指引是两个独立的显示开关。
