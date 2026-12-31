// Usage: node tests/nav-transition-comparison.cjs [previous-plugin-folder]
const { launchChrome } = require('./cdp-client.cjs');
const { buildLevelB } = require('./lib/acceptance-fixtures.cjs');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

function compare(data) {
  const spatial = window.WorkbenchSpatial;
  const overrides = {d_west_outdoor:'closed'};
  const opts = {overrides};
  const query = () => spatial.findUnifiedMultiLayerNavPath(data, {x:-4,z:0}, {x:4,z:0}, opts);
  const g = spatial.buildSpatialNavGraph(data,opts);
  if (query()) throw Error('Door must block');
  function measure() {
    const start=performance.now();
    if (!query()) throw Error('Door must allow crossing');
    return +(performance.now()-start).toFixed(2);
  }
  overrides.d_west_outdoor='open';
  const door=measure();
  const sameDoor=g===spatial.buildSpatialNavGraph(data,opts);
  const hit=Array.from({length:7},measure).sort((a,b)=>a-b)[3];
  overrides.lamp='on';
  const lamp=measure();
  return {hit,door,lamp,sameDoor,sameLamp:g===spatial.buildSpatialNavGraph(data,opts)};
}

(async()=>{
  const chrome=await launchChrome();
  try {
    const current=path.join(__dirname,'../plugin');
    for (const dir of [process.argv[2],current].filter(Boolean)) {
      const ws=await chrome.newPage();
      const src=fs.readFileSync(path.join(dir,'lib/core.js'),'utf8');
      await ws.eval(src+'\n;true');
      const map=buildLevelB();
      map.objects.push({...map.objects.find(o=>o.id==='o_yard_switch'),id:'lamp',walkable:false,
        states:[{id:'off',solid:false},{id:'on',solid:false}],initialState:'off'});
      const samples=[];
      for (let i=0;i<4;i++) samples.push(await ws.eval('('+compare+')('+JSON.stringify(map)+')'));
      console.log(dir,samples);
      if (dir===current) assert(samples.every(s=>s.sameDoor && s.sameLamp));
      ws.close();
    }
  } finally {await chrome.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
