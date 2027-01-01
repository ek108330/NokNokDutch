import { advanceRound, choose, project } from "../../shared/card7/view.ts";
import type { Hub } from "../../shared/hubTypes.ts";
import { addVisit, card7Round, newSession } from "../../shared/card7/session.ts";
import { trackTableMatch, type TableMatch } from "../../shared/tableSession.ts";
import { botChoice } from "../../shared/card7/bot.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { deck, deckSize, score, type Card } from "../../shared/card7/deck.ts";
import { botDelay, start, play, leave, nextRound, swaps, targets, type Game } from "../../shared/card7/engine.ts";

const random = () => 0;

test("Card7 conserve chaque cumul réservé et protège le retour volontaire en même temps que deux arrivées", () => {
  for (const base of [-10, 0, 15]) {
    const game = setup([[1],[2],[3]], []);
    game.phase = "results";
    game.decision = null;
    game.players.forEach((p,i) => { p.total = [base+5,base,base-5][i]; });
    const hub = { players:["0","1","2","3","4"].map(id => ({
      id, connected:id!=="1", visit:id==="2"?2:1, isBot:id==="4",
    })), seconds:30, endThreshold:200 } as Hub;
    assert.ok(advanceRound(game, hub, 1000));
    assert.deepEqual(game.reserved, { 1:base });
    assert.deepEqual(Object.fromEntries(game.players.map(p => [p.id,p.total])), {0:base+5,2:base-5,3:base,4:base});
    assert.ok(!game.players.some(p => p.id === "1"));
  }
});

test("Card7 au délai du Swap, la première carte sélectionnée est échangée une seule fois", () => {
  const game = setup([[1,2],[3,4]], ["swap"]);
  assert.ok(choose(game, "0", "draw", 1));
  const selected = game.players[1].cards[1].id;
  const deadline = game.decision!.deadline;
  const command = {version:game.version,playerId:"0",action:"timeout" as const};
  assert.equal(play(game,command,deadline-1,random,selected),false);
  assert.equal(choose(game,"0",swaps(game)[0],deadline),false);
  assert.ok(play(game,command,deadline,random,selected));
  assert.ok(game.players[0].cards.some(c => c.id === selected));
  assert.equal(play(game,command,deadline+1,random,selected),false);
  conserved(game);
});
type Face = number | Exclude<Card["kind"], "number" | "minus">;
function take(stock: Card[], face: Face) {
  const index = stock.findIndex(card => card.kind === "number" ? card.value === face :
    card.kind === "minus" ? -card.value === face : card.kind === face);
  assert.ok(index >= 0);
  return stock.splice(index, 1)[0];
}

function setup(hands: Face[][], draws: Face[]) {
  const game = start(hands.map((_, index) => String(index)), 0, random);
  game.players.sort((a,b) => a.id.localeCompare(b.id));
  game.stock = deck();
  game.discard = [];
  game.stack = [];
  game.decision = { seat: 0, deadline: 30000 };
  game.next = 1;
  game.players.forEach((player, index) => {
    player.drawn = true;
    player.cards = hands[index].map(face => take(game.stock, face));
    player.status = "active";
  });
  game.stock.push(...draws.map(face => take(game.stock, face)).reverse());
  return game;
}

function act(game: Game, action: "draw" | "stop" | "timeout" | number) {
  const decision = game.decision!;
  const input = { version: game.version, playerId: game.players[decision.seat].id };
  const now = action === "timeout" ? decision.deadline : decision.deadline - 1;
  assert.ok(play(game, typeof action === "number" ? { ...input, action: "target", targetId: String(action) } :
    { ...input, action }, now, random));
}

function conserved(game: Game) {
  const cards = [...game.stock, ...game.discard, ...game.players.flatMap(player => player.cards)];
  for (const player of game.players) if (player.eliminationCard) cards.push(player.eliminationCard);
  for (const task of game.stack) cards.push(...task.deferred ?? []);
  if (game.decision?.targetCard) cards.push(game.decision.targetCard);
  assert.equal(cards.length, deckSize);
  assert.equal(new Set(cards.map(card => card.id)).size, deckSize);
}

test("Card7 : composition et priorités de calcul", () => {
  const cards = deck();
  assert.equal(cards.length, 100);
  for (let value = 0; value <= 12; value++) {
    assert.equal(cards.filter(card => card.kind === "number" && card.value === value).length, Math.max(1, value));
  }
  for (const kind of ["last", "four", "chance", "swap", "erase"]) assert.equal(cards.filter(card => card.kind === kind).length, 3);
  const hand = (faces: Face[]) => faces.map(face => take(cards, face));
  assert.equal(score(hand([0, 3, 5, 6, 8, 9, 12, -10, -8, -6, -4, -2, "half"])).points, 36);
  const example = setup([[1, 4, 7, 8, 9, 11, 12, "half", -10], []], []).players[0].cards;
  assert.equal(score(example).points, 51);
  assert.equal(score(example, true).points, 0);
});

