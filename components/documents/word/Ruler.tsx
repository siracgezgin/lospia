"use client";

import { useMemo, useRef, useState } from "react";
import { cleanSetup, CM, pageBox, type PageSetup } from "./setup";
import { trNum } from "./dom";

const H = 20;
const snap = (cm: number) => Math.round(cm * 4) / 4;

/**
 * CETVEL — kenar boşlukları gri, yazı alanı beyaz; sıfır sol kenardadır (Word).
 * Sınırlar sürüklenir: kenar boşluğu bütün sayfaları, alttaki küçük tutamaklar
 * imlecin bulunduğu paragrafın girintisini değiştirir. Kaydırınca üstte durur;
 * sayfayla aynı kabın içinde olduğu için yakınlaştırmaya kendiliğinden uyar.
 */
export function Ruler({ setup, left, right, readOnly, onSetup, onIndent }: {
  setup: PageSetup;
  /** Paragraf girintisi (cm). */
  left: number; right: number;
  readOnly: boolean;
  onSetup: (_s: PageSetup) => void;
  onIndent: (_p: { left?: number; right?: number }) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState<{ kind: string; at: number } | null>(null);
  const box = pageBox(setup);
  const width = setup.landscape ? 29.7 : 21;

  const ticks = useMemo(() => {
    const out: { x: number; n: number }[] = [];
    for (let q = Math.ceil(-setup.left * 4); q <= (width - setup.left) * 4; q++) out.push({ x: (setup.left + q / 4) * CM, n: q / 4 });
    return out;
  }, [setup.left, width]);

  const handles = [
    { kind: "ml", label: "Sol kenar boşluğu", at: setup.left, min: 0, max: 8, put: (v: number) => onSetup(cleanSetup({ ...setup, left: v })) },
    { kind: "mr", label: "Sağ kenar boşluğu", at: width - setup.right, min: width - 8, max: width, put: (v: number) => onSetup(cleanSetup({ ...setup, right: width - v })) },
    { kind: "il", label: "Sol girinti", at: setup.left + left, min: setup.left, max: width - setup.right - 2, put: (v: number) => onIndent({ left: Math.max(0, v - setup.left) }) },
    { kind: "ir", label: "Sağ girinti", at: width - setup.right - right, min: setup.left + 2, max: width - setup.right, put: (v: number) => onIndent({ right: Math.max(0, width - setup.right - v) }) },
  ];

  return (
    <div ref={ref} className="no-print sticky top-0 z-[5] select-none" style={{ width: box.w, height: H }}>
      <svg width={box.w} height={H} aria-hidden className="absolute inset-0 block shadow-[0_1px_0_rgba(16,23,28,.14)]">
        <rect width={box.w} height={H} fill="#cfd4d8" />
        <rect x={box.left} width={box.contentW} height={H} fill="#fff" />
        {ticks.map(({ x, n }) => Number.isInteger(n)
          ? n !== 0 && <text key={n} x={x} y={14} textAnchor="middle" fontSize={10} fill="#4d5960">{Math.abs(n)}</text>
          : <line key={n} x1={x} x2={x} y1={n % 0.5 === 0 ? 7 : 8.5} y2={n % 0.5 === 0 ? 13 : 11.5} stroke="#7a868e" strokeWidth={1} />)}
      </svg>
      {!readOnly && handles.map((h) => {
        const at = live?.kind === h.kind ? live.at : h.at;
        const margin = h.kind[0] === "m";
        const move = (e: React.PointerEvent) => {
          const r = ref.current!.getBoundingClientRect();
          return Math.min(h.max, Math.max(h.min, snap(((e.clientX - r.left) / (r.width / box.w)) / CM)));
        };
        return (
          <div
            key={h.kind}
            role="slider"
            tabIndex={0}
            aria-label={h.label}
            aria-valuemin={0}
            aria-valuemax={Math.round(h.max - h.min)}
            aria-valuenow={Math.round(Math.abs(h.at - (h.kind === "ml" ? 0 : h.kind === "mr" ? width : h.kind === "il" ? setup.left : width - setup.right)) * 100) / 100}
            title={h.label}
            onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setLive({ kind: h.kind, at: h.at }); }}
            onPointerMove={(e) => { if (live?.kind === h.kind) setLive({ kind: h.kind, at: move(e) }); }}
            onPointerUp={(e) => { if (live?.kind !== h.kind) return; const v = move(e); setLive(null); if (Math.abs(v - h.at) > 0.01) h.put(v); }}
            onPointerCancel={() => setLive(null)}
            onKeyDown={(e) => {
              const d = e.key === "ArrowRight" ? 0.25 : e.key === "ArrowLeft" ? -0.25 : 0;
              if (d) { e.preventDefault(); h.put(Math.min(h.max, Math.max(h.min, h.at + d))); }
            }}
            className={margin ? "absolute top-0 cursor-ew-resize touch-none focus-visible:outline-2 focus-visible:outline-[var(--office)]" : "absolute bottom-0 cursor-ew-resize touch-none focus-visible:outline-2 focus-visible:outline-[var(--office)]"}
            style={margin ? { left: at * CM - 4, width: 8, height: 11 } : { left: at * CM - 6, width: 12, height: 9 }}
          >
            {!margin && (
              <svg width={12} height={9} aria-hidden className="block"><path d="M2 8.500V4.200L6 .8l4 3.400v4.300Z" fill="#fff" stroke="#5b6872" strokeWidth={1} strokeLinejoin="round" /></svg>
            )}
            {live?.kind === h.kind && (
              <span className="absolute left-1/2 top-[22px] -translate-x-1/2 whitespace-nowrap rounded-[4px] bg-ink px-1.5 py-0.5 text-[12px] tabular-nums text-white">
                {trNum(Math.round(Math.abs(at - (h.kind === "ml" ? 0 : h.kind === "mr" ? width : h.kind === "il" ? setup.left : width - setup.right)) * 100) / 100)} cm
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
