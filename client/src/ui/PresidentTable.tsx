import { useContext, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Crown, RotateCw, Timer, Trophy } from "lucide-react";
import type { Hub } from "../../../shared/hubTypes";
import { closer, joker, legal, moves, rank, ranks, titles, type Play, type PresidentAction,
  type PresidentView, type PrivateHand } from "../../../shared/president";
import { emojis } from "../../../shared/hubSocial.json";
import { useTableEmojis } from "../network/useTableEmojis";
import { usePresidentMotion } from "./usePresidentMotion";
import type { PlayGameSound } from "./useGameAudio";
import { PresidentUnlock } from "./PresidentProgress";
import { socket } from "../network/socket";
import { serverNow } from "../network/serverClock";
import { TablePause, TableToolbar } from "./TableToolbar";
import { TableActions } from "./useResultActions";
import { ManageTableButton } from "./HubManagement";
import { PresidentOptions } from "./PresidentOptions";
import { ResultsList } from "./PresidentRoles";
import PlayerAvatar from "./PlayerAvatar";
import LobbyChat from "./LobbyChat";

type Props = {
  playSound: PlayGameSound; hub: Hub; view: PresidentView; playerId: string; connected: boolean; settings: ReactNode;
  onTogglePause?: () => void; quit: () => void;
};
type Send = (action: PresidentAction) => void;

function Face({ card, value }: { card: number; value?: number }) {
  return <span className="pr-face" data-card={card} data-red={card % 4 < 2} data-wild={joker(card)}>
    <b data-ten={rank(card) === 7}>{ranks[value ?? rank(card)] ?? "★"}</b>
    <Crown size={15} strokeWidth={1.4}/>{joker(card) && <small>Joker</small>}
  </span>;
}

function Pile({ play }: { play: Play }) {
  return <div className="pr-pile" aria-label={play.cards.length + " × " + ranks[play.value]}>
    {play.cards.map(c => <Face key={c} card={c} value={play.value}/>)}
  </div>;
}

function Backs({ count }: { count: number }) {
  const size = Math.min(6, count);
  return <div className="pr-backs" aria-label={count + " cartes"}>
    {Array.from({ length: size }, (_, i) =>
      <span key={i} style={{ rotate: (i - (size - 1)/2) * 5 + "deg" }}><Crown size={12}/></span>)}
  </div>;
}

function Hand({ cards, picked, received, select, disabled }: {
  cards: number[]; picked: number[]; received?: number[]; select: (c: number) => void; disabled: boolean;
}) {
  const rows = Math.max(1, Math.ceil(cards.length / 15));
  const size = Math.ceil(cards.length / rows);
  return <div className="pr-hand" data-rows={rows}>
    {Array.from({ length: rows }, (_, r) => {
      const row = cards.slice(r * size, (r+1) * size);
      return <div className="pr-fan" key={r} style={{ "--size": row.length } as CSSProperties}>
        {row.map((c,i) => {
          const offset = (i - (row.length-1)/2) / Math.max(4, row.length/2);
          const multiple = cards.some(other => other !== c && rank(other) === rank(c));
          return <button key={c} type="button" aria-label={joker(c) ? "Joker" : ranks[rank(c)]}
            disabled={disabled} data-new={received?.includes(c)} data-raised={multiple} aria-pressed={picked.includes(c)}
            style={{ rotate: offset * 6 + "deg", top: offset * offset * 7 + "px" }}
            onClick={() => select(c)}><Face card={c}/></button>;
        })}
      </div>;
    })}
  </div>;
}

