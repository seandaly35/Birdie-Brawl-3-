# ⛳ Birdie Brawl

Real-time multiplayer golf for you and your friends. Create a private room, drop the link in your group chat, and everyone plays together from their own phone or computer. No app, no account.

## Tournaments, PGA Tour-style courses & course graphics

- **Tournament Mode (🏆 Tournaments on the home screen):** the host picks a name, course, **2, 3 or 4 rounds** (4 is standard), 9 or 18 holes a round, the field size (up to 100), stroke play or Stableford, the cut and the tie-break. Players enter with the 6-character code or the `/t/CODE` link (no double entries, entries close after round 1). Every hole is saved on the server the moment it is finished.
- **Play on your own schedule:** press *Play round N* to open a session room. Friends can join the same session, holes you have already played are skipped (you watch), and late arrivals play their missing holes at the end. Leave mid-round and come back later: your progress is kept. On another device use **Rejoin** with your name and 4-digit PIN.
- **Automatic 36-hole cut after round 2:** nobody is eliminated after round 1; every player completes rounds 1 and 2, then the cut is made on the combined score: Top 50, Top 65, Top 70 (and ties), Top 50% of the field or a custom number. Everyone tied at the line goes through by default (switchable). Everyone sees a cut announcement with CUT MADE or MISSED CUT. Cut players keep their scores and their 36-hole position on the board; only players who made the cut play rounds 3 and 4, unless the host reinstates someone or restarts. (A cut needs a 3- or 4-round event.)
- **Live multi-round leaderboard:** position (with T for ties), R1–R4, total, to par (or points), strokes behind, thru/round status, a projected cut line during rounds 1 and 2. It updates live for everyone watching.
- **Finish:** a champion screen and final standings. A tie for first goes to a **sudden-death playoff** (the last hole, then 1, 2, 3…), **card countback**, or a **shared title**, as the host chose. The host can also settle a playoff by countback or a share.
- **Host tools:** close a round early (unplayed holes count as par + 5, no-shows in round 1 withdraw), change the cut or tie-break before round 3, restart, reinstate, remove players, delete. Host powers stay with the host player on any device, and the tournament carries on if the host leaves.
- **Saved on the server, not in the browser:** `DATA_DIR/tournaments.json`, written atomically after every change. ⚠️ On Render, the free plan's disk is wiped on every redeploy or restart. To keep tournaments, add a persistent disk (paid plan): Dashboard → your service → Disks → mount path `/data`, then set the environment variable `DATA_DIR=/data`.
- **12 more PGA Tour-style layouts:** Sonoran Stadium Course (TPC Scottsdale Stadium), La Jolla Clifftop South (Torrey Pines South), Long Island Black (Bethpage Black), Sandhills No. 2 (Pinehurst No. 2), Santa Monica Canyon Club (Riviera), Charlotte Hollow Club (Quail Hollow), Calibogue Sound Links (Harbour Town), Norton Wetlands TPC (TPC Boston), Floyds Fork National (Valhalla), Allegheny Pews Country Club (Oakmont), Mamaroneck West (Winged Foot West) and Bethesda Blue (Congressional Blue). Each one uses the published championship scorecard pars and yardages in the real hole order, plus the signature features: the stadium 16th, the Church Pews, crowned Pinehurst greens, Riviera's barranca and the bunker in the 6th green, the Green Mile, the Harbour Town lighthouse, the island-rock 13th at Valhalla and more. The names are descriptive and the shapes are hand-placed approximations; no licensed course data or proprietary assets are used.
- **Connected 18-hole properties:** every championship and full-length course is laid out as one property. Holes sit side by side, each tee is a short walk from the previous green, cart paths join them, and you can see the neighbouring holes, flags and trees. 🗺️ *Course map* (lobby, menu or the Course view) shows all 18 holes at once.
- **Trees are scenery only:** balls fly and roll straight through trees and bushes — no bounces, stops or penalties. Bunkers, water, out of bounds, rough, slopes, greens and man-made obstacles (walls, buildings, mini-golf pieces) still play normally.
- **Course graphics:** mowing stripes that follow each fairway, first cut, intermediate and heavy rough, fringes, contoured greens with cross-cut stripes, raked sand (greenside bunkers deeper than fairway bunkers), species-specific trees with soft shadows, water with shorelines and moving reflections, warm sunlight, and a baked ground layer so it stays smooth on phones.
- **Camera views:** Play, Elevated, Forward, Green, Hole overview and Course map, with movement, zoom, smooth motion and reset. Views never change the shot or the physics.
- Tests: `test/tour-mode.test.js`, `test/real-courses.test.js`.

## Clubs, spin, camera & the Cup finish

