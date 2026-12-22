import {
  PLAYER_COLORS, RESOURCES, COMMODITIES, ALL_GOODS, GOOD_META, COSTS, CK_TRACKS,
} from './constants.js';
import {
  createGameState, applyAction, getPlayer, getActivePlayer, getPlayerVPs,
  getHandLimit, getPlayerTradeRate, getTotalCitiesCount, getActiveKnightStrength,
  getValidSettlementVertices, getValidRoadEdges, getValidShipEdges,
  getMovableShipEdges, getValidCityVertices, getValidWallVertices,
  getValidKnightRecruitVertices, getReachableKnightVertices,
  getRobberVictims, getPirateVictims, canAfford, totalCards,
} from './gameEngine.js';
import { renderBoard } from './renderer.js';
import { computeBotAction } from './ai.js';
import { NetManager, generateRoomCode } from './net.js';
import { isLandTerrain } from './hex.js';
import { sound } from './sound.js';

// ==================== ESTADO DE LA APP ====================
const app = {
  mode: 'local', // 'online-host' | 'online-client' | 'local'
  net: null,
  myId: 'p_' + Math.random().toString(36).slice(2, 8),
  selectedColor: PLAYER_COLORS[0].id,
  lobbyPlayers: [],
  roomCode: null,
  config: {
    seafarers: true,
    ck: true,
    scenario: 'four_islands',
    targetVP: 14,
    maxPlayers: 4,
    friendlyRobber: false,
  },
  state: null,
  chat: [],
  // Interacción en el tablero
  actionMode: null, // 'build_road'|'build_ship'|'move_ship_from'|'move_ship_to'|'build_settlement'|'build_city'|'build_wall'|'recruit_knight'|'move_knight_from'|'move_knight_to'|'chase_robber'
  selectedEdge: null,
  selectedVertex: null,
  setupEdgeKind: 'road',
  viewTransform: { zoom: 1, panX: 0, panY: 0 },
  botTimer: null,
  modalOpenFor: null,
  lastDiceSignature: null,
  diceOverlayTimer: null,
  diceInterval: null,
  diceAnimating: false,
  lastLogLen: -1,
  lastHandKey: '',
  lastBoardKey: '',
};

const $ = (id) => document.getElementById(id);

// ==================== INICIALIZACIÓN ====================
function init() {
  renderColorPicker();
  bindLobbyEvents();
  bindGameEvents();
  bindBoardPanZoom();

  // Si la URL trae ?room=CTN-XXXX, prellenar para unirse
  const params = new URLSearchParams(window.location.search);
  const roomParam = params.get('room');
  if (roomParam) {
    $('room-code-input').value = roomParam.toUpperCase();
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === 'join'));
    document.querySelectorAll('.tab-content').forEach(c => c.classList.toggle('active', c.id === 'tab-join'));
  }

  // Botón de limpieza al salir
  window.addEventListener('beforeunload', () => app.net?.destroy());

  // Registrar Service Worker (PWA instalable en Android / iOS / PC)
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  let deferredInstallPrompt = null;
  const installBtn = $('btn-install-app');
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    installBtn?.classList.remove('hidden');
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    installBtn?.classList.add('hidden');
  });
  installBtn?.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    installBtn.classList.add('hidden');
  });
}

function renderColorPicker() {
  const host = $('color-picker');
  host.innerHTML = '';
  for (const c of PLAYER_COLORS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'color-swatch' + (c.id === app.selectedColor ? ' selected' : '');
    btn.style.background = c.hex;
    btn.title = c.name;
    btn.addEventListener('click', () => {
      app.selectedColor = c.id;
      renderColorPicker();
    });
    host.appendChild(btn);
  }
}

function readLobbyConfig() {
  const seafarers = $('opt-seafarers').checked;
  const ck = $('opt-ck').checked;
  app.config = {
    seafarers,
    ck,
    scenario: $('opt-scenario').value,
    targetVP: Number($('opt-vp').value) || 14,
    maxPlayers: Number($('opt-max-players').value) || 4,
    friendlyRobber: $('opt-friendly-robber').checked,
  };
}

function syncSuggestedVP() {
  const sf = $('opt-seafarers').checked;
  const ck = $('opt-ck').checked;
  $('opt-vp').value = sf && ck ? 14 : (ck ? 13 : (sf ? 12 : 10));
  document.querySelectorAll('.toggle-card').forEach(card => {
    const inp = card.querySelector('input');
    card.classList.toggle('selected', inp.checked);
  });
}

function showLobbyStatus(msg, isError = false) {
  const box = $('lobby-status');
  box.textContent = msg;
  box.classList.toggle('error', isError);
  box.classList.remove('hidden');
}

function makePlayerObj(id, name, colorId, isBot = false, isHost = false) {
  const colorMeta = PLAYER_COLORS.find(c => c.id === colorId) || PLAYER_COLORS[0];
  return { id, name: name.trim() || 'Jugador', color: colorMeta.id, colorHex: colorMeta.hex, isBot, isHost };
}

function pickAvailableColor(preferred) {
  const used = new Set(app.lobbyPlayers.map(p => p.color));
  if (!used.has(preferred)) return preferred;
  const free = PLAYER_COLORS.find(c => !used.has(c.id));
  return free ? free.id : PLAYER_COLORS[0].id;
}

// ==================== EVENTOS DEL LOBBY ====================
function bindLobbyEvents() {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const m = btn.dataset.mode;
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.tab-content').forEach(c => c.classList.toggle('active', c.id === `tab-${m}`));
    });
  });

  $('opt-seafarers').addEventListener('change', syncSuggestedVP);
  $('opt-ck').addEventListener('change', syncSuggestedVP);

  $('btn-create-room').addEventListener('click', async () => {
    readLobbyConfig();
    const name = $('player-name-input').value.trim() || 'Anfitrión';
    const code = generateRoomCode();
    app.roomCode = code;
    app.mode = 'online-host';
    app.lobbyPlayers = [makePlayerObj(app.myId, name, app.selectedColor, false, true)];

    showLobbyStatus('Creando sala online P2P...');
    try {
      app.net = new NetManager({
        onMessage: (data, fromPeer) => handleHostIncoming(data, fromPeer),
        onPeerLeave: (peerId) => {
          if (!app.state) {
            app.lobbyPlayers = app.lobbyPlayers.filter(p => p.peerId !== peerId);
            broadcastLobby();
            renderWaitingRoom();
          }
        },
        onError: (err) => showLobbyStatus(`Error de red: ${err.message || err.type}`, true),
      });
      await app.net.createRoom(code);
      $('lobby-status').classList.add('hidden');
      openWaitingRoom();
    } catch (err) {
      showLobbyStatus(err.message || 'No se pudo crear la sala online.', true);
    }
  });

  $('btn-join-room').addEventListener('click', async () => {
    const code = $('room-code-input').value.trim().toUpperCase();
    if (!code) return showLobbyStatus('Escribe el código de sala.', true);
    const name = $('player-name-input').value.trim() || 'Amigo';
    app.roomCode = code;
    app.mode = 'online-client';

    showLobbyStatus(`Conectando a la sala ${code}...`);
    try {
      app.net = new NetManager({
        onMessage: (data) => handleClientIncoming(data),
        onPeerLeave: () => toast('Se perdió la conexión con el anfitrión.'),
        onError: (err) => showLobbyStatus(`No se pudo conectar: ${err.message || err.type}`, true),
      });
      await app.net.joinRoom(code);
      app.net.sendToHost({
        type: 'join',
        player: { id: app.myId, name, color: app.selectedColor },
      });
      $('lobby-status').classList.add('hidden');
      openWaitingRoom();
    } catch (err) {
      showLobbyStatus(err.message || 'Error al unirse a la sala.', true);
    }
  });

  $('btn-start-local').addEventListener('click', () => {
    readLobbyConfig();
    const name = $('player-name-input').value.trim() || 'Jugador 1';
    app.mode = 'local';
    app.roomCode = null;
    app.lobbyPlayers = [
      makePlayerObj(app.myId, name, app.selectedColor, false, true),
      makePlayerObj('bot_1', 'Bot Capitán', pickAvailableColor('blue'), true),
    ];
    openWaitingRoom();
  });

  $('btn-copy-code').addEventListener('click', () => {
    navigator.clipboard?.writeText(app.roomCode || '');
    toast('Código copiado: ' + app.roomCode);
  });

  $('btn-copy-link').addEventListener('click', () => {
    const url = `${location.origin}${location.pathname}?room=${app.roomCode}`;
    navigator.clipboard?.writeText(url);
    toast('Enlace de invitación copiado.');
  });

  $('btn-add-bot').addEventListener('click', () => {
    if (app.lobbyPlayers.length >= app.config.maxPlayers) {
      return toast('La sala está llena.');
    }
    const botNames = ['Bot Barbarroja', 'Bot Juana', 'Bot Marco Polo', 'Bot Isabel', 'Bot Magallanes', 'Bot Cleopatra'];
    const botColor = pickAvailableColor(PLAYER_COLORS[(app.lobbyPlayers.length + 1) % PLAYER_COLORS.length].id);
    const id = 'bot_' + Math.random().toString(36).slice(2, 7);
    const name = botNames[app.lobbyPlayers.length % botNames.length];
    app.lobbyPlayers.push(makePlayerObj(id, name, botColor, true));
    if (app.mode === 'online-host') broadcastLobby();
    renderWaitingRoom();
  });

  $('btn-leave-room').addEventListener('click', () => {
    app.net?.destroy();
    app.net = null;
    app.state = null;
    clearTimeout(app.botTimer);
    $('waiting-room').classList.add('hidden');
  });

  $('btn-begin-game').addEventListener('click', () => {
    if (app.lobbyPlayers.length < 2) return toast('Necesitas al menos 2 jugadores (puedes añadir bots).');
    readLobbyConfig();
    app.state = createGameState(app.config, app.lobbyPlayers);
    app.actionMode = null;
    app.chat = [];
    if (app.mode === 'online-host') {
      app.net.broadcast({ type: 'state', state: app.state, chat: app.chat });
    }
    enterGameScreen();
  });
}

