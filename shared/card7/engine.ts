import { deck, score, shuffle, type Card } from "./deck.ts";

export function counters() {
  return { chances: 0, sent: 0, received: 0, forced: 0, daring: 0, last: 0, four: 0, survived: 0,
    eliminations: 0, malusPoints: 0, trio: 0, forcedSeven: 0 };
}

type Player = {
  id: string;
  status: "active" | "stopped" | "out" | "left";
  stats: ReturnType<typeof counters>;
  cards: Card[];
  eliminationCard?: Extract<Card, { kind: "number" }>;
  voluntary?: boolean;
  hadChance?: boolean;
  attacks?: string[];
  drawn?: boolean;
  total: number;
};
export type Move = {
  source?: string;
  kind: "deal" | "draw" | "reveal" | "assign" | "discard" | "erase" | "save" | "out" | "seven" | "straight" | "swap";
  player: string;
  card: Card;
};
type Task = { seat: number; action: "draw" | "stop" | "survived"; forced?: boolean; initial?: boolean; deferred?: Card[]; effect?: { player: string; card: Card; source?: number } };
type Decision = { seat: number; deadline: number; forced?: boolean; selfOnly?: boolean; targetCard?: Card };
type Result = { six?: boolean; voluntary?: boolean; stats: Player["stats"]; bonus: boolean; id: string; status: Player["status"]; points: number; total: number;
  straight?: boolean; lost?: number; attacks?: string[]; elapsed?: number; hadChance?: boolean; bonusPoints?: number };
export const goals = [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000] as const;
type Settings = { goal: typeof goals[number]; seconds: 15 | 30 | 45 | 60 };
export type Game = {
  selection?: number;
  selectedAt?: number;
  visits?: Record<string, number>;
  reserved?: Record<string, number>;
  departed?: Record<string, number>;
  roundStarted?: number;
  deckOffset?: number;
  panelUntil?: number;
  motion?: { at: number; moves: Move[] };
  settings: Settings;
  players: Player[];
  stock: Card[];
  discard: Card[];
  stack: Task[];
  first: number;
  next: number;
  version: number;
  decision: Decision | null;
  history: Result[][];
  roundWinners: string[];
  winners: string[];
  phase: "playing" | "results" | "finished" | "abandoned";
};
export type Swap = { targetId: string; give: number; take: number };
type Command = { version: number; playerId: string } & (
  | { action: "draw" | "stop" | "timeout" }
  | { action: "target"; targetId: string; cardId?: number }
  | ({ action: "swap" } & Swap)
);

function deal(game: Game, now: number, random: () => number) {
  shuffle(game.players, random);
  game.first = Math.floor(random() * game.players.length);
  game.roundStarted = now;
  game.next = game.first;
  resolve(game, now, random);
}

export function start(ids: string[], now: number, random: () => number,
  settings: Settings = { goal: 200, seconds: 30 }): Game {
  if (ids.length < 2 || ids.length > 6 || new Set(ids).size !== ids.length ||
      ids.some(id => !id) || !goals.includes(settings.goal) ||
      ![15, 30, 45, 60].includes(settings.seconds)) throw new Error("Configuration Card7 invalide");
  const game: Game = {
    motion: { at: now, moves: [] }, settings: { ...settings }, players: ids.map(id => ({ id, status: "active", drawn: false, cards: [], total: 0, stats: counters() })),
    stock: shuffle(deck(), random), discard: [], stack: [], first: 0,
    next: 0, version: 1, decision: null, history: [], roundWinners: [], winners: [], phase: "playing",
  };
  deal(game, now, random);
  return game;
}

function eligible(game: Game, seat: number, card: Card, selfOnly = false) {
  if (card.kind === "erase") {
    return game.players.filter((p, i) => (!selfOnly || i === seat) && p.status === "active" && p.cards.some(c => c.kind === "number"));
  }
  if (card.kind === "swap") {
    if (!game.players[seat].cards.some(c => c.kind === "number")) return [];
    return game.players.filter((p, i) => i !== seat && p.status === "active" && p.cards.some(c => c.kind === "number"));
  }
  return game.players.filter((player, index) => player.status === "active" &&
    (card.kind !== "chance" || (index !== seat && !player.cards.some(item => item.kind === "chance"))));
}

