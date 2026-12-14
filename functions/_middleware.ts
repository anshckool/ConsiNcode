import type { PagesContext } from "./api/playlist";

type PagesFunction = (
  context: PagesContext & {
    next: (input?: Request | string, init?: RequestInit) => Promise<Response>;
  }
) => Response | Promise<Response>;

/**
 * 301-redirects visitors from the legacy `.pages.dev` production hostname
 * to `https://consincode.pages.dev`, preserving paths and query strings while
 * ignoring preview branch subdomains and `/api/*` endpoints.
 */
export const onRequest: PagesFunction = async (context) => {
  const url = new URL(context.request.url);
  if (
    url.hostname === "tracktube-playlist-tracker.pages.dev" &&
    !url.pathname.startsWith("/api/")
  ) {
    url.hostname = "consincode.pages.dev";
    return Response.redirect(url.toString(), 301);
  }
  return context.next();
};