function openWaitingRoom() {
  $('waiting-room').classList.remove('hidden');
  const isHost = app.mode !== 'online-client';
  $('btn-add-bot').classList.toggle('hidden', !isHost);
  $('btn-begin-game').classList.toggle('hidden', !isHost);
  $('room-code-box').classList.toggle('hidden', app.mode === 'local');
  if (app.roomCode) $('room-code-display').textContent = app.roomCode;
  renderWaitingRoom();
}

function renderWaitingRoom() {
  const list = $('players-seat-list');
  list.innerHTML = '';
  for (const p of app.lobbyPlayers) {
    const card = document.createElement('div');
    card.className = 'seat-card';
    card.innerHTML = `
      <div class="seat-info">
        <span class="seat-dot" style="background:${p.colorHex}"></span>
        <div>
          <strong>${escapeHtml(p.name)}</strong>
          <div class="seat-role">${p.isHost ? 'Anfitrión' : (p.isBot ? 'Bot IA' : 'Amigo')}</div>
        </div>
      </div>
    `;
    if (app.mode !== 'online-client' && !p.isHost) {
      const rm = document.createElement('button');
      rm.className = 'btn btn-sm btn-ghost';
      rm.textContent = '✕';
      rm.addEventListener('click', () => {
        app.lobbyPlayers = app.lobbyPlayers.filter(x => x.id !== p.id);
        if (app.mode === 'online-host') broadcastLobby();
        renderWaitingRoom();
      });
      card.appendChild(rm);
    }
    list.appendChild(card);
  }
}

// ==================== RED ONLINE P2P ====================
function broadcastLobby() {
  app.net?.broadcast({ type: 'lobby', players: app.lobbyPlayers, config: app.config });
}

function handleHostIncoming(data, fromPeer) {
  if (!data || typeof data !== 'object') return;
  if (data.type === 'join' && !app.state) {
    if (app.lobbyPlayers.length >= app.config.maxPlayers) {
      app.net.sendTo(fromPeer, { type: 'error', message: 'La sala está llena.' });
      return;
    }
    const col = pickAvailableColor(data.player.color);
    const lp = { ...makePlayerObj(data.player.id, data.player.name, col, false, false), peerId: fromPeer };
    app.lobbyPlayers.push(lp);
    broadcastLobby();
    renderWaitingRoom();
  } else if (data.type === 'action' && app.state) {
    const res = applyAction(app.state, data.playerId, data.action);
    if (!res.ok) {
      app.net.sendTo(fromPeer, { type: 'error', message: res.error });
    }
    syncStateOut();
    renderGame();
    scheduleBotIfNeeded();
  } else if (data.type === 'chat') {
    app.chat.push(data.msg);
    app.net.broadcast({ type: 'chat', msg: data.msg });
    renderChat();
  }
}

function handleClientIncoming(data) {
  if (!data || typeof data !== 'object') return;
  if (data.type === 'lobby') {
    app.lobbyPlayers = data.players;
    app.config = data.config;
    renderWaitingRoom();
  } else if (data.type === 'state') {
    app.state = data.state;
    if (data.chat) app.chat = data.chat;
    if (!$('game-screen').classList.contains('active')) enterGameScreen();
    else renderGame();
  } else if (data.type === 'chat') {
    app.chat.push(data.msg);
    renderChat();
  } else if (data.type === 'error') {
    toast(data.message);
  }
}

function syncStateOut() {
  if (app.mode === 'online-host') {
    app.net?.broadcast({ type: 'state', state: app.state });
  }
}

function playActionSound(action, prevState, nextState) {
  if (!action) return;
  switch (action.type) {
    case 'roll_dice':
      sound.diceRoll();
      document.querySelectorAll('#dice-display .die').forEach(d => {
        d.classList.remove('rolling');
        void d.offsetWidth;
        d.classList.add('rolling');
      });
      if (nextState.dice.event?.id === 'barbarian') {
        if (nextState.barbarians === 0 && prevState.barbarians >= 6) {
          setTimeout(() => sound.barbarianHorn(), 420);
        } else {
          setTimeout(() => sound.barbarianTick(), 400);
        }
      } else if (nextState.dice.white + nextState.dice.red === 7) {
        setTimeout(() => sound.robber(), 420);
      }
      break;
    case 'place_settlement':
    case 'build_settlement':
    case 'place_edge':
    case 'build_road':
      if (action.kind === 'ship') sound.buildShip();
      else sound.buildWood();
      break;
    case 'build_ship':
    case 'move_ship':
      sound.buildShip();
      break;
    case 'build_city':
    case 'build_wall':
    case 'upgrade_track':
      sound.buildCity();
      break;
    case 'recruit_knight':
    case 'activate_knight':
    case 'promote_knight':
    case 'move_knight':
      sound.knight();
      break;
    case 'move_robber':
      sound.robber();
      break;
    case 'buy_dev':
    case 'play_card':
      sound.cardDraw();
      break;
    case 'bank_trade':
    case 'respond_trade':
      sound.trade();
      break;
    case 'end_turn':
      sound.turnStart();
      break;
    default:
      sound.click();
  }
  if (prevState.phase !== 'game_over' && nextState.phase === 'game_over') {
    setTimeout(() => sound.victory(), 350);
  }
}

function dispatchAction(playerId, action) {
  if (!app.state) return;
  if (app.mode === 'online-client') {
    sound.click();
    app.net.sendToHost({ type: 'action', playerId, action });
    return;
  }
  const prevSnapshot = {
    phase: app.state.phase,
    barbarians: app.state.barbarians,
  };
  const res = applyAction(app.state, playerId, action);
  if (!res.ok) {
    const acting = getPlayer(app.state, playerId);
    if (acting?.isBot) {
      // Si el bot intentó una acción inválida, forzar avance seguro para no quedarse pegado
      console.warn('Bot action falló:', action, res.error);
      if (app.state.phase === 'main' && !app.state.pending) {
        const endRes = applyAction(app.state, playerId, { type: 'end_turn' });
        if (endRes.ok) {
          syncStateOut();
          renderGame();
          scheduleBotIfNeeded();
        }
      }
      return;
    }
    toast(res.error);
    return;
  }
  playActionSound(action, prevSnapshot, app.state);
  app.actionMode = null;
  app.selectedEdge = null;
  app.selectedVertex = null;
  syncStateOut();
  renderGame();
  scheduleBotIfNeeded();
}

