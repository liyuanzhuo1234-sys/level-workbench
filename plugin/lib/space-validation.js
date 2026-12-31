  function validateSpacePlanSemantics(data, opts = {}) {
    const errors = [];
    if (!data || typeof data !== 'object') return errors;
    const contract=data.meta?.designIntent?.spaceSemantics;
    if (data.meta?.allowOutdoorRooms === true && !opts.force && contract?.source!=='agent') return errors;
    const segments = resolveSpacePlanSegments(data);
    if(contract?.source==='agent' && Array.isArray(contract.segments)) {
      const bound=data.meta?.spacePlan?.segments || (Array.isArray(data.meta?.spacePlan)?data.meta.spacePlan:[]);
      const seen=new Set();
      for(const s of contract.segments){
        const mapped=Array.isArray(bound)?bound.filter(b=>b?.id===s?.id):[];
        if(!s?.label || !s.id || seen.has(s.id) || mapped.length!==1 || !normalizeSpaceSemanticsKind(s.semantics) ||
          normalizeSpaceSemanticsKind(mapped[0].semantics)!==normalizeSpaceSemanticsKind(s.semantics) ||
          (s.spaceId && mapped[0].spaceId!==s.spaceId))
          errors.push({code:'space-intent-mismatch',id:s?.id||'spacePlan',msg:'空间计划未按原语义逐段绑定 '+(s?.label||s?.id||'')});
        seen.add(s?.id);
      }
    }
    const rooms = data.rooms || [];
    const surfaces = data.terrain?.surfaces || [];
    const roomById = new Map(rooms.map(r => [r.id, r]));
    const surfaceById = new Map(surfaces.map(s => [s.id, s]));
    const S = root.WorkbenchSpatial;

    if (!segments.length) {
      // Fallback protection only for NEW explicit Design Intent space semantics declaring interior spaces:
      const hasSpaceSemanticsFlag = Boolean(data.meta?.designIntent?.spaceSemantics);
      if (hasSpaceSemanticsFlag && data.meta?.designIntent?.spaceSemantics?.hasExplicitInterior && !data.meta?.allowMissingInteriorRoom) {
        const indoorRooms = rooms.filter(r => r.spaceType === 'indoor' || (!r.spaceType && r.roofCoverage === 'covered'));
        if (!indoorRooms.length) {
          errors.push({ code: 'indoor-segment-missing-room', id: 'spacePlan', msg: '设计意图声明了明确的室内流程段（如神殿内殿/神殿内部），但地图中没有任何 spaceType:"indoor" 的 Room！室内段落不能被单一户外地形吞掉。请补建室内 Room（spaceType:"indoor", roofCoverage:"covered" + 屋顶几何 + doors[]），并在 meta.spacePlan.segments 绑定真实 spaceId。' });
        }
      }
      return errors;
    }

    const resolvedAnchors = [];
    for (let i = 0; i < segments.length; i++) {
      const s = segments[i];
      const label = s.label || s.name || s.id || `段 ${i + 1}`;
      const sem = normalizeSpaceSemanticsKind(s.semantics || s.spaceSemantics || s.kind || s.type);
      if (!sem) {
        errors.push({ code: 'space-segment-semantics-invalid', id: s.id || `segment_${i}`, msg: `空间段「${label}」(${s.id || i}) 的 semantics 非法（应为 outdoor_terrain 或 indoor_room，当前 ${s.semantics}）` });
        resolvedAnchors.push(null);
        continue;
      }
      const spaceId = s.spaceId || s.boundSpaceId || null;
      const terrainCandidates = surfaces.filter(x => x.walkable !== false).slice(0, 8).map(x => x.id);
      const roomCandidates = rooms.filter(r => r.spaceType === 'indoor').slice(0, 8).map(r => r.id);
      if (typeof spaceId !== 'string' || !spaceId.trim()) {
        errors.push({
          code: 'space-segment-unbound', id: s.id || `segment_${i}`,
          msg: `空间流程段「${label}」(${s.id || i}, ${sem}) 未绑定真实空间 ID（spaceId）。请在 meta.spacePlan.segments[] 中为该段写入实际存在的 ${sem === 'outdoor_terrain' ? 'terrain.surfaces[].id' : 'rooms[].id'}。当前可用${sem === 'outdoor_terrain' ? '地形面: ' + (terrainCandidates.join(', ') || '无') : '室内房间: ' + (roomCandidates.join(', ') || '无（请先建室内 Room）')}。`,
        });
        resolvedAnchors.push(null);
        continue;
      }
      const boundRoom = roomById.get(spaceId);
      const boundSurface = surfaceById.get(spaceId);
      if (!boundRoom && !boundSurface) {
        errors.push({ code: 'space-segment-id-unknown', id: s.id || spaceId, msg: `空间段「${label}」绑定的 spaceId "${spaceId}" 在地图中不存在（既不是 rooms[].id 也不是 terrain.surfaces[].id）。请填写真实空间 ID，不要编造 ID。` });
        resolvedAnchors.push(null);
        continue;
      }

      if (sem === 'outdoor_terrain') {
        if (boundRoom) {
          errors.push({
            code: 'space-outdoor-uses-room', id: s.id || spaceId,
            msg: `户外空间校验失败：户外流程段「${label}」绑定了 Room "${spaceId}"（名称 "${boundRoom.name || ''}"）。户外流程（森林/峡谷/山谷/河岸/荒野/露天遗迹等）必须使用自由地块 terrain.surfaces（walkable:true），不能用 Room 替代，也不得用无顶（roofCoverage:"open"）、隐藏墙（wallHeight:0）或开放边 Room 绕过。请将该区域改为 terrain.surfaces 并在 meta.spacePlan 中绑定其 surfaceId。`,
          });
        } else if (boundSurface.walkable === false) {
          errors.push({ code: 'space-outdoor-surface-unwalkable', id: s.id || spaceId, msg: `户外流程段「${label}」绑定的地形面 "${spaceId}" walkable=false，不可行走；请提供 walkable:true 的自由地块。` });
        }
      } else if (sem === 'indoor_room') {
        if (boundSurface) {
          errors.push({
            code: 'space-indoor-not-room', id: s.id || spaceId,
            msg: `室内空间校验失败：明确的室内段「${label}」绑定了地形面 "${spaceId}"，室内建筑空间被户外/自由地形吞掉了！必须为「${label}」建立真实室内 Room（spaceType:"indoor", roofCoverage:"covered", wallHeight>0 + objects[kind:"roof"] 屋顶 + 连通入口 doors[]），并在 meta.spacePlan 中绑定该 Room 的 id。`,
          });
        } else if (boundRoom) {
          if (boundRoom.spaceType !== 'indoor') {
            errors.push({ code: 'space-indoor-room-type', id: s.id || spaceId, msg: `室内流程段「${label}」绑定的 Room "${spaceId}" 的 spaceType 必须为 "indoor"（当前 "${boundRoom.spaceType || '未声明'}"），不能用 outdoor/semi_outdoor 房间冒充室内。` });
          }
          if (boundRoom.roofCoverage !== 'covered' && boundRoom.roofCoverage !== 'partial') {
            errors.push({ code: 'space-indoor-room-roof', id: s.id || spaceId, msg: `室内流程段「${label}」绑定的 Room "${spaceId}" 的 roofCoverage 必须为 "covered"（当前 "${boundRoom.roofCoverage || '未声明'}"），室内空间必须封顶。` });
          }
          const floorH = (data.floors || []).find(f => f.id === boundRoom.floorId)?.height ?? 3.2;
          const wh = typeof resolveRoomWallHeight === 'function' ? resolveRoomWallHeight(boundRoom, floorH) : (boundRoom.wallHeight ?? floorH);
          if (!(wh > 0.5) || roomIsWallless(boundRoom)) {
            errors.push({ code: 'space-indoor-room-wallless', id: s.id || spaceId, msg: `室内流程段「${label}」的 Room "${spaceId}" 墙高为 ${wh} 或无实体围墙（wallless），属于绕过室内空间规则；请恢复实体围墙并用 doors[] 或局部开放边做接缝。` });
          } else if (Array.isArray(boundRoom.points) && boundRoom.points.length >= 3) {
            const openSet = new Set(roomOpenEdgeList(boundRoom));
            for (const ov of boundRoom.edgeOverrides || []) {
              if (ov && ov.type === 'open') openSet.add(ov.edgeIndex);
              else if (ov && ov.type === 'wall') openSet.delete(ov.edgeIndex);
            }
            if (openSet.size >= boundRoom.points.length) {
              errors.push({ code: 'space-indoor-room-all-open', id: s.id || spaceId, msg: `室内流程段「${label}」的 Room "${spaceId}" 所有边都是开放边，等同于露天场地；请保留实体墙，仅在出入口开门洞(doors)或局部开放边。` });
            }
          }
          const cover = resolveRoomCover(data, boundRoom);
          if (cover.ratio < 0.45) {
            errors.push({ code: 'space-indoor-room-noroof', id: s.id || spaceId, msg: `室内流程段「${label}」的 Room "${spaceId}" 声明了顶盖但实际屋顶/上层楼板覆盖率仅 ${Math.round(cover.ratio * 100)}%（需 >=45%，建议 >=60% 全盖）。请添加 objects[{ kind:"roof", baseHeight, points }]。` });
          }
        }
      }

      const anchor = representativePointForSpace(data, spaceId);
      if (!anchor) {
        errors.push({ code: 'space-segment-no-walkable-ground', id: s.id || spaceId, msg: `空间段「${label}」绑定的空间 "${spaceId}" 内找不到可行走落点（可能几何重叠过窄、不在地面或位置错误）。` });
      }
      resolvedAnchors.push(anchor);
    }

    // Seam reachability between consecutive flow segments (both indoor->outdoor and outdoor->indoor and same-kind boundaries).
    const pairs = [];
    for (let i = 0; i < segments.length - 1; i++) {
      if (segments[i].spaceId && segments[i + 1].spaceId) pairs.push([i, i + 1]);
    }
    for (let i = 0; i < segments.length; i++) {
      const nxt = segments[i]?.next || segments[i]?.nextSegmentId;
      if (!nxt) continue;
      const j = segments.findIndex(x => x.id === nxt);
      if (j >= 0 && segments[i].spaceId && segments[j].spaceId && !pairs.some(p => p[0] === i && p[1] === j)) pairs.push([i, j]);
    }
    if (S?.findUnifiedMultiLayerNavPath) {
      const ovInit = initialDoorAndObjectOverrides(data);
      const ovOpen = potentialOpenOverrides(data);
      for (const [ia, ib] of pairs) {
        const A = resolvedAnchors[ia], B = resolvedAnchors[ib];
        if (!A || !B) continue;
        if (segments[ia].spaceId === segments[ib].spaceId) continue;
        const fromP = { x: A.x, z: A.z, y: A.y, ...(A.floorId ? { floorId: A.floorId } : {}) };
        const toP = { x: B.x, z: B.z, y: B.y, ...(B.floorId ? { floorId: B.floorId } : {}) };
        let ok = Boolean(S.findUnifiedMultiLayerNavPath(data, fromP, toP, { overrides: ovInit, forNpc: true }));
        if (!ok) ok = Boolean(S.findUnifiedMultiLayerNavPath(data, fromP, toP, { overrides: ovOpen, forNpc: true }));
        if (!ok) ok = Boolean(S.findUnifiedMultiLayerNavPath(data, fromP, toP, { overrides: ovOpen, gridStep: 0.95, forNpc: true }));
        if (!ok) {
          const isCross = (segments[ia].semantics !== segments[ib].semantics) || (normalizeSpaceSemanticsKind(segments[ia].semantics) !== normalizeSpaceSemanticsKind(segments[ib].semantics));
          errors.push({
            code: isCross ? 'space-seam-indoor-outdoor-unreachable' : 'space-seam-unreachable',
            id: `${segments[ia].spaceId}->${segments[ib].spaceId}`,
            msg: `空间接缝不可达：「${segments[ia].label || segments[ia].spaceId}」(${segments[ia].spaceId}) →「${segments[ib].label || segments[ib].spaceId}」(${segments[ib].spaceId}) 之间在考虑墙体/门/地形碰撞的多层寻路下不连通！修复要求：${isCross ? '室内外交界必须在 Room 外墙上开 doors[]（门中点精确落在房间边线上、floorId 匹配），室外 terrain.surfaces 延伸至门槛外（门口外侧 1m 内有可行走地面），两侧地面高差 ≤0.45m（或设过渡缓坡），不能隔着实墙或悬空断崖。' : '相邻空间之间需有门洞/开放边/连通地形面或楼梯坡道衔接。'}修好后重新 validate_and_analyze 验证接缝可达。`,
          });
        }
      }
    }
    return errors;
  }

  // Non-blocking warnings for legacy maps that look like outdoor flow built from Rooms.
