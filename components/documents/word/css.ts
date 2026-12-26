import { PAGE_GAP, type PageSetup } from "./setup";
import { lineHeightOf, SINGLE_LINE } from "./dom";

/** Sayfanın arkasındaki gri — Word'ün masa rengi. */
const DESK = "#e4e6e8";
const EDGE = "rgba(16,23,28,.16)";
const BASE_FONT = `Calibri,var(--font-carlito),Carlito,"Segoe UI",Arial,sans-serif`;
const LIGHT_FONT = `"Calibri Light",Calibri,var(--font-carlito),Carlito,"Segoe UI",Arial,sans-serif`;

/** Punto → px. Yazının KENDİ ölçüleri px yazılır, kullanıcının verdiği punto
 *  `pt`'dir: tarayıcının satıra yapıştırdığı ölçü bundan tanınır (scrubInlined). */
const pt = (n: number) => `${Math.round((n / 0.75) * 1000) / 1000}px`;

/**
 * Yazının görünüşü — Word'ün "Normal" şablonu: Calibri 11, satır 1,08,
 * paragraftan sonra 8 nk, başlıklar Word mavisi. `.docx` çıktısı bu kuralları
 * HESAPLANMIŞ stilden okur (docx-export.ts); burada değişen her şey dosyaya da
 * yansır.
 */