export function swaps(game: Game): Swap[] {
  const d = game.decision;
  if (d?.targetCard?.kind !== "swap") return [];
  const own = game.players[d.seat].cards.filter(c => c.kind === "number");
  return eligible(game, d.seat, d.targetCard).flatMap(p =>
    p.cards.filter(c => c.kind === "number").flatMap(take =>
      own.map(give => ({ targetId: p.id, give: give.id, take: take.id }))));
}

export function targets(game: Game) {
  const decision = game.decision;
  return decision?.targetCard ? eligible(game, decision.seat, decision.targetCard, decision.selfOnly).map(player => player.id) : [];
}

export function erasures(game: Game) {
  const d = game.decision;
  if (d?.targetCard?.kind !== "erase") return [];
  return eligible(game, d.seat, d.targetCard, d.selfOnly).flatMap(player =>
    player.cards.filter(c => c.kind === "number").map(card => ({ player, card })));
}

export const panelMs = 2000;
export const sevenMs = 2400;
export const staggerMs = 570;

export function showsPanel(move: Move) {
  return move.kind === "erase" || move.kind === "out" || move.kind === "seven" || move.kind === "straight" ||
    (move.kind !== "discard" && ["chance", "last", "four", "swap", "erase"].includes(move.card.kind));
}

export function botDelay(game: Game, now: number) {
  return Math.max(1100, (game.panelUntil ?? 0) - now);
}

function recordMove(game: Game, event: Move) {
  if (!game.motion) return;
  game.motion.moves.push(event);
  if (showsPanel(event)) game.panelUntil = game.motion.at + panelMs;
}

function move(game: Game, kind: Move["kind"], seat: number, card: Card) {
  recordMove(game, { kind, player: game.players[seat].id, card });
}

function assign(game: Game, card: Card, seat: number, source: number) {
  const stats = game.players[source].stats;
  if (source !== seat && card.kind !== "chance") (game.players[source].attacks ??= []).push(game.players[seat].id);
  if (source !== seat) {
    if (card.kind === "four" || card.kind === "last") stats[card.kind]++;
    if (card.kind === "minus") stats.malusPoints += card.value;
  }
  if (card.kind === "minus" || card.kind === "half") stats.sent++;
  recordMove(game, { kind: "assign", player: game.players[seat].id, source: game.players[source].id, card });
  if (card.kind === "last" || card.kind === "four") {
    move(game, "discard", seat, card);
    game.discard.push(card);
    // The marker stays below the forced draws and owns their deferred actions.
    const effect = { player: game.players[seat].id, card, source };
    game.stack.push({ seat, effect, action: card.kind === "last" ? "stop" : "survived" });
    const count = card.kind === "last" ? 1 : 4;
    for (let i = 0; i < count; i++) game.stack.push({ seat, action: "draw", forced: true, effect });
  } else {
    if (card.kind !== "chance") game.players[seat].stats.received++;
    else game.players[seat].hadChance = true;
    game.players[seat].cards.push(card);
  }
}

function clearStack(game: Game) {
  for (const task of game.stack) if (task.deferred) game.discard.push(...task.deferred);
  game.stack = [];
}

function announceStraight(game: Game, seat: number) {
  const { cards } = game.players[seat];
  if (score(cards).straight) move(game, "straight", seat, cards.find(card => card.kind === "number")!);
}

