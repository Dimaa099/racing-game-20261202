// main.js — Emberline Grand Prix: game loop, race rules, HUD and menus.
// States: menu → countdown → racing → finished, with pause. The race is
// 3 laps against 5 rivals; positions come from distance raced, laps from
// crossing the start/finish line, and the winner is the first to finish.

import { TRACKS, CARS, RIVALS, WORLD } from './config.js';
import { buildTrack, nearestOnTrack, pointAt } from './track.js';
import { createCar, stepCar, resolveCarCollision, speedKmh } from './physics.js';
import { createRivalBrain, driveAI, driveAutopilot } from './ai.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { renderTrackWorld, drawCar } from './render.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = canvas.width;
const H = canvas.height;

const params = new URLSearchParams(location.search);
const SHOT = params.get('shot'); // menu | race | finish | countdown
const AUTOPILOT = SHOT === 'race' || SHOT === 'finish' || params.has('demo');

const input = createInput(canvas);
const audio = createAudio();

function formatTime(ms) {
  if (ms == null) return '--:--.---';
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const mm = Math.floor(ms % 1000);
  return `${m}:${String(s).padStart(2, '0')}.${String(mm).padStart(3, '0')}`;
}

// ---- game state ----
const game = {
  state: 'menu', // menu | countdown | racing | finished | paused
  trackIndex: 0,
  carIndex: 0,
  track: null,
  world: null, // pre-rendered track canvas + offset
  skidCanvas: null,
  skidCtx: null,
  cars: [],
  brains: [],
  player: null,
  raceMs: 0,
  countdownMs: 0,
  countdownStep: -1,
  message: null,
  messageMs: 0,
  particles: [],
  menuTime: 0,
  results: [],
  camX: 0,
  camY: 0,
  zoom: 1,
  pausedFrom: null,
};

function loadTrack(index) {
  game.trackIndex = index;
  game.track = buildTrack(TRACKS[index]);
  game.world = renderTrackWorld(game.track);
  game.skidCanvas = document.createElement('canvas');
  game.skidCanvas.width = game.world.canvas.width;
  game.skidCanvas.height = game.world.canvas.height;
  game.skidCtx = game.skidCanvas.getContext('2d');
  game.camX = (game.track.minX + game.track.maxX) / 2;
  game.camY = (game.track.minY + game.track.maxY) / 2;
}

// ---- race setup ----
function startRace() {
  const track = game.track;
  const carSpec = CARS[game.carIndex];
  game.cars = [];
  game.brains = [];
  game.particles = [];
  game.skidCtx.clearRect(0, 0, game.skidCanvas.width, game.skidCanvas.height);
  // Grid: two columns, player at the back of the front row's spirit — P6,
  // so the race is a fight forward. Rows sit behind the start line.
  const grid = [];
  for (let row = 0; row < 3; row++) {
    grid.push({ lane: -26, row });
    grid.push({ lane: 26, row });
  }
  const order = [0, 1, 2, 3, 4, 5]; // player (entrant 5) starts last, P6
  const entrants = [
    ...RIVALS.map((r) => ({ name: r.name, color: r.color, dark: r.dark, body: r.body, spec: { topSpeed: 600 + r.skill * 70, accel: 400, grip: 3.2, drift: 0.6 }, rival: r })),
    { name: 'YOU', color: carSpec.color, dark: carSpec.dark, body: carSpec.body, spec: carSpec, rival: null },
  ];
  for (let slot = 0; slot < 6; slot++) {
    const entrant = entrants[order[slot]];
    const g = grid[slot];
    const along = track.length - 70 - g.row * 60;
    const p = pointAt(track, along);
    const x = p.x - p.dirY * g.lane;
    const y = p.y + p.dirX * g.lane;
    const car = createCar(entrant.spec, x, y, p.angle);
    car.name = entrant.name;
    car.color = entrant.color;
    car.dark = entrant.dark;
    car.body = entrant.body;
    car.isPlayer = entrant.rival === null;
    car.raceDist = along - track.length; // negative until the line is crossed
    car.prevDist = car.raceDist;
    car.along = along;
    car.lapTimes = [];
    car.lapStartMs = 0;
    game.cars.push(car);
    if (car.isPlayer) game.player = car;
    else game.brains.push({ car, brain: createRivalBrain(entrant.rival, (slot % 2 === 0 ? -1 : 1) * (14 + slot * 3)) });
  }
  game.raceMs = 0;
  game.countdownMs = 0;
  game.countdownStep = -1;
  game.message = null;
  game.results = [];
  game.state = 'countdown';
  game.zoom = 0.9;
}

