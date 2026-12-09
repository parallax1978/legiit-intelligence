"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  Bookmark,
  ChevronDown,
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

const PRIMARY_NAV_LINKS = [
  { href: "/", label: "Intelligence" },
  { href: "/research", label: "Research" },
  { href: "/grader", label: "Grader" },
  { href: "/platforms", label: "Platforms" },
];

const SECONDARY_TOOL_LINKS = [
  { href: "/search", label: "Raw Index Search", desc: "Filter & sort verified X posts directly" },
  { href: "/trending", label: "Trending Feed", desc: "Top verified posts & rising topics" },
  { href: "/topics", label: "100 Topics", desc: "Browse seeded English niches" },
  { href: "/leaderboards", label: "Leaderboards", desc: "Top creators by niche" },
  { href: "/request-creator", label: "Submit Creator", desc: "Queue any public X handle" },
  { href: "/developers", label: "REST API & MCP", desc: "Programmatic read-only access" },
  { href: "/referrals", label: "Referrals", desc: "Share & expand daily allowances" },
];

export function SiteHeader({ user }: { user: UserProfileRecord | null }) {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);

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
            {PRIMARY_NAV_LINKS.map((item) => {
              const active =
                item.href === "/"
                  ? pathname === "/"
                  : pathname === item.href || pathname.startsWith(`${item.href}/`);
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

            {/* Secondary Tools Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setToolsOpen((v) => !v)}
                onBlur={() => setTimeout(() => setToolsOpen(false), 180)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-medium text-[#475467] dark:text-[#D0D5DD] hover:text-[#101828] dark:hover:text-white hover:bg-[#F9FAFB] dark:hover:bg-[#1D2939]/60 cursor-pointer"
              >
                Explore Tools
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
              {toolsOpen && (
                <div className="absolute left-0 mt-1.5 w-64 rounded-xl border border-[#E4E7EC] dark:border-[#2B3648] bg-white dark:bg-[#101828] shadow-lg p-1.5 z-50">
                  {SECONDARY_TOOL_LINKS.map((t) => (
                    <Link
                      key={t.href}
                      href={t.href}
                      onClick={() => setToolsOpen(false)}
                      className="block rounded-lg px-3 py-2 hover:bg-[#F8F9FC] dark:hover:bg-[#1D2939]"
                    >
                      <div className="text-xs font-semibold text-[#101828] dark:text-white">
                        {t.label}
                      </div>
                      <div className="text-[11px] text-[#667085] dark:text-[#98A2B3]">{t.desc}</div>
                    </Link>
                  ))}
                </div>
              )}
            </div>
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
          {PRIMARY_NAV_LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className="block rounded-lg px-3 py-2 text-sm font-semibold text-[#101828] dark:text-white hover:bg-[#F2F4F7] dark:hover:bg-[#1D2939]"
            >
              {item.label}
            </Link>
          ))}
          <div className="pt-2 mt-2 border-t border-[#E4E7EC] dark:border-[#2B3648]">
            <div className="px-3 py-1 text-[11px] font-semibold uppercase text-[#667085]">
              Explore Tools
            </div>
            {SECONDARY_TOOL_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className="block rounded-lg px-3 py-1.5 text-sm text-[#475467] dark:text-[#D0D5DD] hover:bg-[#F2F4F7] dark:hover:bg-[#1D2939]"
              >
                {item.label}
              </Link>
            ))}
          </div>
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
