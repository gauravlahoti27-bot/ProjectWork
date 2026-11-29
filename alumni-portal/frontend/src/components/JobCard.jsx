import { Banknote, MapPin } from "lucide-react";
import { JOB_TYPES, WORK_MODES, timeAgo } from "../lib/format";
import Avatar from "./Avatar";

export default function JobCard({ job, selected, mine, onOpen }) {
  return (
    <button type="button" className={`job ${selected ? "is-selected" : ""}`} onClick={() => onOpen(job)} aria-current={selected ? "true" : undefined}>
      <Avatar name={job.company} size={46} />
      <span className="job-main">
        <span className="job-title">{job.title}</span>
        <span className="job-company">{job.company}</span>
        <span className="job-line">
          {job.location && <span><MapPin aria-hidden />{job.location}</span>}
          {job.salary_range && <span><Banknote aria-hidden />{job.salary_range}</span>}
        </span>
        <span className="job-chips">
          <span className="chip">{JOB_TYPES[job.job_type]}</span>
          <span className="chip chip-line">{WORK_MODES[job.work_mode]}</span>
          {!job.is_active && <span className="chip chip-danger">Closed</span>}
          {mine && <span className="chip chip-ok">Your posting</span>}
        </span>
      </span>
      <span className="job-when dim">{timeAgo(job.created_at)}</span>
    </button>
  );
}
