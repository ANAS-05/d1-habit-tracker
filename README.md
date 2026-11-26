# Habit Ledger — Cloudflare Workers + D1

A focused exploration of **Cloudflare D1** (serverless SQLite) paired with **Cloudflare Workers** and **Workers Static Assets** in TypeScript.

This project was built to learn D1 from first principles—specifically relational constraints, atomic multi-statement writes with `db.batch()`, idempotent request handling, conditional SQL updates, and serving a lightweight UI from the same origin without heavy frameworks.

---

## Preview

<table>
  <tr>
    <td valign="top" width="68%">
      <strong>Desktop Ledger</strong><br /><br />
      <img src="./docs/screenshots/desktop.png" alt="Habit Ledger desktop view showing selected habit, 21-day cadence strip, custom date picker, and scrollable completion history" />
    </td>
    <td valign="top" width="32%">
      <strong>Mobile Responsive</strong><br /><br />
      <img src="./docs/screenshots/mobile.png" alt="Habit Ledger mobile view showing stacked habit list, streak summary, and 7-column cadence grid" />
    </td>
  </tr>
</table>

---

## What It Explores

- **Relational modeling in D1 ([schema.sql](./schema.sql))**:
  - `habits` stores read-optimized streak counters (`current_streak`, `best_streak`, `last_logged_date`) guarded by `CHECK` constraints.
  - `habit_logs` stores the immutable per-day completion history with `ON DELETE CASCADE`, `idempotency_key UNIQUE`, and `UNIQUE(habit_id, log_date)`.
- **Atomic `db.batch([...])` round-trips ([src/index.ts](./src/index.ts))**:
  - Pairs `habit_logs` inserts/deletes with `habits` summary updates in a single implicit transaction.
  - Combines habit + log reads into snapshot-consistent batches (`GET /habits/:id`, `DELETE /habits/:id/logs/:logId`).
- **Idempotency & conflict safety**:
  - Replaying a request with the same `idempotencyKey` returns `200 OK` (`idempotentReplay: true`) without duplicating logs or inflating streaks.
  - Attempting a second completion on the same calendar day with a different key—or an out-of-order earlier date—returns `409 Conflict`.
- **Conditional SQL updates**:
  - Updates `habits` with `WHERE id = ? AND last_logged_date IS ?` so concurrent requests cannot silently overwrite newer streak state.
- **Timezone-safe streak math ([src/dates.ts](./src/dates.ts))**:
  - Validates strict `YYYY-MM-DD` dates via UTC day indices and recomputes `current_streak`, `best_streak`, and `last_logged_date` chronologically whenever a log is deleted.
- **Same-origin Worker + Static Assets ([wrangler.jsonc](./wrangler.jsonc), [public/](./public/index.html))**:
  - Edge serves `./public` (`index.html`, `styles.css`, `app.js`) asset-first, while `/habits*` and `/health` fall through to the Worker `fetch()` handler.

---

## API Surface

| Method & Path | Description |
| :--- | :--- |
| `GET /health` | Service health check |
| `GET /habits` | List all habits (newest first) |
| `POST /habits` | Create a new habit (`{ "title" }`) |
| `GET /habits/:id` | Get habit summary and completion logs (`log_date DESC`) |
| `POST /habits/:id/complete` | Log a completion idempotently and update streaks |
| `DELETE /habits/:id/logs/:logId` | Delete a log and recalculate streaks from remaining history |

---

## Project Layout

- [wrangler.jsonc](./wrangler.jsonc) — Worker config, `DB` D1 binding, and static assets directory
- [schema.sql](./schema.sql) — `habits` and `habit_logs` table definitions and constraints
- [src/index.ts](./src/index.ts) — Request router and D1 handlers
- [src/dates.ts](./src/dates.ts) — Calendar validation and streak calculation/recomputation
- [src/http.ts](./src/http.ts) — Safe JSON parsing and error helpers
- [src/types.ts](./src/types.ts) — TypeScript interfaces (`Env`, `HabitRow`, `HabitLogRow`)
- [public/](./public/index.html) — Custom HTML/CSS/JS Habit Ledger UI with a 21-day cadence strip and custom calendar picker
- [NOTES.md](./NOTES.md) — Deep-dive notes on Cloudflare Workers (V8 isolates, event loop), Static Assets routing, and D1 internals

---

## Running Locally or Deploying

```bash
npm install

# Create your D1 database and set database_id in wrangler.jsonc
npx wrangler d1 create d1-habit-tracker-db

# Apply schema locally or remotely
npx wrangler d1 execute DB --local --file=./schema.sql
npx wrangler d1 execute DB --remote --file=./schema.sql

# Local dev / deploy
npx wrangler dev
npx wrangler deploy
```
