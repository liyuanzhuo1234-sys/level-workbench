/* Cindy mainView & side-by-side taskView adapter for Level Workbench v1.5.9.
   Features:
   - 4-mode onboarding navigation (Browse -> Build & Link -> 3D Walkthrough -> AI Co-Design)
   - Visual Build & Mechanism Palette (add/delete elements, drag/resize, 2-click linking, undo)
   - First-time Quick-Start Guide (persisted via /kv) + live contextual Guide Banner
   - Host unified model & reasoning effort picker (window.cindyUI.pickModel + brain fallback)
   - Discuss-first -> tool generate & validate -> side-by-side continuous iteration via Cindy tasks
   - /app-context locale (zh-CN / en fallback) and Light/Dark theme sync */
(() => {
  'use strict';

  const CHANNEL_NAME = 'level-workbench-v1';
  const $ = id => document.getElementById(id);
  const urlParams = new URLSearchParams(location.search);
  const taskViewSessionId = urlParams.get('session') || null;

  const I18N = {
    en: {
      appTitle: 'Level Workbench',
      navBrowse: '① Browse',
      navBuild: '② Build & Link',
      navWalk: '③ 3D Walk',
      aiBtn: '④ 💬 AI Co-Design',
      guideToggle: 'Guide',
      jumpSession: '↗ Open Co-Design Chat',
      copyLink: 'Copy Link',
      importJson: 'Import JSON',
      exportMenu: 'Export ▾',
      exportSvg: 'SVG Plan',
      exportHtml: '🎮 Offline Playtest (.html)',
      exportUnity: 'Unity Whitebox (.json)',
      exportGlb: '3D Model (.glb)',
      exportUe: 'UE5 Whitebox (.json)',
      exportJson: 'Current Map JSON',
      exportCopyJson: '📋 Copy Current Map JSON',
      exportReveal: '📂 Reveal Last Export in Folder',
      grpAdd: 'Add',
      addRoom: '+ Room',
      addDoor: '+ Door',
      addWindow: '+ Window',
      addCover: '+ Cover',
      addSwitch: '+ Switch',
      addTriggerZone: '+ Zone',
      addPlate: '+ Plate',
      addCrateLight: '+ Light Crate',
      addCrateHeavy: '+ Heavy Crate',
      addPlatform: '+ Platform',
      addGate: '+ Gate',
      addLoot: '+ Loot',
      addEnemy: '+ Enemy',
      addStairs: '+ Stairs',
      addLadder: '+ Ladder',
      addExtract: '+ Extract',
      grpModify: 'Arrange & Link',
      btnDragResize: '✋ Drag / Resize',
      btnLink: '🔗 Link Mechanism',
      btnUndo: '↩ Undo',
      btnDeleteSel: '🗑 Delete',
      qgTitle1: '1. Add, Move & Resize',
      qgBody1: 'Open "② Build & Link" to place rooms, doors, covers, enemies or stairs. Drag to move, pull blue corner dots to resize, Delete to remove (Ctrl+Z to undo).',
      qgTitle2: '2. 7 Triggers × 7 Events',
      qgBody2: 'Select any switch, zone, enemy or room to wire Press-F interact, enter zone, pressure plate, kill/clear room, capture progress, or stealth sight to doors, NPC moves, alerts, spawns, or teleports.',
      qgTitle3: '3. Interactive 3D Walk & AI Co-Design',
      qgBody3: 'Click "③ 3D Walk" to playtest live: press F near switches/enemies, step on plates, dodge stealth cones, click minimap for stair A*, or click ↺ Reset.',
      qgDismiss: 'Got it, hide',
      exitTool: 'Exit Tool (Esc)',
      styleDiscuss: '💬 Discuss First (Align Plan -> Build)',
      styleDraft: '⚡ Draft First -> Iterate',
      styleContest: 'Concept Contest · Pick One of Three',
      contestPlaceholder: 'Describe the theme and constraints; AI compares three concepts and builds only the winner…',
      contestOfflineDisabled: 'Concept Contest requires Cindy AI co-design; offline seed cannot judge creative proposals.',
      attachCurrent: 'Attach current map & notes',
      startSession: '🚀 Start Cindy Co-Design Chat',
      continueSession: '💬 Send to Bound Chat',
      copyToChat: '📋 Copy Context for Left Chat',
      offlineSeed: 'Offline Seed',
      working: 'Working…',
      chip1: 'Warehouse Extraction (Discuss)',
      chip2: '2F Mechanism Boss (Discuss)',
      chip3: '3F Sunken Temple',
      briefPlaceholderDiscuss: 'Describe your level idea (AI will discuss topology, pacing & trade-offs with you first before generating)…',
      briefPlaceholderDraft: 'Describe your level idea (AI will generate a validated v1 blockout on the canvas, then continue iterating with you)…',
      briefPlaceholderContinue: 'Write feedback for the next iteration (your selected room, 2D edits & review notes are included automatically)…',
      modelDefault: 'Model & Effort: Default ▾',
      modelClearLabel: 'Follow Plugin Default',
      panelMaps: 'Maps',
      mapsHint: 'Switch built-in samples or drafts; or click "④ 💬 AI Co-Design" above to build & iterate with Cindy.',
      pasteJson: 'Paste AI JSON',
      autoSnap: 'Auto-snap geometry on import',
      importPasted: 'Import JSON',
      panelLayers: 'Layers',
      panelPlayerMetrics: 'Player Capabilities',
      layersTip: 'Toggle canvas layers; turn on "Links" for mechanism arrows or "Reachability" for dynamic capability analysis.',
      panelExits: 'Exits',
      panelNotes: 'Review Notes',
      notesExport: 'Export JSON',
      notesCopy: 'Copy for AI',
      notesClear: 'Clear',
      panelOutline: 'Outline',
      panelHealth: 'Validation',
      styleSchema: 'Schematic',
      stylePlan: 'Floorplan',
      toolEdit: 'Edit',
      toolLink: 'Link',
      toolUndo: 'Undo',
      toolMeasure: 'Measure',
      toolNote: 'Note',
      toolCompare: 'Compare',
      toolStats: 'Stats',
      viewPersp: 'Perspective',
      viewIso: 'Overview',
      viewWalk: 'Walkthrough',
      walkAuto: '▶ Tour',
      walkReset: '↺ Reset',
      toggleCut: 'Cutaway',
      toggleIsoWalls: 'Show walls',
      toggleShadow: 'Shadows',
      toggleQuestGuide: 'Quest guidance',
      toggleTrail: 'Movement trail',
      toggleDebugMarkers: 'Debug markers',
      toggleLod: 'Simplify distance',
      toggleMini: 'Minimap',
      fitAll: 'Fit',
      compareBase: 'Baseline',
      compareImport: 'Import…',
      save: 'Save',
      cancel: 'Cancel',
      panelPacing: 'Pacing',
      paceOcc: 'Wall Occlusion',
      paceModeBtn: 'Stage Waves',
      collapse: 'Collapse',
      panelSelected: 'Properties & Links',
      clear: 'Clear',
      inspectorHint: 'Click any room, object, enemy, door or stair on the map to edit properties, link mechanisms, walk there in 3D, or delete.',
      panelMapInfo: 'Map Info',
      kindLegend: 'Kind Legend',
      levelsTitle: 'Vertical Floors',
      designNotesTitle: 'Design Notes',
      dropHint: 'Drop JSON file to import',
      shortcuts: 'Guide & Shortcuts',
      focusPrefix: 'Focus: ',
      sessionBadgePlugin: 'Linked Chat: ',
      sessionBadgeUser: 'Live Synced With Left Chat',
      statusEmptyBrief: 'Enter a level idea or feedback message first.',
      statusSaved: '2D edits synced to Cindy storage (AI will read your latest layout).',
      statusAgentUpdated: 'Live updated from Cindy chat: ',
      statusCopied: 'Copied focused map context & notes — paste into the left chat to continue iterating.',
      statusStarted: 'Started Cindy co-design session: ',
      statusContinued: 'Sent follow-up feedback to bound design session.',
      statusPickerUnavailable: 'Model picker unavailable here; open inside Cindy desktop v0.1.169+.',
      guideBrowse: '💡 Browse Mode · Click any element to edit properties/links on the right, or click "② Build & Link" above to add, drag, resize & connect mechanisms.',
      guideEditEmpty: '✋ Drag & Resize Mode · Drag rooms/objects/enemies/doors/stairs to move; select a rectangle and drag blue corners to resize (Shift for fine snap).',
      guideEditSel: '✋ Selected "{name}" · Drag to move, pull blue corners to resize, edit properties/links on the right, or press Delete (Ctrl+Z to undo).',
      guidePlace: '➕ Placing "{kind}": click anywhere on the map to place (hold Shift to place multiple; Esc to cancel).',
      guidePlaceDoor: '➕ Placing "Door": click within 4m of any room wall to auto-snap onto the wall (Esc to cancel).',
      guidePlaceEnemy: '➕ Placing "Enemy": click inside an existing room to place and bind it to that room (Esc to cancel).',
      guideLinkStep1: '🔗 Mechanism Link (Step 1/2): Click a TRIGGER SOURCE first (switch/object, enemy, or room).',
      guideLinkStep2: '🔗 Mechanism Link (Step 2/2): Source "{name}" selected → click a TARGET door or gate/object to connect (Esc to cancel).',
      guideMeasure: '📏 Measure Mode: click points to measure distance & walk time; click start point for area; double-click / Enter to finish.',
      guideNote: '📌 Review Note Mode: click anywhere (or on an entity) to pin a design review note.',
      guidePatrolPick: '🟠 Pick Patrol Point: click on the floor where the enemy should patrol to (Esc to cancel).',
      guideWalk3d: '🚶 3D Playtest Walk: WASD to move & climb stairs · Press F near switches/enemies to trigger or defeat · step on zones/plates · click minimap for A* · click ↺ Reset anytime.',
      guideView3d: '🎥 3D Inspect & Edit: WASD to fly · right-drag to look · click "② Build & Link" to place, drag, resize & link directly in 3D · or "③ 3D Walk" to playtest.',
      placeNames: {
        room: 'Room', door: 'Door', window: 'Window', cover: 'Cover', interaction: 'Switch', 'trigger-zone': 'Trigger Zone',
        'pressure-plate': 'Pressure Plate', 'crate-light': 'Light Crate (10kg)', 'crate-heavy': 'Heavy Crate (40kg)', platform: 'High Platform (2m)',
        gate: 'Gate', loot: 'Loot', enemy: 'Enemy', stairs: 'Stairs', ladder: 'Vertical Ladder', extract: 'Extract Pad',
      },
    },
    'zh-CN': {
      appTitle: '白盒图台',
      navBrowse: '① 浏览看图',
      navBuild: '② 编辑搭建',
      navWalk: '③ 3D 漫游',
      aiBtn: '④ 💬 AI 共创',
      guideToggle: '新手指南',
      jumpSession: '↗ 回到共创对话',
      copyLink: '复制链接',
      importJson: '导入 JSON',
      exportMenu: '导出 ▾',
      exportSvg: 'SVG 平面图',
      exportHtml: '🎮 独立 HTML 试玩版 (.html)',
      exportUnity: 'Unity 白盒包 (.json)',
      exportGlb: '3D 白盒模型 (.glb)',
      exportUe: 'UE 白盒包 (.json)',
      exportJson: '当前地图 JSON',
      exportCopyJson: '📋 复制当前地图 JSON',
      exportReveal: '📂 在文件夹中查看最近导出',
      grpAdd: '添加元素',
      addRoom: '＋ 房间',
      addDoor: '＋ 门',
      addWindow: '＋ 窗户',
      addCover: '＋ 掩体',
      addSwitch: '＋ 开关',
      addTriggerZone: '＋ 触发区',
      addPlate: '＋ 压板',
      addCrateLight: '＋ 轻箱',
      addCrateHeavy: '＋ 重箱',
      addPlatform: '＋ 高台',
      addGate: '＋ 闸门',
      addLoot: '＋ 补给',
      addEnemy: '＋ 敌人',
      addStairs: '＋ 楼梯',
      addLadder: '＋ 梯子',
      addExtract: '＋ 撤离点',
      grpModify: '摆放与连线',
      btnDragResize: '✋ 拖动/缩放',
      btnLink: '🔗 机关连线',
      btnUndo: '↩ 撤销',
      btnDeleteSel: '🗑 删除选中',
      qgTitle1: '1. 增删与摆放',
      qgBody1: '点「② 编辑搭建」选房间/门/掩体/敌人/楼梯，点击地图放置；选中后拖动移动、拖四角蓝点缩放，Delete 删除（Ctrl+Z 撤销）。',
      qgTitle2: '2. 7 种触发方式 × 7 种事件',
      qgBody2: '选中开关/触发区/敌人/房间，在右侧设置按 F 交互、进入绊线、踩压踏板、击杀/清房、占点读条或潜行视锥，绑定开关门、NPC 移动/警戒、伏击刷怪或传送。',
      qgTitle3: '3. 3D 实机交互漫游 & AI 共创',
      qgBody3: '点「③ 3D 漫游」第一人称试玩：走近开关或敌人按 F 键实时触发机关/模拟击杀，支持踩踏板、潜行躲视锥、点小地图爬楼梯与「↺ 重置试玩」。',
      qgDismiss: '知道了，收起',
      exitTool: '退出当前工具 (Esc)',
      styleDiscuss: '💬 沟通先行（先对齐方案再出图）',
      styleDraft: '⚡ 先出初版白盒再迭代',
      styleContest: '竞稿模式 · 三案选一',
      contestPlaceholder: '描述主题与约束，AI 比较三个方案，只搭建优胜白盒…',
      contestOfflineDisabled: '竞稿需要 Cindy AI 共创；离线底图无法评判创意方案。',
      attachCurrent: '附带当前图与批注',
      startSession: '🚀 开启 Cindy 共创对话',
      continueSession: '💬 发回当前会话继续聊',
      copyToChat: '📋 复制给左侧聊天',
      offlineSeed: '离线起底图',
      working: '处理中…',
      chip1: '仓库撤离（沟通先行）',
      chip2: '双层机关 Boss（沟通先行）',
      chip3: '三层立体神殿',
      briefPlaceholderDiscuss: '描述你的关卡想法（AI 会先与你沟通空间拓扑、节奏与取舍，确认后再生成白盒并同步画布）…',
      briefPlaceholderDraft: '描述你的关卡想法（AI 会先生成 0 错第一版白盒到画布，再陪你持续沟通迭代）…',
      briefPlaceholderContinue: '输入本轮迭代想法（将自动附带你刚选中的实体、2D 拖拽改动与评审批注发回对话）…',
      modelDefault: '模型与思考强度：跟随默认 ▾',
      modelClearLabel: '跟随插件默认配置',
      panelMaps: '地图列表',
      mapsHint: '点击切换内置示例或草稿；也可以点上方「④ 💬 AI 共创」让 Cindy 边聊边生成新地图。',
      pasteJson: '粘贴 AI 输出的 JSON',
      autoSnap: '导入时自动吸附修正',
      importPasted: '导入这段 JSON',
      panelLayers: '显示图层',
      panelPlayerMetrics: '玩家能力与度量',
      layersTip: '勾选可开关画布元素；打开「机关连线」查看紫色控制箭头，打开「能力可达」查看动态可达性。',
      panelExits: '撤离点',
      panelNotes: '评审批注',
      notesExport: '导出 JSON',
      notesCopy: '复制给 AI',
      notesClear: '清空',
      panelOutline: '元素大纲',
      panelHealth: '结构校验',
      styleSchema: '示意',
      stylePlan: '平面图',
      toolEdit: '编辑',
      toolLink: '连线',
      toolUndo: '撤销',
      toolMeasure: '测量',
      toolNote: '批注',
      toolCompare: '对比',
      toolStats: '统计',
      viewPersp: '透视',
      viewIso: '俯览',
      viewWalk: '漫游',
      walkAuto: '▶ 巡游',
      walkReset: '↺ 重置试玩',
      toggleCut: '剖切',
      toggleIsoWalls: '显示墙体',
      toggleShadow: '阴影',
      toggleQuestGuide: '主线指引',
      toggleTrail: '移动轨迹',
      toggleDebugMarkers: '调试标记',
      toggleLod: '远景简化',
      toggleMini: '小地图',
      fitAll: '全图',
      compareBase: '对比基准',
      compareImport: '导入…',
      save: '保存',
      cancel: '取消',
      panelPacing: '压力节奏',
      paceOcc: '墙体遮挡',
      paceModeBtn: '波次节奏',
      collapse: '收起',
      panelSelected: '属性与机关',
      clear: '清除',
      inspectorHint: '点击地图上的房间、物件、敌人、门或楼梯，即可在此修改属性、设置机关连线、3D 漫游至此或删除。',
      panelMapInfo: '地图说明',
      kindLegend: '种类说明',
      levelsTitle: '竖向分层',
      designNotesTitle: '设计说明',
      dropHint: '松开即导入地图 JSON',
      shortcuts: '操作指南与快捷键',
      focusPrefix: '聚焦：',
      sessionBadgePlugin: '已绑对话：',
      sessionBadgeUser: '已实时同步左侧聊天',
      statusEmptyBrief: '请先输入关卡想法或本轮修改意见。',
      statusSaved: '2D 改动已自动同步到插件存储（左侧 AI 随时可读最新布局）。',
      statusAgentUpdated: '已实时同步对话更新：',
      statusCopied: '已复制当前选区与批注上下文，可直接粘贴进左侧聊天继续迭代。',
      statusStarted: '已开启 Cindy 共创对话：',
      statusContinued: '已发回绑定的共创会话，等待大模型回复。',
      statusPickerUnavailable: '当前环境不支持宿主选模器，请在 Cindy 桌面端 v0.1.169+ 中打开。',
      guideBrowse: '💡 当前：浏览模式 · 点击地图元素在右侧查看/编辑属性与机关，或点上方「② 编辑搭建」增删元素与设置机关连线。',
      guideEditEmpty: '✋ 拖动/缩放模式 · 拖动任意房间/物件/敌人/门/楼梯移动位置（拖房间连带屋内敌人）；点击选中后拖四角蓝点调整大小。',
      guideEditSel: '✋ 已选中「{name}」· 拖动本体移动，拖四角蓝点缩放，右侧改属性/绑机关，或按 Delete 删除（Ctrl+Z 撤销）。',
      guidePlace: '➕ 放置「{kind}」：点击地图任意位置放置（按住 Shift 可连续放，Esc 取消）。',
      guidePlaceDoor: '➕ 放置「门」：点击任意房间墙边 4m 内会自动贴墙放置（Esc 取消）。',
      guidePlaceEnemy: '➕ 放置「敌人」：请点击已有房间内部放置并自动归属该房间（Esc 取消）。',
      guideLinkStep1: '🔗 机关连线（第 1/2 步）：请先点击【触发源】（机关开关/物件、敌人 或 房间）。',
      guideLinkStep2: '🔗 机关连线（第 2/2 步）：已选触发源「{name}」→ 请点击【目标】（门 或 闸门/物件）完成连线，Esc 取消。',
      guideMeasure: '📏 测量模式：单击加点量距离与步行耗时，点回起点量面积，双击 / Enter 结束。',
      guideNote: '📌 批注模式：点击地图或任意元素放置评审意见钉。',
      guidePatrolPick: '🟠 点选巡逻点：点击地图（2D 或 3D 楼面均可）指定敌人巡逻终点，Esc 取消。',
      guideWalk3d: '🚶 3D 实机试玩：WASD 行走爬楼梯 · 走近开关/敌人按 F 交互或模拟击杀 · 踩踏板/躲视锥 · 点小地图跨层寻路 · 点「↺ 重置试玩」随时重来。',
      guideView3d: '🎥 3D 审图与编辑：WASD 飞行 · 右键环视 · 点上方「② 编辑搭建」可直接在 3D 中放置、拖动、缩放与连线 · 点「③ 3D 漫游」实机试玩。',
      placeNames: {
        room: '房间', door: '门', window: '窗户', cover: '掩体', interaction: '机关开关', 'trigger-zone': '触发区',
        'pressure-plate': '压板', 'crate-light': '轻型箱子 (10kg)', 'crate-heavy': '重型箱子 (40kg)', platform: '高台 (2m)',
        gate: '闸门', loot: '补给/宝箱', enemy: '敌人', stairs: '楼梯', ladder: '竖直梯子', extract: '撤离点',
      },
    },
  };

  let currentLang = 'en';
  let designStyle = 'discuss';
  const contestKeyword = brief => /^\s*(?:竞稿模式\s*[:：]|\/contest(?:\s+|[:：]))/i.test(String(brief || ''));
  const contestActive = () => designStyle === 'contest' || contestKeyword($('aiBriefInput')?.value);
  let savedRoute = null;
  let guideDismissed = false;
  let tasksCaps = { available: false, remoteRoutes: false, messageContext: false };
  let bindings = { bySession: {}, byMap: {} };
  let mapMetaByKey = {}; // key -> { revision, lastEditor, historyCount }
  const BUILTIN_MAP_KEYS = new Set(Object.keys(window.WORKBENCH_MAPS || {}));
  const HIDDEN_MAPS_STORAGE_KEY = 'wb-hidden-builtin-maps';
  const readHiddenMapsLocal = () => {
    try {
      const raw = localStorage.getItem(HIDDEN_MAPS_STORAGE_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.filter(k => typeof k === 'string') : [];
    } catch { return []; }
  };
  const writeHiddenMapsLocal = list => {
    try {
      const clean = [...new Set((list || []).filter(k => typeof k === 'string'))];
      if (clean.length) localStorage.setItem(HIDDEN_MAPS_STORAGE_KEY, JSON.stringify(clean));
      else localStorage.removeItem(HIDDEN_MAPS_STORAGE_KEY);
    } catch { /* ignore */ }
  };
  let userPickedTheme = false;
  let brainConnected = false;
  const CLIENT_ID = `view-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const mapSaveQueues = new Map(); // key -> per-map serialized save queue state

  function resolveLang(rawLocale) {
    return String(rawLocale || '').toLowerCase().startsWith('zh') ? 'zh-CN' : 'en';
  }

  function t(key) {
    return (I18N[currentLang] && I18N[currentLang][key]) || I18N.en[key] || key;
  }

  function entityDisplayName(id) {
    const wb = window.__workbench;
    if (!wb?.state?.data || !id) return id || '';
    const d = wb.state.data;
    const all = [
      ...(d.rooms || []), ...(d.objects || []), ...(d.enemies || []),
      ...(d.doors || []), ...(d.routes || []), ...(d.stairs || []),
      ...(d.water || []), ...(d.links || []),
    ];
    const found = all.find(x => x.id === id);
    return found?.name || id;
  }

  function formatRouteLabel(route) {
    if (!route || !route.model) return t('modelDefault');
    const shortModel = String(route.model).split('/').pop();
    const parts = [shortModel];
    if (route.effort) parts.push(route.effort);
    if (route.fastMode === 'ultrafast') parts.push('Ultrafast');
    else if (route.fastMode === true) parts.push('Fast');
    const prefix = currentLang === 'zh-CN' ? '模型：' : 'Model: ';
    return `${prefix}${parts.join(' · ')} ▾`;
  }

  function activeSessionBinding() {
    const wb = window.__workbench;
    const mapKey = wb?.state?.key || null;
    if (taskViewSessionId) {
      return bindings.bySession?.[taskViewSessionId] || { sessionId: taskViewSessionId, mapKey, isPluginTask: false };
    }
    if (mapKey && bindings.byMap?.[mapKey]) {
      return bindings.byMap[mapKey];
    }
    return null;
  }

  function syncBuildAndGuideUi() {
    const wb = window.__workbench;
    const st = wb?.state || {};
    const is3d = st.mode === '3d';
    const view3dMode = wb?.view3d?.camera?.view || 'persp';
    const isWalk = is3d && view3dMode === 'walk';
    const tool = st.tool || null;
    const placeKind = st.placeKind || null;
    const buildBar = $('buildBar');
    const inBuildMode = !isWalk && (!buildBar?.hidden || ['edit', 'place', 'link', 'patrol-pick'].includes(tool));

    // Sync 4-mode top nav
    const navStates = [
      ['navBrowseBtn', !isWalk && !inBuildMode],
      ['navBuildBtn', inBuildMode],
      ['navWalkBtn', isWalk],
    ];
    for (const [id, active] of navStates) {
      const el = $(id);
      if (!el) continue;
      el.classList.toggle('active', active);
      el.setAttribute('aria-pressed', String(active));
    }

    // Sync build palette active states
    document.querySelectorAll('#buildBar [data-place]').forEach(btn => {
      const on = tool === 'place' && placeKind === btn.dataset.place;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    if ($('buildDragBtn')) {
      const on = tool === 'edit';
      $('buildDragBtn').classList.toggle('active', on);
      $('buildDragBtn').setAttribute('aria-pressed', String(on));
    }
    if ($('buildLinkBtn')) {
      const on = tool === 'link';
      $('buildLinkBtn').classList.toggle('active', on);
      $('buildLinkBtn').setAttribute('aria-pressed', String(on));
    }
    if ($('buildUndoBtn')) {
      const n = st.undoStack?.length || 0;
      $('buildUndoBtn').disabled = n === 0;
      $('buildUndoBtn').textContent = n > 0 ? `${t('btnUndo')} (${n})` : t('btnUndo');
    }
    if ($('buildDeleteBtn')) {
      const selId = st.selected;
      $('buildDeleteBtn').disabled = !selId;
      $('buildDeleteBtn').textContent = selId
        ? `${t('btnDeleteSel')} ${entityDisplayName(selId).slice(0, 8)}`
        : t('btnDeleteSel');
    }

    // Sync live context guide banner
    const banner = $('guideBanner');
    const textEl = $('guideBannerText');
    const exitBtn = $('guideExitToolBtn');
    if (banner && textEl) {
      let msg = t('guideBrowse');
      let cls = '';
      let showExit = false;
      if (isWalk) {
        msg = t('guideWalk3d');
        cls = 'is-active';
      } else if (tool === 'place' && placeKind) {
        if (placeKind === 'door') msg = t('guidePlaceDoor');
        else if (placeKind === 'enemy') msg = t('guidePlaceEnemy');
        else {
          const kindLabel = (I18N[currentLang]?.placeNames || I18N.en.placeNames)[placeKind] || placeKind;
          msg = t('guidePlace').replace('{kind}', kindLabel);
        }
        if (is3d) msg = `[3D] ${msg}`;
        cls = 'is-active';
        showExit = true;
      } else if (tool === 'region') {
        msg = currentLang==='zh-CN' ? '框选同一楼层，完整框入可修改元素。跨界元素锁定。虚线为原状，实线为预览。' : 'Enclose whole items on one floor. Dashed = original, solid = preview.';
        cls = 'is-active';
        showExit = true;
      } else if (tool === 'patrol-pick') {
        msg = is3d ? `[3D] ${t('guidePatrolPick')}` : t('guidePatrolPick');
        cls = 'is-active';
        showExit = true;
      } else if (tool === 'link') {
        msg = st.linkSourceId
          ? t('guideLinkStep2').replace('{name}', entityDisplayName(st.linkSourceId))
          : t('guideLinkStep1');
        if (is3d) msg = `[3D] ${msg}`;
        cls = 'is-link';
        showExit = true;
      } else if (tool === 'edit') {
        msg = st.selected
          ? t('guideEditSel').replace('{name}', entityDisplayName(st.selected))
          : t('guideEditEmpty');
        if (is3d) msg = `[3D] ${msg}`;
        cls = 'is-active';
        showExit = true;
      } else if (tool === 'measure') {
        msg = t('guideMeasure');
        cls = 'is-active';
        showExit = true;
      } else if (tool === 'note') {
        msg = t('guideNote');
        cls = 'is-active';
        showExit = true;
      } else if (is3d) {
        msg = t('guideView3d');
      }
      textEl.textContent = msg;
      banner.classList.toggle('is-active', cls === 'is-active');
      banner.classList.toggle('is-link', cls === 'is-link');
      if (exitBtn) exitBtn.hidden = !showExit;
    }

    // Quick guide toggle button highlight
    if ($('guideToggleBtn') && $('quickGuideCard')) {
      $('guideToggleBtn').classList.toggle('active', !$('quickGuideCard').hidden);
    }
  }

  function syncCoDesignUi() {
    const modelBtn = $('aiModelPickBtn');
    if (modelBtn) modelBtn.textContent = formatRouteLabel(savedRoute);

    const wb = window.__workbench;
    const binding = activeSessionBinding();
    const canDirectContinue = Boolean(binding?.sessionId && binding?.isPluginTask);
    const isUserSideCanvas = Boolean(taskViewSessionId && !canDirectContinue);

    const badge = $('sessionLinkBadge');
    if (badge) {
      if (canDirectContinue) {
        badge.textContent = `${t('sessionBadgePlugin')}${binding.title || binding.sessionId.slice(0, 8)}`;
        badge.hidden = false;
      } else if (isUserSideCanvas) {
        badge.textContent = t('sessionBadgeUser');
        badge.hidden = false;
      } else {
        badge.hidden = true;
      }
    }

    const jumpBtn = $('jumpSessionBtn');
    if (jumpBtn) {
      jumpBtn.hidden = Boolean(taskViewSessionId || !binding?.sessionId);
    }

    const contBtn = $('aiContinueBtn');
    if (contBtn) contBtn.hidden = !canDirectContinue || contestActive();
    const attach = $('aiAttachMapChk');
    if (attach) attach.disabled = contestActive();
    const offline = $('aiOfflineSeedBtn');
    if (offline) { offline.disabled = contestActive(); offline.title = contestActive() ? t('contestOfflineDisabled') : ''; }

    const copyCtxBtn = $('aiCopyCtxBtn');
    if (copyCtxBtn) copyCtxBtn.hidden = !isUserSideCanvas;

    const input = $('aiBriefInput');
    if (input) {
      if (contestActive()) input.placeholder = t('contestPlaceholder');
      else if (canDirectContinue) input.placeholder = t('briefPlaceholderContinue');
      else input.placeholder = designStyle === 'draft' ? t('briefPlaceholderDraft') : t('briefPlaceholderDiscuss');
    }

    const focusBadge = $('aiFocusBadge');
    if (focusBadge) {
      if (wb?.state?.key && (wb.state.selected || $('aiAttachMapChk')?.checked || canDirectContinue || isUserSideCanvas)) {
        const focus = wb.state.selected ? `${wb.state.key} › ${wb.state.selected}` : wb.state.key;
        focusBadge.textContent = `${t('focusPrefix')}${focus}`;
        focusBadge.hidden = false;
      } else {
        focusBadge.hidden = true;
      }
    }

    syncBuildAndGuideUi();
  }

  function applyLocale(rawLocale) {
    currentLang = resolveLang(rawLocale);
    document.documentElement.lang = currentLang;
    document.querySelectorAll('[data-i18n]').forEach(el => {
      const k = el.getAttribute('data-i18n');
      if (k && I18N[currentLang]?.[k]) el.textContent = t(k);
    });
    syncCoDesignUi();
  }

  async function refreshAppContext() {
    try {
      const res = await fetch('/app-context');
      if (!res.ok) return;
      const payload = await res.json();
      const ctx = payload?.context || {};
      applyLocale(ctx.uiLocale ?? ctx.locale ?? 'en');
    } catch {
      applyLocale('en');
    }
  }

  function detectHostDarkTheme() {
    if (userPickedTheme) return;
    const cs = getComputedStyle(document.documentElement).colorScheme || '';
    let dark = false;
    if (cs.includes('dark') && !cs.includes('light')) {
      dark = true;
    } else {
      const bg = getComputedStyle(document.documentElement).getPropertyValue('--surface').trim()
        || getComputedStyle(document.documentElement).getPropertyValue('--panel-bg').trim();
      const m = bg.match(/^#([0-9a-f]{6})$/i);
      if (m) {
        const n = parseInt(m[1], 16);
        const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
        dark = lum < 0.45;
      }
    }
    const desired = dark ? 'dark' : 'light';
    if (document.documentElement.dataset.theme !== desired) {
      window.__workbench?.setTheme?.(desired, false);
    }
  }

  async function persistKvPatch(patch) {
    try {
      const curRes = await fetch('/kv');
      const cur = curRes.ok ? (await curRes.json() || {}) : {};
      const next = { ...(typeof cur === 'object' && cur ? cur : {}), ...patch };
      await fetch('/kv', { method: 'PUT', body: JSON.stringify(next) });
    } catch { /* ignore outside Cindy */ }
  }

  // Wake + BroadcastChannel RPC with retry & deduplication
  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL_NAME) : null;
  const pending = new Map();

  async function requestBrain(action, payload = {}, { timeoutMs = 45000 } = {}) {
    if (!channel) throw new Error('BroadcastChannel unavailable');
    try { await fetch('/wake'); } catch { /* ignore outside Cindy */ }
    const reqId = `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    return new Promise((resolve, reject) => {
      let attempts = 0;
      const sendOnce = () => {
        attempts += 1;
        channel.postMessage({ type: 'ui-request', reqId, action, ...payload });
      };
      const retryTimer = setInterval(() => {
        if (attempts >= 5) { clearInterval(retryTimer); return; }
        sendOnce();
      }, 450);
      const timeoutTimer = setTimeout(() => {
        clearInterval(retryTimer);
        pending.delete(reqId);
        reject(new Error('Brain request timed out'));
      }, timeoutMs);
      pending.set(reqId, {
        resolve: msg => { clearInterval(retryTimer); clearTimeout(timeoutTimer); pending.delete(reqId); resolve(msg); },
        reject: err => { clearInterval(retryTimer); clearTimeout(timeoutTimer); pending.delete(reqId); reject(err); },
      });
      sendOnce();
    });
  }

  function setStatus(text, isError = false) {
    const el = $('aiStatusText');
    if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('is-error', Boolean(isError));
  }

  /**
   * Unified external/host map update guard (P1-B architectural invariant).
   * EVERY external map update (map-updated, focus-canvas, hydrateFromHost, conflict-load-latest, rollback)
   * routes through this single function so unsaved local edits are NEVER silently overwritten.
   */
  function applyIncomingMapUpdate(opts = {}) {
    const wb = window.__workbench;
    const {
      key,
      data,
      revision = null,
      lastEditor = null,
      source = 'external',
      sessionId = null,
      originClientId = null,
      focusId = null,
      forceSwitch = false,
      allowOverwriteLocal = false,
      historyCount = null,
      revisions = null,
      preserveSelection = false,
      statusMessage = null,
      suppressLoad = false,
    } = opts;
    if (!wb || !key || !data) return { applied: false, reason: 'invalid' };

    // 1) Session scope filter when running inside a session-bound task tab
    if (taskViewSessionId && sessionId && sessionId !== taskViewSessionId && source !== 'user-ui-save' && !allowOverwriteLocal) {
      return { applied: false, reason: 'other-session' };
    }

    // 2) Self-echo suppression (preserve local undo stack & selection while refreshing revision metadata)
    if (originClientId && originClientId === CLIENT_ID && !allowOverwriteLocal) {
      if (Number.isSafeInteger(revision)) {
        mapMetaByKey[key] = {
          revision,
          lastEditor: lastEditor || 'user',
          historyCount: Number.isSafeInteger(historyCount) ? historyCount : (mapMetaByKey[key]?.historyCount || 0),
          revisions: Array.isArray(revisions) ? revisions : (mapMetaByKey[key]?.revisions || []),
        };
        syncRevisionUi();
        renderSaveStatusUi();
      }
      if (focusId && wb.state?.key === key) wb.select?.(focusId);
      return { applied: false, reason: 'self-echo' };
    }

    // 3) Unsaved-edit / saving / error / conflict protection — NEVER silently overwrite local modifications!
    const q = mapSaveQueues.get(key);
    const hasUnsavedLocal = Boolean(q && (q.dirty || q.saving || q.state === 'error' || q.state === 'conflict'));
    if (hasUnsavedLocal && !allowOverwriteLocal) {
      const revTxt = Number.isSafeInteger(revision) ? `rev ${revision}` : '新版本';
      const who = lastEditor || (String(source).startsWith('agent') ? 'agent' : '其他窗口');
      q.state = 'conflict';
      q.conflictInfo = {
        currentRevision: revision ?? q.conflictInfo?.currentRevision ?? null,
        lastEditor: who,
        latestData: data,
        source,
        message: source === 'agent-focus'
          ? `收到聚焦请求 '${key}'（${revTxt}），已保留本地未保存修改；可先保存/覆盖，或载入宿主版本。`
          : `地图 '${key}' 收到来自 ${who} 的外部更新（${revTxt}），但本地仍有未保存修改。`,
      };
      // Non-destructive focus highlight on the already-open map without clobbering its data
      if (focusId && wb.state?.key === key) wb.select?.(focusId);
      renderSaveStatusUi();
      setStatus(q.conflictInfo.message, true);
      return { applied: false, reason: 'unsaved-local-conflict', conflict: true };
    }

    // 4) Stale revision guard (never downgrade a clean map to an older revision unless explicitly rolling back)
    const knownRev = mapMetaByKey[key]?.revision;
    if (!allowOverwriteLocal && Number.isSafeInteger(revision) && Number.isSafeInteger(knownRev) && revision < knownRev) {
      if (forceSwitch && wb.maps[key] && wb.state?.key !== key) {
        wb.loadMap(key, wb.maps[key]);
      }
      if (focusId && wb.state?.key === key) wb.select?.(focusId);
      return { applied: false, reason: 'stale-revision' };
    }

    // 5) Switching away from ANOTHER active map that has unsaved local edits: flush it before switching!
    const prevKey = wb.state?.key;
    const willSwitchMap = !suppressLoad && prevKey && prevKey !== key && (forceSwitch || source !== 'user-ui-save');
    if (willSwitchMap) {
      const prevQ = mapSaveQueues.get(prevKey);
      if (prevQ && (prevQ.dirty || prevQ.timer)) {
        flushMapSave(prevKey).catch(() => {});
      }
    }

    // 6) Commit incoming snapshot, clear queue state, update revision metadata, and load if active/requested
    wb.maps[key] = data;
    if (Number.isSafeInteger(revision)) {
      mapMetaByKey[key] = {
        revision,
        lastEditor: lastEditor || (source === 'rollback' || source === 'user-ui-save' ? 'user' : 'agent'),
        historyCount: Number.isSafeInteger(historyCount)
          ? historyCount
          : ((mapMetaByKey[key]?.historyCount || 0) + 1),
        revisions: Array.isArray(revisions) ? revisions : (mapMetaByKey[key]?.revisions || []),
      };
    }
    if (q) {
      if (q.timer) { clearTimeout(q.timer); q.timer = null; }
      q.state = 'saved';
      q.dirty = false;
      q.pendingData = null;
      q.lastError = null;
      q.conflictInfo = null;
      if (Number.isSafeInteger(revision)) q.lastSavedRevision = revision;
    }
    wb.renderMapList?.();

    const shouldReloadActive = !suppressLoad && (
      forceSwitch ||
      (source === 'user-ui-save'
        ? (prevKey === key)
        : (!taskViewSessionId || !sessionId || sessionId === taskViewSessionId))
    );
    if (shouldReloadActive) {
      const prevSel = wb.state?.selected;
      wb.loadMap(key, data);
      if (focusId) wb.select?.(focusId);
      else if (preserveSelection && prevSel) wb.select?.(prevSel);
    } else if (focusId && wb.state?.key === key) {
      wb.select?.(focusId);
    }

    syncCoDesignUi();
    syncPlayerMetricsUi();
    syncRevisionUi();
    renderSaveStatusUi();
    if (statusMessage) {
      setStatus(statusMessage);
    } else if (String(source).startsWith('agent')) {
      setStatus(`${t('statusAgentUpdated')}${data?.meta?.title || key}`);
    } else if (source === 'user-ui-save') {
      setStatus(`已从另一窗口实时同步最新改动：${data?.meta?.title || key}`);
    }
    return { applied: true };
  }

  if (channel) {
    channel.onmessage = ev => {
      const msg = ev?.data;
      if (!msg) return;
      if (msg.type === 'region-proposal') window.dispatchEvent(new CustomEvent('workbench:proposal',{detail:msg}));
      if (msg.type === 'host-context-changed') {
        const ctx = msg.context || {};
        applyLocale(ctx.uiLocale ?? ctx.locale ?? 'en');
        return;
      }
      if (msg.type === 'ui-response' && pending.has(msg.reqId)) {
        brainConnected = true;
        pending.get(msg.reqId).resolve(msg);
        return;
      }
      if (msg.type === 'binding-updated' && msg.bindings) {
        bindings = msg.bindings;
        syncCoDesignUi();
        return;
      }
      if (msg.type === 'map-updated' && msg.key && msg.data) {
        brainConnected = true;
        applyIncomingMapUpdate({
          key: msg.key,
          data: msg.data,
          revision: Number.isSafeInteger(msg.revision) ? msg.revision : null,
          lastEditor: msg.lastEditor || null,
          historyCount: Number.isSafeInteger(msg.historyCount) ? msg.historyCount : null,
          revisions: Array.isArray(msg.revisions) ? msg.revisions : null,
          source: msg.source || 'external',
          sessionId: msg.sessionId || null,
          originClientId: msg.originClientId || null,
          preserveSelection: msg.source === 'user-ui-save',
        });
        return;
      }
      if (msg.type === 'map-deleted' && msg.key) {
        if (msg.originClientId && msg.originClientId === CLIENT_ID) return;
        applyLocalMapRemoval(msg.key, { statusMessage: `地图 '${msg.key}' 已在其他窗口中删除。` });
        return;
      }
      if (msg.type === 'focus-canvas' && msg.key && msg.data) {
        brainConnected = true;
        applyIncomingMapUpdate({
          key: msg.key,
          data: msg.data,
          revision: Number.isSafeInteger(msg.revision) ? msg.revision : null,
          lastEditor: msg.lastEditor || null,
          historyCount: Number.isSafeInteger(msg.historyCount) ? msg.historyCount : null,
          source: msg.source || 'agent-focus',
          sessionId: msg.sessionId || null,
          originClientId: msg.originClientId || null,
          focusId: msg.focusId || null,
          forceSwitch: true,
        });
      }
    };
  }

  async function saveRouteToHost(route) {
    savedRoute = route || null;
    syncCoDesignUi();
    await persistKvPatch({ route: savedRoute });
    requestBrain('save-route', { route: savedRoute }, { timeoutMs: 5000 }).catch(() => {});
  }

  async function openNativeModelPicker() {
    const btn = $('aiModelPickBtn');
    if (typeof window.cindyUI?.pickModel === 'function') {
      const rect = btn.getBoundingClientRect();
      const opts = {
        anchor: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        allowRemote: tasksCaps.remoteRoutes === true,
        ...(savedRoute ? { initial: savedRoute } : {}),
        ...(window.cindyUI.supportsClearOption ? { clearOption: { label: t('modelClearLabel'), selected: !savedRoute } } : {}),
      };
      const result = await window.cindyUI.pickModel(opts);
      if (result?.ok && result.cleared) {
        await saveRouteToHost(null);
      } else if (result?.ok && result.route) {
        await saveRouteToHost(result.route);
      }
      return;
    }
    try {
      const res = await requestBrain('pick-model-fallback', {}, { timeoutMs: 60000 });
      if (res?.ok && res.route) {
        await saveRouteToHost(res.route);
      } else if (res?.errorCode === 'UNSUPPORTED') {
        setStatus(t('statusPickerUnavailable'), true);
      }
    } catch {
      setStatus(t('statusPickerUnavailable'), true);
    }
  }

  async function hydrateFromHost() {
    const wb = window.__workbench;
    try {
      const kvRes = await fetch('/kv');
      if (kvRes.ok) {
        const kv = await kvRes.json();
        if (kv && kv.route) savedRoute = kv.route;
        if (kv && kv.guideDismissed === true) {
          guideDismissed = true;
          if ($('quickGuideCard')) $('quickGuideCard').hidden = true;
        }
        syncCoDesignUi();
      }
    } catch { /* ignore outside Cindy */ }

    try {
      const resp = await requestBrain('sync-state', { sessionId: taskViewSessionId }, { timeoutMs: 6000 });
      if (resp?.ok) {
        if (resp.bindings) bindings = resp.bindings;
        if (resp.mapMeta) {
          for (const [mk, mv] of Object.entries(resp.mapMeta)) {
            const mq = mapSaveQueues.get(mk);
            if (!mq || (!mq.dirty && !mq.saving && mq.state !== 'error' && mq.state !== 'conflict')) {
              mapMetaByKey[mk] = mv;
            }
          }
        }
        if (resp.tasksCaps) tasksCaps = resp.tasksCaps;
        if (!savedRoute && resp.savedRoute) savedRoute = resp.savedRoute;
        if (wb && Array.isArray(resp.hiddenMaps)) {
          writeHiddenMapsLocal(resp.hiddenMaps);
          for (const hk of resp.hiddenMaps) {
            if (!resp.savedMaps?.[hk] && wb.maps?.[hk]) {
              applyLocalMapRemoval(hk);
            }
          }
        }
        if (wb && resp.savedMaps) {
          const hashMap = window.__wbWantedHashMap || new URLSearchParams(location.hash.replace(/^#/, '')).get('map');
          window.__wbWantedHashMap = null;
          const boundKey = taskViewSessionId ? bindings.bySession?.[taskViewSessionId]?.mapKey : null;
          const targetKey = (boundKey && resp.savedMaps[boundKey])
            ? boundKey
            : ((hashMap && resp.savedMaps[hashMap])
              ? hashMap
              : (wb.state?.key && resp.savedMaps[wb.state.key] ? wb.state.key : null));
          for (const [k, data] of Object.entries(resp.savedMaps)) {
            const meta = resp.mapMeta?.[k] || null;
            applyIncomingMapUpdate({
              key: k,
              data,
              revision: Number.isSafeInteger(meta?.revision) ? meta.revision : null,
              lastEditor: meta?.lastEditor || null,
              historyCount: Number.isSafeInteger(meta?.historyCount) ? meta.historyCount : null,
              revisions: Array.isArray(meta?.revisions) ? meta.revisions : null,
              source: 'host-hydrate',
              suppressLoad: k !== targetKey,
              forceSwitch: k === targetKey,
            });
          }
        }
      }
    } catch { /* static preview fallback */ }
    syncCoDesignUi();
    syncRevisionUi();
    renderSaveStatusUi();
  }

  function currentReviewNotes() {
    const wb = window.__workbench;
    return Array.isArray(wb?.state?.data?.reviewNotes) ? wb.state.data.reviewNotes : [];
  }

  function bindWorkflowAndBuildUi() {
    const buildBar = $('buildBar');
    const quickGuide = $('quickGuideCard');

    // In narrow side-by-side taskView, default quick guide hidden to keep canvas spacious
    if (taskViewSessionId && window.innerWidth < 1100 && quickGuide) {
      quickGuide.hidden = true;
    }

    $('navBrowseBtn')?.addEventListener('click', async () => {
      const wb = window.__workbench;
      if (buildBar) buildBar.hidden = true;
      if (wb?.state?.mode === '3d') await wb.setMode('2d');
      if (wb?.state?.tool) wb.setTool(null, { silent: true });
      syncBuildAndGuideUi();
    });

    const ensureEditableView = wb => {
      if (wb?.state?.mode === '3d' && wb.view3d?.camera?.view === 'walk') {
        wb.view3d?.setView?.('persp');
      }
    };

    $('navBuildBtn')?.addEventListener('click', () => {
      const wb = window.__workbench;
      ensureEditableView(wb);
      if (buildBar) buildBar.hidden = false;
      if (wb && !['edit', 'place', 'link', 'patrol-pick'].includes(wb.state.tool)) {
        wb.setTool('edit', { silent: true });
      }
      syncBuildAndGuideUi();
    });

    $('navWalkBtn')?.addEventListener('click', async () => {
      const wb = window.__workbench;
      if (buildBar) buildBar.hidden = true;
      if (!wb) return;
      if (wb.state.tool) wb.setTool(null, { silent: true });
      // Trigger immediate background flush without blocking 3D entry if host is slow/offline
      flushAllSaves();
      await wb.setMode('3d');
      wb.view3d?.setView?.('walk');
      syncBuildAndGuideUi();
    });

    $('view3dBtn')?.addEventListener('click', () => {
      flushAllSaves();
    }, true);

    $('guideToggleBtn')?.addEventListener('click', () => {
      if (!quickGuide) return;
      quickGuide.hidden = !quickGuide.hidden;
      syncBuildAndGuideUi();
    });

    $('dismissGuideBtn')?.addEventListener('click', async () => {
      guideDismissed = true;
      if (quickGuide) quickGuide.hidden = true;
      syncBuildAndGuideUi();
      await persistKvPatch({ guideDismissed: true });
    });

    $('guideExitToolBtn')?.addEventListener('click', () => {
      window.__workbench?.setTool?.(null, { silent: true });
      syncBuildAndGuideUi();
    });

    // Build palette buttons (work in both 2D and 3D persp/iso)
    document.querySelectorAll('#buildBar [data-place]').forEach(btn => {
      btn.addEventListener('click', () => {
        const wb = window.__workbench;
        if (!wb) return;
        ensureEditableView(wb);
        wb.setPlaceMode?.(btn.dataset.place);
        syncBuildAndGuideUi();
      });
    });

    $('buildDragBtn')?.addEventListener('click', () => {
      const wb = window.__workbench;
      if (!wb) return;
      ensureEditableView(wb);
      wb.setTool?.('edit');
      syncBuildAndGuideUi();
    });

    $('buildLinkBtn')?.addEventListener('click', () => {
      const wb = window.__workbench;
      if (!wb) return;
      ensureEditableView(wb);
      wb.setLinkMode?.();
      syncBuildAndGuideUi();
    });

    $('buildUndoBtn')?.addEventListener('click', () => {
      window.__workbench?.undoEdit?.();
      syncBuildAndGuideUi();
    });

    $('buildDeleteBtn')?.addEventListener('click', () => {
      const wb = window.__workbench;
      if (wb?.state?.selected) wb.deleteEntity?.(wb.state.selected);
      syncBuildAndGuideUi();
    });

    window.addEventListener('workbench:tool-changed', () => {
      const wb = window.__workbench;
      const tool = wb?.state?.tool;
      const isWalk = wb?.state?.mode === '3d' && wb?.view3d?.camera?.view === 'walk';
      if (['edit', 'place', 'link'].includes(tool) && !isWalk && buildBar) buildBar.hidden = false;
      syncBuildAndGuideUi();
      syncCoDesignUi();
    });
    window.addEventListener('workbench:mode-changed', ev => {
      const wb = window.__workbench;
      if (ev?.detail?.mode === '3d' && ev?.detail?.view === 'walk') {
        if (buildBar) buildBar.hidden = true;
        if (wb?.state?.tool) wb.setTool(null, { silent: true });
      }
      syncBuildAndGuideUi();
    });
  }

  function bindCoDesignBar() {
    const toggleBtn = $('aiGenToggleBtn');
    const bar = $('aiGenBar');
    const discussBtn = $('aiStyleDiscussBtn');
    const draftBtn = $('aiStyleDraftBtn');
    const contestBtn = $('aiStyleContestBtn');
    const pickBtn = $('aiModelPickBtn');
    const attachChk = $('aiAttachMapChk');
    const input = $('aiBriefInput');
    const startBtn = $('aiStartBtn');
    const continueBtn = $('aiContinueBtn');
    const copyCtxBtn = $('aiCopyCtxBtn');
    const offlineBtn = $('aiOfflineSeedBtn');
    const jumpBtn = $('jumpSessionBtn');

    if (taskViewSessionId) {
      const mainEl = document.querySelector('.wb-main');
      if (mainEl && window.innerWidth < 1100) {
        mainEl.classList.add('hide-left', 'hide-right');
      }
    }

    const setStyle = next => {
      designStyle = ['draft','contest'].includes(next) ? next : 'discuss';
      discussBtn.classList.toggle('active', designStyle === 'discuss');
      discussBtn.setAttribute('aria-pressed', String(designStyle === 'discuss'));
      draftBtn.classList.toggle('active', designStyle === 'draft');
      draftBtn.setAttribute('aria-pressed', String(designStyle === 'draft'));
      contestBtn.classList.toggle('active', designStyle === 'contest');
      contestBtn.setAttribute('aria-pressed', String(designStyle === 'contest'));
      syncCoDesignUi();
    };

    toggleBtn.addEventListener('click', () => {
      bar.hidden = !bar.hidden;
      toggleBtn.setAttribute('aria-expanded', String(!bar.hidden));
      syncCoDesignUi();
      if (!bar.hidden) input.focus();
    });
    discussBtn.addEventListener('click', () => setStyle('discuss'));
    draftBtn.addEventListener('click', () => setStyle('draft'));
    contestBtn.addEventListener('click', () => setStyle(designStyle === 'contest' ? 'discuss' : 'contest'));
    input.addEventListener('input', syncCoDesignUi);
    pickBtn.addEventListener('click', openNativeModelPicker);
    attachChk.addEventListener('change', syncCoDesignUi);

    document.querySelectorAll('.wb-ai-chip').forEach(btn => {
      btn.addEventListener('click', () => {
        input.value = btn.getAttribute('data-brief') || btn.textContent;
        setStyle('discuss');
        input.focus();
      });
    });

    async function startNewCoDesign() {
      const brief = (input.value || '').trim();
      if (!brief) { setStatus(t('statusEmptyBrief'), true); return; }
      const wb = window.__workbench;
      const isContest = contestActive();
      const attach = Boolean(!isContest && attachChk.checked && wb?.state?.key);
      startBtn.disabled = true;
      const prevLabel = startBtn.textContent;
      startBtn.textContent = t('working');
      setStatus('');
      try {
        await flushAllSaves();
        const resp = await requestBrain('start-codesign-session', {
          brief,
          style: isContest ? 'contest' : designStyle,
          route: savedRoute,
          ...(attach ? { mapKey: wb.state.key, mapData: wb.state.data, selectedId: wb.state.selected || null, notes: currentReviewNotes() } : {}),
        }, { timeoutMs: 30000 });
        if (!resp?.ok) {
          setStatus(resp?.message || 'Failed to start Cindy co-design session', true);
          return;
        }
        if (resp.bindings) bindings = resp.bindings;
        input.value = '';
        if (isContest) setStyle('discuss'); // one opt-in for this creation, not every later request
        syncCoDesignUi();
        setStatus(`${t('statusStarted')}${resp.title || resp.taskId}`);
      } catch (err) {
        setStatus(err?.message || String(err), true);
      } finally {
        startBtn.disabled = false;
        startBtn.textContent = prevLabel;
      }
    }

    async function continueBoundSession() {
      const brief = (input.value || '').trim();
      if (!brief) { setStatus(t('statusEmptyBrief'), true); return; }
      const binding = activeSessionBinding();
      if (!binding?.sessionId || !binding?.isPluginTask) return;
      const wb = window.__workbench;
      continueBtn.disabled = true;
      const prevLabel = continueBtn.textContent;
      continueBtn.textContent = t('working');
      setStatus('');
      try {
        await flushAllSaves();
        const resp = await requestBrain('continue-codesign-session', {
          taskId: binding.sessionId,
          brief,
          route: savedRoute,
          mapKey: wb?.state?.key || binding.mapKey || null,
          mapData: wb?.state?.data || null,
          selectedId: wb?.state?.selected || null,
          notes: currentReviewNotes(),
          focusTask: !taskViewSessionId,
        }, { timeoutMs: 30000 });
        if (!resp?.ok) {
          setStatus(resp?.message || 'Failed to continue session', true);
          return;
        }
        input.value = '';
        setStatus(t('statusContinued'));
      } catch (err) {
        setStatus(err?.message || String(err), true);
      } finally {
        continueBtn.disabled = false;
        continueBtn.textContent = prevLabel;
      }
    }

    async function copyContextForUserChat() {
      const wb = window.__workbench;
      const brief = (input.value || '').trim();
      const lines = [];
      if (brief) lines.push(contestActive() && !contestKeyword(brief) ? '竞稿模式：' + brief : brief);
      if (contestActive()) {
        lines.push('Use level-workbench plan_design_intent with creationMode: contest, submit_design_contest, then build only the winning NEW map.');
      } else {
        if (wb?.state?.key) lines.push(`[Level Canvas] mapKey: ${wb.state.key}${wb.state.selected ? `, selected: ${wb.state.selected}` : ''}`);
        const notes = currentReviewNotes();
        if (notes.length) lines.push(`Review notes: ${JSON.stringify(notes)}`);
        lines.push('Please read latest map via level-workbench get_edit_context / get_map, discuss or apply_patch, and refresh the canvas.');
      }
      try {
        await navigator.clipboard.writeText(lines.join('\n'));
        setStatus(t('statusCopied'));
      } catch {
        setStatus(lines.join(' '), false);
      }
    }

    async function runOfflineSeed() {
      if (contestActive()) { setStatus(t('contestOfflineDisabled'), true); return; }
      const brief = (input.value || '').trim() || (currentLang === 'zh-CN' ? '双层遗迹副本，带机关和撤离点' : 'Two-floor ruins with mechanism and extraction');
      const wb = window.__workbench;
      if (!window.LevelPipeline) return;
      const built = window.LevelPipeline.buildOfflineDraftFromBrief(brief);
      const slug = `seed-${Date.now().toString(36)}`;
      if (wb) {
        wb.maps[slug] = built.data;
        wb.renderMapList?.();
        wb.loadMap(slug, built.data);
      }
      attachChk.checked = true;
      queueMapSave(slug, built.data, { reason: 'offline-seed', immediate: true });
      syncCoDesignUi();
      setStatus(
        currentLang === 'zh-CN'
          ? `离线底图已生成：${built.data.meta.title}（已自动勾选「附带当前图」，可直接点「开启 Cindy 共创对话」让 AI 接着改）`
          : `Offline seed ready: ${built.data.meta.title} (attached — click Start Cindy Co-Design Chat to iterate with AI)`
      );
    }

    startBtn.addEventListener('click', startNewCoDesign);
    continueBtn.addEventListener('click', continueBoundSession);
    copyCtxBtn.addEventListener('click', copyContextForUserChat);
    offlineBtn.addEventListener('click', runOfflineSeed);

    jumpBtn.addEventListener('click', async () => {
      const binding = activeSessionBinding();
      if (!binding?.sessionId) return;
      try {
        const res = await requestBrain('focus-session', { sessionId: binding.sessionId }, { timeoutMs: 5000 });
        if (!res?.ok) setStatus(res?.message || 'Unable to jump to session', true);
      } catch (err) {
        setStatus(err?.message || String(err), true);
      }
    });

    input.addEventListener('keydown', ev => {
      if (ev.key !== 'Enter') return;
      ev.preventDefault();
      if (!continueBtn.hidden && !contestActive()) continueBoundSession();
      else startNewCoDesign();
    });
  }

  // === v1.5.1 Per-Map Serialized Save Queue, Visible Save State & Conflict Recovery (Zero Silent Loss) ===
  function cloneSnapshot(data) {
    return JSON.parse(JSON.stringify(data));
  }

  function getSaveQueue(key) {
    if (!mapSaveQueues.has(key)) {
      mapSaveQueues.set(key, {
        key,
        state: 'idle', // 'idle' | 'unsaved' | 'saving' | 'saved' | 'error' | 'conflict'
        dirty: false,
        saving: false,
        timer: null,
        pendingData: null,
        pendingReason: null,
        inFlightPromise: null,
        lastError: null,
        conflictInfo: null,
        lastSavedRevision: null,
        lastSavedAt: null,
      });
    }
    return mapSaveQueues.get(key);
  }

  function renderSaveStatusUi() {
    const badge = $('saveStateBadge');
    const retryBtn = $('saveRetryBtn');
    const conflictBar = $('saveConflictBar');
    const conflictMsg = $('saveConflictMsg');
    const wb = window.__workbench;
    const activeKey = wb?.state?.key || null;
    const q = activeKey ? mapSaveQueues.get(activeKey) : null;
    const meta = activeKey ? mapMetaByKey[activeKey] : null;
    const st = q?.state || (meta ? 'saved' : 'idle');

    if (badge) {
      badge.dataset.saveState = st;
      if (st === 'idle') {
        badge.hidden = true;
        badge.textContent = '';
      } else if (st === 'unsaved') {
        badge.hidden = false;
        badge.textContent = currentLang === 'zh-CN' ? '● 未保存' : '● Unsaved';
        badge.title = '有待同步的本地修改';
      } else if (st === 'saving') {
        badge.hidden = false;
        badge.textContent = currentLang === 'zh-CN' ? '↻ 正在保存…' : '↻ Saving…';
        badge.title = '正在持久化到 Cindy 存储';
      } else if (st === 'saved') {
        badge.hidden = false;
        const rev = meta?.revision ?? q?.lastSavedRevision;
        badge.textContent = currentLang === 'zh-CN'
          ? (rev ? `✓ 已保存 rev ${rev}` : '✓ 已保存')
          : (rev ? `✓ Saved rev ${rev}` : '✓ Saved');
        badge.title = '所有修改已持久化，切换地图或重新加载不会丢失';
      } else if (st === 'error') {
        badge.hidden = false;
        badge.textContent = currentLang === 'zh-CN' ? '⚠ 保存失败' : '⚠ Save failed';
        badge.title = q?.lastError || '保存失败';
      } else if (st === 'conflict') {
        badge.hidden = false;
        badge.textContent = currentLang === 'zh-CN' ? '⚠ 版本冲突' : '⚠ Conflict';
        badge.title = q?.conflictInfo?.message || '检测到并发版本冲突';
      }
    }
    if (retryBtn) {
      retryBtn.hidden = st !== 'error';
      retryBtn.disabled = Boolean(q?.saving);
    }
    if (conflictBar && conflictMsg) {
      const showConflict = st === 'conflict' && Boolean(q?.conflictInfo);
      conflictBar.hidden = !showConflict;
      if (showConflict) {
        conflictMsg.textContent = q.conflictInfo.message || '检测到版本冲突，请选择处理方式：';
      }
    }
  }

  function queueMapSave(key, data, { reason = 'edit', immediate = false, debounceMs = 280 } = {}) {
    if (!key || !data) return;
    const q = getSaveQueue(key);
    q.pendingData = cloneSnapshot(data);
    q.pendingReason = reason;
    q.dirty = true;
    q.lastError = null;
    if (q.state !== 'saving') q.state = 'unsaved';
    if (q.timer) {
      clearTimeout(q.timer);
      q.timer = null;
    }
    renderSaveStatusUi();
    if (immediate) {
      return flushMapSave(key);
    } else {
      q.timer = setTimeout(() => {
        q.timer = null;
        flushMapSave(key);
      }, debounceMs);
    }
    return null;
  }

  async function flushMapSave(key, { forceOverwrite = false, timeoutMs = 8000 } = {}) {
    if (!key) return { ok: true, skipped: true };
    const q = mapSaveQueues.get(key);
    if (!q) return { ok: true, skipped: true };
    if (q.timer) {
      clearTimeout(q.timer);
      q.timer = null;
    }
    if (q.saving && q.inFlightPromise) {
      await q.inFlightPromise;
      if (!q.dirty && !forceOverwrite) return { ok: q.state === 'saved', state: q.state };
    }
    if (!q.dirty && !forceOverwrite) {
      return { ok: true, skipped: true, state: q.state };
    }
    const wb = window.__workbench;
    const payloadData = q.pendingData || (wb?.maps?.[key] ? cloneSnapshot(wb.maps[key]) : null);
    if (!payloadData) {
      q.dirty = false;
      renderSaveStatusUi();
      return { ok: false, error: 'No map snapshot available' };
    }
    q.pendingData = null;
    q.dirty = false;
    q.saving = true;
    q.state = 'saving';
    q.lastError = null;
    renderSaveStatusUi();

    const runSave = async () => {
      try {
        const expectedRev = mapMetaByKey[key]?.revision;
        const res = await requestBrain('save-map', {
          key,
          data: payloadData,
          sessionId: taskViewSessionId,
          clientId: CLIENT_ID,
          ...(forceOverwrite ? { forceOverwrite: true } : (Number.isSafeInteger(expectedRev) ? { expectedRevision: expectedRev } : {})),
        }, { timeoutMs });
        if (res?.ok) {
          brainConnected = true;
          mapMetaByKey[key] = {
            revision: res.revision || (expectedRev || 0) + 1,
            lastEditor: res.lastEditor || 'user',
            historyCount: Number.isSafeInteger(res.historyCount)
              ? res.historyCount
              : Math.max(0, (res.revision || (expectedRev || 0) + 1) - 1),
            revisions: Array.isArray(res.revisions) ? res.revisions : (mapMetaByKey[key]?.revisions || []),
          };
          q.lastSavedRevision = mapMetaByKey[key].revision;
          q.lastSavedAt = Date.now();
          q.lastError = null;
          q.conflictInfo = null;
          if (!q.dirty) {
            q.state = 'saved';
            setStatus(t('statusSaved'));
          }
          return { ok: true, key, revision: mapMetaByKey[key].revision };
        }
        if (res?.errorCode === 'CONFLICT_DETECTED') {
          if (!q.pendingData) q.pendingData = payloadData;
          q.dirty = true;
          q.state = 'conflict';
          q.conflictInfo = {
            currentRevision: res.currentRevision ?? null,
            lastEditor: res.lastEditor || 'other',
            latestData: res.latestData || null,
            message: res.message || `地图 '${key}' 存在版本冲突。`,
          };
          setStatus(q.conflictInfo.message, true);
          return { ok: false, errorCode: 'CONFLICT_DETECTED', conflict: q.conflictInfo };
        }
        const errMsg = res?.message || res?.error || '保存未返回成功确认';
        if (!q.pendingData) q.pendingData = payloadData;
        q.dirty = true;
        q.state = 'error';
        q.lastError = errMsg;
        setStatus(`保存失败（${key}）：${errMsg} — 请点击顶部「重试保存」`, true);
        return { ok: false, error: errMsg };
      } catch (err) {
        const errMsg = err?.message || String(err) || '保存请求超时或连接中断';
        if (!q.pendingData) q.pendingData = payloadData;
        q.dirty = true;
        q.state = 'error';
        q.lastError = errMsg;
        setStatus(`保存失败（${key}）：${errMsg} — 请点击顶部「重试保存」`, true);
        return { ok: false, error: errMsg };
      } finally {
        q.saving = false;
        q.inFlightPromise = null;
        syncRevisionUi();
        renderSaveStatusUi();
      }
    };

    q.inFlightPromise = runSave();
    const result = await q.inFlightPromise;
    // If newer edits arrived while this save was in flight, flush them immediately in order!
    if (result?.ok && q.dirty && q.state !== 'error' && q.state !== 'conflict') {
      return flushMapSave(key, { timeoutMs });
    }
    return result;
  }

  function commitActiveInputBeforeSave() {
    const el = document.activeElement;
    if (el && ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) && el.closest('#inspector, #wbQuickEdit, #wbLinkBox, #playerMetricsPanel')) {
      try { el.blur(); } catch { /* ignore */ }
    }
  }

  async function flushAllSaves({ timeoutMs = 8000 } = {}) {
    commitActiveInputBeforeSave();
    const keys = [];
    for (const [k, q] of mapSaveQueues.entries()) {
      if (q.dirty || q.saving || q.timer) keys.push(k);
    }
    if (!keys.length) return { ok: true, flushed: [] };
    const results = await Promise.all(keys.map(k => flushMapSave(k, { timeoutMs })));
    return { ok: results.every(r => r?.ok), flushed: keys, results };
  }

  window.addEventListener('workbench:map-mutated', ev => {
    syncBuildAndGuideUi();
    syncPlayerMetricsUi();
    syncRevisionUi();
    const detail = ev?.detail;
    if (!detail?.key || !detail?.data) return;
    const isImport = detail.reason === 'import';
    const savePromise = queueMapSave(detail.key, detail.data, { reason: detail.reason || 'edit', immediate: isImport });
    if (isImport && savePromise && typeof savePromise.then === 'function') {
      savePromise.then(res => {
        const wb = window.__workbench;
        if (res?.ok) {
          const revLabel = Number.isSafeInteger(res.revision) ? `（rev ${res.revision}）` : '';
          setStatus(`已导入并保存地图「${detail.key}」${revLabel}`);
          wb?.toast?.(`已导入并保存地图「${detail.key}」${revLabel}`);
        } else if (res?.errorCode === 'CONFLICT_DETECTED') {
          wb?.toast?.(`地图「${detail.key}」已载入画布，但保存发生版本冲突（未覆盖宿主版本）`);
        } else {
          wb?.toast?.(`地图「${detail.key}」已载入画布，但保存失败：${res?.error || '未返回确认'}（可点顶部「重试保存」）`);
        }
      });
    }
  });

  $('saveRetryBtn')?.addEventListener('click', async () => {
    const key = window.__workbench?.state?.key;
    if (key) await flushMapSave(key);
  });

  $('saveConflictLoadBtn')?.addEventListener('click', async () => {
    const wb = window.__workbench;
    const key = wb?.state?.key;
    const q = key ? mapSaveQueues.get(key) : null;
    if (!wb || !key || !q) return;
    let latest = q.conflictInfo?.latestData || null;
    if (!latest) {
      try {
        const resp = await requestBrain('sync-state', { sessionId: taskViewSessionId }, { timeoutMs: 6000 });
        if (resp?.ok && resp.savedMaps?.[key]) {
          latest = resp.savedMaps[key];
          if (resp.mapMeta?.[key]) mapMetaByKey[key] = resp.mapMeta[key];
        }
      } catch (err) {
        setStatus(`拉取最新版失败：${err?.message || err}`, true);
        return;
      }
    }
    if (!latest) {
      setStatus('未能获取最新地图数据，请稍后重试。', true);
      return;
    }
    applyIncomingMapUpdate({
      key,
      data: latest,
      revision: Number.isSafeInteger(q.conflictInfo?.currentRevision) ? q.conflictInfo.currentRevision : null,
      lastEditor: q.conflictInfo?.lastEditor || 'agent',
      source: 'conflict-load-latest',
      forceSwitch: true,
      allowOverwriteLocal: true,
      statusMessage: `已载入 '${key}' 最新版本。`,
    });
  });

  $('saveConflictForceBtn')?.addEventListener('click', async () => {
    const key = window.__workbench?.state?.key;
    if (!key) return;
    await flushMapSave(key, { forceOverwrite: true });
  });

  // === v1.5.0 Player Metrics & Live 60Hz Jump Measurement Panel ===
  function syncPlayerMetricsUi() {
    const wb = window.__workbench;
    const G = window.WorkbenchGeometry;
    if (!wb?.state?.data || !G?.normalizePlayerMetrics) return;
    const pm = G.normalizePlayerMetrics(wb.state.data.meta?.player || {});
    const setVal = (id, v) => { const el = $(id); if (el && document.activeElement !== el) el.value = String(v); };
    const setChk = (id, v) => { const el = $(id); if (el) el.checked = Boolean(v); };
    setVal('pmHeight', pm.height);
    setVal('pmRadius', pm.radius);
    setVal('pmEye', pm.eyeHeight);
    setVal('pmWalkSpd', pm.walkSpeed);
    setVal('pmRunSpd', pm.runSpeed);
    setVal('pmStepH', pm.stepHeight);

    setChk('pmClimbOn', pm.climb.enabled);
    setChk('pmClimbChain', pm.climb.allowChained);
    setChk('pmClimbGeneric', pm.climb.allowGenericObstacles);
    setChk('pmClimbTagOnly', pm.climb.requireClimbableTag);
    setVal('pmClimbMin', pm.climb.minHeight);
    setVal('pmClimbMax', pm.climb.maxHeight);
    setVal('pmClimbDist', pm.climb.detectDistance);
    setVal('pmClimbDur', pm.climb.duration);
    setVal('pmClimbDepth', pm.climb.minLedgeDepth);
    setVal('pmClimbHead', pm.climb.headroom);
    setVal('pmClimbMode', pm.climb.triggerMode);

    setChk('pmJumpOn', pm.jump.enabled);
    setChk('pmJumpRun', pm.jump.allowRunJump);
    setChk('pmJumpVar', pm.jump.variableJumpHeight);
    setChk('pmJumpDbl', pm.jump.allowDoubleJump);
    setVal('pmJumpPrimary', pm.jump.primaryParam);
    setVal('pmJumpH', pm.jump.targetHeight);
    setVal('pmJumpV0', pm.jump.initialVelocity);
    setVal('pmJumpG', pm.jump.gravity);
    setVal('pmJumpFallM', pm.jump.fallGravityMultiplier);
    setVal('pmJumpAir', pm.jump.airControl);
    setVal('pmJumpMaxFall', pm.jump.maxFallSpeed);
    setVal('pmJumpBuf', pm.jump.jumpBufferSec);
    setVal('pmJumpCoyote', pm.jump.coyoteTimeSec);

    if ($('pmJumpH')) $('pmJumpH').disabled = pm.jump.primaryParam === 'initialVelocity';
    if ($('pmJumpV0')) $('pmJumpV0').disabled = pm.jump.primaryParam === 'targetHeight';
    if ($('pmJumpBadge')) $('pmJumpBadge').textContent = pm.jump.enabled ? `跳:开 ${pm.jump.targetHeight}m` : '跳:关';

    const box = $('pmJumpMeasureBox');
    if (box && G.measureJumpMetrics) {
      const m = G.measureJumpMetrics(pm);
      const disp = pm.jump.enabled ? m : (m.previewWhenEnabled || m);
      const statusTxt = pm.jump.enabled
        ? `<b>跳跃已启用（${m.fixedTickHz}Hz · airControl=${m.airControl} 实测）</b>`
        : '<b>跳跃默认关闭</b>（当前控制器跳高 0m / 跨距 0m；下方为开启后的 60Hz 实测预览）';
      const rows = [
        ['实测最大跳高 / 理想公式', `${disp.actualApexM}m / ${m.idealFormulaApexM}m`],
        ['短跳高度 (可变跳高)', disp.shortHopApexM !== null ? `${disp.shortHopApexM}m` : '未开启'],
        ['空中水平速度 (步 / 跑)', `${disp.airWalkSpeedMs}m/s / ${disp.airRunSpeedMs}m/s`],
        ['步行 / 奔跑有效跨距', `${disp.effectiveGapWalkM}m / ${disp.effectiveGapRunM}m`],
        ['滞空时间 / 最高点耗时', `${disp.airtimeSec}s / ${disp.apexTimeSec}s`],
        ['参考余量 (70%主线 / 95%极限)', `${disp.designMarginGuide.suggestedMainGapRunM}m / ${disp.designMarginGuide.suggestedOptionalGapRunM}m`],
        ['低天花板(2.2m) 裁切后跳高', `${disp.ceilingImpact['2.2m']?.apexM}m (${disp.ceilingImpact['2.2m']?.clipped ? '顶头' : '无阻挡'})`],
      ];
      box.innerHTML = `${statusTxt}<table>${rows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table>`;
    }
  }

  function bindPlayerMetricsPanel() {
    const applyPatch = patch => {
      window.__workbench?.updatePlayerMetrics?.(patch);
      syncPlayerMetricsUi();
    };
    const numBind = (id, mk) => $(id)?.addEventListener('change', e => {
      const n = Number(e.target.value);
      if (Number.isFinite(n)) applyPatch(mk(n));
    });
    const chkBind = (id, mk) => $(id)?.addEventListener('change', e => applyPatch(mk(e.target.checked)));
    const selBind = (id, mk) => $(id)?.addEventListener('change', e => applyPatch(mk(e.target.value)));

    numBind('pmHeight', v => ({ height: v }));
    numBind('pmRadius', v => ({ radius: v }));
    numBind('pmEye', v => ({ eyeHeight: v }));
    numBind('pmWalkSpd', v => ({ walkSpeed: v }));
    numBind('pmRunSpd', v => ({ runSpeed: v }));
    numBind('pmStepH', v => ({ stepHeight: v }));

    chkBind('pmClimbOn', v => ({ climb: { enabled: v } }));
    chkBind('pmClimbChain', v => ({ climb: { allowChained: v } }));
    chkBind('pmClimbGeneric', v => ({ climb: { allowGenericObstacles: v } }));
    chkBind('pmClimbTagOnly', v => ({ climb: { requireClimbableTag: v } }));
    numBind('pmClimbMin', v => ({ climb: { minHeight: v } }));
    numBind('pmClimbMax', v => ({ climb: { maxHeight: v } }));
    numBind('pmClimbDist', v => ({ climb: { detectDistance: v } }));
    numBind('pmClimbDur', v => ({ climb: { duration: v } }));
    numBind('pmClimbDepth', v => ({ climb: { minLedgeDepth: v } }));
    numBind('pmClimbHead', v => ({ climb: { headroom: v } }));
    selBind('pmClimbMode', v => ({ climb: { triggerMode: v } }));

    chkBind('pmJumpOn', v => ({ jump: { enabled: v } }));
    chkBind('pmJumpRun', v => ({ jump: { allowRunJump: v } }));
    chkBind('pmJumpVar', v => ({ jump: { variableJumpHeight: v } }));
    chkBind('pmJumpDbl', v => ({ jump: { allowDoubleJump: v } }));
    selBind('pmJumpPrimary', v => ({ jump: { primaryParam: v } }));
    numBind('pmJumpH', v => ({ jump: { primaryParam: 'targetHeight', targetHeight: v } }));
    numBind('pmJumpV0', v => ({ jump: { primaryParam: 'initialVelocity', initialVelocity: v } }));
    numBind('pmJumpG', v => ({ jump: { gravity: v } }));
    numBind('pmJumpFallM', v => ({ jump: { fallGravityMultiplier: v } }));
    numBind('pmJumpAir', v => ({ jump: { airControl: v } }));
    numBind('pmJumpMaxFall', v => ({ jump: { maxFallSpeed: v } }));
    numBind('pmJumpBuf', v => ({ jump: { jumpBufferSec: v } }));
    numBind('pmJumpCoyote', v => ({ jump: { coyoteTimeSec: v } }));
  }

  // === v1.5.0 Hard Constraint Export Confirmation Gate ===
  function bindExportHardConstraintGate() {
    const ids = ['exportUnityBtn', 'exportGlbBtn', 'exportUeBtn', 'exportJsonBtn'];
    for (const id of ids) {
      $(id)?.addEventListener('click', ev => {
        const wb = window.__workbench;
        const G = window.WorkbenchGeometry;
        const V = window.WorkbenchValidate;
        if (!wb?.state?.data || !V || !G) return;
        const val = V.validate(wb.state.data);
        const trigErrs = G.validateTriggerRules ? G.validateTriggerRules(wb.state.data) : [];
        const dr = G.analyzeDynamicReachability ? G.analyzeDynamicReachability(wb.state.data) : null;
        const hardList = [
          ...val.errors.map(e => `[${e.code}] ${e.msg}`),
          ...trigErrs.map(e => `[${e.code}] ${e.msg}`),
          ...((dr?.trulyUnreachableRooms || []).map(r => `[unreachable] 房间 ${r} 即使考虑攀爬/跳跃/箱子/机关仍不可达`)),
          ...((dr?.oneWayTraps || []).map(tr => `[one-way-trap] 单向下落 ${tr.from} -> ${tr.to} 无返回或撤离路径`)),
        ];
        if (!hardList.length) return;
        const fmtHint = id === 'exportGlbBtn'
          ? '\n（注：GLB 仅导出静态白盒几何，不含压板/箱子/攀爬/跳跃运行逻辑）'
          : '\n（注：JSON/白盒包导出几何与结构化交互数据，引擎内需脚本还原运行逻辑）';
        const proceed = window.confirm(`当前地图仍有 ${hardList.length} 项未解决的硬约束问题：\n- ${hardList.slice(0, 6).join('\n- ')}${fmtHint}\n\n确认仍要继续导出吗？`);
        if (!proceed) {
          ev.stopImmediatePropagation();
          ev.preventDefault();
          setStatus('已取消导出：请先修复硬约束问题。', true);
        }
      }, true);
    }
  }

  // === Revision, Design Critic & Skill Audit Bar ===
  function syncRevisionUi() {
    const wb = window.__workbench;
    const key = wb?.state?.key;
    const meta = key ? mapMetaByKey[key] : null;
    if ($('aiRevBadge')) $('aiRevBadge').textContent = meta ? `rev ${meta.revision} (${meta.lastEditor})` : 'rev —';
    if ($('aiRollbackBtn')) $('aiRollbackBtn').disabled = !(meta && meta.historyCount > 0);
  }

  async function rollbackMapByKey(key, targetRevision = null) {
    if (!key) return { ok: false, error: 'invalid-key' };
    try {
      const payload = { key, sessionId: taskViewSessionId, clientId: CLIENT_ID };
      if (Number.isSafeInteger(targetRevision)) payload.revision = targetRevision;
      const res = await requestBrain('rollback-map', payload, { timeoutMs: 8000 });
      if (res?.ok && res.data) {
        const wb = window.__workbench;
        const isCurrent = wb?.state?.key === key;
        applyIncomingMapUpdate({
          key,
          data: res.data,
          revision: res.revision,
          lastEditor: 'user',
          historyCount: Number.isSafeInteger(res.historyCount)
            ? res.historyCount
            : Math.max(0, (mapMetaByKey[key]?.historyCount || 1)),
          revisions: Array.isArray(res.revisions) ? res.revisions : (mapMetaByKey[key]?.revisions || []),
          source: 'rollback',
          forceSwitch: isCurrent,
          suppressLoad: !isCurrent,
          allowOverwriteLocal: true,
          statusMessage: `已将「${res.data?.meta?.title || key}」回退至历史版本 rev ${res.restoredRevision}（当前保存为 rev ${res.revision}）。`,
        });
        return { ok: true, key, revision: res.revision, restoredRevision: res.restoredRevision };
      }
      const errMsg = res?.message || '无法回退版本（暂无历史版本）';
      setStatus(errMsg, true);
      return { ok: false, error: errMsg };
    } catch (err) {
      const errMsg = err?.message || String(err);
      setStatus(errMsg, true);
      return { ok: false, error: errMsg };
    }
  }

  function applyLocalMapRemoval(key, { statusMessage = null } = {}) {
    const wb = window.__workbench;
    if (!wb || !key) return;
    const q = mapSaveQueues.get(key);
    if (q) {
      if (q.timer) { clearTimeout(q.timer); q.timer = null; }
      mapSaveQueues.delete(key);
    }
    delete mapMetaByKey[key];
    const wasCurrent = wb.state?.key === key;
    if (wb.maps && Object.prototype.hasOwnProperty.call(wb.maps, key)) {
      delete wb.maps[key];
    }
    wb.renderMapList?.();
    if (wasCurrent) {
      const remaining = Object.keys(wb.maps || {});
      if (remaining.length) wb.loadMap(remaining[0]);
      else wb.clearActiveMap?.();
    }
    syncCoDesignUi();
    syncPlayerMetricsUi();
    syncRevisionUi();
    renderSaveStatusUi();
    if (statusMessage) setStatus(statusMessage);
  }

  async function deleteMapByKey(key, { skipConfirm = false } = {}) {
    const wb = window.__workbench;
    if (!wb || !key || !wb.maps?.[key]) return { ok: false, error: 'not-found' };
    const title = wb.maps[key]?.meta?.title || key;
    const hasSavedHistory = Boolean(mapMetaByKey[key]);
    if (!skipConfirm) {
      const msg = hasSavedHistory
        ? `确认删除地图「${title}」（${key}）吗？\n将同时移除该地图的已保存数据和历史版本记录，此操作不可恢复。`
        : `确认从地图列表删除「${title}」（${key}）吗？`;
      if (!window.confirm(msg)) return { ok: false, canceled: true };
    }
    // Cancel pending auto-save for this map before deleting
    const q = mapSaveQueues.get(key);
    if (q) {
      if (q.timer) { clearTimeout(q.timer); q.timer = null; }
      q.dirty = false;
      q.pendingData = null;
    }
    if (brainConnected) {
      try {
        const res = await requestBrain('delete-map', { key, isBuiltin: BUILTIN_MAP_KEYS.has(key), clientId: CLIENT_ID }, { timeoutMs: 8000 });
        if (!res?.ok) {
          setStatus(`删除失败（${key}）：${res?.message || '宿主拒绝删除'}`, true);
          return { ok: false, error: res?.message || 'delete-failed' };
        }
      } catch (err) {
        setStatus(`删除失败（${key}）：${err?.message || String(err)}`, true);
        return { ok: false, error: err?.message || String(err) };
      }
    }
    if (BUILTIN_MAP_KEYS.has(key)) {
      writeHiddenMapsLocal([...readHiddenMapsLocal(), key]);
    }
    applyLocalMapRemoval(key, { statusMessage: `已删除地图「${title}」。` });
    return { ok: true, key };
  }

  function bindMapListContextMenu() {
    const mapListEl = $('mapList');
    if (!mapListEl) return;
    let menuEl = $('mapContextMenu');
    if (!menuEl) {
      menuEl = document.createElement('div');
      menuEl.id = 'mapContextMenu';
      menuEl.className = 'wb-ctx-menu';
      menuEl.hidden = true;
      document.body.appendChild(menuEl);
    }

    const closeMenu = () => {
      menuEl.hidden = true;
      menuEl.innerHTML = '';
      delete menuEl.dataset.mapKey;
    };

    const fmtTime = iso => {
      if (!iso) return '';
      try {
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return '';
        return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      } catch { return ''; }
    };

    const escHtml = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

    const renderMenu = (key, clientX, clientY) => {
      const wb = window.__workbench;
      const mapData = wb?.maps?.[key];
      if (!mapData) return;
      const title = mapData?.meta?.title || key;
      const meta = mapMetaByKey[key] || null;
      const revs = Array.isArray(meta?.revisions) ? meta.revisions : [];
      const historyCount = meta?.historyCount ?? revs.length;
      const canRollback = historyCount > 0;
      const latestRev = revs[0]?.revision ?? (meta?.revision > 1 ? meta.revision - 1 : null);

      let histHtml = '';
      if (revs.length) {
        histHtml = `<div class="wb-ctx-subhead">选择历史版本回退</div>` + revs.slice(0, 6).map(h => {
          const ts = fmtTime(h.updatedAt);
          const sub = [h.editor || '', ts, h.note ? h.note.slice(0, 18) : ''].filter(Boolean).join(' · ');
          return `<button type="button" class="wb-ctx-item wb-ctx-rev" data-ctx-act="rollback-rev" data-rev="${h.revision}">
            <span>↩ rev ${h.revision}</span><small>${escHtml(sub)}</small>
          </button>`;
        }).join('');
      }

      menuEl.dataset.mapKey = key;
      menuEl.innerHTML = `
        <div class="wb-ctx-head">
          <b title="${escHtml(title)}">${escHtml(title)}</b>
          <span>${meta ? `rev ${meta.revision}` : '未保存版本'}</span>
        </div>
        <button type="button" class="wb-ctx-item" data-ctx-act="rollback-prev"${canRollback ? '' : ' disabled'}>
          <span>↩ 回退上一版本${canRollback && latestRev ? `（rev ${latestRev}）` : ''}</span>
          ${canRollback ? '' : '<small>无历史</small>'}
        </button>
        ${histHtml}
        <div class="wb-ctx-sep"></div>
        <button type="button" class="wb-ctx-item is-danger" data-ctx-act="delete">
          <span>🗑 删除此地图</span>
        </button>
      `;

      menuEl.hidden = false;
      const vw = window.innerWidth, vh = window.innerHeight;
      const mw = menuEl.offsetWidth || 230, mh = menuEl.offsetHeight || 160;
      const left = Math.max(8, Math.min(vw - mw - 8, clientX));
      const top = Math.max(8, Math.min(vh - mh - 8, clientY));
      menuEl.style.left = `${left}px`;
      menuEl.style.top = `${top}px`;

      menuEl.querySelectorAll('[data-ctx-act]').forEach(btn => {
        btn.onclick = async () => {
          const act = btn.dataset.ctxAct;
          const rev = btn.dataset.rev ? Number(btn.dataset.rev) : null;
          closeMenu();
          if (act === 'rollback-prev') await rollbackMapByKey(key, null);
          else if (act === 'rollback-rev' && Number.isSafeInteger(rev)) await rollbackMapByKey(key, rev);
          else if (act === 'delete') await deleteMapByKey(key);
        };
      });
    };

    mapListEl.addEventListener('contextmenu', async ev => {
      const btn = ev.target.closest('[data-map]');
      if (!btn) return;
      const key = btn.dataset.map;
      if (!key) return;
      ev.preventDefault();
      ev.stopPropagation();
      renderMenu(key, ev.clientX, ev.clientY);
      // Background refresh of exact revision list when brain is connected
      if (brainConnected) {
        try {
          const res = await requestBrain('get-map-history', { key }, { timeoutMs: 3000 });
          if (res?.ok && res.exists && menuEl.dataset.mapKey === key && !menuEl.hidden) {
            mapMetaByKey[key] = {
              ...(mapMetaByKey[key] || {}),
              revision: res.revision || mapMetaByKey[key]?.revision || 1,
              lastEditor: res.lastEditor || mapMetaByKey[key]?.lastEditor || 'user',
              historyCount: Number.isSafeInteger(res.historyCount) ? res.historyCount : (res.revisions?.length || 0),
              revisions: Array.isArray(res.revisions) ? res.revisions : [],
            };
            renderMenu(key, ev.clientX, ev.clientY);
          }
        } catch { /* keep cached menu */ }
      }
    });

    document.addEventListener('pointerdown', ev => {
      if (!menuEl.hidden && !menuEl.contains(ev.target)) closeMenu();
    }, true);
    document.addEventListener('keydown', ev => {
      if (ev.key === 'Escape' && !menuEl.hidden) closeMenu();
    });
    window.addEventListener('scroll', closeMenu, true);
    window.addEventListener('resize', closeMenu);
  }

  function bindV15Controls() {
    $('aiRollbackBtn')?.addEventListener('click', async () => {
      const key = window.__workbench?.state?.key;
      if (key) await rollbackMapByKey(key, null);
    });

    $('aiRunCriticBtn')?.addEventListener('click', async () => {
      const wb = window.__workbench;
      const key = wb?.state?.key;
      if (!key) return;
      await flushAllSaves();
      const mode = $('aiCriticModeSel')?.value || 'light_self_review';
      const outEl = $('aiAuditOutput');
      const screenshots = [];
      const playtestLog = wb.view3d?.playtestState?.log || [];
      if (mode === 'deep_review' && wb.view3d?.ready && wb.view3d?.captureScreenshot) {
        const shot = wb.view3d.captureScreenshot();
        if (shot?.base64) screenshots.push({ base64: shot.base64, name: `${key}-3d.png` });
      }
      try {
        const res = await requestBrain('run-critic-ui', { key, mode, playtestLog, screenshots, sessionId: taskViewSessionId }, { timeoutMs: 30000 });
        if (outEl) {
          outEl.hidden = false;
          outEl.textContent = JSON.stringify(res?.ok ? res.result : res, null, 2);
        }
        if (res?.ok) {
          setStatus(res.result?.isIndependentAgent
            ? `已发起独立 ${mode} 会话（${res.result.criticTaskId}，附带 ${res.result.attachmentsSent} 张 3D 截图）。`
            : '已生成轻量自审 12 维评审报告数据包。');
        } else {
          setStatus(res?.message || '独立评审不可用', true);
        }
      } catch (err) {
        setStatus(err?.message || String(err), true);
      }
    });

    $('aiSkillAuditBtn')?.addEventListener('click', async () => {
      const outEl = $('aiAuditOutput');
      try {
        const res = await requestBrain('get-skill-audit', {}, { timeoutMs: 6000 });
        if (outEl) {
          outEl.hidden = false;
          outEl.textContent = JSON.stringify({
            totalUpstreamSkills: res?.totalUpstreamSkills || 0,
            upstreamCommit: res?.upstreamCommit || null,
            recommendedCount: res?.recommendedCount || 0,
            searchCount: res?.searchCount || 0,
            previewCount: res?.previewCount || 0,
            readCount: res?.readCount || 0,
            appliedDecisionsCount: res?.appliedDecisionsCount || 0,
            uniqueRecommendedSkills: res?.uniqueRecommendedSkills || [],
            uniqueSearchedSkills: res?.uniqueSearchedSkills || [],
            searchQueries: res?.searchQueries || [],
            uniquePreviewedSkills: res?.uniquePreviewedSkills || [],
            uniqueReadSkills: res?.uniqueReadSkills || [],
            uniqueAppliedSkills: res?.uniqueAppliedSkills || [],
            auditBoundaryNote: res?.auditBoundaryNote || null,
            entries: res?.entries || [],
          }, null, 2);
        }
      } catch (err) {
        setStatus(err?.message || String(err), true);
      }
    });

    $('exportCopyJsonBtn')?.addEventListener('click', async () => {
      const list = $('exportList');
      if (list) list.hidden = true;
      $('exportMenuBtn')?.setAttribute('aria-expanded', 'false');
      const data = window.__workbench?.state?.data;
      if (!data) return;
      const text = JSON.stringify(data, null, 2);
      try {
        await navigator.clipboard.writeText(text);
        setStatus(`已复制当前地图 JSON 到剪贴板（${(text.length / 1024).toFixed(1)} KB）。`);
      } catch {
        window.prompt('请复制当前地图 JSON：', text);
      }
    });

    $('exportRevealBtn')?.addEventListener('click', async () => {
      const list = $('exportList');
      if (list) list.hidden = true;
      $('exportMenuBtn')?.setAttribute('aria-expanded', 'false');
      await revealLastExport();
    });
  }

  async function exportFileThroughHost({ defaultName, content, mapData, encoding = null, format = 'json', key = null, mode = 'saveAs' } = {}) {
    // The first click may precede sync-state. requestBrain also wakes an idle host.
    if (!brainConnected && format !== 'html') {
      return { ok: false, status: 'failed', method: 'none', saved: false, cancelled: false, backupSaved: false, fallbackDownload: true, libraryPath: null, dataPath: null, canReveal: false, reason: 'BRAIN_DISCONNECTED', message: '未连接到插件后台' };
    }
    try {
      const res = await requestBrain('export-file', {
        defaultName,
        ...(format === 'html' ? { mapData } : { content }),
        ...(encoding ? { encoding } : {}),
        format,
        key: key || window.__workbench?.state?.key || null,
        mode,
      }, { timeoutMs: format === 'html' ? 180000 : 60000 });
      return res || { ok: false, status: 'failed', method: 'none', saved: false, cancelled: false, backupSaved: false, fallbackDownload: true, libraryPath: null, dataPath: null, canReveal: false, reason: 'EMPTY_RESPONSE', message: '后台未返回导出结果' };
    } catch (err) {
      return { ok: false, status: 'failed', method: 'none', saved: false, cancelled: false, backupSaved: false, fallbackDownload: true, libraryPath: null, dataPath: null, canReveal: false, reason: 'REQUEST_ERROR', message: err?.message || String(err) };
    }
  }

  async function revealLastExport(path = null) {
    if (!brainConnected) {
      setStatus('未连接到插件后台，无法打开导出目录。', true);
      return { ok: false };
    }
    try {
      const res = await requestBrain('reveal-export', path ? { path } : {}, { timeoutMs: 8000 });
      if (res?.ok) setStatus(res.message || '已在文件管理器中打开最近导出目录。');
      else setStatus(res?.message || '暂无最近导出文件或宿主不支持打开文件夹。', true);
      return res;
    } catch (err) {
      setStatus(err?.message || String(err), true);
      return { ok: false };
    }
  }

  $('themeBtn')?.addEventListener('click', () => { userPickedTheme = true; }, true);
  window.addEventListener('hashchange', () => { syncCoDesignUi(); syncPlayerMetricsUi(); syncRevisionUi(); renderSaveStatusUi(); });
  // Flush pending edits on Map A IMMEDIATELY before switching to Map B (capture phase runs before workbench.js switches map!)
  $('mapList')?.addEventListener('click', () => {
    flushAllSaves();
    setTimeout(() => { syncPlayerMetricsUi(); syncRevisionUi(); renderSaveStatusUi(); }, 80);
  }, true);

  // Flush pending edits on tab hide / page close; warn beforeunload only if unsaved/failed/conflicted
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushAllSaves();
  });
  window.addEventListener('pagehide', () => { flushAllSaves(); });
  window.addEventListener('beforeunload', ev => {
    flushAllSaves();
    const hasUnsaved = [...mapSaveQueues.values()].some(q => q.dirty || q.saving || q.state === 'error' || q.state === 'conflict');
    if (hasUnsaved) {
      ev.preventDefault();
      ev.returnValue = '';
    }
  });

  // Expose host bridge hooks for diagnostics and E2E verification
  window.__workbenchHost = {
    clientId: CLIENT_ID,
    requestRegion: payload => requestBrain('region-draft',payload),
    isBuiltIn: key=>BUILTIN_MAP_KEYS.has(key),
    applyIncomingMapUpdate,
    flushMapSave,
    flushAllSaves,
    rollbackMapByKey,
    deleteMapByKey,
    exportFile: exportFileThroughHost,
    revealLastExport,
    getSaveState: key => {
      const k = key || window.__workbench?.state?.key;
      const q = k ? mapSaveQueues.get(k) : null;
      return q ? { key: k, state: q.state, dirty: q.dirty, saving: q.saving, lastError: q.lastError, conflict: q.conflictInfo ? { currentRevision: q.conflictInfo.currentRevision, lastEditor: q.conflictInfo.lastEditor, message: q.conflictInfo.message } : null, lastSavedRevision: q.lastSavedRevision } : { key: k, state: mapMetaByKey[k] ? 'saved' : 'idle', dirty: false, saving: false, lastError: null, conflict: null, lastSavedRevision: mapMetaByKey[k]?.revision ?? null };
    },
    getAllSaveStates: () => Object.fromEntries([...mapSaveQueues.entries()].map(([k, q]) => [k, { state: q.state, dirty: q.dirty, saving: q.saving, lastError: q.lastError, lastSavedRevision: q.lastSavedRevision }])),
    getMapMeta: key => (key ? mapMetaByKey[key] || null : { ...mapMetaByKey }),
    isBrainConnected: () => brainConnected,
  };

  // Boot sequence
  refreshAppContext();
  detectHostDarkTheme();
  new MutationObserver(detectHostDarkTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] });
  bindWorkflowAndBuildUi();
  bindCoDesignBar();
  bindPlayerMetricsPanel();
  bindExportHardConstraintGate();
  bindV15Controls();
  bindMapListContextMenu();
  for (const hk of readHiddenMapsLocal()) {
    if (window.__workbench?.maps?.[hk]) applyLocalMapRemoval(hk);
  }
  hydrateFromHost().then(() => { syncPlayerMetricsUi(); syncRevisionUi(); renderSaveStatusUi(); });
})();
