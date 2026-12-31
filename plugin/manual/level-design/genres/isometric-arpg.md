# Genre Playbook: Isometric ARPG Levels & Encounters

Load when designing Diablo-style top-down / oblique isometric Action-RPG levels, wilderness valleys, cavern dungeons, hack-and-slash arenas, monster families, or overhead quest flows. Keep distinct from Souls-like third/first-person duel layouts (`genres/arpg.md`).

## 暗黑式自主设计

把短提示当作原创动作关卡的委托。先决定这里曾经发生了什么、玩家为何冒险、玩家能改变什么。挑一个可反复利用的环境规则，给玩家一次安全试用、一次受压决策，最后改变熟悉的空间。可以让潮位同时改变退路与远程射线，也可以让点火同时显露伏击和密道。自行发明合适机制，避免固定桥、教堂、护送套路。原文、指定顺序、局部编辑范围与禁止项始终优先。

- 斜俯视默认 isometric_arpg。检查前景墙、屋顶剖切、远处地标与怪物剪影。户外自由地形承接室内 Room，只有一种空间时尊重场景本身。
- 读 craft/combat-encounters.md 和适用的 risk-reward、quest-and-pacing、visual-guidance。用不同攻击分工构成走位问题，给预警和闪避余量。高潮检验学过的机制，战后给可感知的环境变化。明确无战斗时改用探索与机关。
- 主线有真实目标与前置关系，默认主线虚线先去可操作机关，随后指向解锁区、在场敌人或剧情点。可选支路用 branch:"side"，提供可以放弃的真实收益，例如开捷径或解除危险。不能把发光粒子称为可拾取装备。
- 用常驻实体、待机形态、可用反馈和已用形态讲清交互。危险预警优先于装饰特效。分别试玩最短通关和贪取奖励两条路线，检查跳过支线、提前到终点、重复交互、主线换目标和收尾。只报告实际验证的内容。

## 1. Provenance & Evidence Scope
- **Primary full-text studied**:
  - Blizzard *Diablo IV Quarterly Update — February 2020* (`Candace Thomas`, Monster Families & Archetypes; `Angela Del Priore`, Isometric UI & Bottom-Screen Visibility).
  - Blizzard *Diablo IV Quarterly Update — March 2022* (`Brian Fletcher`, `Chaz Head`, `Ben Hutchings`, Fixed-Camera Framing, Tile-Sets, Culture Kits, Tile-Set Transition Scenes).
  - Blizzard *Diablo IV Quarterly Update — December 2021* (`Daniel Briggs`, Gameplay-First VFX Hierarchy & Animated Payloads).
  - *Dungeon Architect Docs — How It Works* (Flow Graph → Layout → Markers → Theme separation, deterministic seeds).
- **Abstract / secondary-summary scope (explicitly NOT claimed as full video/paper read)**:
  - Ed Hanes, *Diablo Dungeon Design* (YouTube talk metadata & public structural summary: cardinal tiles, spine + branches, gizmo density pacing).
  - Harrison Pink, *GDC 2024: The View from Above: Designing Compelling Quests for Diablo IV* (official GDC Vault abstract & metadata: emotional storytelling from a high overhead camera).
  - R. van der Linden, R. Lopes, R. Bidarra, *Designing Procedurally Generated Levels* (AAAI AIIDE-13 / IDP13 abstract & citation: gameplay-action-graph constraints driving layout before geometry).

## 2. Camera Geometry & Screen Visibility Budget
- **Oblique camera framing**: Configure `meta.camera = { defaultPlayMode: "isometric_arpg", isometric: { pitchDeg: 48–56, yawDeg: 40–45, distance: 16–22, projection: "perspective"|"orthographic", fov: 36–40, occlusionFade: true, roofCutaway: true } }`.
- **Asymmetric screen sightline**: An oblique camera sees farther "up-screen" (north-east/north-west depending on `yawDeg`) than "down-screen". Place long-range ambush threats, landmarks, and primary path reveals along the upper half of the camera axis rather than directly at the bottom edge of the screen.
- **Foreground clarity**: Use `roofCutaway: true` and `occlusionFade: true` as purely visual presentation policies—never delete collision walls or alter AI line-of-sight just to make the camera clear.

