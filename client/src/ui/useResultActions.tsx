import { createContext, useContext, useState } from "react";
import type { FriendsList } from "../../../shared/friends";
import type { Hub, HubPlayer } from "../../../shared/hubTypes";
import { sameVisit } from "../../../shared/participants";
import { updateFriendship } from "../network/accountApi";
import { socket } from "../network/socket";
import { InterruptConfirmation, Prompt, type HubManagementOptions } from "./HubManagement";

export const TableActions = createContext<{
  hub?: Hub; management?: HubManagementOptions; directory?: FriendsList; viewer?: string;
}>({});

export function useResultActions(playerId: string, members: ReadonlyMap<string, HubPlayer>, anonymous: boolean) {
  const { management, directory, hub, viewer } = useContext(TableActions);
  const [selected, select] = useState<HubPlayer>();
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const rows = roundDirectory(members, [...(hub?.roundMembers ?? []), ...(hub?.reservedMembers ?? [])]);
  function actions(p?: HubPlayer) {
    if (!p || p.id === playerId) return {};
    const id = p.accountId;
    const add = id && viewer && viewer !== id && !anonymous && !p.isBot && directory &&
      !directory.friends.some(f => f.id === id) && !directory.outgoing?.includes(id) && !directory.incoming.some(f => f.id === id);
    const remove = management?.members.some(m => !m.isHost && sameVisit(m, p));
    return { add, remove };
  }
  function open(id: string) {
    const member = rows.get(id);
    const { add, remove } = actions(member);
    if (!add && !remove) return;
    return () => { select(member); setConfirm(false); setError(""); };
  }
  const { add, remove } = actions(selected);
  if (selected && (confirm ? !remove : !add && !remove)) select(undefined);
  const close = () => select(undefined);
  const drop = () => {
    if (selected && remove) management?.onRemove(selected.id);
    close();
  };
  const dialog = selected && (confirm ? remove : add || remove) && <Prompt close={close}>
    {confirm ? <InterruptConfirmation titleId="confirm-player" heading={`Retirer ${selected.pseudo} ?`}
      description="La place sera libérée." confirmLabel="Confirmer" onCancel={close} onConfirm={drop} /> : <>
      <h2>{selected.pseudo}</h2>
      {error && <p role="alert">{error}</p>}
      <div className="hub-management-actions">
        {add && <button type="button" disabled={pending} onClick={async () => {
          setPending(true);
          try { await updateFriendship(selected.accountId!, "request"); close(); }
          catch { setError("Envoi impossible. Réessaie."); }
          finally { setPending(false); }
        }}>Ajouter en ami</button>}
        {remove && <button className="hub-danger" type="button" onClick={() => selected.isBot ? drop() : setConfirm(true)}>Retirer</button>}
        <button type="button" onClick={close}>Annuler</button>
      </div>
    </>}
  </Prompt>;
  function chooseThreshold(value: Hub["endThreshold"]) {
    if (hub && management) socket.emit("hub:next-threshold", { hubId: hub.id, gameNumber: hub.gameNumber, value });
  }
  return { rows, open, dialog, nextThreshold: hub?.nextEndThreshold, chooseThreshold: hub && chooseThreshold };
}

export function roundDirectory(members: ReadonlyMap<string, HubPlayer>, snapshots?: HubPlayer[]) {
  const rows = new Map(members);
  for (const p of snapshots ?? []) {
    if (!sameVisit(p, members.get(p.id))) rows.set(p.id, { ...p, connected: false });
  }
  return rows;
}
