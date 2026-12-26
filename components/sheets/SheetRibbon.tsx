"use client";

import { useEffect, useRef, useState } from "react";
import {
  AArrowDown, AArrowUp, AlignCenter, AlignLeft, AlignRight, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart, ArrowDownAZ, ArrowUpAZ, Baseline, BetweenHorizontalStart, BetweenVerticalStart, Bold, CalendarPlus,
  ChevronLeft, ChevronRight, ClipboardPaste, Copy, CopyMinus, DecimalsArrowLeft, DecimalsArrowRight, Eraser, EyeOff, Eye, Fullscreen, Grid2x2, ImageOff,
  ImagePlus, IndentDecrease, IndentIncrease, Italic, Link2, ListFilter, ListFilterPlus, Omega, Paintbrush, PaintBucket, Percent,
  Redo2, RulerDimensionLine, Scissors, Search, Sigma, Snowflake, SquareFunction, Strikethrough, TableCellsMerge, TableCellsSplit,
  Trash2, Underline, Undo2, WrapText, ZoomIn, ZoomOut,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { useKeyLabel } from "@/lib/utils/use-key-label";
import { Ribbon, RibbonButton, RibbonGroup, RibbonRow, RibbonRows, RibbonSelect, RibbonTabs } from "@/components/office/Office";
import { DEFAULT_FONT, DEFAULT_PT, FONT_CHOICES, SIZE_CHOICES } from "@/lib/sheets/fonts";
import { NUMBER_FORMAT_LABELS } from "@/lib/sheets/format";
import { FUNCTIONS, suggest, type SheetFunction } from "@/lib/sheets/refs";
import type { CellStyle, NumberFormat } from "@/lib/sheets/model";
import { ColorMenu, MenuButton, MItem, MSep, MTitle } from "./RibbonMenu";

export type RibbonTab = "giris" | "ekle" | "formuller" | "veri" | "gorunum";
export type PasteMode = "all" | "values" | "formulas" | "formats";
export type BorderKind = "none" | "all" | "out" | "thick" | "t" | "b" | "l" | "r" | "double" | "tb";
export type MergeKind = "center" | "across" | "merge" | "split";
export type SumKind = "TOPLA" | "ORTALAMA" | "SAY" | "MAX" | "MIN";
export type ClearKind = "all" | "formats" | "contents" | "links" | "images";
export interface Pen { line: string; color: string }

/** Şeridin yaptırdığı işler — hepsi düzenleyicide, seçime uygulanır. */
export interface SheetCommands {
  undo: () => void;
  redo: () => void;
  paste: (_mode: PasteMode) => void;
  copy: () => void;
  cut: () => void;
  painter: () => void;
  style: (_patch: Partial<CellStyle>) => void;
  stepSize: (_dir: 1 | -1) => void;
  border: (_kind: BorderKind) => void;
  pen: (_patch: Partial<Pen>) => void;
  merge: (_kind: MergeKind) => void;
  format: (_n: NumberFormat, _nf?: string) => void;
  decimals: (_dir: 1 | -1) => void;
  insert: (_what: "above" | "below" | "left" | "right" | "sheet") => void;
  remove: (_what: "rows" | "cols" | "sheet") => void;
  size: (_axis: "row" | "col", _units: number) => void;
  fit: (_axis: "row" | "col") => void;
  hide: (_axis: "row" | "col", _on: boolean) => void;
  sum: (_kind: SumKind) => void;
  clear: (_kind: ClearKind) => void;
  sort: (_dir: 1 | -1) => void;
  filter: () => void;
  clearFilter: () => void;
  dedupe: () => void;
  find: () => void;
  image: () => void;
  imageSize: (_delta: 1 | -1) => void;
  link: () => void;
  text: (_t: string) => void;
  today: () => void;
  fn: (_name: string) => void;
  freeze: (_kind: "cell" | "row" | "col" | "none") => void;
  zoom: (_v: number) => void;
}

export interface RibbonView {
  grid: boolean;
  heads: boolean;
  fx: boolean;
  formulas: boolean;
  set: (_k: "grid" | "heads" | "fx" | "formulas", _on: boolean) => void;
}

interface Props {
  tab: RibbonTab;
  onTab: (_t: RibbonTab) => void;
  readOnly: boolean;
  /** Etkin hücrenin geçerli biçimi. */
  s: CellStyle;
  /** Etkin hücrenin dikey yeri (varsayılan dahil). */
  va: "t" | "m" | "b";
  cmd: SheetCommands;
  view: RibbonView;
  can: { undo: boolean; redo: boolean };
  painting: boolean;
  merged: boolean;
  frozen: boolean;
  filtering: boolean;
  /** Süzgeç açık VE bir şey gizliyor. */
  filtered: boolean;
  finding: boolean;
  hasImage: boolean;
  pen: Pen;
  /** Seçili satırın punto, sütunun karakter cinsinden ölçüsü. */
  rowPt: number;
  colCh: number;
}

/** Geniş ekranda adı da yazan küçük düğme içi (≥1560 px). */
const Named = ({ icon, name }: { icon: React.ReactNode; name: string }) => (
  <>{icon}<span className="hidden whitespace-nowrap min-[1560px]:inline">{name}</span></>
);

const SYMBOLS = ["₺", "$", "€", "£", "%", "°", "±", "×", "÷", "≈", "≤", "≥", "½", "¼", "²", "³", "✓", "✗", "★", "•", "→", "←", "↑", "↓", "…", "–", "«", "»", "©", "®", "™", "№"];

export function SheetRibbon(p: Props) {
  const tabs: { key: RibbonTab; label: string }[] = p.readOnly
    ? [{ key: "gorunum", label: "Görünüm" }]
    : [{ key: "giris", label: "Giriş" }, { key: "ekle", label: "Ekle" }, { key: "formuller", label: "Formüller" }, { key: "veri", label: "Veri" }, { key: "gorunum", label: "Görünüm" }];
  const tab = p.readOnly ? "gorunum" : p.tab;
  return (
    <>
      <RibbonTabs tabs={tabs} active={tab} onChange={p.onTab} />
      <Strip key={tab}>
        {tab === "giris" && <Home {...p} />}
        {tab === "ekle" && <Insert {...p} />}
        {tab === "formuller" && <Formulas {...p} />}
        {tab === "veri" && <Data {...p} />}
        {tab === "gorunum" && <View {...p} />}
      </Strip>
    </>
  );
}

/** Şerit + kaydırma okları. Dar pencerede sağdaki gruplar (Bul, Sırala) ekranın
 *  dışında kalıyor, yana kaydıramayan fareyle ulaşılamıyordu. */
function Strip({ children }: { children: React.ReactNode }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ l: false, r: false });
  const bar = () => wrap.current?.querySelector<HTMLElement>('[role="toolbar"]');
  useEffect(() => {
    const el = wrap.current?.querySelector<HTMLElement>('[role="toolbar"]');
    if (!el) return;
    const read = () => {
      const l = el.scrollLeft > 4, r = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
      setEdge((p) => (p.l === l && p.r === r ? p : { l, r }));
    };
    const ro = new ResizeObserver(read);
    ro.observe(el);
    el.addEventListener("scroll", read, { passive: true });
    return () => { ro.disconnect(); el.removeEventListener("scroll", read); };
  }, []);
  const arrow = "absolute top-0 z-[1] grid h-[calc(100%-6px)] w-7 place-items-center bg-surface text-muted transition-colors duration-100 hover:bg-[#e9edef] hover:text-ink";
  return (
    <div ref={wrap} className="relative shrink-0">
      <Ribbon>{children}</Ribbon>
      {edge.l && (
        <button type="button" aria-label="Şeridi sola kaydır" onMouseDown={(e) => e.preventDefault()} onClick={() => bar()?.scrollBy({ left: -360, behavior: "smooth" })} className={cn(arrow, "left-1.5 rounded-l-[8px] shadow-[4px_0_8px_-4px_rgba(16,23,28,0.25)] sm:left-2")}>
          <ChevronLeft size={16} aria-hidden />
        </button>
      )}
      {edge.r && (
        <button type="button" aria-label="Şeridi sağa kaydır" onMouseDown={(e) => e.preventDefault()} onClick={() => bar()?.scrollBy({ left: 360, behavior: "smooth" })} className={cn(arrow, "right-1.5 rounded-r-[8px] shadow-[-4px_0_8px_-4px_rgba(16,23,28,0.25)] sm:right-2")}>
          <ChevronRight size={16} aria-hidden />
        </button>
      )}
    </div>
  );
}

