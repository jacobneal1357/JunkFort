// Responsive multi-touch mobile controls + desktop keyboard fallback for Junk Fort: Chicken Heist.

import { BLOCK_LIST, BLOCKS, WEAPONS, MATCH_PHASES } from './config.js?v=3d1';

const JOY_MAX_RADIUS = 52;
const JOY_DEADZONE = 0.1;

const BLOCK_ICONS = {
  cardboard: `<svg viewBox="0 0 36 36" aria-hidden="true">
    <rect x="4" y="6" width="28" height="24" rx="4" fill="#d99b52" stroke="#1b1f3b" stroke-width="2.5"/>
    <path d="M4 13h28M15 6v7h6V6" fill="#f3d49b" stroke="#1b1f3b" stroke-width="2"/>
    <path d="M9 20h10M9 25h6" stroke="#8a5a26" stroke-width="2" stroke-linecap="round"/>
  </svg>`,
  fridge: `<svg viewBox="0 0 36 36" aria-hidden="true">
    <rect x="7" y="3" width="22" height="30" rx="4" fill="#c9e2f0" stroke="#1b1f3b" stroke-width="2.5"/>
    <line x1="7" y1="14" x2="29" y2="14" stroke="#1b1f3b" stroke-width="2.2"/>
    <rect x="10" y="7" width="3" height="4" rx="1.5" fill="#1b1f3b"/>
    <rect x="10" y="18" width="3" height="6" rx="1.5" fill="#1b1f3b"/>
    <path d="M22 6l4 0M22 18l3 0" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/>
  </svg>`,
  mattress: `<svg viewBox="0 0 36 36" aria-hidden="true">
    <rect x="3" y="9" width="30" height="19" rx="6" fill="#ff74b7" stroke="#1b1f3b" stroke-width="2.5"/>
    <path d="M6 15h24" stroke="#fff0f7" stroke-width="3" stroke-linecap="round" opacity="0.8"/>
    <circle cx="11" cy="20" r="2" fill="#1b1f3b"/>
    <circle cx="18" cy="20" r="2" fill="#1b1f3b"/>
    <circle cx="25" cy="20" r="2" fill="#1b1f3b"/>
    <path d="M12 6l3-3M24 6l-3-3" stroke="#1b1f3b" stroke-width="2" stroke-linecap="round"/>
  </svg>`,
  trapdoor: `<svg viewBox="0 0 36 36" aria-hidden="true">
    <rect x="4" y="6" width="28" height="24" rx="4" fill="#7ec850" stroke="#1b1f3b" stroke-width="2.5"/>
    <rect x="8" y="10" width="20" height="16" rx="2" fill="none" stroke="#1b1f3b" stroke-width="2" stroke-dasharray="4 3"/>
    <circle cx="23" cy="18" r="2.6" fill="#ffd93d" stroke="#1b1f3b" stroke-width="1.8"/>
  </svg>`,
  slime: `<svg viewBox="0 0 36 36" aria-hidden="true">
    <path d="M5 20c0-8 7-13 14-12 7 1 12 6 12 12 0 5-2 8-6 8-2 0-3-3-5-3s-3 4-6 4c-3 0-4-3-6-3-2 0-3-2-3-6z" fill="#63e64c" stroke="#1b1f3b" stroke-width="2.5" stroke-linejoin="round"/>
    <circle cx="13" cy="15" r="2.5" fill="#d9ff9e"/>
    <circle cx="23" cy="19" r="2" fill="#d9ff9e"/>
    <circle cx="17" cy="22" r="1.4" fill="#ffffff"/>
  </svg>`,
  spring: `<svg viewBox="0 0 36 36" aria-hidden="true">
    <rect x="6" y="25" width="24" height="6" rx="2" fill="#4f5d75" stroke="#1b1f3b" stroke-width="2.2"/>
    <path d="M11 25l14-4-14-4 14-4-14-3" fill="none" stroke="#ffd93d" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="5" y="6" width="26" height="6" rx="3" fill="#ff595e" stroke="#1b1f3b" stroke-width="2.4"/>
  </svg>`,
};

const ICON_BUILD = `<svg viewBox="0 0 28 28" aria-hidden="true">
  <rect x="5" y="5" width="18" height="18" rx="4" fill="#fff7d6" stroke="#1b1f3b" stroke-width="2.4"/>
  <path d="M14 9v10M9 14h10" stroke="#1b1f3b" stroke-width="3.2" stroke-linecap="round"/>
</svg>`;

const ICON_DIG = `<svg viewBox="0 0 28 28" aria-hidden="true">
  <path d="M6 22l11-11" stroke="#1b1f3b" stroke-width="3.5" stroke-linecap="round"/>
  <path d="M12 6c4 0 8 4 8 8l-3 2c-1-3-4-6-7-7l2-3z" fill="#fff" stroke="#1b1f3b" stroke-width="2.2" stroke-linejoin="round"/>
</svg>`;

const ICON_DASH = `<svg viewBox="0 0 28 28" aria-hidden="true">
  <path d="M4 10h12M2 15h17M6 20h10" stroke="#1b1f3b" stroke-width="2.6" stroke-linecap="round"/>
  <path d="M15 7l9 8-9 8" fill="none" stroke="#1b1f3b" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

const FALLBACK_SHORT = {
  cardboard: 'Box',
  fridge: 'Fridge',
  mattress: 'Bounce',
  trapdoor: 'Trap',
  slime: 'Slime',
  spring: 'Spring',
};

function injectStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('jf-ui-styles')) return;
  const style = document.createElement('style');
  style.id = 'jf-ui-styles';
  style.textContent = `
.jf-ui-root {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 25;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  font-family: 'Fredoka', 'Trebuchet MS', 'Arial Rounded MT Bold', system-ui, sans-serif;
}
.jf-ui-root.hidden,
.jf-ui-root .hidden {
  display: none !important;
}

