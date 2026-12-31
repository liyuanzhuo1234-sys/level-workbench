'use strict';
/**
 * Level Workbench v2.2.0 — NPC Guide/Follow/Escort + Bidirectional Space + Preflight Acceptance Suite
 *
 * Covers (all real execution, no fakes):
 *  - Two structurally different levels (Level A outdoor canyon/bridge/temple approach; Level B indoor 2-story temple + outdoor yard/terrace)
 *    run on the SAME shared NPC rules in BOTH first_person and isometric_arpg.
 *  - Original acceptance items 1..6:
 *      1 lag -> stop & wait -> resume with 0 drift;
 *      2 follow/detour across irregular terrain + indoor hall + stairs + 2F gallery + bridge + terrace and back down;
 *      3 mechanism passability changes (bridge repair platform present state + door open/close) -> wait/blocked & re-path;
 *      4 story triggers on real NPC arrival / objectives, early player arrival does NOT complete escort, death/injury/blocked handling + revive recovery;
 *      5 faction isolation (no friendly attack/chase/alert, not hurt by normal player attacks, not counted in waves/clear_room/heat);
 *      6 editor vs offline standalone HTML (file://, CDP network offline) identical, reload works, AI re-edit via apply_patch preserves behavior schema.
 *  - Steer 1: bidirectional indoor/outdoor space plan binding (offline generator forest+canyon+temple interior+inner sanctum, seam reachability,
 *      negative cases: outdoor replaced by Room, indoor swallowed, open-wall bypass; legacy maps without spacePlan not force-restructured).
 *  - Steer 2: runtime capability catalog from program rules, preflight syntax/state/reference/storyNode validation, surgical-only patch, import preflight gate.
 *  - Steer 3 (integration): artVfxPlan produced at Design Intent and Art/VFX completeness analyzer reachable from core (full module suite runs in test:unit).
 *  - Pacing: companion stages from real route length / stay conditions marked as estimates, friendly NPCs excluded from combat heat & waves.
 *
 * NOT in this script (tracked as remaining handoff tasks):
 *  - Steer 4 (dialogue sequences & flow manifest verbatim fidelity) — pending implementation.
 *  - Steer 5 (P0 scene rebuild batching & static-keyed nav graph cache) — pending implementation.
 *  - Original criterion 7 (brand-new AI session via live installed plugin using natural language only) — pending install into Cindy local namespace.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const rootDir = path.resolve(__dirname, '..');
const pluginDir = path.join(rootDir, 'plugin');
const { openEditor, loadEditorMap } = require('./lib/browser-harness.cjs');
const { launchChrome } = require('./cdp-client.cjs');
const { buildLevelA, runScenarioA, buildLevelB, runScenarioB } = require('./lib/acceptance-fixtures.cjs');

const clone = o => JSON.parse(JSON.stringify(o));

function summarizeA(out) {
  const c = out.checkpoints;
  const requiredCompleted = ['sn_bridge_reach', 'sn_bridge_repaired_cross', 'sn_switch_follow', 'sn_escort_scholar', 'sn_altar'];
  const checks = {
    lagDriftZero: c.guideLagDrift === 0,
    bridgeArrivedNotFiredEarly: c.bridgeArrivedNotFiredEarly === true,
    bridgeNodeNotDoneEarly: c.bridgeNodeNotDoneEarly === true,
    rangeLeaveRuleFired: c.rangeLeaveRuleFired === true,
    guideResumedAfterLag: c.guideResumedAfterLag === 'moving',
    stillWaitingBeforeMechanism: c.stillWaitingBeforeMechanism === true,
    bridgeRepairedOverride: c.bridgeRepairedOverride === 'repaired',
    blockedTriggerFired: c.blockedTriggerFired === true,
    blockedStateBeforeGateOpen: c.blockedStateBeforeGateOpen === 'blocked',
    gateOpenedOverride: c.gateOpenedOverride === 'open',
    switchedToFollowMode: c.switchedToFollow.guide.mode === 'follow',
    followDistanceSane: c.followDistanceToPlayer < 3.5,
    allStoryNodesCompleted: requiredCompleted.every(id => c.finalAfterAltar.completed.includes(id)) && c.finalAfterAltar.failed.length === 0,
    escortEarlyPlayerNotComplete: c.escortEarlyPlayerAtGoalNotComplete === true,
    escortInjuredFailed: c.escortInjuredFailedReason === 'injured' && c.escortInjuredFailEventFired === true,
    escortNodeFailedAfterInjury: c.escortNodeFailedAfterInjury === true && c.escortNodeNotCompletedAfterInjury === true,
    escortReviveRecovery: c.escortFailedClearedAfterRevive === true && c.escortRecoveredCompleted === true,
    lagSubtitleShown: c.guideLogSummaries.some(s => s.includes('你走太远')),
    arrivalSubtitleShown: c.guideLogSummaries.some(s => s.includes('终于到了祭坛')),
    noOffBridgeGapOrNonFinite: out.npcViolations.offBridgeGapSamples.length === 0 && out.npcViolations.nonFiniteSamples.length === 0,
  };
  return { checks, failed: Object.keys(checks).filter(k => !checks[k]), parityCore: {
    completed: c.finalAfterAltar.completed.slice().sort(),
    failed: c.finalAfterAltar.failed.slice().sort(),
    lagGuide: c.lag.guide,
    bridgeComp: c.atBridgeStay.guide,
    finalGuide: c.finalAfterAltar.guide,
    scholarFinal: c.escortScholarFinal,
    followDistanceToPlayer: c.followDistanceToPlayer,
  } };
}

function summarizeB(out) {
  const c = out.checkpoints;
  const checks = {
    topTerraceCompNear: c.companionDistAtTerrace < 6.5 && c.topTerrace.comp.y > 3.2,
    backOn1FCompNear: c.companionDistAtBottom < 6.5 && c.backOn1F.comp.y < 1.0,
    npcPausedByZone: c.npcPausedByZone.paused === true || c.npcPausedByZone.aiState === 'idle',
    npcResumedByZone: c.npcResumedByZone.paused === false && c.npcResumedByZone.mode === 'follow',
    doorClosedBlockedOutside: c.doorClosedOverride === 'closed' && c.npcXWhileDoorClosed < -0.1,
    doorOpenAfterLever: c.doorOpenAfterLever === 'open',
    npcFollowAfterDoorOpen: c.npcDistAfterDoorOpen < 5.5,
    friendlyHpUnchanged: c.friendlyHpUnchangedAfterPlayerAttack === true,
    alertSwitchFiredFriendlyCalm: c.alertSwitchFired === true && c.friendlyNeverAlertedByAlertAction === true,
    npcInteractTalk: c.npcInteractTalkFired === true && c.npcStillAliveAfterInteract === true,
    clearRoomHostilesOnly: c.clearRoomFiredWithFriendlyAlive === true,
    waveHostilesOnly: c.waveHostilesSpawned === true,
    killAllHostilesOnly: c.killAllTriggeredAfterKillingHostiles === true,
    noWallClipStep: out.maxNpcStepPlanDist < 0.4,
  };
  return { checks, failed: Object.keys(checks).filter(k => !checks[k]), parityCore: {
    topComp: c.topTerrace.comp,
    botComp: c.backOn1F.comp,
    topPlayer: c.topTerrace.player,
    botPlayer: c.backOn1F.player,
    doorX: c.npcXWhileDoorClosed,
    doorAfter: c.npcDistAfterDoorOpen,
    maxStep: out.maxNpcStepPlanDist,
  } };
}

function makeBrainSandbox() {
  const dataStore = new Map();
  const workdirStore = new Map();
  const libStore = new Map();
  const cindy = {
    fs: async req => {
      const store = req.root === 'workdir' ? workdirStore : dataStore;
      if (req.op === 'read') {
        if (!store.has(req.path)) return { ok: false, errorCode: 'ENOENT' };
        return { ok: true, content: store.get(req.path) };
      }
      if (req.op === 'write') {
        store.set(req.path, req.content);
        return { ok: true, bytes: Buffer.byteLength(String(req.content || ''), 'utf8') };
      }
      if (req.op === 'delete') { store.delete(req.path); return { ok: true }; }
      return { ok: true };
    },
    library: async req => {
      if (req.op === 'open') return { ok: true };
      if (req.op === 'read') return libStore.has(req.path) ? { ok: true, content: libStore.get(req.path) } : { ok: false, errorCode: 'ENOENT' };
      if (req.op === 'write') { libStore.set(req.path, req.content); return { ok: true, path: req.path }; }
      return { ok: true };
    },
    tasks: { create: async () => ({ taskId: 'sim-task', revision: 0 }), send: async () => {} },
  };
  class Channel { postMessage() {} }
  const quietConsole = { log() {}, warn() {}, info() {}, error() {} };
  const brain = { cindy, BroadcastChannel: Channel, console: quietConsole, setTimeout, clearTimeout, TextEncoder, TextDecoder, Buffer };
  brain.window = brain;
  const mainSrc = fs.readFileSync(path.join(pluginDir, 'main.js'), 'utf8').replace('    startBrain();', '    root.test={handleTool,handleUiRequest};');
  vm.runInNewContext(mainSrc, brain);
  return { brain, handleTool: brain.test.handleTool, handleUiRequest: brain.test.handleUiRequest, workdirStore, dataStore };
}

function applySurgicalPatch(mapData, sp) {
  const out = clone(mapData);
  if (Array.isArray(sp?.upsertEvents)) {
    for (const u of sp.upsertEvents) {
      const ev = out.events.find(e => e.id === u.id);
      if (ev) {
        if (u.actions) ev.actions = clone(u.actions);
        for (const [k, v] of Object.entries(u)) if (k !== 'id' && k !== 'actions') ev[k] = clone(v);
      } else {
        out.events.push(clone(u));
      }
    }
  }
  if (Array.isArray(sp?.upsertLinks)) {
    for (const u of sp.upsertLinks) {
      out.links = out.links || [];
      const lk = out.links.find(l => l.id === u.id);
      if (lk) Object.assign(lk, clone(u)); else out.links.push(clone(u));
    }
  }
  return out;
}

function yardMap(){
  const m=buildLevelB();
  m.objects.find(o=>o.id==='o_yard_switch').solid=true;
  m.storyNodes=[{id:'switchTest',title:'操作前院开关',step:1,branch:'main',position:[-7.5,-5.5,0],prereqs:[],
    objectives:[{type:'activate_trigger',targetId:'o_yard_switch'}]}];
  return m;
}
async function blockedQuest(v){
  const frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  const sp=window.WorkbenchSpatial,old=sp.findUnifiedMultiLayerNavPath;
  let time=0,calls=0;
  sp.findUnifiedMultiLayerNavPath=function(...args){
    const start=performance.now();
    const path=old.apply(this,args);
    if(args[3]?.fromPlayer){calls++;time+=performance.now()-start;}
    return path;
  };
  try{
    v.resetPlaytest(true);
    v.teleportWalk(2,6);v.stepPlaytest(1/60);await frame();
    const before=v.getQuestGuide();
    calls=time=0;
    v.tryWalkInteract();await frame();
    const shut=v.getQuestGuide(), cost=time, first=calls;
    if(v.playtestState.overrides.d_west_outdoor!=='closed')throw Error('door never closed');
    let hudWrites=0;
    const observer=new MutationObserver(records=>hudWrites+=records.length);
    for(const id of ['walkTask','walkActions','walkDialogue'])observer.observe(document.getElementById(id),{childList:true,attributes:true,subtree:true,characterData:true});
    calls=time=0;await frame();await frame();
    hudWrites+=observer.takeRecords().length;observer.disconnect();
    const idle=calls;
    for(const [x,z] of [[2,2],[5,-1],[2,-3]]){
      v.teleportWalk(x,z);v.stepPlaytest(1/60);await frame();
    }
    const moved=v.getQuestGuide(),walkingMs=time;
    v.teleportWalk(2.5,-6);v.stepPlaytest(1/60);v.tryWalkInteract();await frame();
    const open=v.getQuestGuide();
    v.teleportWalk(-7.5,-4.1);v.stepPlaytest(1/60);await frame();
    const ready=v.getQuestGuide();
    return {cost,first,idle,hudWrites,walkingMs,before:before?.reachable,shut:shut?.reachable,searches:moved?.regionSearches,
      reused:moved?.reusedMiss,open:open?.reachable,inRange:ready?.inRange,visible:ready?.visible,
      used:v.tryWalkInteract()&&v.playtestState.firedRules.includes('ev_toggle_yard_gate')};
  }finally{sp.findUnifiedMultiLayerNavPath=old;}
}
async function yardTest(v){
  const results=[];
  for(const [x,z] of [[-12,-5.5],[-3,-5.5],[-7.5,-10],[-7.5,-1]]){
    v.resetPlaytest(true);v.teleportWalk(x,z);v.stepPlaytest(1/60);
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const q=v.getQuestGuide(), s=q?.stand;
    if(!q?.reachable || q.goal.id!=='o_yard_switch' || !s)throw Error(JSON.stringify(q));
    // The western start is behind the courtyard wall. Follow the planner through
    // the open gate rather than steering a straight line into the wall.
    const map=(window.__standalonePlaytest||window.__workbench).state.data;
    const path=window.WorkbenchSpatial.findUnifiedMultiLayerNavPath(map,q.start,s,{overrides:v.playtestState.overrides,fromPlayer:true});
    if(!path?.length)throw Error('no path to indicated position');
    for(const target of path.slice(1)){
      for(let i=0;i<400;i++){
        const p=v.playerState,dx=target.x-p.x,dz=target.z-p.z,d=Math.hypot(dx,dz);
        if(d<.065)break;
        v.stepPlaytest(1/60,[dx/d,-dz/d]);
        if(i===399)throw Error('path obstructed '+JSON.stringify({x,z,target,path,at:[p.x,p.z]}));
      }
    }
    results.push([q.visible,v.tryWalkInteract(),v.playtestState.firedRules.includes('ev_toggle_yard_gate')]);
  }
  return results;
}
function burstMap(){
  const b=buildLevelB();
  b.doors=Array.from({length:8},(_,i)=>({...b.doors[0],id:'leaf'+i,width:1.3,points:[[0,-7.6+i*2],[0,-6.3+i*2]]}));
  b.events=[];b.links=[];b.storyNodes=[];b.enemies=[];
  for(const [index,n] of [1,3,8].entries()){
    const x=-7,z=-5+index*5,id='switch'+n;
    b.objects.push({id,kind:'interaction',name:id,floorId:'1F',points:[[x,z],[x+.6,z],[x+.6,z+.6],[x,z+.6]],solid:false,height:.5});
    b.events.push({id:'burst'+n,triggerType:'interact',from:[id],actions:b.doors.slice(0,n).map(d=>({type:'set_door',targetId:d.id,state:'closed'}))});
  }
  b.objects=b.objects.filter(o=>o.id!=='o_yard_switch');
  return b;
}
async function measureBurst(v){
  const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const summary=[];
  for(const [i,n] of [1,3,8].entries()){
    v.resetPlaytest(true);
    v.teleportWalk(-6.5,-5+i*5);
    await frame();
    const a=v.getSceneStats();
    v.tryWalkInteract();
    await frame();
    const b=v.getSceneStats();
    summary.push([n,b.fullBuilds-a.fullBuilds,b.incrementalStateSyncs-a.incrementalStateSyncs,new Set(b.closedLeaves).size]);
  }
  return summary;
}
async function measureGuide(v){
  const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const sp=window.__standalonePlaytest;
  v.resetPlaytest(true);v.teleportWalk(-2,0);v.stepPlaytest(1/60);
  await frame();
  const initial=v.getQuestGuide();
  v.teleportWalk(1,0);
  await frame();
  const moved=v.getQuestGuide();
  v.playDialogue('reply');v.advanceDialogue();v.advanceDialogue();v.stepPlaytest(1/60);
  await frame();
  const next=v.getQuestGuide();
  const stands=[];
  for(const [x,z] of [[14.5,-4.5],[22.5,-4.5],[18.5,-.5],[18.5,-8.5]]){
    v.resetPlaytest(true);v.teleportWalk(x,z);
    v.playDialogue('reply');v.advanceDialogue();v.advanceDialogue();v.stepPlaytest(1/60);await frame();
    const q=v.getQuestGuide(), s=q?.stand;
    if(!q?.reachable || !s)throw Error('no usable stand '+JSON.stringify(q));
    v.teleportWalk(s.x,s.z);v.stepPlaytest(1/60);
    stands.push([q.goal.id,Math.hypot(s.x-q.goal.x,s.z-q.goal.z),v.tryWalkInteract(),v.getFlowAudit().complete]);
  }
  document.getElementById(sp?'btnGuide':'questGuideBtn').click();await frame();
  return {routes:sp?.state.layers.routes,initial,moved,next,stands,off:v.getQuestGuide()};
}
async function measureTrailAndProps(v){
  const frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  v.resetPlaytest(true);
  const button=document.getElementById('trailBtn');
  if(!button || button.hidden)throw Error('Movement trail control missing in walk mode');
  const advance=()=>{for(let i=0;i<26;i++)v.stepPlaytest(1/60,[1,0])};
  v.teleportWalk(0,0);advance();await frame();
  const initial=v.getTrailDisplay(), before=v.getSceneStats().fullBuilds;
  button.click();advance();await frame();
  const hidden=v.getTrailDisplay(), guide=v.getQuestGuide();
  button.click();await frame();
  const restored=v.getTrailDisplay();
  const rebuilt=before!==v.getSceneStats().fullBuilds;
  const seen=()=>v.visualAudit().filter(o=>o.id==='o_bridge_winch' && o.totalVertices>0).length;
  v.resetPlaytest(true);v.teleportWalk(17,-4);await frame();
  const dormant=seen(), premature=v.tryWalkInteract();
  v.playDialogue('reply');v.advanceDialogue();v.advanceDialogue();await frame();
  const ready=seen(), used=v.tryWalkInteract();await frame();
  const spent=seen(), repeated=v.tryWalkInteract();
  return {initial,hidden,restored,rebuilt,guide:guide?.goal.id,dormant,ready,spent,premature,used,repeated};
}
async function extraChecks(ws,standalone,label,results){
  const run=fn=>ws.eval('('+fn.toString()+')(window.'+(standalone?'__standalonePlaytest':'__workbench')+'.view3d)');
  if(label==='Y'){
    const results=await run(yardTest);console.log('Solid yard switch from four sides',results);
    assert(results.flat().every(Boolean));
    const b=await run(blockedQuest);console.log('Closed door quest',b);
    assert(b.first===1 && b.idle===0 && b.hudWrites===0 && b.searches===1 && b.reused && b.cost<200 && b.walkingMs<250,JSON.stringify(b));
    assert(b.before && !b.shut && b.open && b.inRange && !b.visible && b.used,JSON.stringify(b));return;
  }
  if(label==='D'){
    const a=await run(measureTrailAndProps);
    console.log('Trail & permanent prop',a);
    assert(a.initial.visible && a.initial.count>1 && !a.hidden.visible && a.hidden.count>a.initial.count);
    assert(a.restored.visible && a.restored.count>=a.hidden.count && !a.rebuilt);
    assert.equal(a.guide,'npc_guide');
    assert(a.dormant===1 && a.ready===1 && a.spent===1 && !a.premature && a.used && !a.repeated);
    const h=checkDialogue(await run(runDialogue),standalone);
    if(standalone){
      assert.deepEqual(h,results.history);
    } else results.history=h;
    {
      const q=await run(measureGuide);
      console.log('Quest guidance',q);
      assert(q.stands.every(([id,d,used,verified])=>id==='o_bridge_winch'&&d>.8&&d<=Math.max(2.4,dialogueMap().meta.player.interactionRange)&&used&&!verified),JSON.stringify(q));
      assert(!q.routes && q.initial?.visible && q.initial.goal.id==='npc_guide' && q.moved.start.x>.9 && q.next?.visible && q.next.goal.id==='o_bridge_winch' && !q.off);
    }
  }else{
    const stats=await run(measureBurst);
    console.log('Door burst [doors, builds, syncs, closed leaves]',stats);
    assert.deepEqual(stats,[[1,0,1,1],[3,0,1,3],[8,0,1,8]]);
  }
}

function dialogueMap(){
  const m=buildLevelA();
  const lines=['别急，前面的路我熟，跟紧我就行。','第二句含空格  与引号“原文”，不得删去任何一个字。'.repeat(5),'到桥头再停。'].map(text=>({speaker:'向导',speakerId:'npc_guide',text,durationSec:.4}));
  for(const l of lines)l.style='floating';
  m.dialogues=[
    {id:'intro',lines,walkAndTalk:true,advanceMode:'duration',trigger:{type:'interact',sourceId:'npc_guide'},onCompleteActions:[{type:'set_object_state',targetId:'bridge_deck',state:'repaired'},{type:'play_dialogue',dialogueId:'reply'}]},
    {id:'reply',advanceMode:'interact',lines:[{speaker:'我',text:'过桥？',style:'fullscreen'},{speaker:'向导',text:'走！',style:'casual'}]}
  ];
  const wheel=m.objects.find(o=>o.id==='o_bridge_winch');
  wheel.points=wheel.points.map(([x,z])=>[x-4,z]); // Clear four approaches, away from the chasm wall.
  Object.assign(wheel,{solid:true,walkable:false,initialState:'idle',states:[{id:'idle',present:true,interactable:false},{id:'ready',present:true,interactable:true}],
    visual:{components:[{shape:'cylinder',radius:.5,height:1,offset:[0,.5,0],color:'#ad7635'}]}});
  m.events.push({id:'deactivate',triggerType:'interact',from:[wheel.id],triggerConfig:{repeatable:true},actions:[{type:'set_object_state',targetId:wheel.id,state:'idle'}]});
  m.events.push({id:'finished',from:['reply'],triggerType:'dialogue_complete',actions:[{type:'set_object_state',targetId:'o_bridge_winch',state:'ready'},{type:'set_object_state',targetId:'gate_ruins',state:'open'}]});
  m.storyNodes.unshift({...m.storyNodes[0],id:'talk',step:0,guideText:'询问向导如何过桥',position:[0,0,0],objectives:[{type:'complete_dialogue',dialogueId:'reply'}]});
  m.storyNodes[1].guideTargetId='o_bridge_winch';
  m.vfx=[...(m.vfx||[]),{id:'flash',kind:'ring_wave',name:'阀轮瞬时反馈',position:[18,-4,.1],active:false,loop:false,durationSec:.6,radius:1.3}];
  m.events.at(-1).actions.push({type:'set_vfx',targetId:'flash',active:true});
  m.meta.flowSource={text:lines.map(l=>l.text).join('\n'),items:[{id:'talk1',kind:'dialogue',triggerType:'interact',sourceId:'npc_guide',verbatimLines:clone(lines)}]};
  m.meta.flowManifest={items:[{id:'talk1',kind:'dialogue',status:'implemented',summary:'向导说话',verbatimLines:clone(lines),bindings:{dialogueIds:['intro']}}]};
  return m;
}

function navBenchmark(brain){
  const S=brain.WorkbenchSpatial;
  const b=buildLevelB(),ov={d_west_outdoor:'closed'};
  b.objects.push({...b.objects.find(o=>o.id==='o_yard_switch'),id:'lamp',states:[{id:'off',solid:false},{id:'on',solid:false}],initialState:'off',walkable:false});
  const graph=S.buildSpatialNavGraph(b,{overrides:ov});
  assert(graph.adj.flat().some(e=>e.dynIds?.includes('d_west_outdoor')));
  const query=()=>S.findUnifiedMultiLayerNavPath(b,{x:-4,z:0},{x:4,z:0},{overrides:ov});
  assert(!query(),'closed door path');
  const beside={x:-.38,z:0};
  const guideOpts={overrides:ov,fromPlayer:true};
  assert(S.findUnifiedMultiLayerNavPath(b,beside,{x:-4,z:0},guideOpts),'can leave the face of a closed door');
  assert(!S.findUnifiedMultiLayerNavPath(b,beside,{x:4,z:0},guideOpts),'guide cannot cut through a closed door');
  ov.d_west_outdoor='open';assert(query(),'open door');
  ov.d_west_outdoor='closed';assert(!query(),'reclosed door');
  const samples=[[],[],[]];
  for(let i=0;i<9;i++){
    ov.d_west_outdoor='closed';
    assert(!query(),'closed door must still block');
    for(const j of [1,0,2]){
      if(j===1) ov.d_west_outdoor='open';
      if(j===2) ov.lamp=i%2?'off':'on';
      const start=performance.now(), result=query();
      samples[j].push(performance.now()-start);
      assert.equal(!!result,ov.d_west_outdoor==='open');
      assert.equal(S.buildSpatialNavGraph(b,{overrides:ov}).graphBuildId,graph.graphBuildId);
    }
  }
  const times=samples.map(s=>+s.sort((a,b)=>a-b)[4].toFixed(3));
  console.log('Nav median ms (hit, door, lamp), builds +0',times);
  assert(Math.max(...times.slice(1))<5*times[0]+2);
  const a=buildLevelA(), g=S.buildSpatialNavGraph(a);
  for(const state of ['broken','repaired','broken']){
    const overrides={bridge_deck:state};
    assert.equal(!!S.findUnifiedMultiLayerNavPath(a,{x:23,z:0},{x:34,z:0},{overrides}),state==='repaired','bridge '+state);
    assert.equal(S.buildSpatialNavGraph(a,{overrides}).graphBuildId,g.graphBuildId);
  }
}

async function checkInteractionTargets(G,handleTool) {
  const m=dialogueMap(), guide='npc_guide', sign='o_bridge_winch';
  const d=m.dialogues[0], talk=m.storyNodes[0], prop=m.objects.find(o=>o.id===sign);
  m.links=m.links.filter(l=>!l.from?.includes(sign));
  m.events=m.events.filter(e=>!e.from?.includes(sign));
  // No manifest, raw briefing or reserved marker ID. Even a generic geometric marker must fail.
  delete m.meta.flowManifest;
  delete m.meta.flowSource;
  talk.objectives=[{type:'complete_dialogue',dialogueId:d.id}];
  talk.guideTargetId=guide;
  assert.equal(G.auditInteractionTargets(m).errors.length,0);
  talk.guideTargetId=sign;
  assert(G.validateTriggerRules(m).some(e=>e.code==='interaction-guide-mismatch' && e.nodeId===talk.id));
  d.trigger.sourceId=sign;
  talk.guideTargetId=guide;
  assert(G.validateTriggerRules(m).some(e=>e.code==='interaction-guide-mismatch' && e.id===sign));
  talk.guideTargetId=sign;
  prop.name='与向导交谈';
  prop.visual.components=[{shape:'cone',height:1,radius:.3},{shape:'cone',height:.5,radius:.3}];
  const issue=G.preflightMapData(m).flowAudit.interactions.errors.find(e=>e.code==='interaction-npc-proxy');
  assert(issue && issue.candidates.includes(guide) && issue.id===sign && issue.dialogueId===d.id);
  for (const selectedId of [guide,sign,talk.id,d.id]) {
    const ctx=G.buildAiEditContext(m,{selectedId});
    assert(ctx.issues.some(e=>e.code==='interaction-npc-proxy' && e.actorPositions[0].npcId===guide));
    assert(ctx.contextData.enemies.some(e=>e.id===guide) && ctx.contextData.objects.some(o=>o.id===sign));
    assert(ctx.contextData.storyNodes.some(n=>n.id===talk.id) && ctx.contextData.dialogues.some(line=>line.id===d.id));
  }
  const key='proxy-negative';
  const pf=await handleTool('create_or_update_map',{mapJson:m,key,preflightOnly:true,openCanvas:false});
  assert(!pf.ok && !pf.preflight.ok && pf.preflight.repairInstruction.includes('guide'));
  const save=await handleTool('create_or_update_map',{mapJson:m,key,openCanvas:false});
  assert(!save.ok && save.errors.some(e=>e.code==='interaction-npc-proxy'));
  assert(!(await handleTool('get_map',{key})).ok);

  delete d.trigger;
  const link={id:'talk_link',triggerType:'interact',from:[sign],actions:[{type:'play_dialogue',dialogueId:d.id}]};
  for (const k of ['events','links']) {
    m[k].push(link);
    assert(G.auditInteractionTargets(m).errors.some(e=>e.ruleId===link.id && e.code==='interaction-npc-proxy'));
    m[k].pop();
  }
  // A real device or a zone with speech is legitimate. The speaker alone is insufficient.
  m.events.push(link);
  prop.name='通讯水晶';
  talk.guideText='通过通讯水晶询问向导';
  assert(G.auditInteractionTargets(m).ok);
  prop.name='火炬';
  prop.visual.components=[{shape:'cylinder',height:1,radius:.3}];
  talk.guideText='点燃火炬';
  assert(G.auditInteractionTargets(m).ok);
  link.triggerType='enter_zone';
  prop.name='向导对话点';
  assert(G.auditInteractionTargets(m).ok);
  link.triggerType='interact';
  link.from=[guide];
  talk.guideTargetId=guide;
  talk.guideText='询问向导';
  assert(G.auditInteractionTargets(m).ok);
  m.events.push({...link,id:'duplicate_entry'});
  assert(G.auditInteractionTargets(m).warnings.some(e=>e.code==='interaction-npc-overlap'));
  console.log('  [ok] NPC vs proxy, mismatched quest guide, inline/event/link, remote dialogue, overlapping rules');
}

async function checkFlow(brain,handleTool){
  await checkInteractionTargets(brain.WorkbenchGeometry,handleTool);
  const G=brain.WorkbenchGeometry, m=dialogueMap();
  const pf=G.preflightMapData(m);
  assert(pf.ok,JSON.stringify(pf.errors));
  assert(pf.flowAudit.staticOk && !pf.flowAudit.complete && pf.flowAudit.status==='playback_required',JSON.stringify(pf.flowAudit));
  const sample=clone(m),line=sample.dialogues[0].lines[0],second='这句不应被遗漏。';
  sample.dialogues[0].lines=[line];
  sample.meta.flowManifest.items[0].verbatimLines=[line];
  sample.meta.flowSource.items[0].verbatimLines=[line];
  const playback={interactionHistory:[{ruleId:'@dialogue/intro',sourceId:'npc_guide',kind:'interact_npc'}],firedRules:['@dialogue/intro'],dialogueHistory:[{...line,advanceMode:'duration',index:0,dialogueId:'intro',origin:'@dialogue/intro',startT:0,endT:1}]};
  sample.meta.flowSource.text='向导：“'+line.text+'”';
  assert(G.auditFlowManifest(sample,{playback}).complete);
  for (const interactionHistory of [undefined, [], [{...playback.interactionHistory[0],sourceId:'o_bridge_winch',kind:'interact'}],
      [{...playback.interactionHistory[0],kind:'interact'}], [{...playback.interactionHistory[0],ruleId:'different'}]]) {
    const audit=G.auditFlowManifest(sample,{playback:{...playback,interactionHistory}});
    assert(audit.staticOk && !audit.complete && !audit.interactions.ok);
    assert.equal(audit.interactions.missingHits[0].expected[0].sourceIds[0],'npc_guide');
  }
  const wrong=clone(playback);wrong.dialogueHistory[0].style='casual';
  assert(!G.auditFlowManifest(sample,{playback:wrong}).complete);
  const wrongMap=clone(sample);wrongMap.dialogues[0].lines[0].style='fullscreen';
  assert(!G.auditFlowManifest(wrongMap,{playback}).staticOk);
  wrongMap.dialogues[0].lines[0].style='unknown';
  assert(!G.preflightMapData(wrongMap).ok);
  for(const text of [line.text+'\n'+second,second+line.text,line.text+line.text,'向导：“'+line.text+'”\n向导：“'+second+'”',line.text+' '+second]){
    sample.meta.flowSource.text=text;
    const report=G.auditFlowManifest(sample,{playback});
    assert(!report.complete && report.missingRequired.length && report.issues.some(i=>i.code==='flow-source-uncovered'));
  }
  const cue=clone(m);cue.meta.flowSource.items[0].guideText='询问向导如何过桥';
  cue.meta.flowManifest.items[0].bindings.storyNodeIds=['talk'];
  assert(G.auditFlowManifest(cue).staticOk);
  cue.storyNodes[0].guideText='去探路';
  assert(G.auditFlowManifest(cue).issues.some(i=>i.code==='flow-guidance-mismatch'));
  const loose=clone(m);delete loose.meta.flowManifest;
  assert(!G.auditFlowManifest(loose).complete && !G.auditFlowManifest(loose).structurallyValid);
  delete loose.meta.flowSource;
  assert.equal(G.auditFlowManifest(loose).status,'no_manifest');
  assert(!G.auditFlowManifest(loose).complete);
  const fake=clone(m);delete fake.dialogues[0].trigger;
  assert(!G.preflightMapData(fake).ok && G.auditFlowManifest(fake).issues.some(x=>x.code==='flow-dialogue-unreachable'));
  const altered=clone(m);altered.dialogues[0].lines[0].text=altered.meta.flowManifest.items[0].verbatimLines[0].text='删了';
  assert(!G.auditFlowManifest(altered).structurallyValid);
  const clean=G.parseSpaceSemanticsForBrief('不要森林或峡谷');
  assert(!clean.hasOutdoorFlow && !clean.segments.length);
  const mixed=G.parseSpaceSemanticsForBrief('不要森林或峡谷，改为花园庭院、雪山山脊、矿井');
  assert.equal(mixed.segments.map(s=>s.semantics).join(','),'outdoor_terrain,outdoor_terrain,indoor_room');
  const sc={spaceSegments:[{id:'one',label:'玻璃温室中的花园庭院',semantics:'indoor_room',rationale:'玻璃屋顶'}]};
  const intent=(await handleTool('plan_design_intent',{brief:'进入花园庭院，远望森林',semanticClassification:sc})).result.spaceSemantics;
  assert(intent.source==='agent' && intent.segments.length===1 && intent.hasExplicitInterior && !intent.hasOutdoorFlow);
  const badSpace=clone(m);badSpace.meta.designIntent={spaceSemantics:intent};
  assert(G.validateSpacePlanSemantics(badSpace).some(i=>i.code==='space-intent-mismatch'));
  for(const mutate of [
    x=>x.dialogues[0].lines[0].text='别急。',
    x=>x.dialogues[0].lines.pop(),
    x=>x.meta.flowManifest.items[0].verbatimLines.pop(),
    x=>x.meta.flowManifest.items[0].bindings.objectIds=['fake'],
    x=>x.dialogues[1].nextDialogueId='intro',
    x=>x.dialogues[0].onCompleteActions[1].dialogueId='no',
    x=>x.dialogues[0].lines[0].durationSec=-1,
    x=>x.events.at(-1).from=['npc_guide'],
    x=>x.storyNodes[0].objectives[0].dialogueId='bad',
    x=>x.storyNodes[1].guideTargetId='bad'
  ]) {
    const n=clone(m);mutate(n);
    // Isolate contract checks from expensive per-route validation on each cloned terrain.
    n.enemies.forEach(e=>delete e.behavior);delete n.meta.spacePlan;
    n.events=n.events.filter(e=>e.id==='finished');
    assert(G.validateTriggerRules(n).some(e=>/dialogue|flow-|guide-target|target-unknown/.test(e.code)),mutate.toString());
  }
  m.meta.flowManifest.items.push({id:'missing1',kind:'beat',status:'missing',missingReason:'未实现'});
  const r=await handleTool('validate_and_analyze',{mapJson:m});
  assert.equal(r.result.flowAudit.missingRequired[0].id,'missing1');
  assert(!r.result.flowAudit.complete && r.result.flowAudit.structurallyValid);
  console.log('  [ok] Flow manifest, verbatim lines, missingRequired, dialogue references and cycles');
}

async function runDialogue(v){
  const step=n=>{while(n-->0)v.stepPlaytest(1/60)};
  v.resetPlaytest(true);v.teleportWalk(0,0);
  const x=()=>v.playtestState.npcs.find(n=>n.id==='npc_guide').x;
  const ui=id=>document.getElementById(id);
  const frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  await frame();
  if(ui('walkTask')?.hidden || !ui('walkTask')?.textContent.includes('询问向导如何过桥') || ui('walkActions')?.children.length!==3)throw Error('Missing HUD '+ui('walkTask')?.outerHTML);
  const before=x();
  v.tryWalkInteract();
  if(ui('walkDialogue').dataset.style!=='floating')throw Error('SBS floating');
  ui('walkDialogue').click();
  if(v.playtestState.activeDialogue.index!==0)throw Error('floating advanced on click');
  step(30);
  if(v.getFlowAudit().complete)throw Error('unfinished playback counted');
  const hud=document.getElementById('walkDialogue')?.textContent;
  const delta=x()-before;
  step(55);
  const first=v.playtestState.activeDialogue?.index;
  step(60);
  if(ui('walkDialogue').dataset.style!=='fullscreen'||v.playtestState.activeDialogue.index!==0)throw Error('SBS fullscreen');
  ui('walkDialogue').click();step(5);
  if(ui('walkDialogue').dataset.style!=='casual')throw Error('SBS casual');
  const second=v.playtestState.activeDialogue?.index;
  const early=v.getStorySnapshot().completed.includes('talk');
  ui('walkDialogue').click();step(5);
  if(!ui('walkDialogue').hidden)throw Error('dialogue stayed visible');
  const p=v.playtestState;
  const flash=v.getVfxState('flash'),audit=v.getFlowAudit();
  step(55);
  return {audit,hits:v.getFlowPlayback().interactionHistory,flash,expired:v.getVfxState('flash'),hud,delta,first,second,early,done:v.getStorySnapshot().completed.includes('talk'),
    history:p.dialogueHistory,bridge:p.overrides.bridge_deck,gate:p.overrides.gate_ruins,fired:p.firedRules.includes('finished')};
}

function checkDialogue(out,standalone){
  assert(out.hits.some(h=>h.kind==='interact_npc' && h.sourceId==='npc_guide' && h.ruleId==='@dialogue/intro'));
  if(standalone)assert(!out.audit.complete && out.audit.status==='no_manifest',JSON.stringify(out.audit));
  else assert(out.audit.complete && out.audit.status==='verified',JSON.stringify(out.audit));
  assert(out.flash.active && !out.expired.visible && !out.expired.active,JSON.stringify(out));
  assert(out.delta>.1 && out.first===0 && out.second===1 && !out.early && out.done && out.bridge==='repaired' && out.gate==='open' && out.fired,JSON.stringify(out));
  const lines=dialogueMap().dialogues.flatMap(d=>d.lines);
  assert(out.hud.includes(lines[1].text));
  assert.deepEqual(out.history.map(l=>[l.speaker,l.text]),lines.map(l=>[l.speaker,l.text]));
  assert.deepEqual(out.history.map(l=>l.style),lines.map(l=>l.style));
  assert(out.history.every(l=>l.endT>l.startT));
  return out.history;
}

async function part1BrainAndStatic() {
  console.log('--- [Part 1] Brain routing, preflight/capability catalog, bidirectional space, pacing ---');
  const { brain, handleTool, workdirStore, dataStore } = makeBrainSandbox();
  const G = brain.WorkbenchGeometry;
  const V = brain.WorkbenchValidate;
  await checkFlow(brain,handleTool);
  navBenchmark(brain);
  const Pipe = brain.LevelPipeline;
  const P = brain.ViewerPacing;
  assert(G && V && Pipe && P, 'Core namespaces must exist inside bundled brain VM');

  // --- Steer 2.1: Capability catalog generated from program rules, relevant to brief ---
  const levelA = buildLevelA();
  const levelB = buildLevelB();
  const catRes = await handleTool('validate_and_analyze', { mapJson: levelB, includeCapabilityCatalog: true });
  assert(catRes.ok, 'validate_and_analyze with includeCapabilityCatalog failed');
  const cat = catRes.result.capabilityCatalog;
  assert(cat && Array.isArray(cat.allActionTypes) && Array.isArray(cat.allTriggerTypes), 'capabilityCatalog must list all action/trigger types');
  assert(!cat.allActionTypes.includes('set_state'), 'set_state must NOT be a legal action type');
  assert(cat.allActionTypes.includes('set_object_state') && cat.allActionTypes.includes('set_npc_behavior'));
  const soa = cat.actions.find(a => (a.type || a.id) === 'set_object_state');
  assert(soa, 'set_object_state spec present in catalog.actions');
  assert(JSON.stringify(soa).includes('targetId') && JSON.stringify(soa).includes('state'), 'set_object_state catalog entry must declare targetId & state params');
  for (const tt of ['npc_arrived', 'npc_blocked', 'npc_escort_failed', 'npc_behavior_complete']) {
    assert(cat.allTriggerTypes.includes(tt), `catalog must include NPC trigger ${tt}`);
  }
  console.log('  [ok] Runtime capability catalog comes from program rules (no set_state, NPC triggers present)');

  // --- Steer 2.2–2.4: Preflight syntax/state/reference checks, surgical-only patch, import gate ---
  const bad = clone(levelB);
  bad.events.push({
    id: 'ev_bad_pf_test', triggerType: 'interact', from: ['o_door_lever'],
    actions: [
      { type: 'set_state', targetId: 'gate_yard', state: 'open' }, // mechanism object -> must recommend set_object_state
      { type: 'set_object_state', targetId: 'no_such_obj_xyz', state: 'open' },
      { type: 'set_object_state', targetId: 'gate_yard', state: 'wrong_state_xyz' },
      { type: 'unlock_node', nodeId: 'sn_does_not_exist' },
      { type: 'set_npc_behavior', targetId: 'ghost_npc_xyz', mode: 'follow' },
    ],
  });
  const pfOnly = await handleTool('create_or_update_map', { key: 'pf_should_not_save', mapJson: bad, preflightOnly: true });
  assert.equal(pfOnly.result?.saved, false, 'preflightOnly must not persist map');
  assert.equal(pfOnly.result?.ok, false, 'preflightOnly must report failure for invalid actions');
  const pf = pfOnly.result.preflight || pfOnly.preflight;
  assert(pf && Array.isArray(pf.fieldErrors), 'preflight.fieldErrors must be returned');
  assert(!dataStore.has('maps/pf_should_not_save.json') && ![...dataStore.keys()].some(k => k.includes('pf_should_not_save') && k.endsWith('.json')), 'preflightOnly must not write map JSON to storage');

  const feType = pf.fieldErrors.find(f => f.actionIndex === 0 || (f.path && f.path.endsWith('actions[0].type')));
  assert(feType && feType.correctExample && feType.correctExample.type === 'set_object_state', `set_state on mechanism object must suggest set_object_state, got ${JSON.stringify(feType)}`);
  assert(feType.correctExample.targetId && feType.correctExample.state, 'correctExample for set_object_state must include targetId and state');
  const byIdx = i => pf.fieldErrors.find(f => (f.actionIndex !== undefined ? f.actionIndex === i : (f.path || '').includes(`actions[${i}]`)));
  assert(byIdx(1) && /不存在/.test(byIdx(1).reason || byIdx(1).message || ''), 'nonexistent targetId caught');
  assert(byIdx(2) && /wrong_state_xyz/.test(byIdx(2).reason || byIdx(2).message || ''), 'invalid state id caught with valid states list');
  assert(byIdx(3) && (byIdx(3).reason || '').includes('任务节点'), 'nonexistent storyNode caught');
  assert(byIdx(4) && /NPC/.test(byIdx(4).reason || ''), 'nonexistent NPC targetId caught');

  // Surgical patch: only touches erroring event fields, reduces trigger errors, leaves other events/entities untouched.
  const sp = pfOnly.surgicalPatch || pf.surgicalPatch;
  assert(sp && Array.isArray(sp.upsertEvents) && sp.upsertEvents.every(e => e.id === 'ev_bad_pf_test'), 'surgicalPatch only contains erroring event(s)');
  const repaired = applySurgicalPatch(bad, sp);
  const errBefore = G.validateTriggerRules(bad).length;
  const errAfter = G.validateTriggerRules(repaired).length;
  assert(errAfter < errBefore, `surgicalPatch must reduce trigger errors (${errBefore} -> ${errAfter})`);
  assert.deepEqual(repaired.events.filter(e => e.id !== 'ev_bad_pf_test'), bad.events.filter(e => e.id !== 'ev_bad_pf_test'), 'surgicalPatch leaves unrelated events untouched');
  assert.deepEqual(repaired.objects, bad.objects, 'surgicalPatch leaves objects untouched');
  // Applying fieldErrors correctExample directly to ONLY erroring fields also fixes all 5 injected errors:
  const manualFix = clone(bad);
  const targetEv = manualFix.events.find(e => e.id === 'ev_bad_pf_test');
  for (const fe of pf.fieldErrors) {
    if (fe.collection === 'events' && Number.isInteger(fe.actionIndex) && fe.correctExample) {
      targetEv.actions[fe.actionIndex] = clone(fe.correctExample);
    }
  }
  assert.equal(G.validateTriggerRules(manualFix).length, 0, 'fieldErrors.correctExample for each field fixes all injected errors');

  // apply_patch preflightOnly support
  const pfPatch = await handleTool('apply_patch', {
    key: 'nonexistent_patch_target', mapJson: levelB, preflightOnly: true,
    patch: { upsertEvents: [{ id: 'ev_bad_patch', triggerType: 'interact', from: ['o_door_lever'], actions: [{ type: 'set_state', targetId: 'gate_yard', state: 'open' }] }] },
  }).catch(e => ({ ok: false, err: String(e) }));
  // apply_patch on non-existent key may fail key lookup first; test preflightOnly with a real saved map key instead:
  const createdBase = await handleTool('create_or_update_map', { key: 'pf_patch_base', mapJson: levelB, openCanvas: false });
  assert(createdBase.ok, `create levelB for apply_patch preflight failed: ${JSON.stringify(createdBase).slice(0, 200)}`);
  const pfPatch2 = await handleTool('apply_patch', {
    key: 'pf_patch_base', expectedRevision: 1, preflightOnly: true,
    patch: { upsertEvents: [{ id: 'ev_bad_patch', triggerType: 'interact', from: ['o_door_lever'], actions: [{ type: 'set_state', targetId: 'gate_yard', state: 'open' }] }] },
  });
  assert.equal(pfPatch2.result?.saved ?? pfPatch2.saved, false, 'apply_patch preflightOnly must not save');

  // Formal import_map preflight gate (write bad JSON into mock workdir)
  workdirStore.set('bad_map_for_import.json', JSON.stringify(bad));
  const impBad = await handleTool('import_map', { workdirPath: 'bad_map_for_import.json', key: 'import_bad_blocked' });
  assert.equal(impBad.ok, false, 'import_map must reject preflight-failing JSON');
  assert(String(impBad.message || impBad.errorCode || '').length > 0, 'import_map failure gives actionable message');
  const impPf = await handleTool('import_map', { workdirPath: 'bad_map_for_import.json', key: 'import_bad_pfonly', preflightOnly: true });
  assert(impPf.result?.preflightOnly === true || impPf.preflightOnly === true, 'import_map preflightOnly returns preflight without importing');
  assert(![...dataStore.keys()].some(k => k.includes('import_bad_blocked')), 'blocked import must not save map into storage');
  console.log('  [ok] Preflight field-level syntax/state/reference/storyNode checks + surgical-only repair + import gate');

  // --- Steer 1: Bidirectional indoor/outdoor space plan semantics & offline generator ---
  const briefPlain = '设计一个从森林穿过峡谷、进入古代神殿的暗黑式关卡';
  const briefSanctum = briefPlain + '，明确要求进入内殿完成仪式';
  for (const b of [briefPlain, briefSanctum]) {
    const built = Pipe.buildOfflineDraftFromBrief(b);
    const m = built.data;
    const segs = m.meta?.spacePlan?.segments || [];
    assert(segs.length >= 3, `spacePlan must have >=3 segments for "${b}", got ${segs.length}`);
    const outdoorSegs = segs.filter(s => s.semantics === 'outdoor_terrain');
    const indoorSegs = segs.filter(s => s.semantics === 'indoor_room');
    assert(outdoorSegs.length >= 2, 'forest & canyon must both be outdoor_terrain segments');
    assert(indoorSegs.length >= 1, 'temple interior must be an indoor_room segment');
    if (b.includes('内殿')) assert(indoorSegs.length >= 2 || segs.some(s => /内殿/.test(s.label || '')), 'explicit inner sanctum must not be swallowed');
    for (const s of outdoorSegs) {
      assert(m.terrain.surfaces.some(t => t.id === s.spaceId), `outdoor segment ${s.id} spaceId ${s.spaceId} must bind real terrain surface`);
    }
    for (const s of indoorSegs) {
      const r = m.rooms.find(r => r.id === s.spaceId);
      assert(r, `indoor segment ${s.id} spaceId ${s.spaceId} must bind real Room`);
      assert(r.spaceType === 'indoor' && (r.wallHeight || 0) > 0, `indoor Room ${r.id} must be real enclosed indoor space`);
    }
    assert.equal(V.validate(m).errors.length, 0, `offline generated map must have 0 schema errors: ${JSON.stringify(V.validate(m).errors.slice(0, 3))}`);
    assert.equal(G.validateSpacePlanSemantics(m).length, 0, `generated map must pass space semantic checks: ${JSON.stringify(G.validateSpacePlanSemantics(m))}`);

    // Negative A: outdoor segment spaceId swapped to an indoor Room -> must flag naming segment/label/id.
    const negOutdoor = clone(m);
    const firstOutdoor = negOutdoor.meta.spacePlan.segments.find(s => s.semantics === 'outdoor_terrain');
    const firstIndoor = negOutdoor.meta.spacePlan.segments.find(s => s.semantics === 'indoor_room');
    firstOutdoor.spaceId = firstIndoor.spaceId; // outdoor flow replaced by Room
    const errsA = G.validateSpacePlanSemantics(negOutdoor);
    assert(errsA.length > 0, 'outdoor segment pointing to Room must fail space semantic validation');
    assert(errsA.some(e => String(e.msg || e.message || e).includes(firstOutdoor.id) || String(e.msg || e.message || e).includes(firstOutdoor.label) || String(e.msg || e.message || e).includes(firstOutdoor.spaceId)), 'error must name specific region/segment');

    // Negative B: indoor segment spaceId swallowed by pointing to outdoor terrain surface -> must flag.
    const negIndoor = clone(m);
    const indoorS = negIndoor.meta.spacePlan.segments.find(s => s.semantics === 'indoor_room');
    indoorS.spaceId = outdoorSegs[0].spaceId;
    const errsB = G.validateSpacePlanSemantics(negIndoor);
    assert(errsB.length > 0, 'indoor segment pointing to outdoor terrain (swallowed interior) must fail');

    // Negative C: indoor Room open-wall bypass (wallHeight: 0 / roofCoverage open).
    const negRoofless = clone(m);
    const indoorRoomId = indoorSegs[0].spaceId;
    const rm = negRoofless.rooms.find(r => r.id === indoorRoomId);
    rm.wallHeight = 0;
    rm.roofCoverage = 'open';
    const errsC = G.validateSpacePlanSemantics(negRoofless).concat(V.validate(negRoofless).errors.map(e => ({ msg: e.msg })));
    assert(errsC.length > 0, 'indoor Room with wallHeight:0 / open roof must not bypass indoor rule');

    // Legacy compatibility: strip spacePlan & designIntent.spaceSemantics -> not forced to restructure.
    const legacy = clone(m);
    delete legacy.meta.spacePlan;
    if (legacy.meta.designIntent) delete legacy.meta.designIntent.spaceSemantics;
    assert.equal(G.validateSpacePlanSemantics(legacy).length, 0, 'maps without spacePlan/spaceSemantics (legacy) must not be force-restructured');
  }
  console.log('  [ok] Bidirectional space semantics (forest+canyon terrain, temple+sanctum indoor Rooms, bound IDs, negative checks, legacy compat)');

  // --- Knowledge routing for pure natural language (no field/tool hints) ---
  const rPlanNpc = await handleTool('plan_design_intent', { brief: '这个人带我过去，在断桥边等我，桥修好后保护他直到抵达祭坛', stage: 'build' });
  assert(rPlanNpc.ok);
  assert(rPlanNpc.result.skillRoute.npcIntent, 'pure natural-language escort/guide request must trigger npcIntent in knowledge routing');
  assert(rPlanNpc.result.capabilityCatalog && rPlanNpc.result.npcBehaviorCapability, 'plan_design_intent returns capabilityCatalog & npcBehaviorCapability');
  assert(Array.isArray(rPlanNpc.result.skillRoute.recommendedSpecSections) && rPlanNpc.result.skillRoute.recommendedSpecSections.length > 0, 'recommendedSpecSections provided for auto knowledge loading');
  const rPlanSpace = await handleTool('plan_design_intent', { brief: briefPlain, stage: 'plan' });
  assert(rPlanSpace.ok && rPlanSpace.result.spaceSemantics, 'plan_design_intent extracts spaceSemantics at design stage without user tech hints');
  console.log('  [ok] Natural-language knowledge routing (NPC intent + bidirectional space semantics + capability catalog)');

  // --- Pacing & faction heat exclusion ---
  const pmA = P.compute({ data: levelA });
  assert(pmA && Array.isArray(pmA.npcCompanionSummary) && pmA.npcCompanionSummary.length >= 2, 'pacing must emit npcCompanionSummary');
  for (const cs of pmA.npcCompanionSummary) {
    assert.equal(cs.durationEstimated, true, 'companion dynamic waits must be marked durationEstimated');
    assert(typeof cs.routeLengthM === 'number' && cs.routeLengthM > 0, 'companion pacing uses real route length');
    assert(cs.estimateNote && cs.estimateNote.length > 4, 'companion pacing includes estimate note');
  }
  assert(pmA.factionCounts && pmA.factionCounts.nonHostileNpcsExcludedFromHeatAndWaves >= 2, 'friendly/neutral NPCs excluded from heat & wave counts');
  const hostileInA = levelA.enemies.filter(e => (e.faction || (e.behavior ? 'friendly' : 'hostile')) === 'hostile').length;
  assert.equal(pmA.factionCounts.hostileEnemies, hostileInA, 'hostileEnemies count in pacing matches actual hostile count');
  // Normal companion follow/lead produces 0 combat heat of its own: check narrative companion stages have 0 enemyIds.
  const compStages = (pmA.stages || []).filter(s => s.companionMeta);
  assert(compStages.length >= 1, 'companion stages present in pacing stages');
  for (const st of compStages) {
    assert.equal((st.enemyIds || []).length, 0, 'normal companion stage must not inject combat enemy pressure');
  }
  console.log('  [ok] Pacing uses real NPC route/stay estimates marked durationEstimated; friendly NPCs excluded from heat/waves');

  // --- Steer 3 integration (full orchestration suite also runs in npm run test:unit) ---
  assert(rPlanNpc.result.artVfxPlan, 'Design Intent produces artVfxPlan (proactive art/VFX orchestration)');
  assert(brain.WorkbenchArtVfxDirector && typeof brain.WorkbenchArtVfxDirector.analyzeArtVfxCompleteness === 'function', 'Art/VFX completeness analyzer shipped in bundle');
  console.log('  [ok] Proactive Art/VFX plan & completeness analyzer integrated');

  // --- AI create -> apply_patch (upsertEnemies) -> get_map reload round-trip preserves NPC schema ---
  const created = await handleTool('create_or_update_map', { key: 'npc_ai_roundtrip', mapJson: levelB, openCanvas: false });
  assert(created.ok, `create levelB failed: ${JSON.stringify(created).slice(0, 200)}`);
  const compBefore = (await handleTool('get_map', { key: 'npc_ai_roundtrip', includeJson: true })).result.mapJson.enemies.find(e => e.id === 'npc_comp');
  const compPatch = clone(compBefore);
  compPatch.behavior = { ...compPatch.behavior, followDistance: 3.3, mode: 'follow' };
  const patched = await handleTool('apply_patch', {
    key: 'npc_ai_roundtrip', expectedRevision: 1, autoSnap: false,
    patch: { upsertEnemies: [compPatch] },
  });
  assert(patched.ok, `apply_patch upsertEnemies failed: ${JSON.stringify(patched).slice(0, 400)}`);
  const reloaded = await handleTool('get_map', { key: 'npc_ai_roundtrip', includeJson: true });
  const compAfter = reloaded.result.mapJson.enemies.find(e => e.id === 'npc_comp');
  assert(Math.abs(compAfter.behavior.followDistance - 3.3) < 1e-6, 'AI patch followDistance persisted & reloaded');
  assert.equal(compAfter.faction, 'friendly', 'NPC faction preserved after AI patch + reload');
  assert.equal(compAfter.behavior.mode, 'follow', 'NPC behavior mode preserved after AI patch + reload');
  console.log('  [ok] Save -> reload -> AI apply_patch upsertEnemies preserves NPC behavior schema & faction');
}

async function part2EditorBrowser() {
  console.log('--- [Part 2] Real headless Chrome editor: Level A & B in both cam modes, cross-map load order, inspector & 2D route ---');
  const levelA = buildLevelA();
  const levelB = buildLevelB();
  const env = await openEditor(pluginDir);
  const results = { A: {}, B: {}, inspector: null, pageErrors: null };
  try {
    // Editor inspector, manual UI field edit & 2D behavior route SVG (on its own isolated map load).
    await loadEditorMap(env.ws, buildLevelA(), { key: 'editor_inspector_isolated', camMode: 'isometric_arpg' });
    results.inspector = await env.ws.eval(`(() => {
      const wb = window.__workbench;
      wb.select('npc_guide');
      const fac = document.querySelector('#qeNpcFaction');
      const mode = document.querySelector('#qeNpcBehaviorMode');
      const routePts = document.querySelector('#qeNpcRoutePoints');
      const followDist = document.querySelector('#qeNpcFollowDist');
      const polylines = [...document.querySelectorAll('#map polyline.wb-npc-behavior-route')].length;
      const wpHandles = document.querySelectorAll('[data-npc-bw-enemy]').length;
      let viaDom = false;
      if (followDist) {
        followDist.value = '2.9';
        followDist.dispatchEvent(new Event('input', { bubbles: true }));
        followDist.dispatchEvent(new Event('change', { bubbles: true }));
      }
      let savedFollowDist = wb.state.data.enemies.find(e => e.id === 'npc_guide').behavior.followDistance;
      viaDom = Math.abs(savedFollowDist - 2.9) < 1e-6;
      if (!viaDom) {
        wb.updateEntityField('npc_guide', { faction: 'friendly', behavior: { followDistance: 2.9 } });
        savedFollowDist = wb.state.data.enemies.find(e => e.id === 'npc_guide').behavior.followDistance;
      }
      const savedCopy = JSON.parse(JSON.stringify(wb.state.data));
      wb.loadMap('editor_reload_check', savedCopy);
      const reloadedNpc = wb.state.data.enemies.find(e => e.id === 'npc_guide');
      return {
        facValue: fac && fac.value, hasMode: Boolean(mode), hasRoutePts: Boolean(routePts), hasFollowDist: Boolean(followDist),
        polylines, wpHandles, viaDom, savedFollowDist, reloadedFollowDist: reloadedNpc.behavior.followDistance, reloadedFaction: reloadedNpc.faction,
      };
    })()`);
    assert.equal(results.inspector.facValue, 'friendly', 'inspector shows friendly faction for npc_guide');
    assert(results.inspector.hasMode && results.inspector.hasRoutePts && results.inspector.hasFollowDist, 'inspector exposes behavior mode, route points & distance inputs');
    assert(results.inspector.polylines >= 1 && results.inspector.wpHandles >= 2, '2D SVG renders NPC behavior route polyline and draggable waypoints');
    assert.equal(results.inspector.viaDom, true, 'manual edit in inspector #qeNpcFollowDist input updates NPC behavior.followDistance');
    assert(Math.abs(results.inspector.savedFollowDist - 2.9) < 1e-6 && Math.abs(results.inspector.reloadedFollowDist - 2.9) < 1e-6, 'manual inspector field edit saves and survives reload');
    console.log('  [ok] Inspector faction/behavior/route/distance fields + 2D route polyline & waypoints + manual edit + reload');

    for (const camMode of ['isometric_arpg', 'first_person']) {
      await loadEditorMap(env.ws, levelA, { key: 'editor_A_' + camMode, camMode });
      const schemaA = await env.ws.eval('({ e: window.WorkbenchValidate.validate(window.__workbench.state.data).errors, w: window.WorkbenchValidate.validate(window.__workbench.state.data).warnings })');
      assert.equal(schemaA.e.length, 0, 'Level A schema errors in editor: ' + JSON.stringify(schemaA.e.slice(0, 3)));
      assert.equal(schemaA.w.length, 0, 'Level A warnings in editor: ' + JSON.stringify(schemaA.w.slice(0, 3)));

      const outA = await env.ws.eval(`(${runScenarioA.toString()})(window.__workbench.view3d, ${JSON.stringify(camMode)})`);
      const sumA = summarizeA(outA);
      assert.equal(sumA.failed.length, 0, `Level A failed checks (${camMode}): ${sumA.failed.join(',')}`);
      results.A[camMode] = sumA.parityCore;
      console.log(`  [ok] Editor Level A ${camMode}: all ${Object.keys(sumA.checks).length} checkpoint groups passed`);

      // Immediately load Level B in SAME page (cross-map spatial cache reset regression)
      await loadEditorMap(env.ws, levelB, { key: 'editor_B_' + camMode, camMode });
      const schemaB = await env.ws.eval('({ e: window.WorkbenchValidate.validate(window.__workbench.state.data).errors, w: window.WorkbenchValidate.validate(window.__workbench.state.data).warnings })');
      assert.equal(schemaB.e.length, 0, 'Level B schema errors in editor: ' + JSON.stringify(schemaB.e.slice(0, 3)));
      assert.equal(schemaB.w.length, 0, 'Level B warnings in editor: ' + JSON.stringify(schemaB.w.slice(0, 3)));
      const outB = await env.ws.eval(`(${runScenarioB.toString()})(window.__workbench.view3d, ${JSON.stringify(camMode)})`);
      const sumB = summarizeB(outB);
      assert.equal(sumB.failed.length, 0, `Level B failed checks (${camMode}, after Level A in same page): ${sumB.failed.join(',')}`);
      results.B[camMode] = sumB.parityCore;
      console.log(`  [ok] Editor Level B ${camMode} (loaded right after Level A): all ${Object.keys(sumB.checks).length} checkpoint groups passed`);
    }
    assert.deepEqual(results.A.isometric_arpg, results.A.first_person, 'Level A FPS & Isometric ARPG must share identical NPC rules and outcomes');
    assert.deepEqual(results.B.isometric_arpg, results.B.first_person, 'Level B FPS & Isometric ARPG must share identical NPC rules and outcomes');
    for(const [label,m] of [['Y',yardMap()],['D',dialogueMap()],['P',burstMap()]]){
      await loadEditorMap(env.ws,m,{key:'extra'+label});
      await extraChecks(env.ws,false,label,results);
    }
    results.pageErrors = env.pageErrors.slice();
    assert.equal(results.pageErrors.length, 0, 'No uncaught page exceptions in editor: ' + JSON.stringify(results.pageErrors.slice(0, 3)));
    console.log('  [ok] FPS and isometric_arpg share identical NPC rules; zero uncaught page errors');
  } finally {
    await env.close();
  }
  return results;
}

async function part3StandaloneOfflineHtml(editorResults) {
  console.log('--- [Part 3] Standalone HTML export over file:// with CDP network OFFLINE ---');
  const { brain } = makeBrainSandbox();
  const rt = brain.WORKBENCH_HTML_RUNTIME;
  const exporter = brain.WorkbenchHtmlExporter;
  assert(rt && exporter && typeof exporter.buildStandaloneHtml === 'function', 'Bundled brain must expose WORKBENCH_HTML_RUNTIME and WorkbenchHtmlExporter');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lw-npc-accept-'));
  const chrome = await launchChrome();
  try {
    for (const [label, mapData, scenarioFn] of [['A', buildLevelA(), runScenarioA], ['B', buildLevelB(), runScenarioB],['Y',yardMap()],['D',dialogueMap()],['P',burstMap()]]) {
      if(process.env.EXTRAS_ONLY && scenarioFn) continue;
      if(label==='D'){
        const privateMap=clone(mapData);
        privateMap.meta.flowSource.text+='INTERNAL_DOC_241';
        privateMap.meta.flowManifest.items[0].summary='INTERNAL_LIST_241';
        privateMap.dialogues[0].lines[0].review='INTERNAL_LINE_241';
        for(const flags of [{},{includeDebugTools:true},{includeFlowAudit:true},{includeReviewMemos:true}]){
          const clean=exporter.sanitizeMapForPlaytest(privateMap,flags);
          assert(!clean.meta.flowSource && !clean.meta.flowManifest && !clean.meta.spacePlan);
          const html=exporter.buildStandaloneHtml({mapData:privateMap,...rt,...flags});
          assert(!/INTERNAL_(DOC|LIST|LINE)_241/.test(html));
          assert(html.includes(privateMap.dialogues[0].lines[0].text));
        }
        const debug=exporter.buildStandaloneHtml({mapData:privateMap,...rt,includeDebugTools:true,includeFlowAudit:true});
        assert(debug.includes('INTERNAL_DOC_241') && debug.includes('INTERNAL_LIST_241'));
        console.log('  [ok] Public HTML strips original text, audit and line notes. Dual opt-in retains audit data.');
      }
      const html = exporter.buildStandaloneHtml({ mapData, ...rt });
      const filePath = path.join(tmpDir, `level_${label}_standalone.html`);
      fs.writeFileSync(filePath, html, 'utf8');
      const fileUrl = 'file:///' + filePath.replace(/\\/g, '/').replace(/ /g, '%20');
      for (const camMode of scenarioFn?['isometric_arpg', 'first_person']:['first_person']) {
        const ws = await chrome.newPage();
        const externalRequests = [];
        const pageErrors = [];
        try {
          ws.listeners.add(msg => {
            if (msg.method === 'Network.requestWillBeSent') {
              const u = msg.params.request?.url || '';
              if (/^https?:/i.test(u)) externalRequests.push(u);
            }
            if (msg.method === 'Runtime.exceptionThrown') {
              pageErrors.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || 'unknown');
            }
          });
          await ws.send('Page.enable');
          await ws.send('Runtime.enable');
          await ws.send('Network.enable');
          await ws.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
          await ws.send('Page.navigate', { url: fileUrl });

          const t0 = Date.now();
          let ready = false;
          while (Date.now() - t0 < 30000) {
            const ok = await ws.eval('Boolean(window.__standalonePlaytest && window.__standalonePlaytest.view3d && window.__standalonePlaytest.view3d.playtestState)', { awaitPromise: false }).catch(() => false);
            if (ok) { ready = true; break; }
            await new Promise(r => setTimeout(r, 150));
          }
          assert(ready, `Standalone HTML ${label} failed to init offline over file://`);

          if(!scenarioFn){
            await extraChecks(ws,true,label,editorResults);
            assert.deepEqual(pageErrors,[]);assert.deepEqual(externalRequests,[]);
            continue;
          }
          const runInStandalone = `(async () => {
            const sp = window.__standalonePlaytest;
            const v = sp.view3d;
            if (v.setView) v.setView('walk');
            return (${scenarioFn.toString()})(v, ${JSON.stringify(camMode)});
          })()`;
          const out = await ws.eval(runInStandalone);
          const sum = label === 'A' ? summarizeA(out) : summarizeB(out);
          assert.equal(sum.failed.length, 0, `Standalone HTML Level ${label} (${camMode}) failed checks: ${sum.failed.join(',')}`);
          assert.deepEqual(sum.parityCore, editorResults[label][camMode], `Standalone HTML Level ${label} (${camMode}) results must be identical to editor`);
          assert.equal(externalRequests.length, 0, `Standalone HTML made external network requests: ${externalRequests.slice(0, 5).join(', ')}`);
          assert.equal(pageErrors.length, 0, `Standalone HTML uncaught errors: ${JSON.stringify(pageErrors.slice(0, 3))}`);

          // Offline reload (Page.reload keeps network offline emulation on target) -> re-run -> identical outcome
          await ws.send('Page.reload');
          const t1 = Date.now();
          let reReady = false;
          while (Date.now() - t1 < 30000) {
            const ok = await ws.eval('Boolean(window.__standalonePlaytest && window.__standalonePlaytest.view3d)', { awaitPromise: false }).catch(() => false);
            if (ok) { reReady = true; break; }
            await new Promise(r => setTimeout(r, 150));
          }
          assert(reReady, 'Standalone HTML failed to re-init after reload');
          const out2 = await ws.eval(runInStandalone);
          const sum2 = label === 'A' ? summarizeA(out2) : summarizeB(out2);
          assert.equal(sum2.failed.length, 0, `Standalone HTML after reload failed checks: ${sum2.failed.join(',')}`);
          assert.deepEqual(sum2.parityCore, editorResults[label][camMode], 'Standalone HTML after reload produces identical NPC/story outcomes');
          assert.equal(externalRequests.length, 0, 'Standalone HTML reload made external network requests');
          console.log(`  [ok] Standalone Level ${label} ${camMode}: offline file:// parity with editor, reload parity, 0 external network requests`);
        } finally {
          try { ws.close(); } catch {}
        }
      }
    }
  } finally {
    await chrome.close();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

(async () => {
  const t0 = Date.now();
  if(process.env.EXTRAS_ONLY){
    const env=await openEditor(pluginDir),results={};
    try{for(const [label,m] of [['Y',yardMap()],['D',dialogueMap()],['P',burstMap()]]){
      await loadEditorMap(env.ws,m,{key:'extra'+label});
      await extraChecks(env.ws,false,label,results);
    }}finally{await env.close()}
    await part3StandaloneOfflineHtml(results);return;
  }
  await part1BrainAndStatic();
  if (process.env.STATIC_ONLY) return;
  const editorResults = await part2EditorBrowser();
  await part3StandaloneOfflineHtml(editorResults);
  console.log(`\nALL NPC + SPACE + PREFLIGHT ACCEPTANCE CHECKS PASSED in ${((Date.now() - t0) / 1000).toFixed(1)}s (criteria 1-6, dialogue/flow, quest navigation and P0 perf).`);
})().catch(err => {
  console.error('\nACCEPTANCE FAILED:', err && err.stack || err);
  process.exit(1);
});
