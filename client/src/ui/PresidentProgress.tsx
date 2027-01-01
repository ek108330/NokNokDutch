import { useEffect, useState } from "react";
import { ArrowLeft, Crown, Award, Flag, ThumbsDown, Skull, Footprints, RefreshCcw, Undo2, SkipForward, Reply, LockKeyhole, TrendingUp, TrendingDown, Swords, Castle } from "lucide-react";
import { request } from "../network/accountApi";
import { levels, thresholds } from "../../../shared/rewards.json";
import { botDifficultyLabel } from "../../../shared/botDifficulty";
import type { Account } from "../../../shared/statistics";
import type { PresidentProfile } from "../../../shared/president";
import { MedalGroups, type Medal } from "./Card7Medals";
import { PresidentRole, ResultsList } from "./PresidentRoles";
import RatingBadge from "./RatingBadge";
import PlayerAvatar from "./PlayerAvatar";

const limits = { ...thresholds, 10: [1,2,3,4,5,7,10] };
const medals: Medal[] = [
  ["0", "Président", Crown, limits[1000], "Termine une manche à la première place."],
  ["1", "Vice-président", Award, limits[1000], "Termine une manche en tant que vice-président."],
  ["2", "Neutre", Flag, limits[1000], "Termine une manche à une place neutre."],
  ["3", "Vice-trou du cul", ThumbsDown, limits[1000], "Termine une manche en tant que vice-trou du cul."],
  ["4", "Trou du cul", Skull, limits[1000], "Termine une manche en tant que trou du cul."],
  ["5", "Vétéran", Footprints, limits[5000], "Termine une manche, quel que soit ton classement."],
  ["6", "Révolutionnaire", RefreshCcw, limits[100], "Déclenche une révolution qui inverse l’ordre des cartes."],
  ["7", "Contre-révolutionnaire", Undo2, limits[100], "Rétablis l’ordre normal en déclenchant une contre-révolution."],
  ["8", "Passe ton tour", SkipForward, limits[5000], "Provoque le saut d’un adversaire en égalant la combinaison précédente."],
  ["9", "Retour à l’envoyeur", Reply, limits[5000], "Contre un saut en jouant à ton tour une combinaison identique."],
  ["10", "Le verrouilleur", LockKeyhole, limits[5000], "Clôture une série avec un ou plusieurs 2."],
  ["11", "Comeback", TrendingUp, limits[500], "Passe de trou du cul à Président dès la manche suivante, à 4 joueurs ou plus."],
  ["12", "Dégringolade", TrendingDown, limits[500], "Passe de Président à trou du cul dès la manche suivante."],
  ["13", "Le coup d’État", Swords, limits[10], "Vide ta main en déclenchant une révolution sans subir de pénalité."],
  ["14", "Dictateur", Castle, limits[10], "Reste Président pendant 5 manches consécutives à 4 joueurs ou plus."],
];
const groupsData = ["Positions", "Jeu", "Exploits"].map((title,i) => ({ title, items: medals.slice(i*5,i*5+5) }));
const percent = (n: number, total: number) => (total ? n / total : 0).toLocaleString("fr", { style:"percent", maximumFractionDigits:1 });
const labels = ["Révolutions déclenchées", "Contre-révolutions", "Sauts provoqués", "Sauts contrés", "Séries clôturées avec un 2"];
const pages: Record<string,string> = { "/president/session":"Bilan de session", "/recompenses":"Médailles", "/mes-stats":"Mes stats", "/joueurs":"Classement", "/mes-parties":"Mes parties" };

export function PresidentUnlock({ round, me }: { round: number; me: string }) {
  const [unlocked, setUnlocked] = useState<string[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    request<PresidentProfile>("/president/profile", {signal:controller.signal}).then(profile => {
      if (profile.recent[0]?.number !== round || profile.recent[0]?.me !== me) return;
      setUnlocked(medals.flatMap(([,name,,steps],i) => steps.flatMap((step,tier) =>
        profile.counts[i] >= step && profile.counts[i] - profile.lastCounts[i] < step
          ? [name + " · " + levels[tier].name + " · " + step] : [])));
    }).catch(() => {});
    return () => controller.abort();
  }, [round, me]);
  return unlocked.length > 0 && <details className="pr-medal">
    <summary>🏅 {unlocked.length === 1 ? unlocked[0] : unlocked.length + " médailles débloquées"}</summary>
    {unlocked.map(item => <p key={item}>{item}</p>)}
  </details>;
}

