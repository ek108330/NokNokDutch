import RatingBadge from "./RatingBadge";
import type { PlayGameSound } from "./useGameAudio";
import { Card7Motion } from "./Card7Motion";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, FlagTriangleRight, Heart, Shield } from "lucide-react";
import type { Hub } from "../../../shared/hubTypes";
import { type Card, deck, score } from "../../../shared/card7/deck";
import type { Card7View, Choice } from "../../../shared/card7/view";
import { serverNow } from "../network/serverClock";
import PlayerAvatar from "./PlayerAvatar";

function Face({ card }: { card?: Card }) {
  if (!card) return <span className="c7-card" data-kind="back"><b>7</b></span>;
  const label = card.kind === "number" ? String(card.value) : card.kind === "minus" ? "−" + card.value :
    { half: "÷2", chance: "Seconde chance", last: "Dernière", four: "×4" }[card.kind];
  return <span className="c7-card" role="img" data-card={card.id} aria-label={label} data-kind={card.kind}>
    {card.kind === "chance" ? <><Shield /><Heart className="c7-heart" fill="currentColor" /></> :
      card.kind === "last" ? <FlagTriangleRight /> : label}
  </span>;
}

const positions = [[], [], [0, 3], [0, 2, 4], [0, 1, 3, 5], [0, 1, 2, 4, 5], [0, 1, 2, 3, 4, 5]];

function Timer({ deadline, online }: { deadline: number; online: boolean }) {
  const [now, tick] = useState(() => online ? serverNow() : Date.now());
  useEffect(() => {
    const timer = setInterval(() => tick(online ? serverNow() : Date.now()), 250);
    return () => clearInterval(timer);
  }, [online]);
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  return <strong className="c7-clock">{seconds} s</strong>;
}

function NextRound({ at, host, next }: { at?: number; host: boolean; next: () => void }) {
  const [now, tick] = useState(serverNow);
  const wait = host ? 0 : Math.max(0, Math.ceil(((at ?? Infinity) - now) / 1000));
  useEffect(() => {
    if (!wait) return;
    const timer = setTimeout(() => tick(serverNow()), 500);
    return () => clearTimeout(timer);
  }, [wait, now]);
  return <button disabled={!!wait} onClick={next}>Manche suivante{wait ? " · " + wait + " s" : ""}</button>;
}

function explanation(card: Card) {
  switch (card.kind) {
    case "four": return "Quatre à la suite · La cible pioche 4 fois";
    case "last": return "Dernière · La cible pioche puis s’arrête";
    case "half": return "Division · Somme de la cible divisée par 2";
    case "minus": return "Malus · La cible perd " + card.value + " points";
    case "chance": return "Seconde chance · Annule un doublon";
  }
}

