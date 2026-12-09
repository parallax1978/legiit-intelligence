import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/components/theme-provider";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { getAppUrl } from "@/lib/env";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(getAppUrl()),
  title: {
    default: "Legiit Intelligence — X Social Research & Outlier Discovery",
    template: "%s | Legiit Intelligence",
  },
  description:
    "Search real English X posts, discover unknown high-performing creators, track deterministic outlier scores, velocity, and topic trends. Free public launch.",
  openGraph: {
    title: "Legiit Intelligence — X Social Research & Outlier Discovery",
    description:
      "Search real public English X posts, discover unknown creators, and inspect transparent outlier and velocity metrics.",
    type: "website",
    locale: "en_US",
    siteName: "Legiit Intelligence",
  },
  alternates: {
    canonical: "/",
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const user = await getCurrentUserProfile();

  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('li-theme');if(t==='dark'||(!t&&window.matchMedia('(prefers-color-scheme: dark)').matches)){document.documentElement.classList.add('dark');}}catch(e){}})();`,
          }}
        />
      </head>
      <body className="min-h-screen flex flex-col antialiased">
        <ThemeProvider>
          <SiteHeader user={user} />
          <main className="flex-1">{children}</main>
          <SiteFooter />
        </ThemeProvider>
      </body>
    </html>
  );
}
