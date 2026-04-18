/* ═══════════════════════════════════════════════════════════════
   NEON PARK — CYBERPUNK PARKING SIM
   script.js — Full game engine (Canvas 2D top-view + follow cam)
   
   ARCHITECTURE:
   ├── AudioEngine      — Web Audio API synth sounds
   ├── ParticleSystem   — Smoke, sparks, rain
   ├── Car              — Physics body
   ├── ParkingSpot      — Target zone logic
   ├── Level            — Level/obstacle data
   ├── Renderer         — Canvas 2D draw calls
   ├── GameLoop         — rAF main loop
   └── UI               — Screen transitions, HUD updates
═══════════════════════════════════════════════════════════════ */

'use strict';

/* ── Canvas Setup ── */
const canvas = document.getElementById('gameCanvas');
const ctx    = canvas.getContext('2d');

function resizeCanvas() {
  canvas.width  = window.innerWidth;
  canvas.height = window.innerHeight;
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

/* ════════════════════════════════════════════════════════
   AUDIO ENGINE  (Web Audio API — no files needed)
════════════════════════════════════════════════════════ */
const Audio = (() => {
  let ctx2; // AudioContext
  let engineOsc, engineGain;
  let bgGain;
  let muted = false;
  let started = false;

  function init() {
    if (started) return;
    started = true;
    ctx2 = new (window.AudioContext || window.webkitAudioContext)();

    // ── BG Music (simple synth loop) ──
    bgGain = ctx2.createGain();
    bgGain.gain.value = 0.12;
    bgGain.connect(ctx2.destination);
    playBgLoop();

    // ── Engine oscillator ──
    engineOsc  = ctx2.createOscillator();
    engineGain = ctx2.createGain();
    engineOsc.type = 'sawtooth';
    engineOsc.frequency.value = 60;
    engineGain.gain.value = 0;
    engineOsc.connect(engineGain);
    engineGain.connect(ctx2.destination);
    engineOsc.start();
  }

  function playBgLoop() {
    // Bass line pattern
    const bassNotes = [55, 55, 82.5, 55, 49, 55, 73.4, 55];
    const step = 0.22;
    bassNotes.forEach((freq, i) => {
      const t = ctx2.currentTime + i * step;
      const o = ctx2.createOscillator();
      const g = ctx2.createGain();
      const dist = ctx2.createWaveShaper();
      // waveshaper for gritty synth feel
      const curve = new Float32Array(256);
      for (let k = 0; k < 256; k++) { const x = (k * 2) / 256 - 1; curve[k] = (Math.PI + 300) * x / (Math.PI + 300 * Math.abs(x)); }
      dist.curve = curve;
      o.type = 'square'; o.frequency.value = freq;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.18, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + step * 0.9);
      o.connect(dist); dist.connect(g); g.connect(bgGain);
      o.start(t); o.stop(t + step);
    });

    // Arpeggio layer
    const arpNotes = [220, 277, 330, 440, 330, 277, 220, 165];
    arpNotes.forEach((freq, i) => {
      const t = ctx2.currentTime + i * step * 0.5;
      const o = ctx2.createOscillator();
      const g = ctx2.createGain();
      o.type = 'triangle'; o.frequency.value = freq;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.07, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
      o.connect(g); g.connect(bgGain);
      o.start(t); o.stop(t + 0.18);
    });

    // Schedule next loop
    setTimeout(playBgLoop, bassNotes.length * step * 1000 - 50);
  }

  function updateEngine(speed, handbrake) {
    if (!ctx2 || muted) return;
    const absSpeed = Math.abs(speed);
    const targetFreq = 60 + absSpeed * 3.5;
    const targetGain = handbrake ? 0.08 : Math.min(0.12, absSpeed * 0.003 + 0.02);
    engineOsc.frequency.setTargetAtTime(targetFreq, ctx2.currentTime, 0.05);
    engineGain.gain.setTargetAtTime(targetGain, ctx2.currentTime, 0.05);
  }

  function playCrash(intensity = 1) {
    if (!ctx2 || muted) return;
    const o = ctx2.createOscillator();
    const g = ctx2.createGain();
    const filt = ctx2.createBiquadFilter();
    o.type = 'sawtooth'; o.frequency.value = 120 * intensity;
    filt.type = 'lowpass'; filt.frequency.value = 600;
    g.gain.setValueAtTime(0.5 * intensity, ctx2.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + 0.4);
    o.connect(filt); filt.connect(g); g.connect(ctx2.destination);
    o.start(); o.stop(ctx2.currentTime + 0.4);

    // Noise burst
    const bufLen = ctx2.sampleRate * 0.3;
    const buf = ctx2.createBuffer(1, bufLen, ctx2.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) data[i] = (Math.random() * 2 - 1) * 0.6;
    const ns = ctx2.createBufferSource();
    const ng = ctx2.createGain();
    ns.buffer = buf;
    ng.gain.setValueAtTime(0.4, ctx2.currentTime);
    ng.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + 0.3);
    ns.connect(ng); ng.connect(ctx2.destination);
    ns.start();
  }

  function playBeep(freq = 880, dur = 0.12) {
    if (!ctx2 || muted) return;
    const o = ctx2.createOscillator();
    const g = ctx2.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.15, ctx2.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + dur);
    o.connect(g); g.connect(ctx2.destination);
    o.start(); o.stop(ctx2.currentTime + dur);
  }

  function playPerfect() {
    if (!ctx2 || muted) return;
    [523, 659, 784, 1047].forEach((f, i) => {
      const o = ctx2.createOscillator();
      const g = ctx2.createGain();
      o.frequency.value = f; o.type = 'triangle';
      const t = ctx2.currentTime + i * 0.12;
      g.gain.setValueAtTime(0.2, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      o.connect(g); g.connect(ctx2.destination);
      o.start(t); o.stop(t + 0.35);
    });
  }

  function toggleMute() {
    muted = !muted;
    if (ctx2) {
      bgGain.gain.value = muted ? 0 : 0.12;
      engineGain.gain.value = muted ? 0 : 0.05;
    }
    return muted;
  }

  return { init, updateEngine, playCrash, playBeep, playPerfect, toggleMute };
})();

/* ════════════════════════════════════════════════════════
   PARTICLE SYSTEM
════════════════════════════════════════════════════════ */
class ParticleSystem {
  constructor() { this.particles = []; }

