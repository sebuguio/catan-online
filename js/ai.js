import {
  RESOURCES, CK_TRACKS, COSTS,
} from './constants.js';
import {
  canAfford, totalCards,
  getValidSettlementVertices, getValidRoadEdges, getValidShipEdges,
  getValidCityVertices, getValidWallVertices, getValidKnightRecruitVertices,
  getRobberVictims, getPirateVictims, getActivePlayer,
} from './gameEngine.js';
import { isLandTerrain } from './hex.js';

/**
 * Calcula una acción automática para un bot.
 * Devuelve { playerId, action } o null si no hay nada que hacer.
 */
export function computeBotAction(state) {
  if (state.phase === 'game_over') return null;

  // Descarte pendiente de algún bot
  if (state.pending?.type === 'discard') {
    for (const [pid, need] of Object.entries(state.pending.remaining)) {
      const p = state.players.find(pl => pl.id === pid);
      if (p?.isBot) {
        const cards = {};
        let left = need;
        for (const g of Object.keys(p.hand)) {
          if (left <= 0) break;
          const take = Math.min(left, p.hand[g]);
          if (take > 0) { cards[g] = take; left -= take; }
        }
        return { playerId: pid, action: { type: 'discard', cards } };
      }
    }
    return null;
  }

  // Elección de oro / acueducto pendiente de CUALQUIER bot (aunque no sea su turno)
  if (state.pending?.type === 'gold' && state.pending.queue?.length > 0) {
    const goldPid = state.pending.queue[0];
    const goldP = state.players.find(pl => pl.id === goldPid);
    if (goldP?.isBot) {
      const pick = RESOURCES[Math.floor(Math.random() * RESOURCES.length)];
      return { playerId: goldPid, action: { type: 'choose_gold', resource: pick } };
    }
    return null;
  }

  // Oferta de comercio hacia bot: rechazar educadamente para no bloquear
  if (state.tradeOffer && state.tradeOffer.toId) {
    const target = state.players.find(pl => pl.id === state.tradeOffer.toId);
    if (target?.isBot) {
      return { playerId: target.id, action: { type: 'respond_trade', accept: false } };
    }
  }

  const active = getActivePlayer(state);
  if (!active || !active.isBot) return null;

  // Setup inicial
  if (state.phase === 'setup_settlement') {
    const valid = getValidSettlementVertices(state, active.id, true);
    if (valid.length === 0) return null;
    // Puntuar por números más cercanos a 6/8
    const scored = valid.map(vid => {
      const v = state.board.vertices[vid];
      let score = Math.random() * 0.5;
      for (const hid of v.hexIds) {
        const h = state.board.hexMap[hid];
        if (!h?.number) continue;
        score += 6 - Math.abs(7 - h.number);
      }
      if (state.config.seafarers && v.hasSea) score += 1.2;
      return { vid, score };
    }).sort((a, b) => b.score - a.score);
    return { playerId: active.id, action: { type: 'place_settlement', vertexId: scored[0].vid } };
  }

  if (state.phase === 'setup_road') {
    const vid = state.lastSetupVertex;
    const shipEdges = state.config.seafarers ? getValidShipEdges(state, active.id, vid) : [];
    const roadEdges = getValidRoadEdges(state, active.id, vid);
    if (shipEdges.length > 0 && (Math.random() < 0.45 || roadEdges.length === 0)) {
      return { playerId: active.id, action: { type: 'place_edge', edgeId: shipEdges[0], kind: 'ship' } };
    }
    if (roadEdges.length > 0) {
      return { playerId: active.id, action: { type: 'place_edge', edgeId: roadEdges[0], kind: 'road' } };
    }
    return null;
  }

  // Tirar dados
  if (state.phase === 'roll') {
    return { playerId: active.id, action: { type: 'roll_dice' } };
  }

  // Mover ladrón o pirata
  if (state.pending?.type === 'robber') {
    const candidates = Object.values(state.board.hexMap).filter(
      h => !h.hidden && isLandTerrain(h.terrain) && h.id !== state.robberHex
    );
    const chosen = candidates[Math.floor(Math.random() * candidates.length)];
    if (chosen) {
      const victims = getRobberVictims(state, active, chosen.id);
      return {
        playerId: active.id,
        action: { type: 'move_robber', hexId: chosen.id, targetType: 'robber', stealFrom: victims[0] || null },
      };
    }
    const seaCandidates = Object.values(state.board.hexMap).filter(
      h => h.terrain === 'ocean' && h.id !== state.pirateHex
    );
    if (seaCandidates.length > 0) {
      const sc = seaCandidates[0];
      return {
        playerId: active.id,
        action: { type: 'move_robber', hexId: sc.id, targetType: 'pirate', stealFrom: getPirateVictims(state, active, sc.id)[0] || null },
      };
    }
  }

  // Si todavía hay una acción pendiente que no le toca resolver a este bot, esperar
  if (state.pending) return null;

  // Fase principal: construir con prioridad inteligente
  if (state.phase === 'main') {
    // 1. Mejorar pista C&K
    if (state.config.ck) {
      for (const track of ['politics', 'science', 'trade']) {
        const info = CK_TRACKS[track];
        const cost = active.tracks[track] + 1;
        const hasCity = Object.values(state.buildings).some(b => b.owner === active.id && b.type === 'city');
        if (hasCity && active.tracks[track] < 5 && active.hand[info.commodity] >= cost) {
          return { playerId: active.id, action: { type: 'upgrade_track', track } };
        }
      }
    }

    // 2. Ciudad
    if (active.citiesLeft > 0 && canAfford(active.hand, COSTS.city)) {
      const cities = getValidCityVertices(state, active.id);
      if (cities.length > 0) return { playerId: active.id, action: { type: 'build_city', vertexId: cities[0] } };
    }

    // 3. Poblado
    if (active.settlementsLeft > 0 && canAfford(active.hand, COSTS.settlement)) {
      const sets = getValidSettlementVertices(state, active.id, false);
      if (sets.length > 0) return { playerId: active.id, action: { type: 'build_settlement', vertexId: sets[0] } };
    }

    // 4. Caballero (C&K)
    if (state.config.ck) {
      const inactiveK = Object.entries(state.knights).find(([, k]) => k.owner === active.id && !k.active);
      if (inactiveK && canAfford(active.hand, COSTS.activate_knight) && state.barbarians >= 3) {
        return { playerId: active.id, action: { type: 'activate_knight', vertexId: inactiveK[0] } };
      }
      if (canAfford(active.hand, COSTS.knight)) {
        const kv = getValidKnightRecruitVertices(state, active.id);
        if (kv.length > 0 && Object.values(state.knights).filter(k => k.owner === active.id).length < 2) {
          return { playerId: active.id, action: { type: 'recruit_knight', vertexId: kv[0] } };
        }
      }
    }

    // 5. Barco o Carretera
    if (state.config.seafarers && active.shipsLeft > 0 && (canAfford(active.hand, COSTS.ship) || active.freeRoads > 0)) {
      const se = getValidShipEdges(state, active.id);
      if (se.length > 0 && Math.random() < 0.5) {
        return { playerId: active.id, action: { type: 'build_ship', edgeId: se[Math.floor(Math.random() * se.length)] } };
      }
    }
    if (active.roadsLeft > 0 && (canAfford(active.hand, COSTS.road) || active.freeRoads > 0)) {
      const re = getValidRoadEdges(state, active.id);
      if (re.length > 0) {
        return { playerId: active.id, action: { type: 'build_road', edgeId: re[Math.floor(Math.random() * re.length)] } };
      }
    }

    // 6. Muralla si sobran ladrillos
    if (state.config.ck && active.wallsLeft > 0 && canAfford(active.hand, COSTS.wall) && totalCards(active.hand) >= 5) {
      const wv = getValidWallVertices(state, active.id);
      if (wv.length > 0) return { playerId: active.id, action: { type: 'build_wall', vertexId: wv[0] } };
    }

    // 7. Terminar turno
    return { playerId: active.id, action: { type: 'end_turn' } };
  }

  return null;
}
