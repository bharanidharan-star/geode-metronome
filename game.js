(() => {
  'use strict';

  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');

  // UI elements
  const hud = document.getElementById('hud');
  const scoreVal = document.getElementById('scoreVal');
  const waveVal = document.getElementById('waveVal');
  const comboBadge = document.getElementById('comboBadge');
  const comboVal = document.getElementById('comboVal');
  const livesDisplay = document.getElementById('livesDisplay');
  const soundBtn = document.getElementById('soundBtn');
  const pauseBtn = document.getElementById('pauseBtn');
  const startOverlay = document.getElementById('startOverlay');
  const pauseOverlay = document.getElementById('pauseOverlay');
  const gameOverOverlay = document.getElementById('gameOverOverlay');
  const startBtn = document.getElementById('startBtn');
  const multiNodeBtn = document.getElementById('multiNodeBtn');
  const resumeBtn = document.getElementById('resumeBtn');
  const restartPauseBtn = document.getElementById('restartPauseBtn');
  const retryBtn = document.getElementById('retryBtn');
  const finalScore = document.getElementById('finalScore');
  const bestScoreEl = document.getElementById('bestScore');
  const finalWave = document.getElementById('finalWave');
  const launchHint = document.getElementById('launchHint');

  // Responsive viewport
  let W = 1280;
  let H = 720;
  let DPR = 1;
  let wallThickness = 36;

  // Game state
  let mode = 'title'; // 'title' | 'playing' | 'paused' | 'gameover'
  let score = 0;
  let bestScore = Number(localStorage.getItem('geode_metronome_best') || 0);
  let wave = 1;
  let lives = 3;
  let combo = 0;
  let maxCombo = 0;
  let soundEnabled = true;

  // Timing & feel (fixed-timestep accumulator for stable physics)
  let lastTime = 0;
  let elapsed = 0;
  let accumulator = 0;
  const FIXED_DT = 1 / 120;
  const GRAVITY = 420;       // realistic gentle cave gravity (px/s^2)
  const AIR_DRAG = 0.015;    // subtle air friction
  const WALL_RESTITUTION = 0.96;
  const CRYSTAL_RESTITUTION = 0.98;
  const PLATFORM_FRICTION = 0.34;
  let hitStop = 0;
  let shakeMag = 0;
  let beatBpm = 104;
  let targetBpm = 112;
  let tempoShiftTimer = 14;
  let isSynced = false;
  let wasSynced = false;
  let syncAccuracy = 0;
  let beatPhase = 0; // 0..1
  let beatPulse = 0; // decaying flash 1..0
  let wallFlash = { left: 0, right: 0, top: 0 };

  // Secondary moving platforms driven by metronome frequency
  const movingPlatforms = [
    { x: 0, y: 0, baseX: 0, baseY: 0, w: 96, h: 12, rangeX: 90, phaseOffset: 0, glow: 0 },
    { x: 0, y: 0, baseX: 0, baseY: 0, w: 96, h: 12, rangeX: 90, phaseOffset: Math.PI, glow: 0 },
  ];

  // Advanced Multi-Node Stage: two competing supply output chutes
  let stageMode = 'intro'; // 'intro' | 'multinode'
  const chutes = [
    { side: 'left',  x: 0, y: 0, w: 42, level: 0.5, rate: 1, color: '#5ef2ff', pulse: 0, label: 'ALPHA' },
    { side: 'right', x: 0, y: 0, w: 42, level: 0.5, rate: 1, color: '#ff6ec7', pulse: 0, label: 'OMEGA' },
  ];
  let hazardShards = [];
  let flowBalanced = false;

  // Input
  const keys = { left: false, right: false, up: false, down: false };
  let pointerX = null;
  let draggingTrack = -1; // -1 = none, 0 = left, 1 = right
  let hoveredTrack = -1;
  let activeTrack = 0; // keyboard-focused pendulum track

  // Pendulum weights on quartz-facet tracks (t: 0 = top/fast, 1 = bottom/slow)
  const tracks = [
    { side: 'left',  x1: 0, y1: 0, x2: 0, y2: 0, t: 0.5, targetT: 0.5, vt: 0, theta: 0.14, omega: 0, glow: 0, color: '#5ef2ff', label: 'BPM' },
    { side: 'right', x1: 0, y1: 0, x2: 0, y2: 0, t: 0.5, targetT: 0.5, vt: 0, theta: -0.14, omega: 0, glow: 0, color: '#ff85d0', label: 'TUNE' },
  ];

  // Color palettes for crystal formations
  const CRYSTAL_THEMES = [
    { name: 'amethyst', fill: '#a962ff', light: '#e2beff', dark: '#4a1d88', glow: 'rgba(185, 117, 255, 0.65)', note: 293.66 },
    { name: 'cyan',     fill: '#39e5ff', light: '#c7fbff', dark: '#0b5c7a', glow: 'rgba(94, 242, 255, 0.65)',  note: 329.63 },
    { name: 'rose',     fill: '#ff5eb8', light: '#ffd1ec', dark: '#7c1a54', glow: 'rgba(255, 110, 199, 0.65)', note: 392.00 },
    { name: 'citrine',  fill: '#ffbe55', light: '#fff0bf', dark: '#8a500c', glow: 'rgba(255, 208, 110, 0.65)', note: 440.00 },
    { name: 'emerald',  fill: '#47f0a6', light: '#cbffe6', dark: '#0e6b47', glow: 'rgba(71, 240, 166, 0.65)',  note: 523.25 },
  ];

  // Entities
  const platform = {
    x: 0,
    y: 0,
    baseY: 0,
    w: 150,
    h: 18,
    vx: 0,
    targetX: 0,
    squash: 0,
    glow: 0,
    tilt: 0,
    pattern: 'PULSE',
  };

  const orb = {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    r: 10,
    stuck: true,
    speed: 480,
    resonance: 0,
    trail: [],
    spin: 0,
  };

  let crystals = [];
  let wallCrystals = [];
  let bgSpires = [];
  let motes = [];
  let particles = [];
  let shards = [];
  let shockwaves = [];
  let popups = [];

  // Web Audio synthesizer for crystalline chimes
  let audioCtx = null;
  function ensureAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  }

  function playChime(freq, gainLevel = 0.08, duration = 0.35, type = 'sine') {
    if (!soundEnabled || !audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const osc2 = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc2.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    osc2.frequency.setValueAtTime(freq * 2, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainLevel, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    const g2 = audioCtx.createGain();
    g2.gain.setValueAtTime(gainLevel * 0.25, now);

    osc.connect(gain);
    osc2.connect(g2);
    g2.connect(gain);
    gain.connect(audioCtx.destination);

    osc.start(now);
    osc2.start(now);
    osc.stop(now + duration + 0.02);
    osc2.stop(now + duration + 0.02);
  }

  // Deterministic pseudo-random helper for consistent cavern scenery
  function mulberry32(a) {
    return function () {
      let t = (a += 0x6d2b79f5);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.floor(W * DPR);
    canvas.height = Math.floor(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

    wallThickness = Math.max(22, Math.min(44, Math.min(W, H) * 0.048));
    platform.w = Math.max(110, Math.min(185, W * 0.16));
    platform.h = Math.max(15, Math.min(20, H * 0.024));
    platform.baseY = H - Math.max(46, H * 0.085);
    platform.y = platform.baseY;
    if (platform.x === 0) {
      platform.x = W / 2;
      platform.targetX = W / 2;
    } else {
      platform.x = clamp(platform.x, wallThickness + platform.w / 2, W - wallThickness - platform.w / 2);
    }

    orb.r = Math.max(8, Math.min(12, Math.min(W, H) * 0.015));
    orb.speed = clamp(Math.min(W, H) * 0.72, 420, 620) + (wave - 1) * 28;

    // Position left & right quartz-facet pendulum tracks cleanly along inner walls
    const trackMarginX = wallThickness + Math.max(24, W * 0.025);
    const trackTopY = wallThickness + Math.max(84, H * 0.16);
    const trackBotY = Math.min(platform.y - 54, H * 0.78);
    const slant = Math.min(16, W * 0.015);
    tracks[0].x1 = trackMarginX + slant * 0.3;
    tracks[0].y1 = trackTopY;
    tracks[0].x2 = trackMarginX - slant * 0.3;
    tracks[0].y2 = trackBotY;
    tracks[1].x1 = W - trackMarginX - slant * 0.3;
    tracks[1].y1 = trackTopY;
    tracks[1].x2 = W - trackMarginX + slant * 0.3;
    tracks[1].y2 = trackBotY;

    // Position secondary metronome-driven moving platforms
    const mpY = Math.min(platform.baseY - 125, H * 0.62);
    const mpW = Math.max(76, Math.min(118, W * 0.1));
    const mpRange = Math.max(45, Math.min(115, W * 0.1));
    movingPlatforms[0].baseX = W * 0.3;
    movingPlatforms[0].baseY = mpY;
    movingPlatforms[0].w = mpW;
    movingPlatforms[0].rangeX = mpRange;
    movingPlatforms[1].baseX = W * 0.7;
    movingPlatforms[1].baseY = mpY;
    movingPlatforms[1].w = mpW;
    movingPlatforms[1].rangeX = mpRange;

    // Position competing supply output chutes
    chutes[0].x = W * 0.24;
    chutes[0].y = wallThickness;
    chutes[1].x = W * 0.76;
    chutes[1].y = wallThickness;

    buildCavernScenery();
    if (orb.stuck) {
      orb.x = platform.x;
      orb.y = platform.y - platform.h / 2 - orb.r - 3;
    }
  }

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function buildCavernScenery() {
    const rand = mulberry32(20261229);
    wallCrystals = [];
    bgSpires = [];

    // Background parallax rock spires (top & bottom)
    const spireCount = Math.max(10, Math.floor(W / 95));
    for (let i = 0; i < spireCount; i++) {
      const x = (i / (spireCount - 1)) * W + (rand() - 0.5) * 40;
      bgSpires.push({
        x,
        top: true,
        w: 40 + rand() * 80,
        h: 70 + rand() * (H * 0.22),
        hue: rand() > 0.4 ? 265 : 205,
        alpha: 0.16 + rand() * 0.18,
      });
      bgSpires.push({
        x: x + (rand() - 0.5) * 50,
        top: false,
        w: 48 + rand() * 90,
        h: 65 + rand() * (H * 0.2),
        hue: rand() > 0.5 ? 275 : 220,
        alpha: 0.14 + rand() * 0.18,
      });
    }

    // Left & right glowing quartz wall clusters
    const sideSteps = Math.max(8, Math.floor(H / 62));
    for (let i = 0; i < sideSteps; i++) {
      const y = (i / sideSteps) * H + rand() * 24;
      const tL = CRYSTAL_THEMES[Math.floor(rand() * 3)];
      const tR = CRYSTAL_THEMES[Math.floor(rand() * 3)];
      wallCrystals.push({
        side: 'left',
        x: wallThickness * 0.35,
        y,
        len: wallThickness * (0.75 + rand() * 0.9),
        thick: 14 + rand() * 20,
        angle: (rand() - 0.5) * 0.55,
        theme: tL,
        phase: rand() * Math.PI * 2,
      });
      wallCrystals.push({
        side: 'right',
        x: W - wallThickness * 0.35,
        y,
        len: wallThickness * (0.75 + rand() * 0.9),
        thick: 14 + rand() * 20,
        angle: Math.PI + (rand() - 0.5) * 0.55,
        theme: tR,
        phase: rand() * Math.PI * 2,
      });
    }

    // Top quartz arch crystals
    const topSteps = Math.max(12, Math.floor(W / 68));
    for (let i = 0; i < topSteps; i++) {
      const x = wallThickness + (i / (topSteps - 1)) * (W - wallThickness * 2);
      const t = CRYSTAL_THEMES[Math.floor(rand() * CRYSTAL_THEMES.length)];
      wallCrystals.push({
        side: 'top',
        x,
        y: wallThickness * 0.3,
        len: wallThickness * (0.8 + rand() * 1.1),
        thick: 14 + rand() * 18,
        angle: Math.PI / 2 + (rand() - 0.5) * 0.48,
        theme: t,
        phase: rand() * Math.PI * 2,
      });
    }

    // Ambient floating dust motes
    if (motes.length === 0) {
      for (let i = 0; i < 42; i++) {
        motes.push({
          x: Math.random() * W,
          y: Math.random() * H,
          vx: (Math.random() - 0.5) * 14,
          vy: -8 - Math.random() * 16,
          r: 1 + Math.random() * 2.4,
          alpha: 0.25 + Math.random() * 0.55,
          phase: Math.random() * Math.PI * 2,
          color: Math.random() > 0.45 ? '#79f3ff' : '#d29bff',
        });
      }
    }
  }

  function spawnWave(waveNum) {
    crystals = [];
    const innerW = W - wallThickness * 2 - 60;

    // Wave 1: Single-screen introductory puzzle with resonant crystal shards
    if (waveNum === 1) {
      targetBpm = 112;
      tempoShiftTimer = 18;
      const arcCount = 7;
      const centerX = W / 2;
      const baseY = wallThickness + Math.max(96, H * 0.16);
      const radiusX = Math.min(innerW * 0.36, 260);
      const radiusY = Math.min(H * 0.14, 96);
      for (let i = 0; i < arcCount; i++) {
        const a = Math.PI * 0.15 + (i / (arcCount - 1)) * Math.PI * 0.7;
        crystals.push({
          x: centerX - Math.cos(a) * radiusX,
          y: baseY + Math.sin(a) * radiusY,
          w: 58,
          h: 34,
          hp: 1,
          maxHp: 1,
          theme: CRYSTAL_THEMES[i % CRYSTAL_THEMES.length],
          hitFlash: 0,
          scale: 0.01,
          phase: i * 0.55,
        });
      }
      orb.speed = clamp(Math.min(W, H) * 0.7, 410, 580);
      return;
    }

    const cols = clamp(Math.floor(innerW / 86), 5, 10);
    const rows = clamp(3 + Math.floor((waveNum - 1) / 2), 3, 5);
    const cellW = Math.min(92, innerW / cols);
    const cellH = Math.min(46, (H * 0.34) / rows);
    const startX = W / 2 - (cols * cellW) / 2 + cellW / 2;
    const startY = wallThickness + Math.max(66, H * 0.11);

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        // Carve a graceful geode diamond/arch pattern
        if (waveNum % 2 === 0 && (r + c) % 4 === 0 && r > 0) continue;
        if (waveNum % 3 === 0 && Math.abs(c - (cols - 1) / 2) < 0.8 && r === rows - 1) continue;

        const themeIdx = (r + c + waveNum) % CRYSTAL_THEMES.length;
        const hp = r === 0 && waveNum >= 2 ? 2 : 1;
        crystals.push({
          x: startX + c * cellW,
          y: startY + r * cellH,
          w: cellW * 0.8,
          h: cellH * 0.72,
          hp,
          maxHp: hp,
          theme: CRYSTAL_THEMES[themeIdx],
          hitFlash: 0,
          scale: 0.01,
          phase: (r * 0.7 + c * 0.45),
        });
      }
    }
    orb.speed = clamp(Math.min(W, H) * 0.72, 420, 620) + (waveNum - 1) * 26;
    beatBpm = Math.min(132, 104 + (waveNum - 1) * 4);
  }

  function resetOrbOnPlatform() {
    orb.stuck = true;
    orb.vx = 0;
    orb.vy = 0;
    orb.x = platform.x;
    orb.y = platform.y - platform.h / 2 - orb.r - 3;
    orb.trail = [];
    orb.resonance = 0;
    if (mode === 'playing') launchHint.classList.remove('hidden');
  }

  function launchOrb() {
    if (!orb.stuck || mode !== 'playing') return;
    ensureAudio();
    orb.stuck = false;
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 0.55;
    orb.vx = Math.cos(angle) * orb.speed;
    orb.vy = Math.sin(angle) * orb.speed;
    platform.squash = 0.28;
    launchHint.classList.add('hidden');
    playChime(392, 0.08, 0.3, 'triangle');
    spawnBurst(orb.x, orb.y, '#5ef2ff', 14, 180);
  }

  function startGame(selectedStage = 'intro') {
    ensureAudio();
    stageMode = selectedStage === 'multinode' ? 'multinode' : 'intro';
    score = 0;
    wave = stageMode === 'multinode' ? 2 : 1;
    lives = 3;
    combo = 0;
    maxCombo = 0;
    particles = [];
    shards = [];
    shockwaves = [];
    popups = [];
    hazardShards = [];
    chutes[0].level = 0.5;
    chutes[1].level = 0.5;
    flowBalanced = false;
    spawnWave(wave);
    platform.x = W / 2;
    platform.targetX = W / 2;
    mode = 'playing';
    resetOrbOnPlatform();
    updateHUD();
    startOverlay.classList.add('hidden');
    pauseOverlay.classList.add('hidden');
    gameOverOverlay.classList.add('hidden');
    hud.classList.remove('hidden');
  }

  function togglePause() {
    if (mode === 'playing') {
      mode = 'paused';
      pauseOverlay.classList.remove('hidden');
      launchHint.classList.add('hidden');
    } else if (mode === 'paused') {
      mode = 'playing';
      pauseOverlay.classList.add('hidden');
      if (orb.stuck) launchHint.classList.remove('hidden');
      lastTime = performance.now();
    }
  }

  function updateHUD() {
    scoreVal.textContent = score.toLocaleString();
    waveVal.textContent = wave;
    if (combo >= 2) {
      comboVal.textContent = `×${combo}`;
      comboBadge.classList.remove('hidden');
    } else {
      comboBadge.classList.add('hidden');
    }
    livesDisplay.innerHTML = '';
    for (let i = 0; i < 3; i++) {
      const gem = document.createElement('span');
      gem.className = 'life-gem' + (i >= lives ? ' lost' : '');
      livesDisplay.appendChild(gem);
    }
  }

  function spawnBurst(x, y, color, count = 12, speed = 220) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.35 + Math.random() * 0.85);
      particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        r: 2 + Math.random() * 3.5,
        life: 0.45 + Math.random() * 0.35,
        maxLife: 0.8,
        color,
      });
    }
  }

  function spawnShards(x, y, theme, count = 8) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 90 + Math.random() * 230;
      shards.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 70,
        size: 6 + Math.random() * 9,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 12,
        life: 0.75 + Math.random() * 0.45,
        maxLife: 1.2,
        theme,
      });
    }
  }

  function spawnPopup(x, y, text, color = '#ffd479') {
    popups.push({ x, y, text, color, life: 0.85, maxLife: 0.85 });
  }

  function spawnShockwave(x, y, color, maxR = 64) {
    shockwaves.push({ x, y, r: 8, maxR, color, life: 0.38, maxLife: 0.38 });
  }

  function updateTrackPhysics(dt) {
    // Keyboard sliding for focused pendulum weight
    if (mode === 'playing' && (keys.up || keys.down)) {
      const tr = tracks[activeTrack];
      const slideSpeed = 0.78;
      if (keys.up) tr.targetT = clamp(tr.targetT - slideSpeed * dt, 0, 1);
      if (keys.down) tr.targetT = clamp(tr.targetT + slideSpeed * dt, 0, 1);
      tr.glow = 1;
    }

    for (let i = 0; i < tracks.length; i++) {
      const tr = tracks[i];
      // Spring-damper movement along quartz-facet track for momentum & friction
      const stiffness = 140;
      const damping = 18;
      const force = (tr.targetT - tr.t) * stiffness - tr.vt * damping;
      tr.vt += force * dt;
      tr.t = clamp(tr.t + tr.vt * dt, 0, 1);
      if (tr.t === 0 || tr.t === 1) tr.vt *= -0.25;

      // True damped pendulum physics: alpha = -(g/L)*sin(theta) - b*omega
      const L = 0.25 + tr.t * 0.95; // shorter higher up = faster swing
      const gPend = 9.81;
      const pendDamp = draggingTrack === i ? 4.5 : 0.12;
      const beatDrive = Math.sin(beatPhase * Math.PI * 2) * (draggingTrack === i ? 0.05 : 0.28);
      const alpha = -(gPend / L) * Math.sin(tr.theta) - pendDamp * tr.omega + beatDrive;
      tr.omega += alpha * dt;
      tr.theta = clamp(tr.theta + tr.omega * dt, -0.55, 0.55);

      tr.glow = Math.max(0, tr.glow - dt * 2.5);
    }

    // Left track smoothly maps to metronome BPM (72..148)
    beatBpm = Math.round(148 - tracks[0].t * 76);

    // Right track selects interconnected platform movement pattern
    const tune = 1 - tracks[1].t; // 0 (bottom) .. 1 (top)
    if (tune < 0.34) platform.pattern = 'PULSE';
    else if (tune < 0.67) platform.pattern = 'SWAY';
    else platform.pattern = 'WAVE';

    // Drive platform vertical timing & subtle harmonic motion from connected nodes
    const omegaBeat = beatPhase * Math.PI * 2;
    const amp = 4 + tune * 10;
    if (platform.pattern === 'PULSE') {
      platform.y = platform.baseY - Math.abs(Math.sin(omegaBeat * 0.5)) * amp;
    } else if (platform.pattern === 'SWAY') {
      platform.y = platform.baseY + Math.sin(omegaBeat) * amp * 0.85;
    } else {
      platform.y = platform.baseY + Math.sin(omegaBeat * 2) * amp * 0.7;
    }

    // Shifting target tempo synchronization challenge
    if (mode === 'playing') {
      tempoShiftTimer -= dt;
      if (tempoShiftTimer <= 0) {
        tempoShiftTimer = Math.max(9, 15 - wave * 0.6);
        targetBpm = 80 + Math.floor(Math.random() * 60); // 80..139 BPM
        spawnPopup(W / 2, Math.min(platform.baseY - 165, H * 0.56), `NEW TEMPO: ${targetBpm} BPM`, '#5ef2ff');
      }
    }

    const diff = Math.abs(beatBpm - targetBpm);
    syncAccuracy = clamp(1 - diff / 34, 0, 1);
    isSynced = diff <= 6;
    if (isSynced && !wasSynced && mode === 'playing') {
      playChime(587.33, 0.08, 0.4, 'triangle');
      playChime(880, 0.06, 0.45, 'sine');
      spawnPopup(W / 2, Math.min(platform.baseY - 150, H * 0.58), 'CADENCE LOCKED!', '#47f0a6');
    }
    wasSynced = isSynced;

    // Move secondary platforms strictly by metronome frequency & phase
    for (const mp of movingPlatforms) {
      const mPhase = omegaBeat + mp.phaseOffset;
      mp.x = mp.baseX + Math.sin(mPhase) * mp.rangeX;
      mp.y = mp.baseY + Math.cos(mPhase * 2) * (isSynced ? 6 : 12);
      mp.glow = Math.max(0, mp.glow - dt * 3);
    }

    // Multi-Node Stage: competing supply output chutes & drifting hazard shards
    if (stageMode === 'multinode' && mode === 'playing') {
      const bias = clamp((tracks[0].t - tracks[1].t), -0.6, 0.6); // pendulum balance tilts throughput
      const freqFactor = beatBpm / 110;
      chutes[0].rate = clamp(1 - bias * 1.1, 0.3, 1.8) * freqFactor;
      chutes[1].rate = clamp(1 + bias * 1.1, 0.3, 1.8) * freqFactor;
      chutes[0].level = clamp(chutes[0].level + (chutes[0].rate - 1) * dt * 0.22, 0.08, 1);
      chutes[1].level = clamp(chutes[1].level + (chutes[1].rate - 1) * dt * 0.22, 0.08, 1);
      chutes[0].pulse = Math.max(0, chutes[0].pulse - dt * 2.8);
      chutes[1].pulse = Math.max(0, chutes[1].pulse - dt * 2.8);

      const imbalance = Math.abs(chutes[0].level - chutes[1].level);
      flowBalanced = imbalance < 0.16;
      if (flowBalanced) {
        score += Math.round(dt * 18);
      }

      // Maintain 3 active drifting resonant hazard shards
      while (hazardShards.length < 3) {
        const fromLeft = Math.random() > 0.5;
        hazardShards.push({
          x: fromLeft ? wallThickness + 30 : W - wallThickness - 30,
          y: wallThickness + 90 + Math.random() * (H * 0.34),
          vx: (fromLeft ? 1 : -1) * (58 + Math.random() * 48),
          vy: (Math.random() - 0.5) * 28,
          r: 13,
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 3.5,
        });
      }

      for (const h of hazardShards) {
        h.x += h.vx * dt;
        h.y += h.vy * dt;
        h.rot += h.vrot * dt;
        if (h.x < wallThickness + 24 || h.x > W - wallThickness - 24) h.vx *= -1;
        if (h.y < wallThickness + 60 || h.y > platform.baseY - 90) h.vy *= -1;

        if (!orb.stuck && Math.hypot(orb.x - h.x, orb.y - h.y) < orb.r + h.r) {
          orb.vy = -orb.vy;
          combo = 0;
          chutes[0].level = clamp(chutes[0].level - 0.12, 0.08, 1);
          chutes[1].level = clamp(chutes[1].level + 0.12, 0.08, 1);
          shakeMag = 6;
          playChime(174.61, 0.08, 0.25, 'sawtooth');
          spawnBurst(h.x, h.y, '#ff4d6d', 12, 180);
          spawnShockwave(h.x, h.y, '#ff4d6d', 46);
          spawnPopup(h.x, h.y - 16, 'DISRUPTED!', '#ff4d6d');
          updateHUD();
        }
      }
    }
  }

  function getTrackKnob(tr) {
    return {
      x: tr.x1 + (tr.x2 - tr.x1) * tr.t,
      y: tr.y1 + (tr.y2 - tr.y1) * tr.t,
    };
  }

  function projectToTrack(tr, px, py) {
    const dx = tr.x2 - tr.x1;
    const dy = tr.y2 - tr.y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return tr.t;
    return clamp(((px - tr.x1) * dx + (py - tr.y1) * dy) / lenSq, 0, 1);
  }

  function hitTestTrack(px, py) {
    const hitRadius = 26;
    for (let i = 0; i < tracks.length; i++) {
      const knob = getTrackKnob(tracks[i]);
      const d = Math.hypot(px - knob.x, py - knob.y);
      if (d <= hitRadius) return i;
    }
    return -1;
  }

  // Update simulation
  function update(dt) {
    elapsed += dt;
    updateTrackPhysics(dt);

    // Gentle metronome beat
    beatPhase += (beatBpm / 60) * dt;
    if (beatPhase >= 1) {
      beatPhase -= 1;
      beatPulse = 1;
    } else {
      beatPulse = Math.max(0, beatPulse - dt * 2.4);
    }

    wallFlash.left = Math.max(0, wallFlash.left - dt * 3.2);
    wallFlash.right = Math.max(0, wallFlash.right - dt * 3.2);
    wallFlash.top = Math.max(0, wallFlash.top - dt * 3.2);
    shakeMag = Math.max(0, shakeMag - dt * 28);

    // Floating motes always animate
    for (const m of motes) {
      m.x += m.vx * dt + Math.sin(elapsed * 0.8 + m.phase) * 8 * dt;
      m.y += m.vy * dt;
      if (m.y < -10) {
        m.y = H + 10;
        m.x = Math.random() * W;
      }
      if (m.x < -10) m.x = W + 10;
      if (m.x > W + 10) m.x = -10;
    }

    if (mode !== 'playing') {
      // Animate background crystals gently on title screen
      for (const c of crystals) c.scale += (1 - c.scale) * Math.min(1, dt * 6);
      updateFX(dt);
      return;
    }

    if (hitStop > 0) {
      hitStop -= dt;
      updateFX(dt);
      return;
    }

    // Platform control
    const prevX = platform.x;
    const minX = wallThickness + platform.w / 2 + 6;
    const maxX = W - wallThickness - platform.w / 2 - 6;

    if (keys.left || keys.right) {
      pointerX = null;
      const moveSpeed = Math.max(540, W * 0.72);
      if (keys.left) platform.targetX = platform.x - moveSpeed * dt;
      if (keys.right) platform.targetX = platform.x + moveSpeed * dt;
    }
    if (pointerX !== null) {
      platform.targetX = pointerX;
    }
    platform.targetX = clamp(platform.targetX, minX, maxX);
    platform.x += (platform.targetX - platform.x) * Math.min(1, dt * 18);
    platform.vx = (platform.x - prevX) / Math.max(0.001, dt);
    platform.tilt += (clamp(platform.vx * 0.00022, -0.14, 0.14) - platform.tilt) * Math.min(1, dt * 14);
    platform.squash *= Math.pow(0.001, dt);
    platform.glow = Math.max(0, platform.glow - dt * 2.5);

    // Orb update
    if (orb.stuck) {
      orb.x = platform.x;
      orb.y = platform.y - platform.h / 2 - orb.r - 3;
    } else {
      // Gravity + subtle air drag + momentum integration
      orb.vy += GRAVITY * dt;
      const drag = Math.max(0, 1 - AIR_DRAG * dt);
      orb.vx *= drag;
      orb.vy *= drag;
      // Keep energy playful & bounded so orb never stalls
      const speedNow = Math.hypot(orb.vx, orb.vy);
      const minSpd = orb.speed * 0.78;
      const maxSpd = orb.speed * 1.38;
      if (speedNow > 0.001 && speedNow < minSpd) {
        const s = minSpd / speedNow;
        orb.vx *= s;
        orb.vy *= s;
      } else if (speedNow > maxSpd) {
        const s = maxSpd / speedNow;
        orb.vx *= s;
        orb.vy *= s;
      }

      orb.x += orb.vx * dt;
      orb.y += orb.vy * dt;
      orb.spin += (orb.vx * 0.012 + dt * 2.0) * dt * 10;
      orb.resonance = Math.max(0, orb.resonance - dt * 0.9);

      orb.trail.unshift({ x: orb.x, y: orb.y, r: orb.r, res: orb.resonance });
      if (orb.trail.length > 18) orb.trail.pop();

      // Left / Right / Top crystalline boundaries with restitution
      if (orb.x - orb.r < wallThickness) {
        orb.x = wallThickness + orb.r;
        orb.vx = Math.abs(orb.vx) * WALL_RESTITUTION;
        wallFlash.left = 1;
        playChime(246.94, 0.06, 0.22, 'sine');
        spawnBurst(wallThickness, orb.y, '#5ef2ff', 8, 150);
        spawnShockwave(wallThickness, orb.y, '#5ef2ff', 38);
      } else if (orb.x + orb.r > W - wallThickness) {
        orb.x = W - wallThickness - orb.r;
        orb.vx = -Math.abs(orb.vx) * WALL_RESTITUTION;
        wallFlash.right = 1;
        playChime(261.63, 0.06, 0.22, 'sine');
        spawnBurst(W - wallThickness, orb.y, '#b975ff', 8, 150);
        spawnShockwave(W - wallThickness, orb.y, '#b975ff', 38);
      }

      if (orb.y - orb.r < wallThickness) {
        orb.y = wallThickness + orb.r;
        orb.vy = Math.abs(orb.vy) * WALL_RESTITUTION;
        wallFlash.top = 1;
        playChime(329.63, 0.06, 0.22, 'sine');
        spawnBurst(orb.x, wallThickness, '#ff6ec7', 9, 150);
        spawnShockwave(orb.x, wallThickness, '#ff6ec7', 40);
      }

      // Moving metronome platform collisions
      for (const mp of movingPlatforms) {
        const mhw = mp.w / 2;
        const mhh = mp.h / 2;
        if (
          orb.x + orb.r >= mp.x - mhw &&
          orb.x - orb.r <= mp.x + mhw &&
          orb.y + orb.r >= mp.y - mhh &&
          orb.y - orb.r <= mp.y + mhh
        ) {
          orb.vy = orb.y < mp.y ? -Math.abs(orb.vy) : Math.abs(orb.vy);
          orb.y = orb.y < mp.y ? mp.y - mhh - orb.r : mp.y + mhh + orb.r;
          mp.glow = 1;
          const bonus = isSynced ? 75 : 25;
          score += bonus;
          playChime(isSynced ? 659.25 : 349.23, 0.06, 0.25, 'triangle');
          spawnBurst(orb.x, orb.y, isSynced ? '#47f0a6' : '#5ef2ff', 9, 160);
          spawnShockwave(orb.x, orb.y, isSynced ? '#47f0a6' : '#5ef2ff', 42);
          updateHUD();
        }
      }

      // Platform collision with momentum & friction transfer
      const halfW = platform.w / 2;
      const halfH = platform.h / 2;
      if (
        orb.vy > 0 &&
        orb.y + orb.r >= platform.y - halfH &&
        orb.y - orb.r <= platform.y + halfH &&
        orb.x + orb.r >= platform.x - halfW &&
        orb.x - orb.r <= platform.x + halfW
      ) {
        orb.y = platform.y - halfH - orb.r;
        const rel = clamp((orb.x - platform.x) / halfW, -1, 1);
        const angle = -Math.PI / 2 + rel * 1.05;
        const onBeat = beatPhase < 0.22 || beatPhase > 0.78;
        const speedBoost = onBeat ? 1.12 : 1.02;

        // Combine bounce direction with platform momentum/friction
        const targetVx = Math.cos(angle) * orb.speed * speedBoost + platform.vx * PLATFORM_FRICTION;
        const targetVy = Math.sin(angle) * orb.speed * speedBoost;
        orb.vx = clamp(targetVx, -orb.speed * 1.25, orb.speed * 1.25);
        orb.vy = Math.min(-orb.speed * 0.65, targetVy);
        platform.squash = 0.36;
        platform.glow = 1;

        if (onBeat) {
          orb.resonance = 1;
          combo += 1;
          maxCombo = Math.max(maxCombo, combo);
          spawnPopup(orb.x, platform.y - 26, 'RESONANT!', '#ffd479');
          spawnShockwave(orb.x, platform.y - halfH, '#ffd479', 68);
          playChime(523.25, 0.09, 0.38, 'triangle');
          score += 25 * Math.max(1, combo);
        } else {
          combo = 0;
          spawnShockwave(orb.x, platform.y - halfH, '#5ef2ff', 42);
          playChime(196, 0.07, 0.2, 'triangle');
        }
        spawnBurst(orb.x, platform.y - halfH, onBeat ? '#ffd479' : '#5ef2ff', onBeat ? 16 : 10, 190);
        updateHUD();
      }

      // Crystal formation collisions
      for (let i = crystals.length - 1; i >= 0; i--) {
        const c = crystals[i];
        c.hitFlash = Math.max(0, c.hitFlash - dt * 5);
        c.scale += (1 - c.scale) * Math.min(1, dt * 8);

        const closestX = clamp(orb.x, c.x - c.w / 2, c.x + c.w / 2);
        const closestY = clamp(orb.y, c.y - c.h / 2, c.y + c.h / 2);
        const dx = orb.x - closestX;
        const dy = orb.y - closestY;
        if (dx * dx + dy * dy <= orb.r * orb.r) {
          // Reflect along dominant axis
          if (Math.abs(dx) > Math.abs(dy)) {
            orb.vx = -orb.vx;
          } else {
            orb.vy = -orb.vy;
          }

          c.hp -= 1;
          c.hitFlash = 1;
          playChime(c.theme.note * (1 + Math.min(combo, 8) * 0.03), 0.085, 0.42, 'sine');

          if (c.hp <= 0) {
            const mult = Math.max(1, combo + 1);
            const pts = 100 * mult;
            score += pts;
            combo += 1;
            maxCombo = Math.max(maxCombo, combo);
            spawnShards(c.x, c.y, c.theme, 9);
            spawnBurst(c.x, c.y, c.theme.light, 14, 240);
            spawnShockwave(c.x, c.y, c.theme.fill, 60);
            spawnPopup(c.x, c.y, `+${pts}`, c.theme.light);
            crystals.splice(i, 1);
            hitStop = 0.022;
            shakeMag = Math.min(9, shakeMag + 4.5);
          } else {
            score += 40;
            spawnBurst(c.x, c.y, c.theme.light, 8, 160);
            spawnShockwave(c.x, c.y, c.theme.fill, 40);
            shakeMag = Math.min(6, shakeMag + 2);
          }
          updateHUD();
          break;
        }
      }

      // Check wave clear
      if (crystals.length === 0) {
        wave += 1;
        score += 500;
        spawnPopup(W / 2, H * 0.42, `WAVE ${wave}`, '#5ef2ff');
        playChime(523.25, 0.1, 0.6, 'triangle');
        playChime(659.25, 0.08, 0.65, 'sine');
        playChime(783.99, 0.07, 0.7, 'sine');
        spawnWave(wave);
        resetOrbOnPlatform();
        updateHUD();
      }

      // Lost orb at bottom boundary
      if (orb.y - orb.r > H + 20) {
        lives -= 1;
        combo = 0;
        shakeMag = 8;
        playChime(146.83, 0.1, 0.45, 'sawtooth');
        updateHUD();
        if (lives <= 0) {
          mode = 'gameover';
          if (score > bestScore) {
            bestScore = score;
            localStorage.setItem('geode_metronome_best', String(bestScore));
          }
          finalScore.textContent = score.toLocaleString();
          bestScoreEl.textContent = bestScore.toLocaleString();
          finalWave.textContent = wave;
          gameOverOverlay.classList.remove('hidden');
          launchHint.classList.add('hidden');
        } else {
          resetOrbOnPlatform();
        }
      }
    }

    // Animate remaining crystal scales
    for (const c of crystals) {
      c.scale += (1 - c.scale) * Math.min(1, dt * 8);
      c.hitFlash = Math.max(0, c.hitFlash - dt * 5);
    }

    updateFX(dt);
  }

  function updateFX(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96;
      p.vy *= 0.96;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }
    for (let i = shards.length - 1; i >= 0; i--) {
      const s = shards[i];
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy += 420 * dt;
      s.rot += s.vrot * dt;
      s.life -= dt;
      if (s.life <= 0) shards.splice(i, 1);
    }
    for (let i = shockwaves.length - 1; i >= 0; i--) {
      const w = shockwaves[i];
      w.life -= dt;
      const t = 1 - Math.max(0, w.life / w.maxLife);
      w.r = 8 + (w.maxR - 8) * (1 - Math.pow(1 - t, 3));
      if (w.life <= 0) shockwaves.splice(i, 1);
    }
    for (let i = popups.length - 1; i >= 0; i--) {
      const pop = popups[i];
      pop.y -= 42 * dt;
      pop.life -= dt;
      if (pop.life <= 0) popups.splice(i, 1);
    }
  }

  // Rendering
  function drawBackground() {
    const grad = ctx.createRadialGradient(W / 2, H * 0.36, 40, W / 2, H * 0.5, Math.max(W, H) * 0.78);
    grad.addColorStop(0, '#24144b');
    grad.addColorStop(0.5, '#130a2b');
    grad.addColorStop(1, '#070412');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Subtle cavern light rays pulsing with the metronome
    ctx.save();
    const rayAlpha = 0.035 + beatPulse * 0.03;
    ctx.fillStyle = `rgba(120, 225, 255, ${rayAlpha})`;
    for (let i = 0; i < 3; i++) {
      const x = W * (0.2 + i * 0.3) + Math.sin(elapsed * 0.25 + i) * 30;
      ctx.beginPath();
      ctx.moveTo(x - 60, 0);
      ctx.lineTo(x + 60, 0);
      ctx.lineTo(x + 190, H);
      ctx.lineTo(x - 190, H);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Background parallax rock spires
    for (const s of bgSpires) {
      ctx.save();
      ctx.fillStyle = `hsla(${s.hue}, 52%, 14%, ${s.alpha})`;
      ctx.beginPath();
      if (s.top) {
        ctx.moveTo(s.x - s.w / 2, 0);
        ctx.lineTo(s.x + s.w / 2, 0);
        ctx.lineTo(s.x, s.h);
      } else {
        ctx.moveTo(s.x - s.w / 2, H);
        ctx.lineTo(s.x + s.w / 2, H);
        ctx.lineTo(s.x, H - s.h);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Subtle metronome ring in cavern center
    ctx.save();
    const ringR = Math.min(W, H) * (0.14 + (1 - beatPhase) * 0.08);
    ctx.strokeStyle = `rgba(185, 117, 255, ${0.06 + beatPulse * 0.09})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(W / 2, H * 0.56, ringR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Floating bioluminescent motes
    for (const m of motes) {
      const twinkle = 0.65 + 0.35 * Math.sin(elapsed * 2.2 + m.phase);
      ctx.fillStyle = m.color;
      ctx.globalAlpha = m.alpha * twinkle;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawQuartzBoundaries() {
    // Solid glowing quartz rock borders
    const borderGradL = ctx.createLinearGradient(0, 0, wallThickness, 0);
    borderGradL.addColorStop(0, '#0a0518');
    borderGradL.addColorStop(0.7, '#221247');
    borderGradL.addColorStop(1, `rgba(94, 242, 255, ${0.42 + wallFlash.left * 0.5 + beatPulse * 0.14})`);
    ctx.fillStyle = borderGradL;
    ctx.fillRect(0, 0, wallThickness, H);

    const borderGradR = ctx.createLinearGradient(W, 0, W - wallThickness, 0);
    borderGradR.addColorStop(0, '#0a0518');
    borderGradR.addColorStop(0.7, '#221247');
    borderGradR.addColorStop(1, `rgba(185, 117, 255, ${0.42 + wallFlash.right * 0.5 + beatPulse * 0.14})`);
    ctx.fillStyle = borderGradR;
    ctx.fillRect(W - wallThickness, 0, wallThickness, H);

    const borderGradT = ctx.createLinearGradient(0, 0, 0, wallThickness);
    borderGradT.addColorStop(0, '#0a0518');
    borderGradT.addColorStop(0.7, '#24124a');
    borderGradT.addColorStop(1, `rgba(255, 110, 199, ${0.4 + wallFlash.top * 0.5 + beatPulse * 0.14})`);
    ctx.fillStyle = borderGradT;
    ctx.fillRect(0, 0, W, wallThickness);

    // Faceted crystal clusters protruding from the walls
    for (const wc of wallCrystals) {
      const pulse = 0.72 + 0.28 * Math.sin(elapsed * 2 + wc.phase) + beatPulse * 0.2;
      const flash = wc.side === 'left' ? wallFlash.left : wc.side === 'right' ? wallFlash.right : wallFlash.top;
      ctx.save();
      ctx.translate(wc.x, wc.y);
      ctx.rotate(wc.angle);

      const g = ctx.createLinearGradient(0, 0, wc.len, 0);
      g.addColorStop(0, wc.theme.dark);
      g.addColorStop(0.55, wc.theme.fill);
      g.addColorStop(1, flash > 0.2 ? '#ffffff' : wc.theme.light);

      ctx.globalAlpha = clamp(0.65 * pulse + flash * 0.35, 0, 1);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, -wc.thick / 2);
      ctx.lineTo(wc.len * 0.72, -wc.thick * 0.35);
      ctx.lineTo(wc.len, 0);
      ctx.lineTo(wc.len * 0.72, wc.thick * 0.35);
      ctx.lineTo(0, wc.thick / 2);
      ctx.closePath();
      ctx.fill();

      // Inner ridge highlight
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(2, 0);
      ctx.lineTo(wc.len, 0);
      ctx.stroke();

      ctx.restore();
    }
  }

  function drawCrystalFormation(c) {
    const bob = Math.sin(elapsed * 2.2 + c.phase) * 2.2;
    const hw = (c.w / 2) * c.scale;
    const hh = (c.h / 2) * c.scale;

    ctx.save();
    ctx.translate(c.x, c.y + bob);

    // Glow aura
    ctx.shadowColor = c.theme.glow;
    ctx.shadowBlur = 14 + c.hitFlash * 16 + beatPulse * 6;

    const grad = ctx.createLinearGradient(-hw, -hh, hw, hh);
    grad.addColorStop(0, c.hitFlash > 0.2 ? '#ffffff' : c.theme.light);
    grad.addColorStop(0.45, c.theme.fill);
    grad.addColorStop(1, c.theme.dark);
    ctx.fillStyle = grad;

    // Faceted crystal hexagonal prism
    ctx.beginPath();
    ctx.moveTo(-hw * 0.72, -hh);
    ctx.lineTo(hw * 0.72, -hh);
    ctx.lineTo(hw, 0);
    ctx.lineTo(hw * 0.72, hh);
    ctx.lineTo(-hw * 0.72, hh);
    ctx.lineTo(-hw, 0);
    ctx.closePath();
    ctx.fill();

    ctx.shadowBlur = 0;

    // Top facet shine
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath();
    ctx.moveTo(-hw * 0.62, -hh * 0.85);
    ctx.lineTo(hw * 0.62, -hh * 0.85);
    ctx.lineTo(hw * 0.3, -hh * 0.1);
    ctx.lineTo(-hw * 0.3, -hh * 0.1);
    ctx.closePath();
    ctx.fill();

    // Rim outline
    ctx.strokeStyle = c.hp >= 2 ? 'rgba(255, 255, 255, 0.85)' : 'rgba(255, 255, 255, 0.42)';
    ctx.lineWidth = c.hp >= 2 ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(-hw * 0.72, -hh);
    ctx.lineTo(hw * 0.72, -hh);
    ctx.lineTo(hw, 0);
    ctx.lineTo(hw * 0.72, hh);
    ctx.lineTo(-hw * 0.72, hh);
    ctx.lineTo(-hw, 0);
    ctx.closePath();
    ctx.stroke();

    // Subtle crack lines if armored crystal was hit once
    if (c.maxHp > 1 && c.hp === 1) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-hw * 0.25, -hh * 0.6);
      ctx.lineTo(0, 0);
      ctx.lineTo(hw * 0.3, hh * 0.55);
      ctx.moveTo(0, 0);
      ctx.lineTo(-hw * 0.35, hh * 0.35);
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawPlatform() {
    ctx.save();
    ctx.translate(platform.x, platform.y);
    ctx.rotate(platform.tilt);
    const sx = 1 + platform.squash * 0.24;
    const sy = 1 - platform.squash * 0.28;
    ctx.scale(sx, sy);

    const hw = platform.w / 2;
    const hh = platform.h / 2;

    // Beat halo underneath platform
    const onBeat = beatPhase < 0.22 || beatPhase > 0.78;
    ctx.shadowColor = onBeat ? '#ffd479' : '#5ef2ff';
    ctx.shadowBlur = 18 + platform.glow * 18 + (onBeat ? 10 : 0);

    const grad = ctx.createLinearGradient(-hw, -hh, hw, hh);
    grad.addColorStop(0, '#5ef2ff');
    grad.addColorStop(0.5, onBeat ? '#ffe6a3' : '#d29bff');
    grad.addColorStop(1, '#ff6ec7');
    ctx.fillStyle = grad;

    ctx.beginPath();
    ctx.moveTo(-hw + 12, -hh);
    ctx.lineTo(hw - 12, -hh);
    ctx.lineTo(hw, 0);
    ctx.lineTo(hw - 16, hh);
    ctx.lineTo(-hw + 16, hh);
    ctx.lineTo(-hw, 0);
    ctx.closePath();
    ctx.fill();

    ctx.shadowBlur = 0;

    // Inner bright crest
    ctx.fillStyle = 'rgba(255,255,255,0.42)';
    ctx.beginPath();
    ctx.moveTo(-hw * 0.7, -hh + 2);
    ctx.lineTo(hw * 0.7, -hh + 2);
    ctx.lineTo(hw * 0.45, -1);
    ctx.lineTo(-hw * 0.45, -1);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  function drawOrb() {
    // Trail
    for (let i = orb.trail.length - 1; i >= 0; i--) {
      const t = orb.trail[i];
      const frac = 1 - i / orb.trail.length;
      ctx.save();
      ctx.globalAlpha = frac * 0.42;
      ctx.fillStyle = t.res > 0.25 ? '#ffd479' : '#5ef2ff';
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r * frac * 0.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Main radiant orb
    ctx.save();
    ctx.translate(orb.x, orb.y);
    ctx.rotate(orb.spin);
    ctx.shadowColor = orb.resonance > 0.2 ? '#ffd479' : '#5ef2ff';
    ctx.shadowBlur = 22 + orb.resonance * 14;

    const grad = ctx.createRadialGradient(-orb.r * 0.3, -orb.r * 0.3, 1, 0, 0, orb.r);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.45, orb.resonance > 0.2 ? '#ffe08a' : '#85f7ff');
    grad.addColorStop(1, orb.resonance > 0.2 ? '#ff8ad4' : '#8f5eff');
    ctx.fillStyle = grad;

    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const px = Math.cos(a) * orb.r;
      const py = Math.sin(a) * orb.r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawFX() {
    // Shockwaves
    for (const w of shockwaves) {
      const alpha = Math.max(0, w.life / w.maxLife);
      ctx.save();
      ctx.strokeStyle = w.color;
      ctx.globalAlpha = alpha * 0.8;
      ctx.lineWidth = 2.5 * alpha;
      ctx.beginPath();
      ctx.arc(w.x, w.y, w.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Falling crystal shards
    for (const s of shards) {
      const alpha = Math.max(0, s.life / s.maxLife);
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.rot);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = s.theme.fill;
      ctx.beginPath();
      ctx.moveTo(0, -s.size);
      ctx.lineTo(s.size * 0.55, 0);
      ctx.lineTo(0, s.size);
      ctx.lineTo(-s.size * 0.55, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Particles
    for (const p of particles) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * alpha, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Floating score popups
    for (const pop of popups) {
      const alpha = Math.max(0, pop.life / pop.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = '800 16px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = pop.color;
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = 8;
      ctx.fillText(pop.text, pop.x, pop.y);
      ctx.restore();
    }
  }

  function drawInterconnectedNodes() {
    const kL = getTrackKnob(tracks[0]);
    const kR = getTrackKnob(tracks[1]);
    const coreX = W / 2;
    const coreY = Math.min(platform.baseY - 120, H * 0.66);
    const platY = platform.y;

    const links = [
      { x1: kL.x, y1: kL.y, x2: coreX, y2: coreY, color: tracks[0].color },
      { x1: kR.x, y1: kR.y, x2: coreX, y2: coreY, color: tracks[1].color },
      { x1: coreX, y1: coreY, x2: platform.x, y2: platY - platform.h / 2, color: '#ffd479' },
    ];

    const energy = Math.max(tracks[0].glow, tracks[1].glow);
    ctx.save();
    for (const ln of links) {
      ctx.strokeStyle = ln.color;
      ctx.globalAlpha = 0.2 + beatPulse * 0.24 + energy * 0.28;
      ctx.lineWidth = 1.6 + energy * 1.4;
      ctx.setLineDash([6, 8]);
      ctx.lineDashOffset = -elapsed * (beatBpm * 0.45);
      ctx.beginPath();
      ctx.moveTo(ln.x1, ln.y1);
      ctx.lineTo(ln.x2, ln.y2);
      ctx.stroke();

      // Traveling resonant pulse orb along conduit
      const px = ln.x1 + (ln.x2 - ln.x1) * beatPhase;
      const py = ln.y1 + (ln.y2 - ln.y1) * beatPhase;
      ctx.setLineDash([]);
      ctx.globalAlpha = 0.65 + energy * 0.35;
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = ln.color;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(px, py, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    }

    // Central faceted Harmonic Core Node
    ctx.translate(coreX, coreY);
    ctx.rotate(elapsed * 0.35);
    const cr = 10 + beatPulse * 4;
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = isSynced ? '#0d3d2f' : '#1b0f3a';
    ctx.strokeStyle = isSynced ? '#47f0a6' : '#ffd479';
    ctx.lineWidth = isSynced ? 2.4 : 1.8;
    ctx.shadowColor = isSynced ? '#47f0a6' : '#b975ff';
    ctx.shadowBlur = 14 + beatPulse * 12 + (isSynced ? 10 : 0);
    ctx.beginPath();
    ctx.moveTo(0, -cr);
    ctx.lineTo(cr, 0);
    ctx.lineTo(0, cr);
    ctx.lineTo(-cr, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Target cadence readout & sync progress bar beneath core node
    ctx.save();
    const barW = 92;
    const barH = 5;
    const bx = coreX - barW / 2;
    const by = coreY + 22;
    ctx.fillStyle = 'rgba(20, 12, 40, 0.8)';
    ctx.fillRect(bx, by, barW, barH);
    ctx.fillStyle = isSynced ? '#47f0a6' : '#5ef2ff';
    ctx.fillRect(bx, by, barW * syncAccuracy, barH);
    ctx.font = '700 10px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = isSynced ? '#47f0a6' : 'rgba(220, 210, 245, 0.82)';
    ctx.fillText(isSynced ? `SYNC LOCKED • ${targetBpm} BPM` : `TARGET ${targetBpm} BPM`, coreX, by + 16);
    ctx.restore();
  }

  function drawMovingPlatforms() {
    for (const mp of movingPlatforms) {
      const hw = mp.w / 2;
      const hh = mp.h / 2;
      ctx.save();
      ctx.translate(mp.x, mp.y);
      ctx.shadowColor = isSynced ? '#47f0a6' : '#5ef2ff';
      ctx.shadowBlur = (isSynced ? 22 : 12) + mp.glow * 14 + beatPulse * 6;
      const g = ctx.createLinearGradient(-hw, -hh, hw, hh);
      g.addColorStop(0, isSynced ? '#47f0a6' : '#5ef2ff');
      g.addColorStop(0.5, isSynced ? '#e2ffef' : '#b975ff');
      g.addColorStop(1, isSynced ? '#23b883' : '#6c49d6');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(-hw + 8, -hh);
      ctx.lineTo(hw - 8, -hh);
      ctx.lineTo(hw, 0);
      ctx.lineTo(hw - 8, hh);
      ctx.lineTo(-hw + 8, hh);
      ctx.lineTo(-hw, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = isSynced ? '#ffffff' : 'rgba(255,255,255,0.45)';
      ctx.lineWidth = isSynced ? 1.8 : 1;
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawPendulumTracks() {
    for (let i = 0; i < tracks.length; i++) {
      const tr = tracks[i];
      const knob = getTrackKnob(tr);
      const isFocused = i === activeTrack && mode === 'playing';
      const isActive = i === draggingTrack || i === hoveredTrack;
      const pulse = beatPulse * 0.35;

      ctx.save();
      // Faceted quartz track rail
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(20, 10, 44, 0.85)';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(tr.x1, tr.y1);
      ctx.lineTo(tr.x2, tr.y2);
      ctx.stroke();

      ctx.strokeStyle = isActive || tr.glow > 0.2 ? tr.color : 'rgba(185, 117, 255, 0.45)';
      ctx.lineWidth = 3;
      ctx.shadowColor = tr.color;
      ctx.shadowBlur = isActive ? 14 : 6 + pulse * 8;
      ctx.beginPath();
      ctx.moveTo(tr.x1, tr.y1);
      ctx.lineTo(tr.x2, tr.y2);
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Quartz facet tick marks along track
      const ticks = 8;
      for (let k = 0; k <= ticks; k++) {
        const f = k / ticks;
        const tx = tr.x1 + (tr.x2 - tr.x1) * f;
        const ty = tr.y1 + (tr.y2 - tr.y1) * f;
        const tw = k % 4 === 0 ? 7 : 4;
        ctx.strokeStyle = k % 4 === 0 ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(tx - tw, ty);
        ctx.lineTo(tx + tw, ty);
        ctx.stroke();
      }

      // Draggable faceted pendulum weight driven by true pendulum angle (tr.theta)
      ctx.save();
      ctx.translate(knob.x, knob.y);
      ctx.rotate(tr.theta);
      const r = isActive ? 13 : 11;
      ctx.shadowColor = tr.color;
      ctx.shadowBlur = isActive ? 22 : isFocused ? 16 : 10;

      const wg = ctx.createRadialGradient(-3, -3, 1, 0, 0, r);
      wg.addColorStop(0, '#ffffff');
      wg.addColorStop(0.5, tr.color);
      wg.addColorStop(1, '#2d1661');
      ctx.fillStyle = wg;

      ctx.beginPath();
      ctx.moveTo(0, -r * 1.25);
      ctx.lineTo(r, 0);
      ctx.lineTo(0, r * 1.25);
      ctx.lineTo(-r, 0);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = isFocused || isActive ? '#ffffff' : 'rgba(255,255,255,0.55)';
      ctx.lineWidth = isFocused || isActive ? 2 : 1.2;
      ctx.stroke();
      ctx.restore();

      // Minimal readout below track
      ctx.font = '700 10px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = isFocused || isActive ? '#ffffff' : 'rgba(216, 200, 245, 0.72)';
      const valText = i === 0 ? `${beatBpm} BPM` : platform.pattern;
      ctx.fillText(valText, tr.x2, tr.y2 + 18);

      ctx.restore();
    }
  }

  function drawSupplyChutes() {
    if (stageMode !== 'multinode') return;
    for (const ch of chutes) {
      const hw = ch.w / 2;
      ctx.save();
      ctx.translate(ch.x, ch.y);

      // Chute nozzle
      ctx.fillStyle = '#1b0f3a';
      ctx.strokeStyle = ch.color;
      ctx.lineWidth = 2;
      ctx.shadowColor = ch.color;
      ctx.shadowBlur = 12 + ch.pulse * 12;
      ctx.beginPath();
      ctx.moveTo(-hw, 0);
      ctx.lineTo(hw, 0);
      ctx.lineTo(hw * 0.72, 28);
      ctx.lineTo(-hw * 0.72, 28);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Throughput vertical gauge
      const gw = 10;
      const gh = 56;
      const gx = -gw / 2;
      const gy = 34;
      ctx.fillStyle = 'rgba(15, 8, 32, 0.78)';
      ctx.fillRect(gx, gy, gw, gh);
      const fillH = gh * ch.level;
      ctx.fillStyle = flowBalanced ? '#47f0a6' : ch.color;
      ctx.fillRect(gx, gy + (gh - fillH), gw, fillH);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1;
      ctx.strokeRect(gx, gy, gw, gh);

      ctx.font = '700 10px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = flowBalanced ? '#47f0a6' : '#ffffff';
      ctx.fillText(`${ch.label} ${Math.round(ch.level * 100)}%`, 0, gy + gh + 14);
      ctx.restore();
    }

    // Active drifting hazard crystal shards
    for (const h of hazardShards) {
      ctx.save();
      ctx.translate(h.x, h.y);
      ctx.rotate(h.rot);
      ctx.shadowColor = '#ff4d6d';
      ctx.shadowBlur = 16;
      ctx.fillStyle = '#ff4d6d';
      ctx.beginPath();
      ctx.moveTo(0, -h.r * 1.25);
      ctx.lineTo(h.r * 0.85, 0);
      ctx.lineTo(0, h.r * 1.25);
      ctx.lineTo(-h.r * 0.85, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#ffd1dc';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.restore();
    }
  }

  function render() {
    ctx.save();
    if (shakeMag > 0.2) {
      const sx = (Math.random() - 0.5) * shakeMag;
      const sy = (Math.random() - 0.5) * shakeMag;
      ctx.translate(sx, sy);
    }

    drawBackground();
    for (const c of crystals) drawCrystalFormation(c);
    drawQuartzBoundaries();
    drawInterconnectedNodes();
    drawSupplyChutes();
    drawMovingPlatforms();
    drawPendulumTracks();
    drawPlatform();
    drawOrb();
    drawFX();

    ctx.restore();
  }

  function loop(now) {
    const frameDt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    accumulator += frameDt;
    while (accumulator >= FIXED_DT) {
      update(FIXED_DT);
      accumulator -= FIXED_DT;
    }
    render();
    requestAnimationFrame(loop);
  }

  // Event listeners
  window.addEventListener('resize', resize);

  window.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keys.left = true;
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keys.right = true;
    if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
      e.preventDefault();
      keys.up = true;
    }
    if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
      e.preventDefault();
      keys.down = true;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      activeTrack = (activeTrack + 1) % tracks.length;
      tracks[activeTrack].glow = 1;
    }
    if (e.key === ' ') {
      e.preventDefault();
      if (mode === 'playing') launchOrb();
    }
    if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') {
      if (mode === 'playing' || mode === 'paused') togglePause();
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keys.left = false;
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keys.right = false;
    if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') keys.up = false;
    if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') keys.down = false;
  });

  canvas.addEventListener('pointermove', (e) => {
    if (draggingTrack !== -1) {
      tracks[draggingTrack].targetT = projectToTrack(tracks[draggingTrack], e.clientX, e.clientY);
      tracks[draggingTrack].glow = 1;
      canvas.style.cursor = 'grabbing';
      return;
    }
    hoveredTrack = hitTestTrack(e.clientX, e.clientY);
    canvas.style.cursor = hoveredTrack !== -1 ? 'grab' : (mode === 'playing' ? 'none' : 'default');
    if (mode !== 'playing') return;
    pointerX = e.clientX;
  });

  canvas.addEventListener('pointerdown', (e) => {
    ensureAudio();
    const hit = hitTestTrack(e.clientX, e.clientY);
    if (hit !== -1) {
      draggingTrack = hit;
      activeTrack = hit;
      tracks[hit].targetT = projectToTrack(tracks[hit], e.clientX, e.clientY);
      tracks[hit].glow = 1;
      canvas.style.cursor = 'grabbing';
      if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
      playChime(hit === 0 ? 440 : 523.25, 0.05, 0.16, 'sine');
      return;
    }
    if (mode !== 'playing') return;
    pointerX = e.clientX;
    if (orb.stuck) launchOrb();
  });

  canvas.addEventListener('pointerup', () => {
    draggingTrack = -1;
    canvas.style.cursor = hoveredTrack !== -1 ? 'grab' : (mode === 'playing' ? 'none' : 'default');
  });

  canvas.addEventListener('pointercancel', () => {
    draggingTrack = -1;
  });

  startBtn.addEventListener('click', () => startGame('intro'));
  multiNodeBtn.addEventListener('click', () => startGame('multinode'));
  retryBtn.addEventListener('click', () => startGame(stageMode));
  pauseBtn.addEventListener('click', togglePause);
  resumeBtn.addEventListener('click', togglePause);
  restartPauseBtn.addEventListener('click', () => startGame(stageMode));

  soundBtn.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    soundBtn.textContent = soundEnabled ? '🔊' : '🔇';
    if (soundEnabled) ensureAudio();
  });

  // Boot
  resize();
  spawnWave(1);
  resetOrbOnPlatform();
  lastTime = performance.now();
  requestAnimationFrame(loop);
})();
