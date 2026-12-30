/* === map-geometry.js === */
/* Plan geometry shared by the 2D plan style, the 3D view and the analysis layers.
   Pure functions on AI_MAP_SPEC data (no DOM, no three.js); works as a browser
   global (window.WorkbenchGeometry) and as a Node module for tests. */
(root => {
  'use strict';

  const SQRT1_2 = Math.SQRT1_2;
  const DIR8_ORDER = ['E', 'NE', 'N', 'NW', 'W', 'SW', 'S', 'SE'];
  const DIR8_VEC = {
    E: [1, 0],
    NE: [SQRT1_2, SQRT1_2],
    N: [0, 1],
    NW: [-SQRT1_2, SQRT1_2],
    W: [-1, 0],
    SW: [-SQRT1_2, -SQRT1_2],
    S: [0, -1],
    SE: [SQRT1_2, -SQRT1_2],
  };
  const OPPOSITE = { N: 'S', S: 'N', E: 'W', W: 'E', NE: 'SW', SW: 'NE', NW: 'SE', SE: 'NW' };
  const dir8Vector = side => (DIR8_VEC[side] ? [...DIR8_VEC[side]] : null);
  const rotateDir8 = (side, deltaSteps = 1) => {
    const idx = DIR8_ORDER.indexOf(side);
    const base = idx >= 0 ? idx : 4; // default 'W'
    return DIR8_ORDER[((base + deltaSteps) % 8 + 8) % 8];
  };
  // Default block height per object kind (metres) when objects[].height is missing.
  const OBJECT_HEIGHT = {
    hero: 1.3, case: 1, display: 1, artifact: .9, altar: 1.1, column: 3, pier: 3, bench: .45, couch: .5,
    table: .75, desk: .8, planter: .8, rope: .9, sign: 1.8, relief: 2, supply: .6, hearth: .8, fountain: .6,
    mosaic: .04, dome: .04, spawn: .04, cover: 1.1, object: .8, 'trigger-zone': .08, 'pressure-plate': .12,
    'movable-crate': 1.0, crate: 1.0, platform: 2.0, ledge: 1.5, ladder: 3.5,
  };
  const defaultHeight = kind => (Object.prototype.hasOwnProperty.call(OBJECT_HEIGHT, kind) ? OBJECT_HEIGHT[kind] : .8);
  const NEAR_FACTOR = 1.25;
  const EPS = 1e-9;

  function pointInPolygon(point, polygon) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const [xi, zi] = polygon[i], [xj, zj] = polygon[j];
      if ((zi > point[1]) !== (zj > point[1]) && point[0] < (xj - xi) * (point[1] - zi) / ((zj - zi) || 1e-9) + xi) inside = !inside;
    }
    return inside;
  }

  function segmentDistance(point, a, b) {
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const length = dx * dx + dz * dz;
    const t = length ? Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dz) / length)) : 0;
    return Math.hypot(point[0] - a[0] - t * dx, point[1] - a[1] - t * dz);
  }

  function boxOf(points) {
    return {
      minX: Math.min(...points.map(p => p[0])), maxX: Math.max(...points.map(p => p[0])),
      minZ: Math.min(...points.map(p => p[1])), maxZ: Math.max(...points.map(p => p[1])),
    };
  }

  function boxToPolygonPoints(box) {
    return [
      [box.minX, box.minZ], [box.maxX, box.minZ],
      [box.maxX, box.maxZ], [box.minX, box.maxZ],
    ];
  }

  function pointToBoxDistance(pt, box) {
    if (!box) return Infinity;
    const dx = Math.max(0, Math.max(box.minX - pt[0], pt[0] - box.maxX));
    const dz = Math.max(0, Math.max(box.minZ - pt[1], pt[1] - box.maxZ));
    return Math.hypot(dx, dz);
  }

  function segmentsIntersect2D(a, b, c, d) {
    const orient = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    const onSeg = (p, q, r) =>
      Math.min(p[0], r[0]) - 1e-7 <= q[0] && q[0] <= Math.max(p[0], r[0]) + 1e-7 &&
      Math.min(p[1], r[1]) - 1e-7 <= q[1] && q[1] <= Math.max(p[1], r[1]) + 1e-7;
    const o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b);
    if (((o1 > 1e-9 && o2 < -1e-9) || (o1 < -1e-9 && o2 > 1e-9)) &&
        ((o3 > 1e-9 && o4 < -1e-9) || (o3 < -1e-9 && o4 > 1e-9))) return true;
    if (Math.abs(o1) <= 1e-9 && onSeg(a, c, b)) return true;
    if (Math.abs(o2) <= 1e-9 && onSeg(a, d, b)) return true;
    if (Math.abs(o3) <= 1e-9 && onSeg(c, a, d)) return true;
    if (Math.abs(o4) <= 1e-9 && onSeg(c, b, d)) return true;
    return false;
  }

  function closestPointOnSegment(pt, a, b) {
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const lenSq = dx * dx + dz * dz;
    const t = lenSq > 1e-12 ? Math.max(0, Math.min(1, ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dz) / lenSq)) : 0;
    const x = a[0] + t * dx, z = a[1] + t * dz;
    return { x, z, t, dist: Math.hypot(pt[0] - x, pt[1] - z) };
  }

  function closestPointOnPolygonEdge(pt, poly) {
    let best = { x: pt[0], z: pt[1], dist: Infinity, edgeIdx: -1, nx: 0, nz: 0, tx: 1, tz: 0 };
    if (!Array.isArray(poly) || poly.length < 3) return best;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const cp = closestPointOnSegment(pt, a, b);
      if (cp.dist < best.dist - 1e-9) {
        const edx = b[0] - a[0], edz = b[1] - a[1];
        const eLen = Math.hypot(edx, edz) || 1;
        const tx = edx / eLen, tz = edz / eLen;
        let nx = -tz, nz = tx;
        // Verify inward normal via pointInPolygon probe (works for CW, CCW, and concave polygons!)
        const probeEps = Math.min(0.04, eLen * 0.2);
        const midX = (a[0] + b[0]) * 0.5, midZ = (a[1] + b[1]) * 0.5;
        if (!pointInPolygon([midX + nx * probeEps, midZ + nz * probeEps], poly) &&
            pointInPolygon([midX - nx * probeEps, midZ - nz * probeEps], poly)) {
          nx = -nx;
          nz = -nz;
        }
        best = { x: cp.x, z: cp.z, dist: cp.dist, edgeIdx: i, nx, nz, tx, tz };
      }
    }
    return best;
  }

  function polygonEdgeDistance(pt, poly) {
    if (!Array.isArray(poly) || poly.length < 3) return Infinity;
    let best = Infinity;
    for (let i = 0; i < poly.length; i++) {
      const d = segmentDistance(pt, poly[i], poly[(i + 1) % poly.length]);
      if (d < best) best = d;
    }
    return best;
  }

  // Exact Euclidean distance from point to filled polygon (0 when inside; exact edge distance when outside).
  function pointToPolygonDistance(pt, poly, boxHint = null) {
    if (!Array.isArray(poly) || poly.length < 3) return Infinity;
    if (boxHint) {
      const bd = pointToBoxDistance(pt, boxHint);
      if (bd > 0) return closestPointOnPolygonEdge(pt, poly).dist;
    }
    if (pointInPolygon(pt, poly)) return 0;
    return closestPointOnPolygonEdge(pt, poly).dist;
  }

  // Exact polygon-to-polygon overlap or proximity check (AABB used strictly as O(1) coarse filter).
  function polygonsOverlapOrNear(polyA, polyB, margin = 0, boxA = null, boxB = null) {
    if (!Array.isArray(polyA) || polyA.length < 3 || !Array.isArray(polyB) || polyB.length < 3) return false;
    const bA = boxA || boxOf(polyA);
    const bB = boxB || boxOf(polyB);
    if (bA.maxX < bB.minX - margin || bB.maxX < bA.minX - margin ||
        bA.maxZ < bB.minZ - margin || bB.maxZ < bA.minZ - margin) {
      return false;
    }
    for (const p of polyA) if (pointInPolygon(p, polyB)) return true;
    for (const p of polyB) if (pointInPolygon(p, polyA)) return true;
    for (let i = 0; i < polyA.length; i++) {
      const a1 = polyA[i], a2 = polyA[(i + 1) % polyA.length];
      for (let j = 0; j < polyB.length; j++) {
        const b1 = polyB[j], b2 = polyB[(j + 1) % polyB.length];
        if (segmentsIntersect2D(a1, a2, b1, b2)) return true;
      }
    }
    if (margin > 0) {
      for (const p of polyA) {
        for (let j = 0; j < polyB.length; j++) {
          if (segmentDistance(p, polyB[j], polyB[(j + 1) % polyB.length]) <= margin) return true;
        }
      }
      for (const p of polyB) {
        for (let i = 0; i < polyA.length; i++) {
          if (segmentDistance(p, polyA[i], polyA[(i + 1) % polyA.length]) <= margin) return true;
        }
      }
    }
    return false;
  }

  // Find a genuine interior landing point on an arbitrary (possibly concave/L-shaped) polygon.
  // Never uses AABB as final containment/distance/depth truth!
  function findValidPolygonLandingSpot(px, pz, poly, { playerRadius = 0.35, minLedgeDepth = 0.55, detectDistance = 0.6, boxHint = null } = {}) {
    if (!Array.isArray(poly) || poly.length < 3) {
      return { ok: false, edgeGapM: Infinity, exactEdgeDist: Infinity, landX: px, landZ: pz, ledgeDepthM: 0, inscribedRadiusM: 0, insideAlready: false };
    }
    const box = boxHint || boxOf(poly);
    const insideAlready = pointInPolygon([px, pz], poly);
    const edge = closestPointOnPolygonEdge([px, pz], poly);
    const exactEdgeDist = insideAlready ? 0 : edge.dist;
    const edgeGapM = Number(Math.max(0, exactEdgeDist - playerRadius).toFixed(3));
    const minInscribedR = Math.min(minLedgeDepth * 0.5, Math.max(0.18, minLedgeDepth * 0.48));
    const maxLandReachFromEdge = Math.max(playerRadius * 2.4, minLedgeDepth * 1.25, 0.9);

    // Exact O(1) analytic solution for axis-aligned 4-vertex rectangles (99% of crates & platforms).
    // Concave / L-shaped / rotated polygons fall through to the exact interior polygon sampler below.
    if (isAxisAlignedRectPolygon(poly, 0.02)) {
      const spanX = box.maxX - box.minX;
      const spanZ = box.maxZ - box.minZ;
      const minSpan = Math.min(spanX, spanZ);
      const targetInset = Math.min(minSpan * 0.5, Math.max(minInscribedR, Math.min(playerRadius, minLedgeDepth * 0.6)));
      const lx = Math.max(box.minX + targetInset, Math.min(box.maxX - targetInset, px));
      const lz = Math.max(box.minZ + targetInset, Math.min(box.maxZ - targetInset, pz));
      const insR = Math.min(lx - box.minX, box.maxX - lx, lz - box.minZ, box.maxZ - lz);
      const ok = minSpan >= minLedgeDepth - 0.015 && insR >= minInscribedR - 0.015;
      return {
        ok,
        edgeGapM,
        exactEdgeDist,
        landX: lx,
        landZ: lz,
        ledgeDepthM: Number((insR * 2).toFixed(3)),
        inscribedRadiusM: Number(insR.toFixed(3)),
        insideAlready,
        edgePt: [edge.x, edge.z],
      };
    }

    const candidates = [];
    const seen = new Set();
    const pushCand = (cx, cz) => {
      const k = `${Math.round(cx * 20)}:${Math.round(cz * 20)}`;
      if (seen.has(k)) return;
      seen.add(k);
      if (cx < box.minX - 1e-4 || cx > box.maxX + 1e-4 || cz < box.minZ - 1e-4 || cz > box.maxZ + 1e-4) return;
      if (!pointInPolygon([cx, cz], poly)) return;
      const distFromEdge = Math.hypot(cx - edge.x, cz - edge.z);
      if (!insideAlready && distFromEdge > maxLandReachFromEdge) return;
      const insR = polygonEdgeDistance([cx, cz], poly);
      candidates.push({ x: cx, z: cz, insR, span: insR * 2, distToPlayer: Math.hypot(cx - px, cz - pz) });
    };

    if (insideAlready) pushCand(px, pz);
    // 1) Ray probes inward from nearest actual polygon boundary edge (plus lateral tangent offsets for concave corners)
    const depths = [
      Math.min(playerRadius * 0.8, minLedgeDepth * 0.5),
      minLedgeDepth * 0.5,
      playerRadius,
      minLedgeDepth * 0.75,
      minLedgeDepth,
      playerRadius + 0.35,
    ];
    for (const d of depths) {
      for (const lat of [0, -0.25, 0.25, -0.5, 0.5]) {
        pushCand(edge.x + edge.nx * d + edge.tx * lat, edge.z + edge.nz * d + edge.tz * lat);
      }
    }
    // 2) Local interior grid around nearest boundary point clipped strictly to polygon
    const searchRad = Math.min(maxLandReachFromEdge, 1.2);
    const step = 0.2;
    const minGX = Math.max(box.minX + 0.05, edge.x - searchRad);
    const maxGX = Math.min(box.maxX - 0.05, edge.x + searchRad);
    const minGZ = Math.max(box.minZ + 0.05, edge.z - searchRad);
    const maxGZ = Math.min(box.maxZ - 0.05, edge.z + searchRad);
    for (let gx = minGX; gx <= maxGX + 1e-6; gx += step) {
      for (let gz = minGZ; gz <= maxGZ + 1e-6; gz += step) {
        pushCand(gx, gz);
      }
    }

    let bestValid = null;
    let bestAny = null;
    for (const c of candidates) {
      if (!bestAny || c.insR > bestAny.insR) bestAny = c;
      if (c.span >= minLedgeDepth - 0.015 && c.insR >= minInscribedR - 0.015) {
        if (!bestValid || c.distToPlayer < bestValid.distToPlayer - 0.05 ||
            (Math.abs(c.distToPlayer - bestValid.distToPlayer) <= 0.05 && c.insR > bestValid.insR)) {
          bestValid = c;
        }
      }
    }
    const chosen = bestValid || bestAny;
    if (!chosen) {
      return {
        ok: false,
        edgeGapM,
        exactEdgeDist,
        landX: edge.x,
        landZ: edge.z,
        ledgeDepthM: 0,
        inscribedRadiusM: 0,
        insideAlready,
        edgePt: [edge.x, edge.z],
      };
    }
    return {
      ok: Boolean(bestValid),
      edgeGapM,
      exactEdgeDist,
      landX: chosen.x,
      landZ: chosen.z,
      ledgeDepthM: Number(chosen.span.toFixed(3)),
      inscribedRadiusM: Number(chosen.insR.toFixed(3)),
      insideAlready,
      edgePt: [edge.x, edge.z],
    };
  }

  // An object as it stands in its current state: the state's fields override the
  // object's own. overrides maps object id → state id (else initialState, else states[0]).
  function resolveObject(object, overrides = {}, data = null) {
    const current = {
      points: object.points,
      solid: object.solid,
      baseHeight: object.baseHeight ?? 0,
      height: object.height,
      floorId: object.floorId,
      walkable: object.walkable,
      climbable: object.climbable,
      slopeDeg: object.slopeDeg,
      present: object.present !== false,
      stateId: null,
    };
    const states = Array.isArray(object.states) ? object.states : [];
    if (!states.length) {
      if (data && object.kind === 'wall') current.height = resolveIndependentWallHeight(data, object, current);
      return current;
    }
    const stateId = overrides[object.id] ?? object.initialState ?? states[0].id;
    current.stateId = stateId;
    const chosen = states.find(item => item.id === stateId);
    if (chosen) {
      for (const key of ['points', 'solid', 'baseHeight', 'height', 'floorId', 'walkable', 'climbable', 'slopeDeg']) {
        if (chosen[key] !== undefined) current[key] = chosen[key];
      }
      if (chosen.present === false) current.present = false;
      else if (chosen.present === true) current.present = true;
    }
    if (data && object.kind === 'wall') current.height = resolveIndependentWallHeight(data, object, current);
    return current;
  }

  const NON_STANDABLE_OBJECT_KINDS = new Set([
    'floor-finish', 'floor-inlay', 'combat-space', 'trigger-zone',
    'pressure-plate', 'roof', 'loot', 'interaction', 'extract',
  ]);

  // Unified authoritative runtime object resolver for BOTH stateful objects (states[] + overrides)
  // AND live movable crates (opts.liveCrates). Every physics/climb/headroom/collision/support query
  // reads from this single source of truth so stale static positions never linger after state changes.
  // === v1.5.3 Unified RuntimeEntity, Capability Registry & Multi-Capability Composition ===
  // Single authoritative precedence order shared across Runtime, Validator, Solver & Agent:
  //   1. Existence gate: active state (states[] + overrides) `present === false` disables ALL capabilities
  //      (collision, climbing, standing, push/carry, plate activation, nav blocking) even when liveCrates exists.
  //   2. Active state overrides (`solid`, `walkable`, `climbable`, `height`, `baseHeight`, `points`, `movable`)
  //      compose ON TOP of base object + movable defaults.
  //   3. Live runtime pose (`liveCrates`) supplies dynamic (x, z, baseY, floorId, carried) WITHOUT overriding
  //      state existence or explicit state flags.
  const MOVABLE_INCOMPATIBLE_KINDS = new Set([
    'pressure-plate', 'trigger-zone', 'combat-space', 'floor-finish', 'floor-inlay', 'roof', 'extract', 'goal',
  ]);

  const CAPABILITY_REGISTRY = {
    version: '1.5.3',
    precedenceOrder: [
      'existence(states.present)',
      'carried_exclusion(liveCrate.carried)',
      'active_state_overrides(solid,walkable,climbable,height,baseHeight,points,movable)',
      'live_pose(liveCrates.x,z,baseY,floorId)',
      'base_object_and_movable_defaults',
    ],
    components: {
      stateful: { description: 'Multi-state object (states[] + initialState + runtime overrides)', composesWith: ['movable', 'solid', 'standable', 'climbable', 'pressure_plate', 'interactable', 'goal'] },
      movable: { description: 'Pushable/carryable/stackable/plate-activating rigid box (axis-aligned 4-vertex rectangle)', composesWith: ['stateful', 'solid', 'standable', 'climbable'] },
      solid: { description: 'Blocks player/crate horizontal movement & navigation', composesWith: ['stateful', 'movable', 'standable', 'climbable'] },
      standable: { description: 'Provides vertical top-surface support for player & stackable crates', composesWith: ['stateful', 'movable', 'solid', 'climbable'] },
      climbable: { description: 'Allows mantle/climb transition onto top surface', composesWith: ['stateful', 'movable', 'solid', 'standable'] },
      pressure_plate: { description: 'Spatial trigger volume responding to player/crate weight', composesWith: ['stateful'] },
      interactable: { description: 'F-key interaction source (switch/lever/console)', composesWith: ['stateful', 'goal'] },
      goal: { description: 'Level completion target (extract / goal)', composesWith: ['stateful', 'interactable'] },
    },
    incompatibleCombinations: [
      {
        code: 'object-capability-incompatible',
        rule: 'movable.enabled cannot be combined with non-physical/volume/goal kinds (pressure-plate, trigger-zone, combat-space, floor-finish, floor-inlay, roof, extract, goal)',
      },
      {
        code: 'object-capability-incompatible',
        rule: 'movable.enabled requires an axis-aligned 4-vertex rectangular footprint and positive dimensions/weight (rotated or concave movable bodies are not supported by crate box physics)',
      },
    ],
  };

  function isAxisAlignedRectPolygon(pts, tol = 0.02) {
    if (!Array.isArray(pts) || pts.length !== 4) return false;
    const b = boxOf(pts);
    if (b.maxX - b.minX < 0.05 || b.maxZ - b.minZ < 0.05) return false;
    return pts.every(p =>
      Array.isArray(p) && p.length >= 2 &&
      (Math.abs(p[0] - b.minX) <= tol || Math.abs(p[0] - b.maxX) <= tol) &&
      (Math.abs(p[1] - b.minZ) <= tol || Math.abs(p[1] - b.maxZ) <= tol)
    );
  }

  function validateEntityCapabilities(data) {
    const errors = [];
    if (!data || !Array.isArray(data.objects)) return errors;
    for (const obj of data.objects) {
      if (!obj || typeof obj !== 'object') continue;
      const oid = obj.id || '(unnamed)';
      const rawMv = obj.movable && typeof obj.movable === 'object' ? obj.movable : null;
      const mvEnabled = rawMv ? rawMv.enabled === true : (obj.kind === 'movable-crate');
      if (!mvEnabled) continue;
      if (MOVABLE_INCOMPATIBLE_KINDS.has(obj.kind)) {
        errors.push({
          code: 'object-capability-incompatible',
          id: oid,
          msg: `物件 ${oid}: movable.enabled 不能与 kind="${obj.kind}" 组合（该类型不支持刚体箱子移动能力）`,
        });
      }
      if (rawMv && rawMv.weight !== undefined && (!Number.isFinite(Number(rawMv.weight)) || Number(rawMv.weight) <= 0)) {
        errors.push({
          code: 'object-capability-incompatible',
          id: oid,
          msg: `物件 ${oid}: movable.weight 必须是大于 0 的数字`,
        });
      }
      if (Array.isArray(obj.points) && obj.points.length >= 3 && !isAxisAlignedRectPolygon(obj.points)) {
        errors.push({
          code: 'object-capability-incompatible',
          id: oid,
          msg: `物件 ${oid}: movable 刚体目前仅支持轴对齐 4 顶点矩形多边形（暂不支持凹多边形或斜多边形移动箱）`,
        });
      }
    }
    return errors;
  }

  // Unified authoritative runtime entity state resolver (used by Runtime, Validator, Solver & Agent).
  // Composes base declaration + active states[]/overrides + liveCrates pose with explicit precedence.
  function resolveRuntimeObject(data, object, opts = {}) {
    if (!object) {
      return {
        id: null, present: false, existsInState: false, inWorld: false, carried: false, isLiveCrate: false, stateId: null,
        floorId: null, floorElev: 0, points: null, box: null, center: null, width: 0, depth: 0,
        baseHeight: 0, baseY: 0, height: 0, topY: 0,
        solid: false, walkable: false, climbable: false, isStandable: false, slopeDeg: 0,
        stateMovableOverride: null,
      };
    }
    const floors = data?.floors || [];
    const elevOf = fid => {
      const f = floors.find(fl => fl.id === fid);
      return Number.isFinite(f?.elevation) ? f.elevation : 0;
    };

    // 1) ALWAYS resolve states[] + overrides FIRST — active state existence (`present`) has highest precedence!
    const overrides = opts.overrides || {};
    const resolved = opts.resolvedObj || resolveObject(object, overrides);
    const stateId = resolved.stateId ?? null;
    const activeStateObj = Array.isArray(object.states) && stateId !== null
      ? (object.states.find(s => s.id === stateId) || null)
      : null;
    const existsInState = resolved.present !== false;
    const movable = normalizeMovableObject(object);
    const liveCrates = opts.liveCrates;
    const liveCrate = liveCrates instanceof Map
      ? liveCrates.get(object.id)
      : (liveCrates && typeof liveCrates === 'object' ? liveCrates[object.id] : null);

    // Existence gate: if active state hides/disables this object (`present === false`), ALL capabilities disable!
    if (!existsInState) {
      const floorId = resolved.floorId ?? object.floorId ?? null;
      const floorElev = elevOf(floorId);
      return {
        id: object.id || null,
        present: false,
        existsInState: false,
        inWorld: false,
        carried: false,
        isLiveCrate: Boolean(liveCrate),
        stateId,
        floorId,
        floorElev,
        points: null,
        box: null,
        center: null,
        width: 0,
        depth: 0,
        baseHeight: 0,
        baseY: floorElev,
        height: 0,
        topY: floorElev,
        solid: false,
        walkable: false,
        climbable: false,
        isStandable: false,
        slopeDeg: 0,
        stateMovableOverride: activeStateObj?.movable && typeof activeStateObj.movable === 'object' ? activeStateObj.movable : null,
      };
    }

    // 2) Active state explicit flag overrides compose ON TOP of base/movable defaults
    const stateMovableOverride = activeStateObj?.movable && typeof activeStateObj.movable === 'object'
      ? activeStateObj.movable
      : null;
    const hasStateSolid = activeStateObj && activeStateObj.solid !== undefined;
    const hasStateWalkable = activeStateObj && activeStateObj.walkable !== undefined;
    const hasStateClimbable = activeStateObj && activeStateObj.climbable !== undefined;
    const hasStateHeight = activeStateObj && (object.kind === 'wall'
      ? archNum(activeStateObj.height) && activeStateObj.height >= 0
      : Number.isFinite(Number(activeStateObj.height)) && Number(activeStateObj.height) > 0);
    const hasStatePoints = activeStateObj && Array.isArray(activeStateObj.points) && activeStateObj.points.length >= 3;
    const hasStateBaseH = activeStateObj && Number.isFinite(Number(activeStateObj.baseHeight));

    // 3) Live crate pose composition (composes WITH active state, NEVER discards stateId or state flags!)
    if (liveCrate) {
      const floorId = liveCrate.floorId ?? resolved.floorId ?? object.floorId ?? null;
      const floorElev = elevOf(floorId);
      if (liveCrate.carried) {
        return {
          id: object.id || null,
          present: false,
          existsInState: true,
          inWorld: false,
          carried: true,
          isLiveCrate: true,
          stateId,
          floorId,
          floorElev,
          points: null,
          box: null,
          center: [liveCrate.x ?? 0, liveCrate.z ?? 0],
          width: liveCrate.width ?? movable.width,
          depth: liveCrate.depth ?? movable.depth,
          baseHeight: (liveCrate.baseY ?? floorElev) - floorElev,
          baseY: liveCrate.baseY ?? floorElev,
          height: object.kind === 'wall' ? resolveIndependentWallHeight(data, object, { height: activeStateObj?.height, floorId }) : (hasStateHeight ? Number(activeStateObj.height) : (liveCrate.height ?? movable.height)),
          topY: liveCrate.baseY ?? floorElev,
          solid: false,
          walkable: false,
          climbable: false,
          isStandable: false,
          slopeDeg: 0,
          stateMovableOverride,
        };
      }
      const cfg = liveCrate.cfg || movable;
      let box = opts.overrideBox || {
        minX: liveCrate.x - liveCrate.width / 2,
        maxX: liveCrate.x + liveCrate.width / 2,
        minZ: liveCrate.z - liveCrate.depth / 2,
        maxZ: liveCrate.z + liveCrate.depth / 2,
      };
      let points = Array.isArray(opts.overridePoints) && opts.overridePoints.length >= 3
        ? opts.overridePoints
        : boxToPolygonPoints(box);
      const baseY = opts.overrideBaseY !== undefined
        ? opts.overrideBaseY
        : (Number.isFinite(liveCrate.baseY) ? liveCrate.baseY : (floorElev + (hasStateBaseH ? Number(activeStateObj.baseHeight) : cfg.baseHeight)));
      const height = object.kind === 'wall' ? resolveIndependentWallHeight(data, object, { height: activeStateObj?.height, floorId }) : hasStateHeight
        ? Number(activeStateObj.height)
        : (Number.isFinite(liveCrate.height) && liveCrate.height > 0 ? liveCrate.height : defaultHeight(object.kind || 'movable-crate'));
      const solid = object.kind === 'wall' && height === 0 ? false : (hasStateSolid ? activeStateObj.solid !== false : (cfg.solid !== false));
      const walkable = hasStateWalkable ? activeStateObj.walkable !== false : (cfg.walkable !== false);
      const climbable = hasStateClimbable ? activeStateObj.climbable !== false : (cfg.climbable !== false);
      const slopeDeg = Number.isFinite(Number(resolved.slopeDeg ?? object.slopeDeg)) ? Number(resolved.slopeDeg ?? object.slopeDeg) : 0;
      const width = Number((box.maxX - box.minX).toFixed(4));
      const depth = Number((box.maxZ - box.minZ).toFixed(4));
      return {
        id: object.id || null,
        present: true,
        existsInState: true,
        inWorld: true,
        carried: false,
        isLiveCrate: true,
        stateId,
        floorId,
        floorElev,
        points,
        box,
        center: [(box.minX + box.maxX) * 0.5, (box.minZ + box.maxZ) * 0.5],
        width,
        depth,
        baseHeight: baseY - floorElev,
        baseY,
        height,
        topY: baseY + height,
        solid,
        walkable,
        climbable,
        isStandable: walkable,
        slopeDeg,
        stateMovableOverride,
      };
    }

    // 4) Static / Solver / Preview pose composition (composes base + active state + canonical movable.initialPosition)
    const floorId = resolved.floorId ?? object.floorId ?? null;
    const floorElev = elevOf(floorId);
    let points = Array.isArray(resolved.points) && resolved.points.length >= 3
      ? resolved.points
      : (Array.isArray(object.points) && object.points.length >= 3 ? object.points : null);
    let box = points ? boxOf(points) : null;
    if (Array.isArray(opts.overridePoints) && opts.overridePoints.length >= 3) {
      points = opts.overridePoints;
      box = opts.overrideBox || boxOf(points);
    } else if (opts.overrideBox) {
      box = opts.overrideBox;
      points = boxToPolygonPoints(box);
    }
    let baseHeight = Number.isFinite(resolved.baseHeight)
      ? resolved.baseHeight
      : (Number.isFinite(object.baseHeight) ? object.baseHeight : 0);
    let height = object.kind === 'wall' ? resolveIndependentWallHeight(data, object, resolved) : Number.isFinite(resolved.height) && resolved.height > 0
      ? resolved.height
      : (Number.isFinite(object.height) && object.height > 0 ? object.height : defaultHeight(object.kind || 'object'));
    // Unify initial movable-crate pose between 3D Runtime, Validator & Solver when liveCrates is omitted
    // (if the active state explicitly overrides `points`, active state geometry takes precedence!)
    if (movable.enabled && !opts.overrideBox && !opts.overridePoints && !opts.resolvedObj && !hasStatePoints && Array.isArray(movable.initialPosition)) {
      const cx = movable.initialPosition[0], cz = movable.initialPosition[1];
      const hw = movable.width / 2, hd = movable.depth / 2;
      box = { minX: cx - hw, maxX: cx + hw, minZ: cz - hd, maxZ: cz + hd };
      points = boxToPolygonPoints(box);
      if (!hasStateBaseH && Number.isFinite(movable.initialPosition[2])) baseHeight = movable.initialPosition[2];
      if (!hasStateHeight && object.kind !== 'wall') height = movable.height;
    }
    let effectiveFloorElev = floorElev;
    if (opts.overrideBaseY === undefined && data?.terrain?.surfaces?.length && box && object.groundSnap !== false && root.WorkbenchTerrain?.sampleSurfaceAt) {
      const cx = (box.minX + box.maxX) * 0.5, cz = (box.minZ + box.maxZ) * 0.5;
      const inRoom = (data.rooms || []).some(r => (!floorId || r.floorId === floorId) && Array.isArray(r.points) && r.points.length >= 3 && pointInPolygon([cx, cz], r.points));
      if (!inRoom) {
        const bound = object.surfaceId && root.WorkbenchTerrain.sampleAllLayersAt(data, cx, cz).find(h => h.surfaceId === object.surfaceId);
        if (bound) {
          effectiveFloorElev = bound.y;
        } else if (Number.isFinite(object.elevation)) {
          effectiveFloorElev = object.elevation;
        } else if (baseHeight === 0 || object.surfaceId) {
          const hit = root.WorkbenchTerrain.sampleSurfaceAt(data, cx, cz, floorElev + 6, { stepHeight: 16, allowDrop: true });
          if (hit && hit.walkable) effectiveFloorElev = hit.y;
        }
      }
    }
    const baseY = opts.overrideBaseY !== undefined ? opts.overrideBaseY : (effectiveFloorElev + baseHeight);
    const solid = object.kind === 'wall' && height === 0 ? false : hasStateSolid
      ? activeStateObj.solid !== false
      : (resolved.solid !== undefined ? resolved.solid : (movable.enabled ? movable.solid : object.solid));
    const walkable = hasStateWalkable
      ? activeStateObj.walkable !== false
      : (resolved.walkable !== undefined ? resolved.walkable : (movable.enabled ? movable.walkable : object.walkable));
    const climbable = hasStateClimbable
      ? activeStateObj.climbable !== false
      : (resolved.climbable !== undefined ? resolved.climbable : (movable.enabled ? movable.climbable : object.climbable));
    const slopeDeg = resolved.slopeDeg !== undefined ? resolved.slopeDeg : object.slopeDeg;
    const isStandable = Boolean(
      walkable === true ||
      (walkable !== false && !NON_STANDABLE_OBJECT_KINDS.has(object.kind) &&
        ((movable.enabled && movable.walkable) || object.kind === 'platform' || object.kind === 'ledge' || solid !== false))
    );
    const width = box ? Number((box.maxX - box.minX).toFixed(4)) : 0;
    const depth = box ? Number((box.maxZ - box.minZ).toFixed(4)) : 0;
    return {
      id: object.id || null,
      present: true,
      existsInState: true,
      inWorld: true,
      carried: false,
      isLiveCrate: false,
      stateId,
      floorId,
      floorElev,
      points,
      box,
      center: box ? [(box.minX + box.maxX) * 0.5, (box.minZ + box.maxZ) * 0.5] : null,
      width,
      depth,
      baseHeight,
      baseY,
      height,
      topY: baseY + height,
      solid,
      walkable,
      climbable,
      isStandable,
      slopeDeg: Number.isFinite(Number(slopeDeg)) ? Number(slopeDeg) : 0,
      stateMovableOverride,
    };
  }

  // Unified Gameplay Framework: single authoritative capability resolver shared by Runtime, Validator & Solver.
  function getObjectCapabilities(data, object, opts = {}) {
    const rt = resolveRuntimeObject(data, object, opts);
    const baseMv = normalizeMovableObject(object);
    const stMv = rt.stateMovableOverride;
    const mv = stMv ? { ...baseMv, ...stMv, enabled: stMv.enabled !== undefined ? stMv.enabled === true : baseMv.enabled } : baseMv;
    const pm = normalizePlayerMetrics(data?.meta?.player);
    const cc = pm.climb;
    const active = Boolean(rt.present && !rt.carried);
    const explicitClimb = typeof rt.climbable === 'boolean' ? rt.climbable : (mv.enabled ? mv.climbable : null);
    const canClimb = Boolean(
      active && rt.isStandable && cc.enabled &&
      (cc.requireClimbableTag
        ? explicitClimb === true
        : (explicitClimb !== false && (explicitClimb === true || cc.allowGenericObstacles)))
    );
    const canPush = Boolean(active && mv.enabled && mv.pushable);
    const canCarry = Boolean(active && mv.enabled && mv.carryable);
    const canMove = canPush || canCarry;
    const width = rt.width > 0 ? rt.width : (mv.enabled ? mv.width : 0);
    const depth = rt.depth > 0 ? rt.depth : (mv.enabled ? mv.depth : 0);
    const minDim = Math.min(width, depth);
    const maxDim = Math.max(width, depth);
    const components = [];
    if (Array.isArray(object?.states) && object.states.length) components.push('stateful');
    if (mv.enabled) components.push('movable');
    if (active && rt.solid !== false && !NON_STANDABLE_OBJECT_KINDS.has(object?.kind)) components.push('solid');
    if (active && rt.isStandable) components.push('standable');
    if (canClimb) components.push('climbable');
    if (object?.kind === 'pressure-plate') components.push('pressure_plate');
    if (object?.kind === 'interaction') components.push('interactable');
    if (object?.kind === 'extract' || object?.kind === 'goal') components.push('goal');

    return {
      id: object?.id || null,
      stateId: rt.stateId,
      present: rt.present,
      existsInState: rt.existsInState,
      carried: rt.carried,
      rt,
      movableCfg: mv,
      components,
      isStateful: Array.isArray(object?.states) && object.states.length > 0,
      isMovable: mv.enabled,
      canPush,
      canCarry,
      canMove,
      canStack: Boolean(active && mv.enabled && mv.stackable),
      canPressPlate: Boolean(active && mv.enabled && mv.activatesPressurePlate),
      canStandOn: Boolean(active && rt.isStandable),
      canClimb,
      blocksNav: Boolean(active && rt.solid !== false && !NON_STANDABLE_OBJECT_KINDS.has(object?.kind)),
      weight: mv.enabled ? mv.weight : 0,
      width,
      depth,
      halfW: width * 0.5,
      halfD: depth * 0.5,
      height: rt.height,
      minDim,
      maxDim,
      // Real swept clearance for axis-aligned rectangular crates uses half-dimensions cleanly
      clearanceRadius: mv.enabled ? minDim * 0.5 + 0.025 : 0,
      initialPosition: mv.enabled ? mv.initialPosition : null,
      resetPosition: mv.enabled ? mv.resetPosition : null,
    };
  }

  /* === Architecture semantics: ONE authoritative resolver for walls, edges, door/window openings
     and roof cover. Every consumer (2D plan, 3D view, walk collision, pacing / proximity occlusion,
     UE / Unity / GLB export, validation) reads these results instead of re-deriving its own rules.
     floors[].height       storey height (floor-to-floor space); the DEFAULT full wall height.
     rooms[].wallHeight    the room's default perimeter wall height. Absent → floor height (fallback 3 m);
                           0 → no perimeter walls (legacy open-air room).
     rooms[].openEdges     legacy list of edges without any wall (still honoured).
     rooms[].edgeOverrides per-edge { edgeIndex, type: wall|low_wall|railing|open, height? }; wins over
                           wallHeight / openEdges for that edge only.
     rooms[].spaceType     indoor | outdoor | semi_outdoor (what the space is).
     rooms[].roofCoverage  open | covered | partial (whether something is overhead).
     rooms[].ceilingHeight declared clear height under the ceiling / roof; the roof GEOMETRY itself stays
                           in objects[].kind="roof" or the slab of an upper-floor room (never duplicated).
     windows[]             static wall openings { points:[a,b], width, sillHeight, height } cut into a
                           room-boundary wall; purely visual — collision and passability never change. */
  const SPACE_TYPES = ['indoor', 'outdoor', 'semi_outdoor'];
  const ROOF_COVERAGES = ['open', 'covered', 'partial'];
  const EDGE_TYPES = ['wall', 'low_wall', 'railing', 'open'];
  const WALL_STYLES = ['wall', 'low_wall', 'railing'];
  const ARCH_DEFAULTS = Object.freeze({
    fallbackFloorHeight: 3,
    lowWallHeight: 1.0,
    railingHeight: 1.05,
    doorClearHeight: 2.4,
    windowSillHeight: 0.9,
    windowHeight: 1.2,
    wallThickness: .2,
    // Editing previews (persp / iso) section every wall at this height; walk shows true heights.
    previewCutHeight: 1.2,
  });
  const EDGE_TYPE_RANK = { railing: 1, low_wall: 2, wall: 3 };
  const archNum = value => typeof value === 'number' && Number.isFinite(value);

  // Storey height of a floor (floors[].height > 0), fallback 3 m.
  function floorHeightIn(data, floorId) {
    const floor = (data?.floors || []).find(item => item.id === floorId);
    return floor && archNum(floor.height) && floor.height > 0 ? floor.height : ARCH_DEFAULTS.fallbackFloorHeight;
  }

  function resolveIndependentWallType(object) {
    return WALL_STYLES.includes(object?.wallType) ? object.wallType : 'wall';
  }

  function resolveIndependentWallHeight(data, object, resolved = object) {
    if (archNum(resolved?.height) && resolved.height >= 0) return resolved.height;
    if (archNum(object?.height) && object.height >= 0) return object.height;
    const type = resolveIndependentWallType(object);
    if (type === 'low_wall') return ARCH_DEFAULTS.lowWallHeight;
    if (type === 'railing') return ARCH_DEFAULTS.railingHeight;
    return floorHeightIn(data, resolved?.floorId ?? object?.floorId);
  }

  function signedPlanArea(points) {
    return points.reduce((sum, point, index) => {
      const next = points[(index + 1) % points.length];
      return sum + point[0] * next[1] - next[0] * point[1];
    }, 0) / 2;
  }

  function validSimplePlanPolygon(points) {
    if (!Array.isArray(points) || points.length < 3 || !points.every(point => Array.isArray(point) && archNum(point[0]) && archNum(point[1]))) return false;
    if (!Number.isFinite(signedPlanArea(points)) || Math.abs(signedPlanArea(points)) <= 1e-7) return false;
    for (let index = 0; index < points.length; index++) {
      const start = points[index], end = points[(index + 1) % points.length];
      const dx = end[0] - start[0], dz = end[1] - start[1];
      if (!Number.isFinite(Math.hypot(dx, dz)) || Math.hypot(dx, dz) <= 1e-7) return false;
      const next = points[(index + 2) % points.length];
      const nx = next[0] - end[0], nz = next[1] - end[1];
      if (Math.abs(dx * nz - dz * nx) <= 1e-9 && dx * nx + dz * nz < 0) return false;
      for (let other = index + 2; other < points.length; other++) {
        if (index === 0 && other === points.length - 1) continue;
        if (segmentsIntersect2D(start, end, points[other], points[(other + 1) % points.length])) return false;
      }
    }
    return true;
  }

  function orderedPlanSegment(start, end) {
    return start[0] < end[0] || (start[0] === end[0] && start[1] <= end[1]) ? { p: start, q: end } : { p: end, q: start };
  }

  function rectangularLongAxis(points) {
    if (points.length !== 4) return null;
    const edges = points.map((point, index) => [points[(index + 1) % 4][0] - point[0], points[(index + 1) % 4][1] - point[1]]);
    const lengths = edges.map(edge => Math.hypot(...edge));
    if (lengths.some(length => length <= 1e-7)) return null;
    if (edges.some((edge, index) => {
      const next = edges[(index + 1) % 4];
      const nextLength = lengths[(index + 1) % 4];
      return Math.abs(edge[0] * next[0] + edge[1] * next[1]) > Math.max(.02 * lengths[index] * nextLength, .02 * Math.max(lengths[index], nextLength));
    })) return null;
    const centers = points.map((point, index) => [(point[0] + points[(index + 1) % 4][0]) / 2, (point[1] + points[(index + 1) % 4][1]) / 2]);
    const axes = [orderedPlanSegment(centers[0], centers[2]), orderedPlanSegment(centers[1], centers[3])];
    const length = segment => Math.hypot(segment.q[0] - segment.p[0], segment.q[1] - segment.p[1]);
    axes.sort((left, right) => Math.abs(length(right) - length(left)) > 1e-7 ? length(right) - length(left)
      : left.p[0] - right.p[0] || left.p[1] - right.p[1] || left.q[0] - right.q[0] || left.q[1] - right.q[1]);
    return axes[0];
  }

  function resolveIndependentRailingSegments(points) {
    if (!validSimplePlanPolygon(points)) return [];
    const axis = rectangularLongAxis(points);
    if (axis) return [axis];
    return points.map((point, index) => orderedPlanSegment(point, points[(index + 1) % points.length]));
  }

  function railingPostPositions(segment) {
    const length = Math.hypot(segment.q[0] - segment.p[0], segment.q[1] - segment.p[1]);
    const count = Math.max(2, Math.round(length / 1.2) + 1);
    return Array.from({ length: count }, (_, index) => [
      segment.p[0] + (segment.q[0] - segment.p[0]) * index / (count - 1),
      segment.p[1] + (segment.q[1] - segment.p[1]) * index / (count - 1),
    ]);
  }

  function segmentWithinPlanPolygon(start, end, polygon) {
    const dx = end[0] - start[0], dz = end[1] - start[1];
    const lengthSquared = dx * dx + dz * dz;
    const parameters = [0, 1];
    for (let index = 0; index < polygon.length; index++) {
      const a = polygon[index], b = polygon[(index + 1) % polygon.length];
      if (!segmentsIntersect2D(start, end, a, b)) continue;
      const ex = b[0] - a[0], ez = b[1] - a[1];
      const cross = dx * ez - dz * ex;
      if (Math.abs(cross) > 1e-9) {
        const value = ((a[0] - start[0]) * ez - (a[1] - start[1]) * ex) / cross;
        parameters.push(Math.max(0, Math.min(1, value)));
      } else {
        for (const point of [a, b]) parameters.push(Math.max(0, Math.min(1, ((point[0] - start[0]) * dx + (point[1] - start[1]) * dz) / lengthSquared)));
      }
    }
    parameters.sort((left, right) => left - right);
    for (let index = 1; index < parameters.length; index++) {
      if (parameters[index] - parameters[index - 1] <= 1e-9) continue;
      const middle = (parameters[index] + parameters[index - 1]) / 2;
      const point = [start[0] + dx * middle, start[1] + dz * middle];
      if (!pointInPolygon(point, polygon) && polygonEdgeDistance(point, polygon) > 1e-7) return false;
    }
    return true;
  }

  function roomRoofFootprint(points, partial) {
    if (!validSimplePlanPolygon(points)) return { ok: false, reason: '房间轮廓无效（非有限坐标、自交或零面积）' };
    if (!partial) return { ok: true, points: points.map(point => [...point]) };
    const axis = rectangularLongAxis(points);
    const box = boxOf(points);
    const direction = axis ? [axis.q[0] - axis.p[0], axis.q[1] - axis.p[1]] : (box.maxX - box.minX >= box.maxZ - box.minZ ? [1, 0] : [0, 1]);
    const length = Math.hypot(...direction);
    const normal = direction.map(value => value / length);
    const center = axis ? [(axis.p[0] + axis.q[0]) / 2, (axis.p[1] + axis.q[1]) / 2] : [(box.minX + box.maxX) / 2, (box.minZ + box.maxZ) / 2];
    const distance = point => (center[0] - point[0]) * normal[0] + (center[1] - point[1]) * normal[1];
    const clipped = [];
    const append = point => {
      const last = clipped[clipped.length - 1];
      if (!last || Math.hypot(point[0] - last[0], point[1] - last[1]) > 1e-7) clipped.push([...point]);
    };
    let previous = points[points.length - 1], previousDistance = distance(previous);
    for (const point of points) {
      const currentDistance = distance(point);
      if ((previousDistance < 0 && currentDistance > 0) || (previousDistance > 0 && currentDistance < 0)) {
        const ratio = previousDistance / (previousDistance - currentDistance);
        append([previous[0] + (point[0] - previous[0]) * ratio, previous[1] + (point[1] - previous[1]) * ratio]);
      }
      if (currentDistance >= -1e-9) append(point);
      previous = point;
      previousDistance = currentDistance;
    }
    if (clipped.length > 1 && Math.hypot(clipped[0][0] - clipped[clipped.length - 1][0], clipped[0][1] - clipped[clipped.length - 1][1]) <= 1e-7) clipped.pop();
    if (!validSimplePlanPolygon(clipped) || Math.abs(signedPlanArea(clipped)) >= Math.abs(signedPlanArea(points)) - 1e-7 || !clipped.every((point, index) => segmentWithinPlanPolygon(point, clipped[(index + 1) % clipped.length], points))) {
      return { ok: false, reason: '局部屋顶裁切产生断开的区域或无效轮廓，请手动绘制' };
    }
    return { ok: true, points: clipped };
  }

  // Default perimeter wall height of a room: explicit wallHeight first, otherwise the storey height.
  function resolveRoomWallHeight(room, floorHeight) {
    if (archNum(room?.wallHeight) && room.wallHeight >= 0) return room.wallHeight;
    return floorHeight > 0 ? floorHeight : ARCH_DEFAULTS.fallbackFloorHeight;
  }

  // Valid edgeOverrides keyed by edgeIndex (malformed / out-of-range entries are ignored here and
  // reported by the validator).
  function edgeOverrideMap(room) {
    const map = new Map();
    const n = room?.points?.length || 0;
    for (const ov of Array.isArray(room?.edgeOverrides) ? room.edgeOverrides : []) {
      if (!ov || typeof ov !== 'object' || !Number.isInteger(ov.edgeIndex) || ov.edgeIndex < 0 || ov.edgeIndex >= n) continue;
      if (ov.type !== undefined && !EDGE_TYPES.includes(ov.type)) continue;
      map.set(ov.edgeIndex, ov);
    }
    return map;
  }
  const overrideIsBarrier = ov => (ov.type ?? 'wall') !== 'open' && !(archNum(ov.height) && ov.height <= 0);
  const roomHasBarrierOverride = room => [...edgeOverrideMap(room).values()].some(overrideIsBarrier);

  // Per-edge structure of one room: { index, a, b, type: wall|low_wall|railing|open, height, source }.
  // baseHeight (optional) replaces the room default height (used by legacy wallRuns(heightOf) callers).
  function resolveRoomEdges(room, floorHeight, baseHeight) {
    const pts = room?.points || [];
    const n = pts.length;
    if (n < 2) return [];
    const fullH = floorHeight > 0 ? floorHeight : ARCH_DEFAULTS.fallbackFloorHeight;
    const base = archNum(baseHeight) ? baseHeight : resolveRoomWallHeight(room, fullH);
    const open = new Set(Array.isArray(room.openEdges) ? room.openEdges : []);
    const overrides = edgeOverrideMap(room);
    const edges = [];
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      const ov = overrides.get(i);
      let type = 'wall', height = base, source = 'room';
      if (ov) {
        type = ov.type ?? 'wall';
        const fallback = type === 'wall' ? (base > 0 ? base : fullH)
          : type === 'low_wall' ? ARCH_DEFAULTS.lowWallHeight
          : type === 'railing' ? ARCH_DEFAULTS.railingHeight : 0;
        height = type === 'open' ? 0 : (archNum(ov.height) && ov.height >= 0 ? ov.height : fallback);
        source = 'edgeOverrides';
      } else if (open.has(i)) {
        type = 'open'; height = 0; source = 'openEdges';
      } else if (!(base > 0)) {
        type = 'open'; height = 0; source = 'wallHeight';
      }
      if (!(height > 0)) { type = 'open'; height = 0; }
      edges.push({ index: i, a, b, type, height, source });
    }
    return edges;
  }

  // Edge indices with no barrier at all — the drop-in replacement for reading room.openEdges in
  // passability / overlook analysis. Legacy maps resolve exactly to their openEdges list; a
  // wallHeight:0 room that carries barrier overrides (e.g. a railing) lists every other edge.
  function roomOpenEdgeList(room) {
    const n = room?.points?.length || 0;
    const overrides = edgeOverrideMap(room);
    const set = new Set();
    for (const i of Array.isArray(room?.openEdges) ? room.openEdges : []) {
      if (Number.isInteger(i) && i >= 0 && i < n && !(overrides.has(i) && overrideIsBarrier(overrides.get(i)))) set.add(i);
    }
    for (const [i, ov] of overrides) if (!overrideIsBarrier(ov)) set.add(i);
    if (room?.wallHeight === 0 && roomHasBarrierOverride(room)) {
      for (let i = 0; i < n; i++) if (!(overrides.has(i) && overrideIsBarrier(overrides.get(i)))) set.add(i);
    }
    return [...set].sort((a, b) => a - b);
  }

  // True when the room has no perimeter barrier on any edge (legacy `wallHeight === 0` semantics).
  const roomIsWallless = room => room?.wallHeight === 0 && !roomHasBarrierOverride(room);

  // Collinear room edges on one floor merged into continuous wall runs.
  // heightOf(room) → the room's default wall height (0 = open room); per-edge type / height comes
  // from resolveRoomEdges (openEdges + edgeOverrides). Overlapping edges of neighbouring rooms are
  // merged once: the stronger structure wins (wall > low_wall > railing), then the taller one, so a
  // shared boundary never produces two walls. Runs: { a, b, height, type, rooms }.
  function wallRuns(rooms, heightOf = () => 1, opts = {}) {
    const lines = new Map();
    for (const room of rooms) {
      if (!room.points?.length) continue;
      const base = heightOf(room);
      const floorH = typeof opts.floorHeightOf === 'function' ? opts.floorHeightOf(room) : (archNum(opts.floorHeight) ? opts.floorHeight : base);
      for (const edge of resolveRoomEdges(room, floorH, archNum(base) ? base : undefined)) {
        if (edge.type === 'open') continue;
        const { a, b } = edge;
        const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (length < .15) continue;
        let angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
        if (angle < 0) angle += Math.PI;
        if (angle >= Math.PI - 1e-6) angle -= Math.PI;
        const ux = Math.cos(angle), uz = Math.sin(angle);
        const offset = -a[0] * uz + a[1] * ux;
        const key = `${angle.toFixed(3)}|${offset.toFixed(2)}`;
        const t1 = a[0] * ux + a[1] * uz, t2 = b[0] * ux + b[1] * uz;
        if (!lines.has(key)) lines.set(key, { ux, uz, offset, spans: [] });
        lines.get(key).spans.push({ s: Math.min(t1, t2), e: Math.max(t1, t2), height: edge.height, type: edge.type, room: room.id });
      }
    }
    const runs = [];
    const better = (m, n) => !n || (EDGE_TYPE_RANK[m.type] - EDGE_TYPE_RANK[n.type] || m.height - n.height) > 0;
    for (const { ux, uz, offset, spans } of lines.values()) {
      const at = t => [t * ux - offset * uz, t * uz + offset * ux];
      // Elementary intervals between every span endpoint; each takes its dominant span.
      const cuts = [...new Set(spans.flatMap(sp => [sp.s, sp.e]))].sort((m, n) => m - n);
      const pieces = [];
      for (let i = 0; i + 1 < cuts.length; i++) {
        const s = cuts[i], e = cuts[i + 1];
        if (e - s < 1e-6) continue;
        const mid = (s + e) / 2;
        let best = null;
        const roomIds = [];
        for (const sp of spans) {
          if (sp.s - 1e-6 > mid || sp.e + 1e-6 < mid) continue;
          if (better(sp, best)) best = sp;
          if (sp.room && !roomIds.includes(sp.room)) roomIds.push(sp.room);
        }
        if (best) pieces.push({ s, e, height: best.height, type: best.type, rooms: roomIds });
      }
      let current = null;
      const flush = () => current && runs.push({ a: at(current.s), b: at(current.e), height: current.height, type: current.type, rooms: current.rooms });
      for (const piece of pieces) {
        if (current && piece.s <= current.e + .05 && piece.type === current.type && Math.abs(piece.height - current.height) < 1e-6) {
          current.e = Math.max(current.e, piece.e);
          for (const id of piece.rooms) if (!current.rooms.includes(id)) current.rooms.push(id);
        } else {
          flush();
          current = { ...piece, rooms: [...piece.rooms] };
        }
      }
      flush();
    }
    return runs;
  }

  // Openings (doors or windows) lying on run a→b, as [start, end, item] distances along it.
  // Doors and windows share this single locator so their cut positions can never disagree.
  function doorCuts(a, b, doors) {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < .15) return { length, cuts: [] };
    const ux = (b[0] - a[0]) / length, uz = (b[1] - a[1]) / length;
    const offset = p => Math.abs((p[0] - a[0]) * uz - (p[1] - a[1]) * ux);
    const along = p => (p[0] - a[0]) * ux + (p[1] - a[1]) * uz;
    const cuts = [];
    for (const door of doors) {
      const [p, q] = door.points;
      if (offset(p) > .35 || offset(q) > .35) continue;
      let t1 = Math.min(along(p), along(q)), t2 = Math.max(along(p), along(q));
      if (t2 - t1 < (door.width || 0)) {
        const mid = (t1 + t2) / 2;
        t1 = mid - door.width / 2;
        t2 = mid + door.width / 2;
      }
      if (t2 > 0 && t1 < length) cuts.push([Math.max(0, t1), Math.min(length, t2), door]);
    }
    return { length, cuts: cuts.sort((m, n) => m[0] - n[0]) };
  }
  const openingCuts = doorCuts;

  // Door clear height: doors[].height (capped by the host wall), default 2.4 m.
  function resolveDoorClearHeight(door, wallHeight) {
    const h = archNum(door?.height) && door.height > 0 ? door.height : ARCH_DEFAULTS.doorClearHeight;
    return wallHeight > 0 ? Math.min(h, wallHeight) : h;
  }

  // Window vertical band { sill, head, height } clamped into its host wall height.
  function resolveWindowBand(win, wallHeight) {
    const sill = Math.max(0, archNum(win?.sillHeight) ? win.sillHeight : ARCH_DEFAULTS.windowSillHeight);
    const height = archNum(win?.height) && win.height > 0 ? win.height : ARCH_DEFAULTS.windowHeight;
    const top = wallHeight > 0 ? wallHeight : sill + height;
    const s = Math.min(sill, top);
    const head = Math.min(top, sill + height);
    return { sill: s, head, height: Math.max(0, head - s), exceeds: sill + height > top + .02 };
  }

  // Vertical pieces of ONE wall run after cutting its doors (full opening + lintel above the clear
  // height) and windows (solid sill below + glass band + solid head above). Windows only cut solid
  // walls (wall / low_wall); a window overlapping a door is ignored (the door wins).
  // pieces: { part: wall|lintel|sill|head, p, q, bottom, top }
  // openings: { kind: door|window, item, p, q, bottom, top }
  function wallRunPieces(run, doors = [], windows = []) {
    const { a, b, height } = run;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < .15) return { length, pieces: [], openings: [] };
    const ux = (b[0] - a[0]) / length, uz = (b[1] - a[1]) / length;
    const at = t => [a[0] + ux * t, a[1] + uz * t];
    const doorList = openingCuts(a, b, doors).cuts.map(([s, e, item]) => ({ s, e, item, kind: 'door' }));
    const winList = (run.type === 'railing' ? [] : openingCuts(a, b, windows).cuts)
      .map(([s, e, item]) => ({ s, e, item, kind: 'window' }))
      .filter(w => !doorList.some(d => w.s < d.e - .05 && w.e > d.s + .05));
    const cuts = [...doorList, ...winList].filter(c => c.e - c.s > .05).sort((m, n) => m.s - n.s);
    const pieces = [], openings = [];
    let t = 0;
    for (const cut of cuts) {
      if (cut.s - t > .1) pieces.push({ part: 'wall', p: at(t), q: at(cut.s), bottom: 0, top: height });
      t = Math.max(t, cut.e);
    }
    if (length - t > .1) pieces.push({ part: 'wall', p: at(t), q: at(length), bottom: 0, top: height });
    for (const cut of cuts) {
      const p = at(cut.s), q = at(cut.e);
      if (cut.kind === 'door') {
        const clear = resolveDoorClearHeight(cut.item, height);
        if (clear < height - .02) pieces.push({ part: 'lintel', p, q, bottom: clear, top: height, doorId: cut.item.id });
        openings.push({ kind: 'door', item: cut.item, p, q, bottom: 0, top: clear });
      } else {
        const band = resolveWindowBand(cut.item, height);
        if (band.sill > .02) pieces.push({ part: 'sill', p, q, bottom: 0, top: band.sill, windowId: cut.item.id });
        if (band.head < height - .02) pieces.push({ part: 'head', p, q, bottom: band.head, top: height, windowId: cut.item.id });
        if (band.height > .02) openings.push({ kind: 'window', item: cut.item, p, q, bottom: band.sill, top: band.head });
      }
    }
    return { length, pieces, openings };
  }

  // Whole-floor wall layout: typed runs + vertical pieces + door / window openings, from the
  // unified height rules. hostHeight maps door / window id → the wall height it sits in.
  function buildWallLayout(data, floorId, opts = {}) {
    const floorHeight = floorHeightIn(data, floorId);
    const rooms = (opts.rooms || (data?.rooms || []).filter(room => room.floorId === floorId)).filter(room => room.points?.length >= 3);
    const doors = opts.doors || (data?.doors || []).filter(door => door.floorId === floorId && door.points?.length === 2);
    const windows = opts.windows || (data?.windows || []).filter(win => win.floorId === floorId && win.points?.length === 2);
    const runs = wallRuns(rooms, room => resolveRoomWallHeight(room, floorHeight), { floorHeight });
    const pieces = [], openings = [], hostHeight = new Map(), hostType = new Map();
    runs.forEach((run, runIndex) => {
      const res = wallRunPieces(run, doors, windows);
      for (const piece of res.pieces) pieces.push({ ...piece, runIndex, type: run.type, runHeight: run.height });
      for (const opening of res.openings) {
        openings.push({ ...opening, runIndex, type: run.type, runHeight: run.height });
        if (!hostHeight.has(opening.item.id) || hostHeight.get(opening.item.id) < run.height) {
          hostHeight.set(opening.item.id, run.height);
          hostType.set(opening.item.id, run.type);
        }
      }
    });
    const unplacedWindows = windows.filter(win => !hostHeight.has(win.id)).map(win => win.id);
    return { floorId, floorHeight, runs, pieces, openings, hostHeight, hostType, unplacedWindows };
  }

  // How much of a room's footprint is overhead-covered, and by what: roof objects (objects[].kind
  // "roof" present in their active state) and the floor slab of any room on a higher floor.
  // Returns { ratio, roofRatio, slabRatio, ceilingY, ceilingHeight, roofIds, upperRoomIds }.
  function resolveRoomCover(data, room, opts = {}) {
    const pts = room?.points;
    const empty = { ratio: 0, roofRatio: 0, slabRatio: 0, ceilingY: null, ceilingHeight: null, roofIds: [], upperRoomIds: [] };
    if (!Array.isArray(pts) || pts.length < 3) return empty;
    const elevOf = id => {
      const f = (data?.floors || []).find(item => item.id === id);
      return f && archNum(f.elevation) ? f.elevation : 0;
    };
    const elev = elevOf(room.floorId);
    const floorH = floorHeightIn(data, room.floorId);
    const roofs = [];
    for (const obj of data?.objects || []) {
      if (obj.kind !== 'roof' || !Array.isArray(obj.points) || obj.points.length < 3) continue;
      const cur = resolveObject(obj, opts.overrides || {});
      if (cur.present === false || !cur.points?.length) continue;
      const baseY = elevOf(cur.floorId ?? obj.floorId) + (archNum(cur.baseHeight) ? cur.baseHeight : 0);
      if (baseY <= elev + .3) continue;
      roofs.push({ id: obj.id, points: cur.points, box: boxOf(cur.points), baseY });
    }
    const uppers = (data?.rooms || []).filter(other => other.id !== room.id && Array.isArray(other.points) && other.points.length >= 3 && elevOf(other.floorId) > elev + .3)
      .map(other => ({ id: other.id, points: other.points, box: boxOf(other.points), baseY: elevOf(other.floorId) }));
    const box = boxOf(pts);
    const w = Math.max(.5, box.maxX - box.minX), d = Math.max(.5, box.maxZ - box.minZ);
    const step = Math.max(.4, Math.min(2, Math.sqrt(w * d) / 14));
    let inside = 0, covered = 0, byRoof = 0, bySlab = 0;
    const roofIds = new Set(), upperIds = new Set();
    // Height of the nearest overhead element at each sample → the dominant one is the room ceiling
    // (a double-height hall with a mezzanine keeps its main roof as the ceiling).
    const heightVotes = new Map();
    const hit = (list, p) => list.filter(item => p[0] >= item.box.minX && p[0] <= item.box.maxX && p[1] >= item.box.minZ && p[1] <= item.box.maxZ && pointInPolygon(p, item.points));
    for (let x = box.minX + step / 2; x < box.maxX; x += step) {
      for (let z = box.minZ + step / 2; z < box.maxZ; z += step) {
        const p = [x, z];
        if (!pointInPolygon(p, pts)) continue;
        inside += 1;
        const r = hit(roofs, p), u = hit(uppers, p);
        if (r.length) byRoof += 1;
        if (u.length) bySlab += 1;
        if (r.length || u.length) covered += 1;
        for (const item of r) roofIds.add(item.id);
        for (const item of u) upperIds.add(item.id);
        for (const item of [...r, ...u]) {
          const key = Math.round((item.baseY - elev) * 20) / 20;
          heightVotes.set(key, (heightVotes.get(key) || 0) + 1);
        }
      }
    }
    if (!inside) return empty;
    let ceilingHeight = null, bestVotes = -1;
    for (const [height, votes] of [...heightVotes].sort((m, n) => m[0] - n[0])) {
      if (votes > bestVotes) { bestVotes = votes; ceilingHeight = height; }
    }
    return {
      ratio: Number((covered / inside).toFixed(3)),
      roofRatio: Number((byRoof / inside).toFixed(3)),
      slabRatio: Number((bySlab / inside).toFixed(3)),
      ceilingY: ceilingHeight === null ? null : Number((elev + ceilingHeight).toFixed(3)),
      ceilingHeight,
      overheadHeights: [...heightVotes.keys()].sort((m, n) => m - n),
      floorHeight: floorH,
      roofIds: [...roofIds],
      upperRoomIds: [...upperIds],
    };
  }

  // Architectural summary of a room for editors / AI / export: declared semantics + resolved geometry.
  function resolveRoomArchitecture(data, room, opts = {}) {
    const floorHeight = floorHeightIn(data, room?.floorId);
    const edges = resolveRoomEdges(room, floorHeight);
    const cover = opts.cover === false ? null : resolveRoomCover(data, room, opts);
    const counts = { wall: 0, low_wall: 0, railing: 0, open: 0 };
    for (const edge of edges) counts[edge.type] += 1;
    return {
      id: room?.id,
      spaceType: SPACE_TYPES.includes(room?.spaceType) ? room.spaceType : null,
      roofCoverage: ROOF_COVERAGES.includes(room?.roofCoverage) ? room.roofCoverage : null,
      declared: Boolean(room?.spaceType || room?.roofCoverage),
      floorHeight,
      wallHeight: resolveRoomWallHeight(room, floorHeight),
      ceilingHeight: archNum(room?.ceilingHeight) ? room.ceilingHeight : (cover?.ceilingHeight ?? null),
      ceilingDeclared: archNum(room?.ceilingHeight),
      edges,
      edgeCounts: counts,
      cover,
    };
  }

  // Wall pieces left on run a→b after cutting out every door lying on it.
  function wallSpans(a, b, doors) {
    const { length, cuts } = doorCuts(a, b, doors);
    if (length < .15) return [];
    const ux = (b[0] - a[0]) / length, uz = (b[1] - a[1]) / length;
    const spans = [];
    let t = 0;
    for (const [c1, c2] of cuts) {
      if (c1 - t > .1) spans.push([t, c1]);
      t = Math.max(t, c2);
    }
    if (length - t > .1) spans.push([t, length]);
    return spans.map(([s, e]) => [[a[0] + ux * s, a[1] + uz * s], [a[0] + ux * e, a[1] + uz * e]]);
  }

  // Which direction the stair climbs toward (its "to" end), supporting 8 compass angles (45° steps).
  // stairs[].bottom wins; otherwise the side touching a room on the target floor; otherwise the long axis.
  function stairSide(stair, box, roomsByFloor, elevationOf) {
    const cx = (box.minX + box.maxX) / 2, cz = (box.minZ + box.maxZ) / 2;
    const makeSide = dir => {
      const [ux, uz] = DIR8_VEC[dir];
      const isDiagonal = Math.abs(ux) > 0.1 && Math.abs(uz) > 0.1;
      const axis = Math.abs(ux) >= Math.abs(uz) ? 'x' : 'z';
      const sign = axis === 'x' ? (ux >= 0 ? 1 : -1) : (uz >= 0 ? 1 : -1);
      return { axis, sign, ux, uz, dir, isDiagonal };
    };
    if (DIR8_VEC[stair.bottom]) {
      const climbsUp = elevationOf(stair.toFloorId) >= elevationOf(stair.fromFloorId);
      return makeSide(climbsUp ? OPPOSITE[stair.bottom] : stair.bottom);
    }
    const cardinalProbes = [
      { dir: 'E', probe: [box.maxX + .6, cz] },
      { dir: 'W', probe: [box.minX - .6, cz] },
      { dir: 'N', probe: [cx, box.maxZ + .6] },
      { dir: 'S', probe: [cx, box.minZ - .6] },
    ];
    const touches = (floorId, p) => (roomsByFloor.get(floorId) || []).some(room => pointInPolygon(p, room.points));
    let bestDir = null, bestScore = 0;
    for (const item of cardinalProbes) {
      const score = (touches(stair.toFloorId, item.probe) ? 2 : 0) - (touches(stair.fromFloorId, item.probe) ? 1 : 0);
      if (score > bestScore) { bestDir = item.dir; bestScore = score; }
    }
    return makeSide(bestDir || (box.maxX - box.minX >= box.maxZ - box.minZ ? 'E' : 'N'));
  }

  // Rotate a stair's rectangular footprint cleanly to align its length with the new 8-direction `bottom`,
  // preserving center, length, and width without AABB drift.
  function rotateStairPoints(stair, newBottom, oldBottom = null, overrideLen = null, overrideWid = null) {
    if (!stair || !Array.isArray(stair.points) || stair.points.length < 3) return null;
    if (!DIR8_VEC[newBottom]) return null;
    const pts = stair.points;
    let cx = 0, cz = 0;
    for (const p of pts) { cx += p[0]; cz += p[1]; }
    cx /= pts.length;
    cz /= pts.length;
    const prevSide = DIR8_VEC[oldBottom] ? oldBottom : (DIR8_VEC[stair.bottom] ? stair.bottom : null);
    let len = Number(overrideLen), wid = Number(overrideWid);
    if (!Number.isFinite(len) || !Number.isFinite(wid) || len <= 0 || wid <= 0) {
      if (prevSide) {
        const [oux, ouz] = DIR8_VEC[OPPOSITE[prevSide]];
        const ovx = -ouz, ovz = oux;
        let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
        for (const p of pts) {
          const u = (p[0] - cx) * oux + (p[1] - cz) * ouz;
          const v = (p[0] - cx) * ovx + (p[1] - cz) * ovz;
          if (u < uMin) uMin = u;
          if (u > uMax) uMax = u;
          if (v < vMin) vMin = v;
          if (v > vMax) vMax = v;
        }
        if (!Number.isFinite(len) || len <= 0) len = Math.max(0.8, uMax - uMin);
        if (!Number.isFinite(wid) || wid <= 0) wid = Math.max(0.6, vMax - vMin);
      } else {
        const b = boxOf(pts);
        const dx = b.maxX - b.minX, dz = b.maxZ - b.minZ;
        if (!Number.isFinite(len) || len <= 0) len = Math.max(0.8, Math.max(dx, dz));
        if (!Number.isFinite(wid) || wid <= 0) wid = Math.max(0.6, Math.min(dx, dz));
      }
    }
    const [nux, nuz] = DIR8_VEC[OPPOSITE[newBottom]];
    const nvx = -nuz, nvz = nux;
    const hl = len / 2, hw = wid / 2;
    const r2 = v => Number(v.toFixed(2));
    return [
      [r2(cx - nux * hl - nvx * hw), r2(cz - nuz * hl - nvz * hw)],
      [r2(cx + nux * hl - nvx * hw), r2(cz + nuz * hl - nvz * hw)],
      [r2(cx + nux * hl + nvx * hw), r2(cz + nuz * hl + nvz * hw)],
      [r2(cx - nux * hl + nvx * hw), r2(cz - nuz * hl + nvz * hw)],
    ];
  }

  /* Walking distance to the nearest source over a grid of the floor.
     Walkable = inside a room and not inside a solid object. Moving between two
     different rooms is only allowed where a door is; inside a room you move freely
     (8-neighbour Dijkstra). Result rows run north→south (row 0 = bounds.maxZ).
     dist: -1 = not walkable, Infinity = walkable but no path to any source. */
  function distanceField({ rooms, doors = [], solids = [], sources = [], bounds, cell }) {
    const nx = Math.max(1, Math.ceil((bounds.maxX - bounds.minX) / cell));
    const nz = Math.max(1, Math.ceil((bounds.maxZ - bounds.minZ) / cell));
    const roomBoxes = rooms.map(room => ({ points: room.points, box: boxOf(room.points) }));
    const solidBoxes = solids.map(solid => ({ points: solid.points, box: boxOf(solid.points) }));
    const inside = (list, x, z) => list.findIndex(item => x >= item.box.minX && x <= item.box.maxX && z >= item.box.minZ && z <= item.box.maxZ && pointInPolygon([x, z], item.points));
    const centre = (i, j) => [bounds.minX + (i + .5) * cell, bounds.maxZ - (j + .5) * cell];
    const roomAt = new Int32Array(nx * nz).fill(-1);
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const [x, z] = centre(i, j);
        const room = inside(roomBoxes, x, z);
        if (room >= 0 && inside(solidBoxes, x, z) < 0) roomAt[j * nx + i] = room;
      }
    }
    const reach = Math.max(cell * .8, .35);
    const viaDoor = (p, q) => {
      const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      return doors.some(door => door.points?.length === 2 && segmentDistance(mid, door.points[0], door.points[1]) <= reach);
    };
    const dist = new Float64Array(nx * nz).fill(Infinity);
    for (let k = 0; k < dist.length; k++) if (roomAt[k] < 0) dist[k] = -1;

    // Binary heap of [distance, index].
    const heap = [];
    const push = (d, k) => {
      heap.push([d, k]);
      for (let n = heap.length - 1; n > 0;) {
        const parent = (n - 1) >> 1;
        if (heap[parent][0] <= heap[n][0]) break;
        [heap[parent], heap[n]] = [heap[n], heap[parent]];
        n = parent;
      }
    };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        for (let n = 0; ;) {
          const l = n * 2 + 1, r = l + 1;
          let m = n;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === n) break;
          [heap[m], heap[n]] = [heap[n], heap[m]];
          n = m;
        }
      }
      return top;
    };

    // Seed: every walkable cell inside a source polygon, else the nearest walkable cell.
    // A source may carry a starting distance `d` (e.g. a stair coming from another floor).
    const seeded = [];
    let start = 0;
    const seed = k => { if (start < dist[k]) { dist[k] = start; push(start, k); } };
    for (const source of sources) {
      let any = false;
      start = source.d || 0;
      if (source.points?.length >= 3) {
        const box = boxOf(source.points);
        for (let j = 0; j < nz; j++) {
          for (let i = 0; i < nx; i++) {
            const [x, z] = centre(i, j);
            if (roomAt[j * nx + i] < 0 || x < box.minX || x > box.maxX || z < box.minZ || z > box.maxZ) continue;
            if (pointInPolygon([x, z], source.points)) { seed(j * nx + i); any = true; }
          }
        }
      }
      if (!any) {
        const target = source.point || (source.points?.length ? [
          source.points.reduce((sum, p) => sum + p[0], 0) / source.points.length,
          source.points.reduce((sum, p) => sum + p[1], 0) / source.points.length,
        ] : null);
        if (!target) continue;
        let best = -1, bestD = cell * 4;
        for (let k = 0; k < dist.length; k++) {
          if (roomAt[k] < 0) continue;
          const [x, z] = centre(k % nx, Math.floor(k / nx));
          const d = Math.hypot(x - target[0], z - target[1]);
          if (d < bestD) { bestD = d; best = k; }
        }
        if (best >= 0) { seed(best); any = true; }
      }
      seeded.push(any);
    }

    const steps = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
    while (heap.length) {
      const [d, k] = pop();
      if (d > dist[k]) continue;
      const i = k % nx, j = Math.floor(k / nx);
      for (const [di, dj, cost] of steps) {
        const ni = i + di, nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= nx || nj >= nz) continue;
        const n = nj * nx + ni;
        if (roomAt[n] < 0) continue;
        if (di && dj && (roomAt[j * nx + ni] < 0 || roomAt[nj * nx + i] < 0)) continue; // no corner cutting
        if (roomAt[n] !== roomAt[k] && !viaDoor(centre(i, j), centre(ni, nj))) continue;
        const next = d + cost * cell;
        if (next < dist[n]) { dist[n] = next; push(next, n); }
      }
    }
    let max = 0, unreachable = 0, walkable = 0;
    for (const d of dist) {
      if (d < 0) continue;
      walkable += 1;
      if (d === Infinity) unreachable += 1;
      else if (d > max) max = d;
    }
    return { nx, nz, cell, bounds: { minX: bounds.minX, maxX: bounds.minX + nx * cell, minZ: bounds.maxZ - nz * cell, maxZ: bounds.maxZ }, dist, max, walkable, unreachable, seeded };
  }

  // Smallest reachable distance inside a polygon (else at the cell nearest its centroid).
  function minInPolygon(field, polygon) {
    const box = boxOf(polygon);
    let best = Infinity;
    for (let j = 0; j < field.nz; j++) {
      const z = field.bounds.maxZ - (j + .5) * field.cell;
      if (z < box.minZ || z > box.maxZ) continue;
      for (let i = 0; i < field.nx; i++) {
        const x = field.bounds.minX + (i + .5) * field.cell;
        if (x < box.minX || x > box.maxX || !pointInPolygon([x, z], polygon)) continue;
        const d = field.dist[j * field.nx + i];
        if (d >= 0 && d < best) best = d;
      }
    }
    if (best < Infinity) return best;
    const cx = polygon.reduce((sum, p) => sum + p[0], 0) / polygon.length, cz = polygon.reduce((sum, p) => sum + p[1], 0) / polygon.length;
    for (let ring = 0; ring <= 4 && best === Infinity; ring++) {
      for (const [ox, oz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const d = sampleField(field, cx + ox * ring * field.cell, cz + oz * ring * field.cell);
        if (d !== null && d < best) best = d;
      }
    }
    return best;
  }

  // Distance at a plan point (nearest cell), or null outside the grid / not walkable.
  function sampleField(field, x, z) {
    const i = Math.floor((x - field.bounds.minX) / field.cell), j = Math.floor((field.bounds.maxZ - z) / field.cell);
    if (i < 0 || j < 0 || i >= field.nx || j >= field.nz) return null;
    const d = field.dist[j * field.nx + i];
    return d < 0 ? null : d;
  }

  /* meta.proximity: which nodes of each rule are connected (same rules as the spec's
     "邻近规则" section and its Python reference implementation):
     anchor = footprint centroid at floor elevation + baseHeight + height / 2 (enemies:
     centre at floor elevation + player height / 2); connected when the 3D distance is
     ≤ radius and, with lineOfSight, the plan segment crosses no wall of either end's
     floor (per room edge; open doors cut, closed doors count as wall) and no solid,
     present non-node object whose vertical range overlaps the anchors' height range.
     near = pairs within radius × 1.25 that are not connected ('gap' or 'blocked').
     overrides maps object id → state id and door id → 'open' / 'closed'. */
  const strictCross = (a, b, c, d) => {
    const cross = (o, p, q) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
    const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
    return ((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) && ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS));
  };

  function insidePolygon(p, pts) {
    let inside = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
    return inside;
  }

  const segmentHitsPolygon = (a, b, pts) =>
    pts.some((p, i) => strictCross(a, b, p, pts[(i + 1) % pts.length])) || insidePolygon(a, pts) || insidePolygon(b, pts);

  function proximityWalls(data, overrides) {
    const floorHeight = new Map((data.floors || []).map(floor => [floor.id, floor.height]));
    const out = new Map();
    const add = (floorId, segment) => {
      if (!out.has(floorId)) out.set(floorId, []);
      out.get(floorId).push(segment);
    };
    for (const room of data.rooms || []) {
      const floorId = room.floorId;
      // Same per-edge resolution as the 3D view / walk collision (wallHeight + openEdges + edgeOverrides).
      const edges = resolveRoomEdges(room, floorHeight.get(floorId) > 0 ? floorHeight.get(floorId) : ARCH_DEFAULTS.fallbackFloorHeight);
      for (const edge of edges) {
        if (edge.type === 'open') continue;
        const { a, b } = edge;
        const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (length < .15) continue;
        const ux = (b[0] - a[0]) / length, uz = (b[1] - a[1]) / length;
        const cuts = [];
        for (const door of data.doors || []) {
          if (door.floorId !== floorId || (overrides[door.id] ?? door.initial ?? 'open') !== 'open') continue;
          const [p, q] = door.points;
          if ([p, q].some(pt => Math.abs((pt[0] - a[0]) * uz - (pt[1] - a[1]) * ux) > .35)) continue;
          let [t1, t2] = [p, q].map(pt => (pt[0] - a[0]) * ux + (pt[1] - a[1]) * uz).sort((m, n) => m - n);
          if (t2 - t1 < (door.width ?? 0)) {
            const mid = (t1 + t2) / 2;
            t1 = mid - door.width / 2;
            t2 = mid + door.width / 2;
          }
          if (t2 > 0 && t1 < length) cuts.push([Math.max(0, t1), Math.min(length, t2)]);
        }
        let t = 0;
        for (const [c1, c2] of cuts.sort((m, n) => m[0] - n[0] || m[1] - n[1])) {
          if (c1 - t > .1) add(floorId, [[a[0] + ux * t, a[1] + uz * t], [a[0] + ux * c1, a[1] + uz * c1]]);
          t = Math.max(t, c2);
        }
        if (length - t > .1) add(floorId, [[a[0] + ux * t, a[1] + uz * t], [b[0], b[1]]]);
      }
    }
    return out;
  }

  function proximityGraph(data, overrides = {}) {
    const elevation = new Map((data.floors || []).map(floor => [floor.id, floor.elevation]));
    const playerHeight = data.meta?.player?.height;
    const walls = proximityWalls(data, overrides);
    const round2 = value => Number(value.toFixed(2));
    return (data.meta?.proximity || []).map(rule => {
      const kinds = new Set(rule.kinds || []), enemyTypes = new Set(rule.enemyTypes || []);
      const lineOfSight = rule.lineOfSight ?? true;
      const nodes = new Map(), blockers = [];
      for (const object of data.objects || []) {
        const current = resolveObject(object, overrides, data);
        if (current.present === false) continue;
        const floorId = object.kind === 'wall' ? current.floorId ?? object.floorId : object.floorId;
        const base = elevation.get(floorId) + current.baseHeight;
        const height = object.kind === 'wall' ? current.height : current.height || defaultHeight(object.kind);
        const pts = current.points;
        if (kinds.has(object.kind)) {
          const anchor = [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length, base + height / 2];
          nodes.set(object.id, { id: object.id, type: 'object', floorId, anchor });
        } else if (current.solid === true && (object.kind !== 'wall' || height > 0)) {
          blockers.push({ id: object.id, pts, bottom: base, top: base + height });
        }
      }
      for (const enemy of data.enemies || []) {
        if (!enemyTypes.has(enemy.enemyType)) continue;
        nodes.set(enemy.id, { id: enemy.id, type: 'enemy', floorId: enemy.floorId, anchor: [enemy.center[0], enemy.center[1], elevation.get(enemy.floorId) + playerHeight / 2] });
      }
      const ids = [...nodes.keys()].sort();
      const links = [], near = [];
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          const A = nodes.get(ids[i]), B = nodes.get(ids[j]);
          const [pa, pb] = [A.anchor, B.anchor];
          const distance = Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]);
          if (distance > rule.radius * NEAR_FACTOR) continue;
          const blockedBy = [];
          if (lineOfSight) {
            const floors = [...new Set([A.floorId, B.floorId])].sort();
            if (floors.some(floorId => (walls.get(floorId) || []).some(([s, e]) => strictCross(pa, pb, s, e)))) blockedBy.push('wall');
            const low = Math.min(pa[2], pb[2]), high = Math.max(pa[2], pb[2]);
            for (const blocker of blockers) {
              if (blocker.top > low && blocker.bottom < high && segmentHitsPolygon(pa, pb, blocker.pts)) blockedBy.push(blocker.id);
            }
          }
          const entry = { a: ids[i], b: ids[j], distance: round2(distance) };
          if (distance <= rule.radius && !blockedBy.length) links.push(entry);
          else near.push({ ...entry, reason: distance > rule.radius ? 'gap' : 'blocked', blockers: blockedBy });
        }
      }
      return { id: rule.id, name: rule.name, radius: rule.radius, nodes: ids.map(id => nodes.get(id)), links, near };
    });
  }

  const round2 = value => Number(value.toFixed(2));
  const cloneJson = value => JSON.parse(JSON.stringify(value));
  const polyCenter = pts => [
    pts.reduce((s, p) => s + p[0], 0) / pts.length,
    pts.reduce((s, p) => s + p[1], 0) / pts.length,
  ];
  const rectPoints = (cx, cz, w, d) => {
    const x0 = round2(cx - w / 2), x1 = round2(cx + w / 2);
    const z0 = round2(cz - d / 2), z1 = round2(cz + d / 2);
    return [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  };
  const isAxisRect = pts => {
    if (!Array.isArray(pts) || pts.length !== 4) return false;
    const xs = new Set(pts.map(p => round2(p[0])));
    const zs = new Set(pts.map(p => round2(p[1])));
    return xs.size === 2 && zs.size === 2;
  };

  function nearestPointOnSegment(p, a, b) {
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const lenSq = dx * dx + dz * dz;
    const t = lenSq ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / lenSq)) : 0;
    const proj = [a[0] + t * dx, a[1] + t * dz];
    return { t, point: proj, dist: Math.hypot(p[0] - proj[0], p[1] - proj[1]), len: Math.sqrt(lenSq) };
  }

  function segmentPolygonDist(a, b, polygon) {
    if (pointInPolygon(a, polygon) || pointInPolygon(b, polygon)) return 0;
    let best = Infinity;
    for (let i = 0; i < polygon.length; i++) {
      const p = polygon[i], q = polygon[(i + 1) % polygon.length];
      if (strictCross(a, b, p, q)) return 0;
      best = Math.min(best, segmentDistance(a, p, q), segmentDistance(b, p, q), segmentDistance(p, a, b), segmentDistance(q, a, b));
    }
    return best;
  }

  function sharedRoomEdge(ptsA, ptsB, maxGap = .65) {
    let best = null;
    for (let i = 0; i < ptsA.length; i++) {
      const a1 = ptsA[i], a2 = ptsA[(i + 1) % ptsA.length];
      const lenA = Math.hypot(a2[0] - a1[0], a2[1] - a1[1]);
      if (lenA < .2) continue;
      const ux = (a2[0] - a1[0]) / lenA, uz = (a2[1] - a1[1]) / lenA;
      for (let j = 0; j < ptsB.length; j++) {
        const b1 = ptsB[j], b2 = ptsB[(j + 1) % ptsB.length];
        const lenB = Math.hypot(b2[0] - b1[0], b2[1] - b1[1]);
        if (lenB < .2) continue;
        const vx = (b2[0] - b1[0]) / lenB, vz = (b2[1] - b1[1]) / lenB;
        if (Math.abs(ux * vx + uz * vz) < .98) continue; // not collinear
        const perp1 = Math.abs((b1[0] - a1[0]) * uz - (b1[1] - a1[1]) * ux);
        const perp2 = Math.abs((b2[0] - a1[0]) * uz - (b2[1] - a1[1]) * ux);
        if (Math.max(perp1, perp2) > maxGap) continue;
        const proj = p => (p[0] - a1[0]) * ux + (p[1] - a1[1]) * uz;
        const s0 = Math.max(0, Math.min(proj(b1), proj(b2)));
        const s1 = Math.min(lenA, Math.max(proj(b1), proj(b2)));
        const span = s1 - s0;
        if (span >= .35 && (!best || span > best.span)) {
          // Place along the midpoint line between the two parallel edges.
          const offset = ((b1[0] - a1[0]) * (-uz) + (b1[1] - a1[1]) * ux) * .5;
          const ptAt = s => [round2(a1[0] + ux * s - uz * offset), round2(a1[1] + uz * s + ux * offset)];
          best = { span, s0, s1, ux, uz, ptAt };
        }
      }
    }
    return best;
  }

  function parseAttach(attach) {
    if (!attach) return null;
    if (typeof attach === 'string') {
      const m = attach.trim().match(/^(northOf|southOf|eastOf|westOf|north|south|east|west|[NSEW])\s*:\s*(.+)$/i);
      if (!m) return null;
      const side = m[1][0].toUpperCase();
      return { to: m[2].trim(), side, align: 'center', gap: 0 };
    }
    if (typeof attach === 'object') {
      const rawSide = String(attach.side || attach.dir || 'E').trim().toUpperCase();
      const side = ['N', 'S', 'E', 'W'].includes(rawSide[0]) ? rawSide[0] : 'E';
      return {
        to: attach.to,
        side,
        align: attach.align || 'center',
        gap: Number.isFinite(attach.gap) ? attach.gap : 0,
        at: Array.isArray(attach.at) && attach.at.length === 2 ? attach.at : null,
      };
    }
    return null;
  }

  // Expands relative room definitions (size + attach) and shared-edge doors (between: [a, b])
  // into standard AI_MAP_SPEC v1 polygons/segments. Standard rooms/doors pass through unchanged.
  function expandRelativeLayout(input) {
    if (!input || typeof input !== 'object') return input;
    const data = cloneJson(input);
    const rooms = Array.isArray(data.rooms) ? data.rooms : [];
    const doors = Array.isArray(data.doors) ? data.doors : [];
    const defaultFloor = data.floors?.[0]?.id;
    let expandedAny = false;

    const roomById = new Map(rooms.map(r => [r.id, r]));
    const resolved = new Set(rooms.filter(r => Array.isArray(r.points) && r.points.length >= 3).map(r => r.id));

    for (const room of rooms) {
      if (!room.floorId && defaultFloor) room.floorId = defaultFloor;
      if (resolved.has(room.id)) continue;
      if (!room.status) room.status = 'planned';
      const w = Number(Array.isArray(room.size) ? room.size[0] : (room.w ?? room.width));
      const d = Number(Array.isArray(room.size) ? room.size[1] : (room.d ?? room.depth ?? room.height));
      if (!(w > 0 && d > 0)) continue;
      const spec = parseAttach(room.attach);
      if (spec?.at) {
        room.points = rectPoints(spec.at[0], spec.at[1], w, d);
        resolved.add(room.id);
        expandedAny = true;
      } else if (!spec || !spec.to) {
        const at = Array.isArray(room.at) && room.at.length === 2 ? room.at : [0, 0];
        room.points = rectPoints(at[0], at[1], w, d);
        resolved.add(room.id);
        expandedAny = true;
      }
    }

    const boxOverlap = (A, B) => Math.max(0, Math.min(A.maxX, B.maxX) - Math.max(A.minX, B.minX)) * Math.max(0, Math.min(A.maxZ, B.maxZ) - Math.max(A.minZ, B.minZ));
    for (let pass = 0; pass < rooms.length; pass++) {
      let progress = false;
      for (const room of rooms) {
        if (resolved.has(room.id)) continue;
        const w = Number(Array.isArray(room.size) ? room.size[0] : (room.w ?? room.width));
        const d = Number(Array.isArray(room.size) ? room.size[1] : (room.d ?? room.depth ?? room.height));
        const spec = parseAttach(room.attach);
        if (!(w > 0 && d > 0) || !spec?.to) continue;
        const anchor = roomById.get(spec.to);
        if (!anchor || !Array.isArray(anchor.points) || anchor.points.length < 3) continue;
        const b = boxOf(anchor.points);
        const acx = (b.minX + b.maxX) / 2, acz = (b.minZ + b.maxZ) / 2;
        let cx = acx, cz = acz;
        const alignOffset = (span, anchorSpan, mode) => {
          if (mode === 'start') return -(anchorSpan - span) / 2;
          if (mode === 'end') return (anchorSpan - span) / 2;
          return 0;
        };
        if (spec.side === 'E') {
          cx = b.maxX + spec.gap + w / 2;
          cz = acz + alignOffset(d, b.maxZ - b.minZ, spec.align);
        } else if (spec.side === 'W') {
          cx = b.minX - spec.gap - w / 2;
          cz = acz + alignOffset(d, b.maxZ - b.minZ, spec.align);
        } else if (spec.side === 'N') {
          cz = b.maxZ + spec.gap + d / 2;
          cx = acx + alignOffset(w, b.maxX - b.minX, spec.align);
        } else {
          cz = b.minZ - spec.gap - d / 2;
          cx = acx + alignOffset(w, b.maxX - b.minX, spec.align);
        }
        // Push outward along attachment axis if touching an already-placed same-floor room.
        const dirX = spec.side === 'E' ? 1 : (spec.side === 'W' ? -1 : 0);
        const dirZ = spec.side === 'N' ? 1 : (spec.side === 'S' ? -1 : 0);
        for (let step = 0; step < 12; step++) {
          const candBox = { minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2 };
          const hit = rooms.find(other => other.id !== room.id && other.floorId === room.floorId && Array.isArray(other.points) && other.points.length >= 3 && boxOverlap(candBox, boxOf(other.points)) > .5);
          if (!hit) break;
          const hb = boxOf(hit.points);
          if (dirX > 0) cx = hb.maxX + w / 2;
          else if (dirX < 0) cx = hb.minX - w / 2;
          else if (dirZ > 0) cz = hb.maxZ + d / 2;
          else cz = hb.minZ - d / 2;
        }
        room.points = rectPoints(cx, cz, w, d);
        delete room.size;
        delete room.attach;
        resolved.add(room.id);
        expandedAny = true;
        progress = true;
      }
      if (!progress) break;
    }

    for (const door of doors) {
      if (!door.floorId && Array.isArray(door.between) && door.between[0]) door.floorId = roomById.get(door.between[0])?.floorId || defaultFloor;
      if (!door.floorId && defaultFloor) door.floorId = defaultFloor;
      if (Array.isArray(door.points) && door.points.length === 2) continue;
      if (!Array.isArray(door.between) || door.between.length < 2) continue;
      const roomA = roomById.get(door.between[0]), roomB = roomById.get(door.between[1]);
      if (!roomA?.points || !roomB?.points) continue;
      const edge = sharedRoomEdge(roomA.points, roomB.points);
      if (!edge) continue;
      const width = Number(door.width) > 0 ? Number(door.width) : 2;
      door.width = width;
      const at = Number.isFinite(door.at) ? Math.max(0, Math.min(1, door.at)) : .5;
      const half = Math.min(width, edge.span) / 2;
      const midS = Math.max(edge.s0 + half, Math.min(edge.s1 - half, edge.s0 + edge.span * at));
      door.points = [edge.ptAt(midS - half), edge.ptAt(midS + half)];
      delete door.between;
      delete door.at;
      expandedAny = true;
    }

    // Windows use the same relative placement: between: [roomA, roomB] (shared edge) or
    // onEdge: { roomId, edgeIndex } (an exterior facade edge), plus at (0..1) along that edge.
    for (const win of Array.isArray(data.windows) ? data.windows : []) {
      const hostId = Array.isArray(win.between) ? win.between[0] : win.onEdge?.roomId;
      if (!win.floorId && hostId) win.floorId = roomById.get(hostId)?.floorId || defaultFloor;
      if (!win.floorId && defaultFloor) win.floorId = defaultFloor;
      if (Array.isArray(win.points) && win.points.length === 2) continue;
      let edge = null;
      if (Array.isArray(win.between) && win.between.length >= 2) {
        const roomA = roomById.get(win.between[0]), roomB = roomById.get(win.between[1]);
        if (roomA?.points && roomB?.points) edge = sharedRoomEdge(roomA.points, roomB.points);
      } else if (win.onEdge && Number.isInteger(win.onEdge.edgeIndex)) {
        const host = roomById.get(win.onEdge.roomId);
        const pts = host?.points;
        if (Array.isArray(pts) && pts.length >= 3 && win.onEdge.edgeIndex >= 0 && win.onEdge.edgeIndex < pts.length) {
          const a = pts[win.onEdge.edgeIndex], b = pts[(win.onEdge.edgeIndex + 1) % pts.length];
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (len > .2) edge = { s0: 0, s1: len, span: len, ptAt: s => [round2(a[0] + (b[0] - a[0]) * s / len), round2(a[1] + (b[1] - a[1]) * s / len)] };
        }
      }
      if (!edge) continue;
      const width = Number(win.width) > 0 ? Number(win.width) : 1.6;
      win.width = width;
      const at = Number.isFinite(win.at) ? Math.max(0, Math.min(1, win.at)) : .5;
      const half = Math.min(width, edge.span) / 2;
      const midS = Math.max(edge.s0 + half, Math.min(edge.s1 - half, edge.s0 + edge.span * at));
      win.points = [edge.ptAt(midS - half), edge.ptAt(midS + half)];
      delete win.between;
      delete win.onEdge;
      delete win.at;
      expandedAny = true;
    }

    if (expandedAny && rooms.some(r => Array.isArray(r.points) && r.points.length >= 3)) {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const room of rooms) {
        for (const p of room.points || []) {
          minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
          minZ = Math.min(minZ, p[1]); maxZ = Math.max(maxZ, p[1]);
        }
      }
      if (Number.isFinite(minX)) {
        if (data.schemaVersion === undefined) data.schemaVersion = 1;
        data.meta = data.meta || {};
        if (!data.meta.units) data.meta.units = 'm';
        const b = data.meta.bounds;
        if (!b) data.meta.bounds = { minX: round2(minX - 4), maxX: round2(maxX + 4), minZ: round2(minZ - 4), maxZ: round2(maxZ + 4) };
        else {
          b.minX = round2(Math.min(b.minX, minX - 2));
          b.maxX = round2(Math.max(b.maxX, maxX + 2));
          b.minZ = round2(Math.min(b.minZ, minZ - 2));
          b.maxZ = round2(Math.max(b.maxZ, maxZ + 2));
        }
      }
    }
    return data;
  }

  // Deterministic geometric cleanup for AI-generated drafts:
  // 1) separates slight accidental axis-aligned room overlaps,
  // 2) snaps slightly detached doors onto the nearest same-floor room edge,
  // 3) nudges stateless blocking solid props clear of routes where space allows.
  function snapAndClearGeometry(input, opts = {}) {
    const data = cloneJson(input);
    const fixes = [];
    const maxNudge = opts.maxNudge ?? 2.5;
    const doorSnapMax = opts.doorSnapMax ?? 1.25;
    const rooms = data.rooms || [];
    const objects = data.objects || [];
    const enemies = data.enemies || [];
    const doors = data.doors || [];
    const routes = data.routes || [];
    const bounds = data.meta?.bounds;

    // 1. Resolve small accidental overlaps between axis-aligned rectangular rooms.
    for (let i = 0; i < rooms.length; i++) {
      for (let j = i + 1; j < rooms.length; j++) {
        const a = rooms[i], b = rooms[j];
        if (a.floorId !== b.floorId || !isAxisRect(a.points) || !isAxisRect(b.points)) continue;
        const A = boxOf(a.points), B = boxOf(b.points);
        const ox = Math.min(A.maxX, B.maxX) - Math.max(A.minX, B.minX);
        const oz = Math.min(A.maxZ, B.maxZ) - Math.max(A.minZ, B.minZ);
        if (ox <= 0 || oz <= 0 || ox * oz <= .5) continue;
        const areaA = (A.maxX - A.minX) * (A.maxZ - A.minZ), areaB = (B.maxX - B.minX) * (B.maxZ - B.minZ);
        if (ox * oz > Math.min(areaA, areaB) * .85) continue; // skip intentional nested courtyards
        const minPen = Math.min(ox, oz);
        if (minPen > maxNudge) continue;
        let dx = 0, dz = 0;
        if (ox <= oz) dx = ((B.minX + B.maxX) >= (A.minX + A.maxX) ? (A.maxX - B.minX) : (A.minX - B.maxX));
        else dz = ((B.minZ + B.maxZ) >= (A.minZ + A.maxZ) ? (A.maxZ - B.minZ) : (A.minZ - B.maxZ));
        dx = round2(dx); dz = round2(dz);
        if (!dx && !dz) continue;
        const insideOldB = p => p[0] >= B.minX - .05 && p[0] <= B.maxX + .05 && p[1] >= B.minZ - .05 && p[1] <= B.maxZ + .05;
        b.points = b.points.map(([x, z]) => [round2(x + dx), round2(z + dz)]);
        for (const obj of objects) {
          if (obj.floorId === b.floorId && Array.isArray(obj.points) && obj.points.length && insideOldB(polyCenter(obj.points))) {
            obj.points = obj.points.map(([x, z]) => [round2(x + dx), round2(z + dz)]);
          }
        }
        for (const enemy of enemies) {
          if (enemy.floorId === b.floorId && (enemy.roomId === b.id || (Array.isArray(enemy.center) && insideOldB(enemy.center)))) {
            enemy.center = [round2(enemy.center[0] + dx), round2(enemy.center[1] + dz)];
          }
        }
        fixes.push({ kind: 'room-unoverlap', id: b.id, dx, dz });
      }
    }

    // 2. Snap detached doors back onto the nearest room boundary edge on the same floor.
    for (const door of doors) {
      if (!Array.isArray(door.points) || door.points.length !== 2) continue;
      const mid = [(door.points[0][0] + door.points[1][0]) / 2, (door.points[0][1] + door.points[1][1]) / 2];
      let best = null;
      for (const room of rooms) {
        if (room.floorId !== door.floorId || !Array.isArray(room.points) || room.points.length < 3) continue;
        for (let i = 0; i < room.points.length; i++) {
          const a = room.points[i], b = room.points[(i + 1) % room.points.length];
          const hit = nearestPointOnSegment(mid, a, b);
          if (hit.len < .2) continue;
          if (!best || hit.dist < best.dist) best = { ...hit, a, b };
        }
      }
      if (!best || best.dist <= .02 || best.dist > doorSnapMax) continue;
      const ux = (best.b[0] - best.a[0]) / best.len, uz = (best.b[1] - best.a[1]) / best.len;
      const half = Math.min(door.width || 1.2, best.len) / 2;
      const centerS = Math.max(half, Math.min(best.len - half, best.t * best.len));
      door.points = [
        [round2(best.a[0] + ux * (centerS - half)), round2(best.a[1] + uz * (centerS - half))],
        [round2(best.a[0] + ux * (centerS + half)), round2(best.a[1] + uz * (centerS + half))],
      ];
      fixes.push({ kind: 'door-snap', id: door.id, dist: round2(best.dist) });
    }

    // 3. Push stateless solid blocking objects just clear of routes inside their room.
    const radius = Number(data.meta?.player?.radius) || 0;
    const playerHeight = Number(data.meta?.player?.height) || 0;
    if (radius > 0) {
      const floorElev = new Map((data.floors || []).map(f => [f.id, Number(f.elevation) || 0]));
      const inBounds = ([x, z]) => !bounds || (x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ);
      for (const object of objects) {
        if (object.solid !== true || (Array.isArray(object.states) && object.states.length) || !Array.isArray(object.points) || object.points.length < 3) continue;
        if (playerHeight > 0 && Number(object.baseHeight) >= playerHeight) continue;
        const objLow = (floorElev.get(object.floorId) || 0) + (Number(object.baseHeight) || 0);
        const wallHeight = object.kind === 'wall' ? resolveIndependentWallHeight(data, object) : null;
        if (wallHeight === 0) continue;
        const objHigh = wallHeight !== null ? objLow + wallHeight : (Number(object.height) > 0 ? objLow + Number(object.height) : Infinity);
        const hostRoom = rooms.find(r => r.floorId === object.floorId && Array.isArray(r.points) && pointInPolygon(polyCenter(object.points), r.points));
        const collidingSegs = pts => {
          const hits = [];
          for (const route of routes) {
            if (route.floorId !== object.floorId || !Array.isArray(route.points) || route.points.length < 2) continue;
            const rLevel = floorElev.get(route.floorId) || 0;
            const heights = route.points.map(p => (p.length === 3 ? p[2] : rLevel));
            for (let i = 1; i < route.points.length; i++) {
              const segLow = Math.min(heights[i - 1], heights[i]);
              const segHigh = Math.max(heights[i - 1], heights[i]) + playerHeight;
              if (segHigh <= objLow || segLow >= objHigh) continue;
              const d = segmentPolygonDist(route.points[i - 1], route.points[i], pts);
              if (d < radius - 1e-6) hits.push({ routeId: route.id, a: route.points[i - 1], b: route.points[i], d });
            }
          }
          return hits;
        };
        const isLegalPos = pts => pts.every(inBounds) && (!hostRoom || pts.every(p => pointInPolygon(p, hostRoom.points)));
        const initialHits = collidingSegs(object.points);
        if (initialHits.length) {
          const hit = initialHits[0];
          const rx = hit.b[0] - hit.a[0], rz = hit.b[1] - hit.a[1];
          const rl = Math.hypot(rx, rz) || 1;
          const px = -rz / rl, pz = rx / rl;
          const targetClear = radius + .16;
          const projs = object.points.map(([x, z]) => (x - hit.a[0]) * px + (z - hit.a[1]) * pz);
          const minS = Math.min(...projs), maxS = Math.max(...projs);
          const pushPos = targetClear - minS;
          const pushNeg = targetClear + maxS;
          const cands = [
            { dx: round2(px * pushPos), dz: round2(pz * pushPos) },
            { dx: round2(-px * pushNeg), dz: round2(-pz * pushNeg) },
          ];
          let chosen = cands
            .map(c => ({ ...c, dist: Math.hypot(c.dx, c.dz), moved: object.points.map(([x, z]) => [round2(x + c.dx), round2(z + c.dz)]) }))
            .filter(c => isLegalPos(c.moved) && collidingSegs(c.moved).length === 0)
            .sort((a, b) => a.dist - b.dist)[0] || null;
          if (!chosen) {
            // Fall back to a deterministic minimum-displacement grid search when multiple route segments corner the object.
            const maxR = Math.max(maxNudge, 3.0);
            const grid = [];
            for (let gdx = -maxR; gdx <= maxR + 1e-6; gdx += 0.4) {
              for (let gdz = -maxR; gdz <= maxR + 1e-6; gdz += 0.4) {
                const dist = Math.hypot(gdx, gdz);
                if (dist > 0.1 && dist <= maxR) grid.push({ dx: round2(gdx), dz: round2(gdz), dist });
              }
            }
            grid.sort((a, b) => a.dist - b.dist);
            for (const g of grid) {
              const moved = object.points.map(([x, z]) => [round2(x + g.dx), round2(z + g.dz)]);
              if (isLegalPos(moved) && collidingSegs(moved).length === 0) {
                chosen = { ...g, moved };
                break;
              }
            }
          }
          if (chosen) {
            object.points = chosen.moved;
            fixes.push({ kind: 'route-clear', id: object.id, routeId: hit.routeId, dx: chosen.dx, dz: chosen.dz });
          } else {
            // Partial fallback along a single normal if full clearance doesn't exist within maxNudge.
            const partial = cands
              .map(c => ({ ...c, dist: Math.hypot(c.dx, c.dz), moved: object.points.map(([x, z]) => [round2(x + c.dx), round2(z + c.dz)]) }))
              .filter(c => isLegalPos(c.moved) && segmentPolygonDist(hit.a, hit.b, c.moved) >= radius)
              .sort((a, b) => collidingSegs(a.moved).length - collidingSegs(b.moved).length || a.dist - b.dist)[0];
            if (partial) {
              object.points = partial.moved;
              fixes.push({ kind: 'route-clear', id: object.id, routeId: hit.routeId, dx: partial.dx, dz: partial.dz });
            }
          }
        }
      }
    }
    return { data, fixes };
  }

  // Ensures meta.bounds encloses all geometric coordinates in data with optional padding.
  function ensureBoundsCover(data, pad = 2) {
    if (!data?.meta?.bounds) return data;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    const visitPt = p => {
      if (!Array.isArray(p) || p.length < 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return;
      minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
      minZ = Math.min(minZ, p[1]); maxZ = Math.max(maxZ, p[1]);
    };
    for (const key of ['rooms', 'objects', 'doors', 'windows', 'routes', 'stairs', 'water']) {
      for (const item of data[key] || []) (item.points || []).forEach(visitPt);
    }
    for (const enemy of data.enemies || []) visitPt(enemy.center);
    for (const note of data.reviewNotes || []) visitPt(note.at);
    if (data.terrain && typeof data.terrain === 'object') {
      for (const s of data.terrain.surfaces || []) {
        (s.points || []).forEach(visitPt);
        if (s.mesh && Array.isArray(s.mesh.vertices)) {
          for (const v of s.mesh.vertices) {
            if (Array.isArray(v) && v.length >= 3) visitPt([v[0], v[2]]);
          }
        }
        if (s.heightfield && Array.isArray(s.heightfield.origin)) {
          const hf = s.heightfield;
          const ox = Number(hf.origin[0]) || 0, oz = Number(hf.origin[1]) || 0;
          const cs = Number(hf.cellSize) || 1;
          const cols = Math.max(1, Number(hf.cols) || 1), rows = Math.max(1, Number(hf.rows) || 1);
          visitPt([ox, oz]);
          visitPt([ox + (cols - 1) * cs, oz + (rows - 1) * cs]);
        }
      }
      for (const sp of data.terrain.splines || []) (sp.points || []).forEach(visitPt);
    }
    for (const item of data.art || []) {
      if (Array.isArray(item?.position)) visitPt([item.position[0], item.position[1]]);
      if (item?.scatter && Array.isArray(item.scatter.areaPolygon)) item.scatter.areaPolygon.forEach(visitPt);
    }
    for (const item of data.vfx || []) {
      if (Array.isArray(item?.position)) visitPt([item.position[0], item.position[1]]);
    }
    for (const node of data.storyNodes || []) {
      if (Array.isArray(node?.position)) visitPt([node.position[0], node.position[1]]);
    }
    if (!Number.isFinite(minX)) return data;
    const b = data.meta.bounds;
    if (minX < b.minX) b.minX = round2(minX - pad);
    if (maxX > b.maxX) b.maxX = round2(maxX + pad);
    if (minZ < b.minZ) b.minZ = round2(minZ - pad);
    if (maxZ > b.maxZ) b.maxZ = round2(maxZ + pad);
    return data;
  }

  // Applies a partial AI patch ({ patch: {...} } or bare { upsertRooms, ... }) onto baseData.
  function isPlainObject(v) {
    return Boolean(v && typeof v === 'object' && !Array.isArray(v));
  }

  // Deep field-level merge for entities: unmentioned fields stay intact, explicit `null` or `_unset` deletes fields,
  // nested plain objects (triggerConfig, movable, player, climb, jump, designIntent) merge recursively, arrays replace atomically when provided.
  function mergeEntityFields(existing, incoming, { replace = false } = {}) {
    if (!isPlainObject(incoming)) return incoming;
    const forceReplace = replace || incoming._replace === true;
    const unsetList = Array.isArray(incoming._unset) ? incoming._unset : [];
    const base = (!forceReplace && isPlainObject(existing)) ? cloneJson(existing) : {};
    for (const [k, v] of Object.entries(incoming)) {
      if (k === '_replace' || k === '_unset') continue;
      if (v === undefined) continue;
      if (v === null) {
        delete base[k];
      } else if (!forceReplace && isPlainObject(v) && isPlainObject(base[k])) {
        base[k] = mergeEntityFields(base[k], v, { replace: false });
      } else {
        base[k] = cloneJson(v);
      }
    }
    for (const key of unsetList) {
      if (typeof key === 'string' && key) delete base[key];
    }
    if (!forceReplace) {
      // If caller supplies relative layout keys (between/attach/size/at[]/inRoom) without explicit points,
      // drop stale cached points so resolveRelativeMap recomputes exact geometry cleanly.
      const hasRelPoly = !('points' in incoming) && (
        incoming.between !== undefined ||
        incoming.attach !== undefined ||
        incoming.size !== undefined ||
        Array.isArray(incoming.at) ||
        incoming.inRoom !== undefined
      );
      if (hasRelPoly) delete base.points;
      const hasRelCenter = !('center' in incoming) && (incoming.anchor !== undefined || incoming.offset !== undefined);
      if (hasRelCenter) delete base.center;
    }
    return base;
  }

  function applyAiPatch(baseData, payload, opts = {}) {
    const patch = payload?.patch && typeof payload.patch === 'object' ? payload.patch : payload;
    const next = cloneJson(baseData);
    const defaultReplace = opts.mergeMode === 'replace' || patch.mergeMode === 'replace';
    const replaceIds = new Set(Array.isArray(patch.replaceIds) ? patch.replaceIds : []);
    const changeLog = [];

    if (isPlainObject(patch.meta)) {
      const metaReplace = defaultReplace && patch.meta._replace === true;
      next.meta = mergeEntityFields(next.meta || {}, patch.meta, { replace: metaReplace });
      changeLog.push({ op: metaReplace ? 'replace' : 'merge', collection: 'meta', id: 'meta', fields: Object.keys(patch.meta).filter(k => !k.startsWith('_')) });
    }
    if (Array.isArray(patch.floors)) {
      next.floors = cloneJson(patch.floors);
      changeLog.push({ op: 'replace_collection', collection: 'floors', id: '*', fields: ['floors'] });
    } else if (Array.isArray(patch.upsertFloors) || Array.isArray(patch.replaceFloors)) {
      const fl = Array.isArray(next.floors) ? [...next.floors] : [];
      const fIdx = new Map(fl.map((item, idx) => [item.id, idx]));
      const applyFloorItems = (items, forceRep) => {
        for (const item of items || []) {
          if (item?.id && fIdx.has(item.id)) {
            const rep = forceRep || defaultReplace || replaceIds.has(item.id) || item._replace === true;
            fl[fIdx.get(item.id)] = mergeEntityFields(fl[fIdx.get(item.id)], item, { replace: rep });
            changeLog.push({ op: rep ? 'replace' : 'merge', collection: 'floors', id: item.id, fields: Object.keys(item).filter(k => !k.startsWith('_')) });
          } else if (item) {
            fl.push(mergeEntityFields({}, item, { replace: true }));
            if (item.id) fIdx.set(item.id, fl.length - 1);
            changeLog.push({ op: 'create', collection: 'floors', id: item.id || null, fields: Object.keys(item).filter(k => !k.startsWith('_')) });
          }
        }
      };
      applyFloorItems(patch.upsertFloors, false);
      applyFloorItems(patch.replaceFloors, true);
      fl.sort((a, b) => (a.elevation ?? 0) - (b.elevation ?? 0));
      next.floors = fl;
    }
    const remove = new Set(Array.isArray(patch.removeIds) ? patch.removeIds : []);
    if (remove.size) {
      for (const rid of remove) changeLog.push({ op: 'remove', collection: '*', id: rid, fields: [] });
    }
    // Cascade room deletions to enemies bound to deleted rooms so patch never leaves orphan enemy-room-unknown errors.
    if (remove.size && Array.isArray(next.enemies)) {
      for (const e of next.enemies) {
        if (remove.has(e.roomId)) remove.add(e.id);
      }
    }
    const collections = [
      ['rooms', patch.upsertRooms || patch.rooms, patch.replaceRooms],
      ['objects', patch.upsertObjects || patch.objects, patch.replaceObjects],
      ['enemies', patch.upsertEnemies || patch.enemies, patch.replaceEnemies],
      ['doors', patch.upsertDoors || patch.doors, patch.replaceDoors],
      ['windows', patch.upsertWindows || patch.windows, patch.replaceWindows],
      ['routes', patch.upsertRoutes || patch.routes, patch.replaceRoutes],
      ['stairs', patch.upsertStairs || patch.stairs, patch.replaceStairs],
      ['water', patch.upsertWater || patch.water, patch.replaceWater],
      ['links', patch.upsertLinks || patch.links, patch.replaceLinks],
      ['events', patch.upsertEvents || patch.events, patch.replaceEvents],
      ['art', patch.upsertArt || patch.art, patch.replaceArt],
      ['vfx', patch.upsertVfx || patch.vfx, patch.replaceVfx],
      ['storyNodes', patch.upsertStoryNodes || patch.storyNodes, patch.replaceStoryNodes],
      ['cutscenes', patch.upsertCutscenes || patch.cutscenes, patch.replaceCutscenes],
    ];
    if (isPlainObject(patch.terrain) || Array.isArray(patch.upsertTerrainSurfaces) || Array.isArray(patch.replaceTerrainSurfaces) || Array.isArray(patch.upsertTerrainSplines) || Array.isArray(patch.replaceTerrainSplines) || (remove.size && isPlainObject(next.terrain))) {
      const curTerrain = isPlainObject(next.terrain) ? cloneJson(next.terrain) : { surfaces: [], splines: [] };
      if (isPlainObject(patch.terrain)) {
        const repT = defaultReplace || patch.terrain._replace === true;
        if (repT) {
          Object.keys(curTerrain).forEach(k => delete curTerrain[k]);
          Object.assign(curTerrain, mergeEntityFields({}, patch.terrain, { replace: true }));
        } else {
          for (const [tk, tv] of Object.entries(patch.terrain)) {
            if (tk === 'surfaces' || tk === 'splines' || tk.startsWith('_')) continue;
            curTerrain[tk] = cloneJson(tv);
          }
        }
        changeLog.push({ op: repT ? 'replace' : 'merge', collection: 'terrain', id: 'terrain', fields: Object.keys(patch.terrain).filter(k => !k.startsWith('_')) });
      }
      const patchSub = (subKey, upserts, reps) => {
        const list = Array.isArray(curTerrain[subKey]) ? curTerrain[subKey].filter(item => !remove.has(item.id)) : [];
        const byId = new Map(list.map((item, idx) => [item.id, idx]));
        const runItems = (items, forceRep) => {
          if (!Array.isArray(items)) return;
          for (const item of items) {
            if (!item) continue;
            if (item.id && byId.has(item.id)) {
              const rep = forceRep || defaultReplace || replaceIds.has(item.id) || item._replace === true;
              list[byId.get(item.id)] = mergeEntityFields(list[byId.get(item.id)], item, { replace: rep });
              changeLog.push({ op: rep ? 'replace' : 'merge', collection: `terrain.${subKey}`, id: item.id, fields: Object.keys(item).filter(k => !k.startsWith('_')) });
            } else {
              const cleanItem = mergeEntityFields({}, item, { replace: true });
              list.push(cleanItem);
              if (cleanItem?.id) byId.set(cleanItem.id, list.length - 1);
              changeLog.push({ op: 'create', collection: `terrain.${subKey}`, id: cleanItem?.id || null, fields: Object.keys(item).filter(k => !k.startsWith('_')) });
            }
          }
        };
        runItems(upserts, false);
        runItems(reps, true);
        if (list.length || Array.isArray(curTerrain[subKey])) curTerrain[subKey] = list;
      };
      patchSub('surfaces', patch.upsertTerrainSurfaces || (isPlainObject(patch.terrain) ? patch.terrain.surfaces : null), patch.replaceTerrainSurfaces);
      patchSub('splines', patch.upsertTerrainSplines || (isPlainObject(patch.terrain) ? patch.terrain.splines : null), patch.replaceTerrainSplines);
      next.terrain = curTerrain;
    }
    for (const [key, updates, replacements] of collections) {
      const hadKey = Array.isArray(next[key]) || Array.isArray(updates) || Array.isArray(replacements);
      if (!hadKey) continue;
      const list = Array.isArray(next[key]) ? next[key].filter(item => !remove.has(item.id)) : [];
      const byId = new Map(list.map((item, idx) => [item.id, idx]));
      const applyList = (items, forceRep) => {
        if (!Array.isArray(items)) return;
        for (const item of items) {
          if (!item) continue;
          if (item.id && byId.has(item.id)) {
            const rep = forceRep || defaultReplace || replaceIds.has(item.id) || item._replace === true;
            list[byId.get(item.id)] = mergeEntityFields(list[byId.get(item.id)], item, { replace: rep });
            changeLog.push({ op: rep ? 'replace' : 'merge', collection: key, id: item.id, fields: Object.keys(item).filter(k => !k.startsWith('_')) });
          } else {
            const cleanItem = mergeEntityFields({}, item, { replace: true });
            list.push(cleanItem);
            if (cleanItem?.id) byId.set(cleanItem.id, list.length - 1);
            changeLog.push({ op: 'create', collection: key, id: cleanItem?.id || null, fields: Object.keys(item).filter(k => !k.startsWith('_')) });
          }
        }
      };
      applyList(updates, false);
      applyList(replacements, true);
      next[key] = list;
    }
    // Keep links, events & reviewNotes referentially intact after removeIds deletions.
    if (remove.size && Array.isArray(next.links)) {
      next.links = next.links
        .filter(link => !remove.has(link.id))
        .map(link => ({
          ...link,
          from: Array.isArray(link.from) ? link.from.filter(id => !remove.has(id)) : [],
          to: Array.isArray(link.to) ? link.to.filter(t => t && !remove.has(t.id)) : [],
        }))
        .filter(link => link.from.length && link.to.length);
    }
    if (remove.size && Array.isArray(next.events)) {
      next.events = next.events
        .filter(ev => !remove.has(ev.id))
        .map(ev => ({
          ...ev,
          from: Array.isArray(ev.from) ? ev.from.filter(id => !remove.has(id)) : [],
          actions: Array.isArray(ev.actions)
            ? ev.actions.filter(a => a && !remove.has(a.targetId) && !remove.has(a.toRoomId) && !remove.has(a.roomId))
            : [],
        }))
        .filter(ev => ev.from.length && ev.actions.length);
    }
    if (remove.size && Array.isArray(next.reviewNotes)) {
      next.reviewNotes = next.reviewNotes.filter(note => !remove.has(note.id) && (!note.targetId || !remove.has(note.targetId)));
    }
    const expanded = ensureBoundsCover(expandRelativeLayout(next));
    const res = opts.autoSnap === false ? { data: expanded, fixes: [] } : snapAndClearGeometry(expanded, opts);
    if (res.data.terrain?.surfaces?.length && JSON.stringify(baseData.terrain) !== JSON.stringify(res.data.terrain)) {
      root.WorkbenchTerrain.regroundEntitiesOnTerrain(res.data);
    }
    if (root.WorkbenchNextGen && typeof root.WorkbenchNextGen.invalidateAffectedStoryReviews === 'function') {
      root.WorkbenchNextGen.invalidateAffectedStoryReviews(baseData, res.data, changeLog);
    }
    return { ...res, changeLog };
  }

  // Builds a minimal neighborhood slice + issues + reviewNotes + active designIntent + nearby links/events for focused AI edits.
  function buildAiEditContext(data, { selectedId = null, notes = [], validation = null, hops = 2 } = {}) {
    const clampedHops = Number.isInteger(hops) ? Math.max(1, Math.min(4, hops)) : 2;
    const rooms = data?.rooms || [];
    const roomById = new Map(rooms.map(r => [r.id, r]));
    const adj = new Map(rooms.map(r => [r.id, new Set()]));
    const boxes = new Map(rooms.filter(r => r.points?.length >= 3).map(r => [r.id, boxOf(r.points)]));
    for (let i = 0; i < rooms.length; i++) {
      for (let j = i + 1; j < rooms.length; j++) {
        const a = rooms[i], b = rooms[j];
        if (a.floorId !== b.floorId) continue;
        const A = boxes.get(a.id), B = boxes.get(b.id);
        if (!A || !B) continue;
        const near = Math.min(A.maxX, B.maxX) >= Math.max(A.minX, B.minX) - 1.2 && Math.min(A.maxZ, B.maxZ) >= Math.max(A.minZ, B.minZ) - 1.2;
        if (near) { adj.get(a.id).add(b.id); adj.get(b.id).add(a.id); }
      }
    }
    const roomContaining = (floorId, pt) => rooms.find(r => (!floorId || r.floorId === floorId) && Array.isArray(r.points) && pointInPolygon(pt, r.points))?.id || null;
    const seeds = new Set();
    const resolveToRoom = (id, depth = 0) => {
      if (!id || depth > 2) return;
      if (roomById.has(id)) { seeds.add(id); return; }
      const obj = (data.objects || []).find(o => o.id === id);
      if (obj?.points?.length) { const r = roomContaining(obj.floorId, polyCenter(obj.points)); if (r) seeds.add(r); return; }
      const enemy = (data.enemies || []).find(e => e.id === id);
      if (enemy?.roomId) { seeds.add(enemy.roomId); return; }
      const door = (data.doors || []).find(d => d.id === id);
      if (door?.points?.length === 2) {
        const mid = [(door.points[0][0] + door.points[1][0]) / 2, (door.points[0][1] + door.points[1][1]) / 2];
        for (const r of rooms) {
          if (r.floorId !== door.floorId || !r.points?.length) continue;
          if (r.points.some((p, i) => segmentDistance(mid, p, r.points[(i + 1) % r.points.length]) <= .8)) seeds.add(r.id);
        }
        return;
      }
      const stair = (data.stairs || []).find(st => st.id === id);
      if (stair?.points?.length) {
        const c = polyCenter(stair.points);
        const r1 = roomContaining(stair.fromFloorId, c); if (r1) seeds.add(r1);
        const r2 = roomContaining(stair.toFloorId, c); if (r2) seeds.add(r2);
        return;
      }
      const link = (data.links || []).find(l => l.id === id);
      if (link) {
        (link.from || []).forEach(fid => resolveToRoom(fid, depth + 1));
        (link.to || []).forEach(t => resolveToRoom(t?.id, depth + 1));
        return;
      }
      const ev = (data.events || []).find(e => e.id === id);
      if (ev) {
        (ev.from || []).forEach(fid => resolveToRoom(fid, depth + 1));
        (ev.actions || []).forEach(a => {
          resolveToRoom(a?.targetId, depth + 1);
          resolveToRoom(a?.toRoomId, depth + 1);
          resolveToRoom(a?.roomId, depth + 1);
        });
      }
    };
    resolveToRoom(selectedId);
    for (const note of notes) {
      if (note.targetId) resolveToRoom(note.targetId);
      else if (Array.isArray(note.at)) { const r = roomContaining(note.floorId, note.at); if (r) seeds.add(r); }
    }
    const spatialWarnCodes = new Set(['door-off-boundary', 'room-overlap', 'route-clearance', 'door-narrow']);
    const issues = [
      ...(validation?.errors || []).map(e => ({ level: 'error', code: e.code, id: e.id || null, msg: e.msg })),
      ...(validation?.warnings || []).filter(w => spatialWarnCodes.has(w.code) || (selectedId && w.id === selectedId)).map(w => ({ level: 'warning', code: w.code, id: w.id || null, msg: w.msg })),
    ];
    for (const issue of issues) resolveToRoom(issue.id);
    if (!seeds.size && rooms[0]) seeds.add(rooms[0].id);

    const keep = new Set(seeds);
    let frontier = [...seeds];
    for (let h = 0; h < clampedHops && frontier.length; h++) {
      const next = [];
      for (const id of frontier) {
        for (const nb of adj.get(id) || []) if (!keep.has(nb)) { keep.add(nb); next.push(nb); }
      }
      frontier = next;
    }
    const keptRooms = rooms.filter(r => keep.has(r.id));
    const keptBoxes = keptRooms.map(r => ({ id: r.id, floorId: r.floorId, box: boxes.get(r.id) }));
    const nearKept = (floorId, pt) => keptBoxes.some(k => (!floorId || k.floorId === floorId) && k.box && pt[0] >= k.box.minX - 1 && pt[0] <= k.box.maxX + 1 && pt[1] >= k.box.minZ - 1 && pt[1] <= k.box.maxZ + 1);
    const keptDoors = (data.doors || []).filter(d => d.points?.length === 2 && nearKept(d.floorId, [(d.points[0][0] + d.points[1][0]) / 2, (d.points[0][1] + d.points[1][1]) / 2]));
    const keptObjects = (data.objects || []).filter(o => o.points?.length && nearKept(o.floorId, polyCenter(o.points)));
    const keptEnemies = (data.enemies || []).filter(e => keep.has(e.roomId));
    const keptStairs = (data.stairs || []).filter(st => st.points?.length && (nearKept(st.fromFloorId, polyCenter(st.points)) || nearKept(st.toFloorId, polyCenter(st.points))));
    const keptWater = (data.water || []).filter(w => w.points?.length && nearKept(w.floorId, polyCenter(w.points)));
    const keptWindows = (data.windows || []).filter(w => w.points?.length === 2 && nearKept(w.floorId, [(w.points[0][0] + w.points[1][0]) / 2, (w.points[0][1] + w.points[1][1]) / 2]));
    const keptEntityIds = new Set([
      ...keptRooms.map(x => x.id),
      ...keptDoors.map(x => x.id),
      ...keptObjects.map(x => x.id),
      ...keptEnemies.map(x => x.id),
    ]);
    const keptLinks = (data.links || []).filter(l =>
      (l.id === selectedId) ||
      (Array.isArray(l.from) && l.from.some(id => keptEntityIds.has(id))) ||
      (Array.isArray(l.to) && l.to.some(t => keptEntityIds.has(t?.id)))
    );
    const keptEvents = (data.events || []).filter(ev =>
      (ev.id === selectedId) ||
      (Array.isArray(ev.from) && ev.from.some(id => keptEntityIds.has(id))) ||
      (Array.isArray(ev.actions) && ev.actions.some(a => keptEntityIds.has(a?.targetId) || keptEntityIds.has(a?.toRoomId) || keptEntityIds.has(a?.roomId)))
    );

    return {
      focusRoomIds: [...seeds],
      neighborRoomIds: [...keep].filter(id => !seeds.has(id)),
      hops: clampedHops,
      designIntent: data.meta?.designIntent || null,
      issues,
      notes,
      contextData: {
        schemaVersion: data.schemaVersion,
        meta: {
          title: data.meta?.title,
          bounds: data.meta?.bounds,
          player: data.meta?.player,
          ...(data.meta?.designIntent ? { designIntent: data.meta.designIntent } : {}),
        },
        floors: data.floors || [],
        rooms: keptRooms,
        doors: keptDoors,
        objects: keptObjects,
        enemies: keptEnemies,
        routes: (data.routes || []).filter(rt => rt.points?.some(p => nearKept(rt.floorId, p))),
        stairs: keptStairs,
        ...(keptWater.length ? { water: keptWater } : {}),
        ...(keptWindows.length ? { windows: keptWindows } : {}),
        ...(keptLinks.length ? { links: keptLinks } : {}),
        ...(keptEvents.length ? { events: keptEvents } : {}),
      },
      proximity: proximityGraph(data),
    };
  }

  /* Deterministic UE5 whitebox build package derived from AI_MAP_SPEC v1 data
     and AI_GUIDE.md Section 12 conventions (cm, X=z*100 North, Y=x*100 East,
     Z=elevation*100 Up, North=+X=Yaw 0 deg, East=+Y=Yaw 90 deg). Keeps UE scripts
     free of geometry recomputation so in-engine layout hallucinations cannot occur. */
  function buildUeWhiteboxSpec(data) {
    const clean = cloneJson(data || {});
    const floors = clean.floors || [];
    const floorMap = new Map(floors.map(f => [f.id, f]));
    const elevationOf = id => (Number.isFinite(floorMap.get(id)?.elevation) ? floorMap.get(id).elevation : 0);
    const toCm = v => round2(v * 100);
    const toUePlan = p => [toCm(p[1]), toCm(p[0])];
    const toUePos = (x, z, y = 0) => [toCm(z), toCm(x), toCm(y)];
    const toUeYaw = (dx, dz) => Number((Math.atan2(dx, dz) * 180 / Math.PI).toFixed(2));
    const ueBox = (box, bottomM, heightM) => ({
      centerCm: [toCm((box.minZ + box.maxZ) / 2), toCm((box.minX + box.maxX) / 2), toCm(bottomM + heightM / 2)],
      sizeCm: [toCm(box.maxZ - box.minZ), toCm(box.maxX - box.minX), toCm(heightM)],
    });

    const rooms = (clean.rooms || []).filter(r => r.points?.length >= 3);
    const roomsByFloor = new Map();
    for (const room of rooms) {
      if (!roomsByFloor.has(room.floorId)) roomsByFloor.set(room.floorId, []);
      roomsByFloor.get(room.floorId).push(room);
    }

    const stairs = [];
    const stairHoles = [];
    const missingStairBottom = [];
    for (const stair of clean.stairs || []) {
      const box = stair.points?.length ? boxOf(stair.points) : null;
      if (!box) continue;
      const hasBottom = Boolean(DIR8_VEC[stair.bottom]);
      if (!hasBottom) missingStairBottom.push(stair.id);
      const fromElev = elevationOf(stair.fromFloorId);
      const toElev = elevationOf(stair.toFloorId);
      const upperFloorId = toElev >= fromElev ? stair.toFloorId : stair.fromFloorId;
      const lowFloorId = toElev >= fromElev ? stair.fromFloorId : stair.toFloorId;
      const stairMid = [(box.minX + box.maxX) / 2, (box.minZ + box.maxZ) / 2];
      for (const room of roomsByFloor.get(upperFloorId) || []) {
        if (pointInPolygon(stairMid, room.points)) {
          stairHoles.push({
            stairId: stair.id,
            sourceType: 'stairs',
            roomId: room.id,
            floorId: upperFloorId,
            polygonCm: stair.points.map(toUePlan),
            boxCm: ueBox(box, elevationOf(upperFloorId) - .2, .2),
          });
        }
      }
      const ramp = resolveStairRamp(stair, roomsByFloor, elevationOf);
      const steps = Math.max(3, Math.min(20, Math.round(Math.abs(toElev - fromElev) / .18)));
      const depth = (ramp ? ramp.length : Math.max(0.2, box.maxX - box.minX)) / steps;
      const across = ramp ? ramp.width : Math.max(0.2, box.maxZ - box.minZ);
      const base = Math.min(fromElev, toElev);
      const high = Math.max(fromElev, toElev);
      const yawDeg = ramp ? Number(((ramp.yawRad * 180) / Math.PI).toFixed(2)) : 0;
      const stepItems = [];
      for (let idx = 0; idx < steps; idx++) {
        const top = base + (high - base) * (idx + 1) / steps;
        const h = Math.max(.05, top - base);
        const du = ramp ? (-ramp.halfLen + (idx + .5) * depth) : 0;
        const [planX, planZ] = ramp ? ramp.ptLocal(du, 0) : stairMid;
        // Local UE X corresponds to plan Z, local UE Y corresponds to plan X.
        const isDiag = Boolean(ramp?.isDiagonal);
        const sizeXCm = toCm(isDiag ? across : (ramp?.axis === 'x' ? across : depth));
        const sizeYCm = toCm(isDiag ? depth : (ramp?.axis === 'x' ? depth : across));
        const stepId = `${stair.id}__${String(idx + 1).padStart(2, '0')}`;
        stepItems.push({
          actorName: stepId,
          folder: `Map/${lowFloorId}/Stairs`,
          centerCm: [toCm(planZ), toCm(planX), toCm(base + h / 2)],
          sizeCm: [sizeXCm, sizeYCm, toCm(h)],
          yawDeg: isDiag ? yawDeg : 0,
          collision: true,
          tags: [`id:${stair.id}`, 'type:stairs', `floor:${lowFloorId}`, `step:${idx + 1}`],
        });
      }
      stairs.push({
        id: stair.id,
        fromFloorId: stair.fromFloorId,
        toFloorId: stair.toFloorId,
        bottom: stair.bottom || null,
        missingBottom: !hasBottom,
        steps: stepItems,
      });
    }
    for (const obj of clean.objects || []) {
      if (obj.kind !== 'ladder') continue;
      const lad = resolveLadderGeometry(clean, obj);
      if (!lad || !lad.hasOpening || !lad.openingPoints) continue;
      for (const room of roomsByFloor.get(lad.upperFloorId) || []) {
        if (pointInPolygon(lad.openingCenter, room.points)) {
          stairHoles.push({
            stairId: obj.id,
            sourceType: 'ladder',
            roomId: room.id,
            floorId: lad.upperFloorId,
            polygonCm: lad.openingPoints.map(toUePlan),
            boxCm: ueBox(lad.openingBox, elevationOf(lad.upperFloorId) - .2, .2),
          });
        }
      }
    }

    const nonRectRooms = [];
    const floorSlabs = rooms.map(room => {
      const elev = elevationOf(room.floorId);
      const rect = isAxisRect(room.points);
      if (!rect) nonRectRooms.push(room.id);
      const box = boxOf(room.points);
      const arch = resolveRoomArchitecture(clean, room, { cover: false });
      return {
        id: room.id,
        name: room.name || room.id,
        actorName: `${room.id}__floor`,
        folder: `Map/${room.floorId}/Rooms`,
        floorId: room.floorId,
        kind: room.kind || 'room',
        color: room.color || '#e7dcc5',
        isRect: rect,
        topZCm: toCm(elev),
        thicknessCm: 20,
        spaceType: arch.spaceType,
        roofCoverage: arch.roofCoverage,
        wallHeightCm: toCm(arch.wallHeight),
        ceilingHeightCm: Number.isFinite(room.ceilingHeight) ? toCm(room.ceilingHeight) : null,
        edges: arch.edges.map(edge => ({ edgeIndex: edge.index, type: edge.type, heightCm: toCm(edge.height) })),
        polygonCm: room.points.map(toUePlan),
        boxCm: ueBox(box, elev - .2, .2),
        tags: [`id:${room.id}`, 'type:room', `floor:${room.floorId}`, ...(arch.spaceType ? [`space:${arch.spaceType}`] : []), ...(arch.roofCoverage ? [`roof:${arch.roofCoverage}`] : [])],
      };
    });

    const walls = [];
    const lintels = [];
    const doors = [];
    const windows = [];
    const lintelDone = new Set();
    for (const floor of floors) {
      const floorId = floor.id;
      const elev = elevationOf(floorId);
      const floorDoors = (clean.doors || []).filter(d => d.floorId === floorId && d.points?.length === 2);
      // Unified layout: same runs / heights / door + window cuts as the 3D view and walk collision.
      const layout = buildWallLayout(clean, floorId, { rooms: roomsByFloor.get(floorId) || [], doors: floorDoors });
      const floorSegments = [];
      for (const piece of layout.pieces) {
        const run = layout.runs[piece.runIndex];
        let angle = Math.atan2(run.b[1] - run.a[1], run.b[0] - run.a[0]);
        if (angle < 0) angle += Math.PI;
        const ux = Math.cos(angle), uz = Math.sin(angle);
        const offset = -run.a[0] * uz + run.a[1] * ux;
        const { p, q } = piece;
        const dx = q[0] - p[0], dz = q[1] - p[1];
        if (piece.part === 'lintel') {
          const key = `${piece.doorId}|${p.join(',')}`;
          if (lintelDone.has(key)) continue;
          lintelDone.add(key);
          const lintelId = lintels.some(item => item.doorId === piece.doorId) ? `${piece.doorId}__lintel_${lintels.filter(item => item.doorId === piece.doorId).length + 1}` : `${piece.doorId}__lintel`;
          lintels.push({
            id: lintelId,
            doorId: piece.doorId,
            actorName: lintelId,
            folder: `Map/${floorId}/Walls`,
            floorId,
            centerCm: toUePos((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, elev + (piece.bottom + piece.top) / 2),
            sizeCm: [toCm(Math.hypot(dx, dz)), 20, toCm(piece.top - piece.bottom)],
            yawDeg: toUeYaw(dx, dz),
            collision: true,
            tags: [`id:${piece.doorId}`, 'type:door', `floor:${floorId}`, 'part:lintel'],
          });
          continue;
        }
        const tStart = Math.min(p[0] * ux + p[1] * uz, q[0] * ux + q[1] * uz);
        floorSegments.push({ angle, offset, tStart, p, q, dx, dz, bottom: piece.bottom, top: piece.top, part: piece.part, wallType: piece.type, windowId: piece.windowId || null });
      }
      floorSegments.sort((a, b) => (a.angle - b.angle) || (a.offset - b.offset) || (a.tStart - b.tStart) || (a.bottom - b.bottom));
      floorSegments.forEach((seg, idx) => {
        const actorName = `wall__${floorId}__${String(idx + 1).padStart(3, '0')}`;
        walls.push({
          actorName,
          folder: `Map/${floorId}/Walls`,
          floorId,
          wallType: seg.wallType,
          part: seg.part,
          centerCm: toUePos((seg.p[0] + seg.q[0]) / 2, (seg.p[1] + seg.q[1]) / 2, elev + (seg.bottom + seg.top) / 2),
          sizeCm: [toCm(Math.hypot(seg.dx, seg.dz)), seg.wallType === 'railing' ? 6 : 20, toCm(seg.top - seg.bottom)],
          yawDeg: toUeYaw(seg.dx, seg.dz),
          collision: true,
          tags: [`id:${actorName}`, 'type:wall', `floor:${floorId}`, `wallType:${seg.wallType}`, ...(seg.part !== 'wall' ? [`part:window-${seg.part}`, `window:${seg.windowId}`] : [])],
        });
      });
      for (const opening of layout.openings) {
        if (opening.kind !== 'window') continue;
        const win = opening.item;
        const { p, q } = opening;
        const dx = q[0] - p[0], dz = q[1] - p[1];
        windows.push({
          id: win.id,
          actorName: windows.some(item => item.id === win.id) ? `${win.id}__${windows.filter(item => item.id === win.id).length + 1}` : win.id,
          folder: `Map/${floorId}/Windows`,
          floorId,
          centerCm: toUePos((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, elev + (opening.bottom + opening.top) / 2),
          sizeCm: [toCm(Math.hypot(dx, dz)), 4, toCm(opening.top - opening.bottom)],
          yawDeg: toUeYaw(dx, dz),
          sillHeightCm: toCm(opening.bottom),
          clearHeightCm: toCm(opening.top - opening.bottom),
          // Glass pane is visual only: the host wall keeps blocking, like the in-app collision.
          collision: true,
          tags: [`id:${win.id}`, 'type:window', `floor:${floorId}`],
        });
      }
      for (const door of floorDoors) {
        const [p, q] = door.points;
        const dx = q[0] - p[0], dz = q[1] - p[1];
        const width = Number.isFinite(door.width) && door.width > 0 ? door.width : Math.hypot(dx, dz);
        const wallH = layout.hostHeight.get(door.id) ?? layout.floorHeight;
        const clearH = resolveDoorClearHeight(door, wallH);
        const initial = door.initial || 'open';
        doors.push({
          id: door.id,
          actorName: door.id,
          closedLeafActorName: initial === 'closed' ? `${door.id}__closed` : null,
          folder: `Map/${floorId}/Doors`,
          floorId,
          initial,
          centerCm: toUePos((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, elev),
          leafCenterCm: toUePos((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, elev + clearH / 2),
          leafSizeCm: [toCm(width), 20, toCm(clearH)],
          yawDeg: toUeYaw(dx, dz),
          widthCm: toCm(width),
          clearHeightCm: toCm(clearH),
          tags: [`id:${door.id}`, 'type:door', `floor:${floorId}`],
        });
      }
    }

    const fallbackKindObjects = [];
    const objects = [];
    for (const obj of clean.objects || []) {
      if (!obj.points?.length) continue;
      const elev = elevationOf(obj.floorId);
      const floorH = floorMap.get(obj.floorId)?.height || 3;
      const kind = obj.kind || 'object';
      const states = Array.isArray(obj.states) && obj.states.length ? obj.states : [null];
      const activeId = obj.states?.length ? (obj.initialState ?? obj.states[0].id) : null;
      for (const st of states) {
        const pts = st?.points || obj.points;
        const baseH = st?.baseHeight ?? obj.baseHeight ?? 0;
        const rawH = st?.height ?? obj.height;
        const objectFloorId = kind === 'wall' ? st?.floorId ?? obj.floorId : obj.floorId;
        const objectElev = kind === 'wall' ? elevationOf(objectFloorId) : elev;
        const knownKind = Object.prototype.hasOwnProperty.call(OBJECT_HEIGHT, kind) || ['wall', 'floor-finish', 'floor-inlay', 'roof', 'loot', 'interaction', 'combat-space', 'extract', 'other'].includes(kind);
        if (!Number.isFinite(rawH) && !knownKind && st === states[0]) fallbackKindObjects.push({ id: obj.id, kind });
        const heightM = kind === 'wall' ? resolveIndependentWallHeight(clean, obj, { height: rawH, floorId: objectFloorId }) : ['floor-finish', 'floor-inlay'].includes(kind) ? .02
          : (Number.isFinite(rawH) && rawH > 0 ? (baseH === 0 ? Math.min(floorH, rawH) : rawH) : (baseH === 0 ? Math.min(floorH, defaultHeight(kind)) : defaultHeight(kind)));
        const present = kind === 'wall' ? (st?.present ?? obj.present) !== false : st?.present !== false;
        const visible = st ? st.id === activeId : true;
        const solid = st?.solid ?? obj.solid ?? false;
        const walkable = Boolean(kind === 'wall' ? st?.walkable ?? obj.walkable : obj.walkable);
        const collision = present && visible && (kind !== 'wall' || heightM > 0) && (Boolean(solid) || walkable) && !['floor-finish', 'floor-inlay', 'combat-space'].includes(kind);
        const box = boxOf(pts);
        const isRect = isAxisRect(pts);
        if (!isRect && st === states[0] && kind !== 'combat-space') nonRectRooms.push(`object:${obj.id}`);
        objects.push({
          id: obj.id,
          name: obj.name || obj.id,
          stateId: st?.id || null,
          actorName: st ? `${obj.id}__${st.id}` : obj.id,
          folder: `Map/${objectFloorId}/Objects`,
          floorId: objectFloorId,
          kind,
          present,
          visible,
          solid: Boolean(solid),
          walkable,
          collision,
          color: obj.color || '#a99a7e',
          isRect,
          polygonCm: pts.map(toUePlan),
          bottomZCm: toCm(objectElev + baseH),
          heightCm: toCm(heightM),
          boxCm: ueBox(box, objectElev + baseH, heightM),
          ...(kind === 'wall' ? { wallType: resolveIndependentWallType(obj) } : {}),
          tags: [
            `id:${obj.id}`, 'type:object', `floor:${objectFloorId}`, `kind:${kind}`,
            ...(kind === 'wall' ? [`wallType:${resolveIndependentWallType(obj)}`] : []),
            ...(st ? [`state:${st.id}`] : []),
          ],
        });
      }
    }

    const water = (clean.water || []).filter(w => w.points?.length >= 3).map(w => {
      const elev = elevationOf(w.floorId);
      const box = boxOf(w.points);
      return {
        id: w.id,
        actorName: w.id,
        folder: `Map/${w.floorId}/Water`,
        floorId: w.floorId,
        isRect: isAxisRect(w.points),
        polygonCm: w.points.map(toUePlan),
        topZCm: toCm(elev - .05),
        boxCm: ueBox(box, elev - .05, 5),
        collision: false,
        tags: [`id:${w.id}`, 'type:water', `floor:${w.floorId}`],
      };
    });

    const enemies = (clean.enemies || []).filter(e => e.center?.length >= 2).map(e => {
      const elev = elevationOf(e.floorId);
      return {
        id: e.id,
        actorName: e.id,
        folder: `Map/${e.floorId}/Enemies`,
        floorId: e.floorId,
        enemyType: e.enemyType || e.tier || 'normal',
        tier: e.tier || 'normal',
        roomId: e.roomId || null,
        bottomCm: toUePos(e.center[0], e.center[1], elev),
        centerCm: toUePos(e.center[0], e.center[1], elev + .9),
        capsuleRadiusCm: 40,
        capsuleHeightCm: 180,
        collision: false,
        tags: [`id:${e.id}`, 'type:enemy', `floor:${e.floorId}`, `kind:${e.enemyType || e.tier || 'normal'}`],
      };
    });

    const routes = (clean.routes || []).filter(rt => rt.points?.length >= 2).map(rt => {
      const baseElev = elevationOf(rt.floorId);
      return {
        id: rt.id,
        actorName: rt.id,
        folder: 'Map/Routes',
        floorId: rt.floorId || null,
        kind: rt.kind || 'main',
        pointsCm: rt.points.map(p => toUePos(p[0], p[1], Number.isFinite(p[2]) ? p[2] : baseElev)),
        collision: false,
        tags: [`id:${rt.id}`, 'type:route', ...(rt.floorId ? [`floor:${rt.floorId}`] : [])],
      };
    });

    const posById = new Map();
    for (const r of rooms) posById.set(r.id, { floorId: r.floorId, pt: polyCenter(r.points), z: elevationOf(r.floorId) });
    for (const o of objects) if (o.visible && !posById.has(o.id)) posById.set(o.id, { floorId: o.floorId, pt: [o.boxCm.centerCm[1] / 100, o.boxCm.centerCm[0] / 100], z: o.bottomZCm / 100 });
    for (const d of doors) posById.set(d.id, { floorId: d.floorId, pt: [d.centerCm[1] / 100, d.centerCm[0] / 100], z: d.centerCm[2] / 100 });

    const links = (clean.links || []).map(lk => {
      const firstFrom = Array.isArray(lk.from) ? lk.from[0] : lk.from;
      const src = posById.get(firstFrom);
      return {
        id: lk.id,
        actorName: `link__${lk.id}`,
        folder: 'Map/Links',
        centerCm: src ? toUePos(src.pt[0], src.pt[1], src.z) : [0, 0, 0],
        from: lk.from || [],
        to: lk.to || [],
        require: lk.require || null,
        trigger: lk.trigger || null,
        tags: [
          `id:${lk.id}`, 'type:link',
          ...(src?.floorId ? [`floor:${src.floorId}`] : []),
          ...(lk.trigger ? [`trigger:${lk.trigger}`] : []),
        ],
      };
    });

    const b = clean.meta?.bounds || (() => {
      const pts = rooms.flatMap(r => r.points);
      return pts.length ? boxOf(pts) : { minX: -20, maxX: 20, minZ: -20, maxZ: 20 };
    })();
    const minElev = floors.length ? Math.min(...floors.map(f => f.elevation || 0)) : 0;
    const maxElev = floors.length ? Math.max(...floors.map(f => (f.elevation || 0) + (f.height || 3))) : 3;

    return {
      ueSpecVersion: 'AI_GUIDE_12_v1',
      schemaVersion: clean.schemaVersion || 1,
      title: clean.meta?.title || 'untitled-map',
      coordinateSystem: {
        units: 'cm',
        forwardAxis: '+X (North = plan +z * 100)',
        rightAxis: '+Y (East = plan +x * 100)',
        upAxis: '+Z (Elevation = y * 100)',
        yawConvention: 'North=0deg, East=90deg',
      },
      player: {
        radiusCm: toCm(clean.meta?.player?.radius ?? .4),
        heightCm: toCm(clean.meta?.player?.height ?? 1.8),
        walkSpeedCmS: toCm(clean.meta?.player?.walkSpeed ?? 4),
        interactionRangeCm: toCm(clean.meta?.player?.interactionRange ?? 2),
      },
      boundsCm: {
        minX: toCm(b.minZ), maxX: toCm(b.maxZ),
        minY: toCm(b.minX), maxY: toCm(b.maxX),
        minZ: toCm(minElev - .2), maxZ: toCm(maxElev),
        toleranceCm: 20,
      },
      expectedCounts: {
        rooms: floorSlabs.length,
        walls: walls.length,
        lintels: lintels.length,
        doors: doors.length,
        windows: windows.length,
        closedDoorLeaves: doors.filter(d => d.closedLeafActorName).length,
        objects: objects.length,
        stairs: stairs.length,
        stairSteps: stairs.reduce((s, st) => s + st.steps.length, 0),
        water: water.length,
        enemies: enemies.length,
        routes: routes.length,
        links: links.length,
      },
      preflight: {
        missingStairBottom,
        nonRectShapes: nonRectRooms,
        fallbackKindObjects,
        hasExplicitBounds: Boolean(clean.meta?.bounds),
      },
      floors,
      rooms: floorSlabs,
      stairHoles,
      walls,
      lintels,
      doors,
      windows,
      objects,
      stairs,
      water,
      enemies,
      routes,
      links,
      events: Array.isArray(clean.events) ? clean.events : [],
      playerMetrics: normalizePlayerMetrics(clean.meta?.player),
      measuredJump: measureJumpMetrics(normalizePlayerMetrics(clean.meta?.player)),
      exportCapabilityBoundary: {
        geometry: true,
        structuredInteractiveData: true,
        playableRuntimeIncluded: false,
        note: 'Exports UE centimeter whitebox geometry (typed walls / low walls / railings, door lintels, window sills + heads + glass) + structured playerMetrics/movable/climbable/links/events data. Interactive gameplay requires UE Blueprint/C++ runtime binding.',
      },
    };
  }

  // Engine-agnostic meter-scale baked whitebox geometry (+X East, +Y Up, +Z North).
  function buildBakedWhitebox(data) {
    const clean = cloneJson(data || {});
    const floors = clean.floors || [];
    const floorMap = new Map(floors.map(f => [f.id, f]));
    const elevationOf = id => (Number.isFinite(floorMap.get(id)?.elevation) ? floorMap.get(id).elevation : 0);
    const fullWallHeightOf = room => resolveRoomWallHeight(room, floorHeightIn(clean, room.floorId));
    const r3 = v => Number(Number(v).toFixed(4));
    const planPt = p => [r3(p[0]), r3(p[1])];
    const boxM = (box, bottomY, height) => ({
      centerM: [r3((box.minX + box.maxX) / 2), r3(bottomY + height / 2), r3((box.minZ + box.maxZ) / 2)],
      sizeM: [r3(box.maxX - box.minX), r3(height), r3(box.maxZ - box.minZ)],
    });

    const rooms = (clean.rooms || []).filter(r => r.points?.length >= 3);
    const roomsByFloor = new Map();
    for (const room of rooms) {
      if (!roomsByFloor.has(room.floorId)) roomsByFloor.set(room.floorId, []);
      roomsByFloor.get(room.floorId).push(room);
    }

    const stairs = [];
    const stairHoles = [];
    const missingStairBottom = [];
    for (const stair of clean.stairs || []) {
      const box = stair.points?.length ? boxOf(stair.points) : null;
      if (!box) continue;
      const hasBottom = Boolean(DIR8_VEC[stair.bottom]);
      if (!hasBottom) missingStairBottom.push(stair.id);
      const fromElev = elevationOf(stair.fromFloorId);
      const toElev = elevationOf(stair.toFloorId);
      const upperFloorId = toElev >= fromElev ? stair.toFloorId : stair.fromFloorId;
      const lowFloorId = toElev >= fromElev ? stair.fromFloorId : stair.toFloorId;
      const stairMid = [(box.minX + box.maxX) / 2, (box.minZ + box.maxZ) / 2];
      for (const room of roomsByFloor.get(upperFloorId) || []) {
        if (pointInPolygon(stairMid, room.points)) {
          stairHoles.push({
            stairId: stair.id,
            sourceType: 'stairs',
            roomId: room.id,
            floorId: upperFloorId,
            polygonM: stair.points.map(planPt),
            ...boxM(box, elevationOf(upperFloorId) - .2, .2),
          });
        }
      }
      const ramp = resolveStairRamp(stair, roomsByFloor, elevationOf);
      const steps = Math.max(3, Math.min(20, Math.round(Math.abs(toElev - fromElev) / .18)));
      const depth = (ramp ? ramp.length : Math.max(0.2, box.maxX - box.minX)) / steps;
      const across = ramp ? ramp.width : Math.max(0.2, box.maxZ - box.minZ);
      const base = Math.min(fromElev, toElev);
      const high = Math.max(fromElev, toElev);
      const isDiag = Boolean(ramp?.isDiagonal);
      const stepYawRad = isDiag ? ramp.yawRad : 0;
      const stepYawDeg = isDiag ? Number(((ramp.yawRad * 180) / Math.PI).toFixed(2)) : 0;
      const stepItems = [];
      for (let idx = 0; idx < steps; idx++) {
        const top = base + (high - base) * (idx + 1) / steps;
        const h = Math.max(.05, top - base);
        const du = ramp ? (-ramp.halfLen + (idx + .5) * depth) : 0;
        const [planX, planZ] = ramp ? ramp.ptLocal(du, 0) : stairMid;
        const sx = r3(isDiag ? depth : (ramp?.axis === 'x' ? depth : across));
        const sz = r3(isDiag ? across : (ramp?.axis === 'x' ? across : depth));
        stepItems.push({
          id: `${stair.id}__${String(idx + 1).padStart(2, '0')}`,
          stairId: stair.id,
          floorId: lowFloorId,
          centerM: [r3(planX), r3(base + h / 2), r3(planZ)],
          sizeM: [sx, r3(h), sz],
          yawRad: stepYawRad,
          yawDeg: stepYawDeg,
          collision: true,
          tags: [`id:${stair.id}`, 'type:stairs', `floor:${lowFloorId}`, `step:${idx + 1}`],
        });
      }
      stairs.push({
        id: stair.id,
        name: stair.name || stair.id,
        fromFloorId: stair.fromFloorId,
        toFloorId: stair.toFloorId,
        lowFloorId,
        upperFloorId,
        bottom: stair.bottom || null,
        missingBottom: !hasBottom,
        polygonM: stair.points.map(planPt),
        steps: stepItems,
      });
    }
    for (const obj of clean.objects || []) {
      if (obj.kind !== 'ladder') continue;
      const lad = resolveLadderGeometry(clean, obj);
      if (!lad || !lad.hasOpening || !lad.openingPoints) continue;
      for (const room of roomsByFloor.get(lad.upperFloorId) || []) {
        if (pointInPolygon(lad.openingCenter, room.points)) {
          stairHoles.push({
            stairId: obj.id,
            sourceType: 'ladder',
            roomId: room.id,
            floorId: lad.upperFloorId,
            polygonM: lad.openingPoints.map(planPt),
            ...boxM(lad.openingBox, elevationOf(lad.upperFloorId) - .2, .2),
          });
        }
      }
    }

    const nonRectShapes = [];
    const floorSlabs = rooms.map(room => {
      const elev = elevationOf(room.floorId);
      const rect = isAxisRect(room.points);
      if (!rect) nonRectShapes.push(room.id);
      const box = boxOf(room.points);
      return {
        id: room.id,
        name: room.name || room.id,
        floorId: room.floorId,
        kind: room.kind || 'room',
        color: room.color || '#e7dcc5',
        isRect: rect,
        topYM: r3(elev),
        thicknessM: .2,
        wallHeightM: r3(fullWallHeightOf(room)),
        openEdges: roomOpenEdgeList(room),
        spaceType: SPACE_TYPES.includes(room.spaceType) ? room.spaceType : null,
        roofCoverage: ROOF_COVERAGES.includes(room.roofCoverage) ? room.roofCoverage : null,
        ceilingHeightM: Number.isFinite(room.ceilingHeight) ? r3(room.ceilingHeight) : null,
        edges: resolveRoomEdges(room, floorHeightIn(clean, room.floorId)).map(edge => ({ edgeIndex: edge.index, type: edge.type, heightM: r3(edge.height) })),
        polygonM: room.points.map(planPt),
        ...boxM(box, elev - .2, .2),
        tags: [`id:${room.id}`, 'type:room', `floor:${room.floorId}`, ...(room.spaceType ? [`space:${room.spaceType}`] : []), ...(room.roofCoverage ? [`roof:${room.roofCoverage}`] : [])],
      };
    });

    const walls = [];
    const lintels = [];
    const doors = [];
    const windows = [];
    const lintelDone = new Set();
    for (const floor of floors) {
      const floorId = floor.id;
      const elev = elevationOf(floorId);
      const floorDoors = (clean.doors || []).filter(d => d.floorId === floorId && d.points?.length === 2);
      // Unified layout: same runs / heights / door + window cuts as the 3D view and walk collision.
      const layout = buildWallLayout(clean, floorId, { rooms: roomsByFloor.get(floorId) || [], doors: floorDoors });
      const floorSegments = [];
      for (const piece of layout.pieces) {
        const run = layout.runs[piece.runIndex];
        let angle = Math.atan2(run.b[1] - run.a[1], run.b[0] - run.a[0]);
        if (angle < 0) angle += Math.PI;
        const ux = Math.cos(angle), uz = Math.sin(angle);
        const offset = -run.a[0] * uz + run.a[1] * ux;
        const { p, q } = piece;
        const dx = q[0] - p[0], dz = q[1] - p[1];
        if (piece.part === 'lintel') {
          const key = `${piece.doorId}|${p.join(',')}`;
          if (lintelDone.has(key)) continue;
          lintelDone.add(key);
          const yawRad = Math.atan2(dz, dx);
          const same = lintels.filter(item => item.doorId === piece.doorId).length;
          lintels.push({
            id: same ? `${piece.doorId}__lintel_${same + 1}` : `${piece.doorId}__lintel`,
            doorId: piece.doorId,
            floorId,
            aM: planPt(p),
            bM: planPt(q),
            centerM: [r3((p[0] + q[0]) / 2), r3(elev + (piece.bottom + piece.top) / 2), r3((p[1] + q[1]) / 2)],
            sizeM: [r3(Math.hypot(dx, dz)), r3(piece.top - piece.bottom), .2],
            yawRad: r3(yawRad),
            unityRotYDeg: round2(-yawRad * 180 / Math.PI),
            collision: true,
            tags: [`id:${piece.doorId}`, 'type:door', `floor:${floorId}`, 'part:lintel'],
          });
          continue;
        }
        const tStart = Math.min(p[0] * ux + p[1] * uz, q[0] * ux + q[1] * uz);
        floorSegments.push({ angle, offset, tStart, p, q, dx, dz, bottom: piece.bottom, top: piece.top, part: piece.part, wallType: piece.type, windowId: piece.windowId || null });
      }
      floorSegments.sort((a, b) => (a.angle - b.angle) || (a.offset - b.offset) || (a.tStart - b.tStart) || (a.bottom - b.bottom));
      floorSegments.forEach((seg, idx) => {
        const wallId = `wall__${floorId}__${String(idx + 1).padStart(3, '0')}`;
        const yawRad = Math.atan2(seg.dz, seg.dx);
        const thick = seg.wallType === 'railing' ? .06 : .2;
        walls.push({
          id: wallId,
          floorId,
          wallType: seg.wallType,
          part: seg.part,
          ...(seg.windowId ? { windowId: seg.windowId } : {}),
          aM: planPt(seg.p),
          bM: planPt(seg.q),
          bottomYM: r3(elev + seg.bottom),
          centerM: [r3((seg.p[0] + seg.q[0]) / 2), r3(elev + (seg.bottom + seg.top) / 2), r3((seg.p[1] + seg.q[1]) / 2)],
          sizeM: [r3(Math.hypot(seg.dx, seg.dz)), r3(seg.top - seg.bottom), thick],
          yawRad: r3(yawRad),
          unityRotYDeg: round2(-yawRad * 180 / Math.PI),
          collision: true,
          tags: [`id:${wallId}`, 'type:wall', `floor:${floorId}`, `wallType:${seg.wallType}`, ...(seg.part !== 'wall' ? [`part:window-${seg.part}`, `window:${seg.windowId}`] : [])],
        });
      });
      for (const opening of layout.openings) {
        if (opening.kind !== 'window') continue;
        const win = opening.item;
        const { p, q } = opening;
        const dx = q[0] - p[0], dz = q[1] - p[1];
        const yawRad = Math.atan2(dz, dx);
        const same = windows.filter(item => item.windowId === win.id).length;
        windows.push({
          id: same ? `${win.id}__${same + 1}` : win.id,
          windowId: win.id,
          name: win.name || win.id,
          floorId,
          aM: planPt(p),
          bM: planPt(q),
          sillHeightM: r3(opening.bottom),
          clearHeightM: r3(opening.top - opening.bottom),
          centerM: [r3((p[0] + q[0]) / 2), r3(elev + (opening.bottom + opening.top) / 2), r3((p[1] + q[1]) / 2)],
          sizeM: [r3(Math.hypot(dx, dz)), r3(opening.top - opening.bottom), .04],
          yawRad: r3(yawRad),
          unityRotYDeg: round2(-yawRad * 180 / Math.PI),
          frameColor: win.frameColor || '#5b6a72',
          glassColor: win.glassColor || '#9fc6d8',
          // The pane is visual: the host wall keeps blocking movement exactly like the in-app walk collision.
          collision: true,
          tags: [`id:${win.id}`, 'type:window', `floor:${floorId}`],
        });
      }
      for (const door of floorDoors) {
        const [p, q] = door.points;
        const dx = q[0] - p[0], dz = q[1] - p[1];
        const width = Number.isFinite(door.width) && door.width > 0 ? door.width : Math.hypot(dx, dz);
        const wallH = layout.hostHeight.get(door.id) ?? layout.floorHeight;
        const clearH = resolveDoorClearHeight(door, wallH);
        const initial = door.initial || 'open';
        const yawRad = Math.atan2(dz, dx);
        doors.push({
          id: door.id,
          name: door.name || door.id,
          floorId,
          initial,
          aM: planPt(p),
          bM: planPt(q),
          centerM: [r3((p[0] + q[0]) / 2), r3(elev), r3((p[1] + q[1]) / 2)],
          leafCenterM: [r3((p[0] + q[0]) / 2), r3(elev + clearH / 2), r3((p[1] + q[1]) / 2)],
          leafSizeM: [r3(width), r3(clearH), .2],
          widthM: r3(width),
          clearHeightM: r3(clearH),
          yawRad: r3(yawRad),
          unityRotYDeg: round2(-yawRad * 180 / Math.PI),
          hasClosedLeaf: initial === 'closed',
          tags: [`id:${door.id}`, 'type:door', `floor:${floorId}`],
        });
      }
    }

    const fallbackKindObjects = [];
    const objects = [];
    for (const obj of clean.objects || []) {
      if (!obj.points?.length) continue;
      const elev = elevationOf(obj.floorId);
      const floorH = floorMap.get(obj.floorId)?.height || 3;
      const kind = obj.kind || 'object';
      const states = Array.isArray(obj.states) && obj.states.length ? obj.states : [null];
      const activeId = obj.states?.length ? (obj.initialState ?? obj.states[0].id) : null;
      for (const st of states) {
        const pts = st?.points || obj.points;
        const baseH = st?.baseHeight ?? obj.baseHeight ?? 0;
        const rawH = st?.height ?? obj.height;
        const objectFloorId = kind === 'wall' ? st?.floorId ?? obj.floorId : obj.floorId;
        const objectElev = kind === 'wall' ? elevationOf(objectFloorId) : elev;
        const knownKind = Object.prototype.hasOwnProperty.call(OBJECT_HEIGHT, kind) || ['wall', 'floor-finish', 'floor-inlay', 'roof', 'loot', 'interaction', 'combat-space', 'extract', 'other'].includes(kind);
        if (!Number.isFinite(rawH) && !knownKind && st === states[0]) fallbackKindObjects.push({ id: obj.id, kind });
        const ladGeom = kind === 'ladder' ? resolveLadderGeometry(clean, obj) : null;
        const heightM = kind === 'wall' ? resolveIndependentWallHeight(clean, obj, { height: rawH, floorId: objectFloorId }) : ladGeom ? ladGeom.height : (['floor-finish', 'floor-inlay'].includes(kind) ? .02
          : (Number.isFinite(rawH) && rawH > 0 ? (baseH === 0 ? Math.min(floorH, rawH) : rawH) : (baseH === 0 ? Math.min(floorH, defaultHeight(kind)) : defaultHeight(kind))));
        const present = kind === 'wall' ? (st?.present ?? obj.present) !== false : st?.present !== false;
        const visible = st ? st.id === activeId : true;
        const solid = st?.solid ?? obj.solid ?? false;
        const walkable = Boolean(kind === 'wall' ? st?.walkable ?? obj.walkable : obj.walkable);
        const collision = present && visible && (kind !== 'wall' || heightM > 0) && (Boolean(solid) || walkable) && !['floor-finish', 'floor-inlay', 'combat-space'].includes(kind);
        const box = boxOf(pts);
        const isRect = isAxisRect(pts);
        if (!isRect && st === states[0] && kind !== 'combat-space' && kind !== 'ladder') nonRectShapes.push(`object:${obj.id}`);
        const movableNorm = normalizeMovableObject(obj);
        const climbable = kind === 'wall' && typeof st?.climbable === 'boolean' ? st.climbable : kind === 'ladder' ? (obj.climbable !== false) : (typeof obj.climbable === 'boolean' ? obj.climbable : Boolean(movableNorm.enabled));
        const bottomBase = ladGeom ? ladGeom.bottomY : (objectElev + baseH);
        objects.push({
          id: obj.id,
          name: obj.name || obj.id,
          stateId: st?.id || null,
          bakedId: st ? `${obj.id}__${st.id}` : obj.id,
          floorId: objectFloorId,
          kind,
          present,
          visible,
          solid: Boolean(solid),
          walkable: walkable || Boolean(movableNorm.enabled && movableNorm.walkable),
          climbable,
          movable: movableNorm.enabled ? movableNorm : null,
          ladder: ladGeom ? {
            fromFloorId: ladGeom.lowFloorId,
            toFloorId: ladGeom.upperFloorId,
            mountSide: ladGeom.mountSide,
            widthM: r3(ladGeom.width),
            heightM: r3(ladGeom.height),
            openingSizeM: r3(ladGeom.openSize),
            railCenterM: [r3(ladGeom.railCenter[0]), r3(ladGeom.bottomY), r3(ladGeom.railCenter[1])],
            tx: ladGeom.tx, tz: ladGeom.tz,
            yawRad: r3(ladGeom.yawRad),
          } : null,
          collision,
          color: obj.color || (kind === 'ladder' ? '#b8742a' : kind === 'movable-crate' ? (movableNorm.carryable ? '#c79348' : '#7b6c5a') : kind === 'loot' ? '#d8b453' : kind === 'interaction' ? '#287c7b' : kind === 'extract' ? '#4d9c6c' : '#a99a7e'),
          alpha: kind === 'roof' ? .38 : 1,
          isRect,
          polygonM: pts.map(planPt),
          bottomYM: r3(bottomBase),
          heightM: r3(heightM),
          ...boxM(box, bottomBase, heightM),
          ...(kind === 'wall' ? { wallType: resolveIndependentWallType(obj) } : {}),
          tags: [`id:${obj.id}`, 'type:object', `floor:${objectFloorId}`, `kind:${kind}`, ...(kind === 'wall' ? [`wallType:${resolveIndependentWallType(obj)}`] : []), ...(climbable ? ['climbable'] : []), ...(movableNorm.enabled ? ['movable'] : []), ...(st ? [`state:${st.id}`] : [])],
        });
      }
    }

    const water = (clean.water || []).filter(w => w.points?.length >= 3).map(w => {
      const elev = elevationOf(w.floorId);
      const box = boxOf(w.points);
      return {
        id: w.id,
        name: w.name || w.id,
        floorId: w.floorId,
        isRect: isAxisRect(w.points),
        polygonM: w.points.map(planPt),
        topYM: r3(elev - .03),
        bottomYM: r3(elev - .08),
        heightM: .05,
        ...boxM(box, elev - .08, .05),
        color: '#6fa6a0',
        alpha: .62,
        collision: false,
        tags: [`id:${w.id}`, 'type:water', `floor:${w.floorId}`],
      };
    });

    const enemies = (clean.enemies || []).filter(e => e.center?.length >= 2).map(e => {
      const elev = elevationOf(e.floorId);
      const tier = e.tier || 'normal';
      const radiusM = tier === 'boss' ? .6 : tier === 'elite' ? .48 : .4;
      const heightM = tier === 'boss' ? 2.3 : tier === 'elite' ? 2.0 : 1.8;
      return {
        id: e.id,
        name: e.name || e.id,
        floorId: e.floorId,
        enemyType: e.enemyType || tier,
        tier,
        branch: e.branch || 'main',
        roomId: e.roomId || null,
        bottomM: [r3(e.center[0]), r3(elev), r3(e.center[1])],
        centerM: [r3(e.center[0]), r3(elev + heightM / 2), r3(e.center[1])],
        radiusM,
        heightM,
        color: tier === 'boss' ? '#9e2a2b' : tier === 'elite' ? '#c96b2c' : '#b7524b',
        collision: false,
        tags: [`id:${e.id}`, 'type:enemy', `floor:${e.floorId}`, `tier:${tier}`, `kind:${e.enemyType || tier}`],
      };
    });

    const routes = (clean.routes || []).filter(rt => rt.points?.length >= 2).map(rt => {
      const baseElev = elevationOf(rt.floorId);
      return {
        id: rt.id,
        name: rt.name || rt.id,
        floorId: rt.floorId || null,
        kind: rt.kind || 'main',
        pointsM: rt.points.map(p => [r3(p[0]), r3(Number.isFinite(p[2]) ? p[2] : baseElev), r3(p[1])]),
        collision: false,
        tags: [`id:${rt.id}`, 'type:route', `kind:${rt.kind || 'main'}`, ...(rt.floorId ? [`floor:${rt.floorId}`] : [])],
      };
    });

    const posById = new Map();
    for (const r of rooms) posById.set(r.id, { floorId: r.floorId, pos: [polyCenter(r.points)[0], elevationOf(r.floorId), polyCenter(r.points)[1]] });
    for (const o of objects) if (o.visible && !posById.has(o.id)) posById.set(o.id, { floorId: o.floorId, pos: o.centerM });
    for (const d of doors) posById.set(d.id, { floorId: d.floorId, pos: d.centerM });

    const links = (clean.links || []).map(lk => {
      const firstFrom = Array.isArray(lk.from) ? lk.from[0] : lk.from;
      const src = posById.get(firstFrom);
      return {
        id: lk.id,
        name: lk.name || lk.id,
        centerM: src ? src.pos : [0, 0, 0],
        from: lk.from || [],
        to: lk.to || [],
        require: lk.require || 'all',
        trigger: lk.trigger || null,
        triggerType: lk.triggerType || inferTriggerType(lk, clean),
        triggerConfig: lk.triggerConfig || null,
        actions: Array.isArray(lk.actions) ? lk.actions : [],
        tags: [`id:${lk.id}`, 'type:link', ...(src?.floorId ? [`floor:${src.floorId}`] : []), ...(lk.trigger ? [`trigger:${lk.trigger}`] : [])],
      };
    });

    const events = (clean.events || []).map(ev => {
      const firstFrom = Array.isArray(ev.from) ? ev.from[0] : ev.from;
      const src = posById.get(firstFrom);
      return {
        id: ev.id,
        name: ev.name || ev.id,
        centerM: src ? src.pos : [0, 0, 0],
        from: ev.from || [],
        require: ev.require || 'all',
        trigger: ev.trigger || null,
        triggerType: ev.triggerType || inferTriggerType(ev, clean),
        triggerConfig: ev.triggerConfig || null,
        actions: Array.isArray(ev.actions) ? ev.actions : [],
        tags: [`id:${ev.id}`, 'type:event', ...(src?.floorId ? [`floor:${src.floorId}`] : [])],
      };
    });

    const b = clean.meta?.bounds || (() => {
      const pts = rooms.flatMap(r => r.points);
      return pts.length ? boxOf(pts) : { minX: -20, maxX: 20, minZ: -20, maxZ: 20 };
    })();
    const minElev = floors.length ? Math.min(...floors.map(f => f.elevation || 0)) : 0;
    const maxElev = floors.length ? Math.max(...floors.map(f => (f.elevation || 0) + (f.height || 3))) : 3;

    const terrainCompiled = root.WorkbenchTerrain?.compileTerrain ? root.WorkbenchTerrain.compileTerrain(clean) : null;
    const terrainMeshes = terrainCompiled ? terrainCompiled.surfaces.map(s => ({
      id: s.id,
      name: s.name,
      kind: s.kind,
      walkable: s.walkable,
      solid: s.solid,
      layer: s.layer,
      color: s.color,
      opacity: s.opacity,
      verticesM: s.vertices.map(v => [r3(v[0]), r3(v[1]), r3(v[2])]),
      triangles: s.triangles,
    })) : [];

    return {
      specVersion: 'LevelWorkbench_Baked_v1',
      schemaVersion: clean.schemaVersion || 1,
      title: clean.meta?.title || 'untitled-map',
      units: 'm',
      player: {
        radiusM: r3(clean.meta?.player?.radius ?? .4),
        heightM: r3(clean.meta?.player?.height ?? 1.8),
        walkSpeedMS: r3(clean.meta?.player?.walkSpeed ?? 4),
        interactionRangeM: r3(clean.meta?.player?.interactionRange ?? 2),
      },
      boundsM: {
        minX: r3(b.minX), maxX: r3(b.maxX),
        minY: r3(minElev - .2), maxY: r3(maxElev),
        minZ: r3(b.minZ), maxZ: r3(b.maxZ),
        toleranceM: .2,
      },
      expectedCounts: {
        rooms: floorSlabs.length,
        terrainSurfaces: terrainMeshes.length,
        walls: walls.length,
        lintels: lintels.length,
        doors: doors.length,
        windows: windows.length,
        closedDoorLeaves: doors.filter(d => d.hasClosedLeaf).length,
        objects: objects.length,
        stairs: stairs.length,
        stairSteps: stairs.reduce((s, st) => s + st.steps.length, 0),
        water: water.length,
        enemies: enemies.length,
        routes: routes.length,
        links: links.length,
      },
      preflight: {
        missingStairBottom,
        nonRectShapes,
        fallbackKindObjects,
        hasExplicitBounds: Boolean(clean.meta?.bounds),
      },
      floors,
      rooms: floorSlabs,
      terrainMeshes,
      stairHoles,
      walls,
      lintels,
      doors,
      windows,
      objects,
      stairs,
      water,
      enemies,
      routes,
      links,
      events,
    };
  }

  // Deterministic Unity whitebox build package (left-handed Y-up meter coordinates).
  function buildUnityWhiteboxSpec(data) {
    const baked = buildBakedWhitebox(data);
    const prefabHints = new Map();
    const recordHint = (category, kind, sizeM, collider) => {
      const key = `${category}:${kind}`;
      if (!prefabHints.has(key)) {
        prefabHints.set(key, {
          category,
          kind,
          count: 0,
          sampleSizeM: sizeM,
          suggestedCollider: collider,
          pivotConvention: 'center-bottom-or-bounds-center',
        });
      }
      prefabHints.get(key).count += 1;
    };

    const rooms = baked.rooms.map(r => ({
      id: r.id,
      name: `${r.id}__Floor`,
      hierarchyPath: `Map/${r.floorId}/Rooms`,
      floorId: r.floorId,
      primitive: r.isRect ? 'Cube' : 'PolygonExtrude',
      position: r.centerM,
      rotationEuler: [0, 0, 0],
      scale: r.sizeM,
      isRect: r.isRect,
      polygonXZ: r.polygonM,
      topYM: r.topYM,
      thicknessM: r.thicknessM,
      spaceType: r.spaceType,
      roofCoverage: r.roofCoverage,
      wallHeightM: r.wallHeightM,
      ceilingHeightM: r.ceilingHeightM,
      edges: r.edges,
      colorHex: r.color,
      alpha: 1,
      active: true,
      collider: r.isRect ? 'BoxCollider' : 'MeshCollider',
      isTrigger: false,
      navMesh: 'Walkable',
      layer: 'Default',
      staticFlags: ['ContributeGI', 'NavigationStatic', 'BatchingStatic'],
      tags: r.tags,
    }));

    const stairHoles = baked.stairHoles.map(h => ({
      stairId: h.stairId,
      roomId: h.roomId,
      floorId: h.floorId,
      name: `Hole__${h.roomId}__${h.stairId}`,
      hierarchyPath: `Map/${h.floorId}/Rooms`,
      position: h.centerM,
      scale: h.sizeM,
      polygonXZ: h.polygonM,
      note: 'Subtract this polygon from upper room floor mesh (ProBuilder / CSG) to open stairwell.',
    }));

    const walls = baked.walls.map(w => ({
      id: w.id,
      name: w.id,
      hierarchyPath: `Map/${w.floorId}/Walls`,
      floorId: w.floorId,
      wallType: w.wallType || 'wall',
      part: w.part || 'wall',
      primitive: 'Cube',
      position: w.centerM,
      rotationEuler: [0, w.unityRotYDeg, 0],
      scale: w.sizeM,
      colorHex: w.wallType === 'railing' ? '#6f6a60' : (w.wallType === 'low_wall' ? '#ddd2bb' : '#e9e0cd'),
      alpha: 1,
      active: true,
      collider: 'BoxCollider',
      isTrigger: false,
      navMesh: 'NotWalkable',
      layer: 'Default',
      staticFlags: w.wallType === 'wall' && w.part === 'wall'
        ? ['ContributeGI', 'NavigationStatic', 'OccluderStatic', 'BatchingStatic']
        : ['ContributeGI', 'NavigationStatic', 'BatchingStatic'],
      tags: w.tags,
    }));

    const windows = (baked.windows || []).map(w => ({
      id: w.id,
      windowId: w.windowId,
      name: `${w.id}__Glass`,
      hierarchyPath: `Map/${w.floorId}/Windows`,
      floorId: w.floorId,
      primitive: 'Cube',
      position: w.centerM,
      rotationEuler: [0, w.unityRotYDeg, 0],
      scale: w.sizeM,
      sillHeightM: w.sillHeightM,
      clearHeightM: w.clearHeightM,
      colorHex: w.glassColor,
      frameColorHex: w.frameColor,
      alpha: .35,
      active: true,
      // Static architecture: blocks like the wall it sits in (no window gameplay is implied).
      collider: 'BoxCollider',
      isTrigger: false,
      navMesh: 'NotWalkable',
      layer: 'Default',
      staticFlags: ['NavigationStatic', 'BatchingStatic'],
      tags: w.tags,
    }));

    const lintels = baked.lintels.map(l => ({
      id: l.id,
      doorId: l.doorId,
      name: l.id,
      hierarchyPath: `Map/${l.floorId}/Walls`,
      floorId: l.floorId,
      primitive: 'Cube',
      position: l.centerM,
      rotationEuler: [0, l.unityRotYDeg, 0],
      scale: l.sizeM,
      colorHex: '#e9e0cd',
      alpha: 1,
      active: true,
      collider: 'BoxCollider',
      isTrigger: false,
      navMesh: 'NotWalkable',
      layer: 'Default',
      staticFlags: ['ContributeGI', 'NavigationStatic', 'BatchingStatic'],
      tags: l.tags,
    }));

    const doors = baked.doors.map(d => ({
      id: d.id,
      name: d.id,
      closedLeafName: d.hasClosedLeaf ? `${d.id}__ClosedLeaf` : null,
      hierarchyPath: `Map/${d.floorId}/Doors`,
      floorId: d.floorId,
      initial: d.initial,
      position: d.centerM,
      rotationEuler: [0, d.unityRotYDeg, 0],
      widthM: d.widthM,
      clearHeightM: d.clearHeightM,
      leafPosition: d.leafCenterM,
      leafScale: d.leafSizeM,
      leafColorHex: '#5c4637',
      leafCollider: d.hasClosedLeaf ? 'BoxCollider' : 'None',
      leafNavMesh: d.hasClosedLeaf ? 'CarveObstacle' : 'Walkable',
      tags: d.tags,
    }));

    const objects = baked.objects.map(o => {
      const isEmpty = !o.present || o.kind === 'combat-space';
      const triggerKinds = ['loot', 'interaction', 'extract', 'trigger-zone', 'pressure-plate'];
      const collider = isEmpty ? 'None' : (o.collision ? (o.isRect ? 'BoxCollider' : 'MeshCollider') : (triggerKinds.includes(o.kind) ? 'BoxCollider' : 'None'));
      const isTrigger = !o.collision && triggerKinds.includes(o.kind);
      const navMesh = o.walkable ? 'Walkable' : (o.collision ? (o.stateId ? 'CarveObstacle' : 'NotWalkable') : 'Ignore');
      if (!o.stateId || o.visible) recordHint('object', o.kind, o.sizeM, collider);
      return {
        id: o.id,
        stateId: o.stateId,
        name: o.bakedId,
        displayName: o.name,
        hierarchyPath: `Map/${o.floorId}/Objects`,
        floorId: o.floorId,
        kind: o.kind,
        primitive: isEmpty ? 'Empty' : (o.isRect ? 'Cube' : 'PolygonExtrude'),
        position: o.centerM,
        rotationEuler: [0, 0, 0],
        scale: o.sizeM,
        isRect: o.isRect,
        polygonXZ: o.polygonM,
        bottomYM: o.bottomYM,
        heightM: o.heightM,
        colorHex: o.color,
        alpha: o.alpha,
        present: o.present,
        active: o.visible && o.present,
        solid: o.solid,
        walkable: o.walkable,
        climbable: Boolean(o.climbable),
        movable: o.movable || null,
        collider,
        isTrigger,
        navMesh,
        layer: 'Default',
        tags: o.tags,
      };
    });

    const stairs = baked.stairs.map(st => ({
      id: st.id,
      name: st.name,
      fromFloorId: st.fromFloorId,
      toFloorId: st.toFloorId,
      bottom: st.bottom,
      missingBottom: st.missingBottom,
      hierarchyPath: `Map/${st.lowFloorId}/Stairs/${st.id}`,
      steps: st.steps.map(step => ({
        name: step.id,
        hierarchyPath: `Map/${step.floorId}/Stairs/${st.id}`,
        primitive: 'Cube',
        position: step.centerM,
        rotationEuler: [0, -(step.yawDeg || 0), 0],
        scale: step.sizeM,
        colorHex: '#c4b89f',
        collider: 'BoxCollider',
        navMesh: 'Walkable',
        tags: step.tags,
      })),
    }));

    const water = baked.water.map(w => ({
      id: w.id,
      name: w.id,
      hierarchyPath: `Map/${w.floorId}/Water`,
      floorId: w.floorId,
      primitive: w.isRect ? 'Cube' : 'PolygonExtrude',
      position: w.centerM,
      rotationEuler: [0, 0, 0],
      scale: w.sizeM,
      isRect: w.isRect,
      polygonXZ: w.polygonM,
      colorHex: w.color,
      alpha: w.alpha,
      active: true,
      collider: 'None',
      navMesh: 'NotWalkable',
      layer: 'Water',
      tags: w.tags,
    }));

    const enemies = baked.enemies.map(e => {
      recordHint('enemy', e.enemyType, [e.radiusM * 2, e.heightM, e.radiusM * 2], 'CapsuleCollider');
      return {
        id: e.id,
        name: e.id,
        displayName: e.name,
        hierarchyPath: `Map/${e.floorId}/Enemies`,
        floorId: e.floorId,
        roomId: e.roomId,
        enemyType: e.enemyType,
        tier: e.tier,
        branch: e.branch,
        primitive: 'Capsule',
        position: e.centerM,
        bottomPosition: e.bottomM,
        rotationEuler: [0, 0, 0],
        scale: [round2(e.radiusM * 2), round2(e.heightM / 2), round2(e.radiusM * 2)],
        capsuleRadiusM: e.radiusM,
        capsuleHeightM: e.heightM,
        colorHex: e.color,
        active: true,
        collider: 'None',
        tags: e.tags,
      };
    });

    const routes = baked.routes.map(rt => ({
      id: rt.id,
      name: rt.id,
      hierarchyPath: 'Map/Routes',
      floorId: rt.floorId,
      kind: rt.kind,
      points: rt.pointsM,
      tags: rt.tags,
    }));

    const links = baked.links.map(lk => ({
      id: lk.id,
      name: `Link__${lk.id}`,
      hierarchyPath: 'Map/Links',
      position: lk.centerM,
      from: lk.from,
      to: lk.to,
      require: lk.require,
      trigger: lk.trigger,
      triggerType: lk.triggerType,
      triggerConfig: lk.triggerConfig,
      actions: lk.actions,
      tags: lk.tags,
    }));

    const events = (baked.events || []).map(ev => ({
      id: ev.id,
      name: `Event__${ev.id}`,
      hierarchyPath: 'Map/Events',
      position: ev.centerM,
      from: ev.from,
      require: ev.require,
      trigger: ev.trigger,
      triggerType: ev.triggerType,
      triggerConfig: ev.triggerConfig,
      actions: ev.actions,
      tags: ev.tags,
    }));

    const playerMetrics = normalizePlayerMetrics(baked.player);
    const measuredJump = measureJumpMetrics(playerMetrics);
    return {
      unitySpecVersion: 'LevelWorkbench_Unity_v1',
      schemaVersion: baked.schemaVersion,
      title: baked.title,
      exportCapabilityBoundary: {
        geometry: true,
        structuredInteractiveData: true,
        playableRuntimeIncluded: false,
        note: 'Exports whitebox geometry + structured playerMetrics/movable/climbable/links/events metadata. Runtime gameplay (pressure plates, push/carry crates, climbing, jumping) must be bound by your Unity importer / MonoBehaviour scripts.',
      },
      coordinateSystem: {
        handedness: 'left',
        units: 'm',
        rightAxis: '+X (East)',
        upAxis: '+Y (Elevation)',
        forwardAxis: '+Z (North)',
        rotationOrder: 'YXZ',
        note: 'Matches AI_MAP_SPEC v1 meter scale and axis orientation directly.',
      },
      player: baked.player,
      playerMetrics,
      measuredJump,
      boundsM: baked.boundsM,
      expectedCounts: baked.expectedCounts,
      preflight: baked.preflight,
      prefabMappingHints: [...prefabHints.values()],
      floors: baked.floors,
      rooms,
      stairHoles,
      walls,
      lintels,
      doors,
      windows,
      objects,
      stairs,
      water,
      enemies,
      routes,
      links,
      events,
    };
  }

  function polySignedArea(pts) {
    let s = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      s += a[0] * b[1] - b[0] * a[1];
    }
    return s * .5;
  }

  function pointInsideOrVertexInside(obj, roomPts) {
    if (!obj?.points?.length || !roomPts?.length) return false;
    return pointInPolygon(polyCenter(obj.points), roomPts) || obj.points.some(p => pointInPolygon(p, roomPts));
  }

  function analyzeRoutePacing(clean, floors) {
    const routes = clean.routes || [];
    const mainRoute = routes.find(rt => rt.kind === 'main') || routes[0];
    const exitRoute = routes.find(rt => rt.kind === 'exit');
    if (!mainRoute?.points?.length || mainRoute.points.length < 2) {
      return { mainLengthM: 0, peakPosition: null, warmupRatio: null, prePeakRestM: 0, hasPrePeakRest: true };
    }
    const floorElev = new Map((floors || []).map(f => [f.id, Number.isFinite(f.elevation) ? f.elevation : 0]));
    const elevOf = fid => floorElev.get(fid) ?? 0;
    const to3d = (pts, fallbackFloorId) => pts.map(p => [p[0], p[1], Number.isFinite(p[2]) ? p[2] : elevOf(fallbackFloorId)]);
    let pts3 = to3d(mainRoute.points, mainRoute.floorId);
    if (exitRoute?.points?.length >= 2) {
      const mEnd = pts3[pts3.length - 1], eStart = exitRoute.points[0];
      if (Math.hypot(mEnd[0] - eStart[0], mEnd[1] - eStart[1]) <= 4.5) {
        pts3 = pts3.concat(to3d(exitRoute.points.slice(1), exitRoute.floorId));
      }
    }
    const samples = [[0, pts3[0][0], pts3[0][1], pts3[0][2]]];
    let L = 0;
    for (let i = 0; i < pts3.length - 1; i++) {
      const a = pts3[i], b = pts3[i + 1];
      const seg = Math.hypot(b[0] - a[0], b[1] - a[1], (b[2] - a[2]) * 1.2);
      const count = Math.max(1, Math.ceil(seg));
      for (let k = 1; k <= count; k++) {
        const t = k / count;
        samples.push([L + seg * t, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
      }
      L += seg;
    }
    const mainEnemies = (clean.enemies || []).filter(e => e.branch !== 'optional' && Array.isArray(e.center));
    if (mainEnemies.length < 2 || L < 8) {
      return { mainLengthM: round2(L), peakPosition: null, warmupRatio: null, prePeakRestM: 0, hasPrePeakRest: true };
    }
    const scored = samples.map(([s, x, z, y]) => {
      let p = 0;
      for (const e of mainEnemies) {
        const w = e.tier === 'boss' ? 6 : (e.tier === 'elite' ? 3 : 1);
        const ey = elevOf(e.floorId);
        const d = Math.hypot(x - e.center[0], z - e.center[1], (y - ey) * 1.5);
        p += w * Math.exp(-d / 5.5);
      }
      return { s, p };
    });
    let best = 0;
    for (let i = 1; i < scored.length; i++) if (scored[i].p > scored[best].p) best = i;
    const peak = scored[best];
    if (!(peak.p > 0)) {
      return { mainLengthM: round2(L), peakPosition: null, warmupRatio: null, prePeakRestM: 0, hasPrePeakRest: true };
    }
    const earlyMax = scored.filter(pt => pt.s <= L * .35).reduce((m, pt) => Math.max(m, pt.p), 0);
    const restThresh = peak.p * .22;
    let maxRest = 0, runStart = null;
    for (const pt of scored) {
      if (pt.s > peak.s) break;
      if (pt.p < restThresh) {
        if (runStart === null) runStart = pt.s;
        maxRest = Math.max(maxRest, pt.s - runStart);
      } else {
        runStart = null;
      }
    }
    return {
      mainLengthM: round2(L),
      peakPosition: round2(peak.s / L),
      warmupRatio: round2(earlyMax / peak.p),
      prePeakRestM: round2(maxRest),
      hasPrePeakRest: L < 25 || maxRest >= 4,
    };
  }

  function analyzeCourtyardsAndOverlooks(rooms, floors, clean, pointInPolyFn) {
    const floorElev = new Map((floors || []).map(f => [f.id, Number.isFinite(f.elevation) ? f.elevation : 0]));
    const elevOf = fid => floorElev.get(fid) ?? 0;
    const minElev = floors?.length ? Math.min(...floors.map(f => Number.isFinite(f.elevation) ? f.elevation : 0)) : 0;

    const coveredCourtyards = [];
    let maxCourtyardCoverRatio = 0;
    const courtyards = rooms.filter(r => ['courtyard', 'atrium'].includes(r.kind) || (r.wallHeight === 0 && /中庭|庭院|courtyard|atrium/i.test(r.name || '')));
    for (const cr of courtyards) {
      const box = boxOf(cr.points), crElev = elevOf(cr.floorId);
      const upperRooms = rooms.filter(other => elevOf(other.floorId) > crElev + .5 && !['bridge', 'platform'].includes(other.kind));
      const w = Math.max(1, box.maxX - box.minX), h = Math.max(1, box.maxZ - box.minZ);
      const step = Math.max(.6, Math.min(w, h) / 12);
      let insideCount = 0, coveredCount = 0;
      for (let x = box.minX + step * .5; x < box.maxX; x += step) {
        for (let z = box.minZ + step * .5; z < box.maxZ; z += step) {
          if (!pointInPolyFn([x, z], cr.points)) continue;
          insideCount += 1;
          if (upperRooms.some(u => pointInPolyFn([x, z], u.points))) coveredCount += 1;
        }
      }
      const ratio = insideCount ? round2(coveredCount / insideCount) : 0;
      maxCourtyardCoverRatio = Math.max(maxCourtyardCoverRatio, ratio);
      if (ratio > .65) coveredCourtyards.push({ id: cr.id, coveredRatio: ratio });
    }

    const badOverlookRooms = [];
    let validOverlookCount = 0;
    const hasOpenVoidBelowOrAround = (r, pIn, pOut) => {
      const rElev = elevOf(r.floorId);
      const sameFloorOther = rooms.find(other => other.id !== r.id && other.floorId === r.floorId && pointInPolyFn(pOut, other.points));
      if (sameFloorOther) {
        // Valid if stepping out enters a same-floor open/courtyard/void or shared open edge.
        if (roomIsWallless(sameFloorOther) || roomOpenEdgeList(sameFloorOther).length > 0) return true;
        return false;
      }
      const lowerRooms = rooms.filter(low => elevOf(low.floorId) < rElev - .5);
      for (const low of lowerRooms) {
        if (!pointInPolyFn(pOut, low.points)) continue;
        // Overlook is physically unobstructed if either the same lower hall spans beneath both balcony & drop zone,
        // or the lower space is explicitly an open-air courtyard/atrium/pit (wallHeight 0 or extra-tall pit).
        if (pointInPolyFn(pIn, low.points)) return true;
        if (roomIsWallless(low) || ['courtyard', 'atrium', 'pit'].includes(low.kind)) return true;
      }
      return false;
    };

    for (const r of rooms) {
      // Overlook edges: fully open edges plus railings / low parapets (you can see over them).
      const rFloor = (floors || []).find(f => f.id === r.floorId);
      const lookEdges = [...new Set([
        ...roomOpenEdgeList(r),
        ...resolveRoomEdges(r, rFloor?.height > 0 ? rFloor.height : ARCH_DEFAULTS.fallbackFloorHeight)
          .filter(edge => (edge.type === 'railing' || edge.type === 'low_wall') && edge.height <= 1.3).map(edge => edge.index),
      ])];
      if (!lookEdges.length) continue;
      if (elevOf(r.floorId) <= minElev + .5) continue;
      const windSign = polySignedArea(r.points) >= 0 ? 1 : -1;
      let validHere = 0;
      for (const idx of lookEdges) {
        if (idx < 0 || idx >= r.points.length) continue;
        const a = r.points[idx], b = r.points[(idx + 1) % r.points.length];
        const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
        if (len < .2) continue;
        let outX = (windSign * dz) / len, outZ = (-windSign * dx) / len;
        const mid = [(a[0] + b[0]) * .5, (a[1] + b[1]) * .5];
        if (pointInPolyFn([mid[0] + outX * .4, mid[1] + outZ * .4], r.points)) {
          outX = -outX; outZ = -outZ;
        }
        const pOut = [mid[0] + outX * 1.5, mid[1] + outZ * 1.5];
        const pIn = [mid[0] - outX * 1.0, mid[1] - outZ * 1.0];
        if (hasOpenVoidBelowOrAround(r, pIn, pOut)) validHere += 1;
      }
      validOverlookCount += validHere;
      if (validHere === 0) badOverlookRooms.push(r.id);
    }

    return { coveredCourtyards, maxCourtyardCoverRatio, badOverlookRooms, validOverlookCount };
  }

  /* Benchmark & telemetry metrics computed deterministically on AI_MAP_SPEC v1 data. */
  function evaluateMapMetrics(data, opts = {}) {
    const clean = data || {};
    const rooms = (clean.rooms || []).filter(r => Array.isArray(r.points) && r.points.length >= 3);
    const roomById = new Map(rooms.map(r => [r.id, r]));
    const boxes = new Map(rooms.map(r => [r.id, boxOf(r.points)]));
    const polyAreaAbs = pts => {
      let s = 0;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        s += a[0] * b[1] - b[0] * a[1];
      }
      return Math.abs(s) * .5;
    };
    const roomContaining = (floorId, pt) => rooms.find(r => (!floorId || r.floorId === floorId) && pointInPolygon(pt, r.points))?.id || null;
    const polyNearPoly = (ptsA, ptsB, margin = .8) => {
      if (!ptsA?.length || !ptsB?.length) return false;
      const A = boxOf(ptsA), B = boxOf(ptsB);
      if (Math.min(A.maxX, B.maxX) < Math.max(A.minX, B.minX) - margin || Math.min(A.maxZ, B.maxZ) < Math.max(A.minZ, B.minZ) - margin) return false;
      for (const p of ptsA) if (pointInPolygon(p, ptsB)) return true;
      for (const p of ptsB) if (pointInPolygon(p, ptsA)) return true;
      for (let i = 0; i < ptsA.length; i++) {
        if (segmentPolygonDist(ptsA[i], ptsA[(i + 1) % ptsA.length], ptsB) <= margin) return true;
      }
      return false;
    };

    // Build room connectivity graph (V rooms, E deduplicated edges with optional lock metadata).
    const adj = new Map(rooms.map(r => [r.id, []]));
    const edgeMeta = new Map();
    const addEdge = (idA, idB, meta = {}) => {
      if (!idA || !idB || idA === idB) return;
      const key = idA < idB ? `${idA}|${idB}` : `${idB}|${idA}`;
      if (!edgeMeta.has(key)) {
        const rec = { a: idA < idB ? idA : idB, b: idA < idB ? idB : idA, locks: [] };
        edgeMeta.set(key, rec);
        adj.get(idA).push({ to: idB, key });
        adj.get(idB).push({ to: idA, key });
      }
      if (meta.doorId || meta.objId) edgeMeta.get(key).locks.push(meta);
    };

    // Identify blocking / appearance-gated objects that can toggle passability.
    const gateObjs = [];
    for (const obj of clean.objects || []) {
      if (!Array.isArray(obj.states) || !obj.states.length || !obj.points?.length) continue;
      const initId = obj.initialState ?? obj.states[0].id;
      const initSt = obj.states.find(s => s.id === initId) || obj.states[0];
      const initSolid = (initSt.solid ?? obj.solid) === true && initSt.present !== false;
      const initAbsent = initSt.present === false;
      const hasPassable = obj.states.some(s => (s.solid ?? obj.solid) === false || s.present === false);
      const hasPresent = obj.states.some(s => s.present !== false);
      if (initSolid && hasPassable) gateObjs.push({ id: obj.id, floorId: obj.floorId, points: obj.points, kind: 'blocker' });
      else if (initAbsent && hasPresent) {
        const presentPts = obj.states.find(s => s.present !== false && s.points?.length)?.points || obj.points;
        gateObjs.push({ id: obj.id, floorId: obj.floorId, points: presentPts, kind: 'bridge' });
      }
    }

    const doorRooms = new Map();
    for (const door of clean.doors || []) {
      if (!Array.isArray(door.points) || door.points.length !== 2) continue;
      const mid = [(door.points[0][0] + door.points[1][0]) / 2, (door.points[0][1] + door.points[1][1]) / 2];
      const matched = [];
      for (const r of rooms) {
        if (r.floorId !== door.floorId) continue;
        const hit = r.points.some((p, i) => segmentDistance(mid, p, r.points[(i + 1) % r.points.length]) <= .45);
        if (hit) matched.push(r.id);
      }
      doorRooms.set(door.id, matched);
      const blocker = gateObjs.find(g => g.kind === 'blocker' && g.floorId === door.floorId && segmentPolygonDist(door.points[0], door.points[1], g.points) <= .8);
      const lockInfo = {};
      if (door.initial === 'closed') lockInfo.doorId = door.id;
      if (blocker) lockInfo.objId = blocker.id;
      for (let i = 0; i < matched.length; i++) {
        for (let j = i + 1; j < matched.length; j++) addEdge(matched[i], matched[j], lockInfo);
      }
    }

    // Open shared room edges / open wallHeight:0 rooms connect directly on the same floor.
    const edgeOnOpenSide = (room, otherPts) => {
      const openSet = new Set(roomOpenEdgeList(room));
      if (roomIsWallless(room)) return true;
      if (!openSet.size) return false;
      for (const idx of openSet) {
        if (idx < 0 || idx >= room.points.length) continue;
        const p = room.points[idx], q = room.points[(idx + 1) % room.points.length];
        const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
        if (otherPts.some((a, j) => segmentDistance(mid, a, otherPts[(j + 1) % otherPts.length]) <= .35)) return true;
      }
      return false;
    };
    let hasOpenCourtyardOrEdge = rooms.some(r => roomIsWallless(r) || roomOpenEdgeList(r).length > 0);
    for (let i = 0; i < rooms.length; i++) {
      for (let j = i + 1; j < rooms.length; j++) {
        const r1 = rooms[i], r2 = rooms[j];
        if (r1.floorId !== r2.floorId) continue;
        if (!sharedRoomEdge(r1.points, r2.points, .25)) continue;
        if (edgeOnOpenSide(r1, r2.points) || edgeOnOpenSide(r2, r1.points)) {
          hasOpenCourtyardOrEdge = true;
          const blocker = gateObjs.find(g => g.floorId === r1.floorId && polyNearPoly(r1.points, g.points, .35) && polyNearPoly(r2.points, g.points, .35));
          addEdge(r1.id, r2.id, blocker ? { objId: blocker.id } : {});
        }
      }
    }

    // Cross-floor stairs connectivity.
    for (const stair of clean.stairs || []) {
      if (!stair.points?.length) continue;
      const fromRooms = rooms.filter(r => r.floorId === stair.fromFloorId && polyNearPoly(stair.points, r.points, .8)).map(r => r.id);
      const toRooms = rooms.filter(r => r.floorId === stair.toFloorId && polyNearPoly(stair.points, r.points, .8)).map(r => r.id);
      for (const a of fromRooms) for (const b of toRooms) addEdge(a, b, {});
    }
    // Cross-floor vertical ladder connectivity.
    for (const obj of clean.objects || []) {
      if (obj.kind !== 'ladder') continue;
      const lad = resolveLadderGeometry(clean, obj);
      if (!lad || !lad.isCrossFloor || !lad.climbable) continue;
      const fromRooms = rooms.filter(r => r.floorId === lad.lowFloorId && (pointInPolygon(lad.bottomExit, r.points) || polyNearPoly(obj.points, r.points, 1.0))).map(r => r.id);
      const toRooms = rooms.filter(r => r.floorId === lad.upperFloorId && (pointInPolygon(lad.topExit, r.points) || (lad.openingPoints && polyNearPoly(lad.openingPoints, r.points, 1.0)))).map(r => r.id);
      for (const a of fromRooms) for (const b of toRooms) addEdge(a, b, {});
    }

    // Connected components & cyclomatic loop count.
    const V = rooms.length;
    const E = edgeMeta.size;
    let C = 0;
    const compVisited = new Set();
    for (const r of rooms) {
      if (compVisited.has(r.id)) continue;
      C += 1;
      const q = [r.id];
      compVisited.add(r.id);
      while (q.length) {
        const cur = q.shift();
        for (const e of adj.get(cur) || []) {
          if (!compVisited.has(e.to)) { compVisited.add(e.to); q.push(e.to); }
        }
      }
    }
    const loopCount = Math.max(0, E - V + C);

    const routes = clean.routes || [];
    const mainRoute = routes.find(rt => rt.kind === 'main') || routes[0];
    const startRoomId = (mainRoute?.points?.length ? roomContaining(mainRoute.floorId, mainRoute.points[0]) : null) || rooms[0]?.id || null;
    const endRoomIds = new Set();
    for (const rt of routes) {
      if (!['main', 'exit'].includes(rt.kind) || !rt.points?.length) continue;
      const last = rt.points[rt.points.length - 1];
      const rid = roomContaining(null, last) || roomContaining(rt.floorId, last);
      if (rid) endRoomIds.add(rid);
    }

    // Unconstrained BFS reachability from startRoomId.
    const reachableFromStart = new Set();
    if (startRoomId && adj.has(startRoomId)) {
      const q = [startRoomId];
      reachableFromStart.add(startRoomId);
      while (q.length) {
        const cur = q.shift();
        for (const e of adj.get(cur) || []) {
          if (!reachableFromStart.has(e.to)) { reachableFromStart.add(e.to); q.push(e.to); }
        }
      }
    }
    const unreachableRooms = rooms.filter(r => !reachableFromStart.has(r.id)).map(r => r.id);
    const doorlessRooms = rooms.filter(r => !(adj.get(r.id)?.length)).map(r => r.id);

    const unrewardedDeadEnds = [];
    for (const r of rooms) {
      const deg = (adj.get(r.id) || []).length;
      if (deg > 1 || r.id === startRoomId || endRoomIds.has(r.id)) continue;
      const hasObj = (clean.objects || []).some(o => o.floorId === r.floorId && !['floor-finish', 'floor-inlay'].includes(o.kind) && o.points?.length && pointInPolygon(polyCenter(o.points), r.points));
      const hasRewardEnemy = (clean.enemies || []).some(e => (e.roomId === r.id || (e.floorId === r.floorId && e.center && pointInPolygon(e.center, r.points))) && (e.tier !== 'normal' || e.branch === 'optional'));
      if (!hasObj && !hasRewardEnemy) unrewardedDeadEnds.push(r.id);
    }
    const deadEndRatio = V ? round2(unrewardedDeadEnds.length / V) : 0;

    let verticalOverlapPairs = 0;
    for (let i = 0; i < rooms.length; i++) {
      for (let j = i + 1; j < rooms.length; j++) {
        if (rooms[i].floorId === rooms[j].floorId) continue;
        const A = boxes.get(rooms[i].id), B = boxes.get(rooms[j].id);
        const ox = Math.max(0, Math.min(A.maxX, B.maxX) - Math.max(A.minX, B.minX));
        const oz = Math.max(0, Math.min(A.maxZ, B.maxZ) - Math.max(A.minZ, B.minZ));
        if (ox * oz > 1) verticalOverlapPairs += 1;
      }
    }

    // Progression deadlock check across doors, stateful blockers, and links[].
    const entityHostRoom = id => {
      if (!id) return null;
      if (roomById.has(id)) return id;
      const enemy = (clean.enemies || []).find(e => e.id === id);
      if (enemy) return enemy.roomId || (enemy.center ? roomContaining(enemy.floorId, enemy.center) : null);
      const obj = (clean.objects || []).find(o => o.id === id);
      if (obj?.points?.length) return roomContaining(obj.floorId, polyCenter(obj.points));
      const dr = doorRooms.get(id);
      return dr?.length ? dr[0] : null;
    };
    const unlockedDoors = new Set();
    const unlockedObjs = new Set();
    const triggeredLinks = new Set();
    let reachedProg = new Set();
    for (let pass = 0; pass < 32; pass++) {
      reachedProg = new Set();
      if (startRoomId && adj.has(startRoomId)) {
        const q = [startRoomId];
        reachedProg.add(startRoomId);
        while (q.length) {
          const cur = q.shift();
          for (const e of adj.get(cur) || []) {
            if (reachedProg.has(e.to)) continue;
            const rec = edgeMeta.get(e.key);
            const blocked = rec.locks.some(lk => (lk.doorId && !unlockedDoors.has(lk.doorId)) || (lk.objId && !unlockedObjs.has(lk.objId)));
            if (!blocked) { reachedProg.add(e.to); q.push(e.to); }
          }
        }
      }
      let progressed = false;
      for (const lk of clean.links || []) {
        if (triggeredLinks.has(lk.id)) continue;
        const fromList = Array.isArray(lk.from) ? lk.from : [lk.from];
        const fromRooms = fromList.map(entityHostRoom);
        const ready = lk.require === 'all'
          ? fromRooms.length > 0 && fromRooms.every(rid => rid && reachedProg.has(rid))
          : fromRooms.some(rid => rid && reachedProg.has(rid));
        if (!ready) continue;
        triggeredLinks.add(lk.id);
        progressed = true;
        for (const t of Array.isArray(lk.to) ? lk.to : [lk.to]) {
          const tid = typeof t === 'object' ? t.id : t;
          const tstate = typeof t === 'object' ? t.state : 'open';
          if (doorRooms.has(tid) && tstate === 'open') unlockedDoors.add(tid);
          const gate = gateObjs.find(g => g.id === tid);
          if (gate) {
            const targetObj = (clean.objects || []).find(o => o.id === tid);
            const st = targetObj?.states?.find(s => s.id === tstate);
            if (!st || (st.solid ?? targetObj.solid) === false || st.present === false || (gate.kind === 'bridge' && st.present !== false)) {
              unlockedObjs.add(tid);
            }
          }
        }
      }
      if (!progressed) break;
    }
    const deadlockedLinks = (clean.links || []).filter(lk => !triggeredLinks.has(lk.id)).map(lk => lk.id);
    const lockedOffRooms = [...reachableFromStart].filter(rid => !reachedProg.has(rid));

    // Pacing, combat readability, & obstacle reachability.
    const densities = [];
    const emptyCombatRooms = [];
    const blockedRooms = [];
    let maxRoomUnreachableRatio = 0;
    let combatRooms = 0, coverTotal = 0;
    const nonCoverKinds = new Set(['floor-finish', 'floor-inlay', 'roof', 'combat-space', 'extract', 'spawn']);
    const staticSolidObjects = (clean.objects || []).filter(o => o.solid === true && !o.states?.length && !nonCoverKinds.has(o.kind) && o.points?.length >= 3);
    for (const r of rooms) {
      const area = Math.max(1, r.area || polyAreaAbs(r.points));
      const enemyCount = (clean.enemies || []).filter(e => e.roomId === r.id || (e.floorId === r.floorId && e.center && pointInPolygon(e.center, r.points))).length;
      densities.push(enemyCount / area * 100);
      const roomCovers = (clean.objects || []).filter(o => o.floorId === r.floorId && o.solid === true && !nonCoverKinds.has(o.kind) && pointInsideOrVertexInside(o, r.points));
      if (enemyCount > 0) {
        combatRooms += 1;
        coverTotal += roomCovers.length;
        if (area >= 36 && roomCovers.length === 0) emptyCombatRooms.push(r.id);
      }
      const roomStatics = staticSolidObjects.filter(o => o.floorId === r.floorId && pointInsideOrVertexInside(o, r.points));
      if (roomStatics.length >= 2) {
        const sources = [];
        for (const d of clean.doors || []) {
          if (d.floorId !== r.floorId || d.points?.length !== 2) continue;
          const mid = [(d.points[0][0] + d.points[1][0]) * .5, (d.points[0][1] + d.points[1][1]) * .5];
          if ((doorRooms.get(d.id) || []).includes(r.id) || r.points.some((p, i) => segmentDistance(mid, p, r.points[(i + 1) % r.points.length]) <= .55)) {
            sources.push({ point: mid });
          }
        }
        for (const st of clean.stairs || []) {
          if ((st.fromFloorId === r.floorId || st.toFloorId === r.floorId) && st.points?.length && polyNearPoly(st.points, r.points, .6)) {
            sources.push({ point: polyCenter(st.points) });
          }
        }
        for (const rt of routes) {
          for (const p of rt.points || []) {
            if (pointInPolygon(p, r.points)) sources.push({ point: [p[0], p[1]] });
          }
        }
        if (sources.length) {
          const rb = boxes.get(r.id);
          const df = distanceField({
            rooms: [r],
            doors: [],
            solids: roomStatics,
            sources,
            bounds: { minX: rb.minX - .5, maxX: rb.maxX + .5, minZ: rb.minZ - .5, maxZ: rb.maxZ + .5 },
            cell: .45,
          });
          if (df.walkable > 0) {
            const ratio = round2(df.unreachable / df.walkable);
            maxRoomUnreachableRatio = Math.max(maxRoomUnreachableRatio, ratio);
            if (ratio > .15) blockedRooms.push(r.id);
          }
        }
      }
    }
    const meanDen = densities.length ? densities.reduce((a, b) => a + b, 0) / densities.length : 0;
    const densityStdDev = densities.length ? round2(Math.sqrt(densities.reduce((s, d) => s + (d - meanDen) ** 2, 0) / densities.length)) : 0;
    const coverPerCombatRoom = combatRooms ? round2(coverTotal / combatRooms) : 0;
    let minDoorEnemyDistM = null;
    const campedDoorEnemies = [];
    for (const d of clean.doors || []) {
      if (d.points?.length !== 2) continue;
      const hostIds = doorRooms.get(d.id) || [];
      for (const e of clean.enemies || []) {
        if (e.floorId !== d.floorId || !Array.isArray(e.center)) continue;
        const dist = segmentDistance(e.center, d.points[0], d.points[1]);
        if (minDoorEnemyDistM === null || dist < minDoorEnemyDistM) minDoorEnemyDistM = round2(dist);
        const erId = e.roomId || roomContaining(e.floorId, e.center);
        const er = erId ? roomById.get(erId) : null;
        if (er && hostIds.includes(er.id) && Math.max(1, er.area || polyAreaAbs(er.points)) >= 20 && dist < 2.3) {
          campedDoorEnemies.push({ enemyId: e.id, doorId: d.id, roomId: er.id, distM: round2(dist) });
        }
      }
    }

    const rewardObjKinds = new Set(['loot', 'chest', 'artifact', 'interaction', 'altar', 'display', 'supply', 'fountain', 'extract', 'bench']);
    const unrewardedOptionalRoutes = [];
    const mainPts = (mainRoute?.points || []).map(p => [p[0], p[1]]);
    for (const rt of routes) {
      if (!['optional', 'secret'].includes(rt.kind) || !rt.points?.length) continue;
      const last = rt.points[rt.points.length - 1];
      const endPt = [last[0], last[1]];
      const endRoomId = roomContaining(null, endPt) || roomContaining(rt.floorId, endPt);
      const endRoom = endRoomId ? roomById.get(endRoomId) : null;
      const loopsBackToMain = loopCount >= 1 && mainPts.some(mp => Math.hypot(mp[0] - endPt[0], mp[1] - endPt[1]) <= 4.5);
      const nearRewardObj = (clean.objects || []).some(o =>
        (rewardObjKinds.has(o.kind) || (Array.isArray(o.states) && o.states.length >= 2)) &&
        o.points?.length &&
        (Math.hypot(polyCenter(o.points)[0] - endPt[0], polyCenter(o.points)[1] - endPt[1]) <= 4.5 ||
          (endRoom && o.floorId === endRoom.floorId && pointInsideOrVertexInside(o, endRoom.points)))
      );
      const nearRewardEnemy = (clean.enemies || []).some(e =>
        (e.branch === 'optional' || e.tier === 'elite' || e.tier === 'boss') &&
        Array.isArray(e.center) &&
        (Math.hypot(e.center[0] - endPt[0], e.center[1] - endPt[1]) <= 5.0 ||
          (endRoom && (e.roomId === endRoom.id || (e.floorId === endRoom.floorId && pointInPolygon(e.center, endRoom.points)))))
      );
      if (!loopsBackToMain && !nearRewardObj && !nearRewardEnemy) {
        unrewardedOptionalRoutes.push(rt.id);
      }
    }

    const routePacing = analyzeRoutePacing(clean, clean.floors || []);
    const spatial = analyzeCourtyardsAndOverlooks(rooms, clean.floors || [], clean, pointInPolygon);
    const ue = buildUeWhiteboxSpec(clean);
    const solidCoverCount = (clean.objects || []).filter(o => o.solid === true && !nonCoverKinds.has(o.kind)).length;
    const statefulObjectCount = (clean.objects || []).filter(o => Array.isArray(o.states) && o.states.length >= 2).length;
    const nonRectRoomIds = rooms.filter(r => !isAxisRect(r.points)).map(r => r.id);

    let patchFidelity = null;
    if (opts.baseData && ((Array.isArray(opts.preserveIds) && opts.preserveIds.length) || Array.isArray(opts.allowedEditIds))) {
      const indexOf = doc => {
        const m = new Map();
        for (const k of ['rooms', 'doors', 'windows', 'objects', 'enemies', 'stairs', 'water', 'routes', 'links']) {
          for (const item of doc[k] || []) if (item?.id) m.set(item.id, item);
        }
        return m;
      };
      const baseIdx = indexOf(opts.baseData), curIdx = indexOf(clean);
      const missingIds = [], driftedIds = [];
      for (const pid of opts.preserveIds || []) {
        const a = baseIdx.get(pid), b = curIdx.get(pid);
        if (!b) { missingIds.push(pid); continue; }
        if (a && JSON.stringify(a.points || a.center) !== JSON.stringify(b.points || b.center)) driftedIds.push(pid);
      }
      const collateralIds = [];
      if (Array.isArray(opts.allowedEditIds)) {
        const allowed = new Set(opts.allowedEditIds);
        for (const [bid, baseItem] of baseIdx.entries()) {
          if (allowed.has(bid)) continue;
          const curItem = curIdx.get(bid);
          if (!curItem || JSON.stringify(baseItem) !== JSON.stringify(curItem)) collateralIds.push(bid);
        }
      }
      patchFidelity = { missingIds, driftedIds, collateralIds, intact: !missingIds.length && !driftedIds.length && !collateralIds.length };
    }

    return {
      counts: {
        floors: (clean.floors || []).length,
        rooms: V,
        nonRectRooms: nonRectRoomIds.length,
        doors: (clean.doors || []).length,
        stairs: (clean.stairs || []).length,
        objects: (clean.objects || []).length,
        statefulObjects: statefulObjectCount,
        solidCoverCount,
        enemies: (clean.enemies || []).length,
        routes: routes.length,
        routeKinds: [...new Set(routes.map(rt => rt.kind))],
        links: (clean.links || []).length,
      },
      topology: {
        nodes: V, edges: E, components: C, loopCount,
        nonRectRoomIds, nonRectRoomCount: nonRectRoomIds.length,
        startRoomId, endRoomIds: [...endRoomIds],
        unreachableRooms, doorlessRooms, unrewardedDeadEnds, deadEndRatio,
        verticalOverlapPairs, hasOpenCourtyardOrEdge,
      },
      spatial,
      navigation: { blockedRooms, maxRoomUnreachableRatio },
      progression: { deadlockedLinks, lockedOffRooms, noDeadlock: !deadlockedLinks.length && !lockedOffRooms.length },
      pacing: {
        densityStdDev, coverPerCombatRoom, minDoorEnemyDistM,
        emptyCombatRooms, doorSpawnCampCount: campedDoorEnemies.length, campedDoorEnemies,
        unrewardedOptionalRoutes, ...routePacing,
      },
      ue: { preflight: ue.preflight, expectedCounts: ue.expectedCounts },
      patchFidelity,
    };
  }

  function gradeBenchmarkCase(rawInput, caseSpec = {}, opts = {}) {
    const validator = opts.validator || root.WorkbenchValidate;
    const isPatch = Boolean(rawInput && (rawInput.patch || rawInput.upsertRooms || rawInput.upsertDoors || rawInput.upsertObjects) && opts.baseData);
    const expanded = isPatch
      ? applyAiPatch(opts.baseData, rawInput, { autoSnap: false }).data
      : expandRelativeLayout(rawInput);

    const preVal = validator ? validator.validate(expanded) : { errors: [], warnings: [] };
    const preSnapErrors = preVal.errors || [];
    const preSnapWarnings = preVal.warnings || [];

    let finalData = expanded, fixes = [];
    if (preSnapErrors.length === 0) {
      const snapped = snapAndClearGeometry(expanded);
      finalData = snapped.data;
      fixes = snapped.fixes;
    }
    const postVal = validator ? validator.validate(finalData) : { errors: [], warnings: [] };
    const postErrors = postVal.errors || [];
    const postWarnings = postVal.warnings || [];
    const totalSnapShiftM = round2(fixes.reduce((sum, fx) => sum + (Number.isFinite(fx.dist) ? fx.dist : Math.hypot(fx.dx || 0, fx.dz || 0)), 0));

    const checks = caseSpec.hardChecks || {};
    const metrics = evaluateMapMetrics(finalData, {
      baseData: opts.baseData,
      preserveIds: checks.preserveIds || [],
      allowedEditIds: checks.allowedEditIds || null,
    });
    const allIds = new Set();
    for (const k of ['floors', 'rooms', 'doors', 'objects', 'enemies', 'stairs', 'water', 'routes', 'links']) {
      for (const item of finalData[k] || []) if (item?.id) allIds.add(item.id);
    }

    const failedChecks = [];
    if (postErrors.length) failedChecks.push(`schema-errors:${postErrors.length}`);
    if (checks.requireZeroPreSnapErrors && preSnapErrors.length) failedChecks.push(`pre-snap-errors:${preSnapErrors.length}`);
    if (checks.requireZeroPostWarnings && postWarnings.length) failedChecks.push(`post-warnings:${postWarnings.map(w => w.code).join(',')}`);
    if (checks.maxPreSnapWarnings !== undefined && preSnapWarnings.length > checks.maxPreSnapWarnings) failedChecks.push(`pre-snap-warnings:${preSnapWarnings.length}>${checks.maxPreSnapWarnings}`);
    if (checks.maxSnapFixCount !== undefined && fixes.length > checks.maxSnapFixCount) failedChecks.push(`snap-fixes:${fixes.length}>${checks.maxSnapFixCount}`);
    if (checks.minFloors && metrics.counts.floors < checks.minFloors) failedChecks.push(`minFloors:${metrics.counts.floors}<${checks.minFloors}`);
    if (checks.minRooms && metrics.counts.rooms < checks.minRooms) failedChecks.push(`minRooms:${metrics.counts.rooms}<${checks.minRooms}`);
    if (checks.maxRooms && metrics.counts.rooms > checks.maxRooms) failedChecks.push(`maxRooms:${metrics.counts.rooms}>${checks.maxRooms}`);
    if (checks.minNonRectRooms && metrics.topology.nonRectRoomCount < checks.minNonRectRooms) failedChecks.push(`minNonRectRooms:${metrics.topology.nonRectRoomCount}<${checks.minNonRectRooms}`);
    if (checks.minObjects !== undefined && metrics.counts.objects < checks.minObjects) failedChecks.push(`minObjects:${metrics.counts.objects}<${checks.minObjects}`);
    if (checks.minStatefulObjects !== undefined && metrics.counts.statefulObjects < checks.minStatefulObjects) failedChecks.push(`minStatefulObjects:${metrics.counts.statefulObjects}<${checks.minStatefulObjects}`);
    if (checks.minEnemies !== undefined && metrics.counts.enemies < checks.minEnemies) failedChecks.push(`minEnemies:${metrics.counts.enemies}<${checks.minEnemies}`);
    if (checks.minLoopCount !== undefined && metrics.topology.loopCount < checks.minLoopCount) failedChecks.push(`minLoopCount:${metrics.topology.loopCount}<${checks.minLoopCount}`);
    if (checks.maxDeadEndRatio !== undefined && metrics.topology.deadEndRatio > checks.maxDeadEndRatio) failedChecks.push(`deadEndRatio:${metrics.topology.deadEndRatio}>${checks.maxDeadEndRatio}`);
    if (checks.zeroUnreachableRooms && metrics.topology.unreachableRooms.length) failedChecks.push(`unreachableRooms:${metrics.topology.unreachableRooms.join(',')}`);
    if (Array.isArray(checks.mustContainRouteKinds)) {
      for (const rk of checks.mustContainRouteKinds) {
        if (!metrics.counts.routeKinds.includes(rk)) failedChecks.push(`missingRouteKind:${rk}`);
      }
    }
    if (checks.minSolidCover && metrics.counts.solidCoverCount < checks.minSolidCover) failedChecks.push(`minSolidCover:${metrics.counts.solidCoverCount}<${checks.minSolidCover}`);
    if (checks.minStairs && metrics.counts.stairs < checks.minStairs) failedChecks.push(`minStairs:${metrics.counts.stairs}<${checks.minStairs}`);
    if (checks.requireStairBottom && metrics.ue.preflight.missingStairBottom.length) failedChecks.push(`missingStairBottom:${metrics.ue.preflight.missingStairBottom.join(',')}`);
    if (checks.minVerticalOverlapPairs && metrics.topology.verticalOverlapPairs < checks.minVerticalOverlapPairs) failedChecks.push(`verticalOverlap:${metrics.topology.verticalOverlapPairs}<${checks.minVerticalOverlapPairs}`);
    if (checks.requireOpenCourtyardOrEdge && !metrics.topology.hasOpenCourtyardOrEdge) failedChecks.push('missingOpenCourtyardOrEdge');
    if (checks.maxCourtyardCoverRatio !== undefined && metrics.spatial.maxCourtyardCoverRatio > checks.maxCourtyardCoverRatio) failedChecks.push(`courtyardCovered:${metrics.spatial.maxCourtyardCoverRatio}>${checks.maxCourtyardCoverRatio}`);
    if (checks.requireValidOverlook && (metrics.spatial.validOverlookCount < 1 || metrics.spatial.badOverlookRooms.length > 0)) failedChecks.push(`invalidOverlook:${metrics.spatial.badOverlookRooms.join(',') || 'none'}`);
    if (checks.minLinks && metrics.counts.links < checks.minLinks) failedChecks.push(`minLinks:${metrics.counts.links}<${checks.minLinks}`);
    if (checks.noDeadlock && !metrics.progression.noDeadlock) failedChecks.push(`deadlock:links=${metrics.progression.deadlockedLinks.join(',')};rooms=${metrics.progression.lockedOffRooms.join(',')}`);
    if (checks.minPeakPosition !== undefined && metrics.pacing.peakPosition !== null && metrics.pacing.peakPosition < checks.minPeakPosition) failedChecks.push(`peakPosition:${metrics.pacing.peakPosition}<${checks.minPeakPosition}`);
    if (checks.requirePrePeakRest && !metrics.pacing.hasPrePeakRest) failedChecks.push(`missingPrePeakRest:${metrics.pacing.prePeakRestM}m`);
    if (checks.minDoorEnemyDistM !== undefined && metrics.pacing.minDoorEnemyDistM !== null && metrics.pacing.minDoorEnemyDistM < checks.minDoorEnemyDistM) failedChecks.push(`doorEnemyTooClose:${metrics.pacing.minDoorEnemyDistM}<${checks.minDoorEnemyDistM}`);
    if (checks.maxEmptyCombatRooms !== undefined && metrics.pacing.emptyCombatRooms.length > checks.maxEmptyCombatRooms) failedChecks.push(`emptyCombatRooms:${metrics.pacing.emptyCombatRooms.join(',')}`);
    if (Array.isArray(checks.mustIncludeIds)) {
      for (const reqId of checks.mustIncludeIds) if (!allIds.has(reqId)) failedChecks.push(`missingId:${reqId}`);
    }
    if (metrics.patchFidelity && (metrics.patchFidelity.missingIds.length || metrics.patchFidelity.driftedIds.length)) {
      failedChecks.push(`patchDrift:missing=${metrics.patchFidelity.missingIds.join(',')};drifted=${metrics.patchFidelity.driftedIds.join(',')}`);
    }
    if (checks.zeroCollateralEdits && metrics.patchFidelity?.collateralIds?.length) {
      failedChecks.push(`collateralEdits:${metrics.patchFidelity.collateralIds.join(',')}`);
    }

    // Continuous design quality evaluation (deducts points even when hard gates pass).
    const qualityDeductions = [];
    const addQual = (code, points, detail) => { if (points > 0) qualityDeductions.push({ code, points, detail }); };
    if (metrics.topology.unrewardedDeadEnds.length) {
      addQual('unrewarded-dead-end', Math.min(12, metrics.topology.unrewardedDeadEnds.length * 4), metrics.topology.unrewardedDeadEnds.join(','));
    }
    if (metrics.pacing.emptyCombatRooms.length) {
      addQual('empty-combat-arena', Math.min(12, metrics.pacing.emptyCombatRooms.length * 4), metrics.pacing.emptyCombatRooms.join(','));
    }
    if (metrics.pacing.doorSpawnCampCount) {
      addQual('door-spawn-camp', Math.min(12, metrics.pacing.doorSpawnCampCount * 5), metrics.pacing.campedDoorEnemies.map(c => `${c.enemyId}@${c.doorId}(${c.distM}m)`).join(','));
    }
    if (metrics.spatial.coveredCourtyards.length) {
      const pts = Math.min(12, metrics.spatial.coveredCourtyards.reduce((s, c) => s + (c.coveredRatio >= .85 ? 8 : 4), 0));
      addQual('covered-courtyard', pts, metrics.spatial.coveredCourtyards.map(c => `${c.id}(${Math.round(c.coveredRatio * 100)}%)`).join(','));
    }
    if (metrics.spatial.badOverlookRooms.length) {
      addQual('bad-overlook-edge', Math.min(10, metrics.spatial.badOverlookRooms.length * 8), metrics.spatial.badOverlookRooms.join(','));
    }
    if (metrics.pacing.peakPosition !== null && metrics.pacing.peakPosition < .30 && metrics.pacing.mainLengthM >= 15) {
      addQual('inverted-pacing', 6, `peakPos=${metrics.pacing.peakPosition}`);
    }
    if (metrics.pacing.peakPosition !== null && !metrics.pacing.hasPrePeakRest && metrics.pacing.mainLengthM >= 25) {
      addQual('no-pre-peak-rest', 4, `rest=${metrics.pacing.prePeakRestM}m`);
    }
    if (metrics.pacing.unrewardedOptionalRoutes.length) {
      addQual('unrewarded-optional-route', Math.min(8, metrics.pacing.unrewardedOptionalRoutes.length * 4), metrics.pacing.unrewardedOptionalRoutes.join(','));
    }
    if (metrics.navigation.blockedRooms.length) {
      addQual('blocked-room-pocket', Math.min(10, metrics.navigation.blockedRooms.length * 5), metrics.navigation.blockedRooms.join(','));
    }
    if (metrics.ue.preflight.fallbackKindObjects.length) {
      addQual('ue-fallback-kind', Math.min(6, metrics.ue.preflight.fallbackKindObjects.length * 2), metrics.ue.preflight.fallbackKindObjects.map(o => `${o.id}:${o.kind}`).join(','));
    }

    const qualityPenalty = qualityDeductions.reduce((s, d) => s + d.points, 0);
    const qualityScore = postErrors.length ? 0 : Math.max(0, 100 - qualityPenalty);
    const totalGates = Math.max(1, Object.keys(checks).length + 1);
    const hardPenalty = failedChecks.length * Math.round(80 / Math.max(4, totalGates)) + Math.min(18, fixes.length * 4);
    const score = postErrors.length ? 0 : Math.max(0, Math.min(100, 100 - hardPenalty - qualityPenalty));

    return {
      caseId: caseSpec.id || null,
      passed: failedChecks.length === 0,
      score,
      qualityScore,
      qualityDeductions,
      preSnapErrors: preSnapErrors.length,
      preSnapWarnings: preSnapWarnings.map(w => w.code),
      snapFixCount: fixes.length,
      totalSnapShiftM,
      postErrors: postErrors.length,
      postWarnings: postWarnings.map(w => w.code),
      failedChecks,
      metrics,
    };
  }


  // Unified 8-angle stair geometry helper: always normalizes lowEnd (t=0) -> highEnd (t=1)
  // along unit climb vector (ux, uz) and across vector (vx, vz) = (-uz, ux).
  function resolveStairRamp(stair, roomsByFloor, elevationOf) {
    if (!stair || !stair.points?.length) return null;
    const box = boxOf(stair.points);
    const fromE = elevationOf(stair.fromFloorId);
    const toE = elevationOf(stair.toFloorId);
    const lowFloorId = fromE <= toE ? stair.fromFloorId : stair.toFloorId;
    const upperFloorId = fromE <= toE ? stair.toFloorId : stair.fromFloorId;
    const lowElev = Math.min(fromE, toE);
    const upperElev = Math.max(fromE, toE);
    const side = stairSide(stair, box, roomsByFloor, elevationOf);
    const climbsUp = toE >= fromE;
    const ux = climbsUp ? side.ux : -side.ux;
    const uz = climbsUp ? side.uz : -side.uz;
    const vx = -uz, vz = ux;
    const climbSign = climbsUp ? side.sign : -side.sign;
    let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
    for (const p of stair.points) {
      const u = p[0] * ux + p[1] * uz;
      const v = p[0] * vx + p[1] * vz;
      if (u < uMin) uMin = u;
      if (u > uMax) uMax = u;
      if (v < vMin) vMin = v;
      if (v > vMax) vMax = v;
    }
    const length = Math.max(0.2, uMax - uMin);
    const width = Math.max(0.2, vMax - vMin);
    const uMid = (uMin + uMax) / 2;
    const vMid = (vMin + vMax) / 2;
    const cx = uMid * ux + vMid * vx;
    const cz = uMid * uz + vMid * vz;
    const halfLen = length / 2;
    const halfWid = width / 2;
    const ptLocal = (du, dv) => [cx + du * ux + dv * vx, cz + du * uz + dv * vz];
    const lowEdge = ptLocal(-halfLen, 0);
    const highEdge = ptLocal(halfLen, 0);
    const lowMouth = ptLocal(-halfLen - 0.45, 0);
    const highMouth = ptLocal(halfLen + 0.45, 0);
    const leftRail = [ptLocal(-halfLen, -halfWid), ptLocal(halfLen, -halfWid)];
    const rightRail = [ptLocal(-halfLen, halfWid), ptLocal(halfLen, halfWid)];
    const localOf = (px, pz) => [(px - cx) * ux + (pz - cz) * uz, (px - cx) * vx + (pz - cz) * vz];
    const tAt = (px, pz) => {
      const du = (px - cx) * ux + (pz - cz) * uz;
      return Math.max(0, Math.min(1, (du + halfLen) / length));
    };
    const surfaceY = (px, pz) => lowElev + (upperElev - lowElev) * tAt(px, pz);
    const [lo, hi] = side.axis === 'x' ? [box.minX, box.maxX] : [box.minZ, box.maxZ];
    const [acrossLo, acrossHi] = side.axis === 'x' ? [box.minZ, box.maxZ] : [box.minX, box.maxX];
    const acrossMid = (acrossLo + acrossHi) / 2;
    return {
      id: stair.id,
      box,
      axis: side.axis,
      isDiagonal: Boolean(side.isDiagonal),
      climbSign,
      ux, uz, vx, vz, cx, cz, halfLen, halfWid,
      yawRad: Math.atan2(uz, ux),
      lowFloorId,
      upperFloorId,
      lowElev,
      upperElev,
      lo, hi,
      acrossLo, acrossHi, acrossMid,
      width, length,
      lowEdge, highEdge, lowMouth, highMouth,
      leftRail, rightRail,
      ptLocal, localOf,
      tAt, surfaceY,
    };
  }

  // Unified vertical ladder geometry & compact hatch-opening resolver.
  // Supports both cross-floor ladders (cutting a small hatch in upperFloorId) and same-floor platform ladders.
  function resolveLadderGeometry(data, obj, opts = {}) {
    if (!obj || obj.kind !== 'ladder' || !Array.isArray(obj.points) || obj.points.length < 3) return null;
    const overrides = opts.overrides || {};
    const floors = data?.floors || [];
    const elevMap = new Map(floors.map(f => [f.id, Number.isFinite(f.elevation) ? f.elevation : 0]));
    const elevOf = id => (elevMap.has(id) ? elevMap.get(id) : 0);
    const current = resolveObject(obj, overrides);
    const present = current.present !== false;
    const mountSide = DIR8_VEC[obj.mountSide] ? obj.mountSide : 'S';
    const [nx, nz] = DIR8_VEC[mountSide]; // outward normal pointing toward the climber's mount side
    const tx = -nz, tz = nx;             // tangent along ladder rungs
    let cx = 0, cz = 0;
    for (const p of obj.points) { cx += p[0]; cz += p[1]; }
    cx /= obj.points.length;
    cz /= obj.points.length;
    let tMin = Infinity, tMax = -Infinity;
    for (const p of obj.points) {
      const tv = (p[0] - cx) * tx + (p[1] - cz) * tz;
      if (tv < tMin) tMin = tv;
      if (tv > tMax) tMax = tv;
    }
    const rawW = Number.isFinite(Number(obj.ladderWidth)) && Number(obj.ladderWidth) > 0.3
      ? Number(obj.ladderWidth)
      : (tMax - tMin);
    const width = Math.max(0.55, Math.min(2.4, rawW > 0.2 ? rawW : 0.85));

    const hasFrom = Boolean(obj.fromFloorId && elevMap.has(obj.fromFloorId));
    const hasTo = Boolean(obj.toFloorId && elevMap.has(obj.toFloorId));
    const fromE = hasFrom ? elevOf(obj.fromFloorId) : elevOf(obj.floorId);
    const toE = hasTo ? elevOf(obj.toFloorId) : fromE;
    const isCrossFloor = hasFrom && hasTo && obj.fromFloorId !== obj.toFloorId && Math.abs(toE - fromE) > 0.1;

    let lowFloorId, upperFloorId, bottomY, topY;
    if (isCrossFloor) {
      lowFloorId = fromE <= toE ? obj.fromFloorId : obj.toFloorId;
      upperFloorId = fromE <= toE ? obj.toFloorId : obj.fromFloorId;
      bottomY = Math.min(fromE, toE);
      topY = Math.max(fromE, toE);
    } else {
      lowFloorId = hasFrom ? obj.fromFloorId : (obj.floorId || floors[0]?.id || '1F');
      upperFloorId = lowFloorId;
      const baseH = Number.isFinite(current.baseHeight) ? current.baseHeight : (Number.isFinite(obj.baseHeight) ? obj.baseHeight : 0);
      bottomY = elevOf(lowFloorId) + baseH;
      const h = Number.isFinite(current.height) && current.height > 0.3
        ? current.height
        : (Number.isFinite(obj.height) && obj.height > 0.3 ? obj.height : 2.5);
      topY = bottomY + h;
    }

    const pm = normalizePlayerMetrics(data?.meta?.player || {});
    const minOpen = Math.max(0.85, pm.radius * 2 + 0.30);
    const openSize = Number.isFinite(Number(obj.openingSize)) && Number(obj.openingSize) >= 0.6
      ? Math.min(2.8, Number(obj.openingSize))
      : Math.max(minOpen, Math.min(1.25, width + 0.25));
    const hasOpening = isCrossFloor && !(obj.closeOpeningWhenHidden === true && !present);
    const ocx = cx + nx * 0.20;
    const ocz = cz + nz * 0.20;
    const ho = openSize / 2;
    const r2 = v => Number(v.toFixed(2));
    const openingPoints = hasOpening ? [
      [r2(ocx - tx * ho - nx * ho), r2(ocz - tz * ho - nz * ho)],
      [r2(ocx + tx * ho - nx * ho), r2(ocz + tz * ho - nz * ho)],
      [r2(ocx + tx * ho + nx * ho), r2(ocz + tz * ho + nz * ho)],
      [r2(ocx - tx * ho + nx * ho), r2(ocz - tz * ho + nz * ho)],
    ] : null;
    const openingBox = openingPoints ? boxOf(openingPoints) : null;

    const railCenter = [r2(cx - nx * 0.08), r2(cz - nz * 0.08)];
    const climbPos = [r2(cx + nx * 0.32), r2(cz + nz * 0.32)];

    const rooms = (data?.rooms || []).filter(r => r.points?.length >= 3);
    const objects = data?.objects || [];
    const pointBlockedAt = (pt, fid, yRef) => {
      for (const other of objects) {
        if (other.id === obj.id || other.kind === 'ladder' || !other.points?.length) continue;
        const ort = resolveObject(other, overrides, data);
        if ((other.kind === 'wall' ? ort.floorId ?? other.floorId : other.floorId) !== fid) continue;
        if (!ort.present || ort.solid === false || !ort.points?.length) continue;
        const obase = elevOf(fid) + (ort.baseHeight || 0);
        const oh = other.kind === 'wall' ? ort.height : (Number.isFinite(ort.height) && ort.height > 0 ? ort.height : defaultHeight(other.kind));
        if (other.kind === 'wall' && oh === 0) continue;
        if (obase <= yRef + pm.height - 0.1 && obase + oh > yRef + pm.stepHeight + 0.05) {
          if (pointInPolygon(pt, ort.points)) return true;
        }
      }
      return false;
    };
    const inFloorRoom = (pt, fid) => rooms.some(r => r.floorId === fid && pointInPolygon(pt, r.points));

    // Smart bottom entry/exit: prefer +n (front of ladder), then ±t, then -n
    const botOff = Math.max(0.62, pm.radius + 0.32);
    const botCandidates = [
      [r2(cx + nx * botOff), r2(cz + nz * botOff)],
      [r2(cx + tx * (width / 2 + 0.45)), r2(cz + tz * (width / 2 + 0.45))],
      [r2(cx - tx * (width / 2 + 0.45)), r2(cz - tz * (width / 2 + 0.45))],
      [r2(cx - nx * botOff), r2(cz - nz * botOff)],
    ];
    let bottomExit = botCandidates[0];
    let bottomHasRoom = false;
    for (const c of botCandidates) {
      if (inFloorRoom(c, lowFloorId) && !pointBlockedAt(c, lowFloorId, bottomY)) {
        bottomExit = c;
        bottomHasRoom = true;
        break;
      }
    }
    if (!bottomHasRoom) bottomHasRoom = inFloorRoom(climbPos, lowFloorId);

    // Smart top exit/landing:
    // Cross-floor: outside compact hatch on upperFloorId, preferring -n (climb over) then +n (back against wall) then ±t.
    // Same-floor: prefer standable object top near topY on -n / ±t / +n side.
    let topExit = null;
    let topHasSurface = false;
    if (isCrossFloor) {
      const topOff = ho + Math.max(0.45, pm.radius + 0.16);
      const topCandidates = [
        [r2(ocx - nx * topOff), r2(ocz - nz * topOff)],
        [r2(ocx + nx * topOff), r2(ocz + nz * topOff)],
        [r2(ocx + tx * topOff), r2(ocz + tz * topOff)],
        [r2(ocx - tx * topOff), r2(ocz - tz * topOff)],
      ];
      topExit = topCandidates[0];
      for (const c of topCandidates) {
        if (openingPoints && pointInPolygon(c, openingPoints)) continue;
        if (inFloorRoom(c, upperFloorId) && !pointBlockedAt(c, upperFloorId, topY)) {
          topExit = c;
          topHasSurface = true;
          break;
        }
      }
    } else {
      const platOff = Math.max(0.60, pm.radius + 0.30);
      const topCandidates = [
        [r2(cx - nx * platOff), r2(cz - nz * platOff)],
        [r2(cx + tx * (width / 2 + 0.45)), r2(cz + tz * (width / 2 + 0.45))],
        [r2(cx - tx * (width / 2 + 0.45)), r2(cz - tz * (width / 2 + 0.45))],
        [r2(cx + nx * platOff), r2(cz + nz * platOff)],
      ];
      topExit = topCandidates[0];
      for (const c of topCandidates) {
        const hitPlat = objects.find(other => {
          if (other.id === obj.id || other.kind === 'ladder' || other.floorId !== lowFloorId || !other.points?.length) return false;
          const ort = resolveRuntimeObject(data, other, { overrides });
          if (!ort.present || !ort.isStandable || !ort.points?.length) return false;
          return Math.abs(ort.topY - topY) <= 0.65 && pointInPolygon(c, ort.points);
        });
        if (hitPlat) {
          topExit = c;
          topHasSurface = true;
          break;
        }
      }
      if (!topHasSurface) topHasSurface = inFloorRoom(topExit, upperFloorId);
    }

    const climbSpeed = Number.isFinite(Number(obj.climbSpeed)) && Number(obj.climbSpeed) > 0.3
      ? Number(obj.climbSpeed)
      : 2.8;
    const climbable = obj.climbable !== false && current.climbable !== false && present;
    const npcClimbable = obj.npcClimbable === true;
    const faceYaw = Math.atan2(-nz, nx); // Three.js walk yaw looking toward (-nx, -nz) (into ladder rungs)

    return {
      id: obj.id,
      name: obj.name || obj.id,
      present,
      climbable,
      npcClimbable,
      isCrossFloor,
      mountSide,
      nx, nz, tx, tz,
      cx: r2(cx), cz: r2(cz),
      width,
      height: Math.max(0.3, topY - bottomY),
      lowFloorId,
      upperFloorId,
      bottomY,
      topY,
      openSize,
      hasOpening,
      openingCenter: [r2(ocx), r2(ocz)],
      openingPoints,
      openingBox,
      railCenter,
      climbPos,
      bottomExit,
      topExit,
      bottomHasRoom,
      topHasSurface,
      climbSpeed,
      faceYaw,
      yawRad: Math.atan2(tz, tx),
    };
  }

  // Unified floor openings collector shared by 3D floor cutouts, walk physics, headroom checks & exporters.
  // Returns Map<floorId, Array<{ id, sourceType: 'stairs'|'ladder', points, box }>>.
  function collectFloorOpenings(data, opts = {}) {
    const byFloor = new Map();
    if (!data) return byFloor;
    const floors = data.floors || [];
    const elevMap = new Map(floors.map(f => [f.id, Number.isFinite(f.elevation) ? f.elevation : 0]));
    const elevOf = id => (elevMap.has(id) ? elevMap.get(id) : 0);
    const pushOpening = (floorId, entry) => {
      if (!floorId || !entry?.points?.length) return;
      if (!byFloor.has(floorId)) byFloor.set(floorId, []);
      byFloor.get(floorId).push(entry);
    };
    for (const stair of data.stairs || []) {
      if (!stair.points || stair.points.length < 3) continue;
      if (!elevMap.has(stair.fromFloorId) || !elevMap.has(stair.toFloorId)) continue;
      const fromE = elevOf(stair.fromFloorId), toE = elevOf(stair.toFloorId);
      if (fromE === toE) continue;
      const box = boxOf(stair.points);
      if (box.maxX <= box.minX || box.maxZ <= box.minZ) continue;
      const upperFloorId = fromE > toE ? stair.fromFloorId : stair.toFloorId;
      pushOpening(upperFloorId, { id: stair.id, sourceType: 'stairs', points: stair.points, box });
    }
    for (const obj of data.objects || []) {
      if (obj.kind !== 'ladder') continue;
      const lad = resolveLadderGeometry(data, obj, opts);
      if (!lad || !lad.hasOpening || !lad.openingPoints) continue;
      pushOpening(lad.upperFloorId, { id: obj.id, sourceType: 'ladder', points: lad.openingPoints, box: lad.openingBox });
    }
    return byFloor;
  }

  // Multi-floor A* navigation pathfinder across rooms, open doors, and stairs.
  // Returns array of 3D waypoints [{ x, z, y, floorId, via }] or null if unreachable.
  function findNavPath(data, start, goal, opts = {}) {
    if (!data || !start || !goal) return null;
    if (data.terrain?.surfaces?.length && root.WorkbenchSpatial?.findUnifiedMultiLayerNavPath) {
      return root.WorkbenchSpatial.findUnifiedMultiLayerNavPath(data, start, goal, opts);
    }
    const overrides = opts.overrides || {};
    const floors = data.floors || [];
    const elevMap = new Map(floors.map(f => [f.id, Number.isFinite(f.elevation) ? f.elevation : 0]));
    const elevationOf = id => (elevMap.has(id) ? elevMap.get(id) : 0);
    const rooms = (data.rooms || []).filter(r => r.points?.length >= 3);
    const roomsByFloor = new Map();
    for (const r of rooms) {
      if (!roomsByFloor.has(r.floorId)) roomsByFloor.set(r.floorId, []);
      roomsByFloor.get(r.floorId).push(r);
    }

    const findFloorAt = (x, z, yHint, floorHint) => {
      if (floorHint && elevMap.has(floorHint)) return floorHint;
      let best = null, bestDiff = Infinity;
      for (const r of rooms) {
        if (!pointInPolygon([x, z], r.points)) continue;
        const diff = Number.isFinite(yHint) ? Math.abs(elevationOf(r.floorId) - yHint) : 0;
        if (diff < bestDiff) { bestDiff = diff; best = r.floorId; }
      }
      return best || floors[0]?.id || '1F';
    };

    const startFloor = findFloorAt(start.x, start.z, start.y, start.floorId);
    const goalFloor = findFloorAt(goal.x, goal.z, goal.y, goal.floorId);
    const startY = Number.isFinite(start.y) ? start.y : elevationOf(startFloor);
    const goalY = Number.isFinite(goal.y) ? goal.y : elevationOf(goalFloor);

    const roomAt = (x, z, fid) => (roomsByFloor.get(fid) || []).find(r => pointInPolygon([x, z], r.points)) || null;

    // Build graph nodes: start (0), goal (1), room centers, open door midpoints, stair mouths
    const nodes = [
      { id: '__start__', x: start.x, z: start.z, y: startY, floorId: startFloor, roomId: roomAt(start.x, start.z, startFloor)?.id || null, via: 'start' },
      { id: '__goal__', x: goal.x, z: goal.z, y: goalY, floorId: goalFloor, roomId: roomAt(goal.x, goal.z, goalFloor)?.id || null, via: 'goal' },
    ];
    const adj = [[], []];
    const addNode = node => { const idx = nodes.length; nodes.push(node); adj.push([]); return idx; };
    const connect = (i, j, costMul = 1) => {
      const a = nodes[i], b = nodes[j];
      const w = Math.hypot(a.x - b.x, a.z - b.z, (a.y - b.y) * 1.4) * costMul;
      adj[i].push({ to: j, w });
      adj[j].push({ to: i, w });
    };

    const roomNodeIdx = new Map();
    for (const r of rooms) {
      const c = polyCenter(r.points);
      // Pick interior point if polyCenter falls outside concave room
      const pt = pointInPolygon(c, r.points) ? c : r.points[0];
      const idx = addNode({ id: `room:${r.id}`, x: pt[0], z: pt[1], y: elevationOf(r.floorId), floorId: r.floorId, roomId: r.id, via: 'room' });
      roomNodeIdx.set(r.id, idx);
    }

    // Link start & goal to their containing room (or nearest room on same floor)
    const linkEndpoint = epIdx => {
      const ep = nodes[epIdx];
      if (ep.roomId && roomNodeIdx.has(ep.roomId)) {
        connect(epIdx, roomNodeIdx.get(ep.roomId));
        return;
      }
      let bestIdx = -1, bestD = Infinity;
      for (const r of roomsByFloor.get(ep.floorId) || []) {
        const idx = roomNodeIdx.get(r.id);
        const d = Math.hypot(nodes[idx].x - ep.x, nodes[idx].z - ep.z);
        if (d < bestD) { bestD = d; bestIdx = idx; }
      }
      if (bestIdx >= 0) connect(epIdx, bestIdx);
    };
    linkEndpoint(0);
    linkEndpoint(1);

    // Direct connection if start and goal are in the same room on the same floor
    if (nodes[0].floorId === nodes[1].floorId && nodes[0].roomId && nodes[0].roomId === nodes[1].roomId) {
      connect(0, 1, 0.95);
    }

    // Open doors connect touching rooms on the same floor
    for (const d of data.doors || []) {
      if (!d.points || d.points.length !== 2) continue;
      const st = overrides[d.id] ?? d.initial ?? 'open';
      if (st === 'closed' && !opts.ignoreClosedDoors) continue;
      const mid = [(d.points[0][0] + d.points[1][0]) / 2, (d.points[0][1] + d.points[1][1]) / 2];
      const fid = d.floorId;
      const touching = [];
      for (const r of roomsByFloor.get(fid) || []) {
        const onEdge = r.points.some((p, i) => segmentDistance(mid, p, r.points[(i + 1) % r.points.length]) <= 0.45);
        if (onEdge || pointInPolygon(mid, r.points)) touching.push(r.id);
      }
      if (touching.length >= 2) {
        const dIdx = addNode({ id: `door:${d.id}`, x: mid[0], z: mid[1], y: elevationOf(fid), floorId: fid, roomId: null, via: 'door' });
        for (const rid of touching) {
          if (roomNodeIdx.has(rid)) connect(dIdx, roomNodeIdx.get(rid));
          if (nodes[0].roomId === rid) connect(0, dIdx);
          if (nodes[1].roomId === rid) connect(1, dIdx);
        }
      }
    }

    // Same-floor open-air / open-edge rooms touching directly also connect
    for (const [fid, fRooms] of roomsByFloor.entries()) {
      for (let i = 0; i < fRooms.length; i++) {
        for (let j = i + 1; j < fRooms.length; j++) {
          const a = fRooms[i], b = fRooms[j];
          const openPass = roomIsWallless(a) || roomIsWallless(b) || roomOpenEdgeList(a).length > 0 || roomOpenEdgeList(b).length > 0;
          if (!openPass) continue;
          const edge = sharedRoomEdge(a.points, b.points, 0.25);
          if (!edge) continue;
          const mid = edge.ptAt((edge.s0 + edge.s1) / 2);
          const eIdx = addNode({ id: `open:${a.id}:${b.id}`, x: mid[0], z: mid[1], y: elevationOf(fid), floorId: fid, roomId: null, via: 'open-edge' });
          connect(eIdx, roomNodeIdx.get(a.id));
          connect(eIdx, roomNodeIdx.get(b.id));
        }
      }
    }

    // Stairs connect lowFloor room <-> lowMouth <-> lowEdge <-> highEdge <-> highMouth <-> upperFloor room
    for (const st of data.stairs || []) {
      const ramp = resolveStairRamp(st, roomsByFloor, elevationOf);
      if (!ramp) continue;
      const findNearestRoomOnFloor = (pt, fid) => {
        const direct = roomAt(pt[0], pt[1], fid);
        if (direct) return direct.id;
        let best = null, bestD = Infinity;
        for (const r of roomsByFloor.get(fid) || []) {
          const b = boxOf(r.points);
          const cx = Math.max(b.minX, Math.min(b.maxX, pt[0]));
          const cz = Math.max(b.minZ, Math.min(b.maxZ, pt[1]));
          const d = Math.hypot(pt[0] - cx, pt[1] - cz);
          if (d < bestD) { bestD = d; best = r.id; }
        }
        return best;
      };
      const lowRoomId = findNearestRoomOnFloor(ramp.lowMouth, ramp.lowFloorId);
      const highRoomId = findNearestRoomOnFloor(ramp.highMouth, ramp.upperFloorId);
      if (!lowRoomId || !highRoomId) continue;

      const nLowMouth = addNode({ id: `st:${st.id}:lm`, x: ramp.lowMouth[0], z: ramp.lowMouth[1], y: ramp.lowElev, floorId: ramp.lowFloorId, roomId: lowRoomId, via: 'stair-entry' });
      const nLowEdge = addNode({ id: `st:${st.id}:le`, x: ramp.lowEdge[0], z: ramp.lowEdge[1], y: ramp.lowElev, floorId: ramp.lowFloorId, roomId: lowRoomId, via: 'stair' });
      const nHighEdge = addNode({ id: `st:${st.id}:he`, x: ramp.highEdge[0], z: ramp.highEdge[1], y: ramp.upperElev, floorId: ramp.upperFloorId, roomId: highRoomId, via: 'stair' });
      const nHighMouth = addNode({ id: `st:${st.id}:hm`, x: ramp.highMouth[0], z: ramp.highMouth[1], y: ramp.upperElev, floorId: ramp.upperFloorId, roomId: highRoomId, via: 'stair-exit' });

      connect(roomNodeIdx.get(lowRoomId), nLowMouth);
      if (nodes[0].roomId === lowRoomId) connect(0, nLowMouth);
      if (nodes[1].roomId === lowRoomId) connect(1, nLowMouth);
      connect(nLowMouth, nLowEdge);
      connect(nLowEdge, nHighEdge, 1.05);
      connect(nHighEdge, nHighMouth);
      connect(nHighMouth, roomNodeIdx.get(highRoomId));
      if (nodes[0].roomId === highRoomId) connect(0, nHighMouth);
      if (nodes[1].roomId === highRoomId) connect(1, nHighMouth);
    }

    // Vertical ladders connect lowFloor room <-> bottomExit <-> climbPos (low/high) <-> topExit <-> upperFloor room
    if (opts.allowLadders !== false) {
      const findNearestRoomForLadder = (pt, fid) => {
        const direct = roomAt(pt[0], pt[1], fid);
        if (direct) return direct.id;
        let best = null, bestD = Infinity;
        for (const r of roomsByFloor.get(fid) || []) {
          const b = boxOf(r.points);
          const cx = Math.max(b.minX, Math.min(b.maxX, pt[0]));
          const cz = Math.max(b.minZ, Math.min(b.maxZ, pt[1]));
          const d = Math.hypot(pt[0] - cx, pt[1] - cz);
          if (d < bestD) { bestD = d; best = r.id; }
        }
        return best;
      };
      for (const obj of data.objects || []) {
        if (obj.kind !== 'ladder') continue;
        const lad = resolveLadderGeometry(data, obj, { overrides });
        if (!lad || !lad.climbable || !lad.isCrossFloor) continue;
        if (opts.forNpc && !lad.npcClimbable) continue;
        const lowRoomId = findNearestRoomForLadder(lad.bottomExit, lad.lowFloorId);
        const highRoomId = findNearestRoomForLadder(lad.topExit, lad.upperFloorId);
        if (!lowRoomId || !highRoomId) continue;

        const nBotMouth = addNode({ id: `lad:${obj.id}:bm`, x: lad.bottomExit[0], z: lad.bottomExit[1], y: lad.bottomY, floorId: lad.lowFloorId, roomId: lowRoomId, via: 'ladder-entry', ladderId: obj.id });
        const nBotClimb = addNode({ id: `lad:${obj.id}:bc`, x: lad.climbPos[0], z: lad.climbPos[1], y: lad.bottomY, floorId: lad.lowFloorId, roomId: lowRoomId, via: 'ladder', ladderId: obj.id });
        const nTopClimb = addNode({ id: `lad:${obj.id}:tc`, x: lad.climbPos[0], z: lad.climbPos[1], y: lad.topY, floorId: lad.upperFloorId, roomId: highRoomId, via: 'ladder', ladderId: obj.id });
        const nTopMouth = addNode({ id: `lad:${obj.id}:tm`, x: lad.topExit[0], z: lad.topExit[1], y: lad.topY, floorId: lad.upperFloorId, roomId: highRoomId, via: 'ladder-exit', ladderId: obj.id });

        connect(roomNodeIdx.get(lowRoomId), nBotMouth);
        if (nodes[0].roomId === lowRoomId) connect(0, nBotMouth);
        if (nodes[1].roomId === lowRoomId) connect(1, nBotMouth);
        connect(nBotMouth, nBotClimb);
        connect(nBotClimb, nTopClimb, 1.45);
        connect(nTopClimb, nTopMouth);
        connect(nTopMouth, roomNodeIdx.get(highRoomId));
        if (nodes[0].roomId === highRoomId) connect(0, nTopMouth);
        if (nodes[1].roomId === highRoomId) connect(1, nTopMouth);
      }
    }

    // A* search from 0 (__start__) to 1 (__goal__)
    const gScore = new Float64Array(nodes.length).fill(Infinity);
    const fScore = new Float64Array(nodes.length).fill(Infinity);
    const prev = new Int32Array(nodes.length).fill(-1);
    const closed = new Uint8Array(nodes.length);
    const h = i => Math.hypot(nodes[i].x - nodes[1].x, nodes[i].z - nodes[1].z, (nodes[i].y - nodes[1].y) * 1.4);
    gScore[0] = 0;
    fScore[0] = h(0);
    const open = [0];

    while (open.length) {
      let bestPos = 0;
      for (let k = 1; k < open.length; k++) if (fScore[open[k]] < fScore[open[bestPos]]) bestPos = k;
      const cur = open.splice(bestPos, 1)[0];
      if (cur === 1) break;
      if (closed[cur]) continue;
      closed[cur] = 1;
      for (const edge of adj[cur]) {
        if (closed[edge.to]) continue;
        const cand = gScore[cur] + edge.w;
        if (cand < gScore[edge.to]) {
          prev[edge.to] = cur;
          gScore[edge.to] = cand;
          fScore[edge.to] = cand + h(edge.to);
          open.push(edge.to);
        }
      }
    }

    if (prev[1] === -1 && nodes[0].id !== nodes[1].id) return null;
    const path = [];
    for (let cur = 1; cur !== -1; cur = prev[cur]) {
      const n = nodes[cur];
      path.push({ x: Number(n.x.toFixed(2)), z: Number(n.z.toFixed(2)), y: Number(n.y.toFixed(2)), floorId: n.floorId, via: n.via });
    }
    path.reverse();
    return path;
  }

  // Canonical Trigger Types & Event Actions catalog (shared by 2D editor, 3D interactive walkthrough, AI tools & Unity export).
  const TRIGGER_TYPES = [
    { id: 'interact', badge: 'F', label: '按 F 交互', labelEn: 'Press F Interact', genres: ['通用', 'ARPG', '解谜'], defaultRadius: 2.4, desc: '走到触发物旁按 F 键触发（支持反复开关）' },
    { id: 'enter_zone', badge: '踩', label: '进入区域 / 绊线', labelEn: 'Enter Zone / Tripwire', genres: ['通用', 'ARPG', '潜行'], defaultRadius: 1.8, desc: '走入触发区或房间时自动触发' },
    { id: 'pressure_plate', badge: '压', label: '踩压踏板', labelEn: 'Pressure Plate', genres: ['解谜', 'ARPG'], defaultRadius: 1.5, desc: '站上激活，可勾选离开后自动复位' },
    { id: 'kill', badge: '杀', label: '击杀目标', labelEn: 'Defeat Enemy', genres: ['ARPG', '潜行'], defaultRadius: 3.2, desc: '走近敌人按 F 模拟击杀后立即触发' },
    { id: 'clear_room', badge: '清', label: '清空房间', labelEn: 'Clear Room', genres: ['ARPG', '副本波次'], desc: '击败指定房间内全部敌人后自动触发' },
    { id: 'capture_point', badge: '占', label: '占点 / 读条', labelEn: 'Capture / Hold', genres: ['PVP', '搜打撤'], defaultRadius: 2.2, defaultHoldSec: 2.5, desc: '在圈内停留读条至 100% 触发' },
    { id: 'stealth_sight', badge: '视', label: '潜行视线警戒', labelEn: 'Stealth Sight Cone', genres: ['潜行'], defaultSightRange: 8.0, defaultSightAngle: 65, defaultHoldSec: 1.2, desc: '带实墙遮挡的扇形视锥，暴露读满即触发警报/事件' },
    { id: 'kill_all', badge: '全', label: '击杀波次/全部目标', labelEn: 'Defeat Wave / All Targets', genres: ['ARPG', '剧情'], desc: '击败 from 列表中的全部敌人后自动触发' },
    { id: 'node_enter', badge: '节', label: '进入任务节点', labelEn: 'Enter Story Node', genres: ['剧情', 'ARPG'], desc: '玩家首次进入任务节点范围时触发' },
    { id: 'node_complete', badge: '完', label: '任务节点完成', labelEn: 'Complete Story Node', genres: ['剧情', 'ARPG'], desc: '指定任务节点达成目标条件后触发' },
    { id: 'cutscene_end', badge: '演', label: '演出结束', labelEn: 'Cutscene Finished', genres: ['剧情', '通用'], desc: '指定过场演出播放完成或跳过结算后触发' },
    { id: 'boss_phase', badge: '阶', label: '首领阶段转换', labelEn: 'Boss Phase Threshold', genres: ['ARPG'], desc: '首领生命值低于阈值时触发增援、预警或演出' },
  ];

  const EVENT_ACTIONS = [
    { id: 'set_door', label: '开关门（开 / 关 / 切换）', labelEn: 'Open / Close / Toggle Door', genres: ['通用'] },
    { id: 'set_object_state', label: '切换机关 / 闸门 / 平台状态', labelEn: 'Switch Gate / Object State', genres: ['解谜', 'ARPG', 'PVP'] },
    { id: 'move_npc', label: '移动 NPC / 敌人到指定房间', labelEn: 'Move NPC / Patrol to Room', genres: ['潜行', 'ARPG', '剧情'] },
    { id: 'alert_npc', label: '惊动 / 警戒敌人侦查', labelEn: 'Alert / Chase Enemies', genres: ['潜行', 'ARPG'] },
    { id: 'spawn_npc', label: '刷出伏击 / 增援敌人', labelEn: 'Spawn Ambush Enemy', genres: ['ARPG', '副本'] },
    { id: 'teleport_player', label: '传送玩家到指定房间', labelEn: 'Teleport Player to Room', genres: ['PVP', 'ARPG'] },
    { id: 'show_message', label: '弹出关卡 / 剧情提示横幅', labelEn: 'Show Level / Story Banner', genres: ['通用'] },
    { id: 'play_cutscene', label: '播放实时过场演出', labelEn: 'Play Real-Time Cutscene', genres: ['剧情', 'ARPG', '通用'] },
    { id: 'set_vfx', label: '启停 / 触发实时特效', labelEn: 'Toggle / Trigger Real-Time VFX', genres: ['氛围', 'ARPG', '剧情'] },
    { id: 'set_art_visible', label: '显示 / 隐藏程序化物件', labelEn: 'Show / Hide Procedural Art', genres: ['氛围', '剧情', '通用'] },
    { id: 'complete_node', label: '完成任务节点', labelEn: 'Complete Story Node', genres: ['剧情', 'ARPG'] },
    { id: 'unlock_node', label: '解锁后续任务节点', labelEn: 'Unlock Story Node', genres: ['剧情', 'ARPG'] },
    { id: 'spawn_wave', label: '刷出一波敌人', labelEn: 'Spawn Enemy Wave', genres: ['ARPG', '副本'] },
    { id: 'damage_area', label: '触发范围伤害 / 预警区', labelEn: 'Trigger Area Damage / Telegraph', genres: ['ARPG'] },
    { id: 'set_camera_mode', label: '切换第一人称 / 斜俯视角', labelEn: 'Switch Play Camera Mode', genres: ['通用', 'ARPG'] },
  ];

  const TRIGGER_TYPE_MAP = new Map(TRIGGER_TYPES.map(t => [t.id, t]));

  const DEFAULT_ENEMY_SPEED = 3.2;
  const DEFAULT_ENEMY_SIGHT_RANGE = 8.0;
  const DEFAULT_ENEMY_SIGHT_ANGLE = 65;
  const DEFAULT_ENEMY_HP = 100;

  function resolveEnemySpeed(enemy) {
    const v = Number(enemy?.speed);
    return Number.isFinite(v) && v > 0 ? v : DEFAULT_ENEMY_SPEED;
  }

  function resolveEnemyHp(enemy) {
    const v = Number(enemy?.hp);
    return Number.isFinite(v) && v > 0 ? Math.round(v) : DEFAULT_ENEMY_HP;
  }

  // Unified authoritative sight resolver shared across 3D detection, 3D cone rendering & 2D cone rendering.
  // Precedence:
  //   1. Explicit rule override (rule.triggerConfig.overrideSight === true && valid positive value)
  //   2. Entity's own sightRange / sightAngle (authoritative enemy configuration)
  //   3. Legacy stealth_sight rule fallback (when entity lacks its own sight fields)
  //   4. Safe defaults (8.0m / 65°)
  function resolveEnemySight(entity, ruleOrRules = null) {
    const ent = entity && typeof entity === 'object' ? entity : {};
    let matchedRule = null;
    if (Array.isArray(ruleOrRules)) {
      matchedRule = ruleOrRules.find(r =>
        r && r.triggerType === 'stealth_sight' && Array.isArray(r.from) && ent.id && r.from.includes(ent.id)
      ) || null;
    } else if (ruleOrRules && typeof ruleOrRules === 'object') {
      matchedRule = ruleOrRules;
    }
    const cfg = matchedRule?.triggerConfig && typeof matchedRule.triggerConfig === 'object' ? matchedRule.triggerConfig : null;
    const finitePos = (v, max = Infinity) => {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      return Number.isFinite(n) && n > 0 && n <= max ? n : null;
    };
    const ownRange = finitePos(ent.sightRange, 200);
    const ownAngle = finitePos(ent.sightAngle, 360);
    const ruleRange = cfg ? finitePos(cfg.sightRange, 200) : null;
    const ruleAngle = cfg ? finitePos(cfg.sightAngle, 360) : null;
    const forceRuleOverride = Boolean(cfg && cfg.overrideSight === true);

    let range = DEFAULT_ENEMY_SIGHT_RANGE;
    let rangeSource = 'default';
    if (forceRuleOverride && ruleRange !== null) {
      range = ruleRange;
      rangeSource = 'rule_override';
    } else if (ownRange !== null) {
      range = ownRange;
      rangeSource = 'enemy';
    } else if (ruleRange !== null) {
      range = ruleRange;
      rangeSource = 'rule_legacy';
    }

    let angleDeg = DEFAULT_ENEMY_SIGHT_ANGLE;
    let angleSource = 'default';
    if (forceRuleOverride && ruleAngle !== null) {
      angleDeg = ruleAngle;
      angleSource = 'rule_override';
    } else if (ownAngle !== null) {
      angleDeg = ownAngle;
      angleSource = 'enemy';
    } else if (ruleAngle !== null) {
      angleDeg = ruleAngle;
      angleSource = 'rule_legacy';
    }

    const rawFacing = Number(ent.facing);
    const facingDeg = Number.isFinite(rawFacing) ? (((rawFacing % 360) + 360) % 360) : 0;
    const yaw = (facingDeg * Math.PI) / 180;
    const showSightRange = ent.showSightRange === true;

    return {
      range,
      angleDeg,
      halfAngleRad: (angleDeg * Math.PI) / 360,
      facingDeg,
      yaw,
      showSightRange,
      rangeSource,
      angleSource,
    };
  }

  // Unified enemy patrol config resolver (backward-compatible with old maps lacking patrol fields).
  function resolveEnemyPatrol(enemy, data = null) {
    const ent = enemy && typeof enemy === 'object' ? enemy : {};
    const enabled = ent.autoPatrol === true;
    const loop = ent.patrolLoop !== false;
    let point = null;
    let floorId = ent.patrolFloorId || ent.floorId || null;
    let roomId = typeof ent.patrolRoomId === 'string' && ent.patrolRoomId ? ent.patrolRoomId : null;

    if (Array.isArray(ent.patrolPoint) && ent.patrolPoint.length >= 2 &&
        Number.isFinite(Number(ent.patrolPoint[0])) && Number.isFinite(Number(ent.patrolPoint[1]))) {
      point = [Number(ent.patrolPoint[0]), Number(ent.patrolPoint[1])];
    } else if (roomId && data && Array.isArray(data.rooms)) {
      const rm = data.rooms.find(r => r.id === roomId);
      if (rm && Array.isArray(rm.points) && rm.points.length >= 3) {
        const c = polyCenter(rm.points);
        point = pointInPolygon(c, rm.points) ? [Number(c[0].toFixed(2)), Number(c[1].toFixed(2))] : [rm.points[0][0], rm.points[0][1]];
        floorId = rm.floorId || floorId;
      }
    }
    if (point && data && Array.isArray(data.rooms)) {
      const hitRoom = data.rooms.find(r => (!floorId || r.floorId === floorId) && Array.isArray(r.points) && r.points.length >= 3 && pointInPolygon(point, r.points));
      if (hitRoom) {
        roomId = hitRoom.id;
        floorId = hitRoom.floorId;
      }
    }
    return { enabled, loop, point, roomId, floorId };
  }

  function inferTriggerType(rule, data) {
    if (!rule) return 'interact';
    if (rule.triggerType && TRIGGER_TYPE_MAP.has(rule.triggerType)) return rule.triggerType;
    const text = String(rule.trigger || '').toLowerCase();
    if (/视线|视野|潜行|sight|stealth|alarm|警报/.test(text)) return 'stealth_sight';
    if (/占点|读条|撤离|capture|hold/.test(text)) return 'capture_point';
    if (/踏板|踩压|pressure|plate/.test(text)) return 'pressure_plate';
    if (/清房|全清|clear/.test(text)) return 'clear_room';
    if (/击杀|击败|杀|kill|defeat/.test(text)) {
      const firstFrom = Array.isArray(rule.from) ? rule.from[0] : null;
      if (firstFrom && data && (data.rooms || []).some(r => r.id === firstFrom)) return 'clear_room';
      return 'kill';
    }
    if (/进入|绊线|踩入|enter|zone|trip/.test(text)) return 'enter_zone';
    const firstFrom = Array.isArray(rule.from) ? rule.from[0] : null;
    if (firstFrom && data) {
      if ((data.enemies || []).some(e => e.id === firstFrom)) return 'kill';
      if ((data.rooms || []).some(r => r.id === firstFrom)) {
        const hasEnemies = (data.enemies || []).some(e => e.roomId === firstFrom);
        return hasEnemies ? 'clear_room' : 'enter_zone';
      }
      const obj = (data.objects || []).find(o => o.id === firstFrom);
      if (obj) {
        if (obj.kind === 'pressure-plate') return 'pressure_plate';
        if (obj.kind === 'trigger-zone') return 'enter_zone';
        if (obj.kind === 'extract') return 'capture_point';
      }
    }
    return 'interact';
  }

  function collectTriggerRules(data) {
    if (!data) return [];
    const out = [];
    const pushRule = (item, collection) => {
      if (!item || !item.id) return;
      const from = Array.isArray(item.from) ? item.from.filter(Boolean) : [];
      if (!from.length) return;
      const to = Array.isArray(item.to) ? item.to.filter(t => t && t.id) : [];
      const actions = Array.isArray(item.actions) ? item.actions.filter(a => a && a.type) : [];
      if (!to.length && !actions.length) return;
      const triggerType = inferTriggerType(item, data);
      const meta = TRIGGER_TYPE_MAP.get(triggerType) || TRIGGER_TYPES[0];
      const rawCfg = item.triggerConfig && typeof item.triggerConfig === 'object' ? { ...item.triggerConfig } : {};
      const triggerConfig = triggerType === 'pressure_plate'
        ? { ...rawCfg, ...normalizePressurePlateConfig(rawCfg, { preserveExplicit: true }) }
        : rawCfg;
      out.push({
        id: item.id,
        name: item.name || item.id,
        _collection: collection,
        from,
        to,
        actions,
        triggerType,
        triggerMeta: meta,
        triggerConfig,
        require: item.require === 'any' ? 'any' : 'all',
        trigger: item.trigger || meta.label,
        raw: item,
      });
    };
    for (const lk of data.links || []) pushRule(lk, 'links');
    for (const ev of data.events || []) pushRule(ev, 'events');
    return out;
  }

  // === v1.5.0 Canonical Pressure Plate Normalization (fixes releaseReset:false bug + 3 modes + weight/activator) ===
  const PLATE_MODES = ['hold', 'latch', 'toggle'];
  const PLATE_ACTIVATORS = ['any', 'player', 'crate', 'weight'];

  function normalizePressurePlateConfig(rawCfg = {}, opts = {}) {
    const cfg = rawCfg && typeof rawCfg === 'object' ? rawCfg : {};
    let plateMode = null;
    if (PLATE_MODES.includes(cfg.plateMode)) {
      plateMode = cfg.plateMode;
    } else if (cfg.toggle === true) {
      plateMode = 'toggle';
    } else if (typeof cfg.releaseReset === 'boolean') {
      plateMode = cfg.releaseReset ? 'hold' : 'latch';
    } else {
      plateMode = opts.defaultMode && PLATE_MODES.includes(opts.defaultMode) ? opts.defaultMode : 'hold';
    }
    const releaseReset = plateMode === 'hold';
    const activator = PLATE_ACTIVATORS.includes(cfg.activator) ? cfg.activator : 'any';
    const finiteOpt = v => (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v))) ? Number(v) : NaN;
    const minWeightVal = finiteOpt(cfg.minWeight);
    const minWeight = Number.isFinite(minWeightVal) && minWeightVal >= 0 ? minWeightVal : 0;
    const playerWeightVal = finiteOpt(cfg.playerWeight);
    const playerWeight = Number.isFinite(playerWeightVal) && playerWeightVal > 0 ? playerWeightVal : 60;
    const vTolVal = finiteOpt(cfg.verticalTolerance);
    const verticalTolerance = Number.isFinite(vTolVal) && vTolVal > 0 ? vTolVal : 0.45;
    return {
      plateMode,
      releaseReset,
      activator,
      minWeight,
      playerWeight,
      verticalTolerance,
    };
  }

  // === v1.5.0 Unified Player Metrics (Climbing + Disabled-By-Default Jumping, Compatible with Legacy Maps) ===
  function normalizePlayerMetrics(rawPlayer = {}) {
    const p = rawPlayer && typeof rawPlayer === 'object' ? rawPlayer : {};
    const numOpt = v => (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v))) ? Number(v) : NaN;
    const height = numOpt(p.height) > 0.4 ? numOpt(p.height) : 1.8;
    const radius = numOpt(p.radius) > 0.1 ? numOpt(p.radius) : 0.35;
    const walkSpeed = numOpt(p.walkSpeed) > 0.5 ? numOpt(p.walkSpeed) : 4.0;
    const runSpeed = numOpt(p.runSpeed) >= walkSpeed ? numOpt(p.runSpeed) : Number((walkSpeed * 1.45).toFixed(2));
    const eyeHeight = numOpt(p.eyeHeight) > 0.3
      ? Math.min(height - 0.05, numOpt(p.eyeHeight))
      : Number(Math.min(height - 0.15, 1.65).toFixed(2));
    const stepHeight = numOpt(p.stepHeight) >= 0 ? numOpt(p.stepHeight) : 0.25;
    const interactionRange = numOpt(p.interactionRange) > 0 ? numOpt(p.interactionRange) : 2.2;

    const rawClimb = p.climb && typeof p.climb === 'object' ? p.climb : {};
    const climbMin = numOpt(rawClimb.minHeight) >= 0.05 ? numOpt(rawClimb.minHeight) : 0.3;
    const climbMax = numOpt(rawClimb.maxHeight) >= climbMin ? numOpt(rawClimb.maxHeight) : 1.2;
    const climb = {
      enabled: rawClimb.enabled !== false,
      minHeight: climbMin,
      maxHeight: climbMax,
      detectDistance: numOpt(rawClimb.detectDistance) > 0.1 ? numOpt(rawClimb.detectDistance) : 0.6,
      duration: numOpt(rawClimb.duration) > 0.05 ? numOpt(rawClimb.duration) : 0.45,
      maxSlopeDeg: numOpt(rawClimb.maxSlopeDeg) >= 0 ? Math.min(85, numOpt(rawClimb.maxSlopeDeg)) : 30,
      minLedgeDepth: numOpt(rawClimb.minLedgeDepth) > 0.1 ? numOpt(rawClimb.minLedgeDepth) : 0.55,
      headroom: numOpt(rawClimb.headroom) > 0.5 ? numOpt(rawClimb.headroom) : height,
      allowChained: rawClimb.allowChained !== false,
      triggerMode: rawClimb.triggerMode === 'auto' ? 'auto' : 'manual',
      allowGenericObstacles: rawClimb.allowGenericObstacles !== false,
      requireClimbableTag: rawClimb.requireClimbableTag === true,
    };

    const rawJump = p.jump && typeof p.jump === 'object' ? p.jump : {};
    const gravity = numOpt(rawJump.gravity) > 0.5 ? numOpt(rawJump.gravity) : 9.81;
    const primaryParam = rawJump.primaryParam === 'initialVelocity' ? 'initialVelocity' : 'targetHeight';
    let targetHeight = numOpt(rawJump.targetHeight) > 0.05 ? numOpt(rawJump.targetHeight) : 0.8;
    let initialVelocity = numOpt(rawJump.initialVelocity) > 0.2
      ? numOpt(rawJump.initialVelocity)
      : Number(Math.sqrt(2 * gravity * targetHeight).toFixed(4));
    if (primaryParam === 'targetHeight') {
      initialVelocity = Number(Math.sqrt(2 * gravity * targetHeight).toFixed(4));
    } else {
      targetHeight = Number(((initialVelocity * initialVelocity) / (2 * gravity)).toFixed(4));
    }
    const jump = {
      enabled: rawJump.enabled === true, // STRICTLY OFF BY DEFAULT!
      primaryParam,
      targetHeight,
      initialVelocity,
      gravity,
      fallGravityMultiplier: numOpt(rawJump.fallGravityMultiplier) >= 0.5 ? numOpt(rawJump.fallGravityMultiplier) : 1.6,
      airControl: Number.isFinite(numOpt(rawJump.airControl)) ? Math.max(0, Math.min(1, numOpt(rawJump.airControl))) : 0.75,
      allowRunJump: rawJump.allowRunJump !== false,
      maxFallSpeed: numOpt(rawJump.maxFallSpeed) > 1 ? numOpt(rawJump.maxFallSpeed) : 18,
      jumpBufferSec: numOpt(rawJump.jumpBufferSec) >= 0 ? numOpt(rawJump.jumpBufferSec) : 0.12,
      coyoteTimeSec: numOpt(rawJump.coyoteTimeSec) >= 0 ? numOpt(rawJump.coyoteTimeSec) : 0.10,
      variableJumpHeight: rawJump.variableJumpHeight !== false,
      earlyReleaseCut: Number.isFinite(numOpt(rawJump.earlyReleaseCut)) ? Math.max(0.1, Math.min(1, numOpt(rawJump.earlyReleaseCut))) : 0.5,
      allowDoubleJump: rawJump.allowDoubleJump === true, // OFF BY DEFAULT!
      fixedTickHz: numOpt(rawJump.fixedTickHz) >= 20 ? Math.min(240, numOpt(rawJump.fixedTickHz)) : 60,
    };

    return {
      radius,
      height,
      eyeHeight,
      walkSpeed,
      runSpeed,
      stepHeight,
      rollDistance: Number.isFinite(Number(p.rollDistance)) ? Number(p.rollDistance) : 3.0,
      rollDuration: Number.isFinite(Number(p.rollDuration)) ? Number(p.rollDuration) : 0.3,
      interactionRange,
      climb,
      jump,
    };
  }

  // === v1.5.0 Movable Crate / Push-Carry-Stackable Object Normalization ===
  function normalizeMovableObject(obj = {}) {
    const raw = obj && typeof obj === 'object' ? obj : {};
    const m = raw.movable && typeof raw.movable === 'object' ? raw.movable : {};
    const enabled = m.enabled === true || (raw.kind === 'movable-crate' && m.enabled !== false);
    const box = Array.isArray(raw.points) && raw.points.length >= 3 ? boxOf(raw.points) : { minX: 0, maxX: 1, minZ: 0, maxZ: 1 };
    const width = Number((box.maxX - box.minX).toFixed(3)) || 1.0;
    const depth = Number((box.maxZ - box.minZ).toFixed(3)) || 1.0;
    const height = Number.isFinite(Number(raw.height)) && Number(raw.height) > 0 ? Number(raw.height) : 1.0;
    const baseHeight = Number.isFinite(Number(raw.baseHeight)) ? Number(raw.baseHeight) : 0;
    const cx = Number(((box.minX + box.maxX) / 2).toFixed(3));
    const cz = Number(((box.minZ + box.maxZ) / 2).toFixed(3));
    const initPos = Array.isArray(m.initialPosition) && m.initialPosition.length >= 2
      ? [Number(m.initialPosition[0]), Number(m.initialPosition[1]), Number(m.initialPosition[2] ?? baseHeight)]
      : [cx, cz, baseHeight];
    const resetPos = Array.isArray(m.resetPosition) && m.resetPosition.length >= 2
      ? [Number(m.resetPosition[0]), Number(m.resetPosition[1]), Number(m.resetPosition[2] ?? baseHeight)]
      : [...initPos];
    return {
      enabled,
      weight: Number.isFinite(Number(m.weight ?? raw.weight)) && Number(m.weight ?? raw.weight) > 0 ? Number(m.weight ?? raw.weight) : 10,
      solid: raw.solid !== false,
      pushable: m.pushable !== false,
      carryable: m.carryable !== false,
      climbable: typeof raw.climbable === 'boolean' ? raw.climbable : (m.climbable !== false),
      walkable: typeof raw.walkable === 'boolean' ? raw.walkable : (m.walkable !== false),
      activatesPressurePlate: m.activatesPressurePlate !== false,
      pushSpeed: Number.isFinite(Number(m.pushSpeed)) && Number(m.pushSpeed) > 0.2 ? Number(m.pushSpeed) : 2.2,
      carrySpeedMultiplier: Number.isFinite(Number(m.carrySpeedMultiplier)) && Number(m.carrySpeedMultiplier) > 0.1 ? Math.min(1.2, Number(m.carrySpeedMultiplier)) : 0.78,
      stackable: m.stackable !== false,
      width,
      depth,
      height,
      baseHeight,
      initialPosition: initPos,
      resetPosition: resetPos,
    };
  }

  // === v1.5.3 Unified Horizontal + Vertical Jump Physics & Measurement (1:1 with workbench-3d.js) ===
  // Explicit horizontal model: 'air_control_speed_multiplier'.
  // Airborne horizontal velocity = (sprinting && allowRunJump ? runSpeed : walkSpeed) * clamp(airControl, 0, 1).
  // Runtime (workbench-3d.js), measure_player_metrics, Validator & Solver ALL call this exact helper.
  const JUMP_HORIZONTAL_MODEL = 'air_control_speed_multiplier';

  function computePlayerHorizontalSpeed(rawPlayer = {}, { grounded = true, sprinting = false, carrySpeedMultiplier = 1, assumeJumpEnabled = false } = {}) {
    const pm = normalizePlayerMetrics(rawPlayer);
    const jumpActive = assumeJumpEnabled || pm.jump.enabled;
    const canSprint = grounded || !jumpActive || pm.jump.allowRunJump;
    let spd = (sprinting && canSprint) ? pm.runSpeed : pm.walkSpeed;
    if (Number.isFinite(carrySpeedMultiplier) && carrySpeedMultiplier > 0 && carrySpeedMultiplier !== 1) {
      spd *= carrySpeedMultiplier;
    }
    if (!grounded && jumpActive) {
      spd *= Math.max(0, Math.min(1, pm.jump.airControl));
    }
    return Number(spd.toFixed(6));
  }

  function stepJumpTick(sim, jumpCfg, dt, { holdJump = true, ceilingY = Infinity, cutApplied = false, airSpeedMs = 0 } = {}) {
    const g = sim.vy > 0 ? jumpCfg.gravity : jumpCfg.gravity * jumpCfg.fallGravityMultiplier;
    sim.vy -= g * dt;
    if (sim.vy < -jumpCfg.maxFallSpeed) sim.vy = -jumpCfg.maxFallSpeed;
    if (!holdJump && jumpCfg.variableJumpHeight && !cutApplied && sim.vy > 0) {
      sim.vy *= jumpCfg.earlyReleaseCut;
      cutApplied = true;
    }
    sim.y += sim.vy * dt;
    if (Number.isFinite(sim.x) && Number.isFinite(airSpeedMs) && airSpeedMs !== 0) {
      sim.x += airSpeedMs * dt;
    }
    if (sim.y + sim.height > ceilingY) {
      sim.y = Math.max(0, ceilingY - sim.height);
      if (sim.vy > 0) sim.vy = 0;
      sim.hitCeiling = true;
    }
    sim.t += dt;
    return cutApplied;
  }

  function simulateJumpArc(playerMetrics, {
    sprinting = false,
    speedMs,
    rawAirSpeed = false,
    holdJump = true,
    ceilingClearanceM = Infinity,
    useDoubleJump = false,
    assumeJumpEnabled = true,
    targetHeights = [-2, -1, -0.5, 0, 0.25, 0.5, 0.75, 1.0, 1.25],
  } = {}) {
    const pm = normalizePlayerMetrics(playerMetrics);
    const jc = pm.jump;
    const reachByDelta = {};
    for (const dh of targetHeights) reachByDelta[String(dh)] = null;
    if (!assumeJumpEnabled && !jc.enabled) {
      return {
        apexM: 0,
        apexTimeSec: 0,
        airtimeSec: 0,
        flatDistanceM: 0,
        landingSpeedMs: 0,
        airSpeedMs: 0,
        hitCeiling: false,
        reachByDelta,
      };
    }
    // Derive exact airborne horizontal speed using the SAME motion rule as workbench-3d.js!
    let airSpeedMs;
    if (rawAirSpeed && Number.isFinite(speedMs)) {
      airSpeedMs = Math.max(0, Number(speedMs));
    } else if (Number.isFinite(speedMs)) {
      airSpeedMs = Math.max(0, Number(speedMs)) * Math.max(0, Math.min(1, jc.airControl));
    } else {
      airSpeedMs = computePlayerHorizontalSpeed(pm, { grounded: false, sprinting, assumeJumpEnabled: true });
    }
    const dt = 1 / jc.fixedTickHz;
    const sim = { x: 0, y: 0, vy: jc.initialVelocity, t: 0, height: pm.height, hitCeiling: false };
    let apex = 0, apexTime = 0, doubleUsed = false, cutApplied = false;
    let landingTime = 0, landingX = 0, landingSpeed = 0;
    const maxTicks = Math.ceil(jc.fixedTickHz * 12);

    for (let tick = 1; tick <= maxTicks; tick++) {
      const prevY = sim.y;
      const prevX = sim.x;
      if (useDoubleJump && jc.allowDoubleJump && !doubleUsed && sim.vy <= 0 && sim.t > dt * 2) {
        sim.vy = jc.initialVelocity;
        doubleUsed = true;
      }
      cutApplied = stepJumpTick(sim, jc, dt, {
        holdJump: holdJump || tick === 0,
        ceilingY: ceilingClearanceM,
        cutApplied,
        airSpeedMs,
      });
      if (sim.y > apex) { apex = sim.y; apexTime = sim.t; }

      // Record descending crossings for each target delta height
      if (sim.vy <= 0) {
        for (const dh of targetHeights) {
          if (prevY >= dh && sim.y <= dh && reachByDelta[String(dh)] === null) {
            const frac = prevY === sim.y ? 1 : (prevY - dh) / (prevY - sim.y);
            reachByDelta[String(dh)] = Number((prevX + (sim.x - prevX) * frac).toFixed(3));
          }
        }
      }
      if (sim.y <= 0 && landingTime === 0 && tick > 1) {
        const frac = prevY === sim.y ? 1 : prevY / (prevY - sim.y);
        landingTime = Number(((tick - 1 + frac) * dt).toFixed(4));
        landingX = Number((prevX + (sim.x - prevX) * frac).toFixed(3));
        landingSpeed = Number(Math.abs(sim.vy).toFixed(3));
        if (reachByDelta['0'] === null) reachByDelta['0'] = landingX;
      }
      if (sim.y <= Math.min(-2.5, ...targetHeights) - 0.1) break;
    }

    return {
      apexM: Number(apex.toFixed(3)),
      apexTimeSec: Number(apexTime.toFixed(4)),
      airtimeSec: landingTime,
      flatDistanceM: landingX,
      landingSpeedMs: landingSpeed,
      airSpeedMs: Number(airSpeedMs.toFixed(4)),
      hitCeiling: sim.hitCeiling,
      reachByDelta,
    };
  }

  function measureJumpMetrics(rawPlayer = {}, opts = {}) {
    const pm = normalizePlayerMetrics(rawPlayer);
    const jc = pm.jump;
    const airWalkSpeedMs = computePlayerHorizontalSpeed(pm, { grounded: false, sprinting: false, assumeJumpEnabled: true });
    const airRunSpeedMs = computePlayerHorizontalSpeed(pm, { grounded: false, sprinting: true, assumeJumpEnabled: true });
    const ceilClr = opts.ceilingClearanceM ?? Infinity;

    const walkArc = simulateJumpArc(pm, { sprinting: false, holdJump: true, ceilingClearanceM: ceilClr, useDoubleJump: false, assumeJumpEnabled: true });
    const runArc = simulateJumpArc(pm, { sprinting: true, holdJump: true, ceilingClearanceM: ceilClr, useDoubleJump: false, assumeJumpEnabled: true });
    const shortHopArc = jc.variableJumpHeight
      ? simulateJumpArc(pm, { sprinting: false, holdJump: false, ceilingClearanceM: ceilClr, assumeJumpEnabled: true })
      : null;
    const doubleArc = jc.allowDoubleJump
      ? simulateJumpArc(pm, { sprinting: true, holdJump: true, ceilingClearanceM: ceilClr, useDoubleJump: true, assumeJumpEnabled: true })
      : null;

    // ZERO fake collider overhang bonus: real 3D room groundHeightAt uses player center containment,
    // so effective gap reach MUST NOT exceed what the real controller can physically clear!
    const colliderBonusM = 0;
    const coyoteWalkBonusM = Number((airWalkSpeedMs * jc.coyoteTimeSec).toFixed(3));
    const coyoteRunBonusM = Number((airRunSpeedMs * jc.coyoteTimeSec).toFixed(3));
    const simEffectiveGapWalkM = walkArc.flatDistanceM;
    const simEffectiveGapRunM = runArc.flatDistanceM;
    const simEffectiveGapMaxM = jc.allowRunJump ? simEffectiveGapRunM : simEffectiveGapWalkM;

    const simCeilingChecks = {};
    const zeroCeilingChecks = {};
    for (const clr of [2.0, 2.2, 2.5, 3.0]) {
      const cArc = simulateJumpArc(pm, { sprinting: true, holdJump: true, ceilingClearanceM: clr, assumeJumpEnabled: true });
      simCeilingChecks[`${clr}m`] = { apexM: cArc.apexM, flatDistanceM: cArc.flatDistanceM, clipped: cArc.hitCeiling };
      zeroCeilingChecks[`${clr}m`] = { apexM: 0, flatDistanceM: 0, clipped: false };
    }

    const previewWhenEnabled = {
      horizontalSpeedModel: JUMP_HORIZONTAL_MODEL,
      airControl: jc.airControl,
      airWalkSpeedMs: Number(airWalkSpeedMs.toFixed(4)),
      airRunSpeedMs: Number(airRunSpeedMs.toFixed(4)),
      actualApexM: walkArc.apexM,
      shortHopApexM: shortHopArc ? shortHopArc.apexM : null,
      apexTimeSec: walkArc.apexTimeSec,
      airtimeSec: walkArc.airtimeSec,
      landingSpeedMs: walkArc.landingSpeedMs,
      standJumpDistanceM: walkArc.flatDistanceM,
      runJumpDistanceM: runArc.flatDistanceM,
      effectiveGapWalkM: simEffectiveGapWalkM,
      effectiveGapRunM: simEffectiveGapRunM,
      effectiveGapMaxM: simEffectiveGapMaxM,
      coyoteWalkBonusM,
      coyoteRunBonusM,
      doubleJumpApexM: doubleArc ? doubleArc.apexM : null,
      doubleJumpDistanceM: doubleArc ? doubleArc.flatDistanceM : null,
      reachByHeightDeltaWalk: walkArc.reachByDelta,
      reachByHeightDeltaRun: runArc.reachByDelta,
      ceilingImpact: simCeilingChecks,
      designMarginGuide: {
        conservativeMainRatio: 0.70,
        highSkillOptionalRatio: 0.95,
        suggestedMainGapWalkM: Number((simEffectiveGapWalkM * 0.70).toFixed(2)),
        suggestedMainGapRunM: Number((simEffectiveGapRunM * 0.70).toFixed(2)),
        suggestedOptionalGapRunM: Number((simEffectiveGapRunM * 0.95).toFixed(2)),
        note: '70%/95% are tunable starting heuristics from measured controller metrics—always adjust by genre, landing pad size, and Design Intent.',
      },
    };

    const active = jc.enabled === true;
    const zeroReach = {};
    for (const k of Object.keys(walkArc.reachByDelta)) zeroReach[k] = null;

    return {
      enabled: active,
      canJump: active,
      horizontalSpeedModel: JUMP_HORIZONTAL_MODEL,
      airControl: jc.airControl,
      airWalkSpeedMs: active ? Number(airWalkSpeedMs.toFixed(4)) : 0,
      airRunSpeedMs: active ? Number(airRunSpeedMs.toFixed(4)) : 0,
      fixedTickHz: jc.fixedTickHz,
      primaryParam: jc.primaryParam,
      configuredTargetHeightM: jc.targetHeight,
      derivedInitialVelocityMs: jc.initialVelocity,
      gravityMs2: jc.gravity,
      fallGravityMultiplier: jc.fallGravityMultiplier,
      idealFormulaApexM: Number(((jc.initialVelocity * jc.initialVelocity) / (2 * jc.gravity)).toFixed(3)),
      actualApexM: active ? walkArc.apexM : 0,
      shortHopApexM: active ? (shortHopArc ? shortHopArc.apexM : null) : null,
      apexTimeSec: active ? walkArc.apexTimeSec : 0,
      airtimeSec: active ? walkArc.airtimeSec : 0,
      landingSpeedMs: active ? walkArc.landingSpeedMs : 0,
      standJumpDistanceM: active ? walkArc.flatDistanceM : 0,
      runJumpDistanceM: active ? runArc.flatDistanceM : 0,
      effectiveGapWalkM: active ? simEffectiveGapWalkM : 0,
      effectiveGapRunM: active ? simEffectiveGapRunM : 0,
      effectiveGapMaxM: active ? simEffectiveGapMaxM : 0,
      allowRunJump: jc.allowRunJump,
      colliderOverhangBonusM: colliderBonusM,
      coyoteWalkBonusM: active ? coyoteWalkBonusM : 0,
      coyoteRunBonusM: active ? coyoteRunBonusM : 0,
      doubleJumpApexM: active ? (doubleArc ? doubleArc.apexM : null) : null,
      doubleJumpDistanceM: active ? (doubleArc ? doubleArc.flatDistanceM : null) : null,
      reachByHeightDeltaWalk: active ? walkArc.reachByDelta : zeroReach,
      reachByHeightDeltaRun: active ? runArc.reachByDelta : { ...zeroReach },
      ceilingImpact: active ? simCeilingChecks : zeroCeilingChecks,
      designMarginGuide: {
        conservativeMainRatio: 0.70,
        highSkillOptionalRatio: 0.95,
        suggestedMainGapWalkM: active ? previewWhenEnabled.designMarginGuide.suggestedMainGapWalkM : 0,
        suggestedMainGapRunM: active ? previewWhenEnabled.designMarginGuide.suggestedMainGapRunM : 0,
        suggestedOptionalGapRunM: active ? previewWhenEnabled.designMarginGuide.suggestedOptionalGapRunM : 0,
        note: '70%/95% are tunable starting heuristics from measured controller metrics—always adjust by genre, landing pad size, and Design Intent.',
      },
      previewWhenEnabled,
    };
  }

  // === v1.5.1 Unified Runtime Climb & Headroom Evaluator (Active Stateful Geometry + Live Crates) ===
  function getCeilingHeightAt(data, floorId, px, pz, fromY, opts = {}) {
    let ceilingY = Infinity;
    const floors = data?.floors || [];
    let curElev = 0;
    const elevByFloor = new Map();
    for (let i = 0; i < floors.length; i++) {
      const f = floors[i];
      const e = Number.isFinite(f.elevation) ? f.elevation : 0;
      elevByFloor.set(f.id, e);
      if (f.id === floorId) curElev = e;
    }
    const ignoreSet = opts.ignoreIds ? new Set(opts.ignoreIds) : null;
    const openingsByFloor = collectFloorOpenings(data, { overrides: opts.overrides });
    // Check explicit room ceiling / wallHeight or upper floor slab above (px, pz)
    const rooms = data?.rooms || [];
    for (let i = 0; i < floors.length; i++) {
      const f = floors[i];
      if (f.id === floorId) continue;
      const fe = elevByFloor.get(f.id) ?? 0;
      if (fe > fromY + 0.1 && fe < ceilingY) {
        const fOpenings = openingsByFloor.get(f.id) || [];
        if (fOpenings.some(op => op.points?.length >= 3 && pointInPolygon([px, pz], op.points))) continue;
        for (let ri = 0; ri < rooms.length; ri++) {
          const r = rooms[ri];
          if (r.floorId !== f.id || !r.points || r.points.length < 3) continue;
          if (pointInPolygon([px, pz], r.points)) {
            ceilingY = fe;
            break;
          }
        }
      }
    }
    // Check overhead solid/roof objects using authoritative runtime state (states[] + overrides + liveCrates)
    const objects = data?.objects || [];
    const hasLiveCrates = Boolean(opts.liveCrates && (opts.liveCrates instanceof Map ? opts.liveCrates.size > 0 : Object.keys(opts.liveCrates).length > 0));
    for (let i = 0; i < objects.length; i++) {
      const obj = objects[i];
      if (obj.kind === 'ladder') continue;
      if (ignoreSet && ignoreSet.has(obj.id)) continue;
      // Fast O(1) skip for static ground-level objects that cannot possibly sit above fromY!
      if (obj.kind !== 'roof' && !Array.isArray(obj.states) && !(hasLiveCrates && obj.movable?.enabled)) {
        const staticBaseY = (elevByFloor.get(obj.floorId) ?? curElev) + (Number(obj.baseHeight) || 0);
        if (staticBaseY <= fromY + 0.05) continue;
        if (obj.solid === false) continue;
      }
      const rt = resolveRuntimeObject(data, obj, { overrides: opts.overrides, liveCrates: opts.liveCrates });
      if (!rt.present || !rt.points || rt.points.length < 3) continue;
      const baseY = Number.isFinite(rt.baseY) ? rt.baseY : curElev;
      if (baseY <= fromY + 0.05 || baseY >= ceilingY) continue;
      if (obj.kind === 'roof' || rt.solid !== false) {
        if (rt.box && (px < rt.box.minX || px > rt.box.maxX || pz < rt.box.minZ || pz > rt.box.maxZ)) continue;
        if (pointInPolygon([px, pz], rt.points)) {
          ceilingY = Math.min(ceilingY, baseY);
        }
      }
    }
    return ceilingY;
  }

  function evaluateClimbCandidate(data, playerState, targetObj, opts = {}) {
    const pm = opts.pm || normalizePlayerMetrics(data?.meta?.player);
    const cc = pm.climb;
    const reasons = [];
    if (!cc.enabled) reasons.push('climb-disabled');
    if (!targetObj) {
      return { ok: false, reasons: ['invalid-target'], deltaY: 0, horizontalDistM: Infinity };
    }
    // Resolve authoritative runtime geometry & state (covers BOTH stateful objects AND live movable crates)
    const rt = resolveRuntimeObject(data, targetObj, opts);
    if (!rt.present) {
      return {
        ok: false,
        reasons: [...reasons, 'target-state-absent'],
        deltaY: 0,
        horizontalDistM: Infinity,
        stateId: rt.stateId,
      };
    }
    if (!rt.points || rt.points.length < 3 || !rt.box) {
      return { ok: false, reasons: [...reasons, 'invalid-target'], deltaY: 0, horizontalDistM: Infinity };
    }
    const movable = normalizeMovableObject(targetObj);
    const explicitClimbable = typeof rt.climbable === 'boolean' ? rt.climbable : (movable.enabled ? movable.climbable : null);
    const isClimbable = cc.requireClimbableTag
      ? explicitClimbable === true
      : (explicitClimbable !== false && (explicitClimbable === true || cc.allowGenericObstacles));
    if (!isClimbable) reasons.push('target-not-climbable');
    if (!rt.isStandable) reasons.push('target-not-standable');

    const objFloorElev = rt.floorElev;
    const targetTopY = rt.topY;
    const playerFootY = Number.isFinite(playerState.footY) ? playerState.footY : objFloorElev;
    const deltaY = Number((targetTopY - playerFootY).toFixed(3));

    if (!cc.allowChained && playerFootY > objFloorElev + 0.12) {
      reasons.push('chained-climb-disabled');
    }
    if (Number.isFinite(rt.slopeDeg) && rt.slopeDeg > cc.maxSlopeDeg) {
      reasons.push(`slope-too-steep:${rt.slopeDeg.toFixed(1)}deg>${cc.maxSlopeDeg}deg`);
    }
    if (deltaY < cc.minHeight - 0.01) reasons.push(`too-low:${deltaY.toFixed(2)}m<${cc.minHeight}m`);
    if (deltaY > cc.maxHeight + 0.01) reasons.push(`too-high:${deltaY.toFixed(2)}m>${cc.maxHeight}m`);

    const px = playerState.x, pz = playerState.z;
    const box = rt.box;
    if (opts.fastReject && reasons.length > 0) {
      return {
        ok: false,
        reasons,
        deltaY,
        horizontalDistM: Number(Math.max(0, pointToBoxDistance([px, pz], box) - pm.radius).toFixed(3)),
        targetTopY: Number(targetTopY.toFixed(3)),
        headroomM: null,
        ledgeDepthM: 0,
        landingPos: null,
        stateId: rt.stateId,
        activeBox: box,
      };
    }
    // Fast O(1) AABB coarse filter ONLY — never used for final distance/containment/depth!
    const coarseBoxDist = pointToBoxDistance([px, pz], box);
    if (coarseBoxDist > cc.detectDistance + pm.radius + 0.65) {
      const approxGap = Number(Math.max(0, coarseBoxDist - pm.radius).toFixed(3));
      reasons.push(`too-far:${approxGap.toFixed(2)}m>${cc.detectDistance}m`);
      return {
        ok: false,
        reasons,
        deltaY,
        horizontalDistM: approxGap,
        targetTopY: Number(targetTopY.toFixed(3)),
        headroomM: null,
        ledgeDepthM: 0,
        landingPos: null,
        stateId: rt.stateId,
        activeBox: box,
      };
    }

    // Exact polygon distance, true interior landing point & actual local surface depth (handles L-shapes & concave polygons!)
    const spot = findValidPolygonLandingSpot(px, pz, rt.points, {
      playerRadius: pm.radius,
      minLedgeDepth: cc.minLedgeDepth,
      detectDistance: cc.detectDistance,
      boxHint: box,
    });
    const edgeGapM = spot.edgeGapM;
    const landX = spot.landX;
    const landZ = spot.landZ;
    const minLedge = spot.ledgeDepthM;

    if (edgeGapM > cc.detectDistance + 0.02) {
      reasons.push(`too-far:${edgeGapM.toFixed(2)}m>${cc.detectDistance}m`);
    }
    if (!spot.ok || !pointInPolygon([landX, landZ], rt.points)) {
      reasons.push(`ledge-too-narrow:${minLedge.toFixed(2)}m<${cc.minLedgeDepth}m`);
    }

    // Multi-point player capsule headroom at landing spot + ascent midpoint + start
    const ceilOpts = { overrides: opts.overrides, liveCrates: opts.liveCrates, ignoreIds: [targetObj.id] };
    const hr = Math.min(pm.radius * 0.65, Math.max(0.05, spot.inscribedRadiusM * 0.8));
    const landSamples = [
      [landX, landZ],
      [landX + hr, landZ], [landX - hr, landZ],
      [landX, landZ + hr], [landX, landZ - hr],
    ];
    let ceilAtLand = Infinity;
    for (const [sx, sz] of landSamples) {
      if (pointInPolygon([sx, sz], rt.points)) {
        ceilAtLand = Math.min(ceilAtLand, getCeilingHeightAt(data, rt.floorId, sx, sz, targetTopY, ceilOpts));
      }
    }
    const ceilAtStart = getCeilingHeightAt(data, rt.floorId, px, pz, playerFootY, ceilOpts);
    const ceilAtMid = getCeilingHeightAt(data, rt.floorId, (px + landX) * 0.5, (pz + landZ) * 0.5, (playerFootY + targetTopY) * 0.5, ceilOpts);
    const headroomAtLand = ceilAtLand - targetTopY;
    const headroomOnAscent = Math.min(ceilAtStart, ceilAtMid) - targetTopY;
    const minHeadroom = Math.min(headroomAtLand, headroomOnAscent);
    if (minHeadroom < cc.headroom - 0.02) {
      reasons.push(`insufficient-headroom:${minHeadroom.toFixed(2)}m<${cc.headroom}m`);
    }

    // Exact polygon collision along entire climb ascent trajectory + top landing capsule footprint
    const overrides = opts.overrides || {};
    for (const d of data?.doors || []) {
      if (!Array.isArray(d.points) || d.points.length < 2) continue;
      if (d.floorId && rt.floorId && d.floorId !== rt.floorId) continue;
      if ((overrides[d.id] ?? d.initial ?? 'open') !== 'closed') continue;
      if (segmentsIntersect2D([px, pz], [landX, landZ], d.points[0], d.points[1])) {
        reasons.push(`ascent-blocked-by-door:${d.id}`);
        break;
      }
    }

    const ascentSteps = [
      { t: 0.35, y: playerFootY + deltaY * 0.35, tag: 'ascent-blocked-by' },
      { t: 0.65, y: playerFootY + deltaY * 0.65, tag: 'ascent-blocked-by' },
      { t: 1.0, y: targetTopY, tag: 'landing-blocked-by' },
    ];
    for (const other of data?.objects || []) {
      if (other.id === targetObj.id) continue;
      if (other.kind === 'roof') continue;
      const oRt = resolveRuntimeObject(data, other, { overrides: opts.overrides, liveCrates: opts.liveCrates });
      if (!oRt.present || oRt.solid === false || !oRt.points || oRt.points.length < 3 || !oRt.box) continue;
      // Fast coarse vertical & horizontal reject against climb span
      const maxSpanY = targetTopY + cc.headroom;
      if (oRt.baseY >= maxSpanY - 0.05 || oRt.topY <= playerFootY + 0.08) continue;
      const climbBox = {
        minX: Math.min(px, landX) - pm.radius, maxX: Math.max(px, landX) + pm.radius,
        minZ: Math.min(pz, landZ) - pm.radius, maxZ: Math.max(pz, landZ) + pm.radius,
      };
      if (oRt.box.maxX < climbBox.minX || oRt.box.minX > climbBox.maxX ||
          oRt.box.maxZ < climbBox.minZ || oRt.box.minZ > climbBox.maxZ) continue;

      let blockedTag = null;
      for (const st of ascentSteps) {
        if (oRt.baseY < st.y + cc.headroom - 0.05 && oRt.topY > st.y + 0.08) {
          const sx = px + (landX - px) * st.t;
          const sz = pz + (landZ - pz) * st.t;
          const exactD = pointToPolygonDistance([sx, sz], oRt.points, oRt.box);
          const clearR = st.t === 1.0 ? pm.radius * 0.65 : pm.radius * 0.72;
          if (exactD < clearR) {
            blockedTag = st.tag;
            break;
          }
        }
      }
      if (blockedTag) {
        reasons.push(`${blockedTag}:${other.id}`);
        break;
      }
    }

    return {
      ok: reasons.length === 0,
      reasons,
      deltaY,
      horizontalDistM: edgeGapM,
      targetTopY: Number(targetTopY.toFixed(3)),
      headroomM: Number.isFinite(minHeadroom) ? Number(minHeadroom.toFixed(2)) : null,
      ledgeDepthM: Number(minLedge.toFixed(2)),
      inscribedRadiusM: spot.inscribedRadiusM,
      landingPos: [Number(landX.toFixed(3)), Number(landZ.toFixed(3)), Number(targetTopY.toFixed(3))],
      stateId: rt.stateId,
      activeBox: box,
    };
  }

  // === v1.5.0 Complete Unified Trigger & Event Validation (Shared across Agent, 2D, 3D & Pipeline) ===
  function validateTriggerRules(data) {
    const errors = [...validateEntityCapabilities(data)];
    if (!data || typeof data !== 'object') return errors;
    if (data.events !== undefined && !Array.isArray(data.events)) {
      errors.push({ code: 'events-not-array', id: 'events', msg: 'data.events 必须是数组' });
    }
    if (data.links !== undefined && !Array.isArray(data.links)) {
      errors.push({ code: 'links-not-array', id: 'links', msg: 'data.links 必须是数组' });
    }
    const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]*$/;
    const roomIds = new Set((data.rooms || []).map(r => r.id));
    const objectMap = new Map((data.objects || []).map(o => [o.id, o]));
    const doorMap = new Map((data.doors || []).map(d => [d.id, d]));
    const enemyIds = new Set((data.enemies || []).map(e => e.id));
    const surfaceIds = new Set((data.terrain?.surfaces || []).map(s => s.id));
    const storyNodeIds = new Set((data.storyNodes || []).map(n => n.id));
    const cutsceneIds = new Set((data.cutscenes || []).map(c => c.id));
    const artIds = new Set((data.art || []).map(a => a.id));
    const vfxIds = new Set((data.vfx || []).map(v => v.id));
    const usedIds = new Set([
      ...(data.floors || []).map(x => x.id),
      ...roomIds,
      ...objectMap.keys(),
      ...enemyIds,
      ...doorMap.keys(),
      ...surfaceIds,
      ...storyNodeIds,
      ...cutsceneIds,
      ...artIds,
      ...vfxIds,
      ...(data.routes || []).map(x => x.id),
      ...(data.stairs || []).map(x => x.id),
      ...(data.water || []).map(x => x.id),
      ...(Array.isArray(data.links) ? data.links.map(x => x?.id).filter(Boolean) : []),
    ]);
    const validActions = new Set([
      'move_npc', 'alert_npc', 'spawn_npc', 'teleport_player', 'show_message',
      'set_door', 'set_object_state', 'play_cutscene', 'set_vfx', 'set_art_visible',
      'complete_node', 'unlock_node', 'spawn_wave', 'damage_area', 'set_camera_mode',
    ]);
    const isValidPoint2 = pt => Array.isArray(pt) && pt.length >= 2 && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1]));

    const validateConfig = (cfg, rid, prefix, tType) => {
      if (cfg === undefined) return;
      if (!isPlainObject(cfg)) {
        errors.push({ code: `${prefix}-config-invalid`, id: rid, msg: `${rid}: triggerConfig 必须是对象` });
        return;
      }
      if (cfg.delaySec !== undefined && (!Number.isFinite(Number(cfg.delaySec)) || Number(cfg.delaySec) < 0)) {
        errors.push({ code: `${prefix}-config-invalid`, id: rid, msg: `${rid}: triggerConfig.delaySec 必须是非负数` });
      }
      if (cfg.holdSec !== undefined && (!Number.isFinite(Number(cfg.holdSec)) || Number(cfg.holdSec) <= 0)) {
        errors.push({ code: `${prefix}-config-invalid`, id: rid, msg: `${rid}: triggerConfig.holdSec 必须是正数` });
      }
      if (cfg.radius !== undefined && (!Number.isFinite(Number(cfg.radius)) || Number(cfg.radius) <= 0)) {
        errors.push({ code: `${prefix}-config-invalid`, id: rid, msg: `${rid}: triggerConfig.radius 必须是正数` });
      }
      if (cfg.sightRange !== undefined && (!Number.isFinite(Number(cfg.sightRange)) || Number(cfg.sightRange) <= 0)) {
        errors.push({ code: `${prefix}-config-invalid`, id: rid, msg: `${rid}: triggerConfig.sightRange 必须是正数` });
      }
      if (cfg.sightAngle !== undefined && (!Number.isFinite(Number(cfg.sightAngle)) || Number(cfg.sightAngle) <= 0 || Number(cfg.sightAngle) > 360)) {
        errors.push({ code: `${prefix}-config-invalid`, id: rid, msg: `${rid}: triggerConfig.sightAngle 必须在 (0, 360]` });
      }
      if (cfg.releaseReset !== undefined && typeof cfg.releaseReset !== 'boolean') {
        errors.push({ code: `${prefix}-config-invalid`, id: rid, msg: `${rid}: triggerConfig.releaseReset 必须是布尔值` });
      }
      if (cfg.repeatable !== undefined && typeof cfg.repeatable !== 'boolean') {
        errors.push({ code: `${prefix}-config-invalid`, id: rid, msg: `${rid}: triggerConfig.repeatable 必须是布尔值` });
      }
      if (cfg.toggle !== undefined && typeof cfg.toggle !== 'boolean') {
        errors.push({ code: `${prefix}-config-invalid`, id: rid, msg: `${rid}: triggerConfig.toggle 必须是布尔值` });
      }
      if (cfg.plateMode !== undefined && !PLATE_MODES.includes(cfg.plateMode)) {
        errors.push({ code: `${prefix}-plate-mode-invalid`, id: rid, msg: `${rid}: plateMode 必须是 ${PLATE_MODES.join('/')}` });
      }
      if (cfg.activator !== undefined && !PLATE_ACTIVATORS.includes(cfg.activator)) {
        errors.push({ code: `${prefix}-activator-invalid`, id: rid, msg: `${rid}: activator 必须是 ${PLATE_ACTIVATORS.join('/')}` });
      }
      if (cfg.minWeight !== undefined && (!Number.isFinite(Number(cfg.minWeight)) || Number(cfg.minWeight) < 0)) {
        errors.push({ code: `${prefix}-weight-invalid`, id: rid, msg: `${rid}: minWeight 必须是非负数` });
      }
      if (tType === 'pressure_plate' && cfg.plateMode && typeof cfg.releaseReset === 'boolean') {
        const expectedReset = cfg.plateMode === 'hold';
        if (cfg.plateMode === 'latch' && cfg.releaseReset === true) {
          errors.push({ code: `${prefix}-plate-conflict`, id: rid, msg: `${rid}: plateMode='latch' 与 releaseReset=true 语义冲突` });
        }
        if (cfg.plateMode === 'hold' && cfg.releaseReset === false) {
          errors.push({ code: `${prefix}-plate-conflict`, id: rid, msg: `${rid}: plateMode='hold' 与 releaseReset=false 语义冲突` });
        }
        void expectedReset;
      }
    };

    const validateFromByTriggerType = (fromList, tType, rid, prefix) => {
      for (const fid of fromList) {
        if (!objectMap.has(fid) && !enemyIds.has(fid) && !roomIds.has(fid) && !surfaceIds.has(fid) && !storyNodeIds.has(fid) && !cutsceneIds.has(fid)) {
          errors.push({ code: `${prefix}-from-unknown`, id: rid, msg: `${rid}: 触发源 ${fid} 不是已有的物件、敌人、房间、地形面、任务节点或演出` });
          continue;
        }
        if ((tType === 'kill' || tType === 'kill_all' || tType === 'boss_phase') && !enemyIds.has(fid)) {
          errors.push({ code: `${prefix}-from-type-mismatch`, id: rid, msg: `${rid}: ${tType} 触发器只能绑定敌人实体，不能绑定 ${fid}` });
        }
        if (tType === 'clear_room' && !roomIds.has(fid) && !surfaceIds.has(fid)) {
          errors.push({ code: `${prefix}-from-type-mismatch`, id: rid, msg: `${rid}: clear_room 触发器只能绑定房间或地形区域，不能绑定 ${fid}` });
        }
        if ((tType === 'node_enter' || tType === 'node_complete') && !storyNodeIds.has(fid)) {
          errors.push({ code: `${prefix}-from-type-mismatch`, id: rid, msg: `${rid}: ${tType} 触发器只能绑定任务节点，不能绑定 ${fid}` });
        }
        if (tType === 'cutscene_end' && !cutsceneIds.has(fid)) {
          errors.push({ code: `${prefix}-from-type-mismatch`, id: rid, msg: `${rid}: cutscene_end 触发器只能绑定演出，不能绑定 ${fid}` });
        }
        if (tType === 'pressure_plate' && enemyIds.has(fid)) {
          errors.push({ code: `${prefix}-from-type-mismatch`, id: rid, msg: `${rid}: pressure_plate 触发器不能绑定敌人 ${fid}` });
        }
      }
    };

    const validateActionList = (actions, rid, prefix) => {
      for (const act of actions) {
        if (!act || !validActions.has(act.type)) {
          errors.push({ code: `${prefix}-action-unknown`, id: rid, msg: `${rid}: 未知动作类型 ${act?.type}` });
          continue;
        }
        if (act.type === 'move_npc') {
          if (!enemyIds.has(act.targetId)) {
            errors.push({ code: `${prefix}-target-unknown`, id: rid, msg: `${rid}: move_npc 目标敌人 ${act.targetId} 不存在` });
          }
          const hasRoom = typeof act.toRoomId === 'string' && act.toRoomId.length > 0;
          const hasPt = isValidPoint2(act.toPoint);
          if (!hasRoom && !hasPt) {
            errors.push({ code: `${prefix}-action-missing-dest`, id: rid, msg: `${rid}: move_npc 必须提供有效的 toRoomId 或 toPoint 目标位置` });
          } else if (hasRoom && !roomIds.has(act.toRoomId)) {
            errors.push({ code: `${prefix}-target-unknown`, id: rid, msg: `${rid}: move_npc 目标房间 ${act.toRoomId} 不存在` });
          }
        } else if (act.type === 'alert_npc') {
          if (act.targetId && !enemyIds.has(act.targetId)) errors.push({ code: `${prefix}-target-unknown`, id: rid, msg: `${rid}: alert_npc 目标敌人 ${act.targetId} 不存在` });
          if (act.roomId && !roomIds.has(act.roomId)) errors.push({ code: `${prefix}-target-unknown`, id: rid, msg: `${rid}: alert_npc 目标房间 ${act.roomId} 不存在` });
          if (!act.targetId && !act.roomId) errors.push({ code: `${prefix}-target-unknown`, id: rid, msg: `${rid}: alert_npc 需要 targetId 或 roomId` });
        } else if (act.type === 'spawn_npc') {
          if (!enemyIds.has(act.targetId)) errors.push({ code: `${prefix}-target-unknown`, id: rid, msg: `${rid}: spawn_npc 目标敌人 ${act.targetId} 不存在` });
        } else if (act.type === 'teleport_player') {
          const hasRoom = typeof act.toRoomId === 'string' && act.toRoomId.length > 0;
          const hasPt = isValidPoint2(act.toPoint);
          if (!hasRoom && !hasPt) {
            errors.push({ code: `${prefix}-action-missing-dest`, id: rid, msg: `${rid}: teleport_player 必须提供有效的 toRoomId 或 toPoint 目的地` });
          } else if (hasRoom && !roomIds.has(act.toRoomId)) {
            errors.push({ code: `${prefix}-target-unknown`, id: rid, msg: `${rid}: teleport_player 目标房间 ${act.toRoomId} 不存在` });
          }
        } else if (act.type === 'show_message') {
          if (typeof act.text !== 'string' || !act.text.trim()) {
            errors.push({ code: `${prefix}-action-missing-text`, id: rid, msg: `${rid}: show_message 必须提供非空 text 文本` });
          }
        } else if (act.type === 'play_cutscene') {
          if (!cutsceneIds.has(act.cutsceneId || act.targetId)) {
            errors.push({ code: `${prefix}-target-unknown`, id: rid, msg: `${rid}: play_cutscene 目标演出 ${act.cutsceneId || act.targetId} 不存在` });
          }
        } else if (act.type === 'set_vfx') {
          if (!vfxIds.has(act.targetId)) {
            errors.push({ code: `${prefix}-target-unknown`, id: rid, msg: `${rid}: set_vfx 目标特效 ${act.targetId} 不存在` });
          }
        } else if (act.type === 'set_art_visible') {
          if (!artIds.has(act.targetId)) {
            errors.push({ code: `${prefix}-target-unknown`, id: rid, msg: `${rid}: set_art_visible 目标物件 ${act.targetId} 不存在` });
          }
        } else if (act.type === 'complete_node' || act.type === 'unlock_node') {
          if (!storyNodeIds.has(act.nodeId || act.targetId)) {
            errors.push({ code: `${prefix}-target-unknown`, id: rid, msg: `${rid}: ${act.type} 目标任务节点 ${act.nodeId || act.targetId} 不存在` });
          }
        } else if (act.type === 'spawn_wave') {
          if (!Array.isArray(act.enemyIds) || !act.enemyIds.length || act.enemyIds.some(eid => !enemyIds.has(eid))) {
            errors.push({ code: `${prefix}-target-unknown`, id: rid, msg: `${rid}: spawn_wave 需要有效的 enemyIds 数组` });
          }
        } else if (act.type === 'set_door') {
          if (!doorMap.has(act.targetId)) {
            errors.push({ code: `${prefix}-target-unknown`, id: rid, msg: `${rid}: set_door 目标门 ${act.targetId} 不存在` });
          }
        } else if (act.type === 'set_object_state') {
          if (!objectMap.has(act.targetId)) {
            errors.push({ code: `${prefix}-target-unknown`, id: rid, msg: `${rid}: set_object_state 目标物件 ${act.targetId} 不存在` });
          }
        } else if (act.type === 'set_camera_mode') {
          if (!['first_person', 'isometric_arpg'].includes(act.mode)) {
            errors.push({ code: `${prefix}-action-invalid`, id: rid, msg: `${rid}: set_camera_mode.mode 必须是 first_person 或 isometric_arpg` });
          }
        }
      }
    };

    // 1. Validate data.events[]
    if (Array.isArray(data.events)) {
      for (let i = 0; i < data.events.length; i++) {
        const ev = data.events[i];
        if (!isPlainObject(ev)) {
          errors.push({ code: 'event-invalid', id: `events[${i}]`, msg: `events[${i}] 必须是对象` });
          continue;
        }
        const eid = ev.id || `events[${i}]`;
        if (typeof ev.id !== 'string' || !ID_RE.test(ev.id)) {
          errors.push({ code: 'event-id-invalid', id: eid, msg: `事件 id 非法: ${ev.id}` });
        } else if (usedIds.has(ev.id)) {
          errors.push({ code: 'event-id-dup', id: ev.id, msg: `事件 id 与已有实体重复: ${ev.id}` });
        } else {
          usedIds.add(ev.id);
        }
        const tType = ev.triggerType || inferTriggerType(ev, data);
        if (ev.triggerType !== undefined && !TRIGGER_TYPE_MAP.has(ev.triggerType)) {
          errors.push({ code: 'event-trigger-unknown', id: eid, msg: `事件 ${eid}: 未知 triggerType "${ev.triggerType}"` });
        }
        if (ev.require !== undefined && !['all', 'any'].includes(ev.require)) {
          errors.push({ code: 'event-require-invalid', id: eid, msg: `事件 ${eid}: require 必须是 all 或 any` });
        }
        if (!Array.isArray(ev.from) || !ev.from.length) {
          errors.push({ code: 'event-from-empty', id: eid, msg: `事件 ${eid}: from 必须是非空触发源 ID 数组` });
        } else {
          validateFromByTriggerType(ev.from, tType, eid, 'event');
        }
        validateConfig(ev.triggerConfig, eid, 'event', tType);
        if (!Array.isArray(ev.actions) || !ev.actions.length) {
          errors.push({ code: 'event-actions-empty', id: eid, msg: `事件 ${eid}: actions 必须是非空动作数组` });
        } else {
          validateActionList(ev.actions, eid, 'event');
        }
      }
    }

    // 2. Semantic validation for data.links[] (triggerType, triggerConfig, typed from[], optional actions[])
    if (Array.isArray(data.links)) {
      for (let i = 0; i < data.links.length; i++) {
        const lk = data.links[i];
        if (!isPlainObject(lk)) continue;
        const lid = lk.id || `links[${i}]`;
        const tType = lk.triggerType || inferTriggerType(lk, data);
        if (lk.triggerType !== undefined && !TRIGGER_TYPE_MAP.has(lk.triggerType)) {
          errors.push({ code: 'link-trigger-unknown', id: lid, msg: `连线 ${lid}: 未知 triggerType "${lk.triggerType}"` });
        }
        if (lk.require !== undefined && !['all', 'any'].includes(lk.require)) {
          errors.push({ code: 'link-require-invalid', id: lid, msg: `连线 ${lid}: require 必须是 all 或 any` });
        }
        if (Array.isArray(lk.from) && lk.from.length) {
          validateFromByTriggerType(lk.from, tType, lid, 'link');
        }
        validateConfig(lk.triggerConfig, lid, 'link', tType);
        if (lk.actions !== undefined) {
          if (!Array.isArray(lk.actions)) {
            errors.push({ code: 'link-actions-invalid', id: lid, msg: `连线 ${lid}: actions 必须是数组` });
          } else {
            validateActionList(lk.actions, lid, 'link');
          }
        }
        if (Array.isArray(lk.to)) {
          for (const tgt of lk.to) {
            if (!tgt || !tgt.id) continue;
            if (!doorMap.has(tgt.id) && !objectMap.has(tgt.id)) {
              errors.push({ code: 'link-target-unknown', id: lid, msg: `连线 ${lid}: 目标 ${tgt.id} 不存在或已删除` });
            } else if (doorMap.has(tgt.id) && !['open', 'closed'].includes(tgt.state)) {
              errors.push({ code: 'link-target-state-invalid', id: lid, msg: `连线 ${lid}: 门 ${tgt.id} 状态必须是 open 或 closed` });
            } else if (objectMap.has(tgt.id)) {
              const obj = objectMap.get(tgt.id);
              if (Array.isArray(obj.states) && obj.states.length && !obj.states.some(s => s.id === tgt.state)) {
                errors.push({ code: 'link-target-state-invalid', id: lid, msg: `连线 ${lid}: 物件 ${tgt.id} 不包含状态 "${tgt.state}"` });
              }
            }
          }
        }
      }
    }

    return errors;
  }

  // Backward-compatible export: validateEvents now runs full trigger & event validation.
  function validateEvents(data) {
    return validateTriggerRules(data);
  }

  // === v1.5.3 Unified Intra-Room Spatial Navigation & Connected-Region Partitioner ===
  // Shared by Solver, Goal Validator, Trace Verifier & Diagnostics: NEVER treats same roomId as connected.
  // Evaluates real 2D polygon obstacles, non-open room walls, player vs rectangular-crate collision clearance,
  // realistic climb/jump-over feasibility (accounting for airControl, standability & obstacle span),
  // and dual-radius sub-cell uncertainty.
  function analyzeIntraRoomNavigation(data, room, opts = {}) {
    const empty = {
      trivial: true,
      roomId: room?.id || null,
      regionCount: 1,
      cellSize: 0.25,
      barriers: [],
      regionIdOf: () => 0,
      pointsConnected: () => ({ connected: true, uncertain: false, regA: 0, regB: 0 }),
    };
    if (!data || !room || !Array.isArray(room.points) || room.points.length < 3) return empty;
    const pm = opts.pm || normalizePlayerMetrics(data?.meta?.player);
    const jumpMetrics = opts.jumpMetrics || measureJumpMetrics(pm);
    const maxJumpUp = Number.isFinite(opts.maxJumpUp)
      ? opts.maxJumpUp
      : (pm.jump.enabled ? (jumpMetrics.actualApexM + pm.stepHeight) : 0);
    const floors = data?.floors || [];
    const floorElev = fid => (floors.find(f => f.id === fid)?.elevation) ?? 0;
    const elev = floorElev(room.floorId);
    const clearanceRadius = Number.isFinite(opts.clearanceRadius) ? Math.max(0.08, opts.clearanceRadius) : (pm.radius + 0.01);
    const allowClimbOver = opts.allowClimbOver !== false;
    const crateHeight = Number.isFinite(opts.crateHeight) ? opts.crateHeight : 1.0;
    const useRectCrate = !allowClimbOver &&
      Number.isFinite(opts.crateHalfW) && Number.isFinite(opts.crateHalfD) &&
      Math.abs(opts.crateHalfW - opts.crateHalfD) > 0.03;
    const crateHalfW = useRectCrate ? Math.max(0.08, opts.crateHalfW) : clearanceRadius;
    const crateHalfD = useRectCrate ? Math.max(0.08, opts.crateHalfD) : clearanceRadius;
    const maxClearSpan = Math.max(clearanceRadius, crateHalfW + 0.03, crateHalfD + 0.03);
    const overrides = opts.overrides || {};
    const openGates = opts.openGates instanceof Set ? opts.openGates : null;
    const ignoreIds = opts.ignoreIds instanceof Set ? opts.ignoreIds : null;

    const rBox = boxOf(room.points);
    const spanX = Math.max(0.1, rBox.maxX - rBox.minX);
    const spanZ = Math.max(0.1, rBox.maxZ - rBox.minZ);
    const isAxisRect = room.points.length === 4 &&
      room.points.every(p =>
        (Math.abs(p[0] - rBox.minX) < 0.02 || Math.abs(p[0] - rBox.maxX) < 0.02) &&
        (Math.abs(p[1] - rBox.minZ) < 0.02 || Math.abs(p[1] - rBox.maxZ) < 0.02)
      );

    // Collect active solid barriers on this room's floor overlapping roomBox
    const barriers = [];
    for (const obj of data?.objects || []) {
      if (ignoreIds && ignoreIds.has(obj.id)) continue;
      if (openGates && openGates.has(obj.id)) continue;
      if (NON_STANDABLE_OBJECT_KINDS.has(obj.kind)) continue;
      const caps = getObjectCapabilities(data, obj, { overrides });
      const rt = caps.rt;
      if (!rt.present || !rt.solid || !rt.points || rt.points.length < 3 || !rt.box) continue;
      if (rt.floorId && room.floorId && rt.floorId !== room.floorId) continue;
      // Movable crates that CAN actually move are excluded from static room barriers;
      // immovable crates (movable.enabled=true, pushable=false, carryable=false) remain solid barriers!
      if (caps.isMovable && caps.canMove) continue;
      // Fast coarse box overlap with room
      if (rt.box.maxX < rBox.minX - maxClearSpan || rt.box.minX > rBox.maxX + maxClearSpan ||
          rt.box.maxZ < rBox.minZ - maxClearSpan || rt.box.minZ > rBox.maxZ + maxClearSpan) continue;

      if (allowClimbOver) {
        // Vertical span check for player capsule
        if (rt.baseY >= elev + pm.height - 0.12 || rt.topY <= elev + pm.stepHeight + 0.04) continue;
        // Can player realistically climb onto OR jump over this obstacle?
        const dy = rt.topY - elev;
        const obsSpan = Math.min(rt.box.maxX - rt.box.minX, rt.box.maxZ - rt.box.minZ);
        let midX = (rt.box.minX + rt.box.maxX) * 0.5;
        let midZ = (rt.box.minZ + rt.box.maxZ) * 0.5;
        if (!pointInPolygon([midX, midZ], rt.points)) {
          const cp0 = closestPointOnPolygonEdge([midX, midZ], rt.points);
          midX = cp0.x + cp0.nx * 0.2;
          midZ = cp0.z + cp0.nz * 0.2;
        }
        const ceilTop = getCeilingHeightAt(data, room.floorId, midX, midZ, rt.topY, { overrides, ignoreIds: [obj.id] });
        const topHeadroom = ceilTop - rt.topY;
        const canClimbOver = pm.climb.enabled && caps.canClimb && caps.canStandOn &&
          dy >= pm.climb.minHeight - 0.01 && dy <= pm.climb.maxHeight + 0.01 &&
          rt.slopeDeg <= pm.climb.maxSlopeDeg &&
          obsSpan >= pm.climb.minLedgeDepth - 0.01 &&
          topHeadroom >= pm.climb.headroom - 0.02;

        // Jumping onto/over MUST verify real horizontal arc reach (respecting airControl & obstacle span!):
        // - Standable obstacle: must be able to jump UP AND translate horizontally onto it (>= radius*0.75)
        // - Non-standable obstacle: must cleanly clear BOTH its height AND full span (+ 2*playerRadius)!
        let canJumpTraverse = false;
        if (pm.jump.enabled && jumpMetrics.effectiveGapMaxM > 0.05 && topHeadroom >= pm.height - 0.02) {
          const dyKey = String(Number(Math.max(0, dy).toFixed(2)));
          const arc = simulateJumpArc(pm, {
            sprinting: pm.jump.allowRunJump,
            holdJump: true,
            ceilingClearanceM: ceilTop - elev,
            useDoubleJump: pm.jump.allowDoubleJump,
            assumeJumpEnabled: false,
            targetHeights: [Number(Math.max(0, dy).toFixed(2))],
          });
          const reachAtDy = arc.reachByDelta[dyKey] ?? 0;
          if (caps.canStandOn && rt.slopeDeg <= 45) {
            // Standable obstacle: can jump onto top surface and walk across
            canJumpTraverse = (arc.apexM + pm.stepHeight >= dy - 0.01) && (reachAtDy >= pm.radius * 0.75);
          } else {
            // Non-standable obstacle: cannot land on top, MUST clear entire obstacle width + player diameter!
            canJumpTraverse = (arc.apexM >= dy + 0.04) && (reachAtDy >= obsSpan + pm.radius * 2 + 0.10);
          }
        }
        if (canClimbOver || canJumpTraverse) continue;
      } else {
        // Crate transport: EVERY solid obstacle overlapping crate vertical span is a hard barrier!
        if (rt.baseY >= elev + crateHeight + 0.05 || rt.topY <= elev + Math.max(0.05, Math.min(0.18, pm.stepHeight))) continue;
      }
      const bIsRect = rt.points.length === 4 &&
        rt.points.every(p =>
          (Math.abs(p[0] - rt.box.minX) < 0.02 || Math.abs(p[0] - rt.box.maxX) < 0.02) &&
          (Math.abs(p[1] - rt.box.minZ) < 0.02 || Math.abs(p[1] - rt.box.maxZ) < 0.02)
        );
      barriers.push({ id: obj.id, points: rt.points, box: rt.box, isAxisRect: bIsRect });
    }

    // Fast path: simple undivided rectangular room wider than 2*clearance along BOTH axes
    if (barriers.length === 0 && isAxisRect &&
        spanX >= (useRectCrate ? crateHalfW * 2 + 0.12 : clearanceRadius * 2 + 0.12) &&
        spanZ >= (useRectCrate ? crateHalfD * 2 + 0.12 : clearanceRadius * 2 + 0.12)) {
      return empty;
    }

    // Collect solid non-open room boundary wall segments (exempting doorway & open-edge spans)
    const wallSegs = [];
    const doorOpenings = [];
    for (const d of (opts.doorsOnFloor || data?.doors || [])) {
      if (d.floorId && room.floorId && d.floorId !== room.floorId) continue;
      if (!Array.isArray(d.points) || d.points.length < 2) continue;
      const mid = [(d.points[0][0] + d.points[1][0]) * 0.5, (d.points[0][1] + d.points[1][1]) * 0.5];
      const dLen = Math.hypot(d.points[1][0] - d.points[0][0], d.points[1][1] - d.points[0][1]) || 1;
      const dW = Number.isFinite(Number(d.width)) && Number(d.width) > 0 ? Number(d.width) : dLen;
      doorOpenings.push({ mid, halfSpan: dW * 0.5 + 0.45 });
    }
    const openEdgeSet = new Set(roomOpenEdgeList(room));
    if (!roomIsWallless(room)) {
      for (let i = 0; i < room.points.length; i++) {
        if (openEdgeSet.has(i)) continue;
        wallSegs.push([room.points[i], room.points[(i + 1) % room.points.length]]);
      }
    }

    const strictR = clearanceRadius;
    const relaxedDelta = Number.isFinite(opts.relaxedDelta) ? opts.relaxedDelta : 0.085;
    const relaxedR = Math.max(0.05, clearanceRadius - relaxedDelta);
    const strictWallR = strictR;
    const relaxedWallR = relaxedR;
    const strictPad = 0.025;
    const relaxedPad = -0.06;
    const closedAxisRectWalls = isAxisRect && !roomIsWallless(room) && openEdgeSet.size === 0;

    const nearDoorOpening = (cx, cz) => {
      for (let i = 0; i < doorOpenings.length; i++) {
        const op = doorOpenings[i];
        const dx = cx - op.mid[0], dz = cz - op.mid[1];
        if (dx * dx + dz * dz <= op.halfSpan * op.halfSpan) return true;
      }
      return false;
    };

    const rectClearsWallsAndBarriers = (cx, cz, hw, hd) => {
      const rxMin = cx - hw, rxMax = cx + hw, rzMin = cz - hd, rzMax = cz + hd;
      if (wallSegs.length && !nearDoorOpening(cx, cz)) {
        if (closedAxisRectWalls) {
          if (rxMin < rBox.minX || rxMax > rBox.maxX || rzMin < rBox.minZ || rzMax > rBox.maxZ) return false;
        } else {
          const rPts = [[rxMin, rzMin], [rxMax, rzMin], [rxMax, rzMax], [rxMin, rzMax]];
          for (let wi = 0; wi < wallSegs.length; wi++) {
            const [wa, wb] = wallSegs[wi];
            for (let k = 0; k < 4; k++) {
              if (segmentsIntersect2D(rPts[k], rPts[(k + 1) % 4], wa, wb)) return false;
            }
          }
        }
      }
      for (let bi = 0; bi < barriers.length; bi++) {
        const b = barriers[bi];
        if (rxMax <= b.box.minX || rxMin >= b.box.maxX || rzMax <= b.box.minZ || rzMin >= b.box.maxZ) continue;
        if (b.isAxisRect) return false;
        if (polygonsOverlapOrNear(boxToPolygonPoints({ minX: rxMin, maxX: rxMax, minZ: rzMin, maxZ: rzMax }), b.points, 0.001, { minX: rxMin, maxX: rxMax, minZ: rzMin, maxZ: rzMax }, b.box)) {
          return false;
        }
      }
      return true;
    };

    const buildGridAtResolution = cellSize => {
      const cols = Math.max(1, Math.ceil(spanX / cellSize));
      const rows = Math.max(1, Math.ceil(spanZ / cellSize));
      const total = cols * rows;
      const strictFree = new Uint8Array(total);
      const relaxedFree = new Uint8Array(total);

      for (let r = 0; r < rows; r++) {
        const cz = rBox.minZ + (r + 0.5) * cellSize;
        for (let c = 0; c < cols; c++) {
          const cx = rBox.minX + (c + 0.5) * cellSize;
          if (!isAxisRect && !pointInPolygon([cx, cz], room.points)) continue;

          if (useRectCrate) {
            const relW = Math.max(0.05, crateHalfW + relaxedPad);
            const relD = Math.max(0.05, crateHalfD + relaxedPad);
            if (!rectClearsWallsAndBarriers(cx, cz, relW, relD)) continue;
            const idx = r * cols + c;
            relaxedFree[idx] = 1;
            if (rectClearsWallsAndBarriers(cx, cz, crateHalfW + strictPad, crateHalfD + strictPad)) {
              strictFree[idx] = 1;
            }
            continue;
          }

          let minWallDist = Infinity;
          if (wallSegs.length && !nearDoorOpening(cx, cz)) {
            if (closedAxisRectWalls) {
              minWallDist = Math.min(cx - rBox.minX, rBox.maxX - cx, cz - rBox.minZ, rBox.maxZ - cz);
            } else {
              for (let wi = 0; wi < wallSegs.length; wi++) {
                const seg = wallSegs[wi];
                const wd = segmentDistance([cx, cz], seg[0], seg[1]);
                if (wd < minWallDist) minWallDist = wd;
                if (minWallDist < relaxedWallR) break;
              }
            }
          }
          if (minWallDist < relaxedWallR) continue;

          let minObsDist = Infinity;
          for (let bi = 0; bi < barriers.length; bi++) {
            const b = barriers[bi];
            if (cx < b.box.minX - strictR || cx > b.box.maxX + strictR ||
                cz < b.box.minZ - strictR || cz > b.box.maxZ + strictR) continue;
            const d = b.isAxisRect
              ? pointToBoxDistance([cx, cz], b.box)
              : pointToPolygonDistance([cx, cz], b.points, b.box);
            if (d < minObsDist) minObsDist = d;
            if (minObsDist < relaxedR) break;
          }
          if (minObsDist < relaxedR) continue;

          const idx = r * cols + c;
          relaxedFree[idx] = 1;
          if (minObsDist >= strictR && minWallDist >= strictWallR) {
            strictFree[idx] = 1;
          }
        }
      }

      const floodLabel = freeArr => {
        const labels = typeof Int32Array === 'function' ? new Int32Array(total) : new Array(total);
        labels.fill(-1);
        let nextId = 0;
        const q = typeof Int32Array === 'function' ? new Int32Array(total) : new Array(total);
        for (let i = 0; i < total; i++) {
          if (!freeArr[i] || labels[i] >= 0) continue;
          const id = nextId++;
          labels[i] = id;
          let head = 0, tail = 0;
          q[tail++] = i;
          while (head < tail) {
            const cur = q[head++];
            const cr = (cur / cols) | 0;
            const cc = cur - cr * cols;
            if (cc > 0) { const n = cur - 1; if (freeArr[n] && labels[n] < 0) { labels[n] = id; q[tail++] = n; } }
            if (cc + 1 < cols) { const n = cur + 1; if (freeArr[n] && labels[n] < 0) { labels[n] = id; q[tail++] = n; } }
            if (cr > 0) { const n = cur - cols; if (freeArr[n] && labels[n] < 0) { labels[n] = id; q[tail++] = n; } }
            if (cr + 1 < rows) { const n = cur + cols; if (freeArr[n] && labels[n] < 0) { labels[n] = id; q[tail++] = n; } }
          }
        }
        return { labels, count: nextId };
      };

      const strictCC = floodLabel(strictFree);
      const relaxedCC = floodLabel(relaxedFree);
      return { cellSize, cols, rows, strictCC, relaxedCC };
    };

    // Coarse-to-fine grid: 0.24m coarse pass proves undivided rooms in <0.5ms (a barrier blocks >= 2*strictR >= 0.72m,
    // so 4-connected 0.24m paths can NEVER leak through barriers). Refine to 0.10m ONLY when split/tight!
    const coarseStep = Math.max(0.22, Math.min(0.36, Math.max(spanX, spanZ) / 60));
    const fineStep = Math.max(0.10, Math.min(0.22, Math.max(spanX, spanZ) / 140));
    let built = buildGridAtResolution(coarseStep);
    if (built.strictCC.count !== 1 && fineStep < coarseStep - 0.02) {
      built = buildGridAtResolution(fineStep);
    }
    const { cellSize, cols, rows, strictCC, relaxedCC } = built;

    const crossesBarrier = (ptA, ptB) => {
      const minX = Math.min(ptA[0], ptB[0]), maxX = Math.max(ptA[0], ptB[0]);
      const minZ = Math.min(ptA[1], ptB[1]), maxZ = Math.max(ptA[1], ptB[1]);
      for (const b of barriers) {
        if (b.box.maxX < minX || b.box.minX > maxX || b.box.maxZ < minZ || b.box.minZ > maxZ) continue;
        for (let i = 0; i < b.points.length; i++) {
          if (segmentsIntersect2D(ptA, ptB, b.points[i], b.points[(i + 1) % b.points.length])) return true;
        }
      }
      return false;
    };

    const snapInGrid = (pt, labels, searchM = Math.max(0.95, clearanceRadius + 0.55)) => {
      if (!Array.isArray(pt)) return -1;
      const c0 = Math.max(0, Math.min(cols - 1, Math.floor((pt[0] - rBox.minX) / cellSize)));
      const r0 = Math.max(0, Math.min(rows - 1, Math.floor((pt[1] - rBox.minZ) / cellSize)));
      const direct = labels[r0 * cols + c0];
      if (direct >= 0) return direct;
      const maxRing = Math.max(1, Math.ceil(searchM / cellSize));
      let bestLabel = -1, bestD = Infinity;
      for (let ring = 1; ring <= maxRing; ring++) {
        for (let dr = -ring; dr <= ring; dr++) {
          for (let dc = -ring; dc <= ring; dc++) {
            if (Math.abs(dr) !== ring && Math.abs(dc) !== ring) continue;
            const rr = r0 + dr, cc = c0 + dc;
            if (rr < 0 || rr >= rows || cc < 0 || cc >= cols) continue;
            const lbl = labels[rr * cols + cc];
            if (lbl < 0) continue;
            const cx = rBox.minX + (cc + 0.5) * cellSize;
            const cz = rBox.minZ + (rr + 0.5) * cellSize;
            const d = Math.hypot(cx - pt[0], cz - pt[1]);
            if (d > searchM || d >= bestD) continue;
            if (crossesBarrier(pt, [cx, cz])) continue;
            bestD = d;
            bestLabel = lbl;
          }
        }
        if (bestLabel >= 0) return bestLabel;
      }
      return -1;
    };

    return {
      trivial: false,
      roomId: room.id,
      regionCount: strictCC.count,
      cellSize,
      barriers,
      regionIdOf: pt => snapInGrid(pt, strictCC.labels),
      pointsConnected(ptA, ptB, searchM) {
        const regA = snapInGrid(ptA, strictCC.labels, searchM);
        const regB = snapInGrid(ptB, strictCC.labels, searchM);
        if (regA >= 0 && regA === regB) return { connected: true, uncertain: false, regA, regB };
        const relA = snapInGrid(ptA, relaxedCC.labels, searchM);
        const relB = snapInGrid(ptB, relaxedCC.labels, searchM);
        if (relA >= 0 && relA === relB) {
          return { connected: false, uncertain: true, regA, regB, reason: 'borderline-intra-room-clearance' };
        }
        return { connected: false, uncertain: false, regA, regB };
      },
    };
  }

  // === v1.5.3 Multi-Crate Physical Placement Capacity Check on a Single Pressure Plate ===
  // Verifies whether N crates can physically occupy a plate simultaneously (either by stacking
  // with sufficient ceiling headroom, or by non-overlapping side-by-side contact within host room).
  function checkCratesFitOnPlate(plate, crateList, hostRoom, data, overrides = {}) {
    if (!Array.isArray(crateList) || crateList.length <= 1) {
      return { fits: true, uncertain: false, mode: 'single', reason: null };
    }
    if (!plate || !plate.box || !plate.points?.length) {
      return { fits: false, uncertain: false, mode: null, reason: 'invalid-plate-geometry' };
    }
    // 1) Vertical stacking check: can crates stack atop one another on this plate?
    const baseCandidates = crateList.filter(c => c.caps.canStack && c.caps.canStandOn);
    if (baseCandidates.length > 0) {
      const sorted = [...crateList].sort((a, b) => (b.caps.canStack ? 1 : 0) - (a.caps.canStack ? 1 : 0));
      const base = sorted[0];
      const uppers = sorted.slice(1);
      const allUppersCarryable = uppers.every(u => u.caps.canCarry);
      const chainStackable = base.caps.canStack && base.caps.canStandOn &&
        uppers.slice(0, -1).every(u => u.caps.canStack && u.caps.canStandOn);
      if (allUppersCarryable && chainStackable) {
        const totalH = sorted.reduce((acc, c) => acc + c.caps.height, 0);
        const ceilY = getCeilingHeightAt(data, plate.floorId, plate.center[0], plate.center[1], plate.elev, { overrides });
        if (ceilY - plate.elev >= totalH + 0.05) {
          return { fits: true, uncertain: false, mode: 'stacked', reason: null };
        }
      }
    }
    // 2) Side-by-side non-overlapping physical contact packing around plate footprint
    const trySideBySide = (contactSlack, overlapTol) => {
      const pb = plate.box;
      const roomPts = hostRoom?.points?.length >= 3 ? hostRoom.points : null;
      const placed = [];
      const fitsBox = (cx, cz, hw, hd) => {
        const b = { minX: cx - hw, maxX: cx + hw, minZ: cz - hd, maxZ: cz + hd };
        const pts = boxToPolygonPoints(b);
        if (!polygonsOverlapOrNear(pts, plate.points, contactSlack, b, pb)) return false;
        if (roomPts) {
          for (const corner of pts) {
            if (!pointInPolygon(corner, roomPts)) return false;
          }
        }
        for (const prev of placed) {
          if (b.maxX > prev.minX + overlapTol && b.minX < prev.maxX - overlapTol &&
              b.maxZ > prev.minZ + overlapTol && b.minZ < prev.maxZ - overlapTol) {
            return false;
          }
        }
        return b;
      };
      // Deterministic candidate grid over the plate's contact envelope
      for (const c of crateList) {
        const hw = c.caps.halfW || c.cfg.width * 0.5;
        const hd = c.caps.halfD || c.cfg.depth * 0.5;
        const xLo = pb.minX - hw - contactSlack * 0.5;
        const xHi = pb.maxX + hw + contactSlack * 0.5;
        const zLo = pb.minZ - hd - contactSlack * 0.5;
        const zHi = pb.maxZ + hd + contactSlack * 0.5;
        const stepsX = Math.max(3, Math.min(9, Math.ceil((xHi - xLo) / 0.35)));
        const stepsZ = Math.max(3, Math.min(9, Math.ceil((zHi - zLo) / 0.35)));
        let found = null;
        for (let ix = 0; ix <= stepsX && !found; ix++) {
          const cx = xLo + ((xHi - xLo) * ix) / stepsX;
          for (let iz = 0; iz <= stepsZ && !found; iz++) {
            const cz = zLo + ((zHi - zLo) * iz) / stepsZ;
            const okBox = fitsBox(cx, cz, hw, hd);
            if (okBox) found = okBox;
          }
        }
        if (!found) return false;
        placed.push(found);
      }
      return true;
    };
    if (trySideBySide(0.08, 0.02)) {
      return { fits: true, uncertain: false, mode: 'side_by_side', reason: null };
    }
    if (trySideBySide(0.16, 0.08)) {
      return { fits: false, uncertain: true, mode: null, reason: 'plate-multi-crate-space-borderline' };
    }
    return { fits: false, uncertain: false, mode: null, reason: 'plate-insufficient-space-for-crates' };
  }

  // === v1.5.3 Authoritative Level Goal Extractor ===
  // Extracts explicit (data.goals / data.meta.goals) or canonical derived goals (extract/goal objects + main route terminal).
  function extractLevelGoals(data) {
    const rooms = (data?.rooms || []).filter(r => Array.isArray(r.points) && r.points.length >= 3);
    const objects = data?.objects || [];
    const floors = data?.floors || [];
    const floorElev = id => (floors.find(f => f.id === id)?.elevation) ?? 0;
    const roomOfPt = (pt, floorId) =>
      rooms.find(r => (!floorId || r.floorId === floorId) && pointInPolygon(pt, r.points))?.id || null;
    const polyInterior = pts => {
      if (!Array.isArray(pts) || pts.length < 3) return [0, 0];
      const b = boxOf(pts);
      const mid = [(b.minX + b.maxX) * 0.5, (b.minZ + b.maxZ) * 0.5];
      if (pointInPolygon(mid, pts)) return mid;
      const cp = closestPointOnPolygonEdge(mid, pts);
      return [cp.x + cp.nx * 0.25, cp.z + cp.nz * 0.25];
    };

    const explicitGoals = Array.isArray(data?.goals) && data.goals.length
      ? data.goals
      : (Array.isArray(data?.meta?.goals) && data.meta.goals.length ? data.meta.goals : null);

    const goals = [];
    if (explicitGoals) {
      explicitGoals.forEach((g, idx) => {
        if (!g || typeof g !== 'object') return;
        const targetObj = g.targetId ? objects.find(o => o.id === g.targetId) : null;
        const rt = targetObj ? resolveRuntimeObject(data, targetObj) : null;
        const pt = Array.isArray(g.point) && g.point.length >= 2
          ? [Number(g.point[0]), Number(g.point[1])]
          : (rt?.points?.length >= 3 ? polyInterior(rt.points)
            : (targetObj?.points?.length >= 3 ? polyInterior(targetObj.points) : null));
        const floorId = g.floorId ?? rt?.floorId ?? targetObj?.floorId ?? floors[0]?.id ?? null;
        const roomId = g.roomId || (pt ? roomOfPt(pt, floorId) : null);
        const targetY = Number.isFinite(Number(g.targetY))
          ? Number(g.targetY)
          : (rt ? rt.baseY : floorElev(floorId));
        goals.push({
          id: g.id || `goal_${idx + 1}`,
          kind: g.type || g.kind || (targetObj ? targetObj.kind : 'reach_point'),
          label: g.label || g.name || targetObj?.name || g.targetId || `Goal ${idx + 1}`,
          required: g.optional !== true && g.required !== false,
          order: Number.isFinite(Number(g.order)) ? Number(g.order) : 0,
          targetId: g.targetId || null,
          requiredState: g.requiredState || null,
          requiresRuleIds: Array.isArray(g.requiresRuleIds) ? g.requiresRuleIds : [],
          roomId,
          floorId,
          point: pt,
          targetY,
        });
      });
      return goals;
    }

    // Derived standard gameplay goals: all extract / goal objects
    const goalObjects = objects.filter(o => o.kind === 'extract' || o.kind === 'goal');
    for (const obj of goalObjects) {
      const rt = resolveRuntimeObject(data, obj);
      const pts = rt.points?.length >= 3 ? rt.points : obj.points;
      const pt = pts?.length >= 3 ? polyInterior(pts) : [0, 0];
      const floorId = rt.floorId ?? obj.floorId ?? floors[0]?.id ?? null;
      const roomId = roomOfPt(pt, floorId);
      const targetY = rt.present ? rt.baseY : (floorElev(floorId) + (Number(obj.baseHeight) || 0));
      goals.push({
        id: `goal:${obj.id}`,
        kind: obj.kind,
        label: obj.name || obj.id,
        required: true,
        order: 0,
        targetId: obj.id,
        requiredState: null,
        requiresRuleIds: [],
        roomId,
        floorId,
        point: pt,
        targetY,
      });
    }

    // Main route terminal point (supports both 2D [x, z] and multi-floor 3D [x, z, elev] route points!)
    const mainRoute = (data?.routes || []).find(r => r.kind === 'main' && Array.isArray(r.points) && r.points.length >= 2);
    if (mainRoute) {
      const ep = mainRoute.points[mainRoute.points.length - 1];
      const endPt = [ep[0], ep[1]];
      let endFloorId = mainRoute.floorId ?? floors[0]?.id ?? null;
      if (ep.length >= 3 && Number.isFinite(Number(ep[2]))) {
        const matchedFloor = floors.find(f => Math.abs((f.elevation ?? 0) - Number(ep[2])) <= 0.6);
        if (matchedFloor) endFloorId = matchedFloor.id;
      }
      let endRoomId = roomOfPt(endPt, endFloorId);
      if (!endRoomId) {
        const anyRoom = rooms.find(r => pointInPolygon(endPt, r.points));
        if (anyRoom) {
          endRoomId = anyRoom.id;
          endFloorId = anyRoom.floorId;
        }
      }
      const coveredByGoalObj = goals.some(g =>
        g.floorId === endFloorId && Array.isArray(g.point) && Math.hypot(g.point[0] - endPt[0], g.point[1] - endPt[1]) <= 3.5
      );
      let endSurfaceHit = null;
      if (!endRoomId && data?.terrain?.surfaces?.length && root.WorkbenchTerrain?.sampleSurfaceAt) {
        const hintY = ep.length >= 3 && Number.isFinite(Number(ep[2])) ? Number(ep[2]) : (floorElev(endFloorId) ?? 0);
        endSurfaceHit = root.WorkbenchTerrain.sampleSurfaceAt(data, endPt[0], endPt[1], hintY, { stepHeight: 3.0, allowDrop: true });
      }
      if (!coveredByGoalObj && (endRoomId || (endSurfaceHit && endSurfaceHit.walkable))) {
        goals.push({
          id: 'goal:main_route_end',
          kind: 'route_end',
          label: mainRoute.name ? `${mainRoute.name} 终点` : '主线终点',
          required: true,
          order: 0,
          targetId: null,
          requiredState: null,
          requiresRuleIds: [],
          roomId: endRoomId || null,
          surfaceId: endSurfaceHit?.surfaceId || null,
          floorId: endFloorId,
          point: endPt,
          targetY: endSurfaceHit?.walkable ? endSurfaceHit.y : (ep.length >= 3 && Number.isFinite(Number(ep[2])) ? Number(ep[2]) : floorElev(endFloorId)),
        });
      }
    }
    if (!goals.length && Array.isArray(data?.storyNodes) && data.storyNodes.length) {
      const lastNode = data.storyNodes[data.storyNodes.length - 1];
      if (Array.isArray(lastNode?.position) && lastNode.position.length >= 2) {
        goals.push({
          id: `goal:${lastNode.id}`,
          kind: 'story_finale',
          label: lastNode.title || lastNode.id,
          required: true,
          order: 0,
          targetId: lastNode.id,
          requiredState: null,
          requiresRuleIds: [],
          roomId: roomOfPt([lastNode.position[0], lastNode.position[1]], null),
          floorId: floors[0]?.id ?? null,
          point: [lastNode.position[0], lastNode.position[1]],
          targetY: Number.isFinite(lastNode.position[2]) ? lastNode.position[2] : 0,
        });
      }
    }
    return goals;
  }

  // === v1.5.3 Independent Shared-Rule Solution Trace Verifier ===
  // Replays a candidate Solution Trace step-by-step using ONLY the shared public runtime rules
  // (resolveRuntimeObject, getObjectCapabilities, analyzeIntraRoomNavigation, evaluateClimbCandidate,
  // simulateJumpArc, checkCratesFitOnPlate). Guarantees solver NEVER claims a clear without valid replay!
  function verifySolutionTrace(data, trace = []) {
    const failures = [];
    if (!data || !Array.isArray(trace) || trace.length === 0) {
      return { ok: false, verifiedSteps: 0, totalSteps: 0, failedStep: null, failures: ['empty-trace'] };
    }
    const pm = normalizePlayerMetrics(data?.meta?.player);
    const jumpMetrics = measureJumpMetrics(pm);
    const floors = data?.floors || [];
    const floorElev = id => (floors.find(f => f.id === id)?.elevation) ?? 0;
    const floorHeight = id => (floors.find(f => f.id === id)?.height) ?? 3.5;
    const rooms = (data?.rooms || []).filter(r => Array.isArray(r.points) && r.points.length >= 3);
    const roomById = new Map(rooms.map(r => [r.id, r]));
    const objects = data?.objects || [];
    const objectById = new Map(objects.map(o => [o.id, o]));
    const doors = data?.doors || [];
    const doorById = new Map(doors.map(d => [d.id, d]));
    const rules = collectTriggerRules(data);

    // Initialize clean runtime simulation state
    const overrides = {};
    const liveCrates = new Map();
    for (const obj of objects) {
      const mv = normalizeMovableObject(obj);
      if (!mv.enabled) continue;
      const rt = resolveRuntimeObject(data, obj, { overrides });
      liveCrates.set(obj.id, {
        id: obj.id,
        cfg: mv,
        x: mv.initialPosition[0],
        z: mv.initialPosition[1],
        baseY: floorElev(rt.floorId ?? obj.floorId) + (mv.initialPosition[2] ?? mv.baseHeight ?? 0),
        floorId: rt.floorId ?? obj.floorId,
        width: mv.width,
        depth: mv.depth,
        height: rt.height > 0 ? rt.height : mv.height,
        weight: mv.weight,
        carried: false,
      });
    }
    const activated = new Set();
    const latched = new Set();
    const toggled = new Set();
    let playerRoom = trace[0]?.roomId || rooms[0]?.id || null;
    let playerPt = Array.isArray(trace[0]?.point) ? [...trace[0].point] : [0, 0];
    let playerPlateId = null;

    const evalPlatePhys = (plateObj, pCfg) => {
      const rt = resolveRuntimeObject(data, plateObj, { overrides, liveCrates });
      if (!rt.present || !rt.points?.length || !rt.box) return false;
      const playerOn = playerPlateId === plateObj.id;
      let crateCount = 0;
      let crateWeight = 0;
      const cratesOn = [];
      for (const [cid, lc] of liveCrates.entries()) {
        const cObj = objectById.get(cid);
        const caps = getObjectCapabilities(data, cObj, { overrides, liveCrates });
        if (!caps.present || !caps.canPressPlate || !caps.rt.box) continue;
        if (Math.abs(caps.rt.baseY - rt.baseY) <= 0.45 &&
            polygonsOverlapOrNear(caps.rt.points, rt.points, 0.10, caps.rt.box, rt.box)) {
          crateCount++;
          crateWeight += caps.weight;
          cratesOn.push({ id: cid, caps, cfg: caps.movableCfg });
        }
      }
      const hostRoom = rooms.find(r => r.floorId === rt.floorId && pointInPolygon(rt.center, r.points));
      if (cratesOn.length >= 2) {
        const fit = checkCratesFitOnPlate({ box: rt.box, points: rt.points, center: rt.center, floorId: rt.floorId, elev: rt.baseY }, cratesOn, hostRoom, data, overrides);
        if (!fit.fits) return false;
      }
      const act = pCfg.activator || 'any';
      if (act === 'player') return playerOn && pCfg.playerWeight >= (pCfg.minWeight || 0);
      if (act === 'crate') return crateCount > 0 && crateWeight >= (pCfg.minWeight || 0);
      return (playerOn || crateCount > 0) && ((playerOn ? pCfg.playerWeight : 0) + crateWeight) >= (pCfg.minWeight || 0);
    };

    const recomputeWorld = () => {
      for (const k of Object.keys(overrides)) delete overrides[k];
      for (const r of rules) {
        if (r.triggerType === 'pressure_plate') {
          const pCfg = normalizePressurePlateConfig(r.triggerConfig);
          for (const fid of r.from || []) {
            const obj = objectById.get(fid);
            if (!obj || obj.kind !== 'pressure-plate') continue;
            const key = `${r.id}:${fid}`;
            if (pCfg.plateMode === 'latch' && evalPlatePhys(obj, pCfg)) latched.add(key);
          }
        }
      }
      for (const r of rules) {
        const checkSrc = fid => {
          const obj = objectById.get(fid);
          if (r.triggerType === 'pressure_plate' && obj?.kind === 'pressure-plate') {
            const pCfg = normalizePressurePlateConfig(r.triggerConfig);
            const key = `${r.id}:${fid}`;
            if (pCfg.plateMode === 'hold') return evalPlatePhys(obj, pCfg);
            if (pCfg.plateMode === 'latch') return latched.has(key) || evalPlatePhys(obj, pCfg);
            return toggled.has(key);
          }
          return activated.has(fid);
        };
        const sat = r.require === 'any' ? r.from.some(checkSrc) : r.from.every(checkSrc);
        if (!sat) continue;
        for (const t of r.to || []) {
          if (t?.id && t?.state) overrides[t.id] = t.state;
        }
      }
    };

    recomputeWorld();
    let verifiedSteps = 0;
    const traceNavCache = new Map();
    const ovSig = () => Object.keys(overrides).sort().map(k => `${k}=${overrides[k]}`).join(',');
    const getTracePlayerGrid = room => {
      const k = `P|${room.id}|${ovSig()}`;
      if (traceNavCache.has(k)) return traceNavCache.get(k);
      const g = analyzeIntraRoomNavigation(data, room, { pm, jumpMetrics, overrides, clearanceRadius: pm.radius + 0.01, allowClimbOver: true });
      traceNavCache.set(k, g);
      return g;
    };
    const getTraceCrateGrid = (room, caps) => {
      const k = `C|${room.id}|${ovSig()}|${caps.halfW.toFixed(3)}x${caps.halfD.toFixed(3)}|${caps.height.toFixed(2)}`;
      if (traceNavCache.has(k)) return traceNavCache.get(k);
      const g = analyzeIntraRoomNavigation(data, room, {
        pm, jumpMetrics, overrides, allowClimbOver: false,
        clearanceRadius: caps.clearanceRadius, crateHalfW: caps.halfW, crateHalfD: caps.halfD, crateHeight: caps.height,
      });
      traceNavCache.set(k, g);
      return g;
    };

    for (let idx = 0; idx < trace.length; idx++) {
      const step = trace[idx];
      if (!step || typeof step !== 'object') continue;
      if (step.type === 'start') {
        playerRoom = step.roomId;
        playerPt = [...step.point];
        verifiedSteps++;
        continue;
      }
      const curRoom = roomById.get(playerRoom);
      if (!curRoom) {
        failures.push(`step[${idx}]: invalid playerRoom '${playerRoom}'`);
        return { ok: false, verifiedSteps, totalSteps: trace.length, failedStep: idx, failures };
      }
      const pGrid = getTracePlayerGrid(curRoom);

      if (step.type === 'traverse_edge') {
        if (step.doorId) {
          const d = doorById.get(step.doorId);
          const dState = overrides[step.doorId] || d?.initial || 'open';
          if (dState === 'closed') {
            failures.push(`step[${idx}]: door '${step.doorId}' is closed`);
            return { ok: false, verifiedSteps, totalSteps: trace.length, failedStep: idx, failures };
          }
        }
        if (step.gateObjId) {
          const gObj = objectById.get(step.gateObjId);
          const gRt = gObj ? resolveRuntimeObject(data, gObj, { overrides }) : null;
          if (gRt && gRt.present && gRt.solid) {
            failures.push(`step[${idx}]: gate '${step.gateObjId}' is still closed/solid`);
            return { ok: false, verifiedSteps, totalSteps: trace.length, failedStep: idx, failures };
          }
        }
        if (step.mode === 'jump') {
          if (!pm.jump.enabled) {
            failures.push(`step[${idx}]: jump is disabled`);
            return { ok: false, verifiedSteps, totalSteps: trace.length, failedStep: idx, failures };
          }
          const toRoom = roomById.get(step.toRoomId);
          const headroom = toRoom ? Math.min(floorHeight(curRoom.floorId), floorHeight(toRoom.floorId)) : 3.5;
          const dy = Number(step.deltaY) || 0;
          const gap = Number(step.gapM) || 0;
          const arc = simulateJumpArc(pm, { sprinting: pm.jump.allowRunJump, holdJump: true, ceilingClearanceM: headroom, useDoubleJump: pm.jump.allowDoubleJump, assumeJumpEnabled: false, targetHeights: [Number(dy.toFixed(2))] });
          const reach = dy <= 0.01 ? arc.flatDistanceM : (arc.reachByDelta[String(Number(dy.toFixed(2)))] ?? 0);
          if (gap > reach + 0.03 || arc.apexM + pm.stepHeight < dy - 0.02) {
            failures.push(`step[${idx}]: jump gap=${gap}m dy=${dy}m exceeds real arc reach=${reach}m`);
            return { ok: false, verifiedSteps, totalSteps: trace.length, failedStep: idx, failures };
          }
        }
        if (Array.isArray(step.fromPt) && !pGrid.pointsConnected(playerPt, step.fromPt).connected) {
          failures.push(`step[${idx}]: player cannot reach edge anchor in '${playerRoom}'`);
          return { ok: false, verifiedSteps, totalSteps: trace.length, failedStep: idx, failures };
        }
        playerRoom = step.toRoomId;
        playerPt = Array.isArray(step.toPt) ? [...step.toPt] : playerPt;
        playerPlateId = null;
        verifiedSteps++;
        continue;
      }

      if (step.type === 'activate_trigger') {
        const tObj = objectById.get(step.targetId);
        if (tObj) {
          const tRt = resolveRuntimeObject(data, tObj, { overrides, liveCrates });
          if (!tRt.present) {
            failures.push(`step[${idx}]: trigger '${step.targetId}' is not present`);
            return { ok: false, verifiedSteps, totalSteps: trace.length, failedStep: idx, failures };
          }
        }
        if (Array.isArray(step.targetPt) && !pGrid.pointsConnected(playerPt, step.targetPt).connected) {
          failures.push(`step[${idx}]: player cannot reach trigger '${step.targetId}' in '${playerRoom}'`);
          return { ok: false, verifiedSteps, totalSteps: trace.length, failedStep: idx, failures };
        }
        activated.add(step.targetId);
        if (Array.isArray(step.nextPlayerPt)) playerPt = [...step.nextPlayerPt];
        recomputeWorld();
        verifiedSteps++;
        continue;
      }

      if (step.type === 'step_plate') {
        const pObj = objectById.get(step.plateId);
        const pRt = pObj ? resolveRuntimeObject(data, pObj, { overrides, liveCrates }) : null;
        if (!pRt || !pRt.present) {
          failures.push(`step[${idx}]: plate '${step.plateId}' is absent`);
          return { ok: false, verifiedSteps, totalSteps: trace.length, failedStep: idx, failures };
        }
        if (Array.isArray(step.targetPt) && !pGrid.pointsConnected(playerPt, step.targetPt).connected) {
          failures.push(`step[${idx}]: player cannot reach plate '${step.plateId}' in '${playerRoom}'`);
          return { ok: false, verifiedSteps, totalSteps: trace.length, failedStep: idx, failures };
        }
        // Check toggle transitions before updating
        const prevPhys = new Map();
        for (const r of rules) {
          if (r.triggerType === 'pressure_plate' && (r.from || []).includes(step.plateId)) {
            prevPhys.set(r.id, evalPlatePhys(pObj, normalizePressurePlateConfig(r.triggerConfig)));
          }
        }
        playerPlateId = step.plateId;
        if (Array.isArray(step.nextPlayerPt)) playerPt = [...step.nextPlayerPt];
        for (const r of rules) {
          if (r.triggerType === 'pressure_plate' && (r.from || []).includes(step.plateId)) {
            const pCfg = normalizePressurePlateConfig(r.triggerConfig);
            const isNow = evalPlatePhys(pObj, pCfg);
            const key = `${r.id}:${step.plateId}`;
            if (pCfg.plateMode === 'toggle' && !prevPhys.get(r.id) && isNow) {
              if (toggled.has(key)) toggled.delete(key); else toggled.add(key);
            }
          }
        }
        recomputeWorld();
        verifiedSteps++;
        continue;
      }

      if (step.type === 'leave_plate') {
        playerPlateId = null;
        recomputeWorld();
        verifiedSteps++;
        continue;
      }

      if (step.type === 'move_crate') {
        const cObj = objectById.get(step.crateId);
        const caps = cObj ? getObjectCapabilities(data, cObj, { overrides, liveCrates }) : null;
        if (!caps || !caps.present || !caps.canMove) {
          failures.push(`step[${idx}]: crate '${step.crateId}' is absent or immovable (canMove=${caps?.canMove})`);
          return { ok: false, verifiedSteps, totalSteps: trace.length, failedStep: idx, failures };
        }
        const lc = liveCrates.get(step.crateId);
        if (!pGrid.pointsConnected(playerPt, [lc.x, lc.z]).connected) {
          failures.push(`step[${idx}]: player cannot reach crate '${step.crateId}' in '${playerRoom}'`);
          return { ok: false, verifiedSteps, totalSteps: trace.length, failedStep: idx, failures };
        }
        // Check same-room crate navigation if destination is in the same room
        if (step.toRoomId === playerRoom && Array.isArray(step.toPt)) {
          const cGrid = getTraceCrateGrid(curRoom, caps);
          if (!cGrid.pointsConnected([lc.x, lc.z], step.toPt).connected) {
            failures.push(`step[${idx}]: crate '${step.crateId}' blocked inside '${playerRoom}'`);
            return { ok: false, verifiedSteps, totalSteps: trace.length, failedStep: idx, failures };
          }
        }
        // Check multi-crate plate capacity if destination is a plate
        if (step.toPlateId) {
          const pObj = objectById.get(step.toPlateId);
          const pRt = pObj ? resolveRuntimeObject(data, pObj, { overrides, liveCrates }) : null;
          if (!pRt || !pRt.present) {
            failures.push(`step[${idx}]: target plate '${step.toPlateId}' absent`);
            return { ok: false, verifiedSteps, totalSteps: trace.length, failedStep: idx, failures };
          }
          const cratesOnTarget = [{ id: step.crateId, caps, cfg: caps.movableCfg }];
          for (const [otherId, olc] of liveCrates.entries()) {
            if (otherId === step.crateId) continue;
            const oc = getObjectCapabilities(data, objectById.get(otherId), { overrides, liveCrates });
            if (oc.present && oc.canPressPlate && oc.rt.box &&
                Math.abs(oc.rt.baseY - pRt.baseY) <= 0.45 &&
                polygonsOverlapOrNear(oc.rt.points, pRt.points, 0.10, oc.rt.box, pRt.box)) {
              cratesOnTarget.push({ id: otherId, caps: oc, cfg: oc.movableCfg });
            }
          }
          const dstRoom = roomById.get(step.toRoomId);
          const fit = checkCratesFitOnPlate({ box: pRt.box, points: pRt.points, center: pRt.center, floorId: pRt.floorId, elev: pRt.baseY }, cratesOnTarget, dstRoom, data, overrides);
          if (!fit.fits) {
            failures.push(`step[${idx}]: crates do not physically fit on plate '${step.toPlateId}' (${fit.reason})`);
            return { ok: false, verifiedSteps, totalSteps: trace.length, failedStep: idx, failures };
          }
        }
        // Apply crate movement
        const dstRoom = roomById.get(step.toRoomId);
        lc.x = step.toPt[0];
        lc.z = step.toPt[1];
        lc.floorId = dstRoom?.floorId ?? lc.floorId;
        lc.baseY = floorElev(lc.floorId);
        playerRoom = step.toRoomId;
        playerPt = [...step.toPt];
        playerPlateId = null;
        recomputeWorld();
        verifiedSteps++;
        continue;
      }

      if (step.type === 'complete_goal') {
        if (step.targetId) {
          const gObj = objectById.get(step.targetId);
          const gRt = gObj ? resolveRuntimeObject(data, gObj, { overrides, liveCrates }) : null;
          if (!gRt || !gRt.present) {
            failures.push(`step[${idx}]: goal object '${step.targetId}' is not present`);
            return { ok: false, verifiedSteps, totalSteps: trace.length, failedStep: idx, failures };
          }
        }
        if (step.roomId && step.roomId !== playerRoom) {
          failures.push(`step[${idx}]: player in '${playerRoom}', expected goal room '${step.roomId}'`);
          return { ok: false, verifiedSteps, totalSteps: trace.length, failedStep: idx, failures };
        }
        if (Array.isArray(step.point) && !pGrid.pointsConnected(playerPt, step.point).connected) {
          failures.push(`step[${idx}]: goal '${step.goalId}' point is disconnected from player in '${playerRoom}'`);
          return { ok: false, verifiedSteps, totalSteps: trace.length, failedStep: idx, failures };
        }
        verifiedSteps++;
        continue;
      }

      failures.push(`step[${idx}]: unknown-step-type '${step.type}'`);
      return { ok: false, verifiedSteps, totalSteps: trace.length, failedStep: idx, failures };
    }

    return {
      ok: failures.length === 0,
      verifiedSteps,
      totalSteps: trace.length,
      failedStep: null,
      failures,
      finalState: { playerRoom, playerPt, overrides: { ...overrides } },
    };
  }

  // === v1.5.3 Unified Capability-, Goal- & Spatial-Region-Aware Dynamic Reachability Analyzer ===
  function analyzeDynamicReachability(data, opts = {}) {
    if (data?.terrain?.surfaces?.length && root.WorkbenchSpatial?.analyzeUnifiedTerrainReachability) {
      return root.WorkbenchSpatial.analyzeUnifiedTerrainReachability(data, opts);
    }
    const startTime = Date.now();
    const maxStates = Number.isFinite(opts.maxStates) ? Math.max(50, opts.maxStates) : 1600;
    const rawRoomCount = Array.isArray(data?.rooms) ? data.rooms.length : 0;
    const maxTimeMs = Number.isFinite(opts.maxTimeMs) ? Math.max(20, opts.maxTimeMs) : (rawRoomCount > 30 ? 1500 : 650);
    const pm = normalizePlayerMetrics(data?.meta?.player);
    const jumpMetrics = measureJumpMetrics(pm);
    const maxJumpGap = jumpMetrics.effectiveGapMaxM;
    const maxJumpUp = jumpMetrics.actualApexM + pm.stepHeight;
    const floors = data?.floors || [];
    const floorMap = new Map(floors.map(f => [f.id, f]));
    const floorElev = id => (floorMap.get(id)?.elevation) ?? 0;
    const floorHeight = id => (floorMap.get(id)?.height) ?? 3.5;
    const rooms = (data?.rooms || []).filter(r => Array.isArray(r.points) && r.points.length >= 3);
    const roomById = new Map(rooms.map(r => [r.id, r]));
    const objects = data?.objects || [];
    const objectById = new Map(objects.map(o => [o.id, o]));
    const doors = data?.doors || [];
    const doorById = new Map(doors.map(d => [d.id, d]));
    const stairs = data?.stairs || [];
    const rules = collectTriggerRules(data);

    const boxesTouch = (A, B, tol = 0.65) =>
      Math.min(A.maxX, B.maxX) >= Math.max(A.minX, B.minX) - tol &&
      Math.min(A.maxZ, B.maxZ) >= Math.max(A.minZ, B.minZ) - tol;

    const boxesGap = (A, B) => {
      const dx = Math.max(0, Math.max(A.minX - B.maxX, B.minX - A.maxX));
      const dz = Math.max(0, Math.max(A.minZ - B.maxZ, B.minZ - A.maxZ));
      return Math.hypot(dx, dz);
    };

    const boxesGapXY = (A, B) => ({
      dx: Math.max(0, Math.max(A.minX - B.maxX, B.minX - A.maxX)),
      dz: Math.max(0, Math.max(A.minZ - B.maxZ, B.minZ - A.maxZ)),
    });

    const isVoidChasm = r => !!(
      r && r.kind === 'atrium' && r.wallHeight === 0 && floorElev(r.floorId) < 0 &&
      !(data?.routes || []).some(rt => rt.floorId === r.floorId) &&
      !(data?.enemies || []).some(e => e.roomId === r.id)
    );

    const roomBoxes = new Map(rooms.map(r => [r.id, boxOf(r.points)]));
    const roomMinSpan = new Map(rooms.map(r => {
      const b = roomBoxes.get(r.id);
      return [r.id, Math.min(b.maxX - b.minX, b.maxZ - b.minZ)];
    }));

    const interiorPointOfPoly = pts => {
      if (!Array.isArray(pts) || pts.length < 3) return [0, 0];
      const b = boxOf(pts);
      const mid = [(b.minX + b.maxX) * 0.5, (b.minZ + b.maxZ) * 0.5];
      if (pointInPolygon(mid, pts)) return mid;
      // Concave / L-shaped polygon: find deepest interior point along edge inward normals
      let bestPt = pts[0], bestR = -1;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], c = pts[(i + 1) % pts.length];
        const mx = (a[0] + c[0]) * 0.5, mz = (a[1] + c[1]) * 0.5;
        const cp = closestPointOnPolygonEdge([mx, mz], pts);
        for (const d of [0.25, 0.5, 1.0]) {
          const cand = [mx + cp.nx * d, mz + cp.nz * d];
          if (pointInPolygon(cand, pts)) {
            const r = polygonEdgeDistance(cand, pts);
            if (r > bestR) { bestR = r; bestPt = cand; }
          }
        }
      }
      return bestPt;
    };

    const roomCenters = new Map(rooms.map(r => [r.id, interiorPointOfPoly(r.points)]));
    const pairBoundaryPts = (rA, rB) => {
      const cA = roomCenters.get(rA?.id) || [0, 0];
      const cB = roomCenters.get(rB?.id) || [0, 0];
      if (!rA?.points || !rB?.points) return [cA, cB];
      const eA = closestPointOnPolygonEdge(cB, rA.points);
      const eB = closestPointOnPolygonEdge(cA, rB.points);
      const ptA = pointInPolygon([eA.x + eA.nx * 0.45, eA.z + eA.nz * 0.45], rA.points)
        ? [eA.x + eA.nx * 0.45, eA.z + eA.nz * 0.45] : cA;
      const ptB = pointInPolygon([eB.x + eB.nx * 0.45, eB.z + eB.nz * 0.45], rB.points)
        ? [eB.x + eB.nx * 0.45, eB.z + eB.nz * 0.45] : cB;
      return [ptA, ptB];
    };

    const entityPoint = fid => {
      if (roomById.has(fid)) return roomCenters.get(fid);
      const obj = objectById.get(fid);
      if (obj) {
        const rt = resolveRuntimeObject(data, obj);
        if (rt.points?.length >= 3) return interiorPointOfPoly(rt.points);
      }
      const en = (data?.enemies || []).find(e => e.id === fid);
      if (en && Array.isArray(en.center)) return [en.center[0], en.center[1]];
      return [0, 0];
    };

    const entityRoomId = fid => {
      if (roomById.has(fid)) return fid;
      const obj = objectById.get(fid);
      if (obj) {
        const rt = resolveRuntimeObject(data, obj);
        if (rt.points?.length >= 3) {
          const pt = interiorPointOfPoly(rt.points);
          return rooms.find(r => r.floorId === (rt.floorId ?? obj.floorId) && pointInPolygon(pt, r.points))?.id || null;
        }
      }
      const en = (data?.enemies || []).find(e => e.id === fid);
      return en?.roomId || null;
    };

    // Identify start room, start 2D point & goal/extract rooms
    const mainRoute = (data?.routes || []).find(r => r.kind === 'main' && r.points?.length);
    let startRoomId = rooms[0]?.id || null;
    let startPt = startRoomId ? roomCenters.get(startRoomId) : [0, 0];
    const goalRoomIds = new Set();
    if (mainRoute) {
      const sp = mainRoute.points[0];
      const ep = mainRoute.points[mainRoute.points.length - 1];
      const matchS = rooms.find(r => (!mainRoute.floorId || r.floorId === mainRoute.floorId) && pointInPolygon([sp[0], sp[1]], r.points));
      if (matchS) {
        startRoomId = matchS.id;
        startPt = [sp[0], sp[1]];
      }
      const matchE = rooms.find(r => (!mainRoute.floorId || r.floorId === mainRoute.floorId) && pointInPolygon([ep[0], ep[1]], r.points));
      if (matchE) goalRoomIds.add(matchE.id);
    }
    for (const o of objects) {
      if (o.kind === 'extract' || o.kind === 'goal') {
        const rmId = entityRoomId(o.id);
        if (rmId) goalRoomIds.add(rmId);
      }
    }

    // Collect movable crates using Unified Object Capability Resolver (100% consistent with 3D Runtime!)
    const movableCrates = objects
      .map(o => ({ obj: o, caps: getObjectCapabilities(data, o) }))
      .filter(x => x.caps.isMovable)
      .sort((a, b) => a.obj.id.localeCompare(b.obj.id))
      .map((x, idx) => {
        const rt = x.caps.rt;
        const cfg = x.caps.movableCfg;
        const ob = rt.box || (x.obj.points?.length ? boxOf(x.obj.points) : { minX: 0, maxX: 1, minZ: 0, maxZ: 1 });
        const initX = Array.isArray(x.caps.initialPosition) ? x.caps.initialPosition[0] : (ob.minX + ob.maxX) * 0.5;
        const initZ = Array.isArray(x.caps.initialPosition) ? x.caps.initialPosition[1] : (ob.minZ + ob.maxZ) * 0.5;
        const rm = rooms.find(r => r.floorId === (rt.floorId ?? x.obj.floorId) && pointInPolygon([initX, initZ], r.points));
        return {
          obj: x.obj,
          cfg,
          caps: x.caps,
          rt,
          index: idx,
          id: x.obj.id,
          minDim: x.caps.minDim,
          clearanceRadius: x.caps.clearanceRadius,
          canMove: x.caps.canMove,
          initPt: [initX, initZ],
          homeRoomId: rm?.id || null,
          box: ob,
          points: rt.points || boxToPolygonPoints(ob),
        };
      });

    // Collect pressure plates (using authoritative runtime polygon geometry!)
    const plateMap = new Map();
    const plateRules = rules.filter(r => r.triggerType === 'pressure_plate');
    const plateRuleCfg = new Map(plateRules.map(r => [r, normalizePressurePlateConfig(r.triggerConfig)]));
    const isPlateEntity = (fid, rule) => {
      const o = objectById.get(fid);
      if (o) {
        if (o.kind === 'pressure-plate') return true;
        if (o.kind === 'interaction' || o.kind === 'power-source') return false;
      }
      return rule?.triggerType === 'pressure_plate';
    };
    for (const r of plateRules) {
      for (const fid of r.from || []) {
        if (!isPlateEntity(fid, r)) continue;
        if (!plateMap.has(fid)) {
          const obj = objectById.get(fid);
          const rt = obj ? resolveRuntimeObject(data, obj) : null;
          const pts = rt?.points?.length >= 3 ? rt.points : (obj?.points?.length >= 3 ? obj.points : null);
          const ob = rt?.box || (pts ? boxOf(pts) : null);
          const elev = rt ? rt.baseY : 0;
          plateMap.set(fid, {
            id: fid,
            obj,
            roomId: entityRoomId(fid),
            floorId: rt?.floorId ?? obj?.floorId ?? null,
            elev,
            box: ob,
            points: pts,
            center: pts ? interiorPointOfPoly(pts) : [0, 0],
            hostPlatformId: null, // populated below if plate sits atop an elevated platform!
          });
        }
      }
    }
    const plates = [...plateMap.values()];

    // Helper: can ONE crate physically contact two plates simultaneously?
    const crateCanBridgePlates = (crate, p1, p2) => {
      if (p1.id === p2.id) return true;
      if (!p1.box || !p2.box) return false;
      if (p1.floorId !== p2.floorId || Math.abs(p1.elev - p2.elev) > 0.45) return false;
      const { dx, dz } = boxesGapXY(p1.box, p2.box);
      const w = crate.cfg.width, d = crate.cfg.depth;
      return (dx <= w + 0.18 && dz <= d + 0.18) || (dx <= d + 0.18 && dz <= w + 0.18);
    };
    const playerCanBridgePlates = (p1, p2) => {
      if (p1.id === p2.id) return true;
      if (!p1.box || !p2.box) return false;
      if (p1.floorId !== p2.floorId || Math.abs(p1.elev - p2.elev) > 0.45) return false;
      const { dx, dz } = boxesGapXY(p1.box, p2.box);
      return Math.hypot(dx, dz) <= pm.radius * 1.2 + 0.15;
    };

    // Identify elevated solid walkable platforms & host platform for switches/plates sitting atop them
    const elevatedPlatforms = [];
    for (const obj of objects) {
      if (!obj.points || obj.points.length < 3) continue;
      if (['floor-finish', 'floor-inlay', 'combat-space', 'trigger-zone', 'pressure-plate', 'roof', 'loot', 'interaction', 'extract'].includes(obj.kind)) continue;
      if (normalizeMovableObject(obj).enabled) continue;
      const rt = resolveRuntimeObject(data, obj);
      if (!rt.present || !rt.points || rt.points.length < 3 || !rt.box) continue;
      const ob = rt.box;
      const pInterior = interiorPointOfPoly(rt.points);
      const cx = pInterior[0], cz = pInterior[1];
      const hostRoom = rooms.find(r => r.floorId === (rt.floorId ?? obj.floorId) && pointInPolygon([cx, cz], r.points));
      const hostFloorElev = rt.floorElev;
      const baseY = rt.baseY;
      const topY = rt.topY;
      const deltaFromFloor = Number((topY - hostFloorElev).toFixed(3));
      if (deltaFromFloor < 0.35 && obj.kind !== 'platform' && obj.kind !== 'ledge') continue;
      // Evaluate direct climb from actual polygon edges (handles L-shapes & concave platforms!)
      let directEval = null;
      let approachPt = null;
      const canEverDirectClimb = pm.climb.enabled && rt.isStandable && deltaFromFloor <= pm.climb.maxHeight + 0.01 && deltaFromFloor >= pm.climb.minHeight - 0.01;
      for (let ei = 0; ei < rt.points.length; ei++) {
        const a = rt.points[ei], b = rt.points[(ei + 1) % rt.points.length];
        const mx = (a[0] + b[0]) * 0.5, mz = (a[1] + b[1]) * 0.5;
        const cp = closestPointOnPolygonEdge([mx, mz], rt.points);
        const ax = mx - cp.nx * (pm.radius + 0.15), az = mz - cp.nz * (pm.radius + 0.15);
        if (hostRoom && !pointInPolygon([ax, az], hostRoom.points)) continue;
        const ev = evaluateClimbCandidate(data, { x: ax, z: az, footY: hostFloorElev }, obj, { pm });
        if (!directEval || (ev.ok && !directEval.ok)) {
          directEval = ev;
          approachPt = [ax, az];
        }
        if (directEval.ok || !canEverDirectClimb) break;
      }
      if (!directEval) {
        const ax = ob.minX - pm.radius - 0.15;
        directEval = evaluateClimbCandidate(data, { x: ax, z: cz, footY: hostFloorElev }, obj, { pm });
        approachPt = [ax, cz];
      }
      const directReachable = deltaFromFloor <= pm.stepHeight ||
        directEval.ok ||
        (pm.jump.enabled && deltaFromFloor <= maxJumpUp && (directEval.headroomM === null || directEval.headroomM >= pm.height));
      // Compute valid stepping-stone boxes for crate-assisted climb (ONLY for crates that CAN actually move!)
      const validSpotBoxes = [];
      const compatibleCrateIds = new Set();
      if (!directReachable && rt.isStandable && pm.climb.enabled && pm.climb.allowChained) {
        for (const c of movableCrates) {
          if (!c.caps.canMove || !c.cfg.climbable || !c.cfg.walkable) continue;
          const step1 = c.cfg.height;
          const step2 = topY - (hostFloorElev + step1);
          if (step1 < pm.climb.minHeight || step1 > pm.climb.maxHeight || step2 < 0 || step2 > pm.climb.maxHeight) continue;
          const sideSpots = [
            { box: { minX: cx - c.cfg.width / 2, maxX: cx + c.cfg.width / 2, minZ: ob.minZ - c.cfg.depth - 0.05, maxZ: ob.minZ - 0.05 }, px: cx, pz: ob.minZ - c.cfg.depth - pm.radius, cx2: cx, cz2: ob.minZ - c.cfg.depth / 2 },
            { box: { minX: cx - c.cfg.width / 2, maxX: cx + c.cfg.width / 2, minZ: ob.maxZ + 0.05, maxZ: ob.maxZ + c.cfg.depth + 0.05 }, px: cx, pz: ob.maxZ + c.cfg.depth + pm.radius, cx2: cx, cz2: ob.maxZ + c.cfg.depth / 2 },
            { box: { minX: ob.minX - c.cfg.width - 0.05, maxX: ob.minX - 0.05, minZ: cz - c.cfg.depth / 2, maxZ: cz + c.cfg.depth / 2 }, px: ob.minX - c.cfg.width - pm.radius, pz: cz, cx2: ob.minX - c.cfg.width / 2, cz2: cz },
            { box: { minX: ob.maxX + 0.05, maxX: ob.maxX + c.cfg.width + 0.05, minZ: cz - c.cfg.depth / 2, maxZ: cz + c.cfg.depth / 2 }, px: ob.maxX + c.cfg.width + pm.radius, pz: cz, cx2: ob.maxX + c.cfg.width / 2, cz2: cz },
          ];
          for (const sp of sideSpots) {
            if (hostRoom && !pointInPolygon([sp.cx2, sp.cz2], hostRoom.points)) continue;
            const crateEval = evaluateClimbCandidate(data, { x: sp.px, z: sp.pz, footY: hostFloorElev }, c.obj, { pm, fastReject: true, overrideBaseY: hostFloorElev, overrideBox: sp.box });
            if (!crateEval.ok) continue;
            const platFromCrate = evaluateClimbCandidate(data, { x: sp.cx2, z: sp.cz2, footY: hostFloorElev + step1 }, obj, { pm, fastReject: true });
            if (platFromCrate.ok) {
              compatibleCrateIds.add(c.id);
              validSpotBoxes.push({ box: sp.box, center: [sp.cx2, sp.cz2], floorId: rt.floorId ?? obj.floorId, elev: hostFloorElev });
            }
          }
        }
      }
      elevatedPlatforms.push({
        id: obj.id, obj, points: rt.points, box: ob, cx, cz, approachPt, hostRoom, hostRoomId: hostRoom?.id || null,
        hostFloorElev, baseY, topY, deltaFromFloor, directEval, directReachable,
        validSpotBoxes, compatibleCrateIds,
      });
    }
    const platformById = new Map(elevatedPlatforms.map(p => [p.id, p]));

    // Map switches & elevated plates to their host platform using EXACT polygon containment!
    const entityHostPlatform = new Map();
    for (const obj of objects) {
      const rt = resolveRuntimeObject(data, obj);
      if (!rt.present || !rt.points?.length) continue;
      const [cx, cz] = interiorPointOfPoly(rt.points);
      const oElev = rt.baseY;
      for (const plat of elevatedPlatforms) {
        if (plat.id === obj.id || (plat.obj.floorId !== (rt.floorId ?? obj.floorId))) continue;
        if (Math.abs(oElev - plat.topY) <= 0.45 && pointInPolygon([cx, cz], plat.points)) {
          entityHostPlatform.set(obj.id, plat.id);
          if (plateMap.has(obj.id)) plateMap.get(obj.id).hostPlatformId = plat.id;
          break;
        }
      }
    }

    // Build stepSites (sites where a crate can be parked as a climbing stepping stone!)
    const stepSites = new Map(); // siteId -> { id, roomId, validSpotBoxes, center, compatibleCrateIds, targetKind, targetId }
    for (const plat of elevatedPlatforms) {
      if (!plat.directReachable && plat.compatibleCrateIds.size > 0 && plat.hostRoomId) {
        const hasMountedEntity = [...entityHostPlatform.values()].includes(plat.id);
        if (hasMountedEntity) {
          const sp0 = plat.validSpotBoxes[0];
          const center = sp0?.center || (sp0?.box ? [(sp0.box.minX + sp0.box.maxX) * 0.5, (sp0.box.minZ + sp0.box.maxZ) * 0.5] : [plat.cx, plat.cz]);
          stepSites.set(`obj:${plat.id}`, {
            id: `obj:${plat.id}`,
            roomId: plat.hostRoomId,
            validSpotBoxes: plat.validSpotBoxes,
            center,
            compatibleCrateIds: plat.compatibleCrateIds,
            targetKind: 'platform',
            targetId: plat.id,
          });
        }
      }
    }

    // Helper: does parking a crate at stepSite ALSO physically press plate p?
    const stepSiteOverlapsPlate = (siteId, plate) => {
      const site = stepSites.get(siteId);
      if (!site || !plate.box || !site.validSpotBoxes.length) return false;
      return site.validSpotBoxes.some(sp =>
        sp.floorId === plate.floorId &&
        Math.abs(sp.elev - plate.elev) <= 0.45 &&
        sp.box.maxX >= plate.box.minX - 0.10 && sp.box.minX <= plate.box.maxX + 0.10 &&
        sp.box.maxZ >= plate.box.minZ - 0.10 && sp.box.minZ <= plate.box.maxZ + 0.10
      );
    };

    // Build room edges & physical validation (including explicit connections[] & potential jump-only edges)
    const edges = [];
    const potentialJumpEdges = [];
    const outOfMetricsLinks = [];
    const crateTransportIssues = [];
    const dynamicTargetIds = new Set();
    for (const r of rules) {
      for (const t of r.to || []) if (t?.id) dynamicTargetIds.add(t.id);
    }

    // 1) Door-mediated room edges
    for (const d of doors) {
      if (!Array.isArray(d.points) || d.points.length < 2) continue;
      const mid = [(d.points[0][0] + d.points[1][0]) / 2, (d.points[0][1] + d.points[1][1]) / 2];
      const dx = d.points[1][0] - d.points[0][0], dz = d.points[1][1] - d.points[0][1];
      const len = Math.hypot(dx, dz) || 1;
      const doorWidth = Number.isFinite(Number(d.width)) && Number(d.width) > 0 ? Number(d.width) : len;
      const nx = -dz / len, nz = dx / len;
      const pA = [mid[0] + nx * 0.45, mid[1] + nz * 0.45];
      const pB = [mid[0] - nx * 0.45, mid[1] - nz * 0.45];
      const rA = rooms.find(r => r.floorId === d.floorId && pointInPolygon(pA, r.points));
      const rB = rooms.find(r => r.floorId === d.floorId && pointInPolygon(pB, r.points));
      if (rA && rB && rA.id !== rB.id) {
        const isDynamic = d.initial === 'closed' || dynamicTargetIds.has(d.id);
        const mode = d.initial === 'closed' ? 'mechanism_unlock' : 'walk';
        const doorAxis = Math.abs(dz) >= Math.abs(dx) ? 'z' : 'x';
        edges.push({ from: rA.id, to: rB.id, mode, doorId: d.id, doorWidth, doorAxis, isDynamicDoor: isDynamic, fromPt: pA, toPt: pB });
        edges.push({ from: rB.id, to: rA.id, mode, doorId: d.id, doorWidth, doorAxis, isDynamicDoor: isDynamic, fromPt: pB, toPt: pA });
      }
    }

    // Helper: verify jump arc reach across horizontal gap & elevation dy using UNIFIED airControl motion rule!
    const canJumpAcross = (gapM, dyM, headroomM) => {
      if (!pm.jump.enabled) return { ok: false, reason: 'jump-disabled' };
      if (headroomM < pm.height - 0.02) return { ok: false, reason: `insufficient-headroom:${headroomM.toFixed(2)}m<${pm.height}m` };
      if (dyM > maxJumpUp + 0.02) return { ok: false, reason: `deltaY ${dyM.toFixed(2)}m > measured jump apex+step ${maxJumpUp.toFixed(2)}m` };
      const arc = simulateJumpArc(pm, {
        sprinting: pm.jump.allowRunJump,
        holdJump: true,
        ceilingClearanceM: headroomM,
        useDoubleJump: pm.jump.allowDoubleJump,
        assumeJumpEnabled: false,
        targetHeights: [Number(dyM.toFixed(2))],
      });
      const reachAtDy = arc.reachByDelta[String(Number(dyM.toFixed(2)))];
      const maxGapAtDy = dyM <= 0.01 ? arc.flatDistanceM : (reachAtDy !== null && reachAtDy !== undefined ? reachAtDy : 0);
      if (arc.apexM + pm.stepHeight < dyM - 0.02) {
        return { ok: false, reason: `jump-apex-short: ceiling-adjusted apex ${arc.apexM.toFixed(2)}m + step ${pm.stepHeight}m < +${dyM.toFixed(2)}m` };
      }
      if (gapM > maxGapAtDy + 0.02) {
        return { ok: false, reason: `jump-arc-short: gap ${gapM.toFixed(2)}m at ${dyM >= 0 ? '+' : ''}${dyM.toFixed(2)}m exceeds real airControl reach ${maxGapAtDy.toFixed(2)}m` };
      }
      return { ok: true, reachM: maxGapAtDy, apexM: arc.apexM };
    };

    // Precompute authoritative room edges, open doors, floor openings, and roof objects for vertical boundary checks.
    // Reuses resolveRoomEdges, openingCuts, collectFloorOpenings, resolveRuntimeObject, and player metrics (pm) —
    // zero separate hardcoded barrier-height thresholds.
    const resolvedEdgesByRoom = new Map(rooms.map(r => [r.id, resolveRoomEdges(r, floorHeight(r.floorId))]));
    const floorOpeningsMap = collectFloorOpenings(data);
    const openDoorsByFloor = new Map();
    for (const d of doors) {
      if (!Array.isArray(d.points) || d.points.length < 2) continue;
      if (d.initial === 'closed') continue;
      if (!openDoorsByFloor.has(d.floorId)) openDoorsByFloor.set(d.floorId, []);
      openDoorsByFloor.get(d.floorId).push(d);
    }
    const roofObjects = objects.filter(obj => obj.kind === 'roof' && Array.isArray(obj.points) && obj.points.length >= 3);
    const roofCanOpenStatefully = rfObj => {
      if (!Array.isArray(rfObj?.states) || !rfObj.states.length) return false;
      const hasOpenState = rfObj.states.some(s => s && (s.present === false || s.solid === false));
      return hasOpenState && dynamicTargetIds.has(rfObj.id);
    };
    const nearestEdgeForPt = (room, pt) => {
      const rEdges = resolvedEdgesByRoom.get(room.id) || [];
      let best = null, bestD = Infinity;
      for (const edge of rEdges) {
        const d = segmentDistance(pt, edge.a, edge.b);
        if (d < bestD) { bestD = d; best = edge; }
      }
      return best;
    };
    const edgeCutByOpenDoorAt = (room, edge, pt) => {
      if (!edge || !pt) return false;
      const fDoors = openDoorsByFloor.get(room.floorId);
      if (!fDoors || !fDoors.length) return false;
      const { length, cuts } = openingCuts(edge.a, edge.b, fDoors);
      if (!cuts.length || length < 1e-6) return false;
      const ux = (edge.b[0] - edge.a[0]) / length, uz = (edge.b[1] - edge.a[1]) / length;
      const t = (pt[0] - edge.a[0]) * ux + (pt[1] - edge.a[1]) * uz;
      return cuts.some(([s, e]) => t >= s - 0.35 && t <= e + 0.35);
    };
    // Matches workbench-3d.js collectWalkBlockers (run.height > 0.4) and player stepHeight.
    const edgeBlocksWalk = (room, edge, pt) => {
      if (!edge || edge.type === 'open') return false;
      if (!(edge.height > Math.max(0.4, pm.stepHeight))) return false;
      if (edgeCutByOpenDoorAt(room, edge, pt)) return false;
      return true;
    };
    const resolveVerticalCrossingPts = (src, dst, fallbackSrc, fallbackDst) => {
      const cSrc = roomCenters.get(src.id) || fallbackSrc;
      const cDst = roomCenters.get(dst.id) || fallbackDst;
      // When an upper balcony/mezzanine overlaps a larger lower atrium/hall, sample off its open drop edge into dst.
      if (pointInPolygon(cSrc, dst.points)) {
        const openEdges = (resolvedEdgesByRoom.get(src.id) || []).filter(e => e.type === 'open' || !edgeBlocksWalk(src, e, [(e.a[0] + e.b[0]) * 0.5, (e.a[1] + e.b[1]) * 0.5]));
        if (openEdges.length) {
          let bestPair = null, bestScore = Infinity;
          for (const e of openEdges) {
            const mid = [(e.a[0] + e.b[0]) * 0.5, (e.a[1] + e.b[1]) * 0.5];
            const len = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]) || 1;
            const nx = -(e.b[1] - e.a[1]) / len, nz = (e.b[0] - e.a[0]) / len;
            const pPlus = [mid[0] + nx * 0.45, mid[1] + nz * 0.45];
            const pMinus = [mid[0] - nx * 0.45, mid[1] - nz * 0.45];
            const insideSrc = pointInPolygon(pPlus, src.points) ? pPlus : (pointInPolygon(pMinus, src.points) ? pMinus : cSrc);
            const outsideSrc = insideSrc === pPlus ? pMinus : pPlus;
            if (pointInPolygon(outsideSrc, dst.points) && !pointInPolygon(outsideSrc, src.points)) {
              const d = Math.hypot(outsideSrc[0] - cDst[0], outsideSrc[1] - cDst[1]);
              if (d < bestScore) { bestScore = d; bestPair = [insideSrc, outsideSrc]; }
            }
          }
          if (bestPair) return bestPair;
        }
      }
      return [fallbackSrc, fallbackDst];
    };
    // Evaluates vertical boundary & overhead enclosure using authoritative architecture, floor openings,
    // runtime roof states, and player metrics. Returns { blocked, gateObjId }.
    const checkVerticalBoundary = (src, dst, dY, pSrc, pDst) => {
      const srcEdge = nearestEdgeForPt(src, pSrc);
      if (edgeBlocksWalk(src, srcEdge, pSrc)) return { blocked: true, gateObjId: null };

      const dstEdge = nearestEdgeForPt(dst, pDst);
      const dstElev = floorElev(dst.floorId);
      const srcElev = floorElev(src.floorId);

      // Stepping or climbing UP into dst is blocked if dst's boundary edge has a barrier (wall/low_wall/railing).
      if (dY > 0) {
        if (edgeBlocksWalk(dst, dstEdge, pDst)) return { blocked: true, gateObjId: null };
        return { blocked: false, gateObjId: null };
      }

      if (dY < -0.2) {
        const [px, pz] = pDst;
        // 1) Upper-floor room slabs covering landing point pDst (respecting stair/ladder floor openings).
        for (const other of rooms) {
          if (other.id === dst.id || other.id === src.id) continue;
          const oElev = floorElev(other.floorId);
          if (!(oElev > dstElev + 0.1 && oElev <= srcElev + 0.5)) continue;
          const ob = roomBoxes.get(other.id);
          if (px < ob.minX || px > ob.maxX || pz < ob.minZ || pz > ob.maxZ) continue;
          if (!pointInPolygon(pDst, other.points)) continue;
          const fOpenings = floorOpeningsMap.get(other.floorId);
          if (fOpenings && fOpenings.some(op => op.points?.length >= 3 && pointInPolygon(pDst, op.points))) continue;
          return { blocked: true, gateObjId: null };
        }

        // 2) Roof objects evaluated via resolveRuntimeObject (honours stateful/dynamic roofs!).
        let dynamicRoofGateId = null;
        for (const rf of roofObjects) {
          const rt = resolveRuntimeObject(data, rf);
          if (!rt.present || rt.solid === false || !rt.points?.length) continue;
          const rfElev = Number.isFinite(rt.baseY) ? rt.baseY : floorElev(rt.floorId ?? rf.floorId);
          if (!(rfElev > dstElev + 0.1 && rfElev <= srcElev + 0.6)) continue;
          if (rt.box && (px < rt.box.minX || px > rt.box.maxX || pz < rt.box.minZ || pz > rt.box.maxZ)) continue;
          if (!pointInPolygon(pDst, rt.points)) continue;
          if (roofCanOpenStatefully(rf)) {
            if (!dynamicRoofGateId) dynamicRoofGateId = rf.id;
            continue;
          }
          return { blocked: true, gateObjId: null };
        }

        // 3) Destination perimeter wall physical clearance (derived from pm.height & pm.stepHeight, no magic numbers).
        const nonOverlapping = !pointInPolygon(pDst, src.points) && !pointInPolygon(pSrc, dst.points);
        if (nonOverlapping && edgeBlocksWalk(dst, dstEdge, pDst)) {
          const dstWallTopY = dstElev + dstEdge.height;
          // Only a lower-floor wall rising ABOVE srcElev + pm.stepHeight protrudes into the upper player's path.
          if (dstWallTopY > srcElev + pm.stepHeight) {
            return { blocked: true, gateObjId: null };
          }
          // When dst is statically covered (not opened via a dynamic skylight roof), entering sideways requires pm.height vertical clearance.
          if (!dynamicRoofGateId && dst.roofCoverage === 'covered') {
            const dstCeilH = archNum(dst.ceilingHeight) && dst.ceilingHeight > 0 ? dst.ceilingHeight : floorHeight(dst.floorId);
            const dstCeilY = dstElev + dstCeilH;
            if (dstCeilY <= srcElev + 0.6 && (dstCeilY - dstWallTopY) < pm.height) {
              return { blocked: true, gateObjId: null };
            }
          }
        }

        return { blocked: false, gateObjId: dynamicRoofGateId };
      }
      return { blocked: false, gateObjId: null };
    };

    // 2) Open-air / openEdge / elevation-step / jump / climb / crate-assisted climb / one-way drop between rooms
    for (let i = 0; i < rooms.length; i++) {
      for (let j = i + 1; j < rooms.length; j++) {
        const a = rooms[i], b = rooms[j];
        const A = roomBoxes.get(a.id), B = roomBoxes.get(b.id);
        const gap = boxesGap(A, B);
        const ya = floorElev(a.floorId), yb = floorElev(b.floorId);
        const dy = yb - ya;
        const [ptA, ptB] = pairBoundaryPts(a, b);
        if (a.floorId === b.floorId) {
          const alreadyDoor = edges.some(e => e.from === a.id && e.to === b.id);
          const aOpenList = roomOpenEdgeList(a), bOpenList = roomOpenEdgeList(b);
          const bothOpen = (roomIsWallless(a) || aOpenList.length > 0) && (roomIsWallless(b) || bOpenList.length > 0);
          if (!alreadyDoor && gap <= 0.15 && (roomIsWallless(a) || roomIsWallless(b) || (aOpenList.length && bOpenList.length))) {
            // Check if a stateful blocking gate object stands directly across the shared boundary
            const midBox = {
              minX: Math.max(A.minX, B.minX) - 0.4, maxX: Math.min(A.maxX, B.maxX) + 0.4,
              minZ: Math.max(A.minZ, B.minZ) - 0.4, maxZ: Math.min(A.maxZ, B.maxZ) + 0.4,
            };
            const gateObj = objects.find(o => o.kind === 'gate' && Array.isArray(o.states) && o.points?.length >= 3 && o.floorId === a.floorId && boxesTouch(boxOf(o.points), midBox, 0.25));
            const needsGate = gateObj ? gateObj.id : null;
            edges.push({ from: a.id, to: b.id, mode: needsGate ? 'mechanism_unlock' : 'walk', gateObjId: needsGate, fromPt: ptA, toPt: ptB });
            edges.push({ from: b.id, to: a.id, mode: needsGate ? 'mechanism_unlock' : 'walk', gateObjId: needsGate, fromPt: ptB, toPt: ptA });
          } else if (!alreadyDoor && gap > 0.15 && gap <= 8.0 && bothOpen) {
            const bridge = objects.find(o => o.walkable && o.points?.length >= 3 && boxesTouch(boxOf(o.points), A, 0.5) && boxesTouch(boxOf(o.points), B, 0.5));
            if (bridge) {
              const initAbsent = Array.isArray(bridge.states) && bridge.states.find(s => s.id === (bridge.initialState ?? bridge.states[0]?.id))?.present === false;
              edges.push({ from: a.id, to: b.id, mode: initAbsent ? 'mechanism_unlock' : 'walk', bridgeObjId: initAbsent ? bridge.id : null, fromPt: ptA, toPt: ptB });
              edges.push({ from: b.id, to: a.id, mode: initAbsent ? 'mechanism_unlock' : 'walk', bridgeObjId: initAbsent ? bridge.id : null, fromPt: ptB, toPt: ptA });
            } else {
              const jCheck = canJumpAcross(gap, 0, Math.min(floorHeight(a.floorId), floorHeight(b.floorId)));
              if (jCheck.ok) {
                edges.push({ from: a.id, to: b.id, mode: 'jump', gapM: Number(gap.toFixed(2)), fromPt: ptA, toPt: ptB });
                edges.push({ from: b.id, to: a.id, mode: 'jump', gapM: Number(gap.toFixed(2)), fromPt: ptB, toPt: ptA });
              } else {
                if (!pm.jump.enabled && gap <= (jumpMetrics.previewWhenEnabled?.effectiveGapMaxM || 0)) {
                  potentialJumpEdges.push({ from: a.id, to: b.id, gapM: Number(gap.toFixed(2)), requiredCapability: 'jump' });
                  potentialJumpEdges.push({ from: b.id, to: a.id, gapM: Number(gap.toFixed(2)), requiredCapability: 'jump' });
                }
                if (aOpenList.length && bOpenList.length) {
                  outOfMetricsLinks.push({ from: a.id, to: b.id, mode: 'jump', gapM: Number(gap.toFixed(2)), reason: jCheck.reason });
                }
              }
            }
          }
        } else if (gap <= 1.2) {
          const openDrop = roomIsWallless(a) || roomIsWallless(b) || roomOpenEdgeList(a).length || roomOpenEdgeList(b).length;
          if (openDrop) {
            const explicitConnPairs = new Set((Array.isArray(data?.connections) ? data.connections : []).filter(c => c?.from && c?.to).map(c => `${c.from}->${c.to}`));
            const evalVerticalDir = (src, dst, dY, rawSrc, rawDst) => {
              if (explicitConnPairs.has(`${src.id}->${dst.id}`)) return;
              const [pSrc, pDst] = resolveVerticalCrossingPts(src, dst, rawSrc, rawDst);
              const vCheck = checkVerticalBoundary(src, dst, dY, pSrc, pDst);
              if (vCheck.blocked) return;
              const dstHeadroom = floorHeight(dst.floorId);
              if (dY > 0 && dY <= pm.stepHeight) {
                edges.push({ from: src.id, to: dst.id, mode: 'auto_step', deltaY: dY, fromPt: pSrc, toPt: pDst });
              } else if (dY > pm.stepHeight && pm.climb.enabled && dY <= pm.climb.maxHeight && gap <= pm.climb.detectDistance + pm.radius + 0.35 && dstHeadroom >= pm.climb.headroom) {
                edges.push({ from: src.id, to: dst.id, mode: 'climb', deltaY: dY, fromPt: pSrc, toPt: pDst });
              } else if (dY > pm.stepHeight && pm.climb.enabled && pm.climb.allowChained && dstHeadroom >= pm.climb.headroom) {
                // Check crate-assisted climb between open-edge rooms (ONLY crates that can actually move!)
                const compat = new Set();
                for (const c of movableCrates) {
                  if (c.caps.canMove && c.cfg.climbable && c.cfg.walkable &&
                      c.cfg.height >= pm.climb.minHeight && c.cfg.height <= pm.climb.maxHeight &&
                      dY - c.cfg.height >= 0 && dY - c.cfg.height <= pm.climb.maxHeight) {
                    compat.add(c.id);
                  }
                }
                if (compat.size > 0) {
                  const siteId = `edge:${src.id}->${dst.id}`;
                  const sBox = roomBoxes.get(src.id);
                  const dBox = roomBoxes.get(dst.id);
                  const edgeSpot = {
                    minX: Math.max(sBox.minX, dBox.minX - 1.1), maxX: Math.min(sBox.maxX, dBox.maxX + 1.1),
                    minZ: Math.max(sBox.minZ, dBox.minZ - 1.1), maxZ: Math.min(sBox.maxZ, dBox.maxZ + 1.1),
                  };
                  stepSites.set(siteId, {
                    id: siteId, roomId: src.id, center: pSrc,
                    validSpotBoxes: [{ box: edgeSpot, center: pSrc, floorId: src.floorId, elev: floorElev(src.floorId) }],
                    compatibleCrateIds: compat, targetKind: 'edge', targetId: dst.id,
                  });
                  edges.push({ from: src.id, to: dst.id, mode: 'crate_assisted_climb', deltaY: dY, needsStepSite: siteId, fromPt: pSrc, toPt: pDst });
                }
              } else if (dY < -0.2) {
                edges.push({
                  from: src.id,
                  to: dst.id,
                  mode: 'one_way_drop',
                  deltaY: dY,
                  ...(vCheck.gateObjId ? { gateObjId: vCheck.gateObjId } : {}),
                  fromPt: pSrc,
                  toPt: pDst,
                });
              }
            };
            evalVerticalDir(a, b, dy, ptA, ptB);
            evalVerticalDir(b, a, -dy, ptB, ptA);
          }
        }
      }
    }

    // 3) Stairs (with width & exact mouth anchor points for player/crate intra-room navigation!)
    const roomsByFloor = new Map();
    for (const r of rooms) {
      if (!roomsByFloor.has(r.floorId)) roomsByFloor.set(r.floorId, []);
      roomsByFloor.get(r.floorId).push(r);
    }
    const snapStairAnchor = (room, candPt, fallbackMid) => {
      if (candPt && pointInPolygon(candPt, room.points)) return candPt;
      if (fallbackMid && pointInPolygon(fallbackMid, room.points)) return fallbackMid;
      const e = closestPointOnPolygonEdge(candPt || fallbackMid || roomCenters.get(room.id), room.points);
      const nudged = [e.x + e.nx * 0.45, e.z + e.nz * 0.45];
      return pointInPolygon(nudged, room.points) ? nudged : (roomCenters.get(room.id) || [0, 0]);
    };
    for (const st of stairs) {
      if (!st.points || st.points.length < 3) continue;
      const sb = boxOf(st.points);
      const stairWidth = Math.min(sb.maxX - sb.minX, sb.maxZ - sb.minZ);
      const mid = [(sb.minX + sb.maxX) / 2, (sb.minZ + sb.maxZ) / 2];
      const ramp = resolveStairRamp(st, roomsByFloor, floorElev);
      const rFrom = rooms.find(r => r.floorId === st.fromFloorId && (pointInPolygon(mid, r.points) || boxesTouch(roomBoxes.get(r.id), sb, 0.8)));
      const rTo = rooms.find(r => r.floorId === st.toFloorId && (pointInPolygon(mid, r.points) || boxesTouch(roomBoxes.get(r.id), sb, 0.8)));
      if (rFrom && rTo && rFrom.id !== rTo.id) {
        const candFrom = ramp ? (rFrom.floorId === ramp.lowFloorId ? ramp.lowMouth : ramp.highMouth) : mid;
        const candTo = ramp ? (rTo.floorId === ramp.lowFloorId ? ramp.lowMouth : ramp.highMouth) : mid;
        const ptFrom = snapStairAnchor(rFrom, candFrom, mid);
        const ptTo = snapStairAnchor(rTo, candTo, mid);
        const stairAxis = ramp ? ramp.axis : ((sb.maxX - sb.minX) >= (sb.maxZ - sb.minZ) ? 'x' : 'z');
        edges.push({ from: rFrom.id, to: rTo.id, mode: 'stairs', stairId: st.id, stairWidth, stairAxis, fromPt: ptFrom, toPt: ptTo });
        edges.push({ from: rTo.id, to: rFrom.id, mode: 'stairs', stairId: st.id, stairWidth, stairAxis, fromPt: ptTo, toPt: ptFrom });
      }
    }

    // 3b) Cross-floor vertical ladders (player climbable; crates cannot climb ladders)
    for (const obj of objects) {
      if (obj.kind !== 'ladder') continue;
      const lad = resolveLadderGeometry(data, obj);
      if (!lad || !lad.isCrossFloor || !lad.climbable) continue;
      const lb = lad.openingBox || boxOf(obj.points);
      const rLow = rooms.find(r => r.floorId === lad.lowFloorId && (pointInPolygon(lad.bottomExit, r.points) || boxesTouch(roomBoxes.get(r.id), lb, 1.0)));
      const rHigh = rooms.find(r => r.floorId === lad.upperFloorId && (pointInPolygon(lad.topExit, r.points) || boxesTouch(roomBoxes.get(r.id), lb, 1.0)));
      if (rLow && rHigh && rLow.id !== rHigh.id) {
        const ptLow = snapStairAnchor(rLow, lad.bottomExit, [lad.cx, lad.cz]);
        const ptHigh = snapStairAnchor(rHigh, lad.topExit, [lad.cx, lad.cz]);
        edges.push({ from: rLow.id, to: rHigh.id, mode: 'ladder', ladderId: obj.id, fromPt: ptLow, toPt: ptHigh });
        edges.push({ from: rHigh.id, to: rLow.id, mode: 'ladder', ladderId: obj.id, fromPt: ptHigh, toPt: ptLow });
      }
    }

    // 4) Teleports from events/links (gated on rule satisfaction!)
    for (const rule of rules) {
      for (const act of rule.actions || []) {
        if (act.type === 'teleport_player' && act.toRoomId) {
          for (const fid of rule.from) {
            const srcRoomId = entityRoomId(fid);
            if (srcRoomId && srcRoomId !== act.toRoomId) {
              edges.push({
                from: srcRoomId, to: act.toRoomId, mode: 'teleport', ruleId: rule.id, requiresRule: rule,
                fromPt: entityPoint(fid), toPt: roomCenters.get(act.toRoomId) || [0, 0],
              });
            }
          }
        }
      }
    }

    // 5) Explicit capability connections (Case G: STRICT physical & capability validation — NEVER trust enabled alone!)
    for (const conn of Array.isArray(data?.connections) ? data.connections : []) {
      if (!conn || !conn.from || !conn.to) continue;
      const mode = conn.mode || 'walk';
      const rA = roomById.get(conn.from);
      const rB = roomById.get(conn.to);
      const [ptA, ptB] = rA && rB ? pairBoundaryPts(rA, rB) : [roomCenters.get(conn.from) || [0, 0], roomCenters.get(conn.to) || [0, 0]];
      const gap = Number.isFinite(Number(conn.distance))
        ? Number(conn.distance)
        : (rA && rB ? boxesGap(roomBoxes.get(rA.id), roomBoxes.get(rB.id)) : 0);
      const dy = Number.isFinite(Number(conn.deltaY))
        ? Number(conn.deltaY)
        : (rA && rB ? floorElev(rB.floorId) - floorElev(rA.floorId) : 0);
      const headroom = Number.isFinite(Number(conn.headroom))
        ? Number(conn.headroom)
        : (rB ? floorHeight(rB.floorId) : 3.5);
      const ledgeDepth = Number.isFinite(Number(conn.ledgeDepth))
        ? Number(conn.ledgeDepth)
        : (rB ? roomMinSpan.get(rB.id) : 2.0);
      const needsDoor = conn.needsDoor && doorById.has(conn.needsDoor) ? conn.needsDoor : null;

      if (mode === 'jump') {
        const jCheck = canJumpAcross(gap, dy, headroom);
        if (!jCheck.ok) {
          outOfMetricsLinks.push({ from: conn.from, to: conn.to, mode, gapM: Number(gap.toFixed(2)), deltaY: Number(dy.toFixed(2)), headroomM: Number(headroom.toFixed(2)), reason: jCheck.reason });
          if (!pm.jump.enabled) {
            // Check whether jump WOULD succeed if enabled (using exact airControl arc!)
            const simEnabledPm = normalizePlayerMetrics({ ...(data?.meta?.player || {}), jump: { ...(data?.meta?.player?.jump || {}), enabled: true } });
            const simArc = simulateJumpArc(simEnabledPm, {
              sprinting: simEnabledPm.jump.allowRunJump,
              holdJump: true,
              ceilingClearanceM: headroom,
              useDoubleJump: simEnabledPm.jump.allowDoubleJump,
              assumeJumpEnabled: true,
              targetHeights: [Number(dy.toFixed(2))],
            });
            const simReach = dy <= 0.01 ? simArc.flatDistanceM : (simArc.reachByDelta[String(Number(dy.toFixed(2)))] ?? 0);
            if (gap <= simReach + 0.02 && dy <= simArc.apexM + simEnabledPm.stepHeight + 0.02 && headroom >= simEnabledPm.height - 0.02) {
              potentialJumpEdges.push({ from: conn.from, to: conn.to, gapM: Number(gap.toFixed(2)), deltaY: Number(dy.toFixed(2)), requiredCapability: 'jump' });
            }
          }
          continue;
        }
        edges.push({ from: conn.from, to: conn.to, mode: 'jump', gapM: Number(gap.toFixed(2)), deltaY: Number(dy.toFixed(2)), doorId: needsDoor, isDynamicDoor: Boolean(needsDoor), oneWay: conn.oneWay === true, note: conn.note || null, fromPt: ptA, toPt: ptB });
        if (!conn.oneWay && canJumpAcross(gap, -dy, rA ? floorHeight(rA.floorId) : 3.5).ok) {
          edges.push({ from: conn.to, to: conn.from, mode: 'jump', gapM: Number(gap.toFixed(2)), deltaY: Number((-dy).toFixed(2)), doorId: needsDoor, isDynamicDoor: Boolean(needsDoor), note: conn.note || null, fromPt: ptB, toPt: ptA });
        }
        continue;
      }

      if (mode === 'climb') {
        const cReasons = [];
        if (!pm.climb.enabled) cReasons.push('climb-disabled');
        if (dy < pm.climb.minHeight - 0.05) cReasons.push(`too-low:${dy.toFixed(2)}m<${pm.climb.minHeight}m`);
        if (dy > pm.climb.maxHeight + 0.02) cReasons.push(`too-high:${dy.toFixed(2)}m>${pm.climb.maxHeight}m`);
        if (gap > pm.climb.detectDistance + pm.radius + 0.25) cReasons.push(`too-far:${gap.toFixed(2)}m>${(pm.climb.detectDistance + pm.radius).toFixed(2)}m`);
        if (headroom < pm.climb.headroom - 0.05) cReasons.push(`insufficient-headroom:${headroom.toFixed(2)}m<${pm.climb.headroom}m`);
        if (ledgeDepth < pm.climb.minLedgeDepth - 0.05) cReasons.push(`ledge-too-narrow:${ledgeDepth.toFixed(2)}m<${pm.climb.minLedgeDepth}m`);
        if (cReasons.length > 0) {
          outOfMetricsLinks.push({ from: conn.from, to: conn.to, mode, gapM: Number(gap.toFixed(2)), deltaY: Number(dy.toFixed(2)), headroomM: Number(headroom.toFixed(2)), reason: cReasons.join('; ') });
          continue;
        }
        edges.push({ from: conn.from, to: conn.to, mode: 'climb', deltaY: Number(dy.toFixed(2)), doorId: needsDoor, isDynamicDoor: Boolean(needsDoor), oneWay: conn.oneWay === true, note: conn.note || null, fromPt: ptA, toPt: ptB });
        if (!conn.oneWay) {
          edges.push({ from: conn.to, to: conn.from, mode: dy > pm.climb.maxHeight ? 'one_way_drop' : 'walk', deltaY: Number((-dy).toFixed(2)), doorId: needsDoor, isDynamicDoor: Boolean(needsDoor), note: conn.note || null, fromPt: ptB, toPt: ptA });
        }
        continue;
      }

      if (mode === 'crate_assisted_climb') {
        const cReasons = [];
        if (!pm.climb.enabled) cReasons.push('climb-disabled');
        if (!pm.climb.allowChained) cReasons.push('chained-climb-disabled');
        if (headroom < pm.climb.headroom - 0.05) cReasons.push(`insufficient-headroom:${headroom.toFixed(2)}m<${pm.climb.headroom}m`);
        const compat = new Set();
        for (const c of movableCrates) {
          if (c.caps.canMove && c.cfg.climbable && c.cfg.walkable &&
              c.cfg.height >= pm.climb.minHeight && c.cfg.height <= pm.climb.maxHeight &&
              dy - c.cfg.height >= 0 && dy - c.cfg.height <= pm.climb.maxHeight) {
            compat.add(c.id);
          }
        }
        if (compat.size === 0) cReasons.push(`no-crate-bridges-deltaY:${dy.toFixed(2)}m`);
        if (cReasons.length > 0) {
          outOfMetricsLinks.push({ from: conn.from, to: conn.to, mode, deltaY: Number(dy.toFixed(2)), reason: cReasons.join('; ') });
          continue;
        }
        const siteId = `conn:${conn.from}->${conn.to}`;
        const spotBoxes = [];
        const spotCenter = Array.isArray(conn.spotPoint) && conn.spotPoint.length >= 2 ? [conn.spotPoint[0], conn.spotPoint[1]] : ptA;
        if (conn.spotPoint && Array.isArray(conn.spotPoint) && rA) {
          spotBoxes.push({
            box: { minX: conn.spotPoint[0] - 0.5, maxX: conn.spotPoint[0] + 0.5, minZ: conn.spotPoint[1] - 0.5, maxZ: conn.spotPoint[1] + 0.5 },
            center: spotCenter, floorId: rA.floorId, elev: floorElev(rA.floorId),
          });
        }
        stepSites.set(siteId, { id: siteId, roomId: conn.from, center: spotCenter, validSpotBoxes: spotBoxes, compatibleCrateIds: compat, targetKind: 'connection', targetId: conn.to });
        edges.push({ from: conn.from, to: conn.to, mode: 'crate_assisted_climb', deltaY: Number(dy.toFixed(2)), needsStepSite: siteId, doorId: needsDoor, isDynamicDoor: Boolean(needsDoor), oneWay: conn.oneWay === true, note: conn.note || null, fromPt: spotCenter, toPt: ptB });
        if (!conn.oneWay) edges.push({ from: conn.to, to: conn.from, mode: 'one_way_drop', deltaY: Number((-dy).toFixed(2)), doorId: needsDoor, isDynamicDoor: Boolean(needsDoor), fromPt: ptB, toPt: ptA });
        continue;
      }

      edges.push({ from: conn.from, to: conn.to, mode, deltaY: Number(dy.toFixed(2)), doorId: needsDoor, isDynamicDoor: Boolean(needsDoor), oneWay: conn.oneWay === true, note: conn.note || null, fromPt: ptA, toPt: ptB });
      if (!conn.oneWay) edges.push({ from: conn.to, to: conn.from, mode, deltaY: Number((-dy).toFixed(2)), doorId: needsDoor, isDynamicDoor: Boolean(needsDoor), note: conn.note || null, fromPt: ptB, toPt: ptA });
    }

    // 5b) Memoized Intra-Room Spatial Navigation Grids (P0-C: distinct player vs crate clearance & climb-over!)
    const navGridCache = new Map();
    const uncertainIntraRoomPaths = [];
    const seenUncertainKeys = new Set();
    const recordUncertainPath = (roomId, actor, detail) => {
      const k = `${roomId}:${actor}:${detail}`;
      if (seenUncertainKeys.has(k)) return;
      seenUncertainKeys.add(k);
      uncertainIntraRoomPaths.push({ roomId, actor, reason: detail });
    };
    const doorsByFloor = new Map();
    for (const d of doors) {
      const fid = d.floorId || '';
      if (!doorsByFloor.has(fid)) doorsByFloor.set(fid, []);
      doorsByFloor.get(fid).push(d);
    }
    const statefulObjsInRoom = new Map();
    for (const r of rooms) {
      const rBox = roomBoxes.get(r.id);
      const sIds = objects
        .filter(o => Array.isArray(o.states) && o.states.length > 0 && o.points?.length >= 3 && o.floorId === r.floorId && boxesTouch(boxOf(o.points), rBox, 0.5))
        .map(o => o.id)
        .sort();
      statefulObjsInRoom.set(r.id, sIds);
    }
    const openGatesKeyForRoom = (roomId, openGates) => {
      const sIds = statefulObjsInRoom.get(roomId) || [];
      if (!sIds.length || !openGates || !openGates.size) return '';
      return sIds.filter(id => openGates.has(id)).join(',');
    };
    const getPlayerGrid = (roomId, openGates) => {
      const gk = openGatesKeyForRoom(roomId, openGates);
      const key = `P|${roomId}|${gk}`;
      if (navGridCache.has(key)) return navGridCache.get(key);
      const r = roomById.get(roomId);
      const grid = analyzeIntraRoomNavigation(data, r, {
        pm, jumpMetrics, maxJumpUp,
        clearanceRadius: pm.radius + 0.01,
        relaxedDelta: 0.08,
        allowClimbOver: true,
        openGates,
        doorsOnFloor: doorsByFloor.get(r?.floorId || '') || [],
      });
      navGridCache.set(key, grid);
      return grid;
    };
    const getCrateGrid = (roomId, openGates, crate) => {
      const gk = openGatesKeyForRoom(roomId, openGates);
      const cr = crate.clearanceRadius;
      const hw = crate.caps.halfW || crate.cfg.width * 0.5;
      const hd = crate.caps.halfD || crate.cfg.depth * 0.5;
      const ch = crate.cfg.height;
      const key = `C|${roomId}|${gk}|${hw.toFixed(3)}x${hd.toFixed(3)}|${ch.toFixed(2)}`;
      if (navGridCache.has(key)) return navGridCache.get(key);
      const r = roomById.get(roomId);
      const grid = analyzeIntraRoomNavigation(data, r, {
        pm, jumpMetrics, maxJumpUp,
        clearanceRadius: cr,
        crateHalfW: hw,
        crateHalfD: hd,
        relaxedDelta: 0.085,
        allowClimbOver: false,
        crateHeight: ch,
        openGates,
        doorsOnFloor: doorsByFloor.get(r?.floorId || '') || [],
      });
      navGridCache.set(key, grid);
      return grid;
    };

    // 6) Walk-only reachability baseline (intra-room spatial-region aware, no mechanisms/jump/climb/crates)
    const walkReachable = new Set();
    if (startRoomId) {
      const initOpenGates = new Set();
      for (const o of objects) {
        if (Array.isArray(o.states) && o.states.length) {
          const initSt = o.states.find(s => s.id === (o.initialState ?? o.states[0].id)) || o.states[0];
          if (initSt.present === false || initSt.solid === false) initOpenGates.add(o.id);
        }
      }
      const startReg = getPlayerGrid(startRoomId, initOpenGates).regionIdOf(startPt);
      const walkVisited = new Set([`${startRoomId}#${startReg}`]);
      const q = [{ roomId: startRoomId, pt: startPt }];
      walkReachable.add(startRoomId);
      while (q.length) {
        const cur = q.shift();
        const pg = getPlayerGrid(cur.roomId, initOpenGates);
        for (const e of edges) {
          if (e.from !== cur.roomId) continue;
          if (e.doorId && doorById.get(e.doorId)?.initial === 'closed') continue;
          if (e.gateObjId || e.bridgeObjId || e.needsStepSite || e.requiresRule) continue;
          if (e.mode !== 'walk' && e.mode !== 'stairs' && e.mode !== 'ladder' && e.mode !== 'auto_step') continue;
          const fromPt = e.fromPt || roomCenters.get(cur.roomId);
          if (!pg.pointsConnected(cur.pt, fromPt).connected) continue;
          const dstPt = e.toPt || roomCenters.get(e.to);
          const dstReg = getPlayerGrid(e.to, initOpenGates).regionIdOf(dstPt);
          const k = `${e.to}#${dstReg}`;
          if (!walkVisited.has(k)) {
            walkVisited.add(k);
            walkReachable.add(e.to);
            q.push({ roomId: e.to, pt: dstPt });
          }
        }
      }
    }

    // 7) Concrete Resource-Aware State-Space Evaluation & Priority BFS
    // Track ONLY relevant crates in the state vector (crates that can press a plate or act as a stepSite)
    const activeCrates = movableCrates.filter(c =>
      (plates.length > 0 && c.cfg.activatesPressurePlate) ||
      (stepSites.size > 0 && c.cfg.climbable && c.cfg.walkable)
    );
    const activePlateList = plates;
    const activeStepSites = [...stepSites.values()];

    // Extract explicit / derived gameplay completion goals (P0-2 Goal Validator!)
    const levelGoals = extractLevelGoals(data).map(g => ({
      ...g,
      hostPlatformId: g.targetId ? (entityHostPlatform.get(g.targetId) || null) : null,
    }));
    const requiredGoals = levelGoals.filter(g => g.required);
    const hasStatefulCrates = activeCrates.some(c => c.caps.isStateful);
    const getCrateCapsInState = (c, openObj) => {
      if (!c.caps.isStateful) return c.caps;
      return getObjectCapabilities(data, c.obj, { overrides: openObj?.overrides || {} });
    };

    const plateFitCache = new Map();
    const checkPlateFitCached = (plate, crateList, overridesObj) => {
      if (!crateList || crateList.length <= 1) return { fits: true, uncertain: false, mode: 'single', reason: null };
      const k = `${plate.id}|${crateList.map(c => c.id).sort().join(',')}`;
      if (plateFitCache.has(k)) return plateFitCache.get(k);
      const res = checkCratesFitOnPlate(plate, crateList, roomById.get(plate.roomId), data, overridesObj || {});
      plateFitCache.set(k, res);
      return res;
    };

    // Check whether a specific crate can physically press a plate given current crateLocs, stateful presence & plate packing!
    const evaluatePlatePhysicalInState = (plate, ruleCfgOrNorm, stateObj, overridesPre = null) => {
      const pCfg = ruleCfgOrNorm && typeof ruleCfgOrNorm.plateMode === 'string' && typeof ruleCfgOrNorm.playerWeight === 'number'
        ? ruleCfgOrNorm
        : normalizePressurePlateConfig(ruleCfgOrNorm);
      let playerOn = false;
      if (stateObj.playerPlateId) {
        const pHeld = plateMap.get(stateObj.playerPlateId);
        if (pHeld && playerCanBridgePlates(pHeld, plate)) playerOn = true;
      }
      let crateCount = 0;
      let crateWeight = 0;
      const touchingCrates = [];
      for (let i = 0; i < activeCrates.length; i++) {
        const c = activeCrates[i];
        const cCaps = c.caps.isStateful
          ? getObjectCapabilities(data, c.obj, { overrides: overridesPre || {} })
          : c.caps;
        if (!cCaps.present || !cCaps.canPressPlate) continue;
        const loc = stateObj.crateLocs[i];
        let touches = false;
        if (loc.startsWith('plate:')) {
          const placedPlate = plateMap.get(loc.slice(6));
          if (placedPlate && crateCanBridgePlates(c, placedPlate, plate)) touches = true;
        } else if (loc.startsWith('step:')) {
          if (stepSiteOverlapsPlate(loc.slice(5), plate)) touches = true;
        }
        if (touches) {
          crateCount++;
          crateWeight += cCaps.weight;
          touchingCrates.push({ id: c.id, caps: cCaps, cfg: cCaps.movableCfg });
        }
      }
      if (touchingCrates.length >= 2) {
        const fit = checkPlateFitCached(plate, touchingCrates, overridesPre);
        if (!fit.fits) return false;
      }
      const act = pCfg.activator || 'any';
      let validActors = false;
      let effWeight = 0;
      if (act === 'player') {
        validActors = playerOn;
        effWeight = playerOn ? pCfg.playerWeight : 0;
      } else if (act === 'crate') {
        validActors = crateCount > 0;
        effWeight = crateWeight;
      } else if (act === 'weight') {
        validActors = playerOn || crateCount > 0;
        effWeight = (playerOn ? pCfg.playerWeight : 0) + crateWeight;
      } else {
        validActors = playerOn || crateCount > 0;
        effWeight = (playerOn ? pCfg.playerWeight : 0) + crateWeight;
      }
      return validActors && effWeight >= (pCfg.minWeight || 0);
    };

    const isRuleSatisfiedInState = (rule, stateObj, overridesPre = null) => {
      const checkSrc = fid => {
        if (rule.triggerType === 'pressure_plate' && isPlateEntity(fid, rule)) {
          const plate = plateMap.get(fid);
          if (!plate) return false;
          const pCfg = plateRuleCfg.get(rule) || normalizePressurePlateConfig(rule.triggerConfig);
          const key = `${rule.id}:${fid}`;
          if (pCfg.plateMode === 'hold') return evaluatePlatePhysicalInState(plate, pCfg, stateObj, overridesPre);
          if (pCfg.plateMode === 'latch') return stateObj.latched.has(key) || evaluatePlatePhysicalInState(plate, pCfg, stateObj, overridesPre);
          return stateObj.toggled.has(key);
        }
        return stateObj.activated.has(fid);
      };
      return rule.require === 'any' ? rule.from.some(checkSrc) : rule.from.every(checkSrc);
    };

    // Declaratively compute which doors/gates/bridges/stateful objects are active in stateObj (memoized on stateObj._open!)
    const computeOpenTargets = stateObj => {
      if (stateObj && stateObj._open) return stateObj._open;
      const openDoors = new Set();
      const openGates = new Set();
      const extendedBridges = new Set();
      const satisfiedRules = new Set();
      const overrides = {};

      // Initial defaults
      for (const d of doors) if (d.initial !== 'closed') openDoors.add(d.id);
      for (const o of objects) {
        if (Array.isArray(o.states) && o.states.length) {
          const initSt = o.states.find(s => s.id === (o.initialState ?? o.states[0].id)) || o.states[0];
          if (initSt.present === false || initSt.solid === false) openGates.add(o.id);
          if (o.walkable && initSt.present !== false) extendedBridges.add(o.id);
        }
      }
      // Fixed-point 2-pass evaluation (handles rule A spawning a stateful crate/object that satisfies rule B!)
      const passes = hasStatefulCrates ? 2 : 1;
      for (let pass = 0; pass < passes; pass++) {
        for (const r of rules) {
          if (!isRuleSatisfiedInState(r, stateObj, overrides)) continue;
          satisfiedRules.add(r.id);
          for (const t of r.to || []) {
            if (!t?.id) continue;
            if (t.state) overrides[t.id] = t.state;
            if (doorById.has(t.id)) {
              if (t.state === 'open') openDoors.add(t.id);
              else if (t.state === 'closed') openDoors.delete(t.id);
            } else if (objectById.has(t.id)) {
              const obj = objectById.get(t.id);
              const stObj = Array.isArray(obj.states) ? obj.states.find(s => s.id === t.state) : null;
              if (Array.isArray(obj.states) && obj.states.length) {
                if (t.state === 'open' || stObj?.present === false || stObj?.solid === false) openGates.add(t.id);
                else if (obj.kind === 'gate' || stObj?.solid === true || stObj?.present === true) openGates.delete(t.id);
              }
              if (obj.walkable) {
                if (t.state === 'extended' || t.state === 'open' || stObj?.present !== false) extendedBridges.add(t.id);
                else extendedBridges.delete(t.id);
              }
            }
          }
        }
      }
      const res = { openDoors, openGates, extendedBridges, satisfiedRules, overrides };
      if (stateObj) stateObj._open = res;
      return res;
    };

    const isEdgePassableForPlayer = (e, stateObj, open) => {
      if (e.doorId && !open.openDoors.has(e.doorId)) return false;
      if (e.gateObjId && !open.openGates.has(e.gateObjId)) return false;
      if (e.bridgeObjId && !open.extendedBridges.has(e.bridgeObjId)) return false;
      if (e.requiresRule && !open.satisfiedRules.has(e.requiresRule.id)) return false;
      if (e.needsStepSite) {
        const hasCrate = stateObj.crateLocs.some((loc, idx) => loc === `step:${e.needsStepSite}` && getCrateCapsInState(activeCrates[idx], open).present);
        if (!hasCrate) return false;
      }
      return true;
    };

    const canCrateTraverseEdge = (crate, e, open, recordIssues = false) => {
      const cCaps = getCrateCapsInState(crate, open);
      if (!cCaps.present || !cCaps.canMove) return false;
      if (e.doorId && !open.openDoors.has(e.doorId)) return false;
      if (e.gateObjId && !open.openGates.has(e.gateObjId)) return false;
      if (e.bridgeObjId && !open.extendedBridges.has(e.bridgeObjId)) return false;
      if (e.mode === 'climb' || e.mode === 'jump' || e.mode === 'crate_assisted_climb' || e.mode === 'teleport') return false;
      if (e.mode === 'ladder') {
        if (recordIssues) crateTransportIssues.push({ crateId: crate.id, via: e.ladderId, reason: 'crate-cannot-use-ladder' });
        return false;
      }
      if (e.mode === 'stairs') {
        if (!cCaps.canCarry) {
          if (recordIssues) crateTransportIssues.push({ crateId: crate.id, via: e.stairId, reason: 'push-only-crate-cannot-use-stairs' });
          return false;
        }
        const crateSpanStair = e.stairAxis === 'x' ? cCaps.depth : (e.stairAxis === 'z' ? cCaps.width : cCaps.minDim);
        if (Number.isFinite(e.stairWidth) && e.stairWidth < crateSpanStair + 0.08) {
          if (recordIssues) crateTransportIssues.push({ crateId: crate.id, via: e.stairId, reason: `stair-too-narrow:${e.stairWidth.toFixed(2)}m<${(crateSpanStair + 0.08).toFixed(2)}m` });
          return false;
        }
        return true;
      }
      if (e.doorId && Number.isFinite(e.doorWidth)) {
        // Directional rectangular crate footprint across doorway (non-rotating axis-aligned crate!)
        const crateSpanDoor = e.doorAxis === 'z' ? cCaps.depth : (e.doorAxis === 'x' ? cCaps.width : cCaps.minDim);
        if (e.doorWidth < crateSpanDoor + 0.12) {
          if (recordIssues) crateTransportIssues.push({ crateId: crate.id, via: e.doorId, reason: `door-too-narrow-for-crate:${e.doorWidth.toFixed(2)}m<${(crateSpanDoor + 0.12).toFixed(2)}m` });
          return false;
        }
      }
      const dstSpan = roomMinSpan.get(e.to);
      if (Number.isFinite(dstSpan) && dstSpan < cCaps.minDim + 0.08) {
        if (recordIssues) crateTransportIssues.push({ crateId: crate.id, via: e.to, reason: `corridor-too-narrow-for-crate:${dstSpan.toFixed(2)}m<${(cCaps.minDim + 0.08).toFixed(2)}m` });
        return false;
      }
      if (e.mode === 'auto_step' && !cCaps.canCarry && (e.deltaY || 0) > Math.max(0.05, Math.min(0.15, pm.stepHeight))) return false;
      return true;
    };

    const crateRoomOfLoc = loc => {
      if (loc.startsWith('room:')) return loc.slice(5);
      if (loc.startsWith('plate:')) return plateMap.get(loc.slice(6))?.roomId || null;
      if (loc.startsWith('step:')) return stepSites.get(loc.slice(5))?.roomId || null;
      return null;
    };

    const canReachPlatformInState = (platId, stateObj) => {
      const plat = platformById.get(platId);
      if (!plat) return true;
      if (plat.directReachable) return true;
      return stateObj.crateLocs.some((loc, idx) => loc === `step:obj:${platId}` && plat.compatibleCrateIds.has(activeCrates[idx].id));
    };

    const platformApproachPoint = (platId, fallbackPt) => {
      const plat = platformById.get(platId);
      if (!plat) return fallbackPt;
      if (plat.directReachable && plat.approachPt) return plat.approachPt;
      const site = stepSites.get(`obj:${platId}`);
      if (site?.center) return site.center;
      return plat.approachPt || fallbackPt;
    };

    // Symmetry- & Region-aware canonical state signature (lazy openGates + O(1) fast path for undivided rooms!)
    const emptyGateSet = new Set();
    const crateTypeKeys = activeCrates.map(c =>
      `${c.cfg.weight}|${c.caps.canPush ? 1 : 0}${c.caps.canCarry ? 1 : 0}${c.cfg.climbable ? 1 : 0}${c.cfg.activatesPressurePlate ? 1 : 0}|${c.minDim.toFixed(2)}`
    );
    const stateSignature = (s, openPre) => {
      let openCache = openPre || null;
      const gatesForRoom = rId => {
        const sIds = statefulObjsInRoom.get(rId);
        if (!sIds || !sIds.length) return emptyGateSet;
        if (!openCache) openCache = computeOpenTargets(s);
        return openCache.openGates;
      };
      const pg = getPlayerGrid(s.playerRoom, gatesForRoom(s.playerRoom));
      const pReg = (pg.trivial || pg.regionCount <= 1) ? 0 : pg.regionIdOf(s.playerPt || roomCenters.get(s.playerRoom));
      // Group identical crates so swapping two identical crates produces the SAME canonical signature!
      const grouped = new Map();
      for (let i = 0; i < activeCrates.length; i++) {
        const tk = crateTypeKeys[i];
        if (!grouped.has(tk)) grouped.set(tk, []);
        let locKey = s.crateLocs[i];
        if (locKey.startsWith('room:')) {
          const cRoom = locKey.slice(5);
          const cg = getCrateGrid(cRoom, gatesForRoom(cRoom), activeCrates[i]);
          const cReg = (cg.trivial || cg.regionCount <= 1) ? 0 : cg.regionIdOf(s.cratePts?.[i] || activeCrates[i].initPt);
          locKey = `${locKey}#${cReg}`;
        }
        grouped.get(tk).push(locKey);
      }
      const cratePart = [...grouped.entries()].sort((a, b) => a[0].localeCompare(b[0]))
        .map(([tk, locs]) => `${tk}=${locs.sort().join(',')}`).join(';');
      return `${s.playerRoom}#${pReg}|${s.playerPlateId || ''}|${cratePart}|L:${[...s.latched].sort().join(',')}|T:${[...s.toggled].sort().join(',')}|A:${[...s.activated].sort().join(',')}`;
    };

    // Non-plate trigger sources (switches, enter_zone, kill, clear_room, capture_point)
    const nonPlateSources = new Map(); // fid -> { id, roomId, pt, hostPlatformId }
    for (const r of rules) {
      for (const fid of r.from || []) {
        if (r.triggerType === 'pressure_plate' && isPlateEntity(fid, r)) continue;
        if (!nonPlateSources.has(fid)) {
          nonPlateSources.set(fid, {
            id: fid,
            roomId: entityRoomId(fid),
            pt: entityPoint(fid),
            hostPlatformId: entityHostPlatform.get(fid) || null,
          });
        }
      }
    }

    const reachedRooms = new Map(); // roomId -> { mode, via, sampleState }
    const reachedRegionsByRoom = new Map(); // roomId -> Set<regId>
    const reachedEntityIds = new Set();
    const reachedInteractionIds = new Set();
    const completedGoals = new Map(); // goalId -> { goal, state, trace }
    const reachedStepSites = new Set();
    let statesExplored = 0;
    let budgetExceeded = false;
    const seenIssues = new Set();

    const reconstructTrace = (endState, goalObj = null) => {
      const chain = [];
      let ptr = endState;
      let guard = 0;
      while (ptr && guard++ < 512) {
        if (ptr.action) chain.push(ptr.action);
        ptr = ptr.parent || null;
      }
      chain.reverse();
      if (goalObj) {
        chain.push({
          type: 'complete_goal',
          goalId: goalObj.id,
          kind: goalObj.kind,
          targetId: goalObj.targetId || null,
          roomId: goalObj.roomId,
          floorId: goalObj.floorId,
          point: goalObj.point ? [...goalObj.point] : null,
          targetY: goalObj.targetY,
        });
      }
      return chain;
    };

    const evaluateGoalsAndRegions = (cur, openPre = null) => {
      const open = openPre || computeOpenTargets(cur);
      const curPlayerPt = cur.playerPt || roomCenters.get(cur.playerRoom) || [0, 0];
      const pGrid = getPlayerGrid(cur.playerRoom, open.openGates);
      const pReg = pGrid.regionIdOf(curPlayerPt);
      if (!reachedRegionsByRoom.has(cur.playerRoom)) reachedRegionsByRoom.set(cur.playerRoom, new Set());
      if (pReg >= 0) reachedRegionsByRoom.get(cur.playerRoom).add(pReg);

      // Record entity & interaction reachability inside cur.playerRoom
      for (const src of nonPlateSources.values()) {
        if (src.roomId !== cur.playerRoom || reachedInteractionIds.has(src.id)) continue;
        if (src.hostPlatformId && !canReachPlatformInState(src.hostPlatformId, cur)) continue;
        const targetPt = src.hostPlatformId ? platformApproachPoint(src.hostPlatformId, src.pt) : src.pt;
        if (pGrid.pointsConnected(curPlayerPt, targetPt).connected) {
          reachedInteractionIds.add(src.id);
          reachedEntityIds.add(src.id);
        }
      }
      for (const plate of activePlateList) {
        if (plate.roomId !== cur.playerRoom || reachedInteractionIds.has(plate.id)) continue;
        if (plate.hostPlatformId && !canReachPlatformInState(plate.hostPlatformId, cur)) continue;
        const targetPt = plate.hostPlatformId ? platformApproachPoint(plate.hostPlatformId, plate.center) : plate.center;
        if (pGrid.pointsConnected(curPlayerPt, targetPt).connected) {
          reachedInteractionIds.add(plate.id);
          reachedEntityIds.add(plate.id);
        }
      }
      for (let i = 0; i < activeCrates.length; i++) {
        const c = activeCrates[i];
        if (reachedEntityIds.has(c.id)) continue;
        const cCaps = getCrateCapsInState(c, open);
        if (!cCaps.present) continue;
        if (crateRoomOfLoc(cur.crateLocs[i]) !== cur.playerRoom) continue;
        if (pGrid.pointsConnected(curPlayerPt, cur.cratePts?.[i] || c.initPt).connected) {
          reachedEntityIds.add(c.id);
        }
      }

      // Check level completion goals!
      for (const g of levelGoals) {
        if (completedGoals.has(g.id)) continue;
        if (g.roomId && g.roomId !== cur.playerRoom) continue;
        // Enforce explicit goal ordering if declared
        if (g.order > 0) {
          const prevPending = requiredGoals.some(other => other.order < g.order && !completedGoals.has(other.id));
          if (prevPending) continue;
        }
        // Check stateful goal existence & requiredState
        if (g.targetId && objectById.has(g.targetId)) {
          const gObj = objectById.get(g.targetId);
          const gRt = resolveRuntimeObject(data, gObj, { overrides: open.overrides });
          if (!gRt.present) continue;
          if (g.requiredState && gRt.stateId !== g.requiredState) continue;
        }
        // Check prerequisite rules if declared
        if (g.requiresRuleIds?.length && !g.requiresRuleIds.every(rid => open.satisfiedRules.has(rid))) continue;
        // Check elevated host platform reachability
        if (g.hostPlatformId && !canReachPlatformInState(g.hostPlatformId, cur)) continue;
        // Check real 2D intra-room connectivity to the exact goal point!
        const checkPt = g.hostPlatformId ? platformApproachPoint(g.hostPlatformId, g.point) : g.point;
        if (Array.isArray(checkPt)) {
          const gConn = pGrid.pointsConnected(curPlayerPt, checkPt);
          if (!gConn.connected) {
            if (gConn.uncertain) {
              recordUncertainPath(cur.playerRoom, 'player', `goal:${g.id}:${gConn.reason}`);
            }
            continue;
          }
        }
        if (g.targetId) reachedEntityIds.add(g.targetId);
        completedGoals.set(g.id, { goal: g, state: cur, trace: reconstructTrace(cur, g) });
      }
    };

    const expandState = (cur, { recordGlobal = false } = {}) => {
      const open = computeOpenTargets(cur);
      const nextStates = []; // { state, priority }
      const curPlayerPt = cur.playerPt || roomCenters.get(cur.playerRoom) || [0, 0];
      const pGrid = getPlayerGrid(cur.playerRoom, open.openGates);

      // Helper to apply latch/toggle updates after any physical plate change
      const applyPlateEdges = (prevS, nextS) => {
        const prevOv = computeOpenTargets(prevS).overrides;
        for (const r of plateRules) {
          const pCfg = plateRuleCfg.get(r) || normalizePressurePlateConfig(r.triggerConfig);
          for (const fid of r.from || []) {
            if (!isPlateEntity(fid, r)) continue;
            const plate = plateMap.get(fid);
            if (!plate) continue;
            const key = `${r.id}:${fid}`;
            const wasPhys = evaluatePlatePhysicalInState(plate, pCfg, prevS, prevOv);
            const isPhys = evaluatePlatePhysicalInState(plate, pCfg, nextS, prevOv);
            if (pCfg.plateMode === 'latch' && isPhys) nextS.latched.add(key);
            if (pCfg.plateMode === 'toggle' && !wasPhys && isPhys) {
              if (nextS.toggled.has(key)) nextS.toggled.delete(key);
              else nextS.toggled.add(key);
            }
          }
        }
      };

      // A) If player is currently standing on a plate, they can ONLY step off (releasing hold plates)
      if (cur.playerPlateId) {
        const offS = {
          playerRoom: cur.playerRoom,
          playerPt: curPlayerPt,
          playerPlateId: null,
          crateLocs: [...cur.crateLocs],
          cratePts: [...cur.cratePts],
          latched: new Set(cur.latched),
          toggled: new Set(cur.toggled),
          activated: new Set(cur.activated),
          parent: recordGlobal ? cur : null,
          action: recordGlobal ? { type: 'leave_plate', plateId: cur.playerPlateId, roomId: cur.playerRoom } : null,
        };
        applyPlateEdges(cur, offS);
        const offOpen = computeOpenTargets(offS);
        // Leaving a latch/toggle plate that KEPT doors/gates unlocked is immediate forward progress!
        const keepsUnlock = offOpen.openDoors.size >= open.openDoors.size &&
          offOpen.openGates.size >= open.openGates.size &&
          (offS.latched.size > 0 || offS.toggled.size > 0);
        nextStates.push({ state: offS, priority: keepsUnlock ? 9 : 1 });
        return { open, nextStates };
      }

      // B) Player moves across currently open edges from cur.playerRoom (checking intra-room connectivity!)
      for (const e of edges) {
        if (e.from !== cur.playerRoom) continue;
        if (!isEdgePassableForPlayer(e, cur, open)) continue;
        if (isVoidChasm(roomById.get(e.to))) continue;
        const edgeFromPt = e.fromPt || roomCenters.get(cur.playerRoom);
        const pConn = pGrid.pointsConnected(curPlayerPt, edgeFromPt);
        if (!pConn.connected) {
          if (pConn.uncertain && recordGlobal) {
            recordUncertainPath(cur.playerRoom, 'player', `edge:${e.doorId || e.to}:${pConn.reason}`);
          }
          continue;
        }
        const dstPt = e.toPt || roomCenters.get(e.to) || [0, 0];
        const mvS = {
          playerRoom: e.to,
          playerPt: dstPt,
          playerPlateId: null,
          crateLocs: [...cur.crateLocs],
          cratePts: [...cur.cratePts],
          latched: new Set(cur.latched),
          toggled: new Set(cur.toggled),
          activated: new Set(cur.activated),
          parent: recordGlobal ? cur : null,
          action: recordGlobal ? {
            type: 'traverse_edge',
            fromRoomId: e.from,
            toRoomId: e.to,
            mode: e.mode,
            doorId: e.doorId || null,
            gateObjId: e.gateObjId || null,
            bridgeObjId: e.bridgeObjId || null,
            stairId: e.stairId || null,
            gapM: e.gapM ?? null,
            deltaY: e.deltaY ?? null,
            fromPt: edgeFromPt,
            toPt: dstPt,
          } : null,
        };
        const isNewRoom = recordGlobal && !reachedRooms.has(e.to);
        if (isNewRoom) {
          reachedRooms.set(e.to, { mode: e.mode, via: e.doorId || e.gateObjId || e.bridgeObjId || e.stairId || e.ladderId || e.ruleId || e.needsStepSite || e.from, sampleState: mvS });
        }
        const leadsToGoalRoom = levelGoals.some(g => !completedGoals.has(g.id) && g.roomId === e.to);
        nextStates.push({ state: mvS, priority: (isNewRoom || leadsToGoalRoom) ? 10 : 2 });
      }

      // C) Player activates a non-plate trigger source in cur.playerRoom (checking intra-room connectivity!)
      for (const src of nonPlateSources.values()) {
        if (src.roomId !== cur.playerRoom || cur.activated.has(src.id)) continue;
        if (src.hostPlatformId && !canReachPlatformInState(src.hostPlatformId, cur)) continue;
        if (objectById.has(src.id)) {
          const sRt = resolveRuntimeObject(data, objectById.get(src.id), { overrides: open.overrides });
          if (!sRt.present) continue;
        }
        const targetPt = src.hostPlatformId ? platformApproachPoint(src.hostPlatformId, src.pt) : src.pt;
        const pConn = pGrid.pointsConnected(curPlayerPt, targetPt);
        if (!pConn.connected) {
          if (pConn.uncertain && recordGlobal) {
            recordUncertainPath(cur.playerRoom, 'player', `trigger:${src.id}:${pConn.reason}`);
          }
          continue;
        }
        const nextPlayerPt = src.hostPlatformId ? curPlayerPt : targetPt;
        const actS = {
          playerRoom: cur.playerRoom,
          playerPt: nextPlayerPt,
          playerPlateId: null,
          crateLocs: [...cur.crateLocs],
          cratePts: [...cur.cratePts],
          latched: new Set(cur.latched),
          toggled: new Set(cur.toggled),
          activated: new Set([...cur.activated, src.id]),
          parent: recordGlobal ? cur : null,
          action: recordGlobal ? {
            type: 'activate_trigger',
            targetId: src.id,
            roomId: cur.playerRoom,
            targetPt,
            nextPlayerPt,
            hostPlatformId: src.hostPlatformId || null,
          } : null,
        };
        nextStates.push({ state: actS, priority: 9 });
      }

      // D) Player steps onto a pressure plate in cur.playerRoom (checking intra-room connectivity!)
      for (const plate of activePlateList) {
        if (plate.roomId !== cur.playerRoom) continue;
        if (plate.hostPlatformId && !canReachPlatformInState(plate.hostPlatformId, cur)) continue;
        const relevantRules = plateRules.filter(r => (r.from || []).includes(plate.id));
        const affectsAny = relevantRules.some(r => {
          const pCfg = plateRuleCfg.get(r) || normalizePressurePlateConfig(r.triggerConfig);
          return pCfg.activator !== 'crate';
        });
        if (!affectsAny) continue;
        const targetPt = plate.hostPlatformId ? platformApproachPoint(plate.hostPlatformId, plate.center) : plate.center;
        const pConn = pGrid.pointsConnected(curPlayerPt, targetPt);
        if (!pConn.connected) {
          if (pConn.uncertain && recordGlobal) {
            recordUncertainPath(cur.playerRoom, 'player', `plate:${plate.id}:${pConn.reason}`);
          }
          continue;
        }
        const nextPlayerPt = plate.hostPlatformId ? curPlayerPt : plate.center;
        const stepS = {
          playerRoom: cur.playerRoom,
          playerPt: nextPlayerPt,
          playerPlateId: plate.id,
          crateLocs: [...cur.crateLocs],
          cratePts: [...cur.cratePts],
          latched: new Set(cur.latched),
          toggled: new Set(cur.toggled),
          activated: new Set(cur.activated),
          parent: recordGlobal ? cur : null,
          action: recordGlobal ? {
            type: 'step_plate',
            plateId: plate.id,
            roomId: cur.playerRoom,
            targetPt,
            nextPlayerPt,
          } : null,
        };
        applyPlateEdges(cur, stepS);
        const stepOpen = computeOpenTargets(stepS);
        const unlocksSomething = stepS.latched.size > cur.latched.size ||
          stepS.toggled.size !== cur.toggled.size ||
          stepOpen.openDoors.size > open.openDoors.size ||
          stepOpen.openGates.size > open.openGates.size;
        nextStates.push({ state: stepS, priority: unlocksSomething ? 9 : 1 });
      }

      // E) Player moves a crate located in cur.playerRoom (STRICTLY obeying capabilities + multi-crate plate space + intra-room crate navigation!)
      for (let i = 0; i < activeCrates.length; i++) {
        const c = activeCrates[i];
        const cCaps = getCrateCapsInState(c, open);
        // P0-A & P0-3 FIX: Absent OR immovable crate (pushable=false && carryable=false) can NEVER be moved!
        if (!cCaps.present || !cCaps.canMove) continue;
        const cRoom = crateRoomOfLoc(cur.crateLocs[i]);
        if (cRoom !== cur.playerRoom) continue;
        const crateCurPt = cur.cratePts?.[i] || c.initPt;
        // Player must physically reach the crate inside cur.playerRoom first!
        const pToCrate = pGrid.pointsConnected(curPlayerPt, crateCurPt);
        if (!pToCrate.connected) {
          if (pToCrate.uncertain && recordGlobal) {
            recordUncertainPath(cur.playerRoom, 'player', `crate:${c.id}:${pToCrate.reason}`);
          }
          continue;
        }
        // Region-aware crate transport BFS under current open targets (distinct rectangular crate clearance & NO climb-over!)
        const startCGrid = getCrateGrid(cRoom, open.openGates, c);
        const startCReg = startCGrid.regionIdOf(crateCurPt);
        const startNode = { roomId: cRoom, regId: startCReg, pt: crateCurPt, grid: startCGrid };
        const reachedCrateNodes = new Map([[`${cRoom}#${startCReg}`, startNode]]);
        const crateNodesByRoom = new Map([[cRoom, [startNode]]]);
        const cq = [startNode];

        while (cq.length) {
          const node = cq.shift();
          for (const e of edges) {
            if (e.from !== node.roomId) continue;
            if (isVoidChasm(roomById.get(e.to))) continue;
            const logIssue = recordGlobal && !seenIssues.has(`${c.id}:${e.doorId || e.stairId || e.to}`);
            if (!canCrateTraverseEdge(c, e, open, logIssue)) {
              if (logIssue) seenIssues.add(`${c.id}:${e.doorId || e.stairId || e.to}`);
              continue;
            }
            const eFromPt = e.fromPt || roomCenters.get(node.roomId);
            const cConn = node.grid.pointsConnected(node.pt, eFromPt);
            if (!cConn.connected) {
              if (cConn.uncertain && recordGlobal) {
                recordUncertainPath(node.roomId, `crate:${c.id}`, `edge:${e.doorId || e.to}:${cConn.reason}`);
              }
              continue;
            }
            const dstPt = e.toPt || roomCenters.get(e.to) || [0, 0];
            const dstGrid = getCrateGrid(e.to, open.openGates, c);
            const dstReg = dstGrid.regionIdOf(dstPt);
            const dstKey = `${e.to}#${dstReg}`;
            if (!reachedCrateNodes.has(dstKey)) {
              const dstNode = { roomId: e.to, regId: dstReg, pt: dstPt, grid: dstGrid };
              reachedCrateNodes.set(dstKey, dstNode);
              if (!crateNodesByRoom.has(e.to)) crateNodesByRoom.set(e.to, []);
              crateNodesByRoom.get(e.to).push(dstNode);
              cq.push(dstNode);
            }
          }
        }

        const crateCanReachPtInRoom = (roomId, targetPt, tag) => {
          const nodes = crateNodesByRoom.get(roomId);
          if (!nodes || !nodes.length) return false;
          let sawUncertain = false;
          for (const n of nodes) {
            const chk = n.grid.pointsConnected(n.pt, targetPt);
            if (chk.connected) return true;
            if (chk.uncertain) sawUncertain = true;
          }
          if (sawUncertain && recordGlobal) {
            recordUncertainPath(roomId, `crate:${c.id}`, `${tag}:borderline-intra-room-clearance`);
          }
          return false;
        };

        // E1. Move crate onto a reachable pressure plate (checking multi-crate physical placement capacity!)
        if (cCaps.canPressPlate) {
          for (const plate of activePlateList) {
            if (!plate.roomId || plate.hostPlatformId) continue;
            const targetLoc = `plate:${plate.id}`;
            if (cur.crateLocs[i] === targetLoc) continue;
            if (!crateCanReachPtInRoom(plate.roomId, plate.center, targetLoc)) continue;
            // Check physical multi-crate capacity if other active crates already occupy this plate!
            const cratesOnPlate = [{ id: c.id, caps: cCaps, cfg: cCaps.movableCfg }];
            for (let k = 0; k < activeCrates.length; k++) {
              if (k === i) continue;
              if (cur.crateLocs[k] === targetLoc) {
                const okCaps = getCrateCapsInState(activeCrates[k], open);
                if (okCaps.present) cratesOnPlate.push({ id: activeCrates[k].id, caps: okCaps, cfg: okCaps.movableCfg });
              }
            }
            if (cratesOnPlate.length >= 2) {
              const fit = checkPlateFitCached(plate, cratesOnPlate, open.overrides);
              if (!fit.fits) {
                if (fit.uncertain && recordGlobal) {
                  recordUncertainPath(plate.roomId, `plate:${plate.id}`, fit.reason);
                }
                continue;
              }
            }
            const mvS = {
              playerRoom: plate.roomId,
              playerPt: plate.center,
              playerPlateId: null,
              crateLocs: cur.crateLocs.map((v, k) => (k === i ? targetLoc : v)),
              cratePts: cur.cratePts.map((v, k) => (k === i ? plate.center : v)),
              latched: new Set(cur.latched),
              toggled: new Set(cur.toggled),
              activated: new Set(cur.activated),
              parent: recordGlobal ? cur : null,
              action: recordGlobal ? {
                type: 'move_crate',
                crateId: c.id,
                fromRoomId: cRoom,
                toRoomId: plate.roomId,
                toPlateId: plate.id,
                toPt: plate.center,
              } : null,
            };
            applyPlateEdges(cur, mvS);
            const nextOpen = computeOpenTargets(mvS);
            const progress = nextOpen.openDoors.size > open.openDoors.size ||
              nextOpen.openGates.size > open.openGates.size ||
              nextOpen.satisfiedRules.size > open.satisfiedRules.size ||
              mvS.latched.size > cur.latched.size;
            const helpsWeightPlate = !progress && plate.roomId === cRoom && plateRules.some(r =>
              (r.from || []).includes(plate.id) &&
              !open.satisfiedRules.has(r.id) &&
              (plateRuleCfg.get(r)?.minWeight || 0) > 0
            );
            nextStates.push({ state: mvS, priority: progress ? 9 : (helpsWeightPlate ? 7 : 4) });
          }
        }
        // E2. Move crate to a reachable climb stepping-stone site
        if (cCaps.canClimb && cCaps.canStandOn) {
          for (const site of activeStepSites) {
            if (!site.compatibleCrateIds.has(c.id)) continue;
            const targetLoc = `step:${site.id}`;
            if (cur.crateLocs[i] === targetLoc) continue;
            const sitePt = site.center || roomCenters.get(site.roomId) || [0, 0];
            if (!crateCanReachPtInRoom(site.roomId, sitePt, targetLoc)) continue;
            if (recordGlobal) reachedStepSites.add(site.id);
            const mvS = {
              playerRoom: site.roomId,
              playerPt: sitePt,
              playerPlateId: null,
              crateLocs: cur.crateLocs.map((v, k) => (k === i ? targetLoc : v)),
              cratePts: cur.cratePts.map((v, k) => (k === i ? sitePt : v)),
              latched: new Set(cur.latched),
              toggled: new Set(cur.toggled),
              activated: new Set(cur.activated),
              parent: recordGlobal ? cur : null,
              action: recordGlobal ? {
                type: 'move_crate',
                crateId: c.id,
                fromRoomId: cRoom,
                toRoomId: site.roomId,
                toStepSiteId: site.id,
                toPt: sitePt,
              } : null,
            };
            applyPlateEdges(cur, mvS);
            // Boost priority if this stepping stone unlocks an unactivated switch or uncompleted goal!
            const unlocksPending = site.targetKind === 'platform' && (
              [...nonPlateSources.values()].some(s => s.hostPlatformId === site.targetId && !cur.activated.has(s.id)) ||
              levelGoals.some(g => g.hostPlatformId === site.targetId && !completedGoals.has(g.id))
            );
            const sameRoomStep = site.roomId === cRoom;
            nextStates.push({ state: mvS, priority: (unlocksPending && sameRoomStep) ? 8 : (unlocksPending ? 7 : 5) });
          }
        }
        // E3. Move crate off a plate (toggle reset) or into another room/region (lowQ: preserves completeness without polluting highQ!)
        for (const node of reachedCrateNodes.values()) {
          const targetLoc = `room:${node.roomId}`;
          const sameRegion = node.roomId === cRoom && node.regId === startCReg;
          if (sameRegion && !cur.crateLocs[i].startsWith('plate:')) continue;
          const mvS = {
            playerRoom: node.roomId,
            playerPt: node.pt,
            playerPlateId: null,
            crateLocs: cur.crateLocs.map((v, k) => (k === i ? targetLoc : v)),
            cratePts: cur.cratePts.map((v, k) => (k === i ? node.pt : v)),
            latched: new Set(cur.latched),
            toggled: new Set(cur.toggled),
            activated: new Set(cur.activated),
            parent: recordGlobal ? cur : null,
            action: recordGlobal ? {
              type: 'move_crate',
              crateId: c.id,
              fromRoomId: cRoom,
              toRoomId: node.roomId,
              toPt: node.pt,
            } : null,
          };
          applyPlateEdges(cur, mvS);
          nextStates.push({ state: mvS, priority: node.roomId !== cRoom ? 3 : 1 });
        }
      }

      return { open, nextStates };
    };

    const playableRoomCount = rooms.filter(r => !isVoidChasm(r)).length;
    if (startRoomId) {
      // Initial crate locations: detect PRESENT crates ALREADY overlapping a pressure plate at t=0 (including immovable crates!)
      const initCrateLocs = activeCrates.map(c => {
        if (c.caps.present && c.caps.canPressPlate) {
          const hitPlate = activePlateList.find(p =>
            p.floorId === (c.rt.floorId ?? c.obj.floorId) &&
            Math.abs(c.rt.baseY - p.elev) <= 0.45 &&
            p.points &&
            polygonsOverlapOrNear(c.points, p.points, 0.08, c.box, p.box)
          );
          if (hitPlate) return `plate:${hitPlate.id}`;
        }
        return `room:${c.homeRoomId || startRoomId}`;
      });
      const initState = {
        playerRoom: startRoomId,
        playerPt: startPt,
        playerPlateId: null,
        crateLocs: initCrateLocs,
        cratePts: activeCrates.map(c => c.initPt),
        latched: new Set(),
        toggled: new Set(),
        activated: new Set(),
        parent: null,
        action: { type: 'start', roomId: startRoomId, point: [...startPt] },
      };
      // Pre-latch any latch pressure plates that start physically depressed at t=0 (1:1 with 3D runtime tick 0!)
      for (const r of plateRules) {
        const pCfg = plateRuleCfg.get(r) || normalizePressurePlateConfig(r.triggerConfig);
        if (pCfg.plateMode !== 'latch') continue;
        for (const fid of r.from || []) {
          if (!isPlateEntity(fid, r)) continue;
          const plate = plateMap.get(fid);
          if (plate && evaluatePlatePhysicalInState(plate, pCfg, initState)) {
            initState.latched.add(`${r.id}:${fid}`);
          }
        }
      }
      reachedRooms.set(startRoomId, { mode: 'start', via: null, sampleState: initState });
      evaluateGoalsAndRegions(initState);
      // Best-First Goal-Directed Search (monotonic progress score + transition priority, 100% complete):
      // Explores deeper unlocked states (new rooms, switches, doors, rules, unsatisfied plates) FIRST
      // while retaining EVERY generated state in the open set for exhaustive fallback — ZERO physical shortcuts!
      const scoreState = (st, pri) => {
        const op = computeOpenTargets(st);
        let s = pri * 12 +
          op.openDoors.size * 30 +
          op.satisfiedRules.size * 22 +
          st.activated.size * 30 +
          st.latched.size * 18;
        // Bonus when player stands in a room containing an uncompleted required goal
        if (requiredGoals.some(g => !completedGoals.has(g.id) && g.roomId === st.playerRoom)) s += 15;
        return s;
      };
      // Binary max-heap for O(log N) best-first pop
      const heap = [];
      const heapPush = entry => {
        heap.push(entry);
        let i = heap.length - 1;
        while (i > 0) {
          const p = (i - 1) >> 1;
          if (heap[p].score >= heap[i].score) break;
          const tmp = heap[p]; heap[p] = heap[i]; heap[i] = tmp;
          i = p;
        }
      };
      const heapPop = () => {
        const top = heap[0];
        const last = heap.pop();
        if (heap.length > 0) {
          heap[0] = last;
          let i = 0;
          const n = heap.length;
          while (true) {
            const l = (i << 1) + 1, r = l + 1;
            let best = i;
            if (l < n && heap[l].score > heap[best].score) best = l;
            if (r < n && heap[r].score > heap[best].score) best = r;
            if (best === i) break;
            const tmp = heap[i]; heap[i] = heap[best]; heap[best] = tmp;
            i = best;
          }
        }
        return top;
      };
      heapPush({ state: initState, score: scoreState(initState, 10) });
      const visited = new Set([stateSignature(initState)]);

      while (heap.length > 0) {
        const allReqGoalsDone = requiredGoals.every(g => completedGoals.has(g.id));
        if (reachedRooms.size >= playableRoomCount && allReqGoalsDone) break;
        if (statesExplored >= maxStates || (Date.now() - startTime) > maxTimeMs) {
          budgetExceeded = true;
          break;
        }
        statesExplored++;
        const cur = heapPop().state;
        evaluateGoalsAndRegions(cur);
        if (reachedRooms.size >= playableRoomCount && requiredGoals.every(g => completedGoals.has(g.id))) break;
        const { nextStates } = expandState(cur, { recordGlobal: true });
        for (const item of nextStates) {
          const sig = stateSignature(item.state);
          if (!visited.has(sig)) {
            visited.add(sig);
            evaluateGoalsAndRegions(item.state);
            heapPush({ state: item.state, score: scoreState(item.state, item.priority) });
          }
        }
      }
    }

    // 7b) Check potentially_reachable rooms (reachable ONLY if optional disabled Jump were enabled!)
    const potentialReachableMap = new Map(); // roomId -> { reason, requiredCapability }
    if (potentialJumpEdges.length > 0) {
      const potReach = new Set([...reachedRooms.keys()]);
      const pq = [...reachedRooms.keys()];
      while (pq.length) {
        const cur = pq.shift();
        for (const pe of potentialJumpEdges) {
          if (pe.from === cur && !potReach.has(pe.to)) {
            potReach.add(pe.to);
            pq.push(pe.to);
            if (!reachedRooms.has(pe.to)) {
              potentialReachableMap.set(pe.to, { reason: 'jump-disabled', requiredCapability: 'jump', gapM: pe.gapM });
            }
          }
        }
        for (const e of edges) {
          if (e.from === cur && !potReach.has(e.to) && !e.doorId && !e.gateObjId && !e.bridgeObjId) {
            potReach.add(e.to);
            pq.push(e.to);
            if (!reachedRooms.has(e.to)) {
              potentialReachableMap.set(e.to, { reason: 'jump-disabled', requiredCapability: 'jump' });
            }
          }
        }
      }
    }

    // 8) Platform / Elevated Object Reachability Analysis (uses real allowChained & crate reachability)
    const platformAnalysis = [];
    for (const plat of elevatedPlatforms) {
      const roomReached = !plat.hostRoomId || reachedRooms.has(plat.hostRoomId);
      let status = 'unreachable';
      let method = null;
      let crateUsed = null;
      let reasons = [...plat.directEval.reasons];

      if (!roomReached) {
        status = 'mechanism_gated_room';
        reasons = ['host-room-unreachable'];
      } else if (plat.deltaFromFloor <= pm.stepHeight) {
        status = 'walk_reachable';
        method = 'auto_step';
        reasons = [];
      } else if (plat.directEval.ok) {
        status = 'climb_reachable';
        method = 'climb';
        reasons = [];
      } else if (pm.jump.enabled && plat.deltaFromFloor <= maxJumpUp && (plat.directEval.headroomM === null || plat.directEval.headroomM >= pm.height)) {
        status = 'jump_reachable';
        method = 'jump';
        reasons = [];
      } else if (pm.climb.enabled && pm.climb.allowChained) {
        const roomSample = plat.hostRoomId ? reachedRooms.get(plat.hostRoomId)?.sampleState : null;
        const roomOpen = roomSample ? computeOpenTargets(roomSample) : { openGates: new Set() };
        const siteKey = `obj:${plat.id}`;
        const reachableCompat = movableCrates.find(c => {
          if (!c.caps.canMove || !plat.compatibleCrateIds.has(c.id)) return false;
          if (c.homeRoomId && !reachedRooms.has(c.homeRoomId)) return false;
          if (stepSites.has(siteKey) && !budgetExceeded) return reachedStepSites.has(siteKey);
          if (plat.hostRoomId && c.homeRoomId === plat.hostRoomId && plat.validSpotBoxes[0]?.center) {
            return getCrateGrid(plat.hostRoomId, roomOpen.openGates, c).pointsConnected(c.initPt, plat.validSpotBoxes[0].center).connected;
          }
          return true;
        });
        if (reachableCompat) {
          status = 'crate_assisted_climb';
          method = 'crate_assisted_climb';
          crateUsed = reachableCompat.id;
          reasons = [];
        } else {
          // Check 2-crate stack if stackable & carryable crates exist in reached rooms
          const stackables = movableCrates.filter(c =>
            c.caps.canMove && (!c.homeRoomId || reachedRooms.has(c.homeRoomId)) && c.cfg.stackable && c.caps.canCarry && c.cfg.climbable && c.cfg.walkable
          );
          if (stackables.length >= 2) {
            const h1 = stackables[0].cfg.height;
            const h2 = h1 + stackables[1].cfg.height;
            const step3 = plat.topY - (plat.hostFloorElev + h2);
            if (h1 <= pm.climb.maxHeight && stackables[1].cfg.height <= pm.climb.maxHeight && step3 >= 0 && step3 <= pm.climb.maxHeight) {
              status = 'crate_assisted_climb';
              method = 'stacked_crate_climb';
              crateUsed = `${stackables[0].id}+${stackables[1].id}`;
              reasons = [];
            }
          }
        }
      } else if (pm.climb.enabled && !pm.climb.allowChained) {
        reasons.push('chained-climb-disabled');
      }
      platformAnalysis.push({
        id: plat.id,
        name: plat.obj.name || plat.id,
        floorId: plat.obj.floorId,
        hostRoomId: plat.hostRoomId,
        deltaY: plat.deltaFromFloor,
        targetTopY: Number(plat.topY.toFixed(3)),
        headroomM: plat.directEval.headroomM,
        status,
        method,
        crateUsed,
        reasons,
      });
    }

    // 9) Classify ALL rooms with crisp 4-way canonical reachability taxonomy
    const hasCustomProximity = Array.isArray(data?.meta?.proximity) && data.meta.proximity.length > 0;
    const roomStates = {};
    const confirmedReachableRooms = [];
    const potentiallyReachableRooms = [];
    const trulyUnreachableRooms = [];
    const capabilityOnlyRooms = [];
    const requiresManualVerification = [];

    for (const r of rooms) {
      if (isVoidChasm(r)) {
        roomStates[r.id] = {
          reachability: 'void_chasm',
          status: 'void_chasm',
          mode: 'hazard_void',
          reason: 'Non-playable abyss/chasm backdrop (atrium below 0m with wallHeight=0).',
        };
        continue;
      }
      const info = reachedRooms.get(r.id);
      if (info) {
        confirmedReachableRooms.push(r.id);
        if (walkReachable.has(r.id)) {
          roomStates[r.id] = { reachability: 'confirmed_reachable', status: 'walk_reachable', mode: info.mode, via: info.via };
        } else {
          roomStates[r.id] = {
            reachability: 'confirmed_reachable',
            status: info.mode === 'mechanism_unlock' ? 'mechanism_gated' : 'capability_reachable',
            mode: info.mode,
            via: info.via,
          };
          capabilityOnlyRooms.push({ roomId: r.id, mode: info.mode, via: info.via });
        }
      } else if (potentialReachableMap.has(r.id)) {
        const pot = potentialReachableMap.get(r.id);
        roomStates[r.id] = {
          reachability: 'potentially_reachable',
          status: 'potentially_reachable',
          mode: null,
          requiredCapability: pot.requiredCapability,
          reason: `Not reachable under current capabilities (${pot.reason}); would become reachable if '${pot.requiredCapability}' is enabled.`,
        };
        potentiallyReachableRooms.push({ roomId: r.id, ...pot });
        trulyUnreachableRooms.push(r.id);
      } else if (budgetExceeded || hasCustomProximity || uncertainIntraRoomPaths.length > 0) {
        const uReasons = uncertainIntraRoomPaths.slice(0, 3).map(u => `${u.roomId}(${u.actor}:${u.reason})`).join('; ');
        roomStates[r.id] = {
          reachability: 'manual_verification_required',
          status: 'manual_verification_required',
          mode: null,
          reason: hasCustomProximity
            ? 'Map declares custom meta.proximity / non-walkable ability mechanics not simulated by generic solver; verify manually.'
            : (uncertainIntraRoomPaths.length > 0
              ? `Intra-room path clearance is borderline and cannot be proven passable (${uReasons}); verify manually in 3D.`
              : `State-space solver reached budget (${statesExplored} states / ${Date.now() - startTime}ms) without proving reachability; verify manually in 3D.`),
        };
        requiresManualVerification.push(r.id);
      } else {
        roomStates[r.id] = {
          reachability: 'unreachable',
          status: 'unreachable',
          mode: null,
          reason: 'Exhaustive state-space search proved no valid walk, stair, climb, jump, crate, mechanism, or teleport sequence reaches this room.',
        };
        trulyUnreachableRooms.push(r.id);
      }
    }

    // 10) Return-Path & One-Way Drop Trap Detection (checks BOTH one-way drops AND doors closing behind player!)
    const oneWayTraps = [];
    const returnBlockedRooms = [];
    for (const [rId, info] of reachedRooms.entries()) {
      if (rId === startRoomId || goalRoomIds.has(rId)) continue;
      if (isVoidChasm(roomById.get(rId))) continue;
      // Bounded escape BFS from sampleState: can player return to startRoomId OR reach any goalRoomIds?
      const escQ = [info.sampleState];
      const escVisited = new Set([stateSignature(info.sampleState)]);
      let escapes = false;
      let escSteps = 0;
      const maxEsc = 160;
      while (escQ.length && escSteps < maxEsc) {
        escSteps++;
        const s = escQ.shift();
        if (s.playerRoom === startRoomId || goalRoomIds.has(s.playerRoom)) {
          escapes = true;
          break;
        }
        const { nextStates } = expandState(s, { recordGlobal: false });
        for (const item of nextStates) {
          const sig = stateSignature(item.state);
          if (!escVisited.has(sig)) {
            escVisited.add(sig);
            escQ.push(item.state);
          }
        }
      }
      if (!escapes && escSteps < maxEsc) {
        const dropEdge = edges.find(e => e.to === rId && e.mode === 'one_way_drop');
        if (dropEdge) {
          oneWayTraps.push({ from: dropEdge.from, to: rId, deltaY: dropEdge.deltaY, reason: 'one-way-drop-no-escape' });
        } else {
          returnBlockedRooms.push({ roomId: rId, via: info.via, reason: 'return-path-blocked-after-entry' });
        }
      }
    }

    // 11) 6-Level Reachability & Authoritative Goal Validation + Independent Solution Trace Replay (P0-2!)
    const regionReachability = {};
    for (const r of rooms) {
      if (isVoidChasm(r)) continue;
      const g0 = getPlayerGrid(r.id, emptyGateSet);
      const reachedRegs = reachedRegionsByRoom.has(r.id) ? [...reachedRegionsByRoom.get(r.id)].sort((a, b) => a - b) : [];
      regionReachability[r.id] = {
        reachedRegions: reachedRegs,
        totalRegions: Math.max(1, g0.regionCount || 1),
        fullyConnected: reachedRegs.length >= Math.max(1, g0.regionCount || 1),
      };
    }

    const entityReachability = {};
    for (const obj of objects) {
      if (['floor-finish', 'floor-inlay', 'combat-space', 'roof'].includes(obj.kind)) continue;
      const rt0 = resolveRuntimeObject(data, obj);
      const rId = entityRoomId(obj.id);
      const reached = reachedEntityIds.has(obj.id);
      entityReachability[obj.id] = {
        id: obj.id,
        kind: obj.kind || 'object',
        roomId: rId,
        presentInitially: rt0.present,
        reachable: reached,
        status: reached ? 'confirmed_reachable' : (rId && !reachedRooms.has(rId) ? (roomStates[rId]?.reachability || 'unreachable') : 'unreachable'),
      };
    }

    const interactionReachability = {};
    for (const src of nonPlateSources.values()) {
      const ok = reachedInteractionIds.has(src.id);
      interactionReachability[src.id] = {
        id: src.id,
        kind: 'trigger',
        roomId: src.roomId,
        hostPlatformId: src.hostPlatformId,
        reachable: ok,
        status: ok ? 'confirmed_reachable' : (budgetExceeded ? 'manual_verification_required' : 'unreachable'),
      };
    }
    for (const plate of activePlateList) {
      const ok = reachedInteractionIds.has(plate.id);
      interactionReachability[plate.id] = {
        id: plate.id,
        kind: 'pressure-plate',
        roomId: plate.roomId,
        hostPlatformId: plate.hostPlatformId,
        reachable: ok,
        status: ok ? 'confirmed_reachable' : (budgetExceeded ? 'manual_verification_required' : 'unreachable'),
      };
    }

    // Evaluate each goal & replay its Solution Trace through independent shared-rule verifier!
    const goalResults = [];
    let combinedSolutionTrace = [];
    let combinedTraceVerif = null;
    for (const g of levelGoals) {
      const done = completedGoals.get(g.id);
      if (done) {
        const tv = verifySolutionTrace(data, done.trace);
        const verified = Boolean(tv.ok);
        goalResults.push({
          id: g.id,
          kind: g.kind,
          label: g.label,
          required: g.required,
          targetId: g.targetId,
          roomId: g.roomId,
          floorId: g.floorId,
          point: g.point,
          targetY: g.targetY,
          status: verified ? 'confirmed_completable' : 'manual_verification_required',
          verifiedByTrace: verified,
          failureReason: verified ? null : `trace-verification-failed:${tv.failures.join('; ')}`,
          solutionTrace: done.trace,
          traceVerification: tv,
        });
        if (g.required && done.trace.length > combinedSolutionTrace.length) {
          combinedSolutionTrace = done.trace;
          combinedTraceVerif = tv;
        }
      } else {
        const roomSt = g.roomId ? roomStates[g.roomId]?.reachability : null;
        let status = 'unreachable';
        let failureReason = 'goal-unreachable';
        if (roomSt === 'potentially_reachable') {
          status = 'potentially_completable';
          failureReason = `goal-room-requires-disabled-capability:${roomStates[g.roomId]?.requiredCapability || 'jump'}`;
        } else if (budgetExceeded || hasCustomProximity || uncertainIntraRoomPaths.length > 0) {
          status = 'manual_verification_required';
          failureReason = uncertainIntraRoomPaths.length > 0
            ? `borderline-clearance:${uncertainIntraRoomPaths[0].reason}`
            : (hasCustomProximity ? 'custom-proximity-rule' : 'solver-budget-exceeded');
        } else if (g.roomId && reachedRooms.has(g.roomId)) {
          if (g.targetId && objectById.has(g.targetId) && !resolveRuntimeObject(data, objectById.get(g.targetId)).present) {
            failureReason = 'goal-state-absent-never-activated';
          } else if (g.hostPlatformId) {
            failureReason = `goal-on-unreachable-platform:${g.hostPlatformId}`;
          } else {
            failureReason = `goal-in-disconnected-room-region:${g.roomId}`;
          }
        } else if (g.roomId) {
          failureReason = `goal-host-room-unreachable:${g.roomId}`;
        }
        goalResults.push({
          id: g.id,
          kind: g.kind,
          label: g.label,
          required: g.required,
          targetId: g.targetId,
          roomId: g.roomId,
          floorId: g.floorId,
          point: g.point,
          targetY: g.targetY,
          status,
          verifiedByTrace: false,
          failureReason,
          solutionTrace: null,
          traceVerification: null,
        });
      }
    }

    const reqGoalResults = goalResults.filter(g => g.required);
    const verifiedReqCount = reqGoalResults.filter(g => g.status === 'confirmed_completable' && g.verifiedByTrace).length;
    const unreachableReq = reqGoalResults.filter(g => g.status === 'unreachable');
    const potentialReq = reqGoalResults.filter(g => g.status === 'potentially_completable');
    const manualReq = reqGoalResults.filter(g => g.status === 'manual_verification_required');

    const traceVerification = combinedTraceVerif || (combinedSolutionTrace.length > 0
      ? verifySolutionTrace(data, combinedSolutionTrace)
      : { ok: false, verifiedSteps: 0, totalSteps: 0, failedStep: null, failures: ['no-solution-trace'] });

    let clearStatus = 'manual_verification_required';
    let clearReason = 'No completion goal declared or derived for this map.';
    if (reqGoalResults.length === 0) {
      clearStatus = 'manual_verification_required';
      clearReason = 'Map defines no extract/goal object or main route terminal; cannot certify full level completion.';
    } else if (unreachableReq.length > 0) {
      clearStatus = 'unclearable';
      clearReason = `Required goal(s) unreachable: ${unreachableReq.map(g => `${g.id} (${g.failureReason})`).join('; ')}`;
    } else if (potentialReq.length > 0) {
      clearStatus = 'potentially_clearable';
      clearReason = `Required goal(s) need disabled capability: ${potentialReq.map(g => `${g.id} (${g.failureReason})`).join('; ')}`;
    } else if (manualReq.length > 0 || !traceVerification.ok) {
      clearStatus = 'manual_verification_required';
      clearReason = manualReq.length > 0
        ? `Required goal(s) require manual verification: ${manualReq.map(g => `${g.id} (${g.failureReason})`).join('; ')}`
        : `Solution trace replay failed: ${traceVerification.failures.join('; ')}`;
    } else {
      clearStatus = 'confirmed_clearable';
      clearReason = `All ${verifiedReqCount}/${reqGoalResults.length} required goal(s) completed and independently verified by shared-rule trace replay (${traceVerification.verifiedSteps} steps).`;
    }

    const levelClearability = {
      status: clearStatus,
      fullGameplayVerified: clearStatus === 'confirmed_clearable' && traceVerification.ok === true,
      verifiedGoals: verifiedReqCount,
      totalRequiredGoals: reqGoalResults.length,
      failedGoals: reqGoalResults.filter(g => g.status !== 'confirmed_completable').map(g => ({ id: g.id, status: g.status, reason: g.failureReason })),
      solutionTrace: combinedSolutionTrace,
      traceVerification,
      reason: clearReason,
    };

    const goalValidation = {
      goals: goalResults,
      allRequiredCompleted: reqGoalResults.length > 0 && verifiedReqCount === reqGoalResults.length,
      summary: clearReason,
    };

    return {
      startRoomId,
      elapsedMs: Date.now() - startTime,
      statesExplored,
      budgetExceeded,
      playerCapabilities: {
        climbEnabled: pm.climb.enabled,
        climbMaxHeightM: pm.climb.maxHeight,
        climbAllowChained: pm.climb.allowChained,
        jumpEnabled: pm.jump.enabled,
        jumpAllowRunJump: pm.jump.allowRunJump,
        jumpAirControl: pm.jump.airControl,
        horizontalSpeedModel: JUMP_HORIZONTAL_MODEL,
        measuredJumpApexM: jumpMetrics.actualApexM,
        measuredJumpMaxGapM: maxJumpGap,
        measuredJumpRunGapM: jumpMetrics.effectiveGapRunM,
      },
      walkReachableRooms: [...walkReachable],
      confirmedReachableRooms,
      potentiallyReachableRooms,
      capabilityOnlyRooms,
      trulyUnreachableRooms,
      requiresManualVerification,
      oneWayTraps,
      returnBlockedRooms,
      outOfMetricsLinks,
      crateTransportIssues,
      uncertainIntraRoomPaths,
      roomStates,
      regionReachability,
      entityReachability,
      interactionReachability,
      goalValidation,
      levelClearability,
      platforms: platformAnalysis,
    };
  }

  // Dedicated Goal Validator entry point (returns 6-level reachability, goal validation, Solution Trace & Clearability verdict).
  function validateLevelGoals(data, opts = {}) {
    const dr = analyzeDynamicReachability(data, opts);
    return {
      startRoomId: dr.startRoomId,
      elapsedMs: dr.elapsedMs,
      statesExplored: dr.statesExplored,
      budgetExceeded: dr.budgetExceeded,
      levelClearability: dr.levelClearability,
      goalValidation: dr.goalValidation,
      roomStates: dr.roomStates,
      regionReachability: dr.regionReachability,
      entityReachability: dr.entityReachability,
      interactionReachability: dr.interactionReachability,
      solutionTrace: dr.levelClearability.solutionTrace,
      traceVerification: dr.levelClearability.traceVerification,
    };
  }

  // Modular Genre Profiles & Skill Router (shared by brain-entry.js, level-pipeline.js, manuals & regression tests).
  const GENRE_PROFILES = {
    'isometric-arpg': {
      id: 'isometric-arpg', label: '斜俯视 ARPG / 暗黑式动作关卡', manualPath: 'level-design/genres/isometric-arpg.md',
      defaultPacing: 'sawtooth', defaultOpening: 'vista_anchor', defaultCoverStyle: 'selective',
      defaultBranchPayoffs: ['loot', 'vista', 'interaction', 'shortcut'],
      defaultCraft: ['combat-encounters', 'natural-terrain'],
      keywords: /暗黑|斜俯视|等距视角|俯视arpg|上帝视角|diablo|isometric[- ]?arpg|top[- ]?down[- ]?arpg|oblique[- ]?arpg|hack[- ]?and[- ]?slash/i,
    },
    arpg: {
      id: 'arpg', label: 'ARPG / 动作角色扮演', manualPath: 'level-design/genres/arpg.md',
      defaultPacing: 'sawtooth', defaultOpening: 'safe_teach', defaultCoverStyle: 'selective',
      defaultBranchPayoffs: ['loot', 'shortcut', 'interaction'],
      defaultCraft: ['combat-encounters', 'spatial-composition'],
      keywords: /arpg|魂|类魂|动作|砍杀|boss|地牢|副本|souls|action[- ]?rpg|hack[- ]?and[- ]?slash|dungeon/i,
    },
    'fps-tps': {
      id: 'fps-tps', label: 'FPS / TPS 射击与战术对战', manualPath: 'level-design/genres/fps-tps.md',
      defaultPacing: 'sawtooth', defaultOpening: 'safe_teach', defaultCoverStyle: 'tactical_dense',
      defaultBranchPayoffs: ['vantage', 'flank', 'loot'],
      defaultCraft: ['combat-encounters', 'visual-guidance'],
      keywords: /fps|tps|射击|枪战|掩体|pvp|竞技场|三线|爆破|shooter|arena|cover[- ]?shooter|3[- ]?lane/i,
    },
    'open-world': {
      id: 'open-world', label: '开放世界 / 区域探索', manualPath: 'level-design/genres/open-world.md',
      defaultPacing: 'freeform_poi', defaultOpening: 'vista_anchor', defaultCoverStyle: 'selective',
      defaultBranchPayoffs: ['vista', 'lore', 'loot', 'shortcut'],
      defaultCraft: ['visual-guidance', 'nonlinear-design'],
      keywords: /开放世界|箱庭|大世界|地标|据点|poi|open[- ]?world|sandbox|overworld|wilderness/i,
    },
    stealth: {
      id: 'stealth', label: '潜行渗透', manualPath: 'level-design/genres/stealth.md',
      defaultPacing: 'tension_pockets', defaultOpening: 'observation_perch', defaultCoverStyle: 'tactical_dense',
      defaultBranchPayoffs: ['flank', 'intel', 'shortcut', 'interaction'],
      defaultCraft: ['nonlinear-design', 'player-psychology'],
      keywords: /潜行|潜入|暗杀|视锥|巡逻|警报|渗透|stealth|infiltration|assassin|ghost|sneak/i,
    },
    horror: {
      id: 'horror', label: '恐怖 / 生存恐怖', manualPath: 'level-design/genres/horror.md',
      defaultPacing: 'dread_and_spike', defaultOpening: 'cold_open', defaultCoverStyle: 'minimal',
      defaultBranchPayoffs: ['lore', 'shortcut', 'loot', 'safety'],
      defaultCraft: ['player-psychology', 'environmental-storytelling'],
      keywords: /恐怖|惊悚|生存恐怖|压抑|逃生|追逐|恐怖医院|horror|survival[- ]?horror|dread|claustrophob/i,
    },
    puzzle: {
      id: 'puzzle', label: '解谜与机关空间', manualPath: 'level-design/genres/puzzle.md',
      defaultPacing: 'teaching_escalation', defaultOpening: 'safe_teach', defaultCoverStyle: 'none',
      defaultBranchPayoffs: ['interaction', 'shortcut', 'lore'],
      defaultCraft: ['onboarding-and-teaching', 'spatial-composition'],
      keywords: /解谜|机关|谜题|推箱|踏板|光束|信号|puzzle|mechanism|riddle|contraption|portal/i,
    },
    metroidvania: {
      id: 'metroidvania', label: '银河恶魔城 / 能力门控回环', manualPath: 'level-design/genres/metroidvania.md',
      defaultPacing: 'loop_and_gate', defaultOpening: 'teaser_loop', defaultCoverStyle: 'selective',
      defaultBranchPayoffs: ['shortcut', 'ability_gate', 'loot', 'lore'],
      defaultCraft: ['nonlinear-design', 'onboarding-and-teaching'],
      keywords: /银河|恶魔城|回环|捷径|能力锁|回溯|metroidvania|interconnected|backtrack|ability[- ]?gate/i,
    },
    extraction: {
      id: 'extraction', label: '搜打撤 / PvPvE 撤离', manualPath: 'level-design/genres/extraction.md',
      defaultPacing: 'risk_gradient', defaultOpening: 'hot_or_quiet_drop', defaultCoverStyle: 'tactical_dense',
      defaultBranchPayoffs: ['loot', 'extract', 'flank', 'intel'],
      defaultCraft: ['risk-reward', 'nonlinear-design'],
      keywords: /搜打撤|撤离|逃离|塔科夫|暗区|战利品|extraction|tarkov|pv?pve|exfil|loot[- ]?and[- ]?extract/i,
    },
    'narrative-exploration': {
      id: 'narrative-exploration', label: '叙事探索 / 步行模拟 / 氛围冒险', manualPath: 'level-design/genres/narrative-exploration.md',
      defaultPacing: 'emotional_arc', defaultOpening: 'atmosphere_hook', defaultCoverStyle: 'none',
      defaultBranchPayoffs: ['vista', 'lore', 'story_beat'],
      defaultCraft: ['environmental-storytelling', 'spatial-composition'],
      keywords: /叙事|步行模拟|剧情|探索|氛围|观景|沉浸|无战斗|narrative|walking[- ]?sim|story|exploration|atmospheric|zero[- ]?combat/i,
    },
  };

  const CRAFT_MODULES = {
    'spatial-composition': { path: 'level-design/craft/spatial-composition.md', keywords: /构图|尺度|压缩|释放|竖向|挑空|多层|中庭|architecture|composition|scale|vertical|compression/i },
    'visual-guidance': { path: 'level-design/craft/visual-guidance.md', keywords: /引导|地标|视线|迷路|affordance|sightline|landmark|guidance|leading[- ]?line|weenie/i },
    'combat-encounters': { path: 'level-design/craft/combat-encounters.md', keywords: /战斗|遭遇|交火|掩体|波次|boss|刷怪|combat|encounter|arena|cover|wave|flank/i },
    'player-psychology': { path: 'level-design/craft/player-psychology.md', keywords: /心理|恐惧|焦虑|好奇|疲劳|认知|情绪|psychology|fear|dread|cognitive|tension|emotion/i },
    'environmental-storytelling': { path: 'level-design/craft/environmental-storytelling.md', keywords: /叙事|环境叙事|氛围|线索|世界观|storytelling|environmental|lore|narrative|diegetic/i },
    'quest-and-pacing': { path: 'level-design/craft/quest-and-pacing.md', keywords: /节奏|任务|流程|高潮|喘息|冷开场|pacing|quest|mission|climax|breather|cold[- ]?open|QTE|弹雨|弹幕|陨石雨|跑酷|平台跳跃|特殊跳跃|追逐逃亡|特殊玩法/i },
    'onboarding-and-teaching': { path: 'level-design/craft/onboarding-and-teaching.md', keywords: /教学|新手|引导机制|四步|onboarding|teaching|tutorial|introduce|learn/i },
    'risk-reward': { path: 'level-design/craft/risk-reward.md', keywords: /风险|收益|回报|经济|战利品|支线|撤离|risk|reward|loot|economy|payoff|extract/i },
    'nonlinear-design': { path: 'level-design/craft/nonlinear-design.md', keywords: /非线性|回环|多路线|捷径|网状|箱庭|沙盒|nonlinear|loop|shortcut|hub|multi[- ]?path|sandbox/i },
    'natural-terrain': { path: 'level-design/craft/natural-terrain.md', keywords: /自然地形|自由地形|地形|地貌|溪谷|峡谷|山谷|山坡|坡地|林间|森林|河流|溪流|河岸|悬崖|坡道|坡面|洞穴|洞窟|不规则|曲线边界|桥梁|悬挑|terrain|landform|valley|creek|river|cliff|slope|hillside|cave|cavern|bridge|overhang|organic|heightfield|noisy[- ]?edge/i },
    'procedural-3d-art': { path: 'level-design/craft/procedural-3d-art.md', keywords: /程序化美术|程序化道具|程序化生成|枯树|废墟|祭坛|发光晶体|晶体|石笋|散布|实例化|环境美术|火盆|拱门|雕像|procedural[- ]?art|procedural[- ]?prop|foliage|tree|ruin|altar|crystal|scatter|instanced|brazier|statue|arch/i },
    'realtime-vfx': { path: 'level-design/craft/realtime-vfx.md', keywords: /实时特效|程序化特效|特效|粒子|魔法阵|符阵|雾效|薄雾|动态光源|光环|冲击波|轨迹|预警区|预警圈|余烬|vfx|particle|magic[- ]?circle|embers|fog|mist|aura|telegraph|ring[- ]?wave|beam/i },
    'interactive-cinematics': { path: 'level-design/craft/interactive-cinematics.md', keywords: /QTE|限时反应|过场|演出|镜头切换|时间轴|剧情节点|任务节点|剧情流程|字幕|运镜|分镜|sequencer|timeline|cutscene|cinematic|story[- ]?node|quest[- ]?flow|camera[- ]?cut|subtitle/i },
  };

  // Weighted genre detector (fixes regex-order bug where "horror puzzle with boss" was misclassified as ARPG).
  const GENRE_SCORE_RULES = {
    'isometric-arpg': { strong: /暗黑|斜俯视|等距视角|上帝视角|diablo|isometric[- ]?arpg|top[- ]?down[- ]?arpg|oblique[- ]?arpg/gi, medium: /刷怪|怪群|预警圈|割草|洞窟|溪谷|hack[- ]?and[- ]?slash|arpg/gi },
    horror: { strong: /恐怖|惊悚|生存恐怖|恐怖医院|horror|survival[- ]?horror|dread|claustrophob/gi, medium: /压抑|逃生|追逐|stalker|sanity/gi },
    puzzle: { strong: /解谜|谜题|推箱|压板|踏板|机关谜题|puzzle|sokoban|riddle|contraption|portal/gi, medium: /机关|光束|信号|switch|pressure[- ]?plate|crate/gi },
    stealth: { strong: /潜行|潜入|暗杀|视锥|渗透|stealth|infiltration|assassin|sneak/gi, medium: /巡逻|警报|哨兵|patrol|guard|vision[- ]?cone/gi },
    extraction: { strong: /搜打撤|撤离|塔科夫|暗区|extraction|tarkov|pv?pve|exfil/gi, medium: /战利品|loot[- ]?and[- ]?extract/gi },
    metroidvania: { strong: /银河恶魔城|银河|恶魔城|能力门控|能力锁|metroidvania|ability[- ]?gate/gi, medium: /回环|回溯|捷径|interconnected|backtrack/gi },
    'narrative-exploration': { strong: /叙事探索|剧情关卡|剧情流程|步行模拟|walking[- ]?sim|narrative[- ]?exploration|zero[- ]?combat|无战斗/gi, medium: /叙事|剧情|氛围|观景|沉浸|atmospheric|story/gi },
    'open-world': { strong: /开放世界|箱庭|大世界|open[- ]?world|overworld/gi, medium: /地标|据点|poi|sandbox|wilderness/gi },
    'fps-tps': { strong: /fps|tps|射击|枪战|爆破|三线|cover[- ]?shooter|3[- ]?lane/gi, medium: /掩体|pvp|竞技场|shooter|arena/gi },
    arpg: { strong: /arpg|类魂|魂系|action[- ]?rpg|hack[- ]?and[- ]?slash|souls[- ]?like/gi, medium: /动作|砍杀|地牢|副本|dungeon/gi, weak: /boss/gi },
  };

  const NEUTRAL_DESIGN_PROFILE = {
    id: 'general',
    label: '通用建筑与空间白盒 / General Spatial',
    manualPath: null,
    defaultPacing: 'freeform',
    defaultOpening: 'safe_teach',
    defaultCoverStyle: 'none',
    defaultBranchPayoffs: ['vista', 'shortcut', 'interaction', 'lore'],
    defaultCraft: [],
  };

  // Explicit genre detector: returns a GENRE_PROFILES key ONLY when explicitly stated or matched by rules;
  // returns null when no game genre is present (never forces fallback to ARPG on pure architecture/edits).
  function detectExplicitGenreId(textOrId) {
    const raw = String(textOrId || '').trim().toLowerCase();
    if (!raw || raw === 'general' || raw === 'unspecified') return null;
    if (GENRE_PROFILES[raw]) return raw;
    let bestId = null;
    let bestScore = 0;
    for (const [id, rules] of Object.entries(GENRE_SCORE_RULES)) {
      const sCount = (raw.match(rules.strong) || []).length;
      const mCount = (raw.match(rules.medium) || []).length;
      const wCount = rules.weak ? (raw.match(rules.weak) || []).length : 0;
      const score = sCount * 5 + mCount * 2 + wCount * 1;
      if (score > bestScore) {
        bestScore = score;
        bestId = id;
      }
    }
    if (bestId && bestScore > 0) return bestId;
    for (const profile of Object.values(GENRE_PROFILES)) {
      if (profile.keywords.test(raw)) return profile.id;
    }
    return null;
  }

  function detectGenreId(textOrId, { allowFallback = true } = {}) {
    const explicit = detectExplicitGenreId(textOrId);
    if (explicit) return explicit;
    return allowFallback ? 'arpg' : null;
  }

  function detectSecondaryGenres(text, primaryGenre) {
    const raw = String(text || '').trim().toLowerCase();
    if (!raw) return [];
    const hits = [];
    for (const [id, rules] of Object.entries(GENRE_SCORE_RULES)) {
      if (id === primaryGenre) continue;
      const sCount = (raw.match(rules.strong) || []).length;
      const mCount = (raw.match(rules.medium) || []).length;
      const score = sCount * 5 + mCount * 2;
      if (score >= 4) hits.push({ id, score });
    }
    hits.sort((a, b) => b.score - a.score);
    return hits.slice(0, 2).map(h => h.id);
  }

  function normalizeDesignIntent(raw = {}, fallbackBrief = '') {
    const src = raw && typeof raw === 'object' ? raw : {};
    const briefText = [src.genre, src.subgenre, ...(Array.isArray(src.secondaryGenres) ? src.secondaryGenres : []), src.goal, src.coreLoop, src.pacingProfile, src.openingStyle, ...(Array.isArray(src.targetEmotions) ? src.targetEmotions : []), fallbackBrief].filter(Boolean).join(' ');
    const explicitGenre = detectExplicitGenreId(src.genre || briefText);
    const genre = explicitGenre || NEUTRAL_DESIGN_PROFILE.id;
    const genreDetected = Boolean(explicitGenre);
    const secondaryGenres = Array.isArray(src.secondaryGenres) && src.secondaryGenres.length
      ? src.secondaryGenres.map(g => detectExplicitGenreId(g)).filter(g => g && g !== genre)
      : (genreDetected ? detectSecondaryGenres(briefText, genre) : []);
    const profile = (explicitGenre && GENRE_PROFILES[explicitGenre]) || NEUTRAL_DESIGN_PROFILE;

    let openingStyle = src.openingStyle || profile.defaultOpening;
    if (!src.openingStyle && /冷开场|开局高潮|开门杀|开局交火|落地刚枪|hot[- ]?drop|cold[- ]?open|in[- ]?medias[- ]?res|ambush[- ]?start/i.test(briefText)) {
      openingStyle = 'cold_open';
    }
    let pacingProfile = src.pacingProfile || profile.defaultPacing;
    if (!src.pacingProfile && /开局高潮|前置高潮|front[- ]?loaded|in[- ]?medias[- ]?res/i.test(briefText)) {
      pacingProfile = 'front_loaded';
    } else if (!src.pacingProfile && /持续压迫|全程高压|flat[- ]?dread|relentless|boss[- ]?rush|波次竞技/i.test(briefText)) {
      pacingProfile = 'flat_dread';
    } else if (!src.pacingProfile && /对称|pvp|竞技场|symmetric/i.test(briefText)) {
      pacingProfile = 'symmetric_pvp';
    }
    let combatCoverStyle = src.combatCoverStyle || profile.defaultCoverStyle;
    if (!src.combatCoverStyle && /空旷|无掩体|纯闪避|弹幕|bullet[- ]?hell|open[- ]?duel|no[- ]?cover/i.test(briefText)) {
      combatCoverStyle = 'minimal';
    }
    const combatFocus = src.combatFocus || (['general', 'narrative-exploration', 'puzzle'].includes(genre) ? 'none_or_light' : 'primary');
    const branchPayoffTypes = Array.isArray(src.branchPayoffTypes) && src.branchPayoffTypes.length
      ? src.branchPayoffTypes
      : profile.defaultBranchPayoffs;
    const acceptedHeuristics = Array.isArray(src.acceptedHeuristics)
      ? src.acceptedHeuristics.filter(item => item && typeof item.code === 'string' && item.code.trim()).map(item => ({
          code: item.code.trim(),
          rationale: String(item.rationale || 'Intentional creative override').trim(),
        }))
      : [];
    const appliedSkills = Array.isArray(src.appliedSkills)
      ? src.appliedSkills.filter(item => item && typeof item.skillId === 'string' && item.skillId.trim()).map(item => ({
          skillId: item.skillId.trim(),
          file: item.file ? String(item.file).trim() : null,
          section: item.section ? String(item.section).trim() : null,
          influence: String(item.influence || '').trim(),
        }))
      : [];

    return {
      schemaVersion: 2,
      genre,
      genreDetected,
      genreLabel: profile.label,
      secondaryGenres,
      subgenre: src.subgenre || null,
      goal: src.goal || String(fallbackBrief || '').trim() || `${profile.label} whitebox level`,
      playerCapabilities: Array.isArray(src.playerCapabilities) && src.playerCapabilities.length
        ? src.playerCapabilities
        : ['walk', 'sprint', 'interact_F', 'climb'],
      coreMechanics: Array.isArray(src.coreMechanics) ? src.coreMechanics : [],
      supportingMechanics: Array.isArray(src.supportingMechanics) ? src.supportingMechanics : [],
      targetEngine: src.targetEngine || null,
      coreLoop: src.coreLoop || null,
      targetEmotions: Array.isArray(src.targetEmotions) ? src.targetEmotions : [],
      topology: src.topology || null,
      pacingProfile,
      openingStyle,
      combatFocus,
      combatCoverStyle,
      branchPayoffTypes,
      keyConstraints: Array.isArray(src.keyConstraints) ? src.keyConstraints : [],
      creativeOverrides: Array.isArray(src.creativeOverrides) ? src.creativeOverrides : [],
      acceptedHeuristics,
      appliedSkills,
    };
  }

  // Upstream Awesome Gamedev Agent Skills semantic mapping hints (LLM semantic tags take priority; keywords are secondary).
  const UPSTREAM_SEMANTIC_RULES = [
    // Core disciplines (all 15 disciplines covered)
    { id: 'level-design', always: true, reason: 'Core engine-neutral level design, measured metrics, pacing, gating & playtest-by-proxy' },
    { id: 'puzzle', test: /解谜|推箱|压板|踏板|机关|权限|双因子|门禁|sokoban|puzzle|crate|plate|switch|mechanism|lock|keycard|access/i, reason: 'Discrete puzzle state resolution, deadlock avoidance, undo/reset & solver thinking' },
    { id: 'platformer', test: /跳跃|攀爬|平台|跑酷|二段跳|土狼|缓冲|梯子|外立面|jump|climb|mantle|platformer|coyote|ledge|gap|ladder/i, reason: 'Fixed-tick jump arc tuning, coyote time, jump buffer & measured gap reach (adapt 2D->3D)' },
    { id: 'physics-tuning', test: /物理|箱子|推动|搬运|堆叠|重量|重力|穿模|碰撞|physics|crate|push|carry|stack|weight|gravity|collision|tunnel/i, reason: 'Fixed timestep stability, tunnelling prevention, mass/weight & stack stability' },
    { id: 'input-systems', test: /按键|交互|输入|缓冲|手柄|键位|input|keybind|buffer|interact|carry|grab|rebind/i, reason: 'Action-mapped inputs, conflict-free keybinds, input buffering & responsiveness' },
    { id: 'game-ai', test: /潜行|巡逻|警报|视线|敌人|保安|守卫|追逐|寻路|暗杀|ai|stealth|patrol|alert|sight|chase|pathfind|npc|enemy|guard/i, reason: 'Enemy patrol, vision cones, alert states, pathfinding & tactical AI behavior' },
    { id: 'ai-behavior-trees-utility-ai', test: /行为树|效用|ai架构|boss阶段|多阶段|联防|小队|behavior[- ]?tree|utility[- ]?ai|state[- ]?tree|boss|squad/i, reason: 'Structured Behavior Trees / Utility AI for multi-phase bosses and squad tactics' },
    { id: 'camera-systems', test: /镜头|视角|框景|俯视|斜俯视|等距|第一人称|第三人称|中庭|挑空|观察|过场|演出|运镜|camera|fov|framing|overlook|vista|isometric|cutscene|cinematic/i, reason: 'Camera framing, isometric/FP camera decoupling, cutscene transitions & spatial readability' },
    { id: 'game-feel', test: /手感|反馈|打击感|震撼|提示|前兆|预警|闪避|翻滚|攻击|feel|juice|feedback|telegraph|dodge|combat/i, reason: 'Telegraphing, tactile combat feedback, dodge/attack responsiveness & hit readability' },
    { id: 'dialogue-systems', test: /对话|叙事|剧情|任务线|任务节点|字幕|演出|播报|线索|dialogue|narrative|story|branching|subtitle|cutscene/i, reason: 'Interactive narrative triggers, dialogue pacing, subtitles & story flow beats' },
    { id: 'procedural-gen', test: /程序化|随机生成|自然地形|噪声|地貌|溪谷|洞穴|pcg|procedural|generator|terrain|noise|cave|valley/i, reason: 'Procedural terrain & asset generation boundaries vs authored pacing beats' },
    { id: 'game-ui-ux', test: /ui|hud|提示|引导|新手|可读性|标识|导视|ux|onboarding|prompt|signpost/i, reason: 'Diegetic prompts, HUD clarity & cognitive load management' },
    { id: 'audio-design', test: /声音|音效|听觉|脚步声|声源|警报声|混音|audio|sound|footstep|acoustic|ambience|sfx/i, reason: 'Spatial audio cues, sound-based stealth telegraphing & ambience layering' },
    { id: 'save-systems', test: /存档|检查点|进度|回溯|checkpoint|save[- ]?system|persistence|autosave/i, reason: 'Checkpoint placement, state persistence & fail-forward recovery design' },
    { id: 'performance-optimization', test: /性能|帧率|遮挡剔除|合批|优化|大地图|粒子|散布|实例化|fps[- ]?drop|performance|occlusion|culling|lod|draw[- ]?call|instanced|particle/i, reason: 'Instancing, particle budgets, occlusion portals & geometry optimization' },
    { id: 'shader-programming', test: /材质|着色器|光照|雾效|轮廓|特效|粒子|魔法阵|发光|shader|glsl|hlsl|lighting|fog|rim|outline|vfx|emissive/i, reason: 'Readable VFX shaders, lighting contrast & material silhouettes' },
    { id: 'create-game-assets', test: /白盒转正式|美术|程序化道具|资产|模块化|套件|枯树|祭坛|废墟|晶体|asset|modular[- ]?kit|trim[- ]?sheet|prop|foliage|altar|ruin|crystal/i, reason: 'Modular kit metrics, procedural 3D props & visual-vs-collision asset discipline' },
    { id: 'threejs-scene-setup', test: /three\.?js|webgl|3d.*渲染|地形网格|独立.*html|scene[- ]?setup|buffergeometry|instancedmesh/i, reason: 'Three.js scene, camera, lighting & geometry setup (adapt r18x refs to vendor r128)' },
    { id: 'threejs-materials-lighting', test: /three\.?js|材质|动态光源|发光|雾效|程序化美术|特效|pbr|material|pointlight|emissive/i, reason: 'Three.js materials, emissive glow & dynamic lighting (adapt r18x refs to vendor r128)' },
    // Genre skills (all 9 upstream genres covered)
    { id: 'fps-shooter', test: /fps|tps|射击|枪战|掩体|爆破|三线|shooter|gunplay|cover|sightline/i, reason: 'Shooter sightlines, cover cadence, weapon ranges & lane geometry' },
    { id: 'rpg', test: /rpg|arpg|任务|剧情|职业|成长|战利品|地下城|副本|quest|loot|dungeon/i, reason: 'Quest structure, encounter scaling & progression pacing' },
    { id: 'roguelike', test: /肉鸽|随机|地牢|波次|房间模板|roguelike|roguelite|procedural[- ]?room/i, reason: 'Room templates, run escalation & risk-reward room choice' },
    { id: 'survival-crafting', test: /生存|搜打撤|资源|匮乏|逃生|撤离|survival|scavenge|extraction|resource|exfil/i, reason: 'Resource scarcity loops, safe zones & high-stakes extraction curves' },
    { id: 'tower-defense', test: /塔防|路线防守|波次路径|防线|tower[- ]?defense|lane[- ]?maze|chokepoint[- ]?defense/i, reason: 'Lane routing, maze chokepoint geometry & wave escalation pacing' },
    { id: 'card-game', test: /卡牌|构筑|回合策略|card[- ]?game|deckbuild/i, reason: 'Decision-space economy & tactical encounter structure' },
    { id: 'visual-novel', test: /视觉小说|分支剧情|文字冒险|visual[- ]?novel|choice[- ]?driven/i, reason: 'Branching narrative states, choice consequences & beat pacing' },
    // Workflow skills
    { id: 'game-docs', test: /文档|策划案|gdd|设计说明|方案书|design[- ]?doc|spec[- ]?sheet/i, reason: 'Concise one-page GDD & level beat documentation structure' },
    { id: 'prototype-fast', test: /原型|灰盒|快速验证|最小可玩|mvp|prototype|greybox|whitebox|blockout/i, reason: 'Fast playable greybox validation loops & cutting scope to core fun' },
    { id: 'game-jam', test: /game[- ]?jam|极限开发|短周期|48小时/i, reason: 'Tight-scope level prototyping under deadline constraints' },
    // Engine handoff skills (specific sub-topics listed BEFORE generic engine defaults; specific:true only activates when test matches)
    { id: 'unity-csharp-scripting', engine: 'unity', specific: true, test: /unity.*(?:c#|script|脚本|逻辑|交互)|(?:c#|脚本).*unity/i, reason: 'Unity C# gameplay scripts to restore exported whitebox triggers & state links' },
    { id: 'unity-scriptableobjects', engine: 'unity', specific: true, test: /unity.*(?:data|config|scriptable|数据|配置)/i, reason: 'Data-driven ScriptableObject setup for level triggers & enemy configs' },
    { id: 'unity-animation', engine: 'unity', specific: true, test: /unity.*(?:anim|动画|门动画)/i, reason: 'Animator setup for sliding doors, switches & character traversal' },
    { id: 'unity-physics', engine: 'unity', test: /unity/i, reason: 'Unity Collider/Rigidbody/Trigger binding for exported whitebox' },
    { id: 'unity-navmesh', engine: 'unity', test: /unity/i, reason: 'Unity NavMesh baking & obstacle carving for exported doors/crates' },
    { id: 'unity-input-system', engine: 'unity', test: /unity/i, reason: 'Unity Input System bindings for F/E/G/Space controls' },
    { id: 'unreal-cpp-gameplay', engine: 'unreal', specific: true, test: /(?:unreal|\bue\b|ue5).*(?:c\+\+|cpp|代码)/i, reason: 'UE5 C++ gameplay actor architecture for custom level mechanics' },
    { id: 'unreal-enhanced-input', engine: 'unreal', specific: true, test: /(?:unreal|\bue\b|ue5).*(?:input|输入|按键)/i, reason: 'UE5 Enhanced Input mapping for stealth, climb & interaction verbs' },
    { id: 'unreal-blueprints', engine: 'unreal', test: /unreal|\bue\b|ue5/i, reason: 'Unreal Blueprint event/trigger restoration for exported whitebox' },
    { id: 'unreal-behavior-trees', engine: 'unreal', test: /unreal|\bue\b|ue5/i, reason: 'Unreal AI Behavior Tree & EQS setup for patrols & alerts' },
    { id: 'godot-signals-groups', engine: 'godot', specific: true, test: /godot.*(?:signal|trigger|信号|事件)/i, reason: 'Godot typed signals & groups for wiring switches, plates & doors' },
    { id: 'godot-nodes-scenes', engine: 'godot', specific: true, test: /godot.*(?:scene|node|场景|节点)/i, reason: 'Godot reusable scene composition for modular whitebox rooms & doors' },
    { id: 'godot-3d-essentials', engine: 'godot', test: /godot/i, reason: 'Godot 3D CSG/StaticBody/CharacterBody whitebox workflow' },
    { id: 'godot-physics', engine: 'godot', test: /godot/i, reason: 'Godot 3D CharacterBody3D/RigidBody3D & fixed physics tick' },
    { id: 'threejs-materials-lighting', engine: 'threejs', specific: true, test: /(?:three\.?js|webgl).*(?:light|mat|材质|光照)/i, reason: 'Three.js PBR materials & readable greybox lighting setup' },
    { id: 'threejs-gltf-loading', engine: 'threejs', test: /three\.?js|webgl|glb.*加载/i, reason: 'Loading exported whitebox .glb into Three.js scenes with proper lighting' },
    { id: 'threejs-scene-setup', engine: 'threejs', test: /three\.?js|webgl/i, reason: 'Three.js 3D scene camera, lighting & interactive loop setup' },
    { id: 'roblox-physics', engine: 'roblox', test: /roblox/i, reason: 'Roblox 3D spatial queries, assemblies & character traversal' },
    { id: 'roblox-studio-workflow', engine: 'roblox', test: /roblox/i, reason: 'Roblox Studio / Rojo level assembly workflow' },
  ];

  // Multi-facet Agent-First Skill Router:
  // Uses structured semanticClassification supplied by the active Agent's own reasoning (zero extra LLM calls).
  // When absent, falls back transparently to a rule-based weighted keyword matcher (explicitly labeled
  // 'heuristic_keyword_fallback'—never misrepresented as an independent LLM classifier).
  const ARCHITECTURE_SECTIONS = {
    spatial: ['craft/spatial-composition.md', 'Circulation and thresholds'],
    ontology: ['references/architectural-grammar.md', 'Spatial ontology'],
    walls: ['references/architectural-grammar.md', 'Walls and boundaries'],
    openings: ['references/architectural-grammar.md', 'Doors and windows'],
    roof: ['references/architectural-grammar.md', 'Roofs and floors'],
    vertical: ['references/architectural-grammar.md', 'Vertical relationships and scale'],
    worship: ['references/building-types.md', 'Worship'],
    offices: ['references/building-types.md', 'Offices and light wells'],
    atria: ['references/building-types.md', 'Atria and galleries'],
    industry: ['references/building-types.md', 'Industry and research'],
    healthcare: ['references/building-types.md', 'Healthcare'],
    public: ['references/building-types.md', 'Public interiors and plazas'],
    wholeReview: ['references/architectural-validation.md', 'Whole-building review'],
    enclosureReview: ['references/architectural-validation.md', 'Roof and enclosure review'],
    openingReview: ['references/architectural-validation.md', 'Opening review'],
    fields: ['references/spec-and-patch.md', '4b. Architecture:'],
  };

  // Unified task-scope & architectural-facet classifier shared by routeArchitectureSections and routeSkillsSemantic.
  // Scopes: 'property_edit' | 'component_edit' | 'local_mechanism_edit' | 'full_level_design' | 'full_review'
  function classifyTaskScope(req = {}, stage = 'plan', sc = null) {
    const normalize = value => typeof value === 'string' ? value.slice(0, 8000).toLowerCase().replace(/[_-]+/g, ' ') : '';
    const brief = normalize(req.brief || req.designGoal || req.goal);
    const focus = (Array.isArray(sc?.focusAreas) ? sc.focusAreas : []).slice(0, 64).map(normalize).join(' ');
    const combined = `${brief} ${focus}`.trim();
    const facetRules = {
      walls: /墙高|墙体|墙壁|矮墙|隔墙|围墙|墙面|墙|栏杆|围合边界|wallheight|edgeoverrides|openedges|\bwalls?\b|\bboundar(?:y|ies)\b|\bparapets?\b|\brailings?\b/,
      openings: /门窗|窗户|窗洞|窗台|窗楣|窗宽|窗高|单窗|一扇窗|开窗|加窗|改窗|门洞|门扇|门高|门宽|门口|\bdoors?\b|\bwindows?\b|\bopenings?\b|\bfenestration\b/,
      roof: /屋顶|房顶|顶棚|室内顶|顶部结构|房间顶部|顶盖|天花板|吊顶|屋面|封顶|楼板|roofcoverage|ceilingheight|\broofs?\b|\bceilings?\b|\bslabs?\b|\broofing\b|\boverhead (?:structure|cover|enclosure)\b/,
      vertical: /多层|跨层|竖向|层间|挑空|层高|高差|剖面|楼梯布局|楼梯组织|\bvertical\b|\bmulti (?:storey|story|floor|level)\b|\bmezzanines?\b|\bsectional\b|\bfloor heights?\b/,
      spatial: /动线|流线|空间组织|空间布局|空间感|空间结构|平面布局|楼层布局|多层布局|空间构成|过渡空间|室内外过渡|室内外衔接|门廊|出入口组织|视线通廊|连廊|\bcirculation\b|\bspatial\b|\broom layout\b|\bfloor plan\b|\bthresholds?\b|\bporch(?:es)?\b|\bvestibules?\b|\bindoor outdoor transition\b/,
      ontology: /空间本体|空间类型|室内外|半开放|spacetype|\bontology\b|\bspace types?\b|\bindoor outdoor\b/,
    };
    const typeRules = {
      worship: /教堂|礼拜堂|圣堂|神庙|寺庙|\bworship\b|\bchurch\b|\bcathedral\b|\bchapel\b|\btemple\b|\bbasilica\b/,
      offices: /办公|写字楼|总部|大楼|大厦|企业|会议室|\boffices?\b|\bworkplaces?\b|\bheadquarters?\b|\bcorporate\b|\bhq\b/,
      industry: /工厂|工业|厂房|仓库|装卸区|装卸台|研究所|实验室|科研|车间|机房|地堡|\bindustry\b|\bindustrial\b|\bfactor(?:y|ies)\b|\bwarehouses?\b|\bloading docks?\b|\bresearch\b|\blaborator(?:y|ies)\b|\bfacilit(?:y|ies)\b|\bserver room\b/,
      healthcare: /医院|医疗|诊所|病房|\bhealthcare\b|\bhospitals?\b|\bclinics?\b/,
      atria: /中庭|天井|光井|回廊|画廊|展廊|美术馆|博物馆|\batri(?:um|a)\b|\blight wells?\b|\bgaller(?:y|ies)\b|\bmuseums?\b/,
      public: /公共大厅|公共建筑|公共室内|门厅|大堂|图书馆|广场|车站|会展|商场|航站楼|展馆|\bpublic interiors?\b|\bplazas?\b|\blobb(?:y|ies)\b|\blibrar(?:y|ies)\b|\bcivic buildings?\b|\bpublic halls?\b|\bterminals?\b|\bconcourses?\b/,
    };
    const match = (rules, text) => Object.keys(rules).filter(key => rules[key].test(text));
    const briefWithoutGameplayWindows = brief.replace(/\b(?:timing|attack|dodge|parry|input|damage|spawn|invulnerability|skill|combo|hit) windows?\b/g, '');
    const semanticFacets = match(facetRules, focus);
    let facets = semanticFacets.length ? semanticFacets : match(facetRules, briefWithoutGameplayWindows);
    const specificWallWork = /墙高|墙(?:体)?的?(?:高度|厚度|长度|类型)|矮墙|围墙|栏杆|wallheight|edgeoverrides|openedges|\bwall (?:height|thickness|material|length|type)\b|\b(?:raise|lower|remove|replace) (?:the |a )?walls?\b/.test(brief);
    if (facets.includes('openings') && facets.includes('walls') && facetRules.openings.test(briefWithoutGameplayWindows) && facetRules.walls.test(brief) && !specificWallWork) {
      facets = facets.filter(facet => facet !== 'walls');
    }
    const semanticTypes = match(typeRules, focus);
    const types = semanticTypes.length ? semanticTypes : match(typeRules, brief);
    const isReview = ['review', 'critic'].includes(stage) || /检查|审查|核查|复核|评审|\b(?:review|audit|inspect|verify|check|critique)\b/.test(brief);
    const creationStage = stage === 'plan' || stage === 'build';
    const newCue = /新建|创建|生成|新做|重做|重构|从零|设计(?:一座|一栋|一间|一个|一套|一张|关卡|地图|建筑)?|\b(?:create|generate|build|design|redesign|overhaul)\s+(?:a|an|new|the)\b|\bdesign\s+(?:a|an)\b/.test(brief);
    const editCue = /修改|调整|修复|删除|删掉|添加|增加|加一|加个|补上|补个|改成|改为|改高|改低|改宽|改窄|调快|调慢|调高|调低|加高|降低|增高|挪动|移动|加窗|补窗|换个|换一|\b(?:change|adjust|edit|raise|lower|replace|patch|fix|modify|resize|add|remove|tweak|tune|set|move|update)\b/.test(brief);
    const layoutOverhaulCue = /整栋|整座|整图|全图|整个建筑|整体建筑|空间布局|平面布局|楼层布局|多层布局|动线|流线|重构|改造|大改|升级|\b(?:whole building|entire building|floor plan|room layout|spatial layout|circulation|overhaul|redesign)\b/.test(combined);
    const isNew = creationStage && !isReview && (newCue || !editCue);
    const broadArchitecture = /建筑|室内|室外|围合|\barchitecture\b|\bbuildings?\b|\benclosure\b|\binteriors?\b/.test(combined) || types.length > 0;
    const gameplayFocus = /敌人|守卫|保安|怪物|触发器|触发规则|压板|踏板|推箱|箱子|机关|门禁|战斗|伤害|技能|巡逻|移动速度|警报|视锥|\b(?:enem(?:y|ies)|guards?|npcs?|triggers?|events?|combat|damage|skills?|patrol|pressure plates?|crates?|puzzle mechanics|gameplay)\b/.test(combined);
    const singlePropertyCue = /速度|移速|巡逻速度|血量|生命值|伤害|视角|视野角度|视野距离|视距|延迟|冷却|重量|半径|步高|重力|名字|名称|标题|颜色|朝向|\b(?:speed|hp|health|damage|angle|range|delay|weight|radius|gravity|name|title|color|facing)\b/.test(brief);
    const architectureReview = /建筑(?:合理性|审查|结构|构造|空间|布局)|\b(?:architectural review|architecture review|whole building review|building structure|spatial layout)\b/.test(combined);
    const spatialEditCue = /布局|空间|动线|流线|楼层|多层|改造|重构|升级|\blayout\b|\bfloor plan\b|\bspatial\b|\bcirculation\b|\bredesign\b|\boverhaul\b/.test(combined);
    const openingGeometry = /门洞|窗洞|窗户|一扇窗|单窗|门宽|窗宽|门高|窗高|窗台|门窗构造|开窗|加窗|改窗|安装窗|添加窗|\b(?:width|height|sill|geometry|fenestration|frame)\b|\b(?:add|insert|place|resize|widen|remove|replace|edit|modify|adjust) (?:a |an |the |this )?(?:doors?|windows?|openings?)\b/.test(brief);
    const incidentalOpening = !semanticFacets.length && facets.length === 1 && facets[0] === 'openings' && !openingGeometry;
    const wholeCue = /整栋|整座|整图|全图|整个建筑|整体建筑|建筑整体|\bwhole building\b|\bentire building\b|\bfull architecture\b|\bwhole map\b/.test(combined);
    const whole = isReview && (wholeCue && (broadArchitecture || facets.length > 0) || broadArchitecture && !facets.length);
    const narrowArchOnly = facets.length > 0 && facets.every(f => ['openings', 'walls', 'roof'].includes(f)) && !incidentalOpening && !layoutOverhaulCue && !wholeCue;

    let taskScope = 'full_level_design';
    if (isReview) {
      if (whole || stage === 'critic' || wholeCue || (!narrowArchOnly && !singlePropertyCue && !editCue)) {
        taskScope = 'full_review';
      } else if (narrowArchOnly) {
        taskScope = 'component_edit';
      } else {
        taskScope = singlePropertyCue ? 'property_edit' : 'local_mechanism_edit';
      }
    } else if ((editCue || stage === 'patch') && !newCue && !layoutOverhaulCue) {
      if (narrowArchOnly) {
        taskScope = 'component_edit';
      } else if (singlePropertyCue && !facets.includes('spatial') && !facets.includes('vertical')) {
        taskScope = 'property_edit';
      } else if (gameplayFocus || stage === 'patch') {
        taskScope = 'local_mechanism_edit';
      } else if (facets.length > 0) {
        taskScope = 'component_edit';
      } else {
        taskScope = 'property_edit';
      }
    } else {
      taskScope = 'full_level_design';
    }

    return {
      taskScope,
      brief,
      focus,
      combined,
      facets,
      semanticFacets,
      types,
      semanticTypes,
      isReview,
      isNew,
      newCue,
      editCue,
      layoutOverhaulCue,
      broadArchitecture,
      gameplayFocus,
      singlePropertyCue,
      architectureReview,
      spatialEditCue,
      incidentalOpening,
      wholeCue,
      whole,
    };
  }

  function routeArchitectureSections(req, stage, sc, precomputedScope = null) {
    const info = precomputedScope || classifyTaskScope(req, stage, sc);
    const {
      brief, focus, facets, types, semanticTypes,
      isReview, isNew, broadArchitecture, gameplayFocus,
      architectureReview, spatialEditCue, incidentalOpening, whole, taskScope,
    } = info;
    if (taskScope === 'property_edit') return [];
    if (!isNew && gameplayFocus && !architectureReview && !(types.length > 0 && spatialEditCue) && (!facets.length || incidentalOpening)) return [];
    if (!isNew && /\bnon architecture\b|\bno architecture\b|非建筑/.test(focus)) return [];

    const selected = new Map();
    const add = (key, reason) => {
      const [file, section] = ARCHITECTURE_SECTIONS[key];
      const path = 'level-design/' + file;
      if (!selected.has(key)) selected.set(key, { id: path, path, section, reason, source: 'workbench' });
    };
    const typeSpecificLayout = (facets.includes('spatial') || facets.includes('vertical') || spatialEditCue) && types.length > 0;
    const addBuildingTypes = () => {
      if ((isNew || typeSpecificLayout || whole) && types.length && taskScope !== 'component_edit') {
        const primaryType = types.find(type => type !== 'atria' && type !== 'public') || types[0];
        add(primaryType, 'Building program selected for this request');
        const explicitAtria = semanticTypes.includes('atria') || /中庭|天井|光井|回廊|\batri(?:um|a)\b|\blight wells?\b|\b(?:upper|ring|wraparound|perimeter) galler(?:y|ies)\b/.test(brief);
        const explicitPublic = semanticTypes.includes('public') || /公共广场|公共大厅|公共室内|\bpublic interiors?\b|\bplazas?\b/.test(brief);
        const spatialType = ['atria', 'public'].find(type => type !== primaryType && (type === 'atria' ? explicitAtria : explicitPublic));
        if (spatialType) add(spatialType, 'Explicit shared-space or gallery relationship in this building');
      }
    };

    if (whole) {
      // Review priority: whole-building checklist -> building type -> explicitly requested review checklists & facets -> general background
      add('wholeReview', 'Whole-building review');
      addBuildingTypes();
      for (const facet of facets) {
        if (facet === 'roof' || facet === 'walls') add('enclosureReview', 'Targeted roof and enclosure review');
        if (facet === 'openings') add('openingReview', 'Targeted opening review');
        add(facet, 'Targeted architecture focus');
      }
      add('ontology', 'Foundational spatial ontology and construction relationships');
      add('spatial', 'Spatial composition for the whole design');
      for (const fallbackFacet of ['walls', 'openings', 'roof', 'vertical']) {
        add(fallbackFacet, 'Whole-building component coverage');
        if (fallbackFacet === 'roof' || fallbackFacet === 'walls') add('enclosureReview', 'Targeted roof and enclosure review');
        if (fallbackFacet === 'openings') add('openingReview', 'Targeted opening review');
      }
    } else {
      if (isNew) {
        add('ontology', 'Foundational spatial ontology and construction relationships');
        add('spatial', 'Spatial composition for the whole design');
      }
      addBuildingTypes();
      for (const facet of facets) {
        add(facet, 'Targeted architecture focus');
        if (facet === 'vertical' || facet === 'spatial') {
          add('ontology', 'Spatial relationships across the edited layout');
          if (facet === 'vertical') add('spatial', 'Circulation across levels');
        }
        if (isReview && (facet === 'roof' || facet === 'walls')) add('enclosureReview', 'Targeted roof and enclosure review');
        if (isReview && facet === 'openings') add('openingReview', 'Targeted opening review');
      }
    }
    if (!selected.size && !isReview && broadArchitecture && /布局|组织|\blayout\b/.test(brief)) {
      add('ontology', 'Spatial relationships in the edited layout');
      add('spatial', 'Targeted layout and circulation');
    }
    if (selected.size && /字段|数据规范|ai map spec|\bschema\b|\bfield contract\b|\b4b\b/.test(brief + ' ' + focus)) {
      add('fields', 'Requested architectural field contract');
    }
    return [...selected.values()];
  }

  function routeSkillsSemantic(request = {}, opts = {}) {
    const req = typeof request === 'string' ? { brief: request } : (request && typeof request === 'object' ? request : {});
    const sc = req.semanticClassification && typeof req.semanticClassification === 'object' ? req.semanticClassification : null;
    const stage = opts.stage || req.stage || 'plan';
    const deepResearch = Boolean(opts.deepResearch || req.deepResearch);
    const maxCraft = Math.max(1, Math.min(deepResearch ? 4 : 2, opts.maxCraft || 2));
    const maxUpstream = Math.max(1, Math.min(deepResearch ? 8 : 4, opts.maxUpstream || 4));

    const explicitPrimary = sc?.primaryGenre || req.primaryGenre || null;
    const explicitSecondaries = Array.isArray(sc?.secondaryGenres) ? sc.secondaryGenres
      : (Array.isArray(req.secondaryGenres) ? req.secondaryGenres : []);
    const explicitCoreMech = Array.isArray(sc?.coreMechanics) ? sc.coreMechanics
      : (Array.isArray(sc?.mechanics) ? sc.mechanics
        : (Array.isArray(req.coreMechanics) ? req.coreMechanics : []));
    const explicitSupportMech = Array.isArray(sc?.supportingMechanics) ? sc.supportingMechanics
      : (Array.isArray(req.supportingMechanics) ? req.supportingMechanics : []);
    const explicitFocus = Array.isArray(sc?.focusAreas) ? sc.focusAreas : [];
    const explicitUpstream = Array.isArray(sc?.requestedUpstreamSkills) ? sc.requestedUpstreamSkills
      : (Array.isArray(req.requestedUpstreamSkills) ? req.requestedUpstreamSkills : []);
    const hasAgentSemantic = Boolean(sc || explicitPrimary || explicitUpstream.length || explicitCoreMech.length);

    const DEFAULT_PLAYER_CAPS = new Set(['walk', 'sprint', 'interact_f', 'climb']);
    const nonDefaultCaps = Array.isArray(req.playerCapabilities)
      ? req.playerCapabilities.filter(c => typeof c === 'string' && !DEFAULT_PLAYER_CAPS.has(c.toLowerCase()))
      : [];
    const combinedText = [
      req.brief,
      req.designGoal,
      req.goal,
      explicitPrimary,
      req.genre,
      ...explicitSecondaries,
      ...explicitCoreMech,
      ...explicitSupportMech,
      ...explicitFocus,
      ...nonDefaultCaps,
      sc?.reasoning,
      req.targetEngine,
      req.coreLoop,
      ...(Array.isArray(req.targetEmotions) ? req.targetEmotions : []),
    ].filter(Boolean).join(' ');

    const scopeInfo = classifyTaskScope(req, stage, sc);
    const taskScope = scopeInfo.taskScope;
    const archSections = routeArchitectureSections(req, stage, sc, scopeInfo);

    const intent = normalizeDesignIntent({
      ...req,
      genre: explicitPrimary || req.genre,
      secondaryGenres: explicitSecondaries.length ? explicitSecondaries : req.secondaryGenres,
      coreMechanics: explicitCoreMech.length ? explicitCoreMech : req.coreMechanics,
      supportingMechanics: explicitSupportMech.length ? explicitSupportMech : req.supportingMechanics,
      goal: req.designGoal || req.goal,
    }, combinedText);

    const genreDetected = Boolean(intent.genreDetected);
    const primaryProfile = (genreDetected && GENRE_PROFILES[intent.genre]) || NEUTRAL_DESIGN_PROFILE;
    const secondaryProfiles = genreDetected
      ? (intent.secondaryGenres || []).map(g => GENRE_PROFILES[g]).filter(Boolean).slice(0, deepResearch ? 3 : 2)
      : [];

    // Narrow edits (property_edit / component_edit / local_mechanism_edit) MUST NOT dump full genre playbooks
    // unless explicitly forced via deepResearch or explicit semantic primaryGenre.
    const isNarrowScope = ['property_edit', 'component_edit', 'local_mechanism_edit'].includes(taskScope);
    const allowPlaybooks = !isNarrowScope || deepResearch || Boolean(explicitPrimary);
    const NEXTGEN_CRAFT_IDS = ['natural-terrain', 'procedural-3d-art', 'realtime-vfx', 'interactive-cinematics'];
    const workbenchModules = [];
    if (allowPlaybooks) {
      if (genreDetected && primaryProfile.manualPath) {
        workbenchModules.push({ role: 'primary_genre', id: primaryProfile.id, path: primaryProfile.manualPath, reason: `Primary genre playbook (${primaryProfile.label})` });
      }
      for (const sp of secondaryProfiles) {
        workbenchModules.push({ role: 'secondary_genre', id: sp.id, path: sp.manualPath, reason: `Secondary genre blend (${sp.label})` });
      }
      const matchedCraft = [];
      for (const [id, mod] of Object.entries(CRAFT_MODULES)) {
        // Pure architecture/building design without explicit genre should not pull in combat-encounters
        if (!genreDetected && id === 'combat-encounters') continue;
        if (mod.keywords.test(combinedText)) matchedCraft.push(id);
      }
      if (genreDetected) {
        for (const defId of primaryProfile.defaultCraft) {
          if (!matchedCraft.includes(defId)) matchedCraft.push(defId);
        }
        for (const sp of secondaryProfiles) {
          for (const defId of sp.defaultCraft) {
            if (!matchedCraft.includes(defId)) matchedCraft.push(defId);
          }
        }
      }
      const explicitNextGenHits = matchedCraft.filter(id => NEXTGEN_CRAFT_IDS.includes(id));
      const orderedCraft = [...explicitNextGenHits, ...matchedCraft.filter(id => !NEXTGEN_CRAFT_IDS.includes(id))];
      const craftCap = Math.max(maxCraft, Math.min(4, explicitNextGenHits.length + 1));
      for (const id of orderedCraft.slice(0, craftCap)) {
        workbenchModules.push({ role: 'craft', id, path: CRAFT_MODULES[id].path, reason: `Targeted craft module (${id})` });
      }
    } else if (taskScope !== 'property_edit') {
      // Narrow local edits targeting terrain / procedural art / VFX / cutscenes still route only the matched next-gen craft modules.
      for (const id of NEXTGEN_CRAFT_IDS) {
        const mod = CRAFT_MODULES[id];
        if (mod && mod.keywords.test(combinedText)) {
          workbenchModules.push({ role: 'craft', id, path: mod.path, reason: `Targeted local craft module (${id})` });
        }
      }
    }

    // Upstream skill recommendations (Agent-supplied semantic selection first, then scope-aware rule cues)
    const upstreamSet = new Map();
    const targetEngine = String(req.targetEngine || intent.targetEngine || '').toLowerCase();
    for (const sid of explicitUpstream) {
      if (typeof sid === 'string' && sid.trim()) {
        upstreamSet.set(sid.trim(), {
          id: sid.trim(),
          source: 'agent_semantic',
          reason: sc?.reasoning || req.rationale || 'Explicitly selected by active Agent semantic classification',
        });
      }
    }
    const skipAutoUpstream = (taskScope === 'property_edit' || taskScope === 'component_edit') && !targetEngine && !deepResearch;
    const pureArchitectureNoGameplay = archSections.length > 0 && !genreDetected && !scopeInfo.gameplayFocus && !targetEngine && !explicitCoreMech.length && !explicitUpstream.length;
    if (!skipAutoUpstream && !pureArchitectureNoGameplay) {
      for (const rule of UPSTREAM_SEMANTIC_RULES) {
        if (upstreamSet.has(rule.id)) continue;
        if (rule.engine) {
          if (rule.specific) {
            if (rule.test && rule.test.test(combinedText)) {
              upstreamSet.set(rule.id, { id: rule.id, source: targetEngine.includes(rule.engine) ? 'engine_match' : 'keyword_fallback', reason: rule.reason });
            }
          } else if (targetEngine && targetEngine.includes(rule.engine)) {
            upstreamSet.set(rule.id, { id: rule.id, source: 'engine_match', reason: rule.reason });
          } else if (rule.test && rule.test.test(combinedText)) {
            upstreamSet.set(rule.id, { id: rule.id, source: 'keyword_fallback', reason: rule.reason });
          }
          continue;
        }
        if (rule.always) {
          if (taskScope === 'full_level_design' || (taskScope === 'full_review' && (genreDetected || scopeInfo.gameplayFocus))) {
            upstreamSet.set(rule.id, { id: rule.id, source: 'core_baseline', reason: rule.reason });
          }
          continue;
        }
        if (rule.test && rule.test.test(combinedText)) {
          upstreamSet.set(rule.id, {
            id: rule.id,
            source: hasAgentSemantic ? 'mechanic_facet_cue' : 'keyword_fallback',
            reason: rule.reason,
          });
        }
      }
    }

    const effectiveUpstreamCap = taskScope === 'local_mechanism_edit' ? Math.min(2, maxUpstream) : maxUpstream;
    const recommendedUpstream = [...upstreamSet.values()].slice(0, effectiveUpstreamCap);
    const stageRefs = [];
    if (stage === 'plan') stageRefs.push('level-design/references/design-intent-and-rules.md');
    else if (stage === 'build' || stage === 'patch') stageRefs.push('level-design/references/spec-and-patch.md', 'level-design/references/gameplay-mechanics-and-metrics.md');
    else if (stage === 'critic' || stage === 'review') stageRefs.push('level-design/references/design-critic.md');

    const classificationSource = hasAgentSemantic ? 'agent_semantic' : 'heuristic_keyword_fallback';
    return {
      classificationSource,
      routingMode: hasAgentSemantic ? 'agent_semantic_routing' : 'heuristic_keyword_fallback',
      classificationNote: hasAgentSemantic
        ? 'Routed from structured semanticClassification supplied by the active Agent (no extra LLM call).'
        : 'Rule-based weighted keyword fallback (NOT an independent LLM classifier). For highest accuracy, pass semanticClassification from the active Agent reasoning.',
      taskScope,
      genreDetected,
      explicitGenre: genreDetected ? primaryProfile.id : null,
      agentReasoning: sc?.reasoning || null,
      genre: primaryProfile.id,
      genreLabel: primaryProfile.label,
      secondaryGenres: secondaryProfiles.map(s => s.id),
      coreMechanics: intent.coreMechanics,
      supportingMechanics: intent.supportingMechanics,
      playerCapabilities: intent.playerCapabilities,
      targetEngine: targetEngine || null,
      stage,
      deepResearch,
      recommendedManuals: workbenchModules.slice(0, deepResearch ? 6 : 4),
      recommendedUpstreamSkills: recommendedUpstream,
      recommendedSections: archSections,
      stageReferences: stageRefs,
      tokenNote: 'Recommendations are NOT reads. Local manual paths may be used as skillId with listSections or a targeted section; upstream skill IDs remain supported. Actual automatic slices are reported separately by the plugin tool.',
    };
  }

  // Backward-compatible wrapper around routeSkillsSemantic.
  function routeSkillsForIntent(intentOrBrief, { stage = 'plan', maxCraft = 2 } = {}) {
    const req = typeof intentOrBrief === 'string'
      ? { brief: intentOrBrief }
      : (intentOrBrief && typeof intentOrBrief === 'object' ? intentOrBrief : {});
    return routeSkillsSemantic(req, { stage, maxCraft });
  }

  // Factual progression & lock/route context analyzer for Design Critic & Tier-2 Design Heuristics.
  // Produces neutral, intent-calibratable observations (NEVER universal hard constraints or genre bias).
  function analyzeLevelExploitsAndSecurity(data, dynamicReachability = null, designIntent = null) {
    const rooms = Array.isArray(data?.rooms) ? data.rooms : [];
    const doors = Array.isArray(data?.doors) ? data.doors : [];
    const objects = Array.isArray(data?.objects) ? data.objects : [];
    const enemies = Array.isArray(data?.enemies) ? data.enemies : [];
    const floors = Array.isArray(data?.floors) ? data.floors : [];
    const rules = collectTriggerRules ? collectTriggerRules(data) : [];
    const startRoomId = dynamicReachability?.startRoomId || rooms[0]?.id || null;
    const intentGenre = designIntent?.genre || data?.meta?.designIntent?.genre || null;

    const roomAt = (floorId, pt) => {
      if (!pt) return null;
      return rooms.find(r => r.floorId === floorId && Array.isArray(r.points) && pointInPolygon(pt, r.points)) || null;
    };
    const objCenter = o => {
      if (Array.isArray(o?.center) && o.center.length >= 2) return o.center;
      if (Array.isArray(o?.points) && o.points.length) {
        const sx = o.points.reduce((a, p) => a + p[0], 0) / o.points.length;
        const sz = o.points.reduce((a, p) => a + p[1], 0) / o.points.length;
        return [sx, sz];
      }
      return null;
    };
    const doorCenter = d => {
      if (!Array.isArray(d?.points) || d.points.length < 2) return null;
      return [(d.points[0][0] + d.points[1][0]) / 2, (d.points[0][1] + d.points[1][1]) / 2];
    };

    const objById = new Map(objects.map(o => [o.id, o]));

    // 1) Factual nearby single-switch door observations (contextual heuristic input, NEVER an automatic defect)
    const nearbyDoorSwitches = [];
    for (const d of doors) {
      if (d.initial !== 'closed') continue;
      const dMid = doorCenter(d);
      if (!dMid) continue;
      const openRules = rules.filter(r => (r.to || []).some(t => t.id === d.id && t.state === 'open'));
      if (!openRules.length) continue;
      const doorText = `${d.id} ${d.name || ''}`;
      const isReturnLatch = /回程|内侧|释放|捷径|return|release|shortcut|exit|escape/i.test(doorText);
      for (const r of openRules) {
        if (r.triggerType !== 'interact' || (r.from || []).length !== 1) continue;
        const sw = objById.get(r.from[0]);
        if (!sw || sw.floorId !== d.floorId) continue;
        const swText = `${sw.id} ${sw.name || ''}`;
        const swPos = objCenter(sw);
        if (!swPos) continue;
        const dist = Math.hypot(swPos[0] - dMid[0], swPos[1] - dMid[1]);
        const swRoom = roomAt(sw.floorId, swPos);
        const enemiesInRoom = swRoom ? enemies.filter(e => e.floorId === sw.floorId && e.roomId === swRoom.id).length : 0;
        if (dist <= 6.0 && enemiesInRoom === 0) {
          const roomContextText = `${swRoom?.id || ''} ${swRoom?.name || ''} ${swRoom?.beat || ''} ${swRoom?.role || ''}`;
          const contextReasons = [];
          if (isReturnLatch || /return|release|back|inside|shortcut|内侧|回程|推杆|捷径/i.test(swText)) contextReasons.push('return_or_shortcut_latch');
          if ((swRoom && swRoom.id === startRoomId) || /教学|新手|入门|教程|出发|起点|大厅|门厅|tutorial|teach|onboard|start|entry|lobby|foyer/i.test(roomContextText)) contextReasons.push('opening_or_teaching_or_ordinary_entry');
          if (/可选|支线|optional|side/i.test(`${doorText} ${roomContextText}`)) contextReasons.push('optional_route');
          nearbyDoorSwitches.push({
            doorId: d.id,
            doorName: d.name || d.id,
            switchId: sw.id,
            switchName: sw.name || sw.id,
            floorId: d.floorId,
            roomId: swRoom?.id || null,
            distM: Number(dist.toFixed(1)),
            enemiesInSwitchRoom: enemiesInRoom,
            likelyIntentionalContext: contextReasons.length > 0,
            contextReasons,
            note: contextReasons.length > 0
              ? `Closed door '${d.id}' has a nearby switch '${sw.id}' (${dist.toFixed(1)}m, 0 enemies in room), matching ${contextReasons.join('/')} context — typically intentional.`
              : `Contextual check: closed door '${d.id}' is opened by a single nearby switch '${sw.id}' (${dist.toFixed(1)}m, 0 enemies in switch room). Valid for teaching beats, ordinary building doors, return shortcuts, or low-friction optional access; only reconsider if Design Intent calls for high-security or puzzle gating here.`,
          });
        }
      }
    }

    // 2) Floor-by-floor factual progression & entity distribution (neutral summary; no normative escalation mandate)
    const floorProgressionSummary = floors.map(fl => {
      const fRooms = rooms.filter(r => r.floorId === fl.id);
      const fClosedDoors = doors.filter(d => d.floorId === fl.id && d.initial === 'closed');
      const fEnemies = enemies.filter(e => e.floorId === fl.id);
      const fSwitches = objects.filter(o => o.floorId === fl.id && (o.kind === 'interaction' || o.kind === 'pressure-plate'));
      const killRuleEnemies = fEnemies.filter(e => rules.some(r => r.triggerType === 'kill' && (r.from || []).includes(e.id)));
      return {
        floorId: fl.id,
        floorName: fl.name || fl.id,
        elevation: fl.elevation,
        rooms: fRooms.length,
        closedDoors: fClosedDoors.length,
        interactables: fSwitches.length,
        enemies: fEnemies.length,
        killTriggeredEnemies: killRuleEnemies.length,
        enemyPerRoom: fRooms.length ? Number((fEnemies.length / fRooms.length).toFixed(2)) : 0,
      };
    });

    // 3) Sample verified completion trace gate-usage observation (explicitly NOT claiming global shortest path!)
    const totalClosedDoors = doors.filter(d => d.initial === 'closed').length;
    let routeBypassObservation = null;
    const trace = dynamicReachability?.levelClearability?.solutionTrace;
    if (Array.isArray(trace) && trace.length > 0 && totalClosedDoors >= 4) {
      const activatedTriggers = new Set(trace.filter(s => s.type === 'activate_trigger').map(s => s.targetId));
      const traversedLockedDoors = new Set(trace.filter(s => s.type === 'traverse_edge' && s.doorId && doors.some(d => d.id === s.doorId && d.initial === 'closed')).map(s => s.doorId));
      if (activatedTriggers.size <= 1 && traversedLockedDoors.size <= 1) {
        const multiPathExpected = ['stealth', 'open-world', 'extraction', 'metroidvania'].includes(intentGenre);
        routeBypassObservation = {
          totalClosedDoors,
          triggersUsedInSampleTrace: activatedTriggers.size,
          lockedDoorsUsedInSampleTrace: traversedLockedDoors.size,
          isGloballyShortestProven: false,
          likelyIntentionalMultiRoute: multiPathExpected,
          note: `A solver-found verified completion trace (NOT proven globally shortest) uses ${activatedTriggers.size} trigger(s) and ${traversedLockedDoors.size} of ${totalClosedDoors} initially closed door(s). Distinguish intentional multi-route / ghost / optional-wing freedom from unintended exterior or sequence-break bypasses against Design Intent.`,
        };
      }
    }

    // 4) Neutral factual progression metrics (explicitly warns against adding enemies/locks just to inflate numbers)
    const dualFactorRules = rules.filter(r => r.require === 'all' && (r.from || []).length >= 2).map(r => r.id);
    const killUnlockRules = rules.filter(r => r.triggerType === 'kill' && (r.to || []).some(t => t.state === 'open')).map(r => r.id);

    return {
      tier: 'design_heuristic_context',
      nearbyDoorSwitches,
      floorProgressionSummary,
      routeBypassObservation,
      progressionMetrics: {
        closedDoors: totalClosedDoors,
        dualFactorRules: dualFactorRules.length,
        killTriggerUnlocks: killUnlockRules.length,
        totalEnemies: enemies.length,
        nonBloatNote: 'Factual counts only — higher counts do NOT indicate better level design; never add enemies, locks, or switches merely to raise counts.',
      },
    };
  }

  const api = {
    pointInPolygon, segmentDistance, boxOf,
    boxToPolygonPoints, pointToBoxDistance, segmentsIntersect2D,
    closestPointOnSegment, closestPointOnPolygonEdge,
    polygonEdgeDistance, pointToPolygonDistance, polygonsOverlapOrNear, findValidPolygonLandingSpot,
    wallRuns, doorCuts, wallSpans, openingCuts, wallRunPieces, buildWallLayout,
    SPACE_TYPES, ROOF_COVERAGES, EDGE_TYPES, WALL_STYLES, ARCH_DEFAULTS,
    resolveIndependentWallType, resolveIndependentWallHeight, resolveIndependentRailingSegments, railingPostPositions, roomRoofFootprint,
    floorHeightIn, resolveRoomWallHeight, resolveRoomEdges, roomOpenEdgeList, roomIsWallless,
    resolveDoorClearHeight, resolveWindowBand, resolveRoomCover, resolveRoomArchitecture,
    DIR8_ORDER, DIR8_VEC, dir8Vector, rotateDir8, rotateStairPoints,
    stairSide, resolveStairRamp, resolveLadderGeometry, collectFloorOpenings, findNavPath,
    TRIGGER_TYPES, EVENT_ACTIONS, PLATE_MODES, PLATE_ACTIVATORS,
    DEFAULT_ENEMY_SPEED, DEFAULT_ENEMY_SIGHT_RANGE, DEFAULT_ENEMY_SIGHT_ANGLE, DEFAULT_ENEMY_HP,
    resolveEnemySpeed, resolveEnemyHp, resolveEnemySight, resolveEnemyPatrol,
    CAPABILITY_REGISTRY, JUMP_HORIZONTAL_MODEL,
    inferTriggerType, collectTriggerRules, normalizePressurePlateConfig,
    validateEntityCapabilities, validateTriggerRules, validateEvents,
    normalizePlayerMetrics, normalizeMovableObject, getObjectCapabilities,
    computePlayerHorizontalSpeed, stepJumpTick, simulateJumpArc, measureJumpMetrics,
    getCeilingHeightAt, evaluateClimbCandidate, analyzeIntraRoomNavigation,
    checkCratesFitOnPlate, extractLevelGoals, verifySolutionTrace, validateLevelGoals, analyzeDynamicReachability,
    analyzeLevelExploitsAndSecurity,
    GENRE_PROFILES, NEUTRAL_DESIGN_PROFILE, CRAFT_MODULES, UPSTREAM_SEMANTIC_RULES,
    detectExplicitGenreId, detectGenreId, detectSecondaryGenres, classifyTaskScope,
    normalizeDesignIntent, routeArchitectureSections, routeSkillsSemantic, routeSkillsForIntent,
    distanceField, sampleField, minInPolygon,
    OBJECT_HEIGHT, resolveObject, resolveRuntimeObject, proximityGraph,
    mergeEntityFields, ensureBoundsCover, expandRelativeLayout, snapAndClearGeometry, applyAiPatch, buildAiEditContext, buildUeWhiteboxSpec,
    buildBakedWhitebox, buildUnityWhiteboxSpec,
    evaluateMapMetrics, gradeBenchmarkCase,
  };
  root.WorkbenchGeometry = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);


/* === map-validate.js === */
/* AI_MAP_SPEC v1 structural validator — the browser twin of tools/validate_ai_map.py.
   Both emit the same issue codes; tools/check_validator_parity.cjs keeps them in step.
   Works as a browser global (window.WorkbenchValidate) and as a Node module. */
(root => {
  'use strict';

  const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]*$/;
  const STATUSES = ['existing', 'planned', 'adjusted', 'preview', 'annotation'];
  const TIERS = ['normal', 'elite', 'boss'];
  const BRANCHES = ['main', 'optional'];
  const ROUTE_KINDS = ['main', 'optional', 'exit', 'secret'];
  const NOTE_STATUSES = ['open', 'confirmed', 'resolved'];
  const SIDES = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const PLAYER_KEYS = ['radius', 'height', 'walkSpeed', 'rollDistance', 'rollDuration', 'interactionRange'];
  const DOOR_EDGE_TOLERANCE = 0.08;

  const isNum = value => typeof value === 'number' && Number.isFinite(value);
  const isPoint = (value, allowY = false) => Array.isArray(value) &&
    (value.length === 2 || (allowY && value.length === 3)) && value.every(isNum);

  function pointInPolygon(point, polygon) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const [xi, zi] = polygon[i], [xj, zj] = polygon[j];
      if ((zi > point[1]) !== (zj > point[1]) && point[0] < (xj - xi) * (point[1] - zi) / ((zj - zi) || 1e-9) + xi) inside = !inside;
    }
    return inside;
  }

  function segmentDistance(point, a, b) {
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const length = dx * dx + dz * dz;
    const t = length ? Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dz) / length)) : 0;
    return Math.hypot(point[0] - a[0] - t * dx, point[1] - a[1] - t * dz);
  }

  function segmentsCross(a, b, c, d) {
    const cross = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
    return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0)) && d1 !== 0 && d2 !== 0 && d3 !== 0 && d4 !== 0;
  }

  // Distance from segment a-b to a polygon (0 when touching or inside).
  function segmentPolygonDistance(a, b, polygon) {
    if (pointInPolygon(a, polygon) || pointInPolygon(b, polygon)) return 0;
    let best = Infinity;
    for (let i = 0; i < polygon.length; i++) {
      const p = polygon[i], q = polygon[(i + 1) % polygon.length];
      if (segmentsCross(a, b, p, q)) return 0;
      best = Math.min(best, segmentDistance(a, p, q), segmentDistance(b, p, q), segmentDistance(p, a, b));
    }
    return best;
  }

  // Point on segment a-b nearest to the polygon's vertices, rounded to centimetres.
  function closestRoutePoint(a, b, polygon) {
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const length = dx * dx + dz * dz;
    let best = null, bestD = Infinity;
    for (const v of polygon) {
      const t = length ? Math.max(0, Math.min(1, ((v[0] - a[0]) * dx + (v[1] - a[1]) * dz) / length)) : 0;
      const q = [a[0] + t * dx, a[1] + t * dz];
      const d = Math.hypot(q[0] - v[0], q[1] - v[1]);
      if (d < bestD) { best = q; bestD = d; }
    }
    return best.map(value => Math.round(value * 100) / 100);
  }

  function polygonArea(points) {
    let sum = 0;
    for (let i = 0; i < points.length; i++) {
      const p = points[i], q = points[(i + 1) % points.length];
      sum += p[0] * q[1] - q[0] * p[1];
    }
    return Math.abs(sum / 2);
  }

  const isObject = value => typeof value === 'object' && value !== null && !Array.isArray(value);
  const isStrList = value => Array.isArray(value) && value.every(v => typeof v === 'string');

  // First problem in an object's states list, or null when it is well formed.
  function statesProblem(states, allowZeroHeight = false) {
    if (!Array.isArray(states)) return 'states 必须是数组';
    if (states.length < 2) return 'states 至少 2 项';
    const seen = new Set();
    for (const state of states) {
      if (!isObject(state)) return 'states 的每一项必须是对象';
      const sid = state.id;
      if (typeof sid !== 'string' || !ID_RE.test(sid)) return `状态 id 非法: ${sid}`;
      if (seen.has(sid)) return `状态 id 重复: ${sid}`;
      seen.add(sid);
      for (const key of ['solid', 'present']) {
        if (state[key] !== undefined && typeof state[key] !== 'boolean') return `状态 ${sid}: ${key} 必须是布尔值`;
      }
      if (state.baseHeight !== undefined && (!isNum(state.baseHeight) || state.baseHeight < 0)) return `状态 ${sid}: baseHeight 必须是 ≥0 的数字`;
      if (state.height !== undefined && (!isNum(state.height) || state.height < 0 || state.height === 0 && !allowZeroHeight)) return `状态 ${sid}: height 必须${allowZeroHeight ? '大于等于' : '大于'} 0`;
    }
    return null;
  }

  const stateIds = object => Array.isArray(object.states)
    ? object.states.filter(s => isObject(s) && typeof s.id === 'string').map(s => s.id)
    : [];

  // First problem in a meta.proximity rule, or null when it is well formed.
  function proximityProblem(rule) {
    if (!isObject(rule)) return '规则必须是对象';
    if (typeof rule.name !== 'string' || !rule.name) return 'name 必须是非空字符串';
    if (!isNum(rule.radius) || rule.radius <= 0) return 'radius 必须大于 0';
    for (const key of ['kinds', 'enemyTypes']) {
      if (rule[key] !== undefined && !isStrList(rule[key])) return `${key} 必须是字符串数组`;
    }
    if (!(rule.kinds || []).length && !(rule.enemyTypes || []).length) return 'kinds 与 enemyTypes 至少一个非空';
    if (rule.lineOfSight !== undefined && typeof rule.lineOfSight !== 'boolean') return 'lineOfSight 必须是布尔值';
    return null;
  }

  const COLLECTIONS = ['floors', 'rooms', 'objects', 'enemies', 'doors', 'windows', 'routes', 'stairs', 'water', 'links', 'reviewNotes'];
  const POINTED = ['rooms', 'objects', 'doors', 'windows', 'routes', 'stairs', 'water'];
  const ARCH_SPACE_TYPES = ['indoor', 'outdoor', 'semi_outdoor'];
  const ARCH_ROOF_COVERAGES = ['open', 'covered', 'partial'];
  const ARCH_EDGE_TYPES = ['wall', 'low_wall', 'railing', 'open'];
  const ARCH_WALL_STYLES = ['wall', 'low_wall', 'railing'];
  const META_OBJECTS = ['bounds', 'provenance', 'player', 'legendLabels'];
  const present = value => value !== null && value !== undefined;
  const isText = value => typeof value === 'string' && value !== '';
  const validPolygon = points => Array.isArray(points) && points.length >= 3 && points.every(p => isPoint(p));

  // Copy of data where every container has the type the checks expect. Each mismatch is
  // reported once as shape-invalid (id = where it is, e.g. rooms[2].points) and treated as absent.
  function normalizeShape(data, error) {
    data = { ...data };
    let meta = data.meta;
    if (present(meta) && !isObject(meta)) {
      error('shape-invalid', 'meta', 'meta 必须是对象');
      meta = null;
    }
    meta = { ...(meta || {}) };
    for (const key of META_OBJECTS) {
      if (present(meta[key]) && !isObject(meta[key])) {
        error('shape-invalid', `meta.${key}`, `meta.${key} 必须是对象`);
        delete meta[key];
      }
    }
    data.meta = meta;
    for (const key of COLLECTIONS) {
      const value = data[key];
      if (!present(value)) continue;
      if (!Array.isArray(value)) {
        error('shape-invalid', key, `${key} 必须是数组`);
        data[key] = [];
        continue;
      }
      const items = [];
      value.forEach((item, index) => {
        if (!isObject(item)) {
          error('shape-invalid', `${key}[${index}]`, `${key}[${index}] 必须是对象`);
          return;
        }
        if (POINTED.includes(key) && present(item.points) && !Array.isArray(item.points)) {
          error('shape-invalid', `${key}[${index}].points`, `${key}[${index}].points 必须是数组`);
          const { points, ...rest } = item;
          item = rest;
        }
        items.push(item);
      });
      data[key] = items;
    }
    return data;
  }

  function validate(data) {
    const errors = [];
    const warnings = [];
    const error = (code, id, msg) => errors.push({ code, id: id ?? null, msg });
    // `at` (optional): plan point the problem is closest to, for drawing it where it happens.
    const warn = (code, id, msg, at) => warnings.push(at ? { code, id: id ?? null, msg, at } : { code, id: id ?? null, msg });
    if (!isObject(data)) {
      error('shape-invalid', '$', '地图必须是一个 JSON 对象');
      data = {};
    }
    data = normalizeShape(data, error);

    if (data.schemaVersion !== 1) error('schema-version', null, 'schemaVersion 必须是 1');
    const meta = data.meta || {};
    let bounds = meta.bounds || {};
    if (meta.units !== 'm') error('meta-units', null, 'meta.units 必须是 "m"');
    if (!['minX', 'minZ', 'maxX', 'maxZ'].every(key => isNum(bounds[key]))) {
      error('meta-bounds', null, 'meta.bounds 需要数字 minX/minZ/maxX/maxZ');
      bounds = { minX: -Infinity, minZ: -Infinity, maxX: Infinity, maxZ: Infinity };
    } else if (bounds.minX >= bounds.maxX || bounds.minZ >= bounds.maxZ) {
      error('meta-bounds-order', null, 'meta.bounds 的 min 必须小于 max');
    }
    const inBounds = p => bounds.minX <= p[0] && p[0] <= bounds.maxX && bounds.minZ <= p[1] && p[1] <= bounds.maxZ;
    const provenance = meta.provenance || {};
    if (!['design', 'scene-snapshot'].includes(provenance.kind)) error('provenance-kind', null, 'meta.provenance.kind 必须是 design 或 scene-snapshot');
    if (!isText(provenance.label) || !isText(provenance.source)) error('provenance-fields', null, 'meta.provenance 需要 label 和 source');
    if (provenance.kind === 'design' && !isText(provenance.generatedAt)) error('provenance-date', null, 'design 来源需要 generatedAt');
    if (provenance.kind === 'scene-snapshot' && !isText(provenance.snapshotDate)) error('provenance-date', null, 'scene-snapshot 来源需要 snapshotDate');
    const player = meta.player || {};
    for (const key of PLAYER_KEYS) {
      if (!isNum(player[key]) || player[key] < 0) error('player-field', key, `meta.player.${key} 必须是非负数`);
    }
    for (const [key, value] of Object.entries(meta.legendLabels || {})) {
      if (typeof value !== 'string' || !value) error('legend-label', key, `meta.legendLabels.${key} 必须是非空字符串`);
    }
    if (meta.kindLegend !== undefined) {
      if (!isObject(meta.kindLegend)) error('kind-legend-label', null, 'meta.kindLegend 必须是对象');
      else {
        for (const [key, value] of Object.entries(meta.kindLegend)) {
          if (!isObject(value) || typeof value.label !== 'string' || !value.label) error('kind-legend-label', key, `meta.kindLegend.${key} 需要非空字符串 label`);
        }
      }
    }

    const floorById = new Map();
    const levels = [];
    for (const floor of data.floors || []) {
      const fid = floor.id;
      // A non-string id is reported as is and never becomes a known floor.
      if (typeof fid !== 'string' || !fid || !ID_RE.test(fid)) error('floor-id', fid, `楼层 id 非法: ${fid}`);
      else if (floorById.has(fid)) error('floor-dup', fid, `楼层 id 重复: ${fid}`);
      if (typeof fid === 'string') floorById.set(fid, floor);
      if (!isNum(floor.elevation)) error('floor-elevation', fid, `楼层 ${fid}: elevation 必须是数字`);
      else levels.push(floor.elevation);
      if (!isNum(floor.height) || floor.height <= 0) error('floor-height', fid, `楼层 ${fid}: height 必须大于 0`);
    }
    if (levels.some((level, index) => index && level < levels[index - 1])) warn('floors-order', null, '楼层没有按 elevation 从低到高排列');

    const ids = new Set(floorById.keys());
    const register = (entity, type) => {
      const id = entity.id;
      if (typeof id !== 'string') {
        // A non-string id is reported as is and never joins the id set.
        error('id-invalid', id, `${type} id 非法: ${id}`);
        return id;
      }
      if (!id || !ID_RE.test(id)) error('id-invalid', id, `${type} id 非法: ${id}`);
      else if (ids.has(id)) error('id-dup', id, `ID 重复: ${id}`);
      ids.add(id);
      return id;
    };
    const checkPoints = (points, id, type, allowY = false) => {
      for (const point of points) {
        if (!isPoint(point, allowY)) error('point-invalid', id, `${type} ${id}: 点格式错误 ${JSON.stringify(point)}`);
        else if (!inBounds(point)) error('point-out-of-bounds', id, `${type} ${id}: 点超出 bounds ${JSON.stringify(point)}`);
      }
    };
    const checkFloor = (entity, id, type) => {
      if (!floorById.has(entity.floorId)) error('floor-unknown', id, `${type} ${id}: 未知楼层 ${entity.floorId}`);
    };

    const rooms = data.rooms || [];
    const roomById = new Map();
    const hasWalkableTerrain = Array.isArray(data.terrain?.surfaces) && data.terrain.surfaces.some(s => s && s.walkable !== false);
    if (!rooms.length && !hasWalkableTerrain) error('rooms-empty', null, '至少需要一个房间或可行走地形面');
    for (const room of rooms) {
      const rid = register(room, '房间');
      if (typeof rid === 'string') roomById.set(rid, room);
      checkFloor(room, rid, '房间');
      if (!STATUSES.includes(room.status)) error('room-status', rid, `房间 ${rid}: status 非法`);
      if (room.wallHeight !== undefined && (!isNum(room.wallHeight) || room.wallHeight < 0)) error('room-wall-height', rid, `房间 ${rid}: wallHeight 必须是 ≥0 的数字`);
      const points = room.points || [];
      if (room.openEdges !== undefined) {
        const edges = room.openEdges;
        if (!Array.isArray(edges) || edges.some(e => !Number.isInteger(e) || e < 0 || e >= points.length) || new Set(edges).size !== edges.length) {
          error('room-open-edges', rid, `房间 ${rid}: openEdges 必须是不重复的边序号（0 到 ${points.length - 1}）`);
        }
      }
      // Architecture semantics (optional on legacy maps; see map-geometry resolveRoomArchitecture).
      if (room.spaceType !== undefined && !ARCH_SPACE_TYPES.includes(room.spaceType)) error('room-space-type', rid, `房间 ${rid}: spaceType 必须是 indoor / outdoor / semi_outdoor`);
      if (room.roofCoverage !== undefined && !ARCH_ROOF_COVERAGES.includes(room.roofCoverage)) error('room-roof-coverage', rid, `房间 ${rid}: roofCoverage 必须是 open / covered / partial`);
      if (room.ceilingHeight !== undefined && (!isNum(room.ceilingHeight) || room.ceilingHeight <= 0)) error('room-ceiling-height', rid, `房间 ${rid}: ceilingHeight 必须是大于 0 的数字`);
      if (room.spaceType === 'indoor' && room.roofCoverage === 'open') warn('room-space-roof-mismatch', rid, `房间 ${rid}: 声明为室内（indoor）却是露天（roofCoverage=open）`);
      if (room.spaceType === 'outdoor' && room.roofCoverage === 'covered') warn('room-space-roof-mismatch', rid, `房间 ${rid}: 声明为室外（outdoor）却是完整覆盖（roofCoverage=covered），有顶的开放空间请用 semi_outdoor`);
      if (room.edgeOverrides !== undefined) {
        const list = room.edgeOverrides;
        const seenEdges = new Set();
        const openSet = new Set(Array.isArray(room.openEdges) ? room.openEdges : []);
        if (!Array.isArray(list)) error('room-edge-overrides', rid, `房间 ${rid}: edgeOverrides 必须是数组`);
        else {
          for (const ov of list) {
            if (!isObject(ov) || !Number.isInteger(ov.edgeIndex) || ov.edgeIndex < 0 || ov.edgeIndex >= points.length) {
              error('room-edge-index', rid, `房间 ${rid}: edgeOverrides 的 edgeIndex 必须是 0 到 ${points.length - 1} 的整数（当前 ${isObject(ov) ? ov.edgeIndex : JSON.stringify(ov)}）`);
              continue;
            }
            if (seenEdges.has(ov.edgeIndex)) error('room-edge-overrides', rid, `房间 ${rid}: edgeOverrides 重复配置边 ${ov.edgeIndex}`);
            seenEdges.add(ov.edgeIndex);
            if (ov.type !== undefined && !ARCH_EDGE_TYPES.includes(ov.type)) error('room-edge-type', rid, `房间 ${rid}: 边 ${ov.edgeIndex} 的 type 必须是 wall / low_wall / railing / open`);
            if (ov.height !== undefined && (!isNum(ov.height) || ov.height < 0)) error('room-edge-height', rid, `房间 ${rid}: 边 ${ov.edgeIndex} 的 height 必须是 ≥0 的数字`);
            if (openSet.has(ov.edgeIndex) && (ov.type ?? 'wall') !== 'open') warn('room-edge-conflict', rid, `房间 ${rid}: 边 ${ov.edgeIndex} 同时在 openEdges 和 edgeOverrides(${ov.type ?? 'wall'}) 里，以 edgeOverrides 为准`);
          }
        }
      }
      if (points.length < 3) error('room-points', rid, `房间 ${rid}: 至少 3 个点`);
      else if (points.every(p => isPoint(p)) && polygonArea(points) < 0.5) warn('room-small', rid, `房间 ${rid}: 面积很小`);
      checkPoints(points, rid, '房间');
    }

    // Light AABB overlap warning; polygon-level overlap is intentionally not guessed.
    const box = points => ({
      x0: Math.min(...points.map(p => p[0])), z0: Math.min(...points.map(p => p[1])),
      x1: Math.max(...points.map(p => p[0])), z1: Math.max(...points.map(p => p[1])),
    });
    for (let i = 0; i < rooms.length; i++) {
      for (let j = i + 1; j < rooms.length; j++) {
        const a = rooms[i], b = rooms[j];
        if (a.floorId !== b.floorId) continue;
        const ap = a.points || [], bp = b.points || [];
        if (ap.length < 3 || bp.length < 3 || !ap.every(p => isPoint(p)) || !bp.every(p => isPoint(p))) continue;
        const A = box(ap), B = box(bp);
        const overlap = Math.max(0, Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0)) * Math.max(0, Math.min(A.z1, B.z1) - Math.max(A.z0, B.z0));
        if (overlap > 0.5) warn('room-overlap', a.id, `房间 ${a.id} 与 ${b.id} 外框重叠 ${overlap.toFixed(1)} m²`);
      }
    }

    const objects = data.objects || [];
    for (const object of objects) {
      const oid = register(object, '物件');
      checkFloor(object, oid, '物件');
      const points = object.points || [];
      if (points.length < 3) error('object-points', oid, `物件 ${oid}: 至少 3 个点`);
      checkPoints(points, oid, '物件');
      if (object.baseHeight !== undefined && (!isNum(object.baseHeight) || object.baseHeight < 0)) error('object-base-height', oid, `物件 ${oid}: baseHeight 必须是 ≥0 的数字`);
      if (object.states !== undefined) {
        const problem = statesProblem(object.states, object.kind === 'wall');
        if (problem) error('object-states', oid, `物件 ${oid}: ${problem}`);
        else {
          for (const state of object.states) {
            if (state.points === undefined) continue;
            const statePoints = state.points;
            if (!Array.isArray(statePoints) || statePoints.length < 3) error('object-points', oid, `物件 ${oid}: 状态 ${state.id} 至少 3 个点`);
            if (Array.isArray(statePoints)) checkPoints(statePoints, oid, '物件');
          }
        }
      }
      if (object.initialState !== undefined && !stateIds(object).includes(object.initialState)) error('object-initial-state', oid, `物件 ${oid}: initialState 不在 states 里 ${object.initialState}`);
      if (object.wallType !== undefined && !ARCH_WALL_STYLES.includes(object.wallType)) error('wall-type', oid, `物件 ${oid}: wallType 必须是 wall / low_wall / railing`);
      const rawMv = isObject(object.movable) ? object.movable : null;
      const mvEnabled = rawMv ? rawMv.enabled === true : (object.kind === 'movable-crate');
      if (mvEnabled) {
        const incompatKinds = ['pressure-plate', 'trigger-zone', 'combat-space', 'floor-finish', 'floor-inlay', 'roof', 'extract', 'goal'];
        if (incompatKinds.includes(object.kind)) {
          error('object-capability-incompatible', oid, `物件 ${oid}: movable.enabled 不能与 kind="${object.kind}" 组合`);
        }
        if (rawMv && rawMv.weight !== undefined && (!isNum(rawMv.weight) || rawMv.weight <= 0)) {
          error('object-capability-incompatible', oid, `物件 ${oid}: movable.weight 必须是大于 0 的数字`);
        }
        if (points.length >= 3 && points.every(p => isPoint(p))) {
          const xs = points.map(p => p[0]), zs = points.map(p => p[1]);
          const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
          const isAxisRect = points.length === 4 && (maxX - minX) >= 0.05 && (maxZ - minZ) >= 0.05 &&
            points.every(p => (Math.abs(p[0] - minX) <= 0.02 || Math.abs(p[0] - maxX) <= 0.02) &&
              (Math.abs(p[1] - minZ) <= 0.02 || Math.abs(p[1] - maxZ) <= 0.02));
          if (!isAxisRect) {
            error('object-capability-incompatible', oid, `物件 ${oid}: movable 刚体目前仅支持轴对齐 4 顶点矩形`);
          }
        }
      }
    }

    const terrainSurfaceById = new Map((data.terrain?.surfaces || []).filter(s => s && typeof s.id === 'string').map(s => [s.id, s]));
    for (const enemy of data.enemies || []) {
      const eid = register(enemy, '敌人');
      if (!TIERS.includes(enemy.tier)) error('enemy-tier', eid, `敌人 ${eid}: tier 非法`);
      if (!BRANCHES.includes(enemy.branch)) error('enemy-branch', eid, `敌人 ${eid}: branch 非法`);
      const room = typeof enemy.roomId === 'string' ? roomById.get(enemy.roomId) : undefined;
      const surface = (typeof enemy.surfaceId === 'string' && terrainSurfaceById.get(enemy.surfaceId)) ||
        (typeof enemy.roomId === 'string' && terrainSurfaceById.get(enemy.roomId)) || undefined;
      if (!room && !surface) error('enemy-room-unknown', eid, `敌人 ${eid}: 未知房间或地形面 ${enemy.roomId || enemy.surfaceId}`);
      else if (room && enemy.floorId !== room.floorId) error('enemy-floor-mismatch', eid, `敌人 ${eid}: 楼层与房间 ${room.id} 不一致`);
      const center = enemy.center;
      if (!isPoint(center)) error('enemy-center-invalid', eid, `敌人 ${eid}: center 格式错误`);
      else if (!inBounds(center)) error('point-out-of-bounds', eid, `敌人 ${eid}: center 超出 bounds`);
      else if (room && validPolygon(room.points) && !pointInPolygon(center, room.points)) error('enemy-outside-room', eid, `敌人 ${eid}: center 不在房间 ${room.id} 内`);
      if (enemy.showSightRange !== undefined && typeof enemy.showSightRange !== 'boolean') error('enemy-show-sight-invalid', eid, `敌人 ${eid}: showSightRange 必须是布尔值`);
      if (enemy.speed !== undefined && (!isNum(enemy.speed) || enemy.speed <= 0)) error('enemy-speed-invalid', eid, `敌人 ${eid}: speed 必须是正数`);
      if (enemy.sightRange !== undefined && (!isNum(enemy.sightRange) || enemy.sightRange <= 0)) error('enemy-sight-invalid', eid, `敌人 ${eid}: sightRange 必须是正数`);
      if (enemy.sightAngle !== undefined && (!isNum(enemy.sightAngle) || enemy.sightAngle <= 0 || enemy.sightAngle > 360)) error('enemy-sight-invalid', eid, `敌人 ${eid}: sightAngle 必须在 (0, 360]`);
      if (enemy.hp !== undefined && (!isNum(enemy.hp) || enemy.hp <= 0)) error('enemy-hp-invalid', eid, `敌人 ${eid}: hp 必须是正数`);
      if (enemy.autoPatrol !== undefined && typeof enemy.autoPatrol !== 'boolean') error('enemy-patrol-invalid', eid, `敌人 ${eid}: autoPatrol 必须是布尔值`);
      if (enemy.patrolLoop !== undefined && typeof enemy.patrolLoop !== 'boolean') error('enemy-patrol-invalid', eid, `敌人 ${eid}: patrolLoop 必须是布尔值`);
      if (enemy.patrolPoint !== undefined && !isPoint(enemy.patrolPoint)) error('enemy-patrol-invalid', eid, `敌人 ${eid}: patrolPoint 格式错误`);
      if (enemy.patrolRoomId !== undefined && enemy.patrolRoomId !== '' && !roomById.has(enemy.patrolRoomId)) error('enemy-patrol-room-unknown', eid, `敌人 ${eid}: 未知巡逻目标房间 ${enemy.patrolRoomId}`);
    }

    const radius = isNum(player.radius) ? player.radius : 0;
    for (const door of data.doors || []) {
      const did = register(door, '门');
      checkFloor(door, did, '门');
      const points = door.points || [];
      if (points.length !== 2) error('door-points', did, `门 ${did}: 需要正好 2 个点`);
      if (!isNum(door.width) || door.width <= 0) error('door-width', did, `门 ${did}: width 必须大于 0`);
      else if (door.width < radius * 2 - 1e-6) warn('door-narrow', did, `门 ${did}: 宽 ${door.width}m 小于玩家直径 ${(radius * 2).toFixed(2)}m`);
      if (door.initial !== undefined && !['open', 'closed'].includes(door.initial)) error('door-initial', did, `门 ${did}: initial 必须是 open 或 closed`);
      if (door.height !== undefined && (!isNum(door.height) || door.height <= 0)) error('door-height', did, `门 ${did}: height 必须大于 0`);
      if (points.length === 2 && points.every(p => isPoint(p))) {
        const mid = [(points[0][0] + points[1][0]) / 2, (points[0][1] + points[1][1]) / 2];
        const onEdge = rooms.some(room => room.floorId === door.floorId && (room.points || []).some((p, i, list) =>
          isPoint(p) && isPoint(list[(i + 1) % list.length]) && segmentDistance(mid, p, list[(i + 1) % list.length]) <= DOOR_EDGE_TOLERANCE));
        if (!onEdge) warn('door-off-boundary', did, `门 ${did}: 中点不在任何房间边上`);
      }
    }

    // windows[]: static wall openings (sill + glass band + head). Alignment is checked against the
    // same resolved wall layout the 3D view / exports cut, so a reported window is exactly what renders.
    for (const win of data.windows || []) {
      const wid = register(win, '窗户');
      checkFloor(win, wid, '窗户');
      const points = win.points || [];
      if (points.length !== 2) error('window-points', wid, `窗户 ${wid}: 需要正好 2 个点（墙上的两个端点）`);
      else checkPoints(points, wid, '窗户');
      if (win.width !== undefined && (!isNum(win.width) || win.width <= 0)) error('window-width', wid, `窗户 ${wid}: width 必须大于 0`);
      if (win.sillHeight !== undefined && (!isNum(win.sillHeight) || win.sillHeight < 0)) error('window-sill', wid, `窗户 ${wid}: sillHeight 必须是 ≥0 的数字`);
      if (win.height !== undefined && (!isNum(win.height) || win.height <= 0)) error('window-height', wid, `窗户 ${wid}: height 必须大于 0`);
      for (const key of ['frameColor', 'glassColor']) {
        if (win[key] !== undefined && (typeof win[key] !== 'string' || !/^#[0-9a-f]{6}$/i.test(win[key]))) error('window-color', wid, `窗户 ${wid}: ${key} 必须是 #RRGGBB`);
      }
    }
    const archG = root.WorkbenchGeometry;
    if (archG?.buildWallLayout) {
      const archData = { ...data, rooms: rooms.filter(r => validPolygon(r.points)), doors: (data.doors || []).filter(d => Array.isArray(d.points) && d.points.length === 2 && d.points.every(p => isPoint(p))), windows: (data.windows || []).filter(w => Array.isArray(w.points) && w.points.length === 2 && w.points.every(p => isPoint(p))) };
      const layouts = new Map();
      const layoutOf = floorId => {
        if (!layouts.has(floorId)) layouts.set(floorId, archG.buildWallLayout(archData, floorId));
        return layouts.get(floorId);
      };
      for (const win of archData.windows) {
        if (typeof win.id !== 'string' || !floorById.has(win.floorId)) continue;
        const layout = layoutOf(win.floorId);
        const mid = [(win.points[0][0] + win.points[1][0]) / 2, (win.points[0][1] + win.points[1][1]) / 2];
        if (!layout.hostHeight.has(win.id)) {
          warn('window-off-wall', win.id, `窗户 ${win.id}: 不在任何实体墙上（开放边、栏杆或门洞位置不能开窗），不会渲染`, mid);
          continue;
        }
        const hostH = layout.hostHeight.get(win.id);
        const band = archG.resolveWindowBand(win, hostH);
        if (band.exceeds) warn('window-too-tall', win.id, `窗户 ${win.id}: 窗台 ${isNum(win.sillHeight) ? win.sillHeight : 0.9}m + 窗高 ${isNum(win.height) ? win.height : 1.2}m 超出所在墙高 ${hostH}m`, mid);
        const span = Math.hypot(win.points[1][0] - win.points[0][0], win.points[1][1] - win.points[0][1]);
        const cutLen = layout.openings.filter(o => o.kind === 'window' && o.item.id === win.id).reduce((s, o) => s + Math.hypot(o.q[0] - o.p[0], o.q[1] - o.p[1]), 0);
        if (cutLen < Math.max(span, isNum(win.width) ? win.width : 0) - .1) warn('window-door-overlap', win.id, `窗户 ${win.id}: 与门洞或墙端重叠，只切出 ${cutLen.toFixed(2)}m`, mid);
      }
      // Windows sharing wall length with another window are almost always a duplicate.
      const winList = archData.windows.filter(w => typeof w.id === 'string');
      for (let i = 0; i < winList.length; i++) {
        for (let j = i + 1; j < winList.length; j++) {
          const a = winList[i], b = winList[j];
          if (a.floorId !== b.floorId) continue;
          const ma = [(a.points[0][0] + a.points[1][0]) / 2, (a.points[0][1] + a.points[1][1]) / 2];
          if (segmentDistance(ma, b.points[0], b.points[1]) < .2) warn('window-overlap', a.id, `窗户 ${a.id} 与 ${b.id} 在同一段墙上重叠`, ma);
        }
      }
      // Doors whose opening finds no wall to cut (an open edge / railing-only boundary) still work,
      // but the frame has nothing to sit in — usually a misplaced door.
      for (const door of archData.doors) {
        if (typeof door.id !== 'string' || !floorById.has(door.floorId)) continue;
        if (!layoutOf(door.floorId).hostHeight.has(door.id)) {
          const mid = [(door.points[0][0] + door.points[1][0]) / 2, (door.points[0][1] + door.points[1][1]) / 2];
          warn('door-no-wall', door.id, `门 ${door.id}: 所在位置没有墙体（开放边上的门只有门框意义）`, mid);
        }
      }
      // Room-level roof semantics vs. actual roof geometry (roof objects / upper-floor slabs).
      const declaredRooms = rooms.filter(r => typeof r.id === 'string' && validPolygon(r.points) && floorById.has(r.floorId));
      const undeclared = declaredRooms.filter(r => r.spaceType === undefined || r.roofCoverage === undefined);
      const anyDeclared = declaredRooms.some(r => r.spaceType !== undefined || r.roofCoverage !== undefined);
      if (anyDeclared) {
        for (const r of undeclared) warn('room-space-missing', r.id, `房间 ${r.id}: 缺少${r.spaceType === undefined ? ' spaceType' : ''}${r.roofCoverage === undefined ? ' roofCoverage' : ''}（建筑结构未声明，3D 按兼容默认显示）`);
      } else if (undeclared.length) {
        warn('arch-undeclared', null, `${undeclared.length} 个房间未声明 spaceType / roofCoverage（旧版地图按兼容默认显示；新地图请逐个房间写明室内外与顶部结构）`);
      }
      for (const r of declaredRooms) {
        if (!ARCH_ROOF_COVERAGES.includes(r.roofCoverage) && !isNum(r.ceilingHeight)) continue;
        const cover = archG.resolveRoomCover(data, r);
        const pct = v => `${Math.round(v * 100)}%`;
        if (r.roofCoverage === 'covered' && cover.ratio < .6) warn('room-roof-missing', r.id, `房间 ${r.id}: 声明完整覆盖（covered），但屋顶物件 / 上层楼板只覆盖 ${pct(cover.ratio)}`);
        if (r.roofCoverage === 'partial' && cover.ratio < .01) warn('room-roof-missing', r.id, `房间 ${r.id}: 声明部分覆盖（partial），但没有对应的屋顶几何`);
        if (r.roofCoverage === 'open' && cover.ratio > .5) warn('room-roof-unexpected', r.id, `房间 ${r.id}: 声明露天（open），但被屋顶 / 上层楼板覆盖 ${pct(cover.ratio)}`);
        if (isNum(r.ceilingHeight) && (cover.overheadHeights || []).length && !cover.overheadHeights.some(h => Math.abs(h - r.ceilingHeight) <= .35)) {
          warn('room-ceiling-mismatch', r.id, `房间 ${r.id}: ceilingHeight=${r.ceilingHeight}m 与实际顶部几何高度（${cover.overheadHeights.join(' / ')}m）都不一致`);
        }
      }
      // Overlapping roof objects at the same height double the roof geometry.
      const roofObjs = objects.filter(o => o.kind === 'roof' && typeof o.id === 'string' && validPolygon(o.points) && floorById.has(o.floorId) && !Array.isArray(o.states));
      const roofY = o => (isNum(floorById.get(o.floorId)?.elevation) ? floorById.get(o.floorId).elevation : 0) + (isNum(o.baseHeight) ? o.baseHeight : 0);
      for (let i = 0; i < roofObjs.length; i++) {
        for (let j = i + 1; j < roofObjs.length; j++) {
          const a = roofObjs[i], b = roofObjs[j];
          if (Math.abs(roofY(a) - roofY(b)) > .3) continue;
          const A = box(a.points), B = box(b.points);
          const overlap = Math.max(0, Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0)) * Math.max(0, Math.min(A.z1, B.z1) - Math.max(A.z0, B.z0));
          if (overlap > 1) warn('roof-overlap', a.id, `屋顶 ${a.id} 与 ${b.id} 在同一高度重叠 ${overlap.toFixed(1)} m²`);
        }
      }
      // Thin wall objects laid along an existing room wall duplicate it (use edgeOverrides / windows instead).
      for (const o of objects) {
        if (o.kind !== 'wall' || typeof o.id !== 'string' || !validPolygon(o.points) || !floorById.has(o.floorId) || Array.isArray(o.states)) continue;
        const B = box(o.points);
        const w = B.x1 - B.x0, d = B.z1 - B.z0;
        if (Math.min(w, d) > .6 || Math.max(w, d) < .8) continue;
        const along = w >= d
          ? [[B.x0, (B.z0 + B.z1) / 2], [B.x1, (B.z0 + B.z1) / 2]]
          : [[(B.x0 + B.x1) / 2, B.z0], [(B.x0 + B.x1) / 2, B.z1]];
        const mid = [(along[0][0] + along[1][0]) / 2, (along[0][1] + along[1][1]) / 2];
        const hit = layoutOf(o.floorId).runs.some(run => run.type === 'wall' && segmentDistance(mid, run.a, run.b) < .35 &&
          segmentDistance(along[0], run.a, run.b) < .35 && segmentDistance(along[1], run.a, run.b) < .35);
        if (hit) warn('wall-object-duplicates-room-wall', o.id, `墙体物件 ${o.id}: 与房间外围墙重叠（重复墙体；窗洞请用 windows[]，墙高差异请用 edgeOverrides）`, mid);
      }
    }

    const playerHeight = player.height;
    const clearanceHeight = isNum(playerHeight) && playerHeight > 0 ? playerHeight : 0;
    const floorLevel = floorId => {
      const level = typeof floorId === 'string' ? floorById.get(floorId)?.elevation : undefined;
      return isNum(level) ? level : 0;
    };
    // Objects with states may move aside; objects hung at or above head height do not block walking.
    const blocksRoute = object => !(Array.isArray(object.states) && object.states.length >= 1) &&
      !(isNum(playerHeight) && playerHeight > 0 && isNum(object.baseHeight) && object.baseHeight >= playerHeight);
    const solids = objects.filter(object => object.solid === true && (object.points || []).length >= 3 && object.points.every(p => isPoint(p)) &&
      blocksRoute(object));
    let main = null;
    for (const route of data.routes || []) {
      const rid = register(route, '路线');
      checkFloor(route, rid, '路线');
      if (!ROUTE_KINDS.includes(route.kind)) error('route-kind', rid, `路线 ${rid}: kind 非法`);
      const points = route.points || [];
      if (points.length < 2) error('route-points', rid, `路线 ${rid}: 至少 2 个点`);
      checkPoints(points, rid, '路线', true);
      if (route.kind === 'main') {
        if (main) warn('main-multiple', rid, '有多条主线；压力节奏只用第一条');
        else main = route;
      }
      if (radius > 0 && points.length >= 2 && points.every(p => isPoint(p, true))) {
        const routeLevel = floorLevel(route.floorId);
        const heights = points.map(p => (p.length === 3 ? p[2] : routeLevel));
        for (const object of solids) {
          if (object.floorId !== route.floorId) continue;
          // Vertical range of the object; a segment passing wholly above or below it is clear.
          const objLow = floorLevel(object.floorId) + (isNum(object.baseHeight) ? object.baseHeight : 0);
          const wallHeight = object.kind === 'wall' ? root.WorkbenchGeometry?.resolveIndependentWallHeight(data, object) : null;
          if (wallHeight === 0) continue;
          const objHigh = Number.isFinite(wallHeight) ? objLow + wallHeight : (isNum(object.height) && object.height > 0 ? objLow + object.height : Infinity);
          const hit = points.slice(1).findIndex((p, i) => {
            const segLow = Math.min(heights[i], heights[i + 1]);
            const segHigh = Math.max(heights[i], heights[i + 1]) + clearanceHeight;
            if (segHigh <= objLow || segLow >= objHigh) return false;
            return segmentPolygonDistance(points[i], p, object.points) < radius - 1e-6;
          });
          if (hit >= 0) warn('route-clearance', rid, `路线 ${rid}: 离阻挡物件 ${object.id} 不足玩家半径 ${radius}m`, closestRoutePoint(points[hit], points[hit + 1], object.points));
        }
      }
    }
    if (!main) error('main-missing', null, '缺少 kind="main" 的主线');

    for (const stair of data.stairs || []) {
      const sid = register(stair, '楼梯');
      for (const key of ['fromFloorId', 'toFloorId']) {
        if (!floorById.has(stair[key])) error('stairs-floor-unknown', sid, `楼梯 ${sid}: 未知 ${key} ${stair[key]}`);
      }
      if (stair.bottom !== undefined && !SIDES.includes(stair.bottom)) error('stairs-bottom', sid, `楼梯 ${sid}: bottom 必须是 8 方位之一 (N/NE/E/SE/S/SW/W/NW)`);
      const points = stair.points || [];
      if (points.length < 3) error('stairs-points', sid, `楼梯 ${sid}: 至少 3 个点`);
      checkPoints(points, sid, '楼梯');
    }

    // Vertical ladder validation (cross-floor or same-floor climbable interactable)
    for (const obj of objects) {
      if (obj.kind !== 'ladder') continue;
      const lid = typeof obj.id === 'string' ? obj.id : '(unnamed ladder)';
      if (obj.fromFloorId !== undefined && !floorById.has(obj.fromFloorId)) {
        error('ladder-floor-unknown', lid, `梯子 ${lid}: 未知起始层 fromFloorId=${obj.fromFloorId}`);
      }
      if (obj.toFloorId !== undefined && obj.toFloorId !== '' && !floorById.has(obj.toFloorId)) {
        error('ladder-floor-unknown', lid, `梯子 ${lid}: 未知目标层 toFloorId=${obj.toFloorId}`);
      }
      if (obj.mountSide !== undefined && !SIDES.includes(obj.mountSide)) {
        error('ladder-mount-side', lid, `梯子 ${lid}: mountSide 必须是 8 方位之一 (N/NE/E/SE/S/SW/W/NW)`);
      }
      if (obj.fromFloorId && obj.toFloorId && obj.fromFloorId !== obj.toFloorId && floorById.has(obj.fromFloorId) && floorById.has(obj.toFloorId)) {
        const G = root.WorkbenchGeometry;
        const lad = G?.resolveLadderGeometry ? G.resolveLadderGeometry(data, obj) : null;
        if (lad && !lad.bottomHasRoom) warn('ladder-no-lower-room', lid, `梯子 ${lid}: 下层 ${lad.lowFloorId} 落脚点不在房间内`);
        if (lad && !lad.topHasSurface) warn('ladder-no-upper-room', lid, `梯子 ${lid}: 上层 ${lad.upperFloorId} 开口旁没有可行走房间`);
      }
    }

    for (const water of data.water || []) {
      const wid = register(water, '水面');
      checkFloor(water, wid, '水面');
      const points = water.points || [];
      if (points.length < 3) error('water-points', wid, `水面 ${wid}: 至少 3 个点`);
      checkPoints(points, wid, '水面');
    }

    const objectById = new Map(objects.filter(o => typeof o.id === 'string').map(o => [o.id, o]));
    const enemyIds = new Set((data.enemies || []).filter(e => typeof e.id === 'string').map(e => e.id));
    const roomIds = new Set(rooms.filter(r => typeof r.id === 'string').map(r => r.id));
    const doorIds = new Set((data.doors || []).filter(d => typeof d.id === 'string').map(d => d.id));
    const openedDoors = [];
    for (const link of data.links || []) {
      const lid = register(link, '连接');
      const sources = link.from, targets = link.to;
      if (link.require !== undefined && !['all', 'any'].includes(link.require)) error('link-require', lid, `连接 ${lid}: require 必须是 all 或 any`);
      if (!(Array.isArray(sources) && sources.length && sources.every(s => typeof s === 'string') &&
        Array.isArray(targets) && targets.length &&
        targets.every(t => isObject(t) && typeof t.id === 'string' && typeof t.state === 'string'))) {
        error('link-endpoints', lid, `连接 ${lid}: from 需要非空 ID 数组，to 需要非空 {id, state} 数组`);
        continue;
      }
      openedDoors.push(...targets.filter(t => t.state === 'open').map(t => t.id));
      for (const source of sources) {
        if (!objectById.has(source) && !enemyIds.has(source) && !roomIds.has(source)) error('link-from-unknown', lid, `连接 ${lid}: from 里的 ${source} 不是已有的物件、敌人或房间`);
      }
      for (const { id: tid, state } of targets) {
        if (objectById.has(tid)) {
          if (!stateIds(objectById.get(tid)).includes(state)) error('link-to-state', lid, `连接 ${lid}: 物件 ${tid} 没有状态 ${state}`);
        } else if (doorIds.has(tid)) {
          if (!['open', 'closed'].includes(state)) error('link-to-state', lid, `连接 ${lid}: 门 ${tid} 的状态只能是 open 或 closed`);
        } else {
          error('link-to-unknown', lid, `连接 ${lid}: to 里的 ${tid} 不是已有的物件或门`);
        }
      }
    }

    for (const door of data.doors || []) {
      if (door.initial === 'closed' && !openedDoors.includes(door.id)) warn('door-closed-unlinked', door.id, `门 ${door.id}: 初始关闭，但没有连接把它设为 open`);
    }

    if (meta.proximity !== undefined) {
      let rules = meta.proximity;
      if (!Array.isArray(rules)) {
        error('proximity-field', null, 'meta.proximity 必须是数组');
        rules = [];
      }
      const objectKinds = objects.filter(o => typeof o.kind === 'string').map(o => o.kind);
      const enemyTypes = (data.enemies || []).filter(e => typeof e.enemyType === 'string').map(e => e.enemyType);
      for (const rule of rules) {
        if (isObject(rule)) register(rule, '邻近规则');
        const pid = isObject(rule) && typeof rule.id === 'string' ? rule.id : null;
        const problem = proximityProblem(rule);
        if (problem) {
          error('proximity-field', pid, `邻近规则 ${pid}: ${problem}`);
          continue;
        }
        for (const kind of rule.kinds || []) {
          if (!objectKinds.includes(kind)) warn('proximity-kind-unused', pid, `邻近规则 ${pid}: 地图里没有 kind 为 ${kind} 的物件`);
        }
        for (const enemyType of rule.enemyTypes || []) {
          if (!enemyTypes.includes(enemyType)) warn('proximity-kind-unused', pid, `邻近规则 ${pid}: 地图里没有 enemyType 为 ${enemyType} 的敌人`);
        }
      }
    }

    for (const note of data.reviewNotes || []) {
      const nid = register(note, '备注');
      if (!NOTE_STATUSES.includes(note.status)) error('note-status', nid, `备注 ${nid}: status 非法`);
      // Absent or "" means "not pinned to an entity"; anything else must name a real id.
      if (present(note.targetId) && note.targetId !== '' && (typeof note.targetId !== 'string' || !ids.has(note.targetId))) error('note-target', nid, `备注 ${nid}: targetId 不存在 ${note.targetId}`);
      if (note.at !== undefined) {
        if (!isPoint(note.at)) error('point-invalid', nid, `备注 ${nid}: at 格式错误`);
        else if (!inBounds(note.at)) error('point-out-of-bounds', nid, `备注 ${nid}: at 超出 bounds`);
      }
      if (note.floorId !== undefined && !floorById.has(note.floorId)) error('floor-unknown', nid, `备注 ${nid}: 未知楼层 ${note.floorId}`);
    }

    if (root.WorkbenchTerrain?.validateTerrain) {
      const tVal = root.WorkbenchTerrain.validateTerrain(data, { ids, inBounds });
      for (const e of tVal.errors || []) errors.push(e);
      for (const w of tVal.warnings || []) warnings.push(w);
    }
    if (root.WorkbenchNextGen?.validateNextGen) {
      const nVal = root.WorkbenchNextGen.validateNextGen(data, { ids });
      for (const e of nVal.errors || []) errors.push(e);
      for (const w of nVal.warnings || []) warnings.push(w);
    }

    return {
      errors,
      warnings,
      stats: {
        rooms: rooms.length,
        terrainSurfaces: (data.terrain?.surfaces || []).length,
        objects: objects.length,
        enemies: (data.enemies || []).length,
        routes: (data.routes || []).length,
        doors: (data.doors || []).length,
        stairs: (data.stairs || []).length,
        water: (data.water || []).length,
        windows: (data.windows || []).length,
        art: (data.art || []).length,
        vfx: (data.vfx || []).length,
        storyNodes: (data.storyNodes || []).length,
        cutscenes: (data.cutscenes || []).length,
      },
    };
  }

  const api = { validate, pointInPolygon, segmentDistance, segmentPolygonDistance, polygonArea };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WorkbenchValidate = api;
})(typeof window !== 'undefined' ? window : globalThis);


/* === viewer-pacing.js === */
/* Pacing calculation: pressure along the main route from nearby enemies,
   with optional wall-occlusion attenuation (solid walls attenuate pressure while doorways pass through).
   Chart drawing lives in workbench.js; this file owns the algorithm and geometry helpers. */
(() => {
  'use strict';
  const inPoly = (point, polygon) => {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const xi = polygon[i][0], zi = polygon[i][1];
      const xj = polygon[j][0], zj = polygon[j][1];
      if (((zi > point[1]) !== (zj > point[1])) && (point[0] < (xj - xi) * (point[1] - zi) / (zj - zi) + xi)) inside = !inside;
    }
    return inside;
  };
  const resample = (points, step) => {
    const out = [[0, points[0][0], points[0][1], points[0][2]]];
    let total = 0;
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i], b = points[i + 1];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const count = Math.max(1, Math.ceil(length / step));
      for (let k = 1; k <= count; k++) {
        const t = k / count;
        const y = Number.isFinite(a[2]) && Number.isFinite(b[2]) ? a[2] + (b[2] - a[2]) * t : undefined;
        out.push([total + length * t, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, y]);
      }
      total += length;
    }
    return out;
  };
  const segDist = (point, a, b) => {
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const length = dx * dx + dz * dz;
    const t = length ? Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dz) / length)) : 0;
    return Math.hypot(point[0] - a[0] - t * dx, point[1] - a[1] - t * dz);
  };

  // Proper 2D segment intersection test (excludes tiny endpoint grazing).
  const segmentsCross = (a, b, c, d) => {
    const abx = b[0] - a[0], abz = b[1] - a[1];
    const cdx = d[0] - c[0], cdz = d[1] - c[1];
    const denom = abx * cdz - abz * cdx;
    if (Math.abs(denom) < 1e-8) return false;
    const acx = c[0] - a[0], acz = c[1] - a[1];
    const t = (acx * cdz - acz * cdx) / denom;
    const u = (acx * abz - acz * abx) / denom;
    return t > 0.01 && t < 0.99 && u > 0.01 && u < 0.99;
  };

  const cutEdgeByDoors = (a, b, doors) => {
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 0.15) return [];
    const ux = dx / len, uz = dz / len;
    const cuts = [];
    for (const door of doors || []) {
      if (!door.points || door.points.length !== 2) continue;
      if (door.initial === 'closed') continue;
      const mid = [(door.points[0][0] + door.points[1][0]) / 2, (door.points[0][1] + door.points[1][1]) / 2];
      if (segDist(mid, a, b) > 0.25) continue;
      const t0 = (door.points[0][0] - a[0]) * ux + (door.points[0][1] - a[1]) * uz;
      const t1 = (door.points[1][0] - a[0]) * ux + (door.points[1][1] - a[1]) * uz;
      const lo = Math.max(0, Math.min(t0, t1));
      const hi = Math.min(len, Math.max(t0, t1));
      if (hi - lo > 0.05) cuts.push([lo, hi]);
    }
    if (!cuts.length) return [[a, b]];
    cuts.sort((x, y) => x[0] - y[0]);
    const spans = [];
    let cur = 0;
    const pt = t => [a[0] + ux * t, a[1] + uz * t];
    for (const [lo, hi] of cuts) {
      if (lo > cur + 0.05) spans.push([pt(cur), pt(lo)]);
      cur = Math.max(cur, hi);
    }
    if (len > cur + 0.05) spans.push([pt(cur), pt(len)]);
    return spans;
  };

  const buildFloorWalls = (rooms = [], doors = [], floors = []) => {
    const floorHeight = new Map(floors.map(f => [f.id, f.height > 0 ? f.height : 3]));
    const G = typeof window !== 'undefined' ? window.WorkbenchGeometry : (typeof require === 'function' ? (() => { try { return require('./map-geometry.js'); } catch { return null; } })() : null);
    const byFloor = new Map();
    const roomsByFloor = new Map();
    for (const room of rooms || []) {
      if (!room.points || room.points.length < 3) continue;
      const fid = room.floorId || 'default';
      if (!roomsByFloor.has(fid)) roomsByFloor.set(fid, []);
      roomsByFloor.get(fid).push(room);
    }
    for (const [fid, fRooms] of roomsByFloor.entries()) {
      const fDoors = (doors || []).filter(d => (d.floorId || 'default') === fid && d.points?.length === 2);
      const openDoors = fDoors.filter(d => d.initial !== 'closed');
      const wallHeightOf = room => (Number.isFinite(room.wallHeight) ? room.wallHeight : (floorHeight.get(fid) || 3));
      const segs = [];
      if (G && typeof G.wallRuns === 'function' && typeof G.wallSpans === 'function') {
        // Same typed runs as the 3D view (wallHeight + openEdges + edgeOverrides); windows never open sight lines.
        const runs = G.wallRuns(fRooms, wallHeightOf, { floorHeight: floorHeight.get(fid) || 3 });
        for (const run of runs) {
          for (const [p, q] of G.wallSpans(run.a, run.b, openDoors)) {
            segs.push([p, q]);
          }
        }
      } else {
        for (const room of fRooms) {
          if (wallHeightOf(room) <= 0.1) continue;
          const openSet = new Set(Array.isArray(room.openEdges) ? room.openEdges : []);
          for (let i = 0; i < room.points.length; i++) {
            if (openSet.has(i)) continue;
            const a = room.points[i], b = room.points[(i + 1) % room.points.length];
            for (const span of cutEdgeByDoors(a, b, openDoors)) segs.push(span);
          }
        }
      }
      for (const d of fDoors) {
        if (d.initial === 'closed') segs.push([d.points[0], d.points[1]]);
      }
      byFloor.set(fid, segs);
    }
    return byFloor;
  };

  const countWallCrossings = (p1, p2, walls) => {
    if (!walls || !walls.length) return 0;
    let count = 0;
    const minX = Math.min(p1[0], p2[0]), maxX = Math.max(p1[0], p2[0]);
    const minZ = Math.min(p1[1], p2[1]), maxZ = Math.max(p1[1], p2[1]);
    for (let i = 0; i < walls.length; i++) {
      const w = walls[i];
      const a = w[0], b = w[1];
      if (Math.max(a[0], b[0]) < minX || Math.min(a[0], b[0]) > maxX || Math.max(a[1], b[1]) < minZ || Math.min(a[1], b[1]) > maxZ) continue;
      if (segmentsCross(p1, p2, a, b)) count++;
    }
    return count;
  };

  const occludedFactor = (p1, p2, walls, attenuation = 0.28) => {
    const crossings = countWallCrossings(p1, p2, walls);
    return crossings === 0 ? 1 : Math.pow(attenuation, crossings);
  };

// Research basis (primary sources verified):
  // - M. Booth (Valve, 2009), "The AI Systems of Left 4 Dead": intensity accumulates on damage /
  //   close events, does NOT decay while actively engaged, decays over time otherwise; pacing
  //   population phases Build Up -> Sustain Peak (3-5s) -> Peak Fade -> Relax (30-45s).
  // - J. Schell, The Art of Game Design (3rd ed., 2019): interest curves over TIME, nested scales.
  // - Diagnostic rules and reference interest-curve shape adapted from MIT-licensed `fun-curve`
  //   by bunhine0452 (https://github.com/bunhine0452/ai-game-designer, MIT). See THIRD_PARTY_NOTICES.md.
  const rootRef = () => (typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : {}));
  const tierWeight = enemy => (enemy.tier === 'boss' ? 6 : enemy.tier === 'elite' ? 3 : 1);
  const weightOf = (enemy, weights = {}) => weights[enemy.enemyType] ?? weights[enemy.archetype] ?? tierWeight(enemy);

  const REFERENCE_SHAPE = [
    [0.0, 0.30], [0.05, 0.75], [0.12, 0.35], [0.28, 0.55], [0.36, 0.40],
    [0.52, 0.70], [0.60, 0.50], [0.78, 0.85], [0.88, 1.00], [1.0, 0.45],
  ];

  const asMapData = (opts = {}) => (opts.data && typeof opts.data === 'object' ? opts.data : {
    meta: opts.meta || {}, routes: opts.routes || [], enemies: opts.enemies || [],
    rooms: opts.rooms || [], doors: opts.doors || [], floors: opts.floors || [],
    objects: opts.objects || [], stairs: opts.stairs || [], terrain: opts.terrain,
    events: opts.events || [], links: opts.links || [], storyNodes: opts.storyNodes || [],
    cutscenes: opts.cutscenes || [], art: opts.art || [], vfx: opts.vfx || [],
  });

  const nearestRouteS = (route, x, z) => {
    let bestD = Infinity, bestS = 0, acc = 0;
    for (let i = 0; i < route.length - 1; i++) {
      const a = route[i], b = route[i + 1];
      const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
      const len = Math.sqrt(l2);
      const t = l2 > 1e-6 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2)) : 0;
      const d = Math.hypot(x - (a[0] + dx * t), z - (a[1] + dz * t));
      if (d < bestD) { bestD = d; bestS = acc + len * t; }
      acc += len;
    }
    return bestS;
  };

  function createEngine(mapData, cfg = {}) {
    const R = rootRef();
    const T = R.WorkbenchTerrain || null, S = R.WorkbenchSpatial || null, G = R.WorkbenchGeometry || null;
    const terrainSurfaces = mapData.terrain?.surfaces || [];
    const hasTerrain = Boolean(T && terrainSurfaces.length);
    const compiled = hasTerrain ? T.compileTerrain(mapData) : null;
    const floors = mapData.floors || [], rooms = mapData.rooms || [];
    const enemies = (mapData.enemies || []).filter(e => e && Array.isArray(e.center) && e.center.length >= 2);
    const lambda = Number.isFinite(cfg.lambda) && cfg.lambda > 0 ? cfg.lambda : (mapData.meta?.pacing?.lambda || 5.5);
    const verticalLambda = Number.isFinite(cfg.verticalLambda) && cfg.verticalLambda > 0 ? cfg.verticalLambda : (mapData.meta?.pacing?.verticalLambda || 2.2);
    const wallAttenuation = Number.isFinite(cfg.wallAttenuation) ? cfg.wallAttenuation : 0.28;
    const weights = cfg.weights || mapData.meta?.pacing?.weights || {};
    const elevation = new Map(floors.map(f => [f.id, Number.isFinite(f.elevation) ? f.elevation : 0]));
    const elevOf = fid => elevation.get(fid) ?? 0;

    const groundAt = (x, z, hintY) => {
      const hy = Number.isFinite(hintY) ? hintY : 0;
      const candidates = [];
      if (hasTerrain) {
        for (const h of T.sampleAllLayersAt(mapData, x, z, { compiled })) {
          candidates.push({ y: h.y, layer: h.layer ?? 0, surfaceId: h.surfaceId, kind: 'terrain' });
        }
      }
      for (const r of rooms) {
        if (Array.isArray(r.points) && r.points.length >= 3 && inPoly([x, z], r.points)) {
          candidates.push({ y: elevOf(r.floorId), layer: `floor:${r.floorId || 'default'}`, surfaceId: null, roomId: r.id, kind: 'room' });
        }
      }
      if (candidates.length) {
        candidates.sort((a, b) => Math.abs(a.y - hy) - Math.abs(b.y - hy));
        return { ...candidates[0], found: true };
      }
      return { y: hy, layer: hasTerrain ? 0 : `floor:${mapData.meta?.defaultFloor || 'default'}`, surfaceId: null, kind: 'fallback', found: false };
    };

    const groundCache = new Map();
    const groundCached = (x, z, hintY) => {
      const key = `${x.toFixed(2)}|${z.toFixed(2)}|${(Number.isFinite(hintY) ? hintY : 0).toFixed(1)}`;
      if (groundCache.has(key)) return groundCache.get(key);
      const g = groundAt(x, z, hintY);
      if (groundCache.size < 40000) groundCache.set(key, g);
      return g;
    };

    const blockerCache = new Map();
    const blockersAt = y => {
      const bucket = Math.round(y * 2) / 2;
      if (blockerCache.has(bucket)) return blockerCache.get(bucket);
      let segs = [];
      if (S?.collectUnifiedBlockers) {
        segs = S.collectUnifiedBlockers(mapData, y, { compiled: compiled || undefined, overrides: cfg.overrides || {}, stepHeight: 0.45, playerHeight: 1.8 });
      }
      blockerCache.set(bucket, segs);
      return segs;
    };

    const pressureAt = (px, pz, py, pLayer, enemySubset, wallOcclusion) => {
      let p = 0;
      const nearby = [];
      const blockers = wallOcclusion ? blockersAt(py) : null;
      for (const item of enemySubset) {
        const dyAbs = Math.abs(py - item.y), dx = px - item.x, dz = pz - item.z;
        if (Math.abs(dx) > lambda * 8 + 20 || Math.abs(dz) > lambda * 8 + 20) continue;
        const d3 = Math.hypot(dx, dz, py - item.y);
        const vf = Math.exp(-Math.max(0, dyAbs - 1.0) / verticalLambda) * (pLayer === item.layer ? 1 : 0.85);
        if (vf < 0.004) continue;
        let factor = vf, blocked = false;
        if (blockers) {
          const crossings = countWallCrossings([px, pz], [item.x, item.z], blockers);
          if (crossings > 0) { factor *= Math.pow(wallAttenuation, crossings); blocked = true; }
        }
        const nearBonus = d3 <= 5.0 ? 0.55 : 0;
        p += (item.weight ?? 1) * (Math.exp(-d3 / (lambda * 1.35)) + nearBonus) * factor * 1.6;
        if (Math.hypot(dx, dz) <= 9 && dyAbs <= 2.5 && !blocked) nearby.push(item.enemy);
      }
      return { p, nearby };
    };

    const roomAt = (x, z, y) => {
      const matches = rooms.filter(r => Array.isArray(r.points) && r.points.length >= 3 && inPoly([x, z], r.points));
      if (!matches.length) return null;
      matches.sort((a, b) => Math.abs(elevOf(a.floorId) - y) - Math.abs(elevOf(b.floorId) - y));
      return matches[0];
    };

    const combat = R.WorkbenchNextGen?.normalizeCombatConfig ? R.WorkbenchNextGen.normalizeCombatConfig(mapData.meta) : (mapData.meta?.combat || {});
    const rawDps = (Number(combat.attackDamage) || 34) / Math.max(0.15, Number(combat.attackCooldown) || 0.42);
    const effectiveDPS = Math.max(8, rawDps * (Number(mapData.meta?.pacing?.dpsEfficiency) || 0.55));

    return { mapData, T, S, G, hasTerrain, compiled, rooms, floors, elevOf, groundAt, groundCached, blockersAt, pressureAt, roomAt, enemies, weights, lambda, verticalLambda, effectiveDPS };
  }

  function buildRouteProfile(mapData, eng) {
    const routes = mapData.routes || [];
    const main = routes.find(r => r.kind === 'main') || routes[0];
    const exit = routes.find(r => r.kind === 'exit');
    if (!main || !Array.isArray(main.points) || main.points.length < 2) return { pts: [], L_m: 0, posAt: () => ({ x: 0, z: 0, y: 0, layer: 0, s: 0 }), L_routePts: [] };
    const route = main.points.concat(exit ? exit.points.slice(1) : []);
    const elevation = new Map(eng.floors.map(f => [f.id, eng.elevOf(f.id)]));
    const basePts = route.map(p => [p[0], p[1], Number.isFinite(p[2]) ? p[2] : elevation.get(main.floorId) ?? 0]);
    if (eng.hasTerrain) {
      let prevY = basePts[0][2];
      for (let i = 0; i < basePts.length; i++) {
        const src = route[i];
        if (src && Number.isFinite(src[2])) { prevY = src[2]; continue; }
        const g = eng.groundCached(basePts[i][0], basePts[i][1], prevY);
        basePts[i][2] = g.y; prevY = g.y;
      }
    }
    const rs = resample(basePts, 1).map(([s, x, z, yHint]) => {
      const g = eng.groundCached(x, z, yHint);
      return { s, x, z, y: g.found ? g.y : (yHint ?? 0), layer: g.layer };
    });
    const L_m = rs[rs.length - 1].s;
    const posAt = s => {
      const sc = Math.max(0, Math.min(L_m, s));
      for (let i = 1; i < rs.length; i++) {
        if (rs[i].s >= sc) {
          const a = rs[i - 1], b = rs[i], f = (sc - a.s) / Math.max(1e-6, b.s - a.s);
          return { s: sc, x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, y: a.y + (b.y - a.y) * f, layer: f < 0.5 ? a.layer : b.layer };
        }
      }
      const l = rs[rs.length - 1];
      return { ...l };
    };
    return { pts: rs, L_m, posAt, routePlan: basePts };
  }

  function extractDamageAreaHazards(actions) {
    const out = [];
    for (const a of actions || []) {
      if (a?.type !== 'damage_area' || !Array.isArray(a.at)) continue;
      const x = Number(a.at[0]), z = Number(a.at[1]);
      if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
      out.push({ x, z, y: Number.isFinite(Number(a.at[2])) ? Number(a.at[2]) : null, radius: Number(a.radius) > 0 ? Number(a.radius) : 3, damage: Number(a.damage) > 0 ? Number(a.damage) : 20 });
    }
    return out;
  }

  function hazardPressureAt(eng, x, y, z, hazards) {
    const vals = [];
    for (const h of hazards || []) {
      const hy = Number.isFinite(h.y) ? h.y : (eng.groundCached(h.x, h.z, y)?.y ?? y);
      const dy = y - hy, dyAbs = Math.abs(dy), d3 = Math.hypot(x - h.x, z - h.z, dy), rad = Math.max(1.2, h.radius || 3);
      const hw = Math.min(3.2, Math.max(0.7, (h.damage || 20) / 11)) * Math.min(1.4, Math.max(0.75, rad / 3));
      const vf = Math.exp(-Math.max(0, dyAbs - 1.0) / eng.verticalLambda);
      if (vf < 0.01) continue;
      const rf = d3 <= rad ? (1 - 0.2 * (d3 / rad)) : 0.8 * Math.exp(-(d3 - rad) / Math.max(1.0, rad * 0.55));
      const v = hw * rf * vf;
      if (v > 0.01) vals.push(v);
    }
    if (!vals.length) return 0;
    vals.sort((a, b) => b - a);
    return (vals[0] || 0) + 0.45 * (vals[1] || 0) + 0.2 * (vals[2] || 0);
  }

  // Shared Mechanic Pressure Profiles — ONE catalog shared by generator, runtime tags, prompts and curve.
  // Future mechanics can be added without editing engine code via meta.pacing.mechanicProfiles (custom key -> profile)
  // or attached to storyNodes / events / links via `mechanics: ['qte', { type:'barrage', peak:8.5 }]` + `pacingPressure`.
  const DEFAULT_MECHANIC_PROFILES = {
    qte: {
      label: 'QTE 限时反应', color: '#9b4cb8',
      base: 3.4, peak: 8.0, defaultDurationSec: 10, rampSec: 0.5, pulsePeriodSec: 2.3, pulseWidth: 0.32,
      tauUpSec: 0.45, tauHoldSec: 2.2, novelty: true, corridor: false,
      keywords: ['qte', '限时反应', '限时按键', '快速反应', '连按', '快速连打', '按键窗口', 'quick time', 'timed reaction'],
      triggerTypes: [],
    },
    barrage: {
      label: '弹雨/陨石躲避', color: '#d96825',
      base: 3.8, peak: 7.8, defaultDurationSec: 12, rampSec: 1.3, pulsePeriodSec: 2.3, pulseWidth: 0.48,
      tauUpSec: 1.0, tauHoldSec: 7.5, novelty: true, corridor: true, confinementBoost: true,
      keywords: ['barrage', 'bullet_hell', 'bullet hell', 'bullethell', 'danmaku', 'projectile rain', 'meteor rain', 'meteor shower', 'fireball rain', '弹雨', '弹幕', '陨石雨', '落星雨', '流星火雨', '火雨', '箭雨', '落雷阵', '枪林弹雨', '躲避陨石', '躲避弹雨', '躲陨石'],
      triggerTypes: [],
    },
    parkour: {
      label: '特殊跳跃/跑酷', color: '#238c85',
      base: 3.2, peak: 7.0, defaultDurationSec: 12, rampSec: 1.0, pulsePeriodSec: 2.7, pulseWidth: 0.4,
      tauUpSec: 0.8, tauHoldSec: 5.0, novelty: true, corridor: true,
      keywords: ['parkour', 'platforming', 'platform jump', 'jump challenge', 'wall jump', 'double jump', 'grapple swing', '跑酷', '平台跳跃', '跳跃挑战', '连续跳跃', '断桥跳跃', '二段跳', '蹬墙跳', '特殊跳跃', '跳跃机关', '弹跳板', '钩索摆荡'],
      triggerTypes: [],
    },
    pursuit: {
      label: '追逐/逃亡', color: '#b63f3f',
      base: 4.4, peak: 8.0, defaultDurationSec: 14, rampSec: 2.0, pulsePeriodSec: 4.8, pulseWidth: 0.3,
      tauUpSec: 1.3, tauHoldSec: 8.0, novelty: true, corridor: true,
      keywords: ['chase sequence', 'chase', 'pursuit', 'escape run', 'timed escape', '逃亡', '追逐战', '追逐', '追击', '限时撤离', '限时逃生', '被追杀'],
      triggerTypes: [],
    },
    stealth: {
      label: '潜行视线压迫', color: '#486da6',
      base: 2.8, peak: 6.4, defaultDurationSec: 14, rampSec: 2.4, pulsePeriodSec: 6.2, pulseWidth: 0.32,
      tauUpSec: 1.6, tauHoldSec: 7.0, novelty: false, corridor: true,
      keywords: ['stealth sight', '潜行压迫', '潜入警戒', '视线潜行', '躲避视线'],
      triggerTypes: ['stealth_sight'],
    },
    special: {
      label: '特殊玩法', color: '#6a55b8',
      base: 3.6, peak: 7.4, defaultDurationSec: 12, rampSec: 1.4, pulsePeriodSec: 3.2, pulseWidth: 0.42,
      tauUpSec: 1.1, tauHoldSec: 7.0, novelty: true, corridor: false,
      keywords: ['minigame', 'special mode', 'rhythm game', 'rhythm minigame', 'turret sequence', 'vehicle section', 'on-rails', 'on rails', '特殊玩法', '小游戏', '节奏玩法', '音游玩法', '载具战', '炮塔射击', '轨道射击', '特殊操作模式'],
      triggerTypes: [],
    },
  };

  function resolveMechanicProfiles(mapData) {
    const custom = mapData?.meta?.pacing?.mechanicProfiles;
    const out = {};
    for (const [k, v] of Object.entries(DEFAULT_MECHANIC_PROFILES)) out[k] = { ...v };
    if (custom && typeof custom === 'object') {
      for (const [k, v] of Object.entries(custom)) {
        if (!v || typeof v !== 'object') continue;
        out[k] = { ...(out[k] || { label: k, color: '#6a55b8', base: 3.6, peak: 7.2, defaultDurationSec: 12, rampSec: 1.4, pulsePeriodSec: 3.0, pulseWidth: 0.42, tauUpSec: 1.2, tauHoldSec: 7.0, novelty: true, keywords: [k] }), ...v };
        if (!Array.isArray(out[k].keywords)) out[k].keywords = [k];
      }
    }
    return out;
  }

  function keywordHit(text, kw) {
    if (!text || !kw) return false;
    const low = String(text).toLowerCase(), k = String(kw).toLowerCase();
    if (/^[\x00-\x7F]+$/.test(k)) {
      // ASCII keywords: require word boundaries (avoid matching 'qte' inside words, 'chase' inside 'purchase' etc.)
      const esc = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
      return new RegExp(`(^|[^a-z0-9])${esc}([^a-z0-9]|$)`, 'i').test(low);
    }
    return low.includes(k);
  }

  function parseMechanicBrief(text, profiles = DEFAULT_MECHANIC_PROFILES) {
    const s = String(text || '');
    const types = [];
    for (const [key, prof] of Object.entries(profiles || DEFAULT_MECHANIC_PROFILES)) {
      const kws = [...(prof.keywords || []), key];
      if (kws.some(kw => keywordHit(s, kw))) types.push(key);
    }
    return { types, labels: Object.fromEntries(types.map(k => [k, (profiles[k] || {}).label || k])) };
  }

  // Extract mechanic keys & per-beat overrides from entity metadata (mechanics, tags, triggerType, title/name).
  function extractEntityMechanics(entity, profiles = DEFAULT_MECHANIC_PROFILES) {
    if (!entity || typeof entity !== 'object') return { keys: [], overrides: {} };
    const explicit = new Set(), soft = new Set(), overrides = {};
    const absorb = entry => {
      if (!entry) return;
      if (typeof entry === 'string') {
        const k = entry.trim();
        if (k) explicit.add(k);
      } else if (typeof entry === 'object') {
        const k = String(entry.type || entry.kind || entry.mechanic || entry.id || '').trim();
        if (k) {
          explicit.add(k);
          const ov = {};
          for (const f of ['peak', 'base', 'durationSec', 'rampSec', 'pulsePeriodSec']) if (Number.isFinite(Number(entry[f]))) ov[f] = Number(entry[f]);
          overrides[k] = { ...(overrides[k] || {}), ...ov };
        }
      }
    };
    for (const e of Array.isArray(entity.mechanics) ? entity.mechanics : []) absorb(e);
    for (const t of Array.isArray(entity.tags) ? entity.tags : []) {
      const s = String(t || '').trim();
      if (profiles[s]) explicit.add(s);
    }
    const trig = entity.triggerType;
    for (const [k, prof] of Object.entries(profiles)) {
      if (trig && Array.isArray(prof.triggerTypes) && prof.triggerTypes.includes(trig)) explicit.add(k);
    }
    // Text keywords on name/title/description are secondary signals (never override explicit order)
    const txt = [entity.name, entity.title, entity.label, entity.description].filter(Boolean).join(' ');
    if (txt) {
      for (const [k, prof] of Object.entries(profiles)) {
        if ((prof.keywords || []).some(kw => keywordHit(txt, kw))) soft.add(k);
      }
    }
    // Preserve catalog order with explicit keys first
    const keys = [];
    const order = [...Object.keys(profiles), ...explicit.keys()];
    for (const k of order) {
      if (explicit.has(k) || soft.has(k)) {
        // Bare custom string in `mechanics` (not a known profile yet): still respected as custom special mechanic
        if (!keys.includes(k)) keys.push(k);
      }
    }
    for (const k of explicit) if (!keys.includes(k)) keys.push(k);
    const explicitKeys = [...explicit];
    return { keys, explicitKeys, overrides };
  }

  function mechanicProfileFor(type, mapData, overrides = {}) {
    const all = resolveMechanicProfiles(mapData);
    const base = all[type] || { ...DEFAULT_MECHANIC_PROFILES.special, label: type || DEFAULT_MECHANIC_PROFILES.special.label };
    return { ...base, ...(overrides || {}) };
  }

  // Walkable cross-section width perpendicular to route at route coordinate s (same physical layer & height).
  function estimateWalkableWidth(eng, x, z, hintY, layer, s, routeInfo) {
    const pA = routeInfo.posAt(Math.max(0, s - 2)), pB = routeInfo.posAt(Math.min(routeInfo.L_m, s + 2));
    let tx = pB.x - pA.x, tz = pB.z - pA.z;
    const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    const nx = -tz, nz = tx;
    const baseLayer = layer !== undefined && layer !== null ? layer : (eng.groundCached(x, z, hintY)?.layer ?? 0);
    const baseY = Number.isFinite(hintY) ? hintY : (eng.groundCached(x, z, hintY)?.y ?? 0);
    const walkableAt = (px, pz) => {
      if (eng.hasTerrain) {
        for (const h of eng.T.sampleAllLayersAt(eng.mapData, px, pz, { compiled: eng.compiled })) {
          if (h.layer === baseLayer && Math.abs(h.y - baseY) <= 0.85) {
            const raw = (eng.mapData.terrain?.surfaces || []).find(su => su.id === h.surfaceId);
            if (raw && (raw.walkable === false || raw.kind === 'riverbed')) return false;
            return true;
          }
        }
      }
      // Also count rooms on same elevation or fallback to center validity on non-terrain maps
      for (const r of eng.rooms) {
        const ry = eng.elevOf(r.floorId);
        if (Array.isArray(r.points) && inPoly([px, pz], r.points) && Math.abs(ry - baseY) <= 1.2) return true;
      }
      return false;
    };
    const step = 0.5, maxR = 12;
    let left = 0, right = 0, leftMiss = 0, rightMiss = 0;
    for (let d = step; d <= maxR; d += step) {
      if (walkableAt(x - nx * d, z - nz * d)) { left = d; leftMiss = 0; } else { leftMiss += step; if (leftMiss > 1.05) break; }
    }
    for (let d = step; d <= maxR; d += step) {
      if (walkableAt(x + nx * d, z + nz * d)) { right = d; rightMiss = 0; } else { rightMiss += step; if (rightMiss > 1.05) break; }
    }
    const width = left + right + 0.5;
    // Narrow bridges/corridors confine dodging space: confinement factor 1.0 on >=9m wide halls, up to 1.95 on ~2m bridges
    const confinement = Math.max(1, Math.min(1.95, Math.sqrt(9 / Math.max(1.2, width))));
    return { widthM: Number(width.toFixed(2)), confinement: Number(confinement.toFixed(3)) };
  }

  // Integrate mechanic tags, barrage corridors, standalone QTE/parkour/pursuit/special beats, extraBeats into one beat list.
  function integrateMechanicBeats({ nonHaz, hazardBeats, rules, mapData, eng, routeInfo, profiles, nodes, nodeById, cutsceneById, sourcePos }) {
    const result = [...nonHaz.map(b => ({ ...b })), ...hazardBeats.map(b => ({ ...b }))];
    const nodeMechCache = new Map(), ruleMechCache = new Map();
    const mechOfNode = id => {
      if (!nodeMechCache.has(id)) nodeMechCache.set(id, extractEntityMechanics(nodeById.get(id), profiles));
      return nodeMechCache.get(id);
    };
    const ruleById = new Map(rules.map(r => [r.id, r]));
    const mechOfRule = id => {
      if (!ruleMechCache.has(id)) ruleMechCache.set(id, extractEntityMechanics(ruleById.get(id), profiles));
      return ruleMechCache.get(id);
    };

    for (const b of result) {
      const emN = b.nodeId ? mechOfNode(b.nodeId) : { keys: [], overrides: {} };
      const nObj = b.nodeId ? nodeById.get(b.nodeId) : null;
      const rObj = b.ruleId ? ruleById.get(b.ruleId) : null;
      const emR = rObj ? mechOfRule(rObj.id) : { keys: [], overrides: {} };
      b.mechanicTags = [...new Set([...(b.mechanicTags || []), ...emR.keys, ...emN.keys])];
      b.profileOverrides = { ...emR.overrides, ...(rObj?.pacingPressure || {}), ...emN.overrides, ...(nObj?.pacingPressure || {}) };
      if (!b.mechanicType && b.kind !== 'boss') {
        const pri = ['pursuit', 'parkour', 'qte', 'barrage', 'special'].find(t => b.mechanicTags.includes(t));
        if (pri) b.mechanicType = pri;
      }
      if (rObj && (rObj.triggerConfig?.repeatable || rObj.triggerType === 'capture_point')) b.isRepeatableHazard = true;
    }

    // Upgrade pure hazard corridors with barrage signatures into mechanicType='barrage' segments
    for (const b of result) {
      if (b.kind !== 'hazard') continue;
      const hzCount = (b.hazards || []).length;
      if (b.mechanicTags.includes('barrage') || hzCount >= 3 || b.isRepeatableHazard || b.hazardRepeatable) {
        b.kind = 'mechanic'; b.mechanicType = 'barrage';
        b.mechanicTags = [...new Set([...b.mechanicTags, 'barrage'])];
        b.mechanicDurationSec = b.profileOverrides?.durationSec || 12;
      }
    }

    const addStandalone = beat => {
      const mType = beat.mechanicType;
      // If an existing non-mechanic beat at nearly same route position already carries this mechanic modifier, merge into it
      const host = result.find(b => b.kind !== 'mechanic' && Math.abs((b.playerS ?? b.s) - beat.s) <= 7 && (b.mechanicTags || []).includes(mType));
      if (host) {
        host.profileOverrides = { ...(beat.profileOverrides || {}), ...(host.profileOverrides || {}) };
        host.hazards = [...(host.hazards || []), ...(beat.hazards || []).filter(h => !(host.hazards || []).some(x => Math.hypot(x.x - h.x, x.z - h.z) < 1.2))];
        return;
      }
      result.push(beat);
    };

    // Standalone storyNode mechanic beats (not already bound to a combat/boss beat)
    let orderBase = 5000;
    for (const n of nodes) {
      if (result.some(b => b.nodeId === n.id)) continue;
      const em = extractEntityMechanics(n, profiles);
      if (!em.explicitKeys.length) continue;
      const mk = em.explicitKeys[0];
      const pos = Array.isArray(n.position) && n.position.length >= 2 ? [Number(n.position[0]) || 0, Number(n.position[1]) || 0] : [routeInfo.routePlan[0][0], routeInfo.routePlan[0][1]];
      const s = nearestRouteS(routeInfo.routePlan, pos[0], pos[1]);
      const prof = profiles[mk] || DEFAULT_MECHANIC_PROFILES.special;
      const po = { ...em.overrides, ...(n.pacingPressure || {}) };
      const dur = Number(po.durationSec) || (n.cutsceneId && Number(cutsceneById.get(n.cutsceneId)?.duration)) || prof.defaultDurationSec || 10;
      const corridor = Boolean(prof.corridor);
      const halfSpan = Math.min(12, Math.max(4, dur * 0.4));
      addStandalone({
        id: `mech_node_${n.id}`, nodeId: n.id, label: n.title || prof.label, kind: 'mechanic', mechanicType: mk, mechanicTags: em.explicitKeys,
        pos, s, playerS: s,
        sStartSpan: corridor ? Math.max(0, Math.min(routeInfo.L_m, s - halfSpan)) : s,
        sEndSpan: corridor ? Math.max(0, Math.min(routeInfo.L_m, s + halfSpan)) : s,
        enemyIds: [], candidateSpawn: [], hazards: extractDamageAreaHazards([...(n.onEnterActions || []), ...(n.onCompleteActions || [])]),
        objKillIds: [], prereqs: n.prereqs || [], mechanicDurationSec: dur, profileOverrides: po, order: orderBase++,
      });
    }

    // Explicit mechanic rules (e.g. QTE interact events, parkour/pursuit/pursuit prompt events) not already represented as wave beats
    for (const r of rules) {
      if (r.triggerType === 'boss_phase') continue;
      const em = extractEntityMechanics(r, profiles);
      const keys = em.explicitKeys || [];
      if (!keys.length) continue;
      const mk = keys[0];
      if (mk === 'barrage') continue; // barrage comes from hazard segments above
      if (result.some(b => b.kind === 'mechanic' && b.mechanicType === mk && b._ruleId === r.id)) continue;
      let pos = null;
      const existingRb = result.find(b => b.ruleId === r.id && Array.isArray(b.pos));
      if (existingRb) pos = [existingRb.pos[0], existingRb.pos[1]];
      const hzL = extractDamageAreaHazards(r.actions || []);
      if (!pos && hzL.length) pos = [hzL.reduce((a, h) => a + h.x, 0) / hzL.length, hzL.reduce((a, h) => a + h.z, 0) / hzL.length];
      if (!pos) for (const fid of r.from || []) { pos = sourcePos(fid); if (pos) break; }
      if (!pos) pos = [routeInfo.routePlan[0][0], routeInfo.routePlan[0][1]];
      pos = [Number(pos[0]) || 0, Number(pos[1]) || 0];
      const s = nearestRouteS(routeInfo.routePlan, pos[0], pos[1]);
      const prof = profiles[mk] || DEFAULT_MECHANIC_PROFILES.special;
      const po = { ...em.overrides, ...(r.pacingPressure || {}) };
      const dur = Number(po.durationSec) || Number(r.triggerConfig?.durationSec) || prof.defaultDurationSec || 10;
      const corridor = Boolean(prof.corridor);
      const halfSpan = Math.min(10, Math.max(3, dur * 0.3));
      addStandalone({
        id: `mech_rule_${r.id}`, _ruleId: r.id, label: r.name || prof.label, kind: 'mechanic', mechanicType: mk, mechanicTags: keys,
        pos, s, playerS: s,
        sStartSpan: corridor ? Math.max(0, Math.min(routeInfo.L_m, s - halfSpan)) : s,
        sEndSpan: corridor ? Math.max(0, Math.min(routeInfo.L_m, s + halfSpan)) : s,
        enemyIds: [], candidateSpawn: [], hazards: extractDamageAreaHazards(r.actions || []),
        objKillIds: [], prereqs: [], mechanicDurationSec: dur, profileOverrides: po, order: orderBase++,
      });
    }

    // Explicit programmatic hook: meta.pacing.extraBeats = [{ label, mechanic, at:[x,z] | s, durationSec, peak, ... }]
    const extra = mapData?.meta?.pacing?.extraBeats;
    if (Array.isArray(extra)) {
      for (const eb of extra) {
        if (!eb || typeof eb !== 'object') continue;
        const mk = String(eb.mechanic || eb.type || 'special');
        let pos = Array.isArray(eb.at) ? [Number(eb.at[0]) || 0, Number(eb.at[1]) || 0] : null;
        let s = Number.isFinite(Number(eb.s)) ? Number(eb.s) : (pos ? nearestRouteS(routeInfo.routePlan, pos[0], pos[1]) : routeInfo.L_m * 0.5);
        s = Math.max(0, Math.min(routeInfo.L_m, s));
        if (!pos) pos = [routeInfo.posAt(s).x, routeInfo.posAt(s).z];
        const prof = mechanicProfileFor(mk, mapData, eb);
        const po = { ...eb };
        delete po.mechanic; delete po.type; delete po.at; delete po.s; delete po.label;
        addStandalone({
          id: `mech_extra_${result.length}`, label: eb.label || prof.label, kind: 'mechanic', mechanicType: mk, mechanicTags: [mk],
          pos, s, playerS: s, sStartSpan: prof.corridor ? Math.max(0, s - 6) : s, sEndSpan: prof.corridor ? Math.min(routeInfo.L_m, s + 6) : s,
          enemyIds: [], candidateSpawn: [], hazards: [], objKillIds: [], prereqs: [],
          mechanicDurationSec: Number(prof.durationSec) || Number(eb.durationSec) || prof.defaultDurationSec || 10, profileOverrides: po, order: orderBase++,
        });
      }
    }

    // Merge adjacent standalone mechanic beats of the same mechanicType within 9m route distance (prevents tile-by-tile fragmentation)
    const mechOnly = result.filter(b => b.kind === 'mechanic').sort((a, b) => a.s - b.s || (a.order || 0) - (b.order || 0));
    const nonMech = result.filter(b => b.kind !== 'mechanic');
    const mergedMech = [];
    for (const m of mechOnly) {
      const last = mergedMech[mergedMech.length - 1];
      if (last && last.mechanicType === m.mechanicType && m.s - (last.sMax ?? last.s) <= 10) {
        last.sMax = Math.max(last.sMax ?? last.s, m.s);
        last.sStartSpan = Math.min(last.sStartSpan ?? last.s, m.sStartSpan ?? m.s);
        last.sEndSpan = Math.max(last.sEndSpan ?? last.s, m.sEndSpan ?? m.s);
        last.prereqs = [...new Set([...(last.prereqs || []), ...(m.prereqs || [])])];
        last.mechanicTags = [...new Set([...last.mechanicTags, ...m.mechanicTags])];
        for (const h of m.hazards || []) if (!last.hazards.some(x => Math.hypot(x.x - h.x, x.z - h.z) < 1.2)) last.hazards.push(h);
        last.mechanicDurationSec = Math.max(last.mechanicDurationSec || 8, m.mechanicDurationSec || 8);
        last.profileOverrides = { ...(m.profileOverrides || {}), ...(last.profileOverrides || {}) };
        continue;
      }
      // Corridor hazards/parkour already have authored sStartSpan/sEndSpan -> keep separate unless fragmented pure tags
      mergedMech.push({ ...m, sMax: m.s, _isStandalone: Boolean(m.id?.startsWith('mech_')) });
    }

    // Final per-beat confinement estimate for barrage/hazard segments on narrow bridges/corridors
    for (const b of [...nonMech, ...mergedMech]) {
      if (b.mechanicType === 'barrage' || b.kind === 'hazard') {
        const midS = Number.isFinite(b.sStartSpan) && Number.isFinite(b.sEndSpan) ? (b.sStartSpan + b.sEndSpan) / 2 : (b.playerS ?? b.s);
        const pos = routeInfo.posAt(midS);
        const w = estimateWalkableWidth(eng, pos.x, pos.z, pos.y, pos.layer, midS, routeInfo);
        b.walkableWidthM = w.widthM;
        b.confinement = w.confinement;
      }
    }
    return [...nonMech, ...mergedMech];
  }


  // Plan causal encounter segments along golden path with expected durations.
  function planBeats(mapData, eng, routeInfo) {
    const G = eng.G;
    const pacingCfg = mapData.meta?.pacing || {};
    const rules = G?.collectTriggerRules ? G.collectTriggerRules(mapData) : [...(mapData.events || []), ...(mapData.links || [])];
    const nodes = (mapData.storyNodes || []).filter(Boolean).slice().sort((a, b) => (a.step ?? 0) - (b.step ?? 0));
    const nodeById = new Map(nodes.map(n => [n.id, n]));
    const cutsceneById = new Map((mapData.cutscenes || []).map(c => [c.id, c]));
    const enemyById = new Map(eng.enemies.map(e => [e.id, e]));
    const roomById = new Map(eng.rooms.map(r => [r.id, r]));
    const bossPhaseRules = rules.filter(r => r.triggerType === 'boss_phase');
    const profiles = resolveMechanicProfiles(mapData);

    const cutsceneSpawnIds = cid => {
      const ids = [];
      for (const tr of cutsceneById.get(cid)?.tracks || []) {
        if (tr?.type !== 'signal') continue;
        for (const a of tr.actions || []) {
          if (a.type === 'spawn_npc' && a.targetId) ids.push(a.targetId);
          if (a.type === 'spawn_wave') for (const id of a.enemyIds || []) ids.push(id);
        }
      }
      return ids;
    };
    const spawnNpcTargets = new Set();
    for (const r of rules) for (const a of r.actions || []) if (a.type === 'spawn_npc' && a.targetId) spawnNpcTargets.add(a.targetId);
    for (const cs of mapData.cutscenes || []) for (const id of cutsceneSpawnIds(cs.id)) spawnNpcTargets.add(id);
    for (const n of nodes) for (const a of [...(n.onEnterActions || []), ...(n.onCompleteActions || [])]) if (a.type === 'spawn_npc' && a.targetId) spawnNpcTargets.add(a.targetId);
    const hiddenAtStart = e => Boolean(e.initialHidden) || spawnNpcTargets.has(e.id);

    const sourcePos = id => {
      const e = enemyById.get(id);
      if (e) return [e.center[0], e.center[1], e.elevation];
      const n = nodeById.get(id);
      if (n?.position) return [n.position[0], n.position[1], n.position[2]];
      const o = (mapData.objects || []).find(x => x.id === id);
      const r = roomById.get(id);
      const obj = o || r;
      if (obj?.points?.length) {
        const xs = obj.points.map(p => p[0]), zs = obj.points.map(p => p[1]);
        return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
      }
      const ts = (mapData.terrain?.surfaces || []).find(s => s.id === id);
      if (ts?.points?.length) {
        const xs = ts.points.map(p => p[0]), zs = ts.points.map(p => p[1]);
        return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
      }
      return null;
    };

    const raw = [];
    // A) Initial deployed enemy clusters along route (spatial clusters, not spawn stages)
    const initEnemies = eng.enemies.filter(e => !hiddenAtStart(e)).map(e => ({
      e, s: nearestRouteS(routeInfo.routePlan, e.center[0], e.center[1]), yOverride: Number.isFinite(e.elevation) ? e.elevation : null,
      g: eng.groundCached(e.center[0], e.center[1], Number.isFinite(e.elevation) ? e.elevation : eng.elevOf(e.floorId)),
    })).sort((a, b) => a.s - b.s);
    const clusters = [];
    for (const item of initEnemies) {
      const last = clusters[clusters.length - 1];
      const iy = item.yOverride !== null ? item.yOverride : item.g.y;
      const itemLayer = !last || last.items[0].g.layer === item.g.layer;
      if (last && itemLayer && item.s - last.sMax <= 11 && Math.abs(iy - last.yAvg) <= 2.8) {
        last.items.push(item); last.sMax = Math.max(last.sMax, item.s);
        last.yAvg = last.items.reduce((s, x) => s + (x.yOverride !== null ? x.yOverride : x.g.y), 0) / last.items.length;
      } else clusters.push({ items: [item], sMax: item.s, yAvg: iy });
    }
    for (const c of clusters) {
      const ids = c.items.map(x => x.e.id);
      const sAvg = c.items.reduce((s, x) => s + x.s, 0) / c.items.length;
      const cx = c.items.reduce((s, x) => s + x.e.center[0], 0) / c.items.length, cz = c.items.reduce((s, x) => s + x.e.center[1], 0) / c.items.length;
      const isBoss = c.items.some(x => x.e.tier === 'boss');
      const matchNode = nodes.find(n => (n.kind === 'combat' || n.kind === 'boss') && (n.objectives || []).some(o => o.type === 'kill_enemies' && (o.targetIds || []).some(id => ids.includes(id))));
      raw.push({
        id: `init_${raw.length}`, label: matchNode?.title || (isBoss ? '首领遭遇' : `敌群 · ${c.items.length} 个目标`), kind: isBoss ? 'boss' : 'combat',
        pos: [cx, cz], s: sAvg, playerS: sAvg, enemyIds: ids, hazards: [], nodeId: matchNode?.id || null, prereqs: [],
        objKillIds: ids, candidateSpawn: [], ruleIds: [],
      });
    }

    // B) Spawn / cutscene / pure hazard rule beats
    const claimed = new Set();
    for (const r of rules) {
      const acts = r.actions || [];
      const ids = [];
      const csIds = [];
      for (const a of acts) {
        if (a.type === 'spawn_npc' && a.targetId) ids.push(a.targetId);
        if (a.type === 'spawn_wave') for (const id of a.enemyIds || []) ids.push(id);
        if (a.type === 'play_cutscene') for (const id of cutsceneSpawnIds(a.cutsceneId || a.targetId)) csIds.push(id);
      }
      if (r.triggerType === 'boss_phase') {
        const hz = extractDamageAreaHazards(acts);
        // Attach to matching boss beat below (boss phase handled inside boss timeline)
        r._phaseHazards = hz;
        continue;
      }
      const allIds = [...new Set([...ids, ...csIds])];
      const hz = extractDamageAreaHazards(acts);
      if (!allIds.length && !hz.length) continue;
      const freshIds = allIds.filter(id => !claimed.has(id) && enemyById.has(id));
      if (!freshIds.length && !hz.length) continue;
      for (const id of freshIds) claimed.add(id);
      let pos = null;
      if (freshIds.length) {
        const ex = freshIds.map(id => enemyById.get(id)).filter(Boolean);
        pos = [ex.reduce((a, e) => a + e.center[0], 0) / ex.length, ex.reduce((a, e) => a + e.center[1], 0) / ex.length];
      } else if (hz.length) {
        pos = [hz.reduce((a, h) => a + h.x, 0) / hz.length, hz.reduce((a, h) => a + h.z, 0) / hz.length];
      } else {
        for (const fid of r.from || []) { pos = sourcePos(fid); if (pos) break; }
      }
      if (!pos) pos = [routeInfo.routePlan[0][0], routeInfo.routePlan[0][1]];
      pos = [Number(pos[0]) || 0, Number(pos[1]) || 0];
      const nodeRef = nodes.find(n => (n.onEnterActions || []).some(a => a.cutsceneId && ids.length) || (n.objectives || []).some(o => (o.targetIds || []).some(id => freshIds.includes(id))));
      const isBossSpawn = freshIds.some(id => enemyById.get(id)?.tier === 'boss');
      let cutLeadSec = 0;
      if (isBossSpawn) {
        for (const a of acts) if (a.type === 'play_cutscene') cutLeadSec = Math.max(cutLeadSec, Number(cutsceneById.get(a.cutsceneId || a.targetId)?.duration) || 0);
        // Also cutscene spawned via storyNode cutsceneId later attached below
      }
      raw.push({
        id: `rule_${r.id}`, ruleId: r.id, label: r.name || (hz.length ? '预警陷阱区' : '增援波次'),
        kind: hz.length && !allIds.length ? 'hazard' : (isBossSpawn ? 'boss' : 'wave'),
        pos: [pos[0], pos[1]], s: nearestRouteS(routeInfo.routePlan, pos[0], pos[1]), playerS: nearestRouteS(routeInfo.routePlan, pos[0], pos[1]),
        enemyIds: freshIds, candidateSpawn: freshIds, hazards: hz, objKillIds: [],
        nodeId: nodeRef?.id || null, prereqs: nodeRef?.prereqs || [], leadCutsceneSec: cutLeadSec, cutsceneIds: acts.filter(a => a.type === 'play_cutscene').map(a => a.cutsceneId || a.targetId), isRepeatableHazard: Boolean(r.triggerConfig?.repeatable || r.triggerType === 'capture_point'),
        killIds: (r.triggerType === 'kill' || r.triggerType === 'kill_all') ? (r.from || []).filter(id => enemyById.has(id)) : [],
        order: raw.length,
      });
    }

    // C) StoryNodes: link combat titles to initial clusters; cutscene-spawned bosses & finale nodes
    for (const n of nodes) {
      const nodeActions = [...(n.onEnterActions || [])];
      const nIds = [];
      for (const o of n.objectives || []) if (o.type === 'kill_enemies') for (const id of o.targetIds || []) nIds.push(id);
      const spawnIds = [];
      for (const a of nodeActions) {
        if (a.type === 'spawn_npc' && a.targetId) spawnIds.push(a.targetId);
        if (a.type === 'spawn_wave') for (const id of a.enemyIds || []) spawnIds.push(id);
        if (a.type === 'play_cutscene') for (const id of cutsceneSpawnIds(a.cutsceneId || a.targetId)) spawnIds.push(id);
      }
      if (n.cutsceneId) for (const id of cutsceneSpawnIds(n.cutsceneId)) spawnIds.push(id);
      const uniqueSpawn = [...new Set(spawnIds)].filter(id => enemyById.has(id));
      const fresh = uniqueSpawn.filter(id => !claimed.has(id));
      const pos = Array.isArray(n.position) ? [n.position[0], n.position[1]] : null;
      const hz = extractDamageAreaHazards(nodeActions);
      if (n.kind === 'finale') {
        raw.push({ id: `node_${n.id}`, nodeId: n.id, label: n.title || '收尾', kind: 'resolution', pos: pos || [0, 0], s: pos ? nearestRouteS(routeInfo.routePlan, pos[0], pos[1]) : routeInfo.L_m, playerS: pos ? nearestRouteS(routeInfo.routePlan, pos[0], pos[1]) : routeInfo.L_m, enemyIds: [], candidateSpawn: [], hazards: [], objKillIds: [], prereqs: n.prereqs || [], order: raw.length, durationOverride: (n.cutsceneId && Number(cutsceneById.get(n.cutsceneId)?.duration)) || 6 });
        continue;
      }
      if (!fresh.length && n.kind === 'cutscene' && hz.length) {
        raw.push({ id: `node_${n.id}`, nodeId: n.id, label: n.title || '预警段落', kind: 'hazard', pos: pos || [0, 0], s: pos ? nearestRouteS(routeInfo.routePlan, pos[0], pos[1]) : 0, playerS: pos ? nearestRouteS(routeInfo.routePlan, pos[0], pos[1]) : 0, enemyIds: [], candidateSpawn: [], hazards: hz, objKillIds: [], prereqs: n.prereqs || [], order: raw.length });
        continue;
      }
      if (!nIds.length && !fresh.length) continue;
      // Match an initial cluster or existing beat
      const match = raw.find(st => !st.matchedNode && nIds.length && st.objKillIds.length && nIds.some(id => st.objKillIds.includes(id)));
      if (match) {
        match.nodeId = match.nodeId || n.id; match.matchedNode = true; match.label = n.title || match.label; match.prereqs = [...new Set([...(match.prereqs || []), ...(n.prereqs || [])])];
      } else {
        for (const id of fresh) claimed.add(id);
        const isBoss = fresh.some(id => enemyById.get(id)?.tier === 'boss') || n.kind === 'boss';
        let cutLead = 0;
        for (const a of nodeActions) if (a.type === 'play_cutscene') cutLead = Math.max(cutLead, Number(cutsceneById.get(a.cutsceneId || a.targetId)?.duration) || 0);
        if (n.cutsceneId) cutLead = Math.max(cutLead, Number(cutsceneById.get(n.cutsceneId)?.duration) || 0);
        raw.push({
          id: `node_${n.id}`, nodeId: n.id, label: n.title || '战斗段', kind: isBoss ? 'boss' : (fresh.length ? 'wave' : 'combat'),
          pos: pos || (fresh[0] ? [enemyById.get(fresh[0]).center[0], enemyById.get(fresh[0]).center[1]] : [0, 0]),
          s: pos ? nearestRouteS(routeInfo.routePlan, pos[0], pos[1]) : 0, playerS: pos ? nearestRouteS(routeInfo.routePlan, pos[0], pos[1]) : 0,
          enemyIds: fresh.length ? fresh : nIds.filter(id => enemyById.has(id)), candidateSpawn: fresh, hazards: hz, objKillIds: nIds, prereqs: n.prereqs || [], leadCutsceneSec: cutLead, order: raw.length,
        });
      }
    }

    // Remove pure-hazard rules that actually belong to boss arena (within 14m of a boss beat and overlapping boss hazards)?
    // Keep corridor hazards ordered along route; merge adjacent pure-hazard beats within 14m along route.
    const nonHaz = raw.filter(s => s.kind !== 'hazard');
    const hazList = raw.filter(s => s.kind === 'hazard').sort((a, b) => a.s - b.s);
    const mergedHaz = [];
    for (const h of hazList) {
      const last = mergedHaz[mergedHaz.length - 1];
      if (last && h.s - last.sMax <= 14) {
        last.sMax = Math.max(last.sMax, h.s); last._items.push(h);
      } else mergedHaz.push({ s: h.s, sMax: h.s, _items: [h] });
    }
    const hazardBeats = mergedHaz.map((g, gi) => {
      const items = g._items;
      if (items.length === 1) {
        const one = items[0];
        const hzs = (one.hazards || []).map(h => nearestRouteS(routeInfo.routePlan, h.x, h.z)).filter(Number.isFinite);
        const lo = hzs.length ? Math.min(...hzs) : (one.s || 0), hi = hzs.length ? Math.max(...hzs) : (one.s || 0) + 6;
        return { ...one, sStartSpan: Math.max(0, Math.min(routeInfo.L_m, lo - 2)), sEndSpan: Math.max(0, Math.min(routeInfo.L_m, Math.max(lo + 4, hi + 2))) };
      }
      const hazards = [];
      for (const h of items.flatMap(x => x.hazards || [])) if (!hazards.some(k => Math.hypot(k.x - h.x, k.z - h.z) < 1.2)) hazards.push(h);
      const sMin = Math.min(...items.map(x => x.s)), sMax = Math.max(...items.map(x => x.s));
      const labelCount = new Map();
      for (const it of items) if (it.label) labelCount.set(it.label, (labelCount.get(it.label) || 0) + 1);
      let bestLabel = '连续预警区', bestLc = 0;
      for (const [lbl, cnt] of labelCount.entries()) if (cnt > bestLc) { bestLc = cnt; bestLabel = lbl; }
      const hzS = hazards.map(h => nearestRouteS(routeInfo.routePlan, h.x, h.z));
      const hMinS = hzS.length ? Math.max(0, Math.min(sMin, ...hzS) - 2) : sMin, hMaxS = hzS.length ? Math.min(routeInfo.L_m, Math.max(sMax, ...hzS) + 2) : sMax;
      return { id: `hazard_seg_${gi}`, label: bestLabel, hazardRepeatable: items.some(x => x.isRepeatableHazard), kind: 'hazard', pos: [(Math.min(...items.map(x => x.pos[0])) + Math.max(...items.map(x => x.pos[0]))) / 2, (Math.min(...items.map(x => x.pos[1])) + Math.max(...items.map(x => x.pos[1]))) / 2], s: (sMin + sMax) / 2, playerS: (sMin + sMax) / 2, sStartSpan: hMinS, sEndSpan: hMaxS, enemyIds: [], candidateSpawn: [], hazards, objKillIds: [], prereqs: [], order: Math.min(...items.map(x => x.order || 0)) };
    });

    const allBeats = integrateMechanicBeats({ nonHaz, hazardBeats, rules, mapData, eng, routeInfo, profiles, nodes, nodeById, cutsceneById, sourcePos });
    // Causal edges for topological ordering (kill_all from wave A -> wave B; storyNode prereqs; boss_phase order inside boss handled separately)
    const idToBeat = new Map(allBeats.map(b => [b.id, b]));
    const edges = new Map(allBeats.map(b => [b.id, new Set()]));
    const spawnedInBeat = id => allBeats.find(b => (b.candidateSpawn || []).includes(id));
    for (const b of allBeats) {
      for (const eid of b.killIds || []) { const prev = spawnedInBeat(eid); if (prev && prev.id !== b.id) edges.get(prev.id).add(b.id); }
      for (const pid of b.prereqs || []) { const pb = allBeats.find(x => x.nodeId === pid); if (pb && pb.id !== b.id) edges.get(pb.id).add(b.id); }
      // Spawning boss cutscene beat must precede boss_phase? boss_phase handled inside boss beat below.
    }
    const remaining = new Set(allBeats.map(b => b.id)), ordered = [];
    while (remaining.size) {
      let ready = [...remaining].filter(id => ![...edges.entries()].some(([src, dsts]) => dsts.has(id) && remaining.has(src)));
      if (!ready.length) ready = [...remaining];
      ready.sort((a, b) => idToBeat.get(a).s - idToBeat.get(b).s || (idToBeat.get(a).order || 0) - (idToBeat.get(b).order || 0));
      remaining.delete(ready[0]); ordered.push(idToBeat.get(ready[0]));
    }

    // Attach boss_phase mechanics rules into matching boss beat by boss identity; split boss fight into phases by hpPercent.
    const usedPhaseRules = new Set();
    const resultBeats = [];
    for (const b of ordered) {
      const bossIdsInBeat = (b.enemyIds || []).filter(id => enemyById.get(id)?.tier === 'boss');
      if (b.kind === 'boss' && bossIdsInBeat.length) {
        // Find associated boss kill node if not already merged: attach kill node objective label if present
        const killNode = nodes.find(n => n.kind === 'boss' && (n.objectives || []).some(o => o.type === 'kill_enemies' && (o.targetIds || []).some(id => bossIdsInBeat.includes(id))));
        const killIds = (killNode ? (killNode.objectives || []).flatMap(o => o.targetIds || []) : b.objKillIds).filter(id => enemyById.has(id));
        // Link kill node's prereqs that reference an earlier cutscene node -> cutscene lead duration if cutscene spawns this boss
        let cutLead = b.leadCutsceneSec || 0;
        if (killNode) {
          for (const pid of killNode.prereqs || []) {
            const pn = nodeById.get(pid);
            if (pn?.cutsceneId && cutsceneSpawnIds(pn.cutsceneId).some(id => bossIdsInBeat.includes(id))) cutLead = Math.max(cutLead, Number(cutsceneById.get(pn.cutsceneId)?.duration) || 0);
          }
        }
        // Merge pure-spawn boss beat with its kill node into ONE boss fight (no duplicate boss beats!)
        const existing = resultBeats.find(rb => rb.kind === 'boss' && (rb.bossIds || []).some(id => bossIdsInBeat.includes(id)));
        if (existing) {
          existing.objKillIds = [...new Set([...existing.objKillIds, ...killIds])];
          existing.label = killNode?.title || existing.label;
          existing.leadCutsceneSec = Math.max(existing.leadCutsceneSec || 0, cutLead);
          for (const id of killIds) if (!existing.enemyIds.includes(id) && enemyById.has(id)) existing.enemyIds.push(id);
          continue;
        }
        const phaseRules = bossPhaseRules.filter(r => (r.from || []).includes(bossIdsInBeat[0]) || (r.from || []).some(id => bossIdsInBeat.includes(id)));
        for (const r of phaseRules) usedPhaseRules.add(r.id);
        phaseRules.sort((a, b) => (Number(b.triggerConfig?.hpPercent) || 50) - (Number(a.triggerConfig?.hpPercent) || 50));
        const subs = [{ label: `${enemyById.get(bossIdsInBeat[0])?.name || '首领'} · 一阶段`, hazards: b.hazards || [], frac0: 0, frac1: 1, phaseIdx: 0 }];
        let prevF = 0;
        for (const pr of phaseRules) {
          const f = Math.max(prevF + 0.05, Math.min(0.9, (100 - (Number(pr.triggerConfig?.hpPercent) || 50)) / 100));
          subs[subs.length - 1].frac1 = f;
          subs.push({ label: pr.name || `二阶段 · ${pr.triggerConfig?.hpPercent || 50}%`, hazards: pr._phaseHazards || extractDamageAreaHazards(pr.actions), frac0: f, frac1: 1, phaseIdx: subs.length });
          prevF = f;
        }
        resultBeats.push({ ...b, bossIds: bossIdsInBeat, label: killNode?.title || b.label, objKillIds: killIds, prereqs: [...new Set([...(b.prereqs || []), ...(killNode?.prereqs || [])])], leadCutsceneSec: cutLead, subPhases: subs, hazards: [] });
      } else if (b.kind !== 'hazard' || !bossIdsInBeat.length) {
        resultBeats.push(b);
      }
    }

    // Estimate durations & lay out contiguous timeline with travel gaps between encounters
    const travelSpeed = Number(pacingCfg.travelSpeedMps) || Math.max(2.2, Number(mapData.meta?.player?.walkSpeed) || 4.2) * 0.85;
    const fightFactor = Number(pacingCfg.fightTimeFactor) || 2.4;
    const minRest = Number(pacingCfg.minRestSec) || 4.5;
    let t = 0;
    const timeline = []; // timeline segments including travel/cutscene/fight
    let prevS = 0;
    const beatSummaries = [];
    for (const b of resultBeats) {
      const enemyS = (b.enemyIds || []).map(id => { const e = enemyById.get(id); return e ? nearestRouteS(routeInfo.routePlan, e.center[0], e.center[1]) : null; }).filter(v => v !== null);
      const rawDestS = enemyS.length ? enemyS.reduce((a, v) => a + v, 0) / enemyS.length : (b.playerS ?? b.s);
      const destS = Number.isFinite(rawDestS) ? Math.max(0, Math.min(routeInfo.L_m, rawDestS)) : prevS;
      b.playerS = destS;
      let travelT = Math.max(minRest, Math.abs(destS - prevS) / travelSpeed);
      if (b.kind === 'hazard' && Number.isFinite(b.sStartSpan)) {
        // Entering hazard corridor directly from its start
        const enterT = Math.max(2, Math.abs(b.sStartSpan - prevS) / travelSpeed);
        travelT = enterT;
      }
      const tTravelStart = t, tTravelEnd = t + travelT;
      if (travelT > 0.05) timeline.push({ kind: 'travel', label: '行进与喘息', tStart: tTravelStart, tEnd: tTravelEnd, sFrom: prevS, sTo: b.kind === 'hazard' && Number.isFinite(b.sStartSpan) ? b.sStartSpan : destS, beatId: b.id });
      t = tTravelEnd;

      const beatStart = t;
      if (b.leadCutsceneSec > 0) {
        const ct = Math.min(30, b.leadCutsceneSec);
        timeline.push({ kind: 'cutscene', label: b.label + ' · 剧情演出', tStart: t, tEnd: t + ct, sFrom: destS, sTo: destS, beatId: b.id });
        t += ct;
      }
      if (b.kind === 'resolution') {
        const dur = b.durationOverride || 6;
        timeline.push({ kind: 'resolution', label: b.label, tStart: t, tEnd: t + dur, sFrom: destS, sTo: destS, beatId: b.id, beat: b });
        b._tStart = beatStart; b._tEnd = t + dur; b._dur = dur + Math.max(0, t - beatStart);
        t += dur;
        prevS = destS;
        continue;
      }
      const hpSum = (b.enemyIds || []).reduce((s, id) => { const e = enemyById.get(id); return s + (Number(e?.hp) || (e?.tier === 'boss' ? 500 : 60)); }, 0);
      let fightDur;
      if (b.kind === 'boss' && b.subPhases) {
        fightDur = Math.max(22, Math.min(95, (hpSum / eng.effectiveDPS) * 1.35));
        for (const sp of b.subPhases) {
          const d = fightDur * (sp.frac1 - sp.frac0);
          timeline.push({ kind: 'boss_phase', label: sp.label, tStart: t, tEnd: t + d, sFrom: destS, sTo: destS, beatId: b.id, beat: b, subPhase: sp });
          t += d;
        }
        b._dur = t - beatStart;
        b._tStart = beatStart; b._tEnd = t; prevS = destS;
        continue;
      } else if (b.kind === 'hazard') {
        const spanLen = Number.isFinite(b.sStartSpan) ? Math.max(4, (b.sEndSpan - b.sStartSpan)) : 8;
        const cautionSpeed = travelSpeed * 0.55;
        fightDur = Math.max(6, spanLen / cautionSpeed + 2.5);
        const s0 = Number.isFinite(b.sStartSpan) ? b.sStartSpan : destS, s1 = Number.isFinite(b.sEndSpan) ? b.sEndSpan : s0 + 8;
        timeline.push({ kind: 'hazard', label: b.label, tStart: t, tEnd: t + fightDur, sFrom: s0, sTo: s1, beatId: b.id, beat: b });
        t += fightDur;
        b._dur = fightDur;
        prevS = s1;
        b._tStart = beatStart; b._tEnd = t;
        continue;
      } else {
        fightDur = Math.max(9, Math.min(48, (hpSum / eng.effectiveDPS) * fightFactor));
      }
      if (b.kind === 'mechanic') {
        const prof = mechanicProfileFor(b.mechanicType, mapData, b.profileOverrides || {});
        const corridor = Boolean(prof.corridor || b.mechanicType === 'barrage' || Number.isFinite(b.sStartSpan) && b.sEndSpan > b.sStartSpan + 1);
        let dur = Number(b.profileOverrides?.durationSec || b.mechanicDurationSec) || prof.defaultDurationSec || 10;
        if (b.mechanicType === 'barrage') {
          const spanLen = Number.isFinite(b.sStartSpan) && Number.isFinite(b.sEndSpan) ? Math.max(5, b.sEndSpan - b.sStartSpan) : 10;
          dur = Math.max(dur * 0.75, spanLen / (travelSpeed * 0.6) + 2.5);
        }
        dur = Math.max(4, Math.min(48, dur));
        const s0 = Number.isFinite(b.sStartSpan) ? b.sStartSpan : destS;
        const s1 = corridor ? (Number.isFinite(b.sEndSpan) ? b.sEndSpan : s0) : s0;
        timeline.push({ kind: 'mechanic', label: b.label, tStart: t, tEnd: t + dur, sFrom: s0, sTo: s1, beatId: b.id, beat: b, mechanicType: b.mechanicType, profileOverrides: b.profileOverrides || {}, confinement: b.confinement || 1 });
        t += dur;
        b._dur = dur; b._tStart = beatStart; b._tEnd = t; prevS = s1;
        continue;
      }
      timeline.push({ kind: b.kind || 'combat', label: b.label, tStart: t, tEnd: t + fightDur, sFrom: destS, sTo: destS, beatId: b.id, beat: b, centerS: destS });
      t += fightDur;
      b._tStart = beatStart; b._tEnd = t; b._dur = fightDur;
      prevS = destS;
    }
    return { timeline, beats: resultBeats, hiddenAtStart, effectiveDPS: eng.effectiveDPS };
  }

  function simulatePredicted(mapData, eng, plan, routeInfo, wallOcclusion, cfg = {}) {
    const pacingCfg = mapData.meta?.pacing || {};
    const dt = 0.25;
    const totalT = plan.timeline.length ? plan.timeline[plan.timeline.length - 1].tEnd : 0;
    const tauUp = Number(pacingCfg.tauUpSec) || 1.6;
    const tauHold = Number(pacingCfg.tauHoldSec) || 9.0;   // Booth: minimal decay while actively engaged
    const tauRelax = Number(pacingCfg.tauRelaxSec) || 7.0; // decay during relief/travel
    const saturation = Number(pacingCfg.saturation) || 8.5;
    const peakThresh = Number(pacingCfg.peakThreshold) || 6.2;
    const exitThresh = peakThresh * 0.72;
    const sustainMinSec = Number(pacingCfg.sustainSec) || 4.0; // L4D Sustain Peak 3-5s
    const profilesMap = resolveMechanicProfiles(mapData);

    const samples = [];
    let I = 0.3, mode = 'build', modeT = 0, beatIdx = -1;

    for (let t = 0; t <= totalT + 1e-6; t += dt) {
      // Advance timeline segment index
      while (beatIdx < plan.timeline.length - 1 && plan.timeline[beatIdx + 1].tStart <= t) beatIdx++;
      const seg = plan.timeline[Math.max(0, beatIdx)] || plan.timeline[0];
      if (!seg) break;
      const prog = Math.max(0, Math.min(1, (t - seg.tStart) / Math.max(0.01, seg.tEnd - seg.tStart)));
      let sPos = seg.sFrom;
      if (seg.kind === 'travel' || seg.kind === 'hazard' || (seg.kind === 'mechanic' && Math.abs(seg.sTo - seg.sFrom) > 0.01)) sPos = seg.sFrom + (seg.sTo - seg.sFrom) * prog;
      let pos = routeInfo.posAt(sPos);

      let stimItems = [], P_haz = 0, U = 0, nearbyNow = [], engaged = false, tuUse = tauUp, thUse = tauHold, outRelaxNow = false;
      const inFight = seg.kind === 'combat' || seg.kind === 'wave' || seg.kind === 'boss' || seg.kind === 'boss_phase';
      if (seg.kind === 'travel') {
        // Ambient sight info for map marker only — does NOT feed emotional intensity during travel relief
        const ambient = eng.enemies.filter(e => !plan.hiddenAtStart(e)).map(e => resolvedEnemyItem(eng, e));
        nearbyNow = eng.pressureAt(pos.x, pos.z, pos.y, pos.layer, ambient, wallOcclusion).nearby.slice(0, 6);
      } else if (inFight || seg.kind === 'hazard') {
        const eb = plan.beats.find(b => b.id === seg.beatId);
        const aliveEnemies = (eb && inFight) ? eng.enemies.filter(e => (eb.enemyIds || []).includes(e.id)) : [];
        let aliveFactor = 1, phaseScale = 1;
        if (seg.kind === 'boss_phase' || seg.kind === 'boss') {
          aliveFactor = (0.92 + 0.08 * (1 - prog)) * Math.min(1, prog * 10 + 0.2);
          phaseScale = 1 + 0.22 * (seg.subPhase?.phaseIdx || 0);
        } else {
          aliveFactor = Math.min(1, prog * 5 + 0.1) * (1 - 0.88 * Math.pow(prog, 1.6));
        }
        stimItems = aliveEnemies.map(e => {
          const base = resolvedEnemyItem(eng, e);
          return { ...base, weight: base.weight * Math.max(0, aliveFactor) };
        });
        let baseY = pos.y, baseLayer = pos.layer;
        if (aliveEnemies.length) {
          const cx = aliveEnemies.reduce((sum, e) => sum + e.center[0], 0) / aliveEnemies.length;
          const cz = aliveEnemies.reduce((sum, e) => sum + e.center[1], 0) / aliveEnemies.length;
          const cg = eng.groundCached(cx, cz, pos.y);
          baseY = cg.found ? cg.y : pos.y; baseLayer = cg.found ? cg.layer : pos.layer;
          const isBossFight = seg.kind === 'boss_phase' || seg.kind === 'boss';
          const orbR = isBossFight ? 3.6 : 2.8;
          const ang = (2 * Math.PI * (t - seg.tStart)) / Math.max(4.5, (seg.tEnd - seg.tStart) * 0.35);
          const px = cx + orbR * Math.cos(ang), pz = cz + orbR * Math.sin(ang);
          const pg = eng.groundCached(px, pz, baseY);
          pos = { ...pos, x: px, z: pz, y: pg.found && Math.abs(pg.y - baseY) < 2.5 ? pg.y : baseY, layer: pg.layer !== undefined && Math.abs(pg.y - baseY) < 2.5 ? pg.layer : baseLayer };
        }
        const ep = eng.pressureAt(pos.x, pos.z, pos.y, pos.layer, stimItems, wallOcclusion);
        const hzList = seg.subPhase ? (seg.subPhase.hazards || []) : (seg.hazards || (seg.beat ? seg.beat.hazards : []) || []);
        P_haz = hazardPressureAt(eng, pos.x, pos.y, pos.z, hzList) * (0.8 + 0.2 * aliveFactor);
        const enemyP = ep.p * ((seg.kind === 'boss_phase' || seg.kind === 'boss') ? 0.72 : 1);
        const Ptot = (enemyP + P_haz * 2.2) * phaseScale;
        U = 10 * (1 - Math.exp(-Ptot / saturation));
        // Mechanic tags attached to a combat/wave beat add pulse texture (modifier hook, does not split the fight)
        if (seg.beat?.mechanicTags?.length) {
          const mp = mechanicProfileFor(seg.beat.mechanicTags[0], mapData, seg.beat.profileOverrides || {});
          const per = Math.max(1.2, Number(mp.pulsePeriodSec) || 2.6);
          const ph = ((t - seg.tStart) % per) / per;
          const pw = Math.exp(-Math.pow((ph - 0.32) / (Number(mp.pulseWidth) || 0.45), 2));
          U = Math.min(10, U + (Number(mp.peak) || 7) * 0.09 * pw);
        }
        nearbyNow = ep.nearby;
        engaged = (stimItems.length > 0 || P_haz > 0.3) && (U > 0.02 || I > 3.0);
      } else if (seg.kind === 'mechanic') {
        // Standalone mechanic gameplay segment (QTE / barrage / parkour / pursuit / stealth / custom special)
        const mt = seg.mechanicType || 'special';
        const prof = { ...(profilesMap[mt] || DEFAULT_MECHANIC_PROFILES.special), ...(seg.profileOverrides || {}) };
        const dur = Math.max(0.5, seg.tEnd - seg.tStart), lt = t - seg.tStart;
        const ramp = Math.max(0.25, Number(prof.rampSec) || 1.2);
        const smooth01 = x => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };
        const env = smooth01(Math.min(1, lt / ramp)) * smooth01(Math.min(1, (dur - lt) / Math.max(1.0, Math.min(3.5, dur * 0.2))));
        const period = Math.max(1.2, Number(prof.pulsePeriodSec) || 2.6);
        const ph = (((lt % period) + period) % period) / period;
        const pw = Math.exp(-Math.pow((ph - 0.32) / (Number(prof.pulseWidth) || 0.45), 2));
        const base = Number(prof.base) || 3.2, pk = Number(prof.peak) || 7.2;
        // Lateral weave (dodging) so player physically crosses hazard telegraph circles along route
        const pA = routeInfo.posAt(Math.max(0, sPos - 2)), pB = routeInfo.posAt(Math.min(routeInfo.L_m, sPos + 2));
        let tx = pB.x - pA.x, tz = pB.z - pA.z; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
        const weave = mt === 'qte' || mt === 'stealth' ? 0.3 : 1.15 * Math.sin(lt * 2.1);
        const px = pos.x - tz * weave, pz = pos.z + tx * weave;
        const pg = eng.groundCached(px, pz, pos.y);
        pos = { ...pos, x: px, z: pz, y: pg.found && Math.abs(pg.y - pos.y) < 2 ? pg.y : pos.y };
        const hzList = seg.beat?.hazards || [];
        P_haz = hazardPressureAt(eng, pos.x, pos.y, pos.z, hzList) * (0.8 + 0.2 * env);
        const pulseMix = mt === 'qte' ? (0.38 + 0.62 * pw) : (0.58 + 0.42 * pw);
        const uWave = base + (pk - base) * env * pulseMix;
        // Spatial hazard pressure is fused (weighted mean, never unbounded sum) so mechanic corridors don't blow past boss climax
        const conf = Number(seg.confinement) || 1;
        const uHazEmotion = 10 * (1 - Math.exp(-(P_haz * conf * 2.2) / saturation));
        const hazW = Math.min(0.38, P_haz * 0.18);
        U = Math.max(0, Math.min(10, (1 - hazW) * uWave + hazW * uHazEmotion * (0.45 + 0.55 * env)));
        tuUse = Number(prof.tauUpSec) || tauUp;
        thUse = Number(prof.tauHoldSec) || tauHold;
        engaged = env >= 0.08;
      }

      if (seg.kind === 'cutscene') {
        U = 4.6 + 1.8 * prog;
        I += (U - I) * (1 - Math.exp(-dt / 2.6));
        engaged = true;
      } else if (seg.kind === 'resolution') {
        outRelaxNow = true;
        I += (0.4 - I) * (1 - Math.exp(-dt / (tauRelax * 0.8)));
      } else if (engaged) {
        if (U >= I) I += (U - I) * (1 - Math.exp(-dt / tuUse));
        else I += (Math.max(U, 0.2) - I) * (1 - Math.exp(-dt / thUse));
      } else {
        I += (0.2 - I) * (1 - Math.exp(-dt / tauRelax));
      }
      I = Math.max(0, Math.min(10, I));

      // Annotative 4-phase rhythm state (Booth-style) for hover/diagnostics
      modeT += dt;
      if (mode === 'build' && I >= peakThresh) { mode = 'sustain'; modeT = 0; }
      else if (mode === 'sustain' && modeT >= sustainMinSec) { mode = 'fade'; modeT = 0; }
      else if (mode === 'fade' && I < exitThresh) { mode = 'relax'; modeT = 0; }
      else if (mode === 'relax' && ((engaged && I >= peakThresh * 0.85) || modeT >= 45)) { mode = 'build'; modeT = 0; }

      samples.push({
        s: Number(t.toFixed(2)), t: Number(t.toFixed(2)), p: Number(I.toFixed(3)),
        n: nearbyNow.length, nearby: nearbyNow.slice(0, 6),
        x: Number(pos.x.toFixed(2)), y: Number(pos.y.toFixed(2)), z: Number(pos.z.toFixed(2)),
        room: eng.roomAt(pos.x, pos.z, pos.y)?.id || null, phase: mode, beatKind: seg.kind, label: seg.label,
      });
    }

    if (!samples.length) {
      const calmDur = Math.max(30, routeInfo.L_m / 3.5);
      for (let t = 0; t <= calmDur + 1e-6; t += 0.5) {
        const pos = routeInfo.posAt((routeInfo.L_m * t) / calmDur);
        samples.push({ s: Number(t.toFixed(2)), t: Number(t.toFixed(2)), p: 0.6, n: 0, nearby: [], x: Number(pos.x.toFixed(2)), y: Number(pos.y.toFixed(2)), z: Number(pos.z.toFixed(2)), room: eng.roomAt(pos.x, pos.z, pos.y)?.id || null, phase: 'relax', beatKind: 'travel', label: '行进' });
      }
    }
    const L = Math.max(totalT || 1, samples[samples.length - 1].s || 1);
    let bestI = 0;
    for (let i = 1; i < samples.length; i++) if (samples[i].p > samples[bestI].p) bestI = i;
    const peak = { i: bestI, v: samples[bestI].p, s: samples[bestI].s, t: samples[bestI].t, room: samples[bestI].room, x: samples[bestI].x, z: samples[bestI].z, y: samples[bestI].y };
    const concurrentPeak = samples.reduce((m, s) => Math.max(m, s.n), 0);
    const restThreshold = Math.max(1.8, peak.v * 0.28);
    const rest = [];
    let start = null;
    samples.forEach((sm, idx) => {
      if (sm.p < restThreshold) { if (start === null) start = idx; }
      else {
        if (start !== null && sm.s - samples[start].s >= 4) rest.push([samples[start].s, samples[idx - 1].s]);
        start = null;
      }
    });
    if (start !== null && L - samples[start].s >= 4) rest.push([samples[start].s, L]);

    // Beat summaries with real durations and simulated peak/mean intensity
    const stages = plan.beats.map((b, idx) => {
      const pool = samples.filter(s => s.s >= (b._tStart || 0) - 0.01 && s.s <= (b._tEnd || 0) + 0.01);
      const maxP = pool.length ? pool.reduce((m, x) => Math.max(m, x.p), 0) : 0;
      const meanP = pool.length ? pool.reduce((s, x) => s + x.p, 0) / pool.length : maxP;
      const tStart = b._tStart || 0, tEnd = b._tEnd || tStart + 1;
      const midSample = samples.reduce((acc, s) => Math.abs(s.s - (tStart + tEnd) / 2) < Math.abs(acc.s - (tStart + tEnd) / 2) ? s : acc, samples[0]);
      return {
        index: idx, id: b.id, label: b.label, kind: b.kind, tStart: Number(tStart.toFixed(2)), tEnd: Number(tEnd.toFixed(2)), durationSec: Number((tEnd - tStart).toFixed(2)),
        s: Number(midSample.s.toFixed(2)), x: midSample.x, z: midSample.z, y: midSample.y, p: Number(maxP.toFixed(3)), meanP: Number(meanP.toFixed(3)),
        activeCount: (b.enemyIds || []).length, waveCount: (b.candidateSpawn || []).length, hazardCount: (b.hazards || []).length + (b.subPhases ? b.subPhases.reduce((n, sp) => n + (sp.hazards?.length || 0), 0) : 0),
        beatKind: b.kind, mechanicType: b.mechanicType || null, confinement: b.confinement ?? null, walkableWidthM: b.walkableWidthM ?? null,
      };
    });

    // Stage / beat view on TIME axis: envelope of peak per beat + smooth midline on time
    const envelope = [];
    for (const st of stages) {
      envelope.push({ s: st.tStart, p: st.meanP, label: st.label, stageIndex: st.index, n: st.activeCount });
      envelope.push({ s: (st.tStart + st.tEnd) / 2, p: st.p, label: st.label, stageIndex: st.index, n: st.activeCount });
      envelope.push({ s: st.tEnd, p: st.meanP, label: st.label, stageIndex: st.index, n: st.activeCount });
    }
    envelope.sort((a, b) => a.s - b.s);
    let sPeak = stages[0] || { p: 0, label: '', tStart: 0, tEnd: 0, index: 0 };
    for (const st of stages) if (st.p > sPeak.p) sPeak = st;

    return {
      L, routeLengthM: routeInfo.L_m, samples, peak, concurrentPeak, restThreshold, rest,
      stages, stagePacing: {
        mode: 'time_beats', L, bars: stages.map(st => ({ a: st.tStart, b: st.tEnd, p: st.p, meanP: st.meanP, label: st.label, kind: st.kind })),
        samples: envelope, peak: { i: stages.indexOf(sPeak), v: sPeak.p, s: (sPeak.tStart + sPeak.tEnd) / 2, label: sPeak.label, stageIndex: sPeak.index },
        restThreshold, rest, waveCount: stages.filter(s => s.waveCount > 0).length,
      },
    };
  }

  function resolvedEnemyItem(eng, e) {
    const hint = Number.isFinite(e.elevation) ? e.elevation : eng.elevOf(e.floorId);
    const g = eng.groundCached(e.center[0], e.center[1], hint);
    return { enemy: e, weight: eng.weights[e.enemyType] ?? eng.weights[e.archetype] ?? weightOf(e, {}), x: e.center[0], y: Number.isFinite(e.elevation) ? e.elevation : g.y, z: e.center[1], layer: g.layer };
  }

  // Diagnostics adapted from MIT-licensed `fun-curve` (bunhine0452, https://github.com/bunhine0452/ai-game-designer)
  function diagnoseInterestCurve(curveSamples, beatsMeta, durationSec, cfgIn = {}) {
    const cfg = {
      hookWindow: 0.10, hookMin: 6.0, flatTolerance: 1.0, flatMin: 0.12, peakMin: 6.2,
      reliefWindow: 0.14, reliefDrop: 2.0, climaxMin: 0.65, high: 8.0, low: 3.0,
      highShare: 0.35, lowShare: 0.45, sustainMax: 0.18, curiosityGap: 0.30,
      ...(cfgIn || {}),
    };
    const T = Math.max(1, durationSec);
    const N = 400, curve = [];
    for (let k = 0; k <= N; k++) {
      const t = (T * k) / N;
      let j = 0;
      while (j < curveSamples.length - 2 && curveSamples[j + 1].s < t) j++;
      const a = curveSamples[j] || curveSamples[0], b = curveSamples[Math.min(curveSamples.length - 1, j + 1)] || a;
      const f = Math.max(0, Math.min(1, (t - a.s) / Math.max(1e-6, b.s - a.s)));
      curve.push([t, a.p + (b.p - a.p) * f]);
    }
    const diag = [];
    const add = (code, severity, message, suggestion, tStart = null, tEnd = null) => diag.push({ code, severity, message, suggestion, tStart, tEnd });

    const hookEnd = T * cfg.hookWindow;
    const hookPeak = curve.filter(([t]) => t <= hookEnd).reduce((m, [, v]) => Math.max(m, v), 0);
    if (hookPeak < cfg.hookMin) add('MISSING_HOOK', 'high', `开场 ${Math.round(cfg.hookWindow * 100)}% 内缺少足够强的钩子峰值（最高 ${hookPeak.toFixed(1)}/10，参考 ≥${cfg.hookMin}）`, '在前 10–20 秒安排一个能体现核心幻想的小高潮或遭遇，再回落教学。', 0, hookEnd);

    let i = 0;
    while (i < curve.length) {
      let lo = curve[i][1], hi = curve[i][1], j = i;
      while (j + 1 < curve.length && Math.max(hi, curve[j + 1][1]) - Math.min(lo, curve[j + 1][1]) <= cfg.flatTolerance) {
        lo = Math.min(lo, curve[j + 1][1]); hi = Math.max(hi, curve[j + 1][1]); j++;
      }
      const len = curve[j][0] - curve[i][0];
      if (len >= T * cfg.flatMin) {
        const meanV = curve.slice(i, j + 1).reduce((s, c) => s + c[1], 0) / (j - i + 1);
        const lowFlat = meanV < 4, highFlat = meanV >= 7;
        add('FLAT_ZONE', lowFlat ? 'high' : 'medium', `${fmtClock(curve[i][0])}–${fmtClock(curve[j][0])} 出现长时间平段（均值 ${meanV.toFixed(1)}/10，持续 ${Math.round(len)}s）：${lowFlat ? '长时间低平，易无聊走神' : highFlat ? '持续高位平台，易麻木疲劳' : '情绪强度停滞缺少变化'}`, '插入变化节拍（新机制组合、地形/视野转折、奖励或明确蓄势目标）。', curve[i][0], curve[j][0]);
        i = j + 1;
      } else i++;
    }

    // Peaks detection on curve with non-max suppression (plateaus count as one peak)
    const localMaxima = [];
    for (let k = 1; k < curve.length - 1; k++) {
      if (curve[k][1] >= cfg.peakMin && curve[k][1] >= curve[k - 1][1] && curve[k][1] >= curve[k + 1][1] && (curve[k][1] > curve[k - 1][1] || curve[k][1] > curve[k + 1][1])) localMaxima.push(curve[k]);
    }
    const minSep = Math.max(10, T * 0.035);
    const peaks = [];
    for (const cand of localMaxima.slice().sort((a, b) => b[1] - a[1] || a[0] - b[0])) {
      if (!peaks.some(p => Math.abs(p[0] - cand[0]) < minSep)) peaks.push(cand);
    }
    peaks.sort((a, b) => a[0] - b[0]);
    let climaxIdx = 0;
    for (let k = 1; k < curve.length; k++) if (curve[k][1] > curve[climaxIdx][1]) climaxIdx = k;
    const climaxPos = curve[climaxIdx][0] / T;
    for (const [t, v] of peaks) {
      // Skip the climax itself (its release is the resolution/denouement, not a mid-level valley)
      if (Math.abs(t - curve[climaxIdx][0]) < minSep * 0.5 || v >= curve[climaxIdx][1] - 0.25 || t + T * cfg.reliefWindow > T) continue;
      const after = curve.filter(([tt]) => tt >= t + 5 && tt <= t + T * cfg.reliefWindow).map(([, vv]) => vv);
      if (after.length && Math.min(...after) > v - cfg.reliefDrop) {
        add('NO_RELIEF', 'medium', `${fmtClock(t)} 的峰值（${v.toFixed(1)}/10）之后缺少明显回落释放`, '峰值后安排一段清空安全区、拾取补给或机关喘息，让下一次升高更突出。', t, t + T * cfg.reliefWindow);
      }
    }
    if (climaxPos < cfg.climaxMin) {
      add('EARLY_CLIMAX', 'medium', `全关最高强度点出现在 ${Math.round(climaxPos * 100)}% 处（偏早，后段缺少更高点）`, '检查末段 Boss 机制是否有真正升级；若后段遭遇强度持平或降低，会造成高潮提前。', curve[climaxIdx][0], curve[climaxIdx][0]);
    } else if (T - curve[climaxIdx][0] > 0.22 * T) {
      add('LONG_TAIL', 'low', `最高点之后还有约 ${Math.round(((T - curve[climaxIdx][0]) / T) * 100)}% 的尾段时间`, '缩短高潮后的收尾拖沓段落，或在尾部安排一段短促逃生/撤离高潮。', curve[climaxIdx][0], T);
    }

    if (peaks.length >= 3) {
      const xs = peaks.map(p => p[0]), ys = peaks.map(p => p[1]);
      const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
      const den = xs.reduce((s, x) => s + (x - mx) * (x - mx), 0);
      const slope = den > 0 ? xs.reduce((s, x, k) => s + (x - mx) * (ys[k] - my), 0) / den : 0;
      if (slope * T <= -0.3) add('NO_ESCALATION', 'medium', '中段各波峰值没有随进程递增（峰值趋势线下降或持平）', '逐步升级遭遇构成（组合兵种、地形压力、机制叠加），而不是只换位置不换强度。');
    }

    // High/low share & sustained high
    const vals = curve.map(c => c[1]);
    const highShare = vals.filter(v => v >= cfg.high).length / vals.length;
    const lowShare = vals.filter(v => v <= cfg.low).length / vals.length;
    if (highShare > cfg.highShare) add('FATIGUE_RISK', 'medium', `高强度（≥${cfg.high}/10）时间占比达 ${Math.round(highShare * 100)}%，容易疲劳麻木`, '把持续高压拆成两峰，中间留出明确回落。');
    if (lowShare > cfg.lowShare) add('DOWNTIME_RISK', 'medium', `低强度（≤${cfg.low}/10）时间占比达 ${Math.round(lowShare * 100)}%，容易冷场`, '缩短空走/重复路段，或在移动段加入环境叙事与悬念引导。');
    let run = 0;
    for (const v of vals) { run = v >= cfg.high ? run + 1 : 0; if (run * (T / N) > T * cfg.sustainMax) { add('SUSTAINED_PEAK', 'medium', `连续高强度平台持续过长（>${Math.round(T * cfg.sustainMax)}s），缺少起伏对比`); break; } }

    const fresh = (beatsMeta || []).filter(b => b.new).map(b => b.time).sort((a, b) => a - b);
    if (fresh.length >= 2) {
      const endLimit = curve[climaxIdx][0];
      let prev = 0, worst = 0;
      for (const ft of [...fresh.filter(t => t < endLimit), endLimit]) {
        if (ft - prev > worst) worst = ft - prev;
        prev = ft;
      }
      if (worst > T * cfg.curiosityGap) add('CURIOSITY_GAP', 'medium', `高潮前有长达 ${Math.round(worst)}s（${Math.round((worst / T) * 100)}% 流程）没有新机制、新敌人组合或剧情信息出现`, '在重复战斗之间插入新敌人兵种、地形规则变化或剧情线索（趣味来自不断解决新悬念）。');
    }

    const penalty = { high: 15, medium: 8, low: 3 };
    const score = Math.max(0, Math.min(100, 100 - diag.reduce((s, d) => s + (penalty[d.severity] || 0), 0)));
    return { score, diagnostics: diag.slice(0, 12), diagnosticTotal: diag.length };
  }

  function fmtClock(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  // Measured emotional intensity integrated from real playtest telemetry samples.
  function computeMeasuredTrace(rawSamples, opts = {}) {
    if (!Array.isArray(rawSamples) || rawSamples.length < 2) return null;
    const pts = rawSamples.filter(s => s && Number.isFinite(s.t)).slice().sort((a, b) => a.t - b.t);
    if (pts.length < 2 || pts[pts.length - 1].t - pts[0].t < 1) return null;
    const dmgGain = Number(opts.damageGain) || 0.075, killGain = Number(opts.killGain) || 0.3;
    const tauRelax = Number(opts.tauRelaxSec) || 8.5;
    let I = Number(pts[0].initI) || 1.0;
    const out = [{ s: 0, t: 0, p: Number(I.toFixed(3)), n: Number(pts[0].eng) || 0 }];
    let peak = out[0], sum = 0;
    for (let k = 1; k < pts.length; k++) {
      const dt = Math.max(0.01, Math.min(2, pts[k].t - pts[k - 1].t));
      const t = pts[k].t - pts[0].t, dmg = Number(pts[k].dmg) || 0, kill = Number(pts[k].kill) || 0, eng = Number(pts[k].eng) || 0, cs = Number(pts[k].cs) || 0;
      const jmp = Number(pts[k].jmp) || 0, ddg = Number(pts[k].ddg) || 0;
      I += dmg * dmgGain + kill * killGain + jmp * 0.45 + ddg * 0.35; // event spikes: damage, kills, jumps & dodge rolls
      if (cs > 0) I += (3.8 - I) * (1 - Math.exp(-dt / 4));
      else if (eng > 0) I += (Math.min(9.0, 5.0 + eng * 0.65) - I) * (1 - Math.exp(-dt / 6)) * 0.5; // sustained fight builds without runaway
      else I *= Math.exp(-dt / tauRelax); // decay once disengaged
      I = Math.max(0, Math.min(10, I));
      const sample = { s: Number(t.toFixed(2)), t: Number(t.toFixed(2)), p: Number(I.toFixed(3)), n: eng };
      out.push(sample); sum += sample.p;
      if (sample.p > peak.p) peak = sample;
    }
    return { basis: 'measured', scale: '0-10', durationSec: out[out.length - 1].s, samples: out, peak: { i: 0, v: peak.p, s: peak.s, t: peak.t }, meanP: Number((sum / out.length).toFixed(3)) };
  }

  const compute = (options = {}) => {
    const mapData = asMapData(options);
    const main = (mapData.routes || []).find(r => r.kind === 'main') || (mapData.routes || [])[0];
    if (!main || !Array.isArray(main.points) || main.points.length < 2) return null;
    const wallOcclusion = options.wallOcclusion !== false && options.wallOcclusion !== undefined ? Boolean(options.wallOcclusion) : true;
    const eng = createEngine(mapData, { lambda: options.lambda, wallAttenuation: options.wallAttenuation, weights: options.weights, overrides: options.overrides });
    const routeInfo = buildRouteProfile(mapData, eng);
    if (!routeInfo.pts.length) return null;
    const plan = planBeats(mapData, eng, routeInfo);
    const sim = simulatePredicted(mapData, eng, plan, routeInfo, wallOcclusion, options);

    // Initial main curve compatibility fields (all on time axis: s = seconds)
    const mainAll = eng.enemies.filter(e => e.branch !== 'optional');
    const initMain = eng.enemies.filter(e => !plan.hiddenAtStart(e) && e.branch !== 'optional');
    const distances = initMain.map(e => {
      let m = 1e9;
      for (let i = 0; i < routeInfo.routePlan.length - 1; i++) m = Math.min(m, segDist(e.center, routeInfo.routePlan[i], routeInfo.routePlan[i + 1]));
      return m;
    }).sort((a, b) => a - b);

    const profilesC = resolveMechanicProfiles(mapData);
    const kindColors = { combat: '#b58a3c', wave: '#c16d3a', hazard: '#d99b2b', boss: '#a34f40', boss_phase: '#8a3f68', cutscene: '#6f6fb0', resolution: '#5e8c6a', ...Object.fromEntries(Object.entries(profilesC).map(([k, v]) => ['mech:' + k, v.color])) };
    const bands = [];
    for (const st of sim.stages) {
      const col = st.mechanicType ? (profilesC[st.mechanicType]?.color || '#6a55b8') : (kindColors[st.kind] || '#b58a3c');
      bands.push({ a: st.tStart, b: st.tEnd, label: st.label, kind: st.kind, mechanicType: st.mechanicType || null, color: col });
    }

    // Novelty markers from actual enemy archetypes / kinds entering for the first time & boss sub-phases
    const seenArch = new Set(), seenKinds = new Set();
    const beatMeta = [];
    for (const st of sim.stages) {
      const b = plan.beats.find(x => x.id === st.id);
      let isNew = false;
      if (b) {
        for (const id of b.enemyIds || []) {
          const e = eng.enemies.find(x => x.id === id);
          const key = e ? (e.archetype || e.enemyType || e.tier || 'normal') : 'x';
          if (e && !seenArch.has(key)) { seenArch.add(key); isNew = true; }
        }
        if (b.kind === 'boss' && !seenKinds.has('boss')) { seenKinds.add('boss'); isNew = true; }
        if (b.kind === 'hazard' && !seenKinds.has('hazard')) { seenKinds.add('hazard'); isNew = true; }
        for (const mt of [...(b.mechanicTags || []), ...(b.mechanicType ? [b.mechanicType] : [])]) {
          const mKey = 'mech:' + mt;
          if (!seenKinds.has(mKey)) {
            seenKinds.add(mKey);
            if ((profilesC[mt]?.novelty !== false)) isNew = true;
          }
        }
      }
      beatMeta.push({ time: st.tStart, intensity: st.p, type: st.kind, label: st.label, new: isNew });
      if (b?.subPhases && b.subPhases.length > 1) {
        const phaseSegs = (plan.timeline || []).filter(sg => sg.beatId === b.id && sg.kind === 'boss_phase');
        for (const sg of phaseSegs.slice(1)) {
          if (!beatMeta.some(x => Math.abs(x.time - sg.tStart) < 2)) beatMeta.push({ time: sg.tStart, intensity: st.p, type: 'phase', label: sg.label, new: true });
        }
      }
    }

    const diag = diagnoseInterestCurve(sim.samples, beatMeta, sim.L, mapData.meta?.pacing?.diagnostics || options.diagnostics);
    let measured = null;
    if (options.playtestTrace) {
      const arr = Array.isArray(options.playtestTrace) ? options.playtestTrace : options.playtestTrace.samples;
      measured = computeMeasuredTrace(arr, options.measuredOpts);
    }

    return {
      L: Number(sim.L.toFixed(2)), routeLengthM: Number(sim.routeLengthM.toFixed(1)), durationSec: Number(sim.L.toFixed(2)),
      scale: '0-10', basis: 'predicted', samples: sim.samples, peak: sim.peak, concurrentPeak: sim.concurrentPeak,
      restThreshold: sim.restThreshold, rest: sim.rest, bands, route: routeInfo.routePlan,
      wallOcclusion: Boolean(wallOcclusion), median: distances.length ? Number(distances[Math.floor(distances.length / 2)].toFixed(1)) : 0,
      offPath: distances.filter(d => d > 7).length,
      mainCount: initMain.length, optionalCount: eng.enemies.filter(e => !plan.hiddenAtStart(e) && e.branch === 'optional').length,
      totalMainCount: mainAll.length, waveEnemyCount: eng.enemies.filter(e => plan.hiddenAtStart(e)).length,
      stages: sim.stages, stagePacing: sim.stagePacing,
      referenceCurve: REFERENCE_SHAPE.map(([f, v]) => ({ s: Number((f * sim.L).toFixed(2)), p: Number((v * 10).toFixed(2)) })),
      mechanicSegments: sim.stages.filter(st => st.mechanicType || st.kind === 'mechanic').map(st => ({ label: st.label, mechanicType: st.mechanicType || st.kind, tStart: st.tStart, tEnd: st.tEnd, durationSec: st.durationSec, p: st.p, meanP: st.meanP, confinement: st.confinement, walkableWidthM: st.walkableWidthM })),
      diagnostics: diag.diagnostics, healthScore: diag.score, diagnosticTotal: diag.diagnosticTotal,
      measured,
    };
  };

  // Multi-source Dijkstra Influence Map on walkable grid per layer (blocked by walls & chasms).
  class SimpleHeap {
    constructor() { this.a = []; }
    get size() { return this.a.length; }
    push(item) {
      const a = this.a; a.push(item);
      let i = a.length - 1;
      while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; const t = a[p]; a[p] = a[i]; a[i] = t; i = p; }
    }
    pop() {
      const a = this.a; if (!a.length) return null;
      const top = a[0], last = a.pop();
      if (a.length) {
        a[0] = last;
        let i = 0;
        while (true) {
          const l = i * 2 + 1, r = l + 1; let m = i;
          if (l < a.length && a[l][0] < a[m][0]) m = l;
          if (r < a.length && a[r][0] < a[m][0]) m = r;
          if (m === i) break;
          const t = a[m]; a[m] = a[i]; a[i] = t; i = m;
        }
      }
      return top;
    }
  }

  function computeHeat(mapData, opts = {}) {
    mapData = mapData || {};
    const eng = createEngine(mapData, { lambda: opts.lambda, weights: opts.weights, overrides: opts.overrides });
    const floorId = opts.floorId || 'all';
    const parsedFloors = floorId === 'all' ? null : String(floorId).split(/[,\s]+/).filter(Boolean);
    const wallOcclusion = opts.wallOcclusion !== false;
    const surfaceFilter = Array.isArray(opts.surfaceIds) && opts.surfaceIds.length ? new Set(opts.surfaceIds) : null;

    let pool = eng.enemies.slice();
    if (!opts.includeHidden) {
      const G = eng.G;
      const rules = G?.collectTriggerRules ? G.collectTriggerRules(mapData) : [...(mapData.events || []), ...(mapData.links || [])];
      const sp = new Set();
      for (const r of rules) for (const a of r.actions || []) if (a.type === 'spawn_npc' && a.targetId) sp.add(a.targetId);
      pool = pool.filter(e => !e.initialHidden && !sp.has(e.id));
    }
    if (parsedFloors) pool = pool.filter(e => !e.floorId || parsedFloors.includes(e.floorId));
    if (opts.includeOptional === false) pool = pool.filter(e => e.branch !== 'optional');

    const rooms = (mapData.rooms || []).filter(r => Array.isArray(r.points) && r.points.length >= 3 && (!parsedFloors || parsedFloors.includes(r.floorId)) && !surfaceFilter);
    const terrainSurfs = (mapData.terrain?.surfaces || []).filter(s => {
      if (s.walkable === false || s.kind === 'riverbed') return false;
      if (surfaceFilter) return surfaceFilter.has(s.id);
      if (parsedFloors && s.floorId) return parsedFloors.includes(s.floorId);
      return true;
    });
    if (!rooms.length && !terrainSurfs.length) return null;

    const xs = [], zs = [];
    for (const r of rooms) for (const p of r.points) { xs.push(p[0]); zs.push(p[1]); }
    for (const s of terrainSurfs) {
      if (Array.isArray(s.points)) for (const p of s.points) { xs.push(p[0]); zs.push(p[1]); }
      else if (s.mesh?.vertices) for (const v of s.mesh.vertices) { xs.push(v[0]); zs.push(v[2]); }
    }
    const minX0 = Math.min(...xs) - 1, maxX0 = Math.max(...xs) + 1, minZ0 = Math.min(...zs) - 1, maxZ0 = Math.max(...zs) + 1;
    const cell = opts.cell || Math.max(0.6, Math.min(2.5, Math.max(maxX0 - minX0, maxZ0 - minZ0) / 150));
    const nx = Math.min(220, Math.max(2, Math.ceil((maxX0 - minX0) / cell)));
    const nz = Math.min(220, Math.max(2, Math.ceil((maxZ0 - minZ0) / cell)));
    const N = nx * nz;

    const layerOf = new Int16Array(N).fill(-1), yOf = new Float32Array(N);
    const surfById = new Map((mapData.terrain?.surfaces || []).map(s => [s.id, s]));
    const layerInfo = []; // [{ key, layer, surfaceId }]
    const layerIdFor = (key, layer, surfaceId) => {
      let i = layerInfo.findIndex(x => x.key === key);
      if (i < 0) { i = layerInfo.length; layerInfo.push({ key, layer, surfaceId }); }
      return i;
    };
    for (let j = 0; j < nz; j++) {
      const z = maxZ0 - (j + 0.5) * cell;
      for (let i = 0; i < nx; i++) {
        const x = minX0 + (i + 0.5) * cell, idx = j * nx + i;
        let chosen = null;
        if (eng.hasTerrain) {
          const cand = [];
          for (const h of eng.T.sampleAllLayersAt(mapData, x, z, { compiled: eng.compiled })) {
            const raw = surfById.get(h.surfaceId);
            if (surfaceFilter ? !surfaceFilter.has(h.surfaceId) : (raw?.floorId && parsedFloors && !parsedFloors.includes(raw.floorId))) continue;
            if (!surfaceFilter && raw && (raw.walkable === false || raw.kind === 'riverbed')) continue;
            cand.push({ y: h.y, layer: h.layer ?? 0, surfaceId: h.surfaceId, key: `l${h.layer ?? 0}:${h.surfaceId}` });
          }
          cand.sort((a, b) => b.y - a.y);
          if (cand.length) {
            chosen = cand[0];
            if (parsedFloors) {
              const fe = parsedFloors.map(id => eng.elevOf(id));
              const near = cand.find(c => fe.some(v => Math.abs(v - c.y) < 3.5));
              if (near) chosen = near;
            }
          }
        }
        if (!chosen && !surfaceFilter) {
          for (const r of rooms) if (inPoly([x, z], r.points)) { chosen = { y: eng.elevOf(r.floorId), layer: -1, surfaceId: null, key: `room:${r.floorId}` }; break; }
        }
        if (chosen) { layerOf[idx] = layerIdFor(chosen.key, chosen.layer, chosen.surfaceId); yOf[idx] = chosen.y; }
      }
    }

    // Wall segments for blocking heat bleed-through between adjacent grid cells (doorways stay open)
    const crossCache = new Map();
    const crossesWall = (ax, az, bx, bz, ay, by) => {
      if (!wallOcclusion) return false;
      const key = `${ax.toFixed(2)},${az.toFixed(2)},${bx.toFixed(2)},${bz.toFixed(2)}`;
      if (crossCache.has(key)) return crossCache.get(key);
      let hit = false;
      for (const segs of [eng.blockersAt(ay), eng.blockersAt(by)]) {
        for (let i = 0; i < segs.length; i++) {
          const p = segs[i][0], q = segs[i][1];
          if (Math.max(p[0], q[0]) < Math.min(ax, bx) || Math.min(p[0], q[0]) > Math.max(ax, bx) || Math.max(p[1], q[1]) < Math.min(az, bz) || Math.min(p[1], q[1]) > Math.max(az, bz)) continue;
          const d1x = bx - ax, d1z = bz - az, d2x = q[0] - p[0], d2z = q[1] - p[1];
          const den = d1x * d2z - d1z * d2x;
          if (Math.abs(den) < 1e-9) continue;
          const t = ((p[0] - ax) * d2z - (p[1] - az) * d2x) / den;
          const u = ((p[0] - ax) * d1z - (p[1] - az) * d1x) / den;
          if (t > 0.03 && t < 0.97 && u > 0.02 && u < 0.98) { hit = true; break; }
        }
        if (hit) break;
      }
      if (crossCache.size < 120000) crossCache.set(key, hit);
      return hit;
    };

    const lambda = Number(opts.influenceLambda) || Math.min(12, Math.max(5, eng.lambda * 1.25));
    const maxDist = lambda * 3.2;
    const softProd = new Float32Array(N).fill(1);
    const NB = [[1, 0, cell], [-1, 0, cell], [0, 1, cell], [0, -1, cell], [1, 1, cell * Math.SQRT2], [1, -1, cell * Math.SQRT2], [-1, 1, cell * Math.SQRT2], [-1, -1, cell * Math.SQRT2]];

    // Group sources by target layerId and run bounded Dijkstra propagation per source on that layer only.
    const byLayer = new Map();
    const addToLayer = (li, src) => { if (!byLayer.has(li)) byLayer.set(li, []); byLayer.get(li).push(src); };
    for (const e of pool) {
      const g = eng.groundCached(e.center[0], e.center[1], Number.isFinite(e.elevation) ? e.elevation : eng.elevOf(e.floorId));
      let bestLi = -1, bestDiff = Infinity;
      for (let li = 0; li < layerInfo.length; li++) {
        const info = layerInfo[li];
        const d = info.layer === -1 ? 0.5 : Math.abs((info.layer ?? g.layer) - g.layer);
        if (surfaceFilter && info.surfaceId && !surfaceFilter.has(info.surfaceId)) continue;
        if (d < bestDiff) { bestDiff = d; bestLi = li; }
      }
      if (bestLi >= 0) addToLayer(bestLi, { x: e.center[0], z: e.center[1], weight: (eng.weights[e.enemyType] ?? eng.weights[e.archetype] ?? weightOf(e, {})) * 2.4 });
    }
    if (opts.includeHazards !== false) {
      const seenHz = new Set();
      for (const ev of mapData.events || []) for (const a of ev.actions || []) {
        for (const h of extractDamageAreaHazards([a])) {
          const k = `${Math.round(h.x)}|${Math.round(h.z)}`;
          if (seenHz.has(k)) continue;
          seenHz.add(k);
          const g = eng.groundCached(h.x, h.z, Number.isFinite(h.y) ? h.y : 0);
          let bestLi = -1, bestDiff = Infinity;
          for (let li = 0; li < layerInfo.length; li++) {
            const info = layerInfo[li];
            if (info.layer !== -1 && Math.abs(info.layer - g.layer) > 0.01) continue;
            const d = Math.abs((info.layer ?? g.layer) - g.layer);
            if (d < bestDiff) { bestDiff = d; bestLi = li; }
          }
          if (bestLi >= 0) addToLayer(bestLi, { x: h.x, z: h.z, weight: Math.min(3, Math.max(0.8, (h.damage || 20) / 22)) * 2.2 });
        }
      }
    }

    for (const [li, srcs] of byLayer.entries()) {
      const subProd = new Float32Array(N).fill(1);
      for (const src of srcs) {
        const ci = Math.round((src.x - minX0) / cell - 0.5), cj = Math.round((maxZ0 - src.z) / cell - 0.5);
        let seedIdx = -1, bestD = Infinity;
        for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) {
          const ii = ci + di, jj = cj + dj;
          if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue;
          const id = jj * nx + ii;
          if (layerOf[id] !== li) continue;
          const d = Math.hypot(minX0 + (ii + 0.5) * cell - src.x, maxZ0 - (jj + 0.5) * cell - src.z);
          if (d < bestD) { bestD = d; seedIdx = id; }
        }
        if (seedIdx < 0) continue;
        const dist = new Float32Array(N).fill(Infinity);
        dist[seedIdx] = 0;
        const heap = new SimpleHeap();
        heap.push([0, seedIdx]);
        while (heap.size) {
          const [dcur, u] = heap.pop();
          if (dcur > dist[u] + 1e-6 || dcur > maxDist) continue;
          const w = src.weight * Math.exp(-dcur / lambda);
          if (w > 0.03) subProd[u] *= (1 - Math.min(0.95, w / 10));
          const uj = Math.floor(u / nx), ui = u % nx;
          const ux = minX0 + (ui + 0.5) * cell, uz = maxZ0 - (uj + 0.5) * cell;
          for (let k = 0; k < 8; k++) {
            const vi = ui + NB[k][0], vj = uj + NB[k][1];
            if (vi < 0 || vj < 0 || vi >= nx || vj >= nz) continue;
            const v = vj * nx + vi;
            if (layerOf[v] !== li) continue;
            const nd = dcur + NB[k][2];
            if (nd >= dist[v] || nd > maxDist) continue;
            const vx = minX0 + (vi + 0.5) * cell, vz = maxZ0 - (vj + 0.5) * cell;
            if (crossesWall(ux, uz, vx, vz, yOf[u], yOf[v])) continue;
            dist[v] = nd;
            heap.push([nd, v]);
          }
        }
      }
      for (let idx = 0; idx < N; idx++) if (layerOf[idx] === li) softProd[idx] *= subProd[idx];
    }

    const values = new Float32Array(N).fill(-1);
    let max = 0;
    for (let idx = 0; idx < N; idx++) {
      if (layerOf[idx] < 0) continue;
      const v = (1 - softProd[idx]) * 10;
      values[idx] = v;
      if (v > max) max = v;
    }
    return { values, nx, nz, bounds: { minX: minX0, maxX: minX0 + nx * cell, minZ: maxZ0 - nz * cell, maxZ: maxZ0 }, max, cell, scale: '0-10', basis: 'influence_field', model: 'dijkstra_influence_map' };
  }

  const api = { compute, computeHeat, computeMeasuredTrace, diagnoseInterestCurve, REFERENCE_SHAPE, MECHANIC_PROFILES: DEFAULT_MECHANIC_PROFILES, parseMechanicBrief, extractEntityMechanics, resolveMechanicProfiles, inPoly, resample, segDist, segmentsCross, buildFloorWalls, countWallCrossings, occludedFactor };
  if (typeof window !== 'undefined') window.ViewerPacing = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})();


/* === glb-exporter.js === */
/* Zero-dependency binary glTF 2.0 (.glb) whitebox exporter for LevelWorkbench.
   Works in both browser (window.MapGlbExporter) and Node.js (module.exports).
   Coordinate mapping: AI_MAP_SPEC (+X East, +Y Up, +Z North) -> glTF 2.0 right-handed (+X, +Y, -Z). */
(function (root) {
  'use strict';

  function getGeometryLib() {
    if (typeof module === 'object' && module.exports) return require('./map-geometry.js');
    return root.WorkbenchGeometry;
  }

  function hexToLinearRgba(hex, alpha = 1) {
    const clean = String(hex || '#c8bda8').replace(/^#/, '');
    const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean;
    const valid = /^[0-9a-fA-F]{6}$/.test(full) ? full : 'c8bda8';
    const r = parseInt(valid.slice(0, 2), 16) / 255;
    const g = parseInt(valid.slice(2, 4), 16) / 255;
    const b = parseInt(valid.slice(4, 6), 16) / 255;
    const toLin = c => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    return [Number(toLin(r).toFixed(4)), Number(toLin(g).toFixed(4)), Number(toLin(b).toFixed(4)), Number(Math.max(0, Math.min(1, alpha)).toFixed(4))];
  }

  function polyArea2D(pts) {
    let sum = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      sum += a[0] * b[1] - b[0] * a[1];
    }
    return sum * 0.5;
  }

  function pointInTri2D(p, a, b, c) {
    const cross = (u, v, w) => (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]);
    const c1 = cross(a, b, p), c2 = cross(b, c, p), c3 = cross(c, a, p);
    return c1 >= -1e-7 && c2 >= -1e-7 && c3 >= -1e-7;
  }

  // Ear-clipping triangulation for simple CCW 2D polygons.
  function triangulateCCW(pts) {
    const n = pts.length;
    if (n < 3) return [];
    const idx = [];
    for (let i = 0; i < n; i++) idx.push(i);
    const tris = [];
    let guard = 0;
    while (idx.length > 3 && guard++ < n * n + 8) {
      let clipped = false;
      for (let i = 0; i < idx.length; i++) {
        const iPrev = idx[(i - 1 + idx.length) % idx.length];
        const iCurr = idx[i];
        const iNext = idx[(i + 1) % idx.length];
        const a = pts[iPrev], b = pts[iCurr], c = pts[iNext];
        const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        if (cross <= 1e-7) continue;
        let containsOther = false;
        for (let j = 0; j < idx.length; j++) {
          const k = idx[j];
          if (k === iPrev || k === iCurr || k === iNext) continue;
          if (pointInTri2D(pts[k], a, b, c)) { containsOther = true; break; }
        }
        if (containsOther) continue;
        tris.push([iPrev, iCurr, iNext]);
        idx.splice(i, 1);
        clipped = true;
        break;
      }
      if (!clipped) break;
    }
    if (idx.length === 3) tris.push([idx[0], idx[1], idx[2]]);
    // Fallback fan if degenerate
    if (!tris.length && n >= 3) {
      for (let i = 1; i < n - 1; i++) tris.push([0, i, i + 1]);
    }
    return tris;
  }

  function createBucket() {
    return { positions: [], normals: [], indices: [] };
  }

  function pushTri(bucket, a, b, c, desiredNormal) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-8) return;
    nx /= len; ny /= len; nz /= len;
    let p1 = a, p2 = b, p3 = c;
    if (desiredNormal) {
      const dot = nx * desiredNormal[0] + ny * desiredNormal[1] + nz * desiredNormal[2];
      if (dot < 0) {
        p2 = c; p3 = b;
        nx = -nx; ny = -ny; nz = -nz;
      }
    }
    const base = bucket.positions.length / 3;
    bucket.positions.push(p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2]);
    bucket.normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    bucket.indices.push(base, base + 1, base + 2);
  }

  function pushQuad(bucket, a, b, c, d, desiredNormal) {
    pushTri(bucket, a, b, c, desiredNormal);
    pushTri(bucket, a, c, d, desiredNormal);
  }

  // Oriented box in glTF (+X, +Y, -Z) space. yawRad matches Three.js rotation.y = atan2(dz, dx).
  function addOrientedBox(bucket, centerM, sizeM, yawRad = 0) {
    const cx = centerM[0], cy = centerM[1], cz = -centerM[2];
    const hx = Math.max(1e-4, sizeM[0] / 2);
    const hy = Math.max(1e-4, sizeM[1] / 2);
    const hz = Math.max(1e-4, sizeM[2] / 2);
    const cos = Math.cos(yawRad), sin = Math.sin(yawRad);
    const xform = (lx, ly, lz) => [
      cx + lx * cos + lz * sin,
      cy + ly,
      cz - lx * sin + lz * cos,
    ];
    const rotN = (nx, ny, nz) => [nx * cos + nz * sin, ny, -nx * sin + nz * cos];

    const v000 = xform(-hx, -hy, -hz), v100 = xform(hx, -hy, -hz);
    const v110 = xform(hx, hy, -hz), v010 = xform(-hx, hy, -hz);
    const v001 = xform(-hx, -hy, hz), v101 = xform(hx, -hy, hz);
    const v111 = xform(hx, hy, hz), v011 = xform(-hx, hy, hz);

    pushQuad(bucket, v001, v101, v111, v011, rotN(0, 0, 1));
    pushQuad(bucket, v100, v000, v010, v110, rotN(0, 0, -1));
    pushQuad(bucket, v101, v100, v110, v111, rotN(1, 0, 0));
    pushQuad(bucket, v000, v001, v011, v010, rotN(-1, 0, 0));
    pushQuad(bucket, v011, v111, v110, v010, rotN(0, 1, 0));
    pushQuad(bucket, v000, v100, v101, v001, rotN(0, -1, 0));
  }

  // Extrude 2D plan polygon ([x, z] meters) vertically from bottomY to bottomY + height.
  function addExtrudedPolygon(bucket, polygonM, bottomY, height) {
    if (!Array.isArray(polygonM) || polygonM.length < 3 || !(height > 1e-4)) return;
    // Remove duplicate consecutive vertices
    const cleaned = [];
    for (const p of polygonM) {
      const prev = cleaned[cleaned.length - 1];
      if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 1e-5) cleaned.push([p[0], p[1]]);
    }
    if (cleaned.length >= 2 && Math.hypot(cleaned[0][0] - cleaned[cleaned.length - 1][0], cleaned[0][1] - cleaned[cleaned.length - 1][1]) <= 1e-5) {
      cleaned.pop();
    }
    if (cleaned.length < 3) return;
    const ccw = polyArea2D(cleaned) >= 0 ? cleaned : cleaned.slice().reverse();
    const tris = triangulateCCW(ccw);
    const topY = bottomY + height;
    const to3 = (p, y) => [p[0], y, -p[1]];

    for (const [i0, i1, i2] of tris) {
      pushTri(bucket, to3(ccw[i0], topY), to3(ccw[i1], topY), to3(ccw[i2], topY), [0, 1, 0]);
      pushTri(bucket, to3(ccw[i0], bottomY), to3(ccw[i2], bottomY), to3(ccw[i1], bottomY), [0, -1, 0]);
    }
    for (let i = 0; i < ccw.length; i++) {
      const a = ccw[i], b = ccw[(i + 1) % ccw.length];
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 1e-6) continue;
      // For CCW polygon in (x, z), outward normal in (x, z) is (dz, -dx); in glTF (x, -z) that is (dz, 0, dx)
      const outN = [dz / len, 0, dx / len];
      pushQuad(bucket, to3(a, bottomY), to3(b, bottomY), to3(b, topY), to3(a, topY), outN);
    }
  }

  function addCylinder(bucket, bottomM, radiusM, heightM, segments = 12) {
    const cx = bottomM[0], y0 = bottomM[1], cz = -bottomM[2];
    const y1 = y0 + Math.max(0.1, heightM);
    const r = Math.max(0.05, radiusM);
    const topCenter = [cx, y1, cz];
    const botCenter = [cx, y0, cz];
    for (let i = 0; i < segments; i++) {
      const a0 = (i / segments) * Math.PI * 2;
      const a1 = ((i + 1) / segments) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0);
      const c1 = Math.cos(a1), s1 = Math.sin(a1);
      const b0 = [cx + c0 * r, y0, cz + s0 * r];
      const b1 = [cx + c1 * r, y0, cz + s1 * r];
      const t0 = [cx + c0 * r, y1, cz + s0 * r];
      const t1 = [cx + c1 * r, y1, cz + s1 * r];
      const midA = (a0 + a1) * 0.5;
      pushQuad(bucket, b0, b1, t1, t0, [Math.cos(midA), 0, Math.sin(midA)]);
      pushTri(bucket, topCenter, t1, t0, [0, 1, 0]);
      pushTri(bucket, botCenter, b0, b1, [0, -1, 0]);
    }
  }

  function pad4(n) {
    return (n + 3) & ~3;
  }

  function encodeUtf8(str) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
    return Uint8Array.from(Buffer.from(str, 'utf8'));
  }

  function buildGlbFromBaked(baked, opts = {}) {
    const includeEnemies = opts.includeEnemies !== false;
    const includeInactiveStates = Boolean(opts.includeInactiveStates);

    const materialIndex = new Map();
    const materials = [];
    const getMatIdx = (hex, alpha = 1) => {
      const a = Number(Math.max(0, Math.min(1, alpha)).toFixed(2));
      const key = `${String(hex || '#c8bda8').toLowerCase()}|${a}`;
      if (materialIndex.has(key)) return materialIndex.get(key);
      const idx = materials.length;
      const mat = {
        name: `Mat_${idx}_${key.replace(/[^a-z0-9]/gi, '_')}`,
        pbrMetallicRoughness: {
          baseColorFactor: hexToLinearRgba(hex, a),
          metallicFactor: 0,
          roughnessFactor: a < 0.99 ? 0.45 : 0.86,
        },
        doubleSided: a < 0.99,
      };
      if (a < 0.99) mat.alphaMode = 'BLEND';
      materials.push(mat);
      materialIndex.set(key, idx);
      return idx;
    };

    // Group geometry by semantic category -> material index -> bucket
    const categories = new Map();
    const getBucket = (cat, hex, alpha = 1) => {
      if (!categories.has(cat)) categories.set(cat, new Map());
      const matIdx = getMatIdx(hex, alpha);
      const byMat = categories.get(cat);
      if (!byMat.has(matIdx)) byMat.set(matIdx, createBucket());
      return byMat.get(matIdx);
    };

    for (const r of baked.rooms || []) {
      const bucket = getBucket('Rooms', r.color || '#e7dcc5', 1);
      if (r.isRect) addOrientedBox(bucket, r.centerM, r.sizeM, 0);
      else addExtrudedPolygon(bucket, r.polygonM, r.topYM - r.thicknessM, r.thicknessM);
    }

    for (const tm of baked.terrainMeshes || []) {
      const bucket = getBucket('Terrain', tm.color || '#8c9c78', tm.opacity ?? 1);
      const verts = tm.verticesM || [];
      for (const tri of tm.triangles || []) {
        const va = verts[tri[0]], vb = verts[tri[1]], vc = verts[tri[2]];
        if (!va || !vb || !vc) continue;
        // Convert plan +Z North to glTF -Z matching addOrientedBox / addExtrudedPolygon
        const p0 = [va[0], va[1], -va[2]];
        const p1 = [vb[0], vb[1], -vb[2]];
        const p2 = [vc[0], vc[1], -vc[2]];
        const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
        const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const len = Math.hypot(nx, ny, nz) || 1;
        nx /= len; ny /= len; nz /= len;
        if (ny < 0 && tm.kind !== 'cave_ceiling' && tm.kind !== 'overhang') {
          nx = -nx; ny = -ny; nz = -nz;
          const baseIdx = bucket.positions.length / 3;
          bucket.positions.push(...p0, ...p2, ...p1);
          bucket.normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
          bucket.indices.push(baseIdx, baseIdx + 1, baseIdx + 2);
        } else {
          const baseIdx = bucket.positions.length / 3;
          bucket.positions.push(...p0, ...p1, ...p2);
          bucket.normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
          bucket.indices.push(baseIdx, baseIdx + 1, baseIdx + 2);
        }
      }
    }

    for (const w of baked.walls || []) {
      if (w.wallType === 'railing') {
        // Railing: posts + top rail + mid rail (not a shortened solid wall).
        const bucket = getBucket('Railings', '#6f6a60', 1);
        const len = w.sizeM[0], h = w.sizeM[1], yaw = w.yawRad || 0;
        const ux = Math.cos(yaw), uz = Math.sin(yaw);
        const bottom = w.centerM[1] - h / 2;
        const posts = Math.max(2, Math.round(len / 1.2) + 1);
        for (let k = 0; k < posts; k++) {
          const t = -len / 2 + len * (k / (posts - 1));
          addOrientedBox(bucket, [w.centerM[0] + ux * t, bottom + h / 2, w.centerM[2] + uz * t], [.06, h, .06], yaw);
        }
        addOrientedBox(bucket, [w.centerM[0], bottom + h - .03, w.centerM[2]], [len, .06, .07], yaw);
        addOrientedBox(bucket, [w.centerM[0], bottom + h * .5, w.centerM[2]], [len, .04, .04], yaw);
        continue;
      }
      const bucket = getBucket('Walls', w.wallType === 'low_wall' ? '#ddd2bb' : '#e9e0cd', 1);
      addOrientedBox(bucket, w.centerM, w.sizeM, w.yawRad || 0);
    }

    for (const win of baked.windows || []) {
      // Glass pane plus a slim frame; sills and heads are already solid wall pieces.
      addOrientedBox(getBucket('Windows', win.glassColor || '#9fc6d8', .35), win.centerM, [win.sizeM[0], win.sizeM[1], .03], win.yawRad || 0);
      const frame = getBucket('WindowFrames', win.frameColor || '#5b6a72', 1);
      const len = win.sizeM[0], h = win.sizeM[1], yaw = win.yawRad || 0;
      const ux = Math.cos(yaw), uz = Math.sin(yaw);
      const [cx, cy, cz] = win.centerM;
      for (const s of [-1, 1]) {
        addOrientedBox(frame, [cx + ux * s * (len / 2 - .03), cy, cz + uz * s * (len / 2 - .03)], [.06, h, .22], yaw);
        addOrientedBox(frame, [cx, cy + s * (h / 2 - .03), cz], [len, .06, .22], yaw);
      }
    }

    for (const l of baked.lintels || []) {
      const bucket = getBucket('Lintels', '#dfd4be', 1);
      addOrientedBox(bucket, l.centerM, l.sizeM, l.yawRad || 0);
    }

    for (const d of baked.doors || []) {
      if (!d.hasClosedLeaf) continue;
      const bucket = getBucket('Doors', '#5c4637', 0.9);
      addOrientedBox(bucket, d.leafCenterM, d.leafSizeM, d.yawRad || 0);
    }

    for (const st of baked.stairs || []) {
      const bucket = getBucket('Stairs', '#c4b89f', 1);
      for (const step of st.steps || []) {
        addOrientedBox(bucket, step.centerM, step.sizeM, step.yawRad || 0);
      }
    }

    for (const o of baked.objects || []) {
      if (o.kind === 'combat-space' || !o.present || o.kind === 'wall' && o.heightM <= 0) continue;
      if (!includeInactiveStates && !o.visible) continue;
      const alpha = o.visible ? (o.alpha ?? 1) : 0.25;
      const bucket = getBucket('Objects', o.color || '#a99a7e', alpha);
      if (o.kind === 'ladder' && o.ladder) {
        const L = o.ladder;
        const [rx, ry, rz] = L.railCenterM;
        const hw = L.widthM / 2;
        const railH = L.heightM + 0.9;
        for (const s of [-1, 1]) {
          addOrientedBox(bucket, [rx + L.tx * hw * s, ry + railH / 2, rz + L.tz * hw * s], [0.06, railH, 0.06], L.yawRad || 0);
        }
        const rungs = Math.max(3, Math.floor(L.heightM / 0.32));
        for (let k = 0; k < rungs; k++) {
          const yR = ry + 0.28 + (L.heightM - 0.38) * (k / Math.max(1, rungs - 1));
          addOrientedBox(bucket, [rx, yR, rz], [L.widthM, 0.04, 0.04], L.yawRad || 0);
        }
      } else if (o.isRect) addOrientedBox(bucket, o.centerM, o.sizeM, 0);
      else addExtrudedPolygon(bucket, o.polygonM, o.bottomYM, o.heightM);
    }

    for (const w of baked.water || []) {
      const bucket = getBucket('Water', w.color || '#6fa6a0', w.alpha ?? 0.62);
      if (w.isRect) addOrientedBox(bucket, w.centerM, w.sizeM, 0);
      else addExtrudedPolygon(bucket, w.polygonM, w.bottomYM, w.heightM);
    }

    if (includeEnemies) {
      for (const e of baked.enemies || []) {
        const bucket = getBucket('Enemies', e.color || '#b7524b', 1);
        addCylinder(bucket, e.bottomM, e.radiusM, e.heightM, 12);
      }
    }

    // Serialize buffers
    const chunks = [];
    let byteOffset = 0;
    const bufferViews = [];
    const accessors = [];
    const meshes = [];
    const childNodeIndices = [];
    const nodes = [{ name: baked.title || 'LevelWhitebox', children: childNodeIndices }];

    const appendTyped = (typedArray, target) => {
      const alignedOffset = pad4(byteOffset);
      if (alignedOffset > byteOffset) {
        chunks.push(new Uint8Array(alignedOffset - byteOffset));
        byteOffset = alignedOffset;
      }
      const bytes = new Uint8Array(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
      chunks.push(bytes);
      const bvIdx = bufferViews.length;
      bufferViews.push({
        buffer: 0,
        byteOffset,
        byteLength: bytes.byteLength,
        ...(target ? { target } : {}),
      });
      byteOffset += bytes.byteLength;
      return bvIdx;
    };

    for (const [catName, byMat] of categories.entries()) {
      const primitives = [];
      for (const [matIdx, bucket] of byMat.entries()) {
        if (!bucket.indices.length) continue;
        const posArr = new Float32Array(bucket.positions);
        const normArr = new Float32Array(bucket.normals);
        const vertCount = posArr.length / 3;
        const idxArr = vertCount > 65535 ? new Uint32Array(bucket.indices) : new Uint16Array(bucket.indices);

        let minX = Infinity, minY = Infinity, minZ = Infinity;
        let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
        for (let i = 0; i < posArr.length; i += 3) {
          const x = posArr[i], y = posArr[i + 1], z = posArr[i + 2];
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
          if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
        }

        const posBv = appendTyped(posArr, 34962);
        const posAcc = accessors.length;
        accessors.push({
          bufferView: posBv,
          componentType: 5126,
          count: vertCount,
          type: 'VEC3',
          min: [minX, minY, minZ],
          max: [maxX, maxY, maxZ],
        });

        const normBv = appendTyped(normArr, 34962);
        const normAcc = accessors.length;
        accessors.push({
          bufferView: normBv,
          componentType: 5126,
          count: vertCount,
          type: 'VEC3',
        });

        const idxBv = appendTyped(idxArr, 34963);
        const idxAcc = accessors.length;
        accessors.push({
          bufferView: idxBv,
          componentType: vertCount > 65535 ? 5125 : 5123,
          count: idxArr.length,
          type: 'SCALAR',
        });

        primitives.push({
          attributes: { POSITION: posAcc, NORMAL: normAcc },
          indices: idxAcc,
          material: matIdx,
        });
      }
      if (!primitives.length) continue;
      const meshIdx = meshes.length;
      meshes.push({ name: catName, primitives });
      const nodeIdx = nodes.length;
      nodes.push({ name: catName, mesh: meshIdx });
      childNodeIndices.push(nodeIdx);
    }

    const binLength = pad4(byteOffset);
    if (binLength > byteOffset) {
      chunks.push(new Uint8Array(binLength - byteOffset));
    }

    const gltf = {
      asset: {
        version: '2.0',
        generator: 'BlockoutBench / LevelWorkbench 1.5.9 GLB Exporter',
        extras: {
          title: baked.title,
          units: 'm',
          player: baked.player,
          expectedCounts: baked.expectedCounts,
        },
      },
      scene: 0,
      scenes: [{ name: baked.title || 'LevelScene', nodes: [0] }],
      nodes,
      meshes,
      materials,
      accessors,
      bufferViews,
      buffers: [{ byteLength: binLength }],
    };

    const jsonRaw = encodeUtf8(JSON.stringify(gltf));
    const jsonLength = pad4(jsonRaw.byteLength);
    const totalLength = 12 + 8 + jsonLength + 8 + binLength;
    const out = new Uint8Array(totalLength);
    const dv = new DataView(out.buffer);

    // GLB header
    dv.setUint32(0, 0x46546c67, true); // 'glTF'
    dv.setUint32(4, 2, true);          // version 2
    dv.setUint32(8, totalLength, true);

    // JSON chunk
    dv.setUint32(12, jsonLength, true);
    dv.setUint32(16, 0x4e4f534a, true); // 'JSON'
    out.set(jsonRaw, 20);
    for (let i = jsonRaw.byteLength; i < jsonLength; i++) out[20 + i] = 0x20;

    // BIN chunk
    const binChunkOffset = 20 + jsonLength;
    dv.setUint32(binChunkOffset, binLength, true);
    dv.setUint32(binChunkOffset + 4, 0x004e4942, true); // 'BIN\0'
    let cursor = binChunkOffset + 8;
    for (const chunk of chunks) {
      out.set(chunk, cursor);
      cursor += chunk.byteLength;
    }

    return { bytes: out, gltf, stats: { totalBytes: totalLength, meshes: meshes.length, materials: materials.length, nodes: nodes.length } };
  }

  function buildGlbFromMap(data, opts = {}) {
    const G = getGeometryLib();
    if (!G || typeof G.buildBakedWhitebox !== 'function') {
      throw new Error('WorkbenchGeometry.buildBakedWhitebox is required');
    }
    const baked = G.buildBakedWhitebox(data);
    return buildGlbFromBaked(baked, opts);
  }

  const api = { buildGlbFromBaked, buildGlbFromMap, triangulateCCW };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MapGlbExporter = api;
})(typeof window !== 'undefined' ? window : globalThis);


/* === level-pipeline.js === */
/* Multi-stage "one-sentence level generation" & automated repair pipeline.
   Works identically in browser/Cindy Ghost sandbox (window.LevelPipeline) and Node.js (module.exports). */
(function (root) {
  'use strict';

  function getDeps() {
    if (typeof module === 'object' && module.exports) {
      return {
        G: require('./map-geometry.js'),
        V: require('./map-validate.js'),
        P: require('./viewer-pacing.js'),
      };
    }
    return {
      G: root.WorkbenchGeometry,
      V: root.WorkbenchValidate,
      P: root.ViewerPacing,
    };
  }

  function parseBrief(rawBrief) {
    const text = String(rawBrief || '').trim();
    const lower = text.toLowerCase();
    const floors = /单层|一层平房|single[- ]?(floor|storey)|one[- ]?floor/i.test(text) ? 1 : /三层|3层|3f|b1|three[- ]?floor/i.test(text) ? 3
      : (/双层|两层|二层|2层|二楼|2f|阳台|上下换线|高台|俯瞰|挑空|two[- ]?floor|multi[- ]?floor|balcony|overlook/i.test(text) ? 2 : 1);
    const hasExtract = /撤离|逃生|出口|脱出|extract|escape|exit/i.test(text);
    const hasMechanism = /机关|开关|钥匙|解锁|锁门|闸门|压板|拉杆|解谜|lock|switch|lever|puzzle|gate/i.test(text);
    const hasLoop = !/单线|线性|不分支|linear|no branches/i.test(text);
    const hasOverlook = floors >= 2 && /高台|俯瞰|挑空|狙击|回廊|阳台|中庭|overlook|balcony|atrium|highground/i.test(text);
    const hasBoss = /boss|首领|决战|王座|圣殿|祭坛|citadel|throne|boss战/i.test(text);
    const themeMatch = text.match(/(废墟|遗迹|仓库|展馆|博物馆|神殿|实验室|信号站|要塞|地牢|工厂|码头|港口|基地|医院|监狱|堡垒|ruins|warehouse|museum|temple|lab|citadel|dungeon|factory|harbor|base)/i);
    const theme = themeMatch ? themeMatch[1] : (lower ? '战术白盒' : '白盒关卡');
    const title = text ? (text.length <= 24 ? text : `${theme} · AI 生成关卡`) : 'AI 生成白盒关卡';
    return { text, floors, hasExtract, hasMechanism, hasLoop, hasOverlook, hasBoss, theme, title };
  }

  // Region proposals operate on an isolated copy. Never normalize/snap the entire
  // map here: even a valid global layout fix could change locked neighbours.
  const regionTypes = ['rooms','doors','windows','objects','enemies'];
  function regionContext(data, box) {
    const {floorId,minX,minZ,maxX,maxZ} = box;
    if (!data.floors.some(f => f.id === floorId) || ![minX,minZ,maxX,maxZ].every(Number.isFinite) ||
        minX>=maxX || minZ>=maxZ) throw Error('无效选区 / Invalid region');
    const inside = e => {
      const pts = e.points || (e.center && [e.center]);
      return e.floorId===floorId && Array.isArray(pts) && pts.length>0 &&
        pts.every(([x,z]) => x>=minX && x<=maxX && z>=minZ && z<=maxZ);
    };
    const editable = [], nearby = [];
    for (const type of [...regionTypes,'stairs','routes','water']) {
      for (const e of data[type] || []) {
        if (![e.floorId,e.fromFloorId,e.toFloorId].includes(floorId)) continue;
        const pts = e.points || (e.center && [e.center]);
        if (!pts?.length) continue;
        if (regionTypes.includes(type) && inside(e)) editable.push({type,entity:e});
        else if (![([x])=>x<minX-2,([x])=>x>maxX+2,([,z])=>z<minZ-2,([,z])=>z>maxZ+2].some(fn=>pts.every(fn)))
          nearby.push({type,id:e.id,kind:e.kind,points:pts});
      }
    }
    return {box,editable,nearby};
  }

  function proposeRegion(data,box,ops) {
    const {G,V} = getDeps();
    const {editable} = regionContext(data,box);
    if (!Array.isArray(ops) || !ops.length || ops.length>100) throw Error('需要 1–100 项修改 / Expected 1–100 edits');
    const copy = JSON.parse(JSON.stringify(data)), changed = [], seen = new Set();
    const permitted = {
      rooms:['name','points','beat','spaceType','roofCoverage','edgeOverrides','wallHeight','ceilingHeight'],
      doors:['name','points','width'],windows:['name','points','height','width','sillHeight'],
      objects:['name','points','height','baseHeight','kind','solid','wallType'],
      enemies:['name','center','roomId','enemyType','tier','branch']
    };
    for (const op of ops) {
      const {type,id,set,remove} = op;
      if (!regionTypes.includes(type) || typeof id!=='string' || !/^[\w][\w.:-]{0,95}$/.test(id) || seen.has(id))
        throw Error('类型或 ID 无效 / Invalid or repeated ID');
      seen.add(id);
      const list = copy[type] ||= [];
      const i = list.findIndex(e=>e.id===id), old = list[i];
      if (old && !editable.some(r=>r.type===type && r.entity.id===id))
        throw Error(id+' 在框外或跨边界 / Locked by selection');
      if (remove===true) {
        if (!old || set) throw Error(id+' / Invalid deletion');
        list.splice(i,1);
        changed.push({type,id,before:old});
        continue;
      }
      if (!set || typeof set!=='object' || Array.isArray(set) || Object.keys(set).some(k=>!permitted[type].includes(k)))
        throw Error(id+' / Field outside local scope');
      const after = {...(old || {id,floorId:box.floorId}),...set};
      if (!old && type==='rooms') after.status='planned';
      const pts = type==='enemies' ? [after.center] : after.points;
      if (!Array.isArray(pts) || !pts.length || pts.length>256 ||
          !pts.every(p=>Array.isArray(p) && p.length===2 && p.every(Number.isFinite) &&
          p[0]>=box.minX && p[0]<=box.maxX && p[1]>=box.minZ && p[1]<=box.maxZ))
        throw Error(id+' 越出选区 / Outside selection');
      if (JSON.stringify(old)===JSON.stringify(after)) continue;
      if (old) list[i]=after; else list.push(after);
      changed.push({type,id,before:old,after});
    }
    if (!changed.length) throw Error('没有变化 / No changes');
    const result=V.validate(copy), errors=[...result.errors,...G.validateTriggerRules(copy)];
    const critical = new Set([...HARD_WARNING_CODES,'window-off-wall','window-too-tall','window-door-overlap','window-overlap']);
    if (result.warnings.some(w=>critical.has(w.code))) {
      const baseline=new Set(V.validate(data).warnings.map(w=>JSON.stringify(w)));
      errors.push(...result.warnings.filter(w=>critical.has(w.code)&&!baseline.has(JSON.stringify(w))));
    }
    if (errors.length) throw Error(errors.slice(0,3).map(e=>e.msg||e.message||e.code).join(' · '));
    const reach = G.analyzeDynamicReachability(copy);
    if (reach.trulyUnreachableRooms?.length) {
      const prior = G.analyzeDynamicReachability(data);
      const lost = reach.trulyUnreachableRooms.filter(id=>!prior.trulyUnreachableRooms.includes(id));
      if (lost.length) throw Error('新增不可达房间 / Unreachable: '+lost.join(', '));
    }
    return {data:copy,changed,warnings:result.warnings,uncertain:!!reach.budgetExceeded ||
      !!reach.requiresManualVerification?.length || !!reach.potentiallyReachableRooms?.length};
  }

  // Project the selection centre onto a real wall. Keep the original room
  // untouched and build only inside the rectangle, including the shared opening.
  function facadeProposal(data,box,balcony) {
    const {G}=getDeps();
    const {floorId,minX,maxX,minZ,maxZ}=box;
    const level=data.floors.find(f=>f.id===floorId)?.elevation;
    if (balcony && !(level>0)) throw Error('请先切到地上二层或以上 / Choose an upper floor');
    const cx=(minX+maxX)/2,cz=(minZ+maxZ)/2;
    const candidates=[];
    const inside=([x,z])=>x>=minX && x<=maxX && z>=minZ && z<=maxZ;
    const same=e=>e.floorId===floorId;
    const blockers=[...(data.doors||[]),...(data.windows||[]),...(data.objects||[]).filter(o=>o.kind!=='roof'&&o.solid)].filter(same)
      .concat((data.stairs||[]).filter(s=>s.fromFloorId===floorId||s.toFloorId===floorId));
    const plans=data.rooms.filter(same);
    for (const room of plans) {
      for (const {a,b,type,height} of G.resolveRoomArchitecture(data,room).edges) {
        const dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz),width=balcony?4:1.6;
        if (type!=='wall' || height<2.3 || len<width+.4) continue;
        const u=dx/len,v=dz/len;
        const s=Math.min(len-width/2-.2,Math.max(width/2+.2,(cx-a[0])*u+(cz-a[1])*v));
        const x=a[0]+u*s,z=a[1]+v*s;
        const out=G.pointInPolygon([x-v*.1,z+u*.1],room.points)?-1:1;
        const at=(t,d=0)=>[x+u*t-v*d*out,z+v*t+u*d*out].map(n=>+n.toFixed(5));
        const opening=[at(-.8),at(.8)];
        if(!opening.every(inside) || blockers.some(o=>{
          if (!o.points?.length) return false;
          if (o.points.length===2) {
            const [[x0,z0],[x1,z1]]=o.points;
            const dx=x1-x0,dz=z1-z0;
            const t=Math.max(0,Math.min(1,((x-x0)*dx+(z-z0)*dz)/(dx*dx+dz*dz||1)));
            return Math.hypot(x-x0-t*dx,z-z0-t*dz)<.95;
          }
          return G.pointToPolygonDistance([x,z],o.points)<1.45;
        }))continue;
        const id=Date.now().toString(36);
        const ops=[];
        if(balcony){
          const points=[at(-2),at(2),at(2,2.4),at(-2,2.4)];
          if(!points.every(inside))continue;
          const bb=G.boxOf(points), bounds=data.meta?.bounds;
          if(bounds && (bb.minX<bounds.minX||bb.minZ<bounds.minZ||bb.maxX>bounds.maxX||bb.maxZ>bounds.maxZ))continue;
          const obstructed=data.rooms.some(r=>{
            if(r.id===room.id)return false;
            const h=data.floors.find(f=>f.id===r.floorId)?.elevation;
            if(h>level || (h<level && r.spaceType==='outdoor'))return false;
            const b=G.boxOf(r.points);
            return b.minX<bb.maxX-.001 && b.maxX>bb.minX+.001 && b.minZ<bb.maxZ-.001 && b.maxZ>bb.minZ+.001;
          });
          if(obstructed || [at(-1.95,1),at(1.95,1),at(0,2.35)].some(p=>G.pointInPolygon(p,room.points))) continue;
          ops.push({type:'rooms',id:'terrace_'+id,set:{name:'外挑阳台',spaceType:'outdoor',roofCoverage:'open',wallHeight:0,
            points,edgeOverrides:[1,2,3].map(edgeIndex=>({edgeIndex,type:'railing',height:1.05}))}});
          ops.push({type:'doors',id:'access_'+id,set:{name:'阳台门',width:1.6,points:opening}});
        } else {
          if(plans.some(r=>r.id!==room.id && G.pointInPolygon(at(0,.2),r.points)))continue;
          ops.push({type:'windows',id:'window_'+id,set:{name:'采光窗',width:1.6,height:1.3,sillHeight:.9,points:opening}});
        }
        candidates.push({ops,rank:Math.hypot(x-cx,z-cz)});
      }
    }
    if(candidates.length)return candidates.sort((a,b)=>a.rank-b.rank)[0].ops;
    throw Error(balcony?'框住一段空闲外墙和外侧 4 × 2.4 m 空地，避开下层建筑 / Select a clear projecting bay and wall':'框住一段无门窗的外墙 / Select a free exterior wall');
  }

  function regionPreset(data,box,mode) {
    if (mode==='window' || mode==='balcony') return facadeProposal(data,box,mode==='balcony');
    const {editable} = regionContext(data,box);
    const {G}=getDeps();
    if (mode==='cover') {
      const {floorId,minX,minZ,maxX,maxZ} = box;
      const rooms=data.rooms.filter(r=>r.floorId===floorId);
      const solids=[...(data.objects||[]),...(data.stairs||[]),...(data.doors||[])].filter(e=>
        [e.floorId,e.fromFloorId,e.toFloorId].includes(floorId) && e.kind!=='roof' && e.points?.length);
      const radius=data.meta?.player?.radius || .35;
      const candidates=[];
      for (let i=1;i<=9;i++) for (let j=1;j<=9;j++) {
        const x=+(minX+i*(maxX-minX)/10).toFixed(2),z=+(minZ+j*(maxZ-minZ)/10).toFixed(2);
        candidates.push({x,z,rank:(i-5)**2+(j-5)**2});
      }
      const id='cover_'+Date.now().toString(36);
      for (const {x,z} of candidates.sort((a,b)=>a.rank-b.rank)) {
        if(x-.9<minX || x+.9>maxX || z-.4<minZ || z+.4>maxZ) continue;
        if(!rooms.some(r=>G.pointInPolygon([x,z],r.points) && G.polygonEdgeDistance([x,z],r.points)>1+radius)) continue;
        if(solids.some(e=>{const b=G.boxOf(e.points);return x>=b.minX-1.4 && x<=b.maxX+1.4 && z>=b.minZ-.9 && z<=b.maxZ+.9;})) continue;
        if((data.enemies||[]).some(e=>e.floorId===floorId && Math.hypot(e.center[0]-x,e.center[1]-z)<1.5)) continue;
        if((data.routes||[]).some(r=>r.floorId===floorId && r.points.some(([u,v],i)=>{
          if(!i)return false;
          const [a,b]=r.points[i-1],dx=u-a,dz=v-b;
          const t=Math.max(0,Math.min(1,((x-a)*dx+(z-b)*dz)/(dx*dx+dz*dz||1)));
          return Math.hypot(x-a-t*dx,z-b-t*dz)<1+radius;
        }))) continue;
        const points=[[x-.9,z-.4],[x+.9,z-.4],[x+.9,z+.4],[x-.9,z+.4]].map(p=>p.map(v=>+v.toFixed(2)));
        return [{type:'objects',id,set:{name:'掩体 / Cover',kind:'cover',solid:true,height:1.2,points}}];
      }
      throw Error('没有避开路线的空位，请扩大框选范围 / No clear space. Try a larger region.');
    }
    const ops=editable.filter(r=>r.type==='objects' && r.entity.kind==='cover').map(({entity:e})=>({
      type:'objects',id:e.id,...(mode==='clear'?{remove:true}:{set:{height:mode==='low' ? .8 : 1.6}})
    }));
    if (!ops.length) throw Error('请完整框入掩体 / Fully enclose a cover object');
    return ops;
  }

  // Approximate design readout. Avoid interpreting slopes as flat rooms.
  function spatialReview(data) {
    const {G} = getDeps();
    const floors = data.floors || [];
    const rooms = (data.rooms || []).filter(r => Array.isArray(r.points) && r.points.length >= 3);
    const byFloor = new Map(floors.map(f => [f.id,rooms.filter(r => r.floorId === f.id)]));
    const area = r => Math.abs(r.points.reduce((s,[x,z],i) => {
      const [u,v] = r.points[(i+1)%r.points.length];
      return s+x*v-u*z;
    },0)/2);
    const notes = [];
    const sections = [];
    for (const route of (data.routes || []).slice(0,12)) {
      const path = route.points || [];
      const sequence = [];
      let samples = 0, gaps = 0;
      for (let i=1; i<path.length && samples<900; i++) {
        const [x,z,h] = path[i-1], [u,v,k] = path[i];
        if (h != null && k != null && Math.abs(h-k)>.1) continue;
        const floor = h == null ? route.floorId : floors.find(f => Math.abs(f.elevation-h)<.1)?.id;
        const candidates = byFloor.get(floor);
        if (!candidates) continue;
        const count = Math.min(120, Math.max(1,Math.ceil(Math.hypot(u-x,v-z))));
        for (let j=0; j<count; j++) {
          const t = (j+.5)/count;
          const p = [x+(u-x)*t,z+(v-z)*t];
          const room = candidates.find(r => G.pointInPolygon(p,r.points));
          samples++;
          if (!room) { gaps++; continue; }
          if (sequence.at(-1) !== room) sequence.push(room);
        }
      }
      const areas = sequence.map(area);
      const changes = sequence.filter((r,i) => i && sequence[i-1].spaceType !== r.spaceType).length;
      if (areas.length>=4 && Math.max(...areas)<1.35*Math.min(...areas) && !changes)
        notes.push(route.id + ': similar room sizes and exposure throughout. Consider a compressed threshold before a larger landmark if appropriate.');
      if (route.kind==='optional' && sequence.length>1 && sequence[0]===sequence.at(-1))
        notes.push(route.id + ': returns to the same room. Verify the detour reward or rejoin farther downstream.');
      if (gaps) notes.push(route.id + ': samples outside room polygons. Review exterior ground, landings and route points.');
      sections.push({routeId:route.id,roomIds:sequence.slice(0,24).map(r=>r.id),
        footprintM2:areas.slice(0,24).map(Math.round), exposureChanges:changes, offPlanSamples:gaps});
    }
    for (const f of floors) {
      if (f.elevation <= 0) continue;
      const connectors = (data.stairs || []).filter(s => [s.fromFloorId,s.toFloorId].includes(f.id));
      if (connectors.length===1) notes.push(f.id + ': one stair/ladder only. Verify another return, or keep as an intentional lookout.');
    }
    return { sections, suggestions:notes, basis:'Approximate plan samples. Verify movement, sightlines and gates separately.' };
  }

  function spatialProgram(brief) {
    const { text, floors, hasLoop, hasMechanism } = parseBrief(brief);
    const industrial = /仓库|厂房|工厂|货运|车间|warehouse|factory|industrial/i.test(text);
    const civic = /展馆|博物馆|医院|学校|庭院|中庭|museum|hospital|courtyard|atrium/i.test(text);
    const covert = /潜入|潜行|渗透|stealth|infiltrat/i.test(text);
    const turn = /转折|折线|曲折|拐角|dogleg/i.test(text) ||
      (!industrial && !/直线|直通|轴线|straight|axial/i.test(text) && (civic || covert || /教堂|神殿|遗迹|ruin|temple/i.test(text)));
    const hallWidth = /宏大|宽阔|大型|vast|large/i.test(text) ? 20 : industrial ? 16 : civic ? 14 : 12;
    return {
      industrial, civic, covert, turn, hallWidth, floors, hasLoop,
      sequence: [industrial ? '收货门斗' : '入口门厅', industrial ? '分拣跨' : civic ? '公共中庭' : '集散大厅',
        turn ? '转折缓冲间' : '收束过厅', industrial ? '装配主跨' : '目标大空间'],
      circulation: [
        hasLoop ? '入口分流，穿过露天前院和有顶外廊，在大厅下游再汇合。以绕行距离换取观察或补给。' : '按单线推进，不强加回环。侧室只承载支线或机关。',
        floors > 1 ? (hasLoop ? '门厅外梯接外挑阳台，穿二层回廊，从内梯返回大厅。' : '室内楼梯连接俯瞰平台。') : '保留单层，以开间、净高和室内外过渡做节奏。',
        hasMechanism ? '所有支路在锁前汇合，开关位于锁前可达的侧廊。' : '比较直达与绕行的视线、暴露和收益。',
      ],
      guidance: 'Adapt to the brief. Design room uses, massing and routes together. Sketch compression/release, door sightlines, vertical clearance, wing setbacks and usable outdoor voids. Mark split/rejoin and a distinct payoff for each bypass. Use actual projecting floor polygons, landings and railings for balconies. Trace via real openings, keep guards off thresholds and validate locks from both sides.'
    };
  }

  // === Next-Gen Action-Graph, Spatial Program & Compositional Terrain+Architecture Generator ===
  // Reference archetypes (forest_valley / winding_cave / narrative_courtyard) are kept ONLY for explicit reference matches;
  // general natural/ARPG/narrative/biome requests (coastal cliffs, desert cities/ruins, frozen castles, volcanic passes, etc.)
  // are composed dynamically from spatial program + biome + topology rather than reskinning one template!
  function detectNextGenArchetype(rawBrief, opts = {}) {
    if (opts.archetype) return opts.archetype;
    const t = String(rawBrief || '').toLowerCase();
    const isClassicArchOnly = /(潜入医院|仓库|大型神殿|线性教堂|教堂阳台)/.test(t) && !/(洞穴|溪谷|森林|山谷|海岸|海边|悬崖|沙漠|冰封|城堡|火山|沼泽|斜俯视|暗黑|剧情关卡|过场|演出|arpg|isometric)/.test(t);
    if (isClassicArchOnly) return null;
    // Named reference archetypes (kept for regression & reference, NOT catch-all templates!)
    if (/(森林.*溪谷|溪谷.*森林|自然森林溪谷|forest.*valley|creek.*valley)/.test(t)) return 'forest_valley';
    if (/(曲折洞穴|地下洞穴|地下关卡.*洞|晶窟|winding.*cave|cavern.*chasm)/.test(t)) return 'winding_cave';
    if (/(庭院.*室内|室内.*庭院|庭院.*圣殿|修道院.*庭院|narrative.*courtyard|courtyard.*sanctum)/.test(t)) return 'narrative_courtyard';
    // Any other terrain / biome / oblique ARPG / narrative cutscene brief goes to the compositional spatial-program builder!
    if (/(海边|海岸|悬崖|礁石|灯塔|沙漠|沙丘|绿洲|古城|废墟|遗迹|冰封|冰川|雪原|城堡|堡垒|要塞|火山|熔岩|沼泽|湿地|山谷|溪谷|森林|洞穴|洞窟|垭口|栈道|自由地形|自然地形|斜俯视|暗黑|剧情关卡|过场|演出|isometric|arpg|coastal|cliff|desert|ruins|oasis|frozen|glacier|castle|citadel|volcanic|swamp|marsh|valley|cave|canyon)/.test(t)) {
      return 'composed';
    }
    return null;
  }

  function parseNextGenSpatialProgram(rawBrief, seed = 1337) {
    const t = String(rawBrief || '').trim();
    const low = t.toLowerCase();
    let biome = 'frontier_ridge';
    if (/(海边|海岸|海崖|悬崖|礁石|灯塔|港口|coastal|sea[- ]?cliff|shore|lighthouse)/.test(low)) biome = 'coastal_cliff';
    else if (/(沙漠|沙丘|绿洲|砂岩|古城|荒漠|desert|dune|oasis|sandstone)/.test(low)) biome = 'desert_ruins';
    else if (/(冰封|冰川|雪原|寒冰|冰霜|雪山|城堡|堡垒|要塞|frozen|glacier|ice|snow|castle|fortress|citadel)/.test(low)) biome = 'frozen_castle';
    else if (/(火山|熔岩|岩浆|黑曜石|volcan|lava|magma|caldera)/.test(low)) biome = 'volcanic_caldera';
    else if (/(沼泽|湿地|泥潭|毒雾|swamp|marsh|bog|mire)/.test(low)) biome = 'mist_marsh';
    else if (/(山谷|峡谷|森林|溪流|valley|canyon|forest|gorge)/.test(low)) biome = 'highland_valley';
    else if (/(洞穴|洞窟|矿洞|地下|cave|cavern|mine|catacomb)/.test(low)) biome = 'deep_cavern';

    const hasCastleOrCity = /(城市|古城|城堡|堡垒|要塞|神殿|圣殿|室内|大厅|教堂|遗迹|城墙|city|castle|fortress|citadel|keep|ruins|temple|indoor|hall)/.test(low);
    const hasWaterOrChasm = /(海|海岸|河|溪|绿洲|湖|沼泽|熔岩|裂谷|深渊|桥|sea|ocean|river|oasis|marsh|lava|chasm|bridge)/.test(low) || ['coastal_cliff', 'desert_ruins', 'frozen_castle', 'volcanic_caldera', 'mist_marsh'].includes(biome);
    const isLinear = /(线性|单主线|单线|linear)/i.test(low) && !/(分支|回环|支线|开放|hub|branch|loop|open)/i.test(low);
    const topology = isLinear
      ? 'linear_ascent'
      : (biome === 'desert_ruins' ? 'radial_hub_ruins' : (biome === 'frozen_castle' ? 'tiered_fortress' : (biome === 'coastal_cliff' ? 'coastal_ridge_loop' : 'branching_frontier')));
    const wantsCutscene = /(过场|演出|剧情|对峙|首领|boss|cutscene|cinematic|story|narrative)/.test(low) || hasCastleOrCity;
    const wantsCombat = !/(无战斗|纯探索|步行模拟|zero[- ]?combat|no[- ]?combat)/.test(low);
    const defaultCam = /(第一人称|fps|first[- ]?person)/i.test(low) && !/(斜俯视|暗黑|isometric|arpg)/i.test(low) ? 'first_person' : 'isometric_arpg';

    // Detect bespoke demands beyond offline deterministic composer and report honestly instead of faking!
    const offlineLimitations = [];
    if (!['desert_ruins','frozen_castle','coastal_cliff'].includes(biome)) offlineLimitations.push('离线版只能提供基础地貌和探索路线，专属地貌、建筑、分支与剧情需在线共创。');
    if (/(昼夜循环|动态天气|降雨物理|dynamic weather|day[- ]?night cycle)/i.test(low)) offlineLimitations.push('动态天气/昼夜循环系统需在线共创或引擎端实现，离线生成器仅提供静态氛围光照与粒子原型');
    if (/(多派系|好感度|分支对话树|dialogue tree|faction reputation)/i.test(low)) offlineLimitations.push('复杂多派系分支对话树超出离线生成器范围，建议使用在线 AI 共创定制剧情节点与事件');
    if (/(载具|骑马|驾驶|水下游泳|vehicle|mount|underwater swim)/i.test(low)) offlineLimitations.push('载具/骑乘/水下物理不在当前白盒控制器范围内，需结合引擎端扩展');

    return { biome, topology, hasCastleOrCity, hasWaterOrChasm, isLinear, wantsCutscene, wantsCombat, defaultCam, offlineLimitations, seed, brief: t };
  }

  function buildNaturalTerrainArchetype(archetype, rawBrief, opts = {}) {
    const { G, V } = getDeps();
    const T = root.WorkbenchTerrain;
    const text = String(rawBrief || '').trim();
    const seed = opts.seed !== undefined ? T.hashSeed(opts.seed) : T.hashSeed(text || archetype);
    const rng = T.mulberry32(seed);
    const today = new Date().toISOString().slice(0, 10);
    const isLinear = /(线性|单主线|单线|linear)/i.test(text) && !/(分支|回环|支线|branch|loop)/i.test(text);
    const hasBranch = !isLinear && (/(分支|回环|支线|探索|开放|branch|loop|open)/i.test(text) || archetype !== 'narrative_courtyard');
    const r2 = n => Number(Number(n).toFixed(2));

    // Helper: make a ribbon polygon around a 2D/3D polyline with organic noisy banks
    const ribbonAroundPath = (pts, halfWidth, yFn, { noisy = true, seedOff = 0 } = {}) => {
      const left = [], right = [];
      for (let i = 0; i < pts.length; i++) {
        const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(pts.length - 1, i + 1)];
        const dx = next[0] - prev[0], dz = next[1] - prev[1];
        const len = Math.hypot(dx, dz) || 1;
        const nx = -dz / len, nz = dx / len;
        const jitter = noisy ? (T.valueNoise2D(pts[i][0] * 0.14, pts[i][1] * 0.14, seed + seedOff + i * 7) - 0.5) * halfWidth * 0.45 : 0;
        const wL = halfWidth + jitter, wR = halfWidth - jitter * 0.7;
        const lx = r2(pts[i][0] + nx * wL), lz = r2(pts[i][1] + nz * wL);
        const rx = r2(pts[i][0] - nx * wR), rz = r2(pts[i][1] - nz * wR);
        left.push(yFn ? [lx, lz, r2(yFn(lx, lz, i, pts.length))] : [lx, lz]);
        right.push(yFn ? [rx, rz, r2(yFn(rx, rz, i, pts.length))] : [rx, rz]);
      }
      return [...left, ...right.reverse()];
    };

    const organicDisc = (cx, cz, rx, rz, sides = 14, yVal = null, wobble = 0.22, seedOff = 19) => {
      const pts = [];
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * Math.PI * 2;
        const n = 1 + (T.valueNoise2D(Math.cos(a) * 2.1 + seedOff, Math.sin(a) * 2.1 + seedOff, seed + seedOff) - 0.5) * 2 * wobble;
        const px = r2(cx + Math.cos(a) * rx * n);
        const pz = r2(cz + Math.sin(a) * rz * n);
        pts.push(yVal === null ? [px, pz] : [px, pz, r2(typeof yVal === 'function' ? yVal(px, pz) : yVal)]);
      }
      return pts;
    };

    let draft = null;

    if (archetype === 'forest_valley') {
      const curveShift = (rng() - 0.5) * 6;
      const creekCtrl = [
        [24 + curveShift * 0.4, -22, -1.2],
        [20 - curveShift * 0.3, -6, -1.1],
        [25 + curveShift * 0.5, 8, -1.0],
        [22 - curveShift * 0.2, 24, -1.2],
        [28 + curveShift * 0.4, 38, -1.3],
      ];
      const roadCtrl = [
        [2, 2, 0.2],
        [11, 5 + curveShift * 0.25, 0.55],
        [23 + curveShift * 0.2, 8, 1.35],
        [36, 12 - curveShift * 0.2, 1.85],
        [49, 17 + curveShift * 0.3, 2.9],
      ];
      const bridgeX = r2(22.5 + curveShift * 0.25);
      const bridgeZ = 8;
      const valleyHull = T.noisyPolygon([
        [-8, -18], [58, -16], [62, 34], [38, 40], [-6, 32],
      ], { levels: 2, amplitude: 0.14, seed: seed + 11 });

      const elevProfile = {
        baseY: 0.4,
        slopeX: 0.045,
        slopeZ: 0.015,
        originX: 4,
        originZ: 4,
        noiseAmp: 1.05,
        noiseFreq: 0.055,
        octaves: 3,
        exponent: 1.15,
        seed: seed + 3,
        carveRivers: true,
        flattenRoads: true,
        flatZones: [
          { at: [3, 2], radius: 5.5, blendRadius: 10, y: 0.2 },
          { at: [36, 12], radius: 7.5, blendRadius: 12, y: 1.85 },
          { at: [49, 17], radius: 6.5, blendRadius: 11, y: 2.9 },
        ],
      };

      const bridgePts = [
        [r2(bridgeX - 5.6), r2(bridgeZ - 2.2), 1.0],
        [r2(bridgeX), r2(bridgeZ - 2.2), 1.55],
        [r2(bridgeX + 7.2), r2(bridgeZ - 2.2), 1.45],
        [r2(bridgeX + 7.2), r2(bridgeZ + 2.2), 1.45],
        [r2(bridgeX), r2(bridgeZ + 2.2), 1.55],
        [r2(bridgeX - 5.6), r2(bridgeZ + 2.2), 1.0],
      ];
      const bridgeMesh = {
        vertices: [
          [r2(bridgeX - 5.6), 0.95, r2(bridgeZ - 2.2)],
          [r2(bridgeX), 1.55, r2(bridgeZ - 2.2)],
          [r2(bridgeX + 7.2), 1.45, r2(bridgeZ - 2.2)],
          [r2(bridgeX - 5.6), 0.95, r2(bridgeZ + 2.2)],
          [r2(bridgeX), 1.55, r2(bridgeZ + 2.2)],
          [r2(bridgeX + 7.2), 1.45, r2(bridgeZ + 2.2)],
        ],
        triangles: [[0, 1, 4], [0, 4, 3], [1, 2, 5], [1, 5, 4]],
      };

      const surfaces = [
        {
          id: 'ts_valley_floor',
          name: '森林溪谷地表',
          kind: 'ground',
          walkable: true,
          solid: true,
          layer: 0,
          borderStyle: 'cliff',
          maxSlopeDeg: 40,
          gridStep: 2.5,
          points: valleyHull,
          elevationProfile: elevProfile,
          material: { color: '#6f8759', style: 'moss_earth', roughness: 0.92 },
        },
        {
          id: 'ts_creek_bridge',
          name: '溪谷古木拱桥',
          kind: 'bridge',
          walkable: true,
          solid: true,
          layer: 1,
          borderStyle: 'railing',
          maxSlopeDeg: 34,
          points: bridgePts,
          mesh: bridgeMesh,
          material: { color: '#8f6b47', style: 'timber', roughness: 0.85 },
        },
      ];
      if (hasBranch) {
        surfaces.push({
          id: 'ts_north_overlook',
          name: '北岸林间高台',
          kind: 'platform',
          walkable: true,
          solid: true,
          layer: 0,
          borderStyle: 'open',
          points: organicDisc(14, 21, 6.2, 5.0, 10, 1.35, 0.2, 41),
          material: { color: '#7b8d60', style: 'grass_stone' },
        });
      }

      const creekSampled = T.sampleCatmullRom(creekCtrl, 5, false);
      const creekWaterPoly = ribbonAroundPath(creekSampled, 2.2, null, { noisy: true, seedOff: 77 });
      const splines = [
        { id: 'sp_creek', name: '林间溪流', kind: 'river', width: 4.2, bankWidth: 3.2, depth: 1.5, points: creekCtrl },
        { id: 'sp_forest_road', name: '林间土路', kind: 'road', width: 3.6, bankWidth: 2.4, points: roadCtrl },
      ];

      draft = {
        schemaVersion: 1,
        meta: {
          title: text.slice(0, 32) || '森林溪谷 · 自然地貌 ARPG 原型',
          subtitle: `种子 ${seed} · 连续高程溪谷 + 拱桥跨河 + 林间祭坛遭遇`,
          units: 'm',
          bounds: { minX: -14, maxX: 68, minZ: -26, maxZ: 46 },
          provenance: { kind: 'design', label: 'LevelWorkbench NextGen 2.0', source: 'terrain-first-generator', seed, generatedAt: today },
          player: { radius: 0.35, height: 1.8, walkSpeed: 4.6, sprintSpeed: 6.8, rollDistance: 3.4, rollDuration: 0.28, interactionRange: 2.4 },
          camera: { defaultPlayMode: 'isometric_arpg', isometric: { pitchDeg: 52, yawDeg: 40, distance: 19, projection: 'perspective', fov: 38, followSmooth: 9, occlusionFade: true, roofCutaway: true } },
          combat: { enabled: true, playerMaxHp: 120, attackDamage: 36, attackRange: 3.0, attackArcDeg: 120, attackCooldown: 0.4, dodgeDistance: 3.5, dodgeDuration: 0.28, dodgeCooldown: 0.85, dodgeInvulnSec: 0.24 },
          designIntent: G.normalizeDesignIntent ? G.normalizeDesignIntent({ genre: 'isometric-arpg', topology: hasBranch ? 'branching_valley' : 'linear_valley' }, rawBrief) : undefined,
          designNotes: [
            `自然森林溪谷原型（种子 ${seed}）：先规划入口林道→跨溪木桥→林间空地遭遇→高坡古祭坛的行动节奏，再由样条与多倍频噪声生成连续高程地表。`,
            '拱桥处于 layer=1 跨越 layer=0 溪床，支持斜俯视 ARPG 与第一人称无缝切换。',
          ],
        },
        floors: [{ id: '1F', name: '溪谷主地貌', elevation: 0, height: 6.0 }],
        rooms: [],
        terrain: { surfaces, splines },
        doors: [],
        windows: [],
        objects: [
          { id: 'o_shrine_switch', name: '古祭坛符石', kind: 'interaction', floorId: '1F', solid: true, height: 1.4, baseHeight: 2.9, color: '#39b8a8', points: [[48.3, 16.3], [49.7, 16.3], [49.7, 17.7], [48.3, 17.7]] },
          { id: 'o_glade_zone', name: '林间空地遭遇区', kind: 'trigger-zone', floorId: '1F', solid: false, height: 0.1, baseHeight: 1.85, color: '#d89b3c', points: [[30, 7], [42, 7], [42, 17], [30, 17]] },
        ],
        enemies: [
          { id: 'e_wolf_1', name: '林间突袭者 A', surfaceId: 'ts_valley_floor', floorId: '1F', tier: 'normal', branch: 'main', enemyType: 'swarmer', archetype: 'swarmer', hp: 65, speed: 4.1, attackDamage: 10, attackRange: 1.8, telegraphSec: 0.55, center: [33.5, 10.5] },
          { id: 'e_wolf_2', name: '林间突袭者 B', surfaceId: 'ts_valley_floor', floorId: '1F', tier: 'normal', branch: 'main', enemyType: 'swarmer', archetype: 'swarmer', hp: 65, speed: 4.1, attackDamage: 10, attackRange: 1.8, telegraphSec: 0.55, center: [35.0, 14.2] },
          { id: 'e_archer_1', name: '枯木猎手', surfaceId: 'ts_valley_floor', floorId: '1F', tier: 'normal', branch: 'main', enemyType: 'ranged', archetype: 'ranged', hp: 75, speed: 2.8, attackDamage: 14, attackRange: 9.5, telegraphSec: 0.85, center: [39.5, 13.8] },
          { id: 'e_guardian_boss', name: '古林守护者', surfaceId: 'ts_valley_floor', floorId: '1F', tier: 'boss', branch: 'main', enemyType: 'boss', archetype: 'boss', hp: 220, speed: 3.1, attackDamage: 22, attackRange: 3.2, telegraphSec: 1.05, aoeRadius: 3.6, center: [46.5, 16.5], initialHidden: true },
        ],
        routes: [
          { id: 'rt_main', name: '溪谷主探索线', kind: 'main', floorId: '1F', points: [[3, 2, 0.2], [12, 5, 0.6], [bridgeX, bridgeZ, 1.55], [36, 12, 1.85], [46.5, 17, 2.9]] },
          ...(hasBranch ? [{ id: 'rt_overlook', name: '北岸高台支线', kind: 'optional', floorId: '1F', points: [[11, 5, 0.6], [14, 15, 1.1], [14, 21, 1.35]] }] : []),
        ],
        stairs: [],
        water: [{ id: 'w_creek', name: '山涧溪水', floorId: '1F', elevation: -0.55, color: '#4f8ea3', points: creekWaterPoly }],
        links: [],
        events: [
          {
            id: 'ev_glade_ambush',
            name: '空地遭遇警报',
            triggerType: 'enter_zone',
            from: ['o_glade_zone'],
            actions: [
              { type: 'alert_npc', targetId: 'e_wolf_1' },
              { type: 'alert_npc', targetId: 'e_wolf_2' },
              { type: 'alert_npc', targetId: 'e_archer_1' },
              { type: 'show_message', text: '林间空地响起低吼——击败游荡魔物以接近古祭坛！' },
            ],
          },
          {
            id: 'ev_shrine_awaken',
            name: '激活古祭坛唤醒守护者',
            triggerType: 'interact',
            from: ['o_shrine_switch'],
            actions: [
              { type: 'set_vfx', targetId: 'vfx_shrine_circle', active: true },
              { type: 'spawn_npc', targetId: 'e_guardian_boss' },
              { type: 'play_cutscene', cutsceneId: 'cs_shrine_awakening' },
            ],
          },
        ],
        art: [
          { id: 'art_tree_scatter', name: '溪谷枯林与松树群', kind: 'scatter', position: [20, 10, 0], groundSnap: true, seed: seed + 51, collision: { solid: false, walkable: false, occludesView: false }, scatter: { areaPolygon: [[-2, -12], [52, -10], [54, 30], [-2, 26]], count: 34, minSpacing: 4.5, avoidRouteMargin: 4.2, scaleRange: [0.85, 1.45], yawRandom: true, template: 'twisted_tree' }, material: { color: '#4f3f31', accent: '#3d5e3a' } },
          { id: 'art_rock_clusters', name: '河岸苔石群', kind: 'scatter', position: [22, 6, 0], groundSnap: true, seed: seed + 63, collision: { solid: false, walkable: false }, scatter: { areaPolygon: [[12, -12], [32, -12], [34, 28], [14, 28]], count: 22, minSpacing: 3.0, avoidRouteMargin: 3.0, scaleRange: [0.7, 1.5], yawRandom: true, template: 'rock_cluster' }, material: { color: '#6b6a64', accent: '#586d4c' } },
          { id: 'art_shrine_altar', name: '古代苔石祭坛', kind: 'altar', position: [49, 17, 2.9], groundSnap: true, seed: seed + 71, collision: { solid: true, walkable: false, radius: 1.5, height: 2.2 }, material: { color: '#7c7972', emissive: '#2bd4be', emissiveIntensity: 0.7 }, components: [{ shape: 'cylinder', radius: 2.4, height: 0.45, offset: [0, 0.22, 0] }, { shape: 'ring_runes', radius: 2.6, offset: [0, 0.48, 0] }, { shape: 'crystal_spire', radius: 0.55, height: 2.4, offset: [0, 1.5, 0] }], light: { type: 'point', color: '#4ff2da', intensity: 1.6, distance: 12, flicker: 0.15 }, animation: { type: 'bob', speed: 1.4, amplitude: 0.12 } },
          { id: 'art_bridge_brazier_w', name: '桥头火盆（西）', kind: 'brazier', position: [r2(bridgeX - 5.2), r2(bridgeZ - 2.6), 1.0], groundSnap: true, collision: { solid: false }, material: { color: '#463c37', emissive: '#ff8833', emissiveIntensity: 0.9 }, light: { type: 'point', color: '#ff9644', intensity: 1.3, distance: 9, flicker: 0.25 } },
          { id: 'art_bridge_brazier_e', name: '桥头火盆（东）', kind: 'brazier', position: [r2(bridgeX + 5.2), r2(bridgeZ + 2.6), 1.45], groundSnap: true, collision: { solid: false }, material: { color: '#463c37', emissive: '#ff8833', emissiveIntensity: 0.9 }, light: { type: 'point', color: '#ff9644', intensity: 1.3, distance: 9, flicker: 0.25 } },
        ],
        vfx: [
          { id: 'vfx_forest_spores', name: '溪谷萤火微粒', kind: 'embers', position: [bridgeX, bridgeZ, 1.6], radius: 14, count: 90, color: '#a8f0c6', secondaryColor: '#fff2a6', size: 0.18, speed: 0.55, opacity: 0.8, loop: true, active: true },
          { id: 'vfx_shrine_circle', name: '祭坛旋转符阵', kind: 'magic_circle', position: [49, 17, 3.02], radius: 4.2, count: 48, color: '#39f0d8', secondaryColor: '#b5fff5', speed: 1.2, opacity: 0.88, loop: true, active: false },
          { id: 'vfx_shrine_mist', name: '高坡薄雾', kind: 'fog_patch', position: [38, 13, 2.0], radius: 12, count: 36, color: '#b7d4cc', size: 1.8, speed: 0.2, opacity: 0.28, loop: true, active: true },
        ],
        storyNodes: [
          { id: 'sn_valley_entry', step: 1, title: '踏入雾林溪谷', kind: 'intro', branch: 'main', description: '沿林间土路前行，穿过溪谷拱桥寻找古代祭坛的异动源头。', position: [3, 2, 0.2], surfaceId: 'ts_valley_floor', triggerRadius: 4.0, prereqs: [], objectives: [{ type: 'enter_zone' }], review: { status: 'pending', memo: '' } },
          { id: 'sn_bridge_cross', step: 2, title: '跨越山涧古木桥', kind: 'explore', branch: 'main', description: '观察桥下深涧与东岸高坡的视线引导，跨桥进入林间空地。', position: [bridgeX, bridgeZ, 1.55], surfaceId: 'ts_creek_bridge', triggerRadius: 4.0, prereqs: ['sn_valley_entry'], objectives: [{ type: 'enter_zone' }], review: { status: 'pending', memo: '' } },
          { id: 'sn_glade_combat', step: 3, title: '清除林间空地魔物', kind: 'combat', branch: 'main', description: '在开阔林地中应对突袭者与远程猎手的夹击，利用闪避与走位破局。', position: [36, 12, 1.85], surfaceId: 'ts_valley_floor', triggerRadius: 7.0, prereqs: ['sn_bridge_cross'], objectives: [{ type: 'kill_enemies', targetIds: ['e_wolf_1', 'e_wolf_2', 'e_archer_1'] }], review: { status: 'pending', memo: '' } },
          { id: 'sn_shrine_boss', step: 4, title: '唤醒并击败祭坛守护者', kind: 'boss', branch: 'main', description: '与古代祭坛符石交互触发过场演出，击败苏醒的古林守护者。', position: [49, 17, 2.9], surfaceId: 'ts_valley_floor', triggerRadius: 5.5, prereqs: ['sn_glade_combat'], cutsceneId: 'cs_shrine_awakening', objectives: [{ type: 'kill_enemies', targetIds: ['e_guardian_boss'] }], review: { status: 'pending', memo: '' } },
        ],
        cutscenes: [
          {
            id: 'cs_shrine_awakening',
            name: '古祭坛符阵苏醒',
            duration: 5.2,
            skippable: true,
            once: true,
            returnControl: true,
            tracks: [
              { type: 'camera', keyframes: [{ t: 0, pos: [41, 10, 7.5], lookAt: [49, 17, 3.8], fov: 44 }, { t: 2.6, pos: [44, 23, 6.2], lookAt: [49, 17, 4.1], fov: 36, ease: 'easeInOut' }, { t: 5.2, pos: [40, 9, 12.5], lookAt: [47, 16.5, 3.2], fov: 38, ease: 'easeOut' }] },
              { type: 'vfx', targetId: 'vfx_shrine_circle', t: 0.4, endT: 5.2, action: 'start' },
              { type: 'subtitle', t: 0.4, endT: 2.6, speaker: '古坛回响', text: '符文石柱发出苍蓝微光，沉睡的林间力量正在汇聚……' },
              { type: 'subtitle', t: 2.8, endT: 5.0, speaker: '战斗警告', text: '古林守护者已苏醒！注意躲避地面红圈重击预警。', mood: 'alert' },
              { type: 'signal', t: 2.5, onceOnSkip: true, actions: [{ type: 'set_vfx', targetId: 'vfx_shrine_circle', active: true }, { type: 'spawn_npc', targetId: 'e_guardian_boss' }, { type: 'alert_npc', targetId: 'e_guardian_boss' }] },
            ],
          },
        ],
      };
    } else if (archetype === 'winding_cave') {
      const bend = (rng() - 0.5) * 7;
      const spineCtrl = [
        [2, 2, 0],
        [13, 6 + bend * 0.4, -0.8],
        [24, -2 - bend * 0.3, -2.0],
        [37, 4 + bend * 0.35, -2.6],
        [52, 12 - bend * 0.25, -3.2],
      ];
      const sampledSpine = T.sampleCatmullRom(spineCtrl, 5, false);
      const tunnelPoly = ribbonAroundPath(sampledSpine.slice(0, -1), 4.4, (x, z, i, total) => {
        const frac = i / Math.max(1, total - 1);
        return -3.1 * frac + (T.valueNoise2D(x * 0.12, z * 0.12, seed + 17) - 0.5) * 0.22;
      }, { noisy: true, seedOff: 29 });

      const bossCenter = [52, r2(12 - bend * 0.25)];
      const bossChamberPoly = organicDisc(bossCenter[0], bossCenter[1], 11.5, 10.2, 16, -3.2, 0.2, 83);
      // Lower chasm floor under a suspended stone bridge (multi-layer overlapping geometry!)
      const bridgeCenter = [29, r2(0.2 + bend * 0.1)];
      const chasmFloorPoly = organicDisc(bridgeCenter[0], bridgeCenter[1], 7.5, 9.5, 12, -5.2, 0.18, 97);
      const stoneBridgeMesh = {
        vertices: [
          [bridgeCenter[0] - 6.8, -1.65, bridgeCenter[1] - 2.8],
          [bridgeCenter[0], -2.15, bridgeCenter[1] - 2.8],
          [bridgeCenter[0] + 6.8, -2.5, bridgeCenter[1] - 2.8],
          [bridgeCenter[0] - 6.8, -1.65, bridgeCenter[1] + 2.8],
          [bridgeCenter[0], -2.15, bridgeCenter[1] + 2.8],
          [bridgeCenter[0] + 6.8, -2.5, bridgeCenter[1] + 2.8],
        ],
        triangles: [[0, 1, 4], [0, 4, 3], [1, 2, 5], [1, 5, 4]],
      };
      // Partial rocky cave overhang above the entry bend (non-walkable overhead geometry)
      const overhangMesh = {
        vertices: [
          [9, 3.6, 1 + bend * 0.3],
          [20, 3.1, -4 + bend * 0.2],
          [21, 2.9, 8 + bend * 0.3],
          [10, 3.8, 10 + bend * 0.3],
        ],
        triangles: [[0, 2, 1], [0, 3, 2]],
      };

      // Explicitly open cave_wall edges ONLY where tunnel connects to boss chamber / alcove (never erase walls implicitly!)
      const openSeamOverrides = (poly, targets) => {
        const ov = {};
        for (let i = 0; i < poly.length; i++) {
          const a = poly[i], b = poly[(i + 1) % poly.length];
          const mid = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5];
          if (targets.some(tp => tp && G.pointInPolygon(mid, tp))) ov[String(i)] = { kind: 'open' };
        }
        return ov;
      };
      const alcovePoly = hasBranch ? organicDisc(22, r2(-11 - bend * 0.25), 5.6, 5.2, 12, -2.1, 0.2, 113) : null;
      const tunnelOv = openSeamOverrides(tunnelPoly, [bossChamberPoly, alcovePoly]);
      const bossOv = openSeamOverrides(bossChamberPoly, [tunnelPoly]);
      const alcoveOv = alcovePoly ? openSeamOverrides(alcovePoly, [tunnelPoly]) : {};

      const surfaces = [
        { id: 'ts_cave_tunnel', name: '曲折下坡溶洞通道', kind: 'cave_floor', walkable: true, solid: true, layer: 0, borderStyle: 'cave_wall', edgeOverrides: tunnelOv, maxSlopeDeg: 42, points: tunnelPoly, material: { color: '#5f5b58', style: 'cavern_rock' } },
        { id: 'ts_cave_chasm_under', name: '裂谷底层深渊', kind: 'riverbed', walkable: false, solid: true, layer: -1, borderStyle: 'cliff', points: chasmFloorPoly, material: { color: '#2b2d36', style: 'abyss' } },
        { id: 'ts_cave_bridge', name: '地底裂谷石桥', kind: 'bridge', walkable: true, solid: true, layer: 1, borderStyle: 'railing', mesh: stoneBridgeMesh, points: [[bridgeCenter[0] - 6.5, bridgeCenter[1] - 2.3, -2.15], [bridgeCenter[0] + 6.5, bridgeCenter[1] - 2.3, -2.55], [bridgeCenter[0] + 6.5, bridgeCenter[1] + 2.3, -2.55], [bridgeCenter[0] - 6.5, bridgeCenter[1] + 2.3, -2.15]], material: { color: '#787169', style: 'cut_stone' } },
        { id: 'ts_cave_boss', name: '晶簇深窟首领厅', kind: 'cave_floor', walkable: true, solid: true, layer: 0, borderStyle: 'cave_wall', edgeOverrides: bossOv, maxSlopeDeg: 38, points: bossChamberPoly, material: { color: '#55525a', style: 'crystal_stone' } },
        { id: 'ts_cave_overhang', name: '岩穹悬挑顶盖', kind: 'overhang', walkable: false, solid: true, layer: 2, borderStyle: 'open', mesh: overhangMesh, material: { color: '#3f3c3a', opacity: 0.9 } },
      ];
      if (alcovePoly) {
        surfaces.push({
          id: 'ts_cave_alcove',
          name: '支线晶石侧窟',
          kind: 'cave_floor',
          walkable: true,
          solid: true,
          layer: 0,
          borderStyle: 'cave_wall',
          edgeOverrides: alcoveOv,
          points: alcovePoly,
          material: { color: '#585a68' },
        });
      }

      draft = {
        schemaVersion: 1,
        meta: {
          title: text.slice(0, 32) || '曲折晶窟 · 多高程地下洞穴关卡',
          subtitle: `种子 ${seed} · 有机曲折洞道 + 裂谷悬桥 + 岩穹悬挑 + 深窟首领`,
          units: 'm',
          bounds: { minX: -8, maxX: 70, minZ: -24, maxZ: 30 },
          provenance: { kind: 'design', label: 'LevelWorkbench NextGen 2.0', source: 'terrain-first-generator', seed, generatedAt: today },
          player: { radius: 0.35, height: 1.8, walkSpeed: 4.5, sprintSpeed: 6.6, rollDistance: 3.4, rollDuration: 0.28, interactionRange: 2.4 },
          camera: { defaultPlayMode: 'isometric_arpg', isometric: { pitchDeg: 54, yawDeg: 45, distance: 18, projection: 'perspective', fov: 38, followSmooth: 9, occlusionFade: true, roofCutaway: true } },
          combat: { enabled: true, playerMaxHp: 120, attackDamage: 38, attackRange: 3.0, attackArcDeg: 120, attackCooldown: 0.4, dodgeDistance: 3.5, dodgeDuration: 0.28, dodgeCooldown: 0.85, dodgeInvulnSec: 0.24 },
          designIntent: G.normalizeDesignIntent ? G.normalizeDesignIntent({ genre: 'isometric-arpg', topology: hasBranch ? 'cave_branch' : 'cave_linear' }, rawBrief) : undefined,
          designNotes: [
            `曲折洞穴与高低差原型（种子 ${seed}）：从洞口 0m 经曲折缓坡降至 -3.2m 深窟首领厅，含裂谷石桥（layer=1 跨 layer=-1 深渊）与岩穹悬挑（layer=2）。`,
          ],
        },
        floors: [
          { id: 'B1', name: '深窟底层 (-3.2m)', elevation: -3.2, height: 5.5 },
          { id: '1F', name: '洞口主层 (0m)', elevation: 0, height: 5.5 },
        ],
        rooms: [],
        terrain: { surfaces, splines: [{ id: 'sp_cave_spine', name: '洞穴主脊线', kind: 'cave_path', width: 5.5, points: spineCtrl }] },
        doors: [],
        windows: [],
        objects: [
          { id: 'o_cave_boss_zone', name: '深窟首领触发区', kind: 'trigger-zone', floorId: 'B1', solid: false, height: 0.1, baseHeight: 0, color: '#c45cff', points: [[bossCenter[0] - 8, bossCenter[1] - 7], [bossCenter[0] + 8, bossCenter[1] - 7], [bossCenter[0] + 8, bossCenter[1] + 7], [bossCenter[0] - 8, bossCenter[1] + 7]] },
        ],
        enemies: [
          { id: 'e_crawler_1', name: '洞穴潜伏者 A', surfaceId: 'ts_cave_tunnel', floorId: '1F', tier: 'normal', branch: 'main', enemyType: 'swarmer', archetype: 'swarmer', hp: 60, speed: 4.0, attackDamage: 10, attackRange: 1.8, telegraphSec: 0.5, center: [14.5, r2(5.5 + bend * 0.35)] },
          { id: 'e_crawler_2', name: '洞穴潜伏者 B', surfaceId: 'ts_cave_tunnel', floorId: '1F', tier: 'normal', branch: 'main', enemyType: 'swarmer', archetype: 'swarmer', hp: 60, speed: 4.0, attackDamage: 10, attackRange: 1.8, telegraphSec: 0.5, center: [21.5, r2(-0.5 - bend * 0.25)] },
          { id: 'e_bruiser_bridge', name: '裂谷重锤守卫', surfaceId: 'ts_cave_tunnel', floorId: '1F', tier: 'elite', branch: 'main', enemyType: 'bruiser', archetype: 'bruiser', hp: 140, speed: 2.5, attackDamage: 20, attackRange: 2.6, telegraphSec: 0.95, aoeRadius: 2.8, center: [37.5, r2(4.2 + bend * 0.3)] },
          { id: 'e_crystal_boss', name: '晶渊巨像', surfaceId: 'ts_cave_boss', floorId: '1F', tier: 'boss', branch: 'main', enemyType: 'boss', archetype: 'boss', hp: 260, speed: 2.9, attackDamage: 24, attackRange: 3.4, telegraphSec: 1.1, aoeRadius: 4.0, center: [bossCenter[0] + 2.5, bossCenter[1] + 1.0] },
          { id: 'e_boss_add_1', name: '晶裂召唤仆从', surfaceId: 'ts_cave_boss', floorId: '1F', tier: 'normal', branch: 'main', enemyType: 'ranged', archetype: 'ranged', hp: 65, speed: 3.0, attackDamage: 12, attackRange: 9.0, telegraphSec: 0.8, center: [bossCenter[0] - 4.0, bossCenter[1] + 4.5], initialHidden: true },
        ],
        routes: [
          { id: 'rt_main', name: '深窟主行进线', kind: 'main', floorId: '1F', points: [[4.5, 2.5, -0.15], [13, r2(6 + bend * 0.4), -0.8], [24, r2(-1.5 - bend * 0.25), -2.0], [bridgeCenter[0], bridgeCenter[1], -2.25], [38, r2(4.5 + bend * 0.3), -2.6], [bossCenter[0], bossCenter[1], -3.2]] },
        ],
        stairs: [],
        water: [],
        links: [],
        events: [
          {
            id: 'ev_boss_intro',
            name: '踏入晶窟首领厅',
            triggerType: 'enter_zone',
            from: ['o_cave_boss_zone'],
            actions: [{ type: 'play_cutscene', cutsceneId: 'cs_crystal_boss_intro' }],
          },
          {
            id: 'ev_boss_phase2',
            name: '晶渊巨像半血转阶段',
            triggerType: 'boss_phase',
            from: ['e_crystal_boss'],
            triggerConfig: { hpPercent: 55 },
            actions: [
              { type: 'spawn_npc', targetId: 'e_boss_add_1' },
              { type: 'set_vfx', targetId: 'vfx_boss_pulse', active: true },
              { type: 'show_message', text: '晶渊巨像震碎晶柱，召唤增援！' },
            ],
          },
        ],
        art: [
          { id: 'art_crystal_1', name: '紫晶石簇 A', kind: 'crystal', position: [bossCenter[0] + 6.5, bossCenter[1] - 4.5, -3.2], groundSnap: true, seed: seed + 12, collision: { solid: true, radius: 1.2, height: 3.4 }, material: { color: '#7d5cff', emissive: '#9b6bff', emissiveIntensity: 0.9 }, light: { type: 'point', color: '#9c78ff', intensity: 1.8, distance: 14, flicker: 0.12 }, animation: { type: 'pulse', speed: 1.8, amplitude: 0.25 } },
          { id: 'art_crystal_2', name: '紫晶石簇 B', kind: 'crystal', position: [bossCenter[0] - 5.5, bossCenter[1] + 5.8, -3.2], groundSnap: true, seed: seed + 19, collision: { solid: true, radius: 1.1, height: 2.8 }, material: { color: '#61c8ff', emissive: '#59d2ff', emissiveIntensity: 0.85 }, light: { type: 'point', color: '#64d2ff', intensity: 1.5, distance: 12, flicker: 0.1 } },
          { id: 'art_cave_rocks', name: '洞壁石笋散布', kind: 'scatter', position: [25, 2, -1.5], groundSnap: true, seed: seed + 31, collision: { solid: false }, scatter: { areaPolygon: [[0, -10], [58, -10], [60, 20], [0, 16]], count: 28, minSpacing: 3.2, avoidRouteMargin: 3.6, scaleRange: [0.8, 1.8], yawRandom: true, template: 'rock_cluster' }, material: { color: '#4d4a4c', accent: '#6b6578' } },
          { id: 'art_cave_brazier', name: '裂谷桥头火炬', kind: 'brazier', position: [bridgeCenter[0] - 5.2, bridgeCenter[1] - 2.6, -2.1], groundSnap: true, collision: { solid: false }, material: { color: '#3b3330', emissive: '#ff6f2c', emissiveIntensity: 0.95 }, light: { type: 'point', color: '#ff8a3d', intensity: 1.6, distance: 11, flicker: 0.3 } },
        ],
        vfx: [
          { id: 'vfx_cave_dust', name: '洞窟幽蓝孢尘', kind: 'particles', position: [bossCenter[0], bossCenter[1], -2.6], radius: 11, count: 110, color: '#9f87ff', secondaryColor: '#66e0ff', size: 0.2, speed: 0.45, opacity: 0.78, loop: true, active: true },
          { id: 'vfx_boss_pulse', name: '晶渊震荡法阵', kind: 'ring_wave', position: [bossCenter[0] + 2.5, bossCenter[1] + 1.0, -3.05], radius: 5.5, count: 40, color: '#c45cff', secondaryColor: '#ff5c93', speed: 1.6, opacity: 0.85, loop: true, active: false },
        ],
        storyNodes: [
          { id: 'sn_cave_mouth', step: 1, title: '深入曲折岩道', kind: 'intro', branch: 'main', description: '从洞口下行进入湿滑斜坡，警惕岩穹阴影中的潜伏者。', position: [2, 2, 0], surfaceId: 'ts_cave_tunnel', triggerRadius: 4.0, prereqs: [], objectives: [{ type: 'enter_zone' }], review: { status: 'pending', memo: '' } },
          { id: 'sn_chasm_bridge', step: 2, title: '强渡裂谷石桥', kind: 'combat', branch: 'main', description: '跨过悬空裂谷石桥，击败镇守桥东的重锤守卫。', position: [bridgeCenter[0], bridgeCenter[1], -2.25], surfaceId: 'ts_cave_bridge', triggerRadius: 5.0, prereqs: ['sn_cave_mouth'], objectives: [{ type: 'kill_enemies', targetIds: ['e_bruiser_bridge'] }], review: { status: 'pending', memo: '' } },
          { id: 'sn_crystal_boss', step: 3, title: '深窟首领决战', kind: 'boss', branch: 'main', description: '进入晶簇深窟触发首领登场演出，躲避范围预警并击败晶渊巨像。', position: [bossCenter[0], bossCenter[1], -3.2], surfaceId: 'ts_cave_boss', triggerRadius: 7.5, prereqs: ['sn_chasm_bridge'], cutsceneId: 'cs_crystal_boss_intro', objectives: [{ type: 'kill_enemies', targetIds: ['e_crystal_boss'] }], review: { status: 'pending', memo: '' } },
        ],
        cutscenes: [
          {
            id: 'cs_crystal_boss_intro',
            name: '晶渊巨像登场',
            duration: 4.8,
            skippable: true,
            once: true,
            returnControl: true,
            tracks: [
              { type: 'camera', keyframes: [{ t: 0, pos: [bossCenter[0] - 11, bossCenter[1] - 7, 3.0], lookAt: [bossCenter[0] + 2.5, bossCenter[1] + 1, -1.5], fov: 44 }, { t: 2.5, pos: [bossCenter[0] - 4, bossCenter[1] + 9, 1.5], lookAt: [bossCenter[0] + 2.5, bossCenter[1] + 1, -1.2], fov: 35, ease: 'easeInOut' }, { t: 4.8, pos: [bossCenter[0] - 10, bossCenter[1] - 10, 8.5], lookAt: [bossCenter[0], bossCenter[1], -2.5], fov: 38, ease: 'easeOut' }] },
              { type: 'vfx', targetId: 'vfx_boss_pulse', t: 0.6, endT: 4.6, action: 'start' },
              { type: 'subtitle', t: 0.3, endT: 2.4, speaker: '深窟震颤', text: '紫色晶柱共鸣轰鸣，沉眠的晶渊巨像缓缓起身……' },
              { type: 'subtitle', t: 2.5, endT: 4.5, speaker: '提示', text: '利用洞窟空地边缘走位闪避重击，半血后小心增援！', mood: 'alert' },
              { type: 'signal', t: 2.0, onceOnSkip: true, actions: [{ type: 'alert_npc', targetId: 'e_crystal_boss' }] },
            ],
          },
        ],
      };
    } else {
      // narrative_courtyard: Hybrid organic hillside approach + stone courtyard + indoor covered sanctum hall + 2F overlook
      const shiftZ = r2((rng() - 0.5) * 4);
      const approachPoly = T.noisyPolygon([[-16, -5 + shiftZ], [0, -6], [0, 14], [-16, 13 + shiftZ]], { levels: 2, amplitude: 0.14, seed: seed + 5 });
      const approachElev = { baseY: -1.4, slopeX: 0.0875, originX: -16, originZ: 4, noiseAmp: 0.25, noiseFreq: 0.12, octaves: 2, seed: seed + 9, flatZones: [{ at: [0, 4], radius: 3.5, blendRadius: 6, y: 0 }] };

      const rooms = [
        { id: 'r_courtyard', name: '荒废石砌庭院', floorId: '1F', status: 'planned', spaceType: 'outdoor', roofCoverage: 'open', wallHeight: 0, edgeOverrides: [{ edgeIndex: 0, type: 'low_wall', height: 1.2 }, { edgeIndex: 2, type: 'low_wall', height: 1.2 }], points: [[0, -2], [16, -2], [16, 12], [0, 12]], beat: '室外庭院遭遇与视线聚焦正殿大门', color: '#cfc4ae' },
        { id: 'r_sanctum', name: '穹顶圣殿正厅', floorId: '1F', status: 'planned', spaceType: 'indoor', roofCoverage: 'covered', wallHeight: 6.4, ceilingHeight: 6.0, points: [[16, -4], [32, -4], [32, 14], [16, 14]], beat: '室内有顶圣殿（斜俯视自动屋顶剖切）与最终决战演出', color: '#dfd3be' },
        { id: 'r_cloister', name: '北侧回廊', floorId: '1F', status: 'planned', spaceType: 'semi_outdoor', roofCoverage: 'covered', wallHeight: 3.4, ceilingHeight: 3.2, edgeOverrides: [{ edgeIndex: 2, type: 'railing', height: 1.05 }], points: [[6, 12], [22, 12], [22, 17], [6, 17]], beat: '可选侧廊与封印开关', color: '#d5ddd0' },
      ];
      const doors = [
        { id: 'd_court_sanctum', name: '圣殿封印大门', floorId: '1F', width: 2.8, initial: 'closed', points: [[16, 3.6], [16, 6.4]] },
        { id: 'd_court_cloister', name: '庭院北廊门', floorId: '1F', width: 2.2, initial: 'open', points: [[9.4, 12], [11.6, 12]] },
        { id: 'd_cloister_sanctum', name: '侧廊密门', floorId: '1F', width: 2.0, initial: 'open', points: [[18.0, 12], [20.0, 12]] },
      ];
      const windows = [
        { id: 'w_sanctum_s1', name: '圣殿南高窗', floorId: '1F', width: 2.2, sillHeight: 1.4, height: 2.4, points: [[21.5, -4], [23.7, -4]] },
        { id: 'w_sanctum_e1', name: '圣殿东玫瑰窗', floorId: '1F', width: 2.6, sillHeight: 1.8, height: 2.6, points: [[32, 3.7], [32, 6.3]] },
      ];
      draft = {
        schemaVersion: 1,
        meta: {
          title: text.slice(0, 32) || '暮色修道院 · 庭院与圣殿剧情关卡',
          subtitle: `种子 ${seed} · 自然坡道 + 庭院遭遇 + 有顶室内圣殿 + 实时过场演出`,
          units: 'm',
          bounds: { minX: -20, maxX: 38, minZ: -10, maxZ: 24 },
          provenance: { kind: 'design', label: 'LevelWorkbench NextGen 2.0', source: 'terrain-first-generator', seed, generatedAt: today },
          player: { radius: 0.35, height: 1.8, walkSpeed: 4.5, sprintSpeed: 6.6, rollDistance: 3.3, rollDuration: 0.28, interactionRange: 2.4 },
          camera: { defaultPlayMode: 'isometric_arpg', isometric: { pitchDeg: 50, yawDeg: 42, distance: 18, projection: 'perspective', fov: 38, followSmooth: 9, occlusionFade: true, roofCutaway: true } },
          combat: { enabled: true, playerMaxHp: 120, attackDamage: 36, attackRange: 3.0, attackArcDeg: 120, attackCooldown: 0.4, dodgeDistance: 3.4, dodgeDuration: 0.28, dodgeCooldown: 0.85, dodgeInvulnSec: 0.24 },
          designIntent: G.normalizeDesignIntent ? G.normalizeDesignIntent({ genre: 'isometric-arpg', secondaryGenres: ['narrative-exploration'], topology: hasBranch ? 'courtyard_loop' : 'courtyard_linear' }, rawBrief) : undefined,
          designNotes: [
            `庭院+室内剧情关卡（种子 ${seed}）：自然山坡接石砌庭院再进有顶圣殿。斜俯视角下圣殿屋顶自动剖切透视，切换到第一人称后恢复完整穹顶与门窗采光。`,
          ],
        },
        floors: [{ id: '1F', name: '1F 庭院与圣殿', elevation: 0, height: 4.0 }],
        rooms,
        terrain: {
          surfaces: [
            { id: 'ts_hill_approach', name: '修道院山坡引道', kind: 'slope', walkable: true, solid: true, layer: 0, borderStyle: 'open', gridStep: 2.0, points: approachPoly, elevationProfile: approachElev, material: { color: '#7a8764' } },
          ],
          splines: [
            { id: 'sp_approach_path', name: '坡道石径', kind: 'road', width: 3.2, points: [[-13, 4 + shiftZ * 0.4, -1.2], [-6, 4.5, -0.5], [0, 5, 0]] },
          ],
        },
        doors,
        windows,
        objects: [
          { id: 'o_roof_sanctum', name: '圣殿屋顶', kind: 'roof', floorId: '1F', solid: true, height: 0.25, baseHeight: 6.0, color: '#7b7369', points: [[16, -4], [32, -4], [32, 14], [16, 14]] },
          { id: 'o_roof_cloister', name: '回廊顶棚', kind: 'roof', floorId: '1F', solid: true, height: 0.2, baseHeight: 3.2, color: '#847e74', points: [[6, 12], [22, 12], [22, 17], [6, 17]] },
          { id: 'o_seal_lever', name: '圣殿封印铭碑', kind: 'interaction', floorId: '1F', solid: true, height: 1.5, baseHeight: 0, color: '#39b8a8', points: [[12.6, 13.8], [14.0, 13.8], [14.0, 15.2], [12.6, 15.2]] },
          { id: 'o_sanctum_zone', name: '圣殿仪式触发区', kind: 'trigger-zone', floorId: '1F', solid: false, height: 0.1, baseHeight: 0, color: '#d89b3c', points: [[18, 0], [30, 0], [30, 10], [18, 10]] },
          { id: 'o_court_pillar_1', name: '庭院残柱（南）', kind: 'column', floorId: '1F', solid: true, height: 3.2, baseHeight: 0, color: '#b5ab98', points: [[7.2, 1.2], [8.8, 1.2], [8.8, 2.8], [7.2, 2.8]] },
          { id: 'o_court_pillar_2', name: '庭院残柱（北）', kind: 'column', floorId: '1F', solid: true, height: 3.2, baseHeight: 0, color: '#b5ab98', points: [[7.2, 7.2], [8.8, 7.2], [8.8, 8.8], [7.2, 8.8]] },
        ],
        enemies: [
          { id: 'e_court_guard_1', name: '庭院堕落卫兵 A', roomId: 'r_courtyard', floorId: '1F', tier: 'normal', branch: 'main', enemyType: 'melee', archetype: 'melee', hp: 80, speed: 3.2, attackDamage: 12, attackRange: 2.1, telegraphSec: 0.65, center: [10.5, 3.0] },
          { id: 'e_court_guard_2', name: '庭院堕落卫兵 B', roomId: 'r_courtyard', floorId: '1F', tier: 'normal', branch: 'main', enemyType: 'ranged', archetype: 'ranged', hp: 70, speed: 2.7, attackDamage: 14, attackRange: 9.0, telegraphSec: 0.85, center: [12.5, 8.0] },
          { id: 'e_inquisitor_boss', name: '圣殿裁决官', roomId: 'r_sanctum', floorId: '1F', tier: 'boss', branch: 'main', enemyType: 'boss', archetype: 'boss', hp: 240, speed: 3.0, attackDamage: 22, attackRange: 3.2, telegraphSec: 1.0, aoeRadius: 3.8, center: [26.5, 5.0] },
        ],
        routes: [
          { id: 'rt_main', name: '修道院主剧情线', kind: 'main', floorId: '1F', points: [[-12, 4, -1.0], [-2, 5, -0.1], [5, 5, 0], [10.5, 14.2, 0], [13.3, 14.5, 0], [13.3, 5, 0], [22, 5, 0], [27, 5, 0]] },
        ],
        stairs: [],
        water: [],
        links: [
          { id: 'lk_seal_gate', name: '解除圣殿封印', from: ['o_seal_lever'], to: [{ id: 'd_court_sanctum', state: 'open' }], triggerType: 'interact', actions: [{ type: 'set_vfx', targetId: 'vfx_sanctum_ritual', active: true }, { type: 'show_message', text: '封印铭碑熄灭，圣殿正门缓缓开启！' }] },
        ],
        events: [
          { id: 'ev_sanctum_cutscene', name: '步入圣殿触发对峙演出', triggerType: 'enter_zone', from: ['o_sanctum_zone'], actions: [{ type: 'play_cutscene', cutsceneId: 'cs_sanctum_confrontation' }] },
        ],
        art: [
          { id: 'art_dead_tree_1', name: '坡道枯木', kind: 'tree', position: [-9, 9.5, -0.8], groundSnap: true, seed: seed + 41, collision: { solid: false }, material: { color: '#4c3d32', accent: '#625645' } },
          { id: 'art_gate_arch', name: '庭院古石拱门', kind: 'arch', position: [0.4, 5.0, 0], rotation: [0, Math.PI * 0.5, 0], groundSnap: true, collision: { solid: false }, material: { color: '#9c9282' } },
          { id: 'art_sanctum_altar', name: '圣殿辉光祭坛', kind: 'altar', position: [29.2, 5.0, 0], groundSnap: true, collision: { solid: true, radius: 1.4, height: 2.2 }, material: { color: '#a89a84', emissive: '#ffbe55', emissiveIntensity: 0.85 }, light: { type: 'point', color: '#ffcc70', intensity: 1.8, distance: 14, flicker: 0.12 }, animation: { type: 'pulse', speed: 1.3, amplitude: 0.18 } },
          { id: 'art_court_brazier_1', name: '庭院火盆（南）', kind: 'brazier', position: [14.5, 1.8, 0], groundSnap: true, collision: { solid: false }, material: { color: '#3f3530', emissive: '#ff7b29', emissiveIntensity: 0.9 }, light: { type: 'point', color: '#ff9447', intensity: 1.4, distance: 10, flicker: 0.28 } },
          { id: 'art_court_brazier_2', name: '庭院火盆（北）', kind: 'brazier', position: [14.5, 8.2, 0], groundSnap: true, collision: { solid: false }, material: { color: '#3f3530', emissive: '#ff7b29', emissiveIntensity: 0.9 }, light: { type: 'point', color: '#ff9447', intensity: 1.4, distance: 10, flicker: 0.28 } },
        ],
        vfx: [
          { id: 'vfx_court_embers', name: '庭院飘落余烬', kind: 'embers', position: [9, 5, 0.5], radius: 9, count: 70, color: '#ffae5c', secondaryColor: '#ffe0a3', size: 0.16, speed: 0.6, opacity: 0.75, loop: true, active: true },
          { id: 'vfx_sanctum_ritual', name: '圣殿金光仪式阵', kind: 'magic_circle', position: [26.5, 5.0, 0.08], radius: 4.5, count: 54, color: '#ffd166', secondaryColor: '#ff7f3f', speed: 1.1, opacity: 0.9, loop: true, active: true },
        ],
        storyNodes: [
          { id: 'sn_approach', step: 1, title: '登坡抵达修道院', kind: 'intro', branch: 'main', description: '沿自然山坡穿过古石拱门，俯瞰暮色庭院的火光与残柱。', position: [-11, 4, -1.0], surfaceId: 'ts_hill_approach', triggerRadius: 4.5, prereqs: [], objectives: [{ type: 'enter_zone' }], review: { status: 'pending', memo: '' } },
          { id: 'sn_courtyard_fight', step: 2, title: '清理庭院守卫', kind: 'combat', branch: 'main', description: '击败庭院中的堕落卫兵，观察封印关闭的圣殿大门与北侧回廊指引。', position: [9.5, 5.0, 0], roomId: 'r_courtyard', triggerRadius: 5.5, prereqs: ['sn_approach'], objectives: [{ type: 'kill_enemies', targetIds: ['e_court_guard_1', 'e_court_guard_2'] }], review: { status: 'pending', memo: '' } },
          { id: 'sn_unseal_gate', step: 3, title: '解除回廊封印铭碑', kind: 'interact', branch: 'main', description: '前往北侧回廊与封印铭碑交互（按 F），开启通往圣殿内部的大门。', position: [13.3, 14.5, 0], roomId: 'r_cloister', triggerRadius: 3.5, prereqs: ['sn_courtyard_fight'], objectives: [{ type: 'activate_trigger', targetId: 'o_seal_lever' }], review: { status: 'pending', memo: '' } },
          { id: 'sn_sanctum_boss', step: 4, title: '圣殿对峙与裁决之战', kind: 'boss', branch: 'main', description: '步入圣殿触发实时过场演出，随后击败圣殿裁决官完成任务。', position: [24.0, 5.0, 0], roomId: 'r_sanctum', triggerRadius: 5.5, prereqs: ['sn_unseal_gate'], cutsceneId: 'cs_sanctum_confrontation', objectives: [{ type: 'kill_enemies', targetIds: ['e_inquisitor_boss'] }], review: { status: 'pending', memo: '' } },
        ],
        cutscenes: [
          {
            id: 'cs_sanctum_confrontation',
            name: '圣殿裁决官对峙',
            duration: 5.4,
            skippable: true,
            once: true,
            returnControl: true,
            tracks: [
              { type: 'camera', keyframes: [{ t: 0, pos: [17.5, 1.5, 3.2], lookAt: [26.5, 5.0, 1.4], fov: 44 }, { t: 2.6, pos: [22.5, 10.2, 4.2], lookAt: [28.5, 5.0, 1.6], fov: 36, ease: 'easeInOut' }, { t: 5.4, pos: [16.5, -2.5, 10.5], lookAt: [24.0, 5.0, 0.8], fov: 38, ease: 'easeOut' }] },
              { type: 'vfx', targetId: 'vfx_sanctum_ritual', t: 0.2, endT: 5.4, action: 'start' },
              { type: 'subtitle', t: 0.3, endT: 2.6, speaker: '圣殿裁决官', text: '“你踏碎了庭院的封印，却不知这束圣火正是枷锁。”' },
              { type: 'subtitle', t: 2.8, endT: 5.2, speaker: '系统提示', text: '战斗开始！注意裁决官的范围重击预警，适时闪避反击。', mood: 'alert' },
              { type: 'signal', t: 2.6, onceOnSkip: true, actions: [{ type: 'set_vfx', targetId: 'vfx_sanctum_ritual', active: true }, { type: 'alert_npc', targetId: 'e_inquisitor_boss' }] },
            ],
          },
        ],
      };
    }

    if (!parseNextGenSpatialProgram(text, seed).wantsCombat) {
      const actors = new Set(draft.enemies.map(e => e.id));
      const keep = action => !actors.has(action.targetId) && action.type !== 'show_message';
      draft.meta.combat = { ...draft.meta.combat, enabled: false };
      draft.enemies = [];
      draft.events = draft.events.filter(e => !e.from.some(id => actors.has(id)))
        .map(e => ({ ...e, actions: e.actions.filter(keep) })).filter(e => e.actions.length);
      for (const cs of draft.cutscenes) {
        cs.tracks = cs.tracks.filter(t => !actors.has(t.targetId) && t.mood !== 'alert');
        for (const track of cs.tracks) if (track.actions) track.actions = track.actions.filter(keep);
      }
      for (const node of draft.storyNodes) {
        if (!['combat', 'boss'].includes(node.kind)) continue;
        node.kind = 'explore';
        node.title = node.cutsceneId ? '调查终点地标' : '探索沿途区域';
        node.description = node.cutsceneId ? '靠近地标，观察附近的交互提示。' : '沿路径探索并寻找下一处地标。';
        node.objectives = [{ type: 'enter_zone' }];
      }
    }
    T.regroundEntitiesOnTerrain(draft);
    G.ensureBoundsCover(draft);
    const validation = V.validate(draft);
    const eventErrors = G.validateTriggerRules ? G.validateTriggerRules(draft) : [];
    return { data: draft, fixes: [], validation, eventErrors, archetype, seed };
  }

  // Compositional spatial-program generator: synthesizes genuinely distinct biomes, topologies, landforms,
  // hybrid architecture, procedural art/VFX, combat, and story beats from the parsed brief (NO single-template fallback!).
  function composeProceduralLevelFromBrief(rawBrief, opts = {}) {
    const { G, V } = getDeps();
    const T = root.WorkbenchTerrain;
    const text = String(rawBrief || '').trim();
    const seed = opts.seed !== undefined ? T.hashSeed(opts.seed) : T.hashSeed(text || 'composed');
    const rng = T.mulberry32(seed);
    const prog = parseNextGenSpatialProgram(text, seed);
    const today = new Date().toISOString().slice(0, 10);
    const r2 = n => Number(Number(n).toFixed(2));

    const BIOME_PALETTES = {
      coastal_cliff: { name: '海崖灯塔残道', ground: '#8c8a72', accent: '#627c7a', water: '#2a6f8a', artCol: '#7b786e', vfxCol: '#b8e8ff', glow: '#5ee8ff', enemies: ['海崖斥候', '潮汐弓手', '灯塔堕落守望'] },
      desert_ruins: { name: '沙海绿洲古城', ground: '#c8a976', accent: '#b38954', water: '#3b9b96', artCol: '#c4a16e', vfxCol: '#ffe194', glow: '#ffbe4f', enemies: ['沙匪掠夺者', '遗迹弩手', '沙暴碑灵'] },
      frozen_castle: { name: '冰封霜牙要塞', ground: '#8ea2b3', accent: '#667a8f', water: '#4c7e9e', artCol: '#697c8f', vfxCol: '#bfe6ff', glow: '#78d4ff', enemies: ['寒霜步兵', '冰矛射手', '霜牙堡主'] },
      volcanic_caldera: { name: '黑曜熔岩山口', ground: '#4a4343', accent: '#693d35', water: '#d94d1a', artCol: '#383232', vfxCol: '#ff7a33', glow: '#ff551a', enemies: ['灰烬狂徒', '焰晶术士', '熔核巨像'] },
      mist_marsh: { name: '沉雾幽沼古道', ground: '#596b56', accent: '#485c51', water: '#3f5e56', artCol: '#4c5749', vfxCol: '#9de0b5', glow: '#6ff0a8', enemies: ['沼泽潜行者', '毒孢猎手', '深沼树魔'] },
      highland_valley: { name: '高地裂谷行道', ground: '#788f5e', accent: '#6e7657', water: '#48849b', artCol: '#6c685c', vfxCol: '#c9f0b8', glow: '#6fe6b5', enemies: ['峡谷游骑', '高地猎手', '古碑守卫'] },
      deep_cavern: { name: '深渊晶矿回廊', ground: '#5d595b', accent: '#4a4654', water: '#2c334a', artCol: '#595369', vfxCol: '#c69bff', glow: '#a96eff', enemies: ['岩穴潜伏者', '晶簇射手', '地心魔像'] },
      frontier_ridge: { name: '荒原高脊古迹', ground: '#858a6b', accent: '#6c725e', water: '#4f7f8e', artCol: '#736d62', vfxCol: '#e8d7a8', glow: '#ffd670', enemies: ['边境游匪', '荒原弓手', '高脊领主'] },
    };
    const pal = BIOME_PALETTES[prog.biome] || BIOME_PALETTES.frontier_ridge;
    const shift = (rng() - 0.5) * 4;

    const surfaces = [];
    const splines = [];
    const rooms = [];
    const doors = [];
    const windows = [];
    const objects = [];
    const enemies = [];
    const routes = [];
    const water = [];
    const links = [];
    const events = [];
    const art = [];
    const vfx = [];
    const storyNodes = [];
    const cutscenes = [];
    const floors = [{ id: '1F', name: '1F 主地貌层', elevation: 0, height: 4.4 }];

    if (prog.biome === 'coastal_cliff') {
      // TERRACED COASTAL CLIFF: south ocean drop-off, stepped rocky headland, tidal chasm bridge, elevated lighthouse promontory
      const cliffPoly = T.noisyPolygon([
        [-10, -4], [22, -6 + shift * 0.3], [26, 12], [18, 22], [-8, 18],
      ], { levels: 2, amplitude: 0.12, seed: seed + 13 });
      const headlandPoly = T.noisyPolygon([
        [34, -4 + shift * 0.2], [62, 0], [60, 22], [36, 20],
      ], { levels: 2, amplitude: 0.13, seed: seed + 29 });
      const bridgeMesh = {
        vertices: [
          [23.5, 1.35, 3.0], [29.5, 1.75, 3.0], [36.5, 1.65, 3.0],
          [23.5, 1.35, 7.6], [29.5, 1.75, 7.6], [36.5, 1.65, 7.6],
        ],
        triangles: [[0, 1, 4], [0, 4, 3], [1, 2, 5], [1, 5, 4]],
      };
      const openNearX = (poly, xMin, xMax, zMin, zMax) => {
        const ov = {};
        for (let i = 0; i < poly.length; i++) {
          const a = poly[i], b = poly[(i + 1) % poly.length];
          const mx = (a[0] + b[0]) * 0.5, mz = (a[1] + b[1]) * 0.5;
          if (mx >= xMin && mx <= xMax && mz >= zMin && mz <= zMax) ov[String(i)] = { kind: 'open' };
        }
        return ov;
      };
      surfaces.push(
        {
          id: 'ts_west_cliff', name: '西侧海崖台地', kind: 'slope', walkable: true, solid: true, layer: 0, borderStyle: 'cliff',
          edgeOverrides: openNearX(cliffPoly, 18, 28, -2, 14), maxSlopeDeg: 38, gridStep: 2.5,
          points: cliffPoly,
          elevationProfile: { baseY: 0.3, slopeX: 0.045, slopeZ: 0.02, originX: -6, originZ: 2, noiseAmp: 0.55, noiseFreq: 0.06, octaves: 3, seed: seed + 5, flatZones: [{ at: [-2, 6], radius: 5, blendRadius: 9, y: 0.3 }, { at: [22, 5.3], radius: 5.5, blendRadius: 9, y: 1.35 }] },
          material: { color: pal.ground },
        },
        {
          id: 'ts_tidal_bridge', name: '跨潮石拱桥', kind: 'bridge', walkable: true, solid: true, layer: 1, borderStyle: 'railing', maxSlopeDeg: 34,
          mesh: bridgeMesh,
          points: [[23.5, 3.0, 1.35], [36.5, 3.0, 1.65], [36.5, 7.6, 1.65], [23.5, 7.6, 1.35]],
          material: { color: pal.accent },
        },
        {
          id: 'ts_east_headland', name: '东岬灯塔高地', kind: 'ground', walkable: true, solid: true, layer: 0, borderStyle: 'cliff',
          edgeOverrides: openNearX(headlandPoly, 32, 40, -2, 14), maxSlopeDeg: 38, gridStep: 2.5,
          points: headlandPoly,
          elevationProfile: { baseY: 1.7, slopeX: 0.05, slopeZ: 0.01, originX: 36, originZ: 6, noiseAmp: 0.65, noiseFreq: 0.06, octaves: 3, seed: seed + 17, flatZones: [{ at: [37, 5.3], radius: 5.5, blendRadius: 9, y: 1.65 }, { at: [52, 10], radius: 6, blendRadius: 10, y: 2.6 }] },
          material: { color: pal.ground },
        }
      );
      splines.push({ id: 'sp_coast_trail', name: '海崖栈道', kind: 'road', width: 3.4, points: [[-2, 6, 0.3], [11, 8, 0.9], [29.5, 5.3, 1.75], [44, 8, 2.1], [52, 10, 2.6]] });
      water.push({ id: 'w_ocean', name: '南侧惊涛海湾', floorId: '1F', elevation: -2.4, color: pal.water, points: [[-18, -18], [72, -18], [72, 2], [-18, 2]] });
      routes.push({ id: 'rt_main', name: '海崖推进线', kind: 'main', floorId: '1F', points: [[-2, 6, 0.3], [12, 8, 0.9], [29.5, 5.3, 1.75], [44, 8, 2.1], [51, 10, 2.6]] });
      objects.push({ id: 'o_beacon_switch', name: '灯塔烽火开关', kind: 'interaction', floorId: '1F', surfaceId: 'ts_east_headland', solid: true, height: 1.5, baseHeight: 0, color: '#39b8a8', points: [[53.5, 9.3], [54.9, 9.3], [54.9, 10.7], [53.5, 10.7]] });
      art.push(
        { id: 'art_lighthouse_spire', name: '古海崖灯塔残柱', kind: 'altar', position: [55, 10, 2.6], groundSnap: true, collision: { solid: true, radius: 1.4, height: 4.5 }, material: { color: pal.artCol, emissive: pal.glow, emissiveIntensity: 0.7 }, components: [{ shape: 'cylinder', radius: 1.5, height: 4.2, offset: [0, 2.1, 0] }, { shape: 'glow_core', radius: 0.7, offset: [0, 4.6, 0] }], light: { type: 'point', color: pal.glow, intensity: 1.8, distance: 16, flicker: 0.12 } },
        { id: 'art_cliff_rocks', name: '海崖风化岩群', kind: 'scatter', position: [8, 12, 1.0], count: 14, radius: 16, avoidRouteDist: 3.0, seed: seed + 41, collision: { solid: false }, material: { color: '#6b6a64' } }
      );
      vfx.push(
        { id: 'vfx_sea_spray', name: '海风雾霭', kind: 'fog_patch', position: [29, 4, 0.8], radius: 16, count: 40, color: pal.vfxCol, size: 2.0, speed: 0.35, opacity: 0.28, loop: true, active: true },
        { id: 'vfx_beacon_ring', name: '灯塔共鸣光环', kind: 'magic_circle', position: [55, 10, 2.75], radius: 3.8, count: 40, color: pal.glow, speed: 1.1, opacity: 0.85, loop: true, active: false }
      );
      if (prog.wantsCombat) {
        enemies.push(
          { id: 'e_coast_1', name: `${pal.enemies[0]} A`, surfaceId: 'ts_west_cliff', floorId: '1F', tier: 'normal', branch: 'main', enemyType: 'swarmer', archetype: 'swarmer', hp: 65, speed: 3.8, attackDamage: 10, attackRange: 1.9, center: [12, 10] },
          { id: 'e_coast_2', name: `${pal.enemies[1]}`, surfaceId: 'ts_east_headland', floorId: '1F', tier: 'normal', branch: 'main', enemyType: 'ranged', archetype: 'ranged', hp: 75, speed: 2.8, attackDamage: 14, attackRange: 9.0, center: [44, 12] },
          { id: 'e_coast_boss', name: `${pal.enemies[2]}`, surfaceId: 'ts_east_headland', floorId: '1F', tier: 'boss', branch: 'main', enemyType: 'boss', archetype: 'boss', hp: 210, speed: 3.0, attackDamage: 20, attackRange: 3.0, aoeRadius: 3.4, center: [49.5, 9.5] }
        );
      }
      storyNodes.push(
        { id: 'sn_cliff_start', step: 1, title: '踏上海崖台地', kind: 'intro', branch: 'main', description: '沿南侧绝壁远眺灯塔高地与跨潮石桥。', position: [-2, 6, 0.3], surfaceId: 'ts_west_cliff', triggerRadius: 4.5, prereqs: [], review: { status: 'pending', memo: '' } },
        { id: 'sn_tidal_cross', step: 2, title: '强渡跨潮石桥', kind: 'explore', branch: 'main', description: '横跨海浪裂谷石桥进入东岬高地。', position: [29.5, 5.3, 1.75], surfaceId: 'ts_tidal_bridge', triggerRadius: 4.5, prereqs: ['sn_cliff_start'], review: { status: 'pending', memo: '' } },
        { id: 'sn_beacon_finale', step: 3, title: '点亮东岬古灯塔', kind: 'boss', branch: 'main', description: '击败灯塔守望并点燃烽火装置。', position: [51, 10, 2.6], surfaceId: 'ts_east_headland', triggerRadius: 5.5, prereqs: ['sn_tidal_cross'], cutsceneId: 'cs_composed_climax', review: { status: 'pending', memo: '' } }
      );
      cutscenes.push({
        id: 'cs_composed_climax', name: '古灯塔烽火重燃', duration: 4.5, skippable: true, once: true, returnControl: true,
        tracks: [
          { type: 'camera', keyframes: [{ t: 0, pos: [43, 3, 7.5], lookAt: [55, 10, 4.5], fov: 44 }, { t: 4.5, pos: [46, 17, 10], lookAt: [55, 10, 4.2], fov: 38, ease: 'easeInOut' }] },
          { type: 'vfx', targetId: 'vfx_beacon_ring', t: 0.4, endT: 4.5, action: 'start' },
          { type: 'subtitle', t: 0.4, endT: 4.2, speaker: '灯塔回响', text: '潮汐迷雾散去，东岬古灯塔重新照亮了海岸航道。' },
        ],
      });
      events.push({ id: 'ev_beacon_act', name: '点燃灯塔触发演出', triggerType: 'interact', from: ['o_beacon_switch'], actions: [{ type: 'set_vfx', targetId: 'vfx_beacon_ring', active: true }, { type: 'play_cutscene', cutsceneId: 'cs_composed_climax' }] });
    } else if (prog.biome === 'desert_ruins') {
      // RADIAL OASIS & DESERT RUINED CITY: undulating sand dunes -> central ruined sandstone bazaar hub -> flanking ruined alleys + buried vault room
      const dunePoly = T.noisyPolygon([
        [-16, -14], [48, -16 + shift * 0.3], [52, 24], [18, 28], [-14, 22],
      ], { levels: 2, amplitude: 0.14, seed: seed + 31 });
      surfaces.push({
        id: 'ts_desert_dunes', name: '沙海起伏遗迹地表', kind: 'ground', walkable: true, solid: true, layer: 0, borderStyle: 'cliff', maxSlopeDeg: 38, gridStep: 2.5,
        points: dunePoly,
        elevationProfile: { baseY: 0.2, slopeX: 0.015, slopeZ: 0.01, originX: 0, originZ: 0, noiseAmp: 0.8, noiseFreq: 0.055, octaves: 3, seed: seed + 19, flatZones: [{ at: [-8, 4], radius: 5, blendRadius: 9, y: 0.4 }, { at: [14, 4], radius: 11, blendRadius: 15, y: 0 }, { at: [36, 4], radius: 9, blendRadius: 13, y: 0 }] },
        material: { color: pal.ground },
      });
      splines.push({ id: 'sp_caravan_road', name: '商队沙道', kind: 'road', width: 3.8, points: [[-8, 4, 0.4], [4, 4, 0], [14, 1.5, 0], [26, 4, 0], [36, 4, 0]] });
      // Ruined sandstone vault room embedded into east plaza (hybrid terrain + architecture)
      rooms.push({
        id: 'r_oasis_vault', name: '砂岩古城密殿', floorId: '1F', status: 'planned', spaceType: 'indoor', roofCoverage: 'covered', wallHeight: 4.2, ceilingHeight: 4.0,
        color: '#d9c095', points: [[30, -3], [44, -3], [44, 11], [30, 11]],
      });
      doors.push({ id: 'd_vault_gate', name: '古城石门', floorId: '1F', width: 2.8, height: 3.0, initial: 'open', points: [[30, 2.6], [30, 5.4]] });
      // Freestanding ruined sandstone walls on terrain forming radial alleys & sightline cover!
      objects.push(
        { id: 'o_ruin_wall_n', name: '北侧断壁', kind: 'wall', floorId: '1F', surfaceId: 'ts_desert_dunes', solid: true, height: 2.8, baseHeight: 0, wallType: 'wall', color: pal.artCol, points: [[10, 9.5], [19, 9.5], [19, 10.3], [10, 10.3]] },
        { id: 'o_ruin_wall_s', name: '南侧残垣', kind: 'wall', floorId: '1F', surfaceId: 'ts_desert_dunes', solid: true, height: 2.8, baseHeight: 0, wallType: 'wall', color: pal.artCol, points: [[10, -2.3], [19, -2.3], [19, -1.5], [10, -1.5]] },
        { id: 'o_vault_roof', name: '砂岩密殿屋顶', kind: 'roof', floorId: '1F', solid: false, walkable: false, baseHeight: 4.0, height: 0.4, color: '#9e825a', points: [[30, -3], [44, -3], [44, 11], [30, 11]] },
        { id: 'o_oasis_obelisk_zone', name: '古城密殿触发区', kind: 'trigger-zone', floorId: '1F', solid: false, height: 0.1, baseHeight: 0, points: [[32, 0], [41, 0], [41, 8], [32, 8]] }
      );
      water.push({ id: 'w_oasis_pool', name: '绿洲泉池', floorId: '1F', elevation: -0.35, color: pal.water, points: [[11, 13], [19, 12], [20, 19], [12, 20]] });
      routes.push(
        { id: 'rt_main', name: '沙城中轴主线', kind: 'main', floorId: '1F', points: [[-8, 4, 0.4], [14, 1.5, 0], [26, 4, 0], [37, 4, 0]] },
        { id: 'rt_oasis_flank', name: '北侧绿洲迂回线', kind: 'optional', floorId: '1F', points: [[4, 4, 0], [6, 14, 0.3], [22, 14, 0.2], [27, 4, 0]] }
      );
      art.push(
        { id: 'art_obelisk', name: '太阳神石碑', kind: 'altar', position: [14, 4, 0], groundSnap: true, collision: { solid: true, radius: 1.1, height: 4.0 }, material: { color: pal.artCol, emissive: pal.glow, emissiveIntensity: 0.6 }, components: [{ shape: 'box', size: [1.3, 4.2, 1.3], offset: [0, 2.1, 0] }, { shape: 'crystal_spire', radius: 0.45, height: 1.4, offset: [0, 4.6, 0] }], light: { type: 'point', color: pal.glow, intensity: 1.5, distance: 12 } },
        { id: 'art_dune_ruins', name: '风蚀柱础散布', kind: 'scatter', position: [14, 4, 0], count: 14, radius: 22, avoidRouteDist: 3.4, seed: seed + 53, collision: { solid: false }, material: { color: pal.artCol } }
      );
      vfx.push(
        { id: 'vfx_sand_embers', name: '扬沙金尘', kind: 'embers', position: [14, 4, 1.2], radius: 18, count: 80, color: pal.vfxCol, size: 0.16, speed: 0.65, opacity: 0.72, loop: true, active: true },
        { id: 'vfx_vault_seal', name: '密殿烈日符阵', kind: 'magic_circle', position: [37, 4, 0.08], radius: 4.0, count: 44, color: pal.glow, speed: 1.2, opacity: 0.85, loop: true, active: false }
      );
      if (prog.wantsCombat) {
        enemies.push(
          { id: 'e_des_1', name: `${pal.enemies[0]} A`, surfaceId: 'ts_desert_dunes', floorId: '1F', tier: 'normal', branch: 'main', enemyType: 'swarmer', archetype: 'swarmer', hp: 65, speed: 4.0, attackDamage: 10, attackRange: 1.9, center: [12, 6.5] },
          { id: 'e_des_2', name: `${pal.enemies[1]}`, surfaceId: 'ts_desert_dunes', floorId: '1F', tier: 'normal', branch: 'main', enemyType: 'ranged', archetype: 'ranged', hp: 75, speed: 2.8, attackDamage: 14, attackRange: 9.0, center: [22, 1.5] },
          { id: 'e_des_boss', name: `${pal.enemies[2]}`, roomId: 'r_oasis_vault', floorId: '1F', tier: 'boss', branch: 'main', enemyType: 'boss', archetype: 'boss', hp: 220, speed: 3.0, attackDamage: 22, attackRange: 3.1, aoeRadius: 3.5, center: [39, 4] }
        );
      }
      storyNodes.push(
        { id: 'sn_dune_entry', step: 1, title: '步入沙海古城', kind: 'intro', branch: 'main', description: '沿商队沙道望见中央太阳石碑与两侧残垣。', position: [-8, 4, 0.4], surfaceId: 'ts_desert_dunes', triggerRadius: 4.5, prereqs: [], review: { status: 'pending', memo: '' } },
        { id: 'sn_plaza_hub', step: 2, title: '穿越石碑广场', kind: 'combat', branch: 'main', description: '可正面迎敌或从北侧绿洲迂回绕后。', position: [14, 1.5, 0], surfaceId: 'ts_desert_dunes', triggerRadius: 6.0, prereqs: ['sn_dune_entry'], review: { status: 'pending', memo: '' } },
        { id: 'sn_vault_boss', step: 3, title: '深入砂岩密殿', kind: 'boss', branch: 'main', description: '踏入有顶密殿触发烈日符阵演出并击败沙暴碑灵。', position: [37, 4, 0], roomId: 'r_oasis_vault', triggerRadius: 5.5, prereqs: ['sn_plaza_hub'], cutsceneId: 'cs_composed_climax', review: { status: 'pending', memo: '' } }
      );
      cutscenes.push({
        id: 'cs_composed_climax', name: '砂岩密殿烈日苏醒', duration: 4.6, skippable: true, once: true, returnControl: true,
        tracks: [
          { type: 'camera', keyframes: [{ t: 0, pos: [31, 4, 4.5], lookAt: [39, 4, 1.8], fov: 44 }, { t: 4.6, pos: [34, 9, 5.5], lookAt: [38, 4, 1.6], fov: 38, ease: 'easeInOut' }] },
          { type: 'vfx', targetId: 'vfx_vault_seal', t: 0.3, endT: 4.6, action: 'start' },
          { type: 'subtitle', t: 0.3, endT: 4.2, speaker: '碑灵低语', text: '“沙海埋葬了王朝，但烈日契约仍在此殿回响。”' },
        ],
      });
      events.push({ id: 'ev_vault_cs', name: '进入砂岩密殿触发演出', triggerType: 'enter_zone', from: ['o_oasis_obelisk_zone'], actions: [{ type: 'set_vfx', targetId: 'vfx_vault_seal', active: true }, { type: 'play_cutscene', cutsceneId: 'cs_composed_climax' }] });
    } else if (prog.biome === 'frozen_castle') {
      // MULTI-TIER FROZEN CASTLE / FORTRESS: glacial approach valley -> ice bridge over chasm -> fortified outer bailey (wall + gatehouse) -> elevated inner keep hall!
      floors.push({ id: '2F', name: '2F 内堡高台', elevation: 2.0, height: 4.6 });
      const glacierPoly = T.noisyPolygon([[-16, -10], [8, -12], [10, 14], [-14, 12]], { levels: 2, amplitude: 0.12, seed: seed + 7 });
      const iceBridge = {
        vertices: [[7.0, 0.2, -1.6], [14.0, 0.45, -1.6], [21.5, 0.0, -1.6], [7.0, 0.2, 4.4], [14.0, 0.45, 4.4], [21.5, 0.0, 4.4]],
        triangles: [[0, 1, 4], [0, 4, 3], [1, 2, 5], [1, 5, 4]],
      };
      const glacierOv = {};
      for (let i = 0; i < glacierPoly.length; i++) {
        const a = glacierPoly[i], b = glacierPoly[(i + 1) % glacierPoly.length];
        const mx = (a[0] + b[0]) * 0.5, mz = (a[1] + b[1]) * 0.5;
        if (mx >= 5 && mz >= -6 && mz <= 8) glacierOv[String(i)] = { kind: 'open' };
      }
      surfaces.push(
        {
          id: 'ts_glacial_approach', name: '霜牙冰原引道', kind: 'slope', walkable: true, solid: true, layer: 0, borderStyle: 'cliff', edgeOverrides: glacierOv, maxSlopeDeg: 38, gridStep: 2.5,
          points: glacierPoly,
          elevationProfile: { baseY: -0.6, slopeX: 0.035, slopeZ: 0.005, originX: -12, originZ: 1, noiseAmp: 0.45, noiseFreq: 0.06, octaves: 3, seed: seed + 11, flatZones: [{ at: [-10, 1.4], radius: 4.5, blendRadius: 8, y: -0.6 }, { at: [7.5, 1.4], radius: 5.5, blendRadius: 9, y: 0.2 }] },
          material: { color: pal.ground },
        },
        {
          id: 'ts_ice_causeway', name: '冰裂悬桥', kind: 'bridge', walkable: true, solid: true, layer: 1, borderStyle: 'railing', maxSlopeDeg: 32,
          mesh: iceBridge,
          points: [[7.0, -1.6, 0.2], [21.5, -1.6, 0.0], [21.5, 4.4, 0.0], [7.0, 4.4, 0.2]],
          material: { color: '#9cc0d6' },
        },
        {
          id: 'ts_bailey_ramp', name: '内堡石阶坡道', kind: 'slope', walkable: true, solid: true, layer: 0, borderStyle: 'railing',
          edgeOverrides: { '1': { kind: 'open' }, '3': { kind: 'open' } }, maxSlopeDeg: 36,
          points: [[33, -0.5, 0], [41, -0.5, 2.0], [41, 3.5, 2.0], [33, 3.5, 0]],
          material: { color: '#7b8c9e' },
        }
      );
      rooms.push(
        { id: 'r_outer_bailey', name: '冰封外堡校场', floorId: '1F', status: 'planned', spaceType: 'outdoor', roofCoverage: 'open', wallHeight: 2.6, edgeOverrides: [{ edgeIndex: 3, type: 'open' }, { edgeIndex: 1, type: 'open' }], color: '#a8bac9', points: [[20, -8], [34, -8], [34, 11], [20, 11]] },
        { id: 'r_inner_keep', name: '霜牙主堡王座厅', floorId: '2F', status: 'planned', spaceType: 'indoor', roofCoverage: 'covered', wallHeight: 4.6, ceilingHeight: 4.4, color: '#8fa4b8', points: [[40, -6], [56, -6], [56, 9], [40, 9]] }
      );
      doors.push({ id: 'd_keep_gate', name: '王座厅冰铁门', floorId: '2F', width: 2.8, height: 3.2, initial: 'closed', points: [[40, 0.1], [40, 2.9]] });
      objects.push(
        { id: 'o_bailey_winch', name: '校场吊闸绞盘', kind: 'interaction', floorId: '1F', solid: true, height: 1.4, baseHeight: 0, color: '#5ce0ff', points: [[26.5, 7.0], [27.9, 7.0], [27.9, 8.4], [26.5, 8.4]] },
        { id: 'o_keep_roof', name: '主堡穹顶', kind: 'roof', floorId: '2F', solid: false, walkable: false, baseHeight: 4.4, height: 0.45, color: '#53687d', points: [[40, -6], [56, -6], [56, 9], [40, 9]] },
        { id: 'o_keep_zone', name: '王座厅演出触发区', kind: 'trigger-zone', floorId: '2F', solid: false, height: 0.1, baseHeight: 0, points: [[42, -3], [53, -3], [53, 6], [42, 6]] }
      );
      links.push({ id: 'lk_keep_winch', name: '开启主堡冰铁门', from: ['o_bailey_winch'], to: [{ id: 'd_keep_gate', state: 'open' }], triggerType: 'interact', actions: [{ type: 'show_message', text: '外堡绞盘转动，上方王座厅冰铁门已开启！' }] });
      water.push({ id: 'w_frozen_chasm', name: '冰裂深涧', floorId: '1F', elevation: -3.2, color: pal.water, points: [[8, -14], [21, -14], [21, 16], [8, 16]] });
      splines.push({ id: 'sp_castle_road', name: '冰堡御道', kind: 'road', width: 3.4, points: [[-10, 1.4, -0.6], [14, 1.4, 0.45], [27, 1.4, 0], [37, 1.5, 1.0], [48, 1.5, 2.0]] });
      routes.push({ id: 'rt_main', name: '攻克霜牙堡主线', kind: 'main', floorId: '1F', points: [[-10, 1.4, -0.6], [14, 1.4, 0.45], [27, 1.4, 0], [37, 1.5, 1.0], [48, 1.5, 2.0]] });
      art.push(
        { id: 'art_frost_throne', name: '冰封王座晶柱', kind: 'crystal', position: [52, 1.5, 2.0], groundSnap: true, collision: { solid: true, radius: 1.3, height: 3.6 }, material: { color: '#9cd8ff', emissive: pal.glow, emissiveIntensity: 0.75 }, light: { type: 'point', color: pal.glow, intensity: 1.6, distance: 14 } },
        { id: 'art_ice_spires', name: '冰川尖岩散布', kind: 'scatter', position: [-4, 1, -0.2], count: 12, radius: 14, avoidRouteDist: 3.2, seed: seed + 61, collision: { solid: false }, material: { color: '#7a95ad' } }
      );
      vfx.push(
        { id: 'vfx_snowfall', name: '风雪微粒', kind: 'embers', position: [22, 1, 2.5], radius: 22, count: 95, color: '#e6f6ff', size: 0.17, speed: 0.7, opacity: 0.75, loop: true, active: true },
        { id: 'vfx_frost_aura', name: '王座寒霜符阵', kind: 'magic_circle', position: [49, 1.5, 2.08], radius: 4.2, count: 44, color: pal.glow, speed: 1.0, opacity: 0.85, loop: true, active: false }
      );
      if (prog.wantsCombat) {
        enemies.push(
          { id: 'e_ice_1', name: `${pal.enemies[0]} A`, roomId: 'r_outer_bailey', floorId: '1F', tier: 'normal', branch: 'main', enemyType: 'melee', archetype: 'melee', hp: 75, speed: 3.4, attackDamage: 12, attackRange: 2.0, center: [25, -2] },
          { id: 'e_ice_2', name: `${pal.enemies[1]}`, roomId: 'r_outer_bailey', floorId: '1F', tier: 'normal', branch: 'main', enemyType: 'ranged', archetype: 'ranged', hp: 70, speed: 2.8, attackDamage: 14, attackRange: 9.0, center: [31, 6] },
          { id: 'e_ice_boss', name: `${pal.enemies[2]}`, roomId: 'r_inner_keep', floorId: '2F', tier: 'boss', branch: 'main', enemyType: 'boss', archetype: 'boss', hp: 240, speed: 3.0, attackDamage: 24, attackRange: 3.2, aoeRadius: 3.8, center: [50, 1.5] }
        );
      }
      storyNodes.push(
        { id: 'sn_ice_entry', step: 1, title: '穿越霜牙冰原', kind: 'intro', branch: 'main', description: '沿冰原引道跨越冰裂悬桥逼近外堡。', position: [-10, 1.4, -0.6], surfaceId: 'ts_glacial_approach', triggerRadius: 4.5, prereqs: [], review: { status: 'pending', memo: '' } },
        { id: 'sn_bailey_winch', step: 2, title: '拉动外堡吊闸绞盘', kind: 'interact', branch: 'main', description: '清理校场守军并与北侧绞盘交互，开启上方王座厅冰铁门。', position: [27, 5.5, 0], roomId: 'r_outer_bailey', triggerRadius: 5.5, prereqs: ['sn_ice_entry'], review: { status: 'pending', memo: '' } },
        { id: 'sn_keep_boss', step: 3, title: '登阶决战霜牙堡主', kind: 'boss', branch: 'main', description: '沿石阶登上 2F 王座厅触发演出并击败霜牙堡主。', position: [48, 1.5, 2.0], roomId: 'r_inner_keep', triggerRadius: 5.5, prereqs: ['sn_bailey_winch'], cutsceneId: 'cs_composed_climax', review: { status: 'pending', memo: '' } }
      );
      cutscenes.push({
        id: 'cs_composed_climax', name: '霜牙王座寒冰苏醒', duration: 4.8, skippable: true, once: true, returnControl: true,
        tracks: [
          { type: 'camera', keyframes: [{ t: 0, pos: [41, 1.5, 6.2], lookAt: [51, 1.5, 3.8], fov: 44 }, { t: 4.8, pos: [44, 7, 7.2], lookAt: [50, 1.5, 3.6], fov: 38, ease: 'easeInOut' }] },
          { type: 'vfx', targetId: 'vfx_frost_aura', t: 0.4, endT: 4.8, action: 'start' },
          { type: 'subtitle', t: 0.4, endT: 4.4, speaker: '霜牙堡主', text: '“跨越冰裂悬桥的人很多，但无人能走出这片永冻王座。”' },
        ],
      });
      events.push({ id: 'ev_keep_cs', name: '踏入王座厅触发演出', triggerType: 'enter_zone', from: ['o_keep_zone'], actions: [{ type: 'set_vfx', targetId: 'vfx_frost_aura', active: true }, { type: 'play_cutscene', cutsceneId: 'cs_composed_climax' }] });
    } else {
      // GENERAL COMPOSITIONAL FRONTIER (volcanic caldera, mist marsh, highland valley, deep cavern, or custom biome!)
      const hull = T.noisyPolygon([[-12, -14], [48, -12 + shift * 0.3], [52, 22], [18, 26], [-10, 18]], { levels: 2, amplitude: 0.15, seed: seed + 43 });
      surfaces.push({
        id: 'ts_main_landform', name: `${pal.name}主地貌`, kind: prog.biome === 'deep_cavern' ? 'cave_floor' : 'ground', walkable: true, solid: true, layer: 0,
        borderStyle: prog.biome === 'deep_cavern' ? 'cave_wall' : 'cliff', maxSlopeDeg: 40, gridStep: 2.5,
        points: hull,
        elevationProfile: { baseY: 0.2, slopeX: 0.04, slopeZ: 0.015, originX: -6, originZ: 2, noiseAmp: 0.9, noiseFreq: 0.055, octaves: 3, seed: seed + 23, flatZones: [{ at: [-4, 4], radius: 5, blendRadius: 9, y: 0.2 }, { at: [20, 8], radius: 7, blendRadius: 11, y: 1.2 }, { at: [40, 12], radius: 7, blendRadius: 11, y: 2.2 }] },
        material: { color: pal.ground },
      });
      splines.push({ id: 'sp_main_path', name: '探索主道', kind: 'road', width: 3.6, points: [[-4, 4, 0.2], [10, 6, 0.7], [20, 8, 1.2], [32, 10, 1.7], [40, 12, 2.2]] });
      routes.push({ id: 'rt_main', name: `${pal.name}主线`, kind: 'main', floorId: '1F', points: [[-4, 4, 0.2], [20, 8, 1.2], [38, 12, 2.2]] });
      art.push(
        { id: 'art_landmark', name: `${pal.name}核心地标`, kind: 'altar', position: [42, 12, 2.2], groundSnap: true, collision: { solid: true, radius: 1.3, height: 3.2 }, material: { color: pal.artCol, emissive: pal.glow, emissiveIntensity: 0.65 }, light: { type: 'point', color: pal.glow, intensity: 1.5, distance: 13 } },
        { id: 'art_env_scatter', name: '地貌散布物件', kind: 'scatter', position: [18, 6, 1.0], count: 16, radius: 22, avoidRouteDist: 3.2, seed: seed + 79, collision: { solid: false }, material: { color: pal.artCol } }
      );
      vfx.push({ id: 'vfx_env_atm', name: '环境氛围粒子', kind: 'embers', position: [20, 8, 1.8], radius: 18, count: 80, color: pal.vfxCol, size: 0.18, speed: 0.55, opacity: 0.72, loop: true, active: true });
      if (prog.wantsCombat) {
        enemies.push(
          { id: 'e_gen_1', name: `${pal.enemies[0]}`, surfaceId: 'ts_main_landform', floorId: '1F', tier: 'normal', branch: 'main', enemyType: 'swarmer', archetype: 'swarmer', hp: 65, speed: 3.9, attackDamage: 10, attackRange: 1.9, center: [18, 10] },
          { id: 'e_gen_2', name: `${pal.enemies[1]}`, surfaceId: 'ts_main_landform', floorId: '1F', tier: 'normal', branch: 'main', enemyType: 'ranged', archetype: 'ranged', hp: 75, speed: 2.8, attackDamage: 14, attackRange: 9.0, center: [24, 6] },
          { id: 'e_gen_boss', name: `${pal.enemies[2]}`, surfaceId: 'ts_main_landform', floorId: '1F', tier: 'boss', branch: 'main', enemyType: 'boss', archetype: 'boss', hp: 210, speed: 3.0, attackDamage: 20, attackRange: 3.1, aoeRadius: 3.4, center: [38, 13.5] }
        );
      }
      storyNodes.push(
        { id: 'sn_gen_1', step: 1, title: `踏入${pal.name}`, kind: 'intro', branch: 'main', description: '沿自然地势观察远景地标与前行路径。', position: [-4, 4, 0.2], surfaceId: 'ts_main_landform', triggerRadius: 4.5, prereqs: [], review: { status: 'pending', memo: '' } },
        { id: 'sn_gen_2', step: 2, title: '中段遭遇区', kind: 'combat', branch: 'main', description: '应对近远搭配敌群。', position: [20, 8, 1.2], surfaceId: 'ts_main_landform', triggerRadius: 6.0, prereqs: ['sn_gen_1'], review: { status: 'pending', memo: '' } },
        { id: 'sn_gen_3', step: 3, title: '抵达核心地标', kind: 'boss', branch: 'main', description: '抵达高处地标完成最终决战。', position: [38, 12, 2.2], surfaceId: 'ts_main_landform', triggerRadius: 5.5, prereqs: ['sn_gen_2'], review: { status: 'pending', memo: '' } }
      );
    }

    if (prog.isLinear) {
      for (let i = routes.length - 1; i >= 0; i--) if (routes[i].kind !== 'main') routes.splice(i, 1);
      for (const node of storyNodes) node.linearLock = true;
    }
    const draft = {
      schemaVersion: 1,
      meta: {
        title: text.slice(0, 34) || `${pal.name} · 组合式三维原型`,
        subtitle: `种子 ${seed} · ${prog.biome} / ${prog.topology}`,
        units: 'm',
        bounds: { minX: -20, maxX: 70, minZ: -20, maxZ: 34 },
        provenance: {
          kind: 'design',
          label: 'LevelWorkbench Compositional 2.0',
          source: 'spatial-program-composer',
          biome: prog.biome,
          topology: prog.topology,
          seed,
          generatedAt: today,
          ...(prog.offlineLimitations.length ? { partialOfflineDraft: true, offlineLimitations: prog.offlineLimitations } : {}),
        },
        player: { radius: 0.35, height: 1.8, walkSpeed: 4.6, sprintSpeed: 6.8, rollDistance: 3.4, rollDuration: 0.28, interactionRange: 2.4 },
        camera: { defaultPlayMode: prog.defaultCam, isometric: { pitchDeg: 52, yawDeg: 42, distance: 19, projection: 'perspective', fov: 38, followSmooth: 9, occlusionFade: true, roofCutaway: true } },
        combat: { enabled: prog.wantsCombat, playerMaxHp: 120, attackDamage: 36, attackRange: 3.0, attackArcDeg: 120, attackCooldown: 0.4, dodgeDistance: 3.5, dodgeDuration: 0.28, dodgeCooldown: 0.85, dodgeInvulnSec: 0.24 },
        designIntent: G.normalizeDesignIntent ? G.normalizeDesignIntent({ genre: prog.defaultCam === 'isometric_arpg' ? 'isometric-arpg' : 'narrative-exploration', topology: prog.topology }, text) : undefined,
        designNotes: [
          `按需求解析空间纲领：地貌 ${prog.biome} · 拓扑 ${prog.topology} · 种子 ${seed}。`,
          ...(prog.offlineLimitations.length ? prog.offlineLimitations.map(x => `⚠ 离线生成边界提示：${x}`) : []),
        ],
      },
      floors, rooms, terrain: { surfaces, splines }, doors, windows, objects, enemies, routes, stairs: [], water, links, events, art, vfx, storyNodes, cutscenes,
    };

    T.regroundEntitiesOnTerrain(draft);
    G.ensureBoundsCover(draft);
    const validation = V.validate(draft);
    const eventErrors = G.validateTriggerRules ? G.validateTriggerRules(draft) : [];
    return {
      data: draft,
      fixes: [],
      validation,
      eventErrors,
      archetype: `composed:${prog.biome}:${prog.topology}`,
      spatialProgram: prog,
      offlineLimitations: prog.offlineLimitations,
      seed,
    };
  }

    // Offline generator <-> pacing bridge: turns brief-requested gameplay mechanics (QTE, barrage/meteor dodging,
  // parkour jumps, pursuit, special/custom mechanic profiles) into REAL playable entities/events/storyNodes that
  // carry the exact same `mechanics` / `pacingPressure` metadata consumed by ViewerPacing and the 3D runtime.
  // Safety gate: if injected content adds schema errors, event errors or hard warnings, roll back and record honestly.
  function applyRequestedMechanicsToDraft(built, rawBrief, opts = {}) {
    if (!built || !built.data) return built;
    const { G, V, P } = getDeps();
    const T = root.WorkbenchTerrain;
    const data = built.data;
    const parsed = P?.parseMechanicBrief ? P.parseMechanicBrief(rawBrief) : { types: [] };
    const reqTypes = Array.isArray(opts.mechanics) && opts.mechanics.length ? opts.mechanics.map(String) : parsed.types;
    if (!reqTypes.length) return built;

    const profiles = P?.resolveMechanicProfiles ? P.resolveMechanicProfiles(data) : {};
    // Prefer gameplay-flow ordering along progression: traversal -> set-piece QTE -> barrage -> special -> chase near climax
    const flowOrder = ['parkour', 'qte', 'barrage', 'stealth', 'special', 'pursuit'];
    const orderRank = t => { const i = flowOrder.indexOf(t); return i < 0 ? flowOrder.indexOf('special') : i; };
    const uniqueTypes = [...new Set(reqTypes)].sort((a, b) => orderRank(a) - orderRank(b));

    const mainRoute = (data.routes || []).find(r => r.kind === 'main') || (data.routes || [])[0];
    const routePts = [];
    if (mainRoute && Array.isArray(mainRoute.points) && mainRoute.points.length >= 2) {
      let acc = 0;
      for (let i = 0; i < mainRoute.points.length; i++) {
        const p = mainRoute.points[i];
        const yHint = Number.isFinite(p[2]) ? p[2] : (data.floors?.find(f => f.id === (mainRoute.floorId || data.floors?.[0]?.id))?.elevation || 0);
        if (i > 0) acc += Math.hypot(p[0] - routePts[i - 1].x, p[1] - routePts[i - 1].z);
        routePts.push({ s: acc, x: p[0], z: p[1], y: yHint });
      }
    } else if ((data.rooms || []).length) {
      data.rooms.forEach((r, i) => {
        const xs = (r.points || []).map(p => p[0]), zs = (r.points || []).map(p => p[1]);
        routePts.push({ s: i * 14, x: xs.reduce((a, b) => a + b, 0) / (xs.length || 1), z: zs.reduce((a, b) => a + b, 0) / (zs.length || 1), y: data.floors?.find(f => f.id === r.floorId)?.elevation || 0 });
      });
    }
    if (routePts.length < 2) return built;
    const Lm = routePts[routePts.length - 1].s || 1;
    const posAt = sMeters => {
      const sc = Math.max(0, Math.min(Lm, sMeters));
      for (let i = 1; i < routePts.length; i++) {
        if (routePts[i].s >= sc) {
          const a = routePts[i - 1], b = routePts[i], f = (sc - a.s) / Math.max(1e-6, b.s - a.s);
          const dx = b.x - a.x, dz = b.z - a.z, dl = Math.hypot(dx, dz) || 1;
          return { x: a.x + dx * f, z: a.z + dz * f, y: a.y + (b.y - a.y) * f, nx: -dz / dl, nz: dx / dl };
        }
      }
      const l = routePts[routePts.length - 1];
      return { ...l, nx: 1, nz: 0 };
    };
    const projectS = (x, z) => {
      let best = 0, bd = Infinity;
      for (let i = 0; i < routePts.length - 1; i++) {
        const a = routePts[i], b = routePts[i + 1], dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2));
        const d = Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t));
        if (d < bd) { bd = d; best = a.s + (b.s - a.s) * t; }
      }
      return best;
    };

    const groundInfo = (x, z, hintY) => {
      if (T?.sampleAllLayersAt && data.terrain?.surfaces?.length) {
        try {
          const hits = T.sampleAllLayersAt(data, x, z, {});
          const usable = hits.filter(h => {
            const raw = (data.terrain.surfaces || []).find(s => s.id === h.surfaceId);
            return !raw || (raw.walkable !== false && raw.kind !== 'riverbed');
          });
          if (usable.length) {
            usable.sort((a, b) => Math.abs(a.y - hintY) - Math.abs(b.y - hintY));
            return { y: usable[0].y, surfaceId: usable[0].surfaceId };
          }
        } catch (_) {}
      }
      const rm = (data.rooms || []).find(r => Array.isArray(r.points) && G?.pointInPolygon ? G.pointInPolygon([x, z], r.points) : false);
      const f = data.floors?.find(fl => fl.id === rm?.floorId) || data.floors?.[0];
      return { y: Number.isFinite(f?.elevation) ? f.elevation : hintY, surfaceId: undefined, floorId: rm?.floorId || f?.id, roomId: rm?.id };
    };

    const solidObjects = (data.objects || []).filter(o => o.solid !== false && Array.isArray(o.points));
    const clearOfSolids = (cx, cz, r) => {
      for (const o of solidObjects) {
        const pts = o.points;
        if (G?.pointInPolygon?.([cx, cz], pts)) return false;
        for (let i = 0; i < pts.length; i++) {
          const a = pts[i], b = pts[(i + 1) % pts.length];
          const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
          const t = Math.max(0, Math.min(1, ((cx - a[0]) * dx + (cz - a[1]) * dz) / l2));
          if (Math.hypot(cx - (a[0] + dx * t), cz - (a[1] + dz * t)) < r) return false;
        }
      }
      return true;
    };

    // Pre-mutation baseline snapshot & validation gate
    const snapshot = JSON.stringify(data);
    const baseVal = V.validate(data);
    const baseHardWarn = (baseVal.warnings || []).filter(w => HARD_WARNING_CODES.has(w.code)).map(w => w.code).sort().join('|');
    const baseEvErr = G.validateEvents ? G.validateEvents(data).length : 0;

    const usedIds = new Set(JSON.parse(JSON.stringify([
      ...(data.floors || []), ...(data.rooms || []), ...(data.objects || []), ...(data.enemies || []), ...(data.doors || []),
      ...(data.windows || []), ...(data.routes || []), ...(data.stairs || []), ...(data.water || []), ...(data.links || []),
      ...(data.events || []), ...(data.storyNodes || []), ...(data.cutscenes || []), ...(data.art || []), ...(data.vfx || []),
    ])).map(x => x.id));
    const uid = prefix => { let id = prefix, n = 2; while (usedIds.has(id)) id = `${prefix}_${n++}`; usedIds.add(id); return id; };
    const rect = (cx, cz, w, d) => [[cx - w / 2, cz - d / 2], [cx + w / 2, cz - d / 2], [cx + w / 2, cz + d / 2], [cx - w / 2, cz + d / 2]];
    const firstFloorId = data.floors?.[0]?.id || '1F';

    data.objects = data.objects || []; data.events = data.events || []; data.enemies = data.enemies || [];
    data.storyNodes = data.storyNodes || []; data.vfx = data.vfx || [];

    const minS = Math.min(Lm * 0.2, 16);
    let maxS = Math.min(Lm - 10, Lm * 0.82);
    const bossEnemy = (data.enemies || []).find(e => e.tier === 'boss');
    if (bossEnemy?.center) maxS = Math.max(minS + 12, Math.min(maxS, projectS(bossEnemy.center[0], bossEnemy.center[1]) - 10));
    const slotS = i => uniqueTypes.length === 1 ? (minS + maxS) / 2 : minS + ((maxS - minS) * i) / Math.max(1, uniqueTypes.length - 1);
    const fromIdFor = (gi, x, z) => {
      if (gi.surfaceId) return gi.surfaceId;
      const rm = (data.rooms || []).find(r => Array.isArray(r.points) && G?.pointInPolygon?.([x, z], r.points));
      if (rm) return rm.id;
      return null;
    };

    const applied = [];
    uniqueTypes.forEach((mType, idx) => {
      const s = slotS(idx);
      const rp = posAt(s);
      const gi = groundInfo(rp.x, rp.z, rp.y);
      const floorId = gi.floorId || rp.floorId || mainRoute?.floorId || firstFloorId;
      const surfPart = gi.surfaceId ? { surfaceId: gi.surfaceId } : {};
      const profile = profiles[mType] || {};
      const label = profile.label || mType;
      const fromId = fromIdFor(gi, rp.x, rp.z);

      if (mType === 'qte') {
        // QTE lever interaction beside route (keeps route centerline clear)
        let place = null;
        for (const off of [2.4, -2.4, 3.8, -3.8, 0]) {
          const px = rp.x + rp.nx * off, pz = rp.z + rp.nz * off;
          const gTry = groundInfo(px, pz, gi.y);
          const inRoomOk = gTry.surfaceId || (data.rooms || []).some(r => Array.isArray(r.points) && G?.pointInPolygon?.([px, pz], r.points));
          if (inRoomOk && clearOfSolids(px, pz, 1.1)) { place = { px, pz, gi: gTry }; break; }
        }
        if (!place) place = { px: rp.x + 2.4, pz: rp.z, gi };
        const oid = uid(`obj_qte_${idx}`);
        const qFloor = place.gi.floorId || floorId;
        const qRm = !place.gi.surfaceId && (data.rooms || []).find(r => Array.isArray(r.points) && G?.pointInPolygon?.([place.px, place.pz], r.points));
        data.objects.push({ id: oid, name: 'QTE 限时机关', kind: 'interaction', floorId: qRm?.floorId || qFloor, ...(qRm ? { roomId: qRm.id } : {}), ...(place.gi.surfaceId ? { surfaceId: place.gi.surfaceId } : {}), solid: true, height: 1.3, points: rect(place.px, place.pz, 1.0, 1.0) });
        const evId = uid(`ev_qte_${idx}`), nodeId = uid(`node_qte_${idx}`);
        data.events.push({ id: evId, name: 'QTE 限时反应机关', triggerType: 'interact', from: [oid], triggerConfig: { repeatable: true, holdSec: 0.7, timeLimitSec: 2.8 }, actions: [{ type: 'show_message', text: '限时反应：快速连续互动完成 QTE！' }] });
        data.storyNodes.push({ id: nodeId, title: '限时机关 QTE', kind: 'interact', floorId: qRm?.floorId || qFloor, ...(qRm ? { roomId: qRm.id } : {}), ...(place.gi.surfaceId ? { surfaceId: place.gi.surfaceId } : {}), position: [rp.x, rp.z, gi.y], triggerRadius: 3.2, mechanics: ['qte'], pacingPressure: { durationSec: 10, peak: 8.0 }, objectives: [{ type: 'interact', targetIds: [oid] }], prereqs: [] });
        applied.push({ type: 'qte', label: '限时机关 QTE', anchor: [rp.x, rp.z], eventId: evId, nodeId });
      } else if (mType === 'barrage') {
        const actions = [];
        for (const [k, offM] of [[-7, -0.8], [-3.5, 0.9], [0, -0.7], [3.5, 0.8], [7, 0]].entries()) {
          const sp = posAt(s + offM), gx = sp.x + sp.nx * k, gz = sp.z + sp.nz * k;
          const g2 = groundInfo(gx, gz, gi.y);
          actions.push({ type: 'damage_area', at: [Number(gx.toFixed(2)), Number(gz.toFixed(2)), Number(g2.y.toFixed(2))], radius: 2.5, damage: 20, telegraphSec: 0.95 });
        }
        const evId = uid(`ev_barrage_${idx}`), nodeId = uid(`node_barrage_${idx}`);
        const trigFrom = fromId || oidFallback() || (data.rooms?.[0]?.id || firstFloorId);
        function oidFallback() { return data.objects[0]?.id || null; }
        data.events.push({ id: evId, name: `${label}走廊`, triggerType: 'enter_zone', from: [trigFrom], triggerConfig: { repeatable: true, radius: 1.4 }, actions, mechanics: ['barrage'], pacingPressure: { durationSec: 12, peak: 7.8 } });
        data.storyNodes.push({ id: nodeId, title: `${label}走廊`, kind: 'explore', floorId, ...surfPart, position: [rp.x, rp.z, gi.y], triggerRadius: 4, objectives: [{ type: 'enter_zone' }], prereqs: [] });
        applied.push({ type: 'barrage', label: `${label}走廊`, anchor: [rp.x, rp.z], eventId: evId, nodeId });
      } else if (mType === 'parkour') {
        data.meta.player = { ...(data.meta.player || {}), jump: { ...((data.meta.player || {}).jump || {}), enabled: true, targetHeight: Math.max(0.9, data.meta.player?.jump?.targetHeight || 0.9) } };
        for (let k = 0; k < 4; k++) {
          const sp = posAt(s - 5.4 + k * 3.6), side = 1.8;
          const px = sp.x + sp.nx * side, pz = sp.z + sp.nz * side, g2 = groundInfo(px, pz, gi.y);
          data.objects.push({ id: uid(`obj_jump_${idx}_${k}`), name: `跑酷跳台 ${k + 1}`, kind: 'platform', floorId: g2.floorId || floorId, ...(g2.surfaceId ? { surfaceId: g2.surfaceId } : {}), walkable: true, solid: false, height: 0.5, points: rect(px, pz, 2.2, 2.2) });
        }
        const evId = uid(`ev_parkour_${idx}`), nodeId = uid(`node_parkour_${idx}`);
        const trigFrom = fromId || data.objects[0]?.id || firstFloorId;
        data.events.push({ id: evId, name: '连续跳跃跑酷段', triggerType: 'enter_zone', from: [trigFrom], triggerConfig: { repeatable: false, radius: 2.5 }, actions: [{ type: 'show_message', text: '连续跳跃通过高低跳台！' }] });
        data.storyNodes.push({ id: nodeId, title: '特殊跳跃/跑酷段', kind: 'explore', floorId, ...surfPart, position: [rp.x, rp.z, gi.y], triggerRadius: 4, mechanics: ['parkour'], pacingPressure: { durationSec: 12, peak: 7.0 }, objectives: [{ type: 'enter_zone' }], prereqs: [] });
        applied.push({ type: 'parkour', label: '特殊跳跃/跑酷段', anchor: [rp.x, rp.z], eventId: evId, nodeId });
      } else if (mType === 'pursuit') {
        const eids = [];
        for (let k = 0; k < 3; k++) {
          const sp = posAt(s - 7 - k * 1.6), lat = (k - 1) * 2.0;
          let ex = sp.x + sp.nx * lat, ez = sp.z + sp.nz * lat, eg = groundInfo(ex, ez, gi.y), roomObj = null;
          if (!eg.surfaceId) {
            const roomsList = data.rooms || [];
            roomObj = roomsList.find(r => Array.isArray(r.points) && G?.pointInPolygon?.([ex, ez], r.points)) || null;
            if (!roomObj && roomsList.length) {
              // Find nearest room with an interior point near the target
              let bestR = null, bestD = Infinity, bestPt = null;
              for (const r of roomsList) {
                if (!Array.isArray(r.points) || r.points.length < 3) continue;
                const xs = r.points.map(pt => pt[0]), zs = r.points.map(pt => pt[1]);
                const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
                for (const [ox, oz] of [[0, 0], [1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5], [-2, -2], [2, 2], [2, -2], [-2, 2]]) {
                  const px = cx + ox, pz = cz + oz;
                  if (G?.pointInPolygon?.([px, pz], r.points)) {
                    const d = Math.hypot(px - ex, pz - ez);
                    if (d < bestD) { bestD = d; bestR = r; bestPt = [px, pz]; }
                  }
                }
              }
              roomObj = bestR;
              if (bestPt) { ex = bestPt[0]; ez = bestPt[1]; }
            }
            eg = groundInfo(ex, ez, gi.y);
          }
          const eid = uid(`e_chase_${idx}_${k}`);
          const eFloor = roomObj ? roomObj.floorId : (eg.floorId || floorId);
          const eElev = roomObj ? (data.floors?.find(fl => fl.id === roomObj.floorId)?.elevation ?? eg.y) : eg.y;
          data.enemies.push({ id: eid, name: '追击猎手', center: [Number(ex.toFixed(2)), Number(ez.toFixed(2))], elevation: Number(eElev.toFixed(2)), floorId: eFloor, ...(roomObj ? { roomId: roomObj.id } : {}), ...(eg.surfaceId ? { surfaceId: eg.surfaceId } : {}), tier: 'normal', enemyType: 'melee', archetype: 'swarmer', branch: 'main', hp: 45, speed: 5.0, initialHidden: true });
          eids.push(eid);
        }
        const evId = uid(`ev_pursuit_${idx}`), nodeId = uid(`node_pursuit_${idx}`);
        const trigFrom = fromId || data.objects[0]?.id || firstFloorId;
        data.events.push({ id: evId, name: '追逐逃亡增援', triggerType: 'enter_zone', from: [trigFrom], triggerConfig: { repeatable: false, radius: 1.6 }, actions: [{ type: 'spawn_wave', enemyIds: eids }], mechanics: ['pursuit'], pacingPressure: { durationSec: 14, peak: 8.0 } });
        data.storyNodes.push({ id: nodeId, title: '追逐逃亡', kind: 'explore', floorId, ...surfPart, position: [rp.x, rp.z, gi.y], triggerRadius: 4, objectives: [{ type: 'enter_zone' }], prereqs: [] });
        applied.push({ type: 'pursuit', label: '追逐逃亡', anchor: [rp.x, rp.z], eventId: evId, nodeId });
      } else {
        // 'special' or custom profile key (meta.pacing.mechanicProfiles) -> timed interaction carrier + mechanic tag
        const oid = uid(`obj_special_${idx}`);
        let spPlace = null;
        for (const off of [2.4, -2.4, 3.8, -3.8]) {
          const px = rp.x + rp.nx * off, pz = rp.z + rp.nz * off, gTry = groundInfo(px, pz, gi.y);
          const inRoomOk = gTry.surfaceId || (data.rooms || []).some(r => Array.isArray(r.points) && G?.pointInPolygon?.([px, pz], r.points));
          if (inRoomOk && clearOfSolids(px, pz, 1.1)) { spPlace = { px, pz, gi: gTry }; break; }
        }
        if (!spPlace) spPlace = { px: rp.x, pz: rp.z, gi };
        const spRm = !spPlace.gi.surfaceId && (data.rooms || []).find(r => Array.isArray(r.points) && G?.pointInPolygon?.([spPlace.px, spPlace.pz], r.points));
        data.objects.push({ id: oid, name: `${label}交互核心`, kind: 'interaction', floorId: spRm?.floorId || spPlace.gi.floorId || floorId, ...(spRm ? { roomId: spRm.id } : {}), ...(spPlace.gi.surfaceId ? { surfaceId: spPlace.gi.surfaceId } : {}), solid: true, height: 1.3, points: rect(spPlace.px, spPlace.pz, 1.0, 1.0) });
        const evId = uid(`ev_special_${idx}`), nodeId = uid(`node_special_${idx}`);
        data.events.push({ id: evId, name: `${label}事件`, triggerType: 'interact', from: [oid], triggerConfig: { repeatable: true, holdSec: 0.8 }, actions: [{ type: 'show_message', text: `${label}：特殊操作阶段开始！` }] });
        data.storyNodes.push({ id: nodeId, title: label, kind: 'interact', floorId, ...surfPart, position: [rp.x, rp.z, gi.y], triggerRadius: 3.2, mechanics: [mType], pacingPressure: { durationSec: profile.defaultDurationSec || 12, peak: profile.peak || 7.4 }, objectives: [{ type: 'interact', targetIds: [oid] }], prereqs: [] });
        applied.push({ type: mType, label, anchor: [rp.x, rp.z], eventId: evId, nodeId });
        built.offlineLimitations = [...(built.offlineLimitations || []), `特殊玩法「${label}」已按共享机制档案与限时交互白盒落地并进入压力曲线；其专属小游戏判定/物理规则需在运行时进一步定制。`];
      }
    });

    const afterVal = V.validate(data);
    const afterHardWarn = (afterVal.warnings || []).filter(w => HARD_WARNING_CODES.has(w.code)).map(w => w.code).sort().join('|');
    const afterEvErr = G.validateEvents ? G.validateEvents(data).length : 0;
    if (afterVal.errors.length > baseVal.errors.length || afterEvErr > baseEvErr || afterHardWarn !== baseHardWarn) {
      const clean = JSON.parse(snapshot);
      for (const k of Object.keys(data)) delete data[k];
      Object.assign(data, clean);
      built.offlineLimitations = [...(built.offlineLimitations || []), '离线机制注入因引入新几何/可达性硬告警已自动回滚，未破坏地图硬约束。'];
      built.mechanicsAdded = [];
      return built;
    }

    built.mechanicsAdded = applied;
    return built;
  }


function buildOfflineDraftFromBriefCore(rawBrief, opts = {}) {
    const archetype = detectNextGenArchetype(rawBrief, opts);
    if (archetype === 'composed') return composeProceduralLevelFromBrief(rawBrief, opts);
    if (archetype) return buildNaturalTerrainArchetype(archetype, rawBrief, opts);
    const { G, V } = getDeps();
    const intent = parseBrief(rawBrief);
    const program = spatialProgram(rawBrief);
    const { hallWidth, turn, industrial, civic, covert } = program;
    const east = 8 + hallWidth;
    const rect = (x,z,w,d) => [[x,z],[x+w,z],[x+w,z+d],[x,z+d]];
    const rail = (...edges) => edges.map(edgeIndex => ({ edgeIndex, type: 'railing', height: 1.05 }));
    const today = new Date().toISOString().slice(0, 10);

    const floors = [{ id: '1F', name: '1F 主层', elevation: 0, height: 3.6 }];
    if (intent.floors >= 2) floors.push({ id: '2F', name: '2F 上层回廊', elevation: 3.6, height: 3.6 });
    if (intent.floors >= 3) floors.unshift({ id: 'B1', name: 'B1 地下密库', elevation: -3.6, height: 3.6 });

    // Every room states what the space IS (spaceType) and what is overhead (roofCoverage); roof
    // geometry is added below as objects[].kind="roof". Rect edges: 0 south, 1 east, 2 north, 3 west.
    const twoStorey = intent.floors >= 2;
    const rooms = [
      { id: 'r_entry', name: '入口门厅', floorId: '1F', status: 'planned', spaceType: 'indoor', roofCoverage: 'covered', ceilingHeight: 3.6, size: [8, 8], at: [4, 4], beat: '安全入场与视线引导', color: '#e9dfc7' },
      {
        id: 'r_hall', name: '中枢大厅', floorId: '1F', status: 'planned', spaceType: 'indoor', roofCoverage: 'covered',
        ...(twoStorey ? { wallHeight: 7.2, ceilingHeight: 7.0 } : { ceilingHeight: 3.6 }),
        size: [hallWidth, 10], attach: { to: 'r_entry', side: 'E', align: 'center' }, beat: twoStorey ? '挑空大厅：热身交火与二层俯瞰' : '热身交火与路径分流', color: '#e3d5b7',
      },
      {
        id: 'r_flank', name: '北侧绕行廊', floorId: '1F', status: 'planned', spaceType: 'semi_outdoor', roofCoverage: 'covered', wallHeight: 3.2, ceilingHeight: 3.0,
        edgeOverrides: [{ edgeIndex: 2, type: 'low_wall', height: 1.1 }],
        size: [hallWidth, 6], attach: { to: 'r_hall', side: 'N', align: 'center' }, beat: '有顶棚的外廊：潜行绕后与补给支线', color: '#d7e3d4',
      },
      { id: 'r_rest', name: '整备缓冲廊', floorId: '1F', status: 'planned', spaceType: 'indoor', roofCoverage: 'covered', ceilingHeight: 3.6, points: rect(east, 0, 8, 8), beat: '高潮前喘息整备段', color: '#dce4ea' },
      { id: 'r_climax', name: intent.hasBoss ? '核心决战殿' : '主目标大厅', floorId: '1F', status: 'planned', spaceType: 'indoor', roofCoverage: 'covered', wallHeight: 5, ceilingHeight: 4.8, points: turn ? rect(east+2, 8, 12, 12) : rect(east+8, -2, 12, 12), beat: '高潮战斗区域（高墙大殿，高窗采光）', color: '#ecd6ce' },
    ];
    const [entry, hall, flank, rest, target] = rooms;
    [entry.name, hall.name, rest.name] = [program.sequence[0], program.sequence[1], program.sequence[2]];
    if (industrial && !intent.hasBoss) target.name = program.sequence[3];
    if (intent.hasLoop) {
      const courtX = civic ? -2 : industrial ? 0 : 2;
      rooms.push({ id:'r_court', name: industrial ? '卸货前场' : civic ? '下客庭院' : '侧院',
        floorId:'1F', status:'planned', spaceType:'outdoor', roofCoverage:'open', wallHeight:0,
        edgeOverrides:rail(2,3), points:rect(courtX,8,8-courtX,7), color:'#c7decb',
        beat:'绕开大厅正门，穿院进入有顶侧廊' });
    } else flank.beat = '侧室补给与折返';
    if (intent.hasExtract) {
      rooms.push({
        id: 'r_extract', name: '撤离平台', floorId: '1F', status: 'planned', spaceType: 'outdoor', roofCoverage: 'open', wallHeight: 0,
        edgeOverrides: [{ edgeIndex: 1, type: 'railing', height: 1.05 }],
        size: [8, 8], attach: { to: 'r_climax', side: 'E', align: 'center' }, beat: '露天撤离点，外缘护栏', color: '#d2e4d8',
      });
    }
    if (twoStorey) {
      // 2F overlook gallery along the south edge of the double-height r_hall; its north edge is a
      // railing looking down into the hall (structure, not an open drop).
      rooms.push({
        id: 'r_2f_overlook',
        name: '2F 俯瞰回廊',
        floorId: '2F',
        status: 'planned',
        spaceType: 'indoor',
        roofCoverage: 'covered',
        ceilingHeight: 3.4,
        edgeOverrides: [{ edgeIndex: 2, type: 'railing', height: 1.05 }],
        points: rect(8,-1,hallWidth,4),
        beat: '二层高台俯瞰与捷径视野',
        color: '#dfd8ec',
      });
    }
    if (intent.floors >= 3) {
      rooms.push({
        id: 'r_b1_vault',
        name: 'B1 地下秘库',
        floorId: 'B1',
        status: 'planned',
        spaceType: 'indoor',
        roofCoverage: 'covered',
        ceilingHeight: 3.6,
        points: rect(east, -2, 8, 8),
        beat: '地下隐藏补给与探索回报',
        color: '#d4dce6',
      });
    }

    const doors = [
      { id: 'd_entry_hall', name: '门厅大门', between: ['r_entry', 'r_hall'], width: 2.2, initial: 'open' },
      { id: 'd_hall_flank', name: '北侧入口', between: ['r_hall', 'r_flank'], width: 2.0, initial: 'open', at: 0.25 },
      { id: 'd_hall_rest', name: '整备廊门', between: ['r_hall', 'r_rest'], width: 2.0, initial: intent.hasMechanism ? 'closed' : 'open' },
      { id: 'd_rest_climax', name: '决战殿大门', between: ['r_rest', 'r_climax'], width: 2.4, initial: 'open' },
    ];
    if (intent.hasLoop) {
      doors.push(
        {id:'d_entry_court', name:'前院侧门', between:['r_entry','r_court'], width:1.8, initial:'open'},
        {id:'d_court_flank', name:'外廊入口', between:['r_court','r_flank'], width:1.8, initial:'open'}
      );
      if (twoStorey) {
        rooms.push(
          {id:'r_landing', name:'外梯前坪', floorId:'1F', status:'planned', spaceType:'outdoor', roofCoverage:'partial',
            wallHeight:0, edgeOverrides:rail(0,1,3), points:rect(0,-6,8,6), beat:'外梯换线', color:'#d6dfcf'},
          {id:'r_balcony', name:'悬挑观景阳台', floorId:'2F', status:'planned', spaceType:'outdoor', roofCoverage:'open',
            wallHeight:0, edgeOverrides:rail(0,1,3), points:rect(0,-4,16,3), beat:'进入回廊前可回望入口', color:'#ddd2ba'}
        );
        doors.push(
          {id:'d_entry_land', name:'门厅南门', between:['r_entry','r_landing'], at:.2, width:1.8, initial:'open'},
          {id:'d_balcony', name:'观景门', between:['r_balcony','r_2f_overlook'], at:.2, width:1.8, initial:'open'}
        );
      }
    }
    if (intent.hasExtract) {
      doors.push({ id: 'd_climax_exit', name: '撤离闸门', between: ['r_climax', 'r_extract'], width: 2.4, initial: 'open' });
    }

    const draft = {
      schemaVersion: 1,
      meta: {
        title: intent.title,
        subtitle: `基于需求生成的 ${intent.floors} 层白盒结构`,
        units: 'm',
        provenance: { kind: 'design', label: 'LevelWorkbench Pipeline 1.6.0', source: 'one-sentence-generator', generatedAt: today },
        player: { radius: 0.35, height: 1.8, walkSpeed: 4.2, sprintSpeed: 6.5, rollDistance: 3.0, rollDuration: 0.35, interactionRange: 2.0 },
        designIntent: G.normalizeDesignIntent ? G.normalizeDesignIntent({}, rawBrief) : undefined,
        designNotes: [
          `需求输入：${intent.text || '标准多段节奏白盒关卡'}`,
          program.sequence.join(' → '), ...program.circulation,
          '离线起底白盒结构，可根据实际 Design Intent 与品类名目继续通过 Cindy 共创迭代。',
        ],
      },
      floors,
      rooms,
      doors,
      // Real wall openings (sill + glass + head), placed on exterior edges relative to their room.
      windows: [
        { id: 'w_entry_w', name: '门厅西窗', onEdge: { roomId: 'r_entry', edgeIndex: 3 }, at: .5, width: 1.6, sillHeight: .9, height: 1.3 },
        { id: 'w_rest_s', name: '整备廊南窗', onEdge: { roomId: 'r_rest', edgeIndex: 0 }, at: .5, width: 1.8, sillHeight: .9, height: 1.3 },
        { id: 'w_climax_n1', name: '大殿北高窗 1', onEdge: { roomId: 'r_climax', edgeIndex: 2 }, at: .3, width: 2, sillHeight: 2.4, height: 1.6 },
        { id: 'w_climax_n2', name: '大殿北高窗 2', onEdge: { roomId: 'r_climax', edgeIndex: 2 }, at: .7, width: 2, sillHeight: 2.4, height: 1.6 },
        { id: 'w_climax_s1', name: '大殿南高窗 1', onEdge: { roomId: 'r_climax', edgeIndex: 0 }, at: .3, width: 2, sillHeight: 2.4, height: 1.6 },
        { id: 'w_climax_s2', name: '大殿南高窗 2', onEdge: { roomId: 'r_climax', edgeIndex: 0 }, at: .7, width: 2, sillHeight: 2.4, height: 1.6 },
      ],
      objects: [],
      enemies: [],
      routes: [],
      stairs: [],
      water: [],
      links: [],
    };

    if (turn) draft.windows = draft.windows.filter(w => !w.id.startsWith('w_climax_s'));
    const expanded = G.expandRelativeLayout(draft);
    const rMap = new Map(expanded.rooms.map(r => [r.id, r]));
    const box = id => G.boxOf(rMap.get(id).points);

    // Anchors below use the expanded footprints.
    const bHall = box('r_hall');
    const bFlank = box('r_flank');
    const bRest = box('r_rest');
    const bClimax = box('r_climax');

    // Roof geometry for every covered room (one source of truth: objects[].kind="roof").
    const roofOver = (id, name, roomId, baseHeight) => ({
      id, name, kind: 'roof', floorId: rMap.get(roomId).floorId, solid: true, height: .2, baseHeight, color: '#8f877a',
      points: rMap.get(roomId).points.map(p => [...p]),
    });
    expanded.objects.push(
      roofOver('o_roof_entry', '门厅屋顶', 'r_entry', 3.6),
      roofOver('o_roof_hall', twoStorey ? '挑空大厅屋顶' : '大厅屋顶', 'r_hall', twoStorey ? 7 : 3.6),
      roofOver('o_roof_flank', '外廊顶棚', 'r_flank', 3),
      roofOver('o_roof_rest', '整备廊屋顶', 'r_rest', 3.6),
      roofOver('o_roof_climax', '大殿屋顶', 'r_climax', 4.8),
    );

    // Place covers, loot, interactions, extraction safely away from main route & doorways
    expanded.objects.push(
      { id: 'o_hall_cover_n', name: '大厅北侧掩体', kind: 'cover', floorId: '1F', solid: true, height: 1.3, points: [[bHall.minX + 3.5, bHall.maxZ - 3.2], [bHall.minX + 5.5, bHall.maxZ - 3.2], [bHall.minX + 5.5, bHall.maxZ - 2.2], [bHall.minX + 3.5, bHall.maxZ - 2.2]] },
      { id: 'o_hall_cover_s', name: '大厅南侧掩体', kind: 'cover', floorId: '1F', solid: true, height: 1.3, points: [[bHall.minX + 7.0, bHall.minZ + 1.4], [bHall.minX + 9.0, bHall.minZ + 1.4], [bHall.minX + 9.0, bHall.minZ + 2.4], [bHall.minX + 7.0, bHall.minZ + 2.4]] },
      { id: 'o_flank_loot', name: '支线补给箱', kind: 'loot', floorId: '1F', solid: false, height: 0.7, points: [[bFlank.maxX - 3.0, bFlank.maxZ - 2.2], [bFlank.maxX - 2.0, bFlank.maxZ - 2.2], [bFlank.maxX - 2.0, bFlank.maxZ - 1.2], [bFlank.maxX - 3.0, bFlank.maxZ - 1.2]] },
      { id: 'o_climax_pillar_1', name: '决战北柱', kind: 'column', floorId: '1F', solid: true, height: 3.4, points: [[bClimax.minX + 3.5, bClimax.maxZ - 3.6], [bClimax.minX + 4.7, bClimax.maxZ - 3.6], [bClimax.minX + 4.7, bClimax.maxZ - 2.4], [bClimax.minX + 3.5, bClimax.maxZ - 2.4]] },
      { id: 'o_climax_pillar_2', name: '决战南柱', kind: 'column', floorId: '1F', solid: true, height: 3.4, points: [[bClimax.minX + 3.5, bClimax.minZ + 2.4], [bClimax.minX + 4.7, bClimax.minZ + 2.4], [bClimax.minX + 4.7, bClimax.minZ + 3.6], [bClimax.minX + 3.5, bClimax.minZ + 3.6]] },
      { id: 'o_climax_altar', name: '核心祭坛掩体', kind: 'cover', floorId: '1F', solid: true, height: 1.4, points: [[bClimax.minX + 7.5, bClimax.minZ + 2.2], [bClimax.minX + 9.5, bClimax.minZ + 2.2], [bClimax.minX + 9.5, bClimax.minZ + 3.4], [bClimax.minX + 7.5, bClimax.minZ + 3.4]] },
    );

    if (intent.hasMechanism) {
      expanded.objects.push({
        id: 'o_lever_flank',
        name: '北侧解锁拉杆',
        kind: 'interaction',
        floorId: '1F',
        solid: false,
        height: 1.2,
        points: [[bFlank.minX + 5.2, bFlank.maxZ - 2.2], [bFlank.minX + 6.2, bFlank.maxZ - 2.2], [bFlank.minX + 6.2, bFlank.maxZ - 1.2], [bFlank.minX + 5.2, bFlank.maxZ - 1.2]],
      });
      expanded.links.push({
        id: 'lk_unlock_rest',
        name: '拉杆开启整备廊门',
        trigger: 'activated',
        require: 'all',
        from: ['o_lever_flank'],
        to: [{ id: 'd_hall_rest', state: 'open' }],
      });
    }

    if (intent.hasExtract) {
      const bExt = box('r_extract');
      expanded.objects.push({
        id: 'o_extract_pad',
        name: '撤离信标',
        kind: 'extract',
        floorId: '1F',
        solid: false,
        height: 0.4,
        points: [[bExt.maxX - 3.0, (bExt.minZ + bExt.maxZ) / 2 - 1.0], [bExt.maxX - 1.2, (bExt.minZ + bExt.maxZ) / 2 - 1.0], [bExt.maxX - 1.2, (bExt.minZ + bExt.maxZ) / 2 + 1.0], [bExt.maxX - 3.0, (bExt.minZ + bExt.maxZ) / 2 + 1.0]],
      });
    }

    if (intent.floors >= 2) {
      expanded.stairs.push({
        id: 'st_1f_2f',
        name: '回廊楼梯',
        fromFloorId: '1F',
        toFloorId: '2F',
        bottom: 'W',
        points: [[bHall.minX + 1.2, bHall.minZ + 0.4], [bHall.minX + 5.2, bHall.minZ + 0.4], [bHall.minX + 5.2, bHall.minZ + 2.2], [bHall.minX + 1.2, bHall.minZ + 2.2]],
      });
      expanded.objects.push({
        id: 'o_2f_supply',
        name: '二层侦察补给',
        kind: 'loot',
        floorId: '2F',
        solid: false,
        height: 0.7,
        points: [[17.5, 0.2], [18.7, 0.2], [18.7, 1.4], [17.5, 1.4]],
      });
    }
    if (intent.floors >= 3) {
      expanded.stairs.push({
        id: 'st_1f_b1',
        name: '密库下沉楼梯',
        fromFloorId: 'B1',
        toFloorId: '1F',
        bottom: 'E',
        points: [[bRest.minX + 1.5, bRest.minZ + 0.5], [bRest.minX + 5.5, bRest.minZ + 0.5], [bRest.minX + 5.5, bRest.minZ + 2.3], [bRest.minX + 1.5, bRest.minZ + 2.3]],
      });
      expanded.objects.push({
        id: 'o_b1_relic',
        name: '地下圣遗物',
        kind: 'loot',
        floorId: 'B1',
        solid: false,
        height: 0.8,
        points: rect(east+5.5,1.5,1.3,1.3),
      });
    }

    // Enemies: warmup -> rest -> climax peak (respecting >=2.5m from doors)
    const hallMidZ = (bHall.minZ + bHall.maxZ) / 2;
    const climaxMidZ = (bClimax.minZ + bClimax.maxZ) / 2;
    expanded.enemies.push(
      { id: 'e_hall_scout', name: '大厅巡卫', floorId: '1F', roomId: 'r_hall', enemyType: 'scout', tier: 'normal', branch: 'main', center: [bHall.minX + 6.2, hallMidZ + 1.4] },
      { id: 'e_flank_guard', name: '侧廊哨兵', floorId: '1F', roomId: 'r_flank', enemyType: 'scout', tier: 'normal', branch: 'optional', center: [bFlank.minX + 8.0, (bFlank.minZ + bFlank.maxZ) / 2] },
      { id: 'e_climax_guard', name: '护卫精锐', floorId: '1F', roomId: 'r_climax', enemyType: 'vanguard', tier: 'elite', branch: 'main', center: [bClimax.minX + 6.5, climaxMidZ + 2.2] },
      { id: 'e_climax_boss', name: intent.hasBoss ? '区域首领' : '高阶守卫', floorId: '1F', roomId: 'r_climax', enemyType: intent.hasBoss ? 'boss_warden' : 'vanguard', tier: intent.hasBoss ? 'boss' : 'elite', branch: 'main', center: [bClimax.minX + 8.5, climaxMidZ] },
    );

    // Use the resolved door centres, not guessed wall coordinates. Route height is absolute Y.
    function threshold(id,y=0) {
      const [a,b] = expanded.doors.find(d => d.id === id).points;
      return [(a[0]+b[0])/2,(a[1]+b[1])/2,y];
    }
    const fork = [4,4,0], merge = [east-2,4,0];
    const door = threshold('d_rest_climax');
    const mainPts = [[2.5,4,0],fork,threshold('d_entry_hall'),[14,4,0],merge,threshold('d_hall_rest'),
      ...(turn ? [[door[0],4,0],door,[door[0],climaxMidZ,0]] : [door]),
      [bClimax.minX+6,climaxMidZ,0],[bClimax.maxX-2,climaxMidZ,0]];
    if (intent.hasExtract) mainPts.push(threshold('d_climax_exit'),[box('r_extract').maxX-2.2,climaxMidZ,0]);
    const back = threshold('d_hall_flank');
    const approach = intent.hasLoop ? [fork,threshold('d_entry_court'),[threshold('d_entry_court')[0],12,0],
      threshold('d_court_flank')] : [merge,[back[0],6.5,0],back];
    const stop = [intent.hasMechanism ? 13.7 : east-2.5,13.3,0];
    const flankPts = [...approach,...(intent.hasLoop ? [] : [[back[0],12,0]]),stop,[back[0],12,0],back,[back[0],6.5,0],merge];
    expanded.routes.push(
      {id:'rt_main',name:'主推进路线',kind:'main',floorId:'1F',points:mainPts},
      {id:'rt_flank',name:intent.hasLoop ? '穿院绕行与汇合' : '侧室折返',kind:'optional',floorId:'1F',points:flankPts}
    );
    if (intent.hasMechanism) {
      // The main solution must visit the lever before traversing the locked threshold.
      if (intent.hasLoop) mainPts.splice(2,3,...flankPts.slice(1));
      else mainPts.splice(5,0,...flankPts.slice(1));
    }
    if (covert) {
      expanded.enemies.find(e => e.id === 'e_hall_scout').center = [12,4.8];
      expanded.enemies.find(e => e.id === 'e_flank_guard').center = [11,10.5];
    }
    if (twoStorey) {
      const ascent = [[8.6,.3,0],[9.2,.3,0],[13.2,.3,3.6],[14,.3,3.6]];
      if (intent.hasLoop) {
        expanded.stairs.push({id:'st_facade',name:'外立面楼梯',fromFloorId:'1F',toFloorId:'2F',
          bottom:'W',points:rect(1.5,-3.4,4,1.8)});
      }
      expanded.routes.push({id:'rt_2f_scout',name:intent.hasLoop?'外梯上行与内梯回落':'二层侦察线',kind:'optional',floorId:'1F',
        points:intent.hasLoop ? [fork,threshold('d_entry_land'),[.8,-.8,0],[.8,-2.5,0],[1.5,-2.5,0],[5.5,-2.5,3.6],
          [threshold('d_balcony')[0],-2.5,3.6],threshold('d_balcony',3.6),...ascent.reverse(),[8.6,4,0]]
          : [...ascent,[18,.8,3.6]]});
    }
    if (intent.hasExtract) {
      const bExt = box('r_extract');
      expanded.routes.push({
        id: 'rt_exit',
        name: '撤离路线',
        kind: 'exit',
        floorId: '1F',
        points: [
          [bClimax.maxX - 2.0, climaxMidZ, 0],
          [bExt.maxX - 2.2, (bExt.minZ + bExt.maxZ) / 2, 0],
        ],
      });
    }

    // Ensure bounds tightly cover everything with 4m padding
    const allPts = [];
    for (const r of expanded.rooms) allPts.push(...(r.points || []));
    for (const o of expanded.objects) allPts.push(...(o.points || []));
    for (const st of expanded.stairs) allPts.push(...(st.points || []));
    const bb = G.boxOf(allPts);
    expanded.meta.bounds = {
      minX: Math.floor(bb.minX - 4),
      maxX: Math.ceil(bb.maxX + 4),
      minZ: Math.floor(bb.minZ - 4),
      maxZ: Math.ceil(bb.maxZ + 4),
    };

    const snapped = G.snapAndClearGeometry(expanded);
    const validation = V.validate(snapped.data);
    return { data: snapped.data, validation, fixes: snapped.fixes, intent };
  }


  function buildOfflineDraftFromBrief(rawBrief, opts = {}) {
    const built = buildOfflineDraftFromBriefCore(rawBrief, opts);
    return applyRequestedMechanicsToDraft(built, rawBrief, opts);
  }

  function buildGenerationPrompt(brief, designIntent = null) {
    const { G } = getDeps();
    const intent = G?.normalizeDesignIntent ? G.normalizeDesignIntent(designIntent || {}, brief) : null;
    return [
      'You are a senior level designer generating a valid AI_MAP_SPEC v1 JSON blockout.',
      'Return ONLY a single raw JSON object (no markdown fences, no commentary).',
      '',
      'Spatial planning guidance (adapt, do not copy): ' + JSON.stringify(spatialProgram(brief)),
      'Coordinate system: meters, +X East, +Z North, +Y Up.',
      'STRONGLY RECOMMENDED: use relative room placement so rooms share exact edges without gaps or overlap:',
      '- First room: { "id":"r_entry", "name":"...", "floorId":"1F", "status":"planned", "size":[8,8], "at":[4,4] }',
      '- Adjacent rooms: { "id":"r_hall", "name":"...", "floorId":"1F", "status":"planned", "size":[12,10], "attach":{ "to":"r_entry", "side":"E", "align":"center" } }',
      '- Shared-edge doors: { "id":"d_1", "name":"...", "between":["r_entry","r_hall"], "width":2.2, "initial":"open" }',
      '- Windows (real wall openings, never decorative boxes): { "id":"w_1", "name":"...", "onEdge":{ "roomId":"r_hall", "edgeIndex":2 }, "at":0.5, "width":1.8, "sillHeight":0.9, "height":1.3 } or "between":["r_a","r_b"].',
      '',
      'ARCHITECTURE (every room MUST declare it; decide per space from the theme, never one wall box for all):',
      '- spaceType: "indoor" | "outdoor" | "semi_outdoor" (covered arcade / porch / terrace / railed courtyard). roofCoverage: "open" | "covered" | "partial".',
      '- Roof geometry lives ONLY in objects[] { "kind":"roof", "baseHeight":<ceiling m>, "height":0.2, "solid":true, "points":[...] } or in the slab of an upper-floor room. "covered" rooms need roof/slab over >=60% of the footprint; "partial" needs some; "open" needs none. Optional ceilingHeight states the clear height under it.',
      '- wallHeight = the room default perimeter wall (absent → floor height; 0 → no perimeter wall). Per-edge exceptions: "edgeOverrides":[{ "edgeIndex":2, "type":"railing"|"low_wall"|"wall"|"open", "height":1.05 }] (edge i = points[i]→points[i+1]; rect from size/attach: 0 south, 1 east, 2 north, 3 west).',
      '- Typical choices (adapt, not a template): indoor rooms full walls + roof; grand halls taller walls; balconies / overlooks railing edges; courtyards / atria outdoor + open; underground passages lower ceilings; covered walkways semi_outdoor + low_wall or railing sides; facades use windows[].',
      '',
      'HARD CONSTRAINTS (must satisfy with 0 schema/event errors and 0 deadlocks):',
      '1. schemaVersion: 1; meta: { title, units:"m", provenance:{ kind:"design", label:"Cindy AI", source:"level-workbench", generatedAt:"2026-12-07" }, player:{ radius:0.35, height:1.8, walkSpeed:4.2, rollDistance:3.0, rollDuration:0.35, interactionRange:2.0 }, designIntent:{...}, designNotes:[...] }',
      '2. floors[]: ordered by ascending elevation (e.g. B1:-3.6, 1F:0, 2F:3.6), height > 0.',
      '3. All IDs unique across floors/rooms/objects/enemies/doors/windows/routes/stairs/water/links/events (regex ^[A-Za-z0-9][A-Za-z0-9_.:-]*$).',
      '4. Enemies inside their roomId polygon, tier: normal|elite|boss, branch: main|optional.',
      '5. Exactly 1 main route (kind:"main") with points:[x,z] or [x,z,y], keeping >=0.6m clearance from solid objects.',
      '6. Every initial:"closed" door MUST have a links[] entry opening it from a reachable trigger (no soft-locks).',
      '7. Multi-floor maps MUST include stairs[] with explicit bottom:"N"|"S"|"E"|"W".',
      '8. Optional events[] entries (move_npc/alert_npc/spawn_npc/teleport_player/show_message) must reference existing IDs.',
      '',
      'DESIGN INTENT & HEURISTICS (adapt to genre & creative intent—do NOT apply a one-size-fits-all template):',
      intent ? `Active Design Intent: ${JSON.stringify(intent)}` : 'Shape topology, pacing curve, cover density, and branch payoffs to match the genre and emotional goal in the brief.',
      '',
      '',
      'EMOTIONAL PACING & SPECIAL GAMEPLAY MECHANICS (one shared schema used by runtime AND ViewerPacing curve):',
      '- Curve is TIME-DOMAIN (seconds, intensity 0-10, Booth L4D integration + Schell reference). Never equal-width stage spacing.',
      '- When brief includes QTE / 跑酷跳跃 / 弹雨弹幕陨石 / 追逐逃亡 / 特殊小游戏玩法, actually build playable entities AND tag them with mechanics + optional pacingPressure:',
      '  * QTE: interaction object (kind:"interaction") + event { triggerType:"interact", triggerConfig:{ repeatable:true, holdSec:0.7, timeLimitSec:2.8 }, actions:[{type:"show_message",text:"限时反应..."}] , mechanics:["qte"], pacingPressure:{ durationSec:10, peak:8 } } (and/or storyNode kind:"interact", mechanics:["qte"]).',
      '  * Barrage / meteor rain: corridor of >=3 overlapping damage_area actions (radius 2.5-3.5, telegraphSec 0.8-1.3, damage 16-26) with triggerConfig:{ repeatable:true } and mechanics:["barrage"]; narrow kind:"bridge" surfaces automatically amplify confinement pressure.',
      '  * Parkour / special jumps: set meta.player.jump:{ enabled:true, targetHeight:0.9 } + low walkable jump platforms along route + storyNode/event with mechanics:["parkour"].',
      '  * Pursuit / escape: initialHidden fast enemies + enter_zone spawn_wave + mechanics:["pursuit"].',
      '  * Custom/new mechanic: declare custom profile in meta.pacing.mechanicProfiles { <key>: { label, base, peak, defaultDurationSec, pulsePeriodSec, keywords:[...] } } and tag entities mechanics:["<key>"]; or use meta.pacing.extraBeats [{ label, mechanic, s, durationSec, peak }].',
      '  * Boss fights: use boss_phase rules with triggerConfig.hpPercent (e.g. 50) so later mechanics escalate inside ONE boss encounter; end with storyNode kind:"finale" for resolution relief.',
      '- After generating, validate_and_analyze returns pacingSummary (durationSec, peakAtTimeSec, healthScore, diagnostics such as MISSING_HOOK / FLAT_ZONE / EARLY_CLIMAX / CURIOSITY_GAP) — check it and tune pacing peaks toward the golden-ratio climax window rather than ignoring it.',
      '',
      `Level design brief: ${brief}`,
    ].join('\n');
  }

  function buildPatchPrompt(brief, editContext) {
    return [
      'You are a level designer applying a focused incremental patch to an existing AI_MAP_SPEC v1 map.',
      'Return ONLY a raw JSON object of shape { "patch": { "meta":{}, "upsertRooms":[], "upsertObjects":[], "upsertEnemies":[], "upsertDoors":[], "upsertWindows":[], "upsertRoutes":[], "upsertStairs":[], "upsertWater":[], "upsertLinks":[], "upsertEvents":[], "removeIds":[] } }.',
      'Keep architecture explicit: new/changed rooms carry spaceType + roofCoverage (+ edgeOverrides / windows / roof objects when the structure changes).',
      'Special gameplay (QTE / barrage / parkour / pursuit / custom mechanic) must carry mechanics tags + playable actions so runtime and ViewerPacing curve stay in sync (curve time axis is seconds, scale 0-10).',
      'Only include entities that must be created, modified, or removed. Never touch unrelated entities. Respect meta.designIntent.',
      '',
      `Edit request: ${brief}`,
      '',
      'Minimal neighborhood context, designIntent, validation issues, and review notes:',
      JSON.stringify(editContext),
    ].join('\n');
  }

  const HARD_WARNING_CODES = new Set(['door-narrow', 'door-off-boundary', 'room-overlap', 'door-closed-unlinked', 'route-clearance']);

  function buildRepairPrompt(mapData, validation, brief, eventErrors = [], { preferPatch = false } = {}) {
    const { G } = getDeps();
    const hardIssues = [
      ...(validation.errors || []).map(e => ({ level: 'error', code: e.code, id: e.id || null, msg: e.msg })),
      ...(eventErrors || []).map(e => ({ level: 'error', code: e.code, id: e.id || null, msg: e.msg })),
      ...(validation.warnings || []).filter(w => HARD_WARNING_CODES.has(w.code)).map(w => ({ level: 'hard-warning', code: w.code, id: w.id || null, msg: w.msg })),
    ].slice(0, 15);
    const hasTargetedIds = preferPatch && (mapData.rooms || []).length >= 3 && hardIssues.some(i => i.id);
    if (hasTargetedIds && G?.buildAiEditContext) {
      const slice = G.buildAiEditContext(mapData, { selectedId: hardIssues.find(i => i.id)?.id || null, validation, hops: 1 });
      return [
        'Fix ONLY the listed Hard Constraint errors/warnings using a minimal incremental patch.',
        'Return ONLY a raw JSON object of shape { "patch": { "upsertRooms":[], "upsertDoors":[], "upsertWindows":[], "upsertObjects":[], "upsertEnemies":[], "upsertRoutes":[], "upsertStairs":[], "upsertLinks":[], "upsertEvents":[], "removeIds":[] } }.',
        `Original brief: ${brief}`,
        `Hard constraint issues to fix: ${JSON.stringify(hardIssues)}`,
        'Minimal neighborhood slice:',
        JSON.stringify(slice),
      ].join('\n');
    }
    return [
      'Fix ONLY the listed Hard Constraint validation errors in this AI_MAP_SPEC v1 JSON map while preserving the Design Intent.',
      'Return ONLY the repaired raw JSON object (no markdown, no explanation).',
      `Original brief: ${brief}`,
      `Hard constraint issues to fix: ${JSON.stringify(hardIssues)}`,
      'Current map JSON:',
      JSON.stringify(mapData),
    ].join('\n');
  }

  function extractJson(raw) {
    if (raw && typeof raw === 'object') return raw;
    const text = String(raw || '').trim();
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const body = fenced ? fenced[1].trim() : text;
    try {
      return JSON.parse(body);
    } catch {
      const start = body.indexOf('{');
      const end = body.lastIndexOf('}');
      if (start >= 0 && end > start) return JSON.parse(body.slice(start, end + 1));
      throw new Error('Model did not return valid JSON');
    }
  }

  async function runOneShotPipeline({
    brief,
    designIntent = null,
    mode = 'auto', // 'auto' | 'ai' | 'offline'
    callModel = null,
    baseMap = null,
    selectedId = null,
    notes = [],
    maxRepairRounds = 2,
    onProgress = null,
  } = {}) {
    const { G, V, P } = getDeps();
    const repairCap = Math.max(0, Math.min(3, Number.isFinite(maxRepairRounds) ? maxRepairRounds : 2));
    const report = (step, message) => { if (typeof onProgress === 'function') onProgress({ step, message }); };

    const summarize = (data, source, modelUsed = null, repairs = 0, fixes = [], fallbackReason = null) => {
      const validation = V.validate(data);
      const eventErrors = G.validateEvents ? G.validateEvents(data) : [];
      const metrics = validation.errors.length === 0 ? G.evaluateMapMetrics(data) : null;
      const pacing = validation.errors.length === 0 && P ? P.compute({ data, wallOcclusion: true }) : null;
      return {
        ok: validation.errors.length === 0 && eventErrors.length === 0,
        source,
        model: modelUsed,
        repairs,
        repairCap,
        snapFixes: fixes.length,
        fallbackReason,
        data,
        validation,
        eventErrors,
        metrics,
        pacingSummary: pacing ? {
          curveUnit: 's', scale: '0-10', basis: 'predicted',
          durationSec: Number(pacing.L.toFixed(1)), routeLengthM: Number((pacing.routeLengthM ?? 0).toFixed(1)),
          mainLengthM: Number((pacing.routeLengthM ?? 0).toFixed(1)),
          peakValue: Number(pacing.peak.v.toFixed(2)),
          peakAtTimeSec: Number(pacing.peak.s.toFixed(1)),
          restSegments: pacing.rest.length,
          healthScore: pacing.healthScore,
          diagnostics: (pacing.diagnostics || []).slice(0, 5).map(d => ({ code: d.code, message: d.message })),
          mechanicSegments: (pacing.mechanicSegments || []).map(sg => ({ mechanicType: sg.mechanicType, tStart: sg.tStart, durationSec: sg.durationSec, p: sg.p })),
          wallOcclusion: pacing.wallOcclusion,
        } : null,
      };
    };

    if (mode === 'offline' || typeof callModel !== 'function') {
      report('offline', 'Using deterministic offline generator...');
      const built = buildOfflineDraftFromBrief(brief);
      return summarize(built.data, 'offline', null, 0, built.fixes);
    }

    let modelUsed = null;
    try {
      let currentData;
      if (baseMap) {
        report('context', 'Extracting minimal neighborhood edit context...');
        const baseVal = V.validate(baseMap);
        const ctx = G.buildAiEditContext(baseMap, { selectedId, notes, validation: baseVal, hops: selectedId ? 1 : 2 });
        report('generate', 'Requesting incremental AI patch...');
        const resp = await callModel(buildPatchPrompt(brief, ctx));
        if (!resp?.ok) throw Object.assign(new Error(resp?.message || 'Model call failed'), { errorCode: resp?.errorCode });
        modelUsed = resp.model || null;
        const parsed = extractJson(resp.text);
        const applied = G.applyAiPatch(baseMap, parsed, { autoSnap: true });
        currentData = applied.data;
      } else {
        report('generate', 'Generating level blockout from brief via AI...');
        const resp = await callModel(buildGenerationPrompt(brief, designIntent));
        if (!resp?.ok) throw Object.assign(new Error(resp?.message || 'Model call failed'), { errorCode: resp?.errorCode });
        modelUsed = resp.model || null;
        const parsed = extractJson(resp.text);
        currentData = G.expandRelativeLayout(parsed);
      }

      // Deterministic snap cleanup FIRST (zero extra LLM tokens for snap-fixable warnings!)
      let fixes = [];
      let val = V.validate(currentData);
      if (val.errors.length === 0 && val.warnings.length > 0) {
        const snapped = G.snapAndClearGeometry(currentData);
        currentData = snapped.data;
        fixes = snapped.fixes;
        val = V.validate(currentData);
      }

      const needsHardRepair = (v, evErrs) =>
        v.errors.length > 0 ||
        evErrs.length > 0 ||
        (v.warnings || []).some(w => HARD_WARNING_CODES.has(w.code));

      let repairs = 0;
      let evErrs = G.validateEvents ? G.validateEvents(currentData) : [];
      while (needsHardRepair(val, evErrs) && repairs < repairCap) {
        repairs += 1;
        report('repair', `Repairing Hard Constraints (${repairs}/${repairCap}): ${val.errors.length + evErrs.length} error(s)...`);
        const resp = await callModel(buildRepairPrompt(currentData, val, brief, evErrs, { preferPatch: true }));
        if (!resp?.ok) break;
        modelUsed = resp.model || modelUsed;
        const parsed = extractJson(resp.text);
        if (parsed && (parsed.patch || parsed.upsertRooms || parsed.upsertDoors || parsed.upsertObjects || parsed.upsertEnemies || parsed.upsertLinks || parsed.upsertEvents || parsed.removeIds)) {
          const applied = G.applyAiPatch(currentData, parsed, { autoSnap: true });
          currentData = applied.data;
          fixes = fixes.concat(applied.fixes || []);
        } else {
          currentData = G.expandRelativeLayout(parsed);
        }
        val = V.validate(currentData);
        evErrs = G.validateEvents ? G.validateEvents(currentData) : [];
      }

      if (val.errors.length === 0 && val.warnings.length > 0) {
        const snapped = G.snapAndClearGeometry(currentData);
        currentData = snapped.data;
        fixes = fixes.concat(snapped.fixes || []);
        val = V.validate(currentData);
      }
      if ((val.errors.length > 0 || evErrs.length > 0) && mode === 'auto' && !baseMap) {
        const fallback = buildOfflineDraftFromBrief(brief);
        return summarize(fallback.data, 'offline-fallback', modelUsed, repairs, fallback.fixes, `AI output still had ${val.errors.length + evErrs.length} hard error(s) after ${repairs} repair round(s)`);
      }
      return summarize(currentData, baseMap ? 'ai-patch' : 'ai', modelUsed, repairs, fixes);
    } catch (err) {
      if (mode === 'auto' && !baseMap) {
        report('fallback', `AI unavailable (${err.errorCode || err.message}), falling back to deterministic generator...`);
        const fallback = buildOfflineDraftFromBrief(brief);
        return summarize(fallback.data, 'offline-fallback', modelUsed, 0, fallback.fixes, err.errorCode || err.message);
      }
      return {
        ok: false,
        source: 'ai-error',
        errorCode: err.errorCode || 'PIPELINE_FAILED',
        message: err.message || String(err),
      };
    }
  }

  const api = { regionContext, proposeRegion, regionPreset, spatialReview, spatialProgram, parseBrief, detectNextGenArchetype, buildNaturalTerrainArchetype, buildOfflineDraftFromBrief, buildGenerationPrompt, buildPatchPrompt, buildRepairPrompt, extractJson, runOneShotPipeline };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LevelPipeline = api;
})(typeof window !== 'undefined' ? window : globalThis);


/* === terrain-engine.js === */
/* Unified freeform 3D terrain engine: arbitrary polygons, noisy edges, splines, continuous
   heightfields, freeform triangle meshes (bridges/caves/overhangs), consistent visual/collision
   surface sampling, terrain colliders, editing with auto-regrounding, and validation. */
(root => {
  'use strict';

  const SURFACE_KINDS = ['ground', 'slope', 'bridge', 'cave_floor', 'cave_ceiling', 'cliff', 'riverbed', 'overhang', 'platform', 'road', 'water_bank'];
  const BORDER_STYLES = ['open', 'cliff', 'wall', 'railing', 'cave_wall', 'hedge', 'drop', 'cliff_drop'];
  const SOLID_BORDER_STYLES = new Set(['wall', 'cave_wall', 'railing', 'cliff', 'hedge']);
  const DROP_BORDER_STYLES = new Set(['drop', 'cliff_drop']);
  const DEFAULT_SURFACE_COLORS = {
    ground: '#7e9368',
    slope: '#8d966c',
    bridge: '#9b7b56',
    cave_floor: '#6c6864',
    cave_ceiling: '#494542',
    cliff: '#6b655c',
    riverbed: '#58706e',
    overhang: '#5a5550',
    platform: '#9f9584',
    road: '#b7a687',
    water_bank: '#7c8669',
  };

  function hashSeed(seed) {
    if (typeof seed === 'number' && Number.isFinite(seed)) return (seed >>> 0) || 1337;
    const str = String(seed ?? 'level-workbench');
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h || 1337;
  }

  function mulberry32(seed) {
    let a = hashSeed(seed);
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hash2D(ix, iz, seed) {
    let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
    n = (n ^ (n >>> 13)) >>> 0;
    n = Math.imul(n, 1274126177) >>> 0;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  }

  function fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }

  // Smooth 2D value noise in [0, 1]
  function valueNoise2D(x, z, seed = 1337) {
    const s = hashSeed(seed);
    const ix = Math.floor(x), iz = Math.floor(z);
    const fx = x - ix, fz = z - iz;
    const u = fade(fx), v = fade(fz);
    const a = hash2D(ix, iz, s);
    const b = hash2D(ix + 1, iz, s);
    const c = hash2D(ix, iz + 1, s);
    const d = hash2D(ix + 1, iz + 1, s);
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  }

  // Multi-octave FBM with uncorrelated octave offsets, power redistribution, optional ridges & terraces (Red Blob Games).
  function fbm2D(x, z, opts = {}) {
    const seed = hashSeed(opts.seed ?? 1337);
    const freq = Number.isFinite(opts.freq) && opts.freq > 0 ? opts.freq : 0.08;
    const octaves = Math.max(1, Math.min(6, Math.round(opts.octaves ?? 3)));
    const lacunarity = Number.isFinite(opts.lacunarity) && opts.lacunarity > 0 ? opts.lacunarity : 2.0;
    const gain = Number.isFinite(opts.gain) && opts.gain > 0 ? opts.gain : 0.5;
    let sum = 0, amp = 1, norm = 0, f = freq;
    for (let o = 0; o < octaves; o++) {
      const ox = o * 13.71 + 5.3, oz = o * 29.17 + 9.1;
      let n = valueNoise2D(x * f + ox, z * f + oz, seed + o * 97);
      if (opts.ridge) n = 1 - Math.abs(n * 2 - 1);
      sum += n * amp;
      norm += amp;
      amp *= gain;
      f *= lacunarity;
    }
    let e = norm > 0 ? sum / norm : 0.5;
    if (Number.isFinite(opts.exponent) && opts.exponent > 0) {
      e = Math.pow(Math.max(0, Math.min(1, e * (opts.fudgeFactor || 1.0))), opts.exponent);
    }
    if (Number.isFinite(opts.terraceSteps) && opts.terraceSteps >= 2) {
      e = Math.round(e * opts.terraceSteps) / opts.terraceSteps;
    }
    return e;
  }

  // Recursive quadrilateral noisy edge subdivision (Red Blob Games Noisy Edges)
  function subdivideNoisyEdge(a, b, opts = {}) {
    const levels = Math.max(0, Math.min(4, Math.round(opts.levels ?? 2)));
    const amplitude = Number.isFinite(opts.amplitude) ? opts.amplitude : 0.22;
    const rng = typeof opts.rng === 'function' ? opts.rng : mulberry32(opts.seed ?? 42);
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (levels === 0 || len < 0.8) return [a, b];
    const nx = -dz / len, nz = dx / len;
    const span = len * Math.min(0.45, Math.max(0.02, amplitude));
    const mid = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5];
    const pLeft = [mid[0] + nx * span, mid[1] + nz * span];
    const pRight = [mid[0] - nx * span, mid[1] - nz * span];
    const out = [a];
    function rec(u, v, l, r, depth) {
      if (depth <= 0 || Math.hypot(v[0] - u[0], v[1] - u[1]) < 0.7) {
        out.push(v);
        return;
      }
      const t = 0.25 + rng() * 0.5;
      const m = [l[0] + (r[0] - l[0]) * t, l[1] + (r[1] - l[1]) * t];
      const ul = [(u[0] + l[0]) * 0.5, (u[1] + l[1]) * 0.5];
      const ur = [(u[0] + r[0]) * 0.5, (u[1] + r[1]) * 0.5];
      const vl = [(v[0] + l[0]) * 0.5, (v[1] + l[1]) * 0.5];
      const vr = [(v[0] + r[0]) * 0.5, (v[1] + r[1]) * 0.5];
      rec(u, m, ul, ur, depth - 1);
      rec(m, v, vl, vr, depth - 1);
    }
    rec(a, b, pLeft, pRight, levels);
    return out;
  }

  function noisyPolygon(pts, opts = {}) {
    if (!Array.isArray(pts) || pts.length < 3) return pts || [];
    const rng = mulberry32(opts.seed ?? 101);
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const sub = subdivideNoisyEdge(a, b, { levels: opts.levels ?? 2, amplitude: opts.amplitude ?? 0.16, rng });
      for (let k = 0; k < sub.length - 1; k++) out.push([Number(sub[k][0].toFixed(2)), Number(sub[k][1].toFixed(2))]);
    }
    return out;
  }

  // Smooth Catmull-Rom 2D/3D spline sampler
  function sampleCatmullRom(points, segmentsPerSpan = 8, closed = false) {
    if (!Array.isArray(points) || points.length < 2) return points || [];
    const n = points.length;
    const dim = points[0].length >= 3 ? 3 : 2;
    const get = idx => {
      if (closed) return points[((idx % n) + n) % n];
      return points[Math.max(0, Math.min(n - 1, idx))];
    };
    const out = [];
    const spans = closed ? n : n - 1;
    const segs = Math.max(2, Math.min(24, segmentsPerSpan));
    for (let i = 0; i < spans; i++) {
      const p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2);
      for (let s = 0; s < segs; s++) {
        const t = s / segs, t2 = t * t, t3 = t2 * t;
        const pt = [];
        for (let k = 0; k < dim; k++) {
          const v0 = p0[k] ?? 0, v1 = p1[k] ?? 0, v2 = p2[k] ?? 0, v3 = p3[k] ?? 0;
          pt.push(Number((0.5 * ((2 * v1) + (-v0 + v2) * t + (2 * v0 - 5 * v1 + 4 * v2 - v3) * t2 + (-v0 + 3 * v1 - 3 * v2 + v3) * t3)).toFixed(3)));
        }
        out.push(pt);
      }
    }
    if (!closed) out.push(points[n - 1].slice(0, dim));
    return out;
  }

  function polySignedArea2D(pts) {
    let s = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      s += a[0] * b[1] - b[0] * a[1];
    }
    return s * 0.5;
  }

  function pointInPoly2D(pt, poly) {
    let inside = false;
    const x = pt[0], z = pt[1];
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], zi = poly[i][1], xj = poly[j][0], zj = poly[j][1];
      if (((zi > z) !== (zj > z)) && (x < ((xj - xi) * (z - zi)) / ((zj - zi) || 1e-12) + xi)) inside = !inside;
    }
    return inside;
  }

  function pointToSegDist2D(px, pz, ax, az, bx, bz) {
    const dx = bx - ax, dz = bz - az;
    const l2 = dx * dx + dz * dz;
    if (l2 < 1e-10) return Math.hypot(px - ax, pz - az);
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
    return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
  }

  function distToPolyline2D(px, pz, pts) {
    let best = Infinity;
    for (let i = 0; i < pts.length - 1; i++) {
      const d = pointToSegDist2D(px, pz, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
      if (d < best) best = d;
    }
    return best;
  }

  function triangulatePolygon2D(rawPts) {
    if (!Array.isArray(rawPts) || rawPts.length < 3) return [];
    const pts = rawPts.map(p => [Number(p[0]), Number(p[1])]);
    const ccw = polySignedArea2D(pts) >= 0;
    const idx = [];
    for (let i = 0; i < pts.length; i++) idx.push(ccw ? i : pts.length - 1 - i);
    const pointInTri = (p, a, b, c) => {
      const cross = (u, v, w) => (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]);
      return cross(a, b, p) >= -1e-7 && cross(b, c, p) >= -1e-7 && cross(c, a, p) >= -1e-7;
    };
    const tris = [];
    let guard = 0;
    while (idx.length > 3 && guard++ < pts.length * pts.length + 12) {
      let clipped = false;
      for (let i = 0; i < idx.length; i++) {
        const ip = idx[(i - 1 + idx.length) % idx.length];
        const ic = idx[i];
        const inx = idx[(i + 1) % idx.length];
        const a = pts[ip], b = pts[ic], c = pts[inx];
        if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) <= 1e-7) continue;
        let hasInside = false;
        for (let j = 0; j < idx.length; j++) {
          const k = idx[j];
          if (k === ip || k === ic || k === inx) continue;
          if (pointInTri(pts[k], a, b, c)) { hasInside = true; break; }
        }
        if (hasInside) continue;
        tris.push([ip, ic, inx]);
        idx.splice(i, 1);
        clipped = true;
        break;
      }
      if (!clipped) break;
    }
    if (idx.length === 3) tris.push([idx[0], idx[1], idx[2]]);
    if (!tris.length) {
      for (let i = 1; i < pts.length - 1; i++) tris.push([0, i, i + 1]);
    }
    return tris;
  }

  function evalElevationProfile(x, z, prof, splines = []) {
    if (!prof || typeof prof !== 'object') return 0;
    let y = Number.isFinite(prof.baseY) ? prof.baseY : 0;
    if (Number.isFinite(prof.slopeX)) y += (x - (prof.originX || 0)) * prof.slopeX;
    if (Number.isFinite(prof.slopeZ)) y += (z - (prof.originZ || 0)) * prof.slopeZ;
    if (Number.isFinite(prof.noiseAmp) && prof.noiseAmp !== 0) {
      const n = fbm2D(x, z, {
        seed: prof.seed ?? 1337,
        freq: prof.noiseFreq ?? 0.06,
        octaves: prof.octaves ?? 3,
        exponent: prof.exponent ?? 1.0,
        ridge: Boolean(prof.ridge),
        terraceSteps: prof.terraceSteps,
      });
      y += (n - 0.5) * 2 * prof.noiseAmp;
    }
    if (Array.isArray(prof.flatZones)) {
      for (const fz of prof.flatZones) {
        if (!Array.isArray(fz?.at) || !Number.isFinite(fz.radius) || fz.radius <= 0) continue;
        const d = Math.hypot(x - fz.at[0], z - fz.at[1]);
        const blendR = fz.blendRadius > fz.radius ? fz.blendRadius : fz.radius + 3.5;
        if (d < blendR) {
          const t = d <= fz.radius ? 1 : Math.max(0, 1 - (d - fz.radius) / (blendR - fz.radius));
          const smooth = t * t * (3 - 2 * t);
          y = y * (1 - smooth) + (Number(fz.y) || 0) * smooth;
        }
      }
    }
    if (prof.flattenRoads !== false && Array.isArray(splines)) {
      for (const sp of splines) {
        if (sp.kind !== 'road' || !Array.isArray(sp.points) || sp.points.length < 2) continue;
        const sampled = sp._sampled || sampleCatmullRom(sp.points, 6, false);
        sp._sampled = sampled;
        const w = (Number(sp.width) || 3.2) * 0.5;
        const bank = Number(sp.bankWidth) || 2.2;
        let bestD = Infinity, bestY = y;
        for (let i = 0; i < sampled.length - 1; i++) {
          const a = sampled[i], b = sampled[i + 1];
          const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
          const t = l2 > 1e-8 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2)) : 0;
          const d = Math.hypot(x - (a[0] + dx * t), z - (a[1] + dz * t));
          if (d < bestD) {
            bestD = d;
            if (Number.isFinite(a[2]) && Number.isFinite(b[2])) bestY = a[2] + (b[2] - a[2]) * t;
          }
        }
        if (bestD < w + bank) {
          const t = bestD <= w ? 1 : Math.max(0, 1 - (bestD - w) / bank);
          const s = t * t * (3 - 2 * t);
          y = y * (1 - s) + bestY * s;
        }
      }
    }
    if (prof.carveRivers !== false && Array.isArray(splines)) {
      for (const sp of splines) {
        if (sp.kind !== 'river' || !Array.isArray(sp.points) || sp.points.length < 2) continue;
        const sampled = sp._sampled || sampleCatmullRom(sp.points, 6, false);
        sp._sampled = sampled;
        const w = (Number(sp.width) || 3.0) * 0.5;
        const bank = Number(sp.bankWidth) || 2.5;
        const depth = Number(sp.depth) || 1.1;
        const d = distToPolyline2D(x, z, sampled);
        if (d < w + bank) {
          const t = d <= w ? 1 : Math.max(0, 1 - (d - w) / bank);
          const s = t * t * (3 - 2 * t);
          y -= depth * s;
        }
      }
    }
    if (Array.isArray(prof.bumps)) {
      for (const b of prof.bumps) {
        if (!Array.isArray(b?.at) || !Number.isFinite(b.radius) || b.radius <= 0) continue;
        const d = Math.hypot(x - b.at[0], z - b.at[1]);
        if (d < b.radius) {
          const w = Math.cos((d / b.radius) * Math.PI * 0.5);
          y += (Number(b.height) || 0) * w * w;
        }
      }
    }
    return Number(y.toFixed(4));
  }

  function compileSurface(surface, splines = []) {
    const id = surface.id || 'ts_unnamed';
    const kind = SURFACE_KINDS.includes(surface.kind) ? surface.kind : 'ground';
    const walkable = surface.walkable !== undefined ? Boolean(surface.walkable) : !['cave_ceiling', 'cliff', 'overhang'].includes(kind);
    const solid = surface.solid !== undefined ? Boolean(surface.solid) : true;
    const layer = Number.isFinite(surface.layer) ? surface.layer : (kind === 'bridge' || kind === 'overhang' ? 1 : 0);
    const maxSlopeDeg = Number.isFinite(surface.maxSlopeDeg) ? surface.maxSlopeDeg : 40;
    const borderStyle = BORDER_STYLES.includes(surface.borderStyle) ? surface.borderStyle : (kind === 'cave_floor' ? 'cave_wall' : (kind === 'bridge' ? 'railing' : 'open'));
    const color = surface.material?.color || surface.color || DEFAULT_SURFACE_COLORS[kind] || '#7e9368';
    const opacity = Number.isFinite(surface.material?.opacity) ? surface.material.opacity : (Number.isFinite(surface.opacity) ? surface.opacity : 1);

    let vertices = [];
    let triangles = [];
    let boundaryEdges = [];

    if (surface.mesh && Array.isArray(surface.mesh.vertices) && Array.isArray(surface.mesh.triangles)) {
      vertices = surface.mesh.vertices.map(v => [Number(v[0]) || 0, Number(v[1]) || 0, Number(v[2]) || 0]);
      triangles = surface.mesh.triangles.filter(t => Array.isArray(t) && t.length === 3 && t.every(i => i >= 0 && i < vertices.length));
    } else if (surface.heightfield && Array.isArray(surface.heightfield.heights)) {
      const hf = surface.heightfield;
      const ox = Number(hf.origin?.[0]) || 0, oz = Number(hf.origin?.[1]) || 0;
      const cs = Math.max(0.5, Number(hf.cellSize) || 2.0);
      const cols = Math.max(2, Math.min(80, Math.round(hf.cols || 2)));
      const rows = Math.max(2, Math.min(80, Math.round(hf.rows || 2)));
      const clipPoly = Array.isArray(surface.points) && surface.points.length >= 3 ? surface.points : null;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = ox + c * cs, z = oz + r * cs;
          const h = Number(hf.heights[r * cols + c]);
          vertices.push([Number(x.toFixed(3)), Number.isFinite(h) ? h : 0, Number(z.toFixed(3))]);
        }
      }
      for (let r = 0; r < rows - 1; r++) {
        for (let c = 0; c < cols - 1; c++) {
          const i00 = r * cols + c, i10 = i00 + 1, i01 = i00 + cols, i11 = i01 + 1;
          const cx = ox + (c + 0.5) * cs, cz = oz + (r + 0.5) * cs;
          if (clipPoly && !pointInPoly2D([cx, cz], clipPoly)) continue;
          triangles.push([i00, i10, i11], [i00, i11, i01]);
        }
      }
    } else if (Array.isArray(surface.points) && surface.points.length >= 3) {
      const pts = surface.points;
      const hasProfile = Boolean(surface.elevationProfile && typeof surface.elevationProfile === 'object');
      if (hasProfile) {
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (const p of pts) {
          minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
          minZ = Math.min(minZ, p[1]); maxZ = Math.max(maxZ, p[1]);
        }
        const cell = Math.max(1.0, Math.min(6.0, Number(surface.gridStep || surface.elevationProfile.gridStep) || Math.max(1.5, Math.hypot(maxX - minX, maxZ - minZ) / 24)));
        const cols = Math.max(2, Math.min(56, Math.ceil((maxX - minX) / cell) + 1));
        const rows = Math.max(2, Math.min(56, Math.ceil((maxZ - minZ) / cell) + 1));
        const stepX = (maxX - minX) / (cols - 1);
        const stepZ = (maxZ - minZ) / (rows - 1);
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const x = minX + c * stepX, z = minZ + r * stepZ;
            const y = evalElevationProfile(x, z, surface.elevationProfile, splines);
            vertices.push([Number(x.toFixed(3)), y, Number(z.toFixed(3))]);
          }
        }
        for (let r = 0; r < rows - 1; r++) {
          for (let c = 0; c < cols - 1; c++) {
            const i00 = r * cols + c, i10 = i00 + 1, i01 = i00 + cols, i11 = i01 + 1;
            const cx = minX + (c + 0.5) * stepX, cz = minZ + (r + 0.5) * stepZ;
            if (!pointInPoly2D([cx, cz], pts)) continue;
            triangles.push([i00, i10, i11], [i00, i11, i01]);
          }
        }
        if (!triangles.length) {
          vertices = pts.map(p => [p[0], Number.isFinite(p[2]) ? p[2] : evalElevationProfile(p[0], p[1], surface.elevationProfile, splines), p[1]]);
          triangles = triangulatePolygon2D(pts);
        }
      } else {
        const baseElev = Number.isFinite(surface.elevation) ? surface.elevation : 0;
        vertices = pts.map(p => [Number(p[0]), Number.isFinite(p[2]) ? Number(p[2]) : baseElev, Number(p[1])]);
        triangles = triangulatePolygon2D(pts);
      }
      let signedArea = 0;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        signedArea += a[0] * b[1] - b[0] * a[1];
      }
      const isCCW = signedArea >= 0;
      // For bridge decks without explicit edgeOverrides, keep railings on the two long sides and open on the entry/exit ends
      const edgeLens = pts.map((a, i) => {
        const b = pts[(i + 1) % pts.length];
        return Math.hypot(b[0] - a[0], b[1] - a[1]);
      });
      const maxEdgeLen = edgeLens.length ? Math.max(...edgeLens) : 0;
      const rawOv = surface.edgeOverrides || null;
      const getEdgeOv = idx => {
        if (!rawOv) return null;
        if (Array.isArray(rawOv)) return rawOv.find(o => o && Number(o.edgeIndex ?? o.edge ?? o.index) === idx) || rawOv[idx] || null;
        return rawOv[idx] || rawOv[String(idx)] || null;
      };
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        const dx = b[0] - a[0], dz = b[1] - a[1];
        const len = Math.hypot(dx, dz) || 1;
        // Outward normal: right-hand normal for CCW polygon, left-hand for CW
        const outNormal = isCCW ? [dz / len, -dx / len] : [-dz / len, dx / len];
        const yA = Number.isFinite(a[2]) ? a[2] : (surface.elevationProfile ? evalElevationProfile(a[0], a[1], surface.elevationProfile, splines) : (Number(surface.elevation) || 0));
        const yB = Number.isFinite(b[2]) ? b[2] : (surface.elevationProfile ? evalElevationProfile(b[0], b[1], surface.elevationProfile, splines) : (Number(surface.elevation) || 0));
        const ov = getEdgeOv(i);
        let style = borderStyle;
        if (ov && typeof ov === 'object' && BORDER_STYLES.includes(ov.kind || ov.style)) {
          style = ov.kind || ov.style;
        } else if (typeof ov === 'string' && BORDER_STYLES.includes(ov)) {
          style = ov;
        } else if (kind === 'bridge' && borderStyle === 'railing' && pts.length === 4 && maxEdgeLen > 0.5 && edgeLens[i] < maxEdgeLen * 0.72) {
          style = 'open';
        }
        const dropAllowed = Boolean((ov && ov.dropAllowed) || DROP_BORDER_STYLES.has(style));
        boundaryEdges.push({
          a: [a[0], a[1]],
          b: [b[0], b[1]],
          yA, yB,
          edgeIndex: i,
          outNormal,
          style,
          dropAllowed,
          height: Number.isFinite(ov?.height) ? ov.height : null,
        });
      }
    }

    // Build boundary edges from triangle mesh if none from polygon
    if (!boundaryEdges.length && triangles.length) {
      const edgeCount = new Map();
      const keyOf = (u, v) => (u < v ? `${u}:${v}` : `${v}:${u}`);
      for (const [i, j, k] of triangles) {
        for (const [u, v, opp] of [[i, j, k], [j, k, i], [k, i, j]]) {
          const key = keyOf(u, v);
          const cur = edgeCount.get(key);
          if (cur) cur.count += 1;
          else edgeCount.set(key, { u, v, opp, count: 1 });
        }
      }
      // Compute bounding span for bridge end-cap detection on mesh bridges
      let mMinX = Infinity, mMaxX = -Infinity, mMinZ = Infinity, mMaxZ = -Infinity;
      for (const v of vertices) {
        if (v[0] < mMinX) mMinX = v[0]; if (v[0] > mMaxX) mMaxX = v[0];
        if (v[2] < mMinZ) mMinZ = v[2]; if (v[2] > mMaxZ) mMaxZ = v[2];
      }
      const bridgeLongX = (mMaxX - mMinX) >= (mMaxZ - mMinZ);
      let mEdgeIdx = 0;
      for (const e of edgeCount.values()) {
        if (e.count === 1) {
          const va = vertices[e.u], vb = vertices[e.v], vOpp = vertices[e.opp];
          const dx = vb[0] - va[0], dz = vb[2] - va[2];
          const len = Math.hypot(dx, dz) || 1;
          let ox = dz / len, oz = -dx / len;
          if (vOpp) {
            const mx = (va[0] + vb[0]) * 0.5, mz = (va[2] + vb[2]) * 0.5;
            if ((vOpp[0] - mx) * ox + (vOpp[2] - mz) * oz > 0) { ox = -ox; oz = -oz; }
          }
          // On a bridge mesh without per-edge overrides, keep railings on the two long sides and open on the entry/exit ends
          let style = borderStyle;
          if (kind === 'bridge' && borderStyle === 'railing') {
            const isEndCap = bridgeLongX ? (Math.abs(ox) > 0.72) : (Math.abs(oz) > 0.72);
            if (isEndCap) style = 'open';
          }
          const raw = surface.edgeOverrides;
          const ov = Array.isArray(raw) ? raw.find((v, i) => (v?.edgeIndex ?? i) === mEdgeIdx) : raw?.[mEdgeIdx];
          const specified = typeof ov === 'string' ? ov : ov?.kind || ov?.style;
          if (BORDER_STYLES.includes(specified)) style = specified;
          boundaryEdges.push({
            height: Number.isFinite(ov?.height) ? ov.height : null,
            a: [va[0], va[2]],
            b: [vb[0], vb[2]],
            yA: va[1],
            yB: vb[1],
            edgeIndex: mEdgeIdx++,
            outNormal: [ox, oz],
            style,
            dropAllowed: DROP_BORDER_STYLES.has(style),
          });
        }
      }
    }

    const triData = [];
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const tri of triangles) {
      const a = vertices[tri[0]], b = vertices[tri[1]], c = vertices[tri[2]];
      if (!a || !b || !c) continue;
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz);
      if (len < 1e-8) continue;
      nx /= len; ny /= len; nz /= len;
      if (ny < 0 && kind !== 'cave_ceiling' && kind !== 'overhang') { nx = -nx; ny = -ny; nz = -nz; }
      const slopeDeg = Math.acos(Math.max(-1, Math.min(1, Math.abs(ny)))) * (180 / Math.PI);
      const tMinX = Math.min(a[0], b[0], c[0]), tMaxX = Math.max(a[0], b[0], c[0]);
      const tMinY = Math.min(a[1], b[1], c[1]), tMaxY = Math.max(a[1], b[1], c[1]);
      const tMinZ = Math.min(a[2], b[2], c[2]), tMaxZ = Math.max(a[2], b[2], c[2]);
      minX = Math.min(minX, tMinX); maxX = Math.max(maxX, tMaxX);
      minY = Math.min(minY, tMinY); maxY = Math.max(maxY, tMaxY);
      minZ = Math.min(minZ, tMinZ); maxZ = Math.max(maxZ, tMaxZ);
      triData.push({
        a, b, c,
        normal: [nx, ny, nz],
        slopeDeg,
        walkable: walkable && slopeDeg <= maxSlopeDeg,
        solid,
        surfaceId: id,
        surfaceKind: kind,
        layer,
        minX: tMinX, maxX: tMaxX, minY: tMinY, maxY: tMaxY, minZ: tMinZ, maxZ: tMaxZ,
      });
    }

    return {
      id,
      name: surface.name || id,
      kind,
      walkable,
      solid,
      layer,
      borderStyle,
      edgeOverrides: surface.edgeOverrides || null,
      maxSlopeDeg,
      color,
      opacity,
      material: surface.material || null,
      points: surface.points || null,
      vertices,
      triangles,
      triData,
      boundaryEdges,
      bbox: Number.isFinite(minX) ? { minX, maxX, minY, maxY, minZ, maxZ } : null,
    };
  }

  const compileCache = new WeakMap();

  function compileTerrain(data, { force = false } = {}) {
    const terrain = data?.terrain;
    if (!terrain || typeof terrain !== 'object' || !Array.isArray(terrain.surfaces) || !terrain.surfaces.length) {
      return { surfaces: [], splines: [], triCount: 0 };
    }
    const sig = JSON.stringify({
      s: terrain.surfaces.map(x => [
        x?.id, x?.kind, x?.points, x?.elevation, x?.elevationProfile,
        x?.heightfield, x?.mesh, x?.gridStep, x?.material, x?.color, x?.opacity,
        x?.borderStyle, x?.edgeOverrides, x?.walkable, x?.solid, x?.layer, x?.maxSlopeDeg,
      ]),
      sp: (terrain.splines || []).map(sp => [sp?.id, sp?.kind, sp?.width, sp?.depth, sp?.points]),
    });
    const cached = !force && compileCache.get(terrain);
    if (cached && cached.sig === sig) return cached.compiled;
    const splines = (terrain.splines || []).map(sp => ({ ...sp, _sampled: Array.isArray(sp.points) && sp.points.length >= 2 ? sampleCatmullRom(sp.points, 6, Boolean(sp.closed)) : [] }));
    const surfaces = [];
    let triCount = 0;
    for (const s of terrain.surfaces) {
      if (!s) continue;
      const compiled = compileSurface(s, splines);
      surfaces.push(compiled);
      triCount += compiled.triData.length;
    }
    const result = { surfaces, splines, triCount };
    compileCache.set(terrain, { sig, compiled: result });
    return result;
  }

  function barycentricY(x, z, a, b, c) {
    const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    if (Math.abs(det) < 1e-9) return null;
    const l1 = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det;
    const l2 = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det;
    const l3 = 1 - l1 - l2;
    if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) return null;
    return l1 * a[1] + l2 * b[1] + l3 * c[1];
  }

  // Return all walkable terrain height layers at (x, z), sorted low-to-high (bridges, caves, multi-layer).
  function sampleAllLayersAt(data, x, z, opts = {}) {
    const compiled = opts.compiled || compileTerrain(data);
    if (!compiled.surfaces.length) return [];
    const excludeId = opts.excludeSurfaceId || null;
    const hits = [];
    for (const s of compiled.surfaces) {
      if (!s.bbox || (excludeId && s.id === excludeId)) continue;
      if (x < s.bbox.minX - 0.02 || x > s.bbox.maxX + 0.02 || z < s.bbox.minZ - 0.02 || z > s.bbox.maxZ + 0.02) continue;
      for (const td of s.triData) {
        if (!td.walkable) continue;
        if (x < td.minX - 0.01 || x > td.maxX + 0.01 || z < td.minZ - 0.01 || z > td.maxZ + 0.01) continue;
        const y = barycentricY(x, z, td.a, td.b, td.c);
        if (y === null) continue;
        hits.push({ y, normal: td.normal, slopeDeg: td.slopeDeg, walkable: true, surfaceId: td.surfaceId, surfaceKind: td.surfaceKind, layer: td.layer });
        break;
      }
    }
    hits.sort((a, b) => a.y - b.y);
    return hits;
  }

  // Authoritative unified terrain height & walkability query (supports multi-layer bridges/caves/overhangs!)
  function sampleSurfaceAt(data, x, z, curFootY = 0, opts = {}) {
    const compiled = opts.compiled || compileTerrain(data);
    if (!compiled.surfaces.length) return null;
    const stepUp = Number.isFinite(opts.stepHeight) ? opts.stepHeight : 0.45;
    const allowDrop = opts.allowDrop !== false;
    const maxDrop = Number.isFinite(opts.maxDrop) ? opts.maxDrop : Infinity;
    const excludeId = opts.excludeSurfaceId || null;
    let bestWalk = null;
    let bestWalkDiff = Infinity;
    let bestBelow = null;
    let blockedBySteep = false;

    for (const s of compiled.surfaces) {
      if (!s.bbox || (excludeId && s.id === excludeId)) continue;
      if (x < s.bbox.minX - 0.02 || x > s.bbox.maxX + 0.02 || z < s.bbox.minZ - 0.02 || z > s.bbox.maxZ + 0.02) continue;
      for (const td of s.triData) {
        if (x < td.minX - 0.01 || x > td.maxX + 0.01 || z < td.minZ - 0.01 || z > td.maxZ + 0.01) continue;
        const y = barycentricY(x, z, td.a, td.b, td.c);
        if (y === null) continue;
        if (!td.walkable) {
          if (Math.abs(y - curFootY) <= 1.8) blockedBySteep = true;
          continue;
        }
        const diff = Math.abs(y - curFootY);
        if (y <= curFootY + stepUp + 0.08 && diff < bestWalkDiff) {
          bestWalkDiff = diff;
          bestWalk = { y, normal: td.normal, slopeDeg: td.slopeDeg, walkable: true, surfaceId: td.surfaceId, surfaceKind: td.surfaceKind, layer: td.layer, blockedBySteep: false };
        }
        if (allowDrop && y <= curFootY + stepUp + 0.08 && (curFootY - y) <= maxDrop) {
          if (!bestBelow || y > bestBelow.y) {
            bestBelow = { y, normal: td.normal, slopeDeg: td.slopeDeg, walkable: true, surfaceId: td.surfaceId, surfaceKind: td.surfaceKind, layer: td.layer, blockedBySteep: false };
          }
        }
      }
    }
    if (bestWalk && bestWalkDiff <= stepUp + 0.35) return bestWalk;
    if (bestBelow) return bestBelow;
    if (bestWalk) return bestWalk;
    if (blockedBySteep) return { y: curFootY, normal: [0, 1, 0], slopeDeg: 90, walkable: false, surfaceId: null, surfaceKind: 'cliff', layer: 0, blockedBySteep: true };
    return null;
  }

  // Cut a 2D boundary segment [a, b] by open doors overlapping it (same opening semantics as room walls).
  function cutSegmentByOpenDoors(a, b, openDoors) {
    if (!openDoors.length) return [[a, b]];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) return [];
    const ux = dx / len, uz = dz / len;
    const cuts = [];
    for (const d of openDoors) {
      const p0 = d.points[0], p1 = d.points[1];
      const midX = (p0[0] + p1[0]) * 0.5, midZ = (p0[1] + p1[1]) * 0.5;
      const t = (midX - a[0]) * ux + (midZ - a[1]) * uz;
      if (t < -0.5 || t > len + 0.5) continue;
      const perp = Math.abs((midX - a[0]) * (-uz) + (midZ - a[1]) * ux);
      if (perp > 0.55) continue;
      const halfW = Math.max(0.4, Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) * 0.5 + 0.08);
      cuts.push([Math.max(0, t - halfW), Math.min(len, t + halfW)]);
    }
    if (!cuts.length) return [[a, b]];
    cuts.sort((u, v) => u[0] - v[0]);
    const spans = [];
    let cur = 0;
    for (const [s0, s1] of cuts) {
      if (s0 > cur + 0.08) spans.push([[a[0] + ux * cur, a[1] + uz * cur], [a[0] + ux * s0, a[1] + uz * s0]]);
      cur = Math.max(cur, s1);
    }
    if (cur < len - 0.08) spans.push([[a[0] + ux * cur, a[1] + uz * cur], [b[0], b[1]]]);
    return spans;
  }

  // Extract 2D collision segments for explicit walls, cliffs, railings, void boundaries, and steep slopes.
  // Rules:
  // 1) Explicit solid borders (wall/cave_wall/railing/cliff/hedge) ALWAYS block (even against adjacent equal-height terrain),
  //    split only by explicit open doors on that edge.
  // 2) Open borders check ONLY the outside side (excluding self) for walkable support (other terrain, rooms, stairs)
  //    within reachable elevation; if outside is void or unsteppable drop/rise, emit a boundary blocker.
  // 3) Explicit drop borders (drop/cliff_drop or dropAllowed) allow stepping off ONLY when lower walkable landing exists;
  //    pure void below still blocks.
  function buildTerrainColliders(data, footY = 0, opts = {}) {
    const compiled = opts.compiled || compileTerrain(data);
    if (!compiled.surfaces.length) return [];
    const stepH = Number.isFinite(opts.stepHeight) ? opts.stepHeight : 0.45;
    const cliffDrop = Number.isFinite(opts.cliffDrop) ? opts.cliffDrop : 0.95;
    const overrides = opts.overrides || {};
    const rooms = data?.rooms || [];
    const stairs = data?.stairs || [];
    const floors = new Map((data?.floors || []).map(f => [f.id, Number.isFinite(f.elevation) ? f.elevation : 0]));
    const openDoors = (data?.doors || []).filter(d =>
      d?.points?.length === 2 &&
      (overrides[d.id] ?? d.initial ?? 'open') !== 'closed' &&
      Math.abs((floors.get(d.floorId) ?? 0) - footY) <= 1.8
    );

    const hasExternalWalkableAt = (px, pz, edgeY, selfId, { anyDepthBelow = false } = {}) => {
      // 1) Other terrain surfaces (strictly excluding self!)
      const maxDrop = anyDepthBelow ? 50 : cliffDrop;
      const hit = sampleSurfaceAt(data, px, pz, edgeY, {
        compiled,
        stepHeight: anyDepthBelow ? 0 : stepH,
        allowDrop: true,
        maxDrop,
        excludeSurfaceId: selfId,
      });
      if (hit && hit.walkable) {
        if (anyDepthBelow) {
          if (hit.y < edgeY - 0.15) return true;
        } else if (hit.y <= edgeY + stepH + 0.08 && hit.y >= edgeY - cliffDrop - 0.08) {
          return true;
        }
      }
      // 2) Room floors at compatible elevation
      for (const r of rooms) {
        if (!Array.isArray(r.points) || r.points.length < 3) continue;
        const ry = floors.get(r.floorId) ?? 0;
        const okY = anyDepthBelow
          ? (ry < edgeY - 0.15)
          : (ry <= edgeY + stepH + 0.08 && ry >= edgeY - cliffDrop - 0.08);
        if (okY && pointInPoly2D([px, pz], r.points)) return true;
      }
      // 3) Stairs connecting at this elevation
      for (const st of stairs) {
        if (!Array.isArray(st.points) || st.points.length < 3) continue;
        if (pointInPoly2D([px, pz], st.points)) return true;
      }
      return false;
    };

    const segs = [];
    const playerH = Number.isFinite(opts.playerHeight) ? opts.playerHeight : 1.8;
    for (const s of compiled.surfaces) {
      if (!s.bbox || s.kind === 'cave_ceiling' || s.kind === 'overhang') continue;
      if (footY > s.bbox.maxY + 3.6 || footY + playerH < s.bbox.minY - 2.4) continue;
      if (!s.walkable && s.solid) {
        for (const e of s.boundaryEdges) {
          const avgY = (e.yA + e.yB) * 0.5;
          if (Math.abs(avgY - footY) <= 1.2) {
            for (const sp of cutSegmentByOpenDoors(e.a, e.b, openDoors)) segs.push(sp);
          }
        }
        continue;
      }
      for (const e of s.boundaryEdges) {
        const avgY = (e.yA + e.yB) * 0.5;
        const dx = e.b[0] - e.a[0], dz = e.b[1] - e.a[1];
        const len = Math.hypot(dx, dz);
        if (len < 0.12) continue;
        const edgeStyle = e.style || s.borderStyle || 'open';

        // Exact vertical span check per physical border semantic (critical for multi-layer bridges over riverbeds!):
        if (edgeStyle === 'cliff') {
          // Cliff skirt drops downward from avgY; blocks entities on this surface or below the cliff face, NOT bridges overhead!
          if (footY > avgY + 0.55 || footY + playerH < avgY - 2.4) continue;
        } else if (SOLID_BORDER_STYLES.has(edgeStyle)) {
          // Upward wall / cave_wall / railing / hedge rises from avgY to avgY + wallH
          const wallH = Number.isFinite(e.height) ? e.height : (edgeStyle === 'cave_wall' ? 3.8 : (edgeStyle === 'wall' ? 2.8 : (edgeStyle === 'railing' ? 1.05 : 1.5)));
          if (footY >= avgY + wallH - 0.1 || footY + playerH <= avgY + 0.1) continue;
        } else {
          // Open / void / drop edge belongs strictly to its own height layer (never blocks a bridge overhead!)
          if (Math.abs(avgY - footY) > 0.85) continue;
        }

        // 1) Explicit solid boundary: ALWAYS blocks (never erased by equal-height neighbor!), only cut by open doors
        if (SOLID_BORDER_STYLES.has(edgeStyle)) {
          for (const sp of cutSegmentByOpenDoors(e.a, e.b, openDoors)) segs.push(sp);
          continue;
        }

        // Compute outward unit normal pointing strictly outside surface s
        let ox = e.outNormal ? e.outNormal[0] : (dz / len);
        let oz = e.outNormal ? e.outNormal[1] : (-dx / len);
        const mx = (e.a[0] + e.b[0]) * 0.5, mz = (e.a[1] + e.b[1]) * 0.5;
        if (!e.outNormal && Array.isArray(s.points) && s.points.length >= 3) {
          if (pointInPoly2D([mx + ox * 0.25, mz + oz * 0.25], s.points)) { ox = -ox; oz = -oz; }
        }

        // Sample 3 points along long edges (25%, 50%, 75%) so partially connected edges block the unconnected portions
        const subCount = len > 4.0 ? Math.min(6, Math.ceil(len / 2.5)) : 1;
        for (let si = 0; si < subCount; si++) {
          const t0 = si / subCount, t1 = (si + 1) / subCount;
          const tm = (t0 + t1) * 0.5;
          const sx = e.a[0] + dx * tm, sz = e.a[1] + dz * tm;
          const subY = e.yA + (e.yB - e.yA) * tm;
          const outX = sx + ox * 0.42, outZ = sz + oz * 0.42;
          let passable = false;
          if (e.dropAllowed || DROP_BORDER_STYLES.has(edgeStyle)) {
            passable = hasExternalWalkableAt(outX, outZ, subY, s.id, { anyDepthBelow: true })
              || hasExternalWalkableAt(outX, outZ, subY, s.id, { anyDepthBelow: false });
          } else {
            passable = hasExternalWalkableAt(outX, outZ, subY, s.id, { anyDepthBelow: false });
          }
          if (!passable) {
            const pa = [e.a[0] + dx * t0, e.a[1] + dz * t0];
            const pb = [e.a[0] + dx * t1, e.a[1] + dz * t1];
            for (const sp of cutSegmentByOpenDoors(pa, pb, openDoors)) segs.push(sp);
          }
        }
      }

      // Steep non-walkable triangle boundaries inside a walkable heightfield (emit ONLY boundary edges vs walkable tris)
      if (s.triData.some(td => !td.walkable)) {
        const edgeMap = new Map();
        const vKey = v => `${Math.round(v[0] * 100)},${Math.round(v[2] * 100)}`;
        const eKey = (u, v) => { const a = vKey(u), b = vKey(v); return a < b ? `${a}|${b}` : `${b}|${a}`; };
        for (const td of s.triData) {
          for (const [u, v] of [[td.a, td.b], [td.b, td.c], [td.c, td.a]]) {
            const k = eKey(u, v);
            let rec = edgeMap.get(k);
            if (!rec) { rec = { a: u, b: v, walkCount: 0, steepCount: 0 }; edgeMap.set(k, rec); }
            if (td.walkable) rec.walkCount++;
            else rec.steepCount++;
          }
        }
        for (const rec of edgeMap.values()) {
          if (rec.steepCount > 0 && rec.walkCount > 0) {
            const avgY = (rec.a[1] + rec.b[1]) * 0.5;
            if (Math.abs(avgY - footY) <= 1.5) {
              segs.push([[rec.a[0], rec.a[2]], [rec.b[0], rec.b[2]]]);
            }
          }
        }
      }
    }
    return segs;
  }

  // Re-ground routes, art, vfx, storyNodes & enemies onto updated terrain elevations
  function regroundEntitiesOnTerrain(data) {
    const compiled = compileTerrain(data, { force: true });
    if (!compiled.surfaces.length) return data;
    const snapPt = (x, z, curY = 0) => {
      const hit = sampleSurfaceAt(data, x, z, curY, { compiled, stepHeight: 1.5, allowDrop: true });
      return hit && hit.walkable ? Number(hit.y.toFixed(3)) : curY;
    };
    for (const rt of data.routes || []) {
      if (!Array.isArray(rt.points)) continue;
      for (const p of rt.points) {
        if (!Array.isArray(p) || p.length < 2) continue;
        const y = snapPt(p[0], p[1], Number.isFinite(p[2]) ? p[2] : 0);
        if (p.length >= 3) p[2] = y;
      }
    }
    for (const obj of data.objects || []) {
      if (!obj.surfaceId || obj.groundSnap === false || !obj.points?.length) continue;
      const b = root.WorkbenchGeometry.boxOf(obj.points);
      const hit = sampleAllLayersAt(data, (b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2, { compiled }).find(h => h.surfaceId === obj.surfaceId);
      if (hit) obj.elevation = Number(hit.y.toFixed(3));
    }
    for (const item of data.art || []) {
      if (item?.groundSnap === false || !Array.isArray(item?.position)) continue;
      item.position[2] = snapPt(item.position[0], item.position[1], item.position[2] || 0);
    }
    for (const item of data.vfx || []) {
      if (item?.groundSnap === false || !Array.isArray(item?.position)) continue;
      item.position[2] = snapPt(item.position[0], item.position[1], item.position[2] || 0);
    }
    for (const node of data.storyNodes || []) {
      if (!Array.isArray(node?.position)) continue;
      node.position[2] = snapPt(node.position[0], node.position[1], node.position[2] || 0);
    }
    for (const enemy of data.enemies || []) {
      if (!Array.isArray(enemy?.center)) continue;
      if (enemy.surfaceId || !(data.rooms || []).some(r => r.id === enemy.roomId)) {
        enemy.elevation = snapPt(enemy.center[0], enemy.center[1], enemy.elevation || 0);
      }
    }
    return data;
  }

  // Interactive & AI terrain editing with automatic route/entity re-grounding
  function remapTerrainEdges(surface, sourceIndices) {
    const prev = surface.edgeOverrides;
    if (!prev) return;
    const byIndex = Array.isArray(prev)
      ? Object.fromEntries(prev.map((v, i) => [v?.edgeIndex ?? v?.edge ?? v?.index ?? i, v]))
      : prev;
    const next = {};
    sourceIndices.forEach((old, i) => {
      const v = byIndex[old];
      if (v) next[i] = typeof v === 'string' ? v : { ...v, edgeIndex: i };
    });
    surface.edgeOverrides = next;
  }

  function applyTerrainEdit(data, op) {
    if (!data || !op || typeof op !== 'object') return { ok: false, message: 'Invalid terrain edit op' };
    if (!data.terrain || typeof data.terrain !== 'object') data.terrain = { surfaces: [], splines: [] };
    if (!Array.isArray(data.terrain.surfaces)) data.terrain.surfaces = [];
    if (!Array.isArray(data.terrain.splines)) data.terrain.splines = [];
    const surfaces = data.terrain.surfaces;
    const findS = id => surfaces.find(s => s.id === id);

    if (op.type === 'add_surface' && op.surface) {
      surfaces.push(JSON.parse(JSON.stringify(op.surface)));
    } else if (op.type === 'remove_surface' && op.id) {
      data.terrain.surfaces = surfaces.filter(s => s.id !== op.id);
    } else if (op.type === 'update_surface' && op.id && op.set) {
      const s = findS(op.id);
      if (!s) return { ok: false, message: `Terrain surface not found: ${op.id}` };
      Object.assign(s, JSON.parse(JSON.stringify(op.set)));
    } else if (op.type === 'move_vertex' && op.id && Number.isInteger(op.vertexIndex) && Array.isArray(op.point)) {
      const s = findS(op.id);
      if (!s || !Array.isArray(s.points) || !s.points[op.vertexIndex]) return { ok: false, message: 'Vertex not found' };
      const prev = s.points[op.vertexIndex];
      for (const v of s.mesh?.vertices || []) {
        if (Math.hypot(v[0] - prev[0], v[2] - prev[1]) < 0.001) {
          v[0] = op.point[0]; v[2] = op.point[1];
          if (Number.isFinite(op.point[2])) v[1] = op.point[2];
        }
      }
      s.points[op.vertexIndex] = op.point.slice();
    } else if (op.type === 'insert_vertex' && op.id && Number.isInteger(op.edgeIndex) && Array.isArray(op.point)) {
      const s = findS(op.id);
      if (!s || !Array.isArray(s.points) || s.points.length < 3) return { ok: false, message: 'Polygon surface not found' };
      const idx = ((op.edgeIndex % s.points.length) + s.points.length) % s.points.length;
      const a = s.points[idx], b = s.points[(idx + 1) % s.points.length];
      const point = op.point.slice();
      if (point.length === 2 && (Number.isFinite(a[2]) || Number.isFinite(b[2]))) {
        point.push(((a[2] ?? s.elevation ?? 0) + (b[2] ?? s.elevation ?? 0)) / 2);
      }
      s.points.splice(idx + 1, 0, point);
      remapTerrainEdges(s, s.points.map((_, i) => i > idx ? i - 1 : i));
    } else if (op.type === 'delete_vertex' && op.id && Number.isInteger(op.vertexIndex)) {
      const s = findS(op.id);
      if (!s || !Array.isArray(s.points) || s.points.length <= 3) return { ok: false, message: 'Polygon needs at least 3 vertices' };
      if (op.vertexIndex < 0 || op.vertexIndex >= s.points.length) return { ok: false, message: 'Vertex out of range' };
      s.points.splice(op.vertexIndex, 1);
      remapTerrainEdges(s, s.points.map((_, i) => i >= op.vertexIndex ? i + 1 : i));
    } else if (op.type === 'transform_surface' && op.id) {
      const s = findS(op.id);
      if (!s) return { ok: false, message: `Terrain surface not found: ${op.id}` };
      transformSurface(s, op);
    } else if (op.type === 'brush_modify' && op.id && Array.isArray(op.at)) {
      const s = findS(op.id);
      if (!s || !Array.isArray(s.points) || s.points.length < 3) return { ok: false, message: 'Polygon surface not found' };
      brushModifySurface(s, { x: op.at[0], z: op.at[1], radius: op.radius || 3.0, mode: op.mode || 'add' });
    } else if (op.type === 'set_edge_override' && op.id && Number.isInteger(op.edgeIndex)) {
      const s = findS(op.id);
      if (!s) return { ok: false, message: `Terrain surface not found: ${op.id}` };
      if (!s.edgeOverrides || Array.isArray(s.edgeOverrides)) {
        const map = {};
        if (Array.isArray(s.edgeOverrides)) {
          s.edgeOverrides.forEach((ov, idx) => { if (ov) map[String(ov.edgeIndex ?? idx)] = ov; });
        }
        s.edgeOverrides = map;
      }
      if (!op.override) delete s.edgeOverrides[String(op.edgeIndex)];
      else s.edgeOverrides[String(op.edgeIndex)] = { ...op.override };
    } else if (op.type === 'sculpt_elevation' && Array.isArray(op.at)) {
      const [cx, cz] = op.at;
      const radius = Math.max(1, Number(op.radius) || 5);
      const delta = Number(op.delta) || 0;
      const targetS = op.id ? [findS(op.id)].filter(Boolean) : surfaces;
      for (const s of targetS) {
        if (s.mesh?.vertices) {
          for (const v of s.mesh.vertices) {
            const d = Math.hypot(v[0] - cx, v[2] - cz);
            if (d < radius) v[1] += delta * Math.cos(d / radius * Math.PI / 2) ** 2;
          }
        } else if (s.heightfield && Array.isArray(s.heightfield.heights)) {
          const hf = s.heightfield;
          const ox = hf.origin?.[0] || 0, oz = hf.origin?.[1] || 0, cs = hf.cellSize || 2;
          for (let r = 0; r < hf.rows; r++) {
            for (let c = 0; c < hf.cols; c++) {
              const d = Math.hypot(ox + c * cs - cx, oz + r * cs - cz);
              if (d < radius) {
                const w = Math.cos((d / radius) * Math.PI * 0.5);
                hf.heights[r * hf.cols + c] = Number(((hf.heights[r * hf.cols + c] || 0) + delta * w * w).toFixed(3));
              }
            }
          }
        } else if (s.elevationProfile || s.points?.every(p => !Number.isFinite(p[2]))) {
          s.elevationProfile ||= { baseY: s.elevation || 0, noiseAmp: 0 };
          if (!Array.isArray(s.elevationProfile.bumps)) s.elevationProfile.bumps = [];
          s.elevationProfile.bumps.push({ at: [cx, cz], radius, height: delta });
        } else if (Array.isArray(s.points)) {
          const base = Number.isFinite(s.elevation) ? s.elevation : 0;
          for (const p of s.points) {
            const d = Math.hypot(p[0] - cx, p[1] - cz);
            if (d < radius) {
              const w = Math.cos((d / radius) * Math.PI * 0.5);
              p[2] = Number(((Number.isFinite(p[2]) ? p[2] : base) + delta * w * w).toFixed(3));
            }
          }
        }
      }
    } else if (op.type === 'add_spline' && op.spline) {
      data.terrain.splines.push(JSON.parse(JSON.stringify(op.spline)));
    } else {
      return { ok: false, message: `Unsupported terrain edit: ${op.type}` };
    }

    regroundEntitiesOnTerrain(data);
    if (root.WorkbenchGeometry?.ensureBoundsCover) root.WorkbenchGeometry.ensureBoundsCover(data);
    return { ok: true, compiled: compileTerrain(data, { force: true }) };
  }

  function validateTerrain(data, ctx = {}) {
    const errors = [], warnings = [];
    const terrain = data?.terrain;
    if (terrain === undefined) return { errors, warnings };
    if (!terrain || typeof terrain !== 'object' || Array.isArray(terrain)) {
      errors.push({ code: 'terrain-invalid', id: 'terrain', msg: 'data.terrain 必须是对象' });
      return { errors, warnings };
    }
    const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]*$/;
    const ids = ctx.ids instanceof Set ? ctx.ids : new Set();
    const surfaces = Array.isArray(terrain.surfaces) ? terrain.surfaces : [];
    for (let i = 0; i < surfaces.length; i++) {
      const s = surfaces[i];
      if (!s || typeof s !== 'object') {
        errors.push({ code: 'terrain-surface-invalid', id: `terrain.surfaces[${i}]`, msg: '地形面必须是对象' });
        continue;
      }
      const sid = s.id;
      if (typeof sid !== 'string' || !ID_RE.test(sid)) errors.push({ code: 'id-invalid', id: sid, msg: `地形面 id 非法: ${sid}` });
      else if (ids.has(sid)) errors.push({ code: 'id-dup', id: sid, msg: `地形面 ID 重复: ${sid}` });
      else ids.add(sid);
      if (s.kind !== undefined && !SURFACE_KINDS.includes(s.kind)) {
        errors.push({ code: 'terrain-kind-invalid', id: sid, msg: `地形面 ${sid}: 未知 kind=${s.kind}` });
      }
      if (s.borderStyle !== undefined && !BORDER_STYLES.includes(s.borderStyle)) {
        errors.push({ code: 'terrain-border-invalid', id: sid, msg: `地形面 ${sid}: 未知 borderStyle=${s.borderStyle}` });
      }
      const hasMesh = s.mesh && Array.isArray(s.mesh.vertices) && Array.isArray(s.mesh.triangles);
      const hasHf = s.heightfield && Array.isArray(s.heightfield.heights);
      const hasPts = Array.isArray(s.points) && s.points.length >= 3;
      if (!hasMesh && !hasHf && !hasPts) {
        errors.push({ code: 'terrain-geometry-empty', id: sid, msg: `地形面 ${sid}: 必须提供 points(>=3)、heightfield 或 mesh` });
      }
      if (hasHf) {
        const expect = (s.heightfield.cols || 0) * (s.heightfield.rows || 0);
        if (expect < 4 || s.heightfield.heights.length < expect) {
          errors.push({ code: 'terrain-heightfield-size', id: sid, msg: `地形面 ${sid}: heightfield.heights 长度不足 ${expect}` });
        }
      }
      if (hasMesh) {
        const vLen = s.mesh.vertices.length;
        for (const t of s.mesh.triangles) {
          if (!Array.isArray(t) || t.length !== 3 || t.some(idx => !Number.isInteger(idx) || idx < 0 || idx >= vLen)) {
            errors.push({ code: 'terrain-mesh-index', id: sid, msg: `地形面 ${sid}: mesh.triangles 存在越界索引` });
            break;
          }
        }
      }
    }
    const splines = Array.isArray(terrain.splines) ? terrain.splines : [];
    for (let i = 0; i < splines.length; i++) {
      const sp = splines[i];
      if (!sp || typeof sp !== 'object') continue;
      if (typeof sp.id === 'string' && ID_RE.test(sp.id)) {
        if (ids.has(sp.id)) errors.push({ code: 'id-dup', id: sp.id, msg: `地形样条 ID 重复: ${sp.id}` });
        else ids.add(sp.id);
      }
      if (!Array.isArray(sp.points) || sp.points.length < 2) {
        errors.push({ code: 'terrain-spline-points', id: sp.id || `splines[${i}]`, msg: '地形样条至少需要 2 个控制点' });
      }
    }
    if (!errors.length && surfaces.length) {
      const compiled = compileTerrain(data);
      const rooms = data.rooms || [];
      const mainRoute = (data.routes || []).find(r => r.kind === 'main');
      if (mainRoute && Array.isArray(mainRoute.points)) {
        for (let i = 0; i < mainRoute.points.length; i++) {
          const p = mainRoute.points[i];
          const inRoom = rooms.some(r => Array.isArray(r.points) && r.points.length >= 3 && pointInPoly2D(p, r.points));
          if (inRoom) continue;
          const hasExplicitY = Number.isFinite(p[2]);
          const hit = sampleSurfaceAt(data, p[0], p[1], hasExplicitY ? p[2] : 999, { compiled, stepHeight: hasExplicitY ? 1.8 : 999, allowDrop: true });
          if (!hit || !hit.walkable) {
            warnings.push({ code: 'terrain-route-off-surface', id: mainRoute.id, msg: `主路线 ${mainRoute.id} 第 ${i + 1} 个点 (${p[0]}, ${p[1]}) 未落在可行走地形或房间上` });
            break;
          }
        }
      }
    }
    return { errors, warnings };
  }

  function transformSurface(surface, { dx = 0, dz = 0, dy = 0, rotateDeg = 0, pivot = null } = {}) {
    if (!surface) return surface;
    const rad = (Number(rotateDeg) || 0) * Math.PI / 180;
    const cos = Math.cos(rad), sin = Math.sin(rad);
    const hasRot = Math.abs(rad) > 1e-6;
    let px = 0, pz = 0;
    if (Array.isArray(pivot) && pivot.length >= 2) {
      px = Number(pivot[0]) || 0; pz = Number(pivot[1]) || 0;
    } else if (Array.isArray(surface.points) && surface.points.length) {
      px = surface.points.reduce((s, p) => s + p[0], 0) / surface.points.length;
      pz = surface.points.reduce((s, p) => s + p[1], 0) / surface.points.length;
    } else if (surface.mesh?.vertices?.length) {
      px = surface.mesh.vertices.reduce((s, v) => s + v[0], 0) / surface.mesh.vertices.length;
      pz = surface.mesh.vertices.reduce((s, v) => s + v[2], 0) / surface.mesh.vertices.length;
    }
    const xform2 = (x, z) => {
      let rx = x, rz = z;
      if (hasRot) {
        const lx = x - px, lz = z - pz;
        rx = px + lx * cos - lz * sin;
        rz = pz + lx * sin + lz * cos;
      }
      return [Number((rx + dx).toFixed(3)), Number((rz + dz).toFixed(3))];
    };
    if (Array.isArray(surface.points)) {
      surface.points = surface.points.map(p => {
        const [nx, nz] = xform2(p[0], p[1]);
        return p.length >= 3 && Number.isFinite(p[2]) ? [nx, nz, Number((p[2] + dy).toFixed(3))] : [nx, nz];
      });
    }
    if (Number.isFinite(surface.elevation) && dy) {
      surface.elevation = Number((surface.elevation + dy).toFixed(3));
    }
    if (surface.elevationProfile && typeof surface.elevationProfile === 'object') {
      const prof = surface.elevationProfile;
      if (dy) prof.baseY = Number(((Number(prof.baseY) || 0) + dy).toFixed(3));
      [prof.originX, prof.originZ] = xform2(prof.originX || 0, prof.originZ || 0);
      if (hasRot) {
        const sx = prof.slopeX || 0, sz = prof.slopeZ || 0;
        prof.slopeX = sx * cos - sz * sin;
        prof.slopeZ = sx * sin + sz * cos;
      }
      if (Array.isArray(prof.origin) && (dx || dz)) prof.origin = xform2(prof.origin[0], prof.origin[1]);
      if (Array.isArray(prof.bumps)) {
        for (const b of prof.bumps) {
          if (Array.isArray(b?.at)) b.at = xform2(b.at[0], b.at[1]);
        }
      }
      if (Array.isArray(prof.flatZones)) {
        for (const fz of prof.flatZones) {
          if (Array.isArray(fz?.at)) fz.at = xform2(...fz.at);
          if (dy) fz.y = (fz.y || 0) + dy;
          if (Array.isArray(fz?.center)) fz.center = xform2(fz.center[0], fz.center[1]);
          if (dy && Number.isFinite(fz?.elevation)) fz.elevation = Number((fz.elevation + dy).toFixed(3));
        }
      }
    }
    if (surface.heightfield && Array.isArray(surface.heightfield.heights)) {
      if (!surface.heightfield.origin) surface.heightfield.origin = [0, 0];
      if (Array.isArray(surface.heightfield.origin)) {
        surface.heightfield.origin = [
          Number(((surface.heightfield.origin[0] || 0) + dx).toFixed(3)),
          Number(((surface.heightfield.origin[1] || 0) + dz).toFixed(3)),
        ];
      }
      if (dy) {
        surface.heightfield.heights = surface.heightfield.heights.map(h => Number(((Number(h) || 0) + dy).toFixed(3)));
      }
    }
    if (surface.mesh && Array.isArray(surface.mesh.vertices)) {
      surface.mesh.vertices = surface.mesh.vertices.map(v => {
        const [nx, nz] = xform2(v[0], v[2]);
        return [nx, Number(((Number(v[1]) || 0) + dy).toFixed(3)), nz];
      });
    }
    return surface;
  }

  // Brush-style organic shape expansion ('add') or carving ('erase') on a freeform terrain polygon.
  // Subdivides nearby edges so the contour smoothly wraps around the circular brush radius without self-intersections.
  function brushModifySurface(surface, { x, z, radius = 3.0, mode = 'add' } = {}) {
    if (!surface || !Array.isArray(surface.points) || surface.points.length < 3) return surface;
    const R = Math.max(0.8, Math.min(24, Number(radius) || 3.0));
    const maxSeg = Math.max(0.8, Math.min(2.2, R * 0.65));
    // 1) Subdivide any edge near the brush so vertices have enough resolution to sculpt organically
    const dense = [], sources = [];
    const pts = surface.points;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      dense.push(a.slice()); sources.push(i);
      const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const d = distToPolyline2D(x, z, [a, b]);
      if (d < R * 1.6 && segLen > maxSeg) {
        const steps = Math.min(8, Math.ceil(segLen / maxSeg));
        for (let k = 1; k < steps; k++) {
          const t = k / steps;
          const np = [
            Number((a[0] + (b[0] - a[0]) * t).toFixed(3)),
            Number((a[1] + (b[1] - a[1]) * t).toFixed(3)),
          ];
          if (Number.isFinite(a[2]) && Number.isFinite(b[2])) np.push(Number((a[2] + (b[2] - a[2]) * t).toFixed(3)));
          dense.push(np); sources.push(i);
        }
      }
    }
    // 2) Compute signed area for outward direction & polygon centroid fallback
    let area2 = 0, cx = 0, cz = 0;
    for (let i = 0; i < dense.length; i++) {
      const a = dense[i], b = dense[(i + 1) % dense.length];
      area2 += a[0] * b[1] - b[0] * a[1];
      cx += a[0]; cz += a[1];
    }
    cx /= dense.length; cz /= dense.length;
    const isCCW = area2 >= 0;

    // 3) Displace vertices inside the brush radius radially outward ('add') or inward ('erase')
    const out = dense.map((p, i) => {
      const dx = p[0] - x, dz = p[1] - z;
      const dist = Math.hypot(dx, dz);
      if (dist >= R * 1.15) return p;
      const prev = dense[(i - 1 + dense.length) % dense.length];
      const next = dense[(i + 1) % dense.length];
      const tx = next[0] - prev[0], tz = next[1] - prev[1];
      const tLen = Math.hypot(tx, tz) || 1;
      // Local outward normal at vertex i
      let nx = isCCW ? (tz / tLen) : (-tz / tLen);
      let nz = isCCW ? (-tx / tLen) : (tx / tLen);
      const strength = Math.cos(Math.min(1, dist / (R * 1.15)) * Math.PI * 0.5);
      const pushDist = R * 0.45 * strength;
      let mx, mz;
      if (mode === 'erase') {
        // Push away from brush center toward polygon interior
        const inX = cx - p[0], inZ = cz - p[1];
        const inLen = Math.hypot(inX, inZ) || 1;
        let dirX = -nx * 0.65 + (inX / inLen) * 0.35;
        let dirZ = -nz * 0.65 + (inZ / inLen) * 0.35;
        const dLen = Math.hypot(dirX, dirZ) || 1;
        mx = p[0] + (dirX / dLen) * pushDist;
        mz = p[1] + (dirZ / dLen) * pushDist;
      } else {
        // Push outward toward brush perimeter when brush center is outside, or along outward normal
        let dirX = nx, dirZ = nz;
        if (!pointInPoly2D([x, z], dense) && dist > 0.05) {
          const toBrushX = (x - p[0]) / dist, toBrushZ = (z - p[1]) / dist;
          dirX = nx * 0.45 + toBrushX * 0.55;
          dirZ = nz * 0.45 + toBrushZ * 0.55;
          const dLen = Math.hypot(dirX, dirZ) || 1;
          dirX /= dLen; dirZ /= dLen;
        }
        mx = p[0] + dirX * pushDist;
        mz = p[1] + dirZ * pushDist;
      }
      const res = [Number(mx.toFixed(3)), Number(mz.toFixed(3))];
      if (Number.isFinite(p[2])) res.push(p[2]);
      return res;
    });

    // 4) Lightly decimate overly close consecutive points while keeping >= 4 vertices and <= 64 vertices
    const minSpacing = Math.max(0.45, R * 0.22);
    const cleaned = [];
    for (const p of out) {
      if (!cleaned.length || Math.hypot(p[0] - cleaned[cleaned.length - 1][0], p[1] - cleaned[cleaned.length - 1][1]) >= minSpacing) {
        cleaned.push(p);
      }
    }
    if (cleaned.length >= 3) {
      if (Math.hypot(cleaned[0][0] - cleaned[cleaned.length - 1][0], cleaned[0][1] - cleaned[cleaned.length - 1][1]) < minSpacing && cleaned.length > 3) {
        cleaned.pop();
      }
      if (cleaned.length > 80) return surface;
      remapTerrainEdges(surface, cleaned.map(p => sources[out.indexOf(p)]));
      surface.points = cleaned;
    }
    return surface;
  }

  const terrainApi = {
    SURFACE_KINDS, BORDER_STYLES, SOLID_BORDER_STYLES, DROP_BORDER_STYLES, DEFAULT_SURFACE_COLORS,
    hashSeed, mulberry32, valueNoise2D, fbm2D,
    subdivideNoisyEdge, noisyPolygon, sampleCatmullRom,
    triangulatePolygon2D, evalElevationProfile,
    compileTerrain, sampleSurfaceAt, sampleAllLayersAt, buildTerrainColliders,
    regroundEntitiesOnTerrain, applyTerrainEdit, transformSurface, brushModifySurface, validateTerrain,
  };
  root.WorkbenchTerrain = terrainApi;
  if (typeof module === 'object' && module.exports) module.exports = terrainApi;
})(typeof window !== 'undefined' ? window : globalThis);


/* === unified-spatial.js === */
/* Authoritative shared spatial surface, blocker, multi-layer navigation (A*), and
   terrain+room dynamic reachability engine. Single source of truth for First-Person,
   Isometric ARPG, NPC pathing, Design Critic, and Standalone HTML playtest. */
(root => {
  'use strict';

  function polyCenter2D(pts) {
    if (!Array.isArray(pts) || !pts.length) return [0, 0];
    let sx = 0, sz = 0;
    for (const p of pts) { sx += p[0]; sz += p[1]; }
    return [sx / pts.length, sz / pts.length];
  }

  function segDist2D(px, pz, ax, az, bx, bz) {
    const abx = bx - ax, abz = bz - az;
    const lenSq = abx * abx + abz * abz;
    if (lenSq < 1e-10) return Math.hypot(px - ax, pz - az);
    const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
    return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
  }

  function segCross2D(a, b, c, d) {
    const ccw = (p, q, r) => (r[1] - p[1]) * (q[0] - p[0]) > (q[1] - p[1]) * (r[0] - p[0]);
    return ccw(a, c, d) !== ccw(b, c, d) && ccw(a, b, c) !== ccw(a, b, d);
  }

  function segToSegDist2D(a, b, c, d) {
    if (segCross2D(a, b, c, d)) return 0;
    return Math.min(
      segDist2D(a[0], a[1], c[0], c[1], d[0], d[1]),
      segDist2D(b[0], b[1], c[0], c[1], d[0], d[1]),
      segDist2D(c[0], c[1], a[0], a[1], b[0], b[1]),
      segDist2D(d[0], d[1], a[0], a[1], b[0], b[1])
    );
  }

  function segmentBlocked(ax, az, bx, bz, blockers, radius = 0.28) {
    const a = [ax, az], b = [bx, bz];
    const minX = Math.min(ax, bx) - radius - 0.05;
    const maxX = Math.max(ax, bx) + radius + 0.05;
    const minZ = Math.min(az, bz) - radius - 0.05;
    const maxZ = Math.max(az, bz) + radius + 0.05;
    for (let i = 0; i < blockers.length; i++) {
      const seg = blockers[i];
      const p = seg[0], q = seg[1];
      if (Math.max(p[0], q[0]) < minX || Math.min(p[0], q[0]) > maxX ||
          Math.max(p[1], q[1]) < minZ || Math.min(p[1], q[1]) > maxZ) continue;
      if (segToSegDist2D(a, b, p, q) < radius) return true;
    }
    return false;
  }

  // Return ALL distinct walkable height layers at (x, z) across BOTH rooms and terrain surfaces.
  function sampleAllWalkableLayersAt(data, x, z, opts = {}) {
    const G = root.WorkbenchGeometry;
    const T = root.WorkbenchTerrain;
    const layers = [];
    const floors = data?.floors || [];
    const elevMap = new Map(floors.map(f => [f.id, Number.isFinite(f.elevation) ? f.elevation : 0]));
    const compiled = opts.compiled || (T && data?.terrain?.surfaces?.length ? T.compileTerrain(data) : null);

    // 1) Terrain surfaces (every walkable layer at (x, z))
    if (T && compiled?.surfaces?.length) {
      for (const h of T.sampleAllLayersAt(data, x, z, { compiled })) {
        layers.push({ y: h.y, kind: 'terrain', id: h.surfaceId, surfaceId: h.surfaceId, surfaceKind: h.surfaceKind, layer: h.layer, floorId: null, roomId: null, walkable: true });
      }
    }

    // 2) Room floors (all floors, respecting stair/ladder cutouts if provided)
    const openingsByFloor = opts.openingsByFloor || (G?.collectFloorOpenings ? G.collectFloorOpenings(data) : null);
    for (const r of data?.rooms || []) {
      if (!Array.isArray(r.points) || r.points.length < 3) continue;
      if (!G.pointInPolygon([x, z], r.points)) continue;
      const ops = openingsByFloor?.get(r.floorId);
      if (ops && ops.some(op => op.points?.length >= 3 && G.pointInPolygon([x, z], op.points))) continue;
      const y = elevMap.get(r.floorId) ?? 0;
      layers.push({ y, kind: 'room', id: r.id, roomId: r.id, floorId: r.floorId, surfaceId: null, layer: 0, walkable: true });
    }

    layers.sort((a, b) => a.y - b.y);
    // Deduplicate overlapping room + terrain at nearly identical height (prefer room when within 0.22m for doorway semantics)
    const dedup = [];
    for (const l of layers) {
      const prev = dedup[dedup.length - 1];
      if (prev && Math.abs(l.y - prev.y) < 0.22) {
        if (l.kind === 'room' && prev.kind === 'terrain') dedup[dedup.length - 1] = { ...l, surfaceId: prev.surfaceId };
        else if (prev.kind === 'room' && l.kind === 'terrain') prev.surfaceId = l.surfaceId;
      } else {
        dedup.push(l);
      }
    }
    return dedup;
  }

  // Authoritative unified ground query across stairs, terrain surfaces, standable objects, and rooms.
  function sampleUnifiedGround(data, x, z, curFootY = 0, opts = {}) {
    const G = root.WorkbenchGeometry;
    const T = root.WorkbenchTerrain;
    const pm = G?.normalizePlayerMetrics ? G.normalizePlayerMetrics(data?.meta?.player) : { stepHeight: 0.45 };
    const stepUp = Number.isFinite(opts.stepHeight) ? opts.stepHeight : Math.max(pm.stepHeight || 0.35, 0.45);
    const allowDrop = opts.allowDrop !== false;
    const maxDrop = Number.isFinite(opts.maxDrop) ? opts.maxDrop : Infinity;
    const compiled = opts.compiled || (T && data?.terrain?.surfaces?.length ? T.compileTerrain(data) : null);

    let best = null;
    let bestDiff = Infinity;
    let bestBelow = null;

    // 1) Terrain & Room layers
    const layers = sampleAllWalkableLayersAt(data, x, z, { compiled, openingsByFloor: opts.openingsByFloor });
    for (const l of layers) {
      if (l.y <= curFootY + stepUp + 0.08) {
        const d = Math.abs(l.y - curFootY);
        if (d < bestDiff) { bestDiff = d; best = l; }
        if (allowDrop && (curFootY - l.y) <= maxDrop && (!bestBelow || l.y > bestBelow.y)) {
          bestBelow = l;
        }
      }
    }

    // 2) Standable static/stateful objects
    const overrides = opts.overrides || {};
    for (const obj of opts.skipObjects ? [] : data?.objects || []) {
      // Prefilter never-standable cover/props before resolveRuntimeObject (which would
      // otherwise run a terrain ground-snap raycast for every sample point just to be discarded).
      if (obj.walkable === false && !(Array.isArray(obj.states) && obj.states.some(s => s && s.walkable === true))) continue;
      const rt = G?.resolveRuntimeObject ? G.resolveRuntimeObject(data, obj, { overrides, liveCrates: opts.liveCrates }) : null;
      if (!rt || !rt.present || !rt.isStandable || !rt.points?.length) continue;
      if (rt.topY > curFootY + stepUp + 0.06) continue;
      if (!G.pointInPolygon([x, z], rt.points)) continue;
      const d = Math.abs(rt.topY - curFootY);
      const hit = { y: rt.topY, kind: 'object', id: obj.id, surfaceId: obj.id, roomId: null, floorId: rt.floorId, walkable: true };
      if (d < bestDiff) { bestDiff = d; best = hit; }
      if (allowDrop && (curFootY - rt.topY) <= maxDrop && (!bestBelow || rt.topY > bestBelow.y)) bestBelow = hit;
    }

    if (best && bestDiff <= stepUp + 0.08 && curFootY - best.y <= maxDrop) return best;
    if (bestBelow) return bestBelow;
    if (best && best.y >= curFootY) return best;
    // Check if steep terrain blocked this spot
    if (T && compiled?.surfaces?.length) {
      const th = T.sampleSurfaceAt(data, x, z, curFootY, { compiled, stepHeight: stepUp, allowDrop });
      if (th && th.blockedBySteep) return { y: curFootY, kind: 'cliff', id: null, walkable: false, blockedBySteep: true };
    }
    return null;
  }

  // Footprint segments for solid procedural art. Supports matching square/rectangular
  // boxes (collision.size [sx, sz] or [sx, sy, sz], optional offset [dx, dz] and yaw in
  // radians), local-offset polygons (collision.points), or legacy radius octagons.
  // Instanced scatter groups never create a phantom collider at item.position.
  function collectArtBlockers(data, footY = 0, opts = {}) {
    const playerH = Number.isFinite(opts.playerHeight) ? opts.playerHeight : 1.8;
    const stepH = Number.isFinite(opts.stepHeight) ? opts.stepHeight : 0.45;
    const segs = [];
    for (const item of data?.art || []) {
      if (!item?.collision?.solid || item.visible === false || item.kind === 'scatter' || !Array.isArray(item.position)) continue;
      const [ax, az, ay = 0] = item.position;
      const c = item.collision;
      const h = Number(c.height) || (Array.isArray(c.size) && c.size.length >= 3 ? Number(c.size[1]) : 0) || 2.5;
      if (ay >= footY + playerH - 0.1 || ay + h <= footY + stepH + 0.04) continue;
      let pts = null;
      if (Array.isArray(c.points) && c.points.length >= 3 && c.points.every(p => Array.isArray(p) && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1])))) {
        pts = c.points.map(p => [ax + Number(p[0]), az + Number(p[1])]);
      } else {
        const sz = Array.isArray(c.size) ? c.size : null;
        const sxRaw = sz ? Number(sz[0]) : Number(c.width);
        const szRaw = sz ? Number(sz.length >= 3 ? sz[2] : sz[1]) : Number(c.depth);
        if (Number.isFinite(sxRaw) && sxRaw > 0.05 && Number.isFinite(szRaw) && szRaw > 0.05) {
          const ox = Number(c.offset?.[0]) || 0, oz = Number(c.offset?.[1]) || 0;
          const yaw = Number(c.yaw) || 0, cos = Math.cos(yaw), sin = Math.sin(yaw);
          pts = [[-sxRaw / 2, -szRaw / 2], [sxRaw / 2, -szRaw / 2], [sxRaw / 2, szRaw / 2], [-sxRaw / 2, szRaw / 2]]
            .map(([lx, lz]) => [ax + ox + lx * cos - lz * sin, az + oz + lx * sin + lz * cos]);
        } else {
          const r = Math.max(0.35, Number(c.radius) || 0.9);
          pts = Array.from({ length: 8 }, (_, i) => [ax + Math.cos(i * Math.PI / 4) * r, az + Math.sin(i * Math.PI / 4) * r]);
        }
      }
      for (let i = 0; i < pts.length; i++) segs.push([pts[i], pts[(i + 1) % pts.length]]);
    }
    return segs;
  }

  // Authoritative unified 2D blocker collector at elevation footY across rooms, doors, objects, solid art, and terrain.
  function collectUnifiedBlockers(data, footY = 0, opts = {}) {
    const G = root.WorkbenchGeometry;
    const T = root.WorkbenchTerrain;
    const overrides = opts.overrides || {};
    const pm = G?.normalizePlayerMetrics ? G.normalizePlayerMetrics(data?.meta?.player) : { height: 1.8, stepHeight: 0.4 };
    const playerH = Number.isFinite(opts.playerHeight) ? opts.playerHeight : (pm.height || 1.8);
    const stepH = Number.isFinite(opts.stepHeight) ? opts.stepHeight : Math.max(pm.stepHeight || 0.35, 0.45);
    const floors = data?.floors || [];
    const elevMap = new Map(floors.map(f => [f.id, Number.isFinite(f.elevation) ? f.elevation : 0]));
    const rooms = (data?.rooms || []).filter(r => Array.isArray(r.points) && r.points.length >= 3);
    const segs = [];

    // 1) Room walls across ALL floors overlapping [footY - 0.5, footY + playerH] vertically
    const roomsByFloor = new Map();
    for (const r of rooms) {
      if (!roomsByFloor.has(r.floorId)) roomsByFloor.set(r.floorId, []);
      roomsByFloor.get(r.floorId).push(r);
    }
    const stairs = data?.stairs || [];
    const ramps = [];
    for (const st of stairs) {
      const rmp = G?.resolveStairRamp ? G.resolveStairRamp(st, roomsByFloor, id => elevMap.get(id) ?? 0) : null;
      if (rmp) ramps.push(rmp);
    }
    for (const f of floors) {
      const fElev = elevMap.get(f.id) ?? 0;
      const fh = f.height > 0 ? f.height : 3.2;
      if (footY + playerH <= fElev + 0.1 || footY >= fElev + fh - 0.15) continue;
      const fRooms = roomsByFloor.get(f.id) || [];
      if (!fRooms.length) continue;
      const fDoors = (data?.doors || []).filter(d => d.floorId === f.id && d.points?.length === 2);
      const openDoors = fDoors.filter(d => (overrides[d.id] ?? d.initial ?? 'open') !== 'closed' || opts.ignoreClosedDoors);
      const wallHeightOf = r => G.resolveRoomWallHeight(r, fh);
      const stairMouths = [];
      for (const rmp of ramps) {
        if (rmp.lowFloorId === f.id) stairMouths.push({ pt: rmp.lowEdge, mouth: rmp.lowMouth });
        if (rmp.upperFloorId === f.id) stairMouths.push({ pt: rmp.highEdge, mouth: rmp.highMouth });
      }
      for (const run of G.wallRuns(fRooms, wallHeightOf, { floorHeight: fh })) {
        if (run.height <= 0.4) continue;
        // Respect vertical wall span
        if (fElev + run.height <= footY + stepH + 0.04) continue;
        for (const [p, q] of G.wallSpans(run.a, run.b, openDoors)) {
          const blocksMouth = stairMouths.some(m =>
            segDist2D(m.pt[0], m.pt[1], p[0], p[1], q[0], q[1]) <= 0.25 &&
            segDist2D(m.mouth[0], m.mouth[1], p[0], p[1], q[0], q[1]) < 0.65
          );
          if (!blocksMouth) segs.push([p, q]);
        }
      }
      if (!opts.ignoreClosedDoors) {
        for (const d of fDoors) {
          if ((overrides[d.id] ?? d.initial ?? 'open') === 'closed') segs.push([d.points[0], d.points[1]]);
        }
      }
    }

    // 2) Terrain colliders (explicit walls, cliffs, railings, void boundaries, steep slopes)
    if (T && data?.terrain?.surfaces?.length) {
      const tSegs = T.buildTerrainColliders(data, footY, {
        compiled: opts.compiled,
        stepHeight: stepH,
        cliffDrop: opts.cliffDrop ?? 0.95,
        playerHeight: playerH, overrides: opts.ignoreClosedDoors ? Object.fromEntries((data.doors || []).map(d => [d.id, 'open'])) : overrides,
      });
      for (const ts of tSegs) segs.push(ts);
    }

    // 3) Solid static & stateful objects (walls, cover, obstacles — identical on terrain and in rooms!)
    for (const obj of data?.objects || []) {
      if (opts.ignoreCrateId === obj.id || (opts.excludeMovableCrates && opts.liveCrates?.has(obj.id))) continue;
      if (['floor-finish', 'floor-inlay', 'combat-space', 'roof', 'trigger-zone', 'pressure-plate', 'ladder', 'spawn', 'extract', 'goal'].includes(obj.kind)) continue;
      const rt = G?.resolveRuntimeObject ? G.resolveRuntimeObject(data, obj, { overrides, liveCrates: opts.liveCrates }) : null;
      if (!rt || !rt.present || !rt.solid || !rt.points?.length) continue;
      if (rt.baseY >= footY + playerH - 0.12 || rt.topY <= footY + stepH + 0.04) continue;
      for (let i = 0; i < rt.points.length; i++) {
        segs.push([rt.points[i], rt.points[(i + 1) % rt.points.length]]);
      }
    }

    // 4) Solid procedural art (only collision.solid === true; boxes/polygons/radius octagons)
    segs.push(...collectArtBlockers(data, footY, { playerHeight: playerH, stepHeight: stepH }));

    return segs;
  }

  const navGraphCache = new WeakMap();

  function buildSpatialNavGraph(data, opts = {}) {
    const G = root.WorkbenchGeometry;
    const T = root.WorkbenchTerrain;
    const overrides = opts.overrides || {};
    const compiled = opts.compiled || (T && data?.terrain?.surfaces?.length ? T.compileTerrain(data) : { surfaces: [], splines: [] });
    const openingsByFloor = G?.collectFloorOpenings ? G.collectFloorOpenings(data) : null;
    const pm = G?.normalizePlayerMetrics ? G.normalizePlayerMetrics(data?.meta?.player) : { radius: 0.35, stepHeight: 0.45, height: 1.8 };
    const stepH = Math.max(pm.stepHeight || 0.35, 0.45);
    const agentRadius = Number.isFinite(opts.agentRadius) ? opts.agentRadius : (pm.radius || 0.35) + 0.06;
    const floors = data.floors || [];
    const elevMap = new Map(floors.map(f => [f.id, Number.isFinite(f.elevation) ? f.elevation : 0]));

    const cacheKey = JSON.stringify({
      ov: Object.keys(overrides).sort().map(k => [k, overrides[k]]),
      ic: Boolean(opts.ignoreClosedDoors),
      gs: opts.gridStep || 0,
      agentRadius, stepH, playerHeight: pm.height, floors, rooms: data.rooms, doors: data.doors,
      objects: data.objects, art: data.art, stairs: data.stairs,
    });
    let byComp = navGraphCache.get(compiled);
    if (byComp && byComp.has(cacheKey)) return byComp.get(cacheKey);

    const blockerCache = new Map();
    const blockersAt = y => {
      const bucket = Math.round(y / 0.6) * 0.6;
      if (!blockerCache.has(bucket)) {
        blockerCache.set(bucket, collectUnifiedBlockers(data, bucket, {
          compiled, overrides, ignoreClosedDoors: opts.ignoreClosedDoors, stepHeight: stepH, playerHeight: pm.height || 1.8,
        }));
      }
      return blockerCache.get(bucket);
    };

    const canTraverseDirect = (a, b, rad = agentRadius) => {
      const dist2 = Math.hypot(b.x - a.x, b.z - a.z);
      if (dist2 < 1e-4) return Math.abs(b.y - a.y) <= stepH + 0.1;
      const dy = Math.abs(b.y - a.y);
      const maxSlopeDy = Math.max(stepH + 0.12, dist2 * 0.92 + 0.16);
      if (dy > maxSlopeDy) return false;
      if (segmentBlocked(a.x, a.z, b.x, b.z, blockersAt(a.y), rad)) return false;
      if (Math.abs(b.y - a.y) > 0.35 && segmentBlocked(a.x, a.z, b.x, b.z, blockersAt(b.y), rad)) return false;
      const steps = Math.max(1, Math.min(256, Math.ceil(dist2 / 1.25)));
      let prevY = a.y;
      for (let k = 1; k < steps; k++) {
        const t = k / steps;
        const mx = a.x + (b.x - a.x) * t, mz = a.z + (b.z - a.z) * t;
        const expectedY = a.y + (b.y - a.y) * t;
        const hit = sampleUnifiedGround(data, mx, mz, prevY, { compiled, openingsByFloor, overrides, stepHeight: Math.max(stepH, 0.75), allowDrop: true, maxDrop: 1.05 });
        if (!hit || !hit.walkable) return false;
        if (Math.abs(hit.y - prevY) > Math.max(stepH + 0.25, (dist2 / steps) * 1.05 + 0.22)) return false;
        if (Math.abs(hit.y - expectedY) > 1.25) return false;
        prevY = hit.y;
      }
      return true;
    };

    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const s of compiled.surfaces || []) {
      if (!s.bbox || !s.walkable) continue;
      minX = Math.min(minX, s.bbox.minX); maxX = Math.max(maxX, s.bbox.maxX);
      minZ = Math.min(minZ, s.bbox.minZ); maxZ = Math.max(maxZ, s.bbox.maxZ);
    }
    for (const r of data.rooms || []) {
      for (const p of r.points || []) {
        minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
        minZ = Math.min(minZ, p[1]); maxZ = Math.max(maxZ, p[1]);
      }
    }
    if (!Number.isFinite(minX)) { minX = -10; maxX = 10; minZ = -10; maxZ = 10; }
    const span = Math.max(maxX - minX, maxZ - minZ, 6);
    const cell = Number.isFinite(opts.gridStep) ? Math.max(0.8, opts.gridStep) : Math.max(1.2, Math.min(2.0, span / 34));
    const cols = Math.min(44, Math.max(2, Math.ceil((maxX - minX) / cell) + 1));
    const rows = Math.min(44, Math.max(2, Math.ceil((maxZ - minZ) / cell) + 1));
    const stepX = (maxX - minX) / Math.max(1, cols - 1);
    const stepZ = (maxZ - minZ) / Math.max(1, rows - 1);

    // Reserve indices 0 & 1 for dynamic start & goal on each query
    const nodes = [null, null];
    const adj = [[], []];
    const addNode = n => { const idx = nodes.length; nodes.push(n); adj.push([]); return idx; };
    const link = (i, j, costMul = 1) => {
      const a = nodes[i], b = nodes[j];
      const w = Math.hypot(a.x - b.x, a.z - b.z, (a.y - b.y) * 1.35) * costMul;
      adj[i].push({ to: j, w });
      adj[j].push({ to: i, w });
    };

    const cellNodes = Array.from({ length: rows }, () => Array.from({ length: cols }, () => []));
    for (let r = 0; r < rows; r++) {
      const z = minZ + r * stepZ;
      for (let c = 0; c < cols; c++) {
        const x = minX + c * stepX;
        const layers = sampleAllWalkableLayersAt(data, x, z, { compiled, openingsByFloor });
        for (const l of layers) {
          const idx = addNode({ x: Number(x.toFixed(2)), z: Number(z.toFixed(2)), y: l.y, via: l.kind, surfaceId: l.surfaceId, roomId: l.roomId, floorId: l.floorId });
          cellNodes[r][c].push(idx);
        }
      }
    }

    const dirs = [[1, 0], [0, 1], [1, 1], [1, -1]];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const listA = cellNodes[r][c];
        if (!listA.length) continue;
        for (const [dc, dr] of dirs) {
          const nr = r + dr, nc = c + dc;
          if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
          const listB = cellNodes[nr][nc];
          if (!listB.length) continue;
          for (const ia of listA) {
            for (const ib of listB) {
              if (canTraverseDirect(nodes[ia], nodes[ib], agentRadius)) link(ia, ib);
            }
          }
        }
      }
    }

    const connectPortalToGrid = idx => {
      const n = nodes[idx];
      const cc = Math.max(0, Math.min(cols - 1, Math.round((n.x - minX) / (stepX || 1))));
      const cr = Math.max(0, Math.min(rows - 1, Math.round((n.z - minZ) / (stepZ || 1))));
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const rr = cr + dr, ccc = cc + dc;
          if (rr < 0 || rr >= rows || ccc < 0 || ccc >= cols) continue;
          for (const j of cellNodes[rr][ccc]) {
            if (j === idx) continue;
            if (Math.hypot(nodes[j].x - n.x, nodes[j].z - n.z) <= Math.max(stepX, stepZ) * 2.4 && canTraverseDirect(n, nodes[j], agentRadius)) {
              link(idx, j);
            }
          }
        }
      }
    };

    const portalIds = [];
    for (const d of data.doors || []) {
      if (!d?.points || d.points.length !== 2) continue;
      const st = overrides[d.id] ?? d.initial ?? 'open';
      if (st === 'closed' && !opts.ignoreClosedDoors) continue;
      const p0 = d.points[0], p1 = d.points[1];
      const mx = (p0[0] + p1[0]) * 0.5, mz = (p0[1] + p1[1]) * 0.5;
      const dx = p1[0] - p0[0], dz = p1[1] - p0[1];
      const len = Math.hypot(dx, dz) || 1;
      const nx = dz / len, nz = -dx / len;
      const dy = elevMap.get(d.floorId) ?? 0;
      const dMid = addNode({ x: mx, z: mz, y: dy, via: 'door', doorId: d.id, floorId: d.floorId });
      portalIds.push(dMid);
      connectPortalToGrid(dMid);
      for (const sgn of [-1, 1]) {
        const sx = mx + nx * 0.72 * sgn, sz = mz + nz * 0.72 * sgn;
        const sh = sampleUnifiedGround(data, sx, sz, dy, { compiled, openingsByFloor, overrides, stepHeight: 0.9, allowDrop: true });
        if (sh && sh.walkable) {
          const sIdx = addNode({ x: sx, z: sz, y: sh.y, via: 'door-side', floorId: sh.floorId, roomId: sh.roomId, surfaceId: sh.surfaceId });
          portalIds.push(sIdx);
          if (canTraverseDirect(nodes[dMid], nodes[sIdx], agentRadius * 0.65)) link(dMid, sIdx);
          connectPortalToGrid(sIdx);
        }
      }
    }

    const roomsByFloor = new Map();
    for (const r of data.rooms || []) {
      if (!roomsByFloor.has(r.floorId)) roomsByFloor.set(r.floorId, []);
      roomsByFloor.get(r.floorId).push(r);
    }
    for (const st of data.stairs || []) {
      const ramp = G?.resolveStairRamp ? G.resolveStairRamp(st, roomsByFloor, id => elevMap.get(id) ?? 0) : null;
      if (!ramp) continue;
      const nLM = addNode({ x: ramp.lowMouth[0], z: ramp.lowMouth[1], y: ramp.lowElev, via: 'stair-entry', floorId: ramp.lowFloorId });
      const nLE = addNode({ x: ramp.lowEdge[0], z: ramp.lowEdge[1], y: ramp.lowElev, via: 'stair', floorId: ramp.lowFloorId });
      const nHE = addNode({ x: ramp.highEdge[0], z: ramp.highEdge[1], y: ramp.upperElev, via: 'stair', floorId: ramp.upperFloorId });
      const nHM = addNode({ x: ramp.highMouth[0], z: ramp.highMouth[1], y: ramp.upperElev, via: 'stair-exit', floorId: ramp.upperFloorId });
      link(nLM, nLE); link(nLE, nHE, 1.05); link(nHE, nHM);
      connectPortalToGrid(nLM); connectPortalToGrid(nHM);
      portalIds.push(nLM, nHM);
    }

    for (const s of compiled.surfaces || []) {
      if (!s.walkable || !Array.isArray(s.points) || s.points.length < 3 || !s.bbox) continue;
      const b = s.bbox;
      const cx = (b.minX + b.maxX) * 0.5, cz = (b.minZ + b.maxZ) * 0.5;
      const ch = T.sampleSurfaceAt(data, cx, cz, (b.minY + b.maxY) * 0.5, { compiled, stepHeight: 1.5, allowDrop: true });
      if (ch && ch.walkable) {
        const idx = addNode({ x: cx, z: cz, y: ch.y, via: 'terrain', surfaceId: ch.surfaceId });
        connectPortalToGrid(idx);
        portalIds.push(idx);
      }
      if (s.kind === 'bridge' || Math.min(b.maxX - b.minX, b.maxZ - b.minZ) < cell * 1.8) {
        for (const e of s.boundaryEdges || []) {
          if (e.style !== 'open') continue;
          const mx = (e.a[0] + e.b[0]) * 0.5, mz = (e.a[1] + e.b[1]) * 0.5;
          const my = (e.yA + e.yB) * 0.5;
          const ox = e.outNormal ? e.outNormal[0] : 0, oz = e.outNormal ? e.outNormal[1] : 0;
          for (const off of [-0.55, 0.55]) {
            const px = mx + ox * off, pz = mz + oz * off;
            const ph = sampleUnifiedGround(data, px, pz, my, { compiled, openingsByFloor, overrides, stepHeight: 0.85, allowDrop: true });
            if (ph && ph.walkable) {
              const pIdx = addNode({ x: px, z: pz, y: ph.y, via: 'bridge-seam', surfaceId: ph.surfaceId, roomId: ph.roomId });
              connectPortalToGrid(pIdx);
              portalIds.push(pIdx);
            }
          }
        }
      }
    }

    // Inject centerline nodes along road / cave_path splines (so narrow curved corridors never miss axis-aligned grid cells!)
    // Every edge STILL strictly verifies continuous walkable ground and unified blockers.
    for (const sp of compiled.splines || []) {
      if ((sp.kind !== 'road' && sp.kind !== 'cave_path') || !Array.isArray(sp._sampled) || sp._sampled.length < 2) continue;
      let prevIdx = -1;
      for (let si = 0; si < sp._sampled.length; si += 2) {
        const pt = sp._sampled[si];
        const sh = sampleUnifiedGround(data, pt[0], pt[1], Number.isFinite(pt[2]) ? pt[2] : 0, { compiled, openingsByFloor, overrides, stepHeight: 1.5, allowDrop: true });
        if (!sh || !sh.walkable) { prevIdx = -1; continue; }
        const pIdx = addNode({ x: Number(pt[0].toFixed(2)), z: Number(pt[1].toFixed(2)), y: sh.y, via: 'spline', surfaceId: sh.surfaceId, roomId: sh.roomId });
        connectPortalToGrid(pIdx);
        portalIds.push(pIdx);
        if (prevIdx >= 0 && canTraverseDirect(nodes[prevIdx], nodes[pIdx], agentRadius)) link(prevIdx, pIdx);
        prevIdx = pIdx;
      }
    }

    for (let i = 0; i < portalIds.length; i++) {
      for (let j = i + 1; j < portalIds.length; j++) {
        const a = nodes[portalIds[i]], b = nodes[portalIds[j]];
        if (Math.hypot(a.x - b.x, a.z - b.z) <= cell * 2.8 && canTraverseDirect(a, b, agentRadius)) {
          link(portalIds[i], portalIds[j]);
        }
      }
    }

    const graph = {
      nodes, adj, cellNodes, portalIds, minX, minZ, cols, rows, stepX, stepZ, cell,
      agentRadius, compiled, openingsByFloor, overrides, elevMap, canTraverseDirect,
    };
    if (!byComp) { byComp = new Map(); navGraphCache.set(compiled, byComp); }
    if (byComp.size > 24) byComp.clear();
    byComp.set(cacheKey, graph);
    return graph;
  }

  // Unified multi-layer A* pathfinding across freeform terrain, slopes, bridges, caves, rooms, doors, and stairs.
  function findUnifiedMultiLayerNavPath(data, start, goal, opts = {}) {
    if (!data || !start || !goal) return null;
    const graph = opts.graph || buildSpatialNavGraph(data, opts);
    const { nodes, adj, cellNodes, portalIds, minX, minZ, cols, rows, stepX, stepZ, cell, agentRadius, compiled, openingsByFloor, overrides, elevMap, canTraverseDirect } = graph;

    const startHintY = Number.isFinite(start.y) ? start.y : (start.floorId ? (elevMap.get(start.floorId) ?? 0) : 0);
    const goalHintY = Number.isFinite(goal.y) ? goal.y : (goal.floorId ? (elevMap.get(goal.floorId) ?? 0) : 0);
    const sHit = sampleUnifiedGround(data, start.x, start.z, startHintY, { compiled, openingsByFloor, overrides, stepHeight: 1.5, allowDrop: true });
    const gHit = sampleUnifiedGround(data, goal.x, goal.z, goalHintY, { compiled, openingsByFloor, overrides, stepHeight: 1.5, allowDrop: true });
    if (!sHit || !sHit.walkable || !gHit || !gHit.walkable) return null;

    const startNode = { x: start.x, z: start.z, y: sHit.y, via: 'start', surfaceId: sHit.surfaceId || null, roomId: sHit.roomId || null, floorId: sHit.floorId || null };
    const goalNode = { x: goal.x, z: goal.z, y: gHit.y, via: 'goal', surfaceId: gHit.surfaceId || null, roomId: gHit.roomId || null, floorId: gHit.floorId || null };

    if (canTraverseDirect(startNode, goalNode, agentRadius)) {
      return [startNode, goalNode];
    }

    // Find valid connections from startNode (0) and into goalNode (1) without mutating cached graph adjacency!
    const gatherConnections = ep => {
      const out = [];
      const seenIdx = new Set();
      const cc = Math.max(0, Math.min(cols - 1, Math.round((ep.x - minX) / (stepX || 1))));
      const cr = Math.max(0, Math.min(rows - 1, Math.round((ep.z - minZ) / (stepZ || 1))));
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const rr = cr + dr, ccc = cc + dc;
          if (rr < 0 || rr >= rows || ccc < 0 || ccc >= cols) continue;
          for (const j of cellNodes[rr][ccc]) {
            if (seenIdx.has(j)) continue;
            const nb = nodes[j];
            const dist = Math.hypot(nb.x - ep.x, nb.z - ep.z);
            if (dist <= Math.max(stepX, stepZ) * 2.5 && canTraverseDirect(ep, nb, agentRadius)) {
              seenIdx.add(j);
              out.push({ to: j, w: Math.hypot(nb.x - ep.x, nb.z - ep.z, (nb.y - ep.y) * 1.35) });
            }
          }
        }
      }
      for (const pid of portalIds) {
        if (seenIdx.has(pid)) continue;
        const nb = nodes[pid];
        const dist = Math.hypot(nb.x - ep.x, nb.z - ep.z);
        if (dist <= cell * 3.0 && canTraverseDirect(ep, nb, agentRadius)) {
          seenIdx.add(pid);
          out.push({ to: pid, w: Math.hypot(nb.x - ep.x, nb.z - ep.z, (nb.y - ep.y) * 1.35) });
        }
      }
      return out;
    };

    const startEdges = gatherConnections(startNode);
    const goalEdges = gatherConnections(goalNode);
    if (!startEdges.length || !goalEdges.length) return null;
    const goalNeighborMap = new Map(goalEdges.map(e => [e.to, e.w]));

    const N = nodes.length;
    const gScore = new Float64Array(N).fill(Infinity);
    const fScore = new Float64Array(N).fill(Infinity);
    const prev = new Int32Array(N).fill(-1);
    const closed = new Uint8Array(N);
    const h = i => {
      const n = i === 0 ? startNode : (i === 1 ? goalNode : nodes[i]);
      return Math.hypot(n.x - goalNode.x, n.z - goalNode.z, (n.y - goalNode.y) * 1.2);
    };
    gScore[0] = 0;
    fScore[0] = h(0);
    const open = [0];

    while (open.length) {
      let bestPos = 0;
      for (let k = 1; k < open.length; k++) {
        if (fScore[open[k]] < fScore[open[bestPos]]) bestPos = k;
      }
      const u = open[bestPos];
      open[bestPos] = open[open.length - 1];
      open.pop();
      if (u === 1) break;
      if (closed[u]) continue;
      closed[u] = 1;

      const edges = u === 0 ? startEdges : adj[u];
      for (let ei = 0; ei < edges.length; ei++) {
        const e = edges[ei];
        if (closed[e.to]) continue;
        const cand = gScore[u] + e.w;
        if (cand < gScore[e.to]) {
          prev[e.to] = u;
          gScore[e.to] = cand;
          fScore[e.to] = cand + h(e.to);
          open.push(e.to);
        }
      }
      if (u >= 2 && goalNeighborMap.has(u) && !closed[1]) {
        const cand = gScore[u] + goalNeighborMap.get(u);
        if (cand < gScore[1]) {
          prev[1] = u;
          gScore[1] = cand;
          fScore[1] = cand;
          open.push(1);
        }
      }
    }

    if (prev[1] === -1) return null;
    const rawPath = [];
    for (let cur = 1; cur !== -1; cur = prev[cur]) {
      rawPath.push(cur === 0 ? startNode : (cur === 1 ? goalNode : nodes[cur]));
    }
    rawPath.reverse();

    const smooth = [rawPath[0]];
    let i = 0;
    while (i < rawPath.length - 1) {
      let furthest = i + 1;
      for (let j = Math.min(rawPath.length - 1, i + 8); j > i + 1; j--) {
        if (rawPath[j].via === 'stair' || rawPath[j].via === 'door') continue;
        if (canTraverseDirect(rawPath[i], rawPath[j], agentRadius * 1.05)) {
          furthest = j;
          break;
        }
      }
      smooth.push(rawPath[furthest]);
      i = furthest;
    }
    return smooth;
  }

  // Unified terrain + hybrid dynamic reachability solver (never returns 0 states or fake-passes blocked terrain!).
  function analyzeUnifiedTerrainReachability(data, opts = {}) {
    const startTime = Date.now();
    const G = root.WorkbenchGeometry;
    const T = root.WorkbenchTerrain;
    const pm = G.normalizePlayerMetrics(data?.meta?.player);
    const jumpMetrics = G.measureJumpMetrics(pm);
    const compiled = T.compileTerrain(data);
    const floors = data?.floors || [];
    const elevMap = new Map(floors.map(f => [f.id, Number.isFinite(f.elevation) ? f.elevation : 0]));
    const rooms = (data?.rooms || []).filter(r => Array.isArray(r.points) && r.points.length >= 3);
    const walkableSurfaces = (compiled.surfaces || []).filter(s => s.walkable && s.bbox);
    const objects = data?.objects || [];
    const enemies = data?.enemies || [];
    const rules = G.collectTriggerRules(data);

    // 1) Resolve authoritative start point
    const mainRoute = (data?.routes || []).find(r => r.kind === 'main' && Array.isArray(r.points) && r.points.length);
    const spawnObj = objects.find(o => o.kind === 'spawn');
    const firstStory = (data?.storyNodes || [])[0];
    let startPt = null;
    if (mainRoute) {
      const p0 = mainRoute.points[0];
      startPt = { x: p0[0], z: p0[1], y: Number.isFinite(p0[2]) ? p0[2] : (elevMap.get(mainRoute.floorId) ?? 0) };
    } else if (spawnObj?.center) {
      startPt = { x: spawnObj.center[0], z: spawnObj.center[1], y: elevMap.get(spawnObj.floorId) ?? 0 };
    } else if (firstStory?.position) {
      startPt = { x: firstStory.position[0], z: firstStory.position[1], y: firstStory.position[2] ?? 0 };
    } else if (walkableSurfaces.length) {
      const b = walkableSurfaces[0].bbox;
      startPt = { x: (b.minX + b.maxX) * 0.5, z: (b.minZ + b.maxZ) * 0.5, y: (b.minY + b.maxY) * 0.5 };
    } else if (rooms.length) {
      const c = polyCenter2D(rooms[0].points);
      startPt = { x: c[0], z: c[1], y: elevMap.get(rooms[0].floorId) ?? 0 };
    }
    const startHit = startPt ? sampleUnifiedGround(data, startPt.x, startPt.z, startPt.y, { compiled, stepHeight: 2.0, allowDrop: true }) : null;
    if (startHit && startHit.walkable) startPt = { x: startPt.x, z: startPt.z, y: startHit.y };

    // 2) State-space BFS over trigger rules (doors/objects unlocked by reachable switches, zones, kills, plates)
    const initOverrides = {};
    for (const d of data?.doors || []) initOverrides[d.id] = d.initial || 'open';
    for (const o of objects) if (o.initial) initOverrides[o.id] = o.initial;

    const entityPoint = id => {
      const obj = objects.find(o => o.id === id);
      if (obj) {
        if (Array.isArray(obj.center) && obj.center.length >= 2) {
          const y = Number.isFinite(obj.elevation) ? obj.elevation : ((elevMap.get(obj.floorId) ?? 0) + (obj.baseHeight || 0));
          return { x: obj.center[0], z: obj.center[1], y };
        }
        if (Array.isArray(obj.points) && obj.points.length >= 3) {
          const c = polyCenter2D(obj.points);
          return { x: c[0], z: c[1], y: (elevMap.get(obj.floorId) ?? 0) + (obj.baseHeight || 0) };
        }
      }
      const en = enemies.find(e => e.id === id);
      if (en && Array.isArray(en.center)) return { x: en.center[0], z: en.center[1], y: Number.isFinite(en.elevation) ? en.elevation : (elevMap.get(en.floorId) ?? 0) };
      const rm = rooms.find(r => r.id === id);
      if (rm) { const c = polyCenter2D(rm.points); return { x: c[0], z: c[1], y: elevMap.get(rm.floorId) ?? 0 }; }
      const ts = walkableSurfaces.find(s => s.id === id);
      if (ts) return { x: (ts.bbox.minX + ts.bbox.maxX) * 0.5, z: (ts.bbox.minZ + ts.bbox.maxZ) * 0.5, y: (ts.bbox.minY + ts.bbox.maxY) * 0.5 };
      const sn = (data?.storyNodes || []).find(n => n.id === id);
      if (sn && Array.isArray(sn.position)) return { x: sn.position[0], z: sn.position[1], y: sn.position[2] ?? 0 };
      return null;
    };

    const maxStates = Math.min(64, Number.isFinite(opts.maxStates) ? opts.maxStates : 32);
    const seen = new Set();
    const stateKey = ov => Object.keys(ov).sort().map(k => `${k}=${ov[k]}`).join('|');
    const queue = [{ overrides: initOverrides, trace: [] }];
    seen.add(stateKey(initOverrides));
    let statesExplored = 0;
    let bestOverrides = initOverrides;
    let bestTrace = [];
    const reachableRegionIds = new Set();
    const reachableEntityIds = new Set();
    const goals = G.extractLevelGoals(data);
    const goalBestState = new Map();

    // Helper: check if player can walk to point pt OR to an unblocked interaction point within radius around a solid prop/switch/enemy
    const canReachPointOrNear = (pt, overrides, interactRadius = 0) => {
      if (!startPt || !pt) return null;
      const direct = findUnifiedMultiLayerNavPath(data, startPt, pt, { compiled, overrides });
      if (direct && direct.length >= 2) return direct;
      if (interactRadius > 0.2) {
        const ring = [
          [interactRadius, 0], [-interactRadius, 0], [0, interactRadius], [0, -interactRadius],
          [interactRadius * 0.72, interactRadius * 0.72], [-interactRadius * 0.72, interactRadius * 0.72],
          [interactRadius * 0.72, -interactRadius * 0.72], [-interactRadius * 0.72, -interactRadius * 0.72],
        ];
        for (const [ox, oz] of ring) {
          const cand = { x: pt.x + ox, z: pt.z + oz, y: pt.y };
          const p = findUnifiedMultiLayerNavPath(data, startPt, cand, { compiled, overrides });
          if (p && p.length >= 2) return p;
        }
      }
      return null;
    };

    while (queue.length && statesExplored < maxStates && (Date.now() - startTime) < (opts.timeBudgetMs ?? 6000)) {
      const cur = queue.shift();
      statesExplored++;
      if (!startPt || !startHit) break;

      // Test all goals in this state
      for (const g of goals) {
        if (goalBestState.has(g.id) || !Array.isArray(g.point)) continue;
        const path = canReachPointOrNear({ x: g.point[0], z: g.point[1], y: g.targetY }, cur.overrides, 0.9);
        if (path && path.length >= 2) {
          goalBestState.set(g.id, { path, trace: cur.trace.slice(), overrides: { ...cur.overrides } });
          bestOverrides = cur.overrides;
          bestTrace = cur.trace;
        }
      }

      // Explore reachable trigger rules that mutate doors/objects (supports BOTH links[].to and events[].actions!)
      for (const r of rules) {
        const toTargets = Array.isArray(r.to) ? r.to.filter(t => t && t.id && t.state) : [];
        const actions = (r.actions || []).filter(a => a && (a.type === 'set_state' || a.type === 'toggle_state' || a.type === 'unlock_node') && (a.targetId || a.target));
        if (!toTargets.length && !actions.length) continue;
        // Check if rule's trigger sources are reachable in current state (allowing interaction reach around solid switches/enemies!)
        const srcs = Array.isArray(r.from) ? r.from : [];
        if (!srcs.length) continue;
        let canTrigger = false;
        if (r.triggerType === 'kill_all') {
          canTrigger = srcs.every(sid => Boolean(canReachPointOrNear(entityPoint(sid), cur.overrides, 1.35)));
        } else {
          canTrigger = srcs.some(sid => Boolean(canReachPointOrNear(entityPoint(sid), cur.overrides, 1.35)));
        }
        if (!canTrigger) continue;
        const nextOv = { ...cur.overrides };
        let changed = false;
        for (const t of toTargets) {
          if (nextOv[t.id] !== t.state) {
            nextOv[t.id] = t.state;
            changed = true;
          }
        }
        for (const a of actions) {
          const tgt = a.targetId || a.target;
          if (a.type === 'set_state' && a.state && nextOv[tgt] !== a.state) {
            nextOv[tgt] = a.state;
            changed = true;
          } else if (a.type === 'toggle_state') {
            nextOv[tgt] = nextOv[tgt] === 'open' ? 'closed' : 'open';
            changed = true;
          }
        }
        if (!changed) continue;
        const k = stateKey(nextOv);
        if (!seen.has(k)) {
          seen.add(k);
          queue.push({
            overrides: nextOv,
            trace: [...cur.trace, { type: 'trigger_rule', ruleId: r.id, triggerType: r.triggerType, from: srcs }],
          });
        }
      }
    }

    // Evaluate all rooms, walkable terrain surfaces, enemies, objects, and storyNodes under bestOverrides
    const roomStates = {};
    const terrainStates = {};
    const confirmedReachableRooms = [];
    const trulyUnreachableRooms = [];
    const walkReachableRooms = [];
    const regionReachability = {};
    const entityReachability = {};
    const interactionReachability = {};

    for (const r of rooms) {
      const c = polyCenter2D(r.points);
      const ry = elevMap.get(r.floorId) ?? 0;
      const pInit = startPt ? findUnifiedMultiLayerNavPath(data, startPt, { x: c[0], z: c[1], y: ry }, { compiled, overrides: initOverrides }) : null;
      const pBest = pInit || (startPt ? findUnifiedMultiLayerNavPath(data, startPt, { x: c[0], z: c[1], y: ry }, { compiled, overrides: bestOverrides }) : null);
      if (pInit) walkReachableRooms.push(r.id);
      if (pBest) {
        confirmedReachableRooms.push(r.id);
        reachableRegionIds.add(r.id);
        roomStates[r.id] = { status: 'confirmed_reachable', via: pInit ? 'walk' : 'mechanism' };
      } else {
        trulyUnreachableRooms.push(r.id);
        roomStates[r.id] = { status: 'truly_unreachable', reason: 'no-unified-nav-path' };
      }
      regionReachability[r.id] = { kind: 'room', status: pBest ? 'reachable' : 'unreachable' };
    }

    for (const s of walkableSurfaces) {
      const cx = (s.bbox.minX + s.bbox.maxX) * 0.5, cz = (s.bbox.minZ + s.bbox.maxZ) * 0.5;
      // Pick an interior walkable point of the surface
      let testPt = null;
      const midHit = T.sampleSurfaceAt(data, cx, cz, (s.bbox.minY + s.bbox.maxY) * 0.5, { compiled, stepHeight: 5, allowDrop: true });
      if (midHit && midHit.walkable && midHit.surfaceId === s.id) {
        testPt = { x: cx, z: cz, y: midHit.y };
      } else if (s.triData.length) {
        const wTri = s.triData.find(td => td.walkable);
        if (wTri) testPt = { x: (wTri.a[0] + wTri.b[0] + wTri.c[0]) / 3, z: (wTri.a[2] + wTri.b[2] + wTri.c[2]) / 3, y: (wTri.a[1] + wTri.b[1] + wTri.c[1]) / 3 };
      }
      const pBest = (startPt && testPt) ? findUnifiedMultiLayerNavPath(data, startPt, testPt, { compiled, overrides: bestOverrides }) : null;
      const status = pBest ? 'confirmed_reachable' : 'truly_unreachable';
      terrainStates[s.id] = { status, kind: s.kind, layer: s.layer };
      regionReachability[s.id] = { kind: 'terrain', surfaceKind: s.kind, status: pBest ? 'reachable' : 'unreachable' };
      if (pBest) reachableRegionIds.add(s.id);
    }

    for (const o of objects) {
      const pt = entityPoint(o.id);
      const ok = Boolean(startPt && pt && findUnifiedMultiLayerNavPath(data, startPt, pt, { compiled, overrides: bestOverrides }));
      entityReachability[o.id] = { kind: o.kind, status: ok ? 'reachable' : 'unreachable' };
      if (['switch', 'pressure-plate', 'trigger-zone'].includes(o.kind)) {
        interactionReachability[o.id] = { kind: o.kind, status: ok ? 'reachable' : 'unreachable' };
      }
      if (ok) reachableEntityIds.add(o.id);
    }
    for (const e of enemies) {
      const pt = entityPoint(e.id);
      const ok = Boolean(startPt && pt && findUnifiedMultiLayerNavPath(data, startPt, pt, { compiled, overrides: bestOverrides }));
      entityReachability[e.id] = { kind: 'enemy', status: ok ? 'reachable' : 'unreachable' };
      if (ok) reachableEntityIds.add(e.id);
    }

    const goalResults = goals.map(g => {
      const solved = goalBestState.get(g.id);
      return {
        id: g.id,
        label: g.label,
        kind: g.kind,
        required: g.required,
        status: solved ? 'confirmed_completable' : 'unreachable',
        failureReason: solved ? null : 'no-unified-nav-path-to-goal',
        pathLength: solved ? solved.path.length : 0,
      };
    });
    const reqGoals = goalResults.filter(g => g.required);
    const unreachableReq = reqGoals.filter(g => g.status !== 'confirmed_completable');
    let clearStatus = 'manual_verification_required';
    let clearReason = 'No completion goal declared or derived for this map.';
    if (reqGoals.length > 0 && unreachableReq.length === 0) {
      clearStatus = 'confirmed_clearable';
      clearReason = `All ${reqGoals.length}/${reqGoals.length} required goal(s) reached via unified multi-layer terrain+room navigation (${statesExplored} state(s) explored).`;
    } else if (queue.length || !startHit?.walkable) {
      clearReason = 'Incomplete navigation search: budget exhausted or no supported start.';
    } else if (unreachableReq.length > 0) {
      clearStatus = 'unclearable';
      clearReason = `Required goal(s) unreachable via unified navigation: ${unreachableReq.map(g => g.id).join(', ')}`;
    }
    const solutionTrace = bestTrace.concat(
      goalResults.filter(g => goalBestState.has(g.id)).map(g => ({
        type: 'reach_goal',
        goalId: g.id,
        waypoints: goalBestState.get(g.id).path.length,
      }))
    );

    return {
      startRoomId: startHit?.roomId || startHit?.surfaceId || null,
      startSurfaceId: startHit?.surfaceId || null,
      elapsedMs: Date.now() - startTime,
      statesExplored,
      budgetExceeded: queue.length > 0,
      unifiedTerrainSolver: true,
      playerCapabilities: {
        climbEnabled: pm.climb.enabled,
        climbMaxHeightM: pm.climb.maxHeight,
        climbAllowChained: pm.climb.allowChained,
        jumpEnabled: pm.jump.enabled,
        jumpAllowRunJump: pm.jump.allowRunJump,
        jumpAirControl: pm.jump.airControl,
        horizontalSpeedModel: G.JUMP_HORIZONTAL_MODEL,
        measuredJumpApexM: jumpMetrics.actualApexM,
        measuredJumpMaxGapM: jumpMetrics.effectiveGapMaxM,
        measuredJumpRunGapM: jumpMetrics.effectiveGapRunM,
      },
      walkReachableRooms,
      confirmedReachableRooms,
      potentiallyReachableRooms: [],
      capabilityOnlyRooms: [],
      trulyUnreachableRooms,
      requiresManualVerification: [],
      oneWayTraps: [],
      returnBlockedRooms: [],
      outOfMetricsLinks: [],
      crateTransportIssues: [],
      uncertainIntraRoomPaths: [],
      roomStates,
      terrainStates,
      regionReachability,
      entityReachability,
      interactionReachability,
      goalValidation: {
        goals: goalResults,
        allRequiredCompleted: reqGoals.length > 0 && unreachableReq.length === 0,
        summary: clearReason,
      },
      levelClearability: {
        status: clearStatus,
        fullGameplayVerified: false,
        verifiedGoals: reqGoals.length - unreachableReq.length,
        totalRequiredGoals: reqGoals.length,
        failedGoals: unreachableReq.map(g => ({ id: g.id, status: g.status, reason: g.failureReason })),
        solutionTrace,
        traceVerification: { ok: false, verifiedSteps: 0, totalSteps: solutionTrace.length, failedStep: null, failures: ['navigation-only-no-gameplay-replay'] },
        reason: clearReason,
      },
      platforms: [],
    };
  }

  const spatialApi = {
    segDist2D,
    segCross2D,
    segToSegDist2D,
    segmentBlocked,
    sampleAllWalkableLayersAt,
    sampleUnifiedGround,
    collectUnifiedBlockers,
    collectArtBlockers,
    findUnifiedMultiLayerNavPath,
    analyzeUnifiedTerrainReachability,
  };
  root.WorkbenchSpatial = spatialApi;
  if (typeof module === 'object' && module.exports) module.exports = spatialApi;
})(typeof window !== 'undefined' ? window : globalThis);


/* === nextgen-systems.js === */
/* Unified next-gen config normalizers, procedural art & VFX safety/budget validator,
   story node review invalidation, and deterministic cutscene sequencer evaluator. */
(root => {
  'use strict';

  const ART_KINDS = ['prop', 'foliage', 'ruin', 'altar', 'crystal', 'scatter', 'light', 'fog_volume', 'arch', 'statue', 'brazier', 'tree', 'rock', 'custom_composite'];
  const COMPONENT_SHAPES = ['box', 'cylinder', 'cone', 'sphere', 'torus', 'extrude', 'lathe', 'tube', 'twisted_trunk', 'branch_canopy', 'rock_cluster', 'ring_runes', 'glow_core', 'arch_span', 'crystal_spire'];
  const VFX_KINDS = ['particles', 'magic_circle', 'ring_wave', 'beam_trail', 'fog_patch', 'telegraph', 'embers', 'aura', 'slash_arc'];
  const STORY_NODE_KINDS = ['intro', 'explore', 'combat', 'interact', 'dialogue', 'boss', 'cutscene', 'branch', 'finale'];
  const REVIEW_STATUSES = ['pending', 'approved', 'needs_revision', 'needs_recheck'];
  const TRACK_TYPES = ['camera', 'entity_transform', 'vfx', 'light', 'subtitle', 'signal'];
  const EASE_TYPES = ['linear', 'easeInOut', 'easeIn', 'easeOut', 'step'];
  const FORBIDDEN_CODE_KEYS = new Set(['eval', 'code', 'script', 'js', 'fn', 'functionBody', 'shaderCode']);

  const ART_BUDGET_LIMITS = {
    maxArtItems: 180,
    maxComponentsPerArt: 32,
    maxScatterInstances: 400,
    maxTotalScatterInstances: 1600,
    maxVfxItems: 80,
    maxParticlesPerVfx: 300,
    maxTotalParticles: 2400,
  };

  function normalizeCameraConfig(meta) {
    const raw = meta?.camera && typeof meta.camera === 'object' ? meta.camera : {};
    const iso = raw.isometric && typeof raw.isometric === 'object' ? raw.isometric : {};
    const defaultPlayMode = raw.defaultPlayMode === 'isometric_arpg' ? 'isometric_arpg' : 'first_person';
    return {
      defaultPlayMode,
      isometric: {
        pitchDeg: Number.isFinite(iso.pitchDeg) ? Math.max(25, Math.min(78, iso.pitchDeg)) : 52,
        yawDeg: Number.isFinite(iso.yawDeg) ? iso.yawDeg : 45,
        distance: Number.isFinite(iso.distance) ? Math.max(8, Math.min(40, iso.distance)) : 18,
        minDistance: Number.isFinite(iso.minDistance) ? Math.max(6, iso.minDistance) : 10,
        maxDistance: Number.isFinite(iso.maxDistance) ? Math.min(55, iso.maxDistance) : 32,
        projection: iso.projection === 'orthographic' ? 'orthographic' : 'perspective',
        fov: Number.isFinite(iso.fov) ? Math.max(22, Math.min(60, iso.fov)) : 38,
        orthoSize: Number.isFinite(iso.orthoSize) ? Math.max(6, Math.min(30, iso.orthoSize)) : 13,
        followSmooth: Number.isFinite(iso.followSmooth) ? Math.max(1, Math.min(30, iso.followSmooth)) : 9,
        occlusionFade: iso.occlusionFade !== false,
        roofCutaway: iso.roofCutaway !== false,
      },
    };
  }

  function normalizeCombatConfig(meta) {
    const raw = meta?.combat && typeof meta.combat === 'object' ? meta.combat : {};
    const isArpg = meta?.designIntent?.genre === 'arpg' || meta?.designIntent?.genre === 'isometric-arpg' || meta?.camera?.defaultPlayMode === 'isometric_arpg';
    return {
      enabled: raw.enabled !== undefined ? Boolean(raw.enabled) : isArpg,
      playerMaxHp: Number.isFinite(raw.playerMaxHp) && raw.playerMaxHp > 0 ? raw.playerMaxHp : 100,
      attackDamage: Number.isFinite(raw.attackDamage) && raw.attackDamage > 0 ? raw.attackDamage : 34,
      attackRange: Number.isFinite(raw.attackRange) && raw.attackRange > 0 ? raw.attackRange : 2.9,
      attackArcDeg: Number.isFinite(raw.attackArcDeg) && raw.attackArcDeg > 0 ? raw.attackArcDeg : 115,
      attackCooldown: Number.isFinite(raw.attackCooldown) && raw.attackCooldown > 0 ? raw.attackCooldown : 0.42,
      dodgeDistance: Number.isFinite(raw.dodgeDistance) && raw.dodgeDistance > 0 ? raw.dodgeDistance : (Number(meta?.player?.rollDistance) || 3.4),
      dodgeDuration: Number.isFinite(raw.dodgeDuration) && raw.dodgeDuration > 0 ? raw.dodgeDuration : (Number(meta?.player?.rollDuration) || 0.28),
      dodgeCooldown: Number.isFinite(raw.dodgeCooldown) && raw.dodgeCooldown > 0 ? raw.dodgeCooldown : 0.85,
      dodgeInvulnSec: Number.isFinite(raw.dodgeInvulnSec) && raw.dodgeInvulnSec >= 0 ? raw.dodgeInvulnSec : 0.24,
    };
  }

  function hasForbiddenCodeKey(obj) {
    if (!obj || typeof obj !== 'object') return null;
    if (Array.isArray(obj)) {
      for (const item of obj) {
        const hit = hasForbiddenCodeKey(item);
        if (hit) return hit;
      }
      return null;
    }
    for (const [k, v] of Object.entries(obj)) {
      if (FORBIDDEN_CODE_KEYS.has(k)) return k;
      if (v && typeof v === 'object') {
        const hit = hasForbiddenCodeKey(v);
        if (hit) return hit;
      }
    }
    return null;
  }

  function validateNextGen(data, ctx = {}) {
    const errors = [], warnings = [];
    const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]*$/;
    const ids = ctx.ids instanceof Set ? ctx.ids : new Set();

    // Shared component validator used identically by art[].components and objects[].visual.components.
    const validateComponentList = (comps, ownerId, label, limitCode, shapeCode) => {
      if (!Array.isArray(comps)) return;
      if (comps.length > ART_BUDGET_LIMITS.maxComponentsPerArt) {
        errors.push({ code: limitCode, id: ownerId, msg: `${label}: components 超出上限 ${ART_BUDGET_LIMITS.maxComponentsPerArt}` });
      }
      for (const comp of comps) {
        if (comp && comp.shape && !COMPONENT_SHAPES.includes(comp.shape)) {
          errors.push({ code: shapeCode, id: ownerId, msg: `${label}: 未知几何组件 shape=${comp.shape}` });
        }
      }
    };

    // 1) Procedural Art
    if (data.art !== undefined) {
      if (!Array.isArray(data.art)) {
        errors.push({ code: 'art-not-array', id: 'art', msg: 'data.art 必须是数组' });
      } else {
        if (data.art.length > ART_BUDGET_LIMITS.maxArtItems) {
          warnings.push({ code: 'art-budget-exceeded', id: 'art', msg: `程序化美术物件数 (${data.art.length}) 超过建议上限 ${ART_BUDGET_LIMITS.maxArtItems}` });
        }
        let totalScatter = 0;
        for (let i = 0; i < data.art.length; i++) {
          const item = data.art[i];
          if (!item || typeof item !== 'object') continue;
          const aid = item.id;
          if (typeof aid !== 'string' || !ID_RE.test(aid)) errors.push({ code: 'id-invalid', id: aid, msg: `美术物件 id 非法: ${aid}` });
          else if (ids.has(aid)) errors.push({ code: 'id-dup', id: aid, msg: `美术物件 ID 重复: ${aid}` });
          else ids.add(aid);
          const badKey = hasForbiddenCodeKey(item);
          if (badKey) errors.push({ code: 'art-unsafe-code', id: aid, msg: `美术物件 ${aid} 禁止包含可执行脚本字段 ${badKey}` });
          if (item.kind !== undefined && !ART_KINDS.includes(item.kind)) {
            errors.push({ code: 'art-kind-invalid', id: aid, msg: `美术物件 ${aid}: 未知 kind=${item.kind}` });
          }
          validateComponentList(item.components, aid, `美术物件 ${aid}`, 'art-components-limit', 'art-shape-invalid');
          if (item.scatter && Number.isFinite(item.scatter.count)) {
            if (item.scatter.count > ART_BUDGET_LIMITS.maxScatterInstances) {
              errors.push({ code: 'art-scatter-limit', id: aid, msg: `散布 ${aid}: count=${item.scatter.count} 超出单组上限 ${ART_BUDGET_LIMITS.maxScatterInstances}` });
            }
            totalScatter += Math.max(0, item.scatter.count);
          }
        }
        if (totalScatter > ART_BUDGET_LIMITS.maxTotalScatterInstances) {
          warnings.push({ code: 'art-total-scatter-high', id: 'art', msg: `总散布实例数 ${totalScatter} 超过性能预算 ${ART_BUDGET_LIMITS.maxTotalScatterInstances}` });
        }
      }
    }

    // 1b) Art-styled whitebox object visuals share art component format, safety rules & budgets.
    if (Array.isArray(data.objects)) {
      let visualCount = 0;
      for (const obj of data.objects) {
        if (!obj || obj.visual === undefined) continue;
        const oid = obj.id || 'unknown';
        const vis = obj.visual;
        if (!vis || typeof vis !== 'object' || Array.isArray(vis)) {
          errors.push({ code: 'object-visual-invalid', id: oid, msg: `物件 ${oid}: visual 必须是对象` });
          continue;
        }
        visualCount += 1;
        const badKey = hasForbiddenCodeKey(vis);
        if (badKey) errors.push({ code: 'object-visual-unsafe-code', id: oid, msg: `物件 ${oid}: visual 禁止包含可执行脚本字段 ${badKey}` });
        validateComponentList(vis.components, oid, `物件 ${oid} 的 visual`, 'object-visual-components-limit', 'object-visual-shape-invalid');
        if (vis.fit !== undefined && vis.fit !== 'box' && vis.fit !== false) {
          errors.push({ code: 'object-visual-fit-invalid', id: oid, msg: `物件 ${oid}: visual.fit 只能是 "box" 或 false（或用 visual.overhang 声明非碰撞外挑）` });
        }
        if (vis.overhang !== undefined && typeof vis.overhang !== 'boolean') {
          errors.push({ code: 'object-visual-overhang-invalid', id: oid, msg: `物件 ${oid}: visual.overhang 必须是布尔值` });
        }
      }
      const artCount = Array.isArray(data.art) ? data.art.length : 0;
      if (artCount + visualCount > ART_BUDGET_LIMITS.maxArtItems) {
        warnings.push({ code: 'art-budget-exceeded', id: 'art', msg: `美术外观物件合计 (${artCount} 个 art + ${visualCount} 个 visual) 超过建议上限 ${ART_BUDGET_LIMITS.maxArtItems}` });
      }
    }

    // 2) Real-Time VFX
    if (data.vfx !== undefined) {
      if (!Array.isArray(data.vfx)) {
        errors.push({ code: 'vfx-not-array', id: 'vfx', msg: 'data.vfx 必须是数组' });
      } else {
        if (data.vfx.length > ART_BUDGET_LIMITS.maxVfxItems) {
          warnings.push({ code: 'vfx-budget-exceeded', id: 'vfx', msg: `特效节点数 (${data.vfx.length}) 超过建议上限 ${ART_BUDGET_LIMITS.maxVfxItems}` });
        }
        let totalParticles = 0;
        for (const v of data.vfx) {
          if (!v || typeof v !== 'object') continue;
          const vid = v.id;
          if (typeof vid !== 'string' || !ID_RE.test(vid)) errors.push({ code: 'id-invalid', id: vid, msg: `特效 id 非法: ${vid}` });
          else if (ids.has(vid)) errors.push({ code: 'id-dup', id: vid, msg: `特效 ID 重复: ${vid}` });
          else ids.add(vid);
          const badKey = hasForbiddenCodeKey(v);
          if (badKey) errors.push({ code: 'vfx-unsafe-code', id: vid, msg: `特效 ${vid} 禁止包含可执行脚本字段 ${badKey}` });
          if (v.kind !== undefined && !VFX_KINDS.includes(v.kind)) {
            errors.push({ code: 'vfx-kind-invalid', id: vid, msg: `特效 ${vid}: 未知 kind=${v.kind}` });
          }
          const cnt = Number(v.count) || 0;
          if (cnt > ART_BUDGET_LIMITS.maxParticlesPerVfx) {
            errors.push({ code: 'vfx-particle-limit', id: vid, msg: `特效 ${vid}: count=${cnt} 超出单发射器上限 ${ART_BUDGET_LIMITS.maxParticlesPerVfx}` });
          }
          totalParticles += Math.max(0, cnt);
        }
        if (totalParticles > ART_BUDGET_LIMITS.maxTotalParticles) {
          warnings.push({ code: 'vfx-total-particles-high', id: 'vfx', msg: `总粒子数 ${totalParticles} 超过预算 ${ART_BUDGET_LIMITS.maxTotalParticles}` });
        }
      }
    }

    // 3) Story / Quest Nodes
    const nodeIds = new Set();
    if (data.storyNodes !== undefined) {
      if (!Array.isArray(data.storyNodes)) {
        errors.push({ code: 'story-nodes-not-array', id: 'storyNodes', msg: 'data.storyNodes 必须是数组' });
      } else {
        for (const n of data.storyNodes) {
          if (!n || typeof n !== 'object') continue;
          const nid = n.id;
          if (typeof nid !== 'string' || !ID_RE.test(nid)) errors.push({ code: 'id-invalid', id: nid, msg: `任务节点 id 非法: ${nid}` });
          else if (ids.has(nid)) errors.push({ code: 'id-dup', id: nid, msg: `任务节点 ID 重复: ${nid}` });
          else { ids.add(nid); nodeIds.add(nid); }
          if (n.kind !== undefined && !STORY_NODE_KINDS.includes(n.kind)) {
            errors.push({ code: 'story-node-kind-invalid', id: nid, msg: `任务节点 ${nid}: 未知 kind=${n.kind}` });
          }
          if (n.review?.status !== undefined && !REVIEW_STATUSES.includes(n.review.status)) {
            errors.push({ code: 'story-node-review-invalid', id: nid, msg: `任务节点 ${nid}: review.status 非法` });
          }
        }
        for (const n of data.storyNodes) {
          for (const pre of n?.prereqs || []) {
            if (!nodeIds.has(pre)) errors.push({ code: 'story-node-prereq-unknown', id: n.id, msg: `任务节点 ${n.id}: 前置节点 ${pre} 不存在` });
          }
        }
      }
    }

    // 4) Real-Time Cutscenes
    if (data.cutscenes !== undefined) {
      if (!Array.isArray(data.cutscenes)) {
        errors.push({ code: 'cutscenes-not-array', id: 'cutscenes', msg: 'data.cutscenes 必须是数组' });
      } else {
        for (const cs of data.cutscenes) {
          if (!cs || typeof cs !== 'object') continue;
          const cid = cs.id;
          if (typeof cid !== 'string' || !ID_RE.test(cid)) errors.push({ code: 'id-invalid', id: cid, msg: `演出 id 非法: ${cid}` });
          else if (ids.has(cid)) errors.push({ code: 'id-dup', id: cid, msg: `演出 ID 重复: ${cid}` });
          else ids.add(cid);
          const badKey = hasForbiddenCodeKey(cs);
          if (badKey) errors.push({ code: 'cutscene-unsafe-code', id: cid, msg: `演出 ${cid} 禁止包含可执行脚本字段 ${badKey}` });
          if (!Number.isFinite(cs.duration) || cs.duration <= 0 || cs.duration > 300) {
            errors.push({ code: 'cutscene-duration-invalid', id: cid, msg: `演出 ${cid}: duration 必须在 (0, 300] 秒` });
          }
          if (!Array.isArray(cs.tracks) || !cs.tracks.length) {
            warnings.push({ code: 'cutscene-tracks-empty', id: cid, msg: `演出 ${cid}: tracks 为空` });
          } else {
            for (const tr of cs.tracks) {
              if (!tr || !TRACK_TYPES.includes(tr.type)) {
                errors.push({ code: 'cutscene-track-invalid', id: cid, msg: `演出 ${cid}: 未知轨道类型 ${tr?.type}` });
              }
            }
          }
        }
      }
    }

    return { errors, warnings };
  }

  // Deterministic fingerprint for a story node's neighborhood & references; used to mark approved nodes as needs_recheck on edit!
  function computeStoryNodeFingerprint(data, node) {
    if (!data || !node) return '';
    const pos = Array.isArray(node.position) ? node.position : [0, 0, 0];
    const rad = Math.max(8, Number(node.triggerRadius || 4) + 6);
    const near = (x, z) => Math.hypot(x - pos[0], z - pos[1]) <= rad;
    const refs = new Set([node.id, node.roomId, node.surfaceId, node.cutsceneId].filter(Boolean));
    for (const obj of node.objectives || []) {
      if (obj?.targetId) refs.add(obj.targetId);
      for (const tid of obj?.targetIds || []) refs.add(tid);
    }
    const snapshot = {
      node: { pos: node.position, roomId: node.roomId, surfaceId: node.surfaceId, cutsceneId: node.cutsceneId, prereqs: node.prereqs, objectives: node.objectives, onEnterActions: node.onEnterActions, onCompleteActions: node.onCompleteActions },
      rooms: (data.rooms || []).filter(r => refs.has(r.id)).map(r => ({ id: r.id, points: r.points, wallHeight: r.wallHeight })),
      surfaces: (data.terrain?.surfaces || []).filter(s => refs.has(s.id) || (Array.isArray(s.points) && s.points.some(p => near(p[0], p[1])))).map(s => ({ id: s.id, elevation: s.elevation, points: s.points, profile: s.elevationProfile, mesh: s.mesh, heightfield: s.heightfield, border: s.borderStyle, edges: s.edgeOverrides, walkable: s.walkable, slope: s.maxSlopeDeg })),
      enemies: (data.enemies || []).filter(e => refs.has(e.id) || refs.has(e.roomId) || (Array.isArray(e.center) && near(e.center[0], e.center[1]))).map(e => ({ id: e.id, center: e.center, hp: e.hp, tier: e.tier })),
      objects: (data.objects || []).filter(o => refs.has(o.id) || (Array.isArray(o.points) && o.points.some(p => near(p[0], p[1])))).map(o => ({ id: o.id, points: o.points, kind: o.kind, solid: o.solid, height: o.height, states: o.states })),
      cutscene: (data.cutscenes || []).find(c => c.id === node.cutsceneId) || null,
      art: (data.art || []).filter(a => refs.has(a.id) || (Array.isArray(a.position) && near(a.position[0], a.position[1]))).map(a => ({ id: a.id, pos: a.position, kind: a.kind })),
      vfx: (data.vfx || []).filter(v => refs.has(v.id) || (Array.isArray(v.position) && near(v.position[0], v.position[1]))).map(v => ({ id: v.id, pos: v.position, kind: v.kind })),
    };
    const raw = JSON.stringify(snapshot);
    let h = 2166136261 >>> 0;
    for (let i = 0; i < raw.length; i++) {
      h ^= raw.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h.toString(16);
  }

  function invalidateAffectedStoryReviews(prevData, nextData, changeLog = []) {
    if (!Array.isArray(nextData?.storyNodes) || !nextData.storyNodes.length) return [];
    const prevById = new Map((prevData?.storyNodes || []).map(n => [n.id, n]));
    const explicitReviewEdited = new Set(
      (changeLog || [])
        .filter(c => c.collection === 'storyNodes' && Array.isArray(c.fields) && c.fields.includes('review'))
        .map(c => c.id)
    );
    const invalidated = [];
    for (const node of nextData.storyNodes) {
      const nextFp = computeStoryNodeFingerprint(nextData, node);
      const prevNode = prevById.get(node.id);
      const prevFp = prevNode?.review?.fingerprint || (prevNode ? computeStoryNodeFingerprint(prevData, prevNode) : nextFp);
      if (!node.review || typeof node.review !== 'object') {
        node.review = { status: 'pending', memo: '', fingerprint: nextFp };
      } else {
        if (node.review.status === 'approved' && prevFp && prevFp !== nextFp && !explicitReviewEdited.has(node.id)) {
          node.review.status = 'needs_recheck';
          node.review.recheckReason = '关联地形、实体、战斗或演出已变更，需重新复审';
          node.review.updatedAt = new Date().toISOString();
          invalidated.push(node.id);
        }
        node.review.fingerprint = nextFp;
      }
    }
    return invalidated;
  }

  function easeProgress(t, ease = 'easeInOut') {
    const u = Math.max(0, Math.min(1, t));
    if (ease === 'linear') return u;
    if (ease === 'step') return u >= 1 ? 1 : 0;
    if (ease === 'easeIn') return u * u;
    if (ease === 'easeOut') return 1 - (1 - u) * (1 - u);
    return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
  }

  function lerpNum(a, b, t) { return a + (b - a) * t; }
  function lerpVec(a, b, t) { return a.map((v, i) => lerpNum(v, b[i] ?? v, t)); }

  function sampleKeyframes(kfs, t) {
    if (!Array.isArray(kfs) || !kfs.length) return null;
    const sorted = kfs.slice().sort((a, b) => (a.t || 0) - (b.t || 0));
    if (t <= (sorted[0].t || 0)) return { ...sorted[0] };
    const last = sorted[sorted.length - 1];
    if (t >= (last.t || 0)) return { ...last };
    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i], b = sorted[i + 1];
      const ta = a.t || 0, tb = b.t || 0;
      if (t >= ta && t <= tb) {
        if (b.cut || a.ease === 'step' || tb <= ta) return { ...a };
        const f = easeProgress((t - ta) / (tb - ta), b.ease || a.ease || 'easeInOut');
        const out = { t };
        if (Array.isArray(a.pos) && Array.isArray(b.pos)) out.pos = lerpVec(a.pos, b.pos, f);
        else if (a.pos) out.pos = a.pos.slice();
        if (Array.isArray(a.lookAt) && Array.isArray(b.lookAt)) out.lookAt = lerpVec(a.lookAt, b.lookAt, f);
        else if (a.lookAt) out.lookAt = a.lookAt.slice();
        if (Array.isArray(a.scale) && Array.isArray(b.scale)) out.scale = lerpVec(a.scale, b.scale, f);
        else if (a.scale) out.scale = a.scale.slice();
        if (Number.isFinite(a.rotY) && Number.isFinite(b.rotY)) out.rotY = lerpNum(a.rotY, b.rotY, f);
        else if (Number.isFinite(a.rotY)) out.rotY = a.rotY;
        if (Number.isFinite(a.fov) && Number.isFinite(b.fov)) out.fov = lerpNum(a.fov, b.fov, f);
        else if (Number.isFinite(a.fov)) out.fov = a.fov;
        if (Number.isFinite(a.intensity) && Number.isFinite(b.intensity)) out.intensity = lerpNum(a.intensity, b.intensity, f);
        else if (Number.isFinite(a.intensity)) out.intensity = a.intensity;
        if (a.color) out.color = f < 0.5 ? a.color : (b.color || a.color);
        if (a.followId || b.followId) out.followId = b.followId || a.followId;
        if (a.action || b.action) out.action = f < 0.5 ? (a.action || 'idle') : (b.action || a.action || 'idle');
        return out;
      }
    }
    return { ...last };
  }

  function evaluateCutsceneAt(cutscene, t) {
    if (!cutscene || !Array.isArray(cutscene.tracks)) return { camera: null, transforms: [], vfxStates: [], lights: [], subtitle: null };
    const clampedT = Math.max(0, Math.min(cutscene.duration || 1, t));
    let camera = null;
    const transforms = [];
    const vfxStates = [];
    const lights = [];
    let subtitle = null;

    for (const tr of cutscene.tracks) {
      if (!tr) continue;
      if (tr.type === 'camera') {
        const s = sampleKeyframes(tr.keyframes, clampedT);
        if (s) camera = s;
      } else if (tr.type === 'entity_transform' && tr.targetId) {
        const s = sampleKeyframes(tr.keyframes, clampedT);
        if (s) transforms.push({ targetId: tr.targetId, ...s });
      } else if (tr.type === 'light' && tr.targetId) {
        const s = sampleKeyframes(tr.keyframes, clampedT);
        if (s) lights.push({ targetId: tr.targetId, ...s });
      } else if (tr.type === 'vfx' && tr.targetId) {
        const startT = Number(tr.t) || 0;
        const endT = Number.isFinite(tr.endT) ? tr.endT : (cutscene.duration || 1);
        const active = clampedT >= startT && clampedT <= endT;
        vfxStates.push({ targetId: tr.targetId, active, action: tr.action || 'start', t: clampedT - startT });
      } else if (tr.type === 'subtitle') {
        const startT = Number(tr.t) || 0;
        const endT = Number.isFinite(tr.endT) ? tr.endT : startT + 2.5;
        if (clampedT >= startT && clampedT <= endT) {
          subtitle = { speaker: tr.speaker || '', text: tr.text || '', mood: tr.mood || 'normal' };
        }
      }
    }
    return { t: clampedT, camera, transforms, vfxStates, lights, subtitle };
  }

  // Returns signal track actions in (fromT, toT] (or all unfired signals when skipping) so skip commits final state idempotently!
  function collectCutsceneSignals(cutscene, fromT, toT, firedIndices = new Set(), { includeZero = false, isSkip = false } = {}) {
    if (!cutscene || !Array.isArray(cutscene.tracks)) return [];
    const due = [];
    for (let i = 0; i < cutscene.tracks.length; i++) {
      const tr = cutscene.tracks[i];
      if (!tr || tr.type !== 'signal' || firedIndices.has(i)) continue;
      const trigT = Number(tr.t) || 0;
      const hit = isSkip
        ? (tr.onceOnSkip !== false)
        : ((includeZero ? trigT >= fromT : trigT > fromT) && trigT <= toT);
      if (hit) {
        due.push({ trackIndex: i, t: trigT, actions: Array.isArray(tr.actions) ? tr.actions : [] });
      }
    }
    return due.sort((a, b) => a.t - b.t);
  }

  const nextGenApi = {
    ART_KINDS, COMPONENT_SHAPES, VFX_KINDS, STORY_NODE_KINDS, REVIEW_STATUSES, TRACK_TYPES, EASE_TYPES, ART_BUDGET_LIMITS,
    normalizeCameraConfig, normalizeCombatConfig, validateNextGen,
    computeStoryNodeFingerprint, invalidateAffectedStoryReviews,
    easeProgress, evaluateCutsceneAt, collectCutsceneSignals,
  };
  if (typeof module === 'object' && module.exports) module.exports = nextGenApi;
  else root.WorkbenchNextGen = nextGenApi;
})(typeof window !== 'undefined' ? window : globalThis);

