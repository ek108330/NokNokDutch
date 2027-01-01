import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Megaphone, Trophy, WifiOff } from "lucide-react";
import type { Hub, HubOption, HubOptions, HubPlayer } from "../../../shared/hubTypes";
import type { RewardBadge } from "../../../shared/rewardTypes";
import { roundStartMs } from "../../../shared/roundTiming.json";
import { GAME_CONFIG } from "../config/gameConfig";
import { usePersonalTheme } from "../config/personalTheme";
import { anonymousThemeName } from "../game/anonymousProfiles";
import type { AnonymousProfiles } from "../game/gameTypes";
import { rankPlayers, type RoundResultView } from "../game/hands";

import { SoloLaunch } from "./TableActions";
import { useResultActions } from "./useResultActions";
import PlayerAvatar from "./PlayerAvatar";
import PlayingCard from "./PlayingCard";
import PerimeterClock from "./PerimeterClock";
import { ManageTableButton, InterruptConfirmation, type HubManagementOptions } from "./HubManagement";
import RatingChange from "./RatingChange";
import RatingBadge from "./RatingBadge";
import EndThresholdSetting from "./EndThresholdSetting";
import HubOptionTiles from "./HubOptionTiles";
import { RoundRewards } from "./RewardBadge";
import { TournamentMedal } from "./TournamentTiles";
import { useTableMatch } from "./useTableSession";

type ScoreRow = RoundResultView["players"][number];
type ScoreSheet = Pick<RoundResultView, "winnerIds" | "gameWinnerIds" | "endThreshold" | "departed"> &
  Partial<Pick<RoundResultView, "dutchAnnouncerId" | "dutchPenalty">> & {
    players: (Omit<ScoreRow, "cards"> & { cards?: ScoreRow["cards"] })[];
    absent?: { id: string; pseudo: string; totalScore: number; imputed?: number }[];
    highestFirst?: boolean;
    renderHand?: (id: string) => ReactNode;
  };

type Props<Key extends string | number = string> = {
  result: ScoreSheet;
  variants: { key: Key; label: string; active: boolean }[];
  proposals?: { variant: Key; playerId: string }[];
  onThresholdChange?: (value: Hub["endThreshold"]) => void;
  thresholds?: readonly number[];
  optionRules?: { card7?: boolean; rankingLocked?: boolean };
  members: ReadonlyMap<string, HubPlayer>;
  management?: HubManagementOptions;
  settings: ReactNode;
  chat?: ReactNode;
  rewards?: RewardBadge[];
  roundNumber: number;
  gameNumber: number;
  ratingDeltas?: Record<string, number>;
  isUnranked?: true;
  anonymousProfiles?: AnonymousProfiles;
  remaining: number;
  waitingForNextRound?: boolean;
  isHost: boolean;
  canEditVariants: boolean;
  options?: HubOptions;
  hostHasAccount: boolean;
  onToggleOption?: (option: HubOption) => void;
  canStartNext: boolean;
  showStartNext: boolean;
  soloContinuation: boolean;
  onLeave?: () => void;
  waitingNotice: ReactNode;
  countdown?: number;
  playerId: string;
  gameUiVersion?: 2;
  proposalPlayerName: (id: string) => string;
  proposeVariant?: (variant: Key) => void;
  toggleVariant: (key: Key) => void;
  startNext: () => void;
  onRestart: (endThreshold: Hub["endThreshold"]) => void;
  onInterrupt?: () => void;
  gameFinished: boolean;
  canRestart: boolean;
};

const signedScore = new Intl.NumberFormat("fr", { signDisplay: "always" });

type RowAction = (id: string) => (() => void) | undefined;

function interactive(open?: () => void) {
  return open && { tabIndex: 0, "aria-haspopup": "dialog" as const, onClick: open,
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(); }
    } };
}

