# 白盒图台 · Level Workbench

**原作 [BlockoutBench](https://github.com/BlockoutBench/BlockoutBench) 的作者是关卡形态要乐奈。** 本仓库收录基于原作改编的 Cindy 插件 v1.5.11 和独立的引擎导入器源码。

Required Notice: Copyright 2026 关卡形态要乐奈 (lchm2th@foxmail.com)

图台沿用原作的 AI_MAP_SPEC v1、地图校验和 2D/3D 编辑视图，增加了 Cindy 工具接口、设计手册检索、压板与箱子交互、动态可达性分析和关卡评审。v1.5.10 至 v1.5.11 对大型白盒的绘制、阴影和远景细节做了优化。详见[改动记录](plugin/CHANGELOG.md)。

## 从哪里开始

- [插件中文说明](plugin/README.zh-CN.md) · [English](plugin/README.md) · [设计手册](plugin/manual/level-design/MANUAL.md)
- [插件入口](plugin/main.js) 处理 Cindy 工具调用。[界面](plugin/main-view.html) 和 [lib](plugin/lib/) 包含地图、共享逻辑及视图代码。
- [Unity](engine-importers/Unity/Assets/LevelWorkbenchImporter/) 收录 v1.5.9 材质修复版的编辑器源码。[Unreal](engine-importers/Unreal/LevelWorkbenchImporter/) 收录 v1.5.9 的 UE 编辑器插件。两者独立于 Cindy 插件，尚未验证与 v1.5.11 的兼容性。

## 校验与打包

需要 Node.js 22。进入插件目录即可检查内嵌地图、共享逻辑和手册是否与源文件一致。

```sh
cd plugin
node sync_manual_bundle.cjs --check
```

修改源文件后运行 `node sync_manual_bundle.cjs` 重建，再执行上述检查。打包时将 `plugin/` 中的内容压缩为 ZIP，让 `ghost.json` 位于压缩包根目录，保留署名和许可文件。安装需要 Cindy 0.1.169 或更高版本。

## 署名与许可

上游参考版本为 [BlockoutBench 058d504](https://github.com/BlockoutBench/BlockoutBench/tree/058d5043bbd2c6c54995ea266bcf7a0cc2b730f9)。按原作者的[许可声明](plugin/BlockoutBench/LICENSE.md)，原作代码采用 PolyForm Noncommercial 1.0.0，文档、规范及示例地图采用 CC BY-NC 4.0。**商业使用需另行取得原作者授权。**

随附 [Three.js 声明](plugin/BlockoutBench/THIRD_PARTY_NOTICES.md) 和 [Awesome Gamedev Agent Skills 署名](plugin/external-skills/NOTICE)。各组件沿用各自许可，详见[来源清单](plugin/LICENSE.md)。
