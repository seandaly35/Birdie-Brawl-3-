# ⛳ Birdie Brawl

Real-time multiplayer golf for you and your friends. Create a private room, drop the link in your group chat, and everyone plays together from their own phone or computer. No app, no account.

## Classic 2D or Immersive 3D — the host decides

- **The host picks the gameplay view in the lobby**: *Classic 2D* (the original top-down game, unchanged) or *Immersive 3D*. It is a server-side room setting, so it applies to every player: late joiners, players who refresh or reconnect, and anyone joining from another device all get the host's choice. Regular players never see view controls and can't change it through settings, reconnecting or the socket API. The waiting room shows the chosen view to everyone. The host can change it until the round starts; then it is locked. If the host leaves, the new host gets the picker.
- **Same game, different camera.** Both views use the same courses, modes, 20-player rooms, Cup draft and team names, scoring, physics, wind, clubs, direction and power meters, Perfect Perfect, overswing, lies, putting and galleries. The server runs every shot exactly as before; the 3D view only draws it.
- **Immersive 3D** (three.js, loaded only when a room uses 3D; bundled in `public/vendor/three`, MIT licence):
  - a 3D course built from the real hole data, with terrain from the same height functions the physics uses, plus trees, hazards, walls, moving obstacles, grandstands and galleries
  - golfers with per-club swings (driver, woods, irons, wedges, chips and putts), timed so impact lands when the server launches the ball
  - the ball and its tracer follow the server-calculated path frame by frame; there are no canned flights
  - cameras: an address view behind your ball, ball-flight follow, 🎯 target inspection, a green view with slope arrows and contours (🔍), and an overview (🗺️). Drag, right-drag or two fingers to rotate; scroll or pinch to zoom; Q/E/R/T on a keyboard
  - a course map showing fairways, hazards, balls and the pin
  - optional **Low / High ball flight**, offered in 3D only. Low flies under the wind and runs out; High lands steeper and stops. Neither carries further than a stock shot.
- **Performance:** High, Medium and Low graphics settings (☰ menu), with automatic selection and automatic step-down if the frame rate sags. A device without WebGL, or one that struggles at Low, is warned in the lobby and gets an **Ask host for Classic 2D** button. The host gets a one-tap prompt, but only the host decides. During a round nobody can switch; a device with no WebGL at all keeps playing on the course map.
- Tests: `test/view3d.test.js`.

## Big rooms, shot shaping, putting & the Cup draft

- **Rooms hold up to 20 golfers** in every mode. The server enforces the limit and turns away the 21st. Leaderboards, result lists and scorecards switch to compact layouts and scroll on phones.
- **Shot shaping:** choose Straight (default), Draw or Fade before each swing. Draws and fades change the start line, curve, launch height, spin, landing and rollout, and how the shot reacts to crosswind. They mirror for left-handed golfers (set in the ☰ menu). Neither carries further than a straight shot, and a mistimed swing over- or under-cooks the shape.
- **Putting:** whether a ball drops depends on its pace and how close to centre it enters the hole. Well-paced putts that are slightly off centre fall. Firm, off-centre putts lip out and spin away rather than circling. Rammed putts run past and soft ones stop short.
- **Ryder Cup draft:** the server picks two random captains. Red picks first and the captains alternate until everyone is placed, so teams are even or one apart. Each captain then names their team, and the names appear throughout the Cup. A captain who drops gets a grace period to reconnect; the host can pick for them or appoint a new captain, and someone who leaves outright is replaced automatically. Two golfers skip the draft. With an odd number of golfers, the bigger team rests one golfer each round, in rotation.
- Tests: `test/lobby20-draft-shape-putt.test.js`.

## Shot physics & difficulty