test("Card7 : les divisions successives suivent les malus, le 7 d’or dépend de toute la manche", () => {
  const cards = setup([[4,5,6,7,8,9,10,-4,"half"], []], []).players[0].cards;
  assert.equal(score([...cards, {kind:"half", id:200}]).points, 46); // 45 → 22 → 11 + 5 + 30
  for (const protectedHand of [false,true]) {
    const game = setup([[1,2,3,4,5,6], [8]], protectedHand ? ["chance",7] : [7]);
    game.players[1].status = "stopped";
    if (protectedHand) act(game, "draw");
    act(game, "draw");
    const row = game.history[0][0];
    assert.equal(row.hadChance, protectedHand);
    assert.equal(row.bonusPoints, protectedHand ? 15 : 30);
    assert.equal(row.points, protectedHand ? 57 : 72);
    assert.ok(nextRound(game, 0, random));
    assert.ok(game.players.every(p => !p.hadChance && !p.stats.chances));
  }
  const spent = setup([[1,2,3,4,5,8], []], ["chance",8,6,7]);
  spent.players[1].status = "stopped";
  for (let i=0; i<4; i++) act(spent, "draw");
  assert.equal(spent.history[0][0].stats.chances, 1);
  assert.equal(spent.history[0][0].points, 57);
  conserved(spent);
});

test("Card7 : échange simultané, deux doublons, Seconde chance et élimination", () => {
  const game = setup([[5,8,"chance",-2], [8,5,"half"], [10]], ["swap"]);
  game.players[2].status = "stopped";
  act(game, "draw");
  assert.equal(swaps(game).length, 4);
  const [a,b] = game.players;
  const command = { action: "swap" as const, version: game.version, playerId: a.id, targetId: b.id,
    give: a.cards[0].id, take: b.cards[0].id };
  for (const invalid of [{give:a.cards[2].id}, {take:b.cards[2].id}, {targetId:a.id}, {targetId:"2"}]) {
    assert.equal(play(game, {...command,...invalid},0,random), false);
  }
  assert.ok(play(game, command,0,random));
  assert.equal(game.motion!.moves.filter(m => m.kind === "swap").length, 2);
  assert.deepEqual(a.cards.map(c=>c.kind), ["minus"]);
  assert.equal(a.stats.chances, 1);
  assert.equal(b.status, "out");
  assert.equal(b.eliminationCard?.value, 5);
  assert.equal(a.stats.eliminations, 1);
  assert.equal(game.discard.at(-1)?.kind, "swap");
  conserved(game);
});

test("Card7 : Swap sans cible, départ de la cible et échange aléatoire au délai", () => {
  for (const hands of [[[],[6]], [[5],["chance"]]] as Face[][][]) {
    const game = setup(hands, ["swap"]);
    act(game,"draw");
    assert.equal(game.discard[0].kind, "swap");
    assert.equal(game.decision?.seat, 1);
    conserved(game);
  }
  const left = setup([[5],[6],[]],["swap"]);
  act(left,"draw");
  assert.ok(leave(left,"1",0,random));
  assert.equal(left.discard[0].kind, "swap");
  assert.equal(left.decision?.seat,2);
  conserved(left);
  const swap = setup([[5,3],[6,9]],["swap"]);
  act(swap,"draw");
  act(swap,"timeout");
  assert.deepEqual(swap.players.map(p=>p.cards.map(c=>c.kind === "number" && c.value)), [[3,6],[9,5]]);
  conserved(swap);
});

test("Card7 : Swap différé après ×4, annulé si doublon ou fin de manche", () => {
  for (const finish of ["normal", "doublon", "sept"]) {
    const game = setup([[12],finish === "sept" ? [1,2,3,4,5,6] : [8]],
      ["four","swap",finish === "doublon" ? 8 : 7,9,10]);
    act(game,"draw");
    act(game,1);
    act(game,"draw");
    assert.equal(project(game).effects[0].deferred[0].kind, "swap");
    act(game,"draw");
    if (finish === "normal") {
      act(game,"draw");
      assert.equal(game.decision?.forced,true);
      act(game,"draw");
      assert.equal(game.decision?.targetCard?.kind,"swap");
      act(game,"timeout");
    } else assert.equal(game.decision?.targetCard, undefined);
    assert.equal(game.discard.filter(c=>c.kind==="swap").length, 1);
    conserved(game);
  }
});

