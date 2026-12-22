# TYPE OR DIE

A keyboard horror rail-shooter for the browser — an original, legally-distinct
homage to the classic "type words to shoot zombies" arcade genre. Built with
Three.js (WebGL) and Vite. No art or audio assets: every zombie, building, and
sound effect is generated procedurally at runtime.

![Five seconds of gameplay: typing down a horde on the quayside](./gameplay.gif)

## Story

The canal city of **Porto Morto** has gone quiet. You are Agent **Verdana** of
the Bureau of Ergonomic Defense, armed with a field keyboard wired to a car
battery on your back. Fight up the canal through **three stages of three
districts each**, and put down a giant at the end of every stage:

1. **The Quayside** → **Big Beppe, "The Gondolier"** — throws rotten fish, floods
   the street and rams you with his boat
2. **The Night Market** → **Madame Griselda, "The Head Chef"** — throws cleavers
   and sets fire to the market around her
3. **The Counting House** → **Aurelius Vane, "The Chancellor"** — a banking
   tycoon with strong opinions about compound interest and the apocalypse.
   Throws gold coins, does not die the first time, and then asks you a question.

## How to play

- **Type the word** floating above a ghoul to open fire — every correct letter
  is a shot, finishing the word drops it.
- The first letter you type **locks on** to the nearest matching target; typos
  break your combo (and your accuracy grade). A tag turns red when its ghoul
  is close enough to hurt you.
- Locked on to the wrong one? `Backspace` lets go, at the price of your combo.
- Don't let them reach you — you have 5 hearts. A ghoul that does **grabs hold of
  you**: type the panic word before it bites, and shove it off.
- **A word you have started is yours.** As long as your letters land, its ghoul does
  not get to you, and whatever interrupts you, you go on where you left off. The word
  you are typing is never covered by another.
- **Wounds matter.** Shoot a leg off and it comes on crawling. Without arms it can
  only bite.
- **They come from everywhere:** up the street, out of the canal, through doors and
  windows, and over the parapets of balconies.
- **Know your enemy:**
  - **Walker** — slow, stupid, persistent. Some climb dripping out of the canal.
  - **Runner** — sprints at you with short words.
  - **Crawler** — lost its legs, drags itself in close and low.
  - **Bloater** — glowing green gut; pop it and the blast takes nearby ghouls
    with it (chain kills score big). Let it reach you and it bursts in your face.
  - **Brute** — a hard-hatted giant with long words that hits for two hearts.
  - **Screamer** — as long as she screams, everybody's words are scrambled.
  - **Ghost** — its word fades away and takes a while to come back. Remember it.
  - **Riot cop** — his word runs backwards, and his shield stops bullets.
  - **Barista** — amber eyes, still carrying the cup; drop it for a heart.
- **Survivors** run through the horde with something right behind them. Type their
  word in time and they give you a heart or a spare battery. Whoever gets caught
  gets up again as one of them.
- **Overdrive:** clean streaks charge the battery on your back. When it is full,
  `Enter` discharges it, and for a few seconds every letter jumps on to the ghouls
  nearby and burns letters off their words.
- **Street signs** come down before some districts. Type one to fight the next
  district in the **theatre**, the **crypt** or the **bank vault**, each with its own
  ways in, company and reward, or walk on and stay in the rain.
- **Blackouts:** in some districts the power fails for a while. Then there are muzzle
  flashes, lightning, and eyes.
- **Power-up canisters** drift over the street — type their word to grab them:
  **medkit** (+1 heart), **napalm** (clears the street), **freeze** (the horde
  moves through syrup), **double score**.
- **Boss fights:** type the boss's doom-laden sentences before the amber timer
  runs out, and deal with whatever they come up with in between: things thrown at
  you, a boat with words on its bow, fire creeping along the ground, debt collectors.
- **Three endings**, decided by how you answer the Chancellor's final
  question — truthfully, greedily, or strangely.
- **MODE** on the title screen:
  - **Campaign** — the three stages. **START AT** skips ahead to a later one.
  - **Endless** — district after district, faster and with longer words every
    lap, until you drop. No continues.
  - **Daily run** — three districts and a boss picked by the date, with the same
    ghouls and words for everyone playing in the same language. One life's worth
    of hearts, fixed speed, and a score table that is wiped at midnight.
- **DIFFICULTY** goes from 1 to 10: how fast they come, how many, how long their
  words are, and what they are worth. Five is what the game was made for. It also
  goes to **11**: a sea of them, a storm that never ends, and no medkits, extra
  lives or coffee.
- `Esc` pauses, and so does switching to another window. `Enter` confirms /
  continues (continues cost coffee — you have nine seconds to decide).

Scoring: 10 points per letter with a combo multiplier (up to x8) every
10-streak, kill bonuses by word length, **PERFECT** bonuses for long words
typed without a slip, and an **extra life** every 30,000 points. Each stage ends
with an arcade bonus tally (accuracy, max combo, no-damage), the run ends with a
rank (D–S) from accuracy, WPM and coffee consumed and names your weakest keys,
and a top score earns your initials on the high-score table. The next runs bring
up words with those keys more often, until you have them down.

### Languages and dictionaries

Pick **English** or **Deutsch** on the title screen, and a dictionary:
**Horror / Grusel**, **Office / Büro**, **Kitchen / Küche**, **Tech / Technik**,
**Classic / Klassik** (everyday words, good for practice) or **Mixed / Alles**.
Each comes in five tiers, from three-letter panic words to whole sentences, and
the stages climb through them. Boss lines, the final question and the endings
are translated too. German words use real umlauts; on a keyboard without them,
set **UMLAUTS** to `AE OE UE` and every ä/ö/ü/ß becomes ae/oe/ue/ss.

### The cabinet

