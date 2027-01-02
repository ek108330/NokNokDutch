const { randomBytes, randomUUID } = require("crypto");
const { emojis, historyPageSize, maxMessageLength, typingRefreshMs } = require("../shared/hubSocial.json");
const endThresholds = require("../shared/endThresholds.json");
const { goals: card7Goals } = require("../shared/card7/engine.ts");
const optionLabels = require("../shared/hubOptions.json");
const { botDifficulty: _botDifficulties, ...booleanOptions } = optionLabels;
const { BOT_DIFFICULTIES: botLevels, DEFAULT_BOT_DIFFICULTY, LEGACY_DEFAULT_BOT_DIFFICULTY, botDifficultyLabel } = require("../shared/botDifficulty.ts");
const { gameBots, validTheme, resolveBotNames } = require("./botNames");

const { gameModules } = require("./gameModules");
const { canDeal, available, sameVisit } = require("../shared/participants.ts");
const hubs = new Map();
const profiles = new WeakMap();
const emptySince = new WeakMap();

function idleDeadline(hub, now = Date.now()) {
  if (hub.players.some(p => !p.isBot && p.connected)) {
    emptySince.delete(hub);
    return;
  }
  if (!hub.players.some(p => !p.isBot)) return now;
  if (!emptySince.has(hub)) emptySince.set(hub, now);
  return emptySince.get(hub) + (hub.players.some(p => p.isBot) ? 60_000 : 900_000);
}

function rememberParticipants(hub, players) {
  const members = getPublicPlayers(hub);
  hub.roundMembers = players.flatMap(p => members.filter(m => sameVisit(m, p)));
  hub.reservedMembers = members.filter(m => !m.connected && !m.isBot && !m.waitingForBot &&
    !hub.roundMembers.some(p => sameVisit(m, p)));
}

function getPublicPlayers(hub) {
  return hub.players.map(({ id, pseudo, accountId, avatarStyle, rating, ratingAt, initials, isHost, isBot,
    botIndex, canonicalName, connected, connectionVersion, waitingForBot, visit }) => ({
    id, pseudo, isHost, connected, connectionVersion, ...(visit && { visit }),
    ...(isBot ? { isBot, botIndex, namedInHub: true, canonicalName } : accountId && { accountId, avatarStyle, rating, ratingAt }),
    ...(initials && { initials }), ...(waitingForBot && { waitingForBot }),
  }));
}

function maskCard7(hub, aliases) {
  profiles.set(hub, aliases);
}
const connectedSeats = new Map();
const departedPlayers = new WeakMap();
const publishedVariantRounds = new WeakMap();
const roundSeats = new WeakMap();
const chatHistories = new WeakMap();
const pendingChatEvents = new WeakMap();
const typingSubscribers = new WeakSet();
const botParticipants = new WeakMap();
const botDifficultyHistory = new WeakMap();
const roundBotConfigurations = new WeakMap();
const lastPlayedBotRound = new WeakMap();

function rememberBotDifficulty(hub, round) {
  if (!hub.players.some(({ isBot }) => isBot)) return;
  const engine = hub.botDifficulty ?? LEGACY_DEFAULT_BOT_DIFFICULTY;
  const history = botDifficultyHistory.get(hub) ?? [];
  if (history.at(-1)?.engine !== engine) {
    botDifficultyHistory.set(hub, [...history, { engine, label: botDifficultyLabel(engine), round, game: hub.gameNumber }]);
  }
}

const getBotDifficultyHistory = (hub) => botDifficultyHistory.get(hub);

function rememberRoundBots(hub, round, engine = hub.botDifficulty ?? LEGACY_DEFAULT_BOT_DIFFICULTY) {
  const game = roundBotConfigurations.get(hub);
  const rounds = game?.number === hub.gameNumber ? game.rounds : new Map();
  const count = hub.players.filter(({ isBot }) => isBot).length;
  rounds.set(round, count ? [{ engine, count }] : []);
  roundBotConfigurations.set(hub, { number: hub.gameNumber, rounds });
}

function getLastRoundBots(hub, through = 0) {
  const game = roundBotConfigurations.get(hub);
  if (game?.number !== hub.gameNumber) return undefined;
  const played = lastPlayedBotRound.get(hub);
  return game.rounds.get(Math.max(through, played?.game === hub.gameNumber ? played.round : 0));
}

function rememberBots(hub) {
  const games = botParticipants.get(hub) ?? new Map();
  games.set(hub.gameNumber, new Set(hub.players.filter(({ isBot }) => isBot).map(({ canonicalName, pseudo }) => canonicalName ?? pseudo)));
  botParticipants.set(hub, games);
}

function hasRoomForFriend(hub) {
  return hub.players.filter(({ isBot }) => !isBot).length < hub.maxPlayers;
}

function applyHubOptions(hub, settings) {
  const hostHasAccount = !!hub.players.find(({ isHost }) => isHost)?.accountId;
  for (const option of Object.keys(booleanOptions)) {
    if (settings[option] === true && (option !== "isFriendsOnly" || hostHasAccount)) hub[option] = true;
    if (settings[option] === false) delete hub[option];
  }
  if (botLevels.includes(settings.botDifficulty)) hub.botDifficulty = settings.botDifficulty;
}

function applyNextOptions(hub) {
  if (!hub.nextOptions) return false;
  applyHubOptions(hub, hub.nextOptions);
  delete hub.nextOptions;
  return true;
}

function toggleRoundOption(socketId, request) {
  const current = findPlayerHub(socketId);
  const hub = current?.hub;
  if (!current?.player.isHost || hub.id !== request?.hubId || hub.hostPause || hub.manualPause ||
      hub.gameNumber !== request.gameNumber ||
      hub.countdownAt || hub.restartAt || hub.startingRound !== undefined || typeof request.option !== "string" || !Object.hasOwn(optionLabels, request.option)) return false;
  const { option } = request;
  const levels = hub.gameId === "president" ? botLevels.filter(level => level !== "standard") : botLevels;
  if (!hub.gameStarted) {
    if (option !== "botDifficulty" || request.roundNumber !== undefined) return false;
    const level = levels.indexOf(hub.botDifficulty ?? DEFAULT_BOT_DIFFICULTY);
    hub.botDifficulty = levels[(level + 1) % levels.length];
    return true;
  }
  if (hub.resultsRound === undefined || hub.resultsRound !== request.roundNumber) return false;
  if (hub.gameId === "card7" && option === "isUnranked" && !hub.tracked) return false;
  if (option === "botDifficulty") {
    const level = levels.indexOf(hub.nextOptions?.botDifficulty ?? hub.botDifficulty ?? LEGACY_DEFAULT_BOT_DIFFICULTY);
    hub.nextOptions = { ...hub.nextOptions, botDifficulty: levels[(level + 1) % levels.length] };
    return true;
  }
  const enabled = !(hub.nextOptions?.[option] ?? hub[option]);
  if (enabled && option === "isFriendsOnly" && !current.player.accountId) return false;
  hub.nextOptions = { ...hub.nextOptions, [option]: enabled };
  return true;
}