export function ResultHands({ result, members, showHeading, viewerId, open, anonymous }: Pick<Props, "result"> & Partial<Pick<Props, "members">> & { showHeading?: boolean; viewerId?: string; open?: RowAction; anonymous?: boolean }) {
  const start = result.players.findIndex(({ id }) => id === viewerId);
  const hands = start > 0 ? [...result.players.slice(start), ...result.players.slice(0, start)] : result.players;
  const winners = result.players.filter(({ id }) => result.winnerIds.includes(id));
  const winnerNames = new Intl.ListFormat("fr").format(winners.map(({ pseudo }) => pseudo));

  return (
    <section aria-label="Détail de la manche">
      {showHeading && <h2 className="result-section-title">Détail de la manche</h2>}
      <p className="sr-only">{winnerNames} {winners.length > 1 ? "remportent" : "remporte"} la manche.</p>
      <div className="result-hands" data-personalized={viewerId !== undefined || undefined}>
        {hands.map(({ id, pseudo, cards, roundScore, penaltyPoints }) => (
          <section key={id} {...interactive(open?.(id))} className="result-hand" data-winner={result.winnerIds.includes(id)}
            data-disconnected={members?.get(id)?.connected === false || undefined} aria-label={`Main de ${pseudo}`}>
            <div className="result-player-heading">
              {!anonymous && members?.get(id) && <PlayerAvatar id={id} name={pseudo} mini accountId={members.get(id)?.accountId}
                style={members.get(id)?.avatarStyle} isBot={members.get(id)?.isBot} botIndex={members.get(id)?.botIndex} initials={members.get(id)?.initials} />}
              <h3 title={pseudo}>{pseudo}</h3>
              {members?.get(id)?.connected === false && <span className="table-disconnected" role="img" aria-label="Déconnecté">
                <WifiOff size={15} aria-hidden="true" />
              </span>}
              <PlayerBadges id={id} result={result} />
              <span className="sr-only">Points de la manche </span>
              <span className="result-points">{penaltyPoints > 0 ? (
                <>{roundScore - penaltyPoints} <span className="result-penalty">+{penaltyPoints}</span></>
              ) : roundScore}</span>
            </div>
            {result.renderHand || cards?.length ? (
              <div className="result-cards">
                {result.renderHand ? result.renderHand(id) : cards?.map((face, index) => <PlayingCard key={index} face={face} index={index} />)}
              </div>
            ) : <p>Aucune carte</p>}
          </section>
        ))}
      </div>
    </section>
  );
}

function PlayerBadges({ id, result, ranking }: { id: string; result: ScoreSheet; ranking?: boolean }) {
  const gameWinner = ranking && result.gameWinnerIds.includes(id);
  const won = gameWinner || result.winnerIds.includes(id);
  const winLabel = gameWinner ? "Partie remportée" : "Manche remportée";
  const announced = id === result.dutchAnnouncerId;
  return (
    <>
      {won && <span className="result-badge" role="img" aria-label={winLabel} title={winLabel}><Trophy size={13} /></span>}
      {announced && (
        <span className="result-badge result-dutch" role="img" title={result.dutchPenalty ? "Dutch · pénalité de 10 points" : "Annonce Dutch"}
          aria-label={result.dutchPenalty ? "Annonce Dutch, pénalité de 10 points" : "Annonce Dutch"}>
          <Megaphone size={13} />
        </span>
      )}
    </>
  );
}

function RankingPosition({ rank, previousRank }: { rank: number; previousRank?: number }) {
  const change = previousRank === undefined ? 0 : previousRank - rank;
  const Icon = change > 0 ? ArrowUp : ArrowDown;
  const places = Math.abs(change);
  const label = `${change > 0 ? "Gagne" : "Perd"} ${places} ${places === 1 ? "place" : "places"}`;
  return <span className="ranking-position">
    <span><span className="sr-only">Rang </span>{rank}</span>
    {change !== 0 && <span className="rank-movement" data-direction={change > 0 ? "up" : "down"}
      role="img" aria-label={label} title={label}><Icon size={13} strokeWidth={2.8} aria-hidden="true" /></span>}
  </span>;
}

