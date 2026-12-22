import { Placeholder } from "@/components/placeholders/placeholder";

export default function JournalPage() {
  return (
    <>
      <h1>Journal</h1>
      <div className="panel">
        <h2>Chronicle</h2>
        <Placeholder label="Journal entries" />
        <p>The chronicle is empty.</p>
      </div>
    </>
  );
}
