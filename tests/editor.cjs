const {chromium}=require('playwright');
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../plugin');
(async()=>{
  const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
  try{
    const page=await browser.newPage({viewport:{width:1536,height:960}});
    page.setDefaultTimeout(4000);
    const errors=[];
    page.on('pageerror',e=>{errors.push(e.message);console.log('page error',e.stack.slice(0,340))});
    await page.route('https://wb.test/**',route=>{
      const url=new URL(route.request().url()),file=path.join(root,url.pathname);
      if(file.startsWith(root+path.sep)&&fs.existsSync(file)&&fs.statSync(file).isFile())return route.fulfill({path:file});
      return route.fulfill({json:{context:{uiLocale:'zh-CN'},ok:true}});
    });
    await page.goto('https://wb.test/main-view.html');
    await page.evaluate(()=>{
      const m=LevelPipeline.buildOfflineDraftFromBrief('双层教堂 潜入 阳台').data;
      __workbench.loadMap('test',m);
    });
    const $=s=>page.locator('#'+s);
    // Contest is opt-in; the toolbar prevents offline builds and resets to normal mode.
    await $('aiGenToggleBtn').click();
    assert.equal(await $('aiStyleContestBtn').getAttribute('aria-pressed'),'false');
    await $('aiStyleContestBtn').click();
    assert.equal(await $('aiStyleContestBtn').getAttribute('aria-pressed'),'true');
    assert(await $('aiOfflineSeedBtn').isDisabled());
    assert(await $('aiAttachMapChk').isDisabled());
    assert(await $('aiContinueBtn').isHidden());
    await $('aiStyleContestBtn').click();
    assert.equal(await $('aiStyleContestBtn').getAttribute('aria-pressed'),'false');
    assert(await $('aiOfflineSeedBtn').isEnabled());
    await $('aiBriefInput').fill('竞稿模式：自由创作');
    assert(await $('aiOfflineSeedBtn').isDisabled());
    await $('aiBriefInput').fill('');
    assert(await $('aiOfflineSeedBtn').isEnabled());
    await $('aiGenToggleBtn').click();
    await $('navBuildBtn').click();
    await $('regionBtn').click();
    async function drag(){
      const pts=await page.evaluate(()=>[[7.8,-1.3],[20.1,9.2]].map(([x,z])=>{
        const p=new DOMPoint(x,-z).matrixTransform(document.getElementById('map').getScreenCTM());
        return [p.x,p.y];
      }));
      await page.mouse.move(...pts[0]);await page.mouse.down();
      await page.mouse.move(...pts[1],{steps:6});await page.mouse.up();
    }
    const read=()=>page.evaluate(()=>JSON.stringify(__workbench.state.data));
    const before=await read();
    await drag();
    assert.match(await $('regionBtn').innerText(),/局部修改/);
    await $('regionMode').selectOption('low');
    await $('regionPreview').click();
    console.log(await $('regionResult').innerText());
    assert(await $('regionApply').isEnabled());
    assert.equal(await read()===before,true);
    assert.equal(await $('regionLayer').count(),1);
    await $('regionApply').click();
    assert.equal(JSON.parse(await read()).objects.find(o=>o.id==='o_hall_cover_s').height,.8);
    await $('buildUndoBtn').click();
    assert(await read()===before);
    await $('regionBtn').click();
    await drag();
    await $('regionPreview').click();
    await $('regionCancel').click();
    assert(await read()===before);
    await page.evaluate(()=>{
      document.documentElement.lang='en';__workbench.setTheme('dark');
      window.__workbenchHost.requestRegion=async({ticket})=>{
        window.dispatchEvent(new CustomEvent('workbench:proposal',{detail:{ticket,
          ops:[{type:'objects',id:'o_hall_cover_s',set:{height:.95}}]}}));
        return {ok:true};
      };
    });
    await $('regionBtn').click();
    await drag();
    await $('regionBrief').fill('Lower south cover');
    await $('regionAsk').click();
    console.log('proposal',await $('regionResult').innerText());
    assert(await $('regionApply').isEnabled());
    await page.evaluate(()=>__workbench.state.data.meta.title='external');
    await $('regionApply').click();
    assert.equal(await $('regionApply').isEnabled(),false);
    assert.equal(JSON.parse(await read()).meta.title,'external');
    await $('regionFloor').selectOption('2F');
    assert.deepEqual(await page.evaluate(()=>__workbench.selectedFloorIds()),['2F']);
    await page.keyboard.press('Escape');
    assert(await $('regionPanel').isHidden());
    await page.evaluate(()=>__workbench.setMode('3d'));
    await page.waitForFunction(()=>__workbench.view3d.ready && !!document.querySelector('#gl3d canvas'));
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    if(process.env.WB_CAPTURE)await page.locator('#gl3d').screenshot({path:process.env.WB_CAPTURE,timeout:12000});
    console.log('3D canvas ready');
    assert.deepEqual(errors,[]);
    console.log('Browser passed');
  }finally{await browser.close();}
})().catch(e=>{console.error(e.stack.slice(0,850));process.exitCode=1;});
