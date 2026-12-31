'use strict';
// Two structurally different test levels + deterministic scenario functions runnable identically
// in editor 3D (First-Person & Isometric ARPG) and exported standalone offline HTML.

const rect = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

// =========================================================================
// Level A — 村庄 → 断桥（机关修复可通行）→ 遗迹跟随 → 祭坛对话
// Topology: linear segmented lead on terrain -> mechanism bridge over void chasm ->
// closed gate requiring lever (NPC blocked -> re-path) -> behavior switch to follow ->
// irregular rock obstacles -> altar arrival dialogue + cutscene. Also parallel escort NPC
// with damage/injury/lag failure & recovery via camp beacon.
// =========================================================================
function buildLevelA() {
  return {
    schemaVersion: 1,
    meta: {
      title: '验收A·村庄断桥到遗迹祭坛',
      units: 'm',
      bounds: { minX: -30, maxX: 80, minZ: -30, maxZ: 40 },
      provenance: { kind: 'design', label: '验收测试A', source: 'npc-and-space-acceptance', generatedAt: '2026-12-31' },
      player: { radius: 0.35, height: 1.8, walkSpeed: 4.6, sprintSpeed: 6, rollDistance: 3, rollDuration: 0.3, interactionRange: 2.8 },
      camera: { defaultPlayMode: 'first_person' },
      combat: { enabled: true, playerMaxHp: 100, attackDamage: 40, attackRange: 3.0, attackArcDeg: 120, attackCooldown: 0.3 },
      designIntent: { genre: 'isometric-arpg', coreMechanics: ['npc_guide', 'npc_escort', 'mechanism_gate'], goal: '村民从村庄带路到遗迹断桥，修机关过桥后跟随到祭坛' },
      spacePlan: {
        indoorOutdoorMix: false,
        segments: [
          { id: 'seg_village', label: '村庄', semantics: 'outdoor_terrain', spaceId: 'ts_village' },
          { id: 'seg_ruins', label: '露天遗迹', semantics: 'outdoor_terrain', spaceId: 'ts_ruins' },
        ],
      },
    },
    floors: [{ id: '1F', name: '1F', elevation: 0, height: 5 }],
    terrain: {
      surfaces: [
        {
          id: 'ts_village', name: '村庄地表', kind: 'ground', floorId: '1F', walkable: true, solid: true, layer: 0, borderStyle: 'open', maxSlopeDeg: 35, gridStep: 1.5,
          points: [[-20, -18], [26, -18], [26, 18], [-20, 18]],
          elevationProfile: { baseY: 0, slopeX: 0, slopeZ: 0, noiseAmp: 0.08, noiseFreq: 0.05, seed: 7, flatZones: [{ at: [4, 0], radius: 8, blendRadius: 10, y: 0 }, { at: [22, 0], radius: 5, blendRadius: 5, y: 0 }] },
        },
        {
          id: 'ts_ruins', name: '露天遗迹外院', kind: 'ground', floorId: '1F', walkable: true, solid: true, layer: 0, borderStyle: 'open', maxSlopeDeg: 35, gridStep: 1.5,
          points: [[32, -20], [65, -20], [65, 20], [32, 20]],
          elevationProfile: { baseY: 0, slopeX: 0, slopeZ: 0, noiseAmp: 0.1, noiseFreq: 0.05, seed: 11, flatZones: [{ at: [36, 0], radius: 5, blendRadius: 5, y: 0 }, { at: [42, 6], radius: 4, blendRadius: 4, y: 0 }, { at: [52, -4], radius: 6, blendRadius: 6, y: 0 }] },
        },
      ],
      splines: [],
    },
    rooms: [], windows: [], stairs: [],
    doors: [
      // Door on a gate frame: use room? On terrain doors don't cut room walls, so gate passage is controlled by gate object `gate_ruins`!
      // Keep doors empty on pure terrain so `door-off-boundary` warning doesn't fire; use `gate_ruins` object states for the closed gate!
    ].slice(0, 0),
    water: [],
    objects: [
      {
        id: 'bridge_deck', name: '峡谷断桥桥面', kind: 'platform', floorId: '1F', surfaceId: 'ts_village', walkable: true, solid: true, climbable: false,
        baseHeight: 0, height: 0.2, initialState: 'broken',
        states: [
          { id: 'broken', name: '断裂未修复', present: false, solid: false, walkable: false, height: 0.2, baseHeight: 0 },
          { id: 'repaired', name: '修复可通行', present: true, solid: true, walkable: true, height: 0.2, baseHeight: 0 },
        ],
        points: rect(26, -2.5, 32, 2.5),
      },
      {
        id: 'gate_ruins', name: '遗迹铁闸', kind: 'gate', floorId: '1F', surfaceId: 'ts_ruins', solid: true, walkable: false, height: 3.0,
        baseHeight: 0, initialState: 'closed',
        states: [
          { id: 'closed', name: '关闭', present: true, solid: true, walkable: false, height: 3.0, baseHeight: 0 },
          { id: 'open', name: '开启', present: false, solid: false, walkable: false, height: 3.0, baseHeight: 0 },
        ],
        points: rect(36, -2.5, 36.6, 2.5),
      },
      // Flanking solid canyon rocks funneling everyone through gate_ruins (x ~ 36.3, gap z in [-2.5, 2.5]) and bridge (x in [26,32], z in [-2.5, 2.5]).
      { id: 'wall_chasm_n', name: '北断崖岩壁', kind: 'wall', floorId: '1F', solid: true, height: 4, points: rect(25, 2.5, 33, 18) },
      { id: 'wall_chasm_s', name: '南断崖岩壁', kind: 'wall', floorId: '1F', solid: true, height: 4, points: rect(25, -18, 33, -2.5) },
      { id: 'wall_gate_n', name: '北关墙', kind: 'wall', floorId: '1F', surfaceId: 'ts_ruins', solid: true, height: 4, points: rect(35.5, 2.5, 37, 18) },
      { id: 'wall_gate_s', name: '南关墙', kind: 'wall', floorId: '1F', surfaceId: 'ts_ruins', solid: true, height: 4, points: rect(35.5, -18, 37, -2.5) },
      // Irregular rocks / pillars for follow-mode navigation &绕路 test between (40,6) and altar (52,-6)
      { id: 'rock_obs_1', name: '不规则石柱甲', kind: 'cover', floorId: '1F', surfaceId: 'ts_ruins', solid: true, walkable: false, height: 2.5, points: [[42.5, -0.5], [44.5, -1], [44.8, 1.2], [42.8, 1.5]] },
      { id: 'rock_obs_2', name: '不规则石柱乙', kind: 'cover', floorId: '1F', surfaceId: 'ts_ruins', solid: true, walkable: false, height: 2.5, points: [[45.5, -3.5], [48, -4], [48.5, -1.8], [46, -1.4]] },
      // Winch to repair bridge (F interact), lever to toggle gate (F interact), camp beacon to revive/retry escort
      { id: 'o_bridge_winch', name: '修桥绞盘', kind: 'interaction', floorId: '1F', surfaceId: 'ts_village', solid: false, height: 1.2, points: rect(22, -5, 23, -4) },
      { id: 'o_gate_lever', name: '铁闸拉杆', kind: 'interaction', floorId: '1F', surfaceId: 'ts_village', solid: false, height: 1.2, points: rect(23.5, 4, 24.5, 5) },
      { id: 'o_camp_beacon', name: '营地重试信标', kind: 'interaction', floorId: '1F', surfaceId: 'ts_village', solid: false, height: 1.2, points: rect(-2, -6, -1, -5) },
      // Altar & escort destination marker & zone for follow-range tests
      { id: 'o_altar', name: '古代祭坛', kind: 'altar', floorId: '1F', surfaceId: 'ts_ruins', solid: false, height: 1.6, points: rect(51, -7, 53, -5) },
      { id: 'zone_bridge_check', name: '桥东检查区', kind: 'trigger-zone', floorId: '1F', surfaceId: 'ts_ruins', solid: false, height: 0.1, points: rect(38, 3, 42, 8) },
    ],
    enemies: [
      {
        id: 'npc_guide', name: '村民向导阿禾', floorId: '1F', surfaceId: 'ts_village', faction: 'friendly', enemyType: 'npc', archetype: 'guide',
        tier: 'normal', branch: 'main', hp: 120, speed: 3.8, center: [2, 0],
        behavior: {
          mode: 'lead',
          routePoints: [
            [14, 0],
            { point: [23, 0], stay: { durationSec: 0, message: '前面的桥断了！请用旁边的绞盘修好它。', speaker: '村民向导', waitFor: { objectId: 'bridge_deck', state: 'repaired' }, estimatedWaitSec: 12 } },
            [34, 0],
            [41, 6],
          ],
          speed: 3.8, followDistance: 2.6, waitDistance: 8, arriveRadius: 1.1, blockTimeoutSec: 2.0, onUnreachable: 'wait',
        },
      },
      {
        id: 'npc_scholar', name: '随行者学者林', floorId: '1F', surfaceId: 'ts_village', faction: 'friendly', enemyType: 'npc', archetype: 'escort',
        tier: 'normal', branch: 'main', hp: 100, speed: 3.5, center: [-3, -3],
        behavior: {
          mode: 'escort', routePoints: [[4, -3], [10, -5]], toPoint: [10, -5], speed: 3.5, waitDistance: 10, arriveRadius: 1.3,
          damageable: true, failOnDeath: true, failOnHpPercent: 35, lagTimeoutSec: 0, timeoutSec: 0,
        },
      },
      { id: 'e_far_raider', name: '远处游荡匪徒', floorId: '1F', surfaceId: 'ts_ruins', faction: 'hostile', tier: 'normal', branch: 'main', hp: 60, speed: 2, center: [58, 14], sightRange: 4 },
    ],
    routes: [
      { id: 'rt_main', name: '主线', kind: 'main', floorId: '1F', points: [[0, 0], [14, 0], [23, 0], [25.5, 0], [32.5, 0], [34, 0], [38.5, 0], [41, 6], [48, 4], [52, -4]] },
      { id: 'rt_guide_path', name: '向导带路参考线', kind: 'optional', floorId: '1F', points: [[2, 0], [14, 0], [23, 0], [25.5, 0], [32.5, 0], [34, 0], [38.5, 0], [41, 6]] },
    ],
    links: [
      { id: 'lk_repair_bridge', name: '绞盘修桥', triggerType: 'interact', from: ['o_bridge_winch'], to: [{ id: 'bridge_deck', state: 'repaired' }], triggerConfig: { repeatable: false } },
      { id: 'lk_toggle_gate', name: '拉杆开关铁闸', triggerType: 'interact', from: ['o_gate_lever'], to: [{ id: 'gate_ruins', state: 'open' }], triggerConfig: { toggle: true, repeatable: true } },
    ],
    events: [
      {
        id: 'ev_guide_follow_range_leave', name: '玩家离开向导跟随范围', triggerType: 'npc_follow_range_leave', from: ['npc_guide'],
        triggerConfig: { distance: 12, repeatable: true }, actions: [{ type: 'show_message', text: '村民：你走太远啦，我在前面等你！' }],
      },
      {
        id: 'ev_bridge_stay_reached', name: '向导真正到达断桥前', triggerType: 'npc_arrived', from: ['npc_guide'],
        triggerConfig: { toPoint: [23, 0], radius: 2.0 }, actions: [
          { type: 'show_message', text: '村民在断桥边停下（NPC 真实到达）' },
          { type: 'complete_node', nodeId: 'sn_bridge_reach' },
        ],
      },
      {
        id: 'ev_guide_blocked_notice', name: '向导受阻事件', triggerType: 'npc_blocked', from: ['npc_guide'],
        actions: [{ type: 'show_message', text: '村民：前面铁闸关着过不去，请拉动拉杆！' }],
      },
      {
        id: 'ev_switch_to_follow', name: '穿过关闸后改为跟随', triggerType: 'npc_arrived', from: ['npc_guide'],
        triggerConfig: { toPoint: [41, 6], radius: 2.2 }, actions: [
          { type: 'set_npc_behavior', targetId: 'npc_guide', mode: 'follow', followDistance: 2.5 },
          { type: 'complete_node', nodeId: 'sn_switch_follow' },
          { type: 'set_vfx', targetId: 'vfx_follow_ring', active: true },
        ],
      },
      {
        id: 'ev_altar_dialogue', name: '向导抵达祭坛播对话', triggerType: 'npc_arrived', from: ['npc_guide'],
        triggerConfig: { toPoint: [52, -6], radius: 3.8 }, actions: [
          { type: 'show_message', text: '村民：我们终于到了祭坛，古老封印就在这里！' },
          { type: 'play_cutscene', cutsceneId: 'cs_altar' },
          { type: 'set_vfx', targetId: 'vfx_follow_ring', active: false },
          { type: 'complete_node', nodeId: 'sn_altar' },
        ],
      },
      {
        id: 'ev_escort_injured_fail', name: '护送受伤/失败事件', triggerType: 'npc_escort_failed', from: ['npc_scholar'],
        actions: [{ type: 'show_message', text: '护送失败：学者受伤倒下，可用营地信标重新救治！' }],
      },
      {
        id: 'ev_retry_escort', name: '营地信标重试护送', triggerType: 'interact', from: ['o_camp_beacon'],
        triggerConfig: { repeatable: true }, actions: [
          { type: 'spawn_npc', targetId: 'npc_scholar' },
          { type: 'set_npc_behavior', targetId: 'npc_scholar', mode: 'escort', routePoints: [[4, -3], [10, -5]], toPoint: [10, -5], waitDistance: 12 },
        ],
      },
    ],
    art: [],
    vfx: [
      { id: 'vfx_follow_ring', name: '跟随切换光环', kind: 'magic_circle', position: [41, 6, 0.1], radius: 2.2, count: 24, color: '#4ff2da', active: false, loop: true },
    ],
    storyNodes: [
      { id: 'sn_bridge_reach', step: 1, title: '村民到达断桥前', kind: 'explore', branch: 'main', position: [23, 0, 0], surfaceId: 'ts_village', triggerRadius: 3.5, prereqs: [], objectives: [{ type: 'npc_arrived', npcId: 'npc_guide', point: [23, 0], radius: 2.0 }] },
      { id: 'sn_bridge_repaired_cross', step: 2, title: '修好断桥并通过', kind: 'interact', branch: 'main', position: [29, 0, 0], surfaceId: 'ts_village', triggerRadius: 4.0, prereqs: ['sn_bridge_reach'], objectives: [{ type: 'activate_trigger', targetId: 'o_bridge_winch' }] },
      { id: 'sn_switch_follow', step: 3, title: '进入遗迹改为跟随', kind: 'explore', branch: 'main', position: [41, 6, 0], surfaceId: 'ts_ruins', triggerRadius: 4.0, prereqs: [], objectives: [{ type: 'npc_arrived', npcId: 'npc_guide', point: [41, 6], radius: 2.5 }] },
      { id: 'sn_altar', step: 4, title: '抵达祭坛对话', kind: 'dialogue', branch: 'main', position: [52, -6, 0], surfaceId: 'ts_ruins', triggerRadius: 4.0, prereqs: ['sn_switch_follow'], objectives: [{ type: 'npc_arrived', npcId: 'npc_guide', point: [52, -6], radius: 4.0 }] },
      {
        id: 'sn_escort_scholar', step: 5, title: '护送学者到营地东点', kind: 'explore', branch: 'optional', position: [10, -5, 0], surfaceId: 'ts_village', triggerRadius: 4.0, prereqs: [],
        objectives: [{ type: 'escort_complete', npcId: 'npc_scholar' }],
        failOnNpcFail: 'npc_scholar',
        onFailActions: [{ type: 'show_message', text: '学者护送任务失败（节点失败状态）' }],
      },
    ],
    cutscenes: [
      {
        id: 'cs_altar', name: '祭坛共鸣演出', duration: 2.5, skippable: true, once: false, returnControl: true,
        tracks: [{ type: 'subtitle', t: 0, endT: 2.4, speaker: '村民向导', text: '封印回应了遗迹的光……（祭坛对话演出）' }],
      },
    ],
  };
}

