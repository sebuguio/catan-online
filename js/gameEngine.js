import {
  RESOURCES, COMMODITIES, ALL_GOODS, GOOD_META, TERRAIN_META,
  COSTS, EVENT_DIE_FACES, BASE_DEV_DECK_SPEC, CK_PROGRESS_DECK_SPEC, CK_TRACKS,
} from './constants.js';
import { buildBoardGraph, computeLongestRoute, isLandTerrain } from './hex.js';
import { generateScenarioHexes, attachPorts, shuffle } from './scenarios.js';

function emptyHand() {
  return { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0, paper: 0, cloth: 0, coin: 0 };
}

export function totalCards(hand) {
  return ALL_GOODS.reduce((s, g) => s + (hand[g] || 0), 0);
}

export function canAfford(hand, cost) {
  return Object.entries(cost).every(([k, v]) => (hand[k] || 0) >= v);
}

export function payCost(hand, cost) {
  for (const [k, v] of Object.entries(cost)) {
    hand[k] = Math.max(0, (hand[k] || 0) - v);
  }
}

function buildBaseDevDeck() {
  const deck = [];
  for (const spec of BASE_DEV_DECK_SPEC) {
    for (let i = 0; i < spec.count; i++) {
      deck.push({ id: `${spec.type}_${i}`, deck: 'base', type: spec.type, name: spec.name, desc: spec.desc });
    }
  }
  return shuffle(deck);
}

function buildProgressDecks() {
  const decks = { trade: [], politics: [], science: [] };
  for (const track of ['trade', 'politics', 'science']) {
    for (const spec of CK_PROGRESS_DECK_SPEC[track]) {
      for (let i = 0; i < spec.count; i++) {
        decks[track].push({
          id: `${spec.id}_${i}`,
          deck: track,
          type: spec.id,
          name: spec.name,
          desc: spec.desc,
          vp: spec.vp || 0,
          auto: !!spec.auto,
        });
      }
    }
    decks[track] = shuffle(decks[track]);
  }
  return decks;
}

export function createGameState(config, lobbyPlayers) {
  const seafarers = !!config.seafarers;
  const ck = !!config.ck;
  const scenario = generateScenarioHexes(config.scenario, seafarers);
  const board = buildBoardGraph(scenario.hexes);
  const ports = attachPorts(board);

  // Colocar ladrón en un desierto o primer hexágono terrestre sin oro
  const desertHex = Object.values(board.hexMap).find(h => h.terrain === 'desert')
    || Object.values(board.hexMap).find(h => isLandTerrain(h.terrain) && h.terrain !== 'gold' && h.terrain !== 'fog');
  const seaHex = Object.values(board.hexMap).find(h => h.terrain === 'ocean');

  const shuffledLobby = shuffle(lobbyPlayers);
  const players = shuffledLobby.map((lp, idx) => ({
    id: lp.id,
    name: lp.name,
    color: lp.color,
    colorHex: lp.colorHex,
    isBot: !!lp.isBot,
    index: idx,
    hand: emptyHand(),
    devCards: [],      // Base dev cards OR C&K progress cards
    playedKnights: 0,  // Base largest army
    defenderVPs: 0,    // C&K Defender of Catan
    bonusIslandVPs: 0, // Seafarers new island VPs
    homeIslands: [],
    discoveredIslands: [],
    roadsLeft: 15,
    shipsLeft: seafarers ? 15 : 0,
    settlementsLeft: 5,
    citiesLeft: 4,
    wallsLeft: ck ? 3 : 0,
    tracks: { trade: 0, politics: 0, science: 0 },
    metropolis: { trade: false, politics: false, science: false },
    freeRoads: 0,
    craneDiscount: false,
    shipMovedThisTurn: false,
    longestRouteLen: 0,
  }));

  const state = {
    config: {
      seafarers,
      ck,
      scenario: config.scenario,
      scenarioName: scenario.name,
      targetVP: Math.max(8, Math.min(20, Number(config.targetVP) || 14)),
      friendlyRobber: !!config.friendlyRobber,
      islandBonus: scenario.islandBonus || 0,
    },
    board,
    ports,
    players,
    buildings: {}, // vertexId -> { owner, type: 'settlement'|'city', wall: bool, metropolis: 'trade'|'politics'|'science'|null }
    roads: {},     // edgeId -> { owner }
    ships: {},     // edgeId -> { owner, builtTurn }
    knights: {},   // vertexId -> { owner, level: 1|2|3, active: bool, actedTurn: number, id }
    robberHex: desertHex ? desertHex.id : null,
    pirateHex: seafarers && seaHex ? seaHex.id : null,
    metropolisOwner: { trade: null, politics: null, science: null },
    longestRouteOwner: null,
    longestRouteLen: 0,
    largestArmyOwner: null,
    largestArmyLen: 0,
    barbarians: 0,
    turnNumber: 1,
    activePlayerIndex: 0,
    setupOrder: buildSetupOrder(players.length),
    setupStep: 0,
    phase: 'setup_settlement', // setup_settlement | setup_road | roll | main | game_over
    hasRolled: false,
    dice: { white: null, red: null, event: null },
    pending: null, // { type: 'robber'|'gold'|'discard'|'steal', ... }
    tradeOffer: null,
    devDeck: ck ? [] : buildBaseDevDeck(),
    progressDecks: ck ? buildProgressDecks() : { trade: [], politics: [], science: [] },
    log: [],
    winnerId: null,
    nextKnightSeq: 1,
  };

  addLog(state, `¡Comienza la partida en "${scenario.name}"! Objetivo: ${state.config.targetVP} PV.`, 'important');
  if (seafarers && ck) {
    addLog(state, 'Expansiones activas: ⚓ Navegantes + ⚔️ Ciudades y Caballeros.', 'important');
  } else if (seafarers) {
    addLog(state, 'Expansión activa: ⚓ Navegantes.', 'important');
  } else if (ck) {
    addLog(state, 'Expansión activa: ⚔️ Ciudades y Caballeros.', 'important');
  }
  addLog(state, `🎲 Orden aleatorio de turnos: ${players.map((p, i) => `${i + 1}. ${p.name}`).join(' → ')}.`, 'important');
  addLog(state, `Fase inicial: ${players[0].name} coloca su primer poblado.`);

  return state;
}

function buildSetupOrder(n) {
  const forward = Array.from({ length: n }, (_, i) => i);
  const backward = [...forward].reverse();
  return [...forward, ...backward];
}

export function addLog(state, text, kind = 'normal') {
  state.log.push({ id: Date.now() + Math.random(), text, kind, turn: state.turnNumber });
  if (state.log.length > 140) state.log.shift();
}

export function getPlayer(state, id) {
  return state.players.find(p => p.id === id);
}

export function getActivePlayer(state) {
  return state.players[state.activePlayerIndex];
}

export function getHandLimit(state, player) {
  let limit = 7;
  if (state.config.ck) {
    for (const b of Object.values(state.buildings)) {
      if (b.owner === player.id && b.type === 'city' && b.wall) limit += 2;
    }
  }
  return limit;
}

