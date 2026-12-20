// 3D "Minecraft meets Fortnite" Game Engine for Junk Fort: Chicken Heist.
// Built with Three.js (zero build step, loaded via ES module importmap in index.html).

import * as THREE from 'three';
import {
  TILE_SIZE,
  ISLAND_COLS,
  ISLAND_ROWS,
  BRIDGE_COLS,
  BRIDGE_ROW_START,
  BRIDGE_ROW_END,
  TOTAL_COLS,
  TOTAL_ROWS,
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
  PLAYER_BASE_SPEED,
  DASH_SPEED,
  DASH_DURATION,
  DASH_COOLDOWN,
  RESPAWN_TIME,
  MAX_BUILD_HEIGHT,
  GRAVITY,
  JUMP_VELOCITY,
  NET_SYNC_HZ,
  MSG,
  BLOCK_LIST,
  BLOCKS,
  WEAPON_LIST,
  WEAPONS,
  MUTATORS,
  clamp,
  getPedestalTile,
  getSpawnPos,
  isTileOnIsland,
  isTileOnBridge,
  isTileWalkableBase,
} from './config.js?v=3d2';
import { createVoxelTextures } from './textures.js?v=3d2';

const PLAYER_HALF = 0.34;
const PLAYER_HEIGHT = 1.42;
const BRIDGE_CENTER_X = ISLAND_COLS + BRIDGE_COLS * 0.5;
const BRIDGE_CENTER_Z = (BRIDGE_ROW_START + BRIDGE_ROW_END + 1) * 0.5;
const WORLD_CENTER_X = TOTAL_COLS * 0.5;
const WORLD_CENTER_Z = TOTAL_ROWS * 0.5;
const CFG_SPEED_SCALE = 1 / TILE_SIZE; // Convert px/s constants to 3D block/s units

function bKey(col, row, level = 0) {
  return `${col},${row},${level}`;
}

function dist2(ax, az, bx, bz) {
  return Math.hypot(bx - ax, bz - az);
}

function normAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function createMaterial(map, opts = {}) {
  return new THREE.MeshStandardMaterial({
    map,
    roughness: 0.78,
    metalness: 0.04,
    ...opts,
  });
}

// ---------------------------------------------------------------------------
// 3D Model Builders (Voxel-Cartoon "Minecraft meets Fortnite" Style)
// ---------------------------------------------------------------------------

function buildHeroRig(teamColor, accentColor, isRight) {
  const root = new THREE.Group();

  // Ground shadow disc (sticks to floor underneath player when jumping!)
  const shadowGeo = new THREE.CircleGeometry(0.42, 16);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x1b1f3b,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;

  const body = new THREE.Group();
  root.add(body);

  const skinMat = new THREE.MeshStandardMaterial({ color: 0xffddb5, roughness: 0.65 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: teamColor, roughness: 0.55 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x2a3154, roughness: 0.75 });
  const accMat = new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.5 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25 });
  const blackMat = new THREE.MeshStandardMaterial({ color: 0x11131f, roughness: 0.2 });

  // Legs (pivot at hip y = 0.45)
  const legGeo = new THREE.BoxGeometry(0.2, 0.45, 0.22);
  const legL = new THREE.Mesh(legGeo, pantsMat);
  legL.position.set(-0.12, -0.225, 0);
  legL.castShadow = true;
  const legLPivot = new THREE.Group();
  legLPivot.position.set(0, 0.45, 0);
  legLPivot.add(legL);
  body.add(legLPivot);

  const legR = new THREE.Mesh(legGeo, pantsMat);
  legR.position.set(0.12, -0.225, 0);
  legR.castShadow = true;
  const legRPivot = new THREE.Group();
  legRPivot.position.set(0, 0.45, 0);
  legRPivot.add(legR);
  body.add(legRPivot);

  // Torso (Fortnite hoodie vibe!)
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.52, 0.34), shirtMat);
  torso.position.y = 0.71;
  torso.castShadow = true;
  torso.receiveShadow = true;
  body.add(torso);

  // Backpack (chunky Minecraft/Fortnite pack on back, -Z is back when facing +Z)
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.36, 0.16), accMat);
  pack.position.set(0, 0.72, -0.24);
  pack.castShadow = true;
  body.add(pack);

  // Arms
  const armGeo = new THREE.BoxGeometry(0.17, 0.44, 0.19);
  const armLPivot = new THREE.Group();
  armLPivot.position.set(-0.34, 0.9, 0);
  const armL = new THREE.Mesh(armGeo, shirtMat);
  armL.position.y = -0.18;
  armL.castShadow = true;
  armLPivot.add(armL);
  body.add(armLPivot);

  const armRPivot = new THREE.Group();
  armRPivot.position.set(0.34, 0.9, 0);
  const armR = new THREE.Mesh(armGeo, shirtMat);
  armR.position.y = -0.18;
  armR.castShadow = true;
  armRPivot.add(armR);

  // Held weapon socket inside right hand
  const weaponSocket = new THREE.Group();
  weaponSocket.position.set(0.02, -0.32, 0.24);
  armRPivot.add(weaponSocket);
  body.add(armRPivot);

  // Head pivot (scales 3x on Big-Head Ray!)
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.97, 0);
  const headBox = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.46, 0.46), skinMat);
  headBox.position.y = 0.23;
  headBox.castShadow = true;
  headPivot.add(headBox);

  // Team cap/plunger hat band
  const headband = new THREE.Mesh(new THREE.BoxGeometry(0.51, 0.1, 0.49), accMat);
  headband.position.y = 0.4;
  headband.castShadow = true;
  headPivot.add(headband);
  const brim = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, 0.22), accMat);
  brim.position.set(0, 0.37, 0.3);
  headPivot.add(brim);

  // Giant goofy googly eyes on front (+Z)
  const eyeGeo = new THREE.BoxGeometry(0.14, 0.15, 0.06);
  const pupilGeo = new THREE.BoxGeometry(0.06, 0.07, 0.04);
  const eyeL = new THREE.Mesh(eyeGeo, whiteMat);
  eyeL.position.set(-0.11, 0.24, 0.24);
  const eyeR = new THREE.Mesh(eyeGeo, whiteMat);
  eyeR.position.set(0.11, 0.24, 0.24);
  const pupilL = new THREE.Mesh(pupilGeo, blackMat);
  pupilL.position.set(-0.11, 0.24, 0.27);
  const pupilR = new THREE.Mesh(pupilGeo, blackMat);
  pupilR.position.set(0.12, 0.23, 0.27);
  headPivot.add(eyeL, eyeR, pupilL, pupilR);

  // Cheeky smile
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.045, 0.04), blackMat);
  mouth.position.set(0, 0.1, 0.24);
  headPivot.add(mouth);

  body.add(headPivot);

  // Held weapon models
  const weaponModels = {};
  const makePlungerModel = () => {
    const g = new THREE.Group();
    const stick = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.035, 0.56, 8),
      new THREE.MeshStandardMaterial({ color: 0xc28a4b })
    );
    stick.rotation.x = Math.PI / 2;
    stick.position.z = 0.2;
    const cup = new THREE.Mesh(
      new THREE.ConeGeometry(0.14, 0.2, 10),
      new THREE.MeshStandardMaterial({ color: 0xff4d6d, roughness: 0.3 })
    );
    cup.rotation.x = -Math.PI / 2;
    cup.position.z = 0.5;
    g.add(stick, cup);
    return g;
  };
  const makeTornadoModel = () => {
    const g = new THREE.Group();
    const bodyM = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.22, 0.42),
      new THREE.MeshStandardMaterial({ color: 0x4cc9f0 })
    );
    bodyM.position.z = 0.14;
    const nozzle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.09, 0.32, 10),
      new THREE.MeshStandardMaterial({ color: 0x1b1f3b })
    );
    nozzle.rotation.x = Math.PI / 2;
    nozzle.position.z = 0.45;
    g.add(bodyM, nozzle);
    return g;
  };
  const makeBananaModel = () => {
    const g = new THREE.Group();
    const tube = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 0.2, 0.46),
      new THREE.MeshStandardMaterial({ color: 0xffe047 })
    );
    tube.position.z = 0.2;
    const tip = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.24, 0.12),
      new THREE.MeshStandardMaterial({ color: 0x6b421f })
    );
    tip.position.z = 0.45;
    g.add(tube, tip);
    return g;
  };
  const makeMalletModel = () => {
    const g = new THREE.Group();
    const handle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.045, 0.85, 8),
      new THREE.MeshStandardMaterial({ color: 0xd49a5a })
    );
    handle.position.set(0, 0.32, 0.15);
    handle.rotation.x = 0.45;
    const head = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.36, 0.56),
      new THREE.MeshStandardMaterial({ color: 0xff6b9d, roughness: 0.4 })
    );
    head.position.set(0, 0.72, 0.36);
    g.add(handle, head);
    return g;
  };
  const makeBigHeadModel = () => {
    const g = new THREE.Group();
    const gun = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.22, 0.48),
      new THREE.MeshStandardMaterial({ color: 0x9b5de5 })
    );
    gun.position.z = 0.2;
    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 10, 10),
      new THREE.MeshStandardMaterial({ color: 0xf72585, emissive: 0xf72585, emissiveIntensity: 0.9 })
    );
    orb.position.z = 0.48;
    g.add(gun, orb);
    return g;
  };

  weaponModels.plunger = makePlungerModel();
  weaponModels.tornado = makeTornadoModel();
  weaponModels.banana = makeBananaModel();
  weaponModels.mallet = makeMalletModel();
  weaponModels.bighead = makeBigHeadModel();
  Object.values(weaponModels).forEach((m) => {
    m.visible = false;
    weaponSocket.add(m);
  });
  weaponModels.plunger.visible = true;

  // Dizzy star ring (visible when slipped on banana!)
  const dizzyRing = new THREE.Group();
  dizzyRing.position.y = 1.65;
  for (let i = 0; i < 3; i++) {
    const st = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.11),
      new THREE.MeshBasicMaterial({ color: 0xffe047 })
    );
    const ang = (i / 3) * Math.PI * 2;
    st.position.set(Math.cos(ang) * 0.38, 0, Math.sin(ang) * 0.38);
    dizzyRing.add(st);
  }
  dizzyRing.visible = false;
  root.add(dizzyRing);

  // Chicken carry socket on top of head
  const chickenMount = new THREE.Group();
  chickenMount.position.set(0, 1.56, 0);
  root.add(chickenMount);

  root.rotation.y = isRight ? -Math.PI / 2 : Math.PI / 2;

  return {
    root,
    body,
    shadow,
    legLPivot,
    legRPivot,
    armLPivot,
    armRPivot,
    headPivot,
    weaponSocket,
    weaponModels,
    dizzyRing,
    chickenMount,
  };
}

function buildRubberChickenMesh() {
  const g = new THREE.Group();
  const yellow = new THREE.MeshStandardMaterial({
    color: 0xffe033,
    roughness: 0.32,
    metalness: 0.12,
    emissive: 0xffaa00,
    emissiveIntensity: 0.18,
  });
  const red = new THREE.MeshStandardMaterial({ color: 0xff3b5c, roughness: 0.45 });
  const orange = new THREE.MeshStandardMaterial({ color: 0xff7b29, roughness: 0.4 });
  const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const black = new THREE.MeshBasicMaterial({ color: 0x11131f });

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.48, 0.42), yellow);
  body.position.y = 0.36;
  body.castShadow = true;
  g.add(body);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.36, 0.36), yellow);
  head.position.set(0, 0.74, 0.04);
  head.castShadow = true;
  g.add(head);

  const comb = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.16, 0.24), red);
  comb.position.set(0, 0.96, 0.04);
  g.add(comb);

  const beak = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.2), orange);
  beak.position.set(0, 0.72, 0.26);
  g.add(beak);

  const wattle = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.08), red);
  wattle.position.set(0, 0.62, 0.24);
  g.add(wattle);

  // Bulging rubber chicken eyes
  const eL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.11, 0.05), white);
  eL.position.set(-0.1, 0.79, 0.22);
  const eR = eL.clone();
  eR.position.x = 0.1;
  const pL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.03), black);
  pL.position.set(-0.1, 0.79, 0.245);
  const pR = pL.clone();
  pR.position.x = 0.1;
  g.add(eL, eR, pL, pR);

  // Little feet
  const fL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.2), orange);
  fL.position.set(-0.12, 0.07, 0.05);
  const fR = fL.clone();
  fR.position.x = 0.12;
  g.add(fL, fR);

  // Tiny wings
  const wL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.24), yellow);
  wL.position.set(-0.26, 0.36, -0.02);
  const wR = wL.clone();
  wR.position.x = 0.26;
  g.add(wL, wR);

  return g;
}

// ---------------------------------------------------------------------------
// Main 3D Game Engine
// ---------------------------------------------------------------------------