function scheduleBotIfNeeded(minDelay = 650) {
  clearTimeout(app.botTimer);
  if (app.mode === 'online-client' || !app.state || app.state.phase === 'game_over') return;
  const botAct = computeBotAction(app.state);
  if (!botAct) return;
  const delay = app.diceAnimating ? Math.max(minDelay, 2150) : minDelay;
  app.botTimer = setTimeout(() => {
    dispatchAction(botAct.playerId, botAct.action);
  }, delay);
}

// ==================== CONTROLES DEL JUEGO ====================
function getActingPlayer() {
  if (!app.state) return null;
  if (app.mode === 'local') {
    // En modo local, controlas al jugador activo (si es humano)
    return getActivePlayer(app.state);
  }
  return getPlayer(app.state, app.myId);
}

function isMyTurn() {
  const active = getActivePlayer(app.state);
  if (!active) return false;
  if (app.mode === 'local') return !active.isBot;
  return active.id === app.myId;
}

function updateResumeBanner() {
  const banner = $('resume-game-banner');
  if (!banner) return;
  if (!app.state) {
    banner.classList.add('hidden');
    return;
  }
  const active = getActivePlayer(app.state);
  const status = app.state.phase === 'game_over'
    ? 'Partida finalizada'
    : `Turno ${app.state.turnNumber} · ${active?.name || ''} · ${app.state.config.scenarioName}`;
  $('resume-game-info').textContent = status;
  banner.classList.remove('hidden');
}

function enterGameScreen() {
  app.lastBoardKey = '';
  app.lastHandKey = '';
  app.lastLogLen = -1;
  $('resume-game-banner')?.classList.add('hidden');
  $('lobby-screen').classList.remove('active');
  $('game-screen').classList.add('active');
  app.viewTransform = { zoom: 1, panX: 0, panY: 0 };
  if (window.innerWidth <= 780) {
    $('side-drawer')?.classList.add('collapsed');
  }
  renderGame();
  scheduleBotIfNeeded();
}

function bindGameEvents() {
  $('btn-menu').addEventListener('click', () => {
    $('game-screen').classList.remove('active');
    $('lobby-screen').classList.add('active');
    updateResumeBanner();
  });

  $('btn-resume-game')?.addEventListener('click', () => {
    if (!app.state) return;
    sound.click();
    enterGameScreen();
  });

  $('btn-abandon-game')?.addEventListener('click', () => {
    clearTimeout(app.botTimer);
    app.net?.destroy();
    app.net = null;
    app.state = null;
    app.lastDiceSignature = null;
    $('waiting-room').classList.add('hidden');
    updateResumeBanner();
  });

  $('btn-zoom-in').addEventListener('click', () => { app.viewTransform.zoom = Math.min(2.8, app.viewTransform.zoom * 1.18); applyViewTransformFast(); });
  $('btn-zoom-out').addEventListener('click', () => { app.viewTransform.zoom = Math.max(0.55, app.viewTransform.zoom / 1.18); applyViewTransformFast(); });
  $('btn-zoom-reset').addEventListener('click', () => { app.viewTransform = { zoom: 1, panX: 0, panY: 0 }; applyViewTransformFast(); });

  $('btn-rules').addEventListener('click', openCostsModal);
  $('modal-close').addEventListener('click', closeModal);

  const btnSound = $('btn-sound');
  if (btnSound) {
    const syncSoundIcon = () => {
      const m = sound.isMuted();
      btnSound.textContent = m ? '🔇' : '🔊';
      btnSound.title = m ? 'Sonido silenciado (clic para activar)' : 'Sonido activado (clic para silenciar)';
    };
    syncSoundIcon();
    btnSound.addEventListener('click', () => {
      sound.toggleMute();
      syncSoundIcon();
    });
  }

  const btnDrawer = $('btn-toggle-drawer');
  const drawer = $('side-drawer');
  if (btnDrawer && drawer) {
    btnDrawer.addEventListener('click', () => {
      sound.click();
      drawer.classList.toggle('collapsed');
    });
  }

  // Panel derecho tabs
  document.querySelectorAll('.panel-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.panel-tab').forEach(t => t.classList.toggle('active', t === tab));
      document.querySelectorAll('.panel-body').forEach(b => b.classList.toggle('active', b.id === `panel-${tab.dataset.panel}`));
    });
  });

  // Chat
  $('chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('chat-input').value.trim();
    if (!text) return;
    $('chat-input').value = '';
    const me = getActingPlayer() || { name: 'Jugador' };
    const msg = { name: me.name, text, time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) };
    if (app.mode === 'online-client') {
      app.net.sendToHost({ type: 'chat', msg });
    } else {
      app.chat.push(msg);
      if (app.mode === 'online-host') app.net.broadcast({ type: 'chat', msg });
      renderChat();
    }
  });

  // Botones de acción
  $('btn-roll').addEventListener('click', () => {
    const me = getActingPlayer();
    if (me) dispatchAction(me.id, { type: 'roll_dice' });
  });
  $('btn-end-turn').addEventListener('click', () => {
    const me = getActingPlayer();
    if (me) dispatchAction(me.id, { type: 'end_turn' });
  });
  $('btn-cancel-mode').addEventListener('click', () => {
    app.actionMode = null;
    app.selectedEdge = null;
    app.selectedVertex = null;
    renderGame();
  });

  const modeActions = ['build_road', 'build_ship', 'move_ship', 'build_settlement', 'build_city', 'build_wall', 'recruit_knight'];
  for (const act of modeActions) {
    const btn = document.querySelector(`[data-action="${act}"]`);
    if (!btn) continue;
    btn.addEventListener('click', () => {
      if (act === 'move_ship') {
        app.actionMode = app.actionMode === 'move_ship_from' ? null : 'move_ship_from';
      } else {
        app.actionMode = app.actionMode === act ? null : act;
      }
      app.selectedEdge = null;
      app.selectedVertex = null;
      renderGame();
    });
  }

  $('btn-buy-dev').addEventListener('click', () => {
    const me = getActingPlayer();
    if (me) dispatchAction(me.id, { type: 'buy_dev' });
  });
  $('btn-knight-menu').addEventListener('click', openKnightMenuModal);
  $('btn-trade').addEventListener('click', openTradeModal);
}

function applyViewTransformFast() {
  const svg = $('board-svg');
  if (!svg) return;
  const { zoom = 1, panX = 0, panY = 0 } = app.viewTransform;
  // translate3d sobre el <svg> usa textura GPU pura (60fps reales en Android e iOS sin re-rasterizar SVG!)
  svg.style.transform = `translate3d(${panX.toFixed(1)}px, ${panY.toFixed(1)}px, 0) scale(${zoom.toFixed(3)})`;
}

function bindBoardPanZoom() {
  const stage = $('board-stage');
  let dragging = false, sx = 0, sy = 0, ox = 0, oy = 0;
  let pinchDist = null, pinchZoom = 1;
  let rafId = null;

  const scheduleTransform = () => {
    if (rafId !== null) return;
    rafId = requestAnimationFrame(() => {
      rafId = null;
      applyViewTransformFast();
    });
  };

  const getTouchDist = (t) => {
    const dx = t[0].clientX - t[1].clientX;
    const dy = t[0].clientY - t[1].clientY;
    return Math.hypot(dx, dy);
  };

  stage.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') return;
    if (e.target.closest('.edge-slot, .vertex-slot, .hex-clickable')) return;
    dragging = true;
    sx = e.clientX; sy = e.clientY;
    ox = app.viewTransform.panX; oy = app.viewTransform.panY;
  });
  window.addEventListener('pointermove', (e) => {
    if (!dragging || e.pointerType === 'touch') return;
    const scale = 0.85;
    app.viewTransform.panX = ox + (e.clientX - sx) * scale;
    app.viewTransform.panY = oy + (e.clientY - sy) * scale;
    scheduleTransform();
  });
  window.addEventListener('pointerup', () => { dragging = false; });

  // Gestos táctiles ultra fluidos: solo actualiza transform GPU sin reconstruir el SVG
  stage.addEventListener('touchstart', (e) => {
    if (e.touches.length === 2) {
      dragging = false;
      pinchDist = getTouchDist(e.touches);
      pinchZoom = app.viewTransform.zoom;
    } else if (e.touches.length === 1) {
      if (e.target.closest('.edge-slot, .vertex-slot, .hex-clickable')) return;
      dragging = true;
      sx = e.touches[0].clientX; sy = e.touches[0].clientY;
      ox = app.viewTransform.panX; oy = app.viewTransform.panY;
    }
  }, { passive: true });

  stage.addEventListener('touchmove', (e) => {
    if (e.touches.length === 2 && pinchDist) {
      e.preventDefault();
      const d = getTouchDist(e.touches);
      app.viewTransform.zoom = Math.max(0.55, Math.min(2.8, pinchZoom * (d / pinchDist)));
      scheduleTransform();
    } else if (e.touches.length === 1 && dragging) {
      e.preventDefault();
      const scale = 1.05;
      app.viewTransform.panX = ox + (e.touches[0].clientX - sx) * scale;
      app.viewTransform.panY = oy + (e.touches[0].clientY - sy) * scale;
      scheduleTransform();
    }
  }, { passive: false });

  stage.addEventListener('touchend', () => {
    dragging = false;
    pinchDist = null;
  });

  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    app.viewTransform.zoom = Math.max(0.55, Math.min(2.8, app.viewTransform.zoom * factor));
    scheduleTransform();
  }, { passive: false });
}