export function Card7Table({ playSound, hub, view, playerId, settings, send, online = true, quit }: {
  playSound: PlayGameSound; hub: Hub; view: Card7View; playerId?: string; settings: ReactNode;
  send: (choice: Choice) => void; online?: boolean; quit: () => void;
}) {
  const { players, decision, options, phase } = view;
  const sequence = hub.gameNumber + "-" + view.version;
  const [presented, setPresented] = useState("");
  const ending = phase !== "playing" && view.motion?.moves.length && presented !== sequence;
  const celebration = view.motion?.moves.some(move => move.kind === "seven");
  const at = view.motion?.at;
  useEffect(() => {
    if (!ending || !at) return;
    const age = (online ? serverNow() : Date.now()) - at;
    const timer = setTimeout(() => setPresented(sequence), age > 4000 ? 0 : celebration ? 2050 : 1400);
    return () => clearTimeout(timer);
  }, [at, celebration, ending, online, sequence]);
  const actor = decision && players[decision.seat];
  const mine = !!actor && actor.id === playerId && !hub.hostPause;
  const indexOfSelf = players.findIndex(player => player.id === playerId);
  const self = Math.max(0, indexOfSelf);
  const member = (id: string) => hub.players.find(player => player.id === id);
  const name = (id: string) => member(id)?.pseudo ?? "Parti";
  const host = playerId === hub.hostId;
  const pending = decision?.targetCard;
  const sounded = useRef("");
  const [expired, expire] = useState("");
  useEffect(() => {
    if (!at) return;
    const age = (online ? serverNow() : Date.now()) - at;
    if (sounded.current !== sequence && age < 2000 &&
        view.motion?.moves.some(m => ["draw","reveal","deal"].includes(m.kind))) {
      sounded.current = sequence;
      playSound("deal");
    }
    const timer = setTimeout(() => expire(sequence), Math.max(0, 1700 - age));
    return () => clearTimeout(timer);
  }, [at, online, sequence, playSound, view.motion]);
  const recent = expired !== sequence && view.motion?.moves.find(m => m.card.kind !== "number" &&
    ["draw","reveal","assign","save"].includes(m.kind));
  const effect = pending ?? view.effects.at(-1)?.card ?? (recent && recent.card);
  const status = indexOfSelf < 0 ? "Tu joues à la prochaine manche" : hub.hostPause ? "Reconnexion…" : pending ? mine ? "Choisis une cible" : name(actor!.id) + " choisit" :
    actor ? name(actor.id) + " joue" : "";
  return <main className="c7-screen">
    <section className="c7-table" aria-label="Table Card7">
      <div className="c7-gear">{settings}</div>
      {phase === "playing" || ending ? <>
        {players.map((player, index) => {
          const info = member(player.id);
          const position = positions[players.length][(index - self + players.length) % players.length];
          const target = mine && options.includes(player.id);
          const eliminated = player.status === "out" || player.status === "left";
          return <button key={player.id} type="button" className="c7-seat" data-player={player.id} data-seat={position}
            data-state={player.status} data-active={actor === player || undefined}
            aria-label={target ? "Cibler " + name(player.id) : undefined}
            disabled={!target} onClick={() => send({ targetId: player.id })}>
            {info?.rating !== undefined && <RatingBadge className="c7-rn" rating={info.rating} ratingAt={info.ratingAt} showLabel />}
            {view.effects.filter(e => e.player === player.id).map(e =>
              <span className="c7-effect-card" key={e.card.id}><Face card={e.card} /></span>)}
            {pending && actor === player && <span className="c7-effect-card"><Face card={pending} /></span>}
            <PlayerAvatar id={info?.accountId ?? player.id} name={name(player.id)} accountId={info?.accountId}
              initials={info?.initials} style={info?.avatarStyle} isBot={info?.isBot} botIndex={info?.botIndex} mini />
            <span className="c7-name"><b>{name(player.id)}</b> · <strong>{player.total} pts</strong></span>
            <span className="c7-hand" data-count={Math.min(7, player.cards.length)} data-full={player.cards.length > 7 || undefined}>
              {player.cards.map(card => <Face key={card.id} card={card} />)}
            </span>
            <span className="c7-points">{eliminated ? player.status === "left" ? "Parti" : "Éliminé" :
              (player.status === "stopped" ? "✓ Stop · " : "") + "+" + score(player.cards).points + " pts"}</span>
          </button>;
        })}
        <div className="c7-piles">
          {view.forced > 0 && <small className="c7-forced">Pioches forcées · {view.forced}</small>}
          <div>Pioche<Face /><b>{view.count}</b></div>
          <div>Défausse{view.discard ?
            <Face card={view.discard} /> : <span className="c7-card c7-empty" />}</div>
        </div>
        {effect && <aside className="c7-effect" role="status">{explanation(effect)}</aside>}
        {view.motion && <Card7Motion sequence={sequence} {...view.motion} online={online} name={name}
          face={card => <Face card={card} />} />}
        <div className="c7-actions">
          {mine && !pending ? <button className="c7-stop" disabled={actor.drawn === false} onClick={() => send("stop")}>Stop</button> : <span role="status">{status}</span>}
          {decision && !hub.hostPause && <Timer deadline={decision.deadline} online={online} />}
          {mine && !pending && <button className="c7-draw" onClick={() => send("draw")}>Piocher</button>}
        </div>
      </> : <div className="c7-results">
        <h1>{phase === "results" ? "Manche " + view.round : phase === "finished" ? "Partie terminée" : "Partie interrompue"}</h1>
        {phase !== "abandoned" && <>
          <p>{(view.winners.length ? view.winners : view.roundWinners).map(name).join(" · ") || "Aucun vainqueur"}</p>
          <table><thead><tr><th>Joueur</th><th>Manche</th><th>Total</th>{online && hub.tracked && !hub.isUnranked && <th>Δ RN</th>}</tr></thead>
            <tbody>{view.results?.slice().sort((a,b) => b.total - a.total).map(row =>
              <tr key={row.id}><td>{name(row.id)}</td><td>+{row.points}{row.bonus && <small> (+15)</small>}</td><td>{row.total}</td>
                {online && hub.tracked && !hub.isUnranked && <td>{(member(row.id)?.ratingAt ?? 0) > serverNow() ? <RatingBadge ratingAt={member(row.id)?.ratingAt} rating={member(row.id)?.rating ?? 50}/> : view.saving ? "…" : hub.roundRating?.deltas[row.id]?.toFixed(2) ?? "—"}</td>}</tr>)}</tbody>
          </table>
        </>}
        <footer>
          <button className="c7-stop" onClick={quit}>Quitter</button>
          {view.saving ? <p role="status">Enregistrement…</p> : phase === "results" &&
            <NextRound at={view.nextAt} host={host} next={() => send("next")} />}
          {phase === "finished" && !view.saving && (hub.players.length < 2 ? <p>Il faut deux joueurs pour rejouer.</p> :
            host ? <button disabled={hub.players.some(p => p.waitingForBot || (!p.connected && !p.isBot))}
              onClick={() => send("replay")}>Rejouer</button> : <p>L’hôte peut relancer la partie.</p>)}
        </footer>
      </div>}
    </section>
  </main>;
}

