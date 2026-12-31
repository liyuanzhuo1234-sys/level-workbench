  function findUnifiedMultiLayerNavPath(data, start, goal, opts = {}) {
    if (!data || !start || !goal) return null;
    const graph = opts.graph || buildSpatialNavGraph(data, opts);
    const { nodes, adj, cellNodes, portalIds, minX, minZ, cols, rows, stepX, stepZ, cell, agentRadius, compiled, elevMap } = graph;
    const overrides = opts.overrides || {};
    const openingsByFloor = root.WorkbenchGeometry.collectFloorOpenings(data, {overrides});
    const canTraverseDirect = graph.traversalFor(overrides);

    const startHintY = Number.isFinite(start.y) ? start.y : (start.floorId ? (elevMap.get(start.floorId) ?? 0) : 0);
    const goalHintY = Number.isFinite(goal.y) ? goal.y : (goal.floorId ? (elevMap.get(goal.floorId) ?? 0) : 0);
    const sHit = sampleUnifiedGround(data, start.x, start.z, startHintY, { compiled, openingsByFloor, overrides, stepHeight: 1.5, allowDrop: true });
    // An interaction goal is a region. Its centre may be inside a solid or over a void.
    const region=opts.interactionRegion;
    const gHit = region ? {y:goalHintY,walkable:true} : sampleUnifiedGround(data, goal.x, goal.z, goalHintY, { compiled, openingsByFloor, overrides, stepHeight: 1.5, allowDrop: true });
    if (!sHit || !sHit.walkable || !gHit || !gHit.walkable) return null;

    const startNode = { x: start.x, z: start.z, y: sHit.y, via: 'start', surfaceId: sHit.surfaceId || null, roomId: sHit.roomId || null, floorId: sHit.floorId || null };
    let goalNode = { x: goal.x, z: goal.z, y: gHit.y, via: 'goal', surfaceId: gHit.surfaceId || null, roomId: gHit.roomId || null, floorId: gHit.floorId || null };

    // The controlled player can stand flush against a collider. Drop only the
    // extra planner margin at the starting point, keeping the full body radius.
    const startRadius = opts.fromPlayer ? Math.min(agentRadius, root.WorkbenchGeometry.normalizePlayerMetrics(data.meta?.player).radius) : agentRadius;
    // Check only the reachable frontier. Each popped node can supply an interaction
    // point directly, or connect to a nearby point across a narrow strip of floor.
    const terminal = region ? (n, direct=false) => {
      const dx=n.x-goal.x, dz=n.z-goal.z, d=Math.hypot(dx,dz);
      if(!direct && (d>region.radius+cell*1.6 || Math.abs(n.y-goalHintY)>3.7))return null;
      if(d<=region.radius && region.accept(n))return n;
      if(d<1e-6)return null;
      for(const r of [region.radius-.22,region.radius*.65,region.radius-.025]){
        const x=goal.x+dx*r/d,z=goal.z+dz*r/d;
        const hit=sampleUnifiedGround(data,x,z,goalHintY,{compiled,openingsByFloor,overrides,stepHeight:1.5,allowDrop:true});
        if(!hit?.walkable || Math.abs(hit.y-goalHintY)>2.2)continue;
        const end={x,z,y:hit.y,via:'goal',floorId:hit.floorId,roomId:hit.roomId,surfaceId:hit.surfaceId};
        if(canTraverseDirect(n,end,direct?startRadius:agentRadius) && region.accept(end))return end;
      }
      return null;
    } : null;
    if(region) {
      const end=terminal(startNode,true);
      if(end)return [startNode,end];
    } else if(canTraverseDirect(startNode,goalNode,startRadius))return [startNode,goalNode];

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
            if (dist <= Math.max(stepX, stepZ) * 2.5 && canTraverseDirect(ep, nb, ep===startNode ? startRadius : agentRadius)) {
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
        if (dist <= cell * 3.0 && canTraverseDirect(ep, nb, ep===startNode ? startRadius : agentRadius)) {
          seenIdx.add(pid);
          out.push({ to: pid, w: Math.hypot(nb.x - ep.x, nb.z - ep.z, (nb.y - ep.y) * 1.35) });
        }
      }
      return out;
    };

    const startEdges = gatherConnections(startNode);
    const goalEdges = region ? [] : gatherConnections(goalNode);
    if (!startEdges.length || (!region && !goalEdges.length)) return null;
    // Reuse a failed search only if every new start edge feeds its exhausted
    // component on the same graph, in the same world state and for the same goal.
    const miss=region?.miss;
    if(miss && miss.graph===graph && miss.closed && startEdges.every(e=>miss.closed[e.to])){
      miss.reused=true;
      return null;
    }
    if(miss)miss.searches++;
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
      if(region && u>=2){
        const end=terminal(nodes[u]);
        if(end){
          goalNode=end;
          prev[1]=end===nodes[u]?prev[u]:u;
          break;
        }
      }

      const edges = u === 0 ? startEdges : adj[u];
      for (let ei = 0; ei < edges.length; ei++) {
        const e = edges[ei];
        if (closed[e.to]) continue;
        if (e.dynIds?.length) {
          // Store only the two most recent exact checks per directed edge.
          const signature=JSON.stringify(e.dynIds.map(id=>overrides[id]));
          if (!e.checks) e.checks=new Map();
          if (!e.checks.has(signature)) {
            if (e.checks.size>=2) e.checks.delete(e.checks.keys().next().value);
            e.checks.set(signature,canTraverseDirect(nodes[u],nodes[e.to],e.radius));
          }
          if (!e.checks.get(signature)) continue;
        }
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

    if (prev[1] === -1) {
      if(miss){miss.graph=graph;miss.closed=closed;}
      return null;
    }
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
        if (canTraverseDirect(rawPath[i], rawPath[j], i===0 && opts.fromPlayer ? startRadius : agentRadius * 1.05)) {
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
