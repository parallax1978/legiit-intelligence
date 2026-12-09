import { AuthForm } from "@/components/auth/auth-form";
import { AuthPage } from "@/components/auth/auth-page";
import { researchDestination } from "@/lib/auth/redirects";

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  return (
    <AuthPage title="Reset your password" description="Enter the email address you use to sign in.">
      <AuthForm mode="reset" destination={researchDestination(next)} expiredLink={error === "expired-link"} />
    </AuthPage>
  );
}
