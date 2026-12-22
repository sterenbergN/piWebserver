import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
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
const inter = Inter({ subsets: ["latin"], weight: ["300", "400", "500", "600", "700"], variable: "--font-inter", display: "swap" });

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
    <html lang="en" className={inter.variable} suppressHydrationWarning>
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
