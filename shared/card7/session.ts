import type { Game } from "./engine.ts";
import type { HubPlayer } from "../hubTypes.ts";
import type { TableMatch } from "../tableSession.ts";

type Rival = { key: string; name: string };
type Result = Game["history"][number][number];

export function card7Round(row: Result, rows: Result[], players: Pick<HubPlayer, "id" | "pseudo" | "accountId">[]) {
  function rival(id: string): Rival {
    const player = players.find(p => p.id === id);
    return { key: player?.accountId ? "account:" + player.accountId : "seat:" + id, name: player?.pseudo ?? "Joueur parti" };
  }
  return {
    elapsed: row.elapsed ?? 0, points: row.points, bonus: row.bonus, straight: !!row.straight,
    stopped: !!row.voluntary, out: row.status === "out", lost: row.lost ?? 0,
    sent: row.stats.sent, received: row.stats.received, survived: row.stats.survived,
    targets: (row.attacks ?? []).map(rival),
    attackers: rows.flatMap(other => (other.attacks ?? []).filter(id => id === row.id).map(() => rival(other.id))),
  };
}

export type Card7Round = ReturnType<typeof card7Round>;
type Ranking = Record<string, Rival & { count: number }>;

export function newSession() {
  return {
    games: 0, wins: 0, rounds: 0, roundWins: 0, points: 0, best: 0, elapsed: 0,
    sevens: 0, straights: 0, stops: 0, out: 0, lost: 0, survived: 0, sent: 0, received: 0,
    winRun: 0, bestRun: 0, safeRun: 0, bestSafe: 0, worstLoss: 0,
    targets: {} as Ranking, attackers: {} as Ranking,
  };
}
export type Card7Session = ReturnType<typeof newSession>;

function countRivals(ranking: Ranking, rivals: Rival[]) {
  for (const rival of rivals) ranking[rival.key] = { ...rival, count: (ranking[rival.key]?.count ?? 0) + 1 };
}

// Fold each visit once, after reconciling local reports with the server.
export function addVisit(session: Card7Session, matches: TableMatch[]) {
  for (const match of matches.filter(m => m.gameId === "card7").sort((a,b) => a.gameNumber - b.gameNumber)) {
    if (match.finished) {
      session.games++;
      session.wins += Number(match.won);
      session.winRun = match.won ? session.winRun + 1 : 0;
      session.bestRun = Math.max(session.bestRun, session.winRun);
    }
    session.points += match.points;
    session.rounds += match.rounds;
    session.roundWins += match.roundWins;
    for (const round of match.card7 ?? []) {
      session.elapsed += round.elapsed;
      session.best = Math.max(session.best, round.points);
      session.sevens += Number(round.bonus);
      session.straights += Number(round.straight);
      session.stops += Number(round.stopped);
      session.out += Number(round.out);
      session.lost += round.lost;
      session.worstLoss = Math.max(session.worstLoss, round.lost);
      session.safeRun = round.out ? 0 : session.safeRun + 1;
      session.bestSafe = Math.max(session.bestSafe, session.safeRun);
      session.survived += round.survived;
      session.sent += round.sent;
      session.received += round.received;
      countRivals(session.targets, round.targets);
      countRivals(session.attackers, round.attackers);
    }
  }
}