function Session({ data, navigate }: { data: PresidentProfile; navigate: (url:string) => void }) {
  const count = data.counts[5];
  return <><section className="pr-paper">
    <h2>Résultats depuis ta connexion</h2>
    <div className="pr-metric">Parties gagnées<strong>{data.victories} sur {data.games}</strong></div>
    <div className="pr-metric">Manches gagnées<strong>{data.counts[0]} sur {count} · {percent(data.counts[0],count)}</strong></div>
    <div className="pr-metric">Points cumulés<strong>{data.points}</strong></div>
    <div className="pr-metric">Meilleure manche<strong>{data.bestScore} pts</strong></div>
  </section>
  <section className="pr-paper"><h2>Stratégie</h2>
    {labels.map((label,i) => <div className="pr-metric" key={label}>{label}<strong>{data.counts[i+6]}</strong></div>)}
    <div className="pr-metric">Fins de manche pénalisées<strong>{data.penalties}</strong></div>
  </section>
  <section className="pr-paper"><h2>Records de la session</h2>
    <div className="pr-metric">Victoires consécutives<strong>{data.mostWins}</strong></div>
    <div className="pr-metric">Manches de suite sans finir dernier<strong>{data.mostSafe}</strong></div>
  </section>
  <Rivals rivals={data.rivals}/>
  <button className="pr-link" onClick={() => navigate("/mes-parties")}>Bilan de la table ›</button></>;
}

function History({ recent }: Pick<PresidentProfile,"recent">) {
  const games = [...new Set(recent.map(r => r.match))];
  return <>{!recent.length && <p>Aucune manche terminée.</p>}{games.map((id,i) => {
    const rows = recent.filter(r => r.match === id);
    const last = rows[0];
    const totals = [...last.results].sort((a,b) => b.total - a.total || b.wins - a.wins);
    const pairs = new Map<string,number>();
    for (const { interactions } of rows) for (const { type, from, to } of interactions) {
      const pair = type + " · " + from + (type === "Échange" ? " ⇄ " : " → ") + to;
      pairs.set(pair, (pairs.get(pair) ?? 0) + 1);
    }
    const leaders = [0,6,10].map(index => {
      const counts = new Map<string, number>();
      for (const { events } of rows) for (const {name, counts:values} of events)
        counts.set(name, (counts.get(name) ?? 0) + values[index]);
      return [...counts].sort((a,b) => b[1]-a[1])[0];
    });
    return <details className="pr-paper" key={id} open={!i}>
      <summary>{new Date(last.date).toLocaleDateString("fr")} · {last.number} manche(s) · {totals.length} joueurs</summary>
      <h2>Classement général</h2>
      {totals.map((p,j) => <div key={p.id} className="pr-metric"><b>{j+1} · {p.name}</b> {p.wins} victoire(s) <strong>{p.total} pts</strong></div>)}
      <h2>Médailles individuelles</h2>
      {leaders.map(([name,total],j) => total > 0 && <div className="pr-metric" key={j}>{["Président",labels[0],labels[4]][j]}<strong>{name} × {total}</strong></div>)}
      <h2>Interactions et rivalités</h2>
      {[...pairs].sort((a,b) => b[1]-a[1]).slice(0,5).map(([label,n]) => <div className="pr-metric" key={label}>{label}<strong>× {n}</strong></div>)}
      {rows.map(r => <details key={r.number}><summary>Manche {r.number}</summary><ResultsList rows={r.results} me={r.me}/></details>)}
    </details>;
  })}</>;
}

function Rivals({ rivals }: Pick<PresidentProfile,"rivals">) {
  const ratio = (r: typeof rivals[number]) => r.ahead / r.rounds;
  return <>{["Rivaux réguliers","Joueurs dominés","Bêtes noires"].map((title,i) => {
    const entries = rivals.filter(r => !i || (i === 1 ? ratio(r) > .5 : ratio(r) < .5));
    if (i) entries.sort((a,b) => (ratio(a)-ratio(b)) * (i === 1 ? -1 : 1));
    return entries.length > 0 && <section className="pr-paper" key={i}><h2>{title}</h2>
      {entries.slice(0,6).map(r => <div className="pr-metric" key={r.name+r.difficulty}>
        <b>{r.name}<small>{botDifficultyLabel(r.difficulty)}</small></b>
        {percent(r.ahead,r.rounds)}<strong>{r.ahead} V · {r.rounds-r.ahead} D</strong></div>)}
    </section>;
  })}</>;
}

