import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { BulkActionChooser } from "./BulkActionChooser";
import { BulkActionPanel } from "./BulkActionPanel";
import { BulkSelectionBar } from "./BulkSelectionBar";

test("selection bar renders the shared actions, live count, notices and errors", () => {
  const markup = renderToStaticMarkup(
    <BulkSelectionBar
      label="Bulk selection"
      selectedCountLabel="2 selected"
      selectPageLabel="Select this page"
      onSelectPage={() => {}}
      selectPageDisabled
      selectAllLabel="Select all matches"
      onSelectAllMatching={() => {}}
      selectAllDisabled
      clearLabel="Clear selection"
      onClear={() => {}}
      busy
      busyLabel="Locking the selection"
      notice="Filter first"
      error="Could not select"
    />,
  );
  expect(markup).toContain('role="group" aria-label="Bulk selection"');
  expect(markup).toContain("2 selected");
  expect(markup).toContain("Select this page");
  expect(markup).toContain("Select all matches");
  expect(markup).toContain("Clear selection");
  expect(markup).toContain("Locking the selection");
  expect(markup).toContain("Filter first");
  expect(markup).toContain("Could not select");
  expect(markup.match(/disabled=""/g)?.length).toBe(2);
});

test("action chooser shows pressed state and hides itself for a single action", () => {
  const markup = renderToStaticMarkup(
    <BulkActionChooser
      label="Choose an action"
      value="tag"
      onChange={() => {}}
      options={[
        { id: "tag", label: "Add tag" },
        { id: "owner", label: "Assign owner" },
      ]}
    />,
  );
  expect(markup).toContain('aria-label="Choose an action"');
  expect(markup).toContain('aria-pressed="true"');
  expect(markup).toContain('aria-pressed="false"');
  expect(markup).toContain("Add tag");
  expect(markup).toContain("Assign owner");
  expect(
    renderToStaticMarkup(
      <BulkActionChooser
        label="Choose an action"
        value="tag"
        onChange={() => {}}
        options={[{ id: "tag", label: "Add tag" }]}
      />,
    ),
  ).toBe("");
});

test("bulk action panel standardizes preview, recovery, errors and children", () => {
  const markup = renderToStaticMarkup(
    <BulkActionPanel
      panelLabel="Bulk tags"
      heading="Add a tag"
      intro="Preview before applying."
      controls={<p>Tag input</p>}
      hint={<p>Selection hint</p>}
      selectedCountLabel="2 selected"
      previewLabel="Preview changes"
      processingLabel="Working…"
      busy={false}
      previewDisabled
      onPreview={() => {}}
      errorMessage="Preview failed"
      recoveryId="op-1"
      reloadLabel="Reload result"
      onReload={() => {}}
    >
      <p>Review table</p>
    </BulkActionPanel>,
  );
  expect(markup).toContain('aria-label="Bulk tags"');
  expect(markup).toContain("Add a tag");
  expect(markup).toContain("Preview before applying.");
  expect(markup).toContain("Tag input");
  expect(markup).toContain("Selection hint");
  expect(markup).toContain("2 selected");
  expect(markup).toContain("Preview changes");
  expect(markup).toContain("Reload result");
  expect(markup).toContain("Preview failed");
  expect(markup).toContain("Review table");
  expect(markup).toContain("disabled");
});
