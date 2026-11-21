import { describe, expect, test } from "bun:test";
import { buildContentSecurityPolicy } from "../security-headers";
import { parseSocialVideo } from "./socialVideo";
import { storyVideoUrls } from "./storyEditorial";

describe("approved social video embeds", () => {
  test("normalizes provider links and drops tracking parameters", () => {
    const facebook = parseSocialVideo(
      "https://m.facebook.com/HKSCDA/videos/title/1596178375133627/?ref=share",
    );
    expect(facebook?.platform).toBe("Facebook");
    const iframe = new URL(facebook!.embedUrl);
    expect(iframe.origin + iframe.pathname).toBe("https://www.facebook.com/plugins/video.php");
    expect(iframe.searchParams.get("href")).toBe(
      "https://www.facebook.com/video.php?v=1596178375133627",
    );
    expect(parseSocialVideo("https://instagram.com/hkscda/reel/DfJNeOBhVb3/?igsh=example")).toEqual(
      {
        platform: "Instagram",
        watchUrl: "https://www.instagram.com/reel/DfJNeOBhVb3/",
        embedUrl: "https://www.instagram.com/reel/DfJNeOBhVb3/embed/",
      },
    );
  });

  test.each([
    "https://www.instagram.com.evil.test/reel/DfJNeOBhVb3/",
    "https://www.instagram.com@evil.test/reel/DfJNeOBhVb3/",
    "https://user@www.instagram.com/reel/DfJNeOBhVb3/",
    "https://www.instagram.com:8443/reel/DfJNeOBhVb3/",
    "http://www.instagram.com/reel/DfJNeOBhVb3/",
    "https://www.instagram.com/reel/DfJNeOBhVb3/embed/",
    "https://www.facebook.com/HKSCDA/posts/1521160946703042/",
    "https://www.facebook.com/plugins/video.php?href=https://evil.test/",
    "https://www.facebook.com/video.php?v=abc123",
    "javascript:void(0)",
  ])("rejects an unsupported permalink %s", (link) => {
    expect(parseSocialVideo(link)).toBeNull();
  });

  test("current editorial entries use permitted iframe paths without enabling provider scripts", () => {
    const policy = buildContentSecurityPolicy();
    const frames = policy.split("; ").find((directive) => directive.startsWith("frame-src "))!;
    const scripts = policy.split("; ").find((directive) => directive.startsWith("script-src "))!;
    expect(scripts).not.toMatch(/facebook\.com|instagram\.com/);
    for (const urls of Object.values(storyVideoUrls)) {
      expect(new Set(urls).size).toBe(urls.length);
      for (const url of urls) {
        const video = parseSocialVideo(url);
        expect(video).not.toBeNull();
        expect(
          frames
            .split(" ")
            .some((source) => source.startsWith("https://") && video!.embedUrl.startsWith(source)),
        ).toBe(true);
      }
    }
  });
});
