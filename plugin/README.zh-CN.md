# 白盒图台 Level Workbench v1.5.11

本插件改编自 **关卡形态要乐奈** 创作的 [BlockoutBench](https://github.com/BlockoutBench/BlockoutBench)。参见[原作许可](BlockoutBench/LICENSE.md)和[改动记录](CHANGELOG.md)。v1.5.10 和 v1.5.11 优化了大型白盒的渲染性能。

Required Notice: Copyright 2026 关卡形态要乐奈 (lchm2th@foxmail.com)

面向 **Cindy**（`minCindyVersion: 0.1.169`）的专业 AI 关卡策划、3D 玩法原型制作、动态可达性验证与独立评审工作台。

## v1.5.9 — 精准知识路由、双语检索、诚实导入导出与物理一致可达性

- **统一五类任务范围识别与零错误品类回退**：严格区分单属性修改（`property_edit`）、单构件修改（`component_edit`）、局部机制修改（`local_mechanism_edit`）、完整关卡设计（`full_level_design`）与全图审查（`full_review`）。未指定游戏品类时（如设计教堂、带中庭的医院、单独改一扇窗）不再强制回退到 `arpg` 或战斗遭遇文档；字符预算按用户显式需求动态优先分配，不再固定比例截断建筑章节。
- **中英双语词边界全库检索与「知识充分性判断」原则**：`query_knowledge_skills({ mode: "search", query, scope })` 支持跨本地手册、建筑空间规范与 79 项上游游戏开发技能检索（补齐“门禁/权限/软锁/触发器”等概念映射，并用词边界匹配抑制一词多义误命中）；上游预览按当前任务关键词提取最相关章节并明确标注 `isPreviewOnly: true`；协议与手册内置「知识充分性判断」原则，知识审计严格区分 `recommended`、`search`、`preview`、`read` 与 `applied_decision` 五阶段。
- **地图文件直导与诚实导出回执**：新增 `import_map` 工具直接读取 `workdirPath` / `libraryPath` / `dataPath`；UI 导入严格区分“已载入画布”与“异步持久化成功/冲突/失败”（保留版本冲突保护）。接入 Cindy `library` 能力支持原生系统「另存为」、目录定位与复制 JSON，明确区分保存成功、取消保存、备份成功、浏览器下载回退与全部失败，写入全失败时绝不伪报 `ok: true` 或 `data_backup`。
- **物理一致的跨层边界可达性与去偏见 Critic 启发式**：跨层墙体、矮墙、栏杆、楼板开口、天井开放空间与动态屋顶检测统一复用 `resolveRoomEdges`、`openingCuts`、`collectFloorOpenings`、`resolveRuntimeObject` 与玩家度量 `pm`，移除硬编码高度阈值；Design Critic 进展检查（`nearby-door-switch`、`route-gate-bypass-review` 及中性 `progressionContext`）全部纳入三层体系中的 Tier-2 设计启发式，不伪称全局最短路径、不将击杀触发敌人误称钥匙卡持有者、不诱导为堆指标而增怪加锁。

## 建筑表达与五张原生地图（v1.5.8+）

内置地图共五张：**雾港信号站、机制试炼所、技术测试场、双子塔、断钟教堂**。改单个房间边界用 `rooms[].edgeOverrides`；独立隔墙或栏杆用 `objects[kind="wall"]` 的 `wallType`。没有写高度时按类型取默认值，明确填写的高度和各状态配置保留。透视或俯瞰可能在剖切显示，检查实际高度请看漫游。

部分覆盖房间可在属性面板一键生成轮廓内的屋顶；无法安全生成时不会改地图。“带中庭的医院”等明确复合设计可同时读取一个建筑用途和一个关键空间章节，但单独改窗不会加载医院设计。详见[手册](manual/level-design/MANUAL.md)、[改动记录](CHANGELOG.md)和[实测范围](AUDIT.md)。

## 可维护的构建输入

浏览器从 `lib/maps.js` 读取五张原生图；Cindy 后台入口 `main.js` 内嵌同一份地图注册表、共享的 `lib/core.js` 和 `manual/level-design/` 下的手册。只改注册表、核心或 Markdown 的源文件，**不要手抄两份**。`lib/maps.js` 文件头提到的 `tools/build.py` 和 `maps/manifest.json` 是上游开发树的历史布局，本发行包不依赖它；不要用更旧的示例地图覆盖当前五图。

在解压后的插件根目录用 Node.js 执行（已用 Node 22 验证，不需要安装 npm 依赖）：

~~~sh
node sync_manual_bundle.cjs
node sync_manual_bundle.cjs --check
~~~

第一条从随包源文件重建 `main.js` 内嵌的地图、核心与手册；第二条只读核对，不一致时返回非零退出码。连续执行两次构建不会继续改文件。打包时让 `ghost.json` 位于归档根目录，输出 ZIP 不要放回待打包目录。

## 历史版本：v1.5.1 稳定性修复与动态验证升级

- **资源独占型动态可达性状态空间求解**：彻底修复单箱重复占用分离持压压板的误判；追踪玩家位置、箱子具体位置（房间 / 压板 / 攀爬垫脚位）、门/走廊/楼梯通行尺寸、离开持压板关门效应与返回路径锁死；对显式 `connections[]` 强制校验真实间距、高差、净空与纵深；严格区分 `confirmed_reachable` / `potentially_reachable` / `unreachable` / `manual_verification_required`。
- **可信自动修复预算与并发版本锁**：不再轻信模型传入的 `origin: "user_requested"` 或 Agent 自行回滚来重置预算（仅由可信用户 UI 操作或宿主新轮次事件重置）；修改已有地图原则上强制校验 `expectedRevision` 并在串行写锁内二次复核；拒绝未经用户 UI 一次性授权（`overwriteToken`）的 `forceOverwrite`；历史快照/意图/绑定写盘失败显式报告回滚能力受限（`historyDegraded`）。
- **完整 Skill 使用闭环**：支持当前 Agent 先做结构化语义分类再路由（不额外调模型，无分类时明确标为规则关键词回退）；`query_knowledge_skills` 支持目录列出（`listSections`）、按参考文件与章节（`file` + `section`）及字符预算（`maxChars`）读取；严格区分「推荐」与「实际读取」及「设计决策引用 (`appliedSkills`)」审计。
- **3D 组合玩法物理修复与全参数生效核验**：确保面板中每个玩家能力参数（`allowChained`、`allowRunJump`、`airControl`、`variableJumpHeight`、`allowDoubleJump`、`carrySpeedMultiplier` 等）都在 3D 与分析算法中真实生效；补全拆箱/推下台缘/动态机关收回时的箱子重力落位、重箱禁推楼梯及搬箱过窄门碰撞拦截。

## v1.5.0 核心基础能力

1. **代码审查问题全面修复与数据安全**：
   - **自动修复**可继续迭代，每次保存仍执行地图校验与版本检查。
   - **字段级安全 Patch + 版本号/回滚/冲突检测**：`apply_patch` 默认字段级深合并（未改字段原样保留，嵌套 `triggerConfig`/`movable`/`player` 递归合并，支持显式 `_replace`/`replaceIds`/`_unset`）；持久化单调版本号与 15 步快照回滚；`expectedRevision` 检测用户 2D 手改与 AI 并发修改冲突。
   - **全链路统一事件校验**：前后端共用 `validateTriggerRules`，严格拦截非数组 `events`、传送/NPC 移动缺目的地、播报缺文本、`kill`/`clear_room`/`pressure_plate` 实体类型错误、目标已删或状态非法、压板模式冲突。
   - **原子落盘校验与导出硬约束门禁**：所有文件、索引、导出写入均检查真实返回并支持索引失败回滚；导出含未解决硬约束的地图时强制展示清单并由用户明确确认。
2. **彻底修复压板复位缺陷并支持三模式与多源 AND/OR**：
   - 修复新建压板取消勾选时省略 `releaseReset` 导致 3D 运行层将 `undefined !== false` 误判为离开复位的根因。
   - 原生支持 **持续按压 (`hold`)**、**一次性锁存不复位 (`latch`)**、**切换模式 (`toggle`，仅上升沿切换，持续站立绝不抖动)**，支持触发对象（玩家/箱子/累计重量）、最小触发重量、楼层与垂直接触判定，以及多源 AND/OR 目标状态声明式重算。
3. **可推动、搬运与堆叠方块机制**：
   - 支持配置长宽高、重量、实体碰撞、推动、搬运、攀爬、顶面站立、激活压板、推速、搬运移速倍率、允许堆叠与重置位置；内置 **轻型箱 (1×1×1m, 10kg, 可推可搬)** 与 **重型箱 (40kg, 仅推不可搬)** 预设。
   - 3D 漫游中 `WASD` 推箱、`G` 搬运/放下（隔墙/穿模/落入实体或玩家身体自动拦截）、箱子压住压板后玩家离开不误复位、箱子堆叠与站立支撑完整联动。
4. **可配置攀爬机制与默认关闭的 60Hz 跳跃 + 实测工具**：
   - 左侧新增 **玩家能力与度量** 面板，统一配置身高、半径、眼高、步速/跑速、自动跨步、完整攀爬参数与完整跳跃参数。
   - **跳跃默认严格关闭**（所有旧图与新图默认不可跳，关闭跳跃不影响已开启的攀爬）。
   - 3D 控制器与 **`measure_player_metrics`** 共用 60Hz 固定步长物理（30/60/120fps 高度一致），实测真实跳高、短跳、原地/奔跑跨距、滞空、高度差可达表、胶囊体边缘余量与低天花板裁切。
5. **动态能力可达性分析与 2D 可视化图层**：
   - 区分普通步行、楼梯、自动跨步、攀爬、跳跃、单向下落、箱子辅助攀爬、机关解锁、传送、复杂谜题「需人工验证」（设状态空间与耗时预算，绝不伪造通关）与真正不可达；2D 新增「能力可达」分析图层，选中平台/箱子展示实际高度差与拒绝原因。
6. **完整保留并整合 79 项 Awesome Gamedev Agent Skills + 语义路由**：
   - 完整保留上游 commit `523eb36dee00ab9c4c1d7a5eff1406e49ea5bc10` 全部 **79 份原版 `SKILL.md`**、references、scripts、router、`LICENSE` 与 `NOTICE`；通过 **`query_knowledge_skills`** 实现大模型语义优先的多维路由、按需原版读取（每次最多 3 份）与真实 `skill_audit_log.json` 调用审计。
7. **三模式 Design Critic 与同楼层支线校验**：
   - 支持 **轻量自审 (`light_self_review`)**、**独立 Agent 评审 (`independent_agent`，真正拉起隔离 Cindy 会话；宿主不可用时明确拒绝绝不冒充)** 与 **深度评审 (`deep_review`，附带 3D WebGL 截图与试玩日志)**；修复跨楼层支线奖励误判。
8. **两张全新 3D 可通关内置地图**：
   - **`mechanics-gauntlet`（机制试炼所）**：起承转合 7 阶段综合解谜教学关（主线无需跳跃，可选南侧跳跃挑战翼）。
   - **`metrics-gym`（技术测试场）**：0.5m–2.0m 阶梯、低顶净空陷阱、轻重/堆叠箱、三模式压板与跳跃跨距快速调参场。

## 3D 漫游按键说明（零冲突）

- `WASD`（按住 `Shift` 奔跑）：行走与推动可推动箱子
- `F`：交互机关开关 / 模拟击杀敌人（非漫游 3D 保持聚焦）
- `G`：搬起 / 放下可搬运箱子
- `E`：攀爬箱子或平台边缘（非漫游 3D 保持上升飞行）
- `Space`：跳跃（仅在玩家能力面板开启「启用跳跃」后生效）
- 点击小地图：跨楼层 A* 自动寻路爬楼梯

## 导出能力边界声明

- **GLB (`.glb`)**：**仅导出静态 3D 白盒几何模型**，不包含压板、推搬箱子、攀爬、跳跃等运行逻辑。
- **Unity / UE 白盒包 (`.json`)**：导出白盒几何 + 结构化交互与能力元数据（`playerMetrics`、`measuredJump`、`movable`、`climbable`、`links`、`events`），引擎内需配套导入器/脚本或蓝图还原运行逻辑。
- **地图源 JSON (`.json`)**：完整 `AI_MAP_SPEC v1`（+ v1.5 玩法扩展），可在白盒图台 3D 漫游中实时试玩。
