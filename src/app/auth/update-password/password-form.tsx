"use client";

import { useActionState } from "react";
import { authButton, authField } from "@/components/auth/styles";
import { updatePassword } from "./action";

export function PasswordForm({ destination }: { destination: string }) {
  const [notice, submit, pending] = useActionState(updatePassword, null);

  return (
    <form action={submit} className="surface-card space-y-4 rounded-2xl p-6">
      <input type="hidden" name="next" value={destination} />
      <label className="block space-y-1.5 text-sm font-medium">
        <span>New password</span>
        <input type="password" name="password" autoComplete="new-password" minLength={8} required className={authField} />
        <span className="text-xs text-[#475467] dark:text-[#D0D5DD]">Use at least 8 characters.</span>
      </label>
      <label className="block space-y-1.5 text-sm font-medium">
        <span>Confirm new password</span>
        <input type="password" name="confirmation" autoComplete="new-password" minLength={8} required className={authField} />
      </label>
      {notice && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{notice}</p>}
      <button type="submit" disabled={pending} className={authButton}>{pending ? "Updating…" : "Update password"}</button>
    </form>
  );
}