test("Card7 : les cinq difficultés ripostent, puis départagent au cumul, à la manche et au hasard", () => {
  const game = setup([[12], [4], [6], [6], [7]], [-2]);
  act(game,"draw");
  const [me,low,high,tie,leader] = game.players;
  me.total = 800;
  leader.total = 700;
  for (const p of [low,high,tie]) p.attacks = [me.id];
  low.total = 30;
  high.total = 20;
  for (const level of ["beginner","easy","standard","standard-v2","expert"] as const) {
    assert.deepEqual(botChoice(game,level,random),{targetId: low.id});
  }
  high.total = tie.total = 30;
  assert.deepEqual(botChoice(game,"expert",random),{targetId: high.id});
  assert.deepEqual(botChoice(game,"expert",()=>.99),{targetId: tie.id});
  for (const p of [low,high,tie]) p.status = "out";
  assert.deepEqual(botChoice(game,"expert",random),{targetId:leader.id});
});

test("Card7 : le bot choisit le meilleur Swap sans s’éliminer, à gain égal il élimine", () => {
  const game = setup([[3,8],[12,7],[12,3,8]],["swap"]);
  act(game,"draw");
  const [me,,other] = game.players;
  assert.deepEqual(botChoice(game,"expert",random),{targetId:other.id,give:me.cards[0].id,take:other.cards[0].id});
});

test("Card7 : la suite porte sur tous les numéros, après les malus et avant le 7 d’or", () => {
  const examples: [Face[], number, number][] = [
    [[2,4,3],4,13], [[5,6,7,-4],7,21], [[8,9],0,17], [[2,3,5],0,10],
    [[1,2,3,4,5,6,7],14,72], [[6,7,8,9,10,11,12],31,124],
    [[2,0,"chance",1],1,4], [[4,3,5,"half",-2],2,7], [[2,3,4,6],0,15],
    [[1,2,3,-10],0,0], [[2,3,4,4],0,13],
  ];
  for (const [faces, bonus, points] of examples) {
    const cards = setup([faces,[]], []).players[0].cards;
    assert.equal(score(cards).straightBonus,bonus);
    assert.equal(score(cards).points,points);
    assert.equal(score(cards,true).points,0);
    assert.equal(score(cards,true).straight,false);
  }
});

test("Card7 : la suite se déclenche une seule fois à la sécurisation", () => {
  for (const action of ["stop","timeout"] as const) {
    const game = setup([[4,2,3],[9]],[]);
    assert.equal(score(game.players[0].cards,false,false).points,9);
    act(game,action);
    assert.deepEqual(project(game).motion?.moves.map(m => m.kind),["straight"]);
    act(game,"stop");
    assert.equal(game.history[0][0].points,13);
    assert.equal(game.motion?.moves.length,0);
  }
  const last = setup([[8],[5,7,-4]],["last",6]);
  act(last,"draw"); act(last,1); act(last,"timeout");
  assert.deepEqual(last.motion?.moves.map(m => m.kind),["draw","straight"]);
  act(last,"stop");
  assert.equal(last.history[0][1].points,21);
  const out = setup([[2,3,4],[8]],[4]);
  act(out,"draw"); act(out,"stop");
  assert.equal(out.history[0][0].points,0);
});

test("Card7 : première pioche manuelle et arrêt forcé", () => {
  const game = setup([[3], [4], [5]], []);
  act(game, "stop");
  act(game, "stop");
  act(game, "stop");
  assert.ok(nextRound(game, 0, random));
  assert.equal(game.first, 0);
  assert.deepEqual(game.players.map(p => p.id), ["1","2","0"]);
  game.stock.push(take(game.stock, 9), take(game.stock, 7), take(game.stock, "last"));
  assert.ok(game.players.every(p => !p.cards.length));
  assert.equal(play(game, { version: game.version, playerId: "1", action: "stop" }, 1, random), false);
  act(game, "draw");
  act(game, 0);
  assert.equal(game.decision?.forced, true);
  assert.equal(game.decision?.seat, 2);
  act(game, "timeout");
  assert.equal(game.players[2].status, "stopped");
  assert.equal(game.players[2].cards.length, 1);
  assert.equal(game.decision?.seat, 1);
  conserved(game);
});

