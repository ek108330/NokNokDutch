const { randomInt } = require("node:crypto");
const { transferStepMs, closer, giftValue, joker, legal, moves, ordered, rank, roleAt, strength } = require("../shared/president.ts");

const BOT_TURN_MS = 1000;

function shuffle(items, random) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function table() {
  return { round: 0, version: 0, results: [], history: [], totals: new Map(), absences: new Map(), idle: new Map() };
}

function positions(game, players) {
  const ids = players.map(p => p.id);
  const old = game.results;
  for (const row of old) if (!ids.includes(row.id) && row.role >= 3)
    game.absences.set(row.id, { role: row.role, round: game.round });
  const retained = old.filter(r => ids.includes(r.id)).map(r => r.id);
  const roles = new Map(retained.map((id, i) => [id, roleAt(i, retained.length)]));
  for (const id of ids) {
    const back = game.absences.get(id);
    game.absences.delete(id);
    if (!back || game.round - back.round > 2 || roles.has(id)) continue;
    const displaced = retained.findIndex(pid => roles.get(pid) === back.role);
    if (back.role === 4) retained.push(id);
    else retained.splice(displaced < 0 ? Math.max(0, retained.length - 1) : displaced, 0, id);
    retained.forEach((pid, i) => roles.set(pid, roleAt(i, retained.length)));
  }
  for (const [id, entry] of game.absences) if (game.round - entry.round > 2) game.absences.delete(id);
  return roles;
}

function deal(game, players, options, difficulty, now = Date.now(), random = randomInt) {
  const roles = positions(game, players);
  const deck = [];
  for (let d = 0; d < (options.doubleDeck ? 2 : 1); d++)
    for (let i = 0; i < (options.jokers ? 54 : 52); i++) deck.push(54 * d + i);
  shuffle(deck, random);
  const size = Math.floor(deck.length / players.length);
  const seats = shuffle([...players], random).map(({ id, pseudo, isBot }, i) => ({
    id, name: pseudo, isBot, role: game.round ? roles.get(id) ?? 2 : undefined,
    hand: ordered(deck.slice(i * size, (i + 1) * size)), counts: Array(15).fill(0), plays: 0, series: 0,
  }));
  const last = seats.findIndex(p => p.role === 4);
  const dealer = last < 0 ? random(seats.length) : last;
  Object.assign(game, { seats, round: game.round + 1, phase: "play", reversed: false, skipped: false,
    dealer, turn: last < 0 ? (dealer + 1) % seats.length : last, pile: [], closed: undefined, finishers: [], penalties: [],
    receivedUntil: undefined, interactions: [], transfers: [], difficulty, revolution: options.doubleDeck ? 8 : 4, results: [] });
  if (options.exchanges && roles.size >= 2) {
    for (const role of [0, 1]) {
      const high = seats.find(p => p.role === role);
      const low = seats.find(p => p.role === 4 - role);
      if (!high || !low) continue;
      const count = role === 0 && roles.size >= 4 ? 2 : 1;
      game.transfers.push({ from: high.id, to: low.id, count }, { from: low.id, to: high.id, count });
      low.given = low.hand.slice(0, count);
      if (high.isBot) high.given = botGift(high.hand, count, difficulty);
    }
    if (game.transfers.length) game.phase = "exchange";
  }
  arm(game, now);
}

const get = (g, id) => g.seats.find(p => p.id === id);
const choices = g => moves(g.seats[g.turn].hand, g.pile.at(-1), g.reversed, g.skipped);

function arm(g, now) {
  g.version++;
  g.started = now;
  g.deadline = 0;
  if (g.phase === "exchange") {
    const ready = g.transfers.every(t => get(g, t.from).given);
    g.deadline = now + (ready ? 3000 : 30000);
  } else if (g.phase === "transfer") g.deadline = now + transferStepMs * g.transfers.length / 2;
  else if (g.phase === "play") {
    const p = g.seats[g.turn];
    const seconds = [30, 20, 10, 5][g.idle.get(p.id) ?? 0];
    const delay = p.isBot ? BOT_TURN_MS : g.skipped ? 5000 : !choices(g).length ? 3000 : seconds * 1000;
    g.deadline = now + delay;
  }
}

