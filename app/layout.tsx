import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import Link from "next/link";
import { Suspense } from "react";
import Navbar from "../components/Navbar";
import { ThemeProvider } from "../components/ThemeProvider";
import { getAuthenticatedWorkoutUserId, isAdminAuthenticated } from "@/lib/security/server-auth";
import { canFileTickets } from "@/lib/tickets/store";
import FeedbackButton from "@/components/tickets/FeedbackButton";
import { THEME_SCRIPT } from "@/lib/theme";
import { signedInUser } from "@/lib/security/session";
import { AnalyticsTracker } from "@/components/AnalyticsTracker";
import { ServiceWorkerRegistrar } from "@/components/ServiceWorkerRegistrar";
import AutoErrorReporter from "@/components/AutoErrorReporter";
import { Toaster } from "@/components/ui/toast";
import "./globals.css";

// Downloaded at build time and served by the site, so no page waits on Google's servers for its text.
// The files are in app/fonts, so a build never asks Google for them: some of its answers break the build.
// Each covers its own characters, and only the first is fetched ahead. globals.css puts them in one list,
// with the stand-in shown until they arrive.
const inter = localFont({ src: './fonts/inter-latin.woff2', weight: '100 900', variable: '--font-inter', display: 'swap', adjustFontFallback: false, declarations: [{ prop: 'unicode-range', value: 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD' }] });
const interExt = localFont({ src: './fonts/inter-latin-ext.woff2', weight: '100 900', variable: '--font-inter-ext', display: 'swap', preload: false, adjustFontFallback: false, declarations: [{ prop: 'unicode-range', value: 'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF' }] });
const interGreek = localFont({ src: './fonts/inter-greek.woff2', weight: '100 900', variable: '--font-inter-greek', display: 'swap', preload: false, adjustFontFallback: false, declarations: [{ prop: 'unicode-range', value: 'U+0370-0377, U+037A-037F, U+0384-038A, U+038C, U+038E-03A1, U+03A3-03FF' }] });

const siteUrl = process.env.SITE_URL || "https://noahstuf.com";

export const metadata: Metadata = {
  // Section layouts set their own title; this adds the site name after it.
  title: { default: "Noah Sterenberg", template: "%s · Noah Sterenberg" },
  description: "Personal Website and Server Dashboard",
  metadataBase: new URL(siteUrl),
  alternates: { types: { "application/rss+xml": [{ url: "/feed.xml", title: "Posts" }] } },
  openGraph: { type: "website", siteName: "noahstuf.com", title: "Noah Sterenberg", description: "Engineer, maker and tinkerer — projects, photos, games and tools, self-hosted on a Raspberry Pi." },
  appleWebApp: { capable: true, title: "Noah Stuf", statusBarStyle: "black-translucent" },
  // Tab and home-screen icons come from app/icon.png and app/apple-icon.png. Don't set `icons`
  // here: it replaces those file icons, and the tab icon disappears.
};

export const viewport: Viewport = {
  // One for each theme; THEME_SCRIPT turns on the one that's shown.
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#2b303b" },
    { media: "(prefers-color-scheme: light)", color: "#eceff4" },
  ],
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const isAdmin = await isAdminAuthenticated();
  // Unreadable counts as signed out here; the navbar's own check corrects it.
  const user = await signedInUser().catch(() => null);
  // Feedback button: only for accounts the admin turned tickets on for, and the admin.
  const canFeedback = isAdmin || (await canFileTickets(await getAuthenticatedWorkoutUserId().catch(() => null)));

  return (
    <html lang="en" className={`${inter.variable} ${interExt.variable} ${interGreek.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <a href="#main" className="skip-link">Skip to the page</a>
        <ThemeProvider>
          <AnalyticsTracker />
          <ServiceWorkerRegistrar />
          <AutoErrorReporter />
          <Suspense fallback={null}>
            <Navbar isAdmin={isAdmin} user={user} />
          </Suspense>
          <main className="container" id="main" tabIndex={-1}>
            {children}
          </main>
          <footer style={{ padding: '2rem', textAlign: 'center', fontSize: '0.875rem', marginTop: 'auto' }}>
            <p style={{ color: 'var(--muted)' }}>© {new Date().getFullYear()} Noah Sterenberg. It’s alive.
              <Link href="/login" tabIndex={-1} aria-label="Admin login" style={{ opacity: 0, paddingLeft: '0.5rem', cursor: 'pointer' }}>.</Link>
            </p>
            {canFeedback && <FeedbackButton />}
          </footer>
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