test("Card7 : les médailles attribuent le doublon à la source et les malus à leur valeur", () => {
  for (const action of ["last", "four"] as const) {
    const game = setup([[1], [8]], [action, 8]);
    act(game, "draw");
    act(game, 1);
    act(game, "draw");
    assert.equal(game.players[0].stats[action], 1);
    assert.equal(game.players[0].stats.eliminations, 1);
    assert.equal(game.players[1].stats.eliminations, 0);
  }
  const game = setup([[1], [8]], [-2, 4, -4]);
  act(game, "draw");
  act(game, 1);
  act(game, "draw");
  act(game, "draw");
  act(game, 1);
  assert.equal(game.players[0].stats.malusPoints, 6);
  const self = setup([[3], [8]], ["last", 3]);
  act(self, "draw");
  act(self, 0);
  act(self, "draw");
  assert.equal(self.players[0].stats.last, 0);
  assert.equal(self.players[0].stats.eliminations, 0);
});

test("Card7 : le dernier numéro imposé peut valider trois médailles de chance", () => {
  const game = setup([[1], [6,7,8,9,10,11]], ["last", 12]);
  act(game, "draw");
  act(game, 1);
  act(game, "draw");
  const result = game.history[0][1];
  assert.equal(result.stats.trio, 1);
  assert.equal(result.stats.forcedSeven, 1);
  assert.ok(result.straight && result.bonus);
});

test("Card7 : quatre pioches avant Dernière, protection disponible immédiatement", () => {
  const game = setup([[1], [8], [3]], ["four", "last", "chance", 8, 5, -6]);
  act(game, "draw");
  act(game, 1);
  assert.equal(play(game, { version: game.version, playerId: "1", action: "stop" }, 60000, random), false);
  const deadline = game.decision!.deadline;
  act(game, "timeout");
  assert.equal(game.decision!.deadline, deadline + 30000);
  assert.equal(project(game).forced, 3);
  assert.deepEqual(project(game).effects[0].deferred.map(c => c.kind), ["last"]);
  assert.deepEqual(targets(game), []);
  conserved(game);
  act(game, "draw");
  act(game, "draw");
  assert.equal(game.players[1].stats.chances, 1);
  assert.equal(game.players[1].status, "active");
  assert.equal(project(game).forced, 1);
  act(game, "draw");
  assert.equal(game.decision?.targetCard?.kind, "last");
  assert.equal(game.players[1].stats.forced, 4);
  act(game, 2);
  assert.equal(game.decision?.seat, 2);
  act(game, "draw");
  act(game, 0);
  assert.equal(game.players[2].status, "stopped");
  assert.equal(project(game).effects.length, 0);
  assert.equal(score(game.players[1].cards).points, 5);
  assert.equal(score(game.players[0].cards).points, 0);
  assert.equal(game.decision?.seat, 1);
  conserved(game);
});

test("Card7 : actions différées dans l’ordre de pioche, puis tour suivant le déclencheur", () => {
  const game = setup([[1], [2], [3]], ["four", "last", "four", 4, 5, 6, 7, 8, 9, 10]);
  act(game, "draw");
  act(game, 2);
  for (let i=0; i<4; i++) {
    assert.equal(game.decision?.seat, 2);
    assert.equal(project(game).forced, 4-i);
    act(game, "draw");
  }
  assert.equal(game.decision?.targetCard?.kind, "last");
  act(game, 0);
  act(game, "draw");
  assert.equal(game.players[0].status, "stopped");
  assert.equal(game.decision?.targetCard?.kind, "four");
  act(game, 1);
  for (let i=0; i<4; i++) act(game, "draw");
  assert.equal(game.decision?.seat, 1);
  assert.equal(game.decision?.forced, undefined);
  assert.equal(game.stack.length, 0);
  conserved(game);
});

test("Card7 : le doublon interrompt ×4 et annule les actions en attente du joueur éliminé", () => {
  const game = setup([[1], [2], [3]], ["four", "last", 3, 5, 6]);
  act(game, "draw");
  act(game, 2);
  act(game, "draw");
  act(game, "draw");
  assert.equal(game.players[2].status, "out");
  assert.equal(game.players[2].stats.forced, 2);
  assert.equal(game.decision?.seat, 1);
  assert.equal(game.stack.length, 0);
  conserved(game);
});

test("Card7 : cible aléatoire, refus des commandes périmées, Stop automatique", () => {
  const game = setup([["chance"], ["chance"], [8]], ["chance"]);
  act(game, "draw");
  assert.deepEqual(targets(game), ["2"]);
  assert.equal(play(game, { version: 1, playerId: "0", action: "stop" }, 0, random), false);
  act(game, "timeout");
  assert.equal(game.players[2].cards[1].kind, "chance");
  act(game, "timeout");
  assert.equal(game.players[1].status, "stopped");
  conserved(game);
});

