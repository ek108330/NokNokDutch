import { useLayoutEffect, useRef, type ReactNode } from "react";
import { fadeMs, panelMs, panelWindow, showsPanel, staggerMs, type Move } from "../../../shared/card7/engine";
import type { useCard7Motion } from "./useCard7Motion";
import { serverNow } from "../network/serverClock";

const labels = { seven: "Sept d’or ! +15", save: "Seconde chance", out: "Doublon · Éliminé",
  last: "Dernière", four: "Quatre à la suite", chance: "Seconde chance", half: "÷2" };

function message({ kind, card }: Move) {
  if (kind === "seven" || kind === "out" || kind === "save") return labels[kind];
  if (kind !== "assign" || card.kind === "four" || card.kind === "last") return "";
  return card.kind === "minus" ? "−" + card.value : card.kind === "number" ? "" : labels[card.kind];
}

type Props = {
  moves: Move[];
  at: number;
  online: boolean;
  name: (id: string) => string;
  face: (card: Move["card"]) => ReactNode;
};

export function Card7Motion({ batches, children, ...props }: Omit<Props, "moves" | "at"> &
  ReturnType<typeof useCard7Motion> & { children: ReactNode }) {
  return <div className="c7-motion" aria-live="polite">
    {batches.map(batch => <MotionBatch key={batch.sequence} {...props} {...batch} />)}
    {children}
  </div>;
}

function MotionBatch(props: Props & { sequence: string; finish: (id: string) => void }) {
  const layer = useRef<HTMLDivElement>(null);
  const { moves, at, online, sequence, finish } = props;
  useLayoutEffect(() => {
    const root = layer.current;
    const table = root?.closest(".c7-table");
    if (!root || !table) return;
    if ((online ? serverNow() : Date.now()) - at > 4000) {
      const timer = window.setTimeout(() => finish(sequence), 0);
      return () => window.clearTimeout(timer);
    }
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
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
    moves.forEach(({ player, card, kind, source }, index) => {
      const item = root.children[index];
      const seat = seats.find(node => node.dataset.player === player);
      if (!seat || !item || !piles[1]) return;
      const delay = index * step;
      const label = item.querySelector(".c7-callout");
      if (label) {
        const duration = panelMs + 2 * fadeMs;
        animations.push(label.animate([
          { opacity: 0 }, { opacity: 1, offset: fadeMs / duration },
          { opacity: 1, offset: 1 - fadeMs / duration }, { opacity: 0 },
        ], { delay, duration, easing: "linear", fill: "both" }));
        if (!reduced) {
          play(seat, [{ filter: "brightness(1)" }, { filter: "brightness(1.7)", offset: .3 }, { filter: "brightness(1)" }], delay, 560);
          if (kind === "out") play(seat, [0,-5,4,-3,2,0].map(x => ({ transform: "translateX(" + x + "px)" })), delay, 430);
          label.querySelectorAll("i").forEach((spark, i) => {
            const angle = 2 * Math.PI * i / 24;
            const distance = Math.min(bounds.width, bounds.height) * (.27 + .06 * (i % 3));
            play(spark, [{ transform: "scale(0)" }, { opacity: 1, offset: .25 }, { opacity: 1, offset: .7 },
              { transform: "translate(" + Math.cos(angle) * distance + "px," + Math.sin(angle) * distance + "px) rotate(225deg)", opacity: 0 }], delay, 1250);
          });
        }
      }
      const flying = item.querySelector(".c7-flight");
      if (!flying || reduced) return;
      if (kind === "discard" && table.querySelector('.c7-effect-card [data-card="' + card.id + '"]')) return;
      const hand = seat.querySelector(".c7-hand")!;
      const destination = hand.querySelector('[data-card="' + card.id + '"]');
      const from = kind === "discard" ? hand : kind === "assign" ? seats.find(node => node.dataset.player === source) ?? hand : piles[0];
      const to = kind === "discard" ? piles[1] : kind === "reveal" || kind === "assign" ? seat.querySelector('.c7-effect-card [data-card="' + card.id + '"]') ?? destination ?? hand : destination ?? hand;
      const [x,y] = point(from);
      const [u,v] = point(to);
      const pose = (a: number,b: number,angle: number,scale: number) =>
        "translate3d(" + a + "px," + b + "px,0) translate(-50%,-50%) rotate(" + angle + "deg) scale(" + scale + ")";
      play(flying, [
        { opacity: 0, transform: pose(x,y,-14,.7) },
        { opacity: 1, offset: .13 },
        { opacity: 1, transform: pose((x+u)/2,(y+v)/2-18,6,1.08), offset: .48 },
        { opacity: 0, transform: pose(u,v,0,.75) },
      ], delay, 530);
      if (destination && to === destination) play(destination, [{ opacity: 0 }, { opacity: 1 }], delay + 330, 150);
    });
    const timer = window.setTimeout(() => finish(sequence), moves.some(showsPanel) ? panelWindow : 1400);
    return () => { window.clearTimeout(timer); animations.forEach(animation => animation.cancel()); };
  }, [moves, at, online, sequence, finish]);
  return <div ref={layer} className="c7-batch">
    {moves.map((move, i) => {
      const text = message(move);
      return <div key={i} data-move={move.kind}>
        {(!text || move.kind === "assign") && <span className="c7-flight" aria-hidden="true">{props.face(move.card)}</span>}
        {text && <strong className="c7-callout">
          {move.kind === "seven" && Array.from({length:24}, (_,j) => <i key={j} />)}
          <small>{props.name(move.player)}</small>{text}
        </strong>}
      </div>;
    })}
  </div>;
}