function transfer(g) {
  for (const t of g.transfers) {
    const p = get(g, t.from);
    p.given ??= p.hand.slice(-t.count);
    get(g, t.to).received = p.given;
    if (p.role < 2) g.interactions.push({ type: "Échange", from:p.name, to:get(g,t.to).name });
  }
  for (const p of g.seats) if (p.given) p.hand = ordered(p.hand.filter(c => !p.given.includes(c)).concat(p.received));
  g.phase = "transfer";
}

function finish(g) {
  const order = [...g.finishers, ...g.seats.filter(p => p.hand.length), ...g.penalties];
  g.phase = "results";
  g.results = order.map((p, i) => {
    const role = roleAt(i, order.length);
    const score = order.length - i - 1 + Number(i === 0);
    const totals = g.totals.get(p.id) ?? { total: 0, wins: 0, streak: 0 };
    totals.total += score;
    totals.wins += Number(role === 0);
    const consecutive = totals.round === g.round - 1;
    totals.streak = role === 0 && order.length >= 4 ? (consecutive ? totals.streak : 0) + 1 : 0;
    p.counts[role]++;
    p.counts[5]++;
    if (consecutive && role === 0 && totals.role === 4 && order.length >= 4) p.counts[11]++;
    if (consecutive && role === 4 && totals.role === 0) p.counts[12]++;
    if (totals.streak && totals.streak % 5 === 0) p.counts[14]++;
    g.totals.set(p.id, { ...totals, role, round: g.round });
    return { id: p.id, name: p.name, role, score, total: totals.total, wins: totals.wins, penalty: g.penalties.includes(p) };
  });
  g.history = [g.results, ...g.history].slice(0, 30);
}

function next(g, start, eligible) {
  for (let i = 1; i <= g.seats.length; i++) {
    const j = (start + i) % g.seats.length;
    if (eligible(g.seats[j])) return j;
  }
  return -1;
}

function closeSeries(g) {
  const winner = get(g, g.pile.at(-1).id);
  winner.series++;
  g.seats.forEach(p => { p.passed = false; });
  g.turn = g.seats.indexOf(winner);
  if (!winner.hand.length) g.turn = next(g, g.turn, p => p.hand.length);
  g.closed = g.pile.at(-1);
  g.pile = [];
  g.skipped = false;
}

function advance(g, equal) {
  const index = next(g, g.turn, p => p.hand.length && !p.passed);
  if (index < 0) return closeSeries(g);
  g.skipped = equal && index !== g.turn;
  if (g.skipped) {
    g.seats[g.turn].counts[8]++;
    g.interactions.push({ type: "Saut", from:g.seats[g.turn].name, to:g.seats[index].name });
  }
  g.turn = index;
}

function play(g, p, move) {
  const previous = g.pile.at(-1);
  if (!legal(move, previous, g.reversed, g.skipped)) return false;
  const { cards, value } = move;
  if (g.skipped) {
    p.counts[9]++;
    g.interactions.push({ type: "Contre", from:p.name, to:get(g,previous.id).name });
  }
  const flip = cards.length === g.revolution;
  if (flip) {
    g.reversed = !g.reversed;
    p.counts[g.reversed ? 6 : 7]++;
  }
  const closing = value === closer(g.reversed);
  if (closing && value === 12) p.counts[10]++;
  p.plays++;
  delete g.closed;
  p.hand = p.hand.filter(c => !cards.includes(c));
  g.pile = [...g.pile.slice(-1), { id: p.id, cards, value }];
  if (!p.hand.length) {
    if (flip && !closing) p.counts[13]++;
    (closing ? g.penalties : g.finishers).push(p);
  }
  if (g.finishers.length + g.penalties.length === g.seats.length - 1) {
    p.series++;
    finish(g);
  } else if (closing) closeSeries(g);
  else advance(g, previous?.value === value);
  return true;
}

