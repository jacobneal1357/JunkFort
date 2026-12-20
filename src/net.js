import { NET_PREFIX, MSG, generateRoomCode } from './config.js?v=3d3';

const TURN_USERNAME = 'e071db3e9aa76b8b2ce012bb';
const TURN_CREDENTIAL = 'rGFdIOwIvWPYy8bU';

const DEFAULT_ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.relay.metered.ca:80' },
  {
    urls: 'turn:global.relay.metered.ca:80',
    username: TURN_USERNAME,
    credential: TURN_CREDENTIAL,
  },
  {
    urls: 'turn:global.relay.metered.ca:80?transport=tcp',
    username: TURN_USERNAME,
    credential: TURN_CREDENTIAL,
  },
  {
    urls: 'turn:global.relay.metered.ca:443',
    username: TURN_USERNAME,
    credential: TURN_CREDENTIAL,
  },
  {
    urls: 'turns:global.relay.metered.ca:443?transport=tcp',
    username: TURN_USERNAME,
    credential: TURN_CREDENTIAL,
  },
];

function getIceServers() {
  if (typeof window !== 'undefined' && Array.isArray(window.JUNKFORT_ICE_SERVERS) && window.JUNKFORT_ICE_SERVERS.length > 0) {
    return window.JUNKFORT_ICE_SERVERS;
  }
  return DEFAULT_ICE_SERVERS;
}

const HOST_MAX_RETRIES = 5;
const CONNECT_TIMEOUT_MS = 22000;
const PING_INTERVAL_MS = 2000;
const PONG_TIMEOUT_MS = 10000;

const sanitizeCode = (raw) =>
  String(raw ?? '')
    .replace(/[^a-zA-Z]/g, '')
    .toUpperCase();

/**
 * Reads `?room=XXXX` from the current URL query string.
 * Strips non-letter characters, uppercases, and returns an exact 4-letter code or `''`.
 */
export function getUrlRoomCode() {
  if (typeof window === 'undefined' || !window.location) return '';
  try {
    const raw = new URLSearchParams(window.location.search).get('room');
    const code = sanitizeCode(raw);
    return code.length === 4 ? code : '';
  } catch {
    return '';
  }
}