function Stats({ data, account, navigate }: { data: PresidentProfile; account: Account; navigate: (url:string) => void }) {
  const { counts, points, trend } = data;
  const n = counts[5];
  const unlocked = medals.reduce((sum,m,i) => sum + m[3].filter(v => counts[i]>=v).length,0);
  const [days, setDays] = useState(7);
  const [now] = useState(Date.now);
  const dots = trend.filter(t => t.date >= now-days*86400000);
  return <>
    <div className="pr-metric pr-profile"><PlayerAvatar id={account.id} accountId={account.id} name={account.name}/>
      <b>{account.name}</b><RatingBadge rating={data.rating} showLabel/><strong>{percent(counts[0],n)} gagnées</strong></div>
    <div className="pr-summary">{[["Parties",data.games,data.victories+" gagnée"+(data.victories>1?"s":"")],["Manches",n,counts[0]+" gagnée"+(counts[0]>1?"s":"")],
      ["Points",points,(n ? points/n : 0).toLocaleString("fr",{maximumFractionDigits:1})+" / manche"]].map(([label,value,info]) =>
        <div className="pr-paper" key={label}>{label}<strong>{value}</strong><small>{info}</small></div>)}</div>
    <section className="pr-paper"><h2>Positions en fin de manche</h2>
      {counts.slice(0,5).map((count,i) => <div key={i} className="pr-metric pr-bars"><PresidentRole role={i}/>
        <progress value={count} max={n || 1}/><strong>{count}</strong>{percent(count,n)}</div>)}
    </section>
    <section className="pr-paper"><h2>Actions de jeu</h2>
      {labels.map((label,i) => <div className="pr-metric" key={label}>{label}<strong>{counts[i+6]}</strong></div>)}
      <div className="pr-metric">Fins de manche pénalisées<strong>{data.penalties}</strong></div>
      <div className="pr-metric">Séries remportées<strong>{data.series}</strong></div>
      <div className="pr-metric">Record de présidences à 4 et plus<strong>{data.best}</strong></div>
    </section>
    <button className="pr-link" onClick={() => navigate("/recompenses")}>Mes médailles · {unlocked} / 105 ›</button>
    <button className="pr-link" onClick={() => navigate("/mes-parties")}>Historique des parties ›</button>
    <section className="pr-paper"><h2>Évolution de l’indice RN</h2>
      {!trend.length ? <p>Les manches contre des bots ne modifient pas l’indice RN.</p> : <>
        <button onClick={() => setDays(7)}>1 semaine</button><button onClick={() => setDays(30)}>1 mois</button>
        <svg viewBox="0 0 300 110" role="img" aria-label="Évolution du RN"><polyline fill="none" stroke="#95173b" strokeWidth="2"
          points={dots.map(({value},i) => [5+i*290/Math.max(1,dots.length-1),105-value].join(",")).join(" ")}/></svg></>}
    </section><Rivals rivals={data.rivals}/>
  </>;
}

export function PresidentProgress({ path, navigate, account }: { path:string; navigate:(path:string)=>void; account:Account }) {
  const [profile,setProfile] = useState<PresidentProfile>();
  const [error,setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const since = path === "/president/session" ? "?since=" + (sessionStorage.getItem("president-session") ?? "0") : "";
    request<PresidentProfile>("/president/profile" + since, {signal:controller.signal}).then(setProfile)
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [account.id, path]);
  const rewards = path === "/recompenses";
  return <main className={"pr-progress archive-screen c7-medals" + (rewards ? " rewards-screen" : "")}>
    <header className="archive-header archive-header-inline">
      <button aria-label="Accueil" onClick={() => navigate("/")}><ArrowLeft size={19}/></button>
      <h1>{pages[path]}</h1><strong>♛ Président</strong>
    </header>
    {error ? <p role="alert">Données indisponibles.</p> : !profile ? <p>Chargement…</p> :
      rewards ? <MedalGroups stats={Object.fromEntries(profile.counts.entries())} measured={profile.counts[5]} groupsData={groupsData}/> :
      path === "/president/session" ? <Session data={profile} navigate={navigate}/> :
      path === "/mes-parties" ? <History recent={profile.recent}/> :
      path === "/joueurs" ? <><div className="pr-paper"><h2>Classement du Président</h2>
        <div className="pr-metric">{account.name}<RatingBadge rating={profile.rating} showLabel/></div>
      </div><Rivals rivals={profile.rivals}/></> : <Stats data={profile} account={account} navigate={navigate}/>}
  </main>;
}
