import { Check, Clock, MapPin, Pencil, Trash2, Users, Video } from "lucide-react";
import { EVENT_TYPES, eventParts, plural } from "../lib/format";

export default function EventCard({ event, user, busy, onRegister, onCancel, onEdit, onDelete, onAttendees }) {
  const d = eventParts(event.start_time);
  const end = event.end_time ? eventParts(event.end_time).time : null;
  const manage = event.created_by_id === user.id || user.role === "admin";
  const full = event.spots_left === 0 && !event.is_registered;
  const pct = event.capacity ? Math.min(100, Math.round((event.registrations_count / event.capacity) * 100)) : null;

  return (
    <article className={`event ${event.is_past ? "is-past" : ""}`}>
      <div className="event-date" aria-hidden="true">
        <span className="ed-month">{d.month}</span>
        <span className="ed-day num">{d.day}</span>
        <span className="ed-week">{d.weekday}</span>
      </div>

      <div className="event-body">
        <div className="event-tags">
          <span className="chip chip-line">{EVENT_TYPES[event.event_type]}</span>
          {event.is_past && <span className="chip">Ended</span>}
          {event.is_registered && !event.is_past && <span className="chip chip-ok"><Check aria-hidden />You're registered</span>}
        </div>
        <h3>{event.title}</h3>
        <p className="event-facts">
          <span><Clock aria-hidden /><span className="sr-only">Time: </span>{d.time}{end ? ` to ${end}` : ""}</span>
          {event.venue && <span><MapPin aria-hidden /><span className="sr-only">Venue: </span>{event.venue}</span>}
          {event.online_link && (
            <span><Video aria-hidden />
              {event.is_registered || manage ? <a href={event.online_link} target="_blank" rel="noopener noreferrer">Join online</a> : "Online"}
            </span>
          )}
        </p>
        {event.description && <p className="event-desc muted">{event.description}</p>}

        <div className="event-foot">
          <div className="event-cap">
            <span className="num"><Users aria-hidden />{event.capacity ? `${event.registrations_count} of ${event.capacity} seats taken` : plural(event.registrations_count, "person", "people") + " going"}</span>
            {pct !== null && <div className={`meter ${pct >= 90 ? "warn" : ""}`} role="img" aria-label={`${pct}% full`}><span style={{ width: `${pct}%` }} /></div>}
          </div>
          <div className="event-actions">
            {manage && (
              <>
                <button className="btn btn-ghost btn-sm" onClick={() => onAttendees(event)}><Users />Attendees</button>
                <button className="btn btn-ghost btn-icon btn-sm" onClick={() => onEdit(event)} aria-label={`Edit ${event.title}`}><Pencil /></button>
                <button className="btn btn-ghost btn-icon btn-sm" onClick={() => onDelete(event)} aria-label={`Delete ${event.title}`}><Trash2 /></button>
              </>
            )}
            {!event.is_past && (event.is_registered ? (
              <button className="btn btn-secondary btn-sm" onClick={() => onCancel(event)} disabled={busy}>{busy && <span className="spinner" />}Cancel registration</button>
            ) : (
              <button className="btn btn-primary btn-sm" onClick={() => onRegister(event)} disabled={busy || full}>
                {busy && <span className="spinner" />}{full ? "Event full" : "Register"}
              </button>
            ))}
          </div>
        </div>
      </div>
    </article>
  );
}
