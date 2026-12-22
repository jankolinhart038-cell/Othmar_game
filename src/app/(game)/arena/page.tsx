import { Placeholder } from "@/components/placeholders/placeholder";

export default function ArenaPage() {
  return (
    <>
      <p className="eyebrow">Pit of Oaths</p>
      <h1>Arena</h1>
      <div className="panel arena-placeholder">
        <Placeholder label="Opponent selection" />
        <h2>PvP opponent selection is not implemented yet</h2>
        <p>The Pit of Oaths navigation is ready, but the existing PvP arena and opponent-selection interface is unavailable in this milestone.</p>
      </div>
    </>
  );
}
