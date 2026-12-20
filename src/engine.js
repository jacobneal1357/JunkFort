import {
  TILE_SIZE,
  ISLAND_COLS,
  ISLAND_ROWS,
  BRIDGE_COLS,
  BRIDGE_ROWS,
  BRIDGE_ROW_START,
  BRIDGE_ROW_END,
  WORLD_WIDTH,
  WORLD_HEIGHT,
  MATCH_PHASES,
  BUILD_DURATION,
  REVEAL_DURATION,
  BRAWL_DURATION,
  VOID_KO_TO_WIN,
  START_SCRAP,
  MAX_SCRAP,
  SCRAP_SPAWN_INTERVAL,
  SCRAP_INITIAL_COUNT,
  CRATE_SPAWN_INTERVAL,
  MUTATOR_INTERVAL,
  MUTATOR_DURATION,
  PLAYER_RADIUS,
  PLAYER_BASE_SPEED,
  DASH_SPEED,
  DASH_DURATION,
  DASH_COOLDOWN,
  RESPAWN_TIME,
  NET_SYNC_HZ,
  MSG,
  BLOCK_LIST,
  BLOCKS,
  WEAPON_LIST,
  WEAPONS,
  MUTATORS,
  clamp,
  gridToWorld,
  worldToGrid,
  isTileOnIsland,
  isTileWalkableBase,
  getPedestalTile,
  getSpawnPos,
} from './config.js';

const INK = '#1b1f3b';
const FONT_STACK = "'Fredoka', 'Trebuchet MS', 'Arial Rounded MT Bold', system-ui, sans-serif";
const TEAM_COLORS = [
  { body: '#3b82f6', dark: '#1d4ed8', light: '#93c5fd', accent: '#fde047', label: 'BLUE' },
  { body: '#ff6b4a', dark: '#d63e22', light: '#ffb39e', accent: '#fef08a', label: 'CORAL' },
];
const SPECIAL_WEAPONS = WEAPON_LIST.filter((w) => w !== 'plunger');

function tileKey(col, row) {
  return `${col},${row}`;
}

function dist(ax, ay, bx, by) {
  return Math.hypot(bx - ax, by - ay);
}

function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - clamp(t, 0, 1), 3);
}