export function getPlayerVPs(state, player, includeSecret = true) {
  let vp = 0;
  for (const b of Object.values(state.buildings)) {
    if (b.owner !== player.id) continue;
    vp += b.type === 'city' ? 2 : 1;
    if (b.metropolis) vp += 2;
  }
  if (state.longestRouteOwner === player.id) vp += 2;
  if (!state.config.ck && state.largestArmyOwner === player.id) vp += 2;
  vp += player.defenderVPs || 0;
  vp += player.bonusIslandVPs || 0;
  if (includeSecret) {
    for (const c of player.devCards) {
      if (c.type === 'vp_card' || c.vp) vp += c.vp || 1;
    }
  }
  return vp;
}

export function getTotalCitiesCount(state) {
  return Object.values(state.buildings).filter(b => b.type === 'city').length;
}

export function getActiveKnightStrength(state) {
  return Object.values(state.knights)
    .filter(k => k.active)
    .reduce((sum, k) => sum + k.level, 0);
}

export function getPlayerActiveKnightStrength(state, playerId) {
  return Object.values(state.knights)
    .filter(k => k.owner === playerId && k.active)
    .reduce((sum, k) => sum + k.level, 0);
}

export function getPlayerTradeRate(state, player, good) {
  // Mercado (Comercio Nv.3) permite cambiar mercancías 2:1
  if (state.config.ck && COMMODITIES.includes(good) && player.tracks.trade >= 3) {
    return 2;
  }
  let best = 4;
  for (const [vid, portType] of Object.entries(state.ports)) {
    if (state.buildings[vid]?.owner !== player.id) continue;
    if (portType === good) return 2;
    if (portType === 'any') best = Math.min(best, 3);
  }
  return best;
}

function updateLongestRoute(state) {
  let maxLen = 4; // mínimo 5 para ganar la carta
  let candidate = null;
  const currentOwner = state.longestRouteOwner;

  for (const p of state.players) {
    const len = computeLongestRoute(state, p.id);
    p.longestRouteLen = len;
    if (len >= 5 && len > maxLen) {
      maxLen = len;
      candidate = p.id;
    } else if (len >= 5 && len === maxLen && p.id === currentOwner) {
      candidate = p.id;
    }
  }

  // Empate conserva dueño actual
  if (candidate && candidate !== currentOwner) {
    const prevLen = currentOwner ? (getPlayer(state, currentOwner)?.longestRouteLen || 0) : 0;
    if (!currentOwner || maxLen > prevLen) {
      state.longestRouteOwner = candidate;
      state.longestRouteLen = maxLen;
      addLog(state, `🛤️ ${getPlayer(state, candidate).name} obtiene la Ruta Comercial más larga (${maxLen}).`, 'important');
    }
  } else if (!candidate && currentOwner) {
    const ownerLen = getPlayer(state, currentOwner)?.longestRouteLen || 0;
    if (ownerLen < 5) {
      state.longestRouteOwner = null;
      state.longestRouteLen = 0;
    }
  }
}

function updateLargestArmy(state) {
  if (state.config.ck) return;
  let best = state.largestArmyLen >= 3 ? state.largestArmyLen : 2;
  let owner = state.largestArmyOwner;
  for (const p of state.players) {
    if (p.playedKnights > best) {
      best = p.playedKnights;
      owner = p.id;
    }
  }
  if (owner !== state.largestArmyOwner) {
    state.largestArmyOwner = owner;
    state.largestArmyLen = best;
    addLog(state, `⚔️ ${getPlayer(state, owner).name} obtiene el Mayor Ejército (${best}).`, 'important');
  }
}

function checkWinner(state) {
  if (state.phase === 'game_over') return true;
  for (const p of state.players) {
    if (getPlayerVPs(state, p, true) >= state.config.targetVP) {
      state.phase = 'game_over';
      state.winnerId = p.id;
      addLog(state, `👑 ¡${p.name} GANA LA PARTIDA con ${getPlayerVPs(state, p, true)} puntos de victoria!`, 'important');
      return true;
    }
  }
  return false;
}

// ==================== VALIDACIONES DE COLOCACIÓN ====================

export function isVertexConnectedToPlayer(state, playerId, vid) {
  const v = state.board.vertices[vid];
  if (!v) return false;
  return v.edgeIds.some(eid => state.roads[eid]?.owner === playerId || state.ships[eid]?.owner === playerId);
}

export function getValidSettlementVertices(state, playerId, isSetup = false) {
  const valid = [];
  for (const v of Object.values(state.board.vertices)) {
    if (!v.hasLand) continue;
    if (state.buildings[v.id]) continue;
    if (state.knights[v.id] && state.knights[v.id].owner !== playerId) continue;
    // Regla de distancia
    if (v.neighborVertices.some(nvid => state.buildings[nvid])) continue;
    if (!isSetup && !isVertexConnectedToPlayer(state, playerId, v.id)) continue;
    valid.push(v.id);
  }
  return valid;
}

export function getValidRoadEdges(state, playerId, mustTouchVertex = null) {
  const valid = [];
  for (const e of Object.values(state.board.edges)) {
    if (!e.canRoad) continue;
    if (state.roads[e.id] || state.ships[e.id]) continue;
    if (mustTouchVertex && e.v1 !== mustTouchVertex && e.v2 !== mustTouchVertex) continue;
    const connected =
      state.buildings[e.v1]?.owner === playerId ||
      state.buildings[e.v2]?.owner === playerId ||
      e.v1 === mustTouchVertex || e.v2 === mustTouchVertex ||
      isEdgeConnectedBy(state, playerId, e, 'road');
    if (connected) valid.push(e.id);
  }
  return valid;
}

export function getValidShipEdges(state, playerId, mustTouchVertex = null) {
  if (!state.config.seafarers) return [];
  const valid = [];
  const pirate = state.pirateHex;
  for (const e of Object.values(state.board.edges)) {
    if (!e.canShip) continue;
    if (state.roads[e.id] || state.ships[e.id]) continue;
    if (pirate && e.hexIds.includes(pirate)) continue; // pirata bloquea construcción de barcos
    if (mustTouchVertex && e.v1 !== mustTouchVertex && e.v2 !== mustTouchVertex) continue;
    const connected =
      state.buildings[e.v1]?.owner === playerId ||
      state.buildings[e.v2]?.owner === playerId ||
      e.v1 === mustTouchVertex || e.v2 === mustTouchVertex ||
      isEdgeConnectedBy(state, playerId, e, 'ship');
    if (connected) valid.push(e.id);
  }
  return valid;
}

function isEdgeConnectedBy(state, playerId, edge, kind) {
  const map = kind === 'road' ? state.roads : state.ships;
  for (const vid of [edge.v1, edge.v2]) {
    const b = state.buildings[vid];
    if (b && b.owner !== playerId) continue;
    const k = state.knights[vid];
    if (k && k.owner !== playerId) continue;
    const v = state.board.vertices[vid];
    if (v.edgeIds.some(eid => eid !== edge.id && map[eid]?.owner === playerId)) {
      return true;
    }
  }
  return false;
}