function racePosition(car) {
  const sorted = [...game.cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishMs - b.finishMs;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.raceDist - a.raceDist;
  });
  return sorted.indexOf(car) + 1;
}

function showMessage(text, ms = 1800) {
  game.message = text;
  game.messageMs = ms;
}

// Crossed the line? Update laps, lap times and the finish.
function updateLap(car, dt) {
  const L = game.track.length;
  const prev = car.prevDist;
  const now = car.raceDist;
  car.prevDist = now;
  // Crossed a lap boundary (raceDist is continuous, so boundaries are L, 2L...).
  for (let k = 1; k <= WORLD.laps; k++) {
    const boundary = L * k;
    if (prev < boundary && now >= boundary) {
      const lapMs = game.raceMs - car.lapStartMs;
      car.lapTimes.push(lapMs);
      car.lastLapMs = lapMs;
      if (!car.bestLapMs || lapMs < car.bestLapMs) car.bestLapMs = lapMs;
      car.lapStartMs = game.raceMs;
      car.lap = k + 1;
      if (car.isPlayer) {
        if (k === WORLD.laps) {
          car.finished = true;
          car.finishMs = game.raceMs;
          audio.fanfare();
          showMessage(racePosition(car) === 1 ? 'YOU WIN!' : `FINISH — P${racePosition(car)}`, 3000);
        } else if (k === WORLD.laps - 1) {
          showMessage('FINAL LAP!');
        } else {
          showMessage(`LAP ${k + 1}/${WORLD.laps}`);
        }
      }
      if (k === WORLD.laps && !car.isPlayer) {
        car.finished = true;
        car.finishMs = game.raceMs;
      }
    }
  }
  if (car.finished && game.cars.every((c) => c.finished) && game.state === 'racing') {
    finishRace();
  }
  // If the player finished but rivals are still out, end after 12s.
  if (game.player.finished && game.state === 'racing' && game.raceMs - game.player.finishMs > 12000) {
    finishRace();
  }
}

function finishRace() {
  game.state = 'finished';
  const sorted = [...game.cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishMs - b.finishMs;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.raceDist - a.raceDist;
  });
  game.results = sorted.map((c, i) => ({
    pos: i + 1,
    name: c.name,
    isPlayer: c.isPlayer,
    total: c.finished ? c.finishMs : null,
    best: c.bestLapMs,
    color: c.color,
  }));
  audio.idle();
}

// ---- per-frame update ----
function update(dt) {
  if (game.state === 'menu') {
    game.menuTime += dt;
    if (input.wasPressed('left')) {
      game.trackIndex = (game.trackIndex + TRACKS.length - 1) % TRACKS.length;
      loadTrack(game.trackIndex);
    }
    if (input.wasPressed('right')) {
      game.trackIndex = (game.trackIndex + 1) % TRACKS.length;
      loadTrack(game.trackIndex);
    }
    if (input.wasPressed('up')) game.carIndex = (game.carIndex + CARS.length - 1) % CARS.length;
    if (input.wasPressed('down')) game.carIndex = (game.carIndex + 1) % CARS.length;
    if (input.wasPressed('enter')) startRace();
    const click = input.consumeClick();
    if (click) {
      const hit = menuClick(click.x, click.y);
      if (hit === 'race') startRace();
    }
    return;
  }

  if (game.state === 'countdown') {
    game.countdownMs += dt * 1000;
    const step = Math.floor(game.countdownMs / 800);
    if (step !== game.countdownStep) {
      game.countdownStep = step;
      if (step < 3) audio.countdown(false);
      else audio.countdown(true);
    }
    // Ease the camera onto the grid so the start line-up is on screen.
    const p = game.player;
    if (p) {
      game.camX += (p.x - game.camX) * Math.min(1, dt * 4);
      game.camY += (p.y - game.camY) * Math.min(1, dt * 4);
      game.zoom += (0.82 - game.zoom) * Math.min(1, dt * 2);
    }
    if (game.countdownMs >= 3200) {
      game.state = 'racing';
      game.raceMs = 0;
      for (const c of game.cars) { c.lapStartMs = 0; c.prevDist = c.raceDist; }
    }
    return;
  }

  if (game.state === 'paused') {
    if (input.wasPressed('pause') || input.wasPressed('escape')) game.state = game.pausedFrom;
    if (input.wasPressed('restart')) startRace();
    return;
  }

  if (game.state === 'finished') {
    if (input.wasPressed('restart') || input.wasPressed('enter')) startRace();
    if (input.wasPressed('escape')) { game.state = 'menu'; }
    const click = input.consumeClick();
    if (click) {
      const hit = resultsClick(click.x, click.y);
      if (hit === 'again') startRace();
      if (hit === 'menu') game.state = 'menu';
    }
    // Keep the world alive behind the results: rivals cruise on.
    stepWorld(dt, true);
    return;
  }

  // racing
  if (input.wasPressed('pause') || input.wasPressed('escape')) {
    game.pausedFrom = 'racing';
    game.state = 'paused';
    audio.idle();
    return;
  }
  if (input.wasPressed('restart')) { startRace(); return; }
  if (input.wasPressed('mute')) audio.toggleMute();
  game.raceMs += dt * 1000;
  stepWorld(dt, false);
  if (game.messageMs > 0) game.messageMs -= dt * 1000;
}

