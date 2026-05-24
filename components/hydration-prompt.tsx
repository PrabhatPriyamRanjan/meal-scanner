"use client";
// Hydration reminder. Two layers:
//   1) An in-app toast that pops every N minutes with quick-add buttons.
//   2) Browser-Notification (if user granted permission) for cases where the
//      tab is in the background. We don't push anything from a server — fully
//      client-side using setInterval, so this is opt-in and stops when the
//      tab closes.
//
// We never ping if water was logged in the last hour (smart skip).

import { useEffect, useRef, useState } from "react";
import { Droplet, Bell, BellOff, X } from "lucide-react";
import { db, getSettings, saveSettings, logWater, todayKey } from "@/lib/store";
import { motion, AnimatePresence } from "framer-motion";

type State = {
  on: boolean;
  intervalMin: number;
  permission: NotificationPermission | "unsupported";
};

export function HydrationPrompt({ onLog }: { onLog?: () => void }) {
  const [state, setState] = useState<State>({ on: false, intervalMin: 90, permission: "default" });
  const [showToast, setShowToast] = useState(false);
  const lastWaterAt = useRef<number>(0);
  const timerRef = useRef<any>(null);

  // Boot: read prefs + permission state.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const s = await getSettings();
      const perm = typeof Notification === "undefined" ? "unsupported" : Notification.permission;
      if (!cancelled) setState({ on: !!s.hydrationRemindersOn, intervalMin: s.hydrationIntervalMin || 90, permission: perm });
      // last water:
      if (db) {
        const drinks = await db.water.where("date").equals(todayKey()).toArray();
        const last = drinks.reduce((a, x) => Math.max(a, x.ts), 0);
        lastWaterAt.current = last;
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // Schedule the loop.
  useEffect(() => {
    if (!state.on) {
      if (timerRef.current) clearInterval(timerRef.current);
      return;
    }
    function fire() {
      const since = Date.now() - lastWaterAt.current;
      // skip if water was logged in the last hour
      if (since < 60 * 60_000) return;
      setShowToast(true);
      if (typeof Notification !== "undefined" && Notification.permission === "granted" && document.hidden) {
        try {
          new Notification("💧 Time for water", {
            body: "A glass goes a long way. Tap to log.",
            icon: "/icon.png",
            tag: "hydration",
          });
        } catch {}
      }
    }
    const ms = Math.max(1, state.intervalMin) * 60_000;
    timerRef.current = setInterval(fire, ms);
    return () => clearInterval(timerRef.current);
  }, [state.on, state.intervalMin]);

  async function toggle() {
    const next = !state.on;
    if (next && typeof Notification !== "undefined" && Notification.permission === "default") {
      try {
        const p = await Notification.requestPermission();
        setState((s) => ({ ...s, permission: p }));
      } catch {}
    }
    await saveSettings({ hydrationRemindersOn: next });
    setState((s) => ({ ...s, on: next }));
  }

  async function quickLog(ml: number) {
    await logWater(ml);
    lastWaterAt.current = Date.now();
    setShowToast(false);
    onLog?.();
  }

  return (
    <>
      <button
        onClick={toggle}
        className={`pill text-[11px] ${state.on ? "pill-water" : ""}`}
        title={state.on ? `On · every ${state.intervalMin} min` : "Hydration reminders off"}
      >
        {state.on ? <Bell className="w-3 h-3" /> : <BellOff className="w-3 h-3" />}
        {state.on ? `every ${state.intervalMin}m` : "Reminders"}
      </button>

      <AnimatePresence>
        {showToast && (
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 30 }}
            className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 max-w-sm w-[calc(100%-2rem)]"
          >
            <div className="card p-4 flex items-center gap-3 bg-bg-card/95 border-water/30 shadow-card">
              <div className="w-10 h-10 rounded-full bg-water/15 border border-water/30 flex items-center justify-center">
                <Droplet className="w-5 h-5 text-water" />
              </div>
              <div className="flex-1 text-sm">
                <div className="font-medium">Hydration check</div>
                <div className="text-ink-dim text-xs">A glass goes a long way.</div>
              </div>
              <div className="flex gap-1">
                {[150, 250, 500].map((ml) => (
                  <button key={ml} className="btn-ghost h-8 px-2 text-xs" onClick={() => quickLog(ml)}>+{ml}</button>
                ))}
              </div>
              <button className="btn-ghost h-8 w-8 px-0" onClick={() => setShowToast(false)}><X className="w-4 h-4" /></button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
