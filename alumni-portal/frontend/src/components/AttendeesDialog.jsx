import { eventsApi } from "../api/events";
import { useQuery } from "../lib/hooks";
import { eventParts } from "../lib/format";
import Avatar from "./Avatar";
import Dialog from "./Dialog";
import { EmptyState, ErrorState, Skeleton } from "./States";
import { Users } from "lucide-react";

export default function AttendeesDialog({ event, onClose }) {
  const { data, error, reload } = useQuery(() => eventsApi.attendees(event.id), [event.id]);
  return (
    <Dialog title="Who's coming" subtitle={event.title} size="narrow" onClose={onClose}>
      {error ? <ErrorState error={error} onRetry={reload} /> : !data ? <Skeleton h={140} /> : data.length === 0 ? (
        <EmptyState icon={Users} title="No registrations yet">When people register, they'll be listed here.</EmptyState>
      ) : (
        <ul className="attendees">
          {data.map((a) => (
            <li key={a.user_id}>
              <Avatar name={a.full_name} size={36} />
              <span><strong>{a.full_name}</strong><span className="dim"> registered {eventParts(a.registered_at).full}</span></span>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
