import { defaultStringifySearch, useRouter } from "@tanstack/react-router";
import { describe, expect, mock, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import type { PublicStoryMapPoint } from "../../../lib/content/types";

const realUseRouter = useRouter;
const stringifySearch = defaultStringifySearch;

mock.module("@tanstack/react-router", () => ({
  useRouter: realUseRouter,
  Link: ({
    children,
    params,
    search,
    to,
    ...props
  }: {
    children: React.ReactNode;
    params?: { slug?: string };
    search?: Record<string, unknown>;
    to: string;
  }) => (
    <a
      href={`${params?.slug ? to.replace("$slug", params.slug) : to}${stringifySearch(search ?? {})}`}
      {...props}
    >
      {children}
    </a>
  ),
}));

function makePoint(index: number): PublicStoryMapPoint {
  return {
    id: `point-${index}`,
    slug: `story-${index}`,
    title: `Story ${index}`,
    animalType: index % 2 === 0 ? "dog" : "cat",
    publicStatus: "medical_care",
    rescueRegion: "Kowloon",
    publicMapLabel: `Rescue ${index}`,
    lat: 22.26 + index * 0.01,
    lng: 114.12 + index * 0.01,
    latestUpdateTitle: null,
  };
}

describe("RescueMap", () => {
  test("keeps story links visible when the Google Maps key is missing", async () => {
    const { RescueMap } = await import("./RescueMap");
    const markup = renderToStaticMarkup(
      <RescueMap points={[makePoint(1)]} apiKey="" search={{ publicStatus: "rescued" }} />,
    );

    expect(markup).toContain('href="/stories/story-1?publicStatus=rescued"');
    expect(markup).not.toContain('data-google-rescue-map="ready"');
  });

  test("defers the Google map canvas while preserving the stable shell and story link", async () => {
    const { RescueMap } = await import("./RescueMap");
    const markup = renderToStaticMarkup(<RescueMap points={[makePoint(1)]} apiKey="test-key" />);

    expect(markup).toContain('data-google-rescue-map="deferred"');
    expect(markup).toContain("min-h-[300px]");
    expect(markup).not.toContain('data-google-rescue-map="canvas"');
    expect(markup).toContain('href="/stories/story-1"');
    expect(markup).not.toContain("test-key");
    expect(markup).not.toContain("internalAddress");
    expect(markup).not.toContain("internalLocationNotes");
  });
});
