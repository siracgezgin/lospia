"use client";

import { useState } from "react";
import { ArrowDownAZ, ArrowUpAZ, ListFilterPlus } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { MItem, MSep, Pop } from "./RibbonMenu";

/**
 * SÜZGEÇ PENCERESİ — başlıktaki okun altında açılır: sırala, temizle, değerler.
 * İşaretli değerler görünür. Yalnız GÖRÜNÜMÜ değiştirir; hiçbir satır silinmez
 * ve süzgeç tabloya kaydedilmez.
 */
export function FilterPanel({ x, y, title, values, off: initialOff, readOnly, onSort, onApply, onClose }: {
  x: number;
  y: number;
  title: string;
  values: { text: string; count: number }[];
  /** Şu an kapalı olan değerler. */
  off: string[];
  readOnly: boolean;
  onSort: (_dir: 1 | -1) => void;
  onApply: (_off: string[]) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [off, setOff] = useState<Set<string>>(() => new Set(initialOff));
  const q = query.trim().toLocaleLowerCase("tr-TR");
  const shown = q ? values.filter((v) => v.text.toLocaleLowerCase("tr-TR").includes(q)) : values;
  const allOn = shown.every((v) => !off.has(v.text));
  const toggle = (text: string, on: boolean) => setOff((prev) => {
    const next = new Set(prev);
    if (on) next.delete(text); else next.add(text);
    return next;
  });
  const row = "flex cursor-pointer items-center gap-2 px-3 py-1.5 text-[13.5px] text-ink hover:bg-[var(--office-faint)] pointer-coarse:py-2.5";
  const box = "size-4 shrink-0 accent-[var(--office)]";
  return (
    <Pop x={x} y={y} label={`${title} filtresi`} onClose={onClose} className="w-72">
      {!readOnly && (
        <>
          <MItem icon={<ArrowDownAZ size={16} />} onClick={() => onSort(1)}>A&apos;dan Z&apos;ye sırala</MItem>
          <MItem icon={<ArrowUpAZ size={16} />} onClick={() => onSort(-1)}>Z&apos;den A&apos;ya sırala</MItem>
          <MSep />
        </>
      )}
      <MItem icon={<ListFilterPlus size={15} />} disabled={initialOff.length === 0} onClick={() => onApply([])}>Bu sütunun filtresini temizle</MItem>
      <div className="px-3 pb-2 pt-1.5">
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") onApply([...off]); }}
          placeholder={`${title}: ara`}
          aria-label="Değer ara"
          className="h-8 w-full rounded-[5px] border border-line bg-surface px-2.5 text-[13.5px] text-ink placeholder:text-subtle focus:border-[var(--office)] focus-visible:outline-none! max-md:pointer-coarse:text-[16px] pointer-coarse:h-10"
        />
      </div>
      <ul className="mx-3 max-h-56 overflow-y-auto rounded-[5px] border border-hairline py-1">
        {shown.length > 1 && (
          <li>
            <label className={cn(row, "font-medium")}>
              <input type="checkbox" className={box} checked={allOn} onChange={(e) => shown.forEach((v) => toggle(v.text, e.target.checked))} />
              (Tümünü seç)
            </label>
          </li>
        )}
        {shown.map((v) => (
          <li key={v.text}>
            <label className={row}>
              <input type="checkbox" className={box} checked={!off.has(v.text)} onChange={(e) => toggle(v.text, e.target.checked)} />
              <span className={cn("min-w-0 flex-1 truncate", v.text === "" && "text-muted")}>{v.text === "" ? "(Boş)" : v.text}</span>
              <span className="shrink-0 text-[12px] tabular-nums text-subtle">{v.count}</span>
            </label>
          </li>
        ))}
        {shown.length === 0 && <li className="px-3 py-2 text-[13px] text-muted">Eşleşen değer yok</li>}
      </ul>
      <div className="flex justify-end gap-2 px-3 pb-2 pt-3">
        <button type="button" onClick={onClose} className="h-8 rounded-[5px] border border-line px-3.5 text-[13px] font-medium text-ink transition-colors duration-100 hover:bg-surface-hover pointer-coarse:h-10">İptal</button>
        <button
          type="button"
          disabled={values.every((v) => off.has(v.text))}
          onClick={() => onApply([...off])}
          className="h-8 rounded-[5px] bg-[var(--office)] px-4 text-[13px] font-semibold text-white transition-colors duration-100 hover:bg-[var(--office-dark)] disabled:opacity-50 pointer-coarse:h-10"
        >
          Tamam
        </button>
      </div>
    </Pop>
  );
}