function Results({ hub, view, playerId, connected, settings, quit, send }: Props & { send: Send }) {
  const { management } = useContext(TableActions);
  const overall = [...view.results].sort((a,b) => b.total - a.total || b.wins - a.wins);
  const [history, setHistory] = useState(false);
  return <main className="pr-results">
    <article>
      <header><h1><Trophy size={21}/> {hub.gameFinished ? "Fin de partie" : "Fin de manche"}</h1>
        {management && <ManageTableButton lobby management={management}/>}{settings}</header>
      <div className="pr-scroll">
        {!view.saving && !view.saveError && <PresidentUnlock round={view.round} me={playerId}/>}
        <div className="pr-chat"><LobbyChat hubId={hub.id} connected={connected} playerId={playerId} players={hub.players}/></div>
        <h2>Résultat de la manche</h2>
        <ResultsList rows={view.results} me={playerId}/>
        <small>{view.results[0].name} gagne {view.results.length - 1} pt + 1 pt bonus.</small>
        {view.results.filter(r => r.penalty).map(r => <small key={r.id}>{r.name} a terminé avec la carte de clôture.</small>)}
        <h2>Classement général</h2>
        <table><thead><tr><th>Rang</th><th>Joueur</th><th>Victoires</th><th>Manche</th><th>Total</th></tr></thead>
          <tbody>{overall.map((r,i) => <tr key={r.id} data-me={r.id === playerId}>
            <td>{i+1}</td><td>{r.name}</td><td>{r.wins}</td><td>+{r.score}</td><td><strong>{r.total}</strong></td>
          </tr>)}</tbody></table>
        {!hub.gameFinished && hub.hostId === playerId && <button className="pr-link" disabled={view.saving || view.saveError} onClick={() => send({type:"finish"})}>Terminer la partie</button>}
        {view.history.length > 1 && <button className="pr-link" onClick={() => setHistory(!history)}>
          {history ? "Masquer l’historique" : "Manches précédentes"}</button>}
        {history && view.history.slice(1).map((rows,index) => <details key={index}><summary>Manche {view.round-index-1}</summary>
          <ResultsList rows={rows} me={playerId}/></details>)}
        {view.saveError && <p role="alert">Enregistrement impossible. <button onClick={() => send({type:"retry"})}>Réessayer</button></p>}
      </div>
      {!hub.gameFinished && <PresidentOptions hub={hub} disabled={!connected || hub.hostId !== playerId}/>}
      <footer><button onClick={quit}>Quitter</button>
        {!hub.gameFinished && hub.hostId === playerId && <button disabled={!connected || view.saving || view.saveError || hub.players.length < 2}
          onClick={() => send({type:"next"})}>Manche suivante</button>}</footer>
    </article>
  </main>;
}

