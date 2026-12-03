// physics.js — arcade car physics: throttle, braking, steering that bites
// harder at speed, handbrake drift, off-track drag, and simple car-to-car
// bumps. Speeds are world units per second; 1 unit ≈ 0.35 km/h on the HUD.

export function createCar(spec, x, y, angle) {
  return {
    spec,
    x, y,
    angle, // heading, radians
    speed: 0, // forward speed along heading (signed)
    velX: 0, velY: 0,
    drift: 0, // 0 = gripped, 1 = sliding
    offTrack: false,
    steerVisual: 0,
    skid: 0, // how hard the tyres are sliding, 0..1 (for smoke + sound)
    scrape: 0, // wall-scrape flash timer
    progress: 0, // distance along the track, for race position
    lap: 1,
    lapStart: 0,
    lastLapMs: null,
    bestLapMs: null,
    finished: false,
    finishMs: null,
    wrongWay: false,
  };
}

// One physics step. `drive` is { throttle 0..1, brake 0..1, steer -1..1,
// handbrake bool }. `onRoad` says whether the car is on asphalt.
export function stepCar(car, drive, onRoad, dt) {
  const s = car.spec;
  const grip = onRoad ? 1 : 0.45;

  // --- longitudinal ---
  let accel = 0;
  if (drive.throttle > 0) accel += s.accel * drive.throttle * grip;
  if (drive.brake > 0) accel -= (drive.brake > 0.5 ? 900 : 520) * drive.brake;
  if (drive.handbrake) accel -= 260;
  // Drag grows with speed; off-track adds rolling drag.
  const drag = 0.00042 * car.speed * Math.abs(car.speed) + (onRoad ? 18 : 150) * Math.sign(car.speed);
  car.speed += (accel - drag) * dt;
  const top = s.topSpeed * (onRoad ? 1 : s.topSpeed * 0 + 0.55);
  if (car.speed > top) car.speed = top;
  if (car.speed < -140) car.speed = -140;
  if (Math.abs(car.speed) < 4 && drive.throttle === 0) car.speed = 0;

  // --- steering: sharper at low speed, drifts when the handbrake is held ---
  const speedFactor = Math.min(1, Math.abs(car.speed) / 260);
  const steerAuthority = (2.6 - 1.3 * speedFactor) * (onRoad ? 1 : 0.6);
  const targetDrift = drive.handbrake && Math.abs(car.speed) > 120 ? 1 : 0;
  car.drift += (targetDrift - car.drift) * Math.min(1, dt * 6);
  const effectiveGrip = s.grip * (1 - car.drift * (1 - s.drift)) * grip;
  car.angle += drive.steer * steerAuthority * speedFactor * Math.sign(car.speed || 1) * dt
    * (1 + car.drift * 0.35);
  car.steerVisual += (drive.steer - car.steerVisual) * Math.min(1, dt * 10);

  // --- velocity follows the heading, with drift lagging behind ---
  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  const wantX = fx * car.speed;
  const wantY = fy * car.speed;
  const blend = Math.min(1, effectiveGrip * dt);
  car.velX += (wantX - car.velX) * blend;
  car.velY += (wantY - car.velY) * blend;
  car.x += car.velX * dt;
  car.y += car.velY * dt;

  // Skid amount: sideways velocity vs forward velocity.
  const fwd = car.velX * fx + car.velY * fy;
  const side = Math.abs(-car.velX * fy + car.velY * fx);
  car.skid = Math.min(1, side / 220 + car.drift * 0.6);
  if (car.scrape > 0) car.scrape -= dt;
}

// Soft push-apart when two cars overlap, plus a small speed exchange so a
// bump reads on screen and on the speedometer.
export function resolveCarCollision(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  const min = 44;
  if (d >= min || d === 0) return;
  const nx = dx / d;
  const ny = dy / d;
  const push = (min - d) / 2;
  a.x -= nx * push; a.y -= ny * push;
  b.x += nx * push; b.y += ny * push;
  const rel = (b.velX - a.velX) * nx + (b.velY - a.velY) * ny;
  if (rel < 0) {
    const j = -rel * 0.4;
    a.velX -= nx * j; a.velY -= ny * j;
    b.velX += nx * j; b.velY += ny * j;
    a.speed *= 0.97; b.speed *= 0.97;
    a.scrape = 0.25; b.scrape = 0.25;
  }
}

// Speed shown on the HUD, km/h.
export function speedKmh(car) {
  return Math.round(Math.hypot(car.velX, car.velY) * 0.35);
}
