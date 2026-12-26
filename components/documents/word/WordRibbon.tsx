"use client";

import { useState } from "react";
import {
  AArrowDown, AArrowUp, AlignCenter, AlignJustify, AlignLeft, AlignRight, ArrowUpDown, BetweenHorizontalEnd,
  BetweenHorizontalStart, BetweenVerticalEnd, BetweenVerticalStart, CalendarDays, ClipboardPaste, Columns2, Copy,
  Frame, ImagePlus, IndentDecrease, IndentIncrease, Link2, List, ListOrdered, Loader2, Maximize, Minus, MoveHorizontal,
  Omega, PaintBucket, Paintbrush, RectangleHorizontal, RectangleVertical, Redo2, RemoveFormatting, Replace, Rows2, Ruler,
  Scissors, Search, SeparatorHorizontal, Table as TableIcon, TableProperties, Trash2, Undo2, ZoomIn,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { Ribbon, RibbonButton, RibbonGroup, RibbonRow, RibbonRows, RibbonSelect, RibbonTabs } from "@/components/office/Office";
import { ColorPalette, MarkPalette, MenuRow, RibbonMenu, Stepper, TableGrid } from "./RibbonBits";
import { useKeyLabel } from "@/lib/utils/use-key-label";
import { FONTS, LINE_SPACINGS, SIZES, STYLES, trNum, type Fmt, type StyleKey } from "./dom";
import { MARGIN_PRESETS, type PageSetup } from "./setup";

/**
 * WORD ŞERİDİ — Türkçe Word'ün sekme ve grup adları, aynı sırada.
 *
 * İşi YAPMAZ, söyler: her düğme düzenleyicinin (`WordActions`) bir işlevine
 * bağlıdır. İşlevi olmayan düğme buraya konmaz.
 */

export type RibbonTab = "home" | "insert" | "layout" | "view" | "table" | "image";

export interface WordActions {
  undo: () => void; redo: () => void;
  cut: () => void; copy: () => void; paste: () => void; painter: () => void;
  toggle: (_cmd: "bold" | "italic" | "underline" | "strikeThrough" | "subscript" | "superscript" | "insertUnorderedList" | "insertOrderedList") => void;
  align: (_a: "left" | "center" | "right" | "justify") => void;
  font: (_label: string) => void; size: (_pt: string) => void; stepSize: (_dir: 1 | -1) => void;
  color: (_hex: string | null) => void; mark: (_hex: string | null) => void;
  clear: () => void; style: (_key: StyleKey) => void;
  indent: (_dir: 1 | -1) => void; spacing: (_word: number) => void;
  paragraph: (_p: { before?: number; after?: number; left?: number; right?: number }) => void;
  find: (_replace: boolean) => void; link: () => void;
  table: (_rows: number, _cols: number) => void; image: () => void; rule: () => void; pageBreak: () => void; text: (_t: string) => void;
  setup: (_s: PageSetup) => void;
  row: (_where: "above" | "below") => void; column: (_where: "left" | "right") => void;
  removeRow: () => void; removeColumn: () => void; removeTable: () => void;
  headRow: () => void; shade: (_hex: string | null) => void;
  imageWidth: (_percent: number) => void; removeImage: () => void;
  zoom: (_z: "100" | "width" | "page") => void; ruler: () => void; fullscreen: () => void;
}

const S = 17;                       // küçük simge
const L = { size: 24, strokeWidth: 1.6, "aria-hidden": true } as const;   // büyük simge

/** Galerideki örneğin görünüşü — yazıdaki stilin küçüğü. */
const PREVIEW: Record<StyleKey, React.CSSProperties> = {
  normal: { fontSize: 15 }, nospacing: { fontSize: 15 },
  h1: { fontSize: 19, color: "#2f5496" }, h2: { fontSize: 17, color: "#2f5496" }, h3: { fontSize: 16, color: "#1f3763" },
  h4: { fontSize: 15, color: "#2f5496", fontStyle: "italic" },
  title: { fontSize: 23, letterSpacing: "-.5px" }, subtitle: { fontSize: 14, color: "#5a5a5a", letterSpacing: ".8px" },
  quote: { fontSize: 15, color: "#404040", fontStyle: "italic" }, code: { fontSize: 13, fontFamily: "Consolas, Menlo, monospace" },
};
const PREVIEW_FONT = "Calibri, var(--font-carlito), Carlito, sans-serif";

/* Ekran daraldıkça galeriden sondan başlayarak örnek düşer; hepsi listede. */
const FIT = ["", "", "", "max-[1240px]:hidden", "max-[1330px]:hidden", "max-[1420px]:hidden", "max-[1510px]:hidden", "max-[1600px]:hidden", "max-[1690px]:hidden", "max-[1780px]:hidden"];

const SYMBOLS = ["₺", "€", "$", "£", "°", "™", "®", "©", "–", "—", "…", "•", "→", "←", "↑", "↓", "✓", "✗", "★", "☆", "×", "÷", "±", "≈", "≤", "≥", "½", "¼", "¾", "²", "³", "№", "«", "»", "“", "”", "§", "¶", "∞", "♥"];

/** Son kullanılan rengi tek tıkla uygulayan düğme + yanında paletin oku. */
function ColorButton({ icon, label, value, onApply, children, width }: {
  icon: React.ReactNode; label: string; value: string; onApply: () => void; width: number;
  children: (_close: () => void) => React.ReactNode;
}) {
  return (
    <span className="inline-flex items-center">
      <RibbonButton
        label={label}
        onClick={onApply}
        className="rounded-r-none"
        icon={<span className="flex flex-col items-center gap-px">{icon}<span aria-hidden className="h-[3px] w-[17px] rounded-[1px] ring-1 ring-inset ring-black/10" style={{ backgroundColor: value }} /></span>}
      />
      <RibbonMenu width={width} button={(p) => <RibbonButton {...p} label={`${label} seç`} menu className="min-w-4 rounded-l-none px-0.5 pointer-coarse:min-w-7" />}>
        {children}
      </RibbonMenu>
    </span>
  );
}

export function WordRibbon({
  tab, onTab, readOnly, fmt, setup, actions: a, painting, busyImage, lastColor, lastMark, ruler, flow, imageSelected, fullscreen, aside,
}: {
  tab: RibbonTab;
  onTab: (_t: RibbonTab) => void;
  readOnly: boolean;
  fmt: Fmt;
  setup: PageSetup;
  actions: WordActions;
  painting: boolean;
  busyImage: boolean;
  lastColor: string;
  lastMark: string;
  ruler: boolean;
  /** Telefon görünümü — yaprak ve cetvel yok. */
  flow: boolean;
  imageSelected: boolean;
  fullscreen: boolean;
  aside?: React.ReactNode;
}) {
  const key = useKeyLabel();
  const [now] = useState(() => new Date());
  const tabs: { key: RibbonTab; label: string }[] = readOnly
    ? [{ key: "view", label: "Görünüm" }]
    : [
      { key: "home", label: "Giriş" }, { key: "insert", label: "Ekle" }, { key: "layout", label: "Düzen" }, { key: "view", label: "Görünüm" },
      ...(fmt.inTable ? [{ key: "table" as const, label: "Tablo" }] : []),
      ...(imageSelected ? [{ key: "image" as const, label: "Resim" }] : []),
    ];
  const shown = tabs.some((t) => t.key === tab) ? tab : tabs[0].key;

  const styleTile = (s: (typeof STYLES)[number], i: number) => (
    <button
      key={s.key} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => a.style(s.key)}
      aria-label={s.label} aria-pressed={fmt.style === s.key} title={s.label}
      className={cn(
        "flex h-[58px] w-[84px] shrink-0 flex-col items-center rounded-[5px] border px-1 transition-colors duration-100 max-[1100px]:hidden",
        fmt.style === s.key ? "border-[var(--office)] bg-[var(--office-faint)]" : "border-transparent hover:border-line hover:bg-[#f4f6f7]",
        FIT[i],
      )}
    >
      <span className="flex min-h-0 flex-1 items-center whitespace-nowrap leading-none" style={{ fontFamily: PREVIEW_FONT, ...PREVIEW[s.key] }}>AaBbCc</span>
      <span className="w-full truncate pb-1 text-center text-[12px] leading-4 text-muted">{s.label}</span>
    </button>
  );

  const spacingMenu = (close: () => void) => (
    <>
      {LINE_SPACINGS.map((v) => (
        <MenuRow key={v} active={Math.abs(fmt.spacing - v) < 0.03} onClick={() => { a.spacing(v); close(); }}>{trNum(v.toFixed(v === 1.08 || v === 1.15 ? 2 : 1))}</MenuRow>
      ))}
      <div className="my-1 h-px bg-hairline" />
      <MenuRow onClick={() => { a.paragraph({ before: fmt.before > 0 ? 0 : 12 }); close(); }}>{fmt.before > 0 ? "Paragraftan önceki aralığı kaldır" : "Paragraftan önce aralık ekle"}</MenuRow>
      <MenuRow onClick={() => { a.paragraph({ after: fmt.after > 0 ? 0 : 8 }); close(); }}>{fmt.after > 0 ? "Paragraftan sonraki aralığı kaldır" : "Paragraftan sonra aralık ekle"}</MenuRow>
    </>
  );

  return (
    <>
      <RibbonTabs tabs={tabs} active={shown} onChange={onTab} aside={aside} />
      <Ribbon>
        {shown === "home" && (
          <>
            <RibbonGroup label="Geri Al">
              <RibbonRows>
                <RibbonButton icon={<Undo2 size={S} aria-hidden />} label="Geri al" title={`Geri al (${key("Z")})`} onClick={a.undo} />
                <RibbonButton icon={<Redo2 size={S} aria-hidden />} label="Yinele" title={`Yinele (${key("Z", true)})`} onClick={a.redo} />
              </RibbonRows>
            </RibbonGroup>
            <RibbonGroup label="Pano">
              <RibbonButton size="lg" icon={<ClipboardPaste {...L} />} label="Yapıştır" title={`Yapıştır (${key("V")})`} onClick={a.paste} />
              <RibbonRows>
                <RibbonRow>
                  <RibbonButton icon={<Scissors size={S} aria-hidden />} label="Kes" title={`Kes (${key("X")})`} onClick={a.cut} />
                  <RibbonButton icon={<Copy size={S} aria-hidden />} label="Kopyala" title={`Kopyala (${key("C")})`} onClick={a.copy} />
                </RibbonRow>
                <RibbonButton icon={<Paintbrush size={S} aria-hidden />} label="Biçim boyacısı" title="Biçim boyacısı — biçimi al, sonra boyanacak metni seç" active={painting} onClick={a.painter} />
              </RibbonRows>
            </RibbonGroup>
            <RibbonGroup label="Yazı Tipi">
              <RibbonRows>
                <RibbonRow>
                  <RibbonSelect aria-label="Yazı tipi" title="Yazı tipi" value={fmt.font} onChange={(e) => a.font(e.target.value)} className="w-[148px]">
                    {!FONTS.some((f) => f.label === fmt.font) && <option value={fmt.font}>{fmt.font || "Calibri"}</option>}
                    {FONTS.map((f) => <option key={f.label} value={f.label} style={{ fontFamily: f.value }}>{f.label}</option>)}
                  </RibbonSelect>
                  <RibbonSelect aria-label="Punto" title="Punto" value={fmt.size} onChange={(e) => a.size(e.target.value)} className="w-[62px]">
                    {!SIZES.includes(fmt.size) && <option value={fmt.size}>{trNum(fmt.size) || "11"}</option>}
                    {SIZES.map((s) => <option key={s} value={s}>{trNum(s)}</option>)}
                  </RibbonSelect>
                  <RibbonButton icon={<AArrowUp size={18} aria-hidden />} label="Yazı tipini büyüt" onClick={() => a.stepSize(1)} />
                  <RibbonButton icon={<AArrowDown size={18} aria-hidden />} label="Yazı tipini küçült" onClick={() => a.stepSize(-1)} />
                  <RibbonButton icon={<RemoveFormatting size={S} aria-hidden />} label="Tüm biçimlendirmeyi temizle" onClick={a.clear} />
                </RibbonRow>
                <RibbonRow>
                  <RibbonButton icon={<span aria-hidden className="text-[16px] font-bold leading-none">K</span>} label="Kalın" title={`Kalın (${key("B")})`} active={fmt.bold} onClick={() => a.toggle("bold")} />
                  <RibbonButton icon={<span aria-hidden className="font-serif text-[17px] italic leading-none">T</span>} label="İtalik" title={`İtalik (${key("I")})`} active={fmt.italic} onClick={() => a.toggle("italic")} />
                  <RibbonButton icon={<span aria-hidden className="text-[16px] leading-none underline underline-offset-2">A</span>} label="Altı çizili" title={`Altı çizili (${key("U")})`} active={fmt.underline} onClick={() => a.toggle("underline")} />
                  <RibbonButton icon={<span aria-hidden className="text-[14px] leading-none line-through">ab</span>} label="Üstü çizili" active={fmt.strike} onClick={() => a.toggle("strikeThrough")} />
                  <RibbonButton icon={<span aria-hidden className="text-[14px] leading-none">x<sub className="text-[9px]">2</sub></span>} label="Alt simge" active={fmt.sub} onClick={() => a.toggle("subscript")} />
                  <RibbonButton icon={<span aria-hidden className="text-[14px] leading-none">x<sup className="text-[9px]">2</sup></span>} label="Üst simge" active={fmt.sup} onClick={() => a.toggle("superscript")} />
                  <ColorButton label="Metin vurgu rengi" value={lastMark} onApply={() => a.mark(lastMark)} width={196}
                    icon={<span aria-hidden className="text-[13px] font-semibold leading-[14px]">ab</span>}>
                    {(close) => <MarkPalette value={fmt.mark} onPick={(h) => { a.mark(h); close(); }} />}
                  </ColorButton>
                  <ColorButton label="Yazı tipi rengi" value={lastColor} onApply={() => a.color(lastColor)} width={288}
                    icon={<span aria-hidden className="text-[15px] font-semibold leading-[14px]">A</span>}>
                    {(close) => <ColorPalette none="Otomatik" value={fmt.color === "#000000" ? "" : fmt.color} onPick={(h) => { a.color(h); close(); }} />}
                  </ColorButton>
                </RibbonRow>
              </RibbonRows>
            </RibbonGroup>
            <RibbonGroup label="Paragraf">
              <RibbonRows>
                <RibbonRow>
                  <RibbonButton icon={<List size={18} aria-hidden />} label="Madde işaretleri" active={fmt.ul} onClick={() => a.toggle("insertUnorderedList")} />
                  <RibbonButton icon={<ListOrdered size={18} aria-hidden />} label="Numaralandırma" active={fmt.ol} onClick={() => a.toggle("insertOrderedList")} />
                  <RibbonButton icon={<IndentDecrease size={18} aria-hidden />} label="Girintiyi azalt" title="Girintiyi azalt (⇧Tab)" onClick={() => a.indent(-1)} />
                  <RibbonButton icon={<IndentIncrease size={18} aria-hidden />} label="Girintiyi artır" title="Girintiyi artır (Tab)" onClick={() => a.indent(1)} />
                </RibbonRow>
                <RibbonRow>
                  <RibbonButton icon={<AlignLeft size={S} aria-hidden />} label="Sola hizala" active={fmt.align === "left"} onClick={() => a.align("left")} />
                  <RibbonButton icon={<AlignCenter size={S} aria-hidden />} label="Ortala" active={fmt.align === "center"} onClick={() => a.align("center")} />
                  <RibbonButton icon={<AlignRight size={S} aria-hidden />} label="Sağa hizala" active={fmt.align === "right"} onClick={() => a.align("right")} />
                  <RibbonButton icon={<AlignJustify size={S} aria-hidden />} label="İki yana yasla" active={fmt.align === "justify"} onClick={() => a.align("justify")} />
                  <RibbonMenu width={250} button={(p) => <RibbonButton {...p} icon={<ArrowUpDown size={16} aria-hidden />} label="Satır ve paragraf aralığı" menu />}>
                    {spacingMenu}
                  </RibbonMenu>
                </RibbonRow>
              </RibbonRows>
            </RibbonGroup>
            <RibbonGroup label="Stiller">
              {STYLES.map(styleTile)}
              <RibbonMenu
                width={240}
                button={(p) => (
                  <RibbonButton {...p} size="lg" menu label="Stiller" title="Bütün stiller"
                    className="min-w-[60px]" icon={<span aria-hidden className="text-[19px] leading-6" style={{ fontFamily: PREVIEW_FONT, color: "#2f5496" }}>Aa</span>} />
                )}
              >
                {(close) => STYLES.map((s) => (
                  <MenuRow key={s.key} active={fmt.style === s.key} onClick={() => { a.style(s.key); close(); }} className="min-h-10">
                    <span className="truncate leading-tight" style={{ fontFamily: PREVIEW_FONT, ...PREVIEW[s.key] }}>{s.label}</span>
                  </MenuRow>
                ))}
              </RibbonMenu>
            </RibbonGroup>
            <RibbonGroup label="Düzenleme">
              <RibbonRows>
                <RibbonButton showLabel icon={<Search size={16} aria-hidden />} label="Bul" title={`Bul (${key("F")})`} onClick={() => a.find(false)} className="w-full justify-start" />
                <RibbonButton showLabel icon={<Replace size={16} aria-hidden />} label="Değiştir" onClick={() => a.find(true)} className="w-full justify-start" />
              </RibbonRows>
            </RibbonGroup>
          </>
        )}

        {shown === "insert" && (
          <>
            <RibbonGroup label="Sayfalar">
              <RibbonButton size="lg" icon={<SeparatorHorizontal {...L} />} label="Sayfa Sonu" title={`Sayfa sonu (${key("Enter")})`} onClick={a.pageBreak} />
            </RibbonGroup>
            <RibbonGroup label="Tablolar">
              <RibbonMenu width={226} button={(p) => <RibbonButton {...p} size="lg" menu icon={<TableIcon {...L} />} label="Tablo" title="Tablo ekle" />}>
                {(close) => <TableGrid onPick={(r, c) => { close(); a.table(r, c); }} />}
              </RibbonMenu>
            </RibbonGroup>
            <RibbonGroup label="Çizimler">
              <RibbonButton size="lg" icon={busyImage ? <Loader2 {...L} className="animate-spin" /> : <ImagePlus {...L} />} label="Resimler" title="Bilgisayardan resim ekle" disabled={busyImage} onClick={a.image} />
            </RibbonGroup>
            <RibbonGroup label="Bağlantılar">
              <RibbonButton size="lg" icon={<Link2 {...L} />} label="Bağlantı" title={`Bağlantı (${key("K")})`} active={fmt.link} onClick={a.link} />
            </RibbonGroup>
            <RibbonGroup label="Metin">
              <RibbonMenu width={250} button={(p) => <RibbonButton {...p} size="lg" menu icon={<CalendarDays {...L} />} label="Tarih" title="Bugünün tarihini ekle" />}>
                {(close) => [
                  now.toLocaleDateString("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric" }),
                  now.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" }),
                  now.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric", weekday: "long" }),
                ].map((t) => <MenuRow key={t} onClick={() => { a.text(t); close(); }}>{t}</MenuRow>)}
              </RibbonMenu>
              <RibbonButton size="lg" icon={<Minus {...L} />} label="Yatay Çizgi" onClick={a.rule} />
            </RibbonGroup>
            <RibbonGroup label="Simgeler">
              <RibbonMenu width={272} button={(p) => <RibbonButton {...p} size="lg" menu icon={<Omega {...L} />} label="Simge" />}>
                {(close) => (
                  <div className="grid grid-cols-8 gap-0.5">
                    {SYMBOLS.map((s) => (
                      <button key={s} type="button" aria-label={`Simge ${s}`} onClick={() => { a.text(s); close(); }} className="grid aspect-square place-items-center rounded-[4px] text-[17px] hover:bg-[var(--office-soft)]">{s}</button>
                    ))}
                  </div>
                )}
              </RibbonMenu>
            </RibbonGroup>
          </>
        )}

        {shown === "layout" && (
          <>
            <RibbonGroup label="Sayfa Yapısı">
              <RibbonMenu width={290} button={(p) => <RibbonButton {...p} size="lg" menu icon={<Frame {...L} />} label="Kenar Boşlukları" />}>
                {(close) => MARGIN_PRESETS.map((m) => (
                  <MenuRow
                    key={m.key}
                    active={m.top === setup.top && m.right === setup.right && m.bottom === setup.bottom && m.left === setup.left}
                    onClick={() => { a.setup({ ...setup, top: m.top, right: m.right, bottom: m.bottom, left: m.left }); close(); }}
                    className="min-h-12"
                  >
                    <span aria-hidden className="relative block h-9 w-[26px] shrink-0 border border-line-strong bg-white">
                      <span className="absolute border border-dashed border-[var(--office)]" style={{ top: `${(m.top / 29.7) * 100}%`, bottom: `${(m.bottom / 29.7) * 100}%`, left: `${(m.left / 21) * 100}%`, right: `${(m.right / 21) * 100}%` }} />
                    </span>
                    <span>
                      <span className="block font-medium">{m.label}</span>
                      <span className="block text-[12px] text-muted">Üst, alt {trNum(m.top)} cm · Sol, sağ {trNum(m.left)} cm</span>
                    </span>
                  </MenuRow>
                ))}
              </RibbonMenu>
              <RibbonMenu width={170} button={(p) => <RibbonButton {...p} size="lg" menu icon={setup.landscape ? <RectangleHorizontal {...L} /> : <RectangleVertical {...L} />} label="Yönlendirme" />}>
                {(close) => ([false, true] as const).map((land) => (
                  <MenuRow key={String(land)} active={setup.landscape === land} onClick={() => { a.setup({ ...setup, landscape: land }); close(); }}>
                    {land ? <RectangleHorizontal size={18} aria-hidden /> : <RectangleVertical size={18} aria-hidden />} {land ? "Yatay" : "Dikey"}
                  </MenuRow>
                ))}
              </RibbonMenu>
              <RibbonButton size="lg" icon={<SeparatorHorizontal {...L} />} label="Sayfa Sonu" title={`Sayfa sonu (${key("Enter")})`} onClick={a.pageBreak} />
            </RibbonGroup>
            <RibbonGroup label="Paragraf" className="gap-3">
              <div className="flex flex-col gap-1 max-sm:flex-row">
                <Stepper label="Sol girinti" unit="cm" step={0.25} max={12} value={fmt.left} onCommit={(left) => a.paragraph({ left })} />
                <Stepper label="Sağ girinti" unit="cm" step={0.25} max={12} value={fmt.right} onCommit={(right) => a.paragraph({ right })} />
              </div>
              <div className="flex flex-col gap-1 max-sm:flex-row">
                <Stepper label="Önceki aralık" unit="nk" step={6} max={200} value={fmt.before} onCommit={(before) => a.paragraph({ before })} />
                <Stepper label="Sonraki aralık" unit="nk" step={6} max={200} value={fmt.after} onCommit={(after) => a.paragraph({ after })} />
              </div>
              <RibbonMenu width={250} button={(p) => <RibbonButton {...p} size="lg" menu icon={<ArrowUpDown {...L} />} label="Satır Aralığı" />}>
                {spacingMenu}
              </RibbonMenu>
            </RibbonGroup>
          </>
        )}

        {shown === "view" && (
          <>
            {!flow && (
              <RibbonGroup label="Göster">
                <RibbonButton size="lg" icon={<Ruler {...L} />} label="Cetvel" active={ruler} onClick={a.ruler} />
              </RibbonGroup>
            )}
            <RibbonGroup label="Yakınlaştır">
              <RibbonButton size="lg" icon={<ZoomIn {...L} />} label="%100" onClick={() => a.zoom("100")} />
              {!flow && <RibbonButton size="lg" icon={<MoveHorizontal {...L} />} label="Sayfa Genişliği" onClick={() => a.zoom("width")} />}
              {!flow && <RibbonButton size="lg" icon={<RectangleVertical {...L} />} label="Tek Sayfa" onClick={() => a.zoom("page")} />}
            </RibbonGroup>
            <RibbonGroup label="Pencere">
              <RibbonButton size="lg" icon={<Maximize {...L} />} label="Tam Ekran" title="Tarayıcı çubuklarını da gizle" active={fullscreen} onClick={a.fullscreen} />
            </RibbonGroup>
          </>
        )}

        {shown === "table" && (
          <>
            <RibbonGroup label="Satırlar ve Sütunlar">
              <RibbonButton size="lg" icon={<BetweenHorizontalEnd {...L} />} label="Üste Ekle" title="Üste satır ekle" onClick={() => a.row("above")} />
              <RibbonButton size="lg" icon={<BetweenHorizontalStart {...L} />} label="Alta Ekle" title="Alta satır ekle" onClick={() => a.row("below")} />
              <RibbonButton size="lg" icon={<BetweenVerticalEnd {...L} />} label="Sola Ekle" title="Sola sütun ekle" onClick={() => a.column("left")} />
              <RibbonButton size="lg" icon={<BetweenVerticalStart {...L} />} label="Sağa Ekle" title="Sağa sütun ekle" onClick={() => a.column("right")} />
            </RibbonGroup>
            <RibbonGroup label="Sil">
              <RibbonButton size="lg" icon={<Rows2 {...L} />} label="Satırı Sil" onClick={a.removeRow} />
              <RibbonButton size="lg" icon={<Columns2 {...L} />} label="Sütunu Sil" onClick={a.removeColumn} />
              <RibbonButton size="lg" icon={<Trash2 {...L} />} label="Tabloyu Sil" onClick={a.removeTable} />
            </RibbonGroup>
            <RibbonGroup label="Tablo Stili">
              <RibbonButton size="lg" icon={<TableProperties {...L} />} label="Başlık Satırı" active={fmt.headRow} onClick={a.headRow} />
              <RibbonMenu width={288} button={(p) => <RibbonButton {...p} size="lg" menu icon={<PaintBucket {...L} />} label="Gölgelendirme" title="Hücrenin zemin rengi" />}>
                {(close) => <ColorPalette none="Renk yok" value="" onPick={(h) => { a.shade(h); close(); }} />}
              </RibbonMenu>
            </RibbonGroup>
          </>
        )}

        {shown === "image" && (
          <>
            <RibbonGroup label="Boyut">
              {[25, 50, 75, 100].map((p) => (
                <RibbonButton key={p} size="lg" label={`%${p}`} title={`Resmi yazı genişliğinin %${p} kadarına getir`} onClick={() => a.imageWidth(p)}
                  icon={<span aria-hidden className="grid h-6 w-7 place-items-center"><span className="rounded-[2px] bg-[var(--office)]" style={{ width: `${40 + p * 0.6}%`, height: `${40 + p * 0.5}%` }} /></span>} />
              ))}
            </RibbonGroup>
            <RibbonGroup label="Yerleştir">
              <RibbonButton size="lg" icon={<AlignLeft {...L} />} label="Sola" onClick={() => a.align("left")} />
              <RibbonButton size="lg" icon={<AlignCenter {...L} />} label="Ortaya" onClick={() => a.align("center")} />
              <RibbonButton size="lg" icon={<AlignRight {...L} />} label="Sağa" onClick={() => a.align("right")} />
            </RibbonGroup>
            <RibbonGroup label="Sil">
              <RibbonButton size="lg" icon={<Trash2 {...L} />} label="Resmi Sil" onClick={a.removeImage} />
            </RibbonGroup>
          </>
        )}
      </Ribbon>
    </>
  );
}