function stepWorld(dt, cruising) {
  const track = game.track;
  for (const { car, brain } of game.brains) {
    if (car.finished && !cruising) continue;
    const drive = driveAI(brain, car, track, { player: game.player }, dt);
    const near = nearestOnTrack(track, car.x, car.y);
    car.offTrack = near.dist > WORLD.roadHalfWidth;
    stepCar(car, drive, !car.offTrack, dt);
    advanceProgress(car, near, track);
  }
  // Player: keyboard, or the autopilot in demo / screenshot mode.
  const p = game.player;
  if (p && !p.finished) {
    let drive;
    if (AUTOPILOT || cruising) {
      drive = driveAutopilot(p, track, dt);
    } else {
      drive = {
        throttle: input.up ? 1 : 0,
        brake: input.down ? 1 : 0,
        steer: (input.left ? -1 : 0) + (input.right ? 1 : 0),
        handbrake: input.brake,
      };
      if (drive.throttle) audio.unlock();
    }
    const near = nearestOnTrack(track, p.x, p.y);
    p.offTrack = near.dist > WORLD.roadHalfWidth;
    stepCar(p, drive, !p.offTrack, dt);
    advanceProgress(p, near, track);
    // Wrong-way check: moving against the track direction.
    const pt = pointAt(track, p.along);
    const dot = p.velX * pt.dirX + p.velY * pt.dirY;
    p.wrongWay = dot < -60 && Math.hypot(p.velX, p.velY) > 80;
    // Engine + skid audio from the player's car.
    audio.updateEngine(Math.min(1, Math.abs(p.speed) / p.spec.topSpeed), p.skid);
    if (p.skid > 0.55 && Math.abs(p.speed) > 120) spawnSmoke(p);
  }
  // Car-to-car bumps.
  for (let i = 0; i < game.cars.length; i++) {
    for (let j = i + 1; j < game.cars.length; j++) {
      resolveCarCollision(game.cars[i], game.cars[j]);
    }
  }
  // Skid marks on the world canvas.
  for (const c of game.cars) {
    if (c.skid > 0.45 && Math.abs(c.speed) > 120) {
      drawSkidMark(c);
      if (c.isPlayer && Math.random() < 0.4) spawnSmoke(c);
    }
  }
  // Particles.
  for (let i = game.particles.length - 1; i >= 0; i--) {
    const pt = game.particles[i];
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.life -= dt;
    pt.r += dt * 14;
    if (pt.life <= 0) game.particles.splice(i, 1);
  }
  // Camera follows the player with a speed lookahead.
  if (p) {
    const look = 0.25;
    const tx = p.x + p.velX * look;
    const ty = p.y + p.velY * look;
    game.camX += (tx - game.camX) * Math.min(1, dt * 5);
    game.camY += (ty - game.camY) * Math.min(1, dt * 5);
    const speedNorm = Math.min(1, Math.abs(p.speed) / p.spec.topSpeed);
    game.zoom += ((1.02 - speedNorm * 0.32) - game.zoom) * Math.min(1, dt * 2);
  }
}

