import { isList } from "../lists.ts";

// The screens drawn from the device's copy. The service worker (lib/sw-source.ts) keeps a page
// for each of them, by the same rule.
export function isLocalPath(href: string) {
  const path = href.split(/[?#]/)[0];
  return isList(path.slice(1)) || path === "/projects" || path === "/review" || /^\/(tasks|projects)\/[^/]+$/.test(path);
}

// Moves to another local screen. Nothing is needed from the server, so it only changes the URL:
// instant, and works with no network.
export function go(href: string) {
  window.history.pushState(null, "", href);
  window.scrollTo(0, 0);
}
