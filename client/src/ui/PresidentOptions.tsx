import { ArrowLeft, Crown } from "lucide-react";
import { botDifficultyLabel, DEFAULT_BOT_DIFFICULTY } from "../../../shared/botDifficulty";
import type { Hub } from "../../../shared/hubTypes";
import { presidentLabels } from "../../../shared/president";
import { socket } from "../network/socket";

export function PresidentOptions({ hub, disabled, hidden }: { hub: Hub; disabled: boolean; hidden?: boolean }) {
  const values = hub.presidentOptions;
  if (!values) return null;
  return <div className="variant-grid pr-options" role="group" aria-label="Variantes" hidden={hidden}>
    {(Object.keys(presidentLabels) as (keyof typeof presidentLabels)[]).map(key =>
      <button key={key} type="button" disabled={disabled} aria-pressed={values[key]}
        onClick={() => socket.emit("hub:update-settings", { presidentOptions: { ...values, [key]: !values[key] } })}>
        {presidentLabels[key]}</button>)}
    {hub.gameStarted && <button type="button" disabled={disabled} onClick={() => socket.emit("hub:round-option", { hubId: hub.id,
      gameNumber: hub.gameNumber, roundNumber: hub.resultsRound, option: "botDifficulty" })}>
      {botDifficultyLabel(hub.nextOptions?.botDifficulty ?? hub.botDifficulty ?? DEFAULT_BOT_DIFFICULTY)}
    </button>}
  </div>;
}

export function PresidentRules({ titleId, onBack }: { titleId: string; onBack: () => void }) {
  return <main className="rules-page">
    <header className="rules-header">
      <button className="back-button" onClick={onBack} autoFocus><ArrowLeft size={18}/> Retour</button>
      <h1 id={titleId}><Crown size={24}/> Règles du Président</h1>
    </header>
    <nav className="rules-content">
      <section><h2>Deviens Président</h2>
        <p>Vide ta main en premier. À 2 à 6 joueurs, chacun reçoit le même nombre de cartes. Le surplus reste caché. Le joueur à gauche du donneur commence, puis le dernier de la manche précédente ouvre les manches suivantes.</p></section>
      <section><h2>Les séries</h2>
        <p>Ouvre avec une ou plusieurs cartes identiques. Réponds avec autant de cartes, de valeur égale ou supérieure. L’ordre va du 3 à l’as, puis au 2. Le 2 ferme la série.</p>
        <p>À égalité, le prochain joueur actif saute son tour. Il a 5 secondes pour contrer avec la même combinaison et faire sauter le suivant. Laisser passer ce saut ne l’élimine pas.</p>
        <p>Passer te retire de la série. Seul en lice, tu peux encore jouer. La dernière personne à avoir posé ouvre la série suivante. Si elle a fini, la suivante ouvre.</p>
        <p>Une ouverture est obligatoire. À la fin du temps, ton groupe le plus faible est joué en ouverture, sinon tu passes. Le délai diminue après des absences répétées.</p></section>
      <section><h2>Révolution et jokers</h2>
        <p>Exactement quatre cartes de même valeur, ou huit avec deux jeux, inversent immédiatement l’ordre. Le 3 devient la carte de clôture. Un autre carré ou groupe de huit rétablit l’ordre, tout comme une nouvelle manche.</p>
        <p>Les deux jokers optionnels par jeu imitent toute valeur sauf celle qui ferme la série. Ils comptent pour les révolutions.</p></section>
      <section><h2>Résultats et échanges</h2>
        <p>Finir avec la valeur de clôture te relègue en dernière position. En cas de pénalités multiples, la dernière prend la dernière place. Chaque joueur derrière toi rapporte un point. Le Président gagne un point de plus.</p>
        <p>Le dernier donne ses deux meilleures cartes au Président et reçoit deux cartes de son choix. Les deux vice échangent une carte selon la même règle. À deux ou trois, seuls les extrêmes échangent une carte. Les choix sont simultanés et secrets.</p></section>
    </nav>
  </main>;
}
