import { useSearchParams } from "react-router-dom";
import { EventTable } from "../components/EventTable";
import { PageHead, type SharedProps } from "./shared";

export function LogsPage({ events, source }: SharedProps) {
  const [params] = useSearchParams();
  return (
    <>
      <PageHead
        eyebrow="Bounded telemetry buffer"
        title="Live logs"
        copy="Validated events with stable IDs. Downloads pass through the privacy firewall first."
      />
      <article className="panel logs-panel">
        <EventTable events={events} source={source} full focusId={params.get("event") ?? undefined} />
      </article>
    </>
  );
}
