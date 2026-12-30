'use strict';
// P0 regression: unified spatial pressure + stage/wave pressure + terrain heatmap.
// Verifies pure ViewerPacing engine, editor UI (curve/hover/2D & 3D heat) and Agent diagnostics.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const rootDir = path.resolve(__dirname, '..');
const pluginDir = path.join(rootDir, 'plugin');
const readPlugin = name => fs.readFileSync(path.join(pluginDir, name), 'utf8');

function buildHybridMap() {
  const rect3 = (x0, z0, x1, z1, y) => [[x0, z0, y], [x1, z0, y], [x1, z1, y], [x0, z1, y]];
  const rect2 = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  const enemies = [
    { id: 'enc1_a', name: '坡道守卫A', center: [1.2, 8], elevation: 1.2, floorId: '1F', surfaceId: 'slope', branch: 'main', enemyType: 'melee', tier: 'normal' },
    { id: 'enc1_b', name: '坡道守卫B', center: [-1.2, 11], elevation: 1.65, floorId: '1F', surfaceId: 'slope', branch: 'main', enemyType: 'melee', tier: 'normal' },
    { id: 'enc2_a', name: '桥面守卫A', center: [1.0, 44], elevation: 6, floorId: '1F', surfaceId: 'bridge', branch: 'main', enemyType: 'melee', tier: 'elite' },
    { id: 'enc2_b', name: '桥面守卫B', center: [-1.0, 47], elevation: 6, floorId: '1F', surfaceId: 'bridge', branch: 'main', enemyType: 'ranged', tier: 'normal' },
    { id: 'under_e', name: '桥下敌人', center: [1.0, 45], elevation: -2, floorId: '1F', surfaceId: 'under', branch: 'main', enemyType: 'bruiser', tier: 'elite' },
    { id: 'enc3_a', name: '室内守卫A', center: [2, 66], elevation: 6, floorId: 'hall', roomId: 'r_hall', branch: 'main', enemyType: 'melee', tier: 'normal' },
    { id: 'enc3_b', name: '室内守卫B', center: [-2, 70], elevation: 6, floorId: 'hall', roomId: 'r_hall', branch: 'main', enemyType: 'ranged', tier: 'normal' },
    { id: 'phase_e', name: '阶段增援', center: [0.8, 46], elevation: 6, floorId: '1F', branch: 'main', initialHidden: true },
  ];
  enemies.find(e => e.id === 'phase_e').tier = 'normal'; enemies.find(e => e.id === 'phase_e').surfaceId = 'bridge';
  for (const [prefix, list] of [['wa', ['wa1', 'wa2', 'wa3']], ['wb', ['wb1', 'wb2', 'wb3']], ['wc', ['wc1', 'wc2', 'wc3']]]) {
    for (const id of list) enemies.push({ id, name: `${prefix}-${id}`, center: [0.6, 14.5], elevation: 2.1, floorId: '1F', surfaceId: 'slope', branch: 'main', tier: 'normal', initialHidden: true });
  }
  return {
    schemaVersion: 1,
    meta: {
      provenance: { kind: 'design', label: 'P0 test', source: 'tests/pacing-unified.cjs', generatedAt: '2026-12-30T22:00:00+08:00' },
      title: 'P0 混合压力验收', units: 'm', bounds: { minX: -20, maxX: 20, minZ: -10, maxZ: 90 },
      player: { radius: 0.35, height: 1.8, eyeHeight: 1.65, walkSpeed: 4.2, runSpeed: 6, stepHeight: 0.3, rollDistance: 3, rollDuration: 0.3, interactionRange: 2.4 },
      pacing: { lambda: 5.5, aggro: 8, step: 1 },
    },
    floors: [
      { id: '1F', name: '下层', elevation: 0, height: 6 },
      { id: 'hall', name: '厅层', elevation: 6, height: 4 },
    ],
    terrain: {
      surfaces: [
        { id: 'slope', name: '室外上坡', kind: 'slope', walkable: true, solid: true, layer: 0, borderStyle: 'open', points: [[-8, 0, 0], [8, 0, 0], [8, 40, 6], [-8, 40, 6]], maxSlopeDeg: 40, material: { color: '#7b8c67' } },
        { id: 'bridge', name: '跨坑窄桥', kind: 'bridge', walkable: true, solid: true, layer: 1, borderStyle: 'railing', points: rect3(-3, 40, 3, 52, 6), material: { color: '#a08b68' } },
        { id: 'under', name: '桥下通道地面', kind: 'ground', walkable: true, solid: true, layer: 0, borderStyle: 'open', points: rect3(-4, 40, 4, 52, -2), material: { color: '#556270' } },
        { id: 'landing', name: '桥头平地', kind: 'ground', walkable: true, solid: true, layer: 0, borderStyle: 'open', points: rect3(-7, 52, 7, 60, 6), material: { color: '#8b8b72' } },
      ],
      splines: [],
    },
    rooms: [
      { id: 'r_hall', name: '室内大厅', status: 'planned', floorId: 'hall', spaceType: 'indoor', roofCoverage: 'covered', wallHeight: 4, points: rect2(-7, 60, 7, 80), color: '#d8ccb4' },
    ],
    doors: [{ id: 'd_hall', name: '南门', floorId: 'hall', points: [[-1.6, 60], [1.6, 60]], width: 3.2, initial: 'open' }],
    windows: [], stairs: [], water: [],
    objects: [{ id: 'tz_wave', name: '波次触发区', kind: 'trigger-zone', floorId: '1F', solid: false, points: rect2(-2, 12, 2, 17) }],
    enemies,
    routes: [{ id: 'main', name: '主线', kind: 'main', floorId: '1F', points: [[0, 0, 0], [0, 20, 3], [0, 40, 6], [0, 52, 6], [0, 64, 6], [0, 76, 6]] }],
    links: [], art: [], vfx: [], cutscenes: [
      { id: 'cs_ambush', name: '伏击演出', duration: 3, tracks: [{ type: 'signal', t: 1.0, onceOnSkip: true, actions: [{ type: 'spawn_npc', targetId: 'phase_e' }] }] },
    ],
    storyNodes: [],
    events: [
      { id: 'ev_wave1', name: '第一波刷怪', triggerType: 'enter_zone', from: ['tz_wave'], require: 'all', actions: [{ type: 'spawn_wave', enemyIds: ['wa1', 'wa2', 'wa3'] }] },
      { id: 'ev_wave2', name: '第二波增援', triggerType: 'kill_all', from: ['wa1', 'wa2', 'wa3'], require: 'all', actions: [{ type: 'spawn_wave', enemyIds: ['wb1', 'wb2', 'wb3'] }] },
      { id: 'ev_wave3', name: '第三波增援', triggerType: 'kill_all', from: ['wb1', 'wb2', 'wb3'], require: 'all', actions: [{ type: 'spawn_wave', enemyIds: ['wc1', 'wc2', 'wc3'] }] },
      { id: 'ev_phase', name: '首领阶段转换', triggerType: 'boss_phase', from: ['enc2_a'], require: 'all', triggerConfig: { hpPercent: 50 }, actions: [{ type: 'spawn_npc', targetId: 'phase_e' }] },
    ],
  };
}

