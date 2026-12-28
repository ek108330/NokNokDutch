import RatingBadge from "./RatingBadge";
import Card7Medals from "./Card7Medals";
import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { request } from "../network/accountApi";

const titles: Record<string,string> = {
  "/mes-stats": "Mes statistiques",
};
const measures = {
  matches: "Parties terminées", wins: "Victoires", rounds: "Manches", roundWins: "Manches gagnées",
  best: "Record de manche", bonus: "Sept numéros", out: "Éliminations", secured: "Points sécurisés",
  chances: "Secondes chances utilisées", sent: "Malus distribués", received: "Malus reçus", forced: "Pioches forcées",
};
type Profile = { measured: number; stats: Record<string,number>; rating: number; ratingAt: number; name?: string };
export function Card7Progress({ path, navigate, profile, name }: {
  name?: string; path: string; navigate: (path: string) => void; profile?: string | null;
}) {
  const [data, setData] = useState<Profile>();
  const fromRanking = profile && window.history.state?.previous === "/joueurs";
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const load = request<Profile>("/card7/profile" + (profile ? "/" + encodeURIComponent(profile) : ""), options).then(setData);
    load.catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [path, profile]);
  const stats = data?.stats;
  if (path === "/recompenses") return <main className="archive-screen rewards-screen c7-medals">
    <header className="archive-header archive-header-inline">
      <button type="button" aria-label="Accueil" onClick={() => navigate("/")}><ArrowLeft size={18}/></button>
      <h1>Médailles</h1><strong>{name}</strong>
    </header>
    {failed ? <p role="alert">Données indisponibles. Vérifie ta connexion.</p>
      : data ? <Card7Medals stats={data.stats} measured={data.measured} /> : <p>Chargement…</p>}
  </main>;
  return <main className="c7-progress">
    <header><button onClick={() => fromRanking ? window.history.back() : navigate("/")}><ArrowLeft size={18}/> {fromRanking ? "Retour au classement" : "Accueil"}</button><strong>Card7</strong></header>
    <h1>{titles[path === "/mes-parties" ? "/mes-stats" : path] ?? data?.name ?? "Profil"}</h1>
    {failed ? <p role="alert">Données indisponibles. Vérifie ta connexion.</p> : !data && <p>Chargement…</p>}
    {data && stats && <>
      <p><RatingBadge rating={data.rating} ratingAt={data.ratingAt} showLabel /> · Moyenne {stats.rounds ? (stats.points / stats.rounds).toFixed(1) : "0"} pts par manche</p>
      {Object.entries(measures).map(([key,title]) => <section key={key}>{title}<strong>{stats[key]}</strong></section>)}
    </>}
  </main>;
}
