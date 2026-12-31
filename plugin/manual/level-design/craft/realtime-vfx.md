# Craft Module: Real-Time VFX & Combat Readability

Load when authoring magic circles, converging particles, embers, mist/fog volumes, shockwave rings, energy beams, weapon slash arcs, or combat telegraph warning zones.

普通交互或过任务节点无需总加光圈。优先改变物件状态与场景。必要的瞬时反馈使用 loop:false 和 durationSec，ring_wave 默认单次。仅有明确持续用途的标记才允许循环，并在交互、离开或任务结束时显式关闭。战斗预警保留正确时长。

## 1. Provenance & Evidence Scope
- **Primary full-text studied**:
  - Blizzard *Diablo IV Quarterly Update — December 2021* (`Daniel Briggs`, Lead VFX Artist): "Gameplay First" philosophy, primary/secondary/tertiary visual read hierarchy, animated damage payloads aligned to VFX frames, artistic lighting contrast overrides over strict PBR so combat cues stay legible in both daylight and darkness.
  - Upstream skills referenced on demand: `shader-programming`, `game-feel`, `performance-optimization`, `threejs-materials-lighting`.

## 2. The Visual Read Hierarchy (Gameplay First)
Every real-time effect must know its tier in the frame:
1. **Primary Read (Highest Contrast, Never Obscured)**: Lethal boss/enemy attack telegraphs (`kind: "telegraph"`), player dodge/hit feedback, interactive shrine activation bursts. Telegraphs remain visible even in Pure Whitebox mode!
2. **Secondary Read (Medium Contrast)**: Active magic circles (`magic_circle`), expanding boss phase waves (`ring_wave`), weapon slash arcs (`slash_arc`), beam cues (`beam_trail`) guiding objective state changes.
3. **Tertiary Read (Low-Opacity Atmosphere)**: Ground mist (`fog_patch`, opacity `<= 0.35`), ambient forest spores or courtyard embers (`embers`, `particles`). Keep ambient saturation and brightness restrained so red/amber combat warnings pop instantly.

## 3. Animated Payload Alignment
- Sync telegraph fill duration (`enemy.telegraphSec` / `damage_area.telegraphSec`) directly with the expanding inner warning ring so the player sees **exact** impact timing and radius (`aoeRadius`) before damage resolves.
- Pair melee attacks and enemy hits with brief directional slash arcs and impact ring bursts (`0.25–0.35s`) for crisp game feel without cluttering subsequent frames.

## 4. Declarative Schema (`data.vfx[]`) & Unified Triggers
- **Fields**: `id`, `name`, `kind` (`particles`|`magic_circle`|`ring_wave`|`beam_trail`|`fog_patch`|`telegraph`|`embers`|`aura`|`slash_arc`), `position: [x, z, y]`, `groundSnap: true`, `radius`, `count`, `color`, `secondaryColor`, `size`, `speed`, `opacity`, `loop`, `active` (initial on/off), `seed`.
- **Event & Cutscene Control**: Any VFX node can start dormant (`active: false`) and be activated/stopped via unified `events[]` (`{ type: "set_vfx", targetId: "vfx_id", active: true }`) or a cutscene `vfx` track (`{ type: "vfx", targetId, t, endT, action: "start" }`).

## 5. Performance & Safety Budgets (Hard Limits)
- Single emitter capped at `<= 300` particles; total map particles recommended `<= 2400` (`ART_BUDGET_LIMITS`).
- Never embed raw executable JS or untrusted shader strings inside map JSON (`validateNextGen` rejects code keys).
- All VFX textures/geometries dispose cleanly on map reload or scene rebuild.
## 6. 主动视觉编排与需求表（Active VFX Binding）

不要只摆与玩法无关的装饰粒子。对有视觉需求的节点主动调用 `WorkbenchArtVfxDirector`（`planArtVfxForBrief` / `composeArtVfxForMap` / `analyzeArtVfxCompleteness`）生成并绑定占位特效：

- **四类占位选型**：空间氛围用 `fog_patch` / `embers`（低亮度、随区域进入开启并在离开/进入下一区域关闭）；玩法反馈用 `magic_circle` / `ring_wave`；攻击与陷阱预警优先用事件动作 `damage_area`（其内置地面红圈 `spawnTelegraph` 在纯白盒模式下也可见，且时长严格等于 `telegraphSec`）；剧情表现用演出 `vfx` 轨道 + 末尾 `signal`；视觉引导用 `beam_trail` 光柱。
- **运行时事实**：`buildEmitter` 没有为静态 `telegraph`、`slash_arc` 单独绘制网格，不要把它们当作常驻预警占位；改用 `ring_wave` 或真实 `damage_area` 动作。所有计划坐标为 `[x, z, y]`，由生成器直接写入贴地高度 `y` 并标 `groundSnap: true`。
- **开启 / 结束 / 重置纪律**：由事件开启的循环 `vfx` 初始必须 `active: false`，由 `set_vfx { active: true }` 开启；关闭必须落到具体轨道或动作（cutscene `vfx` 轨道 `endT` 后自动 `setActive(false)`、末尾 `onceOnSkip` `signal` 的 `set_vfx active:false`、下一节点 `node_enter` 关闭引导光柱），`resetPlaytest` 恢复地图初始 `active`。
- **预览与意图字段**：编辑器 `previewOnly` 预览会跳过 `signal` 轨道，所以占位特效必须同时挂在 `vfx` 轨道上以便「✨ 预览特效 / ▶ 预览演出」可见。可附 `vfx.intentCategory`、`vfx.purpose`（中文视觉意图）与 `vfx.assetHint`（正式资产替换方向与优先级）。
- **完整度与预算**：重要事件（机关、解锁、首领、剧情转折）在 `analyzeArtVfxCompleteness` 中若仅有附近未引用粒子会判为「仅摆放未绑定装饰」进入 `missingItems`；明确「无战斗 / 纯探索 / 安静 / 喘息 / 漫步 / 观景」段落豁免进 `quietSegments`，不进入分母也不强制堆特效。粒子总数与单发射器 `count <= 300` 严格受 `ART_BUDGET_LIMITS` 约束。详见 `references/art-vfx-orchestration.md`。