function advanceProgress(car, near, track) {
  // Far off the road the nearest-point lookup is meaningless; hold the last
  // known progress instead of letting the lap counter jump.
  if (near.dist > 400) return;
  let delta = near.along - car.along;
  if (delta > track.length / 2) delta -= track.length;
  if (delta < -track.length / 2) delta += track.length;
  car.along = near.along;
  car.raceDist += delta;
  updateLap(car, 0);
}

function drawSkidMark(car) {
  const g = game.skidCtx;
  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  const px = -fy;
  const py = fx;
  g.strokeStyle = 'rgba(15,15,18,0.5)';
  g.lineWidth = 5;
  g.lineCap = 'round';
  for (const side of [-11, 11]) {
    const wx = car.x - fx * 15 + px * side - game.world.ox;
    const wy = car.y - fy * 15 + py * side - game.world.oy;
    g.beginPath();
    g.moveTo(wx - car.velX * 0.016, wy - car.velY * 0.016);
    g.lineTo(wx, wy);
    g.stroke();
  }
}

function spawnSmoke(car) {
  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  game.particles.push({
    x: car.x - fx * 18, y: car.y - fy * 18,
    vx: -car.velX * 0.1 + (Math.random() - 0.5) * 30,
    vy: -car.velY * 0.1 + (Math.random() - 0.5) * 30,
    life: 0.7, r: 6,
    color: car.offTrack ? 'rgba(160,130,90,0.5)' : 'rgba(230,230,230,0.45)',
  });
  if (game.particles.length > 220) game.particles.splice(0, game.particles.length - 220);
}

// ---- drawing ----
function draw() {
  ctx.clearRect(0, 0, W, H);
  if (game.state === 'menu') { drawMenu(); return; }
  drawRace();
  if (game.state === 'countdown') drawCountdown();
  if (game.state === 'finished') drawResults();
  if (game.state === 'paused') drawPaused();
}

