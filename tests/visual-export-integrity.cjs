'use strict';
// P1 + P2 regression: art-shaped whitebox objects (objects[].visual) & HTML export integrity.
// Uses one hybrid fixture map across validation, fit/rotation/overhang, special objects,
// state/edit/undo/save round-trip, whitebox toggle, real brain export_whitebox and offline file:// run.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const rootDir = path.resolve(__dirname, '..');
const pluginDir = path.join(rootDir, 'plugin');
const readPlugin = name => fs.readFileSync(path.join(pluginDir, name), 'utf8');

function buildFixtureMap() {
  const rect2 = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  return {
    schemaVersion: 1,
    meta: {
      provenance: { kind: 'design', label: 'P1P2 test', source: 'tests/visual-export-integrity.cjs', generatedAt: '2026-12-30T22:00:00+08:00' },
      designIntent: { genre: 'isometric-arpg', secretDesignNote: 'INTERNAL_DESIGN_INTENT_MUST_NOT_EXPORT' },
      title: 'P1P2 物件与导出验收', units: 'm', bounds: { minX: -26, maxX: 26, minZ: -14, maxZ: 34 },
      player: { radius: 0.35, height: 1.8, eyeHeight: 1.65, walkSpeed: 4.5, runSpeed: 6, stepHeight: 0.3, rollDistance: 3, rollDuration: 0.3, interactionRange: 2.6 },
    },
    floors: [
      { id: 'B1', name: '基座层', elevation: 0, height: 4 },
      { id: 'F1', name: '桥面层', elevation: 4, height: 4 },
    ],
    terrain: {
      surfaces: [
        { id: 'ground_main', name: '主地面', kind: 'ground', floorId: 'B1', walkable: true, solid: true, layer: 0, borderStyle: 'open', points: [[-20, -10, 0], [20, -10, 0], [20, 32, 0], [-20, 32, 0]], material: { color: '#78896a', notes: 'SURFACE_MAT_NOTE' } },
        { id: 'bridge_over', name: '跨层桥', kind: 'bridge', floorId: 'F1', walkable: true, solid: true, layer: 1, borderStyle: 'railing', points: [[-2, 10, 4], [2, 10, 4], [2, 20, 4], [-2, 20, 4]], material: { color: '#a39170' } },
      ],
      splines: [],
    },
    rooms: [{ id: 'room_b', name: '附房', status: 'planned', floorId: 'B1', spaceType: 'indoor', roofCoverage: 'covered', wallHeight: 3.5, openEdges: [0], points: rect2(-18, 23, -9, 31) }],
    doors: [], windows: [], stairs: [], water: [],
    objects: [
      {
        id: 'tri_rock', name: '三角岩石', kind: 'cover', floorId: 'B1', groundSnap: true, solid: true, walkable: false, climbable: false,
        height: 2.2, color: '#677687', points: [[-14, -5], [-9, -5], [-14, 0]], notes: 'OBJECT_INTERNAL_NOTE',
        visual: {
          color: '#677687', notes: 'P2_SECRET_VISUAL_NOTE', internalReviewMemo: { reviewer: 'secret' },
          components: [{ shape: 'box', size: [5, 2.2, 5], offset: [0, 1.1, 0], notes: 'COMP_SECRET_NOTE' }],
        },
      },
      {
        id: 'bar_rock', name: '细长石块', kind: 'cover', floorId: 'B1', groundSnap: true, solid: true, walkable: false, climbable: false,
        height: 1.8, color: '#776655', points: rect2(-5, -5, -1, -4),
        visual: { rotationY: 90, color: '#776655', components: [{ shape: 'box', size: [4, 1.8, 1], offset: [0, 0.9, 0] }] },
      },
      {
        id: 'bar_rock_rad', name: '细长石块弧度', kind: 'cover', floorId: 'B1', groundSnap: true, solid: true, walkable: false, climbable: false,
        height: 1.8, color: '#776655', points: rect2(-5, -2, -1, -1),
        visual: { rotationY: Math.PI / 2, color: '#776655', components: [{ shape: 'box', size: [4, 1.8, 1], offset: [0, 0.9, 0] }] },
      },
      {
        id: 'canopy_tree', name: '树冠松树', kind: 'cover', floorId: 'B1', groundSnap: true, solid: true, walkable: false, climbable: false,
        height: 1.6, color: '#4c3728', points: rect2(2.5, -4.5, 3.5, -3.5),
        visual: {
          overhang: true, color: '#4c3728',
          components: [
            { shape: 'cylinder', radius: 0.22, height: 3, offset: [0, 1.5, 0], color: '#4c3728' },
            { shape: 'cone', radius: 2.3, height: 3, offset: [0, 3.8, 0], color: '#245347' },
          ],
        },
      },
      {
        id: 'crate_v', name: '可移动美术箱', kind: 'movable-crate', floorId: 'B1', solid: true, walkable: true, climbable: true, height: 1.0, color: '#aa7744', points: rect2(11, -5, 12, -4),
        movable: { enabled: true, weight: 10, pushable: true, carryable: true, activatesPressurePlate: true, pushSpeed: 2.4, carrySpeedMultiplier: 0.8, stackable: true },
        visual: { color: '#aa7744', components: [{ shape: 'box', size: [0.94, 0.94, 0.94], offset: [0, 0.47, 0] }, { shape: 'box', size: [0.98, 0.1, 0.98], offset: [0, 0.48, 0] }] },
      },
      {
        id: 'gate_v', name: '美术闸门', kind: 'gate', floorId: 'B1', groundSnap: true, solid: true, walkable: false, height: 2.8, color: '#886655', points: rect2(6, -4.4, 8.4, -3.8),
        initialState: 'closed', states: [{ id: 'closed', name: '关闭', solid: true, present: true }, { id: 'open', name: '打开', solid: false, present: false }],
        visual: { color: '#886655', components: [{ shape: 'box', size: [2.4, 2.8, 0.6], offset: [0, 1.4, 0] }] },
      },
      {
        id: 'clue_v', name: '线索卷轴', kind: 'interaction', floorId: 'B1', groundSnap: true, solid: false, walkable: false, climbable: false, height: 0.4, color: '#d8b46a', points: rect2(-0.5, -5.5, 0.5, -4.5),
        visual: { color: '#d8b46a', components: [{ shape: 'box', size: [0.7, 0.12, 0.4], offset: [0, 0.06, 0] }, { shape: 'cylinder', radius: 0.08, height: 0.5, offset: [0, 0.12, 0], rotation: [0, 0, Math.PI / 2], color: '#a87b3c' }] },
      },
      { id: 'tz_go', name: '增援触发区', kind: 'trigger-zone', floorId: 'B1', solid: false, height: 0.05, points: rect2(-2, -1, 2, 1) },
    ],
    enemies: [
      { id: 'wave1_e', name: '伏兵', center: [4, -0.5], elevation: 0, floorId: 'B1', surfaceId: 'ground_main', tier: 'normal', initialHidden: true, branch: 'main' },
    ],
    routes: [{ id: 'main', name: '主线', kind: 'main', floorId: 'B1', points: [[-14, -8], [0, -7], [12, -8]] }],
    links: [],
    events: [
      { id: 'ev_clue', name: '查看线索卷轴', triggerType: 'interact', from: ['clue_v'], to: [], require: 'all', actions: [{ type: 'show_message', text: '卷轴线索已触发' }] },
      { id: 'ev_wave', name: '进入增援触发区', triggerType: 'enter_zone', from: ['tz_go'], to: [], require: 'all', actions: [{ type: 'spawn_wave', enemyIds: ['wave1_e'] }] },
    ],
    art: [{ id: 'fx_fog_only', name: '薄雾', kind: 'fog_volume', position: [5, 5, 0], groundSnap: true, collision: { solid: false }, material: { color: '#9fb8b5', opacity: 0.3 } }],
    vfx: [],
    storyNodes: [{ id: 'st_start', step: 1, title: '出发', kind: 'intro', position: [-14, -8, 0], surfaceId: 'ground_main', triggerRadius: 3, branch: 'main', objectives: [{ type: 'enter_zone' }] }],
    cutscenes: [],
  };
}

