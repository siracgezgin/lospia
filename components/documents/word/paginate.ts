import { PAGE_GAP, type PageBox } from "./setup";

/**
 * SAYFALARA BÖLME — yazının DOM'una DOKUNMADAN.
 *
 * Yazı alanının önünde, onun bir parçası OLMAYAN bir "boşluk" katmanı durur:
 * her yaprağın yazı yüksekliği kadar sıfır genişlikte bir ara, ardından alt
 * kenar + yapraklar arası + üst kenar kadar TAM genişlikte bir yüzen kutu.
 * CSS'in kuralı gereği satır, yüzen kutuyla yan yana sığmıyorsa altına iner;
 * yani paragraf Word'deki gibi SATIR SATIR sonraki yaprağa akar. Kaydedilen
 * HTML'de tek bir işaret bile olmaz, imleç ve geri alma etkilenmez.
 *
 * Yüzen kutunun tek başına yetmediği dört yer ölçülüp stil kuralıyla
 * düzeltilir (yalnız ekranda, `@media screen`):
 *   · sayfa sonu   → yaprağın kalanını doldurur,
 *   · tablo        → satır aralarından bölünür (tarayıcı tabloyu bölmez,
 *                    olduğu gibi sonraki yaprağa atardı; sayfadan uzunu ise
 *                    bütün boşlukların altına),
 *   · başlık       → yaprağın dibinde tek başına kalmaz,
 *   · yatay çizgi  → boşluğun içine düşerse altına iner.
 * Sayfadan uzun tek bir tablo satırı bölünemez: o sınırda yaprak kesilmez,
 * yerine kesikli çizgi çizilir (metin gizlenmesin).
 */

type Mode = "wide" | "skip" | "line";

/** Başlığın altına en az bu kadar yer kalmalı ki ilk satır onunla dursun. */
const KEEP_WITH_NEXT = 30;
const MAX_PAGES = 400;

export interface PaginateTarget {
  body: HTMLElement;
  /** Boşluk katmanı — `.doc-gaps`. */
  gaps: HTMLElement;
  sheet: HTMLElement;
  /** Ölçülen kuralların yazıldığı <style>. */
  rules: HTMLStyleElement;
}

/** Son bölmenin izi: yerleşim değişmediyse yeniden bölünmez. */
const last = new WeakMap<HTMLElement, { key: string; pages: number }>();

const SPECIAL = "table,hr,h1,h2,h3,h4,h5,h6";

const isBreak = (el: Element | null): boolean => !!el && el.tagName === "HR" && el.hasAttribute("data-break");