function act(g, id, action, now = Date.now(), automatic = false) {
  const p = get(g, id);
  if (!p || !action || (!automatic && now >= g.deadline)) return false;
  const validCards = Array.isArray(action.cards) && action.cards.length <= p.hand.length &&
    new Set(action.cards).size === action.cards.length && action.cards.every(c => p.hand.includes(c));
  if (g.phase === "exchange") {
    const t = g.transfers.find(t => t.from === id);
    if (action.type !== "give" || !t || p.given || !validCards || action.cards.length !== t.count) return false;
    p.given = action.cards;
    if (g.transfers.every(t => get(g, t.from).given)) transfer(g);
    else {
      g.version++;
      return true;
    }
  } else if (g.phase === "play" && g.seats[g.turn] === p) {
    if (action.type === "pass" && g.pile.length) {
      if (!g.skipped) p.passed = true;
      advance(g, false);
    } else if (action.type !== "play" || !validCards || !play(g, p, action)) return false;
  } else return false;
  if (!automatic) g.idle.delete(id);
  arm(g, now);
  return true;
}

function expire(g, now = Date.now()) {
  if (!g.deadline || now < g.deadline) return false;
  if (g.phase === "exchange") transfer(g);
  else if (g.phase === "transfer") {
    g.phase = "play";
    g.receivedUntil = now + 5000;
    for (const p of g.seats) delete p.given;
    g.transfers = [];
  } else {
    const p = g.seats[g.turn];
    const available = choices(g);
    if (!p.isBot && !g.skipped && available.length) g.idle.set(p.id, Math.min(3, (g.idle.get(p.id) ?? 0) + 1));
    const move = p.isBot ? botPlay(g, available) : g.pile.length ? null : lowest(p.hand, g.reversed);
    return act(g, p.id, move ? { ...move, type: "play" } : { type: "pass" }, now, true);
  }
  arm(g, now);
  return true;
}

function lowest(hand, reversed) {
  const natural = hand.filter(c => !joker(c));
  if (!natural.length) return { cards: hand, value: reversed ? 12 : 0 };
  const value = rank(reversed ? natural[0] : natural.at(-1));
  return { value, cards: hand.filter(c => rank(c) === value) };
}

function botGift(hand, count, level) {
  const weight = c => {
    const copies = hand.filter(x => rank(x) === rank(c)).length;
    if (level === "beginner") return 0;
    if (level === "easy") return giftValue(c);
    return giftValue(c) + (copies - 1) * (level === "standard-v2" ? 2 : 5) + Number(joker(c)) * 6;
  };
  return (level === "beginner" ? shuffle([...hand], randomInt) : [...hand].sort((a,b) => weight(a) - weight(b))).slice(0, count);
}

function botPlay(g, available) {
  if (!available.length) return null;
  if (g.difficulty === "beginner") return available[randomInt(available.length)];
  const p = g.seats[g.turn];
  const smart = g.difficulty !== "easy";
  const expert = g.difficulty === "expert" || g.difficulty === "standard";
  const danger = g.seats.some(other => other !== p && !other.passed && other.hand.length && other.hand.length <= 2);
  const score = ({ cards, value }) => {
    const power = strength(value, g.reversed);
    const flip = cards.length === g.revolution;
    const closes = value === closer(flip ? !g.reversed : g.reversed);
    if (p.hand.length === cards.length) return closes ? -100 : 1000;
    const split = p.hand.some(c => rank(c) === value && !cards.includes(c));
    const control = expert && (danger || p.hand.length <= 5);
    return (control ? power : -power) + cards.length * (smart ? 5 : 1) -
      (smart && split ? 7 : 0) - cards.filter(joker).length * (control ? 1 : 4) +
      (expert && flip ? p.hand.filter(c => strength(rank(c), g.reversed) < 6).length - 4 : 0);
  };
  const best = available.reduce((a,b) => score(b) > score(a) ? b : a);
  if (expert && !danger && g.pile.length && p.hand.length > 5 && score(best) < -7 &&
      g.seats.some(o => o !== p && !o.passed && o.hand.length)) return null;
  return best;
}

function view(g) {
  const { version, round, phase, pile, reversed, skipped, deadline, results, history, saving, saveError } = g;
  return { version, round, phase, pile, closed: g.closed, started: g.started, receivedUntil: g.receivedUntil, reversed, skipped, deadline, results, history, saving, saveError,
    turn: phase === "play" ? g.seats[g.turn].id : undefined,
    players: g.seats.map(p => ({ id: p.id, role: p.role, count: p.hand.length, passed: !!p.passed })),
    transfers: g.transfers.map(t => ({ ...t, ready: !!get(g, t.from).given })) };
}

module.exports = { table, deal, act, expire, view, choices, botGift };
