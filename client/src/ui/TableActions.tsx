import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Pause, X } from "lucide-react";
import type { FriendsList } from "../../../shared/friends";
import { TableActions } from "./useResultActions";
import { available } from "../../../shared/participants";
import { declineFriendship, updateFriendship } from "../network/accountApi";
import { socket } from "../network/socket";
import PlayerAvatar from "./PlayerAvatar";
import { InterruptConfirmation, Prompt } from "./HubManagement";
import "./TableActions.css";

export function SoloLaunch({ start, disabled, className, children }: {
  start: () => void; disabled: boolean; className: string; children: ReactNode;
}) {
  const { hub, management } = useContext(TableActions);
  const [open, setOpen] = useState(false);
  const solo = management && !hub?.hostPause && !hub?.manualPause && !hub?.seatingFriends &&
    !hub?.card7?.saving && management.members.filter(available).length === 1;
  if (open && !solo) setOpen(false);
  return <>
    <button type="button" className={className} disabled={disabled && !solo}
      onClick={() => solo ? setOpen(true) : start()}>{children}</button>
    {open && solo && <Prompt close={() => setOpen(false)}>
      <h2>Vous êtes actuellement le seul joueur disponible. Souhaitez-vous ajouter un bot pour poursuivre la partie ?</h2>
      {!management.onAddBot && <p>Libérez une place dans « Gérer la table » avant d’ajouter un bot.</p>}
      <div className="hub-management-actions">
        <button type="button" disabled={!management.onAddBot} onClick={() => {
          setOpen(false);
          management.onAddBot?.(true);
        }}>Ajouter un bot</button>
        <button type="button" onClick={() => setOpen(false)}>Attendre d’autres joueurs</button>
      </div>
    </Prompt>}
  </>;
}

export function RemovalRecovery() {
  const { management, hub } = useContext(TableActions);
  const [failed, setFailed] = useState<{ hubId: string; playerId: string; visit?: number; force?: boolean }>();
  useEffect(() => {
    socket.on("hub:remove-failed", setFailed);
    return () => { socket.off("hub:remove-failed", setFailed); };
  }, []);
  const target = failed && failed.hubId === hub?.id && management?.members.find(p =>
    !p.isHost && p.id === failed.playerId && (p.visit ?? 1) === (failed.visit ?? 1));
  if (!target || !failed) return null;
  const close = () => setFailed(undefined);
  return <Prompt close={close}><InterruptConfirmation titleId="retry-player" heading={`Retirer ${target.pseudo} ?`}
    description="Le retrait a échoué. Vous pouvez forcer la libération de cette place."
    confirmLabel="Forcer le retrait" onCancel={close} onConfirm={() => {
      socket.emit("hub:remove-guest", { ...failed, force: true });
      close();
    }} /></Prompt>;
}

export function FriendAlerts({ directory, blocked, owner }: { directory?: FriendsList; blocked: boolean; owner: string }) {
  const key = "friend-later:" + owner;
  const [later, defer] = useState<string[]>(() => {
    try { return JSON.parse(sessionStorage.getItem(key) ?? "[]"); } catch { return []; }
  });
  const [pending, setPending] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [messages, enqueue] = useState<string[]>([]);
  const previous = useRef<Set<string>>(undefined);
  useEffect(() => {
    if (!directory) return;
    const known = previous.current;
    previous.current = new Set(directory.friends.map(p => p.id));
    if (known) {
      const added = directory.friends.filter(p => !known.has(p.id));
      if (added.length) enqueue(old => [...old, ...added.map(p => p.name)]);
    }
    defer(ids => ids.some(id => !directory.incoming.some(p => p.id === id))
      ? ids.filter(id => directory.incoming.some(p => p.id === id)) : ids);
  }, [directory]);
  useEffect(() => {
    try { sessionStorage.setItem(key, JSON.stringify(later)); } catch { /* Memory only. */ }
  }, [key, later]);
  useEffect(() => {
    if (!messages.length || blocked) return;
    const timer = setTimeout(() => enqueue(old => old.slice(1)), 3500);
    return () => clearTimeout(timer);
  }, [blocked, messages]);
  async function reply(id: string, accept: boolean) {
    setPending(ids => [...ids, id]);
    setError("");
    try {
      if (accept) await updateFriendship(id, "accept");
      else await declineFriendship(id);
    } catch { setError("Réponse impossible. Réessaie."); }
    finally { setPending(ids => ids.filter(i => i !== id)); }
  }
  if (blocked) return null;
  const rows = directory?.incoming.filter(p => !later.includes(p.id)) ?? [];
  function answerLater(ids: string[]) {
    setError("");
    defer(previous => [...previous, ...ids]);
  }
  return <>
    {messages.length > 0 && <div className="friend-confirmed" role="status">Vous êtes maintenant ami avec {messages[0]}.</div>}
    {!!rows.length && <aside className="friend-alerts" aria-label="Demandes d’amitié">
      <header>
        <strong>Demandes d’amitié</strong>
        <button type="button" aria-label="Fermer et répondre plus tard" title="Fermer et répondre plus tard"
          disabled={pending.length > 0} onClick={() => answerLater(rows.map(p => p.id))}><X size={21} /></button>
      </header>
      <div className="friend-alert-list">
        {rows.map(p => <div key={p.id}>
          <PlayerAvatar id={p.id} name={p.name} accountId={p.id} mini />
          <span>{p.name}</span>
          <button type="button" disabled={pending.includes(p.id)} aria-label={`Accepter la demande de ${p.name}`} onClick={() => reply(p.id, true)}><Check /></button>
          <button type="button" disabled={pending.includes(p.id)} aria-label={`Refuser la demande de ${p.name}`} onClick={() => reply(p.id, false)}><X /></button>
          <button type="button" disabled={pending.includes(p.id)} aria-label={`Répondre plus tard à ${p.name}`} onClick={() => answerLater([p.id])}><Pause /></button>
        </div>)}
        {error && <p role="alert">{error}</p>}
      </div>
    </aside>}
  </>;
}
