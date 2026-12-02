export type DraftBody = Record<string, unknown>;
export type FieldConflict = { key: string; local: unknown; remote: unknown };

function object(value: unknown): DraftBody {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as DraftBody) : {};
}

// PostgreSQL jsonb can return keys in a different order. Only content identifies an edit.
export function sameDraftValue(a: unknown, b: unknown): boolean {
  if ((a ?? null) === (b ?? null)) return true;
  // Pending uploads use object identity until Storage assigns them a path.
  if (a instanceof Blob || b instanceof Blob) return false;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((v, i) => sameDraftValue(v, b[i]));
  if (
    !a ||
    !b ||
    typeof a !== "object" ||
    typeof b !== "object" ||
    Array.isArray(a) ||
    Array.isArray(b)
  )
    return false;
  const left = object(a),
    right = object(b);
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].every((key) =>
    sameDraftValue(left[key], right[key]),
  );
}

export function mergeAnimalDraft(
  base: DraftBody,
  local: DraftBody,
  remote: DraftBody,
  unresolved: readonly FieldConflict[] = [],
) {
  const conflicts: FieldConflict[] = [];
  function value(key: string, before: unknown, mine: unknown, theirs: unknown) {
    if (sameDraftValue(mine, theirs)) return theirs;
    const needsChoice = unresolved.some((conflict) => conflict.key === key);
    if (!needsChoice && sameDraftValue(before, mine)) return theirs;
    if (needsChoice || !sameDraftValue(before, theirs))
      conflicts.push({ key, local: mine, remote: theirs });
    return mine;
  }
  const merged: DraftBody = {};
  for (const key of Object.keys(local)) {
    if (key === "public_profile") {
      const first = object(base[key]),
        mine = object(local[key]),
        theirs = object(remote[key]);
      const profile: DraftBody = {};
      for (const field of new Set([
        ...Object.keys(first),
        ...Object.keys(mine),
        ...Object.keys(theirs),
      ])) {
        const result = value(`public_profile.${field}`, first[field], mine[field], theirs[field]);
        if (result != null) profile[field] = result;
      }
      merged[key] = profile;
    } else if (key === "gallery") {
      merged[key] = value(key, base[key] ?? [], local[key], remote[key] ?? []);
    } else {
      merged[key] = value(key, base[key], local[key], remote[key]) ?? null;
    }
  }
  return { merged, conflicts };
}

export function chooseDraftValue(body: DraftBody, key: string, value: unknown): DraftBody {
  if (key.startsWith("public_profile.")) {
    const profile = { ...object(body.public_profile) };
    const field = key.slice("public_profile.".length);
    if (value == null) delete profile[field];
    else profile[field] = value;
    return { ...body, public_profile: profile };
  }
  return { ...body, [key]: value ?? null };
}
