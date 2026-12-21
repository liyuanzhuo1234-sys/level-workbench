/* Local edits are staged here, never written by a co-design task. */
(() => {
  'use strict';
  const wb=window.__workbench, host=window.__workbenchHost, pipeline=window.LevelPipeline;
  if (!wb || !host || !pipeline) return;
  const $=id=>document.getElementById(id);
  const svg=$('map'), panel=$('regionPanel'), floor=$('regionFloor'), mode=$('regionMode');
  const brief=$('regionBrief'), ask=$('regionAsk'), apply=$('regionApply'), result=$('regionResult');
  let active=false, selection=null, start=null, preview=null, ticket=null, previousFloors=null;
  const t=(cn,en)=>document.documentElement.lang.startsWith('zh')?cn:en;
  function labels(){
    $('regionBtn').textContent=t('▣ 局部修改','▣ Local edit');
    $('regionPreview').textContent=t('预览','Preview');
    $('regionCancel').textContent=t('取消','Cancel');
    ask.textContent=t('AI 局部提案','Ask AI');
    ask.title=t('在 Cindy 新建任务，发送框选内容和邻近几何。通过校验后才能应用。','Create a Cindy task with selected items and nearby geometry.');
    brief.placeholder=t('例如：靠北墙布置矮掩体，保留中间通道','e.g. Add low cover along the north wall, keeping the aisle clear');
    brief.setAttribute('aria-label',t('局部修改要求','Local edit instructions'));
    const names=t(['沿外墙开窗','外挑阳台与门','增设掩体','掩体降至 0.8 m','掩体升至 1.6 m','移除掩体'],['Exterior window','Balcony + door','Add cover','Cover · 0.8 m','Cover · 1.6 m','Remove cover']);
    [...mode.options].forEach((o,i)=>o.textContent=names[i]);
    apply.textContent=host.isBuiltIn(wb.state.key)?t('应用到副本','Apply to copy'):t('应用','Apply');
  }
  labels();
  new MutationObserver(labels).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  function say(s,error=false){result.textContent=s;result.dataset.error=String(error);}
  function reset(){
    preview=null;ticket=null;apply.disabled=true;ask.disabled=false;
  }
  function clean(){
    reset();start=null;selection=null;svg.querySelector('#regionLayer')?.remove();
    say(t('拖框选择范围，再选操作或输入要求。','Drag to select, then choose an action or enter instructions.'));
  }
  function close(){
    if(!active)return;
    active=false;panel.hidden=true;clean();
    $('regionBtn').classList.remove('active');
    $('regionBtn').setAttribute('aria-pressed','false');
    svg.classList.remove('regionDrawing');
    if(wb.state.tool==='region')wb.setTool(null,{silent:true});
    if(previousFloors && wb.selectedFloorIds().join()===floor.value) wb.setFloorSelection(previousFloors);
    previousFloors=null;
  }
  $('regionCancel').onclick=close;
  $('regionBtn').onclick=async()=>{
    if(active)return close();
    if(!wb.state.data?.floors?.length)return wb.toast(t('请先载入地图','Load a map first'));
    if(wb.state.mode==='3d')await wb.setMode('2d');
    wb.select(null);
    const floors=wb.selectedFloorIds();
    previousFloors=wb.state.floors ? floors.join(',') : 'all';
    floor.replaceChildren(...wb.state.data.floors.map(f=>new Option(f.name||f.id,f.id)));
    floor.value=floors[0]||floor.options[0].value;
    wb.setFloorSelection(floor.value);
    wb.setTool('region',{silent:true});
    active=true;panel.hidden=false;labels();clean();
    $('regionBtn').classList.add('active');
    $('regionBtn').setAttribute('aria-pressed','true');
    svg.classList.add('regionDrawing');
  };
  floor.onchange=()=>{clean();wb.setFloorSelection(floor.value);};
  window.addEventListener('workbench:tool-changed',()=>{if(wb.state.tool!=='region')close();});
  window.addEventListener('workbench:map-mutated',close);
  window.addEventListener('workbench:mode-changed',()=>{if(wb.state.mode==='3d')close();});
  window.addEventListener('keydown',e=>{if(active && e.key==='Escape')close();},true);
  function draw(){
    if(!active)return;
    svg.querySelector('#regionLayer')?.remove();
    if(wb.selectedFloorIds().join()!==floor.value){previousFloors=null;close();return;}
    if(!selection)return;
    const g=document.createElementNS(svg.namespaceURI,'g');
    g.id='regionLayer';g.setAttribute('pointer-events','none');
    svg.append(g);
    function shape(kind,attrs,color,dashed){
      const el=document.createElementNS(svg.namespaceURI,kind);
      const at={stroke:color,fill:color,'fill-opacity':dashed ? .06 : .28,'stroke-width':2,
        'vector-effect':'non-scaling-stroke','stroke-dasharray':dashed?'5 4':'none',...attrs};
      for(const [key,value] of Object.entries(at))el.setAttribute(key,value);
      g.append(el);
    }
    const {minX,maxX,minZ,maxZ}=selection.box;
    shape('rect',{x:minX,y:-maxZ,width:maxX-minX,height:maxZ-minZ},'#288dd1',true);
    for(const item of preview?.changed||[])for(const [e,old] of [[item.before,true],[item.after,false]]){
      if(!e)continue;
      const color=old?'#ec7745':'#13ab84';
      if(e.center)shape('circle',{cx:e.center[0],cy:-e.center[1],r:.48},color,old);
      else shape(e.points.length===2?'polyline':'polygon',{points:e.points.map(([x,z])=>x+','+(-z)).join(' ')},color,old);
    }
  }
  window.addEventListener('workbench:plan-painted',draw);
  function setBox([x,z]){
    const [a,b]=start.point;
    selection={box:{minX:Math.min(x,a),maxX:Math.max(x,a),minZ:Math.min(z,b),maxZ:Math.max(z,b),floorId:floor.value},
      key:wb.state.key,snapshot:start.snapshot};
    draw();
  }
  for(const type of ['pointerdown','pointermove','pointerup','pointercancel','click','dblclick']){
    svg.addEventListener(type,e=>{
      if(!active)return;
      e.stopImmediatePropagation();
      if(type==='pointerdown' && e.button===0 && e.isPrimary){
        e.preventDefault();clean();svg.setPointerCapture(e.pointerId);
        start={point:wb.planPoint(e),pointer:e.pointerId,snapshot:JSON.stringify(wb.state.data)};
      }else if(start && e.pointerId===start.pointer){
        if(type==='pointercancel')return clean();
        setBox(wb.planPoint(e));
        if(type==='pointerup'){
          start=null;
          const b=selection.box;
          if(b.maxX-b.minX<.15 || b.maxZ-b.minZ<.15)return clean();
          describe();
        }
      }
    },true);
  }
  function current(){
    if(!selection || start)throw Error(t('请先在图上拖框','Drag a selection first'));
    if(wb.state.key!==selection.key || selection.snapshot!==JSON.stringify(wb.state.data) ||
       wb.selectedFloorIds().join()!==selection.box.floorId)throw Error(t('地图已变化，请重新框选','Map changed. Select again.'));
    return selection.box;
  }
  function describe(){
    const b=current(),n=pipeline.regionContext(wb.state.data,b).editable.length;
    say(b.floorId+' · '+(b.maxX-b.minX).toFixed(1)+' × '+(b.maxZ-b.minZ).toFixed(1)+' m · '+n+t(' 个完整元素，可在框内新增',' enclosed items. Additions allowed.'));
  }
  function show(ops){
    reset();
    const candidate=pipeline.proposeRegion(wb.state.data,current(),ops);
    preview=candidate;apply.disabled=false;draw();
    const rows=candidate.changed.map(({id,before:a,after:b})=>{
      const fields=a&&b?Object.keys(b).filter(k=>JSON.stringify(a[k])!==JSON.stringify(b[k])):[];
      const diff=fields.map(k=>k==='points'?t('轮廓','outline'):(k==='height'?t('高度','height'):k)+' '+JSON.stringify(a[k]??'–')+' → '+JSON.stringify(b[k])).join(', ');
      return (!b?'− ':!a?'+ ':'↔ ')+(b?.name||a?.name||id)+(diff?' · '+diff:'');
    });
    const cautions=candidate.warnings.map(w=>w.msg||w.message||w.code);
    if(candidate.uncertain)cautions.unshift(t('部分可达性待实测','Some paths need playtesting'));
    say([t('待应用 ','Preview · ')+rows.length+t(' 项',' edits'),...rows,...cautions.map(s=>'⚠ '+s)].join('\n'));
    result.scrollTop=0;
  }
  const fail=e=>{reset();draw();say(e.message||String(e),true);};
  $('regionPreview').onclick=()=>{
    try{show(pipeline.regionPreset(wb.state.data,current(),mode.value));}catch(e){fail(e);}
  };
  mode.onchange=brief.oninput=()=>{reset();draw();try{if(selection)describe();}catch(e){fail(e);}};
  ask.onclick=async()=>{
    let mine;
    try{
      const box=current(),text=brief.value.trim();
      if(!text)throw Error(t('请先输入局部要求','Enter local instructions'));
      reset();draw();
      const context=pipeline.regionContext(wb.state.data,box);
      mine=ticket=crypto.randomUUID();
      ask.disabled=true;say(t('正在创建局部提案任务…','Creating proposal task…'));
      const resp=await host.requestRegion({ticket,brief:text,box,context});
      if(ticket!==mine)return;
      if(!resp.ok)throw Error(resp.message||'Cindy task failed');
      say(t('等待 AI 回传，保持选区不变。可在 Cindy 任务列表查看进度。','Awaiting proposal. Keep this selection. See Cindy tasks for progress.'));
      setTimeout(()=>{if(ticket===mine)fail(Error(t('提案超时，请重试','Proposal expired. Retry.')));},20*60*1000);
    }catch(e){if(ticket===mine || !mine)fail(e);}
  };
  window.addEventListener('workbench:proposal',({detail})=>{
    if(!active || !ticket || detail.ticket!==ticket)return;
    try{show(detail.ops);}catch(e){fail(e);}
  });
  apply.onclick=()=>{
    try{
      if(!preview)return;
      current();
      const {snapshot,key}=selection, next=preview.data;
      close();
      if(host.isBuiltIn(key)){
        const id='local-'+Date.now().toString(36);
        const base=JSON.parse(snapshot);
        wb.maps[id]=base;
        wb.loadMap(id,base);
        wb.renderMapList();
      }
      wb.applyRegion(snapshot,next);
      wb.toast(t('已应用到画布 · Ctrl+Z 撤销','Applied · Ctrl+Z to undo'));
    }catch(e){fail(e);wb.toast(e.message);}
  };
})();
