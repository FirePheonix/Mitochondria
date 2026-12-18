import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Geist_Mono } from "next/font/google";
import { SiteEffects, themeScript } from "@/components/site-client";
import "./globals.css";

// Same face as the desktop app: Bricolage Grotesque, with its optical size
// axis so headings and small text each get the right shapes.
const sans = Bricolage_Grotesque({ variable: "--font-sans-face", subsets: ["latin"], axes: ["opsz"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Mitochondria · your personal compute network",
  description:
    "Mitochondria turns your laptops, desktops and phones into one compute network for AI agents, builds and heavy workloads, so your main machine stays fast.",
  openGraph: {
    title: "Mitochondria · your personal compute network",
    description: "Your personal compute network for AI agents, builds and heavy workloads.",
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
