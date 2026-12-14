import type { Metadata, Viewport } from "next";
import { Barlow, Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/providers";

const barlow = Barlow({
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  variable: "--font-display",
  display: "swap",
});

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["500", "600"],
  variable: "--font-mono",
  display: "swap",
});

const COLOR_SCHEME_INIT_SCRIPT = `(function(){try{var v=localStorage.getItem('color-scheme');var m=document.querySelector('meta[name="color-scheme"]');if(m){m.setAttribute('content',v==='light'||v==='dark'?v:'light dark');}}catch(e){}})();`;

export const metadata: Metadata = {
  title: "SquadLogic",
  description: "High school MTB team management and offline trailhead check-in",
  applicationName: "SquadLogic",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    title: "SquadLogic",
    statusBarStyle: "default",
  },
  icons: {
    icon: [
      { url: "/icons/squadlogic-mark.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#1B5E3F" },
    { media: "(prefers-color-scheme: dark)", color: "#131615" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${barlow.variable} ${inter.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <meta name="color-scheme" content="light dark" />
        <script
          dangerouslySetInnerHTML={{ __html: COLOR_SCHEME_INIT_SCRIPT }}
        />
      </head>
      <body className="bg-[var(--sl-bg)] text-[var(--sl-ink)] font-sans antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
