// Shared constants, data tables, and pure geometry helpers for Junk Fort: Chicken Heist.

export const TILE_SIZE = 44;
export const ISLAND_COLS = 13;
export const ISLAND_ROWS = 11;
export const BRIDGE_COLS = 4;
export const BRIDGE_ROWS = 3;
export const BRIDGE_ROW_START = 4;
export const BRIDGE_ROW_END = 6;

export const TOTAL_COLS = ISLAND_COLS * 2 + BRIDGE_COLS; // 30
export const TOTAL_ROWS = ISLAND_ROWS; // 11
export const WORLD_WIDTH = TOTAL_COLS * TILE_SIZE; // 1320
export const WORLD_HEIGHT = TOTAL_ROWS * TILE_SIZE; // 484

export const MATCH_PHASES = {
  LOBBY: 'lobby',
  BUILD: 'build',
  REVEAL: 'reveal',
  BRAWL: 'brawl',
  GAME_OVER: 'game_over',
};

export const BUILD_DURATION = 45;
export const REVEAL_DURATION = 2.5;
export const BRAWL_DURATION = 90;
export const VOID_KO_TO_WIN = 3;

export const START_SCRAP = 10;
export const MAX_SCRAP = 30;
export const SCRAP_SPAWN_INTERVAL = 1.6;
export const SCRAP_INITIAL_COUNT = 8;

export const CRATE_SPAWN_INTERVAL = 15;
export const MUTATOR_INTERVAL = 20;
export const MUTATOR_DURATION = 10;

export const PLAYER_RADIUS = 16;
export const PLAYER_BASE_SPEED = 215;
export const DASH_SPEED = 520;
export const DASH_DURATION = 0.16;
export const DASH_COOLDOWN = 2.2;
export const RESPAWN_TIME = 1.2;
export const MAX_BUILD_HEIGHT = 3; // Stack Minecraft-style blocks up to 3 high!
export const GRAVITY = 28; // units/s^2 (1 unit = 1 voxel block)
export const JUMP_VELOCITY = 10.6; // bouncy Fortnite/Minecraft hop

export const NET_PREFIX = 'junkfort-';
export const NET_SYNC_HZ = 20;
export const PEERJS_VERSION = '1.5.5';

export const MSG = {
  READY: 'READY',
  START_MATCH: 'START_MATCH',
  PHASE_CHANGE: 'PHASE_CHANGE',
  SYNC_POS: 'SYNC_POS',
  BUILD_SNAPSHOT: 'BUILD_SNAPSHOT',
  BLOCK_UPDATE: 'BLOCK_UPDATE',
  FIRE: 'FIRE',
  HIT: 'HIT',
  PICKUP_CRATE: 'PICKUP_CRATE',
  CRATE_SPAWN: 'CRATE_SPAWN',
  CHICKEN_EVENT: 'CHICKEN_EVENT',
  VOID_KO: 'VOID_KO',
  MUTATOR: 'MUTATOR',
  GAME_OVER: 'GAME_OVER',
  REMATCH_REQ: 'REMATCH_REQ',
  REMATCH_ACCEPT: 'REMATCH_ACCEPT',
  PING: 'PING',
  PONG: 'PONG',
};

export const BLOCK_LIST = ['cardboard', 'fridge', 'mattress', 'trapdoor', 'slime', 'spring'];

