# Cloudflare Workers & D1 — Internal Mechanics Notes

Concise reference notes on how **Cloudflare Workers**, **Workers Static Assets**, and **Cloudflare D1** work under the hood (based on official Cloudflare documentation).

---

## 1. Workers Runtime: V8 Isolates & the Event Loop

### V8 Isolates (Not Containers or VMs)
- Traditional serverless platforms spin up a OS container or micro-VM per function instance.
- **Cloudflare Workers** run JavaScript/TypeScript inside **V8 isolates**—lightweight, sandboxed execution contexts with their own JavaScript heap and execution state.
- Because isolates carry far less overhead than a full container/runtime process, a single machine can host thousands of isolates with near-instant startup.
- Isolates stay alive across requests when warm, though the runtime can evict them at any time when idle or under memory/resource pressure.

### Single-Threaded Event Loop & Concurrency
- Just like Node.js or browser JavaScript, each Workers instance runs on a **single-threaded event loop**.
- One isolate can multiplex **multiple concurrent requests** over that event loop: whenever a handler hits an `await` on asynchronous I/O (like `await env.DB...` or `await fetch(...)`), the event loop yields and processes other incoming requests or queued callbacks.
- **Practical rule**: Avoid mutating module-level global state across requests. Two sequential requests from the same user might hit completely different isolates (or share one isolate concurrently with another user's request).

---

## 2. Workers Static Assets (`assets` in `wrangler.jsonc`)

When `"assets": { "directory": "./public" }` is configured:
1. **Separate Upload**: At deploy time, Wrangler hashes files in `./public` and uploads changed assets to Cloudflare's edge asset store separately from your Worker script bundle.
2. **Asset-First Routing (Default: `run_worker_first: false`)**:
   - Incoming requests are checked against the static asset manifest **before** your Worker `fetch()` handler runs.
   - Matches (`/`, `/styles.css`, `/app.js`) are served straight from the edge without invoking your Worker script.
   - Non-matching paths (`/habits`, `/habits/:id/complete`, `/health`) fall through to `fetch(request, env)`.
3. **Optional Worker-First (`run_worker_first`)**:
   - Setting `run_worker_first: true` or passing route patterns (e.g., `["/api/*", "/admin/*"]`) runs your Worker first so you can enforce auth/headers and optionally delegate back to static files via `env.ASSETS.fetch(request)`.

---

## 3. Cloudflare D1 Internals

### Under the Hood: SQLite + Durable Object
- Each D1 database instance is backed by a single **Durable Object** running SQLite under the hood.
- That gives each database a **single-threaded consistency model**—queries against the database are serialized cleanly on that instance rather than racing across multiple independent SQLite files.

### Why D1 Is Strictly `async` (vs. Sync `sqlite3` in Flask)
- In sync Python (e.g., Flask + `sqlite3`), SQLite is an in-process C library reading a local file on the same machine's disk.
- In Cloudflare Workers, your Worker isolate runs at the edge nearest the user while your D1 database runs in its assigned region. Every query crosses the network via async RPC—similar in spirit to FastAPI + `aiosqlite`, except crossing a network boundary.
- Blocking the single-threaded Worker event loop synchronously on a network hop would freeze all concurrent requests on that isolate, so all D1 execution methods return `Promise`s.

### `prepare()`, `.bind()`, and Lazy Execution
- `env.DB.prepare(sql)` and `.bind(...params)` are **synchronous, in-memory builders**: they produce a `D1PreparedStatement` without hitting the database yet.
- Using `?` placeholders with `.bind()` separates SQL syntax from user values (preventing SQL injection) and lets SQLite reuse query plans.
- Note: D1 rejects `undefined` in `.bind()`, so optional values must be normalized to `null`.
- Execution only happens when you call `.first()`, `.all()`, `.run()`, `.raw()`, or pass statements into `env.DB.batch([...])`.

### `env.DB.batch([...])` & Implicit Transactions
- D1 does **not** expose multi-`await` interactive transactions (`BEGIN` → JS logic → `COMMIT`), because holding a remote SQLite write lock open across arbitrary network/JS pauses would stall the database.
- Instead, `await env.DB.batch([stmt1, stmt2, ...])`:
  1. Sends all statements in **one network round-trip** (and counts as **one subrequest** against Worker limits).
  2. Executes the statements **sequentially and atomically** as an **implicit SQL transaction**.
  3. **Rolls back the entire batch** if any statement fails or violates a constraint (such as `CHECK` or `UNIQUE`).

### SQLite Features Used in This Project
- **`RETURNING *`** (added in SQLite 3.35.0): Returns the exact inserted, updated, or deleted row in the same statement, avoiding a follow-up `SELECT` round-trip.
- **Automatic Unique Indexes**: `PRIMARY KEY`, `idempotency_key UNIQUE`, and `UNIQUE(habit_id, log_date)` automatically create B-tree indexes (`sqlite_autoindex_*`) that accelerate both uniqueness checks and `WHERE habit_id = ? ORDER BY log_date DESC/ASC`.
- **Foreign Keys**: D1 enables `PRAGMA foreign_keys = 1` by default, enforcing `REFERENCES habits(id) ON DELETE CASCADE`.
- **Null-safe Conditional Updates (`IS`)**: In SQLite, `col = NULL` evaluates to unknown/false, whereas `col IS ?` safely matches both `NULL` and string values for optimistic concurrency checks (`WHERE id = ? AND last_logged_date IS ?`).
