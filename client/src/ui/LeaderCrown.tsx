import { Crown } from "lucide-react";

export default function LeaderCrown() {
  return <span className="leader-crown" role="img" aria-label="En tête du classement" title="En tête du classement">
    <Crown size={13} aria-hidden="true" />
  </span>;
}
