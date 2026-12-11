/**
 * Tiny hash-based router: URLs look like  #/today/2026-12-12  or  #/weight.
 *
 * Hash URLs work on static hosting (GitHub Pages) without server config, and every
 * screen change becomes a browser history entry, so the phone's Back button behaves.
 */
import { useEffect, useState } from 'preact/hooks';

/** Current route as path segments, e.g. ['today', '2026-12-12']. */
export function currentRoute(): string[] {
  return location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
}

export function useRoute(): string[] {
  const [route, setRoute] = useState(currentRoute);
  useEffect(() => {
    const onChange = () => {
      setRoute(currentRoute());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onChange);
    // Catch a change made between the first render and this listener being added.
    if (currentRoute().join('/') !== route.join('/')) setRoute(currentRoute());
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

/** Go to a screen, e.g. navigate('weight') or navigate('today', date). */
export function navigate(...segments: (string | number)[]): void {
  location.hash = '/' + segments.map((s) => encodeURIComponent(String(s))).join('/');
}

/** Replace the current screen without adding a history entry (e.g. after saving a form). */
export function replace(...segments: (string | number)[]): void {
  const url = '#/' + segments.map((s) => encodeURIComponent(String(s))).join('/');
  history.replaceState(null, '', url);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

/** Like the phone's Back button; falls back to `fallback` if there's no history. */
export function goBack(...fallback: (string | number)[]): void {
  if (history.length > 1) history.back();
  else navigate(...(fallback.length ? fallback : ['today']));
}
