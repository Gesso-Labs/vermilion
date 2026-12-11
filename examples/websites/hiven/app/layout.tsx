import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Outfit, Playfair_Display } from "next/font/google";
import "./globals.css";

const outfit = Outfit({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-outfit",
});

const playfair = Playfair_Display({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-playfair",
});

export const metadata: Metadata = {
  title: "Hiven — Raw Honey",
  description: "HIVEN raw honey: wild acacia, lavender and honeycomb, never heated or filtered. From the hive, straight to you.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#FAF4EC",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    // `intro` hides the hero until fonts and cutouts are ready; the stage engine removes it.
    <html lang="en" className={`${outfit.variable} ${playfair.variable} intro`} suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
