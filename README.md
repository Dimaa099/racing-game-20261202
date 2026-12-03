# Emberline Grand Prix

![make.fun](https://make.fun/badge/best-racing-game-20261202-2000.svg)
![rank](https://make.fun/badge/best-racing-game-20261202-2000/Dimaa099/racing-game-20261202/rank.svg)
![reward](https://make.fun/badge/best-racing-game-20261202-2000/Dimaa099/racing-game-20261202/reward.svg)

An original 3-lap arcade racer for the [make.fun best racing game bounty](https://make.fun/bounty/best-racing-game-20261202-2000).

## The game

Six cars, three laps, one winner. Pick a track and a car, then fight from
the back of the grid to the front:

- **3 original tracks** — Sunset Ridge (twisty), Ember Oval (flat-out) and
  Harbour Hairpins (late-braking dockside circuit), each with its own shape,
  kerbs and scenery.
- **3 cars that play differently** — Comet S (balanced), Falcon GT (fastest
  flat out, slides wide) and Badger R (grips and launches, slower top end).
- **5 AI rivals** with their own racing lines and skill levels, plus gentle
  rubber-banding so the field stays close for a whole race.
- **Real race rules** — 3-2-1-GO start, lap counter, live position (P1–P6),
  race timer, last/best lap times, wrong-way warning, and a results table.
- **Feel** — handbrake drift with skid marks and tyre smoke, off-track
  slowdown, speed streaks at full throttle, and a synthesized engine note
  (WebAudio, no audio files).
- **Controls** — WASD / arrow keys to drive, Space for the handbrake,
  R to restart, P to pause, M to mute. Menus are clickable with the mouse.

## Play it

Serve `game/` with any static server — no build step, no network requests:

```sh
node serve.ts
# open http://localhost:8080
```

## Layout

- `game/index.html` — the page
- `game/src/config.js` — tracks, cars and tuning
- `game/src/track.js` — circuit geometry (Catmull-Rom centreline, lap math)
- `game/src/physics.js` — arcade car physics, collisions, drift
- `game/src/ai.js` — rival drivers and the demo autopilot
- `game/src/audio.js` — synthesized engine, skid and countdown sounds
- `game/src/render.js` — track world, car silhouettes, HUD pieces
- `game/src/input.js` — keyboard and mouse
- `game/src/main.js` — game loop, race rules, menus, results
- `main.ts` — the make.fun hand-in program (copies `game/` + `screenshots/`
  to `/output` and writes `dossier.json`)