function Home({ s, va, cmd, can, painting, merged, filtering, filtered, finding, hasImage, pen, rowPt, colCh }: Props) {
  const key = useKeyLabel();
  /* Boya kovası ve yazı rengi son seçileni hatırlar: düğmenin kendisi onu
     uygular, ok yeni renk seçtirir (Excel'deki gibi). */
  const [fill, setFill] = useState("#ffff00");
  const [ink, setInk] = useState("#c00000");
  const font = s.ff ?? DEFAULT_FONT, size = s.fs ?? DEFAULT_PT;
  const bar = (color: string) => <span className="absolute inset-x-0 -bottom-[3px] h-[3px] rounded-[1px]" style={{ background: color }} />;
  return (
    <>
      <RibbonGroup label="Geri Al">
        <RibbonRows>
          <RibbonButton icon={<Undo2 size={17} />} label="Geri al" title={`Geri al (${key("Z")})`} disabled={!can.undo} onClick={cmd.undo} />
          <RibbonButton icon={<Redo2 size={17} />} label="Yinele" title={`Yinele (${key("Y")})`} disabled={!can.redo} onClick={cmd.redo} />
        </RibbonRows>
      </RibbonGroup>

      <RibbonGroup label="Pano">
        <MenuButton label="Yapıştır" title={`Yapıştır (${key("V")})`} size="lg" icon={<ClipboardPaste size={24} strokeWidth={1.6} />} onMain={() => cmd.paste("all")}>
          {(close) => (
            <>
              <MItem icon={<ClipboardPaste size={15} />} hint={key("V")} onClick={() => { cmd.paste("all"); close(); }}>Yapıştır</MItem>
              <MItem onClick={() => { cmd.paste("values"); close(); }}>Yalnız değerler</MItem>
              <MItem onClick={() => { cmd.paste("formulas"); close(); }}>Yalnız formüller</MItem>
              <MItem onClick={() => { cmd.paste("formats"); close(); }}>Yalnız biçim</MItem>
            </>
          )}
        </MenuButton>
        <RibbonRows>
          <RibbonRow>
            <RibbonButton icon={<Named icon={<Scissors size={16} />} name="Kes" />} label="Kes" title={`Kes (${key("X")})`} onClick={cmd.cut} />
            <RibbonButton icon={<Named icon={<Copy size={16} />} name="Kopyala" />} label="Kopyala" title={`Kopyala (${key("C")})`} onClick={cmd.copy} />
          </RibbonRow>
          <RibbonButton icon={<Named icon={<Paintbrush size={16} />} name="Biçim Boyacısı" />} label="Biçim Boyacısı" title="Biçim boyacısı — biçimi başka hücrelere taşır" active={painting} onClick={cmd.painter} />
        </RibbonRows>
      </RibbonGroup>

      <RibbonGroup label="Yazı Tipi">
        <RibbonRows>
          <RibbonRow>
            <RibbonSelect aria-label="Yazı tipi" value={font} onChange={(e) => cmd.style({ ff: e.target.value })} className="w-[132px]">
              {!FONT_CHOICES.includes(font) && <option value={font}>{font}</option>}
              {FONT_CHOICES.map((f) => <option key={f} value={f}>{f}</option>)}
            </RibbonSelect>
            <RibbonSelect aria-label="Punto" value={size} onChange={(e) => cmd.style({ fs: Number(e.target.value) })} className="w-[58px] tabular-nums">
              {!SIZE_CHOICES.includes(size) && <option value={size}>{String(size).replace(".", ",")}</option>}
              {SIZE_CHOICES.map((n) => <option key={n} value={n}>{n}</option>)}
            </RibbonSelect>
            <RibbonButton icon={<AArrowUp size={18} />} label="Yazı tipini büyüt" onClick={() => cmd.stepSize(1)} />
            <RibbonButton icon={<AArrowDown size={18} />} label="Yazı tipini küçült" onClick={() => cmd.stepSize(-1)} />
          </RibbonRow>
          <RibbonRow>
            <RibbonButton icon={<Bold size={16} strokeWidth={2.6} />} label="Kalın" title={`Kalın (${key("B")})`} active={!!s.b} onClick={() => cmd.style({ b: !s.b })} />
            <RibbonButton icon={<Italic size={16} />} label="İtalik" title={`İtalik (${key("I")})`} active={!!s.i} onClick={() => cmd.style({ i: !s.i })} />
            <RibbonButton icon={<Underline size={16} />} label="Altı çizili" title={`Altı çizili (${key("U")})`} active={!!s.u} onClick={() => cmd.style({ u: !s.u })} />
            <RibbonButton icon={<Strikethrough size={16} />} label="Üstü çizili" title={`Üstü çizili (${key("X", true)})`} active={!!s.x} onClick={() => cmd.style({ x: !s.x })} />
            <Borders pen={pen} cmd={cmd} />
            <MenuButton label="Dolgu rengi" onMain={() => cmd.style({ bg: fill })} icon={<span className="relative"><PaintBucket size={16} />{bar(fill || "transparent")}</span>}>
              {(close) => <ColorMenu value={s.bg} none="Dolgu yok" onPick={(c) => { if (c) setFill(c); cmd.style({ bg: c }); close(); }} />}
            </MenuButton>
            <MenuButton label="Yazı tipi rengi" onMain={() => cmd.style({ fg: ink })} icon={<span className="relative"><Baseline size={16} />{bar(ink)}</span>}>
              {(close) => <ColorMenu value={s.fg} none="Otomatik" onPick={(c) => { if (c) setInk(c); cmd.style({ fg: c }); close(); }} />}
            </MenuButton>
          </RibbonRow>
        </RibbonRows>
      </RibbonGroup>

      <RibbonGroup label="Hizalama">
        <RibbonRows>
          <RibbonRow>
            <RibbonButton icon={<AlignVerticalJustifyStart size={16} />} label="Üste hizala" active={va === "t"} onClick={() => cmd.style({ va: "t" })} />
            <RibbonButton icon={<AlignVerticalJustifyCenter size={16} />} label="Ortaya hizala" active={va === "m"} onClick={() => cmd.style({ va: "m" })} />
            <RibbonButton icon={<AlignVerticalJustifyEnd size={16} />} label="Alta hizala" active={va === "b"} onClick={() => cmd.style({ va: "b" })} />
            <RibbonButton icon={<IndentDecrease size={16} />} label="Girintiyi azalt" disabled={!s.ind} onClick={() => cmd.style({ ind: Math.max(0, (s.ind ?? 0) - 1) })} />
            <RibbonButton icon={<IndentIncrease size={16} />} label="Girintiyi artır" onClick={() => cmd.style({ ind: Math.min(15, (s.ind ?? 0) + 1), ...(s.a === "c" ? { a: "l" as const } : {}) })} />
          </RibbonRow>
          <RibbonRow>
            <RibbonButton icon={<AlignLeft size={16} />} label="Sola hizala" active={s.a === "l"} onClick={() => cmd.style({ a: s.a === "l" ? undefined : "l" })} />
            <RibbonButton icon={<AlignCenter size={16} />} label="Ortala" active={s.a === "c"} onClick={() => cmd.style({ a: s.a === "c" ? undefined : "c" })} />
            <RibbonButton icon={<AlignRight size={16} />} label="Sağa hizala" active={s.a === "r"} onClick={() => cmd.style({ a: s.a === "r" ? undefined : "r" })} />
          </RibbonRow>
        </RibbonRows>
        <RibbonRows>
          <RibbonButton icon={<WrapText size={16} />} label="Metni Kaydır" showLabel active={!!s.w} onClick={() => cmd.style({ w: !s.w })} className="justify-start" />
          <MenuButton label="Birleştir ve Ortala" showLabel icon={<TableCellsMerge size={16} />} active={merged} onMain={() => cmd.merge(merged ? "split" : "center")}>
            {(close) => (
              <>
                <MItem icon={<TableCellsMerge size={15} />} onClick={() => { cmd.merge("center"); close(); }}>Birleştir ve ortala</MItem>
                <MItem onClick={() => { cmd.merge("across"); close(); }}>Satır satır birleştir</MItem>
                <MItem onClick={() => { cmd.merge("merge"); close(); }}>Hücreleri birleştir</MItem>
                <MItem icon={<TableCellsSplit size={15} />} disabled={!merged} onClick={() => { cmd.merge("split"); close(); }}>Hücreleri çöz</MItem>
              </>
            )}
          </MenuButton>
        </RibbonRows>
      </RibbonGroup>

      <RibbonGroup label="Sayı">
        <RibbonRows>
          <RibbonSelect aria-label="Sayı biçimi" value={s.n ?? "auto"} onChange={(e) => cmd.format(e.target.value as NumberFormat)} className="w-[152px]">
            {NUMBER_FORMAT_LABELS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
          </RibbonSelect>
          <RibbonRow>
            <MenuButton label="Para birimi" active={s.n === "money"} onMain={() => cmd.format("money")} icon={<span className="text-[15px] font-semibold leading-none">₺</span>}>
              {(close) => (
                <>
                  <MItem hint="₺1.250,00" onClick={() => { cmd.format("money"); close(); }}>Türk lirası</MItem>
                  <MItem hint="$1.250,00" onClick={() => { cmd.format("money", "[$$-409]#,##0.00"); close(); }}>ABD doları</MItem>
                  <MItem hint="€1.250,00" onClick={() => { cmd.format("money", "[$€-407]#,##0.00"); close(); }}>Euro</MItem>
                  <MItem hint="£1.250,00" onClick={() => { cmd.format("money", "[$£-809]#,##0.00"); close(); }}>Sterlin</MItem>
                </>
              )}
            </MenuButton>
            <RibbonButton icon={<Percent size={15} />} label="Yüzde stili" active={s.n === "percent"} onClick={() => cmd.format("percent")} />
            <RibbonButton icon={<span className="text-[12px] font-semibold leading-none tracking-tight">000</span>} label="Binlik ayracı" active={s.n === "number"} onClick={() => cmd.format("number")} />
            <RibbonButton icon={<DecimalsArrowRight size={17} />} label="Ondalık artır" onClick={() => cmd.decimals(1)} />
            <RibbonButton icon={<DecimalsArrowLeft size={17} />} label="Ondalık azalt" onClick={() => cmd.decimals(-1)} />
          </RibbonRow>
        </RibbonRows>
      </RibbonGroup>

      <RibbonGroup label="Hücreler">
        <MenuButton label="Ekle" size="lg" icon={<BetweenHorizontalStart size={23} strokeWidth={1.6} />}>
          {(close) => (
            <>
              <MItem onClick={() => { cmd.insert("above"); close(); }}>Üste satır ekle</MItem>
              <MItem onClick={() => { cmd.insert("below"); close(); }}>Alta satır ekle</MItem>
              <MSep />
              <MItem onClick={() => { cmd.insert("left"); close(); }}>Sola sütun ekle</MItem>
              <MItem onClick={() => { cmd.insert("right"); close(); }}>Sağa sütun ekle</MItem>
              <MSep />
              <MItem onClick={() => { cmd.insert("sheet"); close(); }}>Sayfa ekle</MItem>
            </>
          )}
        </MenuButton>
        <MenuButton label="Sil" size="lg" icon={<Trash2 size={22} strokeWidth={1.6} />}>
          {(close) => (
            <>
              <MItem onClick={() => { cmd.remove("rows"); close(); }}>Seçili satırları sil</MItem>
              <MItem onClick={() => { cmd.remove("cols"); close(); }}>Seçili sütunları sil</MItem>
              <MSep />
              <MItem onClick={() => { cmd.remove("sheet"); close(); }}>Sayfayı sil</MItem>
            </>
          )}
        </MenuButton>
        <MenuButton label="Biçim" size="lg" icon={<RulerDimensionLine size={23} strokeWidth={1.6} />} panel="w-72">
          {(close) => (
            <>
              <MTitle>Hücre boyutu</MTitle>
              <Measure label="Satır yüksekliği" unit="punto" value={rowPt} onSet={(v) => { cmd.size("row", v); close(); }} />
              <Measure label="Sütun genişliği" unit="karakter" value={colCh} onSet={(v) => { cmd.size("col", v); close(); }} />
              <MItem icon={<BetweenHorizontalStart size={15} />} onClick={() => { cmd.fit("row"); close(); }}>Satırı içeriğe sığdır</MItem>
              <MItem icon={<BetweenVerticalStart size={15} />} onClick={() => { cmd.fit("col"); close(); }}>Sütunu içeriğe sığdır</MItem>
              <MSep />
              <MTitle>Görünürlük</MTitle>
              <MItem icon={<EyeOff size={15} />} onClick={() => { cmd.hide("row", true); close(); }}>Satırları gizle</MItem>
              <MItem icon={<EyeOff size={15} />} onClick={() => { cmd.hide("col", true); close(); }}>Sütunları gizle</MItem>
              <MItem icon={<Eye size={15} />} onClick={() => { cmd.hide("row", false); close(); }}>Gizli satırları göster</MItem>
              <MItem icon={<Eye size={15} />} onClick={() => { cmd.hide("col", false); close(); }}>Gizli sütunları göster</MItem>
            </>
          )}
        </MenuButton>
      </RibbonGroup>

      <RibbonGroup label="Düzenleme">
        <RibbonRows>
          <SumMenu cmd={cmd} />
          <MenuButton label="Temizle" icon={<Named icon={<Eraser size={16} />} name="Temizle" />}>
            {(close) => (
              <>
                <MItem onClick={() => { cmd.clear("all"); close(); }}>Tümünü temizle</MItem>
                <MItem onClick={() => { cmd.clear("formats"); close(); }}>Biçimleri temizle</MItem>
                <MItem hint="Delete" onClick={() => { cmd.clear("contents"); close(); }}>İçeriği temizle</MItem>
                <MItem onClick={() => { cmd.clear("links"); close(); }}>Bağlantıları kaldır</MItem>
                <MItem disabled={!hasImage} onClick={() => { cmd.clear("images"); close(); }}>Görselleri kaldır</MItem>
              </>
            )}
          </MenuButton>
        </RibbonRows>
        <MenuButton label="Sırala ve Filtrele" size="lg" active={filtering} icon={<ArrowDownAZ size={24} strokeWidth={1.6} />}>
          {(close) => (
            <>
              <MItem icon={<ArrowDownAZ size={16} />} onClick={() => { cmd.sort(1); close(); }}>A&apos;dan Z&apos;ye sırala</MItem>
              <MItem icon={<ArrowUpAZ size={16} />} onClick={() => { cmd.sort(-1); close(); }}>Z&apos;den A&apos;ya sırala</MItem>
              <MSep />
              <MItem icon={<ListFilter size={15} />} checked={filtering} onClick={() => { cmd.filter(); close(); }}>Filtre</MItem>
              <MItem disabled={!filtered} onClick={() => { cmd.clearFilter(); close(); }}>Filtreyi temizle</MItem>
            </>
          )}
        </MenuButton>
        <RibbonButton size="lg" icon={<Search size={23} strokeWidth={1.6} />} label="Bul" title={`Bul (${key("F")})`} active={finding} onClick={cmd.find} />
      </RibbonGroup>
    </>
  );
}

/** Küçük kare: hangi kenarın çizileceği resminden okunur. */
function BorderPic({ k }: { k: BorderKind }) {
  const on = "1.6px solid #10171c", no = "1px dotted #a8b3bb";
  const edge = (side: "t" | "b" | "l" | "r") =>
    k === "thick" ? "2.5px solid #10171c"
      : k === "double" && side === "b" ? "3px double #10171c"
        : k === "all" || k === "out" || k === side || (k === "tb" && (side === "t" || side === "b")) ? on : no;
  return (
    <span className="relative block size-[15px]" style={{ borderTop: edge("t"), borderBottom: edge("b"), borderLeft: edge("l"), borderRight: edge("r") }}>
      <span className="absolute inset-y-0 left-1/2" style={{ borderLeft: k === "all" ? on : no }} />
      <span className="absolute inset-x-0 top-1/2" style={{ borderTop: k === "all" ? on : no }} />
    </span>
  );
}

function Borders({ pen, cmd }: { pen: Pen; cmd: SheetCommands }) {
  const [last, setLast] = useState<BorderKind>("b");
  const pick = (k: BorderKind, close?: () => void) => { setLast(k); cmd.border(k); close?.(); };
  const row = (k: BorderKind, name: string, close: () => void) => <MItem key={k} icon={<BorderPic k={k} />} onClick={() => pick(k, close)}>{name}</MItem>;
  return (
    <MenuButton label="Kenarlıklar" icon={last === "none" ? <Grid2x2 size={16} className="text-subtle" /> : <BorderPic k={last} />} onMain={() => pick(last)} panel="w-64">
      {(close) => (
        <>
          {row("b", "Alt kenarlık", close)}
          {row("t", "Üst kenarlık", close)}
          {row("l", "Sol kenarlık", close)}
          {row("r", "Sağ kenarlık", close)}
          <MSep />
          {row("none", "Kenarlık yok", close)}
          {row("all", "Tüm kenarlıklar", close)}
          {row("out", "Dış kenarlıklar", close)}
          {row("thick", "Kalın dış kenarlık", close)}
          {row("double", "Alt çift kenarlık", close)}
          {row("tb", "Üst ve alt kenarlık", close)}
          <MSep />
          <MTitle>Çizgi stili</MTitle>
          <div className="flex gap-1 px-3 pb-1">
            {([["thin", "İnce", "1px solid"], ["medium", "Orta", "2px solid"], ["thick", "Kalın", "3px solid"], ["dashed", "Kesik", "1px dashed"], ["dotted", "Noktalı", "1px dotted"]] as const).map(([k, name, css]) => (
              <button
                key={k} type="button" title={name} aria-label={name} aria-pressed={pen.line === k}
                onClick={() => cmd.pen({ line: k })}
                className={cn("grid h-7 flex-1 place-items-center rounded-[4px] px-1.5 transition-colors duration-100 hover:bg-[var(--office-faint)]", pen.line === k && "bg-[var(--office-soft)]")}
              >
                <span className="block w-full" style={{ borderTop: `${css} #10171c` }} />
              </button>
            ))}
          </div>
          <MTitle>Çizgi rengi</MTitle>
          <ColorMenu none="Otomatik (siyah)" value={pen.color} onPick={(c) => cmd.pen({ color: c || "#000000" })} />
        </>
      )}
    </MenuButton>
  );
}

function SumMenu({ cmd, large = false }: { cmd: SheetCommands; large?: boolean }) {
  return (
    <MenuButton
      label="Otomatik Toplam" size={large ? "lg" : "sm"} onMain={() => cmd.sum("TOPLA")}
      icon={large ? <Sigma size={24} strokeWidth={1.6} /> : <Named icon={<Sigma size={16} />} name="Otomatik Toplam" />}
    >
      {(close) => ([["TOPLA", "Toplam"], ["ORTALAMA", "Ortalama"], ["SAY", "Sayıları say"], ["MAX", "En büyük"], ["MIN", "En küçük"]] as const).map(([k, name]) => (
        <MItem key={k} onClick={() => { cmd.sum(k); close(); }}>{name}</MItem>
      ))}
    </MenuButton>
  );
}

/** Menü içinde sayı alanı — Enter uygular. */
function Measure({ label, unit, value, onSet }: { label: string; unit: string; value: number; onSet: (_v: number) => void }) {
  const [draft, setDraft] = useState(String(Math.round(value * 100) / 100).replace(".", ","));
  const num = Number(draft.replace(",", "."));
  const ok = draft.trim() !== "" && Number.isFinite(num) && num > 0;
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (ok) onSet(num); }} className="flex items-center gap-2 px-3 py-1.5 text-[13.5px] text-ink">
      <span className="min-w-0 flex-1">{label}</span>
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        inputMode="decimal"
        aria-label={`${label} (${unit})`}
        className="h-7 w-16 rounded-[5px] border border-line bg-surface px-2 text-right text-[13px] tabular-nums focus:border-[var(--office)] focus-visible:outline-none! pointer-coarse:h-10 max-md:pointer-coarse:text-[16px]"
      />
      <button type="submit" disabled={!ok} className="h-7 rounded-[5px] bg-[var(--office)] px-2.5 text-[12.5px] font-medium text-white transition-colors duration-100 hover:bg-[var(--office-dark)] disabled:opacity-50 pointer-coarse:h-10">Uygula</button>
    </form>
  );
}

