export type SocialVideo = {
  platform: "Facebook" | "Instagram";
  watchUrl: string;
  embedUrl: string;
};

/** Turn an editorially approved permalink into a provider-owned iframe URL. */
export function parseSocialVideo(value: string): SocialVideo | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.port || url.username || url.password) return null;

  if (["www.instagram.com", "instagram.com"].includes(url.hostname)) {
    const match = url.pathname.match(/^\/(?:[\w.]+\/)?(reel|p)\/([\w-]{3,32})\/?$/);
    if (!match) return null;
    const watchUrl = `https://www.instagram.com/${match[1]}/${match[2]}/`;
    return { platform: "Instagram", watchUrl, embedUrl: `${watchUrl}embed/` };
  }

  if (!["www.facebook.com", "facebook.com", "m.facebook.com"].includes(url.hostname)) return null;
  const id =
    url.pathname === "/video.php"
      ? url.searchParams.get("v")
      : url.pathname.match(/^\/(?:reel|(?:[\w.]+\/)?videos)(?:\/[^/]+)?\/(\d+)\/?$/)?.[1];
  if (!id || !/^\d{5,24}$/.test(id)) return null;
  const watchUrl = `https://www.facebook.com/${url.pathname.startsWith("/reel/") ? `reel/${id}/` : `video.php?v=${id}`}`;
  const params = new URLSearchParams({ href: watchUrl, show_text: "false", width: "320" });
  return {
    platform: "Facebook",
    watchUrl,
    embedUrl: `https://www.facebook.com/plugins/video.php?${params}`,
  };
}
