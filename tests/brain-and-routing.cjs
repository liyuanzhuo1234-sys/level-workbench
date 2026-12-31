'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const assert = require('node:assert/strict');

const rootDir = path.resolve(__dirname, '..');
const readPlugin = name => fs.readFileSync(path.join(rootDir, 'plugin', name), 'utf8');

(async () => {
  // Simulated Cindy host storage (explicitly distinguished from live Cindy host in reports)
  const dataStore = new Map();
  const workdirStore = new Map();
  const libStore = new Map();
  const messages = [];

  const cindy = {
    fs: async req => {
      const store = req.root === 'workdir' ? workdirStore : dataStore;
      if (req.op === 'read') {
        if (!store.has(req.path)) return { ok: false, errorCode: 'ENOENT' };
        return { ok: true, content: store.get(req.path) };
      }
      if (req.op === 'write') {
        store.set(req.path, req.content);
        if (req.root === 'workdir') {
          const outPath = path.join(rootDir, req.path);
          fs.mkdirSync(path.dirname(outPath), { recursive: true });
          fs.writeFileSync(outPath, req.encoding === 'base64' ? Buffer.from(req.content, 'base64') : req.content, req.encoding === 'base64' ? undefined : 'utf8');
        }
        return { ok: true, bytes: Buffer.byteLength(String(req.content || ''), 'utf8') };
      }
      if (req.op === 'delete') {
        store.delete(req.path);
        return { ok: true };
      }
      return { ok: true };
    },
    library: async req => {
      if (req.op === 'open') return { ok: true };
      if (req.op === 'write') { libStore.set(req.path, req.content); return { ok: true, path: req.path }; }
      return { ok: true };
    },
    tasks: { create: async () => ({ taskId: 'sim-task', revision: 0 }), send: async () => {} },
  };
  class Channel { postMessage(m) { messages.push(m); } }
  const brain = { cindy, BroadcastChannel: Channel, console, setTimeout, clearTimeout, TextEncoder, TextDecoder, Buffer };
  brain.window = brain;
  vm.runInNewContext(readPlugin('main.js').replace('    startBrain();', '    root.test={handleTool,handleUiRequest};'), brain);
  const { handleTool } = brain.test;

  // === 1. Knowledge Routing Regression (NextGen + Scope Isolation) ===
  const rCave = await handleTool('plan_design_intent', { brief: '设计一个暗黑式斜俯视地下洞穴关卡，带曲折地形、高低差与首领预警战', stage: 'plan' });
  const caveModIds = (rCave.result?.skillRoute?.recommendedManuals || []).map(m => m.id);
  const caveUpIds = (rCave.result?.skillRoute?.recommendedUpstreamSkills || []).map(s => s.id);
  assert(caveModIds.includes('isometric-arpg'), `Expected isometric-arpg in ${caveModIds}`);
  assert(caveModIds.includes('natural-terrain'), `Expected natural-terrain in ${caveModIds}`);
  assert(caveUpIds.includes('camera-systems') || caveUpIds.includes('procedural-gen'), `Expected camera/procedural upstream skills in ${caveUpIds}`);

  const rVfx = await handleTool('plan_design_intent', { brief: '在当前关卡祭坛处生成弯曲的枯树、发光晶体、旋转魔法阵粒子特效和一段 5 秒镜头切换过场演出', stage: 'patch' });
  const vfxModIds = (rVfx.result?.skillRoute?.recommendedManuals || []).map(m => m.id);
  assert(vfxModIds.includes('procedural-3d-art'), `Expected procedural-3d-art in ${vfxModIds}`);
  assert(vfxModIds.includes('realtime-vfx'), `Expected realtime-vfx in ${vfxModIds}`);
  assert(vfxModIds.includes('interactive-cinematics'), `Expected interactive-cinematics in ${vfxModIds}`);

  // Narrow property edit MUST NOT dump unrelated genre playbooks
  const rNarrow = await handleTool('plan_design_intent', { brief: '把北窗的窗台高度改成 1.1m', stage: 'patch' });
  assert(['property_edit', 'component_edit'].includes(rNarrow.result?.skillRoute?.taskScope));
  assert.equal((rNarrow.result?.skillRoute?.recommendedManuals || []).length, 0, 'Narrow property edit must not load unrelated playbooks');

  // Pure architecture MUST NOT fall back to ARPG
  const rArch = await handleTool('plan_design_intent', { brief: '设计一座带中庭采光井的双层医院建筑', stage: 'plan' });
  assert(!((rArch.result?.skillRoute?.recommendedManuals || []).some(m => m.id === 'arpg' || m.id === 'isometric-arpg')), 'Pure architecture must not fall back to ARPG');

  // Search across the new modules verbatim
  const qSearch = await handleTool('query_knowledge_skills', { mode: 'search', query: 'isometric_arpg', scope: 'workbench' });
  const qHits = qSearch.result?.results || qSearch.result?.matches || qSearch.result?.hits || [];
  assert(qSearch.ok && qHits.length >= 1, `Search should hit new manuals: ${JSON.stringify(qSearch.result).slice(0, 260)}`);
  console.log('1. Knowledge routing, scope isolation & search passed');

  // === 2. Full Cindy Tool Lifecycle: Create 3 Distinct Maps -> Patch Art/VFX/Cutscene -> Save/Reload -> Export HTML/Unity/UE/GLB/JSON ===
  const { LevelPipeline: L } = brain;
  const sbsTable='Character Speaking\t\tDialog-cn\n守卫\t飘窗对白\t看，两盏灯。\n旅人\t闲话对白\t"灯下\n有人。"\n/\t/\t/\n旅人\t全屏对白\t这扇门，交给我。';
  const plan=await handleTool('plan_design_intent',{brief:'按 SBS 设计副本',sbsTable});
  assert(plan.ok,plan.message);
  const standard=plan.result.interactionStandard;
  assert.equal(standard.example.dialogue.trigger.sourceId,standard.example.storyNodeFields.guideTargetId);
  assert.equal(standard.example.npc.id,standard.example.dialogue.trigger.sourceId);
  assert.equal(plan.result.skillRoute.localManualReads.sections[0].section,'本体交互与试玩验收');
  for (const brief of ['询问天使', 'SBS', 'talk to a villager', '接任务', '调整对话标记']) {
    const {result:route}=await handleTool('query_knowledge_skills',{mode:'route',stage:'patch',brief});
    assert.equal(route.localManualReads.sections[0].section,'本体交互与试玩验收',brief);
    assert(route.interactionStandard.example.dialogue.trigger.type==='interact');
  }
  const lean=(await handleTool('query_knowledge_skills',{mode:'route',brief:'修复交互点',stage:'patch',readLocalSections:false})).result;
  assert(lean.interactionStandard.rule && !lean.localManualReads.sections.length);
  const np=plan.result.narrativePlan;
  assert.equal(np.mode,'document');
  assert.equal(np.sbs.dialogues.length,2);
  assert.equal(np.sbs.dialogues[0].lines[1].text,'灯下\n有人。');
  assert.equal(np.sbs.dialogues.flatMap(d=>d.lines.map(l=>l.style)).join(','),'floating,casual,fullscreen');
  assert.equal((await handleTool('plan_design_intent',{brief:'SBS',sbsTable:sbsTable.replace('闲话对白','未知样式')})).errorCode,'SBS_INVALID');
  assert.equal((await handleTool('plan_design_intent',{brief:'SBS',sbsTable,flowSource:{items:[]}})).errorCode,'SBS_SOURCE_MISMATCH');
  // No design checklist supplied by the caller.
  const session_context = {session_id:'isolated-short-brief'};
  for (const brief of ['暗黑式','暗黑破坏神','暗黑IV','大菠萝','Diablo-like','D2R','刷宝地牢','loot ARPG']) {
    const {result:r} = await handleTool('plan_design_intent',{brief,session_context});
    assert.equal(r.designIntent.genre,'isometric-arpg',brief);
    assert.equal(r.skillRoute.localManualReads.sections[0].section,'本体交互与试玩验收');
    assert.equal(r.narrativePlan.mode,'autonomous');
    assert(r.adventurePlan?.guide && r.adventurePlan.combat && r.adventurePlan.branch,brief+' '+r.skillRoute.taskScope);
    const read = r.skillRoute.localManualReads.sections.filter(s=>s.returnedChars>0).map(s=>s.id);
    for(const path of ['MANUAL.md','genres/isometric-arpg.md','craft/interactive-cinematics.md']) assert(read.includes('level-design/'+path),brief+JSON.stringify(read));
  }
  for (const brief of ['只改暗黑风格配色','不要暗黑破坏神，做潜入','暗黑色背景','D3.js']) {
    assert(!(await handleTool('plan_design_intent',{brief})).result.adventurePlan,brief);
  }
  const narrow=await handleTool('query_knowledge_skills',{mode:'route',brief:'暗黑式关卡只改一个门',stage:'patch'});
  assert(!narrow.result.adventurePlan);
  const omitted=await handleTool('plan_design_intent',{brief:'暗黑式，纯探索，第一人称，不要主线虚线，单线'});
  const op=omitted.result.adventurePlan;
  assert(op && !op.guide && !op.combat && !op.branch && op.camera==='first_person');
  const testDraft=L.buildOfflineDraftFromBrief('森林溪谷',{seed:19}).data;
  delete testDraft.meta.designIntent;
  delete testDraft.meta.camera;
  delete testDraft.meta.combat;
  delete testDraft.meta.questGuide;
  const blank=await handleTool('create_or_update_map',{key:'style-only',mapJson:testDraft,openCanvas:false,session_context});
  assert(blank.ok && blank.result.adventureReview?.gaps.length,JSON.stringify(blank).slice(0,200));
  const docCtx={session_id:'sbs-import'};
  const fragment='守卫\t飘窗对白\t看，两盏灯。';
  const sheet=(await handleTool('plan_design_intent',{brief:'按文档制作',sbsTable:fragment,session_context:docCtx})).result.narrativePlan.sbs;
  const merged=JSON.parse(JSON.stringify(testDraft));
  merged.dialogues=sheet.dialogues;
  merged.dialogues[0].trigger={type:'interact',sourceId:merged.objects[0].id};
  merged.meta.flowManifest=sheet.flowManifest;
  merged.meta.flowSource=sheet.flowSource;
  merged.meta.flowManifest.items.push({id:'extra',kind:'beat',summary:'保留原文之外的场景要求',status:'implemented',bindings:{objectIds:[merged.objects[0].id]}});
  merged.meta.flowSource.items.push({id:'extra',kind:'beat'});
  const imported=await handleTool('create_or_update_map',{key:'sbs-import',mapJson:merged,session_context:docCtx,openCanvas:false});
  assert(imported.ok,JSON.stringify(imported).slice(0,500));
  assert.equal((await handleTool('get_map',{key:'sbs-import',includeJson:true})).result.mapJson.meta.flowSource.items.length,2);
  const artSearch=await handleTool('plan_design_intent',{mapKey:'style-only',poiQuery:'灯',brief:'检索灯具'});
  assert(artSearch.ok);
  assert.equal((await handleTool('get_map',{key:'style-only'})).result.revision,blank.result.revision);
  const stored=(await handleTool('get_map',{key:'style-only',includeJson:true})).result.mapJson.meta;
  assert(stored.questGuide===true && stored.combat.enabled && stored.camera.defaultPlayMode==='isometric_arpg');
  const explicit=await handleTool('create_or_update_map',{key:'style-overrides',mapJson:{...testDraft,meta:{...testDraft.meta,camera:{defaultPlayMode:'first_person'},combat:{enabled:false},questGuide:false}},openCanvas:false,session_context});
  assert(explicit.ok);
  const overrides=(await handleTool('get_map',{key:'style-overrides',includeJson:true})).result.mapJson.meta;
  assert(overrides.questGuide===false && !overrides.combat.enabled && overrides.camera.defaultPlayMode==='first_person');
  console.log('Short brief routing, manual reads, exclusions, defaults and advisory gaps passed');
  const archetypes = [
    ['forest-valley', '自然森林溪谷 斜俯视 ARPG 关卡', 101],
    ['winding-cave', '包含曲折洞穴和高低差的地下关卡', 202],
    ['narrative-courtyard', '带庭院及室内建筑的暗黑剧情关卡', 303],
  ];

  for (const [key, brief, seed] of archetypes) {
    const built = L.buildOfflineDraftFromBrief(brief, { seed });
    const created = await handleTool('create_or_update_map', { key, mapJson: built.data, openCanvas: false });
    assert(created.ok, `create_or_update_map failed for ${key}: ${JSON.stringify(created)}`);
    assert.equal(created.result.revision, 1);

    // Patch: add a new procedural crystal prop, dynamic magic circle VFX, and a multi-track cutscene + mark a node approved
    const patched = await handleTool('apply_patch', {
      key,
      expectedRevision: 1,
      autoSnap: false,
      patch: {
        upsertArt: [{
          id: `art_custom_obelisk_${seed}`,
          name: '符文方尖碑',
          kind: 'altar',
          position: [8, 6, 0.5],
          groundSnap: true,
          collision: { solid: true, radius: 1.0, height: 2.8 },
          material: { color: '#6b6f82', emissive: '#66f0ff', emissiveIntensity: 0.9 },
          components: [{ shape: 'cylinder', radius: 1.1, height: 0.4, offset: [0, 0.2, 0] }, { shape: 'crystal_spire', radius: 0.45, height: 2.4, offset: [0, 1.4, 0] }],
          animation: { type: 'rotate', speed: 0.7, amplitude: 0.1 },
        }],
        upsertVfx: [{
          id: `vfx_custom_rune_${seed}`,
          name: '自定义汇聚符阵',
          kind: 'magic_circle',
          position: [8, 6, 0.6],
          radius: 3.4,
          count: 42,
          color: '#66f0ff',
          speed: 1.4,
          opacity: 0.88,
          active: true,
        }],
        upsertCutscenes: [{
          id: `cs_custom_reveal_${seed}`,
          name: '方尖碑启示过场',
          duration: 3.2,
          skippable: true,
          once: false,
          returnControl: true,
          tracks: [
            { type: 'camera', keyframes: [{ t: 0, pos: [2, 2, 5], lookAt: [8, 6, 1.5], fov: 42 }, { t: 3.2, pos: [12, 10, 4.5], lookAt: [8, 6, 1.5], fov: 36, ease: 'easeInOut' }] },
            { type: 'entity_transform', targetId: `art_custom_obelisk_${seed}`, keyframes: [{ t: 0, pos: [8, 6, 0.5], rotY: 0 }, { t: 3.2, pos: [8, 6, 1.1], rotY: 3.14 }] },
            { type: 'vfx', targetId: `vfx_custom_rune_${seed}`, t: 0, endT: 3.2, action: 'start' },
            { type: 'subtitle', t: 0.2, endT: 3.0, speaker: '铭文低语', text: '符文方尖碑共鸣亮起，新的路径已浮现。' },
            { type: 'signal', t: 1.5, onceOnSkip: true, actions: [{ type: 'show_message', text: '方尖碑共鸣完成！' }] },
          ],
        }],
      },
    });
    assert(patched.ok, `apply_patch failed for ${key}: ${JSON.stringify(patched)}`);
    assert.equal(patched.result.revision, 2);

    // Reload from persistent storage via get_map and verify edits survived intact
    const reloaded = await handleTool('get_map', { key, includeJson: true });
    assert(reloaded.ok);
    assert(reloaded.result.mapJson.art.some(a => a.id === `art_custom_obelisk_${seed}`));
    assert(reloaded.result.mapJson.vfx.some(v => v.id === `vfx_custom_rune_${seed}`));
    assert(reloaded.result.mapJson.cutscenes.some(c => c.id === `cs_custom_reveal_${seed}`));

    // Export standalone offline playable HTML to exports/<key>-playable.html!
    const expHtml = await handleTool('export_whitebox', {
      key,
      format: 'html',
      workdirPath: `exports/${key}-playable.html`,
      includeDebugTools: true,
      allowUnresolvedHardConstraints: true,
    });
    assert(expHtml.ok, `HTML export failed for ${key}: ${JSON.stringify(expHtml)}`);
    assert.equal(expHtml.result.exportCapabilityBoundary.offlineSelfContained, true);
    assert.equal(expHtml.result.exportCapabilityBoundary.playableRuntimeIncluded, true);
    const htmlFile = path.join(rootDir, `exports/${key}-playable.html`);
    const htmlContent = fs.readFileSync(htmlFile, 'utf8');
    assert(htmlContent.length > 500000, `Exported HTML too small: ${htmlContent.length}`);
    assert(!/<(script|link|img)[^>]+(src|href)=["']https?:\/\//i.test(htmlContent), 'Offline HTML must contain zero external script/link/img URLs');
    assert(!/fetch\(["']https?:\/\//i.test(htmlContent), 'Offline HTML must contain zero external fetch URLs');

    // Verify honest boundaries on unity, ue, glb, json exports
    for (const fmt of ['unity', 'ue', 'glb', 'json']) {
      const ex = await handleTool('export_whitebox', { key, format: fmt, allowUnresolvedHardConstraints: true });
      assert(ex.ok, `${fmt} export failed for ${key}: ${JSON.stringify(ex)}`);
      assert.equal(ex.result.exportCapabilityBoundary.playableRuntimeIncluded, false, `${fmt} must honestly report playableRuntimeIncluded=false`);
    }
    console.log(`2.${key}: create -> patch(art/vfx/cutscene) -> reload -> export(html=${(htmlContent.length / 1024).toFixed(0)}KB + unity/ue/glb/json) passed`);
  }

  console.log('ALL BRAIN, ROUTING & EXPORT TESTS PASSED!');
})().catch(e => {
  console.error(e.stack || e);
  process.exitCode = 1;
});
