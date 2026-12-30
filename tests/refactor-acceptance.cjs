'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const PLUGIN = path.join(ROOT, 'plugin');
const EXPORTS = path.join(ROOT, 'exports');
fs.mkdirSync(EXPORTS, { recursive: true });

function loadRuntime() {
  const ctx = {
    console, Math, JSON, Date, Number, Array, Object, Set, Map, WeakMap,
    Float64Array, Int32Array, Uint8Array, Float32Array, Uint16Array, Uint32Array,
    RegExp, Error, TypeError, RangeError, String, Boolean, isNaN, isFinite, parseFloat, parseInt,
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.runInNewContext(fs.readFileSync(path.join(PLUGIN, 'lib', 'core.js'), 'utf8'), ctx);
  vm.runInNewContext(fs.readFileSync(path.join(PLUGIN, 'lib', 'html-exporter.js'), 'utf8'), ctx);
  return ctx;
}

const ctx = loadRuntime();
const G = ctx.WorkbenchGeometry;
const T = ctx.WorkbenchTerrain;
const S = ctx.WorkbenchSpatial;
const V = ctx.WorkbenchValidate;
const N = ctx.WorkbenchNextGen;
const L = ctx.LevelPipeline;
const E = ctx.WorkbenchHtmlExporter;

// =========================================================================
// 1. P0 Physics, Ground & Navigation Independent Repros
// =========================================================================
{
  // Repro 1: Flat walkable borderStyle='open' terrain with void outside MUST generate void-edge blockers!
  const flatOpen = {
    floors: [{ id: '1F', elevation: 0, height: 3.2 }],
    rooms: [],
    terrain: {
      surfaces: [{ id: 'ts_flat', kind: 'ground', walkable: true, borderStyle: 'open', elevation: 0, points: [[0, 0], [10, 0], [10, 10], [0, 10]] }],
    },
  };
  const c1 = T.buildTerrainColliders(flatOpen, 0);
  assert(c1.length >= 4, `Repro 1 failed: expected >= 4 void boundary colliders on open terrain, got ${c1.length}`);
  assert.strictEqual(G.findNavPath(flatOpen, { x: 5, z: 5, y: 0 }, { x: 15, z: 5, y: 0 }), null, 'Cannot path into void outside open terrain');

  // Repro 2: Adjacent equal-height terrains with explicit wall on shared edge MUST keep wall and block nav!
  const adjWall = {
    floors: [{ id: '1F', elevation: 0, height: 3.2 }],
    rooms: [],
    terrain: {
      surfaces: [
        { id: 'ts_a', kind: 'ground', walkable: true, borderStyle: 'wall', elevation: 0, points: [[0, 0], [10, 0], [10, 10], [0, 10]] },
        { id: 'ts_b', kind: 'ground', walkable: true, borderStyle: 'open', elevation: 0, points: [[10, 0], [20, 0], [20, 10], [10, 10]] },
      ],
    },
  };
  const c2 = T.buildTerrainColliders(adjWall, 0);
  assert(c2.some(([a, b]) => Math.abs(a[0] - 10) < 0.1 && Math.abs(b[0] - 10) < 0.1), 'Repro 2 failed: explicit shared wall was erased');
  assert.strictEqual(G.findNavPath(adjWall, { x: 5, z: 5, y: 0 }, { x: 15, z: 5, y: 0 }), null, 'Repro 2 failed: nav walked through explicit wall');

  // Explicit drop edge: allows stepping down ONLY when lower landing exists, blocks over pure void
  const dropTest = {
    floors: [{ id: '1F', elevation: 0, height: 3.2 }],
    rooms: [],
    terrain: {
      surfaces: [
        { id: 'ts_high', kind: 'platform', walkable: true, borderStyle: 'cliff', edgeOverrides: { '1': { kind: 'drop' }, '3': { kind: 'drop' } }, elevation: 2.0, points: [[0, 0], [10, 0], [10, 10], [0, 10]] },
        { id: 'ts_low', kind: 'ground', walkable: true, borderStyle: 'open', elevation: 0, points: [[10, 0], [20, 0], [20, 10], [10, 10]] },
      ],
    },
  };
  const cDrop = T.buildTerrainColliders(dropTest, 2.0);
  const blocksEastDrop = cDrop.some(([a, b]) => Math.abs(a[0] - 10) < 0.1 && Math.abs(b[0] - 10) < 0.1);
  const blocksWestVoid = cDrop.some(([a, b]) => Math.abs(a[0] - 0) < 0.1 && Math.abs(b[0] - 0) < 0.1);
  assert(!blocksEastDrop, 'Explicit drop edge toward lower landing should allow drop');
  assert(blocksWestVoid, 'Explicit drop edge over pure void must still block');

  // Repro 3: Terrain-only findNavPath & analyzeDynamicReachability (statesExplored >= 1!)
  for (const [arch, seed] of [['forest_valley', 101], ['winding_cave', 202], ['narrative_courtyard', 303]]) {
    const d = L.buildNaturalTerrainArchetype(arch, arch, { seed }).data;
    const dr = G.analyzeDynamicReachability(d);
    assert(dr.statesExplored >= 1, `${arch}: expected statesExplored >= 1, got ${dr.statesExplored}`);
    assert.strictEqual(dr.levelClearability.status, 'confirmed_clearable', `${arch}: expected confirmed_clearable, got ${dr.levelClearability.status}`);
    assert.strictEqual(dr.levelClearability.fullGameplayVerified, false, `${arch}: navigation alone cannot verify gameplay`);
  }
  console.log('1. All 3 P0 physics/collider/nav/reachability repros & explicit drop/wall rules passed');
}

// =========================================================================
// 2. Hybrid Verification Map (Valley + Undulating Terrain + Bridge over Riverbed +
//    Narrow Cave + Explicit Walls/Door + Indoor Room + Cutscene Moving Player)
// =========================================================================
function buildHybridAcceptanceMap() {
  const valleyPoly = T.noisyPolygon([[-6, -12], [18, -11], [19, 13], [-5, 14]], { levels: 2, amplitude: 0.1, seed: 707 });
  const valleyOv = {};
  for (let i = 0; i < valleyPoly.length; i++) {
    const a = valleyPoly[i], b = valleyPoly[(i + 1) % valleyPoly.length];
    const mx = (a[0] + b[0]) * 0.5, mz = (a[1] + b[1]) * 0.5;
    if (mx >= 14 && mz >= -5 && mz <= 8) valleyOv[String(i)] = { kind: 'open' };
  }
  const cavePoly = [[27, -4], [46, -4], [46, 6], [27, 6]];
  const bridgeMesh = {
    vertices: [
      [16.5, 0.5, -1.6], [22.5, 1.35, -1.6], [28.5, 0.2, -1.6],
      [16.5, 0.5, 3.6], [22.5, 1.35, 3.6], [28.5, 0.2, 3.6],
    ],
    triangles: [[0, 1, 4], [0, 4, 3], [1, 2, 5], [1, 5, 4]],
  };
  const map = {
    schemaVersion: 1,
    meta: {
      title: '混合架构验收测试图 <img src=x onerror=window.__xss=1>',
      subtitle: '不规则山谷 + 跨河拱桥 + 狭窄洞窟 + 室内圣殿 + 显式墙门',
      units: 'm',
      bounds: { minX: -12, maxX: 68, minZ: -18, maxZ: 20 },
      provenance: { kind: 'design', label: 'Hybrid Acceptance Test', source: 'refactor-acceptance', generatedAt: '2026-12-30' },
      designIntent: { genre: 'isometric-arpg', secretInternalTag: 'INTERNAL_DESIGN_INTENT_ONLY' },
      designNotes: ['INTERNAL_DESIGN_NOTE_SHOULD_NOT_EXPORT'],
      player: { radius: 0.35, height: 1.8, walkSpeed: 4.8, sprintSpeed: 7.0, rollDistance: 3.4, rollDuration: 0.28, interactionRange: 2.5 },
      camera: { defaultPlayMode: 'isometric_arpg', isometric: { pitchDeg: 52, yawDeg: 42, distance: 18, projection: 'perspective', fov: 38, followSmooth: 9, roofCutaway: true } },
      combat: { enabled: true, playerMaxHp: 120, attackDamage: 40, attackRange: 3.2, attackArcDeg: 120, attackCooldown: 0.35, dodgeDistance: 3.4, dodgeDuration: 0.26, dodgeCooldown: 0.8 },
    },
    reviewNotes: [{ id: 'rn_secret', status: 'open', text: 'INTERNAL_REVIEW_NOTE_SHOULD_NOT_EXPORT', at: [5, 2] }],
    floors: [{ id: '1F', name: '1F 混合主层', elevation: 0, height: 4.0 }],
    rooms: [
      {
        id: 'r_sanctuary', name: '室内石殿', floorId: '1F', status: 'planned', spaceType: 'indoor', roofCoverage: 'covered',
        wallHeight: 4.0, ceilingHeight: 3.8, color: '#ddd4c0',
        points: [[45, -6], [62, -6], [62, 8], [45, 8]],
      },
    ],
    terrain: {
      surfaces: [
        {
          id: 'ts_valley', name: '不规则起伏山谷', kind: 'ground', walkable: true, solid: true, layer: 0, borderStyle: 'cliff',
          edgeOverrides: valleyOv, maxSlopeDeg: 40, gridStep: 2.2,
          points: valleyPoly,
          elevationProfile: { baseY: 0.2, slopeX: 0.025, slopeZ: 0.01, originX: 0, originZ: 0, noiseAmp: 0.55, noiseFreq: 0.07, octaves: 3, seed: 707, flatZones: [{ at: [2, 1], radius: 4, blendRadius: 8, y: 0.2 }, { at: [16, 1], radius: 4.5, blendRadius: 8, y: 0.5 }] },
          material: { color: '#758f5f' },
        },
        {
          id: 'ts_riverbed', name: '桥下河床层', kind: 'riverbed', walkable: true, solid: true, layer: -1, borderStyle: 'cliff',
          elevation: -1.6, points: [[18, -10], [27, -10], [27, 12], [18, 12]],
          material: { color: '#4c696d' },
        },
        {
          id: 'ts_bridge', name: '跨河木拱桥', kind: 'bridge', walkable: true, solid: true, layer: 1, borderStyle: 'railing',
          mesh: bridgeMesh, points: [[16.5, -1.6, 0.5], [28.5, -1.6, 0.2], [28.5, 3.6, 0.2], [16.5, 3.6, 0.5]],
          material: { color: '#946e48' },
        },
        {
          id: 'ts_cave', name: '狭窄岩洞通道', kind: 'cave_floor', walkable: true, solid: true, layer: 0, borderStyle: 'cave_wall',
          edgeOverrides: { '1': { kind: 'open' }, '3': { kind: 'open' } }, elevation: 0.1,
          points: cavePoly,
          material: { color: '#5d5956' },
        },
      ],
      splines: [
        { id: 'sp_hybrid_road', name: '混合主路', kind: 'road', width: 3.2, points: [[2, 1, 0.2], [12, 1, 0.45], [22.5, 1, 1.35], [36, 1, 0.1], [54, 1, 0]] },
      ],
    },
    doors: [
      { id: 'd_sanctuary', name: '石殿铁门', floorId: '1F', width: 2.6, height: 3.0, initial: 'closed', points: [[45, -0.3], [45, 2.3]] },
    ],
    windows: [],
    objects: [
      // Identical freestanding walls placed on terrain AND inside indoor room!
      { id: 'o_wall_terrain', name: '地形独立石墙', kind: 'wall', floorId: '1F', surfaceId: 'ts_valley', solid: true, height: 2.8, baseHeight: 0, wallType: 'wall', color: '#8a8275', points: [[8, -2.5], [8.7, -2.5], [8.7, 1.2], [8, 1.2]] },
      { id: 'o_wall_room', name: '室内独立隔墙', kind: 'wall', floorId: '1F', solid: true, height: 2.8, baseHeight: 0, wallType: 'wall', color: '#8a8275', points: [[52, -3.5], [52.7, -3.5], [52.7, 0.5], [52, 0.5]] },
      // Switch on terrain unlocking indoor sanctuary door
      { id: 'o_cave_switch', name: '洞口封印开关', kind: 'interaction', floorId: '1F', surfaceId: 'ts_cave', solid: true, height: 1.3, baseHeight: 0, color: '#39b8a8', points: [[39, 3.3], [40.4, 3.3], [40.4, 4.7], [39, 4.7]] },
      // Roof over indoor room
      { id: 'o_sanctuary_roof', name: '石殿屋顶', kind: 'roof', floorId: '1F', solid: false, walkable: false, baseHeight: 3.8, height: 0.4, color: '#6b655c', points: [[45, -6], [62, -6], [62, 8], [45, 8]] },
    ],
    enemies: [
      { id: 'e_valley_guard', name: '山谷守卫', surfaceId: 'ts_valley', floorId: '1F', tier: 'normal', branch: 'main', enemyType: 'melee', archetype: 'melee', hp: 70, speed: 3.4, attackDamage: 10, attackRange: 2.0, center: [12, 3.5] },
      { id: 'e_room_guard', name: '圣殿卫兵', roomId: 'r_sanctuary', floorId: '1F', tier: 'normal', branch: 'main', enemyType: 'melee', archetype: 'melee', hp: 75, speed: 3.2, attackDamage: 12, attackRange: 2.0, center: [56, 2.0] },
    ],
    routes: [
      { id: 'rt_main', name: '混合验收主线', kind: 'main', floorId: '1F', points: [[2, 1, 0.2], [12, 3, 0.45], [22.5, 1, 1.35], [36, 1, 0.1], [56, 1, 0]] },
    ],
    stairs: [],
    water: [],
    links: [
      { id: 'lk_open_sanctuary', name: '开启石殿铁门', from: ['o_cave_switch'], to: [{ id: 'd_sanctuary', state: 'open' }], triggerType: 'interact', actions: [{ type: 'show_message', text: '洞口开关触发，室内石殿铁门已开启！' }] },
    ],
    events: [],
    art: [
      { id: 'art_valley_crystal', name: '山谷晶柱', kind: 'crystal', position: [14, -4, 0.4], groundSnap: true, collision: { solid: true, radius: 1.0, height: 2.6 }, material: { color: '#4fe8d8', emissive: '#35d9c6', emissiveIntensity: 0.7 }, light: { type: 'point', color: '#4fe8d8', intensity: 1.4, distance: 10 } },
    ],
    vfx: [
      { id: 'vfx_hybrid_circle', name: '圣殿符阵', kind: 'magic_circle', position: [56, 1, 0.08], radius: 3.5, count: 40, color: '#ffd166', speed: 1.1, opacity: 0.85, loop: true, active: false },
    ],
    storyNodes: [
      { id: 'sn_h1', step: 1, title: '山谷起行 <b>safe</b>', kind: 'intro', branch: 'main', description: '穿过山谷独立墙绕行至拱桥 <script>window.__xss=2</script>', position: [2, 1, 0.2], surfaceId: 'ts_valley', triggerRadius: 4.0, prereqs: [], review: { status: 'approved', memo: 'INTERNAL_SECRET_MEMO_DO_NOT_EXPORT' } },
      { id: 'sn_h2', step: 2, title: '跨桥入洞并开门', kind: 'interact', branch: 'main', description: '经跨河拱桥入洞窟开启石殿大门。', position: [36, 1, 0.1], surfaceId: 'ts_cave', triggerRadius: 4.5, prereqs: ['sn_h1'], review: { status: 'approved', memo: 'INTERNAL_MEMO_2' } },
      { id: 'sn_h3', step: 3, title: '步入石殿触发演出', kind: 'finale', branch: 'main', description: '进入石殿触发多轨过场演出。', position: [56, 1, 0], roomId: 'r_sanctuary', triggerRadius: 5.0, prereqs: ['sn_h2'], cutsceneId: 'cs_hybrid_test', review: { status: 'approved', memo: 'INTERNAL_MEMO_3' } },
    ],
    cutscenes: [
      {
        id: 'cs_hybrid_test', name: '圣殿苏醒演出', duration: 3.0, skippable: true, once: true, returnControl: true,
        tracks: [
          { type: 'camera', keyframes: [{ t: 0, pos: [47, 1, 4.0], lookAt: [56, 1, 1.5], fov: 44 }, { t: 3.0, pos: [50, 6, 5.0], lookAt: [56, 1, 1.5], fov: 38 }] },
          { type: 'entity_transform', targetId: 'player', keyframes: [{ t: 0, pos: [48, 1, 0], rotY: 0 }, { t: 3.0, pos: [50.5, 2.5, 0], rotY: 1.2 }] },
          { type: 'entity_transform', targetId: 'e_room_guard', keyframes: [{ t: 0, pos: [56, 2.0, 0] }, { t: 3.0, pos: [58, 3.0, 0] }] },
          { type: 'vfx', targetId: 'vfx_hybrid_circle', t: 0.5, endT: 3.0, action: 'start' },
          { type: 'subtitle', t: 0.2, endT: 2.8, speaker: '石殿守护者', text: '欢迎来到混合架构验收殿堂。' },
          { type: 'signal', t: 2.5, onceOnSkip: true, actions: [{ type: 'set_vfx', targetId: 'vfx_hybrid_circle', active: true }] },
        ],
      },
    ],
  };
  T.regroundEntitiesOnTerrain(map);
  G.ensureBoundsCover(map);
  return map;
}

{
  const peaceful = L.buildOfflineDraftFromBrief('Forest valley, winding river, no combat', { seed: 101 });
  assert.equal(peaceful.data.enemies.length, 0);
  assert.equal(peaceful.eventErrors.length, 0);
  assert.equal(peaceful.validation.errors.length, 0);
  const ramp = { points: [[0,0],[10,0],[10,8],[0,8]], elevationProfile: { baseY: 1, slopeX: .2, flatZones: [{ at:[5,4], radius:1, blendRadius:3, y:2 }] } };
  T.transformSurface(ramp,{dx:2, dz:1, dy:3, rotateDeg:90});
  assert.equal(T.evalElevationProfile(7,5,ramp.elevationProfile),5);
  assert.equal(T.evalElevationProfile(7,9,ramp.elevationProfile),5.8);
  const hybrid = buildHybridAcceptanceMap();
  const limited = G.analyzeDynamicReachability(hybrid, { maxStates: 1 });
  assert(limited.budgetExceeded && limited.levelClearability.status === 'manual_verification_required');
  const meshMap = JSON.parse(JSON.stringify(hybrid));
  const bridge = meshMap.terrain.surfaces.find(s=>s.id==='ts_bridge');
  const original = T.compileTerrain(meshMap);
  bridge.mesh.vertices[0][1] += 0.1;
  assert.notEqual(original,T.compileTerrain(meshMap));
  T.applyTerrainEdit(meshMap, {type:'set_edge_override',id:bridge.id,edgeIndex:2,override:{kind:'wall'}});
  assert.equal(T.compileTerrain(meshMap).surfaces.find(s=>s.id===bridge.id).boundaryEdges[2].style,'wall');
  const val = V.validate(hybrid);
  assert.strictEqual(val.errors.length, 0, `Hybrid map validation failed: ${JSON.stringify(val.errors)}`);
  assert.strictEqual(G.validateTriggerRules(hybrid).length, 0, 'Hybrid trigger rules must be valid');

  // Verify multi-layer bridge (layer 1) vs riverbed (layer -1) separation
  const layers = S.sampleAllWalkableLayersAt(hybrid, 22.5, 1.0);
  assert(layers.length >= 2, `Expected >=2 overlapping layers at bridge (riverbed + bridge), got ${layers.length}`);
  assert(layers[layers.length - 1].y - layers[0].y > 2.5, 'Bridge layer must sit >2.5m above riverbed');

  // Verify identical wall objects work identically on terrain and in room
  const rtTerrWall = G.resolveRuntimeObject(hybrid, hybrid.objects.find(o => o.id === 'o_wall_terrain'));
  const rtRoomWall = G.resolveRuntimeObject(hybrid, hybrid.objects.find(o => o.id === 'o_wall_room'));
  assert(rtTerrWall.solid && rtRoomWall.solid, 'Both terrain wall and room wall must be solid');
  assert(Math.abs(rtTerrWall.height - rtRoomWall.height) < 1e-4, 'Wall heights must match identically');
  assert(rtTerrWall.baseY > 0.2, `Terrain wall must ground onto hill surface (got baseY=${rtTerrWall.baseY})`);

  // Verify unified reachability solves multi-state hybrid map (state 1: valley->bridge->cave->switch -> state 2: opens door -> indoor room!)
  const drOpen = G.analyzeDynamicReachability(hybrid);
  assert(drOpen.statesExplored >= 2, `Expected >=2 states explored on hybrid map, got ${drOpen.statesExplored}`);
  assert.strictEqual(drOpen.levelClearability.status, 'confirmed_clearable', `Hybrid map should be confirmed_clearable, got ${drOpen.levelClearability.status}`);

  // Verify terrain edit -> re-pathfinding -> blocking mandatory cave passage is detected by BOTH findNavPath & analyzeDynamicReachability!
  const openPath = G.findNavPath(hybrid, { x: 2, z: 1, y: 0.2 }, { x: 56, z: 1, y: 0 }, { overrides: { d_sanctuary: 'open' } });
  assert(openPath?.length >= 2, 'Open passage must work before sealing');
  const hybridBlocked = JSON.parse(JSON.stringify(hybrid));
  // Seal the cave east exit by overriding edge 1 back to cave_wall
  T.applyTerrainEdit(hybridBlocked, { type: 'set_edge_override', id: 'ts_cave', edgeIndex: 1, override: { kind: 'cave_wall' } });
  const navAfterBlock = G.findNavPath(hybridBlocked, { x: 2, z: 1, y: 0.2 }, { x: 56, z: 1, y: 0 }, { overrides: { d_sanctuary: 'open' } });
  assert.strictEqual(navAfterBlock, null, 'Sealing cave exit with cave_wall MUST block findNavPath');
  const drBlocked = G.analyzeDynamicReachability(hybridBlocked);
  assert.strictEqual(drBlocked.levelClearability.status, 'unclearable', 'Sealing mandatory passage MUST report unclearable');
  assert.strictEqual(drBlocked.levelClearability.fullGameplayVerified, false);

  // Verify terrain shape editing APIs (vertex move, insert, delete, brush add/erase, rotate) + auto-reground
  const hybridEdit = JSON.parse(JSON.stringify(hybrid));
  const vBefore = hybridEdit.terrain.surfaces[0].points.length;
  T.applyTerrainEdit(hybridEdit, { type: 'insert_vertex', id: 'ts_valley', edgeIndex: 0, point: [4, -12] });
  assert.strictEqual(hybridEdit.terrain.surfaces[0].points.length, vBefore + 1, 'insert_vertex must add 1 vertex');
  T.applyTerrainEdit(hybridEdit, { type: 'delete_vertex', id: 'ts_valley', vertexIndex: 1 });
  assert.strictEqual(hybridEdit.terrain.surfaces[0].points.length, vBefore, 'delete_vertex must remove 1 vertex');
  T.applyTerrainEdit(hybridEdit, { type: 'brush_modify', id: 'ts_valley', at: [10, 13], radius: 3.5, mode: 'add' });
  assert(hybridEdit.terrain.surfaces[0].points.length >= 4, 'brush_modify must preserve valid polygon');
  T.applyTerrainEdit(hybridEdit, { type: 'transform_surface', id: 'ts_cave', dx: 1.0, dz: 0, rotateDeg: 0 });
  assert.strictEqual(hybridEdit.terrain.surfaces[3].points[0][0], 28, 'transform_surface dx must translate surface');

  // Save hybrid acceptance map JSON for real browser UI test!
  fs.writeFileSync(path.join(EXPORTS, 'hybrid-acceptance-map.json'), JSON.stringify(hybrid, null, 2), 'utf8');
  console.log('2. Hybrid map validation, multi-layer bridge/riverbed, unified wall parity, blocked-passage detection & terrain edit ops passed');

  // =========================================================================
  // 3. Compositional Generator Diversity & Honest Offline Limitations (P1)
  // =========================================================================
  const coastal = L.buildOfflineDraftFromBrief('海边悬崖斜俯视 ARPG 关卡，跨潮石桥与灯塔，含动态天气昼夜循环', { seed: 501 });
  const desert = L.buildOfflineDraftFromBrief('沙漠城市遗迹，绿洲迂回与砂岩密殿', { seed: 502 });
  const frozen = L.buildOfflineDraftFromBrief('冰封城堡，冰裂悬桥、外堡绞盘与高台王座厅', { seed: 503 });
  assert.strictEqual(coastal.archetype, 'composed:coastal_cliff:coastal_ridge_loop');
  assert.strictEqual(desert.archetype, 'composed:desert_ruins:radial_hub_ruins');
  assert.strictEqual(frozen.archetype, 'composed:frozen_castle:tiered_fortress');
  assert(coastal.offlineLimitations.length >= 1, 'Must honestly report dynamic weather/day-night cycle offline limitation');
  for (const [label, res] of [['coastal', coastal], ['desert', desert], ['frozen', frozen]]) {
    assert.strictEqual(res.validation.errors.length, 0, `${label} validation errors: ${JSON.stringify(res.validation.errors)}`);
    const dr = G.analyzeDynamicReachability(res.data);
    assert.strictEqual(dr.levelClearability.status, 'confirmed_clearable', `${label} must be confirmed_clearable`);
  }
  console.log('3. Compositional generator diversity (coastal/desert/frozen), honest limitations & reachability passed');

  // =========================================================================
  // 4. Whitelisted XSS-Safe Standalone Offline HTML Export (P1 + §12)
  // =========================================================================
  const threeJs = fs.readFileSync(path.join(PLUGIN, 'vendor', 'three.min.js'), 'utf8');
  const coreJs = fs.readFileSync(path.join(PLUGIN, 'lib', 'core.js'), 'utf8');
  const artVfxJs = fs.readFileSync(path.join(PLUGIN, 'lib', 'procedural-art-vfx.js'), 'utf8');
  const view3dJs = fs.readFileSync(path.join(PLUGIN, 'lib', 'workbench-3d.js'), 'utf8');

  const hybridHtml = E.buildStandaloneHtml({ mapData: hybrid, threeJs, coreJs, artVfxJs, view3dJs, includeDebugTools: false });
  assert(!hybridHtml.includes('function buildNaturalTerrainArchetype') && !hybridHtml.includes('__workbenchHost'));
  assert(!hybridHtml.includes('INTERNAL_DESIGN_INTENT_ONLY'), 'Exported HTML must strip meta.designIntent');
  assert(!hybridHtml.includes('INTERNAL_DESIGN_NOTE_SHOULD_NOT_EXPORT'), 'Exported HTML must strip meta.designNotes');
  assert(!hybridHtml.includes('INTERNAL_REVIEW_NOTE_SHOULD_NOT_EXPORT'), 'Exported HTML must strip reviewNotes');
  assert(!hybridHtml.includes('INTERNAL_SECRET_MEMO_DO_NOT_EXPORT'), 'Exported HTML must strip storyNodes[].review memos');
  assert(!hybridHtml.includes('<img src=x onerror='), 'Exported HTML must escape title against HTML injection');
  assert(hybridHtml.includes('BlockoutBench') && hybridHtml.includes('Three.js r128'), 'Exported HTML must preserve open-source licenses/attributions');
  assert(!/https?:\/\/[^\s"'<>]+\.(js|css|woff2?)/i.test(hybridHtml), 'Exported HTML must have zero external script/style/font URLs');

  fs.writeFileSync(path.join(EXPORTS, 'hybrid-acceptance-playable.html'), hybridHtml, 'utf8');
  fs.writeFileSync(path.join(EXPORTS, 'coastal-cliff-playable.html'), E.buildStandaloneHtml({ mapData: coastal.data, threeJs, coreJs, artVfxJs, view3dJs, includeDebugTools: false }), 'utf8');
  fs.writeFileSync(path.join(EXPORTS, 'desert-ruins-playable.html'), E.buildStandaloneHtml({ mapData: desert.data, threeJs, coreJs, artVfxJs, view3dJs, includeDebugTools: false }), 'utf8');
  fs.writeFileSync(path.join(EXPORTS, 'frozen-castle-playable.html'), E.buildStandaloneHtml({ mapData: frozen.data, threeJs, coreJs, artVfxJs, view3dJs, includeDebugTools: false }), 'utf8');
  console.log('4. Whitelisted XSS-safe standalone HTML export passed (hybrid + coastal + desert + frozen generated)');
}

console.log('ALL REFACTOR ACCEPTANCE NODE TESTS PASSED!');
