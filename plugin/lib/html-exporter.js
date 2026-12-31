/* Level Workbench — Unified Standalone Playable HTML Exporter (100% Offline, Single-File).
   Packs the exact same Three.js r128 + core.js + procedural-art-vfx.js + workbench-3d.js
   runtime together with the current map JSON and a clean pure-playtest UI shell.
   Usable in both Node (main.js / CLI) and Browser (main-view.html). */
(root => {
  'use strict';

  function escapeScriptClose(str) {
    return String(str || '').replace(/<\/(script)/gi, '<\\/$1');
  }

  function escapeHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // Explicit whitelist sanitizer: strips internal designIntent, designNotes, provenance,
  // reviewNotes, planner review status/memos, editor notes, and any non-playtest metadata.
  function pickKeys(obj, keys) {
    if (!obj || typeof obj !== 'object') return undefined;
    const out = {};
    for (const k of keys) {
      if (obj[k] !== undefined) out[k] = JSON.parse(JSON.stringify(obj[k]));
    }
    return out;
  }

  // Explicit nested component export fields: preserves every rendering parameter used by
  // buildComponentMesh while excluding notes/memos or arbitrary unknown nested keys.
  const COMPONENT_EXPORT_KEYS = [
    'shape', 'offset', 'rotation', 'scale', 'radius', 'radiusTop', 'radiusBottom',
    'height', 'segments', 'tube', 'width', 'size', 'count', 'points', 'profile',
    'color', 'emissive', 'emissiveIntensity',
  ];

  function sanitizeComponents(list) {
    if (!Array.isArray(list)) return undefined;
    return list.filter(c => c && typeof c === 'object').map(c => pickKeys(c, COMPONENT_EXPORT_KEYS));
  }

  function sanitizeMaterial(mat) {
    if (!mat || typeof mat !== 'object') return undefined;
    return pickKeys(mat, ['color', 'accent', 'style', 'emissive', 'emissiveIntensity', 'roughness', 'metalness', 'opacity']);
  }

  // Explicit nested structure for objects[].visual — never allow embedded design notes,
  // review memos or internal metadata to leak into exported standalone playables.
  function sanitizeVisual(vis) {
    if (!vis || typeof vis !== 'object' || Array.isArray(vis)) return undefined;
    const out = pickKeys(vis, [
      'preset', 'fit', 'overhang', 'color', 'accent', 'emissive', 'emissiveIntensity',
      'roughness', 'metalness', 'seed', 'rotationY', 'scale', 'offset',
    ]) || {};
    if (out.fit !== undefined && out.fit !== 'box' && out.fit !== false) delete out.fit;
    if (out.preset !== undefined && typeof out.preset !== 'string') delete out.preset;
    if (out.overhang !== undefined && typeof out.overhang !== 'boolean') delete out.overhang;
    if (vis.components !== undefined) {
      const comps = sanitizeComponents(vis.components);
      if (comps) out.components = comps;
    }
    return out;
  }

  function sanitizeMapForPlaytest(rawMap, { includeReviewMemos = false, includeDebugTools = false, includeFlowAudit = false } = {}) {
    const src = rawMap && typeof rawMap === 'object' ? rawMap : {};
    const clean = {
      schemaVersion: src.schemaVersion ?? 1,
      meta: pickKeys(src.meta, ['title', 'subtitle', 'units', 'bounds', 'player', 'camera', 'combat','questGuide']) || {},
      floors: (src.floors || []).map(f => pickKeys(f, ['id', 'name', 'elevation', 'height'])).filter(Boolean),
      rooms: (src.rooms || []).map(r => pickKeys(r, [
        'id', 'name', 'floorId', 'kind', 'spaceType', 'roofCoverage', 'wallHeight', 'ceilingHeight',
        'color', 'points', 'openEdges', 'edgeOverrides',
      ])).filter(Boolean),
      terrain: src.terrain && typeof src.terrain === 'object' ? {
        surfaces: (src.terrain.surfaces || []).map(s => {
          const out = pickKeys(s, [
            'id', 'name', 'kind', 'floorId', 'walkable', 'solid', 'layer', 'borderStyle', 'edgeOverrides',
            'elevation', 'maxSlopeDeg', 'gridStep', 'color', 'opacity',
            'points', 'elevationProfile', 'heightfield', 'mesh',
          ]) || {};
          if (s.material) out.material = sanitizeMaterial(s.material);
          return out;
        }).filter(Boolean),
        splines: (src.terrain.splines || []).map(sp => pickKeys(sp, [
          'id', 'name', 'kind', 'width', 'bankWidth', 'depth', 'closed', 'points',
        ])).filter(Boolean),
      } : undefined,
      doors: (src.doors || []).map(d => pickKeys(d, ['id', 'name', 'floorId', 'width', 'height', 'initial', 'points'])).filter(Boolean),
      windows: (src.windows || []).map(w => pickKeys(w, ['id', 'name', 'floorId', 'width', 'height', 'sillHeight', 'frameColor', 'glassColor', 'points'])).filter(Boolean),
      objects: (src.objects || []).map(o => {
        const out = pickKeys(o, [
          'id', 'name', 'floorId', 'surfaceId', 'elevation', 'groundSnap', 'kind', 'wallType',
          'solid', 'walkable', 'climbable', 'height', 'baseHeight', 'slopeDeg', 'color',
          'points', 'center', 'initialState', 'states', 'movable',
          'fromFloorId', 'toFloorId', 'mountSide', 'ladderWidth', 'openingSize', 'climbSpeed', 'npcClimbable',
        ]) || {};
        const vis = sanitizeVisual(o.visual);
        if (vis) out.visual = vis;
        return out;
      }),
      enemies: (src.enemies || []).map(e => pickKeys(e, [
        'id', 'name', 'floorId', 'roomId', 'surfaceId', 'elevation', 'tier', 'branch',
        'enemyType', 'archetype', 'hp', 'maxHp', 'speed', 'attackDamage', 'attackRange',
        'telegraphSec', 'aoeRadius', 'facing', 'sightRange', 'sightAngle', 'showSightRange',
        'initialHidden', 'autoPatrol', 'patrolLoop', 'patrolPoint', 'patrolRoomId', 'patrolFloorId', 'center',
        'faction', 'behavior',
      ])).filter(Boolean),
      routes: (src.routes || []).map(rt => pickKeys(rt, ['id', 'name', 'kind', 'floorId', 'color', 'points'])).filter(Boolean),
      stairs: (src.stairs || []).map(st => pickKeys(st, ['id', 'name', 'fromFloorId', 'toFloorId', 'direction', 'bottom', 'points'])).filter(Boolean),
      water: (src.water || []).map(w => pickKeys(w, ['id', 'name', 'floorId', 'elevation', 'color', 'points'])).filter(Boolean),
      links: (src.links || []).map(l => pickKeys(l, ['id', 'name', 'from', 'to', 'triggerType', 'triggerConfig', 'require', 'actions', 'mechanics', 'tags', 'pacingPressure'])).filter(Boolean),
      dialogues:(src.dialogues||[]).map(d=>pickKeys(d,['id','name','trigger','lines','walkAndTalk','advanceMode','onCompleteActions','nextDialogueId'])),
      events: (src.events || []).map(ev => pickKeys(ev, ['id', 'name', 'from', 'to', 'triggerType', 'triggerConfig', 'require', 'actions', 'mechanics', 'tags', 'pacingPressure'])).filter(Boolean),
      art: (src.art || []).map(a => {
        const out = pickKeys(a, [
          'id', 'name', 'kind', 'position', 'rotation', 'scale', 'groundSnap', 'visible',
          'seed', 'count', 'radius', 'avoidRouteDist', 'scatter', 'collision', 'light', 'animation', 'intentCategory',
        ]) || {};
        if (a.material) out.material = sanitizeMaterial(a.material);
        const comps = sanitizeComponents(a.components);
        if (comps) out.components = comps;
        return out;
      }),
      vfx: (src.vfx || []).map(v => pickKeys(v, [
        'id', 'name', 'kind', 'position', 'radius', 'count', 'color', 'secondaryColor',
        'size', 'speed', 'opacity', 'loop', 'durationSec', 'active', 'groundSnap', 'intentCategory',
      ])).filter(Boolean),
      storyNodes: (src.storyNodes || []).map(n => pickKeys(n, includeReviewMemos
        ? ['id', 'step', 'title', 'kind', 'branch', 'description', 'position', 'surfaceId', 'roomId', 'triggerRadius','guideTargetId','retryTargetId','guideText','retryText', 'prereqs', 'linearLock', 'onEnterActions', 'onCompleteActions', 'onFailActions', 'failOnNpcFail', 'cutsceneId', 'objectives', 'mechanics', 'tags', 'pacingPressure', 'emotionTag', 'review']
        : ['id', 'step', 'title', 'kind', 'branch', 'description', 'position', 'surfaceId', 'roomId', 'triggerRadius','guideTargetId','retryTargetId','guideText','retryText', 'prereqs', 'linearLock', 'onEnterActions', 'onCompleteActions', 'onFailActions', 'failOnNpcFail', 'cutsceneId', 'objectives', 'mechanics', 'tags', 'pacingPressure', 'emotionTag']
      )).filter(Boolean),
      cutscenes: (src.cutscenes || []).map(cs => pickKeys(cs, [
        'id', 'name', 'duration', 'skippable', 'once', 'returnControl', 'tracks',
      ])).filter(Boolean),
    };
    if (!clean.terrain) delete clean.terrain;
    // Only ship executable dialogue fields, never the author's nested annotations.
    for(const d of clean.dialogues) if(Array.isArray(d?.lines))
      d.lines=d.lines.map(l=>pickKeys(l,['speaker','speakerId','text','style','durationSec']));
    const auditKeys=['flowSource','flowManifest','flowAudit','flowPlayback','spacePlan','reviewNotes','designNotes','designIntent','verbatimLines','assetHint','internalNotes'];
    const stripPrivate=value=>{
      if(!value || typeof value!=='object')return;
      for(const key of Object.keys(value)){
        if(auditKeys.includes(key) || (!includeReviewMemos && key==='review'))delete value[key];
        else stripPrivate(value[key]);
      }
    };
    stripPrivate(clean);
    if(includeDebugTools===true && includeFlowAudit===true)
      Object.assign(clean.meta,pickKeys(src.meta,['flowSource','flowManifest']));
    return clean;
  }

  function buildStandaloneHtml({ mapData, threeJs, coreJs, artVfxJs, view3dJs, includeDebugTools = false, includeReviewMemos = false, includeFlowAudit = false }) {
    if (!mapData || typeof mapData !== 'object') throw new Error('mapData is required');
    if (!threeJs || !coreJs || !artVfxJs || !view3dJs) {
      throw new Error('Runtime bundles (threeJs, coreJs, artVfxJs, view3dJs) are required for offline standalone HTML export');
    }
    // Omit the validator, authoring pipeline, sample builders and GLB exporter.
    const start = coreJs.indexOf('/* === map-validate.js === */');
    const end = coreJs.indexOf('/* === terrain-engine.js === */');
    if (start >= 0 && end > start) coreJs = coreJs.slice(0, start) + coreJs.slice(end);
    const cleanMap = sanitizeMapForPlaytest(mapData, { includeReviewMemos, includeDebugTools, includeFlowAudit });
    const title = cleanMap.meta?.title || 'Level Workbench Playable Prototype';
    const subtitle = cleanMap.meta?.subtitle || '';
    const mapJsonLiteral = JSON.stringify(cleanMap).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

    return `<!doctype html>
<!--
  Level Workbench Standalone Offline Playable Prototype (v2.0.4)
  Required Attribution & Open-Source Licenses:
  - Adapted from BlockoutBench (Copyright 2026 关卡形态要乐奈, lchm2th@foxmail.com)
    Code: PolyForm Noncommercial 1.0.0 | Docs/Spec: CC BY-NC 4.0
  - Three.js r128 (MIT License, Copyright 2010-2021 three.js authors)
-->
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} — 独立试玩版</title>
<style>
*{box-sizing:border-box}
html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#0e1217;color:#ece7dc;font:14px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif}
#app{position:relative;width:100%;height:100%;display:flex;flex-direction:column}
header button{white-space:nowrap;flex-shrink:0}
header{overflow-x:auto;height:48px;padding:0 14px;display:flex;align-items:center;gap:8px;background:rgba(16,20,26,.94);border-bottom:1px solid rgba(255,255,255,.12);z-index:12;flex-shrink:0}
header strong{font-size:15px;color:#f3d28e;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:260px}
header small{color:#9aa3b0;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:240px}
.sp{flex:1}
button{font:inherit;font-size:12px;color:#ece7dc;background:#1e2530;border:1px solid rgba(255,255,255,.16);border-radius:6px;padding:5px 10px;cursor:pointer;transition:.15s}
button:hover{border-color:#f3d28e;color:#ffe6ad}
button.active{background:#3a3122;border-color:#f3d28e;color:#ffe6ad}
button.primary{background:linear-gradient(105deg,#f3d28e,#c99852);color:#1d150c;font-weight:700;border-color:transparent}
#stage{position:relative;flex:1;min-height:0;overflow:hidden}
#gl3d{width:100%;height:100%;outline:none}
#gl3dMini{position:absolute;top:12px;right:12px;width:176px;height:132px;border-radius:8px;border:1px solid rgba(255,255,255,.22);background:rgba(14,18,24,.82);z-index:8;cursor:pointer}
#gl3dHint{position:absolute;left:14px;bottom:12px;padding:6px 11px;border-radius:6px;background:rgba(12,16,22,.82);border:1px solid rgba(255,255,255,.14);font-size:12px;color:#d6dce6;z-index:8;pointer-events:none}
#gl3dBanner{position:absolute;top:14px;left:50%;transform:translateX(-50%);padding:8px 16px;border-radius:8px;background:rgba(20,25,33,.92);border:1px solid #f3d28e;color:#ffe8b3;font-weight:600;z-index:11;pointer-events:none;max-width:78vw;text-align:center}
#gl3dBanner.is-alert{border-color:#ff5b54;color:#ffd0cd;background:rgba(52,18,20,.94)}
#gl3dPrompt{position:absolute;bottom:76px;left:50%;transform:translateX(-50%);padding:8px 16px;border-radius:8px;background:rgba(20,28,36,.92);border:1px solid #59d9c8;color:#d4fff9;font-weight:600;z-index:10}
.wb-keycap{display:inline-block;padding:1px 6px;margin-right:6px;border-radius:4px;background:#2f3a48;border:1px solid rgba(255,255,255,.28);color:#fff;font-size:11px}
.wb-gl-prog{height:4px;background:rgba(255,255,255,.18);border-radius:2px;margin-top:4px;overflow:hidden}
.wb-gl-prog i{display:block;height:100%;background:#59d9c8}
#combatHud{position:absolute;left:14px;top:12px;display:flex;align-items:center;gap:8px;padding:7px 11px;border-radius:8px;background:rgba(14,18,24,.86);border:1px solid rgba(255,255,255,.14);z-index:9;font-size:12px}
.hp-bar{width:110px;height:10px;background:#291a1c;border-radius:5px;overflow:hidden;border:1px solid rgba(255,255,255,.18)}
.hp-bar i{display:block;height:100%;background:linear-gradient(90deg,#d93d3d,#ff6b57);transition:width .15s}
#nodeDrawer{position:absolute;left:14px;top:58px;width:272px;max-height:calc(100% - 125px);overflow:auto;padding:10px;border-radius:8px;background:rgba(15,19,26,.9);border:1px solid rgba(255,255,255,.15);z-index:9}
#nodeDrawer h3{margin:0 0 8px;font-size:13px;color:#f3d28e;display:flex;align-items:center;justify-content:space-between}
.node-item{padding:7px 8px;margin-bottom:6px;border-radius:6px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.09)}
.node-item.active{border-color:#f3d28e;background:rgba(243,210,142,.12)}
.node-item.done{border-color:#4ec9a0}
.node-item.failed{border-color:#ff5b54;background:rgba(255,91,84,.14)}
.node-title{font-weight:600;font-size:12px;margin-bottom:3px}
.node-desc{font-size:11px;color:#aeb7c4;margin-bottom:6px}
.node-acts{display:flex;gap:5px}
#cutsceneOverlay{position:absolute;left:50%;bottom:24px;transform:translateX(-50%);width:min(760px,92vw);padding:12px 16px;border-radius:10px;background:rgba(10,13,18,.92);border:1px solid rgba(243,210,142,.5);z-index:15}
#csSpeaker{font-size:12px;font-weight:700;color:#f3d28e;margin-bottom:3px}
#csText{font-size:15px;line-height:1.5;color:#f7f3ea;min-height:24px}
#csControls{display:flex;align-items:center;gap:8px;margin-top:8px;font-size:12px}
#csRange{flex:1}
#debugBox{position:absolute;right:12px;bottom:12px;width:250px;padding:8px 10px;border-radius:8px;background:rgba(14,18,24,.88);border:1px solid rgba(255,255,255,.15);font-size:11px;color:#bfc8d4;z-index:9}
</style>
</head>
<body>
<div id="app">
  <header>
    <strong>${escapeHtml(title)}</strong>
    <small>${escapeHtml(subtitle)}</small>
    <div class="sp"></div>
    <button id="btnIso" type="button">斜俯视 ARPG</button>
    <button id="btnFp" type="button">第一人称</button>
    <button id="btnProj" type="button">透视/正交</button>
    <button id="btnArt" type="button" class="active">美术/特效 ON</button>
    <button id="debugMarkersBtn" type="button" aria-pressed="false" hidden>调试标记</button>
    <button id="trailBtn" type="button" class="active" aria-pressed="true" hidden>移动轨迹</button>
    <button id="btnGuide" type="button">主线指引</button>
    <button id="btnNodes" type="button">任务节点</button>
    <button id="btnStart" type="button" class="primary">▶ 从头体验</button>
    <button id="btnReset" type="button">↺ 重置</button>
  </header>
  <div id="stage">
    <div id="gl3d" tabindex="0"></div>
    <canvas id="gl3dMini"></canvas>
    <div id="gl3dHint"></div>
    <div id="gl3dBanner" hidden></div>
    <button id="gl3dPrompt" type="button" hidden></button>
    <div id="gl3dSpeed" hidden></div>
    <div id="combatHud">
      <span>HP</span>
      <div class="hp-bar"><i id="hpFill" style="width:100%"></i></div>
      <span id="hpText">100/100</span>
      <button id="btnAtk" type="button">⚔ 攻击(J)</button>
      <button id="btnDodge" type="button">💨 闪避(K)</button>
      <span id="telemetryText">0.0m · 0.0s</span>
    </div>
    <aside id="nodeDrawer" hidden>
      <h3><span>剧情与任务节点</span><span id="nodeProg"></span></h3>
      <div id="nodeList"></div>
    </aside>
    <div id="cutsceneOverlay" hidden>
      <div id="csSpeaker"></div>
      <div id="csText"></div>
      <div id="csControls">
        <button id="csPlayPause" type="button">⏸ 暂停</button>
        <input id="csRange" type="range" min="0" max="1" step="0.05" value="0">
        <span id="csTime">0.0 / 0.0s</span>
        <button id="csSkip" type="button" class="primary">⏭ 跳过 (Space)</button>
      </div>
    </div>
    <div id="debugBox" ${includeDebugTools ? '' : 'hidden'}></div>
  </div>
</div>
<!-- Hidden compatibility hooks expected by WorkbenchView3D -->
<div hidden>
  <button id="viewPerspBtn"></button><button id="viewIsoBtn"></button><button id="viewWalkBtn"></button>
  <button id="walkAutoBtn"></button><button id="walkResetBtn"></button><button id="rotLeftBtn"></button>
  <button id="rotRightBtn"></button><button id="cutBtn"></button><button id="isoWallsBtn"></button>
  <button id="shadowBtn"></button><button id="lodBtn"></button><button id="miniBtn"></button>
  <button id="navWalkBtn"></button>
</div>
<script>${escapeScriptClose(threeJs)}</script>
<script>${escapeScriptClose(coreJs)}</script>
<script>${escapeScriptClose(artVfxJs)}</script>
<script>${escapeScriptClose(view3dJs)}</script>
<script>
(function(){
  'use strict';
  const MAP_DATA = ${mapJsonLiteral};
  const $ = id => document.getElementById(id);
  const overrides = {};
  let guideEnabled = MAP_DATA.meta?.questGuide !== false && MAP_DATA.meta?.questGuide?.enabled !== false, syncQueued = false;
  const queueSync = () => {
    if (!syncQueued) requestAnimationFrame(()=>{syncQueued=false;view3dCtrl.sync();});
    syncQueued=true;
  };
  const setOverride = (id, value) => {
    if (overrides[id] === value) return;
    overrides[id] = value;
    queueSync();
  };
  const state = {
    key: 'standalone',
    revision: 1,
    data: MAP_DATA,
    mode: '2d',
    floor: 'all',
    selected: null,
    tool: null,
    placeKind: null,
    layers: { grid: true, rooms: true, doors: true, objects: true, enemies: true, routes: false, labels: true, proximity: true, heat: false, exits: false },
  };
  const ctx = {
    state,
    $,
    theme: () => 'dark',
    questGuide:()=>guideEnabled,
    overrides: () => overrides,
    setOverride,
    setObjectState: setOverride,
    resetStates: () => { Object.keys(overrides).forEach(k => delete overrides[k]); queueSync(); },
    clearOverrides: () => { Object.keys(overrides).forEach(k => delete overrides[k]); queueSync(); },
    renderMapMeta: () => {},
    applyView: () => {},
    toast: msg => { console.info('[standalone]', msg); },
    visibleRouteSections: route => (route?.points?.length >= 2 ? [route.points] : []),
    entityById: id => {
      for (const k of ['rooms','doors','windows','objects','enemies','stairs','water','routes','links','events','art','vfx','storyNodes','cutscenes']) {
        const hit = (state.data[k] || []).find(x => x && x.id === id);
        if (hit) return { ...hit, _type: k === 'enemies' ? 'enemy' : k.slice(0, -1) };
      }
      const surface = state.data.terrain?.surfaces?.find(x => x.id === id);
      return surface ? { ...surface, _type: 'terrain' } : null;
    },
    findRawEntity: () => null,
    findRoomAtPoint: (pt, fid) => (state.data.rooms || []).find(r => (!fid || r.floorId === fid) && r.points?.length >= 3 && window.WorkbenchGeometry.pointInPolygon(pt, r.points)) || null,
    heatField: () => null,
    exitField: () => null,
    setMode: m => view3dCtrl?.setMode?.(m),
    setTool: () => {},
    commitMapMutation: () => {},
    pushUndoSnapshot: () => {},
    ensureBoundsInclude: () => {},
    snapCoord: v => v,
    activeEditFloorId: () => state.data.floors?.[0]?.id || '1F',
    floorMatches: () => true,
    selectedFloorIds: () => (state.data.floors || []).map(f => f.id),
    isAllFloors: () => true,
    floorSelected: () => true,
    select: id => { state.selected = id; },
    boundsOf: d => {
      const b = d?.meta?.bounds;
      if (b && Number.isFinite(b.minX)) return { ...b };
      return { minX: -20, maxX: 60, minZ: -20, maxZ: 60 };
    },
    centerOf: r => {
      const pts = r?.points || [];
      if (!pts.length) return [0, 0];
      return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
    },
    areaOf: pts => {
      let s = 0;
      for (let i = 0; i < (pts || []).length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        s += a[0] * b[1] - b[0] * a[1];
      }
      return Math.abs(s) * 0.5;
    },
    pointInPoly: (pt, poly) => window.WorkbenchGeometry.pointInPolygon(pt, poly),
    exitKey: () => '',
  };

  const view3dCtrl = window.WorkbenchView3D(ctx);
  const view3d = view3dCtrl.debug;
  window.__standalonePlaytest = { state, view3dCtrl, view3d, MAP_DATA };

  $('btnGuide').onclick=()=>{guideEnabled=!guideEnabled;syncButtons();view3dCtrl.request?.();};
  function syncButtons() {
    $('btnGuide').classList.toggle('active',guideEnabled);
    $('btnGuide').setAttribute('aria-pressed',String(guideEnabled));
    const mode = view3d.playCamMode;
    $('btnIso').classList.toggle('active', mode === 'isometric_arpg');
    $('btnFp').classList.toggle('active', mode === 'first_person');
    $('btnProj').textContent = view3d.isoPlay.projection === 'orthographic' ? '正交投影' : '透视投影';
    $('btnArt').classList.toggle('active', view3d.showArtVfx);
    $('btnArt').textContent = view3d.showArtVfx ? '美术/特效 ON' : '纯白盒模式';
  }

  function renderNodes() {
    const nodes = MAP_DATA.storyNodes || [];
    const snap = view3d.getStorySnapshot();
    const doneSet = new Set(snap.completed || []);
    $('nodeProg').textContent = nodes.length ? (doneSet.size + '/' + nodes.length) : '无节点';
    const listEl = $('nodeList');
    listEl.textContent = '';
    if (!nodes.length) {
      const empty = document.createElement('div');
      empty.className = 'node-desc';
      empty.textContent = '当前关卡未定义剧情节点，可直接自由漫游探索。';
      listEl.appendChild(empty);
      return;
    }
    for (const n of nodes) {
      const isDone = doneSet.has(n.id);
      const isFailed = Array.isArray(snap.failed) && snap.failed.includes(n.id);
      const isAct = snap.activeNodeId === n.id;
      const item = document.createElement('div');
      item.className = 'node-item' + (isDone ? ' done' : '') + (isFailed ? ' failed' : '') + (isAct ? ' active' : '');
      const tDiv = document.createElement('div');
      tDiv.className = 'node-title';
      tDiv.textContent = (isDone ? '✓ ' : (isFailed ? '✖ ' : '● ')) + (n.step ? '#' + n.step + ' ' : '') + (n.title || n.id);
      const dDiv = document.createElement('div');
      dDiv.className = 'node-desc';
      dDiv.textContent = n.description || '';
      const acts = document.createElement('div');
      acts.className = 'node-acts';
      const bCont = document.createElement('button');
      bCont.type = 'button';
      bCont.textContent = '▶ 从此连续';
      bCont.onclick = () => view3d.startStoryFromNode(n.id);
      const bSingle = document.createElement('button');
      bSingle.type = 'button';
      bSingle.textContent = '🎯 单点预览';
      bSingle.onclick = () => view3d.previewStoryNode(n.id);
      acts.append(bCont, bSingle);
      if (n.cutsceneId) {
        const bCs = document.createElement('button');
        bCs.type = 'button';
        bCs.textContent = '🎬 演出';
        bCs.onclick = () => view3d.playCutscene(n.cutsceneId, { previewOnly: true, force: true });
        acts.appendChild(bCs);
      }
      item.append(tDiv, dDiv, acts);
      listEl.appendChild(item);
    }
  }

  function syncCutsceneUi(cs) {
    const box = $('cutsceneOverlay');
    if (!cs || !cs.active) { box.hidden = true; return; }
    box.hidden = false;
    $('csSpeaker').textContent = cs.subtitle?.speaker || cs.name || '过场演出';
    $('csText').textContent = cs.subtitle?.text || '（镜头演出中……）';
    $('csPlayPause').textContent = cs.paused ? '▶ 继续' : '⏸ 暂停';
    $('csRange').max = String(cs.duration || 1);
    $('csRange').value = String(cs.t || 0);
    $('csTime').textContent = (cs.t || 0).toFixed(1) + ' / ' + (cs.duration || 0).toFixed(1) + 's';
    $('csSkip').hidden = !cs.skippable;
  }

  $('btnIso').onclick = () => { view3d.setPlayCamMode('isometric_arpg'); syncButtons(); };
  $('btnFp').onclick = () => { view3d.setPlayCamMode('first_person'); syncButtons(); };
  $('btnProj').onclick = () => { view3d.setIsoProjection(view3d.isoPlay.projection === 'orthographic' ? 'perspective' : 'orthographic'); syncButtons(); };
  $('btnArt').onclick = () => { view3d.setShowArtVfx(!view3d.showArtVfx); syncButtons(); };
  $('btnNodes').onclick = () => { $('nodeDrawer').hidden = !$('nodeDrawer').hidden; renderNodes(); };
  $('btnStart').onclick = () => { view3d.startStoryFromStart(); renderNodes(); };
  $('btnReset').onclick = () => { view3d.resetPlaytest(); renderNodes(); };
  $('btnAtk').onclick = () => view3d.performPlayerAttack();
  $('btnDodge').onclick = () => view3d.performPlayerDodge();
  $('csPlayPause').onclick = () => { const c = view3d.getCutsceneState(); if (c.paused) view3d.resumeCutscene(); else view3d.pauseCutscene(); };
  $('csRange').oninput = e => view3d.seekCutscene(Number(e.target.value));
  $('csSkip').onclick = () => view3d.skipCutscene();

  window.addEventListener('workbench:playcam-changed', syncButtons);
  window.addEventListener('workbench:artvfx-changed', syncButtons);
  window.addEventListener('workbench:story-update', renderNodes);
  window.addEventListener('workbench:cutscene-state', e => syncCutsceneUi(e.detail));
  window.addEventListener('workbench:cutscene-tick', e => syncCutsceneUi(e.detail));

  setInterval(() => {
    const ps = view3d.playerState;
    const pct = Math.max(0, Math.min(100, Math.round((ps.hp / Math.max(1, ps.maxHp)) * 100)));
    $('hpFill').style.width = pct + '%';
    $('hpText').textContent = ps.hp + '/' + ps.maxHp;
    $('telemetryText').textContent = ps.walkedDist.toFixed(1) + 'm · ' + ps.playTimeSec.toFixed(1) + 's';
    if (!$('debugBox').hidden) {
      const npcBriefTxt = view3d.playtestState.npcs.filter(n => n.faction !== 'hostile' || n.behaviorMode).slice(0, 5).map(n => n.id + ':' + (n.aiStateLabel || n.aiState)).join(', ');
      $('debugBox').textContent = 'Pos: (' + ps.x.toFixed(1) + ', ' + ps.z.toFixed(1) + ', y=' + ps.footY.toFixed(2) + ') | Cam: ' + view3d.playCamMode + ' (' + view3d.isoPlay.projection + ') | Trail: ' + ps.trail.length + (npcBriefTxt ? ' | NPC: ' + npcBriefTxt : '');
    }
  }, 200);

  view3dCtrl.setMode('3d').then(() => {
    view3dCtrl.setView('walk');
    syncButtons();
    renderNodes();
    $('nodeDrawer').hidden = true;
  });
})();
</script>
</body>
</html>`;
  }

  async function buildStandaloneHtmlInBrowser(mapData, opts = {}) {
    const loadText = async url => {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`Failed to fetch runtime asset: ${url}`);
      return r.text();
    };
    const [threeJs, coreJs, artVfxJs, view3dJs] = await Promise.all([
      loadText('/vendor/three.min.js'),
      loadText('/lib/core.js'),
      loadText('/lib/procedural-art-vfx.js'),
      loadText('/lib/workbench-3d.js'),
    ]);
    return buildStandaloneHtml({ mapData, threeJs, coreJs, artVfxJs, view3dJs, ...opts });
  }

  const api = { buildStandaloneHtml, buildStandaloneHtmlInBrowser, sanitizeMapForPlaytest };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WorkbenchHtmlExporter = api;
})(typeof window !== 'undefined' ? window : globalThis);
