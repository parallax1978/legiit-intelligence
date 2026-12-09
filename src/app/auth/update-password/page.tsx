import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AuthPage } from "@/components/auth/auth-page";
import { authPath, RECOVERY_COOKIE, researchDestination } from "@/lib/auth/redirects";
import { PasswordForm } from "./password-form";

export default async function UpdatePasswordPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const destination = researchDestination(next);
  if (!(await cookies()).has(RECOVERY_COOKIE)) {
    redirect(authPath("/auth/reset-password", destination, { error: "expired-link" }));
  }

  return (
    <AuthPage title="Choose a new password" description="Use a password you don’t use on other sites.">
      <PasswordForm destination={destination} />
    </AuthPage>
  );
}
