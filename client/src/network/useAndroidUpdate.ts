import { useEffect, useRef } from "react";
import { buildRevision } from "../config/gameConfig";

const retryKey = "cardz-online-retry";
const embedded = import.meta.env.MODE === "android";

export function useAndroidUpdate(connected: boolean, canReload: boolean) {
  const checked = useRef(false);
  useEffect(() => {
    if (!connected) checked.current = false;
    if (!connected || !canReload || checked.current) return;

    let retry: number;
    const controller = new AbortController();
    const { signal } = controller;
    async function check() {
      const response = await fetch("/", {
        method: "HEAD", cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
      }).catch(() => null);
      if (signal.aborted) return;
      const revision = response?.ok && response.headers.get("X-Cardz-Revision");
      if (!revision) {
        retry = window.setTimeout(check, 5_000);
        return;
      }
      if (!embedded && revision === buildRevision) {
        sessionStorage.removeItem(retryKey);
        checked.current = true;
        return;
      }
      // Une navigation en échec peut ramener la WebView sur la copie de secours.
      const delay = Math.min(15_000, Number(sessionStorage.getItem(retryKey)) - Date.now());
      if (delay > 0 || document.querySelector("dialog[open], input:focus, textarea:focus")) {
        retry = window.setTimeout(check, delay > 0 ? delay : 2_000);
        return;
      }
      sessionStorage.setItem(retryKey, String(Date.now() + 15_000));
      window.location.reload();
    }
    void check();
    return () => {
      controller.abort();
      window.clearTimeout(retry);
    };
  }, [connected, canReload]);
}
