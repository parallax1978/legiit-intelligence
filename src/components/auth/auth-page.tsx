import type { ReactNode } from "react";

export function AuthPage({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <section className="mx-auto max-w-md space-y-5 px-4 py-12 sm:py-16">
      <header className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight text-[#101828] dark:text-white">{title}</h1>
        <p className="text-sm leading-relaxed text-[#475467] dark:text-[#D0D5DD]">{description}</p>
      </header>
      {children}
    </section>
  );
}
