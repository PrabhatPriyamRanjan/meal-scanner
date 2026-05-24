"use client";
// A tiny per-day journal field. Stored in Dexie.notes keyed by yyyy-mm-dd.
// We debounce writes so typing doesn't thrash IndexedDB. Empty text deletes
// the row so we don't accumulate empty notes.

import { useEffect, useRef, useState } from "react";
import { Notebook, Check, Loader2 } from "lucide-react";
import { getNote, saveNote, todayKey } from "@/lib/store";

export function DayNote({ date }: { date?: string }) {
  const d = date ?? todayKey();
  const [text, setText] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const t = useRef<any>(null);

  useEffect(() => {
    let on = true;
    (async () => {
      const n = await getNote(d);
      if (on) { setText(n?.text ?? ""); setLoaded(true); }
    })();
    return () => { on = false; };
  }, [d]);

  function onChange(v: string) {
    setText(v);
    if (t.current) clearTimeout(t.current);
    t.current = setTimeout(async () => {
      setBusy(true);
      await saveNote(d, v);
      setBusy(false);
      setSavedAt(Date.now());
    }, 600);
  }

  if (!loaded) return null;

  return (
    <div className="card p-4">
      <div className="flex items-center justify-between mb-2">
        <div className="text-sm font-display flex items-center gap-2">
          <Notebook className="w-4 h-4 text-brand-400" /> Note for today
        </div>
        <div className="text-[10px] text-ink-faint flex items-center gap-1">
          {busy ? (<><Loader2 className="w-3 h-3 animate-spin" /> saving</>)
            : savedAt ? (<><Check className="w-3 h-3 text-brand-400" /> saved</>)
              : null}
        </div>
      </div>
      <textarea
        value={text}
        onChange={(e) => onChange(e.target.value)}
        placeholder="How did the day feel? Hungry / energized / stressed / tired / great workout — pairs with mood tags in the weekly recap."
        rows={3}
        maxLength={1000}
        className="w-full bg-bg-soft border border-line rounded-lg p-2.5 text-sm placeholder:text-ink-faint resize-none focus:border-brand-500/50 outline-none"
      />
      <div className="text-[10px] text-ink-faint mt-1 text-right tabular-nums">{text.length}/1000</div>
    </div>
  );
}
