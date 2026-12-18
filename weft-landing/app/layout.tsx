import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Geist_Mono } from "next/font/google";
import { SiteEffects, themeScript } from "@/components/site-client";
import "./globals.css";

// Same face as the desktop app: Bricolage Grotesque, with its optical size
// axis so headings and small text each get the right shapes.
const sans = Bricolage_Grotesque({ variable: "--font-sans-face", subsets: ["latin"], axes: ["opsz"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Weft · Your agents have a network now",
  description:
    "Weft turns your laptops, desktops and Android phones into one execution network for coding agents and commands. Open source, self-hosted, no cloud in the middle.",
  openGraph: {
    title: "Weft · Your agents have a network now",
    description: "Every device you own, one machine for your agents.",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#fafaf8",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning className={`${sans.variable} ${geistMono.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        {children}
        <SiteEffects />
      </body>
    </html>
  );
}