function makeBrainHandleTool() {
  class Channel { postMessage() {} }
  const cindy = {
    fs: async req => (req.op === 'write' ? { ok: true, bytes: String(req.content || '').length } : { ok: false, errorCode: 'ENOENT' }),
    library: async () => ({ ok: true, state: 'ready', capabilities: { version: 1, operations: [] } }),
    tasks: { create: async () => ({ taskId: 'sim' }), send: async () => {} },
  };
  const brain = { cindy, BroadcastChannel: Channel, console, setTimeout, clearTimeout, TextEncoder, TextDecoder, Buffer };
  brain.window = brain;
  vm.runInNewContext(readPlugin('main.js').replace('    startBrain();', '    root.test={handleTool};'), brain);
  return (tool, args) => handleToolInRealm(brain, tool, args);
}

function handleToolInRealm(brain, tool, args) {
  const realmArgs = vm.runInNewContext(`(${JSON.stringify(args)})`, brain);
  return brain.test.handleTool(tool, realmArgs);
}

(async () => {
  const handleTool = makeBrainHandleTool();
  const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader', '--disable-background-networking'] });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.route('https://wb.test/**', route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/app-context') return route.fulfill({ json: { context: { uiLocale: 'zh-CN' } } });
      if (url.pathname === '/kv') return route.fulfill({ json: {} });
      if (url.pathname === '/wake') return route.fulfill({ json: { ok: true } });
      const f = path.join(pluginDir, decodeURIComponent(url.pathname).replace(/^\/+/, ''));
      if (f.startsWith(pluginDir + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) return route.fulfill({ path: f });
      return route.fulfill({ status: 404 });
    });

    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', e => pageErrors.push(e.message));
    await page.goto('https://wb.test/main-view.html');
    await page.waitForFunction(() => !!window.__workbench?.state?.data);

    const map = buildHybridMap();
    // Schema validity gate: validate() must have zero schema errors before testing analysis.
    const valErrors = await page.evaluate(m => window.WorkbenchValidate.validate(m).errors, map);
    assert.equal(valErrors.length, 0, 'hybrid fixture must pass schema validation: ' + JSON.stringify(valErrors));

    // === A. Pure engine acceptance on spatial, layers and stages ===
    const pure = await page.evaluate(m => {
      const VP = window.ViewerPacing;
      const res = VP.compute({ data: m, wallOcclusion: true });
      const nearS = (zTarget) => res.samples.reduce((a, b) => Math.abs(a.z - zTarget) < Math.abs(b.z - zTarget) ? a : b);
      // Only initially present enemies & no wave events: baseline for opening pressure
      const initOnly = JSON.parse(JSON.stringify(m));
      initOnly.enemies = initOnly.enemies.filter(e => !e.initialHidden);
      initOnly.events = []; initOnly.cutscenes = [];
      const base = VP.compute({ data: initOnly, wallOcclusion: true });
      // Without under-bridge enemy
      const noUnder = JSON.parse(JSON.stringify(m));
      noUnder.enemies = noUnder.enemies.filter(e => e.id !== 'under_e');
      const noUnderRes = VP.compute({ data: noUnder, wallOcclusion: true });
      let bridgeDeckLeak = 0;
      for (let i = 0; i < res.samples.length; i++) {
        if (res.samples[i].layer === 1 && (res.samples[i].z < 41 || res.samples[i].z > 51)) continue; // bridge interior only
        if (res.samples[i].layer !== 1) continue;
        bridgeDeckLeak = Math.max(bridgeDeckLeak, Math.abs(res.samples[i].p - noUnderRes.samples[i].p));
      }
      const heat = VP.computeHeat(m, { floorId: 'all', wallOcclusion: true });
      let outdoorTerrainHeatCells = 0;
      for (let j = 0; j < heat.nz; j++) {
        for (let i = 0; i < heat.nx; i++) {
          if (heat.values[j * heat.nx + i] < 0.2) continue;
          const x = heat.bounds.minX + (i + 0.5) * heat.cell, z = heat.bounds.maxZ - (j + 0.5) * heat.cell;
          if (!m.rooms.some(r => window.WorkbenchGeometry.pointInPolygon([x, z], r.points))) outdoorTerrainHeatCells++;
        }
      }
      const bHeat = VP.computeHeat(m, { floorId: 'all', surfaceIds: ['bridge'], wallOcclusion: true });
      const bridgeHeatCells = bHeat ? bHeat.values.filter(v => v > 0.1).length : 0;
      const wStages = res.stages.filter(s => ['ev_wave1', 'ev_wave2', 'ev_wave3'].includes(s.ruleId));
      // Cross-layer open mezzanine coupling: 3m above a clear route spot, pressure MUST reach ground layer
      const clearBefore = nearS(22).p;
      const mezz = JSON.parse(JSON.stringify(m));
      mezz.terrain.surfaces.push({ id: 'mezz', name: '开敞夹层', kind: 'platform', walkable: true, solid: true, layer: 2, borderStyle: 'open', points: [[-4, 19, 3], [4, 19, 3], [4, 25, 3], [-4, 25, 3]] });
      mezz.enemies.push({ id: 'mezz_e', name: '夹层射手', center: [0.8, 22], elevation: 3, floorId: '1F', branch: 'main', tier: 'normal' });
      const mezzRes = VP.compute({ data: mezz, wallOcclusion: false });
      const nearSmezz = mezzRes.samples.reduce((a, b) => Math.abs(a.z - 22) < Math.abs(b.z - 22) ? a : b);
      const crossLayerMezzGain = nearSmezz.p - clearBefore;
      return {
        encP: [nearS(9.5).p, nearS(45.5).p, nearS(67).p],
        encY: [nearS(9.5).y, nearS(45.5).y, nearS(67).y],
        encRooms: nearS(67).room, bridgeLayerSample: nearS(45.5).layer,
        bridgeDeckLeak, outdoorTerrainHeatCells, bridgeHeatCells,
        openPeak: res.peak.v, initOnlyPeak: base.peak.v,
        wStageCount: wStages.length,
        wNewCounts: wStages.map(s => s.newlySpawnedIds.length),
        wPressures: wStages.map(s => s.p),
        stageOrder: wStages.map(s => s.ruleId),
        hasBossPhaseStage: res.stages.some(s => s.kind === 'boss_phase'), crossLayerMezzGain,
        stageBasis: res.stagePacing.basis,
        mLen: res.L, bandsCount: res.bands.length,
      };
    }, map);

    // 1) All three encounters recognized on slope (elevated above floor 0), bridge and indoor room
    assert(pure.encP[0] > 0.5 && pure.encP[1] > 0.4 && pure.encP[2] > 0.4, 'three encounters must register pressure: ' + JSON.stringify(pure.encP));
    assert(pure.encY[0] > 0.8 && pure.encY[0] < 2.2, 'slope sample uses true slope ground height: ' + pure.encY[0]);
    assert.equal(pure.encRooms, 'r_hall', 'indoor encounter identified in room');
    assert.equal(pure.bridgeLayerSample, 1, 'bridge route sample resolved to bridge layer');
    // 2) Bridge and under-bridge are separated on deck samples
    assert(pure.bridgeDeckLeak < 0.05, 'under-bridge enemy must not create false bridge-deck pressure: ' + pure.bridgeDeckLeak);
    // 3) Opening pressure excludes unspawned waves; stage model shows 3 waves in causal order
    assert(Math.abs(pure.openPeak - pure.initOnlyPeak) < 1e-6, `opening must not include unspawned enemies: ${pure.openPeak} vs ${pure.initOnlyPeak}`);
    assert.equal(pure.wStageCount, 3, 'three sequential wave stages');
    assert.deepEqual(pure.stageOrder, ['ev_wave1', 'ev_wave2', 'ev_wave3'], 'wave causal order preserved');
    assert.deepEqual(pure.wNewCounts, [3, 3, 3], 'each wave spawns its own 3 enemies');
    assert(pure.wPressures.every(p => p > 0.5), 'each wave stage has non-zero pressure: ' + JSON.stringify(pure.wPressures));
    assert(pure.hasBossPhaseStage && pure.stageBasis === 'predicted', 'boss phase stage and predictive basis');
    assert(pure.crossLayerMezzGain > 0.15, 'open cross-layer mezzanine pressure must reach ground below (universal cross/non-cross-layer): ' + pure.crossLayerMezzGain);

    // Boss mechanic pressure: boss_phase with damage_area hazards has higher p than without, plus finale resolution drop
    const bossCurve = await page.evaluate(m => {
      const VP = window.ViewerPacing;
      const base = JSON.parse(JSON.stringify(m));
      base.enemies = base.enemies.filter(e => ['enc3_a', 'enc2_a'].includes(e.id));
      base.enemies.push({ id: 'boss_x', name: '首领', center: [0, 64], elevation: 6, floorId: 'hall', roomId: 'r_hall', tier: 'boss', branch: 'main' });
      base.events = [{ id: 'bp', name: '二阶段落雷', triggerType: 'boss_phase', from: ['boss_x'], triggerConfig: { hpPercent: 50 }, actions: [{ type: 'damage_area', at: [0, 64, 6], radius: 3.5, damage: 30, telegraphSec: 1.0 }, { type: 'damage_area', at: [2, 66, 6], radius: 3.5, damage: 30, telegraphSec: 1.0 }] }];
      base.storyNodes = [
        { id: 'bn', step: 2, title: '首领战', kind: 'boss', position: [0, 62, 6], roomId: 'r_hall', prereqs: [], objectives: [{ type: 'kill_enemies', targetIds: ['boss_x'] }] },
        { id: 'fn', step: 3, title: '通关收尾', kind: 'finale', position: [0, 76, 6], roomId: 'r_hall', prereqs: ['bn'], objectives: [{ type: 'enter_zone' }] },
      ];
      const noHaz = JSON.parse(JSON.stringify(base));
      noHaz.events[0].actions = [{ type: 'show_message', text: '转阶段' }];
      const mH = VP.compute({ data: base, wallOcclusion: false });
      const mN = VP.compute({ data: noHaz, wallOcclusion: false });
      const sH = mH.stages.find(s => s.kind === 'boss_phase');
      const sN = mN.stages.find(s => s.kind === 'boss_phase');
      const last = mH.stages[mH.stages.length - 1];
      return { pHaz: sH.p, pNoHaz: sN.p, hCount: sH.hazardCount, hPressure: sH.hazardPressure, lastKind: last.kind, lastP: last.p, bossP: mH.stages.find(s => s.id === 'node_bn')?.p };
    }, map);
    assert(bossCurve.hCount === 2 && bossCurve.hPressure > 0.5, 'boss phase AoE hazard pressure counted: ' + JSON.stringify(bossCurve));
    assert(bossCurve.pHaz > bossCurve.pNoHaz + 0.5, `damage_area hazards raise phase peak (with=${bossCurve.pHaz} without=${bossCurve.pNoHaz})`);
    assert.equal(bossCurve.lastKind, 'resolution', 'finale node produces resolution stage');
    assert(bossCurve.lastP < bossCurve.pHaz, `finale release pressure drops after boss defeated (${bossCurve.lastP} < ${bossCurve.pHaz})`);
    // 5) Heatmap covers non-room walkable terrain and per-layer bridge
    assert(pure.outdoorTerrainHeatCells > 150, 'heatmap covers freeform terrain outside rooms');
    assert(pure.bridgeHeatCells > 10, 'per-layer bridge heatmap computed');

    // === B. UI chart, mode switch, hover, heatmap and live mutation sync ===
    await page.evaluate(m => {
      window.__workbench.loadMap('p0_hybrid', m);
      window.__workbench.setPacingOcclusion(true);
    }, map);
    await page.waitForTimeout(300);
    const uiSpatial = await page.evaluate(() => {
      const st = window.__workbench.state;
      return {
        visible: !document.getElementById('pacingPanel').hidden,
        peakV: st.pacing.m.peak.v,
        polyPoints: document.querySelectorAll('#pacingChart polyline.wb-pace-curve').length
          ? document.querySelector('#pacingChart polyline.wb-pace-curve').getAttribute('points').split(' ').length : 0,
        summary: document.getElementById('pacingSummary').textContent,
      };
    });
    assert(uiSpatial.visible && uiSpatial.polyPoints > 20, 'spatial curve drawn in UI');

    // Agent diagnostics (real main.js handleTool validate_and_analyze) vs UI spatial curve
    const agentSummary = (await handleTool('validate_and_analyze', { mapJson: map, wallOcclusion: true, compact: true, includeCriticPacket: false })).result.pacingSummary;
    assert.equal(Number(uiSpatial.peakV.toFixed(2)), agentSummary.peakValue, 'UI spatial peak matches Agent pacingSummary.peakValue');
    assert.equal(agentSummary.basis, 'predicted');
    assert(agentSummary.stageCount >= 4 && agentSummary.waveStageCount >= 3, 'Agent summary exposes stage/wave analysis');

    // Toggle to stage/wave view and hover
    await page.click('#paceModeBtn');
    await page.waitForTimeout(150);
    const stageUi = await page.evaluate(() => {
      const st = window.__workbench.state;
      return { mode: st.pacing.mode, samples: st.pacing.curve.samples.length, summary: document.getElementById('pacingSummary').textContent, note: document.getElementById('pacingNote').textContent };
    });
    assert.equal(stageUi.mode, 'stages');
    assert(stageUi.samples >= 4 && stageUi.note.includes('非试玩日志'), 'stage view shown with predictive label');
    const box = await page.locator('#pacingChart').boundingBox();
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await page.waitForTimeout(100);
    const hoverText = await page.evaluate(() => document.getElementById('paceHover').textContent);
    assert(hoverText.includes('阶段'), 'stage hover label works: ' + hoverText);

    // Back to spatial, enable heatmap (2D + 3D) and verify freeform coverage
    await page.click('#paceModeBtn');
    await page.evaluate(() => { window.__workbench.state.layers.heat = true; window.__workbench.commitMapMutation('ui'); });
    await page.waitForTimeout(200);
    const heat2d = await page.evaluate(() => !!document.querySelector('#map image.wb-heat'));
    assert(heat2d, '2D heatmap image rendered');
    await page.evaluate(async () => { await window.__workbench.setMode('3d'); window.__workbench.view3d.setView('iso'); });
    await page.waitForTimeout(600);
    const heat3d = await page.evaluate(() => window.__workbench.view3d.look.heatPlanes);
    assert(heat3d >= 2, '3D heatmap draws terrain layers in 3D (heatPlanes=' + heat3d + ')');
    await page.evaluate(async () => { await window.__workbench.setMode('2d'); });

    // Mutate enemy position / count / type / trigger -> chart and Agent diagnostics both update & stay identical
    await page.evaluate(() => {
      const d = window.__workbench.state.data;
      const e = d.enemies.find(x => x.id === 'enc1_a');
      e.center = [0.5, 38]; e.elevation = 6; // move first encounter onto bridge area
      e.tier = 'boss'; // change weight
      d.enemies.push({ id: 'extra_m', name: '新增怪', center: [-1, 38], elevation: 6, floorId: '1F', surfaceId: 'slope', enemyType: 'melee', tier: 'elite', branch: 'main' });
      window.__workbench.commitMapMutation('edit');
    });
    await page.waitForTimeout(200);
    const mutatedUiPeak = await page.evaluate(() => window.__workbench.state.pacing.m.peak.v);
    assert.notEqual(Number(mutatedUiPeak.toFixed(2)), Number(uiSpatial.peakV.toFixed(2)), 'mutating enemies updates UI curve');
    const mutatedData = await page.evaluate(() => JSON.parse(JSON.stringify(window.__workbench.state.data)));
    const mutatedAgent = (await handleTool('validate_and_analyze', { mapJson: mutatedData, wallOcclusion: true, compact: true, includeCriticPacket: false })).result.pacingSummary;
    assert.equal(Number(mutatedUiPeak.toFixed(2)), mutatedAgent.peakValue, 'after mutation Agent and UI stay in sync');

    // === C. Legacy room-only map regression (showcase built-in) ===
    const legacy = await page.evaluate(() => {
      const mapData = JSON.parse(JSON.stringify(window.__workbench.maps.showcase));
      window.__workbench.loadMap('showcase_legacy', mapData);
      window.__workbench.setPacingOcclusion(true);
      const st = window.__workbench.state;
      return { has: !!st.pacing, peak: st.pacing?.m?.peak?.v || 0, L: st.pacing?.m?.L || 0, heat: (() => { st.layers.heat = true; window.__workbench.commitMapMutation('ui'); return !!document.querySelector('#map image.wb-heat'); })() };
    });
    assert(legacy.has && legacy.peak > 0 && legacy.L > 5 && legacy.heat, 'legacy room map pacing & heatmap not regressed: ' + JSON.stringify(legacy));

    assert.deepEqual(pageErrors, [], 'no page errors: ' + pageErrors.join(' | '));
    console.log('PASS pacing-unified: hybrid slope/bridge/indoor encounters, cross-layer bridge isolation, 3 causal waves + boss phase, freeform heatmap, UI/Agent sync, legacy rooms');
  } finally {
    await browser.close();
  }
})().catch(err => { console.error(err); process.exit(1); });
