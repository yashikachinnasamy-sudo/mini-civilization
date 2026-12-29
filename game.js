/**
 * Mini Civilisation — Phase 1: Project Initialization
 * Core architecture:
 *  1. Constants & Configuration
 *  2. Collision System (AABB, Circle-Circle, Circle-AABB + MTV Resolution)
 *  3. Audio Engine (optional Web Audio synthesized SFX)
 *  4. Procedural Sprite Atlas (offscreen canvas sprites with walk frames)
 *  5. Custom Game State Machine (BOOT, MENU, PLAYING, PAUSED, VICTORY, GAME_OVER)
 *  6. Responsive Single-Screen Canvas & Delta-Time Game Loop
 *  7. Entities, AI, Placement, Combat, Particles & HUD Binding
 */
(function (root) {
  "use strict";

  // =========================================================================
  // 1. Constants & Configuration
  // =========================================================================
  const WORLD_W = 1280;
  const WORLD_H = 720;
  const TILE_SIZE = 44; // Grid cell size for snapping buildings
  const ISLAND_CX = WORLD_W / 2;
  const ISLAND_CY = WORLD_H / 2 + 12;
  const ISLAND_RX = 530;
  const ISLAND_RY = 278;

  // Visible Settlement Areas (empty land plots for grid-based building)
  const SETTLEMENT_ZONES = Object.freeze([
    { name: "West Hamlet Plot", x: 376, y: 276, w: 176, h: 176 },
    { name: "East Hamlet Plot", x: 728, y: 276, w: 176, h: 176 },
  ]);

  // Top-down winding river & bridge crossings
  const RIVER_RECTS = Object.freeze([
    { x: 228, y: 120, w: 46, h: 480 },
  ]);
  const BRIDGES = Object.freeze([
    { x: 222, y: 334, w: 58, h: 52 },
  ]);

  // Blocked Land Areas (rocky/marsh terrain restricting building & movement)
  const BLOCKED_AREAS = Object.freeze([
    { name: "Rocky Cliff", x: 588, y: 132, w: 104, h: 54 },
    { name: "Marshland", x: 860, y: 472, w: 96, h: 58 },
  ]);

  const MAX_DT = 0.05; // Clamp delta time to prevent tunneling after tab switch
  const DAY_DURATION = 26; // seconds per in-game day

  const GameState = Object.freeze({
    BOOT: "BOOT",
    MENU: "MENU",
    PLAYING: "PLAYING",
    PAUSED: "PAUSED",
    VICTORY: "VICTORY",
    GAME_OVER: "GAME_OVER",
  });

  const BUILDINGS = Object.freeze({
    house: {
      name: "House",
      cost: { wood: 25, food: 0, stone: 10, gold: 0 },
      w: 58,
      h: 44,
      hp: 80,
      popBonus: 3,
      buildRadius: 34,
    },
    farm: {
      name: "Farm",
      cost: { wood: 20, food: 15, stone: 0, gold: 0 },
      w: 76,
      h: 52,
      hp: 60,
      popBonus: 0,
      buildRadius: 38,
    },
    storage: {
      name: "Storage",
      cost: { wood: 25, food: 0, stone: 15, gold: 0 },
      w: 56,
      h: 44,
      hp: 100,
      popBonus: 0,
      gatherBonus: 2,
      buildRadius: 34,
    },
    lumber: {
      name: "Lumber Mill",
      cost: { wood: 25, food: 0, stone: 10, gold: 0 },
      w: 56,
      h: 44,
      hp: 90,
      popBonus: 0,
      buildRadius: 34,
    },
    mine: {
      name: "Mine",
      cost: { wood: 30, food: 0, stone: 15, gold: 0 },
      w: 56,
      h: 44,
      hp: 110,
      popBonus: 0,
      buildRadius: 34,
    },
    tower: {
      name: "Watchtower",
      cost: { wood: 30, food: 0, stone: 25, gold: 10 },
      w: 44,
      h: 52,
      hp: 130,
      popBonus: 0,
      range: 250,
      fireCooldown: 1.05,
      damage: 16,
      buildRadius: 30,
    },
  });

  const VILLAGER_COST = { wood: 0, food: 25, stone: 0, gold: 0 };

  const TECH_STAGE_2 = Object.freeze({
    name: "Advanced Civilization",
    cost: { wood: 80, food: 60, stone: 50, gold: 30 },
  });

  const TECH_STAGE_1 = Object.freeze({
    tools: {
      name: "Woodcraft Tools",
      cost: { wood: 35, food: 0, stone: 15, gold: 0 },
      minPop: 4,
    },
    masonry: {
      name: "Stone Masonry",
      cost: { wood: 30, food: 0, stone: 25, gold: 0 },
      minPop: 5,
    },
    granary: {
      name: "Granary Silos",
      cost: { wood: 40, food: 30, stone: 0, gold: 0 },
      minPop: 6,
    },
    optics: {
      name: "Tower Optics",
      cost: { wood: 25, food: 0, stone: 20, gold: 10 },
      minPop: 4,
    },
  });

  const LEVELS = Object.freeze([
    {
      name: "Sunlit Hamlet",
      raiderDelay: 28,
      startRes: { wood: 40, food: 40, stone: 20, gold: 15 },
      goal: { population: 6, advancedBuildings: 2 },
    },
    {
      name: "Timberholm",
      raiderDelay: 21,
      startRes: { wood: 35, food: 35, stone: 15, gold: 10 },
      goal: { population: 8, advancedBuildings: 3 },
    },
    {
      name: "Ironcrest",
      raiderDelay: 15,
      startRes: { wood: 30, food: 30, stone: 15, gold: 10 },
      goal: { population: 10, advancedBuildings: 4 },
    },
  ]);

  // =========================================================================
  // 2. Collision Detection & Resolution Module
  //    Exposed for automated testing in Node as well as in-browser runtime.
  // =========================================================================
  const Collision = {
    /** Axis-Aligned Bounding Box overlap check */
    checkAABB(a, b) {
      return (
        a.x < b.x + b.w &&
        a.x + a.w > b.x &&
        a.y < b.y + b.h &&
        a.y + a.h > b.y
      );
    },

    /** Circle vs Circle overlap check */
    checkCircle(a, b) {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const rSum = a.r + b.r;
      const distSq = dx * dx + dy * dy;
      return distSq < rSum * rSum;
    },

    /** Circle vs AABB overlap check, returning contact details or null */
    checkCircleAABB(circle, box) {
      const closestX = Math.max(box.x, Math.min(circle.x, box.x + box.w));
      const closestY = Math.max(box.y, Math.min(circle.y, box.y + box.h));
      const dx = circle.x - closestX;
      const dy = circle.y - closestY;
      const distSq = dx * dx + dy * dy;

      if (distSq >= circle.r * circle.r) return null;

      const dist = Math.sqrt(distSq);
      if (dist > 0.0001) {
        return {
          nx: dx / dist,
          ny: dy / dist,
          overlap: circle.r - dist,
          cx: closestX,
          cy: closestY,
        };
      }

      // Circle center is inside the box — push out along shallowest axis
      const left = Math.abs(circle.x - box.x);
      const right = Math.abs(box.x + box.w - circle.x);
      const top = Math.abs(circle.y - box.y);
      const bottom = Math.abs(box.y + box.h - circle.y);
      const minEdge = Math.min(left, right, top, bottom);

      if (minEdge === left) return { nx: -1, ny: 0, overlap: left + circle.r, cx: box.x, cy: circle.y };
      if (minEdge === right) return { nx: 1, ny: 0, overlap: right + circle.r, cx: box.x + box.w, cy: circle.y };
      if (minEdge === top) return { nx: 0, ny: -1, overlap: top + circle.r, cx: circle.x, cy: box.y };
      return { nx: 0, ny: 1, overlap: bottom + circle.r, cx: circle.x, cy: box.y + box.h };
    },

    /** Resolve overlap between two circles using MTV separation */
    resolveCircleCircle(a, b, aWeight = 0.5) {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const rSum = a.r + b.r;
      const distSq = dx * dx + dy * dy;
      if (distSq >= rSum * rSum) return null;

      const dist = Math.sqrt(distSq);
      let nx = 1;
      let ny = 0;
      if (dist > 0.0001) {
        nx = dx / dist;
        ny = dy / dist;
      }
      const overlap = rSum - dist;
      const bWeight = 1 - aWeight;

      a.x -= nx * overlap * aWeight;
      a.y -= ny * overlap * aWeight;
      b.x += nx * overlap * bWeight;
      b.y += ny * overlap * bWeight;

      return {
        nx,
        ny,
        overlap,
        cx: a.x + nx * a.r,
        cy: a.y + ny * a.r,
      };
    },

    /** Resolve overlap between a moving circle and a static AABB */
    resolveCircleAABB(circle, box) {
      const hit = Collision.checkCircleAABB(circle, box);
      if (!hit) return null;
      circle.x += hit.nx * hit.overlap;
      circle.y += hit.ny * hit.overlap;
      return hit;
    },

    /** Keep a point/circle inside the elliptical walkable island shoreline */
    clampToIsland(entity, margin = 16) {
      const rx = ISLAND_RX - entity.r - margin;
      const ry = ISLAND_RY - entity.r - margin;
      const nx = (entity.x - ISLAND_CX) / rx;
      const ny = (entity.y - ISLAND_CY) / ry;
      const norm = Math.sqrt(nx * nx + ny * ny);
      if (norm > 1) {
        entity.x = ISLAND_CX + (nx / norm) * rx;
        entity.y = ISLAND_CY + (ny / norm) * ry;
        return true;
      }
      return false;
    },
  };

  /** Utility: build AABB object from center-anchored rect */
  function getEntityAABB(e) {
    return {
      x: e.x - e.hw,
      y: e.y - e.hh,
      w: e.hw * 2,
      h: e.hh * 2,
    };
  }

  /** Utility: check if point is safely inside the island ellipse */
  function isInsideIsland(x, y, margin = 38) {
    const rx = ISLAND_RX - margin;
    const ry = ISLAND_RY - margin;
    const dx = (x - ISLAND_CX) / rx;
    const dy = (y - ISLAND_CY) / ry;
    return dx * dx + dy * dy <= 1;
  }

  /** Utility: create deterministic-friendly seeded PRNG */
  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function dist(ax, ay, bx, by) {
    return Math.hypot(bx - ax, by - ay);
  }

  // Export core testable modules if loaded in Node.js (CommonJS)
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { Collision, GameState, BUILDINGS, WORLD_W, WORLD_H, getEntityAABB, isInsideIsland };
    if (typeof window === "undefined") return;
  }

  // =========================================================================
  // 3. Lightweight Web Audio Synthesizer (zero external audio files)
  // =========================================================================
  class SoundEngine {
    constructor() {
      this.enabled = true;
      this.ctx = null;
    }

    unlock() {
      if (!this.ctx && (window.AudioContext || window.webkitAudioContext)) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AudioCtx();
      }
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
    }

    toggle() {
      this.enabled = !this.enabled;
      return this.enabled;
    }

    tone(freq, duration = 0.08, type = "triangle", gain = 0.06, slideTo = null) {
      if (!this.enabled || !this.ctx || this.ctx.state !== "running") return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const amp = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
      amp.gain.setValueAtTime(gain, now);
      amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(amp);
      amp.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + duration);
    }

    gather(kind) {
      if (kind === "wood") this.tone(190, 0.07, "square", 0.03, 120);
      else if (kind === "food") this.tone(420, 0.07, "sine", 0.04, 520);
      else if (kind === "stone") this.tone(150, 0.06, "triangle", 0.05, 95);
      else this.tone(660, 0.09, "sine", 0.045, 880);
    }

    deposit() {
      this.tone(523, 0.08, "triangle", 0.045, 659);
      setTimeout(() => this.tone(784, 0.11, "triangle", 0.04, 988), 55);
    }

    build() {
      this.tone(240, 0.09, "triangle", 0.06, 360);
      setTimeout(() => this.tone(360, 0.12, "triangle", 0.05, 480), 75);
    }

    hit() {
      this.tone(140, 0.08, "sawtooth", 0.035, 80);
    }

    arrow() {
      this.tone(540, 0.06, "sine", 0.025, 290);
    }

    click() {
      this.tone(420, 0.035, "sine", 0.025, 520);
    }

    victory() {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, i) => setTimeout(() => this.tone(n, 0.22, "triangle", 0.06), i * 110));
    }

    defeat() {
      const notes = [330, 294, 247, 196];
      notes.forEach((n, i) => setTimeout(() => this.tone(n, 0.24, "sawtooth", 0.04), i * 130));
    }
  }

  // =========================================================================
  // 4. Procedural Sprite Atlas (offscreen cached vector/pixel sprites)
  // =========================================================================
  function makeCanvas(w, h, drawFn) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d");
    drawFn(g, w, h);
    return c;
  }

  function createSpriteAtlas() {
    const sprites = {};

    // Pine Tree
    sprites.tree = makeCanvas(64, 82, (g) => {
      // Trunk
      g.fillStyle = "#6c4829";
      g.fillRect(27, 54, 10, 22);
      g.fillStyle = "#855b34";
      g.fillRect(29, 54, 4, 20);
      // Foliage layers
      const layers = [
        { y: 58, w: 28, h: 28, c: "#1f5f35" },
        { y: 43, w: 23, h: 26, c: "#287643" },
        { y: 29, w: 17, h: 23, c: "#349253" },
      ];
      for (const l of layers) {
        g.fillStyle = l.c;
        g.beginPath();
        g.moveTo(32, l.y - l.h);
        g.lineTo(32 - l.w, l.y);
        g.lineTo(32 + l.w, l.y);
        g.closePath();
        g.fill();
        // Sun highlight on left slope
        g.fillStyle = "rgba(182, 232, 146, 0.2)";
        g.beginPath();
        g.moveTo(32, l.y - l.h);
        g.lineTo(32 - l.w + 3, l.y - 2);
        g.lineTo(32, l.y - 4);
        g.closePath();
        g.fill();
      }
    });

    // Berry Bush
    sprites.berry = makeCanvas(48, 42, (g) => {
      const puffs = [
        [15, 25, 11, "#2f783d"],
        [33, 25, 11, "#286935"],
        [24, 19, 13, "#3c8e4b"],
      ];
      for (const [x, y, r, c] of puffs) {
        g.fillStyle = c;
        g.beginPath();
        g.arc(x, y, r, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = "rgba(195, 240, 150, 0.22)";
      g.beginPath();
      g.arc(20, 15, 7, 0, Math.PI * 2);
      g.fill();
      const berries = [[16, 22], [24, 14], [30, 20], [21, 26], [33, 27], [13, 28]];
      for (const [x, y] of berries) {
        g.fillStyle = "#d93b46";
        g.beginPath();
        g.arc(x, y, 3, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "#ff9ea5";
        g.fillRect(x - 1, y - 2, 1.5, 1.5);
      }
    });

    // Stone Node
    sprites.stone = makeCanvas(56, 44, (g) => {
      g.fillStyle = "#6b7680";
      g.beginPath();
      g.moveTo(8, 35);
      g.lineTo(14, 16);
      g.lineTo(30, 10);
      g.lineTo(47, 19);
      g.lineTo(50, 35);
      g.closePath();
      g.fill();

      g.fillStyle = "#8c97a2";
      g.beginPath();
      g.moveTo(14, 16);
      g.lineTo(30, 10);
      g.lineTo(35, 26);
      g.lineTo(12, 31);
      g.closePath();
      g.fill();

      g.fillStyle = "#adb7c0";
      g.beginPath();
      g.moveTo(16, 17);
      g.lineTo(29, 12);
      g.lineTo(26, 21);
      g.closePath();
      g.fill();
    });

    // Gold Vein
    sprites.gold = makeCanvas(56, 44, (g) => {
      g.fillStyle = "#6e6556";
      g.beginPath();
      g.moveTo(8, 36);
      g.lineTo(13, 17);
      g.lineTo(29, 11);
      g.lineTo(47, 18);
      g.lineTo(49, 36);
      g.closePath();
      g.fill();

      g.fillStyle = "#8d826e";
      g.beginPath();
      g.moveTo(13, 17);
      g.lineTo(29, 11);
      g.lineTo(33, 27);
      g.lineTo(12, 31);
      g.closePath();
      g.fill();

      const veins = [[20, 22, 6, 4], [32, 19, 7, 4], [25, 30, 6, 3], [38, 28, 5, 3]];
      for (const [x, y, w, h] of veins) {
        g.fillStyle = "#eab31f";
        g.fillRect(x, y, w, h);
        g.fillStyle = "#fff199";
        g.fillRect(x + 1, y, Math.max(2, w - 3), 1.5);
      }
    });

    // Town Hall
    sprites.townhall = makeCanvas(128, 120, (g) => {
      // Stone foundation
      g.fillStyle = "#899196";
      g.fillRect(16, 78, 96, 32);
      g.fillStyle = "#a2a9ae";
      g.fillRect(16, 78, 96, 6);
      // Timber walls
      g.fillStyle = "#efe0be";
      g.fillRect(22, 48, 84, 34);
      g.fillStyle = "#6c4829";
      for (const x of [22, 44, 78, 100]) g.fillRect(x, 48, 6, 34);
      // Arched doorway
      g.fillStyle = "#5b361a";
      g.beginPath();
      g.roundRect(53, 74, 22, 32, [10, 10, 0, 0]);
      g.fill();
      g.fillStyle = "#d9a01f";
      g.beginPath();
      g.arc(70, 91, 2, 0, Math.PI * 2);
      g.fill();
      // Windows
      g.fillStyle = "#f2c14e";
      g.fillRect(31, 58, 10, 11);
      g.fillRect(87, 58, 10, 11);
      // Terracotta roof
      g.fillStyle = "#a8442c";
      g.beginPath();
      g.moveTo(10, 52);
      g.lineTo(64, 16);
      g.lineTo(118, 52);
      g.closePath();
      g.fill();
      g.fillStyle = "#c95b3d";
      g.beginPath();
      g.moveTo(10, 52);
      g.lineTo(64, 16);
      g.lineTo(64, 52);
      g.closePath();
      g.fill();
      // Roof beam & banner pole
      g.fillStyle = "#6d2919";
      g.fillRect(10, 50, 108, 4);
      g.fillStyle = "#5a3d22";
      g.fillRect(62, 2, 4, 20);
      g.fillStyle = "#2c7a4b";
      g.beginPath();
      g.moveTo(66, 4);
      g.lineTo(88, 9);
      g.lineTo(66, 15);
      g.closePath();
      g.fill();
      g.fillStyle = "#f3d16c";
      g.fillRect(69, 8, 4, 3);
    });

    // House
    sprites.house = makeCanvas(72, 68, (g) => {
      g.fillStyle = "#f0e3c6";
      g.fillRect(13, 34, 46, 26);
      g.fillStyle = "#dfd0ad";
      g.fillRect(42, 34, 17, 26);
      g.fillStyle = "#6e4727";
      g.fillRect(13, 34, 4, 26);
      g.fillRect(55, 34, 4, 26);
      g.fillStyle = "#5c361a";
      g.fillRect(29, 44, 14, 16);
      g.fillStyle = "#f6cb5d";
      g.fillRect(19, 41, 7, 7);
      g.fillRect(46, 41, 7, 7);
      // Chimney
      g.fillStyle = "#7a7d80";
      g.fillRect(44, 13, 9, 15);
      // Roof
      g.fillStyle = "#b85432";
      g.beginPath();
      g.moveTo(6, 36);
      g.lineTo(36, 12);
      g.lineTo(66, 36);
      g.closePath();
      g.fill();
      g.fillStyle = "#d46e48";
      g.beginPath();
      g.moveTo(6, 36);
      g.lineTo(36, 12);
      g.lineTo(36, 36);
      g.closePath();
      g.fill();
    });

    // Farm
    sprites.farm = makeCanvas(86, 60, (g) => {
      g.fillStyle = "#7a532a";
      g.beginPath();
      g.roundRect(4, 6, 78, 48, 8);
      g.fill();
      for (let i = 0; i < 6; i++) {
        const y = 12 + i * 7;
        g.fillStyle = i % 2 === 0 ? "#5e3e1e" : "#6c4824";
        g.fillRect(10, y, 66, 4);
        g.fillStyle = i % 2 === 0 ? "#d9bc45" : "#89b842";
        for (let x = 13; x < 74; x += 8) {
          g.fillRect(x, y - 2, 5, 4);
        }
      }
      // Corner fence posts
      g.strokeStyle = "#b68854";
      g.lineWidth = 3;
      g.strokeRect(5, 7, 76, 46);
    });

    // Storage Barn
    sprites.storage = makeCanvas(68, 60, (g) => {
      g.fillStyle = "#8c959c";
      g.fillRect(10, 44, 48, 10);
      g.fillStyle = "#dfc699";
      g.fillRect(12, 24, 44, 22);
      g.fillStyle = "#6c4829";
      g.fillRect(12, 24, 5, 22);
      g.fillRect(51, 24, 5, 22);
      g.fillRect(26, 30, 16, 16);
      g.fillStyle = "#8b5a2b";
      g.beginPath();
      g.moveTo(6, 26);
      g.lineTo(34, 8);
      g.lineTo(62, 26);
      g.closePath();
      g.fill();
      g.fillStyle = "#a8703b";
      g.beginPath();
      g.moveTo(6, 26);
      g.lineTo(34, 8);
      g.lineTo(34, 26);
      g.closePath();
      g.fill();
    });

    // Watchtower
    sprites.tower = makeCanvas(60, 82, (g) => {
      g.fillStyle = "#7c858c";
      g.beginPath();
      g.moveTo(15, 74);
      g.lineTo(19, 26);
      g.lineTo(41, 26);
      g.lineTo(45, 74);
      g.closePath();
      g.fill();
      g.fillStyle = "#98a2a9";
      g.fillRect(19, 26, 11, 48);
      // Battlements
      g.fillStyle = "#626a70";
      g.fillRect(13, 18, 34, 12);
      g.fillRect(13, 12, 7, 8);
      g.fillRect(26, 12, 8, 8);
      g.fillRect(40, 12, 7, 8);
      // Narrow arrow slits
      g.fillStyle = "#2b2f33";
      g.fillRect(28, 38, 4, 10);
      g.fillRect(28, 56, 4, 9);
      // Flag
      g.fillStyle = "#4d341f";
      g.fillRect(42, 0, 2, 16);
      g.fillStyle = "#2d75b8";
      g.beginPath();
      g.moveTo(44, 1);
      g.lineTo(56, 5);
      g.lineTo(44, 9);
      g.closePath();
      g.fill();
    });

    // Helper for character walk frames
    function drawPerson(g, tunic, cloak, hair, stepOffset, isChief, isRaider) {
      // Legs
      g.fillStyle = isRaider ? "#3a2a26" : "#4f3a27";
      g.fillRect(11, 25 + stepOffset, 4, 7);
      g.fillRect(17, 25 - stepOffset, 4, 7);
      // Body tunic
      g.fillStyle = tunic;
      g.beginPath();
      g.roundRect(8, 15, 16, 13, 4);
      g.fill();
      if (cloak) {
        g.fillStyle = cloak;
        g.fillRect(8, 16, 5, 12);
      }
      // Head
      g.fillStyle = "#f2c9a0";
      g.beginPath();
      g.arc(16, 11, 5.5, 0, Math.PI * 2);
      g.fill();
      // Hair / Helmet
      g.fillStyle = hair;
      g.beginPath();
      g.arc(16, 9, 5.5, Math.PI, Math.PI * 2);
      g.fill();
      // Eyes
      g.fillStyle = "#2b2118";
      g.fillRect(14, 10.5, 1.5, 1.5);
      g.fillRect(17.5, 10.5, 1.5, 1.5);
      if (isChief) {
        // Golden crown headband
        g.fillStyle = "#f4c430";
        g.fillRect(11, 6, 10, 2.5);
        g.fillRect(15, 3, 2.5, 3);
      }
      if (isRaider) {
        // Small axe blade
        g.fillStyle = "#6c4829";
        g.fillRect(24, 12, 2, 13);
        g.fillStyle = "#c4ccd2";
        g.fillRect(25, 11, 5, 5);
      }
    }

    sprites.chief_0 = makeCanvas(32, 34, (g) => drawPerson(g, "#2c7a4b", "#c9921d", "#5c3b1e", 1, true, false));
    sprites.chief_1 = makeCanvas(32, 34, (g) => drawPerson(g, "#2c7a4b", "#c9921d", "#5c3b1e", -1, true, false));
    sprites.villager_0 = makeCanvas(32, 34, (g) => drawPerson(g, "#2f74b5", null, "#6a472a", 1, false, false));
    sprites.villager_1 = makeCanvas(32, 34, (g) => drawPerson(g, "#2f74b5", null, "#6a472a", -1, false, false));
    sprites.raider_0 = makeCanvas(32, 34, (g) => drawPerson(g, "#9f2f26", "#42211d", "#2c1e1a", 1, false, true));
    sprites.raider_1 = makeCanvas(32, 34, (g) => drawPerson(g, "#9f2f26", "#42211d", "#2c1e1a", -1, false, true));

    // Static Boulder Obstacle
    sprites.boulder = makeCanvas(52, 44, (g) => {
      g.fillStyle = "#5b636b";
      g.beginPath();
      g.ellipse(26, 26, 21, 14, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#76808a";
      g.beginPath();
      g.ellipse(23, 22, 16, 10, -0.2, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#96a1ab";
      g.beginPath();
      g.ellipse(19, 18, 8, 5, -0.2, 0, Math.PI * 2);
      g.fill();
    });

    return sprites;
  }

  // =========================================================================
  // 5. Main Game Engine
  // =========================================================================
  class MiniCivGame {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.sound = new SoundEngine();
      this.sprites = createSpriteAtlas();

      // Viewport transform (responsive single-screen scaling)
      this.viewW = 1;
      this.viewH = 1;
      this.scale = 1;
      this.offsetX = 0;
      this.offsetY = 0;

      // Timing & Loop telemetry
      this.rafId = null;
      this.lastTime = 0;
      this.dt = 0;
      this.elapsed = 0;
      this.fps = 60;
      this.fpsAccum = 0;
      this.fpsFrames = 0;

      // Debug & UI options
      this.showHitboxes = false;
      this.toastTimer = 0;

      // State Machine
      this.state = GameState.BOOT;
      this.endlessMode = false;
      this.selectedLevelIndex = 0;
      this.simSpeed = 1.0;

      // Input state
      this.keys = new Set();
      this.pointerWorld = { x: ISLAND_CX, y: ISLAND_CY, inside: false };
      this.buildMode = null;

      // World state
      this.resetWorldData();

      // Bind DOM elements
      this.ui = this.collectUI();
      this.bindEvents();
      this.handleResize();

      // Decorative ocean/island ambient details (persistent across resets)
      this.flowers = this.createFlowers();
      this.waveSeeds = Array.from({ length: 18 }, (_, i) => ({
        angle: (i / 18) * Math.PI * 2,
        phase: i * 1.13,
      }));

      // State handlers
      this.stateHandlers = {
        [GameState.BOOT]: {
          onEnter: () => this.setState(GameState.MENU),
          update: () => {},
          render: () => {},
        },
        [GameState.MENU]: {
          onEnter: () => {
            this.buildMode = null;
            this.syncOverlays();
          },
          update: (dt) => this.updateAmbient(dt),
          render: (ctx) => this.renderWorld(ctx),
        },
        [GameState.PLAYING]: {
          onEnter: () => this.syncOverlays(),
          update: (dt) => this.updateSimulation(dt),
          render: (ctx) => this.renderWorld(ctx),
        },
        [GameState.PAUSED]: {
          onEnter: () => {
            this.updateModalStats(this.ui.pauseStats);
            this.syncOverlays();
          },
          update: () => {},
          render: (ctx) => this.renderWorld(ctx),
        },
        [GameState.VICTORY]: {
          onEnter: () => {
            this.sound.victory();
            this.spawnConfetti(ISLAND_CX, ISLAND_CY - 40, 46);
            this.updateModalStats(this.ui.victoryStats);
            this.syncOverlays();
          },
          update: (dt) => {
            this.elapsed += dt;
            this.updateParticles(dt);
          },
          render: (ctx) => this.renderWorld(ctx),
        },
        [GameState.GAME_OVER]: {
          onEnter: () => {
            this.sound.defeat();
            this.updateModalStats(this.ui.gameoverStats);
            this.syncOverlays();
          },
          update: (dt) => {
            this.elapsed += dt;
            this.updateParticles(dt);
          },
          render: (ctx) => this.renderWorld(ctx),
        },
      };

      this.setState(GameState.MENU);
      this.syncHUD();
      this.startLoop();
    }

    collectUI() {
      const $ = (id) => document.getElementById(id);
      return {
        hud: $("hud"),
        objectivePill: $("objective-pill"),
        objectiveItems: $("objective-items"),
        actionBar: $("action-bar"),
        buildBanner: $("build-banner"),
        buildBannerText: $("build-banner-text"),
        toast: $("toast"),
        resWood: $("res-wood"),
        resFood: $("res-food"),
        resStone: $("res-stone"),
        resGold: $("res-gold"),
        resPop: $("res-pop"),
        popGrowthStatus: $("pop-growth-status"),
        hudHpBar: $("hud-hp-bar"),
        hudHpText: $("hud-hp-text"),
        hudAge: $("hud-age"),
        hudTechStage: $("hud-tech-stage"),
        hudDay: $("hud-day"),
        hudScore: $("hud-score"),
        hudTimer: $("hud-timer"),
        hudStateBadge: $("hud-state-badge"),
        audioLabel: $("audio-label"),
        btnHitbox: $("btn-hitbox"),
        btnAudio: $("btn-audio"),
        btnPause: $("btn-pause"),
        btnRestart: $("btn-restart"),
        btnRecruit: $("btn-recruit"),
        btnFortify: $("btn-fortify"),
        btnRotateBuild: $("btn-rotate-build"),
        btnCancelBuild: $("btn-cancel-build"),
        buildButtons: Array.from(document.querySelectorAll("[data-build]")),
        techBar: $("tech-bar"),
        techProgress: $("tech-progress"),
        techButtons: Array.from(document.querySelectorAll("[data-tech]")),
        btnTechStage2: $("btn-tech-stage2"),
        stage2Req: $("stage2-req"),
        overlayMenu: $("overlay-menu"),
        overlayPause: $("overlay-pause"),
        overlayVictory: $("overlay-victory"),
        overlayGameover: $("overlay-gameover"),
        selectedLevelTag: $("selected-level-tag"),
        btnLevelSelect: $("btn-level-select"),
        btnInstructions: $("btn-instructions"),
        btnSettings: $("btn-settings"),
        panelLevels: $("panel-levels"),
        panelInstructions: $("panel-instructions"),
        panelSettings: $("panel-settings"),
        levelCards: Array.from(document.querySelectorAll(".level-card")),
        closePanelBtns: Array.from(document.querySelectorAll("[data-close-panel]")),
        btnSettingAudio: $("btn-setting-audio"),
        btnSettingHitbox: $("btn-setting-hitbox"),
        btnSettingSpeed: $("btn-setting-speed"),
        pauseStats: $("pause-stats"),
        victoryStats: $("victory-stats"),
        gameoverStats: $("gameover-stats"),
        btnStart: $("btn-start"),
        btnResume: $("btn-resume"),
        btnPauseRestart: $("btn-pause-restart"),
        btnPauseMenu: $("btn-pause-menu"),
        btnContinue: $("btn-continue"),
        btnNextLevel: $("btn-next-level"),
        btnVictoryRestart: $("btn-victory-restart"),
        btnVictoryMenu: $("btn-victory-menu"),
        btnRetry: $("btn-retry"),
        btnGameoverMenu: $("btn-gameover-menu"),
      };
    }

    getLevel() {
      return LEVELS[this.selectedLevelIndex] || LEVELS[0];
    }

    getGoal() {
      return this.getLevel().goal;
    }

    getSettlementZones() {
      if (this.selectedLevelIndex >= 1) {
        return [
          { name: "North Terrace (Limited)", x: 484, y: 188, w: 132, h: 132 },
          { name: "South Clearing (Limited)", x: 664, y: 400, w: 132, h: 132 },
        ];
      }
      return SETTLEMENT_ZONES;
    }

    getRivers() {
      if (this.selectedLevelIndex >= 1) {
        return [
          { x: 320, y: 110, w: 42, h: 500 },
          { x: 910, y: 110, w: 42, h: 500 },
        ];
      }
      return RIVER_RECTS;
    }

    getBridges() {
      if (this.selectedLevelIndex >= 1) {
        return [
          { x: 314, y: 240, w: 54, h: 48 },
          { x: 904, y: 420, w: 54, h: 48 },
        ];
      }
      return BRIDGES;
    }

    getBlockedAreas() {
      if (this.selectedLevelIndex >= 1) {
        return [
          { name: "North Gorge", x: 640, y: 130, w: 140, h: 64 },
          { name: "Sunken Marsh", x: 450, y: 460, w: 140, h: 64 },
          { name: "East Crag", x: 780, y: 240, w: 96, h: 80 },
        ];
      }
      return BLOCKED_AREAS;
    }

    resetWorldData() {
      const lvl = this.getLevel();
      this.endlessMode = false;
      this.buildMode = null;
      this.buildRotation = 0;
      this.selectedBuildingId = null;
      this.nextId = 1;

      this.resources = { ...lvl.startRes };
      this.day = 1;
      this.dayTimer = 0;
      this.age = 1;
      this.raiderTimer = lvl.raiderDelay;
      this.farmTimer = 0;
      this.popGrowthTimer = 0;
      this.upkeepTimer = 0;
      this.balanceTimer = 0;
      this.foodWarningShown = false;
      this.countdownTimer = 180; // 3:00 countdown timer
      this.hazardTimer = 16;
      this.fortifyTimer = 0;
      this.hazardWarnings = [];
      this.fires = [];
      this.tempBlockages = [];
      this.objNotified = { buildings: false, pop: false, wood: false };
      this.techs = { tools: false, masonry: false, granary: false, optics: false };
      this.stage2Unlocked = false;
      this.totalCollisions = 0;
      this.activeCollisions = 0;
      this.collisionContacts = [];
      this.stats = { gathered: 0, consumed: 0, built: 0, defeated: 0 };

      // Town Hall at center
      this.townHall = {
        id: this.nextId++,
        type: "townhall",
        x: ISLAND_CX,
        y: ISLAND_CY - 8,
        hw: 44,
        hh: 26,
        hp: 100,
        maxHp: 100,
        hitFlash: 0,
      };

      this.buildings = [];
      this.nodes = [];
      this.obstacles =
        this.selectedLevelIndex >= 1
          ? [
              { id: this.nextId++, kind: "boulder", x: ISLAND_CX - 180, y: ISLAND_CY - 120, hw: 20, hh: 12 },
              { id: this.nextId++, kind: "boulder", x: ISLAND_CX + 185, y: ISLAND_CY + 125, hw: 20, hh: 12 },
              { id: this.nextId++, kind: "boulder", x: ISLAND_CX - 90, y: ISLAND_CY + 135, hw: 20, hh: 12 },
              { id: this.nextId++, kind: "boulder", x: ISLAND_CX + 110, y: ISLAND_CY - 135, hw: 20, hh: 12 },
              { id: this.nextId++, kind: "boulder", x: ISLAND_CX + 20, y: ISLAND_CY + 195, hw: 20, hh: 12 },
            ]
          : [
              { id: this.nextId++, kind: "boulder", x: ISLAND_CX - 155, y: ISLAND_CY - 125, hw: 20, hh: 12 },
              { id: this.nextId++, kind: "boulder", x: ISLAND_CX + 165, y: ISLAND_CY + 115, hw: 20, hh: 12 },
              { id: this.nextId++, kind: "boulder", x: ISLAND_CX + 20, y: ISLAND_CY + 195, hw: 20, hh: 12 },
            ];
      this.units = [];
      this.raiders = [];
      this.arrows = [];
      this.particles = [];
      this.floatingTexts = [];
      this.clickMarker = null;

      this.populateResources();

      // Player-controlled Chief
      this.chief = {
        id: this.nextId++,
        kind: "chief",
        x: ISLAND_CX,
        y: ISLAND_CY + 62,
        vx: 0,
        vy: 0,
        r: 13,
        speed: 175,
        target: null,
        gatherTargetId: null,
        gatherCooldown: 0,
        animTime: 0,
        facing: 1,
        flash: 0,
      };

      // Starting autonomous villagers
      for (let i = 0; i < 3; i++) {
        const angle = (i / 3) * Math.PI * 2 + 0.4;
        this.spawnVillager(
          ISLAND_CX + Math.cos(angle) * 78,
          ISLAND_CY + Math.sin(angle) * 56
        );
      }
    }

    populateResources() {
      const placements = [
        // Pine tree groves
        ["tree", -380, -110], ["tree", -340, -145], ["tree", -320, -70],
        ["tree", -415, 25],  ["tree", -360, 75],   ["tree", -310, 120],
        ["tree", -240, -175],["tree", -175, -185], ["tree", 320, -140],
        ["tree", 375, -95],  ["tree", 405, -20],   ["tree", 345, 115],
        ["tree", 290, 155],  ["tree", 195, -185],  ["tree", 255, -165],
        ["tree", -185, 168], ["tree", -115, 195],  ["tree", 145, 185],
        // Berry bushes
        ["berry", -160, -72], ["berry", -190, 48], ["berry", 160, -68],
        ["berry", 195, 58],   ["berry", -52, -165],["berry", 62, 165],
        // Stone quarries
        ["stone", -280, -10], ["stone", 275, -20], ["stone", 10, -198],
        ["stone", -235, 130],
        // Gold veins
        ["gold", 315, 55], ["gold", -300, -125], ["gold", 230, -115],
      ];

      const specs = {
        tree: { hw: 15, hh: 12, maxAmount: 60, yield: 6 },
        berry: { hw: 16, hh: 11, maxAmount: 50, yield: 6 },
        stone: { hw: 20, hh: 12, maxAmount: 70, yield: 5 },
        gold: { hw: 20, hh: 12, maxAmount: 60, yield: 4 },
      };

      for (const [kind, ox, oy] of placements) {
        const s = specs[kind];
        this.nodes.push({
          id: this.nextId++,
          kind,
          x: ISLAND_CX + ox,
          y: ISLAND_CY + oy,
          hw: s.hw,
          hh: s.hh,
          amount: s.maxAmount,
          maxAmount: s.maxAmount,
          yield: s.yield,
          shake: 0,
        });
      }
    }

    createFlowers() {
      const palette = ["#fff4b8", "#f7b2c4", "#ffffff", "#ffd97d"];
      const list = [];
      for (let i = 0; i < 42; i++) {
        const angle = (i * 2.39996) % (Math.PI * 2);
        const rad = 0.34 + ((i * 37) % 58) / 100;
        list.push({
          x: ISLAND_CX + Math.cos(angle) * (ISLAND_RX - 52) * rad,
          y: ISLAND_CY + Math.sin(angle) * (ISLAND_RY - 44) * rad,
          c: palette[i % palette.length],
          s: 2 + (i % 2),
        });
      }
      return list;
    }

    spawnVillager(x, y) {
      this.units.push({
        id: this.nextId++,
        kind: "villager",
        x,
        y,
        vx: 0,
        vy: 0,
        r: 11,
        speed: 110,
        task: "idle", // idle | gathering | returning
        targetNodeId: null,
        cargoKind: null,
        cargoAmount: 0,
        gatherCooldown: 0,
        animTime: Math.random() * 5,
        facing: 1,
        flash: 0,
      });
    }

    spawnRaider() {
      const angle = Math.random() * Math.PI * 2;
      const x = ISLAND_CX + Math.cos(angle) * (ISLAND_RX - 36);
      const y = ISLAND_CY + Math.sin(angle) * (ISLAND_RY - 32);
      this.raiders.push({
        id: this.nextId++,
        kind: "raider",
        x,
        y,
        vx: 0,
        vy: 0,
        r: 12,
        speed: 62 + Math.min(20, this.day * 2),
        hp: 36 + this.day * 4,
        maxHp: 36 + this.day * 4,
        attackCooldown: 0.7,
        animTime: Math.random() * 4,
        facing: 1,
        flash: 0,
      });
      this.showToast("Raider scout sighted on the shoreline!");
    }

    getStorageCap() {
      return 200 + this.buildings.filter((b) => b.type === "storage").length * 100;
    }

    getAdvancedBuildingCount() {
      return this.buildings.filter((b) => b.type === "storage" || b.type === "tower").length;
    }

    getPopCap() {
      let cap = 5;
      for (const b of this.buildings) {
        cap += BUILDINGS[b.type].popBonus;
      }
      return cap;
    }

    canAfford(cost) {
      return (
        this.resources.wood >= (cost.wood || 0) &&
        this.resources.food >= (cost.food || 0) &&
        this.resources.stone >= (cost.stone || 0) &&
        this.resources.gold >= (cost.gold || 0)
      );
    }

    spend(cost) {
      const w = Math.min(this.resources.wood, cost.wood || 0);
      const f = Math.min(this.resources.food, cost.food || 0);
      const s = Math.min(this.resources.stone, cost.stone || 0);
      const g = Math.min(this.resources.gold, cost.gold || 0);
      this.resources.wood = Math.max(0, this.resources.wood - w);
      this.resources.food = Math.max(0, this.resources.food - f);
      this.resources.stone = Math.max(0, this.resources.stone - s);
      this.resources.gold = Math.max(0, this.resources.gold - g);
      this.stats.consumed += w + f + s + g;
      const parts = [];
      if (w) parts.push(`-${w}W`);
      if (f) parts.push(`-${f}F`);
      if (s) parts.push(`-${s}S`);
      if (g) parts.push(`-${g}G`);
      if (parts.length > 0) {
        this.showToast(`Spent ${parts.join(" ")}`);
      }
    }

    addResource(kind, amount, fx, fy) {
      const map = { tree: "wood", berry: "food", stone: "stone", gold: "gold" };
      const resKey = map[kind] || kind;
      const cap = this.getStorageCap();
      const prev = this.resources[resKey];
      this.resources[resKey] = Math.min(cap, prev + amount);
      const gained = this.resources[resKey] - prev;
      this.stats.gathered += gained;

      const colors = { wood: "#8c5627", food: "#e04a4a", stone: "#667482", gold: "#d49c16" };
      if (fx != null && fy != null) {
        this.addFloatingText(`+${amount} ${resKey[0].toUpperCase() + resKey.slice(1)}`, fx, fy, colors[resKey] || "#fff");
      }
    }

    // -----------------------------------------------------------------------
    // State Management
    // -----------------------------------------------------------------------
    setState(next) {
      if (this.state === next) return;
      const prevHandler = this.stateHandlers[this.state];
      if (prevHandler && prevHandler.onExit) prevHandler.onExit();
      this.state = next;
      const nextHandler = this.stateHandlers[next];
      if (nextHandler && nextHandler.onEnter) nextHandler.onEnter();
      this.syncHUD();
    }

    syncOverlays() {
      const s = this.state;
      this.ui.overlayMenu.classList.toggle("hidden", s !== GameState.MENU);
      this.ui.overlayPause.classList.toggle("hidden", s !== GameState.PAUSED);
      this.ui.overlayVictory.classList.toggle("hidden", s !== GameState.VICTORY);
      this.ui.overlayGameover.classList.toggle("hidden", s !== GameState.GAME_OVER);

      const inHud = s !== GameState.MENU;
      this.ui.hud.classList.toggle("hidden", !inHud);
      this.ui.objectivePill.classList.toggle("hidden", s !== GameState.PLAYING || this.endlessMode);
      this.ui.actionBar.classList.toggle("hidden", s !== GameState.PLAYING);
      if (this.ui.techBar) this.ui.techBar.classList.toggle("hidden", s !== GameState.PLAYING);
      this.ui.buildBanner.classList.toggle("hidden", !(s === GameState.PLAYING && this.buildMode));
    }

    startNewGame() {
      this.sound.unlock();
      this.resetWorldData();
      this.setState(GameState.PLAYING);
      if (this.selectedLevelIndex >= 1) {
        this.showToast(`${this.getLevel().name}: Cross bridges & build on limited terraces!`);
      } else {
        this.showToast("Sunlit Hamlet: Move with WASD or click to gather & build!");
      }
    }

    togglePause() {
      if (this.state === GameState.PLAYING) this.setState(GameState.PAUSED);
      else if (this.state === GameState.PAUSED) this.setState(GameState.PLAYING);
    }

    setBuildMode(type) {
      if (this.state !== GameState.PLAYING) return;
      if (this.buildMode === type) {
        this.buildMode = null;
      } else if (type && !this.canAfford(BUILDINGS[type].cost)) {
        this.showToast(`Not enough resources for ${BUILDINGS[type].name}.`);
        return;
      } else {
        this.buildMode = type;
      }
      this.syncOverlays();
      this.ui.buildButtons.forEach((b) => b.classList.toggle("active", b.dataset.build === this.buildMode));
      if (this.buildMode) {
        this.ui.buildBannerText.textContent = `Click open grass to place ${BUILDINGS[this.buildMode].name}`;
      }
    }

    activateFortify() {
      if (this.state !== GameState.PLAYING) return false;
      const cost = { wood: 15, food: 0, stone: 10, gold: 0 };
      if (!this.canAfford(cost)) {
        this.showToast("Need 15W · 10S to Fortify!");
        return false;
      }
      this.spend(cost);
      this.fortifyTimer = 12.0;
      this.sound.build();
      this.spawnBurst(this.townHall.x, this.townHall.y, "#60a5fa", 14);
      this.addFloatingText("Settlement Fortified! (-60% Dmg)", this.townHall.x, this.townHall.y - 56, "#2d75b8");
      this.syncHUD();
      return true;
    }

    repairStructure(b) {
      if (b.hp >= b.maxHp) return false;
      const cost = { wood: 5, food: 0, stone: 5, gold: 0 };
      if (!this.canAfford(cost)) {
        this.showToast("Need 5W · 5S to repair!");
        return false;
      }
      this.spend(cost);
      b.hp = Math.min(b.maxHp, b.hp + 25);
      this.sound.build();
      this.spawnBurst(b.x, b.y - 10, "#4ec473", 10);
      this.addFloatingText("+25 HP (Repaired)", b.x, b.y - 32, "#2c7a4b");
      this.syncHUD();
      return true;
    }

    getDamageMultiplier(x, y) {
      let mult = this.fortifyTimer > 0 ? 0.4 : 1.0;
      if (this.stage2Unlocked) mult *= 0.75;
      const nearTower = this.buildings.some((b) => b.type === "tower" && dist(x, y, b.x, b.y) <= 130);
      if (nearTower) mult *= 0.5;
      return mult;
    }

    recruitVillager() {
      if (this.state !== GameState.PLAYING) return;
      this.sound.unlock();
      if (this.units.length >= this.getPopCap()) {
        this.showToast("Population cap reached — build a House!");
        return;
      }
      if (!this.canAfford(VILLAGER_COST)) {
        this.showToast("Need 25 Food to recruit a Villager.");
        return;
      }
      this.spend(VILLAGER_COST);
      this.spawnVillager(this.townHall.x + (Math.random() - 0.5) * 34, this.townHall.y + 44);
      this.sound.build();
      this.spawnBurst(this.townHall.x, this.townHall.y + 38, "#6ee79c", 10);
      this.addFloatingText("+1 Villager", this.townHall.x, this.townHall.y - 36, "#2c7a4b");
      this.syncHUD();
    }

    snapToGrid(wx, wy) {
      return {
        x: Math.round(wx / TILE_SIZE) * TILE_SIZE,
        y: Math.round(wy / TILE_SIZE) * TILE_SIZE,
      };
    }

    isNodeAvailable(node) {
      if (!node || node.amount <= 0) return false;
      if (!isInsideIsland(node.x, node.y, 16)) return false;
      const nodeBox = getEntityAABB(node);
      for (const r of this.getRivers()) {
        if (Collision.checkAABB(nodeBox, r)) return false;
      }
      for (const o of this.obstacles) {
        if (Collision.checkAABB(nodeBox, getEntityAABB(o))) return false;
      }
      for (const b of this.buildings) {
        if (Collision.checkAABB(nodeBox, getEntityAABB(b))) return false;
      }
      for (const blk of this.tempBlockages) {
        if (blk.nodeId === node.id) return false;
      }
      return true;
    }

    unlockTech(techId) {
      if (this.state !== GameState.PLAYING) return false;
      const spec = TECH_STAGE_1[techId];
      if (!spec || this.techs[techId]) return false;
      if (this.units.length < spec.minPop) {
        this.showToast(`Need ${spec.minPop} Population for ${spec.name}.`);
        return false;
      }
      if (!this.canAfford(spec.cost)) {
        this.showToast(`Insufficient resources for ${spec.name}.`);
        return false;
      }
      this.spend(spec.cost);
      this.techs[techId] = true;
      this.sound.victory();
      this.spawnBurst(this.townHall.x, this.townHall.y - 20, "#f4c430", 16);
      this.addFloatingText(`${spec.name} Unlocked!`, this.townHall.x, this.townHall.y - 60, "#c9921d");

      if (techId === "tools") {
        this.chief.speed = Math.round(this.chief.speed * 1.15);
        for (const u of this.units) u.speed = Math.round(u.speed * 1.15);
      } else if (techId === "masonry") {
        this.townHall.maxHp += 50;
        this.townHall.hp = Math.min(this.townHall.maxHp, this.townHall.hp + 50);
      }
      this.syncHUD();
      return true;
    }

    unlockStage2() {
      if (this.state !== GameState.PLAYING || this.stage2Unlocked) return false;
      const stage1Done = Object.values(this.techs).every(Boolean);
      if (!stage1Done || this.buildings.length < 2) {
        this.showToast("Complete Stage 1 and build 2 structures first!");
        return false;
      }
      if (!this.canAfford(TECH_STAGE_2.cost)) {
        this.showToast("Need 80W, 60F, 50S, 30G for Stage 2!");
        return false;
      }
      this.spend(TECH_STAGE_2.cost);
      this.stage2Unlocked = true;
      this.age = 2;
      this.sound.victory();
      this.spawnConfetti(this.townHall.x, this.townHall.y - 30, 32);
      this.addFloatingText("Stage 2: Advanced Civilization!", this.townHall.x, this.townHall.y - 70, "#c9921d");
      this.syncHUD();
      return true;
    }

    collectFromNode(node, collector) {
      if (!this.isNodeAvailable(node)) {
        if (collector && collector.kind === "chief") {
          this.showToast("Resource unavailable or blocked!");
        }
        return false;
      }
      const storageBonus = this.buildings.filter((b) => b.type === "storage").length * 2;
      const techBonus = (this.techs && this.techs.tools ? 2 : 0) + (this.stage2Unlocked ? 4 : 0);
      const mineralBonus = node.kind === "stone" || node.kind === "gold" ? 1 : 0;
      const take = Math.min(
        node.amount,
        node.yield + storageBonus + techBonus + mineralBonus + (collector && collector.kind === "chief" ? 2 : 0)
      );
      node.amount -= take;
      node.shake = 1;
      this.addResource(node.kind, take, node.x, node.y - 26);
      this.spawnBurst(node.x, node.y - 10, node.kind === "gold" ? "#ffe169" : "#d9f0a3", 6);
      this.sound.gather(node.kind);
      this.syncHUD();
      return true;
    }

    unlockStage2() {
      if (this.state !== GameState.PLAYING || this.stage2Unlocked) return false;
      const stage1Done = Object.values(this.techs).every(Boolean);
      if (!stage1Done || this.buildings.length < 2) {
        this.showToast("Complete Stage 1 and build 2 structures first!");
        return false;
      }
      if (!this.canAfford(TECH_STAGE_2.cost)) {
        this.showToast("Need 80W, 60F, 50S, 30G for Stage 2!");
        return false;
      }
      this.spend(TECH_STAGE_2.cost);
      this.stage2Unlocked = true;
      this.age = 2;
      this.sound.victory();
      this.spawnConfetti(this.townHall.x, this.townHall.y - 30, 32);
      this.addFloatingText("Stage 2: Advanced Civilization!", this.townHall.x, this.townHall.y - 70, "#c9921d");
      this.syncHUD();
      return true;
    }

    getRotatedDims(type, rot = this.buildRotation) {
      const spec = BUILDINGS[type];
      if (!spec) return { w: 40, h: 40 };
      const swapped = rot === 90 || rot === 270;
      return { w: swapped ? spec.h : spec.w, h: swapped ? spec.w : spec.h };
    }

    rotateBuild() {
      if (!this.buildMode) return;
      this.buildRotation = (this.buildRotation + 90) % 360;
      this.showToast(`Rotated ${BUILDINGS[this.buildMode].name} (${this.buildRotation}°)`);
    }

    demolishSelectedBuilding() {
      if (!this.selectedBuildingId) return false;
      const idx = this.buildings.findIndex((b) => b.id === this.selectedBuildingId);
      if (idx === -1) return false;
      const b = this.buildings[idx];
      const spec = BUILDINGS[b.type];
      const refundW = Math.floor((spec.cost.wood || 0) * 0.5);
      const refundS = Math.floor((spec.cost.stone || 0) * 0.5);
      this.buildings.splice(idx, 1);
      this.selectedBuildingId = null;
      if (refundW > 0) this.addResource("wood", refundW, b.x - 14, b.y - 20);
      if (refundS > 0) this.addResource("stone", refundS, b.x + 14, b.y - 20);
      this.sound.hit();
      this.spawnBurst(b.x, b.y, "#d4b483", 10);
      this.showToast(`Removed ${spec.name} (+${refundW}W +${refundS}S refunded)`);
      this.syncHUD();
      return true;
    }

    tryPlaceBuilding(wx, wy) {
      const snapped = this.snapToGrid(wx, wy);
      wx = snapped.x;
      wy = snapped.y;
      const spec = BUILDINGS[this.buildMode];
      const dims = this.getRotatedDims(this.buildMode);
      if (!spec) return false;
      if (!this.canPlaceBuildingAt(this.buildMode, wx, wy)) {
        this.showToast("Choose clear flat grass away from hazards & obstacles.");
        return false;
      }
      if (!this.canAfford(spec.cost)) {
        this.showToast("Insufficient resources.");
        this.setBuildMode(null);
        return false;
      }

      this.spend(spec.cost);
      this.buildings.push({
        id: this.nextId++,
        type: this.buildMode,
        x: wx,
        y: wy,
        hw: dims.w / 2,
        hh: dims.h / 2,
        rot: this.buildRotation,
        hp: spec.hp,
        maxHp: spec.hp,
        spawnScale: 0.45,
        fireCooldown: 0.4,
        hitFlash: 0,
      });
      this.stats.built += 1;
      this.sound.build();
      this.spawnBurst(wx, wy, "#f6d776", 14);
      this.addFloatingText(`${spec.name} Built!`, wx, wy - 30, "#2c7a4b");
      this.setBuildMode(null);
      this.syncHUD();
      return true;
    }

    unlockStage2() {
      if (this.state !== GameState.PLAYING || this.stage2Unlocked) return false;
      const stage1Done = Object.values(this.techs).every(Boolean);
      if (!stage1Done || this.buildings.length < 2) {
        this.showToast("Complete Stage 1 and build 2 structures first!");
        return false;
      }
      if (!this.canAfford(TECH_STAGE_2.cost)) {
        this.showToast("Need 80W, 60F, 50S, 30G for Stage 2!");
        return false;
      }
      this.spend(TECH_STAGE_2.cost);
      this.stage2Unlocked = true;
      this.age = 2;
      this.sound.victory();
      this.spawnConfetti(this.townHall.x, this.townHall.y - 30, 32);
      this.addFloatingText("Stage 2: Advanced Civilization!", this.townHall.x, this.townHall.y - 70, "#c9921d");
      this.syncHUD();
      return true;
    }

    canPlaceBuildingAt(type, wx, wy) {
      const spec = BUILDINGS[type];
      if (!spec) return false;
      if (!isInsideIsland(wx, wy, 56)) return false;

      const dims = this.getRotatedDims(type);
      const testBox = { x: wx - dims.w / 2 - 4, y: wy - dims.h / 2 - 4, w: dims.w + 8, h: dims.h + 8 };
      for (const f of this.fires) {
        if (dist(wx, wy, f.x, f.y) < f.r + 32) return false;
      }
      for (const w of this.hazardWarnings) {
        if (dist(wx, wy, w.x, w.y) < w.r + 28) return false;
      }
      for (const r of this.getRivers()) {
        if (Collision.checkAABB(testBox, r)) return false;
      }
      for (const area of this.getBlockedAreas()) {
        if (Collision.checkAABB(testBox, area)) return false;
      }
      if (Collision.checkAABB(testBox, getEntityAABB(this.townHall))) return false;
      for (const o of this.obstacles) {
        if (Collision.checkAABB(testBox, getEntityAABB(o))) return false;
      }
      for (const b of this.buildings) {
        if (Collision.checkAABB(testBox, getEntityAABB(b))) return false;
      }
      for (const n of this.nodes) {
        if (Collision.checkAABB(testBox, getEntityAABB(n))) return false;
      }
      return true;
    }

    // -----------------------------------------------------------------------
    // Input & Responsive Canvas Scaling
    // -----------------------------------------------------------------------
    bindEvents() {
      window.addEventListener("resize", () => this.handleResize());

      window.addEventListener("keydown", (e) => {
        const key = e.key.toLowerCase();
        if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key)) {
          e.preventDefault();
        }
        this.keys.add(key);

        if (key === "h") this.toggleHitboxes();
        else if (key === "m") this.toggleAudio();
        else if (key === "q" && this.buildMode) this.rotateBuild();
        else if ((key === "delete" || key === "backspace") && this.selectedBuildingId) this.demolishSelectedBuilding();
        else if (key === "r" && this.state !== GameState.MENU) this.startNewGame();
        else if (key === "p") this.togglePause();
        else if (key === "escape") {
          if (this.buildMode) this.setBuildMode(null);
          else this.togglePause();
        } else if (this.state === GameState.PLAYING) {
          if (key === "1") this.setBuildMode("house");
          else if (key === "2") this.setBuildMode("farm");
          else if (key === "3") this.setBuildMode("tower");
          else if (key === "4") this.recruitVillager();
        }
      });

      window.addEventListener("keyup", (e) => {
        this.keys.delete(e.key.toLowerCase());
      });

      this.canvas.addEventListener("pointermove", (e) => {
        const pt = this.screenToWorld(e.clientX, e.clientY);
        this.pointerWorld.x = pt.x;
        this.pointerWorld.y = pt.y;
        this.pointerWorld.inside = true;
      });

      this.canvas.addEventListener("pointerleave", () => {
        this.pointerWorld.inside = false;
      });

      this.canvas.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        if (this.buildMode) this.setBuildMode(null);
      });

      this.canvas.addEventListener("pointerdown", (e) => {
        if (this.state !== GameState.PLAYING) return;
        if (e.button === 2) {
          this.setBuildMode(null);
          return;
        }
        this.sound.unlock();
        const pt = this.screenToWorld(e.clientX, e.clientY);
        if (this.buildMode) {
          this.tryPlaceBuilding(pt.x, pt.y);
          return;
        }

        // Check if clicking a damaged Town Hall or Building to repair (5W + 5S -> +25 HP)
        const repairTarget = [this.townHall, ...this.buildings].find(
          (b) => b.hp < b.maxHp && pt.x >= b.x - b.hw - 8 && pt.x <= b.x + b.hw + 8 && pt.y >= b.y - b.hh - 20 && pt.y <= b.y + b.hh + 8
        );
        if (repairTarget) {
          this.repairStructure(repairTarget);
          return;
        }

        // Check if clicking an existing building to select/inspect (Delete/Backspace to remove)
        const clickedBld = this.buildings.find(
          (b) => pt.x >= b.x - b.hw && pt.x <= b.x + b.hw && pt.y >= b.y - b.hh && pt.y <= b.y + b.hh
        );
        if (clickedBld) {
          this.selectedBuildingId = clickedBld.id;
          const spec = BUILDINGS[clickedBld.type];
          this.showToast(`${spec.name} (${clickedBld.hp}/${clickedBld.maxHp} HP) · Press Del to remove`);
          return;
        }
        this.selectedBuildingId = null;

        // Check if clicking a resource node (trees -> wood, rocks -> stone, berries -> food)
        const clickedNode = this.nodes.find(
          (n) => pt.x >= n.x - n.hw - 12 && pt.x <= n.x + n.hw + 12 && pt.y >= n.y - n.hh - 28 && pt.y <= n.y + n.hh + 12
        );
        if (clickedNode) {
          if (!this.isNodeAvailable(clickedNode)) {
            this.showToast("Cannot collect: resource is unavailable or blocked!");
            this.clickMarker = { x: clickedNode.x, y: clickedNode.y, life: 0.45, color: "#e5483b" };
            return;
          }
          if (dist(this.chief.x, this.chief.y, clickedNode.x, clickedNode.y) <= 85 && this.chief.gatherCooldown <= 0) {
            this.collectFromNode(clickedNode, this.chief);
            this.chief.gatherCooldown = 0.4;
          } else {
            this.chief.gatherTargetId = clickedNode.id;
            this.chief.target = { x: clickedNode.x, y: clickedNode.y };
          }
          this.clickMarker = { x: clickedNode.x, y: clickedNode.y, life: 0.45, color: "#f6d776" };
        } else {
          this.chief.gatherTargetId = null;
          this.chief.target = { x: pt.x, y: pt.y };
          this.clickMarker = { x: pt.x, y: pt.y, life: 0.45, color: "#e9fff0" };
        }
      });

      // UI Buttons
      this.ui.btnStart.addEventListener("click", () => this.startNewGame());
      this.ui.btnLevelSelect.addEventListener("click", () => this.toggleMenuPanel("panelLevels", this.ui.btnLevelSelect));
      this.ui.btnInstructions.addEventListener("click", () => this.toggleMenuPanel("panelInstructions", this.ui.btnInstructions));
      this.ui.btnSettings.addEventListener("click", () => this.toggleMenuPanel("panelSettings", this.ui.btnSettings));
      this.ui.closePanelBtns.forEach((btn) => {
        btn.addEventListener("click", () => this.toggleMenuPanel(null, null));
      });
      this.ui.levelCards.forEach((card) => {
        card.addEventListener("click", () => {
          this.selectedLevelIndex = Number(card.dataset.level) || 0;
          this.ui.levelCards.forEach((c) => c.classList.toggle("active", c === card));
          this.ui.selectedLevelTag.textContent = this.getLevel().name;
          this.syncHUD();
        });
      });
      this.ui.btnSettingAudio.addEventListener("click", () => this.toggleAudio());
      this.ui.btnSettingHitbox.addEventListener("click", () => this.toggleHitboxes());
      this.ui.btnSettingSpeed.addEventListener("click", () => {
        this.simSpeed = this.simSpeed === 1.0 ? 1.25 : 1.0;
        this.ui.btnSettingSpeed.textContent = `${this.simSpeed.toFixed(2).replace(/\.00$/, ".0")}x`;
        this.ui.btnSettingSpeed.classList.toggle("on", this.simSpeed > 1.0);
      });
      this.ui.btnResume.addEventListener("click", () => this.setState(GameState.PLAYING));
      this.ui.btnPauseRestart.addEventListener("click", () => this.startNewGame());
      this.ui.btnPauseMenu.addEventListener("click", () => this.setState(GameState.MENU));
      this.ui.btnContinue.addEventListener("click", () => {
        this.endlessMode = true;
        this.setState(GameState.PLAYING);
      });
      if (this.ui.btnNextLevel) {
        this.ui.btnNextLevel.addEventListener("click", () => {
          this.selectedLevelIndex = (this.selectedLevelIndex + 1) % LEVELS.length;
          this.ui.levelCards.forEach((c, idx) => c.classList.toggle("active", idx === this.selectedLevelIndex));
          if (this.ui.selectedLevelTag) this.ui.selectedLevelTag.textContent = this.getLevel().name;
          this.startNewGame();
          this.showToast(`Started ${this.getLevel().name}!`);
        });
      }
      this.ui.btnVictoryRestart.addEventListener("click", () => this.startNewGame());
      this.ui.btnVictoryMenu.addEventListener("click", () => this.setState(GameState.MENU));
      this.ui.btnRetry.addEventListener("click", () => this.startNewGame());
      this.ui.btnGameoverMenu.addEventListener("click", () => this.setState(GameState.MENU));

      this.ui.btnHitbox.addEventListener("click", () => this.toggleHitboxes());
      this.ui.btnAudio.addEventListener("click", () => this.toggleAudio());
      this.ui.btnPause.addEventListener("click", () => this.togglePause());
      this.ui.btnRestart.addEventListener("click", () => this.startNewGame());
      this.ui.btnRecruit.addEventListener("click", () => this.recruitVillager());
      if (this.ui.btnFortify) this.ui.btnFortify.addEventListener("click", () => this.activateFortify());
      if (this.ui.btnRotateBuild) this.ui.btnRotateBuild.addEventListener("click", () => this.rotateBuild());
      this.ui.btnCancelBuild.addEventListener("click", () => this.setBuildMode(null));
      this.ui.buildButtons.forEach((btn) => {
        btn.addEventListener("click", () => {
          this.sound.unlock();
          this.sound.click();
          this.setBuildMode(btn.dataset.build);
        });
      });
      this.ui.techButtons.forEach((btn) => {
        btn.addEventListener("click", () => {
          this.sound.unlock();
          this.sound.click();
          this.unlockTech(btn.dataset.tech);
        });
      });
      if (this.ui.btnTechStage2) {
        this.ui.btnTechStage2.addEventListener("click", () => this.unlockStage2());
      }
    }

    toggleMenuPanel(panelKey, activeBtn) {
      const panels = [
        [this.ui.panelLevels, this.ui.btnLevelSelect],
        [this.ui.panelInstructions, this.ui.btnInstructions],
        [this.ui.panelSettings, this.ui.btnSettings],
      ];
      for (const [panel, btn] of panels) {
        const shouldOpen = panel === this.ui[panelKey] && panel.classList.contains("hidden");
        panel.classList.toggle("hidden", !shouldOpen);
        if (btn) btn.classList.toggle("active", shouldOpen && btn === activeBtn);
      }
    }

    toggleHitboxes() {
      this.showHitboxes = !this.showHitboxes;
      this.ui.btnHitbox.classList.toggle("active", this.showHitboxes);
      if (this.ui.btnSettingHitbox) {
        this.ui.btnSettingHitbox.textContent = this.showHitboxes ? "On" : "Off";
        this.ui.btnSettingHitbox.classList.toggle("on", this.showHitboxes);
      }
      this.showToast(this.showHitboxes ? "Collision hitboxes & telemetry ON" : "Collision hitboxes OFF");
    }

    toggleAudio() {
      this.sound.unlock();
      const on = this.sound.toggle();
      this.ui.audioLabel.textContent = on ? "Sound On" : "Muted";
      this.ui.btnAudio.classList.toggle("active", !on);
      if (this.ui.btnSettingAudio) {
        this.ui.btnSettingAudio.textContent = on ? "On" : "Off";
        this.ui.btnSettingAudio.classList.toggle("on", on);
      }
    }

    handleResize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.viewW = w;
      this.viewH = h;
      this.canvas.width = Math.max(1, Math.floor(w * dpr));
      this.canvas.height = Math.max(1, Math.floor(h * dpr));
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Fit logical 1280x720 island world inside viewport while ocean bleeds seamlessly
      this.scale = Math.min(w / WORLD_W, h / WORLD_H);
      this.offsetX = (w - WORLD_W * this.scale) * 0.5;
      this.offsetY = (h - WORLD_H * this.scale) * 0.5;
    }

    screenToWorld(clientX, clientY) {
      const rect = this.canvas.getBoundingClientRect();
      return {
        x: (clientX - rect.left - this.offsetX) / this.scale,
        y: (clientY - rect.top - this.offsetY) / this.scale,
      };
    }

    // -----------------------------------------------------------------------
    // Game Loop & Delta-Time Updates
    // -----------------------------------------------------------------------
    startLoop() {
      this.lastTime = performance.now();
      const tick = (now) => {
        const rawDt = (now - this.lastTime) / 1000;
        this.lastTime = now;
        this.dt = clamp(rawDt, 0, MAX_DT);

        // Smoothed FPS counter
        this.fpsAccum += rawDt;
        this.fpsFrames += 1;
        if (this.fpsAccum >= 0.4) {
          this.fps = Math.round(this.fpsFrames / this.fpsAccum);
          this.fpsAccum = 0;
          this.fpsFrames = 0;
        }

        const handler = this.stateHandlers[this.state];
        if (handler && handler.update) handler.update(this.dt * (this.state === GameState.PLAYING ? this.simSpeed : 1));

        if (this.toastTimer > 0) {
          this.toastTimer -= this.dt;
          if (this.toastTimer <= 0) this.ui.toast.classList.add("hidden");
        }

        this.render();
        this.rafId = requestAnimationFrame(tick);
      };
      this.rafId = requestAnimationFrame(tick);
    }

    updateAmbient(dt) {
      this.elapsed += dt;
      // Gentle villager stroll on the MENU diorama
      for (const u of this.units) {
        u.animTime += dt * 3;
        const angle = this.elapsed * 0.25 + u.id * 2.1;
        u.x = ISLAND_CX + Math.cos(angle) * 110;
        u.y = ISLAND_CY + Math.sin(angle) * 65 + 14;
        u.facing = -Math.sin(angle) >= 0 ? 1 : -1;
      }
      this.updateParticles(dt);
    }

    updateSimulation(dt) {
      this.elapsed += dt;
      this.collisionContacts = [];
      let frameCollisions = 0;

      // Countdown timer (in non-endless mode)
      if (!this.endlessMode && this.countdownTimer > 0) {
        this.countdownTimer = Math.max(0, this.countdownTimer - dt);
        if (this.countdownTimer === 0) {
          this.showToast("Time expired before reaching Age II!");
          this.setState(GameState.GAME_OVER);
          return;
        }
      }

      // Day progression
      this.dayTimer += dt;
      if (this.dayTimer >= DAY_DURATION) {
        this.dayTimer -= DAY_DURATION;
        this.day += 1;
        this.addFloatingText(`Day ${this.day}`, this.townHall.x, this.townHall.y - 54, "#fff2a6");
      }

      // Passive Farm, Lumber Mill & Mine production
      const farms = this.buildings.filter((b) => b.type === "farm");
      const lumbers = this.buildings.filter((b) => b.type === "lumber");
      const mines = this.buildings.filter((b) => b.type === "mine");
      if (farms.length > 0 || lumbers.length > 0 || mines.length > 0) {
        this.farmTimer += dt;
        if (this.farmTimer >= 4.0) {
          this.farmTimer -= 4.0;
          const granaryBonus = (this.techs.granary ? 4 : 0) + (this.stage2Unlocked ? 6 : 0);
          const prodBonus = this.stage2Unlocked ? 3 : 0;
          for (const f of farms) this.addResource("food", 5 + granaryBonus, f.x, f.y - 18);
          for (const l of lumbers) this.addResource("wood", 5 + prodBonus, l.x, l.y - 18);
          for (const m of mines) {
            this.addResource("stone", 4 + prodBonus, m.x, m.y - 18);
            this.addResource("gold", 2 + (this.stage2Unlocked ? 1 : 0), m.x, m.y - 32);
          }
        }
      }

      // Automatic Population Growth (requires housing availability & sufficient food)
      const growthDuration = this.techs.granary ? 6.0 : 8.0;
      if (this.units.length < this.getPopCap() && this.resources.food >= 25) {
        this.popGrowthTimer += dt;
        if (this.popGrowthTimer >= growthDuration) {
          this.popGrowthTimer = 0;
          this.resources.food -= 15;
          this.spawnVillager(this.townHall.x + (Math.random() - 0.5) * 34, this.townHall.y + 44);
          this.sound.build();
          this.spawnBurst(this.townHall.x, this.townHall.y + 38, "#6ee79c", 10);
          this.addFloatingText("+1 Settler (Growth)", this.townHall.x, this.townHall.y - 38, "#2c7a4b");
        }
      } else {
        this.popGrowthTimer = 0;
      }

      // Population Food Upkeep (consumption) & Insufficient Food Warning
      if (this.resources.food < 15 && !this.foodWarningShown) {
        this.foodWarningShown = true;
        this.showToast("Warning: Food is low! Build Farms or gather berries.");
      } else if (this.resources.food >= 25) {
        this.foodWarningShown = false;
      }

      // Balanced Settlement Reward (every 15s of healthy food, pop & hall HP)
      if (this.units.length >= 4 && this.resources.food >= 30 && this.townHall.hp >= 80) {
        this.balanceTimer += dt;
        if (this.balanceTimer >= 15.0) {
          this.balanceTimer -= 15.0;
          this.addResource("gold", 10, this.townHall.x, this.townHall.y - 62);
          this.showToast("Balanced Settlement Bonus: +10 Gold!");
        }
      } else {
        this.balanceTimer = 0;
      }

      this.upkeepTimer += dt;
      if (this.upkeepTimer >= 12.0) {
        this.upkeepTimer -= 12.0;
        const upkeep = Math.min(this.resources.food, this.units.length);
        if (upkeep > 0) {
          this.resources.food = Math.max(0, this.resources.food - upkeep);
          this.addFloatingText(`-${upkeep} Food (Upkeep)`, this.townHall.x, this.townHall.y - 52, "#b9382c");
        }
      }

      // Periodic raider waves (gentle early game)
      if (this.day >= 2 || this.buildings.length >= 2) {
        this.raiderTimer -= dt;
        if (this.raiderTimer <= 0) {
          const count = this.day >= 4 ? 2 : 1;
          for (let i = 0; i < count; i++) this.spawnRaider();
          this.raiderTimer = Math.max(18, 30 - this.day * 1.5);
        }
      }

      // Dynamic Environmental Hazards (with 2.5s visual warning)
      if (this.fortifyTimer > 0) this.fortifyTimer = Math.max(0, this.fortifyTimer - dt);
      this.hazardTimer -= dt;
      if (this.hazardTimer <= 0) {
        this.hazardTimer = Math.max(12, 20 - this.day * 1.2);
        this.spawnHazardWarning();
      }
      this.updateHazards(dt);

      // Update player Chief movement
      this.updateChief(dt);

      // Update autonomous Villagers
      for (const u of this.units) this.updateVillager(u, dt);

      // Update Raiders
      for (const r of this.raiders) this.updateRaider(r, dt);

      // Update Watchtowers & arrows
      this.updateTowers(dt);
      this.updateArrows(dt);

      // --- Collision Detection & Resolution Pass ---
      const solidBoxes = [
        { entity: this.townHall, box: getEntityAABB(this.townHall), kind: "townhall" },
        ...this.getBlockedAreas().map((area) => ({ entity: area, box: area, kind: "blocked" })),
        ...this.obstacles.map((o) => ({ entity: o, box: getEntityAABB(o), kind: "obstacle" })),
        ...this.buildings.map((b) => ({ entity: b, box: getEntityAABB(b), kind: "building" })),
        ...this.nodes.map((n) => ({ entity: n, box: getEntityAABB(n), kind: "node" })),
      ];

      const movers = [this.chief, ...this.units, ...this.raiders];

      // Circle vs AABB (movers against Town Hall, buildings, resource nodes)
      for (const m of movers) {
        if (m.flash > 0) m.flash = Math.max(0, m.flash - dt);
        for (const s of solidBoxes) {
          const hit = Collision.resolveCircleAABB(m, s.box);
          if (hit) {
            frameCollisions += 1;
            this.collisionContacts.push(hit);
            this.handleSolidCollision(m, s.entity, s.kind);
          }
        }
        if (Collision.clampToIsland(m, 14)) {
          frameCollisions += 1;
        }
      }

      // Circle vs Circle (unit crowding separation + combat contact)
      for (let i = 0; i < movers.length; i++) {
        for (let j = i + 1; j < movers.length; j++) {
          const a = movers[i];
          const b = movers[j];
          const hit = Collision.resolveCircleCircle(a, b, 0.5);
          if (hit) {
            frameCollisions += 1;
            this.collisionContacts.push(hit);
            this.handleUnitCollision(a, b);
          }
        }
      }

      // Remove depleted nodes & dead raiders
      this.nodes = this.nodes.filter((n) => n.amount > 0);
      this.obstacles = this.obstacles.filter((o) => !o.tempLife || o.tempLife > 0);
      this.raiders = this.raiders.filter((r) => {
        if (r.hp <= 0) {
          this.stats.defeated += 1;
          this.addResource("gold", 6, r.x, r.y - 14);
          this.spawnBurst(r.x, r.y, "#f4b942", 12);
          return false;
        }
        return true;
      });

      // Decay visual timers
      for (const n of this.nodes) if (n.shake > 0) n.shake = Math.max(0, n.shake - dt * 6);
      if (this.townHall.hitFlash > 0) this.townHall.hitFlash = Math.max(0, this.townHall.hitFlash - dt * 4);
      for (const b of this.buildings) {
        if (b.hitFlash > 0) b.hitFlash = Math.max(0, b.hitFlash - dt * 4);
        if (b.spawnScale !== undefined && b.spawnScale < 1) {
          b.spawnScale = Math.min(1, b.spawnScale + dt * 4.5);
        }
      }
      if (this.clickMarker) {
        this.clickMarker.life -= dt;
        if (this.clickMarker.life <= 0) this.clickMarker = null;
      }

      this.activeCollisions = frameCollisions;
      this.totalCollisions += frameCollisions;

      this.updateParticles(dt);
      this.syncHUD();

      // Check Victory / Game Over transitions
      if (this.townHall.hp <= 0) {
        this.townHall.hp = 0;
        this.setState(GameState.GAME_OVER);
      } else if (
        !this.endlessMode &&
        this.age === 1 &&
        this.units.length >= this.getGoal().population &&
        this.getAdvancedBuildingCount() >= this.getGoal().advancedBuildings
      ) {
        this.age = 2;
        this.setState(GameState.VICTORY);
      }
    }

    spawnHazardWarning() {
      const types = ["fire", "rockfall", "blockage"];
      const kind = types[Math.floor(Math.random() * types.length)];
      let x = ISLAND_CX + (Math.random() - 0.5) * 420;
      let y = ISLAND_CY + (Math.random() - 0.5) * 240;
      let nodeId = null;

      if (kind === "blockage" && this.nodes.length > 0) {
        const n = this.nodes[Math.floor(Math.random() * this.nodes.length)];
        x = n.x;
        y = n.y;
        nodeId = n.id;
      }
      this.hazardWarnings.push({ kind, x, y, r: 28, timer: 2.5, maxTimer: 2.5, nodeId });
      const labels = { fire: "Wildfire", rockfall: "Falling Rock", blockage: "Resource Blockage" };
      this.showToast(`Warning: ${labels[kind]} incoming!`);
    }

    updateHazards(dt) {
      // Countdown warnings -> trigger actual hazard
      this.hazardWarnings = this.hazardWarnings.filter((w) => {
        w.timer -= dt;
        if (w.timer > 0) return true;

        if (w.kind === "fire") {
          this.fires.push({ x: w.x, y: w.y, r: 22, life: 10.0, spreadTimer: 4.5, dmgTimer: 0 });
        } else if (w.kind === "rockfall") {
          this.obstacles.push({ id: this.nextId++, kind: "boulder", x: w.x, y: w.y, hw: 20, hh: 12, tempLife: 12.0 });
          this.spawnBurst(w.x, w.y, "#96a1ab", 10);
          this.sound.hit();
          for (const b of this.buildings) {
            if (dist(w.x, w.y, b.x, b.y) < 55) {
              const dmg = Math.max(1, Math.round(8 * this.getDamageMultiplier(b.x, b.y)));
              b.hp = Math.max(10, b.hp - dmg);
              b.hitFlash = 1;
            }
          }
        } else if (w.kind === "blockage" && w.nodeId) {
          this.tempBlockages.push({ nodeId: w.nodeId, x: w.x, y: w.y, life: 14.0 });
        }
        return false;
      });

      // Update active fires (Chief extinguishes on collision; spreads if ignored)
      this.fires = this.fires.filter((f) => {
        f.life -= dt;
        if (f.life <= 0) return false;

        if (Collision.checkCircle(this.chief, f)) {
          this.spawnBurst(f.x, f.y, "#7dd3fc", 8);
          this.addFloatingText("Fire Extinguished!", f.x, f.y - 20, "#2c7a4b");
          this.sound.deposit();
          return false;
        }

        f.spreadTimer -= dt;
        if (f.spreadTimer <= 0 && this.fires.length < 4) {
          f.spreadTimer = 99;
          const ang = Math.random() * Math.PI * 2;
          const nx = f.x + Math.cos(ang) * 48;
          const ny = f.y + Math.sin(ang) * 48;
          if (isInsideIsland(nx, ny, 36)) {
            this.fires.push({ x: nx, y: ny, r: 20, life: 8.0, spreadTimer: 99, dmgTimer: 0 });
          }
        }

        f.dmgTimer += dt;
        if (f.dmgTimer >= 1.0) {
          f.dmgTimer -= 1.0;
          for (const b of this.buildings) {
            if (dist(f.x, f.y, b.x, b.y) < 46) {
              const dmg = Math.max(1, Math.round(2 * this.getDamageMultiplier(b.x, b.y)));
              b.hp = Math.max(10, b.hp - dmg);
              b.hitFlash = 0.5;
            }
          }
        }
        return true;
      });

      // Update temporary resource blockages & temporary boulders
      this.tempBlockages = this.tempBlockages.filter((blk) => {
        blk.life -= dt;
        return blk.life > 0;
      });
      for (const o of this.obstacles) {
        if (o.tempLife) o.tempLife -= dt;
      }
    }

    updateChief(dt) {
      const c = this.chief;
      let mx = 0;
      let my = 0;
      if (this.keys.has("w") || this.keys.has("arrowup")) my -= 1;
      if (this.keys.has("s") || this.keys.has("arrowdown")) my += 1;
      if (this.keys.has("a") || this.keys.has("arrowleft")) mx -= 1;
      if (this.keys.has("d") || this.keys.has("arrowright")) mx += 1;

      if (mx !== 0 || my !== 0) {
        const len = Math.hypot(mx, my);
        mx /= len;
        my /= len;
        c.target = null;
        c.gatherTargetId = null;
      } else if (c.target) {
        const dx = c.target.x - c.x;
        const dy = c.target.y - c.y;
        const d = Math.hypot(dx, dy);
        if (d > 8) {
          mx = dx / d;
          my = dy / d;
        } else {
          c.target = null;
        }
      }

      c.vx = mx * c.speed;
      c.vy = my * c.speed;
      c.x += c.vx * dt;
      c.y += c.vy * dt;

      if (Math.abs(c.vx) > 2) c.facing = c.vx > 0 ? 1 : -1;
      if (mx !== 0 || my !== 0) c.animTime += dt * 9;
      if (c.gatherCooldown > 0) c.gatherCooldown -= dt;
    }

    updateVillager(u, dt) {
      if (u.gatherCooldown > 0) u.gatherCooldown -= dt;

      if (u.task === "returning") {
        const dx = this.townHall.x - u.x;
        const dy = this.townHall.y - u.y;
        const d = Math.hypot(dx, dy) || 1;
        u.vx = (dx / d) * u.speed;
        u.vy = (dy / d) * u.speed;
        u.x += u.vx * dt;
        u.y += u.vy * dt;
        u.facing = u.vx >= 0 ? 1 : -1;
        u.animTime += dt * 7;
        return;
      }

      let node = this.nodes.find((n) => n.id === u.targetNodeId);
      if (!node) {
        node = this.pickNearestNode(u);
        u.targetNodeId = node ? node.id : null;
        u.task = node ? "gathering" : "idle";
      }

      if (node) {
        const dx = node.x - u.x;
        const dy = node.y - u.y;
        const d = Math.hypot(dx, dy) || 1;
        u.vx = (dx / d) * u.speed;
        u.vy = (dy / d) * u.speed;
        u.x += u.vx * dt;
        u.y += u.vy * dt;
        u.facing = u.vx >= 0 ? 1 : -1;
        u.animTime += dt * 7;
      } else {
        u.vx = 0;
        u.vy = 0;
      }
    }

    pickNearestNode(unit) {
      if (this.nodes.length === 0) return null;
      let best = null;
      let bestScore = Infinity;
      for (const n of this.nodes) {
        const d = dist(unit.x, unit.y, n.x, n.y);
        // Slightly prefer needed resources
        const bias = n.kind === "tree" ? 0.85 : n.kind === "berry" ? 0.92 : 1.05;
        const score = d * bias;
        if (score < bestScore) {
          bestScore = score;
          best = n;
        }
      }
      return best;
    }

    updateRaider(r, dt) {
      if (r.attackCooldown > 0) r.attackCooldown -= dt;
      const dx = this.townHall.x - r.x;
      const dy = this.townHall.y - r.y;
      const d = Math.hypot(dx, dy) || 1;
      r.vx = (dx / d) * r.speed;
      r.vy = (dy / d) * r.speed;
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      r.facing = r.vx >= 0 ? 1 : -1;
      r.animTime += dt * 6;
    }

    updateTowers(dt) {
      const spec = BUILDINGS.tower;
      const rangeBonus = this.techs.optics ? 1.4 : 1.0;
      const dmgBonus = this.techs.optics ? 6 : 0;
      for (const b of this.buildings) {
        if (b.type !== "tower") continue;
        b.fireCooldown -= dt;
        if (b.fireCooldown > 0 || this.raiders.length === 0) continue;

        let target = null;
        let minD = spec.range * rangeBonus;
        for (const r of this.raiders) {
          const d = dist(b.x, b.y, r.x, r.y);
          if (d < minD) {
            minD = d;
            target = r;
          }
        }
        if (target) {
          b.fireCooldown = spec.fireCooldown;
          this.arrows.push({
            x: b.x,
            y: b.y - 24,
            targetId: target.id,
            vx: 0,
            vy: 0,
            speed: 380,
            damage: spec.damage + dmgBonus,
            life: 1.6,
          });
          this.sound.arrow();
        }
      }
    }

    updateArrows(dt) {
      this.arrows = this.arrows.filter((a) => {
        a.life -= dt;
        if (a.life <= 0) return false;
        const t = this.raiders.find((r) => r.id === a.targetId);
        if (!t) return false;
        const dx = t.x - a.x;
        const dy = t.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d < t.r + 6) {
          t.hp -= a.damage;
          t.flash = 0.16;
          this.spawnBurst(t.x, t.y, "#ff7b5c", 6);
          this.sound.hit();
          return false;
        }
        a.vx = (dx / d) * a.speed;
        a.vy = (dy / d) * a.speed;
        a.x += a.vx * dt;
        a.y += a.vy * dt;
        return true;
      });
    }

    handleSolidCollision(mover, entity, kind) {
      // Chief or Villager colliding with a resource node -> Gather!
      if (kind === "node" && (mover.kind === "chief" || mover.kind === "villager")) {
        if (mover.kind === "chief" && mover.gatherCooldown <= 0) {
          if (this.collectFromNode(entity, mover)) {
            mover.gatherCooldown = 0.48;
          }
        } else if (mover.kind === "villager" && mover.task !== "returning" && mover.gatherCooldown <= 0) {
          if (!this.isNodeAvailable(entity)) return;
          const take = Math.min(entity.amount, entity.yield);
          entity.amount -= take;
          entity.shake = 1;
          mover.cargoKind = entity.kind;
          mover.cargoAmount = take;
          mover.task = "returning";
          mover.gatherCooldown = 0.65;
          this.spawnBurst(entity.x, entity.y - 8, "#f0f5c4", 4);
        }
      }

      // Villager returning cargo collides with Town Hall -> Deposit!
      if (kind === "townhall" && mover.kind === "villager" && mover.task === "returning" && mover.cargoAmount > 0) {
        this.addResource(mover.cargoKind, mover.cargoAmount, this.townHall.x + (Math.random() - 0.5) * 30, this.townHall.y - 42);
        this.spawnBurst(this.townHall.x, this.townHall.y - 10, "#fff29e", 6);
        this.sound.deposit();
        mover.cargoAmount = 0;
        mover.cargoKind = null;
        mover.task = "gathering";
      }

      // Raider collides with Town Hall -> Deal damage!
      if (kind === "townhall" && mover.kind === "raider" && mover.attackCooldown <= 0) {
        this.townHall.hp = Math.max(0, this.townHall.hp - 6);
        this.townHall.hitFlash = 1;
        mover.attackCooldown = 1.05;
        this.sound.hit();
        this.addFloatingText("-6 HP", this.townHall.x, this.townHall.y - 44, "#d93b32");
        this.spawnBurst(mover.x, mover.y, "#ff7d66", 7);
      }
    }

    handleUnitCollision(a, b) {
      // Chief directly fights raiders on collision
      if (a.kind === "chief" && b.kind === "raider" && b.flash <= 0) {
        b.hp -= 12;
        b.flash = 0.25;
        this.spawnBurst(b.x, b.y, "#ffcf5c", 6);
        this.sound.hit();
      } else if (b.kind === "chief" && a.kind === "raider" && a.flash <= 0) {
        a.hp -= 12;
        a.flash = 0.25;
        this.spawnBurst(a.x, a.y, "#ffcf5c", 6);
        this.sound.hit();
      }
    }

    // -----------------------------------------------------------------------
    // Particles & Floating Feedback
    // -----------------------------------------------------------------------
    spawnBurst(x, y, color, count = 8) {
      for (let i = 0; i < count; i++) {
        const ang = (Math.PI * 2 * i) / count + Math.random() * 0.6;
        const spd = 28 + Math.random() * 72;
        this.particles.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 20,
          r: 2 + Math.random() * 2.5,
          life: 0.4 + Math.random() * 0.3,
          maxLife: 0.7,
          color,
          gravity: 120,
        });
      }
    }

    spawnConfetti(x, y, count = 40) {
      const colors = ["#f4c430", "#2c7a4b", "#e04a4a", "#3a87cc", "#fff5c2"];
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 80 + Math.random() * 190;
        this.particles.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 120,
          r: 4 + Math.random() * 3,
          life: 1.4 + Math.random() * 1.1,
          maxLife: 2.5,
          color: colors[i % colors.length],
          gravity: 180,
        });
      }
    }

    addFloatingText(text, x, y, color) {
      this.floatingTexts.push({ text, x, y, color, life: 1.0, maxLife: 1.0 });
    }

    updateParticles(dt) {
      this.particles = this.particles.filter((p) => {
        p.life -= dt;
        if (p.life <= 0) return false;
        p.vy += p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        return true;
      });
      this.floatingTexts = this.floatingTexts.filter((t) => {
        t.life -= dt;
        if (t.life <= 0) return false;
        t.y -= 26 * dt;
        return true;
      });
    }

    // -----------------------------------------------------------------------
    // UI Sync Helpers
    // -----------------------------------------------------------------------
    showToast(msg) {
      this.ui.toast.textContent = msg;
      this.ui.toast.classList.remove("hidden");
      this.toastTimer = 2.6;
    }

    getScore() {
      const techCount = Object.values(this.techs).filter(Boolean).length + (this.stage2Unlocked ? 2 : 0);
      return (
        this.stats.gathered +
        this.stats.built * 50 +
        this.units.length * 25 +
        techCount * 75 +
        this.stats.defeated * 40
      );
    }

    updateModalStats(container) {
      container.innerHTML = `
        <div class="stat-box"><strong>${this.getScore()}</strong><span>Score</span></div>
        <div class="stat-box"><strong>${this.day}</strong><span>Day</span></div>
        <div class="stat-box"><strong>${this.units.length}/${this.getPopCap()}</strong><span>Settlers</span></div>
        <div class="stat-box"><strong>${this.stats.built}</strong><span>Built</span></div>
        <div class="stat-box"><strong>${this.stats.gathered}</strong><span>Gathered</span></div>
        <div class="stat-box"><strong>${this.stats.defeated}</strong><span>Raiders</span></div>
      `;
    }

    syncHUD() {
      const cap = this.getStorageCap();
      this.ui.resWood.textContent = `${Math.floor(this.resources.wood)}/${cap}`;
      this.ui.resFood.textContent = `${Math.floor(this.resources.food)}/${cap}`;
      this.ui.resStone.textContent = `${Math.floor(this.resources.stone)}/${cap}`;
      this.ui.resGold.textContent = `${Math.floor(this.resources.gold)}/${cap}`;
      this.ui.resPop.textContent = `${this.units.length}/${this.getPopCap()}`;
      if (this.ui.popGrowthStatus) {
        const hasHousing = this.units.length < this.getPopCap();
        const hasFood = this.resources.food >= 25;
        if (!hasHousing) {
          this.ui.popGrowthStatus.textContent = "Need House";
          this.ui.popGrowthStatus.classList.add("is-blocked");
        } else if (!hasFood) {
          this.ui.popGrowthStatus.textContent = "Need Food";
          this.ui.popGrowthStatus.classList.add("is-blocked");
        } else {
          const pct = Math.min(99, Math.round((this.popGrowthTimer / 8.0) * 100));
          this.ui.popGrowthStatus.textContent = `Growing ${pct}%`;
          this.ui.popGrowthStatus.classList.remove("is-blocked");
        }
      }

      const hpPct = Math.round((this.townHall.hp / this.townHall.maxHp) * 100);
      this.ui.hudHpBar.style.width = `${hpPct}%`;
      this.ui.hudHpBar.style.background =
        hpPct > 50 ? "linear-gradient(90deg, #2d8a52, #4ec473)" : hpPct > 25 ? "#d9921e" : "#c7392e";
      this.ui.hudHpText.textContent = this.townHall.hp;

      this.ui.hudAge.textContent = this.age === 1 ? "Age I" : "Age II";
      if (this.ui.hudTechStage) {
        this.ui.hudTechStage.textContent = this.stage2Unlocked ? "Stage 2" : "Stage 1";
      }
      this.ui.hudDay.textContent = `Day ${this.day}`;

      // Settlement Progress Score
      if (this.ui.hudScore) {
        this.ui.hudScore.textContent = this.getScore();
      }

      // Countdown Timer (MM:SS)
      if (this.ui.hudTimer) {
        const secs = Math.ceil(this.countdownTimer);
        const mm = String(Math.floor(secs / 60)).padStart(2, "0");
        const ss = String(secs % 60).padStart(2, "0");
        this.ui.hudTimer.textContent = `${mm}:${ss}`;
      }

      const badge = this.ui.hudStateBadge;
      badge.textContent = this.state;
      badge.className = "pill state-badge";
      if (this.state === GameState.PAUSED) badge.classList.add("is-paused");
      else if (this.state === GameState.VICTORY) badge.classList.add("is-victory");
      else if (this.state === GameState.GAME_OVER) badge.classList.add("is-gameover");

      // Dual Development Targets + milestone notifications
      const goal = this.getGoal();
      const advCount = this.getAdvancedBuildingCount();
      const pDone = this.units.length >= goal.population;
      const aDone = advCount >= goal.advancedBuildings;
      if (this.state === GameState.PLAYING) {
        if (pDone && !this.objNotified.pop) {
          this.objNotified.pop = true;
          this.showToast(`Target 1 Complete: Population ${goal.population}/${goal.population}!`);
        } else if (aDone && !this.objNotified.buildings) {
          this.objNotified.buildings = true;
          this.showToast(`Target 2 Complete: Adv. Buildings ${goal.advancedBuildings}/${goal.advancedBuildings}!`);
        }
      }
      const pPct = Math.min(100, Math.round((this.units.length / goal.population) * 100));
      const aPct = Math.min(100, Math.round((advCount / goal.advancedBuildings) * 100));
      this.ui.objectiveItems.innerHTML = `
        <span class="${pDone ? "done" : ""}">Pop ${Math.min(this.units.length, goal.population)}/${goal.population} (${pPct}%)</span>
        <span class="${aDone ? "done" : ""}">Adv. Buildings ${Math.min(advCount, goal.advancedBuildings)}/${goal.advancedBuildings} (${aPct}%)</span>
      `;

      // Affordability states
      this.ui.buildButtons.forEach((btn) => {
        const type = btn.dataset.build;
        btn.disabled = !this.canAfford(BUILDINGS[type].cost);
      });
      this.ui.btnRecruit.disabled = !this.canAfford(VILLAGER_COST) || this.units.length >= this.getPopCap();

      // Tech Stage 1 & Stage 2 progress
      const researchedCount = Object.values(this.techs).filter(Boolean).length;
      const stage1Done = researchedCount === Object.keys(TECH_STAGE_1).length;
      if (this.ui.techProgress) {
        this.ui.techProgress.textContent = this.stage2Unlocked
          ? "Stage 2 · Advanced Civ"
          : `Stage 1: ${researchedCount}/${Object.keys(TECH_STAGE_1).length}`;
      }
      this.ui.techButtons.forEach((btn) => {
        const id = btn.dataset.tech;
        const spec = TECH_STAGE_1[id];
        const done = !!this.techs[id];
        btn.classList.toggle("researched", done);
        btn.disabled = done || this.units.length < spec.minPop || !this.canAfford(spec.cost);
        const small = btn.querySelector("small");
        if (small && done) small.textContent = "Researched";
      });
      if (this.ui.btnTechStage2 && this.ui.stage2Req) {
        const milestoneDone = stage1Done && this.buildings.length >= 2;
        this.ui.btnTechStage2.classList.toggle("researched", this.stage2Unlocked);
        this.ui.btnTechStage2.disabled = this.stage2Unlocked || !milestoneDone || !this.canAfford(TECH_STAGE_2.cost);
        this.ui.stage2Req.textContent = this.stage2Unlocked
          ? "Stage 2 Active"
          : milestoneDone
            ? "80W · 60F · 50S · 30G"
            : "Stage 1 + 2 Bldgs";
      }
    }

    // -----------------------------------------------------------------------
    // Rendering
    // -----------------------------------------------------------------------
    render() {
      const ctx = this.ctx;

      // Full-bleed turquoise ocean background (no letterbox bars!)
      const grad = ctx.createRadialGradient(
        this.viewW * 0.5, this.viewH * 0.45, Math.min(this.viewW, this.viewH) * 0.12,
        this.viewW * 0.5, this.viewH * 0.5, Math.max(this.viewW, this.viewH) * 0.72
      );
      grad.addColorStop(0, "#2d9db5");
      grad.addColorStop(0.55, "#1f7f99");
      grad.addColorStop(1, "#15596e");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, this.viewW, this.viewH);

      ctx.save();
      ctx.translate(this.offsetX, this.offsetY);
      ctx.scale(this.scale, this.scale);

      const handler = this.stateHandlers[this.state];
      if (handler && handler.render) handler.render(ctx);

      ctx.restore();

      // Screen-space debug telemetry ribbon when hitboxes toggled
      if (this.showHitboxes) this.renderDebugOverlay(ctx);
    }

    renderWorld(ctx) {
      this.renderIsland(ctx);

      // Click destination marker
      if (this.clickMarker) {
        const alpha = clamp(this.clickMarker.life / 0.45, 0, 1);
        ctx.save();
        ctx.strokeStyle = this.clickMarker.color;
        ctx.globalAlpha = alpha;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(this.clickMarker.x, this.clickMarker.y, 18 - alpha * 10, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Farms render under units
      for (const b of this.buildings) {
        if (b.type === "farm") {
          ctx.drawImage(this.sprites.farm, b.x - 43, b.y - 30);
        }
      }

      // Depth-sorted renderables (Y-sorting gives crisp 2.5D diorama overlap)
      const drawList = [];

      drawList.push({
        y: this.townHall.y + 16,
        draw: () => {
          this.drawShadow(ctx, this.townHall.x, this.townHall.y + 22, 56, 18);
          ctx.save();
          if (this.townHall.hitFlash > 0) ctx.filter = "brightness(1.35) sepia(0.35)";
          ctx.drawImage(this.sprites.townhall, this.townHall.x - 64, this.townHall.y - 84);
          if (this.stage2Unlocked) {
            ctx.strokeStyle = "#f4c430";
            ctx.lineWidth = 2.5;
            ctx.strokeRect(this.townHall.x - 42, this.townHall.y - 34, 84, 52);
          }
          ctx.restore();
          this.drawHpBar(ctx, this.townHall.x, this.townHall.y - 84, 62, this.townHall.hp / this.townHall.maxHp);
        },
      });

      for (const b of this.buildings) {
        if (b.type === "farm") continue;
        drawList.push({
          y: b.y + b.hh,
          draw: () => {
            ctx.save();
            if (b.spawnScale !== undefined && b.spawnScale < 1) {
              ctx.translate(b.x, b.y);
              ctx.scale(b.spawnScale, b.spawnScale);
              ctx.translate(-b.x, -b.y);
            }
            if (b.type === "house") {
              this.drawShadow(ctx, b.x, b.y + 19, 34, 12);
              ctx.drawImage(this.sprites.house, b.x - 36, b.y - 40);
            } else if (b.type === "storage" || b.type === "lumber" || b.type === "mine") {
              this.drawShadow(ctx, b.x, b.y + 19, 32, 11);
              ctx.drawImage(this.sprites.storage, b.x - 34, b.y - 34);
            } else if (b.type === "tower") {
              this.drawShadow(ctx, b.x, b.y + 21, 24, 10);
              ctx.drawImage(this.sprites.tower, b.x - 30, b.y - 54);
              if (this.showHitboxes) {
                ctx.save();
                ctx.strokeStyle = "rgba(45, 117, 184, 0.35)";
                ctx.setLineDash([6, 6]);
                ctx.beginPath();
                ctx.arc(b.x, b.y, BUILDINGS.tower.range, 0, Math.PI * 2);
                ctx.stroke();
                ctx.restore();
              }
            }
            if (this.selectedBuildingId === b.id) {
              ctx.strokeStyle = "#f4c430";
              ctx.lineWidth = 2;
              ctx.strokeRect(b.x - b.hw - 3, b.y - b.hh - 3, b.hw * 2 + 6, b.hh * 2 + 6);
            }
            ctx.restore();
            if (b.hp < b.maxHp) {
              this.drawHpBar(ctx, b.x, b.y - b.hh - 18, 44, b.hp / b.maxHp);
            }
          },
        });
      }

      for (const n of this.nodes) {
        drawList.push({
          y: n.y + n.hh,
          draw: () => {
            const wobble = n.shake > 0 ? Math.sin(this.elapsed * 55) * n.shake * 3.5 : 0;
            if (n.kind === "tree") {
              const sway = Math.sin(this.elapsed * 2.1 + n.x * 0.05) * 1.4;
              this.drawShadow(ctx, n.x, n.y + 10, 22, 9);
              ctx.drawImage(this.sprites.tree, n.x - 32 + wobble + sway, n.y - 64);
            } else if (n.kind === "berry") {
              this.drawShadow(ctx, n.x, n.y + 9, 20, 8);
              ctx.drawImage(this.sprites.berry, n.x - 24 + wobble, n.y - 24);
            } else if (n.kind === "stone") {
              this.drawShadow(ctx, n.x, n.y + 10, 26, 9);
              ctx.drawImage(this.sprites.stone, n.x - 28 + wobble, n.y - 26);
            } else {
              this.drawShadow(ctx, n.x, n.y + 10, 26, 9);
              ctx.drawImage(this.sprites.gold, n.x - 28 + wobble, n.y - 26);
            }
          },
        });
      }

      for (const o of this.obstacles) {
        drawList.push({
          y: o.y + o.hh,
          draw: () => {
            this.drawShadow(ctx, o.x, o.y + 10, 22, 8);
            ctx.drawImage(this.sprites.boulder, o.x - 26, o.y - 24);
          },
        });
      }

      const drawActor = (actor, prefix) => {
        const frame = Math.floor(actor.animTime) % 2;
        const img = this.sprites[`${prefix}_${frame}`];
        const bob = Math.abs(Math.sin(actor.animTime * 0.9)) * (Math.hypot(actor.vx, actor.vy) > 5 ? 2.5 : 0.8);
        this.drawShadow(ctx, actor.x, actor.y + 7, actor.r, 5);
        ctx.save();
        ctx.translate(actor.x, actor.y - bob);
        ctx.scale(actor.facing, 1);
        if (actor.flash > 0) ctx.filter = "brightness(1.8)";
        ctx.drawImage(img, -16, -24);
        ctx.restore();

        // Cargo dot above returning villagers
        if (actor.kind === "villager" && actor.task === "returning" && actor.cargoKind) {
          const colors = { tree: "#8c5627", berry: "#e04a4a", stone: "#8a97a4", gold: "#f4c430" };
          ctx.fillStyle = colors[actor.cargoKind] || "#fff";
          ctx.beginPath();
          ctx.arc(actor.x, actor.y - 28, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "#fff";
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        if (actor.kind === "chief") {
          ctx.fillStyle = "rgba(244, 196, 48, 0.92)";
          ctx.beginPath();
          ctx.moveTo(actor.x, actor.y - 31);
          ctx.lineTo(actor.x - 4, actor.y - 38);
          ctx.lineTo(actor.x + 4, actor.y - 38);
          ctx.closePath();
          ctx.fill();
        }
        if (actor.kind === "raider" && actor.hp < actor.maxHp) {
          this.drawHpBar(ctx, actor.x, actor.y - 31, 24, actor.hp / actor.maxHp);
        }
      };

      drawList.push({ y: this.chief.y + 8, draw: () => drawActor(this.chief, "chief") });
      for (const u of this.units) drawList.push({ y: u.y + 8, draw: () => drawActor(u, "villager") });
      for (const r of this.raiders) drawList.push({ y: r.y + 8, draw: () => drawActor(r, "raider") });

      drawList.sort((a, b) => a.y - b.y);
      for (const item of drawList) item.draw();

      // Arrows
      ctx.strokeStyle = "#3c2817";
      ctx.lineWidth = 2.5;
      for (const a of this.arrows) {
        const ang = Math.atan2(a.vy, a.vx);
        ctx.beginPath();
        ctx.moveTo(a.x - Math.cos(ang) * 7, a.y - Math.sin(ang) * 7);
        ctx.lineTo(a.x + Math.cos(ang) * 7, a.y + Math.sin(ang) * 7);
        ctx.stroke();
      }

      // Hazard Warnings (pulsing ring before impact)
      for (const w of this.hazardWarnings) {
        const pulse = 0.65 + 0.35 * Math.sin(this.elapsed * 14);
        ctx.save();
        ctx.strokeStyle = w.kind === "fire" ? "#f97316" : "#ef4444";
        ctx.fillStyle = "rgba(239, 68, 68, 0.16)";
        ctx.lineWidth = 2.5;
        ctx.globalAlpha = pulse;
        ctx.beginPath();
        ctx.arc(w.x, w.y, w.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#fff";
        ctx.font = "800 11px 'Segoe UI', system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(`! ${w.kind.toUpperCase()}`, w.x, w.y - w.r - 6);
        ctx.restore();
      }

      // Active Spreading Fires
      for (const f of this.fires) {
        ctx.save();
        const flicker = Math.sin(this.elapsed * 18 + f.x) * 3;
        ctx.fillStyle = "rgba(249, 115, 22, 0.82)";
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r * 0.75 + flicker * 0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#fde047";
        ctx.beginPath();
        ctx.arc(f.x, f.y - 3, f.r * 0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Temporary Resource Blockages
      for (const blk of this.tempBlockages) {
        ctx.save();
        ctx.strokeStyle = "#dc2626";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(blk.x, blk.y, 22, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = "#dc2626";
        ctx.font = "700 10px 'Segoe UI', system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("BLOCKED", blk.x, blk.y - 26);
        ctx.restore();
      }

      // Building placement ghost preview (snapped to grid)
      if (this.state === GameState.PLAYING && this.buildMode && this.pointerWorld.inside) {
        const snapped = this.snapToGrid(this.pointerWorld.x, this.pointerWorld.y);
        const wx = snapped.x;
        const wy = snapped.y;
        const valid = this.canPlaceBuildingAt(this.buildMode, wx, wy);
        const dims = this.getRotatedDims(this.buildMode);
        ctx.save();
        ctx.globalAlpha = 0.62;
        if (this.buildMode === "house") ctx.drawImage(this.sprites.house, wx - 36, wy - 40);
        else if (this.buildMode === "farm") ctx.drawImage(this.sprites.farm, wx - 43, wy - 30);
        else if (this.buildMode === "storage") ctx.drawImage(this.sprites.storage, wx - 34, wy - 34);
        else ctx.drawImage(this.sprites.tower, wx - 30, wy - 54);
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = valid ? "rgba(56, 193, 114, 0.28)" : "rgba(217, 62, 50, 0.32)";
        ctx.strokeStyle = valid ? "#26a65b" : "#d93e32";
        ctx.lineWidth = 2;
        ctx.fillRect(wx - dims.w / 2, wy - dims.h / 2, dims.w, dims.h);
        ctx.strokeRect(wx - dims.w / 2, wy - dims.h / 2, dims.w, dims.h);
        ctx.restore();
      }

      // Particles
      for (const p of this.particles) {
        ctx.save();
        ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Floating texts
      ctx.save();
      ctx.font = "700 13px 'Segoe UI', system-ui, sans-serif";
      ctx.textAlign = "center";
      for (const t of this.floatingTexts) {
        ctx.globalAlpha = clamp(t.life / t.maxLife, 0, 1);
        ctx.lineWidth = 3;
        ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
        ctx.strokeText(t.text, t.x, t.y);
        ctx.fillStyle = t.color;
        ctx.fillText(t.text, t.x, t.y);
      }
      ctx.restore();

      // World-space collision debug overlay
      if (this.showHitboxes) this.renderHitboxes(ctx);
    }

    renderIsland(ctx) {
      // Animated coastal wave foam
      const pulse = Math.sin(this.elapsed * 1.9) * 6;
      ctx.save();
      ctx.fillStyle = "rgba(182, 238, 245, 0.28)";
      ctx.beginPath();
      ctx.ellipse(ISLAND_CX, ISLAND_CY + 6, ISLAND_RX + 24 + pulse, ISLAND_RY + 20 + pulse * 0.6, 0, 0, Math.PI * 2);
      ctx.fill();

      // Sandy shallows & cliff rim
      ctx.fillStyle = "#c8a96e";
      ctx.beginPath();
      ctx.ellipse(ISLAND_CX, ISLAND_CY + 14, ISLAND_RX + 2, ISLAND_RY + 4, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#e8d39e";
      ctx.beginPath();
      ctx.ellipse(ISLAND_CX, ISLAND_CY, ISLAND_RX, ISLAND_RY, 0, 0, Math.PI * 2);
      ctx.fill();

      // Lush grass layers
      ctx.fillStyle = "#62aa4f";
      ctx.beginPath();
      ctx.ellipse(ISLAND_CX, ISLAND_CY - 2, ISLAND_RX - 24, ISLAND_RY - 20, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#72ba57";
      ctx.beginPath();
      ctx.ellipse(ISLAND_CX, ISLAND_CY - 4, ISLAND_RX - 76, ISLAND_RY - 54, 0, 0, Math.PI * 2);
      ctx.fill();

      // Subtle central hamlet clearing / dirt courtyard
      ctx.fillStyle = "rgba(218, 193, 138, 0.45)";
      ctx.beginPath();
      ctx.ellipse(ISLAND_CX, ISLAND_CY + 24, 132, 74, 0, 0, Math.PI * 2);
      ctx.fill();

      // Visible Settlement Areas (buildable empty land plots)
      for (const z of this.getSettlementZones()) {
        ctx.save();
        ctx.fillStyle = "rgba(232, 224, 182, 0.22)";
        ctx.fillRect(z.x, z.y, z.w, z.h);
        ctx.strokeStyle = this.buildMode ? "rgba(44, 122, 75, 0.72)" : "rgba(118, 86, 46, 0.38)";
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 5]);
        ctx.strokeRect(z.x, z.y, z.w, z.h);
        ctx.setLineDash([]);
        // Grid lines when in build mode
        if (this.buildMode) {
          ctx.strokeStyle = "rgba(44, 122, 75, 0.25)";
          ctx.lineWidth = 1;
          for (let gx = z.x + TILE_SIZE; gx < z.x + z.w; gx += TILE_SIZE) {
            ctx.beginPath(); ctx.moveTo(gx, z.y); ctx.lineTo(gx, z.y + z.h); ctx.stroke();
          }
          for (let gy = z.y + TILE_SIZE; gy < z.y + z.h; gy += TILE_SIZE) {
            ctx.beginPath(); ctx.moveTo(z.x, gy); ctx.lineTo(z.x + z.w, gy); ctx.stroke();
          }
        }
        ctx.fillStyle = "rgba(69, 49, 28, 0.65)";
        ctx.font = "700 10px 'Segoe UI', system-ui, sans-serif";
        ctx.fillText(z.name.toUpperCase(), z.x + 6, z.y + 13);
        ctx.restore();
      }

      // Blocked Land Areas (rocky/marsh terrain)
      for (const area of this.getBlockedAreas()) {
        ctx.save();
        ctx.fillStyle = "rgba(92, 82, 72, 0.42)";
        ctx.fillRect(area.x, area.y, area.w, area.h);
        ctx.strokeStyle = "rgba(185, 56, 44, 0.65)";
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 4]);
        ctx.strokeRect(area.x, area.y, area.w, area.h);
        ctx.setLineDash([]);
        ctx.fillStyle = "rgba(62, 34, 28, 0.78)";
        ctx.font = "700 10px 'Segoe UI', system-ui, sans-serif";
        ctx.fillText(`BLOCKED · ${area.name.toUpperCase()}`, area.x + 6, area.y + 14);
        ctx.restore();
      }

      // Top-down River & Wooden Bridge
      for (const r of this.getRivers()) {
        ctx.save();
        ctx.fillStyle = "#2b8ea6";
        ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.strokeStyle = "#d9c28d";
        ctx.lineWidth = 3;
        ctx.strokeRect(r.x, r.y, r.w, r.h);
        // Animated water flow lines
        ctx.strokeStyle = "rgba(210, 248, 255, 0.45)";
        ctx.lineWidth = 2;
        const flow = (this.elapsed * 28) % 36;
        for (let wy = r.y + flow; wy < r.y + r.h - 10; wy += 36) {
          ctx.beginPath();
          ctx.moveTo(r.x + 12, wy);
          ctx.lineTo(r.x + 12, wy + 14);
          ctx.moveTo(r.x + 30, wy + 8);
          ctx.lineTo(r.x + 30, wy + 20);
          ctx.stroke();
        }
        ctx.restore();
      }
      for (const br of this.getBridges()) {
        ctx.save();
        ctx.fillStyle = "#8a5a2e";
        ctx.fillRect(br.x, br.y, br.w, br.h);
        ctx.strokeStyle = "#523316";
        ctx.lineWidth = 2;
        ctx.strokeRect(br.x, br.y, br.w, br.h);
        for (let px = br.x + 8; px < br.x + br.w; px += 10) {
          ctx.beginPath(); ctx.moveTo(px, br.y); ctx.lineTo(px, br.y + br.h); ctx.stroke();
        }
        ctx.restore();
      }

      // Wildflowers
      for (const f of this.flowers) {
        ctx.fillStyle = f.c;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.s, 0, Math.PI * 2);
        ctx.fill();
      }

      // Shimmering ocean ripples around island
      ctx.strokeStyle = "rgba(232, 252, 255, 0.32)";
      ctx.lineWidth = 2;
      for (const w of this.waveSeeds) {
        const rx = ISLAND_RX + 54 + Math.sin(this.elapsed * 1.3 + w.phase) * 14;
        const ry = ISLAND_RY + 38 + Math.cos(this.elapsed * 1.1 + w.phase) * 10;
        const x = ISLAND_CX + Math.cos(w.angle) * rx;
        const y = ISLAND_CY + Math.sin(w.angle) * ry;
        ctx.beginPath();
        ctx.moveTo(x - 12, y);
        ctx.quadraticCurveTo(x, y - 3, x + 12, y);
        ctx.stroke();
      }
      ctx.restore();
    }

    drawShadow(ctx, x, y, rx, ry) {
      ctx.fillStyle = "rgba(18, 42, 20, 0.24)";
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    drawHpBar(ctx, x, y, w, ratio) {
      const r = clamp(ratio, 0, 1);
      ctx.fillStyle = "rgba(25, 20, 16, 0.65)";
      ctx.fillRect(x - w / 2, y, w, 5);
      ctx.fillStyle = r > 0.5 ? "#4bd37b" : r > 0.25 ? "#f5a623" : "#e5483b";
      ctx.fillRect(x - w / 2 + 1, y + 1, (w - 2) * r, 3);
    }

    renderHitboxes(ctx) {
      ctx.save();
      ctx.lineWidth = 1.6;

      // Island boundary ellipse
      ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.ellipse(ISLAND_CX, ISLAND_CY, ISLAND_RX - 14, ISLAND_RY - 14, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Solid AABB hitboxes
      const drawBox = (e, color) => {
        const b = getEntityAABB(e);
        ctx.strokeStyle = color;
        ctx.fillStyle = color.replace("1)", "0.12)");
        ctx.fillRect(b.x, b.y, b.w, b.h);
        ctx.strokeRect(b.x, b.y, b.w, b.h);
      };

      drawBox(this.townHall, "rgba(255, 196, 0, 1)");
      for (const area of this.getBlockedAreas()) {
        ctx.strokeStyle = "rgba(239, 68, 68, 1)";
        ctx.fillStyle = "rgba(239, 68, 68, 0.14)";
        ctx.fillRect(area.x, area.y, area.w, area.h);
        ctx.strokeRect(area.x, area.y, area.w, area.h);
      }
      for (const o of this.obstacles) drawBox(o, "rgba(248, 113, 113, 1)");
      for (const b of this.buildings) drawBox(b, "rgba(56, 189, 248, 1)");
      for (const n of this.nodes) drawBox(n, "rgba(134, 239, 172, 1)");

      // Unit Circle colliders
      const drawCircle = (u, color) => {
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.arc(u.x, u.y, u.r, 0, Math.PI * 2);
        ctx.stroke();
        // Velocity vector
        ctx.beginPath();
        ctx.moveTo(u.x, u.y);
        ctx.lineTo(u.x + u.vx * 0.16, u.y + u.vy * 0.16);
        ctx.stroke();
      };

      drawCircle(this.chief, "rgba(255, 255, 255, 1)");
      for (const u of this.units) drawCircle(u, "rgba(96, 165, 250, 1)");
      for (const r of this.raiders) drawCircle(r, "rgba(248, 113, 113, 1)");

      // Active collision contact points
      ctx.fillStyle = "#ff4d4d";
      for (const c of this.collisionContacts) {
        ctx.beginPath();
        ctx.arc(c.cx, c.cy, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    renderDebugOverlay(ctx) {
      ctx.save();
      const x = 14;
      const y = this.viewH - 148;
      ctx.fillStyle = "rgba(14, 24, 30, 0.82)";
      ctx.strokeStyle = "rgba(134, 239, 172, 0.6)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(x, y, 226, 76, 10);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#d1fae5";
      ctx.font = "600 11px ui-monospace, SFMono-Regular, Consolas, monospace";
      ctx.fillText(`STATE: ${this.state} | FPS: ${this.fps}`, x + 10, y + 19);
      ctx.fillText(`DT: ${(this.dt * 1000).toFixed(1)} ms | Scale: ${this.scale.toFixed(2)}x`, x + 10, y + 36);
      ctx.fillText(`Collisions: ${this.activeCollisions} (Total: ${this.totalCollisions})`, x + 10, y + 53);
      ctx.fillText(`Entities: ${this.units.length + 1 + this.raiders.length + this.buildings.length + this.nodes.length + 1}`, x + 10, y + 68);
      ctx.restore();
    }
  }

  // Boot the game when DOM is ready
  window.addEventListener("DOMContentLoaded", () => {
    const canvas = document.getElementById("game-canvas");
    if (canvas) {
      window.miniCiv = new MiniCivGame(canvas);
    }
  });
})(typeof window !== "undefined" ? window : globalThis);
