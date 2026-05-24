// Fasting-window math. The fast starts at fastingStartedAt; the goal end is
// startedAt + (eat-hours-window) hours, depending on plan. Plans expressed as
// fast:eat (16:8 → 16h fast, 8h eat) — but we present "time until end of fast"
// since that's the meaningful metric.

export type FastPlan = "none" | "12:12" | "14:10" | "16:8" | "18:6" | "20:4";

export function fastHours(plan: FastPlan): number {
  switch (plan) {
    case "12:12": return 12;
    case "14:10": return 14;
    case "16:8":  return 16;
    case "18:6":  return 18;
    case "20:4":  return 20;
    default:      return 0;
  }
}

export type FastState = {
  active: boolean;
  plan: FastPlan;
  startedAt: number | null;
  endsAt: number | null;     // when the fast window closes
  elapsedMs: number;
  remainingMs: number;       // negative if past endsAt
  pct: number;               // 0..1, clamped 1
};

export function computeFast(plan: FastPlan, startedAt?: number, now = Date.now()): FastState {
  const hours = fastHours(plan);
  if (!hours || !startedAt) {
    return { active: false, plan, startedAt: null, endsAt: null, elapsedMs: 0, remainingMs: 0, pct: 0 };
  }
  const total = hours * 3600_000;
  const elapsed = Math.max(0, now - startedAt);
  const remaining = total - elapsed;
  const endsAt = startedAt + total;
  const pct = Math.max(0, Math.min(1, elapsed / total));
  return { active: true, plan, startedAt, endsAt, elapsedMs: elapsed, remainingMs: remaining, pct };
}

export function fmtDuration(ms: number): string {
  const sign = ms < 0 ? "-" : "";
  const abs = Math.abs(ms);
  const h = Math.floor(abs / 3600_000);
  const m = Math.floor((abs % 3600_000) / 60_000);
  return `${sign}${h}h ${String(m).padStart(2, "0")}m`;
}