// ==================== CÁLCULO DE SLOTS INTERACTIVOS ====================
function getInteractiveContext() {
  const s = app.state;
  const ctx = {
    validVertices: [],
    validEdges: [],
    validHexes: [],
    selectedEdge: app.selectedEdge,
    selectedVertex: app.selectedVertex,
    prompt: null,
  };
  if (!s || s.phase === 'game_over') return ctx;
  const me = getActingPlayer();
  const mine = isMyTurn();

  if (!me || !mine) return ctx;

  if (s.phase === 'setup_settlement') {
    ctx.validVertices = getValidSettlementVertices(s, me.id, true);
    ctx.prompt = s.config.ck && s.setupStep >= s.players.length
      ? 'Coloca tu CIUDAD inicial (2.ª ronda)'
      : 'Coloca tu poblado inicial';
    return ctx;
  }

  if (s.phase === 'setup_road') {
    const vid = s.lastSetupVertex;
    const roads = getValidRoadEdges(s, me.id, vid);
    const ships = s.config.seafarers ? getValidShipEdges(s, me.id, vid) : [];
    ctx.validEdges = s.config.seafarers
      ? (app.setupEdgeKind === 'ship' ? ships : roads)
      : roads;
    ctx.prompt = s.config.seafarers
      ? 'Elige tipo y coloca:'
      : 'Coloca tu carretera inicial';
    ctx.showEdgeSwitch = s.config.seafarers && roads.length > 0 && ships.length > 0;
    return ctx;
  }

  if (s.pending?.type === 'robber') {
    const land = Object.values(s.board.hexMap)
      .filter(h => !h.hidden && isLandTerrain(h.terrain) && h.id !== s.robberHex)
      .map(h => h.id);
    const sea = s.config.seafarers
      ? Object.values(s.board.hexMap).filter(h => h.terrain === 'ocean' && h.id !== s.pirateHex).map(h => h.id)
      : [];
    ctx.validHexes = [...land, ...sea];
    ctx.prompt = s.config.seafarers
      ? 'Elige un hexágono de TIERRA (Ladrón) o MAR (Pirata)'
      : 'Elige dónde mover al Ladrón';
    return ctx;
  }

  switch (app.actionMode) {
    case 'build_road':
      ctx.validEdges = getValidRoadEdges(s, me.id);
      ctx.prompt = 'Elige una arista para tu carretera';
      break;
    case 'build_ship':
      ctx.validEdges = getValidShipEdges(s, me.id);
      ctx.prompt = 'Elige una arista costera o marítima para tu barco';
      break;
    case 'move_ship_from':
      ctx.validEdges = getMovableShipEdges(s, me.id);
      ctx.prompt = 'Elige qué barco abierto deseas mover';
      break;
    case 'move_ship_to': {
      const temp = s.ships[app.selectedEdge];
      delete s.ships[app.selectedEdge];
      ctx.validEdges = getValidShipEdges(s, me.id).filter(id => id !== app.selectedEdge);
      s.ships[app.selectedEdge] = temp;
      ctx.prompt = 'Elige el destino del barco';
      break;
    }
    case 'build_settlement':
      ctx.validVertices = getValidSettlementVertices(s, me.id, false);
      ctx.prompt = 'Elige un vértice para tu poblado';
      break;
    case 'build_city':
      ctx.validVertices = getValidCityVertices(s, me.id);
      ctx.prompt = 'Elige un poblado propio para mejorar a Ciudad';
      break;
    case 'build_wall':
      ctx.validVertices = getValidWallVertices(s, me.id);
      ctx.prompt = 'Elige una ciudad propia para construir Muralla';
      break;
    case 'recruit_knight':
      ctx.validVertices = getValidKnightRecruitVertices(s, me.id);
      ctx.prompt = 'Elige un vértice conectado a tu carretera para tu Caballero';
      break;
    case 'move_knight_to':
      ctx.validVertices = getReachableKnightVertices(s, app.selectedVertex);
      ctx.prompt = 'Elige destino para mover tu caballero';
      break;
  }
  return ctx;
}

function handleVertexClick(vid) {
  const s = app.state;
  const me = getActingPlayer();
  if (!me) return;
  if (s.phase === 'setup_settlement') {
    dispatchAction(me.id, { type: 'place_settlement', vertexId: vid });
  } else if (app.actionMode === 'build_settlement') {
    dispatchAction(me.id, { type: 'build_settlement', vertexId: vid });
  } else if (app.actionMode === 'build_city') {
    dispatchAction(me.id, { type: 'build_city', vertexId: vid });
  } else if (app.actionMode === 'build_wall') {
    dispatchAction(me.id, { type: 'build_wall', vertexId: vid });
  } else if (app.actionMode === 'recruit_knight') {
    dispatchAction(me.id, { type: 'recruit_knight', vertexId: vid });
  } else if (app.actionMode === 'move_knight_to' && app.selectedVertex) {
    dispatchAction(me.id, { type: 'move_knight', fromVertexId: app.selectedVertex, toVertexId: vid });
  }
}

function handleEdgeClick(eid) {
  const s = app.state;
  const me = getActingPlayer();
  if (!me) return;
  if (s.phase === 'setup_road') {
    const e = s.board.edges[eid];
    const kind = !s.config.seafarers ? 'road' : (e.isOpenSea ? 'ship' : (!e.canShip ? 'road' : app.setupEdgeKind));
    dispatchAction(me.id, { type: 'place_edge', edgeId: eid, kind });
  } else if (app.actionMode === 'build_road') {
    dispatchAction(me.id, { type: 'build_road', edgeId: eid });
  } else if (app.actionMode === 'build_ship') {
    dispatchAction(me.id, { type: 'build_ship', edgeId: eid });
  } else if (app.actionMode === 'move_ship_from') {
    app.selectedEdge = eid;
    app.actionMode = 'move_ship_to';
    renderGame();
  } else if (app.actionMode === 'move_ship_to' && app.selectedEdge) {
    dispatchAction(me.id, { type: 'move_ship', fromEdgeId: app.selectedEdge, toEdgeId: eid });
  }
}

function handleHexClick(hexId) {
  const s = app.state;
  const me = getActingPlayer();
  if (!me || s.pending?.type !== 'robber') return;
  const h = s.board.hexMap[hexId];
  const targetType = h.terrain === 'ocean' ? 'pirate' : 'robber';
  const victims = targetType === 'pirate'
    ? getPirateVictims(s, me, hexId)
    : getRobberVictims(s, me, hexId);

  if (victims.length > 1) {
    openStealModal(hexId, targetType, victims);
  } else {
    dispatchAction(me.id, { type: 'move_robber', hexId, targetType, stealFrom: victims[0] || null });
  }
}

