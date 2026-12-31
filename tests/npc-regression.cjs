'use strict';
// Exercise the real renderer and F dispatcher against a small, in-memory map.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname,'../plugin');
const {buildStandaloneHtml}=require('../plugin/lib/html-exporter.js');
const read = name=>fs.readFileSync(path.join(root,name),'utf8');
const {buildLevelA} = require('./lib/acceptance-fixtures.cjs');

function exercise() {
  const wb = window.__workbench || window.__standalonePlaytest;
  const m = wb.state?.data || wb.MAP_DATA, v = wb.view3d;
  const npc = () => v.playtestState.npcs.find(n=>n.id==='guide');
  const done = () => v.getStorySnapshot().completed;
  const failed = () => v.getStorySnapshot().failed;
  const hits = () => v.getFlowPlayback().interactionHistory.map(h=>h.ruleId).join(',');
  const story = (id,step,objectives=[],extra={}) => ({id,title:id,position:[0,0,0],triggerRadius:3,step,
    linearLock:true,branch:'main',prereqs:[],objectives,...extra});
  const start = (nodes, opts={}) => {
    m.storyNodes=nodes; m.events=opts.events||[]; m.dialogues=opts.dialogues||[];
    m.objects=opts.objects||[]; m.cutscenes=opts.cutscenes||[];
    Object.assign(m.enemies[0],{center:[1,0],initialHidden:false,behavior:{mode:'idle'},...opts.npc});
    v.startStoryFromNode(opts.from||nodes[0].id);
    v.stepPlaytest(.03);
  };
  const line = (id,extra={})=>({id,lines:[{speaker:'Guide',speakerId:'guide',text:id,style:'fullscreen',advanceMode:'interact'}],...extra});
  const talk = (id,extra={})=>({id,triggerType:'interact',from:['guide'],actions:[{type:'play_dialogue',dialogueId:id}],...extra});
  const goal = id=>[{type:'complete_dialogue',dialogueId:id}];
  const steps = [story('greet',1,goal('intro'),{guideTargetId:'guide'}),story('report',2,goal('news'),{guideTargetId:'guide',prereqs:['greet']})];
  const conversations={dialogues:[line('intro'),line('news',{trigger:{type:'interact',sourceId:'guide'}})],events:[talk('intro')]};
  const result={};
  start(steps,conversations);
  v.tryWalkInteract();
  result.firstOnly=hits()==='intro';
  v.advanceDialogue();v.stepPlaytest(.05);v.tryWalkInteract();
  result.secondAvailable=hits()==='intro,@dialogue/news'&&v.playtestState.activeDialogue?.dialogueId==='news';
  v.advanceDialogue();v.stepPlaytest(.05);
  result.dialogueDone=done().includes('report');
  const later=story('later',2,goal('news'),{prereqs:['go'],guideTargetId:'guide'});
  start([story('go',1,[{type:'activate_trigger',targetId:'laterSwitch'}]),later],
    {dialogues:[line('news')],events:[talk('news')]});
  const prompt=v.playtestState.prompt;
  v.tryWalkInteract();
  result.futureHidden=prompt?.entityId!=='guide'&&!hits()&&!v.playtestState.activeDialogue;
  // A repeatable rule must still wait for its main quest step.
  const repeatNews=talk('news',{triggerConfig:{repeatable:true}});
  start([story('go',1,goal('ready')),later],{dialogues:[line('ready'),line('news')],events:[repeatNews]});
  result.repeatLockedPrompt=v.playtestState.prompt?.entityId!=='guide';
  v.tryWalkInteract();
  result.repeatLockedKey=!hits()&&!v.playtestState.activeDialogue&&!v.playtestState.firedRules.includes('news')
    &&!v.playtestState.activated.includes('guide');
  start([story('go',1,goal('ready')),{...later,linearLock:false}],
    {dialogues:[line('ready'),line('news')],events:[repeatNews]});
  v.tryWalkInteract();
  result.parallelStillNeedsPrereqs=!hits();
  v.playDialogue('ready');v.advanceDialogue();v.stepPlaytest(.05);v.tryWalkInteract();
  result.parallelAfterPrereqs=hits()==='news';
  const report={...steps[1],objectives:[...goal('news'),...goal('finish')]};
  start([steps[0],report],{dialogues:[line('intro'),line('news'),line('finish')],events:[talk('intro'),repeatNews]});
  v.tryWalkInteract();
  result.repeatDoesNotLeakIntoIntro=hits()==='intro';
  v.advanceDialogue();v.stepPlaytest(.05);
  result.noQueuedFutureLine=!v.playtestState.activeDialogue;
  for(let i=0;i<2;i++){
    v.tryWalkInteract();v.advanceDialogue();v.stepPlaytest(.05);
  }
  result.repeatDuringOwnStep=hits()==='intro,news,news'&&!done().includes('report');
  v.playDialogue('finish');v.advanceDialogue();v.stepPlaytest(.05);v.tryWalkInteract();
  result.repeatStopsAfterStep=done().includes('report')&&hits()==='intro,news,news'&&!v.playtestState.activeDialogue;
  start(steps,{...conversations,objects:[{id:'switch',kind:'interaction',floorId:'1F',name:'Switch',
    points:[[-.2,-.2],[.2,-.2],[.2,.2],[-.2,.2]]}],
    events:[...conversations.events,{id:'switchRule',triggerType:'interact',from:['switch'],actions:[{type:'show_message',text:'switch'}]}]});
  v.tryWalkInteract();
  result.nearbySwitchDoesNotSteal=hits()==='intro';
  start([story('free',1)],{events:[{id:'ring',triggerType:'interact',from:['guide'],triggerConfig:{repeatable:true},actions:[{type:'show_message',text:'ring'}]}]});
  v.tryWalkInteract();v.tryWalkInteract();
  result.repeatable=hits()==='ring,ring';
  start([story('free',1)],{events:[{id:'ring',triggerType:'interact',from:['guide','remote'],require:'all',triggerConfig:{repeatable:true},actions:[{type:'show_message',text:'ring'}]}]});
  v.tryWalkInteract();
  result.allBeforeRepeat=!hits();
  const damage={type:'damage_npc',targetId:'guide',damage:1000}, revive={type:'spawn_npc',targetId:'guide'};
  const act=()=>{v.playDialogue('cmd');v.advanceDialogue();v.stepPlaytest(.02);};
  start([story('safe',1,[{type:'npc_alive',npcId:'guide'}],{failOnNpcFail:['guide']})],
    {dialogues:[line('cmd',{onCompleteActions:[damage]})],events:[talk('intro')],npc:{behavior:{mode:'idle',failOnDeath:true}}});
  act();
  result.deadIsDead=npc().hp===0&&!npc().alive;
  result.completedRemainsDone=done().includes('safe')&&!failed().includes('safe');
  v.tryWalkInteract();
  result.noGhostInteraction=!hits();
  start([story('rescue',1,[{type:'escort_complete',npcId:'guide'}])],
    {dialogues:[line('cmd',{onCompleteActions:[damage]}),line('revive',{onCompleteActions:[revive]})]});
  act();
  result.implicitFailure=failed().includes('rescue');
  v.playDialogue('revive');v.advanceDialogue();v.stepPlaytest(.02);
  result.reviveUnlocks=npc().alive&&npc().hp>0&&!failed().includes('rescue');
  start([story('hidden',1,[{type:'npc_alive',npcId:'guide'}])],{npc:{initialHidden:true}});
  result.hiddenNotAliveGoal=!done().includes('hidden');
  const prior=story('before',1,[],{onCompleteActions:[revive,{type:'set_npc_behavior',mode:'lead',targetId:'guide',routePoints:[{x:10,z:0}]}]});
  const next=story('next',2,goal('intro'),{prereqs:['before'],position:[10,0,0],guideTargetId:'guide'});
  start([prior,next],{from:'next',npc:{initialHidden:true},dialogues:[line('intro')],events:[talk('intro')]});
  result.resumeHasActor=!npc().hidden&&Math.abs(npc().x-10)<.5&&!hits()&&!v.getFlowPlayback().dialogueHistory.length;
  v.tryWalkInteract();result.resumeCanTalk=hits()==='intro';
  const atTen={...steps[1],position:[10,0,0]};
  const move={type:'move_npc',targetId:'guide',toPoint:[10,0]};
  const arrived=()=>!npc().hidden&&Math.abs(npc().x-10)<.05&&Math.abs(npc().z)<.05;
  const meet=(extra,events=[],initialHidden=false)=>{
    start([steps[0],atTen],{from:'report',npc:{initialHidden},
      dialogues:[line('intro',extra),line('news'),line('other')],events:[talk('intro'),talk('news'),...events]});
  };
  meet({onCompleteActions:[move,{type:'teleport_player',toPoint:[-5,0]}]});
  result.dialogueMoveAtTen=arrived()&&v.playtestState.prompt?.entityId==='guide';
  result.noSyntheticPlayback=!hits()&&!v.getFlowPlayback().dialogueHistory.length
    &&!v.playtestState.completedDialogues.length&&!v.playtestState.firedRules.length&&v.playerState.x===10;
  v.tryWalkInteract();
  result.talkAtRestoredEndpoint=hits()==='news'&&v.playtestState.activeDialogue?.dialogueId==='news';
  const after={id:'walk',triggerType:'dialogue_complete',from:['intro'],actions:[move]};
  meet({},[after]);
  result.dialogueCompleteEventMove=arrived()&&!v.playtestState.firedRules.includes('walk');
  v.tryWalkInteract();
  result.talkAfterMoveEvent=hits()==='news';
  meet({onCompleteActions:[{type:'set_npc_behavior',targetId:'guide',mode:'lead',routePoints:[[4,0],[10,0]]}]});
  result.dialogueLeadEndpoint=arrived();
  meet({onCompleteActions:[move]},[],true);
  result.dialogueMoveRevealsActor=arrived();
  meet({},[{...after,from:['intro','other'],require:'all'}]);
  result.skipUnmetDialogueRule=npc().x===1;
  meet({},[{...after,from:['intro','other'],require:'any'}]);
  result.dialogueAnyRule=arrived();
  meet({onCompleteActions:[{...move,toPoint:[4,0]}]},[after]);
  result.completionOrder=arrived();
  meet({nextDialogueId:'news',onCompleteActions:[move]});
  result.resumeLinkedDialogue=arrived()&&!hits()&&v.playtestState.activeDialogue?.dialogueId==='news'
    &&v.getFlowPlayback().dialogueHistory.length===1;
  const sameActor={...steps[0],objectives:[{type:'interact',targetId:'guide'},...goal('intro')]};
  const walking={dialogues:[line('intro',{onCompleteActions:[move]}),line('news')],events:[talk('intro'),talk('news')]};
  start([sameActor,atTen],walking);
  v.tryWalkInteract();v.advanceDialogue();
  for(let i=0;i<80;i++)v.stepPlaytest(.1);
  result.continuousWalk=done().includes('greet')&&npc().lastCompletedMode==='lead'
    &&Math.abs(npc().x-10)<=npc().arriveRadius&&hits()==='intro';
  start([sameActor,atTen],{...walking,from:'report'});
  result.noAutoTalkFromPastInteract=arrived()&&!v.playtestState.activeDialogue&&!hits();
  v.tryWalkInteract();
  result.combinedObjectiveNeedsRealKey=hits()==='news';
  start([steps[0],atTen],{...walking,from:'report'});
  v.previewStoryNode('report');v.stepPlaytest(.05);v.tryWalkInteract();
  result.previewAtTen=arrived()&&hits()==='news';
  const tele={type:'teleport_player',toPoint:[14,0]};
  start([story('begin',1)],{dialogues:[line('cmd',{onCompleteActions:[tele]})]});
  result.hasPath=!!v.setIsometricClickPath(-7,0,0);
  act();
  for(let i=0;i<8;i++)v.stepPlaytest(.05);
  result.teleportStopsOldPath=!v.playerState.clickPath?.length&&!v.playerState.clickTarget&&Math.abs(v.playerState.x-14)<.05;
  const cs={id:'warp',duration:1,skippable:true,tracks:[{type:'signal',t:.6,onceOnSkip:true,actions:[tele]}]};
  start([story('begin',1)],{cutscenes:[cs]});
  v.playCutscene('warp');v.skipCutscene();v.stepPlaytest(.04);
  result.skipKeepsTeleport=Math.abs(v.playerState.x-14)<.05;
  start([story('begin',1)],{cutscenes:[cs]});
  v.playCutscene('warp'); v.stepCutscene(1); v.stepPlaytest(.04);
  result.normalKeepsTeleport=Math.abs(v.playerState.x-14)<.05;
  start([story('begin',1)],{cutscenes:[cs]});
  v.playCutscene('warp',{previewOnly:true});v.skipCutscene();v.stepPlaytest(.04);
  result.previewDoesNotTeleport=Math.abs(v.playerState.x)<.05&&!v.getFlowPlayback().completedCutscenes.includes('warp');
  start([story('begin',1,[],{onEnterActions:[revive,revive,revive]})],{npc:{initialHidden:true}});
  result.uniqueActor=v.playtestState.npcs.filter(a=>a.id==='guide'&&!a.hidden&&a.alive).length===1;
  start([story('before',1),story('side',2,goal('detour'),{branch:'side'}),next],
    {from:'next',dialogues:[line('intro'),line('detour')]});
  result.noSideCredit=done().includes('before')&&!done().includes('side');
  v.previewStoryNode('next');v.resetPlaytest(true);
  result.resetExitsPreview=v.getStorySnapshot().mode==='continuous'&&v.getStorySnapshot().previewNodeId===null;
  start([story('unlock',1,[],{onCompleteActions:[{type:'play_dialogue',dialogueId:'auto'}]}),
         story('auto',2,goal('auto'),{prereqs:['unlock']})],{from:'auto',dialogues:[line('auto')]});
  result.pendingLineResumes=v.playtestState.activeDialogue?.dialogueId==='auto'&&v.getFlowPlayback().dialogueHistory.length===1&&!hits();
  start([story('goal',1,[{type:'activate_trigger',targetId:'laterSwitch'}]),
         story('optional',2,goal('news'),{branch:'side',linearLock:false,guideTargetId:'guide'})],
        {dialogues:[line('news')],events:[talk('news')]});
  v.tryWalkInteract();result.optionalDialogue=hits()==='news';
  const twin=structuredClone(m.enemies[0]);twin.id='double';
  const sample={enemies:[m.enemies[0],twin],storyNodes:steps,dialogues:conversations.dialogues,events:[talk('intro')]};
  const check=window.WorkbenchGeometry.auditInteractionTargets;
  result.duplicateWarning=check(sample).warnings.some(w=>w.code==='interaction-npc-identity'&&w.candidates.includes('double'));
  result.noSquadWarning=!check({enemies:sample.enemies}).warnings.some(w=>w.code==='interaction-npc-identity');
  sample.enemies.pop();
  sample.objects=[{id:'marker',name:'交谈标记',kind:'trigger-zone',states:[{id:'off',interactable:false},{id:'on',interactable:false}]}];
  sample.events=[talk('intro',{from:['guide','marker'],require:'all'})];
  result.inactiveGateNotTarget=check(sample).objectCount===0&&check(sample).errors.length===0;
  sample.objects[0].states[1].interactable=true;
  result.realSwitchStillChecked=check(sample).objectCount===1;
  return result;
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--enable-unsafe-swiftshader','--disable-background-networking']});
  try {
    const page=await browser.newPage();
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('https://wb.test/**',route=>{
      const f=path.join(root,new URL(route.request().url()).pathname);
      return f.startsWith(root+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile()?route.fulfill({path:f}):route.fulfill({json:{context:{uiLocale:'zh-CN'},ok:true}});
    });
    await page.goto('https://wb.test/main-view.html');
    const m=buildLevelA();
    for(const key of ['objects','storyNodes','events','links','routes','dialogues','cutscenes','art','vfx'])m[key]=[];
    m.enemies=[{id:'guide',name:'Guide',faction:'friendly',behavior:{mode:'idle'},center:[1,0],hp:100,floorId:'1F',surfaceId:'ts_village'}];
    await page.evaluate(async m=>{
      __workbench.loadMap('npc-regression',m); await __workbench.setMode('3d');
      const v=__workbench.view3d; v.setView('walk');v.setPlayCamMode('isometric_arpg');
    },m);
    const editor=await page.evaluate(exercise);
    const tmp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'wb-npc-'));
    const file=path.join(tmp,'story.html');
    try {
      fs.writeFileSync(file,buildStandaloneHtml({mapData:m,threeJs:read('vendor/three.min.js'),
        coreJs:read('lib/core.js'),artVfxJs:read('lib/procedural-art-vfx.js'),view3dJs:read('lib/workbench-3d.js')}));
      await page.goto(require('node:url').pathToFileURL(file).href);
      await page.waitForFunction(()=>window.__standalonePlaytest?.view3d.ready);
      await page.evaluate(()=>__standalonePlaytest.view3d.setPlayCamMode('isometric_arpg'));
      const offline=await page.evaluate(exercise);
      console.log(JSON.stringify({editor,offline},null,2));
      assert.deepEqual(errors,[]);
      assert.deepEqual(offline,editor);
      assert.deepEqual(Object.keys(editor).filter(k=>!editor[k]),[]);
    } finally {
      if(fs.existsSync(file))fs.unlinkSync(file);
      fs.rmdirSync(tmp);
    }
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
