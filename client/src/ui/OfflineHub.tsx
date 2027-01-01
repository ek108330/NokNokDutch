import type { SavedMatch } from "../../../shared/statistics";
import { canDeal } from "../../../shared/participants";
import { LaunchCountdown } from "./LaunchCountdown";
import type { HubManagementOptions } from "./HubManagement";
import { botDelay, counters, leave } from "../../../shared/card7/engine";
import { Card7Table } from "./Card7";
import { advanceRound, automatic, choose, createCard7, durations, goals, project } from "../../../shared/card7/view";
import { selectedGame } from "../config/games";
import { useCallback, useEffect, useEffectEvent, useRef, useState, type ReactNode, type RefObject } from "react";
import { BOT_DIFFICULTIES, DEFAULT_BOT_DIFFICULTY } from "../../../shared/botDifficulty";
import { themes } from "../../../shared/botThemes.json";
import { dealingMs, roundStartMs } from "../../../shared/roundTiming.json";
import type { Hub, HubOptions } from "../../../shared/hubTypes";
import { createRound } from "../game/createRound";
import { scheduleNextRound } from "../game/roundCycle";
import { restoreGameClock, shiftGameClock } from "../game/gameClock";
import { deserializeGame, serializeGame } from "../game/gamePersistence";
import { completedRoundsAfter, logDeal } from "../game/matchJournal";
import { matchStatistics } from "../game/matchStatistics";
import type { GameState } from "../game/gameTypes";
import type { UpdateHostRound } from "../game/useRoundTurn";
import { dealAnonymousProfiles } from "../game/anonymousProfiles";
import { closeOfflineTable, saveOfflineTable, type OfflineResult, type OfflineTable } from "../network/offlineGames";
import { usePersonalTheme } from "../config/personalTheme";
import HubLobby from "./HubLobby";
import HomeLogo from "./HomeLogo";
import RoundScreen from "./RoundScreen";
import type { PlayAudioCue, PlayGameSound } from "./useGameAudio";
import type { PlayHaptic } from "./useGameHaptics";

const localPeers = {
  hostConnected: true, connectedPeers: [], relayedPeers: [], send: () => false,
  subscribe: () => () => {},
};

function restoreGame(table: OfflineTable) {
  if (!table.game) return null;
  return restoreGameClock(deserializeGame(table.game), table.savedClock ?? 0, performance.now());
}

function startGame(hub: Hub, clock: number) {
  const initial = createRound(hub.players.map(({ id, accountId, pseudo, isBot }) =>
    ({ id, accountId, pseudo, isBot, totalScore: 0 })), hub.variants, hub.endThreshold, 1, Math.random, true);
  return logDeal({ ...initial, matchId: `${hub.id}:${hub.gameNumber}`, isUnranked: hub.isUnranked,
    phase: "dealing", phaseDeadline: clock + roundStartMs + dealingMs,
    ...(hub.isAnonymous && { anonymousProfiles: dealAnonymousProfiles(initial.players) }) }, clock);
}

function applyOptions(hub: Hub, options?: HubOptions): Hub {
  if (!options) return hub;
  const { isPrivate, isFriendsOnly, isAnonymous, isUnranked, botDifficulty } = options;
  return {
    ...hub,
    isPrivate: isPrivate === undefined ? hub.isPrivate : isPrivate || undefined,
    isFriendsOnly: isFriendsOnly === undefined ? hub.isFriendsOnly : isFriendsOnly || undefined,
    isAnonymous: isAnonymous === undefined ? hub.isAnonymous : isAnonymous || undefined,
    isUnranked: isUnranked === undefined ? hub.isUnranked : isUnranked || undefined,
    botDifficulty: botDifficulty ?? hub.botDifficulty,
  };
}

type Props = {
  initial: OfflineTable;
  online: boolean;
  settings: ReactNode;
  navigate: (path: string) => void;
  onClose: (snapshot?: SavedMatch) => void;
  onManagement: (options?: HubManagementOptions) => void;
  onScene: (scene: "menu" | "game" | "score") => void;
  publish: (table: OfflineTable, signal: AbortSignal) => Promise<((latest: GameState | null) => void) | undefined>;
  onLegacyGame: (legacy: boolean) => void;
  endGameRef: RefObject<(() => Promise<boolean>) | null>;
  onPersonalStats: (summary: string) => void;
  onRequestLeave: (action: () => Promise<boolean>) => void;
  playSound: PlayGameSound;
  playCue: PlayAudioCue;
  vibrate: PlayHaptic;
};

