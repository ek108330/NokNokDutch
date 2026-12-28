import { ChartColumn, Copy, House, MoveHorizontal, Trophy } from "lucide-react";
import type { Card7Session } from "../../../shared/card7/session";
import logo from "../assets/card7.png";
import "./Card7Recap.css";

const format = new Intl.NumberFormat("fr", { maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat("fr", { style: "percent", maximumFractionDigits: 1 });

function ratio(wins: number, total: number) {
  return `${wins} sur ${total} · ${total ? percent.format(wins / total) : "—"}`;
}

function duration(ms: number) {
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`
    : `${minutes} min ${seconds % 60} s`;
}

function rival(ranking: Card7Session["targets"]) {
  const first = Object.values(ranking).sort((a, b) => b.count - a.count)[0];
  return first ? <><span title={first.name}>{first.name}</span> ×{first.count}</> : "—";
}

export default function Card7Recap({ stats: s, onHome }: { stats: Card7Session; onHome: () => void }) {
  return <main className="c7-recap" aria-labelledby="session-title">
    <header>
      <img src={logo} alt="Card7" />
      <div><h1 id="session-title">Bilan de session</h1><small>Depuis ta connexion</small></div>
      <button type="button" onClick={onHome} aria-label="Retour à l’accueil" title="Retour à l’accueil"><House size={21} /></button>
    </header>
    <section>
      <h2><ChartColumn />Résultats <span>Temps de jeu · {duration(s.elapsed)}</span></h2>
      <div>Parties gagnées<b>{ratio(s.wins, s.games)}</b></div>
      <div>Manches gagnées<b>{ratio(s.roundWins, s.rounds)}</b></div>
      <dl>
        <div><dt>Points cumulés</dt><dd>{format.format(s.points)}</dd></div>
        <div><dt>Pts / manche</dt><dd>{s.rounds ? format.format(s.points / s.rounds) : "—"}</dd></div>
        <div><dt>Meilleure manche</dt><dd>{s.rounds ? s.best : "—"}</dd></div>
      </dl>
    </section>
    <section>
      <h2><Copy />Prise de risque et stratégie</h2>
      <div><span>7 d’or<b>{s.sevens}</b></span><span>Suites réalisées<b>{s.straights}</b></span></div>
      <div>Arrêts volontaires<b>{s.stops}</b></div>
      <div>Éliminations par doublon<b>{s.out}</b></div>
      <div>Points perdus sur doublon<b>{format.format(s.lost)} pts</b></div>
      <div>Séries ×4 surmontées<b>{s.survived}</b></div>
    </section>
    <section>
      <h2><MoveHorizontal />Interactions et rivalités</h2>
      <div>Cartes malus distribuées / reçues<b>{s.sent} / {s.received}</b></div>
      <div>Ta cible principale<b>{rival(s.targets)}</b></div>
      <div>Ton principal attaquant<b>{rival(s.attackers)}</b></div>
    </section>
    <section>
      <h2><Trophy />Records de la session</h2>
      <div>Victoires consécutives<b>{s.bestRun} partie{s.bestRun > 1 ? "s" : ""}</b></div>
      <div>Manches sans élimination<b>{s.bestSafe} de suite</b></div>
      <div>Plus grosse perte sur doublon<b>{s.worstLoss} pts</b></div>
    </section>
  </main>;
}
