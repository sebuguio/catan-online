import { generateSpiralCoords, hexKey } from './hex.js';

export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const PORT_TYPES = [
  'any', 'any', 'any', 'any',
  'wood', 'brick', 'sheep', 'wheat', 'ore',
];

function assignNumbers(hexes, pool) {
  const nums = shuffle(pool);
  let idx = 0;
  for (const h of hexes) {
    if (h.terrain === 'ocean' || h.terrain === 'desert' || h.terrain === 'fog') {
      h.number = null;
      continue;
    }
    h.number = nums[idx % nums.length];
    idx++;
  }
}

function assignPorts(board) {
  const coastalVertices = Object.values(board.vertices).filter(v => v.hasLand && v.hasSea);
  if (coastalVertices.length === 0) return {};
  // Espaciar puertos alrededor de la costa
  const chosen = [];
  const shuffled = shuffle(coastalVertices);
  const usedV = new Set();
  for (const v of shuffled) {
    if (chosen.length >= PORT_TYPES.length) break;
    if (usedV.has(v.id)) continue;
    if (v.neighborVertices.some(nv => usedV.has(nv))) continue;
    chosen.push(v.id);
    usedV.add(v.id);
  }
  const ports = {};
  const types = shuffle(PORT_TYPES);
  chosen.forEach((vid, i) => {
    ports[vid] = types[i % types.length];
  });
  return ports;
}

/**
 * Genera el mapa para el escenario elegido.
 */
export function generateScenarioHexes(scenarioId, seafarersEnabled) {
  if (!seafarersEnabled || scenarioId === 'classic') {
    return buildClassicMap();
  }
  switch (scenarioId) {
    case 'four_islands':
      return buildFourIslandsMap();
    case 'new_shores':
      return buildNewShoresMap();
    case 'fog_islands':
      return buildFogIslandsMap();
    case 'through_desert':
      return buildThroughDesertMap();
    case 'greater_catan':
      return buildGreaterCatanMap();
    default:
      return buildFourIslandsMap();
  }
}

function buildClassicMap() {
  const coords = generateSpiralCoords(3);
  const landTerrains = shuffle([
    'forest','forest','forest','forest',
    'hills','hills','hills',
    'pasture','pasture','pasture','pasture',
    'fields','fields','fields','fields',
    'mountains','mountains','mountains',
    'desert',
  ]);
  const numbers = [2,3,3,4,4,5,5,6,6,8,8,9,9,10,10,11,11,12];
  let li = 0;
  const hexes = coords.map(({ q, r }) => {
    const dist = Math.max(Math.abs(q), Math.abs(r), Math.abs(-q - r));
    if (dist === 3) return { q, r, terrain: 'ocean', number: null, hidden: false };
    const terrain = landTerrains[li++];
    return { q, r, terrain, number: null, hidden: false };
  });
  assignNumbers(hexes, numbers);
  return { hexes, islandBonus: 0, name: 'Isla Clásica' };
}

function buildFourIslandsMap() {
  const coords = generateSpiralCoords(3);
  const oceanSet = new Set([
    '0,0', '1,0', '-1,0', '0,1', '0,-1', '1,-1', '-1,1',
    // canales que separan las 4 islas
    '2,-1', '-2,1',
  ]);
  // Anillo exterior de agua en algunos bordes para estética náutica
  const outerRing = generateSpiralCoords(4).filter(c => Math.max(Math.abs(c.q), Math.abs(c.r), Math.abs(-c.q - c.r)) === 4);

  const landPool = shuffle([
    'forest','forest','forest','forest',
    'hills','hills','hills',
    'pasture','pasture','pasture','pasture',
    'fields','fields','fields','fields',
    'mountains','mountains','mountains',
    'gold','gold',
  ]);
  const numbers = [2,3,3,4,4,5,5,6,6,8,8,9,9,10,10,11,11,12,5,9];

  // Islas definidas explícitamente para que sean 4 islas claras y divertidas
  const island1 = new Set(['-2,-1', '-3,0', '-2,0', '-3,1']);
  const island2 = new Set(['1,-3', '2,-3', '1,-2', '2,-2']);
  const island3 = new Set(['-1,2', '-1,3', '0,2', '0,3']);
  const island4 = new Set(['2,0', '3,0', '2,1', '3,-1', '1,2', '3,-2']);

  let li = 0;
  const hexes = [];
  for (const { q, r } of coords) {
    const k = hexKey(q, r);
    if (island1.has(k) || island2.has(k) || island3.has(k) || island4.has(k)) {
      hexes.push({ q, r, terrain: landPool[li++ % landPool.length], number: null, hidden: false });
    } else if (oceanSet.has(k) || Math.max(Math.abs(q), Math.abs(r), Math.abs(-q - r)) <= 3) {
      hexes.push({ q, r, terrain: 'ocean', number: null, hidden: false });
    }
  }
  for (const { q, r } of outerRing) {
    hexes.push({ q, r, terrain: 'ocean', number: null, hidden: false });
  }
  assignNumbers(hexes, numbers);
  return { hexes, islandBonus: 2, name: 'Las Cuatro Islas' };
}