export class GameEngine {
  constructor({ canvas, sfx, onNetSend, onHudUpdate, onGameOver, onPhaseChange } = {}) {
    this.canvas = canvas;
    this.sfx = sfx || null;
    this.onNetSend = typeof onNetSend === 'function' ? onNetSend : () => {};
    this.onHudUpdate = typeof onHudUpdate === 'function' ? onHudUpdate : () => {};
    this.onGameOver = typeof onGameOver === 'function' ? onGameOver : () => {};
    this.onPhaseChange = typeof onPhaseChange === 'function' ? onPhaseChange : () => {};

    this.mode = 'solo';
    this.phase = MATCH_PHASES.LOBBY;
    this.localSide = 0;
    this.isHost = true;
    this.selectedBlock = BLOCK_LIST[0] || 'cardboard';
    this.removeMode = false;

    this.elapsed = 0;
    this.matchElapsed = 0;
    this.timeLeft = 0;
    this.phaseDuration = BUILD_DURATION;
    this.shrinkLevel = 0;
    this.shrinkWarn = false;
    this.activeMutator = null;
    this.mutatorTimeLeft = 0;
    this.nextMutatorTimer = MUTATOR_INTERVAL;
    this.scrapTimer = SCRAP_SPAWN_INTERVAL;
    this.crateTimer = CRATE_SPAWN_INTERVAL;
    this.netSyncTimer = 0;
    this.hudTimer = 0;
    this.countdownLastSec = 0;
    this.shakeTime = 0;
    this.shakePower = 0;
    this.hitstopTimer = 0;

    // Input state from InputUI / main.js
    this.input = {
      moveX: 0,
      moveY: 0,
      camTurn: 0,
      fireHeld: false,
    };
    this.camYaw = Math.PI / 2; // Host looks toward right (+X)
    this.camPitch = 0.42; // Nice elevated Fortnite/Minecraft action angle
    this.camPos = new THREE.Vector3(WORLD_CENTER_X, 18, WORLD_CENTER_Z + 20);
    this.camLook = new THREE.Vector3(WORLD_CENTER_X, 0, WORLD_CENTER_Z);

    // Simulation state
    this.players = [this._createPlayerState(0), this._createPlayerState(1)];
    this.blocks = new Map(); // key "col,row,level" -> { key, col, row, level, type, owner, hp, maxHp, trapState, trapTimer, mesh }
    this.scrapItems = [];
    this.crates = [];
    this.projectiles = [];
    this.peels = [];
    this.particles = [];
    this.popTexts = [];
    this.chickens = [];
    this.fallingTiles = [];
    this._nextEntityId = 1;
    this._lastWinnerSent = false;

    // Three.js scene setup
    this._initThree();
    this._buildSkyAndClouds();
    this._buildTerrain();
    this._buildStormWall();
    this._buildPlayersAndChickens();
    this._buildGhostPreview();
    this._buildPopLayer();

    this._rafId = null;
    this._lastFrameTime = 0;
    this._boundLoop = (ts) => this._loop(ts);

    this._raycaster = new THREE.Raycaster();
    this._ndc = new THREE.Vector2();

    this.resize();
    this.returnToLobby();
  }

