import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Search, Users, X } from "lucide-react";
import { alumniApi } from "../api/alumni";
import AlumniCard from "../components/AlumniCard";
import BatchStrip from "../components/BatchStrip";
import { PageHeader } from "../components/Layout";
import Pagination from "../components/Pagination";
import ProfilePreview from "../components/ProfilePreview";
import { CardSkeletons, EmptyState, ErrorState } from "../components/States";
import { useDebounce, useQuery } from "../lib/hooks";
import { plural } from "../lib/format";

const PAGE_SIZE = 12;
const SORTS = { name: "Name, A to Z", batch_new: "Newest batch first", batch_old: "Oldest batch first" };

export default function AlumniDirectory() {
  // Every filter lives in the URL (?q=python&year=2020), so refresh, back and shared links all work.
  const [params, setParams] = useSearchParams();
  const get = (k) => params.get(k) || "";
  const q = get("q");
  const year = get("year") ? Number(get("year")) : null;
  const page = Number(get("page")) || 1;
  const sort = get("sort") || "name";

  const [search, setSearch] = useState(q);
  const debounced = useDebounce(search, 350);
  const [open, setOpen] = useState(null);
  const pushed = useRef(q); // last search text we wrote to the URL ourselves

  const update = (patch, { replace = false } = {}) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v === null || v === "" || v === false ? next.delete(k) : next.set(k, v));
    if (!("page" in patch)) next.delete("page");
    setParams(next, { replace });
  };

  // typing -> URL (after the pause); URL -> input when you press back
  useEffect(() => {
    if (debounced.trim() !== q) { pushed.current = debounced.trim(); update({ q: debounced.trim() }, { replace: true }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);
  useEffect(() => {
    if (q !== pushed.current) { pushed.current = q; setSearch(q); } // changed from outside (back button, clear)
  }, [q]);

  const options = useQuery(() => alumniApi.filters(), []);
  const apiParams = {
    q, graduation_year: year, branch: get("branch"), skill: get("skill"), location: get("location"),
    open_to_mentor: get("mentor") === "1", sort, page, page_size: PAGE_SIZE,
  };
  const { data, error, loading, reload } = useQuery((signal) => alumniApi.list(apiParams, signal), [params.toString()]);

  const filtersActive = q || year || get("branch") || get("skill") || get("location") || get("mentor");
  const clear = () => { setSearch(""); setParams({}); };
  const opts = options.data;

  return (
    <>
      <PageHeader title="Alumni directory"
        subtitle={data ? `${plural(data.total, "alumnus", "alumni")} ${filtersActive ? "match your filters" : "in the network"}.` : "Search by name, company, skill or batch."} />

      <section className="panel batch-panel" aria-labelledby="batch-h">
        <div className="panel-head">
          <h2 id="batch-h">Pick a batch</h2>
          {year ? <button className="btn btn-ghost btn-sm" onClick={() => update({ year: null })}><X />Show all batches</button>
            : <span className="dim">Click a bar to filter by graduation year</span>}
        </div>
        {opts?.years?.length ? <BatchStrip years={opts.years} selected={year} onSelect={(y) => update({ year: y })} />
          : <div className="skeleton" style={{ height: 140 }} />}
      </section>

      <div className="filters" role="search">
        <div className="input-icon filter-search">
          <Search aria-hidden />
          <input className="input" type="search" value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, company, role or skill" aria-label="Search alumni" />
        </div>
        <select className="select" value={get("branch")} onChange={(e) => update({ branch: e.target.value })} aria-label="Branch">
          <option value="">All branches</option>
          {opts?.branches.map((b) => <option key={b}>{b}</option>)}
        </select>
        <select className="select" value={get("skill")} onChange={(e) => update({ skill: e.target.value })} aria-label="Skill">
          <option value="">Any skill</option>
          {opts?.skills.map((s) => <option key={s}>{s}</option>)}
        </select>
        <select className="select" value={get("location")} onChange={(e) => update({ location: e.target.value })} aria-label="Location">
          <option value="">Any location</option>
          {opts?.locations.map((l) => <option key={l}>{l}</option>)}
        </select>
        <select className="select" value={sort} onChange={(e) => update({ sort: e.target.value === "name" ? null : e.target.value })} aria-label="Sort by">
          {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <div className="filter-row">
        <button type="button" className={`chip chip-toggle ${get("mentor") ? "on" : ""}`} aria-pressed={!!get("mentor")}
          onClick={() => update({ mentor: get("mentor") ? null : "1" })}>Open to mentoring</button>
        {filtersActive && <button className="btn btn-ghost btn-sm" onClick={clear}><X />Clear all filters</button>}
      </div>

      {error && !data ? <ErrorState error={error} onRetry={reload} /> : (
        <div className={`people ${loading && data ? "is-refreshing" : ""}`} aria-busy={loading}>
          {!data ? <CardSkeletons count={6} height={220} /> : data.items.length === 0 ? null : data.items.map((p) => <AlumniCard key={p.id} person={p} onOpen={setOpen} />)}
        </div>
      )}

      {data && data.items.length === 0 && (
        <EmptyState icon={Users} title="No alumni match these filters"
          actions={<button className="btn btn-secondary" onClick={clear}>Clear all filters</button>}>
          Try a different spelling, remove a filter, or pick another batch.
        </EmptyState>
      )}

      {data && <Pagination page={data.page} pages={data.pages} total={data.total} pageSize={data.page_size}
        onChange={(p) => { update({ page: p > 1 ? p : null }); window.scrollTo({ top: 0, behavior: "smooth" }); }} noun="alumnus" nounPlural="alumni" />}

      {open && <ProfilePreview person={open} onClose={() => setOpen(null)} />}
    </>
  );
}
