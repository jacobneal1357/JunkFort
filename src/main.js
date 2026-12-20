import { NetManager, getUrlRoomCode } from './net.js?v=3d3';
import { GameEngine } from './engine.js?v=3d3';
import { InputUI } from './ui.js?v=3d3';
import { SoundFX } from './audio.js';
import { MATCH_PHASES, WEAPONS, MSG, DASH_COOLDOWN } from './config.js?v=3d3';

const $ = (id) => document.getElementById(id);

// Core DOM references
const canvas = $('game-canvas');
const lobbyScreen = $('lobby-screen');
const lobbyActions = $('lobby-actions');
const btnHost = $('btn-host');
const btnJoinOpen = $('btn-join-open');
const btnSolo = $('btn-solo');
const btnLobbyMute = $('btn-lobby-mute');

const hostPanel = $('host-panel');
const roomCodeDisplay = $('room-code-display');
const btnCopyLink = $('btn-copy-link');
const hostStatus = $('host-status');
const btnHostCancel = $('btn-host-cancel');

const joinPanel = $('join-panel');
const roomCodeInput = $('room-code-input');
const btnJoinSubmit = $('btn-join-submit');
const joinStatus = $('join-status');
const btnJoinCancel = $('btn-join-cancel');
const lobbyToast = $('lobby-toast');

const hudLayer = $('hud-layer');
const hudPhase = $('hud-phase');
const hudTimer = $('hud-timer');
const hudMyKos = $('hud-my-kos');
const hudOppKos = $('hud-opp-kos');
const hudScrap = $('hud-scrap');
const hudWeapon = $('hud-weapon');
const hudMutator = $('hud-mutator');
const hudConn = $('hud-conn');
const btnMute = $('btn-mute');
const btnLeave = $('btn-leave');
const comicBanner = $('comic-banner');
const bannerTitle = $('banner-title');
const bannerSub = $('banner-sub');

const gameControls = $('game-controls');

const gameoverScreen = $('gameover-screen');
const gameoverTitle = $('gameover-title');
const gameoverReason = $('gameover-reason');
const gameoverStats = $('gameover-stats');
const btnRematch = $('btn-rematch');
const btnGameoverLobby = $('btn-gameover-lobby');
const rematchStatus = $('rematch-status');

// App state
let currentMode = 'lobby'; // 'lobby' | 'solo' | 'multi'
let localRole = null; // 'host' | 'guest' | null
let localRematchWanted = false;
let remoteRematchWanted = false;
let toastTimer = null;
let bannerTimer = null;
let hudCache = {};
let lastPhase = MATCH_PHASES.LOBBY;
let lastMutatorId = null;
let lastPointerDownTime = 0;

// Instantiate sound first so engine & UI can reference it
const sfx = new SoundFX();
let ui = null;
let engine = null;

// --- Utility helpers ---
function setText(el, key, value) {
  if (!el) return;
  const str = String(value);
  if (hudCache[key] !== str) {
    hudCache[key] = str;
    el.textContent = str;
  }
}

function showToast(message, durationMs = 2400) {
  if (!lobbyToast) return;
  lobbyToast.textContent = message;
  lobbyToast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    lobbyToast.classList.add('hidden');
  }, durationMs);
}

function setStatusPill(el, text, tone = '') {
  if (!el) return;
  el.textContent = text;
  el.classList.remove('is-ok', 'is-error');
  if (tone === 'ok') el.classList.add('is-ok');
  if (tone === 'error') el.classList.add('is-error');
}

function updateMuteButtons() {
  const muted = Boolean(sfx.muted);
  const icon = muted ? '🔇' : '🔊';
  if (btnMute) btnMute.textContent = icon;
  if (btnLobbyMute) btnLobbyMute.textContent = icon;
}

function toggleMute() {
  sfx.unlock();
  sfx.toggleMute();
  updateMuteButtons();
}

function showBanner(title, sub = '', durationMs = 1750) {
  if (!comicBanner || !bannerTitle || !bannerSub) return;
  bannerTitle.textContent = title;
  bannerSub.textContent = sub;
  comicBanner.classList.remove('hidden');
  // Restart pop-in animation cleanly
  comicBanner.style.animation = 'none';
  void comicBanner.offsetWidth;
  comicBanner.style.animation = '';
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => {
    comicBanner.classList.add('hidden');
  }, durationMs);
}

