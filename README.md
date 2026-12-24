# Suits

Private Texas Hold'em for a phone browser or a laptop. Anyone can host a table, share an invite link or a short code, and play a cash-game session. There are no accounts and no public lobby.

The app shows chip totals and Venmo amounts at the end of a session. It does not send money, open Venmo, hold a balance, or take a cut.

## Run

```bash
npm install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). The Vite dev server proxies the table server on port 3000.

For a single process:

```bash
npm run build
npm start
```

Then open [http://localhost:3000](http://localhost:3000).

## Play

1. Host a table with a display name and a dollar buy-in. A $50 buy-in puts $50.00 on the table. The default big blind is 1% of the buy-in, and the small blind is half of that.
2. Share the invite link or the table code. Friends enter a display name and sit. The table has 6 seats.
3. The host starts when at least 2 players are seated.
4. Hole cards stay face down. Hold to peek, and release to hide them.
5. Each turn has 30 seconds. If time runs out, the player checks when that is free and otherwise folds.
6. Between hands, players can rebuy for the same buy-in. The ledger records every buy-in and rebuy.
7. The host can pause, change blinds between hands, remove a player, and end the session. Ending the session closes the link and shows the settle-up.

A refresh restores the seat from this browser.

## Tests

```bash
npm test
```

Chat is not in this version.
