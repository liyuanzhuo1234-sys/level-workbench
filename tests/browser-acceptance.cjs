const { chromium } = require('playwright'),
  path = require('path'),
  { pathToFileURL } = require('url'),
  assert = require('node:assert/strict');
(async () => {
  const b = await chromium.launch({
    channel: process.env.LW_BROWSER_CHANNEL || 'chrome',
    headless: true,
    args: ['--enable-unsafe-swiftshader'],
  });
  try {
    const p = await b.newPage({ viewport: { width: 1550, height: 960 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') console.log(m.text().slice(0, 160));
    });
    const load = async (k) => {
      await p.context().setOffline(true);
      await p.goto(pathToFileURL(path.resolve('exports', k + '-playable.html')).href);
      await p.waitForTimeout(500);
    };
    p.setDefaultTimeout(12000);
    await p.route('http://localhost/**', (route) => {
      const file = path.resolve('plugin', '.' + new URL(route.request().url()).pathname);
      return file.startsWith(path.resolve('plugin') + path.sep) && require('fs').existsSync(file)
        ? route.fulfill({ path: file })
        : route.fulfill({ json: { context: { uiLocale: 'zh-CN' }, ok: true } });
    });
    await p.goto('http://localhost/main-view.html');
    await p.waitForFunction(() => window.__workbench);
    await p.setInputFiles('#fileInput', 'exports/hybrid-acceptance-map.json');
    await p.waitForFunction(() => window.__workbench.state.data?.terrain?.surfaces[0]?.id === 'ts_valley');
    await p.click('#navBuildBtn');
    if (await p.evaluate(() => __workbench.state.tool !== 'edit')) await p.click('#editBtn');
    await p.evaluate(() => {
      __workbench.select('ts_valley');
      __workbench.fit();
    });
    const vertex = (i) => p.locator('[data-terrain-vtx="ts_valley"][data-vtx-idx="' + i + '"]');
    const shape = () => p.evaluate(() => __workbench.state.data.terrain.surfaces[0]);
    const before = await shape();
    const box = await vertex(0).boundingBox();
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x - 22, y - 10, { steps: 5 });
    await p.mouse.up();
    assert.notDeepEqual(before.points[0], (await shape()).points[0]);
    await p.locator('[data-terrain-mid="ts_valley"][data-edge-idx="0"]').click();
    assert.equal((await shape()).points.length, before.points.length + 1);
    await vertex(1).click({ modifiers: ['Shift'] });
    assert.equal((await shape()).points.length, before.points.length);
    await p.keyboard.press('Control+z');
    assert.equal((await shape()).points.length, before.points.length + 1);
    await p.locator('#qeBrushRaise').click();
    await p.mouse.click(x - 22, y - 10);
    assert.notDeepEqual((await shape()).elevationProfile, before.elevationProfile);
    for (const mode of ['Lower', 'Add', 'Erase']) {
      const prev = await shape();
      await p.click('#qeBrush' + mode);
      const b = await vertex(0).boundingBox();
      await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
      assert.notDeepEqual(await shape(), prev, mode);
      await p.keyboard.press('Control+z');
      assert.deepEqual(await shape(), prev);
    }
    await p.click('#qeBrushOff');
    const clickPoint = async (x, z) => {
      let pt = await p.evaluate(
        ([x, z]) => {
          const t = new DOMPoint(x, -z).matrixTransform(document.querySelector('#map').getScreenCTM());
          return [t.x, t.y];
        },
        [x, z],
      );
      await p.mouse.click(...pt);
    };
    for (const [i, kind] of ['wall', 'enemy', 'interaction', 'trigger-zone'].entries())
      for (const [base, z] of [
        [0, 8],
        [48, 5],
      ]) {
        await p.click('[data-place="' + kind + '"]');
        await clickPoint(base + i * 3, z);
        assert(
          await p.evaluate(
            ([kind, base]) => {
              const w = __workbench,
                id = w.state.selected,
                d = w.state.data;
              const e = (kind === 'enemy' ? d.enemies : d.objects).find((x) => x.id === id);
              if (!e || !!e.surfaceId !== !base) return false;
              if (kind === 'trigger-zone' || kind === 'interaction')
                return !!w.createTriggerRule({
                  fromId: id,
                  triggerType: kind === 'interaction' ? 'interact' : 'enter_zone',
                  actionType: 'show_message',
                });
              return kind === 'enemy' || e.kind === kind;
            },
            [kind, base],
          ),
          kind + ' at ' + base,
        );
      }
    assert(!(await p.evaluate(() => window.__xss)));
    const saved = await shape();
    const oldKey = await p.evaluate(() => __workbench.state.key);
    await p.click('#exportMenuBtn');
    const dl = p.waitForEvent('download');
    await p.click('#exportJsonBtn');
    const file = await (await dl).path();
    await p.setInputFiles('#fileInput', file);
    await p.waitForFunction((old) => __workbench.state.key !== old, oldKey);
    assert.deepEqual(await shape(), saved);
    assert.equal(await p.evaluate(() => __workbench.state.data.events.length >= 4), true);
    await p.evaluate(async () => {
      const w = __workbench;
      await w.setMode('3d');
      w.view3d.setView('walk');
    });
    await p.waitForFunction(() => __workbench.view3d.ready);
    const fired = await p.evaluate(() => {
      const w = __workbench,
        v = w.view3d;
      const out = [];
      for (const [x, z] of [
        [6, 8],
        [54, 5],
        [9, 8],
        [57, 5],
      ]) {
        v.teleportWalk(x, z, 0);
        v.stepPlaytest(0.05);
        if (x === 6 || x === 54) v.tryWalkInteract();
        out.push(v.playtestState.firedRules.slice());
      }
      return out;
    });
    console.log('editor triggers', fired);
    assert(fired.at(-1).length >= 4);
    await p.screenshot({ path: 'exports/hybrid-editor.png' });
    const requests = [];
    p.on('request', (r) => {
      if (/^https?:/.test(r.url())) requests.push(r.url());
    });
    for (const k of ['coastal-cliff', 'desert-ruins', 'frozen-castle', 'hybrid-acceptance']) {
      await load(k);
      await p.waitForFunction(() => window.__standalonePlaytest?.view3d.ready);
      await p.click('#btnFp');
      await p.keyboard.down('w');
      await p.waitForFunction(() => __standalonePlaytest.view3d.playerState.walkedDist > 0.02);
      await p.keyboard.up('w');
      await p.click('#btnReset');
      await p.click('#btnIso');
      const result = await p.evaluate((k) => {
        const {
          view3d: v,
          state: { data: d },
        } = __standalonePlaytest;
        const check = (b, msg) => {
          if (!b) throw Error(k + ' ' + msg + ' ' + JSON.stringify(pos()));
        };
        const pos = () => {
          const a = v.playerState;
          return [a.x, a.z, a.footY];
        };
        const steps = (n, dir) => {
          while (n--) v.stepPlaytest(0.05, dir);
        };
        const go = (pt) => {
          check(v.setIsometricClickPath(...pt), 'path ' + pt);
          let i = 0;
          while (v.playerState.clickTarget && i++ < 250) v.stepPlaytest(0.05);
          check(
            v.getCutsceneState().active || Math.hypot(pos()[0] - pt[0], pos()[1] - pt[1]) < 0.45,
            'arrival ' + pt,
          );
        };
        check(!window.__xss, 'unsafe text');
        const start = pos();
        steps(140, [-1, 0]);
        check(start[0] - pos()[0] < 25 && start[0] - pos()[0] > 0.3, 'west boundary');
        const edge = pos();
        steps(15, [-1, 0]);
        check(Math.abs(pos()[0] - edge[0]) < 0.2, 'void drift');
        v.resetPlaytest();
        v.setPlayCamMode('isometric_arpg');
        for (const pt of d.routes[0].points.slice(1)) {
          if ((k === 'frozen-castle' && pt[0] === 37) || (k === 'hybrid-acceptance' && pt[0] === 56)) {
            check(!v.setIsometricClickPath(...d.routes[0].points.at(-1)), 'closed gate');
            go(k === 'frozen-castle' ? [27, 6.2, 0] : [39.5, 2.35, 0.1]);
            check(v.tryWalkInteract(), 'switch');
          }
          go(pt);
        }
        if (k === 'coastal-cliff') {
          steps(7, [1, 0]);
          check(v.tryWalkInteract(), 'beacon');
        }
        const fired = v.playtestState.firedRules;
        check(v.playerState.walkedDist > 25, 'telemetry');
        check(fired.length > 0, 'missing trigger');
        if (k !== 'hybrid-acceptance') {
          check(v.getCutsceneState().active, 'cutscene');
          v.skipCutscene();
          check(!v.getCutsceneState().active, 'control');
        }
        return { fired, end: pos(), distance: v.playerState.walkedDist };
      }, k);
      console.log(k, result);
      await p.screenshot({ path: 'exports/' + k + '.png' });
    }
    assert.deepEqual(requests, []);
    const hybrid = await p.evaluate(() => {
      const {
        view3d: v,
        state: { data: d },
      } = __standalonePlaytest;
      const pos = () => [v.playerState.x, v.playerState.z, v.walkFootY];
      const guard = () => v.playtestState.npcs.find((n) => n.id === 'e_valley_guard');
      const test = (ok, msg) => {
        if (!ok) throw Error(msg + ' ' + JSON.stringify(pos()));
      };
      const steps = (n, dir) => {
        while (n--) v.stepPlaytest(0.05, dir);
      };
      v.resetPlaytest();
      for (const mode of ['first_person', 'isometric_arpg']) {
        v.setPlayCamMode(mode);
        v.teleportWalk(5, -0.5, 0.2);
        steps(25, [1, 0]);
        test(pos()[0] < 8, 'terrain wall');
        v.teleportWalk(50, -1, 0);
        steps(25, [1, 0]);
        test(pos()[0] < 52, 'room wall');
        v.teleportWalk(15, 1, 0.5);
        steps(31, [1, 0]);
        test(pos()[2] > 1, 'bridge ascent');
        steps(30, [0, -1]);
        test(pos()[1] < 3.6 && pos()[2] > 1, 'railing');
        v.teleportWalk(22.5, 1, -1.6);
        steps(20, [0, -1]);
        test(pos()[1] > 4 && pos()[2] < -1, 'riverbed');
        v.teleportWalk(15, 1, 0.5);
        steps(60, [1, 0]);
        test(pos()[0] > 28.5 && pos()[2] < 0.2, 'cave landing');
      }
      v.resetPlaytest();
      v.setPlayCamMode('isometric_arpg');
      v.teleportWalk(5.5, -0.5, 0.25);
      test(v.setIsometricClickPath(11.5, -0.5, 0.48), 'detour');
      for (let i = 0; i < 65; i++) {
        steps(1);
        const [x, z] = pos();
        test(!(x >= 8 && x <= 8.7 && z >= -2.5 && z <= 1.2), 'player clipped');
      }
      test(pos()[0] > 11, 'arrival');
      const before = pos();
      v.setPlayCamMode('first_person');
      test(String(before) === String(pos()), 'switch');
      v.setPlayCamMode('isometric_arpg');
      v.performPlayerAttack();
      test(guard().hp < guard().maxHp, 'combat');
      v.teleportWalk(5, -1, 0.2);
      let moved = false;
      for (let i = 0; i < 90; i++) {
        steps(1);
        const { x, z } = guard();
        test(!(x >= 8 && x <= 8.7 && z >= -2.5 && z <= 1.2), 'npc clipped');
        if (x < 8) moved = true;
      }
      test(moved, 'guard did not chase around wall ' + JSON.stringify(guard()));
      const id = d.cutscenes[0].id;
      const sig = () => [
        ...pos(),
        ...v.playtestState.npcs.filter((n) => n.id === 'e_room_guard').flatMap((n) => [n.x, n.z]),
      ];
      v.resetPlaytest();
      const orig = sig();
      v.playCutscene(id, { previewOnly: true });
      v.pauseCutscene();
      v.seekCutscene(1.5);
      test(String(sig()) !== String(orig), 'seek');
      v.stopCutscene();
      test(String(sig()) === String(orig), 'preview leaked');
      v.playCutscene(id);
      v.stepCutscene(0.5);
      v.stopCutscene();
      test(v.playCutscene(id), 'cancel consumed once');
      for (let i = 0; i < 65; i++) v.stepCutscene(0.05);
      const normal = sig();
      test(!v.playCutscene(id), 'repeated settlement');
      v.resetPlaytest();
      v.playCutscene(id);
      v.skipCutscene();
      const skip = sig();
      test(String(normal) === String(skip) && skip[0] === 50.5, 'skip');
      steps(2);
      test(pos()[0] === 50.5, 'stale camera');
      v.previewStoryNode(d.storyNodes[1].id);
      const one = v.getStorySnapshot();
      v.startStoryFromStart();
      return { normal, skip, one: one.mode, all: v.getStorySnapshot().mode };
    });
    console.log(hybrid);
    assert.equal(hybrid.one, 'single');
    assert.equal(hybrid.all, 'continuous');
    assert.deepEqual(errors, []);
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
