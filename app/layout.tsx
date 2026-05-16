import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { GlobalShortcuts } from "@/components/GlobalShortcuts";
import { ToastProvider } from "@/components/Toast";
import { CustomJsInjector } from "@/components/CustomJsInjector";
import { AppearanceHydrator } from "@/components/AppearanceHydrator";
import { FONT_CONFIG, normalizeTheme, type Theme } from "@/lib/appearance";
import { getAppCloudflareEnv } from "@/lib/cloudflare";
import { getSetting } from "@/lib/db";
import { resolveDefaultSiteCoverImage } from "@/lib/default-cover-images";
import { getSiteUrl, getSiteUrlObject } from "@/lib/site-config";

const geistSans = localFont({
  src: [
    { path: "./fonts/geist/Geist-Regular.ttf", weight: "400", style: "normal" },
    { path: "./fonts/geist/Geist-Medium.ttf", weight: "500", style: "normal" },
    { path: "./fonts/geist/Geist-SemiBold.ttf", weight: "600", style: "normal" },
    { path: "./fonts/geist/Geist-Bold.ttf", weight: "700", style: "normal" },
  ],
  variable: "--font-geist-sans",
  display: "swap",
  fallback: ["system-ui", "Arial", "Helvetica", "sans-serif"],
});

const geistMono = localFont({
  src: [
    { path: "./fonts/geist/GeistMono-Regular.ttf", weight: "400", style: "normal" },
    { path: "./fonts/geist/GeistMono-Medium.ttf", weight: "500", style: "normal" },
    { path: "./fonts/geist/GeistMono-SemiBold.ttf", weight: "600", style: "normal" },
    { path: "./fonts/geist/GeistMono-Bold.ttf", weight: "700", style: "normal" },
  ],
  variable: "--font-geist-mono",
  display: "swap",
  fallback: ["SFMono-Regular", "Consolas", "Monaco", "monospace"],
});

const SITE_URL = getSiteUrl()
const DEFAULT_SITE_OG_IMAGE = resolveDefaultSiteCoverImage(SITE_URL)

export const metadata: Metadata = {
  metadataBase: getSiteUrlObject(),
  title: {
    default: 'airobot blog',
    template: '%s · airobot blog',
  },
  description: '记录思考，分享所学，留住当下。技术、生活、读书笔记的数字花园。',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [
      { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  },
  manifest: '/manifest.json',
  alternates: {
    types: {
      'application/rss+xml': '/feed.xml',
    },
  },
  openGraph: {
    type: 'website',
    locale: 'zh_CN',
    url: SITE_URL,
    siteName: 'airobot blog',
    title: 'airobot blog',
    description: '记录思考，分享所学，留住当下。技术、生活、读书笔记的数字花园。',
    images: [
      {
        url: DEFAULT_SITE_OG_IMAGE,
        width: 1280,
        height: 720,
        alt: 'airobot blog',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'airobot blog',
    description: '记录思考，分享所学，留住当下。技术、生活、读书笔记的数字花园。',
    images: [DEFAULT_SITE_OG_IMAGE],
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  let customJs = ''
  let bodyFont = ''
  let defaultTheme: Theme = 'default'
  try {
    const env = await getAppCloudflareEnv()
    if (env?.DB) {
      const [customJsValue, bodyFontValue, defaultThemeValue] = await Promise.all([
        getSetting(env.DB, 'custom_js'),
        getSetting(env.DB, 'body_font'),
        getSetting(env.DB, 'default_theme'),
      ])
      customJs = customJsValue || ''
      bodyFont = bodyFontValue || ''
      defaultTheme = normalizeTheme(defaultThemeValue)
    }
  } catch {}

  const font = FONT_CONFIG[bodyFont]
  return (
    <html
      lang="zh-CN"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      data-font={bodyFont || 'default'}
      data-theme={defaultTheme !== 'default' ? defaultTheme : undefined}
      suppressHydrationWarning
    >
      <head>
        {font?.link && <link rel="stylesheet" href={font.link} />}
        {font && (
          <style dangerouslySetInnerHTML={{ __html: `:root { --body-font: ${font.family}; }` }} />
        )}
      </head>
      <body className="min-h-full flex flex-col">
        <AppearanceHydrator defaultTheme={defaultTheme} />
        <ToastProvider>
          <GlobalShortcuts />
          {children}
        </ToastProvider>
        {customJs && <CustomJsInjector code={customJs} />}
      </body>
    </html>
  );
}
