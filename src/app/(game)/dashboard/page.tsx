import { Panel } from "@/components/ui/panel";
import { Placeholder } from "@/components/placeholders/placeholder";

export default function DashboardPage() {
  return (
    <>
      <p className="eyebrow">Chapter I</p>
      <h1>The Threshold</h1>
      <div className="page-grid">
        <Panel title="Character">
          <Placeholder label="Character portrait" variant="portrait" />
          <p>Character creation and progression begin in a future milestone.</p>
        </Panel>
        <Panel title="Recent activity">
          <p>No deeds have been recorded yet.</p>
        </Panel>
      </div>
    </>
  );
}
