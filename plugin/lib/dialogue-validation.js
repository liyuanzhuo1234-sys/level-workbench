  function validateDialogues(data) {
    if (data.dialogues===undefined && !data.storyNodes?.length && !data.cutscenes?.length && !data.enemies?.length) return [];
    const errors = [], byId = new Map(), edges = new Map(), maps = buildRuleContextMaps(data);
    const err = (id,msg,code='dialogue-invalid')=>errors.push({id,code,msg:id+' '+msg});
    if (data.dialogues!==undefined && (!Array.isArray(data.dialogues) || data.dialogues.some(d=>!d))) err('dialogues','须为对白对象数组');
    const sources = { interact:[...(data.objects||[]),...(data.enemies||[])], npc_arrived:data.enemies,
      node_enter:data.storyNodes, story_node:data.storyNodes, enter_zone:[...(data.objects||[]),...(data.rooms||[]),...(data.terrain?.surfaces||[])] };
    const occupied = new Set(['events','links','objects','enemies','doors','rooms','storyNodes','cutscenes','art','vfx','floors','routes','stairs'].flatMap(k=>Array.isArray(data[k])?data[k].map(o=>o?.id):[]).concat((data.terrain?.surfaces||[]).map(s=>s.id)));
    for (const d of dialogueList(data)) {
      const id=d.id;
      if (!hasText(id) || !/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/.test(id) || byId.has(id) || occupied.has(id)) err(id,'对白 ID 重复或无效');
      byId.set(id,d); edges.set(id,[]);
      if (!Array.isArray(d.lines)||!d.lines.length) err(id,'lines 不能为空');
      else d.lines.forEach((l,i)=>{
        if (l?.style!==undefined && !['fullscreen','casual','floating'].includes(l.style)) err(id,'第 '+(i+1)+' 句 style 只支持 fullscreen、casual、floating','dialogue-style-invalid');
        if (!hasText(l?.speaker)||!hasText(l?.text)|| (l.speakerId!==undefined && !maps.enemyIds.has(l.speakerId)) ||
          (l.durationSec!==undefined && !(Number.isFinite(l.durationSec)&&l.durationSec>0))) err(id,'第 '+(i+1)+' 句说话人、台词、NPC 或时长无效');
      });
      if (!['auto','duration','interact',undefined].includes(d.advanceMode) || (d.walkAndTalk!==undefined && typeof d.walkAndTalk!=='boolean')) err(id,'推进方式或 walkAndTalk 无效');
      if (d.trigger!==undefined && !(d.trigger?.type==='manual' && d.trigger.sourceId===undefined) &&
        !Object.hasOwn(sources,d.trigger?.type)) err(id,'触发类型无效');
      else if (d.trigger && d.trigger.type!=='manual' && !sources[d.trigger.type]?.some(x=>x.id===d.trigger.sourceId)) err(id,'触发源不存在');
      if (d.nextDialogueId!==undefined) edges.get(id).push(d.nextDialogueId);
      if (d.onCompleteActions!==undefined && !Array.isArray(d.onCompleteActions)) err(id,'onCompleteActions 须为数组');
      else (d.onCompleteActions||[]).forEach((a,i)=>{
        for (const issue of inspectSingleAction(a,data,maps,id+'.onCompleteActions['+i+']')) err(id,issue.reason,issue.code);
        if (a?.type==='play_dialogue') edges.get(id).push(a.dialogueId);
      });
    }
    const checkPlay = (id,actions)=>{for(const a of Array.isArray(actions)?actions:[]) if(a?.type==='play_dialogue'&&!byId.has(a.dialogueId)) err(id,'对白不存在 '+a.dialogueId)};
    for (const node of data.storyNodes||[]) {
      for(const o of flowArray(node.objectives)) if(o?.type==='complete_dialogue'&&!byId.has(o.dialogueId)) err(node.id,'目标对白不存在');
      for (const k of ['onEnterActions','onCompleteActions','onFailActions']) checkPlay(node.id,node[k]);
      for (const str of [node.guideText,node.retryText,...flowArray(node.objectives).map(o=>o?.guideText)]) if(str!==undefined && !hasText(str)) err(node.id,'任务指引须为非空文本','guide-text-invalid');
      for (const key of ['guideTargetId','retryTargetId']) if(node[key]!==undefined && ![...(data.enemies||[]),...(data.objects||[]),...(data.doors||[])].some(x=>x.id===node[key])) err(node.id,key+' 不存在','guide-target-invalid');
    }
    for(const cs of data.cutscenes||[]) for(const t of flowArray(cs.tracks)) checkPlay(cs.id,t.actions);
    for(const npc of data.enemies||[]) for(const p of flowArray(npc.behavior?.routePoints)) checkPlay(npc.id,p?.stay?.onArriveActions);
    for (const ev of [...flowArray(data.events),...flowArray(data.links)]) if(ev?.triggerType==='dialogue_complete') for(const id of flowArray(ev.from))
      for(const a of flowArray(ev.actions)) if(a?.type==='play_dialogue') edges.get(id)?.push(a.dialogueId);
    const active=new Set(), done=new Set();
    function visit(id) {
      if (done.has(id)) return;
      if (active.has(id)) return err(id,'对白接续出现循环','dialogue-cycle');
      active.add(id);
      for(const next of edges.get(id)) if(!byId.has(next)) err(id,'后续对白不存在 '+next); else visit(next);
      active.delete(id); done.add(id);
    }
    for (const id of byId.keys()) visit(id);
    return errors;
  }
