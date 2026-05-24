"use client";
// Tiny CSS-driven confetti — no external lib. We render N absolute-positioned
// dots that fall and rotate, then auto-clean. Cheap, accessible (decorative
// only), and matches the warm theme (amber + sage + cream).
import { useEffect, useState } from "react";

const COLORS = ["#f59e0b", "#5cb874", "#fef3c7", "#f87171", "#84cc16"];

type Piece = { id: number; left: number; delay: number; rot: number; color: string; size: number };

export function Confetti({ trigger, durationMs = 2200, pieces = 28 }: { trigger: any; durationMs?: number; pieces?: number }) {
  const [bursts, setBursts] = useState<Piece[][]>([]);

  useEffect(() => {
    if (trigger == null) return;
    const burst: Piece[] = Array.from({ length: pieces }).map((_, i) => ({
      id: i,
      left: Math.random() * 100,
      delay: Math.random() * 200,
      rot: Math.random() * 360,
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      size: 6 + Math.random() * 6,
    }));
    setBursts((b) => [...b, burst]);
    const t = setTimeout(() => setBursts((b) => b.slice(1)), durationMs + 250);
    return () => clearTimeout(t);
  }, [trigger, pieces, durationMs]);

  if (bursts.length === 0) return null;
  return (
    <div className="fixed inset-0 pointer-events-none z-[60]" aria-hidden>
      {bursts.map((b, bi) => (
        <div key={bi} className="absolute inset-0">
          {b.map((p) => (
            <span
              key={p.id}
              style={{
                position: "absolute",
                left: `${p.left}%`,
                top: "-2%",
                width: p.size, height: p.size,
                background: p.color,
                borderRadius: 2,
                transform: `rotate(${p.rot}deg)`,
                animation: `confetti-fall ${durationMs}ms cubic-bezier(.2,.6,.4,1) ${p.delay}ms forwards`,
              }}
            />
          ))}
        </div>
      ))}
      <style jsx>{`
        @keyframes confetti-fall {
          0%   { transform: translateY(-10vh) rotate(0deg); opacity: 1; }
          70%  { opacity: 1; }
          100% { transform: translateY(110vh) rotate(720deg); opacity: 0; }
        }
      `}</style>
    </div>
  );
}
