import { HEX_SIZE, SQRT3 } from './constants.js';

// Direcciones axiales pointy-top
export const HEX_DIRS = [
  [1, 0], [1, -1], [0, -1],
  [-1, 0], [-1, 1], [0, 1],
];

export function hexKey(q, r) {
  return `${q},${r}`;
}

export function hexToPixel(q, r, size = HEX_SIZE) {
  return {
    x: size * (SQRT3 * q + (SQRT3 / 2) * r),
    y: size * (1.5 * r),
  };
}

export function hexCorner(cx, cy, i, size = HEX_SIZE) {
  const angleDeg = 60 * i - 30;
  const angleRad = (Math.PI / 180) * angleDeg;
  return {
    x: cx + size * Math.cos(angleRad),
    y: cy + size * Math.sin(angleRad),
  };
}

function roundKey(x, y) {
  return `${Math.round(x * 10)},${Math.round(y * 10)}`;
}

export function makeEdgeId(v1, v2) {
  return v1 < v2 ? `${v1}|${v2}` : `${v2}|${v1}`;
}

export function isLandTerrain(terrain) {
  return terrain && terrain !== 'ocean';
}

/**
 * Construye el grafo completo de hexágonos, vértices y aristas a partir de una lista de hexes.
 */
export function buildBoardGraph(hexes) {
  const hexMap = {};
  const vertices = {};
  const edges = {};

  for (const h of hexes) {
    const id = hexKey(h.q, h.r);
    const { x, y } = hexToPixel(h.q, h.r);
    hexMap[id] = { ...h, id, x, y, vertices: [], edges: [] };
  }

  for (const h of Object.values(hexMap)) {
    const corners = [];
    for (let i = 0; i < 6; i++) {
      const p = hexCorner(h.x, h.y, i);
      const vid = roundKey(p.x, p.y);
      corners.push(vid);
      if (!vertices[vid]) {
        vertices[vid] = {
          id: vid,
          x: p.x,
          y: p.y,
          hexIds: [],
          edgeIds: [],
          neighborVertices: [],
        };
      }
      if (!vertices[vid].hexIds.includes(h.id)) {
        vertices[vid].hexIds.push(h.id);
      }
      h.vertices.push(vid);
    }

    for (let i = 0; i < 6; i++) {
      const v1 = corners[i];
      const v2 = corners[(i + 1) % 6];
      const eid = makeEdgeId(v1, v2);
      if (!edges[eid]) {
        edges[eid] = {
          id: eid,
          v1,
          v2,
          hexIds: [],
          x1: vertices[v1].x,
          y1: vertices[v1].y,
          x2: vertices[v2].x,
          y2: vertices[v2].y,
        };
      }
      if (!edges[eid].hexIds.includes(h.id)) {
        edges[eid].hexIds.push(h.id);
      }
      if (!vertices[v1].edgeIds.includes(eid)) vertices[v1].edgeIds.push(eid);
      if (!vertices[v2].edgeIds.includes(eid)) vertices[v2].edgeIds.push(eid);
      if (!vertices[v1].neighborVertices.includes(v2)) vertices[v1].neighborVertices.push(v2);
      if (!vertices[v2].neighborVertices.includes(v1)) vertices[v2].neighborVertices.push(v1);
      h.edges.push(eid);
    }
  }

  // Clasificar aristas y vértices (tierra / costa / mar)
  for (const e of Object.values(edges)) {
    const landCount = e.hexIds.filter(hid => isLandTerrain(hexMap[hid].terrain)).length;
    const seaCount = e.hexIds.filter(hid => hexMap[hid].terrain === 'ocean').length;
    e.hasLand = landCount > 0;
    e.hasSea = seaCount > 0;
    e.isCoast = landCount > 0 && seaCount > 0;
    e.isOpenSea = landCount === 0;
    // También permitimos carretera en borde del mapa terrestre (1 hex tierra)
    e.canRoad = landCount >= 1;
    // Barco permitido si toca al menos un hex de mar
    e.canShip = seaCount >= 1;
  }

  for (const v of Object.values(vertices)) {
    v.hasLand = v.hexIds.some(hid => isLandTerrain(hexMap[hid].terrain));
    v.hasSea = v.hexIds.some(hid => hexMap[hid].terrain === 'ocean');
  }

  // Detectar islas (componentes conexas de hexes de tierra)
  const islandMap = {};
  let nextIsland = 1;
  for (const h of Object.values(hexMap)) {
    if (!isLandTerrain(h.terrain) || islandMap[h.id]) continue;
    const queue = [h];
    islandMap[h.id] = nextIsland;
    while (queue.length > 0) {
      const cur = queue.shift();
      for (const [dq, dr] of HEX_DIRS) {
        const nid = hexKey(cur.q + dq, cur.r + dr);
        const nh = hexMap[nid];
        if (nh && isLandTerrain(nh.terrain) && !islandMap[nid]) {
          islandMap[nid] = nextIsland;
          queue.push(nh);
        }
      }
    }
    nextIsland++;
  }
  for (const h of Object.values(hexMap)) {
    h.islandId = islandMap[h.id] || 0;
  }

  return { hexMap, vertices, edges };
}

/**
 * Calcula la longitud máxima de ruta comercial (carreteras + barcos) de un jugador.
 */
export function computeLongestRoute(state, playerId) {
  const { edges, vertices } = state.board;
  const playerEdges = new Set();
  for (const [eid, e] of Object.entries(edges)) {
    if (state.roads[eid]?.owner === playerId || state.ships[eid]?.owner === playerId) {
      playerEdges.add(eid);
    }
  }
  if (playerEdges.size === 0) return 0;

  // Vértice bloquea paso si hay un edificio o caballero enemigo
  const isBlockedVertex = (vid, fromEdge) => {
    const b = state.buildings[vid];
    if (b && b.owner !== playerId) return true;
    const k = state.knights?.[vid];
    if (k && k.owner !== playerId) return true;
    return false;
  };

  let best = 0;

  function dfs(vid, used, lastType) {
    if (used.size > best) best = used.size;
    const v = vertices[vid];
    if (!v) return;
    for (const eid of v.edgeIds) {
      if (!playerEdges.has(eid) || used.has(eid)) continue;
      const curType = state.roads[eid]?.owner === playerId ? 'road' : 'ship';
      // Para cambiar entre barco y carretera debe haber poblado/ciudad propio en vid
      if (lastType && curType !== lastType) {
        const b = state.buildings[vid];
        if (!b || b.owner !== playerId) continue;
      }
      const e = edges[eid];
      const nextV = e.v1 === vid ? e.v2 : e.v1;
      used.add(eid);
      if (isBlockedVertex(nextV, eid)) {
        if (used.size > best) best = used.size;
      } else {
        dfs(nextV, used, curType);
      }
      used.delete(eid);
    }
  }

  for (const eid of playerEdges) {
    const e = edges[eid];
    const t = state.roads[eid]?.owner === playerId ? 'road' : 'ship';
    dfs(e.v1, new Set([eid]), t);
    dfs(e.v2, new Set([eid]), t);
  }

  return best;
}

export function generateSpiralCoords(radius) {
  const out = [];
  for (let q = -radius; q <= radius; q++) {
    const r1 = Math.max(-radius, -q - radius);
    const r2 = Math.min(radius, -q + radius);
    for (let r = r1; r <= r2; r++) {
      out.push({ q, r });
    }
  }
  return out;
}
