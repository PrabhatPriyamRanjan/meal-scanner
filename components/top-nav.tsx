"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Camera, Activity, BookOpen, Settings } from "lucide-react";
import clsx from "clsx";
import { PwaInstall } from "./pwa-install";

const items = [
  { href: "/scan", label: "Scan", icon: Camera },
  { href: "/dashboard", label: "Today", icon: Activity },
  { href: "/recipes", label: "Search", icon: BookOpen },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function TopNav() {
  const path = usePathname();
  return (
    <header className="sticky top-0 z-30 bg-bg/70 backdrop-blur-xl border-b border-line">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 h-14 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2 font-display font-semibold text-lg">
          <span className="inline-block w-2.5 h-2.5 rounded-full bg-brand-500 shadow-glow" />
          Plate<span className="text-brand-400">IQ</span>
        </Link>
        <nav className="flex items-center gap-1 sm:gap-2">
          <PwaInstall />
          {items.map((it) => {
            const active = path === it.href || path?.startsWith(it.href + "/");
            const Icon = it.icon;
            return (
              <Link
                key={it.href}
                href={it.href}
                className={clsx(
                  "px-3 h-9 inline-flex items-center gap-1.5 rounded-lg text-sm transition-colors",
                  active
                    ? "bg-brand-500/15 text-brand-400 border border-brand-500/30"
                    : "text-ink-dim hover:text-ink hover:bg-bg-soft border border-transparent"
                )}
              >
                <Icon className="w-4 h-4" />
                <span className="hidden sm:inline">{it.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
