"use client";

import { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { RotateCcw, X } from "lucide-react";
import { useKeyLabel } from "@/lib/utils/use-key-label";

export interface PlanNotice {
  id: number;
  text: string;
  /** Koyu yazılan ad. */
  name?: string;
  tone?: "danger";
  undo?: () => void;
}

const subscribe = () => () => {};

/**
 * TAŞIMA ŞERİDİ — "Kalandar → 13 Şubat · Geri al".
 *
 * Sürüklemek kolaydır, yanlış hücreye bırakmak da. Onay sormak yerine geri
 * alınır: şerit 8 saniye durur, ⌘Z / Ctrl+Z aynı işi görür (yazı alanında
 * değil — orada tarayıcının kendi geri alması geçerli). Hata kendiliğinden
 * kaybolmaz. Biçim takvimdeki "Geri al" şeridiyle aynı (MeetingUndoBar).
 */
export function PlanUndoBar({ notice, onClose }: { notice: PlanNotice | null; onClose: () => void }) {
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);
  const keyLabel = useKeyLabel();

  useEffect(() => {
    if (!notice) return;
    const t = notice.tone === "danger" ? null : window.setTimeout(onClose, 8000);
    function onKey(e: KeyboardEvent) {
      if (!notice?.undo || e.key.toLowerCase() !== "z" || (!e.metaKey && !e.ctrlKey) || e.shiftKey) return;
      const el = document.activeElement as HTMLElement | null;
      if (el?.tagName === "INPUT" || el?.tagName === "TEXTAREA" || el?.isContentEditable) return;
      e.preventDefault();
      notice.undo();
    }
    document.addEventListener("keydown", onKey);
    return () => {
      if (t) window.clearTimeout(t);
      document.removeEventListener("keydown", onKey);
    };
  }, [notice, onClose]);

  if (!notice || !mounted) return null;
  return createPortal(
    <div className="mb-bottom-nav pointer-events-none fixed inset-x-0 bottom-4 z-[110] flex justify-center px-4 md:mb-0">
      <div
        key={notice.id}
        role={notice.tone === "danger" ? "alert" : "status"}
        className="anim-fade-up pointer-events-auto flex max-w-full items-center gap-3 rounded-card border border-hairline bg-surface py-2.5 pl-4 pr-2.5 shadow-pop"
      >
        <span className="min-w-0 truncate text-[13.5px] text-ink">
          {notice.name && <span className="font-semibold">{notice.name} </span>}
          <span className={notice.tone === "danger" ? "font-medium text-danger" : "text-muted"}>{notice.text}</span>
        </span>
        {notice.undo && (
          <button
            type="button"
            onClick={notice.undo}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-control bg-brand px-3.5 text-[13.5px] font-medium text-white transition-colors duration-150 hover:bg-brand-strong sm:h-8 sm:px-3 sm:text-[13px]"
          >
            <RotateCcw size={14} aria-hidden /> Geri al
            <kbd className="ml-1 hidden rounded border border-white/30 px-1 text-[11px] font-medium leading-[16px] text-white/80 pointer-fine:inline">{keyLabel("Z")}</kbd>
          </button>
        )}
        <button
          type="button" onClick={onClose} aria-label="Kapat"
          className="tap-target grid size-8 shrink-0 place-items-center rounded-control text-subtle transition-colors duration-150 hover:bg-surface-muted hover:text-ink"
        >
          <X size={15} aria-hidden />
        </button>
      </div>
    </div>,
    document.body,
  );
}
