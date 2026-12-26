import { useEffect, useState } from "react";
import { ArrowLeft, Medal } from "lucide-react";
import { request } from "../network/accountApi";

const titles: Record<string,string> = {
  "/mes-stats": "Mes statistiques", "/recompenses": "Médailles", "/joueurs": "Classement", "/mes-parties": "Historique",
};
const measures = {
  matches: "Parties", wins: "Victoires", rounds: "Manches", roundWins: "Manches gagnées",
  best: "Record de manche", bonus: "Sept numéros", out: "Éliminations", secured: "Points sécurisés",
  chances: "Secondes chances utilisées", sent: "Malus distribués", received: "Malus reçus", forced: "Pioches forcées",
};
const medals: [string, string, string, number][] = [
  ["Sept magnifique","Sept numéros distincts","bonus",1], ["Survivant","Seconde chance utilisée","chances",1],
  ["Intouchable","Manches consécutives sans élimination","streak",5], ["Prudent","Manches sécurisées","stops",10],
  ["Audacieux","Pioche avec six numéros","daring",1], ["Saboteur","Malus distribués","sent",10],
  ["Dernier mot","Carte Dernière attribuée","last",1], ["Avalanche","Carte ×4 attribuée","four",1],
  ["Miraculé","Série de quatre pioches surmontée","survived",1], ["Collectionneur","Points cumulés","points",500],
  ["Champion","Partie remportée","wins",1], ["Remontada","Victoire après une dernière place","comeback",1],
];
type Profile = {
  stats: Record<string,number>; rating: number; name?: string;
  history?: { match: string; number: number; at: string; before: number; after: number; ranked: boolean;
    result: { points: number; total: number; won: boolean; roundWon: boolean; status: string } }[];
};
type Ranking = { id: string; name: string; rn: number; rated: number }[];

export function Card7Progress({ path, navigate, profile }: {
  path: string; navigate: (path: string) => void; profile?: string | null;
}) {
  const [data, setData] = useState<Profile>();
  const [ranking, setRanking] = useState<Ranking>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const load = path === "/joueurs" ? request<Ranking>("/card7/ranking", options).then(setRanking)
      : request<Profile>("/card7/profile" + (profile ? "/" + encodeURIComponent(profile) : ""), options).then(setData);
    load.catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [path, profile]);
  const stats = data?.stats;
  return <main className="c7-progress">
    <header><button onClick={() => navigate("/")}><ArrowLeft size={18}/> Accueil</button><strong>Card7</strong></header>
    <h1>{titles[path] ?? data?.name ?? "Profil"}</h1>
    {failed ? <p role="alert">Données indisponibles. Vérifie ta connexion.</p> : !ranking && !data && <p>Chargement…</p>}
    {ranking && <>
      <p>RN sur 100 · Manches classées entre comptes éligibles</p>
      {!ranking.length && <p>Aucun joueur classé pour le moment.</p>}
      {ranking.map((p,i) => <button key={p.id} onClick={() => navigate("/joueurs/" + p.id)}>
        {i + 1}. {p.name}<b>{p.rn.toFixed(2)}</b></button>)}
    </>}
    {data && stats && <>
      {path === "/recompenses" ? <>
        <p>{medals.filter(([, ,key,n]) => stats[key] >= n).length} sur {medals.length} obtenues</p>
        {medals.map(([title, detail, key, n]) => <section key={key} data-earned={stats[key] >= n}>
          <Medal aria-hidden="true"/><div><b>{title}</b><small>{detail}</small></div>
          <strong>{stats[key] >= n ? "Acquise" : stats[key] + "/" + n}</strong></section>)}
      </> : path === "/mes-parties" ? <>
        <p>Les 100 dernières manches terminées</p>
        {!data.history?.length && <p>Aucune manche enregistrée.</p>}
        {data.history?.map(({ match, number, at, before, after, ranked, result },i) => <div key={match + number}>
          {data.history?.[i-1]?.match !== match && <h2>{new Date(Number(at)).toLocaleString("fr-FR")} · {ranked ? "Classé" : "Non classé"}</h2>}
          <section><div>Manche {number} · {result.points} pts
            <small>{result.won ? "Victoire" : result.roundWon ? "Manche gagnée" : result.status === "out" ? "Éliminé" : result.status === "left" ? "Départ" : "Total " + result.total + " pts"}</small></div>
            <strong>RN {before.toFixed(1)} → {after.toFixed(1)}</strong></section>
        </div>)}
      </> : <>
        <p>Manches classées · RN {data.rating.toFixed(2)} · Moyenne {stats.rounds ? (stats.points / stats.rounds).toFixed(1) : "0"} pts par manche</p>
        {!profile && <button onClick={() => navigate("/mes-parties")}>Historique des manches →</button>}
        {Object.entries(measures).map(([key,title]) => <section key={key}>{title}<strong>{stats[key]}</strong></section>)}
      </>}
      {!profile && <nav>{Object.entries(titles).filter(([url]) => url !== path).map(([url,title]) =>
        <button key={url} onClick={() => navigate(url)}>{title}</button>)}</nav>}
    </>}
  </main>;
}
