/* Level Workbench NextGen — Procedural 3D Terrain Renderer, Articulated Player Proxy,
   Composable Procedural 3D Art (Three.js r128), and Real-Time VFX Runtime.
   Shared by Cindy panel (main-view.html) and Standalone Offline HTML Exporter. */
(root => {
  'use strict';

  function mulberry32(seed) {
    let a = (Number(seed) >>> 0) || 1337;
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function makeGlowTexture(THREE, innerHex = '#ffffff', outerHex = 'rgba(255,255,255,0)') {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, innerHex);
    grad.addColorStop(0.45, innerHex);
    grad.addColorStop(1, outerHex);
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  function makeRuneTexture(THREE, colorHex = '#4ff2da', secondaryHex = '#ffffff') {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const g = c.getContext('2d');
    g.clearRect(0, 0, 256, 256);
    g.translate(128, 128);
    g.strokeStyle = colorHex;
    g.lineWidth = 4;
    g.beginPath(); g.arc(0, 0, 114, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 2;
    g.beginPath(); g.arc(0, 0, 96, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(0, 0, 62, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = secondaryHex;
    g.lineWidth = 2.2;
    for (let k = 0; k < 2; k++) {
      g.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + k * Math.PI * 0.25;
        const x = Math.cos(a) * 94, y = Math.sin(a) * 94;
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.closePath();
      g.stroke();
    }
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      g.beginPath();
      g.moveTo(Math.cos(a) * 98, Math.sin(a) * 98);
      g.lineTo(Math.cos(a) * 112, Math.sin(a) * 112);
      g.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  function hexToThreeColor(THREE, hex, fallback = 0x8a9578) {
    try { return new THREE.Color(hex || fallback); } catch (_) { return new THREE.Color(fallback); }
  }

  // === 1. Freeform 3D Terrain Renderer (uses exact compiled triangles from WorkbenchTerrain) ===
  function buildTerrainSceneObjects(THREE, data, opts = {}) {
    const T = root.WorkbenchTerrain;
    const group = new THREE.Group();
    group.name = 'WorkbenchTerrainGroup';
    const pickables = [];
    const roofOrOverhangMeshes = [];
    if (!T || !data?.terrain?.surfaces?.length) return { group, pickables, roofOrOverhangMeshes, compiled: null };

    const compiled = T.compileTerrain(data);
    const whiteboxOnly = opts.showArtVfx === false;

    for (const s of compiled.surfaces) {
      if (!s.triData.length) continue;
      const positions = [];
      const colors = [];
      const baseCol = hexToThreeColor(THREE, whiteboxOnly ? '#c9c2b2' : s.color, 0x7e9368);
      const slopeCol = new THREE.Color(whiteboxOnly ? '#9d978a' : (s.kind === 'cave_floor' ? '#3f3d42' : '#6e6559'));
      const highCol = baseCol.clone().offsetHSL(0, -0.04, 0.08);
      const lowCol = baseCol.clone().offsetHSL(0, 0.02, -0.1);
      const minY = s.bbox ? s.bbox.minY : 0;
      const spanY = Math.max(0.5, s.bbox ? (s.bbox.maxY - s.bbox.minY) : 1);

      for (const td of s.triData) {
        const verts = [td.a, td.b, td.c];
        const slopeMix = Math.min(1, Math.max(0, (td.slopeDeg - 14) / 28));
        // World coordinates in workbench-3d.js: (x, y, -z)
        // Swap winding so front face points +Y after Z negation
        const ordered = (s.kind === 'cave_ceiling' || s.kind === 'overhang') ? [verts[0], verts[1], verts[2]] : [verts[0], verts[2], verts[1]];
        for (const v of ordered) {
          positions.push(v[0], v[1], -v[2]);
          const hFrac = Math.max(0, Math.min(1, (v[1] - minY) / spanY));
          const c = lowCol.clone().lerp(highCol, hFrac).lerp(slopeCol, slopeMix * 0.72);
          colors.push(c.r, c.g, c.b);
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geo.computeVertexNormals();

      const mat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: s.material?.roughness ?? 0.9,
        metalness: 0.04,
        side: THREE.DoubleSide,
        transparent: s.opacity < 0.99,
        opacity: s.opacity,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      mesh.castShadow = s.kind === 'bridge' || s.kind === 'overhang' || s.kind === 'cave_ceiling';
      mesh.userData = { id: s.id, type: 'terrain', surfaceKind: s.kind, walkable: s.walkable, layer: s.layer };
      if (s.kind === 'overhang' || s.kind === 'cave_ceiling') {
        mesh.userData.isOverhang = true;
        roofOrOverhangMeshes.push(mesh);
      }
      group.add(mesh);
      pickables.push(mesh);

      // Per-edge border visuals matching buildTerrainColliders (wall / cave_wall / railing / cliff / hedge)
      if (s.boundaryEdges.length) {
        const styleBuckets = new Map();
        for (const e of s.boundaryEdges) {
          const st = e.style || s.borderStyle || 'open';
          if (st !== 'wall' && st !== 'cave_wall' && st !== 'railing' && st !== 'cliff' && st !== 'hedge') continue;
          if (!styleBuckets.has(st)) styleBuckets.set(st, []);
          styleBuckets.get(st).push(e);
        }
        for (const [st, edges] of styleBuckets.entries()) {
          const defH = st === 'cave_wall' ? 3.8 : (st === 'wall' ? 2.8 : (st === 'railing' ? 1.05 : (st === 'hedge' ? 1.5 : 2.2)));
          const downDir = st === 'cliff' ? -1 : 1;
          const skirtPos = [];
          for (const e of edges) {
            const wallH = Number.isFinite(e.height) ? e.height : defH;
            const yA0 = e.yA, yB0 = e.yB;
            const yA1 = yA0 + downDir * wallH, yB1 = yB0 + downDir * wallH;
            const ax = e.a[0], az = -e.a[1], bx = e.b[0], bz = -e.b[1];
            skirtPos.push(ax, yA0, az, bx, yB0, bz, bx, yB1, bz);
            skirtPos.push(ax, yA0, az, bx, yB1, bz, ax, yA1, az);
          }
          if (!skirtPos.length) continue;
          const sGeo = new THREE.BufferGeometry();
          sGeo.setAttribute('position', new THREE.Float32BufferAttribute(skirtPos, 3));
          sGeo.computeVertexNormals();
          const sCol = st === 'railing' ? 0x6b533b : (st === 'cave_wall' ? 0x433f42 : (st === 'wall' ? 0x7c7870 : (st === 'hedge' ? 0x3b5c34 : 0x5c5449)));
          const sMat = new THREE.MeshStandardMaterial({
            color: whiteboxOnly ? 0x999287 : sCol,
            roughness: 0.92,
            side: THREE.DoubleSide,
            transparent: st === 'railing',
            opacity: st === 'railing' ? 0.78 : 1.0,
          });
          const sMesh = new THREE.Mesh(sGeo, sMat);
          sMesh.castShadow = st !== 'cliff';
          sMesh.receiveShadow = true;
          sMesh.userData = { id: s.id, type: 'terrain', isBorderWall: st === 'cave_wall' || st === 'wall' };
          if (st === 'cave_wall') roofOrOverhangMeshes.push(sMesh);
          group.add(sMesh);
        }
      }
    }

    // Spline road decals so organic roads read cleanly over continuous terrain
    for (const sp of compiled.splines || []) {
      if (sp.kind !== 'road' || !sp._sampled || sp._sampled.length < 2) continue;
      const pts = sp._sampled;
      const hw = (Number(sp.width) || 3.0) * 0.44;
      const pos = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz) || 1;
        const nx = -dz / len, nz = dx / len;
        const yA = (T.sampleSurfaceAt(data, a[0], a[1], a[2] || 0, { compiled })?.y ?? a[2] ?? 0) + 0.045;
        const yB = (T.sampleSurfaceAt(data, b[0], b[1], b[2] || 0, { compiled })?.y ?? b[2] ?? 0) + 0.045;
        const al = [a[0] + nx * hw, yA, -(a[1] + nz * hw)];
        const ar = [a[0] - nx * hw, yA, -(a[1] - nz * hw)];
        const bl = [b[0] + nx * hw, yB, -(b[1] + nz * hw)];
        const br = [b[0] - nx * hw, yB, -(b[1] - nz * hw)];
        pos.push(...al, ...bl, ...br, ...al, ...br, ...ar);
      }
      if (pos.length) {
        const rGeo = new THREE.BufferGeometry();
        rGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        rGeo.computeVertexNormals();
        const rMat = new THREE.MeshStandardMaterial({ color: whiteboxOnly ? 0xbab2a0 : 0xb39f7d, roughness: 0.95, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1 });
        const rMesh = new THREE.Mesh(rGeo, rMat);
        rMesh.receiveShadow = true;
        group.add(rMesh);
      }
    }

    return { group, pickables, roofOrOverhangMeshes, compiled };
  }

  // === 2. Articulated Procedural Player Proxy (visible in Isometric ARPG & Cutscenes) ===
  function createPlayerProxy(THREE) {
    const rootGrp = new THREE.Group();
    rootGrp.name = 'PlayerProxy';

    const bodyGrp = new THREE.Group();
    rootGrp.add(bodyGrp);

    const armorMat = new THREE.MeshStandardMaterial({ color: 0x3b4d63, roughness: 0.45, metalness: 0.35 });
    const cloakMat = new THREE.MeshStandardMaterial({ color: 0x7c2d38, roughness: 0.85, side: THREE.DoubleSide });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xd9b36c, roughness: 0.35, metalness: 0.55 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xd6bfa5, roughness: 0.7 });
    const bladeMat = new THREE.MeshStandardMaterial({ color: 0xdce7f5, emissive: 0x355c8a, emissiveIntensity: 0.3, roughness: 0.25, metalness: 0.75 });

    // Ground contact shadow + direction ring
    const ringGeo = new THREE.RingGeometry(0.42, 0.52, 24);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xf4cf7b, transparent: true, opacity: 0.72, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    rootGrp.add(ring);

    // Legs
    const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.72, 8), armorMat);
    legL.position.set(-0.15, 0.36, 0); legL.castShadow = true;
    const legR = legL.clone();
    legR.position.set(0.15, 0.36, 0);
    bodyGrp.add(legL, legR);

    // Torso + Pauldrons + Cloak
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.21, 0.74, 10), armorMat);
    torso.position.y = 1.06; torso.castShadow = true;
    const pauldronL = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 8), trimMat);
    pauldronL.position.set(-0.3, 1.32, 0);
    const pauldronR = pauldronL.clone(); pauldronR.position.x = 0.3;
    const cloak = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.92, 6, 1, true), cloakMat);
    cloak.position.set(0, 0.92, 0.14); cloak.rotation.x = 0.22;
    bodyGrp.add(torso, pauldronL, pauldronR, cloak);

    // Head / Helm
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 10), skinMat);
    head.position.y = 1.62; head.castShadow = true;
    const helm = new THREE.Mesh(new THREE.ConeGeometry(0.21, 0.24, 8), armorMat);
    helm.position.y = 1.74;
    bodyGrp.add(head, helm);

    // Weapon Arm Pivot (forward is -Z in Three.js local space)
    const weaponPivot = new THREE.Group();
    weaponPivot.position.set(0.3, 1.24, 0);
    const armR = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.07, 0.48, 8), armorMat);
    armR.position.set(0, -0.18, -0.1); armR.rotation.x = Math.PI * 0.22;
    const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.26, 6), trimMat);
    hilt.position.set(0, -0.26, -0.32); hilt.rotation.x = Math.PI * 0.45;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.025, 1.05), bladeMat);
    blade.position.set(0, -0.26, -0.92); blade.castShadow = true;
    weaponPivot.add(armR, hilt, blade);
    bodyGrp.add(weaponPivot);

    // Left Arm
    const armL = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.07, 0.5, 8), armorMat);
    armL.position.set(-0.3, 1.06, 0);
    bodyGrp.add(armL);

    // Slash Arc Visual
    const slashGeo = new THREE.RingGeometry(0.9, 2.5, 18, 1, -Math.PI * 0.42, Math.PI * 0.84);
    const slashMat = new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
    const slashMesh = new THREE.Mesh(slashGeo, slashMat);
    slashMesh.rotation.x = -Math.PI / 2;
    slashMesh.rotation.z = Math.PI / 2;
    slashMesh.position.y = 1.02;
    rootGrp.add(slashMesh);

    let animClock = 0;

    function update(dt, pState) {
      animClock += dt;
      const speed = Math.hypot(pState.vx || 0, pState.vz || 0);
      const walking = speed > 0.15;
      const swing = walking ? Math.sin(animClock * 11) * 0.55 : 0;
      legL.rotation.x = swing;
      legR.rotation.x = -swing;
      armL.rotation.x = -swing * 0.7;
      bodyGrp.position.y = walking ? Math.abs(Math.cos(animClock * 11)) * 0.06 : Math.sin(animClock * 2.8) * 0.025;

      // Dodge roll dash visual
      if (pState.dodgeTimer > 0) {
        const prog = 1 - Math.min(1, pState.dodgeTimer / Math.max(0.05, pState.dodgeDuration || 0.28));
        bodyGrp.rotation.x = -Math.sin(prog * Math.PI) * 0.65;
        ringMat.color.setHex(0x63f0ff);
        ringMat.opacity = 0.95;
      } else {
        bodyGrp.rotation.x = 0;
        ringMat.color.setHex(pState.hitFlash > 0 ? 0xff4c4c : 0xf4cf7b);
        ringMat.opacity = 0.72;
      }

      // Melee slash swing animation
      if (pState.attackTimer > 0) {
        const prog = 1 - Math.min(1, pState.attackTimer / 0.26);
        weaponPivot.rotation.y = -1.2 + prog * 2.5;
        weaponPivot.rotation.x = -0.25;
        slashMat.opacity = Math.sin(prog * Math.PI) * 0.78;
        slashMesh.scale.setScalar(0.85 + prog * 0.28);
      } else {
        weaponPivot.rotation.y = walking ? swing * 0.35 : 0;
        weaponPivot.rotation.x = 0;
        slashMat.opacity = 0;
      }

      // World transform: player plan (x, z, footY) -> Three.js (x, footY, -z)
      rootGrp.position.set(pState.x, pState.footY, -pState.z);
      // yaw in workbench-3d.js: plan forward = [-cos(yaw), +sin(yaw)] -> Three.js forward = [-cos(yaw), -sin(yaw)].
      // Local model forward is -Z; rotating -Z by rotation.y gives [-sin(r), -cos(r)], so r = π/2 - yaw.
      rootGrp.rotation.y = Math.PI * 0.5 - pState.yaw;
    }

    return { group: rootGrp, update };
  }

  // === 3. Composable Procedural 3D Art Builder (Three.js r128) ===
  function buildComponentMesh(THREE, comp, defaultMat, rng) {
    const shape = comp.shape || 'box';
    const mat = defaultMat;
    let mesh = null;
    if (shape === 'box') {
      const s = comp.size || [1, 1, 1];
      mesh = new THREE.Mesh(new THREE.BoxGeometry(s[0], s[1], s[2]), mat);
    } else if (shape === 'cylinder') {
      mesh = new THREE.Mesh(new THREE.CylinderGeometry(comp.radiusTop ?? comp.radius ?? 0.5, comp.radiusBottom ?? comp.radius ?? 0.5, comp.height ?? 1.5, comp.segments ?? 10), mat);
    } else if (shape === 'cone') {
      mesh = new THREE.Mesh(new THREE.ConeGeometry(comp.radius ?? 0.6, comp.height ?? 1.6, comp.segments ?? 8), mat);
    } else if (shape === 'sphere') {
      mesh = new THREE.Mesh(new THREE.SphereGeometry(comp.radius ?? 0.6, 10, 8), mat);
    } else if (shape === 'torus' || shape === 'ring_runes') {
      const rMat = shape === 'ring_runes' ? new THREE.MeshStandardMaterial({ color: mat.color, emissive: mat.emissive || mat.color, emissiveIntensity: 0.8, roughness: 0.3 }) : mat;
      mesh = new THREE.Mesh(new THREE.TorusGeometry(comp.radius ?? 1.2, comp.tube ?? 0.08, 8, 24), rMat);
      if (shape === 'ring_runes') mesh.rotation.x = Math.PI / 2;
    } else if (shape === 'crystal_spire') {
      const grp = new THREE.Group();
      const count = Math.max(1, Math.min(7, comp.count || 4));
      for (let i = 0; i < count; i++) {
        const h = (comp.height ?? 2.2) * (i === 0 ? 1.0 : 0.45 + rng() * 0.45);
        const r = (comp.radius ?? 0.45) * (i === 0 ? 1.0 : 0.5 + rng() * 0.4);
        const spire = new THREE.Mesh(new THREE.ConeGeometry(r, h, 5), mat);
        const ang = (i / count) * Math.PI * 2;
        const dist = i === 0 ? 0 : (comp.radius ?? 0.45) * 0.9;
        spire.position.set(Math.cos(ang) * dist, h * 0.45, Math.sin(ang) * dist);
        spire.rotation.z = i === 0 ? 0 : (rng() - 0.5) * 0.45;
        spire.rotation.x = i === 0 ? 0 : (rng() - 0.5) * 0.45;
        spire.castShadow = true;
        grp.add(spire);
      }
      mesh = grp;
    } else if (shape === 'twisted_trunk') {
      const h = comp.height ?? 4.5;
      const pts = [];
      for (let i = 0; i <= 4; i++) {
        const f = i / 4;
        pts.push(new THREE.Vector3(Math.sin(f * 3.1 + rng() * 2) * 0.38 * f, f * h, Math.cos(f * 2.7 + rng() * 2) * 0.32 * f));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 10, comp.radius ?? 0.24, 7, false), mat);
    } else if (shape === 'branch_canopy') {
      const grp = new THREE.Group();
      for (let i = 0; i < 4; i++) {
        const r = (comp.radius ?? 1.4) * (0.6 + rng() * 0.45);
        const b = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), mat);
        b.position.set((rng() - 0.5) * 1.4, (rng() - 0.2) * 0.9, (rng() - 0.5) * 1.4);
        b.castShadow = true;
        grp.add(b);
      }
      mesh = grp;
    } else if (shape === 'rock_cluster') {
      const grp = new THREE.Group();
      for (let i = 0; i < 3; i++) {
        const r = (comp.radius ?? 0.9) * (0.55 + rng() * 0.55);
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), mat);
        rock.scale.set(1.2, 0.7 + rng() * 0.5, 1.0);
        rock.position.set((rng() - 0.5) * 1.1, r * 0.42, (rng() - 0.5) * 1.1);
        rock.rotation.set(rng() * 2, rng() * 2, rng() * 2);
        rock.castShadow = true;
        rock.receiveShadow = true;
        grp.add(rock);
      }
      mesh = grp;
    } else if (shape === 'arch_span') {
      const grp = new THREE.Group();
      const span = comp.width ?? 4.2, h = comp.height ?? 4.0;
      const pL = new THREE.Mesh(new THREE.BoxGeometry(0.65, h, 0.65), mat);
      pL.position.set(-span * 0.5, h * 0.5, 0);
      const pR = pL.clone(); pR.position.x = span * 0.5;
      const top = new THREE.Mesh(new THREE.TorusGeometry(span * 0.5, 0.34, 8, 16, Math.PI), mat);
      top.position.set(0, h, 0);
      grp.add(pL, pR, top);
      mesh = grp;
    } else if (shape === 'glow_core') {
      const gMat = new THREE.MeshBasicMaterial({ color: mat.emissive || mat.color });
      mesh = new THREE.Mesh(new THREE.OctahedronGeometry(comp.radius ?? 0.45, 0), gMat);
    } else if (shape === 'tube' && Array.isArray(comp.points) && comp.points.length >= 2) {
      const curve = new THREE.CatmullRomCurve3(comp.points.map(p => new THREE.Vector3(p[0], p[1], p[2])));
      mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, comp.radius ?? 0.15, 7, false), mat);
    } else if (shape === 'lathe' && Array.isArray(comp.profile) && comp.profile.length >= 2) {
      const pts = comp.profile.map(p => new THREE.Vector2(Math.max(0.01, p[0]), p[1]));
      mesh = new THREE.Mesh(new THREE.LatheGeometry(pts, 12), mat);
    } else if (shape === 'extrude' && Array.isArray(comp.points) && comp.points.length >= 3) {
      const sh = new THREE.Shape();
      sh.moveTo(comp.points[0][0], comp.points[0][1]);
      for (let i = 1; i < comp.points.length; i++) sh.lineTo(comp.points[i][0], comp.points[i][1]);
      sh.closePath();
      const eg = new THREE.ExtrudeGeometry(sh, { depth: comp.height ?? 1.0, bevelEnabled: false });
      eg.rotateX(-Math.PI / 2);
      mesh = new THREE.Mesh(eg, mat);
    } else {
      mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
    }

    if (Array.isArray(comp.offset)) mesh.position.set(comp.offset[0] || 0, comp.offset[1] || 0, comp.offset[2] || 0);
    if (Array.isArray(comp.rotation)) mesh.rotation.set(comp.rotation[0] || 0, comp.rotation[1] || 0, comp.rotation[2] || 0);
    if (Array.isArray(comp.scale)) mesh.scale.set(comp.scale[0] || 1, comp.scale[1] || 1, comp.scale[2] || 1);
    mesh.traverse?.(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return mesh;
  }

  function buildArtItem(THREE, item, data, opts = {}) {
    const rng = mulberry32(item.seed || 77);
    const whiteboxOnly = opts.showArtVfx === false;
    const matCfg = item.material || {};
    const mainMat = new THREE.MeshStandardMaterial({
      color: hexToThreeColor(THREE, whiteboxOnly ? '#b8b0a0' : matCfg.color, 0x7c766b),
      emissive: (!whiteboxOnly && matCfg.emissive) ? hexToThreeColor(THREE, matCfg.emissive, 0x000000) : new THREE.Color(0x000000),
      emissiveIntensity: whiteboxOnly ? 0 : (matCfg.emissiveIntensity ?? 0.6),
      roughness: matCfg.roughness ?? 0.82,
      metalness: matCfg.metalness ?? 0.08,
      transparent: (matCfg.opacity ?? 1) < 0.99,
      opacity: matCfg.opacity ?? 1,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: hexToThreeColor(THREE, whiteboxOnly ? '#9e9788' : (matCfg.accent || matCfg.color), 0x4b6346),
      roughness: 0.88,
    });

    const grp = new THREE.Group();
    grp.name = `Art_${item.id}`;
    grp.userData = { id: item.id, type: 'art', kind: item.kind, solid: Boolean(item.collision?.solid) };

    if (item.kind === 'scatter' && item.scatter && Array.isArray(item.scatter.areaPolygon) && item.scatter.areaPolygon.length >= 3) {
      if (whiteboxOnly && !item.collision?.solid) return { group: grp, animated: null, light: null };
      const sc = item.scatter;
      const poly = sc.areaPolygon;
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const p of poly) { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minZ = Math.min(minZ, p[1]); maxZ = Math.max(maxZ, p[1]); }
      const count = Math.min(400, Math.max(1, Math.round(sc.count || 20)));
      const minSpacing = Math.max(0.5, Number(sc.minSpacing) || 2.5);
      const routeMargin = Math.max(0, Number(sc.avoidRouteMargin) || 2.4);
      const scaleMin = sc.scaleRange?.[0] ?? 0.8, scaleMax = sc.scaleRange?.[1] ?? 1.3;
      const T = root.WorkbenchTerrain;
      const G = root.WorkbenchGeometry;
      const mainPts = (data?.routes || []).flatMap(r => r.points || []);
      const placed = [];
      let tries = 0;
      while (placed.length < count && tries++ < count * 18) {
        const px = minX + rng() * (maxX - minX);
        const pz = minZ + rng() * (maxZ - minZ);
        if (G?.pointInPolygon && !G.pointInPolygon([px, pz], poly)) continue;
        if (placed.some(q => Math.hypot(q.x - px, q.z - pz) < minSpacing)) continue;
        if (routeMargin > 0 && mainPts.length >= 2) {
          let nearRoute = false;
          for (let i = 0; i < mainPts.length - 1; i++) {
            const a = mainPts[i], b = mainPts[i + 1];
            const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
            const t = l2 > 1e-6 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / l2)) : 0;
            if (Math.hypot(px - (a[0] + dx * t), pz - (a[1] + dz * t)) < routeMargin) { nearRoute = true; break; }
          }
          if (nearRoute) continue;
        }
        const hit = T?.sampleSurfaceAt ? T.sampleSurfaceAt(data, px, pz, 0, { allowDrop: true }) : null;
        if (data?.terrain?.surfaces?.length && (!hit || !hit.walkable || hit.surfaceKind === 'bridge')) continue;
        const py = hit ? hit.y : 0;
        const s = scaleMin + rng() * (scaleMax - scaleMin);
        const yaw = sc.yawRandom !== false ? rng() * Math.PI * 2 : 0;
        placed.push({ x: px, y: py, z: pz, s, yaw });
      }
      if (placed.length) {
        const dummy = new THREE.Object3D();
        if (sc.template === 'twisted_tree') {
          const trunkGeo = new THREE.CylinderGeometry(0.14, 0.3, 3.8, 6);
          trunkGeo.translate(0, 1.9, 0);
          const crownGeo = new THREE.ConeGeometry(1.55, 3.4, 7);
          crownGeo.translate(0, 4.4, 0);
          const trunks = new THREE.InstancedMesh(trunkGeo, mainMat, placed.length);
          const crowns = new THREE.InstancedMesh(crownGeo, accentMat, placed.length);
          trunks.castShadow = crowns.castShadow = true;
          trunks.receiveShadow = crowns.receiveShadow = true;
          placed.forEach((p, idx) => {
            dummy.position.set(p.x, p.y, -p.z);
            dummy.rotation.set((rng() - 0.5) * 0.14, p.yaw, (rng() - 0.5) * 0.14);
            dummy.scale.setScalar(p.s);
            dummy.updateMatrix();
            trunks.setMatrixAt(idx, dummy.matrix);
            crowns.setMatrixAt(idx, dummy.matrix);
          });
          trunks.instanceMatrix.needsUpdate = crowns.instanceMatrix.needsUpdate = true;
          grp.add(trunks, crowns);
        } else {
          const rockGeo = new THREE.DodecahedronGeometry(0.85, 0);
          rockGeo.scale(1.2, 0.72, 1.0);
          rockGeo.translate(0, 0.42, 0);
          const rocks = new THREE.InstancedMesh(rockGeo, mainMat, placed.length);
          rocks.castShadow = rocks.receiveShadow = true;
          placed.forEach((p, idx) => {
            dummy.position.set(p.x, p.y, -p.z);
            dummy.rotation.set((rng() - 0.5) * 0.3, p.yaw, (rng() - 0.5) * 0.3);
            dummy.scale.setScalar(p.s);
            dummy.updateMatrix();
            rocks.setMatrixAt(idx, dummy.matrix);
          });
          rocks.instanceMatrix.needsUpdate = true;
          grp.add(rocks);
        }
      }
      return { group: grp, animated: null, light: null };
    }

    // Declarative components OR semantic preset fallback
    if (Array.isArray(item.components) && item.components.length) {
      for (const comp of item.components) grp.add(buildComponentMesh(THREE, comp, mainMat, rng));
    } else if (item.kind === 'tree' || item.kind === 'foliage') {
      grp.add(buildComponentMesh(THREE, { shape: 'twisted_trunk', height: 4.4, radius: 0.24 }, mainMat, rng));
      grp.add(buildComponentMesh(THREE, { shape: 'branch_canopy', radius: 1.5, offset: [0, 4.2, 0] }, accentMat, rng));
    } else if (item.kind === 'crystal') {
      grp.add(buildComponentMesh(THREE, { shape: 'crystal_spire', radius: 0.55, height: 2.8, count: 5 }, mainMat, rng));
    } else if (item.kind === 'arch') {
      grp.add(buildComponentMesh(THREE, { shape: 'arch_span', width: 4.6, height: 3.8 }, mainMat, rng));
    } else if (item.kind === 'altar') {
      grp.add(buildComponentMesh(THREE, { shape: 'cylinder', radius: 2.0, height: 0.45, offset: [0, 0.22, 0] }, mainMat, rng));
      grp.add(buildComponentMesh(THREE, { shape: 'box', size: [1.4, 1.1, 0.8], offset: [0, 0.95, 0] }, mainMat, rng));
      grp.add(buildComponentMesh(THREE, { shape: 'glow_core', radius: 0.4, offset: [0, 2.05, 0] }, mainMat, rng));
    } else if (item.kind === 'brazier') {
      grp.add(buildComponentMesh(THREE, { shape: 'cylinder', radiusTop: 0.55, radiusBottom: 0.3, height: 1.15, offset: [0, 0.58, 0] }, mainMat, rng));
      const fireMat = new THREE.MeshBasicMaterial({ color: whiteboxOnly ? 0xcccccc : 0xff9a3c });
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.72, 6), fireMat);
      flame.position.set(0, 1.45, 0);
      grp.add(flame);
    } else if (item.kind === 'ruin' || item.kind === 'statue') {
      grp.add(buildComponentMesh(THREE, { shape: 'box', size: [1.4, 0.5, 1.4], offset: [0, 0.25, 0] }, mainMat, rng));
      grp.add(buildComponentMesh(THREE, { shape: 'cylinder', radius: 0.42, height: 2.6, offset: [0, 1.7, 0] }, mainMat, rng));
    } else {
      grp.add(buildComponentMesh(THREE, { shape: 'rock_cluster', radius: 0.85 }, mainMat, rng));
    }

    const pos = Array.isArray(item.position) ? item.position : [0, 0, 0];
    grp.position.set(pos[0] || 0, pos[2] || 0, -(pos[1] || 0));
    if (Array.isArray(item.rotation)) grp.rotation.set(item.rotation[0] || 0, item.rotation[1] || 0, item.rotation[2] || 0);
    if (Array.isArray(item.scale)) grp.scale.set(item.scale[0] || 1, item.scale[1] || 1, item.scale[2] || 1);

    let lightObj = null;
    if (!whiteboxOnly && item.light && typeof item.light === 'object') {
      const l = item.light;
      const pt = new THREE.PointLight(hexToThreeColor(THREE, l.color, 0xffaa55), Number(l.intensity) || 1.4, Number(l.distance) || 12, 1.6);
      pt.position.set(0, 2.2, 0);
      grp.add(pt);
      lightObj = { id: item.id, light: pt, baseIntensity: pt.intensity, flicker: Number(l.flicker) || 0, phase: rng() * 10 };
    }

    const animated = item.animation ? { id: item.id, group: grp, cfg: item.animation, baseY: grp.position.y, baseRotY: grp.rotation.y, phase: rng() * 6.28 } : null;
    return { group: grp, animated, light: lightObj };
  }

  // Art-styled whitebox component visual for objects[].visual.
  // Gameplay rules NEVER live here: collision, interaction and reachability all come
  // from the object's own points/height/solid/kind in the standard objects framework.
  function buildObjectVisual(THREE, object, current, baseY, height) {
    const vis = object.visual;
    if (!vis || typeof vis !== 'object' || !Array.isArray(current?.points) || current.points.length < 3) return null;
    const xs = current.points.map(p => Number(p[0]) || 0), zs = current.points.map(p => Number(p[1]) || 0);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
    const w = Math.max(0.05, maxX - minX), d = Math.max(0.05, maxZ - minZ), h = Math.max(0.05, Number(height) || 1);

    const matCache = new Map();
    const makeMat = (color, emissive, emissiveIntensity) => {
      const key = `${color}|${emissive || ''}|${emissiveIntensity || 0}`;
      if (!matCache.has(key)) {
        matCache.set(key, new THREE.MeshStandardMaterial({
          color: hexToThreeColor(THREE, color, 0x7c766b),
          emissive: emissive ? hexToThreeColor(THREE, emissive, 0x000000) : new THREE.Color(0x000000),
          emissiveIntensity: Number(emissiveIntensity) || (emissive ? 0.5 : 0),
          roughness: Number.isFinite(vis.roughness) ? vis.roughness : 0.86,
          metalness: Number.isFinite(vis.metalness) ? vis.metalness : 0.05,
        }));
      }
      return matCache.get(key);
    };

    const mainColor = vis.color || object.color || '#7c766b';
    const mainMat = makeMat(mainColor, vis.emissive, vis.emissiveIntensity);
    const inner = new THREE.Group();
    const comps = Array.isArray(vis.components) && vis.components.length ? vis.components
      : vis.preset === 'tree' ? [
        { shape: 'cylinder', radiusTop: 0.13, radiusBottom: 0.26, height: 3.8, offset: [0, 1.9, 0], color: mainColor },
        { shape: 'cone', radius: 1.6, height: 2.8, segments: 7, offset: [0, 3.6, 0], color: vis.accent || '#245347' },
        { shape: 'cone', radius: 1.2, height: 2.3, segments: 7, offset: [0, 4.7, 0], color: vis.accent || '#245347' },
      ] : [
        { shape: 'rock_cluster', radius: Math.min(w, d) * 0.38, offset: [0, h * 0.2, 0] },
        { shape: 'cone', radius: Math.min(w, d) * 0.3, height: h * 1.4, segments: 6, offset: [w * 0.05, h * 0.45, 0] },
      ];
    const rng = mulberry32(Number(vis.seed || object.seed || object.id?.length * 131 || 71));
    for (const comp of comps) {
      const mat = comp?.color ? makeMat(comp.color, comp.emissive, comp.emissiveIntensity) : mainMat;
      inner.add(buildComponentMesh(THREE, comp, mat, rng));
    }

    const rawRot = Number(vis.rotationY) || 0;
    const rotY = Math.abs(rawRot) > Math.PI * 2.5 ? (rawRot * Math.PI) / 180 : rawRot;
    const allowOverhang = vis.overhang === true || vis.fit === false;

    if (allowOverhang) {
      // Explicit non-collision overhang (e.g. tree canopy): pure scale -> pure rotation -> pure translation.
      const root = new THREE.Group();
      root.name = `ObjectVisual_${object.id}`;
      root.position.set((minX + maxX) * 0.5, baseY, -(minZ + maxZ) * 0.5);
      root.userData = { objectVisual: true, objectId: object.id, overhang: true };
      const transGroup = new THREE.Group();
      const off = Array.isArray(vis.offset) ? vis.offset : [0, 0, 0];
      transGroup.position.set(Number(off[0]) || 0, Number(off[1]) || 0, Number(off[2]) || 0);
      const rotGroup = new THREE.Group();
      rotGroup.rotation.y = rotY;
      const scaleGroup = new THREE.Group();
      const sc = Array.isArray(vis.scale) ? vis.scale : [1, 1, 1];
      scaleGroup.scale.set(sc[0] || 1, sc[1] || 1, sc[2] || 1);
      rotGroup.add(inner);
      scaleGroup.add(rotGroup);
      transGroup.add(scaleGroup);
      root.add(transGroup);
      return root;
    }

    // Candidate orientation is PURE polygon math (no mesh reparenting between candidates).
    const cx = (minX + maxX) * 0.5, cz = (minZ + maxZ) * 0.5;
    let longestEdge = -1, baseAngle = 0;
    for (let i = 0; i < current.points.length; i++) {
      const a = current.points[i], b = current.points[(i + 1) % current.points.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len > longestEdge) { longestEdge = len; baseAngle = Math.atan2(b[1] - a[1], b[0] - a[0]); }
    }

    const pip = (pt, poly) => {
      if (root.WorkbenchGeometry?.pointInPolygon) return root.WorkbenchGeometry.pointInPolygon(pt, poly);
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const xi = poly[i][0], zi = poly[i][1], xj = poly[j][0], zj = poly[j][1];
        if (((zi > pt[1]) !== (zj > pt[1])) && (pt[0] < (xj - xi) * (pt[1] - zi) / (zj - zi) + xi)) inside = !inside;
      }
      return inside;
    };

    const calcCandidate = theta => {
      const ex = new THREE.Vector3(Math.cos(theta), 0, -Math.sin(theta));
      const up = new THREE.Vector3(0, 1, 0);
      const ez = new THREE.Vector3(Math.sin(theta), 0, Math.cos(theta));
      const rotM = new THREE.Matrix4().makeBasis(ex, up, ez);
      const invRot = rotM.clone().invert();
      const local = current.points.map(p => new THREE.Vector3(p[0] - cx, 0, -(p[1] - cz)).applyMatrix4(invRot));
      const lxs = local.map(v => v.x), lzs = local.map(v => v.z);
      const lw = Math.max(0.02, Math.max(...lxs) - Math.min(...lxs)), ld = Math.max(0.02, Math.max(...lzs) - Math.min(...lzs));

      // Candidate inner centers: bbox center, vertex centroid, and an interior grid (right
      // triangles & L-shapes need their inscribed box shifted off the bbox center).
      const centers = [[cx, cz], [current.points.reduce((s, p) => s + p[0], 0) / current.points.length, current.points.reduce((s, p) => s + p[1], 0) / current.points.length]];
      for (let i = 1; i < 6; i++) {
        for (let j = 1; j < 6; j++) {
          const x = minX + ((maxX - minX) * i) / 6, z = minZ + ((maxZ - minZ) * j) / 6;
          if (pip([x, z], current.points)) centers.push([x, z]);
        }
      }
      let bestT = 0, bestOx = cx, bestOz = cz;
      for (const [ox, oz] of centers) {
        if (!pip([ox, oz], current.points)) continue;
        const fits = t => {
          const hw = (lw * t) / 2, hd = (ld * t) / 2;
          for (let gx = -2; gx <= 2; gx++) {
            for (let gz = -2; gz <= 2; gz++) {
              // local X maps to plan (cosθ, sinθ), local Z maps to plan (sinθ, -cosθ)
              const lx = (gx / 2) * hw, lz = (gz / 2) * hd;
              const px = ox + lx * Math.cos(theta) + lz * Math.sin(theta);
              const pz = oz + lx * Math.sin(theta) - lz * Math.cos(theta);
              if (!pip([px, pz], current.points)) return false;
            }
          }
          return true;
        };
        let lo = 0, hi = 1;
        for (let iter = 0; iter < 14; iter++) {
          const mid = (lo + hi) * 0.5;
          if (fits(mid)) lo = mid; else hi = mid;
        }
        if (lo > bestT + 1e-5) { bestT = lo; bestOx = ox; bestOz = oz; }
      }
      const m = rotM.clone();
      m.setPosition(new THREE.Vector3(bestOx, baseY, -bestOz));
      return { m, t: bestT, lw, ld };
    };

    const c1 = calcCandidate(baseAngle), c2 = calcCandidate(baseAngle + Math.PI / 2);
    const best = c1.t * c1.lw * c1.ld >= c2.t * c2.lw * c2.ld ? c1 : c2;

    // Build the single real hierarchy: orient(matrix) -> trans -> rot -> scale -> inner(centered at bottom).
    const orient = new THREE.Group();
    orient.applyMatrix4(best.m);
    const transGroup = new THREE.Group();
    const rotGroup = new THREE.Group();
    rotGroup.rotation.y = rotY;
    const scaleGroup = new THREE.Group();
    const innerBox = new THREE.Box3().setFromObject(inner);
    const bw0 = Math.max(0.02, innerBox.max.x - innerBox.min.x), bh0 = Math.max(0.02, innerBox.max.y - innerBox.min.y), bd0 = Math.max(0.02, innerBox.max.z - innerBox.min.z);
    inner.position.set(-(innerBox.min.x + innerBox.max.x) * 0.5, -innerBox.min.y, -(innerBox.min.z + innerBox.max.z) * 0.5);
    rotGroup.add(inner);
    scaleGroup.add(rotGroup);
    transGroup.add(scaleGroup);
    orient.add(transGroup);

    const inv = best.m.clone().invert();
    const localAABB = () => {
      orient.updateMatrixWorld(true);
      const mLocal = new THREE.Matrix4(), v = new THREE.Vector3();
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
      rotGroup.traverse(node => {
        if (!node.isMesh || !node.geometry?.attributes?.position) return;
        mLocal.multiplyMatrices(inv, node.matrixWorld);
        const attr = node.geometry.attributes.position;
        for (let i = 0; i < attr.count; i++) {
          v.fromBufferAttribute(attr, i).applyMatrix4(mLocal);
          if (v.x < minX) minX = v.x; if (v.x > maxX) maxX = v.x;
          if (v.y < minY) minY = v.y; if (v.y > maxY) maxY = v.y;
          if (v.z < minZ) minZ = v.z; if (v.z > maxZ) maxZ = v.z;
        }
      });
      if (!Number.isFinite(minX)) return { minX: -0.5, maxX: 0.5, minY: 0, minZ: -0.5, maxZ: 0.5, w: 1, h: 1, d: 1 };
      return { minX, maxX, minY, minZ, maxZ, w: maxX - minX, h: maxY - minY, d: maxZ - minZ };
    };

    const tw = best.lw * best.t, td = best.ld * best.t;
    const clampRatio = r => Math.max(0.2, Math.min(5, Number.isFinite(r) ? r : 1));
    scaleGroup.scale.set(tw / bw0, h / bh0, td / bd0);
    for (let k = 0; k < 8; k++) {
      const a = localAABB();
      scaleGroup.scale.x *= clampRatio(tw / Math.max(1e-4, a.w));
      scaleGroup.scale.z *= clampRatio(td / Math.max(1e-4, a.d));
      scaleGroup.scale.y *= clampRatio(h / Math.max(1e-4, a.h));
    }
    const a = localAABB();
    transGroup.position.set(-(a.minX + a.maxX) * 0.5, -a.minY, -(a.minZ + a.maxZ) * 0.5);

    orient.name = `ObjectVisual_${object.id}`;
    orient.userData = { objectVisual: true, objectId: object.id, fitScale: best.t };
    return orient;
  }

  function buildProceduralArt(THREE, data, opts = {}) {
    const group = new THREE.Group();
    group.name = 'WorkbenchProceduralArtGroup';
    const itemsById = new Map();
    const animated = [];
    const lights = [];
    const pickables = [];
    for (const item of data?.art || []) {
      if (!item || !item.id) continue;
      const built = buildArtItem(THREE, item, data, opts);
      if (item.visible === false) built.group.visible = false;
      group.add(built.group);
      itemsById.set(item.id, built.group);
      pickables.push(built.group);
      if (built.animated) animated.push(built.animated);
      if (built.light) lights.push(built.light);
    }
    return {
      group,
      itemsById,
      pickables,
      animated,
      lights,
      setVisible(id, vis) {
        const g = itemsById.get(id);
        if (g) g.visible = Boolean(vis);
      },
      update(dt, clock) {
        for (const a of animated) {
          const spd = Number(a.cfg.speed) || 1.2;
          const amp = Number(a.cfg.amplitude) || 0.15;
          if (a.cfg.type === 'rotate') a.group.rotation.y += dt * spd;
          else if (a.cfg.type === 'bob') a.group.position.y = a.baseY + Math.sin(clock * spd + a.phase) * amp;
          else if (a.cfg.type === 'sway') a.group.rotation.z = Math.sin(clock * spd + a.phase) * amp * 0.4;
          else if (a.cfg.type === 'pulse') {
            const sc = 1 + Math.sin(clock * spd + a.phase) * amp * 0.35;
            a.group.scale.setScalar(sc);
          }
        }
        for (const l of lights) {
          if (l.flicker > 0) {
            l.light.intensity = l.baseIntensity * (1 + (Math.sin(clock * 9.3 + l.phase) * 0.6 + Math.sin(clock * 17.1 + l.phase) * 0.4) * l.flicker);
          }
        }
      },
    };
  }

  // Only procedural art with explicit collision.solid === true blocks gameplay movement.
  // Shares the exact footprint builder with WorkbenchSpatial.collectUnifiedBlockers.
  function collectArtColliders(data, footY = 0) {
    if (root.WorkbenchSpatial?.collectArtBlockers) {
      return root.WorkbenchSpatial.collectArtBlockers(data, footY, { playerHeight: 1.8, stepHeight: 0.25 });
    }
    const segs = [];
    for (const item of data?.art || []) {
      if (!item?.collision?.solid || item.visible === false || item.kind === 'scatter' || !Array.isArray(item.position)) continue;
      const [x, z, y = 0] = item.position;
      const h = Number(item.collision.height) || 2.0;
      if (y >= footY + 1.7 || y + h <= footY + 0.29) continue;
      const r = Math.max(0.3, Number(item.collision.radius) || 0.9);
      const pts = [];
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        pts.push([x + Math.cos(a) * r, z + Math.sin(a) * r]);
      }
      for (let i = 0; i < 8; i++) segs.push([pts[i], pts[(i + 1) % 8]]);
    }
    return segs;
  }

  // === 4. Real-Time VFX Runtime (Particles, Magic Circles, Ring Waves, Fog, Combat Telegraphs) ===
  function createVfxRuntime(THREE, scene, data, opts = {}) {
    const group = new THREE.Group();
    group.name = 'WorkbenchVfxGroup';
    scene.add(group);
    const whiteboxOnly = opts.showArtVfx === false;
    const glowTex = makeGlowTexture(THREE);
    const emitters = new Map();
    const dynamicTelegraphs = [];
    const dynamicBursts = [];
    let elapsed = 0;

    function buildEmitter(v) {
      const grp = new THREE.Group();
      const pos = Array.isArray(v.position) ? v.position : [0, 0, 0];
      grp.position.set(pos[0] || 0, pos[2] || 0, -(pos[1] || 0));
      const active = v.active !== false;
      grp.visible = active && (!whiteboxOnly || v.kind === 'telegraph');
      const radius = Math.max(0.5, Number(v.radius) || 3.0);
      const color = hexToThreeColor(THREE, v.color, 0x4ff2da);
      const secColor = hexToThreeColor(THREE, v.secondaryColor || v.color, 0xffffff);
      const count = Math.min(300, Math.max(8, Math.round(Number(v.count) || 48)));
      const speed = Number(v.speed) || 1.0;
      const opacity = Number.isFinite(v.opacity) ? v.opacity : 0.85;
      const rng = mulberry32(v.seed || 303);

      const entry = { id: v.id, kind: v.kind || 'particles', group: grp, active, speed, radius, opacity, points: null, basePos: null, ringMesh: null, waveMesh: null };

      entry.loop = v.loop === true || (v.loop !== false && v.kind !== 'ring_wave');
      entry.duration = Number.isFinite(v.durationSec) && v.durationSec>0 ? v.durationSec : (entry.loop ? 1/(Math.max(.01,Math.abs(speed))*.65) : .85);
      entry.age = 0;
      if (v.kind === 'magic_circle') {
        const tex = makeRuneTexture(THREE, v.color || '#4ff2da', v.secondaryColor || '#ffffff');
        const plane = new THREE.Mesh(
          new THREE.PlaneGeometry(radius * 2, radius * 2),
          new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })
        );
        plane.rotation.x = -Math.PI / 2;
        plane.position.y = 0.08;
        grp.add(plane);
        entry.ringMesh = plane;
      }

      if (v.kind === 'ring_wave') {
        const rGeo = new THREE.RingGeometry(radius * 0.72, radius, 32);
        const rMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
        const ring = new THREE.Mesh(rGeo, rMat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.1;
        grp.add(ring);
        entry.waveMesh = ring;
      }

      if (v.kind === 'beam_trail') {
        const beam = new THREE.Mesh(
          new THREE.CylinderGeometry(0.18, 0.35, radius * 2, 10, 1, true),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: opacity * 0.7, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })
        );
        beam.position.y = radius;
        grp.add(beam);
        entry.waveMesh = beam;
      }

      // GPU-friendly Points layer for particles, embers, fog_patch, aura, and magic_circle sparkles
      if (['particles', 'embers', 'fog_patch', 'aura', 'magic_circle'].includes(v.kind || 'particles')) {
        const pCount = v.kind === 'magic_circle' ? Math.min(60, count) : count;
        const arr = new Float32Array(pCount * 3);
        const base = [];
        for (let i = 0; i < pCount; i++) {
          const ang = rng() * Math.PI * 2;
          const dist = Math.sqrt(rng()) * radius;
          const px = Math.cos(ang) * dist;
          const pz = Math.sin(ang) * dist;
          const py = v.kind === 'fog_patch' ? 0.35 + rng() * 0.8 : rng() * 2.8;
          arr[i * 3] = px; arr[i * 3 + 1] = py; arr[i * 3 + 2] = pz;
          base.push({ px, py, pz, phase: rng() * 6.28, spd: 0.6 + rng() * 0.9 });
        }
        const pGeo = new THREE.BufferGeometry();
        pGeo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
        const pMat = new THREE.PointsMaterial({
          color: v.kind === 'magic_circle' ? secColor : color,
          map: glowTex,
          size: Number(v.size) || (v.kind === 'fog_patch' ? 2.2 : 0.28),
          transparent: true,
          opacity: v.kind === 'fog_patch' ? Math.min(0.35, opacity) : opacity,
          depthWrite: false,
          blending: v.kind === 'fog_patch' ? THREE.NormalBlending : THREE.AdditiveBlending,
        });
        const pts = new THREE.Points(pGeo, pMat);
        grp.add(pts);
        entry.points = pts;
        entry.basePos = base;
      }

      group.add(grp);
      emitters.set(v.id, entry);
    }

    for (const v of data?.vfx || []) {
      if (v && v.id) buildEmitter(v);
    }

    // Combat telegraph warning zone (always visible even in pure whitebox mode because it's gameplay readability!)
    function spawnTelegraph({ x, z, y = 0, radius = 2.6, duration = 0.9, color = 0xff3b30, shape = 'circle', onImpact = null }) {
      const grp = new THREE.Group();
      grp.position.set(x, y + 0.08, -z);
      const outer = new THREE.Mesh(
        new THREE.RingGeometry(radius * 0.88, radius, 28),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false })
      );
      outer.rotation.x = -Math.PI / 2;
      const fill = new THREE.Mesh(
        new THREE.CircleGeometry(radius, 28),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false })
      );
      fill.rotation.x = -Math.PI / 2;
      fill.scale.setScalar(0.05);
      grp.add(outer, fill);
      group.add(grp);
      dynamicTelegraphs.push({ grp, fill, outer, elapsed: 0, duration: Math.max(0.15, duration), onImpact, fired: false, x, z, y, radius });
    }

    function spawnHitBurst(x, z, y = 1.0, color = 0xffcc55) {
      const grp = new THREE.Group();
      grp.position.set(x, y, -z);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.25, 0.65, 16),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })
      );
      ring.rotation.x = -Math.PI / 2;
      grp.add(ring);
      group.add(grp);
      dynamicBursts.push({ grp, ring, elapsed: 0, duration: 0.32 });
    }

    function setActive(id, on, age=0) {
      const e = emitters.get(id);
      if (!e) return;
      e.age = Math.max(0,Number(age)||0);
      e.active = Boolean(on) && (e.loop || e.age<e.duration);
      e.group.visible = e.active && (!whiteboxOnly || e.kind === 'telegraph');
    }

    function update(dt) {
      elapsed += dt;
      for (const e of emitters.values()) {
        if (!e.active) continue;
        e.age += Math.max(0,dt);
        if (!e.loop && e.age >= e.duration) { e.active = e.group.visible = false; continue; }
        if (!e.group.visible) continue;
        if (e.ringMesh) e.ringMesh.rotation.z = elapsed * e.speed * 0.85;
        if (e.waveMesh) {
          const cyc = (e.age / e.duration) % 1;
          e.waveMesh.scale.setScalar(0.25 + cyc * 1.15);
          e.waveMesh.material.opacity = (1 - cyc) * e.opacity;
        }
        if (e.points && e.basePos) {
          const posAttr = e.points.geometry.attributes.position;
          const arr = posAttr.array;
          for (let i = 0; i < e.basePos.length; i++) {
            const b = e.basePos[i];
            if (e.kind === 'fog_patch') {
              arr[i * 3] = b.px + Math.sin(elapsed * 0.35 * b.spd + b.phase) * 0.9;
              arr[i * 3 + 2] = b.pz + Math.cos(elapsed * 0.28 * b.spd + b.phase) * 0.9;
            } else {
              const rise = (b.py + elapsed * e.speed * b.spd) % 3.0;
              arr[i * 3] = b.px + Math.sin(elapsed * 1.5 + b.phase) * 0.25;
              arr[i * 3 + 1] = rise;
              arr[i * 3 + 2] = b.pz + Math.cos(elapsed * 1.5 + b.phase) * 0.25;
            }
          }
          posAttr.needsUpdate = true;
        }
      }
      for (let i = dynamicTelegraphs.length - 1; i >= 0; i--) {
        const tg = dynamicTelegraphs[i];
        tg.elapsed += dt;
        const f = Math.min(1, tg.elapsed / tg.duration);
        tg.fill.scale.setScalar(0.08 + f * 0.92);
        tg.fill.material.opacity = 0.22 + f * 0.4;
        if (tg.elapsed >= tg.duration) {
          if (!tg.fired && typeof tg.onImpact === 'function') {
            tg.fired = true;
            tg.onImpact(tg);
          }
          group.remove(tg.grp);
          tg.grp.traverse(o => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
          dynamicTelegraphs.splice(i, 1);
        }
      }
      for (let i = dynamicBursts.length - 1; i >= 0; i--) {
        const b = dynamicBursts[i];
        b.elapsed += dt;
        const f = Math.min(1, b.elapsed / b.duration);
        b.ring.scale.setScalar(0.7 + f * 2.2);
        b.ring.material.opacity = (1 - f) * 0.95;
        if (b.elapsed >= b.duration) {
          group.remove(b.grp);
          b.ring.geometry.dispose();
          b.ring.material.dispose();
          dynamicBursts.splice(i, 1);
        }
      }
    }

    function dispose() {
      scene.remove(group);
      group.traverse(o => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
      glowTex.dispose();
    }

    return { group, emitters, setActive, spawnTelegraph, spawnHitBurst, update, dispose };
  }

  root.WorkbenchProceduralArt = {
    buildTerrainSceneObjects,
    createPlayerProxy,
    buildProceduralArt,
    buildObjectVisual,
    collectArtColliders,
    createVfxRuntime,
  };
})(typeof window !== 'undefined' ? window : globalThis);
