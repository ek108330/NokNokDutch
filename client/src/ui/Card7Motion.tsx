import { Eraser } from "lucide-react";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { sevenMs, panelMs, showsPanel, staggerMs, type Move } from "../../../shared/card7/engine";
import type { useCard7Motion } from "./useCard7Motion";
import { serverNow } from "../network/serverClock";

type Props = {
  moves: Move[];
  at: number;
  online: boolean;
  face: (card: Move["card"]) => ReactNode;
};

export function Card7Motion({ batches, ...props }: Omit<Props, "moves" | "at"> &
  ReturnType<typeof useCard7Motion>) {
  return <div className="c7-motion" aria-live="polite">
    {batches.map(batch => <MotionBatch key={batch.sequence} {...props} {...batch} />)}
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
      const delay = kind === "swap" ? 0 : index * step;
      const flying = item.querySelector(".c7-flight");
      if (!flying || reduced) return;
      if (kind === "discard" && table.querySelector('.c7-effect-card [data-card="' + card.id + '"]')) return;
      const hand = seat.querySelector(".c7-hand")!;
      const destination = hand.querySelector('[data-card="' + card.id + '"]');
      const toDiscard = kind === "discard" || kind === "erase";
      const from = toDiscard ? hand : kind === "assign" || kind === "swap" ?
        seats.find(node => node.dataset.player === source)?.querySelector(".c7-hand") ?? hand : piles[0];
      const to = toDiscard ? piles[1] : kind === "reveal" || kind === "assign" ? seat.querySelector('.c7-effect-card [data-card="' + card.id + '"]') ?? destination ?? hand : destination ?? hand;
      const [x,y] = point(from);
      const [u,v] = point(to);
      const pose = (a: number,b: number,angle: number,scale: number) =>
        "translate3d(" + a + "px," + b + "px,0) translate(-50%,-50%) rotate(" + angle + "deg) scale(" + scale + ")";
      const curve = kind === "swap" ? (index ? 36 : -36) : -18;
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
        { opacity: 1, transform: pose((x+u)/2 + (kind === "swap" ? curve : 0),(y+v)/2+curve,6,1.08), offset: .48 },
        { opacity: 0, transform: pose(u,v,0,.75) },
      ], delay, kind === "swap" ? 780 : 530);
      if (destination && to === destination) play(destination, [{ opacity: 0 }, { opacity: 1 }], delay + (kind === "swap" ? 590 : 330), 150);
    });
    const duration = moves.some(m => m.kind === "seven") ? sevenMs : moves.some(showsPanel) ? panelMs : 1400;
    const timer = window.setTimeout(() => finish(sequence), duration);
    return () => { window.clearTimeout(timer); animations.forEach(animation => animation.cancel()); };
  }, [moves, at, online, sequence, finish]);
  return <div ref={layer} className="c7-batch">
    {moves.map((move, i) => {
      return <div key={i} data-move={move.kind}>
        {!["out", "seven", "save", "straight"].includes(move.kind) && <span className="c7-flight" aria-hidden="true">
          {props.face(move.card)}{move.kind === "erase" && <Eraser />}
        </span>}
      </div>;
    })}
  </div>;
}
