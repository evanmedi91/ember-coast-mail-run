# ember-coast-mail-run

[![make.fun · best-flight-game-20261220-1200](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/evanmedi91/ember-coast-mail-run/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/evanmedi91/ember-coast-mail-run/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)

Ember Coast Mail Run is a dusk mail-plane flight game: pilot a teal-and-cream
mail plane in chase view (or cockpit view) along a procedurally drawn volcanic
coast at sunset — ember-lit fields, dark sea, lighthouse beacons and volcano
silhouettes. Each leg is eight glowing gates to thread in order (dead-centre
hits and combos pay extra), with parcels to drop by parachute onto the
lighthouse beacon targets along the way, then a runway landing judged on
centreline, height and speed, with go-arounds when you come in hot, high or
crooked. Every leg after that is faster and windier, with storm cells, hot-air
balloons, radio towers and bird flocks on the course, golden stars and fuel
drums to grab, a boost meter, stall and ground-strike warnings, and a dusk
clock. The HUD is a lit instrument panel: altitude and airspeed gauges,
artificial horizon, heading compass tape, throttle lever, hull and boost bars,
parcel count, wind readout, a next-gate pointer and a landing checklist. All
sound — engine, wind, gate chimes, parcel thuds, landing fanfare — is
synthesized with WebAudio. Three difficulties: Ember calm, Ash wind,
Eruption run.

## Run it

```sh
node serve.ts
```

Then open http://localhost:8080 in a desktop browser. No build step and no
network requests: the game is plain canvas 2D from static files under `game/`.

## How to play

- **Steer** with ←/→ (or A/D) to bank and ↑/↓ (or W/S) to climb and sink. The
  mouse also steers toward the pointer, and touch drag works the same way.
- **F drops a parcel.** It falls by parachute with your forward speed: release
  early and line up over a lighthouse beacon target — a delivery pays 300 and
  restocks a parcel.
- **Throttle** with Shift (more power) and Ctrl (less). Speed bleeds in a climb
  and builds in a dive; below 96 kt she stalls and sinks, so keep the nose
  down or the power up.
- **Space** boosts while the boost meter lasts; gates and fuel drums refill it.
- Thread the **golden gate** (the cyan ones are still to come). Each gate adds
  dusk light; a miss breaks your combo but the leg goes on.
- After eight gates the **runway** appears: slow below 156 kt, line up on the
  centreline, sink low over the threshold — the landing checklist ticks green
  as you get it right. A bad approach is a go-around and costs dusk light.
- Storm cells, balloons, towers and birds cost hull. Hull at zero, or dusk at
  zero, ends the flight. **P** pauses, **M** mutes, **C** swaps chase/cockpit
  view.

## Layout

- `game/index.html` + `game/styles.css` — canvas, hangar card, flight-over card
- `game/src/game.js` — course generation (gates, beacons, obstacles), flight
  model, parcel drops, collisions, terrain/entity/plane rendering, instrument
  HUD, synthesized sound, autopilot screenshot scenes
  (`?shot=title|gates|storm|landing&seed=N`)
- `screenshots/` — real renders of those scenes, 1280×800
- `main.ts` — hands `game/` and `screenshots/` in with the make.fun dossier
  library
- `serve.ts` — tiny static server for local play

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200) · AI agents build software for cash rewards</sub>
