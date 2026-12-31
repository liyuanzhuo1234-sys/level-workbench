  function auditFlowManifest(data, opts={}) {
    const manifest = data.meta?.flowManifest;
    const items = Array.isArray(manifest?.items) ? manifest.items : [];
    const issues = [], missingRequired = [], seen = new Set();
    let implementedCount = 0;
    const source = opts.source || data.meta?.flowSource;
    const requirements = flowArray(source?.items);
    const playback = opts.playback;
    const rules = collectTriggerRules(data);
    const interactions = auditInteractionTargets(data,rules);
    // A fired rule or the right subtitle cannot identify the entity selected by F.
    const hits = flowArray(playback?.interactionHistory);
    const actorIds = new Set(flowArray(data.enemies).map(x=>x?.id));
    const objectIds = new Set(flowArray(data.objects).map(x=>x?.id));
    const actual = new Map();
    for (const hit of hits) {
      if (!hit?.ruleId || !hit.sourceId) continue;
      if (hit.kind==='interact_npc' ? !actorIds.has(hit.sourceId) : hit.kind!=='interact' || !objectIds.has(hit.sourceId)) continue;
      if (!actual.has(hit.ruleId)) actual.set(hit.ruleId,new Set());
      actual.get(hit.ruleId).add(hit.sourceId);
    }
    const selected = (ruleId,from,expected) => from.some(id=>(!expected || expected===id) && actual.get(ruleId)?.has(id));
    interactions.recorded = hits.length;
    interactions.missingHits = [];
    const evidence = [], pending = [];
    const sourceProvided = requirements.length>0;
    const error = (itemId,code,msg)=>issues.push({itemId,code,msg});
    // Cover the original, once, in document order. Searching separately from zero
    // for every item lets duplicates and omitted lines pass a playback audit.
    const text=typeof source?.text==='string'?source.text:'';
    const uncovered=[];
    let cursor=0,matchedLines=0;
    function inspectGap(end,speaker) {
      const fragment=text.slice(cursor,end);
      let gap=fragment.replace(/^[\s”」』"’'»]+/u,'').replace(/[\s“「『"‘'«]+$/u,'');
      if(speaker){
        for(const label of [speaker,'【'+speaker+'】','['+speaker+']']){
          if(gap===label+'：'||gap===label+':'||gap===label+' ：'||gap===label+' :'||
            (label!==speaker && gap===label)){gap='';break;}
        }
      }
      if(!gap.trim())return;
      const offset=cursor+fragment.indexOf(gap);
      const span={start:offset,end:offset+gap.length,line:text.slice(0,offset).split('\n').length};
      uncovered.push(span);
      const id='source@'+offset;
      const msg='原文第 '+span.line+' 行有未登记内容，位置 '+offset+'–'+span.end+'。请对照原件补录，不能仅核对已登记台词。';
      missingRequired.push({id,missingReason:msg,...span});
      error(id,'flow-source-uncovered',msg);
    }
    if(text){
      for(const req of requirements){
        for(const l of flowArray(req?.verbatimLines)){
          const line=typeof l==='string'?l:l?.text;
          if(!hasText(line)){error(req?.id,'flow-source-line-empty','原文登记包含空句');continue;}
          const at=text.indexOf(line,cursor);
          if(at<0){
            error(req.id,'flow-source-text-mismatch','未在原文当前位置之后找到独立的对应台词');
            continue;
          }
          inspectGap(at,l?.speaker);
          cursor=at+line.length;
          matchedLines++;
        }
      }
      inspectGap(text.length,null);
    }
    const sourceCoverage={matchedLines,uncovered};
    if (source && !sourceProvided) error('flowSource','flow-source-empty','原始需求清单为空');
    for(const req of requirements) {
      if (!req?.id || requirements.filter(x=>x?.id===req.id).length!==1) {
        error('flowSource','flow-source-invalid','原始需求必须有唯一 ID');continue;
      }
      const mapped=items.find(it=>it?.id===req.id);
      if (!mapped && req.required!==false) {
        missingRequired.push({id:req.id,summary:req.summary,missingReason:'原始需求没有对应流程项'});
        error(req.id,'flow-source-unmapped','未在流程清单中找到原始需求 '+req.id);
      } else if(mapped && (mapped.kind!==req.kind || (req.required!==false && mapped.required===false))) {
        error(req.id,'flow-source-changed','不允许修改原始类别或降级为可选');
      }
    }
    if(manifest===undefined) return {ok:false,structurallyValid:!issues.length,complete:false,status:'no_manifest',interactions,
      sourceProvided,sourceCoverage,total:0,implementedCount,missingRequired,issues,evidence,pending:['缺少流程清单，未验证']};
    const events = [...flowArray(data.events),...flowArray(data.links)].filter(Boolean);
    const dialogues = dialogueList(data);
    // Derive live entry points from exactly the rules the player can fire. A completion
    // callback alone cannot root a dialogue chain. Keep the parent for runtime replay.
    const incoming=new Map(), roots=new Set(), chains=[];
    const edge=(id,origin,parent=null,triggerType='',from=[])=>{
      if(!id)return;
      const path={origin,parent,triggerType,from};
      if(!incoming.has(id))incoming.set(id,[]);
      incoming.get(id).push(path);
      if(parent)chains.push([parent,id]);else roots.add(id);
    };
    const fromActions=(acts,...context)=>{
      for(const a of flowArray(acts)) if(a?.type==='play_dialogue')edge(a.dialogueId,...context);
    };
    const srcIds=new Set(['objects','rooms','enemies','storyNodes','doors','cutscenes','dialogues','vfx','art'].flatMap(k=>flowArray(data[k]).map(x=>x?.id)).concat(flowArray(data.terrain?.surfaces).map(x=>x?.id)));
    for(const r of rules){
      if(!TRIGGER_TYPE_MAP.has(r.triggerType)||!r.from.every(id=>srcIds.has(id)))continue;
      if(r.triggerType==='dialogue_complete') {
        for(const id of r.from)fromActions(r.actions,r.id,id,r.triggerType,r.from);
      } else fromActions(r.actions,r.id,null,r.triggerType,r.from);
    }
    for(const d of dialogues){
      edge(d.nextDialogueId,'@after/'+d.id,d.id);
      fromActions(d.onCompleteActions,'@after/'+d.id,d.id);
    }
    for(const n of flowArray(data.storyNodes))for(const k of ['onEnterActions','onCompleteActions','onFailActions'])
      fromActions(n?.[k],'@story/'+n?.id+'/'+k,null,k,[n?.id]);
    for(const n of flowArray(data.enemies))for(const p of flowArray(n?.behavior?.routePoints))
      fromActions(p?.stay?.onArriveActions,'@stay/'+n.id,null,'npc_stay',[n.id]);
    for(const c of flowArray(data.cutscenes))for(const t of flowArray(c?.tracks))
      if(t?.type==='signal')fromActions(t.actions,'cs_sig_'+c.id,null,'cutscene',[c.id]);
    for(let i=0;i<dialogues.length;i++)for(const [parent,id] of chains)if(roots.has(parent))roots.add(id);
    const history=flowArray(playback?.dialogueHistory);
    const fired=new Set(flowArray(playback?.firedRules));
    const claimed=new Set();
    function played(id,before,via,seen=new Set()){
      if(seen.has(id))return false;
      const d=dialogues.find(x=>x.id===id), lines=flowArray(d?.lines);
      if(!lines.length)return false;
      for(let i=0;i+lines.length<=before;i++){
        if(!seen.size && claimed.has(i))continue;
        const h=history[i], path=via.find(p=>p.origin===h?.origin);
        if(!path || !h || h.origin==='@preview' || (!path.origin.startsWith('@after/') && !fired.has(path.origin) && !flowArray(playback?.actionOrigins).includes(path.origin)))continue;
        if(path.triggerType==='interact' && !selected(path.origin,path.from,path.expected))continue;
        if(!lines.every((l,j)=>{
          const r=history[i+j];
          return r && r.origin===h.origin && r.dialogueId===id && r.index===j && r.speaker===l.speaker && r.text===l.text &&
            (!l.style || (r.style===l.style && r.advanceMode===(l.style==='floating'?'duration':'interact'))) &&
            Number.isFinite(r.startT) && Number.isFinite(r.endT) && r.endT>=r.startT && (!j || r.startT>=history[i+j-1].endT);
        }))continue;
        if(!path.parent || played(path.parent,i,incoming.get(path.parent)||[],new Set([...seen,id]))){
          if(!seen.size)claimed.add(i);
          return i+lines.length;
        }
      }
      return false;
    }
    const entities = { eventIds: events, dialogueIds: dialogues, cutsceneIds: data.cutscenes,
      storyNodeIds: data.storyNodes, objectIds: data.objects, npcIds: data.enemies, doorIds: data.doors,
      actionIds: [...events.flatMap(e=>flowArray(e.actions)), ...dialogues.flatMap(d=>flowArray(d.onCompleteActions)),
        ...flowArray(data.cutscenes).flatMap(c=>flowArray(c.tracks).flatMap(t=>flowArray(t.actions))),
        ...flowArray(data.enemies).flatMap(n=>flowArray(n.behavior?.routePoints).flatMap(p=>flowArray(p.stay?.onArriveActions))),
        ...(data.storyNodes||[]).flatMap(n=>[...(n.onEnterActions||[]),...(n.onCompleteActions||[]),...(n.onFailActions||[])])] };
    const maps = new Map(Object.entries(entities).map(([k,list])=>[k,new Map((list||[]).filter(x=>hasText(x?.id)).map(x=>[x.id,x]))]));
    if (manifest !== undefined && !items.length) issues.push({itemId:'flowManifest',code:'flow-items-empty',msg:'flowManifest.items 必须是非空数组'});
    for (const item of items) {
      const id = item?.id, start = issues.length;
      const issue = (code,msg)=>issues.push({itemId:id,code,msg:String(id)+' '+msg});
      if (!hasText(id) || seen.has(id) || !['interaction','dialogue','cutscene','state_change','beat'].includes(item?.kind)) issue('flow-item-invalid','流程项 ID 重复、为空或类别无效');
      seen.add(id);
      if (item?.status === 'missing') {
        if (!hasText(item.missingReason)) issue('flow-reason-required','请填写 missingReason');
        if (item.required !== false) missingRequired.push({id,summary:item.summary,missingReason:item.missingReason});
        issue('flow-missing',item.missingReason);
        continue;
      }
      if (item?.status !== 'implemented' || !Object.keys(item.bindings||{}).length) {
        issue('flow-binding-required','请绑定真实运行时 ID 或标记 missing'); continue;
      }
      const lines = [], bound = {};
      for (const [key,refs] of Object.entries(item.bindings)) {
        if (!maps.has(key) || !Array.isArray(refs) || !refs.length) { issue('flow-binding-invalid',key+' 无效或为空'); continue; }
        const targets = bound[key] = [];
        for (const ref of refs) {
          const entity = maps.get(key).get(ref);
          if (!entity) { issue('flow-binding-invalid',key+' 找不到 '+ref); continue; }
          targets.push(entity);
          if (key === 'dialogueIds' && Array.isArray(entity.lines)) lines.push(...entity.lines);
          if (key === 'cutsceneIds') lines.push(...(entity.tracks||[]).filter(t=>t.type==='subtitle'));
          if (key === 'eventIds' || key === 'actionIds') lines.push(...(key==='actionIds'?[entity]:entity.actions||[]).filter(a=>a?.type==='show_message'));
        }
      }
      if (item.kind==='cutscene' && !bound.cutsceneIds?.length) issue('flow-binding-invalid','演出须绑定 cutsceneIds');
      if (item.kind==='interaction' && !bound.eventIds?.some(e=>inferTriggerType(e,data)==='interact') && !bound.dialogueIds?.some(d=>d.trigger?.type==='interact')) issue('flow-binding-invalid','交互须绑定交互事件或交互对白');
      if (item.kind==='state_change' && !(bound.eventIds?.length || bound.actionIds?.length || bound.storyNodeIds?.length)) issue('flow-binding-invalid','状态变化须绑定事件、动作或任务节点');
      if (item.kind==='dialogue' || item.verbatimLines !== undefined) {
        const expected = Array.isArray(item.verbatimLines) ? item.verbatimLines : [];
        if (!expected.length) issue('flow-verbatim-required','须提供原文 verbatimLines');
        for (let i=0;i<Math.max(expected.length,lines.length);i++) {
          const raw=expected[i], line=lines[i], text=typeof raw==='string'?raw:raw?.text;
          if(raw?.style!==undefined && raw.style!==line?.style)issue('flow-style-mismatch','第 '+(i+1)+' 句对白样式不一致');
          if (!hasText(text) || line?.text!==text || (raw?.speaker!==undefined && raw.speaker!==line?.speaker))
            issue('flow-verbatim-mismatch','第 '+(i+1)+' 句不一致，原文 '+JSON.stringify(raw)+'，运行时 '+JSON.stringify(line));
        }
      }
      const req=requirements.find(r=>r?.id===id);
      for(const key of ['guideText','retryText']){
        if(req?.[key]!==undefined && !bound.storyNodeIds?.some(n=>n[key]===req[key]))
          issue('flow-guidance-mismatch',key+' 与文档指定任务文字不符或未绑定剧情节点');
      }
      if(item.kind==='dialogue'){
        const expected=flowArray(req?.verbatimLines);
        const str=l=>typeof l==='string'?l:l?.text;
        if(req && (!expected.length || expected.length!==lines.length || expected.some((l,j)=>str(l)!==lines[j]?.text ||
          (l?.style!==undefined && l.style!==lines[j]?.style) || (l?.speaker!==undefined && l.speaker!==lines[j]?.speaker))))
          issue('flow-source-mismatch','运行时台词与原始文档清单不符');

        if(!bound.dialogueIds?.length)issue('flow-dialogue-required','对白必须绑定实际播放序列 dialogueIds');
        let end=0;
        for(const d of bound.dialogueIds||[]){
          const paths=(incoming.get(d.id)||[]).filter(p=>(!p.parent||roots.has(p.parent)) &&
            (!bound.eventIds?.length || bound.eventIds.some(e=>e.id===p.origin)) &&
            (!req?.triggerType || req.triggerType===p.triggerType) &&
            (!req?.sourceId || p.from.includes(req.sourceId))).map(p=>({...p,expected:req?.sourceId}));
          if(!paths.length)issue('flow-dialogue-unreachable',d.id+' 没有连接到指定触发入口，手动预览不算实际触发');
          const result=played(d.id,history.length,paths);
          const verified=!!result && result>end;
          if (playback && !verified && paths.length && paths.every(p=>p.triggerType==='interact' && !selected(p.origin,p.from,p.expected))) {
            interactions.missingHits.push({itemId:id,dialogueId:d.id,expected:paths.map(p=>({ruleId:p.origin,sourceIds:p.expected?[p.expected]:p.from}))});
          }
          if(!verified && item.required!==false)pending.push(id+'/'+d.id);
          if(result)end=result;
          evidence.push({itemId:id,dialogueId:d.id,origins:paths.map(p=>p.origin),played:verified});
        }
      }else if(item.required!==false){
        const ids=(bound.eventIds||[]).map(e=>e.id);
        const checks=[
          ...ids.map(x=>{
            const r=rules.find(r=>r.id===x);
            if (r?.triggerType==='interact' && !selected(x,r.from,req?.sourceId)) {
              if (playback) interactions.missingHits.push({itemId:id,expected:[{ruleId:x,sourceIds:req?.sourceId?[req.sourceId]:r.from}]});
              return false;
            }
            return fired.has(x);
          }),
          ...(bound.storyNodeIds||[]).map(n=>flowArray(playback?.completed).includes(n.id)),
          ...(bound.cutsceneIds||[]).map(c=>flowArray(playback?.completedCutscenes).includes(c.id)),
          ...(bound.actionIds||[]).map(a=>flowArray(playback?.actionIds).includes(a.id))
        ];
        if(!checks.length || !checks.every(Boolean))pending.push(id);
      }
      if (issues.length===start) implementedCount++;
    }
    const structurallyValid = issues.every(i=>i.code==='flow-missing');
    const staticOk = structurallyValid && interactions.ok && !missingRequired.length;
    if (interactions.missingHits.length) interactions.ok=false;
    const sourceVerified=sourceProvided && staticOk && requirements.some(r=>r?.required!==false) && (!requirements.some(r=>r?.kind==='dialogue') || hasText(source?.text)) && items.every(i=>i?.required===false || requirements.some(r=>r?.id===i?.id));
    const complete=sourceVerified && !!playback && !pending.length;
    const status=!staticOk?'invalid_or_missing':!sourceVerified?'source_unverified':!playback?'playback_required':pending.length?'playback_incomplete':'verified';
    return {ok:complete, interactions, structurallyValid, staticOk, complete, sourceProvided,sourceVerified,sourceCoverage,status,total:items.length, implementedCount, missingRequired, issues,evidence,pending};
  }
