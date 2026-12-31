/* Generic level workbench. Reads AI_MAP_SPEC v1 maps; no per-hall renderer. */
(() => {
  'use strict';

  const desktop = window.WorkbenchDesktop || null;
  const builtinMaps = window.WORKBENCH_MAPS || {};
  const maps = desktop ? {} : builtinMaps;
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = value => Number(value).toFixed(1).replace(/\.0$/, '');
  const point = value => Array.isArray(value) && value.length >= 2 ? [Number(value[0]), Number(value[1])] : null;
  const centerOf = entity => {
    if (Array.isArray(entity.center)) return point(entity.center);
    const points = entity.points || [];
    if (!points.length) return [0, 0];
    return [points.reduce((sum, p) => sum + p[0], 0) / points.length, points.reduce((sum, p) => sum + p[1], 0) / points.length];
  };
  const bboxOf = entity => {
    const points = entity.points || (entity.center ? [entity.center] : []);
    if (!points.length) return null;
    const xs = points.map(p => p[0]), zs = points.map(p => p[1]);
    return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
  };
  const areaOf = points => Math.abs(points.reduce((sum, p, index) => {
    const q = points[(index + 1) % points.length];
    return sum + p[0] * q[1] - q[0] * p[1];
  }, 0) / 2);
  const routeLength = points => points.slice(1).reduce((sum, p, index) => sum + Math.hypot(p[0] - points[index][0], p[1] - points[index][1]), 0);
  const unique = list => [...new Set(list)];

  const DEFAULT_LAYERS = {
    grid: true, rooms: true, objects: true, water: true, stairs: true,
    doors: true, routes: true, enemies: true, labels: true, notes: true,
    issues: true, clearance: false, heat: false, exits: false,
    proximity: true, links: false, states: false, reachability: false,
  };
  const state = {
    key: null,
    data: null,
    revision: 0,
    validation: null,
    floor: 'all',
    floors: null,
    mode: '2d',
    selected: null,
    view: { x: 0, y: 0, w: 100, h: 100 },
    fitWidth: 100,
    drag: null,
    layers: { ...DEFAULT_LAYERS },
    exitOff: new Set(),
    style: 'schema',
    compare: null,
    tool: null,
    placeKind: null,
    linkSourceId: null,
    patrolEnemyId: null,
    measure: { points: [], hover: null, done: false, closed: false },
    notes: null,
    statsSort: { key: 'area', dir: -1 },
    overrides: {},
    pacingOcclusion: true,
    undoStack: [],
    redoStack: [],
    desktopWatch: true,
    desktopRecent: [],
    desktopFiles: new Map(),
  };

  // Layers that compute or overlay review analysis (listed apart from the plain drawing layers).
  const ANALYSIS_LAYERS = new Set(['issues', 'clearance', 'heat', 'exits', 'proximity', 'links', 'states', 'reachability']);
  const LAYERS = [
    ['grid', '网格'], ['rooms', '房间'], ['objects', '物件'], ['water', '水面'], ['stairs', '楼梯'],
    ['doors', '门窗'], ['routes', '路线'], ['enemies', '敌人'], ['labels', '名称'], ['notes', '备注钉'],
    ['issues', '问题标记'], ['clearance', '通行宽度'], ['heat', '压力热力'], ['exits', '撤离距离'],
    ['proximity', '邻近连线'], ['links', '机关连线'], ['states', '机关状态'], ['reachability', '能力可达'],
  ];
  const validate = data => window.WorkbenchValidate.validate(data);
  let view3d = null;
  const playerRadius = () => (Number(state.data?.meta?.player?.radius) > 0 ? Number(state.data.meta.player.radius) : 0);
  const playerHeight = () => (Number(state.data?.meta?.player?.height) > 0 ? Number(state.data.meta.player.height) : 0);
  // Objects and doors as they stand in the previewed state (objects[].states, doors[].initial).
  const currentOf = object => window.WorkbenchGeometry.resolveObject(object, state.overrides, state.data);
  const doorState = door => state.overrides[door.id] ?? door.initial ?? 'open';
  // Objects that block walking: not ones that can change state, not ones hung above head height.
  const blocksWalking = object => object.solid === true && !(Array.isArray(object.states) && object.states.length) &&
    !(playerHeight() > 0 && Number.isFinite(object.baseHeight) && object.baseHeight >= playerHeight());
  const issuesFor = id => {
    const result = state.validation || { errors: [], warnings: [] };
    return [...result.errors.map(item => ({ ...item, level: 'error' })), ...result.warnings.map(item => ({ ...item, level: 'warn' }))]
      .filter(item => item.id === id);
  };

  function toast(message) {
    const element = $('toast');
    if (!element) return;
    element.textContent = message;
    element.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => element.classList.remove('show'), 1800);
  }

  function floorName(id) {
    const floor = (state.data?.floors || []).find(item => item.id === id);
    return floor ? floor.name : id || '未标注';
  }

  function entityGroups(data) {
    return {
      rooms: data.rooms || [],
      objects: data.objects || [],
      enemies: data.enemies || [],
      doors: data.doors || [],
      windows: data.windows || [],
      routes: data.routes || [],
      stairs: data.stairs || [],
      water: data.water || [],
      terrain: data.terrain?.surfaces || [],
    };
  }

  function allEntities(data) {
    const groups = entityGroups(data);
    return [
      ...groups.rooms.map(e => ({ ...e, _type: 'room' })),
      ...groups.terrain.map(e => ({ ...e, _type: 'terrain' })),
      ...groups.objects.map(e => ({ ...e, _type: 'object' })),
      ...groups.enemies.map(e => ({ ...e, _type: 'enemy' })),
      ...groups.doors.map(e => ({ ...e, _type: 'door' })),
      ...groups.windows.map(e => ({ ...e, _type: 'window' })),
      ...groups.routes.map(e => ({ ...e, _type: 'route' })),
      ...groups.stairs.map(e => ({ ...e, _type: 'stairs' })),
      ...groups.water.map(e => ({ ...e, _type: 'water' })),
      ...(Array.isArray(data.links) ? data.links : []).map(e => ({ ...e, _type: 'link' })),
      ...(Array.isArray(data.events) ? data.events : []).map(e => ({ ...e, _type: 'event' })),
    ];
  }

  function indexData(data) {
    const index = new Map();
    for (const entity of allEntities(data)) index.set(entity.id, entity);
    return index;
  }

  function parseFloorSpec(spec) {
    if (!spec || spec === 'all') return null;
    if (Array.isArray(spec)) return spec.filter(Boolean);
    return String(spec).split(',').map(s => s.trim()).filter(Boolean);
  }

  function isAllFloors() {
    return !Array.isArray(state.floors) || !state.floors.length;
  }

  function selectedFloorIds() {
    const all = (state.data?.floors || []).map(f => f.id);
    return isAllFloors() ? all : state.floors.filter(id => all.includes(id));
  }

  function floorSelected(floorId) {
    if (isAllFloors()) return true;
    return state.floors.includes(floorId);
  }

  function setFloorSelection(spec) {
    const allIds = (state.data?.floors || []).map(f => f.id);
    const parsed = parseFloorSpec(spec);
    if (!parsed || !parsed.length) {
      state.floors = null;
      state.floor = 'all';
      return;
    }
    const valid = unique(parsed.filter(id => !allIds.length || allIds.includes(id)));
    if (!valid.length || (allIds.length > 0 && valid.length >= allIds.length)) {
      state.floors = null;
      state.floor = 'all';
      return;
    }
    const order = new Map(allIds.map((id, i) => [id, i]));
    valid.sort((a, b) => (order.get(a) ?? 999) - (order.get(b) ?? 999));
    state.floors = valid;
    state.floor = valid.join(',');
  }

  function toggleFloorSelection(floorId, { exclusive = false } = {}) {
    if (!floorId || floorId === 'all') {
      setFloorSelection('all');
      return;
    }
    if (exclusive || isAllFloors()) {
      setFloorSelection([floorId]);
      return;
    }
    const cur = new Set(state.floors);
    if (cur.has(floorId)) cur.delete(floorId);
    else cur.add(floorId);
    setFloorSelection([...cur]);
  }

  function floorMatches(entity) {
    if (isAllFloors()) return true;
    if (entity._type === 'terrain') return !entity.floorId || floorSelected(entity.floorId);
    if (entity.fromFloorId && entity.toFloorId) return floorSelected(entity.fromFloorId) || floorSelected(entity.toFloorId);
    if (entity.kind === 'wall') return floorSelected(currentOf(entity).floorId ?? entity.floorId);
    return floorSelected(entity.floorId);
  }

  function visibleRouteSections(route) {
    const points = route.points || [];
    if (points.length < 2) return [];
    if (isAllFloors()) return [points];
    if (!points.some(point => Number.isFinite(point[2]))) return floorMatches(route) ? [points] : [];
    const floors = state.data.floors || [];
    const selectedElevs = selectedFloorIds()
      .map(id => floors.find(f => f.id === id)?.elevation)
      .filter(Number.isFinite);
    const base = floors.find(floor => floor.id === route.floorId)?.elevation;
    const onFloor = point => selectedElevs.some(elev => Math.abs((point[2] ?? base) - elev) < .1);
    const sections = [];
    let current;
    for (let i = 1; i < points.length; i++) {
      const prev = points[i - 1], point = points[i];
      if (!onFloor(prev) && !onFloor(point)) {
        current = undefined;
        continue;
      }
      if (!current) {
        current = [prev];
        sections.push(current);
      }
      current.push(point);
    }
    return sections;
  }

  function boundsOf(data, floorId = 'all') {
    const floorSet = parseFloorSpec(floorId);
    if (floorSet && floorSet.length) {
      const points = [];
      for (const entity of allEntities(data)) {
        const onFloor = floorSet.includes(entity.floorId) || ((entity._type === 'stairs' || (entity.fromFloorId && entity.toFloorId)) && (floorSet.includes(entity.fromFloorId) || floorSet.includes(entity.toFloorId)));
        if (!onFloor) continue;
        if (entity.points) points.push(...entity.points);
        if (entity.center) points.push(entity.center);
      }
      if (points.length) {
        return {
          minX: Math.min(...points.map(p => p[0])) - 1,
          minZ: Math.min(...points.map(p => p[1])) - 1,
          maxX: Math.max(...points.map(p => p[0])) + 1,
          maxZ: Math.max(...points.map(p => p[1])) + 1,
        };
      }
    }
    const meta = data.meta?.bounds;
    if (meta && ['minX', 'minZ', 'maxX', 'maxZ'].every(key => Number.isFinite(meta[key])) && meta.maxX > meta.minX && meta.maxZ > meta.minZ) {
      return { ...meta };
    }
    const points = [];
    for (const entity of allEntities(data)) {
      if (entity.points) points.push(...entity.points);
      if (entity.center) points.push(entity.center);
    }
    if (!points.length) return { minX: 0, minZ: 0, maxX: 100, maxZ: 100 };
    return {
      minX: Math.min(...points.map(p => p[0])) - 1,
      minZ: Math.min(...points.map(p => p[1])) - 1,
      maxX: Math.max(...points.map(p => p[0])) + 1,
      maxZ: Math.max(...points.map(p => p[1])) + 1,
    };
  }

  function fit() {
    const b = boundsOf(state.data, state.floor);
    const w = Math.max(1, b.maxX - b.minX);
    const h = Math.max(1, b.maxZ - b.minZ);
    state.fitWidth = w;
    state.view = { x: b.minX - w * 0.04, y: -b.maxZ - h * 0.04, w: w * 1.08, h: h * 1.08 };
    applyView();
  }

  function applyView() {
    if (!state.data) return;
    const svg = $('map');
    svg.setAttribute('viewBox', `${state.view.x} ${state.view.y} ${state.view.w} ${state.view.h}`);
    const pct = Math.round((state.fitWidth / state.view.w) * 100);
    $('zoomLabel').textContent = state.mode === '3d' ? '' : `${Math.max(1, pct)}%`;
    render();
    paintScale();
  }

  // Scale bar: a round number of metres drawn at its true on-screen length.
  function paintScale() {
    const bar = $('scaleBar'), svg = $('map');
    if (!bar) return;
    const pxPerMetre = Math.min((svg.clientWidth || 0) / Math.max(1, state.view.w), (svg.clientHeight || 0) / Math.max(1, state.view.h));
    if (!state.data || !(pxPerMetre > 0)) { bar.hidden = true; return; }
    const raw = 110 / pxPerMetre;
    const pow = 10 ** Math.floor(Math.log10(raw));
    const metres = [5, 2, 1].map(step => step * pow).find(value => value <= raw) || pow;
    bar.hidden = false;
    bar.style.width = `${(metres * pxPerMetre).toFixed(1)}px`;
    bar.lastElementChild.textContent = `${num(metres)} m`;
  }

  /* Move the 2D view to state.view with a short ease instead of a jump. The map is drawn
     once for the destination (labels sized for it); only the viewBox is tweened. */
  let viewTween = 0;
  function glideFrom(from) {
    applyView();
    cancelAnimationFrame(viewTween);
    const to = { ...state.view }, svg = $('map');
    const still = ['x', 'y', 'w', 'h'].every(key => Math.abs(from[key] - to[key]) < 1e-6);
    if (still || state.mode === '3d' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const start = performance.now(), duration = 280;
    const frame = now => {
      const t = Math.min(1, (now - start) / duration), k = 1 - (1 - t) ** 3;
      const same = ['x', 'y', 'w', 'h'].every(key => state.view[key] === to[key]);
      if (!same) return;                       // the user panned or zoomed meanwhile
      const at = key => from[key] + (to[key] - from[key]) * k;
      svg.setAttribute('viewBox', `${at('x')} ${at('y')} ${at('w')} ${at('h')}`);
      if (t < 1) viewTween = requestAnimationFrame(frame);
    };
    svg.setAttribute('viewBox', `${from.x} ${from.y} ${from.w} ${from.h}`);
    viewTween = requestAnimationFrame(frame);
  }

  function zoomAt(factor, clientX, clientY) {
    const svg = $('map');
    const rect = svg.getBoundingClientRect();
    const px = state.view.x + ((clientX - rect.left) / Math.max(1, rect.width)) * state.view.w;
    const py = state.view.y + ((clientY - rect.top) / Math.max(1, rect.height)) * state.view.h;
    const nextW = Math.max(4, Math.min(600, state.view.w * factor));
    const scale = nextW / state.view.w;
    state.view = {
      x: px - (px - state.view.x) * scale,
      y: py - (py - state.view.y) * scale,
      w: nextW,
      h: state.view.h * scale,
    };
    applyView();
  }

  function svgPoint(points) {
    return points.map(([x, z]) => `${x},${-z}`).join(' ');
  }

  function labelPosition(entity) {
    if (Array.isArray(entity.label)) return [entity.label[0], -entity.label[1]];
    const center = centerOf(entity);
    return [center[0], -center[1]];
  }

  // Rough text width in font-size units: CJK glyphs are about one em, Latin/digits ~0.6.
  const textWidth = text => [...String(text)].reduce((sum, ch) => sum + (/[⺀-￯]/.test(ch) ? 1.02 : .62), 0);

  // Label level of detail: screen pixels per metre at the current zoom.
  const pixelsPerMetre = () => 14 / labelSize();
  const LOD = { sub: 3, enemy: 7, marker: 12, object: 16 };

  function labelSize() {
    const svg = $('map');
    const width = svg.clientWidth || 1000;
    const height = svg.clientHeight || 600;
    const scale = Math.min(width / Math.max(1, state.view.w), height / Math.max(1, state.view.h));
    return Math.max(0.12, 14 / Math.max(0.001, scale));
  }

  function renderDefs() {
    const routeColors = { main: '#a34f40', optional: '#b58a3c', exit: '#2d7c78', secret: '#7d5a8a' };
    const markers = Object.entries(routeColors).map(([kind, color]) => (
      `<marker id="arrow-${kind}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="3" markerHeight="3" orient="auto"><path d="M0 0L10 5L0 10Z" fill="${color}"/></marker>`
    )).join('');
    const arrow = (labelSize() * .45).toFixed(2);   // link arrowheads in plan metres, scaled with the labels
    return `<defs>
      <pattern id="grid" width="5" height="5" patternUnits="userSpaceOnUse"><path d="M5 0H0V5" fill="none" stroke="#d8cdb8" stroke-width=".04"/></pattern>
      <pattern id="water" width="2" height="2" patternUnits="userSpaceOnUse"><rect width="2" height="2" fill="#7fa9a2"/><path d="M0 .6Q.5 .35 1 .6T2 .6M0 1.5Q.5 1.25 1 1.5T2 1.5" fill="none" stroke="#d8e7dc" stroke-width=".07"/></pattern>
      ${markers}
      <marker id="arrow-stair" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10" fill="none" stroke="#3a332a" stroke-width="1.6"/></marker>
      <marker id="arrow-link" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="${arrow}" markerHeight="${arrow}" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0L10 5L0 10Z" fill="#6a4c93"/></marker>
    </defs>`;
  }

  function render() {
    const data = state.data;
    const svg = $('map');
    if (!data) {
      svg.innerHTML = '';
      $('empty').hidden = false;
      return;
    }
    const index = indexData(data);
    const b = boundsOf(data, state.floor);
    const routeColors = { main: '#a34f40', optional: '#b58a3c', exit: '#2d7c78', secret: '#7d5a8a' };
    let html = renderDefs();
    if (state.layers.grid) {
      html += `<g pointer-events="none"><rect x="${b.minX}" y="${-b.maxZ}" width="${b.maxX - b.minX}" height="${b.maxZ - b.minZ}" fill="url(#grid)" opacity=".55"/></g>`;
    }

    const plan = state.style === 'plan';
    svg.classList.toggle('plan', plan);
    // Render freeform 3D terrain surfaces & splines in 2D plan view
    if (state.layers.rooms && data.terrain?.surfaces?.length) {
      for (const s of data.terrain.surfaces) {
        if (!s) continue;
        const pts = Array.isArray(s.points) && s.points.length >= 3 ? s.points : null;
        if (!pts) continue;
        const fill = s.material?.color || s.color || '#7e9368';
        const dash = s.borderStyle === 'cliff' ? '0.6 0.4' : (s.borderStyle === 'railing' ? '0.35 0.35' : '');
        const op = s.kind === 'overhang' || s.kind === 'cave_ceiling' ? 0.25 : 0.72;
        const selCls = state.selected === s.id ? ' selected' : '';
        html += `<polygon class="wb-terrain wb-hit${selCls}" data-id="${esc(s.id)}" points="${svgPoint(pts)}" fill="${esc(fill)}" fill-opacity="${op}" stroke="#3f4638" stroke-width="0.16" ${dash ? `stroke-dasharray="${dash}"` : ''}><title>${esc(s.name || s.id)} (${esc(s.kind || 'ground')})</title></polygon>`;
      }
      for (const sp of data.terrain.splines || []) {
        if (!Array.isArray(sp.points) || sp.points.length < 2) continue;
        const sampled = window.WorkbenchTerrain?.sampleCatmullRom ? window.WorkbenchTerrain.sampleCatmullRom(sp.points, 5, Boolean(sp.closed)) : sp.points;
        const col = sp.kind === 'river' ? '#4f8ea3' : (sp.kind === 'road' ? '#c2ab82' : '#7b746d');
        const w = Math.max(0.3, (Number(sp.width) || 3) * 0.45);
        html += `<polyline points="${svgPoint(sampled)}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" opacity="0.55" pointer-events="none"/>`;
      }
    }
    if (state.layers.rooms) {
      for (const room of data.rooms || []) {
        if (!floorMatches(room) || !room.points?.length) continue;
        const fill = plan ? tint(room.color || '#e7dcc5', .6) : room.color || '#e7dcc5';
        html += `<polygon class="wb-room wb-hit" data-id="${esc(room.id)}" points="${svgPoint(room.points)}" fill="${esc(fill)}" opacity="${plan ? 1 : .86}"><title>${esc(room.name)}</title></polygon>`;
      }
      // Edge structure in the schema style: railings dotted, low walls / parapets as a light thick
      // line, open edges dashed (same resolver as 3D / export; full walls keep the plain outline).
      if (!plan && window.WorkbenchGeometry?.resolveRoomEdges) {
        const G = window.WorkbenchGeometry;
        for (const room of data.rooms || []) {
          if (!floorMatches(room) || !room.points?.length) continue;
          for (const edge of G.resolveRoomEdges(room, G.floorHeightIn(data, room.floorId))) {
            // Only explicitly opened edges get the dashed mark (not edges of a wallHeight:0 room).
            const explicitOpen = edge.type === 'open' && (edge.source === 'openEdges' || edge.source === 'edgeOverrides');
            const cls = edge.type === 'railing' ? 'wb-edge-railing' : edge.type === 'low_wall' ? 'wb-edge-low' : (explicitOpen ? 'wb-edge-open' : '');
            if (!cls) continue;
            html += `<line class="${cls}" x1="${edge.a[0]}" y1="${-edge.a[1]}" x2="${edge.b[0]}" y2="${-edge.b[1]}" pointer-events="none"><title>${esc(room.name || room.id)} · 边 ${edge.index}：${({ railing: '栏杆', low_wall: '矮墙', open: '开放' })[edge.type]}${edge.height ? ` ${num(edge.height)}m` : ''}</title></line>`;
          }
        }
      }
      // Finish footprints are generic map objects, drawn below all gameplay
      // geometry. Never draw mesh triangulation edges as physical borders.
      for (const object of [...(data.objects || [])].sort((a,b) => Number(a.kind === 'floor-inlay') - Number(b.kind === 'floor-inlay'))) {
        if (!['floor-finish', 'floor-inlay'].includes(object.kind) || !floorMatches(object)) continue;
        const current = currentOf(object);
        if (!current.present || !current.points?.length) continue;
        html += `<polygon class="wb-finish" points="${svgPoint(current.points)}" fill="${esc(object.color || '#ded6c2')}" pointer-events="none"/>`;
      }
    }
    if (state.layers.heat) {
      const field = heatField(state.floor);
      if (field) {
        const fb = field.bounds;
        html += `<image class="wb-heat" href="${field.url}" x="${fb.minX}" y="${-fb.maxZ}" width="${fb.maxX - fb.minX}" height="${fb.maxZ - fb.minZ}" preserveAspectRatio="none" pointer-events="none"/>`;
      }
    }
    if (state.layers.exits) {
      for (const floorId of visibleFloorIds()) {
        const field = exitField(floorId);
        if (!field) continue;
        const fb = field.bounds;
        html += `<image class="wb-exitfield" href="${field.url}" x="${fb.minX}" y="${-fb.maxZ}" width="${fb.maxX - fb.minX}" height="${fb.maxZ - fb.minZ}" preserveAspectRatio="none" pointer-events="none"/>`;
      }
    }
    if (state.layers.water) {
      for (const water of data.water || []) {
        if (!floorMatches(water) || !water.points?.length) continue;
        const box = bboxOf(water);
        html += `<polygon class="wb-water wb-hit" data-id="${esc(water.id)}" points="${svgPoint(water.points)}" fill="url(#water)" opacity=".8"><title>${esc(water.name)}</title></polygon>`;
        if (state.layers.labels && box && water.label && pixelsPerMetre() >= LOD.sub) {
          html += `<text class="wb-label wb-sub-label" x="${(box.minX + box.maxX) / 2}" y="${-(box.minZ + box.maxZ) / 2}" font-size="${(labelSize() * .55).toFixed(2)}" text-anchor="middle" pointer-events="none">${esc(water.name)}</text>`;
        }
      }
    }
    if (plan && state.layers.rooms) html += planWalls(data);
    if (state.layers.objects) {
      for (const object of data.objects || []) {
        if (!floorMatches(object) || !object.points?.length || ['floor-finish', 'floor-inlay'].includes(object.kind)) continue;
        const color = object.color || '#a99a7e';
        const current = currentOf(object);
        const pts = current.points?.length ? current.points : object.points;
        if (!current.present) {
          html += `<polygon class="wb-object-absent wb-hit" data-id="${esc(object.id)}" points="${svgPoint(pts)}"><title>${esc(object.name)}（不在场）</title></polygon>`;
          continue;
        }
        const raised = current.baseHeight > 0 ? ' wb-object-raised' : '';
        if (object.kind === 'wall') {
          const G = window.WorkbenchGeometry;
          const wallType = G.resolveIndependentWallType(object);
          const style = wallType === 'low_wall' ? 'fill-opacity:.45;stroke-dasharray:4 2' : wallType === 'railing' ? 'fill-opacity:.12;stroke-dasharray:1 3' : '';
          const look = current.solid === false ? 'wb-object-soft' : 'wb-object-solid';
          html += `<g class="wb-hit wb-wall-object wb-wall-object-${wallType}" data-id="${esc(object.id)}" data-wall-type="${wallType}"><polygon class="${look}${raised}" points="${svgPoint(pts)}" style="${style}"/>`;
          if (wallType === 'railing') {
            for (const segment of G.resolveIndependentRailingSegments(pts)) {
              html += `<line class="wb-edge-railing" x1="${segment.p[0]}" y1="${-segment.p[1]}" x2="${segment.q[0]}" y2="${-segment.q[1]}" pointer-events="none"/>`;
              for (const post of G.railingPostPositions(segment)) html += `<circle class="wb-rail-post" cx="${post[0]}" cy="${-post[1]}" r=".08" fill="currentColor" pointer-events="none"/>`;
            }
          }
          html += `<title>${esc(object.name || object.id)} · ${esc(WALL_STYLE_LABELS[wallType])} ${num(current.height)}m</title></g>`;
          continue;
        }
        if (object.kind === 'roof') {
          // Match the 3D inspection roof without obscuring plan contents or clicks.
          html += `<polygon class="wb-object${raised}" data-id="${esc(object.id)}" points="${svgPoint(pts)}" fill="${esc(color)}" fill-opacity=".1" stroke-opacity=".6" style="pointer-events:none"><title>${esc(object.name)}（半透明顶盖）</title></polygon>`;
          continue;
        }
        if (object.kind === 'ladder') {
          const G = window.WorkbenchGeometry;
          const lad = G?.resolveLadderGeometry ? G.resolveLadderGeometry(data, object, { overrides: state.overrides }) : null;
          if (lad) {
            const hw = lad.width / 2;
            const [rx, rz] = lad.railCenter;
            const pL = [rx - lad.tx * hw, rz - lad.tz * hw];
            const pR = [rx + lad.tx * hw, rz + lad.tz * hw];
            const barOff = 0.12;
            const a1 = [pL[0] - lad.nx * barOff, pL[1] - lad.nz * barOff];
            const a2 = [pL[0] + lad.nx * barOff, pL[1] + lad.nz * barOff];
            const b1 = [pR[0] - lad.nx * barOff, pR[1] - lad.nz * barOff];
            const b2 = [pR[0] + lad.nx * barOff, pR[1] + lad.nz * barOff];
            const mStart = [lad.cx + lad.nx * 0.48, lad.cz + lad.nz * 0.48];
            const mEnd = [lad.cx - lad.nx * 0.16, lad.cz - lad.nz * 0.16];
            let lHtml = `<g class="wb-hit" data-id="${esc(object.id)}">`;
            if (lad.openingPoints) {
              lHtml += `<polygon class="wb-ladder-hatch" points="${svgPoint(lad.openingPoints)}"/>`;
            }
            lHtml += `<polygon class="wb-object${raised}" points="${svgPoint(pts)}" fill="${esc(object.color || '#b8742a')}" fill-opacity=".28" stroke="#7a4412" stroke-width=".07"/>`;
            lHtml += `<line class="wb-ladder-rail" x1="${a1[0]}" y1="${-a1[1]}" x2="${a2[0]}" y2="${-a2[1]}"/>`;
            lHtml += `<line class="wb-ladder-rail" x1="${b1[0]}" y1="${-b1[1]}" x2="${b2[0]}" y2="${-b2[1]}"/>`;
            for (const f of [-0.08, 0, 0.08]) {
              const r1 = [pL[0] + lad.nx * f, pL[1] + lad.nz * f];
              const r2 = [pR[0] + lad.nx * f, pR[1] + lad.nz * f];
              lHtml += `<line class="wb-ladder-rung" x1="${r1[0]}" y1="${-r1[1]}" x2="${r2[0]}" y2="${-r2[1]}"/>`;
            }
            lHtml += `<line class="wb-ladder-arrow" x1="${mStart[0]}" y1="${-mStart[1]}" x2="${mEnd[0]}" y2="${-mEnd[1]}" marker-end="url(#arrow-stair)"/>`;
            if (pixelsPerMetre() >= LOD.sub) {
              const tag = lad.isCrossFloor ? `${lad.lowFloorId}↕${lad.upperFloorId}` : `梯 ${num(lad.height)}m`;
              lHtml += `<text class="wb-label wb-sub-label" x="${lad.cx}" y="${-lad.cz + .18}" font-size="${(labelSize() * .48).toFixed(2)}" text-anchor="middle">${esc(tag)}</text>`;
            }
            const tip = lad.isCrossFloor
              ? `${object.name || object.id} · 竖直梯子 (${lad.lowFloorId} ↔ ${lad.upperFloorId} · 开口 ${num(lad.openSize)}×${num(lad.openSize)}m)`
              : `${object.name || object.id} · 竖直梯子 (${num(lad.height)}m)`;
            lHtml += `<title>${esc(tip)}</title></g>`;
            html += lHtml;
            continue;
          }
        }
        if (plan && !['combat-space', 'loot', 'interaction'].includes(object.kind)) {
          const look = ['column', 'pier'].includes(object.kind) ? 'wb-object-column' : current.solid ? 'wb-object-solid' : 'wb-object-soft';
          html += `<polygon class="${look}${raised} wb-hit" data-id="${esc(object.id)}" points="${svgPoint(pts)}"><title>${esc(object.name)}</title></polygon>`;
          continue;
        }
        if (object.kind === 'combat-space') {
          html += `<polygon class="wb-combat-space${raised} wb-hit" data-id="${esc(object.id)}" points="${svgPoint(pts)}" fill="none" stroke="${esc(color)}"><title>${esc(object.name)}</title></polygon>`;
        } else if (['trigger-zone', 'pressure-plate'].includes(object.kind)) {
          const zc = object.color || (object.kind === 'pressure-plate' ? '#d98a2b' : '#2f8f8b');
          html += `<polygon class="wb-trigger-zone${raised} wb-hit" data-id="${esc(object.id)}" points="${svgPoint(pts)}" fill="${esc(zc)}" stroke="${esc(zc)}"><title>${esc(object.name)}</title></polygon>`;
        } else if (window.WorkbenchGeometry?.normalizeMovableObject?.(object).enabled) {
          const mv = window.WorkbenchGeometry.normalizeMovableObject(object);
          const cc = object.color || (mv.carryable ? '#c79348' : '#7b6c5a');
          const [cx, cz] = centerOf({ points: pts });
          const glyph = `${mv.carryable ? '搬' : '推'}${mv.weight}kg`;
          html += `<g class="wb-hit" data-id="${esc(object.id)}"><polygon class="wb-object wb-crate${raised}" points="${svgPoint(pts)}" fill="${esc(cc)}" stroke="#42321e" stroke-width=".09" opacity=".94"/><text class="wb-label" x="${cx}" y="${-cz + .14}" text-anchor="middle" fill="#ffffff" font-size=".34">${esc(glyph)}</text><title>${esc(object.name)} (${mv.width}×${mv.depth}×${mv.height}m · ${mv.weight}kg · ${mv.carryable ? '可推可搬' : '仅可推动'})</title></g>`;
        } else if (['loot', 'interaction'].includes(object.kind)) {
          const [x, z] = centerOf({ points: pts });
          const label = object.kind === 'loot' ? (object.name.match(/L\d+/)?.[0] || '拾取') : 'F';
          html += `<g class="wb-hit" data-id="${esc(object.id)}"><circle class="wb-resource" cx="${x}" cy="${-z}" r=".62" fill="${object.kind === 'loot' ? '#faf6e9' : '#287c7b'}"/>${pixelsPerMetre() >= LOD.marker ? `<text class="wb-label" x="${x}" y="${-z + .15}" text-anchor="middle" fill="${object.kind === 'loot' ? '#765823' : '#ffffff'}" font-size=".46">${esc(label)}</text>` : ''}<title>${esc(object.name)}</title></g>`;
        } else {
          html += `<polygon class="wb-object${raised} wb-hit" data-id="${esc(object.id)}" points="${svgPoint(pts)}" fill="${esc(color)}" opacity=".92"><title>${esc(object.name)}</title></polygon>`;
        }
      }
    }
    if (state.layers.stairs) {
      const G = window.WorkbenchGeometry;
      const roomsByFloor = new Map();
      for (const room of data.rooms || []) {
        if (!room.points?.length) continue;
        if (!roomsByFloor.has(room.floorId)) roomsByFloor.set(room.floorId, []);
        roomsByFloor.get(room.floorId).push(room);
      }
      for (const stair of data.stairs || []) {
        if (!floorMatches(stair) || !stair.points?.length) continue;
        const bbox = bboxOf(stair);
        if (!bbox) continue;
        if (plan) {
          html += planStair(stair, bbox, data);
          continue;
        }
        const ramp = G?.resolveStairRamp ? G.resolveStairRamp(stair, roomsByFloor, floorElevation) : null;
        let arrowHtml = '';
        if (ramp) {
          const a = ramp.ptLocal(-ramp.halfLen * .68, 0);
          const b = ramp.ptLocal(ramp.halfLen * .68, 0);
          arrowHtml = `<line class="wb-stair-arrow" x1="${a[0]}" y1="${-a[1]}" x2="${b[0]}" y2="${-b[1]}" marker-end="url(#arrow-stair)"/>`;
        }
        const cx = ramp ? ramp.cx : (bbox.minX + bbox.maxX) / 2;
        const cz = ramp ? ramp.cz : (bbox.minZ + bbox.maxZ) / 2;
        const dirGlyph = ({ E: '→', NE: '↗', N: '↑', NW: '↖', W: '←', SW: '↙', S: '↓', SE: '↘' })[G?.stairSide?.(stair, bbox, roomsByFloor, floorElevation)?.dir] || '↕';
        html += `<g class="wb-hit" data-id="${esc(stair.id)}"><polygon class="wb-stairs" points="${svgPoint(stair.points)}"/>${arrowHtml}<text class="wb-label wb-sub-label" x="${cx}" y="${-cz}" font-size="${(labelSize() * .56).toFixed(2)}" text-anchor="middle">${pixelsPerMetre() >= LOD.sub ? `${dirGlyph} ${esc(stair.direction === 'down' ? '下' : '上')}` : ''}</text><title>${esc(stair.name)} (${esc(stair.bottom || 'auto')})</title></g>`;
      }
    }
    if (state.layers.doors) {
      for (const door of data.doors || []) {
        if (!floorMatches(door) || !door.points || door.points.length < 2) continue;
        const [a, b2] = door.points;
        const narrow = playerRadius() > 0 && door.width < playerRadius() * 2;
        if (doorState(door) === 'closed') html += `<line class="wb-door-closed" data-id="${esc(door.id)}" x1="${a[0]}" y1="${-a[1]}" x2="${b2[0]}" y2="${-b2[1]}" pointer-events="none"><title>${esc(door.name)} · 关</title></line>`;
        else if (plan) html += doorSwing(door, narrow);
        else html += `<line class="wb-door${narrow ? ' wb-door-narrow' : ''}" x1="${a[0]}" y1="${-a[1]}" x2="${b2[0]}" y2="${-b2[1]}" pointer-events="none"><title>${esc(door.name)} · ${num(door.width)}m</title></line>`;
        html += `<line class="wb-hit" data-id="${esc(door.id)}" x1="${a[0]}" y1="${-a[1]}" x2="${b2[0]}" y2="${-b2[1]}" stroke="transparent" stroke-width="12" vector-effect="non-scaling-stroke"><title>${esc(door.name)} · ${num(door.width)}m</title></line>`;
      }
      // windows[]: static wall openings — frame + glass in schema style, the architectural
      // three-line symbol in plan style. Never drawn as a gap (the wall still blocks).
      for (const win of data.windows || []) {
        if (!floorMatches(win) || !Array.isArray(win.points) || win.points.length !== 2) continue;
        const [a, b2] = win.points;
        const band = window.WorkbenchGeometry?.resolveWindowBand ? window.WorkbenchGeometry.resolveWindowBand(win, Infinity) : { sill: win.sillHeight ?? .9, height: win.height ?? 1.2 };
        const tip = `${win.name || win.id} · 窗户 宽 ${num(Math.hypot(b2[0] - a[0], b2[1] - a[1]))}m · 窗台 ${num(band.sill)}m · 窗高 ${num(band.height)}m`;
        if (plan) {
          const len = Math.hypot(b2[0] - a[0], b2[1] - a[1]) || 1;
          const nx = -(b2[1] - a[1]) / len * .09, nz = (b2[0] - a[0]) / len * .09;
          html += `<g class="wb-window-plan" pointer-events="none"><line class="wb-window-plan-cut" x1="${a[0]}" y1="${-a[1]}" x2="${b2[0]}" y2="${-b2[1]}" stroke-width="${Math.max(.3, labelSize() * .14).toFixed(3)}"/>`
            + [-1, 0, 1].map(k => `<line class="wb-window-plan-line" x1="${a[0] + nx * k}" y1="${-(a[1] + nz * k)}" x2="${b2[0] + nx * k}" y2="${-(b2[1] + nz * k)}"/>`).join('')
            + '</g>';
        } else {
          html += `<line class="wb-window-frame" x1="${a[0]}" y1="${-a[1]}" x2="${b2[0]}" y2="${-b2[1]}" pointer-events="none"/><line class="wb-window-glass" x1="${a[0]}" y1="${-a[1]}" x2="${b2[0]}" y2="${-b2[1]}" pointer-events="none"/>`;
        }
        html += `<line class="wb-hit" data-id="${esc(win.id)}" x1="${a[0]}" y1="${-a[1]}" x2="${b2[0]}" y2="${-b2[1]}" stroke="transparent" stroke-width="12" vector-effect="non-scaling-stroke"><title>${esc(tip)}</title></line>`;
      }
    }
    // Player-width corridor along each route (meta.player.radius, true scale).
    if (state.layers.clearance && playerRadius() > 0) {
      for (const route of data.routes || []) {
        const color = route.color || routeColors[route.kind] || '#a34f40';
        for (const section of visibleRouteSections(route)) {
          html += `<polyline class="wb-clearance" points="${svgPoint(section)}" stroke="${esc(color)}" stroke-width="${playerRadius() * 2}" pointer-events="none"/>`;
        }
      }
    }
    if (state.layers.routes) {
      for (const route of data.routes || []) {
        const color = route.color || routeColors[route.kind] || '#a34f40';
        const width = route.kind === 'main' ? 2.4 : 1.7;
        for (const section of visibleRouteSections(route)) {
          const points = svgPoint(section);
          html += `<polyline class="wb-route" data-id="${esc(route.id)}" points="${points}" stroke="${esc(color)}" stroke-width="${width}" marker-end="url(#arrow-${esc(route.kind)})"><title>${esc(route.name)}</title></polyline>`;
          html += `<polyline class="wb-hit" data-id="${esc(route.id)}" points="${points}" fill="none" stroke="transparent" stroke-width="12" vector-effect="non-scaling-stroke"><title>${esc(route.name)}</title></polyline>`;
        }
      }
    }
    if (state.layers.enemies) {
      const G = window.WorkbenchGeometry;
      const stealthRules = G?.collectTriggerRules ? G.collectTriggerRules(data).filter(r => r.triggerType === 'stealth_sight') : [];
      for (const enemy of data.enemies || []) {
        if (!floorMatches(enemy) || !enemy.center) continue;
        const [x, z] = enemy.center;
        const y = -z;
        const sight = G?.resolveEnemySight ? G.resolveEnemySight(enemy, stealthRules) : { range: Number(enemy.sightRange) || 8, angleDeg: Number(enemy.sightAngle) || 65, facingDeg: Number(enemy.facing) || 0, showSightRange: enemy.showSightRange === true };
        const faction = G?.resolveNpcFaction ? G.resolveNpcFaction(enemy) : (enemy.faction || 'hostile');
        if (sight.showSightRange && (faction === 'hostile' || enemy.showSightRange === true) && !(faction !== 'hostile' && enemy.showSightRange !== true)) {
          const halfRad = (sight.angleDeg * Math.PI) / 360;
          const baseRad = (sight.facingDeg * Math.PI) / 180;
          const steps = 14;
          const pts = [[x, -z]];
          for (let i = 0; i <= steps; i++) {
            const a = baseRad - halfRad + (2 * halfRad * i) / steps;
            pts.push([x + Math.cos(a) * sight.range, -(z + Math.sin(a) * sight.range)]);
          }
          html += `<polygon class="wb-sight-cone" points="${pts.map(p => `${p[0].toFixed(2)},${p[1].toFixed(2)}`).join(' ')}"><title>视野范围：${esc(enemy.name || enemy.id)}（${num(sight.range)}m / ${num(sight.angleDeg)}° / ${num(sight.facingDeg)}°）</title></polygon>`;
        }
        const patrol = G?.resolveEnemyPatrol ? G.resolveEnemyPatrol(enemy, data) : null;
        const beh = G?.resolveNpcBehavior ? G.resolveNpcBehavior(enemy, data) : null;
        if (beh && Array.isArray(beh.points) && beh.points.length && (!enemy.floorId || floorSelected(enemy.floorId))) {
          const isSel = enemy.id === state.selected;
          const rCol = faction === 'friendly' ? '#2aa886' : (faction === 'neutral' ? '#4f7fc8' : '#d9772b');
          const pts = [[x, y], ...beh.points.map(p => [p.x, -p.z])];
          html += '<polyline class="wb-npc-behavior-route' + (isSel ? ' is-selected' : '') + '" points="' + pts.map(pt => pt[0].toFixed(2) + ',' + pt[1].toFixed(2)).join(' ') + '" fill="none" stroke="' + rCol + '" stroke-width="' + (isSel ? 0.24 : 0.15) + '" stroke-dasharray="0.55 0.32" style="pointer-events:none"><title>' + esc(enemy.name || enemy.id) + ' 行为路线（' + esc(beh.mode) + '）</title></polyline>';
          beh.points.forEach((p, pi) => {
            const py = -p.z;
            const fill = p.stay ? '#f2c14e' : rCol;
            const stayTitle = p.stay ? (' · 停留' + (p.stay.durationSec ? p.stay.durationSec + 's' : '') + (p.stay.waitFor ? '（等条件）' : '')) : '';
            html += '<g class="wb-npc-bw-pt' + (isSel ? ' is-selected' : '') + '" data-npc-bw-enemy="' + esc(enemy.id) + '" data-npc-bw-idx="' + pi + '" style="cursor:move"><circle cx="' + p.x + '" cy="' + py + '" r="' + (isSel ? 0.42 : 0.33) + '" fill="' + fill + '" stroke="#fff" stroke-width="0.06"/><text x="' + p.x + '" y="' + (py + 0.13).toFixed(2) + '" font-size=".4" text-anchor="middle" fill="#101820" style="pointer-events:none;font-weight:700">' + (pi + 1) + '</text><title>' + esc(enemy.name || enemy.id) + ' 路点 #' + (pi + 1) + ' (' + num(p.x) + ', ' + num(p.z) + ')' + stayTitle + ' · 拖动调整位置</title></g>';
          });
        }
        if (patrol?.point && !enemy.behavior && (!patrol.floorId || floorSelected(patrol.floorId))) {
          const [px, pz] = patrol.point;
          const py = -pz;
          const selCls = enemy.id === state.selected ? ' is-selected' : '';
          const offCls = patrol.enabled ? '' : ' is-paused';
          html += `<line class="wb-patrol-line${selCls}${offCls}" x1="${x}" y1="${y}" x2="${px}" y2="${py}"><title>${esc(enemy.name || enemy.id)} 巡逻路径${patrol.loop ? '（往返）' : '（单程）'}</title></line>`;
          html += `<g class="wb-patrol-pin${selCls}${offCls}" data-patrol-enemy="${esc(enemy.id)}"><circle cx="${px}" cy="${py}" r=".44"/><text x="${px}" y="${(py + 0.14).toFixed(2)}" font-size=".42" text-anchor="middle">P</text><title>${esc(enemy.name || enemy.id)} 巡逻点位 (${num(px)}, ${num(pz)}) · 编辑模式下可拖动</title></g>`;
        }
        const color = faction === 'friendly' ? '#2aa886' : (faction === 'neutral' ? '#4f7fc8' : (enemy.tier === 'boss' ? '#805394' : enemy.tier === 'elite' ? '#a55c30' : '#b7524b'));
        let shape = `<circle class="wb-enemy wb-hit" data-id="${esc(enemy.id)}" cx="${x}" cy="${y}" r=".42" fill="${color}"><title>${esc(enemy.name)}</title></circle>`;
        if (enemy.tier === 'elite') shape = `<path class="wb-enemy wb-hit" data-id="${esc(enemy.id)}" d="M${x} ${y - .56}l.56 .56-.56 .56-.56-.56Z" fill="${color}"><title>${esc(enemy.name)}</title></path>`;
        if (enemy.tier === 'boss') shape = `<circle class="wb-enemy wb-hit" data-id="${esc(enemy.id)}" cx="${x}" cy="${y}" r=".64" fill="${color}"/><circle cx="${x}" cy="${y}" r=".9" fill="none" stroke="#805394" stroke-width=".09" pointer-events="none"/><title>${esc(enemy.name)}</title>`;
        if (state.layers.labels && pixelsPerMetre() >= LOD.enemy) shape += `<text class="wb-label" x="${x + .62}" y="${y + .18}" font-size="${(labelSize() * .55).toFixed(2)}">${esc(kindLegendOf(enemy.enemyType)?.label || enemy.enemyType || '')}</text>`;
        shape += `<circle class="wb-hit" data-id="${esc(enemy.id)}" cx="${x}" cy="${y}" r="1" fill="transparent"><title>${esc(enemy.name)}</title></circle>`;
        html += shape;
      }
    }
    if (state.layers.states) html += stateGhosts(data);
    if (state.layers.reachability && window.WorkbenchGeometry?.analyzeDynamicReachability) {
      const dr = window.WorkbenchGeometry.analyzeDynamicReachability(data);
      const colMap = {
        walk_reachable: ['#2e9d68', '步行可达'],
        climb_reachable: ['#1f9ea8', '需攀爬'],
        jump_reachable: ['#7f56c9', '需跳跃'],
        crate_assisted_climb: ['#d98a2b', '需箱子辅助'],
        capability_reachable: ['#1f9ea8', '需能力'],
        potentially_reachable: ['#9c65c9', '潜在可达'],
        mechanism_gated: ['#3674b5', '需机关解锁'],
        mechanism_gated_room: ['#3674b5', '房间未解锁'],
        manual_verification_required: ['#d46c1f', '需人工验证'],
        unreachable: ['#c93b3b', '当前不可达'],
      };
      for (const rm of data.rooms || []) {
        if (!floorMatches(rm) || !rm.points?.length) continue;
        const st = dr.roomStates?.[rm.id]?.status || 'unreachable';
        const [col, tag] = colMap[st] || ['#777', st];
        const [cx, cz] = centerOf(rm);
        html += `<polygon points="${svgPoint(rm.points)}" fill="${col}" fill-opacity=".16" stroke="${col}" stroke-width=".16" stroke-dasharray="${st === 'mechanism_gated' || st === 'manual_verification_required' ? '.4 .25' : ''}" pointer-events="none"/>`;
        html += `<text class="wb-label" x="${cx}" y="${-cz + .85}" text-anchor="middle" fill="${col}" font-size=".42" pointer-events="none">[${esc(tag)}]</text>`;
      }
      for (const pl of dr.platforms || []) {
        const obj = (data.objects || []).find(o => o.id === pl.id);
        if (!obj || !floorMatches(obj) || !obj.points?.length) continue;
        const [col, tag] = colMap[pl.status] || ['#777', pl.status];
        const [cx, cz] = centerOf(obj);
        html += `<polygon points="${svgPoint(obj.points)}" fill="${col}" fill-opacity=".24" stroke="${col}" stroke-width=".18" pointer-events="none"/>`;
        html += `<text class="wb-label" x="${cx}" y="${-cz - .35}" text-anchor="middle" fill="${col}" font-size=".38" pointer-events="none">${esc(tag)} (+${pl.deltaY}m)</text>`;
      }
    }
    if (state.layers.proximity && Array.isArray(data.meta?.proximity) && data.meta.proximity.length) html += proximityOverlay(data);
    if (state.layers.links && ((Array.isArray(data.links) && data.links.length) || (Array.isArray(data.events) && data.events.length))) html += linksOverlay(data, index);
    if (state.compare) html += diffOverlay();
    if (state.layers.labels) {
      const size = labelSize();
      const candidates = (data.rooms || [])
        .filter(room => floorMatches(room) && room.points?.length)
        .map(room => {
          const [x, z] = labelPosition(room);
          const text = `${room.code ? `${room.code} ` : ''}${room.short || room.name}`;
          const rb = bboxOf(room);
          return { room, x, z, text, size, w: Math.max(size * 2, textWidth(text) * size + size * .3), h: size * 1.25, area: room.area || areaOf(room.points), fit: [rb.maxX - rb.minX, rb.maxZ - rb.minZ] };
        })
        .sort((a, b) => b.area - a.area);
      const placed = [];
      const free = box => !placed.some(other => !(box.x2 < other.x1 || box.x1 > other.x2 || box.y2 < other.y1 || box.y1 > other.y2));
      for (const item of candidates) {
        // Zoomed out, a name only shows when its room is big enough on screen to hold it.
        if (item.room.id !== state.selected && (item.fit[0] < item.w * .7 || item.fit[1] < item.h * .9)) continue;
        const box = { x1: item.x - item.w / 2, x2: item.x + item.w / 2, y1: item.z - item.h / 2, y2: item.z + item.h / 2 };
        if (!free(box)) continue;
        placed.push(box);
        html += `<text class="wb-label wb-room-label" x="${item.x}" y="${item.z}" font-size="${item.size.toFixed(2)}" text-anchor="middle">${esc(item.text)}</text>`;
      }
      // Close in, objects get their names too (rooms keep priority).
      if (pixelsPerMetre() >= LOD.object && state.layers.objects) {
        const small = size * .55;
        for (const object of data.objects || []) {
          if (!floorMatches(object) || !object.points?.length || !object.name || ['floor-finish', 'floor-inlay', 'combat-space'].includes(object.kind)) continue;
          const current = currentOf(object);
          const [x, z] = centerOf({ points: current.points?.length ? current.points : object.points });
          const name = current.baseHeight > 0 ? `${object.name} ↑${num(current.baseHeight)}` : object.name;
          const w = textWidth(name) * small + small * .3, h = small * 1.2;
          const box = { x1: x - w / 2, x2: x + w / 2, y1: -z - h / 2, y2: -z + h / 2 };
          if (!free(box)) continue;
          placed.push(box);
          html += `<text class="wb-label wb-sub-label wb-object-label" x="${x}" y="${-z}" font-size="${small.toFixed(2)}" text-anchor="middle" dominant-baseline="middle">${esc(name)}</text>`;
        }
      }
    }
    if (state.layers.notes && data.reviewNotes?.length) {
      const notes = data.reviewNotes.filter(note => (note.targetId && index.has(note.targetId)) || Array.isArray(note.at));
      notes.forEach((note, indexNumber) => {
        const target = note.targetId ? index.get(note.targetId) : null;
        if (target ? !floorMatches(target) : (note.floorId && !floorSelected(note.floorId))) return;
        const [x, z] = Array.isArray(note.at) ? note.at : centerOf(target);
        html += `<g class="wb-hit" ${target ? `data-id="${esc(target.id)}"` : ''} data-note="${esc(note.id)}"><circle class="wb-pin" cx="${x}" cy="${-z}" r=".62"/><text class="wb-pin-text" x="${x}" y="${-z + .3}" font-size="${(labelSize() * .5).toFixed(2)}">${indexNumber + 1}</text><title>${esc(note.text)}</title></g>`;
      });
    }
    if (state.layers.exits) {
      const r = labelSize() * .62;
      for (const candidate of activeExits()) {
        if (!floorSelected(candidate.floorId)) continue;
        const pts = candidate.source.points || [candidate.source.point];
        const [x, z] = [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
        html += `<g class="wb-hit wb-exit-pin" data-id="${esc(candidate.id)}"><circle cx="${x}" cy="${-z}" r="${r.toFixed(2)}"/><text x="${x}" y="${(-z + r * .38).toFixed(2)}" font-size="${(r * 1.05).toFixed(2)}">出</text><title>撤离点：${esc(candidate.label)}</title></g>`;
      }
    }
    // Validation issues pinned to the entity they name (one ring per entity).
    if (state.layers.issues && state.validation) {
      const byId = new Map();
      const placed = [];
      for (const [level, list] of [['error', state.validation.errors], ['warn', state.validation.warnings]]) {
        for (const item of list) {
          if (!item.id || !index.has(item.id)) continue;
          if (Array.isArray(item.at)) { placed.push({ ...item, level }); continue; }
          const entry = byId.get(item.id) || { level, msgs: [] };
          if (level === 'error') entry.level = 'error';
          entry.msgs.push(item.msg);
          byId.set(item.id, entry);
        }
      }
      const r = labelSize() * .55;
      for (const [id, entry] of byId) {
        const target = index.get(id);
        if (!floorMatches(target)) continue;
        const [x, z] = centerOf(target);
        html += `<g class="wb-hit wb-issue wb-issue-${entry.level}" data-id="${esc(id)}" data-issue="${entry.msgs.length}"><circle cx="${x}" cy="${-z}" r="${r.toFixed(2)}"/><text x="${x}" y="${(-z + r * .38).toFixed(2)}" font-size="${(r * 1.1).toFixed(2)}" text-anchor="middle">!</text><title>${esc(entry.msgs.join('\n'))}</title></g>`;
      }
      for (const item of placed) {
        if (!floorMatches(index.get(item.id))) continue;
        const [x, z] = item.at;
        html += `<g class="wb-hit wb-issue wb-issue-${item.level}" data-id="${esc(item.id)}" data-issue="1"><circle cx="${x}" cy="${-z}" r="${r.toFixed(2)}"/><text x="${x}" y="${(-z + r * .38).toFixed(2)}" font-size="${(r * 1.1).toFixed(2)}" text-anchor="middle">!</text><title>${esc(item.msg)}</title></g>`;
      }
    }

    const selected = state.selected ? index.get(state.selected) : null;
    if (selected && floorMatches(selected)) {
      const box = bboxOf(selected);
      if (box && (box.maxX > box.minX || box.maxZ > box.minZ)) {
        html += `<rect class="wb-selection" x="${box.minX - .25}" y="${-box.maxZ - .25}" width="${box.maxX - box.minX + .5}" height="${box.maxZ - box.minZ + .5}" pointer-events="none"/>`;
      } else if (box) {
        html += `<circle class="wb-selection" cx="${box.minX}" cy="${-box.minZ}" r="1.3" pointer-events="none"/>`;
      }
    }
    svg.innerHTML = html;
    window.dispatchEvent(new Event('workbench:plan-painted'));
    $('empty').hidden = true;
    renderLegend();
    renderMapMeta();
    paintPaceCursor();
    paintTools();
    syncHash();
    view3d?.sync();
  }

  /* Link state: floor and non-default layers ride in the hash on every render, so the
     address bar is always shareable; "复制链接" adds the 3D camera pose on demand. */
  function layersParam() {
    return LAYERS.map(([key]) => key)
      .filter(key => state.layers[key] !== DEFAULT_LAYERS[key])
      .map(key => (state.layers[key] ? key : `-${key}`)).join(',');
  }

  function syncHash() {
    if (!state.key) return;
    const params = new URLSearchParams(location.hash.replace(/^#/, ''));
    if (state.floor !== 'all') params.set('floor', state.floor); else params.delete('floor');
    const layers = layersParam();
    if (layers) params.set('layers', layers); else params.delete('layers');
    const next = `#${params}`;
    if (next !== location.hash) history.replaceState(null, '', `${location.pathname}${location.search}${next}`);
  }

  function applyHashState(params) {
    for (const token of (params.get('layers') || '').split(',').filter(Boolean)) {
      const key = token.replace(/^-/, '');
      if (key in DEFAULT_LAYERS) state.layers[key] = !token.startsWith('-');
    }
    const floor = params.get('floor');
    if (floor) setFloorSelection(floor);
    renderLayers();
    renderFloors();
    renderLevels();
    renderExitPanel();
    fit();
  }

  async function copyTextSafe(text, okMessage, promptLabel) {
    if (desktop) {
      await desktop.copyText(text);
      toast(okMessage);
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      toast(okMessage);
    } catch {
      window.prompt(promptLabel, text);
    }
  }

  function bytesToBase64(bytes) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  async function saveTextFile({ title, defaultName, filters, mime, content, okMessage }) {
    if (desktop) {
      const result = await desktop.saveFile({ title, defaultName, filters, content });
      if (result?.saved) toast(okMessage);
      return;
    }
    let hostRes = null;
    if (typeof window.__workbenchHost?.exportFile === 'function') {
      hostRes = await window.__workbenchHost.exportFile({ defaultName, content, format: defaultName.endsWith('.svg') ? 'svg' : 'json' });
      if (hostRes?.ok && hostRes.status === 'saved') {
        const kb = hostRes.bytes ? `（${(hostRes.bytes / 1024).toFixed(1)} KB）` : '';
        toast(`${okMessage}${kb}`);
        return;
      }
      if (hostRes?.ok && hostRes.status === 'cancelled') {
        toast(hostRes.libraryPath
          ? '已取消另存为（插件作品库已保留备份，可在「导出 ▾ → 在文件夹中查看」找到）'
          : '已取消另存为');
        return;
      }
      if (hostRes?.ok && hostRes.backupSaved && !hostRes.fallbackDownload) {
        toast(`${okMessage} · 已写入备份 ${hostRes.libraryPath || hostRes.dataPath}`);
        return;
      }
    }
    let browserTriggered = false;
    try {
      const blob = new Blob([content], { type: mime });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = defaultName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      browserTriggered = true;
    } catch {
      browserTriggered = false;
    }
    if (hostRes) {
      if (hostRes.ok && hostRes.backupSaved && hostRes.libraryPath) {
        toast(`已备份至插件作品库（${hostRes.libraryPath}）并尝试浏览器下载；可在「导出 ▾ → 在文件夹中查看」定位`);
      } else if (hostRes.ok && hostRes.backupSaved && hostRes.dataPath) {
        toast(`已写入插件数据备份（${hostRes.dataPath}）并尝试浏览器下载（作品库不可用）`);
      } else if (browserTriggered) {
        toast(`宿主保存与备份均失败（${hostRes.message || hostRes.reason || '写入失败'}），已尝试浏览器下载回退；若未弹出下载，请用「复制当前地图 JSON」`);
      } else {
        toast(`导出失败：宿主备份与浏览器下载均失败（${hostRes.message || hostRes.reason || '未知错误'}），请改用「复制当前地图 JSON」`);
      }
      return;
    }
    toast(browserTriggered ? okMessage : '导出失败：浏览器下载不可用');
  }

  async function saveBinaryFile({ defaultName, mime, bytes, okMessage }) {
    let hostRes = null;
    if (typeof window.__workbenchHost?.exportFile === 'function') {
      hostRes = await window.__workbenchHost.exportFile({
        defaultName,
        content: bytesToBase64(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)),
        encoding: 'base64',
        format: 'glb',
      });
      if (hostRes?.ok && hostRes.status === 'saved') {
        const kb = hostRes.bytes ? `（${(hostRes.bytes / 1024).toFixed(1)} KB）` : '';
        toast(`${okMessage}${kb}`);
        return;
      }
      if (hostRes?.ok && hostRes.status === 'cancelled') {
        toast(hostRes.libraryPath
          ? '已取消另存为（插件作品库已保留备份，可在「导出 ▾ → 在文件夹中查看」找到）'
          : '已取消另存为');
        return;
      }
    }
    let browserTriggered = false;
    try {
      const blob = new Blob([bytes], { type: mime || 'application/octet-stream' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = defaultName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      browserTriggered = true;
    } catch {
      browserTriggered = false;
    }
    if (hostRes) {
      if (hostRes.ok && hostRes.backupSaved && hostRes.libraryPath) {
        toast(`已备份至插件作品库（${hostRes.libraryPath}）并尝试浏览器下载；可在「导出 ▾ → 在文件夹中查看」定位`);
      } else if (hostRes.ok && hostRes.backupSaved && hostRes.dataPath) {
        toast(`已写入插件数据备份（${hostRes.dataPath}）并尝试浏览器下载（作品库不可用）`);
      } else if (browserTriggered) {
        toast(`宿主保存与备份均失败（${hostRes.message || hostRes.reason || '写入失败'}），已尝试浏览器下载回退`);
      } else {
        toast(`导出失败：宿主备份与浏览器下载均失败（${hostRes.message || hostRes.reason || '未知错误'}）`);
      }
      return;
    }
    toast(browserTriggered ? okMessage : '导出失败：浏览器下载不可用');
  }

  async function copyLink() {
    const params = new URLSearchParams(location.hash.replace(/^#/, ''));
    if (state.mode === '3d') params.set('pose', view3d.pose()); else params.delete('pose');
    history.replaceState(null, '', `${location.pathname}${location.search}#${params}`);
    await copyTextSafe(location.href, '链接已复制', '复制这个链接：');
  }

  /* Side panels, theme, help, drag-and-drop import. Panel and theme choices are a
     per-viewer convenience kept in localStorage (guarded: private windows may refuse). */
  const stored = {
    get: key => { try { return localStorage.getItem(key); } catch { return null; } },
    set: (key, value) => { try { localStorage.setItem(key, value); } catch { /* ignore */ } },
  };

  function togglePanel(side, force) {
    const isLeft = side === 'left';
    const main = document.querySelector('.wb-main');
    const cls = isLeft ? 'hide-left' : 'hide-right';
    const hidden = force ?? !main.classList.contains(cls);
    main.classList.toggle(cls, hidden);
    const drawer = main.querySelector(isLeft ? '.wb-side' : '.wb-inspector');
    if (drawer) drawer.inert = hidden;
    const railBtn = $(isLeft ? 'railLeftBtn' : 'railRightBtn');
    if (railBtn) {
      railBtn.setAttribute('aria-expanded', String(!hidden));
      railBtn.title = isLeft
        ? (hidden ? '展开左栏（[）' : '收起左栏（[）')
        : (hidden ? '展开右栏（]）' : '收起右栏（]）');
    }
    stored.set(`wb-${cls}`, hidden ? '1' : '');
    requestAnimationFrame(() => { if (state.data) render(); });
  }

  // The light palette is the default look; dark applies only after the user picks it
  // with the header button (remembered under wb-theme-pick, not taken from the system).
  function setTheme(theme, remember = false) {
    const root = document.documentElement;
    if (root.dataset.theme && root.dataset.theme !== theme) {
      root.classList.add('theme-fade');
      clearTimeout(setTheme.timer);
      setTheme.timer = setTimeout(() => root.classList.remove('theme-fade'), 340);
    }
    root.dataset.theme = theme;
    $('themeBtn').setAttribute('aria-pressed', String(theme === 'dark'));
    if (remember) stored.set('wb-theme-pick', theme);
    if (state.data) render();
    else view3d?.sync();
  }

  function toggleHelp(force) {
    const panel = $('helpPanel');
    panel.hidden = !(force ?? panel.hidden);
  }

  function bindShell() {
    if ($('railLeftBtn')) $('railLeftBtn').onclick = () => togglePanel('left');
    if ($('railRightBtn')) $('railRightBtn').onclick = () => togglePanel('right');
    $('themeBtn').onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', true);
    $('helpBtn').onclick = () => toggleHelp();
    $('copyLinkBtn').onclick = copyLink;
    $('helpPanel').addEventListener('click', event => {
      if (event.target === $('helpPanel') || event.target.closest('[data-close-modal]')) toggleHelp(false);
    });
    let depth = 0;
    const hasFiles = event => [...(event.dataTransfer?.types || [])].includes('Files');
    document.addEventListener('dragenter', event => { if (hasFiles(event)) { depth += 1; $('dropHint').hidden = false; } });
    document.addEventListener('dragleave', event => { if (hasFiles(event) && --depth <= 0) { depth = 0; $('dropHint').hidden = true; } });
    document.addEventListener('dragover', event => { if (hasFiles(event)) event.preventDefault(); });
    document.addEventListener('drop', event => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth = 0;
      $('dropHint').hidden = true;
      const file = [...event.dataTransfer.files].find(item => /\.json$/i.test(item.name) || item.type === 'application/json');
      if (!file) { toast('只支持拖入 .json 地图文件'); return; }
      const diskPath = desktop?.getPathForFile?.(file);
      if (diskPath) openDesktopFilePath(diskPath);
      else importFile(file);
    });
    window.addEventListener('keydown', event => {
      if (event.target instanceof Element && (event.target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName))) return;
      const canEditShortcut = state.mode === '2d' || (state.mode === '3d' && !view3d?.isWalk?.());
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'z' && !event.shiftKey && canEditShortcut && state.undoStack.length) {
        event.preventDefault();
        undoEdit();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && !event.altKey && ((event.key.toLowerCase() === 'y') || (event.key.toLowerCase() === 'z' && event.shiftKey)) && canEditShortcut && state.redoStack.length) {
        event.preventDefault();
        redoEdit();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd' && canEditShortcut && state.selected) {
        event.preventDefault();
        duplicateEntity(state.selected);
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === '?') { toggleHelp(); event.preventDefault(); }
      else if (event.key === 'Escape' && !$('helpPanel').hidden) toggleHelp(false);
      else if (event.key === 'Escape' && !$('statsPanel').hidden) toggleStats(false);
      else if (event.key === 'Escape' && state.tool) { event.preventDefault(); toolEscape(); }
      else if (event.key === 'Enter' && state.tool === 'measure') finishMeasure();
      else if ((event.key === 'Delete' || (event.key === 'Backspace' && (state.tool === 'edit' || state.tool === 'link'))) && canEditShortcut && state.selected) {
        event.preventDefault();
        deleteEntity(state.selected);
      }
      else if (event.key.toLowerCase() === 'r' && canEditShortcut && state.selected) {
        const rec = findRawEntity(state.selected);
        if (rec && (rec.type === 'stairs' || rec.type === 'terrain' || rec.type === 'room' || (rec.type === 'object' && (rec.entity.kind === 'ladder' || rec.entity.kind === 'wall' || rec.entity.kind === 'cover')))) {
          event.preventDefault();
          updateEntityField(state.selected, { rotateDelta: event.shiftKey ? 1 : -1 });
        }
      }
      else if (event.key === '[') togglePanel('left');
      else if (event.key === ']') togglePanel('right');
      else if (state.mode === '2d') tools2dKey(event);
    });
  }

  // 2D tool shortcuts.
  const toolKeys = { e: () => setTool('edit'), l: () => setLinkMode(), m: () => setTool('measure'), n: () => setTool('note'), t: () => toggleStats() };
  function tools2dKey(event) {
    const action = toolKeys[event.key.toLowerCase()];
    if (action) {
      event.preventDefault();
      action();
    }
  }

  /* Version compare: diff the shown map against a base (another map in the list or an
     imported JSON) by entity id. Added = green, removed = red dashed ghost of the old
     shape, moved/reshaped = amber with the old outline and a move arrow, field-only
     edits = amber dot. 2D only; the base is never written anywhere. */
  const DIFF_IGNORE = new Set(['_type']);

  function geometryOf(entity) {
    return JSON.stringify(entity.points || entity.center || null);
  }

  function computeDiff(current, base) {
    const now = indexData(current), before = indexData(base);
    const items = [];
    for (const [id, entity] of now) {
      const old = before.get(id);
      if (!old) { items.push({ kind: 'added', id, entity }); continue; }
      const moved = geometryOf(entity) !== geometryOf(old);
      const fields = unique([...Object.keys(entity), ...Object.keys(old)])
        .filter(key => !DIFF_IGNORE.has(key) && key !== 'points' && key !== 'center' && JSON.stringify(entity[key]) !== JSON.stringify(old[key]));
      if (!moved && !fields.length) continue;
      const a = centerOf(old), b = centerOf(entity);
      items.push({ kind: 'changed', id, entity, old, moved, shift: Math.hypot(b[0] - a[0], b[1] - a[1]), fields });
    }
    for (const [id, old] of before) if (!now.has(id)) items.push({ kind: 'removed', id, old });
    const order = { added: 0, changed: 1, removed: 2 };
    return items.sort((m, n) => order[m.kind] - order[n.kind] || String(m.id).localeCompare(String(n.id)));
  }

  function diffItems() {
    if (!state.compare) return [];
    if (state.compare.forKey !== state.key) {
      state.compare.items = computeDiff(state.data, state.compare.data);
      state.compare.forKey = state.key;
    }
    return state.compare.items;
  }

  function diffShape(entity, cls) {
    if (entity.center && !entity.points) return `<circle class="${cls}" cx="${entity.center[0]}" cy="${-entity.center[1]}" r="1"/>`;
    const points = entity.points || [];
    if (points.length < 2) return '';
    const open = entity._type === 'route' || entity._type === 'door' || entity._type === 'window' || points.length < 3;
    return open ? `<polyline class="${cls}" points="${svgPoint(points)}" fill="none"/>` : `<polygon class="${cls}" points="${svgPoint(points)}"/>`;
  }

  function diffOverlay() {
    let html = '';
    for (const item of diffItems()) {
      const entity = item.entity || item.old;
      if (!floorMatches(entity)) continue;
      if (item.kind === 'added') html += diffShape(item.entity, 'wb-diff-added');
      else if (item.kind === 'removed') html += `<g class="wb-hit" data-diff="${esc(item.id)}">${diffShape(item.old, 'wb-diff-removed')}<title>已删除：${esc(item.old.name || item.id)}</title></g>`;
      else if (item.moved) {
        html += diffShape(item.old, 'wb-diff-old') + diffShape(item.entity, 'wb-diff-changed');
        if (item.shift > .2) {
          const [a, b] = [centerOf(item.old), centerOf(item.entity)];
          html += `<line class="wb-diff-move" x1="${a[0]}" y1="${-a[1]}" x2="${b[0]}" y2="${-b[1]}" marker-end="url(#arrow-exit)"/>`;
        }
      } else {
        const [x, z] = centerOf(item.entity);
        html += `<circle class="wb-diff-dot" cx="${x}" cy="${-z}" r="${(labelSize() * .3).toFixed(2)}"/>`;
      }
    }
    return `<g pointer-events="visiblePainted">${html}</g>`;
  }

  function renderDiffPanel() {
    const panel = $('diffPanel');
    panel.hidden = !state.compare || !state.data;
    if (panel.hidden) return;
    const items = diffItems();
    const count = kind => items.filter(item => item.kind === kind).length;
    const tag = { added: '+', removed: '−', changed: '~' };
    const detail = item => {
      if (item.kind === 'added') return typeLabel(item.entity._type);
      if (item.kind === 'removed') return typeLabel(item.old._type);
      return [item.moved ? (item.shift > .2 ? `移动 ${num(item.shift)} m` : '形状') : '', item.fields.join('、')].filter(Boolean).join(' · ');
    };
    panel.innerHTML = `<div class="counts"><span style="color:#2e8a4f">+${count('added')} 新增</span><span style="color:var(--danger)">−${count('removed')} 删除</span><span style="color:var(--amber)">~${count('changed')} 变更</span></div>`
      + (items.length ? items.slice(0, 300).map(item => `<button type="button" data-diff-id="${esc(item.id)}" data-diff-kind="${item.kind}"><b class="wb-diff-tag ${item.kind}">${tag[item.kind]}</b><span>${esc((item.entity || item.old).name || item.id)}</span><small>${esc(detail(item))}</small></button>`).join('')
        : '<p class="wb-hint">两版没有差异</p>');
  }

  function setCompare(base, key) {
    state.compare = base ? { data: base, key, items: [], forKey: null } : null;
    const params = new URLSearchParams(location.hash.replace(/^#/, ''));
    if (key && maps[key]) params.set('cmp', key); else params.delete('cmp');
    history.replaceState(null, '', `${location.pathname}${location.search}#${params}`);
    renderCompareSelect();
    renderDiffPanel();
    render();
    if (state.selected) inspect(state.selected);
  }

  // The compare popover (2D tool bar): base picker and the change list.
  function toggleComparePop(force) {
    const pop = $('comparePop');
    pop.hidden = !(force ?? pop.hidden);
    $('compareBtn').setAttribute('aria-expanded', String(!pop.hidden));
    syncCompareBtn();
  }

  function syncCompareBtn() {
    const on = !!state.compare || !$('comparePop').hidden;
    $('compareBtn').classList.toggle('active', on);
    $('compareBtn').setAttribute('aria-pressed', String(!!state.compare));
  }

  // Compare bases that live only in this session (not maps in the list).
  const SESSION_BASES = ['__initial'];

  function renderCompareSelect() {
    const select = $('compareSelect');
    const options = Object.keys(maps).filter(key => key !== state.key)
      .map(key => `<option value="${esc(key)}">${esc((maps[key].meta?.title || key))}</option>`);
    const diskInit = state.desktopFiles.get(state.key)?.initialData;
    const initialOpt = diskInit ? '<option value="__initial">（打开时初版）</option>' : '';
    let prevOpt = '';
    const imported = state.compare && !SESSION_BASES.includes(state.compare.key) && !maps[state.compare.key]
      ? `<option value="__file">（导入）${esc(state.compare.data.meta?.title || '基准 JSON')}</option>` : '';
    select.innerHTML = `<option value="">不对比</option>${prevOpt}${initialOpt}${imported}${options.join('')}`;
    select.value = state.compare ? (SESSION_BASES.includes(state.compare.key) || maps[state.compare.key] ? state.compare.key : '__file') : '';
    syncCompareBtn();
  }

  // Centre on a removed entity's old shape (it no longer exists to be selected).
  function showRemoved(id) {
    const item = diffItems().find(entry => entry.id === id && entry.kind === 'removed');
    const box = item && bboxOf(item.old);
    if (!box) return;
    state.view.x = (box.minX + box.maxX) / 2 - state.view.w / 2;
    state.view.y = -(box.minZ + box.maxZ) / 2 - state.view.h / 2;
    applyView();
    toast(`已删除：${item.old.name || id}（基准里的位置）`);
  }

  /* 2D review tools: measure (M), annotate (N), stats (T). Tools take over the map
     click while active; dragging still pans. Notes are kept per map in this browser
     (localStorage) until exported as reviewNotes in a copy of the map JSON. */
  const walkSpeed = () => (Number(state.data?.meta?.player?.walkSpeed) > 0 ? Number(state.data.meta.player.walkSpeed) : 4);

  function planPoint(event) {
    const local = new DOMPoint(event.clientX, event.clientY).matrixTransform($('map').getScreenCTM().inverse());
    return [+local.x.toFixed(2), +(-local.y).toFixed(2)];
  }

  function syncUndoBtn() {
    const btn = $('undoBtn');
    if (btn) btn.hidden = !state.undoStack.length;
  }

  function pushUndoSnapshot() {
    if (!state.data) return;
    state.undoStack.push(JSON.parse(JSON.stringify(state.data)));
    if (state.undoStack.length > 30) state.undoStack.shift();
    state.redoStack = [];
    syncUndoBtn();
  }

  function parseNum(value, min = -Infinity, max = Infinity) {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    if (!Number.isFinite(n)) return null;
    return Math.max(min, Math.min(max, n));
  }

  function syncMovableCrateHomeFromPoints(ent) {
    const G = window.WorkbenchGeometry;
    const isMovable = Boolean(ent?.movable?.enabled || G?.normalizeMovableObject?.(ent)?.enabled);
    if (!isMovable || !Array.isArray(ent?.points) || !ent.points.length) return;
    if (!ent.movable || typeof ent.movable !== 'object') ent.movable = { enabled: true };
    const c = centerOf(ent);
    const b = bboxOf(ent);
    const baseH = Number.isFinite(ent.baseHeight) ? ent.baseHeight : 0;
    ent.movable.initialPosition = [Number(c[0].toFixed(2)), Number(c[1].toFixed(2)), Number(baseH.toFixed(2))];
    ent.movable.resetPosition = [...ent.movable.initialPosition];
    if (b) {
      ent.movable.width = Number(Math.max(0.2, b.maxX - b.minX).toFixed(2));
      ent.movable.depth = Number(Math.max(0.2, b.maxZ - b.minZ).toFixed(2));
    }
    if (Number.isFinite(ent.height) && ent.height > 0) {
      ent.movable.height = Number(ent.height.toFixed(2));
    }
  }

  function commitMapMutation(reason = 'edit') {
    if (!state.data) return;
    if (state.key) maps[state.key] = state.data;
    // Automatically reground terrain-bound entities & invalidate affected story node reviews on map edits
    if (reason !== 'undo' && reason !== 'redo') {
      if (state.data.terrain?.surfaces?.length && window.WorkbenchTerrain?.regroundEntitiesOnTerrain) {
        if (reason.includes('terrain') || reason === 'edit-drag' || reason === 'edit-resize' || reason === 'edit-props' || reason.startsWith('place-')) {
          window.WorkbenchTerrain.regroundEntitiesOnTerrain(state.data);
        }
      }
      if (Array.isArray(state.data.storyNodes) && state.data.storyNodes.length && window.WorkbenchNextGen?.invalidateAffectedStoryReviews) {
        window.WorkbenchNextGen.invalidateAffectedStoryReviews(state.undoStack.at(-1) || state.data, state.data);
      }
    }
    state.validation = validate(state.data);
    invalidateGeometryCaches();
    renderFloors();
    render();
    renderPacing();
    renderHealth();
    renderSummary();
    renderOutline();
    const isPropEdit = ['edit-props', 'edit-state-props', 'edit-drag', 'edit-resize'].includes(reason);
    if (state.selected && indexData(state.data).has(state.selected)) inspect(state.selected, { preserveDom: isPropEdit });
    else {
      state.selected = null;
      inspect(null);
    }
    // Preserve active state preview overrides during property edits so editing a state never snaps back to initialState.
    view3d?.resetPlaytest?.(true, { keepOverrides: isPropEdit });
    view3d?.sync();
    window.dispatchEvent(new CustomEvent('workbench:map-mutated', { detail: { key: state.key, data: state.data, reason } }));
  }

  function undoEdit() {
    if (!state.undoStack.length) return;
    if (state.data) {
      state.redoStack.push(JSON.parse(JSON.stringify(state.data)));
      if (state.redoStack.length > 30) state.redoStack.shift();
    }
    state.data = state.undoStack.pop();
    syncUndoBtn();
    commitMapMutation('undo');
    toast('已撤销上一步编辑');
  }

  function redoEdit() {
    if (!state.redoStack.length) return;
    if (state.data) {
      state.undoStack.push(JSON.parse(JSON.stringify(state.data)));
      if (state.undoStack.length > 30) state.undoStack.shift();
    }
    state.data = state.redoStack.pop();
    syncUndoBtn();
    commitMapMutation('redo');
    toast('已重做编辑');
  }

  function snapCoord(v, free = false) {
    if (free) return Number(v.toFixed(2));
    return Number((Math.round(v * 4) / 4).toFixed(2));
  }

  function snapGrid(v, free = false, step = 0.5) {
    if (free) return Number(v.toFixed(2));
    return Number((Math.round(v / step) * step).toFixed(2));
  }

  function emitToolChanged() {
    window.dispatchEvent(new CustomEvent('workbench:tool-changed', {
      detail: {
        tool: state.tool,
        placeKind: state.placeKind,
        linkSourceId: state.linkSourceId,
        selected: state.selected,
        mode: state.mode,
      },
    }));
  }

  function activeEditFloorId() {
    const floors = state.data?.floors || [];
    if (state.selected) {
      const sel = indexData(state.data).get(state.selected);
      const fid = sel?.floorId || sel?.fromFloorId;
      if (fid && floorSelected(fid) && floors.some(f => f.id === fid)) return fid;
    }
    const selFloors = selectedFloorIds();
    if (!isAllFloors() && selFloors.length) return selFloors[0];
    return floors[0]?.id || '1F';
  }

  function makeUniqueId(prefix) {
    const used = new Set();
    for (const f of state.data?.floors || []) if (f.id) used.add(f.id);
    for (const e of allEntities(state.data || {})) if (e.id) used.add(e.id);
    for (const n of state.data?.reviewNotes || []) if (n.id) used.add(n.id);
    for (let i = 1; i < 10000; i++) {
      const candidate = `${prefix}_${i}`;
      if (!used.has(candidate)) return candidate;
    }
    return `${prefix}_${Date.now()}`;
  }

  function ensureBoundsInclude(points) {
    if (!state.data?.meta) return;
    const b = state.data.meta.bounds || (state.data.meta.bounds = { minX: -10, minZ: -10, maxX: 40, maxZ: 40 });
    const pad = 2;
    for (const pt of points || []) {
      if (!Array.isArray(pt) || pt.length < 2) continue;
      if (pt[0] < b.minX) b.minX = Math.floor(pt[0] - pad);
      if (pt[0] > b.maxX) b.maxX = Math.ceil(pt[0] + pad);
      if (pt[1] < b.minZ) b.minZ = Math.floor(pt[1] - pad);
      if (pt[1] > b.maxZ) b.maxZ = Math.ceil(pt[1] + pad);
    }
  }

  function isAxisRect(points) {
    if (!Array.isArray(points) || points.length !== 4) return null;
    const xs = points.map(p => Number(p[0]));
    const zs = points.map(p => Number(p[1]));
    const minX = Math.min(...xs), maxX = Math.max(...xs);
    const minZ = Math.min(...zs), maxZ = Math.max(...zs);
    if (!(maxX > minX + 1e-4 && maxZ > minZ + 1e-4)) return null;
    const ok = points.every(p => (Math.abs(p[0] - minX) < 1e-3 || Math.abs(p[0] - maxX) < 1e-3) &&
      (Math.abs(p[1] - minZ) < 1e-3 || Math.abs(p[1] - maxZ) < 1e-3));
    return ok ? { minX, maxX, minZ, maxZ } : null;
  }

  function rectPoints(minX, minZ, maxX, maxZ) {
    const r = v => Number(v.toFixed(2));
    return [[r(minX), r(minZ)], [r(maxX), r(minZ)], [r(maxX), r(maxZ)], [r(minX), r(maxZ)]];
  }

  function findRoomAtPoint(pt, floorId) {
    return (state.data?.rooms || []).find(room =>
      room.floorId === floorId && Array.isArray(room.points) && room.points.length >= 3 && pointInPoly(pt, room.points)
    ) || null;
  }

  function findRawEntity(id) {
    if (!state.data || !id) return null;
    const map = [
      ['room', state.data.rooms],
      ['terrain', state.data.terrain?.surfaces],
      ['object', state.data.objects],
      ['enemy', state.data.enemies],
      ['door', state.data.doors],
      ['window', state.data.windows],
      ['route', state.data.routes],
      ['stairs', state.data.stairs],
      ['water', state.data.water],
      ['link', state.data.links],
      ['event', state.data.events],
    ];
    for (const [type, list] of map) {
      if (!Array.isArray(list)) continue;
      const found = list.find(item => item.id === id);
      if (found) return { type, list, entity: found };
    }
    return null;
  }

  const PLACE_LABELS = {
    room: '房间',
    terrain: '自由地块',
    wall: '独立墙体',
    door: '门',
    window: '窗户',
    cover: '掩体',
    interaction: '机关开关',
    'trigger-zone': '触发区/踏板',
    gate: '可开闭闸门',
    loot: '补给/宝箱',
    enemy: '敌人',
    stairs: '楼梯',
    ladder: '竖直梯子',
    extract: '撤离点',
  };

  function placeEntityAt(kind, pt, opts = {}) {
    if (!state.data || !kind || !Array.isArray(pt)) return null;
    const floors = state.data.floors || [];
    const floorId = (opts.floorId && floors.some(f => f.id === opts.floorId)) ? opts.floorId : activeEditFloorId();
    const cx = snapGrid(pt[0], false, 0.5);
    const cz = snapGrid(pt[1], false, 0.5);
    let created = null;
    let ptsForBounds = [[cx, cz]];
    let extraNote = '';

    if (kind === 'room') {
      pushUndoSnapshot();
      const id = makeUniqueId('room');
      const idx = id.split('_').pop();
      const pts = rectPoints(cx - 4, cz - 3, cx + 4, cz + 3);
      // New rooms state their architecture explicitly (indoor + covered); walls follow the storey
      // height. The inspector's 建筑结构 section can add the matching roof in one click.
      created = {
        id,
        name: `新房间 ${idx}`,
        floorId,
        status: 'planned',
        spaceType: 'indoor',
        roofCoverage: 'covered',
        beat: '自定义区域',
        role: '探索与遭遇区',
        color: '#e8e2d3',
        points: pts,
      };
      (state.data.rooms ||= []).push(created);
      ptsForBounds = pts;
    } else if (kind === 'window') {
      // Windows snap onto the nearest room edge exactly like doors (shared wall-opening locator).
      const projected = projectDoorToRoomEdge({ floorId, width: 1.6 }, pt, state.data);
      if (!projected) {
        toast('请点击在房间墙边附近放置窗户（4m 内自动贴墙）');
        return null;
      }
      pushUndoSnapshot();
      const id = makeUniqueId('win');
      const idx = id.split('_').pop();
      created = {
        id,
        name: `窗户 ${idx}`,
        floorId,
        width: 1.6,
        sillHeight: .9,
        height: 1.2,
        points: projected,
      };
      (state.data.windows ||= []).push(created);
      ptsForBounds = projected;
    } else if (kind === 'door') {
      const projected = projectDoorToRoomEdge({ floorId, width: 2.2 }, pt, state.data);
      if (!projected) {
        toast('请点击在房间墙边附近放置门（4m 内自动贴墙）');
        return null;
      }
      pushUndoSnapshot();
      const id = makeUniqueId('door');
      const idx = id.split('_').pop();
      created = {
        id,
        name: `门 ${idx}`,
        floorId,
        width: 2.2,
        height: 2.6,
        initial: 'open',
        points: projected,
      };
      (state.data.doors ||= []).push(created);
      ptsForBounds = projected;
    } else if (kind === 'terrain') {
      pushUndoSnapshot();
      const id = makeUniqueId('ts');
      const idx = id.split('_').pop();
      const T = window.WorkbenchTerrain;
      const floorObj = (state.data.floors || []).find(f => f.id === floorId);
      const baseElev = Number.isFinite(floorObj?.elevation) ? floorObj.elevation : 0;
      const baseHull = [[cx - 6, cz - 4.5], [cx + 5.5, cz - 5], [cx + 7, cz + 1], [cx + 3, cz + 5.5], [cx - 4.5, cz + 4.8], [cx - 7, cz - 0.5]];
      const pts = T?.noisyPolygon ? T.noisyPolygon(baseHull, { levels: 1, amplitude: 0.14, seed: Date.now() & 0xffff }) : baseHull;
      created = {
        id,
        name: `自由地块 ${idx}`,
        kind: 'ground',
        walkable: true,
        solid: true,
        layer: 0,
        borderStyle: 'open',
        elevation: baseElev,
        maxSlopeDeg: 40,
        points: pts,
        material: { color: '#7e9368' },
      };
      state.data.terrain ||= { surfaces: [], splines: [] };
      state.data.terrain.surfaces ||= [];
      state.data.terrain.surfaces.push(created);
      ptsForBounds = pts;
    } else if (['wall', 'cover', 'interaction', 'trigger-zone', 'pressure-plate', 'crate-light', 'crate-heavy', 'platform', 'loot', 'gate', 'extract'].includes(kind)) {
      pushUndoSnapshot();
      const presets = {
        wall: { prefix: 'wall', kind: 'wall', name: '独立墙体', hw: 2.0, hh: 0.25, solid: true, height: 2.8, wallType: 'wall', color: '#8f887d', note: '统一独立墙体：可放置在房间或自由地形上，共享碰撞、导航与属性编辑' },
        cover: { prefix: 'cov', kind: 'cover', name: '掩体', hw: 1.0, hh: 0.5, solid: true, height: 1.3 },
        interaction: { prefix: 'sw', kind: 'interaction', name: '机关开关', hw: 0.5, hh: 0.5, solid: false, height: 1.2, note: '3D 漫游走近按 F 键交互触发' },
        'trigger-zone': { prefix: 'tz', kind: 'trigger-zone', name: '触发区', hw: 1.0, hh: 1.0, solid: false, height: 0.08, color: '#2f8f8b', note: '可设为进入绊线、踩压踏板或占点读条区' },
        'pressure-plate': { prefix: 'pp', kind: 'pressure-plate', name: '压板', hw: 0.75, hh: 0.75, solid: false, height: 0.12, color: '#d98a2b', note: '支持持续按压 / 一次性锁存 / 切换模式，识别玩家与可移动箱子' },
        'crate-light': {
          prefix: 'crate', kind: 'movable-crate', name: '轻型箱子', hw: 0.5, hh: 0.5, solid: true, walkable: true, climbable: true, height: 1.0, color: '#c79348',
          movable: { enabled: true, weight: 10, pushable: true, carryable: true, activatesPressurePlate: true, pushSpeed: 2.4, carrySpeedMultiplier: 0.8, stackable: true },
          note: '1×1×1m 轻型箱：可推动（WASD）、可搬运（G）、可攀爬（E）、可压压板与堆叠',
        },
        'crate-heavy': {
          prefix: 'hcrate', kind: 'movable-crate', name: '重型箱子', hw: 0.6, hh: 0.6, solid: true, walkable: true, climbable: true, height: 1.0, color: '#7b6c5a',
          movable: { enabled: true, weight: 40, pushable: true, carryable: false, activatesPressurePlate: true, pushSpeed: 1.5, carrySpeedMultiplier: 0.6, stackable: true },
          note: '重型箱（40kg）：仅可推动，不可搬运，可压重压板与辅助攀爬',
        },
        platform: {
          prefix: 'plat', kind: 'platform', name: '高台', hw: 1.5, hh: 1.5, solid: true, walkable: true, climbable: true, height: 2.0, color: '#8f9b8c',
          note: '2.0m 高台：超出默认 1.2m 直接攀爬高度，可用 1m 箱子垫脚攀爬',
        },
        loot: { prefix: 'loot', kind: 'loot', name: '补给宝箱', hw: 0.5, hh: 0.5, solid: false, height: 0.9 },
        extract: { prefix: 'ext', kind: 'extract', name: '撤离点', hw: 1.0, hh: 1.0, solid: false, height: 0.25 },
        gate: {
          prefix: 'gate', kind: 'gate', name: '闸门', hw: 1.2, hh: 0.3, solid: true, height: 2.8,
          initialState: 'closed',
          states: [
            { id: 'closed', name: '关闭', solid: true, present: true },
            { id: 'open', name: '打开', solid: false, present: false },
          ],
        },
      };
      const p = presets[kind];
      const id = makeUniqueId(p.prefix);
      const idx = id.split('_').pop();
      const pts = rectPoints(cx - p.hw, cz - p.hh, cx + p.hw, cz + p.hh);
      created = {
        id,
        name: `${p.name} ${idx}`,
        floorId,
        kind: p.kind || kind,
        solid: p.solid,
        height: p.height,
        points: pts,
      };
      if (p.wallType) created.wallType = p.wallType;
      if (p.walkable) created.walkable = true;
      if (p.climbable) created.climbable = true;
      if (p.movable) created.movable = { ...p.movable, initialPosition: [cx, cz, 0], resetPosition: [cx, cz, 0] };
      if (p.color) created.color = p.color;
      if (p.note) created.note = p.note;
      if (p.initialState) created.initialState = p.initialState;
      if (p.states) created.states = p.states;
      // If placed on freeform terrain outside rooms, bind surfaceId & ground elevation automatically!
      if (!findRoomAtPoint([cx, cz], floorId) && state.data.terrain?.surfaces?.length && window.WorkbenchTerrain?.sampleSurfaceAt) {
        const hit = window.WorkbenchTerrain.sampleSurfaceAt(state.data, cx, cz, 0, { stepHeight: 16, allowDrop: true });
        if (hit && hit.walkable) {
          created.surfaceId = hit.surfaceId;
          created.elevation = Number(hit.y.toFixed(3));
        }
      }
      (state.data.objects ||= []).push(created);
      ptsForBounds = pts;
    } else if (kind === 'enemy') {
      const room = findRoomAtPoint([cx, cz], floorId) || findRoomAtPoint(pt, floorId);
      const tHit = !room && state.data.terrain?.surfaces?.length && window.WorkbenchTerrain?.sampleSurfaceAt
        ? (window.WorkbenchTerrain.sampleSurfaceAt(state.data, cx, cz, 0, { stepHeight: 16, allowDrop: true })
          || window.WorkbenchTerrain.sampleSurfaceAt(state.data, pt[0], pt[1], 0, { stepHeight: 16, allowDrop: true }))
        : null;
      if (!room && !(tHit && tHit.walkable)) {
        toast('敌人必须放在已有房间或可行走自由地形内部，请点击可行走区域');
        return null;
      }
      pushUndoSnapshot();
      const id = makeUniqueId('enemy');
      const idx = id.split('_').pop();
      const pos = (room ? findRoomAtPoint([cx, cz], floorId) : (tHit && tHit.walkable)) ? [cx, cz] : [Number(pt[0].toFixed(2)), Number(pt[1].toFixed(2))];
      created = {
        id,
        name: `敌人 ${idx}`,
        floorId: room ? room.floorId : floorId,
        ...(room ? { roomId: room.id } : { surfaceId: tHit.surfaceId, elevation: Number(tHit.y.toFixed(3)) }),
        enemyType: 'grunt',
        tier: 'normal',
        branch: 'main',
        center: pos,
      };
      (state.data.enemies ||= []).push(created);
      ptsForBounds = [pos];
    } else if (kind === 'stairs') {
      pushUndoSnapshot();
      const floors = (state.data.floors ||= []);
      const curIdx = Math.max(0, floors.findIndex(f => f.id === floorId));
      const curFloor = floors[curIdx] || { id: floorId, name: floorId, elevation: 0, height: 3.5 };
      let targetFloor = floors[curIdx + 1] || floors[curIdx - 1] || null;
      if (!targetFloor) {
        const nextId = floors.some(f => f.id === '2F') ? makeUniqueId('F') : '2F';
        targetFloor = {
          id: nextId,
          name: `${nextId}（自动新建）`,
          elevation: Number((curFloor.elevation + curFloor.height).toFixed(2)),
          height: curFloor.height || 3.5,
        };
        floors.push(targetFloor);
        floors.sort((a, b) => a.elevation - b.elevation);
        extraNote = `，并自动创建楼层 ${targetFloor.id}`;
      }
      const id = makeUniqueId('stairs');
      const idx = id.split('_').pop();
      const pts = rectPoints(cx - 2, cz - 1, cx + 2, cz + 1);
      created = {
        id,
        name: `楼梯 ${idx}`,
        fromFloorId: curFloor.id,
        toFloorId: targetFloor.id,
        direction: targetFloor.elevation >= curFloor.elevation ? 'up' : 'down',
        bottom: 'W',
        points: pts,
      };
      (state.data.stairs ||= []).push(created);
      ptsForBounds = pts;
    } else if (kind === 'ladder') {
      pushUndoSnapshot();
      const floors = (state.data.floors ||= []);
      const curIdx = Math.max(0, floors.findIndex(f => f.id === floorId));
      const curFloor = floors[curIdx] || { id: floorId, name: floorId, elevation: 0, height: 3.5 };
      let targetFloor = floors[curIdx + 1] || floors[curIdx - 1] || null;
      if (!targetFloor) {
        const nextId = floors.some(f => f.id === '2F') ? makeUniqueId('F') : '2F';
        targetFloor = {
          id: nextId,
          name: `${nextId}（自动新建）`,
          elevation: Number((curFloor.elevation + curFloor.height).toFixed(2)),
          height: curFloor.height || 3.5,
        };
        floors.push(targetFloor);
        floors.sort((a, b) => a.elevation - b.elevation);
        extraNote = `，并自动创建楼层 ${targetFloor.id}`;
      }
      const id = makeUniqueId('ladder');
      const idx = id.split('_').pop();
      const hw = 0.45, hd = 0.22;
      const pts = rectPoints(Number((cx - hw).toFixed(2)), Number((cz - hd).toFixed(2)), Number((cx + hw).toFixed(2)), Number((cz + hd).toFixed(2)));
      const lowF = targetFloor.elevation >= curFloor.elevation ? curFloor : targetFloor;
      const highF = targetFloor.elevation >= curFloor.elevation ? targetFloor : curFloor;
      created = {
        id,
        name: `梯子 ${idx}`,
        kind: 'ladder',
        floorId: lowF.id,
        fromFloorId: lowF.id,
        toFloorId: highF.id,
        mountSide: 'S',
        ladderWidth: 0.9,
        openingSize: 1.1,
        climbSpeed: 2.8,
        height: Number(Math.max(1.5, Math.abs(highF.elevation - lowF.elevation)).toFixed(2)),
        solid: false,
        walkable: false,
        climbable: true,
        npcClimbable: false,
        color: '#b8742a',
        points: pts,
        note: '竖直梯子：小尺寸地板开口，3D 漫游走近上下端按 E/F 可上下攀爬',
      };
      (state.data.objects ||= []).push(created);
      ptsForBounds = pts;
    }

    if (!created) return null;
    ensureBoundsInclude(ptsForBounds);
    commitMapMutation(`place-${kind}`);
    select(created.id);
    toast(`已放置 ${created.name}${extraNote}（可拖动/调大小，Ctrl+Z 撤销）`);
    return created;
  }

  function setPlaceMode(kind) {
    if (!kind) {
      if (state.tool === 'place') setTool(null);
      return;
    }
    if (state.tool === 'place' && state.placeKind === kind) {
      setTool(null);
      return;
    }
    state.placeKind = kind;
    state.linkSourceId = null;
    state.tool = 'place';
    syncToolButtons();
    if (state.tool !== 'note') closeNoteEditor();
    toast(`放置「${PLACE_LABELS[kind] || kind}」：点击地图空白处放置（按住 Shift 可连续放，Esc 退出）`);
    renderNotes();
    paintTools();
    emitToolChanged();
  }

  function setLinkMode(sourceId = null) {
    if (state.tool === 'link' && !sourceId) {
      setTool(null);
      return;
    }
    state.placeKind = null;
    state.tool = 'link';
    state.linkSourceId = sourceId || null;
    if (!state.layers.links) {
      state.layers.links = true;
      renderLayers();
    }
    syncToolButtons();
    closeNoteEditor();
    if (sourceId) {
      const src = indexData(state.data).get(sourceId);
      toast(`机关连线：已选触发源「${src?.name || sourceId}」，请点击目标 门 或 物件`);
    } else {
      toast('机关连线：第 1 步点击触发源（开关/物件/敌人/房间），第 2 步点击目标（门/闸门）');
    }
    render();
    emitToolChanged();
  }

  function setPatrolPickMode(enemyId) {
    const rec = enemyId ? findRawEntity(enemyId) : null;
    if (!rec || rec.type !== 'enemy') return;
    if (state.mode === '3d' && view3d?.isWalk?.()) view3d.setView?.('persp');
    state.placeKind = null;
    state.linkSourceId = null;
    state.tool = 'patrol-pick';
    state.patrolEnemyId = enemyId;
    syncToolButtons();
    closeNoteEditor();
    toast(`巡逻点选：请在 ${state.mode === '3d' ? '3D 或 2D 地图' : '2D 地图'}中点击「${rec.entity.name || enemyId}」要巡逻前往的位置（Esc 取消）`);
    emitToolChanged();
  }

  function handlePatrolPickClick(pt, opts = {}) {
    const eid = state.patrolEnemyId;
    const rec = eid ? findRawEntity(eid) : null;
    if (!rec || rec.type !== 'enemy' || !Array.isArray(pt)) {
      setTool(null, { silent: true });
      return;
    }
    const px = snapCoord(pt[0], false);
    const pz = snapCoord(pt[1], false);
    const hitRoom = (opts.floorId ? findRoomAtPoint([px, pz], opts.floorId) : null)
      || findRoomAtPoint([px, pz], activeEditFloorId())
      || findRoomAtPoint([px, pz], rec.entity.floorId);
    const surf = !hitRoom ? findTerrainSurfaceAtPoint([px, pz]) : null;
    if (!hitRoom && !surf) {
      toast('目标点需要位于某个房间内部或自由地形可行走地面上，请点击地面处');
      return;
    }
    updateEntityField(eid, {
      autoPatrol: true,
      patrolPoint: [px, pz],
      patrolFloorId: hitRoom ? hitRoom.floorId : (surf.floorId || rec.entity.floorId),
      patrolRoomId: hitRoom ? hitRoom.id : null,
    });
    state.patrolEnemyId = null;
    setTool('edit', { silent: true });
    toast(`已设置「${rec.entity.name || eid}」的巡逻目标点（${hitRoom ? (hitRoom.name || hitRoom.id) : (surf && surf.name || surf && surf.id)} · ${px}, ${pz}）`);
  }

  function findTerrainSurfaceAtPoint(pt, floorHint = null) {
    const surfaces = state.data?.terrain?.surfaces || [];
    for (const s of surfaces) {
      if (s.walkable === false || !Array.isArray(s.points) || s.points.length < 3) continue;
      if (floorHint && s.floorId && s.floorId !== floorHint) continue;
      const pts2 = s.points.map(p => [p[0], p[1]]);
      if (pointInPoly(pt, pts2)) return s;
    }
    return null;
  }

  function setNpcRoutePickMode(enemyId) {
    const rec = enemyId ? findRawEntity(enemyId) : null;
    if (!rec || rec.type !== 'enemy') return;
    if (state.mode === '3d' && view3d?.isWalk?.()) view3d.setView?.('persp');
    if (!rec.entity.behavior || typeof rec.entity.behavior !== 'object') {
      updateEntityField(enemyId, { behavior: { mode: 'lead' }, faction: rec.entity.faction || 'friendly' });
    }
    state.placeKind = null;
    state.linkSourceId = null;
    state.tool = 'npc-route-add';
    state.npcRouteEnemyId = enemyId;
    syncToolButtons();
    closeNoteEditor();
    toast(`路线点追加：在 2D 地图连续点击地面（房间或自由地形均可）为「${rec.entity.name || enemyId}」追加路线点，Esc 结束`);
    emitToolChanged();
  }

  function handleNpcRouteAddClick(pt) {
    const eid = state.npcRouteEnemyId;
    const rec = eid ? findRawEntity(eid) : null;
    if (!rec || rec.type !== 'enemy' || !Array.isArray(pt)) { setTool('edit', { silent: true }); return; }
    const px = snapCoord(pt[0], false), pz = snapCoord(pt[1], false);
    const hitRoom = findRoomAtPoint([px, pz], rec.entity.floorId);
    const surf = findTerrainSurfaceAtPoint([px, pz], rec.entity.floorId);
    if (!hitRoom && !surf) { toast('该位置不在可行走房间或地形地面上，请点击地面内部'); return; }
    const curRp = Array.isArray(rec.entity.behavior?.routePoints) ? [...rec.entity.behavior.routePoints] : [];
    curRp.push([px, pz]);
    const bPatch = { routePoints: curRp };
    if (!rec.entity.behavior?.mode || rec.entity.behavior.mode === 'idle') bPatch.mode = 'lead';
    updateEntityField(eid, { behavior: bPatch });
    ensureBoundsInclude([[px, pz]]);
    toast(`已追加路点 #${curRp.length} (${px}, ${pz}) · 继续点击追加，Esc 结束`);
  }

  function createMechanismLink({ fromId, toId, trigger, triggerType, triggerConfig, actions, require = 'all', targetState, name } = {}) {
    if (!state.data || !fromId || !toId || fromId === toId) return null;
    const fromRec = findRawEntity(fromId);
    const toRec = findRawEntity(toId);
    if (!fromRec || !['object', 'enemy', 'room', 'terrain'].includes(fromRec.type)) {
      toast('触发源必须是物件/开关、敌人或房间');
      return null;
    }
    if (!toRec || !['door', 'object'].includes(toRec.type)) {
      toast('目标必须是门或物件');
      return null;
    }
    pushUndoSnapshot();
    const notes = [];
    let resolvedState = targetState;
    if (toRec.type === 'door') {
      resolvedState = resolvedState === 'closed' ? 'closed' : 'open';
      if (resolvedState === 'open' && toRec.entity.initial !== 'closed') {
        toRec.entity.initial = 'closed';
        notes.push('门已自动设为初始关闭');
      }
    } else if (toRec.type === 'object') {
      if (!Array.isArray(toRec.entity.states) || toRec.entity.states.length < 2) {
        toRec.entity.initialState = 'closed';
        toRec.entity.states = [
          { id: 'closed', name: '关闭', solid: toRec.entity.solid !== false, present: true },
          { id: 'open', name: '打开', solid: false, present: false },
        ];
        notes.push('目标物件已自动添加“关闭/打开”双状态');
      }
      if (!resolvedState || !toRec.entity.states.some(s => s.id === resolvedState)) {
        const alt = toRec.entity.states.find(s => s.id !== toRec.entity.initialState);
        resolvedState = alt ? alt.id : toRec.entity.states[0].id;
      }
    }
    const G = window.WorkbenchGeometry;
    const resolvedType = triggerType || G.inferTriggerType({ from: [fromId], trigger }, state.data);
    const meta = (G.TRIGGER_TYPES || []).find(t => t.id === resolvedType);
    const link = {
      id: makeUniqueId('link'),
      name: name || `${fromRec.entity.name || fromId} → ${toRec.entity.name || toId}`,
      from: [fromId],
      to: [{ id: toId, state: resolvedState }],
      trigger: trigger || meta?.label || '按 F 交互',
      triggerType: resolvedType,
      require: require === 'any' ? 'any' : 'all',
    };
    if (triggerConfig && Object.keys(triggerConfig).length) link.triggerConfig = { ...triggerConfig };
    if (Array.isArray(actions) && actions.length) link.actions = actions.map(a => ({ ...a }));
    (state.data.links ||= []).push(link);
    if (!state.layers.links) {
      state.layers.links = true;
      renderLayers();
    }
    commitMapMutation('add-link');
    select(link.id);
    toast(`已建立触发连线：${link.name}${notes.length ? `（${notes.join('，')}）` : ''}`);
    return link;
  }

  // Unified trigger rule creator: door/object-state -> data.links[] (100% AI_MAP_SPEC v1),
  // pure scripted events (move_npc / alert_npc / spawn_npc / teleport_player / show_message) -> data.events[].
  function createTriggerRule({ fromId, triggerType, triggerConfig = {}, require = 'all', actionType, doorId, doorState = 'open', objectId, objectState, npcId, destRoomId, alertTargetId, patrol = false, message = '', name } = {}) {
    if (!state.data || !fromId) return null;
    const fromRec = findRawEntity(fromId);
    if (!fromRec || !['object', 'enemy', 'room', 'terrain'].includes(fromRec.type)) {
      toast('触发源必须是开关/物件、触发区、敌人或房间');
      return null;
    }
    const G = window.WorkbenchGeometry;
    const tType = triggerType || G.inferTriggerType({ from: [fromId] }, state.data);
    const tMeta = (G.TRIGGER_TYPES || []).find(t => t.id === tType);
    const cfg = { ...triggerConfig };
    if (actionType === 'set_door') {
      if (!doorId) { toast('请选择目标门'); return null; }
      if (doorState === 'toggle') {
        cfg.repeatable = true;
        cfg.toggle = true;
      }
      return createMechanismLink({
        fromId,
        toId: doorId,
        targetState: doorState === 'closed' ? 'closed' : 'open',
        triggerType: tType,
        trigger: tMeta?.label,
        triggerConfig: cfg,
        require,
        name,
      });
    }
    if (actionType === 'set_object_state') {
      if (!objectId) { toast('请选择目标机关/闸门'); return null; }
      return createMechanismLink({
        fromId,
        toId: objectId,
        targetState: objectState,
        triggerType: tType,
        trigger: tMeta?.label,
        triggerConfig: cfg,
        require,
        name,
      });
    }

    // Pure scripted event stored in data.events[]
    let action = null;
    let autoLabel = '';
    const notes = [];
    if (actionType === 'move_npc') {
      const npc = findRawEntity(npcId);
      const room = findRawEntity(destRoomId);
      if (!npc || npc.type !== 'enemy' || !room || room.type !== 'room') {
        toast('请选择要移动的 NPC/敌人 与目标房间');
        return null;
      }
      if (tType === 'kill' && fromId === npcId) {
        toast('敌人被击杀后无法移动自身：如需自动移动请在敌人属性面板开启「试玩时自动巡逻」，或选择房间/触发区/开关作为触发源');
        return null;
      }
      // Speed is intentionally omitted here so enemy's own `speed` property is the single authoritative source.
      action = { type: 'move_npc', targetId: npcId, toRoomId: destRoomId, patrol: Boolean(patrol) };
      autoLabel = `${fromRec.entity.name || fromId} → 移动 ${npc.entity.name || npcId} 至 ${room.entity.name || destRoomId}`;
    } else if (actionType === 'alert_npc') {
      const target = findRawEntity(alertTargetId || fromId);
      if (!target || !['enemy', 'room'].includes(target.type)) {
        toast('请选择要惊动的敌人或房间');
        return null;
      }
      action = target.type === 'room'
        ? { type: 'alert_npc', roomId: target.entity.id }
        : { type: 'alert_npc', targetId: target.entity.id };
      autoLabel = `${fromRec.entity.name || fromId} → 惊动警戒 ${target.entity.name || target.entity.id}`;
    } else if (actionType === 'spawn_npc') {
      const npc = findRawEntity(npcId);
      if (!npc || npc.type !== 'enemy') {
        toast('请选择要刷出的伏击敌人');
        return null;
      }
      pushUndoSnapshot();
      if (!npc.entity.initialHidden) {
        npc.entity.initialHidden = true;
        notes.push(`${npc.entity.name || npcId} 已设为初始潜伏隐藏`);
      }
      action = { type: 'spawn_npc', targetId: npcId };
      autoLabel = `${fromRec.entity.name || fromId} → 刷出伏击 ${npc.entity.name || npcId}`;
    } else if (actionType === 'teleport_player') {
      const room = findRawEntity(destRoomId);
      if (!room || room.type !== 'room') {
        toast('请选择传送目标房间');
        return null;
      }
      action = { type: 'teleport_player', toRoomId: destRoomId };
      autoLabel = `${fromRec.entity.name || fromId} → 传送至 ${room.entity.name || destRoomId}`;
    } else if (actionType === 'show_message') {
      const text = String(message || '').trim() || `${fromRec.entity.name || fromId} 已触发！`;
      action = { type: 'show_message', text };
      autoLabel = `${fromRec.entity.name || fromId} → 播报「${text.slice(0, 14)}」`;
    } else {
      toast('不支持的事件类型');
      return null;
    }

    if (actionType !== 'spawn_npc') pushUndoSnapshot();
    const ev = {
      id: makeUniqueId('evt'),
      name: name || autoLabel,
      from: [fromId],
      trigger: tMeta?.label || tType,
      triggerType: tType,
      require: require === 'any' ? 'any' : 'all',
      actions: [action],
    };
    if (Object.keys(cfg).length) ev.triggerConfig = cfg;
    (state.data.events ||= []).push(ev);
    if (!state.layers.links) {
      state.layers.links = true;
      renderLayers();
    }
    commitMapMutation('add-event');
    select(ev.id);
    toast(`已添加触发事件：${ev.name}${notes.length ? `（${notes.join('，')}）` : ''}`);
    return ev;
  }

  function removeMechanismLink(ruleId) {
    for (const [key, label] of [['links', '机关连线'], ['events', '触发事件']]) {
      const list = state.data?.[key];
      if (!Array.isArray(list)) continue;
      const idx = list.findIndex(item => item.id === ruleId);
      if (idx >= 0) {
        pushUndoSnapshot();
        const [removed] = list.splice(idx, 1);
        if (state.selected === ruleId) state.selected = null;
        commitMapMutation(`delete-${key === 'links' ? 'link' : 'event'}`);
        toast(`已删除${label}「${removed.name || ruleId}」`);
        return true;
      }
    }
    return false;
  }

  function toggleObjectSwitchStates(objId) {
    const rec = findRawEntity(objId);
    if (!rec || rec.type !== 'object') return false;
    pushUndoSnapshot();
    if (Array.isArray(rec.entity.states) && rec.entity.states.length >= 2) {
      delete rec.entity.states;
      delete rec.entity.initialState;
      delete state.overrides[objId];
      // Clean any links targeting this now-stateless object.
      if (Array.isArray(state.data.links)) {
        state.data.links = state.data.links
          .map(link => ({ ...link, to: (link.to || []).filter(t => t?.id !== objId) }))
          .filter(link => link.from?.length && link.to?.length);
      }
      commitMapMutation('object-states-off');
      toast(`已关闭「${rec.entity.name || objId}」的开关双状态`);
    } else {
      rec.entity.initialState = 'closed';
      rec.entity.states = [
        { id: 'closed', name: '关闭', solid: rec.entity.solid !== false, present: true },
        { id: 'open', name: '打开', solid: false, present: false },
      ];
      commitMapMutation('object-states-on');
      toast(`已为「${rec.entity.name || objId}」启用 关闭/打开 状态，可被机关连线控制`);
    }
    return true;
  }

  function handleLinkClick(targetId) {
    const ent = targetId ? indexData(state.data).get(targetId) : null;
    if (!state.linkSourceId) {
      if (!ent || !['object', 'enemy', 'room', 'terrain'].includes(ent._type)) {
        toast('第 1 步：请先点击作为触发源的 开关/物件、敌人 或 房间');
        return;
      }
      state.linkSourceId = ent.id;
      select(ent.id);
      paintTools();
      emitToolChanged();
      toast(`已选触发源「${ent.name || ent.id}」，第 2 步：请点击目标 门 或 物件`);
      return;
    }
    if (!ent) {
      state.linkSourceId = null;
      paintTools();
      emitToolChanged();
      toast('已取消选择触发源，请重新点击触发源');
      return;
    }
    if (ent.id === state.linkSourceId) {
      toast('触发源和目标不能是同一个元素，请点击目标 门 或 物件');
      return;
    }
    if (!['door', 'object'].includes(ent._type)) {
      toast('目标只能是 门 或 物件（如闸门/机关）');
      return;
    }
    const created = createMechanismLink({ fromId: state.linkSourceId, toId: ent.id });
    if (created) {
      state.linkSourceId = null;
      setTool('edit', { silent: true });
    }
  }

  function deleteEntity(id) {
    const rec = findRawEntity(id);
    if (!rec) return false;
    const roomCount = (state.data.rooms || []).length;
    const terrainCount = (state.data.terrain?.surfaces || []).length;
    if (rec.type === 'room' && roomCount <= 1 && terrainCount === 0) {
      toast('地图至少需要保留 1 个房间或自由地块，无法删除');
      return false;
    }
    if (rec.type === 'terrain' && terrainCount <= 1 && roomCount === 0) {
      toast('地图至少需要保留 1 个房间或自由地块，无法删除');
      return false;
    }
    if (rec.type === 'route' && rec.entity.kind === 'main' &&
        (state.data.routes || []).filter(r => r.kind === 'main').length <= 1) {
      toast('地图至少需要保留 1 条主线（main），无法删除');
      return false;
    }
    pushUndoSnapshot();
    const removedIds = new Set([id]);
    const idx = rec.list.findIndex(item => item.id === id);
    if (idx >= 0) rec.list.splice(idx, 1);
    if ((rec.type === 'room' || rec.type === 'terrain') && Array.isArray(state.data.enemies)) {
      state.data.enemies = state.data.enemies.filter(enemy => {
        if ((rec.type === 'room' && enemy.roomId === id) || (rec.type === 'terrain' && enemy.surfaceId === id)) {
          removedIds.add(enemy.id);
          return false;
        }
        return true;
      });
    }
    if (rec.type !== 'link' && Array.isArray(state.data.links)) {
      state.data.links = state.data.links
        .map(link => ({
          ...link,
          from: (link.from || []).filter(fid => !removedIds.has(fid)),
          to: (link.to || []).filter(t => !removedIds.has(t?.id)),
        }))
        .filter(link => link.from.length > 0 && link.to.length > 0);
    }
    if (rec.type !== 'event' && Array.isArray(state.data.events)) {
      state.data.events = state.data.events
        .map(ev => ({
          ...ev,
          from: (ev.from || []).filter(fid => !removedIds.has(fid)),
          actions: (ev.actions || []).filter(a => !removedIds.has(a?.targetId) && !removedIds.has(a?.toRoomId) && !removedIds.has(a?.roomId)),
        }))
        .filter(ev => ev.from.length > 0 && ev.actions.length > 0);
    }
    for (const note of state.data.reviewNotes || []) {
      if (removedIds.has(note.targetId)) note.targetId = '';
    }
    for (const rid of removedIds) delete state.overrides[rid];
    if (state.selected && removedIds.has(state.selected)) state.selected = null;
    if (state.linkSourceId && removedIds.has(state.linkSourceId)) state.linkSourceId = null;
    commitMapMutation(`delete-${rec.type}`);
    toast(`已删除 ${typeLabel(rec.type)}「${rec.entity.name || id}」（Ctrl+Z 可撤销）`);
    emitToolChanged();
    return true;
  }

  function duplicateEntity(id) {
    const rec = findRawEntity(id);
    if (!rec || !['room', 'terrain', 'object', 'enemy', 'stairs', 'water'].includes(rec.type)) return null;
    pushUndoSnapshot();
    const clone = JSON.parse(JSON.stringify(rec.entity));
    const prefix = rec.type === 'terrain' ? 'ts' : rec.type;
    clone.id = makeUniqueId(prefix);
    clone.name = `${rec.entity.name || rec.entity.id} 副本`;
    const dx = 2.0, dz = 2.0;
    if (rec.type === 'terrain' && window.WorkbenchTerrain?.transformSurface) {
      window.WorkbenchTerrain.transformSurface(clone, { dx, dz });
    } else if (Array.isArray(clone.points)) {
      clone.points = clone.points.map(p => (p.length >= 3 ? [Number((p[0] + dx).toFixed(2)), Number((p[1] + dz).toFixed(2)), p[2]] : [Number((p[0] + dx).toFixed(2)), Number((p[1] + dz).toFixed(2))]));
      if (Array.isArray(clone.states)) {
        for (const st of clone.states) {
          if (Array.isArray(st?.points)) st.points = st.points.map(p => [Number((p[0] + dx).toFixed(2)), Number((p[1] + dz).toFixed(2))]);
        }
      }
      if (clone.movable?.enabled) syncMovableCrateHomeFromPoints(clone);
    } else if (Array.isArray(clone.center)) {
      clone.center = [Number((clone.center[0] + dx).toFixed(2)), Number((clone.center[1] + dz).toFixed(2))];
    }
    rec.list.push(clone);
    if (Array.isArray(clone.points)) ensureBoundsInclude(clone.points);
    else if (Array.isArray(clone.center)) ensureBoundsInclude([clone.center]);
    commitMapMutation(`duplicate-${rec.type}`);
    select(clone.id);
    toast(`已复制 ${typeLabel(rec.type)}「${clone.name}」（Ctrl+Z 可撤销）`);
    return clone;
  }

  // One-click roof geometry for a room that declares covered / partial but has none. The roof is a
  // normal objects[kind="roof"] (the single source of roof geometry) at the declared ceiling height,
  // else the room's wall height; partial rooms get half the footprint to start from.
  function addRoofForRoom(roomId) {
    const rec = findRawEntity(roomId);
    if (!rec || rec.type !== 'room') return null;
    const G = window.WorkbenchGeometry;
    const room = rec.entity;
    const fh = G.floorHeightIn(state.data, room.floorId);
    const wallH = G.resolveRoomWallHeight(room, fh);
    const base = Number.isFinite(room.ceilingHeight) && room.ceilingHeight > 0 ? room.ceilingHeight : (wallH > 0 ? wallH : fh);
    const footprint = G.roomRoofFootprint(room.points, room.roofCoverage === 'partial');
    if (!footprint.ok) { toast(footprint.reason); return null; }
    const pts = footprint.points;
    pushUndoSnapshot();
    const created = {
      id: makeUniqueId('roof'),
      name: `${room.name || room.id} 屋顶`,
      kind: 'roof',
      floorId: room.floorId,
      solid: true,
      height: .2,
      baseHeight: Number(base.toFixed(2)),
      color: '#8f877a',
      points: pts,
    };
    (state.data.objects ||= []).push(created);
    commitMapMutation('add-roof');
    toast(`已为「${room.name || room.id}」生成屋顶（离地 ${num(created.baseHeight)} m，可在 2D/3D 中拖动缩放）`);
    return created;
  }

  function updateEntityField(id, patch = {}) {
    const rec = findRawEntity(id);
    if (!rec) return false;
    pushUndoSnapshot();
    const ent = rec.entity;
    let commitReason = 'edit-props';
    if (typeof patch.name === 'string') ent.name = patch.name.trim() || ent.id;
    if (typeof patch.note === 'string') {
      if (patch.note.trim()) ent.note = patch.note.trim();
      else delete ent.note;
    }
    if (rec.type === 'room') {
      if (Number.isFinite(patch.wallHeight) && patch.wallHeight >= 0) ent.wallHeight = Number(patch.wallHeight);
      else if (patch.wallHeight === null) delete ent.wallHeight; // follow the storey height again
      // Architecture semantics: explicit values only ('' clears), never inferred from the name.
      const G = window.WorkbenchGeometry;
      if (patch.spaceType !== undefined) {
        if ((G?.SPACE_TYPES || []).includes(patch.spaceType)) ent.spaceType = patch.spaceType;
        else if (patch.spaceType === '' || patch.spaceType === null) delete ent.spaceType;
      }
      if (patch.roofCoverage !== undefined) {
        if ((G?.ROOF_COVERAGES || []).includes(patch.roofCoverage)) ent.roofCoverage = patch.roofCoverage;
        else if (patch.roofCoverage === '' || patch.roofCoverage === null) delete ent.roofCoverage;
      }
      if (Number.isFinite(patch.ceilingHeight) && patch.ceilingHeight > 0) ent.ceilingHeight = Number(patch.ceilingHeight);
      else if (patch.ceilingHeight === null) delete ent.ceilingHeight;
      if (patch.edgeOverride && Number.isInteger(patch.edgeOverride.edgeIndex) && Array.isArray(ent.points)
        && patch.edgeOverride.edgeIndex >= 0 && patch.edgeOverride.edgeIndex < ent.points.length) {
        const { edgeIndex, type, height } = patch.edgeOverride;
        const list = (Array.isArray(ent.edgeOverrides) ? ent.edgeOverrides : []).filter(ov => ov?.edgeIndex !== edgeIndex);
        if ((G?.EDGE_TYPES || []).includes(type)) {
          const ov = { edgeIndex, type };
          if (type !== 'open' && Number.isFinite(height) && height > 0) ov.height = Number(height);
          list.push(ov);
          // The override is now the single source for this edge; drop a contradicting legacy openEdges entry.
          if (Array.isArray(ent.openEdges) && ent.openEdges.includes(edgeIndex)) {
            ent.openEdges = ent.openEdges.filter(i => i !== edgeIndex);
            if (!ent.openEdges.length) delete ent.openEdges;
          }
        } else if (Array.isArray(ent.openEdges) && ent.openEdges.includes(edgeIndex)) {
          // Back to "default": the edge follows wallHeight again.
          ent.openEdges = ent.openEdges.filter(i => i !== edgeIndex);
          if (!ent.openEdges.length) delete ent.openEdges;
        }
        list.sort((m, n) => m.edgeIndex - n.edgeIndex);
        if (list.length) ent.edgeOverrides = list;
        else delete ent.edgeOverrides;
      }
      if (typeof patch.beat === 'string') ent.beat = patch.beat.trim();
      if (typeof patch.role === 'string') ent.role = patch.role.trim();
      if (typeof patch.kind === 'string' && patch.kind.trim()) ent.kind = patch.kind.trim();
      if ((Number.isFinite(patch.width) && patch.width >= 1.5) || (Number.isFinite(patch.depth) && patch.depth >= 1.5)) {
        const b = bboxOf(ent);
        if (b && Array.isArray(ent.points) && ent.points.length === 4) {
          const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
          const nw = Number.isFinite(patch.width) && patch.width >= 1.5 ? Number(patch.width) : (b.maxX - b.minX);
          const nd = Number.isFinite(patch.depth) && patch.depth >= 1.5 ? Number(patch.depth) : (b.maxZ - b.minZ);
          ent.points = rectPoints(Number((cx - nw / 2).toFixed(2)), Number((cz - nd / 2).toFixed(2)), Number((cx + nw / 2).toFixed(2)), Number((cz + nd / 2).toFixed(2)));
          ensureBoundsInclude(ent.points);
        }
      }
      if (Number.isFinite(patch.rotateDelta) && Array.isArray(ent.points) && ent.points.length >= 3) {
        const deg = Number(patch.rotateDelta) * 15;
        const rad = deg * Math.PI / 180;
        const cx = ent.points.reduce((s, p) => s + p[0], 0) / ent.points.length;
        const cz = ent.points.reduce((s, p) => s + p[1], 0) / ent.points.length;
        const cos = Math.cos(rad), sin = Math.sin(rad);
        ent.points = ent.points.map(p => [
          Number((cx + (p[0] - cx) * cos - (p[1] - cz) * sin).toFixed(2)),
          Number((cz + (p[0] - cx) * sin + (p[1] - cz) * cos).toFixed(2)),
        ]);
        ensureBoundsInclude(ent.points);
      }
    } else if (rec.type === 'terrain') {
      const T = window.WorkbenchTerrain;
      if (typeof patch.kind === 'string' && (!T?.SURFACE_KINDS || T.SURFACE_KINDS.includes(patch.kind))) ent.kind = patch.kind;
      if (typeof patch.borderStyle === 'string' && (!T?.BORDER_STYLES || T.BORDER_STYLES.includes(patch.borderStyle))) ent.borderStyle = patch.borderStyle;
      if (typeof patch.walkable === 'boolean') ent.walkable = patch.walkable;
      if (typeof patch.solid === 'boolean') ent.solid = patch.solid;
      if (Number.isFinite(patch.layer)) ent.layer = Math.round(patch.layer);
      if (Number.isFinite(patch.maxSlopeDeg) && patch.maxSlopeDeg >= 5 && patch.maxSlopeDeg <= 85) ent.maxSlopeDeg = Number(patch.maxSlopeDeg);
      if (Number.isFinite(patch.elevation)) {
        const oldE = Number.isFinite(ent.elevation) ? ent.elevation : (Number.isFinite(ent.elevationProfile?.baseY) ? ent.elevationProfile.baseY : 0);
        const dy = Number(patch.elevation) - oldE;
        if (T?.transformSurface) T.transformSurface(ent, { dy });
        else ent.elevation = Number(patch.elevation);
        ent.elevation = Number(patch.elevation);
        if (ent.elevationProfile) ent.elevationProfile.baseY = Number(patch.elevation);
      }
      if (typeof patch.color === 'string' && patch.color.trim()) {
        ent.material = { ...(ent.material || {}), color: patch.color.trim() };
        ent.color = patch.color.trim();
      }
      if (Number.isFinite(patch.rotateDelta) || Number.isFinite(patch.rotateDeg)) {
        const deg = Number.isFinite(patch.rotateDeg) ? Number(patch.rotateDeg) : Number(patch.rotateDelta) * 15;
        if (T?.transformSurface) T.transformSurface(ent, { rotateDeg: deg });
        if (Array.isArray(ent.points)) ensureBoundsInclude(ent.points);
      }
      if (patch.terrainEdgeOverride && Number.isInteger(patch.terrainEdgeOverride.edgeIndex)) {
        const ei = String(patch.terrainEdgeOverride.edgeIndex);
        if (!ent.edgeOverrides || Array.isArray(ent.edgeOverrides)) {
          const map = {};
          if (Array.isArray(ent.edgeOverrides)) ent.edgeOverrides.forEach((ov, idx) => { if (ov) map[String(ov.edgeIndex ?? idx)] = ov; });
          ent.edgeOverrides = map;
        }
        if (!patch.terrainEdgeOverride.kind) delete ent.edgeOverrides[ei];
        else ent.edgeOverrides[ei] = { kind: patch.terrainEdgeOverride.kind, ...(Number.isFinite(patch.terrainEdgeOverride.height) ? { height: patch.terrainEdgeOverride.height } : {}) };
      }
      commitReason = 'edit-terrain';
    } else if (rec.type === 'door') {
      if (patch.initial === 'open' || patch.initial === 'closed') {
        ent.initial = patch.initial;
        delete state.overrides[id];
      }
      if (Number.isFinite(patch.height) && patch.height > 0) ent.height = Number(patch.height);
      if (Number.isFinite(patch.width) && patch.width > 0.3) {
        ent.width = Number(patch.width.toFixed(2));
        if (Array.isArray(ent.points) && ent.points.length === 2) {
          const [a, b] = ent.points;
          const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          const dx = b[0] - a[0], dz = b[1] - a[1];
          const len = Math.hypot(dx, dz) || 1;
          const half = ent.width / 2;
          ent.points = [
            [Number((mid[0] - (dx / len) * half).toFixed(2)), Number((mid[1] - (dz / len) * half).toFixed(2))],
            [Number((mid[0] + (dx / len) * half).toFixed(2)), Number((mid[1] + (dz / len) * half).toFixed(2))],
          ];
          ensureBoundsInclude(ent.points);
        }
      }
    } else if (rec.type === 'window') {
      if (Number.isFinite(patch.sillHeight) && patch.sillHeight >= 0) ent.sillHeight = Number(patch.sillHeight);
      if (Number.isFinite(patch.height) && patch.height > 0) ent.height = Number(patch.height);
      for (const key of ['frameColor', 'glassColor']) {
        if (typeof patch[key] === 'string' && /^#[0-9a-f]{6}$/i.test(patch[key])) ent[key] = patch[key];
        else if (patch[key] === null || patch[key] === '') delete ent[key];
      }
      if (Number.isFinite(patch.width) && patch.width > 0.3) {
        ent.width = Number(patch.width.toFixed(2));
        if (Array.isArray(ent.points) && ent.points.length === 2) {
          const [a, b] = ent.points;
          const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          const dx = b[0] - a[0], dz = b[1] - a[1];
          const len = Math.hypot(dx, dz) || 1;
          const half = ent.width / 2;
          ent.points = [
            [Number((mid[0] - (dx / len) * half).toFixed(2)), Number((mid[1] - (dz / len) * half).toFixed(2))],
            [Number((mid[0] + (dx / len) * half).toFixed(2)), Number((mid[1] + (dz / len) * half).toFixed(2))],
          ];
          ensureBoundsInclude(ent.points);
        }
      }
    } else if (rec.type === 'enemy') {
      if (['normal', 'elite', 'boss'].includes(patch.tier)) ent.tier = patch.tier;
      if (['main', 'optional'].includes(patch.branch)) ent.branch = patch.branch;
      if (typeof patch.enemyType === 'string' && patch.enemyType.trim()) ent.enemyType = patch.enemyType.trim();
      if (typeof patch.initialHidden === 'boolean') {
        if (patch.initialHidden) ent.initialHidden = true;
        else delete ent.initialHidden;
      }
      if (typeof patch.showSightRange === 'boolean') ent.showSightRange = patch.showSightRange;
      if (Number.isFinite(patch.facing)) ent.facing = ((Number(patch.facing) % 360) + 360) % 360;
      if (Number.isFinite(patch.sightRange) && patch.sightRange > 0) ent.sightRange = Number(patch.sightRange);
      if (Number.isFinite(patch.sightAngle) && patch.sightAngle > 5) ent.sightAngle = Math.min(180, Number(patch.sightAngle));
      if (Number.isFinite(patch.hp) && patch.hp > 0) ent.hp = Math.round(Number(patch.hp));
      if (Number.isFinite(patch.speed) && patch.speed > 0) ent.speed = Number(patch.speed);
      if (typeof patch.patrolLoop === 'boolean') ent.patrolLoop = patch.patrolLoop;
      if (patch.faction !== undefined && ['friendly', 'neutral', 'hostile'].includes(patch.faction)) ent.faction = patch.faction;
      if (patch.behavior !== undefined) {
        if (patch.behavior === null || patch.behavior.mode === '' || patch.behavior._clear === true) {
          delete ent.behavior;
        } else if (typeof patch.behavior === 'object' && !Array.isArray(patch.behavior)) {
          const merged = { ...(ent.behavior && typeof ent.behavior === 'object' ? ent.behavior : {}), ...patch.behavior };
          for (const [k, v] of Object.entries(merged)) if (v === null || v === undefined) delete merged[k];
          if (Array.isArray(merged.routePoints)) {
            merged.routePoints = merged.routePoints.map(p => Array.isArray(p) ? [Number(Number(p[0]).toFixed(2)), Number(Number(p[1]).toFixed(2)), ...(p.length > 2 && Number.isFinite(Number(p[2])) ? [Number(Number(p[2]).toFixed(2))] : [])] : p).filter(p => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]));
            if (!merged.routePoints.length) delete merged.routePoints;
          }
          if (!merged.mode) merged.mode = 'idle';
          ent.behavior = merged;
          if (merged.mode !== 'patrol' && ent.autoPatrol) ent.autoPatrol = false;
        }
      }
      if (patch.patrolPoint === null) {
        delete ent.patrolPoint;
        delete ent.patrolRoomId;
        delete ent.patrolFloorId;
        ent.autoPatrol = false;
      } else if (Array.isArray(patch.patrolPoint) && patch.patrolPoint.length >= 2 && Number.isFinite(Number(patch.patrolPoint[0])) && Number.isFinite(Number(patch.patrolPoint[1]))) {
        const px = Number(Number(patch.patrolPoint[0]).toFixed(2));
        const pz = Number(Number(patch.patrolPoint[1]).toFixed(2));
        ent.patrolPoint = [px, pz];
        const hitRm = findRoomAtPoint([px, pz], patch.patrolFloorId || ent.patrolFloorId || ent.floorId);
        if (hitRm) {
          ent.patrolRoomId = hitRm.id;
          ent.patrolFloorId = hitRm.floorId;
        } else if (typeof patch.patrolFloorId === 'string') {
          ent.patrolFloorId = patch.patrolFloorId;
        }
        ensureBoundsInclude([[px, pz]]);
      }
      if (patch.patrolRoomId === null || patch.patrolRoomId === '') {
        if (patch.patrolPoint === undefined) {
          delete ent.patrolRoomId;
          delete ent.patrolPoint;
          delete ent.patrolFloorId;
          ent.autoPatrol = false;
        }
      } else if (typeof patch.patrolRoomId === 'string') {
        const rm = (state.data.rooms || []).find(r => r.id === patch.patrolRoomId);
        if (rm) {
          ent.patrolRoomId = rm.id;
          ent.patrolFloorId = rm.floorId;
          if (!Array.isArray(patch.patrolPoint)) {
            const c = centerOf(rm);
            ent.patrolPoint = [Number(c[0].toFixed(2)), Number(c[1].toFixed(2))];
          }
        }
      }
      if (typeof patch.autoPatrol === 'boolean') {
        ent.autoPatrol = patch.autoPatrol;
        // If user turns on autoPatrol before picking a patrol point, assign a sensible in-room default point so patrol works immediately!
        if (patch.autoPatrol && !Array.isArray(ent.patrolPoint) && !ent.patrolRoomId && Array.isArray(ent.center)) {
          const ownRoom = (state.data.rooms || []).find(r => r.id === ent.roomId);
          let defPt = null;
          if (ownRoom && Array.isArray(ownRoom.points) && ownRoom.points.length >= 3) {
            const c = centerOf(ownRoom);
            if (Math.hypot(c[0] - ent.center[0], c[1] - ent.center[1]) >= 1.2 && pointInPoly(c, ownRoom.points)) {
              defPt = [Number(c[0].toFixed(2)), Number(c[1].toFixed(2))];
            } else {
              for (const [dx, dz] of [[3, 0], [-3, 0], [0, 3], [0, -3], [2, 0], [-2, 0], [0, 2], [0, -2]]) {
                const cand = [Number((ent.center[0] + dx).toFixed(2)), Number((ent.center[1] + dz).toFixed(2))];
                if (pointInPoly(cand, ownRoom.points)) { defPt = cand; break; }
              }
            }
          }
          if (defPt) {
            ent.patrolPoint = defPt;
            ent.patrolRoomId = ent.roomId;
            ent.patrolFloorId = ent.floorId;
          }
        }
      }
    } else if (rec.type === 'object') {
      const states = Array.isArray(ent.states) && ent.states.length ? ent.states : null;
      const activeStId = states ? (state.overrides[id] ?? ent.initialState ?? states[0].id) : null;
      const activeSt = states ? states.find(s => s.id === activeStId) : null;

      if (typeof patch.initialState === 'string' && states && states.some(s => s.id === patch.initialState)) {
        ent.initialState = patch.initialState;
        delete state.overrides[id];
      }
      if (patch.statePatch && typeof patch.statePatch === 'object' && states) {
        const targetSt = states.find(s => s.id === (patch.statePatch.stateId || activeStId));
        if (targetSt) {
          const sp = patch.statePatch;
          if (sp.clearOverrides === true) {
            for (const k of ['present', 'interactable', 'solid', 'walkable', 'climbable', 'height', 'baseHeight']) delete targetSt[k];
          } else {
            if (sp.interactable === null) delete targetSt.interactable;
            else if (typeof sp.interactable === 'boolean') targetSt.interactable = sp.interactable;
            if (sp.present === null) delete targetSt.present;
            else if (typeof sp.present === 'boolean') targetSt.present = sp.present;
            if (sp.solid === null) delete targetSt.solid;
            else if (typeof sp.solid === 'boolean') targetSt.solid = sp.solid;
            if (sp.walkable === null) delete targetSt.walkable;
            else if (typeof sp.walkable === 'boolean') targetSt.walkable = sp.walkable;
            if (sp.climbable === null) delete targetSt.climbable;
            else if (typeof sp.climbable === 'boolean') targetSt.climbable = sp.climbable;
            if (sp.height === null) delete targetSt.height;
            else if (Number.isFinite(sp.height) && (sp.height > 0 || ent.kind === 'wall' && sp.height === 0)) targetSt.height = Number(sp.height);
            if (sp.baseHeight === null) delete targetSt.baseHeight;
            else if (Number.isFinite(sp.baseHeight) && sp.baseHeight >= 0) targetSt.baseHeight = Number(sp.baseHeight);
          }
          commitReason = 'edit-state-props';
        }
      }

      // Base-layer properties ONLY mutate the base object (and movable defaults if enabled).
      // NEVER silently overwrite explicit states[] overrides so per-state differences stay intact.
      if (typeof patch.solid === 'boolean') {
        ent.solid = patch.solid;
        if (ent.movable && typeof ent.movable === 'object') ent.movable.solid = patch.solid;
      }
      if (typeof patch.walkable === 'boolean') {
        ent.walkable = patch.walkable;
        if (ent.movable && typeof ent.movable === 'object') ent.movable.walkable = patch.walkable;
      }
      if (typeof patch.climbable === 'boolean') {
        ent.climbable = patch.climbable;
        if (ent.movable && typeof ent.movable === 'object') ent.movable.climbable = patch.climbable;
      }
      if (ent.kind === 'wall' && patch.height === null) delete ent.height;
      if (Number.isFinite(patch.height) && (patch.height > 0 || ent.kind === 'wall' && patch.height === 0)) {
        ent.height = Number(patch.height);
      }
      if (Number.isFinite(patch.baseHeight) && patch.baseHeight >= 0) {
        ent.baseHeight = Number(patch.baseHeight);
      }
      if (Number.isFinite(patch.slopeDeg) && patch.slopeDeg >= 0) {
        ent.slopeDeg = Math.min(85, Number(patch.slopeDeg));
      }
      if (patch.wallType !== undefined) {
        if ((window.WorkbenchGeometry?.WALL_STYLES || []).includes(patch.wallType)) ent.wallType = patch.wallType;
        else if (patch.wallType === '' || patch.wallType === null) delete ent.wallType;
      }
      if (ent.kind === 'wall' && (state.data.floors || []).some(floor => floor.id === patch.floorId)) ent.floorId = patch.floorId;
      if (typeof patch.kind === 'string' && patch.kind.trim()) ent.kind = patch.kind.trim();
      if ((Number.isFinite(patch.width) && patch.width >= 0.2) || (Number.isFinite(patch.depth) && patch.depth >= 0.2)) {
        const b = bboxOf(ent);
        if (b) {
          const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
          const nw = Number.isFinite(patch.width) && patch.width >= 0.2 ? Number(patch.width) : (b.maxX - b.minX);
          const nd = Number.isFinite(patch.depth) && patch.depth >= 0.2 ? Number(patch.depth) : (b.maxZ - b.minZ);
          ent.points = rectPoints(Number((cx - nw / 2).toFixed(2)), Number((cz - nd / 2).toFixed(2)), Number((cx + nw / 2).toFixed(2)), Number((cz + nd / 2).toFixed(2)));
          if (activeSt && Array.isArray(activeSt.points) && activeSt.points.length >= 3) {
            const sb = bboxOf({ points: activeSt.points });
            if (sb) {
              const scx = (sb.minX + sb.maxX) / 2, scz = (sb.minZ + sb.maxZ) / 2;
              activeSt.points = rectPoints(Number((scx - nw / 2).toFixed(2)), Number((scz - nd / 2).toFixed(2)), Number((scx + nw / 2).toFixed(2)), Number((scz + nd / 2).toFixed(2)));
            }
          }
          ensureBoundsInclude(ent.points);
        }
      }
      const isMovableNow = Boolean(ent.movable?.enabled || window.WorkbenchGeometry?.normalizeMovableObject?.(ent)?.enabled);
      if (patch.movable && typeof patch.movable === 'object') {
        const prevM = ent.movable && typeof ent.movable === 'object' ? ent.movable : {};
        ent.movable = { ...prevM, ...patch.movable };
        if (ent.movable.enabled && !ent.kind) ent.kind = 'movable-crate';
        if (ent.movable.enabled) syncMovableCrateHomeFromPoints(ent);
      } else if (isMovableNow && (Number.isFinite(patch.width) || Number.isFinite(patch.depth) || Number.isFinite(patch.height) || Number.isFinite(patch.baseHeight))) {
        syncMovableCrateHomeFromPoints(ent);
      }
      // Vertical ladder specific fields (floor connection, 8-angle mountSide rotation, compact opening size, climb speed)
      if (ent.kind === 'ladder') {
        const G = window.WorkbenchGeometry;
        const floors = state.data.floors || [];
        const validDirs = G?.DIR8_ORDER || ['E', 'NE', 'N', 'NW', 'W', 'SW', 'S', 'SE'];
        if (patch.fromFloorId && floors.some(f => f.id === patch.fromFloorId)) {
          ent.fromFloorId = patch.fromFloorId;
          ent.floorId = patch.fromFloorId;
        }
        if (patch.toFloorId === '' || patch.toFloorId === null) {
          delete ent.toFloorId;
        } else if (patch.toFloorId && floors.some(f => f.id === patch.toFloorId)) {
          ent.toFloorId = patch.toFloorId;
        }
        if (Number.isFinite(patch.openingSize) && patch.openingSize >= 0.6) {
          ent.openingSize = Number(Math.min(2.8, patch.openingSize).toFixed(2));
        }
        if (Number.isFinite(patch.climbSpeed) && patch.climbSpeed >= 0.4) {
          ent.climbSpeed = Number(Math.min(12, patch.climbSpeed).toFixed(2));
        }
        if (typeof patch.npcClimbable === 'boolean') ent.npcClimbable = patch.npcClimbable;
        let nextMount = ent.mountSide || 'S';
        let needRebuildLadderPts = false;
        if (Number.isInteger(patch.rotateDelta) && patch.rotateDelta !== 0) {
          nextMount = G?.rotateDir8 ? G.rotateDir8(nextMount, patch.rotateDelta) : nextMount;
          ent.mountSide = nextMount;
          needRebuildLadderPts = true;
        } else if (typeof patch.mountSide === 'string' && validDirs.includes(patch.mountSide)) {
          nextMount = patch.mountSide;
          ent.mountSide = nextMount;
          needRebuildLadderPts = true;
        }
        if (Number.isFinite(patch.ladderWidth) && patch.ladderWidth >= 0.5) {
          ent.ladderWidth = Number(Math.min(2.4, patch.ladderWidth).toFixed(2));
          needRebuildLadderPts = true;
        }
        if (needRebuildLadderPts && Array.isArray(ent.points) && ent.points.length >= 3) {
          const vec = G?.dir8Vector ? G.dir8Vector(nextMount) : [0, -1];
          const [nx, nz] = vec || [0, -1];
          const tx = -nz, tz = nx;
          let cx = 0, cz = 0;
          for (const p of ent.points) { cx += p[0]; cz += p[1]; }
          cx /= ent.points.length; cz /= ent.points.length;
          const hw = Math.max(0.28, (Number(ent.ladderWidth) || 0.9) / 2);
          const hd = 0.22;
          const r2 = v => Number(v.toFixed(2));
          ent.points = [
            [r2(cx - tx * hw - nx * hd), r2(cz - tz * hw - nz * hd)],
            [r2(cx + tx * hw - nx * hd), r2(cz + tz * hw - nz * hd)],
            [r2(cx + tx * hw + nx * hd), r2(cz + tz * hw + nz * hd)],
            [r2(cx - tx * hw + nx * hd), r2(cz - tz * hw + nz * hd)],
          ];
          ensureBoundsInclude(ent.points);
        }
      }
    } else if (rec.type === 'stairs') {
      const G = window.WorkbenchGeometry;
      const floors = state.data.floors || [];
      const validDirs = G?.DIR8_ORDER || ['E', 'NE', 'N', 'NW', 'W', 'SW', 'S', 'SE'];
      const oldBottom = ent.bottom;
      if (patch.fromFloorId && floors.some(f => f.id === patch.fromFloorId)) ent.fromFloorId = patch.fromFloorId;
      if (patch.toFloorId && floors.some(f => f.id === patch.toFloorId)) ent.toFloorId = patch.toFloorId;
      let nextBottom = ent.bottom;
      if (Number.isInteger(patch.rotateDelta) && patch.rotateDelta !== 0) {
        nextBottom = G?.rotateDir8 ? G.rotateDir8(ent.bottom || 'W', patch.rotateDelta) : (ent.bottom || 'W');
        ent.bottom = nextBottom;
      } else if (validDirs.includes(patch.bottom)) {
        nextBottom = patch.bottom;
        ent.bottom = nextBottom;
      }
      const resizeRequested = (Number.isFinite(patch.stairLength) && patch.stairLength >= 0.8)
        || (Number.isFinite(patch.stairWidth) && patch.stairWidth >= 0.6);
      if ((nextBottom && nextBottom !== oldBottom) || resizeRequested) {
        const rotated = G?.rotateStairPoints
          ? G.rotateStairPoints(ent, nextBottom || 'W', oldBottom, patch.stairLength, patch.stairWidth)
          : null;
        if (rotated) {
          ent.points = rotated;
          ensureBoundsInclude(rotated);
        }
      }
      const fromF = floors.find(f => f.id === ent.fromFloorId);
      const toF = floors.find(f => f.id === ent.toFloorId);
      if (fromF && toF) ent.direction = toF.elevation >= fromF.elevation ? 'up' : 'down';
    } else if (rec.type === 'link' || rec.type === 'event') {
      if (typeof patch.trigger === 'string') ent.trigger = patch.trigger.trim();
      if (typeof patch.triggerType === 'string') {
        ent.triggerType = patch.triggerType;
        const meta = (window.WorkbenchGeometry?.TRIGGER_TYPES || []).find(t => t.id === patch.triggerType);
        if (meta && !patch.trigger) ent.trigger = meta.label;
      }
      if (patch.triggerConfig && typeof patch.triggerConfig === 'object') {
        const mergedCfg = { ...(ent.triggerConfig || {}) };
        for (const [k, v] of Object.entries(patch.triggerConfig)) {
          if (v === null) delete mergedCfg[k];
          else if (v !== undefined) mergedCfg[k] = v;
        }
        // Keep plateMode, toggle, and explicit boolean releaseReset 100% consistent (NEVER drop false or 0!)
        if (patch.triggerConfig.plateMode) {
          mergedCfg.plateMode = patch.triggerConfig.plateMode;
          mergedCfg.releaseReset = patch.triggerConfig.plateMode === 'hold';
          mergedCfg.toggle = patch.triggerConfig.plateMode === 'toggle';
        } else if (typeof patch.triggerConfig.releaseReset === 'boolean') {
          mergedCfg.releaseReset = patch.triggerConfig.releaseReset;
          mergedCfg.plateMode = patch.triggerConfig.releaseReset ? 'hold' : 'latch';
          mergedCfg.toggle = false;
        }
        if (Object.keys(mergedCfg).length) ent.triggerConfig = mergedCfg;
        else delete ent.triggerConfig;
      }
      if (patch.require === 'all' || patch.require === 'any') ent.require = patch.require;
      const toIdx = Number.isInteger(patch.toIndex) && patch.toIndex >= 0 ? patch.toIndex : 0;
      if (typeof patch.targetId === 'string' && patch.targetId.trim()) {
        if (!Array.isArray(ent.to)) ent.to = [];
        const newTgtId = patch.targetId.trim();
        const prevEntry = ent.to[toIdx] || {};
        let nextSt = typeof patch.targetState === 'string' ? patch.targetState : prevEntry.state;
        const tgtDoor = (state.data.doors || []).find(d => d.id === newTgtId);
        const tgtObj = (state.data.objects || []).find(o => o.id === newTgtId);
        if (tgtDoor) {
          if (!['open', 'closed'].includes(nextSt)) nextSt = tgtDoor.initial === 'closed' ? 'open' : 'closed';
        } else if (tgtObj && Array.isArray(tgtObj.states) && tgtObj.states.length) {
          if (!tgtObj.states.some(s => s.id === nextSt)) {
            const alt = tgtObj.states.find(s => s.id !== tgtObj.initialState) || tgtObj.states[0];
            nextSt = alt.id;
          }
        } else if (!nextSt) {
          nextSt = 'open';
        }
        ent.to[toIdx] = { id: newTgtId, state: nextSt };
      } else if (typeof patch.targetState === 'string' && Array.isArray(ent.to) && ent.to[toIdx]) {
        ent.to[toIdx].state = patch.targetState;
      }
      if (typeof patch.actionType === 'string' && Array.isArray(ent.actions) && ent.actions[0]) {
        const prev = ent.actions[0];
        const next = { type: patch.actionType };
        const carryTarget = ['move_npc', 'alert_npc', 'spawn_npc', 'set_vfx', 'set_art_visible', 'set_npc_behavior', 'start_npc_behavior', 'pause_npc_behavior', 'resume_npc_behavior', 'damage_npc', 'set_door', 'set_object_state'].includes(patch.actionType);
        if (carryTarget && prev.targetId) next.targetId = prev.targetId;
        if (patch.actionType === 'show_message') next.text = prev.text || '提示信息';
        if (patch.actionType === 'set_door' || patch.actionType === 'set_object_state') next.state = prev.state || 'open';
        if (patch.actionType === 'play_cutscene') next.cutsceneId = prev.cutsceneId || (state.data.cutscenes || [])[0]?.id || '';
        if (patch.actionType === 'complete_node' || patch.actionType === 'unlock_node') next.nodeId = prev.nodeId || prev.targetId || (state.data.storyNodes || [])[0]?.id || '';
        if (patch.actionType === 'set_npc_behavior' || patch.actionType === 'start_npc_behavior') next.mode = ['lead', 'follow', 'wait', 'escort', 'idle', 'patrol'].includes(prev.mode) ? prev.mode : 'follow';
        if (patch.actionType === 'damage_npc') next.damage = prev.damage || 25;
        if (patch.actionType === 'damage_area') { next.at = prev.at || [0, 0]; next.radius = prev.radius || 3; }
        if (patch.actionType === 'set_camera_mode') next.mode = prev.mode === 'isometric_arpg' ? 'isometric_arpg' : 'first_person';
        if (patch.actionType === 'spawn_wave') next.enemyIds = prev.enemyIds || [];
        ent.actions[0] = next;
      }
      if (patch.actionPatch && typeof patch.actionPatch === 'object' && Array.isArray(ent.actions)) {
        const aIdx = Number.isInteger(patch.actionIndex) && patch.actionIndex >= 0 ? patch.actionIndex : 0;
        if (ent.actions[aIdx]) {
          const nextAct = { ...ent.actions[aIdx] };
          for (const [k, v] of Object.entries(patch.actionPatch)) {
            if (v === undefined || v === null) delete nextAct[k];
            else nextAct[k] = v;
          }
          ent.actions[aIdx] = nextAct;
        }
      }
    }
    commitMapMutation(commitReason);
    return true;
  }

  function updatePlayerMetrics(patch = {}) {
    if (!state.data) return false;
    pushUndoSnapshot();
    const G = window.WorkbenchGeometry;
    const prev = state.data.meta?.player || {};
    const merged = G?.mergeEntityFields ? G.mergeEntityFields(prev, patch, { replace: false }) : { ...prev, ...patch };
    const norm = G?.normalizePlayerMetrics ? G.normalizePlayerMetrics(merged) : merged;
    state.data.meta = { ...(state.data.meta || {}), player: norm };
    commitMapMutation('edit-player-metrics');
    return norm;
  }

  function addRouteWaypoint(routeId) {
    const rec = findRawEntity(routeId);
    if (!rec || rec.type !== 'route' || !Array.isArray(rec.entity.points) || rec.entity.points.length < 2) return false;
    pushUndoSnapshot();
    const pts = rec.entity.points;
    const a = pts[pts.length - 2], b = pts[pts.length - 1];
    const mid = [Number(((a[0] + b[0]) / 2).toFixed(2)), Number(((a[1] + b[1]) / 2).toFixed(2))];
    if (a.length >= 3 && b.length >= 3 && Number.isFinite(a[2]) && Number.isFinite(b[2])) {
      mid.push(Number(((a[2] + b[2]) / 2).toFixed(2)));
    }
    pts.splice(pts.length - 1, 0, mid);
    commitMapMutation('route-add-pt');
    setTool('edit', { silent: true });
    toast('已在路线末尾前插入一个折点，可直接拖动调整');
    return true;
  }

  async function walkToEntity(id) {
    const ent = id ? indexData(state.data).get(id) : null;
    if (!ent) return false;
    const pt = anchorOf(ent);
    const floorId = ent.floorId || ent.fromFloorId || null;
    setTool(null, { silent: true });
    await view3d.setMode('3d');
    view3d.debug.setView('walk');
    return view3d.debug.walkToPlanPoint(pt[0], pt[1], floorId);
  }

  function projectDoorToRoomEdge(door, pt, data) {
    const rooms = (data.rooms || []).filter(r => r.floorId === door.floorId && r.points?.length >= 3);
    const width = Number(door.width) > 0 ? Number(door.width) : Math.hypot(door.points[1][0] - door.points[0][0], door.points[1][1] - door.points[0][1]);
    let best = null;
    for (const room of rooms) {
      const pts = room.points;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        const dx = b[0] - a[0], dz = b[1] - a[1];
        const len = Math.hypot(dx, dz);
        if (len < width * 0.6) continue;
        const ux = dx / len, uz = dz / len;
        let t = (pt[0] - a[0]) * ux + (pt[1] - a[1]) * uz;
        const half = Math.min(width, len) / 2;
        t = Math.max(half, Math.min(len - half, t));
        const px = a[0] + ux * t, pz = a[1] + uz * t;
        const dist = Math.hypot(pt[0] - px, pt[1] - pz);
        if (!best || dist < best.dist) {
          best = {
            dist,
            p0: [Number((px - ux * half).toFixed(2)), Number((pz - uz * half).toFixed(2))],
            p1: [Number((px + ux * half).toFixed(2)), Number((pz + uz * half).toFixed(2))],
          };
        }
      }
    }
    return best && best.dist <= 4 ? [best.p0, best.p1] : null;
  }

  function syncToolButtons() {
    for (const [id, name] of [['editBtn', 'edit'], ['linkBtn', 'link'], ['measureBtn', 'measure'], ['noteBtn', 'note']]) {
      const el = $(id);
      if (!el) continue;
      el.classList.toggle('active', state.tool === name);
      el.setAttribute('aria-pressed', String(state.tool === name));
    }
    $('map').classList.toggle('tool-edit', state.tool === 'edit');
    $('map').classList.toggle('tool-place', state.tool === 'place');
    $('map').classList.toggle('tool-link', state.tool === 'link');
    $('map').classList.toggle('tool-patrol-pick', state.tool === 'patrol-pick');
    $('map').classList.toggle('tool-measure', state.tool === 'measure');
    $('map').classList.toggle('tool-note', state.tool === 'note');
  }

  function setTool(tool, { silent = false } = {}) {
    state.tool = tool && state.tool !== tool ? tool : null;
    if (state.tool !== 'place') state.placeKind = null;
    if (state.tool !== 'link') state.linkSourceId = null;
    if (state.tool !== 'patrol-pick') state.patrolEnemyId = null;
    if (state.tool !== 'npc-route-add') state.npcRouteEnemyId = null;
    syncToolButtons();
    if (state.tool !== 'note') closeNoteEditor();
    if (!silent) {
      if (state.tool === 'edit') toast('编辑模式：拖动房间/物件/敌人/楼梯移动 · 拖动四角蓝点缩放 · Delete 删除 · Ctrl+Z 撤销');
      if (state.tool === 'measure') toast('测量：单击加点，双击 / Enter 结束，点回起点量面积，Esc 清除');
      if (state.tool === 'note') toast('批注：单击地图放钉（点在对象上就钉在该对象）');
    }
    renderNotes();
    paintTools();
    emitToolChanged();
  }

  function toolEscape() {
    if (state.tool === 'measure' && state.measure.points.length) {
      state.measure = { points: [], hover: null, done: false, closed: false };
      paintTools();
    } else if (state.tool === 'link' && state.linkSourceId) {
      state.linkSourceId = null;
      paintTools();
      emitToolChanged();
    } else if (state.tool === 'note' && !$('noteEditor').hidden) closeNoteEditor();
    else setTool(null);
  }

  function measureClick(event) {
    const m = state.measure;
    if (m.done) Object.assign(m, { points: [], hover: null, done: false, closed: false });
    const p = planPoint(event);
    const first = m.points[0];
    if (first && m.points.length >= 3 && Math.hypot(p[0] - first[0], p[1] - first[1]) < labelSize() * .7) {
      Object.assign(m, { closed: true, done: true, hover: null });
    } else m.points.push(p);
    paintTools();
  }

  function finishMeasure() {
    const m = state.measure;
    if (m.points.length >= 2) Object.assign(m, { done: true, hover: null });
    paintTools();
  }

  function measureFigures() {
    const m = state.measure;
    const pts = m.done || !m.hover ? m.points : [...m.points, m.hover];
    const segments = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
    if (m.closed) segments.push(Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]));
    return { pts, segments, total: segments.reduce((sum, value) => sum + value, 0), area: m.closed ? areaOf(pts) : 0 };
  }

  function sessionNotes() {
    if (!state.data) return [];
    const key = `wb-notes:${state.data.meta?.title || state.key}`;
    if (state.notes?.key !== key) {
      let list = [];
      try { list = JSON.parse(stored.get(key) || '[]'); } catch { list = []; }
      state.notes = { key, list: Array.isArray(list) ? list : [] };
    }
    return state.notes.list;
  }

  function saveNotes() {
    stored.set(state.notes.key, JSON.stringify(state.notes.list));
    renderNotes();
    paintTools();
  }

  function noteClick(event, targetId) {
    const at = planPoint(event);
    const b = state.data.meta?.bounds;
    if (b && (at[0] < b.minX || at[0] > b.maxX || at[1] < b.minZ || at[1] > b.maxZ)) {
      toast('批注要放在地图范围（meta.bounds）内');
      return;
    }
    const target = targetId ? indexData(state.data).get(targetId) : null;
    const floors = state.data.floors || [];
    const floorId = target?.floorId || target?.fromFloorId || (!isAllFloors() ? selectedFloorIds()[0] : floors.length === 1 ? floors[0].id : undefined);
    state.pendingNote = { at, targetId: target?.id, floorId };
    const editor = $('noteEditor');
    const rect = $('canvasWrap').getBoundingClientRect();
    editor.style.left = `${Math.max(6, Math.min(rect.width - 270, event.clientX - rect.left + 12))}px`;
    editor.style.top = `${Math.max(6, Math.min(rect.height - 140, event.clientY - rect.top + 12))}px`;
    $('noteTarget').textContent = target ? `钉在：${target.name || target.id}` : `位置：(${num(at[0])}, ${num(at[1])})${floorId ? ` · ${floorName(floorId)}` : ''}`;
    $('noteText').value = '';
    editor.hidden = false;
    $('noteText').focus();
  }

  function closeNoteEditor() {
    const editor = $('noteEditor');
    // Hand the keyboard back to the map, otherwise shortcuts (M / N / T) keep typing
    // into the hidden textarea.
    if (!editor.hidden && editor.contains(document.activeElement)) $('map').focus({ preventScroll: true });
    editor.hidden = true;
    state.pendingNote = null;
  }

  function saveNote() {
    const text = $('noteText').value.trim();
    const pending = state.pendingNote;
    if (!pending) return closeNoteEditor();
    if (!text) { toast('先写批注内容'); return; }
    const taken = new Set([...indexData(state.data).keys(), ...(state.data.floors || []).map(floor => floor.id), ...(state.data.reviewNotes || []).map(note => note.id), ...sessionNotes().map(note => note.id)]);
    let n = sessionNotes().length + 1;
    while (taken.has(`rn-${n}`)) n += 1;
    const note = { id: `rn-${n}`, text, status: 'open', at: pending.at };
    if (pending.targetId) note.targetId = pending.targetId;
    if (pending.floorId) note.floorId = pending.floorId;
    sessionNotes().push(note);
    closeNoteEditor();
    saveNotes();
  }

  function showNote(id) {
    const note = sessionNotes().find(item => item.id === id);
    if (!note) return;
    if (note.targetId) return locate(note.targetId);
    if (note.floorId && !floorSelected(note.floorId)) {
      setFloorSelection([note.floorId]);
      renderFloors();
      renderLevels();
    }
    state.view.x = note.at[0] - state.view.w / 2;
    state.view.y = -note.at[1] - state.view.h / 2;
    applyView();
  }

  function renderNotes() {
    const list = sessionNotes();
    $('notesSection').hidden = !list.length && state.tool !== 'note';
    $('notesCount').textContent = list.length ? `${list.length} 条` : '';
    const index = state.data ? indexData(state.data) : new Map();
    $('notesList').innerHTML = list.length
      ? list.map((note, i) => `<div class="note" data-note-id="${esc(note.id)}"><b>N${i + 1}</b><span>${esc(note.text)}<small>${esc(note.targetId ? (index.get(note.targetId)?.name || note.targetId) : `(${num(note.at[0])}, ${num(note.at[1])})`)}${note.floorId && (state.data.floors || []).length > 1 ? ` · ${esc(floorName(note.floorId))}` : ''}</small></span><button type="button" data-note-remove="${esc(note.id)}" title="删除" aria-label="删除批注">×</button></div>`).join('')
      : '<p class="wb-hint">在地图上单击放钉，写下意见；最后导出给 AI 修改。</p>';
  }

  async function exportNotes() {
    const list = sessionNotes();
    if (!list.length) { toast('还没有批注'); return; }
    const copy = JSON.parse(JSON.stringify(state.data));
    copy.reviewNotes = [...(copy.reviewNotes || []), ...list];
    const result = validate(copy);
    if (result.errors.length) { toast(`导出前校验失败：${result.errors[0].msg}`); return; }
    await saveTextFile({
      title: '导出带评审批注的地图 JSON',
      defaultName: `${(state.data.meta?.title || 'map').replace(/[\\/:*?"<>|]/g, '-')}-评审批注.json`,
      filters: [{ name: '关卡地图 JSON', extensions: ['json'] }],
      mime: 'application/json',
      content: `${JSON.stringify(copy, null, 2)}\n`,
      okMessage: `已导出 ${list.length} 条批注`,
    });
  }

  async function copyAiContextPrompt({ includeNotes = false } = {}) {
    if (!state.data) return;
    const list = includeNotes ? sessionNotes() : [];
    const ctx = window.WorkbenchGeometry.buildAiEditContext(state.data, {
      selectedId: state.selected,
      notes: list,
      validation: state.validation,
      hops: 2,
    });
    const index = indexData(state.data);
    const noteLines = list.map((note, i) => {
      const where = note.targetId ? `${index.get(note.targetId)?.name || note.targetId}（${note.targetId}）` : `坐标 (${num(note.at[0])}, ${num(note.at[1])})${note.floorId ? ` @${note.floorId}` : ''}`;
      return `${i + 1}. [${where}] ${note.text}`;
    });
    const issueLines = ctx.issues.slice(0, 12).map(it => `- [${it.level}:${it.code}] ${it.msg}`);
    const diskEntry = state.desktopFiles.get(state.key);
    const fileLine = diskEntry?.filePath ? `（文件：${diskEntry.filePath}）` : '';
    const sections = [
      `请修改地图「${state.data.meta?.title || state.key}」${fileLine}，保持未涉及区域的 ID 与坐标不变。`,
      state.selected ? `当前聚焦实体：${index.get(state.selected)?.name || state.selected}（${state.selected}）` : '',
      noteLines.length ? `评审意见：\n${noteLines.join('\n')}` : '',
      issueLines.length ? `当前结构/空间问题：\n${issueLines.join('\n')}` : '',
      `工作台支持直接粘贴以下两种输出：\n1) 局部补丁：{"patch": {"upsertRooms": [...], "upsertDoors": [...], "upsertObjects": [...], "upsertEnemies": [...], "upsertRoutes": [...], "removeIds": [...]}}\n2) 相对贴靠简写：房间支持 size:[w,d] + attach:"eastOf:<id>"，门支持 between:["roomA","roomB"]`,
      `局部邻近上下文（聚焦 ${ctx.focusRoomIds.join('、') || '全图'}，含 2 跳邻房 ${ctx.neighborRoomIds.join('、') || '无'}）：\n${JSON.stringify(ctx.contextData)}`,
    ].filter(Boolean);
    await copyTextSafe(sections.join('\n\n'), '已复制 AI 局部上下文，可直接发送修改', '复制以下 AI 上下文：');
  }

  async function copyNotes() {
    if (!sessionNotes().length) { toast('还没有批注'); return; }
    await copyAiContextPrompt({ includeNotes: true });
  }

  // Drop cached heat / exit fields after the map data changes in place.
  function invalidateGeometryCaches() {
    heatCache.clear();
    exitCache.clear();
    state.revision += 1;
  }


  // Measure overlay + session note pins; redrawn after every render().
  function paintTools() {
    const svg = $('map');
    svg.querySelector('#wbTools')?.remove();
    if (!state.data) return;
    const size = labelSize();
    let html = '';
    const m = state.measure;
    const readout = $('measureReadout');
    readout.hidden = true;
    if (state.tool === 'measure' && m.points.length) {
      const { pts, segments, total, area } = measureFigures();
      html += `<${m.closed ? 'polygon class="wb-measure-area"' : 'polyline class="wb-measure-line"'} points="${svgPoint(pts)}"/>`;
      pts.forEach(p => { html += `<circle class="wb-measure-dot" cx="${p[0]}" cy="${-p[1]}" r="${(size * .22).toFixed(2)}"/>`; });
      segments.forEach((length, i) => {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        if (length > size * 2) html += `<text class="wb-measure-label" x="${(a[0] + b[0]) / 2}" y="${-(a[1] + b[1]) / 2 - size * .3}" font-size="${(size * .62).toFixed(2)}">${num(length)} m</text>`;
      });
      readout.innerHTML = `${segments.length} 段 · 总长 <b>${num(total)} m</b> · 步行约 ${Math.round(total / walkSpeed())} s`
        + (m.closed ? `<br>面积 <b>${num(area)} m²</b> · 周长 ${num(total)} m` : '')
        + (m.done ? '' : '<br><small>双击 / Enter 结束 · 点回起点量面积</small>');
      readout.hidden = false;
    }
    if (state.tool === 'edit' && state.selected) {
      const sel = indexData(state.data).get(state.selected);
      if (sel && sel._type === 'route' && Array.isArray(sel.points)) {
        const hr = Math.max(0.28, size * 0.42);
        sel.points.forEach((p, idx) => {
          html += `<circle class="wb-edit-handle" data-edit-route="${esc(sel.id)}" data-edit-idx="${idx}" cx="${p[0]}" cy="${-p[1]}" r="${hr.toFixed(2)}"><title>拖动调整路线点 #${idx + 1}</title></circle>`;
        });
      } else if (sel && sel._type === 'terrain' && Array.isArray(sel.points) && sel.points.length >= 3) {
        const hr = Math.max(0.32, size * 0.42);
        const mr = Math.max(0.22, size * 0.28);
        const pts = sel.points;
        // Edge midpoint '+' handles for inserting vertices anywhere along irregular contour
        for (let idx = 0; idx < pts.length; idx++) {
          const a = pts[idx], b = pts[(idx + 1) % pts.length];
          const mx = (a[0] + b[0]) * 0.5, mz = (a[1] + b[1]) * 0.5;
          html += `<circle class="wb-terrain-mid" data-terrain-mid="${esc(sel.id)}" data-edge-idx="${idx}" cx="${mx}" cy="${-mz}" r="${mr.toFixed(2)}"><title>点击在边 #${idx + 1} 中点插入新顶点</title></circle>`;
        }
        // Vertex drag handles (Shift+click or right-click deletes vertex when > 3 vertices)
        pts.forEach((p, idx) => {
          html += `<circle class="wb-terrain-vtx" data-terrain-vtx="${esc(sel.id)}" data-vtx-idx="${idx}" cx="${p[0]}" cy="${-p[1]}" r="${hr.toFixed(2)}"><title>拖动轮廓顶点 #${idx + 1}（Shift+点 或 右键 删除顶点）</title></circle>`;
        });
        if (state.terrainBrush?.mode && state.terrainBrush.hover) {
          const [bx, bz] = state.terrainBrush.hover;
          const br = Math.max(0.8, Number(state.terrainBrush.radius) || 3.5);
          const cls = (state.terrainBrush.mode === 'erase' || state.terrainBrush.mode === 'lower') ? 'wb-brush-ring erase' : 'wb-brush-ring';
          html += `<circle class="${cls}" cx="${bx}" cy="${-bz}" r="${br.toFixed(2)}"/>`;
        }
      } else if (sel && ['room', 'object', 'stairs'].includes(sel._type) && floorMatches(sel)) {
        const rect = isAxisRect(sel.points);
        if (rect) {
          const hr = Math.max(0.26, size * 0.38);
          const corners = [
            ['nw', rect.minX, rect.maxZ],
            ['ne', rect.maxX, rect.maxZ],
            ['se', rect.maxX, rect.minZ],
            ['sw', rect.minX, rect.minZ],
          ];
          for (const [corner, cx, cz] of corners) {
            html += `<circle class="wb-resize-handle" data-resize-id="${esc(sel.id)}" data-resize-corner="${corner}" cx="${cx}" cy="${-cz}" r="${hr.toFixed(2)}"><title>拖动缩放尺寸（按住 Shift 精细微调）</title></circle>`;
          }
        }
      }
    }
    if (state.tool === 'link' && state.linkSourceId) {
      const src = indexData(state.data).get(state.linkSourceId);
      if (src && floorMatches(src)) {
        const [ax, az] = anchorOf(src);
        const rr = Math.max(1.1, size * 1.15);
        html += `<circle class="wb-link-src-ring" cx="${ax}" cy="${-az}" r="${rr.toFixed(2)}"/>`;
      }
    }
    if (state.layers.notes) {
      sessionNotes().forEach((note, i) => {
        if (note.floorId && !floorSelected(note.floorId)) return;
        const r = size * .62;
        html += `<g class="wb-note-pin${note.targetId ? ' wb-hit' : ''}" ${note.targetId ? `data-id="${esc(note.targetId)}"` : ''}><circle cx="${note.at[0]}" cy="${-note.at[1]}" r="${r.toFixed(2)}"/><text x="${note.at[0]}" y="${(-note.at[1] + r * .36).toFixed(2)}" font-size="${(r * .95).toFixed(2)}">N${i + 1}</text><title>${esc(note.text)}</title></g>`;
      });
    }
    if (!html) return;
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.id = 'wbTools';
    g.innerHTML = html;
    svg.appendChild(g);
  }

  /* Stats: a sortable room table (area, enemies, density, objects, doors, mean
     walking distance to an exit when exits are known) plus enemy and area mix. */
  function toggleStats(force) {
    const panel = $('statsPanel');
    const open = force ?? panel.hidden;
    if (open) renderStats();
    panel.hidden = !open;
  }

  function roomRows() {
    const data = state.data;
    const G = window.WorkbenchGeometry;
    const exits = exitCandidates(data).length > 0;
    return (data.rooms || []).filter(room => room.points?.length >= 3).map(room => {
      const area = room.area || areaOf(room.points);
      const enemies = (data.enemies || []).filter(enemy => enemy.roomId === room.id);
      const objects = (data.objects || []).filter(object => object.floorId === room.floorId && object.points?.length && !['floor-finish', 'floor-inlay'].includes(object.kind) && pointInPoly(centerOf(object), room.points));
      const doors = (data.doors || []).filter(door => door.floorId === room.floorId && door.points?.length === 2 && room.points.some((p, i) => {
        const q = room.points[(i + 1) % room.points.length];
        const mid = [(door.points[0][0] + door.points[1][0]) / 2, (door.points[0][1] + door.points[1][1]) / 2];
        return G.segmentDistance(mid, p, q) <= .1;
      }));
      let exit = null;
      if (exits) {
        const field = exitField(room.floorId);
        if (field) {
          let sum = 0, count = 0, blocked = 0;
          const box = bboxOf(room);
          for (let j = 0; j < field.nz; j++) {
            const z = field.bounds.maxZ - (j + .5) * field.cell;
            if (z < box.minZ || z > box.maxZ) continue;
            for (let i = 0; i < field.nx; i++) {
              const x = field.bounds.minX + (i + .5) * field.cell;
              if (x < box.minX || x > box.maxX || !pointInPoly([x, z], room.points)) continue;
              const d = field.dist[j * field.nx + i];
              if (d === Infinity) blocked += 1;
              else if (d >= 0) { sum += d; count += 1; }
            }
          }
          exit = count ? sum / count : blocked ? Infinity : null;
        }
      }
      return {
        id: room.id, name: room.name || room.id, floor: floorName(room.floorId), kind: room.kind || '', area,
        enemies: enemies.length, elite: enemies.filter(enemy => enemy.tier !== 'normal').length,
        density: enemies.length / Math.max(1, area) * 100, objects: objects.length, doors: doors.length, exit,
      };
    });
  }

  function renderStats() {
    const data = state.data;
    const rows = roomRows();
    const { key, dir } = state.statsSort;
    rows.sort((a, b) => {
      const va = a[key], vb = b[key];
      if (typeof va === 'string') return va.localeCompare(vb) * dir;
      return ((va ?? -1) - (vb ?? -1)) * dir;
    });
    const hasExit = rows.some(row => row.exit !== null);
    const columns = [['name', '房间'], ['floor', '楼层'], ['kind', '类型'], ['area', '面积 m²'], ['enemies', '敌人'], ['density', '密度 /100m²'], ['objects', '物件'], ['doors', '门'], ...(hasExit ? [['exit', '平均撤离 m']] : [])];
    const densities = rows.map(row => row.density).filter(value => value > 0).sort((a, b) => a - b);
    const hot = densities.length ? densities[Math.floor(densities.length * .85)] : Infinity;
    const cell = (row, column) => {
      const value = row[column];
      if (column === 'area') return num(value);
      if (column === 'density') return value ? `<span class="${value >= hot && row.enemies >= 3 ? 'hot' : ''}">${value.toFixed(1)}</span>` : '—';
      if (column === 'exit') return value === null ? '—' : value === Infinity ? '<span class="hot">到不了</span>' : num(value);
      if (column === 'enemies') return `${value}${row.elite ? `<small>（精英/Boss ${row.elite}）</small>` : ''}`;
      if (column === 'doors') return value ? value : '<span class="hot">0</span>';
      return esc(value);
    };
    const totalArea = rows.reduce((sum, row) => sum + row.area, 0);
    const enemies = data.enemies || [];
    const byType = new Map();
    for (const enemy of enemies) byType.set(enemy.enemyType || enemy.tier, (byType.get(enemy.enemyType || enemy.tier) || 0) + 1);
    const byKind = new Map();
    for (const row of rows) byKind.set(row.kind || '未分类', (byKind.get(row.kind || '未分类') || 0) + row.area);
    const bars = (map, total, unit) => [...map].sort((a, b) => b[1] - a[1])
      .map(([label, value]) => `<div class="wb-bar"><span title="${esc(label)}">${esc(label)}</span><i style="width:${(value / Math.max(1, ...map.values()) * 100).toFixed(1)}%"></i><span>${unit === '%' ? `${Math.round(value / total * 100)}%` : value}</span></div>`).join('');
    const tiers = ['normal', 'elite', 'boss'].map(tier => [tier, enemies.filter(enemy => enemy.tier === tier).length]);
    const metrics = window.WorkbenchGeometry.evaluateMapMetrics(data);
    const ueText = metrics.ue.preflight.missingStairBottom.length
      ? `缺 ${metrics.ue.preflight.missingStairBottom.length} 处楼梯朝向`
      : (metrics.ue.preflight.nonRectShapes.length ? `含 ${metrics.ue.preflight.nonRectShapes.length} 处非矩形拉伸` : '就绪');
    $('statsTitle').textContent = `统计 · ${data.meta?.title || state.key}`;
    $('statsBody').innerHTML = `<div class="wb-stats-summary">
        <div><b>${rows.length}</b>房间</div><div><b>${num(totalArea)} m²</b>房间总面积</div>
        <div><b>${enemies.length}</b>敌人（普通 ${tiers[0][1]} · 精英 ${tiers[1][1]} · Boss ${tiers[2][1]}）</div>
        <div><b>${(enemies.length / Math.max(1, totalArea) * 100).toFixed(2)}</b>平均敌人 /100m²</div>
        <div><b>${enemies.filter(enemy => enemy.branch === 'main').length} / ${enemies.filter(enemy => enemy.branch === 'optional').length}</b>主线 / 可选敌人</div>
        <div><b>${rows.filter(row => !row.doors).length}</b>没有门的房间</div>
        <div><b>${metrics.topology.loopCount}</b>拓扑环路（E−V+C）</div>
        <div><b>${Math.round(metrics.topology.deadEndRatio * 100)}%</b>无回报盲端率</div>
        <div><b>${metrics.progression.noDeadlock ? '无死锁' : `${metrics.progression.deadlockedLinks.length} 处死锁`}</b>机关可达校验</div>
        <div><b>${esc(ueText)}</b>UE 预检状态</div>
      </div>
      <div class="wb-stats-grid">
        <div class="wb-table-wrap"><table class="wb-stats-table"><thead><tr>${columns.map(([k, label]) => `<th data-sort="${k}" class="${k === key ? 'sorted' : ''}">${label}${k === key ? (dir < 0 ? ' ▾' : ' ▴') : ''}</th>`).join('')}</tr></thead>
        <tbody>${rows.map(row => `<tr data-room="${esc(row.id)}">${columns.map(([k]) => `<td>${cell(row, k)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
        <div class="wb-stats-bars"><h3>敌人构成</h3>${bars(byType, enemies.length, 'n') || '<p class="wb-hint">没有敌人</p>'}<h3 style="margin-top:14px">面积占比（按房间类型）</h3>${bars(byKind, totalArea, '%')}</div>
      </div>
      <p class="wb-hint">点表头排序，点行定位到房间。红色：敌人密度在前 15% 且 ≥3 敌、没有门、或到不了出口。</p>`;
  }

  /* Plan style (architectural drawing). Walls come from the same merged runs and door
     cuts as the 3D view (map-geometry.js), drawn at true thickness but never thinner
     than ~2 px; open rooms (wallHeight 0) get a dashed outline instead. */
  function tint(hex, amount) {
    const value = /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#e7dcc5';
    const rgb = [1, 3, 5].map(i => parseInt(value.slice(i, i + 2), 16));
    return `rgb(${rgb.map(c => Math.round(c + (255 - c) * amount)).join(',')})`;
  }

  const floorElevation = id => (state.data?.floors || []).find(floor => floor.id === id)?.elevation || 0;

  function planWalls(data) {
    const G = window.WorkbenchGeometry;
    const width = Math.max(.3, labelSize() * .14);
    let html = '';
    for (const floorId of unique((data.rooms || []).filter(room => floorMatches(room)).map(room => room.floorId))) {
      const rooms = (data.rooms || []).filter(room => room.floorId === floorId && room.points?.length >= 3);
      // Same layout the 3D view / exports build: plan shows the footprint pieces (bottom = 0), so
      // doors are gaps, windows keep their sill (symbol drawn on top), lintels / heads are above.
      const layout = G.buildWallLayout(data, floorId, { rooms });
      for (const piece of layout.pieces) {
        if (piece.bottom > .01) continue;
        const { p, q } = piece;
        if (piece.type === 'railing') html += `<line class="wb-wall-railing" x1="${p[0]}" y1="${-p[1]}" x2="${q[0]}" y2="${-q[1]}"/>`;
        else html += `<line class="wb-wall${piece.type === 'low_wall' ? ' wb-wall-low' : ''}" x1="${p[0]}" y1="${-p[1]}" x2="${q[0]}" y2="${-q[1]}" stroke-width="${(piece.type === 'low_wall' ? width * .6 : width).toFixed(3)}"/>`;
      }
      for (const room of rooms) if (G.roomIsWallless(room)) html += `<polygon class="wb-wall-open" points="${svgPoint(room.points)}"/>`;
      for (const room of rooms) {
        for (const index of G.roomOpenEdgeList(room)) {
          const a = room.points[index], b = room.points[(index + 1) % room.points.length];
          if (a && b) html += `<line class="wb-open-edge" x1="${a[0]}" y1="${-a[1]}" x2="${b[0]}" y2="${-b[1]}"/>`;
        }
      }
    }
    return `<g pointer-events="none">${html}</g>`;
  }

  // meta.proximity: connected pairs solid, near misses dashed (gap → distance, blocked → cross).
  function proximityOverlay(data) {
    const shownFloor = floorId => floorSelected(floorId);
    const size = labelSize() * .5;
    let html = '';
    for (const rule of window.WorkbenchGeometry.proximityGraph(data, state.overrides)) {
      const nodes = new Map(rule.nodes.map(node => [node.id, node]));
      const line = (item, look) => {
        const a = nodes.get(item.a).anchor, b = nodes.get(item.b).anchor;
        if (!shownFloor(nodes.get(item.a).floorId) && !shownFloor(nodes.get(item.b).floorId)) return null;
        html += `<line class="${look}" x1="${a[0]}" y1="${-a[1]}" x2="${b[0]}" y2="${-b[1]}"/>`;
        return [(a[0] + b[0]) / 2, -(a[1] + b[1]) / 2];
      };
      for (const link of rule.links) line(link, 'wb-prox-link');
      for (const item of rule.near) {
        const mid = line(item, item.reason === 'gap' ? 'wb-prox-gap' : 'wb-prox-blocked');
        if (!mid) continue;
        if (item.reason === 'gap') {
          html += `<text class="wb-prox-text" x="${mid[0]}" y="${mid[1] - size * .3}" font-size="${size.toFixed(2)}" text-anchor="middle">${item.distance.toFixed(1)} m</text>`;
        } else {
          const r = size * .45;
          html += `<path class="wb-prox-cross" d="M${mid[0] - r} ${mid[1] - r}L${mid[0] + r} ${mid[1] + r}M${mid[0] - r} ${mid[1] + r}L${mid[0] + r} ${mid[1] - r}"/>`;
        }
      }
    }
    return `<g pointer-events="none">${html}</g>`;
  }

  // Plan anchor of an entity: door midpoint, object centre in its current state, else centre.
  function anchorOf(entity) {
    if ((entity._type === 'door' || entity._type === 'window') && entity.points?.length >= 2) return [(entity.points[0][0] + entity.points[1][0]) / 2, (entity.points[0][1] + entity.points[1][1]) / 2];
    if (entity._type === 'object') {
      const current = currentOf(entity);
      return centerOf({ points: current.points?.length ? current.points : entity.points });
    }
    return centerOf(entity);
  }

  // links[] + events[]: arrows with trigger-type badges + 2D stealth vision cones.
  function linksOverlay(data, index) {
    const G = window.WorkbenchGeometry;
    const rules = G?.collectTriggerRules ? G.collectTriggerRules(data) : [];
    const sz = Math.max(0.42, labelSize() * 0.56);
    let html = '';

    // 1. Stealth sight cones in 2D for non-enemy sources (enemies render cones via showSightRange in layers.enemies)
    const drawnCones = new Set();
    for (const rule of rules) {
      if (rule.triggerType !== 'stealth_sight') continue;
      for (const sourceId of rule.from) {
        if (drawnCones.has(sourceId)) continue;
        drawnCones.add(sourceId);
        const src = index.get(sourceId);
        if (!src || src._type === 'enemy' || !floorMatches(src)) continue;
        const [ox, oz] = anchorOf(src);
        const sight = G?.resolveEnemySight
          ? G.resolveEnemySight(src, rule)
          : { range: Number(src.sightRange) || Number(rule.triggerConfig?.sightRange) || 8.0, angleDeg: Number(src.sightAngle) || Number(rule.triggerConfig?.sightAngle) || 65, facingDeg: Number.isFinite(src.facing) ? src.facing : 0 };
        const range = sight.range;
        const angleDeg = sight.angleDeg;
        const facingDeg = sight.facingDeg;
        const halfRad = (angleDeg * Math.PI) / 360;
        const baseRad = (facingDeg * Math.PI) / 180;
        const steps = 12;
        const pts = [[ox, -oz]];
        for (let i = 0; i <= steps; i++) {
          const a = baseRad - halfRad + (2 * halfRad * i) / steps;
          pts.push([ox + Math.cos(a) * range, -(oz + Math.sin(a) * range)]);
        }
        html += `<polygon class="wb-sight-cone" points="${pts.map(p => `${p[0].toFixed(2)},${p[1].toFixed(2)}`).join(' ')}"><title>潜行视锥：${esc(src.name || src.id)}（${num(range)}m / ${num(angleDeg)}°）</title></polygon>`;
      }
    }

    const drawArrow = (rule, a, b, isEvent) => {
      const title = `<title>${esc(rule.name || rule.id)} [${esc(rule.trigger)}]</title>`;
      const selCls = rule.id === state.selected ? ' wb-link-selected' : '';
      const cls = isEvent ? `wb-event-link${selCls}` : `wb-link${rule.require === 'any' ? ' wb-link-any' : ''}${selCls}`;
      html += `<line class="${cls}" data-id="${esc(rule.id)}" x1="${a[0]}" y1="${-a[1]}" x2="${b[0]}" y2="${-b[1]}" marker-end="url(#arrow-link)">${title}</line>`;
      html += `<line class="wb-link-hit" data-id="${esc(rule.id)}" x1="${a[0]}" y1="${-a[1]}" x2="${b[0]}" y2="${-b[1]}">${title}</line>`;
      const mx = (a[0] + b[0]) / 2, my = -(a[1] + b[1]) / 2;
      const badge = rule.triggerMeta?.badge || 'F';
      const r = sz * 0.68;
      html += `<g class="wb-trig-badge wb-hit${isEvent ? ' is-event' : ''}" data-id="${esc(rule.id)}"><circle cx="${mx.toFixed(2)}" cy="${my.toFixed(2)}" r="${r.toFixed(2)}"/><text x="${mx.toFixed(2)}" y="${(my + r * 0.36).toFixed(2)}" font-size="${(r * 1.05).toFixed(2)}" text-anchor="middle">${esc(badge)}</text>${title}</g>`;
    };

    for (const rule of rules) {
      for (const sourceId of rule.from) {
        const source = index.get(sourceId);
        if (!source) continue;
        const a = anchorOf(source);
        // Door / stateful object targets
        for (const target of rule.to) {
          const goal = index.get(target?.id);
          if (!goal || (!floorMatches(source) && !floorMatches(goal))) continue;
          drawArrow(rule, a, anchorOf(goal), false);
        }
        // Scripted event actions
        for (const act of rule.actions) {
          const targetId = act.toRoomId || act.targetId || act.roomId || null;
          const goal = targetId ? index.get(targetId) : null;
          if (goal && (floorMatches(source) || floorMatches(goal))) {
            drawArrow(rule, a, anchorOf(goal), true);
          } else if (floorMatches(source)) {
            // Message-only / self-anchored event badge near source
            const r = sz * 0.72;
            const bx = a[0] + r * 1.4, by = -a[1] - r * 1.4;
            const badge = rule.triggerMeta?.badge || '!';
            html += `<g class="wb-trig-badge wb-hit is-event" data-id="${esc(rule.id)}"><circle cx="${bx.toFixed(2)}" cy="${by.toFixed(2)}" r="${r.toFixed(2)}"/><text x="${bx.toFixed(2)}" y="${(by + r * 0.36).toFixed(2)}" font-size="${(r * 1.05).toFixed(2)}" text-anchor="middle">${esc(badge)}</text><title>${esc(rule.name || rule.id)}</title></g>`;
          }
        }
      }
    }
    return `<g>${html}</g>`;
  }

  // Footprints of the states an object is not in right now (absent states have none).
  function stateGhosts(data) {
    const size = labelSize() * .4;
    let html = '';
    for (const object of data.objects || []) {
      if (!Array.isArray(object.states) || !object.states.length || !floorMatches(object)) continue;
      const current = currentOf(object);
      for (const item of object.states) {
        if (item.id === current.stateId || item.present === false) continue;
        const pts = item.points || object.points;
        if (!pts?.length) continue;
        const [x, z] = centerOf({ points: pts });
        html += `<polygon class="wb-state-ghost" points="${svgPoint(pts)}"/><text class="wb-state-text" x="${x}" y="${-z}" font-size="${size.toFixed(2)}" text-anchor="middle" dominant-baseline="middle">${esc(item.name || item.id)}</text>`;
      }
    }
    return `<g pointer-events="none">${html}</g>`;
  }

  // State preview: overrides[id] = state id (objects) or open / closed (doors). Session only.
  function setObjectState(id, stateId) {
    state.overrides = { ...state.overrides, [id]: stateId };
    refreshStates();
  }

  function resetStates() {
    state.overrides = {};
    refreshStates();
  }

  function refreshStates() {
    render();
    inspect(state.selected);
    renderResetStates();
  }

  function renderResetStates() {
    const button = $('resetStatesBtn');
    if (button) button.hidden = !Object.keys(state.overrides).length;
  }

  // Door leaf + quarter-circle swing, hinged on the door's first point.
  function doorSwing(door, narrow) {
    const [a, b] = door.points;
    const A = [a[0], -a[1]], B = [b[0], -b[1]];
    const length = Math.hypot(B[0] - A[0], B[1] - A[1]);
    if (length < .05) return '';
    const w = Math.min(length, door.width || length);
    const u = [(B[0] - A[0]) / length, (B[1] - A[1]) / length], n = [-u[1], u[0]];
    const leaf = [A[0] + n[0] * w, A[1] + n[1] * w], jamb = [A[0] + u[0] * w, A[1] + u[1] * w];
    const sweep = n[0] * u[1] - n[1] * u[0] > 0 ? 1 : 0;
    return `<path class="wb-door-swing${narrow ? ' wb-door-narrow' : ''}" d="M${A} L${leaf} A${w} ${w} 0 0 ${sweep} ${jamb}" pointer-events="none"><title>${esc(door.name)} · ${num(door.width)}m</title></path>`;
  }

  // Treads across the run and an arrow pointing up the stair.
  function planStair(stair, box, data) {
    const G = window.WorkbenchGeometry;
    const roomsByFloor = new Map();
    for (const room of data.rooms || []) {
      if (!room.points?.length) continue;
      if (!roomsByFloor.has(room.floorId)) roomsByFloor.set(room.floorId, []);
      roomsByFloor.get(room.floorId).push(room);
    }
    const ramp = G.resolveStairRamp ? G.resolveStairRamp(stair, roomsByFloor, floorElevation) : null;
    if (!ramp) {
      return `<g class="wb-hit" data-id="${esc(stair.id)}"><polygon class="wb-stair-plan" points="${svgPoint(stair.points)}"/><title>${esc(stair.name)}</title></g>`;
    }
    const count = Math.max(3, Math.round(ramp.length / .3));
    let html = `<g class="wb-hit" data-id="${esc(stair.id)}"><polygon class="wb-stair-plan" points="${svgPoint(stair.points)}"/>`;
    for (let k = 1; k < count; k++) {
      const du = -ramp.halfLen + ramp.length * k / count;
      const p1 = ramp.ptLocal(du, -ramp.halfWid);
      const p2 = ramp.ptLocal(du, ramp.halfWid);
      html += `<line class="wb-tread" x1="${p1[0]}" y1="${-p1[1]}" x2="${p2[0]}" y2="${-p2[1]}"/>`;
    }
    const a = ramp.ptLocal(-ramp.halfLen * .76, 0);
    const b = ramp.ptLocal(ramp.halfLen * .76, 0);
    html += `<line class="wb-stair-arrow" x1="${a[0]}" y1="${-a[1]}" x2="${b[0]}" y2="${-b[1]}" marker-end="url(#arrow-stair)"/>`;
    return `${html}<title>${esc(stair.name)} · ${esc(floorName(stair.fromFloorId))} → ${esc(floorName(stair.toFloorId))}</title></g>`;
  }

  function setStyle(style) {
    state.style = style === 'plan' ? 'plan' : 'schema';
    for (const [id, on] of [['styleSchemaBtn', state.style === 'schema'], ['stylePlanBtn', state.style === 'plan']]) {
      $(id).classList.toggle('active', on);
      $(id).setAttribute('aria-pressed', String(on));
    }
    const params = new URLSearchParams(location.hash.replace(/^#/, ''));
    if (state.style === 'plan') params.set('style', 'plan'); else params.delete('style');
    history.replaceState(null, '', `${location.pathname}${location.search}#${params}`);
    render();
  }

  function renderLegend() {
    const data = state.data;
    if (!data) return;
    const routes = unique((data.routes || []).map(route => route.kind));
    const routeColors = { main: '#a34f40', optional: '#b58a3c', exit: '#2d7c78', secret: '#7d5a8a' };
    const routeLabels = { main: '主线', optional: '可选', exit: '离场', secret: '暗线' };
    let html = '<span><i style="background:#e7dcc5;border:1px solid #6b5b45"></i>房间</span>';
    for (const kind of routes) html += `<span><i style="background:${routeColors[kind] || '#a34f40'}"></i>${routeLabels[kind] || esc(kind)}</span>`;
    if (data.enemies?.some(e => e.tier === 'normal')) html += '<span><i class="dot" style="background:#b7524b"></i>普通</span>';
    if (data.enemies?.some(e => e.tier === 'elite')) html += '<span><i class="diamond" style="background:#a55c30"></i>精英</span>';
    if (data.enemies?.some(e => e.tier === 'boss')) html += '<span><i class="dot" style="background:#805394"></i>Boss</span>';
    if (data.water?.length) html += '<span><i style="background:#6fa6a0;height:6px"></i>水面</span>';
    if (data.objects?.some(o => o.kind === 'loot')) html += '<span><i class="dot" style="background:#d8b453"></i>资源 L</span>';
    if (data.objects?.some(o => o.kind === 'combat-space')) html += '<span><i style="background:#73a78b;height:3px"></i>战斗留白</span>';
    if (state.layers.issues && state.validation && [...state.validation.errors, ...state.validation.warnings].some(item => item.id)) html += '<span><i class="dot" style="background:#fff6df;border:1px solid #8a611f"></i>问题</span>';
    if (state.layers.clearance && playerRadius() > 0) html += `<span><i style="background:#a34f4033;height:6px"></i>通行宽度 ${num(playerRadius() * 2)}m</span>`;
    if (state.layers.exits) html += '<span title="沿可走区域、只穿过门的步行距离；灰色 = 走不到任何出口"><i class="wb-dist-swatch"></i>撤离距离 近→远</span><span><i class="dot" style="background:#8c8c8c"></i>到不了出口</span>';
    if (state.layers.heat) html += `<span title="Dijkstra 空间影响场（固定 0–10 色标，颜色深浅不随当前最大热度自动拉伸）"><i class="wb-heat-swatch"></i>压力热力 ${HEAT_LEGEND_BAR}0→10 固定</span>`;
    $('legend').innerHTML = html;
  }

  function renderMapMeta() {
    const data = state.data;
    if (!data) return;
    const b = boundsOf(data, state.floor);
    const floorText = isAllFloors()
      ? '全部楼层'
      : selectedFloorIds().map(id => floorName(id)).join(' + ');
    $('mapMeta').innerHTML = `${esc(data.meta?.title || '未命名')} · ${num(b.maxX - b.minX)}×${num(b.maxZ - b.minZ)}m · ${esc(floorText)}${state.mode === '3d' ? ' · 3D 块面' : ''}`;
  }

  function renderMapHead() {
    const data = state.data;
    if (!data) return;
    $('mapTitle').textContent = data.meta?.title || '未命名地图';
    const diskEntry = state.desktopFiles.get(state.key);
    const subtitle = data.meta?.subtitle || data.meta?.concept || '';
    $('mapSubtitle').textContent = diskEntry ? [subtitle, diskEntry.filePath].filter(Boolean).join(' · ') : subtitle;
    const badges = [];
    if (data.meta?.provenance?.label) badges.push(data.meta.provenance.label);
    if (data.floors?.length) badges.push(`${data.floors.length} 层`);
    if (data.meta?.player) badges.push(`玩家 ${data.meta.player.radius} m`);
    let html = badges.map(item => `<span>${esc(item)}</span>`).join('');
    if (desktop && diskEntry) {
      html += `<button type="button" id="desktopWatchChip" class="wb-badge-watch${state.desktopWatch ? ' active' : ''}" title="点击切换自动监听热重载">${state.desktopWatch ? '监听热重载' : '监听已暂停'}</button>`;
    }
    $('mapBadges').innerHTML = html;
    const watchChip = $('desktopWatchChip');
    if (watchChip) {
      watchChip.onclick = () => desktop.setWatchEnabled(!state.desktopWatch);
    }
  }

  function renderSummary() {
    const data = state.data;
    if (!data) return;
    const rooms = data.rooms?.length || 0;
    const enemies = data.enemies?.length || 0;
    const main = (data.routes || []).find(route => route.kind === 'main');
    const length = data.meta?.mainLength || (main ? routeLength(main.points || []) : 0);
    const area = data.meta?.area || (data.rooms || []).reduce((sum, room) => sum + areaOf(room.points || []), 0);
    $('summary').innerHTML = [
      [rooms, '房间'], [enemies, '敌人'],
      [`${num(length)} m`, '主线'], [`${num(area)} m²`, '面积'],
    ].map(([value, label]) => `<div><b>${esc(value)}</b><span>${label}</span></div>`).join('');
  }

  function renderLevels() {
    const data = state.data;
    if (!data) return;
    const floors = [...(data.floors || [])].sort((a, b) => a.elevation - b.elevation);
    $('levelsPanel').innerHTML = floors.map(floor => {
      const active = !isAllFloors() && floorSelected(floor.id);
      return `<button type="button" data-level="${esc(floor.id)}" class="${active ? 'active' : ''}" aria-pressed="${active}" title="点击勾选/取消显示此楼层（支持多选；Alt+点击独显单层）"><b>${esc(floor.name)}</b><span>${esc(floor.note || `${num(floor.elevation)} m`)}</span></button>`;
    }).join('') || '<p class="wb-hint">无楼层信息</p>';
    $('levelsPanel').querySelectorAll('[data-level]').forEach(button => {
      button.onclick = event => {
        toggleFloorSelection(button.dataset.level, { exclusive: Boolean(event?.altKey) });
        renderFloors();
        renderLevels();
        fit();
      };
    });
  }

  function renderDesignNotes() {
    const notes = Array.isArray(state.data?.meta?.designNotes) ? state.data.meta.designNotes : [];
    $('designNotes').innerHTML = notes.length ? notes.map(note => `<p>${esc(note)}</p>`).join('') : '<p>暂无设计说明</p>';
  }

  function setPaceViewMode(mode) {
    state.paceViewMode = (mode === 'beats' || mode === 'stages') ? 'beats' : 'time';
    renderPacing();
  }

  function fmtPaceClock(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  function paceNodeCursorSample(nm) {
    const m = state.pacing?.m;
    if (!m || !m.samples?.length || !nm) return null;
    let sample = m.samples[0];
    for (const s of m.samples) if (Math.abs(s.s - nm.t) < Math.abs(sample.s - nm.t)) sample = s;
    return {
      ...sample,
      s: nm.t,
      p: sample ? sample.p : nm.curveP,
      x: nm.x, y: nm.y, z: nm.z,
      nodeId: nm.nodeId,
      linkedTitle: `#${nm.step} ${nm.title}`,
      bandA: nm.tStart, bandB: nm.tEnd,
    };
  }

  function applyPaceNodeCursor(nm) {
    const sample = paceNodeCursorSample(nm);
    if (sample) setPaceCursor(sample);
  }

  // Story node <-> pacing curve <-> map ring linkage.
  // fromChart=false: clicked bottom story chip (we also notify strip if needed). fromChart=true: clicked curve badge (we notify strip).
  function linkStoryNodeToPacing(nodeId, { fromChart = false, centerMap = true } = {}) {
    if (!state.data || !window.ViewerPacing) return false;
    const panel = $('pacingPanel');
    if (panel && panel.classList.contains('collapsed') && $('pacingToggle')) $('pacingToggle').click();
    if (!state.pacing || !state.pacing.m) renderPacing();
    const storyNode = (state.data.storyNodes || []).find(n => n.id === nodeId);
    const linkTag = storyNode?.emotionTag?.tag || ('emotion:' + nodeId);
    const nm = (state.pacing?.m?.nodeMarkers || []).find(x => x.tag === linkTag || x.nodeId === nodeId);
    if (!nm) return false;
    state.pacePinnedNodeId = nm.nodeId;
    renderPacing();
    if (state.layers.heat && (state.heatWaveKey || 'follow') === 'follow') refreshHeatLayerNow();

    if (centerMap && state.mode !== '3d' && state.view) {
      const mx = nm.x, my = -nm.z;
      const v = state.view;
      if (mx < v.x + v.w * 0.08 || mx > v.x + v.w * 0.92 || my < v.y + v.h * 0.12 || my > v.y + v.h * 0.86) {
        const from = { ...v };
        state.view.x = nm.x - v.w / 2;
        state.view.y = -nm.z - v.h / 2;
        glideFrom(from);
      }
    }
    if (fromChart) {
      window.dispatchEvent(new CustomEvent('workbench:pace-link-node', { detail: { nodeId: nm.nodeId, tag: nm.tag, title: nm.title } }));
    }
    return true;
  }

  function renderPacing() {
    const data = state.data;
    const panel = $('pacingPanel');
    if (!data || !window.ViewerPacing || !(data.routes || []).length || !(data.enemies || []).length) {
      panel.hidden = true;
      state.pacing = null;
      return;
    }
    const pacing = data.meta?.pacing || {};
    const mode = state.paceViewMode === 'beats' ? 'beats' : 'time';
    // Same unified time-domain Booth model and parameters as Agent analyzeMap -> pacingSummary.
    const m = window.ViewerPacing.compute({
      data,
      weights: pacing.weights || undefined,
      wallOcclusion: state.pacingOcclusion,
    });
    if (!m) {
      panel.hidden = true;
      state.pacing = null;
      return;
    }
    // Measured telemetry from real 3D playtest in this session (if any).
    let measured = null;
    try {
      const raw = view3d?.debug?.playtestTrace?.samples || view3d?.playtestTrace?.samples || [];
      if (raw.length >= 6 && typeof window.ViewerPacing.computeMeasuredTrace === 'function') measured = window.ViewerPacing.computeMeasuredTrace(raw);
    } catch { measured = null; }
    m.measured = measured;

    const sp = m.peak || { s: 0, v: 0 };
    const peakV = Number.isFinite(sp.v) ? sp.v : 0;
    panel.hidden = false;
    const zh = (document.documentElement.lang || 'zh-CN').startsWith('zh');
    const modeBtn = $('paceModeBtn');
    const isBeats = mode === 'beats';
    if (modeBtn) {
      modeBtn.textContent = isBeats ? (zh ? '当前：节拍分段' : 'Mode: Beats') : (zh ? '当前：时间曲线' : 'Mode: Time curve');
      modeBtn.title = isBeats
        ? (zh ? '当前按节拍分段显示各遭遇峰值（横轴仍为真实秒数）。点击切回连续时间曲线。' : 'Beat spans by estimated duration. Click to return to continuous time curve.')
        : (zh ? '当前显示连续时间预测强度曲线（0–10）。点击切换为节拍分段对比。' : 'Continuous predicted intensity over time (0-10). Click to compare beat spans.');
      modeBtn.classList.toggle('active', isBeats);
      modeBtn.setAttribute('aria-pressed', String(isBeats));
    }
    const health = Number.isFinite(m.healthScore) ? m.healthScore : 100;
    $('pacingSummary').textContent = isBeats
      ? (zh ? `节拍 ${m.stages.length} 段 · 预计 ${fmtPaceClock(m.L)} · 峰值 ${peakV.toFixed(1)}/10 · 健康 ${health}` : `${m.stages.length} beats · ~${fmtPaceClock(m.L)} · Peak ${peakV.toFixed(1)}/10 · Health ${health}`)
      : (zh ? `预计 ${fmtPaceClock(m.L)} · 峰值 ${peakV.toFixed(1)}/10 @ ${fmtPaceClock(sp.s)}${measured ? ` · 实测峰 ${measured.peak.v.toFixed(1)}` : ''} · 健康 ${health}` : `~${fmtPaceClock(m.L)} · Peak ${peakV.toFixed(1)}/10 @ ${fmtPaceClock(sp.s)}${measured ? ` · Measured ${measured.peak.v.toFixed(1)}` : ''} · Health ${health}`);

    const codeTag = { MISSING_HOOK: zh ? '缺开场钩子' : 'No hook', FLAT_ZONE: zh ? '长平段' : 'Flat zone', NO_RELIEF: zh ? '缺回落' : 'No relief', EARLY_CLIMAX: zh ? '高潮过早' : 'Early climax', LONG_TAIL: zh ? '尾段拖沓' : 'Long tail', NO_ESCALATION: zh ? '峰值不递进' : 'No escalation', FATIGUE_RISK: zh ? '高强度疲劳' : 'Fatigue', DOWNTIME_RISK: zh ? '低平冷场' : 'Downtime', SUSTAINED_PEAK: zh ? '持续高压' : 'Sustained peak', CURIOSITY_GAP: zh ? '久无新意' : 'Curiosity gap' };
    const diags = m.diagnostics || [];
    const diagLine = diags.length
      ? diags.slice(0, 2).map(d => `【${codeTag[d.code] || d.code}】${d.message}`).join('；')
      : (zh ? '曲线结构检查未发现明显问题。' : 'No structural pacing issues flagged.');
    const overlayNote = measured
      ? (zh ? '蓝线=本次 3D 漫游实测强度积分。' : 'Blue = measured from this 3D playtest.')
      : (zh ? '3D 漫游后自动叠加蓝线实测。' : 'Playtest in 3D to overlay measured blue line.');
    $('pacingNote').textContent = `${overlayNote} ${diagLine}`;
    $('pacingNote').title = diags.length
      ? diags.map(d => `【${codeTag[d.code] || d.code}】${d.message}\n建议：${d.suggestion || ''}`).join('\n\n')
      : (zh ? '预测模型：Booth (L4D 2009) 强度积分 + Schell 兴趣曲线参考；诊断规则源自 MIT fun-curve。' : 'Model: Booth (2009) + Schell; diagnostics adapted from MIT fun-curve.');

    const W = 1000, H = 150, padL = 24, padR = 12, padT = 42, padB = 22;
    const pw = W - padL - padR, ph = H - padT - padB;
    const xSpan = Math.max(10, m.L, measured ? measured.durationSec : 0);
    const pmax = 10; // fixed 0-10 emotional intensity scale (never stretched per-curve)
    const X = value => padL + (value / xSpan) * pw;
    const Y = value => padT + (1 - Math.max(0, Math.min(pmax, value)) / pmax) * ph;
    let svg = '';

    // Horizontal grid at 0/2/4/6/8/10 intensity
    for (let lv = 0; lv <= 10; lv += 2) {
      svg += `<line x1="${padL}" y1="${Y(lv).toFixed(1)}" x2="${W - padR}" y2="${Y(lv).toFixed(1)}" stroke="#8a7d66" stroke-width="${lv === 0 ? 1 : 0.6}" opacity="${lv === 0 ? '.5' : '.18'}"/>`;
      svg += `<text x="${padL - 3}" y="${(Y(lv) + 3).toFixed(1)}" text-anchor="end" font-size="8.5" class="wb-pace-tick">${lv}</text>`;
    }

    // Beat background bands (time-spans)
    for (const band of m.bands || []) {
      const x0 = X(band.a).toFixed(1), x1 = X(band.b).toFixed(1);
      svg += `<path class="wb-pace-band" d="M ${x0} ${padT} H ${x1} V ${H - padB} H ${x0} Z" fill="${band.color || '#b58a3c'}"/>`;
    }

    // Rest spans (Booth relief valleys) subtle highlight
    for (const [a, b] of m.rest || []) {
      const x0 = X(a).toFixed(1), x1 = X(b).toFixed(1);
      svg += `<path class="wb-pace-rest" d="M ${x0} ${padT} H ${x1} V ${H - padB} H ${x0} Z" fill="#5e8c6a"/>`;
    }

    // Persistent highlighted span for linked/pinned story node
    const pinnedNode = state.pacePinnedNodeId ? (m.nodeMarkers || []).find(x => x.nodeId === state.pacePinnedNodeId) : null;
    if (state.pacePinnedNodeId && !pinnedNode) state.pacePinnedNodeId = null;
    if (pinnedNode) {
      const x0 = X(pinnedNode.tStart).toFixed(1), x1 = X(pinnedNode.tEnd).toFixed(1), xt = X(pinnedNode.t).toFixed(1);
      svg += `<g id="pacePinnedBandGroup"><path class="wb-pace-pinned-band" d="M ${x0} ${padT} H ${x1} V ${H - padB} H ${x0} Z"/>`;
      svg += `<line x1="${x0}" y1="${padT}" x2="${x0}" y2="${H - padB}" class="wb-pace-pinned-edge"/><line x1="${x1}" y1="${padT}" x2="${x1}" y2="${H - padB}" class="wb-pace-pinned-edge"/>`;
      svg += `<line x1="${xt}" y1="${padT}" x2="${xt}" y2="${H - padB}" class="wb-pace-pinned-cursor"/>`;
      svg += `</g>`;
    }

    // Reference Schell interest-curve shape (dashed purple)
    if (Array.isArray(m.referenceCurve) && m.referenceCurve.length > 2) {
      svg += `<polyline points="${m.referenceCurve.map(pt => `${X(pt.s).toFixed(1)},${Y(pt.p).toFixed(1)}`).join(' ')}" class="wb-pace-ref" fill="none"/>`;
    }

    if (isBeats) {
      const bandColorFor = idx => (m.bands && m.bands[idx] && m.bands[idx].color) || null;
      for (let si = 0; si < m.stages.length; si++) {
        const st = m.stages[si];
        const x0 = X(st.tStart).toFixed(1), x1 = X(st.tEnd).toFixed(1), yTop = Y(st.p).toFixed(1);
        const colAttr = bandColorFor(si) ? ` style="fill:${bandColorFor(si)}"` : '';
        svg += `<path class="wb-pace-bar" d="M ${x0} ${yTop} H ${x1} V ${H - padB} H ${x0} Z"${colAttr}/>`;
        svg += `<line x1="${x1}" y1="${padT}" x2="${x1}" y2="${H - padB}" stroke="#8a7d66" stroke-width=".6" opacity=".25"/>`;
        if (X(st.tEnd) - X(st.tStart) > 34) {
          const mtShort = { qte: 'QTE', barrage: '弹雨', parkour: '跳跃', pursuit: '追逐', stealth: '潜行' }[st.mechanicType];
          const short = mtShort || String(st.label || '').replace(/[（(].*?[)）]/g, '').split('·').pop().trim().slice(0, 6);
          svg += `<text x="${((X(st.tStart) + X(st.tEnd)) / 2).toFixed(1)}" y="${H - padB - 4}" text-anchor="middle" font-size="8.5" class="wb-pace-tick">${esc(short)}</text>`;
        }
      }
    } else {
      svg += `<polyline points="${m.samples.map(sample => `${X(sample.s).toFixed(1)},${Y(sample.p).toFixed(1)}`).join(' ')}" class="wb-pace-curve"/>`;
    }

    // Measured curve overlay (blue)
    if (measured) {
      svg += `<polyline points="${measured.samples.map(sample => `${X(sample.s).toFixed(1)},${Y(sample.p).toFixed(1)}`).join(' ')}" class="wb-pace-measured" fill="none"/>`;
    }

    const peakX = X(sp.s || 0), peakY = Y(peakV);
    svg += `<circle cx="${peakX.toFixed(1)}" cy="${peakY.toFixed(1)}" r="3.2" class="wb-pace-peak-dot"/>`;
    svg += `<text class="wb-pace-peak" x="${Math.min(W - 130, peakX + 6).toFixed(1)}" y="${Math.max(12, peakY - 6).toFixed(1)}" font-size="10">${zh ? '峰值' : 'Peak'} ${peakV.toFixed(1)} @ ${fmtPaceClock(sp.s)}</text>`;

    // Legend top-right
    const lx = W - padR - 232, ly = 9;
    svg += `<g font-size="9" class="wb-pace-tick">`
      + `<line x1="${lx}" y1="${ly}" x2="${lx + 16}" y2="${ly}" class="wb-pace-curve"/><text x="${lx + 20}" y="${ly + 3}">${zh ? '预测' : 'Pred'}</text>`
      + `<line x1="${lx + 50}" y1="${ly}" x2="${lx + 66}" y2="${ly}" class="wb-pace-ref"/><text x="${lx + 70}" y="${ly + 3}">${zh ? '参考' : 'Ref'}</text>`
      + `<line x1="${lx + 102}" y1="${ly}" x2="${lx + 118}" y2="${ly}" class="wb-pace-measured"${measured ? '' : ' opacity=".4"'}/><text x="${lx + 122}" y="${ly + 3}"${measured ? '' : ' opacity=".55"'}>${measured ? (zh ? '实测(漫游)' : 'Measured') : (zh ? '实测(未漫游)' : 'No telemetry')}</text>`
      + `</g>`;

    // Time ticks m:ss
    const niceSteps = [10, 15, 20, 30, 45, 60, 90, 120, 180, 300];
    const stepSec = niceSteps.find(v => xSpan / v <= 7) || 600;
    for (let t = 0; t <= xSpan + 0.01; t += stepSec) {
      const x = X(t).toFixed(1);
      svg += `<line x1="${x}" y1="${H - padB}" x2="${x}" y2="${H - padB + 3}" stroke="#8a7d66" stroke-width=".8"/>`;
      svg += `<text x="${x}" y="${H - 6}" text-anchor="middle" font-size="9" class="wb-pace-tick">${fmtPaceClock(t)}</text>`;
    }

    svg += `<rect class="wb-pace-hit" x="${padL}" y="${padT}" width="${pw}" height="${H - padT}" fill="transparent"/>`;
    // Story node number badges along top: stems/dots non-interactive layer so badge <g> hit box is just its pill.
    const lxLegend = W - padR - 232;
    const rowLastX = [-Infinity, -Infinity];
    const badgePos = [];
    for (const nm of m.nodeMarkers || []) {
      let bx = Math.max(padL + 11, Math.min(W - padR - 11, X(nm.t)));
      const row = (bx <= lxLegend - 26 && bx - rowLastX[0] >= 24) ? 0 : 1;
      if (row === 1 && bx - rowLastX[1] < 23) bx = Math.min(W - padR - 11, rowLastX[1] + 23);
      rowLastX[row] = bx;
      badgePos.push({ nm, bx, by: row === 0 ? 11 : 27 });
    }
    svg += `<g class="wb-pace-node-stems" pointer-events="none">`;
    for (const { nm, bx, by } of badgePos) {
      svg += `<line x1="${bx.toFixed(1)}" y1="${by + 7}" x2="${X(nm.t).toFixed(1)}" y2="${Y(nm.curveP).toFixed(1)}" class="wb-pace-node-stem"/>`;
      svg += `<circle cx="${X(nm.t).toFixed(1)}" cy="${Y(nm.curveP).toFixed(1)}" r="2.3" class="wb-pace-node-dot"/>`;
    }
    svg += `</g><g id="paceNodeBadges">`;
    for (const { nm, bx, by } of badgePos) {
      const isAct = pinnedNode && pinnedNode.nodeId === nm.nodeId;
      const tip = `#${nm.step} ${nm.title} · ${fmtPaceClock(nm.t)} · 强度 ${nm.curveP.toFixed(1)}/10（点击定位到曲线与地图）`;
      svg += `<g class="wb-pace-node-badge${isAct ? ' active' : ''}" data-node-id="${esc(nm.nodeId)}" style="cursor:pointer">`
        + `<title>${esc(tip)}</title>`
        + `<rect class="wb-pace-badge-rect" x="${(bx - 10).toFixed(1)}" y="${by - 8}" width="20" height="16" rx="5"/>`
        + `<text x="${bx.toFixed(1)}" y="${by + 3.5}" text-anchor="middle" pointer-events="none">${esc(String(nm.step))}</text>`
        + `</g>`;
    }
    svg += `</g><g id="paceHover" pointer-events="none"></g>`;
    $('pacingChart').innerHTML = svg;
    state.pacing = { m, curve: m, measured, mode, nodeMarkers: m.nodeMarkers || [], X, Y, padL, pw, W, H, padT, padB, xSpan, aggro: pacing.aggro || 8, profile: routeProfile(data) };
    renderHeatWaveSelect(m);
    state.paceCursor = null;
    if (pinnedNode) applyPaceNodeCursor(pinnedNode);
  }


  /* Unified pressure heatmap: calls the same ViewerPacing pressure engine as the curve,
     covering walkable rooms AND walkable terrain surfaces (slopes, caves, bridges) with
     layer separation. Supports optional per-surface selection for 3D draped layers. */
  const HEAT_STOPS = [[255, 236, 160], [244, 170, 70], [214, 84, 52], [128, 28, 46]];
  const HEAT_LEGEND_BAR = '<span style="display:inline-block;width:46px;height:8px;border-radius:2px;vertical-align:middle;margin:0 4px;background:linear-gradient(90deg,rgb(255,236,160),rgb(244,170,70),rgb(214,84,52),rgb(128,28,46))"></span>';
  const heatCache = new Map();

  // Resolve which enemy set feeds the pressure heatmap based on heatWaveSelect + pinned/selected node.
  function resolveHeatEnemySet(m) {
    const data = state.data;
    if (!data || !m) return {};
    const mode = state.heatWaveKey || 'follow';
    if (mode === 'opening') return {};
    if (mode === 'all') return { enemyIds: (data.enemies || []).map(e => e.id) };
    const findStage = id => (m.stages || []).find(st => st.id === id);
    if (mode.startsWith('stage:')) {
      const st = findStage(mode.slice(6));
      if (st) return { enemyIds: st.enemyIds || [] };
      return {};
    }
    // 'follow': follow pinned story node (bottom strip click / curve badge) or selected entity on map
    const focusId = state.pacePinnedNodeId || state.selected || null;
    if (focusId) {
      const nm = (m.nodeMarkers || []).find(x => x.nodeId === focusId || x.tag === focusId);
      if (nm?.beatId) {
        const st = findStage(nm.beatId);
        if (st && (st.enemyIds || []).length) return { enemyIds: st.enemyIds };
      }
    }
    return {}; // fallback: default opening deployed enemy set
  }

  function renderHeatWaveSelect(m) {
    const sel = $('heatWaveSelect');
    if (!sel || !m) return;
    const zh = (document.documentElement.lang || 'zh-CN').startsWith('zh');
    if (!state.heatWaveKey) state.heatWaveKey = 'follow';
    const short = label => String(label || '').replace(/[（(].*?[)）]/g, '').split('·').pop().trim().slice(0, 7);
    const opts = [
      { v: 'follow', l: zh ? '热力：跟随选中节点' : 'Heat: follow selection' },
      { v: 'opening', l: zh ? '热力：开局部署' : 'Heat: initial' },
      { v: 'all', l: zh ? '热力：全部敌人' : 'Heat: all enemies' },
    ];
    for (const st of m.stages || []) {
      if ((st.enemyIds || []).length || st.kind === 'mechanic') opts.push({ v: `stage:${st.id}`, l: (zh ? '热力：' : '') + short(st.label) });
    }
    sel.innerHTML = opts.map(o => `<option value="${esc(o.v)}">${esc(o.l)}</option>`).join('');
    sel.value = opts.some(o => o.v === state.heatWaveKey) ? state.heatWaveKey : 'follow';
    if (!opts.some(o => o.v === state.heatWaveKey)) state.heatWaveKey = 'follow';
    sel.onchange = () => {
      state.heatWaveKey = sel.value;
      // Selecting a wave/source enables the heat layer so user sees the result immediately.
      if (!state.layers.heat) { state.layers.heat = true; if (typeof renderLayers === 'function') renderLayers(); }
      heatCache.clear();
      if (state.layers.heat) render();
      view3d?.sync();
    };
  }

  function refreshHeatLayerNow() {
    heatCache.clear();
    if (state.layers.heat) render();
    view3d?.sync();
  }

  function heatField(floorId, surfaceIds = null) {
    const data = state.data;
    const surfKey = Array.isArray(surfaceIds) ? surfaceIds.slice().sort().join(',') : '';
    const waveTag = `${state.heatWaveKey || 'follow'}@${state.heatWaveKey === 'follow' ? (state.pacePinnedNodeId || state.selected || '') : ''}`;
    const key = `influence-v2|${state.key}|${floorId}|${surfKey}|${state.pacingOcclusion ? 'occ' : 'raw'}|${waveTag}|${state.revision}`;
    if (heatCache.has(key)) return heatCache.get(key);
    if (!window.ViewerPacing?.computeHeat) { heatCache.set(key, null); return null; }
    const pacing = data.meta?.pacing || {};
    const waveQ = state.pacing?.m ? resolveHeatEnemySet(state.pacing.m) : {};
    const res = window.ViewerPacing.computeHeat(data, {
      floorId: floorId || 'all',
      surfaceIds,
      wallOcclusion: state.pacingOcclusion,
      weights: pacing.weights || undefined,
      lambda: pacing.lambda || 5.5,
      ...waveQ,
    });
    // Fixed 0-10 color scale: color never normalizes by per-field max (same red = same field pressure everywhere).
    if (!res || !res.max || res.max < 0.02) { heatCache.set(key, null); return null; }
    const canvas = paintField(res.values, res.nx, res.nz, value => {
      const t = value < 0 ? 0 : Math.max(0, Math.min(1, value / 10));
      return t < .025 ? null : rampColor(HEAT_STOPS, t, 255 * (.22 + .6 * t));
    });
    const field = { canvas, url: canvas.toDataURL(), bounds: res.bounds, max: 10, fieldPeak: res.max, scaleFixed: true, cell: res.cell };
    if (heatCache.size > 80) heatCache.clear();
    heatCache.set(key, field);
    return field;
  }

  // Colour a grid (row 0 = north) into a canvas; colorOf returns [r, g, b, a] or null.
  function paintField(values, nx, nz, colorOf) {
    const canvas = document.createElement('canvas');
    canvas.width = nx;
    canvas.height = nz;
    const context = canvas.getContext('2d');
    const image = context.createImageData(nx, nz);
    for (let k = 0; k < values.length; k++) {
      const rgba = colorOf(values[k]);
      if (rgba) image.data.set(rgba, k * 4);
    }
    context.putImageData(image, 0, 0);
    return canvas;
  }

  function rampColor(stops, t, alpha) {
    const f = Math.max(0, Math.min(.999, t)) * (stops.length - 1), lo = Math.floor(f), mix = f - lo;
    return [0, 1, 2].map(c => stops[lo][c] + (stops[lo + 1][c] - stops[lo][c]) * mix).concat(alpha);
  }

  /* Extraction distance: walking distance from every walkable spot to the nearest exit,
     per floor (map-geometry.js: rooms only connect through doors, solid objects block).
     Exits are auto-detected — exit-route end points, kind extract/exit, names like
     "E1 …" or containing 撤离点/撤离标记/出口 — and can be switched off in the side panel. */
  const EXIT_NAME = /(^|[\s·|])E\d+(?=$|[\s·|])|撤离点|撤离标记|出口/;
  const EXIT_KINDS = ['extract', 'extraction', 'exit'];
  const DIST_STOPS = [[96, 186, 152], [232, 220, 120], [222, 140, 76], [118, 64, 124]];
  const exitCache = new Map();

  function exitCandidates(data) {
    const list = [];
    for (const route of data.routes || []) {
      if (route.kind !== 'exit' || !route.points?.length) continue;
      const end = route.points[route.points.length - 1];
      list.push({ key: `route:${route.id}`, id: route.id, label: `${route.name || route.id} · 终点`, floorId: route.floorId, source: { point: [end[0], end[1]] }, why: '离场路线' });
    }
    const things = [...(data.rooms || []).map(e => ({ ...e, _type: 'room' })), ...(data.objects || []).map(e => ({ ...e, _type: 'object' }))];
    for (const entity of things) {
      if (!entity.points?.length || entity.kind === 'sign') continue;
      const byKind = EXIT_KINDS.includes(String(entity.kind || '').toLowerCase());
      if (!byKind && !EXIT_NAME.test(entity.name || '')) continue;
      list.push({ key: `${entity._type}:${entity.id}`, id: entity.id, label: entity.name || entity.id, floorId: entity.floorId, source: { points: entity.points }, why: byKind ? `kind ${entity.kind}` : '名称' });
    }
    return list;
  }

  const visibleFloorIds = () => selectedFloorIds();
  const activeExits = () => exitCandidates(state.data).filter(candidate => !state.exitOff.has(candidate.key));

  /* Fields for every floor at once: stairs are portals, so a floor without an exit is
     still reachable through them. Each pass hands every stair the best distance at its
     footprint on one floor (+ stair length) as a seed for the other floor; repeat until
     nothing improves (distances only shrink, so this settles within a few passes). */
  function exitFields() {
    const data = state.data;
    const active = activeExits();
    const key = `${state.key}|${active.map(candidate => candidate.key).join(',')}`;
    if (exitCache.has(key)) return exitCache.get(key);
    const G = window.WorkbenchGeometry;
    const floorIds = (data.floors || []).length ? data.floors.map(floor => floor.id) : [undefined];
    const elevation = id => (data.floors || []).find(floor => floor.id === id)?.elevation || 0;
    const compute = (floorId, portals) => {
      const rooms = (data.rooms || []).filter(room => room.points?.length >= 3 && room.floorId === floorId);
      if (!rooms.length) return null;
      const b = boundsOf(data, floorId);
      const exits = active.filter(candidate => candidate.floorId === floorId);
      const field = G.distanceField({
        rooms,
        doors: (data.doors || []).filter(door => door.floorId === floorId),
        solids: (data.objects || []).filter(object => blocksWalking(object) && object.floorId === floorId && object.points?.length >= 3),
        sources: [...exits.map(candidate => candidate.source), ...portals],
        bounds: b,
        cell: Math.max(.4, Math.max(b.maxX - b.minX, b.maxZ - b.minZ) / 180),
      });
      return Object.assign(field, { exits: exits.length, portals: portals.length });
    };
    let portals = new Map(), fields = new Map();
    for (let pass = 0; pass <= floorIds.length + 1; pass++) {
      fields = new Map(floorIds.map(floorId => [floorId, compute(floorId, portals.get(floorId) || [])]));
      const next = new Map();
      for (const stair of data.stairs || []) {
        if (!stair.points?.length) continue;
        const box = bboxOf(stair);
        const length = Math.max(box.maxX - box.minX, box.maxZ - box.minZ) + Math.abs(elevation(stair.toFloorId) - elevation(stair.fromFloorId));
        for (const [a, b] of [[stair.fromFloorId, stair.toFloorId], [stair.toFloorId, stair.fromFloorId]]) {
          const field = fields.get(a);
          const d = field ? G.minInPolygon(field, stair.points) : Infinity;
          if (d === Infinity || !fields.get(b)) continue;
          if (!next.has(b)) next.set(b, []);
          next.get(b).push({ points: stair.points, d: d + length });
        }
      }
      for (const obj of data.objects || []) {
        if (obj.kind !== 'ladder') continue;
        const lad = G.resolveLadderGeometry ? G.resolveLadderGeometry(data, obj, { overrides: state.overrides }) : null;
        if (!lad || !lad.isCrossFloor || !lad.climbable) continue;
        const cost = lad.height * 1.45;
        const lowPts = obj.points;
        const highPts = lad.openingPoints || obj.points;
        for (const [a, b, aPts, bPts] of [
          [lad.lowFloorId, lad.upperFloorId, lowPts, highPts],
          [lad.upperFloorId, lad.lowFloorId, highPts, lowPts],
        ]) {
          const field = fields.get(a);
          const d = field ? G.minInPolygon(field, aPts) : Infinity;
          if (d === Infinity || !fields.get(b)) continue;
          if (!next.has(b)) next.set(b, []);
          next.get(b).push({ points: bPts, d: d + cost });
        }
      }
      const signature = map => JSON.stringify([...map].map(([floorId, list]) => [floorId, list.map(item => Math.round(item.d * 10))]));
      if (signature(next) === signature(portals)) break;
      portals = next;
    }
    // One colour scale across floors so the same colour means the same distance everywhere.
    const globalMax = Math.max(1, ...[...fields.values()].filter(Boolean).map(field => field.max));
    for (const field of fields.values()) {
      if (!field) continue;
      field.canvas = paintField(field.dist, field.nx, field.nz, value => {
        if (value < 0) return null;
        if (value === Infinity) return [140, 140, 140, 165];
        return rampColor(DIST_STOPS, value / globalMax, 150);
      });
      field.url = field.canvas.toDataURL();
    }
    exitCache.set(key, fields);
    return fields;
  }

  const exitField = floorId => exitFields().get(floorId) || null;

  function renderExitPanel() {
    const panel = $('exitPanel');
    panel.hidden = !state.layers.exits || !state.data;
    if (panel.hidden) return;
    const candidates = exitCandidates(state.data);
    const walk = Number(state.data.meta?.player?.walkSpeed) > 0 ? Number(state.data.meta.player.walkSpeed) : 4;
    let html = `<h3>撤离点（${candidates.length - candidates.filter(c => state.exitOff.has(c.key)).length}/${candidates.length}）</h3>`;
    html += candidates.map(candidate => `<label><input type="checkbox" data-exit="${esc(candidate.key)}" ${state.exitOff.has(candidate.key) ? '' : 'checked'}><button type="button" data-exit-locate="${esc(candidate.id)}" title="${esc(candidate.label)}">${esc(candidate.label)}</button><small>${esc(candidate.why)}</small></label>`).join('');
    if (!candidates.length) html += '<p>没识别到出口。在地图里给撤离点写 <code>objects[].kind: "extract"</code>，或加 <code>kind: "exit"</code> 的路线。</p>';
    const lines = visibleFloorIds().map(floorId => {
      const field = exitField(floorId);
      if (!field) return '';
      const share = field.walkable ? Math.round(field.unreachable / field.walkable * 100) : 0;
      const name = (state.data.floors || []).length > 1 ? `${floorName(floorId)}：` : '';
      if (!field.exits && !field.portals) return `<p>${esc(name)}本层没有出口，也没有楼梯通到能撤离的楼层。</p>`;
      return `<p>${esc(name)}最远 ${num(field.max)} m（≈ ${Math.round(field.max / walk)} s，步速 ${num(walk)} m/s）${share ? ` · <b style="color:var(--danger)">${share}% 可走区域到不了出口</b>` : ''}</p>`;
    }).join('');
    panel.innerHTML = html + lines;
  }

  // Readout under the cursor while the distance layer is on.
  function showDistanceTip(event) {
    const tip = $('mapTip');
    if (!state.layers.exits || state.mode !== '2d' || state.drag?.moved) {
      tip.hidden = true;
      return;
    }
    const local = new DOMPoint(event.clientX, event.clientY).matrixTransform($('map').getScreenCTM().inverse());
    const [x, z] = [local.x, -local.y];
    let d = null;
    for (const floorId of visibleFloorIds()) {
      const field = exitField(floorId);
      const value = field ? window.WorkbenchGeometry.sampleField(field, x, z) : null;
      if (value !== null) { d = value; break; }
    }
    if (d === null) {
      tip.hidden = true;
      return;
    }
    const walk = Number(state.data.meta?.player?.walkSpeed) > 0 ? Number(state.data.meta.player.walkSpeed) : 4;
    tip.textContent = d === Infinity ? '到不了任何出口（检查门或出口）' : `到最近出口 ${num(d)} m · 约 ${Math.round(d / walk)} s`;
    const rect = $('canvasWrap').getBoundingClientRect();
    tip.style.left = `${Math.min(rect.width - 190, event.clientX - rect.left + 14)}px`;
    tip.style.top = `${event.clientY - rect.top + 14}px`;
    tip.hidden = false;
  }

  /* Pacing chart ↔ map. Hovering the chart marks that point of the main route on the
     2D map and in 3D (with the aggro ring and the enemies inside it); clicking moves
     the view there. Samples come from viewer-pacing.js, so this matches the curve. */
  // Elevation along main(+exit) route by distance, so the 3D marker sits on the right floor.
  function routeProfile(data) {
    const elevation = id => (data.floors || []).find(floor => floor.id === id)?.elevation || 0;
    const main = (data.routes || []).find(route => route.kind === 'main') || (data.routes || [])[0];
    const exit = (data.routes || []).find(route => route.kind === 'exit');
    if (!main?.points) return [];
    const points = [
      ...main.points.map(p => [p[0], p[1], Number.isFinite(p[2]) ? p[2] : elevation(main.floorId)]),
      ...(exit ? exit.points.slice(1).map(p => [p[0], p[1], Number.isFinite(p[2]) ? p[2] : elevation(exit.floorId)]) : []),
    ];
    let s = 0;
    return points.map((p, index) => {
      if (index) s += Math.hypot(p[0] - points[index - 1][0], p[1] - points[index - 1][1]);
      return { s, y: p[2] };
    });
  }

  function elevationAt(profile, s) {
    if (!profile.length) return 0;
    for (let i = 1; i < profile.length; i++) {
      if (s <= profile[i].s) {
        const a = profile[i - 1], b = profile[i];
        return a.y + (b.y - a.y) * ((s - a.s) / Math.max(1e-6, b.s - a.s));
      }
    }
    return profile[profile.length - 1].y;
  }

  function paceSampleAt(clientX, clientY) {
    const chart = $('pacingChart');
    const pace = state.pacing;
    if (!pace || !chart.getScreenCTM()) return null;
    const local = new DOMPoint(clientX, clientY).matrixTransform(chart.getScreenCTM().inverse());
    const samples = pace.m.samples || [];
    if (!samples.length) return null;
    const target = Math.max(0, Math.min(pace.m.L, (local.x - pace.padL) / pace.pw * (pace.xSpan || pace.m.L)));
    let best = samples[0];
    for (const sample of samples) if (Math.abs(sample.s - target) < Math.abs(best.s - target)) best = sample;
    return best;
  }

  function setPaceCursor(sample) {
    const pace = state.pacing;
    state.paceCursor = sample && pace ? { ...sample, y: sample.y ?? elevationAt(pace.profile, sample.s) } : null;
    const hover = $('paceHover');
    $('pacingChart').classList.toggle('hovering', !!state.paceCursor);
    if (hover) {
      const c = state.paceCursor;
      if (!c) hover.innerHTML = '';
      else {
        const x = pace.X(c.s), y = pace.Y(c.p);
        const phaseZh = { build: '拉升', sustain: '峰值维持', fade: '峰值回落', relax: '休整' }[c.phase] || '';
        const room = c.room ? (state.data.rooms || []).find(item => item.id === c.room) : null;
        let measHtml = '', measText = '';
        if (pace.measured && pace.measured.samples?.length) {
          let bestM = pace.measured.samples[0];
          for (const ms of pace.measured.samples) if (Math.abs(ms.s - c.s) < Math.abs(bestM.s - c.s)) bestM = ms;
          if (Math.abs(bestM.s - c.s) < 6) {
            measText = ` · 实测 ${bestM.p.toFixed(1)}`;
            measHtml = `<circle cx="${x.toFixed(1)}" cy="${pace.Y(bestM.p).toFixed(1)}" r="3.2" fill="#2f80ed"/>`;
          }
        }
        const nearNm = c.linkedTitle ? null : (pace.nodeMarkers || []).find(nm => c.s >= nm.tStart - 1.5 && c.s <= nm.tEnd + 1.5);
        const headLabel = c.linkedTitle ? `${c.linkedTitle} · ` : (nearNm ? `节点 #${nearNm.step} 附近 · ` : '');
        const text = `${headLabel}${fmtPaceClock(c.s)} · 强度 ${c.p.toFixed(1)}/10${measText} · ${phaseZh}${!c.linkedTitle && c.label ? ` · ${c.label}` : ''}${c.n ? ` · 交战 ${c.n} 敌` : ''}${room ? ` · ${room.short || room.name}` : ''}`;
        const tx = x > pace.W - 300 ? x - 8 : x + 8;
        hover.innerHTML = `<line x1="${x.toFixed(1)}" y1="${pace.padT}" x2="${x.toFixed(1)}" y2="${pace.H - pace.padB}" class="wb-pace-hover-line"/>`
          + measHtml
          + `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4" class="wb-pace-hover-dot"/>`
          + `<text x="${tx.toFixed(1)}" y="${pace.padT + 11}" font-size="11" text-anchor="${tx < x ? 'end' : 'start'}" class="wb-pace-label">${esc(text)}</text>`;
      }
    }
    paintPaceCursor();
    view3d?.setCursor(state.paceCursor ? [state.paceCursor.x, state.paceCursor.z, state.paceCursor.y] : null, pace?.aggro || 8);
  }

  // 2D marker; redrawn after every render() because render replaces the SVG contents.
  function paintPaceCursor() {
    const svg = $('map');
    svg.querySelector('#wbPaceCursor')?.remove();
    const c = state.paceCursor;
    if (!c || !state.data) return;
    const aggro = state.pacing?.aggro || 8;
    const near = (c.nearby || []).filter(floorMatches);
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.id = 'wbPaceCursor';
    g.setAttribute('pointer-events', 'none');
    g.innerHTML = `<circle class="wb-pace-ring" cx="${c.x}" cy="${-c.z}" r="${aggro}"/>`
      + near.map(enemy => `<circle class="wb-pace-enemy" cx="${enemy.center[0]}" cy="${-enemy.center[1]}" r="1.1"/>`).join('')
      + `<circle class="wb-pace-dot" cx="${c.x}" cy="${-c.z}" r="${(labelSize() * .45).toFixed(2)}"/>`;
    svg.appendChild(g);
  }

  // Click on the chart: bring that route point to the middle of the 2D map / 3D view.
  function centerOnPace() {
    const c = state.paceCursor;
    if (!c) return;
    if (state.mode === '3d') {
      view3d?.lookAt([c.x, c.z, c.y]);
      return;
    }
    const from = { ...state.view };
    state.view.x = c.x - state.view.w / 2;
    state.view.y = -c.z - state.view.h / 2;
    glideFrom(from);
  }

  function renderMapList() {
    const keys = Object.keys(maps);
    $('mapCount').textContent = `${keys.length} 张`;
    if (!keys.length) {
      $('mapList').innerHTML = '<p class="wb-hint wb-map-empty">还没有地图，点下方「打开 JSON」或拖入地图文件。</p>';
      return;
    }
    $('mapList').innerHTML = keys.map(key => {
      const data = maps[key];
      const rooms = data.rooms?.length || 0;
      const enemies = data.enemies?.length || 0;
      const fullTitle = data.meta?.title || key;
      const shortTitle = fullTitle;
      const btn = `<button type="button" data-map="${esc(key)}" class="${desktop ? '' : (key === state.key ? 'active' : '')}" title="${esc(fullTitle)}"><b>${esc(shortTitle)}</b><small>${rooms} 房 · ${enemies} 敌</small></button>`;
      return desktop
        ? `<div class="wb-map-row${key === state.key ? ' active' : ''}">${btn}<button type="button" class="wb-map-del" data-remove-map="${esc(key)}" title="从列表移除（不删原文件）" aria-label="移除 ${esc(shortTitle)}">×</button></div>`
        : btn;
    }).join('');
    $('mapList').querySelectorAll('[data-map]').forEach(button => {
      button.onclick = () => {
        const diskEntry = state.desktopFiles.get(button.dataset.map);
        if (desktop && diskEntry) openDesktopFilePath(diskEntry.filePath);
        else loadMap(button.dataset.map);
      };
    });
    $('mapList').querySelectorAll('[data-remove-map]').forEach(button => {
      button.onclick = event => {
        event.stopPropagation();
        removeDesktopMap(button.dataset.removeMap);
      };
    });
  }

  function renderLayers() {
    const box = ([key, label]) => `<label><input type="checkbox" data-layer="${key}" ${state.layers[key] ? 'checked' : ''}>${label}</label>`;
    const group = (title, list) => `<div class="wb-layer-group"><h3>${title}</h3><div class="wb-layers">${list.map(box).join('')}</div></div>`;
    $('layerList').innerHTML = group('基础', LAYERS.filter(([key]) => !ANALYSIS_LAYERS.has(key))) + group('分析', LAYERS.filter(([key]) => ANALYSIS_LAYERS.has(key)));
    $('layerList').querySelectorAll('input').forEach(input => {
      input.onchange = () => {
        state.layers[input.dataset.layer] = input.checked;
        render();
        renderExitPanel();
        if (!state.layers.exits) $('mapTip').hidden = true;
      };
    });
  }

  function renderFloors() {
    const bar = $('floorBar');
    const floors = state.data?.floors || [];
    const options = [{ id: 'all', name: '全部' }, ...floors];
    const sig = options.map(floor => `${floor.id}:${floor.name || floor.id}`).join('|');
    const isBtnActive = id => (id === 'all' ? isAllFloors() : (!isAllFloors() && floorSelected(id)));
    if (bar.dataset.floorSig !== sig || !bar.querySelector('[data-floor]')) {
      bar.dataset.floorSig = sig;
      bar.innerHTML = options.map(floor => {
        const active = isBtnActive(floor.id);
        const tip = floor.id === 'all'
          ? '显示全部楼层'
          : '点击勾选/取消此楼层（支持多选对比；Alt+点击独显单层）';
        return `<button type="button" data-floor="${esc(floor.id)}" class="${active ? 'active' : ''}" aria-pressed="${active}" title="${esc(tip)}">${esc(floor.name || floor.id)}</button>`;
      }).join('');
      bar.querySelectorAll('[data-floor]').forEach(button => {
        button.onclick = event => {
          toggleFloorSelection(button.dataset.floor, { exclusive: Boolean(event?.altKey) });
          renderFloors();
          renderLevels();
          fit();
        };
      });
      return;
    }
    bar.querySelectorAll('[data-floor]').forEach(button => {
      const active = isBtnActive(button.dataset.floor);
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });
  }

  // meta.kindLegend entry for an object kind / enemy type: { label, note } or null.
  const kindLegendOf = kind => {
    const entry = state.data?.meta?.kindLegend?.[kind];
    return entry && typeof entry === 'object' && entry.label ? entry : null;
  };

  const ARCH_SPACE_LABELS = { indoor: '室内', outdoor: '室外', semi_outdoor: '半开放' };
  const ARCH_ROOF_LABELS = { open: '露天', covered: '完整覆盖', partial: '部分覆盖' };
  const ARCH_EDGE_LABELS = { wall: '实体墙', low_wall: '矮墙/半高墙', railing: '栏杆', open: '开放' };
  const WALL_STYLE_LABELS = { wall: '实体墙', low_wall: '半高隔墙 / 矮墙', railing: '栏杆' };

  function typeLabel(type) {
    return ({ room: '房间', terrain: '自由地形', object: '物件', enemy: '敌人', door: '门', window: '窗户', route: '路线', stairs: '楼梯', water: '水面', link: '机关连线', event: '触发事件' })[type] || type;
  }

  const TRIGGER_FRIENDLY_LABELS = {
    interact: '玩家与物件交互 (按 F)',
    enter_zone: '玩家进入区域',
    pressure_plate: '压板被踩下',
    kill: '敌人被击杀',
    clear_room: '房间被清空',
    capture_point: '占点读条完成',
    stealth_sight: '敌人发现玩家',
  };

  const ACTION_FRIENDLY_LABELS = {
    state_target: '打开或关闭门 / 改变物件状态',
    move_npc: '移动敌人到指定房间',
    alert_npc: '让敌人进入警戒状态',
    spawn_npc: '刷出敌人',
    teleport_player: '传送玩家',
    show_message: '显示提示信息',
  };

  function friendlyTriggerLabel(t) {
    const id = typeof t === 'string' ? t : t?.id;
    const badge = typeof t === 'object' && t?.badge ? `[${t.badge}] ` : '';
    return `${badge}${TRIGGER_FRIENDLY_LABELS[id] || (typeof t === 'object' ? t?.label : id) || id}`;
  }

  // Recommend sensible allowed triggers, default trigger, and default action based on the CURRENT selected entity.
  function recommendTriggerDefaults(entity, data) {
    const doors = data?.doors || [];
    const objs = data?.objects || [];
    const enemies = data?.enemies || [];
    const controlledTargets = [
      ...doors,
      ...objs.filter(o => o.id !== entity.id && Array.isArray(o.states) && o.states.length),
    ];
    const hasControlled = controlledTargets.length > 0;
    const hasEnemies = enemies.length > 0;

    let allowedTriggers = ['interact', 'enter_zone', 'pressure_plate', 'capture_point'];
    let defaultTrigger = 'interact';
    if (entity._type === 'enemy') {
      allowedTriggers = ['stealth_sight', 'kill'];
      defaultTrigger = entity.showSightRange === true ? 'stealth_sight' : 'kill';
    } else if (entity._type === 'room' || entity._type === 'terrain') {
      allowedTriggers = ['enter_zone', 'clear_room', 'capture_point'];
      const hasEnemiesInRoom = enemies.some(e => e.roomId === entity.id);
      defaultTrigger = hasEnemiesInRoom ? 'clear_room' : 'enter_zone';
    } else if (entity._type === 'object') {
      if (entity.kind === 'pressure-plate') {
        allowedTriggers = ['pressure_plate', 'enter_zone'];
        defaultTrigger = 'pressure_plate';
      } else if (entity.kind === 'trigger-zone') {
        allowedTriggers = ['enter_zone', 'capture_point', 'interact'];
        defaultTrigger = 'enter_zone';
      } else if (entity.kind === 'extract') {
        allowedTriggers = ['capture_point', 'enter_zone', 'interact'];
        defaultTrigger = 'capture_point';
      } else {
        allowedTriggers = ['interact', 'enter_zone', 'pressure_plate', 'capture_point'];
        defaultTrigger = 'interact';
      }
    }

    const recommendActionForTrigger = (trig) => {
      if (entity._type === 'enemy') {
        if (trig === 'stealth_sight') return 'alert_npc';
        if (hasControlled) return 'state_target';
        if (enemies.some(e => e.id !== entity.id && e.initialHidden)) return 'spawn_npc';
        return 'show_message';
      }
      if (entity._type === 'room') {
        if (trig === 'clear_room') return hasControlled ? 'state_target' : 'show_message';
        if (trig === 'enter_zone') {
          if (hasEnemies) return 'move_npc';
          return hasControlled ? 'state_target' : 'show_message';
        }
        return hasControlled ? 'state_target' : 'show_message';
      }
      if (entity._type === 'object') {
        if (entity.kind === 'extract') return 'show_message';
        if (entity.kind === 'trigger-zone') {
          if (hasEnemies) return 'move_npc';
          return hasControlled ? 'state_target' : 'show_message';
        }
        if (entity.kind === 'pressure-plate' || entity.kind === 'interaction' || entity.kind === 'power-source') {
          if (hasControlled) return 'state_target';
          if (hasEnemies) return 'move_npc';
          return 'show_message';
        }
        return hasControlled ? 'state_target' : 'show_message';
      }
      return hasControlled ? 'state_target' : (hasEnemies ? 'move_npc' : 'show_message');
    };

    return {
      allowedTriggers,
      defaultTrigger,
      defaultAction: recommendActionForTrigger(defaultTrigger),
      recommendActionForTrigger,
    };
  }

  function inspect(id, { preserveDom = false } = {}) {
    const inspectorEl = $('inspector');
    const entity = id ? indexData(state.data).get(id) : null;
    if (!entity) {
      delete inspectorEl.dataset.entityId;
      delete inspectorEl.dataset.structSig;
      inspectorEl.innerHTML = '<p class="wb-hint">点击地图上的房间、物件、敌人、路线或门查看详情。</p>';
      return;
    }
    if ($('inspectorPanel')) $('inspectorPanel').open = true;
    const G = window.WorkbenchGeometry;
    const index = indexData(state.data);
    const jump = (tid, label) => `<button type="button" class="wb-link-jump" data-jump="${esc(tid)}">${esc(label ?? index.get(tid)?.name ?? tid)}</button>`;

    const pairs = [
      ['类型', typeLabel(entity._type)],
      ['ID', entity.id],
    ];
    if (entity._type !== 'link') pairs.push(['楼层', floorName(entity.floorId)]);
    const add = (key, value) => { if (value !== undefined && value !== null && value !== '') pairs.push([key, value]); };
    const addHtml = (key, html) => { if (html) pairs.push([key, html, true]); };
    add('状态', ({ existing: '已落地', planned: '设计预设', annotation: '示意标注' })[entity.status] || entity.status);

    const allRules = G?.collectTriggerRules ? G.collectTriggerRules(state.data) : [];
    const stealthRules = allRules.filter(r => r.triggerType === 'stealth_sight');
    const relRules = ['object', 'door', 'enemy', 'room'].includes(entity._type)
      ? allRules.filter(r =>
          r.from.includes(entity.id) ||
          r.to.some(t => t.id === entity.id) ||
          r.actions.some(a => a.targetId === entity.id || a.toRoomId === entity.id || a.roomId === entity.id))
      : [];

    // Precompute object/enemy resolved snapshots once for both summary and form layers
    let enemySight = null, enemySpeed = 3.2, enemyHp = 100, enemyPatrol = null;
    if (entity._type === 'enemy') {
      enemySight = G?.resolveEnemySight
        ? G.resolveEnemySight(entity, stealthRules)
        : { range: Number(entity.sightRange) || 8, angleDeg: Number(entity.sightAngle) || 65, facingDeg: Number(entity.facing) || 0, showSightRange: entity.showSightRange === true };
      enemySpeed = G?.resolveEnemySpeed ? G.resolveEnemySpeed(entity) : (Number(entity.speed) > 0 ? Number(entity.speed) : 3.2);
      enemyHp = G?.resolveEnemyHp ? G.resolveEnemyHp(entity) : (Number(entity.hp) > 0 ? Math.round(Number(entity.hp)) : 100);
      enemyPatrol = G?.resolveEnemyPatrol ? G.resolveEnemyPatrol(entity, state.data) : { enabled: false, loop: true, point: null, roomId: null, floorId: entity.floorId };
    }

    let objMv = null, objBaseSolid = false, objBaseWalk = false, objBaseClimb = false;
    let objHasStates = false, objInitStId = null, objCurStId = null, objCurSt = null;
    let objStPresent = true, objStSolid = false, objStWalk = false, objStClimb = false;
    let objStHeight = 1.0, objStBaseH = 0;
    let objCapCardHtml = '';
    if (entity._type === 'object') {
      objMv = G?.normalizeMovableObject ? G.normalizeMovableObject(entity) : { enabled: false };
      const pmObj = G?.normalizePlayerMetrics ? G.normalizePlayerMetrics(state.data?.meta?.player) : { climb: { allowGenericObstacles: true, requireClimbableTag: false } };
      const nonClimbKind = ['floor-finish', 'floor-inlay', 'combat-space', 'trigger-zone', 'pressure-plate', 'roof', 'loot', 'interaction', 'extract'].includes(entity.kind);
      objBaseSolid = entity.solid !== undefined ? Boolean(entity.solid) : (objMv.enabled ? Boolean(objMv.solid) : false);
      objBaseWalk = typeof entity.walkable === 'boolean' ? entity.walkable : (objMv.enabled ? Boolean(objMv.walkable) : false);
      objBaseClimb = typeof entity.climbable === 'boolean'
        ? entity.climbable
        : (objMv.enabled ? Boolean(objMv.climbable) : (!nonClimbKind && !pmObj.climb.requireClimbableTag && pmObj.climb.allowGenericObstacles));
      objHasStates = Array.isArray(entity.states) && entity.states.length > 0;
      if (entity.kind === 'wall') {
        const effective = currentOf(entity);
        add('基础高度', `${G.resolveIndependentWallHeight(state.data, entity)} m（${Number.isFinite(entity.height) && entity.height >= 0 ? '显式' : '默认'}）`);
        add('生效高度', `${effective.height} m · ${floorName(effective.floorId ?? entity.floorId)}${effective.present ? '' : '（不在场）'}`);
      }
      if (objHasStates) {
        objInitStId = entity.initialState ?? entity.states[0].id;
        objCurStId = state.overrides[entity.id] ?? objInitStId;
        objCurSt = entity.states.find(s => s.id === objCurStId) || entity.states[0];
        objCurStId = objCurSt.id;
        objStPresent = objCurSt.present !== undefined ? objCurSt.present !== false : entity.present !== false;
        objStSolid = objCurSt.solid !== undefined ? objCurSt.solid !== false : objBaseSolid;
        objStWalk = objCurSt.walkable !== undefined ? Boolean(objCurSt.walkable) : objBaseWalk;
        objStClimb = objCurSt.climbable !== undefined ? Boolean(objCurSt.climbable) : objBaseClimb;
        objStHeight = Number.isFinite(Number(objCurSt.height)) && Number(objCurSt.height) > 0
          ? Number(objCurSt.height)
          : (Number.isFinite(Number(entity.height)) && Number(entity.height) > 0 ? Number(entity.height) : 1.0);
        objStBaseH = Number.isFinite(Number(objCurSt.baseHeight))
          ? Number(objCurSt.baseHeight)
          : (Number.isFinite(Number(entity.baseHeight)) ? Number(entity.baseHeight) : 0);
        if (entity.kind === 'wall') objStHeight = G.resolveIndependentWallHeight(state.data, entity, { height: objCurSt.height, floorId: objCurSt.floorId ?? entity.floorId });
      }
      if (G?.analyzeDynamicReachability && !['floor-finish', 'floor-inlay', 'combat-space', 'trigger-zone', 'pressure-plate', 'roof'].includes(entity.kind)) {
        const dr = G.analyzeDynamicReachability(state.data);
        const pInfo = (dr.platforms || []).find(p => p.id === entity.id);
        const pm = G.normalizePlayerMetrics(state.data.meta?.player);
        if (pInfo) {
          const stLabel = { walk_reachable: '✅ 自动跨步可达', climb_reachable: '✅ 可直接攀爬', jump_reachable: '✅ 跳跃可达', crate_assisted_climb: `📦 需箱子辅助攀爬 (${pInfo.crateUsed})`, mechanism_gated_room: '🔒 所在房间尚未解锁', unreachable: '❌ 超出当前能力范围' }[pInfo.status] || pInfo.status;
          objCapCardHtml = `<b>能力可达诊断</b>：ΔY=${pInfo.deltaY}m（攀爬上限 ${pm.climb.maxHeight}m）· ${esc(stLabel)}${pInfo.headroomM !== null ? ` · 净空 ${pInfo.headroomM}m` : ''}${pInfo.reasons?.length ? `<br><span style="color:#b8453a">原因：${esc(pInfo.reasons.join(' / '))}</span>` : ''}`;
        }
      }
    }

    if (entity._type === 'room') {
      add('节拍', entity.beat);
      add('面积', `${(entity.area || areaOf(entity.points || [])).toFixed(1)} m²`);
      if (G?.resolveRoomArchitecture) {
        const arch = G.resolveRoomArchitecture(state.data, entity, { overrides: state.overrides });
        const pct = v => `${Math.round((v || 0) * 100)}%`;
        add('空间', ARCH_SPACE_LABELS[arch.spaceType] || '未声明（按兼容默认显示）');
        add('顶部', `${ARCH_ROOF_LABELS[arch.roofCoverage] || '未声明'} · 实际覆盖 ${pct(arch.cover?.ratio)}${arch.ceilingHeight !== null ? ` · 净高 ${num(arch.ceilingHeight)} m` : ''}`);
        const extra = ['low_wall', 'railing', 'open'].filter(t => arch.edgeCounts[t]).map(t => `${ARCH_EDGE_LABELS[t]} ${arch.edgeCounts[t]}`).join(' · ');
        add('墙体', `${arch.wallHeight === 0 ? '无外围墙（开放）' : `默认 ${num(arch.wallHeight)} m${entity.wallHeight === undefined ? '（跟随层高）' : ''}`}${extra ? ` · ${extra}` : ''}`);
      } else if (entity.wallHeight !== undefined) add('墙高', entity.wallHeight === 0 ? '0（开放/露天）' : `${num(entity.wallHeight)} m`);
      add('敌人', `${(state.data.enemies || []).filter(e => e.roomId === entity.id).length} 个`);
      add('物件', `${(state.data.objects || []).filter(o => o.floorId === entity.floorId && o.points && pointInPoly(centerOf(o), entity.points)).length} 个`);
      add('职责', entity.role);
      add('预设', entity.preset);
      add('动线', entity.flow);
      add('备注', entity.note);
    } else if (entity._type === 'enemy') {
      const legend = kindLegendOf(entity.enemyType);
      add('类型', legend ? `${legend.label}（${entity.enemyType}）` : entity.enemyType);
      if (legend) add('说明', legend.note);
      add('等级', entity.tier);
      add('分支', entity.branch === 'optional' ? '可选' : '主线');
      add('房间', state.data.rooms?.find(room => room.id === entity.roomId)?.name || entity.roomId);
      add('生命', `${enemyHp}（配表值 · 试玩一击模拟）`);
      add('移速', `${num(enemySpeed)} m/s`);
      add('视野', `${num(enemySight.range)}m / ${num(enemySight.angleDeg)}° / ${num(enemySight.facingDeg)}°（${enemySight.showSightRange ? '显示扇形' : '隐藏扇形'}）`);
      if (enemyPatrol?.point) {
        const prName = state.data.rooms?.find(r => r.id === enemyPatrol.roomId)?.name || enemyPatrol.roomId || '';
        add('巡逻', `${enemyPatrol.enabled ? '自动巡逻' : '未启用'}（${enemyPatrol.loop ? '往返' : '单程'} → ${prName ? prName + ' ' : ''}[${num(enemyPatrol.point[0])}, ${num(enemyPatrol.point[1])}]）`);
      }
      add('机制', entity.mechanic);
      add('备注', entity.note);
    } else if (entity._type === 'route') {
      add('路线', entity.kind);
      add('长度', `${(entity.length || routeLength(entity.points || [])).toFixed(1)} m`);
      add('点数', `${(entity.points || []).length}`);
      const heights = (entity.points || []).filter(p => Number.isFinite(p[2])).map(p => p[2]);
      if (heights.length) add('标高', `${num(Math.min(...heights))} → ${num(Math.max(...heights))} m（跨层）`);
      add('备注', entity.note);
    } else if (entity._type === 'door') {
      add('宽度', `${num(entity.width)} m${playerRadius() > 0 ? ` · 玩家直径 ${num(playerRadius() * 2)} m` : ''}`);
      const now = doorState(entity);
      addHtml('初始状态', `${entity.initial === 'closed' ? '关' : '开'} <span class="wb-state-buttons">${[['open', '开'], ['closed', '关']].map(([value, label]) =>
        `<button type="button" data-set-state="${esc(entity.id)}" data-state="${value}" class="${now === value ? 'active' : ''}">${label}</button>`).join('')}</span>`);
      if (Number.isFinite(entity.height)) add('门洞高', `${num(entity.height)} m`);
      add('备注', entity.note);
    } else if (entity._type === 'stairs') {
      add('连接', `${floorName(entity.fromFloorId)} → ${floorName(entity.toFloorId)}`);
      add('方向', entity.direction === 'down' ? '下行' : '上行');
      add('低端', ({ N: '北侧', S: '南侧', E: '东侧', W: '西侧' })[entity.bottom] || (entity.bottom ? entity.bottom : '未标注（3D 推测）'));
      add('备注', entity.note);
    } else if (entity._type === 'water') {
      add('水面', entity.kind || 'water');
      add('备注', entity.note);
    } else if (entity._type === 'object') {
      const legend = kindLegendOf(entity.kind);
      const effSolid = objHasStates ? objStSolid : objBaseSolid;
      const effWalk = objHasStates ? objStWalk : objBaseWalk;
      const effBaseH = objHasStates ? objStBaseH : (Number.isFinite(entity.baseHeight) ? entity.baseHeight : 0);
      add('物件', legend ? `${legend.label}（${entity.kind}）` : entity.kind);
      if (legend) add('说明', legend.note);
      add('当前阻挡', effSolid ? '是' : '否');
      add('离地', `${num(effBaseH)} m`);
      add('可站人', effWalk ? '是' : '否');
      if (objHasStates) {
        addHtml('预览状态', `<span class="wb-state-buttons">${entity.states.map(item =>
          `<button type="button" data-set-state="${esc(entity.id)}" data-state="${esc(item.id)}" class="${item.id === objCurStId ? 'active' : ''}">${esc(item.name || item.id)}${item.id === objInitStId ? '（初始）' : ''}</button>`).join('')}</span>`);
      }
      add('备注', entity.note);
      add('素材', (entity.assets || []).join('、'));
    }
    if (entity._type === 'link' || entity._type === 'event') {
      const tType = G?.inferTriggerType ? G.inferTriggerType(entity, state.data) : 'interact';
      const tMeta = (G?.TRIGGER_TYPES || []).find(t => t.id === tType);
      add('名称', entity.name);
      add('触发方式', friendlyTriggerLabel(tMeta || tType));
      add('条件', entity.require === 'any' ? '任一 (OR)' : '全部 (AND)');
      addHtml('触发源', (Array.isArray(entity.from) ? entity.from : []).map(fid => jump(fid)).join(''));
      const stateName = (tid, value) => {
        const target = index.get(tid);
        if (target?._type === 'door') return value === 'open' ? '开' : value === 'closed' ? '关' : value;
        return (target?.states || []).find(item => item.id === value)?.name || value;
      };
      if (Array.isArray(entity.to) && entity.to.length) {
        addHtml('目标状态', entity.to.map(item => jump(item.id, `${index.get(item.id)?.name ?? item.id} → ${stateName(item.id, item.state)}`)).join(''));
      }
      if (Array.isArray(entity.actions) && entity.actions.length) {
        const describeAct = a => {
          if (a.type === 'move_npc') return `移动 ${index.get(a.targetId)?.name || a.targetId} → ${index.get(a.toRoomId)?.name || a.toRoomId}${a.patrol ? '（往返巡逻）' : ''}`;
          if (a.type === 'alert_npc') return `警戒 ${index.get(a.targetId || a.roomId)?.name || a.targetId || a.roomId}`;
          if (a.type === 'spawn_npc') return `刷出 ${index.get(a.targetId)?.name || a.targetId}`;
          if (a.type === 'teleport_player') return `传送玩家 → ${index.get(a.toRoomId)?.name || a.toRoomId}`;
          if (a.type === 'show_message') return `提示「${a.text || ''}」`;
          return a.type;
        };
        add('执行动作', entity.actions.map(describeAct).join('；'));
      }
      add('备注', entity.note);
    }
    if (['object', 'door', 'enemy', 'room'].includes(entity._type)) {
      const related = [
        ...(Array.isArray(state.data.links) ? state.data.links : []),
        ...(Array.isArray(state.data.events) ? state.data.events : []),
      ].filter(rule =>
        (Array.isArray(rule.from) && rule.from.includes(entity.id)) ||
        (Array.isArray(rule.to) && rule.to.some(item => item?.id === entity.id)) ||
        (Array.isArray(rule.actions) && rule.actions.some(a => a?.targetId === entity.id || a?.toRoomId === entity.id || a?.roomId === entity.id)));
      addHtml('相关触发', related.map(rule => jump(rule.id, rule.name || rule.id)).join(''));
    }
    const change = state.compare ? diffItems().find(item => item.id === entity.id) : null;
    if (change?.kind === 'added') pairs.push(['对比', '新增（基准里没有）']);
    if (change?.kind === 'changed') pairs.push(['对比', [change.moved ? (change.shift > .2 ? `移动 ${num(change.shift)} m` : '形状改变') : '', change.fields.length ? `字段：${change.fields.join('、')}` : ''].filter(Boolean).join('；')]);

    const issues = issuesFor(entity.id);
    const issueHtml = issues.length ? `<ul class="wb-inspector-issues">${issues.map(item => `<li class="${item.level}">${esc(item.msg)}</li>`).join('')}</ul>` : '';
    const kvInnerHtml = pairs.map(([key, value, raw]) => `<dt>${esc(key)}</dt><dd>${raw ? value : esc(value)}</dd>`).join('');

    const summarizeRule = r => {
      const fromTxt = r.from.map(fid => index.get(fid)?.name || fid).join('+');
      const parts = [];
      for (const t of r.to) parts.push(`${index.get(t.id)?.name || t.id}(${t.state})`);
      for (const a of r.actions) {
        if (a.type === 'move_npc') parts.push(`移 ${index.get(a.targetId)?.name || a.targetId}→${index.get(a.toRoomId)?.name || a.toRoomId}${a.patrol ? ' 往返' : ''}`);
        else if (a.type === 'alert_npc') parts.push(`警戒 ${index.get(a.targetId || a.roomId)?.name || a.targetId || a.roomId}`);
        else if (a.type === 'spawn_npc') parts.push(`刷出 ${index.get(a.targetId)?.name || a.targetId}`);
        else if (a.type === 'teleport_player') parts.push(`传送→${index.get(a.toRoomId)?.name || a.toRoomId}`);
        else if (a.type === 'show_message') parts.push(`提示「${(a.text || '').slice(0, 8)}」`);
      }
      return `[${r.triggerMeta?.badge || 'F'}] ${fromTxt} → ${parts.join(' + ')}`;
    };

    const ruleStructSig = (ruleObj) => {
      const rType = G?.inferTriggerType ? G.inferTriggerType(ruleObj, state.data) : (ruleObj.triggerType || 'interact');
      const cfg = ruleObj.triggerConfig || {};
      const pNorm = rType === 'pressure_plate' && G?.normalizePressurePlateConfig ? G.normalizePressurePlateConfig(cfg) : null;
      const toIds = (ruleObj.to || []).map(t => t?.id || '').join(',');
      const actTypes = (ruleObj.actions || []).map(a => a?.type || '').join(',');
      const hasLegacySight = cfg.sightRange !== undefined || cfg.sightAngle !== undefined;
      return `${ruleObj.id}:${rType}:${pNorm?.activator || ''}:${toIds}:${actTypes}:${hasLegacySight ? 1 : 0}`;
    };

    const structSig = JSON.stringify([
      entity.id,
      entity._type,
      entity._type === 'object' ? (entity.kind === 'ladder' ? 'ladder' : '') : null,
      entity._type === 'object' ? Boolean(objMv?.enabled) : null,
      entity._type === 'object' && objHasStates ? `${objCurStId}|${entity.states.map(s => s.id).join(',')}` : '',
      entity._type === 'object' ? Boolean(objCapCardHtml) : null,
      entity._type === 'room' ? (Array.isArray(entity.points) && entity.points.length === 4) : null,
      // Architecture structure: edge rows / roof button / host text depend on these, so they rebuild the panel.
      entity._type === 'room' ? [entity.points?.length || 0, entity.spaceType || '', entity.roofCoverage || '', entity.wallHeight ?? null, entity.ceilingHeight ?? null, entity.edgeOverrides || [], entity.openEdges || [], G?.resolveRoomCover ? Math.round(G.resolveRoomCover(state.data, entity, { overrides: state.overrides }).ratio * 20) : 0] : null,
      entity._type === 'window' ? [entity.points || [], entity.sillHeight ?? null, entity.height ?? null] : null,
      entity._type === 'object' && entity.kind === 'wall' ? entity.wallType || 'wall' : null,
      (entity._type === 'link' || entity._type === 'event') ? ruleStructSig(entity) : relRules.map(r => ruleStructSig(findRawEntity(r.id)?.entity || r)),
    ]);

    // Incremental in-place DOM update: preserves input focus, pending clicks & scroll position!
    if (preserveDom && inspectorEl.dataset.entityId === entity.id && inspectorEl.dataset.structSig === structSig) {
      const h3 = inspectorEl.querySelector(':scope > h3');
      if (h3) h3.textContent = entity.name || entity.id;
      const kvEl = inspectorEl.querySelector(':scope > dl.wb-kv');
      if (kvEl) kvEl.innerHTML = kvInnerHtml;
      const oldIssues = inspectorEl.querySelector(':scope > ul.wb-inspector-issues');
      if (issues.length) {
        if (oldIssues) oldIssues.innerHTML = issues.map(item => `<li class="${item.level}">${esc(item.msg)}</li>`).join('');
        else if (h3) h3.insertAdjacentHTML('afterend', issueHtml);
      } else if (oldIssues) {
        oldIssues.remove();
      }
      const capEl = inspectorEl.querySelector('.wb-cap-card');
      if (capEl && objCapCardHtml) capEl.innerHTML = objCapCardHtml;

      const setVal = (domId, val) => {
        const el = $(domId);
        if (!el || el === document.activeElement) return;
        if (el.type === 'checkbox') el.checked = Boolean(val);
        else if (String(el.value) !== String(val)) el.value = String(val);
      };
      setVal('qeName', entity.name || '');
      if (entity._type === 'room') {
        const rb = bboxOf(entity);
        setVal('qeRoomKind', entity.kind || '');
        setVal('qeWallH', num(G?.resolveRoomWallHeight ? G.resolveRoomWallHeight(entity, G.floorHeightIn(state.data, entity.floorId)) : (entity.wallHeight ?? 3)));
        setVal('qeWallFollow', entity.wallHeight === undefined);
        setVal('qeSpaceType', entity.spaceType || '');
        setVal('qeRoofCov', entity.roofCoverage || '');
        setVal('qeCeilH', entity.ceilingHeight ?? '');
        if (rb) {
          setVal('qeRoomW', Number((rb.maxX - rb.minX).toFixed(2)));
          setVal('qeRoomD', Number((rb.maxZ - rb.minZ).toFixed(2)));
        }
        setVal('qeBeat', entity.beat || '');
      } else if (entity._type === 'door') {
        setVal('qeDoorW', entity.width ?? 2.2);
        setVal('qeDoorH', entity.height ?? 2.4);
        setVal('qeDoorInit', entity.initial || 'open');
      } else if (entity._type === 'window') {
        setVal('qeWinW', entity.width ?? 1.6);
        setVal('qeWinSill', entity.sillHeight ?? 0.9);
        setVal('qeWinH', entity.height ?? 1.2);
        setVal('qeWinFrame', entity.frameColor || '#55636b');
        setVal('qeWinGlass', entity.glassColor || '#9fc6d8');
      } else if (entity._type === 'enemy') {
        setVal('qeTier', entity.tier || 'normal');
        setVal('qeBranch', entity.branch === 'optional' ? 'optional' : 'main');
        setVal('qeEtype', entity.enemyType || 'grunt');
        setVal('qeFacing', enemySight.facingDeg);
        setVal('qeEnemySightR', entity.sightRange ?? enemySight.range);
        setVal('qeEnemySightA', entity.sightAngle ?? enemySight.angleDeg);
        setVal('qeEnemyHp', enemyHp);
        setVal('qeEnemySpeed', enemySpeed);
        setVal('qeEnemyShowSight', entity.showSightRange === true);
        setVal('qeEnemyHidden', Boolean(entity.initialHidden));
        setVal('qeEnemyAutoPatrol', Boolean(enemyPatrol?.enabled));
        setVal('qeEnemyPatrolLoop', enemyPatrol ? enemyPatrol.loop !== false : true);
        setVal('qePatrolX', enemyPatrol?.point ? enemyPatrol.point[0] : '');
        setVal('qePatrolZ', enemyPatrol?.point ? enemyPatrol.point[1] : '');
        setVal('qePatrolRoom', enemyPatrol?.roomId || '');
        if ($('qeNpcFaction')) setVal('qeNpcFaction', G?.resolveNpcFaction ? G.resolveNpcFaction(entity) : (entity.faction || 'hostile'));
        try {
          const liveN = view3d?.playtestState?.npcs?.find(n => n.id === entity.id);
          if ($('qeNpcLiveRuntime')) $('qeNpcLiveRuntime').textContent = liveN ? `${liveN.aiStateLabel || liveN.aiState || ''}${liveN.waitReason === 'player_lag' ? '(等玩家)' : liveN.waitReason === 'stay' ? '(停留)' : ''}` : (entity.behavior ? '已配置' : '旧版');
        } catch (_) {}
        if ($('qeClearPatrolBtn')) $('qeClearPatrolBtn').disabled = !enemyPatrol?.point;
        const patrolCoordEl = inspectorEl.querySelector('.wb-patrol-box .wb-state-box-title code');
        if (patrolCoordEl) patrolCoordEl.textContent = enemyPatrol?.point ? `${num(enemyPatrol.point[0])}, ${num(enemyPatrol.point[1])}` : '未设点位';
        inspectorEl.querySelectorAll('[data-enemy-sight-hint]').forEach(el => {
          el.textContent = `视野参数跟随敌人自身属性（当前 ${num(enemySight.range)}m / ${num(enemySight.angleDeg)}° / 朝向 ${num(enemySight.facingDeg)}°）`;
        });
        inspectorEl.querySelectorAll('[data-enemy-speed-hint]').forEach(el => {
          el.textContent = `移动速度跟随敌人自身属性（当前 ${num(enemySpeed)} m/s）`;
        });
      } else if (entity._type === 'object') {
        const ob = bboxOf(entity);
        setVal('qeObjKind', entity.kind || '');
        if (ob) {
          setVal('qeObjW', Number((ob.maxX - ob.minX).toFixed(2)));
          setVal('qeObjD', Number((ob.maxZ - ob.minZ).toFixed(2)));
        }
        setVal('qeObjH', entity.kind === 'wall' ? G.resolveIndependentWallHeight(state.data, entity) : entity.height ?? 1.0);
        if (entity.kind === 'wall') setVal('qeWallFloor', entity.floorId);
        setVal('qeObjBase', entity.baseHeight ?? 0);
        setVal('qeObjSolid', objBaseSolid);
        setVal('qeObjWalk', objBaseWalk);
        setVal('qeObjClimb', objBaseClimb);
        setVal('qeObjMovable', Boolean(objMv?.enabled));
        if (objMv?.enabled) {
          setVal('qeMvWeight', objMv.weight);
          setVal('qeMvPushSpd', objMv.pushSpeed);
          setVal('qeMvCarryMul', objMv.carrySpeedMultiplier);
          setVal('qeMvPush', objMv.pushable);
          setVal('qeMvCarry', objMv.carryable);
          setVal('qeMvPlate', objMv.activatesPressurePlate);
          setVal('qeMvStack', objMv.stackable);
        }
        if (objHasStates && objCurSt) {
          setVal('qeStateSelect', objCurSt.id);
          setVal('qeObjInitState', objInitStId);
          setVal('qeStateH', objStHeight);
          setVal('qeStateBase', objStBaseH);
          setVal('qeStatePresent', objStPresent);
          setVal('qeStateInteractable', objCurSt.interactable !== false);
          setVal('qeStateSolid', objStSolid);
          setVal('qeStateWalk', objStWalk);
          setVal('qeStateClimb', objStClimb);
          const badgeMap = {
            height: objCurSt.height !== undefined,
            baseHeight: objCurSt.baseHeight !== undefined,
            present: objCurSt.present !== undefined,
            solid: objCurSt.solid !== undefined,
            walkable: objCurSt.walkable !== undefined,
            climbable: objCurSt.climbable !== undefined,
          };
          let hasAnyOverride = false;
          inspectorEl.querySelectorAll('[data-state-badge]').forEach(tag => {
            const isOv = Boolean(badgeMap[tag.dataset.stateBadge]);
            if (isOv) hasAnyOverride = true;
            tag.textContent = isOv ? '覆写' : '继承';
            tag.classList.toggle('is-override', isOv);
          });
          if ($('qeStateResetOverridesBtn')) $('qeStateResetOverridesBtn').disabled = !hasAnyOverride;
        }
        if (entity.kind === 'ladder') {
          const lad = G?.resolveLadderGeometry ? G.resolveLadderGeometry(state.data, entity, { overrides: state.overrides }) : null;
          setVal('qeLadFrom', entity.fromFloorId || entity.floorId || '');
          setVal('qeLadTo', entity.toFloorId || '');
          setVal('qeLadMount', entity.mountSide || 'S');
          setVal('qeLadW', entity.ladderWidth ?? (lad ? lad.width : 0.9));
          setVal('qeLadOpen', entity.openingSize ?? (lad ? lad.openSize : 1.1));
          setVal('qeLadSpeed', entity.climbSpeed ?? (lad ? lad.climbSpeed : 2.8));
          setVal('qeLadNpc', Boolean(entity.npcClimbable));
        }
      } else if (entity._type === 'stairs') {
        const roomsByFloor = new Map();
        for (const r of state.data.rooms || []) {
          if (!r.points?.length) continue;
          if (!roomsByFloor.has(r.floorId)) roomsByFloor.set(r.floorId, []);
          roomsByFloor.get(r.floorId).push(r);
        }
        const ramp = G?.resolveStairRamp ? G.resolveStairRamp(entity, roomsByFloor, floorElevation) : null;
        setVal('qeStFrom', entity.fromFloorId || '');
        setVal('qeStTo', entity.toFloorId || '');
        setVal('qeStBot', entity.bottom || 'W');
        if (ramp) {
          setVal('qeStLen', Number(ramp.length.toFixed(2)));
          setVal('qeStWid', Number(ramp.width.toFixed(2)));
        }
      }
      // Refresh rule controls, card titles & advanced summary without tearing down inputs
      const syncRuleDom = (ruleObj, scopeEl) => {
        if (!ruleObj || !scopeEl) return;
        const rType = G?.inferTriggerType ? G.inferTriggerType(ruleObj, state.data) : (ruleObj.triggerType || 'interact');
        const cfg = ruleObj.triggerConfig || {};
        const pNorm = G?.normalizePressurePlateConfig ? G.normalizePressurePlateConfig(cfg) : { plateMode: 'hold', releaseReset: true, activator: 'any', minWeight: 0 };
        const defaultRep = rType === 'pressure_plate' ? (pNorm.plateMode !== 'latch') : false;
        const repChecked = typeof cfg.repeatable === 'boolean' ? cfg.repeatable : defaultRep;
        const setRuleEl = (field, val) => {
          const el = scopeEl.querySelector(`[data-rule-id="${CSS.escape(ruleObj.id)}"][data-rule-field="${field}"]`);
          if (!el || el === document.activeElement) return;
          if (el.type === 'checkbox') el.checked = Boolean(val);
          else if (String(el.value) !== String(val)) el.value = String(val);
        };
        setRuleEl('require', ruleObj.require === 'any' ? 'any' : 'all');
        setRuleEl('delaySec', cfg.delaySec ?? 0);
        setRuleEl('repeatable', repChecked);
        if (rType === 'pressure_plate') {
          setRuleEl('plateMode', pNorm.plateMode);
          setRuleEl('activator', pNorm.activator);
          setRuleEl('minWeight', pNorm.minWeight);
          setRuleEl('releaseReset', pNorm.releaseReset);
        }
        if (['capture_point', 'stealth_sight'].includes(rType)) {
          setRuleEl('holdSec', cfg.holdSec ?? (rType === 'stealth_sight' ? 1.2 : 2.5));
        }
        if (Array.isArray(ruleObj.to) && ruleObj.to[0]) {
          setRuleEl('targetState', ruleObj.to[0].state);
        }
        if (Array.isArray(ruleObj.actions) && ruleObj.actions[0]) {
          const a0 = ruleObj.actions[0];
          if (a0.type === 'move_npc') {
            setRuleEl('actionTargetId', a0.targetId || '');
            setRuleEl('actionToRoomId', a0.toRoomId || '');
            setRuleEl('actionPatrol', Boolean(a0.patrol));
            const hint = scopeEl.querySelector('[data-enemy-speed-hint]');
            if (hint) {
              const targetEn = (state.data.enemies || []).find(e => e.id === a0.targetId);
              const spd = G?.resolveEnemySpeed ? G.resolveEnemySpeed(targetEn) : 3.2;
              hint.textContent = `🏃 移动速度跟随敌人自身属性（当前 ${num(spd)} m/s）`;
            }
          } else if (a0.type === 'show_message') {
            setRuleEl('actionText', a0.text || '');
          } else if (a0.type === 'spawn_npc') {
            setRuleEl('actionTargetId', a0.targetId || '');
          } else if (a0.type === 'teleport_player') {
            setRuleEl('actionToRoomId', a0.toRoomId || '');
          } else if (a0.type === 'alert_npc') {
            setRuleEl('actionAlertId', a0.targetId || a0.roomId || '');
          }
        }
        const advSummaryEl = scopeEl.querySelector(`details[data-details-key="${CSS.escape(`adv-${ruleObj.id}`)}"] > summary`);
        if (advSummaryEl) {
          const tags = [];
          if (ruleObj.require === 'any') tags.push('OR');
          if (Number(cfg.delaySec) > 0) tags.push(`延迟 ${num(cfg.delaySec)}s`);
          if (repChecked) tags.push('可反复');
          if (['capture_point', 'stealth_sight'].includes(rType) && cfg.holdSec !== undefined) tags.push(`读条 ${num(cfg.holdSec)}s`);
          advSummaryEl.textContent = tags.length ? `⚙ 高级设置（${tags.join(' · ')}）` : '⚙ 高级设置（多源 / 重复 / 延迟 / 读条）';
        }
      };
      if (entity._type === 'link' || entity._type === 'event') {
        syncRuleDom(entity, inspectorEl);
      }
      for (const r of relRules) {
        const card = inspectorEl.querySelector(`[data-rule-card="${CSS.escape(r.id)}"]`);
        if (!card) continue;
        const titleEl = card.querySelector('.wb-rule-card-title');
        if (titleEl) {
          titleEl.textContent = summarizeRule(r);
          titleEl.title = `${r.name} (${r.id})`;
        }
        syncRuleDom(findRawEntity(r.id)?.entity || r, card);
      }
      return;
    }

    // Snapshot UI state before full structural rebuild so scroll & expanded sections survive
    const prevScrollTop = inspectorEl.scrollTop || 0;
    const prevSameEntity = inspectorEl.dataset.entityId === entity.id;
    const openDetailsKeys = new Set();
    if (prevSameEntity) {
      inspectorEl.querySelectorAll('details[data-details-key]').forEach(d => {
        if (d.open) openDetailsKeys.add(d.dataset.detailsKey);
      });
    }
    const activeEl = document.activeElement;
    let restoreFocusSpec = null;
    if (prevSameEntity && activeEl && inspectorEl.contains(activeEl)) {
      if (activeEl.id) restoreFocusSpec = { id: activeEl.id };
      else if (activeEl.dataset?.ruleId && activeEl.dataset?.ruleField) {
        restoreFocusSpec = { ruleId: activeEl.dataset.ruleId, ruleField: activeEl.dataset.ruleField };
      }
    }

    const triggerTypes = G?.TRIGGER_TYPES || [];

    // Helper: state options for a door or stateful object target
    const stateOptionsForTarget = (targetId, selectedState, { includeToggle = false } = {}) => {
      const tgtDoor = (state.data.doors || []).find(d => d.id === targetId);
      if (tgtDoor) {
        const opts = [
          { id: 'open', label: '打开 (open)' },
          { id: 'closed', label: '关闭 (closed)' },
        ];
        if (includeToggle) opts.push({ id: 'toggle', label: '反复切换开关 (toggle)' });
        return opts.map(o => `<option value="${esc(o.id)}"${o.id === selectedState ? ' selected' : ''}>${esc(o.label)}</option>`).join('');
      }
      const tgtObj = (state.data.objects || []).find(o => o.id === targetId);
      if (tgtObj && Array.isArray(tgtObj.states) && tgtObj.states.length) {
        const opts = tgtObj.states.map(s => ({ id: s.id, label: `${s.name || s.id} (${s.id})` }));
        if (includeToggle) opts.push({ id: 'toggle', label: '轮换切换状态 (toggle)' });
        const defSel = selectedState && opts.some(o => o.id === selectedState)
          ? selectedState
          : (tgtObj.states.find(s => s.id !== tgtObj.initialState)?.id || tgtObj.states[0].id);
        return opts.map(o => `<option value="${esc(o.id)}"${o.id === defSel ? ' selected' : ''}>${esc(o.label)}</option>`).join('');
      }
      const fallback = [
        { id: 'open', label: '打开 / 激活 (open)' },
        { id: 'closed', label: '关闭 / 封锁 (closed)' },
      ];
      if (includeToggle) fallback.push({ id: 'toggle', label: '反复切换 (toggle)' });
      return fallback.map(o => `<option value="${esc(o.id)}"${o.id === (selectedState || 'open') ? ' selected' : ''}>${esc(o.label)}</option>`).join('');
    };

    const allStateTargets = [
      ...(state.data.doors || []).map(d => ({ id: d.id, kind: 'door', closedFirst: d.initial === 'closed', label: `门：${d.name || d.id}` })),
      ...(state.data.objects || []).filter(o => Array.isArray(o.states) && o.states.length).map(o => ({ id: o.id, kind: 'object', closedFirst: o.initialState === 'closed', label: `机关：${o.name || o.id}` })),
    ];
    const allEnemiesList = (state.data.enemies || []).map(e => { const fc = G?.resolveNpcFaction ? G.resolveNpcFaction(e) : (e.faction || 'hostile'); return { id: e.id, roomId: e.roomId, label: (fc === 'friendly' ? '友方NPC：' : fc === 'neutral' ? '中立NPC：' : '敌人：') + (e.name || e.id) }; });
    const allRoomsList = (state.data.rooms || []).map(r => ({ id: r.id, label: `房间：${r.name || r.id}` }));

    // Reusable 2-step inline editor for an EXISTING trigger rule (preserves rule.id, edits in place!)
    const renderRuleFieldsHtml = (ruleObj, { inlineCard = false } = {}) => {
      const rId = esc(ruleObj.id);
      const rType = G?.inferTriggerType ? G.inferTriggerType(ruleObj, state.data) : (ruleObj.triggerType || 'interact');
      const cfg = ruleObj.triggerConfig || {};
      const pNorm = G?.normalizePressurePlateConfig ? G.normalizePressurePlateConfig(cfg) : { plateMode: 'hold', releaseReset: true, activator: 'any', minWeight: 0 };
      const idAttr = (domId) => (!inlineCard && domId ? `id="${domId}" ` : '');
      const attr = (field, domId = '') => `${idAttr(domId)}data-rule-id="${rId}" data-rule-field="${field}"`;

      const fromIds = Array.isArray(ruleObj.from) ? ruleObj.from : [];
      const fromEntities = fromIds.map(fid => index.get(fid)).filter(Boolean);
      const hasEnemySource = fromEntities.some(fe => fe._type === 'enemy');
      const hasOnlyRoomSource = fromEntities.length > 0 && fromEntities.every(fe => fe._type === 'room');
      const firstEnemySource = fromEntities.find(fe => fe._type === 'enemy') || null;

      // Step 1: When does it happen?
      const step1Rows = [];
      step1Rows.push(`<label>触发条件</label><select ${attr('triggerType', 'qeLinkType')}>${triggerTypes.map(t => `<option value="${esc(t.id)}"${t.id === rType ? ' selected' : ''}>${esc(friendlyTriggerLabel(t))}</option>`).join('')}</select>`);
      if (rType === 'pressure_plate') {
        step1Rows.push(`<label>压板模式</label><select ${attr('plateMode', 'qePlateMode')}><option value="hold"${pNorm.plateMode === 'hold' ? ' selected' : ''}>持续按压（离开复位）</option><option value="latch"${pNorm.plateMode === 'latch' ? ' selected' : ''}>一次性锁存（不复位）</option><option value="toggle"${pNorm.plateMode === 'toggle' ? ' selected' : ''}>切换模式（每次新按压切换）</option></select>`);
        step1Rows.push(`<label>触发对象</label><select ${attr('activator', 'qePlateAct')}><option value="any"${pNorm.activator === 'any' ? ' selected' : ''}>玩家或箱子</option><option value="player"${pNorm.activator === 'player' ? ' selected' : ''}>仅玩家</option><option value="crate"${pNorm.activator === 'crate' ? ' selected' : ''}>仅箱子</option><option value="weight"${pNorm.activator === 'weight' ? ' selected' : ''}>累计重量</option></select>`);
        if (pNorm.activator === 'weight') {
          step1Rows.push(`<label>最小重量(kg)</label><input ${attr('minWeight', 'qePlateWeight')} type="number" min="0" max="500" step="5" value="${esc(pNorm.minWeight)}">`);
        }
      }
      let step1Hint = '';
      if (rType === 'stealth_sight' && firstEnemySource) {
        const s = G?.resolveEnemySight ? G.resolveEnemySight(firstEnemySource, ruleObj) : { range: 8, angleDeg: 65, facingDeg: 0 };
        step1Hint = `<div class="wb-rule-hint" data-enemy-sight-hint="1">👁 视野参数跟随敌人自身属性（当前 ${num(s.range)}m / ${num(s.angleDeg)}° / 朝向 ${num(s.facingDeg)}°）</div>`;
      }

      // Step 2: What does it do?
      const step2Rows = [];
      const step2Checks = [];
      let step2Hint = '';
      if (Array.isArray(ruleObj.to) && ruleObj.to.length) {
        const t0 = ruleObj.to[0];
        const targetOpts = allStateTargets.some(t => t.id === t0.id)
          ? allStateTargets
          : [...allStateTargets, { id: t0.id, kind: 'object', label: `${index.get(t0.id)?.name || t0.id}` }];
        step2Rows.push(`<label>控制目标</label><select ${attr('targetId', 'qeLinkTargetId')}>${targetOpts.map(t => `<option value="${esc(t.id)}"${t.id === t0.id ? ' selected' : ''}>${esc(t.label)}</option>`).join('')}</select>`);
        step2Rows.push(`<label>目标状态</label><select ${attr('targetState', 'qeLinkTargetState')}>${stateOptionsForTarget(t0.id, t0.state)}</select>`);
      }
      if (Array.isArray(ruleObj.actions) && ruleObj.actions.length) {
        const a0 = ruleObj.actions[0];
        const evActs = G?.EVENT_ACTIONS || [];
        const npcOptionsHtml = selectedId => allEnemiesList.map(e => `<option value="${esc(e.id)}"${e.id === selectedId ? ' selected' : ''}>${esc(e.label)}</option>`).join('');
        const modeOptionsHtml = curMode => [['lead', '带路 lead'], ['follow', '跟随 follow'], ['wait', '定点等待 wait'], ['escort', '护送 escort'], ['idle', '待命 idle'], ['patrol', '巡逻 patrol']].map(([v, l]) => `<option value="${v}"${curMode === v ? ' selected' : ''}>${l}</option>`).join('');
        step2Rows.push(`<label>动作类型</label><select ${attr('actionType', 'qeActType')}>${evActs.map(a => `<option value="${esc(a.id)}"${a.id === a0.type ? ' selected' : ''}>${esc(a.label || a.id)}</option>`).join('')}</select>`);
        if (a0.type === 'show_message') {
          step2Rows.push(`<label>提示文本</label><input ${attr('actionText', 'qeActText')} type="text" value="${esc(a0.text || '')}">`);
        } else if (a0.type === 'set_npc_behavior' || a0.type === 'start_npc_behavior') {
          step2Rows.push(`<label>目标 NPC</label><select ${attr('actionTargetId', 'qeActNpcId')}>${npcOptionsHtml(a0.targetId)}</select>`);
          step2Rows.push(`<label>行为模式</label><select ${attr('actionMode', 'qeActMode')}>${modeOptionsHtml(a0.mode || 'lead')}</select>`);
          if (a0.type === 'set_npc_behavior') {
            step2Rows.push(`<label>跟随距离(m)</label><input ${attr('actionFollowDist')} type="number" min="0.5" step="0.5" value="${esc(a0.followDistance ?? 2.6)}">`);
            step2Rows.push(`<label>掉队等待距离(m)</label><input ${attr('actionWaitDist')} type="number" min="1" step="1" value="${esc(a0.waitDistance ?? 10)}">`);
          }
        } else if (a0.type === 'pause_npc_behavior' || a0.type === 'resume_npc_behavior' || a0.type === 'damage_npc') {
          step2Rows.push(`<label>目标 NPC</label><select ${attr('actionTargetId')}>${npcOptionsHtml(a0.targetId)}</select>`);
          if (a0.type === 'damage_npc') step2Rows.push(`<label>伤害值</label><input ${attr('actionDamage')} type="number" min="1" step="5" value="${esc(a0.damage ?? 25)}">`);
        } else if (a0.type === 'set_door' || a0.type === 'set_object_state') {
          const pool = a0.type === 'set_door' ? (state.data.doors || []).map(d => ({ id: d.id, label: '门：' + (d.name || d.id) })) : (state.data.objects || []).filter(o => o.states && o.states.length).map(o => ({ id: o.id, label: o.name || o.id }));
          const curPool = pool.some(p => p.id === a0.targetId) ? pool : [...pool, { id: a0.targetId || '', label: a0.targetId || '' }];
          step2Rows.push(`<label>目标 ${a0.type === 'set_door' ? '门' : '机关'}</label><select ${attr('actionTargetId')}>${curPool.map(o => `<option value="${esc(o.id || '')}"${o.id === a0.targetId ? ' selected' : ''}>${esc(o.label || '')}</option>`).join('')}</select>`);
          const objSt = (state.data.objects || []).find(o => o.id === a0.targetId)?.states?.map(st => st.id) || [];
          const uniqSt = [...new Set(a0.type === 'set_door' ? ['open', 'closed', 'toggle'] : [...objSt, 'toggle'])];
          step2Rows.push(`<label>状态 state</label><select ${attr('actionState')}>${uniqSt.map(st => `<option value="${esc(st)}"${(a0.state || uniqSt[0]) === st ? ' selected' : ''}>${esc(st)}</option>`).join('')}</select>`);
        } else if (a0.type === 'play_cutscene' || a0.type === 'complete_node' || a0.type === 'unlock_node') {
          const pool = a0.type === 'play_cutscene' ? (state.data.cutscenes || []).map(c => ({ id: c.id, label: c.name || c.id })) : (state.data.storyNodes || []).map(n => ({ id: n.id, label: (n.step ? '#' + n.step + ' ' : '') + (n.title || n.id) }));
          const fid = a0.cutsceneId || a0.nodeId || a0.targetId || '';
          step2Rows.push(`<label>目标</label><select ${attr(a0.type === 'play_cutscene' ? 'actionCutsceneId' : 'actionNodeId')}>${pool.map(o => `<option value="${esc(o.id)}"${o.id === fid ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`);
        } else if (a0.type === 'move_npc' || a0.type === 'spawn_npc') {
          step2Rows.push(`<label>目标敌人</label><select ${attr('actionTargetId', 'qeActNpcId')}>${allEnemiesList.map(e => `<option value="${esc(e.id)}"${e.id === a0.targetId ? ' selected' : ''}>${esc(e.label)}</option>`).join('')}</select>`);
          if (a0.type === 'move_npc') {
            step2Rows.push(`<label>目标房间</label><select ${attr('actionToRoomId', 'qeActDestRoomId')}><option value="">（未选）</option>${allRoomsList.map(r => `<option value="${esc(r.id)}"${r.id === a0.toRoomId ? ' selected' : ''}>${esc(r.label)}</option>`).join('')}</select>`);
            step2Checks.push(`<label><input ${attr('actionPatrol', 'qeActPatrol')} type="checkbox"${a0.patrol ? ' checked' : ''}>往返巡逻（初始位置 ↔ 目标房间）</label>`);
            const targetEn = (state.data.enemies || []).find(e => e.id === a0.targetId);
            const spd = G?.resolveEnemySpeed ? G.resolveEnemySpeed(targetEn) : 3.2;
            step2Hint = `<div class="wb-rule-hint" data-enemy-speed-hint="1">🏃 移动速度跟随敌人自身属性（当前 ${num(spd)} m/s）</div>`;
          }
        } else if (a0.type === 'teleport_player') {
          step2Rows.push(`<label>传送房间</label><select ${attr('actionToRoomId', 'qeActDestRoomId')}>${allRoomsList.map(r => `<option value="${esc(r.id)}"${r.id === a0.toRoomId ? ' selected' : ''}>${esc(r.label)}</option>`).join('')}</select>`);
        } else if (a0.type === 'alert_npc') {
          const aList = [...allEnemiesList, ...allRoomsList];
          const curA = a0.targetId || a0.roomId || '';
          step2Rows.push(`<label>警戒对象</label><select ${attr('actionAlertId', 'qeActAlertId')}>${aList.map(x => `<option value="${esc(x.id)}"${x.id === curA ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select>`);
        }
      }

      // Collapsible Advanced Settings (AND/OR, repeatable, delay, holdSec, radius, legacy sight override)
      const advRows = [];
      const advChecks = [];
      const advTags = [];
      if (ruleObj.require === 'any') advTags.push('OR');
      if (Number(cfg.delaySec) > 0) advTags.push(`延迟 ${num(cfg.delaySec)}s`);
      const defaultRep = rType === 'pressure_plate' ? (pNorm.plateMode !== 'latch') : false;
      const repChecked = typeof cfg.repeatable === 'boolean' ? cfg.repeatable : defaultRep;
      if (repChecked) advTags.push('可反复');
      if (['capture_point', 'stealth_sight'].includes(rType) && cfg.holdSec !== undefined) advTags.push(`读条 ${num(cfg.holdSec)}s`);

      advRows.push(`<label>多源条件</label><select ${attr('require', 'qeLinkReq')}><option value="all"${ruleObj.require !== 'any' ? ' selected' : ''}>全部满足 (AND)</option><option value="any"${ruleObj.require === 'any' ? ' selected' : ''}>任一满足 (OR)</option></select>`);
      advRows.push(`<label>延迟触发(秒)</label><input ${attr('delaySec', 'qeLinkDelay')} type="number" min="0" max="30" step="0.5" value="${esc(cfg.delaySec ?? 0)}">`);
      if (['capture_point', 'stealth_sight'].includes(rType)) {
        advRows.push(`<label>读条时长(秒)</label><input ${attr('holdSec', 'qeRuleHold')} type="number" min="0.2" max="30" step="0.5" value="${esc(cfg.holdSec ?? (rType === 'stealth_sight' ? 1.2 : 2.5))}">`);
      }
      if (['npc_follow_range_enter', 'npc_follow_range_leave'].includes(rType)) {
        advRows.push(`<label>跟随范围(m)</label><input ${attr('distance')} type="number" min="1" max="80" step="1" value="${esc(cfg.distance ?? cfg.radius ?? '')}" placeholder="跟随距离默认">`);
      }
      if (['enter_zone', 'capture_point'].includes(rType) && !hasOnlyRoomSource) {
        advRows.push(`<label>触发半径(m)</label><input ${attr('radius', 'qeRuleRadius')} type="number" min="0.5" max="20" step="0.5" value="${esc(cfg.radius ?? 1.8)}">`);
      }
      let legacySightExtra = '';
      const hasLegacySight = cfg.sightRange !== undefined || cfg.sightAngle !== undefined;
      if (rType === 'stealth_sight' && (!hasEnemySource || hasLegacySight)) {
        advRows.push(`<label>${hasEnemySource ? '旧规则视距(m)' : '视距(m)'}</label><input ${attr('sightRange', 'qeRuleSightR')} type="number" min="1" max="40" step="1" placeholder="跟随敌人" value="${esc(cfg.sightRange ?? '')}">`);
        advRows.push(`<label>${hasEnemySource ? '旧规则视角(°)' : '视角(°)'}</label><input ${attr('sightAngle', 'qeRuleSightA')} type="number" min="10" max="180" step="5" placeholder="跟随敌人" value="${esc(cfg.sightAngle ?? '')}">`);
        if (hasEnemySource && hasLegacySight) {
          advTags.push('含旧视野项');
          legacySightExtra = `<div class="wb-edit-row"><button type="button" data-clear-rule-sight="${rId}">清除旧视野项（完全跟随敌人属性）</button></div>`;
        }
      }
      advChecks.push(`<label><input ${attr('repeatable', 'qeRuleRepeat')} type="checkbox"${repChecked ? ' checked' : ''}>可反复触发</label>`);
      if (rType === 'pressure_plate') {
        advChecks.push(`<label><input ${attr('releaseReset', 'qeRuleReset')} type="checkbox"${pNorm.releaseReset ? ' checked' : ''}>离开踏板复位</label>`);
      }
      const advKey = `adv-${ruleObj.id}`;
      const advOpen = openDetailsKeys.has(advKey) ? ' open' : '';
      const advSummary = advTags.length ? `⚙ 高级设置（${esc(advTags.join(' · '))}）` : '⚙ 高级设置（多源 / 重复 / 延迟 / 读条）';

      return `
        <div class="wb-rule-step">
          <div class="wb-rule-step-title"><span class="wb-rule-step-num">1</span>什么时候发生？</div>
          <div class="wb-edit-grid${inlineCard ? ' wb-rule-grid' : ''}">${step1Rows.join('')}</div>
          ${step1Hint}
        </div>
        <div class="wb-rule-step">
          <div class="wb-rule-step-title"><span class="wb-rule-step-num">2</span>发生后做什么？</div>
          <div class="wb-edit-grid${inlineCard ? ' wb-rule-grid' : ''}">${step2Rows.join('')}</div>
          ${step2Checks.length ? `<div class="wb-edit-checks">${step2Checks.join('')}</div>` : ''}
          ${step2Hint}
        </div>
        <details class="wb-rule-advanced" data-details-key="${esc(advKey)}"${advOpen}>
          <summary>${advSummary}</summary>
          <div class="wb-rule-advanced-body">
            <div class="wb-edit-grid${inlineCard ? ' wb-rule-grid' : ''}">${advRows.join('')}</div>
            <div class="wb-edit-checks">${advChecks.join('')}</div>
            ${legacySightExtra}
          </div>
        </details>`;
    };

    // Quick property editor box — clearly scoped to the selected entity's own properties
    const fieldRows = [];
    const propTitleMap = {
      room: '本房间属性',
      door: '本门属性',
      window: '本窗户属性（静态建筑结构）',
      enemy: '本敌人 / NPC 属性',
      object: objHasStates ? '本物件基础属性（默认层）' : '本物件属性',
      stairs: '本楼梯属性',
      route: '本路线属性',
      link: '本触发规则属性（直接修改）',
      event: '本触发事件属性（直接修改）',
    };
    const quickEditTitle = propTitleMap[entity._type] || '属性编辑';
    fieldRows.push(`<label for="qeName">名称</label><input id="qeName" type="text" value="${esc(entity.name || '')}">`);
    if (entity._type === 'room') {
      fieldRows.push(`<label for="qeRoomKind">类型</label><input id="qeRoomKind" type="text" value="${esc(entity.kind || '')}">`);
      const rb = bboxOf(entity);
      if (rb && Array.isArray(entity.points) && entity.points.length === 4) {
        fieldRows.push(`<label for="qeRoomW">宽/X(m)</label><input id="qeRoomW" type="number" min="1.5" step="0.5" value="${esc(Number((rb.maxX - rb.minX).toFixed(2)))}">`);
        fieldRows.push(`<label for="qeRoomD">长/Z(m)</label><input id="qeRoomD" type="number" min="1.5" step="0.5" value="${esc(Number((rb.maxZ - rb.minZ).toFixed(2)))}">`);
      }
      fieldRows.push(`<label for="qeBeat">节拍</label><input id="qeBeat" type="text" value="${esc(entity.beat || '')}">`);
    } else if (entity._type === 'door') {
      fieldRows.push(`<label for="qeDoorW">门宽(m)</label><input id="qeDoorW" type="number" min="0.5" step="0.2" value="${esc(entity.width ?? 2.2)}">`);
      fieldRows.push(`<label for="qeDoorH">门高(m)</label><input id="qeDoorH" type="number" min="0.8" step="0.2" value="${esc(entity.height ?? 2.4)}">`);
      fieldRows.push(`<label for="qeDoorInit">初始状态</label><select id="qeDoorInit"><option value="open"${(entity.initial || 'open') === 'open' ? ' selected' : ''}>开（通行）</option><option value="closed"${entity.initial === 'closed' ? ' selected' : ''}>关（需机关打开）</option></select>`);
    } else if (entity._type === 'window') {
      const winW = Array.isArray(entity.points) && entity.points.length === 2 ? Math.hypot(entity.points[1][0] - entity.points[0][0], entity.points[1][1] - entity.points[0][1]) : (entity.width ?? 1.6);
      fieldRows.push(`<label for="qeWinW">窗宽(m)</label><input id="qeWinW" type="number" min="0.4" step="0.1" value="${esc(Number((entity.width ?? winW).toFixed(2)))}">`);
      fieldRows.push(`<label for="qeWinSill">窗台高(m)</label><input id="qeWinSill" type="number" min="0" step="0.05" value="${esc(entity.sillHeight ?? 0.9)}" title="窗台以下保留实体墙">`);
      fieldRows.push(`<label for="qeWinH">窗高(m)</label><input id="qeWinH" type="number" min="0.2" step="0.05" value="${esc(entity.height ?? 1.2)}" title="窗洞（玻璃）高度；窗楣以上保留实体墙">`);
      fieldRows.push(`<label for="qeWinFrame">窗框颜色</label><input id="qeWinFrame" type="color" value="${esc(entity.frameColor || '#55636b')}">`);
      fieldRows.push(`<label for="qeWinGlass">玻璃颜色</label><input id="qeWinGlass" type="color" value="${esc(entity.glassColor || '#9fc6d8')}">`);
    } else if (entity._type === 'enemy') {
      fieldRows.push(`<label for="qeTier">等级</label><select id="qeTier"><option value="normal"${entity.tier === 'normal' ? ' selected' : ''}>普通 normal</option><option value="elite"${entity.tier === 'elite' ? ' selected' : ''}>精英 elite</option><option value="boss"${entity.tier === 'boss' ? ' selected' : ''}>首领 boss</option></select>`);
      fieldRows.push(`<label for="qeBranch">路线</label><select id="qeBranch"><option value="main"${entity.branch !== 'optional' ? ' selected' : ''}>主线 main</option><option value="optional"${entity.branch === 'optional' ? ' selected' : ''}>可选 optional</option></select>`);
      fieldRows.push(`<label for="qeEtype">兵种</label><input id="qeEtype" type="text" value="${esc(entity.enemyType || 'grunt')}">`);
      fieldRows.push(`<label for="qeFacing">初始朝向(°)</label><input id="qeFacing" type="number" min="0" max="360" step="15" value="${esc(enemySight.facingDeg)}" title="0°=东 90°=北 180°=西 270°=南">`);
      fieldRows.push(`<label for="qeEnemySightR">视野距离(m)</label><input id="qeEnemySightR" type="number" min="1" max="40" step="1" value="${esc(entity.sightRange ?? enemySight.range)}">`);
      fieldRows.push(`<label for="qeEnemySightA">视野角度(°)</label><input id="qeEnemySightA" type="number" min="10" max="180" step="5" value="${esc(entity.sightAngle ?? enemySight.angleDeg)}">`);
      fieldRows.push(`<label for="qeEnemySpeed">移动速度(m/s)</label><input id="qeEnemySpeed" type="number" min="0.5" max="12" step="0.2" value="${esc(enemySpeed)}">`);
      fieldRows.push(`<label for="qeEnemyHp" title="设计配表血量；当前 3D 试玩中按 F 为一击模拟击杀">血量(配表)</label><input id="qeEnemyHp" type="number" min="1" step="10" value="${esc(enemyHp)}" title="设计配表血量；当前 3D 试玩为原型一击击杀，血量保存在地图数据并在试玩提示中展示">`);
    } else if (entity._type === 'object') {
      const ob = bboxOf(entity);
      const ow = ob ? Number((ob.maxX - ob.minX).toFixed(2)) : 1;
      const od = ob ? Number((ob.maxZ - ob.minZ).toFixed(2)) : 1;
      fieldRows.push(`<label for="qeObjKind">类型</label><input id="qeObjKind" type="text" value="${esc(entity.kind || '')}">`);
      if (entity.kind === 'wall') {
        const curStyle = G.resolveIndependentWallType(entity);
        fieldRows.push(`<label for="qeWallType">墙体类型</label><select id="qeWallType">${Object.entries(WALL_STYLE_LABELS).map(([value, label]) => `<option value="${value}"${value === curStyle ? ' selected' : ''}>${label}</option>`).join('')}</select>`);
        fieldRows.push(`<label for="qeWallFloor">基础楼层</label><select id="qeWallFloor">${(state.data.floors || []).map(floor => `<option value="${esc(floor.id)}"${floor.id === entity.floorId ? ' selected' : ''}>${esc(floor.name || floor.id)}</option>`).join('')}</select>`);
      }
      if (entity.kind === 'ladder') {
        const lad = G?.resolveLadderGeometry ? G.resolveLadderGeometry(state.data, entity, { overrides: state.overrides }) : null;
        const floorOpts = (curId, allowSame = false) =>
          (allowSame ? `<option value=""${!curId ? ' selected' : ''}>同层（按高度攀爬）</option>` : '') +
          (state.data.floors || []).map(f => `<option value="${esc(f.id)}"${f.id === curId ? ' selected' : ''}>${esc(f.name || f.id)} (${num(f.elevation)}m)</option>`).join('');
        const ladDirs = [
          ['S', '南 S（面朝北）'], ['SE', '东南 SE'], ['E', '东 E（面朝西）'], ['NE', '东北 NE'],
          ['N', '北 N（面朝南）'], ['NW', '西北 NW'], ['W', '西 W（面朝东）'], ['SW', '西南 SW'],
        ];
        fieldRows.push(`<label for="qeLadFrom">起始层</label><select id="qeLadFrom">${floorOpts(entity.fromFloorId || entity.floorId, false)}</select>`);
        fieldRows.push(`<label for="qeLadTo">目标层</label><select id="qeLadTo">${floorOpts(entity.toFloorId || '', true)}</select>`);
        fieldRows.push(`<label for="qeLadMount">攀爬朝向</label><select id="qeLadMount">${ladDirs.map(([v, l]) => `<option value="${v}"${(entity.mountSide || 'S') === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`);
        fieldRows.push(`<div class="wb-rot-btns"><button id="qeLadRotL" type="button" title="逆时针旋转 45° (Shift+R)">↺ 旋转 -45°</button><button id="qeLadRotR" type="button" title="顺时针旋转 45° (R)">↻ 旋转 +45°</button></div>`);
        fieldRows.push(`<label for="qeLadW">梯宽(m)</label><input id="qeLadW" type="number" min="0.5" max="2.4" step="0.1" value="${esc(entity.ladderWidth ?? (lad ? lad.width : 0.9))}">`);
        fieldRows.push(`<label for="qeLadOpen" title="上层楼板挖洞开口边长（比楼梯开口小得多）">开口尺寸(m)</label><input id="qeLadOpen" type="number" min="0.6" max="2.8" step="0.1" value="${esc(entity.openingSize ?? (lad ? lad.openSize : 1.1))}">`);
        fieldRows.push(`<label for="qeLadSpeed">攀爬速度(m/s)</label><input id="qeLadSpeed" type="number" min="0.5" max="10" step="0.2" value="${esc(entity.climbSpeed ?? (lad ? lad.climbSpeed : 2.8))}">`);
        fieldRows.push(`<label for="qeObjH" title="同层梯子攀爬高度（跨层时自动取两层高差）">高度/Y(m)</label><input id="qeObjH" type="number" min="0.3" step="0.2" value="${esc(entity.height ?? (lad ? lad.height : 3.5))}">`);
      } else {
        fieldRows.push(`<label for="qeObjW">宽/X(m)</label><input id="qeObjW" type="number" min="0.2" step="0.2" value="${esc(ow)}">`);
        fieldRows.push(`<label for="qeObjD">长/Z(m)</label><input id="qeObjD" type="number" min="0.2" step="0.2" value="${esc(od)}">`);
        fieldRows.push(`<label for="qeObjH">${entity.kind === 'wall' ? '基础高度/Y(m)' : '高/Y(m)'}</label><input id="qeObjH" type="number" min="${entity.kind === 'wall' ? 0 : 0.05}" step="${entity.kind === 'wall' ? 'any' : 0.2}" value="${esc(entity.kind === 'wall' ? G.resolveIndependentWallHeight(state.data, entity) : entity.height ?? 1.0)}"${entity.kind === 'wall' ? ' title="留空恢复按墙型和基础楼层计算的默认高度"' : ''}>`);
        fieldRows.push(`<label for="qeObjBase">离地(m)</label><input id="qeObjBase" type="number" min="0" step="0.2" value="${esc(entity.baseHeight ?? 0)}">`);
      }
    } else if (entity._type === 'stairs') {
      const floorOpts = (curId) => (state.data.floors || []).map(f => `<option value="${esc(f.id)}"${f.id === curId ? ' selected' : ''}>${esc(f.name || f.id)} (${num(f.elevation)}m)</option>`).join('');
      const roomsByFloor = new Map();
      for (const r of state.data.rooms || []) {
        if (!r.points?.length) continue;
        if (!roomsByFloor.has(r.floorId)) roomsByFloor.set(r.floorId, []);
        roomsByFloor.get(r.floorId).push(r);
      }
      const ramp = G?.resolveStairRamp ? G.resolveStairRamp(entity, roomsByFloor, floorElevation) : null;
      const stairDirs = [
        ['W', '西 W（0° → 东）'],
        ['SW', '西南 SW（45° → 东北）'],
        ['S', '南 S（90° → 北）'],
        ['SE', '东南 SE（135° → 西北）'],
        ['E', '东 E（180° → 西）'],
        ['NE', '东北 NE（225° → 西南）'],
        ['N', '北 N（270° → 南）'],
        ['NW', '西北 NW（315° → 东南）'],
      ];
      fieldRows.push(`<label for="qeStFrom">起始层</label><select id="qeStFrom">${floorOpts(entity.fromFloorId)}</select>`);
      fieldRows.push(`<label for="qeStTo">目标层</label><select id="qeStTo">${floorOpts(entity.toFloorId)}</select>`);
      fieldRows.push(`<label for="qeStBot">低端朝向(8向)</label><select id="qeStBot">${stairDirs.map(([v, l]) => `<option value="${v}"${entity.bottom === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`);
      fieldRows.push(`<div class="wb-rot-btns"><button id="qeStRotL" type="button" title="逆时针旋转 45° (Shift+R)">↺ 旋转 -45°</button><button id="qeStRotR" type="button" title="顺时针旋转 45° (R)">↻ 旋转 +45°</button></div>`);
      fieldRows.push(`<label for="qeStLen">梯长(m)</label><input id="qeStLen" type="number" min="0.8" max="30" step="0.5" value="${esc(ramp ? Number(ramp.length.toFixed(2)) : 4)}">`);
      fieldRows.push(`<label for="qeStWid">梯宽(m)</label><input id="qeStWid" type="number" min="0.6" max="12" step="0.2" value="${esc(ramp ? Number(ramp.width.toFixed(2)) : 2)}">`);
    }

    const baseLayerNote = entity._type === 'object' && objHasStates
      ? '<div class="wb-base-layer-note">修改此处仅更新基础默认属性，不会覆盖下方状态机中为各状态单独设置的值。</div>'
      : '';

    let objChecks = '';
    if (entity._type === 'object') {
      if (entity.kind === 'ladder') {
        objChecks = `<div class="wb-edit-checks"><label><input id="qeObjClimb" type="checkbox"${objBaseClimb !== false ? ' checked' : ''}>允许玩家攀爬</label><label><input id="qeLadNpc" type="checkbox"${entity.npcClimbable ? ' checked' : ''}>允许NPC攀爬</label></div>`;
      } else {
        objChecks = `<div class="wb-edit-checks"><label><input id="qeObjSolid" type="checkbox"${objBaseSolid ? ' checked' : ''}>实体碰撞</label><label><input id="qeObjWalk" type="checkbox"${objBaseWalk ? ' checked' : ''}>顶面可站</label><label><input id="qeObjClimb" type="checkbox"${objBaseClimb ? ' checked' : ''}>允许攀爬</label><label><input id="qeObjMovable" type="checkbox"${objMv.enabled ? ' checked' : ''}>可移动箱子</label></div>`;
      }
      if (objMv.enabled) {
        objChecks += `<div class="wb-edit-grid" style="margin-top:4px">
          <label for="qeMvWeight">重量(kg)</label><input id="qeMvWeight" type="number" min="1" max="500" step="5" value="${esc(objMv.weight)}">
          <label for="qeMvPushSpd">推速(m/s)</label><input id="qeMvPushSpd" type="number" min="0.4" max="8" step="0.2" value="${esc(objMv.pushSpeed)}">
          <label for="qeMvCarryMul">搬运移速倍率</label><input id="qeMvCarryMul" type="number" min="0.2" max="1.2" step="0.05" value="${esc(objMv.carrySpeedMultiplier)}">
        </div>
        <div class="wb-edit-checks">
          <label><input id="qeMvPush" type="checkbox"${objMv.pushable ? ' checked' : ''}>可推动</label>
          <label><input id="qeMvCarry" type="checkbox"${objMv.carryable ? ' checked' : ''}>可搬运</label>
          <label><input id="qeMvPlate" type="checkbox"${objMv.activatesPressurePlate ? ' checked' : ''}>可压压板</label>
          <label><input id="qeMvStack" type="checkbox"${objMv.stackable ? ' checked' : ''}>允许堆叠</label>
        </div>`;
      }
      if (objHasStates && objCurSt) {
        const stTag = (key) => {
          const isOv = objCurSt[key] !== undefined;
          return `<span class="wb-layer-tag${isOv ? ' is-override' : ''}" data-state-badge="${key}">${isOv ? '覆写' : '继承'}</span>`;
        };
        const hasAnyStOverride = ['present', 'solid', 'walkable', 'climbable', 'height', 'baseHeight'].some(k => objCurSt[k] !== undefined);
        objChecks += `<div class="wb-state-box">
          <div class="wb-state-box-title"><span>当前状态属性（共 ${entity.states.length} 个状态）</span><code>${esc(objCurSt.id)}</code></div>
          <div class="wb-edit-grid">
            <label for="qeStateSelect">正在编辑状态</label>
            <select id="qeStateSelect">${entity.states.map(s => `<option value="${esc(s.id)}"${s.id === objCurSt.id ? ' selected' : ''}>${esc(s.name || s.id)} (${esc(s.id)})${s.id === objInitStId ? ' · 初始' : ''}</option>`).join('')}</select>
            <label for="qeObjInitState">地图初始状态</label>
            <select id="qeObjInitState">${entity.states.map(s => `<option value="${esc(s.id)}"${s.id === objInitStId ? ' selected' : ''}>${esc(s.name || s.id)} (${esc(s.id)})</option>`).join('')}</select>
            <label for="qeStateH">状态高度${stTag('height')}</label><input id="qeStateH" type="number" min="${entity.kind === 'wall' ? 0 : 0.05}" step="${entity.kind === 'wall' ? 'any' : 0.2}" value="${esc(objStHeight)}" data-edit-state-id="${esc(objCurSt.id)}">
            <label for="qeStateBase">状态离地${stTag('baseHeight')}</label><input id="qeStateBase" type="number" min="0" step="0.2" value="${esc(objStBaseH)}" data-edit-state-id="${esc(objCurSt.id)}">
          </div>
          <div class="wb-edit-checks">
            <label><input id="qeStateInteractable" type="checkbox"${objCurSt.interactable !== false ? ' checked' : ''} data-edit-state-id="${esc(objCurSt.id)}">允许 F 交互${stTag('interactable')}</label>
            <label><input id="qeStatePresent" type="checkbox"${objStPresent ? ' checked' : ''} data-edit-state-id="${esc(objCurSt.id)}">存在/显示${stTag('present')}</label>
            <label><input id="qeStateSolid" type="checkbox"${objStSolid ? ' checked' : ''} data-edit-state-id="${esc(objCurSt.id)}">碰撞${stTag('solid')}</label>
            <label><input id="qeStateWalk" type="checkbox"${objStWalk ? ' checked' : ''} data-edit-state-id="${esc(objCurSt.id)}">可站${stTag('walkable')}</label>
            <label><input id="qeStateClimb" type="checkbox"${objStClimb ? ' checked' : ''} data-edit-state-id="${esc(objCurSt.id)}">可攀爬${stTag('climbable')}</label>
          </div>
          <div class="wb-edit-row"><button id="qeStateResetOverridesBtn" type="button"${hasAnyStOverride ? '' : ' disabled'} title="仅清除当前状态的覆写字段，使其继承基础属性，不影响其他状态">恢复「${esc(objCurSt.name || objCurSt.id)}」继承基础属性</button></div>
        </div>`;
      }
      objChecks += `<div class="wb-edit-row"><button id="qeToggleStatesBtn" type="button">${Array.isArray(entity.states) && entity.states.length >= 2 ? '关闭开关双状态' : '⚡ 设为可开闭机关/闸门'}</button></div>`;
      if (objCapCardHtml) {
        objChecks += `<div class="wb-cap-card" style="margin-top:6px;padding:6px;border-radius:6px;background:var(--surface-2,rgba(0,0,0,.04));font-size:11px">${objCapCardHtml}</div>`;
      }
    }

    const bCur = (entity.behavior && typeof entity.behavior === 'object') ? entity.behavior : {};
    const bDef = (G?.resolveNpcBehavior ? G.resolveNpcBehavior(entity, state.data) : null) || (G?.resolveNpcBehavior ? G.resolveNpcBehavior({ ...entity, behavior: { mode: bCur.mode || 'lead' } }, state.data) : { speed: entity.speed || 3.2, followDistance: 2.6, waitDistance: 10, arriveRadius: 1.2, damageable: false, failOnDeath: false });
    const npcBehaviorBoxHtml = entity._type === 'enemy' ? `<div class="wb-npc-behavior-box" style="margin-top:8px;padding:7px;border:1px solid var(--border,rgba(120,120,120,.25));border-radius:6px">
  <div class="wb-state-box-title"><span>通用 NPC 阵营与行为编排</span><code id="qeNpcLiveRuntime">${entity.behavior ? (G.NPC_AI_STATE_LABELS?.[entity.behavior.mode === 'follow' ? 'following' : 'idle'] || '') : '旧版默认'}</code></div>
  <div class="wb-edit-grid">
    <label for="qeNpcFaction">阵营 faction</label>
    <select id="qeNpcFaction">
      <option value="friendly"${(G.resolveNpcFaction ? G.resolveNpcFaction(entity) : entity.faction) === 'friendly' ? ' selected' : ''}>友方 friendly（不攻击玩家/不进波次热力）</option>
      <option value="neutral"${(G.resolveNpcFaction ? G.resolveNpcFaction(entity) : entity.faction) === 'neutral' ? ' selected' : ''}>中立 neutral</option>
      <option value="hostile"${(G.resolveNpcFaction ? G.resolveNpcFaction(entity) : entity.faction) === 'hostile' ? ' selected' : ''}>敌对 hostile</option>
    </select>
    <label for="qeNpcBehaviorMode">行为模式 mode</label>
    <select id="qeNpcBehaviorMode">
      <option value=""${!entity.behavior ? ' selected' : ''}>未配置（沿用旧版自动巡逻/警戒）</option>
      ${[['idle', '待命 idle'], ['lead', '带路/引导 lead(guide)'], ['follow', '跟随玩家 follow'], ['wait', '定点等待 wait'], ['escort', '护送 escort'], ['patrol', '巡逻 patrol']].map(([v, l]) => `<option value="${v}"${(bCur.mode || '') === v ? ' selected' : ''}>${l}</option>`).join('')}
    </select>
    <label for="qeNpcSpeedB">行为速度(m/s)</label><input id="qeNpcSpeedB" type="number" min="0.2" step="0.2" value="${esc(bCur.speed ?? bDef.speed)}">
    <label for="qeNpcFollowDist">跟随距离(m)</label><input id="qeNpcFollowDist" type="number" min="0.5" step="0.2" value="${esc(bCur.followDistance ?? bDef.followDistance)}">
    <label for="qeNpcWaitDist">掉队等待距离(m)</label><input id="qeNpcWaitDist" type="number" min="1" step="0.5" value="${esc(bCur.waitDistance ?? bDef.waitDistance)}">
    <label for="qeNpcArriveR">到达判定(m)</label><input id="qeNpcArriveR" type="number" min="0.2" step="0.2" value="${esc(bCur.arriveRadius ?? bDef.arriveRadius)}">
    <label for="qeNpcTimeout">总超时(s,0不限)</label><input id="qeNpcTimeout" type="number" min="0" step="1" value="${esc(bCur.timeoutSec ?? 0)}">
    <label for="qeNpcLagTimeout">掉队超时(s,0不限)</label><input id="qeNpcLagTimeout" type="number" min="0" step="1" value="${esc(bCur.lagTimeoutSec ?? 0)}">
    <label for="qeNpcRouteId">引用路线 routeId</label>
    <select id="qeNpcRouteId"><option value=""${!bCur.routeId ? ' selected' : ''}>（使用下方自定义 routePoints / 目标点）</option>${(state.data.routes || []).map(rt => `<option value="${esc(rt.id)}"${bCur.routeId === rt.id ? ' selected' : ''}>${esc(rt.name || rt.id)} (${esc(rt.kind)})</option>`).join('')}</select>
    <label for="qeNpcDestX">目标点 X(m)</label><input id="qeNpcDestX" type="number" step="0.5" value="${esc(bCur.toPoint ? bCur.toPoint[0] : '')}" placeholder="可选">
    <label for="qeNpcDestZ">目标点 Z(m)</label><input id="qeNpcDestZ" type="number" step="0.5" value="${esc(bCur.toPoint ? bCur.toPoint[1] : '')}" placeholder="可选">
    <label for="qeNpcNextMode">完成后切换 nextMode</label>
    <select id="qeNpcNextMode"><option value=""${!bCur.nextMode ? ' selected' : ''}>（完成后停在 arrived）</option>${[['idle', 'idle 待命'], ['follow', 'follow 跟随'], ['lead', 'lead 继续带路'], ['wait', 'wait 定点等待']].map(([v, l]) => `<option value="${v}"${bCur.nextMode === v ? ' selected' : ''}>${l}</option>`).join('')}</select>
  </div>
  <label for="qeNpcRoutePoints" style="display:block;margin:5px 0 3px;font-size:11px">自定义路线点 routePoints（每行一个 <code>x, z</code>，或用 JSON 数组，可含 stay 对象）</label>
  <textarea id="qeNpcRoutePoints" rows="3" style="width:100%;font:11px monospace" placeholder="8, 0&#10;20, 0&#10;39, 2">${esc(bCur.routePoints ? bCur.routePoints.map(p => Array.isArray(p) ? p.join(', ') : JSON.stringify(p)).join('\n') : '')}</textarea>
  <label for="qeNpcStayJson" style="display:block;margin:5px 0 3px;font-size:11px">终点/等待条件 stay（JSON，可配 message / durationSec / cutsceneId / waitFor）</label>
  <input id="qeNpcStayJson" type="text" style="width:100%;font:11px monospace" value="${esc(bCur.stay ? JSON.stringify(bCur.stay) : '')}" placeholder='{"durationSec":3,"message":"对话字幕","waitFor":{"objectId":"gate_id","state":"open"}}'>
  <div class="wb-edit-checks" style="margin-top:5px">
    <label><input id="qeNpcDamageable" type="checkbox"${(bCur.damageable !== undefined ? bCur.damageable : bDef.damageable) ? ' checked' : ''}>承受敌方/陷阱范围伤害</label>
    <label><input id="qeNpcFailOnDeath" type="checkbox"${(bCur.failOnDeath !== undefined ? bCur.failOnDeath : bDef.failOnDeath) ? ' checked' : ''}>死亡判失败(护送)</label>
  </div>
  <div class="wb-edit-row" style="margin-top:6px;display:flex;gap:4px;flex-wrap:wrap">
    <button id="qePickBehaviorPtsBtn" type="button" class="wb-btn-primary-sm">🎯 地图点选追加路线点</button>
    <button id="qeUndoBehaviorPtBtn" type="button">↶ 删末点</button>
    <button id="qeClearBehaviorBtn" type="button">清除自定义行为</button>
  </div>
  <div class="wb-rule-hint">统一运行时状态：待命/移动/跟随/等待/受阻/到达/失败。上方路线（绿色=友方、蓝=中立、橙=敌对，黄点=含停留条件）在 2D/3D 同步显示，可直接拖动编号路点。事件动作请用 <code>set_npc_behavior</code> 等通用指令。</div>
</div>` : '';
    const enemyChecks = entity._type === 'enemy'
      ? `<div class="wb-edit-checks">
          <label><input id="qeEnemyShowSight" type="checkbox"${entity.showSightRange === true ? ' checked' : ''}>显示视野范围</label>
          <label><input id="qeEnemyHidden" type="checkbox"${entity.initialHidden ? ' checked' : ''}>初始潜伏（等触发刷出）</label>
        </div>
        <div class="wb-patrol-box">
          <div class="wb-state-box-title"><span>巡逻与目标点位配置</span><code>${enemyPatrol?.point ? `${num(enemyPatrol.point[0])}, ${num(enemyPatrol.point[1])}` : '未设点位'}</code></div>
          <div class="wb-edit-checks">
            <label><input id="qeEnemyAutoPatrol" type="checkbox"${enemyPatrol?.enabled ? ' checked' : ''}>试玩时自动巡逻</label>
            <label><input id="qeEnemyPatrolLoop" type="checkbox"${enemyPatrol?.loop !== false ? ' checked' : ''}>往返巡逻</label>
          </div>
          <div class="wb-edit-grid">
            <label for="qePatrolRoom">目标房间</label>
            <select id="qePatrolRoom"><option value="">（自定义点位 / 未选择）</option>${allRoomsList.map(r => `<option value="${esc(r.id)}"${r.id === (enemyPatrol?.roomId || '') ? ' selected' : ''}>${esc(r.label)}</option>`).join('')}</select>
            <label for="qePatrolX">目标点 X(m)</label><input id="qePatrolX" type="number" step="0.5" placeholder="点选或输入" value="${esc(enemyPatrol?.point ? enemyPatrol.point[0] : '')}">
            <label for="qePatrolZ">目标点 Z(m)</label><input id="qePatrolZ" type="number" step="0.5" placeholder="点选或输入" value="${esc(enemyPatrol?.point ? enemyPatrol.point[1] : '')}">
          </div>
          <div class="wb-edit-row">
            <button id="qePickPatrolBtn" type="button" class="wb-btn-primary-sm">🎯 在 2D 地图点选巡逻点</button>
            <button id="qeClearPatrolBtn" type="button"${enemyPatrol?.point ? '' : ' disabled'}>清除点位</button>
          </div>
          <div class="wb-rule-hint">提示：开启「试玩时自动巡逻」后，切到顶部「③ 3D 漫游」即可自动往返移动；编辑模式下可直接拖动地图上的 P 点微调位置。</div>
        </div>
        <div class="wb-rule-hint">提示：血量用于配表与导出展示；移动速度、视野参数与 behavior 参数为运行期权威来源。</div>
        ${npcBehaviorBoxHtml}`
      : '';
    const directRuleEditorHtml = (entity._type === 'link' || entity._type === 'event')
      ? renderRuleFieldsHtml(entity, { inlineCard: false })
      : '';
    const routeExtra = entity._type === 'route'
      ? '<div class="wb-edit-row"><button id="qeAddRoutePtBtn" type="button">+ 插入路线折点</button></div>'
      : '';
    // 建筑结构 (rooms): what the space is, what is overhead, the default wall height and the
    // collapsible per-edge overrides — all read back through the same resolver as 3D / export.
    let archBoxHtml = '';
    let archStatus = '';
    if (entity._type === 'room' && G?.resolveRoomArchitecture) {
      const arch = G.resolveRoomArchitecture(state.data, entity, { overrides: state.overrides });
      const cover = arch.cover || { ratio: 0, roofRatio: 0, slabRatio: 0, ceilingHeight: null };
      const pct = v => `${Math.round((v || 0) * 100)}%`;
      const needsRoof = ['covered', 'partial'].includes(entity.roofCoverage) && cover.ratio < (entity.roofCoverage === 'covered' ? .6 : .01);
      archStatus = needsRoof ? 'need-roof' : 'ok';
      const ctr = centerOf(entity);
      const edgeDir = (a, b) => {
        const mx = (a[0] + b[0]) / 2 - ctr[0], mz = (a[1] + b[1]) / 2 - ctr[1];
        return Math.abs(mx) > Math.abs(mz) ? (mx > 0 ? '东' : '西') : (mz > 0 ? '北' : '南');
      };
      const ovMap = new Map((Array.isArray(entity.edgeOverrides) ? entity.edgeOverrides : []).filter(ov => Number.isInteger(ov?.edgeIndex)).map(ov => [ov.edgeIndex, ov]));
      const openSet = new Set(Array.isArray(entity.openEdges) ? entity.openEdges : []);
      const edgeRows = arch.edges.map(edge => {
        const ov = ovMap.get(edge.index);
        const cur = ov ? (ov.type ?? 'wall') : (openSet.has(edge.index) ? 'open' : '');
        const len = Math.hypot(edge.b[0] - edge.a[0], edge.b[1] - edge.a[1]);
        return `<label for="qeEdgeType_${edge.index}" title="边 ${edge.index}: [${num(edge.a[0])}, ${num(edge.a[1])}] → [${num(edge.b[0])}, ${num(edge.b[1])}]">边${edge.index} · ${edgeDir(edge.a, edge.b)} ${num(len)}m</label>`
          + `<span class="wb-arch-edge"><select id="qeEdgeType_${edge.index}" data-edge-index="${edge.index}">`
          + `<option value=""${cur === '' ? ' selected' : ''}>默认（${arch.wallHeight > 0 ? `墙 ${num(arch.wallHeight)}m` : '开放'}）</option>`
          + ['wall', 'low_wall', 'railing', 'open'].map(t => `<option value="${t}"${cur === t ? ' selected' : ''}>${ARCH_EDGE_LABELS[t]}</option>`).join('')
          + `</select><input id="qeEdgeH_${edge.index}" data-edge-index="${edge.index}" type="number" min="0.1" step="0.05" placeholder="${edge.type === 'open' ? '—' : num(edge.height)}" value="${ov && Number.isFinite(ov.height) ? esc(ov.height) : ''}" title="该边高度（留空 = 按类型默认：实体墙 = 房间墙高，矮墙 1.0m，栏杆 1.05m）"${!ov || (ov.type ?? 'wall') === 'open' ? ' disabled' : ''}></span>`;
      }).join('');
      const specialCount = arch.edges.filter(edge => ovMap.has(edge.index) || openSet.has(edge.index)).length;
      const summary = `${ARCH_SPACE_LABELS[entity.spaceType] || '空间未声明'} · ${ARCH_ROOF_LABELS[entity.roofCoverage] || '顶部未声明'}`;
      const opt = (map, cur) => `<option value=""${!cur ? ' selected' : ''}>（未声明）</option>` + Object.entries(map).map(([value, label]) => `<option value="${value}"${value === cur ? ' selected' : ''}>${label} ${value}</option>`).join('');
      archBoxHtml = `<div class="wb-arch-box" data-arch-status="${archStatus}">
        <div class="wb-state-box-title"><span>建筑结构</span><code data-arch-summary>${esc(summary)}</code></div>
        <div class="wb-edit-grid">
          <label for="qeSpaceType">空间类型</label><select id="qeSpaceType">${opt(ARCH_SPACE_LABELS, entity.spaceType)}</select>
          <label for="qeRoofCov">顶部结构</label><select id="qeRoofCov">${opt(ARCH_ROOF_LABELS, entity.roofCoverage)}</select>
          <label for="qeWallH">默认墙高(m)</label><span class="wb-arch-edge"><input id="qeWallH" type="number" min="0" step="0.1" value="${esc(num(arch.wallHeight))}" title="房间外围墙默认高度；0 = 无外围墙（露天开放）"><label class="wb-inline-check" title="不写 wallHeight，墙高始终等于楼层层高"><input id="qeWallFollow" type="checkbox"${entity.wallHeight === undefined ? ' checked' : ''}>跟随层高 ${num(arch.floorHeight)}m</label></span>
          <label for="qeCeilH">天花净高(m)</label><input id="qeCeilH" type="number" min="0" step="0.1" value="${esc(entity.ceilingHeight ?? '')}" placeholder="${cover.ceilingHeight !== null && cover.ceilingHeight !== undefined ? `实测 ${num(cover.ceilingHeight)}` : '可选'}" title="声明的天花/屋顶净高（与屋顶物件高度不一致时会提示）">
        </div>
        <div class="wb-rule-hint" data-arch-cover>顶部几何：屋顶物件 ${pct(cover.roofRatio)} · 上层楼板 ${pct(cover.slabRatio)} · 合计 ${pct(cover.ratio)}${needsRoof ? ' · ⚠ 与声明不符' : ''}</div>
        ${needsRoof ? '<div class="wb-edit-row"><button id="qeMakeRoofBtn" type="button" class="wb-btn-primary-sm">按房间轮廓生成屋顶</button></div>' : ''}
        <details class="wb-arch-edges"${specialCount ? ' open' : ''}><summary>单边墙体（高级 · ${specialCount} 条特殊 / 共 ${arch.edges.length} 条）</summary>
          <div class="wb-edit-grid">${edgeRows}</div>
          <div class="wb-rule-hint">没有特殊配置的边沿用默认墙高；栏杆渲染为立柱 + 扶手，矮墙为实体半高墙，开放边不生成墙体。只影响该房间这一条边。</div>
        </details>
      </div>`;
    }
    if (entity._type === 'window' && G?.buildWallLayout) {
      const layout = G.buildWallLayout(state.data, entity.floorId);
      const hostH = layout.hostHeight.get(entity.id);
      const band = G.resolveWindowBand(entity, hostH ?? Infinity);
      archBoxHtml = `<div class="wb-rule-hint" data-window-host>${hostH === undefined
        ? '⚠ 该窗户不在任何实体墙上（开放边、栏杆或门洞位置不能开窗），不会渲染。'
        : `所在墙高 ${num(hostH)} m：窗台以下 ${num(band.sill)} m 为实体墙，玻璃 ${num(band.sill)}–${num(band.head)} m，窗楣以上 ${num(Math.max(0, hostH - band.head))} m 为实体墙${band.exceeds ? '（⚠ 窗台 + 窗高超出墙高，已按墙高截断）' : ''}。`}窗户是静态建筑结构，不改变碰撞与通行。</div>`;
    } else if (entity._type === 'terrain') {
      const T = window.WorkbenchTerrain;
      const kinds = T?.SURFACE_KINDS || ['ground', 'slope', 'bridge', 'cave_floor', 'cliff', 'riverbed', 'platform', 'road', 'overhang'];
      const borders = T?.BORDER_STYLES || ['open', 'wall', 'cave_wall', 'railing', 'cliff', 'hedge', 'drop', 'cliff_drop'];
      const curElev = Number.isFinite(entity.elevation) ? entity.elevation : (Number.isFinite(entity.elevationProfile?.baseY) ? entity.elevationProfile.baseY : 0);
      const curCol = entity.material?.color || entity.color || '#7e9368';
      const vCount = Array.isArray(entity.points) ? entity.points.length : 0;
      const brushMode = state.terrainBrush?.mode || '';
      const brushRadius = state.terrainBrush?.radius || 3.5;
      const ovObj = entity.edgeOverrides && !Array.isArray(entity.edgeOverrides) ? entity.edgeOverrides : {};
      const edgeOvRows = Array.isArray(entity.points) ? entity.points.slice(0, 16).map((_, ei) => {
        const curOv = ovObj[String(ei)]?.kind || ovObj[ei]?.kind || '';
        return `<label for="qeTerrEdge_${ei}">边 #${ei}</label><select id="qeTerrEdge_${ei}" data-terr-edge="${ei}"><option value=""${!curOv ? ' selected' : ''}>默认 (${esc(entity.borderStyle || 'open')})</option>${borders.map(b => `<option value="${b}"${curOv === b ? ' selected' : ''}>${b}</option>`).join('')}</select>`;
      }).join('') : '';
      archBoxHtml = `<div class="wb-arch-box">
        <div class="wb-state-box-title"><span>自由地形属性与塑形</span><code>${vCount} 顶点 · 层 ${entity.layer ?? 0}</code></div>
        <div class="wb-edit-grid">
          <label for="qeTerrKind">地貌类型</label><select id="qeTerrKind">${kinds.map(k => `<option value="${k}"${(entity.kind || 'ground') === k ? ' selected' : ''}>${k}</option>`).join('')}</select>
          <label for="qeTerrBorder">边界阻挡</label><select id="qeTerrBorder">${borders.map(b => `<option value="${b}"${(entity.borderStyle || 'open') === b ? ' selected' : ''}>${b}</option>`).join('')}</select>
          <label for="qeTerrElev">基准高程(m)</label><input id="qeTerrElev" type="number" step="0.2" value="${esc(num(curElev))}">
          <label for="qeTerrLayer">高度层</label><input id="qeTerrLayer" type="number" step="1" min="-2" max="5" value="${esc(entity.layer ?? 0)}">
          <label for="qeTerrSlope">最大坡度(°)</label><input id="qeTerrSlope" type="number" step="2" min="5" max="85" value="${esc(entity.maxSlopeDeg ?? 40)}">
          <label for="qeTerrColor">地表颜色</label><input id="qeTerrColor" type="color" value="${esc(/^#[0-9a-f]{6}$/i.test(curCol) ? curCol : '#7e9368')}">
          <label for="qeTerrWalk">可行走</label><label class="wb-inline-check"><input id="qeTerrWalk" type="checkbox"${entity.walkable !== false ? ' checked' : ''}> 允许通行与寻路</label>
        </div>
        <div class="wb-edit-row" style="gap:4px;flex-wrap:wrap;margin-top:6px">
          <button id="qeTerrRotL" type="button">⟲ -15°</button>
          <button id="qeTerrRotR" type="button">⟳ +15°</button>
          <button id="qeTerrAddVtx" type="button" title="在最长边中点插入新顶点">＋ 插入顶点</button>
          <button id="qeTerrDelVtx" type="button" title="删除最后一个轮廓顶点"${vCount <= 3 ? ' disabled' : ''}>－ 删除顶点</button>
        </div>
        <div class="wb-edit-row" style="gap:4px;flex-wrap:wrap;margin-top:6px">
          <span style="font-size:11px;opacity:.8">2D 地形笔刷：</span>
          <button id="qeBrushOff" type="button" class="${!brushMode ? 'active' : ''}">关闭</button>
          <button id="qeBrushAdd" type="button" class="${brushMode === 'add' ? 'active' : ''}">＋扩展形状</button>
          <button id="qeBrushErase" type="button" class="${brushMode === 'erase' ? 'active' : ''}">－裁切形状</button>
          <button id="qeBrushRaise" type="button" class="${brushMode === 'raise' ? 'active' : ''}">▲抬高</button>
          <button id="qeBrushLower" type="button" class="${brushMode === 'lower' ? 'active' : ''}">▼压低</button>
          <input id="qeBrushRadius" type="number" min="1" max="15" step="0.5" value="${esc(brushRadius)}" style="width:52px" title="笔刷半径(m)">
        </div>
        <div class="wb-rule-hint">切到「编辑」工具后，可直接拖动白点调整不规则轮廓、点绿点插入顶点、Shift+点白点删顶点，或拖地块内部整体移动。</div>
        ${edgeOvRows ? `<details class="wb-arch-edges"><summary>单边边界覆写（显式墙 / 开放连接 / 跳落）</summary><div class="wb-edit-grid">${edgeOvRows}</div></details>` : ''}
      </div>`;
    }
    const quickEditHtml = `<div id="wbQuickEdit" class="wb-edit-box"><h4>${esc(quickEditTitle)}</h4>${baseLayerNote}<div class="wb-edit-grid">${fieldRows.join('')}</div>${archBoxHtml}${directRuleEditorHtml}${objChecks}${enemyChecks}${routeExtra}</div>`;

    // Mechanism & Trigger Rules section: existing rules + simplified 2-step "Add New Rule" wizard
    let linkBoxHtml = '';
    if (['object', 'door', 'enemy', 'room'].includes(entity._type)) {
      const boundCardsHtml = relRules.length
        ? relRules.map(r => {
            const rawRec = findRawEntity(r.id);
            const rawRule = rawRec?.entity || r;
            return `<div class="wb-rule-card" data-rule-card="${esc(r.id)}">
              <div class="wb-rule-card-head">
                <span class="wb-rule-card-title" title="${esc(r.name)} (${esc(r.id)})">${esc(summarizeRule(r))}</span>
                <span class="wb-rule-card-actions">
                  <code class="wb-rule-id" title="规则 ID（原地修改不新建重复项）">${esc(r.id)}</code>
                  <button type="button" class="wb-btn-danger-sm" data-link-del="${esc(r.id)}" title="删除此触发规则">×</button>
                </span>
              </div>
              ${renderRuleFieldsHtml(rawRule, { inlineCard: true })}
            </div>`;
          }).join('')
        : '<div class="wb-rule-empty">暂未绑定触发规则，可在下方按「何时发生 → 做什么」两步快速创建。</div>';

      let formHtml = '';
      if (['object', 'enemy', 'room', 'terrain'].includes(entity._type)) {
        const rec = recommendTriggerDefaults(entity, state.data);
        const allowedTrigObjs = rec.allowedTriggers
          .map(tid => triggerTypes.find(t => t.id === tid))
          .filter(Boolean);
        // Prioritize doors & stateful objects first (closed doors/gates on top), plain objects after
        const doorTargets = (state.data.doors || [])
          .slice()
          .sort((a, b) => Number(b.initial === 'closed') - Number(a.initial === 'closed'))
          .map(d => ({ id: d.id, kind: 'door', label: `门：${d.name || d.id}${d.initial === 'closed' ? '（初始关）' : ''}` }));
        const statefulObjTargets = (state.data.objects || [])
          .filter(o => o.id !== entity.id && Array.isArray(o.states) && o.states.length)
          .map(o => ({ id: o.id, kind: 'object', label: `机关：${o.name || o.id}` }));
        const plainObjTargets = (state.data.objects || [])
          .filter(o => o.id !== entity.id && !(Array.isArray(o.states) && o.states.length))
          .map(o => ({ id: o.id, kind: 'object', label: `物件：${o.name || o.id}（自动启用开关）` }));
        const stateTargets = [...doorTargets, ...statefulObjTargets, ...plainObjTargets];
        const enemiesList = allEnemiesList;
        const roomsList = allRoomsList;
        const alertTargets = [...enemiesList, ...roomsList];

        const defaultNpcId = entity._type === 'enemy' ? entity.id : (enemiesList[0]?.id || '');
        const defaultAlertId = entity._type === 'enemy' || entity._type === 'room' ? entity.id : (alertTargets[0]?.id || '');
        const defaultDestRoomId = entity._type === 'enemy'
          ? ((roomsList.find(r => r.id !== entity.roomId) || roomsList[0])?.id || '')
          : (entity._type === 'room'
            ? ((roomsList.find(r => r.id !== entity.id) || roomsList[0])?.id || '')
            : (roomsList[0]?.id || ''));
        const firstTargetId = stateTargets[0]?.id || '';
        const addDetailsOpen = openDetailsKeys.has('add-rule') || (!prevSameEntity && relRules.length === 0);
        const addAdvOpen = openDetailsKeys.has('add-adv');

        formHtml = `<details id="wbAddRuleDetails" class="wb-add-rule-details" data-details-key="add-rule"${addDetailsOpen ? ' open' : ''}>
          <summary>＋ 新增一条触发规则（两步快速配置）</summary>
          <div class="wb-add-rule-body">
            <div class="wb-rule-step">
              <div class="wb-rule-step-title"><span class="wb-rule-step-num">1</span>什么时候发生？</div>
              <div class="wb-edit-grid">
                <label for="wbTrigType">触发条件</label>
                <select id="wbTrigType">${allowedTrigObjs.map(t => `<option value="${esc(t.id)}"${t.id === rec.defaultTrigger ? ' selected' : ''}>${esc(friendlyTriggerLabel(t))}</option>`).join('')}</select>
              </div>
              <div id="wbTrigPlateOpts" class="wb-edit-grid" hidden>
                <label for="wbPlateMode">压板模式</label>
                <select id="wbPlateMode"><option value="hold">持续按压（离开复位）</option><option value="latch">一次性锁存（不复位）</option><option value="toggle">切换模式（每次新按压切换）</option></select>
                <label for="wbPlateAct">触发对象</label>
                <select id="wbPlateAct"><option value="any">玩家或箱子</option><option value="player">仅玩家</option><option value="crate">仅箱子</option><option value="weight">累计重量</option></select>
                <label id="wbPlateWeightLbl" for="wbPlateWeight" hidden>最小重量(kg)</label>
                <input id="wbPlateWeight" type="number" min="0" max="500" step="5" value="0" hidden>
              </div>
              <div id="wbTrigSightInfo" class="wb-rule-hint" data-enemy-sight-hint="1" hidden>${entity._type === 'enemy' ? `👁 视野参数跟随敌人自身属性（当前 ${num(enemySight.range)}m / ${num(enemySight.angleDeg)}° / 朝向 ${num(enemySight.facingDeg)}°）` : '👁 将使用实体的视野距离、角度与朝向参数'}</div>
            </div>

            <div class="wb-rule-step">
              <div class="wb-rule-step-title"><span class="wb-rule-step-num">2</span>发生后做什么？</div>
              <div class="wb-edit-grid">
                <label for="wbActType">执行动作</label>
                <select id="wbActType">
                  <option value="state_target"${rec.defaultAction === 'state_target' ? ' selected' : ''}>🚪 ${esc(ACTION_FRIENDLY_LABELS.state_target)}</option>
                  <option value="move_npc"${rec.defaultAction === 'move_npc' ? ' selected' : ''}>🏃 ${esc(ACTION_FRIENDLY_LABELS.move_npc)}</option>
                  <option value="alert_npc"${rec.defaultAction === 'alert_npc' ? ' selected' : ''}>🚨 ${esc(ACTION_FRIENDLY_LABELS.alert_npc)}</option>
                  <option value="spawn_npc"${rec.defaultAction === 'spawn_npc' ? ' selected' : ''}>⚔ ${esc(ACTION_FRIENDLY_LABELS.spawn_npc)}</option>
                  <option value="teleport_player"${rec.defaultAction === 'teleport_player' ? ' selected' : ''}>🌀 ${esc(ACTION_FRIENDLY_LABELS.teleport_player)}</option>
                  <option value="show_message"${rec.defaultAction === 'show_message' ? ' selected' : ''}>📢 ${esc(ACTION_FRIENDLY_LABELS.show_message)}</option>
                </select>
              </div>
              <div id="wbActParams" class="wb-edit-grid">
                <label for="wbLinkTarget" data-act="state_target">目标门 / 物件</label>
                <select id="wbLinkTarget" data-act="state_target">${stateTargets.length ? stateTargets.map(t => `<option value="${esc(t.id)}" data-kind="${t.kind}">${esc(t.label)}</option>`).join('') : '<option value="">（地图中暂无门/物件）</option>'}</select>
                <label for="wbActDoorMode" data-act="state_target">目标状态</label>
                <select id="wbActDoorMode" data-act="state_target">${firstTargetId ? stateOptionsForTarget(firstTargetId, null, { includeToggle: true }) : '<option value="open">打开 / 激活</option>'}</select>

                <label for="wbActNpc" data-act="move_npc spawn_npc" hidden>目标敌人</label>
                <select id="wbActNpc" data-act="move_npc spawn_npc" hidden>${enemiesList.length ? enemiesList.map(e => `<option value="${esc(e.id)}"${e.id === defaultNpcId ? ' selected' : ''}>${esc(e.label)}</option>`).join('') : '<option value="">（地图中暂无敌人）</option>'}</select>
                <label for="wbActDestRoom" data-act="move_npc teleport_player" hidden>目标房间</label>
                <select id="wbActDestRoom" data-act="move_npc teleport_player" hidden>${roomsList.map(r => `<option value="${esc(r.id)}"${r.id === defaultDestRoomId ? ' selected' : ''}>${esc(r.label)}</option>`).join('')}</select>
                <label for="wbActAlertTarget" data-act="alert_npc" hidden>警戒对象</label>
                <select id="wbActAlertTarget" data-act="alert_npc" hidden>${alertTargets.map(a => `<option value="${esc(a.id)}"${a.id === defaultAlertId ? ' selected' : ''}>${esc(a.label)}</option>`).join('')}</select>
                <label for="wbActMsgText" data-act="show_message" hidden>提示文本</label>
                <input id="wbActMsgText" type="text" data-act="show_message" hidden value="${esc((entity.name || entity.id) + ' 已触发！')}">
              </div>
              <div id="wbActPatrolWrap" class="wb-edit-checks" hidden>
                <label><input id="wbActPatrol" type="checkbox">往返巡逻（在初始位置与目标房间之间持续往返）</label>
              </div>
              <div id="wbActMoveSpeedHint" class="wb-rule-hint" data-enemy-speed-hint="1" hidden>🏃 移动速度自动读取敌人自身配置（避免重复参数冲突）</div>
            </div>

            <details class="wb-rule-advanced" data-details-key="add-adv"${addAdvOpen ? ' open' : ''}>
              <summary>⚙ 高级设置（AND/OR · 重复触发 · 延迟 · 读条）</summary>
              <div class="wb-rule-advanced-body">
                <div class="wb-edit-grid">
                  <label for="wbTrigRequire">多源条件</label>
                  <select id="wbTrigRequire"><option value="all">全部满足 (AND)</option><option value="any">任一满足 (OR)</option></select>
                  <label for="wbTrigDelay">延迟触发(秒)</label>
                  <input id="wbTrigDelay" type="number" min="0" max="30" step="0.5" value="0">
                  <label id="wbTrigHoldLbl" for="wbTrigHold" hidden>读条时长(秒)</label>
                  <input id="wbTrigHold" type="number" min="0.5" max="15" step="0.5" value="1.5" hidden>
                  <label id="wbTrigRadiusLbl" for="wbTrigRadius" hidden>触发半径(m)</label>
                  <input id="wbTrigRadius" type="number" min="0.5" max="20" step="0.5" value="1.8" hidden>
                </div>
                <div class="wb-edit-checks">
                  <label><input id="wbTrigRepeat" type="checkbox">可反复触发</label>
                </div>
              </div>
            </details>

            <div class="wb-edit-row">
              <button id="wbLinkAddBtn" type="button" class="wb-btn-primary-sm">+ 创建规则</button>
              <button id="wbLinkPickBtn" type="button">🎯 地图点选开门</button>
            </div>
          </div>
        </details>`;
      } else if (entity._type === 'door') {
        const sources = [
          ...(state.data.objects || []).map(o => ({ id: o.id, label: `物件：${o.name || o.id}` })),
          ...(state.data.enemies || []).map(e => ({ id: e.id, label: `敌人：${e.name || e.id}` })),
          ...(state.data.rooms || []).map(r => ({ id: r.id, label: `房间：${r.name || r.id}` })),
        ];
        if (sources.length) {
          const defSrc = sources[0];
          const defDoorTrig = G?.inferTriggerType ? G.inferTriggerType({ from: [defSrc.id] }, state.data) : 'interact';
          const addDetailsOpen = openDetailsKeys.has('add-rule') || (!prevSameEntity && relRules.length === 0);
          formHtml = `<details id="wbAddRuleDetails" class="wb-add-rule-details" data-details-key="add-rule"${addDetailsOpen ? ' open' : ''}>
            <summary>＋ 新增一条控制此门的触发规则</summary>
            <div class="wb-add-rule-body">
              <div class="wb-rule-step">
                <div class="wb-rule-step-title"><span class="wb-rule-step-num">1</span>什么时候发生？</div>
                <div class="wb-edit-grid">
                  <label for="wbLinkSource">触发源</label><select id="wbLinkSource">${sources.map(s => `<option value="${esc(s.id)}">${esc(s.label)}</option>`).join('')}</select>
                  <label for="wbDoorTrigType">触发条件</label><select id="wbDoorTrigType">${triggerTypes.map(t => `<option value="${esc(t.id)}"${t.id === defDoorTrig ? ' selected' : ''}>${esc(friendlyTriggerLabel(t))}</option>`).join('')}</select>
                </div>
              </div>
              <div class="wb-rule-step">
                <div class="wb-rule-step-title"><span class="wb-rule-step-num">2</span>发生后做什么？</div>
                <div class="wb-edit-grid">
                  <label for="wbDoorTargetAction">门动作</label>
                  <select id="wbDoorTargetAction"><option value="open">打开此门</option><option value="closed">关闭此门</option><option value="toggle">反复切换开关</option></select>
                </div>
              </div>
              <div class="wb-edit-row"><button id="wbLinkAddFromDoorBtn" type="button" class="wb-btn-primary-sm">+ 创建规则</button></div>
            </div>
          </details>`;
        }
      }
      linkBoxHtml = `<div id="wbLinkBox" class="wb-edit-box"><h4>🔗 触发规则（已绑定 ${relRules.length} 条 · 直接修改生效）</h4><div id="wbBoundRules" class="wb-bound-rules">${boundCardsHtml}</div>${formHtml}</div>`;
    }

    const inspectorActions = [
      '<button id="copyContextBtn" type="button" class="wb-copy-ctx" title="复制选中实体及 2 跳邻房 JSON 切片、问题与 Patch 格式说明">复制上下文</button>',
    ];
    if (entity._type !== 'link' && entity._type !== 'event') {
      inspectorActions.push('<button id="walkToEntityBtn" type="button" title="切到 3D 漫游并自动寻路前往此位置">🚶 3D 漫游至此</button>');
    }
    if (['room', 'terrain', 'object', 'enemy', 'stairs', 'water'].includes(entity._type)) {
      inspectorActions.push('<button id="duplicateEntityBtn" type="button" title="复制此元素（快捷键 Ctrl+D，支持 Ctrl+Z 撤销）">📋 复制</button>');
    }
    inspectorActions.push('<button id="deleteEntityBtn" type="button" class="wb-btn-danger-sm" title="删除此元素（支持 Ctrl+Z 撤销）">🗑 删除</button>');

    inspectorEl.dataset.entityId = entity.id;
    inspectorEl.dataset.structSig = structSig;
    inspectorEl.innerHTML = `<span class="type">${esc(typeLabel(entity._type))}</span><h3>${esc(entity.name || entity.id)}</h3>${issueHtml}<dl class="wb-kv">${kvInnerHtml}</dl><div class="wb-inspector-actions">${inspectorActions.join('')}</div>${quickEditHtml}${linkBoxHtml}`;

    $('copyContextBtn').onclick = () => copyAiContextPrompt({ includeNotes: true });
    if ($('walkToEntityBtn')) $('walkToEntityBtn').onclick = () => walkToEntity(entity.id);
    if ($('duplicateEntityBtn')) $('duplicateEntityBtn').onclick = () => duplicateEntity(entity.id);
    if ($('deleteEntityBtn')) $('deleteEntityBtn').onclick = () => deleteEntity(entity.id);

    // Wire freeform terrain Inspector bindings
    if (entity._type === 'terrain') {
      if ($('qeTerrKind')) $('qeTerrKind').onchange = e => updateEntityField(entity.id, { kind: e.target.value });
      if ($('qeTerrBorder')) $('qeTerrBorder').onchange = e => updateEntityField(entity.id, { borderStyle: e.target.value });
      if ($('qeTerrElev')) $('qeTerrElev').onchange = e => { const v = parseNum(e.target.value, -50, 100); if (v !== null) updateEntityField(entity.id, { elevation: v }); };
      if ($('qeTerrLayer')) $('qeTerrLayer').onchange = e => { const v = parseNum(e.target.value, -2, 5); if (v !== null) updateEntityField(entity.id, { layer: v }); };
      if ($('qeTerrSlope')) $('qeTerrSlope').onchange = e => { const v = parseNum(e.target.value, 5, 85); if (v !== null) updateEntityField(entity.id, { maxSlopeDeg: v }); };
      if ($('qeTerrColor')) $('qeTerrColor').onchange = e => updateEntityField(entity.id, { color: e.target.value });
      if ($('qeTerrWalk')) $('qeTerrWalk').onchange = e => updateEntityField(entity.id, { walkable: e.target.checked });
      if ($('qeTerrRotL')) $('qeTerrRotL').onclick = () => updateEntityField(entity.id, { rotateDeg: -15 });
      if ($('qeTerrRotR')) $('qeTerrRotR').onclick = () => updateEntityField(entity.id, { rotateDeg: 15 });
      if ($('qeTerrAddVtx')) $('qeTerrAddVtx').onclick = () => {
        const rec = findRawEntity(entity.id);
        const pts = rec?.entity?.points;
        if (!Array.isArray(pts) || pts.length < 3) return;
        let bestIdx = 0, bestLen = -1;
        for (let i = 0; i < pts.length; i++) {
          const a = pts[i], b = pts[(i + 1) % pts.length];
          const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (l > bestLen) { bestLen = l; bestIdx = i; }
        }
        const a = pts[bestIdx], b = pts[(bestIdx + 1) % pts.length];
        const mid = [Number(((a[0] + b[0]) * 0.5).toFixed(2)), Number(((a[1] + b[1]) * 0.5).toFixed(2))];
        pushUndoSnapshot();
        window.WorkbenchTerrain.applyTerrainEdit(state.data, { type: 'insert_vertex', id: entity.id, edgeIndex: bestIdx, point: mid });
        commitMapMutation('edit-terrain');
      };
      if ($('qeTerrDelVtx')) $('qeTerrDelVtx').onclick = () => {
        const rec = findRawEntity(entity.id);
        const pts = rec?.entity?.points;
        if (!Array.isArray(pts) || pts.length <= 3) return;
        pushUndoSnapshot();
        window.WorkbenchTerrain.applyTerrainEdit(state.data, { type: 'delete_vertex', id: entity.id, vertexIndex: pts.length - 1 });
        commitMapMutation('edit-terrain');
      };
      const setBrush = mode => {
        const r = parseNum($('qeBrushRadius')?.value, 1, 15) ?? (state.terrainBrush?.radius || 3.5);
        state.terrainBrush = mode ? { mode, radius: r, hover: state.terrainBrush?.hover || null } : null;
        if (mode && state.tool !== 'edit') setTool('edit', { silent: true });
        paintTools();
        inspect(entity.id);
      };
      if ($('qeBrushOff')) $('qeBrushOff').onclick = () => setBrush(null);
      if ($('qeBrushAdd')) $('qeBrushAdd').onclick = () => setBrush('add');
      if ($('qeBrushErase')) $('qeBrushErase').onclick = () => setBrush('erase');
      if ($('qeBrushRaise')) $('qeBrushRaise').onclick = () => setBrush('raise');
      if ($('qeBrushLower')) $('qeBrushLower').onclick = () => setBrush('lower');
      if ($('qeBrushRadius')) $('qeBrushRadius').onchange = e => {
        const v = parseNum(e.target.value, 1, 15);
        if (v !== null && state.terrainBrush) { state.terrainBrush.radius = v; paintTools(); }
      };
      for (const sel of inspectorEl.querySelectorAll('select[data-terr-edge]')) {
        sel.onchange = () => updateEntityField(entity.id, { terrainEdgeOverride: { edgeIndex: Number(sel.dataset.terrEdge), kind: sel.value || null } });
      }
    }

    // Wire quick property editor fields (safe parseNum preserves 0 and explicit false!).
    if ($('qeName')) $('qeName').onchange = e => updateEntityField(entity.id, { name: e.target.value });
    if ($('qeRoomKind')) $('qeRoomKind').onchange = e => updateEntityField(entity.id, { kind: e.target.value });
    if ($('qeWallH')) $('qeWallH').onchange = e => { const v = parseNum(e.target.value, 0); if (v !== null) updateEntityField(entity.id, { wallHeight: v }); };
    // 建筑结构 (room) + window + wall-object bindings: each writes exactly one field through
    // updateEntityField so undo / autosave / reload keep the same value.
    if ($('qeWallFollow')) $('qeWallFollow').onchange = e => {
      if (e.target.checked) updateEntityField(entity.id, { wallHeight: null });
      else {
        const v = parseNum($('qeWallH')?.value, 0);
        updateEntityField(entity.id, { wallHeight: v ?? window.WorkbenchGeometry.floorHeightIn(state.data, entity.floorId) });
      }
    };
    if ($('qeSpaceType')) $('qeSpaceType').onchange = e => updateEntityField(entity.id, { spaceType: e.target.value });
    if ($('qeRoofCov')) $('qeRoofCov').onchange = e => updateEntityField(entity.id, { roofCoverage: e.target.value });
    if ($('qeCeilH')) $('qeCeilH').onchange = e => {
      if (String(e.target.value).trim() === '') updateEntityField(entity.id, { ceilingHeight: null });
      else { const v = parseNum(e.target.value, 0.5); if (v !== null) updateEntityField(entity.id, { ceilingHeight: v }); }
    };
    for (const sel of inspectorEl.querySelectorAll('select[id^="qeEdgeType_"]')) {
      sel.onchange = () => {
        const edgeIndex = Number(sel.dataset.edgeIndex);
        const hEl = $(`qeEdgeH_${edgeIndex}`);
        const h = hEl && String(hEl.value).trim() !== '' ? parseNum(hEl.value, 0.05) : null;
        updateEntityField(entity.id, { edgeOverride: { edgeIndex, type: sel.value || null, height: h ?? undefined } });
      };
    }
    for (const input of inspectorEl.querySelectorAll('input[id^="qeEdgeH_"]')) {
      input.onchange = () => {
        const edgeIndex = Number(input.dataset.edgeIndex);
        const type = $(`qeEdgeType_${edgeIndex}`)?.value;
        if (!type || type === 'open') return;
        const h = String(input.value).trim() === '' ? undefined : parseNum(input.value, 0.05);
        updateEntityField(entity.id, { edgeOverride: { edgeIndex, type, height: h ?? undefined } });
      };
    }
    if ($('qeMakeRoofBtn')) $('qeMakeRoofBtn').onclick = () => addRoofForRoom(entity.id);
    if ($('qeWinW')) $('qeWinW').onchange = e => { const v = parseNum(e.target.value, 0.4); if (v !== null) updateEntityField(entity.id, { width: v }); };
    if ($('qeWinSill')) $('qeWinSill').onchange = e => { const v = parseNum(e.target.value, 0); if (v !== null) updateEntityField(entity.id, { sillHeight: v }); };
    if ($('qeWinH')) $('qeWinH').onchange = e => { const v = parseNum(e.target.value, 0.2); if (v !== null) updateEntityField(entity.id, { height: v }); };
    if ($('qeWinFrame')) $('qeWinFrame').onchange = e => updateEntityField(entity.id, { frameColor: e.target.value });
    if ($('qeWinGlass')) $('qeWinGlass').onchange = e => updateEntityField(entity.id, { glassColor: e.target.value });
    if ($('qeWallType')) $('qeWallType').onchange = e => updateEntityField(entity.id, { wallType: e.target.value });
    if ($('qeWallFloor')) $('qeWallFloor').onchange = e => updateEntityField(entity.id, { floorId: e.target.value });
    if ($('qeRoomW')) $('qeRoomW').onchange = e => { const v = parseNum(e.target.value, 1.5); if (v !== null) updateEntityField(entity.id, { width: v }); };
    if ($('qeRoomD')) $('qeRoomD').onchange = e => { const v = parseNum(e.target.value, 1.5); if (v !== null) updateEntityField(entity.id, { depth: v }); };
    if ($('qeBeat')) $('qeBeat').onchange = e => updateEntityField(entity.id, { beat: e.target.value });
    if ($('qeDoorW')) $('qeDoorW').onchange = e => { const v = parseNum(e.target.value, 0.5); if (v !== null) updateEntityField(entity.id, { width: v }); };
    if ($('qeDoorH')) $('qeDoorH').onchange = e => { const v = parseNum(e.target.value, 0.8); if (v !== null) updateEntityField(entity.id, { height: v }); };
    if ($('qeDoorInit')) $('qeDoorInit').onchange = e => updateEntityField(entity.id, { initial: e.target.value });
    if ($('qeTier')) $('qeTier').onchange = e => updateEntityField(entity.id, { tier: e.target.value });
    if ($('qeBranch')) $('qeBranch').onchange = e => updateEntityField(entity.id, { branch: e.target.value });
    if ($('qeEtype')) $('qeEtype').onchange = e => updateEntityField(entity.id, { enemyType: e.target.value });
    if ($('qeFacing')) $('qeFacing').onchange = e => { const v = parseNum(e.target.value, 0, 360); if (v !== null) updateEntityField(entity.id, { facing: v }); };
    if ($('qeEnemySightR')) $('qeEnemySightR').onchange = e => { const v = parseNum(e.target.value, 1, 40); if (v !== null) updateEntityField(entity.id, { sightRange: v }); };
    if ($('qeEnemySightA')) $('qeEnemySightA').onchange = e => { const v = parseNum(e.target.value, 10, 180); if (v !== null) updateEntityField(entity.id, { sightAngle: v }); };
    if ($('qeEnemyHp')) $('qeEnemyHp').onchange = e => { const v = parseNum(e.target.value, 1); if (v !== null) updateEntityField(entity.id, { hp: v }); };
    if ($('qeEnemySpeed')) $('qeEnemySpeed').onchange = e => { const v = parseNum(e.target.value, 0.5, 12); if (v !== null) updateEntityField(entity.id, { speed: v }); };
    if ($('qeEnemyShowSight')) $('qeEnemyShowSight').onchange = e => updateEntityField(entity.id, { showSightRange: e.target.checked });
    if ($('qeEnemyHidden')) $('qeEnemyHidden').onchange = e => updateEntityField(entity.id, { initialHidden: e.target.checked });
    if ($('qeEnemyAutoPatrol')) $('qeEnemyAutoPatrol').onchange = e => updateEntityField(entity.id, { autoPatrol: e.target.checked });
    if ($('qeEnemyPatrolLoop')) $('qeEnemyPatrolLoop').onchange = e => updateEntityField(entity.id, { patrolLoop: e.target.checked });
    if ($('qePatrolRoom')) $('qePatrolRoom').onchange = e => {
      const rid = e.target.value;
      if (!rid) updateEntityField(entity.id, { patrolPoint: null });
      else updateEntityField(entity.id, { patrolRoomId: rid, autoPatrol: true });
    };
    const commitPatrolCoords = () => {
      const px = parseNum($('qePatrolX')?.value);
      const pz = parseNum($('qePatrolZ')?.value);
      if (px !== null && pz !== null) updateEntityField(entity.id, { patrolPoint: [px, pz], autoPatrol: true });
    };
    if ($('qePatrolX')) $('qePatrolX').onchange = commitPatrolCoords;
    if ($('qePatrolZ')) $('qePatrolZ').onchange = commitPatrolCoords;
    if ($('qePickPatrolBtn')) $('qePickPatrolBtn').onclick = () => setPatrolPickMode(entity.id);
    if ($('qeClearPatrolBtn')) $('qeClearPatrolBtn').onclick = () => updateEntityField(entity.id, { patrolPoint: null });
    if ($('qeNpcFaction')) $('qeNpcFaction').onchange = e => updateEntityField(entity.id, { faction: e.target.value });
    if ($('qeNpcBehaviorMode')) $('qeNpcBehaviorMode').onchange = e => {
      const v = e.target.value;
      if (!v) { updateEntityField(entity.id, { behavior: null }); return; }
      updateEntityField(entity.id, { faction: entity.faction || (v === 'patrol' ? 'hostile' : 'friendly'), behavior: { mode: v } });
    };
    const commitBNum = (id, key, minV, maxV) => {
      const el = $(id);
      if (!el) return;
      el.onchange = e => {
        const v = parseNum(e.target.value, minV, maxV);
        if (v !== null) updateEntityField(entity.id, { behavior: { mode: entity.behavior?.mode || 'lead', [key]: v } });
      };
    };
    commitBNum('qeNpcSpeedB', 'speed', 0.2, 20);
    commitBNum('qeNpcFollowDist', 'followDistance', 0.5, 40);
    commitBNum('qeNpcWaitDist', 'waitDistance', 1, 150);
    commitBNum('qeNpcArriveR', 'arriveRadius', 0.2, 20);
    commitBNum('qeNpcTimeout', 'timeoutSec', 0, 3600);
    commitBNum('qeNpcLagTimeout', 'lagTimeoutSec', 0, 3600);
    if ($('qeNpcRouteId')) $('qeNpcRouteId').onchange = e => updateEntityField(entity.id, { behavior: { mode: entity.behavior?.mode || 'lead', routeId: e.target.value || null } });
    const commitBDst = () => {
      const x = parseNum($('qeNpcDestX')?.value), z = parseNum($('qeNpcDestZ')?.value);
      if (x !== null && z !== null) updateEntityField(entity.id, { behavior: { mode: entity.behavior?.mode || 'lead', toPoint: [x, z] } });
      else if ($('qeNpcDestX')?.value === '' && $('qeNpcDestZ')?.value === '') updateEntityField(entity.id, { behavior: { toPoint: null } });
    };
    if ($('qeNpcDestX')) $('qeNpcDestX').onchange = commitBDst;
    if ($('qeNpcDestZ')) $('qeNpcDestZ').onchange = commitBDst;
    if ($('qeNpcNextMode')) $('qeNpcNextMode').onchange = e => updateEntityField(entity.id, { behavior: { nextMode: e.target.value || null } });
    if ($('qeNpcDamageable')) $('qeNpcDamageable').onchange = e => updateEntityField(entity.id, { behavior: { mode: entity.behavior?.mode || 'escort', damageable: e.target.checked } });
    if ($('qeNpcFailOnDeath')) $('qeNpcFailOnDeath').onchange = e => updateEntityField(entity.id, { behavior: { mode: entity.behavior?.mode || 'escort', failOnDeath: e.target.checked } });
    if ($('qeNpcRoutePoints')) $('qeNpcRoutePoints').onchange = e => {
      const raw = String(e.target.value || '').trim();
      if (!raw) { updateEntityField(entity.id, { behavior: { routePoints: null } }); return; }
      try {
        let pts = null;
        if (raw.startsWith('[')) pts = JSON.parse(raw);
        else {
          pts = raw.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => {
            if (line.startsWith('{')) return JSON.parse(line);
            const parts = line.split(/[,\s，]+/).map(Number).filter(n => Number.isFinite(n));
            return parts.length >= 2 ? parts.slice(0, 3) : null;
          }).filter(Boolean);
        }
        if (!Array.isArray(pts)) throw new Error('bad');
        updateEntityField(entity.id, { behavior: { mode: entity.behavior?.mode || 'lead', routePoints: pts } });
        toast(`已更新 ${pts.length} 个路线点（路线已在 2D/3D 同步显示）`);
      } catch (err) {
        toast('路线点格式有误：每行写 `x, z`（如 `12, 4`）或填写合法 JSON 数组');
        inspect(entity.id, { preserveDom: false });
      }
    };
    if ($('qeNpcStayJson')) $('qeNpcStayJson').onchange = e => {
      const raw = String(e.target.value || '').trim();
      if (!raw) { updateEntityField(entity.id, { behavior: { stay: null } }); return; }
      try {
        const st = JSON.parse(raw);
        if (!st || typeof st !== 'object' || Array.isArray(st)) throw new Error('bad');
        updateEntityField(entity.id, { behavior: { stay: st } });
        toast('已保存 stay 分段/等待条件配置');
      } catch { toast('stay JSON 格式有误，示例：{"durationSec":3,"message":"稍等"}'); }
    };
    if ($('qePickBehaviorPtsBtn')) $('qePickBehaviorPtsBtn').onclick = () => setNpcRoutePickMode(entity.id);
    if ($('qeUndoBehaviorPtBtn')) $('qeUndoBehaviorPtBtn').onclick = () => {
      const curRp = Array.isArray(entity.behavior?.routePoints) ? [...entity.behavior.routePoints] : [];
      curRp.pop();
      updateEntityField(entity.id, { behavior: { routePoints: curRp.length ? curRp : null } });
    };
    if ($('qeClearBehaviorBtn')) $('qeClearBehaviorBtn').onclick = () => updateEntityField(entity.id, { behavior: null });
    if ($('qeObjKind')) $('qeObjKind').onchange = e => updateEntityField(entity.id, { kind: e.target.value });
    if ($('qeObjW')) $('qeObjW').onchange = e => { const v = parseNum(e.target.value, 0.2); if (v !== null) updateEntityField(entity.id, { width: v }); };
    if ($('qeObjD')) $('qeObjD').onchange = e => { const v = parseNum(e.target.value, 0.2); if (v !== null) updateEntityField(entity.id, { depth: v }); };
    if ($('qeObjH')) $('qeObjH').onchange = e => { const v = parseNum(e.target.value, entity.kind === 'wall' ? 0 : 0.05); if (v !== null || entity.kind === 'wall' && e.target.value === '') updateEntityField(entity.id, { height: v }); };
    if ($('qeObjBase')) $('qeObjBase').onchange = e => { const v = parseNum(e.target.value, 0); if (v !== null) updateEntityField(entity.id, { baseHeight: v }); };
    if ($('qeObjSolid')) $('qeObjSolid').onchange = e => updateEntityField(entity.id, { solid: e.target.checked });
    if ($('qeObjWalk')) $('qeObjWalk').onchange = e => updateEntityField(entity.id, { walkable: e.target.checked });
    if ($('qeObjClimb')) $('qeObjClimb').onchange = e => updateEntityField(entity.id, { climbable: e.target.checked });
    if ($('qeObjMovable')) $('qeObjMovable').onchange = e => updateEntityField(entity.id, {
      kind: e.target.checked ? 'movable-crate' : (entity.kind === 'movable-crate' ? 'cover' : entity.kind),
      movable: { enabled: e.target.checked },
      walkable: e.target.checked ? true : entity.walkable,
      climbable: e.target.checked ? true : entity.climbable,
    });
    if ($('qeMvWeight')) $('qeMvWeight').onchange = e => { const v = parseNum(e.target.value, 1, 500); if (v !== null) updateEntityField(entity.id, { movable: { weight: v } }); };
    if ($('qeMvPushSpd')) $('qeMvPushSpd').onchange = e => { const v = parseNum(e.target.value, 0.3, 12); if (v !== null) updateEntityField(entity.id, { movable: { pushSpeed: v } }); };
    if ($('qeMvCarryMul')) $('qeMvCarryMul').onchange = e => { const v = parseNum(e.target.value, 0.2, 1.2); if (v !== null) updateEntityField(entity.id, { movable: { carrySpeedMultiplier: v } }); };
    if ($('qeMvPush')) $('qeMvPush').onchange = e => updateEntityField(entity.id, { movable: { pushable: e.target.checked } });
    if ($('qeMvCarry')) $('qeMvCarry').onchange = e => updateEntityField(entity.id, { movable: { carryable: e.target.checked } });
    if ($('qeMvPlate')) $('qeMvPlate').onchange = e => updateEntityField(entity.id, { movable: { activatesPressurePlate: e.target.checked } });
    if ($('qeMvStack')) $('qeMvStack').onchange = e => updateEntityField(entity.id, { movable: { stackable: e.target.checked } });
    if ($('qeStateSelect')) $('qeStateSelect').onchange = e => setObjectState(entity.id, e.target.value);
    if ($('qeObjInitState')) $('qeObjInitState').onchange = e => updateEntityField(entity.id, { initialState: e.target.value });
    if ($('qeStateH')) $('qeStateH').onchange = e => { const v = parseNum(e.target.value, entity.kind === 'wall' ? 0 : 0.05); if (v !== null || entity.kind === 'wall' && e.target.value === '') updateEntityField(entity.id, { statePatch: { stateId: e.target.dataset.editStateId, height: v } }); };
    if ($('qeStateBase')) $('qeStateBase').onchange = e => { const v = parseNum(e.target.value, 0); if (v !== null) updateEntityField(entity.id, { statePatch: { stateId: e.target.dataset.editStateId, baseHeight: v } }); };
    if ($('qeStateInteractable')) $('qeStateInteractable').onchange = e => updateEntityField(entity.id, { statePatch: { stateId: e.target.dataset.editStateId, interactable: e.target.checked } });
    if ($('qeStatePresent')) $('qeStatePresent').onchange = e => updateEntityField(entity.id, { statePatch: { stateId: e.target.dataset.editStateId, present: e.target.checked } });
    if ($('qeStateSolid')) $('qeStateSolid').onchange = e => updateEntityField(entity.id, { statePatch: { stateId: e.target.dataset.editStateId, solid: e.target.checked } });
    if ($('qeStateWalk')) $('qeStateWalk').onchange = e => updateEntityField(entity.id, { statePatch: { stateId: e.target.dataset.editStateId, walkable: e.target.checked } });
    if ($('qeStateClimb')) $('qeStateClimb').onchange = e => updateEntityField(entity.id, { statePatch: { stateId: e.target.dataset.editStateId, climbable: e.target.checked } });
    if ($('qeStateResetOverridesBtn')) $('qeStateResetOverridesBtn').onclick = () => {
      const sid = $('qeStateSelect')?.value || objCurStId;
      if (sid) updateEntityField(entity.id, { statePatch: { stateId: sid, clearOverrides: true } });
    };
    if ($('qeToggleStatesBtn')) $('qeToggleStatesBtn').onclick = () => toggleObjectSwitchStates(entity.id);
    if ($('qeStFrom')) $('qeStFrom').onchange = e => updateEntityField(entity.id, { fromFloorId: e.target.value });
    if ($('qeStTo')) $('qeStTo').onchange = e => updateEntityField(entity.id, { toFloorId: e.target.value });
    if ($('qeStBot')) $('qeStBot').onchange = e => updateEntityField(entity.id, { bottom: e.target.value });
    if ($('qeStRotL')) $('qeStRotL').onclick = () => updateEntityField(entity.id, { rotateDelta: 1 });
    if ($('qeStRotR')) $('qeStRotR').onclick = () => updateEntityField(entity.id, { rotateDelta: -1 });
    if ($('qeStLen')) $('qeStLen').onchange = e => { const v = parseNum(e.target.value, 0.8, 30); if (v !== null) updateEntityField(entity.id, { stairLength: v }); };
    if ($('qeStWid')) $('qeStWid').onchange = e => { const v = parseNum(e.target.value, 0.6, 12); if (v !== null) updateEntityField(entity.id, { stairWidth: v }); };
    if ($('qeLadFrom')) $('qeLadFrom').onchange = e => updateEntityField(entity.id, { fromFloorId: e.target.value });
    if ($('qeLadTo')) $('qeLadTo').onchange = e => updateEntityField(entity.id, { toFloorId: e.target.value });
    if ($('qeLadMount')) $('qeLadMount').onchange = e => updateEntityField(entity.id, { mountSide: e.target.value });
    if ($('qeLadRotL')) $('qeLadRotL').onclick = () => updateEntityField(entity.id, { rotateDelta: 1 });
    if ($('qeLadRotR')) $('qeLadRotR').onclick = () => updateEntityField(entity.id, { rotateDelta: -1 });
    if ($('qeLadW')) $('qeLadW').onchange = e => { const v = parseNum(e.target.value, 0.5, 2.4); if (v !== null) updateEntityField(entity.id, { ladderWidth: v }); };
    if ($('qeLadOpen')) $('qeLadOpen').onchange = e => { const v = parseNum(e.target.value, 0.6, 2.8); if (v !== null) updateEntityField(entity.id, { openingSize: v }); };
    if ($('qeLadSpeed')) $('qeLadSpeed').onchange = e => { const v = parseNum(e.target.value, 0.5, 10); if (v !== null) updateEntityField(entity.id, { climbSpeed: v }); };
    if ($('qeLadNpc')) $('qeLadNpc').onchange = e => updateEntityField(entity.id, { npcClimbable: e.target.checked });
    if ($('qeAddRoutePtBtn')) $('qeAddRoutePtBtn').onclick = () => addRouteWaypoint(entity.id);

    // Wire ALL existing-rule inline controls (both direct link/event inspector AND bound-rule cards!)
    inspectorEl.querySelectorAll('[data-rule-id][data-rule-field]').forEach(el => {
      el.onchange = e => {
        const rid = el.dataset.ruleId;
        const field = el.dataset.ruleField;
        if (!rid || !field) return;
        if (field === 'triggerType') updateEntityField(rid, { triggerType: e.target.value });
        else if (field === 'plateMode') updateEntityField(rid, { triggerConfig: { plateMode: e.target.value, releaseReset: e.target.value === 'hold', toggle: e.target.value === 'toggle' } });
        else if (field === 'activator') updateEntityField(rid, { triggerConfig: { activator: e.target.value } });
        else if (field === 'minWeight') { const v = parseNum(e.target.value, 0, 500); if (v !== null) updateEntityField(rid, { triggerConfig: { minWeight: v } }); }
        else if (field === 'releaseReset') updateEntityField(rid, { triggerConfig: { releaseReset: e.target.checked, plateMode: e.target.checked ? 'hold' : 'latch', toggle: false } });
        else if (field === 'repeatable') updateEntityField(rid, { triggerConfig: { repeatable: e.target.checked } });
        else if (field === 'delaySec') { const v = parseNum(e.target.value, 0, 30); if (v !== null) updateEntityField(rid, { triggerConfig: { delaySec: v } }); }
        else if (field === 'holdSec') { const v = parseNum(e.target.value, 0.2, 30); if (v !== null) updateEntityField(rid, { triggerConfig: { holdSec: v } }); }
        else if (field === 'sightRange') {
          if (e.target.value === '') updateEntityField(rid, { triggerConfig: { sightRange: null } });
          else { const v = parseNum(e.target.value, 1, 40); if (v !== null) updateEntityField(rid, { triggerConfig: { sightRange: v } }); }
        } else if (field === 'sightAngle') {
          if (e.target.value === '') updateEntityField(rid, { triggerConfig: { sightAngle: null } });
          else { const v = parseNum(e.target.value, 10, 180); if (v !== null) updateEntityField(rid, { triggerConfig: { sightAngle: v } }); }
        }
        else if (field === 'radius') { const v = parseNum(e.target.value, 0.5, 20); if (v !== null) updateEntityField(rid, { triggerConfig: { radius: v } }); }
        else if (field === 'distance') { if (e.target.value === '') updateEntityField(rid, { triggerConfig: { distance: null } }); else { const v = parseNum(e.target.value, 1, 80); if (v !== null) updateEntityField(rid, { triggerConfig: { distance: v } }); } }
        else if (field === 'require') updateEntityField(rid, { require: e.target.value });
        else if (field === 'targetId') updateEntityField(rid, { targetId: e.target.value });
        else if (field === 'targetState') updateEntityField(rid, { targetState: e.target.value });
        else if (field === 'actionText') updateEntityField(rid, { actionPatch: { text: e.target.value } });
        else if (field === 'actionTargetId') updateEntityField(rid, { actionPatch: { targetId: e.target.value } });
        else if (field === 'actionToRoomId') updateEntityField(rid, { actionPatch: { toRoomId: e.target.value } });
        else if (field === 'actionPatrol') updateEntityField(rid, { actionPatch: { patrol: e.target.checked } });
        else if (field === 'actionType') updateEntityField(rid, { actionType: e.target.value });
        else if (field === 'actionMode') updateEntityField(rid, { actionPatch: { mode: e.target.value } });
        else if (field === 'actionFollowDist') { const v = parseNum(e.target.value, 0.5, 40); if (v !== null) updateEntityField(rid, { actionPatch: { followDistance: v } }); }
        else if (field === 'actionWaitDist') { const v = parseNum(e.target.value, 1, 150); if (v !== null) updateEntityField(rid, { actionPatch: { waitDistance: v } }); }
        else if (field === 'actionDamage') { const v = parseNum(e.target.value, 1, 100000); if (v !== null) updateEntityField(rid, { actionPatch: { damage: v } }); }
        else if (field === 'actionState') updateEntityField(rid, { actionPatch: { state: e.target.value } });
        else if (field === 'actionNodeId') updateEntityField(rid, { actionPatch: { nodeId: e.target.value } });
        else if (field === 'actionCutsceneId') updateEntityField(rid, { actionPatch: { cutsceneId: e.target.value } });
        else if (field === 'actionAlertId') {
          const isEnemy = (state.data.enemies || []).some(en => en.id === e.target.value);
          updateEntityField(rid, { actionPatch: isEnemy ? { targetId: e.target.value, roomId: null } : { roomId: e.target.value, targetId: null } });
        }
      };
    });
    inspectorEl.querySelectorAll('[data-clear-rule-sight]').forEach(btn => {
      btn.onclick = () => updateEntityField(btn.dataset.clearRuleSight, { triggerConfig: { sightRange: null, sightAngle: null, overrideSight: null } });
    });

    // Wire simplified 2-step "Add New Rule" form
    let userPickedAction = false;
    const syncStateTargetModes = () => {
      const targetId = $('wbLinkTarget')?.value;
      const modeSel = $('wbActDoorMode');
      if (!modeSel || !targetId) return;
      modeSel.innerHTML = stateOptionsForTarget(targetId, null, { includeToggle: true });
    };
    const syncMoveNpcSpeedHint = () => {
      const hint = $('wbActMoveSpeedHint');
      if (!hint) return;
      const npcId = $('wbActNpc')?.value;
      const en = (state.data.enemies || []).find(e => e.id === npcId);
      const spd = G?.resolveEnemySpeed ? G.resolveEnemySpeed(en) : 3.2;
      hint.textContent = en
        ? `🏃 移动速度跟随 ${en.name || en.id} 自身配置（当前 ${num(spd)} m/s）`
        : '🏃 移动速度自动读取敌人自身配置（避免重复参数冲突）';
    };
    const syncActParams = () => {
      const act = $('wbActType')?.value || 'state_target';
      const tType = $('wbTrigType')?.value || 'interact';
      const pAct = $('wbPlateAct')?.value || 'any';
      $('wbActParams')?.querySelectorAll('[data-act]').forEach(el => {
        const list = (el.getAttribute('data-act') || '').split(/\s+/);
        el.hidden = !list.includes(act);
      });
      if ($('wbTrigPlateOpts')) $('wbTrigPlateOpts').hidden = tType !== 'pressure_plate';
      const showWeight = tType === 'pressure_plate' && pAct === 'weight';
      if ($('wbPlateWeightLbl')) $('wbPlateWeightLbl').hidden = !showWeight;
      if ($('wbPlateWeight')) $('wbPlateWeight').hidden = !showWeight;
      if ($('wbTrigSightInfo')) $('wbTrigSightInfo').hidden = tType !== 'stealth_sight';
      if ($('wbActPatrolWrap')) $('wbActPatrolWrap').hidden = act !== 'move_npc';
      if ($('wbActMoveSpeedHint')) $('wbActMoveSpeedHint').hidden = act !== 'move_npc';
      const showHold = ['capture_point', 'stealth_sight'].includes(tType);
      if ($('wbTrigHoldLbl')) $('wbTrigHoldLbl').hidden = !showHold;
      if ($('wbTrigHold')) {
        $('wbTrigHold').hidden = !showHold;
        if (showHold && !$('wbTrigHold').dataset.touched) {
          $('wbTrigHold').value = tType === 'stealth_sight' ? '1.2' : '2.5';
        }
      }
      const showRadius = ['enter_zone', 'capture_point'].includes(tType) && entity._type !== 'room';
      if ($('wbTrigRadiusLbl')) $('wbTrigRadiusLbl').hidden = !showRadius;
      if ($('wbTrigRadius')) $('wbTrigRadius').hidden = !showRadius;
      if (act === 'move_npc') syncMoveNpcSpeedHint();
    };
    if ($('wbActType')) {
      const rec = recommendTriggerDefaults(entity, state.data);
      $('wbActType').onchange = () => { userPickedAction = true; syncActParams(); };
      $('wbTrigType').onchange = () => {
        if (!userPickedAction) {
          const nextAct = rec.recommendActionForTrigger($('wbTrigType').value);
          if (nextAct && $('wbActType')) $('wbActType').value = nextAct;
        }
        syncActParams();
      };
      if ($('wbPlateAct')) $('wbPlateAct').onchange = syncActParams;
      if ($('wbLinkTarget')) $('wbLinkTarget').onchange = syncStateTargetModes;
      if ($('wbActNpc')) $('wbActNpc').onchange = syncMoveNpcSpeedHint;
      if ($('wbTrigHold')) $('wbTrigHold').oninput = e => { e.target.dataset.touched = '1'; };
      syncActParams();
    }
    if ($('wbLinkSource') && $('wbDoorTrigType')) {
      $('wbLinkSource').onchange = () => {
        const fid = $('wbLinkSource').value;
        const inferred = G?.inferTriggerType ? G.inferTriggerType({ from: [fid] }, state.data) : 'interact';
        if (inferred) $('wbDoorTrigType').value = inferred;
      };
    }

    if ($('wbLinkAddBtn')) {
      $('wbLinkAddBtn').onclick = () => {
        const act = $('wbActType')?.value || 'state_target';
        const triggerType = $('wbTrigType')?.value || 'interact';
        const reqMode = $('wbTrigRequire')?.value === 'any' ? 'any' : 'all';
        const triggerConfig = {};
        if ($('wbTrigRepeat')?.checked) triggerConfig.repeatable = true;
        const delayVal = parseNum($('wbTrigDelay')?.value, 0, 30);
        if (delayVal !== null && delayVal > 0) triggerConfig.delaySec = delayVal;
        if (triggerType === 'pressure_plate') {
          const pMode = $('wbPlateMode')?.value || 'hold';
          triggerConfig.plateMode = pMode;
          triggerConfig.releaseReset = pMode === 'hold'; // ALWAYS explicit boolean
          triggerConfig.toggle = pMode === 'toggle';
          const pAct = $('wbPlateAct')?.value || 'any';
          triggerConfig.activator = pAct;
          if (pAct === 'weight') {
            const mw = parseNum($('wbPlateWeight')?.value, 0, 500);
            triggerConfig.minWeight = mw !== null ? mw : 0;
          }
        }
        if (['capture_point', 'stealth_sight'].includes(triggerType) && $('wbTrigHold') && !$('wbTrigHold').hidden) {
          const hs = parseNum($('wbTrigHold').value, 0.2, 30);
          if (hs !== null) triggerConfig.holdSec = hs;
        }
        if (['enter_zone', 'capture_point'].includes(triggerType) && $('wbTrigRadius') && !$('wbTrigRadius').hidden) {
          const rad = parseNum($('wbTrigRadius').value, 0.5, 20);
          if (rad !== null && rad !== 1.8) triggerConfig.radius = rad;
        }
        // IMPORTANT: Do NOT write default sightRange/sightAngle into triggerConfig for stealth_sight!
        // Enemy's own sightRange/sightAngle is the single authoritative source.

        if (act === 'state_target') {
          const sel = $('wbLinkTarget');
          const opt = sel?.selectedOptions?.[0];
          const toId = sel?.value;
          const kind = opt?.dataset?.kind || ((state.data.doors || []).some(d => d.id === toId) ? 'door' : 'object');
          const mode = $('wbActDoorMode')?.value || 'open';
          if (!toId) { toast('没有可选的门或物件'); return; }
          if (kind === 'door') {
            createTriggerRule({ fromId: entity.id, triggerType, triggerConfig, require: reqMode, actionType: 'set_door', doorId: toId, doorState: mode });
          } else {
            const tgtObj = (state.data.objects || []).find(o => o.id === toId);
            if (mode === 'toggle') {
              triggerConfig.repeatable = true;
              triggerConfig.toggle = true;
              const fallbackSt = tgtObj?.states?.length
                ? (tgtObj.states.find(s => s.id !== tgtObj.initialState)?.id || tgtObj.states[0].id)
                : 'open';
              createTriggerRule({ fromId: entity.id, triggerType, triggerConfig, require: reqMode, actionType: 'set_object_state', objectId: toId, objectState: fallbackSt });
            } else {
              createTriggerRule({ fromId: entity.id, triggerType, triggerConfig, require: reqMode, actionType: 'set_object_state', objectId: toId, objectState: mode });
            }
          }
        } else if (act === 'move_npc') {
          createTriggerRule({ fromId: entity.id, triggerType, triggerConfig, require: reqMode, actionType: 'move_npc', npcId: $('wbActNpc')?.value, destRoomId: $('wbActDestRoom')?.value, patrol: Boolean($('wbActPatrol')?.checked) });
        } else if (act === 'alert_npc') {
          createTriggerRule({ fromId: entity.id, triggerType, triggerConfig, require: reqMode, actionType: 'alert_npc', alertTargetId: $('wbActAlertTarget')?.value });
        } else if (act === 'spawn_npc') {
          createTriggerRule({ fromId: entity.id, triggerType, triggerConfig, require: reqMode, actionType: 'spawn_npc', npcId: $('wbActNpc')?.value });
        } else if (act === 'teleport_player') {
          createTriggerRule({ fromId: entity.id, triggerType, triggerConfig, require: reqMode, actionType: 'teleport_player', destRoomId: $('wbActDestRoom')?.value });
        } else if (act === 'show_message') {
          createTriggerRule({ fromId: entity.id, triggerType, triggerConfig, require: reqMode, actionType: 'show_message', message: $('wbActMsgText')?.value });
        }
      };
    }
    if ($('wbLinkAddFromDoorBtn')) {
      $('wbLinkAddFromDoorBtn').onclick = () => {
        const fromId = $('wbLinkSource')?.value;
        const triggerType = $('wbDoorTrigType')?.value || 'interact';
        const doorState = $('wbDoorTargetAction')?.value || 'open';
        if (fromId) createTriggerRule({ fromId, triggerType, actionType: 'set_door', doorId: entity.id, doorState });
      };
    }
    if ($('wbLinkPickBtn')) $('wbLinkPickBtn').onclick = () => setLinkMode(entity.id);
    $('wbLinkBox')?.querySelectorAll('[data-link-del]').forEach(btn => {
      btn.onclick = () => removeMechanismLink(btn.dataset.linkDel);
    });

    if (prevSameEntity) {
      inspectorEl.scrollTop = prevScrollTop;
      if (restoreFocusSpec) {
        const nextFocus = restoreFocusSpec.id
          ? $(restoreFocusSpec.id)
          : inspectorEl.querySelector(`[data-rule-id="${CSS.escape(restoreFocusSpec.ruleId)}"][data-rule-field="${CSS.escape(restoreFocusSpec.ruleField)}"]`);
        if (nextFocus && !nextFocus.hidden && !nextFocus.disabled) {
          try { nextFocus.focus({ preventScroll: true }); } catch { /* ignore */ }
        }
      }
    }
  }
  function select(id) {
    const changed = state.selected !== id;
    state.selected = id;
    render();
    if (changed) $('map').querySelectorAll('.wb-selection').forEach(element => element.classList.add('fresh'));
    inspect(id);
    const url = new URL(location.href);
    const params = new URLSearchParams(url.hash.replace(/^#/, ''));
    params.set('map', state.key || '');
    if (id) params.set('id', id); else params.delete('id');
    history.replaceState(null, '', `#${params.toString()}`);
    $('live').textContent = id ? `已选择 ${indexData(state.data).get(id)?.name || id}` : '已清除选择';
    syncOutline();
    emitToolChanged();
  }

  /* Outline: floors › rooms › what sits in each room, plus doors/routes/stairs/water.
     Typing in the search box flattens it to matches. Clicking an entry locates it. */
  const OUTLINE_LIMIT = 300;
  const outlineTag = entity => ({ room: entity.kind || '房间', object: entity.kind || '物件', enemy: entity.enemyType || entity.tier || '敌人', door: '门', window: '窗', route: entity.kind || '路线', stairs: '楼梯', water: entity.kind || '水面', link: entity.require === 'any' ? '任一' : '机关', event: entity.triggerType || '事件' })[entity._type];

  function outlineItem(entity, depth = 0) {
    return `<button type="button" class="wb-ol-item wb-ol-${entity._type}" data-outline-id="${esc(entity.id)}" style="--depth:${depth}" title="${esc(entity.id)}"><i></i><span>${esc(entity.name || entity.id)}</span><small>${esc(outlineTag(entity))}</small></button>`;
  }

  function outlineGroup(title, items, { open = false, id = null, depth = 0, count = items.length } = {}) {
    if (!items.length && !id) return '';
    const head = id
      ? `<summary class="wb-ol-item wb-ol-room" data-outline-id="${esc(id)}" style="--depth:${depth}"><i></i><span>${esc(title)}</span><small>${count}</small></summary>`
      : `<summary class="wb-ol-group" style="--depth:${depth}"><span>${esc(title)}</span><small>${count}</small></summary>`;
    return `<details${open ? ' open' : ''}${id ? ` data-room="${esc(id)}"` : ''}>${head}${items.join('')}</details>`;
  }

  function renderOutline() {
    const data = state.data;
    if (!data) return;
    const entities = allEntities(data);
    const query = (state.outlineQuery || '').trim().toLowerCase();
    $('outlineCount').textContent = `${entities.length} 项`;
    if (query) {
      const hits = entities.filter(entity => [entity.name, entity.id, entity.kind, entity.enemyType, entity.tier, typeLabel(entity._type)]
        .some(value => String(value ?? '').toLowerCase().includes(query)));
      $('outline').innerHTML = hits.length
        ? hits.slice(0, OUTLINE_LIMIT).map(entity => outlineItem(entity)).join('') + (hits.length > OUTLINE_LIMIT ? `<p class="wb-hint">还有 ${hits.length - OUTLINE_LIMIT} 项，请缩小搜索</p>` : '')
        : '<p class="wb-hint">没有匹配的对象</p>';
      $('outlineCount').textContent = `${hits.length} / ${entities.length}`;
      syncOutline();
      return;
    }
    const floors = data.floors?.length ? data.floors : [{ id: undefined, name: '未分层' }];
    const byType = type => entities.filter(entity => entity._type === type);
    const rooms = byType('room'), objects = byType('object'), enemies = byType('enemy');
    let html = '';
    for (const floor of floors) {
      const onFloor = entity => entity.floorId === floor.id;
      const floorRooms = rooms.filter(onFloor);
      const placed = new Set();
      const roomBlocks = floorRooms.map(room => {
        const inside = [
          ...enemies.filter(enemy => enemy.roomId === room.id),
          ...objects.filter(object => onFloor(object) && object.points?.length && pointInPoly(centerOf(object), room.points || [])),
        ].filter(entity => !placed.has(entity.id));
        inside.forEach(entity => placed.add(entity.id));
        return outlineGroup(room.name || room.id, inside.map(entity => outlineItem(entity, 2)), { id: room.id, depth: 1, count: inside.length });
      });
      const loose = [...enemies, ...objects].filter(entity => onFloor(entity) && !placed.has(entity.id));
      const extras = [
        outlineGroup('房间外', loose.map(entity => outlineItem(entity, 2)), { depth: 1 }),
        outlineGroup('门', byType('door').filter(onFloor).map(entity => outlineItem(entity, 2)), { depth: 1 }),
        outlineGroup('窗户', byType('window').filter(onFloor).map(entity => outlineItem(entity, 2)), { depth: 1 }),
        outlineGroup('路线', byType('route').filter(onFloor).map(entity => outlineItem(entity, 2)), { depth: 1 }),
        outlineGroup('水面', byType('water').filter(onFloor).map(entity => outlineItem(entity, 2)), { depth: 1 }),
      ];
      const open = floors.length <= 2 || floorSelected(floor.id);
      html += outlineGroup(floor.name || floor.id || '未分层', [...roomBlocks, ...extras], { open, count: entities.filter(onFloor).length });
    }
    html += outlineGroup('楼梯（跨层）', byType('stairs').map(entity => outlineItem(entity, 1)));
    html += outlineGroup('连接', byType('link').map(entity => outlineItem(entity, 1)));
    const rules = Array.isArray(data.meta?.proximity) ? data.meta.proximity.filter(rule => rule && typeof rule === 'object') : [];
    html += outlineGroup('邻近规则', rules.map(rule => `<div class="wb-ol-item wb-ol-rule" style="--depth:1" title="${esc(rule.id)}"><i></i><span>${esc(rule.name || rule.id)}</span><small>${num(rule.radius)} m</small></div>`));
    $('outline').innerHTML = html;
    syncOutline();
  }

  // Mark the selected entry, open its parents and keep it in view.
  function syncOutline() {
    const root = $('outline');
    if (!root) return;
    root.querySelectorAll('.wb-ol-item.active').forEach(element => element.classList.remove('active'));
    if (!state.selected) return;
    const item = [...root.querySelectorAll('[data-outline-id]')].find(element => element.dataset.outlineId === state.selected);
    if (!item) return;
    item.classList.add('active');
    for (let parent = item.parentElement; parent && parent !== root; parent = parent.parentElement) {
      if (parent.tagName === 'DETAILS' && !(item.tagName === 'SUMMARY' && parent === item.parentElement)) parent.open = true;
    }
    const top = item.offsetTop - root.offsetTop, bottom = top + item.offsetHeight;
    if (top < root.scrollTop || bottom > root.scrollTop + root.clientHeight) root.scrollTop = top - root.clientHeight / 3;
  }

  // Show an entity wherever it is: switch to its floor, frame it in 2D (and 3D), select it.
  function locate(id) {
    const entity = state.data ? indexData(state.data).get(id) : null;
    if (!entity) {
      const sn = (state.data?.storyNodes || []).find(n => n.id === id);
      if (sn && Array.isArray(sn.position)) {
        if (state.mode !== '3d' && state.view) {
          const from = { ...state.view };
          state.view.x = sn.position[0] - state.view.w / 2;
          state.view.y = -sn.position[1] - state.view.h / 2;
          glideFrom(from);
        }
        select(id);
        if (state.mode === '3d') view3d?.lookAt?.(sn.position);
      }
      return Boolean(sn);
    }
    if (!floorMatches(entity)) {
      const targetFloor = (entity.kind === 'wall' ? currentOf(entity).floorId : entity.floorId) || entity.fromFloorId || 'all';
      setFloorSelection(targetFloor);
      renderFloors();
      renderLevels();
    }
    const box = bboxOf(entity);
    if (box) {
      const from = { ...state.view };
      const size = Math.max(box.maxX - box.minX, box.maxZ - box.minZ, 1);
      // Frame the entity with some margin; small things get at least a 24 m wide view.
      const want = Math.max(size * 1.5, 24);
      if (state.view.w > want * 2 || state.view.w < size * 1.2) {
        const scale = want / state.view.w;
        state.view.w *= scale;
        state.view.h *= scale;
      }
      state.view.x = (box.minX + box.maxX) / 2 - state.view.w / 2;
      state.view.y = -(box.minZ + box.maxZ) / 2 - state.view.h / 2;
      glideFrom(from);
    }
    select(id);
    if (state.mode === '3d') view3d?.focus(id);
  }

  function pointInPoly(point, points) {
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [xi, zi] = points[i], [xj, zj] = points[j];
      if (((zi > point[1]) !== (zj > point[1])) && (point[0] < (xj - xi) * (point[1] - zi) / ((zj - zi) || 1e-9) + xi)) inside = !inside;
    }
    return inside;
  }

  function renderHealth() {
    const result = state.validation || { errors: [], warnings: [], stats: {} };
    const badge = $('healthBadge');
    badge.textContent = result.errors.length ? `${result.errors.length} 错误` : result.warnings.length ? `通过 · ${result.warnings.length} 告警` : '通过';
    badge.style.color = result.errors.length ? 'var(--danger)' : result.warnings.length ? 'var(--amber)' : 'var(--teal)';
    // Same rules/codes as tools/validate_ai_map.py; issues naming an entity are clickable.
    const issue = item => (item.id && state.data && indexData(state.data).has(item.id)
      ? `<button type="button" data-issue-id="${esc(item.id)}" title="${esc(item.code)}">${esc(item.msg)}</button>`
      : `<div title="${esc(item.code)}">${esc(item.msg)}</div>`);
    const FIXABLE_CODES = new Set(['door-off-boundary', 'room-overlap', 'route-clearance']);
    const fixableCount = result.warnings.filter(w => FIXABLE_CODES.has(w.code)).length;
    let html = '';
    if (!result.errors.length) html += '<div class="wb-health-ok">结构校验通过</div>';
    if (result.errors.length) html += `<div class="wb-health-errors">${result.errors.slice(0, 30).map(issue).join('')}</div>`;
    if (fixableCount) html += `<button id="autoFixBtn" type="button" class="wb-health-fix" title="只生成修正后的预览副本，不修改原文件">一键吸附修正（预览副本 · ${fixableCount} 处候选）</button>`;
    if (result.warnings.length) html += `<details class="wb-health-warnings"${result.warnings.length <= 6 ? ' open' : ''}><summary>${result.warnings.length} 条告警</summary>${result.warnings.slice(0, 60).map(issue).join('')}</details>`;
    html += `<ul><li>${result.stats.rooms} 房间 · ${result.stats.objects} 物件</li><li>${result.stats.enemies} 敌人 · ${result.stats.routes} 路线</li><li>${result.stats.doors} 门 · ${result.stats.stairs} 楼梯 · ${result.stats.water} 水面</li></ul>`;
    $('health').innerHTML = html;
    if ($('autoFixBtn')) {
      $('autoFixBtn').onclick = () => {
        if (!state.data) return;
        const { data: fixed, fixes } = window.WorkbenchGeometry.snapAndClearGeometry(state.data);
        if (!fixes.length) { toast('超出自动吸附阈值，建议「复制邻近上下文给 AI」局部重排'); return; }
        loadImportedData(fixed, summarizeFixes(fixes));
      };
    }
  }

  function renderInfo() {
    const data = state.data;
    if (!data) return;
    const b = boundsOf(data);
    $('mapInfo').innerHTML = `<b>${esc(data.meta?.title || '未命名')}</b><br>${esc(data.meta?.subtitle || '')}<br>${esc(data.meta?.provenance?.label || '无来源')}<br>${num(b.maxX - b.minX)}×${num(b.maxZ - b.minZ)} m · ${data.floors?.length || 0} 层`;
    // meta.kindLegend: what each custom kind / enemy type is.
    const legend = data.meta?.kindLegend && typeof data.meta.kindLegend === 'object' && !Array.isArray(data.meta.kindLegend)
      ? Object.values(data.meta.kindLegend).filter(item => item && typeof item === 'object' && item.label) : [];
    if ($('kindLegendPanel')) $('kindLegendPanel').hidden = !legend.length;
    if ($('kindLegend')) $('kindLegend').innerHTML = legend.map(item => `<div><b>${esc(item.label)}</b>${esc(item.note || '')}</div>`).join('');
  }

  function renderAllPanels() {
    renderMapList();
    renderLayers();
    renderFloors();
    renderHealth();
    renderInfo();
    renderMapHead();
    renderSummary();
    renderLevels();
    renderDesignNotes();
    renderPacing();
    renderOutline();
    renderExitPanel();
    renderCompareSelect();
    renderDiffPanel();
    renderNotes();
    renderResetStates();
  }

  function clearActiveMap() {
    if (desktop) desktop.stopWatch();
    if (state.mode === '3d') view3d?.setMode('2d');
    state.key = null;
    state.data = null;
    state.validation = null;
    state.floor = 'all';
    state.floors = null;
    state.selected = null;
    state.overrides = {};
    state.compare = null;
    state.pacing = null;
    state.exitOff = new Set();
    state.measure = { points: [], hover: null, done: false, closed: false };
    closeNoteEditor();
    $('map').innerHTML = '';
    $('empty').textContent = desktop ? '还没有地图 · 点左侧「打开 JSON」或拖入 .json 文件' : '没有可显示的内容';
    $('empty').hidden = false;
    $('mapTitle').textContent = '关卡工作台';
    $('mapSubtitle').textContent = '';
    $('mapBadges').innerHTML = '';
    $('floorBar').innerHTML = '';
    $('summary').innerHTML = '';
    $('mapInfo').innerHTML = '';
    if ($('kindLegendPanel')) $('kindLegendPanel').hidden = true;
    if ($('kindLegend')) $('kindLegend').innerHTML = '';
    $('levelsPanel').innerHTML = '';
    $('designNotes').innerHTML = '';
    $('outline').innerHTML = '';
    $('outlineCount').textContent = '0 / 0';
    $('health').innerHTML = '';
    $('healthBadge').textContent = '';
    $('legend').innerHTML = '';
    $('mapMeta').innerHTML = '';
    $('pacingPanel').hidden = true;
    $('diffPanel').hidden = true;
    $('exitPanel').hidden = true;
    $('notesSection').hidden = true;
    $('scaleBar').hidden = true;
    inspect(null);
    renderMapList();
    renderCompareSelect();
    renderResetStates();
    if ($('desktopClearBtn')) $('desktopClearBtn').disabled = !Object.keys(maps).length;
    if (desktop) desktop.notifyActiveMap({ key: null, filePath: null, title: '关卡工作台' });
    history.replaceState(null, '', `${location.pathname}${location.search}`);
  }

  function removeDesktopMap(key) {
    if (!key || !maps[key]) return;
    delete maps[key];
    state.desktopFiles.delete(key);
    desktop?.removeLibraryItem(key);
    if (state.compare?.key === key) state.compare = null;
    if (state.key === key) {
      const next = Object.keys(maps)[0];
      if (next) {
        const nextDisk = state.desktopFiles.get(next);
        if (desktop && nextDisk) openDesktopFilePath(nextDisk.filePath);
        else loadMap(next);
      } else {
        clearActiveMap();
      }
    } else {
      renderMapList();
      renderCompareSelect();
      renderDiffPanel();
      if ($('desktopClearBtn')) $('desktopClearBtn').disabled = !Object.keys(maps).length;
    }
    toast('已从列表移除');
  }

  function clearDesktopMaps() {
    if (!Object.keys(maps).length) return;
    for (const key of Object.keys(maps)) delete maps[key];
    state.desktopFiles.clear();
    desktop?.clearLibrary();
    clearActiveMap();
    toast('已清空地图列表');
  }

  function syncDesktopActive() {
    if (!desktop || !state.data) return;
    const diskEntry = state.desktopFiles.get(state.key);
    desktop.setActiveLibraryKey(state.key);
    desktop.notifyActiveMap({
      key: state.key,
      filePath: diskEntry?.filePath || null,
      title: state.data.meta?.title || state.key || '关卡工作台',
    });
  }

  function loadMap(key, external) {
    if (state.tool==='region') setTool(null,{silent:true});
    const data = external || maps[key];
    if (!data) return;
    // Commit any active text/number input on the previous map BEFORE switching state.key/state.data
    if (state.data && state.key && state.key !== key && document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) {
      document.activeElement.blur();
    }
    if (external && !maps[key]) maps[key] = external;
    const diskEntry = state.desktopFiles.get(key);
    if (desktop && !external && !diskEntry) desktop.stopWatch();
    state.key = key;
    state.data = data;
    state.guideEnabled = null;
    invalidateGeometryCaches();
    state.validation = validate(data);
    state.floor = 'all';
    state.floors = null;
    state.selected = null;
    state.overrides = {};
    state.undoStack = [];
    state.redoStack = [];
    syncUndoBtn();
    state.layers = { ...DEFAULT_LAYERS };
    state.exitOff = new Set();
    if (state.compare?.key === key) state.compare = null;
    state.measure = { points: [], hover: null, done: false, closed: false };
    closeNoteEditor();
    view3d?.resetPlaytest?.(true);
    renderAllPanels();
    inspect(null);
    fit();
    $('empty').hidden = true;
    if ($('desktopClearBtn')) $('desktopClearBtn').disabled = !Object.keys(maps).length;
    syncDesktopActive();
    const params = new URLSearchParams(location.hash.replace(/^#/, ''));
    if (params.get('map') !== key) params.delete('id');
    params.set('map', key);
    history.replaceState(null, '', `${location.pathname}${location.search}#${params}`);
    if (params.get('id')) select(params.get('id'));
  }

  function summarizeFixes(fixes) {
    if (!fixes?.length) return '';
    const counts = { 'door-snap': 0, 'room-unoverlap': 0, 'route-clear': 0 };
    for (const f of fixes) if (f.kind in counts) counts[f.kind] += 1;
    const parts = [
      counts['door-snap'] ? `门贴边 ${counts['door-snap']}` : '',
      counts['room-unoverlap'] ? `微重叠 ${counts['room-unoverlap']}` : '',
      counts['route-clear'] ? `路线净空 ${counts['route-clear']}` : '',
    ].filter(Boolean);
    return parts.length ? `已自动修正：${parts.join(' · ')}` : `已修正 ${fixes.length} 处几何`;
  }

  function prepareImportInput(raw, { autoSnap = false } = {}) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { data: raw, fixes: [] };
    const geom = window.WorkbenchGeometry;
    const isPatch = Boolean(raw.patch || ['upsertRooms', 'upsertObjects', 'upsertEnemies', 'upsertDoors', 'upsertWindows', 'upsertRoutes', 'upsertStairs', 'removeIds'].some(k => k in raw));
    if (isPatch) {
      if (!state.data) return { error: '请先打开一张基础地图再应用局部 Patch' };
      return geom.applyAiPatch(state.data, raw, { autoSnap });
    }
    const hasRelative = (Array.isArray(raw.rooms) && raw.rooms.some(r => r && !r.points && r.size))
      || (Array.isArray(raw.doors) && raw.doors.some(d => d && !d.points && d.between))
      || (Array.isArray(raw.windows) && raw.windows.some(w => w && !w.points && (w.between || w.onEdge)));
    const expanded = hasRelative ? geom.expandRelativeLayout(raw) : raw;
    if (!autoSnap) return { data: expanded, fixes: [] };
    if (validate(expanded).errors.length) return { data: expanded, fixes: [] };
    return geom.snapAndClearGeometry(expanded);
  }

  function loadImportedData(data, extraMsg = '', preferredName = '') {
    const result = validate(data);
    if (result.errors.length) {
      toast(`导入失败：${result.errors[0].msg}${result.errors.length > 1 ? `（共 ${result.errors.length} 个错误）` : ''}`);
      return false;
    }
    const rawSlug = String(preferredName || data?.meta?.key || '')
      .replace(/\.json$/i, '')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    let key = rawSlug || `imported-${Date.now().toString(36)}`;
    if (maps[key]) key = `${key}-${Date.now().toString(36).slice(-4)}`;
    maps[key] = data;
    state.validation = result;
    if (desktop) desktop.saveLibraryItem({ key, type: 'inline', text: JSON.stringify(data) });
    loadMap(key, data);
    const hasCindyHost = typeof window.__workbenchHost?.flushMapSave === 'function';
    if (hasCindyHost) {
      toast(extraMsg ? `已载入地图「${key}」到画布，正在保存… · ${extraMsg}` : `已载入地图「${key}」到画布，正在保存…`);
    } else if (desktop) {
      toast(extraMsg ? `已导入地图「${key}」· ${extraMsg}` : `已导入地图「${key}」`);
    } else {
      toast(extraMsg ? `已载入地图「${key}」（仅当前会话，未连接宿主持久化）· ${extraMsg}` : `已载入地图「${key}」（仅当前会话，未连接宿主持久化）`);
    }
    window.dispatchEvent(new CustomEvent('workbench:map-mutated', { detail: { key, data, reason: 'import' } }));
    return true;
  }

  function parseDiskPayload(payload) {
    if (!payload || payload.canceled) return null;
    if (payload.error) { toast(payload.error); return null; }
    try {
      const data = JSON.parse(payload.text);
      const result = validate(data);
      if (result.errors.length) {
        toast(`导入失败：${result.errors[0].msg}${result.errors.length > 1 ? `（共 ${result.errors.length} 个错误）` : ''}`);
        return null;
      }
      return { data, result };
    } catch (error) {
      toast(`JSON 解析失败：${error.message}`);
      return null;
    }
  }

  function openDiskPayload(payload, { keyOverride = null, persist = true, silent = false } = {}) {
    const parsed = parseDiskPayload(payload);
    if (!parsed) return false;
    const { data, result } = parsed;
    const existing = [...state.desktopFiles.entries()]
      .find(([, item]) => item.filePath.toLowerCase() === payload.filePath.toLowerCase());
    const key = existing ? existing[0] : (keyOverride || `disk-${Date.now()}`);
    const initialData = existing ? existing[1].initialData : JSON.parse(JSON.stringify(data));
    state.desktopFiles.set(key, { filePath: payload.filePath, fileName: payload.fileName, initialData });
    maps[key] = data;
    state.validation = result;
    if (persist && desktop) desktop.saveLibraryItem({ key, type: 'file', filePath: payload.filePath });
    loadMap(key, data);
    if (!silent) toast(`已打开：${payload.fileName}`);
    return true;
  }

  function reloadActiveFromDisk(payload) {
    if (!payload || payload.error) { if (payload?.error) toast(payload.error); return; }
    const entry = state.desktopFiles.get(state.key);
    if (!entry || entry.filePath.toLowerCase() !== payload.filePath.toLowerCase()) {
      openDiskPayload(payload);
      return;
    }
    const parsed = parseDiskPayload(payload);
    if (!parsed) return;
    const { data, result } = parsed;
    const prevView = { ...state.view };
    const prevMode = state.mode;
    const prevPose = prevMode === '3d' ? view3d.pose() : null;
    const prevSelected = state.selected;
    invalidateGeometryCaches();
    maps[state.key] = data;
    state.data = data;
    state.guideEnabled = null;
    state.validation = result;
    setFloorSelection(state.floor);
    if (state.compare) state.compare.forKey = null;
    const nextIndex = indexData(data);
    state.selected = prevSelected && nextIndex.has(prevSelected) ? prevSelected : null;
    state.overrides = Object.fromEntries(Object.entries(state.overrides).filter(([id]) => nextIndex.has(id)));
    renderAllPanels();
    if (prevMode === '2d') {
      state.view = prevView;
      applyView();
    } else {
      render();
      if (prevPose) view3d.setPose(prevPose);
    }
    inspect(state.selected);
    syncOutline();
    syncDesktopActive();
    toast(`文件已更新，已自动重载（${payload.fileName}）`);
  }

  async function openDesktopFile() {
    if (!desktop) return;
    const payload = await desktop.openFileDialog();
    openDiskPayload(payload);
  }

  async function openDesktopFilePath(filePath, opts = {}) {
    if (!desktop || !filePath) return;
    const payload = await desktop.openFilePath(filePath);
    openDiskPayload(payload, opts);
  }

  function importFile(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        loadImportedData(JSON.parse(String(reader.result)), '', file?.name || '');
      } catch (error) {
        toast(`JSON 解析失败：${error.message}`);
      }
    };
    reader.readAsText(file);
  }

  async function exportSvg() {
    if (!state.data) return;
    const clone = $('map').cloneNode(true);
    clone.querySelectorAll('.wb-selection, #wbPaceCursor').forEach(element => element.remove());
    const b = boundsOf(state.data, state.floor);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', '1600');
    clone.setAttribute('height', '1000');
    clone.setAttribute('viewBox', `${state.view.x} ${state.view.y} ${state.view.w} ${state.view.h}`);
    const background = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    background.setAttribute('x', String(b.minX - 2));
    background.setAttribute('y', String(-b.maxZ - 2));
    background.setAttribute('width', String(b.maxX - b.minX + 4));
    background.setAttribute('height', String(b.maxZ - b.minZ + 4));
    background.setAttribute('fill', '#f8f5ea');   // --canvas of the light palette
    clone.insertBefore(background, clone.firstChild);
    await saveTextFile({
      title: '导出 SVG 平面图',
      defaultName: `${(state.data.meta?.title || 'map').replace(/[\\/:*?"<>|]/g, '-')}.svg`,
      filters: [{ name: 'SVG 矢量图', extensions: ['svg'] }],
      mime: 'image/svg+xml',
      content: new XMLSerializer().serializeToString(clone),
      okMessage: 'SVG 已导出',
    });
  }

  async function exportUePackage() {
    if (!state.data) return;
    const val = state.validation || window.WorkbenchValidate.validate(state.data);
    if (val.errors.length) {
      toast(`存在 ${val.errors.length} 处结构错误（${val.errors[0].msg}），请先修复后再导出 UE 构建包`);
      return;
    }
    const pkg = window.WorkbenchGeometry.buildUeWhiteboxSpec(state.data);
    const spatialWarns = (val.warnings || [])
      .filter(w => ['room-overlap', 'door-off-boundary', 'route-clearance'].includes(w.code))
      .map(w => ({ code: w.code, id: w.id || null, msg: w.msg }));
    pkg.preflight.spatialWarnings = spatialWarns;
    const notes = [];
    if (pkg.preflight.missingStairBottom.length) notes.push(`缺少楼梯 bottom：${pkg.preflight.missingStairBottom.join(', ')}`);
    if (spatialWarns.length) notes.push(`${spatialWarns.length} 处空间告警建议先点「一键吸附修正」`);
    const safeName = (state.data.meta?.title || state.key || 'map').replace(/[\\/:*?"<>|]/g, '-');
    const c = pkg.expectedCounts;
    const okMsg = `已导出 UE 构建包（墙 ${c.walls} · 门 ${c.doors} · 物件 ${c.objects}）${notes.length ? ` · 注意：${notes.join('；')}` : ''}`;
    await saveTextFile({
      title: '导出 UE5 白盒构建包',
      defaultName: `${safeName}-ue-whitebox.json`,
      filters: [{ name: 'UE Whitebox JSON', extensions: ['json'] }],
      mime: 'application/json',
      content: JSON.stringify(pkg, null, 2),
      okMessage: okMsg,
    });
  }

  async function exportUnityPackage() {
    if (!state.data) return;
    const val = state.validation || window.WorkbenchValidate.validate(state.data);
    if (val.errors.length) {
      toast(`存在 ${val.errors.length} 处结构错误（${val.errors[0].msg}），请先修复后再导出 Unity 白盒包`);
      return;
    }
    const pkg = window.WorkbenchGeometry.buildUnityWhiteboxSpec(state.data);
    const safeName = (state.data.meta?.title || state.key || 'map').replace(/[\\/:*?"<>|]/g, '-');
    const c = pkg.expectedCounts;
    const okMsg = `已导出 Unity 白盒包（墙 ${c.walls} · 门 ${c.doors} · 物件 ${c.objects} · Prefab 提示 ${pkg.prefabMappingHints.length} 类）`;
    await saveTextFile({
      title: '导出 Unity 白盒构建包',
      defaultName: `${safeName}-unity-whitebox.json`,
      filters: [{ name: 'Unity Whitebox JSON', extensions: ['json'] }],
      mime: 'application/json',
      content: JSON.stringify(pkg, null, 2),
      okMessage: okMsg,
    });
  }

  async function exportGlbModel() {
    if (!state.data || !window.MapGlbExporter) {
      toast('GLB 导出器未加载');
      return;
    }
    const val = state.validation || window.WorkbenchValidate.validate(state.data);
    if (val.errors.length) {
      toast(`存在 ${val.errors.length} 处结构错误（${val.errors[0].msg}），请先修复后再导出 3D 模型`);
      return;
    }
    const { bytes, stats } = window.MapGlbExporter.buildGlbFromMap(state.data);
    const safeName = (state.data.meta?.title || state.key || 'map').replace(/[\\/:*?"<>|]/g, '-');
    await saveBinaryFile({
      defaultName: `${safeName}-whitebox.glb`,
      mime: 'model/gltf-binary',
      bytes,
      okMessage: `已导出 3D 白盒模型 (.glb · ${(stats.totalBytes / 1024).toFixed(1)} KB · ${stats.meshes} 个分类网格)`,
    });
  }

  async function exportCurrentJson() {
    if (!state.data) return;
    const safeName = (state.data.meta?.title || state.key || 'map').replace(/[\\/:*?"<>|]/g, '-');
    await saveTextFile({
      title: '导出当前地图 JSON',
      defaultName: `${safeName}.json`,
      filters: [{ name: 'Level JSON', extensions: ['json'] }],
      mime: 'application/json',
      content: JSON.stringify(state.data, null, 2),
      okMessage: '当前地图 JSON 已导出',
    });
  }

  function setPacingOcclusion(enabled) {
    state.pacingOcclusion = Boolean(enabled);
    const btn = $('paceOcclusionBtn');
    if (btn) {
      btn.classList.toggle('active', state.pacingOcclusion);
      btn.setAttribute('aria-pressed', String(state.pacingOcclusion));
    }
    invalidateGeometryCaches();
    renderPacing();
    if (state.layers.heat) render();
    view3d?.sync();
  }

  function setPacingCollapsed(collapsed) {
    const panel = $('pacingPanel');
    const button = $('pacingToggle');
    panel.classList.toggle('collapsed', collapsed);
    button.textContent = collapsed ? '展开' : '收起';
    button.setAttribute('aria-expanded', String(!collapsed));
  }

  function bind() {
    $('pacingToggle').onclick = () => setPacingCollapsed(!$('pacingPanel').classList.contains('collapsed'));
    if (window.innerHeight < 860) setPacingCollapsed(true);
    $('fitBtn').onclick = () => { if (state.mode === '3d') return view3d.fit(); const from = { ...state.view }; fit(); glideFrom(from); };
    $('zoomIn').onclick = () => (state.mode === '3d' ? view3d.zoom(.8) : zoomAt(0.8, $('map').getBoundingClientRect().left + $('map').clientWidth / 2, $('map').getBoundingClientRect().top + $('map').clientHeight / 2));
    $('zoomOut').onclick = () => (state.mode === '3d' ? view3d.zoom(1.25) : zoomAt(1.25, $('map').getBoundingClientRect().left + $('map').clientWidth / 2, $('map').getBoundingClientRect().top + $('map').clientHeight / 2));
    $('view2dBtn').onclick = () => view3d.setMode('2d');
    $('styleSchemaBtn').onclick = () => setStyle('schema');
    $('stylePlanBtn').onclick = () => setStyle('plan');
    $('view3dBtn').onclick = () => {
      if (['measure', 'note'].includes(state.tool)) setTool(null, { silent: true });
      view3d.setMode('3d');
    };
    $('health').addEventListener('click', event => {
      const id = event.target.closest('[data-issue-id]')?.dataset.issueId;
      if (id) locate(id);
    });
    $('outline').addEventListener('click', event => {
      const item = event.target.closest('[data-outline-id]');
      if (!item) return;
      // A room row toggles its children only when clicked again while already selected.
      if (item.tagName === 'SUMMARY' && state.selected !== item.dataset.outlineId) {
        event.preventDefault();
        item.parentElement.open = true;
      }
      locate(item.dataset.outlineId);
    });
    $('pacingChart').addEventListener('pointermove', event => {
      if (event.target?.closest?.('.wb-pace-node-badge')) return;
      setPaceCursor(paceSampleAt(event.clientX, event.clientY));
    });
    $('pacingChart').addEventListener('pointerleave', () => {
      const pinned = state.pacePinnedNodeId && (state.pacing?.nodeMarkers || []).find(x => x.nodeId === state.pacePinnedNodeId);
      if (pinned) applyPaceNodeCursor(pinned); else setPaceCursor(null);
    });
    $('pacingChart').addEventListener('click', event => {
      const badge = event.target?.closest?.('.wb-pace-node-badge');
      if (badge?.dataset?.nodeId) { linkStoryNodeToPacing(badge.dataset.nodeId, { fromChart: true }); return; }
      state.pacePinnedNodeId = null;
      renderPacing();
      if (state.layers.heat && (state.heatWaveKey || 'follow') === 'follow') refreshHeatLayerNow();
      setPaceCursor(paceSampleAt(event.clientX, event.clientY));
      centerOnPace();
    });
    $('compareSelect').addEventListener('change', event => {
      const key = event.target.value;
      if (key === '__file') return;
      if (key === '__initial') {
        const initData = state.desktopFiles.get(state.key)?.initialData;
        if (initData) setCompare(initData, '__initial');
        return;
      }
      setCompare(key ? maps[key] : null, key || null);
    });
    $('compareFile').onchange = event => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          setCompare(JSON.parse(String(reader.result)), `file:${file.name}`);
          toast(`对比基准：${file.name}`);
        } catch (error) {
          toast(`JSON 解析失败：${error.message}`);
        }
      };
      reader.readAsText(file);
    };
    $('diffPanel').addEventListener('click', event => {
      const button = event.target.closest('[data-diff-id]');
      if (!button) return;
      if (button.dataset.diffKind === 'removed') showRemoved(button.dataset.diffId);
      else locate(button.dataset.diffId);
    });
    $('exitPanel').addEventListener('change', event => {
      const key = event.target.dataset.exit;
      if (!key) return;
      if (event.target.checked) state.exitOff.delete(key); else state.exitOff.add(key);
      render();
      renderExitPanel();
    });
    $('exitPanel').addEventListener('click', event => {
      const id = event.target.closest('[data-exit-locate]')?.dataset.exitLocate;
      if (id) locate(id);
    });
    $('map').addEventListener('pointermove', showDistanceTip);
    $('map').addEventListener('pointerleave', () => { $('mapTip').hidden = true; });
    $('outlineSearch').addEventListener('input', event => {
      state.outlineQuery = event.target.value;
      renderOutline();
    });
    $('outlineSearch').addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        event.target.value = '';
        state.outlineQuery = '';
        renderOutline();
      }
      if (event.key === 'Enter') $('outline').querySelector('[data-outline-id]')?.click();
    });
    $('clearBtn').onclick = event => {
      event.preventDefault();
      event.stopPropagation();
      select(null);
    };
    const exportList = $('exportList');
    const closeExport = () => { exportList.hidden = true; $('exportMenuBtn').setAttribute('aria-expanded', 'false'); };
    $('exportMenuBtn').onclick = event => {
      event.stopPropagation();
      exportList.hidden = !exportList.hidden;
      $('exportMenuBtn').setAttribute('aria-expanded', String(!exportList.hidden));
    };
    // Capture phase: the map stops its own clicks from bubbling.
    document.addEventListener('pointerdown', event => { if (!event.target.closest('#exportMenu')) closeExport(); }, true);
    document.addEventListener('keydown', event => { if (event.key === 'Escape') closeExport(); });
    $('exportUeBtn').onclick = () => { closeExport(); exportUePackage(); };
    if ($('exportUnityBtn')) $('exportUnityBtn').onclick = () => { closeExport(); exportUnityPackage(); };
    if ($('exportGlbBtn')) $('exportGlbBtn').onclick = () => { closeExport(); exportGlbModel(); };
    if ($('exportJsonBtn')) $('exportJsonBtn').onclick = () => { closeExport(); exportCurrentJson(); };
    $('exportBtn').onclick = () => { closeExport(); exportSvg(); };
    if ($('paceOcclusionBtn')) $('paceOcclusionBtn').onclick = () => setPacingOcclusion(!state.pacingOcclusion);
    if ($('paceModeBtn')) $('paceModeBtn').onclick = () => setPaceViewMode(state.paceViewMode === 'beats' ? 'time' : 'beats');
    $('compareBtn').onclick = () => toggleComparePop();
    if (desktop) {
      $('fileInput').closest('label')?.addEventListener('click', event => {
        event.preventDefault();
        openDesktopFile();
      });
    }
    $('fileInput').onchange = event => { if (event.target.files?.[0]) importFile(event.target.files[0]); event.target.value = ''; };
    $('pasteBtn').onclick = () => {
      try {
        const raw = JSON.parse($('pasteInput').value);
        const autoSnap = $('autoSnapChk')?.checked ?? false;
        const prepared = prepareImportInput(raw, { autoSnap });
        if (prepared.error) { toast(prepared.error); return; }
        const msg = summarizeFixes(prepared.fixes);
        if (loadImportedData(prepared.data, msg)) $('pasteInput').value = '';
      } catch (error) {
        toast(`JSON 解析失败：${error.message}`);
      }
    };
    window.addEventListener('resize', () => { if (state.data) render(); });
    const svg = $('map');
    svg.addEventListener('wheel', event => {
      event.preventDefault();
      zoomAt(event.deltaY > 0 ? 1.12 : 0.89, event.clientX, event.clientY);
    }, { passive: false });
    svg.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      try { svg.setPointerCapture(event.pointerId); } catch {}
      const terrVtxEl = state.tool === 'edit' ? event.target.closest('[data-terrain-vtx]') : null;
      const terrMidEl = state.tool === 'edit' && !terrVtxEl ? event.target.closest('[data-terrain-mid]') : null;
      const resizeEl = state.tool === 'edit' && !terrVtxEl && !terrMidEl ? event.target.closest('[data-resize-corner]') : null;
      const npcBwEl = state.tool === 'edit' ? event.target.closest('[data-npc-bw-enemy]') : null;
      const patrolEl = state.tool === 'edit' && !terrVtxEl && !terrMidEl && !resizeEl && !npcBwEl ? event.target.closest('[data-patrol-enemy]') : null;
      const handleEl = state.tool === 'edit' && !terrVtxEl && !terrMidEl && !resizeEl && !patrolEl ? event.target.closest('[data-edit-route]') : null;
      const targetId = event.target.closest('[data-id]')?.dataset.id || null;
      let editOp = null;
      if (state.tool === 'edit' && state.data) {
        const startPt = planPoint(event);
        if (npcBwEl) {
          const bid = npcBwEl.dataset.npcBwEnemy;
          const bidx = Number(npcBwEl.dataset.npcBwIdx);
          const bEnemy = (state.data.enemies || []).find(e => e.id === bid);
          if (bEnemy) {
            const behPts = (window.WorkbenchGeometry?.resolveNpcBehavior ? window.WorkbenchGeometry.resolveNpcBehavior(bEnemy, state.data)?.points : null) || [];
            const initRp = Array.isArray(bEnemy.behavior?.routePoints) && bEnemy.behavior.routePoints.length ? bEnemy.behavior.routePoints.map(p => Array.isArray(p) ? [...p] : { ...p }) : behPts.map(p => [p.x, p.z]);
            if (bEnemy.behavior) { bEnemy.behavior.routePoints = initRp; if (!bEnemy.behavior.mode) bEnemy.behavior.mode = 'lead'; }
            editOp = { kind: 'npc-bw-pt', entity: bEnemy, idx: bidx, origPt: [initRp[bidx][0], initRp[bidx][1]], startPt, snapshotTaken: false };
          }
        } else if (state.terrainBrush?.mode && state.selected) {
          const rec = findRawEntity(state.selected);
          if (rec && rec.type === 'terrain') {
            pushUndoSnapshot();
            const applyBrush = pt => {
              const T = window.WorkbenchTerrain;
              if (!T) return;
              const mode = state.terrainBrush.mode;
              const radius = Number(state.terrainBrush.radius) || 3.5;
              if (mode === 'add' || mode === 'erase') {
                T.brushModifySurface(rec.entity, { x: pt[0], z: pt[1], radius, mode });
              } else if (mode === 'raise' || mode === 'lower') {
                T.applyTerrainEdit(state.data, { type: 'sculpt_elevation', id: rec.entity.id, at: [pt[0], pt[1]], radius, delta: mode === 'raise' ? 0.45 : -0.45 });
              }
              if (Array.isArray(rec.entity.points)) ensureBoundsInclude(rec.entity.points);
            };
            applyBrush(startPt);
            render();
            editOp = { kind: 'terrain-brush', entity: rec.entity, applyBrush, lastPt: startPt, startPt, snapshotTaken: true };
          }
        } else if (terrVtxEl) {
          const tid = terrVtxEl.dataset.terrainVtx;
          const vIdx = Number(terrVtxEl.dataset.vtxIdx);
          const rec = findRawEntity(tid);
          if (rec && rec.type === 'terrain' && Array.isArray(rec.entity.points) && rec.entity.points[vIdx]) {
            if (event.shiftKey && rec.entity.points.length > 3) {
              pushUndoSnapshot();
              window.WorkbenchTerrain.applyTerrainEdit(state.data, { type: 'delete_vertex', id: rec.entity.id, vertexIndex: vIdx });
              commitMapMutation('edit-terrain');
              toast('已删除地形顶点（Ctrl+Z 可撤销）');
              return;
            }
            editOp = { kind: 'terrain-vtx', entity: rec.entity, idx: vIdx, origPt: [...rec.entity.points[vIdx]], startPt, snapshotTaken: false };
          }
        } else if (terrMidEl) {
          const tid = terrMidEl.dataset.terrainMid;
          const eIdx = Number(terrMidEl.dataset.edgeIdx);
          const rec = findRawEntity(tid);
          if (rec && rec.type === 'terrain' && Array.isArray(rec.entity.points) && rec.entity.points.length >= 3) {
            const pts = rec.entity.points;
            const a = pts[eIdx], b = pts[(eIdx + 1) % pts.length];
            const mid = [Number(((a[0] + b[0]) * 0.5).toFixed(2)), Number(((a[1] + b[1]) * 0.5).toFixed(2))];
            pushUndoSnapshot();
            window.WorkbenchTerrain.applyTerrainEdit(state.data, { type: 'insert_vertex', id: tid, edgeIndex: eIdx, point: mid });
            render();
            editOp = { kind: 'terrain-vtx', entity: rec.entity, idx: eIdx + 1, origPt: [...pts[eIdx + 1]], startPt, snapshotTaken: true };
          }
        } else if (patrolEl) {
          const eid = patrolEl.dataset.patrolEnemy;
          const enemy = (state.data.enemies || []).find(e => e.id === eid);
          const curPatrol = enemy && window.WorkbenchGeometry?.resolveEnemyPatrol ? window.WorkbenchGeometry.resolveEnemyPatrol(enemy, state.data) : null;
          if (enemy && curPatrol?.point) {
            editOp = { kind: 'patrol-pt', entity: enemy, origPt: [...curPatrol.point], startPt, snapshotTaken: false };
          }
        } else if (resizeEl) {
          const rid = resizeEl.dataset.resizeId;
          const corner = resizeEl.dataset.resizeCorner;
          const rec = findRawEntity(rid);
          const origBox = rec && isAxisRect(rec.entity.points);
          if (rec && origBox) {
            const activeSt = rec.type === 'object' && Array.isArray(rec.entity.states) && rec.entity.states.length
              ? rec.entity.states.find(s => s.id === (state.overrides[rec.entity.id] ?? rec.entity.initialState ?? rec.entity.states[0].id))
              : null;
            editOp = {
              kind: 'resize',
              entityType: rec.type,
              entity: rec.entity,
              corner,
              origBox,
              activeSt,
              startPt,
              snapshotTaken: false,
            };
          }
        } else if (handleEl) {
          const routeId = handleEl.dataset.editRoute;
          const idx = Number(handleEl.dataset.editIdx);
          const route = (state.data.routes || []).find(r => r.id === routeId);
          if (route && Array.isArray(route.points) && route.points[idx]) {
            editOp = { kind: 'route-pt', route, idx, origPt: [...route.points[idx]], startPt, snapshotTaken: false };
          }
        } else if (targetId) {
          const rawEnemy = (state.data.enemies || []).find(e => e.id === targetId);
          const rawObject = !rawEnemy && (state.data.objects || []).find(o => o.id === targetId);
          const rawDoor = !rawEnemy && !rawObject && ((state.data.doors || []).find(d => d.id === targetId) || (state.data.windows || []).find(w => w.id === targetId));
          const rawIsWindow = Boolean(rawDoor && (state.data.windows || []).includes(rawDoor));
          const rawStairs = !rawEnemy && !rawObject && !rawDoor && (state.data.stairs || []).find(s => s.id === targetId);
          const rawWater = !rawEnemy && !rawObject && !rawDoor && !rawStairs && (state.data.water || []).find(w => w.id === targetId);
          const rawRoom = !rawEnemy && !rawObject && !rawDoor && !rawStairs && !rawWater && (state.data.rooms || []).find(r => r.id === targetId);
          const rawTerrain = !rawEnemy && !rawObject && !rawDoor && !rawStairs && !rawWater && !rawRoom && (state.data.terrain?.surfaces || []).find(s => s.id === targetId);
          const entity = rawEnemy || rawObject || rawDoor || rawStairs || rawWater || rawRoom || rawTerrain || null;
          const kind = rawEnemy ? 'enemy' : rawObject ? 'object' : rawDoor ? (rawIsWindow ? 'window' : 'door') : rawStairs ? 'stairs' : rawWater ? 'water' : rawRoom ? 'room' : rawTerrain ? 'terrain' : null;
          if (entity && kind) {
            const origPoints = entity.points ? entity.points.map(p => [...p]) : null;
            const origSnapshot = kind === 'terrain' ? JSON.parse(JSON.stringify(entity)) : null;
            const activeSt = kind === 'object' && Array.isArray(entity.states) && entity.states.length
              ? entity.states.find(s => s.id === (state.overrides[entity.id] ?? entity.initialState ?? entity.states[0].id))
              : null;
            const childEnemies = kind === 'room'
              ? (state.data.enemies || []).filter(e => e.roomId === entity.id && Array.isArray(e.center)).map(e => ({ enemy: e, origCenter: [...e.center] }))
              : (kind === 'terrain'
                ? (state.data.enemies || []).filter(e => e.surfaceId === entity.id && Array.isArray(e.center)).map(e => ({ enemy: e, origCenter: [...e.center] }))
                : null);
            editOp = {
              kind,
              entity,
              origSnapshot,
              activeSt,
              childEnemies,
              origCenter: entity.center ? [...entity.center] : null,
              origPoints,
              origStPoints: activeSt?.points ? activeSt.points.map(p => [...p]) : null,
              startPt,
              snapshotTaken: false,
            };
          }
        }
      }
      state.drag = { x: event.clientX, y: event.clientY, ox: state.view.x, oy: state.view.y, moved: false, target: targetId, editOp };
      svg.classList.add('dragging');
    });
    svg.addEventListener('pointermove', event => {
      if (!state.drag) return;
      const dx = event.clientX - state.drag.x;
      const dy = event.clientY - state.drag.y;
      if (Math.hypot(dx, dy) > 4) state.drag.moved = true;
      if (state.drag.moved) {
        const op = state.drag.editOp;
        if (op) {
          if (!op.snapshotTaken) {
            pushUndoSnapshot();
            op.snapshotTaken = true;
          }
          const curPt = planPoint(event);
          const free = event.shiftKey;
          const dpx = snapCoord(curPt[0] - op.startPt[0], free);
          const dpy = snapCoord(curPt[1] - op.startPt[1], free);
          if (op.kind === 'resize') {
            const minSize = op.entityType === 'room' ? 2.0 : 0.5;
            const step = free ? 0.05 : 0.5;
            let { minX, maxX, minZ, maxZ } = op.origBox;
            const nx = snapGrid(curPt[0], free, step);
            const nz = snapGrid(curPt[1], free, step);
            if (op.corner.includes('w')) minX = Math.min(maxX - minSize, nx);
            if (op.corner.includes('e')) maxX = Math.max(minX + minSize, nx);
            if (op.corner.includes('s')) minZ = Math.min(maxZ - minSize, nz);
            if (op.corner.includes('n')) maxZ = Math.max(minZ + minSize, nz);
            const pts = rectPoints(minX, minZ, maxX, maxZ);
            op.entity.points = pts;
            if (op.activeSt && Array.isArray(op.activeSt.points)) op.activeSt.points = pts.map(p => [...p]);
            if (op.entity?.movable?.enabled) syncMovableCrateHomeFromPoints(op.entity);
            ensureBoundsInclude(pts);
          } else if (op.kind === 'npc-bw-pt' && op.origPt && Array.isArray(op.entity.behavior?.routePoints) && op.entity.behavior.routePoints[op.idx]) {
            const nx = snapCoord(op.origPt[0] + dpx, free);
            const nz = snapCoord(op.origPt[1] + dpy, free);
            op.entity.behavior.routePoints[op.idx] = [nx, nz];
            ensureBoundsInclude([[nx, nz]]);
          } else if (op.kind === 'patrol-pt' && op.origPt) {
            const nx = snapCoord(op.origPt[0] + dpx, free);
            const nz = snapCoord(op.origPt[1] + dpy, free);
            op.entity.patrolPoint = [nx, nz];
            const hitRm = findRoomAtPoint([nx, nz], op.entity.patrolFloorId || op.entity.floorId);
            if (hitRm) {
              op.entity.patrolRoomId = hitRm.id;
              op.entity.patrolFloorId = hitRm.floorId;
            }
            ensureBoundsInclude([[nx, nz]]);
          } else if (op.kind === 'enemy' && op.origCenter) {
            const nextCenter = [snapCoord(op.origCenter[0] + dpx, free), snapCoord(op.origCenter[1] + dpy, free)];
            op.entity.center = nextCenter;
            const nextRoom = findRoomAtPoint(nextCenter, op.entity.floorId);
            if (nextRoom) op.entity.roomId = nextRoom.id;
            ensureBoundsInclude([nextCenter]);
          } else if ((op.kind === 'object' || op.kind === 'stairs' || op.kind === 'water' || op.kind === 'room') && op.origPoints) {
            const shifted = op.origPoints.map(p => [Number((p[0] + dpx).toFixed(2)), Number((p[1] + dpy).toFixed(2))]);
            op.entity.points = shifted;
            if (op.activeSt && op.origStPoints) {
              op.activeSt.points = op.origStPoints.map(p => [Number((p[0] + dpx).toFixed(2)), Number((p[1] + dpy).toFixed(2))]);
            }
            if (op.entity?.movable?.enabled) syncMovableCrateHomeFromPoints(op.entity);
            if (op.childEnemies) {
              for (const item of op.childEnemies) {
                item.enemy.center = [Number((item.origCenter[0] + dpx).toFixed(2)), Number((item.origCenter[1] + dpy).toFixed(2))];
              }
            }
            ensureBoundsInclude(shifted);
          } else if ((op.kind === 'door' || op.kind === 'window') && op.origPoints) {
            // Doors and windows slide along room edges through the same wall-opening projection.
            const projected = projectDoorToRoomEdge(op.entity, curPt, state.data);
            if (projected) {
              op.entity.points = projected;
              ensureBoundsInclude(projected);
            }
          } else if (op.kind === 'terrain-brush' && op.applyBrush) {
            if (Math.hypot(curPt[0] - op.lastPt[0], curPt[1] - op.lastPt[1]) >= 0.6) {
              op.applyBrush(curPt);
              op.lastPt = curPt;
            }
          } else if (op.kind === 'terrain-vtx' && op.origPt) {
            const nextPt = [snapCoord(op.origPt[0] + dpx, free), snapCoord(op.origPt[1] + dpy, free)];
            if (op.origPt.length >= 3 && Number.isFinite(op.origPt[2])) nextPt.push(op.origPt[2]);
            window.WorkbenchTerrain.applyTerrainEdit(state.data, { type: 'move_vertex', id: op.entity.id, vertexIndex: op.idx, point: nextPt });
            ensureBoundsInclude([nextPt]);
          } else if (op.kind === 'terrain' && op.origSnapshot) {
            const copy = JSON.parse(JSON.stringify(op.origSnapshot));
            window.WorkbenchTerrain?.transformSurface?.(copy, { dx: dpx, dz: dpy });
            Object.assign(op.entity, copy);
            if (op.childEnemies) {
              for (const item of op.childEnemies) {
                item.enemy.center = [Number((item.origCenter[0] + dpx).toFixed(2)), Number((item.origCenter[1] + dpy).toFixed(2))];
              }
            }
            if (Array.isArray(op.entity.points)) ensureBoundsInclude(op.entity.points);
          } else if (op.kind === 'route-pt') {
            const nextPt = [snapCoord(op.origPt[0] + dpx, free), snapCoord(op.origPt[1] + dpy, free)];
            if (op.origPt.length >= 3 && Number.isFinite(op.origPt[2])) nextPt.push(op.origPt[2]);
            op.route.points[op.idx] = nextPt;
            ensureBoundsInclude([nextPt]);
          }
          render();
          return;
        }
        state.view.x = state.drag.ox - dx / Math.max(1, svg.clientWidth) * state.view.w;
        state.view.y = state.drag.oy - dy / Math.max(1, svg.clientHeight) * state.view.h;
        svg.setAttribute('viewBox', `${state.view.x} ${state.view.y} ${state.view.w} ${state.view.h}`);
      }
    });
    svg.addEventListener('pointerup', event => {
      if (state.drag?.editOp?.snapshotTaken) {
        const k = state.drag.editOp.kind;
        commitMapMutation(k === 'resize' ? 'edit-resize' : (k.startsWith('terrain') ? 'edit-terrain' : 'edit-drag'));
      } else if (state.drag && !state.drag.moved) {
        if (state.tool === 'place' && state.placeKind) {
          const created = placeEntityAt(state.placeKind, planPoint(event));
          if (created && !event.shiftKey) setTool('edit', { silent: true });
        } else if (state.tool === 'npc-route-add') {
          handleNpcRouteAddClick(planPoint(event));
        } else if (state.tool === 'patrol-pick') {
          handlePatrolPickClick(planPoint(event));
        } else if (state.tool === 'link') {
          handleLinkClick(state.drag.target);
        } else if (state.tool === 'measure') {
          measureClick(event);
        } else if (state.tool === 'note') {
          noteClick(event, state.drag.target);
        } else {
          select(state.drag.target);
        }
      }
      state.drag = null;
      svg.classList.remove('dragging');
    });
    svg.addEventListener('pointercancel', () => { state.drag = null; svg.classList.remove('dragging'); });
    svg.addEventListener('contextmenu', event => {
      if (state.tool === 'npc-route-add') { event.preventDefault(); setTool('edit', { silent: true }); toast('已结束路线点选追加'); return; }
      const terrVtxEl = state.tool === 'edit' ? event.target.closest('[data-terrain-vtx]') : null;
      if (!terrVtxEl) return;
      event.preventDefault();
      const rec = findRawEntity(terrVtxEl.dataset.terrainVtx);
      const vIdx = Number(terrVtxEl.dataset.vtxIdx);
      if (rec && rec.type === 'terrain' && Array.isArray(rec.entity.points) && rec.entity.points.length > 3 && rec.entity.points[vIdx]) {
        pushUndoSnapshot();
        window.WorkbenchTerrain.applyTerrainEdit(state.data, { type: 'delete_vertex', id: rec.entity.id, vertexIndex: vIdx });
        commitMapMutation('edit-terrain');
        toast('已删除地形顶点（Ctrl+Z 可撤销）');
      }
    });
    svg.addEventListener('pointermove', event => {
      if (state.tool === 'edit' && state.terrainBrush?.mode && !state.drag?.moved) {
        state.terrainBrush.hover = planPoint(event);
        paintTools();
        return;
      }
      if (state.tool !== 'measure' || state.measure.done || !state.measure.points.length || state.drag?.moved) return;
      state.measure.hover = planPoint(event);
      paintTools();
    });
    svg.addEventListener('dblclick', event => {
      if (state.tool !== 'measure') return;
      event.preventDefault();
      // The double click already added its second point; drop the duplicate.
      const pts = state.measure.points;
      if (pts.length > 2 && Math.hypot(pts.at(-1)[0] - pts.at(-2)[0], pts.at(-1)[1] - pts.at(-2)[1]) < labelSize() * .3) pts.pop();
      finishMeasure();
    });
    if ($('editBtn')) $('editBtn').onclick = () => setTool('edit');
    if ($('linkBtn')) $('linkBtn').onclick = () => setLinkMode();
    if ($('undoBtn')) $('undoBtn').onclick = () => undoEdit();
    $('measureBtn').onclick = () => setTool('measure');
    $('noteBtn').onclick = () => setTool('note');
    $('statsBtn').onclick = () => toggleStats();
    $('noteSave').onclick = saveNote;
    $('noteCancel').onclick = closeNoteEditor;
    $('noteText').addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); saveNote(); }
      if (event.key === 'Escape') { event.preventDefault(); closeNoteEditor(); }
    });
    $('notesList').addEventListener('click', event => {
      const remove = event.target.closest('[data-note-remove]');
      if (remove) {
        event.stopPropagation();
        const list = sessionNotes();
        list.splice(list.findIndex(note => note.id === remove.dataset.noteRemove), 1);
        saveNotes();
        return;
      }
      const item = event.target.closest('[data-note-id]');
      if (item) showNote(item.dataset.noteId);
    });
    $('notesExport').onclick = exportNotes;
    $('notesCopy').onclick = copyNotes;
    $('notesClear').onclick = () => {
      if (!sessionNotes().length || !window.confirm(`清空这张图的 ${sessionNotes().length} 条批注？`)) return;
      sessionNotes().length = 0;
      saveNotes();
    };
    $('statsPanel').addEventListener('click', event => {
      if (event.target === $('statsPanel') || event.target.closest('[data-close-modal]')) toggleStats(false);
      const sort = event.target.closest('[data-sort]')?.dataset.sort;
      if (sort) {
        state.statsSort = { key: sort, dir: state.statsSort.key === sort ? -state.statsSort.dir : (sort === 'name' || sort === 'floor' ? 1 : -1) };
        renderStats();
        return;
      }
      const row = event.target.closest('[data-room]');
      if (row) { toggleStats(false); locate(row.dataset.room); }
    });
    svg.addEventListener('keydown', event => {
      const step = state.view.w * .06;
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
        event.preventDefault();
        if (event.key === 'ArrowLeft') state.view.x -= step;
        if (event.key === 'ArrowRight') state.view.x += step;
        if (event.key === 'ArrowUp') state.view.y -= step;
        if (event.key === 'ArrowDown') state.view.y += step;
        applyView();
      }
      if (event.key === 'Escape') select(null);
    });
  }


  function renderDesktopRecent() {
    const select = $('desktopRecentSelect');
    if (!select) return;
    const items = state.desktopRecent || [];
    select.innerHTML = `<option value="">${items.length ? `最近打开（${items.length}）` : '暂无最近打开'}</option>`
      + items.map(item => `<option value="${esc(item.filePath)}" title="${esc(item.filePath)}">${esc(item.fileName)}</option>`).join('');
    select.value = '';
  }

  function initDesktop() {
    if (!desktop) return;
    // Desktop file actions sit in the map panel, just above the paste box.
    const anchor = document.querySelector('details.wb-paste');
    if (anchor) {
      const sampleKeys = Object.keys(builtinMaps);
      const sampleSelectHtml = sampleKeys.length
        ? `<select id="desktopSampleSelect" aria-label="打开内置示例"><option value="">打开内置示例…</option>${sampleKeys.map(key => `<option value="${esc(key)}">${esc(builtinMaps[key]?.meta?.title || key)}</option>`).join('')}</select>`
        : '';
      anchor.insertAdjacentHTML('beforebegin', `
        <div id="desktopBar" class="wb-desktop-bar">
          <div class="wb-desktop-actions">
            <button type="button" id="desktopOpenBtn" title="打开本地地图 JSON（Ctrl+O，支持修改热重载）">打开 JSON</button>
            <button type="button" id="desktopRevealBtn" title="在资源管理器中定位当前地图源文件">定位文件</button>
            <button type="button" id="desktopEditBtn" title="用系统默认编辑器打开当前地图 JSON">编辑</button>
            <button type="button" id="desktopClearBtn" title="清空当前地图列表（不删除原文件）">清空</button>
          </div>
          <select id="desktopRecentSelect" aria-label="最近打开的地图"></select>
          ${sampleSelectHtml}
        </div>
      `);
      $('desktopOpenBtn').onclick = openDesktopFile;
      $('desktopRevealBtn').onclick = async () => {
        const ok = await desktop.revealFile({ key: state.key, filePath: state.desktopFiles.get(state.key)?.filePath });
        if (!ok) toast('当前地图没有对应的本地文件');
      };
      $('desktopEditBtn').onclick = async () => {
        const res = await desktop.openInEditor({ key: state.key, filePath: state.desktopFiles.get(state.key)?.filePath });
        if (!res?.ok) toast(res?.error || '无法打开编辑器');
      };
      $('desktopClearBtn').onclick = clearDesktopMaps;
      $('desktopRecentSelect').onchange = event => {
        const filePath = event.target.value;
        event.target.value = '';
        if (filePath) openDesktopFilePath(filePath);
      };
      if ($('desktopSampleSelect')) {
        $('desktopSampleSelect').onchange = event => {
          const key = event.target.value;
          event.target.value = '';
          if (!key || !builtinMaps[key]) return;
          const copy = JSON.parse(JSON.stringify(builtinMaps[key]));
          state.desktopFiles.delete(key);
          maps[key] = copy;
          desktop.saveLibraryItem({ key, type: 'inline', text: JSON.stringify(copy) });
          loadMap(key);
          toast(`已打开示例：${copy.meta?.title || key}`);
        };
      }
    }
    desktop.onOpenFile(payload => openDiskPayload(payload));
    desktop.onFileUpdated(payload => reloadActiveFromDisk(payload));
    desktop.onWatchChanged(enabled => {
      state.desktopWatch = Boolean(enabled);
      renderMapHead();
      toast(state.desktopWatch ? '已开启文件监听热重载' : '已暂停文件监听');
    });
    desktop.onRecentChanged(list => {
      state.desktopRecent = Array.isArray(list) ? list : [];
      renderDesktopRecent();
    });
    desktop.onCommand(async (command, arg) => {
      if (command === 'open') openDesktopFile();
      else if (command === 'open-builtin' && arg && builtinMaps[arg]) {
        maps[arg] = builtinMaps[arg];
        loadMap(arg, builtinMaps[arg]);
        toast(`已打开内置示例：${builtinMaps[arg].meta?.title || arg}`);
      }
      else if (command === 'clear-library') clearDesktopMaps();
      else if (command === 'reload-watched') reloadActiveFromDisk(await desktop.reloadWatched());
      else if (command === 'export-svg') exportSvg();
      else if (command === 'export-notes') exportNotes();
      else if (command === 'rebuild-builtins') {
        const res = await desktop.rebuildBuiltins();
        if (res?.ok) {
          toast('内置地图已重建，正在刷新…');
          setTimeout(() => location.reload(), 250);
        } else {
          toast(`重建失败：${res?.error || '未知错误'}`);
        }
      }
      else if (command === 'toggle-mode') view3d.setMode(state.mode === '3d' ? '2d' : '3d');
      else if (command === 'toggle-style') setStyle(state.style === 'plan' ? 'schema' : 'plan');
      else if (command === 'toggle-left') togglePanel('left');
      else if (command === 'toggle-right') togglePanel('right');
      else if (command === 'toggle-theme') $('themeBtn').click();
      else if (command === 'tool-measure') setTool('measure');
      else if (command === 'tool-note') setTool('note');
      else if (command === 'tool-stats') toggleStats();
      else if (command === 'reset-states') resetStates();
      else if (command === 'help') toggleHelp();
    });
    clearActiveMap();
    desktop.initState().then(async info => {
      if (!info) return;
      state.desktopWatch = Boolean(info.watchEnabled);
      state.desktopRecent = Array.isArray(info.recentFiles) ? info.recentFiles : [];
      renderDesktopRecent();
      for (const item of info.libraryItems || []) {
        try {
          const data = JSON.parse(item.text);
          if (validate(data).errors.length) continue;
          maps[item.key] = data;
          if (item.type === 'file' && item.filePath) {
            state.desktopFiles.set(item.key, {
              filePath: item.filePath,
              fileName: item.fileName,
              initialData: JSON.parse(JSON.stringify(data)),
            });
          }
        } catch {
          /* skip invalid saved item */
        }
      }
      const sampleKeys = Object.keys(builtinMaps);
      if (info.preloadBuiltinSamples && !Object.keys(maps).length && !info.initialFile && sampleKeys.length) {
        for (const skey of sampleKeys) {
          maps[skey] = JSON.parse(JSON.stringify(builtinMaps[skey]));
        }
        for (const skey of sampleKeys.slice().reverse()) {
          await desktop.saveLibraryItem({ key: skey, type: 'inline', text: JSON.stringify(maps[skey]) });
        }
      }
      renderMapList();
      renderCompareSelect();
      if ($('desktopClearBtn')) $('desktopClearBtn').disabled = !Object.keys(maps).length;
      if (info.initialFile) {
        openDiskPayload(info.initialFile);
      } else {
        const targetKey = info.activeKey && maps[info.activeKey] ? info.activeKey : Object.keys(maps)[0];
        if (targetKey) {
          const diskEntry = state.desktopFiles.get(targetKey);
          if (diskEntry) openDesktopFilePath(diskEntry.filePath, { silent: true });
          else loadMap(targetKey);
        } else {
          clearActiveMap();
        }
      }
    });
  }

  function initSegmentedPills() {
    const bars = [...document.querySelectorAll('.wb-mode, .wb-floors')];
    const syncBar = bar => {
      let thumb = bar.querySelector(':scope > .wb-pill-thumb');
      const actives = [...bar.querySelectorAll('button.active')];
      const active = actives[0] || null;
      bar.classList.toggle('is-multi', actives.length > 1);
      if (!active || !active.offsetWidth || actives.length > 1) {
        if (thumb) thumb.style.opacity = '0';
        if (!active) delete bar.dataset.pillReady;
        return;
      }
      const isFresh = !thumb || bar.dataset.pillReady !== '1';
      if (!thumb) {
        thumb = document.createElement('span');
        thumb.className = 'wb-pill-thumb';
        thumb.setAttribute('aria-hidden', 'true');
        bar.prepend(thumb);
      }
      if (isFresh) bar.classList.add('wb-pill-instant');
      thumb.style.width = `${active.offsetWidth}px`;
      thumb.style.height = `${active.offsetHeight}px`;
      thumb.style.transform = `translate3d(${active.offsetLeft}px, ${active.offsetTop}px, 0)`;
      thumb.style.opacity = '1';
      if (isFresh) {
        void thumb.offsetWidth;
        bar.dataset.pillReady = '1';
        bar.classList.remove('wb-pill-instant');
      }
    };
    const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(entries => {
      for (const entry of entries) syncBar(entry.target);
    }) : null;
    for (const bar of bars) {
      let raf = 0;
      const schedule = () => {
        if (raf) return;
        raf = requestAnimationFrame(() => { raf = 0; syncBar(bar); });
      };
      new MutationObserver(mutations => {
        const onlyThumb = mutations.every(m => m.type === 'childList' && [...m.addedNodes, ...m.removedNodes].every(n => n.classList?.contains('wb-pill-thumb')));
        if (!onlyThumb) syncBar(bar);
      }).observe(bar, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
      resizeObserver?.observe(bar);
      document.fonts?.ready?.then?.(schedule);
      syncBar(bar);
    }
  }

  function init() {
    if (!desktop && !Object.keys(maps).length) {
      toast('没有示例地图');
      return;
    }
    let indexedMap, indexedRevision, entities3d;
    view3d = window.WorkbenchView3D({
      state, $, toast, select, applyView, renderMapMeta,
      boundsOf, bboxOf, centerOf, areaOf, pointInPoly, floorMatches, visibleRouteSections, heatField, exitField,
      isAllFloors, selectedFloorIds, floorSelected, setFloorSelection, toggleFloorSelection,
      placeEntityAt, handleLinkClick, handlePatrolPickClick, findRawEntity,
      pushUndoSnapshot, commitMapMutation, projectDoorToRoomEdge, findRoomAtPoint,
      snapCoord, syncMovableCrateHomeFromPoints, ensureBoundsInclude, activeEditFloorId, setTool,
      exitKey: () => `${state.revision}|${[...state.exitOff].sort().join(',')}`,
      overrides: () => state.overrides,
      questGuide: () => state.guideEnabled ?? (state.data?.meta?.questGuide !== false && state.data?.meta?.questGuide?.enabled !== false),
      setQuestGuide: value => { state.guideEnabled = value; },
      setObjectState,
      resetStates,
      refreshStates,
      theme: () => document.documentElement.dataset.theme || 'light',
      entityById: id => {
        if (!state.data) return null;
        if (indexedMap !== state.data || indexedRevision !== state.revision) {
          indexedMap = state.data;
          indexedRevision = state.revision;
          entities3d = indexData(state.data);
        }
        return entities3d.get(id);
      },
    });
    setTheme(stored.get('wb-theme-pick') === 'dark' ? 'dark' : 'light');
    if (stored.get('wb-hide-left')) togglePanel('left', true);
    if (stored.get('wb-hide-right')) togglePanel('right', true);
    renderMapList();
    renderLayers();
    $('layerList').insertAdjacentHTML('afterend', '<button id="resetStatesBtn" type="button" class="wb-reset-states" hidden>复位机关状态</button>');
    $('resetStatesBtn').onclick = resetStates;
    $('inspector').addEventListener('click', event => {
      const target = event.target.closest('[data-jump]');
      if (target) locate(target.dataset.jump);
      const choice = event.target.closest('[data-set-state]');
      if (choice) setObjectState(choice.dataset.setState, choice.dataset.state);
    });
    bind();
    bindShell();
    initSegmentedPills();
    const params = new URLSearchParams(location.hash.replace(/^#/, ''));
    if (desktop) {
      initDesktop();
    } else {
      const wanted = params.get('map');
      window.__wbWantedHashMap = wanted || null;
      const key = wanted && maps[wanted] ? wanted : 'showcase';
      if (wanted && !maps[wanted]) setTimeout(() => { if (!maps[wanted]) toast(`链接里的地图「${wanted}」不在列表里，已打开示例地图`); }, 1200);
      loadMap(key);
      applyHashState(params);
    }
    window.__workbench = {
      get state() { return state; },
      get maps() { return maps; },
      loadMap,
      toast,
      clearActiveMap,
      renderMapList,
      setFloorSelection: spec => { setFloorSelection(spec); renderFloors(); renderLevels(); fit(); },
      toggleFloorSelection: (floorId, opts) => { toggleFloorSelection(floorId, opts); renderFloors(); renderLevels(); fit(); },
      selectedFloorIds,
      setTheme,
      validate,
      select,
      locate,
      fit,
      setMode: view3d.setMode,
      view3d: view3d.debug,
      proximity: () => window.WorkbenchGeometry.proximityGraph(state.data, state.overrides),
      expandRelativeLayout: window.WorkbenchGeometry.expandRelativeLayout,
      snapAndClearGeometry: window.WorkbenchGeometry.snapAndClearGeometry,
      applyAiPatch: window.WorkbenchGeometry.applyAiPatch,
      buildAiEditContext: (opts = {}) => window.WorkbenchGeometry.buildAiEditContext(state.data, { selectedId: state.selected, notes: sessionNotes(), validation: state.validation, ...opts }),
      buildUeWhiteboxSpec: () => (state.data ? window.WorkbenchGeometry.buildUeWhiteboxSpec(state.data) : null),
      buildUnityWhiteboxSpec: () => (state.data ? window.WorkbenchGeometry.buildUnityWhiteboxSpec(state.data) : null),
      buildGlb: (opts = {}) => (state.data && window.MapGlbExporter ? window.MapGlbExporter.buildGlbFromMap(state.data, opts) : null),
      setPacingOcclusion,
      linkStoryNodeToPacing,
      setPaceViewMode,
      setTool,
      setPlaceMode,
      setLinkMode,
      placeEntityAt,
      deleteEntity,
      duplicateEntity,
      createMechanismLink,
      createTriggerRule,
      removeMechanismLink,
      toggleObjectSwitchStates,
      updateEntityField,
      updatePlayerMetrics,
      walkToEntity,
      undoEdit,
      redoEdit,
      planPoint,
      applyRegion(snapshot,proposal) {
        if (!state.data || JSON.stringify(state.data)!==snapshot) throw Error('地图已变化，请重新框选 / Map changed');
        pushUndoSnapshot();
        state.data = proposal;
        commitMapMutation('region-edit');
      },
      commitMapMutation,
      evaluateMapMetrics: (opts = {}) => (state.data ? window.WorkbenchGeometry.evaluateMapMetrics(state.data, opts) : null),
      analyzeDynamicReachability: (opts = {}) => (state.data ? window.WorkbenchGeometry.analyzeDynamicReachability(state.data, opts) : null),
      measureJumpMetrics: (opts = {}) => (state.data ? window.WorkbenchGeometry.measureJumpMetrics(state.data.meta?.player || {}, opts) : null),
      normalizePlayerMetrics: () => window.WorkbenchGeometry.normalizePlayerMetrics(state.data?.meta?.player || {}),
      gradeBenchmarkCase: window.WorkbenchGeometry.gradeBenchmarkCase,
      setObjectState,
      resetStates,
    };
    if (!desktop) {
      if (params.get('style') === 'plan') setStyle('plan');
      if (params.get('cmp') && maps[params.get('cmp')]) setCompare(maps[params.get('cmp')], params.get('cmp'));
      if (params.get('view') === '3d') {
        view3d.setMode('3d').then(() => { if (params.get('pose')) view3d.setPose(params.get('pose')); });
      }
    }
  }

  init();
})();