export function PresidentTable(props: Props) {
  const { hub, view, playerId, settings, connected, onTogglePause, playSound } = props;
  const [secret, setSecret] = useState<PrivateHand>();
  const [{ now, elapsed }, setTime] = useState(() => ({ now:serverNow(), elapsed:performance.now() }));
  const [guide, setGuide] = useState(false);
  const [selection, setSelection] = useState<{ version: number; cards: number[]; as?: number }>();
  useEffect(() => {
    const receive = (next: PrivateHand) => { if (next.hubId === hub.id) setSecret(next); };
    socket.on("president:hand", receive);
    if (connected) socket.emit("president:sync");
    const timer = window.setInterval(() => setTime({ now:serverNow(), elapsed:performance.now() }), 200);
    return () => { socket.off("president:hand", receive); window.clearInterval(timer); };
  }, [hub.id, connected]);
  const send: Send = choice => {
    if (connected) socket.emit("president:play", { hubId: hub.id, gameNumber: hub.gameNumber, version: view.version, choice });
  };
  const reactions = useTableEmojis({ playerId, hostId:hub.hostId, roundNumber:view.round, clockVersion:hub.clockVersion,
    members:hub.players, now:elapsed, enabled:connected && view.phase === "play", send:() => false,
    onShow:() => playSound("emoji") });
  const emoji = reactions.visible.get(playerId);
  const ready = secret?.version === view.version;
  const { layer, showResults } = usePresidentMotion(view, playerId, ready, connected, playSound);
  if (showResults) return <Results {...props} send={send}/>;
  const self = view.players.find(p => p.id === playerId)!;
  const seat = view.players.indexOf(self);
  const others = [...view.players.slice(seat+1), ...view.players.slice(0,seat)];
  const name = (id?: string) => hub.players.find(p => p.id === id)?.pseudo ?? "";
  const mine = view.turn === playerId;
  const hand = secret?.cards ?? [];
  const paused = !!hub.hostPause || !!hub.manualPause || !connected;
  const transfer = view.transfers.find(t => t.from === playerId);
  const exchange = view.phase === "exchange" || view.phase === "transfer";
  const giving = view.phase === "exchange" && transfer && !transfer.ready;
  const last = view.pile.at(-1);
  const available = mine ? moves(hand, last, view.reversed, view.skipped) : [];
  const selected = selection?.version === view.version ? selection : undefined;
  const picked = secret?.given ?? selected?.cards ?? [];
  const natural = picked.find(c => !joker(c));
  const value = natural != null ? rank(natural) : selected?.as ?? (view.skipped ? last?.value : undefined);
  const valid = value != null && legal({ cards:picked, value }, last, view.reversed, view.skipped);
  const remaining = Math.max(0, Math.ceil((view.deadline - now)/1000));
  const select = (card: number) => {
    let cards = picked.filter(c => c !== card);
    if (picked.length === cards.length) {
      playSound("select");
      if (giving) cards = [...cards, card].slice(-transfer.count);
      else if (!cards.length && last && !joker(card)) {
        const group = hand.filter(c => c !== card && rank(c) === rank(card));
        cards = [card, ...group, ...hand.filter(joker)].slice(0, last.cards.length);
      } else {
        if ((!joker(card) && natural != null && rank(natural) !== rank(card)) ||
            (last && cards.length >= last.cards.length)) cards = [];
        cards.push(card);
      }
    }
    setSelection({ version:view.version, cards });
  };
  const hint = !connected ? "Reconnexion…" : view.phase === "results" ? "Fin de manche" : exchange ?
    view.phase === "transfer" ? "Échange des cartes" : giving ? "Choisis " + transfer.count + " carte" + (transfer.count > 1 ? "s" : "") + " pour " + name(transfer.to)
      : transfer ? "Tes cartes pour " + name(transfer.to) : "Échanges en cours"
    : !mine ? self.passed ? "Tu as passé" : "Au tour de " + name(view.turn)
    : view.skipped ? available.length ? "Tour sauté · Contre avec la même valeur" : "Tour sauté · Tu restes en jeu"
      : !last ? "À toi d’ouvrir" : !available.length ? "Aucune combinaison possible. Passage automatique…" : "À toi de jouer";
  const positions = [[0],[1,2],[3,0,4],[3,1,2,4],[3,1,0,2,4]][others.length-1];
  return <main className="game-screen pr-game">
    <section className="pr-table" data-rows={Math.ceil(hand.length / 15)}>
      <div className="pr-field">
        {others.map((p,i) => {
          const member = hub.players.find(m => m.id === p.id);
          const target = view.transfers.find(t => t.to === p.id);
          return <div key={p.id} className="pr-seat" data-position={positions[i]} data-passed={p.passed} data-active={view.turn === p.id}>
            <strong><PlayerAvatar mini id={p.id} name={name(p.id)} accountId={member?.accountId} isBot={member?.isBot} botIndex={member?.botIndex} style={member?.avatarStyle}/><span title={name(p.id)}>{name(p.id)}</span></strong>
            <small>{p.role != null && titles[p.role]}</small>
            <Backs count={p.count}/>
            <small>{!p.count ? "Terminé" : p.count > 5 ? p.count + " cartes" : ""}</small>
            {p.passed && <em>Passé</em>}
            {view.phase === "transfer" && target && <div className="pr-fly"><Backs count={target.count}/></div>}
          </div>;
        })}
        <div className="pr-center">
          {exchange ? <><Crown size={28}/><b>Échanges</b>
            {view.transfers.filter(t => (view.players.find(p => p.id === t.from)?.role ?? 2) < 2).map(t => <small key={t.from}>{name(t.from)} ⇄ {name(t.to)} · {t.count}</small>)}</> :
            last ? <>{view.pile.map(play => <Pile play={play} key={play.cards[0]}/>)}
              <b>{last.cards.length} × {ranks[last.value]}</b></> : <>
              {view.closed ? <div className="pr-closed"><Pile play={view.closed}/><small>{name(view.closed.id)} remporte la série</small></div>
                : <Backs count={4}/>}
              <b>Nouvelle série</b></>}
        </div>
        {view.reversed && <span className="pr-revolution"><RotateCw size={13}/> Révolution · 2 → 3</span>}
        {guide && <button id="pr-guide" className="pr-guide" onClick={() => setGuide(false)}>
          Pose autant de cartes, de valeur égale ou supérieure. Une égalité fait sauter le suivant.
          Le {ranks[closer(view.reversed)]} clôture la série. Ne termine pas avec cette carte.
          Pour inverser l’ordre, pose exactement {hub.presidentOptions?.doubleDeck ? 8 : 4} cartes identiques. Fermer</button>}
      </div>
      <div className="pr-control">
        <div className="pr-hint" role="status">{hint}</div>
        {!exchange && <button disabled={!mine || !last || paused || !ready} onClick={() => send({type:"pass"})}>
          {mine && view.skipped ? "Laisser" : "Passer"}</button>}
        <div className="pr-self">
          {emoji && <div className="pr-reaction">{emojis[emoji.emoji].symbol}</div>}
          {view.phase === "transfer" && transfer && <div className="pr-flight-in"><Backs count={transfer.count}/></div>}
          <strong>{name(playerId)}</strong>
          {self.role != null && <small>{titles[self.role]}</small>}
          <span><Timer size={14}/>{remaining} s</span>
        </div>
        {giving ? <button className="pr-gold" disabled={!ready || paused || picked.length !== transfer.count}
          onClick={() => send({type:"give", cards:picked})}>Donner {picked.length}/{transfer.count}</button> :
          !exchange && <button className="pr-gold" disabled={!mine || !ready || paused || !(valid || (view.skipped && available.length))}
            onClick={() => {
              const move = valid ? { cards:picked, value } : available[0];
              if (move) send({type:"play", ...move});
            }}>{view.skipped && mine ? "Contrer" : "Jouer"}{valid && <small>{picked.length} × {ranks[value]}</small>}</button>}
        {mine && picked.length > 0 && natural == null && !view.skipped &&
          <select aria-label="Valeur du joker" value={selected?.as ?? ""} onChange={event => setSelection({
            version:view.version, cards:picked, as:Number(event.target.value) })}>
            <option value="" disabled>Valeur du joker</option>
            {ranks.map((label,i) => legal({cards:picked, value:i},last,view.reversed,false) && <option key={i} value={i}>{label}</option>)}
          </select>}
      </div>
      <Hand cards={hand} disabled={paused || !ready || !(mine || giving)} picked={picked} received={secret?.received} select={select}/>
      <div className="pr-flights" ref={layer} aria-hidden="true"/>
    </section>
    {(hub.hostPause || hub.manualPause) && <TablePause settings={settings} pauseRemaining={
      hub.manualPause?.resumeAt ? Math.max(0, hub.manualPause.resumeAt - now) : null}
      chat={<LobbyChat hubId={hub.id} playerId={playerId} players={hub.players} connected={connected}/>}/>}
    <TableToolbar left={<div className="active-variants"><span>30 s</span>
      {hub.presidentOptions?.jokers && <span>Jokers</span>}{hub.presidentOptions?.doubleDeck && <span>2 jeux</span>}
      {hub.presidentOptions?.exchanges && <span>Échanges</span>}</div>}
      settings={settings} emojisEnabled={!paused && !exchange} chooseEmoji={reactions.choose} guideVisible={guide} cardGuideId="pr-guide" toggleCardGuide={() => setGuide(!guide)}
      paused={paused} manualPause={!!hub.manualPause || !!hub.hostPause} modern resuming={hub.manualPause?.resumeAt !== undefined}
      onTogglePause={hub.hostPause ? undefined : onTogglePause}/>
  </main>;
}