// ==================== RENDER COMPLETO ====================
function renderBoardOnly(force = false) {
  if (!app.state) return;
  const ctx = getInteractiveContext();
  const s = app.state;
  const boardKey = `${s.log.length}|${ctx.validEdges.length}|${ctx.validVertices.length}|${ctx.validHexes.length}|${app.actionMode}|${app.selectedEdge}|${app.selectedVertex}|${app.setupEdgeKind}|${s.phase}|${s.activePlayerIndex}`;
  if (force || boardKey !== app.lastBoardKey) {
    app.lastBoardKey = boardKey;
    const svg = $('board-svg');
    renderBoard(svg, app.state, {
      ...ctx,
      viewTransform: app.viewTransform,
      onVertexClick: handleVertexClick,
      onEdgeClick: handleEdgeClick,
      onHexClick: handleHexClick,
    });
    applyViewTransformFast();
  }
  const promptEl = $('board-prompt');
  if (ctx.prompt) {
    if (ctx.showEdgeSwitch) {
      promptEl.classList.add('interactive');
      promptEl.innerHTML = `
        <span>${escapeHtml(ctx.prompt)}</span>
        <span class="edge-kind-switch">
          <button type="button" class="edge-kind-btn${app.setupEdgeKind === 'road' ? ' active' : ''}" data-kind="road">🛤️ Camino</button>
          <button type="button" class="edge-kind-btn${app.setupEdgeKind === 'ship' ? ' active' : ''}" data-kind="ship">⛵ Barco</button>
        </span>
      `;
      promptEl.querySelectorAll('.edge-kind-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          sound.click();
          app.setupEdgeKind = btn.dataset.kind;
          renderBoardOnly();
        });
      });
    } else {
      promptEl.classList.remove('interactive');
      promptEl.textContent = ctx.prompt;
    }
    promptEl.classList.remove('hidden');
  } else {
    promptEl.classList.remove('interactive');
    promptEl.classList.add('hidden');
  }
}

function renderGame() {
  const s = app.state;
  if (!s) return;
  const me = getActingPlayer();
  const active = getActivePlayer(s);
  const mine = isMyTurn();

  // Badges superiores
  const badges = [];
  if (s.config.seafarers) badges.push('⚓ Navegantes');
  if (s.config.ck) badges.push('⚔️ C&K');
  $('hud-badges').innerHTML = badges.map(b => `<span class="badge">${b}</span>`).join('');

  // Flota bárbara
  $('barbarian-track').classList.toggle('hidden', !s.config.ck);
  if (s.config.ck) {
    const pips = [];
    for (let i = 1; i <= 7; i++) {
      pips.push(`<span class="barb-pip${i <= s.barbarians ? ' filled' : ''}"></span>`);
    }
    $('barbarian-pips').innerHTML = pips.join('');
    $('barbarian-strength').textContent = `⚔ ${getActiveKnightStrength(s)} / 🏰 ${getTotalCitiesCount(s)}`;
  }

  // Turn banner & dados
  $('turn-banner').textContent = s.phase === 'game_over'
    ? `🏆 Ganó ${getPlayer(s, s.winnerId)?.name || ''}`
    : `Turno ${s.turnNumber} · ${active.name}${mine ? ' (Tú)' : ''}`;
  // Disparar animación central de dados si hubo una nueva tirada
  let startedRollAnim = false;
  if (s.dice.white !== null && s.dice.red !== null) {
    const sig = `${s.turnNumber}-${s.activePlayerIndex}-${s.dice.white}-${s.dice.red}-${s.dice.event?.id || ''}`;
    if (sig !== app.lastDiceSignature) {
      app.lastDiceSignature = sig;
      startedRollAnim = true;
      showDiceRollOverlay(active, s.dice, s.config.ck);
    }
  }

  // Mientras los dados siguen girando, no spoilear el resultado en el HUD superior
  if (app.diceAnimating) {
    $('die-white').textContent = '?';
    $('die-red').textContent = '?';
    $('die-event').classList.toggle('hidden', !s.config.ck);
    $('die-event').textContent = '🎲';
  } else {
    $('die-white').textContent = s.dice.white ?? '-';
    $('die-red').textContent = s.dice.red ?? '-';
    $('die-event').classList.toggle('hidden', !s.config.ck);
    $('die-event').textContent = s.dice.event ? s.dice.event.icon : '-';
  }

  // Panel de jugadores
  const pp = $('players-panel');
  pp.innerHTML = '';
  for (const p of s.players) {
    const vp = getPlayerVPs(s, p, p.id === me?.id || s.phase === 'game_over');
    const card = document.createElement('div');
    card.className = 'player-card' + (p.id === active.id ? ' active-turn' : '');
    card.style.borderLeftColor = p.colorHex;
    const tags = [];
    if (s.longestRouteOwner === p.id) tags.push('🛤️ Ruta');
    if (!s.config.ck && s.largestArmyOwner === p.id) tags.push('⚔️ Ejército');
    if (p.defenderVPs > 0) tags.push(`🛡️ +${p.defenderVPs}`);
    if (p.bonusIslandVPs > 0) tags.push(`🏝️ +${p.bonusIslandVPs}`);
    const initial = (p.name || 'J').trim().charAt(0).toUpperCase();
    card.innerHTML = `
      <div class="player-card-top">
        <span style="display:flex;align-items:center;min-width:0">
          <span class="cu-avatar" style="background:${p.colorHex}">${p.isBot ? '🤖' : escapeHtml(initial)}</span>
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(p.name)}</span>
        </span>
        <span class="player-vp">${vp}/${s.config.targetVP}</span>
      </div>
      <div class="player-stats">
        <span>🃏 ${totalCards(p.hand)}</span>
        <span>🛣️ ${p.longestRouteLen}</span>
        ${tags.map(t => `<span>${t}</span>`).join('')}
      </div>
    `;
    pp.appendChild(card);
  }

  // Mejoras de ciudad C&K
  $('city-improvements-panel').classList.toggle('hidden', !s.config.ck);
  if (s.config.ck && me) {
    const trk = $('improvements-tracks');
    trk.innerHTML = '';
    for (const [key, info] of Object.entries(CK_TRACKS)) {
      const lvl = me.tracks[key] || 0;
      const cost = Math.max(1, lvl + 1 - (me.craneDiscount && lvl > 0 ? 1 : 0));
      const row = document.createElement('div');
      row.className = 'track-row';
      const canUp = mine && s.phase === 'main' && !s.pending && lvl < 5 && me.hand[info.commodity] >= cost
        && Object.values(s.buildings).some(b => b.owner === me.id && b.type === 'city');
      row.innerHTML = `
        <div class="track-row-top">
          <span>${info.icon} ${info.name} (Nv.${lvl})</span>
          <button class="btn btn-sm btn-secondary" ${canUp ? '' : 'disabled'} data-track="${key}">+${lvl < 5 ? `${cost}${GOOD_META[info.commodity].icon}` : 'MAX'}</button>
        </div>
        <div class="track-pips">
          ${[1,2,3,4,5].map(n => `<span class="track-pip${n <= lvl ? ` on-${key}` : ''}"></span>`).join('')}
        </div>
      `;
      row.querySelector('button').addEventListener('click', () => dispatchAction(me.id, { type: 'upgrade_track', track: key }));
      trk.appendChild(row);
    }
  }

  // Mano de recursos y mercancías
  const rHand = $('resources-hand');
  const cHand = $('commodities-hand');
  $('commodities-divider').classList.toggle('hidden', !s.config.ck);
  cHand.classList.toggle('hidden', !s.config.ck);
  if (me) {
    const handKey = `${me.id}|${ALL_GOODS.map(g => me.hand[g] || 0).join(',')}`;
    if (handKey !== app.lastHandKey) {
      app.lastHandKey = handKey;
      const renderCard = (g, isComm) => {
        const cnt = me.hand[g] || 0;
        return `
          <div class="res-card${isComm ? ' commodity' : ''}${cnt === 0 ? ' empty' : ''}" title="${GOOD_META[g].name}: ${cnt}">
            <span class="res-card-count">${cnt}</span>
            <span class="res-card-icon">${GOOD_META[g].icon}</span>
            <span class="res-card-label">${GOOD_META[g].short}</span>
          </div>
        `;
      };
      rHand.innerHTML = RESOURCES.map(r => renderCard(r, false)).join('');
      if (s.config.ck) {
        cHand.innerHTML = COMMODITIES.map(c => renderCard(c, true)).join('');
      }
    }
  }

  // Botones de acción visibles según expansión
  $('btn-build-ship').classList.toggle('hidden', !s.config.seafarers);
  $('btn-move-ship').classList.toggle('hidden', !s.config.seafarers);
  $('btn-build-wall').classList.toggle('hidden', !s.config.ck);
  $('btn-recruit-knight').classList.toggle('hidden', !s.config.ck);
  $('btn-knight-menu').classList.toggle('hidden', !s.config.ck);
  $('btn-buy-dev').classList.toggle('hidden', s.config.ck);
  $('btn-cancel-mode').classList.toggle('hidden', !app.actionMode);

  const canMain = mine && s.phase === 'main' && !s.pending;
  $('btn-roll').disabled = !(mine && s.phase === 'roll' && !s.pending);
  $('btn-end-turn').disabled = !canMain;
  $('btn-trade').disabled = !canMain;
  $('btn-build-road').disabled = !canMain || !me || (me.freeRoads === 0 && !canAfford(me.hand, COSTS.road));
  $('btn-build-ship').disabled = !canMain || !me || (me.freeRoads === 0 && !canAfford(me.hand, COSTS.ship));
  $('btn-move-ship').disabled = !canMain || !me || me.shipMovedThisTurn || getMovableShipEdges(s, me.id).length === 0;
  $('btn-build-settlement').disabled = !canMain || !me || !canAfford(me.hand, COSTS.settlement);
  $('btn-build-city').disabled = !canMain || !me || !canAfford(me.hand, COSTS.city);
  $('btn-build-wall').disabled = !canMain || !me || !canAfford(me.hand, COSTS.wall);
  $('btn-buy-dev').disabled = !canMain || !me || !canAfford(me.hand, COSTS.dev);
  $('btn-recruit-knight').disabled = !canMain || !me || !canAfford(me.hand, COSTS.knight);
  $('btn-knight-menu').disabled = !canMain || !me || !Object.values(s.knights).some(k => k.owner === me.id);

  document.querySelectorAll('.btn-action').forEach(b => {
    const a = b.dataset.action;
    b.classList.toggle('active', a === app.actionMode || (a === 'move_ship' && app.actionMode?.startsWith('move_ship')));
  });

  // Registro (solo reconstruir cuando llegan nuevas líneas)
  const logEl = $('game-log');
  if (s.log.length !== app.lastLogLen) {
    app.lastLogLen = s.log.length;
    logEl.innerHTML = s.log.slice(-45).map(l => `<div class="log-entry ${l.kind}">${escapeHtml(l.text)}</div>`).join('');
    logEl.scrollTop = logEl.scrollHeight;
  }

  // Cartas de progreso / desarrollo
  renderProgressCards(me);

  // Tablero
  renderBoardOnly();

  // Modales automáticos pendientes (esperar a que terminen de girar los dados)
  if (!startedRollAnim && !app.diceAnimating) {
    checkPendingModals();
  }
}