function Insert({ cmd, hasImage }: Props) {
  const key = useKeyLabel();
  return (
    <>
      <RibbonGroup label="Çizimler">
        <RibbonButton size="lg" icon={<ImagePlus size={24} strokeWidth={1.6} />} label="Resimler" title="Resim ekle — bilgisayardan ya da AF Teamwork'ten" onClick={cmd.image} />
        <RibbonRows>
          <RibbonRow>
            <RibbonButton icon={<ZoomIn size={16} />} label="Büyüt" showLabel disabled={!hasImage} onClick={() => cmd.imageSize(1)} />
            <RibbonButton icon={<ZoomOut size={16} />} label="Küçült" showLabel disabled={!hasImage} onClick={() => cmd.imageSize(-1)} />
          </RibbonRow>
          <RibbonButton icon={<ImageOff size={16} />} label="Resmi kaldır" showLabel disabled={!hasImage} onClick={() => cmd.clear("images")} className="justify-start" />
        </RibbonRows>
      </RibbonGroup>
      <RibbonGroup label="Bağlantılar">
        <RibbonButton size="lg" icon={<Link2 size={24} strokeWidth={1.6} />} label="Bağlantı" title={`Bağlantı ekle (${key("K")})`} onClick={cmd.link} />
      </RibbonGroup>
      <RibbonGroup label="Metin">
        <RibbonButton size="lg" icon={<CalendarPlus size={23} strokeWidth={1.6} />} label="Bugünün Tarihi" title={`Bugünün tarihi (${key(";")})`} onClick={cmd.today} />
      </RibbonGroup>
      <RibbonGroup label="Simgeler">
        <MenuButton label="Simge" size="lg" icon={<Omega size={23} strokeWidth={1.6} />} panel="w-max">
          {(close) => (
            <div className="grid grid-cols-8 gap-1 p-2">
              {SYMBOLS.map((x) => (
                <button key={x} type="button" aria-label={`Simge ${x}`} onClick={() => { cmd.text(x); close(); }} className="grid size-9 place-items-center rounded-[5px] text-[17px] text-ink transition-colors duration-100 hover:bg-[var(--office-soft)]">{x}</button>
              ))}
            </div>
          )}
        </MenuButton>
      </RibbonGroup>
    </>
  );
}

