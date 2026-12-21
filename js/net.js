/**
 * Capa de multijugador online P2P usando PeerJS (WebRTC).
 * Modelo: Host autoritativo que ejecuta acciones y difunde el estado serializado.
 */

export function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = 'CTN-';
  for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

export class NetManager {
  constructor(handlers = {}) {
    this.handlers = handlers; // { onMessage, onPeerJoin, onPeerLeave, onError, onOpen }
    this.peer = null;
    this.isHost = false;
    this.roomCode = null;
    this.conns = new Map(); // peerId -> DataConnection (en host)
    this.hostConn = null;   // DataConnection al host (en cliente)
    this.myPeerId = null;
  }

  _ensurePeerJS() {
    if (typeof window.Peer === 'undefined') {
      throw new Error('PeerJS no se cargó. Revisa tu conexión a internet o usa el modo Local / Bots.');
    }
  }

  createRoom(roomCode) {
    this._ensurePeerJS();
    this.destroy();
    this.isHost = true;
    this.roomCode = roomCode.toUpperCase();

    return new Promise((resolve, reject) => {
      const peer = new window.Peer(this.roomCode);
      this.peer = peer;

      peer.on('open', (id) => {
        this.myPeerId = id;
        this.handlers.onOpen?.(id);
        resolve(id);
      });

      peer.on('connection', (conn) => {
        conn.on('open', () => {
          this.conns.set(conn.peer, conn);
          this.handlers.onPeerJoin?.(conn.peer);
        });
        conn.on('data', (data) => {
          this.handlers.onMessage?.(data, conn.peer);
        });
        conn.on('close', () => {
          this.conns.delete(conn.peer);
          this.handlers.onPeerLeave?.(conn.peer);
        });
        conn.on('error', (err) => {
          console.warn('Error de conexión con peer:', err);
        });
      });

      peer.on('error', (err) => {
        this.handlers.onError?.(err);
        reject(err);
      });
    });
  }

  joinRoom(roomCode) {
    this._ensurePeerJS();
    this.destroy();
    this.isHost = false;
    this.roomCode = roomCode.toUpperCase();

    return new Promise((resolve, reject) => {
      const peer = new window.Peer();
      this.peer = peer;

      peer.on('open', (id) => {
        this.myPeerId = id;
        const conn = peer.connect(this.roomCode, { reliable: true });
        this.hostConn = conn;

        conn.on('open', () => {
          this.handlers.onOpen?.(id);
          resolve(id);
        });
        conn.on('data', (data) => {
          this.handlers.onMessage?.(data, this.roomCode);
        });
        conn.on('close', () => {
          this.handlers.onPeerLeave?.(this.roomCode);
        });
        conn.on('error', (err) => {
          this.handlers.onError?.(err);
          reject(err);
        });
      });

      peer.on('error', (err) => {
        this.handlers.onError?.(err);
        reject(err);
      });
    });
  }

  sendToHost(msg) {
    if (this.hostConn?.open) {
      this.hostConn.send(msg);
    }
  }

  broadcast(msg) {
    for (const conn of this.conns.values()) {
      if (conn.open) conn.send(msg);
    }
  }

  sendTo(peerId, msg) {
    const conn = this.conns.get(peerId);
    if (conn?.open) conn.send(msg);
  }

  destroy() {
    for (const conn of this.conns.values()) {
      try { conn.close(); } catch {}
    }
    this.conns.clear();
    if (this.hostConn) {
      try { this.hostConn.close(); } catch {}
      this.hostConn = null;
    }
    if (this.peer) {
      try { this.peer.destroy(); } catch {}
      this.peer = null;
    }
    this.myPeerId = null;
  }
}