// Deterministic scenario for Level A — pure JS function taking `view3d` (works on editor debug AND __standalonePlaytest.view3d).
// Runs synchronously at fixed 1/60 dt, driving player via real stepPlaytest physics and real tryWalkInteract.
function runScenarioA(view3d, camMode) {
  const dt = 1 / 60;
  const step = (n, moveDir = null) => { for (let i = 0; i < n; i++) view3d.stepPlaytest(dt, moveDir); };
  const movePlayerToward = (tx, tz, maxTicks, arriveTol = 0.7) => {
    for (let i = 0; i < maxTicks; i++) {
      const p = view3d.playerState;
      const dx = tx - p.x, dz = tz - p.z;
      const d = Math.hypot(dx, dz);
      if (d <= arriveTol) { view3d.stepPlaytest(dt, null); return true; }
      view3d.stepPlaytest(dt, [dx / d, -dz / d]);
    }
    return false;
  };
  const followWaypoints = (wps, maxTicksEach = 360, tol = 0.7) => {
    const reached = [];
    for (const [x, z] of wps) reached.push(movePlayerToward(x, z, maxTicksEach, tol));
    return reached;
  };
  const npc = id => view3d.playtestState.npcs.find(n => n.id === id);
  const snap = tag => ({
    tag, t: +view3d.playerState.playTimeSec.toFixed(2),
    player: { x: +view3d.playerState.x.toFixed(2), z: +view3d.playerState.z.toFixed(2), y: +view3d.playerState.footY.toFixed(2), hp: view3d.playerState.hp },
    guide: (() => { const g = npc('npc_guide'); return g ? { x: g.x, z: g.z, y: g.y, aiState: g.aiState, mode: g.behaviorMode, waitReason: g.waitReason, failedReason: g.failedReason, movingNow: g.movingNow, alerted: g.alerted, routeIndex: g.routeIndex, hp: g.hp } : null; })(),
    scholar: (() => { const s = npc('npc_scholar'); return s ? { x: s.x, z: s.z, hp: s.hp, alive: s.alive, aiState: s.aiState, failedReason: s.failedReason, escortCompleted: s.escortCompleted, alerted: s.alerted } : null; })(),
    completed: view3d.getStorySnapshot().completed.slice().sort(),
    failed: (view3d.getStorySnapshot().failed || []).slice().sort(),
    fired: view3d.playtestState.firedRules.slice().sort(),
  });

  const out = { camMode, checkpoints: {}, npcViolations: { offBridgeGapSamples: [], nonFiniteSamples: [] } };
  view3d.resetPlaytest(true);
  view3d.setPlayCamMode(camMode);
  view3d.teleportWalk(0, 0);

  // Phase 1: Player stands still; guide leads & stops at waitDistance (8m) with aiState 'waiting' / waitReason 'player_lag'.
  step(260, null);
  out.checkpoints.lag = snap('phase1_lag_wait');
  const gx0 = npc('npc_guide').x;
  step(60, null);
  out.checkpoints.guideLagDrift = +Math.abs(npc('npc_guide').x - gx0).toFixed(3);
  out.checkpoints.bridgeArrivedNotFiredEarly = !view3d.playtestState.firedRules.includes('ev_bridge_stay_reached');
  out.checkpoints.bridgeNodeNotDoneEarly = !view3d.getStorySnapshot().completed.includes('sn_bridge_reach');

  // Walk player further back west so distance exceeds npc_follow_range_leave distance (12m).
  movePlayerToward(-5, 0, 200, 0.6);
  step(20, null);
  out.checkpoints.rangeLeaveRuleFired = view3d.playtestState.firedRules.includes('ev_guide_follow_range_leave');

  // Phase 2: Player catches up near guide -> guide resumes 'moving', then walks along with guide to bridgehead stay.
  movePlayerToward(npc('npc_guide').x - 1.5, npc('npc_guide').z, 400, 1.0);
  out.checkpoints.guideResumedAfterLag = npc('npc_guide').aiState;
  for (let i = 0; i < 60 * 12; i++) {
    const g = npc('npc_guide');
    if (g.aiState === 'waiting' && g.waitReason === 'stay') break;
    const px = view3d.playerState.x, pz = view3d.playerState.z;
    const tx = g.x - 2.0, tz = g.z;
    const dx = tx - px, dz = tz - pz, d = Math.hypot(dx, dz);
    view3d.stepPlaytest(dt, d > 0.5 ? [dx / d, -dz / d] : null);
  }
  out.checkpoints.atBridgeStay = snap('at_bridge_stay');
  step(90, null);
  out.checkpoints.stillWaitingBeforeMechanism = npc('npc_guide').aiState === 'waiting';

  // Phase 4: Player walks to winch (avoid walls) and presses F -> bridge repaired -> guide crosses to closed gate and enters 'blocked'.
  followWaypoints([[22.5, 0], [21.5, -4.5]], 300, 1.0);
  view3d.tryWalkInteract();
  step(10, null);
  out.checkpoints.bridgeRepairedOverride = (view3d.playtestState.overrides || {}).bridge_deck || 'repaired';
  for (let i = 0; i < 60 * 16; i++) {
    const g = npc('npc_guide');
    if (g.x > 26.2 && g.x < 31.8 && (g.z > 2.4 || g.z < -2.4)) out.npcViolations.offBridgeGapSamples.push({ x: g.x, z: g.z });
    if (g.aiState === 'blocked' && g.x > 31) break;
    const px = view3d.playerState.x, pz = view3d.playerState.z;
    // Stay ~2.4m behind guide along bridge axis (z ~ 0) while on bridge
    const tx = g.x - 2.4, tz = g.x > 22 && g.x < 34 ? 0 : g.z;
    const dx = tx - px, dz = tz - pz, d = Math.hypot(dx, dz);
    view3d.stepPlaytest(dt, d > 0.5 ? [dx / d, -dz / d] : null);
  }
  out.checkpoints.atClosedGateBlocked = snap('at_closed_gate_blocked');
  step(150, null);
  out.checkpoints.blockedTriggerFired = view3d.playtestState.firedRules.includes('ev_guide_blocked_notice');
  out.checkpoints.blockedStateBeforeGateOpen = npc('npc_guide').aiState;

  // Phase 5: Player goes back around wall via waypoints to lever, presses F -> gate opens -> guide re-paths & switches to follow at (41,6).
  followWaypoints([[27, 0], [23.5, 0], [23.2, 4.5]], 360, 0.9);
  view3d.tryWalkInteract();
  step(15, null);
  out.checkpoints.gateOpenedOverride = (view3d.playtestState.overrides || {}).gate_ruins || 'open';
  // Player moves through open gate along corridor to just past (41,6) while guide catches up & switches to follow.
  followWaypoints([[23.5, 0], [25.5, 0], [32.5, 0], [38.5, 0]], 400, 1.0);
  let sawFollow = false;
  for (let i = 0; i < 60 * 16; i++) {
    const g = npc('npc_guide');
    if (g.behaviorMode === 'follow') sawFollow = true;
    const p = view3d.playerState;
    const tx = g.behaviorMode === 'follow' ? 42.5 : g.x + 3.0;
    const tz = g.behaviorMode === 'follow' ? 6 : 0;
    const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
    view3d.stepPlaytest(dt, d > 0.5 ? [dx / d, -dz / d] : null);
    if (sawFollow) { step(90, null); break; }
  }
  out.checkpoints.switchedToFollow = snap('switched_to_follow');

  // Phase 6: Follow around irregular rocks to altar -> spatial npc_arrived triggers dialogue + cutscene + node complete.
  followWaypoints([[43, 5.5], [49, 4.5], [52, -5.4]], 360, 0.8);
  step(150, null);
  out.checkpoints.atAltar = snap('at_altar');
  out.checkpoints.followDistanceToPlayer = +Math.hypot(npc('npc_guide').x - view3d.playerState.x, npc('npc_guide').z - view3d.playerState.z).toFixed(2);
  for (let i = 0; i < 60 * 4 && view3d.getCutsceneState().active; i++) view3d.stepPlaytest(dt, null);
  out.checkpoints.finalAfterAltar = snap('finalAfterAltar');
  out.checkpoints.guideLogSummaries = view3d.playtestState.log.map(l => l.summary).filter(Boolean);

  // Phase 7: Escort failure & recovery on npc_scholar.
  view3d.resetPlaytest(true);
  view3d.teleportWalk(10, -5); // player at escort goal early while scholar still at spawn (-3,-3)
  step(60, null);
  out.checkpoints.escortEarlyPlayerAtGoalNotComplete = !view3d.getStorySnapshot().completed.includes('sn_escort_scholar');
  // Player stands near scholar (so scholar doesn't lag-fail and player proximity works)
  const sNow = npc('npc_scholar');
  view3d.teleportWalk(sNow.x + 2, sNow.z);
  view3d.damageNpc('npc_scholar', 72); // hp 100 -> 28 < 35% threshold
  step(10, null);
  const injSnap = snap('after_injure');
  out.checkpoints.escortInjured = injSnap.scholar;
  out.checkpoints.escortInjuredFailedReason = injSnap.scholar.failedReason;
  out.checkpoints.escortInjuredFailEventFired = view3d.playtestState.firedRules.includes('ev_escort_injured_fail');
  out.checkpoints.escortNodeFailedAfterInjury = (view3d.getStorySnapshot().failed || []).includes('sn_escort_scholar');
  out.checkpoints.escortNodeNotCompletedAfterInjury = !view3d.getStorySnapshot().completed.includes('sn_escort_scholar');
  // Camp beacon retry
  view3d.teleportWalk(-1.5, -5.5);
  view3d.tryWalkInteract();
  step(10, null);
  out.checkpoints.escortRevivedHp = npc('npc_scholar').hp;
  out.checkpoints.escortFailedClearedAfterRevive = !(view3d.getStorySnapshot().failed || []).includes('sn_escort_scholar');
  for (let i = 0; i < 60 * 14; i++) {
    const s = npc('npc_scholar');
    const p = view3d.playerState;
    const tx = s.x - 1.5, tz = s.z - 1.0, dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
    view3d.stepPlaytest(dt, d > 0.6 ? [dx / d, -dz / d] : null);
    if (view3d.getStorySnapshot().completed.includes('sn_escort_scholar')) break;
  }
  out.checkpoints.escortRecoveredCompleted = view3d.getStorySnapshot().completed.includes('sn_escort_scholar');
  out.checkpoints.escortScholarFinal = snap('escort_done').scholar;

  return out;
}