export const DOC_CSS = `
.doc-canvas{background:${DESK}}
.doc-zoom{margin:0 auto;padding-bottom:28px}
.doc-sheet{position:relative;box-sizing:border-box;width:var(--pw);min-height:var(--ph);padding:var(--mt) var(--mr) var(--mb) var(--ml);margin:14px auto 0;background:#fff;box-shadow:0 0 0 1px ${EDGE},0 3px 10px rgba(16,23,28,.13);cursor:text}
.doc-flow{display:flow-root;position:relative}

/* Yaprak araları (bkz. word/paginate.ts): b = yazı yüksekliği, i = ara.
   Kapak üstten alta: bölünen tablonun alt çizgisi, yaprak kenarları, zemin —
   zemin OPAK ki altından geçen tablo ve gölgeler görünmesin. */
.doc-gaps{pointer-events:none;user-select:none}
.doc-gaps>b{display:block;float:left;clear:left;width:0;height:var(--h)}
.doc-gaps>i{display:block;float:left;clear:left;position:relative;width:100%;height:var(--g)}
.doc-gaps>i[data-mode]{width:0}
.doc-gaps>i::before{content:"";position:absolute;z-index:1;top:var(--mb);height:${PAGE_GAP}px;left:calc(-1*var(--ml) - 14px);width:calc(var(--pw) + 28px);background:${DESK}}
.doc-gaps>i::after{content:"";position:absolute;z-index:1;top:0;bottom:0;left:calc(-1*var(--ml));width:var(--pw);background:linear-gradient(#000,#000) var(--tl,0) 0/var(--tw,0) .5pt no-repeat,linear-gradient(${EDGE},${EDGE}) 0 calc(var(--mb) - 1px)/100% 1px no-repeat,linear-gradient(rgba(16,23,28,.09),transparent) 0 var(--mb)/100% 6px no-repeat,linear-gradient(${EDGE},${EDGE}) 0 calc(var(--mb) + ${PAGE_GAP}px)/100% 1px no-repeat,linear-gradient(#fff 0 var(--mb),${DESK} 0 calc(var(--mb) + ${PAGE_GAP}px),#fff 0)}
.doc-gaps>i[data-mode="line"]::before{top:50%;height:0;left:calc(-1*var(--ml));width:var(--pw);background:none;border-top:1px dashed #8b98a1}
.doc-gaps>i[data-mode="line"]::after{display:none}

/* Telefon: ekran genişliğinde akan yazı, yaprak kesilmez. */
.doc-canvas[data-flow] .doc-zoom{padding-bottom:0;min-height:100%}
.doc-canvas[data-flow] .doc-sheet{width:100%;min-height:calc(100dvh - 12rem);height:auto!important;margin:0;padding:18px 18px 40vh;box-shadow:none}
.doc-canvas[data-flow] .doc-gaps{display:none}
.doc-canvas[data-flow] .doc-body{min-height:50vh!important}
.doc-canvas[data-flow] hr[data-break]{height:1.6em}

.doc-body{position:relative;outline:none;font-family:${BASE_FONT};font-size:${pt(11)};line-height:${lineHeightOf(1.08)};color:#000;overflow-wrap:break-word;caret-color:#000}
/* Boş paragrafın satırı sıfır genişliktedir ve yaprak arasına düşer; bir
   piksellik içerik onu da öteki satırlar gibi aşağı indirir. */
.doc-body :is(p,h1,h2,h3,h4,h5,h6,li,div,blockquote):has(>br:only-child)::before{content:"";display:inline-block;width:1px}
.doc-body[data-empty="true"]::after{content:attr(data-placeholder);position:absolute;top:0;left:0;color:#8a949b;pointer-events:none}
.doc-body p{margin:0 0 8pt}
.doc-body h1,.doc-body h2,.doc-body h3,.doc-body h4,.doc-body h5,.doc-body h6{font-family:${LIGHT_FONT};font-weight:400;margin:2pt 0 0;color:#2f5496}
.doc-body h1{font-size:${pt(16)};margin-top:12pt}
.doc-body h2{font-size:${pt(13)}}
.doc-body h3{font-size:${pt(12)};color:#1f3763}
.doc-body h4{font-size:${pt(11)};font-style:italic}
.doc-body h5{font-size:${pt(11)}}
.doc-body h6{font-size:${pt(11)};color:#1f3763}
.doc-body p[data-style="title"]{font-family:${LIGHT_FONT};font-size:${pt(28)};line-height:${SINGLE_LINE};letter-spacing:-.5pt;margin:0}
.doc-body p[data-style="subtitle"]{color:#5a5a5a;letter-spacing:.75pt}
.doc-body p[data-style="nospacing"]{margin:0;line-height:${SINGLE_LINE}}
.doc-body blockquote{margin:10pt 1.52cm 8pt;font-style:italic;color:#404040;text-align:center}
.doc-body blockquote p{margin:0}
.doc-body pre{font-family:Consolas,Menlo,monospace;font-size:${pt(10)};line-height:${SINGLE_LINE};background:#f2f2f2;padding:6pt 8pt;margin:0 0 8pt;white-space:pre-wrap}
.doc-body code{font-family:Consolas,Menlo,monospace;font-size:.92em;background:#f2f2f2}
.doc-body pre code{background:none}
.doc-body ul,.doc-body ol{margin:0 0 8pt;padding-left:1.27cm}
.doc-body ul{list-style:disc}.doc-body ol{list-style:decimal}
.doc-body ul ul{list-style:circle}.doc-body ul ul ul{list-style:square}
.doc-body ol ol{list-style:lower-alpha}.doc-body ol ol ol{list-style:lower-roman}
.doc-body :is(ul,ol) :is(ul,ol),.doc-body li>p{margin:0}
.doc-body hr{border:0;border-top:1px solid #a0a0a0;margin:6pt 0;overflow:visible}
.doc-body hr[data-break]{border:0;height:0;margin:0;position:relative}
.doc-body hr[data-break]::after{content:"Sayfa sonu";position:absolute;top:0;left:0;right:0;height:14px;font:400 11px/14px ${BASE_FONT};color:#8a949b;text-align:center;background:linear-gradient(90deg,transparent calc(50% - 42px),#fff calc(50% - 42px),#fff calc(50% + 42px),transparent calc(50% + 42px)),radial-gradient(circle,#b3bcc2 .7px,transparent .9px) 0 50%/4px 14px repeat-x}
.doc-body a{color:#0563c1;text-decoration:underline}
.doc-body img{display:inline-block;max-width:100%;max-height:var(--h);height:auto;object-fit:contain;vertical-align:baseline}
.doc-canvas[data-flow] .doc-body img{max-height:none}
/* max-width ayrı bir özellik: satır içi width'i !important'sız sınırlar,
   table-layout:fixed ile sütunlar sıkışıp sığar. */
.doc-body table{border-collapse:collapse;width:100%;max-width:100%;margin:0 0 8pt;table-layout:fixed;line-height:${SINGLE_LINE}}
.doc-body th,.doc-body td{border:.5pt solid #000;padding:0 5.4pt;vertical-align:top}
.doc-body th p,.doc-body td p{margin:0}
.doc-body th{font-weight:700;text-align:left;background:#f2f2f2}
.doc-body sub,.doc-body sup{font-size:.65em;line-height:0}
.doc-body h1 a,.doc-body h2 a,.doc-body h3 a{color:inherit}
/* Kayıtlı "Calibri" cihazda yoksa ikizine düşsün — next/font'un aile adı
   yalnız değişkende bilinir, içerikteki satır içi stil onu yazamaz. */
.doc-body [style*="Calibri"]{font-family:${BASE_FONT}!important}
.doc-body [style*="Calibri Light"]{font-family:${LIGHT_FONT}!important}
.doc-body [style*="Aptos"]{font-family:Aptos,${BASE_FONT}!important}
.doc-body[data-paint]{cursor:copy}
.doc-body[data-col]{cursor:col-resize}
::highlight(doc-find){background:#ffe58a;color:#000}
::highlight(doc-find-now){background:#ff9632;color:#000}
`;