  emit(x, y, count, opts = {}) {
    for (let i = 0; i < count; i++) {
      const angle  = (opts.angle  || 0) + (Math.random() - 0.5) * (opts.spread || Math.PI * 2);
      const speed  = (opts.speed  || 1) * (0.5 + Math.random());
      const life   = (opts.life   || 60) * (0.7 + Math.random() * 0.6);
      const size   = (opts.size   || 4)  * (0.5 + Math.random());
      this.particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life, maxLife: life,
        size, maxSize: size,
        color: opts.color || '#ffffff',
        type:  opts.type  || 'circle',
        gravity: opts.gravity || 0,
        drag:    opts.drag    || 0.97,
      });
    }
  }

  // Smoke trail from wheels
  emitSmoke(x, y, angle) {
    this.emit(x, y, 2, {
      angle: angle + Math.PI + (Math.random() - 0.5) * 0.8,
      speed: 1 + Math.random() * 1.5,
      spread: 0.6,
      life: 50 + Math.random() * 30,
      size: 6 + Math.random() * 8,
      color: `hsl(200,20%,${50 + Math.random() * 30}%)`,
      type: 'circle', drag: 0.95, gravity: -0.02,
    });
  }

  // Spark from collision
  emitSparks(x, y) {
    this.emit(x, y, 12, {
      speed: 3 + Math.random() * 3,
      spread: Math.PI * 2,
      life: 20 + Math.random() * 20,
      size: 2 + Math.random() * 3,
      color: `hsl(${30 + Math.random() * 30}, 100%, 70%)`,
      type: 'circle', drag: 0.92, gravity: 0.1,
    });
  }

  // Rain drops
  emitRain(width, height) {
    if (Math.random() > 0.4) {
      this.emit(
        Math.random() * width, -5, 1,
        { angle: Math.PI * 0.55, speed: 12 + Math.random() * 6, life: 60, size: 1, color: 'rgba(150,220,255,0.6)', type: 'line', drag: 1 }
      );
    }
  }

  update() {
    this.particles = this.particles.filter(p => p.life > 0);
    for (const p of this.particles) {
      p.x  += p.vx; p.y  += p.vy;
      p.vx *= p.drag; p.vy *= p.drag;
      p.vy += p.gravity;
      p.life--;
      p.size = p.maxSize * (p.life / p.maxLife); // shrink over time
    }
  }

  draw(ctx) {
    for (const p of this.particles) {
      const alpha = p.life / p.maxLife;
      ctx.save();
      ctx.globalAlpha = alpha;
      if (p.type === 'line') {
        ctx.strokeStyle = p.color; ctx.lineWidth = p.size;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 4, p.y - p.vy * 4);
        ctx.stroke();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(0.1, p.size), 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
  }
}

/* ════════════════════════════════════════════════════════
   MATH HELPERS
════════════════════════════════════════════════════════ */
const lerp  = (a, b, t) => a + (b - a) * t;
const clamp = (v, mn, mx) => Math.max(mn, Math.min(mx, v));
const dist  = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);

// Rectangle-rectangle collision (AABB with rotation)
function rectsOverlap(cx1, cy1, w1, h1, a1, cx2, cy2, w2, h2, a2) {
  // Separating Axis Theorem (simplified)
  const getCorners = (cx, cy, w, h, angle) => {
    const hw = w / 2, hh = h / 2;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    return [
      { x: cx + cos * -hw - sin * -hh, y: cy + sin * -hw + cos * -hh },
      { x: cx + cos *  hw - sin * -hh, y: cy + sin *  hw + cos * -hh },
      { x: cx + cos *  hw - sin *  hh, y: cy + sin *  hw + cos *  hh },
      { x: cx + cos * -hw - sin *  hh, y: cy + sin * -hw + cos *  hh },
    ];
  };
  const project = (corners, axis) => {
    let mn = Infinity, mx = -Infinity;
    for (const c of corners) { const d = c.x * axis.x + c.y * axis.y; mn = Math.min(mn, d); mx = Math.max(mx, d); }
    return { mn, mx };
  };
  const getAxes = (corners) => {
    const axes = [];
    for (let i = 0; i < corners.length; i++) {
      const next = corners[(i + 1) % corners.length];
      const edge = { x: next.x - corners[i].x, y: next.y - corners[i].y };
      const len = Math.hypot(edge.x, edge.y);
      axes.push({ x: -edge.y / len, y: edge.x / len });
    }
    return axes;
  };
  const c1 = getCorners(cx1, cy1, w1, h1, a1);
  const c2 = getCorners(cx2, cy2, w2, h2, a2);
  const axes = [...getAxes(c1), ...getAxes(c2)];
  for (const axis of axes) {
    const p1 = project(c1, axis), p2 = project(c2, axis);
    if (p1.mx < p2.mn || p2.mx < p1.mn) return false;
  }
  return true;
}

/* ════════════════════════════════════════════════════════
   CAR  (Physics)
════════════════════════════════════════════════════════ */
class Car {
  constructor(x, y) {
    // Position & orientation
    this.x = x; this.y = y;
    this.angle = 0;         // radians, 0 = pointing right

    // Physics
    this.speed    = 0;      // current speed (px/frame)
    this.maxSpeed = 7;      // forward max
    this.maxReverse= 4;     // reverse max
    this.accel    = 0.18;
    this.brakeForce = 0.25;
    this.friction = 0.96;   // rolling friction
    this.steerAngle = 0;    // current steering angle
    this.maxSteer  = 0.055;
    this.driftFactor = 0;   // 0=no drift, 1=full drift

    // Car dimensions
    this.width  = 34;
    this.height = 60;

    // State
    this.handbrake = false;
    this.crashed   = false;
    this.crashTimer= 0;

    // Wheel positions (relative)
    this.wheels = [
      { rx: -14, ry: -20 }, { rx: 14, ry: -20 }, // front
      { rx: -14, ry:  20 }, { rx: 14, ry:  20 }, // rear
    ];

    // Visuals
    this.color      = '#00f5ff';
    this.trailTimer = 0;
  }

  reset(x, y, angle = 0) {
    this.x = x; this.y = y; this.angle = angle;
    this.speed = 0; this.steerAngle = 0;
    this.crashed = false; this.crashTimer = 0;
  }

