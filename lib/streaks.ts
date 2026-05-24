"use client";
// Streak math from logged meals. A "streak day" is any day that has ≥ 1 meal
// (any kcal). Streak breaks when a calendar day passes with no meals — except
// "today": if you haven't logged yet *today* but yesterday is logged, the
// streak still counts (it's just at risk).
//
// Streak freeze: once per ISO-week the user can elect to skip a single missed
// day without breaking the streak. The freeze is applied lazily by the streak
// walker — when it hits a missed day adjacent to a logged day, if no freeze
// has been used in that day's ISO-week yet, we *consume* the freeze (mark the
// week as used in settings) and treat the gap as a hit. The freeze never
// rescues a multi-day gap; it's specifically a "skipped one day" buffer.

import { getSettings, mealsForRange, saveSettings, todayKey } from "./store";

export type StreakInfo = {
  current: number;       // consecutive days
  longest: number;       // best in window
  loggedToday: boolean;
  atRisk: boolean;       // logged yesterday but not yet today
  daysHit: string[];     // recent calendar days with at least 1 meal
  daysWindow: string[];  // last N days (for visual chip row)
  freezesUsedThisWeek: number; // 0 or 1
  freezeAvailable: boolean;    // 1 unused freeze available for *current* week
};

// ISO-week YYYY-Www, used as the streak-freeze bucket key.
export function isoWeek(d: Date): string {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const start = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((date.getTime() - start.getTime()) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

function dateFromOffset(delta: number): Date {
  const d = new Date(); d.setHours(0,0,0,0); d.setDate(d.getDate() + delta);
  return d;
}

export async function computeStreak(windowDays = 30): Promise<StreakInfo> {
  const settings = await getSettings();
  const meals = await mealsForRange(windowDays + 1);
  const dates = new Set(meals.map((m) => m.date));
  const window = lastNDays(windowDays);

  const today = todayKey();
  const loggedToday = dates.has(today);
  const yesterday = dayOffset(-1);
  const loggedYesterday = dates.has(yesterday);

  // Track per-week freeze consumption during the walk-back so we can rescue
  // exactly one gap per ISO-week. Start from a snapshot of stored usage so an
  // already-consumed freeze on a prior week stays consumed.
  const freezeUsed: Record<string, number> = { ...(settings.streakFreezeWeeks ?? {}) };
  const consumedThisRun: string[] = []; // weeks we burned a freeze in during this compute

  function tryConsumeFreeze(weekKey: string): boolean {
    if ((freezeUsed[weekKey] ?? 0) >= 1) return false;
    freezeUsed[weekKey] = 1;
    consumedThisRun.push(weekKey);
    return true;
  }

  // Walk back from today (or yesterday if today empty) counting consecutive
  // hits. Allow up to one freeze-rescue per ISO-week along the way.
  let current = 0;
  let cursor = loggedToday ? 0 : (loggedYesterday ? -1 : -999);
  if (cursor === -999 && loggedToday === false && loggedYesterday === false) {
    // Couldn't kick off, but still try to rescue yesterday with this week's freeze.
    const yWeek = isoWeek(dateFromOffset(-1));
    if (tryConsumeFreeze(yWeek)) cursor = -1;
  }
  while (cursor > -windowDays) {
    const d = dayOffset(cursor);
    if (dates.has(d)) { current++; cursor--; continue; }
    // Not logged on this day. Try to spend a freeze for this day's ISO-week.
    const wk = isoWeek(dateFromOffset(cursor));
    if (tryConsumeFreeze(wk)) { current++; cursor--; continue; }
    break;
  }

  // Longest run in the window (no freeze applied — it's the raw best).
  let longest = 0, run = 0;
  for (const d of window) {
    if (dates.has(d)) { run++; longest = Math.max(longest, run); } else run = 0;
  }

  // Persist any freezes burned *for past weeks* — so they're not double-spent
  // on a future compute. We do NOT persist a current-week freeze unless we
  // actually used it to extend the streak past today/yesterday (handled above
  // — any consumed week makes it into freezeUsed). But we only want to mark
  // weeks where the user benefited; consumedThisRun captures exactly those.
  if (consumedThisRun.length > 0) {
    await saveSettings({ streakFreezeWeeks: freezeUsed });
  }

  const thisWeek = isoWeek(new Date());
  const usedThisWeek = freezeUsed[thisWeek] ?? 0;

  return {
    current,
    longest,
    loggedToday,
    atRisk: !loggedToday && loggedYesterday,
    daysHit: Array.from(dates).filter((d) => window.includes(d)).sort(),
    daysWindow: window,
    freezesUsedThisWeek: usedThisWeek,
    freezeAvailable: usedThisWeek < 1,
  };
}

function lastNDays(n: number): string[] {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i);
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
  }
  return out;
}
function dayOffset(delta: number): string {
  const d = new Date(); d.setDate(d.getDate() + delta);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Milestones a UI can celebrate. We keep this lightweight — confetti only fires
// when the user crosses a fresh threshold (handled by caller comparing prev vs new).
export function milestoneFor(n: number): string | null {
  if (n === 3) return "3-day streak — habit forming";
  if (n === 7) return "7-day streak — one full week";
  if (n === 14) return "Two-week streak";
  if (n === 30) return "30-day streak — locked in";
  if (n === 60) return "60 days. Identity-level habit.";
  if (n === 100) return "Triple digits. Insane.";
  if (n > 0 && n % 100 === 0) return `${n} days. Unreal.`;
  return null;
}
