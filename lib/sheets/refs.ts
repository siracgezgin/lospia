/**
 * FORMÜL YAZARKEN YARDIM — başvuruları bulma, "tıkla ekle" ve ad tamamlama.
 *
 * Excel'de formül yazarken hücreye tıklamak başvurusunu yazar, yazılan her
 * başvuru kendi renginde çerçevelenir ve "=TOP" yazınca TOPLA önerilir. Burası
 * o davranışın metin kısmı; çizim SpreadsheetEditor'dadır.
 */
import { FUNCTION_HINTS } from "./formula";
import { parseA1, toA1 } from "./model";

export interface FormulaRef {
  /** Formül metnindeki yeri. */
  start: number;
  end: number;
  r1: number; c1: number; r2: number; c2: number;
  /** Başka sayfaya başvuruysa sayfanın adı. */
  sheet?: string;
}

const REF = /"(?:[^"]|"")*"|(?<![\p{L}\p{N}_.$])(?:'([^']+)'!|([\p{L}\p{N}_.]+)!)?(\$?[A-Za-z]{1,3}\$?\d{1,7})(?::(\$?[A-Za-z]{1,3}\$?\d{1,7}))?(?![\p{L}\p{N}_(.])/gu;

export function refsOf(formula: string): FormulaRef[] {
  if (!formula.startsWith("=")) return [];
  const out: FormulaRef[] = [];
  for (const m of formula.matchAll(REF)) {
    if (!m[3]) continue;                                  // tırnaklı metin
    const a = parseA1(m[3]), b = m[4] ? parseA1(m[4]) : null;
    if (!a) continue;
    const e = b ?? a;
    out.push({
      start: m.index, end: m.index + m[0].length,
      r1: Math.min(a.r, e.r), c1: Math.min(a.c, e.c), r2: Math.max(a.r, e.r), c2: Math.max(a.c, e.c),
      sheet: m[1] ?? m[2],
    });
  }
  return out;
}

/** İmlecin yerine hücre başvurusu gelebilir mi? ("=", "(", ";", işleçten sonra) */
export function canPoint(draft: string, caret: number): boolean {
  if (!draft.startsWith("=")) return false;
  const before = draft.slice(0, caret);
  if ((before.match(/"/g)?.length ?? 0) % 2 === 1) return false;   // tırnak içindeyiz
  const last = before.trimEnd().slice(-1);
  return last !== "" && "=(;,:+-*/^&<>".includes(last);
}

export const rangeText = (r1: number, c1: number, r2: number, c2: number) =>
  r1 === r2 && c1 === c2
    ? toA1(r1, c1)
    : `${toA1(Math.min(r1, r2), Math.min(c1, c2))}:${toA1(Math.max(r1, r2), Math.max(c1, c2))}`;

/** F4: A1 → $A$1 → A$1 → $A1 → A1 (imlecin dokunduğu başvuru). */
export function cycleAbsolute(draft: string, caret: number): { draft: string; caret: number } | null {
  const ref = refsOf(draft).find((r) => caret >= r.start && caret <= r.end);
  if (!ref) return null;
  const next = draft.slice(ref.start, ref.end).replace(/(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7})/g, (_m, ca: string, c: string, ra: string, r: string) => {
    if (!ca && !ra) return `$${c}$${r}`;
    if (ca && ra) return `${c}$${r}`;
    if (!ca && ra) return `$${c}${r}`;
    return `${c}${r}`;
  });
  return { draft: draft.slice(0, ref.start) + next + draft.slice(ref.end), caret: ref.start + next.length };
}

export interface SheetFunction { name: string; sample: string; group: string }

/** Motorun tanıdığı işlevler — örnek yazımıyla. */
export const FUNCTIONS: SheetFunction[] = FUNCTION_HINTS.flatMap((g) =>
  g.items.map((item) => {
    const sample = item.replace(/^.* \/ /, "");           // "ENKÜÇÜK / MIN(…)" → MIN örneği
    const name = item.slice(0, item.search(/[ (]/));
    return { name, sample: name + sample.slice(sample.indexOf("(")), group: g.group };
  }),
);

/** İmlecin solundaki yarım işlev adı ("=TOP|" → TOP). */
export function wordAt(draft: string, caret: number): { start: number; word: string } | null {
  if (!draft.startsWith("=")) return null;
  const m = /(?:^=|[=(;,:+\-*/^&<>\s])(\p{L}[\p{L}\p{N}.]*)$/u.exec(draft.slice(0, caret));
  return m ? { start: caret - m[1].length, word: m[1] } : null;
}

const fold = (s: string) => s.toLocaleUpperCase("tr").replace(/İ/g, "I").replace(/Ğ/g, "G").replace(/Ü/g, "U").replace(/Ş/g, "S").replace(/Ö/g, "O").replace(/Ç/g, "C");

/** Yazılana uyan işlevler — "egersay" yazan EĞERSAY'ı bulur. */
export function suggest(word: string): SheetFunction[] {
  const w = fold(word);
  if (w.length < 1) return [];
  const starts = FUNCTIONS.filter((f) => fold(f.name).startsWith(w));
  const rest = w.length > 1 ? FUNCTIONS.filter((f) => !starts.includes(f) && fold(f.name).includes(w)) : [];
  return [...starts, ...rest].slice(0, 8);
}

/** İmlecin içinde durduğu işlev ("=EĞER(A1>1;|" → EĞER) — örnek yazımı göstermek için. */
export function functionAt(draft: string, caret: number): SheetFunction | null {
  if (!draft.startsWith("=")) return null;
  let depth = 0;
  for (let i = caret - 1; i > 0; i--) {
    if (draft[i] === ")") depth++;
    else if (draft[i] === "(") {
      if (depth-- > 0) continue;
      const name = /(\p{L}[\p{L}\p{N}.]*)$/u.exec(draft.slice(0, i))?.[1];
      return name ? FUNCTIONS.find((f) => fold(f.name) === fold(name)) ?? null : null;
    }
  }
  return null;
}
