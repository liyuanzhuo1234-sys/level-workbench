/* Level Workbench NextGen UI — Isometric/FP Camera Switcher, Art/VFX Toggle,
   Story/Quest Node Planner Review & Trajectory Telemetry, Cutscene Scrubber,
   Basic Terrain Elevation/Contour Sculpt Controls, and Standalone HTML Export Button. */
(() => {
  'use strict';

  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const REVIEW_LABELS = {
    pending: { label: '待审', color: '#8f98a6' },
    approved: { label: '已通过', color: '#38b588' },
    needs_revision: { label: '需修改', color: '#e05852' },
    needs_recheck: { label: '需复审', color: '#e5a23c' },
  };

  function initNextGenUi() {
    const wb = window.__workbench;
    if (!wb) return;
    const $ = id => document.getElementById(id);
    let selectedStoryNodeId = null;
    window.addEventListener('workbench:pace-link-node', ev => {
      const id = ev.detail?.nodeId;
      if (id && id !== selectedStoryNodeId) {
        selectedStoryNodeId = id;
        renderStoryAndNextGenPanel();
      }
    });

    function getData() { return wb.state?.data || null; }
    function get3d() { return wb.view3d; }

    function sync3dControls() {
      const v3 = get3d();
      if (!v3) return;
      const isWalk = v3.view === 'walk' && wb.state.mode === '3d';
      const camGroup = $('ngPlayCamGroup');
      if (camGroup) camGroup.hidden = !isWalk;
      if ($('ngCamFpBtn')) $('ngCamFpBtn').classList.toggle('active', v3.playCamMode === 'first_person');
      if ($('ngCamIsoBtn')) $('ngCamIsoBtn').classList.toggle('active', v3.playCamMode === 'isometric_arpg');
      if ($('ngCamProjBtn')) {
        $('ngCamProjBtn').hidden = !isWalk || v3.playCamMode !== 'isometric_arpg';
        $('ngCamProjBtn').textContent = v3.isoPlay?.projection === 'orthographic' ? '正交' : '透视';
      }
      if ($('ngArtVfxBtn')) {
        $('ngArtVfxBtn').classList.toggle('active', v3.showArtVfx);
        $('ngArtVfxBtn').textContent = v3.showArtVfx ? '美术/特效' : '纯白盒';
      }
      const hud = $('ngPlayHud');
      if (hud) {
        hud.hidden = !isWalk;
        if (isWalk) {
          const ps = v3.playerState;
          const snap = v3.getStorySnapshot();
          if ($('ngHpVal')) $('ngHpVal').textContent = `${ps.hp}/${ps.maxHp}`;
          if ($('ngDistVal')) $('ngDistVal').textContent = `${snap.walkedDist.toFixed(1)}m · ${snap.playTimeSec.toFixed(1)}s`;
        }
      }
    }

    function syncCutsceneBar(cs) {
      const bar = $('ngCutsceneBar');
      if (!bar) return;
      if (!cs || !cs.active) {
        bar.hidden = true;
        return;
      }
      bar.hidden = false;
      $('ngCsTitle').textContent = cs.subtitle?.speaker || cs.name || '实时过场演出';
      $('ngCsSubtitle').textContent = cs.subtitle?.text || '（镜头轨道演出播放中……）';
      $('ngCsPlayBtn').textContent = cs.paused ? '▶ 继续' : '⏸ 暂停';
      $('ngCsScrub').max = String(cs.duration || 1);
      $('ngCsScrub').value = String(cs.t || 0);
      $('ngCsTime').textContent = `${(cs.t || 0).toFixed(1)} / ${(cs.duration || 0).toFixed(1)}s`;
      $('ngCsSkipBtn').hidden = !cs.skippable && !cs.previewOnly;
    }

    function renderStoryAndNextGenPanel() {
      const data = getData();
      const panel = $('ngPlannerPanel');
      const strip = $('ngStoryStrip');
      if (!panel) return;
      const nodes = data?.storyNodes || [];
      const cutscenes = data?.cutscenes || [];
      const surfaces = data?.terrain?.surfaces || [];
      const arts = data?.art || [];
      const vfxs = data?.vfx || [];
      const hasAny = nodes.length || cutscenes.length || surfaces.length || arts.length || vfxs.length;
      if ($('ngPlannerCount')) {
        $('ngPlannerCount').textContent = `${nodes.length} 节点 · ${surfaces.length} 地形 · ${arts.length + vfxs.length} 美术/特效`;
      }
      if (!selectedStoryNodeId || !nodes.some(n => n.id === selectedStoryNodeId)) {
        selectedStoryNodeId = nodes[0]?.id || null;
      }
      const v3 = get3d();
      const snap = v3?.getStorySnapshot ? v3.getStorySnapshot() : { completed: [], entered: [], activeNodeId: null, walkedDist: 0, playTimeSec: 0 };
      const doneSet = new Set(snap.completed || []);

      // Story sequence jump strip
      if (strip) {
        strip.hidden = !nodes.length;
        strip.innerHTML = nodes.map(n => {
          const st = n.review?.status || 'pending';
          const info = REVIEW_LABELS[st] || REVIEW_LABELS.pending;
          const isSel = n.id === selectedStoryNodeId;
          const isDone = doneSet.has(n.id);
          return `<button type="button" class="ng-pill${isSel ? ' active' : ''}${isDone ? ' done' : ''}" data-node-id="${esc(n.id)}" title="${esc(n.title || n.id)} (${info.label}) · 点击联动压力曲线与地图位置">`
            + `<span class="ng-dot" style="background:${info.color}"></span>`
            + `${n.step ? `#${esc(n.step)} ` : ''}${esc(n.title || n.id)}</button>`;
        }).join('');
        strip.querySelectorAll('[data-node-id]').forEach(btn => {
          btn.onclick = () => {
            selectedStoryNodeId = btn.dataset.nodeId;
            renderStoryAndNextGenPanel();
            try { window.__workbench?.linkStoryNodeToPacing?.(btn.dataset.nodeId, { fromChart: false }); } catch (_) {}
          };
        });
      }

      // Selected node detail & review controls
      const detail = $('ngStoryDetail');
      if (detail) {
        const node = nodes.find(n => n.id === selectedStoryNodeId);
        if (!node) {
          detail.innerHTML = '<p class="wb-hint">暂无剧情/任务节点。可通过 AI 共创生成自然地形、斜俯视 ARPG 与剧情演出关卡。</p>';
        } else {
          const st = node.review?.status || 'pending';
          const info = REVIEW_LABELS[st] || REVIEW_LABELS.pending;
          const prereqText = (node.prereqs || []).length ? `前置：${node.prereqs.join(', ')}` : '起始节点';
          const recheckNote = st === 'needs_recheck' && node.review?.recheckReason ? `<div class="ng-warn">⚠ ${esc(node.review.recheckReason)}</div>` : '';
          detail.innerHTML = `
            <div class="ng-node-head">
              <strong>${node.step ? `#${esc(node.step)} ` : ''}${esc(node.title || node.id)}</strong>
              <span class="ng-badge" style="border-color:${info.color};color:${info.color}">${info.label}</span>
            </div>
            <div class="ng-meta">${node.branch === 'side' ? '支线' : '主线'} · ${esc(node.kind || 'explore')} · ${esc(prereqText)}</div>
            <p class="ng-desc">${esc(node.description || '')}</p>
            ${recheckNote}
            <div class="ng-btn-row">
              <button type="button" id="ngRunFromStartBtn" class="ng-btn-go">▶ 从头连续体验</button>
              <button type="button" id="ngRunFromNodeBtn">▶ 从此处连续</button>
              <button type="button" id="ngPreviewNodeBtn">🎯 单节点预览</button>
            </div>
            <textarea id="ngReviewMemo" rows="2" placeholder="策划审核备注（自动保存到地图数据）…">${esc(node.review?.memo || '')}</textarea>
            <div class="ng-btn-row">
              <button type="button" data-review-set="approved">✓ 通过</button>
              <button type="button" data-review-set="needs_revision">✎ 需修改</button>
              <button type="button" data-review-set="pending">○ 待审</button>
            </div>
          `;
          $('ngRunFromStartBtn').onclick = () => v3?.startStoryFromStart?.();
          $('ngRunFromNodeBtn').onclick = () => v3?.startStoryFromNode?.(node.id);
          $('ngPreviewNodeBtn').onclick = () => v3?.previewStoryNode?.(node.id);
          const memoEl = $('ngReviewMemo');
          const saveReview = nextStatus => {
            if (!node.review) node.review = { status: 'pending', memo: '' };
            if (nextStatus) node.review.status = nextStatus;
            node.review.memo = memoEl.value;
            node.review.updatedAt = new Date().toISOString();
            if (window.WorkbenchNextGen?.computeStoryNodeFingerprint) {
              node.review.fingerprint = window.WorkbenchNextGen.computeStoryNodeFingerprint(data, node);
            }
            wb.commitMapMutation?.('story-review');
            renderStoryAndNextGenPanel();
          };
          memoEl.onchange = () => saveReview(null);
          detail.querySelectorAll('[data-review-set]').forEach(b => {
            b.onclick = () => saveReview(b.dataset.reviewSet);
          });
        }
      }

      // Cutscene list
      const csList = $('ngCutsceneList');
      if (csList) {
        csList.innerHTML = cutscenes.length ? cutscenes.map(c => `
          <div class="ng-mini-row">
            <span>🎬 ${esc(c.name || c.id)} (${esc(c.duration)}s)</span>
            <button type="button" data-cs-play="${esc(c.id)}">▶ 预览</button>
          </div>`).join('') : '<span class="wb-hint">暂无演出</span>';
        csList.querySelectorAll('[data-cs-play]').forEach(b => {
          b.onclick = () => {
            if (wb.state.mode !== '3d') wb.setMode?.('3d');
            v3?.playCutscene?.(b.dataset.csPlay, { previewOnly: true, force: true });
          };
        });
      }

      // Terrain quick sculpt & Art/VFX list
      const tBox = $('ngTerrainList');
      if (tBox) {
        tBox.innerHTML = surfaces.length ? surfaces.map(s => `
          <div class="ng-mini-row">
            <button type="button" data-t-sel="${esc(s.id)}" style="border:none;background:none;padding:0;text-align:left;cursor:pointer;color:inherit;font:inherit" title="选中并在统一属性面板编辑形状/顶点/笔刷">⛰ ${esc(s.name || s.id)} (${esc(s.kind || 'ground')})</button>
            <div>
              <button type="button" data-t-raise="${esc(s.id)}" title="抬高中心区域 +0.6m">+高</button>
              <button type="button" data-t-lower="${esc(s.id)}" title="压低中心区域 -0.6m">-低</button>
            </div>
          </div>`).join('') : '<span class="wb-hint">当前为纯房间模式（无自由地形面）</span>';
        tBox.querySelectorAll('[data-t-sel]').forEach(b => b.onclick = () => {
          wb.setTool?.('edit');
          wb.select?.(b.dataset.tSel);
        });
        const sculpt = (sid, delta) => {
          const s = surfaces.find(x => x.id === sid);
          if (!s || !window.WorkbenchTerrain) return;
          wb.pushUndoSnapshot?.();
          const pts = s.points || (s.mesh?.vertices || []).map(v => [v[0], v[2]]);
          const cx = pts.length ? pts.reduce((a, p) => a + p[0], 0) / pts.length : 0;
          const cz = pts.length ? pts.reduce((a, p) => a + p[1], 0) / pts.length : 0;
          window.WorkbenchTerrain.applyTerrainEdit(data, { type: 'sculpt_elevation', id: sid, at: [cx, cz], radius: 7, delta });
          wb.commitMapMutation?.('terrain-sculpt');
        };
        tBox.querySelectorAll('[data-t-raise]').forEach(b => b.onclick = () => sculpt(b.dataset.tRaise, 0.6));
        tBox.querySelectorAll('[data-t-lower]').forEach(b => b.onclick = () => sculpt(b.dataset.tLower, -0.6));
      }

      const avBox = $('ngArtVfxList');
      if (avBox) {
        const items = [
          ...arts.map(a => ({ kind: 'art', id: a.id, name: a.name || a.id, on: a.visible !== false })),
          ...vfxs.map(v => ({ kind: 'vfx', id: v.id, name: v.name || v.id, on: v.active !== false })),
        ];
        avBox.innerHTML = items.length ? items.map(it => `
          <div class="ng-mini-row">
            <span>${it.kind === 'art' ? '🗿' : '✨'} ${esc(it.name)}</span>
            <div>
              <button type="button" data-av-toggle="${it.kind}:${esc(it.id)}">${it.on ? '隐' : '显'}</button>
              <button type="button" data-av-del="${it.kind}:${esc(it.id)}">删</button>
            </div>
          </div>`).join('') : '<span class="wb-hint">暂无程序化美术/特效</span>';
        avBox.querySelectorAll('[data-av-toggle]').forEach(b => {
          b.onclick = () => {
            const [k, id] = b.dataset.avToggle.split(':');
            if (k === 'art') {
              const a = (data.art || []).find(x => x.id === id);
              if (a) { a.visible = a.visible === false ? true : false; wb.commitMapMutation?.('art-toggle'); }
            } else {
              const v = (data.vfx || []).find(x => x.id === id);
              if (v) { v.active = v.active === false ? true : false; v3?.setShowArtVfx?.(v3.showArtVfx); wb.commitMapMutation?.('vfx-toggle'); }
            }
          };
        });
        avBox.querySelectorAll('[data-av-del]').forEach(b => {
          b.onclick = () => {
            const [k, id] = b.dataset.avDel.split(':');
            if (k === 'art') data.art = (data.art || []).filter(x => x.id !== id);
            else data.vfx = (data.vfx || []).filter(x => x.id !== id);
            wb.commitMapMutation?.('artvfx-delete');
          };
        });
      }
      if (hasAny && !panel.dataset.userClosed) panel.open = true;
    }

    // Bind 3D toolbar & overlay controls
    if ($('ngCamFpBtn')) $('ngCamFpBtn').onclick = () => { get3d()?.setPlayCamMode?.('first_person'); sync3dControls(); };
    if ($('ngCamIsoBtn')) $('ngCamIsoBtn').onclick = () => { get3d()?.setPlayCamMode?.('isometric_arpg'); sync3dControls(); };
    if ($('ngCamProjBtn')) $('ngCamProjBtn').onclick = () => {
      const v3 = get3d();
      if (!v3) return;
      v3.setIsoProjection?.(v3.isoPlay.projection === 'orthographic' ? 'perspective' : 'orthographic');
      sync3dControls();
    };
    if ($('ngArtVfxBtn')) $('ngArtVfxBtn').onclick = () => { const v3 = get3d(); v3?.setShowArtVfx?.(!v3.showArtVfx); sync3dControls(); };
    if ($('ngAtkBtn')) $('ngAtkBtn').onclick = () => get3d()?.performPlayerAttack?.();
    if ($('ngDodgeBtn')) $('ngDodgeBtn').onclick = () => get3d()?.performPlayerDodge?.();
    if ($('ngSpeedInput')) $('ngSpeedInput').onchange = e => get3d()?.setSpeedOverride?.(Number(e.target.value));
    if ($('ngCsPlayBtn')) $('ngCsPlayBtn').onclick = () => {
      const v3 = get3d();
      const c = v3?.getCutsceneState?.();
      if (c?.paused) v3.resumeCutscene(); else v3?.pauseCutscene();
    };
    if ($('ngCsScrub')) $('ngCsScrub').oninput = e => get3d()?.seekCutscene?.(Number(e.target.value));
    if ($('ngCsSkipBtn')) $('ngCsSkipBtn').onclick = () => get3d()?.skipCutscene?.();
    if ($('ngCsStopBtn')) $('ngCsStopBtn').onclick = () => get3d()?.stopCutscene?.();

    const exportBtn = $('exportHtmlBtn');
    if (exportBtn) exportBtn.onclick = async () => {
      if (exportBtn.disabled) return;
      const text = (zh, en) => document.documentElement.lang.startsWith('zh') ? zh : en;
      if ($('exportList')) $('exportList').hidden = true;
      $('exportMenuBtn')?.setAttribute('aria-expanded', 'false');
      if (!getData()) return wb.toast(text('请先打开地图', 'Open a map first.'));
      exportBtn.disabled = true;
      exportBtn.setAttribute('aria-busy', 'true');
      wb.toast(text('正在生成独立试玩版…', 'Building offline playtest…'));
      try {
        const key = wb.state.key || 'level';
        const defaultName = key.replace(/[^A-Za-z0-9_-]+/g, '-') + '-playable.html';
        const mapData = JSON.parse(JSON.stringify(getData()));
        const host = window.__workbenchHost;
        const webOnly = /^(https?|file):$/.test(location.protocol) && host?.isBrainConnected?.() === false;
        if (host?.exportFile && !webOnly) {
          const res = await host.exportFile({ format: 'html', key, defaultName, mapData });
          if (res?.ok && res.status === 'saved') return wb.toast(text('独立试玩版已保存', 'Offline playtest saved.'));
          if (res?.ok && res.status === 'cancelled') return wb.toast(text('已取消另存为', 'Save As cancelled.') + (res.libraryPath ? text('，作品库已保留备份', ' Library backup kept.') : ''));
          if (res?.ok && res.status === 'backup_only' && res.backupSaved) {
            const locationHint = res.libraryPath && res.canReveal
              ? text('请用“导出 → 在文件夹中查看”', 'Use Export → Reveal in Folder.')
              : (res.libraryPath || res.dataPath || '');
            return wb.toast(text('未另存，仅备份到', 'Not saved separately. Backup only: ') + (res.libraryPath ? text('作品库', 'library') : text('插件数据', 'plugin data')) + ' · ' + locationHint);
          }
          throw new Error(res?.message || res?.reason || res?.errorCode || text('后台未返回结果', 'No export response.'));
        }
        // A plain browser has no Cindy library or Save As bridge.
        if (!window.WorkbenchHtmlExporter) throw new Error(text('缺少 HTML 导出组件', 'HTML exporter unavailable.'));
        const html = await window.WorkbenchHtmlExporter.buildStandaloneHtmlInBrowser(mapData);
        const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = defaultName;
        document.body.appendChild(a);
        try { a.click(); } finally { a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000); }
        wb.toast(text('已请求浏览器下载，请检查下载列表', 'Download requested. Check browser downloads.'));
      } catch (err) {
        wb.toast(text('独立试玩版导出失败：', 'Playtest export failed: ') + (err?.message || String(err)));
      } finally {
        exportBtn.disabled = false;
        exportBtn.removeAttribute('aria-busy');
      }
    };

    window.addEventListener('workbench:mode-changed', sync3dControls);
    window.addEventListener('workbench:playcam-changed', sync3dControls);
    window.addEventListener('workbench:artvfx-changed', sync3dControls);
    window.addEventListener('workbench:story-update', () => { renderStoryAndNextGenPanel(); sync3dControls(); });
    window.addEventListener('workbench:map-mutated', () => { renderStoryAndNextGenPanel(); sync3dControls(); });
    window.addEventListener('workbench:cutscene-state', e => syncCutsceneBar(e.detail));
    window.addEventListener('workbench:cutscene-tick', e => syncCutsceneBar(e.detail));

    // Refresh when map loads, switches, or mutates
    let lastKey = null;
    let lastDataRef = null;
    let lastRev = -1;
    const origLoadMap = wb.loadMap;
    if (typeof origLoadMap === 'function') {
      wb.loadMap = function (...args) {
        const res = origLoadMap.apply(this, args);
        setTimeout(() => { renderStoryAndNextGenPanel(); sync3dControls(); }, 0);
        return res;
      };
    }
    setInterval(() => {
      const curKey = wb.state?.key || null;
      const curData = wb.state?.data || null;
      const curRev = wb.state?.revision ?? 0;
      if (curKey !== lastKey || curData !== lastDataRef || curRev !== lastRev) {
        lastKey = curKey;
        lastDataRef = curData;
        lastRev = curRev;
        renderStoryAndNextGenPanel();
      }
      sync3dControls();
    }, 300);
    setTimeout(() => { renderStoryAndNextGenPanel(); sync3dControls(); }, 100);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initNextGenUi);
  else initNextGenUi();
})();
