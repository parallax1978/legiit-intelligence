import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { AdminConsole } from "@/components/admin/admin-console";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const user = await getCurrentUserProfile();

  if (!user || user.role !== "admin") {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h1 className="text-2xl font-bold text-[#101828] dark:text-white">
          Administrator Access Required
        </h1>
        <p className="text-sm text-[#475467] dark:text-[#98A2B3]">
          This operations control plane is strictly protected by server-side role authorization.
          Normal users and unauthenticated visitors cannot access admin controls or audit data.
        </p>
        <Link
          href="/"
          className="inline-block rounded-xl brand-gradient px-5 py-2.5 text-sm font-semibold text-white"
        >
          Return Home
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8">
      <AdminConsole />
    </div>
  );
}
