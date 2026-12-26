/**
 * NESNE RENKLERİ — modüllerin, kategorilerin ve türlerin kimlik renkleri.
 *
 * Kişi paletiyle (PERSON_TONES) aynı aile: uygulama tek renk dilinde kalır.
 * Fark, YEŞİLİN burada bulunmasıdır — kişiye yeşil verilmez ("bitti" gibi
 * okunur), ama Stock ya da Excel bir iş değil bir nesnedir.
 *
 * AYNI ŞEY HER YERDE AYNI RENK (Sıraç, 2026-08-30: "uyumsuzluktan nefret
 * ederim"). Bülten nerede görünürse mavi zarf, koleksiyon nerede görünürse
 * altın elbisedir — menüde, dizinde, Annual Plan'da. Yan yana gelen iki
 * kutuya komşu ton verme (altın–turuncu, mor–lacivert).
 */
export const HUE = {
  /** İznik — marka. */
  brand: "#0077a5",
  red: "#d82717",
  orange: "#dc751f",
  gold: "#c08921",
  olive: "#766b16",
  green: "#1e8a4a",
  teal: "#1f8f9c",
  blue: "#1f63cb",
  violet: "#7a3bed",
  magenta: "#ce2a93",
  plum: "#851a90",
  navy: "#143990",
  slate: "#5a6e8b",
  gray: "#5b6872",
} as const;
