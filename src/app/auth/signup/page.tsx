import { AuthForm } from "@/components/auth/auth-form";
import { AuthPage } from "@/components/auth/auth-page";
import { researchDestination } from "@/lib/auth/redirects";

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ next?: string; ref?: string }> }) {
  const { next, ref } = await searchParams;
  const referralCode = typeof ref === "string" && /^LI[0-9A-F]{8}$/i.test(ref) ? ref.toUpperCase() : "";
  return (
    <AuthPage title="Create a free account" description="Keep your research history and save context for future questions.">
      <AuthForm mode="signup" destination={researchDestination(next)} referralCode={referralCode} />
    </AuthPage>
  );
}
