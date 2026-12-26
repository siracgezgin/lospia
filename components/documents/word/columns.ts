/**
 * SÜTUN GENİŞLİĞİ — iki sütunun arasındaki çizgi tutulup sürüklenir (Word).
 *
 * Komşu iki sütunun toplamı değişmez, tablo genişliği oynamaz. Genişlikler
 * `<colgroup>` içinde yüzde olarak durur; .docx aynı oranı ekrandan okur.
 * Birleşik hücreli tabloda sütun tek bir çizgi değildir, orada kapalıdır.
 */

const MIN = 24;   // en dar sütun (ekran pikseli)

const merged = (t: HTMLTableElement) => !!t.querySelector("[colspan],[rowspan]");
const widthsOf = (t: HTMLTableElement) => Array.from(t.rows[0]?.cells ?? [], (c) => c.getBoundingClientRect().width);
const pct = (w: number, total: number) => `${Math.round((w / total) * 10000) / 100}%`;

/** Tablonun genişlik listesini baştan yazar. */
function writeWidths(table: HTMLTableElement, widths: number[]): HTMLElement[] {
  table.querySelectorAll(":scope>colgroup").forEach((g) => g.remove());
  const total = widths.reduce((a, b) => a + b, 0) || 1;
  const group = document.createElement("colgroup");
  const cols = widths.map((w) => {
    const col = document.createElement("col");
    col.style.width = pct(w, total);
    group.append(col);
    return col;
  });
  if (table.caption) table.caption.after(group); else table.prepend(group);
  return cols;
}

/**
 * Sütun ekleyen/silen işin etrafına sarılır. Liste eski sayıda kalırsa yeni
 * sütun sıfır genişlikte açılıyor, silinenin yeri boş şerit olarak duruyordu.
 */
export function keepWidths(table: HTMLTableElement, at: number, by: 1 | -1, change: () => void) {
  const listed = !!table.querySelector(":scope>colgroup");
  const w = listed && !merged(table) ? widthsOf(table) : null;
  change();
  if (!listed || !table.isConnected) return;
  if (!w?.length) { table.querySelectorAll(":scope>colgroup").forEach((g) => g.remove()); return; }
  if (by > 0) w.splice(at, 0, w.reduce((a, b) => a + b, 0) / w.length);
  else w.splice(at, 1);
  writeWidths(table, w);
}

export function columnResizer(body: HTMLElement, onDone: () => void): () => void {
  let hot: { table: HTMLTableElement; col: number } | null = null;
  let drag: { x: number; widths: number[]; total: number; cols: HTMLElement[] | null } | null = null;

  const edgeAt = (e: MouseEvent) => {
    const cell = (e.target as Element | null)?.closest?.<HTMLTableCellElement>("td,th");
    const table = cell?.closest("table");
    const row = cell?.parentElement;
    if (!cell || !table || !body.contains(table) || !(row instanceof HTMLTableRowElement)) return null;
    if (row.cells.length !== table.rows[0]?.cells.length || merged(table)) return null;
    const r = cell.getBoundingClientRect(), i = cell.cellIndex;
    if (e.clientX > r.right - 5 && cell.nextElementSibling) return { table, col: i };
    if (e.clientX < r.left + 5 && i > 0) return { table, col: i - 1 };
    return null;
  };
  const move = (e: MouseEvent) => {
    if (!drag || !hot) {
      hot = e.buttons ? null : edgeAt(e);
      body.toggleAttribute("data-col", !!hot);
      return;
    }
    e.preventDefault();
    const { widths: w, total } = drag, c = hot.col;
    /* Çizgiye yalnız dokunmak yazıyı değiştirmez; liste ilk harekette yazılır. */
    if (!drag.cols && Math.abs(e.clientX - drag.x) < 2) return;
    const cols = (drag.cols ??= writeWidths(hot.table, w));
    const d = Math.min(w[c + 1] - MIN, Math.max(MIN - w[c], e.clientX - drag.x));
    cols[c].style.width = pct(w[c] + d, total);
    cols[c + 1].style.width = pct(w[c + 1] - d, total);
  };
  const down = (e: MouseEvent) => {
    if (!hot || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const widths = widthsOf(hot.table);
    drag = { x: e.clientX, widths, total: widths.reduce((a, b) => a + b, 0) || 1, cols: null };
  };
  const up = () => {
    if (!drag) return;
    const changed = !!drag.cols;
    drag = null;
    hot = null;
    body.removeAttribute("data-col");
    if (changed) onDone();
  };

  body.addEventListener("mousedown", down, true);
  window.addEventListener("mousemove", move);
  window.addEventListener("mouseup", up);
  return () => {
    body.removeEventListener("mousedown", down, true);
    window.removeEventListener("mousemove", move);
    window.removeEventListener("mouseup", up);
  };
}
