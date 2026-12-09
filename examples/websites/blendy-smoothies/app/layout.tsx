import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Anton, DM_Sans } from "next/font/google";
import "./globals.css";

const anton = Anton({ weight: "400", subsets: ["latin"], variable: "--font-display" });
const dm = DM_Sans({ subsets: ["latin"], variable: "--font-body" });

export const metadata: Metadata = {
  title: "Blendy — cold-pressed strawberry smoothies",
  description: "Cold-pressed smoothies with nothing added. Order your first case.",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" className={`${anton.variable} ${dm.variable}`}>
      <body className="min-h-dvh bg-[#fff1f3] font-sans text-[#3a0a16] antialiased">{children}</body>
    </html>
  );
}