/** Kâğıt: kabuk yok, kenar boşluklarını @page verir. Boyut ve yön belgeden. */
export function printCss(s: PageSetup): string {
  return `
@page{size:A4 ${s.landscape ? "landscape" : "portrait"};margin:${s.top}cm ${s.right}cm ${s.bottom}cm ${s.left}cm}
@media print{
  .doc-canvas{background:#fff!important}
  .doc-zoom{zoom:1!important;width:auto!important;margin:0!important;padding:0!important}
  .doc-sheet{width:auto!important;height:auto!important;min-height:0!important;margin:0!important;padding:0!important;box-shadow:none!important}
  .doc-gaps,.doc-body hr[data-break]::after{display:none!important}
  .doc-body{min-height:0!important}
  .doc-body table{max-width:calc(100% - 1px)}   /* sağ çizgi sayfa kenarında kesilmesin */
  .doc-body,.doc-body *{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .doc-body hr[data-break]{height:0!important;break-after:page;page-break-after:always}
  .doc-body h1,.doc-body h2,.doc-body h3,.doc-body h4{break-after:avoid;page-break-after:avoid}
  .doc-body p,.doc-body li{orphans:2;widows:2}
  .doc-body img,.doc-body tr{break-inside:avoid;page-break-inside:avoid}
}`;
}

/** Word'de açılan yedek .doc çıktısı kendi stilini taşır (bkz. downloadWord). */
export function legacyDocCss(s: PageSetup): string {
  return `
@page S{size:${s.landscape ? "29.7cm 21cm" : "21cm 29.7cm"};mso-page-orientation:${s.landscape ? "landscape" : "portrait"};margin:${s.top}cm ${s.right}cm ${s.bottom}cm ${s.left}cm}
div.S{page:S}
body{font-family:Calibri,Arial,sans-serif;font-size:11pt}
p{margin:0 0 8pt}h1{font-size:16pt;color:#2f5496}h2{font-size:13pt;color:#2f5496}h3{font-size:12pt;color:#1f3763}
table{border-collapse:collapse;width:100%}td,th{border:1px solid #000;padding:0 5.4pt;vertical-align:top}
blockquote{font-style:italic;color:#404040;text-align:center}
pre{font-family:Consolas,monospace;background:#f2f2f2;white-space:pre-wrap}
img{max-width:100%}`;
}