const FnRow = ({ f, onPick }: { f: SheetFunction; onPick: () => void }) => (
  <button type="button" role="menuitem" onClick={onPick} className="block w-full px-3 py-1.5 text-left transition-colors duration-100 hover:bg-[var(--office-faint)] pointer-coarse:py-2.5">
    <span className="block text-[13.5px] font-semibold text-ink">{f.name}</span>
    <span className="block truncate text-[12.5px] text-subtle">{f.sample}</span>
  </button>
);

function Formulas({ cmd, view }: Props) {
  const [query, setQuery] = useState("");
  const groups: [string, string][] = [["Koşullu", "Mantıksal"], ["Metin", "Metin"], ["Tarih", "Tarih ve Saat"], ["Arama", "Arama"], ["Matematik", "Matematik"], ["Toplama ve sayma", "İstatistik"]];
  const list = query.trim() ? suggest(query.trim()) : FUNCTIONS;
  return (
    <>
      <RibbonGroup label="İşlev Kitaplığı">
        <MenuButton label="İşlev Ekle" size="lg" icon={<SquareFunction size={24} strokeWidth={1.6} />} panel="w-80">
          {(close) => (
            <>
              <div className="px-3 pb-1.5 pt-2">
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && list[0]) { cmd.fn(list[0].name); setQuery(""); close(); } }}
                  placeholder="İşlev ara: topla, eğer, düşeyara"
                  aria-label="İşlev ara"
                  className="h-8 w-full rounded-[5px] border border-line bg-surface px-2.5 text-[13.5px] text-ink placeholder:text-subtle focus:border-[var(--office)] focus-visible:outline-none! pointer-coarse:h-10 max-md:pointer-coarse:text-[16px]"
                />
              </div>
              {list.map((f) => <FnRow key={f.group + f.name} f={f} onPick={() => { cmd.fn(f.name); setQuery(""); close(); }} />)}
              {list.length === 0 && <p className="px-3 py-2 text-[13px] text-muted">Eşleşen işlev yok</p>}
            </>
          )}
        </MenuButton>
        <SumMenu cmd={cmd} large />
        {groups.map(([key, name]) => (
          <MenuButton key={key} label={name} size="lg" panel="w-80" icon={<span className="grid h-6 place-items-center text-[15px] font-semibold italic text-[var(--office)]">fx</span>}>
            {(close) => FUNCTIONS.filter((f) => f.group === key).map((f) => <FnRow key={f.name} f={f} onPick={() => { cmd.fn(f.name); close(); }} />)}
          </MenuButton>
        ))}
      </RibbonGroup>
      <RibbonGroup label="Formül Denetleme">
        <RibbonButton size="lg" icon={<span className="grid h-6 place-items-center text-[14px] font-semibold text-ink">=ƒ</span>} label="Formülleri Göster" active={view.formulas} onClick={() => view.set("formulas", !view.formulas)} />
      </RibbonGroup>
    </>
  );
}