function buildNewShoresMap() {
  const coords = generateSpiralCoords(4);
  const mainIsland = new Set([
    '-2,0','-1,0','0,0','1,0',
    '-2,1','-1,1','0,1','1,1',
    '-1,-1','0,-1','1,-1',
    '-1,2','0,2',
  ]);
  const goldIslands = new Set([
    '3,-3', '3,-2',
    '-3,2', '-3,3',
    '2,2', '3,1',
    '-2,-2', '-1,-3',
  ]);
  const landPool = shuffle([
    'forest','forest','forest',
    'hills','hills','hills',
    'pasture','pasture','pasture',
    'fields','fields','fields',
    'mountains','mountains',
    'desert',
  ]);
  const outerPool = shuffle(['gold','gold','gold','mountains','hills','forest','pasture','fields']);
  let li = 0;
  let oi = 0;
  const hexes = coords.map(({ q, r }) => {
    const k = hexKey(q, r);
    if (mainIsland.has(k)) {
      return { q, r, terrain: landPool[li++ % landPool.length], number: null, hidden: false };
    }
    if (goldIslands.has(k)) {
      return { q, r, terrain: outerPool[oi++ % outerPool.length], number: null, hidden: false };
    }
    return { q, r, terrain: 'ocean', number: null, hidden: false };
  });
  assignNumbers(hexes, [2,3,3,4,4,5,5,6,6,8,8,9,9,10,10,11,11,12,4,6,8,10]);
  return { hexes, islandBonus: 2, name: 'Hacia Nuevas Orillas' };
}

function buildFogIslandsMap() {
  const coords = generateSpiralCoords(4);
  const mainNorth = new Set(['-2,-1','-1,-1','0,-1','1,-1','-1,-2','0,-2','1,-2']);
  const mainSouth = new Set(['-1,2','0,2','1,2','-2,3','-1,3','0,3','1,1']);
  const fogBelt = new Set(['-3,1','-2,1','-1,1','0,1','2,0','3,-1','-2,0','1,0','2,-1']);
  const landPool = shuffle([
    'forest','forest','forest','hills','hills','hills',
    'pasture','pasture','pasture','fields','fields','fields',
    'mountains','mountains',
  ]);
  const fogPool = shuffle([
    'gold','gold','gold','mountains','forest','pasture','fields','hills','ocean',
  ]);
  const fogNums = shuffle([3,4,5,6,8,9,10,11,5]);

  let li = 0;
  let fi = 0;
  const hexes = coords.map(({ q, r }) => {
    const k = hexKey(q, r);
    if (mainNorth.has(k) || mainSouth.has(k)) {
      return { q, r, terrain: landPool[li++ % landPool.length], number: null, hidden: false };
    }
    if (fogBelt.has(k)) {
      const realTerrain = fogPool[fi % fogPool.length];
      const realNumber = realTerrain === 'ocean' ? null : fogNums[fi % fogNums.length];
      fi++;
      return {
        q, r,
        terrain: 'fog',
        hidden: true,
        realTerrain,
        realNumber,
        number: null,
      };
    }
    return { q, r, terrain: 'ocean', number: null, hidden: false };
  });
  assignNumbers(hexes, [2,3,4,5,6,6,8,8,9,10,11,12,4,9]);
  return { hexes, islandBonus: 1, name: 'Islas de la Niebla' };
}

