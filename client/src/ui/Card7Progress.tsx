import { PlayerPodium } from "./RatingPodium";
import { ProfileLink } from "./ScreenLink";
import { serverNow } from "../network/serverClock";
import RatingBadge from "./RatingBadge";
import PlayerAvatar from "./PlayerAvatar";
import { useEffect, useState } from "react";
import { ArrowLeft, Medal } from "lucide-react";
import { request } from "../network/accountApi";

const titles: Record<string,string> = {
  "/mes-stats": "Mes statistiques", "/recompenses": "Médailles", "/joueurs": "Classement",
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
  ["Recordman","Points en une manche","best",[50,75,100,125]],
  ["Audacieux","Arrêts à six numéros","six",[1,10,50,100]],
  ["Prudent","Manches sécurisées avec Stop","stops",[10,50,100,500]],
  ["Rescapé","Doublons évités","chances",[1,10,25,100]],
  ["Stratège","Dernière sur un adversaire","last",[1,10,25,100]],
  ["Casse-cou","Séries ×4 surmontées","survived",[1,5,25,50]],
];
type Profile = { stats: Record<string,number>; rating: number; ratingAt: number; name?: string };
type Ranking = { id: string; name: string; rn: number; ratingAt: number; rounds: number; wins: number; week: number | null }[];

function Directory({ ranking, navigate }: { ranking: Ranking; navigate: (path: string) => void }) {
  const columns = ["Rang","Nom","Manches","Victoires","RN","7j"];
  const [query, search] = useState("");
  const [sort, setSort] = useState({ column: 4, direction: -1 });
  const [now, tick] = useState(serverNow);
  const next = ranking.reduce((t,p) => p.ratingAt > now ? Math.min(t,p.ratingAt) : t, Infinity);
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => tick(serverNow()), Math.max(0,next-serverNow()+10));
    return () => clearTimeout(timer);
  }, [next]);
  const ranks = new Map(ranking.filter(p => p.ratingAt <= now).map((p,i) => [p.id, i+1]));
  const players = ranking.map(p => ({ ...p, rank: ranks.get(p.id) ?? 0, rate: p.rounds ? p.wins / p.rounds : 0 }));
  const visible = players.filter(p => p.name.toLowerCase().includes(query.trim().toLowerCase())).sort((a,b) => {
    if ([0,4,5].includes(sort.column) && (!a.rank || !b.rank))
      return Number(!a.rank) - Number(!b.rank) || a.name.localeCompare(b.name,"fr");
    return sort.direction * [a.rank-b.rank, a.name.localeCompare(b.name,"fr"), a.rounds-b.rounds,
      a.rate-b.rate, a.rn-b.rn, (a.week ?? 0)-(b.week ?? 0)][sort.column];
  });
  return <>
    <div className="c7-search"><input type="search" aria-label="Rechercher un joueur" placeholder="Rechercher un joueur"
      value={query} onChange={event => search(event.target.value)} /></div>
    <PlayerPodium players={players.filter(p => p.rank)} navigate={navigate} label="Podium RN"
      renderScore={p => <RatingBadge className="podium-rating" rating={p.rn} showLabel />} />
    <table className="directory-ranking" aria-label="Classement des joueurs">
      <colgroup><col className="directory-rank"/><col/><col className="directory-rounds"/><col className="directory-win-rate"/>
        <col style={{width:"13%"}}/><col className="directory-rating-week"/></colgroup>
      <thead><tr>{columns.map((label,column) => <th key={label} scope="col"
        aria-sort={column === sort.column ? sort.direction === 1 ? "ascending" : "descending" : undefined}>
        <button onClick={() => setSort({ column, direction: column === sort.column ? -sort.direction : column < 2 ? 1 : -1 })}>
          {label}{column === sort.column && <span className="directory-sort-indicator" />}</button>
      </th>)}</tr></thead>
      <tbody>{visible.map(p => <tr key={p.id} data-place={p.rank && p.rank <= 3 ? p.rank : undefined}>
        <td><span className="directory-position">{p.rank || "—"}</span></td>
        <th scope="row"><span className="directory-player"><PlayerAvatar id={p.id} name={p.name} accountId={p.id} mini />
          <ProfileLink accountId={p.id} navigate={navigate}>{p.name}</ProfileLink></span></th>
        <td>{p.rounds}</td><td>{Math.round(p.rate*100)} %</td><td><RatingBadge rating={p.rn} ratingAt={p.ratingAt}/></td>
        <td>{!p.rank || p.week == null ? "—" : Math.round(p.week)}</td>
      </tr>)}</tbody>
    </table>
  </>;
}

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
    <h1>{titles[path === "/mes-parties" ? "/mes-stats" : path] ?? data?.name ?? "Profil"}</h1>
    {failed ? <p role="alert">Données indisponibles. Vérifie ta connexion.</p> : !ranking && !data && <p>Chargement…</p>}
    {ranking && <Directory ranking={ranking} navigate={navigate} />}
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