function canContinueAlone(hub, player) {
  return hub.players.filter(available).length === 1 && hub.players.includes(player) && player.connected && !player.isBot;
}

function chooseNextThreshold(socketId, request) {
  const current = findPlayerHub(socketId);
  const hub = current?.hub;
  if (!current?.player.isHost || !hub.gameFinished || hub.id !== request?.hubId ||
      hub.gameNumber !== request.gameNumber || hub.restartAt || hub.countdownAt || hub.hostPause || hub.manualPause ||
      !(hub.gameId === "card7" ? card7Goals : endThresholds).includes(request.value)) return false;
  hub.nextEndThreshold = request.value;
  return true;
}

function lockNextRound(socketId, request) {
  const current = findPlayerHub(socketId);
  const hub = current?.hub;
  if (!current?.player.isHost || hub.id !== request?.hubId || hub.gameNumber !== request.gameNumber ||
      !hub.gameStarted || hub.gameFinished || hub.hostPause || hub.manualPause || hub.seatingFriends || hub.restartAt ||
      hub.resultsRound === undefined || hub.resultsRound !== request.roundNumber || hub.startingRound !== undefined ||
      hub.players.some(({ waitingForBot }) => waitingForBot) ||
      !canDeal(hub.players)) return null;
  hub.startingRound = hub.resultsRound + 1;
  return { isUnranked: hub.nextOptions?.isUnranked ?? !!hub.isUnranked };
}

function cancelNextRound(socketId, request) {
  const current = findPlayerHub(socketId);
  const hub = current?.hub;
  if (!current?.player.isHost || hub.id !== request?.hubId || hub.gameNumber !== request.gameNumber ||
      hub.resultsRound !== request.roundNumber || hub.startingRound !== request.roundNumber + 1) return false;
  delete hub.startingRound;
  return true;
}

function openRoundResults(socketId, request) {
  const current = findPlayerHub(socketId);
  const hub = current?.hub;
  if (!current?.player.isHost || hub.id !== request?.hubId || !hub.gameStarted ||
      hub.gameNumber !== request.gameNumber || request.roundNumber !== (publishedVariantRounds.get(hub) ?? 1) ||
      hub.resultsRound === request.roundNumber) return false;
  hub.resultsRound = request.roundNumber;
  lastPlayedBotRound.set(hub, { game: hub.gameNumber, round: request.roundNumber });
  return true;
}

function publishRoundVariants(socketId, request) {
  const current = findPlayerHub(socketId);
  const hub = current?.hub;
  if (!current?.player.isHost || hub.id !== request?.hubId || !hub.gameStarted || hub.gameFinished ||
      request.gameNumber !== hub.gameNumber || !Number.isSafeInteger(request.roundNumber) ||
      request.roundNumber !== (publishedVariantRounds.get(hub) ?? 1) + 1) return false;
  const keys = Object.keys(hub.variants);
  if (!keys.every((key) => typeof request.variants?.[key] === "boolean")) return false;
  publishedVariantRounds.set(hub, request.roundNumber);
  delete hub.resultsRound;
  delete hub.startingRound;
  for (const player of hub.players) {
    if (player.zeroScoreRound === request.roundNumber) delete player.zeroScoreRound;
  }
  applyNextOptions(hub);
  rememberBotDifficulty(hub, request.roundNumber);
  rememberRoundBots(hub, request.roundNumber);
  const changed = keys.some((key) => hub.variants[key] !== request.variants[key]);
  if (changed) hub.variants = Object.fromEntries(keys.map((key) => [key, request.variants[key]]));
  return true;
}

function reserveReturn(hub, player) {
  let reservations = departedPlayers.get(hub);
  if (!reservations) departedPlayers.set(hub, reservations = new Map());
  reservations.set(player.token, player);
}

function returningPlayer(hub, { id, pseudo }, token) {
  const reservations = departedPlayers.get(hub);
  if (!reservations) return undefined;
  if (id) return [...reservations.values()].find(({ accountId }) => accountId === id);
  const player = reservations.get(token);
  return player && !player.accountId && (pseudo === undefined || player.pseudo.toLowerCase() === pseudo.toLowerCase()) ? player : undefined;
}
function applyRoundRating(hub, number, changes) {
  hub.roundRating = { number, deltas: Object.fromEntries(changes.map(({ id, before, after }) => [id, after - before])) };
  const ratings = new Map(changes.map(({ accountId, after }) => [accountId, after]));
  for (const current of hubs.values()) {
    for (const player of current.players) {
      if (current.gameId === hub.gameId && ratings.has(player.accountId)) player.rating = ratings.get(player.accountId);
    }
  }
}
const nameOperations = new Map();
const guestNameInUse = (name) => [...hubs.values()].some((hub) => {
  const reserved = hub.gameStarted && !hub.gameFinished ? departedPlayers.get(hub)?.values() ?? [] : [];
  return [...hub.players, ...reserved].some(({ pseudo, accountId, isBot }) =>
    !accountId && !isBot && pseudo.toLowerCase() === name.toLowerCase());
});

function expiredGuests(now = Date.now()) {
  return [...hubs.values()].flatMap((hub) => hub.gameStarted && !hub.gameFinished ? [] :
    hub.players.filter((player) => player.guestExpiresAt !== undefined && player.guestExpiresAt <= now)
      .map((player) => ({ hub, player })));
}