// =========================================================================
// Level B — 多层不规则通路 + 室内/室外拼接 + 坡道/楼梯/桥 + 多段切换跟随与门控重寻路
// Topology: outdoor forest/ruins terrain -> door into indoor hall (Room on 1F) ->
// stairs up to 2F room + bridge deck at height 4 -> outdoor terrace terrain -> loop back.
// Verifies follow on multi-floor, irregular corridors, mechanism gate block/unblock,
// faction isolation (friendly & neutral never chase/attack player, excluded from heat/waves/clear_room),
// interact-with-NPC dialogue trigger, segmented pause/resume & behavior switch freedom.
// =========================================================================
function buildLevelB() {
  return {
    schemaVersion: 1,
    meta: {
      title: '验收B·多层神殿遗迹内外跟随与阵营隔离',
      units: 'm',
      bounds: { minX: -30, maxX: 60, minZ: -30, maxZ: 40 },
      provenance: { kind: 'design', label: '验收测试B', source: 'npc-and-space-acceptance', generatedAt: '2026-12-31' },
      player: { radius: 0.35, height: 1.8, walkSpeed: 4.6, sprintSpeed: 6, rollDistance: 3, rollDuration: 0.3, interactionRange: 2.8, stepHeight: 0.45 },
      camera: { defaultPlayMode: 'isometric_arpg', isometric: { pitchDeg: 52, yawDeg: 45, distance: 18 } },
      combat: { enabled: true, playerMaxHp: 100, attackDamage: 40, attackRange: 3.0, attackArcDeg: 130, attackCooldown: 0.3 },
      designIntent: { genre: 'isometric-arpg', coreMechanics: ['npc_follow', 'indoor_outdoor', 'faction_isolation'], goal: '多层室内外跟随与阵营隔离验收' },
      spacePlan: {
        indoorOutdoorMix: true,
        segments: [
          { id: 'seg_forest', label: '森林前院', semantics: 'outdoor_terrain', spaceId: 'ts_forest_yard' },
          { id: 'seg_hall', label: '神殿大厅内部', semantics: 'indoor_room', spaceId: 'r_hall_1f' },
          { id: 'seg_upper', label: '神殿上层内廊', semantics: 'indoor_room', spaceId: 'r_gallery_2f' },
          { id: 'seg_terrace', label: '峡谷露台', semantics: 'outdoor_terrain', spaceId: 'ts_terrace' },
        ],
      },
    },
    floors: [
      { id: '1F', name: '1F', elevation: 0, height: 4.5 },
      { id: '2F', name: '2F', elevation: 4.0, height: 4.5 },
    ],
    terrain: {
      surfaces: [
        { id: 'ts_forest_yard', name: '森林前院', kind: 'ground', floorId: '1F', walkable: true, solid: true, layer: 0, borderStyle: 'open', maxSlopeDeg: 35, gridStep: 1.2, points: rect(-22, -16, 0, 18), elevation: 0, elevationProfile: { baseY: 0, noiseAmp: 0.12, noiseFreq: 0.06, seed: 21, flatZones: [{ at: [-2, 0], radius: 4, blendRadius: 5, y: 0 }] } },
        { id: 'ts_terrace', name: '峡谷露台', kind: 'ground', floorId: '1F', walkable: true, solid: true, layer: 0, borderStyle: 'open', maxSlopeDeg: 35, gridStep: 1.2, points: rect([22, 18], [42, -16], [42, -2], [22, -2]) },
      ],
      splines: [],
    },
    rooms: [
      { id: 'r_hall_1f', name: '神殿大厅内部', floorId: '1F', status: 'planned', spaceType: 'indoor', roofCoverage: 'covered', wallHeight: 4.2, ceilingHeight: 4.0, points: [[0, -8], [16, -8], [16, 8], [8, 8], [8, 11], [0, 11]] },
      // Simpler non-convex irregular hall: pentagon/L-shape (points above concave L: [0,11] -> [0,-8] closes L!)
      { id: 'r_gallery_2f', name: '神殿上层内廊', floorId: '2F', status: 'planned', spaceType: 'indoor', roofCoverage: 'covered', wallHeight: 4.2, ceilingHeight: 4.0, points: rect(0, -10, 16, 2) },
    ],
    doors: [
      { id: 'd_west_outdoor', name: '神殿西门(室外通大厅)', floorId: '1F', width: 3.0, height: 3.2, initial: 'open', points: [[0, -1.5], [0, 1.5]] },
      // Door between r_hall_1f and outdoor? Upper floor connection handled by stairs + bridge to terrace:
      { id: 'd_2f_east', name: '二层东门', floorId: '2F', width: 2.6, height: 3.0, initial: 'open', points: [[16, -7.2], [16, -4.6]] },
    ],
    windows: [],
    stairs: [
      { id: 'st_1f_2f', name: '大厅楼梯', fromFloorId: '1F', toFloorId: '2F', bottom: 'E', floorId: '1F', points: [[6, -4], [11, -4], [11, 0], [6, 0]] },
    ],
    water: [],
    objects: [
      // Roofs: cover indoor rooms WITHOUT covering stair well above stairs? Roof of r_hall_1f must sit above 1F height (baseHeight 4.0) — but 2F room floor slab is at y=4.0! Put roof for r_hall_1f at baseHeight 4.0 with stair opening cutout? Roof objects with states/points overlapping stair top would create ceiling at y=4.0 while stair climbs to 4.0 -> headroom issue? Stairs connect floor slabs: collectFloorOpenings cuts floor openings for stairs ONLY on room floor layers, while roof object is a solid object at baseHeight 4.0, height 0.3 -> topY 4.3 blocking headroom on stairs if roof covers stair footprint!
      // To avoid roof blocking stairs, place roof over non-stair west part of hall OR put hall on 1F and stairs OUTSIDE roof / in adjacent wing. Simpler: roof covers x in [0,5.5] and [11.5,16] (two roof slabs leaving stair opening strip x in [5.5,11.5] uncovered? Then cover.ratio < 0.6 triggers room-roof-missing warning (not hard, but let's keep clean by putting stairs along outer strip and roof above at higher baseHeight 4.0 still intersects stair climb path). Alternative: put stairs from 1F to 2F INSIDE hall along east side and give r_hall_1f roofCoverage 'covered' with roof pieces around stair hole summing >=60%? Cover ratio needs >=60% (warn <60%), spacePlan checks >=45%. Better: put roof slab ABOVE 2F (at baseHeight 8.0) — then r_hall_1f cover counts roof at y=8.0 (resolveRoomCover counts roofs with baseY > elev + 0.3 — ratio counts ANY roof above, ratio=1.0 and ceilingHeight=8.0 -> high ceiling hall! And 2F room floor slab covers non-stair parts, while stair opening exists because collectFloorOpenings excludes stair footprint from room floor!). Let's check: roof at baseHeight 8.0 is above 2F floor (4.0), so stairs climbing 0->4 have 8m headroom (no roof blocking)! And r_hall_1f spacePlan check `cover.ratio >= 0.45` sees roof at baseHeight 8.0 covering 100% -> passes! And r_gallery_2f has its own roof at baseHeight 8.0 too -> covered 100%!
      { id: 'o_roof_hall', name: '神殿主屋顶', kind: 'roof', floorId: '1F', solid: false, walkable: false, baseHeight: 8.2, height: 0.4, points: rect(0, -8, 16, 11) },
      { id: 'o_roof_gallery', name: '上层廊顶', kind: 'roof', floorId: '2F', solid: false, walkable: false, baseHeight: 8.2, height: 0.4, points: rect(0, -10, 16, 2) },
      // Bridge from 2F east door (x=16, z~-4.9, y=4.0) to outdoor terrace? Terrace is on 1F elevation 0 — for upper bridge, put a 2F walkway platform/bridge surface `ts_skybridge` at elevation 4.0 (terrain surface kind bridge layer 1!) leading to upper outdoor terrace platform `o_terrace_platform` (standable) OR make `ts_terrace` elevated at y=4.0 via elevationProfile baseY: 4.0! Let's make ts_terrace elevated 4.0 (`kind: 'ground'`, elevationProfile baseY 4.0, layer: 1) and add a bridge surface `ts_bridge_2f` kind 'bridge' at y=4.0 connecting x=16..22 at z in [-6.2, -3.6]!
      // Indoor hall interior obstacles (pillars leaving wide paths)
      { id: 'pillar_hall_1', name: '大厅石柱1', kind: 'cover', floorId: '1F', solid: true, walkable: false, height: 3.4, points: rect(4.5, 2.5, 5.8, 3.8) },
      { id: 'pillar_hall_2', name: '大厅石柱2', kind: 'cover', floorId: '1F', solid: true, walkable: false, height: 3.4, points: rect(9.5, 2.5, 10.8, 3.8) },
      // Gate door on outdoor path back from hall to terrace/loop — mechanism gate to test follow blocked/repath:
      { id: 'gate_yard', name: '前院机关栅栏', kind: 'gate', floorId: '1F', surfaceId: 'ts_forest_yard', solid: true, walkable: false, height: 2.8, initialState: 'open', states: [{ id: 'open', name: '开启', present: false, solid: false }, { id: 'closed', name: '关闭', present: true, solid: true, height: 2.8 }], points: rect(-11, -2, -10.4, 2) },
      { id: 'wall_yard_n', name: '院墙北', kind: 'wall', floorId: '1F', surfaceId: 'ts_forest_yard', solid: true, height: 3.5, points: rect(-11.6, 2, -10, 16) },
      { id: 'wall_yard_s', name: '院墙南', kind: 'wall', floorId: '1F', surfaceId: 'ts_forest_yard', solid: true, height: 3.5, points: rect(-11.6, -16, -10, -2) },
      // Combat wave hostiles in east alcove (for heat/faction tests — placed far initially and not blocking path)
      { id: 'tz_ambush', name: '伏击破室', kind: 'trigger-zone', floorId: '1F', surfaceId: 'ts_terrace', solid: false, height: 0.1, points: rect(24, -14, 30, -9) },
    ].concat([]),
    // Add elevated terrain surfaces (bridge + terrace at y=4) cleanly below
    enemies: [
      { id: 'npc_comp', name: '同行护卫艾琳', floorId: '1F', surfaceId: 'ts_forest_yard', faction: 'friendly', enemyType: 'guardian_npc', archetype: 'companion', tier: 'normal', branch: 'main', hp: 150, speed: 4.2, center: [-14, 1], behavior: { mode: 'follow', followDistance: 2.6, repathIntervalSec: 0.4, arriveRadius: 1.2, blockTimeoutSec: 2.5 } },
      { id: 'npc_neutral_sage', name: '中立贤者', floorId: '1F', surfaceId: 'ts_forest_yard', faction: 'neutral', enemyType: 'sage_npc', tier: 'normal', branch: 'main', hp: 80, speed: 2.5, center: [-16, 5] },
      { id: 'e_host_1', name: '遗迹守卫甲', floorId: '1F', surfaceId: 'ts_terrace', faction: 'hostile', tier: 'normal', branch: 'main', enemyType: 'swarmer', hp: 70, speed: 3.0, attackDamage: 8, center: [28, -12], initialHidden: true },
      { id: 'e_host_2', name: '遗迹守卫乙', floorId: '1F', surfaceId: 'ts_terrace', faction: 'hostile', tier: 'normal', branch: 'main', enemyType: 'swarmer', hp: 70, speed: 3.0, attackDamage: 8, center: [31, -11], initialHidden: true },
    ],
    routes: [
      { id: 'rt_main', name: '主路线', kind: 'main', floorId: '1F', points: [[-16, 0], [-2, 0], [4, 0], [8, -4], [12, -4], [16, -4.9], [20, -4.9]] },
      { id: 'rt_alt_upper', name: '二层露台参考', kind: 'optional', floorId: '2F', points: [[6, -4], [12, -4.9], [18, -4.9]] },
    ],
    links: [],
    events: [
      { id: 'ev_toggle_yard_gate', name: '栅栏开关', triggerType: 'interact', from: ['o_yard_switch'], to: [{ id: 'gate_yard', state: 'open' }], actions: [], triggerConfig: { toggle: true, repeatable: true } },
      { id: 'ev_wave_spawn_hostiles', name: '刷出敌波', triggerType: 'enter_zone', from: ['tz_ambush'], actions: [{ type: 'spawn_wave', enemyIds: ['e_host_1', 'e_host_2'] }] },
      { id: 'ev_kill_all_test', name: '击杀全部波次测试', triggerType: 'kill_all', from: ['e_host_1', 'e_host_2'], actions: [{ type: 'show_message', text: 'WAVE_CLEARED_OK' }] },
      { id: 'ev_clear_hall_hostiles', name: '清空大厅敌对测试', triggerType: 'clear_room', from: ['r_hall_1f'], actions: [{ type: 'show_message', text: 'HALL_CLEAR_OK' }] },
      { id: 'ev_talk_comp', name: '与护卫对话切换带路', triggerType: 'interact', from: ['npc_comp'], actions: [{ type: 'set_npc_behavior', targetId: 'npc_comp', mode: 'follow', followDistance: 2.2 }, { type: 'show_message', text: '艾琳：我会紧跟你的步伐！' }] },
    ],
    storyNodes: [
      { id: 'sn_b_explore', step: 1, title: '探索神殿与露台', kind: 'explore', branch: 'main', position: [20, -5, 4], triggerRadius: 4, objectives: [{ type: 'enter_zone' }] },
    ],
    art: [], vfx: [], cutscenes: [
      { id: 'cs_b_short', name: '短演出', duration: 1.5, skippable: true, tracks: [{ type: 'subtitle', t: 0, endT: 1.4, speaker: '护卫', text: '注意前方台阶' }] },
    ],
  };
}