function finishRound(game: Game) {
  clearStack(game);
  game.decision = null;
  const results = game.players.map(player => {
    const hadChance = !!player.hadChance || player.stats.chances > 0 || player.cards.some(c => c.kind === "chance");
    const { points, bonus, straight } = score(player.cards, player.status === "out" || player.status === "left", player.status === "stopped", hadChance);
    player.total += points;
    return { voluntary: !!player.voluntary, six: player.status === "stopped" && player.cards.filter(c => c.kind === "number").length === 6,
      straight, lost: player.status === "out" ? score(player.cards).points : 0, attacks: player.attacks,
      elapsed: Math.max(0, (game.motion?.at ?? 0) - (game.roundStarted ?? game.motion?.at ?? 0)),
      stats: player.stats, hadChance, bonusPoints: bonus, bonus: !!bonus, id: player.id, status: player.status, points, total: player.total };
  });
  game.history.push(results);
  const survivors = results.filter(result => result.status !== "out" && result.status !== "left");
  const bestRound = Math.max(...survivors.map(result => result.points));
  game.roundWinners = survivors.filter(result => result.points === bestRound).map(result => result.id);
  const eligible = [...results, ...Object.entries(game.reserved ?? {}).map(([id,total]) => ({ id, total }))];
  const best = Math.max(...eligible.map(result => result.total));
  game.phase = results.some(row => row.total >= game.settings.goal) ? "finished" : "results";
  if (game.phase === "finished") game.winners = eligible.filter(result => result.total === best).map(result => result.id);
}

function receiveNumber(game: Game, seat: number, card: Extract<Card, { kind: "number" }>, source?: number, forced = false) {
  const player = game.players[seat];
  const chance = player.cards.find(item => item.kind === "chance");
  const duplicate = player.cards.find(item => item.kind === "number" && item.value === card.value);
  if (!duplicate) {
    player.cards.push(card);
    if (card.value >= 10 && [10, 11, 12].every(n => player.cards.some(c => c.kind === "number" && c.value === n))) {
      player.stats.trio = 1;
    }
    if (score(player.cards).bonus) {
      if (forced) player.stats.forcedSeven = 1;
      move(game, "seven", seat, card);
      announceStraight(game, seat);
      finishRound(game);
    }
  } else if (chance) {
    move(game, "save", seat, chance);
    for (const spent of [duplicate, card, chance]) move(game, "discard", seat, spent);
    player.stats.chances++;
    player.cards = player.cards.filter(item => item !== duplicate && item !== chance);
    game.discard.push(duplicate, card, chance);
  } else {
    player.eliminationCard = card;
    if (source !== undefined && source !== seat) game.players[source].stats.eliminations++;
    move(game, "out", seat, card);
    player.status = "out";
  }
}

function exchange(game: Game, seat: number, swap: Card, choice: Swap) {
  const other = game.players.findIndex(p => p.id === choice.targetId);
  const a = game.players[seat], b = game.players[other];
  const give = a.cards.find(c => c.id === choice.give);
  const take = b.cards.find(c => c.id === choice.take);
  if (give?.kind !== "number" || take?.kind !== "number") return;
  // Remove both cards before testing either incoming number for duplicates.
  a.cards.splice(a.cards.indexOf(give), 1);
  b.cards.splice(b.cards.indexOf(take), 1);
  (a.attacks ??= []).push(b.id);
  recordMove(game, { kind: "swap", source: a.id, player: b.id, card: give });
  recordMove(game, { kind: "swap", source: b.id, player: a.id, card: take });
  receiveNumber(game, seat, take);
  receiveNumber(game, other, give, seat);
  game.discard.push(swap);
  move(game, "discard", seat, swap);
}

function receive(game: Game, seat: number, card: Card, deadline: number, initial: boolean, effect?: Task["effect"]) {
  const series = effect?.card;
  const player = game.players[seat];
  player.drawn = true;
  const reveal = card.kind !== "number" && (card.kind !== "chance" || player.cards.some(item => item.kind === "chance"));
  move(game, reveal ? "reveal" : initial ? "deal" : "draw", seat, card);
  if (card.kind === "number") {
    receiveNumber(game, seat, card, effect?.source, !!effect);
  } else if (card.kind === "chance" && !player.cards.some(c => c.kind === "chance")) {
    player.hadChance = true;
    player.cards.push(card);
  } else if (series?.kind === "four" && (card.kind === "erase" || card.kind === "four" || card.kind === "last" || card.kind === "swap")) {
    const marker = game.stack.findLast(t => t.action === "survived" && t.effect?.card.id === series.id)!;
    (marker.deferred ??= []).push(card);
  } else resolveTarget(game, seat, card, deadline);
}