  update(keys, dt = 1) {
    if (this.crashed) {
      this.crashTimer--;
      if (this.crashTimer <= 0) this.crashed = false;
      this.speed *= 0.8;
      this._move();
      return;
    }

    // ── Input ──
    const fwd  = keys.forward;
    const back = keys.back;
    const left = keys.left;
    const right= keys.right;
    this.handbrake = keys.handbrake;

    // ── Acceleration ──
    if (fwd) {
      this.speed = Math.min(this.speed + this.accel * dt, this.maxSpeed * (G.state.speedMulti || 1));
    } else if (back) {
      if (this.speed > 0.2) {
        // Braking
        this.speed = Math.max(this.speed - this.brakeForce * dt, 0);
      } else {
        // Reverse
        this.speed = Math.max(this.speed - this.accel * 0.7 * dt, -this.maxReverse);
      }
    } else {
      // Coasting
      this.speed *= (this.handbrake ? 0.9 : this.friction);
      if (Math.abs(this.speed) < 0.05) this.speed = 0;
    }

    // ── Handbrake ──
    if (this.handbrake && Math.abs(this.speed) > 0.5) {
      this.speed *= 0.92;
      this.driftFactor = lerp(this.driftFactor, 0.85, 0.1);
    } else {
      this.driftFactor = lerp(this.driftFactor, 0, 0.08);
    }

    // ── Steering (speed-sensitive) ──
    const speedRatio = Math.abs(this.speed) / this.maxSpeed;
    const effectiveSteer = this.maxSteer * (0.3 + 0.7 * speedRatio);

    if (left)  this.steerAngle = lerp(this.steerAngle, -effectiveSteer, 0.18);
    else if (right) this.steerAngle = lerp(this.steerAngle,  effectiveSteer, 0.18);
    else        this.steerAngle = lerp(this.steerAngle, 0, 0.25);

    // Apply steering (only when moving)
    if (Math.abs(this.speed) > 0.1) {
      const steerMult = (this.speed > 0 ? 1 : -1) * (1 - this.driftFactor * 0.4);
      this.angle += this.steerAngle * steerMult * dt;
    }

    this._move();
  }

  _move() {
    this.x += Math.sin(this.angle) * this.speed;
    this.y -= Math.cos(this.angle) * this.speed;
  }

  // Get world-space corners for collision
  getCorners() {
    const hw = this.width / 2, hh = this.height / 2;
    const cos = Math.cos(this.angle), sin = Math.sin(this.angle);
    return [
      { x: this.x + cos * -hw - sin * -hh, y: this.y + sin * -hw + cos * -hh },
      { x: this.x + cos *  hw - sin * -hh, y: this.y + sin *  hw + cos * -hh },
      { x: this.x + cos *  hw - sin *  hh, y: this.y + sin *  hw + cos *  hh },
      { x: this.x + cos * -hw - sin *  hh, y: this.y + sin * -hw + cos *  hh },
    ];
  }

  getSpeed() { return Math.abs(this.speed) * 18; } // rough km/h conversion

  triggerCrash() {
    if (this.crashed) return false;
    this.crashed    = true;
    this.crashTimer = 40;
    this.speed = -this.speed * 0.5;
    return true;
  }
}

/* ════════════════════════════════════════════════════════
   PARKING SPOT
════════════════════════════════════════════════════════ */
class ParkingSpot {
  constructor(x, y, w, h, angle = 0) {
    this.x = x; this.y = y;
    this.w = w; this.h = h;
    this.angle = angle;
    this.parked = false;
    this.pulseT = 0;
  }

  // Returns 0-1 score of how well car is aligned
  checkParking(car) {
    // Distance to center
    const d = dist(car.x, car.y, this.x, this.y);
    const maxDist = Math.max(this.w, this.h) * 0.55;
    if (d > maxDist) return 0;

    // Angle alignment (0 = perfect)
    let angleDiff = Math.abs((car.angle - this.angle) % Math.PI);
    if (angleDiff > Math.PI / 2) angleDiff = Math.PI - angleDiff;
    const angleScore = 1 - angleDiff / (Math.PI / 2);

    // Position score
    const posScore = 1 - d / maxDist;

    return Math.pow(posScore * 0.6 + angleScore * 0.4, 1.5);
  }

  // Check if car is "in" the spot
  isCarParked(car) {
    return this.checkParking(car) > 0.72;
  }

  update() { this.pulseT += 0.04; }

  draw(ctx, camX, camY, camAngle, zoom) {
    ctx.save();
    ctx.translate(this.x - camX + canvas.width / 2, this.y - camY + canvas.height / 2);
    ctx.rotate(this.angle);

    const pulse = Math.sin(this.pulseT) * 0.4 + 0.6;
    const glowAlpha = this.parked ? 0.3 : pulse * 0.5 + 0.2;

    // Outer glow
    const grad = ctx.createLinearGradient(-this.w / 2, 0, this.w / 2, 0);
    const col = this.parked ? '57,255,20' : '255,230,0';
    grad.addColorStop(0, `rgba(${col},0)`);
    grad.addColorStop(0.5, `rgba(${col},${glowAlpha})`);
    grad.addColorStop(1, `rgba(${col},0)`);

    ctx.fillStyle = grad;
    ctx.fillRect(-this.w / 2, -this.h / 2, this.w, this.h);

    // Border
    ctx.strokeStyle = this.parked ? `rgba(57,255,20,${pulse * 0.8})` : `rgba(255,230,0,${pulse})`;
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 5]);
    ctx.strokeRect(-this.w / 2, -this.h / 2, this.w, this.h);
    ctx.setLineDash([]);

    // P label
    ctx.fillStyle = this.parked ? `rgba(57,255,20,${pulse})` : `rgba(255,230,0,${pulse})`;
    ctx.font = `bold ${Math.min(this.w, this.h) * 0.35}px Orbitron, monospace`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('P', 0, 0);

    ctx.restore();
  }
}

/* ════════════════════════════════════════════════════════
   OBSTACLE
════════════════════════════════════════════════════════ */
class Obstacle {
  constructor(x, y, w, h, angle = 0, type = 'wall') {
    this.x = x; this.y = y; this.w = w; this.h = h;
    this.angle = angle; this.type = type;
    this.neonT = 0;
  }

  collidesWith(car) {
    return rectsOverlap(car.x, car.y, car.width, car.height, car.angle,
                        this.x, this.y, this.w, this.h, this.angle);
  }

  update() { this.neonT += 0.03; }

