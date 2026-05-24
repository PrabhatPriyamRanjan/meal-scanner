"use client";
// PWA install button. Listens for `beforeinstallprompt`, stashes the deferred
// event, and shows a small button in the top-nav once available. Hides itself
// after install (`appinstalled`) or once the user has dismissed it.
//
// On iOS Safari there is no programmatic install API — we show a one-time
// hint with the share-sheet instructions instead.

import { useEffect, useRef, useState } from "react";
import { Download, X } from "lucide-react";

type BIPEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

const DISMISS_KEY = "plateiq.pwa.dismissed";

export function PwaInstall() {
  const [event, setEvent] = useState<BIPEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [iosHint, setIosHint] = useState(false);
  const seenIos = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (localStorage.getItem(DISMISS_KEY) === "1") setDismissed(true);
    const isStandalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      // @ts-ignore — iOS Safari only
      window.navigator?.standalone === true;
    if (isStandalone) setInstalled(true);

    function onBIP(e: Event) {
      e.preventDefault();
      setEvent(e as BIPEvent);
    }
    function onInstalled() {
      setInstalled(true);
      setEvent(null);
    }
    window.addEventListener("beforeinstallprompt", onBIP);
    window.addEventListener("appinstalled", onInstalled);
    // iOS detection for the help bubble
    const ua = window.navigator.userAgent;
    const isIos = /iPad|iPhone|iPod/.test(ua);
    if (isIos && !isStandalone) seenIos.current = true;
    return () => {
      window.removeEventListener("beforeinstallprompt", onBIP);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (installed || dismissed) return null;
  // No install event AND not iOS → nothing useful to show.
  if (!event && !seenIos.current) return null;

  async function install() {
    if (!event) { setIosHint(true); return; }
    await event.prompt();
    const choice = await event.userChoice;
    if (choice.outcome === "dismissed") {
      localStorage.setItem(DISMISS_KEY, "1");
      setDismissed(true);
    }
    setEvent(null);
  }
  function dismiss() {
    localStorage.setItem(DISMISS_KEY, "1");
    setDismissed(true);
  }

  return (
    <>
      <button
        onClick={install}
        title={event ? "Install Plate IQ as an app" : "How to add to home screen"}
        className="hidden sm:inline-flex items-center gap-1 h-9 px-3 rounded-xl border border-brand-500/40 text-brand-400 bg-brand-500/10 hover:bg-brand-500/20 text-xs"
      >
        <Download className="w-3.5 h-3.5" /> Install
      </button>
      {iosHint && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 card px-4 py-3 max-w-sm text-sm flex items-start gap-3">
          <div className="flex-1">
            <div className="font-display text-sm">Add Plate IQ to your iPhone</div>
            <div className="text-xs text-ink-dim mt-1">
              Tap the <span className="px-1 py-0.5 rounded bg-bg-soft border border-line">Share</span> icon, then choose <span className="px-1 py-0.5 rounded bg-bg-soft border border-line">Add to Home Screen</span>.
            </div>
          </div>
          <button onClick={() => { setIosHint(false); dismiss(); }} className="text-ink-faint hover:text-ink"><X className="w-4 h-4" /></button>
        </div>
      )}
    </>
  );
}
