# ⛏️ Shovel Panic

**One island. One buried chest. Everyone digging at the same time.**

Free multiplayer treasure hunt in your browser. Every hole is visible to everyone, a warm/cold meter tells you how close your shovel is, and a new clue drops every ~minute — so rounds end in minutes, not hours. First shovel on the chest wins the round, then a new chest buries itself.

- **Play:** https://shovel-panic-production.up.railway.app
- **Code:** https://github.com/Destro82d/shovel-panic

## How to play
- Move: WASD / arrow keys / click-to-walk / touch joystick on phone
- Dig: SPACE, click near your digger, or the DIG button
- Follow the meter: Freezing → Cold → Warm → Hot → Very hot → BURNING
- Clues narrow it down: half → quarter → quarter + distance band
- No sign-up, no download, no accounts, no personal data — just a display name

## Prizes — honestly
Rounds are currently for **points and glory**. No cash prize is promised, and the online count, holes and winners shown are real, live from the server — never faked.

**Sponsor-funded chest model:** a brand can pay upfront to hide/sponsor a chest. That round's banner names the sponsor and the exact prize *before* anyone digs, and the winner gets the announcement shout-out. Until a sponsor pays, there is no cash chest — plain and simple. Sponsor enquiries: open an issue titled "Sponsor a chest" on this repo.

## Tech
- Single Node.js server, **zero npm dependencies** (built-in `http` + Server-Sent Events)
- Canvas 2D island drawn entirely in code — no copied assets, original name/art/code
- Chest position held only on the server; digs validated server-side with cooldown, walk-distance and rate limits; chest coordinates are never sent to clients before a win
- State is in-memory for v1 (leaderboard/holes reset on restart) — fine for launch, noted honestly

## Run locally
```bash
node server.js   # http://localhost:3000
```
Optional sponsor env (only set after a sponsor has actually paid):
`SPONSOR_NAME`, `SPONSOR_PRIZE`, `SPONSOR_URL`

## Known limits / next steps to first dollar
1. In-memory state — add persistence if rounds/leaderboard need to survive restarts.
2. First dollar = first sponsor: pitch small crypto/game brands a sponsored chest (banner + winner post) once there are real players to show.
3. Distribution: launch posts ready in `LAUNCH_POSTS.md`; share win moments.
4. Later: custom domain, scheduled "big chest" rounds once a sponsor funds one, anti-bot hardening if traffic grows.

MIT licensed.
