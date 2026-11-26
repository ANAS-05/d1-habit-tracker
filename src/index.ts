import {
  computeNextStreak,
  recomputeStreakFromDates,
  toUtcDayNumber,
} from "./dates";
import { errorResponse, jsonResponse, parseJsonBody } from "./http";
import type { Env, HabitLogRow, HabitRow } from "./types";

function decodeSegment(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

/**
 * GET /habits
 * Lists all habits ordered newest first for the UI sidebar and quick inspection.
 */
async function listHabits(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    "SELECT * FROM habits ORDER BY created_at DESC",
  ).all<HabitRow>();

  return jsonResponse({ habits: results }, 200);
}

/**
 * POST /habits
 * Creates a new habit with default streak counters (0, 0, null).
 */
async function createHabit(request: Request, env: Env): Promise<Response> {
  const body = await parseJsonBody(request);
  if (!body.ok) return body.response;

  const rawTitle = body.data.title;
  if (typeof rawTitle !== "string" || rawTitle.trim().length === 0) {
    return errorResponse(400, "Field 'title' must be a non-empty string.");
  }

  const habit = await env.DB.prepare(
    `INSERT INTO habits (id, title, last_logged_date, created_at)
     VALUES (?, ?, NULL, ?)
     RETURNING *`,
  )
    .bind(crypto.randomUUID(), rawTitle.trim(), Date.now())
    .first<HabitRow>();

  return jsonResponse({ habit }, 201);
}

/**
 * GET /habits/:id
 * Reads habit summary + ordered logs in one snapshot-consistent `db.batch()`.
 */
async function getHabit(env: Env, habitId: string): Promise<Response> {
  const [habitRes, logsRes] = await env.DB.batch<HabitRow | HabitLogRow>([
    env.DB.prepare("SELECT * FROM habits WHERE id = ?").bind(habitId),
    env.DB.prepare(
      "SELECT * FROM habit_logs WHERE habit_id = ? ORDER BY log_date DESC, created_at DESC",
    ).bind(habitId),
  ]);

  const habit = (habitRes.results[0] as HabitRow | undefined) ?? null;
  if (!habit) {
    return errorResponse(404, "Habit not found.");
  }

  return jsonResponse(
    { habit, logs: logsRes.results as HabitLogRow[] },
    200,
  );
}

/**
 * POST /habits/:id/complete
 * Handles idempotency, conflict checks, streak math, and atomic `db.batch()` writes.
 */
async function completeHabit(
  request: Request,
  env: Env,
  habitId: string,
): Promise<Response> {
  const body = await parseJsonBody(request);
  if (!body.ok) return body.response;

  const { logDate, idempotencyKey, note } = body.data;

  if (typeof logDate !== "string" || toUtcDayNumber(logDate) === null) {
    return errorResponse(
      400,
      "Field 'logDate' must be a valid calendar date in YYYY-MM-DD format.",
    );
  }
  if (typeof idempotencyKey !== "string" || idempotencyKey.trim().length === 0) {
    return errorResponse(
      400,
      "Field 'idempotencyKey' must be a non-empty string.",
    );
  }
  if (note !== undefined && note !== null && typeof note !== "string") {
    return errorResponse(400, "Optional field 'note' must be a string.");
  }

  const normalizedKey = idempotencyKey.trim();
  const normalizedNote = note === undefined ? null : note;

  // 1. Check habit existence and idempotency_key replay in one round-trip.
  const [habitRes, replayRes] = await env.DB.batch<HabitRow | HabitLogRow>([
    env.DB.prepare("SELECT * FROM habits WHERE id = ?").bind(habitId),
    env.DB.prepare("SELECT * FROM habit_logs WHERE idempotency_key = ?").bind(
      normalizedKey,
    ),
  ]);

  const habit = (habitRes.results[0] as HabitRow | undefined) ?? null;
  if (!habit) {
    return errorResponse(404, "Habit not found.");
  }

  const existingByKey =
    (replayRes.results[0] as HabitLogRow | undefined) ?? null;
  if (existingByKey) {
    if (existingByKey.habit_id !== habitId) {
      return errorResponse(
        409,
        "This idempotencyKey was already used for a different habit.",
      );
    }
    return jsonResponse(
      { habit, log: existingByKey, idempotentReplay: true },
      200,
    );
  }

  // 2. Reject same-day duplicates under a different idempotencyKey.
  const existingForDate = await env.DB.prepare(
    "SELECT id FROM habit_logs WHERE habit_id = ? AND log_date = ?",
  )
    .bind(habitId, logDate)
    .first<{ id: string }>();

  if (existingForDate) {
    return errorResponse(
      409,
      `A log already exists for habit on ${logDate} with a different idempotencyKey.`,
    );
  }

  // 3. Calculate next streak from current habit state.
  const streak = computeNextStreak(habit, logDate);
  if (!streak.ok) {
    return errorResponse(streak.status, streak.message);
  }

  // 4. Atomically insert the log and update the habit in one `db.batch()` call.
  // `WHERE id = ? AND last_logged_date IS ?` is a conditional SQL update so
  // concurrent requests cannot silently overwrite newer streak state.
  try {
    const [insertRes, updateRes] = await env.DB.batch<HabitLogRow | HabitRow>([
      env.DB.prepare(
        `INSERT INTO habit_logs (id, habit_id, log_date, idempotency_key, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         RETURNING *`,
      ).bind(
        crypto.randomUUID(),
        habitId,
        logDate,
        normalizedKey,
        normalizedNote,
        Date.now(),
      ),
      env.DB.prepare(
        `UPDATE habits
         SET current_streak = ?, best_streak = ?, last_logged_date = ?
         WHERE id = ? AND last_logged_date IS ?
         RETURNING *`,
      ).bind(
        streak.nextCurrentStreak,
        streak.nextBestStreak,
        logDate,
        habitId,
        habit.last_logged_date,
      ),
    ]);

    const insertedLog = insertRes.results[0] as HabitLogRow | undefined;
    const updatedHabit = updateRes.results[0] as HabitRow | undefined;

    if (!updatedHabit) {
      return errorResponse(
        409,
        "Habit state changed concurrently. Please retry the request.",
      );
    }

    return jsonResponse(
      { habit: updatedHabit, log: insertedLog, idempotentReplay: false },
      201,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("UNIQUE constraint failed")) {
      return errorResponse(
        409,
        `Conflict: habit already logged for ${logDate} or idempotencyKey already in use.`,
      );
    }
    throw err;
  }
}

