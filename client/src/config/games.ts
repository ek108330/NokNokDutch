import { useCallback, useEffect, useRef, useState, type TouchEvent } from "react";
import catalog from "../../../shared/games.json";
import type { HubListing } from "../../../shared/hubTypes";
import dutchLogo from "../assets/noknokdutch-logo-transparent.png";

import card7 from "../assets/card7.png";

const logos: Record<string, string> = { dutch: dutchLogo, card7 };
export const games = catalog.map(game => ({ ...game, logo: logos[game.id] }));
export const selectedGame = (id?: string | null) => games.find(game => game.id === id) ?? games[0];
const storageKey = "cardz-game";

export function useGameSelection(enabled: boolean, hubs: HubListing[], changeHub?: (id: string) => void) {
  const [game, setGame] = useState(() => {
    try { return selectedGame(localStorage.getItem(storageKey)); }
    catch { return games[0]; }
  });
  const selectGame = useCallback((id?: string) => setGame(selectedGame(id)), []);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const orderedHubs = [...hubs].sort((a, b) =>
    Number(selectedGame(b.gameId) === game) - Number(selectedGame(a.gameId) === game));
  useEffect(() => {
    try { localStorage.setItem(storageKey, game.id); } catch { /* Session only */ }
  }, [game]);
  const gestures = {
    onTouchStart(event: TouchEvent) {
      swipe.current = null;
      if (changeHub && !(event.target as Element).closest('.brand, #lobby-title')) return;
      if ((!enabled && !changeHub) || games.length < 2 || event.touches.length !== 1 ||
          (event.target as Element).closest("dialog, input, button, a, select")) return;
      const touch = event.touches[0];
      swipe.current = { x: touch.clientX, y: touch.clientY };
    },
    onTouchCancel() { swipe.current = null; },
    onTouchEnd(event: TouchEvent) {
      const start = swipe.current;
      swipe.current = null;
      if (!start || (!enabled && !changeHub)) return;
      const dx = event.changedTouches[0].clientX - start.x;
      const dy = event.changedTouches[0].clientY - start.y;
      if (Math.abs(dx) >= 55 && Math.abs(dx) > Math.abs(dy) * 1.5)
        (changeHub ?? selectGame)(games[(games.indexOf(game) - Math.sign(dx) + games.length) % games.length].id);
    },
  };
  return { game, selectGame, gestures, orderedHubs };
}
