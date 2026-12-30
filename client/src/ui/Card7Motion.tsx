import { Eraser } from "lucide-react";
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { animateCardFlight, highlightArrival, reducedMotion } from "./cardAnimations";
import { SWAP_MOTION_MS } from "../game/turn";
import { sevenMs, panelMs, showsPanel, staggerMs, type Move } from "../../../shared/card7/engine";
import type { useCard7Motion } from "./useCard7Motion";
import { serverNow } from "../network/serverClock";

type Props = {
  moves: Move[];
  at: number;
  online: boolean;
  face: (card: Move["card"]) => ReactNode;
};

type HandLayout = { sequence: string; cards: Map<number, DOMRect> };

export function Card7Motion({ batches, measureFor, ...props }: Omit<Props, "moves" | "at"> &
  ReturnType<typeof useCard7Motion> & { measureFor?: string }) {
  const root = useRef<HTMLDivElement>(null);
  const layout = useRef<HandLayout>(null);
  useLayoutEffect(() => {
    if (!measureFor) return;
    const table = root.current?.closest(".c7-table");
    if (!table) return;
    const measure = () => {
      const cards = new Map<number, DOMRect>();
      table.querySelectorAll<HTMLElement>(".c7-hand [data-card]").forEach(card => {
        cards.set(Number(card.dataset.card), card.getBoundingClientRect());
      });
      layout.current = { sequence: measureFor, cards };
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(table);
    return () => observer.disconnect();
  }, [measureFor]);
  return <div ref={root} className="c7-motion" aria-live="polite">
    {batches.map(batch => <MotionBatch key={batch.sequence} {...props} {...batch} layout={layout} />)}
  </div>;
}

function MotionBatch(props: Props & { sequence: string; finish: (id: string) => void; layout: RefObject<HandLayout | null> }) {
  const layer = useRef<HTMLDivElement>(null);
  const { moves, at, online, sequence, finish, layout } = props;
  useLayoutEffect(() => {
    const root = layer.current;
    const table = root?.closest(".c7-table");
    if (!root || !table) return;
    if ((online ? serverNow() : Date.now()) - at > 4000) {
      const timer = window.setTimeout(() => finish(sequence), 0);
      return () => window.clearTimeout(timer);
    }
    const reduced = reducedMotion();
    const animations: Animation[] = [];
    const play = (el: Element, frames: Keyframe[], delay: number, duration: number) => {
      animations.push(el.animate(frames, { duration, delay, easing: "cubic-bezier(.22,.72,.24,1)", fill: "both" }));
    };
    const piles = table.querySelectorAll(".c7-piles .c7-card");
    const seats = Array.from(table.querySelectorAll<HTMLElement>(".c7-seat"));
    const bounds = table.getBoundingClientRect();
    const point = (element: Element) => {
      const rect = element.getBoundingClientRect();
      return [rect.left + rect.width / 2 - bounds.left, rect.top + rect.height / 2 - bounds.top];
    };
    const step = Math.min(145, staggerMs / Math.max(1, moves.length - 1));
    const origins = layout.current?.sequence === sequence ? layout.current.cards : undefined;
    const swaps = moves.filter(m => m.kind === "swap");
    moves.forEach(({ player, card, kind, source }, index) => {
      const item = root.children[index];
      const seat = seats.find(node => node.dataset.player === player);
      if (!seat || !item || !piles[1]) return;
      // When a protection is spent, its discards follow the exchange.
      const delay = kind === "discard" && swaps.length ? SWAP_MOTION_MS + index * step / 2 : index * step;
      const flying = item.querySelector<HTMLElement>(".c7-flight");
      if (!flying) return;
      if (kind === "discard" && card.kind === "swap" && swaps.length) return;
      if (kind === "discard" && table.querySelector('.c7-effect-card [data-card="' + card.id + '"]')) return;
      const hand = seat.querySelector(".c7-hand")!;
      const destination = hand.querySelector('[data-card="' + card.id + '"]');
      if (kind === "swap") {
        if (destination) animations.push(highlightArrival(destination, kind));
        if (reduced) return;
        const other = swaps.find(m => m.player === source);
        const from = origins?.get(card.id) ?? seats.find(node => node.dataset.player === source)
          ?.querySelector(".c7-hand .c7-card")?.getBoundingClientRect();
        const target = (other && origins?.get(other.card.id)) ?? destination?.getBoundingClientRect();
        if (!from?.width || !target) return;
        // The engine appends incoming numbers. Hold both original slots until
        // the cards cross, then ease the hand into its actual order.
        hand.querySelectorAll<HTMLElement>("[data-card]").forEach(node => {
          const slot = node === destination ? target : origins?.get(Number(node.dataset.card));
          if (!slot) return;
          const end = node.getBoundingClientRect();
          if (!end.width) return;
          const x = slot.left - end.left + (slot.width - end.width) / 2;
          const y = slot.top - end.top + (slot.height - end.height) / 2;
          const start = "translate(" + x + "px," + y + "px) scale(" + slot.width / end.width + ")";
          animations.push(node.animate([{ transform: start }, { transform: "none" }],
            { delay: SWAP_MOTION_MS, duration: 220, fill: "backwards", easing: "ease-out" }));
        });
        const box = item.getBoundingClientRect();
        flying.style.setProperty("--size", from.width + "px");
        flying.style.left = from.left - box.left + "px";
        flying.style.top = from.top - box.top + "px";
        animations.push(animateCardFlight(flying, from, target, kind));
        return;
      }
      if (reduced) return;
      const toDiscard = kind === "discard" || kind === "erase";
      const from = toDiscard ? hand : kind === "assign" ?
        seats.find(node => node.dataset.player === source)?.querySelector(".c7-hand") ?? hand : piles[0];
      const to = toDiscard ? piles[1] : kind === "reveal" || kind === "assign" ? seat.querySelector('.c7-effect-card [data-card="' + card.id + '"]') ?? destination ?? hand : destination ?? hand;
      const origin = kind === "erase" && origins?.get(card.id);
      const [x,y] = origin ? [origin.left + origin.width / 2 - bounds.left, origin.top + origin.height / 2 - bounds.top] : point(from);
      const [u,v] = point(to);
      const pose = (a: number,b: number,angle: number,scale: number) =>
        "translate3d(" + a + "px," + b + "px,0) translate(-50%,-50%) rotate(" + angle + "deg) scale(" + scale + ")";
      if (kind === "erase") {
        const lift = pose(x + (u - x) * .28, y + (v - y) * .28, -6, 1.18);
        play(flying, [
          { transform: pose(x,y,0,.8), opacity: 0 },
          { transform: lift, opacity: 1, offset: .22 },
          { transform: lift, opacity: 1, offset: .72 },
          { transform: pose(u,v,12,.5), opacity: 0 },
        ], delay, 1150);
        play(flying.querySelector("svg")!, [
          { transform: "translate(45%,-50%)", opacity: 0 },
          { transform: "translate(-40%,-15%)", opacity: 1 },
          { transform: "translate(45%,10%)", opacity: 1 },
          { transform: "translate(-35%,45%)", opacity: 0 },
        ], delay + 210, 650);
        return;
      }
      play(flying, [
        { opacity: 0, transform: pose(x,y,-14,.7) },
        { opacity: 1, offset: .13 },
        { opacity: 1, transform: pose((x+u)/2,(y+v)/2-18,6,1.08), offset: .48 },
        { opacity: 0, transform: pose(u,v,0,.75) },
      ], delay, 530);
      if (destination && to === destination) play(destination, [{ opacity: 0 }, { opacity: 1 }], delay + 330, 150);
    });
    const duration = moves.some(m => m.kind === "seven") ? sevenMs : moves.some(showsPanel) ? panelMs : 1400;
    const timer = window.setTimeout(() => finish(sequence), duration);
    return () => { window.clearTimeout(timer); animations.forEach(animation => animation.cancel()); };
  }, [moves, at, online, sequence, finish, layout]);
  return <div ref={layer} className="c7-batch">
    {moves.map((move, i) => {
      return <div key={i} data-move={move.kind}>
        {!["out", "seven", "save", "straight"].includes(move.kind) && <span className="c7-flight" data-card-animation={move.kind === "swap" ? "swap" : undefined} aria-hidden="true">
          {props.face(move.card)}{move.kind === "erase" && <Eraser />}
        </span>}
      </div>;
    })}
  </div>;
}
