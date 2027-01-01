import { PresidentOptions } from "./PresidentOptions";
import { SoloLaunch } from "./TableActions";
import { durations, goals } from "../../../shared/card7/view";
import { useEffect, useId, useRef, useState, type MouseEvent } from "react";
import { Check, Crown, Ellipsis, Search, UserRound, WifiOff, X } from "lucide-react";
import type { Hub, HubJoinRequest, HubOptions } from "../../../shared/hubTypes";
import { VARIANT_LABELS } from "../game/variants";
import EndThresholdSetting from "./EndThresholdSetting";
import { ManageTableButton } from "./HubManagement";
import HubOptionTiles from "./HubOptionTiles";
import LobbyChat from "./LobbyChat";
import PlayerAvatar from "./PlayerAvatar";
import { hubPlayerName, usePersonalTheme } from "../config/personalTheme";
import RatingBadge from "./RatingBadge";
import { TournamentMedal } from "./TournamentTiles";
import FriendsPanel from "./FriendsPanel";
import type { useFriends } from "../network/useFriends";
import { useLobbyLayout } from "./useLobbyLayout";
import { ProfileLink } from "./ScreenLink";
import PlayerTile from "./PlayerTile";
import "./HubLobby.css";

type Props = {
  hub: Hub;
  playerId?: string;
  connected: boolean;
  awaitingPeers: boolean;
  usingRelay: boolean;
  offline?: boolean;
  isHost: boolean;
  canStart: boolean;
  navigate: (path: string) => void;
  friendDirectory?: ReturnType<typeof useFriends>;
  onSeconds?: (seconds: NonNullable<Hub["seconds"]>) => void;
  onStart: () => void;
  onAddBot: () => void;
  onLeave: () => void;
  onUpdate: (variants: Hub["variants"], endThreshold: Hub["endThreshold"], options?: HubOptions) => void;
  onCycleBotDifficulty: () => void;
  onRemove: (playerId: string) => void;
  onDecision: (requestId: string, accept: boolean, done: () => void) => void;
};

const variantKeys = Object.keys(VARIANT_LABELS) as (keyof Hub["variants"])[];

function PlayerConnectionNotice() {
  const [delayed, setDelayed] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setDelayed(true), 15_000);
    return () => window.clearTimeout(timer);
  }, []);
  return <p role="status">{delayed
    ? "La connexion entre les joueurs prend du temps. Garde les onglets de jeu ouverts."
    : "Connexion aux joueurs en cours…"}</p>;
}

function AdmissionTile({ request: { id, pseudo, avatarStyle, accountId, initials }, connected, onDecision }: {
  request: HubJoinRequest;
  connected: boolean;
  onDecision?: Props["onDecision"];
}) {
  const pending = useRef(false);
  const [deciding, setDeciding] = useState(false);

  function decide(event: MouseEvent<HTMLButtonElement>, accept: boolean) {
    event.stopPropagation();
    if (!onDecision || !connected || pending.current) return;
    pending.current = true;
    setDeciding(true);
    onDecision(id, accept, () => {
      pending.current = false;
      setDeciding(false);
    });
  }

  return <li>
    <PlayerAvatar id={pseudo} name={pseudo} style={avatarStyle} accountId={accountId} initials={initials} mini />
    <strong title={pseudo}>{pseudo}</strong>
    {onDecision && <>
      <button className="admission-accept" type="button" disabled={!connected || deciding} aria-label={`Accepter ${pseudo}`}
        title={`Accepter ${pseudo}`} onClick={(event) => decide(event, true)}><Check size={16} aria-hidden="true" /></button>
      <button className="admission-reject" type="button" disabled={!connected || deciding} aria-label={`Refuser ${pseudo}`}
        title={`Refuser ${pseudo}`} onClick={(event) => decide(event, false)}><X size={16} aria-hidden="true" /></button>
    </>}
  </li>;
}

function AdmissionQueue({ requests, connected, onDecision }: {
  requests: NonNullable<Hub["joinRequests"]>;
  connected: boolean;
  onDecision?: Props["onDecision"];
}) {
  const [search, setSearch] = useState("");
  const list = useRef<HTMLUListElement>(null);
  const query = search.trim().toLocaleLowerCase("fr");
  const matches = requests.filter(({ pseudo }) => pseudo.toLocaleLowerCase("fr").includes(query));

  return (
    <section className="lobby-admission" aria-label="File d’attente">
      <div className="admission-heading">
        <h2>Demandes ({requests.length})</h2>
        {(requests.length > 10 || search) && <div className="admission-search">
          <Search size={14} aria-hidden="true" />
          <input type="search" aria-label="Rechercher un pseudo" placeholder="Rechercher un pseudo"
            autoComplete="off" value={search} onChange={(event) => {
              setSearch(event.target.value);
              if (list.current) list.current.scrollTop = 0;
            }} />
        </div>}
      </div>
      {matches.length ? <ul className="admission-queue" ref={list} aria-label="Demandes d’admission" tabIndex={0}>
        {matches.map((request) => <AdmissionTile key={request.id} request={request} connected={connected} onDecision={onDecision} />)}
      </ul> : <p className="admission-empty">{requests.length ? "Aucun pseudo trouvé." : "Aucune demande en attente"}</p>}
    </section>
  );
}

