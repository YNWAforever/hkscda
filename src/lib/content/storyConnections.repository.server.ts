import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { PUBLIC_VISIBLE_ANIMAL_STATUSES, type Animal } from "../../types/animal";
import { isPublicAnimalId } from "../animals/publicAnimal";
import { CONTENT_SLUG_PATTERN } from "./limits";
import { storyEditorialAnimals } from "./storyEditorial";
import { animalStoryAnchor, parseAnimalRoute, storyAnimalLink } from "./storyConnections";
import type { ContentDetail } from "./types";

const animalRelationships = ["primary_subject", "related_case"] as const;
const revisionJoin = "revision:content_revision!published_revision_id!inner";
const linkedAnimal = z.object({
  linked_id: z.string().refine(isPublicAnimalId),
  linked_type: z.literal("animal"),
  relationship: z.enum(animalRelationships),
});
const storyCard = z.object({
  published_slug: z.string().regex(CONTENT_SLUG_PATTERN),
  revision: z.object({ title: z.string(), summary: z.string() }),
});
const storyAnimal = z.object({
  id: z.string().refine(isPublicAnimalId),
  name: z.string(),
  type: z.enum(["cat", "dog"]),
  adoption_eligible: z.boolean(),
  sponsorship_eligible: z.boolean(),
});

export async function listStoriesForAnimal(
  client: SupabaseClient,
  animal: Pick<Animal, "id" | "type">,
  now = () => new Date(),
) {
  if (!isPublicAnimalId(animal.id)) return [];
  const publishedPaths = [`/animals/${animal.type}/${animal.id}`, `/sponsors/${animal.id}`];
  const curatedSlugs = Object.entries(storyEditorialAnimals)
    .filter(([, ids]) => ids.includes(animal.id))
    .map(([slug]) => slug);
  const matches = animalRelationships.map((relationship) => {
    const link = { linked_type: "animal", linked_id: animal.id, relationship };
    return `authoring_snapshot->links.cs.${JSON.stringify(JSON.stringify([link]))}`;
  });
  const ctaPaths = publishedPaths.flatMap((href) => [
    href,
    `${href}/`,
    `${href}#${animalStoryAnchor}`,
    `${href}/#${animalStoryAnchor}`,
  ]);
  matches.push(`public_snapshot->content->>cta_url.in.(${ctaPaths.join(",")})`);
  if (curatedSlugs.length) {
    matches.push(`public_snapshot->content->>slug.in.(${curatedSlugs.join(",")})`);
  }
  const date = now().toISOString();
  const { data, error } = await client
    .from("content_item")
    .select(
      `published_slug,${revisionJoin}(title:public_snapshot->content->>title,summary:public_snapshot->content->>summary)`,
    )
    .eq("status", "published")
    .neq("content_class", "demo")
    .eq("revision.public_snapshot->content->>type", "rescue_story")
    .or(`effective_from.is.null,effective_from.lte.${date}`)
    .or(`effective_until.is.null,effective_until.gte.${date}`)
    .or(matches.join(","), { referencedTable: "revision" })
    .order("published_at", { ascending: false, nullsFirst: false })
    .order("id");
  if (error) throw error;
  return z
    .array(storyCard)
    .parse(data)
    .map(({ published_slug, revision }) => ({
      slug: published_slug,
      ...revision,
    }));
}

export async function listAnimalsForStory(
  client: SupabaseClient,
  content: Pick<ContentDetail, "id" | "slug" | "ctaUrl">,
) {
  // The current published revision's curated animal links are read server-side.
  // Other authoring relationships and their identifiers stay in the CMS.
  const { data, error } = await client
    .from("content_item")
    .select(`${revisionJoin}(links:authoring_snapshot->links)`)
    .eq("id", content.id)
    .eq("published_slug", content.slug)
    .eq("status", "published")
    .neq("content_class", "demo")
    .maybeSingle();
  if (error) throw error;
  const links =
    z
      .object({ revision: z.object({ links: z.array(z.unknown()).nullable() }) })
      .nullable()
      .parse(data)?.revision.links ?? [];
  if (!data) return [];
  const cta = parseAnimalRoute(content.ctaUrl);
  const linkedIds = links.flatMap((link) => {
    const parsed = linkedAnimal.safeParse(link);
    return parsed.success ? [parsed.data.linked_id] : [];
  });
  const curatedIds = storyEditorialAnimals[content.slug] ?? [];
  const ids = [...new Set([...(cta ? [cta.id] : []), ...linkedIds, ...curatedIds])];
  if (!ids.length) return [];

  const { data: animals, error: animalError } = await client
    .from("animals")
    .select("id,name,type,adoption_eligible,sponsorship_eligible")
    .in("id", ids)
    .eq("publication_state", "published")
    .in("status", PUBLIC_VISIBLE_ANIMAL_STATUSES)
    .is("retired_at", null);
  if (animalError) throw animalError;
  const byId = new Map(
    z
      .array(storyAnimal)
      .parse(animals)
      .map((animal) => [animal.id, animal]),
  );
  return ids.flatMap((id) => {
    const animal = byId.get(id);
    if (
      !animal ||
      (cta?.id === id &&
        cta.type !== "sponsor" &&
        cta.type !== animal.type &&
        !linkedIds.includes(id) &&
        !curatedIds.includes(id))
    )
      return [];
    const link = storyAnimalLink(animal, cta?.id === id && cta.type === "sponsor");
    return link ? [link] : [];
  });
}
