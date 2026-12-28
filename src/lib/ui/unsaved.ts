"use client";

import { useSyncExternalStore } from "react";

/**
 * Whether the screen holds edits that leaving would lose. One form at a time
 * sets it; the app shell reads it before it navigates or signs out.
 */
export const LEAVE_MESSAGE = "Leave without saving? Your changes will be lost.";

let unsaved = false;
const listeners = new Set<() => void>();

export function setUnsaved(value: boolean): void {
  unsaved = value;
  listeners.forEach((listener) => listener());
}

/** For navigation that isn't a link. True when it is fine to go on. */
export function mayLeave(): boolean {
  return !unsaved || window.confirm(LEAVE_MESSAGE);
}

export function useUnsaved(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => unsaved,
    () => false,
  );
}
