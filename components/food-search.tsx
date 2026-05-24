"use client";
// Food typeahead. Hits /api/suggest with a 150 ms debounce, shows kcal+macros
// inline so users can pick the right entry when names collide.

import { useEffect, useMemo, useRef, useState } from "react";
import { Search, Loader2, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type Suggestion = {
  name: string;
  brand: string | null;
  kcal_100g: number | null;
  proteins_100g: number | null;
  carbohydrates_100g: number | null;
  fat_100g: number | null;
  source: "off-parquet" | "off-lite";
  score: number;
  // Tagged by /api/suggest: "lexical" = matched by name; "semantic" = matched
  // by embedding similarity. UI surfaces these differently so users know when
  // a result is "kind of like what you typed" vs an exact substring hit.
  kind?: "lexical" | "semantic";
};

export function FoodSearch({
  onPick, placeholder = "Search foods (e.g. apple, paneer, rice…)", autoFocus,
}: {
  onPick?: (s: Suggestion) => void;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState(0);
  const [backend, setBackend] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const seq = useRef(0);

  // Debounced search.
  useEffect(() => {
    if (q.trim().length < 2) { setItems([]); setOpen(false); return; }
    const myseq = ++seq.current;
    setBusy(true);
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/suggest?q=${encodeURIComponent(q)}&limit=10`);
        const data = await r.json();
        // Drop stale responses if user kept typing.
        if (myseq !== seq.current) return;
        if (data.ok) {
          setItems(data.items);
          setBackend(data.backend);
          setOpen(true);
          setActive(0);
        }
      } finally {
        if (myseq === seq.current) setBusy(false);
      }
    }, 150);
    return () => clearTimeout(t);
  }, [q]);

  // Close on outside click.
  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  function pick(s: Suggestion) {
    onPick?.(s);
    setQ(s.name);
    setOpen(false);
  }

  function onKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!open || items.length === 0) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); pick(items[active]); }
    else if (e.key === "Escape") setOpen(false);
  }

  const noBackend = backend === null && q.length >= 2 && !busy && items.length === 0;

  return (
    <div ref={wrapRef} className="relative">
      <div className="flex items-center gap-2 h-11 rounded-xl bg-bg-soft border border-line px-3 focus-within:border-brand-500/60">
        <Search className="w-4 h-4 text-ink-faint shrink-0" />
        <input
          autoFocus={autoFocus}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onFocus={() => items.length && setOpen(true)}
          onKeyDown={onKey}
          placeholder={placeholder}
          className="flex-1 bg-transparent outline-none text-sm placeholder:text-ink-faint"
        />
        {busy && <Loader2 className="w-4 h-4 animate-spin text-ink-faint" />}
        {q && !busy && (
          <button onClick={() => { setQ(""); setItems([]); setOpen(false); }} className="text-ink-faint hover:text-ink">
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {open && (
        <div className="absolute z-30 mt-2 left-0 right-0 rounded-xl border border-line bg-bg shadow-xl overflow-hidden">
          {items.length === 0 && !busy && (
            <div className="px-3 py-3 text-sm text-ink-dim">
              {noBackend
                ? "No nutrition database loaded. Run `npm run etl:off` once."
                : "No matches. Try a simpler term — e.g. 'rice' instead of 'jasmine rice'."}
            </div>
          )}
          <ul className="max-h-80 overflow-auto divide-y divide-line">
            {items.map((it, i) => (
              <li
                key={`${it.name}-${i}`}
                className={cn(
                  "px-3 py-2 cursor-pointer flex items-start gap-3",
                  i === active ? "bg-brand-500/10" : "hover:bg-bg-soft"
                )}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => { e.preventDefault(); pick(it); }}
              >
                <div className="flex-1 min-w-0">
                  <div className="text-sm truncate">{it.name}</div>
                  <div className="text-xs text-ink-faint truncate">
                    {it.brand ? <>{it.brand} · </> : null}
                    {it.kcal_100g != null ? <>{Math.round(it.kcal_100g)} kcal</> : "no kcal"}
                    {it.proteins_100g != null && <> · P {Math.round(it.proteins_100g)}g</>}
                    {it.carbohydrates_100g != null && <> · C {Math.round(it.carbohydrates_100g)}g</>}
                    {it.fat_100g != null && <> · F {Math.round(it.fat_100g)}g</>} <span className="text-ink-faint/70">/ 100 g</span>
                  </div>
                </div>
                {it.kind === "semantic" ? (
                  <span
                    title={`semantic match · cos ${it.score.toFixed(2)}`}
                    className="pill text-[10px] shrink-0 bg-violet-500/15 text-violet-300 border-violet-500/30"
                  >
                    similar
                  </span>
                ) : (
                  <span className="pill text-[10px] shrink-0">DB</span>
                )}
              </li>
            ))}
          </ul>
          {backend && items.length > 0 && (
            <div className="px-3 py-1.5 text-[10px] text-ink-faint border-t border-line bg-bg-soft">
              {items.length} matches · backend: {backend}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