  draw(ctx, camX, camY) {
    ctx.save();
    ctx.translate(this.x - camX + canvas.width / 2, this.y - camY + canvas.height / 2);
    ctx.rotate(this.angle);

    if (this.type === 'wall') {
      // Neon wall
      const pulse = Math.sin(this.neonT) * 0.3 + 0.7;
      ctx.fillStyle = 'rgba(10,15,35,0.9)';
      ctx.fillRect(-this.w / 2, -this.h / 2, this.w, this.h);

      // Neon edge glow
      ctx.shadowBlur = 10;
      ctx.shadowColor = `rgba(0,245,255,${pulse * 0.8})`;
      ctx.strokeStyle = `rgba(0,245,255,${pulse * 0.7})`;
      ctx.lineWidth = 2;
      ctx.strokeRect(-this.w / 2, -this.h / 2, this.w, this.h);

      // Stripe accent
      ctx.fillStyle = `rgba(0,245,255,${pulse * 0.15})`;
      ctx.fillRect(-this.w / 2 + 4, -this.h / 2 + 4, this.w - 8, this.h - 8);

    } else if (this.type === 'pillar') {
      const pulse = Math.sin(this.neonT * 1.5) * 0.4 + 0.6;
      ctx.fillStyle = 'rgba(8,12,30,0.95)';
      ctx.beginPath(); ctx.arc(0, 0, this.w / 2, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 14; ctx.shadowColor = `rgba(255,0,170,${pulse})`;
      ctx.strokeStyle = `rgba(255,0,170,${pulse})`;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, this.w / 2, 0, Math.PI * 2); ctx.stroke();

    } else if (this.type === 'cone') {
      ctx.fillStyle = '#ff6600';
      ctx.beginPath(); ctx.moveTo(0, -this.h / 2); ctx.lineTo(this.w / 2, this.h / 2); ctx.lineTo(-this.w / 2, this.h / 2); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1;
      ctx.stroke();

    } else if (this.type === 'car') {
      // Parked NPC car
      const colors = ['#ff2244', '#4488ff', '#ffcc00', '#44ff88'];
      const ci = Math.abs(Math.floor(this.x / 50) % colors.length);
      drawCar(ctx, 0, 0, this.w, this.h, 0, colors[ci], false);
    }

    ctx.restore();
  }
}

/* ════════════════════════════════════════════════════════
   LEVEL DEFINITIONS
════════════════════════════════════════════════════════ */
const LEVELS = [
  /* ── Level 1 — Intro parking lot ── */
  {
    name: 'DOWNTOWN LOT',
    timeLimit: 60,
    parkTarget: 1,
    bgColor: '#07090f',
    startX: 0, startY: 150, startAngle: 0,
    spotX: 0, spotY: -80, spotW: 55, spotH: 80, spotAngle: 0,
    obstacles: [
      { x: -200, y: -200, w: 20, h: 400, a: 0, t: 'wall' },
      { x:  200, y: -200, w: 20, h: 400, a: 0, t: 'wall' },
      { x: 0,    y: -260, w: 420, h: 20, a: 0, t: 'wall' },
      { x: 0,    y:  240, w: 420, h: 20, a: 0, t: 'wall' },
      { x: -80, y: -80, w: 55, h: 80, a: 0, t: 'car' },
      { x:  80, y: -80, w: 55, h: 80, a: 0, t: 'car' },
    ],
    groundLines: true,
  },

  /* ── Level 2 — Tight alley ── */
  {
    name: 'NEON ALLEY',
    timeLimit: 50,
    parkTarget: 1,
    bgColor: '#06080e',
    startX: 0, startY: 200, startAngle: 0,
    spotX: 0, spotY: -180, spotW: 55, spotH: 80, spotAngle: 0,
    obstacles: [
      { x: -150, y: 0, w: 20, h: 800, a: 0, t: 'wall' },
      { x:  150, y: 0, w: 20, h: 800, a: 0, t: 'wall' },
      { x: -80, y: -100, w: 55, h: 80, a: 0.1, t: 'car' },
      { x:  80, y:  50,  w: 55, h: 80, a:-0.1, t: 'car' },
      { x: -80, y:  80,  w: 55, h: 80, a: 0,   t: 'car' },
      { x:  80, y: -150, w: 55, h: 80, a: 0,   t: 'car' },
      { x: -40, y: 130, w: 15, h: 15, a: 0, t: 'cone' },
      { x:  40, y: 130, w: 15, h: 15, a: 0, t: 'cone' },
    ],
    groundLines: true,
  },

  /* ── Level 3 — Parking garage ── */
  {
    name: 'CYBER GARAGE',
    timeLimit: 45,
    parkTarget: 1,
    bgColor: '#050710',
    startX: -250, startY: 200, startAngle: -Math.PI / 2,
    spotX: 220, spotY: -140, spotW: 55, spotH: 80, spotAngle: Math.PI / 2,
    obstacles: [
      // outer walls
      { x: 0, y: -280, w: 700, h: 20, a: 0, t: 'wall' },
      { x: 0, y:  280, w: 700, h: 20, a: 0, t: 'wall' },
      { x:-340,y:   0, w: 20,  h: 580,a: 0, t: 'wall' },
      { x: 340,y:   0, w: 20,  h: 580,a: 0, t: 'wall' },
      // dividers
      { x:-100, y:-100, w: 20, h: 280, a: 0, t: 'wall' },
      { x: 100, y:  80, w: 20, h: 280, a: 0, t: 'wall' },
      // NPC cars
      { x:-220, y:-140, w: 55, h: 80, a: Math.PI/2, t: 'car' },
      { x:-220, y:-60,  w: 55, h: 80, a: Math.PI/2, t: 'car' },
      { x:-220, y: 20,  w: 55, h: 80, a: Math.PI/2, t: 'car' },
      { x: 220, y: -60, w: 55, h: 80, a: Math.PI/2, t: 'car' },
      { x: 220, y:  20, w: 55, h: 80, a: Math.PI/2, t: 'car' },
      // pillars
      { x: 0, y: -140, w: 24, h: 24, a: 0, t: 'pillar' },
      { x: 0, y:  60,  w: 24, h: 24, a: 0, t: 'pillar' },
    ],
    groundLines: false,
  },

  /* ── Level 4 — Challenge layout ── */
  {
    name: 'PRECISION ZONE',
    timeLimit: 35,
    parkTarget: 1,
    bgColor: '#08060f',
    startX: 0, startY: 280, startAngle: 0,
    spotX: 0, spotY: -200, spotW: 50, spotH: 72, spotAngle: 0,
    obstacles: [
      { x: -250, y: 0, w: 20, h: 700, a: 0, t: 'wall' },
      { x:  250, y: 0, w: 20, h: 700, a: 0, t: 'wall' },
      { x: 0, y:-330, w: 520, h: 20, a: 0, t: 'wall' },
      { x: 0, y: 330, w: 520, h: 20, a: 0, t: 'wall' },
      { x:-110, y:-200, w: 55, h: 80, a: 0, t: 'car' },
      { x: 110, y:-200, w: 55, h: 80, a: 0, t: 'car' },
      { x:-110, y:-120, w: 55, h: 80, a: 0, t: 'car' },
      { x: 110, y:-120, w: 55, h: 80, a: 0, t: 'car' },
      { x:-110, y:  80, w: 55, h: 80, a: 0, t: 'car' },
      { x: 110, y:  80, w: 55, h: 80, a: 0, t: 'car' },
      { x: -40, y: 160, w: 15, h: 15, a: 0, t: 'cone' },
      { x:  40, y: 160, w: 15, h: 15, a: 0, t: 'cone' },
      { x:  0,  y: 160, w: 15, h: 15, a: 0, t: 'cone' },
    ],
    groundLines: true,
  },
];