function renderProgressCards(me) {
  const list = $('progress-cards-list');
  const cards = me?.devCards || [];
  $('progress-count').textContent = String(cards.length);
  list.innerHTML = '';
  if (cards.length === 0) {
    list.innerHTML = '<p class="hint">Aún no tienes cartas de progreso o desarrollo.</p>';
    return;
  }
  for (const c of cards) {
    const el = document.createElement('div');
    el.className = `progress-card ${c.deck || 'base'}`;
    el.innerHTML = `
      <div class="progress-card-title">
        <span>${escapeHtml(c.name)}</span>
      </div>
      <div class="progress-card-desc">${escapeHtml(c.desc)}</div>
    `;
    if (!c.auto && c.type !== 'vp_card' && isMyTurn() && app.state.phase === 'main' && !app.state.pending) {
      const btn = document.createElement('button');
      btn.className = 'btn btn-sm btn-primary';
      btn.textContent = 'Jugar';
      btn.style.marginTop = '4px';
      btn.addEventListener('click', () => playProgressCardUI(c));
      el.appendChild(btn);
    }
    list.appendChild(el);
  }
}

function renderChat() {
  const box = $('chat-messages');
  box.innerHTML = app.chat.map(m => `<div class="log-entry"><strong>${escapeHtml(m.name)}:</strong> ${escapeHtml(m.text)} <span style="color:#64748b;font-size:10px">${m.time}</span></div>`).join('');
  box.scrollTop = box.scrollHeight;
}

// ==================== MODALES ====================
function openModal(title, bodyHtml, footerButtons = [], tag = 'custom') {
  app.modalOpenFor = tag;
  $('modal-title').textContent = title;
  $('modal-body').innerHTML = bodyHtml;
  const f = $('modal-footer');
  f.innerHTML = '';
  for (const b of footerButtons) {
    const btn = document.createElement('button');
    btn.className = `btn ${b.cls || 'btn-secondary'}`;
    btn.textContent = b.label;
    btn.addEventListener('click', b.onClick);
    f.appendChild(btn);
  }
  $('modal-overlay').classList.remove('hidden');
}

function closeModal() {
  app.modalOpenFor = null;
  $('modal-overlay').classList.add('hidden');
}

function checkPendingModals() {
  const s = app.state;
  if (!s) return;

  if (s.phase === 'game_over' && app.modalOpenFor !== 'victory') {
    const w = getPlayer(s, s.winnerId);
    const rows = [...s.players]
      .sort((a, b) => getPlayerVPs(s, b, true) - getPlayerVPs(s, a, true))
      .map(p => `<tr><td>${escapeHtml(p.name)}</td><td><strong>${getPlayerVPs(s, p, true)} PV</strong></td></tr>`).join('');
    openModal(
      `🏆 ¡${w?.name || 'Alguien'} gana!`,
      `<table class="cost-table"><thead><tr><th>Jugador</th><th>Puntos</th></tr></thead><tbody>${rows}</tbody></table>`,
      [{ label: 'Volver al Lobby', cls: 'btn-primary', onClick: () => { closeModal(); $('btn-menu').click(); } }],
      'victory'
    );
    return;
  }

  // Descarte pendiente para mí
  if (s.pending?.type === 'discard') {
    const myDiscard = Object.entries(s.pending.remaining).find(([pid]) => {
      const p = getPlayer(s, pid);
      if (p?.isBot) return false;
      return app.mode === 'local' ? true : pid === app.myId;
    });
    if (myDiscard && app.modalOpenFor !== `discard_${myDiscard[0]}`) {
      openDiscardModal(myDiscard[0], myDiscard[1]);
    }
    return;
  }

  // Elección de oro / acueducto
  if (s.pending?.type === 'gold') {
    const pid = s.pending.queue[0];
    const p = getPlayer(s, pid);
    if (p && !p.isBot && (app.mode === 'local' || pid === app.myId) && app.modalOpenFor !== `gold_${pid}`) {
      openGoldModal(p);
    }
    return;
  }

  // Oferta de comercio recibida
  if (s.tradeOffer && !app.modalOpenFor) {
    const targetOk = app.mode !== 'local' && s.tradeOffer.fromId !== app.myId && (!s.tradeOffer.toId || s.tradeOffer.toId === app.myId);
    if (targetOk) {
      openIncomingTradeModal(s.tradeOffer);
    }
  }
}

function openDiscardModal(pid, need) {
  const p = getPlayer(app.state, pid);
  const picks = {};
  ALL_GOODS.forEach(g => picks[g] = 0);

  const renderBody = () => {
    const sum = Object.values(picks).reduce((a, b) => a + b, 0);
    const items = ALL_GOODS.filter(g => p.hand[g] > 0).map(g => `
      <div class="trade-item">
        <div>${GOOD_META[g].icon} ${GOOD_META[g].short} (${p.hand[g]})</div>
        <div class="trade-stepper">
          <button type="button" data-g="${g}" data-d="-1">−</button>
          <strong>${picks[g]}</strong>
          <button type="button" data-g="${g}" data-d="1">+</button>
        </div>
      </div>
    `).join('');
    $('modal-body').innerHTML = `<p>${escapeHtml(p.name)}, debes descartar <strong>${need}</strong> cartas (seleccionadas: <strong>${sum}</strong>).</p><div class="trade-grid">${items}</div>`;
    $('modal-body').querySelectorAll('button').forEach(btn => {
      btn.addEventListener('click', () => {
        const g = btn.dataset.g, d = Number(btn.dataset.d);
        picks[g] = Math.max(0, Math.min(p.hand[g], picks[g] + d));
        renderBody();
      });
    });
  };

  openModal(
    'Descartar Cartas (Salió 7)',
    '',
    [{
      label: 'Confirmar Descarte', cls: 'btn-danger',
      onClick: () => {
        closeModal();
        dispatchAction(pid, { type: 'discard', cards: picks });
      },
    }],
    `discard_${pid}`
  );
  renderBody();
}

