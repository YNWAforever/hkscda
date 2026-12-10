/**
 * Whether the publish button may act, and which hint explains why not. When the editor offers a
 * preview, the saved version must be previewed first: publishing is public at once, so staff see
 * what goes live before it does.
 */
export function publishGate({
  disabled,
  pending,
  blocked,
  published,
  previewOffered,
  previewed,
}: {
  disabled: boolean;
  pending: boolean;
  blocked: boolean;
  published: boolean;
  previewOffered: boolean;
  previewed: boolean;
}): { canPublish: boolean; needsPreview: boolean } {
  const needsPreview = previewOffered && !previewed && !disabled && !published && !blocked;
  return {
    canPublish: !(disabled || pending || blocked || published || needsPreview),
    needsPreview,
  };
}
