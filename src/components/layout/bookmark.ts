// Dynamic router navigations can append a hash twice. Restore it on arrival
// without reloading the document and losing plans when storage is unavailable.
let pending: URL | undefined;

export function bookmarkPath(destination: string) {
  const url = new URL(destination, window.location.origin);
  pending = url.hash ? url : undefined;
  return url.pathname + url.search;
}

export function restoreBookmark() {
  const target = pending;
  pending = undefined;
  if (target && target.pathname === location.pathname && target.search === location.search) {
    history.replaceState(null, "", target.href);
  }
}