function createInMemoryBrain() {
  const dataStore = new Map(), workdirStore = new Map(), libStore = new Map();
  class Channel { postMessage() {} }
  const cindy = {
    fs: async req => {
      const store = req.root === 'workdir' ? workdirStore : dataStore;
      if (req.op === 'read') return store.has(req.path) ? { ok: true, content: store.get(req.path) } : { ok: false, errorCode: 'ENOENT' };
      if (req.op === 'write') { store.set(req.path, req.content); return { ok: true, bytes: Buffer.byteLength(String(req.content || ''), 'utf8') }; }
      if (req.op === 'delete') { store.delete(req.path); return { ok: true }; }
      return { ok: true };
    },
    library: async req => {
      if (req.op === 'open') return { ok: true, state: 'ready' };
      if (req.op === 'capabilities') return { ok: true, capabilities: { version: 1, operations: [] } };
      if (req.op === 'write') { libStore.set(req.path, req.content); return { ok: true, path: req.path, bytes: String(req.content || '').length }; }
      return { ok: true };
    },
    tasks: { create: async () => ({ taskId: 'sim' }), send: async () => {} },
  };
  const brain = { cindy, BroadcastChannel: Channel, console, setTimeout, clearTimeout, TextEncoder, TextDecoder, Buffer };
  brain.window = brain;
  vm.runInNewContext(readPlugin('main.js').replace('    startBrain();', '    root.test={handleTool};'), brain);
  const call = (tool, args) => {
    const realmArgs = vm.runInNewContext(`(${JSON.stringify(args)})`, brain);
    return brain.test.handleTool(tool, realmArgs);
  };
  return { call, workdirStore, dataStore, libStore };
}

