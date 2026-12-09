import { IntelligenceWorkspace } from "@/components/intelligence/intelligence-workspace";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { getActiveHomepageBriefings } from "@/lib/intelligence/agents";
import { createServiceRoleClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await getCurrentUserProfile();
  const db = createServiceRoleClient();
  const [briefings, profile] = await Promise.all([
    getActiveHomepageBriefings(user?.id ?? null),
    user && db
      ? db.from("user_business_profiles")
          .select("business_description, target_audience, niche_interests, content_objectives")
          .eq("user_id", user.id)
          .maybeSingle()
      : null,
  ]);
  const context = profile?.data;

  return (
    <IntelligenceWorkspace
      isSignedIn={Boolean(user)}
      briefings={briefings}
      initialBusinessProfile={context ? {
        businessDescription: context.business_description ?? "",
        targetAudience: context.target_audience ?? "",
        nicheInterests: context.niche_interests ?? "",
        contentObjectives: context.content_objectives ?? "",
      } : null}
    />
  );
}
