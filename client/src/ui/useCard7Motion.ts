import { useCallback, useEffect, useState } from "react";
import type { Game } from "../../../shared/card7/engine";
import type { Card7View } from "../../../shared/card7/view";
import { BLIND_SWAP_PREVIEW_MS } from "../game/powers";
import { panelMs, sevenMs } from "../../../shared/card7/engine";
import { serverNow } from "../network/serverClock";

type Batch = NonNullable<Game["motion"]> & { sequence: string };

// Show the original two cards together, even for an automatic swap or a duplicate.
// The server has already applied the move. A newer decision takes precedence.
export function useSwapPreview(current: Card7View, online: boolean) {
  const [before, setBefore] = useState<Card7View>();
  const pair = before?.version === current.version - 1
    ? current.motion?.moves.filter(move => move.kind === "swap") : undefined;
  const preview = pair?.length === 2;
  if (!preview && current.decision?.targetCard?.kind === "swap" && before?.version !== current.version) {
    setBefore(current);
  }
  useEffect(() => {
    if (!preview) return;
    const age = (online ? serverNow() : Date.now()) - current.motion!.at;
    const timer = window.setTimeout(() => setBefore(undefined), Math.max(0, BLIND_SWAP_PREVIEW_MS - age));
    return () => window.clearTimeout(timer);
  }, [preview, current.version, current.motion, online]);
  return { view: preview ? before! : current, pair: preview ? pair : undefined };
}

// Keep panels through rapid actions and defer results until the last panel closes.
export function useCard7Motion(sequence: string, motion: Game["motion"], online: boolean) {
  const [mountedAt] = useState(() => online ? serverNow() : Date.now());
  const [state, setState] = useState<{ sequence: string; batches: Batch[] }>({ sequence: "", batches: [] });
  if (state.sequence !== sequence) {
    const duration = motion?.moves.some(m => m.kind === "seven") ? sevenMs : panelMs;
    const batches = motion?.moves.length && mountedAt - motion.at < duration
      ? [...state.batches, { sequence, ...motion }] : state.batches;
    setState({ sequence, batches });
  }
  const finish = useCallback((id: string) => {
    setState(prev => ({ ...prev, batches: prev.batches.filter(b => b.sequence !== id) }));
  }, []);
  return { batches: state.batches, finish };
}
