import { TableToolbar, TablePause } from "./TableToolbar";
import { pauseControlMs } from "../../../shared/roundTiming.json";
import RoundResults from "./RoundResults";
import LobbyChat from "./LobbyChat";
import { HubInvitePanel, type FriendDirectory } from "./FriendsPanel";
import type { useHubPeers } from "../network/useHubPeers";
import { useTableEmojis } from "../network/useTableEmojis";
import { emojis } from "../../../shared/hubSocial.json";
import { panelMs, sevenMs, showsPanel } from "../../../shared/card7/engine";
import { durations, goals } from "../../../shared/card7/view";
import { card7Round } from "../../../shared/card7/session";
import type { PlayGameSound } from "./useGameAudio";
import { Card7Motion } from "./Card7Motion";
import { useCard7Motion, useSwapPreview } from "./useCard7Motion";
import { useTapAction } from "./useTapAction";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowLeftRight, Crown, Eraser, FlagTriangleRight, Heart, Shield } from "lucide-react";
import type { Hub, HubOption } from "../../../shared/hubTypes";
import { type Card, deck, deckSize, score } from "../../../shared/card7/deck";
import type { Card7View, Choice } from "../../../shared/card7/view";
import { serverNow } from "../network/serverClock";
import PlayerAvatar from "./PlayerAvatar";
import LeaderCrown from "./LeaderCrown";
import { useTableMatch } from "./useTableSession";

function Face({ card, elimination }: { card?: Card; elimination?: boolean }) {
  if (!card) return <span className="c7-card" data-kind="back"><b>7</b></span>;
  const label = card.kind === "number" ? String(card.value) : card.kind === "minus" ? "−" + card.value :
    { half: "÷2", chance: "Seconde chance", last: "Dernière", four: "×4", erase: "Effacement", swap: "Swap" }[card.kind];
  return <span className="c7-card" role="img" data-card={card.id} data-elimination={elimination}
    aria-label={elimination ? "Carte éliminatoire · " + label : label} data-kind={card.kind}>
    {card.kind === "chance" ? <><Shield /><Heart className="c7-heart" fill="currentColor" /></> :
      card.kind === "swap" ? <ArrowLeftRight /> : card.kind === "last" ? <FlagTriangleRight /> : card.kind === "erase" ? <Eraser /> : label}
  </span>;
}

type SwapSelection = {
  opponent?: string;
  selected: (id: number) => boolean;
  choose?: (id: number) => void;
};

function SwapNumber({ card, selection }: { card: Extract<Card, { kind: "number" }>; selection: SwapSelection }) {
  const { choose, selected, opponent } = selection;
  const tap = useTapAction(choose && (() => choose(card.id)));
  const marked = selected(card.id);
  const attrs = { className: "c7-card", "data-kind": card.kind, "data-card": card.id,
    "data-exchange-selected": marked || undefined };
  if (!choose) return <span {...attrs} role="img" aria-label={String(card.value)}>{card.value}</span>;
  return <button type="button" {...attrs} {...tap} aria-pressed={marked}
    aria-label={opponent ? "Prendre " + card.value + " à " + opponent : "Donner " + card.value}>{card.value}</button>;
}