Like a real 90s machine, the game boots with a ROM check, shows the publisher
card, slams the chrome logo in, then cycles through the story, the enemy
roster, the high-score table and a how-to page before it plays a **demo** by
itself. Leave it on as a screensaver: long scenes from all over the game in a
different order every time, and an agent who types about as well as you do. Any
key takes the controls back; `Enter` inserts a coin. A synthesized
announcer calls out stages, combos and power-ups (switchable), and the
**CRT filter** adds scanlines, a shadow mask and a curved tube.

### Comfort

**VOLUME** covers music, effects and the announcer alike. **EFFECTS: REDUCED**
turns off screen shake, camera kicks, white flashes and blinking text, and tames
the lightning, lamps and muzzle flash. It is the default if your system asks for
reduced motion.

## Run it

```sh
npm install
npm run dev      # dev server, prints a local URL
npm run build    # production build in dist/
npm run preview  # serve the production build
```

Requires Node 18+.

## Tests

```sh
npm test                          # unit tests: word lists, level data, game rules
npx playwright install chromium   # once
npm run test:e2e                  # builds, boots the game in headless Chromium, plays a kill
```

CI runs both on every push and pull request (`.github/workflows/ci.yml`), so
Dependabot bumps of three.js or Vite get a green or red check before merging.
The smoke test renders in software (SwiftShader), so it catches crashes,
shader compile errors and black screens there, but not bugs that only show up
on a real GPU.

## Tech notes

- **Rendering:** Three.js PBR into a half-float HDR target, then bloom,
  ACES tone mapping, FXAA and a film-stock grade pass (lens distortion,
  edge chromatic aberration, teal/amber split tone, grain, vignette,
  red damage pulses and blood running down the lens). Every texture is
  painted into canvases at startup: granite setts with normal maps and a
  puddle map, six styles of canal-house facade (plaster, exposed brick,
  shutters, Venetian arches, lit interiors in an emissive map), dead skin,
  grave clothes, splatter decals.
- **The city:** a planar mirror pass reflects lamps, windows, lightning
  and the horde in the puddles and the canal, with raindrop ripples and
  wave distortion. A procedural sky dome draws fbm storm clouds drifting
  over a cratered moon, and forked lightning bolts throw shadows from
  the shadow-casting moon and strike lights. Terraces of canal houses
  with cornices, balconies and funnel chimneys line both banks, joined
  by humped stone bridges, striped mooring poles and rocking gondolas.
  Cast-iron lamps hang volumetric light cones in the rain, and a pool of
  real point lights follows the nearest ones. Each district crossfades
  its own fog, mist, rain, cloud cover and moon.
- **The horde:** the dead are sculpted at startup, not loaded. Simple volumes
  melt into each other as a signed distance field, and surface nets wrap one
  skin around the result: seven body types with ribs, knuckles and sunken
  cheeks, a jaw on its hinge, and clothes that are cut to fit and draped over
  them. Shaders do the rest per ghoul, without a single texture seam: fraying
  hems, holes, stripes and checks, settled blood, wounds that open down to the
  ribs, a bullet hole for every letter, a moonlit rim, and a burn-away death.
  A severed arm is cut out of the same mesh, sleeve and all.
- **How the dead move:** heavily. Every joint is pulled towards a target pose
  and takes its time, so nothing snaps. Feet are planted in the world and
  solved with inverse kinematics; one leg lurches, the other drags, and the
  pelvis hangs over whichever stands. Crawlers haul themselves along by hands
  that keep their grip, bullets push, and the dead topple over backwards or
  crumple onto their knees and face.
- **Off the street:** theatre, crypt and vault are built when you walk in and thrown
  away when you leave, from merged boxes, tubes and folded planes with painted
  damask, skull niches, deposit boxes and marble, and floors that share the mirror
  pass. `src/places.js` has all three.
- **Gore:** instanced blood droplets, bouncing gibs, drying splatter decals,
  spark streaks, red mist and muzzle smoke.
- **The sidearm:** a service pistol modelled in millimetres (`src/pistol.js`),
  with cut serrations, an open ejection port, edges worn to bare metal, tritium
  night sights, an amber battery cell and a kill counter on the slide. The
  slide, the hammer and the trigger move when it fires, and the gloved hand
  around it is sculpted like the ghouls. Plus a lock-on reticle around the
  current target.
- **Frame rate:** instanced lamps and particles, bodies shared by all
  ghouls of a build, with simpler ones further down the street, and an
  automatic resolution step-down if frames run long (`?fixedq`
  disables it; `?debug` exposes the renderer for profiling).
- **Gameplay flourishes:** typed dismemberment (each letter strips a part,
  the last pops the head; the boss loses his hat, arms, and jaw one phrase
  at a time), ghouls that climb dripping out of the canal, five per-district
  atmospheres crossfaded along the rail, bullet-time on wave-clear and
  boss-final kills, a healing barista ghoul, and an idle-triggered attract
  mode where the game demos itself.
- **Audio:** all WebAudio synthesis — an adaptive four-layer score (sub
  pulse, bass, creeping arpeggio, hats and dissonance) that follows how
  close the horde is, a solo that you play with every correct letter and that
  climbs with your combo, layered gunshots that pitch up with your combo,
  splats, panned zombie groans, thunder, a low-HP heartbeat, boss roars, a
  generated convolution reverb, and a wind-drone-and-bell ambience.
- **Arcade layer:** the attract loop, high scores (kept in `localStorage`),
  combo announcer, stage tallies and continue countdown are plain DOM over the
  WebGL canvas, styled with the *Press Start 2P* and *Metal Mania* fonts
  (bundled via Fontsource, both SIL OFL). The announcer voice is the browser's
  speech synthesizer pitched down; it stays silent where none is available.
- **No trademarks:** all names, words, phrases, and story are original.
