# 白盒图台 2.0.4 定向返修与验收记录（P0 节奏/热力 · P1 美术白盒物件 · P2 HTML 导出）

基线：`739b43e`（`main`），交付版本：`plugin/ghost.json` `2.0.4`。

## 1. 本轮范围与原则

- 不含针对某一张示例地图的特判；节奏/热力复用 `WorkbenchTerrain` 与 `WorkbenchSpatial.collectUnifiedBlockers`，美术外观白盒复用标准 `objects[]` 与 `art[]` 组件校验/预算，导出走原单文件离线试玩运行时。
- 未新增任何宿主权限，未改变清单图标与入口位置。

## 2. 测试执行结果（无头后台环境）

运行环境：Windows 本机，`node` 使用本机 Node v24，Playwright 驱动本机 Microsoft Edge（`msedge`）无头模式 + SwiftShader WebGL。

| 测试文件 | 结果 | 覆盖重点 |
|---|---|---|
| `tests/spatial.cjs`（原有） | PASS | 旧空间/地形/混合底层回归 |
| `tests/nextgen.cjs`（原有） | PASS | NextGen 校验、组件、VFX、剧情节点、预算回归 |
| `tests/brain-and-routing.cjs`（原有） | PASS | 路由、后台工具、导出白名单回归 |
| `tests/editor.cjs`（原有） | PASS | 编辑器交互、区域提案、模式切换回归 |
| `tests/refactor-acceptance.cjs`（原有） | PASS | 混合地图、离线 HTML 构建回归 |
| `tests/browser-acceptance.cjs`（原有，以 `LW_BROWSER_CHANNEL=msedge` 运行） | PASS | 断网 `file://` 下混合图/海岸/沙漠/冰堡操作、演出跳过与连续/单节点一致性 |
| `tests/pacing-unified.cjs`（新增） | PASS | P0 混合上坡/室内/桥梁/桥下隔离、跨层开敞夹层与同层通用耦合、同点三波因果顺序与未刷怪不计开局、Boss 阶段与过场刷怪、全地形热力与分层桥面热力、界面切换/悬停/2D+3D 热力、修改敌人位置/数量/类型后界面与 `validate_and_analyze` 数值一致、旧房间关卡不退化 |
| `tests/visual-export-integrity.cjs`（新增） | PASS | P1 `visual` 与 `art` 校验/32 组件/未知 shape/脚本键拒绝一致、真实 `import_map` 拒绝非法 visual、三角形轮廓顶点不越界、`rotationY` 90 与 π/2、树冠 `overhang` 无多余碰撞、可移动箱子外观随推动同步移动、闸门 `present` 状态切换、缩放/撤销/旋转多边形、纯白盒切换碰撞线段数不变、保存重开；P2 真实后台 `export_whitebox` 导出后 `file://` 断网加载，`floorId` 保留、嵌套备注过滤、外观尺寸与碰撞线段数与导出前一致、F 交互与刷怪触发一致、0 HTTP(S) 请求 |

补充说明：
- 测试机未安装 Google Chrome，原 `tests/browser-acceptance.cjs` 默认 `channel: 'chrome'` 会在本机直接报浏览器不存在；本轮只新增了可选环境变量 `LW_BROWSER_CHANNEL`（默认仍为 `chrome`，不改变其他机器默认行为），用 `LW_BROWSER_CHANNEL=msedge` 跑通同一套原脚本。

## 3. 真实 Cindy 环境安装验收（非模拟宿主）

通过 `ghost_forge_install`（`namespace: "local"`）原位安装 `2.0.4` 到本机实例 `_ns__local__level-workbench`（回执 `action: "updated"`, `version: "2.0.4"`, `enabled: true`）。

- 真实 `ghost_call` 调用 `validate_and_analyze({ key: "starfall-hollow-1230", ... })`：
  - 返回的 `pacingSummary` 带 `basis: "predicted"` 与 `stages` 数组；空间峰值 `peakValue=4.59 @132m`（来自真实坡面地面与统一遮挡），阶段序列按因果排序：开局 → 四波地形敌群（存活数随击杀减少） → `放开那个小女孩！`（过场 `spawn_wave` 刷出 Boss，`waveCount: 1`） → `碎星震地`（Boss 50% 血阶段转换） → `击败缚星者 · 乌珥`（击杀节点）。
  - 硬约束 `count: 0`，`goalValidation` 为 `confirmed_completable`。
