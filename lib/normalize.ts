// Pure helpers shared between server and ETL.

export function normalizeName(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenize(s: string): string[] {
  return normalizeName(s).split(" ").filter(Boolean);
}

// Damerau–Levenshtein, capped — we only care if it's "close-ish".
export function dlDistance(a: string, b: string, cap = 8): number {
  if (a === b) return 0;
  const al = a.length, bl = b.length;
  if (Math.abs(al - bl) > cap) return cap + 1;
  const v = Array.from({ length: bl + 1 }, (_, i) => i);
  for (let i = 1; i <= al; i++) {
    let prev = v[0];
    v[0] = i;
    let rowMin = i;
    for (let j = 1; j <= bl; j++) {
      const tmp = v[j];
      v[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, v[j], v[j - 1]);
      prev = tmp;
      rowMin = Math.min(rowMin, v[j]);
    }
    if (rowMin > cap) return cap + 1;
  }
  return v[bl];
}

// Score 0..1 based on token overlap + edit distance.
export function similarity(query: string, candidate: string): number {
  const q = tokenize(query);
  const c = tokenize(candidate);
  if (!q.length || !c.length) return 0;
  const qs = new Set(q), cs = new Set(c);
  let inter = 0;
  for (const t of qs) if (cs.has(t)) inter++;
  const jaccard = inter / (qs.size + cs.size - inter);
  const ed = dlDistance(q.join(" "), c.join(" "), 12);
  const len = Math.max(q.join(" ").length, c.join(" ").length, 1);
  const edScore = 1 - Math.min(ed, len) / len;
  return 0.65 * jaccard + 0.35 * edScore;
}