test("Card7 : sept numéros pendant ×4, victoire partagée et fin immédiate", () => {
  const game = setup([[12], [0, 1, 2, 3, 4, 5]], ["four", "last", 6, 8]);
  game.players[0].total = 188;
  game.players[1].total = 139; // 21 + 10 pour la suite + 30 pour le 7 d’or.
  act(game, "draw");
  act(game, 1);
  act(game, "draw");
  assert.equal(project(game).effects[0].deferred.length, 1);
  act(game, "draw");
  assert.deepEqual(game.winners, ["0", "1"]);
  assert.deepEqual(game.roundWinners, ["1"]);
  assert.equal(game.phase, "finished");
  assert.equal(game.stack.length, 0);
  conserved(game);
});

test("Card7 : le dernier joueur peut continuer et l’abandon préserve la manche passée", () => {
  const game = setup([[4], [5]], [4, -2, 5]);
  act(game, "draw");
  act(game, "draw");
  act(game, "draw");
  assert.deepEqual(game.history[0].map(row => row.points), [0, 0]);
  assert.deepEqual(game.roundWinners, []);
  assert.ok(nextRound(game, 0, random, ["2"]));
  assert.ok(leave(game, "2", 0, random));
  assert.ok(leave(game, "1", 0, random));
  assert.equal(game.phase, "abandoned");
  assert.equal(game.history.length, 1);
  assert.deepEqual(game.winners, []);
  conserved(game);
});

test("Card7 : paquet neuf et défausse vide à chaque manche", () => {
  const game = setup([[4], [3]], ["last", 7]);
  act(game, "draw");
  act(game, 1);
  act(game, "draw");
  act(game, "stop");
  assert.equal(game.discard.length, 1);
  assert.ok(nextRound(game, 0, random));
  assert.equal(game.decision?.seat, 0);
  assert.equal(game.settings.goal, 200);
  assert.equal(game.stock.length, deckSize);
  assert.equal(game.stock.filter(c => c.kind === "erase").length, 3);
  assert.equal(game.discard.length, 0);
  assert.notDeepEqual(game.stock, deck());
  conserved(game);
});

test("Card7 : paquet complet en cours de série, cartes et effet préservés", () => {
  const game = setup([[4], [3], [8]], ["four", 1]);
  game.stock = game.stock.slice(-2);
  act(game, "draw");
  act(game, 2);
  act(game, "draw");
  assert.equal(project(game).forced, 3);
  assert.equal(project(game).effects[0].player, "2");
  assert.deepEqual(game.players[2].cards.map(c => c.kind === "number" && c.value), [8, 1]);
  assert.equal(game.stock.length, deckSize);
  assert.equal(game.stock.filter(c => c.kind === "erase").length, 3);
  assert.deepEqual(game.stock.map(c => c.id).sort((a,b) => a-b), deck().map(c => c.id + deckSize));
  act(game, "draw");
  assert.equal(game.stock.length, deckSize - 1);
});

test("Card7 : malus sur soi, cible sécurisée refusée et attribution automatique", () => {
  const game = setup([[4], [3], [8]], [-2, "half", "last", 6]);
  act(game, "stop");
  act(game, "draw");
  assert.deepEqual(targets(game), ["1","2"]);
  assert.equal(play(game, { version: game.version, playerId: "1", action: "target", targetId: "0" }, 30000, random), false);
  act(game, 1);
  assert.equal(score(game.players[1].cards).points, 1);
  act(game, "stop");
  act(game, "draw");
  assert.equal(game.players[1].cards.at(-1)?.kind, "half");
  act(game, "draw");
  assert.equal(game.decision?.forced, true);
  act(game, "timeout");
  assert.equal(game.phase, "results");
  conserved(game);
});

test("Card7 : quatre pioches sur soi, puis tour du joueur suivant", () => {
  const game = setup([[4], [3], [8]], ["four", 1, 2, 3, 5]);
  act(game, "draw");
  act(game, 0);
  for (let n = 4; n > 0; n--) {
    assert.equal(game.decision?.seat, 0);
    assert.equal(project(game).forced, n);
    assert.equal(botChoice(game, "expert"), "draw");
    act(game, "draw");
  }
  assert.equal(game.decision?.seat, 1);
  assert.equal(game.players[0].stats.forced, 4);
  assert.equal(game.players[0].stats.survived, 1);
  conserved(game);
});

