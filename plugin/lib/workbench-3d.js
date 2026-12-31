/* 3D massing view for the workbench.
   Rebuilt from the same AI_MAP_SPEC data (no second model): floor plates at
   floors[].elevation, walls from room edges (merged per line, door openings cut,
   rooms[].wallHeight 0 = open), objects extruded by objects[].height (or a per-kind
   estimate), stairs as steps between fromFloorId/toFloorId (stairs[].bottom picks the
   low end), routes may climb via [x,z,y] points. Read-only, never exported; if WebGL
   or three.js is unavailable the workbench stays in 2D.
   workbench.js creates it with window.WorkbenchView3D(ctx). */
(() => {
  'use strict';

  const OBJECT_HEIGHT = window.WorkbenchGeometry?.OBJECT_HEIGHT || {};   // shared with map-geometry.js
  const ROUTE_COLORS = { main: '#a34f40', optional: '#b58a3c', exit: '#2d7c78', secret: '#7d5a8a' };
  const TIER_COLORS = { normal: '#b7524b', elite: '#a55c30', boss: '#805394' };
  const CUT_HEIGHT = 1.2;     // cutaway section height for walls, metres
  const ISO_PITCH = Math.PI / 4;
  const DETAIL_CLUSTERS = { smallProp: 80, outline: 56 };
  const RENDER_SCALES = [1, .85, .7, .55];

  window.WorkbenchView3D = ctx => {
    const { state, $ } = ctx;
    const gl = {
      THREE: null, loading: null, renderer: null, camera: null, scene: null,
      helper: null, tag: null, pickables: [], patrolPickables: [], editHandles: [], labels: [], walls: 0, ghosts: 0,
      signature: '', fitKey: '', frame: 0, error: '', drag: null, pointers: new Map(),
      cam: { x: 0, y: 20, z: 40, yaw: 1, pitch: .78, fov: 45 },
      pivot: [0, 0, 0], lastSelected: null,
      fly: { keys: new Set(), level: 3, shift: false, rmb: false, frame: 0, last: 0 },
      view: 'persp', iso: { size: 60 }, persp: null, ortho: null,
      playCamMode: 'first_person', // 'first_person' | 'isometric_arpg' (continuous state on switch!)
      showArtVfx: true,            // toggleable procedural art & VFX display without touching map data
      isoPlay: {
        pitchDeg: 52, yawDeg: 45, distance: 18, minDistance: 10, maxDistance: 32,
        projection: 'perspective', fov: 38, orthoSize: 13, followSmooth: 9,
        occlusionFade: true, roofCutaway: true,
        curLookX: 0, curLookY: 1, curLookZ: 0, initialized: false,
      },
      player: {
        x: 0, z: 0, footY: 0, yaw: Math.PI, pitch: 0.04, vx: 0, vz: 0,
        hp: 100, maxHp: 100, attackTimer: 0, attackCooldown: 0,
        dodgeTimer: 0, dodgeDuration: 0.28, dodgeCooldown: 0, dodgeDirX: 0, dodgeDirZ: 0,
        invulnTimer: 0, hitFlash: 0, walkedDist: 0, playTimeSec: 0,
        trail: [], anomalies: [], speedOverride: null, clickTarget: null,
      },
      combat: { enabled: false, playerMaxHp: 100, attackDamage: 34, attackRange: 2.9, attackArcDeg: 115, attackCooldown: 0.42, dodgeDistance: 3.4, dodgeDuration: 0.28, dodgeCooldown: 0.85, dodgeInvulnSec: 0.24 },
      story: { mode: 'continuous', activeNodeId: null, previewNodeId: null, entered: new Set(), completed: new Set() },
      cutscene: { active: false, paused: false, id: null, data: null, t: 0, duration: 0, camPose: null, subtitle: null, firedSignals: new Set(), playedOnce: new Set(), previewOnly: false, savedPositions: new Map() },
      playerProxy: null, terrainRuntime: null, artRuntime: null, vfxRuntime: null, roofMeshes: [], trailLine: null, trailVisible: true, storyMarkers: new Map(),
      debugMarkers: null, debugMarkersVisible: false,
      animClock: 0,
      walkState: {
        footY: 0, vy: 0, grounded: true, airborne: false, coyoteTimer: 0, jumpBufferTimer: 0,
        jumpHeld: false, jumpCutApplied: false, doubleJumpUsed: false, physAccum: 0,
        climbing: null, // { startX, startZ, startY, endX, endZ, endY, elapsed, duration, targetId }
        ladder: null,   // { id, name, climbX, climbZ, bottomY, topY, bottomExit, topExit, lowFloorId, upperFloorId, faceYaw, speed, autoDir, manualControl }
        prevCutaway: null, activeStairId: null, navPath: null, navIdx: 0, navFrame: 0, navLast: 0, navMode: null,
      },
      playtest: {
        mapSig: '',
        npcs: new Map(),
        crates: new Map(), // id -> { id, name, cfg, x, z, baseY, floorId, width, depth, height, weight, homeX, homeZ, homeY, homeFloorId, carried, vy }
        carriedCrateId: null,
        activated: new Set(),
        platePhysical: new Map(), // plateId -> { pressed, playerOn, cratesOn, totalWeight }
        platePrevPhysical: new Map(), // ruleId:plateId -> boolean
        plateLogical: new Map(), // ruleId:plateId -> boolean
        plateDelayDone: new Set(), // ruleId -> delay elapsed for pressure_plate target
        plateEverTriggered: new Set(), // ruleId -> fired at least once (for repeatable: false)
        ruleWasActive: new Map(), // ruleId -> boolean
        firedRules: new Set(),
        insideSources: new Set(),
        progress: new Map(),
        pendingDelays: [],
        activePrompt: null,
        bannerTimer: 0,
        frame: 0,
        lastNow: 0,
        log: [],
      },
      dyn: { enemies: new Map(), cones: new Map(), crates: new Map(), plates: new Map() },
      cutaway: true, shadows: true, sunShadow: null, wallTop: 0, cursor: null, editCursor: null,
      lod: { dense: false, enabled: true, chunks: [], pickGroups: new WeakMap() },
      resolution: { level: 0, lastFrame: 0, slow: 0, fast: 0, idle: 0 },
      isoWalls: true, // Iso-only wall display toggle (display only; never touches map data or collision)
      mini: { on: true, key: '', plan: null, map: null, footprint: [] },
    };

    function loadThree() {
      if (window.THREE) return Promise.resolve(window.THREE);
      if (!gl.loading) {
        gl.loading = new Promise((resolve, reject) => {
          const script = document.createElement('script');
          script.src = 'vendor/three.min.js';
          script.onload = () => (window.THREE ? resolve(window.THREE) : reject(new Error('three.js 未定义')));
          script.onerror = () => reject(new Error('vendor/three.min.js 加载失败'));
          document.head.appendChild(script);
        }).catch(error => { gl.loading = null; throw error; });
      }
      return gl.loading;
    }

    const floorOf = id => (state.data?.floors || []).find(item => item.id === id) || null;
    const elevationOf = id => (Number.isFinite(floorOf(id)?.elevation) ? floorOf(id).elevation : 0);
    // One wall-height rule shared with walk collision, validation and every exporter
    // (map-geometry resolveRoomWallHeight: rooms[].wallHeight, else the storey height).
    const wallHeightOf = room => window.WorkbenchGeometry.resolveRoomWallHeight(room, window.WorkbenchGeometry.floorHeightIn(state.data, room.floorId));
    // What the current view draws: editing views section walls at CUT_HEIGHT, walk shows the truth.
    const shownWallHeight = room => (gl.cutaway ? Math.min(wallHeightOf(room), CUT_HEIGHT) : wallHeightOf(room));
    const color3d = (value, fallback) => (/^#[0-9a-f]{6}$/i.test(String(value || '')) ? value : fallback);
    const themeColor = (name, fallback) => {
      const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      return /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
    };
    // Walk-mode sky (vertical gradient), cached per theme; scene.background is never disposed.
    const skyCache = {};
    function skyTexture(THREE, dark) {
      const key = dark ? 'dark' : 'light';
      if (skyCache[key]) return skyCache[key];
      const canvas = document.createElement('canvas');
      canvas.width = 4;
      canvas.height = 256;
      const pen = canvas.getContext('2d');
      const grad = pen.createLinearGradient(0, 0, 0, 256);
      if (dark) {
        grad.addColorStop(0, '#0f1a2b');
        grad.addColorStop(.6, '#22344d');
        grad.addColorStop(1, '#3b4a5c');
      } else {
        grad.addColorStop(0, '#6fa3d6');
        grad.addColorStop(.55, '#a9cbe8');
        grad.addColorStop(1, '#e4eef3');
      }
      pen.fillStyle = grad;
      pen.fillRect(0, 0, 4, 256);
      const texture = new THREE.CanvasTexture(canvas);
      if ('colorSpace' in texture && THREE.SRGBColorSpace) texture.colorSpace = THREE.SRGBColorSpace;
      skyCache[key] = texture;
      return texture;
    }

    // Split a convex face by an arbitrary half-plane: nx*x + nz*z + c >= 0 is inside the opening.
    function splitFloorFacePlane(face, nx, nz, c) {
      const inside = [], outside = [];
      let previous = face[face.length - 1];
      let previousDistance = nx * previous[0] + nz * previous[1] + c;
      for (const point of face) {
        const distance = nx * point[0] + nz * point[1] + c;
        if ((previousDistance < 0 && distance > 0) || (previousDistance > 0 && distance < 0)) {
          const t = previousDistance / (previousDistance - distance);
          const crossing = [previous[0] + (point[0] - previous[0]) * t, previous[1] + (point[1] - previous[1]) * t];
          inside.push(crossing);
          outside.push(crossing);
        }
        if (distance >= 0) inside.push(point);
        if (distance <= 0) outside.push(point);
        previous = point;
        previousDistance = distance;
      }
      return [inside, outside];
    }

    function normalizeOpeningClip(op) {
      if (!op) return null;
      let pts = Array.isArray(op.points) && op.points.length >= 3
        ? op.points
        : (Number.isFinite(op.minX) && Number.isFinite(op.maxX) && Number.isFinite(op.minZ) && Number.isFinite(op.maxZ)
          ? [[op.minX, op.minZ], [op.maxX, op.minZ], [op.maxX, op.maxZ], [op.minX, op.maxZ]]
          : null);
      if (!pts || pts.length < 3) return null;
      let signed = 0;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        signed += a[0] * b[1] - b[0] * a[1];
      }
      if (Math.abs(signed) < 1e-6) return null;
      if (signed < 0) pts = [...pts].reverse(); // ensure CCW so inward normal is (-dz, dx)
      const box = op.box || {
        minX: Math.min(...pts.map(p => p[0])), maxX: Math.max(...pts.map(p => p[0])),
        minZ: Math.min(...pts.map(p => p[1])), maxZ: Math.max(...pts.map(p => p[1])),
      };
      const planes = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        const dx = b[0] - a[0], dz = b[1] - a[1];
        const len = Math.hypot(dx, dz);
        if (len < 1e-6) continue;
        const nx = -dz / len, nz = dx / len;
        planes.push([nx, nz, -(nx * a[0] + nz * a[1])]);
      }
      return { box, planes };
    }

    function cutFloorGeometry(THREE, geometry, openings, uvBounds) {
      if (!openings.length && !uvBounds) return geometry;
      geometry.computeBoundingBox();
      const { min, max } = geometry.boundingBox;
      const cuts = openings
        .map(normalizeOpeningClip)
        .filter(c => c && c.box.minX < max.x && c.box.maxX > min.x && c.box.minZ < max.y && c.box.maxZ > min.y);
      if (!cuts.length && !uvBounds) return geometry;

      const source = geometry.getAttribute('position');
      const index = geometry.getIndex();
      const vertices = [], uv = [];
      const uvAt = uvBounds
        ? ([x, z]) => [(x - uvBounds.minX) / (uvBounds.maxX - uvBounds.minX),
          (z - uvBounds.minZ) / (uvBounds.maxZ - uvBounds.minZ)]
        : point => point;
      for (let i = 0; i < index.count; i += 3) {
        const triangle = [];
        for (let j = 0; j < 3; j++) {
          const vertex = index.getX(i + j);
          triangle.push([source.getX(vertex), source.getY(vertex)]);
        }
        let faces = [triangle];
        for (const cut of cuts) {
          const remaining = [];
          for (const face of faces) {
            let within = face;
            for (const [nx, nz, c] of cut.planes) {
              if (within.length < 3) break;
              const [inside, outside] = splitFloorFacePlane(within, nx, nz, c);
              if (outside.length >= 3) remaining.push(outside);
              within = inside;
            }
          }
          faces = remaining;
        }
        for (const [a, ...rest] of faces) {
          for (let j = 1; j < rest.length; j++) {
            const b = rest[j - 1], c = rest[j];
            const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
            if (Math.abs(area) < 1e-8) continue;
            for (const point of [a, b, c]) {
              vertices.push(point[0], point[1], 0);
              uv.push(...uvAt(point));
            }
          }
        }
      }
      if (!vertices.length) {
        geometry.dispose();
        return null;
      }
      const clipped = new THREE.BufferGeometry();
      clipped.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
      clipped.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      clipped.computeVertexNormals();
      geometry.dispose();
      return clipped;
    }

    // Plan (x, z) → world (x, up, -z), so the 3D view reads north-up like the 2D map.
    function planMesh(THREE, points, { y, depth = 0, color, opacity = 1, material = null, openings = [], uvBounds = null }) {
      const shape = new THREE.Shape();
      points.forEach(([x, z], index) => (index ? shape.lineTo(x, z) : shape.moveTo(x, z)));
      shape.closePath();
      const geometry = depth > 0
        ? new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false })
        : cutFloorGeometry(THREE, new THREE.ShapeGeometry(shape), openings, uvBounds);
      if (!geometry) return null;
      const mesh = new THREE.Mesh(geometry, material || new THREE.MeshLambertMaterial({
        color, transparent: opacity < 1, opacity, side: THREE.DoubleSide, depthWrite: opacity >= 1,
      }));
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = y;
      mesh.userData.flat = depth <= 0;
      return mesh;
    }

    function outline(THREE, points, y, material) {
      return new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points.map(([x, z]) => new THREE.Vector3(x, y, -z))), material);
    }

    // Horizontal box from plan point a to b, standing on y.
    function segmentBox(THREE, a, b, { y, height, width, material }) {
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(dx, dz), height, width), material);
      mesh.position.set((a[0] + b[0]) / 2, y + height / 2, -(a[1] + b[1]) / 2);
      mesh.rotation.y = Math.atan2(dz, dx);
      return mesh;
    }

    // Flat ribbon between two world points; follows slopes (cross-floor routes).
    function ribbon(THREE, from, to, { width, material }) {
      const axis = to.clone().sub(from);
      const length = axis.length();
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(length, .06, width), material);
      axis.normalize();
      let side = new THREE.Vector3().crossVectors(axis, new THREE.Vector3(0, 1, 0));
      if (side.lengthSq() < 1e-6) side = new THREE.Vector3(0, 0, 1);
      side.normalize();
      const up = new THREE.Vector3().crossVectors(side, axis);
      mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(axis, up, side));
      mesh.position.copy(from).add(to).multiplyScalar(.5);
      return mesh;
    }

    const G = window.WorkbenchGeometry;

    // Merge many indexed geometries (each with its own transform) into one, keeping
    // material groups, so hundreds of wall pieces cost one draw call per material.
    function mergeMeshes(THREE, parts) {
      const positions = [], normals = [], colors = [], byMaterial = new Map();
      for (const { geometry, matrix, color } of parts) {
        const g = geometry.clone().applyMatrix4(matrix);
        const base = positions.length / 3;
        for (const value of g.attributes.position.array) positions.push(value);
        for (const value of g.attributes.normal.array) normals.push(value);
        if (color) {
          for (let k = 0; k < g.attributes.position.count; k++) colors.push(color.r, color.g, color.b);
        }
        const groups = g.groups.length ? g.groups : [{ start: 0, count: g.index ? g.index.count : g.attributes.position.count, materialIndex: 0 }];
        for (const group of groups) {
          const materialIndex = color ? 0 : group.materialIndex;
          if (!byMaterial.has(materialIndex)) byMaterial.set(materialIndex, []);
          const list = byMaterial.get(materialIndex);
          for (let k = group.start; k < group.start + group.count; k++) list.push(base + (g.index ? g.index.getX(k) : k));
        }
        g.dispose();
      }
      const merged = new THREE.BufferGeometry();
      merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
      if (colors.length) merged.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      const index = [];
      for (const materialIndex of [...byMaterial.keys()].sort((a, b) => a - b)) {
        merged.addGroup(index.length, byMaterial.get(materialIndex).length, materialIndex);
        for (const value of byMaterial.get(materialIndex)) index.push(value);
      }
      merged.setIndex(index);
      return merged;
    }

    // The original meshes still carry entity IDs and exact raycast geometry.
    // Draw nearby opaque meshes together, keeping small enough bounds for frustum culling.
    function batchStaticMeshes(THREE, scene, meshes) {
      const batches = new Map();
      const center = new THREE.Vector3();
      for (const mesh of meshes) {
        mesh.geometry.computeBoundingBox();
        mesh.geometry.boundingBox.getCenter(center).applyMatrix4(mesh.matrixWorld);
        const { castShadow, receiveShadow } = mesh;
        const { side } = mesh.material;
        // Larger tiles avoid hundreds of singleton batches on sparse or multi-storey maps.
        const tileSize = mesh.userData.smallProp ? 24 : 48;
        const key = [chunkOf(center, tileSize), side, castShadow, receiveShadow, Boolean(mesh.userData.smallProp)].join('|');
        if (!batches.has(key)) batches.set(key, []);
        batches.get(key).push(mesh);
      }
      const materials = new Map();
      for (const meshes of batches.values()) {
        const smallProp = meshes[0].userData.smallProp;
        if (meshes.length < 2) {
          if (smallProp) registerDetail(meshes[0], DETAIL_CLUSTERS.smallProp, meshes);
          continue;
        }
        const { castShadow, receiveShadow, material } = meshes[0];
        if (!materials.has(material.side)) {
          materials.set(material.side, new THREE.MeshLambertMaterial({ vertexColors: true, side: material.side }));
        }
        const parts = meshes.map(mesh => ({ geometry: mesh.geometry, matrix: mesh.matrixWorld, color: mesh.material.color }));
        const batch = new THREE.Mesh(mergeMeshes(THREE, parts), materials.get(material.side));
        batch.castShadow = castShadow;
        batch.receiveShadow = receiveShadow;
        scene.add(batch);
        scene.remove(...meshes);
        if (smallProp) registerDetail(batch, DETAIL_CLUSTERS.smallProp, meshes);
        for (const mesh of meshes) {
          if (!mesh.userData.id) mesh.geometry.dispose();
        }
      }
    }

    function chunkOf({ x, y, z }, tileSize) {
      return `${Math.floor(x / tileSize)}|${Math.floor(y / 8)}|${Math.floor(z / tileSize)}`;
    }

    function registerDetail(mesh, distance, pickables = [], deferred = null) {
      mesh.updateMatrixWorld(true);
      const bounds = deferred?.bounds || new gl.THREE.Box3().setFromObject(mesh);
      const ids = new Set(pickables.map(object => object.userData.id));
      gl.lod.chunks.push({ mesh, bounds, distance, ids, buildGeometry: deferred?.buildGeometry });
      for (const object of pickables) gl.lod.pickGroups.set(object, mesh);
    }

    function updateDetailVisibility() {
      const eye = gl.camera.position;
      const camFov = Number.isFinite(gl.camera?.fov) ? gl.camera.fov : DEFAULT_FOV;
      const fovScale = Math.tan(DEFAULT_FOV * Math.PI / 360) / Math.tan(camFov * Math.PI / 360);
      for (const chunk of gl.lod.chunks) {
        const { mesh, bounds, distance, ids } = chunk;
        // Hysteresis prevents flashing while moving along a chunk boundary.
        const threshold = (distance + (mesh.visible ? 6 : -6)) * fovScale;
        const visible = !gl.lod.enabled || ids.has(state.selected) || bounds.distanceToPoint(eye) <= threshold;
        if (visible && chunk.buildGeometry) {
          mesh.geometry.dispose();
          mesh.geometry = chunk.buildGeometry();
          chunk.buildGeometry = null;
        }
        if (mesh.visible === visible) continue;
        mesh.visible = visible;
        if (mesh.castShadow && gl.sunShadow) gl.sunShadow.needsUpdate = true;
      }
    }

    // Closed plan outlines and loose segments, all as one LineSegments.
    function linesMesh(THREE, { loops = [], segments = [] }, material) {
      const positions = [];
      for (const { points, y } of loops) {
        points.forEach((a, index) => {
          const b = points[(index + 1) % points.length];
          positions.push(a[0], y, -a[1], b[0], y, -b[1]);
        });
      }
      for (const [a, b] of segments) positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      return new THREE.LineSegments(geometry, material);
    }

    // All edge outlines of many meshes as one LineSegments.
    function mergedEdgeGeometry(THREE, parts) {
      const positions = [];
      for (const { geometry, matrix } of parts) {
        const edges = new THREE.EdgesGeometry(geometry).applyMatrix4(matrix);
        positions.push(...edges.attributes.position.array);
        edges.dispose();
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      return geometry;
    }

    function mergedEdges(THREE, parts, material) {
      return new THREE.LineSegments(mergedEdgeGeometry(THREE, parts), material);
    }

    function addDetailOutlines(THREE, scene, parts, material) {
      if (!parts.length) return;
      if (!gl.lod.dense) {
        scene.add(mergedEdges(THREE, parts, material));
        return;
      }
      const chunks = new Map();
      const center = new THREE.Vector3();
      const partBounds = new THREE.Box3();
      for (const part of parts) {
        part.geometry.computeBoundingBox();
        const key = chunkOf(part.geometry.boundingBox.getCenter(center).applyMatrix4(part.matrix), 40);
        if (!chunks.has(key)) chunks.set(key, { bounds: new THREE.Box3(), parts: [] });
        const chunk = chunks.get(key);
        chunk.bounds.union(partBounds.copy(part.geometry.boundingBox).applyMatrix4(part.matrix));
        chunk.parts.push(part);
      }
      for (const { bounds, parts } of chunks.values()) {
        const outline = new THREE.LineSegments(new THREE.BufferGeometry(), material);
        scene.add(outline);
        registerDetail(outline, DETAIL_CLUSTERS.outline, [], {
          bounds,
          buildGeometry: () => mergedEdgeGeometry(THREE, parts),
        });
      }
    }

    function textSprite(THREE, text, { color = '#35443c', background = null } = {}) {
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      const font = '600 40px "Microsoft YaHei", sans-serif';
      context.font = font;
      canvas.width = Math.ceil(context.measureText(text).width) + 28;
      canvas.height = 60;
      context.font = font;
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      if (background) {
        context.fillStyle = background;
        context.fillRect(0, 4, canvas.width, 52);
      } else {
        context.lineWidth = 8;
        context.strokeStyle = 'rgba(246,241,229,.95)';
        context.strokeText(text, canvas.width / 2, 31);
      }
      context.fillStyle = color;
      context.fillText(text, canvas.width / 2, 31);
      const texture = new THREE.CanvasTexture(canvas);
      texture.minFilter = THREE.LinearFilter;
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true }));
      sprite.renderOrder = 10;
      sprite.userData.aspect = canvas.width / canvas.height;
      return sprite;
    }

    function disposeObject(root) {
      const geometries = new Set(), materials = new Set(), textures = new Set();
      const collect = object => {
        if (object.geometry) geometries.add(object.geometry);
        for (const material of [].concat(object.material || [])) materials.add(material);
        object.shadow?.dispose();
      };
      root.traverse(collect);
      if (root === gl.scene) {
        // Batch members are detached from the draw tree and retain pick geometry.
        for (const object of gl.pickables) if (!object.parent) collect(object);
      }
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) {
        if (material.map) textures.add(material.map);
        material.dispose();
      }
      for (const texture of textures) texture.dispose();
    }

    // Spatial review notes anchored to route IDs. Each label follows its world point
    // as the camera moves. Ordinary maps without route notes keep their original view.
    let reviewCanvas, reviewMenu, reviewGroup = '', reviewRoutes = [], reviewNotes = [];
    function buildRouteReview(data) {
      const routes = new Map((data.routes || []).map(r => [r.id, r]));
      const notes = (data.reviewNotes || []).filter(n => n.at && routes.has(n.targetId) && ctx.floorMatches(n));
      const annotated = new Set(notes.map(n => n.targetId));
      const groupOf = route => route.name.split(/\s+[①②③④⑤⑥⑦⑧⑨⑩\d]/u)[0];
      const groups = [...new Set(notes.map(n => groupOf(routes.get(n.targetId))))];
      const params = new URLSearchParams(location.hash.slice(1));
      reviewGroup = groups.includes(params.get('track')) ? params.get('track') : '';
      reviewRoutes = [...routes.values()].filter(r => annotated.has(r.id) && (!reviewGroup || groupOf(r) === reviewGroup));
      const enabled = new Set(reviewRoutes.map(r => r.id));
      reviewNotes = notes.filter(n => enabled.has(n.targetId));
      reviewMenu.replaceChildren();
      reviewMenu.hidden = !groups.length || !state.layers.routes;
      if (reviewMenu.hidden) return;
      const legend = document.createElement('strong');
      legend.textContent = '动线标注';
      reviewMenu.append(legend);
      for (const group of ['', ...groups]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = group || '全部';
        button.setAttribute('aria-pressed', String(reviewGroup === group));
        button.onclick = () => {
          const next = new URLSearchParams(location.hash.slice(1));
          if (group) next.set('track', group); else next.delete('track');
          history.replaceState(null, '', '#' + next);
          gl.signature = '';
          sync();
          $('gl3d').focus({ preventScroll: true });
        };
        reviewMenu.append(button);
      }
    }

    function drawRouteReview(width, height) {
      if (!reviewCanvas) return;
      if (!state.layers.routes || !reviewNotes.length) {
        reviewCanvas.hidden = true;
        return;
      }
      reviewCanvas.hidden = false;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      if (reviewCanvas.width !== Math.round(width * ratio) || reviewCanvas.height !== Math.round(height * ratio)) {
        reviewCanvas.width = Math.round(width * ratio);
        reviewCanvas.height = Math.round(height * ratio);
      }
      const pen = reviewCanvas.getContext('2d');
      pen.setTransform(ratio, 0, 0, ratio, 0, 0);
      pen.clearRect(0, 0, width, height);
      const project = (x,z,y) => {
        const p = new gl.THREE.Vector3(x,y,-z).project(gl.camera);
        return { x:(p.x+1)*width/2, y:(1-p.y)*height/2, valid:p.z>-1 && p.z<1 };
      };
      const onScreen = p => p.valid && p.x>0 && p.x<width && p.y>0 && p.y<height;
      const routes = new Map(reviewRoutes.map(r => [r.id,r]));
      for (const r of reviewRoutes) {
        const y = elevationOf(r.floorId), color = color3d(r.color, ROUTE_COLORS[r.kind]);
        for (const section of ctx.visibleRouteSections(r)) {
          let travel = 0;
          for (let i=1; i<section.length; i++) {
            const a=section[i-1], b=section[i], length=Math.hypot(b[0]-a[0], b[1]-a[1]);
            const s=project(a[0],a[1],(a[2]??y)+.14), e=project(b[0],b[1],(b[2]??y)+.14);
            if (!s.valid || !e.valid || length<.01) continue;
            // Keep a focused route visible at the lip of a raised platform.
            if (reviewGroup && Math.hypot(e.x-s.x,e.y-s.y)/length >= 7) {
              pen.beginPath(); pen.moveTo(s.x,s.y); pen.lineTo(e.x,e.y);
              pen.strokeStyle=color; pen.lineWidth=2.6; pen.stroke();
            }
            for (let at=3.5-travel;at<=length;at+=3.5) {
              const t=at/length, x=s.x+(e.x-s.x)*t, py=s.y+(e.y-s.y)*t;
              if (Math.hypot(e.x-s.x,e.y-s.y)/length < 7) continue;
              pen.save(); pen.translate(x,py); pen.rotate(Math.atan2(e.y-s.y,e.x-s.x));
              pen.beginPath(); pen.moveTo(6,0); pen.lineTo(-5,-4.5); pen.lineTo(-3,0); pen.lineTo(-5,4.5); pen.closePath();
              pen.fillStyle=color; pen.strokeStyle='white'; pen.lineWidth=1.4; pen.stroke(); pen.fill(); pen.restore();
            }
            travel=(travel+length)%3.5;
          }
        }
      }
      if (!state.layers.labels) return;
      pen.font='600 16px "Microsoft YaHei", sans-serif';
      const pins = [];
      for (const n of reviewNotes) {
        const r=routes.get(n.targetId), [x,z]=n.at;
        const near=r.points.reduce((a,b) => Math.hypot(a[0]-x,a[1]-z)<Math.hypot(b[0]-x,b[1]-z)?a:b);
        const p=project(x,z,(near[2]??elevationOf(r.floorId))+.22);
        const meter=project(x+1,z,(near[2]??elevationOf(r.floorId))+.22);
        const meterZ=project(x,z+1,(near[2]??elevationOf(r.floorId))+.22);
        if (!onScreen(p) || Math.max(Math.hypot(meter.x-p.x,meter.y-p.y),Math.hypot(meterZ.x-p.x,meterZ.y-p.y))<7) continue;
        pins.push({p, text:n.text, color:color3d(r.color,ROUTE_COLORS[r.kind]), w:pen.measureText(n.text).width+24});
      }
      if (!pins.length) return;
      const mid=pins.reduce((s,o)=>s+o.p.x,0)/pins.length;
      for (const left of [true,false]) {
        const side=pins.filter(o=>(o.p.x<=mid)===left).sort((a,b)=>a.p.y-b.p.y);
        const gap=35, cardH=28;
        if (!side.length) continue;
        const extent=left ? Math.min(...side.map(o=>o.p.x)) : Math.max(...side.map(o=>o.p.x));
        let prev=39;
        for (let i=0;i<side.length;i++) {
          const o=side[i];
          const cy=Math.min(Math.max(o.p.y,prev+gap),height-24-gap*(side.length-i-1));
          prev=cy;
          const bx=Math.max(5,Math.min(width-o.w-5,left?extent-55-o.w:extent+55));
          const edge=left?bx+o.w:bx, dir=left?1:-1;
          pen.strokeStyle=o.color;pen.lineWidth=1.6;pen.beginPath();pen.moveTo(o.p.x,o.p.y);pen.lineTo(edge+dir*15,cy);pen.lineTo(edge,cy);pen.stroke();
          pen.fillStyle=o.color;pen.beginPath();pen.arc(o.p.x,o.p.y,4.5,0,2*Math.PI);pen.fill();pen.strokeStyle='white';pen.stroke();
          pen.fillStyle='rgba(255,253,246,.97)';pen.strokeStyle=o.color;pen.beginPath();pen.roundRect(bx,cy-cardH/2,o.w,cardH,5);pen.fill();pen.stroke();
          pen.fillStyle=o.color;pen.textBaseline='middle';pen.fillText(o.text,bx+12,cy+.5);
        }
      }
    }


    const sceneStats = {fullBuilds:0, incrementalStateSyncs:0};
    let stateVisuals = new Map(), visualOverrides = {}, worldDirty = false;
    function registerVisual(id, update) {
      if (!stateVisuals.has(id)) stateVisuals.set(id,[]);
      stateVisuals.get(id).push(update);
      update(visualOverrides[id]);
    }
    function syncVisuals() {
      const values = ctx.overrides?.() || {};
      worldDirty = false;
      let changed = false;
      for (const id of new Set([...Object.keys(visualOverrides),...Object.keys(values)])) {
        if (visualOverrides[id] === values[id]) continue;
        changed = true;
        for (const update of stateVisuals.get(id)||[]) update(values[id]);
      }
      if (changed) {
        visualOverrides = {...values};
        sceneStats.incrementalStateSyncs++;
        gl.mini.plan = null;
        if (gl.sunShadow) gl.sunShadow.needsUpdate = true;
      }
    }
    function build() {
      sceneStats.fullBuilds++;
      stateVisuals = new Map();
      visualOverrides = {...ctx.overrides?.()};
      worldDirty = false;
      buildRouteReview(state.data);
      const THREE = gl.THREE;
      const data = state.data;
      const layers = state.layers;
      if (gl.scene) disposeObject(gl.scene);
      gl.lod.dense = (data.rooms?.length || 0) >= 120 || (data.objects?.length || 0) >= 240;
      gl.lod.chunks = [];
      gl.lod.pickGroups = new WeakMap();
      gl.helper = null;
      gl.tag = null;
      gl.cursor = null;
      gl.editCursor = null;
      gl.editHandles = [];
      gl.patrolPickables = [];
      const dark = ctx.theme?.() === 'dark';
      const overrides = ctx.overrides?.() || {};   // state preview: object id → state id, door id → open/closed
      const scene = new THREE.Scene();
      // Walk restores the real building: every floor (upper slabs are the ceilings of the rooms
      // below), true wall heights, opaque roofs and a sky over open spaces. Editing views keep the
      // floor selection and the page's canvas colour so 2D and 3D sit on the same sheet.
      const walkReal = isWalk();
      scene.background = walkReal ? skyTexture(THREE, dark) : new THREE.Color(themeColor('--canvas', dark ? '#1c211d' : '#f8f5ea'));
      // Sun with a shadow camera sized to the visible map; a shadow-only ground slab
      // catches cast shadows directly on the canvas sheet without changing its colour.
      const bounds = ctx.boundsOf(data, walkReal ? 'all' : state.floor);
      const visibleFloorIds = walkReal ? (data.floors || []).map(f => f.id) : (ctx.selectedFloorIds ? ctx.selectedFloorIds() : (state.floor === 'all' ? (data.floors || []).map(f => f.id) : [state.floor]));
      const visibleFloors = visibleFloorIds.map(floorOf).filter(Boolean);
      const isAllFloors = walkReal || (ctx.isAllFloors ? ctx.isAllFloors() : (state.floor === 'all'));
      const isFloorShown = fid => walkReal || (ctx.floorSelected ? ctx.floorSelected(fid) : (state.floor === 'all' || state.floor === fid));
      const lowest = Math.min(0, ...visibleFloors.map(floor => floor.elevation || 0));
      const center = [(bounds.minX + bounds.maxX) / 2, lowest, -(bounds.minZ + bounds.maxZ) / 2];
      const radius = Math.hypot(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) / 2 + 6;
      scene.add(new THREE.HemisphereLight(0xffffff, 0xb9b09c, gl.shadows ? .7 : .9));
      const sun = new THREE.DirectionalLight(0xfff4e0, gl.shadows ? .9 : .75);
      sun.position.set(center[0] + radius * .55, lowest + radius * 1.3 + 20, center[2] + radius * .75);
      sun.target.position.set(...center);
      scene.add(sun, sun.target);
      gl.sunShadow = null;
      if (gl.shadows) {
        sun.castShadow = true;
        Object.assign(sun.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius, near: 1, far: radius * 5 + 80 });
        sun.shadow.camera.updateProjectionMatrix();
        sun.shadow.mapSize.set(radius > 120 ? 4096 : 2048, radius > 120 ? 4096 : 2048);
        sun.shadow.bias = -.0006;
        sun.shadow.normalBias = .03;
        // This light is fixed in world space. Camera movement does not change its shadow map.
        sun.shadow.autoUpdate = false;
        sun.shadow.needsUpdate = true;
        gl.sunShadow = sun.shadow;
      }
      const ground = new THREE.Mesh(
        new THREE.PlaneGeometry(radius * 3, radius * 3),
        new THREE.ShadowMaterial({ color: dark ? 0x000000 : 0x3a332a, opacity: dark ? .32 : .12, transparent: true }),
      );
      ground.rotation.x = -Math.PI / 2;
      ground.position.set(center[0], lowest - .08, center[2]);
      ground.receiveShadow = true;
      ground.userData.flat = true;
      scene.add(ground);
      gl.pickables = [];
      gl.labels = [];
      gl.roofMeshes = [];
      gl.storyMarkers = new Map();
      const debugParts = [];
      gl.terrainRuntime = null;
      gl.artRuntime = null;
      if (gl.vfxRuntime) { try { gl.vfxRuntime.dispose(); } catch (_) {} gl.vfxRuntime = null; }
      gl.playerProxy = null;
      gl.trailLine = null;
      gl.walls = 0;
      gl.wallTop = 0;
      gl.ghosts = 0;
      const staticMeshes = [];
      const pick = (object, id, type) => {
        object.userData.id = id;
        object.userData.type = type;
        gl.pickables.push(object);
        scene.add(object);
        return object;
      };
      const roomsByFloor = new Map();
      for (const room of data.rooms || []) {
        if (!room.points?.length) continue;
        if (!roomsByFloor.has(room.floorId)) roomsByFloor.set(room.floorId, []);
        roomsByFloor.get(room.floorId).push(room);
      }
      const shown = list => (walkReal ? (list || []) : (list || []).filter(entity => ctx.floorMatches(entity)));
      // Unified floor openings (both 8-angle stairs and compact vertical ladder hatches)
      const openingsByFloor = G.collectFloorOpenings ? G.collectFloorOpenings(data, { overrides }) : new Map();
      const openingsFor = floorId => openingsByFloor.get(floorId) || [];
      const fieldPlane = (bounds, floorId, lift, texture) => {
        const { minX, minZ, maxX, maxZ } = bounds;
        const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
        const plane = planMesh(THREE, [[minX, minZ], [maxX, minZ], [maxX, maxZ], [minX, maxZ]], {
          y: elevationOf(floorId) + lift, material, openings: openingsFor(floorId), uvBounds: bounds,
        });
        if (!plane) {
          material.dispose();
          texture.dispose();
        }
        return plane;
      };

      if (layers.grid) {
        const b = ctx.boundsOf(data, state.floor);
        const size = Math.ceil(Math.max(b.maxX - b.minX, b.maxZ - b.minZ) / 5) * 5 + 10;
        const floors = visibleFloors;
        const grid = new THREE.GridHelper(size, size / 5, dark ? 0x3e4a45 : 0xc9bea9, dark ? 0x333d39 : 0xd8cdb8);
        grid.material.transparent = true;
        grid.material.opacity = .45;
        grid.position.set((b.minX + b.maxX) / 2, Math.min(0, ...floors.map(f => f.elevation || 0)) - .06, -(b.minZ + b.maxZ) / 2);
        scene.add(grid);
      }

      if (layers.rooms) {
        // Unselected floors stay as faint plates so single or multi-selected floors keep vertical context.
        if (!isAllFloors) {
          const ghostLine = new THREE.LineBasicMaterial({ color: 0x8a7a66, transparent: true, opacity: .3 });
          const ghostMaterial = new THREE.MeshLambertMaterial({
            color: 0xcfc4ae, transparent: true, opacity: .14, side: THREE.DoubleSide, depthWrite: false,
          });
          const ghostLoops = [];
          const ghostPlates = new Map();
          for (const room of data.rooms || []) {
            if (!room.points?.length || isFloorShown(room.floorId)) continue;
            const y = elevationOf(room.floorId);
            const plate = planMesh(THREE, room.points, { y: 0, material: ghostMaterial, openings: openingsFor(room.floorId) });
            if (plate) {
              plate.updateMatrix();
              if (!ghostPlates.has(y)) ghostPlates.set(y, []);
              ghostPlates.get(y).push({ geometry: plate.geometry, matrix: plate.matrix });
            }
            ghostLoops.push({ points: room.points, y: y + .02 });
            gl.ghosts += 1;
          }
          for (const [y, parts] of ghostPlates) {
            const batch = new THREE.Mesh(mergeMeshes(THREE, parts), ghostMaterial);
            batch.position.y = y;
            scene.add(batch);
            for (const part of parts) part.geometry.dispose();
          }
          if (ghostLoops.length) scene.add(linesMesh(THREE, { loops: ghostLoops }, ghostLine));
        }
        const outlineMaterial = new THREE.LineBasicMaterial({ color: 0x6b5b45 });
        const roomLoops = [];
        for (const room of shown(data.rooms)) {
          if (!room.points?.length) continue;
          const y = elevationOf(room.floorId);
          const plate = planMesh(THREE, room.points, {
            y, color: color3d(room.color, '#e7dcc5'), openings: openingsFor(room.floorId),
          });
          if (plate) staticMeshes.push(pick(plate, room.id, 'room'));
          roomLoops.push({ points: room.points, y: y + .02 });
        }
        scene.add(linesMesh(THREE, { loops: roomLoops }, outlineMaterial));
        // Walls come from the unified layout (map-geometry buildWallLayout: wallHeight / openEdges /
        // edgeOverrides + door and window cuts) — the same result walk collision and every exporter
        // use. Editing views (cutaway on: persp / iso) section every wall at CUT_HEIGHT with the cut
        // face drawn dark like a plan section; low walls keep their own cap, railings stay posts +
        // rails, doors keep their frames and windows their glass (or a blue mark on the cut face when
        // the whole window sits above the section). Walk (cutaway off) shows true heights. Iso can hide
        // walls entirely — display only, the data and collision never change.
        const wallsHidden = isIso() && !gl.isoWalls;
        const cutH = gl.cutaway ? CUT_HEIGHT : Infinity;
        const wallSide = new THREE.MeshLambertMaterial({ color: 0xe9e0cd });
        const cutTop = new THREE.MeshLambertMaterial({ color: 0x4d4437 });
        const trueTop = new THREE.MeshLambertMaterial({ color: 0xd7ccb5 });
        const lowSide = new THREE.MeshLambertMaterial({ color: 0xdccfb3 });
        const lowTop = new THREE.MeshLambertMaterial({ color: 0xbfae8a });
        const boxMats = (side, top) => [side, side, top, side, side, side];
        const wallStyles = {
          cut: { mats: boxMats(wallSide, cutTop), parts: [] },
          full: { mats: boxMats(wallSide, trueTop), parts: [] },
          low: { mats: boxMats(lowSide, lowTop), parts: [] },
          lowCut: { mats: boxMats(lowSide, cutTop), parts: [] },
        };
        const railMat = new THREE.MeshLambertMaterial({ color: 0x6f6a60 });
        const glassMat = new THREE.MeshLambertMaterial({ color: 0x9fc6d8, transparent: true, opacity: walkReal ? .3 : .45, side: THREE.DoubleSide, depthWrite: false });
        const frameMat = new THREE.MeshLambertMaterial({ color: 0x55636b });
        const doorFrameMat = new THREE.MeshLambertMaterial({ color: 0x7a5a43 });
        const markerMat = new THREE.MeshLambertMaterial({ color: 0x4f97c0 });
        const edgeMaterial = new THREE.LineBasicMaterial({ color: 0x5f5140, transparent: true, opacity: .45 });
        const leafMaterial = new THREE.MeshLambertMaterial({ color: 0x3f3a33, transparent: true, opacity: .85 });
        const railParts = [], frameParts = [], doorFrameParts = [];
        const pushPart = (list, mesh) => {
          mesh.updateMatrix();
          list.push({ geometry: mesh.geometry, matrix: mesh.matrix });
        };
        const along = (p, q, d) => {
          const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
          return [p[0] + (q[0] - p[0]) * d / len, p[1] + (q[1] - p[1]) * d / len];
        };
        // Railing = posts every ~1.2 m + top rail + mid rail (never a shortened solid wall).
        const addRailing = (p, q, y0, h) => {
          const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
          if (len < .05 || h < .05) return;
          const posts = Math.max(2, Math.round(len / 1.2) + 1);
          for (let k = 0; k < posts; k++) {
            const c = [p[0] + (q[0] - p[0]) * k / (posts - 1), p[1] + (q[1] - p[1]) * k / (posts - 1)];
            const post = new THREE.Mesh(new THREE.BoxGeometry(.06, h, .06));
            post.position.set(c[0], y0 + h / 2, -c[1]);
            pushPart(railParts, post);
          }
          pushPart(railParts, segmentBox(THREE, p, q, { y: y0 + h - .06, height: .06, width: .07, material: railMat }));
          pushPart(railParts, segmentBox(THREE, p, q, { y: y0 + h * .5 - .02, height: .04, width: .04, material: railMat }));
        };
        gl.windows = 0;
        const floorIds = wallsHidden ? [] : [...new Set(shown(data.rooms).map(room => room.floorId))];
        for (const floorId of floorIds) {
          const y = elevationOf(floorId);
          const doors = (data.doors || []).filter(door => door.floorId === floorId && door.points?.length === 2);
          const layout = G.buildWallLayout(data, floorId, { rooms: roomsByFloor.get(floorId) || [], doors });
          for (const piece of layout.pieces) {
            const top = Math.min(piece.top, cutH);
            if (top - piece.bottom <= .01) continue; // wholly above the section plane
            gl.wallTop = Math.max(gl.wallTop, top);
            if (piece.type === 'railing') {
              if (piece.part === 'wall') addRailing(piece.p, piece.q, y + piece.bottom, top - piece.bottom);
              continue;
            }
            const sectioned = top < piece.top - .01;
            const style = piece.type === 'low_wall'
              ? (sectioned ? wallStyles.lowCut : wallStyles.low)
              : (sectioned ? wallStyles.cut : wallStyles.full);
            pushPart(style.parts, segmentBox(THREE, piece.p, piece.q, { y: y + piece.bottom, height: top - piece.bottom, width: .2, material: style.mats }));
            if (piece.part === 'wall') gl.walls += 1;
          }
          for (const opening of layout.openings) {
            const { p, q } = opening;
            const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
            if (len < .1) continue;
            if (opening.kind === 'window') {
              gl.windows += 1;
              const top = Math.min(opening.top, cutH);
              if (top - opening.bottom > .02) {
                // Each pane is its own pickable mesh so windows can be selected / dragged in 3D.
                const pane = pick(segmentBox(THREE, p, q, { y: y + opening.bottom, height: top - opening.bottom, width: .03, material: glassMat }), opening.item.id, 'window');
                pane.renderOrder = 4;
                const h = top - opening.bottom;
                pushPart(frameParts, segmentBox(THREE, p, along(p, q, .06), { y: y + opening.bottom, height: h, width: .24, material: frameMat }));
                pushPart(frameParts, segmentBox(THREE, along(q, p, .06), q, { y: y + opening.bottom, height: h, width: .24, material: frameMat }));
                pushPart(frameParts, segmentBox(THREE, p, q, { y: y + opening.bottom, height: .05, width: .26, material: frameMat }));
                if (top >= opening.top - .01) pushPart(frameParts, segmentBox(THREE, p, q, { y: y + opening.top - .05, height: .05, width: .24, material: frameMat }));
                if (len > 1.5) {
                  const mid = along(p, q, len / 2 - .025);
                  pushPart(frameParts, segmentBox(THREE, mid, along(p, q, len / 2 + .025), { y: y + opening.bottom, height: h, width: .08, material: frameMat }));
                }
              } else {
                // Whole window above the section plane: a blue strip on the cut face marks it.
                pick(segmentBox(THREE, p, q, { y: y + cutH, height: .04, width: .24, material: markerMat }), opening.item.id, 'window');
              }
              continue;
            }
            // Door: frame (jambs + head) in every view, leaf between the jambs while closed.
            const door = opening.item;
            const clearTop = Math.min(opening.top, cutH);
            const jamb = Math.min(.08, len / 4);
            pushPart(doorFrameParts, segmentBox(THREE, p, along(p, q, jamb), { y, height: clearTop, width: .26, material: doorFrameMat }));
            pushPart(doorFrameParts, segmentBox(THREE, along(q, p, jamb), q, { y, height: clearTop, width: .26, material: doorFrameMat }));
            if (opening.top <= cutH) pushPart(doorFrameParts, segmentBox(THREE, p, q, { y: y + opening.top - .08, height: .08, width: .26, material: doorFrameMat }));
            {
              const leaf = pick(segmentBox(THREE, along(p, q, jamb), along(q, p, jamb), { y, height: clearTop, width: .12, material: leafMaterial }), door.id, 'door');
              leaf.userData.doorLeaf = true;
              registerVisual(door.id,value=>{leaf.visible = (value ?? door.initial ?? 'open') === 'closed';});
            }
          }
        }
        // One mesh + one outline per wall style (walls are never picked); trims are merged too.
        for (const style of Object.values(wallStyles)) {
          if (!style.parts.length) continue;
          scene.add(new THREE.Mesh(mergeMeshes(THREE, style.parts), style.mats));
          scene.add(mergedEdges(THREE, style.parts, edgeMaterial));
          style.parts.forEach(part => part.geometry.dispose());
        }
        for (const [parts, material] of [[railParts, railMat], [frameParts, frameMat], [doorFrameParts, doorFrameMat]]) {
          if (!parts.length) continue;
          scene.add(new THREE.Mesh(mergeMeshes(THREE, parts), material));
          parts.forEach(part => part.geometry.dispose());
        }
        const finishes = new Map();
        for (const object of shown(data.objects)) {
          if (!['floor-finish', 'floor-inlay'].includes(object.kind) || !object.points?.length) continue;
          const current = G.resolveObject(object, overrides);
          if (!current.present || !current.points?.length) continue;
          const lift = object.kind === 'floor-inlay' ? .025 : .015;
          const color = color3d(object.color, '#ded6c2');
          const plate = planMesh(THREE, current.points, {
            y: elevationOf(object.floorId) + current.baseHeight + lift, color,
            openings: current.baseHeight === 0 ? openingsFor(object.floorId) : [],
          });
          if (!plate) continue;
          plate.updateMatrix();
          if (!finishes.has(color)) finishes.set(color, []);
          finishes.get(color).push({ geometry: plate.geometry, matrix: plate.matrix });
          plate.material.dispose();
        }
        for (const [color, parts] of finishes) {
          scene.add(new THREE.Mesh(mergeMeshes(THREE, parts), new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide })));
          parts.forEach(part => part.geometry.dispose());
        }
      }

      // Pressure heatmap: room floors via exact room polygons; freeform terrain & bridges
      // draped on their actual per-layer walkable triangles (bridge & under-bridge separate).
      gl.heatPlanes = 0;
      if (layers.heat) {
        const allField = ctx.heatField(state.floor || 'all');
        if (allField) {
          const roomTex = new THREE.CanvasTexture(allField.canvas);
          roomTex.minFilter = THREE.LinearFilter;
          const roomMat = new THREE.MeshBasicMaterial({ map: roomTex, transparent: true, depthWrite: false });
          for (const r of data.rooms || []) {
            if (!r.points?.length || !ctx.floorMatches(r)) continue;
            const mesh = planMesh(THREE, r.points, { y: elevationOf(r.floorId) + .035, material: roomMat, openings: openingsFor(r.floorId), uvBounds: allField.bounds });
            if (!mesh) continue;
            mesh.renderOrder = 2;
            scene.add(mesh);
            gl.heatPlanes += 1;
          }
        }
        if (window.WorkbenchTerrain && data.terrain?.surfaces?.length) {
          const comp = window.WorkbenchTerrain.compileTerrain(state.data);
          for (const raw of data.terrain.surfaces) {
            if (raw.walkable === false || raw.kind === 'riverbed' || !ctx.floorMatches({ ...raw, _type: 'terrain' })) continue;
            const cs = comp.surfaces.find(x => x.id === raw.id);
            if (!cs) continue;
            const field = ctx.heatField(state.floor || 'all', [raw.id]);
            if (!field) continue;
            const fb = field.bounds;
            const pos = [], uv = [];
            for (const td of cs.triData) {
              if (!td.walkable) continue;
              for (const v of [td.a, td.c, td.b]) {
                pos.push(v[0], v[1] + .07, -v[2]);
                uv.push((v[0] - fb.minX) / Math.max(1e-6, fb.maxX - fb.minX), (fb.maxZ - v[2]) / Math.max(1e-6, fb.maxZ - fb.minZ));
              }
            }
            if (!pos.length) continue;
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
            geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
            const tex = new THREE.CanvasTexture(field.canvas);
            tex.flipY = false;
            tex.minFilter = THREE.LinearFilter;
            const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide });
            const mesh = new THREE.Mesh(geo, mat);
            mesh.renderOrder = 2;
            scene.add(mesh);
            gl.heatPlanes += 1;
          }
        }
      }

      // Extraction-distance field draped the same way, just above the heat layer.
      gl.distPlanes = 0;
      if (layers.exits) {
        const floorIds = visibleFloorIds;
        for (const floorId of floorIds) {
          const field = ctx.exitField(floorId);
          if (!field) continue;
          const fb = field.bounds;
          const texture = new THREE.CanvasTexture(field.canvas);
          texture.minFilter = THREE.LinearFilter;
          const plane = fieldPlane(fb, floorId, .045, texture);
          if (!plane) continue;
          plane.renderOrder = 3;
          scene.add(plane);
          gl.distPlanes += 1;
        }
      }

      if (layers.water) {
        for (const water of shown(data.water)) {
          if (!water.points?.length) continue;
          pick(planMesh(THREE, water.points, { y: elevationOf(water.floorId) + .04, color: '#6fa6a0', opacity: .78 }), water.id, 'water');
        }
      }

      if (layers.objects) {
        gl.dyn.crates.clear();
        gl.dyn.plates.clear();
        const objectMaterials = new Map(), objectEdges = [];
        // Keep switchable geometry out of merged static batches. Every variant retains
        // its own art, outlines and hit volumes, so changing state only toggles visibility.
        for (const object of shown(data.objects)) {
          if (!object.points?.length || ['floor-finish', 'floor-inlay'].includes(object.kind)) continue;
          const variants = object.states?.length && !G.normalizeMovableObject(object).enabled ? object.states : [null];
          for (const variant of variants) {
          const overrides = variant ? {...visualOverrides,[object.id]:variant.id} : visualOverrides;
          const first = scene.children.length, edgeStart = objectEdges.length, staticStart = staticMeshes.length;
          try {
          // Unified RuntimeEntity composition: active state (present/solid/height/points) + live crate pose!
          const caps = G.getObjectCapabilities
            ? G.getObjectCapabilities(data, object, { overrides, liveCrates: gl.playtest.crates })
            : null;
          const current = caps ? caps.rt : G.resolveObject(object, overrides, data);
          const mvCfg = caps ? caps.movableCfg : (G.normalizeMovableObject ? G.normalizeMovableObject(object) : { enabled: false });
          if (mvCfg.enabled) {
            if (!current.existsInState && !current.present) continue;
            const live = gl.playtest.crates.get(object.id);
            const cx = current.center ? current.center[0] : (live ? live.x : mvCfg.initialPosition[0]);
            const cz = current.center ? current.center[1] : (live ? live.z : mvCfg.initialPosition[1]);
            const baseY = Number.isFinite(current.baseY) ? current.baseY : (elevationOf(current.floorId ?? object.floorId) + (current.baseHeight || 0));
            const w = current.width > 0 ? current.width : mvCfg.width;
            const d = current.depth > 0 ? current.depth : mvCfg.depth;
            const h = current.height > 0 ? current.height : mvCfg.height;
            const crateColor = color3d(object.color, (caps ? caps.canCarry : mvCfg.carryable) ? '#c79348' : '#7b6c5a');
            const boxGeom = new THREE.BoxGeometry(w, h, d);
            const crateMat = new THREE.MeshLambertMaterial({ color: crateColor });
            const crateMesh = new THREE.Mesh(boxGeom, crateMat);
            crateMesh.position.set(cx, baseY + h / 2, -cz);
            crateMesh.visible = Boolean(current.present || current.carried);
            crateMesh.castShadow = true;
            crateMesh.receiveShadow = true;
            const wire = new THREE.LineSegments(
              new THREE.EdgesGeometry(boxGeom),
              new THREE.LineBasicMaterial({ color: (caps ? caps.canCarry : mvCfg.carryable) ? 0x5d3d12 : 0x352e27 }),
            );
            crateMesh.add(wire);
            // Optional art skin rides on the live crate mesh so push/carry/hide state never diverges.
            if (object.visual && gl.showArtVfx && window.WorkbenchProceduralArt?.buildObjectVisual) {
              const skin = window.WorkbenchProceduralArt.buildObjectVisual(THREE, object, current, baseY, h);
              if (skin) {
                skin.position.set(skin.position.x - cx, skin.position.y - (baseY + h / 2), skin.position.z - (-cz));
                skin.traverse(o => { o.raycast = () => {}; }); // picking stays on crate box mesh
                crateMesh.add(skin);
              }
            }
            pick(crateMesh, object.id, 'object');
            gl.dyn.crates.set(object.id, { mesh: crateMesh, width: w, depth: d, height: h, baseColor: crateColor });
            continue;
          }
          if (!current.present || !current.points?.length) continue;
          const y = Number.isFinite(current.baseY) ? current.baseY : (elevationOf(current.floorId ?? object.floorId) + (current.baseHeight || 0));
          // Art-styled whitebox component: object rules & collision come from objects[]
          // (points/height/solid/kind/states), visual is only its 3D look. Pure whitebox
          // toggle (showArtVfx === false) falls through to standard whitebox geometry.
          if (object.visual && object.kind !== 'pressure-plate' && gl.showArtVfx && window.WorkbenchProceduralArt?.buildObjectVisual) {
            const vgrp = window.WorkbenchProceduralArt.buildObjectVisual(THREE, object, current, y, current.height || 1);
            if (vgrp) {
              scene.add(vgrp);
              const box = current.box;
              const height = Math.max(.05, current.height || 1);
              const hit = planMesh(THREE, current.points, { y, depth: height, material: new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }) });
              pick(hit, object.id, 'object');
              if (!isWalk() || state.selected === object.id) {
                const line = outline(THREE, current.points, y + .05, new THREE.LineBasicMaterial({ color: color3d(object.color, '#c8b494') }));
                scene.add(line);
              }
              const cx = box ? (box.minX + box.maxX) * 0.5 : 0, cz = box ? (box.minZ + box.maxZ) * 0.5 : 0;
              if (isWalk() && object.kind === 'interaction' && current.interactable !== false) {
                const beacon = new THREE.Mesh(
                  new THREE.RingGeometry(.55, .72, 24),
                  new THREE.MeshBasicMaterial({ color: 0x36c2b4, side: THREE.DoubleSide, transparent: true, opacity: .75 }),
                );
                beacon.rotation.x = -Math.PI / 2;
                beacon.position.set(cx, y + .05, -cz);
                scene.add(beacon);
              }
              if (current.interactable !== false && Array.isArray(object.states) && object.states.length) {
                const stId = String(current.stateId || '').toLowerCase();
                const active = ['open', 'on', 'ready', 'active', 'pressed', 'unlocked', 'true', '1'].includes(stId);
                const ring = new THREE.Mesh(
                  new THREE.RingGeometry(.32, .48, 20),
                  new THREE.MeshBasicMaterial({ color: active ? 0x58d68d : 0xe0a43b, side: THREE.DoubleSide, transparent: true, opacity: .85 }),
                );
                ring.rotation.x = -Math.PI / 2;
                ring.position.set(cx, y + .06, -cz);
                scene.add(ring);
              }
              if (object.kind === 'ladder' && isWalk()) {
                const lad = G.resolveLadderGeometry ? G.resolveLadderGeometry(data, object, { overrides }) : null;
                if (lad?.climbable) {
                  for (const [bp, by] of [[lad.bottomExit, lad.bottomY], [lad.topExit, lad.topY]]) {
                    if (!bp) continue;
                    const ring = new THREE.Mesh(new THREE.RingGeometry(.34, .46, 20), new THREE.MeshBasicMaterial({ color: 0xd98a2b, side: THREE.DoubleSide, transparent: true, opacity: .72 }));
                    ring.rotation.x = -Math.PI / 2;
                    ring.position.set(bp[0], by + .05, -bp[1]);
                    scene.add(ring);
                  }
                }
              }
              continue;
            }
          }
          if (object.kind === 'ladder') {
            const lad = G.resolveLadderGeometry ? G.resolveLadderGeometry(data, object, { overrides }) : null;
            if (!lad) continue;
            const ladParts = [];
            const [rx, rz] = lad.railCenter;
            const hw = lad.width / 2;
            const railH = lad.height + (lad.isCrossFloor ? 0.92 : 0.35);
            const railGeo = new THREE.BoxGeometry(.065, railH, .065);
            for (const s of [-1, 1]) {
              const rail = new THREE.Mesh(railGeo);
              rail.position.set(rx + lad.tx * hw * s, lad.bottomY + railH / 2, -(rz + lad.tz * hw * s));
              rail.rotation.y = lad.yawRad;
              rail.updateMatrix();
              ladParts.push({ geometry: railGeo, matrix: rail.matrix.clone() });
            }
            const rungCount = Math.max(3, Math.floor(lad.height / 0.30));
            const rungGeo = new THREE.BoxGeometry(lad.width, .045, .045);
            for (let k = 0; k < rungCount; k++) {
              const yR = lad.bottomY + 0.25 + (lad.height - 0.35) * (k / Math.max(1, rungCount - 1));
              const rung = new THREE.Mesh(rungGeo);
              rung.position.set(rx, yR, -rz);
              rung.rotation.y = lad.yawRad;
              rung.updateMatrix();
              ladParts.push({ geometry: rungGeo, matrix: rung.matrix.clone() });
            }
            const mergedLad = mergeMeshes(THREE, ladParts);
            railGeo.dispose();
            rungGeo.dispose();
            const ladCol = color3d(object.color, '#b8742a');
            const ladMesh = new THREE.Mesh(
              mergedLad,
              new THREE.MeshLambertMaterial({ color: ladCol, emissive: ladCol, emissiveIntensity: lad.climbable ? .12 : 0 }),
            );
            ladMesh.castShadow = true;
            ladMesh.receiveShadow = true;
            pick(ladMesh, object.id, 'object');
            // Compact metallic hatch coaming frame on upper floor cutout
            if (lad.hasOpening && lad.openingPoints && isFloorShown(lad.upperFloorId)) {
              const rimMat = new THREE.MeshLambertMaterial({ color: 0x4b463d });
              for (let i = 0; i < lad.openingPoints.length; i++) {
                const a = lad.openingPoints[i], b = lad.openingPoints[(i + 1) % lad.openingPoints.length];
                const bar = segmentBox(THREE, a, b, { y: lad.topY - .02, height: .10, width: .06, material: rimMat });
                scene.add(bar);
                staticMeshes.push(bar);
              }
            }
            if (isWalk() && lad.climbable) {
              const beaconMat = new THREE.MeshBasicMaterial({ color: 0xd98a2b, side: THREE.DoubleSide, transparent: true, opacity: .72 });
              for (const [bp, by] of [[lad.bottomExit, lad.bottomY], [lad.topExit, lad.topY]]) {
                if (!bp) continue;
                const ring = new THREE.Mesh(new THREE.RingGeometry(.34, .46, 20), beaconMat);
                ring.rotation.x = -Math.PI / 2;
                ring.position.set(bp[0], by + .05, -bp[1]);
                scene.add(ring);
              }
            }
          } else if (object.kind === 'combat-space') {
            const line = outline(THREE, current.points, y + .06, new THREE.LineDashedMaterial({ color: color3d(object.color, '#73a78b'), dashSize: .6, gapSize: .4 }));
            line.computeLineDistances();
            pick(line, object.id, 'object');
            debugParts.push(line);
          } else if (['trigger-zone', 'pressure-plate'].includes(object.kind)) {
            const zCol = color3d(object.color, object.kind === 'pressure-plate' ? '#d98a2b' : '#2f8f8b');
            const padMat = new THREE.MeshLambertMaterial({ color: zCol, transparent: true, opacity: .55 });
            const pad = planMesh(THREE, current.points, { y: y + .02, depth: .08, material: padMat });
            pick(pad, object.id, 'object');
            if (object.kind === 'pressure-plate') {
              gl.dyn.plates.set(object.id, { mesh: pad, baseY: y + .02, baseColor: zCol });
            }
            const edge = outline(THREE, current.points, y + .11, new THREE.LineDashedMaterial({ color: zCol, dashSize: .35, gapSize: .25 }));
            edge.computeLineDistances();
            if (object.kind === 'trigger-zone') debugParts.push(pad, edge);
            scene.add(edge);
          } else if (['loot', 'interaction'].includes(object.kind)) {
            const [x, z] = ctx.centerOf({ ...object, points: current.points });
            const marker = new THREE.Mesh(
              new THREE.CylinderGeometry(.45, .45, .5, 18),
              new THREE.MeshLambertMaterial({ color: object.kind === 'loot' ? 0xd8b453 : 0x287c7b }),
            );
            marker.position.set(x, y + .25, -z);
            staticMeshes.push(pick(marker, object.id, 'object'));
            if (isWalk() && object.kind === 'interaction' && current.interactable !== false) {
              const beacon = new THREE.Mesh(
                new THREE.RingGeometry(.55, .72, 24),
                new THREE.MeshBasicMaterial({ color: 0x36c2b4, side: THREE.DoubleSide, transparent: true, opacity: .75 }),
              );
              beacon.rotation.x = -Math.PI / 2;
              beacon.position.set(x, y + .05, -z);
              scene.add(beacon);
            }
          } else {
            const ceiling = (floorOf(object.floorId)?.height || 3) - .1;
            const own = Number.isFinite(current.height) && current.height > 0
              ? current.height
              : (Object.prototype.hasOwnProperty.call(OBJECT_HEIGHT, object.kind) ? OBJECT_HEIGHT[object.kind] : .8);
            // Only grounded masses are capped below the ceiling; raised ones keep their height.
            let height = current.baseHeight === 0 ? Math.min(ceiling, own) : own;
            // Independent walls follow the same display rules as room walls: hidden with the iso
            // wall toggle, sectioned at CUT_HEIGHT in editing views, railings as posts + rails.
            if (object.kind === 'wall') {
              if (isIso() && !gl.isoWalls) continue;
              const base = current.baseHeight ?? 0;
              height = G.resolveIndependentWallHeight(data, object, current);
              if (gl.cutaway && base >= CUT_HEIGHT - .01) continue;
              if (gl.cutaway) height = Math.min(height, CUT_HEIGHT - base);
              if (height <= 0) {
                pick(planMesh(THREE, current.points, { y, depth: .001, material: new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }) }), object.id, 'object');
                continue;
              }
              if (G.resolveIndependentWallType(object) === 'railing') {
                const segments = G.resolveIndependentRailingSegments(current.points);
                const railGroup = [];
                const seenPosts = new Set();
                const topThickness = Math.min(.06, height), middleThickness = Math.min(.04, height);
                for (const segment of segments) {
                  for (const position of G.railingPostPositions(segment)) {
                    const key = position.join(',');
                    if (seenPosts.has(key)) continue;
                    seenPosts.add(key);
                    const post = new THREE.Mesh(new THREE.BoxGeometry(.06, height, .06));
                    post.position.set(position[0], y + height / 2, -position[1]);
                    post.updateMatrix();
                    railGroup.push({ geometry: post.geometry, matrix: post.matrix });
                  }
                  for (const [ry, rh, rw] of [[height - topThickness, topThickness, .07], [height * .5 - middleThickness / 2, middleThickness, .04]]) {
                    const rail = segmentBox(THREE, segment.p, segment.q, { y: y + ry, height: rh, width: rw, material: null });
                    rail.updateMatrix();
                    railGroup.push({ geometry: rail.geometry, matrix: rail.matrix });
                  }
                }
                if (railGroup.length) {
                  const railMesh = new THREE.Mesh(mergeMeshes(THREE, railGroup), new THREE.MeshLambertMaterial({ color: color3d(object.color, '#6f6a60') }));
                  railGroup.forEach(part => part.geometry.dispose());
                  scene.add(railMesh);
                }
                // Invisible footprint keeps the railing pickable / draggable like any object.
                const hit = planMesh(THREE, current.points, { y, depth: Math.max(.05, height), material: new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }) });
                pick(hit, object.id, 'object');
                continue;
              }
            }
            // Roofs: transparent inspection overlays in the editing views; in walk they are the real
            // roof (opaque, cast shadows). Their authored solidity and dimensions never change.
            const roof = object.kind === 'roof';
            const color = color3d(object.color, '#a99a7e');
            const opacity = roof ? (walkReal ? 1 : .1) : current.solid === false ? .6 : 1;
            const key = `${color}|${opacity}`;
            if (!objectMaterials.has(key)) {
              objectMaterials.set(key, new THREE.MeshLambertMaterial({ color, transparent: opacity < 1, opacity, side: THREE.DoubleSide, depthWrite: opacity >= 1 }));
            }
            const mass = planMesh(THREE, current.points, { y, depth: height, material: objectMaterials.get(key) });
            mass.userData.inspectionOverlay = roof;
            const box = current.box;
            if (gl.lod.dense && opacity === 1 && object.kind === 'cover' && !object.states?.length && box) {
              mass.userData.smallProp = Math.max(box.maxX - box.minX, box.maxZ - box.minZ, height) <= 4;
            }
            mass.updateMatrix();
            objectEdges.push({ geometry: mass.geometry, matrix: mass.matrix });
            pick(mass, object.id, 'object');
            if (roof) {
              mass.userData.isRoof = true;
              gl.roofMeshes.push(mass);
            } else if (opacity === 1) {
              staticMeshes.push(mass);
            }
          }
          } finally {
            if (variant) {
              staticMeshes.length = staticStart;
              const edges = objectEdges.splice(edgeStart);
              if (edges.length) scene.add(mergedEdges(THREE,edges,new THREE.LineBasicMaterial({ color:0x5f5140, transparent:true, opacity:.4 })));
              const parts = scene.children.slice(first);
              const plate = gl.dyn.plates.get(object.id);
              registerVisual(object.id,value=>{
                const active = (value ?? object.initialState ?? object.states[0].id) === variant.id;
                for (const part of parts) {
                  part.userData.inactiveVariant = !active;
                  part.visible = active && !(part.userData.isRoof && isIso() && !gl.isoWalls);
                }
                if (active && plate) gl.dyn.plates.set(object.id,plate);
              });
            }
          }
          }
        }
        addDetailOutlines(THREE, scene, objectEdges, new THREE.LineBasicMaterial({ color: 0x5f5140, transparent: true, opacity: .4 }));
      }

      // meta.proximity: connected node pairs as lines between their anchors (same colour as 2D).
      gl.proxLines = 0;
      if (layers.proximity && Array.isArray(data.meta?.proximity) && data.meta.proximity.length) {
        const segments = [];
        for (const rule of G.proximityGraph(data, overrides)) {
          const nodes = new Map(rule.nodes.map(node => [node.id, node]));
          for (const link of rule.links) {
            const a = nodes.get(link.a), b = nodes.get(link.b);
            if (!ctx.floorMatches(a) && !ctx.floorMatches(b)) continue;
            segments.push([a.anchor, b.anchor].map(([x, z, y]) => new THREE.Vector3(x, y, -z)));
          }
        }
        if (segments.length) scene.add(linesMesh(THREE, { segments }, new THREE.LineBasicMaterial({ color: 0xc08a1e })));
        gl.proxLines = segments.length;
      }

      if (layers.stairs) {
        const stepMaterial = new THREE.MeshLambertMaterial({ color: 0xc4b89f });
        const stepEdge = new THREE.LineBasicMaterial({ color: 0x6b5b45, transparent: true, opacity: .5 });
        const stepEdges = [];
        for (const stair of shown(data.stairs)) {
          const ramp = G.resolveStairRamp ? G.resolveStairRamp(stair, roomsByFloor, elevationOf) : null;
          if (!ramp) continue;
          const steps = Math.max(3, Math.min(20, Math.round(Math.abs(ramp.upperElev - ramp.lowElev) / .18)));
          const depth = ramp.length / steps;
          const across = ramp.width;
          const base = ramp.lowElev;
          const high = ramp.upperElev;
          for (let index = 0; index < steps; index++) {
            const top = base + (high - base) * (index + 1) / steps;
            const height = Math.max(.05, top - base);
            const du = -ramp.halfLen + (index + .5) * depth;
            const [sx, sz] = ramp.ptLocal(du, 0);
            const step = new THREE.Mesh(
              new THREE.BoxGeometry(depth, height, across),
              stepMaterial,
            );
            step.position.set(sx, base + height / 2, -sz);
            step.rotation.y = ramp.yawRad;
            step.updateMatrix();
            stepEdges.push({ geometry: step.geometry, matrix: step.matrix });
            staticMeshes.push(pick(step, stair.id, 'stairs'));
          }
        }
        addDetailOutlines(THREE, scene, stepEdges, stepEdge);
      }

      if (layers.doors) {
        const doorMaterial = new THREE.MeshLambertMaterial({ color: 0x8b5a45 });
        for (const door of shown(data.doors)) {
          if (door.points?.length !== 2) continue;
          staticMeshes.push(pick(segmentBox(THREE, door.points[0], door.points[1], { y: elevationOf(door.floorId), height: .06, width: .5, material: doorMaterial }), door.id, 'door'));
        }
      }

      if (layers.routes) {
        for (const route of data.routes || []) {
          if (reviewGroup && !reviewRoutes.some(item => item.id === route.id)) continue;
          const sections = ctx.visibleRouteSections(route);
          if (!sections.length) continue;
          const base = elevationOf(route.floorId);
          const material = new THREE.MeshLambertMaterial({ color: color3d(route.color, ROUTE_COLORS[route.kind] || '#a34f40') });
          const width = route.kind === 'main' ? .4 : .26;
          const parts = [];
          for (const points of sections) {
            const world = points.map(p => new THREE.Vector3(p[0], (Number.isFinite(p[2]) ? p[2] : base) + .08, -p[1]));
            for (let index = 1; index < world.length; index++) {
              if (world[index].distanceTo(world[index - 1]) < .01) continue;
              const piece = ribbon(THREE, world[index - 1], world[index], { width, material });
              piece.updateMatrix();
              parts.push({ geometry: piece.geometry, matrix: piece.matrix });
            }
            const end = world[world.length - 1];
            const direction = end.clone().sub(world[world.length - 2]).normalize();
            const arrow = new THREE.Mesh(new THREE.ConeGeometry(width * 1.4, width * 2.6, 12), material);
            arrow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
            arrow.position.copy(end).add(new THREE.Vector3(0, .05, 0));
            arrow.updateMatrix();
            parts.push({ geometry: arrow.geometry, matrix: arrow.matrix });
          }
          pick(new THREE.Mesh(mergeMeshes(THREE, parts), material), route.id, 'route');
          parts.forEach(part => part.geometry.dispose());
        }
      }

      gl.dyn.enemies.clear();
      gl.dyn.cones.clear();
      if (isWalk()) initPlaytest(false);
      if (layers.enemies) {
        const pinMaterial = new THREE.LineBasicMaterial({ color: 0x8a7a66 });
        const pins = [], tierMaterials = new Map();
        const stealthRules = (G.collectTriggerRules ? G.collectTriggerRules(data) : []).filter(r => r.triggerType === 'stealth_sight');
        const buildSightCone = (range, angleDeg, alerted) => {
          const halfRad = (angleDeg * Math.PI) / 360;
          const shape = new THREE.Shape();
          shape.moveTo(0, 0);
          const segs = 18;
          for (let i = 0; i <= segs; i++) {
            const a = -halfRad + (2 * halfRad * i) / segs;
            shape.lineTo(Math.cos(a) * range, Math.sin(a) * range);
          }
          shape.closePath();
          const coneGeo = new THREE.ShapeGeometry(shape);
          coneGeo.rotateX(-Math.PI / 2); // Shape (x, y) -> World (x, 0, -y) which matches plan (x, z)!
          const coneMat = new THREE.MeshBasicMaterial({
            color: alerted ? 0xe03b2d : 0xe0a12b,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: .26,
            depthWrite: false,
          });
          const mesh = new THREE.Mesh(coneGeo, coneMat);
          mesh.userData.flat = true;
          mesh.userData.sightRange = range;
          mesh.userData.sightAngle = angleDeg;
          return mesh;
        };
        for (const enemy of shown(data.enemies)) {
          if (!enemy.center) continue;
          const live = isWalk() ? gl.playtest.npcs.get(enemy.id) : null;
          const x = live ? live.x : enemy.center[0];
          const z = live ? live.z : enemy.center[1];
          const y = live ? live.y : elevationOf(enemy.floorId);
          const faction = G.resolveNpcFaction ? G.resolveNpcFaction(enemy) : (enemy.faction || 'hostile');
          const color = faction === 'friendly' ? '#3fa796' : (faction === 'neutral' ? '#4f7fc8' : (TIER_COLORS[enemy.tier] || TIER_COLORS.normal));
          const lift = enemy.tier === 'boss' ? 1.3 : 1;
          const geometry = enemy.tier === 'elite' ? new THREE.OctahedronGeometry(.5) : new THREE.SphereGeometry(enemy.tier === 'boss' ? .62 : .36, 16, 12);
          let mat;
          if (isWalk()) {
            const c = live?.alerted ? 0xe03b2d : color;
            mat = new THREE.MeshLambertMaterial({
              color: c,
              emissive: c,
              emissiveIntensity: live?.alerted ? .45 : .2,
              transparent: live ? !live.alive : false,
              opacity: live && !live.alive ? .28 : 1,
            });
          } else {
            if (!tierMaterials.has(color)) tierMaterials.set(color, new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: .2 }));
            mat = tierMaterials.get(color);
          }
          const marker = new THREE.Mesh(geometry, mat);
          marker.position.set(x, y + (live && !live.alive ? .22 : lift), -z);
          if (live && !live.alive) marker.scale.set(1.25, .28, 1.25);
          if (live && live.hidden) marker.visible = false;
          pick(marker, enemy.id, 'enemy');

          // Sight cone controlled strictly by enemy.showSightRange === true (independent of stealth_sight rules!)
          // and resolved with the exact same G.resolveEnemySight logic used by detection.
          const sight = G.resolveEnemySight
            ? G.resolveEnemySight(enemy, stealthRules)
            : { range: Number(enemy.sightRange) || 8.0, angleDeg: Number(enemy.sightAngle) || 65, yaw: ((enemy.facing ?? 0) * Math.PI) / 180, showSightRange: enemy.showSightRange === true };
          let cone = null;
          if (sight.showSightRange && faction === 'hostile' || (sight.showSightRange && faction !== 'hostile' && enemy.showSightRange === true)) {
            cone = buildSightCone(sight.range, sight.angleDeg, Boolean(live?.alerted));
            cone.position.set(x, y + .06, -z);
            cone.rotation.y = live ? live.yaw : sight.yaw;
            cone.visible = !(live && (live.hidden || !live.alive));
            scene.add(cone);
            gl.dyn.cones.set(enemy.id, cone);
          }

          if (!isWalk()) {
            pins.push([new THREE.Vector3(x, y, -z), new THREE.Vector3(x, y + lift, -z)]);
            const patrol = G.resolveEnemyPatrol ? G.resolveEnemyPatrol(enemy, data) : null;
            if (patrol?.point) {
              const [px, pz] = patrol.point;
              const py = elevationOf(patrol.floorId || enemy.floorId);
              const isSel = state.selected === enemy.id;
              const pColor = patrol.enabled ? (isSel ? 0xe05a2b : 0xd97a26) : 0x8f8477;
              const pathPts = [new THREE.Vector3(x, y + .14, -z), new THREE.Vector3(px, py + .14, -pz)];
              const pathGeo = new THREE.BufferGeometry().setFromPoints(pathPts);
              const pathLine = new THREE.Line(
                pathGeo,
                new THREE.LineDashedMaterial({ color: pColor, dashSize: .55, gapSize: .35, transparent: true, opacity: patrol.enabled ? .92 : .55 }),
              );
              pathLine.computeLineDistances();
              scene.add(pathLine);
              const pStem = new THREE.Line(
                new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(px, py + .05, -pz), new THREE.Vector3(px, py + .65, -pz)]),
                new THREE.LineBasicMaterial({ color: pColor }),
              );
              scene.add(pStem);
              const pRing = new THREE.Mesh(
                new THREE.RingGeometry(.24, .36, 20),
                new THREE.MeshBasicMaterial({ color: pColor, side: THREE.DoubleSide, transparent: true, opacity: .82 }),
              );
              pRing.rotation.x = -Math.PI / 2;
              pRing.position.set(px, py + .06, -pz);
              scene.add(pRing);
              const pHead = new THREE.Mesh(
                new THREE.SphereGeometry(.32, 14, 10),
                new THREE.MeshLambertMaterial({ color: pColor, emissive: pColor, emissiveIntensity: .28 }),
              );
              pHead.position.set(px, py + .68, -pz);
              pHead.userData = { id: `__patrol_pin__:${enemy.id}`, type: 'patrol-pin', patrolEnemyId: enemy.id, floorId: patrol.floorId || enemy.floorId };
              gl.patrolPickables.push(pHead);
              scene.add(pHead);
            }
            // Behavior route polyline + waypoint markers + stay markers for NPC behavior orchestration (non-walk 3D view).
            const beh = G.resolveNpcBehavior ? G.resolveNpcBehavior(enemy, data) : null;
            if (beh && beh.points && beh.points.length) {
              const isSel = state.selected === enemy.id;
              const rCol = faction === 'friendly' ? (isSel ? 0x18e0a8 : 0x2bb593) : (faction === 'neutral' ? 0x4f7fc8 : 0xd97a26);
              const groundYOfPt = (px, pz, fid) => {
                if (data.terrain?.surfaces?.length && window.WorkbenchTerrain) {
                  const th = window.WorkbenchTerrain.sampleSurfaceAt(data, px, pz, elevationOf(fid || enemy.floorId), { allowDrop: true });
                  if (th && th.walkable) return th.y;
                }
                return elevationOf(fid || enemy.floorId);
              };
              const rawPts = [[x, y + 0.22, -z]];
              for (const p of beh.points) {
                const py = groundYOfPt(p.x, p.z, p.floorId);
                rawPts.push(new THREE.Vector3(p.x, py + 0.22, -p.z));
              }
              if (rawPts[0] instanceof THREE.Vector3 === false) rawPts[0] = new THREE.Vector3(x, y + 0.22, -z);
              const lineGeo = new THREE.BufferGeometry().setFromPoints(rawPts);
              const lineMat = new THREE.LineDashedMaterial({ color: rCol, dashSize: isSel ? .7 : .45, gapSize: isSel ? .25 : .35, transparent: true, opacity: isSel ? 1 : .85 });
              const line = new THREE.Line(lineGeo, lineMat);
              line.computeLineDistances();
              scene.add(line);
              const wpMat = new THREE.MeshLambertMaterial({ color: rCol, emissive: rCol, emissiveIntensity: .3 });
              const stayMat = new THREE.MeshLambertMaterial({ color: 0xf2c14e, emissive: 0xf2c14e, emissiveIntensity: .4 });
              beh.points.forEach((p, pi) => {
                const py = groundYOfPt(p.x, p.z, p.floorId);
                const dot = new THREE.Mesh(new THREE.SphereGeometry(isSel ? .34 : .25, 12, 8), p.stay ? stayMat : wpMat);
                dot.position.set(p.x, py + 0.3, -p.z);
                dot.userData = { id: enemy.id, type: 'enemy' };
                scene.add(dot);
                const ringW = new THREE.Mesh(
                  new THREE.RingGeometry(p.stay ? .48 : .32, p.stay ? .62 : .42, 20),
                  new THREE.MeshBasicMaterial({ color: p.stay ? 0xf2c14e : rCol, side: THREE.DoubleSide, transparent: true, opacity: .85 })
                );
                ringW.rotation.x = -Math.PI / 2;
                ringW.position.set(p.x, py + 0.08, -p.z);
                scene.add(ringW);
              });
            }
          } else {
            const ring = new THREE.Mesh(
              new THREE.RingGeometry(.44, .58, 22),
              new THREE.MeshBasicMaterial({
                color: faction === 'friendly' ? 0x3fa796 : (faction === 'neutral' ? 0x4f7fc8 : (live?.alerted ? 0xe03b2d : 0xd98a2b)),
                side: THREE.DoubleSide,
                transparent: true,
                opacity: live && (!live.alive || live.hidden) ? 0 : .78,
              }),
            );
            ring.rotation.x = -Math.PI / 2;
            ring.position.set(x, y + .05, -z);
            ring.visible = !(live && (live.hidden || !live.alive));
            scene.add(ring);
            gl.dyn.enemies.set(enemy.id, { mesh: marker, ring, cone, lift, baseColor: color });
          }
        }
        if (pins.length) scene.add(linesMesh(THREE, { segments: pins }, pinMaterial));
      }

      if (layers.links && !isWalk() && G.collectTriggerRules) {
        const anchor3dOf = ent => {
          if (!ent) return null;
          const y = elevationOf(ent.floorId || ent.fromFloorId) + .55;
          if (ent._type === 'door' && ent.points?.length >= 2) {
            return new THREE.Vector3((ent.points[0][0] + ent.points[1][0]) / 2, y, -(ent.points[0][1] + ent.points[1][1]) / 2);
          }
          const c = ent.center || ctx.centerOf(ent);
          return c ? new THREE.Vector3(c[0], y, -c[1]) : null;
        };
        const linkRules = G.collectTriggerRules(data);
        for (const rule of linkRules) {
          const isEvent = rule._kind === 'event';
          const arcColor = rule.id === state.selected ? 0xe05a2b : (isEvent ? 0xc66c2c : 0x7c4dab);
          const arcMat = new THREE.LineBasicMaterial({ color: arcColor, transparent: true, opacity: .88 });
          const targetIds = new Set();
          for (const t of rule.to || []) if (t?.id) targetIds.add(t.id);
          for (const a of rule.actions || []) {
            if (a?.targetId) targetIds.add(a.targetId);
            if (a?.toRoomId) targetIds.add(a.toRoomId);
          }
          for (const sid of rule.from || []) {
            const src = ctx.entityById?.(sid);
            const pa = anchor3dOf(src);
            if (!pa) continue;
            for (const tid of targetIds) {
              const tgt = ctx.entityById?.(tid);
              const pb = anchor3dOf(tgt);
              if (!pb) continue;
              if (!ctx.floorMatches(src) && !ctx.floorMatches(tgt)) continue;
              const mid = new THREE.Vector3((pa.x + pb.x) / 2, Math.max(pa.y, pb.y) + 1.15, (pa.z + pb.z) / 2);
              const curve = new THREE.QuadraticBezierCurve3(pa, mid, pb);
              scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(16)), arcMat));
              const dot = new THREE.Mesh(new THREE.SphereGeometry(.14, 10, 8), new THREE.MeshBasicMaterial({ color: arcColor }));
              dot.position.copy(pb);
              scene.add(dot);
            }
          }
        }
      }

      if (layers.labels) {
        for (const room of shown(data.rooms)) {
          if (!room.points?.length) continue;
          const [x, z] = Array.isArray(room.label) ? room.label : ctx.centerOf(room);
          const sprite = textSprite(THREE, `${room.code ? `${room.code} ` : ''}${room.short || room.name || room.id}`);
          if (walkReal) {
            // Walk shows the real building: labels hang inside their room and are hidden by walls,
            // roofs and slabs instead of floating through the whole multi-floor structure.
            sprite.material.depthTest = true;
            sprite.position.set(x, elevationOf(room.floorId) + Math.min(2.4, Math.max(shownWallHeight(room), 1.2)) + .2, -z);
          } else {
            sprite.position.set(x, elevationOf(room.floorId) + Math.max(shownWallHeight(room), 1.2) + .4, -z);
          }
          sprite.userData.area = room.area || ctx.areaOf(room.points);
          scene.add(sprite);
          gl.labels.push(sprite);
        }
        gl.labels.sort((a, b) => b.userData.area - a.userData.area);
      }

      if (gl.shadows) {
        scene.traverse(object => {
          if (!object.isMesh || object === ground) return;
          const material = [].concat(object.material)[0];
          if (material.transparent && material.opacity < .5) return; // ghost floors
          const flat = object.userData.flat || object.geometry.type === 'ShapeGeometry' || object.geometry.type === 'PlaneGeometry' || object.userData.type === 'route';
          object.castShadow = !flat;
          object.receiveShadow = true;
        });
      }
      // Freeform 3D Terrain, Procedural Art, Real-Time VFX, Story Node Markers & Articulated Player Proxy
      const PA = window.WorkbenchProceduralArt;
      if (PA) {
        if (data.terrain?.surfaces?.length) {
          gl.terrainRuntime = PA.buildTerrainSceneObjects(THREE, data, { showArtVfx: gl.showArtVfx });
          scene.add(gl.terrainRuntime.group);
          for (const pm of gl.terrainRuntime.pickables) gl.pickables.push(pm);
          for (const rm of gl.terrainRuntime.roofOrOverhangMeshes) gl.roofMeshes.push(rm);
        }
        if (Array.isArray(data.art) && data.art.length) {
          gl.artRuntime = PA.buildProceduralArt(THREE, data, { showArtVfx: gl.showArtVfx });
          scene.add(gl.artRuntime.group);
          for (const pm of gl.artRuntime.pickables) gl.pickables.push(pm);
        }
        gl.vfxRuntime = PA.createVfxRuntime(THREE, scene, data, { showArtVfx: gl.showArtVfx });
        gl.playerProxy = PA.createPlayerProxy(THREE);
        gl.playerProxy.group.visible = isWalk() && gl.playCamMode === 'isometric_arpg';
        scene.add(gl.playerProxy.group);
      }

      // Story / Quest node beacon markers
      if (Array.isArray(data.storyNodes) && data.storyNodes.length) {
        for (const node of data.storyNodes) {
          if (!Array.isArray(node?.position)) continue;
          const [nx, nz, ny = 0] = node.position;
          const mGrp = new THREE.Group();
          const col = node.kind === 'boss' ? 0xff5a5a : (node.kind === 'cutscene' ? 0xc07bff : (node.branch === 'side' ? 0x6cd4ff : 0xf4cf7b));
          const disc = new THREE.Mesh(
            new THREE.RingGeometry(0.55, 0.78, 20),
            new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.78, side: THREE.DoubleSide, depthWrite: false })
          );
          disc.rotation.x = -Math.PI / 2;
          disc.position.y = 0.08;
          const pin = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), new THREE.MeshBasicMaterial({ color: col }));
          pin.position.y = 2.1;
          mGrp.add(disc, pin);
          mGrp.position.set(nx, ny, -nz);
          mGrp.userData = { id: node.id, type: 'storyNode' };
          debugParts.push(mGrp);
          gl.storyMarkers.set(node.id, mGrp);
        }
      }

      // Real walked trajectory 3D ribbon line
      const trailGeo = new THREE.BufferGeometry();
      trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(600*3), 3).setUsage(THREE.DynamicDrawUsage));
      gl.trailLine = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color: 0xffe07a, transparent: true, opacity: 0.85 }));
      gl.trailLine.frustumCulled = false;
      scene.add(gl.trailLine);
      updateTrailMesh();

      // Group after variant registration. State changes and story ticks still own
      // each child's visibility, independent of this playtest-only filter.
      gl.debugMarkers = new THREE.Group();
      gl.debugMarkers.visible = !isWalk() || gl.debugMarkersVisible;
      for (const part of debugParts) gl.debugMarkers.add(part);
      scene.add(gl.debugMarkers);
      scene.updateMatrixWorld(true);
      batchStaticMeshes(THREE, scene, staticMeshes);
      gl.scene = scene;
    }

    /* Camera — modelled on the Unreal Editor perspective viewport.
       The camera is free (eye + yaw/pitch); a separate pivot (map centre, the last
       focused or selected object) is what Alt+drag orbits and dollies around.
       forward(yaw, pitch) = (-cosP·cosY, -sinP, -cosP·sinY); pitch > 0 looks down. */
    const SPEED_LEVELS = [.125, .25, .5, 1, 1.5, 2.5, 4, 8];
    const FLY_SPEED_SCALE = 1.4;   // 2026-11-23: keyboard flying 40% faster at every speed step
    const DEFAULT_FOV = 45;
    const clampPitch = pitch => Math.max(-1.5, Math.min(1.5, pitch));
    const forwardOf = (yaw, pitch) => [-Math.cos(pitch) * Math.cos(yaw), -Math.sin(pitch), -Math.cos(pitch) * Math.sin(yaw)];
    const rightOf = yaw => [Math.sin(yaw), 0, -Math.cos(yaw)];
    const eyeOf = () => [gl.cam.x, gl.cam.y, gl.cam.z];
    const pivotDistance = () => Math.hypot(gl.cam.x - gl.pivot[0], gl.cam.y - gl.pivot[1], gl.cam.z - gl.pivot[2]);

    function moveEye(vector, amount) {
      gl.cam.x += vector[0] * amount;
      gl.cam.y += vector[1] * amount;
      gl.cam.z += vector[2] * amount;
    }

    // Place the eye `distance` metres back from `point` along the current view direction.
    function frame(point, distance) {
      const forward = forwardOf(gl.cam.yaw, gl.cam.pitch);
      gl.pivot = [...point];
      Object.assign(gl.cam, { x: point[0] - forward[0] * distance, y: point[1] - forward[1] * distance, z: point[2] - forward[2] * distance });
    }

    /* Legacy iso key now selects a 45-degree overview preset. Navigation and
       projection remain the same free perspective camera in every 3D view. */
    const isIso = () => gl.view === 'iso';
    const isWalk = () => gl.view === 'walk';

    function activePlayerMetrics() {
      return G.normalizePlayerMetrics ? G.normalizePlayerMetrics(state.data?.meta?.player || {}) : {
        radius: 0.35, height: 1.8, eyeHeight: 1.65, walkSpeed: 4.0, runSpeed: 5.8, stepHeight: 0.25, interactionRange: 2.2,
        climb: { enabled: true, minHeight: 0.3, maxHeight: 1.2, detectDistance: 0.6, duration: 0.45, minLedgeDepth: 0.55, headroom: 1.8, triggerMode: 'manual', allowGenericObstacles: true, requireClimbableTag: false },
        jump: { enabled: false, gravity: 9.81, fallGravityMultiplier: 1.6, initialVelocity: 3.96, fixedTickHz: 60, maxFallSpeed: 18, airControl: 0.75, coyoteTimeSec: 0.1, jumpBufferSec: 0.12, variableJumpHeight: true, earlyReleaseCut: 0.5, allowDoubleJump: false },
      };
    }

    function walkEyeOffset() {
      const pm = activePlayerMetrics();
      return Math.max(0.8, pm.eyeHeight);
    }

    function walkRadius() {
      return Math.max(0.2, activePlayerMetrics().radius);
    }

    function walkSpeed() {
      if (Number.isFinite(gl.player.speedOverride) && gl.player.speedOverride > 0.5) {
        return gl.fly.shift ? gl.player.speedOverride * 1.4 : gl.player.speedOverride;
      }
      const pm = activePlayerMetrics();
      let carryMult = 1;
      if (gl.playtest.carriedCrateId) {
        const cr = gl.playtest.crates.get(gl.playtest.carriedCrateId);
        if (cr) carryMult = cr.cfg.carrySpeedMultiplier || 0.78;
      }
      if (G.computePlayerHorizontalSpeed) {
        return G.computePlayerHorizontalSpeed(pm, {
          grounded: gl.walkState.grounded,
          sprinting: gl.fly.shift,
          carrySpeedMultiplier: carryMult,
        });
      }
      const canSprint = gl.walkState.grounded || !pm.jump.enabled || pm.jump.allowRunJump;
      let spd = (gl.fly.shift && canSprint) ? pm.runSpeed : pm.walkSpeed;
      if (carryMult !== 1) spd *= carryMult;
      if (!gl.walkState.grounded && pm.jump.enabled) {
        spd *= Math.max(0, Math.min(1, pm.jump.airControl));
      }
      return spd;
    }

    let walkGeometry = null;
    function buildStairRamps() {
      const data = state.data;
      if (!data) return { ramps: [], roomsByFloor: new Map(), elevMap: new Map(), elevationOf: () => 0 };
      const overrides = ctx.overrides?.() || {};
      const ovSig = JSON.stringify(overrides);
      // overrides objects may be mutated in place (e.g. standalone HTML inline setOverride), so compare content signature, not reference.
      if (walkGeometry?.data === data && walkGeometry.revision === state.revision && walkGeometry.overridesSig === ovSig) {
        return walkGeometry;
      }
      const floors = data.floors || [];
      const elevMap = new Map(floors.map(f => [f.id, Number.isFinite(f.elevation) ? f.elevation : 0]));
      const elevationOf = id => (elevMap.has(id) ? elevMap.get(id) : 0);
      const rooms = (data.rooms || []).filter(r => r.points?.length >= 3);
      const roomsByFloor = new Map();
      for (const r of rooms) {
        if (!roomsByFloor.has(r.floorId)) roomsByFloor.set(r.floorId, []);
        roomsByFloor.get(r.floorId).push(r);
      }
      const ramps = [];
      for (const st of data.stairs || []) {
        const ramp = G.resolveStairRamp ? G.resolveStairRamp(st, roomsByFloor, elevationOf) : null;
        if (ramp) ramps.push(ramp);
      }
      const openingsByFloor = G.collectFloorOpenings ? G.collectFloorOpenings(data, { overrides }) : new Map();
      const ladders = [];
      const staticObjects = [];
      for (const obj of data.objects || []) {
        if (obj.kind === 'ladder') {
          const lad = G.resolveLadderGeometry?.(data, obj, { overrides });
          if (lad) ladders.push(lad);
        }
        if (!G.normalizeMovableObject?.(obj).enabled) {
          const rt = G.resolveRuntimeObject?.(data, obj, { overrides });
          if (rt?.present && rt.points?.length) staticObjects.push({ obj, rt });
        }
      }
      walkGeometry = { data, revision: state.revision, overrides, overridesSig: ovSig, ramps, roomsByFloor, elevMap, elevationOf, openingsByFloor, ladders, staticObjects, floorBlockers: new Map() };
      return walkGeometry;
    }

    function inRampFootprint(ramp, px, pz, endMargin = 0.45, sideMargin = 0.25) {
      if (typeof ramp.localOf === 'function') {
        const [du, dv] = ramp.localOf(px, pz);
        return Math.abs(du) <= ramp.halfLen + endMargin && Math.abs(dv) <= ramp.halfWid + sideMargin;
      }
      const along = ramp.axis === 'x' ? px : pz;
      const across = ramp.axis === 'x' ? pz : px;
      return along >= ramp.lo - endMargin && along <= ramp.hi + endMargin &&
        across >= ramp.acrossLo - sideMargin && across <= ramp.acrossHi + sideMargin;
    }

    function findActiveStair(px, pz, curFootY, ramps) {
      let best = null, bestDiff = Infinity;
      for (const ramp of ramps) {
        if (!inRampFootprint(ramp, px, pz, 0.55, 0.28)) continue;
        const sy = ramp.surfaceY(px, pz);
        const diff = Math.abs(sy - curFootY);
        // Allow stepping onto stairs when height difference is within comfortable step-up range
        // (or already tracking this stair while climbing).
        const maxDiff = gl.walkState.activeStairId === ramp.id ? 2.2 : 1.35;
        if (diff <= maxDiff && diff < bestDiff) {
          bestDiff = diff;
          best = ramp;
        }
      }
      return best;
    }

    function crateBox(cr) {
      return { minX: cr.x - cr.width / 2, maxX: cr.x + cr.width / 2, minZ: cr.z - cr.depth / 2, maxZ: cr.z + cr.depth / 2 };
    }

    function getSourceObjectById(id) {
      return (state.data?.objects || []).find(o => o.id === id) || null;
    }

    function getLiveObjectCaps(idOrObj) {
      if (!state.data || !G.getObjectCapabilities) return null;
      const srcObj = typeof idOrObj === 'string' ? getSourceObjectById(idOrObj) : idOrObj;
      if (!srcObj) return null;
      return G.getObjectCapabilities(state.data, srcObj, {
        overrides: ctx.overrides?.() || {},
        liveCrates: gl.playtest.crates,
      });
    }

    function updateDynamicCrateVisual(cr) {
      const handle = gl.dyn.crates.get(cr.id);
      if (!handle) return;
      const caps = getLiveObjectCaps(cr.id);
      const mesh = handle.mesh;
      const visible = !caps || caps.existsInState;
      if (mesh.visible !== visible) {
        mesh.visible = visible;
        if (mesh.castShadow && gl.sunShadow) gl.sunShadow.needsUpdate = true;
      }
      if (!visible) return;
      const h = caps && caps.rt.height > 0 ? caps.rt.height : cr.height;
      const y = cr.baseY + h / 2;
      const scaleY = handle.height > 0 && Math.abs(h - handle.height) > 0.01 ? h / handle.height : 1;
      if (mesh.position.x !== cr.x || mesh.position.y !== y || mesh.position.z !== -cr.z || mesh.scale.y !== scaleY) {
        mesh.position.set(cr.x, y, -cr.z);
        mesh.scale.set(1, scaleY, 1);
        if (mesh.castShadow && gl.sunShadow) gl.sunShadow.needsUpdate = true;
      }
    }

    function syncStatefulCratesAfterStateChange(cached = null) {
      if (!state.data) return false;
      const overrides = ctx.overrides?.() || {};
      let changed = false;
      for (const cr of gl.playtest.crates.values()) {
        const srcObj = getSourceObjectById(cr.id);
        if (!srcObj || !Array.isArray(srcObj.states) || !srcObj.states.length) continue;
        const resolved = G.resolveObject(srcObj, overrides);
        const stId = resolved.stateId ?? null;
        const activeSt = stId !== null ? srcObj.states.find(s => s.id === stId) : null;
        if (resolved.present === false) {
          if (cr.carried || gl.playtest.carriedCrateId === cr.id) {
            cr.carried = false;
            if (gl.playtest.carriedCrateId === cr.id) gl.playtest.carriedCrateId = null;
          }
          if (cr.lastStateId !== stId) {
            cr.lastStateId = stId;
            changed = true;
          }
          updateDynamicCrateVisual(cr);
          continue;
        }
        if (cr.lastStateId !== stId) {
          cr.lastStateId = stId;
          if (activeSt && Array.isArray(activeSt.points) && activeSt.points.length >= 3) {
            const b = G.boxOf(activeSt.points);
            cr.x = Number(((b.minX + b.maxX) * 0.5).toFixed(4));
            cr.z = Number(((b.minZ + b.maxZ) * 0.5).toFixed(4));
            cr.width = Number((b.maxX - b.minX).toFixed(4));
            cr.depth = Number((b.maxZ - b.minZ).toFixed(4));
          }
          if (activeSt && Number.isFinite(Number(activeSt.baseHeight))) {
            cr.floorId = activeSt.floorId ?? srcObj.floorId;
            cr.baseY = elevationOf(cr.floorId) + Number(activeSt.baseHeight);
          }
          if (activeSt && Number.isFinite(Number(activeSt.height)) && Number(activeSt.height) > 0) {
            cr.height = Number(activeSt.height);
          }
          changed = true;
        }
        updateDynamicCrateVisual(cr);
      }
      if (changed) {
        const c = cached || buildStairRamps();
        settleFloatingCrates(c);
        recheckPlayerSupportAfterStateChange(c);
      }
      return changed;
    }

    function supportSurfaceForBox(cx, cz, w, d, curBaseY, ignoreCrateId = null, cached = null) {
      const data = state.data;
      if (!data) return { y: curBaseY, valid: false, supportId: null };
      const { roomsByFloor, elevationOf } = cached || buildStairRamps();
      const pm = activePlayerMetrics();
      const hw = w / 2, hd = d / 2;
      let bestY = null;
      let supportId = null;
      const maxStepUp = pm.stepHeight;

      // 1) Other active stackable movable crates underneath (resolved through getObjectCapabilities!)
      for (const other of gl.playtest.crates.values()) {
        if (other.id === ignoreCrateId || other.carried) continue;
        const oCaps = getLiveObjectCaps(other.id);
        if (!oCaps || !oCaps.present || !oCaps.canStack || !oCaps.canStandOn) continue;
        const topY = oCaps.rt.topY;
        if (topY > curBaseY + maxStepUp) continue;
        const ob = oCaps.rt.box;
        const overlapX = Math.min(cx + hw, ob.maxX) - Math.max(cx - hw, ob.minX);
        const overlapZ = Math.min(cz + hd, ob.maxZ) - Math.max(cz - hd, ob.minZ);
        if (overlapX > Math.min(w, oCaps.width) * 0.35 && overlapZ > Math.min(d, oCaps.depth) * 0.35) {
          if (bestY === null || topY > bestY) { bestY = topY; supportId = other.id; }
        }
      }

      // 2) Walkable / standable static & stateful platforms underneath (using unified runtime state)
      const overrides = ctx.overrides?.() || {};
      for (const obj of data.objects || []) {
        if (obj.id === ignoreCrateId) continue;
        if (G.normalizeMovableObject?.(obj).enabled) continue;
        const rt = G.resolveRuntimeObject ? G.resolveRuntimeObject(data, obj, { overrides }) : null;
        if (!rt || !rt.present || !rt.isStandable || !rt.points?.length) continue;
        if (!G.pointInPolygon([cx, cz], rt.points)) continue;
        const topY = rt.topY;
        if (topY <= curBaseY + maxStepUp && (bestY === null || topY > bestY)) {
          bestY = topY;
          supportId = obj.id;
        }
      }

      // 3) Room floors underneath
      for (const [fid, fRooms] of roomsByFloor.entries()) {
        if (!fRooms.some(r => G.pointInPolygon([cx, cz], r.points))) continue;
        const y = elevationOf(fid);
        if (y <= curBaseY + maxStepUp && (bestY === null || y > bestY)) {
          bestY = y;
          supportId = fid;
        }
      }
      // 3b) Freeform terrain surfaces underneath (ground / slope / bridge decks)
      if (window.WorkbenchTerrain && data.terrain?.surfaces?.length) {
        const hit = window.WorkbenchTerrain.sampleSurfaceAt(data, cx, cz, curBaseY, { stepHeight: maxStepUp, allowDrop: true, maxDrop: 0.6 });
        if (hit && hit.walkable && hit.y <= curBaseY + maxStepUp && (bestY === null || hit.y > bestY)) {
          bestY = hit.y;
          supportId = hit.surfaceId;
        }
      }
      return bestY !== null ? { y: bestY, valid: true, supportId } : { y: curBaseY, valid: false, supportId: null };
    }

    function canPlaceCrateAt(cr, candX, candZ, candBaseY, cached = null, { checkPlayerOverlap = false } = {}) {
      const data = state.data;
      if (!data) return false;
      const c = cached || buildStairRamps();
      const { segs } = collectWalkBlockers(candBaseY, null, c, { ignoreCrateId: cr.id, includeStaticPlatformsAsWalls: false });
      const hw = cr.width / 2, hd = cr.depth / 2;
      const crateRad = Math.min(hw, hd) * 0.92;
      // Wall / closed door / solid obstacle check across crate center + 4 corners
      const testPts = [
        [candX, candZ],
        [candX - hw * 0.85, candZ - hd * 0.85],
        [candX + hw * 0.85, candZ - hd * 0.85],
        [candX + hw * 0.85, candZ + hd * 0.85],
        [candX - hw * 0.85, candZ + hd * 0.85],
      ];
      for (const [a, b] of segs) {
        if (G.segmentDistance([candX, candZ], a, b) < crateRad) return false;
        // Also reject if any wall segment cuts across the crate footprint
        const corners = [
          [candX - hw, candZ - hd], [candX + hw, candZ - hd],
          [candX + hw, candZ + hd], [candX - hw, candZ + hd],
        ];
        for (let i = 0; i < 4; i++) {
          if (segmentsIntersect2d(corners[i][0], corners[i][1], corners[(i + 1) % 4][0], corners[(i + 1) % 4][1], a[0], a[1], b[0], b[1])) {
            return false;
          }
        }
      }
      // Check overlap with other active solid movable crates at the same vertical span
      for (const other of gl.playtest.crates.values()) {
        if (other.id === cr.id || other.carried) continue;
        const oCaps = getLiveObjectCaps(other.id);
        if (!oCaps || !oCaps.present || !oCaps.rt.solid) continue;
        const vertOverlap = (candBaseY < oCaps.rt.topY - 0.05) && (candBaseY + cr.height > oCaps.rt.baseY + 0.05);
        if (!vertOverlap) continue;
        if (Math.abs(candX - oCaps.rt.center[0]) < (hw + oCaps.halfW - 0.03) && Math.abs(candZ - oCaps.rt.center[1]) < (hd + oCaps.halfD - 0.03)) {
          return false;
        }
      }
      // Reject placing inside player's own capsule!
      if (checkPlayerOverlap) {
        const pm = activePlayerMetrics();
        const px = gl.cam.x, pz = -gl.cam.z, py = gl.walkState.footY;
        const vertPlayer = (candBaseY < py + pm.height - 0.05) && (candBaseY + cr.height > py + 0.05);
        if (vertPlayer && Math.abs(candX - px) < hw + pm.radius * 0.85 && Math.abs(candZ - pz) < hd + pm.radius * 0.85) {
          return false;
        }
      }
      // Check ground/room containment (must have valid support underneath!)
      const sup = supportSurfaceForBox(candX, candZ, cr.width, cr.depth, candBaseY + 0.25, cr.id, c);
      if (!sup.valid) return false;
      // Ensure crate center doesn't sit outside all rooms on its floor
      void testPts;
      return { ok: true, supportY: sup.y, supportId: sup.supportId };
    }

    function settleFloatingCrates(cached = null) {
      const c = cached || buildStairRamps();
      const sorted = [...gl.playtest.crates.values()]
        .filter(cr => !cr.carried)
        .sort((a, b) => a.baseY - b.baseY);
      let settled = false;
      for (const cr of sorted) {
        const caps = getLiveObjectCaps(cr.id);
        if (!caps || !caps.present) continue;
        const sup = supportSurfaceForBox(cr.x, cr.z, caps.width, caps.depth, cr.baseY + 0.04, cr.id, c);
        if (sup.valid && sup.y < cr.baseY - 0.02) {
          cr.baseY = Number(sup.y.toFixed(4));
          cr.floorId = nearestFloorId(cr.baseY);
          updateDynamicCrateVisual(cr);
          settled = true;
        }
      }
      return settled;
    }

    function tryPushCrate(cr, pushDx, pushDz, cached) {
      if (!cr || cr.carried) return false;
      const caps = getLiveObjectCaps(cr.id);
      if (!caps || !caps.present || !caps.canPush) return false;
      const dist = Math.hypot(pushDx, pushDz);
      if (dist < 1e-5) return false;
      const c = cached || buildStairRamps();
      const maxPush = Math.min(dist, (caps.movableCfg.pushSpeed || 2.2) * (1 / 60) * 1.4);
      const sx = (pushDx / dist) * maxPush;
      const sz = (pushDz / dist) * maxPush;
      const candX = cr.x + sx;
      const candZ = cr.z + sz;
      // Push-only movement cannot climb up stairs!
      const rampAtCand = findActiveStair(candX, candZ, cr.baseY, c.ramps || []);
      if (rampAtCand && rampAtCand.surfaceY(candX, candZ) > cr.baseY + 0.20) {
        return false;
      }
      const check = canPlaceCrateAt(cr, candX, candZ, cr.baseY, c, { checkPlayerOverlap: false });
      if (!check || !check.ok) return false;
      cr.x = Number(candX.toFixed(4));
      cr.z = Number(candZ.toFixed(4));
      cr.baseY = Number(check.supportY.toFixed(4));
      cr.floorId = nearestFloorId(cr.baseY);
      updateDynamicCrateVisual(cr);
      settleFloatingCrates(c);
      return true;
    }

    function groundHeightAt(planX, planZ, curFootY, cached = null, { allowDrop = true } = {}) {
      const data = state.data;
      if (!data) return { y: curFootY, stair: null, surfaceId: null };
      const { ramps, roomsByFloor, elevationOf, openingsByFloor, staticObjects } = cached || buildStairRamps();
      const pm = activePlayerMetrics();
      const stepUp = pm.stepHeight;

      // 1) Active stair ramp (smooth continuous elevation from lowElev to upperElev)
      const activeRamp = findActiveStair(planX, planZ, curFootY, ramps);
      if (activeRamp) {
        return { y: activeRamp.surfaceY(planX, planZ), stair: activeRamp, surfaceId: activeRamp.id };
      }

      // 2) Live movable crates top surface (resolved through getObjectCapabilities — respects states.present/walkable!)
      let bestSurfY = null;
      let bestSurfId = null;
      for (const cr of gl.playtest.crates.values()) {
        if (cr.carried) continue;
        const caps = getLiveObjectCaps(cr.id);
        if (!caps || !caps.present || !caps.canStandOn || !caps.rt.box) continue;
        const b = caps.rt.box;
        if (planX >= b.minX - pm.radius * 0.5 && planX <= b.maxX + pm.radius * 0.5 &&
            planZ >= b.minZ - pm.radius * 0.5 && planZ <= b.maxZ + pm.radius * 0.5) {
          const topY = caps.rt.topY;
          if (topY <= curFootY + stepUp + 0.04 && (bestSurfY === null || topY > bestSurfY)) {
            bestSurfY = topY;
            bestSurfId = cr.id;
          }
        }
      }

      // 3) Standable static & stateful objects top surface (platforms, bridges, ledges, solid crates/mechanisms)
      for (const { obj, rt } of staticObjects) {
        if (!rt.isStandable || rt.topY > curFootY + stepUp + 0.04) continue;
        if (rt.box && (planX < rt.box.minX || planX > rt.box.maxX || planZ < rt.box.minZ || planZ > rt.box.maxZ)) continue;
        if (!G.pointInPolygon([planX, planZ], rt.points)) continue;
        const topY = rt.topY;
        if (topY <= curFootY + stepUp + 0.04 && (bestSurfY === null || topY > bestSurfY)) {
          bestSurfY = topY;
          bestSurfId = obj.id;
        }
      }

      // Ramps and live platforms have dynamic adapters. All floor and terrain
      // selection, including overlapping decks, follows navigation's layer query.
      const ground = window.WorkbenchSpatial.sampleUnifiedGround(data, planX, planZ, curFootY, {
        openingsByFloor, allowDrop, skipObjects: true, stepHeight: Math.max(stepUp, 0.45),
      });
      if (bestSurfY !== null && (!ground?.walkable || bestSurfY >= ground.y - 0.05)) {
        return { y: bestSurfY, stair: null, surfaceId: bestSurfId };
      }
      if (ground?.walkable) return { ...ground, stair: null, surfaceId: ground.surfaceId || 'floor' };
      return { y: curFootY, stair: null, surfaceId: null, blockedBySteep: !!ground?.blockedBySteep };
    }

    function segmentNearPoint(a, b, pt, radius) {
      return G.segmentDistance(pt, a, b) <= radius;
    }

    function collectWalkBlockers(footY, activeRamp, cached, opts = {}) {
      const data = state.data;
      if (!data) return { segs: [], effectiveRadius: walkRadius() + 0.06 };
      const { ramps, roomsByFloor, elevMap, floorBlockers, staticObjects } = cached;
      const floors = data.floors || [];
      const pm = activePlayerMetrics();
      const playerH = pm.height;
      const stepH = Math.max(pm.stepHeight, 0.45);
      const overrides = ctx.overrides?.() || {};
      const baseR = walkRadius() + 0.06;
      const segs = [];

      if (activeRamp) {
        const t = activeRamp.tAt(gl.cam.x, -gl.cam.z);
        const railMargin = Math.min(baseR, Math.max(0.18, activeRamp.width * 0.32));
        if (t > 0.12 && t < 0.88) {
          if (activeRamp.leftRail && activeRamp.rightRail) {
            segs.push(activeRamp.leftRail, activeRamp.rightRail);
          } else if (activeRamp.axis === 'x') {
            segs.push([[activeRamp.lo, activeRamp.acrossLo], [activeRamp.hi, activeRamp.acrossLo]]);
            segs.push([[activeRamp.lo, activeRamp.acrossHi], [activeRamp.hi, activeRamp.acrossHi]]);
          } else {
            segs.push([[activeRamp.acrossLo, activeRamp.lo], [activeRamp.acrossLo, activeRamp.hi]]);
            segs.push([[activeRamp.acrossHi, activeRamp.lo], [activeRamp.acrossHi, activeRamp.hi]]);
          }
          return { segs, effectiveRadius: railMargin };
        }
      }
      // Within a single physics tick, enemies/player at the same elevation query the
      // exact same static blocker set (LOS, capsule movement, attack blockers). Memoize
      // per tick on gl.playtest so initPlaytest resets it; disable when movable crates exist.
      const canMemo = !opts.bypassMemo && !(gl.playtest.crates && gl.playtest.crates.size);
      const memoKey = canMemo ? [Math.round(footY * 50), activeRamp ? activeRamp.id : '', opts.ignoreCrateId || '', JSON.stringify(overrides)].join('|') : '';
      let unified = canMemo && gl.playtest.blockerMemo ? gl.playtest.blockerMemo.get(memoKey) : null;
      if (!unified) {
        unified = window.WorkbenchSpatial.collectUnifiedBlockers(data, footY, {
          ...opts, overrides, stepHeight: stepH, playerHeight: playerH, liveCrates: gl.playtest.crates,
        });
        if (canMemo) {
          if (!gl.playtest.blockerMemo) gl.playtest.blockerMemo = new Map();
          gl.playtest.blockerMemo.set(memoKey, unified);
        }
      }
      segs.push(...unified);

      let effectiveRadius = baseR;
      if (gl.playtest.carriedCrateId && !opts.ignoreCrateId) {
        const carried = gl.playtest.crates.get(gl.playtest.carriedCrateId);
        if (carried) {
          effectiveRadius = Math.max(baseR, Math.min(carried.width, carried.depth) * 0.48);
        }
      }
      if (activeRamp) {
        effectiveRadius = gl.playtest.carriedCrateId
          ? Math.max(effectiveRadius, Math.min(baseR, Math.max(0.18, activeRamp.width * 0.32)))
          : Math.min(baseR, Math.max(0.18, activeRamp.width * 0.32));
      } else {
        for (const rmp of ramps) {
          if (inRampFootprint(rmp, gl.cam.x, -gl.cam.z, 0.8, 0.5)) {
            if (!gl.playtest.carriedCrateId) {
              effectiveRadius = Math.min(effectiveRadius, Math.max(0.2, rmp.width * 0.34));
            }
          }
        }
      }
      return { segs, effectiveRadius };
    }

    const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    // Avoid reparsing identical HTML on every physics step.
    function setHudMarkup(el,markup){
      if(el._walkMarkup===markup)return;
      el._walkMarkup=markup;
      el.innerHTML=markup;
    }
    function hudFlag(el,key,value){
      if(el[key]!==value)el[key]=value;
    }
    function updateWalkHud() {
      const hintEl = $('gl3dHint');
      if (!hintEl || !isWalk() || !state.data) return;
      const pm = activePlayerMetrics();
      const px = gl.cam.x, pz = -gl.cam.z, py = Number.isFinite(gl.walkState.footY) ? gl.walkState.footY : 0;
      const floors = state.data.floors || [];
      let curFloor = floors[0];
      let bestD = Infinity;
      for (const f of floors) {
        const d = Math.abs((f.elevation || 0) - py);
        if (d < bestD) { bestD = d; curFloor = f; }
      }
      const room = (state.data.rooms || []).find(r => (!curFloor || r.floorId === curFloor.id) && r.points?.length >= 3 && G.pointInPolygon([px, pz], r.points));
      if (gl.walkState.ladder) {
        const lad = gl.walkState.ladder;
        setHudMarkup(hintEl,`<b>爬梯中 · ${esc(lad.name)}</b> · Y=${py.toFixed(2)}m（${lad.bottomY.toFixed(1)}→${lad.topY.toFixed(1)}m）· <b>W/S</b> 上下攀爬 · <b>Space / E</b> 脱离`);
        return;
      }
      const floorTxt = curFloor ? (curFloor.name || curFloor.id) : '1F';
      const roomTxt = gl.walkState.activeStairId
        ? `楼梯 (${gl.walkState.activeStairId})`
        : (room ? (room.name || room.id) : '通道');
      const carryTxt = gl.playtest.carriedCrateId ? ` · <b>搬运中:${esc(gl.playtest.crates.get(gl.playtest.carriedCrateId)?.name || '箱子')}</b>` : '';
      const autoTxt = gl.walkState.navPath ? ' · <b>自动寻路中</b>' : '';
      const climbHint = pm.climb.enabled ? ' · <b>E</b> 攀爬' : '';
      const jumpHint = pm.jump.enabled ? ' · <b>Space</b> 跳跃' : '';
      setHudMarkup(hintEl,`<b>${esc(floorTxt)}</b> · ${esc(roomTxt)} · Y=${py.toFixed(2)}m${carryTxt}${autoTxt} · <b>WASD</b> 移动 · <b>F</b> 交互 · <b>G</b> 搬运箱子${climbHint}${jumpHint}`);
    }

    function stepWalkCapsule(dxWorld, dzWorld) {
      if (!state.data || gl.walkState.climbing || gl.walkState.ladder) return;
      const cached = buildStairRamps();
      const footY = gl.walkState.footY;
      const activeRamp = findActiveStair(gl.cam.x, -gl.cam.z, footY, cached.ramps);
      gl.walkState.activeStairId = activeRamp ? activeRamp.id : null;

      // Attempt pushing any pushable movable crate directly ahead of the player before resolving solid blockers!
      const movePlanDx = dxWorld, movePlanDz = -dzWorld;
      const moveLen = Math.hypot(movePlanDx, movePlanDz);
      if (moveLen > 1e-4 && !gl.playtest.carriedCrateId) {
        const pm = activePlayerMetrics();
        const probeX = gl.cam.x + movePlanDx;
        const probeZ = -gl.cam.z + movePlanDz;
        for (const cr of gl.playtest.crates.values()) {
          if (cr.carried) continue;
          const caps = getLiveObjectCaps(cr.id);
          if (!caps || !caps.present || !caps.canPush || !caps.rt.box) continue;
          // Push crates resting near player's current floor level (not upper stacked crates overhead!)
          const vertHit = (caps.rt.baseY <= footY + pm.stepHeight + 0.20) && (caps.rt.topY > footY + pm.stepHeight + 0.04);
          if (!vertHit) continue;
          const nearX = Math.abs(probeX - caps.rt.center[0]) < (caps.halfW + pm.radius + 0.12);
          const nearZ = Math.abs(probeZ - caps.rt.center[1]) < (caps.halfD + pm.radius + 0.12);
          if (nearX && nearZ) {
            tryPushCrate(cr, movePlanDx, movePlanDz, cached);
          }
        }
      }

      const { segs: blockers, effectiveRadius: r } = collectWalkBlockers(footY, activeRamp, cached);
      const totalDist = Math.hypot(dxWorld, dzWorld);
      const subSteps = Math.max(1, Math.ceil(totalDist / Math.max(0.08, r * 0.35)));
      const stepDx = dxWorld / subSteps;
      const stepDz = -dzWorld / subSteps;

      const segCross = (a, b, c, d) => {
        const abx = b[0] - a[0], abz = b[1] - a[1];
        const cdx = d[0] - c[0], cdz = d[1] - c[1];
        const denom = abx * cdz - abz * cdx;
        if (Math.abs(denom) < 1e-8) return false;
        const acx = c[0] - a[0], acz = c[1] - a[1];
        const t = (acx * cdz - acz * cdx) / denom;
        const u = (acx * abz - acz * abx) / denom;
        return t >= 0 && t <= 1 && u >= 0 && u <= 1;
      };

      const startPx = Number.isFinite(gl.player?.x) ? gl.player.x : gl.cam.x;
      const startPz = Number.isFinite(gl.player?.z) ? gl.player.z : -gl.cam.z;
      let px = startPx;
      let pz = startPz;
      for (let s = 0; s < subSteps; s++) {
        const prevX = px, prevZ = pz;
        let candX = px + stepDx;
        let candZ = pz + stepDz;
        for (let i = 0; i < blockers.length; i++) {
          const [a, b] = blockers[i];
          if (segCross([prevX, prevZ], [candX, candZ], a, b)) {
            const abx = b[0] - a[0], abz = b[1] - a[1];
            const len = Math.hypot(abx, abz);
            if (len > 1e-6) {
              const ux = abx / len, uz = abz / len;
              const proj = stepDx * ux + stepDz * uz;
              candX = prevX + ux * proj;
              candZ = prevZ + uz * proj;
            } else {
              candX = prevX; candZ = prevZ;
            }
          }
        }
        px = candX;
        pz = candZ;
        for (let iter = 0; iter < 3; iter++) {
          for (let i = 0; i < blockers.length; i++) {
            const [a, b] = blockers[i];
            const abx = b[0] - a[0], abz = b[1] - a[1];
            const lenSq = abx * abx + abz * abz;
            if (lenSq < 1e-6) continue;
            const t = Math.max(0, Math.min(1, ((px - a[0]) * abx + (pz - a[1]) * abz) / lenSq));
            const cx = a[0] + abx * t, cz = a[1] + abz * t;
            const vx = px - cx, vz = pz - cz;
            const distSq = vx * vx + vz * vz;
            if (distSq < r * r) {
              const dist = Math.sqrt(distSq);
              if (dist > 1e-5) {
                const push = r - dist;
                px += (vx / dist) * push;
                pz += (vz / dist) * push;
              } else {
                const pvx = prevX - cx, pvz = prevZ - cz;
                const pLen = Math.hypot(pvx, pvz);
                if (pLen > 1e-5) {
                  px = cx + (pvx / pLen) * r;
                  pz = cz + (pvz / pLen) * r;
                } else {
                  px = prevX; pz = prevZ;
                }
              }
            }
          }
        }
        // Combined player + carried rectangular crate collider check (prevents wide rectangular crates clipping narrow doorways!)
        if (gl.playtest.carriedCrateId) {
          const carried = gl.playtest.crates.get(gl.playtest.carriedCrateId);
          if (carried) {
            const hw = carried.width * 0.48, hd = carried.depth * 0.48;
            const cCorners = [
              [px - hw, pz - hd], [px + hw, pz - hd],
              [px + hw, pz + hd], [px - hw, pz + hd],
            ];
            let crateHits = false;
            for (const [a, b] of blockers) {
              for (let ci = 0; ci < 4; ci++) {
                if (segCross(cCorners[ci], cCorners[(ci + 1) % 4], a, b)) { crateHits = true; break; }
              }
              if (crateHits) break;
              // Also check if either endpoint of wall segment penetrates inside the carried crate rectangle
              if ((a[0] > px - hw && a[0] < px + hw && a[1] > pz - hd && a[1] < pz + hd) ||
                  (b[0] > px - hw && b[0] < px + hw && b[1] > pz - hd && b[1] < pz + hd)) {
                crateHits = true;
                break;
              }
            }
            if (crateHits) {
              // Allow axis-aligned sliding if one axis clears cleanly
              const testRect = (tx, tz) => {
                const cc = [[tx - hw, tz - hd], [tx + hw, tz - hd], [tx + hw, tz + hd], [tx - hw, tz + hd]];
                for (const [a, b] of blockers) {
                  for (let ci = 0; ci < 4; ci++) if (segCross(cc[ci], cc[(ci + 1) % 4], a, b)) return false;
                  if ((a[0] > tx - hw && a[0] < tx + hw && a[1] > tz - hd && a[1] < tz + hd) ||
                      (b[0] > tx - hw && b[0] < tx + hw && b[1] > tz - hd && b[1] < tz + hd)) return false;
                }
                return true;
              };
              if (testRect(px, prevZ)) pz = prevZ;
              else if (testRect(prevX, pz)) px = prevX;
              else { px = prevX; pz = prevZ; }
            }
          }
        }
      }
      const pm = activePlayerMetrics();
      const prevGround = groundHeightAt(startPx, startPz, footY, cached);
      let grounded = groundHeightAt(px, pz, footY, cached);
      // Prevent walking or sliding onto unsupported void or unwalkable steep slopes when grounded on a valid surface
      if (!gl.walkState.airborne && prevGround.surfaceId && (!grounded.surfaceId || grounded.blockedBySteep)) {
        const tryX = groundHeightAt(px, startPz, footY, cached);
        const tryZ = groundHeightAt(startPx, pz, footY, cached);
        if (tryX.surfaceId && !tryX.blockedBySteep && Math.abs(tryX.y - footY) <= pm.stepHeight + 0.65) {
          pz = startPz;
          grounded = tryX;
        } else if (tryZ.surfaceId && !tryZ.blockedBySteep && Math.abs(tryZ.y - footY) <= pm.stepHeight + 0.65) {
          px = startPx;
          grounded = tryZ;
        } else {
          px = startPx;
          pz = startPz;
          grounded = prevGround;
        }
      }
      gl.walkState.activeStairId = grounded.stair ? grounded.stair.id : null;
      if (!gl.walkState.airborne && (grounded.stair || Math.abs(grounded.y - footY) <= pm.stepHeight + 0.08)) {
        gl.walkState.footY = grounded.y;
        gl.walkState.grounded = true;
        gl.walkState.vy = 0;
      } else if (!gl.walkState.airborne && grounded.y < footY - pm.stepHeight - 0.08) {
        // Stepped off a crate/platform/drop edge -> enter gravity fall cleanly!
        if (pm.jump.enabled) {
          gl.walkState.grounded = false;
          gl.walkState.airborne = true;
          gl.walkState.coyoteTimer = pm.jump.coyoteTimeSec > 0 ? pm.jump.coyoteTimeSec : 0;
        } else {
          // Smooth step-down onto lower floor
          gl.walkState.footY = grounded.y;
          gl.walkState.grounded = true;
        }
      }
      gl.cam.x = px;
      gl.cam.z = -pz;
      gl.cam.y = gl.walkState.footY + walkEyeOffset();
      gl.player.x = px;
      gl.player.z = pz;
      gl.player.footY = gl.walkState.footY;
      gl.pivot = [px, gl.walkState.footY + 1.0, -pz];

      // Auto-climb mode when enabled in Player Metrics
      if (pm.climb.enabled && pm.climb.triggerMode === 'auto' && moveLen > 0.01 && gl.walkState.grounded) {
        tryWalkClimb({ silent: true });
      }
      updateCarriedCratePosition(cached);
      updateWalkHud();
    }

    function stopAutoWalk() {
      if (gl.walkState.navFrame) {
        cancelAnimationFrame(gl.walkState.navFrame);
        gl.walkState.navFrame = 0;
      }
      gl.walkState.navPath = null;
      gl.walkState.navIdx = 0;
      gl.walkState.navLast = 0;
      gl.walkState.navMode = null;
      const autoBtn = $('walkAutoBtn');
      if (autoBtn) {
        autoBtn.classList.remove('active');
        autoBtn.setAttribute('aria-pressed', 'false');
      }
      updateWalkHud();
      request();
    }

    function navTick(now) {
      gl.walkState.navFrame = 0;
      if (state.mode !== '3d' || !isWalk() || !gl.walkState.navPath) return;
      const dt = gl.walkState.navLast ? Math.min(0.05, (now - gl.walkState.navLast) / 1000) : 1 / 60;
      gl.walkState.navLast = now;
      const path = gl.walkState.navPath;
      while (gl.walkState.navIdx < path.length) {
        const wp = path[gl.walkState.navIdx];
        const dx = wp.x - gl.cam.x;
        const dzPlan = wp.z - (-gl.cam.z);
        const dist = Math.hypot(dx, dzPlan);
        const dist3d = (wp.via === 'ladder') ? Math.hypot(dx, dzPlan, (wp.y ?? gl.walkState.footY) - gl.walkState.footY) : dist;
        if (dist3d <= 0.35) {
          gl.walkState.navIdx += 1;
          continue;
        }
        if (wp.via === 'ladder') {
          const dy = (wp.y ?? gl.walkState.footY) - gl.walkState.footY;
          const climbStep = Math.min(Math.abs(dy), 2.8 * dt);
          gl.cam.x = wp.x;
          gl.cam.z = -wp.z;
          gl.walkState.footY += Math.sign(dy) * climbStep;
          gl.cam.y = gl.walkState.footY + walkEyeOffset();
          gl.pivot = [gl.cam.x, gl.walkState.footY + 1.0, gl.cam.z];
          updateWalkHud();
          break;
        }
        // Smooth yaw turn toward waypoint
        const targetYaw = Math.atan2(dzPlan, -dx);
        let diff = targetYaw - gl.cam.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        gl.cam.yaw += diff * Math.min(1, dt * 6.5);
        const step = Math.min(dist, walkSpeed() * dt);
        const worldDx = (dx / dist) * step;
        const worldDz = -(dzPlan / dist) * step;
        if (wp.via === 'stair' || wp.via === 'stair-entry' || wp.via === 'stair-exit' || wp.via === 'ladder-entry' || wp.via === 'ladder-exit') {
          // On authored stair path nodes, smoothly interpolate exact elevation so nav never gets stuck
          gl.cam.x += worldDx;
          gl.cam.z += worldDz;
          const grounded = groundHeightAt(gl.cam.x, -gl.cam.z, gl.walkState.footY);
          gl.walkState.activeStairId = grounded.stair ? grounded.stair.id : null;
          gl.walkState.footY = grounded.y;
          gl.cam.y = grounded.y + walkEyeOffset();
          gl.pivot = [gl.cam.x, grounded.y + 1.0, gl.cam.z];
          updateWalkHud();
        } else {
          stepWalkCapsule(worldDx, worldDz);
        }
        break;
      }
      draw();
      if (gl.walkState.navIdx >= path.length) {
        stopAutoWalk();
        ctx.toast?.('自动漫游已到达终点');
        return;
      }
      gl.walkState.navFrame = requestAnimationFrame(navTick);
    }

    function startNavPath(waypoints, mode = 'goto') {
      if (!waypoints || waypoints.length < 2) return false;
      stopAutoWalk();
      gl.walkState.navPath = waypoints;
      gl.walkState.navIdx = 1;
      gl.walkState.navLast = 0;
      gl.walkState.navMode = mode;
      const autoBtn = $('walkAutoBtn');
      if (autoBtn && mode === 'route') {
        autoBtn.classList.add('active');
        autoBtn.setAttribute('aria-pressed', 'true');
      }
      updateWalkHud();
      gl.walkState.navFrame = requestAnimationFrame(navTick);
      return true;
    }

    function walkToPlanPoint(targetX, targetZ, targetFloorId = null) {
      if (!state.data || !G.findNavPath) return false;
      const path = G.findNavPath(
        state.data,
        { x: gl.cam.x, z: -gl.cam.z, y: gl.walkState.footY },
        { x: targetX, z: targetZ, ...(targetFloorId ? { floorId: targetFloorId } : {}) },
        { overrides: ctx.overrides?.() || {} }
      );
      if (!path) {
        ctx.toast?.('该位置当前不可达（可能被关闭的门或墙体阻隔）');
        return false;
      }
      return startNavPath(path, 'goto');
    }

    function toggleRouteTour() {
      if (!state.data) return;
      if (gl.walkState.navPath && gl.walkState.navMode === 'route') {
        stopAutoWalk();
        return;
      }
      if (!isWalk()) setView('walk');
      const main = (state.data.routes || []).find(r => r.kind === 'main') || (state.data.routes || [])[0];
      if (!main?.points?.length) {
        ctx.toast?.('当前地图没有主路线可巡游');
        return;
      }
      const elevMap = new Map((state.data.floors || []).map(f => [f.id, f.elevation || 0]));
      const baseE = elevMap.get(main.floorId) ?? 0;
      const pts = main.points.map(p => ({ x: p[0], z: p[1], y: Number.isFinite(p[2]) ? p[2] : baseE, via: 'route' }));
      // Place camera at start of route for a full guided tour
      const p0 = pts[0];
      const grounded = groundHeightAt(p0.x, p0.z, p0.y);
      gl.walkState.footY = grounded.y;
      gl.cam.x = p0.x;
      gl.cam.z = -p0.z;
      gl.cam.y = grounded.y + walkEyeOffset();
      if (pts.length >= 2) gl.cam.yaw = Math.atan2(pts[1].z - p0.z, -(pts[1].x - p0.x));
      startNavPath(pts, 'route');
    }

    function enterWalkMode() {
      const data = state.data;
      if (!data) return;
      stopAutoWalk();
      if (gl.walkState.prevCutaway === null) gl.walkState.prevCutaway = gl.cutaway;
      if (gl.cutaway) {
        gl.cutaway = false;
      }
      const floors = data.floors || [];
      const elevMap = new Map(floors.map(f => [f.id, Number.isFinite(f.elevation) ? f.elevation : 0]));
      let spawnX = 0, spawnZ = 0, spawnY = floors[0]?.elevation ?? 0, yaw = Math.PI;
      const main = (data.routes || []).find(r => r.kind === 'main') || (data.routes || [])[0];
      if (main?.points?.length >= 1) {
        const p0 = main.points[0];
        spawnX = p0[0];
        spawnZ = p0[1];
        spawnY = Number.isFinite(p0[2]) ? p0[2] : (elevMap.get(main.floorId) ?? spawnY);
        if (main.points.length >= 2) {
          const p1 = main.points[1];
          yaw = Math.atan2(p1[1] - p0[1], -(p1[0] - p0[0]));
        }
      } else if (data.rooms?.[0]?.points?.length) {
        const c = ctx.centerOf(data.rooms[0]);
        spawnX = c[0]; spawnZ = c[1];
        spawnY = elevMap.get(data.rooms[0].floorId) ?? spawnY;
      } else if (data.terrain?.surfaces?.length) {
        const s0 = data.terrain.surfaces.find(s => s.walkable !== false) || data.terrain.surfaces[0];
        if (Array.isArray(s0?.points) && s0.points.length) {
          const b = G.boxOf(s0.points);
          spawnX = (b.minX + b.maxX) * 0.5;
          spawnZ = (b.minZ + b.maxZ) * 0.5;
        }
      }
      const grounded = groundHeightAt(spawnX, spawnZ, spawnY);
      gl.walkState.footY = grounded.y;
      gl.walkState.activeStairId = grounded.stair ? grounded.stair.id : null;
      Object.assign(gl.cam, { x: spawnX, y: grounded.y + walkEyeOffset(), z: -spawnZ, yaw, pitch: 0.04, fov: 62 });
      gl.pivot = [spawnX, grounded.y + 1.0, -spawnZ];
      const N = window.WorkbenchNextGen;
      if (N) {
        const camCfg = N.normalizeCameraConfig(data.meta);
        gl.playCamMode = camCfg.defaultPlayMode;
        Object.assign(gl.isoPlay, camCfg.isometric, { curLookX: spawnX, curLookY: grounded.y + 1.0, curLookZ: -spawnZ, initialized: true });
      }
      syncPlayerFromCam();
      initPlaytest(false);
      startPlaytestLoop();
    }

    // === Interactive Trigger & Playtest Engine (3D Walkthrough) ===
    function showPlaytestBanner(text, isAlert = false) {
      const el = $('gl3dBanner');
      if (!el) return;
      el.textContent = text;
      el.classList.toggle('is-alert', Boolean(isAlert));
      el.hidden = false;
      clearTimeout(gl.playtest.bannerTimer);
      gl.playtest.bannerTimer = setTimeout(() => { el.hidden = true; }, 3200);
    }

    function hidePlaytestHud() {
      if ($('gl3dPrompt')) $('gl3dPrompt').hidden = true;
      if ($('gl3dBanner')) $('gl3dBanner').hidden = true;
    }

    function stopPlaytestLoop() {
      if (gl.playtest.frame) {
        cancelAnimationFrame(gl.playtest.frame);
        gl.playtest.frame = 0;
      }
      gl.playtest.lastNow = 0;
    }

    let dialogueHud,taskHud,actionsHud,speechObserver,scrollRange=0;
    function initAdventureHud(){
      if(dialogueHud?.isConnected)return;
      const host=$('gl3d');
      const style=document.createElement('style');
      style.textContent="#gl3d:not(.wb-gl){position:relative}\n#gl3d .lw-rpg{font:14px/1.55 system-ui,sans-serif;color:#ffebbf;box-sizing:border-box;position:absolute;z-index:12;cursor:default}\n#gl3d .lw-rpg[hidden],#ngAtkBtn,#ngDodgeBtn,#btnAtk,#btnDodge{display:none!important}\n#gl3d.lw-playing{container-type:inline-size}\n#walkTask{top:60px;left:14px;width:min(360px,52%);padding:10px 26px 12px 50px;background:linear-gradient(100deg,#1a0e0afd,#221710ed 65%,#1b130dcc 91%,transparent);border-left:3px solid #db962d;box-shadow:inset 0 1px #ebbe603d,inset 0 -1px #ebbe603d;text-shadow:0 2px 3px #000;pointer-events:none;overflow-wrap:anywhere}\n#walkTask svg{position:absolute;left:11px;top:16px;width:28px;color:#ffb74f;filter:drop-shadow(0 0 5px #ec780056)}\n#walkTask small{display:block;color:#e3b673;font-size:12px;letter-spacing:.06em}\n#walkTask strong{display:block;font-size:16px;font-weight:600}\n#walkTask[data-retry=true]{border-color:#f06f4e}\n#walkTask[data-retry=true] small{color:#ffad94}\n#gl3d .lw-actions{bottom:16px;right:18px;display:flex;gap:9px;align-items:end}\n#gl3d .lw-actions button{position:relative;display:grid;place-content:center;justify-items:center;width:62px;height:62px;border:2px solid #261b0d;box-shadow:0 0 0 1px #d6aa63,inset 0 0 0 1px #c89a53,inset 0 -6px 11px #100906ba,0 4px 10px #000b;background:radial-gradient(ellipse at 55% 25%,#796243,#332218 61%,#211510);border-radius:50%;color:#ffe5ab;font:600 11px/1.3 system-ui;padding:0;text-shadow:0 1px 3px #000;cursor:pointer;touch-action:manipulation}\n#gl3d .lw-actions button[data-key=J]{width:78px;height:78px;background:radial-gradient(ellipse at 45% 35%,#dd8b23,#834412 53%,#281610);color:#fff1c2}\n#gl3d .lw-actions button[data-key=K]{background:radial-gradient(ellipse at 45% 35%,#54738b,#233d55 56%,#111720);color:#dcf3ff}\n#gl3d .lw-actions button:disabled{filter:grayscale(.85) brightness(.7);cursor:default}\n#gl3d .lw-actions button:enabled:hover{filter:brightness(1.3)}\n#gl3d .lw-actions button:active{transform:scale(.94)}\n#gl3d .lw-actions svg{width:25px;height:25px;filter:drop-shadow(0 2px 2px #0008)}\n#gl3d .lw-actions [data-key=J] svg{width:34px;height:34px}\n#gl3d #walkDialogue{left:50%;transform:translateX(-50%);bottom:17%;width:min(610px,76%);color:#ffeac0;text-align:left;display:flex;gap:15px;align-items:start;max-height:60%;overflow:auto;overscroll-behavior:contain;padding:16px 21px;background:linear-gradient(100deg,#110f0efc,#211b16ef);border:1px solid #aa8449;border-radius:2px;box-shadow:0 5px 25px #0008,inset 0 0 0 3px #1c1711aa;z-index:24;cursor:pointer;touch-action:manipulation}\n#walkDialogue .lw-face{display:grid;place-items:center;flex:0 0 60px;height:68px;font:700 32px Georgia,serif;color:#e1b570;border:1px solid #96784d;outline:1px solid #9271415e;outline-offset:-5px;background:radial-gradient(ellipse,#59432a,#170e07);text-shadow:0 2px 4px #0b0804}\n#walkDialogue .lw-speech{flex:1;min-width:0;overflow-wrap:anywhere}\n#walkDialogue strong{display:block;font:700 17px/1.5 system-ui;color:#f2bf74}\n#walkDialogue .lw-line{font:500 16px/1.55 system-ui;white-space:pre-wrap}\n#walkDialogue small{display:block;text-align:right;font-size:12px;opacity:.85;margin-top:6px}\n#gl3d #walkDialogue[data-style=fullscreen]{width:min(94%,1000px);bottom:5%;min-height:24%;padding:22px;color:#402917;background:linear-gradient(96deg,#b99563,#efdcaf 19%,#e1c9a0 80%,#bd9969);border:4px double #54371a;box-shadow:0 0 0 100vmax #06040373,inset 0 0 26px #56340d8a}\n#walkDialogue[data-style=fullscreen] strong{color:#6a3919;font-size:19px}\n#gl3d #walkDialogue[data-style=floating]{pointer-events:none;cursor:default;bottom:24%;max-height:64%;border-color:#c5a46852;background:linear-gradient(90deg,#100e0dec,#100e0dbf 80%,#100e0d70);box-shadow:0 4px 12px #0004}\n#gl3d.lw-playing:has(#walkDialogue[data-style=fullscreen]:not([hidden])) .lw-actions,#gl3d.lw-playing:has(#walkDialogue:not([hidden])) ~ #gl3dPrompt,#gl3d.lw-playing:has(#walkDialogue[data-style=fullscreen]:not([hidden])) ~ #gl3dHint{visibility:hidden}\n#gl3d.lw-playing ~ #gl3dHint{max-width:calc(100% - 265px);box-sizing:border-box}\n#gl3d.lw-playing:has(~ #nodeDrawer:not([hidden])) #walkTask{display:none}\n@container (max-width:680px){\n#walkTask{left:6px;padding:7px 8px 7px 30px;width:51%;top:55px}\n#walkTask svg{left:5px;width:20px}\n#walkTask strong{font-size:13px}\n#gl3d .lw-actions{right:8px;bottom:9px;gap:7px}\n#gl3d .lw-actions button{width:48px;height:48px;font-size:10px}\n#gl3d .lw-actions button[data-key=J]{width:56px;height:56px}\n#gl3d #walkDialogue{padding:10px;gap:9px;width:95%;bottom:72px}\n#walkDialogue .lw-face{flex-basis:36px;height:46px;font-size:21px}\n#walkDialogue .lw-line{font-size:14px}\n}";
      host.appendChild(style);
      const layer=(id,extra='')=>{
        const el=document.createElement('div');
        el.id=id;el.className='lw-rpg '+extra;el.hidden=true;
        for(const type of ['pointerdown','pointerup','pointermove','click','dblclick','wheel','contextmenu'])
          el.addEventListener(type,e=>e.stopPropagation());
        host.appendChild(el);return el;
      };
      const icon=path=>'<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path+'"/></svg>';
      taskHud=layer('walkTask');
      taskHud.setAttribute('aria-live','polite');
      taskHud.innerHTML=icon('M16 1 28 15 16 31 4 15Z M16 7 20 18 16 15 12 18Z M16 20v4')+'<small></small><strong></strong>';
      actionsHud=layer('walkActions','lw-actions');
      for(const [key,label,path,act] of [
        ['F','交互','M9 16v-6a2 2 0 0 1 4 0v5-10a2 2 0 0 1 4 0v10-8a2 2 0 0 1 4 0v9-5a2 2 0 0 1 4 0v10l-4 7h-9L3 17q1-4 6 1Z',tryWalkInteract],
        ['K','闪避','M3 9h11L7 16h6L3 26l21-13h-8l9-8H13 M18 23l10-6',performPlayerDodge],
        ['J','攻击','M9 19 23 4l6-1-1 6-15 14ZM5 15l12 12M10 22l-6 6M2 26l4 4M12 20l12-12',performPlayerAttack]
      ]){
        const b=document.createElement('button');
        b.type='button';b.dataset.key=key;b.title=label+' ('+key+')';
        b.innerHTML=icon(path)+'<span>'+label+' '+key+'</span>';
        b.onclick=()=>{if(isWalk()){act();host.focus({preventScroll:true});request();}};
        actionsHud.appendChild(b);
      }
      dialogueHud=layer('walkDialogue');
      dialogueHud.setAttribute('aria-live','polite');
      dialogueHud.innerHTML='<span class="lw-face" aria-hidden="true"></span><div class="lw-speech"><strong></strong><div class="lw-line"></div><small></small></div>';
      // Measure overflow after layout, only when the panel or its content changes size.
      speechObserver?.disconnect();
      speechObserver=new ResizeObserver(()=>{
        scrollRange=Math.max(0,dialogueHud.scrollHeight-dialogueHud.clientHeight);
      });
      speechObserver.observe(dialogueHud);
      speechObserver.observe(dialogueHud.querySelector('.lw-speech'));
      dialogueHud.onclick=()=>{
        if(isWalk() && gl.playtest.activeDialogue?.advanceMode==='interact'){advanceDialogue();request();}
      };
      dialogueHud.onkeydown=e=>{
        if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();if(!e.repeat)dialogueHud.click();}
      };
    }
    function updateAdventureHud(node){
      const walk=isWalk() && !!state.data;
      if(!walk && !taskHud)return;
      initAdventureHud();
      const host=$('gl3d'),p=gl.playtest;
      host.classList.toggle('lw-playing',walk);
      hudFlag(dialogueHud,'hidden',!walk || !p.activeDialogue);
      hudFlag(actionsHud,'hidden',!walk || !!gl.cutscene.active);
      hudFlag(taskHud,'hidden',!node);
      if(!walk)return;
      const buttons=actionsHud.children;
      hudFlag(buttons[0],'disabled',!(p.activeDialogue?.advanceMode==='interact'||p.activePrompt?.keycap==='F'));
      hudFlag(buttons[2],'disabled',gl.player.attackCooldown>0);
      hudFlag(buttons[1],'disabled',gl.player.dodgeCooldown>0);
      const a=p.activeDialogue;
      if(scrollRange && a?.style==='floating')
        dialogueHud.scrollTop=scrollRange*Math.max(0,Math.min(1,((p.dialogueTime-a.startT)/a.durationSec-.15)/.7));
      if(taskHud.hidden)return;
      const failed=gl.story.failed.has(node.id);
      let o,total=0,done=0;
      for(const obj of node.objectives||[]){
        if(obj.type==='npc_alive')continue;
        total++;
        if(evaluateStoryObjectiveRuntime(obj,node))done++;else o??=obj;
      }
      const ids=o?.targetIds;
      let completed=0;
      if(ids?.length>1)for(const id of ids)if(o.type==='kill_enemies'?!p.npcs.get(id)?.alive:p.activated.has(id))completed++;
      const count=ids?.length>1 ? completed+' / '+ids.length : total>1 ? done+' / '+total : '';
      const prev=taskHud._task;
      if(prev && prev.node===node && prev.failed===failed && prev.objective===o && prev.count===count)return;
      taskHud._task={node,failed,objective:o,count};
      const title=node.title||node.name||'继续探索';
      const message=failed?(node.retryText || (node.retryTargetId?'前往'+(state.data.objects?.find(x=>x.id===node.retryTargetId)?.name||'救援点')+'，重新尝试':'任务失败，请重试')):(o?.guideText||node.guideText||title);
      const caption=[failed?'救援':'主线',message!==title?title:'',failed?'':count].filter(Boolean).join('  ·  ');
      if(taskHud.children[1].textContent!==caption)taskHud.children[1].textContent=caption;
      if(taskHud.lastElementChild.textContent!==message)taskHud.lastElementChild.textContent=message;
      if(taskHud.dataset.node!==node.id)taskHud.dataset.node=node.id;
      if(taskHud.dataset.retry!==String(failed))taskHud.dataset.retry=String(failed);
    }
    function showLine(d, index, origin) {
      const p=gl.playtest,l=d.lines[index];
      const style=l.style || (d.advanceMode==='interact'?'casual':'floating');
      const click=style!=='floating',advanceMode=click?'interact':'duration';
      const history={dialogueId:d.id,index,origin,speaker:l.speaker,text:l.text,style,advanceMode,startT:p.dialogueTime,endT:null};
      p.dialogueHistory.push(history);
      p.activeDialogue={...history,speakerId:l.speakerId,walkAndTalk:d.walkAndTalk ?? (l.style==='floating'),
        durationSec:l.durationSec ?? Math.min(40,2.5+l.text.length*.105)};
      initAdventureHud();
      dialogueHud.hidden=false;
      dialogueHud.dataset.style=style;
      dialogueHud.setAttribute('role',click?'button':'status');
      dialogueHud.tabIndex=click?0:-1;
      dialogueHud.querySelector('.lw-face').textContent=Array.from(l.speaker.trim())[0]||'?';
      dialogueHud.querySelector('strong').textContent=l.speaker;
      dialogueHud.querySelector('.lw-line').textContent=l.text;
      dialogueHud.querySelector('small').textContent=click?'点击继续  ·  F  ▸':'';
      dialogueHud.scrollTop=0;
    }
    function playDialogue(id, origin='@preview') {
      const d = state.data?.dialogues?.find(x=>x.id===id);
      if (!d?.lines?.length) return false;
      const p=gl.playtest;
      if (p.activeDialogue) p.dialogueQueue.push({d,origin});
      else showLine(d,0,origin);
      return true;
    }
    function advanceDialogue() {
      const p=gl.playtest, a=p.activeDialogue;
      if (!a) return false;
      const d=state.data.dialogues.find(x=>x.id===a.dialogueId);
      p.dialogueHistory[p.dialogueHistory.length-1].endT=p.dialogueTime;
      if (a.index+1<d.lines.length) showLine(d,a.index+1,a.origin);
      else {
        p.completedDialogues.add(d.id);
        p.activated.add(d.id);
        executeCutsceneActions(d.onCompleteActions,'@after/'+d.id);
        for (const r of G.collectTriggerRules(state.data))
          if (r.triggerType==='dialogue_complete' && r.from.includes(d.id)) checkRuleConditionAndFire(r);
        if (d.nextDialogueId) playDialogue(d.nextDialogueId,'@after/'+d.id);
        p.activeDialogue=null;
        dialogueHud.hidden=true;
        if (p.dialogueQueue.length) {const q=p.dialogueQueue.shift(); showLine(q.d,0,q.origin);}
      }
      return true;
    }
    function tickDialogue(dt) {
      const p=gl.playtest;
      p.dialogueTime+=dt;
      const a=p.activeDialogue;
      if (a && a.advanceMode!=='interact' && p.dialogueTime-a.startT+1e-8>=a.durationSec) advanceDialogue();
    }

    function initPlaytest(force = false) {
      const data = state.data;
      if (!data) return;
      const sig = `${state.key}|${state.revision}`;
      if (!force && gl.playtest.mapSig === sig) return;
      gl.playtest.mapSig = sig;
      questCache=questInfo=null;
      Object.assign(gl.playtest,{activeDialogue:null, actionOrigins:new Set(), actionIds:new Set(), interactionHistory:[], dialogueHistory:[], dialogueQueue:[], completedDialogues:new Set(),dialogueTime:0});
      if (dialogueHud) dialogueHud.hidden=true;
      gl.playtest._npcSpCache = null;
      gl.playtest._npcSpCacheKey = '';
      gl.playtest._npcSimTick = 0;
      gl.playtest.npcs.clear();
      gl.playtest.crates.clear();
      gl.playtest.carriedCrateId = null;
      gl.playtest.activated.clear();
      gl.playtest.platePhysical.clear();
      gl.playtest.platePrevPhysical.clear();
      gl.playtest.plateLogical.clear();
      gl.playtest.plateDelayDone.clear();
      gl.playtest.plateEverTriggered.clear();
      gl.playtest.ruleWasActive.clear();
      gl.playtest.firedRules.clear();
      gl.playtest.insideSources.clear();
      gl.playtest.progress.clear();
      gl.playtest.pendingDelays = [];
      gl.playtest.npcArrivedInside = new Set();
      gl.playtest.npcRangePrev = new Map();
      gl.playtest.activePrompt = null;
      gl.playtest.log = [];
      gl.playtest.telemetry = { t: 0, samples: [], acc: 0, damage: 0, killsWindow: 0, prevNearAlive: null, lastHp: gl.player.hp };
      gl.walkState.vy = 0;
      gl.walkState.grounded = true;
      gl.walkState.airborne = false;
      gl.walkState.coyoteTimer = 0;
      gl.walkState.jumpBufferTimer = 0;
      gl.walkState.jumpHeld = false;
      gl.walkState.jumpCutApplied = false;
      gl.walkState.doubleJumpUsed = false;
      gl.walkState.physAccum = 0;
      gl.walkState.climbing = null;
      gl.walkState.ladder = null;

      // Initialize live movable crates (push / carry / stackable / plate-activating, composed with states[])
      const initOverrides = ctx.overrides?.() || {};
      for (const obj of data.objects || []) {
        const mv = G.normalizeMovableObject ? G.normalizeMovableObject(obj) : { enabled: false };
        if (!mv.enabled) continue;
        const resolved = G.resolveObject ? G.resolveObject(obj, initOverrides) : { stateId: null, present: true };
        const elev = elevationOf(resolved.floorId ?? obj.floorId);
        const initX = mv.initialPosition[0];
        const initZ = mv.initialPosition[1];
        const initY = elev + (mv.initialPosition[2] ?? mv.baseHeight ?? 0);
        gl.playtest.crates.set(obj.id, {
          id: obj.id,
          name: obj.name || obj.id,
          cfg: mv,
          lastStateId: resolved.stateId ?? null,
          x: initX,
          z: initZ,
          baseY: initY,
          floorId: resolved.floorId ?? obj.floorId,
          width: mv.width,
          depth: mv.depth,
          height: Number.isFinite(resolved.height) && resolved.height > 0 ? resolved.height : mv.height,
          weight: mv.weight,
          homeX: mv.resetPosition[0],
          homeZ: mv.resetPosition[1],
          homeY: elev + (mv.resetPosition[2] ?? mv.baseHeight ?? 0),
          homeFloorId: obj.floorId,
          carried: false,
          vy: 0,
        });
      }

      const rules = G.collectTriggerRules ? G.collectTriggerRules(data) : [];
      const stealthRules = rules.filter(r => r.triggerType === 'stealth_sight');
      const spawnTargets = new Set();
      for (const r of rules) {
        for (const a of r.actions) if (a.type === 'spawn_npc' && a.targetId) spawnTargets.add(a.targetId);
      }

      const N = window.WorkbenchNextGen;
      if (N) {
        gl.combat = N.normalizeCombatConfig(data.meta);
      }
      gl.player.maxHp = gl.combat.playerMaxHp || 100;
      gl.player.hp = gl.player.maxHp;
      gl.player.attackTimer = 0;
      gl.player.attackCooldown = 0;
      gl.player.dodgeTimer = 0;
      gl.player.dodgeCooldown = 0;
      gl.player.invulnTimer = 0;
      gl.player.hitFlash = 0;
      gl.player.walkedDist = 0;
      gl.player.playTimeSec = 0;
      gl.player.trail = [];
      updateTrailMesh();
      gl.player.anomalies = [];
      gl.player.clickTarget = null;
      gl.story.mode = 'continuous';
      gl.story.previewNodeId = null;
      gl.story.entered = new Set();
      gl.story.completed = new Set();
      gl.story.unlocked = new Set();
      gl.story.failed = new Set();
      gl.story.failNotified = new Set();
      gl.story.activeNodeId = (data.storyNodes || [])[0]?.id || null;
      Object.assign(gl.cutscene, { active: false, paused: false, id: null, data: null,
        t: 0, duration: 0, previewOnly: false, preSnapshot: null, camPose: null, subtitle: null });
      gl.cutscene.firedSignals = new Set();
      gl.cutscene.playedOnce = new Set();

      // Reset VFX & Art state to map defaults so reset/reload never leaks runtime overrides.
      if (gl.vfxRuntime?.setActive) {
        for (const v of data.vfx || []) if (v && v.id) gl.vfxRuntime.setActive(v.id, v.active !== false);
      }
      if (gl.artRuntime?.setVisible) {
        for (const a of data.art || []) if (a && a.id) gl.artRuntime.setVisible(a.id, a.visible !== false);
      }

      for (const enemy of data.enemies || []) {
        if (!Array.isArray(enemy.center)) continue;
        let elev = Number.isFinite(enemy.elevation) ? enemy.elevation : elevationOf(enemy.floorId);
        if (window.WorkbenchTerrain && data.terrain?.surfaces?.length && (enemy.surfaceId || !(data.rooms || []).some(r => r.id === enemy.roomId))) {
          const th = window.WorkbenchTerrain.sampleSurfaceAt(data, enemy.center[0], enemy.center[1], elev, { allowDrop: true });
          if (th && th.walkable) elev = th.y;
        }
        const sight = G.resolveEnemySight
          ? G.resolveEnemySight(enemy, stealthRules)
          : { range: Number(enemy.sightRange) || 8.0, angleDeg: Number(enemy.sightAngle) || 65, yaw: ((Number.isFinite(enemy.facing) ? enemy.facing : 0) * Math.PI) / 180, showSightRange: enemy.showSightRange === true };
        const speed = G.resolveEnemySpeed ? G.resolveEnemySpeed(enemy) : (Number(enemy.speed) > 0 ? Number(enemy.speed) : 3.2);
        const maxHp = G.resolveEnemyHp ? G.resolveEnemyHp(enemy) : (Number(enemy.hp) > 0 ? Math.round(Number(enemy.hp)) : 100);
        const patrolCfg = G.resolveEnemyPatrol ? G.resolveEnemyPatrol(enemy, data) : { enabled: false, loop: true, point: null, roomId: null, floorId: enemy.floorId };
        const faction = G.resolveNpcFaction ? G.resolveNpcFaction(enemy) : (enemy.faction || 'hostile');
        const behavior = G.resolveNpcBehavior ? G.resolveNpcBehavior(enemy, data) : (enemy.behavior && typeof enemy.behavior === 'object' ? { mode: enemy.behavior.mode || 'idle' } : null);
        gl.playtest.npcs.set(enemy.id, {
          id: enemy.id,
          faction,
          behavior,
          runtimeBehaviorRaw: enemy.behavior && typeof enemy.behavior === 'object' ? { ...enemy.behavior } : null,
          behaviorMode: behavior ? behavior.mode : (patrolCfg.enabled ? 'patrol' : 'idle'),
          aiState: behavior ? (behavior.mode === 'follow' ? 'following' : 'idle') : (faction !== 'hostile' ? 'idle' : 'idle'),
          aiStateLabel: G.NPC_AI_STATE_LABELS ? G.NPC_AI_STATE_LABELS[behavior ? (behavior.mode === 'follow' ? 'following' : 'idle') : 'idle'] : '',
          routeIndex: 0,
          stayActive: null,
          stayStarted: false,
          stayElapsed: 0,
          paused: false,
          pausedMode: null,
          behaviorTime: 0,
          lagTime: 0,
          blockedTime: 0,
          blockReason: null,
          _blockedFired: false,
          repathTimer: 0,
          navRetryCooldown: 0,
          followActiveMove: false,
          followGoalPos: null,
          waitArrivedAtPoint: false,
          failedReason: null,
          waitReason: null,
          movingNow: false,
          externalMove: false,
          _deathHandled: false,
          arrivalLog: [],
          completedModes: [],
          completedEntries: [],
          behaviorCompletedCount: 0,
          lastCompletedMode: null,
          escortActive: behavior?.mode === 'escort',
          escortCompleted: false,
          name: enemy.name || enemy.id,
          roomId: enemy.roomId,
          surfaceId: enemy.surfaceId || null,
          floorId: enemy.floorId,
          tier: enemy.tier || 'normal',
          archetype: enemy.archetype || enemy.enemyType || (enemy.tier === 'boss' ? 'boss' : 'melee'),
          attackDamage: Number(enemy.attackDamage) > 0 ? Number(enemy.attackDamage) : (enemy.tier === 'boss' ? 22 : (enemy.tier === 'elite' ? 16 : 10)),
          attackRange: Number(enemy.attackRange) > 0 ? Number(enemy.attackRange) : (enemy.enemyType === 'ranged' ? 9.0 : (enemy.tier === 'boss' ? 3.2 : 2.1)),
          telegraphSec: Number(enemy.telegraphSec) > 0 ? Number(enemy.telegraphSec) : (enemy.tier === 'boss' ? 1.0 : 0.65),
          aoeRadius: Number(enemy.aoeRadius) > 0 ? Number(enemy.aoeRadius) : (enemy.tier === 'boss' ? 3.6 : 1.9),
          attackCd: 0,
          bossPhaseFired: false,
          x: enemy.center[0],
          z: enemy.center[1],
          y: elev,
          homePt: [enemy.center[0], enemy.center[1], elev, enemy.floorId],
          yaw: sight.yaw,
          hp: maxHp,
          maxHp,
          sightRange: sight.range,
          sightAngle: sight.angleDeg,
          showSightRange: sight.showSightRange,
          autoPatrol: patrolCfg.enabled,
          patrolLoop: patrolCfg.loop,
          patrolPoint: patrolCfg.point ? [...patrolCfg.point] : null,
          patrolFloorId: patrolCfg.floorId || enemy.floorId,
          alive: true,
          hidden: Boolean(enemy.initialHidden || (spawnTargets.has(enemy.id) && !enemy.behavior && enemy.faction === undefined)),
          alerted: false,
          speed,
          movePath: null,
          moveIdx: 0,
          patrol: false,
          patrolLeg: null,
          patrolTargetPt: null,
          goalPt: null,
          lastMoveError: null,
        });
      }

      // Auto-start patrol for visible enemies configured with autoPatrol + a patrol point/room
      for (const npc of gl.playtest.npcs.values()) {
        if (npc.behavior) continue;
        if (!npc.autoPatrol || !npc.patrolPoint || npc.hidden || !npc.alive) continue;
        const res = dispatchNpcMove(npc, npc.patrolPoint[0], npc.patrolPoint[1], npc.patrolFloorId || npc.floorId, { patrol: npc.patrolLoop !== false });
        if (!res?.ok) {
          npc.lastMoveError = res?.reason || 'patrol-init-failed';
        }
      }
    }

    function resetPlaytest(silent = false, { keepOverrides = false } = {}) {
      if (!keepOverrides) ctx.resetStates?.();
      initPlaytest(true);
      gl.player.clickPath = null;
      gl.player.clickTarget = null;
      if (!silent && isWalk() && state.data) enterWalkMode();
      hidePlaytestHud();
      if (state.mode === '3d' && gl.renderer) {
        gl.signature = '';
        sync();
      }
      if (!silent) ctx.toast?.('已重置试玩状态（所有门、机关、敌人与警戒均已还原）');
    }

    function segmentsIntersect2d(ax, az, bx, bz, cx, cz, dx, dz) {
      const cross = (px, pz, qx, qz, rx, rz) => (qx - px) * (rz - pz) - (qz - pz) * (rx - px);
      const d1 = cross(cx, cz, dx, dz, ax, az);
      const d2 = cross(cx, cz, dx, dz, bx, bz);
      const d3 = cross(ax, az, bx, bz, cx, cz);
      const d4 = cross(ax, az, bx, bz, dx, dz);
      return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
    }

    function nearestFloorId(footY) {
      const floors = state.data?.floors || [];
      let best = floors[0]?.id || '1F', bestD = Infinity;
      for (const f of floors) {
        const d = Math.abs((f.elevation || 0) - footY);
        if (d < bestD) { bestD = d; best = f.id; }
      }
      return best;
    }

    // Wall + closed-door + solid-cover occluded line-of-sight check on a floor.
    function hasLineOfSight(ax, az, bx, bz, floorId) {
      const cached = buildStairRamps();
      const elev = cached.elevationOf(floorId);
      const { segs } = collectWalkBlockers(elev, null, cached);
      for (const [p, q] of segs) {
        if (segmentsIntersect2d(ax, az, bx, bz, p[0], p[1], q[0], q[1])) return false;
      }
      return true;
    }

    function planAnchorFor(ent) {
      if (!ent) return null;
      if (ent._type === 'enemy') {
        const live = gl.playtest.npcs.get(ent.id);
        return live ? [live.x, live.z, live.y, live.floorId] : (ent.center ? [ent.center[0], ent.center[1], elevationOf(ent.floorId), ent.floorId] : null);
      }
      if (ent._type === 'door' && ent.points?.length >= 2) {
        return [(ent.points[0][0] + ent.points[1][0]) / 2, (ent.points[0][1] + ent.points[1][1]) / 2, elevationOf(ent.floorId), ent.floorId];
      }
      if (ent._type === 'object') {
        const rt = G.resolveRuntimeObject
          ? G.resolveRuntimeObject(state.data, ent, { overrides: ctx.overrides?.() || {}, liveCrates: gl.playtest.crates })
          : G.resolveObject(ent, ctx.overrides?.() || {});
        const pts = rt.points?.length ? rt.points : ent.points;
        if (!pts?.length) return null;
        const c = ctx.centerOf({ points: pts });
        const fid = rt.floorId ?? ent.floorId;
        const yVal = Number.isFinite(rt.baseY) ? rt.baseY : (elevationOf(fid) + (rt.baseHeight || 0));
        return [c[0], c[1], yVal, fid];
      }
      if (ent.points?.length) {
        const c = ctx.centerOf(ent);
        return [c[0], c[1], elevationOf(ent.floorId || ent.fromFloorId), ent.floorId || ent.fromFloorId];
      }
      return null;
    }

    function sourceContainsPlayer(src, px, pz, py, radiusOverride = 1.6) {
      if (!src) return false;
      if (src._type === 'terrain') {
        return window.WorkbenchTerrain.sampleAllLayersAt(state.data, px, pz)
          .some(hit => hit.surfaceId === src.id && Math.abs(hit.y - py) < 0.5);
      }
      if (src._type === 'room' && src.points?.length >= 3) {
        const elev = elevationOf(src.floorId);
        if (Math.abs(py - elev) > 2.2) return false;
        return ctx.pointInPoly([px, pz], src.points);
      }
      if (src._type === 'object') {
        const rt = G.resolveRuntimeObject
          ? G.resolveRuntimeObject(state.data, src, { overrides: ctx.overrides?.() || {}, liveCrates: gl.playtest.crates })
          : G.resolveObject(src, ctx.overrides?.() || {});
        if (rt.present === false) return false;
        const baseY = Number.isFinite(rt.baseY) ? rt.baseY : (elevationOf(rt.floorId ?? src.floorId) + (rt.baseHeight || 0));
        if (Math.abs(py - baseY) > 2.2) return false;
        const pts = rt.points?.length ? rt.points : src.points;
        if (pts?.length >= 3 && ctx.pointInPoly([px, pz], pts)) return true;
        if (pts?.length) {
          const c = ctx.centerOf({ points: pts });
          return Math.hypot(px - c[0], pz - c[1]) <= radiusOverride;
        }
      }
      return false;
    }

    function updateDynamicNpcVisual(npc) {
      const handle = gl.dyn.enemies.get(npc.id);
      if (!handle) return;
      if (gl.sunShadow && (handle.mesh.castShadow || handle.ring?.castShadow || handle.cone?.castShadow)) {
        gl.sunShadow.needsUpdate = true;
      }
      handle.mesh.visible = !npc.hidden;
      handle.mesh.position.set(npc.x, npc.y + (npc.alive ? handle.lift : 0.22), -npc.z);
      if (!npc.alive) {
        handle.mesh.scale.set(1.25, 0.28, 1.25);
        handle.mesh.material.transparent = true;
        handle.mesh.material.opacity = 0.28;
      } else {
        handle.mesh.scale.set(1, 1, 1);
        handle.mesh.material.transparent = false;
        handle.mesh.material.opacity = 1;
        const col = npc.alerted ? 0xe03b2d : color3d(handle.baseColor, '#b7524b');
        handle.mesh.material.color.set(col);
        handle.mesh.material.emissive.set(col);
        handle.mesh.material.emissiveIntensity = npc.alerted ? 0.45 : 0.2;
      }
      if (handle.ring) {
        handle.ring.visible = !npc.hidden && npc.alive;
        handle.ring.position.set(npc.x, npc.y + 0.05, -npc.z);
        handle.ring.material.color.set(npc.faction === 'friendly' ? 0x3fa796 : (npc.faction === 'neutral' ? 0x4f7fc8 : (npc.alerted ? 0xe03b2d : 0xd98a2b)));
      }
      if (handle.cone) {
        handle.cone.visible = Boolean(npc.showSightRange && !npc.hidden && npc.alive);
        handle.cone.position.set(npc.x, npc.y + 0.06, -npc.z);
        handle.cone.rotation.y = npc.yaw;
        handle.cone.material.color.set(npc.alerted ? 0xe03b2d : 0xe0a12b);
      }
    }

    function findRoomIdAt(x, z, floorId) {
      const rooms = state.data?.rooms || [];
      let nearId = null, nearDist = 0.22;
      for (const r of rooms) {
        if (floorId && r.floorId !== floorId) continue;
        if (!Array.isArray(r.points) || r.points.length < 3) continue;
        if (ctx.pointInPoly([x, z], r.points)) return r.id;
        for (let i = 0; i < r.points.length; i++) {
          const d = G.segmentDistance([x, z], r.points[i], r.points[(i + 1) % r.points.length]);
          if (d < nearDist) { nearDist = d; nearId = r.id; }
        }
      }
      return nearId;
    }

    function syncNpcLocation(npc, floorHint = null) {
      if (!npc) return;
      const nextFloor = floorHint && (state.data?.floors || []).some(f => f.id === floorHint)
        ? floorHint
        : nearestFloorId(npc.y);
      if (nextFloor) npc.floorId = nextFloor;
      const nextRoom = findRoomIdAt(npc.x, npc.z, npc.floorId);
      if (nextRoom) npc.roomId = nextRoom;
      const g = groundHeightAt(npc.x, npc.z, npc.y, null, { allowDrop: true });
      npc.groundSurfaceId = (g && g.surfaceId && g.surfaceId !== 'floor') ? g.surfaceId : (nextRoom ? null : (npc.groundSurfaceId || null));
    }

    function isNpcSegmentBlocked(ax, az, bx, bz, floorY, cached = null) {
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-4) return false;
      const c = cached || buildStairRamps();
      const { segs } = collectWalkBlockers(floorY, null, c);
      if (!segs.length) return false;
      for (const [p, q] of segs) {
        if (segmentsIntersect2d(ax, az, bx, bz, p[0], p[1], q[0], q[1])) return true;
        // Also prevent snapping onto a wall/closed-door/obstacle line (e.g. a waypoint sitting on a newly closed door)
        const dEnd = G.segmentDistance([bx, bz], p, q);
        if (dEnd < 0.06) {
          const dStart = G.segmentDistance([ax, az], p, q);
          if (dEnd <= dStart + 1e-4) return true;
        }
      }
      return false;
    }

    // Lightweight 2D grid A* bypass for a single same-floor segment blocked by interior obstacles (pillars/covers).
    // Strictly forbids crossing walls, closed doors, or solid blocking objects; returns null if genuinely sealed off.
    function findLocalNpcBypass(a, b, floorY, cached) {
      const { segs } = collectWalkBlockers(floorY, null, cached);
      const fRooms = (state.data?.rooms || []).filter(r => r.floorId === a.floorId && Array.isArray(r.points) && r.points.length >= 3);
      const cell = 0.5;
      const clearance = 0.24;
      const pad = 6;
      const minX = Math.floor((Math.min(a.x, b.x) - pad) / cell);
      const maxX = Math.ceil((Math.max(a.x, b.x) + pad) / cell);
      const minZ = Math.floor((Math.min(a.z, b.z) - pad) / cell);
      const maxZ = Math.ceil((Math.max(a.z, b.z) + pad) / cell);
      const keyOf = (ix, iz) => `${ix},${iz}`;
      const posOf = (ix, iz) => [ix * cell, iz * cell];

      const segBlocked = (x1, z1, x2, z2) => {
        for (const [p, q] of segs) {
          if (segmentsIntersect2d(x1, z1, x2, z2, p[0], p[1], q[0], q[1])) return true;
        }
        return false;
      };
      const pointClear = (px, pz) => {
        for (const [p, q] of segs) {
          if (G.segmentDistance([px, pz], p, q) < clearance) return false;
        }
        for (const r of fRooms) {
          if (ctx.pointInPoly([px, pz], r.points)) return true;
        }
        // Allow stepping through doorway threshold between touching rooms
        for (const r of fRooms) {
          for (let i = 0; i < r.points.length; i++) {
            if (G.segmentDistance([px, pz], r.points[i], r.points[(i + 1) % r.points.length]) <= 0.25) return true;
          }
        }
        return false;
      };

      const passCache = new Map();
      const isPassable = (ix, iz) => {
        if (ix < minX || ix > maxX || iz < minZ || iz > maxZ) return false;
        const k = keyOf(ix, iz);
        if (passCache.has(k)) return passCache.get(k);
        const [px, pz] = posOf(ix, iz);
        const ok = pointClear(px, pz);
        passCache.set(k, ok);
        return ok;
      };

      const sx = Math.round(a.x / cell), sz = Math.round(a.z / cell);
      const open = [];
      const gMap = new Map();
      const parent = new Map();
      const closed = new Set();

      // Seed initial reachable clear grid cells around start a
      for (let r = 0; r <= 2 && open.length === 0; r++) {
        for (let dx = -r; dx <= r; dx++) {
          for (let dz = -r; dz <= r; dz++) {
            const ix = sx + dx, iz = sz + dz;
            if (!isPassable(ix, iz)) continue;
            const [px, pz] = posOf(ix, iz);
            if (segBlocked(a.x, a.z, px, pz)) continue;
            const k = keyOf(ix, iz);
            const g = Math.hypot(px - a.x, pz - a.z);
            gMap.set(k, g);
            open.push({ ix, iz, k, f: g + Math.hypot(b.x - px, b.z - pz) });
          }
        }
      }
      if (!open.length) return null;

      const dirs = [[1,0,1],[-1,0,1],[0,1,1],[0,-1,1],[1,1,1.414],[1,-1,1.414],[-1,1,1.414],[-1,-1,1.414]];
      let goalNode = null;
      let expanded = 0;
      const MAX_EXPAND = 1600;

      while (open.length && expanded < MAX_EXPAND) {
        let bi = 0;
        for (let i = 1; i < open.length; i++) if (open[i].f < open[bi].f) bi = i;
        const cur = open.splice(bi, 1)[0];
        if (closed.has(cur.k)) continue;
        closed.add(cur.k);
        expanded += 1;

        const [cx, cz] = posOf(cur.ix, cur.iz);
        // If current grid node has a clean obstacle-free segment straight to goal b, finish!
        if (!isNpcSegmentBlocked(cx, cz, b.x, b.z, floorY, cached)) {
          goalNode = cur;
          break;
        }

        const curG = gMap.get(cur.k);
        for (const [dx, dz, cost] of dirs) {
          const nx = cur.ix + dx, nz = cur.iz + dz;
          const nk = keyOf(nx, nz);
          if (closed.has(nk) || !isPassable(nx, nz)) continue;
          const [px, pz] = posOf(nx, nz);
          if (segBlocked(cx, cz, px, pz)) continue;
          // Prevent diagonal corner clipping
          if (dx !== 0 && dz !== 0 && (!isPassable(cur.ix + dx, cur.iz) || !isPassable(cur.ix, cur.iz + dz))) continue;
          const ng = curG + cost * cell;
          if (ng < (gMap.get(nk) ?? Infinity)) {
            gMap.set(nk, ng);
            parent.set(nk, cur);
            open.push({ ix: nx, iz: nz, k: nk, f: ng + Math.hypot(b.x - px, b.z - pz) });
          }
        }
      }
      if (!goalNode) return null;

      // Reconstruct grid points + endpoints
      const raw = [b];
      let cur = goalNode;
      while (cur) {
        const [px, pz] = posOf(cur.ix, cur.iz);
        raw.push({ x: Number(px.toFixed(2)), z: Number(pz.toFixed(2)), y: a.y, floorId: a.floorId, via: 'bypass' });
        cur = parent.get(cur.k) || null;
      }
      raw.push(a);
      raw.reverse();

      // Greedy line-of-sight string-pulling to keep path smooth & minimal
      const smooth = [raw[0]];
      let i = 0;
      while (i < raw.length - 1) {
        let best = i + 1;
        for (let j = raw.length - 1; j > i + 1; j--) {
          if (!isNpcSegmentBlocked(raw[i].x, raw[i].z, raw[j].x, raw[j].z, floorY, cached)) {
            best = j;
            break;
          }
        }
        smooth.push(raw[best]);
        i = best;
      }
      return smooth;
    }

    function resolveAndValidateNpcPath(path, cached = null) {
      if (!Array.isArray(path) || path.length < 2) return { ok: false, reason: 'path-empty' };
      const c = cached || buildStairRamps();
      const out = [path[0]];
      for (let i = 0; i < path.length - 1; i++) {
        const a = path[i], b = path[i + 1];
        if (!a || !b) continue;
        const isStair = a.floorId !== b.floorId || a.via === 'stair' || b.via === 'stair' || a.via === 'stair-entry' || b.via === 'stair-exit';
        if (isStair) {
          out.push(b);
          continue;
        }
        const floorY = Number.isFinite(a.y) ? a.y : elevationOf(a.floorId);
        if (!isNpcSegmentBlocked(a.x, a.z, b.x, b.z, floorY, c)) {
          out.push(b);
          continue;
        }
        // Try local obstacle bypass around pillars/covers without ever piercing walls or closed doors
        const bypass = findLocalNpcBypass(a, b, floorY, c);
        if (!bypass || bypass.length < 2) {
          return { ok: false, reason: 'path-blocked', blockedIndex: i };
        }
        for (let k = 1; k < bypass.length; k++) out.push(bypass[k]);
      }
      return { ok: true, path: out };
    }

    function dispatchNpcMove(npc, destX, destZ, destFloorId, patrolOrOpts = false) {
      if (!npc || !npc.alive || npc.hidden) return { ok: false, reason: 'npc-inactive', message: '敌人不可用或已死亡' };
      const opts = (patrolOrOpts && typeof patrolOrOpts === 'object')
        ? patrolOrOpts
        : { patrol: Boolean(patrolOrOpts), preservePatrolEndpoints: false, patrolLeg: null };
      const patrol = Boolean(opts.patrol);
      const preservePatrolEndpoints = Boolean(opts.preservePatrolEndpoints);

      // Always resolve speed from authoritative enemy data
      const rawEnemy = (state.data?.enemies || []).find(e => e.id === npc.id);
      if (rawEnemy) {
        npc.speed = G.resolveEnemySpeed ? G.resolveEnemySpeed(rawEnemy) : (Number(rawEnemy.speed) > 0 ? Number(rawEnemy.speed) : 3.2);
      }

      const targetFloorId = destFloorId || npc.floorId;
      const elev = targetFloorId ? elevationOf(targetFloorId) : npc.y;
      const cached = buildStairRamps();
      const rawPath = G.findNavPath?.(
        state.data,
        { x: npc.x, z: npc.z, y: npc.y, floorId: npc.floorId },
        { x: destX, z: destZ, ...(targetFloorId ? { floorId: targetFloorId } : {}) },
        { overrides: ctx.overrides?.() || {}, forNpc: true },
      );

      // NEVER fall back to wall-piercing straight-line movement when pathfinding fails!
      if (!rawPath || rawPath.length < 2) {
        npc.movePath = null;
        npc.moveIdx = 0;
        npc.patrol = false;
        npc.patrolLeg = null;
        if (!preservePatrolEndpoints) {
          npc.patrolTargetPt = null;
          npc.goalPt = null;
        }
        npc.lastMoveError = 'nav-unreachable';
        const message = '目标不可达（路径被墙体、关闭的门或未连通楼层阻隔）';
        gl.playtest.log.push({ time: Date.now(), action: 'move_npc_failed', npcId: npc.id, reason: 'nav-unreachable', message });
        return { ok: false, reason: 'nav-unreachable', message };
      }

      const resolved = resolveAndValidateNpcPath(rawPath, cached);
      if (!resolved.ok || !resolved.path || resolved.path.length < 2) {
        npc.movePath = null;
        npc.moveIdx = 0;
        npc.patrol = false;
        npc.patrolLeg = null;
        if (!preservePatrolEndpoints) {
          npc.patrolTargetPt = null;
          npc.goalPt = null;
        }
        npc.lastMoveError = resolved.reason || 'path-blocked';
        const message = '路径被实墙、关闭的门或实心障碍物封死，禁止穿墙移动';
        gl.playtest.log.push({ time: Date.now(), action: 'move_npc_failed', npcId: npc.id, reason: npc.lastMoveError, message });
        return { ok: false, reason: npc.lastMoveError, message };
      }
      const path = resolved.path;

      npc.movePath = path;
      npc.moveIdx = 1;
      npc.lastMoveError = null;
      if (!preservePatrolEndpoints) {
        npc.patrol = patrol;
        npc.patrolTargetPt = [destX, destZ, elev, targetFloorId];
        npc.goalPt = [...npc.patrolTargetPt];
        npc.patrolLeg = patrol ? 'to_goal' : null;
      } else {
        npc.patrol = true;
        npc.patrolLeg = opts.patrolLeg || (npc.patrolLeg === 'to_goal' ? 'to_home' : 'to_goal');
      }

      const firstWp = path[1];
      if (firstWp && Math.hypot(firstWp.x - npc.x, firstWp.z - npc.z) > 0.05) {
        npc.yaw = Math.atan2(firstWp.z - npc.z, firstWp.x - npc.x);
      }
      return { ok: true, pathLength: path.length };
    }

    // Apply door/gate/object state override and immediately rebuild 3D scene if needed (editor ctx uses setObjectState,
    // standalone HTML ctx uses setOverride — this unifies both so collision AND 3D meshes update identically).
    function applyWorldOverride(id, nextState) {
      if (!id) return;
      const values = ctx.overrides?.();
      if (values && values[id]===nextState) return;
      if (values) values[id] = nextState;
      else ctx.setObjectState?.(id,nextState);
      worldDirty = true;
      request();
    }

    function executeRuleNow(rule, { revert = false } = {}) {
      const data = state.data;
      if (!data || !rule) return;
      const msgs = [];
      let isAlert = false;
      const overrides = ctx.overrides?.() || {};

      // 1. Door & stateful object targets
      for (const target of rule.to || []) {
        const door = (data.doors || []).find(d => d.id === target.id);
        if (door) {
          let nextState = target.state;
          if (revert) {
            nextState = door.initial || 'open';
          } else if (rule.triggerConfig?.toggle) {
            const cur = overrides[door.id] ?? door.initial ?? 'open';
            nextState = cur === 'closed' ? 'open' : 'closed';
          }
          applyWorldOverride(door.id, nextState);
          msgs.push(`${nextState === 'open' ? '🚪 打开' : '🔒 关闭'} ${door.name || door.id}`);
          continue;
        }
        const obj = (data.objects || []).find(o => o.id === target.id);
        if (obj && Array.isArray(obj.states) && obj.states.length) {
          let nextState = target.state;
          if (revert) {
            nextState = obj.initialState ?? obj.states[0].id;
          } else if (rule.triggerConfig?.toggle) {
            const cur = overrides[obj.id] ?? obj.initialState ?? obj.states[0].id;
            const curIdx = obj.states.findIndex(s => s.id === cur);
            nextState = obj.states[(curIdx + 1) % obj.states.length].id;
          }
          applyWorldOverride(obj.id, nextState);
          const stObj = obj.states.find(s => s.id === nextState);
          msgs.push(`⚡ ${obj.name || obj.id} → ${stObj?.name || nextState}`);
          settleFloatingCrates();
          recheckPlayerSupportAfterStateChange();
        }
      }

      // 2. Scripted event actions (not run on plate revert)
      if (!revert) {
        const origin=rule.triggerType==='npc_stay'?'@stay/'+rule.from[0]:rule.id;
        gl.playtest.actionOrigins?.add(origin);
        for (const act of rule.actions || []) {
          if(act.id)gl.playtest.actionIds?.add(act.id);
          if (act.type === 'move_npc') {
            const npc = gl.playtest.npcs.get(act.targetId);
            const room = act.toRoomId ? (data.rooms || []).find(r => r.id === act.toRoomId) : null;
            const dest = Array.isArray(act.toPoint) ? act.toPoint : (room ? ctx.centerOf(room) : null);
            if (npc && dest) {
              npc.hidden = false;
              let moveRes;
              if (npc.behavior && !act.patrol) {
                moveRes = startNpcBehaviorMode(npc, 'lead', { routePoints: [[dest[0], dest[1]]], routeId: null, toRoomId: null, toPoint: [dest[0], dest[1]], nextMode: 'idle' });
                if (moveRes?.ok) moveRes = { ok: true };
                else moveRes = { ok: false, message: '目标暂不可达（NPC 进入受阻等待重寻路）' };
              } else {
                moveRes = dispatchNpcMove(npc, dest[0], dest[1], room?.floorId || npc.floorId, { patrol: Boolean(act.patrol) });
              }
              updateDynamicNpcVisual(npc);
              if (moveRes?.ok) {
                msgs.push(`🏃 ${npc.name} 正在前往 ${room?.name || '目标点'}${act.patrol ? '（往返巡逻）' : ''}`);
              } else {
                isAlert = true;
                msgs.push(`⚠ ${npc.name} 无法前往 ${room?.name || '目标点'}：${moveRes?.message || '路径不可达'}`);
              }
            }
          } else if (act.type === 'alert_npc') {
            isAlert = true;
            const targets = [];
            if (act.targetId && gl.playtest.npcs.has(act.targetId)) {
              const t = gl.playtest.npcs.get(act.targetId);
              if (t.faction === 'hostile') targets.push(t);
            } else if (act.roomId) {
              for (const npc of gl.playtest.npcs.values()) {
                if (npc.roomId === act.roomId && npc.alive && !npc.hidden && npc.faction === 'hostile') targets.push(npc);
              }
            }
            const px = gl.cam.x, pz = -gl.cam.z;
            const pFloor = nearestFloorId(gl.walkState.footY);
            for (const npc of targets) {
              if (!npc.alive) continue;
              npc.hidden = false;
              npc.alerted = true;
              const moveRes = dispatchNpcMove(npc, px, pz, pFloor, { patrol: false });
              if (!moveRes?.ok && Math.hypot(px - npc.x, pz - npc.z) > 0.05) {
                npc.yaw = Math.atan2(pz - npc.z, px - npc.x);
              }
              updateDynamicNpcVisual(npc);
            }
            const roomName = act.roomId ? ((data.rooms || []).find(r => r.id === act.roomId)?.name || act.roomId) : '';
            msgs.push(`🚨 警报！${targets.length === 1 ? targets[0].name : (roomName || `${targets.length} 名守卫`)} 已进入警戒侦查`);
          } else if (act.type === 'spawn_npc') {
            const npc = gl.playtest.npcs.get(act.targetId);
            if (npc) {
              const restarting = !npc.alive || npc.aiState === 'failed';
              npc.hidden = false;
              npc.alive = true;
              npc.hp = npc.maxHp || npc.hp || 100;
              npc._deathHandled = false;
              npc.failedReason = null;
              // Old arrivals cannot complete the next attempt after a death.
              if (restarting) Object.assign(npc, { paused: false, pausedMode: null, stayActive: null,
                arrivalLog: [], lastArrivedAt: null, completedModes: [], completedEntries: [],
                behaviorCompletedCount: 0, lastCompletedMode: null, escortCompleted: false,
                movingNow: false, movePath: null, externalMove: false });
              if (npc.faction === 'hostile' && npc.tier !== undefined) isAlert = true;
              if (npc.behavior) {
                if (npc.behavior.mode !== 'idle') startNpcBehaviorMode(npc, npc.behavior.mode);
                else { setNpcAiState(npc, 'idle'); npc.movePath = null; }
              } else if (npc.autoPatrol && npc.patrolPoint) {
                dispatchNpcMove(npc, npc.patrolPoint[0], npc.patrolPoint[1], npc.patrolFloorId || npc.floorId, { patrol: npc.patrolLoop !== false });
              }
              if (restarting) clearNpcRelatedStoryFailures(npc.id);
              updateDynamicNpcVisual(npc);
              msgs.push(`${npc.faction === 'hostile' ? '⚔ 伏击现身' : '✨ NPC 登场'}：${npc.name}`);
            }
          } else if (act.type === 'teleport_player') {
            const room = act.toRoomId ? (data.rooms || []).find(r => r.id === act.toRoomId) : null;
            const dest = Array.isArray(act.toPoint) ? act.toPoint : (room ? ctx.centerOf(room) : null);
            if (dest) {
              stopAutoWalk();
              Object.assign(gl.player, { clickPath: null, clickTarget: null, dodgeTimer: 0, vx: 0, vz: 0 });
              Object.assign(gl.walkState, { ladder: null, climbing: null, vy: 0, airborne: false,
                grounded: true, coyoteTimer: 0, jumpBufferTimer: 0, jumpHeld: false,
                jumpCutApplied: false, doubleJumpUsed: false, physAccum: 0 });
              const targetElev = room ? elevationOf(room.floorId) : gl.walkState.footY;
              const grounded = groundHeightAt(dest[0], dest[1], targetElev);
              gl.walkState.footY = grounded.y;
              gl.walkState.activeStairId = grounded.stair ? grounded.stair.id : null;
              gl.cam.x = dest[0];
              gl.cam.z = -dest[1];
              gl.cam.y = grounded.y + walkEyeOffset();
              // Cutscene finish restores the camera from the player pose.
              syncPlayerFromCam();
              syncCamFromPlayer();
              msgs.push(`🌀 已传送至 ${room?.name || '目标点'}`);
            }
          } else if (act.type === 'play_dialogue') {
            playDialogue(act.dialogueId,origin);
          } else if (act.type === 'show_message') {
            msgs.push(`📢 ${act.text || rule.name}`);
          } else if (act.type === 'play_cutscene') {
            const cid = act.cutsceneId || act.targetId;
            if (cid) playCutscene(cid, { previewOnly: false });
          } else if (act.type === 'set_vfx') {
            if (gl.vfxRuntime && act.targetId) gl.vfxRuntime.setActive(act.targetId, act.active !== false);
          } else if (act.type === 'set_art_visible') {
            if (gl.artRuntime && act.targetId) gl.artRuntime.setVisible(act.targetId, act.visible !== false);
          } else if (act.type === 'complete_node') {
            const nid = act.nodeId || act.targetId;
            if (nid) {
              gl.story.completed.add(nid);
              gl.story.failed?.delete(nid);
              gl.story.unlocked?.add(nid);
              window.dispatchEvent(new CustomEvent('workbench:story-update', { detail: getStorySnapshot() }));
            }
          } else if (act.type === 'unlock_node') {
            const nid = act.nodeId || act.targetId;
            if (nid) {
              gl.story.activeNodeId = nid;
              gl.story.unlocked = gl.story.unlocked || new Set();
              gl.story.unlocked.add(nid);
              window.dispatchEvent(new CustomEvent('workbench:story-update', { detail: getStorySnapshot() }));
            }
          } else if (act.type === 'spawn_wave') {
            isAlert = true;
            let spawnedCount = 0;
            for (const eid of act.enemyIds || []) {
              const npc = gl.playtest.npcs.get(eid);
              // Enemy waves NEVER spawn or alert friendly/neutral NPCs (they use spawn_npc / set_npc_behavior).
              if (npc && npc.faction === 'hostile') {
                npc.hidden = false;
                npc.alive = true;
                npc.hp = npc.maxHp || npc.hp || 100;
                npc._deathHandled = false;
                npc.alerted = true;
                updateDynamicNpcVisual(npc);
                spawnedCount += 1;
              }
            }
            msgs.push(spawnedCount ? `⚔ 新波次增援已刷新（${spawnedCount} 名敌人）！` : '⚠ 波次列表中没有敌对敌人（友方/中立 NPC 不计入波次）');
          } else if (act.type === 'damage_area') {
            if (gl.vfxRuntime && Array.isArray(act.at)) {
              const [ax, az, ay = gl.walkState.footY] = act.at;
              const hazR = Number(act.radius) || 3.0, hazDmg = Number(act.damage) || 18;
              gl.vfxRuntime.spawnTelegraph({
                x: ax, z: az, y: ay, radius: hazR, duration: Number(act.telegraphSec) || 0.9,
                onImpact: () => {
                  applyDamageToPlayerIfInRange(ax, az, hazR, hazDmg);
                  if (act.hurtNpc !== false) damageNonHostileNpcsInRadius(ax, az, ay, hazR, hazDmg, 'hazard');
                },
              });
            }
          } else if (act.type === 'set_camera_mode') {
            if (act.mode === 'first_person' || act.mode === 'isometric_arpg') setPlayCamMode(act.mode);
          } else if (act.type === 'set_door') {
            const overrides = ctx.overrides?.() || {};
            const d = (data.doors || []).find(item => item.id === act.targetId);
            if (d) {
              const cur = overrides[d.id] ?? d.initial ?? 'open';
              const nextSt = act.state === 'toggle' ? (cur === 'open' ? 'closed' : 'open') : (act.state || 'open');
              applyWorldOverride(d.id, nextSt);
              if (nextSt === 'open') msgs.push(`🚪 打开 ${d.name || d.id}`);
            }
          } else if (act.type === 'set_object_state') {
            if (act.targetId && act.state) {
              const obj = (data.objects || []).find(o => o.id === act.targetId);
              let nextSt = act.state;
              if (obj && Array.isArray(obj.states) && obj.states.length) {
                const cur = overrides[obj.id] ?? obj.initialState ?? obj.states[0].id;
                if (act.state === 'toggle' || act.toggle === true) {
                  const curIdx = obj.states.findIndex(st => st.id === cur);
                  nextSt = obj.states[(Math.max(0, curIdx) + 1) % obj.states.length].id;
                }
              }
              applyWorldOverride(act.targetId, nextSt);
              settleFloatingCrates();
              recheckPlayerSupportAfterStateChange();
              msgs.push(`⚡ ${obj?.name || act.targetId} → ${nextSt}`);
            }
          } else if (act.type === 'set_npc_behavior' || act.type === 'start_npc_behavior' || act.type === 'pause_npc_behavior' || act.type === 'resume_npc_behavior') {
            const op = act.type === 'pause_npc_behavior' ? 'pause' : act.type === 'resume_npc_behavior' ? 'resume' : act.type === 'start_npc_behavior' ? 'start' : 'set';
            const ctl = controlNpcBehavior(act, op);
            if (ctl.message) msgs.push(ctl.message);
            if (!ctl.ok) isAlert = true;
          } else if (act.type === 'damage_npc') {
            const npc = gl.playtest.npcs.get(act.targetId);
            if (npc) {
              const dmg = Number(act.damage) > 0 ? Number(act.damage) : 25;
              damageNpcEntity(npc, dmg, 'damage_npc');
              msgs.push(`💥 ${npc.name} 受到 ${dmg} 点伤害（HP ${Math.round(npc.hp)}/${npc.maxHp}）`);
            }
          }
        }
      }

      gl.playtest.log.push({ time: Date.now(), ruleId: rule.id, triggerType: rule.triggerType, revert, summary: msgs.join(' · ') });
      if (gl.playtest.log.length > 40) gl.playtest.log.shift();
      if (msgs.length) showPlaytestBanner(msgs.join(' · '), isAlert);
      request();
    }

    function scheduleOrFireRule(rule) {
      if (!rule) return;
      const delaySec = Number(rule.triggerConfig?.delaySec) || 0;
      if (delaySec > 0) {
        if (gl.playtest.pendingDelays.some(d => d.rule.id === rule.id)) return;
        gl.playtest.pendingDelays.push({ rule, remaining: delaySec });
        showPlaytestBanner(`⏱ ${rule.name} 将在 ${delaySec.toFixed(1)}s 后触发…`, false);
        return;
      }
      executeRuleNow(rule, { revert: false });
    }

    function ruleSourcesReady(rule, activated) {
      return rule.require === 'any'
        ? rule.from.some(id => activated.has(id))
        : rule.from.every(id => activated.has(id));
    }

    function checkRuleConditionAndFire(rule) {
      if (!rule.triggerConfig?.repeatable && gl.playtest.firedRules.has(rule.id)) return false;
      if (rule.triggerConfig?.repeatable && gl.playtest.pendingDelays.some(d => d.rule.id === rule.id)) return false;
      if (!ruleSourcesReady(rule, gl.playtest.activated)) return false;
      gl.playtest.firedRules.add(rule.id);
      scheduleOrFireRule(rule);
      return true;
    }

    // Prompt selection and F dispatch share the same story gate. Repeatability
    // only affects firing inside an eligible step, never prerequisite checks.
    function availableNpcRules(rules, npcId, pastStep = null) {
      const linked = rules.filter(r => r.triggerType === 'interact' && r.from.includes(npcId));
      if (!linked.length) return linked;
      const story = gl.story;
      const nodes = state.data.storyNodes || [];
      const open = n => !story.completed.has(n.id) && !story.failed.has(n.id)
        && (n.prereqs || []).every(id => story.completed.has(id));
      const owners = nodes.filter(n => (n.linearLock || n.prereqs?.length) && n.branch !== 'side'
        && (!n.guideTargetId || n.guideTargetId === npcId)
        && n.objectives?.some(o => o.type === 'complete_dialogue'));
      if (!owners.length) return linked;
      const active = pastStep || nodes.find(n => n.id === story.activeNodeId && n.branch !== 'side' && open(n));
      const current = active || nodes.reduce((best, n) =>
        n.branch !== 'side' && open(n) && (!best || (n.step || 0) < (best.step || 0)) ? n : best, null);
      // When projecting a past interaction, use that step's dialogue only.
      // Live parallel tasks can be open even when the HUD tracks a different one.
      const eligible = n => (pastStep || n.linearLock) ? n === current : open(n);
      return linked.filter(rule => rule.actions.every(action => {
        if (action.type !== 'play_dialogue') return true;
        const matches = n => n.objectives.some(o => o.type === 'complete_dialogue' && o.dialogueId === action.dialogueId);
        return !owners.some(matches) || owners.some(n => matches(n) && eligible(n));
      }));
    }

    function findBestWalkInteraction(at=null) {
      const data = state.data;
      if (!data) return null;
      const px = at?.x ?? gl.cam.x, pz = at?.z ?? -gl.cam.z, py = at?.y ?? gl.walkState.footY;
      const interactR = Math.max(2.4, Number(data.meta?.player?.interactionRange) || 2.0);
      const killR = 3.2;
      const rules = G.collectTriggerRules ? G.collectTriggerRules(data) : [];
      const interactSourceIds = new Set();
      for (const r of rules) {
        if (r.triggerType === 'interact') r.from.forEach(id => interactSourceIds.add(id));
      }
      let best = null;
      const task = currentMainTask();
      const focus = task && (gl.story.failed.has(task.id) ? task.retryTargetId : task.guideTargetId);
      const consider = cand => {
        // Keep the original switch / conversation / combat priority except
        // for an in-range quest interaction. Never prefer a simulated kill.
        const preferred = c => c.kind !== 'kill' && c.entityId === focus;
        if (!best || (preferred(cand) && !preferred(best)) ||
            (!preferred(best) && cand.kind === best.kind && cand.dist < best.dist)) best = cand;
      };

      // 1. Interactive switches / objects referenced by interact rules OR stateful objects (like push crates)
      for (const obj of data.objects || []) {
        const isRuleSrc = interactSourceIds.has(obj.id);
        const isStatefulProp = Array.isArray(obj.states) && obj.states.length >= 2 && !['gate'].includes(obj.kind);
        const isSwitchKind = obj.kind === 'interaction' || obj.kind === 'power-source';
        if (!isRuleSrc && !isStatefulProp && !isSwitchKind) continue;
        const rt = G.resolveRuntimeObject
          ? G.resolveRuntimeObject(data, obj, { overrides: ctx.overrides?.() || {}, liveCrates: gl.playtest.crates })
          : G.resolveObject(obj, ctx.overrides?.() || {});
        if (!rt.present || rt.interactable === false) continue;
        const pts = rt.points?.length ? rt.points : obj.points;
        if (!pts?.length) continue;
        const c = ctx.centerOf({ points: pts });
        const baseY = Number.isFinite(rt.baseY) ? rt.baseY : (elevationOf(rt.floorId ?? obj.floorId) + (rt.baseHeight || 0));
        if (Math.abs(py - baseY) > 2.2) continue;
        const d = Math.hypot(px - c[0], pz - c[1]);
        if (d <= interactR) {
          const linkedRules = rules.filter(r => r.triggerType === 'interact' && r.from.includes(obj.id));
          const alreadyDone = linkedRules.length > 0 && linkedRules.every(r => !r.triggerConfig?.repeatable && gl.playtest.firedRules.has(r.id));
          if (alreadyDone && !isStatefulProp) continue;
          consider({
            kind: 'interact',
            entityId: obj.id,
            dist: d,
            keycap: 'F',
            label: `交互 · ${obj.name || obj.id}${linkedRules.length ? `（${linkedRules[0].name}）` : ''}`,
          });
        }
      }

      // 2a. NPCs bound to interact rules -> [F] 对话/交互 (works for friendly guides, villagers, neutral NPCs & enemies)
      const interactNpcIds = new Set();
      for (const r of rules) if (r.triggerType === 'interact') r.from.forEach(fid => interactNpcIds.add(fid));
      for (const npc of gl.playtest.npcs.values()) {
        if (!npc.alive || npc.hidden || Math.abs(py - npc.y) > 2.2) continue;
        if (!interactNpcIds.has(npc.id)) continue;
        const d = Math.hypot(px - npc.x, pz - npc.z);
        if (d > interactR) continue;
        const linked = availableNpcRules(rules, npc.id);
        if (!linked.length) continue;
        const alreadyDone = linked.length > 0 && linked.every(r => !r.triggerConfig?.repeatable && gl.playtest.firedRules.has(r.id));
        if (!alreadyDone) {
          consider({
            kind: 'interact_npc',
            entityId: npc.id,
            dist: Math.max(0.05, d - 0.25),
            keycap: 'F',
            label: `对话/交互 · ${npc.name}`,
          });
        }
      }

      // 2b. Only hostile enemies offer [F] 模拟击杀 (friendly/neutral NPCs are never accidental kill targets)
      for (const npc of gl.playtest.npcs.values()) {
        if (!npc.alive || npc.hidden || npc.faction !== 'hostile' || interactNpcIds.has(npc.id)) continue;
        if (Math.abs(py - npc.y) > 2.2) continue;
        const d = Math.hypot(px - npc.x, pz - npc.z);
        if (d <= killR) {
          consider({
            kind: 'kill',
            entityId: npc.id,
            dist: d + 0.35, // Slight priority to nearby switches if overlapping
            keycap: 'F',
            label: `模拟击杀 · ${npc.name}（HP ${npc.hp}）`,
          });
        }
      }
      return best;
    }

    function fireAreaClear(npc, rules) {
      let fired = false;
      for (const area of new Set([npc.roomId, npc.surfaceId].filter(Boolean))) {
        if ([...gl.playtest.npcs.values()].some(n => n.faction !== 'neutral' && n.faction !== 'friendly' && n.alive && !n.hidden && (n.roomId === area || n.surfaceId === area))) continue;
        gl.playtest.activated.add(area);
        for (const rule of rules) {
          if (rule.triggerType === 'clear_room' && rule.from.includes(area)) {
            fired = checkRuleConditionAndFire(rule) || fired;
          }
        }
      }
      return fired;
    }

    function tryWalkInteract() {
      if (!state.data || !isWalk()) return false;
      initPlaytest(false);
      if (gl.playtest.activeDialogue?.advanceMode==='interact') return advanceDialogue();
      const cand = findBestWalkInteraction();
      if (!cand) {
        if (gl.walkState.ladder || findBestLadderCandidate()) {
          const lr = tryWalkLadder();
          return Boolean(lr?.ok);
        }
        ctx.toast?.('附近没有可交互机关、梯子或敌人（走近开关/梯子/敌人按 F 或 E）');
        return false;
      }
      const data = state.data;
      const rules = G.collectTriggerRules ? G.collectTriggerRules(data) : [];

      const recordHit = rule => gl.playtest.interactionHistory.push({
        sourceId:cand.entityId, kind:cand.kind, ruleId:rule.id
      });
      if (cand.kind === 'interact_npc') {
        const npc = gl.playtest.npcs.get(cand.entityId);
        const linked = availableNpcRules(rules, cand.entityId);
        if (npc && linked.length) {
          gl.playtest.activated.add(cand.entityId);
          let fired = 0;
          for (const rule of linked) {
            if (checkRuleConditionAndFire(rule)) {
              recordHit(rule);
              fired += 1;
            }
          }
          showPlaytestBanner(fired ? `💬 与 ${npc.name} 交互` : `💬 ${npc.name}（等待其他联动条件）`, false);
        }
        stepPlaytest(0);
        return true;
      }

      if (cand.kind === 'interact') {
        const obj = (data.objects || []).find(o => o.id === cand.entityId);
        const linked = rules.filter(r => r.triggerType === 'interact' && r.from.includes(cand.entityId));
        if (linked.length) {
          gl.playtest.activated.add(cand.entityId);
          let fired = 0;
          for (const rule of linked) {
            if (checkRuleConditionAndFire(rule)) {
              recordHit(rule);
              fired += 1;
            }
          }
          if (!fired) {
            showPlaytestBanner(`⚡ 已激活「${obj?.name || cand.entityId}」（等待其他联动条件满足）`, false);
          }
        } else if (obj && Array.isArray(obj.states) && obj.states.length >= 2) {
          const cur = (ctx.overrides?.() || {})[obj.id] ?? obj.initialState ?? obj.states[0].id;
          const idx = obj.states.findIndex(s => s.id === cur);
          const next = obj.states[(idx + 1) % obj.states.length];
          applyWorldOverride(obj.id, next.id);
          settleFloatingCrates();
          recheckPlayerSupportAfterStateChange();
          showPlaytestBanner(`⚡ 推动/切换 ${obj.name || obj.id} → ${next.name || next.id}`, false);
        } else {
          gl.playtest.activated.add(cand.entityId);
          showPlaytestBanner(`⚡ 已交互：${obj?.name || cand.entityId}`, false);
        }
        recomputePressurePlateTargets(rules);
        stepPlaytest(0);
        return true;
      }

      if (cand.kind === 'kill') {
        const npc = gl.playtest.npcs.get(cand.entityId);
        if (!npc || !npc.alive) return false;
        syncNpcLocation(npc, npc.floorId);
        npc.hp = 0;
        npc.alive = false;
        npc.alerted = false;
        npc.movePath = null;
        npc.moveIdx = 0;
        npc.patrol = false;
        npc.patrolLeg = null;
        gl.playtest.activated.add(npc.id);
        updateDynamicNpcVisual(npc);
        let firedAny = false;
        for (const rule of rules) {
          if (rule.triggerType === 'kill' && rule.from.includes(npc.id)) {
            if (checkRuleConditionAndFire(rule)) firedAny = true;
          }
        }
        if (!fireAreaClear(npc, rules) && !firedAny) showPlaytestBanner(`⚔ 已击败 ${npc.name}`, false);
        stepPlaytest(0);
        request();
        return true;
      }
      return false;
    }

    // === v1.5.0 Movable Crate Carry/Drop, Configurable Climbing & Fixed-Timestep Jumping ===
    function updateCarriedCratePosition(cached = null) {
      if (!gl.playtest.carriedCrateId) return;
      const cr = gl.playtest.crates.get(gl.playtest.carriedCrateId);
      if (!cr || !cr.carried) return;
      const pm = activePlayerMetrics();
      const fwdX = -Math.cos(gl.cam.yaw), fwdZ = Math.sin(gl.cam.yaw); // plan +X, +Z
      const wantDist = pm.radius + Math.max(cr.width, cr.depth) * 0.55 + 0.35;
      const px = gl.cam.x, pz = -gl.cam.z;
      const c = cached || buildStairRamps();
      const { segs } = collectWalkBlockers(gl.walkState.footY, null, c, { ignoreCrateId: cr.id });
      // Ray-clamp hold distance so carried crate NEVER clips through walls or closed doors!
      let safeDist = wantDist;
      for (let d = wantDist; d >= pm.radius + 0.25; d -= 0.12) {
        const tx = px + fwdX * d, tz = pz + fwdZ * d;
        const blocked = segs.some(([a, b]) => segmentsIntersect2d(px, pz, tx, tz, a[0], a[1], b[0], b[1]) || G.segmentDistance([tx, tz], a, b) < Math.min(cr.width, cr.depth) * 0.48);
        if (!blocked) { safeDist = d; break; }
        safeDist = Math.max(pm.radius + 0.25, d - 0.12);
      }
      cr.x = Number((px + fwdX * safeDist).toFixed(4));
      cr.z = Number((pz + fwdZ * safeDist).toFixed(4));
      cr.baseY = Number((gl.walkState.footY + Math.min(0.85, pm.height * 0.42)).toFixed(4));
      cr.floorId = nearestFloorId(cr.baseY);
      updateDynamicCrateVisual(cr);
    }

    function findNearestGrabbableCrate() {
      const pm = activePlayerMetrics();
      const reach = Math.max(2.2, pm.interactionRange + 0.35);
      const px = gl.cam.x, pz = -gl.cam.z, py = gl.walkState.footY;
      let best = null;
      for (const cr of gl.playtest.crates.values()) {
        if (cr.carried) continue;
        const caps = getLiveObjectCaps(cr.id);
        if (!caps || !caps.present || !caps.rt.center) continue;
        if (Math.abs(caps.rt.baseY - py) > 1.6) continue;
        const d = Math.hypot(px - caps.rt.center[0], pz - caps.rt.center[1]);
        if (d <= reach && (!best || d < best.dist)) best = { crate: cr, caps, dist: d };
      }
      return best;
    }

    function tryWalkCrateAction(opts = {}) {
      if (!state.data || !isWalk()) return { ok: false, reason: 'not-walk' };
      initPlaytest(false);
      const cached = buildStairRamps();
      const pm = activePlayerMetrics();

      // Drop carried crate
      if (gl.playtest.carriedCrateId) {
        const cr = gl.playtest.crates.get(gl.playtest.carriedCrateId);
        if (!cr) { gl.playtest.carriedCrateId = null; return { ok: false, reason: 'missing-crate' }; }
        const fwdX = -Math.cos(gl.cam.yaw), fwdZ = Math.sin(gl.cam.yaw);
        const px = gl.cam.x, pz = -gl.cam.z;
        const baseDropDist = pm.radius + Math.max(cr.width, cr.depth) * 0.55 + 0.35;
        const candidateDists = opts.overridePos ? [0] : [baseDropDist, baseDropDist + 0.25, baseDropDist - 0.15];
        for (const dist of candidateDists) {
          const tx = opts.overridePos ? opts.overridePos[0] : (px + fwdX * dist);
          const tz = opts.overridePos ? opts.overridePos[1] : (pz + fwdZ * dist);
          // Prevent placing across a wall between player and drop point
          const { segs } = collectWalkBlockers(gl.walkState.footY, null, cached, { ignoreCrateId: cr.id });
          const wallBetween = !opts.overridePos && segs.some(([a, b]) => segmentsIntersect2d(px, pz, tx, tz, a[0], a[1], b[0], b[1]));
          if (wallBetween) continue;
          const tryBaseY = opts.overridePos && Number.isFinite(opts.overridePos[2]) ? opts.overridePos[2] : (gl.walkState.footY + (opts.stackOnCrate ? 1.2 : 0.45));
          const check = canPlaceCrateAt(cr, tx, tz, tryBaseY, cached, { checkPlayerOverlap: !opts.overridePos });
          if (check && check.ok) {
            cr.carried = false;
            cr.x = Number(tx.toFixed(4));
            cr.z = Number(tz.toFixed(4));
            cr.baseY = Number(check.supportY.toFixed(4));
            cr.floorId = nearestFloorId(cr.baseY);
            gl.playtest.carriedCrateId = null;
            updateDynamicCrateVisual(cr);
            gl.playtest.log.push({ time: Date.now(), action: 'drop_crate', crateId: cr.id, x: cr.x, z: cr.z, baseY: cr.baseY });
            if (!opts.silent) showPlaytestBanner(`📦 已放下 ${cr.name}（支撑高度 ${cr.baseY.toFixed(2)}m）`, false);
            stepPlaytest(0);
            updateWalkHud();
            request();
            return { ok: true, action: 'dropped', crateId: cr.id, pos: [cr.x, cr.z, cr.baseY] };
          }
        }
        if (!opts.silent) showPlaytestBanner('❌ 前方被墙体、关闭的门或其他实体阻挡，无法放下箱子', true);
        return { ok: false, reason: 'drop-blocked' };
      }

      // Pick up nearest crate
      const near = findNearestGrabbableCrate();
      if (!near) {
        if (!opts.silent) ctx.toast?.('附近没有可搬运的箱子（走近箱子按 G）');
        return { ok: false, reason: 'no-crate-nearby' };
      }
      const cr = near.crate;
      const crCaps = near.caps || getLiveObjectCaps(cr.id);
      if (!crCaps || !crCaps.present || !crCaps.canCarry) {
        if (!opts.silent) showPlaytestBanner(`🏋 ${cr.name}（${cr.weight}kg）不可搬运${crCaps?.canPush ? '，仅可用 WASD 推动' : ''}`, true);
        return { ok: false, reason: 'not-carryable', crateId: cr.id };
      }
      // Cannot pick up a crate while standing ON TOP of it!
      if (gl.walkState.footY >= crCaps.rt.topY - 0.15 &&
          Math.abs(gl.cam.x - crCaps.rt.center[0]) < crCaps.halfW + pm.radius * 0.5 &&
          Math.abs(-gl.cam.z - crCaps.rt.center[1]) < crCaps.halfD + pm.radius * 0.5) {
        if (!opts.silent) showPlaytestBanner('❌ 请先从箱子上下来再搬运它', true);
        return { ok: false, reason: 'standing-on-crate' };
      }
      cr.carried = true;
      gl.playtest.carriedCrateId = cr.id;
      settleFloatingCrates(cached);
      updateCarriedCratePosition(cached);
      gl.playtest.log.push({ time: Date.now(), action: 'pickup_crate', crateId: cr.id });
      if (!opts.silent) showPlaytestBanner(`📦 已搬起 ${cr.name}（按 G 放下，移速 ×${cr.cfg.carrySpeedMultiplier}）`, false);
      stepPlaytest(0);
      updateWalkHud();
      request();
      return { ok: true, action: 'picked_up', crateId: cr.id };
    }

    function findBestClimbCandidate() {
      const data = state.data;
      if (!data) return null;
      const pm = activePlayerMetrics();
      if (!pm.climb.enabled) return { ok: false, reasons: ['climb-disabled'] };
      const px = gl.cam.x, pz = -gl.cam.z, py = gl.walkState.footY;
      const overrides = ctx.overrides?.() || {};
      const playerState = { x: px, z: pz, footY: py };
      let bestOk = null;
      let bestRejected = null;

      const consider = (obj, evalRes, label) => {
        if (evalRes.ok) {
          if (!bestOk || evalRes.horizontalDistM < bestOk.eval.horizontalDistM) {
            bestOk = { obj, eval: evalRes, label };
          }
        } else if (evalRes.horizontalDistM <= pm.climb.detectDistance + 0.55) {
          if (!bestRejected || evalRes.horizontalDistM < bestRejected.eval.horizontalDistM) {
            bestRejected = { obj, eval: evalRes, label };
          }
        }
      };

      // 1) Live movable crates (using UNIFIED multi-capability composition: states[]/overrides + liveCrates!)
      for (const cr of gl.playtest.crates.values()) {
        if (cr.carried) continue;
        const srcObj = (data.objects || []).find(o => o.id === cr.id);
        if (!srcObj) continue;
        const ev = G.evaluateClimbCandidate(data, playerState, srcObj, {
          pm,
          overrides,
          liveCrates: gl.playtest.crates,
        });
        consider(srcObj, ev, cr.name);
      }
      // 2) Static & stateful objects / platforms (ALWAYS evaluated from active runtime state)
      const reach = pm.climb.detectDistance + pm.radius + .551;
      for (const { obj, rt } of buildStairRamps().staticObjects) {
        if (['floor-finish', 'floor-inlay', 'combat-space', 'trigger-zone', 'pressure-plate', 'roof', 'loot', 'interaction', 'extract'].includes(obj.kind)) continue;
        const { box } = rt;
        if (!box || px < box.minX - reach || px > box.maxX + reach || pz < box.minZ - reach || pz > box.maxZ + reach) continue;
        const ev = G.evaluateClimbCandidate(data, playerState, obj, {
          pm,
          overrides,
          liveCrates: gl.playtest.crates,
        });
        consider(obj, ev, obj.name || obj.id);
      }
      return bestOk || bestRejected;
    }

    // === Vertical Ladder Interactive Climbing Controller ===
    function findBestLadderCandidate() {
      if (!state.data || !isWalk()) return null;
      const px = gl.cam.x, pz = -gl.cam.z, py = gl.walkState.footY;
      let best = null;
      for (const lad of buildStairRamps().ladders) {
        if (!lad.climbable) continue;
        const dBot = Math.min(
          Math.hypot(px - lad.climbPos[0], pz - lad.climbPos[1]),
          Math.hypot(px - lad.bottomExit[0], pz - lad.bottomExit[1]),
        );
        if (dBot <= 1.65 && Math.abs(py - lad.bottomY) <= 1.25) {
          if (!best || dBot < best.dist) best = { lad, dir: 1, mode: 'up', dist: dBot };
        }
        const dTop = Math.min(
          Math.hypot(px - lad.climbPos[0], pz - lad.climbPos[1]),
          Math.hypot(px - lad.topExit[0], pz - lad.topExit[1]),
        );
        if (dTop <= 1.65 && Math.abs(py - lad.topY) <= 1.25) {
          if (!best || dTop < best.dist) best = { lad, dir: -1, mode: 'down', dist: dTop };
        }
      }
      return best;
    }

    function dismountLadder(opts = {}) {
      const lad = gl.walkState.ladder;
      if (!lad) return { ok: false, reason: 'not-on-ladder' };
      const atTop = opts.at === 'top' || (!opts.at && gl.walkState.footY >= lad.topY - 0.65);
      const atBot = opts.at === 'bottom' || (!opts.at && gl.walkState.footY <= lad.bottomY + 0.65);
      const pm = activePlayerMetrics();
      if (atTop) {
        gl.cam.x = lad.topExit[0];
        gl.cam.z = -lad.topExit[1];
        gl.walkState.footY = lad.topY;
        gl.walkState.grounded = true;
        gl.walkState.airborne = false;
        gl.walkState.vy = 0;
      } else if (atBot) {
        gl.cam.x = lad.bottomExit[0];
        gl.cam.z = -lad.bottomExit[1];
        gl.walkState.footY = lad.bottomY;
        gl.walkState.grounded = true;
        gl.walkState.airborne = false;
        gl.walkState.vy = 0;
      } else {
        gl.cam.x = lad.bottomExit[0];
        gl.cam.z = -lad.bottomExit[1];
        if (pm.jump.enabled) {
          gl.walkState.grounded = false;
          gl.walkState.airborne = true;
          gl.walkState.vy = 0;
        } else {
          gl.walkState.footY = lad.bottomY;
          gl.walkState.grounded = true;
          gl.walkState.airborne = false;
          gl.walkState.vy = 0;
        }
      }
      gl.cam.y = gl.walkState.footY + walkEyeOffset();
      gl.pivot = [gl.cam.x, gl.walkState.footY + 1.0, gl.cam.z];
      gl.walkState.ladder = null;
      gl.walkState.activeStairId = null;
      updateWalkHud();
      request();
      return { ok: true, exitedAt: atTop ? 'top' : (atBot ? 'bottom' : 'mid') };
    }

    function tryWalkLadder(opts = {}) {
      if (!state.data || !isWalk()) return { ok: false, reason: 'not-walk' };
      initPlaytest(false);
      if (gl.walkState.ladder) {
        const res = dismountLadder();
        if (!opts.silent) showPlaytestBanner('🪜 已脱离梯子', false);
        return res;
      }
      if (gl.walkState.climbing) return { ok: false, reason: 'already-climbing' };
      if (gl.playtest.carriedCrateId) {
        if (!opts.silent) showPlaytestBanner('❌ 搬运箱子时无法爬梯子（先按 G 放下）', true);
        return { ok: false, reason: 'carrying-crate' };
      }
      const cand = findBestLadderCandidate();
      if (!cand) return { ok: false, reason: 'no-ladder' };
      const { lad, dir, mode } = cand;
      stopAutoWalk();
      const startY = dir > 0
        ? Math.max(lad.bottomY, Math.min(lad.topY - 0.1, gl.walkState.footY))
        : Math.min(lad.topY, Math.max(lad.bottomY + 0.1, gl.walkState.footY));
      gl.walkState.ladder = {
        id: lad.id,
        name: lad.name,
        climbX: lad.climbPos[0],
        climbZ: lad.climbPos[1],
        bottomY: lad.bottomY,
        topY: lad.topY,
        bottomExit: lad.bottomExit,
        topExit: lad.topExit,
        lowFloorId: lad.lowFloorId,
        upperFloorId: lad.upperFloorId,
        faceYaw: lad.faceYaw,
        speed: lad.climbSpeed,
        autoDir: opts.manual ? 0 : dir,
        manualControl: Boolean(opts.manual),
      };
      gl.cam.x = lad.climbPos[0];
      gl.cam.z = -lad.climbPos[1];
      gl.cam.yaw = lad.faceYaw;
      gl.walkState.footY = startY;
      gl.cam.y = startY + walkEyeOffset();
      gl.pivot = [gl.cam.x, startY + 1.0, gl.cam.z];
      gl.walkState.vy = 0;
      gl.walkState.grounded = false;
      gl.walkState.airborne = false;
      gl.walkState.activeStairId = null;
      gl.playtest.log.push({ time: Date.now(), action: 'ladder_mount', targetId: lad.id, dir: mode });
      if (!opts.silent) {
        showPlaytestBanner(`🪜 ${dir > 0 ? '向上攀爬' : '沿梯向下'} · ${esc(lad.name)}（W/S 手动上下 · Space/E 脱离）`, false);
      }
      if (opts.instant) {
        dismountLadder({ at: dir > 0 ? 'top' : 'bottom' });
      } else {
        updateWalkHud();
        request();
      }
      return { ok: true, targetId: lad.id, dir: mode };
    }

    function stepLadderMovement(dt) {
      const lad = gl.walkState.ladder;
      if (!lad) return false;
      const holdUp = gl.fly.keys.has('forward');
      const holdDown = gl.fly.keys.has('back');
      let moveDir = 0;
      if (holdUp && !holdDown) {
        lad.manualControl = true;
        moveDir = 1;
      } else if (holdDown && !holdUp) {
        lad.manualControl = true;
        moveDir = -1;
      } else if (!lad.manualControl) {
        moveDir = lad.autoDir;
      }
      gl.walkState.footY += moveDir * lad.speed * dt;
      gl.cam.x = lad.climbX;
      gl.cam.z = -lad.climbZ;
      gl.cam.y = gl.walkState.footY + walkEyeOffset();
      gl.pivot = [gl.cam.x, gl.walkState.footY + 1.0, gl.cam.z];
      if (gl.walkState.footY >= lad.topY) {
        const name = lad.name, upF = lad.upperFloorId, id = lad.id;
        dismountLadder({ at: 'top' });
        gl.playtest.log.push({ time: Date.now(), action: 'ladder_arrive', targetId: id, end: 'top', floorId: upF });
        showPlaytestBanner(`🪜 已爬上 ${name}（${upF}）`, false);
        return true;
      }
      if (gl.walkState.footY <= lad.bottomY) {
        const name = lad.name, lowF = lad.lowFloorId, id = lad.id;
        dismountLadder({ at: 'bottom' });
        gl.playtest.log.push({ time: Date.now(), action: 'ladder_arrive', targetId: id, end: 'bottom', floorId: lowF });
        showPlaytestBanner(`🪜 已下到 ${name}（${lowF}）`, false);
        return true;
      }
      updateWalkHud();
      return true;
    }

    function tryWalkClimb(opts = {}) {
      if (!state.data || !isWalk()) return { ok: false, reason: 'not-walk' };
      initPlaytest(false);
      if (gl.walkState.ladder) return tryWalkLadder(opts);
      if (gl.walkState.climbing) return { ok: false, reason: 'already-climbing' };
      // Check vertical ladder first — explicit vertical ladders always work when approached!
      if (!opts.skipLadder && findBestLadderCandidate()) {
        return tryWalkLadder(opts);
      }
      if (gl.playtest.carriedCrateId) {
        if (!opts.silent) showPlaytestBanner('❌ 搬运箱子时无法攀爬（先按 G 放下）', true);
        return { ok: false, reason: 'carrying-crate' };
      }
      const pm = activePlayerMetrics();
      if (!pm.climb.enabled) {
        if (!opts.silent) showPlaytestBanner('❌ 当前关卡未启用攀爬能力', true);
        return { ok: false, reason: 'climb-disabled' };
      }
      const cand = findBestClimbCandidate();
      if (!cand || !cand.eval) {
        if (!opts.silent) ctx.toast?.('附近没有可攀爬的箱子或平台（靠近边缘按 E）');
        return { ok: false, reason: 'no-target' };
      }
      if (!cand.eval.ok) {
        const msg = cand.eval.reasons.map(r => {
          if (r.startsWith('too-high')) return `高度差 ${cand.eval.deltaY.toFixed(2)}m 超出上限 ${pm.climb.maxHeight}m`;
          if (r.startsWith('insufficient-headroom')) return `上方头顶净空不足 (${cand.eval.headroomM}m < ${pm.climb.headroom}m)`;
          if (r.startsWith('too-far')) return `距离边缘过远 (${cand.eval.horizontalDistM.toFixed(2)}m > ${pm.climb.detectDistance}m)`;
          if (r === 'target-not-climbable') return '该物体未开启可攀爬';
          if (r === 'target-state-absent') return '机关当前未展开/不可用';
          if (r === 'chained-climb-disabled') return '当前关卡未开启连续攀爬（无法从箱子/高台继续爬升）';
          if (r.startsWith('slope-too-steep')) return `表面坡度超出上限 (${pm.climb.maxSlopeDeg}°)`;
          if (r.startsWith('landing-blocked')) return '顶面落脚点被障碍物阻挡';
          return r;
        }).join('；');
        if (!opts.silent) showPlaytestBanner(`❌ 无法攀爬 ${cand.label}：${msg}`, true);
        return { ok: false, reasons: cand.eval.reasons, deltaY: cand.eval.deltaY, targetId: cand.obj.id };
      }

      stopAutoWalk();
      const [endX, endZ, endY] = cand.eval.landingPos;
      gl.walkState.climbing = {
        startX: gl.cam.x,
        startZ: -gl.cam.z,
        startY: gl.walkState.footY,
        endX,
        endZ,
        endY,
        elapsed: 0,
        duration: opts.instant ? 0.001 : pm.climb.duration,
        targetId: cand.obj.id,
        label: cand.label,
      };
      gl.walkState.vy = 0;
      gl.walkState.airborne = false;
      gl.playtest.log.push({ time: Date.now(), action: 'climb', targetId: cand.obj.id, deltaY: cand.eval.deltaY, endY });
      if (!opts.silent) showPlaytestBanner(`🧗 攀爬至 ${cand.label}（ΔY=+${cand.eval.deltaY.toFixed(2)}m）`, false);
      if (opts.instant) stepClimbAnimation(1.0);
      request();
      return { ok: true, targetId: cand.obj.id, deltaY: cand.eval.deltaY, landingPos: cand.eval.landingPos };
    }

    function stepClimbAnimation(dt) {
      const cl = gl.walkState.climbing;
      if (!cl) return false;
      cl.elapsed += dt;
      const t = Math.min(1, cl.elapsed / Math.max(0.01, cl.duration));
      // Two-phase mantle arc: rise smoothly first, then pull horizontally onto top surface!
      const riseT = Math.min(1, t / 0.62);
      const pullT = t < 0.35 ? 0 : Math.min(1, (t - 0.35) / 0.65);
      const smooth = u => u * u * (3 - 2 * u);
      const cx = cl.startX + (cl.endX - cl.startX) * smooth(pullT);
      const cz = cl.startZ + (cl.endZ - cl.startZ) * smooth(pullT);
      const cy = cl.startY + (cl.endY - cl.startY) * smooth(riseT);
      gl.walkState.footY = cy;
      gl.cam.x = cx;
      gl.cam.z = -cz;
      gl.cam.y = cy + walkEyeOffset();
      gl.pivot = [cx, cy + 1.0, -cz];
      if (t >= 1) {
        gl.walkState.climbing = null;
        gl.walkState.grounded = true;
        gl.walkState.airborne = false;
        gl.walkState.vy = 0;
      }
      updateWalkHud();
      return true;
    }

    // === v1.5.2 Disabled-By-Default Fixed-Timestep Jump Controller (Exact 1:1 with G.stepJumpTick) ===
    // Immediate jump input is evaluated separately from buffered input so jumpBufferSec === 0 still allows
    // normal grounded / coyote / double jumps while disabling pre-landing input buffering.
    function triggerWalkJump() {
      if (!state.data || !isWalk()) return { ok: false, reason: 'not-walk' };
      const pm = activePlayerMetrics();
      if (!pm.jump.enabled) {
        return { ok: false, reason: 'jump-disabled' };
      }
      gl.walkState.jumpHeld = true;
      const immediateRes = executeJumpIfReady(pm, { immediate: true });
      if (immediateRes.ok) return immediateRes;
      gl.walkState.jumpBufferTimer = pm.jump.jumpBufferSec > 0 ? pm.jump.jumpBufferSec : 0;
      return immediateRes;
    }

    function releaseWalkJump() {
      gl.walkState.jumpHeld = false;
    }

    function executeJumpIfReady(pm, { immediate = false } = {}) {
      if (!pm.jump.enabled || gl.walkState.climbing) return { ok: false, reason: 'blocked' };
      const hasInput = immediate || gl.walkState.jumpBufferTimer > 0;
      if (!hasInput) return { ok: false, reason: 'no-jump-input' };
      const canCoyote = pm.jump.coyoteTimeSec > 0 && gl.walkState.coyoteTimer > 0;
      const canGroundJump = gl.walkState.grounded || canCoyote;
      const canDouble = !canGroundJump && pm.jump.allowDoubleJump && !gl.walkState.doubleJumpUsed;
      if (canGroundJump || canDouble) {
        const usedCoyote = !gl.walkState.grounded && canCoyote;
        if (!canGroundJump && canDouble) gl.walkState.doubleJumpUsed = true;
        gl.walkState.vy = pm.jump.initialVelocity;
        gl.walkState.grounded = false;
        gl.walkState.airborne = true;
        gl.walkState.coyoteTimer = 0;
        gl.walkState.jumpBufferTimer = 0;
        gl.walkState.jumpCutApplied = false;
        gl.walkState.activeJump = {
          startX: gl.cam.x,
          startZ: -gl.cam.z,
          startY: gl.walkState.footY,
          apexY: gl.walkState.footY,
          ticks: 0,
          hitCeiling: false,
        };
        gl.walkState.lastJump = null;
        gl.playtest.log.push({ time: Date.now(), action: 'jump', doubleJump: !canGroundJump, coyote: usedCoyote, startY: Number(gl.walkState.footY.toFixed(3)) });
        return { ok: true, initialVelocity: pm.jump.initialVelocity, doubleJump: !canGroundJump, coyote: usedCoyote };
      }
      return { ok: false, reason: 'not-grounded' };
    }

    function executeBufferedJumpIfReady(pm) {
      return executeJumpIfReady(pm, { immediate: false });
    }

    function recheckPlayerSupportAfterStateChange(cached = null) {
      if (!state.data || !isWalk() || gl.walkState.climbing || gl.walkState.activeStairId) return false;
      const pm = activePlayerMetrics();
      const px = gl.cam.x, pz = -gl.cam.z, footY = gl.walkState.footY;
      const c = cached || buildStairRamps();
      const support = groundHeightAt(px, pz, footY, c, { allowDrop: true });
      if (support.surfaceId && support.y < footY - pm.stepHeight - 0.08) {
        if (pm.jump.enabled) {
          gl.walkState.grounded = false;
          gl.walkState.airborne = true;
          gl.walkState.coyoteTimer = 0;
        } else {
          gl.walkState.footY = support.y;
          gl.walkState.grounded = true;
          gl.walkState.airborne = false;
          gl.walkState.vy = 0;
          gl.cam.y = support.y + walkEyeOffset();
          gl.pivot = [px, support.y + 1.0, -pz];
          updateCarriedCratePosition(c);
          updateWalkHud();
        }
        return true;
      }
      return false;
    }

    function stepPhysicsFixed(fixedDt, horizMoveWorld = null) {
      if (!state.data || !isWalk()) return false;
      const pm = activePlayerMetrics();
      let moved = false;
      if (gl.walkState.ladder) {
        stepLadderMovement(fixedDt);
        return true;
      }
      if (gl.walkState.climbing) {
        stepClimbAnimation(fixedDt);
        return true;
      }
      if (horizMoveWorld && (Math.abs(horizMoveWorld[0]) > 1e-6 || Math.abs(horizMoveWorld[1]) > 1e-6)) {
        stepWalkCapsule(horizMoveWorld[0], horizMoveWorld[1]);
        moved = true;
      }
      if (gl.walkState.grounded && !gl.walkState.airborne) {
        if (recheckPlayerSupportAfterStateChange()) moved = true;
      }
      if (gl.walkState.coyoteTimer > 0) gl.walkState.coyoteTimer = Math.max(0, gl.walkState.coyoteTimer - fixedDt);
      if (gl.walkState.jumpBufferTimer > 0) {
        gl.walkState.jumpBufferTimer = Math.max(0, gl.walkState.jumpBufferTimer - fixedDt);
        if (pm.jump.enabled) executeBufferedJumpIfReady(pm);
      }
      if (!gl.walkState.grounded || gl.walkState.airborne || Math.abs(gl.walkState.vy) > 1e-5) {
        const px = gl.cam.x, pz = -gl.cam.z;
        const ceilY = G.getCeilingHeightAt
          ? G.getCeilingHeightAt(state.data, nearestFloorId(gl.walkState.footY), px, pz, gl.walkState.footY, {
              overrides: ctx.overrides?.() || {},
              liveCrates: gl.playtest.crates,
            })
          : Infinity;
        const sim = { y: gl.walkState.footY, vy: gl.walkState.vy, t: 0, height: pm.height, hitCeiling: false };
        gl.walkState.jumpCutApplied = G.stepJumpTick(sim, pm.jump, fixedDt, {
          holdJump: gl.walkState.jumpHeld,
          ceilingY: ceilY,
          cutApplied: gl.walkState.jumpCutApplied,
        });
        const cached = buildStairRamps();
        const support = groundHeightAt(px, pz, Math.max(gl.walkState.footY, sim.y), cached, { allowDrop: true });
        if (gl.walkState.activeJump) {
          gl.walkState.activeJump.ticks += 1;
          if (sim.y > gl.walkState.activeJump.apexY) gl.walkState.activeJump.apexY = sim.y;
          if (sim.hitCeiling) gl.walkState.activeJump.hitCeiling = true;
        }
        if (sim.vy <= 0 && support.surfaceId && sim.y <= support.y + 0.02 && gl.walkState.footY >= support.y - pm.stepHeight - 0.1) {
          gl.walkState.footY = support.y;
          gl.walkState.vy = 0;
          gl.walkState.grounded = true;
          gl.walkState.airborne = false;
          gl.walkState.doubleJumpUsed = false;
          if (gl.walkState.activeJump) {
            const aj = gl.walkState.activeJump;
            gl.walkState.lastJump = {
              startX: Number(aj.startX.toFixed(4)),
              startZ: Number(aj.startZ.toFixed(4)),
              endX: Number(px.toFixed(4)),
              endZ: Number(pz.toFixed(4)),
              travelM: Number(Math.hypot(px - aj.startX, pz - aj.startZ).toFixed(4)),
              apexM: Number(Math.max(0, aj.apexY - aj.startY).toFixed(4)),
              ticks: aj.ticks,
              hitCeiling: aj.hitCeiling,
            };
            gl.walkState.activeJump = null;
          }
          if (pm.jump.enabled && gl.walkState.jumpBufferTimer > 0) executeBufferedJumpIfReady(pm);
        } else {
          gl.walkState.footY = sim.y;
          gl.walkState.vy = sim.vy;
          gl.walkState.grounded = false;
          gl.walkState.airborne = true;
        }
        gl.cam.y = gl.walkState.footY + walkEyeOffset();
        gl.pivot = [gl.cam.x, gl.walkState.footY + 1.0, gl.cam.z];
        updateCarriedCratePosition(cached);
        updateWalkHud();
        moved = true;
      }
      return moved;
    }

    // === v1.5.0 3-Layer Pressure Plate Physical/Logical Evaluator & Declarative Multi-Source AND/OR Target Resolver ===
    function evaluatePressurePlatePhysical(plateObj, plateCfg, px, pz, py) {
      if (!plateObj) return { pressed: false, playerOn: false, cratesOn: [], totalWeight: 0 };
      const rt = G.resolveRuntimeObject
        ? G.resolveRuntimeObject(state.data, plateObj, { overrides: ctx.overrides?.() || {}, liveCrates: gl.playtest.crates })
        : G.resolveObject(plateObj, ctx.overrides?.() || {});
      if (rt.present === false) return { pressed: false, playerOn: false, cratesOn: [], totalWeight: 0 };
      const pts = rt.points?.length ? rt.points : plateObj.points;
      if (!pts?.length) return { pressed: false, playerOn: false, cratesOn: [], totalWeight: 0 };
      const box = rt.box || G.boxOf(pts);
      const center = [(box.minX + box.maxX) / 2, (box.minZ + box.maxZ) / 2];
      const elev = Number.isFinite(rt.baseY) ? rt.baseY : (elevationOf(rt.floorId ?? plateObj.floorId) + (rt.baseHeight || 0));
      const plateTopY = Number.isFinite(rt.topY) ? rt.topY : (elev + (Number.isFinite(rt.height) ? rt.height : 0.12));
      const vTol = plateCfg.verticalTolerance || 0.45;
      const explicitRad = Number(plateCfg.radius) > 0 ? Number(plateCfg.radius) : 0;

      // 1) Player physical contact (floor + vertical tolerance + EXACT polygon footprint, never AABB false hits!)
      let playerOn = false;
      if (Math.abs(py - elev) <= vTol || Math.abs(py - plateTopY) <= vTol) {
        const inFootprint = pts.length >= 3 && G.pointToPolygonDistance
          ? G.pointToPolygonDistance([px, pz], pts, box) <= 0.15
          : ((pts.length >= 3 && ctx.pointInPoly([px, pz], pts)) ||
              (pts.length < 3 && px >= box.minX - 0.15 && px <= box.maxX + 0.15 && pz >= box.minZ - 0.15 && pz <= box.maxZ + 0.15));
        if (inFootprint || (explicitRad > 0 && Math.hypot(px - center[0], pz - center[1]) <= explicitRad)) {
          playerOn = true;
        }
      }

      // 2) Movable crate physical contact (resolved via getObjectCapabilities: respects states.present/activatesPressurePlate + EXACT polygon overlap!)
      const cratesOn = [];
      const cratesOnSet = new Set();
      let crateWeight = 0;
      for (const cr of gl.playtest.crates.values()) {
        if (cr.carried) continue;
        const caps = getLiveObjectCaps(cr.id);
        if (!caps || !caps.present || !caps.canPressPlate || !caps.rt.box) continue;
        if (Math.abs(caps.rt.baseY - elev) > vTol && Math.abs(caps.rt.baseY - plateTopY) > vTol) continue;
        const cb = caps.rt.box;
        const cPts = caps.rt.points || G.boxToPolygonPoints(cb);
        const overlapsPoly = pts.length >= 3 && G.polygonsOverlapOrNear && G.boxToPolygonPoints
          ? G.polygonsOverlapOrNear(cPts, pts, 0.08, cb, box)
          : (cb.maxX >= box.minX - 0.10 && cb.minX <= box.maxX + 0.10 && cb.maxZ >= box.minZ - 0.10 && cb.minZ <= box.maxZ + 0.10);
        if (overlapsPoly || (explicitRad > 0 && Math.hypot(caps.rt.center[0] - center[0], caps.rt.center[1] - center[1]) <= explicitRad)) {
          cratesOn.push(cr.id);
          cratesOnSet.add(cr.id);
          crateWeight += caps.weight;
        }
      }
      // Propagate weight from active crates stacked directly atop crates resting on the plate
      let addedStacked = true;
      while (addedStacked) {
        addedStacked = false;
        for (const cr of gl.playtest.crates.values()) {
          if (cr.carried || cratesOnSet.has(cr.id)) continue;
          const caps = getLiveObjectCaps(cr.id);
          if (!caps || !caps.present || !caps.canPressPlate || !caps.rt.box) continue;
          const cb = caps.rt.box;
          for (const baseId of cratesOnSet) {
            const baseCaps = getLiveObjectCaps(baseId);
            if (!baseCaps || !baseCaps.present || !baseCaps.rt.box) continue;
            const bb = baseCaps.rt.box;
            const restingOn = Math.abs(caps.rt.baseY - baseCaps.rt.topY) <= 0.16 &&
              cb.maxX > bb.minX + 0.05 && cb.minX < bb.maxX - 0.05 &&
              cb.maxZ > bb.minZ + 0.05 && cb.minZ < bb.maxZ - 0.05;
            if (restingOn) {
              cratesOn.push(cr.id);
              cratesOnSet.add(cr.id);
              crateWeight += caps.weight;
              addedStacked = true;
              break;
            }
          }
        }
      }

      const act = plateCfg.activator || 'any';
      let validActors = false;
      let effectiveWeight = 0;
      if (act === 'player') {
        validActors = playerOn;
        effectiveWeight = playerOn ? (plateCfg.playerWeight || 60) : 0;
      } else if (act === 'crate') {
        validActors = cratesOn.length > 0;
        effectiveWeight = crateWeight;
      } else if (act === 'weight') {
        validActors = playerOn || cratesOn.length > 0;
        effectiveWeight = (playerOn ? (plateCfg.playerWeight || 60) : 0) + crateWeight;
      } else {
        // 'any'
        validActors = playerOn || cratesOn.length > 0;
        effectiveWeight = (playerOn ? (plateCfg.playerWeight || 60) : 0) + crateWeight;
      }
      const pressed = validActors && effectiveWeight >= (plateCfg.minWeight || 0);
      return { pressed, playerOn, cratesOn, totalWeight: Number(effectiveWeight.toFixed(2)) };
    }

    function isPlateSource(fid, rule) {
      const src = ctx.entityById?.(fid);
      if (src?._type === 'object' && src.kind === 'pressure-plate') return true;
      if (src?._type === 'object' && ['interaction', 'power-source'].includes(src.kind)) return false;
      return rule.triggerType === 'pressure_plate';
    }

    function isRuleCurrentlySatisfied(rule) {
      const isSourceActive = fid => {
        if (isPlateSource(fid, rule)) {
          return gl.playtest.plateLogical.get(`${rule.id}:${fid}`) === true;
        }
        return gl.playtest.activated.has(fid);
      };
      return rule.require === 'any'
        ? rule.from.some(isSourceActive)
        : rule.from.every(isSourceActive);
    }

    function recomputePressurePlateTargets(rules) {
      const data = state.data;
      if (!data) return;
      // Collect every door/object targeted by ANY pressure_plate rule
      const affectedTargets = new Set();
      for (const r of rules) {
        if (r.triggerType === 'pressure_plate') {
          for (const t of r.to || []) if (t?.id) affectedTargets.add(t.id);
        }
      }
      if (!affectedTargets.size) return;

      const overrides = ctx.overrides?.() || {};
      for (const targetId of affectedTargets) {
        const targetingRules = rules.filter(r => (r.to || []).some(t => t.id === targetId));
        let desiredState = null;
        for (const r of targetingRules) {
          const delayPending = r.triggerType === 'pressure_plate'
            && Number(r.triggerConfig?.delaySec) > 0
            && !gl.playtest.plateDelayDone.has(r.id);
          const active = r.triggerType === 'pressure_plate'
            ? (isRuleCurrentlySatisfied(r) && !delayPending)
            : (gl.playtest.firedRules.has(r.id) && isRuleCurrentlySatisfied(r));
          if (active) {
            const tEntry = (r.to || []).find(t => t.id === targetId);
            if (tEntry?.state) desiredState = tEntry.state;
          }
        }
        const door = (data.doors || []).find(d => d.id === targetId);
        if (door) {
          const nextState = desiredState || (door.initial || 'open');
          const curState = overrides[door.id] ?? (door.initial || 'open');
          if (nextState !== curState) {
            applyWorldOverride(door.id, nextState);
            showPlaytestBanner(`${nextState === 'open' ? '🚪 打开' : '🔒 关闭'} ${door.name || door.id}`, false);
          }
          continue;
        }
        const obj = (data.objects || []).find(o => o.id === targetId);
        if (obj && Array.isArray(obj.states) && obj.states.length) {
          const initSt = obj.initialState ?? obj.states[0].id;
          const nextState = desiredState || initSt;
          const curState = overrides[obj.id] ?? initSt;
          if (nextState !== curState) {
            applyWorldOverride(obj.id, nextState);
            const stObj = obj.states.find(s => s.id === nextState);
            showPlaytestBanner(`⚡ ${obj.name || obj.id} → ${stObj?.name || nextState}`, false);
            settleFloatingCrates();
            recheckPlayerSupportAfterStateChange();
          }
        }
      }
    }


    // =========================================================================
    // Generic NPC Behavior Orchestration Engine (shared across FPS, Isometric ARPG & Standalone HTML)
    // Uses G.findNavPath (multi-layer A* over unified spatial graph), unified blockers & groundHeightAt.
    // Never teleports, never crosses walls, never floats above ground.
    // =========================================================================
    function npcOrchestrationRules() {
      return G.collectTriggerRules ? G.collectTriggerRules(state.data) : [];
    }

    function setNpcAiState(npc, nextState, reason) {
      if (!npc) return;
      npc.aiState = nextState;
      if (G.NPC_AI_STATE_LABELS && G.NPC_AI_STATE_LABELS[nextState]) npc.aiStateLabel = G.NPC_AI_STATE_LABELS[nextState];
      if (nextState === 'waiting') {
        if (reason) npc.waitReason = reason;
      } else if (nextState !== 'blocked') {
        npc.waitReason = null;
      }
    }

    function npcBehaviorLikeEntity(npc) {
      const rawDef = (state.data?.enemies || []).find(e => e.id === npc.id) || {};
      return { ...rawDef, faction: npc.faction || rawDef.faction, speed: npc.speed || rawDef.speed, behavior: npc.runtimeBehaviorRaw || rawDef.behavior || {} };
    }

    function npcDistanceToPlayer(npc) {
      const px = gl.cam.x, pz = -gl.cam.z, py = gl.walkState.footY;
      const dx = px - npc.x, dz = pz - npc.z, dy = py - npc.y;
      return { d2: Math.hypot(dx, dz), d3: Math.hypot(dx, dz, dy), dy: Math.abs(dy), px, pz, py };
    }

    // Per-tick cached compiled terrain / stair ramps / blockers / overrides to keep 60Hz multi-NPC nav cheap.
    function npcTickSpatialCache() {
      const key = (state.revision || 0) + '@' + (gl.playtest._npcSimTick || 0) + '|' + JSON.stringify(ctx.overrides?.() || {});
      if (gl.playtest._npcSpCacheKey === key && gl.playtest._npcSpCache && gl.playtest._npcSpCache.data === state.data) return gl.playtest._npcSpCache;
      const overrides = ctx.overrides?.() || {};
      const data = state.data;
      const hasT = Boolean(data?.terrain?.surfaces?.length && window.WorkbenchTerrain);
      const compiled = hasT ? window.WorkbenchTerrain.compileTerrain(data) : undefined;
      const cachedStairs = buildStairRamps();
      const blkByBucket = new Map();
      const blockersAtY = y => {
        const b = Math.round(y / 0.5) * 0.5;
        if (!blkByBucket.has(b)) {
          blkByBucket.set(b, window.WorkbenchSpatial.collectUnifiedBlockers(data, b, {
            overrides, compiled, stepHeight: Math.max(0.4, activePlayerMetrics().stepHeight || 0.45), playerHeight: activePlayerMetrics().height || 1.8,
            liveCrates: gl.playtest.crates,
          }));
        }
        return blkByBucket.get(b);
      };
      const val = { key, data, overrides, compiled, cachedStairs, blockersAtY };
      gl.playtest._npcSpCacheKey = key;
      gl.playtest._npcSpCache = val;
      return val;
    }

    // Exact ground height for an NPC at (x, z) from current footY: stairs ramp -> unified terrain/room/platform ground.
    function npcGroundHeightAt(x, z, footY, spc) {
      const { cachedStairs, compiled, overrides } = spc || npcTickSpatialCache();
      const ramp = findActiveStair(x, z, footY, cachedStairs.ramps);
      if (ramp) {
        const sy = ramp.surfaceY(x, z);
        // Only snap onto ramp within physical step-up / safe-drop reach; walking beside a ramp must not yank NPC onto mid-slope.
        if (sy - footY <= 0.52 && sy - footY >= -1.25) return { y: sy, stairId: ramp.id, surfaceId: ramp.id };
      }
      const S = window.WorkbenchSpatial;
      const g = S.sampleUnifiedGround(state.data, x, z, footY, {
        compiled, overrides, openingsByFloor: cachedStairs.openingsByFloor,
        stepHeight: Math.max(0.45, activePlayerMetrics().stepHeight || 0.45), allowDrop: true,
      });
      if (g && g.walkable) return { y: g.y, surfaceId: g.surfaceId || (g.kind === 'room' ? null : null), floorId: g.floorId };
      return null;
    }

    // Sub-step ground + wall collision push-out (identical blocker source as player capsule walk).
    function tryNpcSubStep(npc, candX, candZ, spc) {
      const segs = spc.blockersAtY(npc.y);
      const r = 0.28;
      let px = candX, pz = candZ;
      // Segment-cross guard against walls from current position to candidate (no thin-wall tunnelling).
      if (window.WorkbenchSpatial.segmentBlocked(npc.x, npc.z, px, pz, segs, 0.05)) {
        npc._lastSubFail = "seg-cross@" + px.toFixed(2) + "," + pz.toFixed(2);
        return { moved: false };
      }
      for (let iter = 0; iter < 3; iter++) {
        for (let i = 0; i < segs.length; i++) {
          const [a, b] = segs[i];
          const abx = b[0] - a[0], abz = b[1] - a[1];
          const lenSq = abx * abx + abz * abz;
          if (lenSq < 1e-6) continue;
          const t = Math.max(0, Math.min(1, ((px - a[0]) * abx + (pz - a[1]) * abz) / lenSq));
          const cx = a[0] + abx * t, cz = a[1] + abz * t;
          const vx = px - cx, vz = pz - cz;
          const distSq = vx * vx + vz * vz;
          if (distSq < r * r) {
            const dist = Math.sqrt(distSq);
            if (dist > 1e-5) { px += (vx / dist) * (r - dist); pz += (vz / dist) * (r - dist); }
            else return { moved: false };
          }
        }
      }
      const movedD = Math.hypot(px - npc.x, pz - npc.z);
      if (movedD < 1e-4) { npc._lastSubFail = "pushout-still@" + px.toFixed(2) + "," + pz.toFixed(2); return { moved: false }; }
      const g = npcGroundHeightAt(px, pz, npc.y, spc);
      if (!g) { npc._lastSubFail = "no-ground@" + px.toFixed(2) + "," + pz.toFixed(2); return { moved: false }; }
      const dy = g.y - npc.y;
      if (dy > 0.55 || dy < -1.25) { npc._lastSubFail = "dy=" + dy.toFixed(2) + "->" + g.y.toFixed(2) + (g.stairId ? "(ramp)" : "(gnd)") + "@" + px.toFixed(2) + "," + pz.toFixed(2); return { moved: false }; }
      npc._lastSubFail = null;
      return { moved: true, x: px, z: pz, y: g.y };
    }

    // Advance NPC along npc.movePath with sub-steps (<= 0.28m) and exact ground snapping.
    // Returns 'moved' | 'done' | 'blocked' | 'no_path'.
    function npcFollowPathStep(npc, dt) {
      if (!npc.movePath || npc.moveIdx >= npc.movePath.length) { npc.movingNow = false; return 'no_path'; }
      const spc = npcTickSpatialCache();
      let budget = Math.max(0, npc.speed || 3) * dt;
      if (budget <= 0) return 'no_path';
      let totalMoved = 0;
      let guard = 0;
      while (budget > 1e-4 && guard++ < 64) {
        if (npc.moveIdx >= npc.movePath.length) break;
        const wp = npc.movePath[npc.moveIdx];
        const dx = wp.x - npc.x, dz = wp.z - npc.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= 0.14) {
          npc.moveIdx += 1;
          continue;
        }
        const stepLen = Math.min(dist, budget, 0.28);
        const tx = npc.x + (dx / dist) * stepLen;
        const tz = npc.z + (dz / dist) * stepLen;
        const res = tryNpcSubStep(npc, tx, tz, spc);
        if (!res.moved) {
          npc.movingNow = totalMoved > 0.001;
          return totalMoved > 0.001 ? 'moved' : 'blocked';
        }
        if (stepLen > 0.01) npc.yaw = Math.atan2(dz, dx);
        npc.x = res.x; npc.z = res.z; npc.y = res.y;
        totalMoved += Math.hypot(res.x - (npc._prevSubX ?? npc.x), res.z - (npc._prevSubZ ?? npc.z));
        budget -= stepLen;
        if (stepLen >= dist - 1e-4) npc.moveIdx += 1;
        npc._prevSubX = res.x; npc._prevSubZ = res.z;
      }
      npc._prevSubX = npc.x; npc._prevSubZ = npc.z;
      syncNpcLocation(npc);
      updateDynamicNpcVisual(npc);
      npc.movingNow = totalMoved > 0.001;
      if (npc.moveIdx >= npc.movePath.length) return totalMoved > 0.001 ? 'moved' : 'done';
      return totalMoved > 0.001 ? 'moved' : 'blocked';
    }

    // Multi-layer A* pathfinder shared with move_npc & player click-to-move.
    function computeNpcPathTo(npc, destX, destZ, destY, destFloorId, opts = {}) {
      const targetFloorId = destFloorId || npc.floorId;
      const goal = { x: destX, z: destZ, ...(Number.isFinite(destY) ? { y: destY } : {}), ...(targetFloorId ? { floorId: targetFloorId } : {}) };
      const overrides = ctx.overrides?.() || {};
      let rawPath = G.findNavPath
        ? G.findNavPath(state.data, { x: npc.x, z: npc.z, y: npc.y, floorId: npc.floorId }, goal, { overrides, forNpc: true })
        : null;
      let pathSource = rawPath && rawPath.length >= 2 ? rawPath : null;
      // Anti-stuck start anchor: NPC collision push-out keeps ~0.28m from walls while nav graph uses ~0.41m agent clearance.
      // When standing in a doorway or hugging a corner, exact start position can have 0 nav graph edges — try nearby clear anchors
      // (never moving the NPC there; the NPC walks physically to the returned waypoints).
      if (!pathSource && destX !== undefined) {
        const offsets = [[0.45, 0], [-0.45, 0], [0, 0.45], [0, -0.45], [0.35, 0.35], [-0.35, 0.35], [0.35, -0.35], [-0.35, -0.35], [0.75, 0], [-0.75, 0], [0, 0.75], [0, -0.75]];
        for (const [ox, oz] of offsets) {
          const sx = npc.x + ox, sz = npc.z + oz;
          const cand = G.findNavPath ? G.findNavPath(state.data, { x: sx, z: sz, y: npc.y, floorId: npc.floorId }, goal, { overrides, forNpc: true }) : null;
          if (cand && cand.length >= 2) {
            // Verify first segment from NPC to path[1] is physically clear so NPC can actually reach it.
            const firstWp = cand.length > 1 ? cand[1] : cand[0];
            if (!isNpcSegmentBlocked(npc.x, npc.z, firstWp.x, firstWp.z, npc.y, null)) {
              pathSource = [{ x: npc.x, z: npc.z, y: npc.y, via: 'start' }, ...cand.slice(1)];
              break;
            }
          }
        }
      }
      if (!pathSource || pathSource.length < 2) return { ok: false, reason: 'nav-unreachable' };
      rawPath = pathSource;
      let path = rawPath;
      if (!state.data?.terrain?.surfaces?.length) {
        // Room-only maps keep the proven local pillar/cover bypass around interior obstacles.
        const cached = buildStairRamps();
        const resolved = resolveAndValidateNpcPath(rawPath, cached);
        if (!resolved.ok || !resolved.path || resolved.path.length < 2) return { ok: false, reason: resolved.reason || 'path-blocked' };
        path = resolved.path;
      }
      return { ok: true, path };
    }

    function recordNpcArrival(npc, extra = {}) {
      syncNpcLocation(npc);
      const rec = {
        x: Number(npc.x.toFixed(2)), z: Number(npc.z.toFixed(2)), y: Number(npc.y.toFixed(2)),
        roomId: npc.roomId || null, surfaceId: npc.groundSurfaceId || null,
        mode: npc.behaviorMode || npc.behavior?.mode || null, t: Number((gl.player.playTimeSec || 0).toFixed(2)),
        ...extra,
      };
      npc.arrivalLog = npc.arrivalLog || [];
      npc.arrivalLog.push(rec);
      if (npc.arrivalLog.length > 64) npc.arrivalLog.shift();
      npc.lastArrivedAt = rec;
    }

    // Fire discrete trigger rules (uses canonical checkRuleConditionAndFire -> scheduleOrFireRule pipeline).
    function fireNpcEventRules(npc, triggerTypes, filterFn = null) {
      const rules = npcOrchestrationRules();
      const fired = [];
      for (const rule of rules) {
        if (!triggerTypes.includes(rule.triggerType)) continue;
        if (!(rule.from || []).includes(npc.id)) continue;
        const cfg = rule.triggerConfig || {};
        if (filterFn && !filterFn(rule, cfg)) continue;
        gl.playtest.activated.add(npc.id);
        if (checkRuleConditionAndFire(rule)) fired.push(rule.id);
      }
      return fired;
    }

    // Use the same explicit and implicit watches for both failure and retry.
    function storyFailureActors(node) {
      const ids = new Set([].concat(node.failOnNpcFail || []));
      for (const o of node.objectives || []) {
        if (!o?.npcId) continue;
        if ((node.kind === 'escort' && node.failOnEscortFail !== false) ||
            (o.type === 'escort_complete' && o.failIfDead !== false) ||
            (['npc_arrived', 'npc_behavior_complete'].includes(o.type) && o.failIfDead === true)) ids.add(o.npcId);
      }
      return ids;
    }

    function failedActor(ids) {
      for (const id of ids) {
        const actor = gl.playtest.npcs.get(id);
        if (actor && (actor.aiState === 'failed' || !actor.alive)) return actor;
      }
      return null;
    }

    function clearNpcRelatedStoryFailures(npcId) {
      if (!gl.story.failed?.size) return;
      for (const node of state.data?.storyNodes || []) {
        if (!gl.story.failed.has(node.id)) continue;
        const watched = storyFailureActors(node);
        if (watched.has(npcId) && !failedActor(watched)) {
          gl.story.failed.delete(node.id);
          gl.story.failNotified?.delete(node.id);
        }
      }
    }

    function failNpcBehavior(npc, reason) {
      if (!npc) return;
      if (npc.aiState === 'failed') return;
      npc.failedReason = reason || 'failed';
      npc.movePath = null;
      npc.moveIdx = 0;
      npc.movingNow = false;
      npc.patrol = false;
      npc.alerted = false;
      npc.stayActive = null;
      const isEscortFail = npc.behaviorMode === 'escort' || npc.escortActive === true || npc.behavior?.mode === 'escort';
      npc.escortActive = false;
      setNpcAiState(npc, 'failed');
      const reasonLabels = { npc_dead: '目标死亡', injured: '目标重伤（生命低于阈值）', lag_timeout: '掉队超时未跟上', timeout: '行动超时', unreachable: '目标长时间不可达' };
      const rl = reasonLabels[reason] || reason;
      showPlaytestBanner(isEscortFail ? `✖ 护送失败（${npc.name}：${rl}）` : `⚠ ${npc.name} 行动失败（${rl}）`, true);
      if (isEscortFail) {
        fireNpcEventRules(npc, ['npc_escort_failed'], (rule, cfg) => !cfg.reason || cfg.reason === reason);
      }
      fireNpcEventRules(npc, ['npc_behavior_failed'], (rule, cfg) => !cfg.reason || cfg.reason === reason);
    }

    function onHostileNpcKilledByScript(npc, rules) {
      npc.hp = 0;
      npc.alive = false;
      npc.alerted = false;
      npc.movePath = null;
      npc.patrol = false;
      npc.patrolLeg = null;
      gl.playtest.activated.add(npc.id);
      for (const r of rules) {
        if (r.triggerType === 'kill' && r.from.includes(npc.id)) checkRuleConditionAndFire(r);
        if (r.triggerType === 'kill_all' && r.from.includes(npc.id)) {
          const hostileIds = r.from.filter(id => gl.playtest.npcs.get(id)?.faction !== 'neutral' && gl.playtest.npcs.get(id)?.faction !== 'friendly');
          if (hostileIds.every(id => { const n = gl.playtest.npcs.get(id); return !n || !n.alive; })) {
            if (!r.triggerConfig?.repeatable && gl.playtest.firedRules.has(r.id)) continue;
            gl.playtest.firedRules.add(r.id);
            scheduleOrFireRule(r);
          }
        }
      }
      fireAreaClear(npc, rules);
    }

    function handleNpcDeathOrchestration(npc) {
      if (npc._deathHandled) return;
      npc._deathHandled = true;
      // Publish death before callbacks inspect the actor or revive it.
      npc.alive = false;
      npc.movePath = null;
      npc.movingNow = false;
      npc.patrol = false;
      npc.alerted = false;
      if (npc.faction === 'hostile') {
        onHostileNpcKilledByScript(npc, npcOrchestrationRules());
        return;
      }
      const beh = npc.behavior || G.resolveNpcBehavior(npcBehaviorLikeEntity(npc), state.data);
      const shouldFail = beh?.failOnDeath ?? npc.escortActive;
      if (shouldFail) failNpcBehavior(npc, 'npc_dead');
      else {
        setNpcAiState(npc, 'idle');
        npc.movingNow = false;
      }
      updateDynamicNpcVisual(npc);
    }

    function damageNpcEntity(npc, amount, source = 'script') {
      if (!npc || !npc.alive || npc.hidden) return false;
      const dmg = Math.max(0, Number(amount) || 0);
      npc.hp = Math.max(0, npc.hp - dmg);
      gl.vfxRuntime?.spawnHitBurst?.(npc.x, npc.z, npc.y + 1.1, 0xffb46b);
      if (npc.hp <= 0) {
        handleNpcDeathOrchestration(npc);
        if (!npc.alive && npc.faction !== 'hostile') showPlaytestBanner(`💀 ${npc.name} 倒下`, npc.behavior?.failOnDeath !== false);
      } else {
        const beh = npc.behavior || G.resolveNpcBehavior(npcBehaviorLikeEntity(npc), state.data);
        if (npc.faction !== 'hostile' && beh && beh.failOnHpPercent > 0 && (npc.hp / Math.max(1, npc.maxHp)) * 100 <= beh.failOnHpPercent) {
          failNpcBehavior(npc, 'injured');
        }
      }
      updateDynamicNpcVisual(npc);
      return true;
    }

    function damageNonHostileNpcsInRadius(cx, cz, footY, rad, dmg, source) {
      for (const npc of gl.playtest.npcs.values()) {
        if (npc.faction === 'hostile' || !npc.alive || npc.hidden) continue;
        const beh = npc.behavior || G.resolveNpcBehavior(npcBehaviorLikeEntity(npc), state.data);
        if (!beh || !beh.damageable) continue;
        if (Math.hypot(npc.x - cx, npc.z - cz) <= rad + 0.3 && Math.abs(npc.y - footY) <= 2.2) {
          damageNpcEntity(npc, dmg, source);
        }
      }
    }

    function isNpcWaitConditionMet(npc, wf) {
      if (!wf || typeof wf !== 'object') return true;
      const ov = ctx.overrides?.() || {};
      const ruleFiredDone = id => {
        if (!gl.playtest.firedRules.has(id)) return false;
        return !(gl.playtest.pendingDelays || []).some(d => d.rule?.id === id);
      };
      const checks = [];
      if (wf.ruleId) checks.push(ruleFiredDone(wf.ruleId));
      if (wf.triggerId) checks.push(ruleFiredDone(wf.triggerId));
      if (wf.activatedId) checks.push(gl.playtest.activated.has(wf.activatedId));
      const oid = wf.objectId || wf.objectState?.id || null;
      const wantState = wf.state || wf.objectState?.state || null;
      if (oid) {
        const d = (state.data.doors || []).find(x => x.id === oid);
        if (d) {
          const cur = ov[d.id] ?? d.initial ?? 'open';
          checks.push(wantState ? cur === wantState : cur === 'open');
        } else {
          const o = (state.data.objects || []).find(x => x.id === oid);
          if (o) {
            const cur = ov[o.id] ?? o.initialState ?? o.states?.[0]?.id ?? null;
            if (wantState) checks.push(cur === wantState);
            else {
              const rt = G.resolveRuntimeObject ? G.resolveRuntimeObject(state.data, o, { overrides: ov }) : null;
              checks.push(rt ? (rt.present === false || rt.solid === false) : false);
            }
          } else checks.push(false);
        }
      }
      if (wf.nodeId) checks.push(gl.story.completed.has(wf.nodeId));
      return checks.length > 0 ? checks.every(Boolean) : false;
    }

    function markNpcCompleted(npc, mode) {
      const m = mode || npc.behaviorMode || 'unknown';
      npc.behaviorCompletedCount = (npc.behaviorCompletedCount || 0) + 1;
      npc.lastCompletedMode = m;
      npc.completedModes = npc.completedModes || [];
      if (!npc.completedModes.includes(m)) npc.completedModes.push(m);
      npc.completedEntries = npc.completedEntries || [];
      npc.completedEntries.push({ mode: m, t: Number((gl.player.playTimeSec || 0).toFixed(2)) });
      if (npc.completedEntries.length > 32) npc.completedEntries.shift();
    }

    // Returns 'staying' | 'done' | 'switched'. Pure progress tracking; callers decide waypoint advance / nextMode.
    function tickNpcStay(npc, dt) {
      const stObj = npc.stayActive;
      if (!stObj) return 'done';
      const stay = stObj.stay || {};
      if (!npc.stayStarted) {
        npc.stayStarted = true;
        npc.stayElapsed = 0;
        setNpcAiState(npc, 'waiting', 'stay');
        recordNpcArrival(npc);
        evalNpcSpatialArrivalRulesNow();
        if (Array.isArray(stay.onArriveActions) && stay.onArriveActions.length) {
          executeRuleNow({
            id: 'npc_stay_act_' + npc.id + '_' + (npc.routeIndex || 0) + '_' + Math.round((gl.player.playTimeSec || 0) * 1000),
            name: npc.name + ' 路点动作',
            triggerType: 'npc_stay',
            from: [npc.id],
            to: [],
            actions: stay.onArriveActions,
            triggerConfig: {},
          }, { revert: false });
          if (npc.stayActive !== stObj) return 'switched';
        }
        if (stay.message) {
          showPlaytestBanner(`💬 ${stay.speaker || npc.name}：${stay.message}`, false);
          try { window.dispatchEvent(new CustomEvent('workbench:npc-dialogue', { detail: { npcId: npc.id, speaker: stay.speaker || npc.name, text: stay.message, durationSec: stay.durationSec || 4 } })); } catch (_) {}
        }
        if (stay.cutsceneId && (state.data.cutscenes || []).some(c => c.id === stay.cutsceneId)) {
          playCutscene(stay.cutsceneId, { previewOnly: false, force: false });
          npc.stayCutsceneId = stay.cutsceneId;
        }
      }
      npc.stayElapsed += dt;
      const csActive = Boolean(npc.stayCutsceneId && gl.cutscene.active && gl.cutscene.id === npc.stayCutsceneId);
      if (csActive && !stay.durationSec && !stay.waitFor) {
        setNpcAiState(npc, 'waiting', 'stay');
        updateDynamicNpcVisual(npc);
        return 'staying';
      }
      const durOk = stay.durationSec > 0 ? npc.stayElapsed >= stay.durationSec - 1e-6 : true;
      const wfOk = stay.waitFor ? isNpcWaitConditionMet(npc, stay.waitFor) : true;
      if (durOk && wfOk && !csActive) {
        npc._lastStayNextMode = stay.nextMode || null;
        npc.stayActive = null;
        npc.stayStarted = false;
        npc.stayCutsceneId = null;
        return 'done';
      }
      setNpcAiState(npc, 'waiting', 'stay');
      updateDynamicNpcVisual(npc);
      return 'staying';
    }

    function finishRouteNpcBehavior(npc) {
      const beh = npc.behavior;
      const mode = npc.behaviorMode || beh?.mode || 'lead';
      npc.movePath = null;
      npc.moveIdx = 0;
      npc.movingNow = false;
      npc.stayActive = null;
      npc.stayStarted = false;
      setNpcAiState(npc, 'arrived');
      recordNpcArrival(npc);
      if (mode === 'escort') {
        npc.escortCompleted = true;
        npc.escortActive = false;
      }
      markNpcCompleted(npc, mode);
      // npc_arrived without spatial filter fires on actual behavior arrival (spatial-filtered ones evaluated below as well).
      fireNpcEventRules(npc, ['npc_arrived'], (rule, cfg) => {
        const hasSpatial = Boolean(cfg.toPoint || cfg.roomId || cfg.surfaceId);
        if (hasSpatial) return false;
        if (cfg.mode && G.normalizeNpcBehaviorMode(cfg.mode) !== mode) return false;
        return true;
      });
      evalNpcSpatialArrivalRulesNow();
      fireNpcEventRules(npc, ['npc_behavior_complete'], (rule, cfg) => !cfg.mode || G.normalizeNpcBehaviorMode(cfg.mode) === mode);
      showPlaytestBanner(`🏁 ${npc.name} 已到达目标位置`, false);
      updateDynamicNpcVisual(npc);
      if (beh?.nextMode) {
        startNpcBehaviorMode(npc, beh.nextMode);
      }
    }

    function enterNpcBlockedState(npc, reason, dt) {
      npc.movingNow = false;
      npc.blockedTime = (npc.blockedTime || 0) + dt;
      npc.blockReason = reason || 'nav-unreachable';
      setNpcAiState(npc, 'blocked');
      const bt = npc.behavior?.blockTimeoutSec ?? 3.0;
      if (!npc._blockedFired && npc.blockedTime >= bt) {
        npc._blockedFired = true;
        fireNpcEventRules(npc, ['npc_blocked'], (rule, cfg) => !cfg.reason || cfg.reason === npc.blockReason);
      }
      if (npc.behavior?.onUnreachable === 'fail' && npc.blockedTime >= Math.max(0.5, bt)) {
        failNpcBehavior(npc, 'unreachable');
        return;
      }
      updateDynamicNpcVisual(npc);
    }

    function moveNpcTowardWayPoint(npc, wp, dt, activeState = 'moving') {
      const beh = npc.behavior;
      // Recompute path when missing or retry timer elapsed.
      if (!npc.movePath || npc.moveIdx >= npc.movePath.length) {
        if ((npc.navRetryCooldown || 0) <= 0) {
          const pr = computeNpcPathTo(npc, wp.x, wp.z, wp.y, wp.floorId);
          npc.navRetryCooldown = Math.max(0.35, beh?.repathIntervalSec || 0.65);
          if (pr.ok) {
            npc.movePath = pr.path;
            npc.moveIdx = pr.path.length > 1 ? 1 : 0;
            npc.lastMoveError = null;
          } else {
            npc.movePath = null;
            npc.lastMoveError = pr.reason || 'nav-unreachable';
            enterNpcBlockedState(npc, pr.reason || 'nav-unreachable', dt);
            return false;
          }
        } else {
          enterNpcBlockedState(npc, npc.lastMoveError || 'nav-unreachable', dt);
          return false;
        }
      }
      const r = npcFollowPathStep(npc, dt);
      if (r === 'moved' || r === 'done') {
        npc.blockedTime = 0;
        npc._blockedFired = false;
        npc.lastMoveError = null;
        setNpcAiState(npc, activeState);
        return true;
      }
      if (r === 'no_path') return true;
      // 'blocked': door closed mid-walk or dynamic obstacle -> repath soon & enter blocked waiting (no wall clipping).
      enterNpcBlockedState(npc, 'path_blocked', dt);
      npc.movePath = null;
      npc.navRetryCooldown = Math.min(npc.navRetryCooldown || 0, 0.35);
      return false;
    }

    function completeWaitModeNpc(npc) {
      const beh = npc.behavior;
      const nextMode = npc._lastStayNextMode || npc.stayNextMode || beh?.nextMode || null;
      npc._lastStayNextMode = null;
      npc.stayNextMode = null;
      npc.stayActive = null;
      npc.stayStarted = false;
      npc.movePath = null;
      npc.movingNow = false;
      markNpcCompleted(npc, 'wait');
      fireNpcEventRules(npc, ['npc_behavior_complete'], (rule, cfg) => !cfg.mode || G.normalizeNpcBehaviorMode(cfg.mode) === 'wait');
      if (nextMode) { startNpcBehaviorMode(npc, nextMode); return; }
      setNpcAiState(npc, 'arrived');
      recordNpcArrival(npc);
      fireNpcEventRules(npc, ['npc_arrived'], (rule, cfg) => !cfg.toPoint && !cfg.roomId && !cfg.surfaceId && (!cfg.mode || G.normalizeNpcBehaviorMode(cfg.mode) === 'wait'));
      updateDynamicNpcVisual(npc);
    }

    function stepRouteBehaviorNpc(npc, dt) {
      const beh = npc.behavior;
      const pts = beh.points || [];
      if (!pts.length) {
        npc.movingNow = false;
        setNpcAiState(npc, 'waiting', 'point_wait');
        updateDynamicNpcVisual(npc);
        return;
      }
      // Active stay first.
      if (npc.stayActive) {
        const stStatus = tickNpcStay(npc, dt);
        if (stStatus === 'switched') return;
        if (stStatus === 'staying') return;
        // stay finished:
        const stayNext = npc._lastStayNextMode || null;
        npc._lastStayNextMode = null;
        npc.routeIndex = (npc.routeIndex || 0) + 1;
        npc.movePath = null;
        if (stayNext) { startNpcBehaviorMode(npc, stayNext); return; }
        if (npc.routeIndex >= pts.length) { finishRouteNpcBehavior(npc); return; }
      }
      if (npc.routeIndex >= pts.length) { finishRouteNpcBehavior(npc); return; }

      // Advance through any already-reached non-stay waypoints (max pts.length hops per tick to avoid loops).
      let hops = 0;
      while (hops++ <= pts.length) {
        const wp = pts[npc.routeIndex];
        if (!wp) { finishRouteNpcBehavior(npc); return; }
        const distWp = Math.hypot(wp.x - npc.x, wp.z - npc.z);
        const dyWp = Math.abs((wp.y ?? npc.y) - npc.y);
        const isLast = npc.routeIndex >= pts.length - 1;
        const wpTol = isLast ? beh.arriveRadius : Math.min(Math.max(0.65, beh.arriveRadius * 0.75), 1.0);
        if (!(distWp <= wpTol && dyWp <= 2.2)) break;

        if (isLast) {
          finishRouteNpcBehavior(npc);
          return;
        }
        if (wp.stay) {
          npc.stayActive = { stay: wp.stay, wpIndex: npc.routeIndex };
          npc.stayStarted = false;
          const stStatus = tickNpcStay(npc, dt);
          if (stStatus === 'switched') return;
          if (stStatus === 'staying') return;
          const stayNext = npc._lastStayNextMode || null;
          npc._lastStayNextMode = null;
          npc.routeIndex += 1;
          npc.movePath = null;
          if (stayNext) { startNpcBehaviorMode(npc, stayNext); return; }
          if (npc.routeIndex >= pts.length) { finishRouteNpcBehavior(npc); return; }
          continue; // check next waypoint position next tick/loop
        }
        recordNpcArrival(npc);
        npc.routeIndex += 1;
        npc.movePath = null;
        if (npc.routeIndex >= pts.length) { finishRouteNpcBehavior(npc); return; }
      }

      const curWp = pts[npc.routeIndex];
      if (!curWp) { finishRouteNpcBehavior(npc); return; }

      // Player lag check for lead & escort.
      if (beh.mode === 'lead' || beh.mode === 'escort') {
        const pd = npcDistanceToPlayer(npc);
        if (beh.onPlayerLag === 'wait' && pd.d2 > beh.waitDistance) {
          npc.lagTime = (npc.lagTime || 0) + dt;
          npc.movePath = null;
          npc.movingNow = false;
          setNpcAiState(npc, 'waiting', 'player_lag');
          if (beh.lagTimeoutSec > 0 && npc.lagTime >= beh.lagTimeoutSec) { failNpcBehavior(npc, 'lag_timeout'); return; }
          updateDynamicNpcVisual(npc);
          return;
        }
        if (npc.waitReason === 'player_lag' && npc.lagTime > 0) {
          if (pd.d2 <= beh.resumeDistance || beh.onPlayerLag === 'continue') {
            npc.lagTime = 0;
            npc.movePath = null;
            setNpcAiState(npc, 'moving');
          } else {
            npc.lagTime += dt;
            if (beh.lagTimeoutSec > 0 && npc.lagTime >= beh.lagTimeoutSec) { failNpcBehavior(npc, 'lag_timeout'); return; }
            setNpcAiState(npc, 'waiting', 'player_lag');
            updateDynamicNpcVisual(npc);
            return;
          }
        }
      }

      moveNpcTowardWayPoint(npc, curWp, dt, 'moving');
    }

    function stepFollowBehaviorNpc(npc, dt) {
      const beh = npc.behavior;
      const pd = npcDistanceToPlayer(npc);
      if (npc.followActiveMove) {
        if (pd.d2 <= beh.followDistance && pd.dy < 1.8) {
          npc.followActiveMove = false;
          npc.movePath = null;
          npc.movingNow = false;
        }
      } else if (pd.d2 > beh.followDistance + 0.55 || pd.dy > 2.2) {
        npc.followActiveMove = true;
        npc.movePath = null;
        npc.repathTimer = 0;
      }
      if (!npc.followActiveMove) {
        setNpcAiState(npc, 'following');
        npc.blockedTime = 0;
        npc._blockedFired = false;
        if (pd.d2 > 0.2) npc.yaw = Math.atan2(pd.pz - npc.z, pd.px - npc.x);
        updateDynamicNpcVisual(npc);
        return;
      }

      // Follow movement (aiState stays 'following' unless pathing is blocked beyond threshold).
      if (!npc.movePath || npc.moveIdx >= npc.movePath.length) {
        if ((npc.navRetryCooldown || 0) <= 0) {
          const pr = computeNpcPathTo(npc, pd.px, pd.pz, pd.py, nearestFloorId(pd.py));
          if (pr.ok) {
            npc.movePath = pr.path;
            npc.moveIdx = pr.path.length > 1 ? 1 : 0;
            npc.followGoalPos = [pd.px, pd.pz];
            npc.lastMoveError = null;
          } else {
            npc.movePath = null;
            npc.lastMoveError = pr.reason || 'nav-unreachable';
            npc.navRetryCooldown = beh.repathIntervalSec;
          }
        }
      } else {
        // Periodic re-path while chasing moving player.
        npc.repathTimer = (npc.repathTimer || 0) - dt;
        const goalMoved = !npc.followGoalPos || Math.hypot(pd.px - npc.followGoalPos[0], pd.pz - npc.followGoalPos[1]) > 1.5;
        if (npc.repathTimer <= 0 && (goalMoved || pd.d2 > beh.followDistance * 2)) {
          const pr = computeNpcPathTo(npc, pd.px, pd.pz, pd.py, nearestFloorId(pd.py));
          npc.repathTimer = beh.repathIntervalSec;
          if (pr.ok) {
            npc.movePath = pr.path;
            npc.moveIdx = pr.path.length > 1 ? 1 : 0;
            npc.followGoalPos = [pd.px, pd.pz];
          }
        }
      }

      if (npc.movePath && npc.moveIdx < npc.movePath.length) {
        if (pd.d2 <= beh.followDistance && pd.dy < 1.8) {
          npc.followActiveMove = false;
          npc.movePath = null;
          npc.movingNow = false;
          setNpcAiState(npc, 'following');
          updateDynamicNpcVisual(npc);
          return;
        }
        const r = npcFollowPathStep(npc, dt);
        if (r === 'moved' || r === 'done') {
          npc.blockedTime = 0;
          npc._blockedFired = false;
          setNpcAiState(npc, 'following');
        } else if (r === 'blocked') {
          npc.movePath = null;
          npc.navRetryCooldown = 0.25;
          npc.blockedTime += dt;
          if (npc.blockedTime >= Math.max(0.8, beh.blockTimeoutSec * 0.6)) {
            enterNpcBlockedState(npc, npc.lastMoveError || 'follow_blocked', 0);
            if (!npc._blockedFired && npc.blockedTime >= beh.blockTimeoutSec) {
              npc._blockedFired = true;
              fireNpcEventRules(npc, ['npc_blocked'], (rule, cfg) => !cfg.reason || cfg.reason === npc.blockReason);
            }
          } else {
            setNpcAiState(npc, 'following');
          }
        }
      } else {
        npc.movingNow = false;
        if (pd.d2 > beh.followDistance + 0.8) {
          enterNpcBlockedState(npc, npc.lastMoveError || 'nav-unreachable', dt);
        } else {
          setNpcAiState(npc, 'following');
        }
      }
      updateDynamicNpcVisual(npc);
    }

    function stepWaitBehaviorNpc(npc, dt) {
      const beh = npc.behavior;
      const rawDef = (state.data?.enemies || []).find(e => e.id === npc.id) || {};
      const rawB = npc.runtimeBehaviorRaw || rawDef.behavior || {};
      const pts = beh.points || [];
      const target = pts.length ? pts[pts.length - 1] : { x: npc.x, z: npc.z, y: npc.y, floorId: npc.floorId };
      const approachDist = Number(rawB.approachDistance || rawB.playerApproachDistance || target.stay?.approachDistance || 0);
      if (approachDist > 0) {
        const pd = npcDistanceToPlayer(npc);
        if (pd.d2 <= approachDist) { completeWaitModeNpc(npc); return; }
      }

      if (!npc.waitArrivedAtPoint) {
        const distT = Math.hypot(target.x - npc.x, target.z - npc.z);
        const dyT = Math.abs((target.y ?? npc.y) - npc.y);
        if (distT <= beh.arriveRadius && dyT <= 2.2) {
          npc.waitArrivedAtPoint = true;
          npc.movePath = null;
          npc.movingNow = false;
          recordNpcArrival(npc);
          evalNpcSpatialArrivalRulesNow();
          const stayRaw = target.stay || rawB.stay || rawDef.behavior?.stay || null;
          const stayResolved = stayRaw ? G.resolveBehaviorStay(stayRaw) : null;
          if (stayResolved && (stayResolved.durationSec > 0 || stayResolved.waitFor || stayResolved.cutsceneId || stayResolved.nextMode)) {
            npc.stayNextMode = stayResolved.nextMode || null;
            npc.stayActive = { stay: stayResolved, isPointWait: true };
            npc.stayStarted = false;
            const stStatus = tickNpcStay(npc, dt);
            if (stStatus === 'switched') return;
            if (stStatus === 'done') completeWaitModeNpc(npc);
            return;
          }
          setNpcAiState(npc, 'waiting', 'point_wait');
          updateDynamicNpcVisual(npc);
          return;
        }
        moveNpcTowardWayPoint(npc, target, dt, 'moving');
        return;
      }

      if (npc.stayActive) {
        const stStatus = tickNpcStay(npc, dt);
        if (stStatus === 'switched') return;
        if (stStatus === 'staying') return;
        completeWaitModeNpc(npc);
        return;
      }
      setNpcAiState(npc, 'waiting', 'point_wait');
      updateDynamicNpcVisual(npc);
    }

    function startNpcBehaviorMode(npc, rawMode, extraParams = {}) {
      if (!npc || npc.hidden || !npc.alive) return { ok: false, message: 'NPC 当前不可用（未刷出或已死亡）' };
      const entLike = npcBehaviorLikeEntity(npc);
      const mergedRaw = { ...(npc.runtimeBehaviorRaw || entLike.behavior || {}) };
      const cleanExtra = {};
      for (const [k, v] of Object.entries(extraParams || {})) {
        if (k === 'type' || k === 'targetId' || k === 'behaviorPatch' || k === 'behavior') continue;
        if (v === undefined) continue;
        cleanExtra[k] = v;
      }
      Object.assign(mergedRaw, cleanExtra);
      if (extraParams?.behavior && typeof extraParams.behavior === 'object') Object.assign(mergedRaw, extraParams.behavior);
      if (extraParams?.behaviorPatch && typeof extraParams.behaviorPatch === 'object') Object.assign(mergedRaw, extraParams.behaviorPatch);
      const modeArg = rawMode || cleanExtra.mode || mergedRaw.mode || 'idle';
      mergedRaw.mode = modeArg;
      if (extraParams?.routePoints === null || extraParams?.clearRoute === true) mergedRaw.routePoints = [];
      if (extraParams?.routeId === null) { delete mergedRaw.routeId; }

      const resolved = G.resolveNpcBehavior ? G.resolveNpcBehavior({ ...entLike, behavior: mergedRaw }, state.data, null) : null;
      npc.runtimeBehaviorRaw = mergedRaw;
      npc.behavior = resolved || { mode: G.normalizeNpcBehaviorMode(modeArg) || 'idle', points: [], speed: npc.speed };
      npc.behaviorMode = npc.behavior.mode;
      npc.speed = npc.behavior.speed || npc.speed || 3.2;
      npc.faction = extraParams.faction && G.NPC_FACTIONS?.includes(extraParams.faction) ? extraParams.faction : npc.faction;
      npc.paused = false;
      npc.pausedMode = null;
      npc.failedReason = null;
      npc.behaviorTime = 0;
      npc.lagTime = 0;
      npc.blockedTime = 0;
      npc._blockedFired = false;
      npc.repathTimer = 0;
      npc.navRetryCooldown = 0;
      npc.stayActive = null;
      npc.stayStarted = false;
      npc.stayNextMode = null;
      npc.movePath = null;
      npc.moveIdx = 0;
      npc.movingNow = false;
      npc.routeIndex = 0;
      npc.followActiveMove = false;
      npc.followGoalPos = null;
      npc.waitArrivedAtPoint = false;
      npc.externalMove = false;
      npc.escortActive = npc.behaviorMode === 'escort';
      if (npc.escortActive) {
        npc.escortCompleted = false;
      }
      clearNpcRelatedStoryFailures(npc.id);

      // Align routeIndex past any initial waypoints we already stand on (but not final point if multiple remain? step handles).
      if (npc.behaviorMode === 'idle') {
        setNpcAiState(npc, 'idle');
      } else if (npc.behaviorMode === 'follow') {
        setNpcAiState(npc, 'following');
      } else if (npc.behaviorMode === 'wait') {
        setNpcAiState(npc, 'moving');
      } else {
        setNpcAiState(npc, 'moving');
      }
      updateDynamicNpcVisual(npc);
      return { ok: true, message: `🎬 ${npc.name} → ${npcAiModeLabel(npc.behaviorMode)}（${npc.aiStateLabel || npc.aiState}）` };
    }

    function npcAiModeLabel(m) {
      return ({ idle: '待命', lead: '带路', follow: '跟随玩家', wait: '定点等待', escort: '护送', patrol: '巡逻' })[m] || m || '默认';
    }

    function controlNpcBehavior(act, op) {
      const npc = gl.playtest.npcs.get(act.targetId);
      if (!npc) return { ok: false, message: `⚠ NPC 行为指令目标不存在：${act.targetId}` };
      if (op === 'pause') {
        if (npc.paused) return { ok: true, message: `⏸ ${npc.name} 已处于暂停` };
        npc.paused = true;
        npc.pausedMode = npc.behaviorMode;
        npc.movePath = null;
        npc.movingNow = false;
        npc.alerted = false;
        setNpcAiState(npc, 'idle');
        updateDynamicNpcVisual(npc);
        return { ok: true, message: `⏸ 暂停 ${npc.name} 的行动` };
      }
      if (op === 'resume') {
        const wasPaused = npc.paused;
        npc.paused = false;
        npc.pausedMode = null;
        if (npc.behavior) {
          if (npc.aiState === 'failed' && npc.alive) {
            const cfgMode = npc.behaviorMode || 'lead';
            return startNpcBehaviorMode(npc, cfgMode, {});
          }
          if (npc.aiState === 'arrived') {
            const nextMode = npc.behavior.nextMode || npc.behaviorMode || 'lead';
            return startNpcBehaviorMode(npc, nextMode, {});
          }
          npc.movePath = null;
          npc.navRetryCooldown = 0;
          setNpcAiState(npc, npc.behaviorMode === 'follow' ? 'following' : (npc.behaviorMode === 'idle' ? 'idle' : 'moving'));
          updateDynamicNpcVisual(npc);
          return { ok: true, message: `▶ 恢复 ${npc.name} 的${npcAiModeLabel(npc.behaviorMode)}行为` };
        }
        // Legacy NPC resume: resume patrol if configured.
        if (npc.autoPatrol && npc.patrolPoint) {
          dispatchNpcMove(npc, npc.patrolPoint[0], npc.patrolPoint[1], npc.patrolFloorId || npc.floorId, { patrol: npc.patrolLoop !== false });
        }
        return { ok: true, message: `▶ 恢复 ${npc.name} 行动` };
      }
      // 'set' or 'start'
      const explicitMode = act.mode || act.behaviorMode || act.behaviorPatch?.mode || act.behavior?.mode || null;
      if (op === 'start' && !explicitMode && !Object.keys(act).some(k => !['type', 'targetId', 'session_context'].includes(k))) {
        // start_npc_behavior with only targetId: start NPC's own configured behavior from start.
        return startNpcBehaviorMode(npc, npc.behavior?.mode || 'idle', {});
      }
      const mode = explicitMode || npc.behaviorMode || npc.behavior?.mode || 'lead';
      return startNpcBehaviorMode(npc, mode, act);
    }

    // Spatial-filtered npc_arrived triggers (evaluate for any NPC even outside behavior mode, once per tick).
    function evalNpcSpatialArrivalRulesNow() {
      const rules = npcOrchestrationRules().filter(r => r.triggerType === 'npc_arrived');
      if (!rules.length) return;
      if (!gl.playtest.npcArrivedInside) gl.playtest.npcArrivedInside = new Set();
      for (const rule of rules) {
        const cfg = rule.triggerConfig || {};
        const hasSpatial = Boolean(cfg.toPoint || cfg.roomId || cfg.surfaceId);
        if (!hasSpatial) continue;
        for (const fid of rule.from || []) {
          const npc = gl.playtest.npcs.get(fid);
          if (!npc) continue;
          const key = rule.id + ':' + fid;
          let nowIn = false;
          if (npc.alive && !npc.hidden && (!cfg.mode || G.normalizeNpcBehaviorMode(cfg.mode) === npc.behaviorMode)) {
            nowIn = true;
            if (cfg.toPoint) {
              const rad = Number(cfg.radius) > 0 ? Number(cfg.radius) : (npc.behavior?.arriveRadius || 2.0);
              nowIn = nowIn && Math.hypot(npc.x - Number(cfg.toPoint[0]), npc.z - Number(cfg.toPoint[1])) <= rad;
              if (cfg.toPoint.length >= 3 && Number.isFinite(Number(cfg.toPoint[2]))) nowIn = nowIn && Math.abs(npc.y - Number(cfg.toPoint[2])) <= 2.2;
            }
            if (cfg.roomId) {
              const hitRm = findRoomIdAt(npc.x, npc.z, npc.floorId) || npc.roomId;
              nowIn = nowIn && hitRm === cfg.roomId;
            }
            if (cfg.surfaceId) {
              const g = npcGroundHeightAt(npc.x, npc.z, npc.y);
              const sid = g?.surfaceId || npc.groundSurfaceId;
              nowIn = nowIn && sid === cfg.surfaceId;
            }
          }
          const wasIn = gl.playtest.npcArrivedInside.has(key);
          if (nowIn && !wasIn) {
            gl.playtest.npcArrivedInside.add(key);
            recordNpcArrival(npc);
            gl.playtest.activated.add(fid);
            checkRuleConditionAndFire(rule);
          } else if (!nowIn && wasIn) {
            gl.playtest.npcArrivedInside.delete(key);
            if (rule.triggerConfig?.repeatable) {
              gl.playtest.firedRules.delete(rule.id);
              gl.playtest.activated.delete(fid);
            }
          }
        }
      }
    }

    function tickNpcRangeTriggers() {
      const rules = npcOrchestrationRules().filter(r => r.triggerType === 'npc_follow_range_enter' || r.triggerType === 'npc_follow_range_leave');
      if (!rules.length) return;
      if (!gl.playtest.npcRangePrev) gl.playtest.npcRangePrev = new Map();
      const py = gl.walkState.footY, px = gl.cam.x, pz = -gl.cam.z;
      for (const rule of rules) {
        const cfg = rule.triggerConfig || {};
        for (const fid of rule.from || []) {
          const npc = gl.playtest.npcs.get(fid);
          if (!npc) continue;
          const defDist = npc.behavior?.followRange || (npc.behavior?.mode === 'wait' ? (npc.behavior?.waitDistance || 10) : 12);
          const range = Number(cfg.distance) > 0 ? Number(cfg.distance) : (Number(cfg.radius) > 0 ? Number(cfg.radius) : defDist);
          const dist = Math.hypot(px - npc.x, pz - npc.z);
          const inRange = npc.alive && !npc.hidden && dist <= range && Math.abs(py - npc.y) <= 4.5;
          const cond = rule.triggerType === 'npc_follow_range_enter' ? inRange : (npc.alive && !npc.hidden && !inRange);
          const key = rule.id + ':' + fid;
          if (!gl.playtest.npcRangePrev.has(key)) {
            // Initialize baseline without firing a spurious trigger at t=0.
            gl.playtest.npcRangePrev.set(key, cond);
            if (cond) gl.playtest.activated.add(fid);
            continue;
          }
          const was = gl.playtest.npcRangePrev.get(key);
          if (cond !== was) {
            gl.playtest.npcRangePrev.set(key, cond);
            if (cond) {
              gl.playtest.activated.add(fid);
              checkRuleConditionAndFire(rule);
            } else {
              gl.playtest.activated.delete(fid);
              if (rule.triggerConfig?.repeatable) gl.playtest.firedRules.delete(rule.id);
            }
          }
        }
      }
    }

    function stepNpcOrchestrated(npc, dt) {
      const data = state.data;
      if (!npc.behavior) return;
      if (!npc.alive) {
        handleNpcDeathOrchestration(npc);
        updateDynamicNpcVisual(npc);
        return;
      }
      if (npc.paused) {
        npc.movingNow = false;
        setNpcAiState(npc, 'idle');
        updateDynamicNpcVisual(npc);
        return;
      }
      // During non-preview real-time cutscenes, NPC behavior movement pauses (cutscene tracks control transforms cleanly).
      if (gl.cutscene.active && !npc.stayActive) {
        npc.movingNow = false;
        updateDynamicNpcVisual(npc);
        return;
      }
      npc.navRetryCooldown = Math.max(0, (npc.navRetryCooldown || 0) - dt);
      npc.repathTimer = Math.max(0, (npc.repathTimer || 0) - dt);

      if (npc.aiState === 'failed') { npc.movingNow = false; updateDynamicNpcVisual(npc); return; }
      if (npc.aiState === 'arrived') { npc.movingNow = false; updateDynamicNpcVisual(npc); return; }

      npc.behaviorTime = (npc.behaviorTime || 0) + dt;
      const beh = npc.behavior;
      if (beh.timeoutSec > 0 && npc.behaviorTime > beh.timeoutSec) {
        if (beh.onTimeout === 'wait') {
          npc.movePath = null; npc.movingNow = false;
          setNpcAiState(npc, 'waiting', 'timeout_wait');
          updateDynamicNpcVisual(npc);
          return;
        }
        failNpcBehavior(npc, 'timeout');
        return;
      }

      if (npc.behaviorMode === 'idle') {
        npc.movePath = null; npc.movingNow = false;
        setNpcAiState(npc, 'idle');
        updateDynamicNpcVisual(npc);
        return;
      }
      if (npc.behaviorMode === 'patrol') {
        const loopPts = (beh.points && beh.points.length) ? beh.points : (npc.homePt ? [{ x: npc.homePt[0], z: npc.homePt[1], y: npc.homePt[2], floorId: npc.homePt[3] }] : []);
        if (!loopPts.length) { setNpcAiState(npc, 'idle'); updateDynamicNpcVisual(npc); return; }
        const idx = ((npc.routeIndex || 0) % loopPts.length);
        const wp = loopPts[idx];
        if (Math.hypot(wp.x - npc.x, wp.z - npc.z) <= Math.max(0.5, beh.arriveRadius) && Math.abs((wp.y ?? npc.y) - npc.y) <= 2.0) {
          npc.routeIndex = (idx + 1) % loopPts.length;
          npc.movePath = null;
        }
        moveNpcTowardWayPoint(npc, loopPts[npc.routeIndex % loopPts.length], dt, 'moving');
        return;
      }
      if (npc.behaviorMode === 'follow') stepFollowBehaviorNpc(npc, dt);
      else if (npc.behaviorMode === 'wait') stepWaitBehaviorNpc(npc, dt);
      else stepRouteBehaviorNpc(npc, dt); // lead & escort
    }


    function stepPlaytest(dt = 1 / 60, moveDirWorld = null) {
      if (!state.data || !isWalk()) return;
      initPlaytest(false);
      gl.playtest.blockerMemo = new Map();
      gl.playtest._npcSimTick = (gl.playtest._npcSimTick || 0) + 1;
      tickDialogue(dt);
      gl.playtest.navBudget = 2;
      const data = state.data;
      const pm = activePlayerMetrics();
      let needsDraw = false;
      if (syncStatefulCratesAfterStateChange()) needsDraw = true;

      const prevPx = gl.player.x, prevPz = gl.player.z;
      // 0. Fixed-timestep physics accumulator (guarantees identical horizontal + vertical jump/climb/fall across 30/60/120fps!)
      const fixedDt = 1 / (pm.jump.fixedTickHz || 60);
      if (dt > 0) {
        const dirLen = Array.isArray(moveDirWorld) ? Math.hypot(moveDirWorld[0] || 0, moveDirWorld[1] || 0) : 0;
        const dirUnit = dirLen > 1e-6 ? [moveDirWorld[0] / dirLen, moveDirWorld[1] / dirLen] : null;
        gl.walkState.physAccum = Math.min(0.12, gl.walkState.physAccum + dt);
        while (gl.walkState.physAccum >= fixedDt - 1e-6) {
          const spd = dirUnit ? walkSpeed() : 0;
          const horizStep = dirUnit && spd > 0 ? [dirUnit[0] * spd * fixedDt, dirUnit[1] * spd * fixedDt] : null;
          if (stepPhysicsFixed(fixedDt, horizStep)) needsDraw = true;
          gl.walkState.physAccum -= fixedDt;
        }
      }

      const px = gl.cam.x, pz = -gl.cam.z, py = gl.walkState.footY;
      const rules = G.collectTriggerRules ? G.collectTriggerRules(data) : [];
      let meterPrompt = null; // Capture or stealth live progress bar
      let anyPlateChanged = false;

      // 1. Evaluate spatial / continuous triggers
      for (const rule of rules) {
        const tType = rule.triggerType;
        if (tType === 'pressure_plate') {
          const pCfg = G.normalizePressurePlateConfig(rule.triggerConfig);
          const mergedCfg = { ...rule.triggerConfig, ...pCfg };
          for (const fid of rule.from) {
            if (!isPlateSource(fid, rule)) continue; // Mixed AND rules: interaction switches activate via F key!
            const src = ctx.entityById?.(fid);
            const phys = src?._type === 'object'
              ? evaluatePressurePlatePhysical(src, mergedCfg, px, pz, py)
              : { pressed: sourceContainsPlayer(src, px, pz, py, Number(rule.triggerConfig?.radius) || 1.5), playerOn: true, cratesOn: [], totalWeight: pCfg.playerWeight };
            gl.playtest.platePhysical.set(fid, phys);
            const visualPlate = gl.dyn.plates.get(fid);
            if (visualPlate) {
              const y = phys.pressed ? -0.04 : 0;
              if (visualPlate.mesh.position.y !== y) {
                visualPlate.mesh.position.y = y;
                if (visualPlate.mesh.castShadow && gl.sunShadow) gl.sunShadow.needsUpdate = true;
                needsDraw = true;
              }
              visualPlate.mesh.material.color.set(phys.pressed ? 0x36c28f : color3d(visualPlate.baseColor, '#d98a2b'));
            }
            const key = `${rule.id}:${fid}`;
            const wasPhys = gl.playtest.platePrevPhysical.get(key) === true;
            const prevLog = gl.playtest.plateLogical.get(key) === true;
            const lockedNonRepeatable = rule.triggerConfig?.repeatable === false && gl.playtest.plateEverTriggered.has(rule.id);
            let nextLog = prevLog;
            if (pCfg.plateMode === 'hold') {
              nextLog = (lockedNonRepeatable && !prevLog) ? false : phys.pressed;
            } else if (pCfg.plateMode === 'latch') {
              if (phys.pressed) nextLog = true;
            } else if (pCfg.plateMode === 'toggle') {
              // Toggle ONLY on rising edge (!wasPhys && phys.pressed)!
              if (!wasPhys && phys.pressed && !lockedNonRepeatable) nextLog = !prevLog;
            }
            gl.playtest.platePrevPhysical.set(key, phys.pressed);
            if (nextLog !== prevLog) {
              gl.playtest.plateLogical.set(key, nextLog);
              anyPlateChanged = true;
              if (nextLog) gl.playtest.activated.add(fid);
              else gl.playtest.activated.delete(fid);
            }
          }
          const ruleNowActive = isRuleCurrentlySatisfied(rule);
          const ruleWasActive = gl.playtest.ruleWasActive.get(rule.id) === true;
          gl.playtest.ruleWasActive.set(rule.id, ruleNowActive);
          if (ruleNowActive && !ruleWasActive) {
            anyPlateChanged = true;
            gl.playtest.firedRules.add(rule.id);
            gl.playtest.plateEverTriggered.add(rule.id);
            const pDelay = Number(rule.triggerConfig?.delaySec) > 0 ? Number(rule.triggerConfig.delaySec) : 0;
            if (pDelay > 0) {
              if (!gl.playtest.pendingDelays.some(d => d.isPlateTarget && d.rule.id === rule.id)) {
                gl.playtest.pendingDelays.push({ rule, remaining: pDelay, isPlateTarget: true });
                showPlaytestBanner(`⏱ ${rule.name} 将在 ${pDelay.toFixed(1)}s 后触发…`, false);
              }
            } else {
              gl.playtest.plateDelayDone.add(rule.id);
            }
            // Fire any attached scripted actions (show_message / move_npc / spawn_npc / teleport_player)
            if (rule.actions && rule.actions.length) {
              const actionsOnlyRule = { ...rule, to: [] };
              scheduleOrFireRule(actionsOnlyRule);
            }
          } else if (!ruleNowActive && ruleWasActive) {
            anyPlateChanged = true;
            gl.playtest.plateDelayDone.delete(rule.id);
            gl.playtest.pendingDelays = gl.playtest.pendingDelays.filter(d => !(d.isPlateTarget && d.rule.id === rule.id));
            if (pCfg.plateMode !== 'latch') gl.playtest.firedRules.delete(rule.id);
          }
        } else if (tType === 'enter_zone') {
          const radius = Number(rule.triggerConfig?.radius) || 1.8;
          for (const fid of rule.from) {
            const src = ctx.entityById?.(fid);
            const nowIn = sourceContainsPlayer(src, px, pz, py, radius);
            const key = `${rule.id}:${fid}`;
            const wasIn = gl.playtest.insideSources.has(key);
            if (nowIn) {
              gl.playtest.insideSources.add(key);
              if (!wasIn) {
                gl.playtest.activated.add(fid);
                if (rule.triggerConfig?.repeatable) gl.playtest.firedRules.delete(rule.id);
                checkRuleConditionAndFire(rule);
              }
            } else if (wasIn) {
              gl.playtest.insideSources.delete(key);
            }
          }
        } else if (tType === 'capture_point') {
          if (!rule.triggerConfig?.repeatable && gl.playtest.firedRules.has(rule.id)) continue;
          const radius = Number(rule.triggerConfig?.radius) || 2.2;
          const holdSec = Math.max(0.5, Number(rule.triggerConfig?.holdSec) || 2.5);
          let inside = false;
          let srcName = rule.name;
          for (const fid of rule.from) {
            const src = ctx.entityById?.(fid);
            if (sourceContainsPlayer(src, px, pz, py, radius)) {
              inside = true;
              srcName = src?.name || fid;
              break;
            }
          }
          const prev = gl.playtest.progress.get(rule.id) || 0;
          const next = inside ? Math.min(holdSec, prev + dt) : Math.max(0, prev - dt * 0.5);
          gl.playtest.progress.set(rule.id, next);
          if (inside && next < holdSec) {
            meterPrompt = {
              kind: 'capture',
              label: `⏱ 占点读条 · ${srcName} (${Math.round((next / holdSec) * 100)}%)`,
              progress01: next / holdSec,
            };
          } else if (inside && next >= holdSec) {
            for (const fid of rule.from) gl.playtest.activated.add(fid);
            checkRuleConditionAndFire(rule);
            if (rule.triggerConfig?.repeatable) {
              gl.playtest.progress.set(rule.id, 0);
              gl.playtest.firedRules.delete(rule.id);
            }
          }
        } else if (tType === 'stealth_sight') {
          if (!rule.triggerConfig?.repeatable && gl.playtest.firedRules.has(rule.id)) continue;
          const holdSec = Math.max(0.4, Number(rule.triggerConfig?.holdSec) || 1.2);
          let spotted = false;
          let spotterName = rule.name;
          for (const fid of rule.from) {
            const src = ctx.entityById?.(fid);
            if (!src) continue;
            const sight = G.resolveEnemySight
              ? G.resolveEnemySight(src, rule)
              : { range: Number(src.sightRange) || Number(rule.triggerConfig?.sightRange) || 8.0, halfAngleRad: ((Number(src.sightAngle) || Number(rule.triggerConfig?.sightAngle) || 65) * Math.PI) / 360, yaw: ((Number.isFinite(src.facing) ? src.facing : 0) * Math.PI) / 180 };
            let ox, oz, oy, floorId, yaw;
            if (src._type === 'enemy') {
              const npc = gl.playtest.npcs.get(fid);
              if (!npc || !npc.alive || npc.hidden || npc.faction !== 'hostile') continue;
              ox = npc.x; oz = npc.z; oy = npc.y; floorId = npc.floorId; yaw = npc.yaw;
              spotterName = npc.name;
            } else {
              const a = planAnchorFor(src);
              if (!a) continue;
              [ox, oz, oy, floorId] = a;
              yaw = sight.yaw;
              spotterName = src.name || fid;
            }
            if (Math.abs(py - oy) > 2.2) continue;
            const range = sight.range;
            const halfAngle = sight.halfAngleRad;
            const dx = px - ox, dz = pz - oz;
            const dist = Math.hypot(dx, dz);
            if (dist <= range && dist > 0.05) {
              const fx = Math.cos(yaw), fz = Math.sin(yaw);
              const cosA = (dx * fx + dz * fz) / dist;
              if (cosA >= Math.cos(halfAngle) && hasLineOfSight(ox, oz, px, pz, floorId)) {
                spotted = true;
                break;
              }
            }
          }
          const prev = gl.playtest.progress.get(rule.id) || 0;
          const next = spotted ? Math.min(holdSec, prev + dt) : Math.max(0, prev - dt * 0.9);
          gl.playtest.progress.set(rule.id, next);
          if (next > 0.01 && next < holdSec) {
            meterPrompt = {
              kind: 'stealth',
              label: `👁 潜行暴露 · ${spotterName} (${Math.round((next / holdSec) * 100)}%)`,
              progress01: next / holdSec,
            };
          } else if (spotted && next >= holdSec) {
            for (const fid of rule.from) gl.playtest.activated.add(fid);
            checkRuleConditionAndFire(rule);
            if (rule.triggerConfig?.repeatable) {
              gl.playtest.progress.set(rule.id, 0);
              gl.playtest.firedRules.delete(rule.id);
            }
          }
        }
      }

      // 2. Tick delayed triggers
      if (gl.playtest.pendingDelays.length && dt > 0) {
        const keep = [];
        for (const item of gl.playtest.pendingDelays) {
          item.remaining -= dt;
          if (item.remaining <= 0) {
            if (item.isPlateTarget) {
              gl.playtest.plateDelayDone.add(item.rule.id);
              anyPlateChanged = true;
            } else {
              executeRuleNow(item.rule, { revert: false });
            }
          } else keep.push(item);
        }
        gl.playtest.pendingDelays = keep;
      }

      // 3. Animate moving / patrolling / alerted NPCs along their validated A* paths
      if (dt > 0) {
        let npcNavCache = null;
        for (const npc of gl.playtest.npcs.values()) {
          if (!npc.alive || npc.hidden) continue;
          if (npc.behavior) {
            const talking = gl.playtest.activeDialogue;
            if (!talking || talking.walkAndTalk || talking.speakerId!==npc.id) stepNpcOrchestrated(npc, dt);
            needsDraw = true;
            continue;
          }
          if (!npc.movePath || npc.moveIdx >= npc.movePath.length) continue;
          const wp = npc.movePath[npc.moveIdx];
          const prevWp = npc.movePath[Math.max(0, npc.moveIdx - 1)];
          const dx = wp.x - npc.x, dz = wp.z - npc.z;
          const dist = Math.hypot(dx, dz);
          const step = npc.speed * dt;
          const isStairSeg = wp.via === 'stair' || prevWp?.via === 'stair' || wp.via === 'stair-exit' || prevWp?.via === 'stair-entry'
            || wp.via === 'ladder' || prevWp?.via === 'ladder' || wp.via === 'ladder-exit' || prevWp?.via === 'ladder-entry';

          let nextX, nextZ, nextY, arrivedWp = false;
          if (dist <= Math.max(0.18, step)) {
            nextX = wp.x;
            nextZ = wp.z;
            nextY = Number.isFinite(wp.y) ? wp.y : npc.y;
            arrivedWp = true;
          } else {
            nextX = npc.x + (dx / dist) * step;
            nextZ = npc.z + (dz / dist) * step;
            const frac = Math.min(1, step / dist);
            nextY = Number.isFinite(wp.y) ? (npc.y + (wp.y - npc.y) * frac) : npc.y;
          }

          // Runtime obstacle guard (e.g., door or solid gate closed mid-walk): re-route or halt, never clip through walls!
          if (!isStairSeg && (!wp.floorId || wp.floorId === npc.floorId)) {
            if (!npcNavCache) npcNavCache = buildStairRamps();
            if (isNpcSegmentBlocked(npc.x, npc.z, nextX, nextZ, npc.y, npcNavCache)) {
              const curDest = npc.movePath[npc.movePath.length - 1];
              const reroute = curDest
                ? dispatchNpcMove(npc, curDest.x, curDest.z, curDest.floorId || npc.floorId, {
                    patrol: npc.patrol,
                    preservePatrolEndpoints: Boolean(npc.patrol && npc.patrolTargetPt),
                    patrolLeg: npc.patrolLeg,
                  })
                : { ok: false, message: '路径被阻挡' };
              if (!reroute?.ok) {
                showPlaytestBanner(`⚠ ${npc.name} 前方路径被墙体或障碍物阻挡，已停止移动`, true);
              }
              updateDynamicNpcVisual(npc);
              needsDraw = true;
              continue;
            }
          }

          if (dist > 0.02) npc.yaw = Math.atan2(dz, dx);
          npc.x = nextX;
          npc.z = nextZ;
          npc.y = nextY;
          syncNpcLocation(npc, arrivedWp ? wp.floorId : null);

          if (arrivedWp) {
            npc.moveIdx += 1;
            if (npc.moveIdx >= npc.movePath.length) {
              if (npc.patrol && npc.homePt && npc.patrolTargetPt) {
                const nextLeg = npc.patrolLeg === 'to_goal' ? 'to_home' : 'to_goal';
                const tgt = nextLeg === 'to_home' ? npc.homePt : npc.patrolTargetPt;
                const sameSpot = Math.hypot(tgt[0] - npc.x, tgt[1] - npc.z) <= 0.15 && (!tgt[3] || tgt[3] === npc.floorId);
                if (sameSpot) {
                  npc.movePath = null;
                  npc.moveIdx = 0;
                  npc.patrol = false;
                  npc.patrolLeg = null;
                } else {
                  const res = dispatchNpcMove(npc, tgt[0], tgt[1], tgt[3], {
                    patrol: true,
                    preservePatrolEndpoints: true,
                    patrolLeg: nextLeg,
                  });
                  if (!res?.ok) {
                    showPlaytestBanner(`⚠ ${npc.name} 巡逻返程路径被阻挡，已停止巡逻`, true);
                  }
                }
              } else {
                npc.movePath = null;
                npc.moveIdx = 0;
                npc.patrolLeg = null;
              }
            }
          }
          updateDynamicNpcVisual(npc);
          needsDraw = true;
        }
      }
      // Passive NPC-driven triggers (spatial npc_arrived & follow-range enter/leave) evaluated for all NPCs.
      evalNpcSpatialArrivalRulesNow();
      tickNpcRangeTriggers();

      // 1b. Declarative multi-source AND/OR target recomputation for pressure plates
      if (anyPlateChanged) {
        recomputePressurePlateTargets(rules);
        needsDraw = true;
      }

      // 4. Update #gl3dPrompt (ladder active > stealth > capture > nearest [F] switch/enemy > [E] ladder > [E] climb > [G] crate)
      let bestInteract = null;
      if (gl.walkState.ladder) {
        bestInteract = {
          kind: 'ladder_dismount',
          keycap: 'E',
          label: `脱离梯子 · ${gl.walkState.ladder.name}（W/S 控制上下）`,
        };
      } else {
        bestInteract = !meterPrompt ? findBestWalkInteraction() : null;
      }
      if (!meterPrompt && !bestInteract) {
        if (gl.playtest.carriedCrateId) {
          const cr = gl.playtest.crates.get(gl.playtest.carriedCrateId);
          bestInteract = { kind: 'crate_drop', keycap: 'G', label: `放下 ${cr?.name || '箱子'}` };
        } else {
          const ladderCand = findBestLadderCandidate();
          const nearCr = findNearestGrabbableCrate();
          const climbCand = findBestClimbCandidate();
          if (ladderCand) {
            const L = ladderCand.lad;
            const span = L.isCrossFloor
              ? (ladderCand.dir > 0 ? `${L.lowFloorId} → ${L.upperFloorId}` : `${L.upperFloorId} → ${L.lowFloorId}`)
              : `${ladderCand.dir > 0 ? '+' : '-'}${L.height.toFixed(1)}m`;
            bestInteract = {
              kind: 'ladder',
              entityId: L.id,
              keycap: 'E',
              label: `${ladderCand.dir > 0 ? '攀爬向上' : '沿梯向下'} · ${L.name}（${span}）`,
            };
          } else if (climbCand?.eval?.ok) {
            bestInteract = { kind: 'climb', keycap: 'E', label: `攀爬 · ${climbCand.label} (+${climbCand.eval.deltaY.toFixed(1)}m)` };
          } else if (nearCr && ((nearCr.caps?.canCarry || nearCr.caps?.canPush) || (!nearCr.caps && (nearCr.crate.cfg.carryable || nearCr.crate.cfg.pushable)))) {
            const canC = nearCr.caps ? nearCr.caps.canCarry : nearCr.crate.cfg.carryable;
            const canP = nearCr.caps ? nearCr.caps.canPush : nearCr.crate.cfg.pushable;
            bestInteract = {
              kind: 'crate_grab',
              keycap: canC ? 'G' : 'WASD',
              label: canC
                ? (canP
                  ? `搬运 ${nearCr.crate.name} (${nearCr.crate.weight}kg) · 或推`
                  : `搬运 ${nearCr.crate.name} (${nearCr.crate.weight}kg · 不可推动)`)
                : `推动重型箱 ${nearCr.crate.name} (${nearCr.crate.weight}kg · 不可搬运)`,
            };
          }
        }
      }
      const prompt = meterPrompt || bestInteract || null;
      gl.playtest.activePrompt = prompt;
      const promptEl = $('gl3dPrompt');
      if (promptEl) {
        if (!prompt) {
          hudFlag(promptEl,'hidden',true);
        } else {
          hudFlag(promptEl,'hidden',false);
          promptEl.classList.toggle('is-kill', prompt.kind === 'kill');
          promptEl.classList.toggle('is-stealth', prompt.kind === 'stealth');
          if (prompt.progress01 !== undefined) {
            const pct = Math.max(0, Math.min(100, Math.round(prompt.progress01 * 100)));
            setHudMarkup(promptEl,`<span>${esc(prompt.label)}</span><div class="wb-gl-prog"><i style="width:${pct}%"></i></div>`);
          } else {
            setHudMarkup(promptEl,`<span><span class="wb-keycap">${esc(prompt.keycap)}</span>${esc(prompt.label)}</span>`);
          }
        }
      }

      // 5. Next-Gen Systems Tick: Cutscene Sequencer, ARPG Combat, Story Nodes, Procedural Art/VFX & Player Proxy
      gl.animClock += dt;
      recordTelemetry(dt);
      if (gl.artRuntime) {
        gl.artRuntime.update(dt, gl.animClock);
        needsDraw = true;
      }
      if (gl.vfxRuntime) {
        gl.vfxRuntime.update(dt);
        needsDraw = true;
      }
      if (gl.cutscene.active) {
        stepCutscene(dt);
        needsDraw = true;
      } else {
        gl.player.playTimeSec += dt;
        // Click-to-move path following in Isometric ARPG mode (uses unified multi-layer A* pathfinding!)
        if (gl.playCamMode === 'isometric_arpg' && (gl.player.clickPath?.length || gl.player.clickTarget) && !moveDirWorld && !gl.walkState.climbing && !gl.walkState.ladder) {
          let ct = null;
          if (Array.isArray(gl.player.clickPath) && gl.player.clickPath.length) {
            const wp = gl.player.clickPath[0];
            ct = [wp.x, wp.z];
          } else if (gl.player.clickTarget) {
            ct = gl.player.clickTarget;
          }
          if (ct) {
            const dx = ct[0] - gl.cam.x, dz = ct[1] - (-gl.cam.z);
            const dist = Math.hypot(dx, dz);
            const reachTol = (gl.player.clickPath && gl.player.clickPath.length > 1) ? 0.52 : 0.35;
            if (dist < reachTol) {
              if (gl.player.clickPath?.length) {
                gl.player.clickPath.shift();
                if (!gl.player.clickPath.length) { gl.player.clickPath = null; gl.player.clickTarget = null; }
              } else {
                gl.player.clickTarget = null;
              }
            } else {
              const spd = walkSpeed() * dt;
              const step = Math.min(dist, spd);
              const wx = (dx / dist) * step, wz = -(dz / dist) * step;
              const preX = gl.cam.x, preZ = -gl.cam.z;
              stepWalkCapsule(wx, wz);
              if (Math.hypot(gl.cam.x - preX, (-gl.cam.z) - preZ) < step * 0.12) {
                gl.player.clickTarget = null;
                gl.player.clickPath = null;
              } else {
                gl.cam.yaw = Math.atan2(dz, -dx);
                gl.player.yaw = gl.cam.yaw;
              }
              needsDraw = true;
            }
          }
        }
        // Dodge roll dash impulse
        if (gl.player.dodgeTimer > 0) {
          const prevT = gl.player.dodgeTimer;
          gl.player.dodgeTimer = Math.max(0, gl.player.dodgeTimer - dt);
          const dur = Math.max(0.08, gl.player.dodgeDuration || 0.28);
          const dashSpd = (gl.combat.dodgeDistance || 3.4) / dur;
          stepWalkCapsule(gl.player.dodgeDirX * dashSpd * Math.min(dt, prevT), gl.player.dodgeDirZ * dashSpd * Math.min(dt, prevT));
          needsDraw = true;
        }
        if (gl.player.dodgeCooldown > 0) gl.player.dodgeCooldown = Math.max(0, gl.player.dodgeCooldown - dt);
        if (gl.player.attackTimer > 0) { gl.player.attackTimer = Math.max(0, gl.player.attackTimer - dt); needsDraw = true; }
        if (gl.player.attackCooldown > 0) gl.player.attackCooldown = Math.max(0, gl.player.attackCooldown - dt);
        if (gl.player.invulnTimer > 0) gl.player.invulnTimer = Math.max(0, gl.player.invulnTimer - dt);
        if (gl.player.hitFlash > 0) { gl.player.hitFlash = Math.max(0, gl.player.hitFlash - dt); needsDraw = true; }

        if (moveDirWorld && gl.playCamMode === 'isometric_arpg') {
          gl.player.clickTarget = null;
          gl.player.clickPath = null;
          // Smoothly rotate character facing toward movement direction without rotating the camera!
          const targetYaw = Math.atan2(-moveDirWorld[1], -moveDirWorld[0]);
          let diff = targetYaw - gl.cam.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          gl.cam.yaw += diff * Math.min(1, dt * 14);
        }

        // Record walked distance & trajectory sample
        syncPlayerFromCam();
        const stepDist = Math.hypot(gl.player.x - prevPx, gl.player.z - prevPz);
        gl.player.vx = dt > 1e-4 ? (gl.player.x - prevPx) / dt : 0;
        gl.player.vz = dt > 1e-4 ? (gl.player.z - prevPz) / dt : 0;
        if (stepDist > 0.002 && stepDist < 6) {
          gl.player.walkedDist += stepDist;
          const lastPt = gl.player.trail[gl.player.trail.length - 1];
          if (!lastPt || Math.hypot(gl.player.x - lastPt.x, gl.player.z - lastPt.z) >= 0.45) {
            gl.player.trail.push({ x: Number(gl.player.x.toFixed(2)), z: Number(gl.player.z.toFixed(2)), y: Number(gl.player.footY.toFixed(2)), t: Number(gl.player.playTimeSec.toFixed(2)) });
            if (gl.player.trail.length > 600) gl.player.trail.shift();
            updateTrailMesh();
          }
        }

        if (gl.combat.enabled) stepArpgCombat(dt, rules);
        stepStoryNodes(dt);
      }

      if (gl.playerProxy) {
        gl.playerProxy.group.visible = isWalk() && (gl.playCamMode === 'isometric_arpg' || gl.cutscene.active);
        gl.playerProxy.update(dt, gl.player);
      }

      if (needsDraw) request();
    }

    // === Next-Gen Unified Player / Isometric ARPG / Combat / Story / Cutscene Runtime ===
    function syncPlayerFromCam() {
      gl.player.x = gl.cam.x;
      gl.player.z = -gl.cam.z;
      gl.player.footY = gl.walkState.footY;
      gl.player.yaw = gl.cam.yaw;
      gl.player.pitch = gl.cam.pitch;
    }

    function syncCamFromPlayer() {
      const py = Number.isFinite(gl.player.footY) ? gl.player.footY : (Number.isFinite(gl.walkState.footY) ? gl.walkState.footY : 0);
      gl.walkState.footY = py;
      gl.cam.x = gl.player.x;
      gl.cam.z = -gl.player.z;
      gl.cam.y = py + walkEyeOffset();
      if (Number.isFinite(gl.player.yaw)) gl.cam.yaw = gl.player.yaw;
      gl.pivot = [gl.player.x, py + 1.0, -gl.player.z];
      gl.isoPlay.curLookX = gl.player.x;
      gl.isoPlay.curLookY = py + 1.0;
      gl.isoPlay.curLookZ = -gl.player.z;
    }

    function updateTrailMesh() {
      if (!gl.trailLine) return;
      gl.trailLine.visible = gl.trailVisible && isWalk();
      const geo = gl.trailLine.geometry;
      geo.setDrawRange(0, gl.player.trail.length);
      if (!gl.trailLine.visible || gl.player.trail.length < 2) return;
      const arr = geo.attributes.position.array;
      for (let i = 0; i < gl.player.trail.length; i++) {
        const pt = gl.player.trail[i];
        arr[i * 3] = pt.x;
        arr[i * 3 + 1] = pt.y + 0.12;
        arr[i * 3 + 2] = -pt.z;
      }
      geo.attributes.position.needsUpdate = true;
    }

    function setPlayCamMode(mode) {
      if (mode !== 'first_person' && mode !== 'isometric_arpg') return;
      if (gl.playCamMode === mode) return;
      // Continuous switch: NEVER resets player position, HP, enemies, crates, doors, or story progress!
      gl.playCamMode = mode;
      gl.player.clickTarget = null;
      gl.player.clickPath = null;
      if (!gl.cutscene.active) syncPlayerFromCam();
      if (mode === 'isometric_arpg') {
        gl.isoPlay.curLookX = gl.player.x;
        gl.isoPlay.curLookY = gl.player.footY + 1.0;
        gl.isoPlay.curLookZ = -gl.player.z;
        gl.isoPlay.initialized = true;
      }
      if (gl.playerProxy) gl.playerProxy.group.visible = isWalk() && (mode === 'isometric_arpg' || gl.cutscene.active);
      applyIsometricVisualOcclusion();
      updateWalkHud();
      request();
      window.dispatchEvent(new CustomEvent('workbench:playcam-changed', { detail: { playCamMode: mode, projection: gl.isoPlay.projection } }));
    }

    function setIsoProjection(proj) {
      if (proj !== 'perspective' && proj !== 'orthographic') return;
      gl.isoPlay.projection = proj;
      request();
      window.dispatchEvent(new CustomEvent('workbench:playcam-changed', { detail: { playCamMode: gl.playCamMode, projection: proj } }));
    }

    function setShowArtVfx(on) {
      gl.showArtVfx = Boolean(on);
      if (gl.scene) {
        build();
        request();
      }
      window.dispatchEvent(new CustomEvent('workbench:artvfx-changed', { detail: { showArtVfx: gl.showArtVfx } }));
    }

    // Visual-only roof cutaway & overhang hiding in Isometric ARPG mode (NEVER alters physics or AI!)
    function applyIsometricVisualOcclusion() {
      const cutRoofs = isWalk() && gl.playCamMode === 'isometric_arpg' && gl.isoPlay.roofCutaway && !gl.cutscene.active;
      for (const m of gl.roofMeshes || []) {
        if (m.userData?.isRoof || m.userData?.isOverhang) {
          m.visible = !cutRoofs && !m.userData.inactiveVariant;
        } else if (m.userData?.isBorderWall) {
          if (m.material) {
            m.material.transparent = cutRoofs;
            m.material.opacity = cutRoofs ? 0.55 : 1.0;
          }
        }
      }
    }

    function recordTelemetry(dt) {
      const pt = gl.playtest;
      if (!pt || !Number.isFinite(dt) || dt <= 0) return;
      const tel = pt.telemetry || (pt.telemetry = { t: 0, samples: [], acc: 0, damage: 0, killsWindow: 0, prevNearAlive: null, lastHp: gl.player.hp });
      tel.t += dt; tel.acc += dt;
      let nearAlive = 0, engaging = 0;
      for (const n of pt.npcs.values()) {
        if (!n.alive || n.hidden) continue;
        const d = Math.hypot(n.x - gl.player.x, n.z - gl.player.z);
        const dy = Math.abs(n.y - gl.player.footY);
        if (d < 14 && dy < 3) nearAlive++;
        if (d < 9.5 && dy < 2.5) engaging++;
      }
      if (tel.prevNearAlive !== null && tel.prevNearAlive > nearAlive && dt < 2) tel.killsWindow += (tel.prevNearAlive - nearAlive);
      tel.prevNearAlive = nearAlive;
      // Kinesthetic action signals: jump liftoff and dodge roll start (dodgeTimer is set ONLY by performPlayerDodge)
      const airNow = Boolean(gl.walkState.airborne);
      if (airNow && tel.prevAirborne === false) tel.jumpsWindow = (tel.jumpsWindow || 0) + 1;
      tel.prevAirborne = airNow;
      const dodgeNow = (gl.player.dodgeTimer || 0) > 0;
      if (dodgeNow && !tel.prevDodgeActive) tel.dodgesWindow = (tel.dodgesWindow || 0) + 1;
      tel.prevDodgeActive = dodgeNow;
      if (tel.acc >= 0.25) {
        const hpDrop = Math.max(0, (tel.lastHp ?? gl.player.hp) - gl.player.hp);
        tel.samples.push({ t: Number(tel.t.toFixed(2)), hp: Math.round(gl.player.hp), dmg: Math.round(Math.max(hpDrop, tel.damage)), kill: tel.killsWindow || 0, eng: engaging, jmp: tel.jumpsWindow || 0, ddg: tel.dodgesWindow || 0, cs: gl.cutscene.active ? 1 : 0 });
        if (tel.samples.length > 4000) tel.samples.splice(0, tel.samples.length - 4000);
        tel.acc -= 0.25; tel.damage = 0; tel.killsWindow = 0; tel.jumpsWindow = 0; tel.dodgesWindow = 0; tel.lastHp = gl.player.hp;
      }
    }

    function applyDamageToPlayerIfInRange(ax, az, radius, dmg) {
      if (!isWalk() || gl.cutscene.active) return false;
      const dist = Math.hypot(gl.player.x - ax, gl.player.z - az);
      if (dist > radius) return false;
      if (gl.player.invulnTimer > 0) {
        showPlaytestBanner('💨 闪避无敌帧成功躲开攻击！', false);
        return false;
      }
      gl.player.hp = Math.max(0, gl.player.hp - dmg);
      if (gl.playtest?.telemetry) gl.playtest.telemetry.damage += Number(dmg) || 0;
      gl.player.hitFlash = 0.25;
      gl.vfxRuntime?.spawnHitBurst(gl.player.x, gl.player.z, gl.player.footY + 1.0, 0xff453a);
      if (gl.player.hp <= 0) {
        gl.player.hp = gl.player.maxHp;
        gl.player.anomalies.push({ t: Number(gl.player.playTimeSec.toFixed(1)), msg: '玩家生命值归零，已自动回满以便继续验证关卡' });
        showPlaytestBanner('💀 生命归零（原型模式已自动恢复满血继续试玩）', true);
      } else {
        showPlaytestBanner(`🩸 受到 ${dmg} 点伤害 (HP ${gl.player.hp}/${gl.player.maxHp})`, true);
      }
      updateWalkHud();
      return true;
    }

    function performPlayerAttack() {
      if (!isWalk() || gl.cutscene.active || gl.player.attackCooldown > 0) return false;
      gl.player.attackTimer = 0.26;
      gl.player.attackCooldown = gl.combat.attackCooldown || 0.42;
      const range = gl.combat.attackRange || 3.0;
      const dmg = gl.combat.attackDamage || 36;
      const halfArcRad = ((gl.combat.attackArcDeg || 120) * 0.5) * Math.PI / 180;
      if (gl.playCamMode === 'isometric_arpg') {
        let bestNpc = null, bestDist = range + 0.55;
        for (const npc of gl.playtest.npcs.values()) {
          if (!npc.alive || npc.hidden || npc.faction !== 'hostile') continue;
          const d = Math.hypot(npc.x - gl.player.x, npc.z - gl.player.z);
          if (d <= bestDist && Math.abs(npc.y - gl.player.footY) <= 2.2) { bestDist = d; bestNpc = npc; }
        }
        if (bestNpc && bestDist > 0.1) {
          gl.player.yaw = Math.atan2(bestNpc.z - gl.player.z, -(bestNpc.x - gl.player.x));
          gl.cam.yaw = gl.player.yaw;
        }
      }
      const aimYaw = gl.playCamMode === 'isometric_arpg' ? gl.player.yaw : gl.cam.yaw;
      const fwdX = -Math.cos(aimYaw), fwdZ = Math.sin(aimYaw);
      let hits = 0;
      const attackBlockers = collectWalkBlockers(gl.player.footY, null, buildStairRamps()).segs;
      const rules = G.collectTriggerRules ? G.collectTriggerRules(state.data) : [];
      for (const npc of gl.playtest.npcs.values()) {
        if (!npc.alive || npc.hidden) continue;
        const rawDef = (state.data?.enemies || []).find(e => e.id === npc.id);
        if (npc.faction !== 'hostile' && rawDef?.friendlyFire !== true) continue;
        const dx = npc.x - gl.player.x, dz = npc.z - gl.player.z;
        const dist = Math.hypot(dx, dz);
        if (dist > range + 0.55 || Math.abs(npc.y - gl.player.footY) > 1.6) continue;
        if (window.WorkbenchSpatial.segmentBlocked(gl.player.x, gl.player.z, npc.x, npc.z, attackBlockers, 0.05)) continue;
        if (dist > 0.35) {
          const dot = (dx * fwdX + dz * fwdZ) / dist;
          if (Math.acos(Math.max(-1, Math.min(1, dot))) > halfArcRad) continue;
        }
        hits += 1;
        npc.alerted = true;
        npc.hp = Math.max(0, npc.hp - dmg);
        gl.vfxRuntime?.spawnHitBurst(npc.x, npc.z, npc.y + 1.0, 0xffe08a);
        if (npc.hp <= 0) {
          npc.alive = false;
          npc.movePath = null;
          updateDynamicNpcVisual(npc);
          gl.playtest.activated.add(npc.id);
          fireAreaClear(npc, rules);
          showPlaytestBanner(`⚔ 击败 ${npc.name}！`, false);
          for (const r of rules) {
            if (r.triggerType === 'kill' && (r.from || []).includes(npc.id)) checkRuleConditionAndFire(r);
            if (r.triggerType === 'kill_all' && (r.from || []).includes(npc.id)) {
              const allDead = (r.from || []).every(id => { const n = gl.playtest.npcs.get(id); return !n || !n.alive; });
              if (allDead) executeRuleNow(r);
            }
          }
        } else {
          // Check boss_phase trigger
          const hpPct = (npc.hp / Math.max(1, npc.maxHp)) * 100;
          for (const r of rules) {
            if (r.triggerType === 'boss_phase' && (r.from || []).includes(npc.id) && !gl.playtest.firedRules.has(r.id)) {
              const thresh = Number(r.triggerConfig?.hpPercent) || 50;
              if (hpPct <= thresh) {
                gl.playtest.firedRules.add(r.id);
                executeRuleNow(r);
              }
            }
          }
        }
      }
      if (hits > 0) updateWalkHud();
      request();
      return hits > 0;
    }

    function performPlayerDodge() {
      if (!isWalk() || gl.cutscene.active || gl.player.dodgeCooldown > 0 || gl.player.dodgeTimer > 0) return false;
      const moveDir = walkKeyboardMoveDirWorld();
      const dx = moveDir ? moveDir[0] : -Math.cos(gl.cam.yaw);
      const dz = moveDir ? moveDir[1] : -Math.sin(gl.cam.yaw);
      const len = Math.hypot(dx, dz) || 1;
      gl.player.dodgeDirX = dx / len;
      gl.player.dodgeDirZ = dz / len;
      gl.player.dodgeDuration = gl.combat.dodgeDuration || 0.28;
      gl.player.dodgeTimer = gl.player.dodgeDuration;
      gl.player.dodgeCooldown = gl.combat.dodgeCooldown || 0.85;
      gl.player.invulnTimer = gl.combat.dodgeInvulnSec || 0.24;
      gl.player.clickTarget = null;
      request();
      return true;
    }

    function stepArpgCombat(dt, rules) {
      const px = gl.player.x, pz = gl.player.z, py = gl.player.footY;
      const S = window.WorkbenchSpatial;
      const cached = buildStairRamps();
      const pm = activePlayerMetrics();
      const stepH = Math.max(pm.stepHeight || 0.35, 0.48);
      const overrides = ctx.overrides?.() || {};
      const nowMs = performance.now ? performance.now() : Date.now();
      for (const npc of gl.playtest.npcs.values()) {
        // Friendly & neutral NPCs never chase, alert or attack the player in ARPG combat.
        if (!npc.alive || npc.hidden || npc.faction !== 'hostile') continue;
        if (npc.attackCd > 0) npc.attackCd = Math.max(0, npc.attackCd - dt);
        const dx = px - npc.x, dz = pz - npc.z;
        const dist = Math.hypot(dx, dz);
        const dyAbs = Math.abs(py - npc.y);
        const isBoss = npc.tier === 'boss';
        // Skip LOS blocker collection for distant/unalerted NPCs and leash cross-floor aggro.
        if (npc.alerted && (dist > (isBoss ? 28 : 22) || dyAbs > (isBoss ? 5 : 4.2))) {
          npc.alerted = false; npc._chasePath = null; npc.movePath = null; continue;
        }
        if (!npc.alerted && (dist > Math.max(8.5, npc.sightRange || 8.5) || dyAbs > 3.5)) continue;
        const blockers = collectWalkBlockers(npc.y, null, cached).segs;
        const hasLos = dyAbs < 1.6 && !S.segmentBlocked(npc.x, npc.z, px, pz, blockers, 0.2);
        if (!npc.alerted && hasLos) npc.alerted = true;
        if (!npc.alerted) continue;
        const atkRange = npc.attackRange || 2.1;
        if ((!hasLos || dist > atkRange * 0.92) && dist < (isBoss ? 26 : 20)) {
          // Use shared blocker check + unified multi-layer A* navigation (NEVER walk through walls, cliffs, or void!)
          const step = Math.min(hasLos ? dist - atkRange * 0.85 : dist, (npc.speed || 3.0) * dt);
          if (step > 0.01) {
            let targetX = px, targetZ = pz;
            const directBlocked = !hasLos || S.segmentBlocked(npc.x, npc.z, px, pz, blockers, 0.32);
            if (directBlocked) {
              if (!npc._chasePath || (nowMs - (npc._chaseAt || 0)) > 450) {
                if ((gl.playtest.navBudget ?? 0) > 0) {
                  gl.playtest.navBudget -= 1;
                  const path = G.findNavPath ? G.findNavPath(state.data, { x: npc.x, z: npc.z, y: npc.y }, { x: px, z: pz, y: py }, { overrides }) : null;
                  npc._chasePath = path && path.length > 1 ? path.slice(1) : [];
                  npc._chaseAt = nowMs;
                } else if (!npc._chasePath) {
                  npc._chasePath = [];
                }
              }
              if (npc._chasePath && npc._chasePath.length) {
                while (npc._chasePath.length && Math.hypot(npc._chasePath[0].x - npc.x, npc._chasePath[0].z - npc.z) < 0.45) {
                  npc._chasePath.shift();
                }
                if (npc._chasePath.length) {
                  targetX = npc._chasePath[0].x;
                  targetZ = npc._chasePath[0].z;
                } else {
                  targetX = npc.x; targetZ = npc.z;
                }
              } else {
                // Path completely blocked by wall/cliff -> stop cleanly!
                targetX = npc.x; targetZ = npc.z;
              }
            } else {
              npc._chasePath = null;
            }
            const tdx = targetX - npc.x, tdz = targetZ - npc.z;
            const tDist = Math.hypot(tdx, tdz);
            if (tDist > 0.02) {
              npc.yaw = Math.atan2(tdz, tdx);
              const sLen = Math.min(tDist, step);
              const nx = npc.x + (tdx / tDist) * sLen;
              const nz = npc.z + (tdz / tDist) * sLen;
              const stepBlocked = S?.segmentBlocked ? S.segmentBlocked(npc.x, npc.z, nx, nz, blockers, 0.28) : false;
              const g = groundHeightAt(nx, nz, npc.y, cached);
              if (!stepBlocked && g.surfaceId && !g.blockedBySteep && Math.abs(g.y - npc.y) <= stepH + 0.35) {
                npc.x = nx; npc.z = nz; npc.y = g.y;
                updateDynamicNpcVisual(npc);
              }
            }
          }
        } else if (dist <= atkRange + 0.5 && npc.attackCd <= 0 && hasLos) {
          npc.yaw = Math.atan2(dz, dx);
          npc.attackCd = npc.tier === 'boss' ? 2.4 : (npc.archetype === 'ranged' ? 2.1 : 1.7);
          const tx = npc.archetype === 'ranged' ? px : (npc.x + (dx / (dist || 1)) * Math.min(dist, atkRange));
          const tz = npc.archetype === 'ranged' ? pz : (npc.z + (dz / (dist || 1)) * Math.min(dist, atkRange));
          const rad = npc.aoeRadius || (npc.archetype === 'ranged' ? 1.5 : 1.8);
          const dmg = npc.attackDamage || 12;
          if (gl.vfxRuntime) {
            gl.vfxRuntime.spawnTelegraph({
              x: tx, z: tz, y: py, radius: rad, duration: npc.telegraphSec || 0.7,
              color: npc.tier === 'boss' ? 0xff2d55 : 0xff5e3a,
              onImpact: () => {
                if (npc.alive) applyDamageToPlayerIfInRange(tx, tz, rad, dmg);
                damageNonHostileNpcsInRadius(tx, tz, py, rad, dmg * 0.8, 'enemy_attack');
              },
            });
          } else {
            applyDamageToPlayerIfInRange(tx, tz, rad, dmg);
            damageNonHostileNpcsInRadius(tx, tz, py, rad, dmg * 0.8, 'enemy_attack');
          }
        }
      }
      void rules;
    }

    // === Procedural Real-Time Cutscene Sequencer ===
    function executeCutsceneActions(actions, origin) {
      if (!Array.isArray(actions) || !actions.length) return;
      executeRuleNow({ id: origin || `cs_sig_${gl.cutscene.id}`, name: gl.cutscene.data?.name || '演出事件', triggerType: 'cutscene', actions }, { revert: false });
    }

    function captureCutsceneSnapshot() {
      const npcs = new Map();
      for (const [id, npc] of gl.playtest.npcs.entries()) {
        npcs.set(id, { x: npc.x, z: npc.z, y: npc.y, yaw: npc.yaw });
      }
      const art = new Map();
      if (gl.artRuntime?.itemsById) {
        for (const [id, obj] of gl.artRuntime.itemsById.entries()) {
          art.set(id, { pos: obj.position.clone(), rotY: obj.rotation.y, scale: obj.scale.clone(), vis: obj.visible });
        }
      }
      const vfx = new Map();
      if (gl.vfxRuntime?.emitters) {
        for (const e of gl.vfxRuntime.emitters.values()) vfx.set(e.id, {on:Boolean(e.active),age:e.age});
      }
      const lights = new Map();
      if (gl.artRuntime?.lights) {
        for (const l of gl.artRuntime.lights) lights.set(l.id, l.baseIntensity);
      }
      return {
        player: { x: gl.player.x, z: gl.player.z, footY: gl.player.footY, yaw: gl.player.yaw, pitch: gl.player.pitch },
        npcs, art, vfx, lights,
      };
    }

    function restoreCutsceneSnapshot(snap) {
      if (!snap) return;
      gl.player.x = snap.player.x;
      gl.player.z = snap.player.z;
      gl.player.footY = snap.player.footY;
      gl.player.yaw = snap.player.yaw;
      gl.player.pitch = snap.player.pitch;
      syncCamFromPlayer();
      for (const [id, st] of snap.npcs.entries()) {
        const npc = gl.playtest.npcs.get(id);
        if (npc) {
          npc.x = st.x; npc.z = st.z; npc.y = st.y; npc.yaw = st.yaw;
          updateDynamicNpcVisual(npc);
        }
      }
      if (gl.artRuntime?.itemsById) {
        for (const [id, st] of snap.art.entries()) {
          const obj = gl.artRuntime.itemsById.get(id);
          if (obj) { obj.position.copy(st.pos); obj.rotation.y = st.rotY; obj.scale.copy(st.scale); if (st.vis !== undefined) obj.visible = st.vis; }
        }
      }
      if (gl.vfxRuntime?.setActive) {
        for (const [id, act] of snap.vfx.entries()) gl.vfxRuntime.setActive(id, act.on,act.age);
      }
      if (gl.artRuntime?.lights) {
        for (const [id, intensity] of snap.lights.entries()) {
          const lEntry = gl.artRuntime.lights.find(x => x.id === id);
          if (lEntry) lEntry.baseIntensity = intensity;
        }
      }
    }

    function playCutscene(cutsceneId, { previewOnly = false, force = false } = {}) {
      const cs = (state.data?.cutscenes || []).find(c => c.id === cutsceneId);
      if (!cs || (gl.cutscene.active && gl.cutscene.id === cutsceneId && !force)) return false;
      if (!previewOnly && !force && cs.once !== false && gl.cutscene.playedOnce.has(cutsceneId)) return false;
      if (gl.cutscene.active && gl.cutscene.preSnapshot) {
        restoreCutsceneSnapshot(gl.cutscene.preSnapshot);
      }
      stopAutoWalk();
      gl.player.clickTarget = null;
      gl.player.clickPath = null;
      syncPlayerFromCam();
      gl.cutscene.preSnapshot = captureCutsceneSnapshot();
      gl.cutscene.active = true;
      gl.cutscene.paused = false;
      gl.cutscene.id = cutsceneId;
      gl.cutscene.data = cs;
      gl.cutscene.t = 0;
      gl.cutscene.duration = Number(cs.duration) || 4.0;
      gl.cutscene.firedSignals = new Set();
      gl.cutscene.previewOnly = Boolean(previewOnly);
      if (!isWalk()) {
        gl.cutscene.prevView = gl.view;
      }
      applyCutsceneFrame(0, 0, true);
      window.dispatchEvent(new CustomEvent('workbench:cutscene-state', { detail: getCutsceneState() }));
      request();
      return true;
    }

    function applyCutsceneFrame(prevT, nextT, includeZero = false, { isSkip = false } = {}) {
      const N = window.WorkbenchNextGen;
      const cs = gl.cutscene.data;
      if (!N || !cs) return;
      const ev = N.evaluateCutsceneAt(cs, nextT);
      gl.cutscene.camPose = ev.camera || null;
      gl.cutscene.subtitle = ev.subtitle || null;
      for (const tr of ev.transforms || []) {
        if (tr.targetId === 'player' && Array.isArray(tr.pos)) {
          gl.player.x = tr.pos[0]; gl.player.z = tr.pos[1];
          if (Number.isFinite(tr.pos[2])) gl.player.footY = tr.pos[2];
          if (Number.isFinite(tr.rotY)) gl.player.yaw = tr.rotY;
          syncCamFromPlayer();
        } else if (gl.artRuntime?.itemsById?.has(tr.targetId) && Array.isArray(tr.pos)) {
          const obj = gl.artRuntime.itemsById.get(tr.targetId);
          obj.position.set(tr.pos[0], tr.pos[2] ?? obj.position.y, -tr.pos[1]);
          if (Number.isFinite(tr.rotY)) obj.rotation.y = tr.rotY;
          if (Array.isArray(tr.scale)) obj.scale.set(tr.scale[0] || 1, tr.scale[1] || 1, tr.scale[2] || 1);
        } else if (gl.playtest.npcs.has(tr.targetId) && Array.isArray(tr.pos)) {
          const npc = gl.playtest.npcs.get(tr.targetId);
          npc.x = tr.pos[0]; npc.z = tr.pos[1];
          if (Number.isFinite(tr.pos[2])) npc.y = tr.pos[2];
          if (Number.isFinite(tr.rotY)) npc.yaw = tr.rotY;
          updateDynamicNpcVisual(npc);
        }
      }
      for (const vs of ev.vfxStates || []) {
        gl.vfxRuntime?.setActive(vs.targetId, vs.active,vs.t);
      }
      for (const lt of ev.lights || []) {
        const lEntry = gl.artRuntime?.lights?.find(x => x.id === lt.targetId);
        if (lEntry && Number.isFinite(lt.intensity)) lEntry.baseIntensity = lt.intensity;
      }
      if (!gl.cutscene.previewOnly) {
        const sigs = N.collectCutsceneSignals(cs, prevT, nextT, gl.cutscene.firedSignals, { includeZero, isSkip });
        for (const s of sigs) {
          gl.cutscene.firedSignals.add(s.trackIndex);
          executeCutsceneActions(s.actions);
        }
      }
    }

    function finishCutscene({ skipped = false } = {}) {
      if (!gl.cutscene.active) return;
      const cs = gl.cutscene.data;
      const cid = gl.cutscene.id;
      const previewOnly = gl.cutscene.previewOnly;
      const snap = gl.cutscene.preSnapshot;
      if (previewOnly) {
        // Preview NEVER pollutes live playtest state!
        restoreCutsceneSnapshot(snap);
      } else if (cs) {
        // Normal finish AND skip ALWAYS commit the EXACT SAME final entity transforms, VFX, lights & onceOnSkip signals!
        applyCutsceneFrame(gl.cutscene.t, cs.duration, false, { isSkip: skipped });
        syncCamFromPlayer();
      }
      gl.cutscene.active = false;
      gl.cutscene.paused = false;
      gl.cutscene.camPose = null;
      gl.cutscene.subtitle = null;
      gl.cutscene.preSnapshot = null;
      applyIsometricVisualOcclusion();
      if (!previewOnly && cid) {
        gl.cutscene.playedOnce.add(cid);
        const rules = G.collectTriggerRules ? G.collectTriggerRules(state.data) : [];
        for (const r of rules) {
          if (r.triggerType === 'cutscene_end' && (r.from || []).includes(cid)) executeRuleNow(r);
        }
      }
      window.dispatchEvent(new CustomEvent('workbench:cutscene-state', { detail: getCutsceneState() }));
      request();
    }

    function stepCutscene(dt) {
      if (!gl.cutscene.active || gl.cutscene.paused) return;
      const prevT = gl.cutscene.t;
      const nextT = Math.min(gl.cutscene.duration, prevT + dt);
      gl.cutscene.t = nextT;
      applyCutsceneFrame(prevT, nextT, false);
      window.dispatchEvent(new CustomEvent('workbench:cutscene-tick', { detail: getCutsceneState() }));
      if (nextT >= gl.cutscene.duration) finishCutscene({ skipped: false });
    }

    function pauseCutscene() { if (gl.cutscene.active) { gl.cutscene.paused = true; window.dispatchEvent(new CustomEvent('workbench:cutscene-state', { detail: getCutsceneState() })); } }
    function resumeCutscene() { if (gl.cutscene.active) { gl.cutscene.paused = false; window.dispatchEvent(new CustomEvent('workbench:cutscene-state', { detail: getCutsceneState() })); } }
    function seekCutscene(t) {
      if (!gl.cutscene.active) return;
      const clamped = Math.max(0, Math.min(gl.cutscene.duration, Number(t) || 0));
      gl.cutscene.t = clamped;
      applyCutsceneFrame(clamped, clamped, false);
      request();
      window.dispatchEvent(new CustomEvent('workbench:cutscene-tick', { detail: getCutsceneState() }));
    }
    function skipCutscene() {
      if (!gl.cutscene.active) return false;
      if (gl.cutscene.data?.skippable === false && !gl.cutscene.previewOnly) return false;
      finishCutscene({ skipped: true });
      return true;
    }
    function stopCutscene() {
      if (!gl.cutscene.active) return;
      // Cancelling/stopping restores pre-cutscene snapshot so preview/cancel never pollutes playtest state!
      if (gl.cutscene.preSnapshot) restoreCutsceneSnapshot(gl.cutscene.preSnapshot);
      gl.cutscene.active = false;
      gl.cutscene.paused = false;
      gl.cutscene.camPose = null;
      gl.cutscene.subtitle = null;
      gl.cutscene.preSnapshot = null;
      applyIsometricVisualOcclusion();
      window.dispatchEvent(new CustomEvent('workbench:cutscene-state', { detail: getCutsceneState() }));
      request();
    }
    function getCutsceneState() {
      return {
        active: gl.cutscene.active,
        paused: gl.cutscene.paused,
        id: gl.cutscene.id,
        name: gl.cutscene.data?.name || '',
        t: Number((gl.cutscene.t || 0).toFixed(2)),
        duration: Number((gl.cutscene.duration || 0).toFixed(2)),
        skippable: gl.cutscene.data?.skippable !== false,
        previewOnly: gl.cutscene.previewOnly,
        subtitle: gl.cutscene.subtitle,
      };
    }

    // === Story / Quest Flow Runtime (Continuous vs Single-Node Preview) ===
    function getStorySnapshot() {
      return {
        mode: gl.story.mode,
        activeNodeId: gl.story.activeNodeId,
        previewNodeId: gl.story.previewNodeId,
        entered: [...gl.story.entered],
        completed: [...gl.story.completed],
        failed: [...(gl.story.failed || new Set())],
        unlocked: [...(gl.story.unlocked || new Set())],
        npcs: [...gl.playtest.npcs.values()].filter(n => n.behavior || n.faction !== 'hostile').map(n => ({
          id: n.id, name: n.name, faction: n.faction || 'hostile', mode: n.behaviorMode || null,
          aiState: n.aiState || null, aiStateLabel: n.aiStateLabel || '', alive: n.alive, hp: n.hp, maxHp: n.maxHp,
          x: Number(n.x.toFixed(2)), z: Number(n.z.toFixed(2)), y: Number(n.y.toFixed(2)),
          waitReason: n.waitReason || null, failedReason: n.failedReason || null, escortCompleted: Boolean(n.escortCompleted),
        })),
        walkedDist: Number(gl.player.walkedDist.toFixed(1)),
        playTimeSec: Number(gl.player.playTimeSec.toFixed(1)),
        hp: gl.player.hp,
        maxHp: gl.player.maxHp,
        anomalies: gl.player.anomalies.slice(-10),
        trailCount: gl.player.trail.length,
      };
    }

    function restoreStoryStart(previous, node) {
      if (!previous.length) return;
      const data = state.data;
      const rules = G.collectTriggerRules(data);
      const actors = gl.playtest.npcs;
      const touched = new Set();
      const pending = new Map();
      const dialogues = new Map((data.dialogues || []).map(d => [d.id, d]));
      const completionRules = rules.filter(r => r.triggerType === 'dialogue_complete');
      const finished = new Set(), projectedRules = new Set();
      const place = (actor, point) => {
        if (!actor || actor.faction === 'hostile' || !Array.isArray(point)) return;
        const [x,z,y] = point;
        if (![x,z].every(Number.isFinite)) return;
        actor.x=x; actor.z=z;
        actor.y=Number.isFinite(y) ? y : groundHeightAt(x,z,actor.y).y;
        touched.add(actor);
        return true;
      };
      const project = (action) => {
        const id = action.targetId;
        if (action.type === 'play_dialogue') {
          pending.set('dialogue/'+action.dialogueId,action);
          return;
        }
        if (action.type === 'play_cutscene') {
          pending.set('scene/'+action.cutsceneId,action);
          return;
        }
        if (action.type === 'set_art_visible') {
          gl.artRuntime?.setVisible(id, action.visible !== false);
          return;
        }
        const actor = actors.get(id);
        if (!actor || actor.faction === 'hostile') return;
        if (action.type === 'spawn_npc') {
          actor.hidden=false; actor.alive=true; actor.hp=actor.maxHp;
          touched.add(actor);
        } else if (actor.alive && !actor.hidden && action.type === 'damage_npc') {
          actor.hp=Math.max(0,actor.hp-(Number(action.damage)>0 ? Number(action.damage) : 25));
          actor.alive=actor.hp>0;
          touched.add(actor);
        } else if (action.type === 'move_npc') {
          const room = data.rooms?.find(r=>r.id===action.toRoomId);
          // Live move_npc also reveals a previously hidden actor.
          if (place(actor,action.toPoint || (room && ctx.centerOf(room)))) actor.hidden = false;
        } else if (action.type === 'set_npc_behavior' || action.type === 'start_npc_behavior') {
          const raw={...actor.runtimeBehaviorRaw,...action,...action.behavior,...action.behaviorPatch};
          if (['lead','escort'].includes(raw.mode)) {
            const end=G.resolveNpcRoutePoints(actor,data,raw).at(-1);
            if (end) place(actor,[end.x,end.z,groundHeightAt(end.x,end.z,end.y).y]);
          }
        }
      };
      // Mirror advanceDialogue's order, but only project durable scene changes.
      // A preview must not replay old lines, teleport the player, or record hits.
      const projectDialogueEnd = id => {
        pending.delete('dialogue/'+id);
        const d = dialogues.get(id);
        if (!d || finished.has(id)) return;
        finished.add(id);
        (d.onCompleteActions || []).forEach(project);
        for (const r of completionRules) {
          if (!r.from.includes(id) || !ruleSourcesReady(r, finished)) continue;
          if (!r.triggerConfig?.repeatable && projectedRules.has(r.id)) continue;
          projectedRules.add(r.id);
          r.actions.forEach(project);
        }
        if (d.nextDialogueId) project({type:'play_dialogue',dialogueId:d.nextDialogueId});
      };
      for (const past of previous) {
        (past.onEnterActions || []).forEach(project);
        for (const obj of past.objectives || []) {
          if (obj.type === 'interact' || obj.type === 'activate_trigger') {
            const ids = obj.targetIds || [obj.targetId];
            for (const id of new Set(ids)) {
              const linked = actors.has(id) ? availableNpcRules(rules, id, past)
                : rules.filter(r => r.triggerType === 'interact' && r.from.includes(id));
              for (const r of linked) {
                if (r.from.length === 1 && !r.triggerConfig?.repeatable) r.actions.forEach(project);
              }
            }
          } else if (obj.type === 'complete_cutscene') {
            const id=obj.cutsceneId || past.cutsceneId;
            pending.delete('scene/'+id);
            const scene=data.cutscenes?.find(c=>c.id===id);
            if (!scene) continue;
            const frame=window.WorkbenchNextGen?.evaluateCutsceneAt(scene, scene.duration);
            for (const t of frame?.transforms || []) place(actors.get(t.targetId),t.pos);
            for (const signal of window.WorkbenchNextGen?.collectCutsceneSignals(scene,0,scene.duration,new Set(),{includeZero:true}) || []) {
              for (const a of signal.actions) if (a.type==='set_art_visible') project(a);
            }
          } else if (obj.type === 'complete_dialogue') {
            projectDialogueEnd(obj.dialogueId);
          }
        }
        (past.onCompleteActions || []).forEach(project);
      }
      for (const actor of touched) {
        syncNpcLocation(actor);
        updateDynamicNpcVisual(actor);
      }
      // Some nodes wait for a line / cinematic started by their predecessor.
      // Resume only that explicit objective. Do not fabricate interaction hits.
      for (const obj of node.objectives || []) {
        const key = obj.type === 'complete_dialogue' ? 'dialogue/'+obj.dialogueId :
          obj.type === 'complete_cutscene' ? 'scene/'+(obj.cutsceneId || node.cutsceneId) : null;
        const action = pending.get(key);
        if (!action || node.onEnterActions?.some(a => a.type===action.type &&
            a.dialogueId===action.dialogueId && a.cutsceneId===action.cutsceneId)) continue;
        if (action.type === 'play_dialogue') playDialogue(action.dialogueId,'@preview');
        else playCutscene(action.cutsceneId);
        pending.delete(key);
      }
    }

    function teleportToStoryNode(nodeId, mode = 'continuous') {
      const nodes = state.data?.storyNodes || [];
      const node = nodes.find(n => n.id === nodeId) || nodes[0];
      if (!node || !Array.isArray(node.position)) return false;
      if (state.mode !== '3d') ctx.setMode?.('3d');
      if (!isWalk()) setView('walk');
      resetPlaytest(true);
      gl.story.mode = mode;
      gl.story.activeNodeId = node.id;
      gl.story.previewNodeId = mode === 'single' ? node.id : null;
      // Follow explicit prerequisites even when nodes were edited out of
      // order. A jump along the main path must not award unrelated side tasks.
      const previous = [];
      const seen = new Set([node.id]);
      const byId = new Map(nodes.map(n => [n.id,n]));
      const visit = n => {
        if (!n || seen.has(n.id)) return;
        seen.add(n.id);
        for (const id of n.prereqs || []) visit(byId.get(id));
        previous.push(n);
        gl.story.entered.add(n.id);
        gl.story.completed.add(n.id);
      };
      if (node.prereqs?.length) {
        for (const id of node.prereqs) visit(byId.get(id));
      } else if (node.branch !== 'side') {
        for (const n of nodes.slice(0,nodes.indexOf(node))) if (n.branch !== 'side') visit(n);
      }
      const [nx, nz, ny = 0] = node.position;
      const g = groundHeightAt(nx, nz, ny);
      gl.walkState.footY = g.y;
      gl.cam.x = nx; gl.cam.z = -nz; gl.cam.y = g.y + walkEyeOffset();
      gl.pivot = [nx, g.y + 1.0, -nz];
      gl.isoPlay.curLookX = nx; gl.isoPlay.curLookY = g.y + 1.0; gl.isoPlay.curLookZ = -nz;
      syncPlayerFromCam();
      restoreStoryStart(previous, node);
      updateWalkHud();
      showPlaytestBanner(`${mode === 'single' ? '🎯 单节点预览' : '▶ 连续体验'}：${node.title || node.id}`, false);
      window.dispatchEvent(new CustomEvent('workbench:story-update', { detail: getStorySnapshot() }));
      request();
      return true;
    }

    function startStoryFromStart() {
      const first = (state.data?.storyNodes || [])[0];
      if (first) return teleportToStoryNode(first.id, 'continuous');
      if (!isWalk()) setView('walk');
      resetPlaytest(false);
      return true;
    }
    function startStoryFromNode(nodeId) { return teleportToStoryNode(nodeId, 'continuous'); }
    function previewStoryNode(nodeId) { return teleportToStoryNode(nodeId, 'single'); }

    function evaluateStoryObjectiveRuntime(o, node) {
      const type = o?.type || 'enter_zone';
      if (type === 'enter_zone') return gl.story.entered.has(node.id);
      if (type === 'kill_enemies') return (o.targetIds || (o.targetId ? [o.targetId] : [])).every(eid => { const n = gl.playtest.npcs.get(eid); return !n || !n.alive; });
      if (type === 'activate_trigger' || type === 'interact') {
        const ids = o.targetIds || (o.targetId ? [o.targetId] : (node.id ? [] : []));
        return ids.length > 0 && ids.every(id => gl.playtest.activated.has(id));
      }
      if (type === 'complete_dialogue') return gl.playtest.completedDialogues.has(o.dialogueId);
      if (type === 'complete_cutscene') return gl.cutscene.playedOnce.has(o.cutsceneId || node.cutsceneId) && !gl.cutscene.active;
      if (type === 'npc_arrived') {
        const n = gl.playtest.npcs.get(o.npcId);
        return G.checkNpcArrivalLog ? G.checkNpcArrivalLog(n, o) : false;
      }
      if (type === 'npc_behavior_complete') {
        const n = gl.playtest.npcs.get(o.npcId);
        if (!n || n.hidden || !n.alive) return false;
        if (o.mode) {
          const want = G.normalizeNpcBehaviorMode ? (G.normalizeNpcBehaviorMode(o.mode) || o.mode) : o.mode;
          return Boolean((n.completedModes || []).includes(want) || (n.completedEntries || []).some(e => e.mode === want));
        }
        return (n.behaviorCompletedCount || 0) > 0 || Boolean(n.lastCompletedMode);
      }
      if (type === 'npc_alive') {
        const n = gl.playtest.npcs.get(o.npcId);
        return Boolean(n && !n.hidden && n.alive && n.aiState !== 'failed');
      }
      if (type === 'escort_complete') {
        const n = gl.playtest.npcs.get(o.npcId);
        return Boolean(n && !n.hidden && n.alive && n.aiState !== 'failed' && (n.escortCompleted === true || (n.behaviorMode === 'escort' && n.aiState === 'arrived')));
      }
      return false;
    }

    function stepStoryNodes(dt) {
      const nodes = state.data?.storyNodes || [];
      if (!nodes.length) return;
      let changed = false;
      if (!gl.story.failed) gl.story.failed = new Set();
      if (!gl.story.failNotified) gl.story.failNotified = new Set();
      if (!gl.story.unlocked) gl.story.unlocked = new Set();
      for (const node of nodes) {
        if (gl.story.mode === 'single' && node.id !== gl.story.previewNodeId) continue;
        // Later deaths and returns to a zone must not reopen a finished task.
        if (gl.story.completed.has(node.id)) {
          const marker = gl.storyMarkers.get(node.id);
          if (marker) marker.visible = false;
          continue;
        }
        const prereqsOk = (node.prereqs || []).every(p => gl.story.completed.has(p));
        if (!prereqsOk && node.linearLock) continue;
        const objs = Array.isArray(node.objectives) && node.objectives.length ? node.objectives : [{ type: 'enter_zone' }];
        const hasNpcObj = objs.some(o => o && ['npc_arrived', 'npc_behavior_complete', 'npc_alive', 'escort_complete'].includes(o.type));

        // 1) Failure conditions (checked regardless of where the player is standing).
        if (!gl.story.failed.has(node.id)) {
          const failedByNpc = failedActor(storyFailureActors(node));
          if (failedByNpc) {
            gl.story.failed.add(node.id);
            gl.story.completed.delete(node.id);
            if (!gl.story.failNotified.has(node.id)) {
              gl.story.failNotified.add(node.id);
              showPlaytestBanner(`✖ 任务失败：${node.title || node.id}${failedByNpc.failedReason ? '（' + failedByNpc.failedReason + '）' : ''}`, true);
            }
            if (Array.isArray(node.onFailActions) && node.onFailActions.length) executeCutsceneActions(node.onFailActions,'@story/'+node.id+'/onFailActions');
            changed = true;
          }
        }

        const mk = gl.storyMarkers.get(node.id);
        if (mk) {
          mk.children[1].rotation.y += dt * 1.6;
          mk.visible = prereqsOk && !gl.story.completed.has(node.id) && !gl.story.failed.has(node.id);
        }
        if (gl.story.failed.has(node.id) || !prereqsOk) continue;

        // 2) Physical player entry into node radius (legacy behavior preserved).
        if (!gl.story.entered.has(node.id) && Array.isArray(node.position)) {
          const posOk = !(Number.isFinite(node.position[2]) && Math.abs(gl.player.footY - node.position[2]) > 1.5);
          const dist = Math.hypot(gl.player.x - node.position[0], gl.player.z - node.position[1]);
          const rad = Number(node.triggerRadius) || 4.5;
          if (posOk && dist <= rad) {
            gl.story.entered.add(node.id);
            gl.story.activeNodeId = node.id;
            changed = true;
            showPlaytestBanner(`📍 任务节点 ${node.step || ''}: ${node.title || node.id}`, false);
            if (Array.isArray(node.onEnterActions) && node.onEnterActions.length) executeCutsceneActions(node.onEnterActions,'@story/'+node.id+'/onEnterActions');
            const rules = G.collectTriggerRules ? G.collectTriggerRules(state.data) : [];
            for (const r of rules) if (r.triggerType === 'node_enter' && (r.from || []).includes(node.id)) executeRuleNow(r);
          }
        }

        // 3) Completion evaluation: NPC objectives track real NPC state once active/prereqs met; legacy needs player entry.
        if (!gl.story.completed.has(node.id)) {
          const eligible = gl.story.entered.has(node.id) || objs.some(o=>o.type==='complete_dialogue') || (hasNpcObj && (gl.story.unlocked.has(node.id) || gl.story.activeNodeId === node.id || (node.prereqs || []).length > 0 || nodes[0] === node));
          if (!eligible) continue;
          const allDone = objs.every(o => evaluateStoryObjectiveRuntime(o, node));
          if (allDone) {
            gl.story.completed.add(node.id);
            changed = true;
            showPlaytestBanner(`✓ 完成节点：${node.title || node.id}`, false);
            if (Array.isArray(node.onCompleteActions) && node.onCompleteActions.length) executeCutsceneActions(node.onCompleteActions,'@story/'+node.id+'/onCompleteActions');
            const rules = G.collectTriggerRules ? G.collectTriggerRules(state.data) : [];
            for (const r of rules) if (r.triggerType === 'node_complete' && (r.from || []).includes(node.id)) executeRuleNow(r);
            if (gl.story.activeNodeId === node.id) {
              const nextN = nodes.find(n => !gl.story.completed.has(n.id) && !gl.story.failed.has(n.id));
              if (nextN) gl.story.activeNodeId = nextN.id;
            }
          }
        }
      }
      if (changed) window.dispatchEvent(new CustomEvent('workbench:story-update', { detail: getStorySnapshot() }));
    }

    function setIsometricClickPath(tx, tz, ty) {
      const overrides = ctx.overrides?.() || {};
      const path = G.findNavPath
        ? G.findNavPath(state.data, { x: gl.player.x, z: gl.player.z, y: gl.player.footY }, { x: tx, z: tz, y: ty }, { overrides })
        : null;
      if (path && path.length >= 2) {
        gl.player.clickPath = path.slice(1);
        gl.player.clickTarget = [tx, tz];
        gl.vfxRuntime?.spawnHitBurst(tx, tz, ty + 0.08, 0x6ce8ff);
        return true;
      }
      // Unreachable across walls/cliffs -> do NOT walk blindly into the wall!
      gl.player.clickPath = null;
      gl.player.clickTarget = null;
      gl.vfxRuntime?.spawnHitBurst(tx, tz, ty + 0.08, 0xff5a5a);
      return false;
    }

    function handleIsometricGroundClick(clientX, clientY) {
      if (!isWalk() || gl.playCamMode !== 'isometric_arpg' || gl.cutscene.active || !gl.camera) return false;
      const rc = makeRaycaster(clientX, clientY);
      if (!rc) return false;
      // 1. Check enemy click -> face & attack if in range, or pathfind into range
      const enemyMeshes = [...gl.dyn.enemies.values()].filter(m => m.visible);
      if (enemyMeshes.length) {
        const eHits = rc.intersectObjects(enemyMeshes, true);
        if (eHits.length) {
          const eid = eHits[0].object.userData?.id || eHits[0].object.parent?.userData?.id;
          const npc = gl.playtest.npcs.get(eid);
          if (npc && npc.alive && !npc.hidden) {
            const dx = npc.x - gl.player.x, dz = npc.z - gl.player.z;
            gl.cam.yaw = Math.atan2(dz, -dx);
            gl.player.yaw = gl.cam.yaw;
            if (Math.hypot(dx, dz) <= (gl.combat.attackRange || 3.0) + 0.6) {
              performPlayerAttack();
              return true;
            }
            return setIsometricClickPath(npc.x, npc.z, npc.y);
          }
        }
      }
      // 2. Raycast against terrain + floor pickables to select actual reachable 3D surface!
      const hits = rc.intersectObjects(gl.pickables.filter(o=>o.visible), true);
      for (const h of hits) {
        const ud = h.object.userData || {};
        if (ud.isRoof || ud.isOverhang || ud.inspectionOverlay) continue;
        const tx = h.point.x, tz = -h.point.z;
        const g = groundHeightAt(tx, tz, h.point.y);
        if (g.surfaceId && !g.blockedBySteep) {
          return setIsometricClickPath(tx, tz, g.y);
        }
      }
      // Fallback: intersect current player horizontal plane
      const fallback = raycastFloorPlane(clientX, clientY, gl.walkState.footY);
      if (fallback) {
        const g = groundHeightAt(fallback[0], fallback[1], gl.walkState.footY);
        if (g.surfaceId && !g.blockedBySteep) {
          return setIsometricClickPath(fallback[0], fallback[1], g.y);
        }
      }
      return false;
    }

    function walkKeyboardMoveDirWorld() {
      if (!isWalk() || !gl.fly.keys.size || gl.cutscene.active) return null;
      const moveYaw = gl.playCamMode === 'isometric_arpg'
        ? ((gl.isoPlay.yawDeg || 45) * Math.PI / 180)
        : gl.cam.yaw;
      const horizFwd = [-Math.cos(moveYaw), 0, -Math.sin(moveYaw)];
      const right = rightOf(moveYaw);
      let mx = 0, mz = 0;
      if (gl.fly.keys.has('forward')) { mx += horizFwd[0]; mz += horizFwd[2]; }
      if (gl.fly.keys.has('back')) { mx -= horizFwd[0]; mz -= horizFwd[2]; }
      if (gl.fly.keys.has('right')) { mx += right[0]; mz += right[2]; }
      if (gl.fly.keys.has('left')) { mx -= right[0]; mz -= right[2]; }
      const len = Math.hypot(mx, mz);
      return len > 1e-6 ? [mx / len, mz / len] : null;
    }

    function playtestFrame(now) {
      gl.playtest.frame = 0;
      if (state.mode !== '3d' || !isWalk()) {
        hidePlaytestHud();
        return;
      }
      const dt = gl.playtest.lastNow ? Math.min(0.05, (now - gl.playtest.lastNow) / 1000) : 1 / 60;
      gl.playtest.lastNow = now;
      stepPlaytest(dt, walkKeyboardMoveDirWorld());
      gl.playtest.frame = requestAnimationFrame(playtestFrame);
    }

    function startPlaytestLoop() {
      if (gl.playtest.frame || state.mode !== '3d' || !isWalk()) return;
      gl.playtest.lastNow = 0;
      gl.playtest.frame = requestAnimationFrame(playtestFrame);
    }
    const snapIsoYaw = yaw => Math.PI / 4 + Math.round((yaw - Math.PI / 4) / (Math.PI / 2)) * (Math.PI / 2);

    function fit() {
      const b = ctx.boundsOf(state.data, state.floor);
      const ids = ctx.selectedFloorIds ? ctx.selectedFloorIds() : (state.floor === 'all' ? (state.data.floors || []).map(f => f.id) : [state.floor]);
      const floors = ids.map(floorOf).filter(Boolean);
      const elevations = floors.length ? floors.map(floor => floor.elevation || 0) : [0];
      const w = Math.max(4, b.maxX - b.minX), d = Math.max(4, b.maxZ - b.minZ);
      Object.assign(gl.cam, { yaw: isIso() ? Math.PI / 4 : Math.PI / 2 - .55, pitch: isIso() ? ISO_PITCH : .78, fov: DEFAULT_FOV });
      frame([(b.minX + b.maxX) / 2, (Math.min(...elevations) + Math.max(...elevations)) / 2 + .8, -(b.minZ + b.maxZ) / 2], Math.max(12, Math.hypot(w, d) * .95));
    }

    function boxOf(id) {
      const box = new gl.THREE.Box3();
      for (const object of gl.pickables) if (object.userData.id === id) box.expandByObject(object);
      return box;
    }

    // F / double-click: frame the object and make it the orbit pivot (like UE's F).
    function focus(id) {
      const box = boxOf(id);
      if (box.isEmpty()) return;
      const center = box.getCenter(new gl.THREE.Vector3());
      const size = box.getSize(new gl.THREE.Vector3()).length();
      frame([center.x, center.y, center.z], Math.max(6, Math.min(120, size * 2.2)));
      request();
    }

    function applyCamera() {
      if (gl.cutscene.active && gl.cutscene.camPose && Array.isArray(gl.cutscene.camPose.pos)) {
        const cp = gl.cutscene.camPose;
        const p = cp.pos;
        const la = Array.isArray(cp.lookAt) ? cp.lookAt : [gl.player.x, gl.player.z, gl.player.footY + 1.2];
        gl.camera = gl.persp;
        gl.persp.position.set(p[0], p[2] ?? 4, -p[1]);
        gl.persp.lookAt(la[0], la[2] ?? 1.2, -la[1]);
        const targetFov = Number.isFinite(cp.fov) ? cp.fov : 40;
        if (gl.persp.fov !== targetFov) {
          gl.persp.fov = targetFov;
          gl.persp.updateProjectionMatrix();
        }
        gl.camera.updateMatrixWorld();
        return;
      }

      if (isWalk() && gl.playCamMode === 'isometric_arpg') {
        const iso = gl.isoPlay;
        const tx = gl.cam.x, ty = gl.walkState.footY + 1.0, tz = gl.cam.z;
        if (!iso.initialized) {
          iso.curLookX = tx; iso.curLookY = ty; iso.curLookZ = tz; iso.initialized = true;
        } else {
          const alpha = Math.min(1, 0.16 * (iso.followSmooth || 9) / 9);
          iso.curLookX += (tx - iso.curLookX) * alpha;
          iso.curLookY += (ty - iso.curLookY) * alpha;
          iso.curLookZ += (tz - iso.curLookZ) * alpha;
        }
        const pitchRad = ((iso.pitchDeg || 52) * Math.PI) / 180;
        const yawRad = ((iso.yawDeg || 45) * Math.PI) / 180;
        const dist = Math.max(iso.minDistance || 8, Math.min(iso.maxDistance || 40, iso.distance || 18));
        const fwd = forwardOf(yawRad, pitchRad);
        const cx = iso.curLookX - fwd[0] * dist;
        const cy = iso.curLookY - fwd[1] * dist;
        const cz = iso.curLookZ - fwd[2] * dist;

        if (iso.projection === 'orthographic' && gl.THREE) {
          const host = $('gl3d');
          const aspect = (host?.clientWidth || 1) / Math.max(1, host?.clientHeight || 1);
          const halfH = iso.orthoSize || 13;
          const halfW = halfH * aspect;
          if (!gl.ortho) {
            gl.ortho = new gl.THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, -80, 260);
          } else {
            gl.ortho.left = -halfW; gl.ortho.right = halfW;
            gl.ortho.top = halfH; gl.ortho.bottom = -halfH;
            gl.ortho.updateProjectionMatrix();
          }
          gl.camera = gl.ortho;
          gl.ortho.position.set(cx, cy, cz);
          gl.ortho.lookAt(iso.curLookX, iso.curLookY, iso.curLookZ);
        } else {
          gl.camera = gl.persp;
          gl.persp.position.set(cx, cy, cz);
          gl.persp.lookAt(iso.curLookX, iso.curLookY, iso.curLookZ);
          const isoFov = iso.fov || 38;
          if (gl.persp.fov !== isoFov) {
            gl.persp.fov = isoFov;
            gl.persp.updateProjectionMatrix();
          }
        }
        applyIsometricVisualOcclusion();
        gl.camera.updateMatrixWorld();
        return;
      }

      applyIsometricVisualOcclusion();
      const forward = forwardOf(gl.cam.yaw, gl.cam.pitch);
      gl.camera = gl.persp;
      gl.persp.position.set(gl.cam.x, gl.cam.y, gl.cam.z);
      gl.persp.lookAt(gl.cam.x + forward[0], gl.cam.y + forward[1], gl.cam.z + forward[2]);
      if (gl.persp.fov !== gl.cam.fov) {
        gl.persp.fov = gl.cam.fov;
        gl.persp.updateProjectionMatrix();
      }
      gl.camera.updateMatrixWorld();
    }

    function syncRendererSize() {
      const host = $('gl3d');
      const width = host.clientWidth || 1, height = host.clientHeight || 1;
      const ratio = Math.min(2, window.devicePixelRatio || 1) * RENDER_SCALES[gl.resolution.level];
      if (gl.renderer.getPixelRatio() !== ratio) gl.renderer.setPixelRatio(ratio);
      const size = gl.renderer.getSize(new gl.THREE.Vector2());
      if (size.x !== width || size.y !== height) {
        gl.renderer.setSize(width, height, false);
        gl.persp.aspect = width / height;
        gl.persp.updateProjectionMatrix();
      }
      return { width, height };
    }

    function resetResolution() {
      clearTimeout(gl.resolution.idle);
      Object.assign(gl.resolution, { level: 0, lastFrame: 0, slow: 0, fast: 0, idle: 0 });
    }

    function adaptResolution(now) {
      if (!gl.lod.dense || !gl.lod.enabled || !Number.isFinite(now)) return;
      const q = gl.resolution;
      const frameTime = q.lastFrame ? now - q.lastFrame : 0;
      q.lastFrame = now;
      // Only use consecutive draws. A pause between input events is not GPU work.
      q.slow = frameTime > 22 && frameTime < 120 ? q.slow + 1 : 0;
      q.fast = frameTime > 0 && frameTime < 18 ? q.fast + 1 : 0;
      if (q.slow >= 8 && q.level < RENDER_SCALES.length - 1) {
        q.level += 1;
        q.slow = q.fast = 0;
      } else if (q.fast >= 60 && q.level > 0) {
        q.level -= 1;
        q.slow = q.fast = 0;
      }
      clearTimeout(q.idle);
      if (q.level) {
        q.idle = setTimeout(() => {
          resetResolution();
          request();
        }, 320);
      }
    }

    function clearScene() {
      if (gl.scene) {
        disposeObject(gl.scene);
        gl.scene = null;
        gl.debugMarkers = null;
      }
      gl.sunShadow = null;
      gl.lod.dense = false;
      gl.lod.chunks = [];
      gl.lod.pickGroups = new WeakMap();
      resetResolution();
      gl.helper = null;
      gl.tag = null;
      gl.cursor = null;
      gl.editCursor = null;
      gl.editHandles = [];
      gl.patrolPickables = [];
      gl.pickables = [];
      gl.labels = [];
      gl.signature = '';
      gl.fitKey = '';
      $('gl3dMini').hidden = true;
      $('gl3dHint').hidden = true;
      if (gl.renderer) {
        gl.renderer.setClearColor(0x000000, 0);
        gl.renderer.clear();
      }
    }

    // Navigation is a play-mode overlay, independent of authored route layers.
    let questLine, questCache, questInfo;
    function readingTaskDialogue(node){
      const active=gl.playtest.activeDialogue;
      return !!active && (active.style==='fullscreen' || node.objectives?.some(o=>o.type==='complete_dialogue' && (o.dialogueId===active.dialogueId || !gl.playtest.completedDialogues.has(o.dialogueId) && active.speakerId && node.guideTargetId===active.speakerId)));
    }
    function currentMainTask(){
      if(!isWalk() || gl.cutscene.active || !state.data)return null;
      const done=gl.story.completed;
      let next=null;
      outer:for(const n of state.data.storyNodes||[]){
        if(n.branch==='side'||done.has(n.id)||(next && (next.step||0)<=(n.step||0)))continue;
        if(n.prereqs)for(const id of n.prereqs)if(!done.has(id))continue outer;
        next=n;
      }
      return next && !readingTaskDialogue(next)?next:null;
    }
    function questTarget(node){
      if(!node)return null;
      const data=state.data, p=gl.playtest, s=gl.story;
      let id=node.guideTargetId;
      if (s.failed.has(node.id)) {
        id=node.retryTargetId;
        if (!id) return null;
      }
      for (const o of node.objectives||[]) {
        if (id || evaluateStoryObjectiveRuntime(o,node)) continue;
        if (o.type==='interact'||o.type==='activate_trigger') id=(o.targetIds||[o.targetId]).find(x=>!p.activated.has(x));
        if (o.type==='complete_dialogue') {
          const chain=new Set([o.dialogueId]);
          for (const target of chain) for (const d of data.dialogues||[]) {
            if (d.nextDialogueId===target || d.onCompleteActions?.some(a=>a.type==='play_dialogue' && a.dialogueId===target)) chain.add(d.id);
          }
          id=G.collectTriggerRules(data).find(r=>r.triggerType==='interact' && r.actions.some(a=>a.type==='play_dialogue' && chain.has(a.dialogueId)))?.from[0];
        }
        if (o.type==='kill_enemies') id=(o.targetIds||[o.targetId]).find(x=>p.npcs.get(x)?.alive);
        if (o.npcId && o.type!=='npc_alive') id=o.npcId;
      }
      const npc=p.npcs.get(id);
      if (npc && !npc.hidden && npc.alive) return {id,nodeId:node.id,x:npc.x,z:npc.z,y:npc.y};
      const obj=data.objects?.find(o=>o.id===id);
      const rt=obj && G.resolveRuntimeObject(data,obj,{overrides:ctx.overrides(),liveCrates:p.crates});
      const door=data.doors?.find(d=>d.id===id);
      const pt=rt?.present?rt.center:door?door.points[0].map((x,i)=>(x+door.points[1][i])/2):null;
      if (pt) return {id,nodeId:node.id,x:pt[0],z:pt[1],y:rt?.baseY??data.floors.find(f=>f.id===door.floorId)?.elevation??0};
      const pos=node.position;
      return pos && {id:node.id,nodeId:node.id,x:pos[0],z:pos[1],y:pos[2]||0};
    }
    function findQuestPath(start,goal,overrides,miss) {
      const S=window.WorkbenchSpatial, data=state.data;
      const options={overrides,fromPlayer:true};
      const obj=data.objects?.find(x=>x.id===goal.id);
      if(!obj)return S.findUnifiedMultiLayerNavPath(data,start,goal,options);
      const rt=G.resolveRuntimeObject(data,obj,{overrides,liveCrates:gl.playtest.crates});
      if(!rt?.solid || !rt.present || rt.interactable===false)
        return S.findUnifiedMultiLayerNavPath(data,start,goal,options);
      const reach=Math.max(2.4,Number(data.meta?.player?.interactionRange)||2);
      let blockers;
      options.interactionRegion={radius:reach,miss,accept(end){
        if(Math.abs(end.y-goal.y)>2.2)return false;
        blockers??=S.collectUnifiedBlockers(data,goal.y,{overrides,ignoreCrateId:goal.id,liveCrates:gl.playtest.crates});
        return !S.segmentBlocked(end.x,end.z,goal.x,goal.z,blockers,.03) &&
          findBestWalkInteraction(end)?.entityId===goal.id;
      }};
      return S.findUnifiedMultiLayerNavPath(data,start,goal,options);
    }
    function updateQuestLine(now=performance.now(),node=currentMainTask()) {
      if (!ctx.questGuide) return;
      if (questLine && questLine.parent!==gl.scene) { questCache=null; questLine=null; }
      const goal=isWalk() && ctx.questGuide() && !gl.cutscene.active && questTarget(node);
      if (!goal) {
        if (questLine) questLine.visible=false;
        questCache=questInfo=null;
        return;
      }
      const T=gl.THREE, p=gl.player, start={x:p.x,z:p.z,y:p.footY};
      const overrides=ctx.overrides(), key=JSON.stringify([goal.nodeId,goal.id,overrides,gl.playtest.firedRules.size]);
      const reach=Math.max(2.4,Number(state.data.meta?.player?.interactionRange)||2);
      if(Math.hypot(start.x-goal.x,start.z-goal.z)<=reach){
        const candidate=findBestWalkInteraction();
        if(candidate?.entityId===goal.id && (candidate.kind==='interact'||candidate.kind==='interact_npc')){
          if(questLine)questLine.visible=false;
          questCache=null;
          questInfo={goal,start,stand:start,reachable:true,visible:false,inRange:true};
          return;
        }
      }
      const moved=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z,a.y-b.y);
      if (!questCache || questCache.scene!==gl.scene || questCache.key!==key || moved(questCache.start,start)>2 ||
        (now-questCache.t>=280 && (moved(questCache.goal,goal)>.3 || moved(questCache.start,start)>.35))) {
        const spatial=window.WorkbenchSpatial;
        const miss=questCache?.scene===gl.scene && questCache.key===key && moved(questCache.goal,goal)<.001
          ?questCache.miss:{searches:0};
        miss.reused=false;
        const raw=findQuestPath(start,goal,overrides,miss);
        // Drape long straight paths over uneven terrain instead of drawing through a hill.
        const path=raw?.length ? [start] : null;
        if (path) {
          const compiled=window.WorkbenchTerrain?.compileTerrain(state.data);
          const openingsByFloor=G.collectFloorOpenings(state.data,{overrides});
          for(let j=1;j<raw.length;j++) {
            const a=raw[j-1], b=raw[j], count=Math.min(160,Math.ceil(moved(a,b)/.75));
            for(let k=1;k<count;k++) {
              const f=k/count, x=a.x+(b.x-a.x)*f, z=a.z+(b.z-a.z)*f, y=a.y+(b.y-a.y)*f;
              const hit=spatial.sampleUnifiedGround(state.data,x,z,y,{compiled,openingsByFloor,overrides});
              path.push({x,z,y:hit?.walkable && Math.abs(hit.y-y)<1 ? hit.y : y});
            }
            path.push(b);
          }
        }
        questCache={key,goal,start,miss,scene:gl.scene,t:now,path,stand:path?.[path.length-1]};
      }
      const path=questCache.path;
      const stand=questCache.stand;
      const approach=stand && moved(stand,questCache.goal)>.1;
      questInfo={goal,start,stand,reachable:!!path,visible:false,regionSearches:questCache.miss.searches,reusedMiss:questCache.miss.reused};
      if (!path?.length || (!approach && moved(goal,start)<.55)) {
        if (questLine) questLine.visible=false;
        return;
      }
      if (!questLine) {
        questLine=new T.Line(new T.BufferGeometry(),new T.LineDashedMaterial({color:0xffda76,dashSize:.52,gapSize:.29,transparent:true,opacity:.96,depthWrite:false}));
        questLine.frustumCulled=false;
        questLine.renderOrder=6;
        gl.scene.add(questLine);
      }
      // Reuse GPU buffers. Advance dash phase in world metres toward the objective.
      let geo=questLine.geometry;
      const n=path.length;
      if (!geo.attributes.position || geo.attributes.position.count<n) {
        geo.dispose();
        geo=questLine.geometry=new T.BufferGeometry();
        const capacity=Math.max(64,n*2);
        geo.setAttribute('position',new T.BufferAttribute(new Float32Array(capacity*3),3));
        geo.setAttribute('lineDistance',new T.BufferAttribute(new Float32Array(capacity),1));
      }
      let prev=start, d=-((now*.0015)%.81);
      for (let i=0;i<n;i++) {
        const pt=i===0?start:i===n-1 && !approach && moved(goal,questCache.goal)<.5?goal:path[i];
        d+=moved(pt,prev);
        geo.attributes.position.setXYZ(i,pt.x,pt.y+.15,-pt.z);
        geo.attributes.lineDistance.setX(i,d);
        prev=pt;
      }
      geo.setDrawRange(0,n);
      geo.attributes.position.needsUpdate=geo.attributes.lineDistance.needsUpdate=true;
      questInfo.visible=questLine.visible=true;
      questInfo.points=n;
    }

    function draw(now) {
      gl.frame = 0;
      if (state.mode !== '3d' || !gl.renderer) return;
      if (worldDirty) syncVisuals();
      adaptResolution(now);
      const { width, height } = syncRendererSize();
      if (!gl.scene || !state.data) {
        reviewMenu.hidden = reviewCanvas.hidden = true;
        gl.renderer.setClearColor(0x000000, 0);
        gl.renderer.clear();
        drawMini();
        return;
      }
      const activeTask=currentMainTask();
      updateAdventureHud(activeTask);
      updateQuestLine(now,activeTask);
      applyCamera();
      updateDetailVisibility();
      // Labels keep a constant screen size; larger rooms win when labels collide (same rule as 2D).
      const pixelsPerUnit = height / (2 * Math.tan(gl.persp.fov * Math.PI / 360));
      const placed = [];
      const place = sprite => {
        const screen = sprite.position.clone().project(gl.camera);
        // Reject labels behind the camera before they can block labels in view.
        if (screen.z < -1 || screen.z >= 1) return null;
        const distance = Math.max(.1, gl.camera.position.distanceTo(sprite.position));
        const camFov = Number.isFinite(gl.camera?.fov) ? gl.camera.fov : DEFAULT_FOV;
        const scale = distance * .03 * camFov / DEFAULT_FOV;
        const h = scale * pixelsPerUnit / distance;
        const box = { x: (screen.x + 1) / 2 * width, y: (1 - screen.y) / 2 * height, w: h * sprite.userData.aspect / 2, h: h / 2 };
        if (box.x + box.w < 0 || box.x - box.w > width || box.y + box.h < 0 || box.y - box.h > height) return null;
        sprite.scale.set(scale * sprite.userData.aspect, scale, 1);
        return box;
      };
      if (gl.tag) {
        const box = place(gl.tag);
        gl.tag.visible = Boolean(box);
        if (box) placed.push(box);
      }
      for (const sprite of gl.labels) {
        if (gl.lod.dense && gl.lod.enabled) {
          const roomPixels = Math.sqrt(sprite.userData.area) * pixelsPerUnit;
          if (roomPixels < 14 * gl.camera.position.distanceTo(sprite.position)) {
            sprite.visible = false;
            continue;
          }
        }
        const box = place(sprite);
        sprite.visible = Boolean(box) && !placed.some(o => Math.abs(o.x - box.x) < o.w + box.w && Math.abs(o.y - box.y) < o.h + box.h);
        if (sprite.visible) placed.push(box);
      }
      gl.renderer.render(gl.scene, gl.camera);
      drawRouteReview(width, height);
      drawMini();
    }

    /* Minimap (top-right): the visible floor plan, the eye and the ground footprint of
       the view; clicking or dragging on it moves the camera there. */
    const MINI_MAX = 200, MINI_PAD = 8;

    function miniPlan() {
      const key = `${state.key}|${state.floor}|${state.revision}|${window.devicePixelRatio}`;
      if (gl.mini.key === key && gl.mini.plan && gl.mini.source === state.data) return;
      const terrain = window.WorkbenchTerrain?.compileTerrain(state.data);
      const visible = new Set((state.data.terrain?.surfaces || [])
        .filter(s => !s.floorId || ctx.floorMatches(s)).map(s => s.id));
      const surfaces = (terrain?.surfaces || [])
        .filter(s => visible.has(s.id) && s.bbox && s.walkable && s.triData.some(t => t.walkable))
        .sort((a, b) => a.layer - b.layer || a.bbox.maxY - b.bbox.maxY);
      const rooms = (state.data.rooms || []).filter(r => r.points?.length && ctx.floorMatches(r));
      const stairs = (state.data.stairs || []).filter(s => s.points?.length && ctx.floorMatches(s));
      // Fit playable geometry, not sky, backdrops or the bounds of a selected route.
      const b = surfaces.length ? { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity } : ctx.boundsOf(state.data, state.floor);
      if (surfaces.length) {
        const include = (x, z) => {
          b.minX = Math.min(b.minX, x); b.maxX = Math.max(b.maxX, x);
          b.minZ = Math.min(b.minZ, z); b.maxZ = Math.max(b.maxZ, z);
        };
        for (const { bbox } of surfaces) {
          include(bbox.minX, bbox.minZ); include(bbox.maxX, bbox.maxZ);
        }
        for (const shape of [...rooms, ...stairs]) for (const [x, z] of shape.points) include(x, z);
      }
      const w = Math.max(1, b.maxX - b.minX), d = Math.max(1, b.maxZ - b.minZ);
      const scale = (MINI_MAX - MINI_PAD * 2) / Math.max(w, d);
      const width = Math.round(w * scale + MINI_PAD * 2), height = Math.round(d * scale + MINI_PAD * 2);
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const plan = document.createElement('canvas');
      plan.width = width * ratio;
      plan.height = height * ratio;
      const c = plan.getContext('2d');
      c.scale(ratio, ratio);
      const to = ([x, z]) => [MINI_PAD + (x - b.minX) * scale, MINI_PAD + (b.maxZ - z) * scale];
      const trace = (points, close) => {
        c.beginPath();
        points.forEach((p, i) => (i ? c.lineTo(...to(p)) : c.moveTo(...to(p))));
        if (close) c.closePath();
      };
      // Use the same triangles as movement and rendering. A single fill avoids
      // hairline seams; only the perimeter is stroked, never mesh diagonals.
      if (surfaces.length) {
        c.fillStyle = '#16232e';
        c.fillRect(0, 0, width, height);
      }
      for (const s of surfaces) {
        c.beginPath();
        for (const t of s.triData) {
          if (!t.walkable) continue;
          c.moveTo(...to([t.a[0], t.a[2]]));
          c.lineTo(...to([t.b[0], t.b[2]]));
          c.lineTo(...to([t.c[0], t.c[2]]));
          c.closePath();
        }
        c.fillStyle = s.kind === 'bridge' ? '#e6b86f' : color3d(s.color, '#839b92');
        c.fill();
        if (s.kind !== 'bridge') {
          c.fillStyle = 'rgba(223,239,246,.26)';
          c.fill();
        }
        c.beginPath();
        for (const edge of s.boundaryEdges) {
          c.moveTo(...to(edge.a)); c.lineTo(...to(edge.b));
        }
        c.lineWidth = .85;
        c.strokeStyle = s.kind === 'bridge' ? '#fff1bf' : '#c1d4d4';
        c.stroke();
      }
      for (const room of [...rooms, ...stairs]) {
        trace(room.points, true);
        c.fillStyle = color3d(room.color, '#e7dcc5');
        c.fill();
        c.lineWidth = .8;
        c.strokeStyle = '#6b5b45';
        c.stroke();
      }
      const main = (state.data.routes || []).find(route => route.kind === 'main');
      if (main && state.layers?.routes !== false) {
        c.lineWidth = 1.2;
        c.strokeStyle = surfaces.length ? '#573c2b' : '#a34f40';
        if (surfaces.length) c.setLineDash([3, 3]);
        for (const section of ctx.visibleRouteSections(main)) {
          trace(section, false);
          c.stroke();
        }
      }
      Object.assign(gl.mini, { key, source: state.data, plan, map: { b, scale, width, height, ratio } });
      const mini = $('gl3dMini');
      mini.width = width * ratio;
      mini.height = height * ratio;
      mini.style.width = `${width}px`;
      mini.style.height = `${height}px`;
    }

    // Where the four screen corners land on the ground (pivot height); rays that
    // never reach it are clamped so a horizon view still shows a sensible wedge.
    function groundFootprint() {
      const THREE = gl.THREE, ray = new THREE.Raycaster(), height = isWalk() ? gl.walkState.footY : gl.pivot[1];
      return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => {
        ray.setFromCamera(new THREE.Vector2(x, y), gl.camera);
        const { origin, direction } = ray.ray;
        const t = direction.y < -1e-4 ? (height - origin.y) / direction.y : Infinity;
        // Limit the footprint of free-camera rays on the minimap.
        const reach = Math.min(Math.max(0, t), 250);
        return [origin.x + direction.x * reach, -(origin.z + direction.z * reach)];
      });
    }

    function drawMini() {
      const mini = $('gl3dMini');
      mini.hidden = !gl.mini.on || state.mode !== '3d' || !state.data;
      if (mini.hidden) return;
      miniPlan();
      const { b, scale, width, height, ratio } = gl.mini.map;
      const c = mini.getContext('2d');
      c.setTransform(ratio, 0, 0, ratio, 0, 0);
      c.clearRect(0, 0, width, height);
      c.drawImage(gl.mini.plan, 0, 0, width, height);
      const to = ([x, z]) => [MINI_PAD + (x - b.minX) * scale, MINI_PAD + (b.maxZ - z) * scale];
      gl.mini.footprint = groundFootprint();
      c.beginPath();
      gl.mini.footprint.forEach((p, i) => (i ? c.lineTo(...to(p)) : c.moveTo(...to(p))));
      c.closePath();
      c.fillStyle = 'rgba(123,201,219,.10)';
      c.fill();
      c.lineWidth = 1;
      c.strokeStyle = 'rgba(93,168,184,.7)';
      c.stroke();
      if (!isWalk()) {
        const [px, py] = to([gl.pivot[0], -gl.pivot[2]]);
        c.strokeStyle = '#2f403b';
        c.beginPath();
        c.moveTo(px - 4, py); c.lineTo(px + 4, py); c.moveTo(px, py - 4); c.lineTo(px, py + 4);
        c.stroke();
      }
      if (gl.walkState.navPath && gl.walkState.navPath.length >= 2) {
        c.save();
        c.beginPath();
        gl.walkState.navPath.forEach((wp, idx) => {
          const [px, py] = to([wp.x, wp.z]);
          if (idx === 0) c.moveTo(px, py); else c.lineTo(px, py);
        });
        c.strokeStyle = '#d48a1e';
        c.lineWidth = 2;
        c.setLineDash([4, 3]);
        c.stroke();
        const last = gl.walkState.navPath[gl.walkState.navPath.length - 1];
        const [gx, gy] = to([last.x, last.z]);
        c.setLineDash([]);
        c.fillStyle = '#d48a1e';
        c.beginPath();
        c.arc(gx, gy, 3.8, 0, Math.PI * 2);
        c.fill();
        c.restore();
      }
      {
        // Eye and heading in plan space (world z is plan -z).
        const [ex, ey] = to([gl.cam.x, -gl.cam.z]);
        const heading = [-Math.cos(gl.cam.yaw), Math.sin(gl.cam.yaw)];
        c.save();
        c.translate(ex, ey);
        c.rotate(Math.atan2(-heading[1], heading[0]));
        c.beginPath();
        c.moveTo(8, 0); c.lineTo(-5, -5); c.lineTo(-3, 0); c.lineTo(-5, 5); c.closePath();
        c.strokeStyle = '#15232c'; c.lineWidth = 2.5; c.lineJoin = 'round'; c.stroke();
        c.fillStyle = '#ffdb59'; c.fill();
        c.restore();
      }
    }

    // Minimap click/drag → move the view so that plan point is in the middle.
    function miniTeleport(event) {
      const { b, scale } = gl.mini.map || {};
      if (!b) return;
      const rect = $('gl3dMini').getBoundingClientRect();
      const x = b.minX + (event.clientX - rect.left - MINI_PAD) / scale;
      const z = b.maxZ - (event.clientY - rect.top - MINI_PAD) / scale;
      if (isWalk()) {
        const ids = ctx.selectedFloorIds ? ctx.selectedFloorIds() : [];
        const singleFloor = !(ctx.isAllFloors ? ctx.isAllFloors() : state.floor === 'all') && ids.length === 1 ? ids[0] : null;
        walkToPlanPoint(x, z, singleFloor);
        return;
      }
      lookAtPoint([x, z, gl.pivot[1]]);
    }

    function request() {
      if (!gl.frame) gl.frame = requestAnimationFrame(draw);
    }

    const snapGrid3d = (v, free, step = .5) => {
      const s = free ? .05 : step;
      return Number((Math.round(v / s) * s).toFixed(2));
    };
    const rectPoints3d = (minX, minZ, maxX, maxZ) => [[minX, minZ], [maxX, minZ], [maxX, maxZ], [minX, maxZ]];
    const isAxisAlignedRect3d = pts => {
      if (!Array.isArray(pts) || pts.length !== 4) return false;
      const xs = pts.map(p => p[0]), zs = pts.map(p => p[1]);
      const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
      if (maxX - minX < .05 || maxZ - minZ < .05) return false;
      const eps = .06;
      return pts.every(p => (Math.abs(p[0] - minX) < eps || Math.abs(p[0] - maxX) < eps) && (Math.abs(p[1] - minZ) < eps || Math.abs(p[1] - maxZ) < eps));
    };

    function highlight() {
      if (!gl.scene) return;
      for (const key of ['helper', 'tag']) {
        if (!gl[key]) continue;
        gl.scene.remove(gl[key]);
        disposeObject(gl[key]);
        gl[key] = null;
      }
      for (const h of gl.editHandles) {
        gl.scene.remove(h);
        disposeObject(h);
      }
      gl.editHandles = [];
      const changed = gl.lastSelected !== state.selected;
      gl.lastSelected = state.selected;
      if (!state.selected) return;
      const box = boxOf(state.selected);
      if (box.isEmpty()) return;
      const center = box.getCenter(new gl.THREE.Vector3());
      if (changed) gl.pivot = [center.x, center.y, center.z]; // Alt+drag orbits the selection, as in UE
      box.expandByScalar(.25);
      gl.helper = new gl.THREE.Box3Helper(box, 0x64825f);
      gl.scene.add(gl.helper);
      const entity = ctx.entityById(state.selected);
      gl.tag = textSprite(gl.THREE, entity?.name || state.selected, { color: '#ffffff', background: 'rgba(100,130,95,.95)' });
      gl.tag.position.set(center.x, box.max.y + .6, center.z);
      gl.tag.renderOrder = 11;
      gl.scene.add(gl.tag);
      // 3D corner resize handles in edit mode for rectangular rooms / objects / stairs / water
      if (!isWalk() && state.tool === 'edit') {
        const raw = ctx.findRawEntity?.(state.selected);
        if (raw && ['room', 'object', 'stairs', 'water'].includes(raw.type) && isAxisAlignedRect3d(raw.entity.points)) {
          const xs = raw.entity.points.map(p => p[0]);
          const zs = raw.entity.points.map(p => p[1]);
          const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
          const hy = Math.max(elevationOf(raw.entity.floorId || raw.entity.fromFloorId) + .22, box.max.y + .06);
          const handleR = Math.max(.18, Math.min(.42, pivotDistance() * .0075));
          const corners = [['sw', minX, minZ], ['se', maxX, minZ], ['ne', maxX, maxZ], ['nw', minX, maxZ]];
          for (const [corner, cx, cz] of corners) {
            const handle = new gl.THREE.Mesh(
              new gl.THREE.SphereGeometry(handleR, 12, 10),
              new gl.THREE.MeshBasicMaterial({ color: 0x2f6ee5, depthTest: false }),
            );
            handle.position.set(cx, hy, -cz);
            handle.renderOrder = 12;
            handle.userData = { type: 'resize-handle', corner, entityId: state.selected };
            gl.scene.add(handle);
            gl.editHandles.push(handle);
          }
        }
      }
    }

    /* Pacing cursor from the 2D chart: aggro ring on the floor + a marker post.
       Kept outside build() so hovering the chart never rebuilds the scene. */
    function setCursor(point, radius = 8) {
      gl.cursorPoint = point ? { point, radius } : null;
      paintCursor();
      request();
    }

    function paintCursor() {
      if (!gl.scene) return;
      if (gl.cursor) {
        gl.scene.remove(gl.cursor);
        disposeObject(gl.cursor);
        gl.cursor = null;
      }
      if (!gl.cursorPoint) return;
      const THREE = gl.THREE;
      const { point: [x, z, y], radius } = gl.cursorPoint;
      const group = new THREE.Group();
      const flat = mesh => { mesh.rotation.x = -Math.PI / 2; mesh.renderOrder = 9; return mesh; };
      group.add(flat(new THREE.Mesh(new THREE.CircleGeometry(radius, 64), new THREE.MeshBasicMaterial({ color: 0x64825f, transparent: true, opacity: .1, depthWrite: false, side: THREE.DoubleSide }))));
      group.add(flat(new THREE.Mesh(new THREE.RingGeometry(radius - .12, radius, 64), new THREE.MeshBasicMaterial({ color: 0x64825f, transparent: true, opacity: .8, depthTest: false, side: THREE.DoubleSide }))));
      const post = new THREE.Mesh(new THREE.CylinderGeometry(.1, .1, 3, 10), new THREE.MeshBasicMaterial({ color: 0x64825f }));
      post.position.y = 1.5;
      const head = new THREE.Mesh(new THREE.SphereGeometry(.35, 16, 12), new THREE.MeshBasicMaterial({ color: 0x64825f }));
      head.position.y = 3.1;
      group.add(post, head);
      group.position.set(x, y + .07, -z);
      gl.scene.add(group);
      gl.cursor = group;
    }

    // Bring a plan point [x, z, elevation] to the middle of the view.
    function lookAtPoint([x, z, y]) {
      frame([x, y + 1, -z], Math.max(10, Math.min(80, pivotDistance())));
      request();
    }

    // Called after every 2D render: rebuild only when map/floor/layers changed.
    function sync() {
      if (state.mode !== '3d' || !gl.renderer) return;
      if (!state.data) {
        clearScene();
        return;
      }
      $('gl3dHint').hidden = false;
      const signature = JSON.stringify([state.key, state.revision, state.floor, state.layers, gl.cutaway, gl.shadows, isWalk(), isIso() && !gl.isoWalls, ctx.exitKey?.(), ctx.theme?.()]);
      if (signature !== gl.signature || !gl.scene || gl.builtData !== state.data) {
        gl.builtData = state.data;
        gl.cursor = null; // its meshes went with the old scene
        gl.mini.plan = null;
        build();
        paintCursor();
        gl.signature = signature;
      } else syncVisuals();
      const fitKey = `${state.key}|${state.floor}`;
      if (fitKey !== gl.fitKey) {
        gl.fitKey = fitKey;
        fit();
      }
      highlight();
      request();
    }

    function makeRaycaster(clientX, clientY) {
      const rect = $('gl3d').getBoundingClientRect();
      const pointer = new gl.THREE.Vector2(
        ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
        -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1,
      );
      applyCamera();
      const raycaster = new gl.THREE.Raycaster();
      raycaster.params.Line.threshold = .3;
      raycaster.setFromCamera(pointer, gl.camera);
      return raycaster;
    }

    function pickEntityHit(raycaster) {
      const groups = gl.lod.pickGroups;
      const pickables = gl.lod.chunks.length
        ? gl.pickables.filter(object => object.visible && groups.get(object)?.visible !== false)
        : gl.pickables.filter(o=>o.visible);
      return raycaster.intersectObjects(pickables, false).find(hit => !hit.object.userData.inspectionOverlay);
    }

    function pick(clientX, clientY) {
      if (!gl.scene) return null;
      const raycaster = makeRaycaster(clientX, clientY);
      // Click through inspection roofs to the room contents; roofs remain
      // selectable and focusable from the outline.
      const hit = pickEntityHit(raycaster);
      return hit ? hit.object.userData.id : null;
    }

    function pickEditHit(clientX, clientY) {
      if (!gl.scene) return null;
      const raycaster = makeRaycaster(clientX, clientY);
      const rect = $('gl3d').getBoundingClientRect();
      const projectObjScreen = obj => {
        const wp = new gl.THREE.Vector3();
        obj.getWorldPosition(wp);
        const proj = wp.project(gl.camera);
        if (proj.z <= -1 || proj.z >= 1) return null;
        return { x: rect.left + (proj.x + 1) / 2 * rect.width, y: rect.top + (1 - proj.y) / 2 * rect.height };
      };
      const findNearestGizmo = (list, maxPx = 14, centerScreen = null) => {
        if (!list.length) return null;
        const direct = raycaster.intersectObjects(list, false)[0];
        if (direct) {
          if (!centerScreen) return direct;
          const sp = projectObjScreen(direct.object);
          if (!sp || Math.hypot(sp.x - clientX, sp.y - clientY) <= Math.hypot(centerScreen.x - clientX, centerScreen.y - clientY) * .85) {
            return direct;
          }
        }
        let best = null, bestD = maxPx;
        for (const obj of list) {
          const sp = projectObjScreen(obj);
          if (!sp) continue;
          const d = Math.hypot(sp.x - clientX, sp.y - clientY);
          if (centerScreen) {
            const dc = Math.hypot(centerScreen.x - clientX, centerScreen.y - clientY);
            if (d >= dc * .75) continue; // closer to entity center -> prefer body move over corner resize
          }
          if (d <= bestD) { bestD = d; best = obj; }
        }
        return best ? { object: best } : null;
      };
      const selCenter = gl.editHandles.length && state.selected ? screenOf(state.selected) : null;
      const handleHit = findNearestGizmo(gl.editHandles, 9, selCenter);
      if (handleHit) return handleHit;
      const pinHit = findNearestGizmo(gl.patrolPickables, 14);
      if (pinHit) return pinHit;
      return pickEntityHit(raycaster) || null;
    }

    function raycastFloorPlane(clientX, clientY, planeY = 0) {
      if (!gl.scene || !gl.camera) return null;
      const raycaster = makeRaycaster(clientX, clientY);
      const plane = new gl.THREE.Plane(new gl.THREE.Vector3(0, 1, 0), -planeY);
      const hit = new gl.THREE.Vector3();
      if (!raycaster.ray.intersectPlane(plane, hit)) return null;
      if (!Number.isFinite(hit.x) || !Number.isFinite(hit.z) || Math.hypot(hit.x, hit.z) > 5000) return null;
      return [Number(hit.x.toFixed(2)), Number((-hit.z).toFixed(2))];
    }

    function raycastEditPoint(clientX, clientY, preferredFloorId = null) {
      if (!gl.scene || !gl.camera) return null;
      const raycaster = makeRaycaster(clientX, clientY);
      const fallbackFloorId = preferredFloorId || ctx.activeEditFloorId?.() || state.data?.floors?.[0]?.id || '1F';
      const hit = pickEntityHit(raycaster);
      if (hit) {
        const hitEnt = ctx.entityById?.(hit.object.userData.id);
        const floorId = hitEnt?.floorId || hitEnt?.fromFloorId || fallbackFloorId;
        return {
          pt: [Number(hit.point.x.toFixed(2)), Number((-hit.point.z).toFixed(2))],
          floorId,
          y: elevationOf(floorId),
          hitId: hit.object.userData.id,
          hitType: hit.object.userData.type,
        };
      }
      const y = elevationOf(fallbackFloorId);
      const pt = raycastFloorPlane(clientX, clientY, y);
      if (!pt) return null;
      return { pt, floorId: fallbackFloorId, y, hitId: null, hitType: null };
    }

    function hideEditCursor() {
      if (gl.editCursor && gl.editCursor.visible) {
        gl.editCursor.visible = false;
        request();
      }
    }

    function updateEditCursor(clientX, clientY) {
      if (!gl.scene || isWalk() || !['place', 'patrol-pick'].includes(state.tool)) {
        hideEditCursor();
        return;
      }
      const hit = raycastEditPoint(clientX, clientY);
      if (!hit) {
        hideEditCursor();
        return;
      }
      const THREE = gl.THREE;
      const isPatrol = state.tool === 'patrol-pick';
      const colorHex = isPatrol ? 0xe05a2b : 0x287c7b;
      if (!gl.editCursor) {
        const group = new THREE.Group();
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(.32, .48, 28),
          new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.DoubleSide, transparent: true, opacity: .9, depthTest: false }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.renderOrder = 13;
        const dot = new THREE.Mesh(
          new THREE.CircleGeometry(.12, 16),
          new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.DoubleSide, transparent: true, opacity: .95, depthTest: false }),
        );
        dot.rotation.x = -Math.PI / 2;
        dot.renderOrder = 13;
        group.add(ring, dot);
        group.userData = { ring, dot, colorHex };
        gl.scene.add(group);
        gl.editCursor = group;
      } else if (gl.editCursor.userData.colorHex !== colorHex) {
        gl.editCursor.userData.ring.material.color.setHex(colorHex);
        gl.editCursor.userData.dot.material.color.setHex(colorHex);
        gl.editCursor.userData.colorHex = colorHex;
      }
      gl.editCursor.position.set(hit.pt[0], hit.y + .08, -hit.pt[1]);
      gl.editCursor.visible = true;
      request();
    }

    function screenOfPoint(x, z, y = 0) {
      if (!gl.scene || !gl.camera) return null;
      applyCamera();
      const projected = new gl.THREE.Vector3(x, y, -z).project(gl.camera);
      const rect = $('gl3d').getBoundingClientRect();
      return {
        x: rect.left + (projected.x + 1) / 2 * rect.width,
        y: rect.top + (1 - projected.y) / 2 * rect.height,
        valid: projected.z > -1 && projected.z < 1,
      };
    }

    function syncGlToolClasses() {
      const host = $('gl3d');
      if (!host) return;
      const activeTool = isWalk() ? null : state.tool;
      host.classList.toggle('tool-edit', activeTool === 'edit');
      host.classList.toggle('tool-place', activeTool === 'place');
      host.classList.toggle('tool-patrol-pick', activeTool === 'patrol-pick');
      host.classList.toggle('tool-link', activeTool === 'link');
    }

    function screenOf(id) {
      const box = boxOf(id);
      if (box.isEmpty()) return null;
      applyCamera();
      const center = box.getCenter(new gl.THREE.Vector3()).project(gl.camera);
      const rect = $('gl3d').getBoundingClientRect();
      return { x: rect.left + (center.x + 1) / 2 * rect.width, y: rect.top + (1 - center.y) / 2 * rect.height };
    }

    // Toolbar +/−, pinch and Alt+right-drag: dolly toward / away from the pivot (2.5D: scale).
    function zoom(factor) {
      if (!gl.scene) return;
      const distance = pivotDistance();
      const next = Math.max(1, Math.min(600, distance * factor));
      const t = 1 - next / Math.max(1e-6, distance);
      gl.cam.x += (gl.pivot[0] - gl.cam.x) * t;
      gl.cam.y += (gl.pivot[1] - gl.cam.y) * t;
      gl.cam.z += (gl.pivot[2] - gl.cam.z) * t;
      request();
    }

    // Swing the eye around the pivot and keep looking at it (Alt+left-drag).
    function orbit(dx, dy) {
      const distance = Math.max(.5, pivotDistance());
      const toPivot = [gl.pivot[0] - gl.cam.x, gl.pivot[1] - gl.cam.y, gl.pivot[2] - gl.cam.z].map(v => v / distance);
      const pitch = clampPitch(Math.asin(Math.max(-1, Math.min(1, -toPivot[1]))) + dy * .006);
      const yaw = Math.atan2(-toPivot[2], -toPivot[0]) + dx * .008;
      Object.assign(gl.cam, { yaw, pitch });
      frame(gl.pivot, distance);
    }

    // Turn the view in place (right-drag).
    function look(dx, dy) {
      gl.cam.yaw += dx * .004;
      gl.cam.pitch = clampPitch(gl.cam.pitch + dy * .004);
    }

    // Pan the camera in screen space; it follows the mouse (middle-drag / left+right).
    function pan(dx, dy) {
      const scale = Math.max(5, pivotDistance()) / Math.max(300, $('gl3d').clientHeight) * 1.1;
      const forward = forwardOf(gl.cam.yaw, gl.cam.pitch);
      const right = rightOf(gl.cam.yaw);
      const up = [right[1] * forward[2] - right[2] * forward[1], right[2] * forward[0] - right[0] * forward[2], right[0] * forward[1] - right[1] * forward[0]];
      moveEye(right, dx * scale);
      moveEye(up, -dy * scale);
    }

    // Left-drag: vertical moves along the ground, horizontal turns (UE default).
    function walk(dx, dy) {
      gl.cam.yaw += dx * .005;
      moveEye([-Math.cos(gl.cam.yaw), 0, -Math.sin(gl.cam.yaw)], -dy * flySpeed() * .012);
    }

    // Toolbar turns the free camera around its focus.
    function rotateStep(sign) {
      const distance = Math.max(.5, pivotDistance());
      gl.cam.yaw += sign * Math.PI / 2;
      frame(gl.pivot, distance);
      request();
    }

    function setView(view) {
      if (view === gl.view || !gl.renderer) return;
      stopFlying();
      const leavingWalk = gl.view === 'walk' && view !== 'walk';
      // Iso may hide walls (display-only toggle), so entering / leaving iso can change the scene.
      const isoChange = (view === 'iso') !== (gl.view === 'iso');
      if (leavingWalk) {
        stopPlaytestLoop();
        hidePlaytestHud();
        if (gl.walkState.prevCutaway !== null) {
          gl.cutaway = gl.walkState.prevCutaway;
          gl.walkState.prevCutaway = null;
          gl.cam.fov = DEFAULT_FOV;
        }
      }
      if (view === 'iso') {
        const distance = Math.max(8, pivotDistance());
        Object.assign(gl.cam, { yaw: snapIsoYaw(gl.cam.yaw), pitch: ISO_PITCH, fov: DEFAULT_FOV });
        frame(gl.pivot, distance);
      } else if (view === 'walk') {
        enterWalkMode();
      }
      gl.view = view;
      syncTools();
      if (view === 'walk' || leavingWalk || isoChange) sync();
      if (view === 'walk') startPlaytestLoop();
      try {
        const params = new URLSearchParams(location.hash.replace(/^#/, ''));
        if (view === 'iso') params.set('cam', 'iso');
        else if (view === 'walk') params.set('cam', 'walk');
        else params.delete('cam');
        history.replaceState(null, '', `${location.pathname}${location.search}#${params}`);
      } catch (_) {}
      request();
      window.dispatchEvent(new CustomEvent('workbench:mode-changed', { detail: { mode: state.mode, view: gl.view } }));
    }

    const HINTS = {
      persp: '<b>WASD</b> 飞行 · <b>右键</b>拖动环视 · <b>Q/E</b> 降/升 · <b>F</b> 聚焦 · <b>?</b> 全部操作',
      iso: '<b>俯览</b> · <b>WASD</b> 飞行 · <b>右键</b>拖动环视 · 滚轮调速 · <b>F</b> 聚焦 · <b>?</b> 全部操作',
      walk: '<b>第一人称漫游</b> · <b>WASD</b> 行走 · <b>F</b> 交互机关/模拟击杀 · <b>点小地图</b>跨层寻路爬楼梯',
    };

    const EDIT_HINTS_3D = {
      edit: '<b>3D 编辑</b> · 左键拖动物体/房间移动 · 拖蓝点缩放 · <b>右键</b>环视 · <b>Alt+左键</b>旋转 · <b>Delete</b> 删除 · <b>Ctrl+Z</b> 撤销',
      place: '<b>3D 放置</b> · 左键点击楼面放置（Shift 连续放）· <b>右键</b>环视 · <b>Esc</b> 退出',
      link: '<b>3D 连线</b> · 第 1 步点触发源，第 2 步点目标 · <b>右键</b>环视 · <b>Esc</b> 退出',
      'patrol-pick': '<b>3D 选巡逻点</b> · 左键点击巡逻落点 · <b>右键</b>环视 · <b>Esc</b> 退出',
    };

    function syncTools() {
      const pairs = [['viewPerspBtn', gl.view === 'persp'], ['viewIsoBtn', isIso()], ['viewWalkBtn', isWalk()], ['cutBtn', gl.cutaway], ['isoWallsBtn', gl.isoWalls], ['shadowBtn', gl.shadows], ['lodBtn', gl.lod.enabled], ['miniBtn', gl.mini.on], ['trailBtn',gl.trailVisible], ['debugMarkersBtn',gl.debugMarkersVisible], ['questGuideBtn',ctx.questGuide?.()]];
      for (const [id, on] of pairs) {
        const el = $(id);
        if (!el) continue;
        el.classList.toggle('active', on);
        el.setAttribute('aria-pressed', String(on));
      }
      if ($('questGuideBtn')) $('questGuideBtn').hidden = !isWalk();
      if ($('debugMarkersBtn')) $('debugMarkersBtn').hidden = !isWalk();
      if ($('trailBtn')) $('trailBtn').hidden = !isWalk();
      const autoBtn = $('walkAutoBtn');
      if (autoBtn) autoBtn.hidden = !isWalk();
      // The wall display toggle belongs to the iso view only (walk always shows the real building).
      const isoWallsBtn = $('isoWallsBtn');
      if (isoWallsBtn) isoWallsBtn.hidden = !isIso();
      const resetBtn = $('walkResetBtn');
      if (resetBtn) resetBtn.hidden = !isWalk();
      syncGlToolClasses();
      if (isWalk()) updateWalkHud();
      else setHudMarkup($('gl3dHint'),(state.tool && EDIT_HINTS_3D[state.tool]) || HINTS[gl.view] || HINTS.persp);
    }

    /* Keyboard flight. WASD / QE / Z C only while the right button is held (UE);
       arrows and PageUp/PageDown work any time 3D is shown. Never while typing. */
    const RMB_KEYS = { KeyW: 'forward', KeyS: 'back', KeyA: 'left', KeyD: 'right', KeyE: 'up', KeyQ: 'down', KeyZ: 'fovOut', KeyC: 'fovIn' };
    const FREE_KEYS = { ArrowUp: 'forward', ArrowDown: 'back', ArrowLeft: 'left', ArrowRight: 'right', PageUp: 'up', PageDown: 'down' };
    const typing = target => target instanceof Element && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

    function flyBaseSpeed() {
      if (!state.data) return 10;
      const b = ctx.boundsOf(state.data, state.floor);
      return Math.max(4, Math.min(30, Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ) * .2));
    }

    function flySpeed() {
      return flyBaseSpeed() * FLY_SPEED_SCALE * SPEED_LEVELS[gl.fly.level] * (gl.fly.shift ? 3 : 1);
    }

    function showFlySpeed() {
      $('gl3dSpeed').textContent = `相机速度 ${gl.fly.level + 1}/${SPEED_LEVELS.length} · ${flySpeed().toFixed(1)} m/s`;
      $('gl3dSpeed').hidden = false;
      clearTimeout(showFlySpeed.timer);
      showFlySpeed.timer = setTimeout(() => { $('gl3dSpeed').hidden = true; }, 1200);
    }

    function flyTick(now) {
      gl.fly.frame = 0;
      if (state.mode !== '3d' || !state.data || !gl.fly.keys.size) {
        gl.fly.last = 0;
        return;
      }
      const dt = gl.fly.last ? Math.min(.05, (now - gl.fly.last) / 1000) : 1 / 60;
      gl.fly.last = now;
      if (isWalk()) {
        // Walk-mode keyboard movement is stepped inside playtestFrame -> stepPlaytest's fixed-timestep loop
        // so horizontal + vertical jump motion stays 100% deterministic across 30/60/120fps.
        gl.fly.last = 0;
        return;
      }
      const forward = forwardOf(gl.cam.yaw, gl.cam.pitch);
      const right = rightOf(gl.cam.yaw);
      const axes = { forward: [forward, 1], back: [forward, -1], right: [right, 1], left: [right, -1], up: [[0, 1, 0], 1], down: [[0, 1, 0], -1] };
      const move = [0, 0, 0];
      for (const key of gl.fly.keys) {
        if (key === 'fovOut') gl.cam.fov = Math.min(120, gl.cam.fov + 60 * dt);
        if (key === 'fovIn') gl.cam.fov = Math.max(10, gl.cam.fov - 60 * dt);
        if (!axes[key]) continue;
        const [vector, sign] = axes[key];
        for (let i = 0; i < 3; i++) move[i] += vector[i] * sign;
      }
      const length = Math.hypot(...move);
      if (length > 0) moveEye(move, flySpeed() * dt / length);
      draw();
      gl.fly.frame = requestAnimationFrame(flyTick);
    }

    function setFlyKey(code, down) {
      const action = RMB_KEYS[code] || FREE_KEYS[code];
      if (!action) return false;
      if (down && isWalk() && gl.walkState.navPath) stopAutoWalk();
      if (down) gl.fly.keys.add(action);
      else releaseAction(action);
      if (gl.fly.keys.size && !gl.fly.frame) gl.fly.frame = requestAnimationFrame(flyTick);
      return true;
    }

    // Z/C zoom only lasts while held; letting go springs the FOV back (UE).
    function releaseAction(action) {
      gl.fly.keys.delete(action);
      if ((action === 'fovOut' || action === 'fovIn') && gl.cam.fov !== DEFAULT_FOV) {
        gl.cam.fov = DEFAULT_FOV;
        request();
      }
    }

    function setRightButton(down) {
      if (gl.fly.rmb === down) return;
      gl.fly.rmb = down;
    }

    function stopFlying() {
      stopAutoWalk();
      for (const action of [...gl.fly.keys]) releaseAction(action);
      gl.fly.shift = false;
      gl.fly.rmb = false;
    }

    function bind() {
      const host = $('gl3d');
      const pinchDistance = () => {
        const [a, b] = [...gl.pointers.values()];
        return Math.hypot(a.x - b.x, a.y - b.y) || 1;
      };
      // Which drag the current button chord means (re-read on every move, so pressing a
      // second button mid-drag switches mode like UE's left+right pan).
      const dragMode = event => {
        if (event.pointerType === 'touch') return 'orbit';
        const left = event.buttons & 1, right = event.buttons & 2, middle = event.buttons & 4;
        if (event.altKey) return left ? 'orbit' : right ? 'dolly' : middle ? 'pan' : null;
        if (middle || (left && right)) return 'pan';
        if (right) return 'look';
        if (left) return event.shiftKey ? 'pan' : 'walk';
        return null;
      };
      host.addEventListener('contextmenu', event => event.preventDefault());
      host.addEventListener('pointerleave', () => hideEditCursor());
      host.addEventListener('pointerdown', event => {
        if (!gl.scene || !state.data) return;
        host.setPointerCapture(event.pointerId);
        gl.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        host.focus({ preventScroll: true });
        if (event.button === 1) event.preventDefault();
        setRightButton(!!(event.buttons & 2));
        let edit3d = null;
        if (event.button === 0 && !event.altKey && !event.shiftKey && !isWalk() && gl.pointers.size === 1 && state.tool === 'edit') {
          const hit = pickEditHit(event.clientX, event.clientY);
          if (hit) {
            const ud = hit.object.userData || {};
            if (ud.type === 'resize-handle') {
              const raw = ctx.findRawEntity?.(ud.entityId);
              if (raw && raw.entity?.points?.length === 4) {
                const ent = raw.entity;
                const planeY = elevationOf(ent.floorId || ent.fromFloorId);
                const startPt = raycastFloorPlane(event.clientX, event.clientY, planeY);
                if (startPt) {
                  const xs = ent.points.map(p => p[0]);
                  const zs = ent.points.map(p => p[1]);
                  const activeSt = raw.type === 'object' && Array.isArray(ent.states) && ent.states.length
                    ? ent.states.find(s => s.id === ((ctx.overrides?.() || {})[ent.id] ?? ent.initialState ?? ent.states[0].id))
                    : null;
                  edit3d = {
                    kind: 'resize',
                    entityType: raw.type,
                    entity: ent,
                    activeSt,
                    corner: ud.corner,
                    origBox: { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) },
                    planeY,
                    startPt,
                    snapshotTaken: false,
                    selectId: ent.id,
                  };
                }
              }
            } else if (ud.type === 'patrol-pin') {
              const raw = ctx.findRawEntity?.(ud.patrolEnemyId);
              const G = window.WorkbenchGeometry;
              const curPatrol = raw?.entity && G?.resolveEnemyPatrol ? G.resolveEnemyPatrol(raw.entity, state.data) : null;
              const planeY = elevationOf(ud.floorId || raw?.entity?.floorId);
              const startPt = raycastFloorPlane(event.clientX, event.clientY, planeY);
              if (raw?.entity && curPatrol?.point && startPt) {
                edit3d = {
                  kind: 'patrol-pt',
                  entity: raw.entity,
                  origPt: [...curPatrol.point],
                  planeY,
                  startPt,
                  snapshotTaken: false,
                  selectId: raw.entity.id,
                };
              }
            } else if (ud.id) {
              const raw = ctx.findRawEntity?.(ud.id);
              if (raw && ['enemy', 'object', 'door', 'window', 'stairs', 'water', 'room'].includes(raw.type)) {
                const ent = raw.entity;
                const planeY = elevationOf(ent.floorId || ent.fromFloorId);
                const startPt = raycastFloorPlane(event.clientX, event.clientY, planeY);
                if (startPt) {
                  const origPoints = ent.points ? ent.points.map(p => [...p]) : null;
                  const activeSt = raw.type === 'object' && Array.isArray(ent.states) && ent.states.length
                    ? ent.states.find(s => s.id === ((ctx.overrides?.() || {})[ent.id] ?? ent.initialState ?? ent.states[0].id))
                    : null;
                  const childEnemies = raw.type === 'room'
                    ? (state.data.enemies || []).filter(e => e.roomId === ent.id && Array.isArray(e.center)).map(e => ({ enemy: e, origCenter: [...e.center] }))
                    : null;
                  edit3d = {
                    kind: raw.type,
                    entity: ent,
                    activeSt,
                    childEnemies,
                    origCenter: ent.center ? [...ent.center] : null,
                    origPoints,
                    origStPoints: activeSt?.points ? activeSt.points.map(p => [...p]) : null,
                    planeY,
                    startPt,
                    snapshotTaken: false,
                    selectId: ent.id,
                  };
                }
              }
            }
          }
        }
        hideEditCursor();
        gl.drag = {
          x: event.clientX, y: event.clientY, travel: gl.drag?.travel || 0,
          button: event.button, alt: event.altKey,
          mode: edit3d ? 'edit3d' : dragMode(event),
          edit3d,
          pinch: gl.pointers.size === 2 ? pinchDistance() : 0,
        };
        host.classList.add('dragging');
      });
      host.addEventListener('pointermove', event => {
        if (!gl.drag) {
          updateEditCursor(event.clientX, event.clientY);
          return;
        }
        if (!gl.pointers.has(event.pointerId)) return;
        gl.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (gl.pointers.size === 2) {
          const distance = pinchDistance();
          if (gl.drag.pinch) zoom(gl.drag.pinch / distance);
          gl.drag.pinch = distance;
          gl.drag.travel += 10;
          return;
        }
        const dx = event.clientX - gl.drag.x, dy = event.clientY - gl.drag.y;
        gl.drag.x = event.clientX;
        gl.drag.y = event.clientY;
        gl.drag.travel += Math.abs(dx) + Math.abs(dy);
        if (gl.drag.travel <= 4) return;
        const op = gl.drag.edit3d;
        if (op) {
          if (!op.snapshotTaken) {
            ctx.pushUndoSnapshot?.();
            op.snapshotTaken = true;
          }
          const curPt = raycastFloorPlane(event.clientX, event.clientY, op.planeY);
          if (!curPt) return;
          const free = event.shiftKey;
          const dpx = ctx.snapCoord ? ctx.snapCoord(curPt[0] - op.startPt[0], free) : Number((curPt[0] - op.startPt[0]).toFixed(2));
          const dpy = ctx.snapCoord ? ctx.snapCoord(curPt[1] - op.startPt[1], free) : Number((curPt[1] - op.startPt[1]).toFixed(2));
          if (op.kind === 'resize') {
            const minSize = op.entityType === 'room' ? 2.0 : .5;
            let { minX, maxX, minZ, maxZ } = op.origBox;
            const nx = snapGrid3d(curPt[0], free, .5);
            const nz = snapGrid3d(curPt[1], free, .5);
            if (op.corner.includes('w')) minX = Math.min(maxX - minSize, nx);
            if (op.corner.includes('e')) maxX = Math.max(minX + minSize, nx);
            if (op.corner.includes('s')) minZ = Math.min(maxZ - minSize, nz);
            if (op.corner.includes('n')) maxZ = Math.max(minZ + minSize, nz);
            const pts = rectPoints3d(minX, minZ, maxX, maxZ);
            op.entity.points = pts;
            if (op.activeSt && Array.isArray(op.activeSt.points)) op.activeSt.points = pts.map(p => [...p]);
            if (op.entity?.movable?.enabled) ctx.syncMovableCrateHomeFromPoints?.(op.entity);
            ctx.ensureBoundsInclude?.(pts);
          } else if (op.kind === 'patrol-pt' && op.origPt) {
            const nx = ctx.snapCoord ? ctx.snapCoord(op.origPt[0] + dpx, free) : Number((op.origPt[0] + dpx).toFixed(2));
            const nz = ctx.snapCoord ? ctx.snapCoord(op.origPt[1] + dpy, free) : Number((op.origPt[1] + dpy).toFixed(2));
            op.entity.patrolPoint = [nx, nz];
            const hitRm = ctx.findRoomAtPoint?.([nx, nz], op.entity.patrolFloorId || op.entity.floorId);
            if (hitRm) {
              op.entity.patrolRoomId = hitRm.id;
              op.entity.patrolFloorId = hitRm.floorId;
            }
            ctx.ensureBoundsInclude?.([[nx, nz]]);
          } else if (op.kind === 'enemy' && op.origCenter) {
            const nextCenter = [
              ctx.snapCoord ? ctx.snapCoord(op.origCenter[0] + dpx, free) : Number((op.origCenter[0] + dpx).toFixed(2)),
              ctx.snapCoord ? ctx.snapCoord(op.origCenter[1] + dpy, free) : Number((op.origCenter[1] + dpy).toFixed(2)),
            ];
            op.entity.center = nextCenter;
            const nextRoom = ctx.findRoomAtPoint?.(nextCenter, op.entity.floorId);
            if (nextRoom) op.entity.roomId = nextRoom.id;
            ctx.ensureBoundsInclude?.([nextCenter]);
          } else if ((op.kind === 'object' || op.kind === 'stairs' || op.kind === 'water' || op.kind === 'room') && op.origPoints) {
            const shifted = op.origPoints.map(p => [Number((p[0] + dpx).toFixed(2)), Number((p[1] + dpy).toFixed(2))]);
            op.entity.points = shifted;
            if (op.activeSt && op.origStPoints) {
              op.activeSt.points = op.origStPoints.map(p => [Number((p[0] + dpx).toFixed(2)), Number((p[1] + dpy).toFixed(2))]);
            }
            if (op.entity?.movable?.enabled) ctx.syncMovableCrateHomeFromPoints?.(op.entity);
            if (op.childEnemies) {
              for (const item of op.childEnemies) {
                item.enemy.center = [Number((item.origCenter[0] + dpx).toFixed(2)), Number((item.origCenter[1] + dpy).toFixed(2))];
              }
            }
            ctx.ensureBoundsInclude?.(shifted);
          } else if ((op.kind === 'door' || op.kind === 'window') && op.origPoints) {
            // Doors and windows slide along room edges through the same wall-opening projection.
            const projected = ctx.projectDoorToRoomEdge?.(op.entity, curPt, state.data);
            if (projected) {
              op.entity.points = projected;
              ctx.ensureBoundsInclude?.(projected);
            }
          }
          build();
          highlight();
          request();
          return;
        }
        setRightButton(!!(event.buttons & 2));
        gl.drag.mode = dragMode(event) || gl.drag.mode;
        if (isWalk() && gl.playCamMode === 'isometric_arpg') {
          if (gl.drag.mode === 'look' || gl.drag.mode === 'orbit') {
            gl.isoPlay.yawDeg = (gl.isoPlay.yawDeg + dx * 0.25) % 360;
            gl.isoPlay.pitchDeg = Math.max(28, Math.min(76, gl.isoPlay.pitchDeg + dy * 0.2));
          }
        } else if (gl.drag.mode === 'walk') { if (isWalk()) look(dx, dy); else walk(dx, dy); }
        else if (gl.drag.mode === 'look') look(dx, dy);
        else if (gl.drag.mode === 'pan') pan(dx, dy);
        else if (gl.drag.mode === 'orbit') orbit(dx, dy);
        else if (gl.drag.mode === 'dolly') zoom(Math.exp((dy - dx) * .005));
        request();
      });
      const end = event => {
        const finishedEdit = gl.drag?.edit3d?.snapshotTaken ? gl.drag.edit3d : null;
        const click = !finishedEdit && event.type === 'pointerup' && gl.drag?.button === 0 && !gl.drag.alt && gl.drag.travel <= 4 && gl.pointers.size === 1;
        setRightButton(!!(event.buttons & 2));
        if (event.buttons) return; // another button is still down: keep dragging
        gl.pointers.delete(event.pointerId);
        if (!gl.pointers.size) {
          gl.drag = null;
          host.classList.remove('dragging');
        }
        if (finishedEdit) {
          if (finishedEdit.selectId && state.selected !== finishedEdit.selectId) ctx.select(finishedEdit.selectId);
          ctx.commitMapMutation?.(finishedEdit.kind === 'resize' ? 'edit-resize' : 'edit-drag');
          return;
        }
        if (click) {
          if (isWalk() && gl.playCamMode === 'isometric_arpg') {
            handleIsometricGroundClick(event.clientX, event.clientY);
          } else if (!isWalk() && state.tool === 'place' && state.placeKind) {
            const hit = raycastEditPoint(event.clientX, event.clientY);
            if (hit) {
              const created = ctx.placeEntityAt?.(state.placeKind, hit.pt, { floorId: hit.floorId });
              if (created && !event.shiftKey) ctx.setTool?.('edit', { silent: true });
            }
          } else if (!isWalk() && state.tool === 'patrol-pick') {
            const hit = raycastEditPoint(event.clientX, event.clientY);
            if (hit) ctx.handlePatrolPickClick?.(hit.pt, { floorId: hit.floorId });
          } else if (!isWalk() && state.tool === 'link') {
            ctx.handleLinkClick?.(pick(event.clientX, event.clientY));
          } else {
            const editHit = !isWalk() && state.tool === 'edit' ? pickEditHit(event.clientX, event.clientY) : null;
            const ud = editHit?.object?.userData;
            const id = ud?.type === 'patrol-pin' ? ud.patrolEnemyId : (ud?.type === 'resize-handle' ? ud.entityId : pick(event.clientX, event.clientY));
            ctx.select(id);
          }
        }
      };
      host.addEventListener('pointerup', end);
      host.addEventListener('pointercancel', end);
      window.addEventListener('workbench:tool-changed', () => {
        syncGlToolClasses();
        if (!['place', 'patrol-pick'].includes(state.tool)) hideEditCursor();
        if (gl.renderer) syncTools();
        if (state.mode === '3d' && gl.scene) {
          highlight();
          request();
        }
      });
      host.addEventListener('dblclick', event => {
        if (!isWalk() && ['place', 'patrol-pick', 'link'].includes(state.tool)) return;
        const id = pick(event.clientX, event.clientY);
        if (!id) return;
        if (state.selected !== id) ctx.select(id);
        focus(id);
      });
      host.addEventListener('wheel', event => {
        event.preventDefault();
        if (!gl.scene || !state.data) return;
        if (gl.fly.rmb) {
          // Right button held: the wheel steps the camera speed (UE).
          gl.fly.level = Math.max(0, Math.min(SPEED_LEVELS.length - 1, gl.fly.level + (event.deltaY < 0 ? 1 : -1)));
          showFlySpeed();
          return;
        }
        if (isWalk() && gl.playCamMode === 'isometric_arpg') {
          const dir = event.deltaY > 0 ? 1 : -1;
          gl.isoPlay.distance = Math.max(gl.isoPlay.minDistance || 8, Math.min(gl.isoPlay.maxDistance || 40, (gl.isoPlay.distance || 18) + dir * 1.6));
          gl.isoPlay.orthoSize = Math.max(6, Math.min(30, (gl.isoPlay.orthoSize || 13) + dir * 1.1));
          request();
          return;
        }
        // Otherwise move straight along the view, bigger steps when far from the pivot.
        const step = Math.max(.5, Math.min(40, pivotDistance() * .12)) * (event.deltaY < 0 ? 1 : -1);
        moveEye(forwardOf(gl.cam.yaw, gl.cam.pitch), step);
        request();
      }, { passive: false });
      window.addEventListener('keydown', event => {
        gl.fly.shift = event.shiftKey;
        if (state.mode !== '3d' || !gl.scene || !state.data || typing(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
        if (isWalk()) {
          if (event.code === 'KeyF') {
            event.preventDefault();
            if(!event.repeat)tryWalkInteract();
            return;
          }
          if (event.code === 'KeyG') {
            event.preventDefault();
            tryWalkCrateAction();
            return;
          }
          if (event.code === 'KeyE') {
            event.preventDefault();
            tryWalkClimb();
            return;
          }
          if (event.code === 'KeyV') {
            event.preventDefault();
            setPlayCamMode(gl.playCamMode === 'isometric_arpg' ? 'first_person' : 'isometric_arpg');
            return;
          }
          if (event.code === 'KeyJ') {
            event.preventDefault();
            performPlayerAttack();
            return;
          }
          if (event.code === 'KeyK') {
            event.preventDefault();
            performPlayerDodge();
            return;
          }
          if (event.code === 'Space') {
            if (gl.cutscene.active) {
              event.preventDefault();
              skipCutscene();
              return;
            }
            if (gl.walkState.ladder) {
              event.preventDefault();
              dismountLadder();
              showPlaytestBanner('🪜 已脱离梯子', false);
              return;
            }
            const pm = activePlayerMetrics();
            if (pm.jump.enabled) {
              event.preventDefault();
              if (!event.repeat) triggerWalkJump();
            } else if (gl.combat.enabled) {
              event.preventDefault();
              if (!event.repeat) performPlayerDodge();
            }
            return;
          }
          if (event.key === 'Escape' && gl.cutscene.active) {
            event.preventDefault();
            skipCutscene();
            return;
          }
          if (event.key === 'Escape' && gl.walkState.ladder) {
            event.preventDefault();
            dismountLadder();
            return;
          }
        }
        if (setFlyKey(event.code, true)) {
          event.preventDefault();
          return;
        }
        if (event.code === 'KeyF') {
          if (state.selected) focus(state.selected);
        }
        if (event.key === 'Escape' && !event.defaultPrevented && document.activeElement === host) ctx.select(null);
      });
      window.addEventListener('keyup', event => {
        gl.fly.shift = event.shiftKey;
        if (event.code === 'Space') releaseWalkJump();
        const action = RMB_KEYS[event.code] || FREE_KEYS[event.code];
        if (action) releaseAction(action);
      });
      window.addEventListener('blur', stopFlying);
      document.addEventListener('focusin', event => { if (typing(event.target)) stopFlying(); });
      if (window.ResizeObserver) new ResizeObserver(request).observe(host);
      $('viewPerspBtn').onclick = () => setView('persp');
      $('viewIsoBtn').onclick = () => setView('iso');
      if ($('viewWalkBtn')) $('viewWalkBtn').onclick = () => setView('walk');
      if ($('walkAutoBtn')) $('walkAutoBtn').onclick = () => toggleRouteTour();
      if ($('walkResetBtn')) $('walkResetBtn').onclick = () => resetPlaytest();
      if ($('gl3dPrompt')) $('gl3dPrompt').onclick = () => {
        if (!isWalk()) return;
        const kind = gl.playtest.activePrompt?.kind;
        if (kind === 'crate_grab' || kind === 'crate_drop') tryWalkCrateAction();
        else if (kind === 'ladder' || kind === 'ladder_dismount') tryWalkLadder();
        else if (kind === 'climb') tryWalkClimb();
        else tryWalkInteract();
      };
      $('rotLeftBtn').onclick = () => rotateStep(-1);
      $('rotRightBtn').onclick = () => rotateStep(1);
      $('cutBtn').onclick = () => { gl.cutaway = !gl.cutaway; syncTools(); sync(); };
      if ($('isoWallsBtn')) $('isoWallsBtn').onclick = () => { gl.isoWalls = !gl.isoWalls; syncTools(); sync(); request(); };
      $('shadowBtn').onclick = () => { gl.shadows = !gl.shadows; syncTools(); sync(); };
      $('lodBtn').onclick = () => {
        gl.lod.enabled = !gl.lod.enabled;
        resetResolution();
        syncTools();
        request();
      };
      if ($('questGuideBtn')) $('questGuideBtn').onclick = () => {
        ctx.setQuestGuide(!ctx.questGuide());
        updateQuestLine();
        syncTools();
        request();
      };
      if ($('debugMarkersBtn')) $('debugMarkersBtn').onclick = () => {
        if (!isWalk() || !gl.debugMarkers) return;
        gl.debugMarkersVisible = !gl.debugMarkersVisible;
        gl.debugMarkers.visible = gl.debugMarkersVisible;
        syncTools();
        request();
      };
      if ($('trailBtn')) $('trailBtn').onclick = () => {
        gl.trailVisible = !gl.trailVisible;
        updateTrailMesh();
        syncTools();
        request();
      };
      $('miniBtn').onclick = () => { gl.mini.on = !gl.mini.on; syncTools(); request(); };
      const mini = $('gl3dMini');
      mini.addEventListener('pointerdown', event => { mini.setPointerCapture(event.pointerId); miniTeleport(event); });
      mini.addEventListener('pointermove', event => { if (event.buttons & 1) miniTeleport(event); });
    }

    async function setMode(mode) {
      const want3d = mode === '3d';
      state.mode = want3d ? '3d' : '2d';
      const tray2d = $('tray2d');
      const tray3d = $('tray3d');
      if (tray2d) tray2d.inert = want3d;
      if (tray3d) tray3d.inert = !want3d;
      for (const [id, active] of [['view2dBtn', !want3d], ['view3dBtn', want3d]]) {
        const el = $(id);
        if (el) {
          el.classList.toggle('active', active);
          el.setAttribute('aria-pressed', String(active));
        }
      }
      try {
        const params = new URLSearchParams(location.hash.replace(/^#/, ''));
        if (want3d) params.set('view', '3d'); else params.delete('view');
        history.replaceState(null, '', `${location.pathname}${location.search}#${params}`);
      } catch (_) {}
      if (!want3d) {
        resetResolution();
        stopFlying();
        stopPlaytestLoop();
        hidePlaytestHud();
        if ($('gl3dMini')) $('gl3dMini').hidden = true;
        if ($('gl3dHint')) $('gl3dHint').hidden = true;
        if ($('gl3d')) $('gl3d').hidden = true;
        if ($('map')) $('map').hidden = false;
        ctx.applyView?.();
        if ($('live')) $('live').textContent = '已切换到 2D 平面';
        window.dispatchEvent(new CustomEvent('workbench:mode-changed', { detail: { mode: '2d', view: gl.view } }));
        return;
      }
      if ($('zoomLabel')) $('zoomLabel').textContent = '';
      try {
        if (!gl.renderer) {
          gl.THREE = await loadThree();
          const renderer = new gl.THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
          renderer.setClearColor(0x000000, 0);
          renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
          renderer.shadowMap.enabled = true;
          renderer.shadowMap.type = gl.THREE.PCFSoftShadowMap;
          renderer.domElement.addEventListener('webglcontextrestored', () => {
            if (gl.sunShadow) gl.sunShadow.needsUpdate = true;
            request();
          });
          $('gl3d').innerHTML = '';
          $('gl3d').appendChild(renderer.domElement);
          reviewCanvas = document.createElement('canvas');
          reviewCanvas.className = 'wb-route-review-canvas';
          reviewCanvas.setAttribute('aria-hidden','true');
          reviewMenu = document.createElement('div');
          reviewMenu.className = 'wb-route-review-menu';
          reviewMenu.hidden = true;
          for (const event of ['pointerdown','pointerup','dblclick','wheel']) {
            reviewMenu.addEventListener(event, e => e.stopPropagation());
          }
          $('gl3d').append(reviewCanvas, reviewMenu);
          gl.renderer = renderer;
          gl.persp = new gl.THREE.PerspectiveCamera(DEFAULT_FOV, 1, .1, 3000);
          gl.camera = gl.persp;
          bind();
          if (new URLSearchParams(location.hash.replace(/^#/, '')).get('cam') === 'iso') gl.view = 'iso';
          syncTools();
        }
        if (state.mode !== '3d') return;
        $('gl3d').hidden = false;
        gl.error = '';
        ctx.renderMapMeta?.();
        sync();
        syncTools();
        if (gl.frame) {
          cancelAnimationFrame(gl.frame);
          gl.frame = 0;
        }
        draw();
        if ($('map')) $('map').hidden = true;
        if ($('gl3dHint')) $('gl3dHint').hidden = !state.data;
        if ($('live')) $('live').textContent = '已切换到 3D 块面';
        if (isWalk()) startPlaytestLoop();
        window.dispatchEvent(new CustomEvent('workbench:mode-changed', { detail: { mode: '3d', view: gl.view } }));
      } catch (error) {
        gl.error = String(error?.message || error);
        console.warn('[workbench 3D]', error);
        $('gl3d').innerHTML = '';
        ctx.toast?.(`3D 不可用：${gl.error}；已回到 2D`);
        if ($('map')) setMode('2d');
      }
    }

    $('view3dBtn')?.addEventListener('pointerenter', () => {
      if (!gl.THREE && !gl.loading) loadThree().catch(() => {});
    }, { once: true });

    // "x,y,z,yaw,pitch,view,isoSize,pivotX,pivotY,pivotZ" — what 复制链接 stores as #pose=.
    function pose() {
      const r = value => +value.toFixed(2);
      const angle = value => +value.toFixed(4);
      return [r(gl.cam.x), r(gl.cam.y), r(gl.cam.z), angle(gl.cam.yaw), angle(gl.cam.pitch)]
        .concat(gl.view, r(gl.iso.size), ...gl.pivot.map(r)).join(',');
    }

    function setPose(text) {
      const parts = String(text || '').split(',');
      const nums = parts.map(Number);
      if (parts.length < 10 || [0, 1, 2, 3, 4, 6, 7, 8, 9].some(i => !Number.isFinite(nums[i]))) return false;
      if (parts[5] !== gl.view) setView(parts[5] === 'iso' ? 'iso' : 'persp');
      Object.assign(gl.cam, { x: nums[0], y: nums[1], z: nums[2], yaw: nums[3], pitch: nums[4] });
      gl.iso.size = nums[6];
      gl.pivot = [nums[7], nums[8], nums[9]];
      if (parts[5] === 'iso' && nums.slice(0, 3).every(n => n === 0)) frame(gl.pivot, Math.max(8, nums[6] / (2 * Math.tan(DEFAULT_FOV * Math.PI / 360))));
      request();
      return true;
    }

    return {
      setMode,
      setView,
      isWalk,
      pose,
      setPose,
      sync,
      resetPlaytest,
      fit: () => { if (gl.scene) { fit(); request(); } },
      zoom,
      focus,
      setCursor,
      lookAt: lookAtPoint,
      debug: {
        get ready() { return state.mode === '3d' && !!gl.scene; },
        get error() { return gl.error; },
        get stats() {
          const counts = { walls: gl.walls, ghosts: gl.ghosts, labels: gl.labels.length, pickables: gl.pickables.length, patrolPins: gl.patrolPickables.length, editHandles: gl.editHandles.length, tag: !!gl.tag };
          for (const object of gl.pickables) counts[object.userData.type] = (counts[object.userData.type] || 0) + 1;
          return counts;
        },
        get camera() {
          const round = value => +value.toFixed(3);
          return {
            eye: eyeOf().map(round), yaw: gl.cam.yaw, pitch: gl.cam.pitch, fov: gl.cam.fov,
            forward: forwardOf(gl.cam.yaw, gl.cam.pitch), pivot: gl.pivot.map(round), dist: pivotDistance(),
            view: gl.view, ortho: !!gl.camera?.isOrthographicCamera, isoSize: gl.iso.size,
          };
        },
        get look() {
          let shadowCasters = 0;
          gl.scene?.traverse(object => { if (object.castShadow) shadowCasters += 1; });
          let meshes = 0;
          gl.scene?.traverse(object => { if (object.isMesh || object.isLine) meshes += 1; });
          return { mini: !$('gl3dMini').hidden, footprint: gl.mini.footprint, cutaway: gl.cutaway, shadows: gl.shadows, wallTop: gl.wallTop, shadowCasters, cursor: !!gl.cursor, heatPlanes: gl.heatPlanes || 0, distPlanes: gl.distPlanes || 0, proxLines: gl.proxLines || 0, drawables: meshes, drawCalls: gl.renderer?.info.render.calls || 0 };
        },
        get fly() { return { keys: [...gl.fly.keys], level: gl.fly.level, rmb: gl.fly.rmb, speed: flySpeed() }; },
        // Architecture presentation read-out (display state only; the map data never changes).
        get arch() {
          const roofs = gl.pickables.filter(object => object.userData.inspectionOverlay)
            .map(object => ({ id: object.userData.id, opacity: [].concat(object.material)[0]?.opacity }));
          return {
            view: gl.view, cutaway: gl.cutaway, isoWalls: gl.isoWalls, walls: gl.walls, windows: gl.windows || 0,
            wallTop: gl.wallTop, sky: Boolean(gl.scene?.background?.isTexture), roofs,
          };
        },
        // Each mesh of an entity as plan [centre x, centre z, top y, bottom y] (merged meshes
        // keep their transform baked into the vertices, so read the bounding box, not .position).
        positions(id) {
          return gl.pickables.filter(object => object.userData.id === id).map(object => {
            const box = new gl.THREE.Box3().setFromObject(object);
            const center = box.getCenter(new gl.THREE.Vector3());
            return [+center.x.toFixed(2), +(-center.z).toFixed(2), +box.max.y.toFixed(2), +box.min.y.toFixed(2)];
          });
        },
        // Read-only audit of art-styled object visuals: checks every mesh vertex against the
        // object's live points footprint polygon. Overhang groups are reported, not failed.
        visualAudit() {
          if (!gl.scene || !gl.THREE) return [];
          const out = [];
          const pip = (pt, poly) => (G.pointInPolygon ? G.pointInPolygon(pt, poly) : false);
          const segD = (p, a, b) => {
            const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
            const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2)) : 0;
            return Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dz * t));
          };
          gl.scene.updateMatrixWorld(true);
          gl.scene.traverse(group => {
            if (!group.userData?.objectVisual || !group.visible) return;
            const obj = (state.data?.objects || []).find(o => o.id === group.userData.objectId);
            if (!obj?.points?.length) return;
            let total = 0, outside = 0, maxOut = 0, minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
            group.traverse(node => {
              if (!node.isMesh || !node.geometry?.attributes?.position) return;
              let vis = node;
              while (vis) { if (vis.visible === false) return; vis = vis.parent; }
              const attr = node.geometry.attributes.position;
              for (let i = 0; i < attr.count; i++) {
                const wp = new gl.THREE.Vector3().fromBufferAttribute(attr, i).applyMatrix4(node.matrixWorld);
                const px = wp.x, pz = -wp.z;
                total++;
                minX = Math.min(minX, px); maxX = Math.max(maxX, px); minZ = Math.min(minZ, pz); maxZ = Math.max(maxZ, pz);
                if (!pip([px, pz], obj.points)) {
                  let d = Infinity;
                  for (let k = 0; k < obj.points.length; k++) d = Math.min(d, segD([px, pz], obj.points[k], obj.points[(k + 1) % obj.points.length]));
                  if (d > 0.03) { outside++; maxOut = Math.max(maxOut, d); }
                }
              }
            });
            out.push({ id: obj.id, overhang: Boolean(group.userData.overhang), totalVertices: total, outsideVertices: outside, maxOutsideDistance: +maxOut.toFixed(3), bbox: total ? [+minX.toFixed(2), +minZ.toFixed(2), +maxX.toFixed(2), +maxZ.toFixed(2)] : null });
          });
          return out.sort((a, b) => String(a.id).localeCompare(String(b.id)));
        },
        focus,
        previewVfx(ids, { durationSec = 3.2 } = {}) {
          if (!gl.vfxRuntime || !Array.isArray(ids)) return false;
          const runtime = gl.vfxRuntime;
          const list = ids.filter(id => runtime.emitters?.has(id));
          if (!list.length) return false;
          const prev = list.map(id => ({ id, active: Boolean(runtime.emitters.get(id)?.active) }));
          for (const id of list) runtime.setActive(id, true);
          setTimeout(() => {
            if (gl.vfxRuntime !== runtime) return;
            for (const st of prev) runtime.setActive(st.id, st.active);
            request();
          }, Math.max(0.5, Number(durationSec) || 3.2) * 1000);
          request();
          return true;
        },
        screenOf,
        screenOfPoint,
        pick,
        pickEdit: (x, y) => pickEditHit(x, y)?.object?.userData || null,
        raycastEditPoint,
        isWalk,
        setView,
        stepWalkCapsule,
        walkToPlanPoint,
        toggleRouteTour,
        tryWalkInteract,
        tryWalkCrateAction,
        tryWalkClimb,
        tryWalkLadder,
        dismountLadder,
        findBestLadderCandidate,
        findBestClimbCandidate,
        triggerWalkJump,
        releaseWalkJump,
        stepPhysicsFixed,
        settleFloatingCrates,
        getWalkSpeed: walkSpeed,
        setShift: v => { gl.fly.shift = Boolean(v); },
        resetPlaytest,
        stepPlaytest,
        captureScreenshot() {
          if (!gl.renderer || !gl.scene) return null;
          resetResolution();
          draw();
          try {
            const url = gl.renderer.domElement.toDataURL('image/png');
            return { dataUrl: url, base64: url.replace(/^data:image\/png;base64,/, '') };
          } catch { return null; }
        },
        // Read-only recorded playtest telemetry trace for measured intensity curve overlay.
        get playtestTrace() {
          const s = gl.playtest?.telemetry?.samples || [];
          return { basis: 'measured', samples: s.map(x => ({ ...x })) };
        },
        getTrailDisplay() { return { enabled:gl.trailVisible, visible:!!gl.trailLine?.visible, count:gl.trailLine?.geometry.drawRange.count || 0 }; },
        getQuestGuide() { return questInfo && JSON.parse(JSON.stringify(questInfo)); },
        getSceneStats() {
          return {...sceneStats, dirty:worldDirty, closedLeaves:gl.pickables.filter(o=>o.userData.doorLeaf && o.visible).map(o=>o.userData.id)};
        },
        playDialogue, advanceDialogue,
        getFlowPlayback() {
          const p=gl.playtest;
          return {interactionHistory:(p.interactionHistory||[]).map(h=>({...h})),
            dialogueHistory:(p.dialogueHistory||[]).map(l=>({...l})), firedRules:[...p.firedRules],
            actionOrigins:[...(p.actionOrigins||[])],actionIds:[...(p.actionIds||[])],completed:[...gl.story.completed],
            completedCutscenes:[...(gl.cutscene.playedOnce||[])]};
        },
        getFlowAudit(){return G.auditFlowManifest(state.data,{playback:this.getFlowPlayback()});},
        getVfxState(id){const e=gl.vfxRuntime?.emitters.get(id);return e && {active:e.active, visible:e.group.visible, age:e.age, loop:e.loop};},
        get playtestState() {
          return {
            activeDialogue:gl.playtest.activeDialogue ? {...gl.playtest.activeDialogue} : null,
            dialogueHistory:(gl.playtest.dialogueHistory||[]).map(l=>({...l})),
            completedDialogues:[...(gl.playtest.completedDialogues||[])],
            activated: [...gl.playtest.activated],
            firedRules: [...gl.playtest.firedRules],
            carriedCrateId: gl.playtest.carriedCrateId,
            walkState: {
              footY: Number(gl.walkState.footY.toFixed(3)),
              vy: Number(gl.walkState.vy.toFixed(3)),
              grounded: gl.walkState.grounded,
              airborne: gl.walkState.airborne,
              climbing: Boolean(gl.walkState.climbing),
              onLadder: gl.walkState.ladder ? { id: gl.walkState.ladder.id, y: Number(gl.walkState.footY.toFixed(3)), manualControl: gl.walkState.ladder.manualControl } : null,
              lastJump: gl.walkState.lastJump || null,
            },
            crates: [...gl.playtest.crates.values()].map(c => ({
              id: c.id, x: +c.x.toFixed(3), z: +c.z.toFixed(3), baseY: +c.baseY.toFixed(3),
              floorId: c.floorId, width: c.width, depth: c.depth, height: c.height,
              weight: c.weight, carried: c.carried,
            })),
            platePhysical: Object.fromEntries([...gl.playtest.platePhysical.entries()]),
            plateLogical: Object.fromEntries([...gl.playtest.plateLogical.entries()]),
            log: gl.playtest.log.slice(),
            overrides: { ...(ctx.overrides?.() || {}) },
            npcs: [...gl.playtest.npcs.values()].map(n => ({
              id: n.id,
              x: +n.x.toFixed(2),
              z: +n.z.toFixed(2),
              y: +n.y.toFixed(2),
              floorId: n.floorId,
              roomId: n.roomId,
              yaw: +n.yaw.toFixed(4),
              speed: n.speed,
              hp: n.hp,
              maxHp: n.maxHp,
              alive: n.alive,
              hidden: n.hidden,
              alerted: n.alerted,
              moving: Boolean(n.movePath),
              patrol: Boolean(n.patrol),
              patrolLeg: n.patrolLeg,
              autoPatrol: Boolean(n.autoPatrol),
              patrolPoint: n.patrolPoint ? [...n.patrolPoint] : null,
              faction: n.faction || 'hostile',
              behaviorMode: n.behaviorMode || null,
              aiState: n.aiState || (n.behavior ? 'idle' : 'idle'),
              aiStateLabel: n.aiStateLabel || (G.NPC_AI_STATE_LABELS ? G.NPC_AI_STATE_LABELS[n.aiState] : '') || '',
              movingNow: Boolean(n.movingNow),
              paused: Boolean(n.paused),
              waitReason: n.waitReason || null,
              blockReason: n.blockReason || null,
              failedReason: n.failedReason || null,
              routeIndex: n.routeIndex || 0,
              moveIdx: n.moveIdx || 0,
              arriveRadius: n.behavior?.arriveRadius ?? null,
              followDistance: n.behavior?.followDistance ?? null,
              waitDistance: n.behavior?.waitDistance ?? null,
              followRange: n.behavior?.followRange ?? null,
              lagTime: Number((n.lagTime || 0).toFixed(2)),
              blockedTime: Number((n.blockedTime || 0).toFixed(2)),
              behaviorTime: Number((n.behaviorTime || 0).toFixed(2)),
              escortCompleted: Boolean(n.escortCompleted),
              behaviorCompletedCount: n.behaviorCompletedCount || 0,
              completedModes: (n.completedModes || []).slice(),
              lastCompletedMode: n.lastCompletedMode || null,
              lastArrivedAt: n.lastArrivedAt || null,
              arrivalCount: (n.arrivalLog || []).length,
              groundSurfaceId: n.groundSurfaceId || null,
              showSightRange: Boolean(n.showSightRange),
              sightRange: n.sightRange,
              sightAngle: n.sightAngle,
              lastMoveError: n.lastMoveError,
            })),
            sightCones: [...gl.dyn.cones.entries()].map(([id, c]) => ({
              id,
              visible: Boolean(c.visible),
              x: +c.position.x.toFixed(2),
              z: +(-c.position.z).toFixed(2),
              y: +c.position.y.toFixed(2),
              rotationY: +c.rotation.y.toFixed(4),
              colorHex: `#${c.material.color.getHexString()}`,
              range: c.userData.sightRange,
              angleDeg: c.userData.sightAngle,
            })),
            prompt: gl.playtest.activePrompt,
          };
        },
        teleportWalk(x, z, footY) {
          const hintY = Number.isFinite(footY) ? footY : (Number.isFinite(gl.walkState.footY) ? gl.walkState.footY : 0);
          const g = groundHeightAt(x, z, hintY, null, { allowDrop: true });
          const resolvedY = Number.isFinite(g?.y) ? g.y : hintY;
          gl.walkState.footY = resolvedY;
          gl.walkState.vy = 0;
          gl.walkState.grounded = true;
          gl.walkState.airborne = false;
          gl.walkState.climbing = null;
          gl.walkState.ladder = null;
          gl.walkState.activeStairId = null;
          gl.walkState.physAccum = 0;
          gl.walkState.activeJump = null;
          gl.walkState.lastJump = null;
          gl.cam.x = x;
          gl.cam.z = -z;
          gl.cam.y = resolvedY + walkEyeOffset();
          gl.player.x = x;
          gl.player.z = z;
          gl.player.footY = resolvedY;
          gl.pivot = [x, resolvedY + 1.0, -z];
          updateWalkHud();
          request();
        },
        // Test / tooling hook: aim the camera (yaw follows the walk convention atan2(dz, -dx)).
        setLook(yaw, pitch) {
          if (Number.isFinite(yaw)) gl.cam.yaw = yaw;
          if (Number.isFinite(pitch)) gl.cam.pitch = pitch;
          request();
        },
        get walkFootY() { return gl.walkState.footY; },
        get view() { return gl.view; },
        setView,
        resetPlaytest,
        get walkNavActive() { return Boolean(gl.walkState.navPath); },
        get playCamMode() { return gl.playCamMode; },
        get showArtVfx() { return gl.showArtVfx; },
        get isoPlay() { return { ...gl.isoPlay }; },
        get playerState() { return { ...gl.player, trail: gl.player.trail.slice() }; },
        setPlayCamMode,
        setIsoProjection,
        setShowArtVfx,
        setSpeedOverride(v) { gl.player.speedOverride = (Number.isFinite(Number(v)) && Number(v) > 0.5) ? Number(v) : null; },
        performPlayerAttack,
        performPlayerDodge,
        playCutscene,
        pauseCutscene,
        resumeCutscene,
        seekCutscene,
        stepCutscene,
        skipCutscene,
        stopCutscene,
        getCutsceneState,
        startStoryFromStart,
        startStoryFromNode,
        previewStoryNode,
        getStorySnapshot,
        getNpcBehaviorState(id) {
          return this.playtestState.npcs.find(n => n.id === id) || null;
        },
        inspectNpcRuntime(id) {
          const npc = gl.playtest.npcs.get(id);
          if (!npc) return null;
          const spc = npcTickSpatialCache();
          const pd = npcDistanceToPlayer(npc);
          const freshPath = computeNpcPathTo(npc, pd.px, pd.pz, pd.py, nearestFloorId(pd.py));
          const probes = [0, -0.1, -0.25, -0.5, -1, -2, -4].map(dx => {
            const g = npcGroundHeightAt(npc.x + dx, npc.z, npc.y, spc);
            return { x: +(npc.x + dx).toFixed(3), ground: g, segBlocked: window.WorkbenchSpatial.segmentBlocked(npc.x, npc.z, npc.x + dx, npc.z, spc.blockersAtY(npc.y), 0.05) };
          });
          return {
            x: npc.x, y: npc.y, z: npc.z, aiState: npc.aiState, followActiveMove: npc.followActiveMove,
            moveIdx: npc.moveIdx, movePath: npc.movePath, navRetryCooldown: npc.navRetryCooldown,
            repathTimer: npc.repathTimer, lastMoveError: npc.lastMoveError, blockedTime: npc.blockedTime,
            lastSubFail: npc._lastSubFail || null, pd, playerFootY: gl.walkState.footY, activeStairId: gl.walkState.activeStairId, physTick: gl.walkState.physTick,
            freshPath, probes,
          };
        },
        setNpcBehavior(id, params = {}) { return controlNpcBehavior({ targetId: id, ...params }, 'set'); },
        startNpcBehavior(id, params = {}) { return controlNpcBehavior({ targetId: id, ...params }, 'start'); },
        pauseNpcBehavior(id) { return controlNpcBehavior({ targetId: id }, 'pause'); },
        resumeNpcBehavior(id) { return controlNpcBehavior({ targetId: id }, 'resume'); },
        damageNpc(id, amount = 25) { return damageNpcEntity(gl.playtest.npcs.get(id), amount, 'debug'); },
        handleIsometricGroundClick,
        setIsometricClickPath,
        get sightCones() {
          return [...gl.dyn.cones.entries()].map(([id, c]) => ({
            id,
            visible: Boolean(c.visible),
            x: +c.position.x.toFixed(2),
            z: +(-c.position.z).toFixed(2),
            y: +c.position.y.toFixed(2),
            rotationY: +c.rotation.y.toFixed(4),
            colorHex: `#${c.material.color.getHexString()}`,
            range: c.userData.sightRange,
            angleDeg: c.userData.sightAngle,
          }));
        },
      },
    };
  };
})();
