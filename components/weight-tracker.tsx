"use client";
// Lightweight weight tracker. We deliberately keep the chart small (height 120)
// because the goal is "is the trend up or down" — not analytical precision.
// The 7-day moving average smooths normal day-to-day fluctuations.

import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { LineChart, Line, ResponsiveContainer, Tooltip, YAxis, XAxis } from "recharts";
import { Plus, Scale, TrendingDown, TrendingUp, Minus } from "lucide-react";
import { logWeight, weightsForRange, getSettings } from "@/lib/store";

type Point = { date: string; kg: number; ma: number | null };

export function WeightTracker() {
  const [data, setData] = useState<Point[]>([]);
  const [units, setUnits] = useState<"metric" | "imperial">("metric");
  const [val, setVal] = useState<string>("");
  const [busy, setBusy] = useState(false);

  async function refresh() {
    const s = await getSettings();
    setUnits(s.units);
    const rows = await weightsForRange(60);
    // Daily latest reading, then 7-day moving average.
    const byDate = new Map<string, number>();
    for (const r of rows) byDate.set(r.date, r.kg);
    const dates = [...byDate.keys()].sort();
    const points: Point[] = dates.map((d) => ({ date: d, kg: byDate.get(d)!, ma: null }));
    for (let i = 0; i < points.length; i++) {
      const start = Math.max(0, i - 6);
      const slice = points.slice(start, i + 1);
      points[i].ma = slice.reduce((a, p) => a + p.kg, 0) / slice.length;
    }
    setData(points);
  }
  useEffect(() => { refresh(); }, []);

  async function add() {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return;
    const kg = units === "imperial" ? n / 2.2046 : n;
    setBusy(true);
    await logWeight(kg);
    setVal("");
    await refresh();
    setBusy(false);
  }

  const display = (kg: number) => units === "imperial" ? kg * 2.2046 : kg;
  const unitLabel = units === "imperial" ? "lb" : "kg";

  const summary = useMemo(() => {
    if (data.length < 2) return null;
    const first = data[0].kg;
    const last = data[data.length - 1].kg;
    const delta = last - first;
    return { first, last, delta };
  }, [data]);

  return (
    <div className="card p-5">
      <div className="flex items-center justify-between mb-3">
        <div className="font-display text-sm flex items-center gap-2">
          <Scale className="w-4 h-4 text-brand-400" /> Weight
        </div>
        {summary && (
          <div className="text-xs flex items-center gap-1 tabular-nums">
            {summary.delta < -0.1 ? <TrendingDown className="w-3.5 h-3.5 text-brand-400" /> : summary.delta > 0.1 ? <TrendingUp className="w-3.5 h-3.5 text-fat" /> : <Minus className="w-3.5 h-3.5 text-ink-faint" />}
            <span className={summary.delta < -0.1 ? "text-brand-400" : summary.delta > 0.1 ? "text-fat" : "text-ink-faint"}>
              {summary.delta > 0 ? "+" : ""}{display(summary.delta).toFixed(1)} {unitLabel}
            </span>
            <span className="text-ink-faint">· last 60d</span>
          </div>
        )}
      </div>

      {data.length === 0 ? (
        <div className="text-sm text-ink-dim mb-3">No weight logged yet — add a first reading below.</div>
      ) : (
        <div className="h-[120px] -mx-2 mb-2">
          <ResponsiveContainer>
            <LineChart data={data.map((p) => ({ ...p, kgD: display(p.kg), maD: p.ma != null ? display(p.ma) : null }))}>
              <XAxis dataKey="date" hide />
              <YAxis domain={["dataMin - 1", "dataMax + 1"]} hide />
              <Tooltip
                contentStyle={{ background: "#1c1814", border: "1px solid #2a2420", borderRadius: 8, fontSize: 11 }}
                labelStyle={{ color: "#bfa996" }}
                formatter={(v: any) => [`${Number(v).toFixed(1)} ${unitLabel}`, ""]}
              />
              <Line type="monotone" dataKey="kgD" stroke="#5cb874" strokeWidth={1.5} dot={{ r: 2, fill: "#5cb874" }} isAnimationActive />
              <Line type="monotone" dataKey="maD" stroke="#f59e0b" strokeWidth={2} dot={false} strokeDasharray="3 3" />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      <motion.div className="flex items-center gap-2" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
        <input
          type="number" step={0.1} value={val}
          onChange={(e) => setVal(e.target.value)}
          placeholder={`Today's weight (${unitLabel})`}
          className="flex-1 h-9 rounded-lg bg-bg-soft border border-line px-3 text-sm tabular-nums"
        />
        <button disabled={busy || !val} onClick={add} className="btn-warm h-9 px-3 text-sm">
          <Plus className="w-4 h-4" /> Log
        </button>
      </motion.div>
      {summary && (
        <div className="text-[10px] text-ink-faint mt-2 tabular-nums">
          Latest {display(summary.last).toFixed(1)} {unitLabel} · 7-day avg drawn dashed amber
        </div>
      )}
    </div>
  );
}
