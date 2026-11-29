import { useEffect, useMemo, useState } from "react";
import { CalendarDays, Plus, Search } from "lucide-react";
import { eventsApi } from "../api/events";
import AttendeesDialog from "../components/AttendeesDialog";
import { ConfirmDialog } from "../components/Dialog";
import EventCard from "../components/EventCard";
import EventForm from "../components/EventForm";
import { PageHeader } from "../components/Layout";
import Pagination from "../components/Pagination";
import { CardSkeletons, EmptyState, ErrorState } from "../components/States";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { useDebounce, useQuery } from "../lib/hooks";
import { EVENT_TYPES, eventParts } from "../lib/format";

const TABS = [["upcoming", "Upcoming"], ["mine", "My registrations"], ["past", "Past"]];

export default function Events() {
  const { user, canPost } = useAuth();
  const toast = useToast();

  const [tab, setTab] = useState("upcoming");
  const [search, setSearch] = useState("");
  const q = useDebounce(search, 350);
  const [type, setType] = useState("");
  const [page, setPage] = useState(1);
  const [form, setForm] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [attendees, setAttendees] = useState(null);
  const [busyId, setBusyId] = useState(null);

  useEffect(() => setPage(1), [tab, q, type]);

  const params = { q, event_type: type, page, page_size: 8, ...(tab === "mine" ? { registered: true, when: "all" } : { when: tab }) };
  const { data, error, loading, reload, setData } = useQuery((signal) => eventsApi.list(params, signal), [tab, q, type, page]);

  // Group the page of events under month headings, keeping the server's order.
  const groups = useMemo(() => {
    const out = [];
    for (const ev of data?.items || []) {
      const label = eventParts(ev.start_time).monthYear;
      if (out.at(-1)?.label === label) out.at(-1).items.push(ev); else out.push({ label, items: [ev] });
    }
    return out;
  }, [data]);

  const replaceItem = (saved) => setData((d) => ({ ...d, items: d.items.map((e) => (e.id === saved.id ? saved : e)) }));

  async function act(event, fn, okMessage) {
    setBusyId(event.id);
    try {
      const saved = await fn(event.id);
      toast.success(okMessage);
      tab === "mine" ? reload() : replaceItem(saved);
    } catch (err) {
      toast.error(err.message);
      reload(); // the event may have filled up or changed since the list loaded
    }
    setBusyId(null);
  }

  async function remove() {
    setBusyId(deleting.id);
    try {
      await eventsApi.remove(deleting.id);
      toast.success("Event deleted.");
      setDeleting(null); reload();
    } catch (err) { toast.error(err.message); }
    setBusyId(null);
  }

  const filtersActive = q || type;
  const emptyCopy = {
    upcoming: ["No upcoming events", canPost ? "Be the first to plan one for your batch." : "Check back soon, new events are added regularly."],
    mine: ["You haven't registered for anything yet", "Browse upcoming events and tap Register to add them here."],
    past: ["No past events", "Events that have ended will be listed here."],
  }[tab];

  return (
    <>
      <PageHeader title="Events" subtitle="Reunions, webinars, workshops and career sessions."
        actions={canPost && <button className="btn btn-primary" onClick={() => setForm("new")}><Plus />Create event</button>} />

      <div className="events-bar">
        <div className="segmented" role="tablist" aria-label="Event list">
          {TABS.map(([k, label]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{label}</button>)}
        </div>
        <div className="filters filters-events">
          <div className="input-icon filter-search">
            <Search aria-hidden />
            <input className="input" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search events" aria-label="Search events" />
          </div>
          <select className="select" value={type} onChange={(e) => setType(e.target.value)} aria-label="Event type">
            <option value="">All types</option>
            {Object.entries(EVENT_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
      </div>

      {error && !data ? <ErrorState error={error} onRetry={reload} /> : !data ? (
        <div className="agenda"><CardSkeletons count={3} height={170} /></div>
      ) : data.items.length === 0 ? (
        <EmptyState icon={CalendarDays} title={filtersActive ? "No events match these filters" : emptyCopy[0]}
          actions={filtersActive ? <button className="btn btn-secondary" onClick={() => { setSearch(""); setType(""); }}>Clear filters</button>
            : tab === "mine" ? <button className="btn btn-primary" onClick={() => setTab("upcoming")}>Browse upcoming events</button>
            : canPost && tab === "upcoming" ? <button className="btn btn-primary" onClick={() => setForm("new")}><Plus />Create event</button> : null}>
          {filtersActive ? "Try a different search or event type." : emptyCopy[1]}
        </EmptyState>
      ) : (
        <div className={`agenda ${loading ? "is-refreshing" : ""}`}>
          {groups.map((g) => (
            <section key={g.label} aria-label={g.label}>
              <h2 className="agenda-month">{g.label}</h2>
              {g.items.map((ev) => (
                <EventCard key={ev.id} event={ev} user={user} busy={busyId === ev.id}
                  onRegister={(e) => act(e, eventsApi.register, `You're registered for ${e.title}.`)}
                  onCancel={(e) => act(e, eventsApi.cancel, "Registration cancelled.")}
                  onEdit={setForm} onDelete={setDeleting} onAttendees={setAttendees} />
              ))}
            </section>
          ))}
        </div>
      )}

      {data && <Pagination page={data.page} pages={data.pages} total={data.total} pageSize={data.page_size} onChange={setPage} noun="event" />}

      {form && <EventForm event={form === "new" ? null : form} onClose={() => setForm(null)}
        onSaved={(saved, wasEdit) => { setForm(null); toast.success(wasEdit ? "Event updated." : "Event created."); reload(); }} />}
      {deleting && <ConfirmDialog title="Delete this event?" busy={busyId === deleting.id} onClose={() => setDeleting(null)} onConfirm={remove}
        message={`"${deleting.title}" and its ${deleting.registrations_count} registrations will be removed. This can't be undone.`} />}
      {attendees && <AttendeesDialog event={attendees} onClose={() => setAttendees(null)} />}
    </>
  );
}