- **Swing meter tiers:** PERFECT (about ±15 ms on an iron) → GREAT → GOOD → EARLY/LATE → POOR. Long clubs have tighter windows than wedges and putts. PERFECT power plus a PURE direction tap counts as a **PERFECT PERFECT**.
- **Overswing:** stopping past the ideal point never adds distance. It costs accuracy, contact and spin, and hooks or slices the ball. Severe overswings also lose distance. The meter shows "OVERSWING!", "LOST ACCURACY" and "POOR CONTACT".
- **Lies:** each lie changes distance, launch, spin, spray and rollout. The lies are tee, fairway, light rough (first cut), heavy rough, deep rough, greenside bunker, fairway bunker, pot bunker and plugged ball. Uphill, downhill, sidehill and tight lies also count. The panel above the clubs shows your lie.
- **Terrain:** fairways and rough have smooth, deterministic undulation (side slopes, crowns, hollows, raised or dished green complexes) that the ball reacts to. Greens keep their own contours, and tees are flat.
- **Wind:** wind acts as air drag relative to the ball. A headwind costs more than a tailwind gives, the crosswind push grows with ball speed and hang time, and gusts change during the flight. The aim guide shows the still-air landing, so you allow for the wind yourself.
- **Putting:** a ball drops only if it is slow enough for how centred it is. Firm putts lip out and run past, and soft ones stop short.
- **Natural variation:** the server adds a small, seeded variation to each shot, larger from bad lies and bad strikes. Every player sees the same server-computed shot.
- `test/difficulty.test.js` checks all of this. It also plays simulated golfers through full rounds, before and after the update, as a balance check.

## What's in the box

- **Real multiplayer.** A Node.js + Socket.IO server owns every room. Ball physics and scorekeeping run on the server, so nobody can cheat, and every device sees the same shot.
- **Rooms:** 5-letter codes and invite links (`/r/CODE`), 1–20 players, no sign-up. You can join late in a match. The host role passes to someone else if the host leaves.
- **Reconnects:** if you refresh, lose signal or switch apps, you go right back into your spot. A player who drops out never holds up the hole.
- **🏆 The Birdie Cup (team mode):** a Ryder Cup–style competition. When the host presses START CUP, two random captains draft their teams (Red picks first, then they alternate) and name them; then a team reveal. Each round uses a different format: Fourball (best ball), Foursomes (alternate shot, one shared ball), Scramble (teammates choose the best shot), Singles, Longest Drive, and a Closest to the Pin championship finale (always the last event). Chaos Cup adds Stroke Play and Team Knockout. Scoring is match play (win = 1 point, halve = ½), partners rotate between rounds, and a tied Cup goes to a sudden-death playoff. There's a live Cup scoreboard, team chat, power-ups for the trailing team, and an MVP with per-player win-loss-halve records. Works with 2–20 players; with an odd number the bigger team rests one golfer per round (rotating).
- **4 championship courses (real-world layouts):** Georgia Pines National (Augusta, GA), Pacific Cliffs Links (Monterey Peninsula, CA), Ponte Vedra Stadium Course (Ponte Vedra Beach, FL) and Fife Old Links (St Andrews, Scotland). Each is a full 18 holes, hand-built from public scorecards and hole guides; hole shapes are approximations, not surveys.
- **11 courses:** Tropical Paradise, Desert Dunes, Mountain Peaks, City Rooftops, Lakeside Isles, plus Coastal Cliffs, Alpine Summit, Jungle Expedition, Desert Canyon, Island Paradise and The Championship Course (and Mini Mayhem for mini golf).
- **Realistic greens:** contoured greens (tiers, ridges, crowns, hollows) with their own speed, firmness and moisture; spin, landing angle, slope and wind decide whether the ball bites, spins back, checks, hops, releases or runs through. Zoom to the green (🔍 / Z / pinch) to read it.
- **No power-ups:** pure skill.
- **PGA Tour-style atmosphere:** every hole is dressed like a tournament from its real layout — grandstands (a horseshoe stadium on signature holes, a full stadium round the Championship 17th island green), hospitality tents, VIP suites, TV towers, live scoreboards, tee signs, sponsor boards, gallery ropes, walkways and spectator boats at island venues. Crowds line fairways, ring greens and pack tee boxes, react to great shots, close approaches, long putts, hole-outs, water balls and match wins (with synthesized applause/cheers on a quieter audio channel), identically for every player. Visual only — they never touch the ball.
- **Realistic scenery only:** birds, planes, TV helicopters, hot-air balloons, dolphins, whales, ducks, deer, herons and other native wildlife. No UFOs or fantasy objects.
- **5 more modes:** Classic stroke play (3/6/9/18 holes), Battle (a race to hole out with double points on the last hole), Closest to the Pin, Longest Drive, and Mini Golf.
- **6 courses:**
  - Tropical Paradise: ocean, beaches, lagoons, palms, a golf cart
  - Desert Dunes: island fairways, cacti, rocks, fast greens, tumbleweeds
  - Mountain Peaks: elevated tees, ravines, heavy slopes, strong wind
  - City Rooftops: carry the gaps between roofs, with AC units, pools, drones and robots
  - Lakeside Isles: island fairways in a big lake linked by wooden footbridges, willows, swans and herons
  - Mini Mayhem: windmills, ramps over moats, tunnels, bumpers, sliders
