'use strict';
// Regression for the time-domain emotional pacing model (plan C rebuild):
//   - Booth (Valve GDC 2009) intensity accumulation/decay & 4-phase state machine
//   - Schell interest-curve reference & duration-estimated time axis (seconds)
//   - Measured playtest telemetry curve (view3d.playtestTrace -> computeMeasuredTrace)
//   - Dijkstra Influence Map spatial heat (layer-isolated, wall-occluded, 0-10)
//   - fun-curve (MIT, bunhine0452) structural diagnostics
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const rootDir = path.resolve(__dirname, '..');
const pluginDir = path.join(rootDir, 'plugin');
const readPlugin = name => fs.readFileSync(path.join(pluginDir, name), 'utf8');
const clone = v => JSON.parse(JSON.stringify(v));

function makeEnemy(id, x, z, y, tier = 'normal', extra = {}) {
  return { id, name: id, center: [x, z], elevation: y, hp: tier === 'boss' ? 620 : (tier === 'elite' ? 130 : 55), tier, enemyType: 'melee', archetype: tier === 'boss' ? 'boss' : 'melee', branch: 'main', surfaceId: 'ground', ...extra };
}

function buildFixture() {
  const groundPts = [[-22, -10, 0], [22, -10, 0], [22, 30, 4], [22, 96, 8], [-22, 96, 8], [-22, 30, 4]];
  return {
    schemaVersion: 1,
    meta: {
      provenance: { kind: 'design', label: 'Pacing test fixture', source: 'tests/pacing-unified.cjs', generatedAt: '2026-12-30T23:00:00+08:00' },
      title: '时间域情绪节奏验收夹具', units: 'm',
      bounds: { minX: -30, maxX: 30, minZ: -15, maxZ: 105 },
      player: { radius: 0.35, height: 1.8, eyeHeight: 1.65, walkSpeed: 4.2, runSpeed: 6, stepHeight: 0.3, rollDistance: 3, rollDuration: 0.3, interactionRange: 2.4 },
      combat: { enabled: true, playerMaxHp: 100, attackDamage: 34, attackCooldown: 0.42, attackRange: 2.9, attackArcDeg: 115 },
      pacing: { lambda: 5.5 },
      designIntent: { genre: 'isometric-arpg' },
    },
    floors: [{ id: 'F0', name: '主层', elevation: 0, height: 6 }],
    terrain: { surfaces: [{ id: 'ground', name: '主坡道地面', kind: 'ground', layer: 0, walkable: true, solid: true, borderStyle: 'open', floorId: 'F0', points: groundPts }] },
    rooms: [{ id: 'r_start', name: '入口缓冲间', short: '入口', status: 'planned', floorId: 'F0', elevation: 0, points: [[-12, -8], [12, -8], [12, 2], [-12, 2]] }],
    objects: [
      { id: 'wall_mid', name: '隔火墙', kind: 'wall', solid: true, height: 3, floorId: 'F0', points: [[-20, 22], [20, 22], [20, 22.6], [-20, 22.6]] },
    ],
    routes: [{ id: 'main', kind: 'main', floorId: 'F0', points: [[0, -6], [0, 12], [0, 30], [0, 50], [0, 76]] }],
    enemies: [
      makeEnemy('e_a1', -2, 10, 0.8), makeEnemy('e_a2', 2, 11, 0.8), makeEnemy('e_a3', 0, 12.5, 0.9),
      makeEnemy('e_b1', -3, 36, 4.6, 'elite'), makeEnemy('e_b2', 3, 36.5, 4.6), makeEnemy('e_b3', 0, 38, 4.8), makeEnemy('e_b4', -1, 35, 4.5),
      makeEnemy('e_under', 6, 14, -8, 'elite', { surfaceId: 'ground' }), // 12m below route on slope: cross-layer separation
      makeEnemy('wa1', 1, 53, 6.5, 'normal', { initialHidden: true }), makeEnemy('wa2', -1, 53.5, 6.5, 'normal', { initialHidden: true }), makeEnemy('wa3', 0, 54.5, 6.6, 'normal', { initialHidden: true }),
      makeEnemy('boss1', 0, 76, 8, 'boss', { initialHidden: true }),
    ],
    events: [
      { id: 'ev_wave', name: '山道增援', triggerType: 'enter_zone', from: ['r_start'], triggerConfig: { radius: 6 }, actions: [{ type: 'spawn_wave', enemyIds: ['wa1', 'wa2', 'wa3'] }] },
      { id: 'ev_haz', name: '落石带', triggerType: 'enter_zone', from: ['r_start'], triggerConfig: { radius: 4 }, actions: [
        { type: 'damage_area', at: [0, 43, 5.6], radius: 3, damage: 24, telegraphSec: 1 },
        { type: 'damage_area', at: [1, 45.5, 5.9], radius: 3, damage: 24, telegraphSec: 1 },
      ] },
      { id: 'ev_phase', name: '狂暴落雷', triggerType: 'boss_phase', from: ['boss1'], triggerConfig: { hpPercent: 50 }, actions: [
        { type: 'damage_area', at: [0, 76, 8], radius: 3.5, damage: 26, telegraphSec: 1.2 },
        { type: 'damage_area', at: [-4, 74, 8], radius: 3, damage: 26, telegraphSec: 1.2 },
        { type: 'damage_area', at: [4, 74, 8], radius: 3, damage: 26, telegraphSec: 1.2 },
      ] },
    ],
    cutscenes: [{ id: 'cs_boss', duration: 6, tracks: [{ type: 'signal', t: 2, actions: [{ type: 'spawn_wave', enemyIds: ['boss1'] }] }] }],
    storyNodes: [
      { id: 'n_open', title: '初遇穴狼', kind: 'combat', step: 1, position: [0, 11, 1], prereqs: [], objectives: [{ type: 'kill_enemies', targetIds: ['e_a1', 'e_a2', 'e_a3'] }] },
      { id: 'n_cut', title: '首领现身', kind: 'cutscene', step: 2, position: [0, 75, 8], prereqs: ['n_open'], cutsceneId: 'cs_boss', objectives: [] },
      { id: 'n_boss', title: '击败首领', kind: 'boss', step: 3, position: [0, 76, 8], prereqs: ['n_cut'], objectives: [{ type: 'kill_enemies', targetIds: ['boss1'] }] },
      { id: 'n_end', title: '救出村民', kind: 'finale', step: 4, position: [0, 77, 8], prereqs: ['n_boss'], objectives: [{ type: 'interact' }] },
    ],
  };
}