function standings(result: ScoreSheet) {
  return [...result.players, ...(result.absent ?? []).map(row => ({ ...row, roundScore: row.imputed ?? 0,
    previousRank: undefined, isBot: undefined, penaltyPoints: 0 }))];
}

function Ranking({ result, ratingDeltas, members, anonymousProfiles, open }: Pick<Props, "result" | "ratingDeltas" | "members" | "anonymousProfiles"> & { open: RowAction }) {
  return (
    <table className="score-ranking" aria-label="Classement cumulé">
      <thead>
        <tr>
          <th scope="col" className="ranking-rank">Rang</th><th scope="col">Joueur</th>
          <th scope="col" className="ranking-rn">RN</th>
          <th scope="col" className="ranking-round-score">Dernière<br /> manche</th>
          <th scope="col" className="result-total">Total</th>
        </tr>
      </thead>
      <tbody>
        {rankPlayers(standings(result), result.highestFirst).map(({ rank, player: { id, pseudo, totalScore, roundScore, previousRank, isBot } }) => {
          const member = members.get(id);
          const hideRating = !anonymousProfiles && (isBot || member?.isBot);
          const fictive = anonymousProfiles?.[id]?.rating;
          const rating = anonymousProfiles ? fictive === undefined ? "—" : <RatingBadge rating={fictive} />
            : ratingDeltas?.[id] !== undefined ? <RatingChange delta={ratingDeltas[id]} />
            : member?.ratingAt != null && member.rating !== undefined ? <RatingBadge rating={member.rating} ratingAt={member.ratingAt} /> : "—";
          const absent = result.absent?.find(p => p.id === id);
          return <tr key={id} {...interactive(open(id))}>
            <td><RankingPosition rank={rank} previousRank={previousRank} /></td>
            <th scope="row"><span className="ranking-player"><span title={pseudo} data-offline={member?.connected === false || undefined}>{pseudo}</span>
              {member?.connected === false && <WifiOff size={14} color="#d73030" aria-label="Déconnecté" />}
              {!anonymousProfiles && <TournamentMedal accountId={member?.accountId} />}<PlayerBadges id={id} result={result} ranking /></span></th>
            {!hideRating && <td className="ranking-rn">{rating}</td>}
            <td className="ranking-round-score" colSpan={hideRating ? 2 : undefined}>{absent ? absent.imputed == null ? "—" :
              <span title="Score imputé pour absence">{signedScore.format(roundScore)} <small>imputés</small></span> : signedScore.format(roundScore)}</td>
            <td className="result-total">{totalScore}</td>
          </tr>
        })}
      </tbody>
    </table>
  );
}

