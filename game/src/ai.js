// ai.js — the rival drivers. Each one chases a point ahead on the racing
// line, brakes for corners by their curvature, wobbles a little so no two
// rivals drive the same line, and rubber-bands gently: a rival far ahead of
// the player eases off, one far behind pushes, so the field stays close for
// a whole race instead of spreading out.

import { pointAt, curvatureAhead } from './track.js';

// Per-rival persistent state: racing line offset and a little noise.
export function createRivalBrain(rival, laneOffset) {
  return {
    rival,
    lane: laneOffset, // lateral offset from the centreline, world units
    wobble: Math.random() * Math.PI * 2,
    wobbleSpeed: 0.4 + Math.random() * 0.5,
    reaction: 0,
  };
}

// Decide throttle / brake / steering for one AI car this frame.
// `race` carries the track, the player car (for rubber-banding) and the clock.
export function driveAI(brain, car, track, race, dt) {
  const skill = brain.rival.skill;
  const speed = Math.abs(car.speed);
  const lookAhead = 90 + speed * 0.55;

  // Target point on the racing line, with a slow wobble so lines differ.
  brain.wobble += brain.wobbleSpeed * dt;
  const wobble = Math.sin(brain.wobble) * 8;
  const target = pointAt(track, car.along, lookAhead);
  // Offset the target sideways from the centreline.
  const px = -target.dirY;
  const py = target.dirX;
  const tx = target.x + px * (brain.lane + wobble);
  const ty = target.y + py * (brain.lane + wobble);

  // Steer toward the target.
  const desired = Math.atan2(ty - car.y, tx - car.x);
  let diff = desired - car.angle;
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff < -Math.PI) diff += 2 * Math.PI;
  const steer = Math.max(-1, Math.min(1, diff * 2.2));

  // Brake for the corner ahead: curvature now and a little further on.
  const curve = Math.abs(curvatureAhead(track, car.along, lookAhead));
  const curveFar = Math.abs(curvatureAhead(track, car.along, lookAhead + 160));
  const worst = Math.max(curve, curveFar * 0.8);
  // Corner speed the rival is willing to carry: tighter corner, slower.
  const cornerSpeed = 620 / (1 + worst * 900);
  const targetSpeed = Math.min(
    car.spec.topSpeed * (0.9 + skill * 0.1),
    cornerSpeed * (0.85 + skill * 0.25),
  );

  // Rubber-band: within ~600 world units of the player the rival's pace
  // bends toward the player's, keeping the field close.
  let pace = targetSpeed;
  if (race.player && race.player !== car) {
    const gap = race.player.raceDist - car.raceDist;
    if (gap > 500) pace *= 0.94; // player far behind: ease off
    else if (gap < -500) pace *= 1.06; // player far ahead: push
  }

  const throttle = speed < pace ? 1 : 0;
  const brake = speed > pace * 1.08 ? 0.9 : 0;
  return { throttle, brake, steer, handbrake: false };
}

// The demo autopilot: drives the player's car the same way, so the game can
// race itself for attract mode and for screenshots.
export function driveAutopilot(car, track, dt) {
  const fake = { rival: { skill: 0.85 }, lane: 0, wobble: 0, wobbleSpeed: 0.3 };
  return driveAI(fake, car, track, { player: null }, dt);
}
