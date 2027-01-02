import { useEffect, useRef, useState } from "react";
import { serverNow } from "../network/serverClock";
import type { PlayGameSound } from "./useGameAudio";

export function ActionReminder({ action, started, deadline, online, playSound, idleOnly }: {
  action: string; started: number; deadline: number; online: boolean; playSound: PlayGameSound; idleOnly?: boolean;
}) {
  const [visible, show] = useState(false);
  const sounded = useRef(false);
  useEffect(() => {
    const clock = online ? serverNow : Date.now;
    let due = started + Math.min(5000, (deadline - started) / 2);
    let timer: number;
    function refresh() {
      clearTimeout(timer);
      const now = clock();
      const active = !document.hidden && now >= due && now < deadline;
      show(active);
      if (active && !sounded.current) {
        sounded.current = true;
        const key = "card7-reminder";
        let alreadyPlayed = false;
        try {
          alreadyPlayed = sessionStorage.getItem(key) === action;
          sessionStorage.setItem(key, action);
        } catch { /* The mounted reminder still guards against repeated sounds. */ }
        if (!alreadyPlayed) playSound("select");
      }
      if (now < deadline) timer = window.setTimeout(refresh, Math.ceil((now < due ? due : deadline) - now));
    }
    function interact() {
      due = clock() + 5000;
      refresh();
    }
    if (idleOnly) {
      window.addEventListener("pointerdown", interact, true);
      window.addEventListener("keydown", interact, true);
    }
    refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointerdown", interact, true);
      window.removeEventListener("keydown", interact, true);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, [started, deadline, online, playSound, action, idleOnly]);
  return visible ? <span role="status" className="c7-reminder">À vous de jouer !</span> : null;
}