export function getMovableShipEdges(state, playerId) {
  if (!state.config.seafarers) return [];
  const pirate = state.pirateHex;
  const movable = [];
  for (const [eid, ship] of Object.entries(state.ships)) {
    if (ship.owner !== playerId) continue;
    if (ship.builtTurn === state.turnNumber) continue;
    const e = state.board.edges[eid];
    if (pirate && e.hexIds.includes(pirate)) continue;
    // Un barco es "abierto" si al menos un extremo no tiene edificio propio ni otro barco propio
    const isEndOpen = (vid) => {
      if (state.buildings[vid]?.owner === playerId) return false;
      const v = state.board.vertices[vid];
      return !v.edgeIds.some(oe => oe !== eid && state.ships[oe]?.owner === playerId);
    };
    if (isEndOpen(e.v1) || isEndOpen(e.v2)) {
      movable.push(eid);
    }
  }
  return movable;
}

export function getValidCityVertices(state, playerId) {
  return Object.entries(state.buildings)
    .filter(([, b]) => b.owner === playerId && b.type === 'settlement')
    .map(([vid]) => vid);
}

export function getValidWallVertices(state, playerId) {
  return Object.entries(state.buildings)
    .filter(([, b]) => b.owner === playerId && b.type === 'city' && !b.wall)
    .map(([vid]) => vid);
}

export function getValidKnightRecruitVertices(state, playerId) {
  const valid = [];
  for (const v of Object.values(state.board.vertices)) {
    if (!v.hasLand) continue;
    if (state.buildings[v.id] || state.knights[v.id]) continue;
    const touchesRoad = v.edgeIds.some(eid => state.roads[eid]?.owner === playerId);
    const touchesOwnBuilding = v.edgeIds.some(eid => {
      const e = state.board.edges[eid];
      const ov = e.v1 === v.id ? e.v2 : e.v1;
      return state.buildings[ov]?.owner === playerId;
    });
    if (touchesRoad || touchesOwnBuilding) valid.push(v.id);
  }
  return valid;
}

export function getReachableKnightVertices(state, fromVid) {
  const knight = state.knights[fromVid];
  if (!knight) return [];
  const pid = knight.owner;
  const visited = new Set([fromVid]);
  const queue = [fromVid];
  const targets = [];

  while (queue.length > 0) {
    const cur = queue.shift();
    const v = state.board.vertices[cur];
    for (const eid of v.edgeIds) {
      if (state.roads[eid]?.owner !== pid) continue;
      const e = state.board.edges[eid];
      const next = e.v1 === cur ? e.v2 : e.v1;
      if (visited.has(next)) continue;
      visited.add(next);
      const b = state.buildings[next];
      if (b && b.owner !== pid) continue;
      const otherK = state.knights[next];
      if (!otherK && !b) {
        targets.push(next);
        queue.push(next);
      } else if (otherK && otherK.owner !== pid && otherK.level < knight.level) {
        targets.push(next); // puede desplazar
      } else if (!b || b.owner === pid) {
        queue.push(next);
      }
    }
  }
  return targets;
}

// ==================== NIEBLA DE GUERRA ====================

function revealFogAroundVertex(state, vid, player) {
  if (!state.config.seafarers) return;
  const v = state.board.vertices[vid];
  if (!v) return;
  for (const hid of v.hexIds) {
    const h = state.board.hexMap[hid];
    if (h && h.hidden) {
      h.hidden = false;
      h.terrain = h.realTerrain || 'ocean';
      h.number = h.realNumber || null;
      const t = TERRAIN_META[h.terrain];
      addLog(state, `🌫️ ${player.name} descubre: ${t?.name || h.terrain}${h.number ? ` (${h.number})` : ''}!`, 'important');
      if (t?.resource && t.resource !== 'gold') {
        player.hand[t.resource] = (player.hand[t.resource] || 0) + 1;
      } else if (t?.resource === 'gold') {
        player.hand.wheat += 1;
      }
    }
  }
}

function revealFogAroundEdge(state, eid, player) {
  const e = state.board.edges[eid];
  if (!e) return;
  revealFogAroundVertex(state, e.v1, player);
  revealFogAroundVertex(state, e.v2, player);
}

// ==================== BÁRBAROS ====================

function resolveBarbarianAttack(state) {
  const cities = getTotalCitiesCount(state);
  const strength = getActiveKnightStrength(state);
  addLog(state, `🏴‍☠️ ¡ATAQUE BÁRBARO! Fuerza Bárbara: ${cities} vs. Caballeros Activos: ${strength}.`, 'danger');

  if (strength >= cities && cities > 0) {
    // Ganan los caballeros
    let maxS = 0;
    for (const p of state.players) {
      const ps = getPlayerActiveKnightStrength(state, p.id);
      if (ps > maxS) maxS = ps;
    }
    const winners = state.players.filter(p => getPlayerActiveKnightStrength(state, p.id) === maxS && maxS > 0);
    if (winners.length === 1) {
      winners[0].defenderVPs += 1;
      addLog(state, `🏆 ¡${winners[0].name} es el Defensor de Catán (+1 PV)!`, 'important');
    } else if (winners.length > 1) {
      for (const w of winners) {
        drawProgressCard(state, w, ['trade', 'politics', 'science'][Math.floor(Math.random() * 3)]);
      }
      addLog(state, `🛡️ Empate en la defensa: ${winners.map(w => w.name).join(', ')} reciben 1 Carta de Progreso.`, 'important');
    }
  } else if (cities > 0) {
    // Ganan los bárbaros: jugadores con ciudad vulnerable y menor fuerza pierden 1 ciudad
    const vulnerable = state.players.filter(p =>
      Object.values(state.buildings).some(b => b.owner === p.id && b.type === 'city' && !b.metropolis)
    );
    if (vulnerable.length > 0) {
      let minS = Infinity;
      for (const p of vulnerable) {
        minS = Math.min(minS, getPlayerActiveKnightStrength(state, p.id));
      }
      const losers = vulnerable.filter(p => getPlayerActiveKnightStrength(state, p.id) === minS);
      for (const l of losers) {
        const entry = Object.entries(state.buildings).find(([, b]) => b.owner === l.id && b.type === 'city' && !b.metropolis);
        if (entry) {
          entry[1].type = 'settlement';
          entry[1].wall = false;
          l.citiesLeft += 1;
          l.settlementsLeft = Math.max(0, l.settlementsLeft - 1);
          addLog(state, `🔥 ¡Los bárbaros saquean una ciudad de ${l.name} (degradada a poblado)!`, 'danger');
        }
      }
    }
  }

  // Todos los caballeros se desactivan tras el ataque
  for (const k of Object.values(state.knights)) {
    k.active = false;
  }
  state.barbarians = 0;
}

function drawProgressCard(state, player, track) {
  const deck = state.progressDecks[track];
  if (!deck || deck.length === 0) return null;
  const card = deck.pop();
  player.devCards.push(card);
  addLog(state, `📜 ${player.name} recibe una carta de ${CK_TRACKS[track].name}.`, 'important');
  if (card.auto) {
    addLog(state, `✨ ${player.name} revela ${card.name}!`, 'important');
    checkWinner(state);
  }
  return card;
}

