import { Link } from "@tanstack/react-router";
import { Cat, Dog } from "lucide-react";
import { useEffect, useState } from "react";

import { fetchAdminJson } from "../../lib/admin/session";
import { publicAgePresentation } from "../../lib/animals/publicAge";
import { animalDisplayReference, isArchivedAnimal } from "../../lib/animals/adminSearch";
import {
  animalEditorListHref,
  getAnimalListPage,
  updateAnimalListFilters,
  animalListStatuses,
  animalAttentionFilters,
  animalListDefaults,
  type AnimalListState,
  type AnimalEditorSearch,
} from "../../lib/animals/adminListState";
import {
  recordListHref,
  rememberRecordListSelection,
  useRecordListActor,
} from "../../lib/admin/recordListContext";
import { needsSpeciesVerification } from "../../lib/animals/adminCatalogue";
import { useAnimalSearch } from "../../lib/animals/useAnimalSearch";
import {
  publicImageThumbnailUrl,
  publicImageTransformsEnabled,
} from "../../lib/animals/publicImageSources";
import type { Animal, AnimalPublicationState } from "../../types/animal";
import { ConfirmActionDialog } from "./ConfirmActionDialog";
import { ActiveFilterChips, type ActiveFilterChip } from "./ActiveFilterChips";
import { LoadFailure } from "./LoadFailure";
import { DataTable, type DataTableColumn } from "./DataTable";
import { StatusPill, type StatusTone } from "./StatusBadge";
import { useAdminLanguage } from "./adminI18n";
import { animalListCopy } from "./animalListCopy";
import { useAdminCopy } from "./i18n/copy";
import { englishAlongside, localizedText } from "./i18n/localizedText";

interface AnimalsTableProps {
  animals: Animal[];
  editorSearch?: AnimalEditorSearch;
  serverTotal?: number;
  missingPhotoLabel?: string;
  showAttention?: boolean;
  state: AnimalListState;
  onStateChange: (state: AnimalListState) => void;
  onDeleted: () => void;
  resultsState?:
    | { kind: "ready" }
    | { kind: "loading" }
    | { kind: "error"; error: unknown; onRetry: () => void; retrying: boolean };
}

const statusTones: Record<string, StatusTone> = {
  available: "success",
  adopted: "warning",
  fostered: "info",
};

function AnimalStatus({ status }: { status: string }) {
  const { copy } = useAdminLanguage();
  const label =
    status in copy.animalStatus
      ? copy.animalStatus[status as keyof typeof copy.animalStatus]
      : status;
  return <StatusPill tone={statusTones[status] ?? "neutral"}>{label}</StatusPill>;
}

const publicationTones: Record<AnimalPublicationState, StatusTone> = {
  draft: "neutral",
  published: "success",
  unpublished: "warning",
};

function AnimalPublication({ state }: { state: AnimalPublicationState }) {
  const labels = useAdminCopy(animalListCopy).publication;
  return <StatusPill tone={publicationTones[state]}>{labels[state]}</StatusPill>;
}

function AnimalAvatar({ animal }: { animal: Animal }) {
  if (animal.image_url) {
    const env = typeof import.meta.env === "undefined" ? undefined : import.meta.env;
    return (
      <img
        loading="lazy"
        decoding="async"
        width={40}
        height={40}
        src={publicImageThumbnailUrl(
          animal.image_url,
          env?.VITE_SUPABASE_URL,
          80,
          publicImageTransformsEnabled(env?.VITE_PUBLIC_IMAGE_TRANSFORMS),
        )}
        alt=""
        className="h-10 w-10 rounded object-cover"
      />
    );
  }
  return (
    <div
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-[var(--color-surface-2)] text-[var(--color-text-muted)]"
      aria-hidden="true"
    >
      {animal.type === "dog" ? <Dog className="h-5 w-5" /> : <Cat className="h-5 w-5" />}
    </div>
  );
}

