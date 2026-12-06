export interface LayoutNodeInput {
  id: string;
  label: string;
  clusterId: string;
  clusterLabel: string;
  radius: number;
  tier?: 0 | 1 | 2;
  retentionPct?: number;
  status?: string;
}

export interface LayoutEdgeInput {
  id: string;
  from: string;
  to: string;
  kind: string;
}

export interface IslandHull {
  clusterId: string;
  label: string;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  count: number;
}

export interface BlastRadiusFix {
  nodeId: string;
  label: string;
  retentionPct: number;
  downstreamCount: number;
  impactScore: number;
  reason: string;
}

export interface BlastRadiusAnalysis {
  targetId: string;
  affectedNodeIds: Set<string>;
  affectedEdgeIds: Set<string>;
  topLeverageFixes: BlastRadiusFix[];
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

/**
 * Deterministic force-directed island layout that groups related nodes into clean non-overlapping
 * Domain Islands (or horizontal tiers for Critical Path).
 */
export function computeForceIslandLayout(
  nodes: LayoutNodeInput[],
  edges: LayoutEdgeInput[],
  options?: { width?: number; height?: number; tierLayout?: boolean }
): {
  positions: Record<string, { x: number; y: number }>;
  hulls: IslandHull[];
} {
  const width = options?.width ?? 1000;
  const height = options?.height ?? 640;
  const tierLayout = Boolean(options?.tierLayout);

  if (nodes.length === 0) {
    return { positions: {}, hulls: [] };
  }

  // Group into clusters
  const clusterOrder: string[] = [];
  const clusterMeta = new Map<string, { label: string; nodeIds: string[] }>();
  for (const n of nodes) {
    let entry = clusterMeta.get(n.clusterId);
    if (!entry) {
      entry = { label: n.clusterLabel, nodeIds: [] };
      clusterMeta.set(n.clusterId, entry);
      clusterOrder.push(n.clusterId);
    }
    entry.nodeIds.push(n.id);
  }

  const cxCenter = width / 2;
  const cyCenter = height / 2;
  const clusterAnchors = new Map<string, { x: number; y: number }>();

  clusterOrder.forEach((cid, idx) => {
    if (clusterOrder.length === 1) {
      clusterAnchors.set(cid, { x: cxCenter, y: cyCenter });
    } else {
      const angle = (idx / clusterOrder.length) * Math.PI * 2 - Math.PI / 2;
      const rx = Math.min(285, width * 0.29);
      const ry = Math.min(180, height * 0.28);
      clusterAnchors.set(cid, {
        x: cxCenter + Math.cos(angle) * rx,
        y: cyCenter + Math.sin(angle) * ry,
      });
    }
  });

  // Seed initial coordinates deterministically
  const state = nodes.map((n, idx) => {
    const anchor = clusterAnchors.get(n.clusterId) || { x: cxCenter, y: cyCenter };
    const h1 = hashSeed(n.id);
    const h2 = hashSeed(`${n.id}:y`);
    if (tierLayout) {
      const tier = n.tier ?? 2;
      const tierY = tier === 0 ? 92 : tier === 1 ? 225 : 415 + (idx % 2) * 95;
      const sameTier = nodes.filter((x) => (x.tier ?? 2) === tier);
      const tIdx = sameTier.findIndex((x) => x.id === n.id);
      const spread = Math.min(width - 170, Math.max(180, sameTier.length * 135));
      const tx =
        sameTier.length <= 1
          ? cxCenter
          : cxCenter - spread / 2 + (tIdx / (sameTier.length - 1)) * spread;
      return {
        node: n,
        x: tx + (h1 - 0.5) * 14,
        y: tierY + (h2 - 0.5) * 14,
        vx: 0,
        vy: 0,
      };
    }

    const members = clusterMeta.get(n.clusterId)?.nodeIds || [n.id];
    const mIdx = members.indexOf(n.id);
    const localAngle = (mIdx / Math.max(1, members.length)) * Math.PI * 2 + h1 * 0.4;
    const localR = members.length <= 1 ? 0 : 52 + (mIdx % 2) * 34;
    return {
      node: n,
      x: anchor.x + Math.cos(localAngle) * localR,
      y: anchor.y + Math.sin(localAngle) * localR,
      vx: 0,
      vy: 0,
    };
  });

  const indexById = new Map<string, number>();
  state.forEach((s, i) => indexById.set(s.node.id, i));

  // Fast 85-iteration force relaxation
  const iterations = 85;
  const padX = 74;
  const padY = 62;

  for (let iter = 0; iter < iterations; iter++) {
    const damping = 0.82 - (iter / iterations) * 0.25;

    // 1. Pairwise repulsion (stronger at short range to guarantee zero overlap)
    for (let i = 0; i < state.length; i++) {
      for (let j = i + 1; j < state.length; j++) {
        const a = state[i];
        const b = state[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let distSq = dx * dx + dy * dy;
        if (distSq < 1) {
          dx = 1;
          dy = 0.5;
          distSq = 1.25;
        }
        const dist = Math.sqrt(distSq);
        const minDist = a.node.radius + b.node.radius + 54;
        const repulse =
          dist < minDist
            ? ((minDist - dist) * 0.26)
            : Math.min(2.4, 2400 / distSq);
        const fx = (dx / dist) * repulse;
        const fy = (dy / dist) * repulse;
        a.vx -= fx;
        a.vy -= fy;
        b.vx += fx;
        b.vy += fy;
      }
    }

    // 2. Edge springs
    for (const edge of edges) {
      const i = indexById.get(edge.from);
      const j = indexById.get(edge.to);
      if (i === undefined || j === undefined) continue;
      const a = state[i];
      const b = state[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 1;
      const ideal = edge.kind === "bridge" ? 185 : 108;
      const k = edge.kind === "bridge" ? 0.012 : 0.036;
      const force = (dist - ideal) * k;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;
      a.vx += fx;
      a.vy += fy;
      b.vx -= fx;
      b.vy -= fy;
    }

    // 3. Soft cluster / tier gravity
    for (const s of state) {
      if (tierLayout) {
        const tier = s.node.tier ?? 2;
        const targetY = tier === 0 ? 92 : tier === 1 ? 225 : 445;
        s.vy += (targetY - s.y) * 0.055;
        s.vx += (cxCenter - s.x) * 0.004;
      } else {
        const anchor = clusterAnchors.get(s.node.clusterId) || { x: cxCenter, y: cyCenter };
        s.vx += (anchor.x - s.x) * 0.028;
        s.vy += (anchor.y - s.y) * 0.028;
      }
    }

    // 4. Integrate & clamp
    for (const s of state) {
      s.vx *= damping;
      s.vy *= damping;
      s.x = Math.max(padX, Math.min(width - padX, s.x + s.vx));
      s.y = Math.max(padY, Math.min(height - padY, s.y + s.vy));
    }
  }

  const positions: Record<string, { x: number; y: number }> = {};
  for (const s of state) {
    positions[s.node.id] = { x: Math.round(s.x * 10) / 10, y: Math.round(s.y * 10) / 10 };
  }

  // Compute soft Domain Island bounding hulls
  const hulls: IslandHull[] = [];
  if (!tierLayout) {
    for (const cid of clusterOrder) {
      const meta = clusterMeta.get(cid);
      if (!meta || meta.nodeIds.length < 2) continue;
      const pts = meta.nodeIds
        .map((id) => positions[id])
        .filter((p): p is { x: number; y: number } => Boolean(p));
      if (pts.length < 2) continue;

      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const p of pts) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      const rx = Math.max(82, (maxX - minX) / 2 + 58);
      const ry = Math.max(66, (maxY - minY) / 2 + 48);
      hulls.push({
        clusterId: cid,
        label: meta.label,
        cx,
        cy,
        rx,
        ry,
        count: pts.length,
      });
    }
  }

  return { positions, hulls };
}

/**
 * Returns the 1-hop neighborhood of nodes & edges around a focused node for Focus Halo dimming.
 */
export function getNeighborhoodSet(
  focusNodeId: string | null,
  edges: LayoutEdgeInput[]
): { nodeIds: Set<string>; edgeIds: Set<string> } {
  const nodeIds = new Set<string>();
  const edgeIds = new Set<string>();
  if (!focusNodeId) return { nodeIds, edgeIds };

  nodeIds.add(focusNodeId);
  for (const e of edges) {
    if (e.from === focusNodeId || e.to === focusNodeId) {
      edgeIds.add(e.id);
      nodeIds.add(e.from);
      nodeIds.add(e.to);
    }
  }
  return { nodeIds, edgeIds };
}

/**
 * Computes Exam "Blast Radius": all upstream prerequisite nodes feeding into `targetNodeId`,
 * ranked by Impact x Weakness so you see which 1-3 concepts unlock the most exam points.
 */
export function computeBlastRadius(
  targetNodeId: string,
  nodes: LayoutNodeInput[],
  edges: LayoutEdgeInput[]
): BlastRadiusAnalysis {
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const target = nodeById.get(targetNodeId);
  const affectedNodeIds = new Set<string>([targetNodeId]);
  const affectedEdgeIds = new Set<string>();

  if (!target) {
    return { targetId: targetNodeId, affectedNodeIds, affectedEdgeIds, topLeverageFixes: [] };
  }

  // Build adjacency: upstream (to -> from) and downstream (from -> to)
  const upstreamEdges = new Map<string, LayoutEdgeInput[]>();
  const downstreamEdges = new Map<string, LayoutEdgeInput[]>();
  for (const e of edges) {
    const uList = upstreamEdges.get(e.to) || [];
    uList.push(e);
    upstreamEdges.set(e.to, uList);

    const dList = downstreamEdges.get(e.from) || [];
    dList.push(e);
    downstreamEdges.set(e.from, dList);
  }

  // If target is a course hub, include all nodes in that course cluster as part of its blast radius
  const queue: string[] = [targetNodeId];
  if (targetNodeId.startsWith("course:")) {
    for (const n of nodes) {
      if (n.clusterId === target.clusterId && !affectedNodeIds.has(n.id)) {
        affectedNodeIds.add(n.id);
        queue.push(n.id);
      }
    }
  }

  // BFS upstream through prerequisites & blockers
  while (queue.length > 0) {
    const curr = queue.shift()!;
    const inc = upstreamEdges.get(curr) || [];
    for (const e of inc) {
      affectedEdgeIds.add(e.id);
      if (!affectedNodeIds.has(e.from)) {
        affectedNodeIds.add(e.from);
        queue.push(e.from);
      }
    }
  }

  // Also mark internal edges between affected nodes
  for (const e of edges) {
    if (affectedNodeIds.has(e.from) && affectedNodeIds.has(e.to)) {
      affectedEdgeIds.add(e.id);
    }
  }

  // Count downstream reach for each affected node
  const countDownstream = (startId: string): number => {
    const visited = new Set<string>([startId]);
    const q = [startId];
    while (q.length > 0) {
      const curr = q.shift()!;
      for (const e of downstreamEdges.get(curr) || []) {
        if (affectedNodeIds.has(e.to) && !visited.has(e.to)) {
          visited.add(e.to);
          q.push(e.to);
        }
      }
    }
    return Math.max(0, visited.size - 1);
  };

  const fixes: BlastRadiusFix[] = [];
  for (const id of Array.from(affectedNodeIds)) {
    if (id === targetNodeId && nodes.length > 1) continue;
    const n = nodeById.get(id);
    if (!n) continue;
    const ret = typeof n.retentionPct === "number" ? n.retentionPct : n.status === "mastered" ? 95 : 42;
    const weakness =
      n.status === "weak" || n.status === "bottleneck"
        ? Math.max(68, 100 - ret)
        : Math.max(10, 100 - ret);
    const downstreamCount = countDownstream(id);
    const impactScore = Math.round(weakness * (1 + 0.55 * downstreamCount));

    fixes.push({
      nodeId: id,
      label: n.label,
      retentionPct: ret,
      downstreamCount,
      impactScore,
      reason:
        downstreamCount > 0
          ? `Unblocks ${downstreamCount} downstream ${downstreamCount === 1 ? "topic" : "topics"}`
          : ret < 60
          ? "Direct weak spot on target"
          : "Prerequisite foundation",
    });
  }

  fixes.sort((a, b) => b.impactScore - a.impactScore);

  return {
    targetId: targetNodeId,
    affectedNodeIds,
    affectedEdgeIds,
    topLeverageFixes: fixes.slice(0, 4),
  };
}