function Data({ cmd, filtering, filtered }: Props) {
  return (
    <>
      <RibbonGroup label="Sırala ve Filtre Uygula">
        <RibbonButton size="lg" icon={<ArrowDownAZ size={24} strokeWidth={1.6} />} label="A'dan Z'ye" title="Seçili sütuna göre A'dan Z'ye sırala" onClick={() => cmd.sort(1)} />
        <RibbonButton size="lg" icon={<ArrowUpAZ size={24} strokeWidth={1.6} />} label="Z'den A'ya" title="Seçili sütuna göre Z'den A'ya sırala" onClick={() => cmd.sort(-1)} />
        <RibbonButton size="lg" icon={<ListFilter size={24} strokeWidth={1.6} />} label="Filtre" title="Başlıklara filtre oku koyar" active={filtering} onClick={cmd.filter} />
        <RibbonButton size="lg" icon={<ListFilterPlus size={23} strokeWidth={1.6} />} label="Temizle" title="Filtreleri temizle — bütün satırlar görünür" disabled={!filtered} onClick={cmd.clearFilter} />
      </RibbonGroup>
      <RibbonGroup label="Veri Araçları">
        <RibbonButton size="lg" icon={<CopyMinus size={23} strokeWidth={1.6} />} label="Yinelenenleri Kaldır" onClick={cmd.dedupe} />
      </RibbonGroup>
    </>
  );
}

