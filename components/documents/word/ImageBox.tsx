"use client";

import { useEffect, useRef } from "react";

const CORNERS = [
  { x: -1, y: -1, cls: "-left-[5px] -top-[5px] cursor-nwse-resize" },
  { x: 1, y: -1, cls: "-right-[5px] -top-[5px] cursor-nesw-resize" },
  { x: -1, y: 1, cls: "-bottom-[5px] -left-[5px] cursor-nesw-resize" },
  { x: 1, y: 1, cls: "-bottom-[5px] -right-[5px] cursor-nwse-resize" },
] as const;

/**
 * SEÇİLİ RESİM — çerçeve ve dört köşe tutamağı. Oran korunur (Word'deki köşe
 * davranışı). Çerçeve yazının DIŞINDA, yaprağın üstünde durur: kaydedilen
 * HTML'e girmez. Resim ya da metin yer değiştirdikçe konumunu kendisi izler.
 */
export function ImageBox({ img, sheet, onDone }: { img: HTMLImageElement; sheet: HTMLElement; onDone: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; w: number; dir: number } | null>(null);
  const scale = () => sheet.getBoundingClientRect().width / sheet.offsetWidth || 1;

  useEffect(() => {
    const body = img.closest<HTMLElement>(".doc-body");
    const place = () => {
      if (!box.current) return;
      const s = sheet.getBoundingClientRect(), r = img.getBoundingClientRect(), k = s.width / sheet.offsetWidth || 1;
      Object.assign(box.current.style, {
        left: `${(r.left - s.left) / k}px`, top: `${(r.top - s.top) / k}px`, width: `${r.width / k}px`, height: `${r.height / k}px`,
      });
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(img);
    if (body) ro.observe(body);
    body?.addEventListener("input", place);
    return () => { ro.disconnect(); body?.removeEventListener("input", place); };
  }, [img, sheet]);

  return (
    <div ref={box} className="no-print pointer-events-none absolute z-[2] outline-2 outline-[var(--office)]">
      {CORNERS.map((c) => (
        <span
          key={c.cls}
          onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, w: img.getBoundingClientRect().width / scale(), dir: c.x }; }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            const max = img.closest<HTMLElement>(".doc-body")?.offsetWidth ?? 600;
            img.style.width = `${Math.round(Math.min(max, Math.max(24, d.w + ((e.clientX - d.x) / scale()) * d.dir)))}px`;
            img.style.height = "auto";
          }}
          onPointerUp={() => { if (drag.current) { drag.current = null; onDone(); } }}
          onPointerCancel={() => { drag.current = null; }}
          className={`pointer-events-auto absolute size-[10px] touch-none rounded-[2px] border-[1.5px] border-[var(--office)] bg-white pointer-coarse:size-[18px] ${c.cls}`}
        />
      ))}
    </div>
  );
}