- 真实 `ghost_call` 调用 `export_whitebox` 导出该地图（按当前已保存版本导出，未回写或覆盖用户在画布上的手动修改）生成离线 HTML：
  - 在断网浏览器 `file://` 加载：0 HTTP(S) 请求、0 页面异常；81 个 `objects[].visual` 外观全部渲染，非 `overhang` 物件 `outsideVertices = 0`（所有网格顶点在各自多边形 `points` 内）；红围巾 `F` 交互触发正常；小地图正常显示地形。
- 真实「系统另存为」对话框实测：
  - **已实测**：通过 Windows UI Automation 在真实画布触发「导出 → 独立 HTML 试玩版」，宿主确实弹出标题为 **`插件「白盒图台」另存为`** 的原生另存为对话框；测试该对话框可正常取消关闭，且不留卡死弹窗。
  - **尚未完成自动化落盘点击**：自动化处理弹窗期间用户正在使用电脑（前台为其他全屏应用），为遵守不抢鼠标/焦点原则，已停止全部鼠标、键盘和窗口置前自动化。因此“在真实对话框里自动填入路径并点保存得到落盘文件”这一步未强行完成，留作用户空闲时手动点击一次即可核对的项（后台 `promptSaveAs: true` 走的正是这条已被验证可弹窗的 `library.saveAs` 链路）。

## 4. 已知限制与诚实边界

1. **节奏与热力均为预测模型**：全部返回 `basis: "predicted"`，界面说明也明确“非试玩日志”。它与 3D 实机漫游的试玩遥测（`playtestLog`、`fullGameplayVerified`）分开。
2. **两套指标并存**：`pacingSummary`（及编辑器曲线/热力）来自统一新引擎；`metrics.pacing`（`evaluateMapMetrics` 内 `peakPosition`、`prePeakRestM` 等）保留给原有 Benchmark/房间指标与回归测试，未改动其语义。
3. **阶段推演范围**：从触发器因果（`spawn_npc`/`spawn_wave`/`move_npc`/`kill`/`kill_all`/`boss_phase`）、过场 `signal` 刷怪和 `storyNodes` 的 `objectives`/`prereqs` 推导顺序与在场存活集合；它是关卡节奏估计，不逐帧模拟玩家走位风筝或精确计时脱战。
4. **外观内接拟合**：默认 `fit: "box"` 在候选内点网格上求最大内接矩形并用 5×5 采样网格验证在多边形内（三角形、旋转矩形、常见凹多边形均不越出 `points`）。极端细颈形不规则轮廓会保守缩到内接矩形尺寸；`overhang: true`（或 `fit: false`）显式声明非碰撞外挑（如树冠）。可用只读诊断 `view3d.visualAudit()` 验证。
5. **特殊物件表现层边界**：可移动箱子把外观作为子网格挂在实时箱子网格上；`gate`/状态物件跟随 `present`/`points`/`height` 并显示状态环；`pressure-plate` 保留原生压板反馈不被替换。

## 5. 2.0.5 补充（Boss 阶段机制压力）

用户反馈“测试关卡 Boss 阶段压力节奏没波动”。定位为两个通用原因：空间曲线只画开局已部署敌人（Boss 为 `initialHidden` 故尾部为 0）；阶段 `p` 只取单一路线锚点的敌人距离压力且完全未计 `damage_area` 机制伤害，Boss 二阶段主要是地面落雷 AoE 而不刷增援怪。

- 阶段 `p` 改为阶段路线遭遇窗口（±12m）内的峰值压力（附 `meanP`），叠加 `damage_area` 的 `damage`/`radius` 推导的预警范围压力（`hazardPressure`，多预警圈按 `top + 0.35×次 + 0.12×三` 可闪避重叠上限计算）。
- 过场 `spawn_wave` 刷出的 Boss 正确生成出场阶段；`boss_phase` 排在 Boss 击杀节点之前；`finale` 节点生成 `resolution` 收尾段（Boss 死亡后压力自然回落）。相邻（路线 12m 内）纯预警触发器合并为一个 `连续预警区` 阶段，避免地砖级微触发刷屏。
- 2.0.5 后台 8 套测试全部通过，并原位安装至真机 `namespace: "local"` 验证 `validate_and_analyze`：阶段序列为 `4.59 / 2.10 / 2.08 / 4.59 / 4.05 → 连续预警区 0.82 → Boss登场 6.00 → 碎星震地 6.93（阶段峰值，hazardCount=5） → Boss战 6.00 → 小满获救收尾 0.00`，`stagePeakLabel: "碎星震地"`。全部标记 `basis: "predicted"`（预测模型，非实测）。
- 验证全程在后台进行，未操作用户桌面。