function showLobbyView(panel = 'main') {
  lobbyScreen.classList.remove('hidden');
  hudLayer.classList.add('hidden');
  gameControls.classList.add('hidden');
  gameoverScreen.classList.add('hidden');
  comicBanner.classList.add('hidden');
  ui?.setVisible?.(false);

  if (panel === 'host') {
    lobbyActions.classList.add('hidden');
    hostPanel.classList.remove('hidden');
    joinPanel.classList.add('hidden');
  } else if (panel === 'join') {
    lobbyActions.classList.add('hidden');
    hostPanel.classList.add('hidden');
    joinPanel.classList.remove('hidden');
  } else {
    lobbyActions.classList.remove('hidden');
    hostPanel.classList.add('hidden');
    joinPanel.classList.add('hidden');
  }
}

function resetRematchState() {
  localRematchWanted = false;
  remoteRematchWanted = false;
  btnRematch.disabled = false;
  rematchStatus.classList.add('hidden');
  setStatusPill(rematchStatus, '');
}

function showActiveMatchView() {
  lobbyScreen.classList.add('hidden');
  gameoverScreen.classList.add('hidden');
  hudLayer.classList.remove('hidden');
  gameControls.classList.remove('hidden');
  ui?.reset?.();
  ui?.setVisible?.(true);
  hudCache = {};
  lastMutatorId = null;
  resetRematchState();
}

function formatWeaponHud(weaponId, ammo) {
  const def = WEAPONS[weaponId] || WEAPONS.plunger;
  const label = def ? def.shortName : String(weaponId || 'PLUNGER').toUpperCase();
  if (ammo === Infinity || ammo === undefined || ammo === null || ammo < 0) {
    return `${label} ∞`;
  }
  return `${label} ×${ammo}`;
}

function formatConnStatus(hud) {
  if (currentMode === 'solo') {
    return { text: 'BOT', cls: '' };
  }
  if (!net.connected) {
    return { text: 'OFFLINE', cls: 'is-bad' };
  }
  const rtt = typeof hud?.pingMs === 'number'
    ? hud.pingMs
    : (typeof net.rtt === 'number' && net.rtt > 0 ? net.rtt : null);
  if (rtt !== null && Number.isFinite(rtt)) {
    const cls = rtt > 180 ? 'is-bad' : rtt > 90 ? 'is-warn' : '';
    return { text: `${Math.round(rtt)}ms`, cls };
  }
  return { text: 'LIVE', cls: '' };
}

function handlePhaseChange(phase) {
  if (phase === lastPhase) return;
  lastPhase = phase;
  ui?.setPhase?.(phase);

  if (phase === MATCH_PHASES.BUILD) {
    showBanner('BUILD!', 'Grab scrap & build your secret fort!', 1700);
  } else if (phase === MATCH_PHASES.REVEAL) {
    showBanner('REVEAL!', 'Bridge dropping — get ready!', 2000);
  } else if (phase === MATCH_PHASES.BRAWL) {
    showBanner('BRAWL!', 'Steal the golden rubber chicken!', 1700);
  }
}

