import { useEffect, useState } from "react";
import { roundStartMs } from "../../../shared/roundTiming.json";
import { serverNow } from "../network/serverClock";
import { UpcomingTableArt } from "./GameTable";
import PerimeterClock from "./PerimeterClock";

export function LaunchCountdown({ at, round, local = false }: { at: number; round: number; local?: boolean }) {
  const clock = local ? Date.now : serverNow;
  const [now, update] = useState(clock);
  useEffect(() => {
    const timer = setInterval(() => update(clock()), 40);
    return () => clearInterval(timer);
  }, [clock]);
  const remaining = Math.max(0, at - now);
  return <main className="game-screen">
    <UpcomingTableArt roundNumber={round} />
    <section className="table-pause-panel first-game-countdown" aria-labelledby="first-game-title">
      <h1 id="first-game-title">{round === 1 ? "La partie va commencer" : "Manche suivante"}</h1>
      <PerimeterClock remaining={remaining} duration={roundStartMs} label={round === 1 ? "Début de la partie dans" : "Manche suivante dans"} />
      <strong className="pause-countdown-number" aria-hidden="true">{Math.max(1, Math.ceil(remaining / 1000))}</strong>
    </section>
  </main>;
}