export default function RoundResults<Key extends string | number>({
  variants, proposals = [], thresholds, onThresholdChange, optionRules,
  result, members, management, settings, chat, rewards, roundNumber, ratingDeltas, isUnranked, anonymousProfiles, remaining, waitingForNextRound, isHost, canEditVariants,
  options, hostHasAccount, onToggleOption, canStartNext, showStartNext, waitingNotice, countdown,
  playerId, gameNumber, gameUiVersion, proposalPlayerName,
  proposeVariant, toggleVariant, startNext,
  onRestart, onInterrupt, onLeave, soloContinuation, canRestart, gameFinished,
}: Props<Key>) {
  const interruptDialog = useRef<HTMLDialogElement>(null);
  const theme = usePersonalTheme();
  const scorePane = useRef<HTMLDivElement>(null);
  const interruptTitle = useId();
  const optionsId = useId();
  const [localThreshold, setLocalThreshold] = useState(result.endThreshold);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const isFinal = result.gameWinnerIds.length > 0;
  const ownRound = result.players.find(row => row.id === playerId);
  useTableMatch(playerId, gameNumber, !!ownRound && !waitingForNextRound, ownRound && {
    number: roundNumber, points: ownRound.roundScore, roundWon: result.winnerIds.includes(playerId),
    finished: isFinal, won: result.gameWinnerIds.includes(playerId),
  });
  const actions = useResultActions(playerId, members, !!anonymousProfiles);
  const nextEndThreshold = actions.nextThreshold === undefined ? localThreshold : actions.nextThreshold;
  const champions = isFinal ? standings(result).filter(p => result.gameWinnerIds.includes(p.id)) : [];
  const leave = (isHost || soloContinuation) && onLeave;
  const variantsDisabled = isHost ? !canEditVariants : !proposeVariant;
  const startLabel = isFinal ? "Nouvelle partie dans" : "Manche suivante dans";
  const startSeconds = countdown === undefined ? undefined : Math.max(1, Math.ceil(countdown / 1_000));
  const starting = countdown !== undefined;
  const endButton = onInterrupt && <button type="button" className="hub-danger" aria-haspopup="dialog"
    disabled={isFinal && !gameFinished} onClick={() => interruptDialog.current?.showModal()}>
    Fin de partie
  </button>;

  useEffect(() => {
    if (starting && scorePane.current) scorePane.current.scrollTop = 0;
  }, [starting]);

  return (
    <main className="game-screen result-screen" data-final={isFinal || undefined} data-chat={!!chat || undefined}>
      <div className="result-score-pane" ref={scorePane}>
        <section className="round-results" aria-labelledby="result-title">
          {!!rewards?.length && <RoundRewards badges={rewards} />}
          {countdown !== undefined ? <PerimeterClock remaining={countdown} duration={roundStartMs} label={startLabel} radius={15} />
            : !isFinal && remaining > 0 && <PerimeterClock remaining={remaining} duration={GAME_CONFIG.round.resultsMs}
              label="Temps avant que tous puissent lancer la manche suivante" radius={15} />}
          <h1 id="result-title" className="sr-only">{isFinal ? "Fin de la partie" : `Manche ${roundNumber}`}</h1>
          {countdown !== undefined && <p className="result-countdown" aria-hidden="true">
            {startLabel} <strong>{startSeconds}</strong>
          </p>}
          <div className="result-tools">
            {champions.length > 0 ? <section className="c7-champions" aria-label="Victoire finale">
              <Trophy aria-hidden="true" size={24} />
              <div><strong>{champions.length === 1 ? "Victoire" : "Victoire partagée"}</strong>
                {optionRules?.card7 && <span className="c7-goal">Objectif {result.endThreshold} pts</span>}
                {champions.map(p => <div key={p.id}>{p.pseudo} · <b>{p.totalScore} pts</b></div>)}
              </div>
            </section> : <>
              {optionRules?.card7 && <span className="c7-goal">Objectif {result.endThreshold} pts</span>}
              {isUnranked && <span className="result-ranking-mode">Partie non classée</span>}
            </>}
            {settings}
          </div>
          {!starting && actions.dialog}
          {chat && <div className="result-chat">{chat}</div>}
          {!isFinal && waitingForNextRound && <p role="status">Tu entreras en jeu à la prochaine manche.</p>}
          {waitingNotice}
          <div className="result-details">
            {!waitingForNextRound && <ResultHands viewerId={gameUiVersion === 2 ? playerId : undefined} result={result} open={actions.open} anonymous={!!anonymousProfiles} members={actions.rows} />}
            <Ranking result={result} ratingDeltas={ratingDeltas} members={actions.rows} open={actions.open} anonymousProfiles={anonymousProfiles} />
          </div>
          {!!result.departed?.length && <section className="result-departed" aria-label="Joueurs sortis de la table">
            <h2 className="result-section-title">Joueurs sortis de la table</h2>
            <ul>{result.departed.map(({ id, name, totalScore, anonymous }) => (
              <li key={id}><span>{anonymous ? anonymousThemeName(theme, name) : name}</span><strong>{totalScore} pts</strong></li>
            ))}</ul>
          </section>}
          <div className="result-footer">
            <div className="result-configuration">
              <fieldset className="result-variants"
                aria-label={isFinal ? "Variantes de la prochaine partie" : "Variantes de la prochaine manche"}>
                <div className="result-variant-tiles">
                  {variants.map(({ key, label, active }) => {
                    const proposed = proposals.filter(({ variant }) => variant === key);
                    const ownProposal = proposed.some((proposal) => proposal.playerId === playerId);
                    const otherProposals = proposed.filter((proposal) => proposal.playerId !== playerId);
                    const action = active ? "désactiver" : "activer";
                    const names = new Intl.ListFormat("fr").format(otherProposals.map((proposal) => proposalPlayerName(proposal.playerId)));
                    const description = [
                      active ? "Variante activée." : "Variante désactivée.",
                      !isHost && (ownProposal ? "Clique pour retirer ta proposition."
                        : `Clique pour proposer ${active ? "de désactiver" : "d’activer"} la variante.`),
                      names && `Proposition de ${names} pour ${action} la variante.`,
                    ].filter(Boolean).join(" ");
                    return <button key={key} type="button" disabled={variantsDisabled} data-active={active}
                      data-proposed={proposed.length > 0 || undefined} data-own-proposal={ownProposal || undefined}
                      aria-pressed={isHost ? active : ownProposal} aria-description={description} title={description}
                      onClick={() => isHost ? toggleVariant(key) : proposeVariant?.(key)}>
                      {label}
                      {otherProposals.length > 0 && <span className="variant-proposal-count" aria-hidden="true">{otherProposals.length}</span>}
                    </button>;
                  })}
                  {options && <button type="button" className="result-options-toggle" aria-expanded={optionsOpen}
                    aria-controls={optionsId} onClick={() => setOptionsOpen((open) => !open)}>Options</button>}
                </div>
              </fieldset>
              {options && <div id={optionsId} hidden={!optionsOpen}>
                <fieldset className="result-options" disabled={!onToggleOption}
                  aria-label={isFinal ? "Options de la prochaine partie" : "Options de la prochaine manche"}>
                  <HubOptionTiles {...optionRules} options={options} withRanking hostHasAccount={hostHasAccount} onToggle={(option) => onToggleOption?.(option)} />
                </fieldset>
                {onThresholdChange && !isFinal && <EndThresholdSetting thresholds={thresholds} label="Score objectif"
                  value={result.endThreshold} onChange={onThresholdChange} disabled={!canEditVariants} />}
                {isFinal && !isHost && <EndThresholdSetting thresholds={thresholds} label="Seuil de fin"
                  value={nextEndThreshold} onChange={setLocalThreshold} disabled />}
              </div>}
              {management && optionsOpen && <ManageTableButton management={management} />}
            </div>
            {(isHost || showStartNext || soloContinuation) && (
              <div className="result-actions" data-leave={!!leave || undefined}>
                {isFinal && isHost && <EndThresholdSetting thresholds={thresholds} label="Seuil de fin" value={nextEndThreshold}
                  onChange={actions.chooseThreshold ?? setLocalThreshold} disabled={!canEditVariants || starting} />}
                {endButton}
                {leave && <button type="button" className="leave-table-button" onClick={leave}>Quitter</button>}
                <SoloLaunch className="result-primary" disabled={isFinal ? !canRestart : !canStartNext}
                  start={isFinal ? () => onRestart(nextEndThreshold) : startNext}>
                  {isFinal ? "Nouvelle partie" : "Manche suivante"}
                </SoloLaunch>
              </div>
            )}
          </div>
        </section>
      </div>

      {isHost && onInterrupt && <dialog className="hub-management game-settings" ref={interruptDialog} aria-labelledby={interruptTitle}>
        <InterruptConfirmation titleId={interruptTitle} onCancel={() => interruptDialog.current?.close()} onConfirm={() => {
          interruptDialog.current?.close();
          onInterrupt();
        }} />
      </dialog>}
    </main>
  );
}
