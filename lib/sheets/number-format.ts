/**
 * EXCEL SAYI BİÇİMİ KODU → ekrandaki metin.
 *
 * İçe aktarım biçimi altı türe indiriyordu (sayı · para · yüzde · tarih…):
 * "$1,200" yazan hücre ₺ ile, "12 Mart 2026" diye görünen tarih "12.03.2026"
 * diye çıkıyordu. Kod artık hücrede saklanır (`CellStyle.nf`) ve burada
 * uygulanır; dışa aktarımda dosyaya AYNEN geri yazılır.
 *
 * Desteklenen: bölümler (artı;eksi;sıfır;metin), 0 # ? basamakları, binlik,
 * bölen virgül, %, E+00, tırnaklı ve kaçışlı sabitler, [$₺-41F] para simgesi,
 * [Red] gibi renk etiketi (yok sayılır), tarih/saat kodları. Kesir (# ?/?) ve
 * koşul ([>100]) desteklenmez → null döner, çağıran genel biçimi kullanır.
 * Ayraçlar Türkçedir: binlik nokta, ondalık virgül.
 */

const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const DAYS = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];
const pad = (n: number, w = 2) => String(n).padStart(w, "0");

/** Kodu parçalara ayırır: sabit metin ("lit") ve biçim karakterleri ("fmt"). */
type Part = { lit: string } | { fmt: string };

function parts(section: string): Part[] | null {
  const out: Part[] = [];
  const lit = (t: string) => {
    const last = out[out.length - 1];
    if (last && "lit" in last) last.lit += t; else out.push({ lit: t });
  };
  const fmt = (t: string) => {
    const last = out[out.length - 1];
    if (last && "fmt" in last) last.fmt += t; else out.push({ fmt: t });
  };
  for (let i = 0; i < section.length; i++) {
    const ch = section[i];
    if (ch === '"') {
      const end = section.indexOf('"', i + 1);
      if (end < 0) return null;
      lit(section.slice(i + 1, end));
      i = end;
    } else if (ch === "\\") { lit(section[i + 1] ?? ""); i++; }
    else if (ch === "_") { lit(" "); i++; }           // bir karakter genişliğinde boşluk
    else if (ch === "*") { i++; }                      // doldurma karakteri: sığdırma yok
    else if (ch === "[") {
      const end = section.indexOf("]", i);
      if (end < 0) return null;
      const body = section.slice(i + 1, end);
      if (body.startsWith("$")) lit(body.slice(1).split("-")[0]);
      else if (/^(h+|m+|s+)$/i.test(body)) fmt(`[${body.toLowerCase()}]`);
      else if (/^[<>=]/.test(body)) return null;       // koşullu bölüm
      i = end;
    }
    else fmt(ch);
  }
  return out;
}

const dateLike = (p: Part[]) => p.some((x) => "fmt" in x && /[ymdhs]/i.test(x.fmt.replace(/general/gi, "")));

/** Kod tarih/saat biçimi mi? */
export function isDatePattern(pattern: string): boolean {
  const p = parts(pattern.split(";")[0] ?? "");
  return !!p && dateLike(p);
}

