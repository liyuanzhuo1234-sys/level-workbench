  function interactionStandard() {
    return {
      rule: '先列出每步玩家看见的实体、F 目标、任务指引和完成条件。当面交谈直接绑定 enemies[] 的 NPC，本体机关绑定有模型的 objects。标记和 art 只提示。speakerId 只标说话人。远程传讯或读信按实际媒介处理。',
      example: {
        npc: { id:'guide', name:'向导', faction:'friendly', center:[3,0] },
        dialogue: { id:'intro', trigger:{type:'interact',sourceId:'guide'}, lines:[{speaker:'向导',speakerId:'guide',text:'跟我来。'}] },
        storyNodeFields: { guideTargetId:'guide', objectives:[{type:'complete_dialogue',dialogueId:'intro'}] }
      },
      alternative: '也可只用 events[].triggerType=interact、from=[NPC ID] 和 play_dialogue。两种入口选一种，复用角色分阶段测试。',
      verify: '隐藏标记，从来路走到本体按 F，核对提示、真实命中与后续目标。用 getFlowPlayback() 的完整记录运行 validate_and_analyze，检查 flowAudit.interactions。'
    };
  }

  // Use the same resolved rules as F, including links and inline dialogue triggers.
  // The speaker is evidence of intent, never by itself proof of an interaction target.
  function auditInteractionTargets(data, rules = collectTriggerRules(data)) {
    const index = list => new Map(flowArray(list).filter(x=>x?.id).map(x=>[x.id,x]));
    const actors = index(data.enemies), objects = index(data.objects), dialogues = index(data.dialogues);
    const byTarget = new Map(), byDialogue = new Map(), sources = new Map();
    const add = (map,id,value) => {
      if (!id) return;
      if (!map.has(id)) map.set(id,new Set());
      map.get(id).add(value);
    };
    const targets = n => flowArray(n.objectives).filter(o=>['interact','activate_trigger'].includes(o?.type))
      .flatMap(o=>[o.targetId,...flowArray(o.targetIds)]).filter(Boolean);
    for (const n of flowArray(data.storyNodes).filter(Boolean)) {
      for (const id of [n.guideTargetId,...targets(n)]) add(byTarget,id,n);
      for (const o of flowArray(n.objectives)) if (o?.type==='complete_dialogue') add(byDialogue,o.dialogueId,n);
    }
    const interactive = rules.filter(r=>r.triggerType==='interact');
    const starts = new Map();
    const actions = r => r.actions.filter(a=>a.type==='play_dialogue').map(a=>a.dialogueId);
    // A disabled all-of condition can enable a later conversation, but
    // it can never be the entity selected by the interaction key.
    const inputIds = r => r.from.filter(id => {
      const obj=objects.get(id);
      return !(obj && r.require==='all' && r.from.some(x=>actors.has(x)) &&
        Array.isArray(obj.states) && obj.states.length && obj.states.every(st=>st?.interactable===false));
    });
    for (const r of interactive) for (const d of actions(r)) for (const id of inputIds(r)) add(sources,d,id);

    const errors=[], warnings=[], npcSources=new Set(), objectSources=new Set(), seen=new Set();
    const report = (list,code,id,r,n,d,msg,candidates=[]) => {
      const key=JSON.stringify([code,id,r?.id,n?.id,d]);
      if (seen.has(key)) return;
      seen.add(key);
      const prop=objects.get(id);
      const center=prop?.points?.length && Array.isArray(prop.points) && prop.points.every(Array.isArray) ? polyCenter(prop.points) : null;
      const actorPositions=candidates.flatMap(npcId=>{
        const actor=actors.get(npcId);
        if (!actor?.center || !center || (actor.floorId && prop.floorId && actor.floorId!==prop.floorId)) return [];
        const distance=Math.hypot(actor.center[0]-center[0],actor.center[1]-center[1]);
        return Number.isFinite(distance) ? [{npcId,initialDistanceM:Math.round(10*distance)/10}] : [];
      }).sort((a,b)=>a.initialDistanceM-b.initialDistanceM);
      list.push({code,id,ruleId:r?.id,nodeId:n?.id,dialogueId:d,candidates,actorPositions,
        msg:[[n?.id,r?.id,d].filter(Boolean).join(' / '),msg].filter(Boolean).join(' · ')});
    };
    const conversation = /交谈|谈谈|对话|询问|追问|谈话|商议|告别|听取.*(?:证言|汇报)|搭话|问候|talk (?:to|with)|speak (?:to|with)|ask\b|converse|dialogue/i;
    const remote = /传讯|通讯|传声|远程|回声|录音|幻听|留声|对讲|投影|阅读|读信|radio|intercom|recording|hologram/i;
    const medium = /书信|祭坛|神龛|石碑|星盘|水晶|信件|终端|雕像|雕塑|雕刻|terminal|altar|shrine|letter|statue|crystal/i;
    for (const r of interactive) for (const id of inputIds(r)) {
      const prop=objects.get(id);
      if (actors.has(id)) npcSources.add(id);
      else if (prop) objectSources.add(id);
      else continue;
      const ds=actions(r);
      if (actors.has(id) && ds.length && (r.from.length===1 || r.require==='any')) add(starts,id,r.id);
      for (const d of ds.length ? ds : [null]) {
        const nodes=byDialogue.get(d) || byTarget.get(id) || new Set();
        const lines=flowArray(dialogues.get(d)?.lines).filter(Boolean);
        for (const n of nodes.size ? nodes : [null]) {
          const guide=n?.guideTargetId;
          const label=[prop?.name,r.name,n?.guideText,...flowArray(n?.objectives).map(o=>o?.guideText)].filter(Boolean).join(' ');
          const talk=conversation.test(label);
          const mediated=remote.test(label) || medium.test(prop?.name || '');
          const direct=byDialogue.get(d)?.has(n) && sources.get(d)?.size===1;
          if (direct && !mediated && (talk || n.kind==='dialogue')) {
            const required=targets(n);
            const mismatch=guide && guide!==id ? guide : (required.length===1 && required[0]!==id ? required[0] : null);
            if (mismatch && (actors.has(id) || actors.has(mismatch))) {
              const oneStep=flowArray(n.objectives).filter(o=>o?.type==='complete_dialogue').length===1 &&
                required.length<=1 && flowArray(n.objectives).length<=2;
              report(oneStep && talk ? errors : warnings,'interaction-guide-mismatch',id,r,n,d,
                '指引或交互目标 '+mismatch+' 与实际 F 目标 '+id+' 不一致。核对接话人、guideTargetId 和交互来源。',[id]);
            }
          }
          if (!prop || mediated) continue;
          const parts=flowArray(prop.visual?.components);
          const namedMarker=/标记|尖标|交互点|对话点|占位|触发点|marker|placeholder|proxy|talk[_ -]?point|interaction[_ -]?point/i.test([id,prop.kind,prop.name].join(' '));
          const coneCount=parts.filter(p=>p?.shape==='cone').length;
          const pin=parts.length<=5 && coneCount>0 &&
            parts.every(p=>['cone','torus','cylinder','sphere'].includes(p?.shape));
          const npcIds=new Set(lines.map(l=>l.speakerId).filter(x=>actors.has(x)));
          const names=new Set(lines.map(l=>l.speaker).filter(Boolean));
          if (!npcIds.size) {
            for (const a of actors.values()) if (a.name && (names.has(a.name) || label.includes(a.name))) npcIds.add(a.id);
          }
          const candidates=[...npcIds];
          const person=talk || (n?.kind==='dialogue' && candidates.length) ||
            lines.some(l=>l.speakerId && actors.has(l.speakerId)) ||
            [...names].some(name=>prop.name?.includes?.(name) && !/^(我|玩家|旁白|player|narrator)$/i.test(name));
          const bareTalkPoint=!parts.length && talk && candidates.length && prop.kind==='interaction';
          const proxy=namedMarker || (pin && (talk || n?.kind==='dialogue' || coneCount===2)) || bareTalkPoint;
          if (person && proxy) {
            report(errors,'interaction-npc-proxy',id,r,n,d,
              '当面交谈命中了标记「'+(prop.name||id)+'」('+id+')。'+
              (candidates.length ? '核对接话人 '+candidates.join('、')+'。' : '先建立接话 NPC。')+
              '将事件 from 或对白 trigger.sourceId、指引和交互目标绑定到角色本体。标记只作提示。',candidates);
          } else if ((person && (!parts.length || talk)) || (namedMarker && n)) {
            report(warnings,'interaction-target-review',id,r,n,d,
              '请现场复核「'+(prop.name||id)+'」('+id+') 是否就是玩家要操作的实体，检查近身按 F 的结果。',candidates);
          }
        }
      }
    }
    // Name equality alone is not an identity: keep squads and variants
    // intact and only flag cases involving a named interaction or guide.
    const byName = new Map();
    const participants = new Set(npcSources);
    for (const n of flowArray(data.storyNodes)) {
      if (n?.guideTargetId) participants.add(n.guideTargetId);
      for (const o of flowArray(n?.objectives)) if (o?.npcId) participants.add(o.npcId);
    }
    for (const a of actors.values()) {
      const name = typeof a.name === 'string' ? a.name.trim() : '';
      if (name && (a.faction === 'friendly' || a.faction === 'neutral')) add(byName,name,a.id);
    }
    for (const [name,ids] of byName) {
      const group=[...ids];
      const target=group.find(id=>participants.has(id));
      if (group.length < 2 || !target) continue;
      report(warnings,'interaction-npc-identity',target,null,null,null,
        '同名角色「'+name+'」有多个编号 '+group.join('、')+'。若是同一人，请让带路、交谈和演出沿用同一编号。不同角色可保留。',group);
    }
    for (const [id,ids] of starts) if (ids.size>1) {
      report(warnings,'interaction-npc-overlap',id,null,null,null,
        '同一 NPC '+id+' 挂有多个对话入口 '+[...ids].join('、')+'。逐阶段实测，防止一次按键触发多段。',[id]);
    }
    return {ok:!errors.length, ruleCount:interactive.length, npcCount:npcSources.size,
      objectCount:objectSources.size, errors, warnings};
  }
