import { Carlito } from "next/font/google";

/**
 * CARLITO — Calibri'nin ölçüleri birebir aynı olan açık lisanslı ikizi.
 *
 * Calibri yalnız Office kurulu bilgisayarda vardır; Mac'te ve telefonda
 * tarayıcı başka bir yazı tipine düşüyor, satır ve sayfa sonları Word'dekinden
 * farklı yere geliyordu. Harf genişlikleri aynı olduğu için ekranda gördüğün
 * sayfa ile indirdiğin .docx aynı yerden bölünür.
 *
 * Yalnız yazı ekranında yüklenir (`preload` kapalı), öteki sayfalara yükü yok.
 */
export const carlito = Carlito({
  weight: ["400", "700"],
  style: ["normal", "italic"],
  subsets: ["latin", "latin-ext"],
  display: "swap",
  preload: false,
  variable: "--font-carlito",
});