export function AnimalsTable({
  animals,
  editorSearch,
  serverTotal,
  missingPhotoLabel,
  showAttention,
  onDeleted,
  state,
  onStateChange,
  resultsState = { kind: "ready" },
}: AnimalsTableProps) {
  const { copy, language } = useAdminLanguage();
  const text = useAdminCopy(animalListCopy);
  const recordListActorId = useRecordListActor();
  const search = useAnimalSearch(state, onStateChange);
  const changeFilters = (filters: Partial<Omit<AnimalListState, "page">>) =>
    search.reset(updateAnimalListFilters(state, filters));
  const [confirmDelete, setConfirmDelete] = useState<{
    id: string;
    state: AnimalListState;
    animals: Animal[];
  } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const archiveTarget =
    resultsState.kind === "ready" &&
    confirmDelete?.state === state &&
    confirmDelete.animals === animals
      ? (animals.find((animal) => animal.id === confirmDelete.id) ?? null)
      : null;
  // The controls survive query transitions; a confirmation belongs only to the
  // result snapshot on which it was opened, including cached navigation.
  useEffect(() => {
    setConfirmDelete(null);
  }, [state, animals, resultsState.kind]);

  // Searching matched only names, so the reference number printed on an
  // animal's own public page found nothing. Archived records are excluded by
  // default but stay reachable through the toggle: a retired animal still needs
  // correcting, and its applications and sponsorships still point at it.
  const list =
    serverTotal === undefined
      ? getAnimalListPage(animals, state)
      : {
          rows: animals,
          filtered: animals,
          total: serverTotal,
          page: state.page,
          pageCount: Math.max(1, Math.ceil(serverTotal / 20)),
        };
  const filtered = list.filtered;
  const listHref = editorSearch?.section
    ? recordListHref("animals", animalEditorListHref(editorSearch))
    : null;
  const rowIds = list.rows.map((animal) => animal.id);
  function rememberRecordOpen(animalId: string) {
    if (!listHref || resultsState.kind !== "ready") return;
    rememberRecordListSelection("animals", recordListActorId, listHref, rowIds, animalId);
  }
  // Species must be cat or dog. These still carry the legacy 'sponsor'
  // placeholder and need a human to say which -- it cannot be derived, and
  // guessing from a name is exactly the incorrect matching the plan forbids.
  const needsSpeciesCount = filtered.filter(needsSpeciesVerification).length;
  const activeChips: ActiveFilterChip[] = [];
  if (state.q.trim()) {
    activeChips.push({
      key: "q",
      label: text.activeFilters.search,
      value: state.q.trim(),
      onRemove: () => search.reset({ ...state, q: "", page: 1 }),
    });
  }
  if (state.status !== "all") {
    activeChips.push({
      key: "status",
      label: text.activeFilters.status,
      value: copy.animalStatus[state.status],
      onRemove: () => changeFilters({ status: "all" }),
    });
  }
  if (state.missingPhoto) {
    activeChips.push({
      key: "missingPhoto",
      label: text.activeFilters.missingPhoto,
      onRemove: () =>
        changeFilters({
          missingPhoto: undefined,
          ...(state.combined ? { combined: undefined } : {}),
        }),
    });
  } else if (state.combined) {
    activeChips.push({
      key: "combined",
      label: text.activeFilters.combined,
      onRemove: () => changeFilters({ combined: undefined }),
    });
  }
  if (state.attention) {
    activeChips.push({
      key: "attention",
      label: text.activeFilters.attention,
      value:
        state.attention === "any" ? text.attention.all : text.attention.reasons[state.attention],
      onRemove: () => changeFilters({ attention: undefined }),
    });
  }
  if (state.archived) {
    activeChips.push({
      key: "archived",
      label: text.activeFilters.archived,
      onRemove: () => changeFilters({ archived: false }),
    });
  }

  /**
   * Archives instead of deleting.
   *
   * `.delete()` on an animal was both destructive and dishonest. Nine tables
   * reference animals: `animal_profile_internal` (the internal medical and
   * behavioural record) and `animal_match` cascade, so a delete silently
   * destroyed them; `sponsorship_preference`, `adoption_followup` and
   * `adoption_application_animal_preference` are ON DELETE SET NULL, so the
   * record of which animal a sponsor actually chose was quietly erased. Where a
   * successful adoption, application or case existed the foreign key is
   * RESTRICT or NO ACTION, so the delete was rejected outright -- and the error
   * was never read, so the UI called onDeleted() and reported success while
   * nothing had happened.
   *
   * Retiring sets `retired_at` instead, which is what that column exists for:
   * it removes the animal from the working list and the public catalogues while
   * preserving every historical foreign key, the internal profile, and the
   * sponsorship and adoption history pointing at it.
   */
  async function handleArchive(id: string, archived: boolean) {
    setActionError(null);
    try {
      await fetchAdminJson("/api/admin/animals/" + encodeURIComponent(id) + "/archive", {
        method: "POST",
        body: JSON.stringify({ archived: !archived }),
      });
    } catch {
      setActionError(archived ? text.unarchiveFailed : text.archiveFailed);
      return;
    }
    setConfirmDelete(null);
    onDeleted();
  }

  function renderAnimalActions(animal: Animal) {
    const reason = state.attention === "any" ? animal.attention?.[0] : state.attention;
    const target =
      reason === "photo"
        ? "animal-photo"
        : reason === "framing"
          ? "animal-photo-framing"
          : reason === "profile"
            ? "animal-description"
            : "animal-publish-panel";
    return (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {!reason && (
          <Link
            to="/admin/coordinator/animals"
            search={{ animalId: animal.id }}
            className="inline-flex min-h-11 items-center px-2 text-sm text-[var(--color-primary)] hover:underline"
          >
            {text.profileTasks}
          </Link>
        )}
        <Link
          to="/admin/animals/$id/edit"
          params={{ id: animal.id }}
          search={editorSearch}
          hash={reason ? target : undefined}
          onClick={() => rememberRecordOpen(animal.id)}
          className="inline-flex min-h-11 items-center px-2 text-sm text-[var(--color-panel)] hover:underline"
        >
          {reason ? text.attention.actions[reason] : copy.common.edit}
        </Link>
        <details>
          <summary className="min-h-11 cursor-pointer content-center px-2 text-sm">
            {text.moreActions}
          </summary>
          {reason && (
            <Link
              to="/admin/coordinator/animals"
              search={{ animalId: animal.id }}
              className="inline-flex min-h-11 items-center px-2 text-sm underline"
            >
              {text.profileTasks}
            </Link>
          )}
          {isArchivedAnimal(animal) ? (
            <button
              type="button"
              onClick={() => handleArchive(animal.id, true)}
              className="inline-flex min-h-11 items-center px-2 text-sm text-[var(--color-primary)] hover:underline"
            >
              {text.unarchive}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete({ id: animal.id, state, animals })}
              className="inline-flex min-h-11 items-center px-2 text-sm text-[var(--color-error)] hover:underline"
              title={text.archiveHint}
            >
              {text.archive}
            </button>
          )}
        </details>
      </div>
    );
  }

  const columns: DataTableColumn<Animal>[] = [
    {
      id: "photo",
      header: copy.table.photo,
      cell: (animal) => <AnimalAvatar animal={animal} />,
    },
    {
      id: "name",
      header: copy.table.name,
      cell: (animal) => (
        <span className="font-medium">
          <span>{localizedText(animal.name, animal.name_en, language)}</span>
          {englishAlongside(animal.name_en, language) && (
            <span className="ml-1 font-normal text-[var(--color-text-muted)]">
              {animal.name_en}
            </span>
          )}
          <span className="block break-all text-xs font-normal text-[var(--color-text-muted)]">
            {text.reference} · {animalDisplayReference(animal)}
          </span>
        </span>
      ),
    },
    {
      id: "gender",
      header: copy.table.gender,
      cell: (animal) => copy.gender[animal.gender],
    },
    {
      id: "age",
      header: copy.table.age,
      cell: (animal) =>
        publicAgePresentation({ ...animal, birthday: animal.public_profile?.birthday })[language],
    },
    {
      id: "status",
      header: copy.table.status,
      cell: (animal) => <AnimalStatus status={animal.status} />,
    },
    {
      // Shown beside the care state, not folded into it: an operator needs to
      // see at a glance that a record is available but withheld, which the two
      // columns together say and either one alone cannot.
      id: "publication",
      header: text.publicationHeader,
      cell: (animal) => <AnimalPublication state={animal.publication_state ?? "published"} />,
    },
    {
      id: "actions",
      header: copy.table.actions,
      cell: renderAnimalActions,
    },
  ];
  if (state.attention) {
    columns.splice(columns.length - 1, 0, {
      id: "attention",
      header: text.attention.toggle,
      cell: (animal) =>
        animal.attention?.map((reason) => (
          <span key={reason} className="block text-sm">
            {text.attention.reasons[reason]}
          </span>
        )),
    });
  }

  return (
    <div className="space-y-4">
      <ConfirmActionDialog
        open={archiveTarget !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmDelete(null);
        }}
        title={
          archiveTarget
            ? `${text.archive} · ${localizedText(archiveTarget.name, archiveTarget.name_en, language)} · ${animalDisplayReference(archiveTarget)}`
            : text.archive
        }
        consequence={text.archiveHint}
        confirmLabel={text.archive}
        destructive
        reason="none"
        onConfirm={async () => {
          if (archiveTarget !== null) await handleArchive(archiveTarget.id, false);
        }}
      />
      {showAttention && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            aria-pressed={!!state.attention}
            onClick={() =>
              changeFilters({
                attention: state.attention ? undefined : "any",
                ...(state.attention
                  ? {}
                  : { archived: false, missingPhoto: undefined, status: "all" }),
              })
            }
            className="min-h-11 rounded-md border border-[var(--color-border)] px-3 text-sm font-semibold aria-pressed:bg-[var(--color-primary)] aria-pressed:text-[var(--color-primary-foreground)]"
          >
            {text.attention.toggle}
          </button>
          {state.attention && (
            <label className="flex flex-wrap items-center gap-2 text-sm">
              {text.attention.filter}
              <select
                value={state.attention}
                onChange={(event) => {
                  const attention = animalAttentionFilters.find(
                    (filter) => filter === event.target.value,
                  );
                  if (attention) changeFilters({ attention });
                }}
                className="min-h-11 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2"
              >
                {animalAttentionFilters.map((filter) => (
                  <option key={filter} value={filter}>
                    {filter === "any" ? text.attention.all : text.attention.reasons[filter]}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-4">
        <input
          {...search.input}
          maxLength={200}
          placeholder={text.search}
          aria-label={text.search}
          className="min-h-11 w-full max-w-xs rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)] shadow-sm focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-highlight)]"
        />
        <label className="flex items-center gap-2 text-sm text-[var(--color-text-muted)]">
          {copy.table.status}
          <select
            value={state.status}
            onChange={(event) =>
              changeFilters({ status: event.target.value as AnimalListState["status"] })
            }
            className="min-h-11 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-[var(--color-text)]"
          >
            {animalListStatuses.map((status) => (
              <option key={status} value={status}>
                {status === "all" ? text.allStatuses : copy.animalStatus[status]}
              </option>
            ))}
          </select>
        </label>
        {missingPhotoLabel && !state.attention && (
          <label className="flex items-center gap-2 text-sm text-[var(--color-text-muted)]">
            <input
              type="checkbox"
              checked={!!state.missingPhoto}
              onChange={(event) =>
                changeFilters({ missingPhoto: event.target.checked || undefined })
              }
            />
            {missingPhotoLabel}
          </label>
        )}
        {search.input.value ||
        state.archived ||
        state.missingPhoto ||
        state.attention ||
        state.status !== "all" ? (
          <button
            type="button"
            onClick={() => {
              search.reset({ ...animalListDefaults });
            }}
            className="min-h-11 rounded-lg border border-[var(--color-border)] px-3 text-sm text-[var(--color-panel)]"
          >
            {text.clearFilters}
          </button>
        ) : null}
        {!state.attention && (
          <label className="flex items-center gap-2 text-sm text-[var(--color-text-muted)]">
            <input
              type="checkbox"
              checked={state.archived}
              onChange={(event) => changeFilters({ archived: event.target.checked })}
              className="h-4 w-4"
            />
            {text.archived}
          </label>
        )}
      </div>
      <ActiveFilterChips
        chips={activeChips}
        onClearAll={() => search.reset({ ...animalListDefaults })}
      />

      {resultsState.kind === "loading" ? (
        <div role="status" className="py-12 text-center text-[var(--color-text-muted)]">
          {copy.common.loading}
        </div>
      ) : resultsState.kind === "error" ? (
        <LoadFailure
          error={resultsState.error}
          onRetry={resultsState.onRetry}
          retrying={resultsState.retrying}
        />
      ) : (
        <>
          {needsSpeciesCount > 0 ? (
            <p className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2 text-sm text-[var(--color-text-muted)]">
              {text.needsSpecies(needsSpeciesCount)}
            </p>
          ) : null}

          {actionError ? (
            <p role="alert" className="text-sm text-[var(--color-error)]">
              {actionError}
            </p>
          ) : null}

          <DataTable
            columns={columns}
            rows={list.rows}
            getRowKey={(animal) => animal.id}
            empty={
              state.attention
                ? text.attention.empty
                : state.q || state.missingPhoto || state.status !== "all"
                  ? text.noResults
                  : text.empty
            }
            renderMobileCard={(animal) => (
              <div className="flex items-start gap-3">
                <AnimalAvatar animal={animal} />
                <div className="min-w-0 flex-1 space-y-1.5">
                  {state.attention &&
                    animal.attention?.map((reason) => (
                      <p key={reason} className="text-xs">
                        {text.attention.reasons[reason]}
                      </p>
                    ))}
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">
                      <span>{localizedText(animal.name, animal.name_en, language)}</span>
                      {englishAlongside(animal.name_en, language) && (
                        <span className="ml-1 font-normal text-[var(--color-text-muted)]">
                          {animal.name_en}
                        </span>
                      )}
                    </span>
                    <AnimalStatus status={animal.status} />
                  </div>
                  <span className="block break-all text-xs font-normal text-[var(--color-text-muted)]">
                    {text.reference} · {animalDisplayReference(animal)}
                  </span>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    {copy.gender[animal.gender]} ·{" "}
                    {
                      publicAgePresentation({
                        ...animal,
                        birthday: animal.public_profile?.birthday,
                      })[language]
                    }
                  </p>
                  {renderAnimalActions(animal)}
                </div>
              </div>
            )}
          />
          {list.total > 0 ? (
            <nav
              aria-label={text.pagination}
              className="flex flex-wrap items-center justify-between gap-3 text-sm"
            >
              <p aria-live="polite">{text.summary(list.total, list.page, list.pageCount)}</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={list.page <= 1}
                  onClick={() => onStateChange({ ...state, page: list.page - 1 })}
                  className="min-h-11 rounded-lg border border-[var(--color-border)] px-3 disabled:opacity-50"
                >
                  {text.previous}
                </button>
                <button
                  type="button"
                  disabled={list.page >= list.pageCount}
                  onClick={() => onStateChange({ ...state, page: list.page + 1 })}
                  className="min-h-11 rounded-lg border border-[var(--color-border)] px-3 disabled:opacity-50"
                >
                  {text.next}
                </button>
              </div>
            </nav>
          ) : null}
        </>
      )}
    </div>
  );
}
