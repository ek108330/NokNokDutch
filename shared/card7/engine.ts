import { deck, score, shuffle, type Card } from "./deck.ts";

export function counters() {
  return { chances: 0, sent: 0, received: 0, forced: 0, daring: 0, last: 0, four: 0, survived: 0 };
}

type Player = {
  id: string;
  status: "active" | "stopped" | "out" | "left";
  stats: ReturnType<typeof counters>;
  cards: Card[];
  total: number;
};
type Task = { seat: number; action: "draw" | "stop" | "survived"; forced?: boolean };
type Decision = { seat: number; deadline: number; targetCard?: Card };
type Result = { stats: Player["stats"]; bonus: boolean; id: string; status: Player["status"]; points: number; total: number };
type Settings = { goal: 100 | 200 | 300; seconds: 15 | 30 | 45 | 60 };
export type Game = {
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
type Command = { version: number; playerId: string } & (
  | { action: "draw" | "stop" | "timeout" }
  | { action: "target"; targetId: string }
);

function deal(game: Game, now: number, random: () => number) {
  game.next = game.first;
  for (let offset = game.players.length - 1; offset >= 0; offset--) {
    game.stack.push({ action: "draw", seat: (game.first + offset) % game.players.length });
  }
  resolve(game, now, random);
}

export function start(ids: string[], now: number, random: () => number,
  settings: Settings = { goal: 100, seconds: 30 }): Game {
  if (ids.length < 2 || ids.length > 6 || new Set(ids).size !== ids.length ||
      ids.some(id => !id) || ![100, 200, 300].includes(settings.goal) ||
      ![15, 30, 45, 60].includes(settings.seconds)) throw new Error("Configuration Card7 invalide");
  const game: Game = {
    settings: { ...settings }, players: ids.map(id => ({ id, status: "active", cards: [], total: 0, stats: counters() })),
    stock: shuffle(deck(), random), discard: [], stack: [], first: Math.floor(random() * ids.length),
    next: 0, version: 1, decision: null, history: [], roundWinners: [], winners: [], phase: "playing",
  };
  deal(game, now, random);
  return game;
}

function eligible(game: Game, seat: number, card: Card) {
  return game.players.filter((player, index) => index !== seat && player.status === "active" &&
    (card.kind !== "chance" || !player.cards.some(item => item.kind === "chance")));
}

export function targets(game: Game) {
  const decision = game.decision;
  return decision?.targetCard ? eligible(game, decision.seat, decision.targetCard).map(player => player.id) : [];
}

function assign(game: Game, card: Card, seat: number) {
  if (card.kind === "last" || card.kind === "four") {
    game.discard.push(card);
    // Resolve nested cards before continuing the suspended sequence.
    game.stack.push({ seat, action: card.kind === "last" ? "stop" : "survived" });
    const count = card.kind === "last" ? 1 : 4;
    for (let i = 0; i < count; i++) game.stack.push({ seat, action: "draw", forced: true });
  } else {
    if (card.kind !== "chance") game.players[seat].stats.received++;
    game.players[seat].cards.push(card);
  }
}

function finishRound(game: Game) {
  game.stack = [];
  game.decision = null;
  const results = game.players.map(player => {
    const { points, bonus } = score(player.cards, player.status === "out" || player.status === "left");
    player.total += points;
    return { stats: player.stats, bonus: !!bonus, id: player.id, status: player.status, points, total: player.total };
  });
  game.history.push(results);
  const remaining = results.filter(result => result.status !== "left");
  const survivors = remaining.filter(result => result.status !== "out");
  const bestRound = Math.max(...survivors.map(result => result.points));
  game.roundWinners = survivors.filter(result => result.points === bestRound).map(result => result.id);
  const best = Math.max(...remaining.map(result => result.total));
  game.phase = best >= game.settings.goal ? "finished" : "results";
  if (game.phase === "finished") game.winners = remaining.filter(result => result.total === best).map(result => result.id);
}

function receive(game: Game, seat: number, card: Card, deadline: number) {
  const player = game.players[seat];
  const chance = player.cards.find(item => item.kind === "chance");
  if (card.kind === "number") {
    const duplicate = player.cards.find(item => item.kind === "number" && item.value === card.value);
    if (!duplicate) {
      player.cards.push(card);
      if (score(player.cards).bonus) finishRound(game);
    } else if (chance) {
      player.stats.chances++;
      player.cards = player.cards.filter(item => item !== duplicate && item !== chance);
      game.discard.push(duplicate, card, chance);
    } else {
      game.discard.push(card);
      player.status = "out";
    }
  } else if (card.kind === "chance" && !chance) player.cards.push(card);
  else if (eligible(game, seat, card).length) game.decision = { seat, deadline, targetCard: card };
  else game.discard.push(card);
}

function resolve(game: Game, now: number, random: () => number) {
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
      if (player.status === "active") player.stats.survived++;
      continue;
    }
    if (player.status !== "active") continue;
    if (task.forced) player.stats.forced++;
    if (task.action === "stop") {
      player.status = "stopped";
      continue;
    }
    if (!game.stock.length) {
      game.stock = shuffle(game.discard, random);
      game.discard = [];
    }
    const card = game.stock.pop();
    if (!card) throw new Error("Pioche Card7 épuisée");
    receive(game, task.seat, card, deadline);
  }
}