function handleHudUpdate(hud) {
  if (!hud) return;

  const phase = hud.phase || engine?.phase || MATCH_PHASES.BUILD;
  const phaseLabel =
    phase === MATCH_PHASES.BUILD
      ? 'BUILD'
      : phase === MATCH_PHASES.REVEAL
        ? 'REVEAL'
        : phase === MATCH_PHASES.BRAWL
          ? 'BRAWL'
          : phase === MATCH_PHASES.GAME_OVER
            ? 'OVER'
            : 'LOBBY';

  setText(hudPhase, 'phase', phaseLabel);

  const rawTime = hud.timeLeft ?? hud.timer ?? 0;
  const timeVal = Math.max(0, Math.ceil(Number(rawTime)));
  setText(hudTimer, 'timer', timeVal);
  const timerChip = hudTimer?.parentElement;
  if (timerChip) {
    timerChip.classList.toggle('is-urgent', phase !== MATCH_PHASES.GAME_OVER && timeVal <= 10 && timeVal > 0);
  }

  setText(hudMyKos, 'myKos', hud.myKos ?? 0);
  setText(hudOppKos, 'oppKos', hud.oppKos ?? 0);
  setText(hudScrap, 'scrap', Math.floor(hud.scrap ?? 0));

  const weaponId = hud.weaponId ?? hud.weapon ?? 'plunger';
  const weaponAmmo = hud.weaponAmmo ?? hud.ammo ?? Infinity;
  setText(hudWeapon, 'weapon', formatWeaponHud(weaponId, weaponAmmo));

  const mut = hud.activeMutator ?? hud.mutator ?? null;
  if (hudMutator) {
    if (mut && (mut.name || typeof mut === 'string')) {
      const mId = typeof mut === 'string' ? mut : (mut.id || mut.name);
      const mText = typeof mut === 'string' ? mut : `${mut.icon ? mut.icon + ' ' : ''}${mut.name}`;
      setText(hudMutator, 'mutator', mText);
      hudMutator.classList.remove('hidden');
      if (mId !== lastMutatorId) {
        lastMutatorId = mId;
        if (typeof mut === 'object' && mut.banner) {
          showBanner(mut.name, mut.banner, 1750);
        }
      }
    } else {
      lastMutatorId = null;
      hudMutator.classList.add('hidden');
    }
  }

  const conn = formatConnStatus(hud);
  setText(hudConn, 'conn', conn.text);
  if (hudConn) {
    hudConn.classList.remove('is-warn', 'is-bad');
    if (conn.cls) hudConn.classList.add(conn.cls);
  }

  if (phase !== lastPhase) {
    handlePhaseChange(phase);
  }

  if (ui) {
    const dashCooldownFrac =
      typeof hud.dashCooldownFrac === 'number'
        ? hud.dashCooldownFrac
        : typeof hud.dashCooldown === 'number'
          ? Math.max(0, Math.min(1, hud.dashCooldown / (hud.dashMaxCooldown || DASH_COOLDOWN)))
          : 0;

    ui.updateHudState?.({
      scrap: hud.scrap ?? 0,
      weaponId,
      weaponAmmo,
      dashCooldownFrac,
      phase,
      removeMode: Boolean(hud.removeMode ?? engine?.removeMode),
    });

    const selected = hud.selectedBlock ?? engine?.selectedBlock;
    if (selected) ui.setSelectedBlock?.(selected);
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function handleGameOver(payload = {}) {
  const localSide = engine?.localSide ?? 0;
  const won =
    typeof payload.won === 'boolean'
      ? payload.won
      : payload.winnerSide !== undefined && payload.winnerSide !== null
        ? payload.winnerSide === localSide
        : false;
  const draw = Boolean(payload.draw || payload.winnerSide === 'draw');

  const titleText = payload.title || (draw ? 'DRAW!' : won ? 'VICTORY!' : 'HEISTED!');
  gameoverTitle.textContent = titleText;
  gameoverTitle.classList.toggle('is-loss', !won && !draw);
  gameoverReason.textContent = payload.reason || (won ? 'You ruled the sky islands!' : 'Better luck next cluck!');

  if (gameoverStats) {
    const stats = payload.stats || {};
    const snap = engine?.getStateSnapshot?.() || {};
    const entries = [
      { label: 'YOUR KOs', val: payload.myKos ?? stats.myKos ?? snap.myKos ?? 0 },
      { label: 'FOE KOs', val: payload.oppKos ?? stats.oppKos ?? snap.oppKos ?? 0 },
      { label: 'BLOCKS', val: stats.blocksPlaced ?? payload.blocksPlaced ?? snap.blockCount ?? 0 },
      { label: 'SCRAP', val: Math.floor(stats.scrap ?? payload.scrap ?? snap.scrap ?? 0) },
    ];
    gameoverStats.innerHTML = entries
      .map(
        (e) =>
          `<div class="gameover-stat-item"><span>${escapeHtml(e.label)}</span><strong>${escapeHtml(e.val)}</strong></div>`
      )
      .join('');
  }

  gameControls.classList.add('hidden');
  ui?.setVisible?.(false);
  gameoverScreen.classList.remove('hidden');
  resetRematchState();

  if (won) {
    sfx.play?.('victory');
  } else if (!draw) {
    sfx.play?.('defeat');
  }
}

// --- Network Manager ---
const net = new NetManager({
  onStatus: (text, kind) => {
    const tone = kind === 'connected' ? 'ok' : kind === 'error' ? 'error' : '';
    if (!hostPanel.classList.contains('hidden')) {
      setStatusPill(hostStatus, text, tone);
    } else if (!joinPanel.classList.contains('hidden')) {
      setStatusPill(joinStatus, text, tone);
      if (kind === 'error') btnJoinSubmit.disabled = false;
    } else if (kind === 'error') {
      showToast(text);
    }
  },
  onConnected: ({ role }) => {
    if (role === 'host') {
      setStatusPill(hostStatus, 'Opponent joined! Starting match...', 'ok');
      const seed = Math.floor(Math.random() * 1e9);
      window.__lastHostSeed = seed;
      net.send(MSG.START_MATCH, { seed });
      startMultiMatch('host', seed);
    } else {
      setStatusPill(joinStatus, 'Connected! Starting match...', 'ok');
      net.send(MSG.READY, {});
    }
  },
  onDisconnected: (reason) => {
    if (currentMode === 'multi') {
      leaveToLobby(reason || 'Opponent disconnected!');
    } else if (!hostPanel.classList.contains('hidden')) {
      setStatusPill(hostStatus, reason || 'Connection closed.', 'error');
    } else if (!joinPanel.classList.contains('hidden')) {
      setStatusPill(joinStatus, reason || 'Connection closed.', 'error');
      btnJoinSubmit.disabled = false;
    }
  },
  onMessage: (packet) => {
    if (!packet || typeof packet !== 'object') return;
    const { type } = packet;

    if (type === MSG.READY && localRole === 'host') {
      const seed = window.__lastHostSeed || Math.floor(Math.random() * 1e9);
      net.send(MSG.START_MATCH, { seed });
      if (currentMode !== 'multi') startMultiMatch('host', seed);
      return;
    }

    if (type === MSG.START_MATCH) {
      if (localRole === 'guest' && currentMode !== 'multi') {
        startMultiMatch('guest', packet.seed ?? Date.now());
      }
      return;
    }

    if (type === MSG.REMATCH_REQ) {
      remoteRematchWanted = true;
      if (localRematchWanted) {
        const seed = Math.floor(Math.random() * 1e9);
        net.send(MSG.REMATCH_ACCEPT, { seed });
        startMultiMatch(localRole, seed);
      } else if (!gameoverScreen.classList.contains('hidden')) {
        setStatusPill(rematchStatus, 'Opponent wants a rematch!', 'ok');
        rematchStatus.classList.remove('hidden');
      }
      return;
    }

    if (type === MSG.REMATCH_ACCEPT) {
      startMultiMatch(localRole, packet.seed ?? Date.now());
      return;
    }

    engine?.handleNetMessage?.(packet);
  },
});

// --- Game Engine ---
engine = new GameEngine({
  canvas,
  sfx,
  onNetSend: (type, payload) => {
    if (currentMode === 'multi') {
      net.send(type, payload);
    }
  },
  onHudUpdate: handleHudUpdate,
  onGameOver: handleGameOver,
  onPhaseChange: handlePhaseChange,
});

// --- Input UI ---
ui = new InputUI({
  root: gameControls,
  onBlockSelect: (blockId) => {
    sfx.unlock();
    engine.setSelectedBlock?.(blockId);
  },
  onBuildAction: () => {
    sfx.unlock();
    engine.triggerBuildAction?.();
  },
  onRemoveToggle: () => {
    sfx.unlock();
    const removing = engine.toggleRemoveMode?.();
    ui?.updateHudState?.({ removeMode: Boolean(removing) });
  },
  onFire: () => {
    sfx.unlock();
    engine.triggerFire?.();
  },
  onDash: () => {
    sfx.unlock();
    engine.triggerDash?.();
  },
  onJump: () => {
    sfx.unlock();
    engine.triggerJump?.();
  },
  onGamepadChange: (connected, id) => {
    if (connected) {
      const short = String(id || 'Gamepad').replace(/\(.*?\)/g, '').trim().slice(0, 26) || 'Controller';
      showToast(`Controller connected: ${short}`, 2800);
    } else {
      showToast('Controller disconnected', 2000);
    }
  },
});

// --- Continuous Input Sync Loop (decoupled from engine internals) ---
function syncInputLoop() {
  ui?.pollGamepad?.();
  if (ui && engine && currentMode !== 'lobby') {
    const move = ui.getMoveVector?.() || { x: 0, y: 0 };
    const aim = ui.getAimVector?.() || { x: 0, y: 0, active: false };
    const camTurn = Number(ui.getCameraTurn?.() || 0);
    const camPitch = Number(ui.getCameraPitch?.() || 0);
    const fireHeld = Boolean(ui.isFireHeld?.());

    if (Math.abs(camPitch) > 0.01) {
      engine.rotateCamera?.(0, camPitch * 0.025);
    }

    engine.setInput?.({
      moveX: Number(move.x || 0),
      moveY: Number(move.y || 0),
      aimX: Number(aim.x || 0),
      aimY: Number(aim.y || 0),
      aimActive: Boolean(aim.active),
      camTurn,
      fireHeld,
    });
  }
  requestAnimationFrame(syncInputLoop);
}
requestAnimationFrame(syncInputLoop);

// --- Audio Unlock & Mobile Gesture Guard ---
function unlockAudio() {
  sfx.unlock();
}
window.addEventListener('pointerdown', unlockAudio, { passive: true });
window.addEventListener('touchstart', unlockAudio, { passive: true });
window.addEventListener('keydown', unlockAudio, { passive: true });

document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
document.addEventListener('gesturechange', (e) => e.preventDefault(), { passive: false });
document.addEventListener(
  'touchmove',
  (e) => {
    if (e.touches && e.touches.length > 1) {
      e.preventDefault();
    }
  },
  { passive: false }
);

// Direct 3D canvas drag-to-look + quick tap-to-build/fire!
let lookPointerId = null;
let lookStartX = 0;
let lookStartY = 0;
let lookLastX = 0;
let lookLastY = 0;
let lookMoved = false;

canvas.addEventListener('pointerdown', (e) => {
  sfx.unlock();
  const now = performance.now();
  if (now - lastPointerDownTime < 300) {
    e.preventDefault();
  }
  lastPointerDownTime = now;

  if (currentMode === 'lobby') return;
  if (lookPointerId === null) {
    lookPointerId = e.pointerId;
    lookStartX = lookLastX = e.clientX;
    lookStartY = lookLastY = e.clientY;
    lookMoved = false;
  }
});

window.addEventListener('pointermove', (e) => {
  if (lookPointerId !== e.pointerId || currentMode === 'lobby') return;
  const dx = e.clientX - lookLastX;
  const dy = e.clientY - lookLastY;
  lookLastX = e.clientX;
  lookLastY = e.clientY;
  if (Math.hypot(e.clientX - lookStartX, e.clientY - lookStartY) > 10) {
    lookMoved = true;
  }
  if (lookMoved) {
    engine.rotateCamera?.(-dx * 0.0065, dy * 0.004);
  }
});

const endLookPointer = (e) => {
  if (lookPointerId !== e.pointerId) return;
  const wasTap = !lookMoved;
  const tx = e.clientX;
  const ty = e.clientY;
  lookPointerId = null;
  lookMoved = false;
  if (wasTap && currentMode !== 'lobby') {
    engine.handleCanvasTap?.(tx, ty);
  }
};
window.addEventListener('pointerup', endLookPointer);
window.addEventListener('pointercancel', endLookPointer);

// Keep canvas sizing crisp on resize / orientation change
function handleResize() {
  engine.resize?.();
}
window.addEventListener('resize', handleResize);
window.addEventListener('orientationchange', () => setTimeout(handleResize, 120));

// --- Multiplayer Match Start & Teardown ---
function startMultiMatch(role, seed) {
  currentMode = 'multi';
  localRole = role;
  lastPhase = MATCH_PHASES.LOBBY;
  showActiveMatchView();
  engine.startMultiMatch?.({ role, seed });
  ui?.setPhase?.(engine.phase || MATCH_PHASES.BUILD);
}

function leaveToLobby(notify = '') {
  try {
    net.disconnect();
  } catch (_) {
    // Ignore teardown errors
  }
  engine.returnToLobby?.();
  currentMode = 'lobby';
  localRole = null;
  lastPhase = MATCH_PHASES.LOBBY;
  lastMutatorId = null;
  resetRematchState();
  ui?.reset?.();
  showLobbyView('main');
  if (notify) showToast(notify);
}

// --- Copy invite link with fallback ---
async function copyTextWithFallback(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {
      // Fall through to textarea fallback
    }
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch (_) {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}

// --- Lobby & HUD Button Wiring ---
btnLobbyMute?.addEventListener('click', toggleMute);
btnMute?.addEventListener('click', toggleMute);

btnLeave?.addEventListener('click', () => {
  sfx.unlock();
  leaveToLobby();
});

btnSolo?.addEventListener('click', () => {
  sfx.unlock();
  currentMode = 'solo';
  localRole = null;
  lastPhase = MATCH_PHASES.LOBBY;
  showActiveMatchView();
  engine.startSoloMatch?.();
  ui?.setPhase?.(engine.phase || MATCH_PHASES.BUILD);
});

btnHost?.addEventListener('click', async () => {
  sfx.unlock();
  localRole = 'host';
  showLobbyView('host');
  roomCodeDisplay.textContent = '----';
  setStatusPill(hostStatus, 'Creating room...');
  try {
    const code = await net.hostGame();
    roomCodeDisplay.textContent = code;
    setStatusPill(hostStatus, 'Waiting for rival chicken...', '');
  } catch (err) {
    const msg = typeof err === 'string' ? err : (err?.message || 'Failed to host room');
    setStatusPill(hostStatus, msg, 'error');
  }
});

btnCopyLink?.addEventListener('click', async () => {
  sfx.unlock();
  const code = (roomCodeDisplay.textContent || '').trim();
  if (!code || code === '----') return;
  const url = net.getShareUrl?.(code) || `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(code)}`;
  const copied = await copyTextWithFallback(url);
  showToast(copied ? `Invite link copied! (${code})` : `Room code: ${code}`);
});

btnHostCancel?.addEventListener('click', () => {
  sfx.unlock();
  leaveToLobby();
});

btnJoinOpen?.addEventListener('click', () => {
  sfx.unlock();
  localRole = 'guest';
  showLobbyView('join');
  setStatusPill(joinStatus, "Enter your friend's 4-letter code.");
  btnJoinSubmit.disabled = false;
  btnJoinSubmit.classList.remove('btn-highlight');
  setTimeout(() => roomCodeInput?.focus(), 60);
});

btnJoinCancel?.addEventListener('click', () => {
  sfx.unlock();
  btnJoinSubmit.classList.remove('btn-highlight');
  leaveToLobby();
});

roomCodeInput?.addEventListener('input', () => {
  roomCodeInput.value = roomCodeInput.value
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 4);
});

async function submitJoin() {
  sfx.unlock();
  const code = (roomCodeInput.value || '').trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (code.length !== 4) {
    setStatusPill(joinStatus, 'Please enter a 4-letter room code.', 'error');
    return;
  }
  localRole = 'guest';
  btnJoinSubmit.disabled = true;
  btnJoinSubmit.classList.remove('btn-highlight');
  setStatusPill(joinStatus, `Connecting to ${code}...`);
  try {
    await net.joinGame(code);
  } catch (err) {
    const msg = typeof err === 'string' ? err : (err?.message || `Could not join ${code}`);
    setStatusPill(joinStatus, msg, 'error');
    btnJoinSubmit.disabled = false;
  }
}

btnJoinSubmit?.addEventListener('click', submitJoin);
roomCodeInput?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    submitJoin();
  }
});

