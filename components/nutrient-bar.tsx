"use client";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";

export function NutrientBar({
  label, value, unit, target, color = "bg-brand-500", icon,
}: { label: string; value: number; unit: string; target?: number; color?: string; icon?: string }) {
  const pct = target ? Math.min(120, (value / target) * 100) : 0;
  const overflow = target ? value > target * 1.05 : false;
  return (
    <div className="flex items-center gap-3 py-1.5">
      <div className="w-28 text-xs text-ink-dim flex items-center gap-1.5">
        {icon ? <span className="text-sm leading-none">{icon}</span> : null}
        {label}
      </div>
      <div className="flex-1 h-2 rounded-full bg-bg-chip border border-line overflow-hidden">
        {target ? (
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: `${pct}%` }}
            transition={{ duration: 0.7, ease: "easeOut" }}
            className={cn("h-full rounded-full", overflow ? "bg-kcal" : color)}
          />
        ) : null}
      </div>
      <div className="text-xs tabular-nums w-28 text-right">
        <span className="text-ink">{value < 1 ? value.toFixed(2) : value.toFixed(0)}</span>
        <span className="text-ink-faint"> {unit}</span>
        {target ? <span className="text-ink-faint"> / {target}</span> : null}
      </div>
    </div>
  );
}
