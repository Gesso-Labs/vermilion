import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Vermilion: Design it. Build it.",
  description:
    "One open-source studio for canvas designs and real Next.js websites, built with the AI agent you already use. MIT licensed, runs locally.",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-dvh bg-ink font-sans text-white antialiased">{children}</body>
    </html>
  );
}