// ==================== APLICAR ACCIONES ====================

export function applyAction(state, playerId, action) {
  if (state.phase === 'game_over') return { ok: false, error: 'La partida ya terminó.' };
  const player = getPlayer(state, playerId);
  if (!player) return { ok: false, error: 'Jugador no encontrado.' };

  // Permitir descartar fuera de turno si está en pendingDiscard
  if (action.type === 'discard') {
    return handleDiscard(state, player, action.cards);
  }

  // Permitir responder a oferta de comercio
  if (action.type === 'respond_trade') {
    return handleRespondTrade(state, player, action.accept);
  }

  const active = getActivePlayer(state);
  if (active.id !== playerId) {
    return { ok: false, error: 'No es tu turno.' };
  }

  switch (action.type) {
    case 'place_settlement': return handlePlaceSettlement(state, player, action.vertexId);
    case 'place_edge':       return handlePlaceEdge(state, player, action.edgeId, action.kind);
    case 'roll_dice':        return handleRollDice(state, player);
    case 'move_robber':      return handleMoveRobber(state, player, action.hexId, action.targetType, action.stealFrom);
    case 'choose_gold':      return handleChooseGold(state, player, action.resource);
    case 'build_road':       return handleBuildRoad(state, player, action.edgeId);
    case 'build_ship':       return handleBuildShip(state, player, action.edgeId);
    case 'move_ship':        return handleMoveShip(state, player, action.fromEdgeId, action.toEdgeId);
    case 'build_settlement': return handleBuildSettlement(state, player, action.vertexId);
    case 'build_city':       return handleBuildCity(state, player, action.vertexId);
    case 'build_wall':       return handleBuildWall(state, player, action.vertexId);
    case 'buy_dev':          return handleBuyDev(state, player);
    case 'play_card':        return handlePlayCard(state, player, action.cardId, action.params || {});
    case 'recruit_knight':   return handleRecruitKnight(state, player, action.vertexId);
    case 'activate_knight':  return handleActivateKnight(state, player, action.vertexId);
    case 'promote_knight':   return handlePromoteKnight(state, player, action.vertexId);
    case 'move_knight':      return handleMoveKnight(state, player, action.fromVertexId, action.toVertexId);
    case 'chase_robber':     return handleChaseRobber(state, player, action.vertexId, action.targetHexId, action.targetType);
    case 'upgrade_track':    return handleUpgradeTrack(state, player, action.track);
    case 'bank_trade':       return handleBankTrade(state, player, action.give, action.receive);
    case 'offer_trade':      return handleOfferTrade(state, player, action.give, action.want, action.toPlayerId);
    case 'cancel_trade':     state.tradeOffer = null; return { ok: true };
    case 'end_turn':         return handleEndTurn(state, player);
    default:
      return { ok: false, error: `Acción desconocida: ${action.type}` };
  }
}

function handlePlaceSettlement(state, player, vid) {
  if (state.phase !== 'setup_settlement') return { ok: false, error: 'No estás en fase de colocación inicial.' };
  const valid = getValidSettlementVertices(state, player.id, true);
  if (!valid.includes(vid)) return { ok: false, error: 'Vértice inválido para poblado.' };

  const isSecondRound = state.setupStep >= state.players.length;
  const isCity = state.config.ck && isSecondRound;

  state.buildings[vid] = {
    owner: player.id,
    type: isCity ? 'city' : 'settlement',
    wall: false,
    metropolis: null,
  };
  if (isCity) player.citiesLeft--;
  else player.settlementsLeft--;

  // Registrar islas iniciales
  for (const hid of state.board.vertices[vid].hexIds) {
    const isl = state.board.hexMap[hid]?.islandId;
    if (isl && !player.homeIslands.includes(isl)) player.homeIslands.push(isl);
  }

  // En segunda ronda se entregan los recursos iniciales
  if (isSecondRound) {
    for (const hid of state.board.vertices[vid].hexIds) {
      const h = state.board.hexMap[hid];
      if (!h || h.hidden) continue;
      const t = TERRAIN_META[h.terrain];
      if (t?.resource && t.resource !== 'gold') {
        player.hand[t.resource] += 1;
      } else if (t?.resource === 'gold') {
        player.hand.wheat += 1;
      }
    }
  }

  revealFogAroundVertex(state, vid, player);
  state.lastSetupVertex = vid;
  state.phase = 'setup_road';
  addLog(state, `${player.name} coloca su ${isCity ? 'ciudad inicial' : 'poblado inicial'}.`);
  return { ok: true };
}

function handlePlaceEdge(state, player, eid, kind = 'road') {
  if (state.phase !== 'setup_road') return { ok: false, error: 'No estás colocando camino/barco inicial.' };
  const vid = state.lastSetupVertex;
  const valid = kind === 'ship'
    ? getValidShipEdges(state, player.id, vid)
    : getValidRoadEdges(state, player.id, vid);
  if (!valid.includes(eid)) return { ok: false, error: 'Arista inválida.' };

  if (kind === 'ship') {
    state.ships[eid] = { owner: player.id, builtTurn: 0 };
    player.shipsLeft--;
    addLog(state, `${player.name} coloca un barco inicial.`);
  } else {
    state.roads[eid] = { owner: player.id };
    player.roadsLeft--;
    addLog(state, `${player.name} coloca una carretera inicial.`);
  }
  revealFogAroundEdge(state, eid, player);

  state.setupStep++;
  if (state.setupStep >= state.setupOrder.length) {
    state.phase = 'roll';
    state.activePlayerIndex = 0;
    state.hasRolled = false;
    addLog(state, `¡Comienza el turno 1! ${state.players[0].name} debe tirar los dados.`, 'important');
  } else {
    state.activePlayerIndex = state.setupOrder[state.setupStep];
    state.phase = 'setup_settlement';
    addLog(state, `Turno inicial: ${state.players[state.activePlayerIndex].name} coloca su asentamiento.`);
  }
  return { ok: true };
}