function formatDate(value: number, p: Part[]): string | null {
  if (value < 0 || value > 2958466) return null;
  /* Saniyeye yuvarla: 0,1 günlük kayan nokta hatası "23:59:60" yazmasın. */
  const total = Math.round(value * 86400);
  const date = new Date((Math.floor(total / 86400) - 25569) * 86400000);
  const secs = total % 86400;
  const H = Math.floor(secs / 3600), M = Math.floor((secs % 3600) / 60), S = secs % 60;
  /* "mm" saatten sonra ya da saniyeden önce DAKİKAdır; belirteçler sırayla okunur. */
  const toks: ({ lit: string } | { t: string })[] = [];
  for (const x of p) {
    if ("lit" in x) { toks.push(x); continue; }
    for (const m of x.fmt.matchAll(/\[(?:h+|m+|s+)\]|AM\/PM|A\/P|y+|m+|d+|h+|s+(?:\.0+)?|[^ymdhsa[]+|./gi)) toks.push({ t: m[0] });
  }
  const isTok = (t: { lit: string } | { t: string }, re: RegExp) => "t" in t && re.test(t.t);
  const ampm = toks.some((t) => isTok(t, /^(AM\/PM|A\/P)$/i));
  const near = (i: number, dir: 1 | -1, re: RegExp) => {
    for (let j = i + dir; j >= 0 && j < toks.length; j += dir) {
      const t = toks[j];
      if ("t" in t && /^\[?[ymdhs]/i.test(t.t)) return re.test(t.t);
    }
    return false;
  };
  return toks.map((tok, i) => {
    if ("lit" in tok) return tok.lit;
    const t = tok.t, low = t.toLowerCase();
    if (/^\[h+\]$/.test(low)) return String(Math.floor(total / 3600));
    if (/^\[m+\]$/.test(low)) return String(Math.floor(total / 60));
    if (/^\[s+\]$/.test(low)) return String(total);
    if (/^am\/pm$|^a\/p$/.test(low)) return H < 12 ? "ÖÖ" : "ÖS";
    if (/^y+$/.test(low)) return low.length <= 2 ? pad(date.getUTCFullYear() % 100) : String(date.getUTCFullYear());
    if (/^m+$/.test(low)) {
      if (low.length <= 2 && (near(i, -1, /^\[?h/i) || near(i, 1, /^s/i))) return low.length === 2 ? pad(M) : String(M);
      const mo = date.getUTCMonth();
      return low.length === 1 ? String(mo + 1) : low.length === 2 ? pad(mo + 1)
        : low.length === 3 ? MONTHS[mo].slice(0, 3) : low.length === 5 ? MONTHS[mo][0] : MONTHS[mo];
    }
    if (/^d+$/.test(low)) {
      const d = date.getUTCDate();
      return low.length === 1 ? String(d) : low.length === 2 ? pad(d)
        : low.length === 3 ? DAYS[date.getUTCDay()].slice(0, 3) : DAYS[date.getUTCDay()];
    }
    if (/^h+$/.test(low)) { const h = ampm ? ((H + 11) % 12) + 1 : H; return low.length > 1 ? pad(h) : String(h); }
    if (/^s+/.test(low)) return low.startsWith("ss") ? pad(S) : String(S);
    return t;
  }).join("");
}

function formatNumber(value: number, p: Part[]): string | null {
  const digits = p.filter((x): x is { fmt: string } => "fmt" in x).map((x) => x.fmt).join("");
  if (/\//.test(digits)) return null;                    // kesir
  if (/general/i.test(digits)) return null;
  const placeholder = /[0#?]/;
  if (!placeholder.test(digits)) return p.map((x) => ("lit" in x ? x.lit : x.fmt)).join("");

  const pct = (digits.match(/%/g) ?? []).length;
  const exp = /E[+-]?(0+)/i.exec(digits);
  const core = digits.replace(/E[+-]?0+/i, "").replace(/%/g, "");
  const lastDigit = Math.max(core.lastIndexOf("0"), core.lastIndexOf("#"), core.lastIndexOf("?"));
  const scale = (core.slice(lastDigit + 1).match(/^,+/)?.[0].length ?? 0);
  const body = core.slice(0, lastDigit + 1);
  const dot = body.indexOf(".");
  const intPart = dot < 0 ? body : body.slice(0, dot);
  const decPart = dot < 0 ? "" : body.slice(dot + 1).replace(/[^0#?]/g, "");
  const grouped = /[0#?],[0#?]/.test(intPart);
  const minInt = (intPart.match(/0/g) ?? []).length;
  const minDec = decPart.replace(/[#?]+$/, "").length;

  let v = Math.abs(value) * 100 ** pct / 1000 ** scale;
  let suffix = "";
  if (exp) {
    const e = v === 0 ? 0 : Math.floor(Math.log10(v));
    v = v / 10 ** e;
    suffix = `E${e < 0 ? "-" : "+"}${pad(Math.abs(e), exp[1].length)}`;
  }
  let text = v.toLocaleString("tr-TR", {
    useGrouping: grouped, minimumIntegerDigits: Math.max(1, Math.min(21, minInt)),
    minimumFractionDigits: Math.min(20, minDec), maximumFractionDigits: Math.min(20, decPart.length),
  });
  /* "#" ile başlayan biçimde sıfırın tam kısmı yazılmaz (",5"). */
  if (minInt === 0 && v < 1 && decPart.length > 0) text = text.replace(/^0(?=,)/, "");
  text += suffix;

  /* Rakamlar İLK basamak grubunun yerine yazılır; öndeki/arkadaki sabitler durur. */
  let written = false;
  return p.map((x) => {
    if ("lit" in x) return x.lit;
    const at = x.fmt.search(placeholder);
    if (at < 0) return x.fmt.replace(/[,]/g, "");
    const before = x.fmt.slice(0, at).replace(/[.,]/g, "");
    const rest = x.fmt.slice(at);
    const tail = rest.replace(/^[0#?.,]+(?:E[+-]?0+)?/i, "").replace(/[0#?.,]/g, "");
    if (written) return before + tail;
    written = true;
    return before + text + tail;
  }).join("");
}

/** `value`yu Excel kodu `pattern` ile yazar; desteklenmiyorsa null. */
export function applyNumberFormat(value: number, pattern: string): string | null {
  if (!Number.isFinite(value)) return null;
  /* Bölümler tırnak ve köşeli ayraç DIŞINDAKİ ";" ile ayrılır. */
  const sections: string[] = [];
  let cur = "", q = false, br = false;
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === "\\" && !q) { cur += ch + (pattern[++i] ?? ""); continue; }
    if (ch === '"') q = !q;
    else if (!q && ch === "[") br = true;
    else if (!q && ch === "]") br = false;
    if (ch === ";" && !q && !br) { sections.push(cur); cur = ""; continue; }
    cur += ch;
  }
  sections.push(cur);

  let section = sections[0], negative = value < 0;
  if (value < 0 && sections.length > 1) { section = sections[1]; negative = false; }
  else if (value === 0 && sections.length > 2) section = sections[2];
  const p = parts(section);
  if (!p) return null;
  if (!section.trim()) return "";                         // boş bölüm: değer gizlenir
  if (dateLike(p)) return formatDate(value, p);
  const out = formatNumber(value, p);
  if (out === null) return null;
  /* "-0,00" yazma: yuvarlanınca sıfır olan eksi değer sıfırdır. */
  return negative && /[1-9]/.test(out) ? `-${out}` : out;
}
