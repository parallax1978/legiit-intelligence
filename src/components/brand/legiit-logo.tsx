"use client";

import Image from "next/image";
import { cn } from "@/lib/utils";

interface LegiitLogoProps {
  className?: string;
  size?: "sm" | "md" | "lg";
  showDescriptor?: boolean;
}

const HEIGHT_MAP = {
  sm: { width: 68, height: 32, text: "text-sm" },
  md: { width: 80, height: 38, text: "text-[15px]" },
  lg: { width: 108, height: 52, text: "text-lg" },
};

/**
 * Preserves the exact official Legiit wordmark & gradient chevron lockup from
 * Legiit-Brand-Guidelines-2026.png without altering the Legiit mark,
 * pairing "Intelligence" cleanly as a product descriptor.
 */
export function LegiitLogo({
  className,
  size = "md",
  showDescriptor = true,
}: LegiitLogoProps) {
  const dims = HEIGHT_MAP[size];

  return (
    <span className={cn("inline-flex items-center gap-2.5 select-none", className)}>
      <Image
        src="/brand/legiit-logo-light.png"
        alt="Legiit"
        width={dims.width}
        height={dims.height}
        priority
        className="block dark:hidden object-contain h-auto"
        style={{ width: dims.width, height: "auto" }}
      />
      <Image
        src="/brand/legiit-logo-dark.png"
        alt="Legiit"
        width={dims.width}
        height={dims.height}
        priority
        className="hidden dark:block object-contain h-auto"
        style={{ width: dims.width, height: "auto" }}
      />
      {showDescriptor && (
        <>
          <span
            aria-hidden="true"
            className="h-5 w-px bg-[#D0D5DD] dark:bg-[#344054]"
          />
          <span
            className={cn(
              "font-medium tracking-tight text-[#475467] dark:text-[#D0D5DD]",
              dims.text
            )}
          >
            Intelligence
          </span>
        </>
      )}
    </span>
  );
}