test("Card7 : Effacement oblige à choisir un numéro en lice et diffuse la suppression", () => {
  const game = setup([[0], [12, 4, -2, "half", "chance"], [5], [6], [7], ["last"]], ["erase"]);
  game.players[2].status = "stopped";
  game.players[3].status = "out";
  game.players[4].status = "left";
  act(game, "draw");
  const [me, target] = game.players;
  const [number, kept, ...specials] = target.cards;
  const now = game.decision!.deadline - 1;
  assert.deepEqual(project(game).options, [me.id, target.id]);
  const before = structuredClone(game);
  for (const choice of ["draw", "stop", { targetId: target.id },
    ...specials.map(c => ({ targetId: target.id, cardId: c.id })),
    ...game.players.slice(2).map(p => ({ targetId: p.id, cardId: p.cards[0].id })),
    { targetId: me.id, cardId: number.id }] as const) {
    assert.equal(choose(game, me.id, choice, now), false);
  }
  assert.deepEqual(game, before);
  const choice = { targetId: target.id, cardId: number.id };
  assert.equal(choose(game, target.id, choice, now), false);
  assert.ok(choose(game, me.id, choice, now));
  assert.deepEqual(target.cards, [kept, ...specials]);
  assert.equal(score(before.players[1].cards).points - score(target.cards).points, 6);
  assert.deepEqual(game.discard.map(c => c.kind), ["erase", "number"]);
  assert.equal(project(game).discard, number);
  assert.deepEqual(project(game).motion?.moves.at(-1), { kind: "erase", player: target.id, source: me.id, card: number });
  assert.equal(game.decision?.seat, 1);
  conserved(game);
});

test("Card7 : Effacement sur soi, à échéance et sans numéro disponible", () => {
  const game = setup([[0, 7], [5]], ["erase", "erase"]);
  act(game, "draw");
  const [me, other] = game.players;
  assert.ok(choose(game, me.id, { targetId: me.id, cardId: 0 }, game.decision!.deadline - 1));
  assert.equal(me.cards.length, 1);
  act(game, "draw");
  assert.ok(play(game, { version: game.version, playerId: other.id, action: "timeout" }, game.decision!.deadline, () => .99));
  assert.deepEqual(other.cards, []);
  conserved(game);

  const empty = setup([["chance"], [-2], [12]], ["erase"]);
  empty.players[2].status = "stopped";
  act(empty, "draw");
  assert.equal(empty.decision?.seat, 1);
  assert.equal(empty.decision?.targetCard, undefined);
  assert.deepEqual(empty.discard.map(c => c.kind), ["erase"]);
  conserved(empty);
});

test("Card7 : ×4 reporte les Effacements, impose sa propre main et réévalue les numéros", () => {
  const game = setup([[12], [], [4]], ["four", "erase", "chance", "erase", 9]);
  act(game, "draw");
  act(game, 1);
  for (let i = 4; i; i--) {
    assert.equal(project(game).forced, i);
    act(game, "draw");
    conserved(game);
  }
  const [source, me] = game.players;
  assert.equal(game.decision?.targetCard?.kind, "erase");
  assert.deepEqual(targets(game), [me.id]);
  assert.equal(choose(game, me.id, { targetId: source.id, cardId: source.cards[0].id }, game.decision!.deadline - 1), false);
  act(game, "timeout");
  assert.deepEqual(me.cards.map(c => c.kind), ["chance"]);
  assert.deepEqual(game.discard.map(c => c.kind), ["four", "erase", "number", "erase"]);
  assert.equal(game.decision?.targetCard, undefined);
  assert.equal(game.decision?.seat, 1);
  conserved(game);
});

test("Card7 : élimination ou 7 d’or pendant ×4 annule Effacement", () => {
  for (const last of [4, 7]) {
    const game = setup([[12], [1,2,3,4,5,6]], ["four", "erase", last]);
    act(game, "draw");
    act(game, 1);
    act(game, "draw");
    act(game, "draw");
    assert.equal(game.phase, last === 4 ? "playing" : "results");
    assert.equal(game.decision?.targetCard, undefined);
    assert.deepEqual(game.discard.map(c => c.kind), ["four", "erase"]);
    assert.equal(game.players[1].cards.length, last === 4 ? 6 : 7);
    conserved(game);
  }
});

