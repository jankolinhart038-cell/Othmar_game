import { Placeholder } from "@/components/placeholders/placeholder";

export default function QuestsPage() {
  return (
    <>
      <h1>Quests</h1>
      <div className="panel">
        <h2>Quest journal</h2>
        <Placeholder label="Quest log" small />
        <p>No quests are available in this milestone.</p>
      </div>
    </>
  );
}