export default function OfflineHub({ initial, online, settings, navigate, onClose, onScene, onManagement, publish, onLegacyGame, endGameRef, onPersonalStats, onRequestLeave, playSound, playCue, vibrate }: Props) {
  const theme = usePersonalTheme();
  const [hub, setHub] = useState(() => initial.hub.gameId !== "card7" ? initial.hub : {
    ...initial.hub, seconds: durations.find(s => s === initial.hub.seconds) ?? 30,
    ...(initial.card7 && { roundMembers: initial.hub.roundMembers ?? initial.hub.players }),
  });
  const [card7, setCard7] = useState(() => initial.card7 && {
    ...initial.card7,
    settings: { seconds: durations.find(s => s === initial.card7?.settings?.seconds) ?? 30,
      goal: goals.find(g => g === initial.card7?.settings?.goal) ?? 200 },
    ...(initial.card7.decision && (!Number.isFinite(initial.card7.decision.deadline) ||
      initial.card7.decision.deadline <= 0 || initial.card7.decision.deadline > (initial.hub.manualPause?.startedAt ?? Date.now()) + 60000) && {
      decision: { ...initial.card7.decision, deadline: (initial.hub.manualPause?.startedAt ?? Date.now()) + 30_000 },
    }),
    players: initial.card7.players.map(p => ({ ...p, stats: { ...counters(), ...p.stats } })),
  });
  const [launch, setLaunch] = useState<{ at: number; next: Hub; advance: boolean }>();
  const [profiles, setProfiles] = useState(() => initial.aliases ?? dealAnonymousProfiles(initial.hub.players));
  const masked = hub.isAnonymous && card7?.phase === "playing";
  function requestLaunch(next: Hub, advance = false) {
    if (!launch && canDeal(next.players)) setLaunch({ at: Date.now() + roundStartMs, next, advance });
  }
  useEffect(() => {
    if (!launch) return;
    const timer = setTimeout(() => {
      const { next, advance } = launch;
      const game = advance && card7 ? structuredClone(card7) : createCard7(next, Date.now());
      if (advance && !advanceRound(game, next, Date.now())) return setLaunch(undefined);
      if (next.isAnonymous) setProfiles(old => dealAnonymousProfiles(next.players, old));
      delete game.selection;
      delete game.selectedAt;
      setHub({ ...next, roundMembers: next.players });
      setCard7(game);
      setLaunch(undefined);
    }, Math.max(0, launch.at - Date.now()));
    return () => clearTimeout(timer);
  }, [launch, card7]);
  useEffect(() => {
    if (!card7?.decision || hub.manualPause) return;
    const actor = card7.players[card7.decision.seat];
    const bot = hub.players.find(player => player.id === actor.id)?.isBot;
    const timer = setTimeout(() => {
      const next = structuredClone(card7);
      if (automatic(next, hub, Date.now(), next.selection)) {
        delete next.selection;
        delete next.selectedAt;
        setCard7(next);
      }
    }, bot ? botDelay(card7, Date.now()) : Math.max(1, card7.decision.deadline - Date.now() + 1));
    return () => clearTimeout(timer);
  }, [hub, card7]);
  const [game, setGame] = useState(() => restoreGame(initial));
  const [pausedAt, setPausedAt] = useState<number>();
  const [storageError, setStorageError] = useState(false);
  const busy = useRef(false);
  const stateRef = useRef(game);
  const roundBotDifficulty = useRef(initial.roundBotDifficulty ?? (game && game.phase !== "results" ? initial.hub.botDifficulty : undefined));
  const playedBotDifficulty = useRef(initial.playedBotDifficulty);
  const gameStarted = !!game || !!card7;
  const atResults = game?.phase === "results" || !!card7 && card7.phase !== "playing";
  const finished = !!game?.result?.gameWinnerIds.length;
  const owner = initial.owner;

  const update: UpdateHostRound = useCallback((_id, transition) => {
    const current = stateRef.current;
    if (!current || busy.current) return;
    const next = transition(current, hub.players, hub.isAnonymous);
    if (next === current) return;
    if (next.roundNumber !== current.roundNumber) roundBotDifficulty.current = hub.botDifficulty ?? DEFAULT_BOT_DIFFICULTY;
    if (next.phase === "results" && current.phase !== "results" && roundBotDifficulty.current) {
      playedBotDifficulty.current = { round: next.roundNumber, engine: roundBotDifficulty.current };
    }
    stateRef.current = next;
    setGame(next);
  }, [hub.botDifficulty, hub.isAnonymous, hub.players]);

  function snapshot(nextHub: Hub, next: GameState | null, clock = pausedAt ?? performance.now()): OfflineTable {
    return { hub: nextHub, owner, localOnly: initial.localOnly, ...(next && { game: serializeGame(next), savedClock: clock,
      roundBotDifficulty: roundBotDifficulty.current, playedBotDifficulty: playedBotDifficulty.current }) };
  }

  const resultFor = useCallback((state: GameState | null): OfflineResult | undefined => {
    if (!state?.matchId) return;
    const rounds = completedRoundsAfter(state.journal, 0);
    if (!rounds.length) return;
    const status = state.result?.gameWinnerIds.length && !state.isUnranked ? "finished" : "interrupted";
    return { id: state.matchId, ownerId: owner.accountId, startedAt: hub.createdAt, endedAt: Date.now(),
      players: hub.players.map(({ id, pseudo, isBot }) => ({ id, pseudo, isBot })), status, rounds,
      lastRoundBotDifficulty: playedBotDifficulty.current?.engine,
      report: matchStatistics(state.journal, status) };
  }, [hub.createdAt, hub.players, owner.accountId]);

  useEffect(() => {
    if (busy.current) return;
    const table = { hub, owner, card7, aliases: card7 && profiles, localOnly: initial.localOnly, ...(game && { game: serializeGame(game), savedClock: pausedAt ?? performance.now(),
      roundBotDifficulty: roundBotDifficulty.current, playedBotDifficulty: playedBotDifficulty.current }) };
    const result = finished ? resultFor(game) : undefined;
    void (result ? closeOfflineTable(table, result) : saveOfflineTable(table))
      .then(() => {
        setStorageError(false);
        if (result || card7?.history.length) window.dispatchEvent(new Event("ficodutch:offline-results"));
      }, () => setStorageError(true));
  }, [card7, finished, game, hub, initial.localOnly, owner, pausedAt, profiles, resultFor]);

  useEffect(() => onScene(launch ? "game" : gameStarted ? atResults ? "score" : "game" : "menu"), [launch, atResults, gameStarted, onScene]);

  const publishOnline = useEffectEvent(async (signal: AbortSignal) => {
    if (busy.current || stateRef.current?.startingNextRound || finished) return;
    const accept = await publish(snapshot(hub, stateRef.current), signal);
    if (!accept || signal.aborted || busy.current) return;
    busy.current = true;
    try { await closeOfflineTable(); }
    catch { setStorageError(true); }
    accept(stateRef.current);
  });
  const changingRound = !!game?.startingNextRound;
  useEffect(() => {
    if (!online || initial.localOnly || changingRound || finished) return;
    const controller = new AbortController();
    queueMicrotask(() => { if (!controller.signal.aborted) void publishOnline(controller.signal); });
    return () => controller.abort();
  }, [online, initial.localOnly, changingRound, finished]);

  function togglePause() {
    const now = performance.now();
    if (pausedAt === undefined) setPausedAt(now);
    else {
      update(hub.id, (current) => shiftGameClock(current, now - pausedAt));
      setPausedAt(undefined);
    }
  }

  const addBot = useCallback(() => {
    setHub((current) => {
      if (current.players.length >= current.maxPlayers) return current;
      const botIndex = Array.from({ length: 5 }, (_, i) => i + 1)
        .find((i) => !current.players.some((player) => player.botIndex === i))!;
      const namePool: string[] | undefined = Object.hasOwn(themes, theme) ? themes[theme as keyof typeof themes] : undefined;
      const pseudo = namePool?.find((name) => current.players.every((player) => player.pseudo !== name)) ?? `Bot ${botIndex}`;
      return { ...current, players: [...current.players, { id: crypto.randomUUID(), pseudo, botIndex, isBot: true,
        isHost: false, connected: true, connectionVersion: 1 }] };
    });
  }, [theme]);

  const removeBot = useCallback((id: string) => {
    setCard7(current => {
      if (!current) return;
      const next = structuredClone(current);
      return leave(next, id, Date.now(), Math.random, true) ? next : current;
    });
    setHub(current => ({ ...current, players: current.players.filter(player => player.id !== id || !player.isBot) }));
  }, []);

  useEffect(() => {
    if (launch || (!card7?.phase && gameStarted)) return;
    onManagement({ masked, members: masked ? hub.players.map(p => ({ ...p, ...profiles[p.id] })) : hub.players, botDifficulty: hub.botDifficulty,
      onRemove: removeBot, onAddBot: card7?.phase !== "playing" && hub.players.length < hub.maxPlayers ? addBot : undefined });
    return () => onManagement(undefined);
  }, [gameStarted, launch, masked, profiles, card7?.phase, hub.players, hub.maxPlayers, hub.botDifficulty, onManagement, addBot, removeBot]);

  function settingsForNext(options: HubOptions) {
    setHub((current) => applyOptions(current, options));
  }

  function cycleDifficulty() {
    const difficulty = hub.botDifficulty ?? DEFAULT_BOT_DIFFICULTY;
    settingsForNext({ botDifficulty: BOT_DIFFICULTIES[(BOT_DIFFICULTIES.indexOf(difficulty) + 1) % BOT_DIFFICULTIES.length] });
  }

  function begin(nextHub: Hub) {
    const clock = performance.now();
    const state = startGame(nextHub, clock);
    setHub({ ...nextHub, gameUiVersion: 2 });
    stateRef.current = state;
    roundBotDifficulty.current = nextHub.botDifficulty ?? DEFAULT_BOT_DIFFICULTY;
    playedBotDifficulty.current = undefined;
    setGame(state);
    setPausedAt(undefined);
  }

  async function close(restart?: { threshold: Hub["endThreshold"] }) {
    if (busy.current) return false;
    busy.current = true;
    const state = stateRef.current;
    const result = resultFor(state);
    const nextHub = restart && { ...hub, gameNumber: hub.gameNumber + 1, createdAt: Date.now(), endThreshold: restart.threshold,
      variants: state?.result?.nextVariants ?? hub.variants, clockVersion: hub.clockVersion + 1 };
    try {
      await closeOfflineTable(nextHub ? snapshot(nextHub, null) : undefined, result);
      window.dispatchEvent(new Event("ficodutch:offline-results"));
      if (nextHub) begin(nextHub);
      else onClose(state?.journal ? { id: state.matchId ?? hub.id, startedAt: hub.createdAt, endedAt: Date.now(),
        ...matchStatistics(state.journal, finished ? "finished" : "interrupted") } : undefined);
      return true;
    } catch {
      setStorageError(true);
      return false;
    }
    finally { busy.current = false; }
  }

  const endLocalGame = useEffectEvent(() => close());
  useEffect(() => {
    onLegacyGame(hub.gameId !== "card7" && !!gameStarted && hub.gameUiVersion !== 2);
    endGameRef.current = () => endLocalGame();
    return () => { endGameRef.current = null; };
  }, [endGameRef, gameStarted, hub.gameId, hub.gameUiVersion, onLegacyGame]);

  const storageNotice = storageError && <p className="home-notice" role="alert">Impossible d’enregistrer la table sur cet appareil.</p>;
  if (game) {
    const inGameSettings = <>{settings}{storageNotice}</>;
    return <RoundScreen onPersonalStats={onPersonalStats} gameUiVersion={hub.gameUiVersion} key={hub.gameNumber} hubId={hub.id} gameNumber={hub.gameNumber} hostId={owner.id} playerId={owner.id}
      deadline={game.phaseDeadline ?? 0} members={hub.players} botDifficulty={hub.botDifficulty}
      roundOptions={hub} onToggleRoundOption={(option) => {
        if (option === "botDifficulty") cycleDifficulty();
        else settingsForNext({ [option]: !hub[option] });
      }} roundRating={undefined} gameFinished={finished} hostRound={game} peers={localPeers} updateHostRound={update}
      onRestart={(threshold) => { void close({ threshold }); }}
      onLeave={() => onRequestLeave(() => close())} restarting={false}
      onInterrupt={hub.gameUiVersion === 2 ? undefined : () => { void close(); }} onTogglePause={togglePause} resultsRound={atResults ? game.roundNumber : undefined}
      settings={inGameSettings} playSound={playSound} playCue={playCue} vibrate={vibrate} connected clockVersion={hub.clockVersion}
      pause={pausedAt === undefined ? null : { reason: "manual", startedAt: pausedAt }} practice
      onStartNextRound={(number) => update(hub.id, (state) => scheduleNextRound(state, number, performance.now(), !!hub.isUnranked))} />;
  }

  if (launch) return <LaunchCountdown local at={launch.at} round={launch.advance ? (card7?.history.length ?? 0) + 1 : 1} />;
  if (card7) return <Card7Table playSound={playSound} hub={masked ? { ...hub,
    roundMembers: hub.roundMembers?.map(p => ({ ...p, ...profiles[p.id], accountId: undefined, initials: undefined })),
    players: hub.players.map(p => ({ ...p, ...profiles[p.id], accountId: undefined, initials: undefined })) } : hub}
    view={{ ...project(card7), swapSelection: card7.selection,
      actionAt: card7.selectedAt ?? (card7.decision ? card7.decision.deadline - (hub.seconds ?? 30) * 1000 : undefined),
      actionId: card7.version + "-" + (card7.selectedAt ?? "") }} playerId={owner.id}
    settings={<>{settings}{storageNotice}</>}
    onTogglePause={() => {
      if (hub.manualPause) {
        const elapsed = Date.now() - hub.manualPause.startedAt;
        setHub({ ...hub, manualPause: undefined });
        if (card7.decision) setCard7({ ...card7,
          selectedAt: card7.selectedAt == null ? undefined : card7.selectedAt + elapsed,
          roundStarted: card7.roundStarted == null ? undefined : card7.roundStarted + elapsed,
          decision: { ...card7.decision, deadline: card7.decision.deadline + elapsed } });
      } else setHub({ ...hub, manualPause: { startedAt: Date.now() } });
    }}
    onToggleOption={option => option === "botDifficulty" ? cycleDifficulty() : settingsForNext({ [option]: !hub[option] })}
    online={false} quit={() => onRequestLeave(() => close())} send={choice => {
      if (typeof choice === "object" && "goal" in choice) return setHub({ ...hub, endThreshold: choice.goal });
      if (typeof choice === "object" && "seconds" in choice) return setHub({ ...hub, seconds: choice.seconds });
      if (typeof choice === "object" && "replay" in choice && card7.phase === "finished") {
        const restart = { ...hub, endThreshold: choice.replay, gameNumber: hub.gameNumber + 1, clockVersion: hub.clockVersion + 1 };
        requestLaunch(restart);
        return;
      }
      const next = structuredClone(card7);
      if (choice === "next") return requestLaunch(hub, true);
      if (typeof choice === "object" && "swapSelection" in choice) {
        setCard7({ ...next, selection: choice.swapSelection ?? undefined, selectedAt: Date.now() });
      } else if (choose(next, owner.id, choice, Date.now())) {
        delete next.selection;
        delete next.selectedAt;
        setCard7(next);
      }
    }} />;
  return <main className="home-page" data-theme={theme} data-game={hub.gameId} data-hub-lobby>
    <header className="top-bar home-top-bar"><div className="brand"><HomeLogo game={selectedGame(hub.gameId)} /></div>{settings}</header>
    <div className="home-content">
      {!online && <p className="home-notice" role="status">Hors ligne</p>}
      {storageNotice}
      <HubLobby hub={hub} playerId={owner.id} connected isHost awaitingPeers={false} usingRelay={false} offline
        canStart={hub.players.length >= 2} navigate={navigate} onSeconds={seconds => setHub({ ...hub, seconds })}
        onStart={() => hub.gameId === "card7" ? requestLaunch(hub) : begin({ ...hub, gameStarted: true })}
        onLeave={() => { void close(); }} onAddBot={addBot} onUpdate={(variants, endThreshold, options) => {
          setHub((current) => applyOptions({ ...current, variants, endThreshold }, options));
        }} onCycleBotDifficulty={cycleDifficulty} onRemove={removeBot} onDecision={() => {}} />
    </div>
  </main>;
}
