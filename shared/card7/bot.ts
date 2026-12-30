import type { BotDifficulty } from "../hubTypes";
import { deckSize, score } from "./deck.ts";
import { erasures, targets, type Game } from "./engine.ts";

// Count only exposed cards. Never inspect a future draw.
export function botChoice(game: Game, level: BotDifficulty, random = Math.random) {
  const { seat, targetCard, forced } = game.decision!;
  if (forced) return "draw";
  const me = game.players[seat];
  const simple = level === "beginner" || level === "easy";
  const strategic = level === "expert";
  const advanced = strategic || level === "standard";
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
    const ids = targets(game).filter(id => id !== me.id);
    if (!ids.length) return { targetId: me.id };
    if (simple) return { targetId: ids[Math.floor(random() * ids.length)] };
    const priority = (id: string) => {
      const player = game.players.find(item => item.id === id)!;
      const points = score(player.cards).points;
      const threat = advanced ? player.total * .25 + points : points;
      if (targetCard.kind === "chance") return -threat;
      if (targetCard.kind === "last") return player.total * .1 - points;
      if (targetCard.kind === "four" && player.cards.some(card => card.kind === "chance")) return threat - 25;
      return threat;
    };
    return { targetId: ids.reduce((a,b) => priority(a) >= priority(b) ? a : b) };
  }
  const points = score(me.cards).points;
  if (level === "beginner") return points >= 12 && random() < .55 ? "stop" : "draw";
  if (level === "easy") return points >= 20 ? "stop" : "draw";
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
  if (advanced) {
    for (const other of game.players) {
      if (other === me) continue;
      countVisible(other.cards);
      if (other.eliminationCard) countVisible([other.eliminationCard]);
    }
    const lead = Math.max(...game.players.filter(p => p !== me && p.status !== "left")
      .map(p => p.total + (p.status === "out" ? 0 : score(p.cards).points)));
    if (me.total + points >= game.settings.goal && me.total + points > lead) return "stop";
    if (lead >= game.settings.goal && me.total + points < lead) return "draw";
    if (strategic) countVisible(game.discard);
  }
  if (protectedHand || !points) return "draw";
  const risk = risks / Math.max(1, unknown);
  const gain = (me.cards.some(card => card.kind === "half") ? 3.5 : 7) + (numbers.length === 6 ? 15 : 0);
  return risk * points > (1 - risk) * gain ? "stop" : "draw";
}