async function withPlayerName(name, action) {
  const key = name.toLowerCase();
  const previous = nameOperations.get(key);
  let release;
  const next = new Promise((resolve) => { release = resolve; });
  nameOperations.set(key, next);
  try {
    await previous;
    return await action();
  } finally {
    release();
    if (nameOperations.get(key) === next) nameOperations.delete(key);
  }
}
const { dealingMs, memorizationMs, pauseResumeMs, pauseControlMs, roundStartMs } = require("../shared/roundTiming.json");
const HOST_GRACE_MS = 120_000;
const CHAT_INTERVAL_MS = 3_000;

function findPlayerHub(socketId) {
  return connectedSeats.get(socketId) ?? null;
}

function forgetSocket(player) {
  if (connectedSeats.get(player.socketId)?.player === player) connectedSeats.delete(player.socketId);
  typingSubscribers.delete(player);
  delete player.lastLobbyTypingAt;
}

function attachSocket(hub, player, socketId) {
  forgetSocket(player);
  player.socketId = socketId;
  connectedSeats.set(socketId, { hub, player });
}

function deleteHub(hub) {
  for (const player of hub.players) forgetSocket(player);
  botParticipants.delete(hub);
  botDifficultyHistory.delete(hub);
  roundBotConfigurations.delete(hub);
  lastPlayedBotRound.delete(hub);
  hubs.delete(hub.id);
}

function findAccountHub(accountId) {
  for (const hub of hubs.values()) {
    const player = hub.players.find((entry) => !entry.isBot && entry.accountId === accountId);
    if (player) return { hub, player };
  }
  return null;
}

function getPlayingAccounts() {
  const accounts = new Set();
  for (const hub of hubs.values()) {
    if (!hub.gameStarted || hub.gameFinished) continue;
    for (const { accountId, isBot } of hub.players) if (accountId && !isBot) accounts.add(accountId);
  }
  return accounts;
}

function newPlayer(socketId, pseudo, isHost = false, accountId, avatarStyle) {
  return {
    id: randomUUID(), pseudo, isHost, connected: true, connectionVersion: 1,
    socketId, token: randomBytes(32).toString("base64url"), accountId, avatarStyle,
  };
}

function getHubStatus(hub) {
  if (hub.gameFinished) return "finished";
  if (hub.players.length >= hub.maxPlayers) return "full";
  return hub.gameStarted ? "in-progress" : "waiting";
}

function getPublicHub(hub) {
  const view = { ...hub, players: getPublicPlayers(hub), status: getHubStatus(hub) };
  const aliases = profiles.get(hub);
  const president = hub.president && hub.president.phase !== "results";
  if (!hub.isAnonymous || (!president && hub.card7?.phase !== "playing") || !aliases) return view;
  const mask = ({ id, isHost, isBot, connected, connectionVersion, waitingForBot, visit }) => ({
    id, isHost, connected, connectionVersion, waitingForBot, visit, isBot,
    pseudo: aliases[id]?.pseudo ?? "Spectateur", avatarStyle: aliases[id]?.avatarStyle,
  });
  const order = (president ? hub.president : hub.card7).players.map(p => p.id);
  view.players = view.players.map(mask).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  view.roundMembers = hub.roundMembers?.map(mask);
  delete view.reservedMembers;
  view.name = "Table anonyme";
  view.hostPseudo = aliases[hub.hostId]?.pseudo ?? "Hôte";
  delete view.creatorAvatar;
  delete view.roundRating;
  if (president) view.president = { ...hub.president, history: [] };
  else view.card7 = { ...hub.card7, reserved: undefined, players: hub.card7.players.map(p => ({ ...p, total: undefined })) };
  return view;
}

function membership(hub, player) {
  return {
    hub: getPublicHub(hub),
    session: { hubId: hub.id, playerId: player.id, token: player.token, isHost: player.isHost, lease: player.lease ?? 1 },
  };
}

function getAllHubs() {
  return [...hubs.values()].map((hub) => hub.isPrivate ? {
    gameId: hub.gameId, id: hub.id, name: hub.name, creatorAvatar: hub.creatorAvatar, isPrivate: true, isFriendsOnly: hub.isFriendsOnly,
    gameStarted: hub.gameStarted, gameFinished: hub.gameFinished, isUnranked: hub.isUnranked,
    players: [], status: getHubStatus(hub),
  } : getPublicHub(hub));
}

function privateHubMembers() {
  return [...hubs.values()].filter(({ isPrivate }) => isPrivate).map((hub) => ({
    view: getPublicHub(hub),
    connections: hub.players.filter(({ socketId }) => socketId).map(({ socketId, isHost }) => ({ socketId, isHost })),
  }));
}

function canUseHubChat(hub) {
  return !hub.gameStarted || hub.manualPause || hub.hostPause || hub.resultsRound !== undefined || hub.gameFinished;
}

function announceHubEvent(hub, player, action, sentAt = Date.now()) {
  const pseudo = hub.gameStarted && hub.isAnonymous ? "Joueur anonyme" : player.pseudo;
  queueHubEvent(hub, { playerId: player.id, pseudo, action, sentAt });
}

function announceHubInvitation(hub, invite, state) {
  const pseudo = hub.gameStarted && hub.isAnonymous ? "un ami" : invite.recipientName;
  queueHubEvent(hub, { playerId: invite.senderPlayerId, pseudo, action: `invitation-${state}`, sentAt: Date.now() });
}

function queueHubEvent(hub, event) {
  const message = { ...event, kind: "system", id: randomUUID(), hubId: hub.id };
  appendChat(hub, message);
  const events = pendingChatEvents.get(hub) ?? [];
  events.push(message);
  pendingChatEvents.set(hub, events);
}

function drainHubEvents(hub) {
  const events = pendingChatEvents.get(hub) ?? [];
  pendingChatEvents.delete(hub);
  return events;
}

function appendChat(hub, message) {
  const history = chatHistories.get(hub) ?? [];
  history.push(message);
  chatHistories.set(hub, history);
}

function readHubChat(socketId, request) {
  const current = findPlayerHub(socketId);
  if (!current || current.hub.id !== request?.hubId || !canUseHubChat(current.hub)) return null;
  const history = chatHistories.get(current.hub) ?? [];
  const end = request.before === undefined ? history.length : request.before;
  if (!Number.isSafeInteger(end) || end < 0 || end > history.length) return null;
  const start = Math.max(0, end - historyPageSize);
  const messages = history.slice(start, end);
  return { nextBefore: start || null, messages: current.hub.gameId !== "card7" && current.hub.gameStarted && current.hub.isAnonymous
    ? messages.map((message) => ({ ...message, pseudo: message.kind === "system" && message.action.startsWith("invitation-")
      ? "un ami" : "Joueur anonyme" })) : messages };
}