/** Yaprak sayısını döner. */
export function paginate({ body, gaps, sheet, rules }: PaginateTarget, box: PageBox): number {
  const H = box.contentH;
  const G = box.bottom + PAGE_GAP + box.top;
  const step = H + G;
  const flow = gaps.parentElement!;
  const css: string[] = [];

  const set = (name: string, v: number) => sheet.style.setProperty(name, `${Math.round(v * 100) / 100}px`);
  set("--ph", box.h); set("--pw", box.w); set("--h", H); set("--g", G);
  set("--mt", box.top); set("--mr", box.right); set("--mb", box.bottom); set("--ml", box.left);

  const ensure = (n: number) => {
    const want = Math.min(MAX_PAGES, Math.max(0, n));
    while (gaps.childElementCount / 2 < want) gaps.append(document.createElement("b"), document.createElement("i"));
    while (gaps.childElementCount / 2 > want) { gaps.lastElementChild!.remove(); gaps.lastElementChild!.remove(); }
  };
  const gapAt = (i: number) => gaps.children[i * 2 + 1] as HTMLElement | undefined;
  const mode = (from: number, to: number, m: Mode) => {
    for (let i = Math.max(0, from); i <= to; i++) {
      const g = gapAt(i);
      if (!g) continue;
      if (m === "wide") g.removeAttribute("data-mode"); else g.setAttribute("data-mode", m);
      g.removeAttribute("style");
    }
  };
  const commit = () => { rules.textContent = css.length ? `@media screen{${css.join("")}}` : ""; };

  /* Yakınlaştırma ölçüleri büyütür; hesap hep gerçek boyda (px) yapılır. */
  const scale = flow.getBoundingClientRect().width / box.contentW || 1;
  const measure = (el: Element) => {
    const o = flow.getBoundingClientRect().top;
    const r = el.getBoundingClientRect();
    return { top: (r.top - o) / scale, bottom: (r.bottom - o) / scale, height: r.height / scale };
  };
  const pageOf = (y: number) => Math.max(0, Math.floor((y + 0.5) / step));
  const topOf = (i: number) => i * step;
  const bottomOf = (i: number) => i * step + H;
  const path = (el: Element): string => {
    const parts: string[] = [];
    for (let e: Element | null = el; e && e !== body; e = e.parentElement) {
      parts.unshift(`:nth-child(${Array.prototype.indexOf.call(e.parentElement!.children, e) + 1})`);
    }
    return `.doc-body>${parts.join(">")}`;
  };

  const specials = Array.from(body.querySelectorAll<HTMLElement>(SPECIAL)).filter((el) => !el.parentElement?.closest("table"));
  const tail = (): number => {
    const n = body.lastChild;
    if (!n) return 0;
    if (n instanceof Element) return measure(n).bottom;
    const r = document.createRange();
    r.selectNode(n);
    return (r.getBoundingClientRect().bottom - flow.getBoundingClientRect().top) / scale;
  };
  /* Çoğu harf satır sayısını değiştirmez. Kuralların konduğu yerler (tablo,
     sayfa sonu, başlık) ve yazının sonu yerinde duruyorsa sonuç da aynıdır;
     45 sayfalık yazıda her tuşta baştan bölmek 80 ms tutuyordu. */
  const trace = () => [
    box.w, box.h, box.top, box.right, box.bottom, box.left, body.childElementCount, Math.round(tail()),
    ...specials.map((el) => { const m = measure(el); return `${Math.round(m.top)}+${Math.round(m.height)}`; }),
  ].join(" ");
  const seen = last.get(body);
  if (seen && seen.key === trace()) return seen.pages;

  commit();
  ensure(Math.max(1, gaps.childElementCount / 2));
  mode(0, MAX_PAGES, "wide");

  const splitTable = (t: HTMLTableElement) => {
    const rows = Array.from(t.rows);
    if (!rows.length) return;
    const before = t.previousElementSibling;
    let p = pageOf(before ? measure(before).bottom : measure(t.parentElement!).top);
    const until = p + Math.ceil(measure(t).height / H) + 2;
    ensure(Math.max(gaps.childElementCount / 2, until + 1));
    mode(p, until, "skip");
    let r = measure(t);
    if (r.bottom <= bottomOf(p) + 0.5) { mode(p, until, "wide"); return; }
    if (measure(rows[0]).bottom > bottomOf(p) + 0.5) {
      /* İlk satır bile sığmıyor: tablo bütünüyle sonraki yaprağa. */
      mode(p, p, "wide");
      r = measure(t);
      p = pageOf(r.top);
    }
    for (let guard = 0; guard < MAX_PAGES; guard++) {
      const limit = bottomOf(p);
      const at = rows.findIndex((row) => measure(row).bottom > limit + 0.5);
      if (at < 0) break;
      const row = measure(rows[at]);
      if (row.top >= topOf(p + 1) - 1) { p++; continue; }
      const spanned = rows.slice(0, at).some((x, i) => Array.from(x.cells).some((c) => i + c.rowSpan > at));
      if (at === 0 || row.top <= topOf(p) + 1 || spanned) {
        mode(p, p, "line");
        p++;
        continue;
      }
      css.push(`${path(rows[at - 1])}{height:${measure(rows[at - 1]).height + topOf(p + 1) - row.top}px!important}`);
      commit();
      /* Yaprağın dibinde kesilen tablo kendi genişliğinde bir çizgiyle kapanır. */
      const tr = t.getBoundingClientRect(), left = (tr.left - sheet.getBoundingClientRect().left) / scale;
      gapAt(p)?.setAttribute("style", `--tl:${left.toFixed(1)}px;--tw:${(tr.width / scale).toFixed(1)}px`);
      p++;
      ensure(Math.max(gaps.childElementCount / 2, p + 1));
      mode(p, p, "skip");
    }
    mode(p, until + 1, "wide");
  };

  /** Bloğu sonraki yaprağın başına iter (üst boşluğunu büyüterek). */
  const pushDown = (el: Element, page: number) => {
    const prev = el.previousElementSibling;
    const m = measure(el);
    const gapBefore = prev ? Math.max(0, m.top - measure(prev).bottom) : 0;
    css.push(`${path(el)}{margin-top:${topOf(page + 1) - m.top + gapBefore}px!important}`);
    commit();
  };

  for (const el of specials) {
    if (el instanceof HTMLTableElement) { splitTable(el); continue; }
    const m = measure(el);
    const p = pageOf(m.top);
    if (p + 2 > gaps.childElementCount / 2) ensure(p + 2);
    if (isBreak(el)) {
      css.push(`${path(el)}{height:${topOf(p + 1) - m.top}px!important}`);
      commit();
    } else if (el.tagName === "HR") {
      if (m.bottom > bottomOf(p) + 0.5) pushDown(el, p);
    } else if (m.top < bottomOf(p) - 0.5) {
      const next = el.nextElementSibling;
      if (!next || isBreak(next)) continue;
      const need = next instanceof HTMLTableElement && next.rows[0] ? measure(next.rows[0]).height : KEEP_WITH_NEXT;
      if (m.bottom + Math.min(need, H / 3) > bottomOf(p) && m.height < H / 2) pushDown(el, p);
    }
  }

  let pages = 0;
  for (let guard = 0; guard < 60; guard++) {
    const need = Math.min(MAX_PAGES, pageOf(Math.max(0, tail() - 1.5)) + 1 + (isBreak(body.lastElementChild) ? 1 : 0));
    ensure(need - 1);
    if (need === pages) break;
    pages = need;
  }

  sheet.style.height = `${pages * box.h + (pages - 1) * PAGE_GAP}px`;
  body.style.minHeight = `${pages * H + (pages - 1) * G}px`;
  last.set(body, { key: trace(), pages });
  return pages;
}

/** Telefon: yaprak yok, ekran genişliğinde akan yazı. */
export function unpaginate({ body, gaps, sheet, rules }: PaginateTarget) {
  last.delete(body);
  gaps.replaceChildren();
  rules.textContent = "";
  sheet.style.height = "";
  body.style.minHeight = "";
}
