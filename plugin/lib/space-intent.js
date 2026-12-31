  function parseSpaceSemanticsForBrief(brief, semanticClassification = null) {
    const original = String(brief || '');
    const excluded = [];
    const text = original.replace(/(?:不要|不需要|不用|不含|排除|避开|取消|去掉|禁止|没有|勿加|不做|不建|不经过|不设置|不包括|无需|\b(?:no|without|avoid|exclude)\b)[^。；，,;.!！？?\n]*?(?=但|改为|换成|而是|只要|保留|改成|改用|改做|[。；，,;.!！？?\n]|$)/gi, clause=>{
      excluded.push(clause);return ' ';
    });
    const supplied = semanticClassification?.spaceSegments ?? semanticClassification?.spacePlan?.segments;
    const agentPlan = Array.isArray(supplied);
    const scText = semanticClassification && typeof semanticClassification === 'object'
      ? [...(semanticClassification.focusAreas || []), ...(semanticClassification.coreMechanics || [])].join(' ')
      : '';
    const patterns = [
      { re:/花园庭院|露天庭院|庭院花园|花园|庭院|雪山山脊|山脊|雪山|露天矿井|露天矿场|露天矿坑|garden courtyard|snowy ridge/gi,sem:'outdoor_terrain',label:m=>m,slug:'landscape' },
      { re:/地下矿井|矿井|矿洞|矿道|井下巷道|mine shaft|underground mine/gi,sem:'indoor_room',label:m=>m,slug:'mine' },
      { re: /露天遗迹|露天神殿|露天废墟/g, sem: 'outdoor_terrain', label: m => m, slug: 'open_ruins' },
      { re: /森林|密林|树林|林地/g, sem: 'outdoor_terrain', label: m => m, slug: 'forest', canonical: 'forest' },
      { re: /峡谷|裂谷|山谷|河谷|溪谷/g, sem: 'outdoor_terrain', label: m => m, slug: 'canyon', canonical: m => /山谷/.test(m) ? 'valley' : 'canyon' },
      { re: /河岸|河畔|溪流/g, sem: 'outdoor_terrain', label: m => m, slug: 'riverbank', canonical: 'riverbank' },
      { re: /荒野|荒原|旷野/g, sem: 'outdoor_terrain', label: m => m, slug: 'wilderness', canonical: 'wilderness' },
      { re: /村庄|村落/g, sem: 'outdoor_terrain', label: m => m, slug: 'village', canonical: 'village' },
      { re: /内殿/g, sem: 'indoor_room', label: m => m, slug: 'sanctum', canonical: 'sanctum' },
      { re: /神殿内部|神庙内部|圣殿内部|寺庙内部|城堡内部|古堡内部/g, sem: 'indoor_room', label: m => m, slug: 'temple_interior', canonical: 'temple_interior' },
      { re: /主殿|正殿|大殿|地下大厅|地下室|地宫|地牢|封闭神殿|室内大厅/g, sem: 'indoor_room', label: m => m, slug: 'hall_interior', canonical: 'hall_interior' },
      { re: /进入[^，。、；\s]{0,8}?(?:神殿|神庙|圣殿|古堡|城堡)(?:内殿|内部|主殿|大殿)?/g, sem: 'indoor_room', label: m => {
        const inner = m.replace(/^进入/, '');
        if (inner.endsWith('内殿')) return inner;
        if (/(内部|主殿|大殿)$/.test(inner)) return inner;
        return inner + '内部';
      }, slug: 'temple_interior', canonical: 'temple_interior', skipOverlap: true },
      { re: /\b(?:forest|woods|canyon|gorge|valley|wilderness|riverbank|sanctum|inner sanctum|temple interior)\b/gi, sem: m => /sanctum|interior/i.test(m) ? 'indoor_room' : 'outdoor_terrain', label: m => m, slug: 'zone_en' },
    ];

    const hits = [];
    for (const p of patterns) {
      p.re.lastIndex = 0;
      let m;
      while ((m = p.re.exec(text)) !== null) {
        const sem = typeof p.sem === 'function' ? p.sem(m[0]) : p.sem;
        // Outdoor override: "露天神殿" / "露天遗迹" must never be classified indoor.
        if (sem === 'indoor_room') {
          const before = text.slice(Math.max(0, m.index - 3), m.index);
          if (/露天\s*$/.test(before)) continue;
        }
        const label = typeof p.label === 'function' ? p.label(m[0]) : p.label;
        const canonical = typeof p.canonical === 'function' ? p.canonical(m[0]) : (p.canonical || m[0]);
        hits.push({ start: m.index, end: m.index + m[0].length, sem, label, slug: p.slug, canonical, prio: p.skipOverlap ? 1 : 2 });
      }
    }
    hits.sort((a, b) => a.start - b.start || b.prio - a.prio || b.end - b.start - (a.end - a.start));

    const ordered = [];
    for (const h of hits) {
      if (ordered.some(o => !(h.end <= o.start || h.start >= o.end) && o.prio >= h.prio)) continue;
      // Avoid merging overlapping text of lower priority later
      if (ordered.some(o => !(h.end <= o.start || h.start >= o.end))) continue;
      ordered.push(h);
    }
    ordered.sort((a, b) => a.start - b.start);

    const segments = [];
    for (const h of ordered) {
      const last = segments[segments.length - 1];
      if (last && last._canonical === h.canonical) {
        last.matchedKeywords.push(h.label);
        continue;
      }
      const idx = segments.length + 1;
      segments.push({
        id: `seg_${idx}_${h.slug}`,
        label: h.label,
        semantics: h.sem,
        expectedSpace: h.sem === 'outdoor_terrain' ? 'terrain_surface' : 'room',
        spaceTypeHint: h.sem === 'outdoor_terrain' ? 'terrain.surfaces' : 'rooms(spaceType:"indoor", roofCoverage:"covered")',
        spaceId: null,
        matchedKeywords: [h.label],
        _canonical: h.canonical,
      });
    }

    // Semantic classification focusAreas can reinforce explicit temple interior when brief phrasing was implicit
    if (!segments.some(s => s.semantics === 'indoor_room') && /(inner[-_ ]?sanctum|temple[-_ ]?interior|神殿内部|神殿内殿)/i.test(scText)) {
      segments.push({
        id: `seg_${segments.length + 1}_sanctum`, label: '神殿内殿', semantics: 'indoor_room',
        expectedSpace: 'room', spaceTypeHint: 'rooms(spaceType:"indoor", roofCoverage:"covered")',
        spaceId: null, matchedKeywords: ['focusAreas'],
      });
    }
    segments.forEach(s => { delete s._canonical; });

    if (agentPlan) {
      segments.length=0;
      for(const [idx,s] of supplied.entries()){
        const label=String(s?.label || s?.name || '').trim();
        if(label && excluded.some(chunk=>chunk.includes(label)) && !text.includes(label)) continue;
        const semantics=normalizeSpaceSemanticsKind(s?.semantics || s?.kind);
        segments.push({id:s?.id || 'segment_'+(idx+1), label, semantics:semantics||'invalid',
          expectedSpace:semantics==='outdoor_terrain'?'terrain_surface':'room',
          spaceId:s?.spaceId||null, rationale:String(s?.rationale||'')});
      }
    }
    const hasOutdoor = segments.some(s => s.semantics === 'outdoor_terrain');
    const hasIndoor = segments.some(s => s.semantics === 'indoor_room');
    const isDiabloLike = /(暗黑|黑暗奇幻|dark[- ]?fantasy|diablo|arpg|slate|圣殿|神殿|峡谷)/i.test(text);
    return {
      version: 2, source:agentPlan?'agent':'suggestion', excluded,
      indoorOutdoorMix: hasOutdoor && hasIndoor,
      hasOutdoorFlow: hasOutdoor,
      hasExplicitInterior: hasIndoor,
      outdoorSemantics: hasOutdoor || (isDiabloLike && !agentPlan && !excluded.length) ? 'free_terrain' : null,
      segments,
      hardRule: {
        outdoor: '户外流程段（森林/山谷/峡谷/河岸/荒野/露天遗迹/道路与战斗区）必须使用自由地块 terrain.surfaces（walkable:true），严禁使用 Room（包括 spaceType:outdoor、无顶 roofCoverage:open、wallHeight:0 或隐藏墙 Room）替代。',
        indoor: '明确的建筑内部段（神殿内殿/神殿内部/主殿/地下室/地下大厅/封闭殿堂）必须使用真实 Room（spaceType:"indoor"，wallHeight>0，有完整围墙，roofCoverage:"covered" 且放置 objects[kind:"roof"] 或上层楼板，局部开口用 doors[]），严禁只用一块户外地形面吞掉室内段落，也不得用 spaceType:outdoor 房间冒充室内。',
        seam: '室内外交错时每一段都必须绑定真实空间 ID：在地图 meta.spacePlan.segments[] 写入 { id, label, semantics:"outdoor_terrain"|"indoor_room", spaceId }，使 spaceId 等于该段真实 terrain.surfaces[].id 或 rooms[].id；相邻段（尤其室内外接缝）之间必须物理连通（门中点贴在 Room 外墙边上，地形面延伸或衔接至门口，高差≤0.45m，或坡道/楼梯/桥梁连通）。',
        compatibility: '旧地图（未声明 meta.spacePlan 且 meta.designIntent.spaceSemantics 无 segments）不会触发新硬约束，也不会被自动重构；不设 meta.allowOutdoorRooms 时不得通过无顶 Room 绕过。',
      },
      guidance: (agentPlan?'按 Agent 语义计划核对真实空间。':'以下仅为候选。请按原文语境、否定和过渡关系判断空间，用 semanticClassification.spaceSegments 提交实际计划。') + (segments.length
        ? `识别到 ${segments.length} 个流程空间段：${segments.map(s => `${s.label}→${s.semantics === 'outdoor_terrain' ? '自由地块 terrain.surfaces' : '室内 Room'}`).join('，')}。建图时同步填写 meta.spacePlan.segments 绑定每段真实 spaceId，并保证接缝可达；validate_and_analyze 会做双向硬校验（户外禁 Room、室内禁被地形吞掉、spaceId 必须真实存在、接缝寻路必须可达）。`
        : '按设计语义判定每段室内外属性：自然户外使用 terrain.surfaces，明确建筑内部使用 Room，并在 meta.spacePlan.segments 中绑定真实空间 ID。'),
    };
  }