function watchLobbyTyping(socketId, request) {
  const current = findPlayerHub(socketId);
  if (!current || current.hub.id !== request?.hubId) return;
  if (request.enabled === true && canUseHubChat(current.hub)) typingSubscribers.add(current.player);
  if (request.enabled === false) typingSubscribers.delete(current.player);
}

function relayLobbyTyping(socketId, request, now = Date.now()) {
  const current = findPlayerHub(socketId);
  if (!current || current.hub.id !== request?.hubId || !canUseHubChat(current.hub) ||
      typeof request.typing !== "boolean") return null;
  const { hub, player } = current;
  const previous = player.lastLobbyTypingAt;
  if (request.typing ? !typingSubscribers.has(player) || (previous !== undefined && now - previous < typingRefreshMs - 200)
    : previous === undefined) return null;
  if (request.typing) player.lastLobbyTypingAt = now;
  else delete player.lastLobbyTypingAt;
  return {
    socketIds: hub.players.flatMap((member) => member.socketId && member !== player && typingSubscribers.has(member) ? [member.socketId] : []),
    signal: { hubId: hub.id, playerId: player.id, typing: request.typing,
      pseudo: hub.gameId !== "card7" && hub.gameStarted && hub.isAnonymous ? "Joueur anonyme" : player.pseudo },
  };
}

function relayLobbyMessage(socketId, request, now = Date.now()) {
  const current = findPlayerHub(socketId);
  if (!current || current.hub.id !== request?.hubId || !canUseHubChat(current.hub)) return { status: "unavailable" };
  const { hub, player } = current;
  let content;
  if (request.kind === "text" && typeof request.text === "string" &&
      request.text.length <= maxMessageLength && !/\p{Cc}/u.test(request.text) && request.text.trim()) {
    content = { kind: "text", text: request.text.trim() };
  } else if (request.kind === "emoji" && typeof request.emoji === "string" && Object.hasOwn(emojis, request.emoji)) {
    content = { kind: "emoji", emoji: request.emoji };
  } else {
    return { status: "invalid" };
  }

  if (player.lastLobbyMessageAt !== undefined && now - player.lastLobbyMessageAt < CHAT_INTERVAL_MS) {
    return { status: "slow" };
  }
  player.lastLobbyMessageAt = now;
  delete player.lastLobbyTypingAt;
  const message = { ...content, id: randomUUID(), hubId: hub.id, playerId: player.id, sentAt: now,
    pseudo: hub.gameId !== "card7" && hub.gameStarted && hub.isAnonymous ? "Joueur anonyme" : player.pseudo };
  appendChat(hub, message);
  return {
    status: "ok",
    socketIds: hub.players.map(({ socketId }) => socketId).filter(Boolean),
    message,
  };
}

