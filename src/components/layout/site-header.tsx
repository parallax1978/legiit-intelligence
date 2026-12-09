"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  Bookmark,
  Menu,
  Moon,
  Shield,
  Sun,
  User as UserIcon,
  X,
} from "lucide-react";
import { LegiitLogo } from "@/components/brand/legiit-logo";
import { useTheme } from "@/components/theme-provider";
import type { UserProfileRecord } from "@/lib/supabase/types";
import { cn } from "@/lib/utils";

const NAV_LINKS = [
  { href: "/search", label: "Search" },
  { href: "/trending", label: "Trending" },
  { href: "/topics", label: "Topics" },
  { href: "/grader", label: "Grader" },
  { href: "/leaderboards", label: "Leaderboards" },
  { href: "/platforms", label: "Platforms" },
  { href: "/developers", label: "API & MCP" },
];

export function SiteHeader({ user }: { user: UserProfileRecord | null }) {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 border-b border-[#E4E7EC] dark:border-[#2B3648] bg-white/95 dark:bg-[#101828]/95 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-7">
          <Link
            href="/"
            id="nav-brand-home"
            className="flex items-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8A12DC] rounded-md"
            aria-label="Legiit Intelligence Home"
          >
            <LegiitLogo size="sm" />
          </Link>

          <nav className="hidden lg:flex items-center gap-1" aria-label="Main navigation">
            {NAV_LINKS.map((item) => {
              const active =
                pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "px-3 py-1.5 rounded-lg text-sm font-medium transition-colors",
                    active
                      ? "bg-[#F2F4F7] dark:bg-[#1D2939] text-[#101828] dark:text-white"
                      : "text-[#475467] dark:text-[#D0D5DD] hover:text-[#101828] dark:hover:text-white hover:bg-[#F9FAFB] dark:hover:bg-[#1D2939]/60"
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            id="theme-toggle-btn"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E4E7EC] dark:border-[#2B3648] text-[#475467] dark:text-[#D0D5DD] hover:bg-[#F2F4F7] dark:hover:bg-[#1D2939] transition-colors cursor-pointer"
          >
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          {user ? (
            <div className="hidden sm:flex items-center gap-2">
              <Link
                href="/saved"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E7EC] dark:border-[#2B3648] px-3 py-1.5 text-sm font-medium text-[#344054] dark:text-[#D0D5DD] hover:bg-[#F2F4F7] dark:hover:bg-[#1D2939]"
              >
                <Bookmark className="h-4 w-4" />
                Saved
              </Link>
              {user.role === "admin" && (
                <Link
                  href="/admin"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#8A12DC]/40 bg-[#8A12DC]/10 px-3 py-1.5 text-sm font-medium text-[#8A12DC] dark:text-[#F472C4]"
                >
                  <Shield className="h-4 w-4" />
                  Admin
                </Link>
              )}
              <Link
                href="/account"
                className="inline-flex items-center gap-1.5 rounded-lg brand-gradient px-3.5 py-1.5 text-sm font-medium text-white shadow-xs hover:opacity-95 transition-opacity"
              >
                <UserIcon className="h-4 w-4" />
                Account
              </Link>
            </div>
          ) : (
            <div className="hidden sm:flex items-center gap-2">
              <Link
                href="/auth/login"
                className="rounded-lg px-3 py-1.5 text-sm font-medium text-[#344054] dark:text-[#D0D5DD] hover:bg-[#F2F4F7] dark:hover:bg-[#1D2939]"
              >
                Sign in
              </Link>
              <Link
                href="/auth/signup"
                className="rounded-lg brand-gradient px-3.5 py-1.5 text-sm font-medium text-white shadow-xs hover:opacity-95 transition-opacity"
              >
                Create free account
              </Link>
            </div>
          )}

          <button
            type="button"
            id="mobile-menu-toggle"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label="Toggle navigation menu"
            className="inline-flex lg:hidden h-9 w-9 items-center justify-center rounded-lg border border-[#E4E7EC] dark:border-[#2B3648] text-[#475467] dark:text-[#D0D5DD]"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="lg:hidden border-t border-[#E4E7EC] dark:border-[#2B3648] bg-white dark:bg-[#101828] px-4 py-4 space-y-1">
          {NAV_LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className="block rounded-lg px-3 py-2 text-sm font-medium text-[#344054] dark:text-[#D0D5DD] hover:bg-[#F2F4F7] dark:hover:bg-[#1D2939]"
            >
              {item.label}
            </Link>
          ))}
          <div className="pt-3 mt-3 border-t border-[#E4E7EC] dark:border-[#2B3648] flex flex-wrap gap-2">
            {user ? (
              <>
                <Link
                  href="/saved"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-lg border border-[#E4E7EC] dark:border-[#2B3648] px-3 py-2 text-sm font-medium"
                >
                  Saved
                </Link>
                <Link
                  href="/account"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-lg brand-gradient px-3 py-2 text-sm font-medium text-white"
                >
                  Account
                </Link>
                {user.role === "admin" && (
                  <Link
                    href="/admin"
                    onClick={() => setMobileOpen(false)}
                    className="rounded-lg border border-[#8A12DC] px-3 py-2 text-sm font-medium text-[#8A12DC] dark:text-[#F472C4]"
                  >
                    Admin
                  </Link>
                )}
              </>
            ) : (
              <>
                <Link
                  href="/auth/login"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-lg border border-[#E4E7EC] dark:border-[#2B3648] px-3 py-2 text-sm font-medium"
                >
                  Sign in
                </Link>
                <Link
                  href="/auth/signup"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-lg brand-gradient px-3 py-2 text-sm font-medium text-white"
                >
                  Create free account
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
