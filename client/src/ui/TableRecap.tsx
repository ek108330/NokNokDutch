import { Trophy } from "lucide-react";
import { groupTableMatches, type TableMatch } from "../../../shared/tableSession";
import { games } from "../config/games";
import "./TableRecap.css";

const average = new Intl.NumberFormat("fr", { maximumFractionDigits: 1 });
const count = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

export default function TableRecap({ matches, onHome, onArchive }: {
  matches: TableMatch[]; onHome: () => void; onArchive?: () => void;
}) {
  const groups = groupTableMatches(matches);
  return <main className="table-recap" aria-labelledby="recap-title">
    <header>
      <h1 id="recap-title">Bilan de la table</h1>
      <p>Tes résultats depuis ton arrivée</p>
    </header>
    <div className="recap-scroll">
      {!groups.length && <p>Tu n’as participé à aucune manche.</p>}
      {groups.map(({ gameId, entries, victories, rounds, roundWins, points }) => {
        const game = games.find(g => g.id === gameId);
        return <section key={gameId} aria-label={game?.name ?? gameId} data-game={gameId}>
          <h2>{game ? <img src={game.logo} alt={game.name} /> : gameId}</h2>
          <dl>
            <div><dt>Parties</dt><dd>{entries.length}</dd></div>
            <div><dt>Victoires</dt><dd>{victories}</dd></div>
            <div><dt>Points</dt><dd>{points}</dd></div>
            <div><dt>Manches</dt><dd>{rounds}</dd></div>
            <div><dt>Gagnées</dt><dd>{roundWins}</dd></div>
            <div><dt>Pts / manche</dt><dd>{rounds ? average.format(points / rounds) : "—"}</dd></div>
          </dl>
          <ol>{entries.map((match, index) => <li key={match.gameNumber}>
            <span>Partie {index + 1}<small>{count(match.rounds, "manche")}</small></span>
            <span data-won={match.won || undefined}>{match.won && <Trophy aria-hidden="true" size={15} />}
              {match.won ? "Victoire" : match.finished ? "Terminée" : "Inachevée"}</span>
            <strong>{match.points} pts</strong>
          </li>)}</ol>
        </section>;
      })}
      {groups.some(group => group.completed < group.entries.length) && <p>Seules les manches terminées sont comptées.</p>}
      {onArchive && <button type="button" className="recap-archive" onClick={onArchive}>Détail de la dernière partie</button>}
    </div>
    <button autoFocus type="button" onClick={onHome}>Retour à l’accueil</button>
  </main>;
}