function hubName(pseudo, current) {
  const used = new Set([...hubs.values()].filter((hub) => hub !== current).map(({ name }) => name.toLowerCase()));
  const base = `Hub de ${pseudo}`;
  let name = base;
  for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} ${n}`;
  return name;
}

function createHub(socketId, pseudo, accountId, tracked = false, avatarStyle, rating, identity = {}) {
  const gameId = identity.gameId === undefined ? "dutch" : identity.gameId;
  if (!gameModules.has(gameId)) return null;
  const local = identity.localHub;
  if (findPlayerHub(socketId) || local && hubs.has(local.id) || !accountId && guestNameInUse(pseudo)) return null;
  const host = newPlayer(socketId, pseudo, true, accountId, avatarStyle);
  if (local) host.id = local.hostId;
  host.rating = rating;
  Object.assign(host, { ratingAt: identity.ratingAt, initials: identity.initials, guestId: identity.guestId, guestExpiresAt: identity.guestExpiresAt });
  const hub = {
    gameId,
    id: local?.id ?? randomUUID(),
    ...(tracked && { tracked: true }),
    name: hubName(pseudo),
    ...((accountId || identity.initials) && { creatorAvatar: { id: accountId ?? identity.guestId, style: avatarStyle, initials: identity.initials } }),
    hostId: host.id,
    hostPseudo: pseudo,
    theme: validTheme(identity.theme) ? identity.theme : "standard",
    players: [host],
    maxPlayers: 6,
    gameStarted: false,
    gameFinished: false,
    gameNumber: 1,
    createdAt: Date.now(),
    hostPause: null,
    clockVersion: 0,
    ...gameModules.get(gameId).defaults(),
    ...(gameId === "card7" && { isUnranked: !tracked }),
  };
  hubs.set(hub.id, hub);
  attachSocket(hub, host, socketId);
  if (local) {
    updateHubSettings(socketId, local);
    if (botLevels.includes(local.botDifficulty)) hub.botDifficulty = local.botDifficulty;
    hub.gameNumber = local.gameNumber;
    hub.createdAt = local.createdAt;
    for (const bot of local.bots) {
      addHubBot(socketId, hub.id, tracked);
      hub.players.at(-1).id = bot.id;
    }
    if (local.round) {
      hub.gameStarted = true;
      if (local.gameUiVersion === 2) hub.gameUiVersion = 2;
      hub.memorizationEndsAt = Date.now();
      publishedVariantRounds.set(hub, local.round);
      if (local.results) hub.resultsRound = local.round;
      rememberBots(hub);
      rememberBotDifficulty(hub, local.round);
      rememberRoundBots(hub, local.round, botLevels.includes(local.roundBotDifficulty) ? local.roundBotDifficulty : undefined);
      const played = local.playedBotDifficulty;
      if (Number.isSafeInteger(played?.round) && played.round > 0 &&
          played.round <= local.round - Number(!local.results) && botLevels.includes(played.engine)) {
        rememberRoundBots(hub, played.round, played.engine);
        lastPlayedBotRound.set(hub, { game: hub.gameNumber, round: played.round });
      } else if (local.results) lastPlayedBotRound.set(hub, { game: hub.gameNumber, round: local.round });
    }
  }
  return membership(hub, host);
}

function joinHub(hubId, socketId, pseudo, accountId, avatarStyle, rating,
  approved = false, token, friendHostId, replaceBot = false, identity = {}) {
  const existing = findPlayerHub(socketId);
  if (existing) return existing.hub.id === hubId ? membership(existing.hub, existing.player) : null;

  const hub = hubs.get(hubId);
  if (["card7", "president"].includes(hub?.gameId) && hub.gameFinished) return null;
  const returning = hub && (returningPlayer(hub, { id: accountId, pseudo }, token) ??
    (!accountId && identity.guestId ? [...(departedPlayers.get(hub)?.values() ?? [])]
      .find(p => !p.accountId && p.guestId === identity.guestId) : undefined));
  const invited = !!hub && approved && !!accountId && friendHostId === hub.hostId;
  const admittedFromQueue = approved && (hub?.isPrivate ? !hub.gameStarted : !!hub);
  const needsBot = hub && hub.players.length >= hub.maxPlayers;
  const canReplace = needsBot && replaceBot && (returning || admittedFromQueue || (accountId && friendHostId === hub.hostId)) && hasRoomForFriend(hub);
  const activeRound = hub?.gameStarted && !hub.gameFinished &&
    (hub.resultsRound === undefined || hub.startingRound !== undefined);
  const waitingForBot = canReplace && activeRound;
  const botIndex = canReplace && !waitingForBot ? hub.players.findIndex(({ isBot }) => isBot) : -1;
  if (!hub || (hub.gameFinished && !invited && !admittedFromQueue && botIndex < 0) || (needsBot && !waitingForBot && botIndex < 0) ||
      (hub.isPrivate && !returning && !invited && (!approved || hub.gameStarted)) ||
      (hub.isFriendsOnly && !returning && (!accountId || friendHostId !== hub.hostId)) ||
      (accountId && hub.players.some((player) => player.accountId === accountId)) ||
      (!accountId && !returning && guestNameInUse(pseudo))) return null;
  const player = returning
    ? { ...returning, socketId, pseudo, connected: true, isHost: false, visit: (returning.visit ?? 1) + 1, lease: (returning.lease ?? 1) + 1,
      connectionVersion: returning.connectionVersion + 1, avatarStyle }
    : newPlayer(socketId, pseudo, false, accountId, avatarStyle);
  player.rating = rating;
  if (waitingForBot) player.waitingForBot = true;
  else delete player.waitingForBot;
  Object.assign(player, { ratingAt: identity.ratingAt, initials: identity.initials ?? player.initials,
    guestId: identity.guestId ?? player.guestId, guestExpiresAt: identity.guestExpiresAt ?? player.guestExpiresAt });
  const replacedBot = botIndex < 0 ? undefined : hub.players.splice(botIndex, 1)[0];
  hub.players.push(player);
  attachSocket(hub, player, socketId);
  resolveBotNames(hub);
  if (hub.gameStarted && hub.resultsRound === undefined) rememberBotDifficulty(hub, publishedVariantRounds.get(hub) ?? 1);
  if (returning) departedPlayers.get(hub).delete(returning.token);
  return { ...membership(hub, player), ...(replacedBot && { replacedBot, botIndex }) };
}

function undoJoiningSeat(hub, playerId, replacedBot, botIndex, returning = false) {
  if (hubs.get(hub.id) !== hub) return;
  const index = hub.players.findIndex(({ id }) => id === playerId);
  if (index >= 0) {
    const [player] = hub.players.splice(index, 1);
    forgetSocket(player);
    if (returning) reserveReturn(hub, player);
  }
  if (replacedBot && hub.players.length < hub.maxPlayers) hub.players.splice(botIndex, 0, replacedBot);
}

function updateHubSettings(socketId, settings) {
  const current = findPlayerHub(socketId);
  if (!current?.player.isHost || current.hub.countdownAt) return null;
  const { hub } = current;
  if (hub.gameId === "president") {
    if (!settings || hub.gameStarted && (!hub.resultsRound || hub.gameFinished)) return null;
    if (!settings.presidentOptions) {
      if (hub.gameStarted) return null;
      applyHubOptions(hub, { isPrivate: settings.isPrivate, isFriendsOnly: settings.isFriendsOnly,
        isAnonymous: settings.isAnonymous, isUnranked: settings.isUnranked });
      return getPublicHub(hub);
    }
    const { exchanges, jokers, doubleDeck } = settings.presidentOptions;
    if (![exchanges, jokers, doubleDeck].every(value => typeof value === "boolean")) return null;
    hub.presidentOptions = { exchanges, jokers, doubleDeck };
    return getPublicHub(hub);
  }
  if (hub.gameStarted) return null;
  const threshold = settings?.endThreshold;
  if (hub.gameId === "card7") {
    if (!card7Goals.includes(threshold)) return null;
    if (settings.seconds !== undefined) {
      if (![15, 30, 45, 60].includes(settings.seconds)) return null;
      hub.seconds = settings.seconds;
    }
    hub.endThreshold = threshold;
    applyHubOptions(hub, { ...settings, isUnranked: hub.tracked ? settings.isUnranked : true });
    return getPublicHub(hub);
  }
  if (!endThresholds.includes(threshold)) return null;

  hub.variants = {
    sixCards: Boolean(settings.variants?.sixCards),
    infinitePose: Boolean(settings.variants?.infinitePose),
    plusMinusOne: Boolean(settings.variants?.plusMinusOne),
    jokerPlus: Boolean(settings.variants?.jokerPlus),
  };
  hub.endThreshold = threshold;
  applyHubOptions(hub, settings);
  return getPublicHub(hub);
}

function addHubBot(socketId, hubId, namedProfiles = false) {
  const current = findPlayerHub(socketId);
  if (!current?.player.isHost || current.hub.id !== hubId || current.hub.countdownAt ||
      current.hub.hostPause || current.hub.restartAt || current.hub.startingRound) return false;
  const { hub } = current;
  if (["card7", "president"].includes(hub.gameId) && hub.gameStarted && hub.resultsRound === undefined) return false;
  if (hub.players.length >= hub.maxPlayers) return false;
  seatHubBot(hub, createHubBot(hub, namedProfiles));
  return true;
}

function createHubBot(hub, namedProfiles) {
  const namesUsedInGame = botParticipants.get(hub)?.get(hub.gameNumber);
  const used = new Set([...namesUsedInGame ?? [], ...hub.players.filter(({ isBot }) => isBot).map(({ canonicalName }) => canonicalName)]);
  let number = 1;
  while (used.has(`Bot ${number}`)) number++;
  const candidates = namedProfiles ? gameBots.filter(({ name }) => !used.has(name)) : [];
  const profile = candidates[Math.floor(Math.random() * candidates.length)];
  return {
    id: randomUUID(), pseudo: profile?.name ?? `Bot ${number}`, canonicalName: profile?.name ?? `Bot ${number}`,
    botIndex: profile?.index,
    isHost: false, isBot: true, connected: true, connectionVersion: 0,
  };
}

function seatHubBot(hub, bot) {
  hub.players.push(bot);
  resolveBotNames(hub);
  botParticipants.get(hub)?.get(hub.gameNumber)?.add(bot.canonicalName);
}

function removePlayer(socketId, allowReturn = false) {
  const current = findPlayerHub(socketId);
  return current ? removeSeat(current.hub, current.player, allowReturn) : null;
}

function removeSeat(hub, player, allowReturn = false) {
  const index = hub.players.indexOf(player);
  if (hubs.get(hub.id) !== hub || index < 0) return null;
  forgetSocket(player);
  if (allowReturn && !player.isBot && hub.gameStarted) reserveReturn(hub, player);
  hub.players.splice(index, 1);
  if (!player.isBot) announceHubEvent(hub, player, "left");
  if (player.isHost) {
    const successor = nextHumanHost(hub);
    if (successor) appointHost(hub, successor);
    else if (hub.players.some(p => !p.isBot)) {
      hub.hostId = "";
      hub.hostPause = { startedAt: Date.now(), until: Date.now() + 900_000 };
    } else {
      deleteHub(hub);
      return { hubId: hub.id, deleted: true };
    }
  }
  return { hubId: hub.id, deleted: false };
}

function removeHubGuest(socketId, hubId, playerId, visit = 1, force = false) {
  const current = findPlayerHub(socketId);
  if (!current?.player.isHost || current.hub.id !== hubId || !current.player.connected) return null;
  const { hub } = current;
  if (hub.gameId === "president" && (hub.countdownAt || hub.gameStarted && !hub.resultsRound)) return null;
  const guest = hub.players.find(p => p.id === playerId && !p.isHost && (p.visit ?? 1) === visit);
  if (!guest) return null;
  const routes = [];
  for (const [id, route] of connectedSeats) {
    if (route.hub !== hub || !sameVisit(guest, route.player)) continue;
    if (!force && (id !== guest.socketId || route.player !== guest)) return null;
    routes.push(id);
    connectedSeats.delete(id);
  }
  if (!removeSeat(hub, guest, true)) return null;
  return { socketId: routes[0], ...(routes.length > 1 && { routes }) };
}

function interruptHub(socketId, hubId) {
  const current = findPlayerHub(socketId);
  if (!current?.player.isHost || current.hub.id !== hubId || !current.hub.gameStarted) {
    return null;
  }
  const socketIds = current.hub.players.map((player) => player.socketId).filter(Boolean);
  deleteHub(current.hub);
  return socketIds;
}

function rememberRoundSeats(socketId, request) {
  const current = findPlayerHub(socketId);
  const hub = current?.hub;
  const ids = request?.seats;
  if (!current?.player.isHost || hub.authoritative || !hub.gameStarted || hub.id !== request.hubId ||
      hub.gameNumber !== request.gameNumber || request.roundNumber !== (publishedVariantRounds.get(hub) ?? 1) ||
      !Array.isArray(ids) || ids.length > hub.maxPlayers || new Set(ids).size !== ids.length ||
      !ids.every(id => hub.players.some(player => player.id === id))) return;
  roundSeats.set(hub, ids);
}

function nextHumanHost(hub, eligible = () => true, seatIds = hub.card7?.players.map(p => p.id)) {
  const order = new Set([...(seatIds ?? []), ...hub.players.map(p => p.id)]);
  const seats = [...order];
  const start = seats.indexOf(hub.hostId) + 1;
  for (const id of [...seats.slice(start), ...seats.slice(0, start)]) {
    const player = hub.players.find(p => p.id === id);
    if (player && !player.isHost && !player.isBot && player.connected && player.socketId && eligible(player)) return player;
  }
}

function appointHost(hub, successor) {
  successor.isHost = true;
  hub.hostId = successor.id;
  hub.hostPseudo = successor.pseudo;
  hub.name = hubName(successor.pseudo, hub);
  hub.creatorAvatar = successor.accountId || successor.initials
    ? { id: successor.accountId ?? successor.id, style: successor.avatarStyle, initials: successor.initials } : undefined;
  announceHubEvent(hub, successor, "host");
}

function promoteHost(current, successor, now = Date.now(), eligible) {
  const { hub, player } = current;
  if (!player.isHost || !successor || successor !== nextHumanHost(hub, eligible)) return false;
  hub.players.splice(hub.players.indexOf(player), 1);
  forgetSocket(player);
  reserveReturn(hub, player);
  announceHubEvent(hub, player, "left", now);
  appointHost(hub, successor);
  hub.clockVersion++;
  hub.hostPause = { startedAt: now, until: now + HOST_GRACE_MS, transfer: true };
  if (hub.manualPause) delete hub.manualPause.resumeAt;
  return true;
}

function disconnectPlayer(socketId, now = Date.now()) {
  const current = findPlayerHub(socketId);
  if (!current) return null;
  const { hub, player } = current;
  forgetSocket(player);
  player.socketId = null;
  player.connected = false;
  announceHubEvent(hub, player, "disconnected", now);
  if (player.isHost) {
    hub.hostPause = { startedAt: now, until: now + (hub.authoritative || !hub.gameStarted ? 900_000 : HOST_GRACE_MS) };
    if (hub.manualPause) delete hub.manualPause.resumeAt;
    return { hubId: hub.id, pauseUntil: hub.hostPause.until };
  }
  return { hubId: hub.id };
}

function transferDisconnectedHost(hub, now = Date.now(), eligible, seatIds = roundSeats.get(hub)) {
  const pause = hub.hostPause;
  if (!pause || (hub.hostId && now < pause.startedAt + pauseControlMs) || (!hub.authoritative && hub.gameStarted && now >= pause.until)) return;
  const host = hub.players.find(p => p.isHost);
  if (host?.connected || host?.socketId) return;
  const successor = nextHumanHost(hub, eligible, seatIds);
  if (!successor) return;
  if (host) host.isHost = false;
  appointHost(hub, successor);
  hub.clockVersion++;
  hub.hostPause = hub.authoritative || !hub.gameStarted ? null : { ...pause, transfer: true };
  return successor;
}

function expireHostPause(hubId, pauseUntil, now = Date.now()) {
  const hub = hubs.get(hubId);
  if (!hub?.hostPause || hub.hostPause.until !== pauseUntil || now < pauseUntil) return false;
  deleteHub(hub);
  return true;
}

function resumeHub(socketId, request, now = Date.now(), accountId) {
  const { hubId, token, hasHostState } = request ?? {};
  if (typeof hubId !== "string" || typeof token !== "string" || token.length !== 43) return null;
  const hub = hubs.get(hubId);
  const player = hub?.players.find((entry) => entry.token === token);
  if (!player || (player.accountId && player.accountId !== accountId) ||
      (player.socketId !== socketId && (request.lease ?? 1) !== (player.lease ?? 1)) ||
      (!hub.authoritative && hub.gameStarted && hub.hostPause && now >= hub.hostPause.until) ||
      (player.isHost && hub.gameStarted && !hub.authoritative && hasHostState !== true && !hub.hostPause?.transfer)) return null;

  const current = findPlayerHub(socketId);
  if (current && current.player !== player) return null;
  const previousSocketId = player.socketId === socketId ? null : player.socketId;
  if (player.socketId !== socketId) {
    if (previousSocketId && player.isHost && hub.gameStarted) {
      hub.hostPause ??= { startedAt: now, until: now + HOST_GRACE_MS };
      if (hub.manualPause) delete hub.manualPause.resumeAt;
    }
    player.lease = (player.lease ?? 1) + 1;
    attachSocket(hub, player, socketId);
    player.connected = true;
    player.connectionVersion++;
    if (hub.gameStarted) announceHubEvent(hub, player, "reconnected", now);
  }
  return { ...membership(hub, player), previousSocketId };
}

function completeHostResume(socketId, now = Date.now()) {
  const current = findPlayerHub(socketId);
  if (!current?.player.isHost || !current.hub.hostPause || (!current.hub.authoritative && current.hub.gameStarted && now >= current.hub.hostPause.until)) return false;
  current.hub.hostPause = null;
  current.hub.clockVersion++;
  return true;
}

function changeManualPause(socketId, request, now = Date.now()) {
  const current = findPlayerHub(socketId);
  const hub = current?.hub;
  if (!current?.player.connected || current.player.isBot || hub.id !== request?.hubId || hub.gameNumber !== request.gameNumber ||
      !hub.gameStarted || hub.gameFinished || hub.hostPause || hub.countdownAt || hub.startingRound) return null;
  if (request.action === "pause" && current.player.isHost && !hub.manualPause) {
    hub.manualPause = { startedAt: now };
  } else if (request.action === "resume" && hub.manualPause && hub.manualPause.resumeAt === undefined &&
      (current.player.isHost || now >= hub.manualPause.startedAt + pauseControlMs)) {
    hub.manualPause.resumeAt = now + pauseResumeMs;
  } else return null;
  return hub;
}

function finishManualResume(hub, resumeAt, now = Date.now()) {
  if (hubs.get(hub.id) !== hub || hub.manualPause?.resumeAt !== resumeAt || now < resumeAt) return false;
  delete hub.manualPause;
  hub.clockVersion++;
  return true;
}

function changeHubGame(hub, gameId, defaults) {
  const common = { botDifficulty: hub.botDifficulty ?? defaults.botDifficulty, isUnranked: gameId === "card7" && !hub.tracked || !!hub.isUnranked };
  for (const map of [departedPlayers, publishedVariantRounds, roundSeats, botParticipants, botDifficultyHistory,
    roundBotConfigurations, lastPlayedBotRound]) map.delete(hub);
  for (const key of ["seconds", "card7", "president", "presidentOptions", "roundMembers", "reservedMembers", "countdownAt", "manualPause", "roundRating", "resultsRound", "startingRound", "restartAt",
    "restartVariants", "nextEndThreshold", "nextOptions", "initialCardCounts", "memorizationEndsAt", "gameUiVersion",
    "isUnranked", "isAnonymous", "variants", "botDifficulty", "endThreshold"]) delete hub[key];
  for (const player of hub.players) {
    delete player.zeroScoreRound;
    delete player.rating;
  }
  hub.gameNumber++;
  hub.clockVersion++;
  if (gameId === "president") {
    if (common.botDifficulty === "standard") common.botDifficulty = "expert";
  }
  Object.assign(hub, defaults, common, { gameId, gameStarted: false, gameFinished: false });
}

function startHubGame(socketId, request) {
  const current = findPlayerHub(socketId);
  if (!current?.player.isHost) return { error: "Seul le créateur peut lancer la partie." };
  const { hub } = current;
  if (hub.gameStarted || hub.seatingFriends) return { error: "La partie est déjà lancée ou des joueurs rejoignent le Hub." };
  if (!canDeal(hub.players)) return { error: "Il faut au moins 2 joueurs pour commencer." };

  const { cardCounts, variants, endThreshold } = request ?? {};
  const cardsPerPlayer = hub.variants.sixCards ? 6 : 4;
  const settingsMatch = request?.hubId === hub.id && endThreshold === hub.endThreshold &&
    request.isAnonymous === hub.isAnonymous && request.isUnranked === hub.isUnranked &&
    Object.keys(hub.variants).every((key) => variants?.[key] === hub.variants[key]);
  const present = hub.players.filter(available);
  const countsMatch = cardCounts && typeof cardCounts === "object" && !Array.isArray(cardCounts) &&
    Object.keys(cardCounts).length === present.length &&
    present.every(({ id }) => Object.hasOwn(cardCounts, id) && cardCounts[id] === cardsPerPlayer);
  if (!settingsMatch || !countsMatch) {
    return { error: "La distribution ne correspond plus au Hub. Réessaie de lancer la partie." };
  }

  hub.initialCardCounts = Object.fromEntries(present.map(({ id }) => [id, cardCounts[id]]));
  hub.gameStarted = true;
  hub.gameUiVersion = 2;
  rememberBots(hub);
  botDifficultyHistory.delete(hub);
  rememberBotDifficulty(hub, 1);
  rememberRoundBots(hub, 1);
  return { hub: getPublicHub(hub) };
}

function scheduleFirstRound(hub, now = Date.now()) {
  hub.memorizationEndsAt = now + roundStartMs + dealingMs + memorizationMs;
}

function canRestartHubGame(socketId, request) {
  const current = findPlayerHub(socketId);
  if (!current?.player.isHost || current.hub.id !== request?.hubId) return false;
  const { hub } = current;
  if (["card7", "president"].includes(hub.gameId) || !hub.gameFinished || hub.hostPause || hub.gameNumber !== request.gameNumber || hub.players.some(({ waitingForBot }) => waitingForBot) ||
      !canDeal(hub.players)) return false;

  const endThreshold = request.endThreshold === undefined ? hub.endThreshold : request.endThreshold;
  return endThresholds.includes(endThreshold) &&
    Object.keys(hub.variants).every((key) => typeof request.variants?.[key] === "boolean");
}

function restartHubGame(socketId, request) {
  if (!canRestartHubGame(socketId, request)) return false;
  const { hub } = findPlayerHub(socketId);
  for (const p of hub.players.filter(p => !available(p))) removeSeat(hub, p);
  applyNextOptions(hub);
  hub.variants = Object.fromEntries(Object.keys(hub.variants).map((key) => [key, request.variants[key]]));
  hub.endThreshold = request.endThreshold === undefined ? hub.endThreshold : request.endThreshold;
  delete hub.nextEndThreshold;
  const cardsPerPlayer = hub.variants.sixCards ? 6 : 4;
  hub.initialCardCounts = Object.fromEntries(hub.players.map(({ id }) => [id, cardsPerPlayer]));
  hub.memorizationEndsAt = Date.now() + dealingMs + memorizationMs;
  hub.gameFinished = false;
  delete hub.manualPause;
  delete hub.roundRating;
  delete hub.resultsRound;
  delete hub.startingRound;
  delete hub.restartAt;
  delete hub.restartVariants;
  publishedVariantRounds.delete(hub);
  roundSeats.delete(hub);
  hub.gameNumber++;
  hub.gameUiVersion = 2;
  hub.clockVersion++;
  rememberBots(hub);
  botDifficultyHistory.delete(hub);
  rememberBotDifficulty(hub, 1);
  rememberRoundBots(hub, 1);
  return true;
}

function finishHubGame(socketId, gameNumber) {
  const current = findPlayerHub(socketId);
  if (!current?.player.isHost || !current.hub.gameStarted || current.hub.gameFinished ||
      current.hub.gameNumber !== gameNumber) return false;
  current.hub.gameFinished = true;
  delete current.hub.manualPause;
  return true;
}

function findPeerRoute(socketId, request) {
  const { hubId, recipientId, senderVersion, recipientVersion, negotiationId } = request ?? {};
  if (typeof negotiationId !== "string" || !negotiationId.length || negotiationId.length > 64) return null;
  const current = findPlayerHub(socketId);
  if (!current || current.hub.id !== hubId || current.player.connectionVersion !== senderVersion) return null;
  const sender = current.player;
  const recipient = current.hub.players.find(({ id }) => id === recipientId);
  if (!recipient?.socketId || sender.isHost === recipient.isHost || recipient.connectionVersion !== recipientVersion) return null;
  return {
    socketId: recipient.socketId,
    isHost: sender.isHost,
    signal: { hubId, senderId: sender.id, senderVersion, recipientVersion, negotiationId },
  };
}

function resolvePeerRelay(socketId, request) {
  const { type, sdp } = request?.description ?? {};
  if (typeof sdp !== "string" || sdp.length === 0 || sdp.length > 65_536) return null;
  const route = findPeerRoute(socketId, request);
  if (!route || type !== (route.isHost ? "answer" : "offer")) return null;
  return { socketId: route.socketId, signal: { ...route.signal, description: { type, sdp } } };
}

function resolveEncryptedRelay(socketId, request) {
  const route = findPeerRoute(socketId, request);
  if (!route) return null;
  const { type, publicKey, sequence, ciphertext } = request?.body ?? {};
  let body;
  if (type === (route.isHost ? "answer" : "offer") && typeof publicKey === "string" &&
      /^[A-Za-z0-9+/]{87}=$/.test(publicKey)) {
    body = { type, publicKey };
  } else if (type === "data" && Number.isSafeInteger(sequence) && sequence >= 0 &&
      typeof ciphertext === "string" && ciphertext.length >= 24 && ciphertext.length <= 12_000 &&
      /^[A-Za-z0-9+/]+={0,2}$/.test(ciphertext)) {
    body = { type, sequence, ciphertext };
  } else return null;
  return { socketId: route.socketId, signal: { ...route.signal, body } };
}

module.exports = {
  applyNextOptions, idleDeadline, rememberParticipants, maskCard7, deleteHub,
  changeHubGame,
  guestNameInUse, expiredGuests, withPlayerName, returningPlayer, publishRoundVariants, openRoundResults, toggleRoundOption,
  lockNextRound, cancelNextRound, canContinueAlone,
  findPlayerHub, findAccountHub, getPlayingAccounts, getHub: (id) => hubs.get(id),
  getActiveMatchIds: () => [...hubs.values()].filter((hub) => hub.gameStarted).map((hub) => `${hub.id}:${hub.gameNumber}`),
  getAllHubs, privateHubMembers, getPublicHub, chooseNextThreshold, listHubs: () => hubs.values(),
  createHub, joinHub, undoJoiningSeat, hasRoomForFriend, updateHubSettings,
  startHubGame, scheduleFirstRound, removePlayer, removeSeat,
  disconnectPlayer, resumeHub, completeHostResume, expireHostPause, resolvePeerRelay, changeManualPause, finishManualResume,
  finishHubGame, canRestartHubGame, restartHubGame, resolveEncryptedRelay, getBotDifficultyHistory, getLastRoundBots,
  addHubBot, createHubBot, seatHubBot, removeHubGuest, interruptHub, readHubChat, relayLobbyMessage, relayLobbyTyping, watchLobbyTyping, announceHubEvent,
  announceHubInvitation, drainHubEvents,
  applyRoundRating, nextHumanHost, promoteHost, transferDisconnectedHost, rememberRoundSeats,
};
