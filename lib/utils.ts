import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
export function cn(...x: ClassValue[]) { return twMerge(clsx(x)); }

export function fmtNum(n: number, digits = 0): string {
  if (!Number.isFinite(n)) return "—";
  return n.toLocaleString(undefined, { maximumFractionDigits: digits });
}
export const round = (n: number, p = 1) => Math.round(n * 10 ** p) / 10 ** p;