function View({ cmd, view, frozen, readOnly, finding }: Props) {
  const key = useKeyLabel();
  const box = (k: "grid" | "heads" | "fx", label: string) => (
    <label className="flex h-7 cursor-pointer items-center gap-2 whitespace-nowrap rounded-[5px] px-2 text-[12.5px] text-ink transition-colors duration-100 hover:bg-[#e9edef] pointer-coarse:h-10">
      <input type="checkbox" checked={view[k]} onChange={(e) => view.set(k, e.target.checked)} onMouseDown={(e) => e.preventDefault()} className="size-4 accent-[var(--office)]" />
      {label}
    </label>
  );
  return (
    <>
      <RibbonGroup label="Göster">
        <RibbonRows>
          {box("grid", "Kılavuz Çizgileri")}
          {box("fx", "Formül Çubuğu")}
        </RibbonRows>
        <RibbonRows>{box("heads", "Başlıklar")}</RibbonRows>
      </RibbonGroup>
      <RibbonGroup label="Yakınlaştır">
        <MenuButton label="Yakınlaştır" size="lg" icon={<ZoomIn size={24} strokeWidth={1.6} />} panel="min-w-[140px]">
          {(close) => [200, 150, 125, 100, 75, 50].map((n) => <MItem key={n} onClick={() => { cmd.zoom(n); close(); }}>%{n}</MItem>)}
        </MenuButton>
        <RibbonButton size="lg" icon={<span className="grid h-6 place-items-center rounded-[4px] px-1 text-[12px] font-semibold ring-1 ring-line-strong">100</span>} label="%100" onClick={() => cmd.zoom(100)} />
      </RibbonGroup>
      <RibbonGroup label="Pencere">
        {!readOnly && (
          <MenuButton label="Bölmeleri Dondur" size="lg" icon={<Snowflake size={23} strokeWidth={1.6} />} active={frozen}>
            {(close) => (
              <>
                {frozen && <MItem onClick={() => { cmd.freeze("none"); close(); }}>Bölmeleri çöz</MItem>}
                <MItem onClick={() => { cmd.freeze("cell"); close(); }}>Seçili hücreden dondur</MItem>
                <MItem onClick={() => { cmd.freeze("row"); close(); }}>Üst satırı dondur</MItem>
                <MItem onClick={() => { cmd.freeze("col"); close(); }}>İlk sütunu dondur</MItem>
              </>
            )}
          </MenuButton>
        )}
        <RibbonButton
          size="lg" icon={<Fullscreen size={24} strokeWidth={1.6} />} label="Tam Ekran" title="Tarayıcının sekme ve adres çubuğunu da gizler (Esc ile çıkılır)"
          onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.().catch(() => {}); }}
        />
        {readOnly && <RibbonButton size="lg" icon={<Search size={23} strokeWidth={1.6} />} label="Bul" title={`Bul (${key("F")})`} active={finding} onClick={cmd.find} />}
      </RibbonGroup>
    </>
  );
}
