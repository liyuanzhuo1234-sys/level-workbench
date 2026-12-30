'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../plugin');
const read = name => fs.readFileSync(path.join(root,name),'utf8');
const storage = new Map(), sent = [], messages = [];
let nTasks = 0;
function boot() {
  class Channel { postMessage(m) { messages.push(m); } }
  const cindy = {
    fs: async r => {
      const key = r.root + ':' + r.path;
      if (r.op === 'read') return storage.has(key) ? {ok:true,content:storage.get(key)} : {ok:false,errorCode:'ENOENT'};
      if (r.op === 'write') {storage.set(key,r.content);return {ok:true};}
      if (r.op === 'delete') storage.delete(key);
      return {ok:true};
    },
    tasks: {
      capabilities: async () => ({messageContext:true}),
      create: async r => ({taskId:'task-'+(++nTasks),revision:0,title:r.title}),
      send: async r => {sent.push(r);return {ok:true};},
    },
  };
  const box = {cindy,BroadcastChannel:Channel,console,setTimeout,clearTimeout,TextEncoder,TextDecoder,Buffer};
  box.window = box;
  vm.runInNewContext(read('main.js').replace('    startBrain();','    root.test={handleTool,handleUiRequest};'),box);
  return box;
}
const scores = v => ({briefFit:v,originality:v,spatialPlay:v,pacing:v,feasibility:v});
const pitch = (id, fit, v) => ({id,title:'Pitch '+id,playerExperience:'Traverse and discover '+id,topology:'Layout '+id,
  signatureMechanic:'Mechanic '+id,tradeoff:'Tradeoff '+id,capabilityLimits:fit==='unsupported'?'requires unimplemented runtime':'uses supported primitives',
  beats:['orient','decision','resolution'],runtimeFit:fit,scores:scores(v)});
function session(id){return {session_context:{session_id:id}};}
(async () => {
  let brain=boot(), {handleTool:tool,handleUiRequest:ui}=brain.test;
  const map = brain.LevelPipeline.buildOfflineDraftFromBrief('自然森林溪谷 斜俯视 ARPG 关卡',{seed:19}).data;
  await ui({reqId:'normal',action:'start-codesign-session',style:'draft',brief:'normal draft'});
  assert.equal(sent.length,1);
  assert(sent[0].context.includes('DRAFT FIRST'));
  assert(!sent[0].context.includes('OPTIONAL CONCEPT CONTEST'));
  assert((await tool('create_or_update_map',{key:'normal-map',mapJson:map,openCanvas:false,...session('task-1')})).ok);
  assert.equal((await tool('submit_design_contest',{mapKey:'unused',candidates:[],...session('task-1')})).errorCode,'CONTEST_NOT_REQUESTED');

  // The real toolbar RPC path starts just ONE model session and does not touch an attached map.
  await ui({reqId:'contest',action:'start-codesign-session',style:'contest',brief:'被淹没的古城',mapKey:'normal-map',mapData:{meta:{title:'DO NOT OVERWRITE'}}});
  assert.equal(sent.length,2);
  assert.match(sent[1].context,/exactly THREE short concept pitches/);
  assert.match(sent[1].context,/submit_design_contest/);
  assert(!sent[1].context.includes('Active map key: normal-map'));
  const s=session('task-2');
  assert.equal((await tool('create_or_update_map',{key:'loser',mapJson:map,...s})).errorCode,'CONTEST_PENDING');
  assert.equal((await tool('apply_patch',{key:'normal-map',saveAsKey:'loser',patch:{},...s})).errorCode,'CONTEST_PENDING');
  const plan=await tool('plan_design_intent',{brief:'斜俯视古城关卡',creationMode:'contest',...s});
  assert(plan.ok && plan.result.conceptContest.status==='pending');
  const a=pitch('A','supported',3), b=pitch('B','supported',4), c=pitch('C','unsupported',5);
  assert.equal((await tool('submit_design_contest',{mapKey:'winner-map',candidates:[a,b,b],...s})).errorCode,'INVALID_CONTEST');
  const result=await tool('submit_design_contest',{mapKey:'winner-map',candidates:[a,b,c],...s});
  assert(result.ok && result.result.winnerId==='B' && result.result.enforced);
  assert.equal(result.result.basis,'agent_design_judgment');
  assert.equal((await tool('create_or_update_map',{key:'loser',mapJson:map,...s})).errorCode,'CONTEST_WINNER_ONLY');
  // Restart host: persistent winner guard and report must survive.
  brain=boot();({handleTool:tool,handleUiRequest:ui}=brain.test);
  assert.equal((await tool('create_or_update_map',{key:'loser',mapJson:map,...s})).errorCode,'CONTEST_WINNER_ONLY');
  assert.equal((await tool('submit_design_contest',{mapKey:'different',candidates:[a,b,c],...s})).result.mapKey,'winner-map');
  const winner=await tool('create_or_update_map',{key:'winner-map',mapJson:map,openCanvas:false,...s});
  assert(winner.ok,JSON.stringify(winner).slice(0,500));
  assert.equal((await tool('get_map',{key:'normal-map',includeJson:true})).result.revision,1);
  assert.equal((await tool('get_map',{key:'winner-map',includeJson:true})).result.revision,1);
  assert.equal((await tool('get_map',{key:'loser',includeJson:true})).ok,false);
  assert.equal((await tool('apply_patch',{key:'winner-map',saveAsKey:'second-winner',patch:{},...s})).errorCode,'CONTEST_WINNER_ONLY');
  const patched=await tool('apply_patch',{key:'winner-map',expectedRevision:1,patch:{meta:{title:'Winner edited'}},...s});
  assert(patched.ok,JSON.stringify(patched).slice(0,500));

  // Keyword routes through the same policy, normal discussion is unchanged.
  await ui({reqId:'keyword',action:'start-codesign-session',style:'discuss',brief:'竞稿模式：自由发挥'});
  assert.equal(sent.length,3);
  assert.match(sent[2].context,/OPTIONAL CONCEPT CONTEST/);
  const direct=session('direct-chat');
  const directPlan=await tool('plan_design_intent',{brief:'/contest new isometric dungeon',...direct});
  assert(directPlan.ok && directPlan.result.conceptContest.status==='pending');
  assert.equal((await tool('create_or_update_map',{key:'direct-loser',mapJson:map,...direct})).errorCode,'CONTEST_PENDING');
  // Manifest and UI wiring (actual DOM click coverage in editor.cjs where Edge is available).
  const manifest=JSON.parse(read('ghost.json'));
  assert(manifest.tools.some(t=>t.name==='submit_design_contest'));
  assert.match(read('main-view.html'),/id="aiStyleContestBtn"[^>]*aria-pressed="false"/);
  assert.match(read('main-view.js'),/let designStyle = 'discuss'/);
  console.log('PASS contest default-off, one task, prompt + tool registration, pending guard, invalid pitches, feasibility selection, restart persistence, winner-only save/patch, keyword routing, existing map intact');
})().catch(e=>{console.error(e);process.exitCode=1;});