export const BLOCKS = {
  cardboard: {
    id: 'cardboard',
    name: 'Cardboard Box',
    shortName: 'BOX',
    cost: 1,
    maxHp: 1,
    color: '#d49a5a',
    accent: '#9b6731',
    solid: true,
    walkEffect: 'none',
    projectileEffect: 'break',
    description: 'Cheap cover that breaks in 1 hit.',
  },
  fridge: {
    id: 'fridge',
    name: 'Junk Fridge',
    shortName: 'FRIDGE',
    cost: 3,
    maxHp: 5,
    color: '#cfe9f7',
    accent: '#7ea8c4',
    solid: true,
    walkEffect: 'none',
    projectileEffect: 'block',
    description: 'Heavy metal wall that tanks big hits.',
  },
  mattress: {
    id: 'mattress',
    name: 'Bouncy Mattress',
    shortName: 'BOUNCE',
    cost: 2,
    maxHp: 4,
    color: '#ff8fb1',
    accent: '#d94d7a',
    solid: true,
    walkEffect: 'none',
    projectileEffect: 'bounce',
    description: 'Ricochets shots right back at enemies!',
  },
  trapdoor: {
    id: 'trapdoor',
    name: 'Sneaky Trapdoor',
    shortName: 'TRAP',
    cost: 3,
    maxHp: 99,
    color: '#5a3d2e',
    accent: '#2c1b13',
    solid: false,
    walkEffect: 'trap',
    projectileEffect: 'pass',
    description: 'Drops enemies straight into the sky void!',
  },
  slime: {
    id: 'slime',
    name: 'Slime Puddle',
    shortName: 'SLIME',
    cost: 2,
    maxHp: 4,
    color: '#69f06e',
    accent: '#2fb838',
    solid: false,
    walkEffect: 'slow',
    projectileEffect: 'pass',
    description: 'Gooey trap that slows raiders to a crawl.',
  },
  spring: {
    id: 'spring',
    name: 'Spring Pad',
    shortName: 'SPRING',
    cost: 3,
    maxHp: 4,
    color: '#ffd23f',
    accent: '#e08e00',
    solid: false,
    walkEffect: 'launch',
    projectileEffect: 'pass',
    description: 'Yeets intruders flying backward!',
  },
};

export const WEAPON_LIST = ['plunger', 'tornado', 'banana', 'mallet', 'bighead'];

export const WEAPONS = {
  plunger: {
    id: 'plunger',
    name: 'Plunger Cannon',
    shortName: 'PLUNGER',
    cooldown: 0.36,
    speed: 560,
    range: 520,
    damage: 1,
    knockback: 310,
    color: '#ff4d6d',
    accent: '#a4133c',
    ammo: Infinity,
    description: 'Reliable rubber plunger blaster.',
  },
  tornado: {
    id: 'tornado',
    name: 'Leaf Blower',
    shortName: 'BLOWER',
    cooldown: 0.65,
    speed: 420,
    range: 230,
    damage: 1,
    knockback: 520,
    color: '#4cc9f0',
    accent: '#247ba0',
    ammo: 5,
    coneAngle: 1.0,
    duration: 0.35,
    description: 'Wide wind blast that hurls foes off edges!',
  },
  banana: {
    id: 'banana',
    name: 'Banana Blaster',
    shortName: 'BANANA',
    cooldown: 0.45,
    speed: 380,
    range: 320,
    damage: 1,
    knockback: 260,
    color: '#ffe047',
    accent: '#c99300',
    ammo: 6,
    peelDuration: 10,
    description: 'Drops slippery peels that spin foes out!',
  },
  mallet: {
    id: 'mallet',
    name: 'Squeaky Mallet',
    shortName: 'MALLET',
    cooldown: 0.52,
    speed: 0,
    range: 78,
    damage: 1,
    knockback: 600,
    color: '#ff8fab',
    accent: '#c9184a',
    ammo: 6,
    arcAngle: 2.1,
    blockDamage: 2,
    description: 'Huge cartoon bonk that smashes walls & rivals!',
  },
  bighead: {
    id: 'bighead',
    name: 'Big-Head Ray',
    shortName: 'BIGHEAD',
    cooldown: 0.55,
    speed: 500,
    range: 480,
    damage: 1,
    knockback: 240,
    color: '#b565f2',
    accent: '#6f1d9c',
    ammo: 5,
    inflateDuration: 6,
    description: 'Inflates your rival into a wobbly balloon!',
  },
};

export const MUTATORS = [
  {
    id: 'low_gravity',
    name: 'LOW GRAVITY',
    banner: 'MOON BOUNCE! LOW GRAVITY!',
    color: '#7c6dff',
    icon: '🪐',
  },
  {
    id: 'slippery_ice',
    name: 'SLIPPERY ICE',
    banner: 'WHOA! SLIPPERY ICE ISLANDS!',
    color: '#38d6ff',
    icon: '🧊',
  },
  {
    id: 'turbo_speed',
    name: 'TURBO SPEED',
    banner: 'HYPER CHICKEN! TURBO SPEED!',
    color: '#ff9f1c',
    icon: '⚡',
  },
  {
    id: 'giant_projectiles',
    name: 'GIANT SHOTS',
    banner: 'MEGA AMMO! GIANT SHOTS!',
    color: '#ff4d6d',
    icon: '🎯',
  },
  {
    id: 'shrinking_island',
    name: 'SHRINKING EDGES',
    banner: 'TIMBER! ISLANDS SHRINKING!',
    color: '#ff6b35',
    icon: '💥',
  },
];

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

