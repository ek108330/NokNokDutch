import { useEffect, useState } from "react";
import { socket } from "../network/socket";

type Activity = { onlinePlayers: number; rounds24h: number; roundsTotal: number };
const format = new Intl.NumberFormat("fr");
const display = (value: number | undefined) => value === undefined ? "—" : format.format(value);

export default function HomeActivity({ ready, guestToken, card7 }: { card7?: boolean; ready: boolean; guestToken?: string }) {
  const [activity, setActivity] = useState<Activity>();

  useEffect(() => {
    if (!ready) return;
    let active = true;
    let pending = false;
    function refresh() {
      if (document.hidden || !socket.connected || pending) return;
      pending = true;
      socket.timeout(5_000).emit("home:activity", card7 ? { gameId: "card7", guestToken } : guestToken, (error: Error | null, snapshot?: Activity) => {
        pending = false;
        if (active && !error && snapshot) setActivity(snapshot);
      });
    }

    refresh();
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [ready, guestToken, card7]);

  const onlinePlayers = activity?.onlinePlayers;
  return <p className="home-activity">
    {display(onlinePlayers)} {onlinePlayers === 1 ? "joueur" : "joueurs"} en ligne / Manches jouées ces 24h : {display(activity?.rounds24h)}, total : {display(activity?.roundsTotal)}.
  </p>;
}
