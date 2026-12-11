import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Archivo, Dela_Gothic_One } from "next/font/google";
import "./globals.css";

const dela = Dela_Gothic_One({
  weight: "400",
  subsets: ["latin"],
  display: "swap",
  variable: "--font-dela",
});

const archivo = Archivo({
  weight: ["500", "600", "700"],
  subsets: ["latin"],
  display: "swap",
  variable: "--font-archivo",
});

export const metadata: Metadata = {
  title: "Gelato Lab",
  description: "Artisan gelato, five flavours on a marble lazy-susan.",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" className={`${dela.variable} ${archivo.variable}`}>
      <body className="min-h-dvh bg-[#9C8FD0] font-sans text-zinc-900 antialiased">{children}</body>
    </html>
  );
}
