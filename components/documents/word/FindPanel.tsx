"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { BLOCK_SELECTOR } from "./dom";

/* Aramada büyük/küçük harf TÜRKÇE katlanır (İ→i, I→ı) ve ı ile i aynı sayılır:
   "istanbul" yazan "İSTANBUL"u da bulsun. Harf harf çevrilir ki uzunluk
   değişmesin — bulunan yer metindeki yere birebir denk gelir. */
function fold(s: string, exact: boolean): string {
  const t = s.replace(/\u00a0/g, " ");
  if (exact) return t;
  return Array.from({ length: t.length }, (_, i) => {
    const l = t[i].toLocaleLowerCase("tr");
    return l === "ı" ? "i" : l.length === 1 ? l : t[i];
  }).join("");
}

/** Eşleşmeler — biçim sınırlarını (kalın, renk…) aşar, paragraf sınırını aşmaz. */
function findRanges(body: HTMLElement | null, query: string, exact: boolean): Range[] {
  const q = fold(query, exact);
  if (!body || !q) return [];
  const out: Range[] = [];
  let parts: { node: Text; start: number }[] = [];
  let text = "";
  let block: Element | null = null;
  const at = (pos: number, end: boolean) => {
    let i = parts.length - 1;
    while (i > 0 && (end ? parts[i].start >= pos : parts[i].start > pos)) i--;
    return { node: parts[i].node, offset: Math.min(parts[i].node.length, pos - parts[i].start) };
  };
  const flush = () => {
    for (let i = text.indexOf(q); i >= 0 && out.length < 5000; i = text.indexOf(q, i + q.length)) {
      const a = at(i, false), b = at(i + q.length, true);
      const r = document.createRange();
      r.setStart(a.node, a.offset);
      r.setEnd(b.node, b.offset);
      out.push(r);
    }
    parts = []; text = "";
  };
  const w = document.createTreeWalker(body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  while (w.nextNode()) {
    const n = w.currentNode;
    if (n.nodeType === 1) { if ((n as Element).tagName === "BR") text += "\n"; continue; }
    const b = n.parentElement!.closest(BLOCK_SELECTOR);
    if (b !== block) { flush(); block = b; }
    parts.push({ node: n as Text, start: text.length });
    text += fold((n as Text).data, exact);
  }
  flush();
  return out;
}

/** Vurgu tarayıcının kendi katmanında boyanır — yazının HTML'ine işaret girmez. */
function paint(all: Range[], now: Range | undefined) {
  if (typeof CSS === "undefined" || !("highlights" in CSS) || typeof Highlight === "undefined") return;
  CSS.highlights.set("doc-find", new Highlight(...all));
  if (now) CSS.highlights.set("doc-find-now", new Highlight(now)); else CSS.highlights.delete("doc-find-now");
}

/** BUL VE DEĞİŞTİR — sayfanın sağ üstünde, yazıyı kapatmadan. */
export function FindPanel({ body, version, replaceMode, onReplaceMode, onShow, onReplace, onClose }: {
  body: HTMLElement | null;
  /** Yazı her değiştiğinde artar — sonuçlar tazelensin. */
  version: number;
  replaceMode: boolean;
  onReplaceMode: (_on: boolean) => void;
  /** Eşleşmeyi görünür yere kaydır. */
  onShow: (_r: Range) => void;
  onReplace: (_r: Range, _text: string) => void;
  /** Kapanırken imleç son bulunan yere konur. */
  onClose: (_at: Range | null) => void;
}) {
  const [query, setQuery] = useState("");
  const [text, setText] = useState("");
  const [exact, setExact] = useState(false);
  const [index, setIndex] = useState(0);
  const [done, setDone] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  /* `version` hesabın girdisi değil tetikleyicisidir: yazı DOM'da durur. */
  const found = useMemo(() => (version >= 0 ? findRanges(body, query, exact) : []), [body, query, exact, version]);
  const i = found.length ? Math.min(index, found.length - 1) : 0;
  const current = found[i];

  useEffect(() => { input.current?.focus(); input.current?.select(); }, [replaceMode]);
  useEffect(() => { paint(found, current); if (current) onShow(current); }, [found, current, onShow]);
  useEffect(() => () => paint([], undefined), []);

  const go = (d: 1 | -1) => { setDone(null); if (found.length) setIndex((i + d + found.length) % found.length); };
  const close = () => onClose(current ?? null);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
    if (e.key === "Enter") { e.preventDefault(); go(e.shiftKey ? -1 : 1); }
  };
  const field = "h-8 min-w-0 flex-1 rounded-[5px] border border-line bg-surface px-2 text-[13.5px] text-ink outline-none! placeholder:text-subtle focus:border-[var(--office)] pointer-coarse:h-10 max-md:pointer-coarse:text-[16px]";
  const small = "grid size-8 shrink-0 place-items-center rounded-[5px] text-muted transition-colors duration-100 hover:bg-[#e9edef] hover:text-ink disabled:text-line-strong disabled:hover:bg-transparent pointer-coarse:size-10";
  const action = "h-8 rounded-[5px] border border-line px-3 text-[13px] font-medium text-ink transition-colors duration-100 hover:border-line-strong hover:bg-[#f4f6f7] disabled:text-line-strong disabled:hover:border-line disabled:hover:bg-transparent pointer-coarse:h-10";

  return (
    <div role="search" aria-label="Bul ve değiştir" className="anim-fade-down no-print absolute right-3 top-3 z-20 w-[min(380px,calc(100%-24px))] rounded-[8px] border border-hairline bg-surface p-2.5 shadow-pop">
      <div className="flex items-center gap-1">
        <input
          ref={input}
          value={query}
          onChange={(e) => { setQuery(e.target.value); setIndex(0); setDone(null); }}
          onKeyDown={onKey}
          placeholder="Belgede ara"
          aria-label="Belgede ara"
          className={field}
        />
        <span aria-live="polite" className="w-14 shrink-0 text-center text-[12.5px] tabular-nums text-muted">
          {query ? (found.length ? `${i + 1} / ${found.length}` : "Yok") : ""}
        </span>
        <button type="button" className={small} disabled={!found.length} onClick={() => go(-1)} aria-label="Önceki" title="Önceki (⇧Enter)"><ChevronUp size={16} aria-hidden /></button>
        <button type="button" className={small} disabled={!found.length} onClick={() => go(1)} aria-label="Sonraki" title="Sonraki (Enter)"><ChevronDown size={16} aria-hidden /></button>
        <button type="button" className={small} onClick={close} aria-label="Kapat" title="Kapat (Esc)"><X size={16} aria-hidden /></button>
      </div>
      {replaceMode && (
        <>
          <input value={text} onChange={(e) => { setText(e.target.value); setDone(null); }} onKeyDown={onKey} placeholder="Yerine yaz" aria-label="Yerine yaz" className={cn(field, "mt-1.5 w-full")} />
          <div className="mt-2 flex items-center gap-1.5">
            <button type="button" className={action} disabled={!current} onClick={() => { if (current) { onReplace(current, text); setDone(null); input.current?.focus(); } }}>Değiştir</button>
            <button
              type="button" className={action} disabled={!found.length}
              onClick={() => {
                /* Sondan başa: önceki eşleşmelerin yeri kaymaz. */
                for (let k = found.length - 1; k >= 0; k--) onReplace(found[k], text);
                setDone(found.length); setIndex(0); input.current?.focus();
              }}
            >
              Tümünü değiştir
            </button>
            {done !== null && <span role="status" className="text-[12.5px] text-success">{done} değişiklik yapıldı</span>}
          </div>
        </>
      )}
      <div className="mt-1.5 flex items-center justify-between text-[12.5px] text-muted">
        <label className="flex items-center gap-1.5 pointer-coarse:min-h-10">
          <input type="checkbox" checked={exact} onChange={(e) => { setExact(e.target.checked); setIndex(0); }} className="size-3.5 accent-[var(--office)]" />
          Büyük/küçük harf eşleşsin
        </label>
        <button type="button" onClick={() => onReplaceMode(!replaceMode)} className="rounded-[5px] px-1.5 py-0.5 font-medium text-[var(--office)] hover:bg-[var(--office-faint)] pointer-coarse:min-h-10">
          {replaceMode ? "Yalnız bul" : "Değiştir…"}
        </button>
      </div>
    </div>
  );
}
