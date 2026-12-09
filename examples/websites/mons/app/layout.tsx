import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Archivo, JetBrains_Mono, Silkscreen, Sora } from "next/font/google";
import "./globals.css";

/* Wordmark: Archivo at width 125, weight 900 (variable font with the wdth axis). */
const archivo = Archivo({
  subsets: ["latin"],
  axes: ["wdth"],
  display: "block",
  variable: "--f-archivo",
});

/* Headline + body. */
const sora = Sora({ subsets: ["latin"], variable: "--f-sora" });

/* Micro labels, nav, tags, panels. */
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--f-mono" });

/* Loader word. */
const silk = Silkscreen({
  subsets: ["latin"],
  weight: "400",
  display: "block",
  variable: "--f-silk",
});

export const metadata: Metadata = {
  title: "MONS — Field System 08",
  description: "MONS rain shell system. Hover to unmask.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${archivo.variable} ${sora.variable} ${mono.variable} ${silk.variable} js-anim`}
      suppressHydrationWarning
    >
      <body>
        <noscript>
          <style>{`html.js-anim .rv,html.js-anim #model,html.js-anim #wm .band{opacity:1}#ld,#wm .slice{display:none}`}</style>
        </noscript>
        {children}
      </body>
    </html>
  );
}
