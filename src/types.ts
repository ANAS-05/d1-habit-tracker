export interface Env {
  DB: D1Database;
}

export interface HabitRow {
  id: string;
  title: string;
  current_streak: number;
  best_streak: number;
  last_logged_date: string | null;
  created_at: number;
}

export interface HabitLogRow {
  id: string;
  habit_id: string;
  log_date: string;
  idempotency_key: string;
  note: string | null;
  created_at: number;
}