test("Card7 : le départ de la cible ne transforme pas Effacement en carte de la main", () => {
  for (const own of [[], [3]]) {
    const game = setup([own, [9], [6]], ["erase"]);
    game.players[2].status = "stopped";
    act(game, "draw");
    assert.ok(leave(game, "1", 30000, random));
    if (own.length) {
      assert.deepEqual(targets(game), ["0"]);
      act(game, "timeout");
    }
    assert.deepEqual(game.players[0].cards, []);
    assert.deepEqual(game.discard.map(c => c.kind), own.length ? ["erase", "number"] : ["erase"]);
    assert.equal(game.decision?.targetCard, undefined);
    conserved(game);
  }
});

test("Card7 : après ×4, le bot efface chez lui pour former une suite", () => {
  const game = setup([[12], [8]], ["four", 1, 9, 10, "erase"]);
  act(game, "draw");
  act(game, 1);
  for (let n = 0; n < 4; n++) act(game, "draw");
  const me = game.players[1];
  assert.equal(project(game).decision?.selfOnly, true);
  assert.equal(score(me.cards).points, 28);
  const choice = botChoice(game, "standard-v2");
  assert.deepEqual(choice, { targetId: me.id, cardId: me.cards[1].id });
  assert.ok(choose(game, me.id, choice, game.decision!.deadline - 1));
  assert.equal(score(me.cards).points, 40);
  assert.equal(score(me.cards).straight, true);
  conserved(game);
});

test("Card7 : les bots effacent un gros numéro, cassent une suite ou complètent la leur", () => {
  for (const [hands, seat, index] of [
    [[[3], [4, 12], [6]], 1, 1],
    [[[2], [12], [7, 8, 9, 10]], 2, 2],
    [[[8, 9, 10, 1], [4]], 0, 3],
  ] as const) {
    const game = setup(hands.map(h => [...h]), ["erase"]);
    act(game, "draw");
    const target = game.players[seat];
    const choice = botChoice(game, "expert");
    assert.deepEqual(choice, { targetId: target.id, cardId: target.cards[index].id });
    assert.ok(choose(game, game.players[0].id, choice, game.decision!.deadline - 1));
    conserved(game);
  }
});

test("Card7 : les cinq stratégies ignorent l’ordre de la pioche", () => {
  const game = setup([[10, 11, 12], [3, 5], [6]], [-8]);
  for (const level of ["beginner","easy","standard-v2","standard","expert"] as const) {
    const choice = botChoice(game, level, random);
    game.stock.reverse();
    assert.deepEqual(botChoice(game, level, random), choice);
    game.stock.reverse();
  }
  act(game, "draw");
  act(game, 1);
  assert.equal(game.players[0].stats.sent, 1);
  assert.equal(game.players[1].stats.received, 1);
  act(game, "stop");
  act(game, "stop");
  act(game, "stop");
  assert.ok(nextRound(game, 0, random));
  assert.equal(game.history[0][0].stats.sent, 1);
  assert.deepEqual(game.history[0][0].attacks, ["1"]);
  assert.equal(game.players[0].attacks, undefined);
  assert.equal(game.players[0].stats.sent, 0);
});

test("Card7 : les bilans cumulent les tables, les séries et les pertes sans doubler une manche", () => {
  const session = newSession();
  const players = [{id:"0",pseudo:"Lou"}, {id:"1",pseudo:"Noé",accountId:"noe"}];
  for (const lost of [false, false, true]) {
    const game = setup([[4,5,6], [3]], [5]);
    act(game, lost ? "draw" : "stop");
    act(game, "stop");
    const rows = game.history[0];
    rows[1].attacks = ["0"];
    const card7 = card7Round(rows[0], rows, players);
    const matches: TableMatch[] = [];
    for (let i=0; i<2; i++) trackTableMatch(matches, "card7", 1,
      { number: 1, points: rows[0].points, roundWon: !lost, won: !lost, finished: !lost, card7 });
    addVisit(session, matches);
  }
  assert.equal(session.games, 2);
  assert.equal(session.rounds, 3);
  assert.equal(session.bestRun, 2);
  assert.equal(session.bestSafe, 2);
  assert.equal(session.straights, 2);
  assert.equal(session.stops, 2);
  assert.equal(session.points, 44);
  assert.equal(session.lost, 22);
  assert.equal(session.worstLoss, 22);
  assert.equal(session.out, 1);
  assert.equal(session.attackers["account:noe"].count, 3);
  assert.ok(session.elapsed > 0);
});

test("Card7 : après un départ, zéro pour la manche et arrivée au tour suivant", () => {
  const game = setup([[1], [3], [4]], [5,6,7]);
  assert.ok(leave(game, "1", 0, random));
  act(game, "stop");
  act(game, "stop");
  assert.equal(game.history[0][1].points, 0);
  assert.ok(nextRound(game, 0, random, ["3"]));
  assert.deepEqual(game.players.map(p => p.id).sort(), ["0","2","3"]);
  assert.equal(game.players.find(p=>p.id === "3")?.total, 1);
  conserved(game);
});