export class NetManager {
  /**
   * @param {object} [callbacks]
   * @param {(packet: object) => void} [callbacks.onMessage]
   * @param {(text: string, kind: 'idle'|'connecting'|'waiting'|'connected'|'error') => void} [callbacks.onStatus]
   * @param {(info: { role: 'host'|'guest', roomCode: string, peerId: string }) => void} [callbacks.onConnected]
   * @param {(reason: string) => void} [callbacks.onDisconnected]
   */
  constructor({ onMessage, onStatus, onConnected, onDisconnected } = {}) {
    this._onMessage = typeof onMessage === 'function' ? onMessage : () => {};
    this._onStatus = typeof onStatus === 'function' ? onStatus : () => {};
    this._onConnected = typeof onConnected === 'function' ? onConnected : () => {};
    this._onDisconnected = typeof onDisconnected === 'function' ? onDisconnected : () => {};

    this.role = 'none';
    this.roomCode = '';
    this.connected = false;
    this.peer = null;
    this.conn = null;
    this.rtt = 0;

    this._pingTimer = null;
    this._connectTimer = null;
    this._lastPongAt = 0;
    this._sessionId = 0;
    this._notifiedDisconnect = false;
    this._cancelPending = null;
    this._unloadAttached = false;
    this._beforeUnloadHandler = () => {
      this._cleanupResources(true);
    };
    this._visibilityHandler = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (this.peer && !this.peer.destroyed && this.peer.disconnected) {
        try {
          this.peer.reconnect();
          if (this.role === 'host' && !this.connected) {
            this._emitStatus(`Reconnected room ${this.roomCode} — waiting...`, 'waiting');
          }
        } catch {
          // Ignore transient mobile reconnect errors.
        }
      }
    };
  }

  _emitStatus(text, kind) {
    this._onStatus(text, kind);
  }

  _attachUnload() {
    if (this._unloadAttached || typeof window === 'undefined') return;
    window.addEventListener('beforeunload', this._beforeUnloadHandler);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this._visibilityHandler);
    }
    this._unloadAttached = true;
  }

  _detachUnload() {
    if (!this._unloadAttached || typeof window === 'undefined') return;
    window.removeEventListener('beforeunload', this._beforeUnloadHandler);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this._visibilityHandler);
    }
    this._unloadAttached = false;
  }

  _assertPeerAvailable() {
    if (typeof window === 'undefined' || typeof window.Peer !== 'function') {
      const msg = 'Multiplayer library failed to load — check your connection or try Solo mode.';
      this._emitStatus(msg, 'error');
      throw new Error(msg);
    }
  }

  _formatPeerError(err, role) {
    const type = err?.type || '';
    switch (type) {
      case 'peer-unavailable':
        return 'Room code not found — check the 4 letters!';
      case 'unavailable-id':
        return 'That room code is already in use — try again.';
      case 'network':
        return 'Network lost — check your Wi-Fi or cellular signal.';
      case 'server-error':
        return 'Matchmaking server unreachable — try again shortly.';
      case 'socket-error':
        return 'Connection to matchmaking server dropped.';
      case 'socket-closed':
        return 'Connection to matchmaking server closed.';
      case 'disconnected':
        return 'Disconnected from matchmaking server.';
      case 'browser-incompatible':
        return 'This browser does not support WebRTC multiplayer.';
      case 'webrtc':
        return 'Direct connection failed — try switching Wi-Fi or cellular.';
      case 'ssl-unavailable':
        return 'A secure HTTPS connection is required for multiplayer.';
      case 'invalid-id':
        return 'Invalid room code format.';
      case 'invalid-key':
        return 'Matchmaking configuration error.';
      default:
        if (err?.message) return err.message;
        return role === 'guest'
          ? 'Could not join room — check the code and network.'
          : 'Connection error — please try again.';
    }
  }

  _clearTimers() {
    if (this._pingTimer !== null) {
      clearInterval(this._pingTimer);
      this._pingTimer = null;
    }
    if (this._connectTimer !== null) {
      clearTimeout(this._connectTimer);
      this._connectTimer = null;
    }
  }

  _cleanupResources(isUnload = false, suppressCancel = false) {
    this._sessionId += 1;
    this._clearTimers();

    if (this._cancelPending) {
      const cancel = this._cancelPending;
      this._cancelPending = null;
      if (!isUnload && !suppressCancel) {
        cancel(new Error('Connection cancelled.'));
      }
    }

    const oldConn = this.conn;
    const oldPeer = this.peer;
    this.conn = null;
    this.peer = null;
    this.connected = false;
    this.role = 'none';
    this.roomCode = '';
    this.rtt = 0;
    this._lastPongAt = 0;

    if (oldConn) {
      try {
        if (typeof oldConn.removeAllListeners === 'function') oldConn.removeAllListeners();
        oldConn.close();
      } catch {
        // Ignore close errors during teardown.
      }
    }

    if (oldPeer) {
      try {
        if (typeof oldPeer.removeAllListeners === 'function') oldPeer.removeAllListeners();
        if (!oldPeer.destroyed) oldPeer.destroy();
      } catch {
        // Ignore destroy errors during teardown.
      }
    }

    this._detachUnload();
  }

  _handleRemoteDisconnect(reason, sessionId) {
    if (sessionId !== this._sessionId || this._notifiedDisconnect) return;
    this._notifiedDisconnect = true;
    const message = reason || 'Opponent disconnected.';
    this._cleanupResources(false);
    this._emitStatus(message, 'error');
    this._onDisconnected(message);
  }

  _startHeartbeat(sessionId) {
    if (this._pingTimer !== null) clearInterval(this._pingTimer);
    this._lastPongAt = Date.now();
    this.send(MSG.PING, { pingT: Date.now() });

    this._pingTimer = setInterval(() => {
      if (sessionId !== this._sessionId || !this.connected) {
        clearInterval(this._pingTimer);
        this._pingTimer = null;
        return;
      }

      const elapsed = Date.now() - this._lastPongAt;
      if (elapsed > PONG_TIMEOUT_MS) {
        this._handleRemoteDisconnect('Connection lost (timed out).', sessionId);
        return;
      }

      this.send(MSG.PING, { pingT: Date.now() });
    }, PING_INTERVAL_MS);
  }

  _attachConnection(conn, role, roomCode, peerId, sessionId, hooks = {}) {
    this.conn = conn;
    let opened = false;

    const handleOpen = () => {
      if (sessionId !== this._sessionId || opened) return;
      opened = true;

      if (this._connectTimer !== null) {
        clearTimeout(this._connectTimer);
        this._connectTimer = null;
      }
      if (this._cancelPending) {
        this._cancelPending = null;
      }

      this.connected = true;
      this._notifiedDisconnect = false;
      this._startHeartbeat(sessionId);
      this._emitStatus('Connected!', 'connected');
      this._onConnected({ role, roomCode, peerId });
      if (hooks.onOpen) hooks.onOpen(roomCode);
    };

    conn.on('open', handleOpen);

    // Watch underlying WebRTC ICE state for clearer mobile diagnostics
    try {
      const pc = conn.peerConnection;
      if (pc && typeof pc.addEventListener === 'function') {
        pc.addEventListener('iceconnectionstatechange', () => {
          if (sessionId !== this._sessionId || opened) return;
          const st = pc.iceConnectionState;
          if (st === 'checking') {
            this._emitStatus('Connecting directly...', 'connecting');
          } else if (st === 'failed') {
            const msg = 'Direct link blocked by network — try same Wi-Fi or hotspot!';
            this._cleanupResources(false, true);
            this._emitStatus(msg, 'error');
            if (hooks.onFail) hooks.onFail(new Error(msg));
          }
        });
      }
    } catch {
      // Ignore if PeerJS internal peerConnection is unavailable.
    }

    conn.on('data', (raw) => {
      if (sessionId !== this._sessionId) return;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
      if (typeof raw.type !== 'string') return;

      this._lastPongAt = Date.now();

      if (raw.type === MSG.PING) {
        const pingT = Number.isFinite(raw.pingT)
          ? raw.pingT
          : Number.isFinite(raw.t)
            ? raw.t
            : Date.now();
        this.send(MSG.PONG, { pingT });
        return;
      }

      if (raw.type === MSG.PONG) {
        if (Number.isFinite(raw.pingT)) {
          const sample = Math.max(0, Date.now() - raw.pingT);
          this.rtt = this.rtt > 0 ? Math.round(this.rtt * 0.6 + sample * 0.4) : Math.round(sample);
        }
        return;
      }

      this._onMessage(raw);
    });

    conn.on('close', () => {
      if (sessionId !== this._sessionId) return;
      if (!opened) {
        const msg = 'Connection closed before opening — try again.';
        this._cleanupResources(false, true);
        this._emitStatus(msg, 'error');
        if (hooks.onFail) hooks.onFail(new Error(msg));
        return;
      }
      this._handleRemoteDisconnect('Opponent disconnected.', sessionId);
    });

    conn.on('error', (err) => {
      if (sessionId !== this._sessionId) return;
      const msg = this._formatPeerError(err, role);
      if (!opened) {
        this._cleanupResources(false, true);
        this._emitStatus(msg, 'error');
        if (hooks.onFail) hooks.onFail(new Error(msg));
        return;
      }
      if (!this.conn || !this.conn.open) {
        this._handleRemoteDisconnect(msg, sessionId);
      }
    });

    if (conn.open) {
      handleOpen();
    }
  }

  _openHostPeer(code, sessionId) {
    return new Promise((resolve, reject) => {
      let settled = false;

      const finishReject = (err) => {
        if (settled) return;
        settled = true;
        if (this._connectTimer !== null) {
          clearTimeout(this._connectTimer);
          this._connectTimer = null;
        }
        if (this._cancelPending === onCancel) {
          this._cancelPending = null;
        }
        reject(err);
      };

      const finishResolve = (peer, peerId) => {
        if (settled) return;
        settled = true;
        if (this._connectTimer !== null) {
          clearTimeout(this._connectTimer);
          this._connectTimer = null;
        }
        if (this._cancelPending === onCancel) {
          this._cancelPending = null;
        }
        resolve({ peer, peerId });
      };

      const onCancel = (err) => finishReject(err);
      this._cancelPending = onCancel;

      let peer;
      try {
        peer = new window.Peer(NET_PREFIX + code.toLowerCase(), {
          debug: 1,
          config: { iceServers: getIceServers(), iceCandidatePoolSize: 4 },
        });
      } catch (err) {
        finishReject(err);
        return;
      }

      this.peer = peer;

      peer.on('disconnected', () => {
        if (sessionId !== this._sessionId || peer.destroyed) return;
        try {
          peer.reconnect();
        } catch {
          // Ignore transient signaling reconnect errors.
        }
      });

      this._connectTimer = setTimeout(() => {
        if (sessionId !== this._sessionId || settled) return;
        try {
          if (typeof peer.removeAllListeners === 'function') peer.removeAllListeners();
          if (!peer.destroyed) peer.destroy();
        } catch {
          // Ignore destroy errors.
        }
        if (this.peer === peer) this.peer = null;
        const timeoutErr = new Error('Could not reach matchmaking server — check your connection.');
        timeoutErr.type = 'timeout';
        finishReject(timeoutErr);
      }, CONNECT_TIMEOUT_MS);

      peer.on('open', (peerId) => {
        if (sessionId !== this._sessionId) {
          try {
            if (!peer.destroyed) peer.destroy();
          } catch {
            // Ignore.
          }
          return;
        }
        finishResolve(peer, peerId);
      });

      peer.on('error', (err) => {
        if (sessionId !== this._sessionId) return;
        if (!settled) {
          try {
            if (typeof peer.removeAllListeners === 'function') peer.removeAllListeners();
            if (!peer.destroyed) peer.destroy();
          } catch {
            // Ignore.
          }
          if (this.peer === peer) this.peer = null;
          finishReject(err);
          return;
        }

        // Post-open error: keep an active P2P data channel alive if signaling blips.
        if (this.connected && this.conn && this.conn.open) return;

        const msg = this._formatPeerError(err, 'host');
        if (err?.type === 'network' || err?.type === 'server-error' || err?.type === 'socket-closed') {
          this._emitStatus(msg, 'error');
        }
      });
    });
  }

  /**
   * Hosts a new 2-player room and resolves to the 4-letter uppercase room code once ready.
   * Retries up to 5 times with a fresh code if the requested peer ID is already taken.
   */
  async hostGame(customCode) {
    this._assertPeerAvailable();

    let code;
    if (customCode !== undefined && customCode !== null && String(customCode).trim() !== '') {
      code = sanitizeCode(customCode);
      if (code.length !== 4) {
        const msg = 'Room code must be exactly 4 letters.';
        this._emitStatus(msg, 'error');
        throw new Error(msg);
      }
    } else {
      code = generateRoomCode();
    }

    this._cleanupResources(false);
    this._notifiedDisconnect = false;
    this.role = 'host';
    this.roomCode = code;
    this._attachUnload();

    const sessionId = this._sessionId;
    this._emitStatus('Creating room...', 'connecting');

    let lastErr = null;
    for (let attempt = 0; attempt <= HOST_MAX_RETRIES; attempt += 1) {
      if (sessionId !== this._sessionId) {
        throw new Error('Connection cancelled.');
      }

      this.roomCode = code;
      try {
        const { peer, peerId } = await this._openHostPeer(code, sessionId);
        if (sessionId !== this._sessionId) {
          throw new Error('Connection cancelled.');
        }

        this.role = 'host';
        this.roomCode = code;
        this.peer = peer;

        peer.on('connection', (incomingConn) => {
          if (sessionId !== this._sessionId) {
            try {
              incomingConn.close();
            } catch {
              // Ignore.
            }
            return;
          }

          if (this.connected || (this.conn && this.conn.open)) {
            try {
              incomingConn.close();
            } catch {
              // Ignore extra player connection.
            }
            return;
          }

          if (this.conn && this.conn !== incomingConn) {
            try {
              if (typeof this.conn.removeAllListeners === 'function') this.conn.removeAllListeners();
              this.conn.close();
            } catch {
              // Ignore stale half-open connection cleanup.
            }
          }

          this._emitStatus('Player joining...', 'connecting');
          this._attachConnection(incomingConn, 'host', code, peerId, sessionId);
        });

        peer.on('close', () => {
          if (sessionId !== this._sessionId) return;
          if (this.connected) {
            this._handleRemoteDisconnect('Host connection closed.', sessionId);
          }
        });

        this._emitStatus(`Waiting for opponent (${code})...`, 'waiting');
        return code;
      } catch (err) {
        lastErr = err;
        if (sessionId !== this._sessionId) {
          throw new Error('Connection cancelled.');
        }
        if (err?.type === 'unavailable-id' && attempt < HOST_MAX_RETRIES) {
          code = generateRoomCode();
          continue;
        }
        const msg = this._formatPeerError(err, 'host');
        this._cleanupResources(false);
        this._emitStatus(msg, 'error');
        throw new Error(msg);
      }
    }

    const msg = this._formatPeerError(lastErr, 'host');
    this._cleanupResources(false);
    this._emitStatus(msg, 'error');
    throw new Error(msg);
  }

  /**
   * Joins an existing 4-letter room code as the guest player.
   */
  async joinGame(rawCode) {
    this._assertPeerAvailable();

    const code = sanitizeCode(rawCode);
    if (code.length !== 4) {
      const msg = 'Enter a 4-letter room code!';
      this._emitStatus(msg, 'error');
      throw new Error(msg);
    }

    this._cleanupResources(false);
    this._notifiedDisconnect = false;
    this.role = 'guest';
    this.roomCode = code;
    this._attachUnload();

    const sessionId = this._sessionId;
    this._emitStatus(`Joining ${code}...`, 'connecting');

    return new Promise((resolve, reject) => {
      let settled = false;

      const finishReject = (err) => {
        if (settled) return;
        settled = true;
        if (this._connectTimer !== null) {
          clearTimeout(this._connectTimer);
          this._connectTimer = null;
        }
        if (this._cancelPending === onCancel) {
          this._cancelPending = null;
        }
        reject(err);
      };

      const finishResolve = (val) => {
        if (settled) return;
        settled = true;
        if (this._connectTimer !== null) {
          clearTimeout(this._connectTimer);
          this._connectTimer = null;
        }
        if (this._cancelPending === onCancel) {
          this._cancelPending = null;
        }
        resolve(val);
      };

      const onCancel = (err) => finishReject(err);
      this._cancelPending = onCancel;

      let peer;
      try {
        peer = new window.Peer({
          debug: 1,
          config: { iceServers: getIceServers(), iceCandidatePoolSize: 4 },
        });
      } catch (err) {
        const msg = this._formatPeerError(err, 'guest');
        this._cleanupResources(false, true);
        this._emitStatus(msg, 'error');
        finishReject(new Error(msg));
        return;
      }

      this.peer = peer;

      peer.on('disconnected', () => {
        if (sessionId !== this._sessionId || peer.destroyed || settled) return;
        try {
          peer.reconnect();
        } catch {
          // Ignore transient reconnect errors.
        }
      });

      this._connectTimer = setTimeout(() => {
        if (sessionId !== this._sessionId || settled) return;
        const msg = 'Timed out — make sure the Host tab stays open (or try same Wi-Fi)!';
        this._cleanupResources(false, true);
        this._emitStatus(msg, 'error');
        finishReject(new Error(msg));
      }, CONNECT_TIMEOUT_MS);

      peer.on('open', (myPeerId) => {
        if (sessionId !== this._sessionId || settled) return;

        let conn;
        try {
          conn = peer.connect(NET_PREFIX + code.toLowerCase(), {
            reliable: true,
            serialization: 'json',
          });
        } catch (err) {
          const msg = this._formatPeerError(err, 'guest');
          this._cleanupResources(false, true);
          this._emitStatus(msg, 'error');
          finishReject(new Error(msg));
          return;
        }

        if (!conn) {
          const msg = 'Could not open data channel to host.';
          this._cleanupResources(false, true);
          this._emitStatus(msg, 'error');
          finishReject(new Error(msg));
          return;
        }

        this._attachConnection(conn, 'guest', code, myPeerId, sessionId, {
          onOpen: finishResolve,
          onFail: finishReject,
        });
      });

      peer.on('error', (err) => {
        if (sessionId !== this._sessionId) return;
        if (!settled) {
          const msg = this._formatPeerError(err, 'guest');
          this._cleanupResources(false, true);
          this._emitStatus(msg, 'error');
          finishReject(new Error(msg));
          return;
        }

        if (this.connected && this.conn && this.conn.open) return;

        const msg = this._formatPeerError(err, 'guest');
        if (err?.type === 'network' || err?.type === 'server-error' || err?.type === 'socket-closed') {
          this._emitStatus(msg, 'error');
        }
      });

      peer.on('close', () => {
        if (sessionId !== this._sessionId) return;
        if (this.connected) {
          this._handleRemoteDisconnect('Disconnected from host.', sessionId);
        }
      });
    });
  }

  /**
   * Sends a typed JSON packet over the active data channel.
   * Returns `true` if sent, `false` otherwise.
   */
  send(type, payload = {}) {
    if (!this.conn || !this.conn.open || typeof type !== 'string') return false;
    const body = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
    try {
      this.conn.send({ ...body, type, t: Date.now() });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Builds a shareable URL containing `?room=CODE`.
   */
  getShareUrl(code = this.roomCode) {
    const clean = sanitizeCode(code);
    if (typeof window === 'undefined' || !window.location) {
      return clean ? `?room=${encodeURIComponent(clean)}` : '';
    }
    const base = `${window.location.origin}${window.location.pathname}`;
    return clean ? `${base}?room=${encodeURIComponent(clean)}` : base;
  }

  getUrlRoomCode() {
    return getUrlRoomCode();
  }

  isHost() {
    return this.role === 'host';
  }

  disconnect() {
    this._notifiedDisconnect = false;
    this._cleanupResources(false);
    this._emitStatus('Disconnected', 'idle');
  }

  destroy() {
    this.disconnect();
  }
}
