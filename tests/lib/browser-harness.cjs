'use strict';
// Reusable headless-Chrome harness for Level Workbench editor 3D playtest & standalone HTML tests.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { launchChrome, WsConnection } = require('../cdp-client.cjs');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

function startPluginServer(pluginDir) {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      const pathname = decodeURIComponent(u.pathname);
      // Host bridge endpoints expected by main-view.js
      if (pathname === '/app-context') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ context: { uiLocale: 'zh-CN', theme: 'dark' }, ok: true }));
        return;
      }
      if (pathname === '/kv') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, value: null, values: {} }));
        return;
      }
      if (pathname === '/wake') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      if (pathname.startsWith('/bridge') || pathname.startsWith('/host') || pathname.startsWith('/api')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      const safeRel = path.normalize(pathname).replace(/^([/\\])+/, '');
      const full = path.join(pluginDir, safeRel);
      if (!full.startsWith(path.resolve(pluginDir) + path.sep) && full !== path.resolve(pluginDir)) {
        res.writeHead(403); res.end('Forbidden'); return;
      }
      fs.readFile(full, (err, data) => {
        if (err) {
          // SPA fallback: return benign JSON for non-asset unknown routes (brain/bridge polls), 404 otherwise.
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, errorCode: 'NOT_FOUND' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        res.end(data);
      });
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port, url: `http://127.0.0.1:${server.address().port}` }));
  });
}

async function openEditor(pluginDir) {
  const srv = await startPluginServer(pluginDir);
  const chrome = await launchChrome();
  const ws = await chrome.newPage();
  const pageErrors = [];
  ws.listeners.add(msg => {
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      pageErrors.push(d.exception?.description || d.text || 'unknown error');
    }
  });
  await ws.send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 960, deviceScaleFactor: 1, mobile: false });
  await ws.send('Page.navigate', { url: srv.url + '/main-view.html' });
  const t0 = Date.now();
  let ready = false;
  while (Date.now() - t0 < 25000) {
    const ok = await ws.eval('Boolean(window.__workbench && window.__workbench.state && window.__workbench.state.data)', { awaitPromise: false }).catch(() => false);
    if (ok) { ready = true; break; }
    await new Promise(r => setTimeout(r, 150));
  }
  if (!ready) {
    const diag = await ws.eval(`({ rs: document.readyState, hasWb: typeof window.__workbench, scripts: [...document.scripts].map(s => s.src).slice(0, 14), logs: (window.__diagLogs || []).slice(0, 10) })`).catch(e => ({ err: String(e) }));
    await chrome.close();
    srv.server.close();
    throw new Error('Editor __workbench failed to initialize: ' + JSON.stringify(diag) + ' pageErrors=' + JSON.stringify(pageErrors.slice(0, 6)));
  }
  return {
    chrome, ws, server: srv.server, url: srv.url, pageErrors,
    async close() {
      try { ws.close(); } catch {}
      await chrome.close();
      await new Promise(r => srv.server.close(r));
    },
  };
}

// Load map into editor and switch into walk playtest (first_person or isometric_arpg).
async function loadEditorMap(ws, mapData, { key = 'test-map', camMode = 'first_person' } = {}) {
  await ws.eval(`(async () => {
    const m = ${JSON.stringify(mapData).replace(/</g, '\\u003c')};
    const wb = window.__workbench;
    wb.loadMap(${JSON.stringify(key)}, m);
    await wb.setMode('3d');
    wb.view3d.setView('walk');
    wb.view3d.setPlayCamMode(${JSON.stringify(camMode)});
    wb.view3d.resetPlaytest(true);
    return true;
  })()`);
}

// Run deterministic 60Hz simulation inside the page in ONE call.
// opts:
//   seconds: number (required)
//   moveDir: [dx, dz] | null (constant movement dir in plan coords: dx along +X, dz along +Z)
//   moveDirsByTime: optional array of { until: seconds, moveDir: [dx,dz] }
//   movePlayerTo: optional list of { at: seconds, x, z, y? } teleport waypoints (for lag tests)
//   stepAt: optional list of { at: seconds, code: JS string executed with (wb, view3d) } actions at time thresholds
//   sampleEvery: seconds (default 0.5) -> returns timeline of compact npc/story states
// Returns { t, samples, npcs, story, eventsLog, player }.
async function stepSim(ws, opts) {
  const o = {
    seconds: 1,
    moveDir: null,
    sampleEvery: 0.5,
    ...opts,
  };
  const code = `(() => {
    const wb = window.__workbench;
    const view3d = wb.view3d;
    const dt = 1 / 60;
    const total = Math.round((${o.seconds}) / dt);
    const sampleEverySteps = Math.max(1, Math.round((${o.sampleEvery}) / dt));
    const stepAt = ${JSON.stringify(o.stepAt || [])}.map(x => ({ ...x, fired: false }));
    const moveDirsByTime = ${JSON.stringify(o.moveDirsByTime || [])}.sort((a,b) => a.until - b.until);
    const movePlayerTo = ${JSON.stringify(o.movePlayerTo || [])}.sort((a,b) => a.at - b.at);
    const samples = [];
    let movePlayerIdx = 0;
    const snap = (t) => ({
      t: Number(t.toFixed(2)),
      player: { x: +wb.view3d.playerState.x.toFixed(2), z: +wb.view3d.playerState.z.toFixed(2), y: +wb.view3d.playerState.footY.toFixed(2), hp: wb.view3d.playerState.hp },
      npcs: wb.view3d.playtestState.npcs.map(n => ({ id: n.id, x: n.x, z: n.z, y: n.y, hp: n.hp, alive: n.alive, hidden: n.hidden, aiState: n.aiState, mode: n.behaviorMode, waitReason: n.waitReason, failedReason: n.failedReason, routeIndex: n.routeIndex, escortCompleted: n.escortCompleted, movingNow: n.movingNow, alerted: n.alerted })),
      story: { completed: wb.view3d.getStorySnapshot().completed, failed: wb.view3d.getStorySnapshot().failed, active: wb.view3d.getStorySnapshot().activeNodeId },
      logTail: wb.view3d.playtestState.log.slice(-4).map(l => l.summary || l.action || l.message || ''),
    });
    for (let i = 0; i <= total; i++) {
      const t = i * dt;
      for (const s of stepAt) {
        if (!s.fired && t >= s.at - 1e-6) {
          s.fired = true;
          (new Function('wb', 'view3d', s.code))(wb, view3d);
        }
      }
      while (movePlayerIdx < movePlayerTo.length && t >= movePlayerTo[movePlayerIdx].at - 1e-6) {
        const mp = movePlayerTo[movePlayerIdx++];
        view3d.teleportWalk(mp.x, mp.z, mp.y);
      }
      let dir = ${JSON.stringify(o.moveDir || null)};
      for (const md of moveDirsByTime) if (t < md.until) { dir = md.moveDir; break; }
      if (i > 0 || ${o.seconds} === 0) view3d.stepPlaytest(dt, dir);
      if (i % sampleEverySteps === 0 || i === total) samples.push(snap(t));
    }
    return { t: Number((${o.seconds}).toFixed(2)), samples, final: samples[samples.length - 1], log: wb.view3d.playtestState.log.slice() };
  })()`;
  return ws.eval(code);
}

module.exports = { startPluginServer, openEditor, loadEditorMap, stepSim };
