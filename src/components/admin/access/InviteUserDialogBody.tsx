import { X } from "lucide-react";
import { useId } from "react";

import type { AdminRole } from "../../../lib/admin/access";
import { Button } from "../../ui/button";
import {
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../ui/dialog";
import { Label } from "../../ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/select";
import { useAdminLanguage } from "../adminI18n";
import { pickAdminCopy } from "../i18n/copy";
import { accessCopy } from "./copy";
import { RoleAccessPreview } from "./RoleAccessPreview";

const roles: AdminRole[] = ["staff", "treasurer", "admin"];

/**
 * The inside of the invite dialog: its title, a labelled close button, the email field and the
 * role menu with what each role can do. Rendered inside `DialogContent`, whose own English-only
 * close button the caller hides, so the close button here carries the admin's language.
 */
export function InviteUserDialogBody({
  email,
  role,
  pending,
  onEmailChange,
  onRoleChange,
  onSubmit,
}: {
  email: string;
  role: AdminRole;
  pending: boolean;
  onEmailChange: (email: string) => void;
  onRoleChange: (role: AdminRole) => void;
  onSubmit: () => void;
}) {
  const { language } = useAdminLanguage();
  const t = pickAdminCopy(accessCopy, language);
  const emailId = useId();
  const roleLabelId = useId();
  const roleHelpId = useId();

  return (
    <>
      <DialogClose
        className="absolute right-4 top-4 rounded-sm text-[var(--color-text-muted)] hover:text-[var(--color-panel)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]"
        aria-label={t.close}
      >
        <X className="h-4 w-4" aria-hidden />
      </DialogClose>
      <DialogHeader>
        <DialogTitle>{t.invite}</DialogTitle>
        <DialogDescription>{t.inviteDescription}</DialogDescription>
      </DialogHeader>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <div className="space-y-1">
          <Label htmlFor={emailId} className="text-[var(--color-panel)]">
            {t.email}
          </Label>
          <input
            id={emailId}
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => onEmailChange(event.target.value)}
            className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm"
          />
        </div>
        <div className="space-y-1">
          <span id={roleLabelId} className="block text-sm font-medium text-[var(--color-panel)]">
            {t.role}
          </span>
          <Select value={role} onValueChange={(value) => onRoleChange(value as AdminRole)}>
            <SelectTrigger aria-labelledby={roleLabelId} aria-describedby={roleHelpId}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {roles.map((option) => (
                <SelectItem key={option} value={option}>
                  {t.roles[option]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <dl
            id={roleHelpId}
            aria-label={t.roleDescriptionsLabel}
            className="mt-2 space-y-2 rounded-md bg-[var(--color-surface-2)] p-3 text-xs"
          >
            {roles.map((option) => (
              <div key={option} data-role={option}>
                <dt className="font-semibold text-[var(--color-panel)]">{t.roles[option]}</dt>
                <dd className="text-[var(--color-text-muted)]">{t.roleDescriptions[option]}</dd>
              </div>
            ))}
          </dl>
          <details className="mt-2 rounded-md border border-[var(--color-border)] p-3 text-xs">
            <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-[var(--color-primary)]">
              {t.previewRolePages}: {t.roles[role]}
            </summary>
            <div className="mt-2">
              <RoleAccessPreview role={role} showDescription={false} />
            </div>
          </details>
        </div>
        <DialogFooter>
          <Button type="submit" disabled={pending}>
            {pending ? t.sending : t.submitInvite}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}
