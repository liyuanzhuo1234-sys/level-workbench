'use strict';
/**
 * Acceptance tests for Art/VFX Active Orchestration (lib/art-vfx-orchestration.js),
 * editor NextGen UI requirement-table panel, and standalone HTML runtime parity.
 *
 * Runs:
 *   node tests/art-vfx-orchestration.cjs
 */
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const vm = require('vm');
const { launchChrome } = require('./cdp-client.cjs');

const ROOT = path.resolve(__dirname, '..');
const PLUGIN = path.join(ROOT, 'plugin');
const LIB = path.join(PLUGIN, 'lib');
const CORE_SRC = fs.readFileSync(path.join(LIB, 'core.js'), 'utf8');
const DIRECTOR_SRC = fs.readFileSync(path.join(LIB, 'art-vfx-orchestration.js'), 'utf8');
const AVFX_SRC = fs.readFileSync(path.join(LIB, 'procedural-art-vfx.js'), 'utf8');

function makeVmContext() {
  const ctx = {
    console, Math, JSON, Date, Number, Array, Object, Set, Map, WeakMap,
    Float64Array, Int32Array, Uint8Array, Float32Array, Uint16Array, Uint32Array,
    RegExp, Error, TypeError, RangeError, String, Boolean, isNaN, isFinite, parseFloat, parseInt,
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  return ctx;
}

function loadRuntime({ appendDirectorToCore = false, includeValidator = true } = {}) {
  const ctx = makeVmContext();
  vm.runInNewContext(appendDirectorToCore ? CORE_SRC + '\n' + DIRECTOR_SRC : CORE_SRC, ctx, { filename: 'core.js' });
  vm.runInNewContext(AVFX_SRC, ctx, { filename: 'procedural-art-vfx.js' });
  if (!appendDirectorToCore) {
    // Load in isolation AFTER core exists.
    vm.runInNewContext(DIRECTOR_SRC, ctx, { filename: 'art-vfx-orchestration.js' });
  }
  assert(ctx.WorkbenchArtVfxDirector, 'WorkbenchArtVfxDirector must be exposed on root');
  void includeValidator;
  return ctx;
}

const FORBIDDEN_KEYS = new Set(['eval', 'code', 'script', 'js', 'fn', 'functionBody', 'shaderCode']);
function findForbiddenKey(obj, seen = new Set()) {
  if (!obj || typeof obj !== 'object') return null;
  if (seen.has(obj)) return null;
  seen.add(obj);
  if (Array.isArray(obj)) {
    for (const item of obj) { const hit = findForbiddenKey(item, seen); if (hit) return hit; }
    return null;
  }
  for (const [k, v] of Object.entries(obj)) {
    if (FORBIDDEN_KEYS.has(k)) return k;
    if (v && typeof v === 'object') { const hit = findForbiddenKey(v, seen); if (hit) return hit; }
  }
  return null;
}

function buildIncompleteFixture(ctx) {
  const built = ctx.LevelPipeline.buildNaturalTerrainArchetype(null, '溪谷森林古祭坛首领战与机关解谜', { seed: 42 });
  const map = JSON.parse(JSON.stringify(built.data));
  // Strip pre-existing VFX/cutscene bindings to simulate terrain+enemy-only greybox that omitted visual feedback.
  map.vfx = [];
  map.cutscenes = [];
  map.art = [];
  for (const n of map.storyNodes || []) {
    delete n.cutsceneId;
    n.onEnterActions = (n.onEnterActions || []).filter(a => !['play_cutscene', 'set_vfx'].includes(a.type));
    n.onCompleteActions = (n.onCompleteActions || []).filter(a => !['play_cutscene', 'set_vfx'].includes(a.type));
    n.objectives = (n.objectives || []).filter(o => o.type !== 'complete_cutscene');
  }
  for (const list of [map.events || [], map.links || []]) {
    for (const r of list) r.actions = (r.actions || []).filter(a => !['play_cutscene', 'set_vfx'].includes(a.type));
  }
  map.events = (map.events || []).filter(e => (e.actions || []).length > 0);
  // Add an explicit quiet / pure-exploration node anchored on a real ground coordinate.
  const anchor = (map.storyNodes && map.storyNodes[0]?.position) || [3, 2, 0];
  map.storyNodes.push({
    id: 'sn_quiet_vista',
    step: 98,
    title: '观景平台安静喘息漫步',
    kind: 'explore',
    description: '纯探索段落，无战斗、无机关，安静远眺山谷。',
    position: [Number(anchor[0]) + 3, Number(anchor[1]), Number(anchor[2] || 0)],
    triggerRadius: 3.5,
    prereqs: [],
    objectives: [{ type: 'enter_zone' }],
  });
  // Place an intentionally UNBOUND decorative loop emitter (never touched by any action/track).
  map.vfx.push({
    id: 'vfx_loose_deco_particles',
    name: '未绑定装饰测试粒子',
    kind: 'particles',
    position: [Number(anchor[0]) + 1.5, Number(anchor[1]), Number(anchor[2] || 0) + 0.2],
    radius: 3, count: 24, color: '#ff00aa', loop: true, active: true,
  });
  return map;
}

function runNodeTests() {
  console.log('--- [1] Node unit & integration tests ---');
  // UMD module must load before root.Workbench* dependencies exist (lazy dependency reads).
  const isolated = makeVmContext();
  vm.runInNewContext(DIRECTOR_SRC, isolated, { filename: 'art-vfx-orchestration.js' });
  assert.strictEqual(typeof isolated.WorkbenchArtVfxDirector.composeArtVfxForMap, 'function');
  for (const k of ['planArtVfxForBrief', 'composeArtVfxForMap', 'analyzeArtVfxCompleteness', 'formatRequirementTableMarkdown']) {
    assert.strictEqual(typeof isolated.WorkbenchArtVfxDirector[k], 'function', `export ${k}`);
  }

  // CommonJS module.exports branch.
  const cjsCtx = makeVmContext();
  cjsCtx.module = { exports: {} };
  vm.runInNewContext(DIRECTOR_SRC, cjsCtx, { filename: 'art-vfx-orchestration.cjs-sim.js' });
  assert.strictEqual(cjsCtx.module.exports, cjsCtx.WorkbenchArtVfxDirector);

  const ctx = loadRuntime({ appendDirectorToCore: true });
  const AV = ctx.WorkbenchArtVfxDirector;
  const V = ctx.WorkbenchValidate;
  const G = ctx.WorkbenchGeometry;
  const N = ctx.WorkbenchNextGen;

  // 1) Brief planner covers four categories, concrete placeholders, binding suggestions, and quiet segments.
  const brief = '雾气弥漫的古老遗迹，有飘落余烬与斜射光束氛围；机关启动要有玩法反馈，解锁铁闸门；法师施法解除封印、关键道具出现的剧情演出；入口到目的地需要远景地标光柱视觉引导。前段是安静漫步与纯探索观景的喘息段落，无战斗。';
  const plan = AV.planArtVfxForBrief(brief, { genre: 'isometric-arpg', targetEmotions: ['神秘', '压迫'] });
  for (const cat of ['space_atmosphere', 'gameplay_feedback', 'story_performance', 'visual_guidance']) {
    assert(plan.categories[cat], `plan categories has ${cat}`);
    assert(Array.isArray(plan.categories[cat].suggestions) && plan.categories[cat].suggestions.length > 0, `suggestions for ${cat}`);
    assert(plan.suggestions.some(s => s.intentCategory === cat), `flat suggestions includes ${cat}`);
  }
  assert(plan.suggestions.some(s => s.vfxKind || s.artKind), 'suggestions name concrete placeholder kinds');
  assert(plan.suggestions.every(s => s.formalAssetNeed && s.formalAssetNeed.assetType), 'each suggestion has formal asset direction');
  assert(plan.quietSegments.length >= 1, 'quiet/exploration passage detected in brief');
  assert(plan.quietSegments[0].reason && plan.quietSegments[0].matchedKeywords.length > 0);
  assert.strictEqual(AV.planArtVfxForBrief('peaceful quiet vista, pure exploration').quietSegments.length > 0, true, 'English quiet keywords');

  // 2) Incomplete map baseline.
  const base = buildIncompleteFixture(ctx);
  const inputSnapshot = JSON.stringify(base);
  const baseVal = V.validate(base);
  const baseRuleErr = G.validateTriggerRules(base);
  assert.strictEqual(baseVal.errors.length, 0, 'baseline validate 0 errors: ' + JSON.stringify(baseVal.errors.slice(0, 3)));
  assert.strictEqual(baseRuleErr.length, 0, 'baseline trigger rules 0 errors: ' + JSON.stringify(baseRuleErr.slice(0, 3)));

  const pre = AV.analyzeArtVfxCompleteness(base, { brief });
  assert(pre.summary.missingCount > 0 && pre.missingItems.length === pre.summary.missingCount);
  assert(pre.summary.quietExemptCount >= 1, 'quiet segment exempted');
  assert(pre.summary.quietExemptCount > 0);
  const quietIds = pre.quietSegments.map(q => q.storyNodeId);
  assert(quietIds.includes('sn_quiet_vista'), 'quiet node listed in quietSegments');
  assert(!pre.missingItems.some(m => m.storyNodeId === 'sn_quiet_vista'), 'quiet node NOT in missingItems');
  // Unbound decor particle must not be treated as bound feedback.
  assert(pre.summary.decorOnlyUnboundCount >= 1, 'unbound decorative emitter counted');
  assert(pre.unboundDecorVfx.some(v => v.id === 'vfx_loose_deco_particles'));
  assert(!pre.requirementTable.some(r => r.placeholder.vfxIds.includes('vfx_loose_deco_particles') && r.boundByEvent),
    'loose decorative particles never yield boundByEvent=true by proximity');

  // Important mechanism / boss nodes must be flagged missing.
  const mechOrBossMissing = pre.missingItems.some(m => m.category === 'gameplay_feedback') && pre.missingItems.some(m => m.category === 'story_performance');
  assert(mechOrBossMissing, 'missingItems cover gameplay_feedback and story_performance categories: ' + pre.missingItems.map(m => m.category).join(','));

  // 3) Compose on map: pure, valid, budgets, bindings, lifecycle.
  const composed = AV.composeArtVfxForMap(base, brief);
  assert.strictEqual(JSON.stringify(base), inputSnapshot, 'compose must not mutate input map');

  const val = V.validate(composed);
  const ruleErr = G.validateTriggerRules(composed);
  assert.strictEqual(val.errors.length, 0, 'compose validate 0 errors: ' + JSON.stringify(val.errors.slice(0, 4)));
  assert.strictEqual(ruleErr.length, 0, 'compose validateTriggerRules 0 errors: ' + JSON.stringify(ruleErr.slice(0, 4)));
  assert.strictEqual(composed.artVfxReport.validationErrorCount, 0);
  assert.strictEqual(composed.artVfxReport.triggerRuleErrorCount, 0);

  const post = AV.analyzeArtVfxCompleteness(composed, { brief });
  const limits = N.ART_BUDGET_LIMITS;
  assert(post.budget.ok, 'budget.ok true');
  assert(post.budget.vfxCount <= limits.maxVfxItems && post.budget.artCount <= limits.maxArtItems);
  assert(post.budget.totalParticlesEstimate <= limits.maxTotalParticles && post.budget.scatterInstances <= post.budget.maxScatterInstances);
  assert.strictEqual(post.missingItems.length, 0, 'all previously missing important items are bound after compose: ' + JSON.stringify(post.missingItems.map(m => m.id)));
  assert.strictEqual(post.completenessScore, 1);
  assert.strictEqual(post.summary.boundCount, post.summary.requiredCount);

  // Generated loop VFX must have BOTH open (set_vfx true or cutscene vfx track) and explicit close path.
  const allActionLists = [
    ...composed.events.map(e => e.actions || []),
    ...composed.storyNodes.flatMap(n => [...(n.onEnterActions || []), ...(n.onCompleteActions || [])]),
    ...composed.cutscenes.flatMap(c => (c.tracks || []).filter(t => t.type === 'signal').map(t => t.actions || [])),
  ];
  const allSetVfx = allActionLists.flat().filter(a => a && a.type === 'set_vfx');
  const genLoops = composed.vfx.filter(v => v.id.startsWith('avd_') && v.loop !== false);
  assert(genLoops.length > 0, 'compose generated loop VFX placeholders');
  for (const loop of genLoops) {
    const turnsOn = allSetVfx.some(a => a.targetId === loop.id && a.active !== false) ||
      composed.cutscenes.some(c => (c.tracks || []).some(t => t.type === 'vfx' && t.targetId === loop.id));
    const turnsOff = allSetVfx.some(a => a.targetId === loop.id && a.active === false) ||
      composed.cutscenes.some(c => (c.tracks || []).some(t => t.type === 'vfx' && t.targetId === loop.id && Number.isFinite(t.endT)));
    assert(turnsOn && turnsOff, `loop ${loop.id} has start and end lifecycle`);
    const referencingRow = post.requirementTable.find(r => r.placeholder.vfxIds.includes(loop.id) && r.boundByEvent);
    assert(referencingRow, `loop ${loop.id} referenced by a bound requirementTable row`);
  }

  // story cutsceneId on node always has explicit play_cutscene in onEnterActions (runtime does not auto-play cutsceneId).
  for (const n of composed.storyNodes) {
    if (n.cutsceneId) assert(n.onEnterActions.some(a => a.type === 'play_cutscene' && (a.cutsceneId || a.targetId) === n.cutsceneId), `node ${n.id} explicitly plays cutsceneId`);
  }

  // 4) Requirement table schema contract.
  assert(post.requirementTable.length >= 5);
  const allowedCats = new Set(['space_atmosphere', 'gameplay_feedback', 'story_performance', 'visual_guidance']);
  const allowedStatus = new Set(['bound', 'missing_feedback', 'quiet_no_fx_needed']);
  const seenCat = new Set();
  for (const r of post.requirementTable) {
    assert(r.id && typeof r.id === 'string');
    assert(r.storyNodeId === null || typeof r.storyNodeId === 'string');
    assert(r.storyNodeTitle === null || typeof r.storyNodeTitle === 'string');
    assert(allowedCats.has(r.category), 'valid category ' + r.category);
    seenCat.add(r.category);
    assert(typeof r.title === 'string' && r.title.length > 0);
    assert(Array.isArray(r.position) && r.position.length >= 2 && r.position.every(Number.isFinite));
    assert(r.triggerCondition && typeof r.triggerCondition.description === 'string' && r.triggerCondition.description.length >= 4);
    assert(typeof r.triggerCondition.triggerType === 'string' && Array.isArray(r.triggerCondition.sourceIds));
    assert('ruleId' in r.triggerCondition && typeof r.triggerCondition.actionType === 'string');
    assert(r.durationSec && Number.isFinite(r.durationSec.value) && typeof r.durationSec.estimated === 'boolean' && typeof r.durationSec.note === 'string');
    assert(typeof r.visualIntent === 'string' && r.visualIntent.length > 4);
    assert(r.placeholder && typeof r.placeholder.present === 'boolean');
    for (const k of ['kindLabels', 'artIds', 'vfxIds', 'cutsceneIds']) assert(Array.isArray(r.placeholder[k]), `placeholder.${k}`);
    assert(typeof r.boundByEvent === 'boolean');
    assert(r.formalAssetNeed && typeof r.formalAssetNeed.needed === 'boolean' && typeof r.formalAssetNeed.assetType === 'string');
    assert(['high', 'medium', 'low'].includes(r.formalAssetNeed.priority));
    assert(allowedStatus.has(r.status) && typeof r.reason === 'string');
    assert(r.locateId, 'locateId present');
    assert(!findForbiddenKey(r), 'no forbidden keys in requirement rows');
  }
  // Fixed vs estimated duration semantics: dynamic loop rows without cutscene/damage_area must be estimated=true.
  const dynamicOnlyMap = JSON.parse(JSON.stringify(base));
  const firstObj = (dynamicOnlyMap.objects || [])[0];
  dynamicOnlyMap.vfx.push({ id: 'vfx_manual_loop', name: '纯事件循环法阵', kind: 'magic_circle', position: [firstObj ? firstObj.points[0][0] : 10, firstObj ? firstObj.points[0][1] : 10, 0.05], radius: 2.5, count: 20, loop: true, active: false });
  dynamicOnlyMap.storyNodes[0].onEnterActions = [{ type: 'set_vfx', targetId: 'vfx_manual_loop', active: true }];
  const dynRow = AV.analyzeArtVfxCompleteness(dynamicOnlyMap).requirementTable.find(r => r.storyNodeId === dynamicOnlyMap.storyNodes[0].id);
  if (dynRow && dynRow.boundByEvent && dynRow.placeholder.cutsceneIds.length === 0) {
    assert.strictEqual(dynRow.durationSec.estimated, true, 'dynamic event-driven loop marks durationSec.estimated=true');
  }

  // Custom metadata contract + no forbidden executable keys in generated collections.
  for (const v of composed.vfx.filter(v => v.id.startsWith('avd_'))) {
    assert.strictEqual(typeof v.intentCategory, 'string');
    assert.strictEqual(typeof v.purpose, 'string');
    assert(v.assetHint && v.assetHint.assetType && v.assetHint.description);
  }
  for (const a of composed.art.filter(a => a.id.startsWith('avd_'))) {
    assert.strictEqual(typeof a.intentCategory, 'string');
    assert.strictEqual(typeof a.visualIntent, 'string');
    assert(a.assetHint && a.assetHint.assetType);
  }
  assert(!findForbiddenKey({ art: composed.art, vfx: composed.vfx, cutscenes: composed.cutscenes, events: composed.events }));

  // 5) Idempotency (deep JSON and deepStrictEqual ignoring non-enumerable report).
  const twice = AV.composeArtVfxForMap(composed, brief);
  assert.strictEqual(JSON.stringify(twice), JSON.stringify(composed), 'compose idempotent on JSON serialization');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(twice)), JSON.parse(JSON.stringify(composed)));

  // 6) Stripped standalone-HTML runtime parity (no WorkbenchValidate -> falls back to WorkbenchNextGen.validateNextGen).
  const standaloneCtx = makeVmContext();
  const sliceStart = CORE_SRC.indexOf('/* === map-validate.js === */');
  const sliceEnd = CORE_SRC.indexOf('/* === terrain-engine.js === */');
  assert(sliceStart > 0 && sliceEnd > sliceStart);
  const strippedCore = CORE_SRC.slice(0, sliceStart) + CORE_SRC.slice(sliceEnd);
  vm.runInNewContext(strippedCore + '\n' + DIRECTOR_SRC, standaloneCtx, { filename: 'stripped-core+director.js' });
  vm.runInNewContext(AVFX_SRC, standaloneCtx, { filename: 'procedural-art-vfx.js' });
  assert.strictEqual(standaloneCtx.WorkbenchValidate, undefined, 'map-validate stripped as in html-exporter');
  assert(standaloneCtx.WorkbenchArtVfxDirector && standaloneCtx.WorkbenchNextGen);
  const sComposed = standaloneCtx.WorkbenchArtVfxDirector.composeArtVfxForMap(JSON.parse(JSON.stringify(base)), brief);
  const nv = standaloneCtx.WorkbenchNextGen.validateNextGen(sComposed);
  assert.strictEqual(nv.errors.length, 0, 'standalone runtime composer output passes validateNextGen: ' + JSON.stringify(nv.errors.slice(0, 3)));
  assert(standaloneCtx.WorkbenchArtVfxDirector.analyzeArtVfxCompleteness(sComposed).missingItems.length === 0);

  const md = AV.formatRequirementTableMarkdown(post.requirementTable.slice(0, 5));
  assert(md.includes('剧情节点') && md.includes('触发条件') && md.split('\n').length >= 5);
  console.log('PASS all Node tests:', {
    addedVfx: composed.artVfxReport.addedVfx,
    addedArt: composed.artVfxReport.addedArt,
    addedCutscenes: composed.artVfxReport.addedCutscenes,
    preMissing: pre.missingItems.length,
    postScore: post.completenessScore,
    budgetParticles: post.budget.totalParticlesEstimate,
  });

  return { composed, brief };
}

