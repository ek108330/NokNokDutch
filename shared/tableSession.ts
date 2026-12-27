// Only the seat's own results belong to a visit. A change of game keeps the visit open.
export type TableMatch = {
  gameId: string;
  gameNumber: number;
  lastRound: number;
  rounds: number;
  roundWins: number;
  points: number;
  finished: boolean;
  won: boolean;
};

export type PersonalRound = {
  number: number;
  points: number;
  roundWon: boolean;
  finished: boolean;
  won: boolean;
};

export function trackTableMatch(matches: TableMatch[], gameId: string, gameNumber: number, result?: PersonalRound) {
  let match = matches.find(m => m.gameNumber === gameNumber && m.gameId === gameId);
  if (!match) {
    match = { gameId, gameNumber, lastRound: 0, rounds: 0, roundWins: 0, points: 0, finished: false, won: false };
    matches.push(match);
  } else if (!result || result.number <= match.lastRound || match.finished) return false;
  if (result) {
    match.lastRound = result.number;
    match.rounds++;
    match.points += result.points;
    match.roundWins += Number(result.roundWon);
    match.finished = result.finished;
    match.won = result.won;
  }
  return true;
}

export function lastGameMatches(matches: readonly TableMatch[]) {
  if (!matches.length) return [];
  // A reconnect may append older results after the last game the player joined.
  const latest = matches.reduce((a, b) => a.gameNumber > b.gameNumber ? a : b);
  return matches.filter(match => match.gameId === latest.gameId).sort((a, b) => a.gameNumber - b.gameNumber);
}

export function groupTableMatches(matches: TableMatch[]) {
  const groups = new Map<string, TableMatch[]>();
  for (const match of matches) {
    const entries = groups.get(match.gameId) ?? [];
    entries.push(match);
    groups.set(match.gameId, entries);
  }
  return Array.from(groups, ([gameId, entries]) => ({
    gameId, entries,
    victories: entries.filter(m => m.won).length,
    completed: entries.filter(m => m.finished).length,
    rounds: entries.reduce((sum,m) => sum + m.rounds, 0),
    roundWins: entries.reduce((sum,m) => sum + m.roundWins, 0),
    points: entries.reduce((sum,m) => sum + m.points, 0),
  }));
}
