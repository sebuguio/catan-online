import { TERRAIN_META, GOOD_META, HEX_SIZE, CK_TRACKS } from './constants.js';
import { hexCorner, isLandTerrain } from './hex.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function el(tag, attrs = {}, parent = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== null && v !== undefined) node.setAttribute(k, String(v));
  }
  if (parent) parent.appendChild(node);
  return node;
}

const PIPS = { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 8: 5, 9: 4, 10: 3, 11: 2, 12: 1 };

export function computeBoardBounds(board) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const h of Object.values(board.hexMap)) {
    minX = Math.min(minX, h.x - HEX_SIZE * 1.15);
    maxX = Math.max(maxX, h.x + HEX_SIZE * 1.15);
    minY = Math.min(minY, h.y - HEX_SIZE * 1.15);
    maxY = Math.max(maxY, h.y + HEX_SIZE * 1.15);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/**
 * Renderiza todo el tablero en el <svg>.
 * @param {SVGSVGElement} svg
 * @param {object} state
 * @param {object} uiCtx - { mode, validVertices, validEdges, validHexes, selectedEdge, selectedVertex, onVertexClick, onEdgeClick, onHexClick, viewTransform }
 */
export function renderBoard(svg, state, uiCtx) {
  svg.innerHTML = '';
  const bounds = computeBoardBounds(state.board);
  const isMobile = typeof window !== 'undefined' && window.innerWidth <= 780;
  const useHeavyFilters = !isMobile;

  // En móvil usamos colores sólidos y omitimos filtros SVG para evitar rasterización CPU
  const defs = el('defs', {}, svg);
  if (useHeavyFilters) {
    const filter = el('filter', { id: 'shadow', x: '-25%', y: '-25%', width: '150%', height: '150%' }, defs);
    el('feDropShadow', { dx: 0, dy: 2.4, stdDeviation: 2.6, 'flood-color': '#000', 'flood-opacity': 0.5 }, filter);

    const TERRAIN_GRADS = {
      forest:    ['#3d8c65', '#1d4f38'],
      hills:     ['#d06a45', '#8f3a1f'],
      pasture:   ['#9ed639', '#5a8f14'],
      fields:    ['#f7cb39', '#c2880e'],
      mountains: ['#899bb0', '#425163'],
      desert:    ['#e8cb92', '#b88f4c'],
      gold:      ['#ffe066', '#c27803'],
      ocean:     ['#24739e', '#0d3f5e'],
      fog:       ['#4b5c70', '#243040'],
    };
    for (const [key, [c1, c2]] of Object.entries(TERRAIN_GRADS)) {
      const grad = el('radialGradient', { id: `grad-${key}`, cx: '35%', cy: '30%', r: '80%' }, defs);
      el('stop', { offset: '0%', 'stop-color': c1 }, grad);
      el('stop', { offset: '100%', 'stop-color': c2 }, grad);
    }
  }

  const root = el('g', { id: 'board-root' }, svg);

  svg.setAttribute('viewBox', `${bounds.x} ${bounds.y} ${bounds.w} ${bounds.h}`);

  const playerMap = {};
  for (const p of state.players) playerMap[p.id] = p;

  const validHexSet = new Set(uiCtx.validHexes || []);
  const validEdgeSet = new Set(uiCtx.validEdges || []);
  const validVertexSet = new Set(uiCtx.validVertices || []);

  // 1. Hexágonos
  const hexLayer = el('g', { class: 'layer-hexes' }, root);
  for (const h of Object.values(state.board.hexMap)) {
    const t = TERRAIN_META[h.terrain] || TERRAIN_META.ocean;
    const pts = [];
    for (let i = 0; i < 6; i++) {
      const c = hexCorner(h.x, h.y, i, HEX_SIZE - 1);
      pts.push(`${c.x.toFixed(1)},${c.y.toFixed(1)}`);
    }
    const isClickable = validHexSet.has(h.id);
    const poly = el('polygon', {
      points: pts.join(' '),
      fill: useHeavyFilters ? `url(#grad-${h.terrain})` : t.fill,
      stroke: isClickable ? '#facc15' : (h.terrain === 'ocean' ? 'rgba(186,230,253,0.14)' : '#f5e1b8'),
      'stroke-width': isClickable ? 3.8 : (h.terrain === 'ocean' ? 0.9 : 2),
      'stroke-linejoin': 'round',
      class: `hex-poly${isClickable ? ' hex-clickable' : ''}`,
    }, hexLayer);

    // Bisel interior solo en escritorio (en móvil ahorra ~35% de nodos SVG)
    if (useHeavyFilters && isLandTerrain(h.terrain)) {
      const innerPts = [];
      for (let i = 0; i < 6; i++) {
        const c = hexCorner(h.x, h.y, i, HEX_SIZE - 4.2);
        innerPts.push(`${c.x.toFixed(1)},${c.y.toFixed(1)}`);
      }
      el('polygon', {
        points: innerPts.join(' '),
        fill: 'none',
        stroke: 'rgba(255,248,220,0.22)',
        'stroke-width': 1.2,
        'pointer-events': 'none',
      }, hexLayer);
    }

    if (isClickable) {
      poly.addEventListener('click', () => uiCtx.onHexClick?.(h.id));
    }

    // Decoración central (olas omitidas en móvil para reducir ~100 paths)
    if (h.terrain === 'ocean') {
      if (useHeavyFilters) {
        el('path', {
          d: `M${h.x - 12},${h.y - 2} Q${h.x - 6},${h.y - 7} ${h.x},${h.y - 2} T${h.x + 12},${h.y - 2}`,
          fill: 'none',
          stroke: 'rgba(224,242,254,0.16)',
          'stroke-width': 1.6,
          'stroke-linecap': 'round',
          'pointer-events': 'none',
        }, hexLayer);
        el('path', {
          d: `M${h.x - 9},${h.y + 8} Q${h.x - 4},${h.y + 4} ${h.x},${h.y + 8} T${h.x + 9},${h.y + 8}`,
          fill: 'none',
          stroke: 'rgba(224,242,254,0.11)',
          'stroke-width': 1.4,
          'stroke-linecap': 'round',
          'pointer-events': 'none',
        }, hexLayer);
      }
    } else {
      // En móvil usamos un glifo/símbolo geométrico ligero en vez de emojis bitmap pesados dentro del SVG
      if (isMobile) {
        const yOff = h.number ? -14 : 2;
        if (h.terrain === 'forest') {
          el('polygon', { points: `${h.x},${h.y + yOff - 10} ${h.x - 9},${h.y + yOff + 5} ${h.x + 9},${h.y + yOff + 5}`, fill: '#14532d', stroke: '#86efac', 'stroke-width': 1.2, 'pointer-events': 'none' }, hexLayer);
        } else if (h.terrain === 'mountains') {
          el('polygon', { points: `${h.x - 10},${h.y + yOff + 6} ${h.x - 2},${h.y + yOff - 9} ${h.x + 6},${h.y + yOff + 6}`, fill: '#334155', stroke: '#cbd5e1', 'stroke-width': 1.2, 'pointer-events': 'none' }, hexLayer);
        } else if (h.terrain === 'hills') {
          el('rect', { x: h.x - 9, y: h.y + yOff - 5, width: 18, height: 10, rx: 2, fill: '#7c2d12', stroke: '#fdba74', 'stroke-width': 1.2, 'pointer-events': 'none' }, hexLayer);
        } else if (h.terrain === 'gold') {
          el('polygon', { points: `${h.x},${h.y + yOff - 9} ${h.x + 9},${h.y + yOff} ${h.x},${h.y + yOff + 9} ${h.x - 9},${h.y + yOff}`, fill: '#fef08a', stroke: '#92400e', 'stroke-width': 1.2, 'pointer-events': 'none' }, hexLayer);
        } else if (h.terrain === 'fog') {
          el('text', { x: h.x, y: h.y + 6, 'text-anchor': 'middle', fill: '#e2e8f0', 'font-size': 18, 'font-weight': 800, 'pointer-events': 'none' }, hexLayer).textContent = '?';
        }
      } else {
        el('text', {
          x: h.x, y: h.number ? h.y - 13 : h.y + 7,
          'text-anchor': 'middle',
          'font-size': h.number ? 21 : 25,
          'pointer-events': 'none',
          filter: useHeavyFilters ? 'url(#shadow)' : null,
        }, hexLayer).textContent = t.icon;
      }
    }

    // Ficha numérica
    if (h.number) {
      const isHot = h.number === 6 || h.number === 8;
      const gTok = el('g', { 'pointer-events': 'none', filter: useHeavyFilters ? 'url(#shadow)' : null }, hexLayer);
      el('circle', { cx: h.x, cy: h.y + 10, r: 16, fill: '#f8f0dc', stroke: '#8c6d3f', 'stroke-width': 1.5 }, gTok);
      el('text', {
        x: h.x, y: h.y + 13,
        'text-anchor': 'middle',
        fill: isHot ? '#dc2626' : '#1e293b',
        'font-size': 14,
        'font-weight': 800,
      }, gTok).textContent = String(h.number);

      const dotCount = PIPS[h.number] || 0;
      const spacing = 4.2;
      const startX = h.x - ((dotCount - 1) * spacing) / 2;
      for (let d = 0; d < dotCount; d++) {
        el('circle', {
          cx: startX + d * spacing,
          cy: h.y + 20,
          r: 1.35,
          fill: isHot ? '#dc2626' : '#334155',
        }, gTok);
      }
    }

    // Ladrón o Pirata
    if (state.robberHex === h.id) {
      const gRob = el('g', { 'pointer-events': 'none', filter: useHeavyFilters ? 'url(#shadow)' : null }, hexLayer);
      el('circle', { cx: h.x + 18, cy: h.y - 16, r: 13, fill: '#111827', stroke: '#facc15', 'stroke-width': 2 }, gRob);
      el('text', { x: h.x + 18, y: h.y - 11, 'text-anchor': 'middle', 'font-size': 14 }, gRob).textContent = '🦹';
    }
    if (state.pirateHex === h.id) {
      const gPir = el('g', { 'pointer-events': 'none', filter: useHeavyFilters ? 'url(#shadow)' : null }, hexLayer);
      el('circle', { cx: h.x, cy: h.y, r: 14, fill: '#1f2937', stroke: '#ef4444', 'stroke-width': 2 }, gPir);
      el('text', { x: h.x, y: h.y + 5, 'text-anchor': 'middle', 'font-size': 15 }, gPir).textContent = '🏴‍☠️';
    }
  }

  // 2. Puertos
  const portLayer = el('g', { class: 'layer-ports', 'pointer-events': 'none' }, root);
  for (const [vid, portType] of Object.entries(state.ports || {})) {
    const v = state.board.vertices[vid];
    if (!v) continue;
    // Desplazar badge ligeramente hacia el mar adyacente
    const seaHexId = v.hexIds.find(hid => state.board.hexMap[hid]?.terrain === 'ocean');
    let px = v.x, py = v.y;
    if (seaHexId) {
      const sh = state.board.hexMap[seaHexId];
      px = v.x * 0.65 + sh.x * 0.35;
      py = v.y * 0.65 + sh.y * 0.35;
    }
    el('line', { x1: v.x, y1: v.y, x2: px, y2: py, stroke: '#fde68a', 'stroke-width': 1.8, 'stroke-dasharray': '3,2' }, portLayer);
    el('circle', { cx: px, cy: py, r: 11, fill: '#0f2940', stroke: '#fde68a', 'stroke-width': 1.5 }, portLayer);
    const label = portType === 'any' ? '3:1' : GOOD_META[portType]?.icon || '2:1';
    el('text', {
      x: px, y: py + 3.5,
      'text-anchor': 'middle',
      fill: '#fef08a',
      'font-size': portType === 'any' ? 8.5 : 11,
      'font-weight': 800,
    }, portLayer).textContent = label;
  }

  // 3. Aristas (Carreteras y Barcos)
  const edgeLayer = el('g', { class: 'layer-edges' }, root);
  for (const e of Object.values(state.board.edges)) {
    const road = state.roads[e.id];
    const ship = state.ships[e.id];
    if (road) {
      const p = playerMap[road.owner];
      el('line', {
        x1: e.x1, y1: e.y1, x2: e.x2, y2: e.y2,
        stroke: '#000', 'stroke-width': 10.5, 'stroke-linecap': 'round', opacity: 0.45,
      }, edgeLayer);
      el('line', {
        x1: e.x1, y1: e.y1, x2: e.x2, y2: e.y2,
        stroke: p?.colorHex || '#fff', 'stroke-width': 7.5, 'stroke-linecap': 'round',
      }, edgeLayer);
    } else if (ship) {
      const p = playerMap[ship.owner];
      const mx = (e.x1 + e.x2) / 2;
      const my = (e.y1 + e.y2) / 2;
      const isSelected = uiCtx.selectedEdge === e.id;
      const isClickable = validEdgeSet.has(e.id);
      const line = el('line', {
        x1: e.x1, y1: e.y1, x2: e.x2, y2: e.y2,
        stroke: isSelected ? '#facc15' : (p?.colorHex || '#fff'),
        'stroke-width': isSelected ? 7 : 5,
        'stroke-dasharray': '7,4',
        'stroke-linecap': 'round',
        class: isClickable ? 'edge-slot' : '',
      }, edgeLayer);
      const badge = el('circle', {
        cx: mx, cy: my, r: 8.5,
        fill: p?.colorHex || '#fff',
        stroke: isSelected ? '#facc15' : '#0f172a',
        'stroke-width': isSelected ? 2.5 : 1.5,
        style: isClickable ? 'cursor:pointer' : 'pointer-events:none',
      }, edgeLayer);
      el('text', {
        x: mx, y: my + 3.5, 'text-anchor': 'middle', 'font-size': 9.5, 'pointer-events': 'none',
      }, edgeLayer).textContent = '⛵';
      if (isClickable) {
        line.addEventListener('click', () => uiCtx.onEdgeClick?.(e.id));
        badge.addEventListener('click', () => uiCtx.onEdgeClick?.(e.id));
      }
    }

    // Slot clicable vacío (sin filter en <line> para que los bordes verticales nunca se recorten!)
    if (!road && !ship && validEdgeSet.has(e.id)) {
      el('line', {
        x1: e.x1, y1: e.y1, x2: e.x2, y2: e.y2,
        stroke: 'rgba(250, 204, 21, 0.45)', 'stroke-width': 15, 'stroke-linecap': 'round',
        class: 'edge-slot',
        'pointer-events': 'none',
      }, edgeLayer);
      el('line', {
        x1: e.x1, y1: e.y1, x2: e.x2, y2: e.y2,
        stroke: '#fde047', 'stroke-width': 7.5, 'stroke-linecap': 'round',
        class: 'edge-slot',
        'pointer-events': 'none',
      }, edgeLayer);
      const hit = el('line', {
        x1: e.x1, y1: e.y1, x2: e.x2, y2: e.y2,
        stroke: 'transparent', 'stroke-width': 26, 'stroke-linecap': 'round',
        style: 'cursor:pointer',
      }, edgeLayer);
      hit.addEventListener('click', () => uiCtx.onEdgeClick?.(e.id));
    }
  }

  // 4. Vértices (Poblados, Ciudades, Murallas, Metrópolis y Caballeros)
  const vertexLayer = el('g', { class: 'layer-vertices' }, root);
  for (const v of Object.values(state.board.vertices)) {
    const b = state.buildings[v.id];
    const k = state.knights[v.id];
    const isClickable = validVertexSet.has(v.id);

    if (b) {
      const p = playerMap[b.owner];
      const gB = el('g', { filter: useHeavyFilters ? 'url(#shadow)' : null, style: isClickable ? 'cursor:pointer' : '' }, vertexLayer);

      // Muralla (anillo cuadrado/octagonal extra)
      if (b.wall) {
        el('rect', {
          x: v.x - 14.5, y: v.y - 14.5, width: 29, height: 29, rx: 5,
          fill: 'none', stroke: '#f8fafc', 'stroke-width': 2.8, 'stroke-dasharray': '5,2',
        }, gB);
      }

      if (b.type === 'city') {
        const path = `M${v.x - 11},${v.y + 10} L${v.x - 11},${v.y - 2} L${v.x - 4},${v.y - 2} L${v.x - 4},${v.y - 11} L${v.x + 11},${v.y - 11} L${v.x + 11},${v.y + 10} Z`;
        el('path', {
          d: path,
          fill: p?.colorHex || '#fff',
          stroke: isClickable ? '#facc15' : '#0f172a',
          'stroke-width': isClickable ? 3 : 2,
        }, gB);
        if (b.metropolis) {
          const mColor = CK_TRACKS[b.metropolis]?.color || '#facc15';
          el('circle', { cx: v.x + 3, cy: v.y - 14, r: 6.5, fill: mColor, stroke: '#0f172a', 'stroke-width': 1.2 }, gB);
          el('text', { x: v.x + 3, y: v.y - 11, 'text-anchor': 'middle', 'font-size': 8 }, gB).textContent = '👑';
        }
      } else {
        const path = `M${v.x - 8.5},${v.y + 8} L${v.x - 8.5},${v.y - 1} L${v.x},${v.y - 9.5} L${v.x + 8.5},${v.y - 1} L${v.x + 8.5},${v.y + 8} Z`;
        el('path', {
          d: path,
          fill: p?.colorHex || '#fff',
          stroke: isClickable ? '#facc15' : '#0f172a',
          'stroke-width': isClickable ? 3 : 1.8,
        }, gB);
      }

      if (isClickable) {
        gB.addEventListener('click', () => uiCtx.onVertexClick?.(v.id));
      }
    } else if (k) {
      const p = playerMap[k.owner];
      const isSelected = uiCtx.selectedVertex === v.id;
      const gK = el('g', { filter: useHeavyFilters ? 'url(#shadow)' : null, style: isClickable ? 'cursor:pointer' : '' }, vertexLayer);
      el('circle', {
        cx: v.x, cy: v.y, r: 12,
        fill: p?.colorHex || '#fff',
        stroke: isSelected ? '#facc15' : (k.active ? '#fde047' : '#0f172a'),
        'stroke-width': (k.active || isSelected) ? 3.2 : 1.8,
      }, gK);
      el('text', {
        x: v.x, y: v.y + 4,
        'text-anchor': 'middle',
        fill: p?.color === 'white' ? '#0f172a' : '#fff',
        'font-size': 11,
        'font-weight': 900,
        'pointer-events': 'none',
      }, gK).textContent = `⚔${k.level}`;

      if (isClickable) {
        gK.addEventListener('click', () => uiCtx.onVertexClick?.(v.id));
      }
    } else if (isClickable) {
      el('circle', {
        cx: v.x, cy: v.y, r: 14,
        fill: 'rgba(250, 204, 21, 0.35)',
        'pointer-events': 'none',
      }, vertexLayer);
      el('circle', {
        cx: v.x, cy: v.y, r: 9.5,
        fill: '#facc15',
        stroke: '#1e293b',
        'stroke-width': 2,
        class: 'vertex-slot',
        'pointer-events': 'none',
      }, vertexLayer);
      // Área táctil invisible más grande para dedos en celular
      const hitV = el('circle', {
        cx: v.x, cy: v.y, r: 20,
        fill: 'transparent',
        style: 'cursor:pointer',
      }, vertexLayer);
      hitV.addEventListener('click', () => uiCtx.onVertexClick?.(v.id));
    }
  }
}