function handleRollDice(state, player) {
  if (state.phase !== 'roll' || state.hasRolled) return { ok: false, error: 'Ya tiraste los dados.' };
  if (state.pending) return { ok: false, error: 'Resuelve la acción pendiente primero.' };

  const white = 1 + Math.floor(Math.random() * 6);
  const red = 1 + Math.floor(Math.random() * 6);
  const sum = white + red;
  const event = state.config.ck ? EVENT_DIE_FACES[Math.floor(Math.random() * 6)] : null;

  state.dice = { white, red, event };
  state.hasRolled = true;
  state.phase = 'main';

  addLog(
    state,
    `🎲 ${player.name} saca ${white} + ${red} = ${sum}${event ? ` · Evento: ${event.icon} ${event.label}` : ''}.`,
    'important'
  );

  // Resolver dado de evento C&K
  if (event) {
    if (event.id === 'barbarian') {
      state.barbarians += 1;
      if (state.barbarians >= 7) {
        resolveBarbarianAttack(state);
      }
    } else {
      const track = event.id;
      for (const p of state.players) {
        const lvl = p.tracks[track];
        const threshold = lvl + 1;
        if (lvl >= 1 && red <= threshold) {
          drawProgressCard(state, p, track);
        }
      }
    }
  }

  if (sum === 7) {
    const discards = {};
    for (const p of state.players) {
      const count = totalCards(p.hand);
      const limit = getHandLimit(state, p);
      if (count > limit) {
        discards[p.id] = Math.floor(count / 2);
      }
    }
    if (Object.keys(discards).length > 0) {
      state.pending = { type: 'discard', remaining: discards, next: 'robber' };
      addLog(state, `⚠️ ¡Salió 7! Algunos jugadores deben descartar la mitad de sus cartas.`, 'danger');
    } else {
      state.pending = { type: 'robber' };
      addLog(state, `${player.name} debe mover al Ladrón${state.config.seafarers ? ' o al Pirata' : ''}.`, 'important');
    }
    return { ok: true };
  }

  // Producción de recursos y mercancías
  const received = {};
  for (const p of state.players) received[p.id] = 0;

  let goldPending = [];
  for (const h of Object.values(state.board.hexMap)) {
    if (h.hidden || h.number !== sum || h.id === state.robberHex) continue;
    const t = TERRAIN_META[h.terrain];
    if (!t?.resource) continue;

    for (const vid of h.vertices) {
      const b = state.buildings[vid];
      if (!b) continue;
      const owner = getPlayer(state, b.owner);
      const amount = b.type === 'city' ? 2 : 1;

      if (t.resource === 'gold') {
        for (let i = 0; i < amount; i++) {
          goldPending.push(owner.id);
        }
        received[owner.id] += amount;
      } else if (state.config.ck && b.type === 'city' && t.commodity) {
        owner.hand[t.resource] += 1;
        owner.hand[t.commodity] += 1;
        received[owner.id] += 2;
      } else {
        owner.hand[t.resource] += amount;
        received[owner.id] += amount;
      }
    }
  }

  // Acueducto (Ciencia Nv.3)
  if (state.config.ck) {
    for (const p of state.players) {
      if (p.tracks.science >= 3 && received[p.id] === 0) {
        goldPending.push(p.id);
        addLog(state, `📚 Acueducto de ${p.name}: elige 1 recurso gratis.`);
      }
    }
  }

  // Resolver elecciones de oro/acueducto (para bots automáticamente, para humanos pendiente)
  const humanGold = [];
  for (const pid of goldPending) {
    const p = getPlayer(state, pid);
    if (p.isBot) {
      const pick = RESOURCES[Math.floor(Math.random() * RESOURCES.length)];
      p.hand[pick] += 1;
    } else {
      humanGold.push(pid);
    }
  }
  if (humanGold.length > 0) {
    state.pending = { type: 'gold', queue: humanGold };
  }

  return { ok: true };
}

function handleDiscard(state, player, cards) {
  if (state.pending?.type !== 'discard') return { ok: false, error: 'No hay descarte pendiente.' };
  const need = state.pending.remaining[player.id];
  if (!need) return { ok: false, error: 'No debes descartar.' };

  let given = 0;
  for (const [g, count] of Object.entries(cards || {})) {
    const c = Math.max(0, Math.floor(count || 0));
    if (c > (player.hand[g] || 0)) return { ok: false, error: 'No tienes esas cartas.' };
    given += c;
  }
  if (given !== need) return { ok: false, error: `Debes descartar exactamente ${need} cartas.` };

  for (const [g, count] of Object.entries(cards)) {
    player.hand[g] -= Math.max(0, Math.floor(count || 0));
  }
  delete state.pending.remaining[player.id];
  addLog(state, `${player.name} descarta ${need} cartas.`);

  if (Object.keys(state.pending.remaining).length === 0) {
    if (state.pending.next === 'robber') {
      state.pending = { type: 'robber' };
    } else {
      state.pending = null;
    }
  }
  return { ok: true };
}

function handleMoveRobber(state, player, hexId, targetType = 'robber', stealFrom = null) {
  if (state.pending?.type !== 'robber') return { ok: false, error: 'No debes mover el ladrón ahora.' };
  const h = state.board.hexMap[hexId];
  if (!h || h.hidden) return { ok: false, error: 'Hexágono inválido.' };

  if (targetType === 'pirate') {
    if (!state.config.seafarers || h.terrain !== 'ocean') return { ok: false, error: 'El pirata debe ir a un mar.' };
    if (hexId === state.pirateHex) return { ok: false, error: 'Mueve el pirata a otro mar.' };
    state.pirateHex = hexId;
    addLog(state, `🏴‍☠️ ${player.name} mueve el Pirata.`);
    const victims = getPirateVictims(state, player, hexId);
    stealOneCard(state, player, stealFrom, victims);
  } else {
    if (!isLandTerrain(h.terrain)) return { ok: false, error: 'El ladrón debe ir a tierra.' };
    if (hexId === state.robberHex) return { ok: false, error: 'Mueve el ladrón a otro hexágono.' };
    state.robberHex = hexId;
    addLog(state, `🦹 ${player.name} mueve el Ladrón a ${TERRAIN_META[h.terrain].name}.`);
    const victims = getRobberVictims(state, player, hexId);
    stealOneCard(state, player, stealFrom, victims);
  }

  state.pending = null;
  return { ok: true };
}

export function getRobberVictims(state, thief, hexId) {
  const h = state.board.hexMap[hexId];
  if (!h) return [];
  const ids = new Set();
  for (const vid of h.vertices) {
    const b = state.buildings[vid];
    if (b && b.owner !== thief.id) {
      const p = getPlayer(state, b.owner);
      if (totalCards(p.hand) === 0) continue;
      if (state.config.friendlyRobber && getPlayerVPs(state, p, false) <= 2) continue;
      ids.add(p.id);
    }
  }
  return [...ids];
}

export function getPirateVictims(state, thief, hexId) {
  const h = state.board.hexMap[hexId];
  if (!h) return [];
  const ids = new Set();
  for (const eid of h.edges) {
    const s = state.ships[eid];
    if (s && s.owner !== thief.id) {
      const p = getPlayer(state, s.owner);
      if (totalCards(p.hand) === 0) continue;
      if (state.config.friendlyRobber && getPlayerVPs(state, p, false) <= 2) continue;
      ids.add(p.id);
    }
  }
  return [...ids];
}

function stealOneCard(state, thief, stealFrom, validVictims) {
  if (validVictims.length === 0) return;
  const victimId = validVictims.includes(stealFrom) ? stealFrom : validVictims[Math.floor(Math.random() * validVictims.length)];
  const victim = getPlayer(state, victimId);
  const pool = [];
  for (const g of ALL_GOODS) {
    for (let i = 0; i < (victim.hand[g] || 0); i++) pool.push(g);
  }
  if (pool.length === 0) return;
  const stolen = pool[Math.floor(Math.random() * pool.length)];
  victim.hand[stolen] -= 1;
  thief.hand[stolen] += 1;
  addLog(state, `${thief.name} roba 1 carta a ${victim.name}.`);
}