- **Golf:** par 3/4/5 holes, 6 clubs, wind, sand, rough, water, out of bounds, sloped greens, and moving obstacles. Each shot gets a feedback message.
- **Social:** room chat, quick trash-talk lines, emotes that float over your ball, and a live leaderboard. You can watch friends aim and fly their shots in real time. There are hole-in-one fireworks, a podium with confetti, end-of-match awards, course records and your match history.

## Run it locally

```bash
npm install
npm start            # → http://localhost:3000
npm test             # plays full matches in every mode with real network clients
node test/cup.test.js  # Birdie Cup: team draws, every format, scoring, playoff, reconnects
```

To test with a phone on the same Wi-Fi, open `http://<your-computer-ip>:3000`.

## Get it live (about 5 minutes, free)

The game needs a server that keeps WebSocket connections open. **Vercel's serverless functions can't do that**, so use Render, Railway or Fly.io. All three host the whole app (game and server) from this one folder.

### Option A — Render (easiest)
1. Make a free GitHub account if you don't have one. Create a new repository and upload this folder (on github.com: **Add file → Upload files**, then drag in everything except `node_modules`).
2. Go to **render.com**, sign in with GitHub, and click **New → Blueprint**. Pick your repo. Render reads `render.yaml` and sets everything up.
3. After about 2 minutes you get a URL like `https://birdie-brawl.onrender.com`. That's your game link. 🎉

On Render's free plan the app sleeps after 15 minutes with nobody on it. The first visit after that takes about 30–60 seconds to wake it up. The $7/month plan stays awake.

### Option B — Railway
**railway.app → New Project → Deploy from GitHub repo.** No settings are needed. Then open **Settings → Networking → Generate Domain**.

### Option C — Fly.io
```bash
fly launch --copy-config   # uses the included fly.toml + Dockerfile
fly deploy
```

### Environment variables (all optional)
| Variable | Purpose |
|---|---|
| `PORT` | Set automatically by the host |
| `PUBLIC_URL` | Your public URL, used for group-chat link previews (detected automatically otherwise) |
| `DATA_DIR` | Where course records are saved (default `./data`) |
| `CORS_ORIGIN` | Only needed if you serve the front-end from a different domain |

No database is needed. Rooms live in server memory, which is fine for groups of friends. Records go in a small JSON file. On free hosts with temporary disks, records reset when you redeploy.

## How to play
Press anywhere on the course, **drag back like a slingshot**, and **release**. The dotted arc shows where the ball will land, with wind included. The ★ marks the club recommended for your distance. Everyone plays the hole at the same time, and the next hole starts once everyone has holed out.

## Project layout
```
server/index.js    HTTP + Socket.IO server, invite routes, API
server/game.js     Rooms, modes, scoring, reconnects, wind & green conditions (authoritative)
server/cup.js      The Birdie Cup: teams, pairings, formats, match-play scoring, playoff
server/records.js  Course records
shared/cup.js      Cup format list (add a new format here)
shared/physics.js  Ball physics — run by the server, used by the client for previews
shared/courses.js  The original courses (generated from fixed seeds, so they're the same every time)
shared/courses-real.js + shared/real/*.js  The real-world championship layouts (hand-authored hole descriptions)
public/            The game client (Canvas renderer, UI, touch controls, sound)
public/js/render3d.js  The Immersive 3D view (three.js; presentation only)
public/vendor/three/   three.js r187 (MIT), served locally
test/              Automated multiplayer tests + bots
```