function resolveTarget(game: Game, seat: number, card: Card, deadline: number, selfOnly = false) {
  const player = game.players[seat];
  if (!["chance", "swap", "erase"].includes(card.kind) && !game.players.some(p => p !== player && p.status === "active")) assign(game, card, seat, seat);
  else if (eligible(game, seat, card, selfOnly).length) game.decision = { seat, deadline, targetCard: card, selfOnly };
  else {
    move(game, "discard", seat, card);
    game.discard.push(card);
  }
}

function refill(game: Game, random: () => number) {
  // Copies from a new pack must remain distinct from all cards still on the table.
  const cards = deck();
  const offset = (game.deckOffset ?? 0) + cards.length;
  game.deckOffset = offset;
  for (const card of cards) card.id += offset;
  game.stock = shuffle(cards, random);
}

function resolve(game: Game, now: number, random: () => number) {
  if (![15, 30, 45, 60].includes(game.settings.seconds)) game.settings.seconds = 30;
  const deadline = now + game.settings.seconds * 1000;
  while (game.phase === "playing" && !game.decision) {
    if (!game.players.some(player => player.status === "active")) return finishRound(game);
    const task = game.stack.pop();
    if (!task) {
      while (game.players[game.next].status !== "active") game.next = (game.next + 1) % game.players.length;
      game.decision = { seat: game.next, deadline };
      game.next = (game.next + 1) % game.players.length;
      return;
    }
    const player = game.players[task.seat];
    if (task.action === "survived") {
      if (player.status !== "active") {
        if (task.deferred) game.discard.push(...task.deferred);
      } else if (task.deferred?.length) {
        const card = task.deferred.shift()!;
        game.stack.push(task);
        resolveTarget(game, task.seat, card, deadline, card.kind === "erase");
      } else player.stats.survived++;
      continue;
    }
    if (player.status !== "active") continue;
    if (task.forced) {
      // Leave this draw on top until the player acts or the clock expires.
      game.stack.push(task);
      game.decision = { seat: task.seat, deadline, forced: true };
      return;
    }
    if (task.action === "stop") {
      player.status = "stopped";
      announceStraight(game, task.seat);
      continue;
    }
    if (!game.stock.length) refill(game, random);
    const card = game.stock.pop()!;
    if (!game.stock.length) refill(game, random);
    receive(game, task.seat, card, deadline, !!task.initial, task.effect);
  }
}

// Only the authoritative clock may issue timeout commands.
export function play(game: Game, command: Command, now: number, random: () => number, selected?: number): boolean {
  const decision = game.decision;
  if (!decision || game.phase !== "playing" || game.version !== command.version ||
      game.players[decision.seat].id !== command.playerId ||
      (command.action === "timeout") !== (now >= decision.deadline)) return false;
  const { targetCard, seat } = decision;
  if (targetCard?.kind === "swap") {
    const pairs = swaps(game);
    const matching = pairs.filter(c => c.give === selected || c.take === selected);
    const choices = command.action === "timeout" && matching.length ? matching : pairs;
    const swap = command.action === "timeout" ? choices[Math.floor(random() * choices.length)] :
      command.action === "swap" && choices.find(c => c.targetId === command.targetId && c.give === command.give && c.take === command.take);
    if (!swap) return false;
    game.motion = { at: now, moves: [] };
    exchange(game, seat, targetCard, swap);
  } else if (targetCard?.kind === "erase") {
    const choices = erasures(game);
    const choice = command.action === "timeout" ? choices[Math.floor(random() * choices.length)] :
      command.action === "target" && choices.find(c => c.player.id === command.targetId && c.card.id === command.cardId);
    if (!choice) return false;
    const { player, card } = choice;
    const source = game.players[seat];
    if (source !== player) (source.attacks ??= []).push(player.id);
    player.cards.splice(player.cards.indexOf(card), 1);
    game.discard.push(targetCard, card);
    game.motion = { at: now, moves: [] };
    move(game, "discard", seat, targetCard);
    recordMove(game, { kind: "erase", source: source.id, player: player.id, card });
  } else if (targetCard) {
    const options = targets(game);
    if (command.action !== "target" && command.action !== "timeout") return false;
    const id = command.action === "target" ? command.targetId : options[Math.floor(random() * options.length)];
    if (!options.includes(id)) return false;
    game.motion = { at: now, moves: [] };
    assign(game, targetCard, game.players.findIndex(player => player.id === id), seat);
  } else {
    if (!["draw", "stop", "timeout"].includes(command.action)) return false;
    if (decision.forced && command.action === "stop") return false;
    const forcedDraw = decision.forced ? game.stack.pop() : undefined;
    if (forcedDraw) game.players[seat].stats.forced++;
    if (command.action === "stop") {
      if (game.players[seat].drawn === false) return false;
      game.players[seat].voluntary = true;
    }
    game.motion = { at: now, moves: [] };
    if (!decision.forced && command.action === "draw" && game.players[seat].cards.filter(card => card.kind === "number").length === 6) {
      game.players[seat].stats.daring++;
    }
    game.stack.push({ seat, effect: forcedDraw?.effect, action: decision.forced || command.action === "draw" ? "draw" : "stop" });
  }
  game.version++;
  game.decision = null;
  resolve(game, now, random);
  return true;
}