function HandCards({ player, selection }: { player: Card7View["players"][number]; selection?: SwapSelection }) {
  return <>
    {player.cards.map(card => selection && card.kind === "number"
      ? <SwapNumber key={card.id} card={card} selection={selection} /> : <Face key={card.id} card={card} />)}
    {player.eliminationCard && <Face card={player.eliminationCard} elimination />}
  </>;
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

function explanation(card: Card) {
  switch (card.kind) {
    case "swap": return "Swap · Échange deux numéros";
    case "erase": return "Effacement · Supprime un numéro en jeu";
    case "four": return "Quatre à la suite · La cible pioche 4 fois";
    case "last": return "Dernière · La cible pioche puis s’arrête";
    case "half": return "Division · Somme de la cible divisée par 2";
    case "minus": return "Malus · La cible perd " + card.value + " points";
    case "chance": return "Seconde chance · Annule un doublon";
  }
}

export function Card7Table({ playSound, hub, view: current, playerId = "", settings, send, online = true, quit,
  connected = true, peers, onTogglePause, onToggleOption, friendDirectory }: {
  peers?: ReturnType<typeof useHubPeers>; connected?: boolean;
  onTogglePause?: () => void; onToggleOption: (option: HubOption) => void; friendDirectory?: FriendDirectory;
  playSound: PlayGameSound; hub: Hub; view: Card7View; playerId?: string; settings: ReactNode;
  send: (choice: Choice) => void; online?: boolean; quit: () => void;
}) {
  const { view, pair } = useSwapPreview(current);
  const { players, decision, options, phase } = view;
  const sequence = hub.gameNumber + "-" + view.version;
  const motion = useCard7Motion(sequence, view.motion);
  const ending = motion.batches.length > 0;
  const moves = motion.batches.flatMap(batch => batch.moves);
  const seven = moves.find(move => move.kind === "seven");
  const champion = seven && players.find(player => player.id === seven.player);
  const reward = champion && score(champion.cards, false, true, champion.hadChance || champion.stats.chances > 0);
  const straights = new Set(moves.filter(move => move.kind === "straight").map(move => move.player));
  const topScore = view.round > 1 ? Math.max(...players.filter(p => p.status !== "left").map(p => p.total)) : undefined;
  const at = view.motion?.at;
  const actor = decision && players[decision.seat];
  const paused = !!hub.hostPause || !!hub.manualPause || !connected;
  const mine = !!actor && actor.id === playerId && !paused && !pair;
  const indexOfSelf = players.findIndex(player => player.id === playerId);
  // The settings menu can be opened during a final animation, before RoundResults mounts.
  const personal = phase !== "abandoned" && view.results?.find(row => row.id === playerId && row.status !== "left");
  useTableMatch(playerId, hub.gameNumber, phase !== "abandoned" && indexOfSelf >= 0 && players[indexOfSelf].status !== "left",
    personal ? { number: view.round, points: personal.points, roundWon: view.roundWinners.includes(playerId),
      card7: card7Round(personal, view.results!, hub.players),
      finished: phase === "finished", won: view.winners.includes(playerId) } : undefined);
  const self = Math.max(0, indexOfSelf);
  const member = (id: string) => hub.players.find(player => player.id === id);
  const name = (id: string) => member(id)?.pseudo ?? "Parti";
  const host = playerId === hub.hostId;
  const pending = decision?.targetCard;
  const swapping = pending?.kind === "swap";
  const [selection, setSelection] = useState<{ sequence: string; give?: number }>();
  const give = selection?.sequence === sequence ? selection.give : view.swapSelection;
  function swapSelection(id: string): SwapSelection | undefined {
    const own = id === actor?.id;
    if (!swapping || (!own && !options.includes(id))) return;
    return {
      opponent: own ? undefined : name(id),
      selected: card => pair ? pair.some(m => m.card.id === card) : give === card,
      choose: !mine ? undefined : own ? card => {
        const next = give === card ? undefined : card;
        setSelection({ sequence, give: next });
        if (next !== undefined) playSound("select");
        if (online) send({ swapSelection: next ?? null });
      } : give === undefined ? undefined : take => send({ targetId: id, give, take }),
    };
  }
  const [picked, setPicked] = useState<{ sequence: string; id: string }>();
  const erasing = mine && pending?.kind === "erase";
  const eraseTarget = erasing && (decision.selfOnly ? actor :
    players.find(p => picked?.sequence === sequence && p.id === picked.id && options.includes(p.id)));
  const sounded = useRef("");
  useEffect(() => {
    if (!at) return;
    const age = (online ? serverNow() : Date.now()) - at;
    if (sounded.current === sequence || age >= panelMs || !view.motion) return;
    sounded.current = sequence;
    if (view.motion.moves.some(move => move.kind === "swap")) playSound("swap");
    for (const { kind, card } of view.motion.moves) {
      if (kind === "assign") playSound(card.kind === "minus" || card.kind === "half" ? "card7-malus" : "card7-action");
      else if (kind === "save" || kind === "erase") playSound("card7-action");
      else if (kind === "out") playSound("card7-out");
      else if (kind === "seven") playSound("card7-seven");
      else if (kind === "straight") playSound("card7-straight");
      else if (kind === "draw" || kind === "reveal" || kind === "deal") playSound("deal");
    }
  }, [at, online, sequence, playSound, view.motion]);
  const effects = new Set(moves.filter(showsPanel).map(move => {
    if (move.kind === "out" || move.kind === "seven" || move.kind === "straight") return;
    if (move.card.kind === "swap" && moves.some(m => m.kind === "swap")) return;
    if (move.kind === "save") return name(move.player) + " · Seconde chance utilisée";
    if (move.kind === "erase" && move.card.kind === "number") return name(move.player) + " · " + move.card.value + " effacé";
    if (move.card.kind === "erase" && moves.some(m => m.kind === "discard" && m.card.id === move.card.id)) {
      return moves.some(m => m.kind === "erase") ? undefined : "Effacement · Aucun numéro à effacer";
    }
    const queued = view.effects.some(effect => effect.deferred.some(card => card.id === move.card.id));
    return queued ? (move.card.kind === "erase" ? "Effacement" : move.card.kind === "four" ? "Quatre à la suite" : move.card.kind === "swap" ? "Swap" : "Dernière") + " · En attente" : explanation(move.card);
  }));
  effects.delete(undefined);
  if (swapping) {
    effects.clear();
    effects.add(pair ? "Swap · Échange en cours" : !mine ? "Swap · " + name(actor!.id) + " choisit" :
      give === undefined ? "Swap · Choisis un de tes numéros" : "Swap · Choisis un numéro adverse");
  }
  const status = indexOfSelf < 0 ? "Tu joues à la prochaine manche" : hub.hostPause ? "Reconnexion…" :
    erasing && !eraseTarget ? "Effacement · Choisis un joueur" :
    pending && pending.kind !== "swap" && mine && !eraseTarget ? "Choisis une cible" : "";
  const [now, tick] = useState(() => performance.now());
  useEffect(() => {
    const timer = setInterval(() => tick(performance.now()), 250);
    return () => clearInterval(timer);
  }, []);
  const guideId = useId();
  const [guideRound, setGuideRound] = useState<number>();
  const guide = guideRound === view.round;
  const enabled = online && !paused && phase === "playing";
  const { choose, receive, visible } = useTableEmojis({
    playerId, hostId: hub.hostId, roundNumber: view.round, clockVersion: hub.clockVersion,
    members: hub.players, enabled, now, send: peers?.send ?? (() => false), onShow: () => playSound("emoji"),
  });
  useEffect(() => peers?.subscribe((sender, data) => {
    if (data && typeof data === "object" && "type" in data) receive(sender, data);
  }), [peers, receive]);
  const chat = online && <LobbyChat hubId={hub.id} connected={connected} playerId={playerId} players={hub.players} />;
  const invitations = friendDirectory && indexOfSelf >= 0 &&
    <HubInvitePanel hubId={hub.id} directory={friendDirectory} members={hub.players} connected={connected} />;
  if (phase !== "playing" && !ending && !hub.manualPause && !hub.hostPause) {
    const remaining = Math.max(0, (view.nextAt ?? 0) - serverNow());
    const canEdit = host && !paused && !view.saving;
    const soloContinuation = online && phase === "results" && host && hub.players.length === 1;
    const canStart = !paused && !view.saving && !hub.seatingFriends && (hub.players.length >= 2 || soloContinuation) &&
      hub.players.every(p => !p.waitingForBot && (phase === "results" || p.connected || p.isBot));
    const showStart = phase === "results" && (host || (indexOfSelf >= 0 && !remaining));
    const rows = phase === "abandoned" ? [] : view.results ?? [];
    const result = {
      highestFirst: true, endThreshold: hub.endThreshold, departed: [],
      winnerIds: view.roundWinners, gameWinnerIds: view.winners,
      players: rows.map(row => ({
        id: row.id, pseudo: name(row.id), totalScore: row.total, roundScore: row.points, penaltyPoints: 0,
        isBot: member(row.id)?.isBot,
        previousRank: view.round > 1 ? 1 + rows.filter(r => r.total-r.points > row.total-row.points).length : undefined,
      })),
      renderHand(id: string) {
        const seat = players.find(p => p.id === id);
        return seat && <HandCards player={seat} />;
      },
    };
    return <RoundResults key={sequence} gameNumber={hub.gameNumber} optionRules={{ card7: true, rankingLocked: !hub.tracked }} gameUiVersion={2} playerId={playerId} result={result}
      members={new Map(hub.players.map(p => [p.id,p]))} settings={<>{invitations}{settings}</>} chat={chat}
      roundNumber={view.round} isHost={host}
      isUnranked={hub.isUnranked} remaining={remaining} waitingForNextRound={indexOfSelf < 0}
      ratingDeltas={!hub.isUnranked && hub.roundRating?.number === view.round ? Object.fromEntries(
        Object.entries(hub.roundRating.deltas).filter(([id]) => (member(id)?.ratingAt ?? 0) <= serverNow())) : undefined}
      waitingNotice={phase === "abandoned" ? <p>Partie interrompue</p> : view.saving && <p role="status">Enregistrement…</p>}
      variants={durations.map(key => ({ key, label: key + " s", active: hub.seconds === key }))}
      proposals={view.proposals} proposalPlayerName={name} canEditVariants={canEdit}
      toggleVariant={seconds => send({ seconds })} proposeVariant={online && !paused ? seconds => send({ seconds }) : undefined}
      options={{ ...hub, ...hub.nextOptions }} hostHasAccount={!!member(hub.hostId)?.accountId}
      onThresholdChange={value => {
        const goal = goals.find(g => g === value);
        if (goal) send({ goal });
      }}
      onToggleOption={canEdit ? onToggleOption : undefined} thresholds={goals}
      canStartNext={showStart && canStart} showStartNext={showStart} startNext={() => send("next")}
      onLeave={quit} soloContinuation={soloContinuation} gameFinished={phase === "finished"} canRestart={canEdit && canStart}
      onRestart={threshold => send({ replay: goals.find(goal => goal === threshold) ?? 200 })} />;
  }
  const resume = hub.manualPause?.resumeAt;
  return <main className="game-screen table-screen c7-screen" inert={!!champion}>
    <section className="c7-table" aria-label="Table Card7">
      <div className="c7-board">
        {players.map((player, index) => {
          const info = member(player.id);
          const emoji = visible.get(player.id);
          const position = positions[players.length][(index - self + players.length) % players.length];
          const target = mine && !eraseTarget && pending?.kind !== "swap" && options.includes(player.id);
          const activeEffects = view.effects.filter(e => e.player === player.id);
          const queued = activeEffects.flatMap(e => e.deferred);
          const count = queued.length + player.cards.length + Number(!!player.eliminationCard);
          const eliminated = player.status === "out" || player.status === "left";
          const Seat = swapping ? "div" : "button";
          return <Seat key={player.id} className="c7-seat" data-player={player.id} data-seat={position}
            data-state={player.status} data-active={actor === player || undefined}
            aria-label={target ? "Cibler " + name(player.id) : undefined}
            {...(!swapping && { type: "button" as const, disabled: !target,
              onClick: () => erasing ? setPicked({ sequence, id: player.id }) : send({ targetId: player.id }) })}>
            {enabled && emoji && <span className="table-emoji" role="status" key={emoji.until}
              aria-label={name(player.id) + " · " + emojis[emoji.emoji].label}>{emojis[emoji.emoji].symbol}</span>}
            {actor === player && decision && !paused && !eraseTarget && !pair &&
              <Timer key={decision.deadline} deadline={decision.deadline} online={online} />}
            <span className="c7-effect-cards">
              {activeEffects.filter(e => e.remaining > 0).map(e =>
                <span className="c7-effect-card" key={e.card.id}><Face card={e.card} />
                  <b className="c7-forced" aria-label={e.remaining === 1 ? "1 pioche restante" : e.remaining + " pioches restantes"}>{e.remaining}</b>
                </span>)}
              {pending && actor === player && <span className="c7-effect-card"><Face card={pending} /></span>}
            </span>
            <PlayerAvatar id={info?.accountId ?? player.id} name={name(player.id)} accountId={info?.accountId}
              initials={info?.initials} style={info?.avatarStyle} isBot={info?.isBot} botIndex={info?.botIndex} mini />
            <span className="c7-name">
              {player.status !== "left" && player.total === topScore && <LeaderCrown />}
              <b>{name(player.id)}</b> · <strong>{player.total} pts</strong>
              {moves.some(move => move.kind === "out" && move.player === player.id) &&
                <span className="c7-stamp" role="status" style={{ animationDuration: panelMs + "ms" }}>ÉLIMINÉ</span>}
            </span>
            <span className="c7-hand" data-count={count} data-full={count > 7 || undefined}>
              <HandCards player={player} selection={swapSelection(player.id)} />
              {queued.map(card => <span className="c7-queued" key={card.id} aria-label="Action en attente"><Face card={card} /></span>)}
              {straights.has(player.id) && champion !== player && <span className="c7-straight" role="status">Suite +50 %</span>}
            </span>
            <span className="c7-points">{eliminated ? player.status === "left" ? "Parti" : "0 pt" :
              (player.status === "stopped" ? "✓ Stop · " : "") + "+" + score(player.cards, false, player.status === "stopped", player.hadChance || player.stats.chances > 0).points + " pts"}</span>
          </Seat>;
        })}
        <div className="c7-piles">
          <div>Pioche<Face /><b>{view.count}</b></div>
          <div>Défausse{view.discard ?
            <Face card={view.discard} /> : <span className="c7-card c7-empty" />}</div>
          {!champion && effects.size > 0 && <aside className="c7-effect" role="status" data-swap={swapping || undefined}>
            {Array.from(effects, text => <div key={text}>{text}</div>)}
          </aside>}
        </div>
        <div className="c7-actions">
          {mine && !pending ? <>
            <button className="c7-stop" disabled={decision?.forced || actor.drawn === false} onClick={() => send("stop")}>Stop</button>
            <button className="c7-draw" onClick={() => send("draw")}>Piocher</button>
          </> : status && <span role="status">{status}</span>}
        </div>
      </div>
      <Card7Motion {...motion} previewAt={pair && current.motion?.at} online={online} face={card => <Face card={card} />} />
      {eraseTarget && <section className="c7-erase" aria-label="Effacement">
        <header><Face card={pending} /><strong>Effacement</strong><Timer deadline={decision.deadline} online={online} /></header>
        <p>{decision.selfOnly ? "Après ×4, efface un de tes numéros" :
          eraseTarget === actor ? "Efface un de tes numéros" : <>Efface un numéro de <b>{name(eraseTarget.id)}</b></>}</p>
        <div>{eraseTarget.cards.map(c => c.kind === "number" &&
          <button type="button" key={c.id} aria-label={"Effacer le " + c.value}
            onClick={() => send({ targetId: eraseTarget.id, cardId: c.id })}><Face card={c} /></button>)}</div>
        {options.length > 1 && <button type="button" onClick={() => setPicked(undefined)}><ArrowLeft size={17} /> Changer de joueur</button>}
      </section>}
      {champion && reward && <div className="c7-celebration" data-bonus={reward.bonus} style={{ animationDuration: sevenMs + "ms" }}>
        <div className="c7-burst">
          {Array.from({ length: 28 }, (_, i) => <i key={i} style={{ left: (i * 51 + 4) % 98 + "%",
            top: (i * 23 + 4) % 143 - 16 + "%", fontSize: (i * 7) % 13 + 6 }}>✦</i>)}
          <span><Crown size={32} /></span>
          <strong>7 d’or</strong>
          <em>+{reward.bonus} pts{reward.bonus === 30 ? " · Sans protection" : ""}</em>
          <b>{name(champion.id)} · {reward.points} points</b>
          <div className="c7-fan">{champion.cards.filter(c => c.kind === "number").map((card,i) =>
            <div key={card.id} style={{ transform: "translateY(" + Math.abs(i-3)*3 + "px) rotate(" + (i-3)*5 + "deg)" }}>
              <Face card={card} />
            </div>)}</div>
          {straights.has(champion.id) && <span className="c7-straight" role="status">Suite +50 %</span>}
        </div>
      </div>}
        {guide && !paused && !champion && <aside id={guideId} className="c7-guide">
          <button onClick={() => setGuideRound(undefined)}>Fermer</button>
          {faces.filter(c => c.kind !== "number" && (c.kind !== "minus" || c.value === 2)).map(card =>
            <p key={card.id}><Face card={card}/>{explanation(card)}</p>)}
        </aside>}
    </section>
    {(hub.manualPause || hub.hostPause) && <TablePause settings={settings} chat={chat}
      hostRemaining={hub.hostPause ? Math.max(0, hub.hostPause.startedAt + pauseControlMs - serverNow()) : undefined}
      pauseRemaining={resume === undefined ? null : Math.max(0, resume - serverNow())} />}
    <TableToolbar left={<div className="active-variants"><span>{hub.seconds} s</span>
      <span className="c7-goal" aria-label={`Objectif de la partie, ${hub.endThreshold} points`}>{hub.endThreshold} pts</span></div>}
      settings={settings} invitations={invitations} emojisEnabled={enabled} chooseEmoji={online ? choose : undefined}
      guideVisible={guide && !paused} cardGuideId={guideId} toggleCardGuide={() => setGuideRound(guide ? undefined : view.round)}
      paused={paused} manualPause={!!hub.manualPause || !!hub.hostPause} modern resuming={resume !== undefined} onTogglePause={hub.hostPause ? undefined : onTogglePause} />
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
      <p>Les places et le premier joueur sont tirés au sort à chaque manche. Pioche une carte ou sécurise tes points. Un doublon sans protection élimine et vaut zéro. Sept numéros distincts terminent la manche. Le 7 d’or rapporte 30 points si tu n’as jamais eu de Seconde chance pendant la manche, 15 sinon. Les autres joueurs en lice gardent leurs points.</p>
      <p>Si tous tes numéros se suivent, dans n’importe quel ordre, tu gagnes 50 % de plus dès trois numéros. Le bonus s’applique au Stop, à la fin du temps, après Dernière ou avec un 7 d’or. On arrondit le bonus à l’entier inférieur après les malus, avant le bonus du 7 d’or.</p>
      <p>Quand le temps expire, tu t’arrêtes ou ta cible est choisie au hasard. Pour une pioche imposée, la carte est tirée automatiquement. Le meilleur cumul gagne à la fin de la manche où le seuil est atteint. Les égalités sont partagées.</p>
      <h2>Simuler une manche</h2>
      <p>Choisis jusqu’à sept numéros, les malus et la Seconde chance si tu en as eu une. Soustrais les malus, puis divise par deux pour chaque ÷2 en arrondissant à l’entier inférieur. Minimum zéro.</p>
      <div className="c7-samples">{faces.filter(c => ["number","minus","half","chance"].includes(c.kind)).map(card => {
        const selected = values.includes(card);
        return <button key={card.id} aria-pressed={selected} disabled={!selected && card.kind === "number" && !!result.bonus}
          onClick={() => setValues(selected ? values.filter(item => item !== card) : [...values, card])}><Face card={card} /></button>;
      })}</div>
      <p aria-live="polite">Somme {result.sum} · Malus −{result.penalty} · Après division {Math.max(0,result.subtotal)} · Suite +{result.straightBonus} · 7 d’or +{result.bonus} · <b>{result.points} pts</b></p>
      <h2>Cartes spéciales</h2>
      {faces.slice(19).map((card,index) => <p className="c7-special" key={card.id}><Face card={card} />{[
        "Dernière — la cible pioche une carte puis s’arrête si elle survit.",
        "Quatre à la suite — la cible pioche quatre fois, sauf élimination ou fin de manche.",
        "Seconde chance — défausse les deux numéros identiques et cette protection. Toute protection supplémentaire passe à un adversaire sans protection.",
        "Swap — échange un de tes numéros avec celui d’un adversaire en lice. Les doublons et protections s’appliquent aux deux mains. Sans échange possible, défausse la carte. À la fin du temps, l’échange est aléatoire.",
        "Effacement — choisis un joueur en lice, toi compris, puis un numéro à défausser. À la fin du temps, un numéro est tiré au sort. Sans numéro, la carte est défaussée sans effet. Pendant un ×4, attends la quatrième pioche et efface uniquement chez toi si tu es encore en lice et que la manche continue.",
      ][index]}</p>)}
      <p>Choisis un joueur en lice, toi compris, pour un malus ou une pioche imposée. Si tu es seul, la carte te revient automatiquement.</p>
      <p>La cible pioche elle-même avec un nouveau chronomètre à chaque carte. Pendant « Quatre à la suite », garde les actions en attente et joue-les dans l’ordre après la quatrième pioche. Seconde chance protège immédiatement. Un doublon sans protection interrompt la série et sept numéros différents mettent fin à la manche. Le tour revient ensuite au joueur suivant celui qui a déclenché la première action.</p>
      <p>Chaque manche commence avec {deckSize} cartes mélangées dont trois Swap et trois Effacements, et une défausse vide. Si la pioche s’épuise, un paquet complet est mélangé sans toucher aux cartes en jeu.</p>
      <h2>Pause et reconnexion</h2>
      <p>L’hôte peut mettre en pause et reprendre à tout moment. Après 30 secondes de pause, chaque joueur connecté peut reprendre la partie.</p>
      <p>Si tu perds la connexion, ta place reste réservée jusqu’à la fin de la partie, même dans un Hub complet. Les actions automatiques s’appliquent à la fin de ton chronomètre.</p>
      <p>Seule la déconnexion de l’hôte suspend la partie. Après 30 secondes, le prochain joueur humain connecté dans l’ordre de la table devient hôte et le reste au retour de l’ancien hôte.</p>
    </section></div>
  </main>;
}
