import { useId, useState } from "react";
import { Axe, Banknote, Bomb, ChartNoAxesColumnIncreasing, Crown, Diamond, Flame, Footprints,
  Gavel, Heart, Octagon, ShieldPlus, Star, Wind, Zap, type LucideIcon } from "lucide-react";
import { levels } from "../../../shared/rewards.json";
import { RewardCategoryTile, RewardTierDialog } from "./RewardsPanel";
import { rewardNumber } from "./rewardLabels";
import "./Card7Medals.css";

const thousand = [1, 5, 25, 100, 250, 500, 1000];
const hundred = [1, 3, 5, 10, 25, 50, 100];
export type Medal = [string, string, LucideIcon, number[], string];
const game: Medal[] = [
  ["rounds", "Infatigable", Footprints, [1, 10, 50, 250, 1000, 5000, 10000], "Joue des manches"],
  ["roundWins", "Dominateur", Crown, thousand, "Remporte des manches"],
  ["points", "Millionnaire", Banknote, [1, 100, 1000, 10000, 50000, 250000, 1000000], "Cumule des points"],
  ["straights", "Maître des suites", ChartNoAxesColumnIncreasing, thousand, "Réalise des suites de numéros consécutifs"],
  ["stops", "Prudent", Octagon, thousand, "Arrête-toi volontairement"],
  ["eliminations", "Bourreau", Axe, thousand, "Élimine des adversaires avec les pioches que tu leur imposes"],
  ["last", "Dictateur", Gavel, thousand, "Impose la carte Dernière à un adversaire"],
  ["four", "Tempête", Wind, thousand, "Impose la carte ×4 à un adversaire"],
  ["combos", "Invincible", Flame, hundred, "Gagne cinq manches de suite pour un combo. Dix victoires consécutives valent deux combos"],
  ["malusPoints", "Destructeur", Bomb, [1, 25, 100, 250, 1000, 2500, 5000], "Cumule les points de malus distribués aux adversaires. Un −2 et un −4 rapportent 6 points"],
];
const luck: Medal[] = [
  ["trio", "Le gros lot", Diamond, hundred, "Réunis 10, 11 et 12 dans la même main, une fois par manche"],
  ["doubles", "Double miracle", Heart, hundred, "Utilise deux secondes chances dans une même manche"],
  ["forcedSeven", "Béni des dieux", Zap, hundred, "Obtiens un 7 d’or sur une pioche imposée"],
  ["survived", "Survivant", ShieldPlus, [1, 5, 10, 25, 50, 100, 200], "Survis aux quatre pioches d’une carte ×4"],
  ["jackpots", "Jackpot", Star, [1, 2, 3, 4, 5, 7, 10], "Réalise un 7 d’or avec sept numéros consécutifs"],
];

function Medallion({ Icon, tier, threshold, locked }: {
  Icon: LucideIcon; tier: number; threshold?: number; locked: boolean;
}) {
  const id = useId();
  const { foil } = levels[tier];
  const paint = `url(#${id})`;
  const label = threshold ? rewardNumber.format(threshold) : "?";
  return <svg className="reward-card" viewBox="0 0 108 138" data-locked={locked || undefined} aria-hidden="true">
    <defs><linearGradient id={id} x1="5%" y1="0%" x2="95%" y2="100%">
      {foil.map((color, i) => <stop key={i} stopColor={color} offset={i / (foil.length - 1)} />)}
    </linearGradient></defs>
    <path d="M27 58 16 117l21-12 12 16 6-57 9 57 10-17 20 11-13-57" fill="#ba3748" stroke="#f4976d" strokeWidth="2" />
    <circle cx="54" cy="50" r="45" fill="#6d492a" />
    <circle cx="54" cy="50" r="43" fill={paint} stroke="#fff1bc" strokeWidth="2" />
    <circle cx="54" cy="50" r="36" fill="none" stroke="#623f2777" strokeWidth="2" />
    <circle cx="54" cy="50" r="32" fill="#172339" stroke="#fff1bc" strokeWidth="1.5" />
    <Icon x="31" y="27" size={46} color={foil[0]} strokeWidth={2.3} />
    <path d="M8 91H100L91 108 100 125H8L17 108Z" fill={paint} stroke="#fff1bc" strokeWidth="2" />
    <text className="reward-card-number" x="54" y="116" fill="#172339"
      fontSize={label.length >= 8 ? 13 : label.length >= 5 ? 19 : 24}>{label}</text>
  </svg>;
}

export default function Card7Medals({ stats, measured }: { stats: Record<string, number>; measured: number }) {
  return <MedalGroups stats={stats} measured={measured} groupsData={[{ title: "Jeu", items: game }, { title: "Chance", items: luck }]}/>;
}

export function MedalGroups({ stats, measured, groupsData }: {
  stats: Record<string, number>; measured: number; groupsData: { title: string; items: Medal[] }[];
}) {
  const [selected, setSelected] = useState<string>();
  const detailId = useId();
  function collection([icon, name, Icon, thresholds, description]: Medal) {
    const count = stats[icon] ?? 0;
    const unknown = !measured && stats.rounds > 0 && ["eliminations", "malusPoints", "trio"].includes(icon);
    const badges = thresholds.filter(n => n <= count).map((_, tier) => ({ tier }));
    return { icon, name, thresholds, description, count, unknown, badges,
      renderCard: (tier: number, locked: boolean) => <Medallion Icon={Icon} tier={tier} locked={locked}
        threshold={unknown && selected !== icon ? undefined : thresholds[tier]} /> };
  }
  const groups = groupsData.map(({ title, items }) => ({ title, items: items.map(collection) }));
  const all = groups.flatMap(group => group.items);
  const expanded = all.find(item => item.icon === selected);
  const subtotal = (items: typeof all) => items.reduce((sum, item) => sum + item.badges.length, 0);
  const unlocked = subtotal(all);
  const total = all.length * levels.length;
  return <div className="rewards-overview">
    <div className="reward-global">
      <strong>{unlocked} / {total} médailles débloquées — {(unlocked / total).toLocaleString("fr", { style: "percent", maximumFractionDigits: 2 })}</strong>
      <progress aria-label="Progression globale des médailles" value={unlocked} max={total} />
    </div>
    {groups.map(({ title, items }) => <section key={title} className="archive-card rewards-panel reward-group" aria-label={title}>
      <div className="tournament-collection-heading">
        <h2>{title}</h2><strong>{subtotal(items)} médaille{subtotal(items) === 1 ? " débloquée" : "s débloquées"}</strong>
      </div>
      {items.map((item, index) => index % 5 === 0 && <div key={item.icon} className="reward-grid">
        {items.slice(index, index + 5).map(entry => <RewardCategoryTile key={entry.icon} collection={entry}
          isOpen={selected === entry.icon} unread={false} detailId={detailId} onOpen={() => setSelected(entry.icon)} />)}
      </div>)}
    </section>)}
    {all.some(item => item.unknown) && <small>? = historique indisponible</small>}
    {expanded && <RewardTierDialog key={expanded.icon} collection={expanded} id={detailId}
      onInspect={() => {}} onClose={() => setSelected(undefined)} />}
  </div>;
}