/* ════════════════════════════════════════════════════════
   DRAW CAR  (reusable renderer)
════════════════════════════════════════════════════════ */
function drawCar(ctx, x, y, w, h, angle, color, isPlayer, speed = 0, headlights = true) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  const hw = w / 2, hh = h / 2;

  // ── Shadow ──
  if (isPlayer) {
    ctx.shadowBlur = 20;
    ctx.shadowColor = color;
  }

  // ── Body ──
  ctx.fillStyle = isPlayer ? color : color;
  ctx.beginPath();
  ctx.roundRect(-hw, -hh, w, h, [3, 3, 5, 5]);
  ctx.fill();

  // ── Roof ──
  ctx.fillStyle = isPlayer ? 'rgba(0,0,0,0.5)' : 'rgba(0,0,0,0.35)';
  const roofW = w * 0.7, roofH = h * 0.45;
  ctx.beginPath();
  ctx.roundRect(-roofW / 2, -roofH / 2, roofW, roofH, 3);
  ctx.fill();

  // ── Windshield ──
  ctx.fillStyle = 'rgba(150,220,255,0.35)';
  ctx.beginPath();
  ctx.roundRect(-roofW / 2 + 2, -hh + 4, roofW - 4, roofH * 0.4, 2);
  ctx.fill();

  // ── Wheels ──
  const wheelPositions = [
    [-hw + 2, -hh + 8], [hw - 2, -hh + 8],
    [-hw + 2,  hh - 8], [hw - 2,  hh - 8],
  ];
  ctx.fillStyle = '#111';
  for (const [wx, wy] of wheelPositions) {
    ctx.fillRect(wx - 4, wy - 6, 4, 12);
  }

  // ── Headlights (front = negative y) ──
  if (headlights) {
    if (isPlayer) {
      ctx.shadowBlur = 25; ctx.shadowColor = '#ffffff';
    }
    ctx.fillStyle = isPlayer ? 'rgba(255,255,200,0.95)' : 'rgba(255,255,200,0.6)';
    ctx.fillRect(-hw + 4, -hh + 2, 8, 5);
    ctx.fillRect( hw - 12, -hh + 2, 8, 5);

    // Tail lights
    ctx.shadowColor = '#ff0000';
    ctx.fillStyle = 'rgba(255,0,0,0.8)';
    ctx.fillRect(-hw + 4, hh - 7, 8, 5);
    ctx.fillRect( hw - 12, hh - 7, 8, 5);
  }

  // ── Neon underglow (player only) ──
  if (isPlayer) {
    ctx.shadowBlur = 30; ctx.shadowColor = color;
    ctx.strokeStyle = color + '88';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-hw - 2, -hh - 2, w + 4, h + 4, 5);
    ctx.stroke();
  }

  ctx.restore();
}

