"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUpRight, Bookmark, Compass, Moon, Sun, UserRound } from "lucide-react";
import { LegiitLogo } from "@/components/brand/legiit-logo";
import { useTheme } from "@/components/theme-provider";
import type { UserProfileRecord } from "@/lib/supabase/types";

export function SiteHeader({ user }: { user: UserProfileRecord | null }) {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const inResearch = pathname === "/" || pathname.startsWith("/research");
  const inHistory = pathname === "/saved";

  return (
    <header className="research-header">
      <div className="research-shell research-header-inner">
        <Link href="/" id="nav-brand-home" aria-label="Legiit Intelligence home" className="research-wordmark">
          <LegiitLogo size="md" />
        </Link>
        <nav className="research-nav" aria-label="Main navigation">
          <Link href="/" aria-current={inResearch ? "page" : undefined}>
            <Compass size={16} aria-hidden="true" />
            Research
          </Link>
          <Link href="/saved" aria-current={inHistory ? "page" : undefined}>
            <Bookmark size={15} aria-hidden="true" />
            My research
          </Link>
        </nav>
        <div className="research-header-actions">
          <button
            type="button"
            id="theme-toggle-btn"
            className="research-icon-button"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Use light theme" : "Use dark theme"}
          >
            {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          {user?.role === "admin" && <Link className="research-admin-link" href="/admin">Admin</Link>}
          {user ? (
            <Link href="/account" className="research-button research-button-small">
              <UserRound size={15} aria-hidden="true" />
              Account
            </Link>
          ) : (
            <Link href={inHistory ? "/auth/login?next=%2Fsaved" : "/auth/login"} className="research-button research-button-small">
              Sign in <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