function handleChooseGold(state, player, resource) {
  if (state.pending?.type !== 'gold') return { ok: false, error: 'No hay elección de oro pendiente.' };
  if (!RESOURCES.includes(resource)) return { ok: false, error: 'Recurso inválido.' };
  if (state.pending.queue[0] !== player.id) return { ok: false, error: 'Esperando a otro jugador.' };
  player.hand[resource] += 1;
  state.pending.queue.shift();
  addLog(state, `✨ ${player.name} elige ${GOOD_META[resource].icon} ${GOOD_META[resource].name}.`);
  if (state.pending.queue.length === 0) state.pending = null;
  return { ok: true };
}

function handleBuildRoad(state, player, eid) {
  if (state.phase !== 'main' || state.pending) return { ok: false, error: 'No puedes construir ahora.' };
  if (player.roadsLeft <= 0) return { ok: false, error: 'Sin carreteras disponibles.' };
  const isFree = player.freeRoads > 0;
  if (!isFree && !canAfford(player.hand, COSTS.road)) return { ok: false, error: 'Recursos insuficientes.' };
  if (!getValidRoadEdges(state, player.id).includes(eid)) return { ok: false, error: 'Ubicación inválida.' };

  if (isFree) player.freeRoads--;
  else payCost(player.hand, COSTS.road);
  state.roads[eid] = { owner: player.id };
  player.roadsLeft--;
  revealFogAroundEdge(state, eid, player);
  updateLongestRoute(state);
  addLog(state, `🛤️ ${player.name} construye una carretera.`);
  checkWinner(state);
  return { ok: true };
}

function handleBuildShip(state, player, eid) {
  if (!state.config.seafarers) return { ok: false, error: 'Navegantes desactivado.' };
  if (state.phase !== 'main' || state.pending) return { ok: false, error: 'No puedes construir ahora.' };
  if (player.shipsLeft <= 0) return { ok: false, error: 'Sin barcos disponibles.' };
  const isFree = player.freeRoads > 0;
  if (!isFree && !canAfford(player.hand, COSTS.ship)) return { ok: false, error: 'Recursos insuficientes (Madera + Lana).' };
  if (!getValidShipEdges(state, player.id).includes(eid)) return { ok: false, error: 'Ubicación de barco inválida.' };

  if (isFree) player.freeRoads--;
  else payCost(player.hand, COSTS.ship);
  state.ships[eid] = { owner: player.id, builtTurn: state.turnNumber };
  player.shipsLeft--;
  revealFogAroundEdge(state, eid, player);
  updateLongestRoute(state);
  addLog(state, `⛵ ${player.name} construye un barco.`);
  checkWinner(state);
  return { ok: true };
}

function handleMoveShip(state, player, fromEid, toEid) {
  if (!state.config.seafarers) return { ok: false, error: 'Navegantes desactivado.' };
  if (state.phase !== 'main' || state.pending) return { ok: false, error: 'No puedes mover ahora.' };
  if (player.shipMovedThisTurn) return { ok: false, error: 'Ya moviste un barco este turno.' };
  const movable = getMovableShipEdges(state, player.id);
  if (!movable.includes(fromEid)) return { ok: false, error: 'Ese barco no se puede mover.' };

  const tempShip = state.ships[fromEid];
  delete state.ships[fromEid];
  const validTargets = getValidShipEdges(state, player.id).filter(id => id !== fromEid);
  if (!validTargets.includes(toEid)) {
    state.ships[fromEid] = tempShip;
    return { ok: false, error: 'Destino de barco inválido.' };
  }
  state.ships[toEid] = { owner: player.id, builtTurn: state.turnNumber };
  player.shipMovedThisTurn = true;
  revealFogAroundEdge(state, toEid, player);
  updateLongestRoute(state);
  addLog(state, `⛵ ${player.name} navega y mueve un barco.`);
  checkWinner(state);
  return { ok: true };
}

function handleBuildSettlement(state, player, vid) {
  if (state.phase !== 'main' || state.pending) return { ok: false, error: 'No puedes construir ahora.' };
  if (player.settlementsLeft <= 0) return { ok: false, error: 'Sin poblados disponibles.' };
  if (!canAfford(player.hand, COSTS.settlement)) return { ok: false, error: 'Recursos insuficientes.' };
  if (!getValidSettlementVertices(state, player.id, false).includes(vid)) return { ok: false, error: 'Ubicación inválida.' };

  payCost(player.hand, COSTS.settlement);
  state.buildings[vid] = { owner: player.id, type: 'settlement', wall: false, metropolis: null };
  player.settlementsLeft--;
  revealFogAroundVertex(state, vid, player);

  // Bono por colonizar nueva isla en Navegantes
  if (state.config.seafarers && state.config.islandBonus > 0) {
    for (const hid of state.board.vertices[vid].hexIds) {
      const isl = state.board.hexMap[hid]?.islandId;
      if (isl && !player.homeIslands.includes(isl) && !player.discoveredIslands.includes(isl)) {
        player.discoveredIslands.push(isl);
        player.bonusIslandVPs += state.config.islandBonus;
        addLog(state, `🏝️ ¡${player.name} coloniza una nueva isla (+${state.config.islandBonus} PV)!`, 'important');
        break;
      }
    }
  }

  updateLongestRoute(state);
  addLog(state, `🏠 ${player.name} construye un poblado.`);
  checkWinner(state);
  return { ok: true };
}

function handleBuildCity(state, player, vid) {
  if (state.phase !== 'main' || state.pending) return { ok: false, error: 'No puedes mejorar ahora.' };
  if (player.citiesLeft <= 0) return { ok: false, error: 'Sin ciudades disponibles.' };
  if (!canAfford(player.hand, COSTS.city)) return { ok: false, error: 'Recursos insuficientes (2 Trigo, 3 Mineral).' };
  if (!getValidCityVertices(state, player.id).includes(vid)) return { ok: false, error: 'Elige un poblado propio.' };

  payCost(player.hand, COSTS.city);
  state.buildings[vid].type = 'city';
  player.citiesLeft--;
  player.settlementsLeft++;
  addLog(state, `🏰 ${player.name} mejora un poblado a Ciudad.`);
  checkWinner(state);
  return { ok: true };
}

function handleBuildWall(state, player, vid) {
  if (!state.config.ck) return { ok: false, error: 'Ciudades y Caballeros desactivado.' };
  if (state.phase !== 'main' || state.pending) return { ok: false, error: 'No puedes construir ahora.' };
  if (player.wallsLeft <= 0) return { ok: false, error: 'Sin murallas disponibles.' };
  if (!canAfford(player.hand, COSTS.wall)) return { ok: false, error: 'Necesitas 2 Ladrillos.' };
  if (!getValidWallVertices(state, player.id).includes(vid)) return { ok: false, error: 'Elige una ciudad propia sin muralla.' };

  payCost(player.hand, COSTS.wall);
  state.buildings[vid].wall = true;
  player.wallsLeft--;
  addLog(state, `🧱 ${player.name} construye una Muralla de Ciudad (+2 límite de cartas).`);
  return { ok: true };
}

