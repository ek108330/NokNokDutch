import type { ReactNode } from "react";
import { CircleHelp, Pause, Play } from "lucide-react";
import type { HubEmoji } from "../../../shared/hubTypes";
import { pauseResumeMs, pauseControlMs } from "../../../shared/roundTiming.json";
import PerimeterClock from "./PerimeterClock";
import TableEmojiPicker from "./TableEmojiPicker";

export function TableToolbar({ left, report, settings, invitations, chooseEmoji, emojisEnabled, paused,
  guideVisible, cardGuideId, toggleCardGuide, manualPause, onTogglePause, resuming, modern }: {
  left?: ReactNode; report?: ReactNode; settings: ReactNode; invitations?: ReactNode;
  chooseEmoji?: (emoji: HubEmoji) => void; emojisEnabled: boolean; paused: boolean;
  guideVisible: boolean; cardGuideId: string; toggleCardGuide?: () => void;
  manualPause: boolean; onTogglePause?: () => void; resuming: boolean; modern: boolean;
}) {
  const pauseLabel = manualPause ? "Reprendre la partie" : "Mettre la partie en pause";
  return <div className="table-options">
    {left}
    <div className="table-toolbar-center">
      {chooseEmoji &&
        <TableEmojiPicker key={emojisEnabled ? "emoji-ready" : "emoji-disabled"} disabled={!emojisEnabled} onChoose={chooseEmoji} />}
      {report}
    </div>
    <div className="table-toolbar-actions">
      {toggleCardGuide && <button type="button" className="table-guide-trigger"
        aria-label="Aide des cartes action" title="Aide des cartes action" aria-pressed={guideVisible}
        aria-controls={guideVisible ? cardGuideId : undefined} disabled={paused} onClick={toggleCardGuide}>
        <CircleHelp aria-hidden="true" />
      </button>}
      {onTogglePause &&
        <button type="button" className="pause-trigger" aria-label={pauseLabel} title={pauseLabel}
          disabled={resuming} onClick={onTogglePause}>
          {manualPause ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
        </button>}
      {invitations}
      {!(modern && manualPause) && settings}
    </div>
  </div>;

}

export function TablePause({ pauseRemaining, settings, chat, hostRemaining }: {
  pauseRemaining: number | null; settings?: ReactNode; chat?: ReactNode; hostRemaining?: number;
}) {
  return <div className="table-pause-overlay">
    <section className="table-pause-panel" aria-labelledby="table-pause-title">
      {settings}
      <h1 id="table-pause-title" aria-live="polite">{pauseRemaining === null ? "Partie en pause" : "Reprise de la partie"}</h1>
      {hostRemaining !== undefined && <>
        <PerimeterClock remaining={hostRemaining} duration={pauseControlMs} label="Délai de reprise" />
        <p>En attente du retour de l’hôte.</p>
      </>}
      {pauseRemaining !== null && <>
        <PerimeterClock remaining={pauseRemaining} duration={pauseResumeMs} label="Reprise dans" />
        <strong className="pause-countdown-number" aria-hidden="true">
          {Math.ceil(Math.max(1, Math.min(pauseResumeMs, pauseRemaining)) / 1_000)}
        </strong>
      </>}
      {chat && <div className="pause-chat">{chat}</div>}
    </section>
  </div>;

}