function startStaticServer(composed, brief) {
  const standaloneMap = JSON.parse(JSON.stringify(composed));
  const exporterSrc = fs.readFileSync(path.join(LIB, 'html-exporter.js'), 'utf8');
  const ctx = loadRuntime();
  vm.runInNewContext(exporterSrc, ctx, { filename: 'html-exporter.js' });
  const readLib = f => fs.readFileSync(path.join(LIB, f), 'utf8');
  const standaloneHtml = ctx.WorkbenchHtmlExporter.buildStandaloneHtml({
    mapData: standaloneMap,
    threeJs: readLib('../vendor/three.min.js'),
    coreJs: CORE_SRC + '\n' + DIRECTOR_SRC,
    artVfxJs: AVFX_SRC,
    view3dJs: readLib('workbench-3d.js'),
  });

  const mime = {
    '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
    '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
    '.woff': 'font/woff', '.woff2': 'font/woff2',
  };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const pathname = decodeURIComponent(url.pathname);
    if (pathname === '/__avd_standalone_test.html') {
      res.writeHead(200, { 'content-type': mime['.html'] });
      res.end(standaloneHtml);
      return;
    }
    if (pathname === '/lib/core.js') {
      // Simulates appending art-vfx-orchestration.js to lib/core.js without touching core.js on disk.
      res.writeHead(200, { 'content-type': mime['.js'] });
      res.end(CORE_SRC + '\n' + DIRECTOR_SRC);
      return;
    }
    const safePath = path.resolve(PLUGIN, '.' + pathname);
    if (safePath.startsWith(PLUGIN + path.sep) && fs.existsSync(safePath) && fs.statSync(safePath).isFile()) {
      res.writeHead(200, { 'content-type': mime[path.extname(safePath)] || 'application/octet-stream' });
      fs.createReadStream(safePath).pipe(res);
      return;
    }
    // Mock Cindy host endpoints (/app-context, /kv, /wake, ...).
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(pathname === '/app-context'
      ? { ok: true, context: { uiLocale: 'zh-CN' } }
      : (pathname === '/kv' ? {} : { ok: true, result: { ok: true } })));
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port, standaloneMap })));
}

