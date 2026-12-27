import { useCallback, useState } from "react";
import type { Game } from "../../../shared/card7/engine";

type Batch = NonNullable<Game["motion"]> & { sequence: string };

// Keep panels through rapid actions and defer results until the last panel closes.
export function useCard7Motion(sequence: string, motion: Game["motion"]) {
  const [state, setState] = useState<{ sequence: string; batches: Batch[] }>({ sequence: "", batches: [] });
  if (state.sequence !== sequence) {
    const batches = motion?.moves.length ? [...state.batches, { sequence, ...motion }] : state.batches;
    setState({ sequence, batches });
  }
  const finish = useCallback((id: string) => {
    setState(prev => ({ ...prev, batches: prev.batches.filter(b => b.sequence !== id) }));
  }, []);
  return { batches: state.batches, finish };
}
