import { useState } from "react";
import { eventsApi } from "../api/events";
import { EVENT_TYPES, fromLocalInput, toLocalInput } from "../lib/format";
import Dialog from "./Dialog";
import { FormError, SelectField, TextAreaField, TextField } from "./Fields";

export default function EventForm({ event, onClose, onSaved }) {
  const editing = Boolean(event);
  const [f, setF] = useState({
    title: event?.title || "", event_type: event?.event_type || "meetup", venue: event?.venue || "",
    online_link: event?.online_link || "", start: toLocalInput(event?.start_time), end: toLocalInput(event?.end_time),
    capacity: event?.capacity ?? "", description: event?.description || "",
  });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => { setF((x) => ({ ...x, [k]: e.target.value })); setErrors((x) => ({ ...x, [k]: undefined })); };

  async function submit(e) {
    e.preventDefault();
    const found = {};
    if (f.title.trim().length < 3) found.title = "Enter an event title (at least 3 characters).";
    if (!f.start) found.start_time = "Choose when the event starts.";
    if (f.start && f.end && new Date(f.end) <= new Date(f.start)) found.end_time = "The end time must be after the start time.";
    if (f.capacity !== "" && (!Number.isInteger(Number(f.capacity)) || Number(f.capacity) < 1)) found.capacity = "Enter a whole number, or leave it empty for no limit.";
    if (f.online_link && !/^https?:\/\//i.test(f.online_link.trim())) found.online_link = "The link must start with http:// or https://";
    if (!f.venue.trim() && !f.online_link.trim()) found.venue = "Add a venue, an online link, or both.";
    setErrors(found);
    if (Object.keys(found).length) return;

    setBusy(true); setFormError("");
    const body = {
      title: f.title.trim(), event_type: f.event_type, venue: f.venue.trim(), online_link: f.online_link.trim(),
      description: f.description, start_time: fromLocalInput(f.start), end_time: fromLocalInput(f.end),
      capacity: f.capacity === "" ? null : Number(f.capacity),
    };
    try {
      const saved = editing ? await eventsApi.update(event.id, body) : await eventsApi.create(body);
      onSaved(saved, editing);
    } catch (err) {
      if (Object.keys(err.fields || {}).length) setErrors(err.fields); else setFormError(err.message);
      setBusy(false);
    }
  }

  return (
    <Dialog title={editing ? "Edit event" : "Create an event"} subtitle="Times are shown in your local timezone." size="wide" onClose={onClose}
      footer={<>
        <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
        <button type="submit" form="event-form" className="btn btn-primary" disabled={busy}>{busy && <span className="spinner" />}{editing ? "Save changes" : "Create event"}</button>
      </>}>
      <form id="event-form" className="form-grid" onSubmit={submit} noValidate>
        <div className="span-2"><FormError>{formError}</FormError></div>
        <TextField wrapClass="span-2" label="Event title" value={f.title} onChange={set("title")} error={errors.title} data-autofocus />
        <SelectField label="Type" value={f.event_type} onChange={set("event_type")}>
          {Object.entries(EVENT_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </SelectField>
        <TextField label="Capacity" optional inputMode="numeric" value={f.capacity} onChange={set("capacity")} error={errors.capacity} placeholder="No limit" />
        <TextField label="Starts" type="datetime-local" value={f.start} onChange={set("start")} error={errors.start_time} />
        <TextField label="Ends" optional type="datetime-local" value={f.end} onChange={set("end")} error={errors.end_time} />
        <TextField label="Venue" optional value={f.venue} onChange={set("venue")} error={errors.venue} placeholder="e.g. College Auditorium" />
        <TextField label="Online link" optional value={f.online_link} onChange={set("online_link")} error={errors.online_link} placeholder="https://" />
        <TextAreaField wrapClass="span-2" label="Description" optional rows={4} value={f.description} onChange={set("description")} />
      </form>
    </Dialog>
  );
}
