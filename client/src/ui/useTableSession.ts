import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState } from "react";
import { trackTableMatch, type PersonalRound, type TableMatch } from "../../../shared/tableSession";

type Visit = { hubId: string; playerId: string; matches: TableMatch[]; local: boolean; arrivedAfter?: [number, number] };
type Report = (playerId: string, gameNumber: number, result?: PersonalRound) => void;
export const TableSessionContext = createContext<Report | null>(null);

// Each engine reports participation and completed rounds only, never the projected hand.
export function useTableMatch(playerId: string, gameNumber: number,
  playing: boolean, result?: PersonalRound) {
  const report = useContext(TableSessionContext);
  const { number, points, roundWon, finished, won } = result ?? {};
  useLayoutEffect(() => {
    if (playing) report?.(playerId, gameNumber, number === undefined || points === undefined ? undefined : {
      number, points, roundWon: !!roundWon, finished: !!finished, won: !!won,
    });
  }, [report, playerId, gameNumber, playing, number, points, roundWon, finished, won]);
}

const key = "cardz-table-visit";

function save(visit: Visit) {
  try { (visit.local ? localStorage : sessionStorage).setItem(key, JSON.stringify(visit)); }
  catch { /* The in-memory visit remains available. */ }
}

function read(hubId: string, playerId: string, local: boolean): Visit {
  try {
    const visit = JSON.parse((local ? localStorage : sessionStorage).getItem(key) ?? "null");
    if (visit?.hubId === hubId && visit.playerId === playerId && Array.isArray(visit.matches)) return visit;
  } catch { /* No saved visit. */ }
  return { hubId, playerId, local, matches: [] };
}

export function useTableSession(table: { id: string; gameId?: string } | undefined, local: boolean) {
  const hubId = table?.id;
  const gameId = table?.gameId ?? "dutch";
  const active = useRef<Visit | null>(null);
  const [recap, setRecap] = useState<TableMatch[] | null>(null);
  const enter = useCallback((hubId: string, playerId: string, gameNumber: number, resultsRound?: number) => {
    const visit: Visit = { hubId, playerId, matches: [], local: false };
    if (resultsRound) visit.arrivedAfter = [gameNumber, resultsRound];
    active.current = visit;
    save(visit);
  }, []);
  const report = useCallback<Report>((playerId, gameNumber, result) => {
    if (!hubId) return;
    let visit = active.current;
    if (!visit || visit.hubId !== hubId || visit.playerId !== playerId) {
      visit = active.current = read(hubId, playerId, local);
    }
    if (visit.local && !local) {
      visit = active.current = { ...visit, local: false };
      save(visit);
      try { localStorage.removeItem(key); } catch { /* Already in memory. */ }
    }
    if (visit.arrivedAfter?.[0] === gameNumber && result && result.number <= visit.arrivedAfter[1]) return;
    if (trackTableMatch(visit.matches, gameId, gameNumber, result)) save(visit);
  }, [hubId, gameId, local]);

  const finish = useCallback((hubId: string, playerId: string, played: boolean, server: TableMatch[] = []) => {
    const visit = active.current?.hubId === hubId && active.current.playerId === playerId
      ? active.current : read(hubId, playerId, local);
    // The server can have finished rounds while the device was reconnecting.
    for (const match of server) {
      const previous = visit.matches.find(m => m.gameNumber === match.gameNumber && m.gameId === match.gameId);
      if (!previous) visit.matches.push(match);
      else if (previous.rounds <= match.rounds) Object.assign(previous, match);
    }
    if (played || visit.matches.length) setRecap(visit.matches.sort((a,b) => a.gameNumber - b.gameNumber));
    active.current = null;
    try { (visit.local ? localStorage : sessionStorage).removeItem(key); } catch { /* Storage unavailable. */ }
  }, [local]);
  return { enter, report, finish, recap, setRecap };
}