## 3. Action-Graph-First Topology (Not Rectangular Templates)
- Decide **player beats, pacing, terrain slope, sightlines, and objective dependencies first**, then generate organic terrain or hybrid architecture.
- **Match structure to user intent (Heuristic, never forced)**:
  - *Linear narrative stage*: single critical spine with dramatic compression/release and set-piece encounters; do NOT invent fake side branches just to satisfy a checklist.
  - *Exploration / Dungeon run*: main spine + 1–2 meaningful optional alcoves/loops (`routes[].kind: "optional"`, explicit `payoff`) + landmark vista before climax.
  - *Tile-set / Biome transition*: connect contrasting zones (e.g. hillside forest → stone courtyard → indoor sanctum, or dry crypt → flooded cavern) via a memorable threshold or bridge.
- **Space metrics (Heuristics)**:
  - Travel corridors / cave passages: `>= 3.6–5.0m` wide so dodge rolls and pack kiting remain fluid (tight `2.6m` bottlenecks only for intentional choke pressure).
  - Skirmish clearings / chambers: `>= 10–14m` across (`>= 3×` `meta.combat.dodgeDistance`).
  - Boss arenas: `>= 14–18m` across with clean outer perimeter for kiting telegraphed AoEs.

## 4. Monster Families & Encounter Synergy
Derived from Diablo IV's monster-family philosophy, compose packs by **functional combat roles** rather than identical HP sponges:
- **Swarmer (`archetype: "swarmer"`)**: fast, lower HP, pressures player movement and rewards sweeping AoE slashes.
- **Melee Shield / Guard (`archetype: "melee"`)**: holds frontage, protects ranged backline, forces flanking or repositioning.
- **Ranged / Caster (`archetype: "ranged"`)**: attacks from `8–10m` with clear ground telegraph; creates a positional dilemma with frontline guards.
- **Bruiser (`archetype: "bruiser"`)**: high HP, slow windup (`telegraphSec: 0.9–1.1s`), heavy AoE (`aoeRadius: 2.6–3.4m`) that punishes standing still.
- **Boss (`tier: "boss"`, `archetype: "boss"`)**: multi-phase encounter wired via unified `events[]` (`triggerType: "boss_phase"`, `hpPercent: 50` → `spawn_npc`/`spawn_wave` + `set_vfx` + `show_message`).

## 5. Mapping to `AI_MAP_SPEC` & Unified Runtime
- **Objects vs. VFX (Hard Boundary)**: Boulders/rocks on walkable ground, tree trunks, pillars, carts, clue props (scarves, relics, letters) and interactables are **`objects[]`** (`kind: "cover"` with `solid: true` for blockers; `kind: "interaction"` + `interact` event for clues), with `object.visual` supplying their rock/tree/scarf art shape while `points`/`height` drive real collision and 2D editing. Only fire, meteors, smoke, fog, magic circles, particles and unreachable backdrop rocks go in `vfx[]` / `art[]`. Never make a clue prop out of plain colored boxes or `art` — it must be clickable by name and trigger-ready.
- Configure `meta.camera` + `meta.combat` (`enabled: true`, `attackDamage`, `attackRange`, `dodgeDistance`, `dodgeInvulnSec`).
- Author enemies on either `rooms[]` (`roomId`) OR freeform `terrain.surfaces[]` (`surfaceId`).
- Wire lock-in waves, boss phases, shrine triggers, and cutscenes through `events[]` / `links[]` (`enter_zone`, `interact`, `kill_all`, `boss_phase`, `node_enter`, `cutscene_end`)—never hardcode per-room scripts.

## 6. Hard Constraints vs. Design Heuristics
- **Hard Constraints (Tier 1)**: Every route and story node must land on walkable rooms or terrain (`slopeDeg <= maxSlopeDeg`); cliff/cave borders match collision; no orphaned event/cutscene/enemy IDs; boss phase & wave triggers validate cleanly.
- **Design Heuristics (Tier 2)**: Screen-upward reveal framing, mixed monster archetypes per encounter, dodge clearance `>= 3×` roll distance, breather pockets between peaks. Always subordinate to explicit user intent.

## 7. Critic & Playtest Verification
- Playtest in **both** `isometric_arpg` and `first_person` (`V` key) to confirm state continuity, roof cutaway readability, click-to-move terrain landing, and telegraphed attack fairness.

