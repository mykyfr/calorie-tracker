/**
 * Tiny hash-based router: URLs look like  #/today/2026-12-12  or  #/weight.
 *
 * Hash URLs work on static hosting (GitHub Pages) without server config, and every
 * screen change becomes a browser history entry, so the phone's Back button behaves.
 */
import { useEffect, useRef, useState } from 'preact/hooks';

// ── Unsaved changes ─────────────────────────────────────────────────────────
// Screens with typed-in work register a check. Leaving the screen any way (Back button
// or gesture, the ← arrow, the tabs, a link) first asks "Leave without saving?", and
// "Cancel" keeps you where you were with everything still there.

interface Guard {
  dirty: () => boolean;
  message: string;
}
const guards = new Set<Guard>();
/** Set when a navigation was already confirmed (or needs none), so it isn't asked twice. */
let confirmedHash: string | undefined;
let lastHash = typeof location === 'undefined' ? '' : location.hash;

function unsavedMessage(): string | undefined {
  for (const g of guards) if (g.dirty()) return g.message;
  return undefined;
}

/** Asks before leaving if anything is unsaved. True = go ahead. */
export function confirmLeave(): boolean {
  const msg = unsavedMessage();
  return msg === undefined || confirm(msg);
}

/**
 * Warns before leaving this screen while `dirty` is true. Returns `release()`: call it just
 * before navigating away after saving (or deleting), so that doesn't ask.
 */
export function useLeaveGuard(dirty: boolean, message = 'Leave without saving? Your changes will be lost.'): () => void {
  const state = useRef({ dirty, released: false });
  state.current.dirty = dirty;
  useEffect(() => {
    const guard: Guard = { dirty: () => state.current.dirty && !state.current.released, message };
    guards.add(guard);
    return () => { guards.delete(guard); };
  }, [message]);
  return () => { state.current.released = true; };
}

/**
 * Tracks whether a form's values differ from how they started. Pass everything the
 * user can change; compares by value.
 */
export function useChanged(values: unknown, resetKey?: unknown): boolean {
  const start = useRef<{ json: string; key: unknown } | undefined>(undefined);
  const now = JSON.stringify(values);
  // A new resetKey (e.g. after saving in place) makes the current values the new start.
  if (start.current === undefined || !Object.is(start.current.key, resetKey)) start.current = { json: now, key: resetKey };
  return now !== start.current.json;
}

// Closing the tab or reloading with unsaved work: the browser asks too.
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (e) => {
    if (unsavedMessage() !== undefined) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
}

/** Current route as path segments, e.g. ['today', '2026-12-12']. */
export function currentRoute(): string[] {
  return location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
}

export function useRoute(): string[] {
  const [route, setRoute] = useState(currentRoute);
  useEffect(() => {
    const onChange = () => {
      const next = location.hash;
      if (next === lastHash) return;
      const preApproved = confirmedHash === next || skipNextCheck;
      skipNextCheck = false;
      confirmedHash = undefined;
      if (!preApproved && !confirmLeave()) {
        // Back button, gesture or a link while something's unsaved, and you chose to stay:
        // put the screen's address back (without adding a step to the Back history).
        history.pushState(null, '', lastHash || '#/');
        return;
      }
      lastHash = next;
      setRoute(currentRoute());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onChange);
    // Catch a change made between the first render and this listener being added.
    if (currentRoute().join('/') !== route.join('/')) setRoute(currentRoute());
    lastHash = location.hash;
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

/** Go to a screen, e.g. navigate('weight') or navigate('today', date). */
export function navigate(...segments: (string | number)[]): void {
  const hash = '#/' + segments.map((s) => encodeURIComponent(String(s))).join('/');
  if (hash === location.hash) return;
  if (!confirmLeave()) return;
  confirmedHash = hash;
  location.hash = hash;
}

/** Replace the current screen without adding a history entry (e.g. after saving a form). */
export function replace(...segments: (string | number)[]): void {
  const url = '#/' + segments.map((s) => encodeURIComponent(String(s))).join('/');
  if (!confirmLeave()) return;
  confirmedHash = url;
  history.replaceState(null, '', url);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

/** Like the phone's Back button; falls back to `fallback` if there's no history. */
export function goBack(...fallback: (string | number)[]): void {
  if (history.length > 1) {
    if (!confirmLeave()) return;
    // Whatever the previous address is, this step was approved.
    skipNextCheck = true;
    history.back();
  } else navigate(...(fallback.length ? fallback : ['today']));
}
let skipNextCheck = false;