/* Left thumb floating joystick zone */
.jf-ui-root .jf-btn-jump {
  width: 58px;
  height: 58px;
  border-radius: 50%;
  background: linear-gradient(180deg, #7cf5b6 0%, #2dd4bf 100%);
  border: 3.5px solid #1b1f3b;
  box-shadow: 0 4px 0 #1b1f3b;
  color: #1b1f3b;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  font-weight: 900;
  font-size: 10px;
  gap: 1px;
  pointer-events: auto;
  touch-action: none;
  cursor: pointer;
}
.jf-ui-root .jf-btn-jump.is-pressed {
  transform: translateY(3px);
  box-shadow: 0 1px 0 #1b1f3b;
}
.jf-ui-root .jf-btn-jump svg {
  width: 24px;
  height: 24px;
}
.jf-ui-root .jf-ui-brawl-panel .jf-btn-jump {
  position: absolute;
  right: 6px;
  bottom: 106px;
  width: 58px;
  height: 58px;
  margin: 0;
  z-index: 27;
}
@media (max-width: 820px), (max-height: 460px) {
  .jf-ui-root .jf-ui-brawl-panel .jf-btn-jump {
    right: 6px;
    bottom: 104px;
    width: 54px;
    height: 54px;
  }
}
.jf-ui-root .jf-ui-left-zone {
  position: fixed;
  left: 0;
  bottom: 0;
  width: min(32vw, 220px);
  height: min(50vh, 230px);
  pointer-events: auto;
  touch-action: none;
  z-index: 26;
}
.jf-ui-root .jf-joystick {
  position: absolute;
  left: max(22px, env(safe-area-inset-left, 16px));
  bottom: max(22px, env(safe-area-inset-bottom, 16px));
  width: 112px;
  height: 112px;
  margin: 0;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.28);
  border: 4px solid #1b1f3b;
  box-shadow: 0 5px 0 rgba(27, 31, 59, 0.55), inset 0 0 0 3px rgba(255, 255, 255, 0.35);
  opacity: 0.62;
  transition: opacity 0.14s ease;
  pointer-events: none;
  box-sizing: border-box;
  display: block;
  transform: translate(0, 0);
}
.jf-ui-root .jf-joystick.is-active {
  opacity: 0.98;
  background: rgba(255, 255, 255, 0.4);
  transition: none;
}
.jf-ui-root .jf-joystick-knob {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 50px;
  height: 50px;
  margin-left: -25px;
  margin-top: -25px;
  border-radius: 50%;
  background: radial-gradient(circle at 32% 28%, #ffe97d 0%, #ffb703 70%, #f48c06 100%);
  border: 4px solid #1b1f3b;
  box-shadow: 0 4px 0 #1b1f3b;
  pointer-events: none;
  box-sizing: border-box;
  will-change: transform;
}

/* BUILD phase panel: bottom bar + right action buttons (leaves center/top open!) */
.jf-ui-root .jf-ui-build-panel {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 26;
}
.jf-ui-root .jf-block-bar {
  position: fixed;
  left: 50%;
  bottom: max(10px, env(safe-area-inset-bottom, 10px));
  transform: translateX(-50%);
  display: flex;
  align-items: stretch;
  gap: 6px;
  padding: 6px;
  background: rgba(255, 249, 230, 0.94);
  border: 3.5px solid #1b1f3b;
  border-radius: 16px;
  box-shadow: 0 5px 0 #1b1f3b;
  pointer-events: auto;
  touch-action: none;
  max-width: calc(100vw - 260px);
  overflow: visible;
  box-sizing: border-box;
}
.jf-ui-root .jf-block-btn {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  min-width: 58px;
  height: 62px;
  padding: 3px 5px;
  background: #ffffff;
  border: 3px solid #1b1f3b;
  border-radius: 12px;
  box-shadow: 0 3px 0 #1b1f3b;
  color: #1b1f3b;
  font-family: inherit;
  font-weight: 800;
  cursor: pointer;
  touch-action: none;
  transition: transform 0.08s ease, box-shadow 0.08s ease, opacity 0.12s ease, background 0.12s ease;
  box-sizing: border-box;
}
.jf-ui-root .jf-block-btn:active {
  transform: translateY(2px);
  box-shadow: 0 1px 0 #1b1f3b;
}
.jf-ui-root .jf-block-btn.is-selected {
  background: #ffe966;
  transform: translateY(-4px);
  box-shadow: 0 6px 0 #1b1f3b;
}
.jf-ui-root .jf-block-btn.is-unaffordable {
  opacity: 0.48;
  filter: grayscale(0.55);
}
.jf-ui-root .jf-block-btn svg {
  width: 28px;
  height: 28px;
  display: block;
  pointer-events: none;
}
.jf-ui-root .jf-block-name {
  font-size: 10px;
  line-height: 1;
  letter-spacing: 0.2px;
  text-transform: uppercase;
  pointer-events: none;
}
.jf-ui-root .jf-block-cost {
  position: absolute;
  top: -6px;
  right: -5px;
  min-width: 19px;
  height: 19px;
  padding: 0 4px;
  border-radius: 10px;
  background: #ffb703;
  color: #1b1f3b;
  border: 2.2px solid #1b1f3b;
  font-size: 10px;
  font-weight: 900;
  line-height: 15px;
  text-align: center;
  pointer-events: none;
  box-sizing: border-box;
}
.jf-ui-root .jf-block-btn.is-unaffordable .jf-block-cost {
  background: #ff6b6b;
  color: #fff;
}
.jf-ui-root .jf-block-key {
  position: absolute;
  top: 2px;
  left: 4px;
  font-size: 9px;
  font-weight: 900;
  opacity: 0.55;
  line-height: 1;
  pointer-events: none;
}

.jf-ui-root .jf-ui-build-actions {
  position: fixed;
  right: max(14px, env(safe-area-inset-right, 14px));
  bottom: max(14px, env(safe-area-inset-bottom, 14px));
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 10px;
  pointer-events: none;
}

/* Shared chunky cartoon action buttons */
.jf-ui-root .jf-action-btn {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  border: 4px solid #1b1f3b;
  box-shadow: 0 5px 0 #1b1f3b;
  color: #1b1f3b;
  font-family: inherit;
  font-weight: 900;
  text-transform: uppercase;
  cursor: pointer;
  pointer-events: auto;
  touch-action: none;
  box-sizing: border-box;
  transition: transform 0.07s ease, box-shadow 0.07s ease, filter 0.1s ease;
  padding: 0;
}
.jf-ui-root .jf-action-btn:active,
.jf-ui-root .jf-action-btn.is-pressed {
  transform: translateY(4px) scale(0.96);
  box-shadow: 0 1px 0 #1b1f3b;
}

.jf-ui-root .jf-btn-dig {
  width: 66px;
  height: 52px;
  border-radius: 16px;
  background: #ffd6a5;
  font-size: 11px;
  gap: 1px;
}
.jf-ui-root .jf-btn-dig svg {
  width: 22px;
  height: 22px;
  pointer-events: none;
}
.jf-ui-root .jf-btn-dig.is-active {
  background: #ff595e;
  color: #ffffff;
  box-shadow: 0 5px 0 #1b1f3b, 0 0 0 4px rgba(255, 89, 94, 0.45);
}

.jf-ui-root .jf-btn-build {
  width: 86px;
  height: 86px;
  border-radius: 50%;
  background: radial-gradient(circle at 30% 25%, #80ed99 0%, #38b000 100%);
  color: #1b1f3b;
  font-size: 13px;
  letter-spacing: 0.4px;
  gap: 2px;
}
.jf-ui-root .jf-btn-build.is-remove-mode {
  background: radial-gradient(circle at 30% 25%, #ff9b9e 0%, #ef476f 100%);
  color: #fff;
}
.jf-ui-root .jf-btn-build svg {
  width: 26px;
  height: 26px;
  pointer-events: none;
}

/* BRAWL phase panel */
.jf-ui-root .jf-ui-brawl-panel {
  position: fixed;
  right: max(16px, env(safe-area-inset-right, 16px));
  bottom: max(16px, env(safe-area-inset-bottom, 16px));
  width: 176px;
  height: 164px;
  pointer-events: none;
  z-index: 26;
}
.jf-ui-root .jf-btn-fire {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 102px;
  height: 102px;
  border-radius: 50%;
  background: var(--weapon-color, #ff4d6d);
  color: #1b1f3b;
  box-shadow: 0 6px 0 #1b1f3b, inset 0 5px 0 rgba(255, 255, 255, 0.38);
  padding: 6px;
}
.jf-ui-root .jf-btn-fire.is-reveal {
  opacity: 0.72;
}
.jf-ui-root .jf-fire-label {
  font-size: 17px;
  font-weight: 900;
  line-height: 1;
  color: #fff;
  text-shadow: 0 2px 0 #1b1f3b, 1.5px 0 0 #1b1f3b, -1.5px 0 0 #1b1f3b, 0 -1.5px 0 #1b1f3b;
  pointer-events: none;
}
.jf-ui-root .jf-fire-weapon {
  font-size: 9.5px;
  font-weight: 800;
  line-height: 1.05;
  margin-top: 3px;
  max-width: 82px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #1b1f3b;
  background: rgba(255, 255, 255, 0.88);
  border: 2px solid #1b1f3b;
  border-radius: 8px;
  padding: 1px 5px;
  pointer-events: none;
}
.jf-ui-root .jf-fire-ammo {
  position: absolute;
  top: -6px;
  left: -4px;
  min-width: 28px;
  height: 24px;
  padding: 0 6px;
  border-radius: 12px;
  background: #ffd93d;
  color: #1b1f3b;
  border: 3px solid #1b1f3b;
  font-size: 12px;
  font-weight: 900;
  line-height: 18px;
  text-align: center;
  box-shadow: 0 2px 0 #1b1f3b;
  pointer-events: none;
  box-sizing: border-box;
}

.jf-ui-root .jf-btn-dash {
  position: absolute;
  left: 0;
  top: 0;
  width: 72px;
  height: 72px;
  border-radius: 50%;
  background: radial-gradient(circle at 30% 25%, #8ecae6 0%, #219ebc 100%);
  color: #fff;
  font-size: 11px;
  overflow: hidden;
  gap: 1px;
}
.jf-ui-root .jf-btn-dash svg {
  width: 24px;
  height: 24px;
  position: relative;
  z-index: 2;
  pointer-events: none;
}
.jf-ui-root .jf-dash-label {
  position: relative;
  z-index: 2;
  font-size: 10px;
  font-weight: 900;
  color: #1b1f3b;
  pointer-events: none;
}
.jf-ui-root .jf-dash-cooldown {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  z-index: 1;
  pointer-events: none;
  background: conic-gradient(rgba(27, 31, 59, 0.62) calc(var(--cd-frac, 0) * 1turn), transparent 0);
}
.jf-ui-root .jf-btn-dash.is-cooling {
  filter: saturate(0.55);
}

@media (max-width: 820px), (max-height: 460px) {
  .jf-ui-root .jf-block-bar {
    gap: 4px;
    padding: 4px;
    max-width: calc(100vw - 230px);
  }
  .jf-ui-root .jf-block-btn {
    min-width: 48px;
    height: 54px;
    padding: 2px 3px;
  }
  .jf-ui-root .jf-block-btn svg {
    width: 23px;
    height: 23px;
  }
  .jf-ui-root .jf-block-name {
    font-size: 9px;
  }
  .jf-ui-root .jf-block-key {
    display: none;
  }
  .jf-ui-root .jf-btn-build {
    width: 74px;
    height: 74px;
    font-size: 11px;
  }
  .jf-ui-root .jf-btn-dig {
    width: 58px;
    height: 44px;
    font-size: 10px;
  }
  .jf-ui-root .jf-joystick {
    width: 96px;
    height: 96px;
    left: max(14px, env(safe-area-inset-left, 10px));
    bottom: max(14px, env(safe-area-inset-bottom, 10px));
  }
  .jf-ui-root .jf-joystick-knob {
    width: 44px;
    height: 44px;
    margin-left: -22px;
    margin-top: -22px;
  }
  .jf-ui-root .jf-ui-brawl-panel {
    width: 158px;
    height: 146px;
  }
  .jf-ui-root .jf-btn-fire {
    width: 92px;
    height: 92px;
  }
  .jf-ui-root .jf-btn-dash {
    width: 64px;
    height: 64px;
  }
}
@media (max-width: 620px) {
  .jf-ui-root .jf-block-bar {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    max-width: calc(100vw - 210px);
  }
  .jf-ui-root .jf-block-btn {
    min-width: 44px;
    height: 46px;
  }
}
@media (pointer: coarse) {
  .jf-ui-root .jf-block-key {
    display: none;
  }
}
`;
  document.head.appendChild(style);
}

function isEditableTarget(el) {
  if (!el) return false;
  const tag = el.tagName ? el.tagName.toUpperCase() : '';
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el.isContentEditable);
}

export class InputUI {
  constructor({
    root,
    onBlockSelect,
    onBuildAction,
    onRemoveToggle,
    onRemoveAction,
    onFire,
    onDash,
    onJump,
  } = {}) {
    this.root = root || (typeof document !== 'undefined' ? document.getElementById('game-controls') : null);
    this._onBlockSelect = onBlockSelect || null;
    this._onBuildAction = onBuildAction || null;
    this._onRemoveToggle = onRemoveToggle || onRemoveAction || null;
    this._onFire = onFire || null;
    this._onDash = onDash || null;
    this._onJump = onJump || null;
    this._onGamepadChange = typeof arguments[0]?.onGamepadChange === 'function' ? arguments[0].onGamepadChange : null;

    this._phase = MATCH_PHASES.LOBBY;
    this._selectedBlock = BLOCK_LIST[0] || 'cardboard';
    this._scrap = null;
    this._removeMode = null;
    this._weaponId = null;
    this._weaponAmmo = null;
    this._dashCdFrac = null;

    // Input state
    this._keys = new Set();
    this._joyVec = { x: 0, y: 0 };
    this._joyActive = false;
    this._joyMode = null; // 'touch' | 'pointer' | null
    this._joyId = null;
    this._joyOrigin = { x: 0, y: 0 };

    // Gamepad state (Xbox / PlayStation / Switch / MFi Bluetooth controllers)
    this._padMove = { x: 0, y: 0 };
    this._padTurn = 0;
    this._padPitch = 0;
    this._padFireHeld = false;
    this._padPrevBtns = [];
    this._padIndex = null;
    this._padConnected = false;

    this._touchFireHeld = false;
    this._fireMode = null;
    this._fireId = null;
    this._keyFireHeld = false;

    this._cleanups = [];
    this._blockBtns = new Map();
    this._dom = {};

    if (typeof document !== 'undefined' && this.root) {
      injectStyles();
      this._buildDOM();
      this._bindEvents();
      this._bindGamepadEvents();
      this.setSelectedBlock(this._selectedBlock);
      this.updateHudState({
        scrap: 10,
        weaponId: 'plunger',
        weaponAmmo: Infinity,
        dashCooldownFrac: 0,
        removeMode: false,
      });
      this.setPhase(this._phase);
    }
  }

  _listen(target, type, handler, options) {
    if (!target) return;
    target.addEventListener(type, handler, options);
    this._cleanups.push(() => target.removeEventListener(type, handler, options));
  }

  _buildDOM() {
    this.root.innerHTML = '';

    const container = document.createElement('div');
    container.className = 'jf-ui-root jf-controls';

    // Left thumb floating joystick zone
    const leftZone = document.createElement('div');
    leftZone.className = 'jf-ui-left-zone';
    const joyBase = document.createElement('div');
    joyBase.className = 'jf-joystick';
    const joyKnob = document.createElement('div');
    joyKnob.className = 'jf-joystick-knob';
    joyBase.appendChild(joyKnob);
    leftZone.appendChild(joyBase);

    const makeJumpBtn = () => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'jf-action-btn jf-btn-jump';
      btn.setAttribute('aria-label', 'Jump');
      btn.innerHTML = `<svg viewBox="0 0 28 28" aria-hidden="true"><path d="M14 5l8 9h-5v9h-6v-9H6l8-9z" fill="#fff" stroke="#1b1f3b" stroke-width="2.4" stroke-linejoin="round"/></svg><span>JUMP</span>`;
      return btn;
    };

    // BUILD panel (block selector + BUILD / DIG / JUMP buttons)
    const buildPanel = document.createElement('div');
    buildPanel.className = 'jf-ui-build-panel hidden';

    const blockBar = document.createElement('div');
    blockBar.className = 'jf-block-bar';
    BLOCK_LIST.forEach((id, idx) => {
      const def = BLOCKS[id] || { id, name: id, shortName: id, cost: 1 };
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'jf-block-btn';
      btn.dataset.blockId = id;
      btn.setAttribute('aria-label', def.name || id);
      const short = def.shortName || FALLBACK_SHORT[id] || id;
      btn.innerHTML = `
        <span class="jf-block-key">${idx + 1}</span>
        ${BLOCK_ICONS[id] || ''}
        <span class="jf-block-name">${short}</span>
        <span class="jf-block-cost">${def.cost}</span>
      `;
      this._blockBtns.set(id, { btn, cost: def.cost });
      blockBar.appendChild(btn);
    });

    const buildActions = document.createElement('div');
    buildActions.className = 'jf-ui-build-actions';

    const buildJumpBtn = makeJumpBtn();

    const digBtn = document.createElement('button');
    digBtn.type = 'button';
    digBtn.className = 'jf-action-btn jf-btn-dig';
    digBtn.setAttribute('aria-label', 'Toggle remove mode');
    digBtn.innerHTML = `${ICON_DIG}<span>DIG</span>`;

    const buildBtn = document.createElement('button');
    buildBtn.type = 'button';
    buildBtn.className = 'jf-action-btn jf-btn-build';
    buildBtn.setAttribute('aria-label', 'Build block');
    buildBtn.innerHTML = `${ICON_BUILD}<span class="jf-build-label">BUILD</span>`;

    buildActions.appendChild(buildJumpBtn);
    buildActions.appendChild(digBtn);
    buildActions.appendChild(buildBtn);
    buildPanel.appendChild(blockBar);
    buildPanel.appendChild(buildActions);

    // BRAWL / REVEAL panel (JUMP + DASH + FIRE)
    const brawlPanel = document.createElement('div');
    brawlPanel.className = 'jf-ui-brawl-panel hidden';

    const brawlJumpBtn = makeJumpBtn();

    const dashBtn = document.createElement('button');
    dashBtn.type = 'button';
    dashBtn.className = 'jf-action-btn jf-btn-dash';
    dashBtn.setAttribute('aria-label', 'Dash');
    const dashCd = document.createElement('div');
    dashCd.className = 'jf-dash-cooldown';
    dashBtn.innerHTML = `${ICON_DASH}<span class="jf-dash-label">DASH</span>`;
    dashBtn.insertBefore(dashCd, dashBtn.firstChild);

    const fireBtn = document.createElement('button');
    fireBtn.type = 'button';
    fireBtn.className = 'jf-action-btn jf-btn-fire';
    fireBtn.setAttribute('aria-label', 'Fire weapon');
    const fireAmmo = document.createElement('span');
    fireAmmo.className = 'jf-fire-ammo';
    fireAmmo.textContent = '∞';
    const fireLabel = document.createElement('span');
    fireLabel.className = 'jf-fire-label';
    fireLabel.textContent = 'FIRE';
    const fireWeapon = document.createElement('span');
    fireWeapon.className = 'jf-fire-weapon';
    fireWeapon.textContent = 'Plunger';
    fireBtn.appendChild(fireAmmo);
    fireBtn.appendChild(fireLabel);
    fireBtn.appendChild(fireWeapon);

    brawlPanel.appendChild(brawlJumpBtn);
    brawlPanel.appendChild(dashBtn);
    brawlPanel.appendChild(fireBtn);

    container.appendChild(leftZone);
    container.appendChild(buildPanel);
    container.appendChild(brawlPanel);
    this.root.appendChild(container);

    this._dom = {
      container,
      leftZone,
      joyBase,
      joyKnob,
      buildPanel,
      blockBar,
      buildJumpBtn,
      digBtn,
      buildBtn,
      buildLabel: buildBtn.querySelector('.jf-build-label'),
      brawlPanel,
      brawlJumpBtn,
      dashBtn,
      dashCd,
      fireBtn,
      fireAmmo,
      fireWeapon,
    };
  }

  _bindEvents() {
    const { leftZone, blockBar, digBtn, buildBtn, dashBtn, fireBtn } = this._dom;

    // Prevent ghost clicks / zoom / scroll across interactive controls
    for (const el of [leftZone, blockBar, digBtn, buildBtn, dashBtn, fireBtn]) {
      this._listen(el, 'contextmenu', (e) => e.preventDefault());
    }

    // --- Floating Virtual Joystick (multi-touch safe) ---
    const beginJoy = (clientX, clientY, mode, id) => {
      const zoneRect = leftZone.getBoundingClientRect();
      const baseSize = this._dom.joyBase.offsetWidth || 108;
      const half = baseSize / 2;
      const localX = Math.max(half - 6, Math.min(zoneRect.width - half + 6, clientX - zoneRect.left));
      const localY = Math.max(half - 6, Math.min(zoneRect.height - half + 6, clientY - zoneRect.top));

      this._joyMode = mode;
      this._joyId = id;
      this._joyActive = true;
      this._joyOrigin.x = zoneRect.left + localX;
      this._joyOrigin.y = zoneRect.top + localY;

      this._dom.joyBase.style.left = `${localX - half}px`;
      this._dom.joyBase.style.top = `${localY - half}px`;
      this._dom.joyBase.style.bottom = 'auto';
      this._dom.joyBase.classList.add('is-active');
      this._updateJoy(clientX, clientY);
    };

    const endJoy = () => {
      this._joyActive = false;
      this._joyMode = null;
      this._joyId = null;
      this._joyVec.x = 0;
      this._joyVec.y = 0;
      this._dom.joyKnob.style.transform = 'translate(0px, 0px)';
      this._dom.joyBase.style.left = '';
      this._dom.joyBase.style.top = '';
      this._dom.joyBase.style.bottom = '';
      this._dom.joyBase.classList.remove('is-active');
    };

    this._listen(leftZone, 'touchstart', (e) => {
      e.preventDefault();
      if (this._joyActive) return;
      const t = e.changedTouches[0];
      if (!t) return;
      beginJoy(t.clientX, t.clientY, 'touch', t.identifier);
    }, { passive: false });

    this._listen(leftZone, 'touchmove', (e) => {
      e.preventDefault();
      if (!this._joyActive || this._joyMode !== 'touch') return;
      for (const t of e.changedTouches) {
        if (t.identifier === this._joyId) {
          this._updateJoy(t.clientX, t.clientY);
          break;
        }
      }
    }, { passive: false });

    const onJoyTouchEnd = (e) => {
      if (!this._joyActive || this._joyMode !== 'touch') return;
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (t.identifier === this._joyId) {
          endJoy();
          break;
        }
      }
    };
    this._listen(leftZone, 'touchend', onJoyTouchEnd, { passive: false });
    this._listen(leftZone, 'touchcancel', onJoyTouchEnd, { passive: false });

    // Also track touchmove/touchend on window in case thumb slides out of left zone
    this._listen(window, 'touchmove', (e) => {
      if (!this._joyActive || this._joyMode !== 'touch') return;
      for (const t of e.changedTouches) {
        if (t.identifier === this._joyId) {
          e.preventDefault();
          this._updateJoy(t.clientX, t.clientY);
          break;
        }
      }
    }, { passive: false });
    this._listen(window, 'touchend', onJoyTouchEnd, { passive: false });
    this._listen(window, 'touchcancel', onJoyTouchEnd, { passive: false });

    // Pointer fallback for desktop mouse/pen dragging
    this._listen(leftZone, 'pointerdown', (e) => {
      if (e.pointerType === 'touch' || this._joyActive) return;
      if (e.button !== 0) return;
      e.preventDefault();
      leftZone.setPointerCapture?.(e.pointerId);
      beginJoy(e.clientX, e.clientY, 'pointer', e.pointerId);
    });
    this._listen(window, 'pointermove', (e) => {
      if (!this._joyActive || this._joyMode !== 'pointer' || e.pointerId !== this._joyId) return;
      this._updateJoy(e.clientX, e.clientY);
    });
    const onJoyPointerEnd = (e) => {
      if (!this._joyActive || this._joyMode !== 'pointer' || e.pointerId !== this._joyId) return;
      endJoy();
    };
    this._listen(window, 'pointerup', onJoyPointerEnd);
    this._listen(window, 'pointercancel', onJoyPointerEnd);

    // --- Block Selector buttons ---
    this._blockBtns.forEach(({ btn }, id) => {
      const select = (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.setSelectedBlock(id);
        this._onBlockSelect?.(id);
      };
      this._listen(btn, 'touchstart', select, { passive: false });
      this._listen(btn, 'touchend', (e) => e.preventDefault(), { passive: false });
      this._listen(btn, 'pointerdown', (e) => {
        if (e.pointerType === 'touch') return;
        select(e);
      });
    });

    this._listen(blockBar, 'touchmove', (e) => e.preventDefault(), { passive: false });

    // --- Build & Dig buttons ---
    this._bindTapButton(buildBtn, () => {
      this._onBuildAction?.();
    });
    this._bindTapButton(digBtn, () => {
      this._onRemoveToggle?.();
    });

    // --- Dash & Jump buttons ---
    this._bindTapButton(dashBtn, () => {
      this._onDash?.();
    });
    this._bindTapButton(this._dom.buildJumpBtn, () => {
      this._onJump?.();
    });
    this._bindTapButton(this._dom.brawlJumpBtn, () => {
      this._onJump?.();
    });

    // --- Holdable FIRE button (multi-touch safe) ---
    const startFire = (mode, id) => {
      this._fireMode = mode;
      this._fireId = id;
      this._touchFireHeld = true;
      fireBtn.classList.add('is-pressed');
      if (this._phase === MATCH_PHASES.BRAWL) {
        this._onFire?.();
      }
    };
    const endFire = () => {
      this._fireMode = null;
      this._fireId = null;
      this._touchFireHeld = false;
      fireBtn.classList.remove('is-pressed');
    };

    this._listen(fireBtn, 'touchstart', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (this._touchFireHeld) return;
      const t = e.changedTouches[0];
      if (!t) return;
      startFire('touch', t.identifier);
    }, { passive: false });
    this._listen(fireBtn, 'touchmove', (e) => e.preventDefault(), { passive: false });
    const onFireTouchEnd = (e) => {
      if (this._fireMode !== 'touch') return;
      for (const t of e.changedTouches) {
        if (t.identifier === this._fireId) {
          e.preventDefault();
          endFire();
          break;
        }
      }
    };
    this._listen(fireBtn, 'touchend', onFireTouchEnd, { passive: false });
    this._listen(fireBtn, 'touchcancel', onFireTouchEnd, { passive: false });
    this._listen(window, 'touchend', onFireTouchEnd, { passive: false });
    this._listen(window, 'touchcancel', onFireTouchEnd, { passive: false });

    this._listen(fireBtn, 'pointerdown', (e) => {
      if (e.pointerType === 'touch' || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      startFire('pointer', e.pointerId);
    });
    const onFirePointerEnd = (e) => {
      if (this._fireMode !== 'pointer' || e.pointerId !== this._fireId) return;
      endFire();
    };
    this._listen(window, 'pointerup', onFirePointerEnd);
    this._listen(window, 'pointercancel', onFirePointerEnd);

    // --- Keyboard fallback ---
    this._listen(window, 'keydown', (e) => this._handleKeyDown(e));
    this._listen(window, 'keyup', (e) => this._handleKeyUp(e));
    this._listen(window, 'blur', () => this.reset());
    this._listen(document, 'visibilitychange', () => {
      if (document.hidden) this.reset();
    });

    this._endJoyFn = endJoy;
    this._endFireFn = endFire;
  }

  _bindTapButton(btn, action) {
    this._listen(btn, 'touchstart', (e) => {
      e.preventDefault();
      e.stopPropagation();
      btn.classList.add('is-pressed');
      action();
    }, { passive: false });
    this._listen(btn, 'touchmove', (e) => e.preventDefault(), { passive: false });
    const release = (e) => {
      e.preventDefault();
      btn.classList.remove('is-pressed');
    };
    this._listen(btn, 'touchend', release, { passive: false });
    this._listen(btn, 'touchcancel', release, { passive: false });

    this._listen(btn, 'pointerdown', (e) => {
      if (e.pointerType === 'touch' || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      btn.classList.add('is-pressed');
      action();
    });
    this._listen(btn, 'pointerup', () => btn.classList.remove('is-pressed'));
    this._listen(btn, 'pointerleave', () => btn.classList.remove('is-pressed'));
    this._listen(btn, 'pointercancel', () => btn.classList.remove('is-pressed'));
  }

  _updateJoy(clientX, clientY) {
    const dx = clientX - this._joyOrigin.x;
    const dy = clientY - this._joyOrigin.y;
    const dist = Math.hypot(dx, dy);
    const maxR = JOY_MAX_RADIUS;

    if (dist > 0.001) {
      const clamped = Math.min(dist, maxR);
      const nx = dx / dist;
      const ny = dy / dist;
      this._dom.joyKnob.style.transform = `translate(${nx * clamped}px, ${ny * clamped}px)`;

      const rawMag = clamped / maxR;
      if (rawMag < JOY_DEADZONE) {
        this._joyVec.x = 0;
        this._joyVec.y = 0;
      } else {
        const scaled = (rawMag - JOY_DEADZONE) / (1 - JOY_DEADZONE);
        this._joyVec.x = nx * scaled;
        this._joyVec.y = ny * scaled;
      }
    } else {
      this._dom.joyKnob.style.transform = 'translate(0px, 0px)';
      this._joyVec.x = 0;
      this._joyVec.y = 0;
    }
  }

  _handleKeyDown(e) {
    if (isEditableTarget(e.target) || isEditableTarget(document.activeElement)) return;
    const code = e.code;
    const key = e.key;

    const isMoveKey =
      code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD' ||
      code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight';

    if (isMoveKey || code === 'Space') {
      e.preventDefault();
    }

    this._keys.add(code);

    if (this._phase === MATCH_PHASES.BUILD) {
      // 1-6 select block
      if (key >= '1' && key <= '6' && !e.repeat) {
        const idx = Number(key) - 1;
        const blockId = BLOCK_LIST[idx];
        if (blockId) {
          this.setSelectedBlock(blockId);
          this._onBlockSelect?.(blockId);
        }
        return;
      }
      if (code === 'Space' && !e.repeat) {
        this._onJump?.();
        return;
      }
      if ((code === 'KeyF' || code === 'KeyJ' || code === 'Enter') && !e.repeat) {
        this._onBuildAction?.();
        return;
      }
      if ((code === 'KeyX' || code === 'KeyR' || code === 'Backspace') && !e.repeat) {
        e.preventDefault();
        this._onRemoveToggle?.();
        return;
      }
    } else if (this._phase === MATCH_PHASES.BRAWL || this._phase === MATCH_PHASES.REVEAL) {
      if (code === 'Space' && !e.repeat) {
        this._onJump?.();
        return;
      }
      if (code === 'KeyF' || code === 'KeyJ') {
        this._keyFireHeld = true;
        if (!e.repeat && this._phase === MATCH_PHASES.BRAWL) {
          this._onFire?.();
        }
        return;
      }
      if ((code === 'ShiftLeft' || code === 'ShiftRight' || code === 'KeyK') && !e.repeat && this._phase === MATCH_PHASES.BRAWL) {
        this._onDash?.();
        return;
      }
    }
  }

  _handleKeyUp(e) {
    const code = e.code;
    this._keys.delete(code);
    if (code === 'KeyF' || code === 'KeyJ') {
      if (!this._keys.has('KeyF') && !this._keys.has('KeyJ')) {
        this._keyFireHeld = false;
      }
    }
  }

  // --- Public API ---

  setPhase(phase) {
    this._phase = phase || MATCH_PHASES.LOBBY;
    // Clear stuck active touches & fire state across phase transitions
    if (this._endJoyFn) this._endJoyFn();
    if (this._endFireFn) this._endFireFn();
    this._keyFireHeld = false;

    if (!this._dom.container) return;

    const isBuild = this._phase === MATCH_PHASES.BUILD;
    const isBrawl = this._phase === MATCH_PHASES.BRAWL;
    const isReveal = this._phase === MATCH_PHASES.REVEAL;

    this._dom.buildPanel.classList.toggle('hidden', !isBuild);
    this._dom.brawlPanel.classList.toggle('hidden', !(isBrawl || isReveal));
    this._dom.leftZone.classList.toggle('hidden', !(isBuild || isBrawl || isReveal));
    this._dom.fireBtn.classList.toggle('is-reveal', isReveal);
  }

  setSelectedBlock(blockId) {
    if (!blockId) return;
    this._selectedBlock = blockId;
    this._blockBtns.forEach(({ btn }, id) => {
      btn.classList.toggle('is-selected', id === blockId);
    });
  }

  updateHudState({ scrap, weaponId, weaponAmmo, dashCooldownFrac, phase, removeMode } = {}) {
    if (phase !== undefined && phase !== this._phase) {
      this.setPhase(phase);
    }

    if (!this._dom.container) return;

    if (typeof scrap === 'number' && scrap !== this._scrap) {
      this._scrap = scrap;
      this._blockBtns.forEach(({ btn, cost }) => {
        btn.classList.toggle('is-unaffordable', scrap < cost);
      });
    }

    if (weaponId !== undefined) {
      const def = WEAPONS[weaponId] || WEAPONS.plunger || { shortName: 'Plunger', color: '#ff4d6d' };
      const label = def.shortName || def.name || weaponId;
      const color = def.color || '#ff4d6d';
      if (this._weaponId !== weaponId) {
        this._weaponId = weaponId;
        this._dom.fireWeapon.textContent = label;
        this._dom.fireBtn.style.setProperty('--weapon-color', color);
      }
    }

    if (weaponAmmo !== undefined && weaponAmmo !== this._weaponAmmo) {
      this._weaponAmmo = weaponAmmo;
      const infinite =
        weaponAmmo === Infinity || weaponAmmo === null || Number.isNaN(weaponAmmo) || weaponAmmo < 0;
      this._dom.fireAmmo.textContent = infinite ? '∞' : String(Math.max(0, Math.floor(weaponAmmo)));
    }

    if (typeof dashCooldownFrac === 'number') {
      const frac = Math.max(0, Math.min(1, dashCooldownFrac));
      if (
        this._dashCdFrac === null ||
        Math.abs(frac - this._dashCdFrac) > 0.005 ||
        (frac === 0 && this._dashCdFrac !== 0)
      ) {
        this._dashCdFrac = frac;
        this._dom.dashCd.style.setProperty('--cd-frac', String(frac));
        this._dom.dashBtn.classList.toggle('is-cooling', frac > 0.01);
      }
    }

    if (typeof removeMode === 'boolean' && removeMode !== this._removeMode) {
      this._removeMode = removeMode;
      this._dom.digBtn.classList.toggle('is-active', removeMode);
      this._dom.buildBtn.classList.toggle('is-remove-mode', removeMode);
      if (this._dom.buildLabel) {
        this._dom.buildLabel.textContent = removeMode ? 'REMOVE' : 'BUILD';
      }
    }
  }

  _bindGamepadEvents() {
    if (typeof window === 'undefined') return;
    this._listen(window, 'gamepadconnected', (e) => {
      const gp = e.gamepad;
      if (!gp) return;
      this._padIndex = gp.index;
      this._padConnected = true;
      this._padPrevBtns = [];
      this._onGamepadChange?.(true, gp.id);
    });
    this._listen(window, 'gamepaddisconnected', (e) => {
      if (this._padIndex === e.gamepad?.index) {
        this._padIndex = null;
        this._padConnected = false;
        this._padMove.x = 0;
        this._padMove.y = 0;
        this._padTurn = 0;
        this._padPitch = 0;
        this._padFireHeld = false;
        this._padPrevBtns = [];
        this._onGamepadChange?.(false, e.gamepad?.id || '');
      }
    });
  }

  _cycleBlock(delta) {
    const idx = Math.max(0, BLOCK_LIST.indexOf(this._selectedBlock));
    const nextIdx = (idx + delta + BLOCK_LIST.length) % BLOCK_LIST.length;
    const nextId = BLOCK_LIST[nextIdx];
    if (nextId) {
      this.setSelectedBlock(nextId);
      this._onBlockSelect?.(nextId);
    }
  }

  rumble(durationMs = 70, weakMagnitude = 0.25, strongMagnitude = 0.15) {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return;
    const pads = navigator.getGamepads();
    const gp = this._padIndex !== null ? pads[this._padIndex] : pads.find((p) => p && p.connected);
    const act = gp?.vibrationActuator;
    if (act && typeof act.playEffect === 'function') {
      try {
        act.playEffect('dual-rumble', { duration: durationMs, weakMagnitude, strongMagnitude }).catch(() => {});
      } catch {}
    }
  }

  pollGamepad() {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return;
    const pads = navigator.getGamepads();
    let gp = this._padIndex !== null ? pads[this._padIndex] : null;
    if (!gp || !gp.connected) {
      gp = null;
      for (let i = 0; i < pads.length; i++) {
        if (pads[i] && pads[i].connected) {
          gp = pads[i];
          this._padIndex = gp.index;
          if (!this._padConnected) {
            this._padConnected = true;
            this._onGamepadChange?.(true, gp.id);
          }
          break;
        }
      }
    }
    if (!gp) {
      this._padMove.x = 0;
      this._padMove.y = 0;
      this._padTurn = 0;
      this._padPitch = 0;
      this._padFireHeld = false;
      return;
    }

    const deadzone = 0.16;
    const applyDz = (v) => {
      const a = Math.abs(v);
      if (a < deadzone) return 0;
      return Math.sign(v) * Math.min(1, (a - deadzone) / (1 - deadzone));
    };

    // Left stick + D-Pad movement
    let mx = applyDz(gp.axes?.[0] || 0);
    let my = applyDz(gp.axes?.[1] || 0);
    const btnDown = (i) => {
      const b = gp.buttons?.[i];
      if (!b) return false;
      return Boolean(b.pressed || (typeof b.value === 'number' && b.value > 0.35));
    };
    if (btnDown(14)) mx -= 1; // D-Pad Left
    if (btnDown(15)) mx += 1; // D-Pad Right
    if (btnDown(12)) my -= 1; // D-Pad Up
    if (btnDown(13)) my += 1; // D-Pad Down
    const mLen = Math.hypot(mx, my);
    if (mLen > 1) {
      mx /= mLen;
      my /= mLen;
    }
    this._padMove.x = mx;
    this._padMove.y = my;

    // Right stick 3D camera yaw/pitch
    this._padTurn = -applyDz(gp.axes?.[2] || 0);
    this._padPitch = applyDz(gp.axes?.[3] || 0);

    // Edge-triggered button actions
    const justPressed = (i) => btnDown(i) && !this._padPrevBtns[i];

    const isBuild = this._phase === MATCH_PHASES.BUILD;
    const isBrawl = this._phase === MATCH_PHASES.BRAWL;
    const isReveal = this._phase === MATCH_PHASES.REVEAL;

    if (isBuild) {
      if (justPressed(0)) { this._onJump?.(); this.rumble(45, 0.2, 0.08); } // A/Cross: Jump
      if (justPressed(7) || justPressed(3)) { this._onBuildAction?.(); this.rumble(55, 0.3, 0.15); } // RT/R2 or Y: Build
      if (justPressed(2) || justPressed(6) || justPressed(1)) { this._onRemoveToggle?.(); } // X/B/LT: Dig toggle
      if (justPressed(5)) this._cycleBlock(1);  // RB/R1: Next block
      if (justPressed(4)) this._cycleBlock(-1); // LB/L1: Prev block
      this._padFireHeld = false;
    } else if (isBrawl || isReveal) {
      if (justPressed(0)) { this._onJump?.(); this.rumble(45, 0.2, 0.08); } // A/Cross: Jump
      if (isBrawl && (justPressed(1) || justPressed(2) || justPressed(6))) {
        this._onDash?.();
        this.rumble(80, 0.4, 0.2);
      } // B/X/LT: Dash
      const fireDown = isBrawl && (btnDown(7) || btnDown(5)); // RT/R2 or RB/R1: Holdable Fire
      if (fireDown && !this._padFireHeld) {
        this._onFire?.();
        this.rumble(50, 0.3, 0.2);
      }
      this._padFireHeld = fireDown;
    } else {
      this._padFireHeld = false;
    }

    // Store previous button states
    const count = gp.buttons?.length || 0;
    for (let i = 0; i < count; i++) {
      this._padPrevBtns[i] = btnDown(i);
    }
  }

  getMoveVector() {
    let kx = 0;
    let ky = 0;
    if (this._keys.has('KeyA') || this._keys.has('ArrowLeft')) kx -= 1;
    if (this._keys.has('KeyD') || this._keys.has('ArrowRight')) kx += 1;
    if (this._keys.has('KeyW') || this._keys.has('ArrowUp')) ky -= 1;
    if (this._keys.has('KeyS') || this._keys.has('ArrowDown')) ky += 1;

    let x = this._joyVec.x + this._padMove.x + kx;
    let y = this._joyVec.y + this._padMove.y + ky;
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    return { x, y };
  }

  getCameraTurn() {
    let turn = this._padTurn;
    if (this._keys.has('KeyQ')) turn += 1;
    if (this._keys.has('KeyE')) turn -= 1;
    return Math.max(-1, Math.min(1, turn));
  }

  getCameraPitch() {
    return this._padPitch;
  }

  getAimVector() {
    return { x: 0, y: 0, active: false };
  }

  isFireHeld() {
    return this._phase === MATCH_PHASES.BRAWL && (this._touchFireHeld || this._keyFireHeld || this._padFireHeld);
  }

  setVisible(visible) {
    if (!this.root) return;
    this.root.classList.toggle('hidden', !visible);
    if (this._dom.container) {
      this._dom.container.classList.toggle('hidden', !visible);
    }
    if (!visible) {
      this.reset();
    }
  }

  reset() {
    this._keys.clear();
    this._keyFireHeld = false;
    this._padFireHeld = false;
    this._padMove.x = 0;
    this._padMove.y = 0;
    this._padTurn = 0;
    this._padPitch = 0;
    if (this._endJoyFn) this._endJoyFn();
    else {
      this._joyVec.x = 0;
      this._joyVec.y = 0;
      this._joyActive = false;
      this._joyMode = null;
      this._joyId = null;
    }
    if (this._endFireFn) this._endFireFn();
    else {
      this._touchFireHeld = false;
      this._fireMode = null;
      this._fireId = null;
    }
    if (this._dom.container) {
      this._dom.container.querySelectorAll('.is-pressed').forEach((el) => el.classList.remove('is-pressed'));
    }
  }

  destroy() {
    this.reset();
    while (this._cleanups.length > 0) {
      const fn = this._cleanups.pop();
      try { fn(); } catch {}
    }
    this._blockBtns.clear();
    if (this._dom.container && this._dom.container.parentNode) {
      this._dom.container.parentNode.removeChild(this._dom.container);
    }
    this._dom = {};
  }
}