- **11 clubs:** Driver, 3 Wood, 5 Wood, 3 Hybrid, 4 Hybrid, Iron, Pitching Wedge, Gap Wedge, Lob Wedge, Chip and Putter. Each has its own loft, carry, launch, spin, flight height, rollout and lie behaviour. Hybrids are the best clubs out of rough. Woods struggle in sand. The lob wedge flies highest and stops fastest, but it magnifies mistakes from tight lies. The shot info shows an estimated **carry and total** for the selected club, worked out with the real physics, wind, tee elevation, lie, shape and spin.
- **Player spin (🌀 in the swing panel):** drag a dot on the ball for **backspin** (higher flight, checks up, can spin back on firm greens), **topspin** (lower, runs out) and **sidespin** (bends left or right, on top of any draw or fade). Limits depend on the club (wedges hold the most backspin, drivers the least, putts none), and the server clamps every request. You only get the spin you strike: mistimed swings, rough and sand deliver less, and soft or firm greens change how it reacts. Spin changes the real flight, wind effect, landing, bounce, check-up and rollout, and the aim guide shows it.
- **Free 2D camera:** move the view up, down and across the hole with **W A S D**, right-mouse or Shift-drag, two fingers, or the 🎥 pad (✋ drag mode for one finger). Zoom with **Q / E**, the scroll wheel or a pinch. 🎯 or **R** returns to the aiming view. The camera stays over the course and never changes your aim or the shot.
- **Ryder Cup snake draft:** Red, Blue, Blue, Red, Red, Blue, Blue, Red… The order reverses after every pair of picks, and the draft screen shows the upcoming order.
- **The Cup ends when it's mathematically over.** After every hole and round the server works out the most points the trailing team could still win (every unfinished match plus every match of every round to come). If the leader's secured points beat that total, the Cup ends at once for everyone with the winner, the final score and the celebration. A lead the trailing team could only tie is not enough, because a tie goes to the playoff. Matches still being played when it's decided are stopped and score nothing.
- **Classic 2D only.** The 3D view has been removed.
- Tests: `test/cup-clinch.test.js`, `test/clubs-spin.test.js`.

## Big rooms, shot shaping, putting & the Cup draft

- **Rooms hold up to 20 golfers** in every mode. The server enforces the limit and turns away the 21st. Leaderboards, result lists and scorecards switch to compact layouts and scroll on phones.
- **Shot shaping:** choose Straight (default), Draw or Fade before each swing. Draws and fades change the start line, curve, launch height, spin, landing and rollout, and how the shot reacts to crosswind. They mirror for left-handed golfers (set in the ☰ menu). Neither carries further than a straight shot, and a mistimed swing over- or under-cooks the shape.
- **Putting:** whether a ball drops depends on its pace and how close to centre it enters the hole. Well-paced putts that are slightly off centre fall. Firm, off-centre putts lip out and spin away rather than circling. Rammed putts run past and soft ones stop short.
- **Ryder Cup draft:** the server picks two random captains. It's a snake draft: Red, Blue, Blue, Red, Red, Blue, Blue, Red… (the order reverses after every pair), so teams are even or one apart. Each captain then names their team, and the names appear throughout the Cup. A captain who drops gets a grace period to reconnect; the host can pick for them or appoint a new captain, and someone who leaves outright is replaced automatically. Two golfers skip the draft. With an odd number of golfers, the bigger team rests one golfer each round, in rotation.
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
- **🏆 The Birdie Cup (team mode):** a Ryder Cup–style competition. When the host presses START CUP, two random captains draft their teams (a snake draft: Red, Blue, Blue, Red…) and name them; then a team reveal. Each round uses a different format: Fourball (best ball), Foursomes (alternate shot, one shared ball), Scramble (teammates choose the best shot), Singles, Longest Drive, and a Closest to the Pin championship finale (always the last event). Chaos Cup adds Stroke Play and Team Knockout. Scoring is match play (win = 1 point, halve = ½), partners rotate between rounds, and a tied Cup goes to a sudden-death playoff. There's a live Cup scoreboard, team chat, power-ups for the trailing team, and an MVP with per-player win-loss-halve records. Works with 2–20 players; with an odd number the bigger team rests one golfer per round (rotating).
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
| `DATA_DIR` | Where course records and **tournaments** are saved (default `./data`). Point it at a persistent disk to keep tournaments across redeploys |
| `CORS_ORIGIN` | Only needed if you serve the front-end from a different domain |

No database is needed. Rooms live in server memory, which is fine for groups of friends. Records and tournaments go in small JSON files in `DATA_DIR`. On free hosts with temporary disks, they reset when you redeploy, so use a persistent disk if you run tournaments.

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
test/              Automated multiplayer tests + bots
```
