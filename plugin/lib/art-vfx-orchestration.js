/* Level Workbench — Procedural Art & VFX Active Orchestration Director (v2.1.3 worker pack).
   Pure declarative planner/composer + completeness analyzer for art[], vfx[], cutscenes[] and event bindings.
   Appended to lib/core.js in integration; depends on root.Workbench* lazily at call time only. */
(root => {
  'use strict';

  const CATEGORIES = {
    space_atmosphere: { label: '空间氛围', short: '氛围' },
    gameplay_feedback: { label: '玩法反馈', short: '反馈' },
    story_performance: { label: '剧情表现', short: '剧情' },
    visual_guidance: { label: '视觉引导', short: '引导' },
  };
  const CATEGORY_KEYS = Object.keys(CATEGORIES);

  const QUIET_RE = /(无战斗|无敌人|纯探索|安静|宁静|喘息|漫步|散步|观景|观光|休整|自由探索|放松|疗愈|peaceful|quiet|no\s*combat|pure\s*exploration|exploration[-\s]only|breather|scenic)/i;
  const GAMEPLAY_IMPORTANT_RE = /(机关|开关|拉杆|启动|解锁|封印|开门|闸门|首领|boss|陷阱|伏击|战斗|击败|唤醒|激活|祭坛启动|施法|关键道具|宝物|宝箱|阶段转换|切换状态|unlock|activate|mechanism|switch|lever|boss|ambush|trap)/i;
  const STORY_RE = /(封印|解除|解封|施法|法术|魔法|咏唱|关键道具|圣物|神器|圣剑|剧情|对话|回忆|献祭|召唤|降临|现身|苏醒|环境变化|崩塌|坠落|净化|黑化|逃脱|结界|story|ritual|spell|seal|relic|cinematic)/i;
  const GUIDANCE_RE = /(入口|出口|目的地|远景地标|地标|路标|方向引导|视觉引导|引导光|光柱|信标|灯塔|航线|指向|撤离点|传送门位置|landmark|beacon|guidance|guide\s*light)/i;
  const ATMOS_RE = /(雾|薄雾|迷雾|浓雾|飘落|飞雪|落雪|雪|雨|落叶|余烬|火星|萤火|孢子|孢尘|尘埃|光束|光柱|发光|荧光|氛围|遗迹|森林|密林|洞窟|洞穴|深海|荒原|fog|mist|embers|spores|dust|atmosphere|ruins)/i;
  const DAMAGE_HINT_RE = /(陷阱|伤害区|落石|火柱|毒圈|地刺|陨石|法术轰炸|攻击预警|预警圈|aoe)/i;

  const AV_ONLY_ACTIONS = new Set(['set_vfx', 'set_art_visible', 'play_cutscene', 'show_message', 'set_camera_mode']);
  const GAMEPLAY_EFFECT_ACTIONS = new Set([
    'set_door', 'set_object_state', 'move_npc', 'alert_npc', 'spawn_npc', 'teleport_player',
    'complete_node', 'unlock_node', 'spawn_wave', 'damage_area', 'set_npc_behavior',
    'start_npc_behavior', 'pause_npc_behavior', 'resume_npc_behavior', 'damage_npc',
  ]);

  const VFX_KIND_LABELS = {
    magic_circle: '旋转符文法阵 (magic_circle)',
    ring_wave: '扩散冲击环波 (ring_wave)',
    beam_trail: '高空光束/光柱 (beam_trail)',
    fog_patch: '地面薄雾团 (fog_patch)',
    particles: '漂浮粒子 (particles)',
    embers: '余烬/萤火微粒 (embers)',
    aura: '持续能量光环 (aura)',
    telegraph: '预警区域特效 (telegraph)',
    slash_arc: '刀光弧线 (slash_arc)',
  };
  const ART_KIND_LABELS = {
    altar: '祭坛/石台 (altar)',
    crystal: '发光晶簇 (crystal)',
    ruin: '遗迹石柱 (ruin)',
    arch: '石门拱架 (arch)',
    statue: '雕像 (statue)',
    brazier: '火盆 (brazier)',
    tree: '树木 (tree)',
    foliage: '植被 (foliage)',
    prop: '道具摆件 (prop)',
    rock: '岩石 (rock)',
    custom_composite: '组合构件 (custom_composite)',
  };

  function deepClone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
  function num(v, fallback = 0) { const n = Number(v); return Number.isFinite(n) ? n : fallback; }
  function round2(v) { return Math.round(num(v, 0) * 100) / 100; }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function asArr(v) { return Array.isArray(v) ? v : []; }

  function hashStr(str) {
    let h = 2166136261 >>> 0;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h.toString(36);
  }

  function cleanIdPart(s, maxLen = 32) {
    let out = String(s || 'x').replace(/[^A-Za-z0-9_]/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '');
    if (!out) out = 'x';
    if (!/^[A-Za-z0-9]/.test(out)) out = 's_' + out;
    return out.slice(0, maxLen);
  }

  function uniqueId(base, usedSet) {
    let id = base;
    let k = 2;
    while (usedSet.has(id)) { id = `${base}_${k++}`; }
    usedSet.add(id);
    return id;
  }

  function getLimits() {
    const L = root.WorkbenchNextGen?.ART_BUDGET_LIMITS || {};
    return {
      maxArtItems: num(L.maxArtItems, 180),
      maxComponentsPerArt: num(L.maxComponentsPerArt, 32),
      maxScatterInstances: num(L.maxScatterInstances, 400),
      maxTotalScatterInstances: num(L.maxTotalScatterInstances, 1600),
      maxVfxItems: num(L.maxVfxItems, 80),
      maxParticlesPerVfx: num(L.maxParticlesPerVfx, 300),
      maxTotalParticles: num(L.maxTotalParticles, 2400),
    };
  }

  function pointInPolyLocal(pt, poly) {
    if (root.WorkbenchGeometry?.pointInPolygon) {
      try { return root.WorkbenchGeometry.pointInPolygon(pt, poly); } catch (_) {}
    }
    if (!Array.isArray(poly) || poly.length < 3) return false;
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = num(poly[i]?.[0]), zi = num(poly[i]?.[1]);
      const xj = num(poly[j]?.[0]), zj = num(poly[j]?.[1]);
      if (((zi > pt[1]) !== (zj > pt[1])) && (pt[0] < ((xj - xi) * (pt[1] - zi)) / ((zj - zi) || 1e-9) + xi)) inside = !inside;
    }
    return inside;
  }

  function polygonCenter(pts) {
    const list = asArr(pts).filter(p => Array.isArray(p) && p.length >= 2);
    if (!list.length) return [0, 0];
    return [list.reduce((s, p) => s + num(p[0]), 0) / list.length, list.reduce((s, p) => s + num(p[1]), 0) / list.length];
  }

  function groundYAt(map, x, z, hintY = 0, compiled = null) {
    const T = root.WorkbenchTerrain;
    if (T?.sampleSurfaceAt && asArr(map?.terrain?.surfaces).length) {
      try {
        const opts = { allowDrop: true, stepHeight: 1.0 };
        if (compiled) opts.compiled = compiled;
        const hit = T.sampleSurfaceAt(map, x, z, num(hintY, 0), opts);
        if (hit && Number.isFinite(hit.y) && hit.walkable !== false) return round2(hit.y);
      } catch (_) {}
    }
    const room = asArr(map?.rooms).find(r => Array.isArray(r.points) && pointInPolyLocal([x, z], r.points));
    if (room) {
      const floor = asArr(map?.floors).find(f => f.id === room.floorId);
      if (Number.isFinite(num(floor?.elevation, NaN))) return round2(num(floor.elevation));
    }
    return round2(num(hintY, 0));
  }

  function buildMaps(map) {
    const byId = new Map();
    const selectable = new Set();
    const groups = [
      ['rooms', 'room', true], ['objects', 'object', true], ['enemies', 'enemy', true],
      ['doors', 'door', true], ['windows', 'window', true], ['routes', 'route', true],
      ['stairs', 'stairs', true], ['water', 'water', true], ['links', 'link', true],
      ['events', 'event', true],
    ];
    for (const [key, type, sel] of groups) {
      for (const e of asArr(map?.[key])) {
        if (!e?.id) continue;
        if (!byId.has(e.id)) byId.set(e.id, { ent: e, type });
        if (sel) selectable.add(e.id);
      }
    }
    for (const s of asArr(map?.terrain?.surfaces)) {
      if (s?.id && !byId.has(s.id)) byId.set(s.id, { ent: s, type: 'terrain' });
      if (s?.id) selectable.add(s.id);
    }
    const nodes = asArr(map?.storyNodes);
    const cutscenes = asArr(map?.cutscenes);
    for (const n of nodes) if (n?.id && !byId.has(n.id)) byId.set(n.id, { ent: n, type: 'storyNode' });
    for (const c of cutscenes) if (c?.id && !byId.has(c.id)) byId.set(c.id, { ent: c, type: 'cutscene' });
    return { byId, selectable, nodes, cutscenes };
  }

  function entityPlanPos(map, ent, compiled = null) {
    if (!ent) return null;
    let x, z, y;
    if (Array.isArray(ent.center) && ent.center.length >= 2) { [x, z] = ent.center; y = ent.center[2]; }
    else if (Array.isArray(ent.position) && ent.position.length >= 2) { [x, z] = ent.position; y = ent.position[2]; }
    else if (Array.isArray(ent.points) && ent.points.length) {
      if (ent._kindDoor || (ent.points.length === 2 && ent.initial)) {
        x = (num(ent.points[0][0]) + num(ent.points[1][0])) / 2;
        z = (num(ent.points[0][1]) + num(ent.points[1][1])) / 2;
      } else [x, z] = polygonCenter(ent.points);
      y = ent.baseHeight ?? ent.elevation;
    } else return null;
    if (!Number.isFinite(Number(x)) || !Number.isFinite(Number(z))) return null;
    const gy = y !== undefined && Number.isFinite(Number(y)) ? num(y) : groundYAt(map, num(x), num(z), 0, compiled);
    return [round2(x), round2(z), round2(gy)];
  }

  function getArtCountEstimate(v) {
    const kind = v?.kind || 'particles';
    const defaultCount = kind === 'fog_patch' ? 40 : (['particles', 'embers', 'aura'].includes(kind) ? 48 : (kind === 'magic_circle' ? 48 : 0));
    return Math.max(0, Math.min(300, Math.round(num(v?.count, defaultCount))));
  }

  function hasGameplayActions(actions) {
    return asArr(actions).some(a => a && GAMEPLAY_EFFECT_ACTIONS.has(a.type));
  }

  function hasVisualTriggerAction(actions) {
    return asArr(actions).some(a => a && (
      a.type === 'play_cutscene' || a.type === 'damage_area' ||
      (a.type === 'set_vfx' && a.active !== false) ||
      (a.type === 'set_art_visible' && a.visible !== false)
    ));
  }

  // Collect every declared action list in the map with human-readable provenance.
  function collectActionContexts(map, maps, compiled) {
    const contexts = [];
    const nodeById = new Map(maps.nodes.map(n => [n.id, n]));
    const csById = new Map(maps.cutscenes.map(c => [c.id, c]));

    const addCtx = (ctx) => {
      ctx.actions = asArr(ctx.actions).filter(a => a && typeof a.type === 'string');
      if (!ctx.actions.length && !ctx.cutsceneId) return;
      contexts.push(ctx);
    };

    for (const [coll, origin] of [['events', 'event'], ['links', 'link']]) {
      asArr(map[coll]).forEach((r, idx) => {
        if (!r || typeof r !== 'object') return;
        const srcIds = asArr(r.from);
        const firstPos = srcIds.map(id => entityPlanPos(map, maps.byId.get(id)?.ent, compiled)).find(Boolean) || null;
        const triggerType = r.triggerType || (root.WorkbenchGeometry?.inferTriggerType ? root.WorkbenchGeometry.inferTriggerType(r, map) : 'interact');
        addCtx({
          origin, rule: r, ruleId: r.id || `${coll}[${idx}]`, triggerType,
          sourceIds: srcIds, actions: r.actions, targetsTo: asArr(r.to), pos: firstPos,
        });
      });
    }

    for (const n of maps.nodes) {
      if (!n) continue;
      const pos = entityPlanPos(map, n, compiled) || [0, 0, 0];
      if (asArr(n.onEnterActions).length) {
        addCtx({
          origin: 'node_enter', ruleId: null, nodeId: n.id, triggerType: 'story_node_enter',
          sourceIds: [n.id], actions: n.onEnterActions, pos, nodeTitle: n.title || n.id,
        });
      }
      if (asArr(n.onCompleteActions).length) {
        addCtx({
          origin: 'node_complete', ruleId: null, nodeId: n.id, triggerType: 'story_node_complete',
          sourceIds: [n.id], actions: n.onCompleteActions, pos, nodeTitle: n.title || n.id,
        });
      }
      // Explicit node-triggered rules (node_enter / node_complete from this node) are also local.
      for (const r of asArr(map.events)) {
        if (!r || !['node_enter', 'node_complete'].includes(r.triggerType) || !asArr(r.from).includes(n.id)) continue;
        const already = contexts.some(c => c.rule === r);
        if (!already) addCtx({
          origin: r.triggerType === 'node_enter' ? 'node_enter_rule' : 'node_complete_rule',
          rule: r, ruleId: r.id, nodeId: n.id, triggerType: r.triggerType,
          sourceIds: asArr(r.from), actions: r.actions, pos,
        });
      }
    }

    // NPC behavior waypoints / stay actions and cutscene ids.
    for (const en of asArr(map.enemies)) {
      if (!en || !en.behavior || typeof en.behavior !== 'object') continue;
      const seen = new Set();
      const walk = (obj, depth) => {
        if (!obj || typeof obj !== 'object' || depth > 5 || seen.has(obj)) return;
        seen.add(obj);
        const stay = obj.stay && typeof obj.stay === 'object' ? obj.stay : (obj.onArriveActions || obj.cutsceneId ? obj : null);
        if (stay) {
          const acts = [...asArr(stay.onArriveActions), ...asArr(stay.actions)];
          const stayPos = Array.isArray(stay.point || stay.toPoint) ? (stay.point || stay.toPoint) : (Array.isArray(en.center) ? [en.center[0], en.center[1], num(en.elevation)] : [0, 0, 0]);
          if (acts.length || stay.cutsceneId) {
            addCtx({
              origin: 'npc_stay', ruleId: null, npcId: en.id, triggerType: 'npc_arrived',
              sourceIds: [en.id], actions: acts, cutsceneId: stay.cutsceneId || null,
              pos: [num(stayPos[0]), num(stayPos[1]), num(stayPos[2])], npcName: en.name || en.id,
            });
          }
        }
        if (Array.isArray(obj)) { obj.forEach(v => walk(v, depth + 1)); return; }
        for (const [k, v] of Object.entries(obj)) {
          if (v && typeof v === 'object' && k !== 'stay') walk(v, depth + 1);
        }
      };
      walk(en.behavior, 0);
    }

    void nodeById;
    return { contexts, csById };
  }

  // Follow play_cutscene references into cutscene tracks and signal actions.
  function expandBindingsFromActions(actions, csById, extraCutsceneIds = []) {
    const vfx = new Map(); // id -> { on, off, viaTrack, viaSignal, viaEvent }
    const art = new Map(); // id -> { on, off }
    const cutsceneIds = [];
    const cutsceneDurations = [];
    let damageTelegraph = null;
    const visitedCs = new Set();

    const bumpVfx = (id, patch) => {
      if (!id) return;
      const cur = vfx.get(id) || { on: false, off: false, viaTrack: false, viaSignal: false, viaEvent: false };
      Object.assign(cur, { on: cur.on || !!patch.on, off: cur.off || !!patch.off });
      if (patch.viaTrack) cur.viaTrack = true;
      if (patch.viaSignal) cur.viaSignal = true;
      if (patch.viaEvent) cur.viaEvent = true;
      vfx.set(id, cur);
    };
    const bumpArt = (id, patch) => {
      if (!id) return;
      const cur = art.get(id) || { on: false, off: false };
      cur.on = cur.on || !!patch.on;
      cur.off = cur.off || !!patch.off;
      art.set(id, cur);
    };
    const pushCs = (cid, dur) => {
      if (cid && !cutsceneIds.includes(cid)) cutsceneIds.push(cid);
      if (dur > 0) cutsceneDurations.push(dur);
    };

    const visitCutscene = (cid) => {
      if (!cid || visitedCs.has(cid)) return;
      visitedCs.add(cid);
      const cs = csById.get(cid);
      if (!cs) return;
      pushCs(cid, num(cs.duration, 0));
      for (const tr of asArr(cs.tracks)) {
        if (!tr) continue;
        if (tr.type === 'vfx' && tr.targetId) {
          const startT = num(tr.t, 0);
          const endT = Number.isFinite(Number(tr.endT)) ? num(tr.endT) : num(cs.duration, 1);
          bumpVfx(tr.targetId, { on: true, off: endT < num(cs.duration, 1) || Number.isFinite(Number(tr.endT)), viaTrack: true });
        } else if (tr.type === 'signal') {
          visitActions(asArr(tr.actions), true);
        } else if (tr.type === 'entity_transform' && tr.targetId && tr.targetId !== 'player') {
          bumpArt(tr.targetId, { on: true });
        }
      }
    };

    const visitActions = (acts, inSignal = false) => {
      for (const a of asArr(acts)) {
        if (!a || typeof a !== 'object') continue;
        if (a.type === 'set_vfx') bumpVfx(a.targetId, { on: a.active !== false, off: a.active === false, viaSignal: inSignal, viaEvent: !inSignal });
        else if (a.type === 'set_art_visible') bumpArt(a.targetId, { on: a.visible !== false, off: a.visible === false });
        else if (a.type === 'play_cutscene') {
          const cid = a.cutsceneId || a.targetId;
          visitCutscene(cid);
          if (cid && !csById.get(cid)) pushCs(cid, 0);
        } else if (a.type === 'damage_area') {
          const dur = Math.max(0.1, num(a.telegraphSec, 0.9));
          damageTelegraph = { durationSec: dur, radius: num(a.radius, 3), position: asArr(a.at) };
        }
      }
    };

    visitActions(actions, false);
    for (const cid of extraCutsceneIds) {
      // Explicitly supplied cutscene ids are only followed when caller verified they are triggered.
      visitCutscene(cid);
    }
    return { vfx, art, cutsceneIds, cutsceneDurations, damageTelegraph };
  }

  function describeTrigger(ctx, map, maps) {
    const t = ctx.triggerType || 'interact';
    const names = asArr(ctx.sourceIds).map(id => maps.byId.get(id)?.ent?.name || id);
    const srcLabel = names.length ? `「${names.slice(0, 3).join('、')}」` : '指定触发源';
    let description = '触发条件待确认';
    switch (t) {
      case 'interact': description = `玩家靠近${srcLabel}按 F 交互时`; break;
      case 'enter_zone': description = `玩家进入${srcLabel}所在区域时`; break;
      case 'pressure_plate': {
        const cfg = ctx.rule?.triggerConfig || {};
        description = `玩家或重物踩下${srcLabel}压板时${cfg.releaseReset || cfg.plateMode === 'hold' ? '（松开后复位）' : ''}`; break;
      }
      case 'node_enter': description = `进入任务节点${srcLabel}范围时（node_enter 规则）`; break;
      case 'node_complete': description = `完成${srcLabel}任务节点时（node_complete 规则）`; break;
      case 'story_node_enter': description = `进入剧情节点「${ctx.nodeTitle || ctx.sourceIds[0]}」范围触发 onEnterActions 时`; break;
      case 'story_node_complete': description = `剧情节点「${ctx.nodeTitle || ctx.sourceIds[0]}」达成目标触发 onCompleteActions 时`; break;
      case 'cutscene_end': description = `过场演出${srcLabel}播放结束或被跳过时`; break;
      case 'kill': description = `击败目标敌人${srcLabel}时`; break;
      case 'kill_all': description = `击败${srcLabel}全部指定敌人时`; break;
      case 'clear_room': description = `清空${srcLabel}区域内敌人时`; break;
      case 'boss_phase': {
        const pct = ctx.rule?.triggerConfig?.hpPercent ?? ctx.rule?.triggerConfig?.threshold ?? 60;
        description = `首领${srcLabel}生命低于 ${pct}% 发生阶段转换时`; break;
      }
      case 'capture_point': description = `玩家在${srcLabel}区域持续占领读条完成时`; break;
      case 'npc_arrived': description = `NPC「${ctx.npcName || ctx.sourceIds[0]}」到达路径点并进入停留时`; break;
      case 'cutscene': description = `演出「${ctx.rule?.name || ctx.ruleId}」信号轨道触发时`; break;
      default: description = `满足触发器「${ctx.rule?.name || ctx.ruleId || t}」（${t}）时`;
    }
    const primAct = asArr(ctx.actions).find(a => GAMEPLAY_EFFECT_ACTIONS.has(a.type)) ||
      asArr(ctx.actions).find(a => !AV_ONLY_ACTIONS.has(a.type) && a.type !== 'show_message') ||
      asArr(ctx.actions)[0];
    return {
      description,
      triggerType: t,
      ruleId: ctx.ruleId || null,
      sourceIds: [...asArr(ctx.sourceIds)],
      actionType: primAct?.type || (ctx.cutsceneId ? 'play_cutscene' : (asArr(ctx.actions)[0]?.type || 'none')),
      ...(ctx.triggerConfig ? {} : {}),
    };
  }

  function classifyNodeRequirement(map, node, opts, briefText) {
    const text = `${node.title || ''} ${node.description || ''} ${(node.tags || []).join(' ')} ${node.kind || ''}`;
    const objs = asArr(node.objectives);
    const enterActs = asArr(node.onEnterActions);
    const completeActs = asArr(node.onCompleteActions);
    const hasKill = objs.some(o => o?.type === 'kill_enemies' && asArr(o.targetIds).length) || node.kind === 'combat' || node.kind === 'boss';
    const qm = text.match(QUIET_RE) || (briefText ? String(briefText).match(QUIET_RE) : null);
    const quietNodeTextMatch = text.match(QUIET_RE);

    const importantAction = hasGameplayActions(enterActs) || hasGameplayActions(completeActs);
    const importantObj = objs.some(o => ['kill_enemies', 'activate_trigger', 'interact', 'complete_cutscene'].includes(o?.type));
    const importantKind = ['boss', 'combat', 'interact', 'cutscene', 'finale'].includes(node.kind);
    const keywordImportant = GAMEPLAY_IMPORTANT_RE.test(text) || STORY_RE.test(text) || node.cutsceneId;
    const guidanceRequested = Boolean(opts.requireGuidance || GUIDANCE_RE.test(briefText || '') || GUIDANCE_RE.test(text));

    // Locate enemies near node to tell pure exploration from combat encounters.
    let nearHostile = false;
    const pos = Array.isArray(node.position) ? node.position : null;
    if (pos && hasKill === false) {
      for (const e of asArr(map.enemies)) {
        if (!Array.isArray(e.center) || (e.faction && e.faction !== 'hostile')) continue;
        const d = Math.hypot(num(e.center[0]) - num(pos[0]), num(e.center[1]) - num(pos[1]));
        if (d <= Math.max(6, num(node.triggerRadius, 4.5) + 4) && (e.faction !== 'friendly' && e.faction !== 'neutral')) {
          // Only count as encounter if node explicitly references enemy or kind combat-like
          if (objs.some(o => asArr(o?.targetIds).includes(e.id)) || node.kind === 'combat') { nearHostile = true; break; }
        }
      }
    }

    let quiet = false;
    let quietReason = '';
    const matchedQuiet = quietNodeTextMatch ? [quietNodeTextMatch[0]] : [];
    if (quietNodeTextMatch && node.kind !== 'boss' && !hasKill) {
      quiet = true;
      quietReason = `节点文案明确标注「${quietNodeTextMatch[0]}」等低压力/纯探索意图，豁免强制事件特效；保留可读性但不堆粒子。`;
    } else if (!importantKind && !importantObj && !importantAction && !keywordImportant && !guidanceRequested && !nearHostile &&
               (node.kind === 'explore' || node.kind === 'intro' || node.kind === 'branch' || node.kind === undefined)) {
      quiet = true;
      quietReason = `纯探索/过渡段落（kind=${node.kind || 'explore'}，无战斗、机关或解锁目标），氛围由空间地形与自然光线承担，不强制堆叠特效。`;
    }

    let category = 'gameplay_feedback';
    if (quiet) category = GUIDANCE_RE.test(text) ? 'visual_guidance' : 'space_atmosphere';
    else if (node.kind === 'intro' || ((node.kind === 'explore' || node.kind === 'branch') && guidanceRequested && !GAMEPLAY_IMPORTANT_RE.test(text))) {
      category = 'visual_guidance';
      if (STORY_RE.test(text) && node.kind !== 'explore') category = 'story_performance';
    } else if (STORY_RE.test(text) || node.kind === 'cutscene' || node.kind === 'dialogue' || node.cutsceneId || enterActs.some(a => a.type === 'play_cutscene')) {
      category = 'story_performance';
    } else if (ATMOS_RE.test(text) && node.kind === 'explore') {
      category = 'space_atmosphere';
    }
    return { quiet, quietReason, matchedQuiet, category, guidanceRequested, hasKill, nearHostile };
  }

  function visualIntentFor(category, rowTitle, text = '') {
    switch (category) {
      case 'gameplay_feedback':
        if (DAMAGE_HINT_RE.test(text)) return `清晰预告「${rowTitle}」的危险范围与生效时机，让玩家来得及闪避；预警色与图标优先于环境粒子。`;
        if (/解锁|unlock/i.test(text)) return `明确传达「${rowTitle}」区域/目标已解锁，通过地面扩散波与状态光色变化形成「操作→反馈→通路开启」的因果闭环。`;
        if (/首领|boss|阶段/i.test(text)) return `强化「${rowTitle}」首领登场或阶段转换的压迫感与招式节奏提示，使用高对比冲击环/法阵，不与预警红圈争抢可读性。`;
        return `在「${rowTitle}」触发瞬间给出明确光效/法阵响应，让玩家不看提示文字也能确认机关或目标状态已改变。`;
      case 'story_performance':
        return `外化「${rowTitle}」的关键叙事转折（施法、封印解除、关键道具出现或环境状态改变），用短镜头/法阵/显现物件把剧情变化变成可见事件。`;
      case 'visual_guidance':
        return `为「${rowTitle}」建立可远距离辨识的地标/入口/目的地光柱或色标，在关键转向前引导视线，到达下一节点后及时关闭以免光污染。`;
      case 'space_atmosphere':
      default:
        return `用低亮度、低对比的薄雾/微粒烘托「${rowTitle}」的空间气质与纵深层次，服务氛围而不干扰战斗预警与路径识别。`;
    }
  }

  function suggestedPlaceholderFor(category, text = '') {
    if (category === 'visual_guidance') {
      return { vfxKind: 'beam_trail', vfxParams: { radius: 5.5, color: '#ffd166', active: false }, actionType: 'set_vfx', note: '事件开启光柱，节点完成或进入下一节点关闭' };
    }
    if (category === 'story_performance') {
      return { vfxKind: 'magic_circle', vfxParams: { radius: 3.4, color: '#b98cff', active: false }, artKind: 'crystal', actionType: 'play_cutscene + set_vfx', note: '短时演出 vfx 轨道 + 结束 signal 关闭，或 set_art_visible 显现关键道具' };
    }
    if (category === 'space_atmosphere') {
      return { vfxKind: DAMAGE_HINT_RE.test(text) ? 'ring_wave' : 'fog_patch', vfxParams: { count: 32, opacity: 0.26, active: false }, actionType: 'set_vfx', note: '随区域进入开启、离开区域/进入下一区域关闭' };
    }
    if (DAMAGE_HINT_RE.test(text)) {
      return { vfxKind: 'ring_wave', vfxParams: { radius: 3.2, color: '#ff5a3c', active: false }, actionType: 'damage_area + set_vfx', note: '复用 damage_area 内置地面红圈预警，或 ring_wave 作为附加冲击环' };
    }
    return { vfxKind: 'magic_circle', vfxParams: { radius: 2.8, count: 36, active: false }, actionType: 'set_vfx', note: '初始 active:false，事件 set_vfx 开启，完成/演出轨道结束关闭' };
  }

  function formalAssetFor(category, item, visualIntent, text = '') {
    const hint = item?.assetHint;
    if (hint && typeof hint === 'object') {
      return {
        needed: true,
        assetType: hint.assetType || '特效序列帧 / 贴图材质',
        description: hint.description || visualIntent,
        priority: ['high', 'medium', 'low'].includes(hint.priority) ? hint.priority : 'medium',
        notes: item.placeholder?.vfxIds?.length || item.placeholder?.artIds?.length
          ? `替换占位 ID：${[...(item.placeholder?.vfxIds || []), ...(item.placeholder?.artIds || [])].join(', ')}。${item.duration?.note || ''}`
          : (hint.notes || '按触发时机对齐正式资产长度与消散的循环段落。'),
      };
    }
    if (item.status === 'quiet_no_fx_needed') {
      return { needed: false, assetType: '无（氛围/探索豁免段）', description: '安静或纯探索段落不需要专属爆发特效资产。', priority: 'low', notes: item.reason };
    }
    let assetType = '程序化特效对应的正式粒子材质与贴图';
    let priority = 'medium';
    if (category === 'gameplay_feedback') {
      priority = /首领|boss|解锁|核心/i.test(text) ? 'high' : 'medium';
      assetType = DAMAGE_HINT_RE.test(text) ? '技能预警范围贴花 (Decal) + 地面冲击碎屑粒子 + 音效同步帧' : '机关激活符文序列帧 + 状态环材质 (Emissive) + 解锁能量波纹贴图';
    } else if (category === 'story_performance') {
      priority = 'high';
      assetType = '剧情技能/封印解除特效贴图序列、法阵模型贴图、关键道具高精度网格或高模替换资源';
    } else if (category === 'visual_guidance') {
      priority = 'medium';
      assetType = '远景地标光柱材质（半透明渐变 + 噪波）或目标信标网格/图标';
    } else if (category === 'space_atmosphere') {
      priority = 'low';
      assetType = '环境雾气贴图、飘落叶片/尘埃/余烬序列帧粒子材质';
    }
    const ids = [...(item.placeholder?.vfxIds || []), ...(item.placeholder?.artIds || []), ...(item.placeholder?.cutsceneIds || [])];
    return {
      needed: true,
      assetType,
      description: visualIntent,
      priority,
      notes: ids.length
        ? `参考占位 ${ids.join(', ')}；正式资产需支持在「${item.triggerCondition?.description || '绑定触发时机'}」立即出现并在约 ${item.durationSec?.value || 4}s（或动态关闭点）干净消散，预留粒子发射器参数与 Color/Size 曲线接口。`
        : `补齐占位后按上述视觉意图制作正式资产，明确开始帧、峰值帧与结束消散时长。`,
    };
  }

  function budgetInfo(map, limits) {
    const arts = asArr(map?.art);
    const vfxs = asArr(map?.vfx);
    const visualCount = asArr(map?.objects).filter(o => o?.visual && typeof o.visual === 'object').length;
    const scatterInstances = arts.reduce((s, a) => s + Math.max(0, num(a?.scatter?.count, 0)), 0);
    const maxSingleScatter = arts.reduce((m, a) => Math.max(m, num(a?.scatter?.count, 0)), 0);
    const totalParticlesEstimate = vfxs.reduce((s, v) => s + getArtCountEstimate(v), 0);
    const maxSingleParticles = vfxs.reduce((m, v) => Math.max(m, num(v?.count, 0)), 0);
    const ok = arts.length <= limits.maxArtItems && (arts.length + visualCount) <= limits.maxArtItems &&
      vfxs.length <= limits.maxVfxItems && scatterInstances <= limits.maxTotalScatterInstances &&
      maxSingleScatter <= limits.maxScatterInstances && totalParticlesEstimate <= limits.maxTotalParticles &&
      maxSingleParticles <= limits.maxParticlesPerVfx;
    return {
      artCount: arts.length,
      maxArtItems: limits.maxArtItems,
      artWithVisualCount: arts.length + visualCount,
      vfxCount: vfxs.length,
      maxVfxItems: limits.maxVfxItems,
      scatterInstances,
      maxScatterInstances: limits.maxTotalScatterInstances,
      maxScatterPerGroup: limits.maxScatterInstances,
      maxSingleScatterInstances: maxSingleScatter,
      totalParticlesEstimate,
      maxTotalParticles: limits.maxTotalParticles,
      maxSingleParticles,
      maxParticlesPerVfx: limits.maxParticlesPerVfx,
      ok,
    };
  }

  function analyzeArtVfxCompleteness(mapData, opts = {}) {
    const map = mapData && typeof mapData === 'object' ? mapData : {};
    const limits = getLimits();
    const briefText = String(opts.brief || map.meta?.designIntent?.goal || '');
    const maps = buildMaps(map);
    let compiled = null;
    try { if (root.WorkbenchTerrain?.compileTerrain && asArr(map.terrain?.surfaces).length) compiled = root.WorkbenchTerrain.compileTerrain(map); } catch (_) {}
    const { contexts, csById } = collectActionContexts(map, maps, compiled);

    const vfxById = new Map(asArr(map.vfx).map(v => [v.id, v]));
    const artById = new Map(asArr(map.art).map(a => [a.id, a]));

    // Global VFX references (any set_vfx anywhere, or cutscene vfx track on any cutscene in map).
    const referencedVfxIds = new Set();
    for (const ctx of contexts) {
      for (const a of ctx.actions) if (a.type === 'set_vfx' && a.targetId) referencedVfxIds.add(a.targetId);
      if (ctx.cutsceneId && csById.get(ctx.cutsceneId)) {
        for (const tr of asArr(csById.get(ctx.cutsceneId).tracks)) if (tr?.type === 'vfx' && tr.targetId) referencedVfxIds.add(tr.targetId);
      }
    }
    for (const cs of maps.cutscenes) {
      for (const tr of asArr(cs?.tracks)) if (tr?.type === 'vfx' && tr.targetId) referencedVfxIds.add(tr.targetId);
    }
    const unboundDecorVfx = asArr(map.vfx).filter(v => v && v.id && !referencedVfxIds.has(v.id)).map(v => ({
      id: v.id, kind: v.kind || 'particles', position: asArr(v.position).slice(0, 3), active: v.active !== false,
    }));

    const table = [];
    const quietSegments = [];
    const seenRowIds = new Set();

    const buildPlaceholder = (localBindings, pos, contextActions, extraCutsceneIds = []) => {
      // Direct refs + cutscene track refs + position-nearby vfx that are already triggered locally.
      const vfxIds = new Set();
      const artIds = new Set();
      for (const id of localBindings.vfx.keys()) if (vfxById.has(id)) vfxIds.add(id);
      for (const id of localBindings.art.keys()) if (artById.has(id)) artIds.add(id);
      // Also collect VFX referenced directly by the context's cutscene tracks (already in vfx map).
      const cutsceneIds = [...localBindings.cutsceneIds];

      // Nearby unbound decor within 9m: show in placeholder but NEVER mark boundByEvent because of proximity.
      const nearbyUnbound = [];
      for (const v of asArr(map.vfx)) {
        if (!v?.id || vfxIds.has(v.id) || !Array.isArray(v.position)) continue;
        const d = Math.hypot(num(v.position[0]) - pos[0], num(v.position[1]) - pos[1]);
        if (d <= 9) { nearbyUnbound.push(v.id); vfxIds.add(v.id); }
      }

      const kindLabels = [];
      for (const id of vfxIds) {
        const v = vfxById.get(id);
        if (v) kindLabels.push(VFX_KIND_LABELS[v.kind] || `${v.kind || 'particles'}(${id})`);
      }
      for (const id of artIds) {
        const a = artById.get(id);
        if (a) kindLabels.push(ART_KIND_LABELS[a.kind] || `${a.kind || 'art'}(${id})`);
      }
      if (localBindings.damageTelegraph) kindLabels.push(`范围伤害地面红圈预警 (damage_area, ${localBindings.damageTelegraph.durationSec}s)`);
      if (cutsceneIds.length) kindLabels.push(`实时过场演出 (${cutsceneIds.join(', ')})`);

      const positiveVfx = [...localBindings.vfx.entries()].filter(([, st]) => st.on).map(([id]) => id).filter(id => vfxById.has(id));
      const positiveArt = [...localBindings.art.entries()].filter(([, st]) => st.on).map(([id]) => id).filter(id => artById.has(id));
      const visualCs = cutsceneIds.filter(cid => {
        const cs = csById.get(cid);
        return cs && asArr(cs.tracks).length > 0;
      });
      const boundByEvent = positiveVfx.length > 0 || positiveArt.length > 0 || Boolean(localBindings.damageTelegraph) || visualCs.length > 0;
      const present = vfxIds.size > 0 || artIds.size > 0 || cutsceneIds.length > 0 || Boolean(localBindings.damageTelegraph);
      return {
        placeholder: {
          present, kindLabels: [...new Set(kindLabels)],
          artIds: [...artIds], vfxIds: [...vfxIds], cutsceneIds,
        },
        boundByEvent,
        nearbyUnbound,
        positiveCount: positiveVfx.length + positiveArt.length + visualCs.length,
      };
    };

    const computeDuration = (bindings, pos, defaultEstimated = true) => {
      // Fixed telegraph duration if damage_area drives primary feedback and no longer cutscene window.
      if (bindings.damageTelegraph && bindings.cutsceneIds.length === 0 && bindings.vfx.size === 0) {
        return { value: bindings.damageTelegraph.durationSec, estimated: false, note: `由 damage_area.telegraphSec 固定的预警秒数（${bindings.damageTelegraph.durationSec}s），预警结束即结算。` };
      }
      // Fixed cutscene-bounded window (vfx track endT)
      for (const cid of bindings.cutsceneIds) {
        const cs = csById.get(cid);
        if (!cs) continue;
        const tr = asArr(cs.tracks).find(t => t?.type === 'vfx' && Number.isFinite(Number(t.endT)));
        if (tr) {
          const span = Math.max(0.1, round2(num(tr.endT, 0) - num(tr.t, 0)));
          return { value: span, estimated: false, note: `演出「${cs.name || cid}」vfx 轨道固定开启窗口（t=${num(tr.t, 0)}s 至 endT=${num(tr.endT)}s），到点自动关闭。` };
        }
      }
      if (bindings.damageTelegraph) {
        return { value: bindings.damageTelegraph.durationSec, estimated: false, note: `范围预警圈固定持续 ${bindings.damageTelegraph.durationSec}s。` };
      }
      if (bindings.cutsceneIds.length) {
        const dur = bindings.cutsceneDurations[0] || 4.5;
        return { value: round2(dur), estimated: false, note: `绑定演出固定时长 ${round2(dur)}s（演出结束或跳过 signal 复位）。` };
      }
      const est = pos ? 8 : 6;
      return { value: est, estimated: true, note: `事件驱动开启、完成/后续事件关闭的持续性状态光效，实际持续时间取决于玩家停留或战斗耗时（${est}s 为典型停留估计值，非硬编码定时器）。` };
    };

    // 1) Story node requirements.
    maps.nodes.forEach((node, idx) => {
      if (!node || !node.id) return;
      const cls = classifyNodeRequirement(map, node, opts, briefText);
      const pos = entityPlanPos(map, node, compiled) || [0, 0, 0];
      // Local action contexts: node own actions + node_enter/node_complete rules + rules whose from matches node objective targetIds.
      const targetIds = new Set(asArr(node.objectives).flatMap(o => [...asArr(o?.targetIds), ...(o?.targetId ? [o.targetId] : [])]));
      const localContexts = contexts.filter(c => {
        if (c.nodeId === node.id && (c.origin === 'node_enter' || c.origin === 'node_complete' || c.origin === 'node_enter_rule' || c.origin === 'node_complete_rule')) return true;
        if (c.rule && (c.triggerType === 'node_enter' || c.triggerType === 'node_complete') && asArr(c.rule.from).includes(node.id)) return true;
        if (c.rule && asArr(c.rule.from).some(id => targetIds.has(id))) return true;
        return false;
      });
      const localActions = localContexts.flatMap(c => c.actions);
      const localCtx = localContexts[0] || {
        origin: 'node_enter', ruleId: null, nodeId: node.id, triggerType: 'story_node_enter',
        sourceIds: [node.id], actions: [], nodeTitle: node.title || node.id,
      };
      const bindings = expandBindingsFromActions(localActions, csById);
      const ph = buildPlaceholder(bindings, pos, localActions);

      let status, reason, boundByEvent;
      if (cls.quiet) {
        status = 'quiet_no_fx_needed';
        boundByEvent = ph.boundByEvent;
        reason = cls.quietReason + (ph.boundByEvent ? '（当前已有关联占位/引导效果，复用而不重复堆砌。）' : (ph.placeholder.present && ph.nearbyUnbound.length ? '（附近存在仅摆放的未绑定装饰粒子，不作为该段落已绑定反馈。）' : ''));
      } else if (ph.boundByEvent) {
        status = 'bound';
        boundByEvent = true;
        reason = `已通过真实事件动作或演出轨道绑定视觉反馈（控制占位：${[...ph.placeholder.vfxIds.filter(id => bindings.vfx.get(id)?.on), ...ph.placeholder.artIds.filter(id => bindings.art.get(id)?.on)].join(', ') || ph.placeholder.cutsceneIds.join(', ')}）。`;
      } else {
        status = 'missing_feedback';
        boundByEvent = false;
        reason = ph.placeholder.present
          ? `重要事件缺少「已绑定的视觉反馈」：附近虽有占位粒子/美术（${[...ph.placeholder.vfxIds, ...ph.placeholder.artIds].join(', ')}），但它们未被本节点/机关的动作或演出轨道启停，属于仅摆放未绑定装饰。`
          : `重要事件（${node.kind || 'story'}）当前没有任何事件驱动的占位美术/特效/演出反馈，触发时玩家只能靠文字或地形猜测结果。`;
      }

      // Locate id: prefer a real selectable entity (objective target or linked rule source) else node id.
      const linkedSourceId = localContexts.map(c => c.sourceIds.find(id => maps.selectable.has(id))).find(Boolean);
      const locateId = [...targetIds].find(id => maps.selectable.has(id)) || linkedSourceId || node.id;
      const trig = describeTrigger(localCtx, map, maps);
      if (localContexts.length > 1) {
        trig.sourceIds = [...new Set(localContexts.flatMap(c => c.sourceIds))];
        trig.description = `${trig.description}；或关联机制事件（${localContexts.slice(1, 3).map(c => c.rule?.name || c.ruleId).filter(Boolean).join('、')}）触发时`;
      }
      const row = {
        id: `req_node_${node.id}`,
        storyNodeId: node.id,
        storyNodeTitle: node.title || node.id,
        category: cls.category,
        title: `${node.step ? `#${node.step} ` : ''}${node.title || node.id} · ${CATEGORIES[cls.category].short}需求`,
        position: [round2(pos[0]), round2(pos[1]), round2(pos[2])],
        triggerCondition: trig,
        visualIntent: visualIntentFor(cls.category, node.title || node.id, `${node.description || ''} ${node.title || ''}`),
        placeholder: ph.placeholder,
        boundByEvent,
        status,
        reason,
        locateId,
        relatedActionIds: localContexts.map(c => c.ruleId).filter(Boolean),
      };
      row.durationSec = status === 'quiet_no_fx_needed'
        ? { value: 0, estimated: true, note: '安静/纯探索豁免段无强制特效时长；若已有可选引导效果，随对应节点进入开启并在节点推进时关闭。' }
        : computeDuration(bindings, pos);
      row.formalAssetNeed = formalAssetFor(cls.category, { ...row, duration: row.durationSec }, row.visualIntent, `${node.title || ''} ${node.description || ''}`);
      row.suggestedPlaceholder = suggestedPlaceholderFor(cls.category, `${node.title || ''} ${node.description || ''}`);
      table.push(row);
      if (!seenRowIds.has(row.id)) seenRowIds.add(row.id);
      if (cls.quiet) {
        quietSegments.push({
          storyNodeId: node.id, nodeId: node.id, title: node.title || node.id,
          position: row.position, category: cls.category, reason: cls.quietReason,
          matchedKeywords: cls.matchedQuiet,
        });
      }
      void idx;
    });

    // 2) Gameplay event / link rule requirements (skip pure AV helper rules and rules generated by this director).
    const allRules = [
      ...asArr(map.events).map(r => ({ r, origin: 'event' })),
      ...asArr(map.links).map(r => ({ r, origin: 'link' })),
    ];
    for (const { r } of allRules) {
      if (!r || !r.id || String(r.id).startsWith('avd_')) continue;
      const acts = asArr(r.actions);
      const hasEffect = hasGameplayActions(acts) || asArr(r.to).length > 0;
      const triggerType = r.triggerType || 'interact';
      const triggerImportant = ['interact', 'pressure_plate', 'boss_phase', 'capture_point'].includes(triggerType);
      if (!hasEffect && !(triggerImportant && acts.some(a => a.type !== 'show_message'))) continue;
      if (String(r.triggerConfig?.plateMode || '') === 'hold' && !acts.length && !asArr(r.to).length) continue;

      const ctx = contexts.find(c => c.rule === r) || { rule: r, ruleId: r.id, triggerType, sourceIds: asArr(r.from), actions: acts };
      const pos = ctx.pos || entityPlanPos(map, maps.byId.get(r.id)?.ent, compiled) || [0, 0, 0];
      const ruleText = `${r.name || ''} ${r.description || ''} ${(r.tags || []).join(' ')} ${asArr(r.actions).map(a => a.text || '').join(' ')}`;
      if (QUIET_RE.test(ruleText) && !GAMEPLAY_IMPORTANT_RE.test(ruleText)) continue;

      // Associate to story node when rule source is node's objective target or node is near.
      const ownerNode = maps.nodes.find(n => {
        if (!n) return false;
        if (asArr(r.from).includes(n.id)) return true;
        const tids = asArr(n.objectives).flatMap(o => asArr(o?.targetIds));
        if (tids.some(id => asArr(r.from).includes(id))) return true;
        if (Array.isArray(n.position) && ctx.pos && Math.hypot(num(n.position[0]) - pos[0], num(n.position[1]) - pos[1]) <= 3.5) return true;
        return false;
      }) || null;

      const bindings = expandBindingsFromActions(acts, csById);
      const ph = buildPlaceholder(bindings, pos, acts);
      // Prefer node's onEnter/onComplete or nearby node if rule has no own AV bindings? Rule row checks ITS OWN event actions — strict & honest.
      const boundByEvent = ph.boundByEvent;
      const category = STORY_RE.test(ruleText) || acts.some(a => a.type === 'play_cutscene') && !hasGameplayActions(acts)
        ? 'story_performance' : 'gameplay_feedback';
      const status = boundByEvent ? 'bound' : 'missing_feedback';
      const reason = boundByEvent
        ? `规则「${r.name || r.id}」的 actions 直接控制视觉占位/演出（${bindings.vfx.size ? 'set_vfx 目标已绑定' : ''}${bindings.art.size ? ' set_art_visible 已绑定' : ''}${bindings.cutsceneIds.length ? ' play_cutscene 已绑定' : ''}${bindings.damageTelegraph ? ' damage_area 内置预警已绑定' : ''}）。`
        : (ph.placeholder.present
          ? `事件规则「${r.name || r.id}」触发后只有白盒状态变化/文字提示；附近粒子或美术未被该规则 actions 引用，属于仅摆放未绑定装饰。`
          : `重要机制事件「${r.name || r.id}」（${triggerType}）缺少触发即生效的占位特效/演出反馈。`);
      const trig = describeTrigger(ctx, map, maps);
      trig.actionType = acts.find(a => GAMEPLAY_EFFECT_ACTIONS.has(a.type))?.type || acts[0]?.type || 'none';
      const row = {
        id: `req_rule_${r.id}`,
        storyNodeId: ownerNode?.id || null,
        storyNodeTitle: ownerNode ? (ownerNode.title || ownerNode.id) : null,
        category,
        title: `机制事件：${r.name || r.id}`,
        position: [round2(pos[0]), round2(pos[1]), round2(pos[2])],
        triggerCondition: trig,
        visualIntent: visualIntentFor(category, r.name || r.id, ruleText),
        placeholder: ph.placeholder,
        boundByEvent,
        status,
        reason,
        locateId: asArr(r.from).find(id => maps.selectable.has(id)) || (maps.selectable.has(r.id) ? r.id : pos && null) || r.id,
        ruleId: r.id,
        suggestedPlaceholder: suggestedPlaceholderFor(category, ruleText),
      };
      row.durationSec = computeDuration(bindings, pos);
      row.formalAssetNeed = formalAssetFor(category, { ...row, duration: row.durationSec }, row.visualIntent, ruleText);
      table.push(row);
    }

    const missingItems = table.filter(r => r.status === 'missing_feedback');
    const quietRows = table.filter(r => r.status === 'quiet_no_fx_needed');
    const boundCount = table.filter(r => r.status === 'bound').length;
    const requiredCount = boundCount + missingItems.length;
    const summary = {
      requiredCount,
      boundCount,
      missingCount: missingItems.length,
      quietExemptCount: quietRows.length,
      decorOnlyUnboundCount: unboundDecorVfx.length,
    };
    return {
      completenessScore: requiredCount > 0 ? Number((boundCount / requiredCount).toFixed(3)) : 1,
      summary,
      requirementTable: table,
      missingItems,
      quietSegments,
      unboundDecorVfx,
      budget: budgetInfo(map, limits),
    };
  }

  // ================= Brief-level art & VFX orchestration plan =================
  function planArtVfxForBrief(brief, designIntent = null, opts = {}) {
    const text = String(brief || '');
    const intent = designIntent && typeof designIntent === 'object' ? designIntent : {};
    const contextText = [text, intent.goal || '', asArr(intent.coreMechanics).join(' '), asArr(intent.targetEmotions).join(' '), intent.genre || ''].join(' ');

    // Segment the brief into clauses and identify explicit quiet / pure exploration passages.
    const clauses = text.split(/[，。；\n,;]|(?:->|→)|(?:以及)|(?:然后)|(?:接着)/).map(s => s.trim()).filter(Boolean);
    const quietSegments = [];
    for (const c of clauses) {
      const m = c.match(QUIET_RE);
      if (m && !/首领|boss|战斗开始/i.test(c)) {
        quietSegments.push({
          segment: c,
          matchedKeywords: [m[0]],
          reason: `文案明确要求「${m[0]}」的安静/喘息/纯探索氛围，无需强刺激事件特效或频繁闪烁粒子；保持地形轮廓、柔和环境光与必要的低亮度路标即可，避免干扰情绪节奏对比。`,
          policy: 'exempt_gameplay_burst_fx_keep_optional_low_key_guidance',
        });
      }
    }
    const quietList = [...quietSegments];
    if (!quietList.length && opts.assumeQuietExplore && !GAMEPLAY_IMPORTANT_RE.test(text)) {
      quietList.push({ segment: '纯探索段落', matchedKeywords: ['纯探索'], reason: '纯探索流程不强制堆砌战斗反馈粒子。' });
    }

    const hasStoryNodesHint = /剧情|节点|对话|过场|首领|boss|任务|story/i.test(contextText);
    const cat = (key, requested, items, designNote) => ({
      category: key,
      label: CATEGORIES[key].label,
      requested: Boolean(requested),
      priority: requested ? (key === 'gameplay_feedback' ? 'high' : 'medium') : 'recommended',
      designNote,
      suggestions: items,
    });

    const suggestionsSpace = [
      {
        intentCategory: 'space_atmosphere',
        scenario: '雾气 / 谷地薄雾 / 洞窟潮湿感',
        vfxKind: 'fog_patch',
        params: { radius: 11, count: 32, opacity: 0.26, size: 2.1, color: '#b9d4ce', loop: true, active: false, position: '[x, z, groundY+0.05]' },
        binding: { triggerType: 'node_enter', onAction: { type: 'set_vfx', active: true }, offAction: { type: 'set_vfx', active: false }, offTriggerType: 'next_node_enter 或离开区域触发器' },
        formalAssetNeed: { assetType: '体积雾片/软粒子烟雾贴图', description: '带深度衰减的软粒子雾团，不穿透地面且不遮挡红色预警圈。', priority: 'low' },
      },
      {
        intentCategory: 'space_atmosphere',
        scenario: '飘落微粒 / 余烬萤火 / 雪片',
        vfxKind: /雪/.test(contextText) ? 'particles' : 'embers',
        params: { radius: 10, count: 48, size: 0.16, speed: 0.45, color: /雪/.test(contextText) ? '#e8f4ff' : '#9ef2c2', loop: true, active: false },
        binding: { triggerType: 'enter_zone（区域状态）', onAction: { type: 'set_vfx', active: true }, offAction: { type: 'set_vfx', active: false } },
        formalAssetNeed: { assetType: '叶片/余烬/雪花序列帧粒子材质', description: '替换纯 Points 圆点为带旋转与贴图的粒子材质。', priority: 'low' },
      },
      {
        intentCategory: 'space_atmosphere',
        scenario: '遗迹发光物与斜射光束',
        vfxKind: 'beam_trail',
        artKind: 'crystal',
        params: { radius: 4.5, count: 24, color: '#5eead4', loop: true, active: false },
        artParams: { components: [{ shape: 'crystal_spire', radius: 0.4, height: 2.4, offset: [0, 0, 0] }], light: { color: '#5eead4', intensity: 1.4, distance: 10 } },
        binding: { triggerType: '故事世界状态（区域激活）', onAction: { type: 'set_art_visible', visible: true }, offAction: { type: 'set_art_visible', visible: false } },
        formalAssetNeed: { assetType: '遗迹发光晶石网格 + 自发光符文材质', description: '带 Emissive 遮罩的晶石模型与远景体积光束材质。', priority: 'medium' },
      },
    ];

    const suggestionsFeedback = [
      {
        intentCategory: 'gameplay_feedback',
        scenario: '机关启动 / 拉杆激活',
        vfxKind: 'magic_circle',
        params: { radius: 2.8, count: 36, color: '#39f0d8', speed: 1.4, loop: false, durationSec:1.2, active: false },
        binding: { triggerType: 'interact（绑定 events[] 中同一规则）', onAction: { type: 'set_vfx', active: true }, endBinding: '短时演出 vfx 轨道 endT 关闭 + 末尾 signal set_vfx false' },
        formalAssetNeed: { assetType: '机关启动符文序列帧 + 齿轮/石块震动反馈材质', description: '高亮边缘光与清晰扩散波，持续 0.8-2s 后回落为低亮度常亮指示。', priority: 'medium' },
      },
      {
        intentCategory: 'gameplay_feedback',
        scenario: '区域解锁 / 封印解除（空间状态改变）',
        vfxKind: 'ring_wave',
        artKind: 'altar',
        params: { radius: 4.5, color: '#ffd166', secondaryColor: '#ffffff', speed: 1.8, loop:false, durationSec:.85, active: false },
        binding: { triggerType: 'unlock_node / set_door / set_object_state 同一触发事件', onAction: { type: 'set_vfx', active: true }, artRevealAction: { type: 'set_art_visible', visible: true }, offAction: { type: 'set_vfx', active: false } },
        formalAssetNeed: { assetType: '解锁冲击波扩散贴图 + 封印符文碎裂特效贴图', description: '强调「由锁定变为可通行」的方向性外扩波纹与颜色从紫转金。', priority: 'high' },
      },
      {
        intentCategory: 'gameplay_feedback',
        scenario: '攻击 / 陷阱预警与目标状态变化',
        vfxKind: 'ring_wave',
        params: { radius: 3.4, color: '#ff5a3c', count: 24, loop:false, durationSec:.85, active: false },
        extraAction: { type: 'damage_area', at: '[x, z]', radius: 3, telegraphSec: 1.0, damage: 18 },
        binding: { triggerType: 'boss_phase / enter_zone / 攻击计时触发', note: '优先使用 damage_area 内置红圈预警（纯白盒模式也可见），ring_wave 作辅助扩散层' },
        formalAssetNeed: { assetType: '地面危险预警贴花（外圈刻度+内圈填充进度）+ 爆发冲击帧动画', description: 'Primary Read 最高对比层级，预警时长严格等于 telegraphSec。', priority: 'high' },
      },
    ];

    const suggestionsStory = [
      {
        intentCategory: 'story_performance',
        scenario: 'NPC 施法 / 召唤 / 觉醒演出',
        vfxKind: 'magic_circle',
        cutsceneTrack: { type: 'vfx', targetId: '<vfxId>', t: 0.2, endT: 4.4, action: 'start' },
        params: { radius: 3.6, count: 42, color: '#b98cff', secondaryColor: '#e9d5ff', active: false },
        binding: { triggerType: 'story_node_enter（onEnterActions 显式 play_cutscene）', note: 'node.cutsceneId 字段本身不会在 3D 试玩自动播放，必须由 onEnterActions 的 play_cutscene 或事件触发' },
        formalAssetNeed: { assetType: '角色施法手势绑定特效、聚能法阵贴图与空间扭曲材质', description: '前摇 0.8s 聚能 → 1.2s 爆发 → 3s 余波，支持跳过（signal onceOnSkip）结算到同一状态。', priority: 'high' },
      },
      {
        intentCategory: 'story_performance',
        scenario: '封印解除 / 环境变化 / 关键道具出现',
        vfxKind: 'ring_wave',
        artKind: 'crystal',
        params: { radius: 4.2, color: '#ffd166', loop:false, durationSec:.85, active: false },
        artParams: { kind: 'crystal', visible: false, components: [{ shape: 'crystal_spire', height: 2.6, radius: 0.5 }], animation: { type: 'bob', speed: 1.5, amplitude: 0.18 } },
        cutsceneTrack: { type: 'signal', t: 1.0, onceOnSkip: true, actions: [{ type: 'set_art_visible', visible: true }] },
        binding: { triggerType: 'play_cutscene（信号轨道控制道具出现，正式事件持久化世界状态）', note: 'previewOnly 预览默认跳过 signal 以保持状态纯净，因此同时配置 vfx 轨道保证预览可见' },
        formalAssetNeed: { assetType: '关键剧情道具高精度模型、登场光爆序列帧、封印屏障消散材质', description: '道具出现前后剪影对比要强，建议配字幕点明道具名与意义。', priority: 'high' },
      },
    ];

    const suggestionsGuidance = [
      {
        intentCategory: 'visual_guidance',
        scenario: '远景地标 / 目的地高空光柱',
        vfxKind: 'beam_trail',
        params: { radius: 5.5, color: '#ffd166', opacity: 0.55, speed: 0.7, loop: true, active: false },
        binding: { triggerType: 'node_enter（onEnterActions set_vfx true）', offBinding: '下一节点 node_enter 规则 set_vfx false，保证到达后关闭引导' },
        formalAssetNeed: { assetType: '半透明渐隐光柱材质（竖向 UV 流动 + 顶部衰减）', description: '15-25m 可视高度，色彩与场景基调拉开冷暖对比。', priority: 'medium' },
      },
      {
        intentCategory: 'visual_guidance',
        scenario: '入口 / 可交互物辨识光环',
        vfxKind: 'magic_circle',
        params: { radius: 1.8, count: 20, color: '#6ce8ff', opacity: 0.6, active: false },
        binding: { triggerType: '区域进入 / 玩家接近可交互物事件', onAction: { type: 'set_vfx', active: true }, offAction: { type: 'set_vfx', active: false } },
        formalAssetNeed: { assetType: '地面交互提示圈贴花（呼吸描边 + 图标投射）', description: '交互完成后降亮或切换为已使用配色。', priority: 'low' },
      },
    ];

    const categories = {
      space_atmosphere: cat('space_atmosphere', ATMOS_RE.test(contextText) || Boolean(opts.includeAtmosphere), suggestionsSpace,
        '低亮度第三层级氛围层：绑定区域进入/世界状态开启与离开关闭，严禁无差别铺满屏幕高亮粒子。'),
      gameplay_feedback: cat('gameplay_feedback', GAMEPLAY_IMPORTANT_RE.test(contextText) || true, suggestionsFeedback,
        '每个机关/解锁/首领阶段事件在触发瞬间必须有可读反馈；预警层级永远高于装饰粒子。'),
      story_performance: cat('story_performance', STORY_RE.test(contextText) || hasStoryNodesHint, suggestionsStory,
        '通过 cutscene vfx 轨道 + signal 轨道 + set_art_visible 组合，保证预览可见且跳过结算幂等。'),
      visual_guidance: cat('visual_guidance', GUIDANCE_RE.test(contextText) || Boolean(opts.requireGuidance), suggestionsGuidance,
        '引导光效必须有明确关闭时机（到达目的地/进入下一节点），避免变成永久摆设。'),
    };

    const allSuggestions = CATEGORY_KEYS.flatMap(k => categories[k].suggestions);
    const assetMap = new Map();
    for (const s of allSuggestions) {
      const fa = s.formalAssetNeed;
      if (!assetMap.has(fa.assetType)) assetMap.set(fa.assetType, { ...fa, forCategory: CATEGORIES[s.intentCategory].label, placeholderKind: s.vfxKind });
    }

    return {
      version: 1,
      brief: text,
      categories,
      categoryList: CATEGORY_KEYS.map(k => categories[k]),
      suggestions: allSuggestions,
      bindingDiscipline: {
        start: '在事件 actions、storyNodes.onEnterActions 或 cutscene signal 中用 set_vfx { targetId, active:true } / set_art_visible { targetId, visible:true } 开启，生成的动态特效默认 active:false（或 visible:false）以免开局剧透或空放。',
        end: 'loop 特效必须有显式关闭路径：cutscene vfx 轨道 endT 截止、cutscene 末尾 signal set_vfx active:false、或进入下一剧情节点 node_enter 规则关闭，不能只开不关。',
        reset: 'resetPlaytest 重建或重置 vfxRuntime / artRuntime 回地图初始 active / visible（编辑器与独立 HTML 共用同一运行时实现），试玩重置后所有状态闭环还原。',
        rules: ['只使用 set_vfx、set_art_visible、play_cutscene、damage_area 与演出轨道，不写入任何脚本/eval/code 字段。'],
      },
      quietSegments: quietList,
      assetRequirements: [...assetMap.values()],
      budgetGuidance: {
        limits: getLimits(),
        rules: [
          '优先生成绑定了事件的核心反馈特效（Primary/Secondary Read），预算不足时先砍无事件绑定的装饰性氛围粒子。',
          '单个发射器 count <= 300，全图估算粒子总数 <= 2400；单组 scatter <= 400 实例，总实例 <= 1600；art+vfx 数量与组件数遵守 ART_BUDGET_LIMITS。',
          '生成后必须跑 WorkbenchValidate.validate 与 WorkbenchGeometry.validateTriggerRules 自检 0 新增错误，并通过 analyzeArtVfxCompleteness 复查需求表。',
        ],
      },
      summary: `已解析四类视觉编排建议（氛围/反馈/剧情/引导），识别 ${quietList.length} 个安静或纯探索豁免段落；所有动态 loop 特效均要求开启与关闭成对绑定。`,
    };
  }

  // ================= Declarative map composer (pure, deep-copy, idempotent) =================
  function composeArtVfxForMap(mapData, brief = '', opts = {}) {
    const input = mapData && typeof mapData === 'object' ? mapData : {};
    const out = deepClone(input);
    const warnings = [];
    const limits = getLimits();
    out.vfx = asArr(out.vfx);
    out.art = asArr(out.art);
    out.cutscenes = asArr(out.cutscenes);
    out.events = asArr(out.events);

    const allExistingIds = new Set();
    const collectIds = (arr) => asArr(arr).forEach(x => { if (x?.id) allExistingIds.add(x.id); });
    ['rooms', 'objects', 'enemies', 'doors', 'windows', 'routes', 'stairs', 'water', 'events', 'links', 'art', 'vfx', 'storyNodes', 'cutscenes'].forEach(k => collectIds(out[k]));
    collectIds(out.terrain?.surfaces);

    let compiled = null;
    try { if (root.WorkbenchTerrain?.compileTerrain && asArr(out.terrain?.surfaces).length) compiled = root.WorkbenchTerrain.compileTerrain(out); } catch (_) {}

    const budget = budgetInfo(out, limits);
    const maxNewVfx = Number.isFinite(opts.maxNewVfx) ? opts.maxNewVfx : 22;
    const maxNewArt = Number.isFinite(opts.maxNewArt) ? opts.maxNewArt : 10;
    const maxNewCutscenes = Number.isFinite(opts.maxNewCutscenes) ? opts.maxNewCutscenes : 8;
    let addedVfx = 0, addedArt = 0, addedCutscenes = 0, addedEvents = 0;
    let particleEstimate = budget.totalParticlesEstimate;
    let artTotalWithVisual = budget.artWithVisualCount;

    const canAddVfxItem = (count) => {
      const c = clamp(Math.round(num(count, 32)), 8, limits.maxParticlesPerVfx);
      return out.vfx.length < limits.maxVfxItems && addedVfx < maxNewVfx &&
        (particleEstimate + c) <= limits.maxTotalParticles;
    };
    const canAddArtItem = () => artTotalWithVisual < limits.maxArtItems && addedArt < maxNewArt;
    const canAddCs = () => out.cutscenes.length < 80 && addedCutscenes < maxNewCutscenes;

    const hasSetVfx = (list, targetId, on) => asArr(list).some(a => a?.type === 'set_vfx' && a.targetId === targetId && (a.active !== false) === Boolean(on));
    const pushSetVfx = (listOwner, key, targetId, on) => {
      if (!Array.isArray(listOwner[key])) listOwner[key] = [];
      if (!hasSetVfx(listOwner[key], targetId, on)) listOwner[key].push({ type: 'set_vfx', targetId, active: Boolean(on) });
    };
    const hasCsAction = (list, cid) => asArr(list).some(a => a?.type === 'play_cutscene' && (a.cutsceneId || a.targetId) === cid);
    const pushPlayCs = (listOwner, key, cid) => {
      if (!Array.isArray(listOwner[key])) listOwner[key] = [];
      if (!hasCsAction(listOwner[key], cid)) listOwner[key].push({ type: 'play_cutscene', cutsceneId: cid });
    };
    const hasArtVis = (list, targetId, vis) => asArr(list).some(a => a?.type === 'set_art_visible' && a.targetId === targetId && (a.visible !== false) === Boolean(vis));
    const pushArtVis = (listOwner, key, targetId, vis) => {
      if (!Array.isArray(listOwner[key])) listOwner[key] = [];
      if (!hasArtVis(listOwner[key], targetId, vis)) listOwner[key].push({ type: 'set_art_visible', targetId, visible: Boolean(vis) });
    };

    const vfxStyleFor = (row) => {
      const text = `${row.title} ${row.visualIntent} ${row.triggerCondition?.description || ''}`;
      if (row.category === 'visual_guidance') return { kind: 'beam_trail', color: '#ffd166', secondaryColor: '#fff3c4', radius: 5.2, count: 16, opacity: 0.55, speed: 0.8, assetType: '远景地标光柱半透明渐变材质', assetDesc: '竖向 UV 滚动 + 顶端渐隐的引导光柱材质' };
      if (row.category === 'story_performance') return { kind: 'magic_circle', color: '#b98cff', secondaryColor: '#f3e8ff', radius: 3.5, count: 40, opacity: 0.88, speed: 1.1, assetType: '剧情法阵序列帧与符文贴图', assetDesc: '多层旋转符文 + 聚能亮边贴图，支持缩放强度曲线' };
      if (/解锁|封印|unlock/i.test(text)) return { kind: 'ring_wave', color: '#ffd166', secondaryColor: '#fff7d6', radius: 4.2, count: 24, opacity: 0.85, speed: 1.5, assetType: '解锁扩散冲击环贴图材质', assetDesc: '外扩能量波纹与边缘辉光材质，支持一次性爆发后快速消散' };
      return { kind: 'magic_circle', color: '#39f0d8', secondaryColor: '#d8fffa', radius: 2.8, count: 36, opacity: 0.86, speed: 1.25, assetType: '机关激活法阵/能量环贴图', assetDesc: '高对比青色能量环贴图，激活时高亮、随后回落为常亮弱光' };
    };

    const nodes = asArr(out.storyNodes);
    const nodeIndexOf = (id) => nodes.findIndex(n => n.id === id);
    const findNextNode = (node) => {
      const i = nodeIndexOf(node.id);
      if (i < 0 || !nodes.length) return null;
      // Prefer nodes that declare this node as prereq, else next node in list order.
      return nodes.find((n, idx) => idx !== i && asArr(n.prereqs).includes(node.id)) || nodes[i + 1] || null;
    };
    const findNodeById = id => nodes.find(n => n.id === id) || null;

    // Add one feedback VFX + short deterministic cutscene and bind to its real trigger actions.
    const bindRow = (row) => {
      const style = vfxStyleFor(row);
      const count = style.count;
      if (!canAddVfxItem(count)) { warnings.push(`预算已满，跳过为「${row.title}」新增 ${style.kind} 占位特效`); return; }

      const keyHash = hashStr(row.id);
      const keySlug = cleanIdPart(row.storyNodeId || row.ruleId || row.id, 22);
      const vfxId = uniqueId(`avd_vfx_${keySlug}_${keyHash}`, allExistingIds);
      const pos = asArr(row.position).slice(0, 3);
      const x = num(pos[0]), z = num(pos[1]);
      const gy = groundYAt(out, x, z, num(pos[2], 0), compiled);
      const vy = round2(gy + (style.kind === 'magic_circle' ? 0.06 : 0.05));

      const vfxItem = {
        id: vfxId,
        name: `${CATEGORIES[row.category]?.short || '视觉'}占位·${(row.storyNodeTitle || row.title || '').slice(0, 14)}`,
        kind: style.kind,
        position: [round2(x), round2(z), vy],
        groundSnap: true,
        radius: style.radius,
        count,
        color: style.color,
        secondaryColor: style.secondaryColor,
        size: 0.24,
        speed: style.speed,
        opacity: style.opacity,
        loop: row.category==='space_atmosphere' || row.category==='visual_guidance',
        ...(['gameplay_feedback','story_performance'].includes(row.category)?{durationSec:style.kind==='ring_wave' ? .85 : 1.5}:{}),
        active: false,
        seed: 100 + (parseInt(keyHash.slice(0, 4), 36) % 900),
        intentCategory: row.category,
        purpose: row.visualIntent,
        assetHint: { assetType: style.assetType, description: style.assetDesc, priority: row.formalAssetNeed?.priority || 'medium' },
      };
      out.vfx.push(vfxItem);
      addedVfx += 1;
      particleEstimate += count;

      // Locate the REAL trigger list to append on-actions to.
      let ownerList = null;
      if (row.triggerCondition?.ruleId) {
        ownerList = [...asArr(out.events), ...asArr(out.links)].find(r => r.id === row.triggerCondition.ruleId) || null;
      }
      const storyNode = row.storyNodeId ? findNodeById(row.storyNodeId) : null;

      // Generate short non-hijacking cutscene for fixed lifecycle + previewable track (camera track only for story beats).
      let csId = null;
      if (canAddCs()) {
        csId = uniqueId(`avd_cs_${keySlug}_${keyHash}`, allExistingIds);
        const dur = row.category === 'story_performance' ? 5.0 : 4.2;
        const tracks = [
          { type: 'vfx', targetId: vfxId, t: 0.05, endT: round2(dur - 0.35), action: 'start' },
          { type: 'subtitle', t: 0.05, endT: round2(dur - 0.35), speaker: CATEGORIES[row.category]?.label || '视觉反馈', text: row.visualIntent.slice(0, 72), mood: row.category === 'gameplay_feedback' && DAMAGE_HINT_RE.test(row.title + row.visualIntent) ? 'alert' : 'normal' },
          { type: 'signal', t: round2(dur - 0.2), onceOnSkip: true, actions: [{ type: 'set_vfx', targetId: vfxId, active: false }] },
        ];
        if (row.category === 'story_performance') {
          tracks.unshift({
            type: 'camera',
            keyframes: [
              { t: 0, pos: [round2(x - 8), round2(z - 11), round2(vy + 7)], lookAt: [round2(x), round2(z), round2(gy + 1.2)], fov: 42, ease: 'easeOut' },
              { t: dur, pos: [round2(x - 5.5), round2(z - 9), round2(vy + 5.5)], lookAt: [round2(x), round2(z), round2(gy + 1.3)], fov: 38, ease: 'easeInOut' },
            ],
          });
        }
        out.cutscenes.push({
          id: csId, name: `反馈演出·${(row.storyNodeTitle || row.title || '').slice(0, 16)}`,
          duration: dur, skippable: true, once: false, returnControl: true, tracks,
        });
        addedCutscenes += 1;
      }

      if (ownerList) {
        if (!Array.isArray(ownerList.actions)) ownerList.actions = [];
        pushSetVfx(ownerList, 'actions', vfxId, true);
        if (csId) pushPlayCs(ownerList, 'actions', csId);
      }
      if (storyNode) {
        // Avoid auto-firing onEnter loop on trivial explore rows unless storyNode is required; row itself is required.
        pushSetVfx(storyNode, 'onEnterActions', vfxId, true);
        if (csId) pushPlayCs(storyNode, 'onEnterActions', csId);
        // Extra explicit end binding on non-instant completion OR paired node completion.
        if (asArr(storyNode.objectives).some(o => o?.type && o.type !== 'enter_zone')) {
          pushSetVfx(storyNode, 'onCompleteActions', vfxId, false);
        } else if (!csId) {
          // Fallback closure on next node enter via declarative event rule when cutscene not added.
          const nextN = findNextNode(storyNode);
          if (nextN) {
            const offRuleId = uniqueId(`avd_ev_off_${cleanIdPart(nextN.id, 24)}_${keyHash}`, allExistingIds);
            out.events.push({ id: offRuleId, name: `关闭引导特效·${storyNode.title || storyNode.id}`, triggerType: 'node_enter', from: [nextN.id], actions: [{ type: 'set_vfx', targetId: vfxId, active: false }] });
            addedEvents += 1;
          }
        }
      }

      // Story performance optional visible key-prop art reveal bound to same real trigger.
      if (row.category === 'story_performance' && canAddArtItem() && opts.addStoryProps !== false) {
        const artId = uniqueId(`avd_art_relic_${keySlug}_${keyHash}`, allExistingIds);
        out.art.push({
          id: artId, name: `剧情关键物占位·${(storyNode?.title || '').slice(0, 10)}`,
          kind: 'crystal', position: [round2(x + 1.2), round2(z), round2(gy)], groundSnap: true,
          visible: false, seed: 77, collision: { solid: false, walkable: false },
          material: { color: '#7b61ff', accent: '#c4b5fd', emissive: '#9b6bff', emissiveIntensity: 0.85 },
          components: [
            { shape: 'cylinder', radius: 0.55, height: 0.35, offset: [0, 0.17, 0] },
            { shape: 'crystal_spire', radius: 0.42, height: 2.1, count: 4, offset: [0, 0.35, 0] },
            { shape: 'glow_core', radius: 0.28, offset: [0, 2.6, 0] },
          ],
          light: { type: 'point', color: '#a78bfa', intensity: 1.6, distance: 10, flicker: 0.12 },
          intentCategory: 'story_performance',
          visualIntent: `关键剧情道具/封印核心显现占位：表达「${row.title}」中叙事状态已改变`,
          assetHint: { assetType: '关键剧情道具高精度网格与自发光材质', description: '替换程序化石座+晶簇组合为正式剧情道具，配独立出现光效与音效同步点', priority: 'high' },
        });
        addedArt += 1;
        artTotalWithVisual += 1;
        // Persistent world-state reveal: art starts hidden (visible:false) and is shown by the real trigger.
        if (ownerList) pushArtVis(ownerList, 'actions', artId, true);
        if (storyNode) pushArtVis(storyNode, 'onEnterActions', artId, true);
      }
    };

    // Analyze initial missing items and bind them first (gameplay/story priorities first).
    const initialAnalysis = analyzeArtVfxCompleteness(out, { brief, requireGuidance: opts.requireGuidance });
    const priorityRank = r => (r.category === 'gameplay_feedback' ? 0 : (r.category === 'story_performance' ? 1 : (r.category === 'visual_guidance' ? 2 : 3)));
    const sortedMissing = [...initialAnalysis.missingItems].sort((a, b) => priorityRank(a) - priorityRank(b));
    for (const row of sortedMissing) bindRow(row);

    // Region-bound atmosphere layer (only when brief asks for atmosphere or opts.forceAtmosphere).
    const plan = planArtVfxForBrief(brief, out.meta?.designIntent || null, opts);
    if ((plan.categories.space_atmosphere.requested || opts.forceAtmosphere) && opts.addAtmosphere !== false) {
      const rawCandidates = nodes.filter(n => n && (ATMOS_RE.test(`${n.title || ''} ${n.description || ''}`) || n.kind === 'explore' || n.kind === 'intro'));
      const candidates = rawCandidates.filter(n => Boolean(findNextNode(n)) || asArr(n.objectives).some(o => o?.type && o.type !== 'enter_zone'));
      const pool = candidates.length ? candidates : nodes.filter(n => Boolean(findNextNode(n))).slice(0, 1);
      for (const n of pool.slice(0, 3)) {
        if (!n?.id) continue;
        const detId = `avd_atmo_${cleanIdPart(n.id, 30)}`;
        if (out.vfx.some(v => v.id === detId || (v.intentCategory === 'space_atmosphere' && asArr(n.onEnterActions).some(a => a.targetId === v.id)))) continue;
        const kind = /余烬|火|火星|embers/i.test(brief) ? 'embers' : (/雪|叶|飘落|孢子|尘埃/.test(brief) ? 'particles' : 'fog_patch');
        const count = kind === 'fog_patch' ? 28 : 40;
        if (!canAddVfxItem(count)) { warnings.push('预算不足，跳过额外的区域氛围占位粒子'); break; }
        const pos = Array.isArray(n.position) ? n.position : [0, 0, 0];
        const gy = groundYAt(out, num(pos[0]), num(pos[1]), num(pos[2], 0), compiled);
        out.vfx.push({
          id: detId, name: `区域氛围占位·${(n.title || n.id).slice(0, 12)}`, kind,
          position: [round2(num(pos[0])), round2(num(pos[1])), round2(gy + (kind === 'fog_patch' ? 0.1 : 0.4))],
          groundSnap: true, radius: kind === 'fog_patch' ? 10 : 8, count,
          color: kind === 'embers' ? '#ffb36b' : '#b7d8d2', size: kind === 'fog_patch' ? 2.2 : 0.22,
          speed: kind === 'fog_patch' ? 0.25 : 0.4, opacity: kind === 'fog_patch' ? 0.26 : 0.65,
          loop: true, active: false,
          intentCategory: 'space_atmosphere',
          purpose: `随「${n.title || n.id}」区域进入开启的低对比氛围粒子，离开/进入下一节点关闭，烘托空间深度`,
          assetHint: { assetType: kind === 'fog_patch' ? '软粒子体积雾贴图' : '飘落微粒序列帧材质', description: '低亮度环境氛围层，需开启软粒子与深度淡出', priority: 'low' },
        });
        addedVfx += 1;
        particleEstimate += count;
        pushSetVfx(n, 'onEnterActions', detId, true);
        const nextN = findNextNode(n);
        if (nextN) pushSetVfx(nextN, 'onEnterActions', detId, false);
        else pushSetVfx(n, 'onCompleteActions', detId, false);
      }
    }

    // Ensure nodes with explicit cutsceneId actually play it on enter (runtime only auto-plays play_cutscene actions).
    for (const n of nodes) {
      if (n?.cutsceneId && out.cutscenes.some(c => c.id === n.cutsceneId) && !hasCsAction(n.onEnterActions, n.cutsceneId)) {
        pushPlayCs(n, 'onEnterActions', n.cutsceneId);
      }
    }

    // Self-check with real validators and budget; rollback additions if we introduce new errors.
    const countRuleErrors = (m) => {
      try { return root.WorkbenchGeometry?.validateTriggerRules ? root.WorkbenchGeometry.validateTriggerRules(m) : []; }
      catch (e) { return [{ code: 'exception', msg: String(e?.message || e) }]; }
    };
    const runValidate = (m) => {
      try {
        if (root.WorkbenchValidate?.validate) return root.WorkbenchValidate.validate(m);
        if (root.WorkbenchNextGen?.validateNextGen) {
          const nv = root.WorkbenchNextGen.validateNextGen(m);
          return { errors: nv.errors || [], warnings: nv.warnings || [] };
        }
      } catch (e) { return { errors: [{ code: 'validate-exception', msg: String(e?.message || e) }], warnings: [] }; }
      return { errors: [], warnings: [] };
    };

    const baseVal = runValidate(input);
    const baseRuleErr = countRuleErrors(input);
    let val = runValidate(out);
    let ruleErr = countRuleErrors(out);
    const addedIds = new Set([...out.vfx.map(v => v.id).filter(id => !asArr(input.vfx).some(x => x.id === id)),
      ...out.art.map(a => a.id).filter(id => !asArr(input.art).some(x => x.id === id)),
      ...out.cutscenes.map(c => c.id).filter(id => !asArr(input.cutscenes).some(x => x.id === id))]);
    const newRuleIds = new Set(out.events.map(e => e.id).filter(id => !asArr(input.events).some(x => x.id === id)));

    if (val.errors.length > baseVal.errors.length || ruleErr.length > baseRuleErr.length ||
        [...val.errors, ...ruleErr].some(e => addedIds.has(String(e?.id)) || newRuleIds.has(String(e?.id)))) {
      warnings.push('自检发现新增视觉元素触发校验错误，已自动回退本次新增编排以保证地图零新增错误');
      out.vfx = deepClone(asArr(input.vfx));
      out.art = deepClone(asArr(input.art));
      out.cutscenes = deepClone(asArr(input.cutscenes));
      out.events = deepClone(asArr(input.events));
      out.storyNodes = deepClone(asArr(input.storyNodes));
      out.links = deepClone(asArr(input.links));
      val = runValidate(out);
      ruleErr = countRuleErrors(out);
    }

    if (!budgetInfo(out, limits).ok) warnings.push('警告：编排后预算检查接近或达到上限，请通过 analyzeArtVfxCompleteness().budget 复核');
    // Non-enumerable diagnostics: keeps deepStrictEqual / JSON idempotency checks clean.
    try {
      Object.defineProperty(out, 'artVfxReport', {
        enumerable: false,
        configurable: true,
        value: {
          addedVfx: out.vfx.length - asArr(input.vfx).length,
          addedArt: out.art.length - asArr(input.art).length,
          addedCutscenes: out.cutscenes.length - asArr(input.cutscenes).length,
          addedEvents: out.events.length - asArr(input.events).length,
          validationErrorCount: val.errors.length,
          triggerRuleErrorCount: ruleErr.length,
          warnings,
          completeness: analyzeArtVfxCompleteness(out, { brief }).completenessScore,
        },
      });
    } catch (_) {}
    return out;
  }

  // Concise Chinese markdown summary for Agent replies and design review packets.
  function formatRequirementTableMarkdown(table) {
    const rows = Array.isArray(table) ? table : [];
    const statusLabel = { bound: '已绑定', missing_feedback: '待补齐', quiet_no_fx_needed: '安静豁免' };
    const catLabel = key => CATEGORIES[key]?.label || key;
    const lines = [
      '| 剧情节点 | 类别 | 需求/占位 | 触发条件 | 时长 | 绑定状态 | 正式资产需求 |',
      '|---|---|---|---|---|---|---|',
    ];
    for (const r of rows.slice(0, 40)) {
      const nodeTitle = r.storyNodeTitle ? `${r.storyNodeTitle}${r.storyNodeId ? ` (${r.storyNodeId})` : ''}` : '—';
      const ph = r.placeholder?.present ? (r.placeholder.kindLabels || []).slice(0, 3).join('、') || '有占位' : '无占位';
      const dur = r.durationSec ? `${r.durationSec.value}s${r.durationSec.estimated ? '（估计）' : ''}` : '—';
      const asset = r.formalAssetNeed?.needed ? `${r.formalAssetNeed.priority || 'medium'}: ${r.formalAssetNeed.assetType || ''}` : '无需专属资产';
      lines.push(`| ${nodeTitle} | ${catLabel(r.category)} | ${r.title} / ${ph} | ${(r.triggerCondition?.description || '').replace(/\|/g, '/')} | ${dur} | ${statusLabel[r.status] || r.status}（${r.boundByEvent ? '事件绑定' : '非事件绑定'}） | ${asset} |`);
    }
    if (!rows.length) lines.push('| — | — | 暂无需求条目 | — | — | — | — |');
    return lines.join('\n');
  }

  const api = {
    VERSION: '1.0.0',
    CATEGORIES: deepClone(CATEGORIES),
    planArtVfxForBrief,
    composeArtVfxForMap,
    analyzeArtVfxCompleteness,
    formatRequirementTableMarkdown,
  };
  root.WorkbenchArtVfxDirector = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