function drawRace() {
  const p = game.player;
  // Top-down view: beyond the pre-rendered world the ground is grass.
  ctx.fillStyle = game.track.def.grassA;
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.scale(game.zoom, game.zoom);
  ctx.translate(-game.camX, -game.camY);
  ctx.drawImage(game.world.canvas, game.world.ox, game.world.oy);
  ctx.drawImage(game.skidCanvas, game.world.ox, game.world.oy);
  // Particles (smoke) under the cars.
  for (const pt of game.particles) {
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Cars, sorted so the player draws last (on top).
  const sorted = [...game.cars].sort((a, b) => (a.isPlayer ? 1 : 0) - (b.isPlayer ? 1 : 0));
  for (const c of sorted) {
    drawCar(ctx, c, c.color, c.dark, c.body, c.isPlayer, c.isPlayer ? null : c.name);
  }
  ctx.restore();

  // Speed streaks at the screen edges when flat out.
  if (p) {
    const sn = Math.min(1, Math.abs(p.speed) / p.spec.topSpeed);
    if (sn > 0.72) {
      ctx.save();
      ctx.strokeStyle = `rgba(255,255,255,${(sn - 0.72) * 0.9})`;
      ctx.lineWidth = 2;
      for (let i = 0; i < 10; i++) {
        const y = ((i * 97 + game.raceMs * 0.9) % (H + 120)) - 60;
        const x = i % 2 === 0 ? 14 + (i % 3) * 8 : W - 14 - (i % 3) * 8;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + 34 + sn * 40);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  drawHUD();
}

function panel(x, y, w, h, alpha = 0.72) {
  ctx.fillStyle = `rgba(10,12,20,${alpha})`;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawHUD() {
  const p = game.player;
  const pos = racePosition(p);
  const posColor = pos === 1 ? '#ffd94d' : '#fff';

  // Top-left: lap + position.
  panel(16, 14, 210, 92);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 30px system-ui, sans-serif';
  ctx.fillText(`LAP ${Math.min(p.lap, WORLD.laps)}/${WORLD.laps}`, 30, 50);
  ctx.fillStyle = posColor;
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.fillText(`P${pos} / ${WORLD.racers}`, 30, 84);
  ctx.fillStyle = '#9fb2c8';
  ctx.font = '14px system-ui, sans-serif';
  ctx.fillText(p.name === 'YOU' ? 'YOU' : p.name, 150, 82);

  // Top-centre: race time, last lap, best lap.
  panel(W / 2 - 150, 14, 300, 92);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.fillText(formatTime(game.raceMs), W / 2, 46);
  ctx.fillStyle = '#9fb2c8';
  ctx.font = '14px system-ui, sans-serif';
  ctx.fillText(`LAST ${formatTime(p.lastLapMs)}   BEST ${formatTime(p.bestLapMs)}`, W / 2, 72);
  ctx.fillStyle = audio.isMuted ? '#e2603f' : '#5f7a90';
  ctx.fillText('M — sound ' + (audio.isMuted ? 'OFF' : 'ON') + '    P — pause    R — restart', W / 2, 94);

  // Minimap top-right.
  drawMinimap(W - 216, 14, 200, 92);

  // Bottom-right: big speed readout.
  panel(W - 216, H - 106, 200, 92);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 44px system-ui, sans-serif';
  ctx.fillText(String(speedKmh(p)), W - 66, H - 44);
  ctx.fillStyle = '#9fb2c8';
  ctx.font = 'bold 16px system-ui, sans-serif';
  ctx.fillText('km/h', W - 28, H - 44);
  ctx.textAlign = 'left';
  ctx.font = '13px system-ui, sans-serif';
  ctx.fillStyle = p.offTrack ? '#ffb62e' : '#5f7a90';
  ctx.fillText(p.offTrack ? 'OFF TRACK — SLOW' : CARS[game.carIndex].name, W - 200, H - 24);

  // Centre messages.
  if (game.message && game.messageMs > 0) {
    ctx.textAlign = 'center';
    ctx.font = 'bold 44px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillText(game.message, W / 2 + 2, 192);
    ctx.fillStyle = '#ffd94d';
    ctx.fillText(game.message, W / 2, 190);
  }
  if (p.wrongWay && game.state === 'racing') {
    ctx.textAlign = 'center';
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.fillStyle = '#ff4d3d';
    ctx.fillText('⚠ WRONG WAY — TURN AROUND', W / 2, 240);
  }
  if (game.state === 'racing' && p.finished) {
    ctx.textAlign = 'center';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.fillStyle = '#fff';
    ctx.fillText('Finished — waiting for the field…', W / 2, 240);
  }
}

function drawMinimap(x, y, w, h) {
  panel(x, y, w, h);
  const t = game.track;
  const pad = 14;
  const sx = (w - pad * 2) / (t.maxX - t.minX);
  const sy = (h - pad * 2) / (t.maxY - t.minY);
  const s = Math.min(sx, sy);
  const ox = x + pad + ((w - pad * 2) - (t.maxX - t.minX) * s) / 2;
  const oy = y + pad + ((h - pad * 2) - (t.maxY - t.minY) * s) / 2;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  t.samples.forEach((pt, i) => {
    const px = ox + (pt[0] - t.minX) * s;
    const py = oy + (pt[1] - t.minY) * s;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  });
  ctx.closePath();
  ctx.stroke();
  // Start line tick.
  const s0 = t.samples[0];
  ctx.strokeStyle = '#ffd94d';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(ox + (s0[0] - t.minX) * s - 5, oy + (s0[1] - t.minY) * s);
  ctx.lineTo(ox + (s0[0] - t.minX) * s + 5, oy + (s0[1] - t.minY) * s);
  ctx.stroke();
  for (const c of game.cars) {
    ctx.fillStyle = c.isPlayer ? '#ffd94d' : c.color;
    ctx.beginPath();
    ctx.arc(ox + (c.x - t.minX) * s, oy + (c.y - t.minY) * s, c.isPlayer ? 5 : 3.5, 0, Math.PI * 2);
    ctx.fill();
    if (c.isPlayer) {
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawCountdown() {
  const step = game.countdownStep;
  ctx.textAlign = 'center';
  if (step >= 0 && step < 3) {
    const n = String(3 - step);
    const scale = 1 + (1 - (game.countdownMs % 800) / 800) * 0.25;
    ctx.save();
    ctx.translate(W / 2, H / 2 - 40);
    ctx.scale(scale, scale);
    ctx.font = 'bold 150px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillText(n, 4, 4);
    ctx.fillStyle = '#ff4d3d';
    ctx.fillText(n, 0, 0);
    ctx.restore();
  } else if (step === 3) {
    ctx.font = 'bold 120px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillText('GO!', W / 2 + 4, H / 2 - 36);
    ctx.fillStyle = '#37d67a';
    ctx.fillText('GO!', W / 2, H / 2 - 40);
  }
  ctx.font = '20px system-ui, sans-serif';
  ctx.fillStyle = '#fff';
  ctx.fillText('Hold W / ↑ to launch — Space is the handbrake', W / 2, H / 2 + 60);
}

// ---- menu ----
function trackCardRect(i) {
  return { x: 60 + i * 400, y: 250, w: 370, h: 220 };
}
function carCardRect(i) {
  return { x: 60 + i * 400, y: 500, w: 370, h: 110 };
}

function menuClick(x, y) {
  for (let i = 0; i < TRACKS.length; i++) {
    const r = trackCardRect(i);
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
      game.trackIndex = i;
      loadTrack(i);
      return 'track';
    }
  }
  for (let i = 0; i < CARS.length; i++) {
    const r = carCardRect(i);
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
      game.carIndex = i;
      return 'car';
    }
  }
  if (x >= W / 2 - 130 && x <= W / 2 + 130 && y >= 640 && y <= 700) return 'race';
  return null;
}

function drawMenu() {
  // Backdrop: the track world slowly panning, dimmed.
  const t = game.track;
  const pan = game.menuTime * 12;
  const cx = (t.minX + t.maxX) / 2 + Math.sin(pan * 0.01) * 500;
  const cy = (t.minY + t.maxY) / 2 + Math.cos(pan * 0.013) * 320;
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.scale(0.42, 0.42);
  ctx.translate(-cx, -cy);
  ctx.drawImage(game.world.canvas, game.world.ox, game.world.oy);
  ctx.restore();
  ctx.fillStyle = 'rgba(8,10,24,0.62)';
  ctx.fillRect(0, 0, W, H);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd94d';
  ctx.font = 'bold 64px system-ui, sans-serif';
  ctx.fillText('EMBERLINE', W / 2, 92);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.fillText('G R A N D   P R I X', W / 2, 132);
  ctx.fillStyle = '#c8d4e0';
  ctx.font = '18px system-ui, sans-serif';
  ctx.fillText('3 laps · 6 cars · brake early, drift the hairpins, take the win', W / 2, 166);
  ctx.fillStyle = '#8fa3b5';
  ctx.font = '15px system-ui, sans-serif';
  ctx.fillText('WASD / Arrows to drive · Space handbrake · R restart · P pause · M sound', W / 2, 192);

  // Track cards.
  ctx.textAlign = 'left';
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText('CHOOSE YOUR TRACK  (← →)', 60, 232);
  for (let i = 0; i < TRACKS.length; i++) {
    const r = trackCardRect(i);
    const sel = i === game.trackIndex;
    const tr = TRACKS[i];
    ctx.fillStyle = sel ? 'rgba(255,217,77,0.16)' : 'rgba(10,12,20,0.72)';
    ctx.beginPath(); ctx.roundRect(r.x, r.y, r.w, r.h, 12); ctx.fill();
    ctx.strokeStyle = sel ? '#ffd94d' : 'rgba(255,255,255,0.2)';
    ctx.lineWidth = sel ? 3 : 1;
    ctx.stroke();
    // Mini track shape.
    const tt = buildTrack(tr);
    ctx.save();
    ctx.strokeStyle = '#e8e4d8';
    ctx.lineWidth = 7;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    tt.samples.forEach((pt, j) => {
      const px = r.x + 20 + ((pt[0] - tt.minX) / (tt.maxX - tt.minX)) * (r.w - 40);
      const py = r.y + 58 + ((pt[1] - tt.minY) / (tt.maxY - tt.minY)) * 110;
      if (j === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText(tr.name, r.x + 18, r.y + 34);
    ctx.fillStyle = '#9fb2c8';
    ctx.font = '13px system-ui, sans-serif';
    wrapText(tr.tagline, r.x + 18, r.y + 196, r.w - 36, 16);
  }

  // Car cards.
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText('CHOOSE YOUR CAR  (↑ ↓)', 60, 488);
  for (let i = 0; i < CARS.length; i++) {
    const r = carCardRect(i);
    const sel = i === game.carIndex;
    const car = CARS[i];
    ctx.fillStyle = sel ? 'rgba(255,217,77,0.16)' : 'rgba(10,12,20,0.72)';
    ctx.beginPath(); ctx.roundRect(r.x, r.y, r.w, r.h, 12); ctx.fill();
    ctx.strokeStyle = sel ? '#ffd94d' : 'rgba(255,255,255,0.2)';
    ctx.lineWidth = sel ? 3 : 1;
    ctx.stroke();
    // Car swatch drawn as a mini car.
    const fake = { x: r.x + 52, y: r.y + 55, angle: 0, steerVisual: 0 };
    drawCar(ctx, fake, car.color, car.dark, car.body, false, null);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 19px system-ui, sans-serif';
    ctx.fillText(car.name, r.x + 96, r.y + 34);
    ctx.fillStyle = '#9fb2c8';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText(car.desc, r.x + 96, r.y + 58);
    ctx.fillText(`${Math.round(car.topSpeed * 0.35)} km/h · Grip ${'●'.repeat(Math.round(car.grip))} · Drift ${'●'.repeat(Math.round(car.drift * 5))}`, r.x + 96, r.y + 84);
  }

  // Start button.
  const hover = input.mouse.x >= W / 2 - 130 && input.mouse.x <= W / 2 + 130
    && input.mouse.y >= 640 && input.mouse.y <= 700;
  ctx.fillStyle = hover ? '#ffd94d' : '#ff4d3d';
  ctx.beginPath(); ctx.roundRect(W / 2 - 130, 640, 260, 56, 12); ctx.fill();
  ctx.fillStyle = '#14100a';
  ctx.textAlign = 'center';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.fillText('START RACE  ▶', W / 2, 677);
}

function wrapText(text, x, y, maxW, lh) {
  const words = text.split(' ');
  let line = '';
  let yy = y;
  for (const word of words) {
    const test = line ? line + ' ' + word : word;
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, x, yy);
      line = word;
      yy += lh;
    } else line = test;
  }
  ctx.fillText(line, x, yy);
}

// ---- results ----
function resultsClick(x, y) {
  if (x >= W / 2 - 280 && x <= W / 2 - 20 && y >= 600 && y <= 652) return 'again';
  if (x >= W / 2 + 20 && x <= W / 2 + 280 && y >= 600 && y <= 652) return 'menu';
  return null;
}

function drawResults() {
  ctx.fillStyle = 'rgba(8,10,24,0.66)';
  ctx.fillRect(0, 0, W, H);
  panel(W / 2 - 330, 60, 660, 600);
  ctx.textAlign = 'center';
  const playerRow = game.results.find((r) => r.isPlayer);
  ctx.fillStyle = '#ffd94d';
  ctx.font = 'bold 40px system-ui, sans-serif';
  ctx.fillText(playerRow && playerRow.pos === 1 ? '🏆 YOU WIN!' : `P${playerRow ? playerRow.pos : '?'} — RACE COMPLETE`, W / 2, 122);
  ctx.fillStyle = '#c8d4e0';
  ctx.font = '17px system-ui, sans-serif';
  ctx.fillText(`${TRACKS[game.trackIndex].name} · ${CARS[game.carIndex].name} · 3 laps`, W / 2, 152);

  // Table header.
  ctx.textAlign = 'left';
  ctx.fillStyle = '#8fa3b5';
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.fillText('POS', W / 2 - 290, 196);
  ctx.fillText('DRIVER', W / 2 - 220, 196);
  ctx.fillText('BEST LAP', W / 2 + 40, 196);
  ctx.fillText('TOTAL / GAP', W / 2 + 170, 196);
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath(); ctx.moveTo(W / 2 - 290, 206); ctx.lineTo(W / 2 + 290, 206); ctx.stroke();

  const winnerTotal = game.results[0].total;
  game.results.forEach((r, i) => {
    const y = 236 + i * 44;
    if (r.isPlayer) {
      ctx.fillStyle = 'rgba(255,217,77,0.14)';
      ctx.fillRect(W / 2 - 300, y - 26, 600, 38);
    }
    ctx.fillStyle = r.pos === 1 ? '#ffd94d' : '#fff';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.fillText(`P${r.pos}`, W / 2 - 290, y);
    ctx.fillStyle = r.color;
    ctx.beginPath(); ctx.arc(W / 2 - 206, y - 7, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(r.name + (r.isPlayer && r.name !== 'YOU' ? '  (YOU)' : ''), W / 2 - 188, y);
    ctx.fillStyle = '#c8d4e0';
    ctx.font = '17px system-ui, sans-serif';
    ctx.fillText(formatTime(r.best), W / 2 + 40, y);
    ctx.fillText(r.total ? formatTime(r.total) : (winnerTotal ? '+' + formatTime((game.raceMs) - winnerTotal) : 'DNF'), W / 2 + 170, y);
  });

  // Buttons.
  ctx.fillStyle = '#ff4d3d';
  ctx.beginPath(); ctx.roundRect(W / 2 - 280, 600, 260, 52, 10); ctx.fill();
  ctx.fillStyle = '#14100a';
  ctx.textAlign = 'center';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText('RACE AGAIN (R)', W / 2 - 150, 633);
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath(); ctx.roundRect(W / 2 + 20, 600, 260, 52, 10); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.fillText('CHANGE TRACK (Esc)', W / 2 + 150, 633);
}

function drawPaused() {
  ctx.fillStyle = 'rgba(8,10,24,0.6)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 52px system-ui, sans-serif';
  ctx.fillText('PAUSED', W / 2, H / 2 - 20);
  ctx.fillStyle = '#c8d4e0';
  ctx.font = '19px system-ui, sans-serif';
  ctx.fillText('P / Esc to resume · R to restart the race', W / 2, H / 2 + 24);
}

// ---- screenshot staging ----
// ?shot=race stages a mid-race battle; ?shot=finish stages the final lap so
// the results screen appears; ?shot=countdown stages the start lights.
function stageShot() {
  if (!SHOT) return;
  if (SHOT === 'menu') return;
  if (SHOT === 'countdown') {
    startRace();
    return;
  }
  startRace();
  // Skip the countdown and place the field part-way through the race.
  game.state = 'racing';
  game.raceMs = SHOT === 'race' ? 95000 : 165000;
  const L = game.track.length;
  const base = SHOT === 'race' ? L * 1.35 : L * 2.82;
  game.cars.forEach((c, i) => {
    const along = (base + (5 - i) * 55) % L;
    const p = pointAt(game.track, along);
    c.x = p.x;
    c.y = p.y;
    c.angle = p.angle;
    c.speed = 420 + i * 12;
    c.velX = Math.cos(p.angle) * c.speed;
    c.velY = Math.sin(p.angle) * c.speed;
    c.raceDist = base + (5 - i) * 55;
    c.prevDist = c.raceDist;
    c.along = along;
    c.lap = Math.floor(c.raceDist / L) + 1;
    c.lapStartMs = game.raceMs - 45000;
    c.bestLapMs = 52000 + i * 900;
    c.lastLapMs = 54000 + i * 700;
  });
  // Keep the player mid-pack for a busy shot — P3 for the finish table.
  const p = game.player;
  p.raceDist = SHOT === 'finish' ? base + 200 : base + 110;
  const pp = pointAt(game.track, p.raceDist % L);
  p.x = pp.x; p.y = pp.y; p.angle = pp.angle;
  p.along = p.raceDist % L;
  p.prevDist = p.raceDist;
  game.camX = p.x;
  game.camY = p.y;
  // The finish shot stages the results table itself: the field has crossed
  // the line in race order, the player P3.
  if (SHOT === 'finish') {
    const ranked = [...game.cars].sort((a, b) => b.raceDist - a.raceDist);
    ranked.forEach((c, i) => {
      c.finished = true;
      c.finishMs = 170000 + i * 2400;
      c.lap = 3;
      c.lapTimes = [56000, 55000, 54000];
      c.bestLapMs = 54000 + i * 300;
      c.lastLapMs = 54500 + i * 300;
    });
    game.raceMs = 178500;
    game.message = null;
    finishRace();
  }
}

// ---- boot + loop ----
loadTrack(0);
stageShot();

// Debug hook: lets a play-test read the live race state (state, lap, raceMs).
window.__emberline = game;

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  draw();
  input.endFrame();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