function handleRecruitKnight(state, player, vid) {
  if (!state.config.ck) return { ok: false, error: 'Ciudades y Caballeros desactivado.' };
  if (state.phase !== 'main' || state.pending) return { ok: false, error: 'No puedes reclutar ahora.' };
  if (!canAfford(player.hand, COSTS.knight)) return { ok: false, error: 'Necesitas 1 Lana y 1 Mineral.' };
  if (!getValidKnightRecruitVertices(state, player.id).includes(vid)) return { ok: false, error: 'Vértice inválido para caballero.' };

  payCost(player.hand, COSTS.knight);
  state.knights[vid] = {
    id: `k_${state.nextKnightSeq++}`,
    owner: player.id,
    level: 1,
    active: false,
    actedTurn: state.turnNumber,
  };
  addLog(state, `⚔️ ${player.name} recluta un Caballero Básico (Nv.1).`);
  return { ok: true };
}

function handleActivateKnight(state, player, vid) {
  const k = state.knights[vid];
  if (!k || k.owner !== player.id) return { ok: false, error: 'No es tu caballero.' };
  if (k.active) return { ok: false, error: 'El caballero ya está activo.' };
  if (!canAfford(player.hand, COSTS.activate_knight)) return { ok: false, error: 'Necesitas 1 Trigo.' };

  payCost(player.hand, COSTS.activate_knight);
  k.active = true;
  k.actedTurn = state.turnNumber;
  addLog(state, `⚔️ ${player.name} activa un Caballero Nv.${k.level}.`);
  return { ok: true };
}

function handlePromoteKnight(state, player, vid) {
  const k = state.knights[vid];
  if (!k || k.owner !== player.id) return { ok: false, error: 'No es tu caballero.' };
  if (k.level >= 3) return { ok: false, error: 'Ya es Caballero Poderoso (Nv.3).' };
  if (k.level === 2 && player.tracks.politics < 3) {
    return { ok: false, error: 'Requiere Fortaleza (Política Nv.3) para subir a Nv.3.' };
  }
  if (!canAfford(player.hand, COSTS.promote_knight)) return { ok: false, error: 'Necesitas 1 Lana y 1 Mineral.' };

  payCost(player.hand, COSTS.promote_knight);
  k.level += 1;
  addLog(state, `⬆️ ${player.name} promueve su caballero a Nv.${k.level}.`);
  return { ok: true };
}

function handleMoveKnight(state, player, fromVid, toVid) {
  const k = state.knights[fromVid];
  if (!k || k.owner !== player.id) return { ok: false, error: 'No es tu caballero.' };
  if (!k.active) return { ok: false, error: 'Activa al caballero primero.' };
  if (k.actedTurn === state.turnNumber) return { ok: false, error: 'Este caballero ya actuó este turno.' };
  const valid = getReachableKnightVertices(state, fromVid);
  if (!valid.includes(toVid)) return { ok: false, error: 'Destino inalcanzable.' };

  const displaced = state.knights[toVid];
  if (displaced) {
    addLog(state, `💥 ${player.name} desplaza a un caballero enemigo!`);
    delete state.knights[toVid];
  }
  delete state.knights[fromVid];
  k.active = false;
  k.actedTurn = state.turnNumber;
  state.knights[toVid] = k;
  addLog(state, `🚶 ${player.name} mueve su caballero.`);
  return { ok: true };
}

function handleChaseRobber(state, player, knightVid, targetHexId, targetType = 'robber') {
  const k = state.knights[knightVid];
  if (!k || k.owner !== player.id || !k.active) return { ok: false, error: 'Necesitas un caballero activo.' };
  const currentHex = targetType === 'pirate' ? state.pirateHex : state.robberHex;
  const v = state.board.vertices[knightVid];
  if (!currentHex || !v.hexIds.includes(currentHex)) {
    return { ok: false, error: 'El caballero no está junto al ladrón/pirata.' };
  }
  k.active = false;
  k.actedTurn = state.turnNumber;
  state.pending = { type: 'robber' };
  const res = handleMoveRobber(state, player, targetHexId, targetType, null);
  return res;
}

function handleUpgradeTrack(state, player, track) {
  if (!state.config.ck) return { ok: false, error: 'Ciudades y Caballeros desactivado.' };
  if (state.phase !== 'main' || state.pending) return { ok: false, error: 'No puedes mejorar ahora.' };
  const info = CK_TRACKS[track];
  if (!info) return { ok: false, error: 'Pista inválida.' };
  const hasCity = Object.values(state.buildings).some(b => b.owner === player.id && b.type === 'city');
  if (!hasCity) return { ok: false, error: 'Necesitas al menos 1 Ciudad para mejorar.' };
  if (player.tracks[track] >= 5) return { ok: false, error: 'Pista al nivel máximo.' };

  let cost = player.tracks[track] + 1;
  if (player.craneDiscount && cost > 1) {
    cost -= 1;
    player.craneDiscount = false;
  }
  if (player.hand[info.commodity] < cost) {
    return { ok: false, error: `Necesitas ${cost} ${GOOD_META[info.commodity].name}.` };
  }

  player.hand[info.commodity] -= cost;
  player.tracks[track] += 1;
  const lvl = player.tracks[track];
  addLog(state, `🏛️ ${player.name} mejora ${info.name} a Nivel ${lvl}.`, 'important');

  // Metrópolis al nivel 4 (o robo al nivel 5)
  if (lvl === 4 && !state.metropolisOwner[track]) {
    assignMetropolis(state, player, track);
  } else if (lvl === 5 && state.metropolisOwner[track] !== player.id) {
    assignMetropolis(state, player, track);
  }

  checkWinner(state);
  return { ok: true };
}

function assignMetropolis(state, player, track) {
  const prevOwnerId = state.metropolisOwner[track];
  if (prevOwnerId) {
    const prev = getPlayer(state, prevOwnerId);
    prev.metropolis[track] = false;
    const prevCity = Object.values(state.buildings).find(b => b.owner === prevOwnerId && b.metropolis === track);
    if (prevCity) prevCity.metropolis = null;
  }
  const targetCity = Object.values(state.buildings).find(b => b.owner === player.id && b.type === 'city' && !b.metropolis);
  if (targetCity) {
    targetCity.metropolis = track;
    player.metropolis[track] = true;
    state.metropolisOwner[track] = player.id;
    addLog(state, `👑 ¡${player.name} obtiene la Metrópolis de ${CK_TRACKS[track].name} (+2 PV)!`, 'important');
  }
}

function handleBuyDev(state, player) {
  if (state.config.ck) return { ok: false, error: 'En C&K las cartas se obtienen con el Dado de Evento y mejoras.' };
  if (state.phase !== 'main' || state.pending) return { ok: false, error: 'No puedes comprar ahora.' };
  if (!canAfford(player.hand, COSTS.dev)) return { ok: false, error: 'Necesitas Lana + Trigo + Mineral.' };
  if (state.devDeck.length === 0) return { ok: false, error: 'No quedan cartas de desarrollo.' };

  payCost(player.hand, COSTS.dev);
  const card = state.devDeck.pop();
  player.devCards.push(card);
  addLog(state, `🃏 ${player.name} compra una carta de desarrollo.`);
  checkWinner(state);
  return { ok: true };
}

