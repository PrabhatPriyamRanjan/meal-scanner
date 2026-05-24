"use client";
// Streak display + 30-day mini grid. Pulses amber when active, dims when at risk.
import { motion } from "framer-motion";
import type { StreakInfo } from "@/lib/streaks";
import { Flame, Snowflake } from "lucide-react";

export function StreakChip({ info }: { info: StreakInfo }) {
  const hot = info.current >= 3;
  const at = info.atRisk;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <motion.div
        initial={{ scale: 0.8, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", stiffness: 280, damping: 20 }}
        className={`flex items-center gap-2 rounded-2xl px-4 py-2 ${
          hot ? "ember-glow bg-kcal/10" : "bg-bg-soft border border-line"
        } ${at ? "opacity-70" : ""}`}
      >
        <span className={`text-2xl ${hot ? "animate-ember" : ""}`}>🔥</span>
        <div className="leading-tight">
          <div className="font-display text-2xl tabular-nums">
            {info.current}
            <span className="text-sm text-ink-faint ml-1">day{info.current === 1 ? "" : "s"}</span>
          </div>
          <div className="text-[10px] uppercase tracking-wider text-ink-faint">
            {info.loggedToday ? "logged today" : at ? "at risk — log to keep" : "start a streak"}
          </div>
        </div>
      </motion.div>

      {info.longest > info.current && (
        <span className="pill text-[10px]"><Flame className="w-3 h-3" /> best {info.longest}</span>
      )}

      <span
        className={`pill text-[10px] ${info.freezeAvailable ? "border-water/40 text-water bg-water/10" : "opacity-60"}`}
        title={info.freezeAvailable
          ? "You have one streak freeze this week — miss a day and the streak survives."
          : "Freeze used this week. Refills next week."}
      >
        <Snowflake className="w-3 h-3" />
        {info.freezeAvailable ? "freeze ready" : "freeze used"}
      </span>

      <div className="flex gap-[3px]">
        {info.daysWindow.slice(-14).map((d) => {
          const hit = info.daysHit.includes(d);
          return (
            <div
              key={d}
              title={d}
              className={`w-2 h-5 rounded-sm ${hit ? "bg-kcal" : "bg-bg-chip border border-line"}`}
            />
          );
        })}
      </div>
    </div>
  );
}
