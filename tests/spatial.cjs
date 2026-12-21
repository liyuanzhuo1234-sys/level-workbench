'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict');
const read=name=>fs.readFileSync(path.join(__dirname,'../plugin',name),'utf8');
const ctx={};
vm.runInNewContext(read('lib/core.js'),ctx);
const {LevelPipeline:L,WorkbenchGeometry:G}=ctx;
const front=L.buildOfflineDraftFromBrief('双层线性教堂').data;
for (const [mode,b] of [
  ['window',{floorId:'1F',minX:1,minZ:-.5,maxX:7,maxZ:1}],
  ['balcony',{floorId:'2F',minX:13,minZ:-4,maxX:20,maxZ:0}]
]){
  const ops=L.regionPreset(front,b,mode);
  const result=L.proposeRegion(front,b,ops);
  assert.equal(result.warnings.length,0);
  if (mode==='balcony') {
    assert.equal(result.data.rooms.at(-1).edgeOverrides.length,3);
    assert.equal(result.data.doors.length,front.doors.length+1);
    assert(G.analyzeDynamicReachability(result.data).confirmedReachableRooms.includes(ops[0].id));
  }
}
assert.throws(()=>L.regionPreset(front,{floorId:'1F',minX:28,minZ:19,maxX:33,maxZ:21},'window'));
let samples=0;
for(const floors of ['单层','双层','三层']){
  for(const theme of ['潜入医院','仓库','大型神殿','线性教堂']){
    for(const rule of ['撤离','机关首领撤离']){
      const brief=floors+theme+rule;
      const {data:m,validation:v}=L.buildOfflineDraftFromBrief(brief);
      assert.equal(v.errors.length+v.warnings.length,0,brief+JSON.stringify(v));
      assert.equal(G.validateTriggerRules(m).length,0);
      const a=G.analyzeDynamicReachability(m);
      assert.equal(a.confirmedReachableRooms.length,m.rooms.length,brief);
      const summary=L.spatialReview(m);
      for(const s of summary.sections)assert.equal(s.offPlanSamples,0,brief+' '+s.routeId);
      const find=id=>m.rooms.find(r=>r.id===id);
      const main=m.routes[0].points;
      const lever=main.findIndex(([x,z])=>x===13.7&&z===13.3);
      const gate=main.findIndex(([x,z])=>x===G.boxOf(find('r_hall').points).maxX&&z===4);
      if(rule.includes('机关'))assert(lever>0 && gate>lever,brief);
      if(!theme.includes('线性')){
        assert(summary.sections[1].roomIds.join(',')==='r_entry,r_court,r_flank,r_hall');
        if(floors!=='单层'){
          const bal=G.boxOf(find('r_balcony').points);
          assert(bal.minZ<G.boxOf(find('r_hall').points).minZ);
          assert.equal(m.stairs.filter(s=>s.toFloorId==='2F').length,2);
          assert(summary.sections[2].roomIds.join(',')==='r_entry,r_landing,r_balcony,r_2f_overlook,r_hall');
        }
      }else assert(!find('r_court'));
      samples++;
    }
  }
}
const m=L.buildOfflineDraftFromBrief('双层潜入教堂阳台').data;
const box={floorId:'1F',minX:8,maxX:20,minZ:-1,maxZ:9},base=JSON.stringify(m);
const edit=ops=>L.proposeRegion(m,box,ops);
for(const mode of ['cover','low','high','clear']){
  const preview=edit(L.regionPreset(m,box,mode));
  assert(preview.changed.length>0);
  assert.equal(JSON.stringify(m),base);
  assert.equal(JSON.stringify(preview.data.rooms),JSON.stringify(m.rooms));
  assert.equal(JSON.stringify(preview.data.stairs),JSON.stringify(m.stairs));
}
const cover={type:'objects',id:'o_hall_cover_s'};
assert.throws(()=>edit([{...cover,set:{points:[[0,0],[1,0],[1,1],[0,1]]}}]),/Outside/);
assert.throws(()=>edit([{...cover,set:{floorId:'2F'}}]),/scope/);
assert.throws(()=>edit([{type:'objects',id:'o_2f_supply',remove:true}]),/Locked/);
assert.throws(()=>edit([{type:'objects',id:'o_climax_altar',remove:true}]),/Locked/);
assert.throws(()=>edit([{type:'stairs',id:'st_1f_2f',remove:true}]),/ID/);
assert.throws(()=>edit([{...cover,set:{height:.8}},{type:'rooms',id:'r_rest',remove:true}]),/Locked/);
assert.equal(JSON.stringify(m),base);
console.log(samples+' plans; selection, isolation and validation passed');

// Real JS brain and UI protocol, simulated Cindy task and storage.
(async()=>{
  const messages=[],tasks=[],writes=[];
  const cindy={
    fs:async req=>{if(req.op==='write')writes.push(req.path);return {ok:true};},
    tasks:{create:async()=>({taskId:'local-id',revision:0}),send:async req=>{tasks.push(req);}}
  };
  class Channel {postMessage(msg){messages.push(msg);}}
  const brain={cindy, BroadcastChannel:Channel, console, setTimeout,clearTimeout,TextEncoder,TextDecoder};
  brain.window=brain;
  vm.runInNewContext(read('main.js').replace('    startBrain();','    root.test={handleTool,handleUiRequest};'),brain);
  const {handleUiRequest,handleTool}=brain.test;
  await handleUiRequest({reqId:'abc',action:'region-draft',brief:'降低大厅掩体',ticket:'sel',box,context:L.regionContext(m,box)});
  assert.equal(tasks.length,1,JSON.stringify(messages.at(-1)));
  assert(tasks[0].text.includes('o_hall_cover_s'));
  const args={ticket:'sel',ops:[{...cover,set:{height:.95}}],session_context:{session_id:'local-id'}};
  assert.equal((await handleTool('apply_patch',args)).errorCode,'PREVIEW_ONLY');
  assert.equal((await handleTool('preview_region',{...args,ticket:'other'})).ok,false);
  assert.equal((await handleTool('preview_region',args)).ok,true);
  const candidate=edit(messages.find(m=>m.type==='region-proposal').ops);
  assert.equal(candidate.changed[0].after.height,.95);
  assert.equal(writes.length,0);
  const response=await handleTool('get_map',{key:'showcase',includeJson:false});
  assert(response.result?.designDiagnostics?.spatialReview,JSON.stringify(response).slice(0,250));
  const plan=await handleTool('plan_design_intent',{brief:'设计双层医院潜入关卡',stage:'plan'});
  assert(plan.result?.spatialProgram?.turn,JSON.stringify(plan).slice(0,230));
  console.log('Brain, planning, diagnostics and preview-only task passed');
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
