"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Copy, List, MoveLeft, MoveRight, Pencil, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { ColorMenu, MItem, MSep, MTitle, Pop } from "./RibbonMenu";

/**
 * SAYFA SEKMELERİ — Excel'in alt şeridi.
 *
 * Etkin sekme beyaz, yazısı ve altı yeşil. Seçenekler sağ tıkla açılır; sağ
 * tıkı olmayan (telefon) ya da bilmeyen için etkin sekmede aynı listeyi açan
 * küçük bir ok HER ZAMAN durur. Otuz dokuz sayfalık dosyada (AFR-AF) sekmeler
 * yana kayar, "+" yerinde kalır; soldaki liste bütün sayfaları gösterir.
 */
export interface TabCommands {
  select: (_i: number) => void;
  add: () => void;
  rename: (_i: number, _name: string) => void;
  remove: (_i: number) => void;
  duplicate: (_i: number) => void;
  move: (_i: number, _dir: -1 | 1) => void;
  color: (_i: number, _hex: string) => void;
}

export function SheetTabs({ sheets, active, readOnly, cmd }: {
  sheets: { id: string; name: string; tab?: string }[];
  active: number;
  readOnly: boolean;
  cmd: TabCommands;
}) {
  const [menu, setMenu] = useState<{ i: number; x: number; y: number; color?: boolean } | null>(null);
  const [all, setAll] = useState<{ x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState<{ i: number; draft: string } | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  /* Etkin sekme görünür alana gelir (listeden seçilen, yeni eklenen sayfa). */
  useEffect(() => {
    strip.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, sheets.length]);

  const finish = (save: boolean) => {
    if (renaming && save) cmd.rename(renaming.i, renaming.draft);
    setRenaming(null);
  };
  const square = "grid size-8 shrink-0 place-items-center rounded-[6px] text-muted transition-colors duration-100 hover:bg-[#dfe5e8] hover:text-ink pointer-coarse:size-10";

  return (
    <div className="flex h-9 shrink-0 items-stretch gap-0.5 border-t border-line bg-[#f0f2f3] px-1.5 pointer-coarse:h-11">
      <button
        type="button" aria-label="Bütün sayfalar" title="Bütün sayfalar" aria-haspopup="menu"
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); setAll({ x: b.left, y: b.top - 340 }); }}
        className={cn(square, "self-center")}
      >
        <List size={16} aria-hidden />
      </button>
      <div ref={strip} role="tablist" aria-label="Sayfalar" className="flex min-w-0 items-stretch overflow-x-auto no-scrollbar">
        {sheets.map((s, i) => {
          const on = i === active;
          if (renaming?.i === i) {
            return (
              <input
                key={s.id}
                autoFocus
                value={renaming.draft}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setRenaming({ i, draft: e.target.value })}
                onBlur={() => finish(true)}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Enter") finish(true);
                  if (e.key === "Escape") finish(false);
                }}
                aria-label="Sayfa adı"
                maxLength={60}
                className="my-1 w-36 shrink-0 rounded-[4px] border border-[var(--office)] bg-surface px-2 text-[13px] text-ink focus-visible:outline-none! max-md:pointer-coarse:text-[16px]"
              />
            );
          }
          return (
            <span
              key={s.id}
              onContextMenu={(e) => { if (readOnly) return; e.preventDefault(); cmd.select(i); setMenu({ i, x: e.clientX, y: e.clientY - 280 }); }}
              className={cn(
                "relative flex shrink-0 items-center border-r border-line transition-colors duration-100",
                on ? "bg-surface" : "hover:bg-white/70",
              )}
            >
              <button
                type="button"
                role="tab"
                aria-selected={on}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => cmd.select(i)}
                onDoubleClick={() => { if (!readOnly) setRenaming({ i, draft: s.name }); }}
                title={s.name}
                className={cn(
                  "h-full max-w-52 truncate pl-3.5 text-[13px]",
                  on && !readOnly ? "pr-1" : "pr-3.5",
                  on ? "font-semibold text-[var(--office-dark)]" : "text-muted",
                )}
              >
                {s.name}
              </button>
              {on && !readOnly && (
                <button
                  type="button"
                  aria-label={`${s.name}: sayfa seçenekleri`}
                  title="Sayfa seçenekleri"
                  aria-haspopup="menu"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); setMenu({ i, x: b.left, y: b.top - 290 }); }}
                  className="mr-1 grid size-6 place-items-center rounded-[4px] text-subtle transition-colors duration-100 hover:bg-[#e9edef] hover:text-ink pointer-coarse:size-9"
                >
                  <ChevronDown size={13} aria-hidden />
                </button>
              )}
              {(on || s.tab) && <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px]" style={{ background: s.tab ?? "var(--office)" }} />}
            </span>
          );
        })}
      </div>
      {!readOnly && (
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={cmd.add} title="Yeni sayfa" aria-label="Yeni sayfa" className={cn(square, "self-center")}>
          <Plus size={17} aria-hidden />
        </button>
      )}

      {all && (
        <Pop x={all.x} y={all.y} label="Bütün sayfalar" onClose={() => setAll(null)} className="max-h-[330px]">
          {sheets.map((s, i) => (
            <MItem key={s.id} checked={i === active} onClick={() => { cmd.select(i); setAll(null); }}>{s.name}</MItem>
          ))}
        </Pop>
      )}
      {menu && (
        <Pop x={menu.x} y={menu.y} label="Sayfa" onClose={() => setMenu(null)}>
          {menu.color ? (
            <>
              <MTitle>Sekme rengi</MTitle>
              <ColorMenu none="Renk yok" value={sheets[menu.i]?.tab} onPick={(hex) => { cmd.color(menu.i, hex); setMenu(null); }} />
            </>
          ) : (
            <>
              <MItem icon={<Pencil size={15} />} onClick={() => { setRenaming({ i: menu.i, draft: sheets[menu.i].name }); setMenu(null); }}>Yeniden adlandır</MItem>
              <MItem icon={<Copy size={15} />} onClick={() => { cmd.duplicate(menu.i); setMenu(null); }}>Kopyasını oluştur</MItem>
              <MItem icon={<span className="size-3.5 rounded-[3px] ring-1 ring-black/20" style={{ background: sheets[menu.i]?.tab ?? "#fff" }} />} onClick={() => setMenu({ ...menu, color: true })}>Sekme rengi</MItem>
              <MSep />
              <MItem icon={<MoveLeft size={15} />} disabled={menu.i === 0} onClick={() => { cmd.move(menu.i, -1); setMenu(null); }}>Sola taşı</MItem>
              <MItem icon={<MoveRight size={15} />} disabled={menu.i === sheets.length - 1} onClick={() => { cmd.move(menu.i, 1); setMenu(null); }}>Sağa taşı</MItem>
              <MSep />
              <MItem icon={<Trash2 size={15} />} danger disabled={sheets.length <= 1} onClick={() => { cmd.remove(menu.i); setMenu(null); }}>Sil</MItem>
            </>
          )}
        </Pop>
      )}
    </div>
  );
}