async function runBrowserTests(composed, brief) {
  console.log('--- [2] Browser CDP editor panel & standalone parity tests ---');
  const { server, port, standaloneMap } = await startStaticServer(composed, brief);
  const chrome = await launchChrome();
  const errors = [];
  const logErrors = [];
  let page, standalonePage;
  try {
    const ws = await chrome.newPage();
    page = ws;
    ws.listeners.add(msg => {
      if (msg.method === 'Runtime.exceptionThrown') {
        errors.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || 'exception');
      }
    });
    await ws.send('Runtime.enable');
    await ws.send('Log.enable');
    ws.listeners.add(msg => {
      if (msg.method === 'Log.entryAdded' && msg.params.entry?.level === 'error') {
        const text = msg.params.entry.text || '';
        // Ignore benign favicon fetch noise (server already returns 200 JSON for everything).
        if (!/favicon/i.test(text)) logErrors.push(text);
      }
    });
    await ws.send('Page.enable');
    await ws.send('Page.navigate', { url: `http://127.0.0.1:${port}/main-view.html` });

    // Poll until workbench + director + NextGen UI panel mount.
    let ready = false;
    for (let i = 0; i < 80; i++) {
      try {
        ready = await ws.eval(`Boolean(window.__workbench && window.WorkbenchArtVfxDirector && document.getElementById('avdRoot'))`);
        if (ready) break;
      } catch (_) {}
      await new Promise(r => setTimeout(r, 250));
    }
    assert(ready, 'main-view.html loads with __workbench, WorkbenchArtVfxDirector and #avdRoot panel initialized; page errors=' + JSON.stringify(errors));

    const mountInfo = await ws.eval(`(async () => {
      const wb = window.__workbench;
      const map = ${JSON.stringify(composed)};
      wb.loadMap('avd_acceptance_map', map);
      const panel = document.getElementById('ngPlannerPanel');
      if (panel) panel.open = true;
      window.dispatchEvent(new CustomEvent('workbench:map-mutated'));
      await new Promise(r => setTimeout(r, 450));
      const cards = [...document.querySelectorAll('#avdReqList .avd-card')];
      const wbObj = wb;
      window.__locateSpyCalls = [];
      const origSelect = wbObj.select;
      wbObj.select = function(id) { window.__locateSpyCalls.push(id); return origSelect.call(this, id); };
      return {
        cardCount: cards.length,
        totalRows: Number(document.getElementById('avdReqList').dataset.avdTotalRows || 0),
        summaryText: document.getElementById('avdSummary').textContent,
        hasBoundTag: cards.some(c => c.textContent.includes('已绑定事件/世界状态')),
        hasAssetText: cards.some(c => c.textContent.includes('正式资产替换')),
        hasLocBtn: cards.some(c => c.querySelector('[data-avd-act="locate"]')),
        hasCsBtn: cards.some(c => c.querySelector('[data-avd-act="play-cutscene"]')),
        hasVfxBtn: cards.some(c => c.querySelector('[data-avd-act="preview-vfx"]')),
      };
    })()`);
    console.log('editor panel mount:', mountInfo);
    assert(mountInfo.cardCount > 0 && mountInfo.totalRows > 0, 'requirement cards rendered in DOM');
    assert(mountInfo.hasBoundTag && mountInfo.hasAssetText && mountInfo.hasLocBtn && mountInfo.hasCsBtn, 'cards show binding label, asset requirement and action buttons');

    // Click a Locate button -> triggers real select on locateId (and/or wb.locate when patched).
    const locateResult = await ws.eval(`(() => {
      const first = document.querySelector('#avdReqList .avd-btn-locate');
      first.click();
      const rows = window.__workbench.state.data ? null : null;
      return { spyCount: window.__locateSpyCalls.length, selected: window.__workbench.state.selected };
    })()`);
    assert(locateResult.spyCount >= 1 && locateResult.selected, 'locate button invokes real workbench select: ' + JSON.stringify(locateResult));

    // Enter 3D and click "▶ 预览演出" -> playCutscene(cutsceneId, { previewOnly:true, force:true }).
    const csResult = await ws.eval(`(async () => {
      const wb = window.__workbench;
      if (wb.state.mode !== '3d') await wb.setMode('3d');
      await new Promise(r => setTimeout(r, 700));
      window.__csSpyCalls = [];
      const origPlay = wb.view3d.playCutscene;
      wb.view3d.playCutscene = function(id, opts) { window.__csSpyCalls.push({ id, opts }); return origPlay.call(this, id, opts); };
      const btn = document.querySelector('#avdReqList .avd-btn-cs');
      const expectedId = btn && btn.dataset.csId;
      btn && btn.click();
      await new Promise(r => setTimeout(r, 350));
      const st = wb.view3d.getCutsceneState();
      return { expectedId, spy: window.__csSpyCalls, stateId: st.id, active: st.active, previewOnly: st.previewOnly };
    })()`);
    console.log('cutscene preview click:', csResult);
    assert(csResult.expectedId && csResult.spy.some(c => c.id === csResult.expectedId && c.opts && c.opts.previewOnly === true && c.opts.force === true),
      'preview cutscene button calls view3d.playCutscene with previewOnly+force');
    assert(csResult.stateId === csResult.expectedId && csResult.previewOnly === true, 'cutscene actually active in previewOnly mode');

    // Click "✨ 预览特效" -> preview runs and restores cleanly without mutating map JSON/undo state.
    const vfxBeforeUndo = await ws.eval('window.__workbench.state.undoStack.length');
    const vfxClick = await ws.eval(`(() => {
      const btn = document.querySelector('#avdReqList .avd-btn-vfx');
      if (!btn) return { clicked: false };
      btn.click();
      return { clicked: true };
    })()`);
    assert(vfxClick.clicked, 'VFX preview button exists for generated VFX rows');
    await new Promise(r => setTimeout(r, 3800));
    const afterVfx = await ws.eval(`(() => {
      const wb = window.__workbench;
      const data = wb.state.data;
      const tmpLeft = (data.cutscenes || []).filter(c => String(c.id).startsWith('avd_tmp_preview'));
      if (wb.view3d.getCutsceneState()?.active) wb.view3d.stopCutscene();
      return { tmpLeft: tmpLeft.length, undoSame: wb.state.undoStack.length === ${vfxBeforeUndo}, vfxCount: data.vfx.length };
    })()`);
    console.log('vfx preview non-pollution check:', afterVfx);
    assert.strictEqual(afterVfx.tmpLeft, 0, 'temporary preview cutscenes removed from data.cutscenes');
    assert(afterVfx.undoSame, 'VFX preview never pushes undo snapshots');

    // Verify non-rebuild on repeated story-update when map revision unchanged.
    const stability = await ws.eval(`(() => {
      window.dispatchEvent(new CustomEvent('workbench:map-mutated'));
      const card = document.querySelector('#avdReqList .avd-card');
      const sigBefore = document.getElementById('avdReqList').dataset.avdRenderSig;
      window.dispatchEvent(new CustomEvent('workbench:story-update', { detail: {} }));
      const after = document.querySelector('#avdReqList .avd-card');
      const sigAfter = document.getElementById('avdReqList').dataset.avdRenderSig;
      return { same: card === after, sigBefore, sigAfter, rev: window.__workbench.state.revision };
    })()`);
    assert(stability.same, 'story-update does not unnecessarily rebuild unchanged requirement list DOM: ' + JSON.stringify(stability));

    // Standalone HTML offline playtest consistency: same composed map exported & served, director present, runtime starts cleanly.
    standalonePage = await chrome.newPage();
    standalonePage.listeners.add(msg => {
      if (msg.method === 'Runtime.exceptionThrown') {
        logErrors.push('standalone exception: ' + (msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text));
      }
    });
    await standalonePage.send('Runtime.enable');
    await standalonePage.send('Page.enable');
    await standalonePage.send('Page.navigate', { url: `http://127.0.0.1:${port}/__avd_standalone_test.html` });
    let stReady = false;
    for (let i = 0; i < 60; i++) {
      try {
        stReady = await standalonePage.eval(`Boolean(window.__standalonePlaytest && window.WorkbenchArtVfxDirector && window.__standalonePlaytest.view3d?.ready)`);
        if (stReady) break;
      } catch (_) {}
      await new Promise(r => setTimeout(r, 300));
    }
    assert(stReady, 'standalone HTML boots WebGL playtest with appended director in core.js');
    const stCheck = await standalonePage.eval(`(() => {
      const sp = window.__standalonePlaytest;
      const analysis = window.WorkbenchArtVfxDirector.analyzeArtVfxCompleteness(sp.state.data);
      sp.view3d.resetPlaytest(true);
      return { nodes: sp.MAP_DATA.storyNodes.length, artVfxCount: (sp.state.data.vfx || []).length, score: analysis.completenessScore, missing: analysis.missingItems.length, ready: sp.view3d.ready };
    })()`);
    console.log('standalone parity check:', stCheck);
    assert.strictEqual(stCheck.missing, 0, 'standalone exported map also has complete visual bindings');
    assert(stCheck.artVfxCount > 0 && stCheck.ready, 'standalone has VFX and 3D runtime ready');

    assert.strictEqual(errors.length, 0, 'editor page fatal JS exceptions: ' + JSON.stringify(errors.slice(0, 5)));
    assert.strictEqual(logErrors.length, 0, 'browser/standalone runtime error log entries: ' + JSON.stringify(logErrors.slice(0, 5)));
    console.log('PASS all browser CDP tests (editor panel, locate, cutscene preview, VFX non-polluting preview, offline standalone parity).');
  } finally {
    try { page?.close?.(); } catch (_) {}
    try { standalonePage?.close?.(); } catch (_) {}
    await chrome.close();
    await new Promise(r => server.close(r));
  }
}

(async () => {
  const { composed, brief } = runNodeTests();
  await runBrowserTests(composed, brief);
  console.log('ALL ART/VFX ORCHESTRATION ACCEPTANCE TESTS PASSED');
})().catch(err => {
  console.error('ART/VFX ORCHESTRATION TEST FAILED:', err && err.stack || err);
  process.exit(1);
});