function handlePlayCard(state, player, cardId, params) {
  const idx = player.devCards.findIndex(c => c.id === cardId);
  if (idx === -1) return { ok: false, error: 'Carta no encontrada.' };
  const card = player.devCards[idx];
  if (card.type === 'vp_card' || card.auto) return { ok: false, error: 'Esta carta ya suma sus PV.' };

  player.devCards.splice(idx, 1);
  addLog(state, `✨ ${player.name} juega "${card.name}".`, 'important');

  switch (card.type) {
    case 'knight_card':
      player.playedKnights++;
      updateLargestArmy(state);
      state.pending = { type: 'robber' };
      break;
    case 'bishop':
      state.pending = { type: 'robber' };
      break;
    case 'road_build':
    case 'road_building_ck':
      player.freeRoads += 2;
      break;
    case 'year_plenty':
    case 'commercial_harbor': {
      const pool = card.type === 'commercial_harbor' ? COMMODITIES : RESOURCES;
      const g1 = pool.includes(params.g1) ? params.g1 : pool[0];
      const g2 = pool.includes(params.g2) ? params.g2 : pool[1];
      player.hand[g1] += 1;
      player.hand[g2] += 1;
      break;
    }
    case 'monopoly':
    case 'resource_monopoly':
    case 'trade_monopoly': {
      const g = params.resource || (card.type === 'trade_monopoly' ? 'coin' : 'wood');
      const cap = card.type === 'monopoly' ? 99 : (card.type === 'resource_monopoly' ? 2 : 1);
      for (const other of state.players) {
        if (other.id === player.id) continue;
        const take = Math.min(cap, other.hand[g] || 0);
        other.hand[g] -= take;
        player.hand[g] += take;
      }
      break;
    }
    case 'crane':
      player.craneDiscount = true;
      break;
    case 'warlord':
      for (const k of Object.values(state.knights)) {
        if (k.owner === player.id) k.active = true;
      }
      break;
    case 'irrigation': {
      let count = 0;
      for (const h of Object.values(state.board.hexMap)) {
        if (h.terrain === 'fields' && h.vertices.some(vid => state.buildings[vid]?.owner === player.id)) count++;
      }
      player.hand.wheat += count * 2;
      break;
    }
    case 'mining': {
      let count = 0;
      for (const h of Object.values(state.board.hexMap)) {
        if (h.terrain === 'mountains' && h.vertices.some(vid => state.buildings[vid]?.owner === player.id)) count++;
      }
      player.hand.ore += count * 2;
      break;
    }
    case 'medicine':
      player.hand.wheat += 2;
      player.hand.ore += 1;
      break;
    case 'engineer': {
      const target = Object.values(state.buildings).find(b => b.owner === player.id && b.type === 'city' && !b.wall);
      if (target && player.wallsLeft > 0) {
        target.wall = true;
        player.wallsLeft--;
      }
      break;
    }
    case 'smith': {
      let promoted = 0;
      for (const k of Object.values(state.knights)) {
        if (k.owner === player.id && k.level < 3 && promoted < 2) {
          if (k.level === 2 && player.tracks.politics < 3) continue;
          k.level++;
          promoted++;
        }
      }
      break;
    }
    case 'saboteur': {
      const myVP = getPlayerVPs(state, player, false);
      const discards = {};
      for (const other of state.players) {
        if (other.id === player.id) continue;
        if (getPlayerVPs(state, other, false) >= myVP && totalCards(other.hand) >= 2) {
          discards[other.id] = Math.floor(totalCards(other.hand) / 2);
        }
      }
      if (Object.keys(discards).length > 0) {
        state.pending = { type: 'discard', remaining: discards, next: null };
      }
      break;
    }
    default:
      player.hand.wheat += 1;
      player.hand.ore += 1;
      break;
  }

  checkWinner(state);
  return { ok: true };
}

function handleBankTrade(state, player, give, receive) {
  if (state.phase !== 'main' || state.pending) return { ok: false, error: 'No puedes comerciar ahora.' };
  if (!ALL_GOODS.includes(give) || !ALL_GOODS.includes(receive) || give === receive) {
    return { ok: false, error: 'Intercambio inválido.' };
  }
  const rate = getPlayerTradeRate(state, player, give);
  if ((player.hand[give] || 0) < rate) {
    return { ok: false, error: `Necesitas ${rate} ${GOOD_META[give].name}.` };
  }
  player.hand[give] -= rate;
  player.hand[receive] += 1;
  addLog(state, `🏦 ${player.name} cambia ${rate} ${GOOD_META[give].icon} por 1 ${GOOD_META[receive].icon}.`);
  return { ok: true };
}

function handleOfferTrade(state, player, give, want, toPlayerId) {
  if (state.phase !== 'main' || state.pending) return { ok: false, error: 'No puedes comerciar ahora.' };
  if (!canAfford(player.hand, give)) return { ok: false, error: 'No tienes los recursos ofrecidos.' };
  state.tradeOffer = {
    fromId: player.id,
    toId: toPlayerId || null, // null = a todos
    give,
    want,
  };
  addLog(state, `🤝 ${player.name} propone un intercambio.`);
  return { ok: true };
}

function handleRespondTrade(state, responder, accept) {
  const offer = state.tradeOffer;
  if (!offer) return { ok: false, error: 'No hay oferta activa.' };
  if (offer.fromId === responder.id) return { ok: false, error: 'No puedes aceptar tu propia oferta.' };
  if (offer.toId && offer.toId !== responder.id) return { ok: false, error: 'Esta oferta no es para ti.' };

  if (!accept) {
    if (offer.toId) state.tradeOffer = null;
    return { ok: true };
  }
  const from = getPlayer(state, offer.fromId);
  if (!canAfford(from.hand, offer.give) || !canAfford(responder.hand, offer.want)) {
    state.tradeOffer = null;
    return { ok: false, error: 'Alguno de los jugadores ya no tiene las cartas.' };
  }
  payCost(from.hand, offer.give);
  payCost(responder.hand, offer.want);
  for (const [g, c] of Object.entries(offer.want)) from.hand[g] += c;
  for (const [g, c] of Object.entries(offer.give)) responder.hand[g] += c;
  state.tradeOffer = null;
  addLog(state, `🤝 ¡${from.name} y ${responder.name} completan un intercambio!`, 'important');
  return { ok: true };
}

function handleEndTurn(state, player) {
  if (state.phase !== 'main' || !state.hasRolled) return { ok: false, error: 'Primero tira los dados.' };
  if (state.pending) return { ok: false, error: 'Resuelve la acción pendiente antes de terminar.' };
  state.tradeOffer = null;
  player.shipMovedThisTurn = false;
  player.freeRoads = 0;

  state.activePlayerIndex = (state.activePlayerIndex + 1) % state.players.length;
  if (state.activePlayerIndex === 0) state.turnNumber++;
  state.hasRolled = false;
  state.phase = 'roll';
  addLog(state, `➡️ Turno de ${getActivePlayer(state).name}.`);
  return { ok: true };
}
