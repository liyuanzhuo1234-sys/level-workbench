# 白盒图台 2.0.1 返修与验收

基线为 9dd4b75。测试地图由 tests/refactor-acceptance.cjs 在 exports/ 中构建，仅供验收，未接入离线生成器。使用 Node 20 和 Playwright 1.55 驱动本机 Chrome、Edge。浏览器使用无头 WebGL，未测独立显卡帧率。

## 复现

在仓库根目录运行。浏览器套件需要本机安装 Chrome 和 Edge，以及可供 Node 加载的 playwright 包。可用 npm install --no-save --package-lock=false playwright@1.55.0 安装。

    node plugin/sync_manual_bundle.cjs --check
    node tests/spatial.cjs
    node tests/nextgen.cjs
    node tests/brain-and-routing.cjs
    node tests/editor.cjs
    node tests/refactor-acceptance.cjs
    node tests/browser-acceptance.cjs

最后两条按顺序运行。前一条生成混合图 JSON 和四张离线图，后一条打开文件并保存截图。

## 证据范围

- Node 检查旧五图、24 组建筑方案、三张自然原型、地形边界、上下层、坡面、门与开关、封路前后、预算耗尽和导出白名单。图搜索只推演可达性，不能证明玩家已完成战斗或任务。
- 编辑器通过 Playwright 映射插件静态文件，宿主请求使用模拟响应。鼠标操作轮廓、增删点、笔刷、撤销、两种区域的物件放置，下载 JSON 再导入。绑定事件和进入 3D 使用编辑器接口。山谷和室内的触发区、开关分别触发。未验证真实 Cindy 新包安装、跨设备保存或并发覆盖。
- 离线 Chrome 直接读取 file://，禁用网络并检查 HTTP(S) 请求。第一人称用键盘，路点与战斗使用浏览器内同一试玩控制器分步推进。海岸点亮灯塔，沙漠进入密殿，冰堡开启绞盘进入二层，混合图经拱桥、洞口开关、铁门到室内。混合图还覆盖双视角墙体、桥栏和桥下通行、绕墙追击、攻击扣血、单节点与连续模式、演出预览、取消、自然结束与跳过的玩家及守卫坐标。未逐帧比对全部视觉轨和任意自定义奖励。
- 独立会话在模拟宿主生成山谷、沙漠和冰堡，地形面数分别为 3、1、3，房间数为 0、1、2。山谷局部修改后重读到修订 2。冰堡的旧房间图不包含坡道，诊断另列房间图数据并以混合空间结果报告可达房间。

## 保留边界

自由轮廓画笔针对多边形轮廓。显式三角网格使用顶点和三角形定义实际形状，任意拓扑重建仍需结构化修改 mesh。规则高度场使用自身采样间距。小于导航采样间隔的窄道、复杂单向落差和多机关联动需要人工复核。建筑专用的楼梯、攀爬和搬箱仍有各自的运行适配。离线生成器支持有限组合，复杂剧情、任意建筑布局需要在线共创。Unity 和 UE 未启动引擎验证，GLB 只验证几何导出。