// --- Game Over Buttons ---
btnRematch?.addEventListener('click', () => {
  sfx.unlock();
  if (currentMode === 'solo') {
    lastPhase = MATCH_PHASES.LOBBY;
    showActiveMatchView();
    engine.startSoloMatch?.();
    ui?.setPhase?.(engine.phase || MATCH_PHASES.BUILD);
    return;
  }

  localRematchWanted = true;
  btnRematch.disabled = true;
  rematchStatus.classList.remove('hidden');

  if (remoteRematchWanted) {
    const seed = Math.floor(Math.random() * 1e9);
    net.send(MSG.REMATCH_ACCEPT, { seed });
    startMultiMatch(localRole, seed);
  } else {
    net.send(MSG.REMATCH_REQ, {});
    setStatusPill(rematchStatus, 'Waiting for opponent...', '');
  }
});

btnGameoverLobby?.addEventListener('click', () => {
  sfx.unlock();
  leaveToLobby();
});

// --- Startup: check URL ?room=XXXX ---
updateMuteButtons();
showLobbyView('main');
const urlCode = getUrlRoomCode();
if (urlCode) {
  localRole = 'guest';
  showLobbyView('join');
  roomCodeInput.value = urlCode;
  setStatusPill(joinStatus, `Invite detected! Tap JOIN for ${urlCode}.`, 'ok');
  btnJoinSubmit.classList.add('btn-highlight');
}

// Start animated lobby backdrop loop
engine.returnToLobby?.();
engine.startLoop?.();

// Expose debug handle for inspection/verification
window.__junkFort = { engine, net, ui, sfx };