test("Card7 diffuse les effets imbriqués dans l’ordre sans confondre protection et élimination", () => {
  const game = setup([[1],[8,"chance"]], ["four",8,5,5,6]);
  act(game,"draw");
  assert.deepEqual(game.motion?.moves.map(m => m.kind), ["reveal"]);
  act(game,1);
  assert.deepEqual(game.motion?.moves.map(m => m.kind), ["assign","discard"]);
  act(game, "draw");
  assert.deepEqual(game.motion?.moves.map(m => m.kind), ["draw","save","discard","discard","discard"]);
  act(game, "draw");
  act(game, "draw");
  assert.deepEqual(game.motion?.moves.map(m => m.kind), ["draw","out"]);
  assert.ok(game.motion?.moves.every(m => m.player === "1"));
  assert.equal(project(game).players[1].eliminationCard?.value, 5);
  const win = setup([[1,2,3,4,5,6],[9,10,11]], [7]);
  act(win,"draw");
  assert.deepEqual(win.motion?.moves.map(m => m.kind), ["draw","seven","straight"]);
  assert.deepEqual(win.history[0].map(r => r.points),[72,30]);
  assert.equal(win.history[0][0].bonus, true);
});

test("Card7 conserve le doublon affiché jusqu’à la manche suivante sans le compter dans la main", () => {
  const game = setup([[6], [3]], [6, 8]);
  const duplicate = game.stock.at(-1);
  act(game, "draw");
  assert.deepEqual(project(game).players[0].eliminationCard, duplicate);
  assert.equal(game.players[0].cards.length, 1);
  assert.equal(game.discard.length, 0);
  assert.equal(project(game).discard, undefined);
  act(game, "draw");
  act(game, "stop");
  const results = project(game);
  assert.deepEqual(results.players[0].eliminationCard, duplicate);
  assert.equal(results.results?.[0].points, 0);
  conserved(game);
  assert.ok(nextRound(game, 0, random));
  assert.equal(project(game).players[0].eliminationCard, undefined);
  conserved(game);

  const protectedGame = setup([[6, "chance"], [3]], [6]);
  act(protectedGame, "draw");
  assert.equal(project(protectedGame).players[0].eliminationCard, undefined);
  assert.equal(protectedGame.players[0].status, "active");
  conserved(protectedGame);
});

test("Card7 temporise les bots pour les panneaux, même après un arrêt immédiat", () => {
  const game = setup([[4], [5], [6]], [7, 5]);
  act(game, "draw");
  assert.equal(botDelay(game, game.motion!.at), 1100);
  act(game, "draw");
  const at = game.motion!.at;
  assert.equal(botDelay(game, at), 2000);
  assert.ok(play(game, { action: "stop", version: game.version, playerId: "2" }, at + 100, random));
  assert.equal(botDelay(game, at + 100), 1900);
  assert.equal(botDelay(game, at + 4000), 1100);
  const special = setup([[4], [5]], ["four", 5]);
  act(special, "draw");
  assert.equal(botDelay(special, special.motion!.at), 2000);
  act(special, 1);
  assert.equal(botDelay(special, special.motion!.at), 2000);
});

test("Card7 : départ pendant le ciblage, le dernier actif reçoit la carte et pioche à chaque échéance", () => {
  const game = setup([[4], [3], [8]], ["four", 1, 2, 3, 5]);
  game.players[2].status = "stopped";
  act(game, "draw");
  assert.ok(leave(game, "1", 30000, random));
  assert.deepEqual(project(game).effects.map(e => e.player), ["0"]);
  for (let n = 4; n; n--) {
    assert.equal(project(game).forced, n);
    const deadline = game.decision!.deadline;
    act(game, "timeout");
    assert.equal(game.decision!.deadline, deadline + 30000);
  }
  assert.equal(game.players[0].status, "active");
  assert.equal(game.players[0].stats.forced, 4);
  assert.equal(game.decision!.forced, undefined);
  conserved(game);
});

test("Card7 : les six malus ne déclenchent aucune pause de panneau", () => {
  for (const face of [-2, -4, -6, -8, -10, "half"] as const) {
    const game = setup([[1], [2]], [face]);
    act(game, "draw");
    assert.equal(botDelay(game, game.motion!.at), 1100);
    act(game, 1);
    assert.equal(botDelay(game, game.motion!.at), 1100);
  }
});
