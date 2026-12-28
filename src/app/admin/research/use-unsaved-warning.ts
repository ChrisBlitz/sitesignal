"use client";

import { useEffect } from "react";
import { LEAVE_MESSAGE, setUnsaved } from "@/lib/ui/unsaved";

/**
 * Asks before unsaved changes are lost: a reload, a closed tab, a link, or the
 * browser's Back and Forward buttons. The phone section menu and the log out
 * button read the same flag.
 *
 * Back and Forward use the browser's Navigation API. Browsers without it don't
 * ask, and Chrome won't let a page hold back a second Back press until it has
 * been clicked or typed in again.
 */
export function useUnsavedWarning(dirty: boolean): void {
  useEffect(() => {
    if (!dirty) return;
    setUnsaved(true);

    // Set once the reader agrees to leave, so the browser doesn't ask again.
    let agreed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = () => {
      if (!window.confirm(LEAVE_MESSAGE)) return false;
      agreed = true;
      timer = setTimeout(() => (agreed = false), 1000);
      return true;
    };

    const onUnload = (event: BeforeUnloadEvent) => {
      if (!agreed) event.preventDefault();
    };
    // Capture, so this runs before the router handles the link.
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element).closest?.("a[href]");
      if (!link || link.getAttribute("target") === "_blank") return;
      if (link.getAttribute("href")?.startsWith("#")) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey) return;
      if (!ask()) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    const onNavigate = (event: Event) => {
      const { navigationType, cancelable } = event as Event & { navigationType: string };
      if (navigationType === "traverse" && cancelable && !ask()) event.preventDefault();
    };
    const navigation = (window as Window & { navigation?: EventTarget }).navigation;

    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onClick, true);
    navigation?.addEventListener("navigate", onNavigate);
    return () => {
      setUnsaved(false);
      clearTimeout(timer);
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onClick, true);
      navigation?.removeEventListener("navigate", onNavigate);
    };
  }, [dirty]);
}
