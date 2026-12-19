import type { SupabaseClient } from "@supabase/supabase-js";

import type { AdminRole } from "../admin/access";
import { shortRecordReference } from "../admin/recordReference";
import { quotedContainsOperand } from "../postgrestLike";
import {
  QUICK_NAV_RECORD_LIMIT,
  QUICK_NAV_SEARCH_MAX_LENGTH,
  QUICK_NAV_SEARCH_MIN_LENGTH,
  allowedQuickNavRecordKinds,
  type QuickNavRecordHit,
  type QuickNavRecordKind,
} from "./quickNavRecords";

const PER_KIND_LIMIT = 4;
const UUID_PATTERN = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

type AdoptionCaseRow = { id: string; applicant_name: string | null };
type AnimalRow = {
  id: string;
  name: string | null;
  name_en: string | null;
  code: string | null;
};
type ContentRow = { id: string; title: string | null; slug: string | null };
type SupporterRow = { id: string; name: string | null; email: string | null };
type VolunteerProfileRow = { id: string; display_name: string | null };

function label(value: string | null | undefined, fallbackId: string) {
  const trimmed = value?.trim();
  return trimmed || shortRecordReference(fallbackId);
}

async function searchAdoptionCases(
  client: SupabaseClient,
  like: string,
): Promise<QuickNavRecordHit[]> {
  const { data, error } = await client
    .from("adoption_case")
    .select("id,applicant_name")
    .or(`applicant_name.ilike.${like},applicant_phone.ilike.${like},applicant_email.ilike.${like}`)
    .order("created_at", { ascending: false })
    .limit(PER_KIND_LIMIT);
  if (error) throw error;
  return ((data ?? []) as AdoptionCaseRow[]).map((row) => ({
    id: row.id,
    kind: "adoption_case",
    label: label(row.applicant_name, row.id),
    meta: shortRecordReference(row.id),
    href: `/admin/applications/${encodeURIComponent(row.id)}?workflow=case`,
  }));
}

async function searchAnimals(client: SupabaseClient, like: string, term: string) {
  const exactId = UUID_PATTERN.test(term) ? `,id.eq.${term}` : "";
  const { data, error } = await client
    .from("animals")
    .select("id,name,name_en,code:public_profile->>code")
    .is("retired_at", null)
    .or(`name.ilike.${like},name_en.ilike.${like},public_profile->>code.ilike.${like}${exactId}`)
    .order("updated_at", { ascending: false })
    .limit(PER_KIND_LIMIT);
  if (error) throw error;
  return ((data ?? []) as AnimalRow[]).map((row) => {
    const englishName =
      row.name_en && row.name_en.trim() && row.name_en.trim() !== row.name?.trim()
        ? row.name_en.trim()
        : null;
    const code = row.code?.trim() ? `#${row.code.trim()}` : null;
    return {
      id: row.id,
      kind: "animal" as const,
      label: label(row.name, row.id),
      meta: [englishName, code].filter(Boolean).join(" · ") || shortRecordReference(row.id),
      href: `/admin/animals/${encodeURIComponent(row.id)}/edit`,
    };
  });
}

async function searchContent(client: SupabaseClient, like: string): Promise<QuickNavRecordHit[]> {
  const { data, error } = await client
    .from("content_item")
    .select("id,title,slug")
    .or(`title.ilike.${like},slug.ilike.${like}`)
    .order("updated_at", { ascending: false })
    .limit(PER_KIND_LIMIT);
  if (error) throw error;
  return ((data ?? []) as ContentRow[]).map((row) => ({
    id: row.id,
    kind: "content",
    label: label(row.title, row.id),
    meta: row.slug?.trim() || shortRecordReference(row.id),
    href: `/admin/content/${encodeURIComponent(row.id)}`,
  }));
}

async function searchSupporters(
  client: SupabaseClient,
  like: string,
): Promise<QuickNavRecordHit[]> {
  const { data, error } = await client
    .from("supporter")
    .select("id,name,email")
    .is("deleted_at", null)
    .or(`name.ilike.${like},email.ilike.${like}`)
    .order("updated_at", { ascending: false })
    .limit(PER_KIND_LIMIT);
  if (error) throw error;
  return ((data ?? []) as SupporterRow[]).map((row) => ({
    id: row.id,
    kind: "supporter",
    label: label(row.name, row.id),
    meta: row.email?.trim() || shortRecordReference(row.id),
    href: `/admin/supporters/${encodeURIComponent(row.id)}`,
  }));
}

async function searchVolunteers(
  client: SupabaseClient,
  like: string,
): Promise<QuickNavRecordHit[]> {
  const { data, error } = await client
    .from("volunteer_profile")
    .select("id,display_name")
    .or(`display_name.ilike.${like}`)
    .order("display_name", { ascending: true })
    .limit(PER_KIND_LIMIT);
  if (error) throw error;
  return ((data ?? []) as VolunteerProfileRow[]).map((row) => ({
    id: row.id,
    kind: "volunteer",
    label: label(row.display_name, row.id),
    meta: shortRecordReference(row.id),
    href: `/admin/volunteers/people/${encodeURIComponent(row.id)}`,
  }));
}

export async function searchAdminQuickNavRecords(
  client: SupabaseClient,
  role: AdminRole,
  rawQuery: string,
): Promise<QuickNavRecordHit[]> {
  const term = rawQuery.trim();
  if (term.length < QUICK_NAV_SEARCH_MIN_LENGTH || term.length > QUICK_NAV_SEARCH_MAX_LENGTH) {
    return [];
  }
  const allowed = new Set<QuickNavRecordKind>(allowedQuickNavRecordKinds(role));
  const like = quotedContainsOperand(term);
  const searches: Promise<QuickNavRecordHit[]>[] = [];
  if (allowed.has("adoption_case")) searches.push(searchAdoptionCases(client, like));
  if (allowed.has("animal")) searches.push(searchAnimals(client, like, term));
  if (allowed.has("content")) searches.push(searchContent(client, like));
  if (allowed.has("supporter")) searches.push(searchSupporters(client, like));
  if (allowed.has("volunteer")) searches.push(searchVolunteers(client, like));
  const groups = await Promise.all(searches);
  return groups.flat().slice(0, QUICK_NAV_RECORD_LIMIT);
}
