import { useEffect, useState } from "react";
import { Briefcase, Plus, Search } from "lucide-react";
import { jobsApi } from "../api/jobs";
import Dialog, { ConfirmDialog } from "../components/Dialog";
import JobCard from "../components/JobCard";
import JobDetail from "../components/JobDetail";
import JobForm from "../components/JobForm";
import { PageHeader } from "../components/Layout";
import Pagination from "../components/Pagination";
import { CardSkeletons, EmptyState, ErrorState } from "../components/States";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { useDebounce, useMediaQuery, useQuery } from "../lib/hooks";
import { JOB_TYPES, WORK_MODES } from "../lib/format";

export default function Jobs() {
  const { user, canPost } = useAuth();
  const toast = useToast();
  const wide = useMediaQuery("(min-width: 1080px)");

  const [search, setSearch] = useState("");
  const q = useDebounce(search, 350);
  const [type, setType] = useState("");
  const [mode, setMode] = useState("");
  const [mine, setMine] = useState(false);
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState(null);
  const [form, setForm] = useState(null);       // null | "new" | job being edited
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => setPage(1), [q, type, mode, mine]);

  const { data, error, loading, reload, setData } = useQuery(
    (signal) => jobsApi.list({ q, job_type: type, work_mode: mode, mine, page, page_size: 10 }, signal),
    [q, type, mode, mine, page],
  );

  // Desktop shows the first job by default; on mobile nothing opens until you tap one.
  const selected = data?.items.find((j) => j.id === selectedId) || (wide ? data?.items[0] : null) || null;
  const canManage = (j) => j && (j.posted_by_id === user.id || user.role === "admin");
  const filtersActive = q || type || mode || mine;
  const clear = () => { setSearch(""); setType(""); setMode(""); setMine(false); };

  function onSaved(saved, wasEdit) {
    setForm(null);
    toast.success(wasEdit ? "Job updated." : "Job posted.");
    setSelectedId(saved.id);
    if (wasEdit) setData((d) => ({ ...d, items: d.items.map((j) => (j.id === saved.id ? saved : j)) }));
    else reload();
  }

  async function toggle(job) {
    try {
      const saved = await jobsApi.update(job.id, { is_active: !job.is_active });
      toast.success(saved.is_active ? "Job reopened." : "Job closed to applications.");
      reload();
    } catch (err) { toast.error(err.message); }
  }

  async function remove() {
    setBusy(true);
    try {
      await jobsApi.remove(deleting.id);
      toast.success("Job deleted.");
      setDeleting(null); setSelectedId(null); reload();
    } catch (err) { toast.error(err.message); }
    setBusy(false);
  }

  const detail = selected && (
    <JobDetail job={selected} canManage={canManage(selected)} onEdit={setForm} onDelete={setDeleting} onToggle={toggle} />
  );

  return (
    <>
      <PageHeader title="Jobs" subtitle="Openings and internships posted by alumni."
        actions={canPost && <button className="btn btn-primary" onClick={() => setForm("new")}><Plus />Post a job</button>} />

      <div className="jobs-layout">
        <div className="jobs-list" aria-busy={loading}>
        <div className="filters filters-jobs" role="search">
          <div className="input-icon filter-search">
            <Search aria-hidden />
            <input className="input" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search title, company or keyword" aria-label="Search jobs" />
          </div>
          <select className="select" value={type} onChange={(e) => setType(e.target.value)} aria-label="Job type">
            <option value="">All types</option>
            {Object.entries(JOB_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select className="select" value={mode} onChange={(e) => setMode(e.target.value)} aria-label="Work mode">
            <option value="">Any work mode</option>
            {Object.entries(WORK_MODES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        {(canPost || filtersActive) && (
          <div className="filter-row">
            {canPost && <button type="button" className={`chip chip-toggle ${mine ? "on" : ""}`} aria-pressed={mine} onClick={() => setMine((m) => !m)}>My postings</button>}
            {filtersActive && <button className="btn btn-ghost btn-sm" onClick={clear}>Clear filters</button>}
          </div>
        )}
          {error && !data ? <ErrorState error={error} onRetry={reload} /> : <>
            {!data ? <CardSkeletons count={5} height={118} /> : data.items.length === 0 ? (
              <EmptyState icon={Briefcase} title={mine ? "You haven't posted any jobs" : "No jobs match these filters"}
                actions={mine && canPost ? <button className="btn btn-primary" onClick={() => setForm("new")}><Plus />Post a job</button>
                  : filtersActive ? <button className="btn btn-secondary" onClick={clear}>Clear filters</button> : null}>
                {mine ? "Jobs you post will show up here, including ones you've closed." : "Check back soon, or widen your search."}
              </EmptyState>
            ) : (
              <div className={loading ? "is-refreshing" : ""}>
                {data.items.map((j) => (
                  <JobCard key={j.id} job={j} selected={selected?.id === j.id} mine={j.posted_by_id === user.id} onOpen={(job) => setSelectedId(job.id)} />
                ))}
              </div>
            )}
            {data && <Pagination page={data.page} pages={data.pages} total={data.total} pageSize={data.page_size} onChange={setPage} noun="job" />}
          </>}
        </div>

        {wide && <aside className="jobs-detail" aria-label="Job details">{detail}</aside>}
      </div>

      {!wide && selected && selectedId && (
        <Dialog variant="drawer" label={selected.title} onClose={() => setSelectedId(null)}>{detail}</Dialog>
      )}
      {form && <JobForm job={form === "new" ? null : form} onClose={() => setForm(null)} onSaved={onSaved} />}
      {deleting && (
        <ConfirmDialog title="Delete this job?" busy={busy} onClose={() => setDeleting(null)} onConfirm={remove}
          message={`"${deleting.title}" at ${deleting.company} will be removed for everyone. This can't be undone.`} />
      )}
    </>
  );
}