function easeOutBack(t) {
  const x = clamp(t, 0, 1);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export class GameEngine {
  constructor({ canvas, sfx, onNetSend, onHudUpdate, onGameOver, onPhaseChange } = {}) {
    this.canvas = canvas || null;
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;
    this.sfx = sfx || null;
    this.onNetSend = typeof onNetSend === 'function' ? onNetSend : () => {};
    this.onHudUpdate = typeof onHudUpdate === 'function' ? onHudUpdate : () => {};
    this.onGameOver = typeof onGameOver === 'function' ? onGameOver : () => {};
    this.onPhaseChange = typeof onPhaseChange === 'function' ? onPhaseChange : () => {};

    // Public state
    this.mode = 'solo';
    this.phase = MATCH_PHASES.LOBBY;
    this.localSide = 0;
    this.isHost = true;
    this.selectedBlock = BLOCK_LIST[0] || 'cardboard';
    this.removeMode = false;

    // Loop & timing
    this._rafId = 0;
    this._running = false;
    this._lastTs = 0;
    this.elapsed = 0;
    this.timeLeft = 0;
    this.phaseElapsed = 0;
    this.hitstopTimer = 0;
    this.netSyncTimer = 0;
    this.hudTimer = 0;
    this.lastBeepSec = -1;

    // Viewport / DPR
    this.viewW = 1;
    this.viewH = 1;
    this.dpr = 1;

    // Camera state
    this.camX = WORLD_WIDTH * 0.5;
    this.camY = WORLD_HEIGHT * 0.5;
    this.camScale = 1;
    this.shakeTime = 0;
    this.shakeMag = 0;
    this.fogProgress = 1; // 1 = thick fog over opponent, 0 = fully clear
    this.bridgeSlam = 1;  // 0..1 reveal slam

    // Input state
    this.input = {
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
      aimActive: false,
      fireHeld: false,
    };

    // World entities
    this.blocks = new Map();
    this.scrapItems = [];
    this.crates = [];
    this.projectiles = [];
    this.peels = [];
    this.windCones = [];
    this.malletSwings = [];
    this.particles = [];
    this.floatingTexts = [];
    this.chickens = [];
    this.players = [];
    this.clouds = this._createClouds();

    // Timers & counters
    this._nextEntityId = 1;
    this.scrapSpawnTimer = SCRAP_SPAWN_INTERVAL;
    this.crateSpawnTimer = 5.0; // First crate drops quickly after brawl starts
    this.mutatorTimer = MUTATOR_INTERVAL * 0.7;
    this.activeMutator = null;
    this.lastMutatorId = null;
    this.shrinkLevel = 0;
    this.shrinkWarn = false;
    this.shrinkWarnTimer = 0;
    this.pendingShrinkTarget = 0;

    // Bot AI state
    this.botState = {
      plan: [],
      thinkTimer: 0,
      targetX: 0,
      targetY: 0,
      wanderAngle: 0,
      actionCooldown: 0,
      buildPause: 0,
    };

    // Game-over metadata
    this.winnerSide = -1;
    this.gameOverReason = '';
    this._gameOverEmitted = false;

    // Initialize baseline world for lobby backdrop
    this._resetEntities();
    this.resize();
  }

  // ---------------------------------------------------------------------------
  // Lifecycle & Resize
  // ---------------------------------------------------------------------------

  startLoop() {
    if (this._running) return;
    this._running = true;
    this._lastTs = performance.now();
    const tick = (now) => {
      if (!this._running) return;
      const rawDt = (now - this._lastTs) / 1000;
      this._lastTs = now;
      const dt = clamp(rawDt, 0, 0.05);
      this._update(dt);
      this._render();
      this._rafId = requestAnimationFrame(tick);
    };
    this._rafId = requestAnimationFrame(tick);
  }

  stopLoop() {
    this._running = false;
    if (this._rafId) {
      cancelAnimationFrame(this._rafId);
      this._rafId = 0;
    }
  }

  resize() {
    if (!this.canvas) return;
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width || window.innerWidth || 800));
    const h = Math.max(1, Math.floor(rect.height || window.innerHeight || 450));
    const dpr = clamp(window.devicePixelRatio || 1, 1, 2);
    this.viewW = w;
    this.viewH = h;
    this.dpr = dpr;
    const targetW = Math.floor(w * dpr);
    const targetH = Math.floor(h * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
  }

  // ---------------------------------------------------------------------------
  // Match Control Public Methods
  // ---------------------------------------------------------------------------

  startSoloMatch() {
    this.mode = 'solo';
    this.isHost = true;
    this.localSide = 0;
    this.removeMode = false;
    this.selectedBlock = BLOCK_LIST[0] || 'cardboard';
    this._resetEntities();
    this._planBotFort(1);
    this._enterPhase(MATCH_PHASES.BUILD, BUILD_DURATION, true);
    this._snapCameraImmediate();
    this._emitHud(true);
  }

  startMultiMatch({ role } = {}) {
    this.mode = 'multi';
    this.isHost = role === 'host';
    this.localSide = this.isHost ? 0 : 1;
    this.removeMode = false;
    this.selectedBlock = BLOCK_LIST[0] || 'cardboard';
    this._resetEntities();
    this._enterPhase(MATCH_PHASES.BUILD, BUILD_DURATION, false);
    this._snapCameraImmediate();
    this._emitHud(true);
  }

  returnToLobby() {
    this.removeMode = false;
    this._resetEntities();
    this._enterPhase(MATCH_PHASES.LOBBY, 0, false);
    this._emitHud(true);
  }

  setInput({ moveX = 0, moveY = 0, aimX = 0, aimY = 0, aimActive = false, fireHeld = false } = {}) {
    const mag = Math.hypot(moveX, moveY);
    if (mag > 1) {
      this.input.moveX = moveX / mag;
      this.input.moveY = moveY / mag;
    } else {
      this.input.moveX = Number.isFinite(moveX) ? moveX : 0;
      this.input.moveY = Number.isFinite(moveY) ? moveY : 0;
    }
    this.input.aimX = Number.isFinite(aimX) ? aimX : 0;
    this.input.aimY = Number.isFinite(aimY) ? aimY : 0;
    this.input.aimActive = Boolean(aimActive);
    this.input.fireHeld = Boolean(fireHeld);
  }

  setSelectedBlock(blockId) {
    if (BLOCKS[blockId]) {
      this.selectedBlock = blockId;
      this.removeMode = false;
      this._emitHud(true);
    }
  }

  setRemoveMode(bool) {
    this.removeMode = Boolean(bool);
    this._emitHud(true);
  }

  toggleRemoveMode() {
    this.removeMode = !this.removeMode;
    this._emitHud(true);
    return this.removeMode;
  }

  triggerBuildAction() {
    if (this.phase !== MATCH_PHASES.BUILD) return false;
    const p = this.players[this.localSide];
    if (!p) return false;
    const tile = this._getBuildTargetTile(p);
    if (!tile) return false;
    if (this.removeMode) {
      return this._tryRemoveBlock(this.localSide, tile.col, tile.row, true);
    }
    return this._tryPlaceBlock(this.localSide, tile.col, tile.row, this.selectedBlock, true);
  }

  triggerFire() {
    if (this.phase !== MATCH_PHASES.BRAWL) return false;
    const p = this.players[this.localSide];
    if (!p || p.falling || p.respawnTimer > 0) return false;
    return this._tryFireWeapon(p, true);
  }

  triggerDash() {
    if (this.phase !== MATCH_PHASES.BRAWL && this.phase !== MATCH_PHASES.BUILD) return false;
    const p = this.players[this.localSide];
    if (!p || p.falling || p.respawnTimer > 0) return false;
    return this._tryDash(p);
  }

  handleCanvasTap(clientX, clientY) {
    if (!this.canvas) return;
    const world = this._screenToWorld(clientX, clientY);
    if (this.phase === MATCH_PHASES.BUILD) {
      const { col, row } = worldToGrid(world.x, world.y);
      if (!isTileOnIsland(col, row, this.localSide)) {
        const p = this.players[this.localSide];
        if (p) {
          this._spawnFloatingText(world.x, world.y, 'YOUR ISLAND!', '#ff6b6b', 0.9);
        }
        return;
      }
      if (this.removeMode) {
        this._tryRemoveBlock(this.localSide, col, row, true);
      } else {
        this._tryPlaceBlock(this.localSide, col, row, this.selectedBlock, true);
      }
    } else if (this.phase === MATCH_PHASES.BRAWL) {
      const p = this.players[this.localSide];
      if (!p || p.falling || p.respawnTimer > 0) return;
      const dx = world.x - p.x;
      const dy = world.y - p.y;
      if (dx * dx + dy * dy > 16) {
        p.aimAngle = Math.atan2(dy, dx);
        p.aimX = Math.cos(p.aimAngle);
        p.aimY = Math.sin(p.aimAngle);
      }
      this._tryFireWeapon(p, true);
    }
  }

  getStateSnapshot() {
    const me = this.players[this.localSide];
    const opp = this.players[1 - this.localSide];
    let myBlockCount = 0;
    for (const b of this.blocks.values()) {
      if (b.owner === this.localSide) myBlockCount++;
    }
    return {
      phase: this.phase,
      timeLeft: Math.max(0, this.timeLeft),
      mode: this.mode,
      localSide: this.localSide,
      scrap: me ? me.scrap : 0,
      myKos: me ? me.kos : 0,
      oppKos: opp ? opp.kos : 0,
      blockCount: myBlockCount,
      weapon: me ? me.weapon : 'plunger',
      ammo: me ? me.ammo : Infinity,
      removeMode: this.removeMode,
      selectedBlock: this.selectedBlock,
      dashCooldownFrac: me ? clamp(me.dashCooldown / DASH_COOLDOWN, 0, 1) : 0,
      players: this.players.map((p) => ({
        side: p.side,
        x: p.x,
        y: p.y,
        scrap: p.scrap,
        kos: p.kos,
        weapon: p.weapon,
        ammo: p.ammo,
        bigHead: p.bigHeadTimer > 0,
        carryingChicken: p.carryingChicken,
      })),
      activeMutator: this.activeMutator
        ? {
            id: this.activeMutator.id,
            name: this.activeMutator.name,
            banner: this.activeMutator.banner,
            color: this.activeMutator.color,
            icon: this.activeMutator.icon,
            timeLeft: Math.max(0, this.activeMutator.timeLeft),
          }
        : null,
    };
  }

  // ---------------------------------------------------------------------------
  // Network Message Handling
  // ---------------------------------------------------------------------------

  handleNetMessage(packet) {
    if (!packet || typeof packet !== 'object' || !packet.type) return;
    const remoteSide = 1 - this.localSide;

    switch (packet.type) {
      case MSG.PHASE_CHANGE: {
        const nextPhase = packet.phase;
        if (!nextPhase) return;
        const duration = typeof packet.timeLeft === 'number' ? packet.timeLeft : undefined;
        if (nextPhase === MATCH_PHASES.REVEAL && this.phase === MATCH_PHASES.BUILD) {
          this._enterPhase(MATCH_PHASES.REVEAL, duration ?? REVEAL_DURATION, false);
        } else if (nextPhase === MATCH_PHASES.BRAWL && this.phase !== MATCH_PHASES.BRAWL) {
          this._enterPhase(MATCH_PHASES.BRAWL, duration ?? BRAWL_DURATION, false);
        } else if (nextPhase === MATCH_PHASES.BUILD && this.phase !== MATCH_PHASES.BUILD) {
          this._enterPhase(MATCH_PHASES.BUILD, duration ?? BUILD_DURATION, false);
        }
        break;
      }

      case MSG.SYNC_POS: {
        const side = typeof packet.side === 'number' ? packet.side : remoteSide;
        if (side === this.localSide) return;
        const rp = this.players[side];
        if (!rp) return;
        if (typeof packet.x === 'number' && typeof packet.y === 'number') {
          rp.targetX = packet.x;
          rp.targetY = packet.y;
          if (!rp.hasNetTarget) {
            rp.x = packet.x;
            rp.y = packet.y;
            rp.hasNetTarget = true;
          }
        }
        if (typeof packet.vx === 'number') rp.vx = packet.vx;
        if (typeof packet.vy === 'number') rp.vy = packet.vy;
        if (typeof packet.aimAngle === 'number') {
          rp.aimAngle = packet.aimAngle;
          rp.aimX = Math.cos(packet.aimAngle);
          rp.aimY = Math.sin(packet.aimAngle);
        }
        if (packet.weapon && WEAPONS[packet.weapon]) rp.weapon = packet.weapon;
        if (typeof packet.ammo === 'number' || packet.ammo === null) {
          rp.ammo = packet.ammo === null ? Infinity : packet.ammo;
        }
        if (typeof packet.bigHead === 'boolean') {
          rp.bigHeadTimer = packet.bigHead ? Math.max(rp.bigHeadTimer, 0.25) : 0;
        }
        if (typeof packet.slip === 'boolean') {
          rp.slipTimer = packet.slip ? Math.max(rp.slipTimer, 0.2) : 0;
        }
        if (typeof packet.falling === 'boolean') {
          rp.falling = packet.falling;
        }
        if (typeof packet.kos === 'number') {
          rp.kos = Math.max(rp.kos, packet.kos);
        }
        if (typeof packet.scrap === 'number') {
          rp.scrap = packet.scrap;
        }
        if (typeof packet.carryingChicken === 'number') {
          rp.carryingChicken = packet.carryingChicken;
        }
        // Host clock sync for guest
        if (!this.isHost) {
          if (typeof packet.timeLeft === 'number') {
            this.timeLeft = packet.timeLeft;
          }
          if (typeof packet.shrinkLevel === 'number') {
            this.shrinkLevel = packet.shrinkLevel;
          }
          if (typeof packet.shrinkWarn === 'boolean') {
            this.shrinkWarn = packet.shrinkWarn;
          }
        }
        break;
      }

      case MSG.BUILD_SNAPSHOT: {
        const owner = typeof packet.side === 'number' ? packet.side : remoteSide;
        if (owner === this.localSide) return;
        // Replace all blocks belonging to remote owner
        for (const [key, b] of this.blocks.entries()) {
          if (b.owner === owner) this.blocks.delete(key);
        }
        if (Array.isArray(packet.blocks)) {
          for (const raw of packet.blocks) {
            if (!raw || !BLOCKS[raw.type]) continue;
            const col = Math.round(raw.col);
            const row = Math.round(raw.row);
            if (!isTileOnIsland(col, row, owner)) continue;
            const def = BLOCKS[raw.type];
            const key = tileKey(col, row);
            this.blocks.set(key, {
              col,
              row,
              key,
              owner,
              type: raw.type,
              hp: typeof raw.hp === 'number' ? raw.hp : def.maxHp,
              maxHp: def.maxHp,
              wobble: 0,
              wobbleTimer: 0,
              state: 'idle',
              openTimer: 0,
              coilTimer: 0,
              hurtFlash: 0,
              createdAt: this.elapsed,
            });
          }
        }
        break;
      }

      case MSG.BLOCK_UPDATE: {
        const { action, col, row, owner, blockType, hp } = packet;
        if (typeof col !== 'number' || typeof row !== 'number') return;
        const key = tileKey(col, row);
        if (action === 'place' && BLOCKS[blockType]) {
          const def = BLOCKS[blockType];
          this.blocks.set(key, {
            col,
            row,
            key,
            owner: typeof owner === 'number' ? owner : remoteSide,
            type: blockType,
            hp: typeof hp === 'number' ? hp : def.maxHp,
            maxHp: def.maxHp,
            wobble: 0.4,
            wobbleTimer: 0.25,
            state: 'idle',
            openTimer: 0,
            coilTimer: 0,
            hurtFlash: 0,
            createdAt: this.elapsed,
          });
        } else if (action === 'remove') {
          const b = this.blocks.get(key);
          if (b) {
            this._spawnBlockBreakParticles(b);
            this.blocks.delete(key);
          }
        } else if (action === 'damage') {
          const b = this.blocks.get(key);
          if (b) {
            b.hp = typeof hp === 'number' ? hp : b.hp - 1;
            b.hurtFlash = 0.16;
            b.wobbleTimer = 0.22;
            if (b.hp <= 0) {
              this._spawnBlockBreakParticles(b);
              this.sfx?.breakBlock?.();
              this.blocks.delete(key);
            }
          }
        } else if (action === 'open') {
          const b = this.blocks.get(key);
          if (b && b.type === 'trapdoor') {
            b.state = 'open';
            b.openTimer = 2.5;
            this.sfx?.trapdoorFall?.();
            const pos = this._tileCenter(col, row);
            this._spawnFloatingText(pos.x, pos.y - 12, 'TRAP!', '#ff4d6d', 1.25);
          }
        } else if (action === 'wobble') {
          const b = this.blocks.get(key);
          if (b) {
            b.wobbleTimer = 0.35;
            b.coilTimer = b.type === 'spring' ? 0.4 : b.coilTimer;
          }
        }
        break;
      }

      case MSG.FIRE: {
        const side = typeof packet.side === 'number' ? packet.side : remoteSide;
        const p = this.players[side];
        if (!p) return;
        const weaponId = packet.weapon && WEAPONS[packet.weapon] ? packet.weapon : p.weapon;
        const angle = typeof packet.angle === 'number' ? packet.angle : p.aimAngle;
        const originX = typeof packet.x === 'number' ? packet.x : p.x;
        const originY = typeof packet.y === 'number' ? packet.y : p.y;
        p.aimAngle = angle;
        this._spawnWeaponAttack(p, weaponId, originX, originY, angle, false);
        break;
      }

      case MSG.HIT: {
        const targetSide = typeof packet.target === 'number' ? packet.target : this.localSide;
        const tp = this.players[targetSide];
        if (!tp || tp.falling) return;
        if (typeof packet.kvx === 'number' && typeof packet.kvy === 'number') {
          tp.vx += packet.kvx;
          tp.vy += packet.kvy;
        }
        if (typeof packet.attacker === 'number') {
          tp.lastAttacker = packet.attacker;
          tp.lastAttackerTimer = 4.0;
        }
        tp.hitFlash = 0.16;
        if (packet.effect === 'bighead') {
          const dur = WEAPONS.bighead?.inflateDuration ?? 6;
          tp.bigHeadTimer = dur;
          this.sfx?.squeak?.();
          this._spawnFloatingText(tp.x, tp.y - 26, 'BIG HEAD!', '#f472b6', 1.15);
        } else if (packet.effect === 'slip') {
          tp.slipTimer = 1.1;
          tp.slipVx = packet.kvx ?? tp.vx;
          tp.slipVy = packet.kvy ?? tp.vy;
          this.sfx?.bananaSlip?.();
          this._spawnFloatingText(tp.x, tp.y - 22, 'SLIP!', '#fde047', 1.1);
        } else if (packet.effect === 'bonk') {
          this.sfx?.bonk?.();
          this._addShake(0.22, 8);
          this._spawnFloatingText(tp.x, tp.y - 24, 'BONK!', '#ff9f1c', 1.25);
          this._dropCarriedChicken(tp, false);
        } else if (packet.effect === 'tornado') {
          this._dropCarriedChicken(tp, false);
        }
        break;
      }

      case MSG.CRATE_SPAWN: {
        if (typeof packet.x !== 'number' || typeof packet.y !== 'number') return;
        this.crates.push({
          id: packet.id || this._nextEntityId++,
          x: packet.x,
          y: packet.y,
          z: 240,
          vz: 0,
          landed: false,
          bobPhase: Math.random() * Math.PI * 2,
          life: 24,
        });
        break;
      }

      case MSG.PICKUP_CRATE: {
        const idx = this.crates.findIndex((c) => c.id === packet.id);
        if (idx >= 0) {
          const c = this.crates[idx];
          this._spawnBurst(c.x, c.y, '#fde047', 14, 'confetti');
          this.crates.splice(idx, 1);
        }
        const side = typeof packet.side === 'number' ? packet.side : remoteSide;
        const p = this.players[side];
        if (p && packet.weapon && WEAPONS[packet.weapon]) {
          p.weapon = packet.weapon;
          p.ammo = WEAPONS[packet.weapon].ammo ?? 5;
          this.sfx?.crateOpen?.();
          this._spawnFloatingText(p.x, p.y - 28, WEAPONS[packet.weapon].name.toUpperCase() + '!', WEAPONS[packet.weapon].color, 1.05);
        }
        break;
      }

      case MSG.CHICKEN_EVENT: {
        const { event, chickenSide, actorSide, x, y } = packet;
        const ch = this.chickens[chickenSide];
        if (!ch) return;
        if (event === 'pickup') {
          ch.state = 'carried';
          ch.carrier = actorSide;
          const actor = this.players[actorSide];
          if (actor) actor.carryingChicken = chickenSide;
          this.sfx?.squeak?.();
          this._spawnFloatingText(ch.x, ch.y - 24, 'HEIST!', '#fde047', 1.2);
        } else if (event === 'drop') {
          this._releaseChickenToGround(ch, x ?? ch.x, y ?? ch.y);
        } else if (event === 'return') {
          this._returnChickenToPedestal(ch);
          this.sfx?.squeak?.();
          this._spawnFloatingText(ch.x, ch.y - 24, 'RETURNED!', '#4ade80', 1.1);
        } else if (event === 'score') {
          if (this.phase !== MATCH_PHASES.GAME_OVER) {
            this._finishMatch(actorSide, 'CHICKEN HEIST!', false);
          }
        }
        break;
      }

      case MSG.VOID_KO: {
        const victimSide = typeof packet.victim === 'number' ? packet.victim : remoteSide;
        const killerSide = 1 - victimSide;
        const vp = this.players[victimSide];
        const kp = this.players[killerSide];
        if (vp && !vp.falling && vp.respawnTimer <= 0) {
          this._startVoidFall(vp, packet.cause || 'void', false);
        }
        if (kp && typeof packet.killerKos === 'number') {
          kp.kos = Math.max(kp.kos, packet.killerKos);
        }
        this._emitHud(true);
        break;
      }

      case MSG.MUTATOR: {
        if (packet.id === null) {
          this._clearMutator();
        } else {
          const def = MUTATORS.find((m) => m.id === packet.id);
          if (def) {
            this._activateMutator(def, packet.duration ?? MUTATOR_DURATION, false);
          }
        }
        break;
      }

      case MSG.GAME_OVER: {
        if (this.phase !== MATCH_PHASES.GAME_OVER) {
          this._finishMatch(packet.winnerSide, packet.reason || 'MATCH OVER!', false);
        }
        break;
      }

      default:
        break;
    }
  }

  // ---------------------------------------------------------------------------
  // Internal Reset & Phase Helpers
  // ---------------------------------------------------------------------------

  _createClouds() {
    const arr = [];
    for (let i = 0; i < 12; i++) {
      arr.push({
        x: Math.random() * (WORLD_WIDTH + 600) - 300,
        y: Math.random() * (WORLD_HEIGHT + 340) - 170,
        scale: 0.65 + Math.random() * 0.9,
        speed: 10 + Math.random() * 18,
        layer: i < 5 ? 0 : 1,
        puffs: 3 + (i % 3),
      });
    }
    return arr;
  }

  _tileCenter(col, row) {
    const pt = gridToWorld(col, row);
    // Guard against gridToWorld returning top-left vs center
    const expectedCenterX = (col + 0.5) * TILE_SIZE;
    const expectedCenterY = (row + 0.5) * TILE_SIZE;
    if (pt && Math.abs(pt.x - expectedCenterX) < 2 && Math.abs(pt.y - expectedCenterY) < 2) {
      return pt;
    }
    return { x: expectedCenterX, y: expectedCenterY };
  }

  _safeSpawnPos(side) {
    const sp = getSpawnPos(side);
    if (sp && typeof sp.x === 'number' && typeof sp.y === 'number') {
      return { x: sp.x, y: sp.y };
    }
    const ped = getPedestalTile(side);
    return this._tileCenter(side === 0 ? ped.col + 2 : ped.col - 2, ped.row);
  }

  _resetEntities() {
    this.blocks.clear();
    this.scrapItems = [];
    this.crates = [];
    this.projectiles = [];
    this.peels = [];
    this.windCones = [];
    this.malletSwings = [];
    this.particles = [];
    this.floatingTexts = [];
    this.activeMutator = null;
    this.lastMutatorId = null;
    this.shrinkLevel = 0;
    this.shrinkWarn = false;
    this.shrinkWarnTimer = 0;
    this.pendingShrinkTarget = 0;
    this.scrapSpawnTimer = SCRAP_SPAWN_INTERVAL;
    this.crateSpawnTimer = 5.0;
    this.mutatorTimer = MUTATOR_INTERVAL * 0.65;
    this.winnerSide = -1;
    this.gameOverReason = '';
    this._gameOverEmitted = false;
    this.hitstopTimer = 0;
    this.shakeTime = 0;
    this.shakeMag = 0;
    this.lastBeepSec = -1;
    this.fogProgress = 1;
    this.bridgeSlam = 0;

    this.players = [0, 1].map((side) => {
      const sp = this._safeSpawnPos(side);
      const aimAngle = side === 0 ? 0 : Math.PI;
      return {
        side,
        x: sp.x,
        y: sp.y,
        vx: 0,
        vy: 0,
        aimX: Math.cos(aimAngle),
        aimY: Math.sin(aimAngle),
        aimAngle,
        scrap: START_SCRAP,
        kos: 0,
        weapon: 'plunger',
        ammo: Infinity,
        fireCooldown: 0,
        dashCooldown: 0,
        dashTimer: 0,
        dashDirX: Math.cos(aimAngle),
        dashDirY: Math.sin(aimAngle),
        invulnTimer: 0,
        respawnTimer: 0,
        falling: false,
        fallTimer: 0,
        fallStartX: sp.x,
        fallStartY: sp.y,
        fallCause: '',
        slipTimer: 0,
        slipVx: 0,
        slipVy: 0,
        bigHeadTimer: 0,
        hitFlash: 0,
        slimeTimer: 0,
        squelchCooldown: 0,
        springCooldown: 0,
        mattressCooldown: 0,
        walkCycle: 0,
        squashX: 1,
        squashY: 1,
        targetX: sp.x,
        targetY: sp.y,
        hasNetTarget: false,
        lastAttacker: -1,
        lastAttackerTimer: 0,
        carryingChicken: -1,
      };
    });

    this.chickens = [0, 1].map((side) => {
      const ped = getPedestalTile(side);
      const pos = this._tileCenter(ped.col, ped.row);
      return {
        side,
        state: 'pedestal',
        carrier: -1,
        x: pos.x,
        y: pos.y,
        homeX: pos.x,
        homeY: pos.y,
        dropTimer: 0,
        bobPhase: side * 1.9,
        squeakPulse: 0,
      };
    });

    // Spawn initial scrap on both islands
    for (let side = 0; side < 2; side++) {
      for (let i = 0; i < SCRAP_INITIAL_COUNT; i++) {
        this._spawnScrapOnIsland(side);
      }
    }
  }

  _enterPhase(nextPhase, duration, broadcast = false) {
    this.phase = nextPhase;
    this.phaseElapsed = 0;
    this.lastBeepSec = -1;
    if (typeof duration === 'number') {
      this.timeLeft = duration;
    }

    if (nextPhase === MATCH_PHASES.LOBBY) {
      this.fogProgress = 0;
      this.bridgeSlam = 1;
    } else if (nextPhase === MATCH_PHASES.BUILD) {
      this.fogProgress = 1;
      this.bridgeSlam = 0;
      this.activeMutator = null;
      this.shrinkLevel = 0;
      this.shrinkWarn = false;
    } else if (nextPhase === MATCH_PHASES.REVEAL) {
      this.timeLeft = duration ?? REVEAL_DURATION;
      this.removeMode = false;
      this.bridgeSlam = 0;
      this.sfx?.horn?.();
      this._addShake(0.45, 7);
      // Reset players cleanly back to home spawns for fair brawl start
      for (const p of this.players) {
        const sp = this._safeSpawnPos(p.side);
        p.x = sp.x;
        p.y = sp.y;
        p.targetX = sp.x;
        p.targetY = sp.y;
        p.vx = 0;
        p.vy = 0;
        p.falling = false;
        p.respawnTimer = 0;
        p.invulnTimer = 0.8;
      }
      if (this.mode === 'multi') {
        this._sendBuildSnapshot();
      }
    } else if (nextPhase === MATCH_PHASES.BRAWL) {
      this.timeLeft = duration ?? BRAWL_DURATION;
      this.fogProgress = 0;
      this.bridgeSlam = 1;
      this.crateSpawnTimer = 4.0;
      this.mutatorTimer = 14.0;
      this._spawnFloatingText(WORLD_WIDTH * 0.5, WORLD_HEIGHT * 0.35, 'BRAWL!', '#fde047', 1.6);
      this.sfx?.horn?.();
    }

    this.onPhaseChange(nextPhase);
    if (broadcast && this.mode === 'multi' && this.isHost) {
      this.onNetSend(MSG.PHASE_CHANGE, { phase: nextPhase, timeLeft: this.timeLeft });
    }
    this._emitHud(true);
  }

  _sendBuildSnapshot() {
    const mine = [];
    for (const b of this.blocks.values()) {
      if (b.owner === this.localSide) {
        mine.push({ col: b.col, row: b.row, type: b.type, hp: b.hp });
      }
    }
    this.onNetSend(MSG.BUILD_SNAPSHOT, { side: this.localSide, blocks: mine });
  }

  _snapCameraImmediate() {
    const target = this._getDesiredCamera();
    this.camX = target.x;
    this.camY = target.y;
    this.camScale = target.scale;
  }

  _getDesiredCamera() {
    const padX = 54;
    const padY = 82;

    if (this.phase === MATCH_PHASES.BUILD) {
      const islandStartX = this.localSide === 0 ? 0 : (ISLAND_COLS + BRIDGE_COLS) * TILE_SIZE;
      const islandW = ISLAND_COLS * TILE_SIZE + TILE_SIZE * 0.6;
      const islandH = ISLAND_ROWS * TILE_SIZE + TILE_SIZE * 0.6;
      const centerX = islandStartX + ISLAND_COLS * TILE_SIZE * 0.5;
      const centerY = WORLD_HEIGHT * 0.5;
      const scaleX = (this.viewW - padX * 1.4) / islandW;
      const scaleY = (this.viewH - padY * 1.7) / islandH;
      return {
        x: centerX,
        y: centerY + 6,
        scale: clamp(Math.min(scaleX, scaleY), 0.45, 2.2),
      };
    }

    const fullW = WORLD_WIDTH + 90;
    const fullH = WORLD_HEIGHT + 135;
    const scaleX = this.viewW / fullW;
    const scaleY = this.viewH / fullH;
    let baseScale = clamp(Math.min(scaleX, scaleY), 0.35, 1.85);
    if (this.phase === MATCH_PHASES.LOBBY) {
      baseScale *= 0.96;
    }
    let targetX = WORLD_WIDTH * 0.5;
    let targetY = WORLD_HEIGHT * 0.5 + 8;

    if (this.phase === MATCH_PHASES.BRAWL) {
      const lp = this.players[this.localSide];
      if (lp) {
        targetX = lerp(WORLD_WIDTH * 0.5, lp.x, 0.08);
        targetY = lerp(WORLD_HEIGHT * 0.5 + 8, lp.y, 0.05);
      }
    }

    return { x: targetX, y: targetY, scale: baseScale };
  }

  _screenToWorld(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    return {
      x: (sx - this.viewW * 0.5) / this.camScale + this.camX,
      y: (sy - this.viewH * 0.5) / this.camScale + this.camY,
    };
  }

  // ---------------------------------------------------------------------------
  // Main Update Loop
  // ---------------------------------------------------------------------------

  _update(dt) {
    this.elapsed += dt;
    this.phaseElapsed += dt;

    // Clouds always drift pleasantly
    for (const c of this.clouds) {
      c.x += c.speed * dt;
      if (c.x > WORLD_WIDTH + 340) {
        c.x = -320;
        c.y = Math.random() * (WORLD_HEIGHT + 300) - 150;
      }
    }

    // Update particles & floating texts even during brief hitstop/reveal
    this._updateParticles(dt);
    this._updateFloatingTexts(dt);

    // Camera shake decay
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
    }

    // Hitstop freeze frame for chunky mallet bonks!
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      this._updateCamera(dt);
      return;
    }

    // Phase-specific logic
    if (this.phase === MATCH_PHASES.LOBBY) {
      for (const ch of this.chickens) {
        ch.bobPhase += dt * 4.2;
      }
      for (const p of this.players) {
        p.walkCycle += dt * 5;
      }
    } else if (this.phase === MATCH_PHASES.BUILD) {
      this._updateBuildPhase(dt);
    } else if (this.phase === MATCH_PHASES.REVEAL) {
      this._updateRevealPhase(dt);
    } else if (this.phase === MATCH_PHASES.BRAWL) {
      this._updateBrawlPhase(dt);
    } else if (this.phase === MATCH_PHASES.GAME_OVER) {
      for (const ch of this.chickens) {
        ch.bobPhase += dt * 5;
      }
    }

    // Smooth camera update
    this._updateCamera(dt);

    // Network position sync (~20Hz)
    if (this.mode === 'multi' && (this.phase === MATCH_PHASES.BUILD || this.phase === MATCH_PHASES.BRAWL)) {
      this.netSyncTimer -= dt;
      if (this.netSyncTimer <= 0) {
        this.netSyncTimer = 1 / NET_SYNC_HZ;
        this._sendSyncPos();
      }
    }

    // Throttled HUD updates (~12Hz)
    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.08;
      this._emitHud(false);
    }
  }

  _updateCamera(dt) {
    const target = this._getDesiredCamera();
    const rate = this.phase === MATCH_PHASES.REVEAL ? 3.5 : 6.0;
    const f = 1 - Math.exp(-rate * dt);
    this.camX = lerp(this.camX, target.x, f);
    this.camY = lerp(this.camY, target.y, f);
    this.camScale = lerp(this.camScale, target.scale, f);
  }

  _updateBuildPhase(dt) {
    // Fog stays thick over opponent during Build
    this.fogProgress = lerp(this.fogProgress, 1, 1 - Math.exp(-8 * dt));
    this.bridgeSlam = 0;

    // Timer (host or solo authoritative)
    if (this.isHost) {
      this.timeLeft -= dt;
      const ceilSec = Math.ceil(this.timeLeft);
      if (ceilSec <= 5 && ceilSec >= 1 && ceilSec !== this.lastBeepSec) {
        this.lastBeepSec = ceilSec;
        this.sfx?.beep?.(ceilSec === 1 ? 1.45 : 1.0);
      }
      if (this.timeLeft <= 0) {
        this.timeLeft = 0;
        this._enterPhase(MATCH_PHASES.REVEAL, REVEAL_DURATION, true);
        return;
      }
    } else if (this.timeLeft > 0) {
      this.timeLeft = Math.max(0, this.timeLeft - dt);
    }

    // Scrap spawning
    this.scrapSpawnTimer -= dt;
    if (this.scrapSpawnTimer <= 0) {
      this.scrapSpawnTimer = SCRAP_SPAWN_INTERVAL;
      this._spawnScrapOnIsland(this.localSide);
      if (this.mode === 'solo') {
        this._spawnScrapOnIsland(1);
      }
    }

    // Update local player movement inside island bounds
    const lp = this.players[this.localSide];
    this._updatePlayerTimers(lp, dt);
    this._applyPlayerMovement(lp, this.input.moveX, this.input.moveY, dt, true);
    this._updateAim(lp, this.input.moveX, this.input.moveY);

    // Update bot during solo build
    if (this.mode === 'solo') {
      this._updateBotBuild(this.players[1], dt);
    } else {
      this._lerpRemotePlayer(this.players[1 - this.localSide], dt);
    }

    // Update block animations
    this._updateBlocks(dt);

    // Update scrap pickups (magnet + bob)
    this._updateScrap(dt);

    // Chicken bobbing
    for (const ch of this.chickens) {
      ch.bobPhase += dt * 4.5;
    }
  }

  _updateRevealPhase(dt) {
    this.timeLeft -= dt;
    const prog = clamp(1 - this.timeLeft / REVEAL_DURATION, 0, 1);
    this.fogProgress = clamp(1 - easeOutCubic(prog * 1.35), 0, 1);
    const prevSlam = this.bridgeSlam;
    this.bridgeSlam = easeOutBack(clamp((prog - 0.12) / 0.55, 0, 1));
    if (prevSlam < 0.9 && this.bridgeSlam >= 0.9) {
      // Bridge slam dust!
      for (let c = ISLAND_COLS; c < ISLAND_COLS + BRIDGE_COLS; c++) {
        const pos = this._tileCenter(c, BRIDGE_ROW_START + 1);
        this._spawnBurst(pos.x, pos.y, '#e2e8f0', 8, 'circle');
      }
      this._addShake(0.25, 6);
    }

    for (const ch of this.chickens) {
      ch.bobPhase += dt * 7;
    }
    this._updateBlocks(dt);

    if (this.isHost && this.timeLeft <= 0) {
      this._enterPhase(MATCH_PHASES.BRAWL, BRAWL_DURATION, true);
    } else if (!this.isHost && this.timeLeft <= 0) {
      this.timeLeft = 0;
    }
  }

  _updateBrawlPhase(dt) {
    this.fogProgress = 0;
    this.bridgeSlam = 1;

    // Timer
    if (this.isHost) {
      this.timeLeft -= dt;
      const ceilSec = Math.ceil(this.timeLeft);
      if (ceilSec <= 5 && ceilSec >= 1 && ceilSec !== this.lastBeepSec) {
        this.lastBeepSec = ceilSec;
        this.sfx?.beep?.(ceilSec === 1 ? 1.5 : 1.0);
      }
      if (this.timeLeft <= 0) {
        this.timeLeft = 0;
        this._resolveTimeUpWinner();
        return;
      }

      // Crate spawns
      this.crateSpawnTimer -= dt;
      if (this.crateSpawnTimer <= 0) {
        this.crateSpawnTimer = CRATE_SPAWN_INTERVAL;
        if (this.crates.length < 3) {
          this._spawnMysteryCrate();
        }
      }

      // Mutator cycle
      this._updateMutatorHost(dt);
    } else if (this.timeLeft > 0) {
      this.timeLeft = Math.max(0, this.timeLeft - dt);
    }

    // Active mutator timer & ambient fx
    if (this.activeMutator) {
      this.activeMutator.timeLeft = Math.max(0, this.activeMutator.timeLeft - dt);
      if (this.activeMutator.id === 'low_gravity' && Math.random() < dt * 18) {
        this.particles.push({
          x: Math.random() * WORLD_WIDTH,
          y: Math.random() * WORLD_HEIGHT,
          vx: (Math.random() - 0.5) * 18,
          vy: -35 - Math.random() * 35,
          size: 3 + Math.random() * 4,
          color: '#c084fc',
          stroke: null,
          life: 0.9,
          maxLife: 0.9,
          gravity: -15,
          shape: 'circle',
          rot: 0,
          vrot: 0,
        });
      }
      if (this.isHost && this.activeMutator.timeLeft <= 0) {
        this._clearMutator();
        if (this.mode === 'multi') {
          this.onNetSend(MSG.MUTATOR, { id: null });
        }
      }
    }

    // Local player update
    const lp = this.players[this.localSide];
    this._updatePlayerTimers(lp, dt);
    if (lp.falling) {
      this._updateVoidFall(lp, dt);
    } else if (lp.respawnTimer > 0) {
      lp.respawnTimer -= dt;
      if (lp.respawnTimer <= 0) {
        this._respawnPlayer(lp);
      }
    } else {
      this._applyPlayerMovement(lp, this.input.moveX, this.input.moveY, dt, false);
      this._updateAim(lp, this.input.moveX, this.input.moveY);
      if (this.input.fireHeld) {
        this._tryFireWeapon(lp, true);
      }
      this._checkPlayerFloorEffects(lp, dt, true);
      this._checkPlayerVoid(lp, true);
    }

    // Opponent update (Bot in solo, lerped remote in multi)
    const opp = this.players[1 - this.localSide];
    this._updatePlayerTimers(opp, dt);
    if (this.mode === 'solo') {
      if (opp.falling) {
        this._updateVoidFall(opp, dt);
      } else if (opp.respawnTimer > 0) {
        opp.respawnTimer -= dt;
        if (opp.respawnTimer <= 0) {
          this._respawnPlayer(opp);
        }
      } else {
        this._updateBotBrawl(opp, dt);
        this._checkPlayerFloorEffects(opp, dt, true);
        this._checkPlayerVoid(opp, true);
      }
    } else {
      if (opp.falling) {
        this._updateVoidFall(opp, dt);
      } else if (opp.respawnTimer > 0) {
        opp.respawnTimer -= dt;
        if (opp.respawnTimer <= 0) {
          this._respawnPlayer(opp);
        }
      } else {
        this._lerpRemotePlayer(opp, dt);
      }
    }

    // Soft player-vs-player bump so they don't stack invisibly
    if (!lp.falling && !opp.falling && lp.respawnTimer <= 0 && opp.respawnTimer <= 0) {
      const dx = opp.x - lp.x;
      const dy = opp.y - lp.y;
      const d = Math.hypot(dx, dy);
      const minD = PLAYER_RADIUS * 1.95;
      if (d > 0.01 && d < minD) {
        const nx = dx / d;
        const ny = dy / d;
        const push = (minD - d) * 0.5;
        if (this.mode === 'solo') {
          lp.x -= nx * push;
          lp.y -= ny * push;
          opp.x += nx * push;
          opp.y += ny * push;
        } else {
          lp.x -= nx * push;
          lp.y -= ny * push;
        }
        // Dash bump bonus!
        if (lp.dashTimer > 0) {
          this._applyKnockback(opp, nx * 240, ny * 240, lp.side, null, true);
        } else if (this.mode === 'solo' && opp.dashTimer > 0) {
          this._applyKnockback(lp, -nx * 240, -ny * 240, opp.side, null, true);
        }
      }
    }

    // Update blocks, crates, projectiles, peels, wind cones, mallet swings, chickens
    this._updateBlocks(dt);
    this._updateCrates(dt);
    this._updateProjectiles(dt);
    this._updatePeels(dt);
    this._updateWindCones(dt);
    this._updateMalletSwings(dt);
    this._updateChickens(dt);
  }

  _updateMutatorHost(dt) {
    if (this.shrinkWarn) {
      this.shrinkWarnTimer -= dt;
      if (this.shrinkWarnTimer <= 0) {
        this.shrinkWarn = false;
        this.shrinkLevel = this.pendingShrinkTarget;
        this._addShake(0.35, 8);
        this.sfx?.breakBlock?.();
        this._spawnFloatingText(WORLD_WIDTH * 0.5, WORLD_HEIGHT * 0.25, 'EDGES DROPPED!', '#f87171', 1.25);
      }
    }

    if (this.activeMutator) return;

    this.mutatorTimer -= dt;
    if (this.mutatorTimer <= 0) {
      this.mutatorTimer = MUTATOR_INTERVAL;
      const pool = MUTATORS.filter((m) => m.id !== this.lastMutatorId);
      const chosen = pool[Math.floor(Math.random() * pool.length)] || MUTATORS[0];
      if (chosen) {
        this._activateMutator(chosen, MUTATOR_DURATION, true);
      }
    }
  }

  _activateMutator(def, duration, broadcast) {
    this.lastMutatorId = def.id;
    this.activeMutator = {
      id: def.id,
      name: def.name,
      banner: def.banner,
      color: def.color,
      icon: def.icon,
      timeLeft: duration,
      duration,
    };
    this.sfx?.mutatorAlert?.();
    this._addShake(0.3, 5);
    this._spawnFloatingText(WORLD_WIDTH * 0.5, WORLD_HEIGHT * 0.2, def.banner || def.name.toUpperCase(), def.color, 1.35);

    if (def.id === 'shrinking_island') {
      this.pendingShrinkTarget = 1;
      this.shrinkWarn = true;
      this.shrinkWarnTimer = 1.8;
    }

    if (broadcast && this.mode === 'multi' && this.isHost) {
      this.onNetSend(MSG.MUTATOR, { id: def.id, duration });
    }
    this._emitHud(true);
  }

  _clearMutator() {
    if (this.activeMutator && this.activeMutator.id === 'shrinking_island') {
      this.shrinkLevel = 0;
      this.shrinkWarn = false;
      this.pendingShrinkTarget = 0;
    }
    this.activeMutator = null;
    this._emitHud(true);
  }

  // ---------------------------------------------------------------------------
  // Player Physics, Movement & Collisions
  // ---------------------------------------------------------------------------

  _updatePlayerTimers(p, dt) {
    p.fireCooldown = Math.max(0, p.fireCooldown - dt);
    p.dashCooldown = Math.max(0, p.dashCooldown - dt);
    p.dashTimer = Math.max(0, p.dashTimer - dt);
    p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    p.slipTimer = Math.max(0, p.slipTimer - dt);
    p.bigHeadTimer = Math.max(0, p.bigHeadTimer - dt);
    p.hitFlash = Math.max(0, p.hitFlash - dt);
    p.slimeTimer = Math.max(0, p.slimeTimer - dt);
    p.squelchCooldown = Math.max(0, p.squelchCooldown - dt);
    p.springCooldown = Math.max(0, p.springCooldown - dt);
    p.mattressCooldown = Math.max(0, p.mattressCooldown - dt);
    p.lastAttackerTimer = Math.max(0, p.lastAttackerTimer - dt);
    if (p.lastAttackerTimer <= 0) p.lastAttacker = -1;
    // Spring squash/stretch back to 1
    p.squashX = lerp(p.squashX, 1, 1 - Math.exp(-12 * dt));
    p.squashY = lerp(p.squashY, 1, 1 - Math.exp(-12 * dt));
  }

  _updateAim(p, moveX, moveY) {
    if (p.side === this.localSide && this.input.aimActive) {
      const m = Math.hypot(this.input.aimX, this.input.aimY);
      if (m > 0.15) {
        p.aimAngle = Math.atan2(this.input.aimY, this.input.aimX);
        p.aimX = Math.cos(p.aimAngle);
        p.aimY = Math.sin(p.aimAngle);
        return;
      }
    }
    const mm = Math.hypot(moveX, moveY);
    if (mm > 0.15) {
      p.aimAngle = Math.atan2(moveY, moveX);
      p.aimX = Math.cos(p.aimAngle);
      p.aimY = Math.sin(p.aimAngle);
    }
  }

  _applyPlayerMovement(p, moveX, moveY, dt, buildClamp) {
    const mutId = this.activeMutator ? this.activeMutator.id : null;
    const isIce = mutId === 'slippery_ice' && !buildClamp;
    const isLowG = mutId === 'low_gravity' && !buildClamp;
    const isTurbo = mutId === 'turbo_speed' && !buildClamp;

    let speedMult = 1.0;
    if (isTurbo) speedMult *= 1.55;
    if (p.slimeTimer > 0 && !buildClamp) speedMult *= 0.35;
    if (p.carryingChicken >= 0) speedMult *= 0.92;

    const maxSpeed = PLAYER_BASE_SPEED * speedMult;

    if (p.slipTimer > 0) {
      // Hilarious helpless banana spin slide!
      p.vx = lerp(p.vx, p.slipVx, 1 - Math.exp(-2 * dt));
      p.vy = lerp(p.vy, p.slipVy, 1 - Math.exp(-2 * dt));
      p.slipVx *= Math.pow(0.28, dt);
      p.slipVy *= Math.pow(0.28, dt);
      p.aimAngle += dt * 16;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    } else if (p.dashTimer > 0) {
      p.vx = p.dashDirX * DASH_SPEED * (isTurbo ? 1.2 : 1.0);
      p.vy = p.dashDirY * DASH_SPEED * (isTurbo ? 1.2 : 1.0);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (Math.random() < 0.75) {
        this.particles.push({
          x: p.x,
          y: p.y + 8,
          vx: -p.dashDirX * 40 + (Math.random() - 0.5) * 30,
          vy: -p.dashDirY * 40 + (Math.random() - 0.5) * 30,
          size: 5 + Math.random() * 4,
          color: '#ffffff',
          stroke: INK,
          life: 0.25,
          maxLife: 0.25,
          gravity: 0,
          shape: 'circle',
          rot: 0,
          vrot: 0,
        });
      }
    } else {
      const accel = isIce ? 4.2 : isLowG ? 7.5 : 14.5;
      const drag = isIce ? 1.35 : isLowG ? 3.2 : 10.5;
      const targetVx = moveX * maxSpeed;
      const targetVy = moveY * maxSpeed;
      const hasInput = Math.hypot(moveX, moveY) > 0.08;
      const rate = hasInput ? accel : drag;
      const f = 1 - Math.exp(-rate * dt);
      p.vx = lerp(p.vx, targetVx, f);
      p.vy = lerp(p.vy, targetVy, f);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }

    const spd = Math.hypot(p.vx, p.vy);
    if (spd > 15) {
      p.walkCycle += dt * (spd / 28);
    }

    // Clamp cleanly to own island during BUILD so you never accidentally fall while building
    if (buildClamp) {
      const minCol = p.side === 0 ? 0 : ISLAND_COLS + BRIDGE_COLS;
      const maxCol = minCol + ISLAND_COLS;
      p.x = clamp(p.x, minCol * TILE_SIZE + PLAYER_RADIUS + 2, maxCol * TILE_SIZE - PLAYER_RADIUS - 2);
      p.y = clamp(p.y, PLAYER_RADIUS + 2, ISLAND_ROWS * TILE_SIZE - PLAYER_RADIUS - 2);
    }

    // Resolve collisions against solid blocks
    this._resolveSolidBlockCollisions(p, !buildClamp);
  }

  _lerpRemotePlayer(rp, dt) {
    if (!rp.hasNetTarget) return;
    const f = 1 - Math.exp(-15 * dt);
    const prevX = rp.x;
    const prevY = rp.y;
    rp.x = lerp(rp.x, rp.targetX, f);
    rp.y = lerp(rp.y, rp.targetY, f);
    const moved = Math.hypot(rp.x - prevX, rp.y - prevY) / Math.max(dt, 0.001);
    if (moved > 15) rp.walkCycle += dt * (moved / 28);
  }

  _resolveSolidBlockCollisions(p, allowMattressBounce) {
    const r = p.bigHeadTimer > 0 ? PLAYER_RADIUS * 1.15 : PLAYER_RADIUS;
    const minC = Math.floor((p.x - r - 4) / TILE_SIZE);
    const maxC = Math.floor((p.x + r + 4) / TILE_SIZE);
    const minR = Math.floor((p.y - r - 4) / TILE_SIZE);
    const maxR = Math.floor((p.y + r + 4) / TILE_SIZE);

    for (let row = minR; row <= maxR; row++) {
      for (let col = minC; col <= maxC; col++) {
        const b = this.blocks.get(tileKey(col, row));
        if (!b) continue;
        const def = BLOCKS[b.type];
        if (!def || !def.solid) continue;

        const rx = col * TILE_SIZE;
        const ry = row * TILE_SIZE;
        const closestX = clamp(p.x, rx, rx + TILE_SIZE);
        const closestY = clamp(p.y, ry, ry + TILE_SIZE);
        const dx = p.x - closestX;
        const dy = p.y - closestY;
        const dSq = dx * dx + dy * dy;
        if (dSq < r * r) {
          let nx = 0;
          let ny = 0;
          let overlap = 0;
          if (dSq > 0.0001) {
            const d = Math.sqrt(dSq);
            nx = dx / d;
            ny = dy / d;
            overlap = r - d;
          } else {
            // Inside box fallback: push toward nearest edge
            const dl = Math.abs(p.x - rx);
            const dr = Math.abs(rx + TILE_SIZE - p.x);
            const dt2 = Math.abs(p.y - ry);
            const db = Math.abs(ry + TILE_SIZE - p.y);
            const m = Math.min(dl, dr, dt2, db);
            if (m === dl) { nx = -1; overlap = dl + r; }
            else if (m === dr) { nx = 1; overlap = dr + r; }
            else if (m === dt2) { ny = -1; overlap = dt2 + r; }
            else { ny = 1; overlap = db + r; }
          }
          p.x += nx * overlap;
          p.y += ny * overlap;

          // Bouncy mattress ricochet!
          if (allowMattressBounce && b.type === 'mattress' && p.mattressCooldown <= 0) {
            const impactSpeed = Math.hypot(p.vx, p.vy);
            if (impactSpeed > 75 || p.dashTimer > 0) {
              const mutMult = this.activeMutator?.id === 'low_gravity' ? 1.4 : 1.0;
              const bounceSpeed = 430 * mutMult;
              p.vx = nx * bounceSpeed;
              p.vy = ny * bounceSpeed;
              p.dashTimer = 0;
              p.mattressCooldown = 0.22;
              p.squashX = Math.abs(nx) > 0.5 ? 0.65 : 1.35;
              p.squashY = Math.abs(ny) > 0.5 ? 0.65 : 1.35;
              b.wobbleTimer = 0.42;
              this.sfx?.boing?.();
              this._spawnFloatingText(p.x, p.y - 24, 'BOING!', '#f472b6', 1.15);
              this._spawnBurst(closestX, closestY, '#f9a8d4', 8, 'circle');
              if (this.mode === 'multi' && p.side === this.localSide) {
                this.onNetSend(MSG.BLOCK_UPDATE, { action: 'wobble', col: b.col, row: b.row });
              }
            }
          }
        }
      }
    }
  }

  _checkPlayerFloorEffects(p, dt, authoritative) {
    const { col, row } = worldToGrid(p.x, p.y);
    const b = this.blocks.get(tileKey(col, row));
    if (!b) return;

    if (b.type === 'slime' && b.owner !== p.side) {
      p.slimeTimer = 0.2;
      if (p.squelchCooldown <= 0 && Math.hypot(p.vx, p.vy) > 30) {
        p.squelchCooldown = 0.55;
        this.sfx?.squelch?.();
        const pos = this._tileCenter(col, row);
        this._spawnBurst(p.x, p.y + 8, '#84cc16', 3, 'bubble');
        if (Math.random() < 0.35) {
          this._spawnFloatingText(pos.x, pos.y - 16, 'SQUELCH!', '#a3e635', 0.85);
        }
      }
    } else if (b.type === 'spring' && p.springCooldown <= 0) {
      // Launch forward in movement or aim direction!
      let lx = p.vx;
      let ly = p.vy;
      if (Math.hypot(lx, ly) < 35) {
        lx = Math.cos(p.aimAngle);
        ly = Math.sin(p.aimAngle);
      } else {
        const m = Math.hypot(lx, ly);
        lx /= m;
        ly /= m;
      }
      const mutMult = this.activeMutator?.id === 'low_gravity' ? 1.35 : 1.0;
      p.vx = lx * 575 * mutMult;
      p.vy = ly * 575 * mutMult;
      p.dashTimer = 0;
      p.springCooldown = 0.55;
      p.squashX = 0.72;
      p.squashY = 1.38;
      b.coilTimer = 0.45;
      b.wobbleTimer = 0.35;
      this.sfx?.boing?.();
      this._spawnFloatingText(p.x, p.y - 24, 'YEET!', '#fde047', 1.25);
      this._spawnBurst(p.x, p.y + 6, '#facc15', 10, 'star');
      if (this.mode === 'multi' && authoritative) {
        this.onNetSend(MSG.BLOCK_UPDATE, { action: 'wobble', col: b.col, row: b.row });
      }
    } else if (b.type === 'trapdoor' && authoritative) {
      if (b.owner !== p.side && b.state === 'idle') {
        b.state = 'open';
        b.openTimer = 2.5;
        const pos = this._tileCenter(col, row);
        this.sfx?.trapdoorFall?.();
        this._spawnFloatingText(pos.x, pos.y - 18, Math.random() < 0.5 ? 'TRAP!' : 'WHOOPS!', '#ff4d6d', 1.35);
        this._spawnBurst(pos.x, pos.y, '#1b1f3b', 12, 'rect');
        if (this.mode === 'multi') {
          this.onNetSend(MSG.BLOCK_UPDATE, { action: 'open', col: b.col, row: b.row });
        }
        this._startVoidFall(p, 'trapdoor', true);
      } else if (b.state === 'open') {
        this._startVoidFall(p, 'trapdoor', true);
      }
    }
  }

  _checkPlayerVoid(p, authoritative) {
    if (p.falling || p.respawnTimer > 0) return;
    const { col, row } = worldToGrid(p.x, p.y);
    const b = this.blocks.get(tileKey(col, row));
    if (b && b.type === 'trapdoor' && b.state === 'open') {
      this._startVoidFall(p, 'trapdoor', authoritative);
      return;
    }
    if (!isTileWalkableBase(col, row, this.phase, this.shrinkLevel)) {
      this._startVoidFall(p, 'void', authoritative);
    }
  }

  _startVoidFall(p, cause, broadcast) {
    if (p.falling || p.respawnTimer > 0) return;
    p.falling = true;
    p.fallTimer = 0.55;
    p.fallStartX = p.x;
    p.fallStartY = p.y;
    p.fallCause = cause;
    p.dashTimer = 0;
    p.slipTimer = 0;

    // Drop any carried chicken cleanly onto nearest safe point (or return)
    this._dropCarriedChicken(p, broadcast);

    const killerSide = 1 - p.side;
    const kp = this.players[killerSide];
    if (kp) {
      kp.kos += 1;
    }

    this.sfx?.splashVoid?.();
    this._addShake(0.32, 7);
    this._spawnBurst(p.x, p.y, '#ffffff', 14, 'circle');
    const shout = cause === 'trapdoor' ? 'BYE!' : Math.random() < 0.5 ? 'SPLASH!' : 'BYE!';
    this._spawnFloatingText(p.x, p.y - 16, shout, '#38bdf8', 1.35);

    if (broadcast && this.mode === 'multi') {
      this.onNetSend(MSG.VOID_KO, {
        victim: p.side,
        cause,
        killerKos: kp ? kp.kos : 0,
      });
    }

    // Win check: 3 Void KOs!
    if (kp && kp.kos >= VOID_KO_TO_WIN && (this.mode === 'solo' || this.isHost)) {
      this._finishMatch(killerSide, `${VOID_KO_TO_WIN} VOID KOs!`, true);
    }
    this._emitHud(true);
  }

  _updateVoidFall(p, dt) {
    p.fallTimer -= dt;
    if (p.fallTimer <= 0) {
      p.falling = false;
      p.respawnTimer = Math.max(0.2, RESPAWN_TIME - 0.55);
    }
  }

  _respawnPlayer(p) {
    const sp = this._safeSpawnPos(p.side);
    p.x = sp.x;
    p.y = sp.y;
    p.targetX = sp.x;
    p.targetY = sp.y;
    p.vx = 0;
    p.vy = 0;
    p.invulnTimer = 1.6;
    p.slipTimer = 0;
    p.falling = false;
    p.weapon = 'plunger';
    p.ammo = Infinity;
    p.squashX = 1.35;
    p.squashY = 0.65;
    this._spawnBurst(p.x, p.y, TEAM_COLORS[p.side].light, 12, 'star');
  }

  _tryDash(p) {
    if (p.dashCooldown > 0 || p.slipTimer > 0) return false;
    let dx = this.input.moveX;
    let dy = this.input.moveY;
    if (p.side !== this.localSide || Math.hypot(dx, dy) < 0.15) {
      dx = Math.cos(p.aimAngle);
      dy = Math.sin(p.aimAngle);
    } else {
      const m = Math.hypot(dx, dy);
      dx /= m;
      dy /= m;
    }
    p.dashDirX = dx;
    p.dashDirY = dy;
    p.dashTimer = DASH_DURATION;
    p.dashCooldown = DASH_COOLDOWN;
    p.squashX = 1.35;
    p.squashY = 0.72;
    this.sfx?.whoosh?.();
    this._spawnBurst(p.x, p.y + 8, '#ffffff', 6, 'circle');
    return true;
  }

  _applyKnockback(target, kvx, kvy, attackerSide, effect, broadcast) {
    const mutMult = this.activeMutator?.id === 'low_gravity' ? 2.1 : 1.0;
    const fx = kvx * mutMult;
    const fy = kvy * mutMult;
    target.vx += fx;
    target.vy += fy;
    target.lastAttacker = attackerSide;
    target.lastAttackerTimer = 4.0;
    target.hitFlash = 0.16;

    if (effect === 'bighead') {
      target.bigHeadTimer = WEAPONS.bighead?.inflateDuration ?? 6;
      this.sfx?.squeak?.();
      this._spawnFloatingText(target.x, target.y - 28, 'BIG HEAD!', '#f472b6', 1.2);
    } else if (effect === 'slip') {
      target.slipTimer = 1.1;
      target.slipVx = fx;
      target.slipVy = fy;
      this.sfx?.bananaSlip?.();
      this._spawnFloatingText(target.x, target.y - 24, 'SLIP!', '#fde047', 1.15);
    } else if (effect === 'bonk') {
      this.sfx?.bonk?.();
      this.hitstopTimer = 0.05;
      this._addShake(0.24, 9);
      this._spawnFloatingText(target.x, target.y - 26, 'BONK!', '#ff9f1c', 1.3);
      this._dropCarriedChicken(target, broadcast);
    } else if (effect === 'tornado') {
      if (Math.hypot(fx, fy) > 150) {
        this._dropCarriedChicken(target, broadcast);
      }
    }

    if (broadcast && this.mode === 'multi') {
      this.onNetSend(MSG.HIT, {
        target: target.side,
        attacker: attackerSide,
        kvx: fx,
        kvy: fy,
        effect,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Building & Scrap
  // ---------------------------------------------------------------------------

  _getBuildTargetTile(p) {
    const reach = TILE_SIZE * 0.95;
    const tx = p.x + Math.cos(p.aimAngle) * reach;
    const ty = p.y + Math.sin(p.aimAngle) * reach;
    let g = worldToGrid(tx, ty);
    if (!isTileOnIsland(g.col, g.row, p.side)) {
      g = worldToGrid(p.x, p.y);
    }
    if (!isTileOnIsland(g.col, g.row, p.side)) return null;
    return g;
  }

  _canPlaceBlock(side, col, row, blockId) {
    const def = BLOCKS[blockId];
    const p = this.players[side];
    if (!def || !p) return { ok: false, reason: 'INVALID' };
    if (!isTileOnIsland(col, row, side)) return { ok: false, reason: 'OUT' };
    if (this.blocks.has(tileKey(col, row))) return { ok: false, reason: 'OCCUPIED' };
    const ped = getPedestalTile(side);
    if (col === ped.col && row === ped.row) return { ok: false, reason: 'PEDESTAL' };
    if (p.scrap < def.cost) return { ok: false, reason: 'NO SCRAP!' };

    // Don't trap player inside a solid block
    if (def.solid) {
      const rx = col * TILE_SIZE;
      const ry = row * TILE_SIZE;
      const cx = clamp(p.x, rx, rx + TILE_SIZE);
      const cy = clamp(p.y, ry, ry + TILE_SIZE);
      if (Math.hypot(p.x - cx, p.y - cy) < PLAYER_RADIUS - 1) {
        return { ok: false, reason: 'BLOCKED' };
      }
    }
    return { ok: true, reason: '' };
  }

  _tryPlaceBlock(side, col, row, blockId, isLocal) {
    const check = this._canPlaceBlock(side, col, row, blockId);
    const pos = this._tileCenter(col, row);
    if (!check.ok) {
      if (isLocal && check.reason === 'NO SCRAP!') {
        this._spawnFloatingText(pos.x, pos.y - 10, 'NEED SCRAP!', '#ff6b6b', 0.9);
      } else if (isLocal && check.reason === 'PEDESTAL') {
        this._spawnFloatingText(pos.x, pos.y - 10, 'CHICKEN SPOT!', '#fde047', 0.85);
      }
      return false;
    }

    const def = BLOCKS[blockId];
    const p = this.players[side];
    p.scrap -= def.cost;
    const key = tileKey(col, row);
    this.blocks.set(key, {
      col,
      row,
      key,
      owner: side,
      type: blockId,
      hp: def.maxHp,
      maxHp: def.maxHp,
      wobble: 0.45,
      wobbleTimer: 0.28,
      state: 'idle',
      openTimer: 0,
      coilTimer: 0,
      hurtFlash: 0,
      createdAt: this.elapsed,
    });

    if (isLocal || this.phase !== MATCH_PHASES.BUILD) {
      this.sfx?.placeBlock?.();
      this._spawnBurst(pos.x, pos.y, '#e2e8f0', 8, 'circle');
      this._spawnFloatingText(pos.x, pos.y - 18, def.shortName || def.name, def.color || '#ffffff', 0.95);
    }

    if (isLocal) {
      this._emitHud(true);
    }
    return true;
  }

  _tryRemoveBlock(side, col, row, isLocal) {
    const key = tileKey(col, row);
    const b = this.blocks.get(key);
    if (!b || b.owner !== side) return false;
    const def = BLOCKS[b.type];
    const refund = Math.max(1, Math.floor((def?.cost ?? 1) * 0.5));
    this.players[side].scrap = Math.min(99, this.players[side].scrap + refund);
    this.blocks.delete(key);
    const pos = this._tileCenter(col, row);
    if (isLocal) {
      this.sfx?.breakBlock?.();
      this._spawnBurst(pos.x, pos.y, def?.color || '#d6b48a', 8, 'rect');
      this._spawnFloatingText(pos.x, pos.y - 16, `+${refund} SCRAP`, '#fde047', 0.9);
      this._emitHud(true);
    }
    return true;
  }

  _damageBlock(b, amount, broadcast) {
    if (!b || b.type === 'trapdoor') return;
    b.hp -= amount;
    b.hurtFlash = 0.16;
    b.wobbleTimer = 0.22;
    const pos = this._tileCenter(b.col, b.row);
    if (b.hp <= 0) {
      this._spawnBlockBreakParticles(b);
      this.sfx?.breakBlock?.();
      this.blocks.delete(b.key);
    } else {
      this._spawnBurst(pos.x, pos.y, '#ffffff', 4, 'circle');
    }
    if (broadcast && this.mode === 'multi') {
      this.onNetSend(MSG.BLOCK_UPDATE, {
        action: 'damage',
        col: b.col,
        row: b.row,
        hp: b.hp,
      });
    }
  }

  _spawnBlockBreakParticles(b) {
    const def = BLOCKS[b.type];
    const pos = this._tileCenter(b.col, b.row);
    const color = def?.color || '#d9a066';
    this._spawnBurst(pos.x, pos.y, color, 14, 'confetti');
  }

  _updateBlocks(dt) {
    for (const [key, b] of this.blocks.entries()) {
      if (b.wobbleTimer > 0) b.wobbleTimer = Math.max(0, b.wobbleTimer - dt);
      if (b.coilTimer > 0) b.coilTimer = Math.max(0, b.coilTimer - dt);
      if (b.hurtFlash > 0) b.hurtFlash = Math.max(0, b.hurtFlash - dt);
      if (b.type === 'trapdoor' && b.state === 'open') {
        b.openTimer -= dt;
        if (b.openTimer <= 0) {
          this.blocks.delete(key);
        }
      }
    }
  }

  _spawnScrapOnIsland(side) {
    let count = 0;
    for (const s of this.scrapItems) {
      if (s.side === side) count++;
    }
    if (count >= MAX_SCRAP) return;
    const ped = getPedestalTile(side);
    const spawnPos = getSpawnPos(side);
    const minSpawnDist = TILE_SIZE * 1.6;
    const baseCol = side === 0 ? 0 : ISLAND_COLS + BRIDGE_COLS;
    for (let attempt = 0; attempt < 24; attempt++) {
      const col = baseCol + Math.floor(Math.random() * ISLAND_COLS);
      const row = Math.floor(Math.random() * ISLAND_ROWS);
      if (col === ped.col && row === ped.row) continue;
      if (this.blocks.has(tileKey(col, row))) continue;
      const pos = this._tileCenter(col, row);
      if (dist(pos.x, pos.y, spawnPos.x, spawnPos.y) < minSpawnDist) continue;
      const jx = pos.x + (Math.random() - 0.5) * 16;
      const jy = pos.y + (Math.random() - 0.5) * 16;
      this.scrapItems.push({
        id: this._nextEntityId++,
        side,
        x: jx,
        y: jy,
        bobPhase: Math.random() * Math.PI * 2,
        value: 1,
        spawnPop: 0.01,
      });
      return;
    }
  }

  _updateScrap(dt) {
    for (let i = this.scrapItems.length - 1; i >= 0; i--) {
      const s = this.scrapItems[i];
      s.bobPhase += dt * 4.5;
      s.spawnPop = Math.min(1, s.spawnPop + dt * 5);

      const ownerPlayer = this.players[s.side];
      if (!ownerPlayer) continue;
      const d = dist(ownerPlayer.x, ownerPlayer.y, s.x, s.y);
      if (d < 56) {
        const pull = 280 * dt;
        const nx = (ownerPlayer.x - s.x) / Math.max(d, 0.01);
        const ny = (ownerPlayer.y - s.y) / Math.max(d, 0.01);
        s.x += nx * pull;
        s.y += ny * pull;
      }
      if (d < 24) {
        ownerPlayer.scrap += s.value;
        if (s.side === this.localSide) {
          this.sfx?.scrapPickup?.();
          this._spawnFloatingText(s.x, s.y - 10, '+1', '#fde047', 0.95);
          this._spawnBurst(s.x, s.y, '#fde047', 6, 'star');
          this._emitHud(true);
        }
        this.scrapItems.splice(i, 1);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Mystery Crates & Weapons
  // ---------------------------------------------------------------------------

  _spawnMysteryCrate() {
    const col = ISLAND_COLS + Math.floor(Math.random() * BRIDGE_COLS);
    const row = BRIDGE_ROW_START + Math.floor(Math.random() * BRIDGE_ROWS);
    const pos = this._tileCenter(col, row);
    const crate = {
      id: this._nextEntityId++,
      x: pos.x + (Math.random() - 0.5) * 14,
      y: pos.y + (Math.random() - 0.5) * 14,
      z: 240,
      vz: 0,
      landed: false,
      bobPhase: 0,
      life: 24,
    };
    this.crates.push(crate);
    if (this.mode === 'multi' && this.isHost) {
      this.onNetSend(MSG.CRATE_SPAWN, { id: crate.id, x: crate.x, y: crate.y });
    }
  }

  _updateCrates(dt) {
    for (let i = this.crates.length - 1; i >= 0; i--) {
      const c = this.crates[i];
      c.bobPhase += dt * 4;
      c.life -= dt;
      if (!c.landed) {
        c.vz += 180 * dt;
        c.z -= Math.min(c.vz, 130) * dt;
        if (c.z <= 0) {
          c.z = 0;
          c.landed = true;
          this._spawnBurst(c.x, c.y, '#fde047', 8, 'circle');
        }
      } else {
        for (const p of this.players) {
          if (p.falling || p.respawnTimer > 0) continue;
          if (this.mode === 'multi' && p.side !== this.localSide) continue;
          if (dist(p.x, p.y, c.x, c.y) < PLAYER_RADIUS + 20) {
            const pick = SPECIAL_WEAPONS[Math.floor(Math.random() * SPECIAL_WEAPONS.length)] || 'banana';
            const def = WEAPONS[pick];
            p.weapon = pick;
            p.ammo = def?.ammo ?? 5;
            this.sfx?.crateOpen?.();
            this._spawnBurst(c.x, c.y, def?.color || '#fde047', 16, 'confetti');
            this._spawnFloatingText(p.x, p.y - 30, (def?.name || pick).toUpperCase() + '!', def?.color || '#fde047', 1.15);
            if (this.mode === 'multi') {
              this.onNetSend(MSG.PICKUP_CRATE, { id: c.id, side: p.side, weapon: pick });
            }
            this.crates.splice(i, 1);
            this._emitHud(true);
            break;
          }
        }
      }
      if (c.life <= 0) {
        this.crates.splice(i, 1);
      }
    }
  }

  _tryFireWeapon(p, isAuthoritative) {
    if (p.fireCooldown > 0 || p.slipTimer > 0 || p.falling || p.respawnTimer > 0) return false;
    const def = WEAPONS[p.weapon] || WEAPONS.plunger;
    p.fireCooldown = def.cooldown ?? 0.35;

    this._spawnWeaponAttack(p, p.weapon, p.x, p.y, p.aimAngle, isAuthoritative);

    if (isAuthoritative && this.mode === 'multi') {
      this.onNetSend(MSG.FIRE, {
        side: p.side,
        weapon: p.weapon,
        x: p.x,
        y: p.y,
        angle: p.aimAngle,
      });
    }

    if (p.weapon !== 'plunger' && Number.isFinite(p.ammo)) {
      p.ammo -= 1;
      if (p.ammo <= 0) {
        p.weapon = 'plunger';
        p.ammo = Infinity;
      }
    }
    this._emitHud(true);
    return true;
  }

  _spawnWeaponAttack(p, weaponId, x, y, angle, isAuthoritative) {
    const def = WEAPONS[weaponId] || WEAPONS.plunger;
    const isGiant = this.activeMutator?.id === 'giant_projectiles';
    const sizeMult = isGiant ? 2.3 : 1.0;
    const kbMult = isGiant ? 1.45 : 1.0;

    p.squashX = 0.85;
    p.squashY = 1.18;

    const muzzleX = x + Math.cos(angle) * (PLAYER_RADIUS + 8);
    const muzzleY = y + Math.sin(angle) * (PLAYER_RADIUS + 8);

    if (weaponId === 'plunger') {
      this.sfx?.pop?.();
      const spd = def.speed ?? 490;
      const range = def.range ?? 340;
      this.projectiles.push({
        id: this._nextEntityId++,
        owner: p.side,
        authoritative: isAuthoritative,
        weapon: 'plunger',
        x: muzzleX,
        y: muzzleY,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd,
        radius: 8 * sizeMult,
        life: range / spd,
        maxLife: range / spd,
        dmg: def.damage ?? 1,
        knockback: (def.knockback ?? 210) * kbMult,
        big: isGiant,
        angle,
        spin: 0,
      });
    } else if (weaponId === 'tornado') {
      this.sfx?.whoosh?.();
      this.windCones.push({
        owner: p.side,
        authoritative: isAuthoritative,
        x: x + Math.cos(angle) * 14,
        y: y + Math.sin(angle) * 14,
        angle,
        range: (def.range ?? 195) * (isGiant ? 1.25 : 1.0),
        coneAngle: def.coneAngle ?? 1.0,
        life: def.duration ?? 0.35,
        maxLife: def.duration ?? 0.35,
        knockback: (def.knockback ?? 420) * kbMult,
      });
      this._addShake(0.14, 3);
    } else if (weaponId === 'banana') {
      this.sfx?.pop?.();
      const spd = def.speed ?? 370;
      const range = def.range ?? 285;
      this.projectiles.push({
        id: this._nextEntityId++,
        owner: p.side,
        authoritative: isAuthoritative,
        weapon: 'banana',
        x: muzzleX,
        y: muzzleY,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd,
        radius: 10 * sizeMult,
        life: range / spd,
        maxLife: range / spd,
        dmg: def.damage ?? 1,
        knockback: (def.knockback ?? 160) * kbMult,
        big: isGiant,
        angle,
        spin: 12,
      });
    } else if (weaponId === 'mallet') {
      this.sfx?.whoosh?.();
      const range = (def.range ?? 78) * (isGiant ? 1.3 : 1.0);
      const arcAngle = def.arcAngle ?? 2.1;
      const swing = {
        owner: p.side,
        x,
        y,
        angle,
        range,
        arcAngle,
        life: 0.22,
        maxLife: 0.22,
      };
      this.malletSwings.push(swing);

      if (isAuthoritative) {
        // Hit blocks in arc
        const bDmg = def.blockDamage ?? 2;
        for (const b of Array.from(this.blocks.values())) {
          if (b.type === 'trapdoor') continue;
          const pos = this._tileCenter(b.col, b.row);
          const dx = pos.x - x;
          const dy = pos.y - y;
          const d = Math.hypot(dx, dy);
          if (d <= range + TILE_SIZE * 0.45) {
            const diff = Math.abs(normalizeAngle(Math.atan2(dy, dx) - angle));
            if (diff <= arcAngle * 0.55) {
              this._damageBlock(b, bDmg, true);
            }
          }
        }
        // Hit enemies in arc
        const kb = (def.knockback ?? 480) * kbMult;
        for (const target of this.players) {
          if (target.side === p.side || target.falling || target.respawnTimer > 0 || target.invulnTimer > 0) continue;
          const dx = target.x - x;
          const dy = target.y - y;
          const d = Math.hypot(dx, dy);
          const tr = target.bigHeadTimer > 0 ? PLAYER_RADIUS * 1.45 : PLAYER_RADIUS;
          if (d <= range + tr) {
            const diff = Math.abs(normalizeAngle(Math.atan2(dy, dx) - angle));
            if (diff <= arcAngle * 0.58) {
              const nx = Math.cos(Math.atan2(dy, dx));
              const ny = Math.sin(Math.atan2(dy, dx));
              this._applyKnockback(target, nx * kb, ny * kb, p.side, 'bonk', true);
              this._spawnBurst(target.x, target.y, '#ff9f1c', 12, 'star');
            }
          }
        }
      }
    } else if (weaponId === 'bighead') {
      this.sfx?.squeak?.();
      const spd = def.speed ?? 560;
      const range = def.range ?? 460;
      this.projectiles.push({
        id: this._nextEntityId++,
        owner: p.side,
        authoritative: isAuthoritative,
        weapon: 'bighead',
        x: muzzleX,
        y: muzzleY,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd,
        radius: 9 * sizeMult,
        life: range / spd,
        maxLife: range / spd,
        dmg: def.damage ?? 0,
        knockback: (def.knockback ?? 170) * kbMult,
        big: isGiant,
        angle,
        spin: 0,
      });
    }
  }

  _updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;
      pr.life -= dt;
      if (pr.spin) pr.angle += pr.spin * dt;

      let remove = false;

      // Check block collision
      const { col, row } = worldToGrid(pr.x, pr.y);
      const b = this.blocks.get(tileKey(col, row));
      if (b && BLOCKS[b.type]?.solid) {
        if (b.type === 'mattress') {
          // Ricochet off bouncy mattress!
          const pos = this._tileCenter(col, row);
          const dx = pr.x - pos.x;
          const dy = pr.y - pos.y;
          if (Math.abs(dx) > Math.abs(dy)) {
            pr.vx = -pr.vx * 1.05;
            pr.x += Math.sign(dx || 1) * 10;
          } else {
            pr.vy = -pr.vy * 1.05;
            pr.y += Math.sign(dy || 1) * 10;
          }
          pr.angle = Math.atan2(pr.vy, pr.vx);
          pr.owner = 1 - pr.owner;
          pr.life = Math.max(pr.life, 0.35);
          b.wobbleTimer = 0.35;
          this.sfx?.boing?.();
          this._spawnFloatingText(pr.x, pr.y - 12, 'BOING!', '#f472b6', 0.85);
          this._spawnBurst(pr.x, pr.y, '#f9a8d4', 5, 'circle');
          continue;
        } else {
          if (pr.authoritative && pr.dmg > 0) {
            this._damageBlock(b, pr.dmg, true);
          } else {
            this._spawnBurst(pr.x, pr.y, '#e2e8f0', 4, 'circle');
          }
          if (pr.weapon === 'banana') {
            this._spawnPeel(pr.owner, pr.x, pr.y);
          }
          remove = true;
        }
      }

      // Check player collision
      if (!remove) {
        for (const p of this.players) {
          if (p.side === pr.owner || p.falling || p.respawnTimer > 0 || p.invulnTimer > 0) continue;
          const hitR = (p.bigHeadTimer > 0 ? PLAYER_RADIUS * 1.45 : PLAYER_RADIUS) + pr.radius;
          if (dist(pr.x, pr.y, p.x, p.y) <= hitR) {
            if (pr.authoritative) {
              const spd = Math.max(1, Math.hypot(pr.vx, pr.vy));
              const nx = pr.vx / spd;
              const ny = pr.vy / spd;
              const effect = pr.weapon === 'bighead' ? 'bighead' : pr.weapon === 'banana' ? 'slip' : null;
              this._applyKnockback(p, nx * pr.knockback, ny * pr.knockback, pr.owner, effect, true);
            }
            if (pr.weapon === 'banana') {
              this._spawnPeel(pr.owner, pr.x, pr.y);
            } else if (pr.weapon === 'bighead') {
              this._spawnBurst(p.x, p.y, '#e879f9', 12, 'star');
            } else {
              this._spawnBurst(pr.x, pr.y, '#ef4444', 7, 'circle');
            }
            remove = true;
            break;
          }
        }
      }

      // Banana spawns a peel at end of range!
      if (!remove && pr.life <= 0) {
        if (pr.weapon === 'banana') {
          this._spawnPeel(pr.owner, pr.x, pr.y);
        }
        remove = true;
      }

      // Out of world bounds
      if (pr.x < -80 || pr.x > WORLD_WIDTH + 80 || pr.y < -80 || pr.y > WORLD_HEIGHT + 80) {
        remove = true;
      }

      if (remove) {
        this.projectiles.splice(i, 1);
      }
    }
  }

  _spawnPeel(owner, x, y) {
    const dur = WEAPONS.banana?.peelDuration ?? 10;
    this.peels.push({
      id: this._nextEntityId++,
      owner,
      x: clamp(x, 20, WORLD_WIDTH - 20),
      y: clamp(y, 20, WORLD_HEIGHT - 20),
      life: dur,
      maxLife: dur,
      grace: 0.4,
      spawnPop: 0.1,
    });
  }

  _updatePeels(dt) {
    for (let i = this.peels.length - 1; i >= 0; i--) {
      const peel = this.peels[i];
      peel.life -= dt;
      peel.grace = Math.max(0, peel.grace - dt);
      peel.spawnPop = Math.min(1, peel.spawnPop + dt * 6);
      if (peel.life <= 0) {
        this.peels.splice(i, 1);
        continue;
      }
      for (const p of this.players) {
        if (p.falling || p.respawnTimer > 0 || p.slipTimer > 0) continue;
        if (p.side === peel.owner && peel.grace > 0) continue;
        if (this.mode === 'multi' && p.side !== this.localSide) continue;
        if (dist(p.x, p.y, peel.x, peel.y) < PLAYER_RADIUS + 11) {
          let sx = p.vx;
          let sy = p.vy;
          const m = Math.hypot(sx, sy);
          if (m < 40) {
            sx = Math.cos(p.aimAngle) * 320;
            sy = Math.sin(p.aimAngle) * 320;
          } else {
            sx = (sx / m) * Math.max(330, m * 1.45);
            sy = (sy / m) * Math.max(330, m * 1.45);
          }
          p.slipTimer = 1.1;
          p.slipVx = sx;
          p.slipVy = sy;
          p.squashX = 1.3;
          p.squashY = 0.7;
          this.sfx?.bananaSlip?.();
          this._spawnFloatingText(p.x, p.y - 24, 'SLIP!', '#fde047', 1.2);
          this._spawnBurst(peel.x, peel.y, '#fde047', 8, 'star');
          this.peels.splice(i, 1);
          break;
        }
      }
    }
  }

  _updateWindCones(dt) {
    for (let i = this.windCones.length - 1; i >= 0; i--) {
      const wc = this.windCones[i];
      wc.life -= dt;
      const ownerPlayer = this.players[wc.owner];
      if (ownerPlayer) {
        wc.x = ownerPlayer.x + Math.cos(wc.angle) * 14;
        wc.y = ownerPlayer.y + Math.sin(wc.angle) * 14;
      }
      if (wc.authoritative) {
        for (const p of this.players) {
          if (p.side === wc.owner || p.falling || p.respawnTimer > 0 || p.invulnTimer > 0) continue;
          const dx = p.x - wc.x;
          const dy = p.y - wc.y;
          const d = Math.hypot(dx, dy);
          if (d < wc.range && d > 1) {
            const diff = Math.abs(normalizeAngle(Math.atan2(dy, dx) - wc.angle));
            if (diff <= wc.coneAngle * 0.52) {
              const force = (1 - d / wc.range * 0.35) * wc.knockback * dt * 4.5;
              this._applyKnockback(p, (dx / d) * force, (dy / d) * force, wc.owner, 'tornado', true);
            }
          }
        }
      }
      if (wc.life <= 0) {
        this.windCones.splice(i, 1);
      }
    }
  }

  _updateMalletSwings(dt) {
    for (let i = this.malletSwings.length - 1; i >= 0; i--) {
      this.malletSwings[i].life -= dt;
      if (this.malletSwings[i].life <= 0) {
        this.malletSwings.splice(i, 1);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Golden Rubber Chicken Heist
  // ---------------------------------------------------------------------------

  _updateChickens(dt) {
    for (const ch of this.chickens) {
      ch.bobPhase += dt * 5.2;
      ch.squeakPulse = Math.max(0, ch.squeakPulse - dt * 3);

      if (ch.state === 'carried') {
        const carrier = this.players[ch.carrier];
        if (!carrier || carrier.falling || carrier.respawnTimer > 0) {
          this._releaseChickenToGround(ch, ch.x, ch.y);
          continue;
        }
        ch.x = carrier.x;
        ch.y = carrier.y - 26;

        // Check if carrier reached their OWN home pedestal = INSTANT WIN!
        const homePed = getPedestalTile(carrier.side);
        const homePos = this._tileCenter(homePed.col, homePed.row);
        if (
          (this.mode === 'solo' || carrier.side === this.localSide) &&
          dist(carrier.x, carrier.y, homePos.x, homePos.y) < 34
        ) {
          if (this.mode === 'multi') {
            this.onNetSend(MSG.CHICKEN_EVENT, {
              event: 'score',
              chickenSide: ch.side,
              actorSide: carrier.side,
            });
          }
          this._finishMatch(carrier.side, 'CHICKEN HEIST!', true);
          return;
        }
      } else if (ch.state === 'dropped') {
        ch.dropTimer -= dt;
        if (ch.dropTimer <= 0) {
          this._returnChickenToPedestal(ch);
          this._spawnFloatingText(ch.x, ch.y - 24, 'RETURNED!', '#4ade80', 1.05);
          continue;
        }
        for (const p of this.players) {
          if (p.falling || p.respawnTimer > 0) continue;
          if (this.mode === 'multi' && p.side !== this.localSide) continue;
          if (dist(p.x, p.y, ch.x, ch.y) < PLAYER_RADIUS + 20) {
            if (p.side === ch.side) {
              // Own team returns it instantly!
              this._returnChickenToPedestal(ch);
              this.sfx?.squeak?.();
              this._spawnFloatingText(ch.x, ch.y - 24, 'SAVED!', '#4ade80', 1.15);
              if (this.mode === 'multi') {
                this.onNetSend(MSG.CHICKEN_EVENT, {
                  event: 'return',
                  chickenSide: ch.side,
                  actorSide: p.side,
                });
              }
            } else {
              // Enemy scoops it back up!
              ch.state = 'carried';
              ch.carrier = p.side;
              p.carryingChicken = ch.side;
              this.sfx?.squeak?.();
              this._spawnFloatingText(p.x, p.y - 28, 'YOINK!', '#fde047', 1.2);
              if (this.mode === 'multi') {
                this.onNetSend(MSG.CHICKEN_EVENT, {
                  event: 'pickup',
                  chickenSide: ch.side,
                  actorSide: p.side,
                });
              }
            }
            break;
          }
        }
      } else {
        // On pedestal: enemy can steal it!
        const enemy = this.players[1 - ch.side];
        if (
          enemy &&
          !enemy.falling &&
          enemy.respawnTimer <= 0 &&
          (this.mode === 'solo' || enemy.side === this.localSide) &&
          dist(enemy.x, enemy.y, ch.x, ch.y) < PLAYER_RADIUS + 24
        ) {
          ch.state = 'carried';
          ch.carrier = enemy.side;
          enemy.carryingChicken = ch.side;
          ch.squeakPulse = 1;
          this.sfx?.squeak?.();
          this._addShake(0.18, 4);
          this._spawnFloatingText(enemy.x, enemy.y - 30, 'HEIST!', '#fde047', 1.3);
          this._spawnBurst(ch.x, ch.y, '#fde047', 12, 'star');
          if (this.mode === 'multi') {
            this.onNetSend(MSG.CHICKEN_EVENT, {
              event: 'pickup',
              chickenSide: ch.side,
              actorSide: enemy.side,
            });
          }
        }
      }
    }
  }

  _dropCarriedChicken(p, broadcast) {
    if (p.carryingChicken < 0) return;
    const ch = this.chickens[p.carryingChicken];
    p.carryingChicken = -1;
    if (!ch) return;
    const dx = p.x;
    const dy = p.y;
    const { col, row } = worldToGrid(dx, dy);
    if (!isTileWalkableBase(col, row, this.phase, this.shrinkLevel)) {
      this._returnChickenToPedestal(ch);
      this._spawnFloatingText(ch.x, ch.y - 24, 'RETURNED!', '#4ade80', 1.0);
      if (broadcast && this.mode === 'multi') {
        this.onNetSend(MSG.CHICKEN_EVENT, {
          event: 'return',
          chickenSide: ch.side,
          actorSide: p.side,
        });
      }
      return;
    }
    this._releaseChickenToGround(ch, dx, dy);
    if (broadcast && this.mode === 'multi') {
      this.onNetSend(MSG.CHICKEN_EVENT, {
        event: 'drop',
        chickenSide: ch.side,
        actorSide: p.side,
        x: dx,
        y: dy,
      });
    }
  }

  _releaseChickenToGround(ch, x, y) {
    if (ch.carrier >= 0 && this.players[ch.carrier]) {
      this.players[ch.carrier].carryingChicken = -1;
    }
    ch.state = 'dropped';
    ch.carrier = -1;
    ch.x = x;
    ch.y = y;
    ch.dropTimer = 6.0;
    this.sfx?.squeak?.();
    this._spawnFloatingText(x, y - 20, 'DROPPED!', '#fde047', 1.05);
  }

  _returnChickenToPedestal(ch) {
    if (ch.carrier >= 0 && this.players[ch.carrier]) {
      this.players[ch.carrier].carryingChicken = -1;
    }
    const ped = getPedestalTile(ch.side);
    const homePos = this._tileCenter(ped.col, ped.row);
    ch.state = 'pedestal';
    ch.carrier = -1;
    ch.x = homePos.x;
    ch.y = homePos.y;
    ch.homeX = homePos.x;
    ch.homeY = homePos.y;
    ch.dropTimer = 0;
  }

  // ---------------------------------------------------------------------------
  // Win / Game Over
  // ---------------------------------------------------------------------------

  _resolveTimeUpWinner() {
    const p0 = this.players[0];
    const p1 = this.players[1];
    let winner = 0;
    let reason = 'TIME UP — KO LEAD!';
    if (p0.kos > p1.kos) {
      winner = 0;
    } else if (p1.kos > p0.kos) {
      winner = 1;
    } else if (p0.carryingChicken >= 0 && p1.carryingChicken < 0) {
      winner = 0;
      reason = 'TIME UP — CHICKEN HOLDER!';
    } else if (p1.carryingChicken >= 0 && p0.carryingChicken < 0) {
      winner = 1;
      reason = 'TIME UP — CHICKEN HOLDER!';
    } else {
      // Compare closest chicken theft distance!
      const ped0 = this._tileCenter(getPedestalTile(0).col, getPedestalTile(0).row);
      const ped1 = this._tileCenter(getPedestalTile(1).col, getPedestalTile(1).row);
      const d0 = dist(p0.x, p0.y, ped1.x, ped1.y);
      const d1 = dist(p1.x, p1.y, ped0.x, ped0.y);
      winner = d0 <= d1 ? 0 : 1;
      reason = 'TIME UP — CLOSEST TO HEIST!';
    }
    this._finishMatch(winner, reason, true);
  }

  _finishMatch(winnerSide, reason, broadcast) {
    if (this._gameOverEmitted) return;
    this._gameOverEmitted = true;
    this.winnerSide = winnerSide;
    this.gameOverReason = reason;
    this.phase = MATCH_PHASES.GAME_OVER;
    this.fogProgress = 0;

    const didWin = winnerSide === this.localSide;
    if (didWin) {
      this._spawnBurst(WORLD_WIDTH * 0.5, WORLD_HEIGHT * 0.35, '#fde047', 28, 'confetti');
      this._spawnBurst(WORLD_WIDTH * 0.5, WORLD_HEIGHT * 0.35, '#38bdf8', 22, 'confetti');
    }

    if (broadcast && this.mode === 'multi' && this.isHost) {
      this.onNetSend(MSG.GAME_OVER, { winnerSide, reason });
    }

    const me = this.players[this.localSide];
    const opp = this.players[1 - this.localSide];
    this.onPhaseChange(MATCH_PHASES.GAME_OVER);
    this.onGameOver({
      winnerSide,
      won: didWin,
      reason,
      myKos: me ? me.kos : 0,
      oppKos: opp ? opp.kos : 0,
      localSide: this.localSide,
      mode: this.mode,
    });
    this._emitHud(true);
  }

  // ---------------------------------------------------------------------------
  // Silly Bot AI (Build & Brawl)
  // ---------------------------------------------------------------------------

  _planBotFort(side) {
    const ped = getPedestalTile(side);
    const dir = side === 0 ? 1 : -1; // toward bridge
    const bridgeCol = side === 0 ? ISLAND_COLS - 1 : ISLAND_COLS + BRIDGE_COLS;
    const plan = [
      // Fridge shields facing bridge
      { col: ped.col + dir * 2, row: ped.row, type: 'fridge' },
      { col: ped.col + dir * 2, row: ped.row - 1, type: 'fridge' },
      { col: ped.col + dir * 2, row: ped.row + 1, type: 'cardboard' },
      // Bouncy mattress flanks
      { col: ped.col + dir * 1, row: ped.row - 2, type: 'mattress' },
      { col: ped.col + dir * 1, row: ped.row + 2, type: 'mattress' },
      // Sneaky trapdoor right off the bridge!
      { col: bridgeCol, row: BRIDGE_ROW_START + 1, type: 'trapdoor' },
      { col: bridgeCol - dir, row: BRIDGE_ROW_START, type: 'trapdoor' },
      // Gooey slime moat
      { col: ped.col + dir * 3, row: ped.row, type: 'slime' },
      { col: ped.col + dir * 3, row: ped.row + 1, type: 'slime' },
      // Spring pad flank for goofy yeets!
      { col: bridgeCol, row: BRIDGE_ROW_END, type: 'spring' },
      // Cheap cardboard back walls
      { col: ped.col, row: ped.row - 2, type: 'cardboard' },
      { col: ped.col, row: ped.row + 2, type: 'cardboard' },
      { col: ped.col - dir, row: ped.row, type: 'cardboard' },
    ];
    this.botState.plan = plan.filter((s) => isTileOnIsland(s.col, s.row, side) && !(s.col === ped.col && s.row === ped.row));
    this.botState.buildPause = 0.4;
  }

  _updateBotBuild(bot, dt) {
    this._updatePlayerTimers(bot, dt);
    this.botState.buildPause = Math.max(0, this.botState.buildPause - dt);

    // Find next unbuilt slot in plan
    const nextSlot = this.botState.plan.find((s) => !this.blocks.has(tileKey(s.col, s.row)));
    let moveX = 0;
    let moveY = 0;

    if (nextSlot && bot.scrap >= (BLOCKS[nextSlot.type]?.cost ?? 1) && this.botState.buildPause <= 0) {
      const targetPos = this._tileCenter(nextSlot.col, nextSlot.row);
      const d = dist(bot.x, bot.y, targetPos.x, targetPos.y);
      if (d < 74 && d > 28) {
        this._tryPlaceBlock(bot.side, nextSlot.col, nextSlot.row, nextSlot.type, false);
        this.botState.buildPause = 0.75 + Math.random() * 0.6;
      } else if (d <= 28) {
        moveX = (bot.x - targetPos.x) / Math.max(d, 1);
        moveY = (bot.y - targetPos.y) / Math.max(d, 1);
      } else {
        moveX = (targetPos.x - bot.x) / d;
        moveY = (targetPos.y - bot.y) / d;
      }
    } else {
      // Chase nearest scrap cube on bot's island
      let best = null;
      let bestD = Infinity;
      for (const s of this.scrapItems) {
        if (s.side !== bot.side) continue;
        const d = dist(bot.x, bot.y, s.x, s.y);
        if (d < bestD) {
          bestD = d;
          best = s;
        }
      }
      if (best && bestD > 4) {
        moveX = (best.x - bot.x) / bestD;
        moveY = (best.y - bot.y) / bestD;
      }
    }

    this._applyPlayerMovement(bot, moveX, moveY, dt, true);
    this._updateAim(bot, moveX, moveY);
  }

  _updateBotBrawl(bot, dt) {
    const enemy = this.players[0];
    const myCh = this.chickens[bot.side];
    const enemyCh = this.chickens[0];
    const myPedPos = this._tileCenter(getPedestalTile(bot.side).col, getPedestalTile(bot.side).row);
    const enemyPedPos = this._tileCenter(getPedestalTile(0).col, getPedestalTile(0).row);

    let goalX = enemy.x;
    let goalY = enemy.y;
    let shouldShoot = false;

    if (bot.carryingChicken >= 0) {
      // Sprint home with stolen chicken!
      goalX = myPedPos.x;
      goalY = myPedPos.y;
      shouldShoot = dist(bot.x, bot.y, enemy.x, enemy.y) < 150;
    } else if (myCh && myCh.state === 'carried') {
      // Defend! Chase thief!
      goalX = enemy.x;
      goalY = enemy.y;
      shouldShoot = true;
    } else if (myCh && myCh.state === 'dropped') {
      goalX = myCh.x;
      goalY = myCh.y;
      shouldShoot = dist(bot.x, bot.y, enemy.x, enemy.y) < 160;
    } else {
      // Grab nearby mystery crate if using plunger
      let nearCrate = null;
      let nearCD = 230;
      if (bot.weapon === 'plunger') {
        for (const c of this.crates) {
          if (!c.landed) continue;
          const d = dist(bot.x, bot.y, c.x, c.y);
          if (d < nearCD) {
            nearCD = d;
            nearCrate = c;
          }
        }
      }
      if (nearCrate) {
        goalX = nearCrate.x;
        goalY = nearCrate.y;
      } else if (enemyCh && enemyCh.state !== 'carried') {
        goalX = enemyCh.state === 'dropped' ? enemyCh.x : enemyPedPos.x;
        goalY = enemyCh.state === 'dropped' ? enemyCh.y : enemyPedPos.y;
      }
      shouldShoot = dist(bot.x, bot.y, enemy.x, enemy.y) < (bot.weapon === 'mallet' ? 90 : bot.weapon === 'tornado' ? 190 : 300);
    }

    // Bridge funneling when crossing islands
    const myCol = Math.floor(bot.x / TILE_SIZE);
    const goalCol = Math.floor(goalX / TILE_SIZE);
    const bridgeMidY = (BRIDGE_ROW_START + BRIDGE_ROW_END + 1) * 0.5 * TILE_SIZE;
    const onLeft = myCol < ISLAND_COLS;
    const onRight = myCol >= ISLAND_COLS + BRIDGE_COLS;
    const goalOnLeft = goalCol < ISLAND_COLS;
    const goalOnRight = goalCol >= ISLAND_COLS + BRIDGE_COLS;

    let navX = goalX;
    let navY = goalY;
    if ((onRight && goalOnLeft) || (onLeft && goalOnRight)) {
      if (Math.abs(bot.y - bridgeMidY) > TILE_SIZE * 0.85) {
        navX = onRight ? (ISLAND_COLS + BRIDGE_COLS + 0.5) * TILE_SIZE : (ISLAND_COLS - 0.5) * TILE_SIZE;
        navY = bridgeMidY;
      } else {
        navX = (ISLAND_COLS + BRIDGE_COLS * 0.5) * TILE_SIZE;
        navY = bridgeMidY;
      }
    }

    let dx = navX - bot.x;
    let dy = navY - bot.y;
    const d = Math.hypot(dx, dy);
    let moveX = d > 10 ? dx / d : 0;
    let moveY = d > 10 ? dy / d : 0;

    // Steer around solid fort blocks instead of wedging into them
    if (moveX !== 0 || moveY !== 0) {
      const aheadG = worldToGrid(bot.x + moveX * 30, bot.y + moveY * 30);
      const aheadBlock = this.blocks.get(tileKey(aheadG.col, aheadG.row));
      if (aheadBlock && BLOCKS[aheadBlock.type]?.solid) {
        const perpAX = -moveY;
        const perpAY = moveX;
        const perpBX = moveY;
        const perpBY = -moveX;
        const score = (px, py) => {
          const g = worldToGrid(bot.x + px * 36, bot.y + py * 36);
          if (!isTileWalkableBase(g.col, g.row, this.phase, this.shrinkLevel)) return -1000;
          const b = this.blocks.get(tileKey(g.col, g.row));
          if (b && BLOCKS[b.type]?.solid) return -500;
          return -dist(bot.x + px * 36, bot.y + py * 36, navX, navY);
        };
        if (!bot._steerFlipTimer || bot._steerFlipTimer <= 0) {
          bot._steerSide = score(perpAX, perpAY) >= score(perpBX, perpBY) ? 1 : -1;
          bot._steerFlipTimer = 0.7;
        }
        bot._steerFlipTimer -= dt;
        const chosenX = bot._steerSide === 1 ? perpAX : perpBX;
        const chosenY = bot._steerSide === 1 ? perpAY : perpBY;
        moveX = chosenX;
        moveY = chosenY;
      } else {
        bot._steerFlipTimer = Math.max(0, (bot._steerFlipTimer || 0) - dt);
      }
    }

    // Simple void edge avoidance (look ahead 34px)
    const lookX = bot.x + moveX * 34;
    const lookY = bot.y + moveY * 34;
    const lookG = worldToGrid(lookX, lookY);
    if (!isTileWalkableBase(lookG.col, lookG.row, this.phase, this.shrinkLevel)) {
      // Steer gently back toward nearest island/bridge center
      const safeX = (ISLAND_COLS + BRIDGE_COLS * 0.5) * TILE_SIZE;
      const safeY = bridgeMidY;
      const sdx = safeX - bot.x;
      const sdy = safeY - bot.y;
      const sd = Math.max(1, Math.hypot(sdx, sdy));
      moveX = sdx / sd;
      moveY = sdy / sd;
    }

    // Aim at player with slight silly wobble so it's fun & fair
    if (shouldShoot && !enemy.falling && enemy.respawnTimer <= 0) {
      const targetAngle = Math.atan2(enemy.y - bot.y, enemy.x - bot.x);
      bot.aimAngle = targetAngle + Math.sin(this.elapsed * 3.1) * 0.14;
      bot.aimX = Math.cos(bot.aimAngle);
      bot.aimY = Math.sin(bot.aimAngle);
      if (bot.fireCooldown <= 0 && Math.random() < dt * 3.8) {
        this._tryFireWeapon(bot, true);
      }
    } else {
      this._updateAim(bot, moveX, moveY);
    }

    // Occasional goofy dash!
    if (bot.dashCooldown <= 0 && d > 150 && Math.random() < dt * 0.35) {
      bot.dashDirX = moveX;
      bot.dashDirY = moveY;
      bot.dashTimer = DASH_DURATION;
      bot.dashCooldown = DASH_COOLDOWN + 0.8;
    }

    this._applyPlayerMovement(bot, moveX, moveY, dt, false);
  }

  // ---------------------------------------------------------------------------
  // FX, Network Sync & HUD Emission
  // ---------------------------------------------------------------------------

  _sendSyncPos() {
    const p = this.players[this.localSide];
    if (!p) return;
    const payload = {
      side: p.side,
      x: Math.round(p.x * 10) / 10,
      y: Math.round(p.y * 10) / 10,
      vx: Math.round(p.vx),
      vy: Math.round(p.vy),
      aimAngle: Math.round(p.aimAngle * 100) / 100,
      weapon: p.weapon,
      ammo: Number.isFinite(p.ammo) ? p.ammo : null,
      kos: p.kos,
      scrap: p.scrap,
      bigHead: p.bigHeadTimer > 0,
      slip: p.slipTimer > 0,
      falling: p.falling,
      carryingChicken: p.carryingChicken,
    };
    if (this.isHost) {
      payload.timeLeft = Math.max(0, this.timeLeft);
      payload.shrinkLevel = this.shrinkLevel;
      payload.shrinkWarn = this.shrinkWarn;
    }
    this.onNetSend(MSG.SYNC_POS, payload);
  }

  _emitHud(force) {
    if (!this.onHudUpdate) return;
    const snap = this.getStateSnapshot();
    if (force || this.phase !== MATCH_PHASES.LOBBY) {
      this.onHudUpdate(snap);
    }
  }

  _addShake(duration, magnitude) {
    this.shakeTime = Math.max(this.shakeTime, duration);
    this.shakeMag = Math.max(this.shakeMag, magnitude);
  }

  _spawnBurst(x, y, color, count, shape = 'circle') {
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const spd = 70 + Math.random() * 170;
      const life = 0.28 + Math.random() * 0.34;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - (shape === 'confetti' ? 60 : 0),
        size: shape === 'confetti' ? 5 + Math.random() * 5 : 3 + Math.random() * 5,
        color,
        stroke: shape === 'circle' ? null : INK,
        life,
        maxLife: life,
        gravity: shape === 'confetti' ? 280 : shape === 'bubble' ? -60 : 120,
        shape,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 12,
      });
    }
  }

  _spawnFloatingText(x, y, text, color = '#ffffff', scale = 1.0) {
    this.floatingTexts.push({
      x,
      y,
      vy: -56,
      text,
      color,
      life: 0.95,
      maxLife: 0.95,
      scale,
    });
  }

  _updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      pt.vy += pt.gravity * dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.rot += pt.vrot * dt;
    }
  }

  _updateFloatingTexts(dt) {
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life -= dt;
      if (ft.life <= 0) {
        this.floatingTexts.splice(i, 1);
        continue;
      }
      ft.y += ft.vy * dt;
      ft.vy *= Math.pow(0.25, dt);
    }
  }

  // ---------------------------------------------------------------------------
  // Rendering (Vibrant Saturday-Morning Cartoon Style!)
  // ---------------------------------------------------------------------------

  _render() {
    if (!this.ctx || !this.canvas) return;
    if (this.viewW <= 1 || this.viewH <= 1) return;

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 1. Bright sky gradient backdrop
    this._drawSky(ctx);

    // 2. Back drifting clouds
    this._drawClouds(ctx, 0);

    // 3. Apply world camera transform (+ shake + subtle lobby bob)
    ctx.save();
    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeTime > 0) {
      shakeX = (Math.random() - 0.5) * 2 * this.shakeMag;
      shakeY = (Math.random() - 0.5) * 2 * this.shakeMag;
    }
    const lobbyBob = this.phase === MATCH_PHASES.LOBBY ? Math.sin(this.elapsed * 1.4) * 6 : 0;
    ctx.translate(this.viewW * 0.5 + shakeX, this.viewH * 0.5 + shakeY + lobbyBob);
    ctx.scale(this.camScale, this.camScale);
    ctx.translate(-this.camX, -this.camY);

    // 4. Floating Sky Islands (cliff underside + lush grass deck + ice/shrink overlays)
    this._drawIsland(ctx, 0);
    this._drawIsland(ctx, 1);

    // 5. Center Sky-Bridge (slams in during REVEAL!)
    if (this.bridgeSlam > 0.02 || this.phase === MATCH_PHASES.LOBBY) {
      this._drawBridge(ctx);
    }

    // 6. Pedestals
    this._drawPedestal(ctx, 0);
    this._drawPedestal(ctx, 1);

    // 7. Build phase grid & blueprint highlight
    if (this.phase === MATCH_PHASES.BUILD) {
      this._drawBuildGrid(ctx);
      this._drawBuildBlueprint(ctx);
    }

    // 8. Floor blocks (slime, spring, trapdoor)
    this._drawFloorBlocks(ctx);

    // 9. Banana peels & Scrap cubes
    this._drawPeels(ctx);
    if (this.phase === MATCH_PHASES.BUILD) {
      this._drawScrapItems(ctx);
    }

    // 10. Depth-sorted solid blocks, players, chickens, landed crates
    this._drawEntitiesSorted(ctx);

    // 11. Airborne crates, tornado wind cones, mallet swings, projectiles
    this._drawWindCones(ctx);
    this._drawMalletSwings(ctx);
    this._drawProjectiles(ctx);
    this._drawAirborneCrates(ctx);

    // 12. Particles & Comic Floating Texts
    this._drawParticles(ctx);
    this._drawFloatingTexts(ctx);

    // 13. Secret Build Fog hiding opponent island!
    if (this.fogProgress > 0.01) {
      this._drawSecretFog(ctx);
    }

    ctx.restore();

    // 14. Front drifting clouds & screen-space mutator overlays
    this._drawClouds(ctx, 1);
    if (this.activeMutator?.id === 'turbo_speed') {
      this._drawSpeedLines(ctx);
    }

    // 15. Reveal comic banner directly on canvas for extra punch
    if (this.phase === MATCH_PHASES.REVEAL) {
      this._drawRevealCanvasBanner(ctx);
    }

    ctx.restore();
  }

  _drawSky(ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, this.viewH);
    if (this.activeMutator?.id === 'low_gravity') {
      grad.addColorStop(0, '#5b21b6');
      grad.addColorStop(0.55, '#8b5cf6');
      grad.addColorStop(1, '#c4b5fd');
    } else if (this.activeMutator?.id === 'slippery_ice') {
      grad.addColorStop(0, '#0284c7');
      grad.addColorStop(0.6, '#7dd3fc');
      grad.addColorStop(1, '#e0f2fe');
    } else {
      grad.addColorStop(0, '#22a6f2');
      grad.addColorStop(0.58, '#66d3fa');
      grad.addColorStop(1, '#d8f6ff');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    // Soft cartoon sun glow in top right
    const sunX = this.viewW * 0.84;
    const sunY = this.viewH * 0.16;
    const sunR = Math.min(this.viewW, this.viewH) * 0.11;
    ctx.save();
    ctx.fillStyle = 'rgba(255, 250, 190, 0.35)';
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR * 1.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff3a1';
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR * 0.82, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawClouds(ctx, layer) {
    ctx.save();
    for (const c of this.clouds) {
      if (c.layer !== layer) continue;
      const sx = (c.x / (WORLD_WIDTH + 600) + 0.18) * this.viewW;
      const sy = (c.y / (WORLD_HEIGHT + 340) + 0.14) * this.viewH;
      const r = (layer === 0 ? 34 : 26) * c.scale;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.globalAlpha = layer === 0 ? 0.58 : 0.28;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-r * 0.75, r * 0.15, r * 0.65, 0, Math.PI * 2);
      ctx.arc(0, -r * 0.18, r * 0.85, 0, Math.PI * 2);
      ctx.arc(r * 0.82, r * 0.12, r * 0.68, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  _drawIsland(ctx, side) {
    const startCol = side === 0 ? 0 : ISLAND_COLS + BRIDGE_COLS;
    const x = startCol * TILE_SIZE;
    const y = 0;
    const w = ISLAND_COLS * TILE_SIZE;
    const h = ISLAND_ROWS * TILE_SIZE;
    const cliffH = 44;
    const lobbyFloat = this.phase === MATCH_PHASES.LOBBY ? Math.sin(this.elapsed * 2.1 + side * Math.PI) * 8 : 0;

    ctx.save();
    ctx.translate(0, lobbyFloat);

    // 3D-ish floating rocky underside cliff
    ctx.fillStyle = '#6c4932';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(x + 8, y + h - 8);
    ctx.lineTo(x + w - 8, y + h - 8);
    ctx.lineTo(x + w - 26, y + h + cliffH);
    ctx.lineTo(x + w * 0.72, y + h + cliffH + 14);
    ctx.lineTo(x + w * 0.5, y + h + cliffH + 4);
    ctx.lineTo(x + w * 0.28, y + h + cliffH + 16);
    ctx.lineTo(x + 26, y + h + cliffH);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Lighter dirt bevel band
    ctx.fillStyle = '#9c6b43';
    roundRectPath(ctx, x + 4, y + h - 14, w - 8, 28, 10);
    ctx.fill();
    ctx.stroke();

    // Main outer island border backing
    ctx.fillStyle = '#4e9f3d';
    roundRectPath(ctx, x - 4, y - 4, w + 8, h + 8, 16);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 5;
    ctx.stroke();

    // Draw individual walkable tiles with subtle lawn checkerboard
    const isIce = this.activeMutator?.id === 'slippery_ice';
    const ped = getPedestalTile(side);
    for (let r = 0; r < ISLAND_ROWS; r++) {
      for (let c = startCol; c < startCol + ISLAND_COLS; c++) {
        const walkable = isTileWalkableBase(c, r, this.phase, this.shrinkLevel);
        const tx = c * TILE_SIZE;
        const ty = r * TILE_SIZE;
        if (!walkable) {
          // Eroded void gap!
          ctx.fillStyle = 'rgba(27, 31, 59, 0.35)';
          ctx.fillRect(tx + 2, ty + 2, TILE_SIZE - 4, TILE_SIZE - 4);
          continue;
        }
        const checker = (c + r) % 2 === 0;
        if (isIce) {
          ctx.fillStyle = checker ? '#bae6fd' : '#7dd3fc';
        } else if (side === 0) {
          ctx.fillStyle = checker ? '#7ee05a' : '#6ed04b';
        } else {
          ctx.fillStyle = checker ? '#8ce05a' : '#79cf48';
        }
        ctx.fillRect(tx, ty, TILE_SIZE, TILE_SIZE);

        // Ice gloss diagonal streak
        if (isIce && checker) {
          ctx.fillStyle = 'rgba(255,255,255,0.32)';
          ctx.fillRect(tx + 4, ty + 4, TILE_SIZE - 8, 5);
        }

        // Shrinking island pulsing red warning cracks!
        if (this.shrinkWarn && !isTileWalkableBase(c, r, this.phase, this.pendingShrinkTarget)) {
          const pulse = 0.4 + 0.4 * Math.sin(this.elapsed * 16);
          ctx.fillStyle = `rgba(239, 68, 68, ${pulse})`;
          ctx.fillRect(tx, ty, TILE_SIZE, TILE_SIZE);
          ctx.strokeStyle = '#7f1d1d';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(tx + 6, ty + 8);
          ctx.lineTo(tx + 22, ty + 24);
          ctx.lineTo(tx + 36, ty + 14);
          ctx.stroke();
        }
      }
    }

    // Team-tinted subtle border strip on inner deck edge
    ctx.strokeStyle = side === 0 ? 'rgba(59, 130, 246, 0.45)' : 'rgba(255, 107, 74, 0.45)';
    ctx.lineWidth = 4;
    roundRectPath(ctx, x + 2, y + 2, w - 4, h - 4, 12);
    ctx.stroke();

    // Cute dangling grass tuft fringe along bottom edge
    ctx.fillStyle = '#5bb83c';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    for (let i = 0; i < ISLAND_COLS; i++) {
      const gx = x + i * TILE_SIZE + TILE_SIZE * 0.5;
      const gy = y + h;
      ctx.beginPath();
      ctx.moveTo(gx - 10, gy - 2);
      ctx.quadraticCurveTo(gx, gy + 12, gx + 10, gy - 2);
      ctx.fill();
      ctx.stroke();
    }

    // Subtle pedestal marker glow under island tile
    const pedPos = this._tileCenter(ped.col, ped.row);
    ctx.fillStyle = side === 0 ? 'rgba(59,130,246,0.22)' : 'rgba(255,107,74,0.22)';
    ctx.beginPath();
    ctx.arc(pedPos.x, pedPos.y, TILE_SIZE * 0.72, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _drawBridge(ctx) {
    const bx = ISLAND_COLS * TILE_SIZE;
    const by = BRIDGE_ROW_START * TILE_SIZE;
    const bw = BRIDGE_COLS * TILE_SIZE;
    const bh = BRIDGE_ROWS * TILE_SIZE;
    const dropOffset = (1 - this.bridgeSlam) * -280;

    ctx.save();
    ctx.translate(0, dropOffset);

    // Bridge underside shadow bevel
    ctx.fillStyle = '#5c3c24';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    roundRectPath(ctx, bx - 4, by + 10, bw + 8, bh + 6, 8);
    ctx.fill();
    ctx.stroke();

    // Wooden planks
    const plankCount = 9;
    const plankW = bw / plankCount;
    for (let i = 0; i < plankCount; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#c78a4e' : '#b5783d';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.fillRect(bx + i * plankW, by, plankW + 1, bh);
      ctx.strokeRect(bx + i * plankW, by, plankW + 1, bh);
      // Nail dots
      ctx.fillStyle = '#5c3c24';
      ctx.beginPath();
      ctx.arc(bx + i * plankW + plankW * 0.5, by + 9, 2.5, 0, Math.PI * 2);
      ctx.arc(bx + i * plankW + plankW * 0.5, by + bh - 9, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Thick side guard ropes
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(bx - 2, by + 4);
    ctx.lineTo(bx + bw + 2, by + 4);
    ctx.moveTo(bx - 2, by + bh - 4);
    ctx.lineTo(bx + bw + 2, by + bh - 4);
    ctx.stroke();

    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bx - 2, by + 1);
    ctx.lineTo(bx + bw + 2, by + 1);
    ctx.moveTo(bx - 2, by + bh - 1);
    ctx.lineTo(bx + bw + 2, by + bh - 1);
    ctx.stroke();

    ctx.restore();
  }

  _drawPedestal(ctx, side) {
    const ped = getPedestalTile(side);
    const pos = this._tileCenter(ped.col, ped.row);
    const team = TEAM_COLORS[side];
    const pulse = 1 + Math.sin(this.elapsed * 3.5 + side) * 0.08;

    ctx.save();
    ctx.translate(pos.x, pos.y);
    // Glow ring
    ctx.strokeStyle = team.accent;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 22 * pulse, 0, Math.PI * 2);
    ctx.stroke();

    // Stone altar disc
    ctx.fillStyle = '#f1f5f9';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(0, 0, 19, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = team.body;
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawBuildGrid(ctx) {
    const startCol = this.localSide === 0 ? 0 : ISLAND_COLS + BRIDGE_COLS;
    ctx.save();
    ctx.strokeStyle = 'rgba(27, 31, 59, 0.18)';
    ctx.lineWidth = 1.5;
    for (let c = startCol; c <= startCol + ISLAND_COLS; c++) {
      ctx.beginPath();
      ctx.moveTo(c * TILE_SIZE, 0);
      ctx.lineTo(c * TILE_SIZE, ISLAND_ROWS * TILE_SIZE);
      ctx.stroke();
    }
    for (let r = 0; r <= ISLAND_ROWS; r++) {
      ctx.beginPath();
      ctx.moveTo(startCol * TILE_SIZE, r * TILE_SIZE);
      ctx.lineTo((startCol + ISLAND_COLS) * TILE_SIZE, r * TILE_SIZE);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawBuildBlueprint(ctx) {
    const p = this.players[this.localSide];
    if (!p) return;
    const tile = this._getBuildTargetTile(p);
    if (!tile) return;
    const tx = tile.col * TILE_SIZE;
    const ty = tile.row * TILE_SIZE;

    ctx.save();
    if (this.removeMode) {
      const b = this.blocks.get(tileKey(tile.col, tile.row));
      const canRemove = Boolean(b && b.owner === this.localSide);
      ctx.fillStyle = canRemove ? 'rgba(239, 68, 68, 0.42)' : 'rgba(148, 163, 184, 0.25)';
      ctx.strokeStyle = canRemove ? '#ef4444' : '#64748b';
      ctx.lineWidth = 3.5;
      ctx.setLineDash([6, 4]);
      roundRectPath(ctx, tx + 2, ty + 2, TILE_SIZE - 4, TILE_SIZE - 4, 6);
      ctx.fill();
      ctx.stroke();
    } else {
      const check = this._canPlaceBlock(this.localSide, tile.col, tile.row, this.selectedBlock);
      ctx.fillStyle = check.ok ? 'rgba(34, 197, 94, 0.36)' : 'rgba(239, 68, 68, 0.36)';
      ctx.strokeStyle = check.ok ? '#16a34a' : '#dc2626';
      ctx.lineWidth = 3.5;
      roundRectPath(ctx, tx + 2, ty + 2, TILE_SIZE - 4, TILE_SIZE - 4, 6);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawFloorBlocks(ctx) {
    for (const b of this.blocks.values()) {
      const def = BLOCKS[b.type];
      if (!def || def.solid) continue;
      const tx = b.col * TILE_SIZE;
      const ty = b.row * TILE_SIZE;
      const cx = tx + TILE_SIZE * 0.5;
      const cy = ty + TILE_SIZE * 0.5;

      ctx.save();
      if (b.type === 'slime') {
        ctx.fillStyle = '#84cc16';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3;
        roundRectPath(ctx, tx + 3, ty + 3, TILE_SIZE - 6, TILE_SIZE - 6, 12);
        ctx.fill();
        ctx.stroke();
        // Glossy slime bubbles
        const bt = this.elapsed * 3 + b.col + b.row;
        ctx.fillStyle = '#bef264';
        ctx.beginPath();
        ctx.arc(cx - 8, cy - 5 + Math.sin(bt) * 2, 5.5, 0, Math.PI * 2);
        ctx.arc(cx + 9, cy + 6 + Math.cos(bt * 1.2) * 2, 4, 0, Math.PI * 2);
        ctx.arc(cx + 6, cy - 9, 2.8, 0, Math.PI * 2);
        ctx.fill();
      } else if (b.type === 'spring') {
        // Base metal pad
        ctx.fillStyle = '#475569';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3;
        roundRectPath(ctx, tx + 4, ty + 4, TILE_SIZE - 8, TILE_SIZE - 8, 8);
        ctx.fill();
        ctx.stroke();

        // Animated coil bounce plate
        const lift = b.coilTimer > 0 ? Math.sin(b.coilTimer * 28) * 6 + 6 : 0;
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(cx, cy - lift, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.arc(cx, cy - lift, 7.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (b.type === 'trapdoor') {
        if (b.state === 'open') {
          // Terrifying dark void pit!
          ctx.fillStyle = '#0f172a';
          ctx.strokeStyle = INK;
          ctx.lineWidth = 3;
          roundRectPath(ctx, tx + 2, ty + 2, TILE_SIZE - 4, TILE_SIZE - 4, 4);
          ctx.fill();
          ctx.stroke();
          // Open flipped door slab
          ctx.fillStyle = '#8b5e34';
          ctx.fillRect(tx + 2, ty - 6, TILE_SIZE - 4, 9);
          ctx.strokeRect(tx + 2, ty - 6, TILE_SIZE - 4, 9);
        } else if (b.owner === this.localSide) {
          // Owner sees sneaky dashed hatch seams & tiny handle!
          ctx.strokeStyle = 'rgba(27, 31, 59, 0.7)';
          ctx.lineWidth = 2.5;
          ctx.setLineDash([5, 4]);
          roundRectPath(ctx, tx + 4, ty + 4, TILE_SIZE - 8, TILE_SIZE - 8, 4);
          ctx.stroke();
          ctx.setLineDash([]);
          // Tiny metal hatch handle
          ctx.fillStyle = '#fde047';
          ctx.strokeStyle = INK;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(cx + 9, cy, 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        // IMPORTANT: Opponent sees NOTHING — looks 100% identical to island grass!
      }
      ctx.restore();
    }
  }

  _drawEntitiesSorted(ctx) {
    const drawList = [];

    // Solid blocks
    for (const b of this.blocks.values()) {
      const def = BLOCKS[b.type];
      if (!def || !def.solid) continue;
      drawList.push({ sortY: (b.row + 1) * TILE_SIZE, kind: 'block', data: b });
    }

    // Landed mystery crates
    for (const c of this.crates) {
      if (!c.landed) continue;
      drawList.push({ sortY: c.y, kind: 'crate', data: c });
    }

    // Ground/pedestal chickens
    for (const ch of this.chickens) {
      if (ch.state === 'carried') continue;
      drawList.push({ sortY: ch.y, kind: 'chicken', data: ch });
    }

    // Players
    for (const p of this.players) {
      if (p.respawnTimer > 0 && !p.falling) continue;
      if (this.phase === MATCH_PHASES.BUILD && p.side !== this.localSide && this.fogProgress > 0.85) continue;
      drawList.push({ sortY: p.y + 8, kind: 'player', data: p });
    }

    drawList.sort((a, b) => a.sortY - b.sortY);

    for (const item of drawList) {
      if (item.kind === 'block') this._drawSolidBlock(ctx, item.data);
      else if (item.kind === 'crate') this._drawCrate(ctx, item.data);
      else if (item.kind === 'chicken') this._drawChicken(ctx, item.data);
      else if (item.kind === 'player') this._drawPlayer(ctx, item.data);
    }
  }

  _drawSolidBlock(ctx, b) {
    const tx = b.col * TILE_SIZE;
    const ty = b.row * TILE_SIZE;
    const cx = tx + TILE_SIZE * 0.5;
    const cy = ty + TILE_SIZE * 0.5;
    const wob = b.wobbleTimer > 0 ? Math.sin(this.elapsed * 40) * 0.14 * (b.wobbleTimer / 0.35) : 0;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1 + wob, 1 - wob);
    const x = -TILE_SIZE * 0.5 + 2;
    const y = -TILE_SIZE * 0.5 + 2;
    const s = TILE_SIZE - 4;

    if (b.type === 'cardboard') {
      ctx.fillStyle = b.hurtFlash > 0 ? '#ffffff' : '#d4a373';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3.5;
      roundRectPath(ctx, x, y - 4, s, s + 4, 6);
      ctx.fill();
      ctx.stroke();
      // Kraft tape stripe
      ctx.fillStyle = '#faedcd';
      ctx.fillRect(x + s * 0.36, y - 3, s * 0.28, s + 2);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x + s * 0.36, y - 3, s * 0.28, s + 2);
    } else if (b.type === 'fridge') {
      ctx.fillStyle = b.hurtFlash > 0 ? '#ffffff' : '#e0f2fe';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3.5;
      roundRectPath(ctx, x, y - 8, s, s + 8, 8);
      ctx.fill();
      ctx.stroke();
      // Freezer seam
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x + 3, y + 6);
      ctx.lineTo(x + s - 3, y + 6);
      ctx.stroke();
      // Chrome handle
      ctx.fillStyle = '#64748b';
      roundRectPath(ctx, x + s - 10, y + 11, 5, 16, 2);
      ctx.fill();
      // Metallic sheen
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.fillRect(x + 5, y - 3, 6, s - 4);
      // Cute magnet sticker
      ctx.fillStyle = '#ff6b4a';
      ctx.beginPath();
      ctx.arc(x + 14, y - 1, 3.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (b.type === 'mattress') {
      ctx.fillStyle = b.hurtFlash > 0 ? '#ffffff' : '#f472b6';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3.5;
      roundRectPath(ctx, x, y - 5, s, s + 5, 11);
      ctx.fill();
      ctx.stroke();
      // Puffy white stripe top
      ctx.fillStyle = '#fce7f3';
      roundRectPath(ctx, x + 5, y, s - 10, s - 10, 7);
      ctx.fill();
      // Quilted button tufts
      ctx.fillStyle = '#db2777';
      const pts = [[-7, -5], [7, -5], [-7, 5], [7, 5]];
      for (const [px, py] of pts) {
        ctx.beginPath();
        ctx.arc(px, py - 2, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Progressive crack overlay when damaged
    if (b.hp < b.maxHp) {
      const ratio = b.hp / b.maxHp;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-8, -8);
      ctx.lineTo(0, 0);
      ctx.lineTo(6, -6);
      if (ratio < 0.6) {
        ctx.moveTo(0, 0);
        ctx.lineTo(-4, 11);
        ctx.moveTo(2, 2);
        ctx.lineTo(11, 9);
      }
      ctx.stroke();
    }

    ctx.restore();
  }

  _drawPlayer(ctx, p) {
    const team = TEAM_COLORS[p.side];
    const isLocal = p.side === this.localSide;
    const isInvulnBlink = p.invulnTimer > 0 && Math.floor(this.elapsed * 16) % 2 === 0;
    const scaleFall = p.falling ? clamp(p.fallTimer / 0.55, 0.08, 1) : 1;
    const speed = Math.hypot(p.vx, p.vy);
    const bob = p.falling ? 0 : Math.abs(Math.sin(p.walkCycle)) * (speed > 20 ? 5 : 1.5);
    const headMult = p.bigHeadTimer > 0 ? 1.95 : 1.0;

    ctx.save();
    ctx.translate(p.x, p.y);
    if (p.falling) {
      ctx.rotate((1 - scaleFall) * 7);
      ctx.scale(scaleFall, scaleFall);
    }

    if (isInvulnBlink) {
      ctx.globalAlpha = 0.52;
    }

    // Ground drop shadow
    if (!p.falling) {
      ctx.fillStyle = 'rgba(27, 31, 59, 0.25)';
      ctx.beginPath();
      ctx.ellipse(0, 14, 16, 7.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle local player marker ring
    if (isLocal && !p.falling && this.phase !== MATCH_PHASES.LOBBY) {
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(0, 14, 20, 10, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.save();
    ctx.translate(0, -bob);
    ctx.scale(p.squashX, p.squashY);

    // Animated stubby legs
    const legSwing = speed > 20 ? Math.sin(p.walkCycle) * 6 : 0;
    ctx.fillStyle = team.dark;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(-6, 11 + legSwing * 0.4, 5.5, 6.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(6, 11 - legSwing * 0.4, 5.5, 6.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Cute bean body
    ctx.fillStyle = p.hitFlash > 0 ? '#ffffff' : team.body;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.ellipse(0, -1, 16, 15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Glossy body highlight
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    ctx.ellipse(-5, -8, 6, 3.5, -0.4, 0, Math.PI * 2);
    ctx.fill();

    // Googly-eyed head (inflates HUGE with Big-Head Ray!)
    ctx.save();
    ctx.translate(0, -10 - (headMult - 1) * 11);
    ctx.scale(headMult, headMult);

    if (p.bigHeadTimer > 0) {
      // Inflated pink-tinted balloon head circle behind eyes!
      ctx.fillStyle = p.hitFlash > 0 ? '#ffffff' : team.body;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Bandanna stripe
      ctx.fillStyle = team.accent;
      ctx.fillRect(-13, -7, 26, 4.5);
    }

    // Team headband / plunger hat accent
    const lookX = Math.cos(p.aimAngle) * 2.5;
    const lookY = Math.sin(p.aimAngle) * 1.8;

    // Two expressive googly eyes tracking aim!
    for (const sideEye of [-1, 1]) {
      const ex = sideEye * 5.8 + lookX * 0.45;
      const ey = -1 + lookY * 0.45;
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(ex, ey, sideEye === -1 ? 5.6 : 5.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Pupil
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(ex + Math.cos(p.aimAngle) * 2.1, ey + Math.sin(p.aimAngle) * 1.8, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Weapon in hand (during Brawl)
    if (this.phase === MATCH_PHASES.BRAWL && !p.falling) {
      this._drawHeldWeapon(ctx, p);
    }

    // Waving hand in Lobby!
    if (this.phase === MATCH_PHASES.LOBBY) {
      const wave = Math.sin(this.elapsed * 8 + p.side) * 0.6;
      ctx.save();
      ctx.translate(p.side === 0 ? 15 : -15, -2);
      ctx.rotate(wave);
      ctx.fillStyle = team.light;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.arc(0, -10, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Dizzy spinning stars when slipping on banana!
    if (p.slipTimer > 0) {
      for (let i = 0; i < 3; i++) {
        const a = this.elapsed * 9 + (i * Math.PI * 2) / 3;
        const sx = Math.cos(a) * 16;
        const sy = -28 + Math.sin(a) * 6;
        ctx.fillStyle = '#fde047';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, sy, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // Carried Golden Rubber Chicken sitting hilariously on top of head!
    if (p.carryingChicken >= 0) {
      ctx.save();
      ctx.translate(0, -28 - (headMult - 1) * 16);
      this._drawChickenSprite(ctx, p.carryingChicken, 0.78);
      ctx.restore();
    }

    ctx.restore();
    ctx.restore();
  }

  _drawHeldWeapon(ctx, p) {
    ctx.save();
    ctx.rotate(p.aimAngle);
    ctx.translate(16, 4);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;

    if (p.weapon === 'plunger') {
      ctx.fillStyle = '#b45309';
      ctx.fillRect(-4, -2.5, 16, 5);
      ctx.strokeRect(-4, -2.5, 16, 5);
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(14, 0, 6.5, -Math.PI * 0.5, Math.PI * 0.5, false);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (p.weapon === 'tornado') {
      ctx.fillStyle = '#06b6d4';
      roundRectPath(ctx, -4, -6, 18, 12, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#cffafe';
      ctx.fillRect(14, -8, 5, 16);
      ctx.strokeRect(14, -8, 5, 16);
    } else if (p.weapon === 'banana') {
      ctx.fillStyle = '#facc15';
      roundRectPath(ctx, -4, -6, 18, 12, 4);
      ctx.fill();
      ctx.stroke();
    } else if (p.weapon === 'mallet') {
      ctx.fillStyle = '#92400e';
      ctx.fillRect(-4, -2.5, 16, 5);
      ctx.strokeRect(-4, -2.5, 16, 5);
      ctx.fillStyle = '#fb923c';
      roundRectPath(ctx, 10, -10, 12, 20, 4);
      ctx.fill();
      ctx.stroke();
    } else if (p.weapon === 'bighead') {
      ctx.fillStyle = '#d946ef';
      roundRectPath(ctx, -4, -5, 18, 10, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f0abfc';
      ctx.beginPath();
      ctx.arc(15, 0, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawChicken(ctx, ch) {
    const bounce = Math.abs(Math.sin(ch.bobPhase)) * 7;
    ctx.save();
    ctx.translate(ch.x, ch.y);

    if (ch.state === 'dropped') {
      // Flashing rescue beacon halo
      const ring = 18 + Math.sin(this.elapsed * 10) * 4;
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 4, ring, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Ground shadow
    ctx.fillStyle = 'rgba(27, 31, 59, 0.25)';
    ctx.beginPath();
    ctx.ellipse(0, 12, 13, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(0, -bounce - 6);
    this._drawChickenSprite(ctx, ch.side, 1.0);
    ctx.restore();
  }

  _drawChickenSprite(ctx, side, scale) {
    ctx.save();
    ctx.scale(side === 0 ? scale : -scale, scale);

    // Golden rubber chicken body
    ctx.fillStyle = '#ffd60a';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, 2, 12, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Red comb on head
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(-3, -12, 4.5, 0, Math.PI * 2);
    ctx.arc(2, -13, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Little wing
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.ellipse(-6, 4, 5, 7, -0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Orange beak
    ctx.fillStyle = '#ff7b00';
    ctx.beginPath();
    ctx.moveTo(9, -3);
    ctx.lineTo(18, -1);
    ctx.lineTo(9, 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Googly chicken eye
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(5, -4, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(6.5, -4, 2, 0, Math.PI * 2);
    ctx.fill();

    // Sparkle highlight
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.beginPath();
    ctx.ellipse(-4, -3, 3, 5, 0.3, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _drawCrate(ctx, c) {
    const bob = c.landed ? Math.sin(c.bobPhase) * 3 : 0;
    ctx.save();
    ctx.translate(c.x, c.y - c.z + bob);

    // Parachute canopy while falling!
    if (!c.landed) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-12, -14);
      ctx.lineTo(-22, -40);
      ctx.moveTo(12, -14);
      ctx.lineTo(22, -40);
      ctx.stroke();
      ctx.fillStyle = '#ff6b4a';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, -40, 24, Math.PI, 0, false);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Rainbow mystery box!
    const grad = ctx.createLinearGradient(-15, -15, 15, 15);
    grad.addColorStop(0, '#f43f5e');
    grad.addColorStop(0.33, '#facc15');
    grad.addColorStop(0.66, '#22c55e');
    grad.addColorStop(1, '#3b82f6');
    ctx.fillStyle = grad;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.5;
    roundRectPath(ctx, -15, -15, 30, 30, 7);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.font = `900 22px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeText('?', 0, 1);
    ctx.fillText('?', 0, 1);
    ctx.restore();
  }

  _drawAirborneCrates(ctx) {
    for (const c of this.crates) {
      if (c.landed) continue;
      // Drop shadow on bridge
      const sh = clamp(1 - c.z / 300, 0.25, 1);
      ctx.fillStyle = `rgba(27,31,59,${0.25 * sh})`;
      ctx.beginPath();
      ctx.ellipse(c.x, c.y + 8, 16 * sh, 8 * sh, 0, 0, Math.PI * 2);
      ctx.fill();
      this._drawCrate(ctx, c);
    }
  }

  _drawScrapItems(ctx) {
    for (const s of this.scrapItems) {
      if (s.side !== this.localSide && this.fogProgress > 0.7) continue;
      const bob = Math.sin(s.bobPhase) * 3.5;
      const spinScale = Math.cos(s.bobPhase * 0.7);
      ctx.save();
      ctx.translate(s.x, s.y + bob);
      ctx.scale(s.spawnPop, s.spawnPop);
      // Soft yellow glow
      ctx.fillStyle = 'rgba(253, 224, 71, 0.35)';
      ctx.beginPath();
      ctx.arc(0, 0, 13, 0, Math.PI * 2);
      ctx.fill();
      // Spinning scrap cube
      ctx.fillStyle = '#fde047';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      const w = Math.max(6, Math.abs(spinScale) * 16);
      roundRectPath(ctx, -w * 0.5, -8, w, 16, 4);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawPeels(ctx) {
    for (const peel of this.peels) {
      ctx.save();
      ctx.translate(peel.x, peel.y);
      ctx.scale(peel.spawnPop, peel.spawnPop);
      ctx.fillStyle = '#fde047';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(-7, 2, 8, 4, -0.4, 0, Math.PI * 2);
      ctx.ellipse(7, 2, 8, 4, 0.4, 0, Math.PI * 2);
      ctx.ellipse(0, -4, 4, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawProjectiles(ctx) {
    for (const pr of this.projectiles) {
      ctx.save();
      ctx.translate(pr.x, pr.y);
      ctx.rotate(pr.angle);
      const sc = pr.big ? 2.1 : 1.0;
      ctx.scale(sc, sc);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;

      if (pr.weapon === 'plunger') {
        ctx.fillStyle = '#b45309';
        ctx.fillRect(-10, -2.5, 14, 5);
        ctx.strokeRect(-10, -2.5, 14, 5);
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(6, 0, 6.5, -Math.PI * 0.5, Math.PI * 0.5, false);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (pr.weapon === 'banana') {
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.arc(0, 0, 10, 0.3, Math.PI - 0.3, false);
        ctx.quadraticCurveTo(0, 4, -9, 3);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (pr.weapon === 'bighead') {
        ctx.fillStyle = '#e879f9';
        ctx.beginPath();
        ctx.arc(0, 0, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(2, -2, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  _drawWindCones(ctx) {
    for (const wc of this.windCones) {
      const alpha = clamp(wc.life / wc.maxLife, 0, 1);
      ctx.save();
      ctx.translate(wc.x, wc.y);
      ctx.rotate(wc.angle);
      ctx.globalAlpha = alpha * 0.65;
      ctx.fillStyle = '#67e8f9';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, wc.range, -wc.coneAngle * 0.5, wc.coneAngle * 0.5);
      ctx.closePath();
      ctx.fill();
      // Swirling wind streaks
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3.5;
      for (let i = 0; i < 3; i++) {
        const rr = wc.range * (0.35 + ((this.elapsed * 3.5 + i * 0.33) % 0.65));
        ctx.beginPath();
        ctx.arc(0, 0, rr, -wc.coneAngle * 0.35, wc.coneAngle * 0.35);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawMalletSwings(ctx) {
    for (const ms of this.malletSwings) {
      const alpha = clamp(ms.life / ms.maxLife, 0, 1);
      ctx.save();
      ctx.translate(ms.x, ms.y);
      ctx.rotate(ms.angle);
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#ff9f1c';
      ctx.lineWidth = 14 * alpha + 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, ms.range * 0.85, -ms.arcAngle * 0.48, ms.arcAngle * 0.48);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawSecretFog(ctx) {
    const oppSide = 1 - this.localSide;
    const edgeBaseX = oppSide === 0
      ? (ISLAND_COLS + BRIDGE_COLS - 0.5) * TILE_SIZE
      : (ISLAND_COLS + 0.5) * TILE_SIZE;
    const startX = oppSide === 0 ? -240 : edgeBaseX;
    const width = oppSide === 0 ? edgeBaseX + 240 : WORLD_WIDTH - edgeBaseX + 240;
    const slideOffset = (1 - this.fogProgress) * (oppSide === 0 ? -width : width);

    ctx.save();
    ctx.translate(slideOffset, 0);
    // Opaque sky-cloud curtain hiding opponent fort completely
    ctx.fillStyle = '#e0f2fe';
    ctx.fillRect(startX, -140, width, WORLD_HEIGHT + 300);

    // Billowing fluffy cloud bumps along the curtain edge
    const edgeX = oppSide === 0 ? startX + width : startX;
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 5;
    for (let i = -2; i <= ISLAND_ROWS + 2; i++) {
      const cy = i * TILE_SIZE + Math.sin(this.elapsed * 2 + i) * 6;
      ctx.beginPath();
      ctx.arc(edgeX, cy, 42, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    // Re-fill inside to keep it clean & fluffy
    ctx.fillRect(oppSide === 0 ? startX : edgeX, -140, width, WORLD_HEIGHT + 300);

    // Big playful label on cloud fog near the curtain edge (stays readable during Build zoom)
    const labelX = oppSide === 0 ? edgeX - 110 : edgeX + 110;
    ctx.fillStyle = '#38bdf8';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 5;
    ctx.font = `900 28px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.save();
    ctx.translate(labelX, WORLD_HEIGHT * 0.48);
    ctx.rotate(oppSide === 0 ? -Math.PI / 2 : Math.PI / 2);
    ctx.strokeText('SECRET FORT!', 0, 0);
    ctx.fillText('SECRET FORT!', 0, 0);
    ctx.restore();
    ctx.restore();
  }

  _drawParticles(ctx) {
    for (const pt of this.particles) {
      const alpha = clamp(pt.life / pt.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(pt.x, pt.y);
      ctx.rotate(pt.rot);
      ctx.fillStyle = pt.color;
      if (pt.shape === 'confetti' || pt.shape === 'rect') {
        ctx.fillRect(-pt.size * 0.6, -pt.size * 0.4, pt.size * 1.2, pt.size * 0.8);
        if (pt.stroke) {
          ctx.strokeStyle = pt.stroke;
          ctx.lineWidth = 1.5;
          ctx.strokeRect(-pt.size * 0.6, -pt.size * 0.4, pt.size * 1.2, pt.size * 0.8);
        }
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, pt.size, 0, Math.PI * 2);
        ctx.fill();
        if (pt.stroke) {
          ctx.strokeStyle = pt.stroke;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  _drawFloatingTexts(ctx) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const ft of this.floatingTexts) {
      const t = 1 - ft.life / ft.maxLife;
      const pop = t < 0.16 ? easeOutBack(t / 0.16) : 1;
      const alpha = t > 0.72 ? clamp((1 - t) / 0.28, 0, 1) : 1;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(ft.x, ft.y);
      ctx.scale(ft.scale * pop, ft.scale * pop);
      ctx.font = `900 22px ${FONT_STACK}`;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 5;
      ctx.lineJoin = 'round';
      ctx.strokeText(ft.text, 0, 0);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }

  _drawSpeedLines(ctx) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 8; i++) {
      const y = ((i * 89 + this.elapsed * 90) % this.viewH);
      const side = i % 2 === 0 ? 0 : this.viewW - 90;
      ctx.beginPath();
      ctx.moveTo(side, y);
      ctx.lineTo(side + 90, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawRevealCanvasBanner(ctx) {
    const t = clamp(this.phaseElapsed / 0.45, 0, 1);
    const scale = easeOutBack(t);
    ctx.save();
    ctx.translate(this.viewW * 0.5, this.viewH * 0.24);
    ctx.scale(scale, scale);
    ctx.rotate(-0.04);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${clamp(this.viewW * 0.055, 28, 52)}px ${FONT_STACK}`;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 10;
    ctx.lineJoin = 'round';
    ctx.strokeText('REVEAL! STEAL THE CHICKEN!', 0, 0);
    ctx.fillStyle = '#fde047';
    ctx.fillText('REVEAL! STEAL THE CHICKEN!', 0, 0);
    ctx.restore();
  }
}