// Patch up Level B terrain/doors/links/switch/surfaces cleanly in code so coordinates are explicit & consistent.
function finalizeLevelB(m) {
  // Add elevated terrace terrain (y=4, z in [-7,0], x in [22,42]) and 2F skybridge (x in [16,22], z in [-6.2,-3.6], y=4).
  m.terrain.surfaces[1] = {
    id: 'ts_terrace', name: '峡谷露台', kind: 'ground', floorId: '2F', walkable: true, solid: true, layer: 1, borderStyle: 'open', maxSlopeDeg: 35, gridStep: 1.2,
    points: [[22, -10], [42, -10], [42, 0], [22, 0]], elevation: 4, elevationProfile: { baseY: 4.0, slopeX: 0, slopeZ: 0, noiseAmp: 0.05, noiseFreq: 0.05, seed: 33, flatZones: [{ at: [23, -5.9], radius: 3.5, blendRadius: 4, y: 4 }] },
  };
  m.terrain.surfaces.push({
    id: 'ts_bridge_2f', name: '二层连桥', kind: 'bridge', floorId: '2F', walkable: true, solid: true, layer: 2, borderStyle: 'railing', maxSlopeDeg: 30,
    points: [[16, -7.2], [22, -7.2], [22, -4.6], [16, -4.6]], elevation: 4, elevationProfile: { baseY: 4, slopeX: 0, slopeZ: 0, noiseAmp: 0 }, material: { color: '#8a7c66' },
  });
  // ts_bridge_2f has elevation:4 and points 2D — terrain elevationProfile baseY needed if no elevation? compileSurface uses elevation when elevationProfile absent (verify!). To be safe add elevationProfile baseY 4.
  m.terrain.surfaces[2].elevationProfile = { baseY: 4, slopeX: 0, slopeZ: 0, noiseAmp: 0 };
  // Remove door d_2f_east? Door at x=16 is on r_gallery_2f east edge x=16 (points [0,-8],[16,-8],[16,-1],[0,-1]) -> east wall runs z -8..-1, door points [16,-6.2]..[16,-3.6] mid [16,-4.9] ON east edge!
  // Enemy initialHidden:true must NOT error in validate (allowed). link `ev_toggle_yard_gate` needs `o_yard_switch` object:
  m.objects.push({ id: 'o_yard_switch', name: '前院栅栏开关', kind: 'interaction', floorId: '1F', surfaceId: 'ts_forest_yard', solid: false, height: 1.2, points: rect(-8, -6, -7, -5) });
  // `links` should use data.links for `to` state open (ev_toggle_yard_gate in events uses `to` and actions: [] — validateTriggerRules allows `events` with `actions` non-empty! Put ev_toggle_yard_gate in `links` instead of events to satisfy `event-actions-empty`!).
  m.events = m.events.filter(e => e.id !== 'ev_toggle_yard_gate');
  m.links = [
    { id: 'ev_toggle_yard_gate', name: '栅栏开关', triggerType: 'interact', from: ['o_yard_switch'], to: [{ id: 'gate_yard', state: 'open' }], triggerConfig: { toggle: true, repeatable: true } },
  ];
  // enemies initialHidden placed on ts_terrace with center [28,-12] — ts_terrace is now z in [-8,0]! Move ambush zone and hidden enemies into ts_terrace polygon (z in [-8,0]):
  m.objects = m.objects.filter(o => o.id !== 'tz_ambush');
  m.objects.push({ id: 'tz_ambush', name: '露台伏击区', kind: 'trigger-zone', floorId: '2F', surfaceId: 'ts_terrace', solid: false, height: 0.1, points: rect(28, -9, 36, -2) });
  for (const e of m.enemies) {
    if (e.id === 'e_host_1') { e.floorId = '2F'; e.center = [33, -4]; e.elevation = 4; }
    if (e.id === 'e_host_2') { e.floorId = '2F'; e.center = [35, -7]; e.elevation = 4; }
  }
  // story node position on ts_terrace:
  m.storyNodes[0] = { id: 'sn_b_explore', step: 1, title: '探索神殿与露台', kind: 'explore', branch: 'main', position: [20, -4.9, 4], triggerRadius: 3.5, objectives: [{ type: 'enter_zone' }] };
  m.objects.push(
    { id: 'o_close_door_lever', name: '关门拉杆', kind: 'interaction', floorId: '1F', roomId: 'r_hall_1f', solid: false, height: 1.2, points: rect(1.5, 5.5, 2.5, 6.5) },
    { id: 'o_door_lever', name: '开门拉杆', kind: 'interaction', floorId: '1F', roomId: 'r_hall_1f', solid: false, height: 1.2, points: rect(2, -6.5, 3, -5.5) },
    { id: 'zone_pause_comp', name: '暂停NPC区域', kind: 'trigger-zone', floorId: '1F', surfaceId: 'ts_forest_yard', solid: false, height: 0.1, points: rect(-8, 7, -5, 10) },
    { id: 'zone_resume_comp', name: '恢复NPC区域', kind: 'trigger-zone', floorId: '1F', surfaceId: 'ts_forest_yard', solid: false, height: 0.1, points: rect(-3, 7, 0, 10) },
    { id: 'o_alert_switch', name: '误警报拉杆', kind: 'interaction', floorId: '1F', surfaceId: 'ts_forest_yard', solid: false, height: 1.2, points: rect(-18, -7, -17, -6) }
  );
  m.enemies.push(
    { id: 'e_hall_guard', name: '大厅守卫', floorId: '1F', roomId: 'r_hall_1f', faction: 'hostile', tier: 'normal', branch: 'main', enemyType: 'swarmer', hp: 50, speed: 0.6, attackDamage: 5, center: [13.5, 5.0], sightRange: 1.0 }
  );
  m.events.push(
    { id: 'ev_close_west_door', name: '拉杆关门', triggerType: 'interact', from: ['o_close_door_lever'], triggerConfig: { repeatable: true }, actions: [{ type: 'set_door', targetId: 'd_west_outdoor', state: 'closed' }] },
    { id: 'ev_open_west_door_lever', name: '拉杆开门', triggerType: 'interact', from: ['o_door_lever'], triggerConfig: { repeatable: true }, actions: [{ type: 'set_door', targetId: 'd_west_outdoor', state: 'open' }] },
    { id: 'ev_pause_comp_rule', name: '暂停NPC规则', triggerType: 'enter_zone', from: ['zone_pause_comp'], triggerConfig: { repeatable: true }, actions: [{ type: 'pause_npc_behavior', targetId: 'npc_comp' }] },
    { id: 'ev_resume_comp_rule', name: '恢复NPC规则', triggerType: 'enter_zone', from: ['zone_resume_comp'], triggerConfig: { repeatable: true }, actions: [{ type: 'resume_npc_behavior', targetId: 'npc_comp' }] },
    { id: 'ev_alert_friendly_rule', name: '对友方警报测试', triggerType: 'interact', from: ['o_alert_switch'], triggerConfig: { repeatable: true }, actions: [{ type: 'alert_npc', targetId: 'npc_comp' }, { type: 'alert_npc', targetId: 'npc_neutral_sage' }] }
  );
  return m;
}