const faces = [...new Map(deck().map(card => [card.kind + ("value" in card ? card.value : ""), card])).values()];

export function Card7Rules({ titleId, onBack }: { titleId: string; onBack: () => void }) {
  const [values, setValues] = useState<Card[]>([]);
  const result = score(values);
  return <main className="rules-page c7-rules">
    <header className="rules-header"><button className="back-button" onClick={onBack}><ArrowLeft /> Retour</button>
      <h1 id={titleId}>Card7</h1></header>
    <div className="rules-content"><section>
      <h2>Piocher ou Stop ?</h2>
      <p>Pioche une carte ou sécurise tes points. Un doublon élimine et vaut zéro. Sept numéros distincts terminent la manche et donnent 15 points de bonus. Les autres joueurs en lice gardent leurs points.</p>
      <p>Quand le temps expire, tu t’arrêtes ou ta cible est choisie au hasard. Le meilleur cumul gagne à la fin de la manche où le seuil est atteint. Les égalités sont partagées.</p>
      <h2>Simuler une manche</h2>
      <p>Choisis jusqu’à sept numéros et les malus reçus. On divise avant de soustraire, avec arrondi inférieur et minimum zéro.</p>
      <div className="c7-samples">{faces.slice(0,19).map(card => {
        const selected = values.includes(card);
        return <button key={card.id} aria-pressed={selected} disabled={!selected && card.kind === "number" && !!result.bonus}
          onClick={() => setValues(selected ? values.filter(item => item !== card) : [...values, card])}><Face card={card} /></button>;
      })}</div>
      <p aria-live="polite">Somme {result.sum} · Après division {result.subtotal} · Malus −{result.penalty} · Bonus +{result.bonus} · <b>{result.points} pts</b></p>
      <h2>Cartes spéciales</h2>
      {faces.slice(19).map((card,index) => <p className="c7-special" key={card.id}><Face card={card} />{[
        "Dernière — la cible pioche une carte puis s’arrête si elle survit.",
        "Quatre à la suite — la cible pioche quatre fois, sauf élimination ou fin de manche.",
        "Seconde chance — défausse les deux numéros identiques et cette protection. Toute protection supplémentaire passe à un adversaire sans protection.",
      ][index]}</p>)}
      <p>Attribue les malus et les pioches forcées aux adversaires encore en lice. Sans cible, défausse la carte. Chaque effet se résout avant de reprendre une série.</p>
    </section></div>
  </main>;
}
