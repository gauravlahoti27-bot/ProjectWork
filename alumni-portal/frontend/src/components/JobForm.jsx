import { useState } from "react";
import { jobsApi } from "../api/jobs";
import { JOB_TYPES, WORK_MODES } from "../lib/format";
import Dialog from "./Dialog";
import { FormError, SelectField, Switch, TextAreaField, TextField } from "./Fields";

const EMPTY = { title: "", company: "", location: "", job_type: "full-time", work_mode: "onsite", salary_range: "", apply_url: "", description: "", is_active: true };

export default function JobForm({ job, onClose, onSaved }) {
  const editing = Boolean(job);
  const [f, setF] = useState(editing ? { ...EMPTY, ...job } : EMPTY);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => { setF((x) => ({ ...x, [k]: e.target.value })); setErrors((x) => ({ ...x, [k]: undefined })); };

  async function submit(e) {
    e.preventDefault();
    const found = {};
    if (f.title.trim().length < 3) found.title = "Enter a job title (at least 3 characters).";
    if (!f.company.trim()) found.company = "Enter the company name.";
    if (f.apply_url && !/^https?:\/\//i.test(f.apply_url.trim())) found.apply_url = "The link must start with http:// or https://";
    setErrors(found);
    if (Object.keys(found).length) return;

    setBusy(true); setFormError("");
    const body = {
      title: f.title.trim(), company: f.company.trim(), location: f.location.trim(), job_type: f.job_type,
      work_mode: f.work_mode, salary_range: f.salary_range.trim(), apply_url: f.apply_url.trim(), description: f.description,
    };
    try {
      const saved = editing ? await jobsApi.update(job.id, { ...body, is_active: f.is_active }) : await jobsApi.create(body);
      onSaved(saved, editing);
    } catch (err) {
      if (Object.keys(err.fields || {}).length) setErrors(err.fields); else setFormError(err.message);
      setBusy(false);
    }
  }

  return (
    <Dialog title={editing ? "Edit job" : "Post a job"} subtitle={editing ? undefined : "Share an opening with students and fellow alumni."} size="wide" onClose={onClose}
      footer={<>
        <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
        <button type="submit" form="job-form" className="btn btn-primary" disabled={busy}>{busy && <span className="spinner" />}{editing ? "Save changes" : "Post job"}</button>
      </>}>
      <form id="job-form" className="form-grid" onSubmit={submit} noValidate>
        <div className="span-2"><FormError>{formError}</FormError></div>
        <TextField wrapClass="span-2" label="Job title" value={f.title} onChange={set("title")} error={errors.title} data-autofocus placeholder="e.g. Backend Engineer" />
        <TextField label="Company" value={f.company} onChange={set("company")} error={errors.company} />
        <TextField label="Location" optional value={f.location} onChange={set("location")} placeholder="City, or Remote" />
        <SelectField label="Job type" value={f.job_type} onChange={set("job_type")}>
          {Object.entries(JOB_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </SelectField>
        <SelectField label="Work mode" value={f.work_mode} onChange={set("work_mode")}>
          {Object.entries(WORK_MODES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </SelectField>
        <TextField label="Pay" optional value={f.salary_range} onChange={set("salary_range")} placeholder="e.g. ₹12-18 LPA" />
        <TextField label="Application link" optional value={f.apply_url} onChange={set("apply_url")} error={errors.apply_url} placeholder="https://" />
        <TextAreaField wrapClass="span-2" label="Description" optional rows={6} value={f.description} onChange={set("description")}
          error={errors.description} hint="What will the person do, and what should they already know?" />
        {editing && (
          <div className="span-2">
            <Switch checked={f.is_active} onChange={(v) => setF((x) => ({ ...x, is_active: v }))} title="Accepting applications"
              description="Turn this off to hide the job from everyone else." />
          </div>
        )}
      </form>
    </Dialog>
  );
}
