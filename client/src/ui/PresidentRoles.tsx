import { titles, type Result } from "../../../shared/president";

const art = {
  crown: <><path d="M2 6 7 11 12 3 17 11 22 6 19 18H5Z" fill="#ffca34" stroke="#985108" strokeWidth="1.25" strokeLinejoin="round"/><path d="M5 19H19V21H5Z" fill="#e69a0a" stroke="#935304"/><g fill="#ffc822" stroke="#99581c"><circle cx="2.2" cy="6" r="1.55"/><circle cx="12" cy="2.8" r="1.7"/><circle cx="21.8" cy="6" r="1.55"/></g><path fill="#fff09f" d="M5 10 10 15H7Z"/><path fill="#b10f44" d="m12 9 2.5 4-2.5 3-2.5-3Z"/></>,
  sash: <><path d="M1 4 6 1 21 17 15 21Z" fill="#fff" stroke="#521025" strokeWidth=".8"/><path d="M1 4 3 2.85 18 19 15 21Z" fill="#123d99"/><path d="M4.6 1.95 6 1 21 17 19 18.5Z" fill="#ed2939"/><path d="M14 17 11 23 16 21 18 24 18 18M17 16 23 17 21 21 23 23 17 20Z" fill="#c9953e" stroke="#925019" strokeWidth=".7"/><circle cx="17" cy="17" r="4" fill="#f3b92b" stroke="#a06a14"/><circle cx="17" cy="17" r="2" fill="#fff4b7"/></>,
  swiss: <><rect x="2" y="2" width="20" height="20" rx="2" fill="#e32129" stroke="#b41026" strokeWidth=".7"/><path d="M10 5h4v5h5v4h-5v5h-4v-5H5v-4h5Z" fill="white"/></>,
  poo: <><path d="M5 21C0 21-.5 15 4 14Q2 10 7 9 5 6 10 5 13 4 11 1 19 3 17 9 21 9 20 14C25 15 24 21 19 21Z" fill="#955434" stroke="#542813" strokeWidth="1.2"/><path d="M3 17Q4 19 10 19H21Q20 21 17 21H6Z" fill="#643518"/><path d="M8 8Q11 7 14 7" stroke="#ca8959" strokeWidth="1.6" strokeLinecap="round"/><g fill="#fff"><ellipse cx="8.5" cy="12" rx="2.55" ry="3"/><ellipse cx="15.5" cy="12" rx="2.55" ry="3"/></g><g fill="#251414"><circle cx="9" cy="12.2" r="1.25"/><circle cx="15" cy="12.2" r="1.25"/></g><path d="M8 16Q12 21 16 16Z" fill="white"/></>,
};

export function PresidentRole({ role, iconOnly }: { role: number; iconOnly?: boolean }) {
  const marks = [[art.crown, art.sash], [art.sash], [art.swiss], [art.poo], [art.poo, art.poo]][role];
  return <span className="pr-role" role={iconOnly ? "img" : undefined} aria-label={iconOnly ? titles[role] : undefined} title={titles[role]}><span aria-hidden="true">{marks.map((mark, i) =>
    <svg key={i} viewBox="0 0 24 24">{mark}</svg>)}</span>{!iconOnly && titles[role]}</span>;
}

export function ResultsList({ rows, me }: { rows: Result[]; me: string }) {
  return <ol className="pr-lines">{rows.map((row, i) =>
    <li key={row.id} data-me={row.id === me}>
      <span>{i+1}</span><b>{row.name}</b><PresidentRole role={row.role}/><strong>+{row.score}</strong>
    </li>)}</ol>;
}
