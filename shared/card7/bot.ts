import type { BotDifficulty } from "../hubTypes";
import { deckSize, score, type Card } from "./deck.ts";
import { erasures, swaps, targets, type Game } from "./engine.ts";

function afterSwap(cards: Card[], outgoing: number, incoming: Card) {
  const rest = cards.filter(c => c.id !== outgoing);
  const duplicate = rest.find(c => c.kind === "number" && incoming.kind === "number" && c.value === incoming.value);
  if (!duplicate) return score([...rest, incoming]).points;
  if (!rest.some(c => c.kind === "chance")) return -1;
  return score(rest.filter(c => c !== duplicate && c.kind !== "chance")).points;
}

function bestSwap(game: Game) {
  const me = game.players[game.decision!.seat];
  const choices = swaps(game).map(choice => {
    const other = game.players.find(p => p.id === choice.targetId)!;
    const give = me.cards.find(c => c.id === choice.give)!;
    const take = other.cards.find(c => c.id === choice.take)!;
    const points = afterSwap(me.cards, give.id, take);
    const theirs = afterSwap(other.cards, take.id, give);
    return { choice, points, harm: theirs < 0 ? 200 : score(other.cards).points - theirs };
  });
  return choices.sort((a,b) => b.points - a.points || b.harm - a.harm)[0].choice;
}

// All difficulty labels temporarily share the expert policy. Count only exposed cards.
export function botChoice(game: Game, _level: BotDifficulty, random = Math.random) {
  const { seat, targetCard, forced } = game.decision!;
  if (forced) return "draw";
  const me = game.players[seat];
  if (targetCard?.kind === "swap") return bestSwap(game);
  if (targetCard?.kind === "erase") {
    // Compare the points each hand could secure, including a straight gained or broken.
    const options = erasures(game).map(({ player, card }) => {
      const before = score(player.cards).points;
      const after = score(player.cards.filter(c => c !== card)).points;
      const own = player === me;
      return { player, card, gain: own ? after - before : before - after, value: own ? -card.value : card.value };
    });
    const best = options.sort((a, b) => b.gain - a.gain || b.value - a.value)[0];
    return { targetId: best.player.id, cardId: best.card.id };
  }
  if (targetCard) {
    const ids = targets(game);
    const others = game.players.filter(p => p !== me && ids.includes(p.id));
    if (!others.length) return { targetId: me.id };
    const points = (p: typeof me) => score(p.cards, false, false).points;
    if (targetCard.kind === "chance") {
      const threat = (p: typeof me) => p.total * .25 + points(p);
      return { targetId: others.reduce((a,b) => threat(a) <= threat(b) ? a : b).id };
    }
    const attackers = others.filter(p => p.attacks?.includes(me.id));
    const pool = attackers.length ? attackers : others;
    const best = pool.sort((a,b) => b.total - a.total || points(b) - points(a))[0];
    const tied = pool.filter(p => p.total === best.total && points(p) === points(best));
    return { targetId: tied[Math.floor(random() * tied.length)].id };
  }
  const points = score(me.cards).points;
  const numbers = me.cards.flatMap(card => card.kind === "number" ? [card.value] : []);
  const protectedHand = me.cards.some(card => card.kind === "chance");
  // A replenished stock contains every value again, including cards still in hands.
  let risks = numbers.reduce((sum, n) => sum + Math.max(1, n), 0);
  let unknown = deckSize;
  function countVisible(cards: typeof me.cards) {
    for (const card of cards) {
      if (card.id < (game.deckOffset ?? 0)) continue;
      unknown--;
      if (card.kind === "number" && numbers.includes(card.value)) risks--;
    }
  }
  countVisible(me.cards);
  for (const other of game.players) {
    if (other === me) continue;
    countVisible(other.cards);
    if (other.eliminationCard) countVisible([other.eliminationCard]);
  }
  const lead = Math.max(...game.players.filter(p => p !== me && p.status !== "left")
    .map(p => p.total + (p.status === "out" ? 0 : score(p.cards).points)));
  if (me.total + points >= game.settings.goal && me.total + points > lead) return "stop";
  if (lead >= game.settings.goal && me.total + points < lead) return "draw";
  countVisible(game.discard);
  if (protectedHand || !points) return "draw";
  const risk = risks / Math.max(1, unknown);
  const gain = (me.cards.some(card => card.kind === "half") ? 3.5 : 7) + (numbers.length === 6 ? (me.hadChance || me.stats.chances ? 15 : 30) : 0);
  return risk * points > (1 - risk) * gain ? "stop" : "draw";
}
