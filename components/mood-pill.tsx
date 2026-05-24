"use client";
// Tiny "how do you feel after this meal?" tagger. Surfaces emoji choices and
// updates the meal row in Dexie. We keep the UI flat (no modal) so it doesn't
// interrupt the flow — tag and move on.

import { useState } from "react";
import { motion } from "framer-motion";
import { db, type MoodTag, type StoredMeal } from "@/lib/store";

const CHOICES: Array<{ tag: MoodTag; emoji: string; label: string }> = [
  { tag: "energized",     emoji: "⚡", label: "Energized" },
  { tag: "satisfied",     emoji: "😌", label: "Satisfied" },
  { tag: "neutral",       emoji: "🙂", label: "Neutral" },
  { tag: "sluggish",      emoji: "😴", label: "Sluggish" },
  { tag: "still-hungry",  emoji: "🥺", label: "Still hungry" },
];

export function MoodPill({ meal, onChange }: { meal: StoredMeal; onChange?: (m: StoredMeal) => void }) {
  const [current, setCurrent] = useState<MoodTag | undefined>(meal.mood);

  async function pick(tag: MoodTag) {
    if (!db) return;
    const next = current === tag ? undefined : tag;
    setCurrent(next);
    const updated = { ...meal, mood: next };
    await db.meals.put(updated);
    onChange?.(updated);
  }

  return (
    <div className="flex flex-wrap items-center gap-1 text-xs">
      <span className="text-ink-faint mr-1">How'd it feel?</span>
      {CHOICES.map((c) => (
        <motion.button
          key={c.tag}
          whileTap={{ scale: 0.92 }}
          onClick={() => pick(c.tag)}
          className={`pill text-[11px] ${current === c.tag ? "border-brand-500/60 bg-brand-500/10 text-brand-400" : ""}`}
          title={c.label}
        >
          <span className="text-sm leading-none">{c.emoji}</span>
          <span className="hidden sm:inline">{c.label}</span>
        </motion.button>
      ))}
    </div>
  );
}