function buildThroughDesertMap() {
  const coords = generateSpiralCoords(3);
  const desertLine = new Set(['-2,1','-1,0','0,0','1,0','2,-1']);
  const landPool = shuffle([
    'forest','forest','forest','hills','hills','hills',
    'pasture','pasture','pasture','fields','fields','fields',
    'mountains','mountains','gold',
  ]);
  const outerRing = generateSpiralCoords(4).filter(c => Math.max(Math.abs(c.q), Math.abs(c.r), Math.abs(-c.q - c.r)) === 4);
  let li = 0;
  const hexes = [];
  for (const { q, r } of coords) {
    const k = hexKey(q, r);
    if (desertLine.has(k)) {
      hexes.push({ q, r, terrain: 'desert', number: null, hidden: false });
    } else if (Math.max(Math.abs(q), Math.abs(r), Math.abs(-q - r)) === 3 && (q + r) % 2 === 0) {
      hexes.push({ q, r, terrain: 'ocean', number: null, hidden: false });
    } else {
      hexes.push({ q, r, terrain: landPool[li++ % landPool.length], number: null, hidden: false });
    }
  }
  for (const { q, r } of outerRing) {
    hexes.push({ q, r, terrain: 'ocean', number: null, hidden: false });
  }
  assignNumbers(hexes, [2,3,3,4,4,5,5,6,6,8,8,9,9,10,10,11,11,12]);
  return { hexes, islandBonus: 2, name: 'A Través del Desierto' };
}

function buildGreaterCatanMap() {
  // Gran Catán: Isla principal grande (estilo clásico extendido) + islas exteriores con oro y recursos ricos
  const coords = generateSpiralCoords(4);
  const mainIsland = new Set([
    // Núcleo clásico (radio 2 completo = 19 hexes)
    '0,0',
    '1,0', '1,-1', '0,-1', '-1,0', '-1,1', '0,1',
    '2,0', '2,-1', '2,-2', '1,-2', '0,-2', '-1,-1',
    '-2,0', '-2,1', '-2,2', '-1,2', '0,2', '1,1',
  ]);
  const outerEast = new Set(['4,-2', '4,-1', '3,0', '3,1']);
  const outerWest = new Set(['-4,2', '-4,1', '-3,0', '-3,-1']);
  const outerNorth = new Set(['1,-4', '2,-4', '0,-4']);
  const outerSouth = new Set(['-1,4', '-2,4', '0,4']);

  const mainPool = shuffle([
    'forest','forest','forest','forest',
    'hills','hills','hills',
    'pasture','pasture','pasture','pasture',
    'fields','fields','fields','fields',
    'mountains','mountains','mountains',
    'desert',
  ]);
  const outerPool = shuffle([
    'gold','gold','gold','gold',
    'mountains','mountains',
    'forest','forest',
    'pasture','pasture',
    'fields','fields',
    'hills','hills',
  ]);

  let mi = 0;
  let oi = 0;
  const hexes = coords.map(({ q, r }) => {
    const k = hexKey(q, r);
    if (mainIsland.has(k)) {
      return { q, r, terrain: mainPool[mi++ % mainPool.length], number: null, hidden: false };
    }
    if (outerEast.has(k) || outerWest.has(k) || outerNorth.has(k) || outerSouth.has(k)) {
      return { q, r, terrain: outerPool[oi++ % outerPool.length], number: null, hidden: false };
    }
    return { q, r, terrain: 'ocean', number: null, hidden: false };
  });

  assignNumbers(hexes, [
    2,3,3,4,4,5,5,6,6,8,8,9,9,10,10,11,11,12,
    3,4,5,6,8,9,10,11,4,5,9,10,6,8,
  ]);
  return { hexes, islandBonus: 2, name: 'Gran Catán' };
}

export function attachPorts(board) {
  return assignPorts(board);
}