/**
 * DELETE /habits/:id/logs/:logId
 * Deletes a log, recomputes streaks from remaining chronological logs,
 * and applies both the DELETE and habit UPDATE together in `db.batch()`.
 */
async function deleteHabitLog(
  env: Env,
  habitId: string,
  logId: string,
): Promise<Response> {
  // 1. Fetch habit and all logs ordered chronologically (`log_date ASC`).
  const [habitRes, logsRes] = await env.DB.batch<HabitRow | HabitLogRow>([
    env.DB.prepare("SELECT * FROM habits WHERE id = ?").bind(habitId),
    env.DB.prepare(
      "SELECT * FROM habit_logs WHERE habit_id = ? ORDER BY log_date ASC",
    ).bind(habitId),
  ]);

  const habit = (habitRes.results[0] as HabitRow | undefined) ?? null;
  if (!habit) {
    return errorResponse(404, "Habit not found.");
  }

  const allLogs = logsRes.results as HabitLogRow[];
  const targetLog = allLogs.find((log) => log.id === logId);
  if (!targetLog) {
    return errorResponse(404, "Habit log not found.");
  }

  // 2. Recompute streaks from remaining dates.
  const remainingDates = allLogs
    .filter((log) => log.id !== logId)
    .map((log) => log.log_date);
  const next = recomputeStreakFromDates(remainingDates);

  // 3. Delete log and update habit atomically in one `db.batch()` round-trip.
  const [deleteRes, updateRes] = await env.DB.batch<HabitLogRow | HabitRow>([
    env.DB.prepare(
      "DELETE FROM habit_logs WHERE id = ? AND habit_id = ? RETURNING *",
    ).bind(logId, habitId),
    env.DB.prepare(
      `UPDATE habits
       SET current_streak = ?, best_streak = ?, last_logged_date = ?
       WHERE id = ?
       RETURNING *`,
    ).bind(next.currentStreak, next.bestStreak, next.lastLoggedDate, habitId),
  ]);

  const deletedLog = deleteRes.results[0] as HabitLogRow | undefined;
  const updatedHabit = updateRes.results[0] as HabitRow | undefined;

  if (!deletedLog || !updatedHabit) {
    return errorResponse(404, "Habit log not found.");
  }

  return jsonResponse({ deletedLog, habit: updatedHabit }, 200);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      const { pathname } = new URL(request.url);

      if (request.method === "GET" && pathname === "/health") {
        return jsonResponse({ service: "d1-habit-tracker", status: "ok" });
      }

      if (request.method === "GET" && pathname === "/habits") {
        return await listHabits(env);
      }

      if (request.method === "POST" && pathname === "/habits") {
        return await createHabit(request, env);
      }

      const habitMatch = pathname.match(/^\/habits\/([^/]+)$/);
      if (request.method === "GET" && habitMatch) {
        const habitId = decodeSegment(habitMatch[1]);
        if (!habitId) return errorResponse(400, "Invalid habit ID.");
        return await getHabit(env, habitId);
      }

      const completeMatch = pathname.match(/^\/habits\/([^/]+)\/complete$/);
      if (request.method === "POST" && completeMatch) {
        const habitId = decodeSegment(completeMatch[1]);
        if (!habitId) return errorResponse(400, "Invalid habit ID.");
        return await completeHabit(request, env, habitId);
      }

      const deleteLogMatch = pathname.match(
        /^\/habits\/([^/]+)\/logs\/([^/]+)$/,
      );
      if (request.method === "DELETE" && deleteLogMatch) {
        const habitId = decodeSegment(deleteLogMatch[1]);
        const logId = decodeSegment(deleteLogMatch[2]);
        if (!habitId || !logId) {
          return errorResponse(400, "Invalid habit ID or log ID.");
        }
        return await deleteHabitLog(env, habitId, logId);
      }

      return errorResponse(404, "Route not found.", {
        method: request.method,
        path: pathname,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unexpected error";
      return errorResponse(500, "Internal server error.", { message });
    }
  },
};