## QTE、弹幕/陨石躲避与跳跃跑酷的压力曲线落地（与生成器/运行时同源）
当简报或用户要求 QTE 限时反应、弹雨/陨石桥躲避、特殊跳跃跑酷、追逐逃亡或特殊小游戏玩法时，不要只在脑子里或曲线图上“画”一段情绪起伏——必须在地图 JSON 里生成对应可玩实体并在**唯一载体**上声明 `mechanics`（可附 `pacingPressure: { durationSec, peak }`），运行时与 `ViewerPacing` 共用这份声明：
- **QTE**：`interaction` 机关 + `interact` 事件（`triggerConfig: { repeatable: true, holdSec: 0.7, timeLimitSec: 2.8 }` + `show_message` 提示），在对应 `storyNode`（`kind: "interact"`, `mechanics: ["qte"]`）上打标签；曲线会出现尖锐的 QTE 脉冲峰。
- **弹幕/陨石/星雨桥**：沿走廊布 `>=3` 个重叠 `damage_area`（`telegraphSec` 0.8–1.3s，`radius` 2.5–3.5m）配合 `repeatable: true` 触发器并在该事件上标 `mechanics: ["barrage"]`；窄桥（`kind: "bridge"` 或横向可行走宽度小）会因可躲避宽度受限自动放大压迫系数（`confinement`），形成中段强压峰而不盖过 Boss 高潮。
- **特殊跳跃/跑酷**：`meta.player.jump.enabled: true` + 沿路跳台物件 + `storyNode` `mechanics: ["parkour"]`；曲线呈跳跃节律脉冲，3D 实测跳跃（`jmp`）也会进入实测蓝线。
- **追逐逃亡**：`initialHidden` 快速追兵 + `enter_zone` `spawn_wave` 事件标 `mechanics: ["pursuit"]`。
- **未来新玩法扩展口**：用 `meta.pacing.mechanicProfiles` 注册新机制波形档案并用 `mechanics: ["<customKey>"]` 挂载，或用 `meta.pacing.extraBeats` 指定时间点节拍；不要为单张地图写死判断。生成后用 `validate_and_analyze` 检查 `pacingSummary.healthScore`、`diagnostics` 与 `mechanicSegments`。

## 8. 暗黑式关卡室内外空间生成强制规范与 NPC 同伴编排（v2.2）

### 8.1 室内外空间语义由关卡语义决定（强制，无需策划额外叮嘱）

- **户外段落**（森林、山谷、峡谷、河岸、荒野、露天遗迹，以及其中的道路、战斗区、剧情节点）一律使用自由地块 `terrain.surfaces`；**严禁**用 Room（包括无顶 Room / `wallHeight:0` / 隐藏墙 Room）来拼装森林或峡谷。
- **明确建筑内部**（如神殿内殿、神庙大厅、地下墓室、城堡主厅）才使用 Room：`spaceType:"indoor"`、`roofCoverage:"covered"`、屋顶几何 + 围墙 + `doors[]` 入口。
- 室内外交错时两种空间连续拼接，共用统一寻路、碰撞、触发器、NPC 行为与 2D/3D 编辑能力。每段流程在设计意图阶段就明确室内外属性并写入 `meta.spacePlan.segments` 绑定真实 `spaceId`，校验器做双向硬校验（户外禁 Room、室内禁被地形吞）与接缝可达检查；旧地图保留原状不自动重构。

### 8.2 ARPG 中的 NPC 引导、跟随与护送

- 用 `enemies[]` 的 `faction:"friendly"` + `behavior` 实现村民带路、佣兵跟随、护送学者、分段停留等机制。**友方与中立 NPC 不触发敌人自动追击与攻击、不进 `stealth_sight` 警报、不计入敌人波次、`clear_room` 统计与热力图/压力曲线敌人数**，普通同行不凭空产生战斗热力。
- 战斗段落把真实 `hostile` 敌人与护送对象关联：护送目标默认 `damageable:true` 会受敌方预警圈波及受伤（可配 `damageable:false` 关闭或 `failOnHpPercent` 配置重伤失败阈值），玩家可通过站位保护护送对象；任务失败由 `npc_escort_failed` 事件或节点 `failOnNpcFail` 驱动，任务成功由 `npc_arrived` / `escort_complete` 真实到达判定（玩家提前跑终点不算完成）。
- 同行阶段在节奏曲线中以低强度叙事/同行阶段建模（`pacingSummary.npcCompanionSummary`），时长按实际 NPC 路线长度与移速加停留条件估计，动态等待部分明确标记 `durationEstimated:true`；若同行途中配置了真实敌群或危险区，压力来自真实敌人与 `damage_area` 预警圈。
- 视觉表现与引导：为带路关键节点、断桥机关、封印解除、护送抵达与失败等配置与事件绑定的字幕（`show_message`）、特效（`set_vfx` 开始/结束配对）、关键道具显现（`set_art_visible`）或实时演出（`play_cutscene`），并在编辑器「美术 / 特效需求表」核对正式资产替换需求与触发时机；安静赶路段落不强堆特效。