/* ════════════════════════════════════════════════════════
   BACKGROUND RENDERER
════════════════════════════════════════════════════════ */
function drawBackground(ctx, camX, camY, levelData, weather) {
  const W = canvas.width, H = canvas.height;

  // Base ground
  ctx.fillStyle = levelData.bgColor || '#07090f';
  ctx.fillRect(0, 0, W, H);

  // ── Grid ──
  const gridSize = 80;
  const offX = ((-camX) % gridSize + gridSize) % gridSize;
  const offY = ((-camY) % gridSize + gridSize) % gridSize;

  ctx.strokeStyle = 'rgba(0,245,255,0.06)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = offX; x < W; x += gridSize) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
  for (let y = offY; y < H; y += gridSize) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
  ctx.stroke();

  // ── Asphalt patches ──
  const patchOffX = (-camX) % (gridSize * 5);
  const patchOffY = (-camY) % (gridSize * 5);
  ctx.fillStyle = 'rgba(0,0,0,0.15)';

  // Ground road markings
  if (levelData.groundLines) {
    ctx.save();
    ctx.translate(-camX + W / 2, -camY + H / 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 3;
    ctx.setLineDash([20, 20]);
    ctx.beginPath();
    for (let lx = -500; lx <= 500; lx += 80) {
      ctx.moveTo(lx, -500); ctx.lineTo(lx, 500);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // ── Weather: rain overlay ──
  if (weather === 'rain') {
    ctx.fillStyle = 'rgba(100,180,255,0.04)';
    ctx.fillRect(0, 0, W, H);
  }

  // ── Night: darker vignette ──
  if (weather === 'night') {
    const vg = ctx.createRadialGradient(W/2, H/2, H*0.2, W/2, H/2, H*0.8);
    vg.addColorStop(0, 'transparent');
    vg.addColorStop(1, 'rgba(0,0,5,0.65)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
  }

  // ── Flashing lights ──
  if (weather === 'flash' && Math.random() > 0.96) {
    ctx.fillStyle = `rgba(255,200,0,${Math.random() * 0.12})`;
    ctx.fillRect(0, 0, W, H);
  }
}

/* ════════════════════════════════════════════════════════
   GAME STATE
════════════════════════════════════════════════════════ */
const G = {
  mode:        'normal',    // 'normal' | 'challenge'
  running:     false,
  paused:      false,
  level:       0,
  score:       0,
  timeLeft:    60,
  parkCount:   0,
  weather:     'clear',     // 'clear'|'rain'|'night'|'flash'
  weatherTimer:0,
  speedMulti:  1,
  state: { speedMulti: 1 },

  // Camera
  camMode:     'top',       // 'top' | 'follow'
  camX:        0, camY: 0,
  camTargetX:  0, camTargetY: 0,
  camZoom:     1,

  car:         null,
  spot:        null,
  obstacles:   [],
  particles:   null,

  keys: {
    forward: false, back: false, left: false, right: false, handbrake: false,
  },

  slowmo:      false,
  slowmoT:     0,

  animFrame:   null,
  timerInterval: null,
};

/* ════════════════════════════════════════════════════════
   INPUT
════════════════════════════════════════════════════════ */
const KEY_MAP = {
  'ArrowUp':'forward','KeyW':'forward',
  'ArrowDown':'back','KeyS':'back',
  'ArrowLeft':'left','KeyA':'left',
  'ArrowRight':'right','KeyD':'right',
  'Space':'handbrake',
};

document.addEventListener('keydown', e => {
  if (KEY_MAP[e.code]) { G.keys[KEY_MAP[e.code]] = true; e.preventDefault(); }
  if (e.code === 'KeyC' && G.running) toggleCamera();
  if (e.code === 'KeyR' && G.running) resetCarPosition();
  if (e.code === 'KeyM') { const m = Audio.toggleMute(); showNotif(m ? '🔇 MUTED' : '🔊 SOUND ON'); }
  if (e.code === 'Escape' && G.running) G.paused ? resumeGame() : pauseGame();
});
document.addEventListener('keyup', e => {
  if (KEY_MAP[e.code]) G.keys[KEY_MAP[e.code]] = false;
});

/* ════════════════════════════════════════════════════════
   GAME INIT & FLOW
════════════════════════════════════════════════════════ */
function startGame(mode) {
  G.mode     = mode;
  G.level    = 0;
  G.score    = 0;
  G.parkCount= 0;
  G.running  = false;
  G.paused   = false;
  G.particles= new ParticleSystem();
  G.state.speedMulti = 1;

  Audio.init();
  showScreen('gameScreen');
  loadLevel(0);
}

function loadLevel(lvlIndex) {
  if (lvlIndex >= LEVELS.length) {
    // Loop levels with increased difficulty
    lvlIndex = lvlIndex % LEVELS.length;
    G.state.speedMulti = 1 + (G.level / LEVELS.length) * 0.3;
  }
  G.level = lvlIndex;
  const lvl = LEVELS[lvlIndex % LEVELS.length];

  // Spawn car
  G.car = new Car(lvl.startX, lvl.startY);
  G.car.angle = lvl.startAngle || 0;

  // Spawn parking spot
  G.spot = new ParkingSpot(lvl.spotX, lvl.spotY, lvl.spotW, lvl.spotH, lvl.spotAngle || 0);

  // Obstacles
  G.obstacles = (lvl.obstacles || []).map(o => new Obstacle(o.x, o.y, o.w, o.h, o.a || 0, o.t || 'wall'));

  // Timer
  G.timeLeft = G.mode === 'challenge' ? Math.max(20, lvl.timeLimit - G.level * 5) : lvl.timeLimit;

  // Weather
  setWeather('clear');
  scheduleWeatherEvent();

  // Camera
  G.camX = lvl.startX; G.camY = lvl.startY;

  // Reset particles
  if (!G.particles) G.particles = new ParticleSystem();

  // HUD
  updateHUD();
  document.getElementById('missionBanner').textContent =
    `LEVEL ${G.level + 1} — ${lvl.name}`;
  document.getElementById('levelVal').textContent = G.level + 1;

  // Start loop
  G.running = true;
  G.paused  = false;
  if (G.animFrame) cancelAnimationFrame(G.animFrame);
  if (G.timerInterval) clearInterval(G.timerInterval);
  G.timerInterval = setInterval(tickTimer, 1000);
  gameLoop();
}

function tickTimer() {
  if (!G.running || G.paused || G.slowmo) return;
  G.timeLeft--;
  updateHUD();
  if (G.timeLeft <= 10) Audio.playBeep(440, 0.08);
  if (G.timeLeft <= 0) triggerGameOver();
}

/* ════════════════════════════════════════════════════════
   GAME LOOP
════════════════════════════════════════════════════════ */
let lastTime = 0;
function gameLoop(ts = 0) {
  if (!G.running || G.paused) return;

  const dt = Math.min((ts - lastTime) / 16.67, 3); // delta time (1 = 60fps)
  lastTime = ts;

  const slowFactor = G.slowmo ? 0.25 : 1;

  // ── Update Car ──
  G.car.update(G.keys, dt * slowFactor);

  // ── Collision: obstacles ──
  for (const obs of G.obstacles) {
    if (obs.type === 'pillar') {
      const d = dist(G.car.x, G.car.y, obs.x, obs.y);
      if (d < obs.w / 2 + 20) {
        handleCollision(obs.x, obs.y);
      }
    } else {
      if (obs.collidesWith(G.car)) {
        handleCollision(obs.x, obs.y);
      }
    }
    obs.update();
  }

  // ── Boundary (soft) ──
  const BOUND = 400;
  if (Math.abs(G.car.x) > BOUND || Math.abs(G.car.y) > BOUND) {
    G.car.speed *= 0.85;
    G.car.x = clamp(G.car.x, -BOUND, BOUND);
    G.car.y = clamp(G.car.y, -BOUND, BOUND);
  }

  // ── Parking Check ──
  G.spot.update();
  if (!G.spot.parked) {
    const parkScore = G.spot.checkParking(G.car);
    if (parkScore > 0.72 && Math.abs(G.car.speed) < 0.5) {
      handleParked(parkScore);
    }
  }

  // ── Particles ──
  // Drift smoke
  if (G.car.handbrake && Math.abs(G.car.speed) > 1.5) {
    const rearX = G.car.x - Math.sin(G.car.angle) * 25;
    const rearY = G.car.y + Math.cos(G.car.angle) * 25;
    G.particles.emitSmoke(rearX, rearY, G.car.angle);
  }
  // Rain
  if (G.weather === 'rain') G.particles.emitRain(canvas.width, canvas.height);
  G.particles.update();

  // ── Camera ──
  updateCamera(dt);

  // ── Audio ──
  Audio.updateEngine(G.car.speed, G.car.handbrake);

  // ── Slowmo timer ──
  if (G.slowmo) {
    G.slowmoT -= dt;
    if (G.slowmoT <= 0) { G.slowmo = false; document.getElementById('perfectOverlay').classList.add('hidden'); }
  }

  // ── Draw ──
  render();

  // ── HUD speed ──
  document.getElementById('speedVal').textContent = Math.round(G.car.getSpeed());
  const gearEl = document.getElementById('gearIndicator');
  if (G.car.speed < -0.2) { gearEl.textContent = 'R'; gearEl.classList.add('reverse'); }
  else { gearEl.textContent = 'D'; gearEl.classList.remove('reverse'); }

  G.animFrame = requestAnimationFrame(gameLoop);
}

/* ════════════════════════════════════════════════════════
   RENDER
════════════════════════════════════════════════════════ */
function render() {
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  const lvlData = LEVELS[G.level % LEVELS.length];
  const camX = G.camX, camY = G.camY;

  // Background
  drawBackground(ctx, camX, camY, lvlData, G.weather);

  // Parking spot
  G.spot.draw(ctx, camX, camY);

  // Obstacles
  for (const obs of G.obstacles) obs.draw(ctx, camX, camY);

  // Particles (behind car)
  G.particles.draw(ctx);

  // Car
  ctx.save();
  ctx.translate(G.car.x - camX + W / 2, G.car.y - camY + H / 2);
  drawCar(ctx, 0, 0, G.car.width, G.car.height, G.car.angle, G.car.color, true, G.car.speed);
  ctx.restore();

  // Heading arrow (top-view mini compass)
  drawCompass();

  // Proximity indicator
  drawProximityMeter();
}

function drawCompass() {
  const cx = 60, cy = canvas.height - 60, r = 28;
  ctx.save();
  ctx.globalAlpha = 0.7;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fill();
  ctx.strokeStyle = 'rgba(0,245,255,0.3)'; ctx.lineWidth = 1; ctx.stroke();

  // Arrow pointing in car direction
  const ax = cx + Math.sin(G.car.angle) * (r - 6);
  const ay = cy - Math.cos(G.car.angle) * (r - 6);
  ctx.strokeStyle = '#00f5ff'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(ax, ay); ctx.stroke();
  ctx.fillStyle = '#00f5ff';
  ctx.beginPath(); ctx.arc(ax, ay, 3, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawProximityMeter() {
  if (!G.spot) return;
  const d = dist(G.car.x, G.car.y, G.spot.x, G.spot.y);
  const maxD = 400;
  const pct  = clamp(1 - d / maxD, 0, 1);

  const bx = canvas.width / 2 - 100, by = canvas.height - 18, bw = 200, bh = 6;
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.fillRect(bx - 2, by - 2, bw + 4, bh + 4);

  const col = pct > 0.7 ? '#39ff14' : pct > 0.4 ? '#ffe600' : '#00f5ff';
  ctx.shadowBlur = 8; ctx.shadowColor = col;
  ctx.fillStyle = col;
  ctx.fillRect(bx, by, bw * pct, bh);
  ctx.shadowBlur = 0;

  ctx.fillStyle = 'rgba(0,245,255,0.5)';
  ctx.font = '9px Share Tech Mono, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('PROXIMITY', canvas.width / 2, by - 4);
}

/* ════════════════════════════════════════════════════════
   CAMERA
════════════════════════════════════════════════════════ */
function updateCamera(dt) {
  if (G.camMode === 'follow') {
    // Follow cam: slightly behind the car
    const behindDist = 60;
    G.camTargetX = G.car.x - Math.sin(G.car.angle) * behindDist;
    G.camTargetY = G.car.y + Math.cos(G.car.angle) * behindDist;
  } else {
    // Top view: follow car directly
    G.camTargetX = G.car.x;
    G.camTargetY = G.car.y;
  }
  G.camX = lerp(G.camX, G.camTargetX, 0.08 * dt * 6);
  G.camY = lerp(G.camY, G.camTargetY, 0.08 * dt * 6);
}

function toggleCamera() {
  G.camMode = G.camMode === 'top' ? 'follow' : 'top';
  document.getElementById('camVal').textContent = G.camMode === 'top' ? 'TOP' : '3RD';
  showNotif(G.camMode === 'top' ? '📷 TOP VIEW' : '📷 FOLLOW CAM');
}

/* ════════════════════════════════════════════════════════
   EVENTS & REACTIONS
════════════════════════════════════════════════════════ */
let collisionCooldown = 0;
function handleCollision(ox, oy) {
  if (collisionCooldown > 0) return;
  collisionCooldown = 30;
  setTimeout(() => collisionCooldown = 0, 500);

  const impactSpeed = Math.abs(G.car.speed);
  if (impactSpeed < 0.5) return;

  G.car.triggerCrash();

  // Score penalty
  const penalty = Math.floor(impactSpeed * 15);
  G.score = Math.max(0, G.score - penalty);
  updateHUD();

  // Effects
  G.particles.emitSparks(G.car.x, G.car.y);
  Audio.playCrash(impactSpeed / 5);
  showNotif(`-${penalty} CRASH!`);
}

function handleParked(quality) {
  G.spot.parked = true;
  G.car.speed = 0;
  G.parkCount++;

  // Calculate points
  const timeBonus  = G.timeLeft * 5;
  const qualBonus  = Math.floor(quality * 500);
  const totalGain  = 100 + timeBonus + qualBonus;
  G.score += totalGain;
  updateHUD();

  const isPerfect = quality > 0.94;

  if (isPerfect) {
    // PERFECT PARK slow-mo
    G.slowmo   = true;
    G.slowmoT  = 120; // frames at 60fps
    document.getElementById('perfectOverlay').classList.remove('hidden');
    document.getElementById('perfectOverlay').querySelector('.perfect-bonus').textContent = `+${totalGain} BONUS`;
    Audio.playPerfect();
    showNotif('PERFECT!');
  } else {
    showNotif(`+${totalGain} PARKED!`);
    Audio.playBeep(660, 0.2);
  }

  // Advance level after 1.5s
  const delay = isPerfect ? 2800 : 1500;
  setTimeout(() => {
    if (G.running) loadLevel(G.level + 1);
  }, delay);
}

/* ── Weather System ── */
function setWeather(type) {
  G.weather = type;
  const el = document.getElementById('eventBanner');
  if (type === 'clear') {
    el.classList.add('hidden');
  } else {
    el.classList.remove('hidden');
    const labels = { rain: '🌧 RAIN EVENT', night: '🌙 NIGHT MODE', flash: '⚡ STROBE ZONE' };
    el.textContent = labels[type] || '';
    setTimeout(() => el.classList.add('hidden'), 3000);
  }
}

function scheduleWeatherEvent() {
  const delay = 8000 + Math.random() * 15000;
  G.weatherTimer = setTimeout(() => {
    if (!G.running) return;
    const events = ['rain', 'night', 'flash', 'clear'];
    const cur = G.weather;
    const next = events.filter(e => e !== cur)[Math.floor(Math.random() * 3)];
    setWeather(next);
    scheduleWeatherEvent(); // schedule next
  }, delay);
}

/* ════════════════════════════════════════════════════════
   UI HELPERS
════════════════════════════════════════════════════════ */
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
}

function updateHUD() {
  document.getElementById('scoreVal').textContent  = G.score;
  document.getElementById('timerVal').textContent  = G.timeLeft;
  document.getElementById('levelVal').textContent  = G.level + 1;

  const tv = document.getElementById('timerVal');
  if (G.timeLeft <= 10) tv.classList.add('urgent');
  else tv.classList.remove('urgent');
}

function showNotif(msg) {
  const el = document.getElementById('notifPop');
  el.textContent = msg;
  el.classList.remove('hidden');
  // Reset animation
  el.style.animation = 'none';
  el.offsetHeight; // reflow
  el.style.animation = '';
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.add('hidden'), 1600);
}

function resetCarPosition() {
  const lvl = LEVELS[G.level % LEVELS.length];
  G.car.reset(lvl.startX, lvl.startY, lvl.startAngle || 0);
  showNotif('🔄 RESET');
}

/* ════════════════════════════════════════════════════════
   PAUSE / RESUME / GAME OVER
════════════════════════════════════════════════════════ */
function pauseGame() {
  if (!G.running) return;
  G.paused = true;
  showScreen('pauseScreen');
}

function resumeGame() {
  G.paused = false;
  showScreen('gameScreen');
  lastTime = performance.now();
  G.animFrame = requestAnimationFrame(gameLoop);
}

function triggerGameOver() {
  G.running = false;
  clearInterval(G.timerInterval);
  clearTimeout(G.weatherTimer);
  cancelAnimationFrame(G.animFrame);

  // Fill game over screen
  document.getElementById('goScore').textContent   = G.score;
  document.getElementById('goLevel').textContent   = G.level + 1;
  document.getElementById('goParkings').textContent= G.parkCount;
  const best = getHighScore();
  document.getElementById('goBest').textContent    = best;

  showScreen('gameOverScreen');
  Audio.playBeep(220, 0.4);
}

function goToMenu() {
  G.running = false;
  clearInterval(G.timerInterval);
  clearTimeout(G.weatherTimer);
  cancelAnimationFrame(G.animFrame);
  showScreen('startScreen');
}

/* ════════════════════════════════════════════════════════
   LEADERBOARD (localStorage)
════════════════════════════════════════════════════════ */
function getLeaderboard() {
  try { return JSON.parse(localStorage.getItem('neonpark_lb') || '[]'); }
  catch { return []; }
}
function saveLeaderboard(lb) {
  localStorage.setItem('neonpark_lb', JSON.stringify(lb));
}
function getHighScore() {
  return getLeaderboard().reduce((mx, e) => Math.max(mx, e.score), 0);
}
function addScore(name, score) {
  const lb = getLeaderboard();
  lb.push({ name: name || 'ANON', score, date: new Date().toLocaleDateString() });
  lb.sort((a, b) => b.score - a.score);
  saveLeaderboard(lb.slice(0, 10));
}

function saveScoreAndReplay() {
  const name = document.getElementById('playerName').value.trim() || 'ANON';
  addScore(name, G.score);
  startGame(G.mode);
}

function showLeaderboard() {
  const lb = getLeaderboard();
  const el = document.getElementById('leaderboardList');
  if (!lb.length) {
    el.innerHTML = '<div style="color:rgba(0,245,255,0.4);text-align:center;padding:20px;font-size:13px;letter-spacing:2px">NO SCORES YET — PLAY FIRST!</div>';
  } else {
    el.innerHTML = lb.slice(0, 10).map((e, i) => `
      <div class="lb-item ${i === 0 ? 'rank1' : i === 1 ? 'rank2' : i === 2 ? 'rank3' : ''}">
        <span class="lb-rank">${['🥇','🥈','🥉'][i] || `#${i+1}`}</span>
        <span class="lb-name">${e.name.toUpperCase()}</span>
        <span class="lb-score">${e.score.toLocaleString()}</span>
      </div>
    `).join('');
  }
  showScreen('leaderboardScreen');
}

function hideLeaderboard() { showScreen('startScreen'); }
function showControls()    { showScreen('controlsScreen'); }
function hideControls()    { showScreen('startScreen'); }

/* ════════════════════════════════════════════════════════
   BOOT
════════════════════════════════════════════════════════ */
showScreen('startScreen');

/* Polyfill for roundRect (Safari older) */
if (!CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function(x, y, w, h, r) {
    if (typeof r === 'number') r = [r];
    const [tl = 0, tr = tl, br = tr, bl = br] = r;
    this.beginPath();
    this.moveTo(x + tl, y);
    this.lineTo(x + w - tr, y); this.arcTo(x+w, y, x+w, y+tr, tr);
    this.lineTo(x + w, y + h - br); this.arcTo(x+w, y+h, x+w-br, y+h, br);
    this.lineTo(x + bl, y + h); this.arcTo(x, y+h, x, y+h-bl, bl);
    this.lineTo(x, y + tl); this.arcTo(x, y, x+tl, y, tl);
    this.closePath();
    return this;
  };
}

console.log('%c NEON PARK — Game Loaded ', 'background:#050810;color:#00f5ff;font-size:14px;padding:4px 8px;border:1px solid #00f5ff;');
