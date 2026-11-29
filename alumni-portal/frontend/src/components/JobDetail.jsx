import { Banknote, Clock, ExternalLink, MapPin, Pencil, Trash2, UserRound } from "lucide-react";
import { JOB_TYPES, WORK_MODES, timeAgo } from "../lib/format";
import Avatar from "./Avatar";

export default function JobDetail({ job, canManage, onEdit, onDelete, onToggle }) {
  return (
    <article className="jd">
      <header className="jd-head">
        <Avatar name={job.company} size={60} />
        <div>
          <h2>{job.title}</h2>
          <p className="muted">{job.company}</p>
        </div>
      </header>

      <div className="jd-chips">
        <span className="chip">{JOB_TYPES[job.job_type]}</span>
        <span className="chip chip-line">{WORK_MODES[job.work_mode]}</span>
        {!job.is_active && <span className="chip chip-danger">Closed to applications</span>}
      </div>

      <dl className="jd-facts">
        {job.location && <div><dt><MapPin aria-hidden />Location</dt><dd>{job.location}</dd></div>}
        {job.salary_range && <div><dt><Banknote aria-hidden />Pay</dt><dd>{job.salary_range}</dd></div>}
        <div><dt><UserRound aria-hidden />Posted by</dt><dd>{job.poster_name}</dd></div>
        <div><dt><Clock aria-hidden />Posted</dt><dd>{timeAgo(job.created_at)}</dd></div>
      </dl>

      <section>
        <h3>About the role</h3>
        {job.description ? <p className="pre">{job.description}</p> : <p className="dim">The poster didn't add a description.</p>}
      </section>

      <div className="jd-actions">
        {job.apply_url && job.is_active ? (
          <a className="btn btn-primary btn-lg" href={job.apply_url} target="_blank" rel="noopener noreferrer">Apply now<ExternalLink /></a>
        ) : <span className="dim">{job.is_active ? "No application link provided." : "This job is no longer accepting applications."}</span>}
      </div>

      {canManage && (
        <div className="jd-manage">
          <button className="btn btn-secondary btn-sm" onClick={() => onEdit(job)}><Pencil />Edit</button>
          <button className="btn btn-secondary btn-sm" onClick={() => onToggle(job)}>{job.is_active ? "Close applications" : "Reopen"}</button>
          <button className="btn btn-danger btn-sm" onClick={() => onDelete(job)}><Trash2 />Delete</button>
        </div>
      )}
    </article>
  );
}