(async () => {
  const { call, workdirStore } = createInMemoryBrain();
  const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader', '--disable-background-networking'] });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lw-p1p2-'));
  try {
    const fixture = buildFixtureMap();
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

    const val = await page.evaluate(m => window.WorkbenchValidate.validate(m), fixture);
    assert.equal(val.errors.length, 0, 'fixture must pass schema validation: ' + JSON.stringify(val.errors));

    // === P1.1 Validation parity with art[] (limits, shapes, code safety, budgets) ===
    const badVal = await page.evaluate(m => {
      const c33 = Array.from({ length: 33 }, () => ({ shape: 'box' }));
      const v33 = JSON.parse(JSON.stringify(m)); v33.objects[0].visual.components = c33;
      const a33 = JSON.parse(JSON.stringify(m)); a33.art.push({ id: 'a33', name: 'x', kind: 'custom_composite', position: [0, 0, 0], collision: { solid: false }, components: c33 });
      const badShape = JSON.parse(JSON.stringify(m)); badShape.objects[0].visual.components = [{ shape: 'hexa_donut_9000' }];
      const badCode = JSON.parse(JSON.stringify(m)); badCode.objects[0].visual.components = [{ shape: 'box', fn: 'evil()' }];
      return {
        v33: window.WorkbenchValidate.validate(v33).errors.map(e => e.code),
        a33: window.WorkbenchValidate.validate(a33).errors.map(e => e.code),
        shape: window.WorkbenchValidate.validate(badShape).errors.map(e => e.code),
        code: window.WorkbenchValidate.validate(badCode).errors.map(e => e.code),
      };
    }, fixture);
    assert(badVal.v33.includes('object-visual-components-limit') && badVal.a33.includes('art-components-limit'), '33 components rejected equally in visual and art: ' + JSON.stringify(badVal));
    assert(badVal.shape.includes('object-visual-shape-invalid'), 'nonexistent visual shape rejected');
    assert(badVal.code.includes('object-visual-unsafe-code'), 'code key in visual rejected');

    // Real brain import_map must refuse saving invalid visual map without draft override
    workdirStore.set('in/bad33.json', JSON.stringify(Object.assign({}, fixture, { objects: fixture.objects.map((o, i) => i === 0 ? { ...o, visual: { ...o.visual, components: Array.from({ length: 33 }, () => ({ shape: 'box' })) } } : o) })));
    const badImport = await call('import_map', { workdirPath: 'in/bad33.json', key: 'bad_visual_map', openCanvas: false, allowDraft: false });
    assert.equal(badImport.ok, false, 'agent import_map refuses invalid visual map');

    // === P1.2 Fit to polygon, rotationY, overhang & special object behavior in editor 3D ===
    await page.evaluate(async m => {
      window.__workbench.loadMap('p1p2_fixture', m);
      window.__workbench.setMode('3d').then(() => window.__workbench.view3d.setView('persp'));
    }, fixture);
    await page.waitForFunction(() => window.__workbench.state.mode === '3d' && !window.__workbench.view3d.look?.error, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(900);
    await page.evaluate(() => { window.__workbench.view3d.setView('walk'); window.__workbench.view3d.setShowArtVfx(true); });
    await page.waitForTimeout(400);

    const audit1 = await page.evaluate(() => window.__workbench.view3d.visualAudit());
    const byId = Object.fromEntries(audit1.map(a => [a.id, a]));
    assert(byId.tri_rock && byId.tri_rock.totalVertices > 0 && byId.tri_rock.outsideVertices === 0, `triangle rock visual must not extend outside triangle footprint: ${JSON.stringify(byId.tri_rock)}`);
    assert(byId.bar_rock && byId.bar_rock.outsideVertices === 0, `4x1 rotationY=90 visual inside points: ${JSON.stringify(byId.bar_rock)}`);
    assert(byId.bar_rock_rad && byId.bar_rock_rad.outsideVertices === 0, `4x1 rotationY=PI/2 visual inside points: ${JSON.stringify(byId.bar_rock_rad)}`);
    assert(byId.canopy_tree && byId.canopy_tree.overhang === true, 'canopy tree marked overhang');
    const treeW = byId.canopy_tree.bbox[2] - byId.canopy_tree.bbox[0];
    assert(treeW > 2.5, 'canopy non-colliding overhang visibly wider than 1m trunk footprint');

    // Canopy overhang has NO collision outside trunk: blockers only include trunk square edges (not canopy radius)
    const collisionInfo = await page.evaluate(() => {
      const d = window.__workbench.state.data;
      const segs = window.WorkbenchSpatial.collectUnifiedBlockers(d, 0, {});
      // Count segments near tree canopy outer region (e.g., x=5.5, z=-4 — inside canopy visual cone radius, outside 1m trunk square)
      const inCanopyOutsideTrunk = segs.filter(s => s.some(p => p[0] > 4.3 && p[0] < 5.8 && p[1] > -4.6 && p[1] < -3.4)).length;
      return { totalSegs: segs.length, inCanopyOutsideTrunk };
    });
    assert.equal(collisionInfo.inCanopyOutsideTrunk, 0, 'canopy overhang creates zero invisible collision outside trunk footprint');

    // Movable crate skin follows crate physics position on push
    await page.evaluate(() => {
      const v = window.__workbench.view3d;
      v.teleportWalk(10.0, -4.5, 0);
    });
    const crateBefore = await page.evaluate(() => {
      const p = window.__workbench.view3d.positions('crate_v')[0];
      const a = window.__workbench.view3d.visualAudit().find(x => x.id === 'crate_v');
      return { crateCenterX: (p[0]), visCx: a ? (a.bbox[0] + a.bbox[2]) / 2 : null };
    });
    assert(crateBefore.visCx !== null, 'movable crate renders its visual skin');
    const crateMoved = await page.evaluate(() => {
      const v = window.__workbench.view3d;
      for (let i = 0; i < 60; i++) v.stepPlaytest(1 / 60, [1, 0]); // walk +X into crate to push it
      const p = v.positions('crate_v')[0];
      const a = v.visualAudit().find(x => x.id === 'crate_v');
      return { crateCenterX: p[0], visCx: a ? (a.bbox[0] + a.bbox[2]) / 2 : null };
    });
    const deltaCrate = crateMoved.crateCenterX - crateBefore.crateCenterX, deltaVis = crateMoved.visCx - crateBefore.visCx;
    assert(Math.abs(deltaCrate) > 0.05 && Math.abs(deltaVis - deltaCrate) < 0.06, `crate skin must move with crate (deltaCrate=${deltaCrate}, deltaVis=${deltaVis})`);

    // Stateful gate visual respects present=false / true via object overrides
    const gateStates = await page.evaluate(() => {
      const wb = window.__workbench;
      const before = wb.view3d.visualAudit().some(x => x.id === 'gate_v');
      wb.setObjectState('gate_v', 'open');
      wb.commitMapMutation('edit-state-props');
      const afterOpen = wb.view3d.visualAudit().some(x => x.id === 'gate_v');
      wb.setObjectState('gate_v', 'closed');
      wb.commitMapMutation('edit-state-props');
      const afterClosed = wb.view3d.visualAudit().some(x => x.id === 'gate_v');
      return { before, afterOpen, afterClosed };
    });
    assert(gateStates.before && !gateStates.afterOpen && gateStates.afterClosed, 'gate visual follows present state while using standard states: ' + JSON.stringify(gateStates));

    // Edit footprint size + undo; rotate points polygon; whitebox toggle keeps collision identical
    const editCycle = await page.evaluate(() => {
      const wb = window.__workbench, v = wb.view3d;
      const origPts = JSON.parse(JSON.stringify(wb.state.data.objects.find(o => o.id === 'bar_rock').points));
      const origAudit = v.visualAudit().find(x => x.id === 'bar_rock');
      const origBoxW = origAudit.bbox[2] - origAudit.bbox[0];
      // Scale footprint width through public inspector API (4m -> 6.5m)
      wb.updateEntityField('bar_rock', { width: 6.5 });
      const scaledAudit = v.visualAudit().find(x => x.id === 'bar_rock');
      const scaledBoxW = scaledAudit ? scaledAudit.bbox[2] - scaledAudit.bbox[0] : 0;
      wb.undoEdit();
      const undoAudit = v.visualAudit().find(x => x.id === 'bar_rock');
      const undoBoxW = undoAudit ? undoAudit.bbox[2] - undoAudit.bbox[0] : 0;
      // Rotate footprint by 37 degrees
      const rot = (pts, deg) => {
        const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
        const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cz = pts.reduce((a, p) => a + p[1], 0) / pts.length;
        return pts.map(([x, z]) => [+(cx + (x - cx) * c - (z - cz) * s).toFixed(3), +(cz + (x - cx) * s + (z - cz) * c).toFixed(3)]);
      };
      const barObj = wb.state.data.objects.find(o => o.id === 'bar_rock');
      barObj.points = rot(origPts, 37);
      wb.commitMapMutation('edit-vertices');
      const rotOutside = v.visualAudit().find(x => x.id === 'bar_rock')?.outsideVertices;
      barObj.points = origPts;
      wb.commitMapMutation('edit-vertices');
      // Collision segment count before vs after whitebox toggle
      const blockCount = () => window.WorkbenchSpatial.collectUnifiedBlockers(wb.state.data, 0, {}).length;
      const blkArt = blockCount();
      v.setShowArtVfx(false);
      const wbVisualCount = v.visualAudit().length;
      const blkWhitebox = blockCount();
      v.setShowArtVfx(true);
      const artVisualCount2 = v.visualAudit().length;
      return { origBoxW, scaledBoxW, undoBoxW, rotOutside, wbVisualCount, artVisualCount2, blkArt, blkWhitebox };
    });
    assert(editCycle.scaledBoxW > editCycle.origBoxW + 0.8, `scale footprint expands visual (orig ${editCycle.origBoxW} -> scaled ${editCycle.scaledBoxW})`);
    assert(Math.abs(editCycle.undoBoxW - editCycle.origBoxW) < 0.05, 'undo restores footprint and visual size');
    assert.equal(editCycle.rotOutside, 0, 'rotated points polygon still contains every visual vertex');
    assert.equal(editCycle.wbVisualCount, 0, 'pure whitebox mode renders zero art visuals');
    assert(editCycle.artVisualCount2 >= 7, 'switching back to art mode restores visuals');
    assert.equal(editCycle.blkArt, editCycle.blkWhitebox, 'collision segments identical in art and pure-whitebox modes');

    // Save -> reload round-trip through real brain create_or_update_map / get_map
    const brainImport = await call('import_map', { workdirPath: (() => { workdirStore.set('in/good.json', JSON.stringify(fixture)); return 'in/good.json'; })(), key: 'p1p2_fixture', openCanvas: false, allowDraft: false });
    assert(brainImport.ok === true || brainImport.result?.ok === true, 'valid fixture imports into real brain: ' + JSON.stringify(brainImport).slice(0, 240));
    const reopened = await call('get_map', { key: 'p1p2_fixture' });
    const savedMap = reopened.result?.map || reopened.result?.data || reopened.result?.mapJson || reopened.map || reopened.data;
    assert(savedMap && Array.isArray(savedMap.objects), 'get_map returns saved map JSON');
    const reopenCheck = await page.evaluate(async m => {
      window.__workbench.loadMap('p1p2_reopen', m);
      window.__workbench.setMode('3d');
      window.__workbench.view3d.setView('walk');
      await new Promise(r => setTimeout(r, 500));
      const a = window.__workbench.view3d.visualAudit();
      return { count: a.length, outside: a.filter(x => !x.overhang && x.outsideVertices > 0).length };
    }, savedMap);
    assert(reopenCheck.count >= 7 && reopenCheck.outside === 0, 'save & reload preserves visuals and fit: ' + JSON.stringify(reopenCheck));

    // === P2.1 Export whitelist & nested visual sanitization through REAL export_whitebox tool ===
    const exp = await call('export_whitebox', { key: 'p1p2_fixture', format: 'html', workdirPath: 'out/exported.html', promptSaveAs: false });
    assert(workdirStore.has('out/exported.html'), 'export_whitebox wrote HTML to workdir via host bridge');
    const html = workdirStore.get('out/exported.html');
    assert(html.includes('INTERNAL_DESIGN_INTENT_MUST_NOT_EXPORT') === false, 'designIntent secret stripped');
    assert(html.includes('P2_SECRET_VISUAL_NOTE') === false, 'visual internal note stripped from HTML source');
    assert(html.includes('COMP_SECRET_NOTE') === false, 'component nested note stripped from HTML source');
    assert(html.includes('OBJECT_INTERNAL_NOTE') === false, 'object internal note stripped from HTML source');
    assert(html.includes('SURFACE_MAT_NOTE') === false, 'surface material nested note stripped');

    const htmlPath = path.join(tmpDir, 'offline-export.html');
    fs.writeFileSync(htmlPath, html, 'utf8');

    // Load exported offline HTML in an isolated network-disabled browser context via file://
    const offlineCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await offlineCtx.setOffline(true);
    const offPage = await offlineCtx.newPage();
    const netRequests = [], offErrors = [];
    offPage.on('request', req => { if (/^https?:/i.test(req.url())) netRequests.push(req.url()); });
    offPage.on('pageerror', e => offErrors.push(e.message));
    await offPage.goto('file:///' + htmlPath.replace(/\\/g, '/'));
    await offPage.waitForFunction(() => window.__standalonePlaytest?.view3d?.isWalk(), null, { timeout: 25000 });
    await offPage.waitForTimeout(400);

    const offCheck = await offPage.evaluate(() => {
      const d = __standalonePlaytest.MAP_DATA, v = __standalonePlaytest.view3d;
      const surfs = Object.fromEntries(d.terrain.surfaces.map(s => [s.id, s.floorId]));
      const tri = d.objects.find(o => o.id === 'tri_rock');
      // Walk collision on tri_rock and bridge layer check
      v.teleportWalk(-10.5, -4.5, 0); // inside right angle side of triangle (-14,-5)-(-9,-5) ... move toward (-11,-3)
      const beforeRock = [v.playerState.x, v.playerState.z];
      for (let i = 0; i < 40; i++) v.stepPlaytest(1 / 30, [-0.7, -0.7]);
      // Bridge floor layer & footY
      v.teleportWalk(0, 14, 4);
      v.stepPlaytest(1 / 30, [0, 0]);
      const bridgeY = v.playerState.footY;
      // Clue F interaction
      v.teleportWalk(0, -5, 0);
      v.stepPlaytest(1 / 30, [0, 0]);
      const prompt = document.getElementById('gl3dPrompt')?.textContent || '';
      const clueOk = v.tryWalkInteract();
      // Wave trigger zone
      v.teleportWalk(0, 0, 0);
      for (let i = 0; i < 10; i++) v.stepPlaytest(1 / 30, [0.01, 0]);
      const wave = v.playtestState.npcs.find(n => n.id === 'wave1_e');
      const visAudit = v.visualAudit();
      return {
        surfs, hasVisNotes: tri.visual.notes !== undefined || tri.visual.internalReviewMemo !== undefined || tri.visual.components[0].notes !== undefined,
        hasVisualBoxComp: tri.visual.components[0].size[0] === 5,
        visCount: visAudit.length, badVisuals: visAudit.filter(x => !x.overhang && x.outsideVertices > 0).length,
        triBox: visAudit.find(x => x.id === 'tri_rock')?.bbox,
        bridgeY, prompt, clueOk, waveUnhidden: wave && wave.hidden === false,
        storyNodes: d.storyNodes.length,
        colliderCount: window.WorkbenchSpatial.collectUnifiedBlockers(d, 0, {}).length,
      };
    });

    assert.equal(offCheck.surfs.ground_main, 'B1');
    assert.equal(offCheck.surfs.bridge_over, 'F1', 'terrain.surfaces[].floorId preserved in HTML export');
    assert.equal(offCheck.hasVisNotes, false, 'nested visual notes stripped in exported runtime MAP_DATA');
    assert.equal(offCheck.hasVisualBoxComp, true, 'visual components preserved for rendering');
    assert.equal(offCheck.visCount, reopenCheck.count, 'offline visual count matches editor');
    assert.equal(offCheck.badVisuals, 0, 'offline visual containment holds');
    const edTri = editCycle.origBoxW; void edTri;
    const edTriW = byId.tri_rock.bbox[2] - byId.tri_rock.bbox[0];
    assert(offCheck.triBox && Math.abs((offCheck.triBox[2] - offCheck.triBox[0]) - edTriW) < 0.05, `offline visual dimensions match pre-export (${JSON.stringify(offCheck.triBox)} vs edW ${edTriW})`);
    assert.equal(offCheck.colliderCount, collisionInfo.totalSegs, 'collision blocker segment count identical before/after export');
    assert(Math.abs(offCheck.bridgeY - 4) < 0.2, `offline player stands on bridge deck layer y=4 (got ${offCheck.bridgeY})`);
    assert(offCheck.clueOk && offCheck.prompt.includes('线索卷轴'), 'offline clue interaction prompt and F trigger work');
    assert.equal(offCheck.waveUnhidden, true, 'offline enter_zone spawn_wave event logic works');
    assert.equal(netRequests.length, 0, 'offline file:// made zero HTTP(S) network requests: ' + netRequests.join(', '));
    assert.deepEqual(offErrors, [], 'offline page errors: ' + offErrors.join(' | '));
    assert.deepEqual(pageErrors, [], 'editor page errors: ' + pageErrors.join(' | '));

    await offlineCtx.close();
    console.log('PASS visual-export-integrity: visual validation parity, polygon/rotation fit, overhang, crate/gate state skins, edit/undo/rotate/whitebox/save, floorId & nested export whitelist, real file:// offline consistency');
  } finally {
    await browser.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
})().catch(err => { console.error(err); process.exit(1); });