function openGoldModal(player) {
  const buttonsHtml = RESOURCES.map(r =>
    `<button class="btn btn-secondary" data-res="${r}" style="font-size:16px;padding:12px">${GOOD_META[r].icon} ${GOOD_META[r].name}</button>`
  ).join('');
  openModal(
    `✨ Elige 1 recurso (${player.name})`,
    `<p>Producción de Río de Oro o Acueducto:</p><div style="display:flex;flex-wrap:wrap;gap:8px">${buttonsHtml}</div>`,
    [],
    `gold_${player.id}`
  );
  $('modal-body').querySelectorAll('button').forEach(b => {
    b.addEventListener('click', () => {
      closeModal();
      dispatchAction(player.id, { type: 'choose_gold', resource: b.dataset.res });
    });
  });
}

function openStealModal(hexId, targetType, victims) {
  const me = getActingPlayer();
  const btns = victims.map(vid => {
    const p = getPlayer(app.state, vid);
    return `<button class="btn btn-secondary" data-v="${vid}">${escapeHtml(p.name)} (${totalCards(p.hand)} cartas)</button>`;
  }).join('');
  openModal('¿A quién robar?', `<div style="display:flex;flex-direction:column;gap:8px">${btns}</div>`, [], 'steal');
  $('modal-body').querySelectorAll('button').forEach(b => {
    b.addEventListener('click', () => {
      closeModal();
      dispatchAction(me.id, { type: 'move_robber', hexId, targetType, stealFrom: b.dataset.v });
    });
  });
}

function openKnightMenuModal() {
  const me = getActingPlayer();
  const entries = Object.entries(app.state.knights).filter(([, k]) => k.owner === me.id);
  const rows = entries.map(([vid, k]) => `
    <div class="progress-card" style="flex-direction:row;justify-content:space-between;align-items:center">
      <div><strong>Caballero Nv.${k.level}</strong> (${k.active ? 'Activo' : 'Inactivo'})</div>
      <div style="display:flex;gap:6px">
        ${!k.active ? `<button class="btn btn-sm btn-gold" data-act="activate" data-v="${vid}">Activar (1🌾)</button>` : ''}
        ${k.level < 3 ? `<button class="btn btn-sm btn-secondary" data-act="promote" data-v="${vid}">Promover</button>` : ''}
        ${k.active ? `<button class="btn btn-sm btn-primary" data-act="move" data-v="${vid}">Mover</button>` : ''}
      </div>
    </div>
  `).join('');
  openModal('Acciones de Caballeros', rows || '<p>No tienes caballeros.</p>', [{ label: 'Cerrar', onClick: closeModal }], 'knights');
  $('modal-body').querySelectorAll('button').forEach(btn => {
    btn.addEventListener('click', () => {
      const vid = btn.dataset.v;
      const act = btn.dataset.act;
      closeModal();
      if (act === 'activate') dispatchAction(me.id, { type: 'activate_knight', vertexId: vid });
      else if (act === 'promote') dispatchAction(me.id, { type: 'promote_knight', vertexId: vid });
      else if (act === 'move') {
        app.selectedVertex = vid;
        app.actionMode = 'move_knight_to';
        renderGame();
      }
    });
  });
}

function playProgressCardUI(card) {
  const me = getActingPlayer();
  if (['monopoly', 'resource_monopoly', 'trade_monopoly'].includes(card.type)) {
    const pool = card.type === 'trade_monopoly' ? COMMODITIES : RESOURCES;
    const btns = pool.map(g => `<button class="btn btn-secondary" data-g="${g}">${GOOD_META[g].icon} ${GOOD_META[g].name}</button>`).join('');
    openModal(card.name, `<p>Elige el tipo a robar:</p><div style="display:flex;flex-wrap:wrap;gap:8px">${btns}</div>`, [], 'play_card');
    $('modal-body').querySelectorAll('button').forEach(b => {
      b.addEventListener('click', () => {
        closeModal();
        dispatchAction(me.id, { type: 'play_card', cardId: card.id, params: { resource: b.dataset.g } });
      });
    });
  } else {
    dispatchAction(me.id, { type: 'play_card', cardId: card.id, params: {} });
  }
}

function showDiceRollOverlay(player, dice, hasCK) {
  const overlay = $('dice-overlay');
  if (!overlay) return;
  const dw = $('big-die-white');
  const dr = $('big-die-red');
  const de = $('big-die-event');
  const res = $('dice-overlay-result');
  $('dice-overlay-who').textContent = `🎲 ${player?.name || 'Jugador'} tira los dados`;
  de.classList.toggle('hidden', !hasCK);

  clearTimeout(app.diceOverlayTimer);
  clearInterval(app.diceInterval);
  app.diceAnimating = true;
  overlay.classList.remove('hidden');

  const isMobile = window.innerWidth <= 780;
  if (!isMobile) {
    [dw, dr, de].forEach(d => {
      d.classList.remove('tumbling');
      void d.offsetWidth;
      d.classList.add('tumbling');
    });
  }

  // En celular usamos menos repintados para máxima fluidez
  const maxTicks = isMobile ? 3 : 6;
  const tickMs = isMobile ? 110 : 65;
  const eventIcons = ['🏴‍☠️', '🪙', '🛡️', '📚'];
  let ticks = 0;
  res.textContent = '...';
  app.diceInterval = setInterval(() => {
    dw.textContent = String(1 + Math.floor(Math.random() * 6));
    dr.textContent = String(1 + Math.floor(Math.random() * 6));
    if (hasCK) de.textContent = eventIcons[ticks % eventIcons.length];
    ticks++;
    if (ticks >= maxTicks) {
      clearInterval(app.diceInterval);
      app.diceInterval = null;
      app.diceAnimating = false;
      dw.textContent = String(dice.white);
      dr.textContent = String(dice.red);
      if (hasCK) de.textContent = dice.event ? dice.event.icon : '-';
      // Actualizar ahora los dados pequeños del HUD superior
      $('die-white').textContent = String(dice.white);
      $('die-red').textContent = String(dice.red);
      $('die-event').classList.toggle('hidden', !hasCK);
      $('die-event').textContent = dice.event ? dice.event.icon : '-';

      const sum = dice.white + dice.red;
      const parts = [`Total: ${sum}`];
      if (sum === 7) parts.push('⚠️ ¡Ladrón!');
      if (hasCK && dice.event) parts.push(`${dice.event.icon} ${dice.event.label}`);
      res.textContent = parts.join('  ·  ');

      app.diceOverlayTimer = setTimeout(() => {
        overlay.classList.add('hidden');
        checkPendingModals();
        scheduleBotIfNeeded(350);
      }, isMobile ? 1200 : 1550);
    }
  }, tickMs);
}

