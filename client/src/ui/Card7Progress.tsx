import RatingBadge from "./RatingBadge";
import { useEffect, useState } from "react";
import { ArrowLeft, Medal } from "lucide-react";
import { request } from "../network/accountApi";

const titles: Record<string,string> = {
  "/mes-stats": "Mes statistiques", "/recompenses": "Médailles",
};
const measures = {
  matches: "Parties terminées", wins: "Victoires", rounds: "Manches", roundWins: "Manches gagnées",
  best: "Record de manche", bonus: "Sept numéros", out: "Éliminations", secured: "Points sécurisés",
  chances: "Secondes chances utilisées", sent: "Malus distribués", received: "Malus reçus", forced: "Pioches forcées",
};
const medals: [string, string, string, number[]][] = [
  ["Assidu","Manches jouées","rounds",[10,50,100,500]],
  ["Marathonien","Parties terminées","matches",[10,50,100,500]],
  ["Vainqueur","Parties remportées","wins",[1,10,50,100]],
  ["Invincible","Victoires consécutives","streak",[2,3,5,10]],
  ["Card7","Sept numéros distincts","bonus",[1,5,25,100]],
  ["Carton plein","Points cumulés","points",[1000,5000,25000,100000]],
  ["Recordman","Points en une manche","best",[30,50,65,78]],
  ["Audacieux","Arrêts à six numéros","six",[1,10,50,100]],
  ["Prudent","Manches sécurisées avec Stop","stops",[10,50,100,500]],
  ["Rescapé","Doublons évités","chances",[1,10,25,100]],
  ["Stratège","Dernière sur un adversaire","last",[1,10,25,100]],
  ["Casse-cou","Séries ×4 surmontées","survived",[1,5,25,50]],
];
type Profile = { stats: Record<string,number>; rating: number; ratingAt: number; name?: string };
export function Card7Progress({ path, navigate, profile }: {
  path: string; navigate: (path: string) => void; profile?: string | null;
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
  return <main className="c7-progress">
    <header><button onClick={() => fromRanking ? window.history.back() : navigate("/")}><ArrowLeft size={18}/> {fromRanking ? "Retour au classement" : "Accueil"}</button><strong>Card7</strong></header>
    <h1>{titles[path === "/mes-parties" ? "/mes-stats" : path] ?? data?.name ?? "Profil"}</h1>
    {failed ? <p role="alert">Données indisponibles. Vérifie ta connexion.</p> : !data && <p>Chargement…</p>}
    {data && stats && <>
      {path === "/recompenses" ? <>
        <p>{medals.filter(([, ,key,n]) => stats[key] >= n[0]).length} sur {medals.length} obtenues</p>
        <div className="c7-medals">{medals.map(([title, detail, key, levels]) => {
          const value = stats[key];
          const level = levels.filter(n => n <= value).length;
          return <section key={key} data-earned={level > 0}>
            <Medal aria-hidden="true"/><b>{title}</b><small>{detail}</small>
            <div aria-label={"Palier " + level + " sur 4"}>{levels.map(n => <span key={n} data-won={value >= n}>◆</span>)}</div>
            <b>{value.toLocaleString("fr-FR")} / {(levels[level] ?? levels[3]).toLocaleString("fr-FR")}</b>
          </section>;
        })}</div>
      </> : <>
        <p><RatingBadge rating={data.rating} ratingAt={data.ratingAt} showLabel /> · Moyenne {stats.rounds ? (stats.points / stats.rounds).toFixed(1) : "0"} pts par manche</p>
        {Object.entries(measures).map(([key,title]) => <section key={key}>{title}<strong>{stats[key]}</strong></section>)}
      </>}
    </>}
  </main>;
}
