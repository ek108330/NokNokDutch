import { useId } from "react";
import defaultThresholds from "../../../shared/endThresholds.json";
import type { Hub } from "../../../shared/hubTypes";

export default function EndThresholdSetting({ value, thresholds = defaultThresholds, label = "Fin de partie", disabled = false, onChange }: {
  value: Hub["endThreshold"];
  thresholds?: readonly (number | null)[];
  label?: string;
  disabled?: boolean;
  onChange: (value: Hub["endThreshold"]) => void;
}) {
  const id = useId();
  const points = value === null ? "Sans limite" : `${value} points`;
  return (
    <div className="threshold-setting">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="range" min="0" max={thresholds.length - 1} disabled={disabled}
        value={thresholds.indexOf(value)} aria-valuetext={points}
        onChange={(event) => onChange(thresholds[Number(event.target.value)])} />
      <span>{points}</span>
    </div>
  );
}
