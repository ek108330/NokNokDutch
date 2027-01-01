import { PresidentRules } from "./PresidentOptions";
import { Card7Rules } from "./Card7";
import { useId, useState, type RefObject } from "react";
import { BookOpen, GraduationCap, LogOut, UserRound, Users, X } from "lucide-react";
import HubManagement, { InterruptConfirmation, type HubManagementOptions } from "./HubManagement";
import Rules from "./Rules";

type Props = {
  dialog: RefObject<HTMLDialogElement | null>;
  musicVolume: number;
  effectsVolume: number;
  onMusicVolumeChange: (value: number) => void;
  onEffectsVolumeChange: (value: number) => void;
  hapticsEnabled: boolean;
  onHapticsChange: (enabled: boolean) => void;
  onGames?: () => void;
  president?: boolean;
  card7?: boolean;
  home?: boolean;
  management?: HubManagementOptions;
  onEndGame?: () => void;
  onAccount?: () => void;
  onTutorial?: () => void;
  onSignOut?: () => Promise<void>;
  onLeave?: () => void;
};

function VolumeSlider({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  const id = useId();
  return <div className="settings-volume">
    <label htmlFor={id}>{label}</label>
    <output htmlFor={id}>{value} %</output>
    <input id={id} type="range" min={0} max={100} value={value}
      aria-valuetext={value === 0 ? "Coupé" : `${value} %`} onChange={(event) => onChange(event.target.valueAsNumber)} />
  </div>;
}

export default function GameSettings({ president, card7, dialog, musicVolume, effectsVolume, onMusicVolumeChange, onEffectsVolumeChange,
  hapticsEnabled, onHapticsChange, home, onGames, management, onEndGame, onAccount, onTutorial, onSignOut, onLeave }: Props) {
  const title = useId();
  const [panel, setPanel] = useState<"settings" | "rules" | "table" | "end">("settings");
  const GameRules = president ? PresidentRules : card7 ? Card7Rules : Rules;
  const showRules = panel === "rules";
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");

  async function disconnect() {
    if (!onSignOut) return;
    setSigningOut(true);
    setSignOutError("");
    try {
      await onSignOut();
      dialog.current?.close();
    } catch {
      setSignOutError("Impossible de se déconnecter. Réessaie dans un instant.");
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <dialog className={showRules ? "rules-dialog" : `hub-management game-settings${panel === "table" && management ? " table-management-panel" : ""}`} ref={dialog}
      aria-labelledby={title} onClose={() => { setPanel("settings"); setSignOutError(""); }}>
      {showRules ? <GameRules titleId={title} onBack={() => setPanel("settings")} />
        : panel === "table" && management ? (
          <HubManagement {...management} titleId={title} onBack={() => setPanel("settings")} onClose={() => dialog.current?.close()} />
        ) : panel === "end" && onEndGame ? (
          <InterruptConfirmation titleId={title} heading="Terminer la partie ?" confirmLabel="Confirmer la fin de la partie"
            onCancel={() => setPanel("settings")} onConfirm={() => { dialog.current?.close(); onEndGame(); }} />
        ) : (
        <>
          <header className="settings-heading">
            <h2 id={title}>Paramètres du jeu</h2>
            <button type="button" className="settings-close" aria-label="Fermer les paramètres" autoFocus
              onClick={() => dialog.current?.close()}><X size={19} aria-hidden="true" /></button>
          </header>
          {onGames && <button type="button" onClick={onGames}>Changer de jeu</button>}
          <div className="settings-audio" role="group" aria-label="Audio">
            <VolumeSlider label="Volume des musiques" value={musicVolume} onChange={onMusicVolumeChange} />
            <VolumeSlider label="Volume des effets sonores" value={effectsVolume} onChange={onEffectsVolumeChange} />
            <label className="settings-haptics">
              <input type="checkbox" checked={hapticsEnabled} onChange={(event) => onHapticsChange(event.target.checked)} />
              Vibrations en jeu
            </label>
            <a href={`${import.meta.env.BASE_URL}audio/credits.txt`} target="_blank" rel="noopener">Crédits audio</a>
          </div>
          <div className="settings-links" data-home={home || undefined}>
            <button type="button" onClick={() => setPanel("rules")}>
              <BookOpen size={19} aria-hidden="true" /> Règles du jeu
            </button>
            {onTutorial && <button type="button" onClick={() => { dialog.current?.close(); onTutorial(); }}>
              <GraduationCap size={19} aria-hidden="true" /> Apprendre à jouer
            </button>}
            {onAccount && <button type="button" onClick={() => { dialog.current?.close(); onAccount(); }}>
              <UserRound size={19} aria-hidden="true" /> Mon compte
            </button>}
            {management && (
              <button type="button" className={onAccount ? undefined : "settings-management"} onClick={() => setPanel("table")}>
                <Users size={19} aria-hidden="true" /> Gérer la table
              </button>
            )}
            {onSignOut && <button className="account-danger" type="button" disabled={signingOut} onClick={() => void disconnect()}>
              <LogOut size={19} aria-hidden="true" /> Se déconnecter
            </button>}
            {onLeave && <button type="button" className="leave-table-button" onClick={onLeave}>
              <LogOut size={19} aria-hidden="true" /> Quitter la table
            </button>}
            {onEndGame && <button type="button" className="hub-danger" onClick={() => setPanel("end")}>
              <X size={19} aria-hidden="true" /> Terminer la partie
            </button>}
          </div>
          {signOutError && <p role="alert">{signOutError}</p>}
        </>
      )}
    </dialog>
  );
}
