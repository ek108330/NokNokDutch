import { useLayoutEffect, useRef, useState } from "react";
import type { Play, PresidentView } from "../../../shared/president";
import { animateCardFlight, reducedMotion } from "./cardAnimations";
import type { PlayGameSound } from "./useGameAudio";

type Origins = { hand: DOMRect; cards: Map<number, DOMRect> };
const latest = (view: PresidentView) => view.pile.at(-1) ?? view.closed;

function fly(layer: HTMLElement, play: Play, mine: boolean, origins: Origins) {
  const piles = layer.parentElement!.querySelectorAll(".pr-center .pr-pile");
  const faces = piles[piles.length - 1]?.querySelectorAll<HTMLElement>(".pr-face");
  if (!faces?.length || reducedMotion()) return;
  const bounds = layer.getBoundingClientRect();
  const targets = Array.from(faces, face => face.getBoundingClientRect());
  faces.forEach((face, i) => {
    const from = origins.cards.get(play.cards[i]) ?? origins.hand;
    const flying = face.cloneNode(true) as HTMLElement;
    flying.style.left = from.left - bounds.left + "px";
    flying.style.top = from.top - bounds.top + "px";
    flying.style.setProperty("--cw", from.width + "px");
    layer.append(flying);
    const flight = animateCardFlight(flying, from, targets[i], mine ? "discard" : "bot-discard");
    // Stagger a group without letting a large combination overrun the next bot turn.
    const delay = i * Math.min(42, 160 / Math.max(1, faces.length - 1));
    flight.effect!.updateTiming({ delay, fill:"both" });
    const duration = Number(flight.effect!.getTiming().duration);
    face.animate([{ opacity:0 }, { opacity:1 }], { delay:delay + duration * .83, duration:65, fill:"backwards" });
    void flight.finished.then(() => flying.remove(), () => flying.remove());
  });
}

export function usePresidentMotion(view: PresidentView, playerId: string, ready: boolean, connected: boolean, sound: PlayGameSound) {
  const layer = useRef<HTMLDivElement>(null);
  const origins = useRef<Origins | null>(null);
  const previous = useRef<PresidentView | null>(null);
  const [settled, setSettled] = useState(view.phase === "results" ? view.round : 0);

  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = connected ? view : null;
    if (!before || !connected || view.version === before.version) return;
    if (view.phase === "transfer") sound("swap");
    const play = latest(view);
    // A pass can move the same combination from pile to closed. Only animate a new physical card.
    if (!play || play.cards[0] === latest(before)?.cards[0] || before.round !== view.round ||
        before.version + 1 !== view.version || before.turn !== play.id) return;
    sound("discard");
    if (layer.current && origins.current && !document.hidden)
      fly(layer.current, play, play.id === playerId, origins.current);
  }, [view, playerId, connected, sound]);

  useLayoutEffect(() => {
    if (view.phase !== "results" || settled === view.round) return;
    const flights = layer.current?.getAnimations({ subtree:true }) ?? [];
    const delay = Math.max(0, ...flights.map(f => Number(f.effect?.getComputedTiming().endTime ?? 0)));
    const finish = window.setTimeout(() => setSettled(view.round), delay);
    return () => window.clearTimeout(finish);
  }, [view.phase, view.round, settled]);

  // The private hand can update before the public pile. Retain the previous turn's layout until both agree.
  useLayoutEffect(() => {
    const table = layer.current?.parentElement;
    if (!table || !ready || view.phase !== "play") return;
    const mine = view.turn === playerId;
    const source = mine ? table.querySelector(".pr-hand") : table.querySelector(".pr-seat[data-active=true] .pr-backs");
    if (!source) return;
    const measure = () => {
      const cards = new Map<number, DOMRect>();
      if (mine) source.querySelectorAll<HTMLElement>("[data-card]").forEach(card => {
        cards.set(Number(card.dataset.card), card.getBoundingClientRect());
      });
      const back = mine ? null : source.lastElementChild;
      origins.current = { hand:(back ?? source).getBoundingClientRect(), cards };
    };
    measure();
    source.addEventListener("transitionend", measure);
    const observer = new ResizeObserver(measure);
    observer.observe(table);
    return () => {
      source.removeEventListener("transitionend", measure);
      observer.disconnect();
    };
  }, [view.version, view.phase, view.turn, playerId, ready]);

  return { layer, showResults: view.phase === "results" && settled === view.round };
}
