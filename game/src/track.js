// track.js — turns a track's control points into a smooth, drivable circuit.
// Builds a densely sampled centreline (Catmull-Rom), measures its length, and
// answers the two questions the race needs every frame: where on the track is
// this car, and how far off the road is it?

// Catmull-Rom sample between p1 and p2, with p0 and p3 as neighbours.
function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

// Build the sampled centreline for a track definition. Returns points (every
// ~8 world units), cumulative distances and the total length, plus a spatial
// grid so nearest-point lookups stay cheap.
export function buildTrack(def) {
  const pts = def.points;
  const n = pts.length;
  const samples = [];
  const perSegment = 24;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    for (let j = 0; j < perSegment; j++) {
      samples.push(catmullRom(p0, p1, p2, p3, j / perSegment));
    }
  }
  const cum = [0];
  for (let i = 1; i <= samples.length; i++) {
    const a = samples[i - 1];
    const b = samples[i % samples.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const length = cum[samples.length];
  // Bounding box, for the minimap and the scenery scatter.
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of samples) {
    minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
    minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]);
  }
  // Spatial grid: cell 128, each cell lists sample indices near it.
  const cell = 128;
  const grid = new Map();
  const key = (cx, cy) => cx + ':' + cy;
  samples.forEach((p, i) => {
    const k = key(Math.floor(p[0] / cell), Math.floor(p[1] / cell));
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(i);
  });
  return { def, samples, cum, length, minX, minY, maxX, maxY, cell, grid, key };
}

// Nearest centreline sample to (x, y). Returns { index, dist, along } where
// along is the distance along the track and dist the lateral offset.
export function nearestOnTrack(track, x, y) {
  const cx = Math.floor(x / track.cell);
  const cy = Math.floor(y / track.cell);
  let best = -1;
  let bestD = Infinity;
  for (let gx = cx - 1; gx <= cx + 1; gx++) {
    for (let gy = cy - 1; gy <= cy + 1; gy++) {
      const list = track.grid.get(track.key(gx, gy));
      if (!list) continue;
      for (const i of list) {
        const p = track.samples[i];
        const dx = p[0] - x;
        const dy = p[1] - y;
        const d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; best = i; }
      }
    }
  }
  if (best < 0) return { index: 0, dist: 1e9, along: 0 };
  // Refine: project onto the segment best -> best+1 for a smooth `along`.
  const n = track.samples.length;
  const a = track.samples[best];
  const b = track.samples[(best + 1) % n];
  const abx = b[0] - a[0];
  const aby = b[1] - a[1];
  const len2 = abx * abx + aby * aby || 1;
  let t = ((x - a[0]) * abx + (y - a[1]) * aby) / len2;
  t = Math.max(0, Math.min(1, t));
  const px = a[0] + abx * t;
  const py = a[1] + aby * t;
  const along = (track.cum[best] + Math.hypot(px - a[0], py - a[1])) % track.length;
  return { index: best, dist: Math.hypot(x - px, y - py), along };
}

// Point on the centreline `ahead` world units past distance `along`, plus the
// track direction there (unit vector). Used by the AI and the start grid.
export function pointAt(track, along, ahead = 0) {
  const n = track.samples.length;
  let s = ((along + ahead) % track.length + track.length) % track.length;
  // Binary search the cumulative table.
  let lo = 0;
  let hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (track.cum[mid] < s) lo = mid + 1; else hi = mid;
  }
  const i = Math.max(0, lo - 1);
  const segLen = track.cum[i + 1] - track.cum[i] || 1;
  const t = (s - track.cum[i]) / segLen;
  const a = track.samples[i];
  const b = track.samples[(i + 1) % n];
  const x = a[0] + (b[0] - a[0]) * t;
  const y = a[1] + (b[1] - a[1]) * t;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dl = Math.hypot(dx, dy) || 1;
  return { x, y, dirX: dx / dl, dirY: dy / dl, angle: Math.atan2(dy, dx) };
}

// Curvature ahead of `along`: positive = turning left. The AI brakes for it.
export function curvatureAhead(track, along, ahead) {
  const a = pointAt(track, along, ahead * 0.4);
  const b = pointAt(track, along, ahead);
  let d = b.angle - a.angle;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d / Math.max(1, ahead * 0.6);
}
