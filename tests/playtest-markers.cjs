'use strict';
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '../plugin');

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader']});
  try {
    const page = await browser.newPage({viewport: {width: 1600, height: 960}});
    page.setDefaultTimeout(30000);
    const errors = [];
    page.on('pageerror', e => { errors.push(e.message); console.error(e.message); });
    await page.route('https://wb.test/**', route => {
      const file = path.join(root, new URL(route.request().url()).pathname);
      return file.startsWith(root + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()
        ? route.fulfill({path: file}) : route.fulfill({json: {context: {uiLocale: 'zh-CN'}, ok: true}});
    });
    await page.goto('https://wb.test/main-view.html');
    await page.evaluate(async () => {
      const m = LevelPipeline.buildOfflineDraftFromBrief('双层教堂 潜入 阳台').data;
      const floorId = m.floors[0].id;
      for (const kind of ['trigger-zone', 'combat-space', 'pressure-plate', 'interaction']) {
        m.objects.push({id: 'test-' + kind, kind, floorId, points: [[1,1],[2,1],[2,2],[1,2]]});
      }
      m.storyNodes = [
        {id:'start', position:[1,1], triggerRadius:10000, onEnterActions:[{type:'set_vfx',targetId:'spell',active:true}]},
        ...['boss','cutscene','quest'].map((kind,i) => ({id:kind, kind, position:[100+i*5,100]}))
      ];
      m.vfx = [{id:'spell', kind:'magic_circle', position:[1,1,0.05], radius:2, count:20, loop:true, active:false}];
      __workbench.loadMap('markers', m);
      await __workbench.setMode('3d');
    });
    const click = id => page.locator('#' + id).click();
    const button = page.locator('#debugMarkersBtn');
    // Inspect what Three actually submits for rendering, including parent visibility.
    async function observe() {
      await page.evaluate(() => {
        window.view = (window.__standalonePlaytest || window.__workbench).view3d;
        THREE.Scene.prototype.onBeforeRender = function () {
          const ids = [];
          this.traverseVisible(o => { if (o.userData.id) ids.push(o.userData.id); if (o.material?.color?.getHex() === 0x36c2b4) ids.push("beacon"); });
          window.drawn = ids;
        };
        view.captureScreenshot();
      });
    }
    async function check(on) {
      await page.waitForFunction(on => ['boss','cutscene','quest','test-trigger-zone','test-combat-space']
        .every(id => drawn.includes(id) === on) && ['test-pressure-plate','beacon'].every(id => drawn.includes(id)), on);
      assert.equal(await button.getAttribute('aria-pressed'), String(on));
      await page.waitForFunction(() => view.getVfxState('spell')?.visible && view.getFlowPlayback().completed.includes('start'));
    }
    async function exercise() {
      await page.waitForFunction(() => window.view?.getFlowPlayback().completed.includes('start'));
      await check(false);
      const builds = await page.evaluate(() => view.getSceneStats().fullBuilds);
      await click('debugMarkersBtn');
      await check(true);
      assert(!await page.evaluate(() => drawn.includes('start')));
      await page.evaluate(() => view.setPlayCamMode('isometric_arpg'));
      await click('debugMarkersBtn');
      await check(false);
      await page.evaluate(() => view.setPlayCamMode('first_person'));
      await check(false);
      assert.equal(await page.evaluate(() => view.getSceneStats().fullBuilds), builds);
    }
    await observe();
    assert(await button.isHidden());
    await click('viewWalkBtn');
    await exercise();
    await click('viewPerspBtn');
    await page.waitForFunction(() => drawn.includes('boss') && drawn.includes('test-trigger-zone'));
    assert(await button.isHidden());
    await click('viewWalkBtn');
    await page.waitForFunction(() => !drawn.includes('boss') && !drawn.includes('test-trigger-zone'));
    await page.evaluate(() => { window.__workbenchHost.isBrainConnected = () => false; });
    await click('exportMenuBtn');
    const download = page.waitForEvent('download');
    await click('exportHtmlBtn');
    const file = path.join(await fs.promises.mkdtemp(path.join(require('node:os').tmpdir(), 'wb-markers-')), 'play.html');
    await (await download).saveAs(file);
    await page.evaluate(() => {
      const m = structuredClone(WORKBENCH_MAPS.showcase);
      m.objects.push({...__workbench.state.data.objects.find(o => o.id === 'test-trigger-zone'), id:'legacy-zone', floorId:m.floors[0].id});
      __workbench.loadMap('legacy', m);
    });
    await page.waitForFunction(() => !drawn.includes('test-pressure-plate') && !drawn.includes('legacy-zone'));
    await click('debugMarkersBtn');
    await page.waitForFunction(() => drawn.includes('legacy-zone') && !drawn.includes('boss'));
    console.log('Editor and legacy map passed');
    await page.goto(require('node:url').pathToFileURL(file).href);
    await fs.promises.unlink(file);
    await fs.promises.rmdir(path.dirname(file));
    await page.waitForFunction(() => window.__standalonePlaytest?.view3d.ready);
    await observe();
    await exercise();
    assert.deepEqual(errors, []);
    console.log('Playtest marker checks passed in editor and exported HTML');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
