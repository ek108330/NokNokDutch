import { useId, type RefObject } from "react";
import { X } from "lucide-react";
import { games as defaults } from "../config/games";

export default function HomeGames({ games = defaults, dialog, selected, onSelect }: {
  games?: typeof defaults;
  dialog: RefObject<HTMLDialogElement | null>;
  selected: string;
  onSelect: (id: string) => void;
}) {
  const title = useId();
  return <dialog className="hub-management game-settings home-theme-dialog" aria-labelledby={title} ref={dialog}>
    <header className="settings-heading">
      <h2 id={title}>Jeux</h2>
      <button type="button" className="settings-close" aria-label="Fermer les jeux" autoFocus
        onClick={() => dialog.current?.close()}><X size={19} aria-hidden="true" /></button>
    </header>
    <div className="home-theme-options">
      {games.map(({ id, name, logo }) => (
        <button type="button" data-game={id} key={id} aria-pressed={selected === id} onClick={() => { onSelect(id); dialog.current?.close(); }}>
          <img src={logo} alt={name} width="100%" />
        </button>
      ))}
    </div>
  </dialog>;
}
