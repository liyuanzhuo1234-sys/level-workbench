# 白盒图台 · Level Workbench

[2.0.1 返修与验收记录](tests/acceptance-2.0.1.md) · [变更记录](plugin/CHANGELOG.md)

**原作 [BlockoutBench](https://github.com/BlockoutBench/BlockoutBench) 的作者是关卡形态要乐奈。** 本仓库收录基于原作改编的 Cindy 插件 v2.0.1 和独立的引擎导入器源码。

Required Notice: Copyright 2026 关卡形态要乐奈 (lchm2th@foxmail.com)

图台以原作的 AI_MAP_SPEC v1 为基底，升级为通用 AI 驱动三维关卡、自由地形、暗黑式斜俯视/第一人称双视角玩法、程序化美术与实时特效、多轨过场演出、策划审核及离线 HTML 试玩原型工作台，并保留全部原有建筑、潜行、解谜、压板/推箱、动态可达性分析和 79 项上游游戏开发技能。详见[改动记录](plugin/CHANGELOG.md)。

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