  _initThree() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x52c4ff);
    this.scene.fog = new THREE.FogExp2(0x7dd5ff, 0.0115);

    this.camera = new THREE.PerspectiveCamera(58, 16 / 9, 0.1, 180);

    // Bright Saturday-morning Fortnite/Minecraft sunlit lighting
    this.hemiLight = new THREE.HemisphereLight(0xcff6ff, 0x6c8a47, 1.05);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5d6, 1.55);
    this.sunLight.position.set(WORLD_CENTER_X - 16, 30, WORLD_CENTER_Z + 18);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 4;
    this.sunLight.shadow.camera.far = 75;
    this.sunLight.shadow.camera.left = -24;
    this.sunLight.shadow.camera.right = 24;
    this.sunLight.shadow.camera.top = 18;
    this.sunLight.shadow.camera.bottom = -18;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);
    this.sunLight.target.position.set(WORLD_CENTER_X, 0, WORLD_CENTER_Z);

    // Subtle rim light for cartoon silhouette pop
    const rim = new THREE.DirectionalLight(0x90e0ef, 0.45);
    rim.position.set(WORLD_CENTER_X + 20, 12, WORLD_CENTER_Z - 18);
    this.scene.add(rim);

    this.textures = createVoxelTextures();

    // Shared materials & geometries
    this.grassTopMat = createMaterial(this.textures.grassTop);
    this.iceTopMat = createMaterial(this.textures.iceTop, { roughness: 0.15, metalness: 0.12 });
    this.grassSideMat = createMaterial(this.textures.grassSide);
    this.dirtMat = createMaterial(this.textures.dirt);
    this.stoneMat = createMaterial(this.textures.stone);
    this.bridgeMat = createMaterial(this.textures.woodBridge);
    this.pedestalMat = createMaterial(this.textures.pedestal, {
      emissive: 0xffb703,
      emissiveIntensity: 0.25,
    });
    this.warnTopMat = new THREE.MeshStandardMaterial({
      color: 0xff5252,
      emissive: 0xd90429,
      emissiveIntensity: 0.35,
      roughness: 0.5,
    });

    this.blockMats = {
      cardboard: createMaterial(this.textures.cardboard),
      fridge: createMaterial(this.textures.fridge, { roughness: 0.32, metalness: 0.35 }),
      mattress: createMaterial(this.textures.mattress, { roughness: 0.65 }),
      trapdoorOwner: createMaterial(this.textures.trapdoorOwner),
      trapdoorEnemy: this.grassTopMat,
      slime: createMaterial(this.textures.slime, {
        transparent: true,
        opacity: 0.86,
        roughness: 0.18,
      }),
      springTop: createMaterial(this.textures.springTop),
      crate: createMaterial(this.textures.crate, {
        emissive: 0x7c3aed,
        emissiveIntensity: 0.22,
      }),
    };

    this.blockGeo = new THREE.BoxGeometry(0.99, 0.99, 0.99);
    this.unitGeo = new THREE.BoxGeometry(1, 1, 1);
  }

  _buildSkyAndClouds() {
    // Glowing blocky voxel sun high in the sky
    const sun = new THREE.Mesh(
      new THREE.BoxGeometry(5.5, 5.5, 5.5),
      new THREE.MeshBasicMaterial({ color: 0xfff3a1 })
    );
    sun.position.set(WORLD_CENTER_X - 24, 28, -32);
    this.scene.add(sun);

    // Floating voxel clouds (Minecraft style!)
    this.cloudGroup = new THREE.Group();
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.95,
      emissive: 0xe6f7ff,
      emissiveIntensity: 0.22,
    });
    this.clouds = [];
    for (let i = 0; i < 18; i++) {
      const c = new THREE.Group();
      const blocks = 2 + Math.floor(Math.random() * 3);
      for (let b = 0; b < blocks; b++) {
        const w = 2.6 + Math.random() * 2.8;
        const h = 0.8 + Math.random() * 0.6;
        const d = 2.2 + Math.random() * 2.2;
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), cloudMat);
        m.position.set((b - 1) * 2.0, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 1.4);
        c.add(m);
      }
      c.position.set(
        Math.random() * (TOTAL_COLS + 36) - 18,
        (Math.random() > 0.35 ? -6.5 - Math.random() * 6 : 9 + Math.random() * 10),
        Math.random() * 44 - 16
      );
      c.userData.speed = 0.35 + Math.random() * 0.55;
      this.clouds.push(c);
      this.cloudGroup.add(c);
    }
    this.scene.add(this.cloudGroup);
  }

  _buildTerrain() {
    this.terrainGroup = new THREE.Group();
    this.scene.add(this.terrainGroup);

    this.tileMeshes = new Map(); // "col,row" -> { group, topMatArray, baseMats, col, row, side, isBridge, isPed, fell }
    this.raycastTargets = [];

    const islandGeo = new THREE.BoxGeometry(1, 1, 1);
    const bridgeGeo = new THREE.BoxGeometry(1, 0.32, 1);

    for (let col = 0; col < TOTAL_COLS; col++) {
      for (let row = 0; row < TOTAL_ROWS; row++) {
        const onLeft = isTileOnIsland(col, row, 0);
        const onRight = isTileOnIsland(col, row, 1);
        const onBridge = isTileOnBridge(col, row);
        if (!onLeft && !onRight && !onBridge) continue;

        const side = onLeft ? 0 : onRight ? 1 : -1;
        const ped = side >= 0 ? getPedestalTile(side) : null;
        const isPed = Boolean(ped && ped.col === col && ped.row === row);

        const g = new THREE.Group();
        g.position.set(col + 0.5, 0, row + 0.5);

        if (onBridge) {
          const deck = new THREE.Mesh(bridgeGeo, this.bridgeMat);
          deck.position.y = -0.16;
          deck.receiveShadow = true;
          deck.castShadow = true;
          deck.userData.tileInfo = { col, row, isBridge: true, isPed: false, side: -1 };
          g.add(deck);
          // Cute low wooden side rail post along outer bridge rows
          if (row === BRIDGE_ROW_START || row === BRIDGE_ROW_END) {
            const zOff = row === BRIDGE_ROW_START ? -0.45 : 0.45;
            const post = new THREE.Mesh(
              new THREE.BoxGeometry(0.14, 0.42, 0.14),
              new THREE.MeshStandardMaterial({ color: 0x7a4824 })
            );
            post.position.set(0, 0.18, zOff);
            post.castShadow = true;
            g.add(post);
          }
          g.visible = false; // Lowers during REVEAL!
          this.terrainGroup.add(g);
          this.tileMeshes.set(`${col},${row}`, {
            group: g,
            topMesh: deck,
            col,
            row,
            side: -1,
            isBridge: true,
            isPed: false,
            targetY: 0,
          });
        } else {
          // 6-face Minecraft grass block!
          const topMat = isPed ? this.pedestalMat : this.grassTopMat;
          const mats = [
            this.grassSideMat,
            this.grassSideMat,
            topMat,
            this.dirtMat,
            this.grassSideMat,
            this.grassSideMat,
          ];
          const topBlock = new THREE.Mesh(islandGeo, mats);
          topBlock.position.y = -0.5;
          topBlock.receiveShadow = true;
          topBlock.castShadow = true;
          topBlock.userData.tileInfo = { col, row, isBridge: false, isPed, side };
          g.add(topBlock);
          this.raycastTargets.push(topBlock);

          // Chunky layered cliff underside (tapered Minecraft floating sky island!)
          const localCol = onLeft ? col : col - (ISLAND_COLS + BRIDGE_COLS);
          const edgeDist = Math.min(localCol, ISLAND_COLS - 1 - localCol, row, ISLAND_ROWS - 1 - row);
          const depth = 1 + Math.min(3, Math.floor(edgeDist * 0.7)) + ((col * 7 + row * 13) % 2 === 0 ? 1 : 0);
          for (let d = 1; d <= depth; d++) {
            const sub = new THREE.Mesh(islandGeo, d <= 1 ? this.dirtMat : this.stoneMat);
            sub.position.y = -0.5 - d;
            g.add(sub);
          }

          // Pedestal glowing golden vertical beacon (Fortnite loot marker!)
          if (isPed) {
            const beam = new THREE.Mesh(
              new THREE.CylinderGeometry(0.18, 0.34, 14, 12, 1, true),
              new THREE.MeshBasicMaterial({
                color: side === 0 ? 0x38bdf8 : 0xff6b35,
                transparent: true,
                opacity: 0.22,
                side: THREE.DoubleSide,
                depthWrite: false,
              })
            );
            beam.position.y = 7;
            g.add(beam);
          }

          this.terrainGroup.add(g);
          this.tileMeshes.set(`${col},${row}`, {
            group: g,
            topMesh: topBlock,
            baseMats: mats,
            defaultTopMat: topMat,
            col,
            row,
            side,
            isBridge: false,
            isPed,
            targetY: 0,
          });
        }
      }
    }
  }

  _buildStormWall() {
    // Opaque billowing 3D cloud/storm curtain hiding opponent fort during BUILD phase
    this.stormWall = new THREE.Group();
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0xdff4ff,
      emissive: 0x9bd7ff,
      emissiveIntensity: 0.38,
      roughness: 0.9,
      transparent: true,
      opacity: 0.96,
    });
    const slab = new THREE.Mesh(new THREE.BoxGeometry(1.4, 14, ISLAND_ROWS + 12), wallMat);
    slab.position.set(BRIDGE_CENTER_X, 4.5, WORLD_CENTER_Z);
    this.stormWall.add(slab);

    // Fluffy cloud puffs along the curtain
    for (let z = -3; z <= ISLAND_ROWS + 3; z += 1.6) {
      for (let y = 0; y <= 6; y += 2.2) {
        const puff = new THREE.Mesh(
          new THREE.BoxGeometry(2.1 + Math.random() * 0.8, 2.0 + Math.random() * 0.7, 2.0 + Math.random() * 0.6),
          wallMat
        );
        puff.position.set(
          BRIDGE_CENTER_X + (Math.random() - 0.5) * 1.4,
          y + Math.random() * 0.6,
          z + (Math.random() - 0.5) * 0.5
        );
        this.stormWall.add(puff);
      }
    }
    this.scene.add(this.stormWall);
  }

  _buildPlayersAndChickens() {
    this.entityGroup = new THREE.Group();
    this.scene.add(this.entityGroup);

    this.playerRigs = [
      buildHeroRig(0x2d7ff9, 0x38bdf8, false), // Side 0: Blue Team
      buildHeroRig(0xff595e, 0xff9f1c, true), // Side 1: Coral Team
    ];
    for (const rig of this.playerRigs) {
      this.scene.add(rig.root);
      this.scene.add(rig.shadow);
    }

    this.chickenMeshes = [buildRubberChickenMesh(), buildRubberChickenMesh()];
    for (const ch of this.chickenMeshes) {
      this.scene.add(ch);
    }
  }

  _buildGhostPreview() {
    this.ghostMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.02, 1.02, 1.02),
      new THREE.MeshBasicMaterial({
        color: 0x38ef7d,
        transparent: true,
        opacity: 0.42,
        wireframe: false,
      })
    );
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1.03, 1.03, 1.03)),
      new THREE.LineBasicMaterial({ color: 0xffffff })
    );
    this.ghostMesh.add(edges);
    this.ghostMesh.visible = false;
    this.scene.add(this.ghostMesh);
  }

  _buildPopLayer() {
    this.popLayer = document.createElement('div');
    this.popLayer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:18;overflow:hidden;';
    document.body.appendChild(this.popLayer);
  }

  _createPlayerState(side) {
    const sp = getSpawnPos(side);
    return {
      side,
      x: sp.x / TILE_SIZE,
      y: 0,
      z: sp.y / TILE_SIZE,
      vx: 0,
      vy: 0,
      vz: 0,
      grounded: true,
      yaw: side === 0 ? Math.PI / 2 : -Math.PI / 2,
      weapon: 'plunger',
      ammo: Infinity,
      fireCooldown: 0,
      dashCooldown: 0,
      dashTimer: 0,
      dashDirX: 0,
      dashDirZ: 0,
      scrap: START_SCRAP,
      kos: 0,
      bigHeadTimer: 0,
      slipTimer: 0,
      invulnTimer: 0,
      swingTimer: 0,
      falling: false,
      fallTimer: 0,
      respawnTimer: 0,
      carryingChicken: -1,
      walkAnim: 0,
      squash: 1,
      netTargetX: sp.x / TILE_SIZE,
      netTargetY: 0,
      netTargetZ: sp.y / TILE_SIZE,
      netTargetYaw: side === 0 ? Math.PI / 2 : -Math.PI / 2,
      hasNetTarget: false,
      aiTimer: 0,
      aiGoalX: sp.x / TILE_SIZE,
      aiGoalZ: sp.y / TILE_SIZE,
      aiSteerSide: 1,
      aiSteerTimer: 0,
      slimeSfxTimer: 0,
    };
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  startLoop() {
    if (this._rafId !== null) return;
    this._lastFrameTime = performance.now();
    this._rafId = requestAnimationFrame(this._boundLoop);
  }

  stopLoop() {
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
  }

  resize() {
    if (!this.canvas) return;
    const w = this.canvas.clientWidth || window.innerWidth || 844;
    const h = this.canvas.clientHeight || window.innerHeight || 390;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  returnToLobby() {
    this._resetMatchState();
    this.phase = MATCH_PHASES.LOBBY;
    this.stormWall.visible = false;
    this.ghostMesh.visible = false;
    this._setCrosshairVisible(false);
    this._setBridgeVisible(true, 0);
    this._resetTerrainPositions();
    this.onPhaseChange(this.phase);
    this._emitHud();
  }

  startSoloMatch() {
    this.mode = 'solo';
    this.isHost = true;
    this.localSide = 0;
    this._beginMatch();
  }

  startMultiMatch({ role } = {}) {
    this.mode = 'multi';
    this.isHost = role === 'host';
    this.localSide = role === 'host' ? 0 : 1;
    this._beginMatch();
  }

  _beginMatch() {
    this._resetMatchState();
    this.phase = MATCH_PHASES.BUILD;
    this.phaseDuration = BUILD_DURATION;
    this.timeLeft = BUILD_DURATION;
    this.camYaw = this.localSide === 0 ? Math.PI / 2 : -Math.PI / 2;
    this.camPitch = 0.44;
    this.stormWall.visible = true;
    this._setBridgeVisible(false, 0);
    this._setCrosshairVisible(false);

    // Spawn initial glowing scrap cubes
    for (let i = 0; i < SCRAP_INITIAL_COUNT; i++) {
      this._spawnScrapOnIsland(this.localSide);
      if (this.mode === 'solo') this._spawnScrapOnIsland(1);
    }

    this.onPhaseChange(this.phase);
    this._emitHud();
  }

  _resetMatchState() {
    // Clear dynamic blocks
    for (const blk of this.blocks.values()) {
      if (blk.mesh) this.entityGroup.remove(blk.mesh);
    }
    this.blocks.clear();

    // Clear scrap, crates, projectiles, peels, particles, pop texts
    for (const s of this.scrapItems) if (s.mesh) this.entityGroup.remove(s.mesh);
    this.scrapItems = [];
    for (const c of this.crates) if (c.mesh) this.entityGroup.remove(c.mesh);
    this.crates = [];
    for (const pr of this.projectiles) if (pr.mesh) this.entityGroup.remove(pr.mesh);
    this.projectiles = [];
    for (const pe of this.peels) if (pe.mesh) this.entityGroup.remove(pe.mesh);
    this.peels = [];
    for (const pt of this.particles) if (pt.mesh) this.entityGroup.remove(pt.mesh);
    this.particles = [];
    for (const pop of this.popTexts) if (pop.el?.parentNode) pop.el.parentNode.removeChild(pop.el);
    this.popTexts = [];

    this.players = [this._createPlayerState(0), this._createPlayerState(1)];
    this.chickens = [0, 1].map((side) => {
      const ped = getPedestalTile(side);
      return {
        side,
        x: ped.col + 0.5,
        y: 0,
        z: ped.row + 0.5,
        state: 'pedestal', // 'pedestal' | 'carried' | 'dropped'
        carrier: -1,
        dropTimer: 0,
      };
    });

    // Attach chickens back to scene root
    for (let i = 0; i < 2; i++) {
      this.scene.add(this.chickenMeshes[i]);
    }

    this.matchElapsed = 0;
    this.shrinkLevel = 0;
    this.shrinkWarn = false;
    this.activeMutator = null;
    this.mutatorTimeLeft = 0;
    this.nextMutatorTimer = MUTATOR_INTERVAL;
    this.scrapTimer = SCRAP_SPAWN_INTERVAL;
    this.crateTimer = CRATE_SPAWN_INTERVAL;
    this.netSyncTimer = 0;
    this.countdownLastSec = 0;
    this.shakeTime = 0;
    this.shakePower = 0;
    this.hitstopTimer = 0;
    this.removeMode = false;
    this._lastWinnerSent = false;
    this._resetTerrainPositions();
    this._updateTerrainMutatorMaterials();
  }

  _resetTerrainPositions() {
    for (const t of this.tileMeshes.values()) {
      t.group.position.set(t.col + 0.5, 0, t.row + 0.5);
      t.group.rotation.set(0, 0, 0);
      t.targetY = 0;
      t.fell = false;
      t.group.visible = t.isBridge ? this.phase !== MATCH_PHASES.BUILD : true;
    }
  }

  _setBridgeVisible(visible, dropOffset = 0) {
    for (const t of this.tileMeshes.values()) {
      if (!t.isBridge) continue;
      t.group.visible = visible;
      if (visible) {
        t.group.position.y = dropOffset;
      }
    }
  }

  _setCrosshairVisible(visible) {
    const el = document.getElementById('crosshair');
    if (el) el.classList.toggle('hidden', !visible);
  }

  setInput(inputObj = {}) {
    this.input.moveX = clamp(Number(inputObj.moveX) || 0, -1, 1);
    this.input.moveY = clamp(Number(inputObj.moveY) || 0, -1, 1);
    this.input.fireHeld = Boolean(inputObj.fireHeld);
    if (typeof inputObj.camTurn === 'number') {
      this.input.camTurn = clamp(inputObj.camTurn, -1, 1);
    }
  }

  rotateCamera(dYaw, dPitch = 0) {
    this.camYaw = normAngle(this.camYaw + dYaw);
    this.camPitch = clamp(this.camPitch + dPitch, 0.16, 0.85);
  }

  setSelectedBlock(blockId) {
    if (BLOCKS[blockId]) {
      this.selectedBlock = blockId;
      this.removeMode = false;
      this._emitHud();
    }
  }

  setRemoveMode(val) {
    this.removeMode = Boolean(val);
    this._emitHud();
    return this.removeMode;
  }

  toggleRemoveMode() {
    this.removeMode = !this.removeMode;
    this._emitHud();
    return this.removeMode;
  }

  triggerJump() {
    if (this.phase !== MATCH_PHASES.BUILD && this.phase !== MATCH_PHASES.BRAWL) return;
    const p = this.players[this.localSide];
    if (!p || p.falling || p.respawnTimer > 0) return;
    if (p.grounded) {
      const lowGrav = this.activeMutator?.id === 'low_gravity';
      p.vy = lowGrav ? JUMP_VELOCITY * 1.28 : JUMP_VELOCITY;
      p.grounded = false;
      p.squash = 1.28;
      this.sfx?.boing?.();
      this._spawnBurst(p.x, p.y + 0.1, p.z, 0xffffff, 5, 2.2);
    }
  }

  triggerDash() {
    if (this.phase !== MATCH_PHASES.BRAWL) return;
    const p = this.players[this.localSide];
    if (!p || p.falling || p.respawnTimer > 0 || p.dashCooldown > 0) return;
    const moveWorld = this._inputToWorldDir(this.input.moveX, this.input.moveY);
    let dx = moveWorld.x;
    let dz = moveWorld.z;
    if (Math.hypot(dx, dz) < 0.1) {
      dx = Math.sin(this.camYaw);
      dz = Math.cos(this.camYaw);
    }
    const len = Math.max(0.001, Math.hypot(dx, dz));
    p.dashDirX = dx / len;
    p.dashDirZ = dz / len;
    p.dashTimer = DASH_DURATION;
    p.dashCooldown = DASH_COOLDOWN;
    p.squash = 1.25;
    this.sfx?.whoosh?.();
    this._spawnBurst(p.x, p.y + 0.5, p.z, 0x38bdf8, 8, 3.8);
  }

  triggerBuildAction() {
    if (this.phase !== MATCH_PHASES.BUILD) return;
    const target = this._getBuildTarget();
    if (!target) return;
    this._applyBuildOrRemove(target.col, target.row, target.level);
  }

  triggerFire() {
    if (this.phase !== MATCH_PHASES.BRAWL) return;
    const p = this.players[this.localSide];
    if (!p || p.falling || p.respawnTimer > 0) return;
    this._tryFireWeapon(p, true);
  }

  handleCanvasTap(clientX, clientY) {
    if (this.phase === MATCH_PHASES.BRAWL) {
      this.triggerFire();
      return;
    }
    if (this.phase !== MATCH_PHASES.BUILD) return;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this._ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this._ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this._raycaster.setFromCamera(this._ndc, this.camera);

    const targets = [...this.raycastTargets];
    for (const blk of this.blocks.values()) {
      if (blk.mesh && blk.owner === this.localSide) targets.push(blk.mesh);
    }
    const hits = this._raycaster.intersectObjects(targets, false);
    if (!hits.length) return;
    const hit = hits[0];
    const blkInfo = hit.object.userData.blockInfo;
    if (blkInfo) {
      if (this.removeMode) {
        this._applyBuildOrRemove(blkInfo.col, blkInfo.row, blkInfo.level);
      } else {
        const n = hit.face?.normal || new THREE.Vector3(0, 1, 0);
        const tc = blkInfo.col + Math.round(n.x);
        const tr = blkInfo.row + Math.round(n.z);
        const tl = blkInfo.level + Math.round(n.y);
        this._applyBuildOrRemove(tc, tr, tl);
      }
      return;
    }
    const tileInfo = hit.object.userData.tileInfo;
    if (tileInfo && !tileInfo.isBridge) {
      this._applyBuildOrRemove(tileInfo.col, tileInfo.row, 0);
    }
  }

  getStateSnapshot() {
    return {
      phase: this.phase,
      timeLeft: this.timeLeft,
      mode: this.mode,
      localSide: this.localSide,
      scrap: this.players[this.localSide]?.scrap ?? 0,
      myKos: this.players[this.localSide]?.kos ?? 0,
      oppKos: this.players[1 - this.localSide]?.kos ?? 0,
      blockCount: this.blocks.size,
      players: this.players.map((p) => ({
        side: p.side,
        x: p.x,
        y: p.y,
        z: p.z,
        weapon: p.weapon,
        kos: p.kos,
        scrap: p.scrap,
      })),
      activeMutator: this.activeMutator,
    };
  }

  // ---------------------------------------------------------------------------
  // Main Loop & Simulation
  // ---------------------------------------------------------------------------

  _loop(ts) {
    this._rafId = requestAnimationFrame(this._boundLoop);
    const rawDt = (ts - this._lastFrameTime) / 1000;
    this._lastFrameTime = ts;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.elapsed += dt;

    this._updateClouds(dt);

    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
      this._renderScene();
      return;
    }

    if (this.phase === MATCH_PHASES.LOBBY) {
      this._updateLobbyAnim(dt);
    } else if (this.phase === MATCH_PHASES.BUILD) {
      this._updateBuild(dt);
    } else if (this.phase === MATCH_PHASES.REVEAL) {
      this._updateReveal(dt);
    } else if (this.phase === MATCH_PHASES.BRAWL) {
      this._updateBrawl(dt);
    } else if (this.phase === MATCH_PHASES.GAME_OVER) {
      this._updateParticles(dt);
      this._updatePopTexts(dt);
    }

    this._syncPlayerVisuals(dt);
    this._syncChickenVisuals(dt);
    this._updateCamera(dt);
    this._renderScene();

    // Throttled HUD updates
    this.hudTimer += dt;
    if (this.hudTimer >= 0.08) {
      this.hudTimer = 0;
      this._emitHud();
    }

    // Multiplayer ~20Hz position sync
    if (this.mode === 'multi' && (this.phase === MATCH_PHASES.BUILD || this.phase === MATCH_PHASES.BRAWL || this.phase === MATCH_PHASES.REVEAL)) {
      this.netSyncTimer += dt;
      if (this.netSyncTimer >= 1 / NET_SYNC_HZ) {
        this.netSyncTimer = 0;
        this._sendSyncPos();
      }
    }
  }

  _updateClouds(dt) {
    for (const c of this.clouds) {
      c.position.x += c.userData.speed * dt;
      if (c.position.x > TOTAL_COLS + 18) c.position.x = -18;
    }
  }

  _updateLobbyAnim() {
    for (let i = 0; i < 2; i++) {
      const p = this.players[i];
      p.walkAnim += 0.06;
      const rig = this.playerRigs[i];
      rig.armLPivot.rotation.x = -2.3 + Math.sin(this.elapsed * 5 + i) * 0.45;
      rig.armRPivot.rotation.x = -0.35 + Math.cos(this.elapsed * 3 + i) * 0.15;
    }
  }

  _updateBuild(dt) {
    if (this.input.camTurn !== 0) {
      this.rotateCamera(this.input.camTurn * dt * 2.1, 0);
    }
    this.matchElapsed += dt;

    if (this.isHost) {
      this.timeLeft = Math.max(0, this.timeLeft - dt);
      const sec = Math.ceil(this.timeLeft);
      if (sec <= 5 && sec > 0 && sec !== this.countdownLastSec) {
        this.countdownLastSec = sec;
        this.sfx?.beep?.(1 + (5 - sec) * 0.12);
      }
      if (this.timeLeft <= 0) {
        this._enterRevealPhase(true);
        return;
      }
    }

    // Spawn scrap cubes
    this.scrapTimer -= dt;
    if (this.scrapTimer <= 0) {
      this.scrapTimer = SCRAP_SPAWN_INTERVAL;
      this._spawnScrapOnIsland(this.localSide);
      if (this.mode === 'solo') this._spawnScrapOnIsland(1);
    }

    this._updateLocalPlayer(dt);
    if (this.mode === 'solo') {
      this._updateBotBuild(this.players[1], dt);
    } else {
      this._lerpRemotePlayer(this.players[1 - this.localSide], dt);
    }
    this._updateScrap(dt);
    this._updateGhostPreview();
    this._updateParticles(dt);
    this._updatePopTexts(dt);
  }

  _enterRevealPhase(broadcast = false) {
    this.phase = MATCH_PHASES.REVEAL;
    this.phaseDuration = REVEAL_DURATION;
    this.timeLeft = REVEAL_DURATION;
    this.ghostMesh.visible = false;
    this.sfx?.horn?.();
    this._setBridgeVisible(true, 6);
    this._emitHud();
    this.onPhaseChange(this.phase);

    if (this.mode === 'multi') {
      if (broadcast) {
        this.onNetSend(MSG.PHASE_CHANGE, { phase: MATCH_PHASES.REVEAL, timeLeft: this.timeLeft });
      }
      this._sendBuildSnapshot();
    }
  }

  _updateReveal(dt) {
    if (this.isHost) {
      this.timeLeft = Math.max(0, this.timeLeft - dt);
      if (this.timeLeft <= 0) {
        this._enterBrawlPhase(true);
        return;
      }
    }

    // Animate bridge slamming down & storm wall parting!
    const progress = clamp(1 - this.timeLeft / REVEAL_DURATION, 0, 1);
    const slamEase = 1 - Math.pow(1 - Math.min(1, progress * 1.6), 3);
    for (const t of this.tileMeshes.values()) {
      if (t.isBridge) {
        t.group.position.y = (1 - slamEase) * 8;
      }
    }
    this.stormWall.position.y = progress * 18;
    if (progress > 0.85) this.stormWall.visible = false;

    this._updateParticles(dt);
    this._updatePopTexts(dt);
  }

  _enterBrawlPhase(broadcast = false) {
    this.phase = MATCH_PHASES.BRAWL;
    this.phaseDuration = BRAWL_DURATION;
    this.timeLeft = BRAWL_DURATION;
    this.stormWall.visible = false;
    this._setBridgeVisible(true, 0);
    this._setCrosshairVisible(true);
    this.camYaw = this.localSide === 0 ? Math.PI / 2 : -Math.PI / 2;
    this.camPitch = 0.36;

    // Remove remaining scrap cubes cleanly
    for (const s of this.scrapItems) if (s.mesh) this.entityGroup.remove(s.mesh);
    this.scrapItems = [];

    // Immediately drop one welcome Mystery Crate on the bridge!
    if (this.isHost) {
      this._spawnCrate();
    }

    this.onPhaseChange(this.phase);
    this._emitHud();
    if (broadcast && this.mode === 'multi') {
      this.onNetSend(MSG.PHASE_CHANGE, { phase: MATCH_PHASES.BRAWL, timeLeft: this.timeLeft });
    }
  }

  _updateBrawl(dt) {
    if (this.input.camTurn !== 0) {
      this.rotateCamera(this.input.camTurn * dt * 2.35, 0);
    }
    this.matchElapsed += dt;

    if (this.isHost) {
      this.timeLeft = Math.max(0, this.timeLeft - dt);
      const sec = Math.ceil(this.timeLeft);
      if (sec <= 5 && sec > 0 && sec !== this.countdownLastSec) {
        this.countdownLastSec = sec;
        this.sfx?.beep?.(1 + (5 - sec) * 0.14);
      }

      // Mutator cycle (every 20s for 10s)
      if (this.activeMutator) {
        this.mutatorTimeLeft -= dt;
        if (this.mutatorTimeLeft <= 0) {
          this.activeMutator = null;
          this.mutatorTimeLeft = 0;
          this.shrinkWarn = false;
          this._updateTerrainMutatorMaterials();
          if (this.mode === 'multi') this.onNetSend(MSG.MUTATOR, { mutator: null, duration: 0 });
        } else if (this.activeMutator.id === 'shrinking_island') {
          this.shrinkWarn = this.mutatorTimeLeft > 5;
          const targetLvl = this.mutatorTimeLeft <= 5 ? Math.min(2, this.shrinkLevel + 1) : this.shrinkLevel;
          if (targetLvl !== this.shrinkLevel && this.mutatorTimeLeft <= 5) {
            this.shrinkLevel = targetLvl;
            this._triggerShrinkFall();
          }
          this._updateTerrainMutatorMaterials();
        }
      } else {
        this.nextMutatorTimer -= dt;
        if (this.nextMutatorTimer <= 0) {
          this.nextMutatorTimer = MUTATOR_INTERVAL;
          const mut = MUTATORS[Math.floor(Math.random() * MUTATORS.length)];
          this._activateMutator(mut, MUTATOR_DURATION, true);
        }
      }

      // Mystery crate drop every 15s
      this.crateTimer -= dt;
      if (this.crateTimer <= 0) {
        this.crateTimer = CRATE_SPAWN_INTERVAL;
        this._spawnCrate();
      }

      if (this.timeLeft <= 0) {
        const myP = this.players[this.localSide];
        const oppP = this.players[1 - this.localSide];
        let winnerSide = this.localSide;
        if (oppP.kos > myP.kos) winnerSide = 1 - this.localSide;
        else if (oppP.kos === myP.kos && oppP.carryingChicken >= 0 && myP.carryingChicken < 0) winnerSide = 1 - this.localSide;
        this._finishMatch(winnerSide, 'timeout');
        return;
      }
    }

    this._updateLocalPlayer(dt);
    if (this.mode === 'solo') {
      this._updateBotBrawl(this.players[1], dt);
    } else {
      this._lerpRemotePlayer(this.players[1 - this.localSide], dt);
    }

    this._updateCrates(dt);
    this._updateProjectiles(dt);
    this._updatePeels(dt);
    this._updateChickens(dt);
    this._updateFallingTiles(dt);
    this._updateTrapdoors(dt);
    this._updateParticles(dt);
    this._updatePopTexts(dt);

    // Hold-to-fire rapid fire!
    if (this.input.fireHeld) {
      this.triggerFire();
    }
  }

  _activateMutator(mut, duration, broadcast = false) {
    this.activeMutator = mut;
    this.mutatorTimeLeft = duration;
    this.shrinkWarn = mut?.id === 'shrinking_island';
    this.sfx?.mutatorAlert?.();
    this._updateTerrainMutatorMaterials();
    if (broadcast && this.mode === 'multi') {
      this.onNetSend(MSG.MUTATOR, { mutator: mut, duration });
    }
  }

  _triggerShrinkFall() {
    for (const t of this.tileMeshes.values()) {
      if (t.isBridge || t.fell) continue;
      if (!isTileWalkableBase(t.col, t.row, this.phase, this.shrinkLevel)) {
        t.fell = true;
        this.fallingTiles.push({ tile: t, vy: -1 });
      }
    }
    this._addShake(0.35, 0.45);
  }

  _updateFallingTiles(dt) {
    for (let i = this.fallingTiles.length - 1; i >= 0; i--) {
      const f = this.fallingTiles[i];
      f.vy -= GRAVITY * 0.7 * dt;
      f.tile.group.position.y += f.vy * dt;
      f.tile.group.rotation.x += dt * 1.1;
      if (f.tile.group.position.y < -18) {
        f.tile.group.visible = false;
        this.fallingTiles.splice(i, 1);
      }
    }
  }

  _updateTerrainMutatorMaterials() {
    const isIce = this.activeMutator?.id === 'slippery_ice';
    for (const t of this.tileMeshes.values()) {
      if (t.isBridge || t.isPed || !t.baseMats) continue;
      let topMat = isIce ? this.iceTopMat : t.defaultTopMat;
      if (this.shrinkWarn && !isTileWalkableBase(t.col, t.row, this.phase, this.shrinkLevel + 1)) {
        topMat = this.warnTopMat;
      }
      t.baseMats[2] = topMat;
    }
  }

  // ---------------------------------------------------------------------------
  // Building & Voxel Block Mechanics
  // ---------------------------------------------------------------------------

  _getBuildTarget() {
    const p = this.players[this.localSide];
    if (!p) return null;
    const fx = Math.sin(this.camYaw);
    const fz = Math.cos(this.camYaw);
    const col = Math.floor(p.x + fx * 1.35);
    const row = Math.floor(p.z + fz * 1.35);
    if (!isTileOnIsland(col, row, this.localSide)) return null;

    if (this.removeMode) {
      for (let lv = MAX_BUILD_HEIGHT - 1; lv >= 0; lv--) {
        if (this.blocks.has(bKey(col, row, lv))) return { col, row, level: lv };
      }
      return null;
    }
    // Find lowest empty stack slot up to MAX_BUILD_HEIGHT
    for (let lv = 0; lv < MAX_BUILD_HEIGHT; lv++) {
      if (!this.blocks.has(bKey(col, row, lv))) return { col, row, level: lv };
    }
    return null;
  }

  _canPlaceBlockAt(side, col, row, level, type) {
    if (level < 0 || level >= MAX_BUILD_HEIGHT) return false;
    if (!isTileOnIsland(col, row, side)) return false;
    const ped = getPedestalTile(side);
    if (col === ped.col && row === ped.row) return false;
    if (this.blocks.has(bKey(col, row, level))) return false;
    const def = BLOCKS[type];
    if (!def) return false;
    if (this.players[side].scrap < def.cost) return false;
    // Prevent placing directly inside player's body cube
    const p = this.players[side];
    if (def.solid) {
      const overlapX = Math.abs(p.x - (col + 0.5)) < 0.72;
      const overlapZ = Math.abs(p.z - (row + 0.5)) < 0.72;
      const overlapY = p.y < level + 0.9 && p.y + PLAYER_HEIGHT > level + 0.1;
      if (overlapX && overlapZ && overlapY) return false;
    }
    return true;
  }

  _updateGhostPreview() {
    if (this.phase !== MATCH_PHASES.BUILD) {
      this.ghostMesh.visible = false;
      return;
    }
    const target = this._getBuildTarget();
    if (!target) {
      this.ghostMesh.visible = false;
      return;
    }
    const { col, row, level } = target;
    this.ghostMesh.visible = true;
    this.ghostMesh.position.set(col + 0.5, level + 0.5, row + 0.5);
    const valid = this.removeMode
      ? this.blocks.has(bKey(col, row, level))
      : this._canPlaceBlockAt(this.localSide, col, row, level, this.selectedBlock);
    this.ghostMesh.material.color.setHex(
      this.removeMode ? 0xff4d6d : valid ? 0x38ef7d : 0xff4d6d
    );
  }

  _applyBuildOrRemove(col, row, level) {
    const p = this.players[this.localSide];
    const key = bKey(col, row, level);

    if (this.removeMode) {
      const blk = this.blocks.get(key);
      if (!blk || blk.owner !== this.localSide) return;
      const refund = Math.max(1, Math.floor((BLOCKS[blk.type]?.cost || 1) * 0.5));
      p.scrap += refund;
      this._removeBlock(key, true);
      this._spawnPopText(col + 0.5, level + 1.1, row + 0.5, `+${refund}`, '#ffe047');
      this.sfx?.breakBlock?.();
      if (this.mode === 'multi') {
        this.onNetSend(MSG.BLOCK_UPDATE, { action: 'remove', col, row, level });
      }
      this._emitHud();
      return;
    }

    const type = this.selectedBlock;
    if (!this._canPlaceBlockAt(this.localSide, col, row, level, type)) return;
    p.scrap -= BLOCKS[type].cost;
    this._placeBlock(col, row, level, type, this.localSide);
    this._spawnBurst(col + 0.5, level + 0.5, row + 0.5, BLOCKS[type].color, 7, 3.2);
    this._spawnPopText(col + 0.5, level + 1.2, row + 0.5, BLOCKS[type].shortName, '#ffffff');
    this.sfx?.placeBlock?.();
    if (this.mode === 'multi') {
      this.onNetSend(MSG.BLOCK_UPDATE, { action: 'place', col, row, level, blockType: type, owner: this.localSide });
    }
    this._emitHud();
  }

  _placeBlock(col, row, level, type, owner) {
    const key = bKey(col, row, level);
    const old = this.blocks.get(key);
    if (old?.mesh) this.entityGroup.remove(old.mesh);

    const def = BLOCKS[type] || BLOCKS.cardboard;
    const isOwnerView = owner === this.localSide;
    let mesh;

    if (type === 'trapdoor') {
      // Flush sneaky floor trapdoor! Identical to grass for opponent!
      mesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.99, 0.14, 0.99),
        isOwnerView ? this.blockMats.trapdoorOwner : this.blockMats.trapdoorEnemy
      );
      mesh.position.set(col + 0.5, level + 0.03, row + 0.5);
    } else if (type === 'slime') {
      mesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.98, 0.24, 0.98),
        this.blockMats.slime
      );
      mesh.position.set(col + 0.5, level + 0.12, row + 0.5);
    } else if (type === 'spring') {
      mesh = new THREE.Group();
      const base = new THREE.Mesh(
        new THREE.BoxGeometry(0.88, 0.12, 0.88),
        new THREE.MeshStandardMaterial({ color: 0x3f4756 })
      );
      base.position.y = 0.06;
      const coil = new THREE.Mesh(
        new THREE.CylinderGeometry(0.26, 0.26, 0.22, 8),
        new THREE.MeshStandardMaterial({ color: 0xffd23f, metalness: 0.4 })
      );
      coil.position.y = 0.22;
      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(0.9, 0.12, 0.9),
        this.blockMats.springTop
      );
      cap.position.y = 0.36;
      mesh.add(base, coil, cap);
      mesh.position.set(col + 0.5, level, row + 0.5);
    } else {
      mesh = new THREE.Mesh(this.blockGeo, this.blockMats[type] || this.blockMats.cardboard);
      mesh.position.set(col + 0.5, level + 0.5, row + 0.5);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }

    mesh.userData.blockInfo = { col, row, level, key };
    this.entityGroup.add(mesh);

    this.blocks.set(key, {
      key,
      col,
      row,
      level,
      type,
      owner,
      hp: def.maxHp,
      maxHp: def.maxHp,
      trapState: 'closed', // 'closed' | 'open'
      trapTimer: 0,
      mesh,
    });
  }

  _removeBlock(key, withBurst = false) {
    const blk = this.blocks.get(key);
    if (!blk) return;
    if (withBurst) {
      this._spawnBurst(blk.col + 0.5, blk.level + 0.5, blk.row + 0.5, BLOCKS[blk.type]?.color || 0xd49a5a, 10, 4.5);
    }
    if (blk.mesh) this.entityGroup.remove(blk.mesh);
    this.blocks.delete(key);
  }

  _damageBlock(blk, dmg, broadcast = true) {
    if (!blk || blk.type === 'trapdoor') return;
    blk.hp -= dmg;
    if (blk.mesh) {
      blk.mesh.scale.set(1.12, 0.88, 1.12);
      setTimeout(() => {
        if (blk.mesh) blk.mesh.scale.set(1, 1, 1);
      }, 90);
    }
    if (blk.hp <= 0) {
      this._removeBlock(blk.key, true);
      this.sfx?.breakBlock?.();
      if (broadcast && this.mode === 'multi') {
        this.onNetSend(MSG.BLOCK_UPDATE, { action: 'remove', col: blk.col, row: blk.row, level: blk.level });
      }
    }
  }

  _updateTrapdoors(dt) {
    for (const blk of [...this.blocks.values()]) {
      if (blk.type !== 'trapdoor' || blk.trapState !== 'open') continue;
      blk.trapTimer -= dt;
      if (blk.trapTimer <= 0) {
        this._removeBlock(blk.key, false);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Movement, Jumping & Collision Physics (3D Voxel!)
  // ---------------------------------------------------------------------------

  _inputToWorldDir(ix, iy) {
    // Camera-relative Fortnite/Minecraft movement!
    const forwardX = Math.sin(this.camYaw);
    const forwardZ = Math.cos(this.camYaw);
    const rightX = -Math.cos(this.camYaw);
    const rightZ = Math.sin(this.camYaw);
    const x = rightX * ix + forwardX * -iy;
    const z = rightZ * ix + forwardZ * -iy;
    return { x, z };
  }

  _updateLocalPlayer(dt) {
    const p = this.players[this.localSide];
    const mv = this._inputToWorldDir(this.input.moveX, this.input.moveY);
    p.yaw = this.camYaw;
    this._applyPlayerPhysics(p, mv.x, mv.z, dt, true);
  }

  _applyPlayerPhysics(p, moveX, moveZ, dt, isLocal) {
    if (p.respawnTimer > 0) {
      p.respawnTimer -= dt;
      if (p.respawnTimer <= 0) {
        const sp = getSpawnPos(p.side);
        p.x = sp.x / TILE_SIZE;
        p.y = 0.6;
        p.z = sp.y / TILE_SIZE;
        p.vx = p.vy = p.vz = 0;
        p.falling = false;
        p.invulnTimer = 1.4;
      }
      return;
    }

    if (p.falling) {
      p.vy -= GRAVITY * dt;
      p.y += p.vy * dt;
      p.fallTimer -= dt;
      if (p.fallTimer <= 0) {
        p.falling = false;
        p.respawnTimer = RESPAWN_TIME;
      }
      return;
    }

    p.fireCooldown = Math.max(0, p.fireCooldown - dt);
    p.dashCooldown = Math.max(0, p.dashCooldown - dt);
    p.bigHeadTimer = Math.max(0, p.bigHeadTimer - dt);
    p.slipTimer = Math.max(0, p.slipTimer - dt);
    p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    p.swingTimer = Math.max(0, p.swingTimer - dt);
    p.slimeSfxTimer = Math.max(0, p.slimeSfxTimer - dt);
    p.squash += (1 - p.squash) * Math.min(1, dt * 14);

    // Check floor modifiers (slime, spring, trapdoor)
    const curCol = Math.floor(p.x);
    const curRow = Math.floor(p.z);
    let speedMult = 1;
    let onSlime = false;
    const floorBlk = this.blocks.get(bKey(curCol, curRow, Math.max(0, Math.floor(p.y + 0.05))));
    if (floorBlk && p.y <= floorBlk.level + 0.45) {
      if (floorBlk.type === 'slime' && floorBlk.owner !== p.side) {
        speedMult = 0.35;
        onSlime = true;
        if (p.slimeSfxTimer <= 0 && (Math.abs(moveX) > 0.1 || Math.abs(moveZ) > 0.1)) {
          p.slimeSfxTimer = 0.45;
          this.sfx?.squelch?.();
        }
      } else if (floorBlk.type === 'spring' && p.grounded) {
        const launchDirX = Math.sin(p.yaw);
        const launchDirZ = Math.cos(p.yaw);
        p.vx = launchDirX * 14;
        p.vz = launchDirZ * 14;
        p.vy = JUMP_VELOCITY * 1.45;
        p.grounded = false;
        p.squash = 1.4;
        this.sfx?.boing?.();
        this._spawnPopText(p.x, p.y + 1.6, p.z, 'YEET!', '#ffd23f');
      } else if (floorBlk.type === 'trapdoor' && floorBlk.owner !== p.side && this.phase === MATCH_PHASES.BRAWL) {
        floorBlk.trapState = 'open';
        floorBlk.trapTimer = 2.5;
        if (floorBlk.mesh) {
          floorBlk.mesh.rotation.x = Math.PI * 0.48;
          floorBlk.mesh.position.y -= 0.28;
        }
        this.sfx?.trapdoorFall?.();
        this._spawnPopText(p.x, p.y + 1.4, p.z, 'TRAP!', '#ff4d6d');
        this._triggerVoidFall(p);
        return;
      }
    }

    if (p.carryingChicken >= 0) speedMult *= 0.92;
    if (this.activeMutator?.id === 'turbo_speed') speedMult *= 1.55;

    const baseSpeed = PLAYER_BASE_SPEED * CFG_SPEED_SCALE * speedMult;
    const isIce = this.activeMutator?.id === 'slippery_ice';
    const isLowGrav = this.activeMutator?.id === 'low_gravity';

    if (p.dashTimer > 0) {
      p.dashTimer -= dt;
      p.vx = p.dashDirX * DASH_SPEED * CFG_SPEED_SCALE;
      p.vz = p.dashDirZ * DASH_SPEED * CFG_SPEED_SCALE;
    } else if (p.slipTimer > 0) {
      // Spinning banana peel slip!
      p.vx *= Math.pow(0.86, dt * 60);
      p.vz *= Math.pow(0.86, dt * 60);
    } else {
      const targetVx = moveX * baseSpeed;
      const targetVz = moveZ * baseSpeed;
      const accel = isIce ? 2.8 : isLowGrav ? 4.8 : onSlime ? 10 : 16;
      p.vx += (targetVx - p.vx) * Math.min(1, dt * accel);
      p.vz += (targetVz - p.vz) * Math.min(1, dt * accel);
    }

    // Horizontal step + solid voxel block collision & mattress bounce!
    const nextX = p.x + p.vx * dt;
    const nextZ = p.z + p.vz * dt;
    const hitX = this._findSolidBlockAt(nextX, p.y, p.z);
    if (hitX) {
      if (hitX.type === 'mattress') {
        p.vx = -Math.sign(p.vx || 1) * Math.max(8, Math.abs(p.vx) * 1.45);
        p.vy = Math.max(p.vy, 5.5);
        p.grounded = false;
        this.sfx?.boing?.();
        this._spawnPopText(hitX.col + 0.5, hitX.level + 1.3, hitX.row + 0.5, 'BOING!', '#ff74b7');
      } else {
        p.vx = 0;
      }
    } else {
      p.x = nextX;
    }

    const hitZ = this._findSolidBlockAt(p.x, p.y, nextZ);
    if (hitZ) {
      if (hitZ.type === 'mattress') {
        p.vz = -Math.sign(p.vz || 1) * Math.max(8, Math.abs(p.vz) * 1.45);
        p.vy = Math.max(p.vy, 5.5);
        p.grounded = false;
        this.sfx?.boing?.();
        this._spawnPopText(hitZ.col + 0.5, hitZ.level + 1.3, hitZ.row + 0.5, 'BOING!', '#ff74b7');
      } else {
        p.vz = 0;
      }
    } else {
      p.z = nextZ;
    }

    // Vertical gravity & landing on island or stacked voxel blocks!
    const grav = isLowGrav ? GRAVITY * 0.55 : GRAVITY;
    p.vy -= grav * dt;
    p.y += p.vy * dt;

    const supportY = this._getSupportHeight(p.x, p.y, p.z);
    if (supportY !== null && p.y <= supportY && p.vy <= 0) {
      p.y = supportY;
      p.vy = 0;
      if (!p.grounded) p.squash = 0.78;
      p.grounded = true;
    } else if (supportY === null || p.y > supportY + 0.06) {
      p.grounded = false;
    }

    // Keep player inside own island during BUILD
    if (this.phase === MATCH_PHASES.BUILD) {
      const minC = p.side === 0 ? 0.35 : ISLAND_COLS + BRIDGE_COLS + 0.35;
      const maxC = p.side === 0 ? ISLAND_COLS - 0.35 : TOTAL_COLS - 0.35;
      p.x = clamp(p.x, minC, maxC);
      p.z = clamp(p.z, 0.35, ISLAND_ROWS - 0.35);
      if (p.y < 0) {
        p.y = 0;
        p.vy = 0;
        p.grounded = true;
      }
    } else if (p.y < -1.8) {
      // Fell into the void!
      this._triggerVoidFall(p);
    }

    // Walk cycle animation
    const speed = Math.hypot(p.vx, p.vz);
    if (speed > 0.3 && p.grounded) p.walkAnim += dt * speed * 2.1;

    if (isLocal && p.slipTimer > 0 && Math.random() < dt * 8) {
      this._spawnBurst(p.x, p.y + 1.4, p.z, 0xffe047, 1, 1.5);
    }
  }

  _findSolidBlockAt(x, y, z) {
    const minC = Math.floor(x - PLAYER_HALF);
    const maxC = Math.floor(x + PLAYER_HALF);
    const minR = Math.floor(z - PLAYER_HALF);
    const maxR = Math.floor(z + PLAYER_HALF);
    for (let c = minC; c <= maxC; c++) {
      for (let r = minR; r <= maxR; r++) {
        for (let lv = 0; lv < MAX_BUILD_HEIGHT; lv++) {
          const blk = this.blocks.get(bKey(c, r, lv));
          if (!blk || !BLOCKS[blk.type]?.solid) continue;
          // Player can stand ON TOP of a block (y >= lv + 0.85)
          if (y < lv + 0.82 && y + PLAYER_HEIGHT > lv + 0.08) {
            return blk;
          }
        }
      }
    }
    return null;
  }

  _getSupportHeight(x, y, z) {
    let best = null;
    const col = Math.floor(x);
    const row = Math.floor(z);
    // Check base terrain under player footprint
    for (let ox = -1; ox <= 1; ox += 2) {
      for (let oz = -1; oz <= 1; oz += 2) {
        const tc = Math.floor(x + ox * (PLAYER_HALF * 0.6));
        const tr = Math.floor(z + oz * (PLAYER_HALF * 0.6));
        if (isTileWalkableBase(tc, tr, this.phase, this.shrinkLevel)) {
          best = 0;
        }
      }
    }
    // Check top of solid stacked blocks
    for (let lv = MAX_BUILD_HEIGHT - 1; lv >= 0; lv--) {
      const blk = this.blocks.get(bKey(col, row, lv));
      if (blk && BLOCKS[blk.type]?.solid && y >= lv + 0.72) {
        const top = lv + 1.0;
        if (best === null || top > best) best = top;
      }
    }
    return best;
  }

  _triggerVoidFall(p) {
    if (p.falling || p.respawnTimer > 0) return;
    p.falling = true;
    p.fallTimer = 0.65;
    p.vy = -5.5;
    this.sfx?.splashVoid?.();
    this._spawnPopText(p.x, Math.max(0.5, p.y + 1.2), p.z, 'SPLASH!', '#38bdf8');

    // Drop stolen chicken if carrying
    if (p.carryingChicken >= 0) {
      this._dropChicken(p.carryingChicken, clamp(p.x, 1, TOTAL_COLS - 1), clamp(p.z, 1, TOTAL_ROWS - 1));
      p.carryingChicken = -1;
    }

    const opp = this.players[1 - p.side];
    if (this.phase === MATCH_PHASES.BRAWL && opp) {
      opp.kos += 1;
      if (this.mode === 'multi' && p.side === this.localSide) {
        this.onNetSend(MSG.VOID_KO, { fallenSide: p.side, killerKos: opp.kos });
      }
      if (this.isHost && opp.kos >= VOID_KO_TO_WIN) {
        this._finishMatch(opp.side, 'void_ko');
      }
    }
    this._emitHud();
  }

  // ---------------------------------------------------------------------------
  // Scrap, Crates & Chickens
  // ---------------------------------------------------------------------------

  _spawnScrapOnIsland(side) {
    let count = 0;
    for (const s of this.scrapItems) if (s.side === side) count++;
    if (count >= MAX_SCRAP) return;
    const ped = getPedestalTile(side);
    const sp = getSpawnPos(side);
    const spX = sp.x / TILE_SIZE;
    const spZ = sp.y / TILE_SIZE;
    const baseCol = side === 0 ? 0 : ISLAND_COLS + BRIDGE_COLS;
    for (let i = 0; i < 24; i++) {
      const col = baseCol + Math.floor(Math.random() * ISLAND_COLS);
      const row = Math.floor(Math.random() * ISLAND_ROWS);
      if (col === ped.col && row === ped.row) continue;
      if (dist2(col + 0.5, row + 0.5, spX, spZ) < 1.65) continue;
      if (this.blocks.has(bKey(col, row, 0))) continue;
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.36, 0.36, 0.36),
        new THREE.MeshStandardMaterial({
          color: 0xffd23f,
          emissive: 0xffa600,
          emissiveIntensity: 0.48,
          roughness: 0.25,
          metalness: 0.35,
        })
      );
      mesh.position.set(col + 0.5, 0.48, row + 0.5);
      mesh.castShadow = true;
      this.entityGroup.add(mesh);
      this.scrapItems.push({ side, x: col + 0.5, z: row + 0.5, bob: Math.random() * 6, mesh });
      return;
    }
  }

  _updateScrap(dt) {
    for (let i = this.scrapItems.length - 1; i >= 0; i--) {
      const s = this.scrapItems[i];
      s.bob += dt * 4.2;
      s.mesh.rotation.y += dt * 2.4;
      s.mesh.position.y = 0.42 + Math.sin(s.bob) * 0.14;
      const p = this.players[s.side];
      if (!p) continue;
      const d = dist2(p.x, p.z, s.x, s.z);
      if (d < 1.9) {
        s.x += (p.x - s.x) * Math.min(1, dt * 8);
        s.z += (p.z - s.z) * Math.min(1, dt * 8);
        s.mesh.position.x = s.x;
        s.mesh.position.z = s.z;
      }
      if (d < 0.72) {
        p.scrap += 1;
        this.entityGroup.remove(s.mesh);
        this.scrapItems.splice(i, 1);
        if (p.side === this.localSide) {
          this.sfx?.scrapPickup?.();
          this._spawnPopText(p.x, p.y + 1.35, p.z, '+1', '#ffe047');
        }
      }
    }
  }

  _spawnCrate() {
    const col = ISLAND_COLS + 0.8 + Math.random() * (BRIDGE_COLS - 1.6);
    const row = BRIDGE_ROW_START + 0.6 + Math.random() * (BRIDGE_ROW_END - BRIDGE_ROW_START - 0.2);
    const weaponPool = WEAPON_LIST.filter((w) => w !== 'plunger');
    const weaponId = weaponPool[Math.floor(Math.random() * weaponPool.length)];
    const id = this._nextEntityId++;
    this._createCrateObj(id, col, row, weaponId);
    if (this.mode === 'multi') {
      this.onNetSend(MSG.CRATE_SPAWN, { id, col, row, weaponId });
    }
  }

  _createCrateObj(id, x, z, weaponId) {
    const g = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.75, 0.75), this.blockMats.crate);
    box.castShadow = true;
    g.add(box);
    // Cute voxel parachute
    const chute = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 0.25, 1.5),
      new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffd23f, emissiveIntensity: 0.15 })
    );
    chute.position.y = 1.4;
    g.add(chute);
    g.position.set(x, 8.5, z);
    this.entityGroup.add(g);
    this.crates.push({ id, x, y: 8.5, z, weaponId, landed: false, mesh: g, chute });
  }

  _updateCrates(dt) {
    for (let i = this.crates.length - 1; i >= 0; i--) {
      const c = this.crates[i];
      if (!c.landed) {
        c.y -= 3.8 * dt;
        if (c.y <= 0.45) {
          c.y = 0.45;
          c.landed = true;
          c.chute.visible = false;
        }
      } else {
        c.mesh.rotation.y += dt * 1.4;
      }
      c.mesh.position.set(c.x, c.y + (c.landed ? Math.sin(this.elapsed * 4 + c.id) * 0.1 : 0), c.z);

      if (!c.landed) continue;
      for (const p of this.players) {
        if (p.falling || p.respawnTimer > 0) continue;
        if (dist2(p.x, p.z, c.x, c.z) < 0.9 && Math.abs(p.y) < 1.2) {
          this._grantWeapon(p, c.weaponId);
          this.entityGroup.remove(c.mesh);
          this.crates.splice(i, 1);
          if (this.mode === 'multi' && p.side === this.localSide) {
            this.onNetSend(MSG.PICKUP_CRATE, { id: c.id, side: p.side, weaponId: c.weaponId });
          }
          break;
        }
      }
    }
  }

  _grantWeapon(p, weaponId) {
    const def = WEAPONS[weaponId];
    if (!def) return;
    p.weapon = weaponId;
    p.ammo = def.ammo;
    if (p.side === this.localSide) {
      this.sfx?.crateOpen?.();
      this._spawnPopText(p.x, p.y + 1.8, p.z, `${def.shortName}!`, def.color);
    }
    this._spawnBurst(p.x, p.y + 0.7, p.z, def.color, 10, 4);
    this._emitHud();
  }

  _updateChickens(dt) {
    for (const ch of this.chickens) {
      if (ch.state === 'dropped') {
        ch.dropTimer -= dt;
        if (ch.dropTimer <= 0) {
          this._returnChickenToPedestal(ch.side);
          continue;
        }
      }
      if (ch.state === 'carried') continue;

      const ownerPed = getPedestalTile(ch.side);
      for (const p of this.players) {
        if (p.falling || p.respawnTimer > 0) continue;
        if (dist2(p.x, p.z, ch.x, ch.z) < 0.9 && Math.abs(p.y - ch.y) < 1.3) {
          if (p.side === ch.side) {
            // Return own dropped chicken!
            if (ch.state === 'dropped') {
              this._returnChickenToPedestal(ch.side);
              this.sfx?.squeak?.();
              this._spawnPopText(p.x, p.y + 1.7, p.z, 'SAVED!', '#38ef7d');
            }
          } else if (p.carryingChicken < 0) {
            // Steal opponent's chicken!
            ch.state = 'carried';
            ch.carrier = p.side;
            p.carryingChicken = ch.side;
            this.sfx?.squeak?.();
            this._spawnPopText(p.x, p.y + 1.9, p.z, 'SQUEAK!', '#ffe047');
            if (this.mode === 'multi' && p.side === this.localSide) {
              this.onNetSend(MSG.CHICKEN_EVENT, { action: 'pickup', chickenSide: ch.side, bySide: p.side });
            }
          }
        }
      }
      // Also check chicken capture win!
      if (ch.state === 'pedestal') {
        ch.x = ownerPed.col + 0.5;
        ch.z = ownerPed.row + 0.5;
      }
    }

    // Check if either player brought stolen chicken back to home pedestal!
    for (const p of this.players) {
      if (p.carryingChicken < 0) continue;
      const myPed = getPedestalTile(p.side);
      if (dist2(p.x, p.z, myPed.col + 0.5, myPed.row + 0.5) < 1.05 && Math.abs(p.y) < 1.2) {
        if (this.isHost) {
          this._finishMatch(p.side, 'chicken');
        }
      }
    }
  }

  _dropChicken(side, x, z) {
    const ch = this.chickens[side];
    if (!ch) return;
    ch.state = 'dropped';
    ch.carrier = -1;
    ch.x = x;
    ch.y = 0;
    ch.z = z;
    ch.dropTimer = 6.0;
    this.scene.add(this.chickenMeshes[side]);
  }

  _returnChickenToPedestal(side) {
    const ch = this.chickens[side];
    const ped = getPedestalTile(side);
    if (!ch) return;
    ch.state = 'pedestal';
    ch.carrier = -1;
    ch.x = ped.col + 0.5;
    ch.y = 0;
    ch.z = ped.row + 0.5;
    this.scene.add(this.chickenMeshes[side]);
  }

  // ---------------------------------------------------------------------------
  // Weapons & Projectiles (All 5 Goofy 3D Weapons!)
  // ---------------------------------------------------------------------------

  _tryFireWeapon(p, isLocal) {
    if (p.fireCooldown > 0) return;
    const def = WEAPONS[p.weapon] || WEAPONS.plunger;
    p.fireCooldown = this.activeMutator?.id === 'turbo_speed' ? def.cooldown * 0.72 : def.cooldown;
    p.swingTimer = 0.25;

    let dirX = Math.sin(p.yaw);
    let dirZ = Math.cos(p.yaw);

    // Gentle mobile-friendly aim assist toward enemy within ~22° cone!
    const opp = this.players[1 - p.side];
    if (isLocal && opp && !opp.falling && opp.respawnTimer <= 0) {
      const toX = opp.x - p.x;
      const toZ = opp.z - p.z;
      const d = Math.hypot(toX, toZ);
      if (d > 0.5 && d < 16) {
        const dot = (toX / d) * dirX + (toZ / d) * dirZ;
        if (dot > 0.92) {
          dirX = toX / d;
          dirZ = toZ / d;
        }
      }
    }

    this._executeWeaponFire(p, p.weapon, dirX, dirZ, true);

    if (p.ammo !== Infinity && Number.isFinite(p.ammo)) {
      p.ammo -= 1;
      if (p.ammo <= 0) {
        p.weapon = 'plunger';
        p.ammo = Infinity;
      }
    }
    this._emitHud();
  }

  _executeWeaponFire(p, weaponId, dirX, dirZ, broadcast) {
    const def = WEAPONS[weaponId] || WEAPONS.plunger;
    const giant = this.activeMutator?.id === 'giant_projectiles';
    const scale = giant ? 2.2 : 1.0;

    if (broadcast && this.mode === 'multi' && p.side === this.localSide) {
      this.onNetSend(MSG.FIRE, { side: p.side, weaponId, x: p.x, y: p.y, z: p.z, dirX, dirZ });
    }

    if (weaponId === 'mallet') {
      this.sfx?.bonk?.();
      this._addShake(0.18, 0.28);
      this._spawnBurst(p.x + dirX * 1.3, p.y + 0.7, p.z + dirZ * 1.3, 0xff8fab, 8, 4);
      // Smash blocks in front!
      for (const blk of [...this.blocks.values()]) {
        const d = dist2(p.x + dirX * 1.0, p.z + dirZ * 1.0, blk.col + 0.5, blk.row + 0.5);
        if (d < 1.35 && Math.abs(blk.level - p.y) < 1.6) {
          this._damageBlock(blk, def.blockDamage || 2, p.side === this.localSide);
        }
      }
      // Launch rival!
      const opp = this.players[1 - p.side];
      if (opp && !opp.falling && opp.respawnTimer <= 0 && dist2(p.x + dirX * 0.9, p.z + dirZ * 0.9, opp.x, opp.z) < 1.65) {
        this._applyHit(opp, dirX, dirZ, def.knockback * CFG_SPEED_SCALE, weaponId, 0);
        this.hitstopTimer = 0.04;
        this._spawnPopText(opp.x, opp.y + 1.8, opp.z, 'BONK!', '#ff8fab');
      }
      return;
    }

    if (weaponId === 'tornado') {
      this.sfx?.whoosh?.();
      // Expanding cyan 3D wind ring projectile!
      const mesh = new THREE.Mesh(
        new THREE.TorusGeometry(0.55 * scale, 0.1 * scale, 8, 16),
        new THREE.MeshBasicMaterial({ color: 0x4cc9f0, transparent: true, opacity: 0.8 })
      );
      mesh.position.set(p.x + dirX * 0.8, p.y + 0.85, p.z + dirZ * 0.8);
      mesh.lookAt(mesh.position.x + dirX, mesh.position.y, mesh.position.z + dirZ);
      this.entityGroup.add(mesh);
      this.projectiles.push({
        owner: p.side,
        weaponId,
        x: p.x + dirX * 0.8,
        y: p.y + 0.85,
        z: p.z + dirZ * 0.8,
        vx: dirX * def.speed * CFG_SPEED_SCALE,
        vz: dirZ * def.speed * CFG_SPEED_SCALE,
        life: def.range / def.speed,
        radius: 0.95 * scale,
        knockback: def.knockback * CFG_SPEED_SCALE * (giant ? 1.5 : 1),
        mesh,
      });
      return;
    }

    // Plunger / Banana / Big-Head Ray projectile!
    let mesh;
    if (weaponId === 'plunger') {
      mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11 * scale, 0.18 * scale, 0.55 * scale, 8),
        new THREE.MeshStandardMaterial({ color: 0xff4d6d, emissive: 0xff4d6d, emissiveIntensity: 0.25 })
      );
      mesh.rotation.x = Math.PI / 2;
    } else if (weaponId === 'banana') {
      mesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.18 * scale, 0.2 * scale, 0.5 * scale),
        new THREE.MeshStandardMaterial({ color: 0xffe047, emissive: 0xffc300, emissiveIntensity: 0.2 })
      );
    } else {
      mesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.24 * scale, 10, 10),
        new THREE.MeshStandardMaterial({ color: 0xf72585, emissive: 0xe040fb, emissiveIntensity: 0.95 })
      );
    }

    if (weaponId === 'bighead') this.sfx?.squeak?.();
    else this.sfx?.pop?.();

    const startY = p.y + 0.88;
    mesh.position.set(p.x + dirX * 0.65, startY, p.z + dirZ * 0.65);
    this.entityGroup.add(mesh);
    this.projectiles.push({
      owner: p.side,
      weaponId,
      x: mesh.position.x,
      y: startY,
      z: mesh.position.z,
      vx: dirX * def.speed * CFG_SPEED_SCALE,
      vz: dirZ * def.speed * CFG_SPEED_SCALE,
      life: def.range / Math.max(1, def.speed),
      radius: (weaponId === 'bighead' ? 0.34 : 0.26) * scale,
      knockback: def.knockback * CFG_SPEED_SCALE * (giant ? 1.55 : 1),
      mesh,
    });
  }

  _updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.life -= dt;
      pr.x += pr.vx * dt;
      pr.z += pr.vz * dt;
      pr.mesh.position.set(pr.x, pr.y, pr.z);
      if (pr.weaponId === 'banana') pr.mesh.rotation.y += dt * 11;
      if (pr.weaponId === 'tornado') pr.mesh.scale.addScalar(dt * 2.2);

      let remove = pr.life <= 0;

      // Hit solid voxel blocks
      const hitBlk = this._findSolidBlockAt(pr.x, pr.y - 0.5, pr.z);
      if (!remove && hitBlk && pr.weaponId !== 'tornado') {
        if (hitBlk.type === 'mattress') {
          pr.vx = -pr.vx;
          pr.vz = -pr.vz;
          pr.owner = 1 - pr.owner;
          this.sfx?.boing?.();
          this._spawnPopText(pr.x, pr.y + 0.6, pr.z, 'BOING!', '#ff74b7');
        } else {
          this._damageBlock(hitBlk, 1, pr.owner === this.localSide);
          if (pr.weaponId === 'banana') this._spawnPeel(pr.x, pr.z);
          remove = true;
        }
      }

      // Hit rival player!
      const opp = this.players[1 - pr.owner];
      if (!remove && opp && !opp.falling && opp.respawnTimer <= 0 && opp.invulnTimer <= 0) {
        const hitRadius = opp.bigHeadTimer > 0 ? pr.radius + 0.72 : pr.radius + 0.42;
        if (dist2(pr.x, pr.z, opp.x, opp.z) < hitRadius && Math.abs(pr.y - (opp.y + 0.8)) < 1.35) {
          const sp = Math.max(0.01, Math.hypot(pr.vx, pr.vz));
          this._applyHit(opp, pr.vx / sp, pr.vz / sp, pr.knockback, pr.weaponId, 0);
          if (pr.weaponId === 'banana') this._spawnPeel(opp.x, opp.z);
          if (pr.weaponId === 'bighead') {
            this._spawnPopText(opp.x, opp.y + 2.1, opp.z, 'BIG HEAD!', '#e040fb');
          } else if (pr.weaponId === 'tornado') {
            this._spawnPopText(opp.x, opp.y + 1.8, opp.z, 'YEET!', '#4cc9f0');
          }
          if (pr.weaponId !== 'tornado') remove = true;
        }
      }

      if (remove) {
        if (pr.weaponId === 'banana' && pr.life <= 0) this._spawnPeel(pr.x, pr.z);
        this.entityGroup.remove(pr.mesh);
        this.projectiles.splice(i, 1);
      }
    }
  }

  _applyHit(target, dirX, dirZ, knockback, weaponId, _dmg) {
    const lowGrav = this.activeMutator?.id === 'low_gravity';
    const mult = lowGrav ? 2.0 : 1.0;
    target.vx += dirX * knockback * mult;
    target.vz += dirZ * knockback * mult;
    target.vy = Math.max(target.vy, (weaponId === 'tornado' ? 5.2 : 3.2) * (lowGrav ? 1.4 : 1));
    target.grounded = false;
    target.squash = 0.72;
    this._addShake(0.14, 0.22);
    this._spawnBurst(target.x, target.y + 0.9, target.z, 0xffffff, 7, 3.8);

    if (weaponId === 'bighead') {
      target.bigHeadTimer = WEAPONS.bighead.inflateDuration;
      this.sfx?.squeak?.();
    } else {
      this.sfx?.bonk?.();
    }

    // Hard hit drops stolen chicken!
    if (target.carryingChicken >= 0 && (weaponId === 'mallet' || weaponId === 'tornado')) {
      this._dropChicken(target.carryingChicken, target.x, target.z);
      target.carryingChicken = -1;
    }

    if (this.mode === 'multi' && target.side !== this.localSide) {
      this.onNetSend(MSG.HIT, { targetSide: target.side, dirX, dirZ, knockback, weaponId });
    }
  }

  _spawnPeel(x, z) {
    const peel = new THREE.Mesh(
      new THREE.ConeGeometry(0.28, 0.16, 6),
      new THREE.MeshStandardMaterial({ color: 0xffe047 })
    );
    peel.position.set(x, 0.08, z);
    this.entityGroup.add(peel);
    this.peels.push({ x, z, life: 10, mesh: peel });
  }

  _updatePeels(dt) {
    for (let i = this.peels.length - 1; i >= 0; i--) {
      const pe = this.peels[i];
      pe.life -= dt;
      if (pe.life <= 0) {
        this.entityGroup.remove(pe.mesh);
        this.peels.splice(i, 1);
        continue;
      }
      for (const p of this.players) {
        if (p.falling || p.respawnTimer > 0 || p.slipTimer > 0) continue;
        if (p.y < 0.35 && dist2(p.x, p.z, pe.x, pe.z) < 0.55) {
          p.slipTimer = 1.1;
          p.vx *= 1.5;
          p.vz *= 1.5;
          this.sfx?.bananaSlip?.();
          this._spawnPopText(p.x, p.y + 1.5, p.z, 'SLIP!', '#ffe047');
          this.entityGroup.remove(pe.mesh);
          this.peels.splice(i, 1);
          break;
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Smart 3D Silly Bot AI (Build Stacked Forts + Brawl!)
  // ---------------------------------------------------------------------------

  _updateBotBuild(bot, dt) {
    bot.aiTimer -= dt;
    if (bot.aiTimer <= 0) {
      bot.aiTimer = 0.55 + Math.random() * 0.45;
      const ped = getPedestalTile(1);
      // Try building a quirky 3D fort ring around its chicken pedestal!
      const spots = [
        [ped.col - 2, ped.row - 1, 0],
        [ped.col - 2, ped.row, 0],
        [ped.col - 2, ped.row + 1, 0],
        [ped.col - 2, ped.row, 1], // Stack 2 high!
        [ped.col - 1, ped.row - 2, 0],
        [ped.col - 1, ped.row + 2, 0],
        [ped.col - 3, ped.row, 0],
        [ped.col - 4, ped.row - 1, 0],
      ];
      const types = ['fridge', 'cardboard', 'mattress', 'slime', 'trapdoor', 'spring'];
      for (const [c, r, lv] of spots) {
        if (this.blocks.has(bKey(c, r, lv))) continue;
        const pick = lv > 0 ? 'cardboard' : types[Math.floor(Math.random() * types.length)];
        if (this._canPlaceBlockAt(1, c, r, lv, pick)) {
          bot.scrap -= BLOCKS[pick].cost;
          this._placeBlock(c, r, lv, pick, 1);
          bot.aiGoalX = c + 1.2;
          bot.aiGoalZ = r + 0.5;
          break;
        }
      }
    }
    const dx = bot.aiGoalX - bot.x;
    const dz = bot.aiGoalZ - bot.z;
    const d = Math.hypot(dx, dz);
    this._applyPlayerPhysics(bot, d > 0.3 ? dx / d : 0, d > 0.3 ? dz / d : 0, dt, false);
  }

  _updateBotBrawl(bot, dt) {
    const enemy = this.players[0];
    const myPed = getPedestalTile(1);
    const enemyPed = getPedestalTile(0);
    const myCh = this.chickens[1];
    const enemyCh = this.chickens[0];

    let goalX = enemy.x;
    let goalZ = enemy.z;
    let shouldShoot = false;

    if (bot.carryingChicken >= 0) {
      goalX = myPed.col + 0.5;
      goalZ = myPed.row + 0.5;
      shouldShoot = dist2(bot.x, bot.z, enemy.x, enemy.z) < 4.5;
    } else if (myCh && myCh.state === 'carried') {
      goalX = enemy.x;
      goalZ = enemy.z;
      shouldShoot = true;
    } else if (enemyCh && enemyCh.state !== 'carried') {
      goalX = enemyCh.state === 'dropped' ? enemyCh.x : enemyPed.col + 0.5;
      goalZ = enemyCh.state === 'dropped' ? enemyCh.z : enemyPed.row + 0.5;
      shouldShoot = dist2(bot.x, bot.z, enemy.x, enemy.z) < 7.5;
    }

    // Bridge funneling
    const onLeft = bot.x < ISLAND_COLS;
    const onRight = bot.x >= ISLAND_COLS + BRIDGE_COLS;
    const goalOnLeft = goalX < ISLAND_COLS;
    const goalOnRight = goalX >= ISLAND_COLS + BRIDGE_COLS;
    let navX = goalX;
    let navZ = goalZ;
    if ((onRight && goalOnLeft) || (onLeft && goalOnRight)) {
      if (Math.abs(bot.z - BRIDGE_CENTER_Z) > 0.9) {
        navX = onRight ? ISLAND_COLS + BRIDGE_COLS + 0.5 : ISLAND_COLS - 0.5;
        navZ = BRIDGE_CENTER_Z;
      } else {
        navX = BRIDGE_CENTER_X;
        navZ = BRIDGE_CENTER_Z;
      }
    }

    const dx = navX - bot.x;
    const dz = navZ - bot.z;
    const d = Math.hypot(dx, dz);
    let moveX = d > 0.3 ? dx / d : 0;
    let moveZ = d > 0.3 ? dz / d : 0;

    // Obstacle steering + goofy jump over low blocks!
    const aheadBlk = this._findSolidBlockAt(bot.x + moveX * 0.72, bot.y, bot.z + moveZ * 0.72);
    if (aheadBlk) {
      if (aheadBlk.level === 0 && !this.blocks.has(bKey(aheadBlk.col, aheadBlk.row, 1)) && bot.grounded) {
        bot.vy = JUMP_VELOCITY;
        bot.grounded = false;
      } else {
        if (bot.aiSteerTimer <= 0) {
          bot.aiSteerSide = Math.random() > 0.5 ? 1 : -1;
          bot.aiSteerTimer = 0.75;
        }
        bot.aiSteerTimer -= dt;
        const px = -moveZ * bot.aiSteerSide;
        const pz = moveX * bot.aiSteerSide;
        moveX = px;
        moveZ = pz;
      }
    } else {
      bot.aiSteerTimer = Math.max(0, bot.aiSteerTimer - dt);
    }

    // Void edge safety
    const lookC = Math.floor(bot.x + moveX * 0.85);
    const lookR = Math.floor(bot.z + moveZ * 0.85);
    if (!isTileWalkableBase(lookC, lookR, this.phase, this.shrinkLevel)) {
      const sdx = BRIDGE_CENTER_X - bot.x;
      const sdz = BRIDGE_CENTER_Z - bot.z;
      const sd = Math.max(0.01, Math.hypot(sdx, sdz));
      moveX = sdx / sd;
      moveZ = sdz / sd;
    }

    if (shouldShoot && !enemy.falling && enemy.respawnTimer <= 0) {
      bot.yaw = Math.atan2(enemy.x - bot.x, enemy.z - bot.z) + Math.sin(this.elapsed * 3) * 0.14;
      if (bot.fireCooldown <= 0 && Math.random() < dt * 2.5) {
        this._tryFireWeapon(bot, false);
      }
    } else if (Math.hypot(moveX, moveZ) > 0.1) {
      bot.yaw = Math.atan2(moveX, moveZ);
    }

    this._applyPlayerPhysics(bot, moveX, moveZ, dt, false);
  }

  // ---------------------------------------------------------------------------
  // Match Finish, FX & Visual Sync
  // ---------------------------------------------------------------------------

  _finishMatch(winnerSide, reason) {
    if (this._lastWinnerSent) return;
    this._lastWinnerSent = true;
    this.phase = MATCH_PHASES.GAME_OVER;
    this._setCrosshairVisible(false);
    this.ghostMesh.visible = false;

    const result = {
      winner: winnerSide === this.localSide ? 'me' : 'opp',
      winnerSide,
      reason,
      myKos: this.players[this.localSide].kos,
      oppKos: this.players[1 - this.localSide].kos,
      mode: this.mode,
      elapsed: this.matchElapsed,
      blockCount: this.blocks.size,
      scrap: this.players[this.localSide].scrap,
    };

    if (this.mode === 'multi' && this.isHost) {
      this.onNetSend(MSG.GAME_OVER, result);
    }
    this.onPhaseChange(this.phase);
    this.onGameOver(result);
    this._emitHud();
  }

  _addShake(dur, power) {
    this.shakeTime = Math.max(this.shakeTime, dur);
    this.shakePower = Math.max(this.shakePower, power);
  }

  _spawnBurst(x, y, z, color, count = 8, speed = 3.5) {
    const mat = new THREE.MeshBasicMaterial({ color });
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.14), mat);
      m.position.set(x, y, z);
      this.entityGroup.add(m);
      this.particles.push({
        mesh: m,
        vx: (Math.random() - 0.5) * speed * 2,
        vy: Math.random() * speed * 1.4 + 1.2,
        vz: (Math.random() - 0.5) * speed * 2,
        life: 0.45 + Math.random() * 0.3,
      });
    }
  }

  _updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      pt.vy -= GRAVITY * 0.55 * dt;
      pt.mesh.position.x += pt.vx * dt;
      pt.mesh.position.y += pt.vy * dt;
      pt.mesh.position.z += pt.vz * dt;
      pt.mesh.rotation.x += dt * 7;
      pt.mesh.rotation.y += dt * 6;
      pt.mesh.scale.setScalar(Math.max(0.01, pt.life * 2));
      if (pt.life <= 0) {
        this.entityGroup.remove(pt.mesh);
        this.particles.splice(i, 1);
      }
    }
  }

  _spawnPopText(x, y, z, text, color = '#ffe047') {
    const el = document.createElement('div');
    el.className = 'jf-pop-text';
    el.textContent = text;
    el.style.color = color;
    this.popLayer.appendChild(el);
    this.popTexts.push({ el, pos: new THREE.Vector3(x, y, z), life: 0.78, maxLife: 0.78 });
  }

  _updatePopTexts(dt) {
    const w = this.canvas.clientWidth || window.innerWidth || 844;
    const h = this.canvas.clientHeight || window.innerHeight || 390;
    for (let i = this.popTexts.length - 1; i >= 0; i--) {
      const pop = this.popTexts[i];
      pop.life -= dt;
      pop.pos.y += dt * 1.35;
      if (pop.life <= 0) {
        if (pop.el.parentNode) pop.el.parentNode.removeChild(pop.el);
        this.popTexts.splice(i, 1);
        continue;
      }
      const proj = pop.pos.clone().project(this.camera);
      if (proj.z > 1) {
        pop.el.style.opacity = '0';
      } else {
        const sx = (proj.x * 0.5 + 0.5) * w;
        const sy = (-proj.y * 0.5 + 0.5) * h;
        pop.el.style.left = `${sx}px`;
        pop.el.style.top = `${sy}px`;
        pop.el.style.opacity = String(clamp(pop.life / 0.3, 0, 1));
      }
    }
  }

  _syncPlayerVisuals(dt) {
    for (let i = 0; i < 2; i++) {
      const p = this.players[i];
      const rig = this.playerRigs[i];
      const visible = p.respawnTimer <= 0 && !(this.phase === MATCH_PHASES.BUILD && i !== this.localSide && this.mode === 'multi');
      rig.root.visible = visible;
      rig.shadow.visible = visible && !p.falling;
      if (!visible) continue;

      rig.root.position.set(p.x, p.y, p.z);
      rig.root.rotation.y = p.yaw + (p.slipTimer > 0 ? this.elapsed * 16 : 0);
      rig.root.scale.set(1 / Math.sqrt(p.squash), p.squash, 1 / Math.sqrt(p.squash));

      // Grounded blob shadow tracks floor below
      const sup = this._getSupportHeight(p.x, p.y, p.z);
      rig.shadow.position.set(p.x, (sup ?? 0) + 0.03, p.z);
      const sFade = clamp(1 - Math.max(0, p.y - (sup ?? 0)) * 0.16, 0.3, 1);
      rig.shadow.scale.setScalar(sFade);

      // Blink when invulnerable
      if (p.invulnTimer > 0) {
        rig.root.visible = Math.floor(this.elapsed * 16) % 2 === 0;
      }

      // Run limb swing + mallet swing!
      const speed = Math.hypot(p.vx, p.vz);
      const swing = speed > 0.2 && p.grounded ? Math.sin(p.walkAnim) * 0.72 : 0;
      rig.legLPivot.rotation.x = swing;
      rig.legRPivot.rotation.x = -swing;
      if (this.phase !== MATCH_PHASES.LOBBY) {
        rig.armLPivot.rotation.x = -swing * 0.7;
        rig.armRPivot.rotation.x = p.swingTimer > 0 ? -1.4 + p.swingTimer * 4.5 : -0.55;
      }

      // Big-Head Ray 3x bobblehead inflation!
      const targetHeadScale = p.bigHeadTimer > 0 ? 2.5 : 1.0;
      const curS = rig.headPivot.scale.x;
      const nextS = curS + (targetHeadScale - curS) * Math.min(1, dt * 10);
      rig.headPivot.scale.setScalar(nextS);

      // Dizzy stars
      rig.dizzyRing.visible = p.slipTimer > 0;
      if (p.slipTimer > 0) rig.dizzyRing.rotation.y += dt * 7;

      // Active weapon mesh
      for (const [wid, m] of Object.entries(rig.weaponModels)) {
        m.visible = wid === p.weapon;
      }
    }
  }

  _syncChickenVisuals(dt) {
    for (let i = 0; i < 2; i++) {
      const ch = this.chickens[i];
      const mesh = this.chickenMeshes[i];
      if (!ch || !mesh) continue;
      if (ch.state === 'carried' && ch.carrier >= 0) {
        const mount = this.playerRigs[ch.carrier].chickenMount;
        if (mesh.parent !== mount) mount.add(mesh);
        mesh.position.set(0, Math.abs(Math.sin(this.elapsed * 9)) * 0.14, 0);
        mesh.rotation.y += dt * 3;
        mesh.scale.setScalar(0.88);
      } else {
        if (mesh.parent !== this.scene) this.scene.add(mesh);
        mesh.position.set(ch.x, ch.y + 0.08 + Math.abs(Math.sin(this.elapsed * 4 + i)) * 0.18, ch.z);
        mesh.rotation.y += dt * 1.6;
        mesh.scale.setScalar(1.0);
      }
    }
  }

  _updateCamera(dt) {
    const desiredPos = new THREE.Vector3();
    const desiredLook = new THREE.Vector3();
    let targetFov = 58;

    if (this.phase === MATCH_PHASES.LOBBY) {
      const a = this.elapsed * 0.18;
      desiredPos.set(WORLD_CENTER_X + Math.sin(a) * 20, 12.5 + Math.sin(a * 1.7) * 2, WORLD_CENTER_Z + Math.cos(a) * 22);
      desiredLook.set(WORLD_CENTER_X, 0.8, WORLD_CENTER_Z);
    } else if (this.phase === MATCH_PHASES.REVEAL) {
      desiredPos.set(WORLD_CENTER_X, 15.5, WORLD_CENTER_Z + 22);
      desiredLook.set(WORLD_CENTER_X, 0.5, WORLD_CENTER_Z);
      targetFov = 62;
    } else {
      const p = this.players[this.localSide];
      const dist = this.phase === MATCH_PHASES.BUILD ? 7.8 : 6.4;
      const height = this.phase === MATCH_PHASES.BUILD ? 5.6 : 4.2;
      const offX = -Math.sin(this.camYaw) * dist;
      const offZ = -Math.cos(this.camYaw) * dist;
      desiredPos.set(p.x + offX, Math.max(2.1, p.y + height * (0.7 + this.camPitch * 0.8)), p.z + offZ);
      desiredLook.set(p.x + Math.sin(this.camYaw) * 2.5, p.y + 1.0, p.z + Math.cos(this.camYaw) * 2.5);
      if (this.activeMutator?.id === 'turbo_speed') targetFov = 66;
    }

    const lerpRate = Math.min(1, dt * 8.5);
    this.camPos.lerp(desiredPos, lerpRate);
    this.camLook.lerp(desiredLook, lerpRate);

    let sx = 0;
    let sy = 0;
    if (this.shakeTime > 0) {
      this.shakeTime -= dt;
      sx = (Math.random() - 0.5) * this.shakePower;
      sy = (Math.random() - 0.5) * this.shakePower;
    }

    this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
    this.camera.lookAt(this.camLook);

    if (Math.abs(this.camera.fov - targetFov) > 0.1) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 6);
      this.camera.updateProjectionMatrix();
    }
  }

  _renderScene() {
    this.renderer.render(this.scene, this.camera);
  }

  // ---------------------------------------------------------------------------
  // Networking (100% compatible with src/net.js & PeerJS 1.5.5!)
  // ---------------------------------------------------------------------------

  _sendSyncPos() {
    const p = this.players[this.localSide];
    if (!p) return;
    const payload = {
      side: p.side,
      x: Math.round(p.x * 100) / 100,
      y: Math.round(p.y * 100) / 100,
      z: Math.round(p.z * 100) / 100,
      yaw: Math.round(p.yaw * 100) / 100,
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

  _sendBuildSnapshot() {
    const list = [];
    for (const blk of this.blocks.values()) {
      if (blk.owner === this.localSide) {
        list.push({ col: blk.col, row: blk.row, level: blk.level, type: blk.type, owner: blk.owner });
      }
    }
    this.onNetSend(MSG.BUILD_SNAPSHOT, { side: this.localSide, blocks: list });
  }

  _lerpRemotePlayer(p, dt) {
    if (!p || !p.hasNetTarget) return;
    const k = Math.min(1, dt * 14);
    p.x += (p.netTargetX - p.x) * k;
    p.y += (p.netTargetY - p.y) * k;
    p.z += (p.netTargetZ - p.z) * k;
    p.yaw += normAngle(p.netTargetYaw - p.yaw) * k;
  }

  handleNetMessage(pkt) {
    if (!pkt || typeof pkt !== 'object') return;
    switch (pkt.type) {
      case MSG.PHASE_CHANGE:
        if (pkt.phase === MATCH_PHASES.REVEAL && this.phase !== MATCH_PHASES.REVEAL) {
          this._enterRevealPhase(false);
        } else if (pkt.phase === MATCH_PHASES.BRAWL && this.phase !== MATCH_PHASES.BRAWL) {
          this._enterBrawlPhase(false);
        }
        break;

      case MSG.SYNC_POS: {
        const opp = this.players[pkt.side];
        if (opp && pkt.side !== this.localSide) {
          opp.netTargetX = Number(pkt.x) || 0;
          opp.netTargetY = Number(pkt.y) || 0;
          opp.netTargetZ = Number(pkt.z) || 0;
          opp.netTargetYaw = Number(pkt.yaw) || 0;
          opp.hasNetTarget = true;
          if (pkt.weapon) opp.weapon = pkt.weapon;
          opp.bigHeadTimer = pkt.bigHead ? Math.max(opp.bigHeadTimer, 0.4) : 0;
          opp.slipTimer = pkt.slip ? Math.max(opp.slipTimer, 0.4) : 0;
          opp.falling = Boolean(pkt.falling);
          opp.kos = Number(pkt.kos) || opp.kos;
          opp.carryingChicken = typeof pkt.carryingChicken === 'number' ? pkt.carryingChicken : -1;
        }
        if (!this.isHost && typeof pkt.timeLeft === 'number') {
          this.timeLeft = pkt.timeLeft;
          if (typeof pkt.shrinkLevel === 'number' && pkt.shrinkLevel !== this.shrinkLevel) {
            this.shrinkLevel = pkt.shrinkLevel;
            this._triggerShrinkFall();
          }
          if (typeof pkt.shrinkWarn === 'boolean') this.shrinkWarn = pkt.shrinkWarn;
        }
        break;
      }

      case MSG.BUILD_SNAPSHOT:
        if (Array.isArray(pkt.blocks)) {
          for (const b of pkt.blocks) {
            this._placeBlock(b.col, b.row, b.level || 0, b.type, b.owner);
          }
        }
        break;

      case MSG.BLOCK_UPDATE:
        if (pkt.action === 'place') {
          this._placeBlock(pkt.col, pkt.row, pkt.level || 0, pkt.blockType, pkt.owner);
        } else if (pkt.action === 'remove') {
          this._removeBlock(bKey(pkt.col, pkt.row, pkt.level || 0), true);
        }
        break;

      case MSG.FIRE: {
        const shooter = this.players[pkt.side];
        if (shooter && pkt.side !== this.localSide) {
          this._executeWeaponFire(shooter, pkt.weaponId, pkt.dirX, pkt.dirZ, false);
        }
        break;
      }

      case MSG.HIT: {
        const target = this.players[pkt.targetSide];
        if (target && pkt.targetSide === this.localSide) {
          this._applyHit(target, pkt.dirX, pkt.dirZ, pkt.knockback, pkt.weaponId, 0);
        }
        break;
      }

      case MSG.CRATE_SPAWN:
        this._createCrateObj(pkt.id, pkt.col, pkt.row, pkt.weaponId);
        break;

      case MSG.PICKUP_CRATE: {
        const idx = this.crates.findIndex((c) => c.id === pkt.id);
        if (idx >= 0) {
          this.entityGroup.remove(this.crates[idx].mesh);
          this.crates.splice(idx, 1);
        }
        break;
      }

      case MSG.CHICKEN_EVENT:
        if (pkt.action === 'pickup') {
          const ch = this.chickens[pkt.chickenSide];
          if (ch) {
            ch.state = 'carried';
            ch.carrier = pkt.bySide;
            this.players[pkt.bySide].carryingChicken = pkt.chickenSide;
          }
        }
        break;

      case MSG.MUTATOR:
        if (pkt.mutator) {
          this._activateMutator(pkt.mutator, pkt.duration || MUTATOR_DURATION, false);
        } else {
          this.activeMutator = null;
          this.shrinkWarn = false;
          this._updateTerrainMutatorMaterials();
        }
        break;

      case MSG.GAME_OVER:
        this._lastWinnerSent = true;
        this.phase = MATCH_PHASES.GAME_OVER;
        this._setCrosshairVisible(false);
        this.onPhaseChange(this.phase);
        this.onGameOver({
          ...pkt,
          winner: pkt.winnerSide === this.localSide ? 'me' : 'opp',
        });
        break;

      default:
        break;
    }
  }

  _emitHud() {
    const me = this.players[this.localSide];
    const opp = this.players[1 - this.localSide];
    this.onHudUpdate({
      mode: this.mode,
      phase: this.phase,
      timeLeft: this.timeLeft,
      phaseDuration: this.phaseDuration,
      scrap: me?.scrap ?? 0,
      selectedBlock: this.selectedBlock,
      removeMode: this.removeMode,
      myKos: me?.kos ?? 0,
      oppKos: opp?.kos ?? 0,
      koToWin: VOID_KO_TO_WIN,
      myWeapon: me?.weapon ?? 'plunger',
      myWeaponAmmo: me?.ammo ?? Infinity,
      dashCooldownFrac: clamp((me?.dashCooldown ?? 0) / DASH_COOLDOWN, 0, 1),
      activeMutator: this.activeMutator,
      mutatorTimeLeft: this.mutatorTimeLeft,
      holdingChicken: (me?.carryingChicken ?? -1) >= 0,
      oppHoldingChicken: (opp?.carryingChicken ?? -1) >= 0,
      localRole: this.isHost ? 'host' : 'guest',
    });
  }
}