// Only the authoritative clock may issue timeout commands.
export function play(game: Game, command: Command, now: number, random: () => number): boolean {
  const decision = game.decision;
  if (!decision || game.phase !== "playing" || game.version !== command.version ||
      game.players[decision.seat].id !== command.playerId ||
      (command.action === "timeout") !== (now >= decision.deadline)) return false;
  const { targetCard, seat } = decision;
  if (targetCard) {
    const options = targets(game);
    if (command.action !== "target" && command.action !== "timeout") return false;
    const id = command.action === "target" ? command.targetId : options[Math.floor(random() * options.length)];
    if (!options.includes(id)) return false;
    const stats = game.players[seat].stats;
    if (targetCard.kind === "four" || targetCard.kind === "last") stats[targetCard.kind]++;
    if (targetCard.kind === "minus" || targetCard.kind === "half") stats.sent++;
    assign(game, targetCard, game.players.findIndex(player => player.id === id));
  } else {
    if (!["draw", "stop", "timeout"].includes(command.action)) return false;
    if (command.action === "draw" && game.players[seat].cards.filter(card => card.kind === "number").length === 6) {
      game.players[seat].stats.daring++;
    }
    game.stack.push({ seat, action: command.action === "draw" ? "draw" : "stop" });
  }
  game.version++;
  game.decision = null;
  resolve(game, now, random);
  return true;
}

export function leave(game: Game, id: string, now: number, random: () => number) {
  const player = game.players.find(item => item.id === id);
  if (!player || player.status === "left" || game.phase === "finished" || game.phase === "abandoned") return false;
  player.status = "left";
  game.version++;
  const abandoned = game.players.filter(item => item.status !== "left").length < 2;
  const decision = game.decision;
  if (decision && (abandoned || game.players[decision.seat] === player || (decision.targetCard && !targets(game).length))) {
    if (decision.targetCard) game.discard.push(decision.targetCard);
    game.decision = null;
  }
  if (abandoned) {
    game.phase = "abandoned";
    game.stack = [];
  } else resolve(game, now, random);
  return true;
}

export function nextRound(game: Game, now: number, random: () => number, arrivals: string[] = []) {
  if (game.phase !== "results") return false;
  const seats = game.players.filter(player => player.status !== "left");
  if (seats.length + arrivals.length > 6 || new Set(arrivals).size !== arrivals.length ||
      arrivals.some(id => !id || seats.some(player => player.id === id))) return false;
  do { game.first = (game.first + 1) % game.players.length; }
  while (game.players[game.first].status === "left");
  game.first = seats.indexOf(game.players[game.first]);
  for (const player of game.players) {
    game.discard.push(...player.cards);
    player.cards = [];
    player.stats = counters();
    player.status = "active";
  }
  game.players = seats;
  for (const id of arrivals) seats.push({ id, status: "active", cards: [], total: 0, stats: counters() });
  game.phase = "playing";
  game.roundWinners = [];
  game.version++;
  deal(game, now, random);
  return true;
}