export default function HubLobby({ hub, playerId, connected, awaitingPeers, usingRelay, offline, isHost, canStart, navigate, friendDirectory,
  onSeconds, onStart, onAddBot, onLeave, onUpdate, onCycleBotDifficulty, onRemove, onDecision }: Props) {
  const president = hub.gameId === "president";
  const card7 = hub.gameId === "card7";
  const theme = usePersonalTheme();
  const playerActionsTitle = useId();
  const optionsId = useId();
  const playerActions = useRef<HTMLDialogElement>(null);
  const [selection, setSelection] = useState<{ id: string; visit?: number; mode: "profile" | "manage" }>();
  const [optionsOpen, setOptionsOpen] = useState(false);
  const layout = useLobbyLayout();
  const selectedPlayer = selection && hub.players.find((player) => player.id === selection.id && player.id !== playerId &&
    (selection.mode === "manage" ? isHost && !player.isHost && selection.visit === player.visit : !player.isBot));
  const [confirm, setConfirm] = useState(false);
  const managing = selection?.mode === "manage";
  const hostHasAccount = !!hub.players.find((player) => player.isHost)?.accountId;
  const settingsDisabled = !isHost || !connected;

  useEffect(() => {
    const dialog = playerActions.current;
    if (selectedPlayer && dialog && !dialog.open) dialog.showModal();
    if (!selectedPlayer && dialog?.open) dialog.close();
  }, [selectedPlayer]);

  useEffect(() => {
    const closePlayerActions = () => playerActions.current?.close();
    window.addEventListener("ficodutch:back", closePlayerActions);
    return () => window.removeEventListener("ficodutch:back", closePlayerActions);
  }, []);

  return <div className="lobby-layout" data-offline={offline || undefined} ref={layout}>
    <section className="home-panel lobby-panel" aria-labelledby="lobby-title">
      <header className="lobby-heading">
        <h1 id="lobby-title">{hub.name}</h1>
        {(president || card7) && !settingsDisabled && <ManageTableButton lobby management={{ members: hub.players,
          botDifficulty: hub.botDifficulty, onRemove, onAddBot: hub.players.length < hub.maxPlayers ? onAddBot : undefined }} />}
        {president ? <span className="pr-private">Privé</span> : <button type="button" className="lobby-ranking-mode" disabled={(card7 && (offline || !hub.tracked)) || !isHost || !connected || hub.gameStarted}
          title={card7 && hub.isUnranked ? "Entraînement sans effet sur le RN" : undefined}
          aria-pressed={!!hub.isUnranked} aria-label={hub.isUnranked ? "Mode de classement : Non classé" : "Mode de classement : Classé"}
          onClick={() => onUpdate(hub.variants, hub.endThreshold, { isUnranked: !hub.isUnranked })}>
          {hub.isUnranked ? "Non classé" : "Classé"}
        </button>}
      </header>
      <fieldset className="hub-settings" aria-label="Paramètres de la partie">
        {president ? <PresidentOptions hub={hub} disabled={settingsDisabled} /> : <>
        <EndThresholdSetting thresholds={card7 ? goals : undefined} value={hub.endThreshold} disabled={settingsDisabled}
          onChange={(endThreshold) => onUpdate(hub.variants, endThreshold)} />
        <div className="variant-grid lobby-choice-row">
          <div className="variant-grid" role="group" aria-label={card7 ? "Chronomètre" : "Variantes"} hidden={optionsOpen}>
            {card7 ? durations.map(seconds => <button key={seconds} type="button" aria-pressed={seconds === hub.seconds}
              disabled={settingsDisabled} onClick={() => onSeconds?.(seconds)}>{seconds} s</button>) : variantKeys.map((key) => (
              <button key={key} type="button" aria-pressed={hub.variants[key]} disabled={settingsDisabled}
                onClick={() => onUpdate({ ...hub.variants, [key]: !hub.variants[key] }, hub.endThreshold)}>
                {VARIANT_LABELS[key]}
              </button>
            ))}
          </div>
          <HubOptionTiles card7={card7} id={optionsId} hidden={!optionsOpen} disabled={settingsDisabled}
            options={hub} hostHasAccount={hostHasAccount} label="Options du Hub"
            onToggle={(option) => {
              if (option === "botDifficulty") onCycleBotDifficulty();
              else onUpdate(hub.variants, hub.endThreshold, { [option]: !hub[option] });
            }} />
          <button type="button" className="result-options-toggle" aria-expanded={optionsOpen} aria-controls={optionsId}
            onClick={() => setOptionsOpen((open) => !open)}>Options</button>
        </div>
        </>}
      </fieldset>
      <div className="lobby-body">
        <div className="lobby-roster">
          <ul className="lobby-players" aria-label="Joueurs présents">
            {hub.players.map((player) => {
              const name = hubPlayerName(theme, player);
              const status = player.isBot ? "Bot" : player.connected ? "Connecté" : "Déconnecté";
              const canViewProfile = playerId !== undefined && player.id !== playerId && !player.isBot;
              return (
                <PlayerTile key={player.id}>
                  <span className="lobby-player-avatar" role="img"
                    aria-label={status} title={status}>
                    {!player.connected ? <WifiOff className="lobby-disconnected" size={22} aria-hidden="true" />
                      : player.accountId || player.isBot || player.initials
                      ? <PlayerAvatar id={player.accountId ?? player.id} name={player.canonicalName ?? player.pseudo}
                        style={player.avatarStyle} accountId={player.accountId} initials={player.initials} isBot={player.isBot} botIndex={player.botIndex} mini />
                      : <UserRound className="lobby-guest-icon" size={22} aria-hidden="true" />}
                  </span>
                  {!canViewProfile ? <strong className="lobby-player-name" title={name}>{name}</strong>
                    : player.accountId ? <ProfileLink className="lobby-player-name player-tile-action" title={name}
                      accountId={player.accountId} navigate={navigate}>{name}</ProfileLink>
                    : <button className="lobby-player-name player-tile-action" type="button" title={name} aria-haspopup="dialog"
                      onClick={() => setSelection({ id: player.id, mode: "profile" })}>{name}</button>}
                  {!president && !card7 && <TournamentMedal accountId={player.accountId} />}
                  {player.isHost && <Crown className="player-host" size={14} role="img" aria-label="Hôte"><title>Hôte</title></Crown>}
                  {isHost && !player.isHost && <button className="lobby-player-manage player-tile-control" type="button"
                    aria-label={`Gérer ${name}`} title={`Gérer ${name}`} aria-haspopup="dialog" disabled={!connected}
                    onClick={(event) => {
                      event.stopPropagation();
                      setConfirm(false);
                      setSelection({ id: player.id, visit: player.visit, mode: "manage" });
                    }}><Ellipsis size={16} aria-hidden="true" /></button>}
                  {!player.isBot && player.connected && player.rating !== undefined && <RatingBadge className="lobby-rn" rating={player.rating} ratingAt={player.ratingAt} />}
                </PlayerTile>
              );
            })}
          </ul>
        </div>
        {!president && !offline && hub.isPrivate && <AdmissionQueue requests={hub.joinRequests ?? []} connected={connected}
          onDecision={isHost ? onDecision : undefined} />}
        {!offline && <LobbyChat key={hub.id} hubId={hub.id} connected={connected} playerId={playerId} players={hub.players} />}
      </div>
      <footer className="lobby-footer">
        {awaitingPeers && <PlayerConnectionNotice />}
        {!awaitingPeers && usingRelay && <p role="status">Le relais chiffré est actif.</p>}
        {!isHost && <p className="lobby-waiting" role="status">En attente du lancement</p>}
        <div className="lobby-actions">
          {isHost && <button type="button" onClick={onAddBot} disabled={!connected || hub.players.length >= hub.maxPlayers}>
            Ajouter un bot
          </button>}
          <button type="button" className="lobby-leave" onClick={onLeave}>{isHost ? "Annuler" : "Quitter le hub"}</button>
          {isHost && <SoloLaunch className="start-game-button" disabled={!canStart} start={onStart}>Lancer la partie</SoloLaunch>}
        </div>
      </footer>
      <dialog className="hub-management lobby-player-actions" ref={playerActions} aria-labelledby={playerActionsTitle}
        onClose={() => setSelection(undefined)}>
        <h2 id={playerActionsTitle}>{selectedPlayer && (confirm && managing ? `Retirer ${hubPlayerName(theme, selectedPlayer)} ?` : hubPlayerName(theme, selectedPlayer))}</h2>
        {!managing && selectedPlayer && <p className="lobby-guest-profile">
          <PlayerAvatar id={selectedPlayer.id} name={selectedPlayer.pseudo} initials={selectedPlayer.initials} mini />
          {selectedPlayer.connected ? "Invité · Connecté" : "Invité · Déconnecté"}
        </p>}
        <div className="hub-management-actions">
          <button type="button" autoFocus onClick={() => playerActions.current?.close()}>{managing ? "Annuler" : "Fermer"}</button>
          {managing && <button key={confirm ? "confirm" : "remove"} type="button" className="hub-danger" disabled={!connected || !selectedPlayer} onClick={() => {
            if (!selectedPlayer) return;
            if (!selectedPlayer.isBot && !confirm) return setConfirm(true);
            playerActions.current?.close();
            onRemove(selectedPlayer.id);
          }}>{confirm ? "Confirmer" : "Retirer"}</button>}
        </div>
      </dialog>
    </section>
    {isHost && friendDirectory && <FriendsPanel directory={friendDirectory} navigate={navigate} connected={connected} hub={hub} />}
  </div>;
}
