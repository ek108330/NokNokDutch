import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Users } from "lucide-react";
import type { BotDifficulty, HubPlayer } from "../../../shared/hubTypes";
import { BotDifficultyBadge } from "./BotDifficultyBadge";

export function Prompt({ children, close }: { children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog className="game-settings hub-management" ref={ref} onCancel={close}>{children}</dialog>;
}

export type HubManagementOptions = {
  members: HubPlayer[];
  botDifficulty?: BotDifficulty;
  onRemove: (playerId: string) => void;
  onAddBot?: (solo?: boolean) => void;
  masked?: boolean;
};

type Props = HubManagementOptions & { titleId: string; onBack: () => void; onClose: () => void; backLabel?: string };

export function InterruptConfirmation({ titleId, onCancel, onConfirm,
  heading = "Interrompre la partie ?", confirmLabel = "Confirmer l’interruption",
  description = "Le Hub sera fermé pour tous les joueurs.", icon, pending, error,
}: {
  titleId: string;
  onCancel: () => void;
  onConfirm: () => void;
  heading?: string;
  confirmLabel?: string;
  description?: string;
  icon?: ReactNode;
  pending?: boolean;
  error?: string;
}) {
  const descriptionId = useId();
  return (
    <section aria-labelledby={titleId} aria-describedby={descriptionId}>
      <h2 id={titleId}>{icon}{heading}</h2>
      <p id={descriptionId}>{description}</p>
      {error && <p className="tournament-error" role="alert">{error}</p>}
      <div className="hub-management-actions">
        <button type="button" autoFocus disabled={pending} onClick={onCancel}>Annuler</button>
        <button type="button" className="hub-danger" disabled={pending} onClick={onConfirm}>{confirmLabel}</button>
      </div>
    </section>
  );
}

export function ManageTableButton({ management, lobby = false }: { management: HubManagementOptions; lobby?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [open, setOpen] = useState(false);
  const close = () => dialog.current?.close();
  return <>
    <button className="result-manage-table" type="button" aria-haspopup="dialog" aria-label="Gérer la table"
      title="Gérer la table" onClick={() => { dialog.current?.showModal(); setOpen(true); }}>
      {lobby ? <Users size={19} aria-hidden="true" /> : "Gérer la table"}
    </button>
    <dialog className="hub-management game-settings table-management-panel" ref={dialog} aria-labelledby={title}
      onClose={() => setOpen(false)}>
      {open && <HubManagement {...management} titleId={title} backLabel={lobby ? "Retour au hub" : "Retour aux résultats"}
        onBack={close} onClose={close} />}
    </dialog>
  </>;
}

export default function HubManagement({ masked, members, botDifficulty, onRemove, onAddBot, titleId, onBack, onClose,
  backLabel = "Retour aux paramètres" }: Props) {
  const [removalTarget, setRemovalTarget] = useState<HubPlayer | null>(null);
  const description = useId();
  const guests = members.filter(({ isHost }) => !isHost);
  const target = guests.find(p => p.id === removalTarget?.id && p.visit === removalTarget.visit);
  const add = () => onAddBot?.();

  return (
    <>
      {target ? (
        <section aria-labelledby={titleId} aria-describedby={description}>
          <h2 id={titleId}>Retirer {target.pseudo} ?</h2>
          <p id={description}>{target.isBot ? "Ce bot quittera la table." : "Ce joueur retournera à l’accueil."}</p>
          <div className="hub-management-actions">
            <button type="button" autoFocus onClick={() => setRemovalTarget(null)}>Annuler</button>
            <button type="button" className="hub-danger" onClick={() => {
              onClose();
              onRemove(target.id);
            }}>Confirmer le retrait</button>
          </div>
        </section>
      ) : (
        <>
          <header className="settings-heading">
            <h2 id={titleId}>Gérer la table</h2>
            <button type="button" className="settings-close" aria-label={backLabel} autoFocus onClick={onBack}>
              <ArrowLeft size={19} aria-hidden="true" />
            </button>
          </header>
          {guests.length > 0 ? (
            <ul className="hub-management-list">
              {guests.map((guest) => (
                <li key={guest.id}>
                  <span>
                    <strong>{guest.pseudo}</strong>
                    <small>{masked ? (guest.connected ? "Connecté" : "Déconnecté") : guest.isBot && botDifficulty ? <BotDifficultyBadge difficulty={botDifficulty} /> :
                      guest.isBot ? "Bot" : guest.connected ? "Connecté" : "Déconnecté"}</small>
                  </span>
                  <button type="button" onClick={() => guest.isBot ? onRemove(guest.id) : setRemovalTarget(guest)}
                    aria-label={`Retirer ${guest.pseudo}`}>Retirer</button>
                </li>
              ))}
            </ul>
          ) : <p>Aucun invité à cette table.</p>}
          <div className="hub-management-actions">
            {onAddBot && <button type="button" onClick={add}>Ajouter un bot</button>}
            <button type="button" onClick={onClose}>Fermer</button>
          </div>
        </>
      )}
    </>
  );
}