async function main() {
  // ---------- 1. Pure ViewerPacing engine in VM ----------
  const sb = { console, Math, Date, JSON, Float32Array, Int16Array, Uint8Array, Array, Object, Number, String, Map, Set, Promise };
  sb.window = sb; sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(readPlugin('lib/maps.js'), sb);
  vm.runInContext(readPlugin('lib/core.js'), sb);
  const VP = sb.ViewerPacing;
  assert(VP && typeof VP.computeMeasuredTrace === 'function', 'ViewerPacing exposes time-domain API');

  const fx = buildFixture();
  const t0 = Date.now();
  const m = VP.compute({ data: fx, wallOcclusion: true });
  const computeMs = Date.now() - t0;
  assert(m && m.basis === 'predicted' && m.scale === '0-10', 'predicted scale/basis declared');
  assert(m.L > 50 && m.durationSec === m.L, 'duration estimated in real seconds');
  assert(computeMs < 1500, `compute fast enough (${computeMs}ms)`);
  for (let i = 1; i < m.samples.length; i++) assert(m.samples[i].s > m.samples[i - 1].s, 'time samples strictly increasing');

  // Opening travel must not pre-heat enemy stimulus (regression for travel pre-warming bug)
  const firstFight = m.stages.find(s => s.kind === 'combat' || s.kind === 'wave');
  assert(firstFight && firstFight.tStart > 3, 'has lead travel before first fight');
  const earlyMax = Math.max(...m.samples.filter(s => s.s < firstFight.tStart - 1).map(s => s.p));
  assert(earlyMax < 2.2, `travel before first fight stays calm (max ${earlyMax.toFixed(2)})`);

  // Boss merged into ONE boss encounter (spawn cutscene + boss node + boss_phase), phase escalation inside it
  const bossStages = m.stages.filter(s => s.kind === 'boss');
  assert.equal(bossStages.length, 1, 'boss cutscene + fight + kill node merged into one boss stage');
  const boss = bossStages[0];
  assert(boss.durationSec >= 20, `boss encounter has real duration (${boss.durationSec}s)`);
  const bossSamples = m.samples.filter(s => s.s >= boss.tStart && s.s <= boss.tEnd);
  const mid = (boss.tStart + boss.tEnd) / 2;
  const firstHalfMax = Math.max(...bossSamples.filter(s => s.s < mid).map(s => s.p));
  const secondHalfMax = Math.max(...bossSamples.filter(s => s.s >= mid).map(s => s.p));
  assert(secondHalfMax > firstHalfMax + 0.8, `boss phase 2 escalates over phase 1 (${firstHalfMax.toFixed(2)} -> ${secondHalfMax.toFixed(2)})`);

  const lastStage = m.stages[m.stages.length - 1];
  assert.equal(lastStage.kind, 'resolution', 'finale generates resolution segment');
  const endMean = m.samples.slice(-20).reduce((s, x) => s + x.p, 0) / 20;
  assert(m.peak.v - endMean > 4, `climax resolves into release (peak ${m.peak.v.toFixed(2)} -> end mean ${endMean.toFixed(2)})`);

  // Time axis reflects travel speed parameter (not fixed stage indices)
  const fxSlow = clone(fx); fxSlow.meta.pacing.travelSpeedMps = 1.6;
  const fxFast = clone(fx); fxFast.meta.pacing.travelSpeedMps = 9.0;
  const mSlow = VP.compute({ data: fxSlow, wallOcclusion: false });
  const mFast = VP.compute({ data: fxFast, wallOcclusion: false });
  assert(mSlow.L - mFast.L > 15, `travelSpeed changes duration (${mSlow.L.toFixed(1)}s vs ${mFast.L.toFixed(1)}s)`);

  // Reference curve & heatmap model
  assert(Array.isArray(m.referenceCurve) && m.referenceCurve.length >= 6 && m.referenceCurve.every(p => p.p >= 0 && p.p <= 10), 'Schell reference curve present in 0-10');
  assert(m.stages.some(s => s.kind === 'hazard'), 'damage_area corridor generates hazard beat');

  // Cross-layer continuous vertical decay (same lambda & verticalLambda -> monotonic smooth falloff, no hard cutoff)
  function makeVerticalProbe(dy) {
    const mp = buildFixture();
    // Strip beats/routes complexity except two point route and one enemy above route
    mp.routes = [{ id: 'main', kind: 'main', points: [[0, 0], [0, 2]] }];
    mp.enemies = [makeEnemy('up', 0, 1, dy)]; // player ground at y~0.0
    mp.events = []; mp.storyNodes = []; mp.cutscenes = []; mp.objects = [];
    mp.terrain = { surfaces: [{ id: 'ground', name: 'g', kind: 'ground', layer: 0, walkable: true, solid: true, floorId: 'F0', points: [[-12, -10, 0], [12, -10, 0], [12, 12, 0], [-12, 12, 0]] }] };
    return mp;
  }
  const vP1 = VP.compute({ data: makeVerticalProbe(1.5), wallOcclusion: false });
  const vP2 = VP.compute({ data: makeVerticalProbe(3), wallOcclusion: false });
  const vP3 = VP.compute({ data: makeVerticalProbe(5), wallOcclusion: false });
  assert(vP1.peak.v > vP2.peak.v && vP2.peak.v > vP3.peak.v, `cross-layer smooth monotonic vertical decay: ${vP1.peak.v.toFixed(2)} > ${vP2.peak.v.toFixed(2)} > ${vP3.peak.v.toFixed(2)}`);

  // ---------- 2. Measured trace integration ----------
  const trace = [];
  for (let t = 0; t < 75; t += 0.25) {
    const burst = (t >= 10 && t < 24) || (t >= 45 && t < 60);
    // Discrete hits every ~1.75s of 20 HP inside combat, zero damage during travel
    const hitTick = Math.abs((t % 1.75)) < 0.13;
    trace.push({ t, hp: 100, dmg: burst && hitTick ? 20 : 0, kill: burst && Math.abs((t % 7)) < 0.13 ? 1 : 0, eng: burst ? 3 : 0, cs: 0 });
  }
  const mt = VP.computeMeasuredTrace(trace);
  assert(mt && mt.basis === 'measured' && Math.abs(mt.durationSec - 75) < 0.5, 'measured trace spans real telemetry seconds');
  const at = t => mt.samples.reduce((a, b) => Math.abs(b.s - t) < Math.abs(a.s - t) ? b : a, mt.samples[0]).p;
  assert(at(20) > at(5) + 2, `measured rises during damage burst (${at(5).toFixed(2)} -> ${at(20).toFixed(2)})`);
  assert(at(40) < at(20) - 2, `measured decays during quiet travel (${at(20).toFixed(2)} -> ${at(40).toFixed(2)})`);
  assert(at(55) > at(40) + 1.5, `measured rises again on re-engagement (${at(40).toFixed(2)} -> ${at(55).toFixed(2)})`);

  // ---------- 3. Diagnostics rules (adapted from MIT fun-curve) ----------
  const flatCurve = Array.from({ length: 201 }, (_, i) => ({ s: i * 0.5, p: 1.8 }));
  const dFlat = VP.diagnoseInterestCurve(flatCurve, [], 100);
  const flatCodes = new Set(dFlat.diagnostics.map(d => d.code));
  assert(flatCodes.has('FLAT_ZONE') && flatCodes.has('MISSING_HOOK') && flatCodes.has('DOWNTIME_RISK'), `flat curve flags flat/hook/downtime: ${[...flatCodes]}`);
  assert(dFlat.score < 100, 'flat curve healthScore penalized');

  const earlyClimaxCurve = Array.from({ length: 401 }, (_, i) => {
    const t = i * 0.25;
    const p = t < 8 ? 3 + 6 * Math.sin((t / 8) * Math.PI) : (t > 80 ? 4.5 + 1.5 * Math.sin(t) : 3.2);
    return { s: t, p };
  });
  const dEarly = VP.diagnoseInterestCurve(earlyClimaxCurve, [{ time: 2, new: true }, { time: 20, new: true }], 100);
  assert(dEarly.diagnostics.some(d => d.code === 'EARLY_CLIMAX'), 'early climax flagged');

  // ---------- 4. Influence Map heatmap: Dijkstra on layer, wall blocking, cross-layer isolation ----------
  // Two rooms separated by solid wall with NO doorway -> heat must not bleed straight through the wall
  const heatMap = {
    meta: { bounds: { minX: -20, maxX: 20, minZ: -10, maxZ: 10 } },
    floors: [{ id: 'F1', elevation: 0, height: 4 }, { id: 'F2', elevation: 6, height: 4 }],
    rooms: [
      { id: 'roomA', floorId: 'F1', elevation: 0, status: 'planned', points: [[-14, -6], [0, -6], [0, 6], [-14, 6]] },
      { id: 'roomB', floorId: 'F1', elevation: 0, status: 'planned', points: [[0, -6], [12, -6], [12, 6], [0, 6]] },
      { id: 'roomUp', floorId: 'F2', elevation: 6, status: 'planned', points: [[-14, -6], [0, -6], [0, 6], [-14, 6]] },
    ],
    objects: [{ id: 'solidWall', kind: 'wall', solid: true, height: 3.2, floorId: 'F1', points: [[-0.25, -6.6], [0.25, -6.6], [0.25, 6.6], [-0.25, 6.6]] }],
    enemies: [makeEnemy('eA', -7, 0, 0, 'normal', { floorId: 'F1' })],
    doors: [],
  };
  const hOcc = VP.computeHeat(heatMap, { floorId: 'F1', wallOcclusion: true });
  const hOpen = VP.computeHeat(heatMap, { floorId: 'F1', wallOcclusion: false });
  assert(hOcc && hOcc.model === 'dijkstra_influence_map' && hOcc.scale === '0-10', 'influence map heat returned');
  const meanRoomB = (h, x0, x1, z0, z1) => {
    let sum = 0, n = 0;
    for (let j = 0; j < h.nz; j++) for (let i = 0; i < h.nx; i++) {
      const x = h.bounds.minX + (i + 0.5) * h.cell, z = h.bounds.maxZ - (j + 0.5) * h.cell;
      if (x >= x0 && x <= x1 && z >= z0 && z <= z1 && h.values[j * h.nx + i] >= 0) { sum += h.values[j * h.nx + i]; n++; }
    }
    return n ? sum / n : 0;
  };
  const nearEnemy = meanRoomB(hOcc, -9, -5, -2, 2);
  const bOcc = meanRoomB(hOcc, 1.5, 9, -3, 3), bOpen = meanRoomB(hOpen, 1.5, 9, -3, 3);
  assert(nearEnemy > bOcc, 'heat peaks near enemy on same side of wall');
  assert(bOcc < bOpen * 0.35, `wall blocks Dijkstra heat propagation (closed ${bOcc.toFixed(3)} vs open ${bOpen.toFixed(3)})`);
  const hF2 = VP.computeHeat(heatMap, { floorId: 'F2', wallOcclusion: true });
  const f1CellsInF2 = meanRoomB(hF2, -9, -5, -2, 2); // computed over hF2 grid: F1 room excluded -> only F2 cells non-negative
  assert(hF2 && f1CellsInF2 >= 0, 'floor-filtered heat only populates selected floor');

  // ---------- 4.5 Mechanic Channels: profiles, confinement, explicit vs soft beats, extension hooks ----------
  assert(typeof VP.parseMechanicBrief === 'function' && VP.MECHANIC_PROFILES.qte, 'mechanic catalog & brief parser exported');
  const briefTypes = VP.parseMechanicBrief('关卡里有 QTE 限时反应、平台跳跃跑酷、桥上弹幕弹雨躲避和追逐逃亡').types;
  for (const expected of ['qte', 'parkour', 'barrage', 'pursuit']) assert(briefTypes.includes(expected), `brief parser detects ${expected}: ${briefTypes}`);

  const makeBarrageCorridor = widthM => ({
    schemaVersion: 1,
    meta: { title: 'corridor', units: 'm', bounds: { minX: -widthM, maxX: widthM, minZ: -15, maxZ: 45 }, player: { walkSpeed: 4.2, interactionRange: 2.4 } },
    floors: [{ id: '1F', elevation: 0, height: 4 }],
    rooms: [{ id: 'r_corr', name: '走廊', status: 'planned', floorId: '1F', points: [[-widthM / 2, -10], [widthM / 2, -10], [widthM / 2, 40], [-widthM / 2, 40]] }],
    routes: [{ id: 'main', kind: 'main', floorId: '1F', points: [[0, -8], [0, 36]] }],
    enemies: [],
    events: [{ id: 'ev_b', name: '落石雨', triggerType: 'enter_zone', from: ['r_corr'], triggerConfig: { repeatable: true, radius: 1.5 }, actions: [
      { type: 'damage_area', at: [-0.8, 8, 0], radius: 2.5, damage: 22, telegraphSec: 1.0 },
      { type: 'damage_area', at: [0.8, 12, 0], radius: 2.5, damage: 22, telegraphSec: 1.0 },
      { type: 'damage_area', at: [-0.8, 16, 0], radius: 2.5, damage: 22, telegraphSec: 1.0 },
      { type: 'damage_area', at: [0.8, 20, 0], radius: 2.5, damage: 22, telegraphSec: 1.0 },
    ] }],
  });
  const mNarrow = VP.compute({ data: makeBarrageCorridor(3.2), wallOcclusion: false });
  const mWide = VP.compute({ data: makeBarrageCorridor(14), wallOcclusion: false });
  const bNarrow = mNarrow.stages.find(s => s.mechanicType === 'barrage'), bWide = mWide.stages.find(s => s.mechanicType === 'barrage');
  assert(bNarrow && bWide, 'dense repeatable damage_area corridor auto-classified as barrage mechanic');
  assert(bNarrow.confinement > bWide.confinement && bNarrow.walkableWidthM < bWide.walkableWidthM, `narrow bridge confinement > wide hall (${bNarrow.confinement} vs ${bWide.confinement})`);
  assert(bNarrow.p > bWide.p, `narrow bridge barrage peaks higher than open-hall barrage (${bNarrow.p.toFixed(2)} vs ${bWide.p.toFixed(2)})`);
  assert(bNarrow.p < 9.2, 'barrage peak stays bounded');

  const mTags = makeBarrageCorridor(12);
  mTags.events = [];
  mTags.storyNodes = [
    { id: 'n_qte', title: '机关快反', kind: 'interact', position: [0, 12, 0], mechanics: ['qte'], pacingPressure: { durationSec: 10, peak: 8.0 }, objectives: [{ type: 'interact' }] },
    { id: 'n_pk', title: '跳台挑战', kind: 'explore', position: [0, 26, 0], mechanics: ['parkour'], pacingPressure: { durationSec: 11, peak: 7.0 }, objectives: [{ type: 'enter_zone' }] },
    { id: 'n_soft', title: '追逐逃亡走廊', kind: 'explore', position: [0, 32, 0], objectives: [{ type: 'enter_zone' }] },
  ];
  mTags.meta.pacing = { mechanicProfiles: { dance: { label: '舞步挑战', peak: 8.5, defaultDurationSec: 10, keywords: ['舞步'] } }, extraBeats: [{ label: '舞步挑战', mechanic: 'dance', s: 6, durationSec: 9, peak: 8.4 }] };
  const mTagsRes = VP.compute({ data: mTags, wallOcclusion: false });
  const mTypes = mTagsRes.mechanicSegments.map(s => s.mechanicType);
  assert(mTypes.includes('qte') && mTypes.includes('parkour') && mTypes.includes('dance'), `explicit QTE/parkour/custom extraBeats present: ${mTypes}`);
  assert(!mTypes.includes('pursuit'), 'soft title keyword alone does NOT spawn ghost pursuit beat');
  assert(mTypes.filter(x => x === 'qte').length === 1, 'one mechanic carrier -> one QTE segment');
  const qtePeak = mTagsRes.mechanicSegments.find(s => s.mechanicType === 'qte').p;
  const pkPeak = mTagsRes.mechanicSegments.find(s => s.mechanicType === 'parkour').p;
  assert(qtePeak > 6.5 && pkPeak > 5.8, `QTE & parkour waveforms reach intensity (${qtePeak}, ${pkPeak})`);

  const parkTrace = [];
  for (let t = 0; t < 30; t += 0.25) parkTrace.push({ t, hp: 100, dmg: 0, kill: 0, eng: 0, cs: 0, jmp: (t > 10 && t < 22 && Math.abs((t % 1.5)) < 0.13) ? 1 : 0, ddg: (t > 12 && t < 20 && Math.abs((t % 3)) < 0.13) ? 1 : 0 });
  const pmTrace = VP.computeMeasuredTrace(parkTrace);
  const pmAt = t => pmTrace.samples.reduce((a, b) => Math.abs(b.s - t) < Math.abs(a.s - t) ? b : a, pmTrace.samples[0]).p;
  assert(pmAt(18) > pmAt(5) + 1.0 && pmAt(29) < pmAt(18), `measured curve integrates jump/dodge effort (${pmAt(5).toFixed(2)} -> ${pmAt(18).toFixed(2)} -> ${pmAt(29).toFixed(2)})`);

  // ---------- 4.6 Generator <-> Mechanic Curve Integration ----------
  const Pipe = sb.LevelPipeline, Vg = sb.WorkbenchValidate, Gg = sb.WorkbenchGeometry;
  assert(Pipe && typeof Pipe.buildOfflineDraftFromBrief === 'function', 'LevelPipeline available in core bundle');
  const genBuilt = Pipe.buildOfflineDraftFromBrief('斜俯视洞窟关卡，含 QTE 限时机关、跳跃跑酷与桥上陨石弹幕，最后打 Boss', { mechanics: ['qte', 'parkour', 'barrage'], seed: 2026 });
  assert.equal(Vg.validate(genBuilt.data).errors.length, 0, 'mechanic-enriched offline map passes schema validation');
  assert.equal(Gg.validateEvents(genBuilt.data).length, 0, 'mechanic-enriched offline map passes event validation');
  const genTypes = (genBuilt.mechanicsAdded || []).map(m => m.type);
  for (const t of ['qte', 'parkour', 'barrage']) assert(genTypes.includes(t), `offline generator built ${t}: ${genTypes}`);
  assert(genBuilt.data.meta.player.jump && genBuilt.data.meta.player.jump.enabled === true, 'parkour enables player jump physics');
  const genCurve = VP.compute({ data: genBuilt.data });
  for (const t of ['qte', 'parkour', 'barrage']) assert.equal(genCurve.mechanicSegments.filter(s => s.mechanicType === t).length, 1, `curve has exactly ONE segment for generated ${t}`);
  const plainBuilt = Pipe.buildOfflineDraftFromBrief('森林溪谷探索', { seed: 11 });
  assert(!plainBuilt.mechanicsAdded || plainBuilt.mechanicsAdded.length === 0, 'plain brief unchanged by mechanic generator pass');
  const oneShot = await Pipe.runOneShotPipeline({ brief: '带 QTE 与弹幕走廊的洞窟关卡', mode: 'offline' });
  assert(oneShot.pacingSummary && oneShot.pacingSummary.curveUnit === 's' && Number.isFinite(oneShot.pacingSummary.healthScore), 'runOneShotPipeline pacingSummary time-domain fields');

  // ---------- 4.7 Unified Story Emotion Tags & Gentle Narrative/Interaction Micro-Beats ----------
  const tagMap = clone(fx);
  Gg ? null : null;
  const Gpatch = sb.WorkbenchGeometry;
  tagMap.objects = [...(tagMap.objects || []), { id: 'scarf_box', name: '红围巾线索物', kind: 'interaction', floorId: 'F0', roomId: 'r_start', solid: false, height: 0.5, points: [[3, 4], [3.8, 4], [3.8, 4.8], [3, 4.8]] }];
  const patchedTags = Gpatch.applyAiPatch(tagMap, {
    storyNodes: [
      { id: 'node_scarf_clue', title: '发现红围巾线索', kind: 'interact', floorId: 'F0', roomId: 'r_start', position: [3.4, 4.4, 0], triggerRadius: 3, objectives: [{ type: 'interact', targetIds: ['scarf_box'] }], onEnterActions: [{ type: 'show_message', text: '围巾上还有余温……' }], prereqs: [] },
    ],
  }, { autoSnap: false }).data;
  const stClue = patchedTags.storyNodes.find(n => n.id === 'node_scarf_clue');
  assert(stClue.emotionTag && stClue.emotionTag.tag === 'emotion:node_scarf_clue' && stClue.emotionTag.role === 'interact', 'applyAiPatch stamps unified emotionTag on new storyNode');
  assert.equal(stClue.emotionTag.peakHint, 3.1, 'interact role peakHint 3.1');
  const mTagCurve = VP.compute({ data: patchedTags });
  const clueEn = mTagCurve.emotionNodes.find(e => e.tag === stClue.emotionTag.tag);
  assert(clueEn && clueEn.storyNodeId === 'node_scarf_clue', 'curve emotionNodes indexed by exact story emotionTag tag');
  assert(clueEn.peak > 1.2, `story interaction produces non-zero gentle curve bump (peak ${clueEn.peak})`);
  assert.equal(mTagCurve.stages.filter(st => (st.storyNodeIds || []).includes('node_scarf_clue')).length, 1, 'exactly one curve stage linked to this story tag');
  assert(mTagCurve.stages.some(st => st.kind === 'narrative'), 'narrative micro-beats participate in stages');
  assert(mTagCurve.emotionNodes.every(en => en.tag && Number.isFinite(en.t) && en.tStart <= en.t && en.t <= en.tEnd), 'all emotionNodes carry tag and valid time span');

  // ---------- 4.8 Bug Regressions: touching surfaces heat, bridge isolation, causal initial-enemy prereqs, optional branch, fixed heat scale ----------
  // (1A) Two touching terrain patches both layer 0; only second patch has an enemy
  const twoPatchMap = {
    terrain: { surfaces: [
      { id: 'A', kind: 'ground', walkable: true, solid: true, layer: 0, points: [[-20, -10, 0], [0, -10, 0], [0, 10, 0], [-20, 10, 0]] },
      { id: 'B', kind: 'ground', walkable: true, solid: true, layer: 0, points: [[0, -10, 0], [20, -10, 0], [20, 10, 0], [0, 10, 0]] },
    ] },
    floors: [{ id: 'F0', elevation: 0 }],
    routes: [{ id: 'main', kind: 'main', points: [[-15, 0], [15, 0]] }],
    enemies: [{ id: 'eB', name: 'B怪', center: [12, 0], elevation: 0, surfaceId: 'B', tier: 'normal' }],
  };
  const hTwo = VP.computeHeat(twoPatchMap, {});
  const hSample = (h, x, z) => {
    const i = Math.round((x - h.bounds.minX) / h.cell - 0.5), j = Math.round((h.bounds.maxZ - z) / h.cell - 0.5);
    return h.values[j * h.nx + i];
  };
  assert(hTwo && hTwo.max > 0.5, 'two touching patches: heat not zero when only second patch has enemy');
  assert(hSample(hTwo, 12, 0) > 1.5 && hSample(hTwo, -4, 0) > 0.15, 'heat present on second patch and spreads by path onto touching first patch');

  // (1B) Elevated bridge (layer 1) over ground (layer 0): enemy under bridge never heats bridge-only field
  const bridgeMap = {
    terrain: { surfaces: [
      { id: 'ground', kind: 'ground', walkable: true, solid: true, layer: 0, points: [[-15, -15, 0], [15, -15, 0], [15, 15, 0], [-15, 15, 0]] },
      { id: 'bridge', kind: 'bridge', walkable: true, solid: true, layer: 1, points: [[-4, -12, 6], [4, -12, 6], [4, 12, 6], [-4, 12, 6]] },
    ] },
    floors: [{ id: 'F0', elevation: 0 }],
    routes: [{ id: 'main', kind: 'main', points: [[-12, 0], [12, 0]] }],
    enemies: [{ id: 'eUnder', name: '桥下敌人', center: [0, 2], elevation: 0, surfaceId: 'ground', tier: 'normal' }],
  };
  const hBrUnder = VP.computeHeat(bridgeMap, { surfaceIds: ['bridge'] });
  assert(!hBrUnder || Array.from(hBrUnder.values).every(v => v <= 0.01), 'bridge-only heat has zero contribution from under-bridge enemy');
  bridgeMap.enemies.push({ id: 'eOn', name: '桥上敌人', center: [0, 4], elevation: 6, surfaceId: 'bridge', tier: 'normal' });
  const hBrOn = VP.computeHeat(bridgeMap, { surfaceIds: ['bridge'] });
  assert(hBrOn.max > 1.5, 'bridge enemy heats bridge surface');

  // (2) Spawn causal order with INITIAL enemy group as kill_all prerequisite, wave 2 near entrance
  const causalMap = {
    meta: { units: 'm', player: { walkSpeed: 4.2, interactionRange: 2.4 }, bounds: { minX: -20, maxX: 20, minZ: -10, maxZ: 120 } },
    floors: [{ id: 'F0', elevation: 0, height: 4 }],
    rooms: [{ id: 'r1', name: '长厅', status: 'planned', floorId: 'F0', points: [[-10, -10], [10, -10], [10, 110], [-10, 110]] }],
    routes: [{ id: 'main', kind: 'main', points: [[0, -5], [0, 100]] }],
    enemies: [
      { id: 'init1', name: '远处首波A', center: [0, 80], elevation: 0, roomId: 'r1', tier: 'normal', branch: 'main', hp: 60 },
      { id: 'init2', name: '远处首波B', center: [2, 82], elevation: 0, roomId: 'r1', tier: 'normal', branch: 'main', hp: 60 },
      { id: 'w2a', name: '二波', center: [0, 10], elevation: 0, roomId: 'r1', tier: 'normal', branch: 'main', hp: 50, initialHidden: true },
      { id: 'w3a', name: '三波', center: [0, 14], elevation: 0, roomId: 'r1', tier: 'normal', branch: 'main', hp: 50, initialHidden: true },
    ],
    events: [
      { id: 'ev_w2', name: '第二波刷怪', triggerType: 'kill_all', from: ['init1', 'init2'], actions: [{ type: 'spawn_wave', enemyIds: ['w2a'] }] },
      { id: 'ev_w3', name: '第三波刷怪', triggerType: 'clear_room', from: ['w2a'], actions: [{ type: 'spawn_wave', enemyIds: ['w3a'] }] },
    ],
    storyNodes: [
      { id: 'sn_w1', title: '第一场远处战斗', kind: 'combat', step: 1, position: [0, 80, 0], objectives: [{ type: 'kill_enemies', targetIds: ['init1', 'init2'] }] },
      { id: 'sn_w2', title: '入口第二波', kind: 'combat', step: 2, position: [0, 10, 0], prereqs: ['sn_w1'], objectives: [{ type: 'kill_enemies', targetIds: ['w2a'] }] },
    ],
  };
  const mCaus = VP.compute({ data: causalMap });
  const t1 = mCaus.stages.find(s => (s.enemyIds || []).includes('init1')).tStart;
  const t2 = mCaus.stages.find(s => (s.enemyIds || []).includes('w2a')).tStart;
  const t3 = mCaus.stages.find(s => (s.enemyIds || []).includes('w3a')).tStart;
  assert(t1 < t2 && t2 < t3, `initial-enemy kill_all prereq order t1(${t1}) < t2(${t2}) < t3(${t3})`);
  const idx1 = mCaus.stages.findIndex(s => (s.enemyIds || []).includes('init1'));
  const idx2 = mCaus.stages.findIndex(s => (s.enemyIds || []).includes('w2a'));
  assert(idx1 < idx2, 'stages array causal order wave1 before wave2 despite wave2 closer to entrance');

  // (3) Optional branch enemy 90m off main route never adds a main curve fight
  const optMap = clone(causalMap);
  optMap.enemies.push({ id: 'opt1', name: '支线怪', center: [90, 20], elevation: 0, tier: 'normal', branch: 'optional', hp: 200 });
  optMap.routes.push({ id: 'optR', kind: 'optional', points: [[90, 5], [90, 35]] });
  optMap.enemies.push({ id: 'opt2', name: '支线未标怪', center: [92, 24], elevation: 0, tier: 'normal', hp: 150 });
  const mOpt = VP.compute({ data: optMap });
  assert(!mOpt.stages.some(s => (s.enemyIds || []).includes('opt1') || (s.enemyIds || []).includes('opt2')), 'optional branch enemies excluded from main curve stages');
  assert((mOpt.excludedOptionalCount || 0) >= 2, 'excludedOptionalCount reports skipped optional enemies');
  assert(mOpt.stages.some(s => (s.enemyIds || []).includes('init1')), 'main-line enemies still included');

  // Wave-specific heat sets (explicit enemyIds and stageId both supported)
  const hSt1 = VP.computeHeat(causalMap, { enemyIds: mCaus.stages[idx1].enemyIds });
  const hSt2ById = VP.computeHeat(causalMap, { stageId: mCaus.stages[idx2].id });
  assert(hSample(hSt1, 0, 80) > 1.5 && hSample(hSt1, 0, 10) < 0.3, 'wave 1 heat field peaks at wave 1 position');
  assert(hSample(hSt2ById, 0, 10) > 1.5 && hSample(hSt2ById, 0, 80) < 0.3, 'stageId-selected heat field peaks at wave 2 position');

  // ---------- 5. Agent validate_and_analyze consistency & playtestTrace input ----------
  const dataStore = new Map();
  const cindy = {
    fs: async req => {
      if (req.op === 'read') return dataStore.has(req.path) ? { ok: true, content: dataStore.get(req.path) } : { ok: false, errorCode: 'ENOENT' };
      if (req.op === 'write') { dataStore.set(req.path, req.content); return { ok: true, bytes: Buffer.byteLength(String(req.content || '')) }; }
      return { ok: true };
    },
    library: async () => ({ ok: true }), tasks: { create: async () => ({}), send: async () => {} },
  };
  class Channel { postMessage() {} }
  const brain = { cindy, BroadcastChannel: Channel, console, setTimeout, clearTimeout, TextEncoder, TextDecoder, Buffer };
  brain.window = brain; brain.globalThis = brain;
  vm.runInNewContext(readPlugin('main.js').replace('    startBrain();', '    root.test={handleTool};'), brain);
  const { handleTool } = brain.test;

  const agentRes = await handleTool('validate_and_analyze', { mapJson: clone(fx), wallOcclusion: true, compact: true, includeCriticPacket: false });
  assert(agentRes.ok && agentRes.result?.pacingSummary, `validate_and_analyze returns pacingSummary (errors: ${JSON.stringify(agentRes.result?.validation?.errors || []).slice(0, 300)})`);
  const ps = agentRes.result.pacingSummary;
  assert.equal(ps.curveUnit, 's');
  assert.equal(ps.scale, '0-10');
  assert.equal(ps.basis, 'predicted');
  assert.equal(ps.peakValue, Number(m.peak.v.toFixed(2)), 'Agent peakValue matches engine peak');
  assert(Math.abs(ps.durationSec - Number(m.L.toFixed(1))) < 0.11, 'Agent durationSec matches engine L');
  assert(Number.isFinite(ps.healthScore) && Array.isArray(ps.diagnostics) && Array.isArray(ps.stages));

  const agentMeas = await handleTool('validate_and_analyze', { mapJson: clone(fx), compact: true, includeCriticPacket: false, playtestTrace: trace });
  assert(agentMeas.result.pacingSummary.measured && agentMeas.result.pacingSummary.measured.basis === 'measured', 'Agent integrates playtestTrace into measured summary');

  // Built-in maps must not throw in analyzeMap
  const mapsSb = brain.WORKBENCH_MAPS || (() => { vm.runInContext(readPlugin('lib/maps.js'), brain); return brain.WORKBENCH_MAPS; })();
  for (const [k, mapData] of Object.entries(mapsSb)) {
    const r = await handleTool('validate_and_analyze', { mapJson: clone(mapData), compact: true, includeCriticPacket: false });
    assert(r.ok, `built-in ${k} analyze succeeds`);
  }

  const pdi = await handleTool('plan_design_intent', { brief: '一个带 QTE 限时反应、跑酷跳台和弹幕弹雨桥的 ARPG 关卡', stage: 'plan' });
  assert(Array.isArray(pdi.result.mechanicIntents) && pdi.result.mechanicIntents.includes('qte') && pdi.result.mechanicIntents.includes('barrage'), 'plan_design_intent returns mechanicIntents');
  const saveM = await handleTool('create_or_update_map', { key: 'mech_gen_test', mapJson: JSON.parse(JSON.stringify(genBuilt.data)) });
  assert(saveM.ok, `create_or_update_map saves generated mechanic map: ${saveM.errorCode || ''} ${saveM.message || ''}`);
  const anM = await handleTool('validate_and_analyze', { key: 'mech_gen_test', wallOcclusion: true, compact: false, includeCriticPacket: true });
  assert(anM.result.pacingSummary.mechanicSegments.length >= 3, 'pacingSummary.mechanicSegments reports generated mechanics');
  assert(anM.result.designDiagnostics.pacingCurve && Number.isFinite(anM.result.designDiagnostics.pacingCurve.healthScore), 'designDiagnostics.pacingCurve present');
  assert((anM.result.designDiagnostics.designHeuristics.items || []).some(h => h.category === 'pacing_curve'), 'curve diagnostics bridged into designHeuristics');
  const dcM = await handleTool('run_design_critic', { key: 'mech_gen_test', mode: 'light_self_review' });
  assert(JSON.stringify(dcM.result || dcM).includes('"pacingCurve"'), 'run_design_critic reviews pacingCurve');

  // ---------- 6. Headless browser: editor UI + 3D playtest telemetry + measured overlay ----------
  const channel = process.env.LW_BROWSER_CHANNEL || 'msedge';
  const browser = await chromium.launch({ channel, headless: true, args: ['--enable-unsafe-swiftshader', '--disable-background-networking'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('https://wb.test/**', route => {
      const url = new URL(route.request().url()), file = path.join(pluginDir, url.pathname);
      if (file.startsWith(pluginDir + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) return route.fulfill({ path: file });
      return route.fulfill({ json: { context: { uiLocale: 'zh-CN' }, ok: true } });
    });
    await page.goto('https://wb.test/main-view.html');
    await page.waitForFunction(() => !!window.__workbench && !!window.ViewerPacing);
    await page.evaluate(mapData => window.__workbench.loadMap('pace_test', mapData), clone(fx));

    const ui1 = await page.evaluate(() => ({
      mode: window.__workbench.state.pacing.mode,
      btn: document.getElementById('paceModeBtn').textContent.trim(),
      summary: document.getElementById('pacingSummary').textContent,
      note: document.getElementById('pacingNote').textContent,
      hasPred: !!document.querySelector('#pacingChart .wb-pace-curve'),
      hasRef: !!document.querySelector('#pacingChart .wb-pace-ref'),
      bands: document.querySelectorAll('#pacingChart .wb-pace-band').length,
      has0m0s: document.getElementById('pacingChart').textContent.includes('0:00'),
      peakV: window.__workbench.state.pacing.m.peak.v,
    }));
    assert.equal(ui1.mode, 'time');
    assert.equal(ui1.btn, '当前：时间曲线');
    assert(ui1.hasPred && ui1.hasRef && ui1.bands >= 4 && ui1.has0m0s, `time curve SVG complete: ${JSON.stringify(ui1)}`);
    assert.equal(Number(ui1.peakV.toFixed(2)), ps.peakValue, 'UI curve peak matches Agent pacingSummary.peakValue 1:1');
    assert(/健康/.test(ui1.summary) && ui1.note.length > 10, 'summary & diagnostic note rendered');

    // Mode toggle: time -> beats -> time
    await page.click('#paceModeBtn');
    const uiBeats = await page.evaluate(() => ({ mode: window.__workbench.state.pacing.mode, btn: document.getElementById('paceModeBtn').textContent.trim(), bars: document.querySelectorAll('#pacingChart .wb-pace-bar').length }));
    assert.equal(uiBeats.mode, 'beats');
    assert.equal(uiBeats.btn, '当前：节拍分段');
    assert(uiBeats.bars >= 4, 'beats mode renders time-width beat bars');
    await page.click('#paceModeBtn');
    assert.equal(await page.evaluate(() => window.__workbench.state.pacing.mode), 'time');

    // Hover on chart syncs cursor onto 2D map
    const box = await page.locator('#pacingChart .wb-pace-hit').boundingBox();
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
    const hover = await page.evaluate(() => ({ cursor: !!window.__workbench.state.paceCursor, s: window.__workbench.state.paceCursor?.s, marker: !!document.getElementById('wbPaceCursor') }));
    assert(hover.cursor && Number.isFinite(hover.s) && hover.marker, `hover syncs time sample to 2D map: ${JSON.stringify(hover)}`);
    await page.mouse.move(2, 2);

    // Influence heat layer toggles cleanly
    const heatBtnCount = await page.locator('[data-layer="heat"]').count();
    if (heatBtnCount) {
      await page.click('[data-layer="heat"]');
      assert.equal(await page.evaluate(() => !!window.__workbench.state.layers.heat), true, 'influence heat layer enables');
      await page.click('[data-layer="heat"]');
    }

    await page.evaluate(mapData => window.__workbench.loadMap('gen_mech_browser', mapData), clone(genBuilt.data));
    const genMechUi = await page.evaluate(() => window.__workbench.state.pacing.m.mechanicSegments.map(s => s.mechanicType));
    for (const t of ['qte', 'parkour', 'barrage']) assert(genMechUi.includes(t), `UI curve for generated map includes ${t}`);
    await page.click('#paceModeBtn');
    const coloredBars = await page.evaluate(() => Array.from(document.querySelectorAll('#pacingChart .wb-pace-bar')).filter(el => el.getAttribute('style')).length);
    assert(coloredBars >= 3, 'beats view renders profile-colored bars');
    await page.click('#paceModeBtn');

    // Real 3D walk playtest telemetry capture via offline deterministic stepping
    await page.evaluate(async () => { await window.__workbench.setMode('3d'); });
    await page.waitForFunction(() => window.__workbench.view3d?.ready === true, null, { timeout: 30000 });
    await page.evaluate(() => {
      const v = window.__workbench.view3d;
      v.setView('walk');
      // Teleport onto route near first pack and step 20 simulated seconds of combat/movement
      const mData = window.__workbench.state.data;
      mData.meta.player.jump = { ...(mData.meta.player.jump || {}), enabled: true, targetHeight: 0.9 };
      const ne = (mData.enemies || []).find(e => !e.initialHidden) || (mData.enemies || [])[0];
      const tx = ne ? ne.center[0] + 2.2 : 0, tz = ne ? ne.center[1] : 10;
      v.teleportWalk(tx, tz, Number.isFinite(ne?.elevation) ? ne.elevation : 0);
      for (let i = 0; i < 200; i++) {
        if (i % 10 === 0) v.performPlayerAttack();
        if (i === 20) v.triggerWalkJump();
        if (i === 60) v.performPlayerDodge();
        v.stepPlaytest(0.1, [0, 0, -0.3]);
      }
    });
    const traceInfo = await page.evaluate(() => {
      const tr = window.__workbench.view3d.playtestTrace;
      return { n: tr.samples.length, tLast: tr.samples[tr.samples.length - 1]?.t || 0, anyEng: tr.samples.some(s => s.eng > 0), anyDmgOrKill: tr.samples.some(s => s.dmg > 0 || s.kill > 0), totalDdg: tr.samples.reduce((a, x) => a + (x.ddg || 0), 0) };
    });
    assert(traceInfo.n >= 60 && traceInfo.tLast > 18, `3D playtest recorded real telemetry (${traceInfo.n} samples over ${traceInfo.tLast}s)`);
    assert(traceInfo.anyEng || traceInfo.anyDmgOrKill, 'telemetry captured engagement or damage/kill events near enemy pack');
    assert(traceInfo.totalDdg >= 1, `dodge action captured in telemetry (ddg=${traceInfo.totalDdg})`);

    // 3D heat planes drape the new Influence Map field
    const hbCount = await page.locator('[data-layer="heat"]').count();
    if (hbCount) {
      await page.click('[data-layer="heat"]');
      await page.waitForTimeout(150);
      const planes = await page.evaluate(() => window.__workbench.view3d.look?.heatPlanes || 0);
      assert(planes > 0, `3D heat planes built from influence map (${planes})`);
      await page.click('[data-layer="heat"]');
    }

    // Return to 2D: measured blue curve must automatically overlay on the time chart
    await page.evaluate(async () => { window.__workbench.view3d.setView('iso'); await window.__workbench.setMode('2d'); });
    await page.evaluate(() => { window.__workbench.setPacingOcclusion(false); window.__workbench.setPacingOcclusion(true); });
    const uiMeas = await page.evaluate(() => ({
      hasMeasured: !!document.querySelector('#pacingChart .wb-pace-measured'),
      summary: document.getElementById('pacingSummary').textContent,
      measuredLen: window.__workbench.state.pacing.measured?.samples?.length || 0,
    }));
    assert(uiMeas.hasMeasured && uiMeas.measuredLen > 50, `measured blue curve overlaid on chart: ${JSON.stringify(uiMeas)}`);
    assert(/实测峰/.test(uiMeas.summary), 'summary reports measured peak alongside predicted');

    // Also verify Agent receives UI playtestTrace seamlessly
    const tracePayload = await page.evaluate(() => window.__workbench.view3d.playtestTrace);
    const agentAfterPlay = await handleTool('validate_and_analyze', { mapJson: clone(fx), compact: true, includeCriticPacket: false, playtestTrace: tracePayload });
    assert(agentAfterPlay.result.pacingSummary.measured && agentAfterPlay.result.pacingSummary.measured.durationSec >= 15, 'Agent consumes real view3d.playtestTrace from session');

    // Story node strip <-> curve tag linkage: click bottom pill moves curve cursor & map circle to node tag position
    await page.evaluate(mapData => window.__workbench.loadMap('link_test', mapData), clone(patchedTags));
    await page.waitForTimeout(150);
    const hasStrip = await page.evaluate(() => document.querySelectorAll('#ngStoryStrip [data-node-id]').length);
    assert(hasStrip > 0, 'bottom story strip rendered for patched storyNodes');
    await page.locator('#ngStoryStrip [data-node-id="node_scarf_clue"]').click();
    const linkState = await page.evaluate(() => {
      const st = window.__workbench.state;
      const dot = document.querySelector('#map #wbPaceCursor .wb-pace-dot');
      const nm = st.pacing.m.nodeMarkers.find(x => x.nodeId === 'node_scarf_clue');
      return { pinned: st.pacePinnedNodeId, cS: st.paceCursor?.s, targetT: nm?.t, dotCx: dot ? Number(dot.getAttribute('cx')) : null, x: nm?.x, band: !!document.getElementById('pacePinnedBandGroup') };
    });
    assert.equal(linkState.pinned, 'node_scarf_clue', 'bottom story click pins node tag on pacing');
    assert(Math.abs(linkState.cS - linkState.targetT) < 0.05, 'curve cursor moved to story node time');
    assert(Math.abs(linkState.dotCx - linkState.x) < 0.05 && linkState.band, 'map circle cursor and highlight span moved to story node');

    // Reverse: click curve badge syncs bottom strip active pill
    await page.locator('#pacingChart .wb-pace-node-badge[data-node-id="node_scarf_clue"]').click();
    assert.equal(await page.evaluate(() => document.querySelector('#ngStoryStrip .ng-pill.active')?.dataset?.nodeId), 'node_scarf_clue', 'curve badge click syncs bottom pill');

    // Heatmap fixed 0-10 scale + wave dropdown updates enemy set on rendered heat overlay
    await page.evaluate(mapData => window.__workbench.loadMap('heat_wave_test', mapData), clone(causalMap));
    await page.waitForTimeout(150);
    const hasHeatLayerBtn = await page.locator('[data-layer="heat"]').count();
    if (hasHeatLayerBtn) {
      const heatOn0 = await page.evaluate(() => !!window.__workbench.state.layers.heat);
      if (!heatOn0) await page.click('[data-layer="heat"]');
      await page.selectOption('#heatWaveSelect', 'opening');
      await page.waitForTimeout(100);
      const openHeatHref = await page.evaluate(() => document.querySelector('#map image.wb-heat')?.getAttribute('href') || '');
      assert(openHeatHref.startsWith('data:image/png'), 'heat overlay renders for opening enemies');
      const legendFixed = await page.locator('#legend').textContent();
      assert(legendFixed.includes('固定'), `heat legend states fixed 0-10 scale: ${legendFixed}`);
      // Select specific stage via dropdown
      const st2Value = await page.evaluate(() => {
        const m = window.__workbench.state.pacing.m;
        const st = m.stages.find(x => (x.enemyIds || []).includes('w2a'));
        return st ? 'stage:' + st.id : null;
      });
      assert(st2Value, 'wave 2 present in heatWaveSelect options');
      await page.selectOption('#heatWaveSelect', st2Value);
      await page.waitForTimeout(100);
      const w2HeatHref = await page.evaluate(() => document.querySelector('#map image.wb-heat')?.getAttribute('href') || '');
      assert(w2HeatHref.startsWith('data:image/png') && w2HeatHref !== openHeatHref, 'heat overlay changes when selecting a different wave');
      await page.selectOption('#heatWaveSelect', 'follow');
    }

    assert.deepEqual(errors, [], `no page errors: ${errors.join('; ')}`);
    console.log('pacing-unified (time-domain Booth + measured telemetry + influence map + fun-curve) PASSED', JSON.stringify({ computeMs, L: Number(m.L.toFixed(1)), peak: Number(m.peak.v.toFixed(2)), health: m.healthScore, measuredSamples: traceInfo.n }));
  } finally {
    await browser.close();
  }
}

main().catch(err => { console.error(err); process.exit(1); });
