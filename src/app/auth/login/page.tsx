import { AuthForm } from "@/components/auth/auth-form";
import { AuthPage } from "@/components/auth/auth-page";
import { researchDestination } from "@/lib/auth/redirects";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  return (
    <AuthPage title="Sign in" description="Pick up your research and find your previous reports.">
      <AuthForm mode="login" destination={researchDestination(next)} expiredLink={error === "expired-link"} />
    </AuthPage>
  );
}