function openTradeModal() {
  const me = getActingPlayer();
  if (!me) return;
  const goods = app.state.config.ck ? ALL_GOODS : RESOURCES;
  const opponents = app.state.players.filter(p => p.id !== me.id);
  const give = {};
  const want = {};
  goods.forEach(g => { give[g] = 0; want[g] = 0; });
  let tab = 'players';
  let toPlayerId = '';

  const fmtOffer = (obj) => Object.entries(obj).filter(([, v]) => v > 0).map(([g, v]) => `${v}${GOOD_META[g].icon}`).join(' ') || 'nada';

  const renderBody = () => {
    const body = $('modal-body');
    const offerBanner = app.state.tradeOffer ? (() => {
      const o = app.state.tradeOffer;
      const from = getPlayer(app.state, o.fromId);
      const localAcceptBtns = app.mode === 'local'
        ? app.state.players
            .filter(p => p.id !== o.fromId && (!o.toId || o.toId === p.id) && canAfford(p.hand, o.want))
            .map(p => `<button type="button" class="btn btn-sm btn-primary" data-accept-as="${p.id}">Aceptar como ${escapeHtml(p.name)}</button>`)
            .join('')
        : '';
      return `
        <div class="trade-active-banner">
          <div><strong>Oferta activa de ${escapeHtml(from?.name || '')}:</strong> da ${fmtOffer(o.give)} por ${fmtOffer(o.want)}</div>
          <div style="display:flex;flex-wrap:wrap;gap:6px">
            ${localAcceptBtns}
            <button type="button" class="btn btn-sm btn-danger" id="btn-cancel-offer">Cancelar Oferta</button>
          </div>
        </div>
      `;
    })() : '';

    const tabsHtml = `
      <div class="trade-tabs">
        <button type="button" class="trade-tab-btn${tab === 'players' ? ' active' : ''}" data-tab="players">🤝 Con Jugadores</button>
        <button type="button" class="trade-tab-btn${tab === 'bank' ? ' active' : ''}" data-tab="bank">🏦 Banca / Puertos</button>
      </div>
    `;

    if (tab === 'bank') {
      const giveOpts = goods.map(g => {
        const rate = getPlayerTradeRate(app.state, me, g);
        return `<option value="${g}">${GOOD_META[g].icon} ${GOOD_META[g].name} (${rate}:1 · tienes ${me.hand[g]})</option>`;
      }).join('');
      const recvOpts = goods.map(g => `<option value="${g}">${GOOD_META[g].icon} ${GOOD_META[g].name}</option>`).join('');
      body.innerHTML = `${offerBanner}${tabsHtml}
        <div class="card-mini">
          <div class="mini-title">Intercambio con Banca / Puertos / Mercado</div>
          <div class="form-row">
            <div class="form-group"><label>Entregas</label><select id="bank-give">${giveOpts}</select></div>
            <div class="form-group"><label>Recibes (1)</label><select id="bank-recv">${recvOpts}</select></div>
          </div>
          <button type="button" id="btn-do-bank-trade" class="btn btn-gold">Realizar Cambio con Banca</button>
        </div>
      `;
      body.querySelector('#btn-do-bank-trade').addEventListener('click', () => {
        const bg = body.querySelector('#bank-give').value;
        const br = body.querySelector('#bank-recv').value;
        closeModal();
        dispatchAction(me.id, { type: 'bank_trade', give: bg, receive: br });
      });
    } else {
      const targetOpts = `<option value="">Todos los jugadores</option>` + opponents.map(
        p => `<option value="${p.id}"${toPlayerId === p.id ? ' selected' : ''}>${escapeHtml(p.name)}${p.isBot ? ' 🤖' : ''}</option>`
      ).join('');
      const giveItems = goods.map(g => `
        <div class="trade-item">
          <div>${GOOD_META[g].icon} ${GOOD_META[g].short} (${me.hand[g] || 0})</div>
          <div class="trade-stepper">
            <button type="button" data-side="give" data-g="${g}" data-d="-1">−</button>
            <strong>${give[g]}</strong>
            <button type="button" data-side="give" data-g="${g}" data-d="1">+</button>
          </div>
        </div>
      `).join('');
      const wantItems = goods.map(g => `
        <div class="trade-item">
          <div>${GOOD_META[g].icon} ${GOOD_META[g].short}</div>
          <div class="trade-stepper">
            <button type="button" data-side="want" data-g="${g}" data-d="-1">−</button>
            <strong>${want[g]}</strong>
            <button type="button" data-side="want" data-g="${g}" data-d="1">+</button>
          </div>
        </div>
      `).join('');

      body.innerHTML = `${offerBanner}${tabsHtml}
        <div class="form-group">
          <label>¿Con quién quieres comerciar?</label>
          <select id="trade-target">${targetOpts}</select>
        </div>
        <div class="trade-section-label">Ofreces:</div>
        <div class="trade-grid">${giveItems}</div>
        <div class="trade-section-label">Pides a cambio:</div>
        <div class="trade-grid">${wantItems}</div>
        <button type="button" id="btn-send-offer" class="btn btn-gold">🤝 Proponer Intercambio</button>
      `;

      body.querySelector('#trade-target').addEventListener('change', (e) => {
        toPlayerId = e.target.value;
      });
      body.querySelectorAll('.trade-stepper button').forEach(btn => {
        btn.addEventListener('click', () => {
          const g = btn.dataset.g;
          const d = Number(btn.dataset.d);
          if (btn.dataset.side === 'give') {
            give[g] = Math.max(0, Math.min(me.hand[g] || 0, give[g] + d));
          } else {
            want[g] = Math.max(0, Math.min(10, want[g] + d));
          }
          renderBody();
        });
      });
      body.querySelector('#btn-send-offer').addEventListener('click', () => {
        const gSum = Object.values(give).reduce((a, b) => a + b, 0);
        const wSum = Object.values(want).reduce((a, b) => a + b, 0);
        if (gSum === 0 || wSum === 0) {
          return toast('Selecciona al menos 1 carta para ofrecer y 1 para pedir.');
        }
        closeModal();
        dispatchAction(me.id, { type: 'offer_trade', give, want, toPlayerId: toPlayerId || null });
      });
    }

    body.querySelectorAll('.trade-tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        tab = btn.dataset.tab;
        renderBody();
      });
    });
    const cancelBtn = body.querySelector('#btn-cancel-offer');
    if (cancelBtn) {
      cancelBtn.addEventListener('click', () => {
        dispatchAction(me.id, { type: 'cancel_trade' });
        closeModal();
      });
    }
    body.querySelectorAll('[data-accept-as]').forEach(btn => {
      btn.addEventListener('click', () => {
        const accId = btn.dataset.acceptAs;
        closeModal();
        dispatchAction(accId, { type: 'respond_trade', accept: true });
      });
    });
  };

  openModal('Comercio', '', [{ label: 'Cerrar', onClick: closeModal }], 'trade');
  renderBody();
}

function openIncomingTradeModal(offer) {
  const from = getPlayer(app.state, offer.fromId);
  const fmt = (obj) => Object.entries(obj).filter(([,v]) => v > 0).map(([g,v]) => `${v}${GOOD_META[g].icon}`).join(' ');
  openModal(
    `Oferta de ${from?.name || ''}`,
    `<p>Te ofrece: <strong>${fmt(offer.give)}</strong></p><p>Pide: <strong>${fmt(offer.want)}</strong></p>`,
    [
      { label: 'Rechazar', cls: 'btn-ghost', onClick: () => { closeModal(); dispatchAction(app.myId, { type: 'respond_trade', accept: false }); } },
      { label: 'Aceptar', cls: 'btn-primary', onClick: () => { closeModal(); dispatchAction(app.myId, { type: 'respond_trade', accept: true }); } },
    ],
    'incoming_trade'
  );
}

function openCostsModal() {
  const html = `
    <table class="cost-table">
      <thead><tr><th>Construcción / Acción</th><th>Coste</th></tr></thead>
      <tbody>
        <tr><td>Carretera</td><td>1 🌲 · 1 🧱</td></tr>
        <tr><td>Barco (Navegantes)</td><td>1 🌲 · 1 🐑</td></tr>
        <tr><td>Poblado</td><td>1 🌲 · 1 🧱 · 1 🐑 · 1 🌾</td></tr>
        <tr><td>Ciudad</td><td>2 🌾 · 3 ⛰️</td></tr>
        <tr><td>Muralla (C&K)</td><td>2 🧱 (+2 límite al salir 7)</td></tr>
        <tr><td>Caballero (C&K)</td><td>1 🐑 · 1 ⛰️ (Activar: 1 🌾)</td></tr>
        <tr><td>Mejora Ciudad (C&K)</td><td>🪙 / 🧵 / 📜 (Nv.1→5, Metrópolis en 4)</td></tr>
        <tr><td>Carta Desarrollo (Base)</td><td>1 🐑 · 1 🌾 · 1 ⛰️</td></tr>
      </tbody>
    </table>
  `;
  openModal('Costes de Construcción', html, [{ label: 'Entendido', cls: 'btn-primary', onClick: closeModal }], 'costs');
}

function toast(msg) {
  const c = $('toast-container');
  const d = document.createElement('div');
  d.className = 'toast';
  d.textContent = msg;
  c.appendChild(d);
  setTimeout(() => d.remove(), 3400);
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, s => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[s]));
}

init();
