import type { Metadata } from "next";
import { Sora, IBM_Plex_Sans } from "next/font/google";
import "./globals.css";

// Two families: Sora for headings and the big numbers (score, price),
// IBM Plex Sans for everything else — it has true tabular figures, so columns
// of numbers line up without falling back to a monospace face.
const sora = Sora({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-sora",
  weight: ["500", "600", "700"],
});

const plex = IBM_Plex_Sans({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-plex",
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  title: "StockAgent",
  description: "Find quality stocks and spot the risk first. Scores US and Israeli stocks on growth, profitability, valuation, analyst outlook and market sentiment.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${sora.variable} ${plex.variable}`}>
      <body>{children}</body>
    </html>
  );
}
