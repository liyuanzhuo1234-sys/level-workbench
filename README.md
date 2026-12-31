# 白盒图台 · Level Workbench

[2.0.1 返修与验收记录](tests/acceptance-2.0.1.md) · [变更记录](plugin/CHANGELOG.md)

**原作 [BlockoutBench](https://github.com/BlockoutBench/BlockoutBench) 的作者是关卡形态要乐奈。** 本仓库收录基于原作改编的 Cindy 插件 v2.5.0 和独立的引擎导入器源码。

Required Notice: Copyright 2026 关卡形态要乐奈 (lchm2th@foxmail.com)

图台以原作的 AI_MAP_SPEC v1 为基底，升级为通用 AI 驱动三维关卡、自由地形、暗黑式斜俯视/第一人称双视角玩法、程序化美术与实时特效、多轨过场演出、策划审核及离线 HTML 试玩原型工作台，并保留全部原有建筑、潜行、解谜、压板/推箱、动态可达性分析和 79 项上游游戏开发技能。详见[改动记录](plugin/CHANGELOG.md)。

## v2.5.0 · 文档还原与自主设计

在 Cindy 里直接说“用白盒图台做一关暗黑式的”，或附上 SBS 说“按这份文档做成可玩的副本”。前者让 Agent 主动选择关卡设计知识、补全玩法和叙事。后者以原表为准，空白处再发挥。详见[任务与对白手册](plugin/manual/level-design/craft/interactive-cinematics.md)。

Agent 读表后可以把三列制表符文本传给 `plan_design_intent.sbsTable`。下面的示例可直接复制，空行或三列斜线分隔不同触发组。

```tsv
Character Speaking	对白样式	Dialog-cn
老林	闲话对白	听见了吗？山谷里只剩一声钟了。
旅人	全屏对白	钟响三次，才有人接应。前两声是谁敲的？
老林	飘窗对白	看路边的灯。它亮起来，我们就出发。
```

- `narrativePlan.sbs` 提供对白、源行记录和流程清单草稿。Agent 按其余列核对触发、角色 ID 和指引，补齐绑定后预检并试玩。这个接口直接解析 TSV，Excel 文件需要 Agent 先读取并展开对应列。
- 全屏、闲话点按或 F 推进。飘窗按时消失。任务栏按当前目标和失败补救更新，J 攻击、K 闪避、F 交互。右下角按钮调用相同操作。
- `mapKey` 与 `poiQuery` 用于检索当前授权地图的白盒美术。没有资源时，使用程序化组件并说明缺口。
- 普通 HTML 只供试玩。完整原文、审查清单和地图 JSON 留在内部。用原件与实际播放记录核验，缺少原件时不可声称完全还原。

## v2.4.0 · 从一句话到可玩的任务

可以试试“用白盒图台做一关暗黑式的”。Agent 会收到[设计手册](plugin/manual/level-design/MANUAL.md)和相关类型章节，从提示中补充目标、空间、战斗、选择与奖励。规划结果将明确要求和可发挥内容分开。审计时分别核对知识推荐、返回正文、实际决策和试玩结果。

试玩时「主线指引」显示通往当前目标的动态虚线，「移动轨迹」显示走过的路径。导出的 HTML 默认关闭预设路线。常驻机关可在使用后禁用交互并保留实体。

开发时修改 `src/brain-entry.js`，运行 `npm run build` 同步插件。运行 `npm run test:unit` 和 `npm run test:acceptance` 检查编辑器与断网 HTML。浏览器用例需要本机 Chrome。

## v2.0.0 · 下一代三维关卡与离线 HTML 试玩工作台

- **自由三维地形与多层地貌**：支持凹多边形、自然噪点边界、道路/河流/崖壁样条、连续高程、高度场、三角网格与桥上/河床/洞窟等多层表面，新增森林溪谷、曲折洞窟、庭院圣殿三套种子参数化自然地形原型。
- **暗黑式斜俯视与双视角无缝试玩**：第一人称与斜俯视 ARPG（透视/正交）共用同一玩家与事件运行时，切换不丢世界状态；支持角色代理、点击寻路、纯表现屋顶剖切与轻量战斗遭遇。
- **程序化美术、实时特效与多轨过场演出**：声明式可校验 `art[]`、`vfx[]`、`storyNodes[]` 与 `cutscenes[]`，支持纯白盒视图切换、时间轴拖动/幂等跳过、连续/单点节点测试及改图自动复审标记。
- **独立离线 HTML 试玩版导出**：一键打包统一运行时与当前地图为单个离线 `.html` 文件，无需安装 Cindy 或联网即可浏览器试玩。
- **知识库扩充**：新增斜俯视 ARPG、自然地形、程序化三维美术、实时特效与互动演出 5 大知识模块（共 36 份本地手册 + 79 份原版上游技能），支持按需精准路由并保持窄任务隔离。

## v1.6.0 · 建筑空间与局部修改

在「AI 共创」输入“带机关和撤离点的双层潜入医院，设置外挑阳台”，点「离线起底图」。观察主线如何穿过前院、外廊和门厅，再切换楼层查看外梯与内梯。明确要求“单层”或“线性”时，生成器会限制垂直结构或分支。离线底图使用参数化布局，复杂建筑可继续在 Cindy 中共创。

「编辑搭建」→「局部修改」会切到 2D。选楼层后拖框，在空闲外墙开窗、添加带门和护栏的阳台，或调整框内掩体。也可以输入要求，点「AI 局部提案」新建 Cindy 任务。橙色虚线表示原状，绿色实线表示方案。确认前可以取消，应用后可以按 Ctrl+Z 撤销。详见[中文说明](plugin/README.zh-CN.md)。

## 从哪里开始

- [插件中文说明](plugin/README.zh-CN.md) · [English](plugin/README.md) · [设计手册](plugin/manual/level-design/MANUAL.md)
- [插件入口](plugin/main.js) 处理 Cindy 工具调用。[界面](plugin/main-view.html) 和 [lib](plugin/lib/) 包含地图、共享逻辑及视图代码。
- [Unity](engine-importers/Unity/Assets/LevelWorkbenchImporter/) 收录 v1.5.9 材质修复版的编辑器源码。[Unreal](engine-importers/Unreal/LevelWorkbenchImporter/) 收录 v1.5.9 的 UE 编辑器插件。两者独立于 Cindy 插件，仅面向基础房间/门窗/物件白盒，**尚未实现** v2.0.0 的自由地形剖面、程序化美术/特效、ARPG 战斗与过场运行时逻辑。

## 校验与打包

需要 Node.js 20+。进入插件目录即可检查内嵌地图、共享逻辑、手册及独立 HTML 运行时是否与源文件一致。

```sh
cd plugin
node sync_manual_bundle.cjs --check
```

修改源文件后运行 `node sync_manual_bundle.cjs` 重建，再执行上述检查。打包时将 `plugin/` 中的内容压缩为 ZIP（或使用 `ghost_forge_pack` 生成 `.cindy`），让 `ghost.json` 位于压缩包根目录，保留署名和许可文件。安装需要 Cindy 0.1.169 或更高版本。

## 回归测试

在仓库根目录执行：
- `node tests/spatial.cjs` — 检查 24 组原有建筑底图、框选保护和模拟任务通信。
- `node tests/nextgen.cjs` — 检查 5 张内置图零退化、3 套自由地形原型与种子差异、多层桥面/河床与雕刻贴地、过场插值与幂等跳过、节点复审失效、安全与预算校验及 GLB 导出。
- `node tests/brain-and-routing.cjs` — 检查知识路由、窄任务隔离、模拟宿主工具闭环（建图→局部加美术/特效/过场→重开→独立 HTML/Unity/UE/GLB/JSON 导出与能力边界）。
- `node tests/editor.cjs` — 需要本机已安装 Edge 且 Node 能解析 Playwright；在无 Playwright 环境下请使用真实浏览器（如 Cindy Browser）执行 WebGL E2E 试玩验证。测试使用模拟宿主和模拟 AI 回传，不向线上模型提交任务。

## 署名与许可

上游参考版本为 [BlockoutBench 058d504](https://github.com/BlockoutBench/BlockoutBench/tree/058d5043bbd2c6c54995ea266bcf7a0cc2b730f9)。按原作者的[许可声明](plugin/BlockoutBench/LICENSE.md)，原作代码采用 PolyForm Noncommercial 1.0.0，文档、规范及示例地图采用 CC BY-NC 4.0。**商业使用需另行取得原作者授权。**

随附 [Three.js 声明](plugin/BlockoutBench/THIRD_PARTY_NOTICES.md) 和 [Awesome Gamedev Agent Skills 署名](plugin/external-skills/NOTICE)。各组件沿用各自许可，详见[来源清单](plugin/LICENSE.md)。

## v2.2.0 通用 NPC 行为编排、室内外空间语义与主动视觉编排

- **通用 NPC 同伴能力（复用 enemies 实体与多层 A* 寻路）**：NPC 放在 `enemies[]` 配 `faction: "friendly"|"neutral"|"hostile"` 与 `behavior`（`mode`：`idle`/`lead`(guide)/`follow`/`wait`/`escort`/`patrol`，支持 `routePoints`/`routeId`/`toPoint`、`followDistance`、`waitDistance`、`arriveRadius`、`speed`、`timeoutSec`、`lagTimeoutSec`、`stay` 分段停留等）。统一 7 态运行时 `aiState`：待命/移动/跟随/等待/受阻/到达/失败。友方不追击攻击玩家、不进视锥警报、不进敌人波次与热力图、不被普攻误伤，绑定 `interact` 事件可按 F 对话。
- **事件与真实任务判定**：新触发器 `npc_arrived`（只认 NPC 实际到达，玩家先跑终点不算）、`npc_follow_range_enter/leave`、`npc_behavior_complete`、`npc_blocked`、`npc_escort_failed`、`npc_behavior_failed`；新动作 `set_npc_behavior`、`start_npc_behavior`、`pause_npc_behavior`、`resume_npc_behavior`、`damage_npc`。任务节点目标支持 `npc_arrived`/`escort_complete`/`npc_behavior_complete`/`npc_alive` 与 `failOnNpcFail`/`onFailActions` 失败恢复。
- **编辑器与离线一致**：选中 NPC 在右侧检查器可改阵营、模式、距离、超时、路线与 stay 条件；路线在 2D/3D 显示（友方绿、中立蓝、敌对橙、黄点停留），2D 可拖动编号路点或点选追加到自由地形。第一人称与斜俯视共用同一规则，独立 HTML 与重载完整保留行为，旧地图不改字段则完全维持原表现。
- **暗黑式双向空间规范**：户外森林/峡谷/荒野/河岸/露天遗迹强制 `terrain.surfaces` 自由地块（不得用无顶/隐藏墙 Room 绕过）；神殿内殿等明确室内强制真 `spaceType:"indoor"` Room（顶盖 roof + 围墙 + 门洞），不得被地形吞掉。每段在 `meta.spacePlan.segments` 绑定真实 `spaceId`，自动校验空间类型匹配与接缝寻路可达。旧地图不自动重构。
- **运行时能力目录与预检局部修复**：`plan_design_intent` 返回程序校验表直生的 `capabilityCatalog` 与 `npcBehaviorCapability`、`spaceSemantics`、`artVfxPlan`；`import_map` / `create_or_update_map` / `apply_patch` 保存前预检动作与引用/state 合法性，报错附正确示例与 `surgicalPatch`（`apply_patch` 只改出错字段，不重写全图），支持 `preflightOnly:true` 干跑。
- **美术与特效主动编排**：`artVfxPlan` 与 `WorkbenchArtVfxDirector` 提供四类视觉编排与事件绑定生成，编辑器自动汇总可点击定位/预览的「美术 / 特效需求表」与 `visualCompleteness` 检查（安静段落豁免）。
- **开发与构建**：本仓库大脑源码在 `src/brain-entry.js`（不要直接改 `plugin/main.js` 生成块），美术特效分段源码在 `plugin/lib/art-vfx-orchestration.js`。修改后执行 `npm run build`（即 `node scripts/build-core.cjs && node scripts/build-plugin.cjs`），通过官方 parity 与语法校验生成 `plugin/main.js`。