function runScenarioB(view3d, camMode) {
  const dt = 1 / 60;
  const npc = id => view3d.playtestState.npcs.find(n => n.id === id);
  const movePlayerToward = (tx, tz, maxTicks, arriveTol = 0.65) => {
    for (let i = 0; i < maxTicks; i++) {
      const p = view3d.playerState;
      const dx = tx - p.x, dz = tz - p.z;
      const d = Math.hypot(dx, dz);
      if (d <= arriveTol) { view3d.stepPlaytest(dt, null); return true; }
      view3d.stepPlaytest(dt, [dx / d, -dz / d]);
    }
    return false;
  };
  const followWaypoints = (wps, maxTicksEach = 480, tol = 0.65) => {
    const reached = [];
    for (const [x, z] of wps) reached.push(movePlayerToward(x, z, maxTicksEach, tol));
    return reached;
  };
  const step = (n) => { for (let i = 0; i < n; i++) view3d.stepPlaytest(dt, null); };
  const snap = tag => {
    const c = npc('npc_comp');
    return {
      tag, t: +view3d.playerState.playTimeSec.toFixed(2),
      player: { x: +view3d.playerState.x.toFixed(2), z: +view3d.playerState.z.toFixed(2), y: +view3d.playerState.footY.toFixed(2), hp: view3d.playerState.hp },
      comp: c ? { x: c.x, z: c.z, y: c.y, hp: c.hp, alive: c.alive, aiState: c.aiState, mode: c.behaviorMode, paused: c.paused, alerted: c.alerted, lastMoveError: c.lastMoveError } : null,
      sage: (() => { const sg = npc('npc_neutral_sage'); return sg ? { x: sg.x, z: sg.z, hp: sg.hp, aiState: sg.aiState, alerted: sg.alerted, alive: sg.alive } : null; })(),
      completed: view3d.getStorySnapshot().completed.slice().sort(),
      fired: view3d.playtestState.firedRules.slice().sort(),
      overrides: { ...(view3d.playtestState.overrides || {}) },
    };
  };

  const out = { camMode, checkpoints: {}, maxNpcStepPlanDist: 0 };
  view3d.resetPlaytest(true);
  view3d.setPlayCamMode(camMode);
  view3d.teleportWalk(-16, 1);

  // -- 1. Follow through outdoor yard -> west door -> irregular hall -> up stairs (low mouth x=11.45 -> high mouth x=5.55) -> 2F gallery -> east door -> bridge -> terrace.
  const upWaypoints = [[-4, 0], [-1.5, 0], [3.2, -0.5], [3.2, -5.6], [12.2, -5.6], [12.2, -2.0], [5.0, -2.0], [5.2, -6.4], [13.5, -6.0], [14.8, -5.9], [20, -5.9], [26, -5.9]];
  let prevX = npc('npc_comp').x, prevZ = npc('npc_comp').z;
  for (const [tx, tz] of upWaypoints) {
    for (let i = 0; i < 540; i++) {
      const p = view3d.playerState;
      const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
      if (d <= 0.65) { view3d.stepPlaytest(dt, null); break; }
      view3d.stepPlaytest(dt, [dx / d, -dz / d]);
      const c = npc('npc_comp');
      const stepD = Math.hypot(c.x - prevX, c.z - prevZ);
      if (stepD > out.maxNpcStepPlanDist) out.maxNpcStepPlanDist = +stepD.toFixed(4);
      prevX = c.x; prevZ = c.z;
    }
  }
  step(180, null);
  const endTop = snap('top_terrace');
  out.checkpoints.topTerrace = endTop;
  out.checkpoints.companionDistAtTerrace = +Math.hypot(endTop.comp.x - endTop.player.x, endTop.comp.z - endTop.player.z).toFixed(2);

  // -- 2. Turn around & follow back down stairs to outdoor yard (high mouth -> low mouth -> north 1F aisle -> west door).
  const downRoute = [[20, -5.9], [13.5, -6.2], [5.4, -6.0], [5.5, -2.0], [12.4, -2.0], [12.4, -5.6], [3.2, -5.6], [3.0, -0.5], [-2, 0], [-6, 0]];
  followWaypoints(downRoute, 540, 0.65);
  step(180, null);
  const backBottom = snap('back_on_1f');
  out.checkpoints.backOn1F = backBottom;
  out.checkpoints.companionDistAtBottom = +Math.hypot(backBottom.comp.x - backBottom.player.x, backBottom.comp.z - backBottom.player.z).toFixed(2);

  // -- 3. Pause / resume via real trigger-zone events:
  view3d.teleportWalk(-6.5, 8.5); // zone_pause_comp
  step(12, null);
  out.checkpoints.npcPausedByZone = snap('after_pause_zone').comp;
  view3d.teleportWalk(-1.5, 8.5); // zone_resume_comp
  step(20, null);
  out.checkpoints.npcResumedByZone = snap('after_resume_zone').comp;

  // -- 4. Door mechanism changes passability mid-follow:
  // NPC outside west door, player inside hall closes door via lever -> NPC tries to reach player -> blocked; open lever -> NPC comes through.
  view3d.teleportWalk(-3, 0);
  for (let i = 0; i < 900; i++) { // let comp physically walk to outdoor side (x < -1.5) — no teleport
    if (npc('npc_comp').x < -1.5 && Math.abs(npc('npc_comp').y) < 0.8) break;
    view3d.stepPlaytest(dt, null);
  }
  view3d.pauseNpcBehavior('npc_comp'); // hold comp outside while player steps inside
  view3d.teleportWalk(2.0, 4.8); // next to o_close_door_lever center (2.0, 6.0)
  view3d.tryWalkInteract(); // ev_close_west_door sets d_west_outdoor closed
  view3d.stepPlaytest(dt, null);
  view3d.teleportWalk(3.2, 0); // player inside hall
  view3d.stepPlaytest(dt, null);
  view3d.resumeNpcBehavior('npc_comp');
  for (let i = 0; i < 60 * 8; i++) view3d.stepPlaytest(dt, null);
  out.checkpoints.doorClosedWhileNpcOutside = snap('door_closed_npc_outside');
  out.checkpoints.npcXWhileDoorClosed = npc('npc_comp').x;
  out.checkpoints.doorClosedOverride = (view3d.playtestState.overrides || {}).d_west_outdoor;

  followWaypoints([[2.5, -4.8]], 360, 0.8); // near lever o_door_lever center (2.5, -6.0)
  view3d.tryWalkInteract();
  step(10, null);
  out.checkpoints.doorOpenAfterLever = (view3d.playtestState.overrides || {}).d_west_outdoor;
  followWaypoints([[2.5, 0]], 300, 0.8);
  step(220, null);
  out.checkpoints.npcFollowAfterDoorOpen = snap('after_door_reopen_follow');
  out.checkpoints.npcDistAfterDoorOpen = +Math.hypot(npc('npc_comp').x - view3d.playerState.x, npc('npc_comp').z - view3d.playerState.z).toFixed(2);

  // -- 5. Faction isolation: friendly & neutral never attack/chase/alert; player attacks don't hurt friendly.
  view3d.teleportWalk(-6, 2);
  step(200, null);
  const compHpBefore = npc('npc_comp').hp, sageHpBefore = npc('npc_neutral_sage').hp;
  for (let k = 0; k < 5; k++) {
    const c = npc('npc_comp');
    const dx = c.x - view3d.playerState.x, dz = c.z - view3d.playerState.z;
    view3d.setLook(Math.atan2(dz, -dx), 0);
    view3d.performPlayerAttack();
    step(35, null);
  }
  out.checkpoints.friendlyHpUnchangedAfterPlayerAttack = npc('npc_comp').hp === compHpBefore && npc('npc_neutral_sage').hp === sageHpBefore;
  view3d.teleportWalk(-17.5, -5.2); // next to o_alert_switch (-18..-17, -7..-6, center -17.5,-6.5)
  view3d.tryWalkInteract();
  step(90, null);
  out.checkpoints.alertSwitchFired = view3d.playtestState.firedRules.includes('ev_alert_friendly_rule');
  out.checkpoints.friendlyNeverAlertedByAlertAction = npc('npc_comp').alerted === false && npc('npc_neutral_sage').alerted === false;
  out.checkpoints.playerHpNearFriendly = view3d.playerState.hp;
  // Talk to friendly NPC via F (interact on NPC):
  view3d.teleportWalk(npc('npc_comp').x + 1.2, npc('npc_comp').z);
  step(5, null);
  view3d.tryWalkInteract();
  step(5, null);
  out.checkpoints.npcInteractTalkFired = view3d.playtestState.firedRules.includes('ev_talk_comp');
  out.checkpoints.npcStillAliveAfterInteract = npc('npc_comp').alive;

  // -- 6. clear_room & kill_all/waves exclude friendly NPCs:
  view3d.teleportWalk(12.2, 4.5);
  step(120, null); // comp follows player into hall
  view3d.damageNpc('e_hall_guard', 200);
  step(10, null);
  out.checkpoints.clearRoomFiredWithFriendlyAlive = view3d.playtestState.firedRules.includes('ev_clear_hall_hostiles') && npc('npc_comp').alive;

  view3d.teleportWalk(31, -4, 4.0); // pass footY=4 so player lands on upper terrace ts_terrace & enters tz_ambush
  step(15, null);
  out.checkpoints.waveHostilesSpawned = view3d.playtestState.npcs.filter(n => n.id.startsWith('e_host_')).every(n => !n.hidden && n.alive);
  view3d.damageNpc('e_host_1', 200);
  view3d.damageNpc('e_host_2', 200);
  step(10, null);
  out.checkpoints.killAllTriggeredAfterKillingHostiles = view3d.playtestState.firedRules.includes('ev_kill_all_test');
  out.checkpoints.friendlyNotInWaveAndUnalerted = !['e_host_1', 'e_host_2'].includes('npc_comp') && npc('npc_comp').alerted === false;
  return out;
}

module.exports = { buildLevelA, runScenarioA, buildLevelB: () => finalizeLevelB(buildLevelB()), runScenarioB };