export function leave(game: Game, id: string, now: number, random: () => number, allowSolo = false) {
  const player = game.players.find(item => item.id === id);
  if (!player || player.status === "left" || game.phase === "finished" || game.phase === "abandoned") return false;
  if (game.phase === "results") {
    player.status = "left";
    return true;
  }
  // A stopped or eliminated hand is already final.
  if (player.status !== "active") return false;
  game.motion = { at: now, moves: [] };
  player.status = "left";
  game.stack = game.stack.filter(task => {
    if (game.players[task.seat] !== player) return true;
    if (task.deferred) game.discard.push(...task.deferred);
    return false;
  });
  game.version++;
  const abandoned = !allowSolo && game.players.filter(item => item.status !== "left").length < 2;
  const decision = game.decision;
  if (decision && (abandoned || game.players[decision.seat] === player || (decision.targetCard && !targets(game).length))) {
    if (decision.targetCard) {
      move(game, "discard", decision.seat, decision.targetCard);
      game.discard.push(decision.targetCard);
    }
    game.decision = null;
  }
  if (!abandoned && game.decision?.targetCard && !["chance", "swap", "erase"].includes(game.decision.targetCard.kind) &&
      game.players.filter(p => p.status === "active").length === 1) {
    const { targetCard, seat } = game.decision;
    game.decision = null;
    assign(game, targetCard, seat, seat);
  }
  if (abandoned) {
    game.phase = "abandoned";
    clearStack(game);
  } else resolve(game, now, random);
  return true;
}

export function nextRound(game: Game, now: number, random: () => number, arrivals: string[] = [], totals?: Map<string, number>) {
  if (game.phase !== "results") return false;
  const seats = game.players.filter(player => player.status !== "left" && (!totals || totals.has(player.id)));
  if (seats.length + arrivals.length < 2 || seats.length + arrivals.length > 6 || new Set(arrivals).size !== arrivals.length ||
      arrivals.some(id => !id || seats.some(player => player.id === id))) return false;
  game.motion = { at: now, moves: [] };
  for (const player of game.players) {
    player.cards = [];
    delete player.eliminationCard;
    delete player.attacks;
    delete player.hadChance;
    player.drawn = player.voluntary = false;
    player.stats = counters();
    player.status = "active";
  }
  game.stock = shuffle(deck(), random);
  game.discard = [];
  delete game.deckOffset;
  delete game.panelUntil;
  game.players = seats;
  const initial = seats.length ? Math.min(...seats.map(p => p.total)) : 0;
  for (const id of arrivals) seats.push({ id, status: "active", drawn: false, cards: [], total: totals?.get(id) ?? initial, stats: counters() });
  if (totals) for (const seat of seats) seat.total = totals.get(seat.id)!;
  game.phase = "playing";
  game.roundWinners = [];
  game.version++;
  deal(game, now, random);
  return true;
}
