import { ClearStaleErrors } from "@/components/feedback/clear-stale-errors";
import type { Metadata, Viewport } from "next";
import { NavigationProgress } from "@/components/layout/navigation-progress";
import { Geist, Geist_Mono } from "next/font/google";
import { ThemeSync } from "@/components/theme/theme-switcher";
import { TooltipProvider } from "@/components/ui/tooltip";
import { THEME_INIT_SCRIPT } from "@/lib/theme";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "YP-MMS | Meeting Management System",
  description: "Sistem manajemen rapat dan notulen Yuk Peduli Grup.",
  appleWebApp: { capable: true, title: "YP-MMS", statusBarStyle: "default" },
};

// Dipasang di layar utama ponsel (PWA): judul di iOS dan warna bilah status mengikuti tema.
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0f172a" },
  ],
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  /*
    Kontrol Mode Demo. Kondisi di bawah SENGAJA berupa ekspresi literal agar dibakukan saat build:
    bila NEXT_PUBLIC_DEMO_MODE_ENABLED bukan persis "true", impor dinamis ini dibuang sehingga kode demo
    (kontrol, store, data awal) tidak ikut terkirim ke halaman mana pun. (Cek tambahan ada di config.ts.)
  */
  const DemoController =
    process.env.NEXT_PUBLIC_DEMO_MODE_ENABLED === "true"
      ? (await import("@/components/demo/demo-controller")).DemoController
      : null;

  return (
    <html
      lang="id"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col">
        <NavigationProgress />
        <ThemeSync />
        <TooltipProvider>{children}</TooltipProvider>
        <ClearStaleErrors />
        {DemoController && <DemoController />}
      </body>
    </html>
  );
}
