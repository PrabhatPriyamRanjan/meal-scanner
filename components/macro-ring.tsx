"use client";
import { motion, useMotionValue, useTransform, animate } from "framer-motion";
import { useEffect, useState } from "react";

type Props = {
  protein: number; carbs: number; fat: number;
  size?: number;
  label?: string;
  goalKcal?: number;     // when provided, ring fills against goal & glows on hit
};

// kcal-weighted ring with goal-aware fill: the inner solid ring shows progress
// toward `goalKcal`; the outer dashes show macro split (P/C/F).
export function MacroRing({ protein, carbs, fat, size = 220, label, goalKcal }: Props) {
  const kP = protein * 4, kC = carbs * 4, kF = fat * 9;
  const total = kP + kC + kF;
  const r = (size - 24) / 2;
  const C = 2 * Math.PI * r;
  const goal = Math.max(1, goalKcal ?? total);
  const progress = Math.min(1.05, total / goal); // allow slight overflow visually
  const reached = goal > 0 && total >= goal * 0.98;

  const segs = [
    { c: "#f87171", v: kP }, // protein
    { c: "#84cc16", v: kC }, // carbs
    { c: "#eab308", v: kF }, // fat
  ];
  let off = 0;

  // Animated kcal counter (counts up from 0).
  const mv = useMotionValue(0);
  const display = useTransform(mv, (v) => Math.round(v));
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const ctl = animate(mv, total, { duration: 0.9, ease: "easeOut" });
    const unsub = display.on("change", (v) => setShown(v as number));
    return () => { ctl.stop(); unsub(); };
  }, [total]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={`relative inline-flex flex-col items-center justify-center ${reached ? "ring-celebrate" : ""}`}>
      <svg width={size} height={size} className="-rotate-90">
        {/* base track */}
        <circle cx={size / 2} cy={size / 2} r={r} stroke="#2a2420" strokeWidth={14} fill="none" />
        {/* progress arc — sage when below, amber when ≥ goal */}
        <motion.circle
          cx={size / 2} cy={size / 2} r={r}
          stroke={reached ? "#f59e0b" : "#5cb874"} strokeWidth={14} fill="none" strokeLinecap="round"
          strokeDasharray={`${progress * C} ${C}`}
          initial={{ strokeDasharray: `0 ${C}` }}
          animate={{ strokeDasharray: `${progress * C} ${C}` }}
          transition={{ duration: 0.9, ease: "easeOut" }}
          opacity={0.5}
        />
        {/* macro split dashes — outer bezel */}
        {total > 0 && segs.map((s, i) => {
          const len = (s.v / Math.max(1, total)) * C;
          const elem = (
            <motion.circle
              key={i}
              cx={size / 2} cy={size / 2} r={r}
              stroke={s.c} strokeWidth={3} fill="none" strokeLinecap="round"
              strokeDasharray={`${len} ${C}`}
              strokeDashoffset={-off}
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.95 }}
              transition={{ delay: 0.1 + 0.05 * i }}
              transform={`translate(0 0)`}
              style={{ filter: "drop-shadow(0 0 4px currentColor)" }}
            />
          );
          off += len;
          return elem;
        })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <div className="text-3xl font-display font-semibold tabular-nums">
          {shown}
        </div>
        <div className="text-[10px] uppercase tracking-wider text-ink-faint">kcal {label ?? ""}</div>
        {goalKcal ? (
          <div className={`mt-1 text-[10px] tabular-nums ${reached ? "text-kcal" : "text-ink-dim"}`}>
            / {goalKcal} {reached ? "🎯" : ""}
          </div>
        ) : null}
      </div>
    </div>
  );
}
