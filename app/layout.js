import { SITE_URL, SITE_TITLE, SITE_DESCRIPTION } from './lib/seo';
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "./components/ThemeProvider";
import SessionProvider from "./components/SessionProvider";
import {LisbonDayProvider} from "./hooks/useToday";
import {lisbonWallClock} from "./utils/planning";
import CalendarShell from "./components/CalendarShell";
import ColorPaletteManager from "./components/ColorPaletteManager";
import ServiceWorkerRegistration from "./components/ServiceWorkerRegistration";
import { paletteCSS, paletteBootstrap } from "./lib/colorPalettes";
import { bootRecovery } from './lib/bootRecovery';
import { startupScript } from './lib/startup';

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata = {
  metadataBase: new URL(SITE_URL),
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  icons: {
    icon: [{ url: "/icon-192x192.png", type: "image/png", sizes: "192x192" }, { url: "/logo.svg", type: "image/svg+xml", sizes: "any" }],
    shortcut: "/favicon.ico",
    apple: [{ url: "/brand-maskable.png?v=2", type: "image/png", sizes: "512x512" }],
  },
  manifest: "/manifest.json",
};

export default function RootLayout({ children }) {
  return (
    <html lang="pt"  suppressHydrationWarning>
      <head><style id="color-palettes">{paletteCSS()}</style><script dangerouslySetInnerHTML={{ __html: paletteBootstrap }} /><script dangerouslySetInnerHTML={{ __html: bootRecovery }} /><script dangerouslySetInnerHTML={{__html:startupScript}} /></head>
      <body className={`${geistSans.className} ${geistSans.variable} ${geistMono.variable} min-h-screen bg-canvas text-ink antialiased`} suppressHydrationWarning>
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem={true}>
          <LisbonDayProvider day={lisbonWallClock().slice(0,10)}>
          <SessionProvider>
            <ColorPaletteManager />
            <ServiceWorkerRegistration />
            <div className="calendar-shell"><CalendarShell>{children}</CalendarShell></div>
          </SessionProvider>
          </LisbonDayProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