/**
 * Clamp a numeric value between min and max inclusive.
 */
export function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/**
 * Convert grid tile coordinates to world-space tile center.
 */
export function gridToWorld(col, row) {
  return {
    x: col * TILE_SIZE + TILE_SIZE * 0.5,
    y: row * TILE_SIZE + TILE_SIZE * 0.5,
  };
}

/**
 * Convert world-space coordinates to integer grid tile coordinates.
 */
export function worldToGrid(x, y) {
  return {
    col: Math.floor(x / TILE_SIZE),
    row: Math.floor(y / TILE_SIZE),
  };
}

/**
 * Return the pedestal grid tile for side 0/'left' or 1/'right'.
 */
export function getPedestalTile(side) {
  const isRight = side === 1 || side === 'right';
  return {
    col: isRight
      ? ISLAND_COLS + BRIDGE_COLS + Math.floor(ISLAND_COLS / 2)
      : Math.floor(ISLAND_COLS / 2),
    row: Math.floor(ISLAND_ROWS / 2),
  };
}

/**
 * Return the initial player spawn position (world coordinates) for side 0/'left' or 1/'right'.
 */
export function getSpawnPos(side) {
  const isRight = side === 1 || side === 'right';
  const ped = getPedestalTile(side);
  return gridToWorld(isRight ? ped.col - 2 : ped.col + 2, ped.row);
}

/**
 * Check if a tile lies on the given island side (0/'left', 1/'right', or either if omitted).
 */
export function isTileOnIsland(col, row, side) {
  if (row < 0 || row >= ISLAND_ROWS) return false;
  const onLeft = col >= 0 && col < ISLAND_COLS;
  const onRight = col >= ISLAND_COLS + BRIDGE_COLS && col < TOTAL_COLS;
  if (side === 0 || side === 'left') return onLeft;
  if (side === 1 || side === 'right') return onRight;
  return onLeft || onRight;
}

/**
 * Check if a tile lies on the center bridge.
 */
export function isTileOnBridge(col, row) {
  return (
    col >= ISLAND_COLS &&
    col < ISLAND_COLS + BRIDGE_COLS &&
    row >= BRIDGE_ROW_START &&
    row <= BRIDGE_ROW_END
  );
}

/**
 * Check if a base terrain tile is walkable for the current match phase and shrinkLevel.
 * During BUILD/LOBBY the bridge is not yet lowered. When shrinkLevel > 0, outer island
 * rows/cols erode while keeping each center pedestal and the bridge entry corridor safe.
 */
export function isTileWalkableBase(col, row, phase = MATCH_PHASES.BRAWL, shrinkLevel = 0) {
  if (col < 0 || col >= TOTAL_COLS || row < 0 || row >= TOTAL_ROWS) {
    return false;
  }

  if (isTileOnBridge(col, row)) {
    return phase !== MATCH_PHASES.BUILD && phase !== MATCH_PHASES.LOBBY;
  }

  const onLeft = isTileOnIsland(col, row, 0);
  const onRight = isTileOnIsland(col, row, 1);
  if (!onLeft && !onRight) return false;

  const s = Math.max(0, Math.floor(shrinkLevel || 0));
  if (s === 0) return true;

  const side = onLeft ? 0 : 1;
  const ped = getPedestalTile(side);
  if (col === ped.col && row === ped.row) return true;

  const localCol = onLeft ? col : col - (ISLAND_COLS + BRIDGE_COLS);
  const inBridgeRow = row >= BRIDGE_ROW_START && row <= BRIDGE_ROW_END;

  // Keep the inner columns on bridge rows intact so players stay connected to the bridge.
  if (inBridgeRow) {
    if (onLeft && localCol >= ISLAND_COLS - s) return true;
    if (onRight && localCol < s) return true;
  }

  return (
    row >= s &&
    row < ISLAND_ROWS - s &&
    localCol >= s &&
    localCol < ISLAND_COLS - s
  );
}

/**
 * Generate a human-friendly 4-character room code (no ambiguous O/0/I/1).
 */
export function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
  }
  return code;
}
