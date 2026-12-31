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
      renderArtVfxTable();
    }

    // === Art / VFX Requirement Table & Visual Completeness Panel (art-vfx-orchestration) ===
    const AVD_CAT_LABELS = {
      space_atmosphere: '空间氛围',
      gameplay_feedback: '玩法反馈',
      story_performance: '剧情表现',
      visual_guidance: '视觉引导',
    };
    const AVD_STATUS_META = {
      bound: { text: '已绑定', cls: 'avd-badge-bound' },
      missing_feedback: { text: '待补齐', cls: 'avd-badge-missing' },
      quiet_no_fx_needed: { text: '安静豁免', cls: 'avd-badge-quiet' },
    };
    let avdFilterStatus = 'all';
    let avdFilterCategory = 'all';
    let avdCollapsed = false;
    let lastAvdSignature = '';
    let avdRowsCache = [];
    let avdPreviewTimer = null;

    function ensureAvdDom() {
      if ($('avdRoot')) return $('avdRoot');
      const body = document.querySelector('#ngPlannerPanel .wb-panel-body') || $('ngPlannerPanel');
      if (!body) return null;
      const rootEl = document.createElement('div');
      rootEl.id = 'avdRoot';
      rootEl.className = 'avd-root';
      rootEl.innerHTML = `
        <div class="avd-head">
          <button type="button" class="avd-collapse-btn" id="avdCollapseBtn" title="展开 / 收起美术与特效需求表">
            <strong>🎨 美术 / 特效需求表</strong><span id="avdHeadBadge" class="avd-head-badge">—</span><span id="avdCaret">▾</span>
          </button>
        </div>
        <div class="avd-body" id="avdBody">
          <div class="avd-summary" id="avdSummary"></div>
          <div class="avd-toolbar">
            <div class="avd-filter-pills" id="avdStatusFilters">
              <button type="button" data-avd-fstatus="all" class="active">全部</button>
              <button type="button" data-avd-fstatus="missing_feedback">仅待补齐</button>
              <button type="button" data-avd-fstatus="bound">已绑定</button>
              <button type="button" data-avd-fstatus="quiet_no_fx_needed">安静豁免</button>
            </div>
            <select id="avdCatFilter" title="按视觉需求类别筛选">
              <option value="all">全部类别</option>
              <option value="space_atmosphere">空间氛围</option>
              <option value="gameplay_feedback">玩法反馈</option>
              <option value="story_performance">剧情表现</option>
              <option value="visual_guidance">视觉引导</option>
            </select>
          </div>
          <div class="avd-list" id="avdReqList"></div>
        </div>`;
      const anchor = $('ngArtVfxList')?.closest('.ng-subsec');
      if (anchor && anchor.parentElement === body) anchor.insertAdjacentElement('afterend', rootEl);
      else body.appendChild(rootEl);

      $('avdCollapseBtn').onclick = () => {
        avdCollapsed = !avdCollapsed;
        $('avdBody').hidden = avdCollapsed;
        $('avdCaret').textContent = avdCollapsed ? '▸' : '▾';
      };
      $('avdStatusFilters').querySelectorAll('[data-avd-fstatus]').forEach(btn => {
        btn.onclick = () => {
          avdFilterStatus = btn.dataset.avdFstatus || 'all';
          $('avdStatusFilters').querySelectorAll('[data-avd-fstatus]').forEach(b => b.classList.toggle('active', b === btn));
          lastAvdSignature = '';
          renderArtVfxTable();
        };
      });
      $('avdCatFilter').onchange = e => { avdFilterCategory = e.target.value || 'all'; lastAvdSignature = ''; renderArtVfxTable(); };

      // Event delegation on stable list container: survives list innerHTML refreshes.
      $('avdReqList').addEventListener('click', ev => {
        const btn = ev.target?.closest?.('[data-avd-act]');
        if (!btn) return;
        ev.stopPropagation();
        const row = avdRowsCache.find(r => r.id === btn.dataset.avdId);
        const act = btn.dataset.avdAct;
        if (act === 'locate') locateArtVfxRow(row);
        else if (act === 'play-cutscene') previewArtVfxCutscene(btn.dataset.csId);
        else if (act === 'preview-vfx') previewArtVfxVfxList(row, btn.dataset.vfxIds ? btn.dataset.vfxIds.split(',').filter(Boolean) : []);
      });
      return rootEl;
    }

    function avdBindingLabel(row) {
      if (row.status === 'quiet_no_fx_needed') return '安静段落无需特效';
      if (row.boundByEvent) return '已绑定事件/世界状态';
      if (row.placeholder?.present) return '仅摆放未绑定装饰';
      return '未绑定（缺少视觉反馈）';
    }

    function locateArtVfxRow(row) {
      if (!row) return;
      if (row.storyNodeId) {
        try { wb.linkStoryNodeToPacing?.(row.storyNodeId, { fromChart: false, centerMap: true }); } catch (_) {}
      }
      const id = row.locateId;
      try {
        if (id && typeof wb.locate === 'function') wb.locate(id);
        if (id && typeof wb.select === 'function') wb.select(id);
        else if (row.storyNodeId && typeof wb.select === 'function') wb.select(row.storyNodeId);
      } catch (_) {}
      const v3 = get3d();
      try {
        if (wb.state?.mode === '3d' && v3) {
          if (id && typeof v3.focus === 'function') v3.focus(id);
          else if (typeof v3.lookAt === 'function' && Array.isArray(row.position)) v3.lookAt(row.position);
        }
      } catch (_) {}
      wb.toast?.(`🎯 定位需求：${row.title || row.id}`);
    }

    function runWith3d(fn) {
      const safeRun = () => {
        try { fn(get3d()); }
        catch (err) { wb.toast?.(`预览异常：${err?.message || err}`); }
      };
      if (wb.state?.mode !== '3d' && typeof wb.setMode === 'function') {
        try { Promise.resolve(wb.setMode('3d')).then(safeRun, safeRun); } catch (_) { safeRun(); }
      } else safeRun();
    }

    function previewArtVfxCutscene(cutsceneId) {
      if (!cutsceneId) return;
      runWith3d(v3 => {
        const ok = v3?.playCutscene?.(cutsceneId, { previewOnly: true, force: true });
        wb.toast?.(ok === false ? '演出正在播放或暂不可预览' : '🎬 正在预览实时演出（预览模式不污染试玩状态）');
      });
    }

    // Preview VFX without leaving altered active/visible states behind.
    // Uses native previewVfx helper when patched (see workbench-3d integration patch), otherwise
    // plays an in-memory cutscene via playCutscene(previewOnly) and removes it from data.cutscenes immediately.
    function previewArtVfxVfxList(row, vfxIds) {
      const ids = (vfxIds || []).filter(Boolean).slice(0, 6);
      if (!ids.length) { wb.toast?.('该条目暂无占位特效 ID'); return; }
      runWith3d(v3 => {
        if (!v3?.playCutscene) { wb.toast?.('当前运行时未开放特效预览接口'); return; }
        if (typeof v3.previewVfx === 'function') {
          v3.previewVfx(ids, { durationSec: 3.2, position: row?.position });
          wb.toast?.('✨ 正在预览占位特效（3.2s 后恢复初始状态）');
          return;
        }
        const data = getData();
        if (!data) return;
        clearTimeout(avdPreviewTimer);
        const list = Array.isArray(data.cutscenes) ? data.cutscenes : (data.cutscenes = []);
        const stamp = `${Date.now()}`;
        const tmpId = `avd_tmp_preview_${stamp}`.replace(/[^A-Za-z0-9_]/g, '');
        const dur = 3.2;
        const tmpCs = {
          id: tmpId, name: '临时特效预览', duration: dur, skippable: true, once: false,
          tracks: [
            ...ids.map(targetId => ({ type: 'vfx', targetId, t: 0, endT: dur - 0.2, action: 'start' })),
            { type: 'subtitle', t: 0, endT: dur - 0.2, speaker: '特效占位预览', text: String(row?.visualIntent || row?.title || '').slice(0, 60) },
          ],
        };
        list.push(tmpCs);
        try { v3.playCutscene(tmpId, { previewOnly: true, force: true }); }
        finally { const i = list.indexOf(tmpCs); if (i >= 0) list.splice(i, 1); }
        // Deterministically switch the previewed emitters back off even on unpatched snapshot code.
        avdPreviewTimer = setTimeout(() => {
          try {
            const curData = getData();
            const curList = Array.isArray(curData?.cutscenes) ? curData.cutscenes : null;
            const activeState = v3.getCutsceneState?.();
            if (activeState?.id === tmpId) v3.stopCutscene?.();
            if (curList && (!v3.getCutsceneState?.()?.active || v3.getCutsceneState?.()?.id === tmpId)) {
              const offId = `${tmpId}_off`;
              const offCs = { id: offId, name: '特效预览收尾', duration: 0.06, tracks: ids.map(targetId => ({ type: 'vfx', targetId, t: 0, endT: 0.01, action: 'stop' })) };
              curList.push(offCs);
              try {
                if (v3.playCutscene(offId, { previewOnly: true, force: true })) v3.stepCutscene?.(0.06);
                if (v3.getCutsceneState?.()?.id === offId) v3.stopCutscene?.();
              } finally {
                const k = curList.indexOf(offCs);
                if (k >= 0) curList.splice(k, 1);
              }
            }
          } catch (_) {}
        }, dur * 1000);
        wb.toast?.('✨ 正在预览占位特效（3.2s 后自动关闭并恢复）');
      });
    }

    function syncAvdActiveNode() {
      const rootEl = $('avdRoot');
      if (!rootEl) return;
      const activeNodeId = get3d()?.getStorySnapshot?.()?.activeNodeId || null;
      rootEl.querySelectorAll('[data-avd-node-id]').forEach(card => {
        card.classList.toggle('is-active-node', Boolean(activeNodeId) && card.dataset.avdNodeId === activeNodeId);
      });
    }

    function renderArtVfxTable() {
      const rootEl = ensureAvdDom();
      if (!rootEl) return;
      const data = getData();
      const AV = window.WorkbenchArtVfxDirector;
      const listEl = $('avdReqList');
      if (!data) {
        $('avdSummary').innerHTML = '<span class="wb-hint">打开地图后自动汇总美术 / 特效需求与视觉表现完整度。</span>';
        listEl.innerHTML = '';
        lastAvdSignature = '';
        return;
      }
      if (!AV?.analyzeArtVfxCompleteness) {
        $('avdSummary').innerHTML = '<span class="wb-hint">当前 core.js 尚未挂载 WorkbenchArtVfxDirector（请将 lib/art-vfx-orchestration.js 追加到 lib/core.js 末尾）。</span>';
        return;
      }
      const rev = wb.state?.revision ?? 0;
      const sig = `${wb.state?.key || ''}|${rev}|${avdFilterStatus}|${avdFilterCategory}|${data.__avdStamp || ''}`;
      // Cheap signature check avoids rebuilding DOM on repeated 300ms ticks with unchanged map.
      if (sig === lastAvdSignature && listEl.children.length) { syncAvdActiveNode(); return; }
      lastAvdSignature = sig;

      let analysis;
      try { analysis = AV.analyzeArtVfxCompleteness(data, {}); }
      catch (err) {
        listEl.innerHTML = `<div class="avd-error">需求表分析失败：${esc(err?.message || err)}</div>`;
        return;
      }
      avdRowsCache = analysis.requirementTable || [];
      const s = analysis.summary || {};
      const b = analysis.budget || {};
      const pct = Math.round((analysis.completenessScore || 0) * 100);
      const scoreCls = analysis.missingItems?.length ? 'avd-score-warn' : 'avd-score-ok';
      $('avdHeadBadge').textContent = `${pct}% · 缺 ${s.missingCount || 0}`;
      $('avdSummary').innerHTML = `
        <div class="avd-score-row">
          <span class="avd-score ${scoreCls}">视觉完整度 ${pct}%</span>
          <span class="avd-chip avd-chip-bound">已绑定 ${s.boundCount || 0}</span>
          <span class="avd-chip avd-chip-missing">待补齐 ${s.missingCount || 0}</span>
          <span class="avd-chip avd-chip-quiet">安静豁免 ${s.quietExemptCount || 0}</span>
        </div>
        <div class="avd-budget-row ${b.ok ? 'is-ok' : 'is-over'}">
          预算占用：美术 ${b.artCount || 0}/${b.maxArtItems || 180} · 特效 ${b.vfxCount || 0}/${b.maxVfxItems || 80} · 粒子估算 ${b.totalParticlesEstimate || 0}/${b.maxTotalParticles || 2400} · 散布 ${b.scatterInstances || 0}/${b.maxScatterInstances || 1600} ${b.ok ? '✓' : '⚠ 超限'}
          ${(s.decorOnlyUnboundCount || 0) ? `<span class="avd-unbound-warn" title="存在未被任何 set_vfx 或演出 vfx 轨道引用的粒子发射器">· 未绑定装饰粒子 ${s.decorOnlyUnboundCount}</span>` : ''}
        </div>`;
      rootEl.dataset.avdScore = String(analysis.completenessScore || 0);
      rootEl.dataset.avdMissingCount = String(s.missingCount || 0);
      rootEl.dataset.avdBoundCount = String(s.boundCount || 0);

      const filtered = avdRowsCache.filter(r =>
        (avdFilterStatus === 'all' || r.status === avdFilterStatus) &&
        (avdFilterCategory === 'all' || r.category === avdFilterCategory)
      );
      listEl.dataset.avdTotalRows = String(avdRowsCache.length);
      listEl.dataset.avdVisibleRows = String(filtered.length);
      listEl.dataset.avdRenderSig = sig;
      if (!filtered.length) {
        listEl.innerHTML = `<div class="wb-hint">${s.missingCount ? '当前筛选条件下无条目。' : (avdFilterStatus === 'missing_feedback' ? '没有待补齐的重要事件视觉反馈，安静段落已豁免。' : '暂无符合筛选条件的需求条目。')}</div>`;
        syncAvdActiveNode();
        return;
      }
      listEl.innerHTML = filtered.slice(0, 120).map(r => {
        const st = AVD_STATUS_META[r.status] || AVD_STATUS_META.missing_feedback;
        const pos = Array.isArray(r.position) ? r.position : [];
        const posText = pos.length ? `(${pos[0]}, ${pos[1]}${pos[2] !== undefined ? `, y=${pos[2]}` : ''})` : '未指定坐标';
        const dur = r.durationSec ? `${r.durationSec.value}s${r.durationSec.estimated ? '<span class="avd-est" title="估计值：动态事件驱动时长">（估计值）</span>' : ''}` : '—';
        const ph = r.placeholder || { present: false, kindLabels: [] };
        const phText = ph.kindLabels?.length ? ph.kindLabels.join('、') : '当前无占位效果';
        const fa = r.formalAssetNeed || {};
        const csId = ph.cutsceneIds?.[0] || '';
        const vfxIds = (ph.vfxIds || []).join(',');
        const showVfxPreview = ph.vfxIds?.length > 0 && (r.boundByEvent || ph.vfxIds.some(id => (data.vfx || []).some(v => v.id === id && !v.cutsceneOnly)));
        return `<div class="avd-card avd-card-${esc(r.status)}" data-avd-row="${esc(r.id)}" data-avd-status="${esc(r.status)}" data-avd-cat="${esc(r.category)}" data-avd-node-id="${esc(r.storyNodeId || '')}">
          <div class="avd-card-head">
            <span class="avd-badge ${st.cls}">${st.text}</span>
            <span class="avd-cat-pill">${esc(AVD_CAT_LABELS[r.category] || r.category)}</span>
            <strong class="avd-card-title">${esc(r.title)}</strong>
          </div>
          <div class="avd-kv"><b>剧情节点：</b>${r.storyNodeTitle ? `${esc(r.storyNodeTitle)}${r.storyNodeId ? `（${esc(r.storyNodeId)}）` : ''}` : '（全局 / 未归属单一节点）'}</div>
          <div class="avd-kv"><b>位置：</b>${esc(posText)} · <b>持续：</b><span title="${esc(r.durationSec?.note || '')}">${dur}</span></div>
          <div class="avd-kv"><b>触发条件：</b>${esc(r.triggerCondition?.description || '—')}</div>
          <div class="avd-kv"><b>视觉意图：</b>${esc(r.visualIntent || '')}</div>
          <div class="avd-kv"><b>当前占位：</b>${esc(phText)}${ph.cutsceneIds?.length ? ` <code class="avd-id">[演出 ${esc(ph.cutsceneIds.join(', '))}]</code>` : ''}</div>
          <div class="avd-kv avd-asset"><b>正式资产替换：</b>${fa.needed ? `<span class="avd-prio avd-prio-${esc(fa.priority || 'medium')}">${esc(fa.priority || 'medium')}</span> <strong>${esc(fa.assetType || '')}</strong> — ${esc(fa.description || '')}` : `无需专属正式资产`}<div class="avd-note">${esc(fa.notes || '')}</div></div>
          <div class="avd-kv avd-bindline"><b>绑定状态：</b><span class="avd-bind-tag">${avdBindingLabel(r)}</span></div>
          <div class="avd-reason">${esc(r.reason || '')}</div>
          <div class="avd-btn-row">
            <button type="button" class="avd-btn-locate" data-avd-act="locate" data-avd-id="${esc(r.id)}">🎯 定位</button>
            ${csId ? `<button type="button" class="avd-btn-cs" data-avd-act="play-cutscene" data-cs-id="${esc(csId)}" data-avd-id="${esc(r.id)}">▶ 预览演出</button>` : ''}
            ${showVfxPreview ? `<button type="button" class="avd-btn-vfx" data-avd-act="preview-vfx" data-vfx-ids="${esc(vfxIds)}" data-avd-id="${esc(r.id)}">✨ 预览特效</button>` : ''}
          </div>
        </div>`;
      }).join('');
      syncAvdActiveNode();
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
    window.addEventListener('workbench:story-update', () => { renderStoryAndNextGenPanel(); sync3dControls(); syncAvdActiveNode(); });
    window.addEventListener('workbench:mode-changed', () => { lastAvdSignature = ''; });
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
