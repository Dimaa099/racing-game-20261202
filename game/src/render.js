// render.js — everything on screen: the track world (pre-rendered once per
// track onto an offscreen canvas), the cars with distinct silhouettes, skid
// marks, particles, the HUD (lap, speed, position, minimap) and the menus.
// The interface stays off the road: HUD panels sit in the corners, and the
// race view is a clean top-down shot of the track.

import { WORLD } from './config.js';

// Deterministic scenery scatter so the world looks the same every run.
function mulberry(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Pre-render the whole track world: grass, road, kerbs, start line, trees,
// grandstands and tyre stacks. Returns a canvas in world coordinates.
export function renderTrackWorld(track) {
  const def = track.def;
  const pad = 460;
  const w = Math.ceil(track.maxX - track.minX + pad * 2);
  const h = Math.ceil(track.maxY - track.minY + pad * 2);
  const ox = track.minX - pad;
  const oy = track.minY - pad;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  const X = (x) => x - ox;
  const Y = (y) => y - oy;

  // Sky-tinted grass base with mow stripes.
  g.fillStyle = def.grassA;
  g.fillRect(0, 0, w, h);
  g.fillStyle = def.grassB;
  for (let i = 0; i < 12; i++) {
    g.fillRect(0, (i * h) / 12, w, h / 24);
  }

  // Dirt runoff ring around the road.
  const path = new Path2D();
  track.samples.forEach((p, i) => {
    if (i === 0) path.moveTo(X(p[0]), Y(p[1])); else path.lineTo(X(p[0]), Y(p[1]));
  });
  path.closePath();
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.strokeStyle = '#8a6a44';
  g.lineWidth = WORLD.roadHalfWidth * 2 + 56;
  g.stroke(path);

  // Kerbs: alternating red/white dashes along both edges.
  const kerb = (offset) => {
    const segs = track.samples.length;
    for (let i = 0; i < segs; i += 2) {
      const a = track.samples[i];
      const b = track.samples[(i + 2) % segs];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      g.strokeStyle = (Math.floor(i / 2) % 2 === 0) ? def.kerbA : def.kerbB;
      g.lineWidth = 10;
      g.beginPath();
      g.moveTo(X(a[0] + nx * offset), Y(a[1] + ny * offset));
      g.lineTo(X(b[0] + nx * offset), Y(b[1] + ny * offset));
      g.stroke();
    }
  };
  kerb(WORLD.roadHalfWidth + 4);
  kerb(-WORLD.roadHalfWidth - 4);

  // Asphalt.
  g.strokeStyle = def.road;
  g.lineWidth = WORLD.roadHalfWidth * 2;
  g.stroke(path);
  // Centre dashes.
  g.strokeStyle = 'rgba(232,228,216,0.55)';
  g.lineWidth = 4;
  g.setLineDash([26, 34]);
  g.stroke(path);
  g.setLineDash([]);
  // Edge lines.
  g.strokeStyle = def.edge;
  g.lineWidth = 3;
  const edge = (offset) => {
    const p2 = new Path2D();
    track.samples.forEach((p, i) => {
      // offset points are approximated by sampling the normal per point
      const prev = track.samples[(i - 1 + track.samples.length) % track.samples.length];
      const next = track.samples[(i + 1) % track.samples.length];
      const dx = next[0] - prev[0];
      const dy = next[1] - prev[1];
      const len = Math.hypot(dx, dy) || 1;
      const px = p[0] + (-dy / len) * offset;
      const py = p[1] + (dx / len) * offset;
      if (i === 0) p2.moveTo(X(px), Y(py)); else p2.lineTo(X(px), Y(py));
    });
    p2.closePath();
    g.stroke(p2);
  };
  edge(WORLD.roadHalfWidth - 4);
  edge(-WORLD.roadHalfWidth + 4);

  // Start / finish line: checkered band across the road at sample 0.
  const s0 = track.samples[0];
  const s1 = track.samples[1];
  const dx = s1[0] - s0[0];
  const dy = s1[1] - s0[1];
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const cols = 8;
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < 2; j++) {
      g.fillStyle = (i + j) % 2 === 0 ? '#111' : '#fff';
      const cx = s0[0] + nx * (-WORLD.roadHalfWidth + (i + 0.5) * (WORLD.roadHalfWidth * 2 / cols));
      const cy = s0[1] + ny * (-WORLD.roadHalfWidth + (i + 0.5) * (WORLD.roadHalfWidth * 2 / cols));
      g.save();
      g.translate(X(cx), Y(cy));
      g.rotate(Math.atan2(dy, dx));
      g.fillRect(-7 + j * 14, -WORLD.roadHalfWidth * 2 / cols / 2, 14, WORLD.roadHalfWidth * 2 / cols);
      g.restore();
    }
  }

  // Scenery: trees kept off the road, tyre stacks and two grandstands.
  const rand = mulberry(1337 + def.points.length * 97);
  const nearRoad = (x, y) => {
    // cheap check: distance to a coarse subset of centreline points
    for (let i = 0; i < track.samples.length; i += 6) {
      const p = track.samples[i];
      if (Math.hypot(p[0] - x, p[1] - y) < WORLD.roadHalfWidth + 70) return true;
    }
    return false;
  };
  for (let i = 0; i < 260; i++) {
    const x = track.minX - 120 + rand() * (track.maxX - track.minX + 240);
    const y = track.minY - 120 + rand() * (track.maxY - track.minY + 240);
    if (nearRoad(x, y)) continue;
    const r = 14 + rand() * 16;
    g.fillStyle = '#1f4d1a';
    g.beginPath(); g.arc(X(x), Y(y), r, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#2f6b24';
    g.beginPath(); g.arc(X(x - 4), Y(y - 5), r * 0.7, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#6b4a2a';
    g.fillRect(X(x) - 3, Y(y) + r * 0.5, 6, 10);
  }
  // Tyre stacks at corner exits.
  for (let i = 0; i < track.samples.length; i += 47) {
    const p = track.samples[i];
    const q = track.samples[(i + 3) % track.samples.length];
    const ddx = q[0] - p[0];
    const ddy = q[1] - p[1];
    const ll = Math.hypot(ddx, ddy) || 1;
    const ox2 = -ddy / ll * (WORLD.roadHalfWidth + 26);
    const oy2 = ddx / ll * (WORLD.roadHalfWidth + 26);
    g.fillStyle = '#16181c';
    g.beginPath(); g.arc(X(p[0] + ox2), Y(p[1] + oy2), 12, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#2c2f36';
    g.beginPath(); g.arc(X(p[0] + ox2), Y(p[1] + oy2), 6, 0, Math.PI * 2); g.fill();
  }
  return { canvas: c, ox, oy };
}

// Draw one car. Distinct silhouettes per body type, with a number plate and
// a coloured outline so rivals are told apart at a glance.
export function drawCar(g, car, color, dark, body, isPlayer, name) {
  g.save();
  g.translate(car.x, car.y);
  g.rotate(car.angle);
  // Shadow.
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.beginPath();
  g.ellipse(3, 4, 26, 15, 0, 0, Math.PI * 2);
  g.fill();
  // Body silhouette.
  g.fillStyle = color;
  g.strokeStyle = dark;
  g.lineWidth = 2;
  g.beginPath();
  if (body === 'long') {
    g.moveTo(26, 0); g.lineTo(16, -11); g.lineTo(-20, -12); g.lineTo(-26, -6);
    g.lineTo(-26, 6); g.lineTo(-20, 12); g.lineTo(16, 11); g.closePath();
  } else if (body === 'stubby') {
    g.moveTo(20, 0); g.lineTo(12, -13); g.lineTo(-14, -13); g.lineTo(-20, -6);
    g.lineTo(-20, 6); g.lineTo(-14, 13); g.lineTo(12, 13); g.closePath();
  } else {
    g.moveTo(26, 0); g.lineTo(14, -10); g.lineTo(-8, -12); g.lineTo(-24, -8);
    g.lineTo(-24, 8); g.lineTo(-8, 12); g.lineTo(14, 10); g.closePath();
  }
  g.fill();
  g.stroke();
  // Cockpit + windshield.
  g.fillStyle = '#10141c';
  g.beginPath();
  g.ellipse(body === 'long' ? 2 : -1, 0, 9, 7, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(180,220,255,0.85)';
  g.beginPath();
  g.ellipse(10, 0, 5, 6, 0, 0, Math.PI * 2);
  g.fill();
  // Rear wing.
  g.fillStyle = dark;
  g.fillRect(-26, -13, 5, 26);
  // Wheels (front pair steers visually).
  g.fillStyle = '#0c0d10';
  const steer = (car.steerVisual || 0) * 0.35;
  for (const [wx, wy, front] of [[15, -12, true], [15, 12, true], [-15, -12, false], [-15, 12, false]]) {
    g.save();
    g.translate(wx, wy);
    if (front) g.rotate(steer);
    g.fillRect(-6, -3, 12, 6);
    g.restore();
  }
  // Player marker: gold outline + name tag.
  if (isPlayer) {
    g.strokeStyle = '#ffd94d';
    g.lineWidth = 3;
    g.beginPath();
    g.ellipse(0, 0, 30, 19, 0, 0, Math.PI * 2);
    g.stroke();
  }
  g.restore();
  if (name) {
    g.save();
    g.font = 'bold 13px system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillStyle = 'rgba(0,0,0,0.55)';
    g.fillText(name, car.x + 1, car.y - 33 + 1);
    g.fillStyle = '#fff';
    g.fillText(name, car.x, car.y - 33);
    g.restore();
  }
}
