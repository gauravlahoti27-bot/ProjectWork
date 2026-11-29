import { useState } from "react";
import { useLocation } from "react-router-dom";
import { ExternalLink, Eye, GraduationCap, MapPin, Pencil, Sparkles } from "lucide-react";
import { alumniApi } from "../api/alumni";
import Avatar from "../components/Avatar";
import { FormError, Switch, TagsInput, TextAreaField, TextField } from "../components/Fields";
import { PageHeader } from "../components/Layout";
import ProfilePreview from "../components/ProfilePreview";
import { ErrorState, Skeleton } from "../components/States";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { useQuery } from "../lib/hooks";
import { BRANCHES, classOf, roleLine } from "../lib/format";

const MISSING_LABELS = {
  headline: "a headline", graduation_year: "your graduation year", branch: "your branch", company: "your company",
  job_title: "your job title", location: "your location", bio: "a short bio", skills: "your skills", linkedin_url: "your LinkedIn link",
};
const missingFields = (p) => Object.keys(MISSING_LABELS).filter((k) => (k === "skills" ? p.skills.length === 0 : !p[k]));

export default function Profile() {
  const { user, refresh } = useAuth();
  const toast = useToast();
  const welcome = Boolean(useLocation().state?.welcome);
  const isAlumni = user.role === "alumni";

  const { data: profile, error, reload, setData } = useQuery(() => alumniApi.me(), []);
  const [editing, setEditing] = useState(welcome);
  const [preview, setPreview] = useState(false);
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);

  const draft = form || (profile && toForm(profile));
  const set = (k) => (e) => { setForm({ ...draft, [k]: e.target.value }); setErrors((x) => ({ ...x, [k]: undefined })); };
  const setVal = (k) => (v) => setForm({ ...draft, [k]: v });

  const startEdit = () => { setForm(toForm(profile)); setErrors({}); setFormError(""); setEditing(true); };
  const cancel = () => { setForm(null); setEditing(false); };

  async function save(e) {
    e.preventDefault();
    const found = {};
    if (draft.full_name.trim().length < 2) found.full_name = "Enter your full name.";
    if (draft.graduation_year && (!Number.isInteger(Number(draft.graduation_year)) || Number(draft.graduation_year) < 1950 || Number(draft.graduation_year) > 2100))
      found.graduation_year = "Enter a four-digit year.";
    for (const k of ["linkedin_url", "github_url"]) if (draft[k] && !/^https?:\/\//i.test(draft[k].trim())) found[k] = "The link must start with http:// or https://";
    setErrors(found);
    if (Object.keys(found).length) return;

    setBusy(true); setFormError("");
    try {
      const body = {
        full_name: draft.full_name.trim(), headline: draft.headline, branch: draft.branch, company: draft.company,
        job_title: draft.job_title, location: draft.location, bio: draft.bio, skills: draft.skills,
        linkedin_url: draft.linkedin_url, github_url: draft.github_url,
        graduation_year: draft.graduation_year ? Number(draft.graduation_year) : null,
        ...(isAlumni ? { open_to_mentor: draft.open_to_mentor, is_public: draft.is_public } : {}),
      };
      const saved = await alumniApi.updateMe(body);
      setData(saved);
      await refresh(); // the name in the sidebar may have changed
      toast.success("Profile saved.");
      setForm(null); setEditing(false);
    } catch (err) {
      if (Object.keys(err.fields || {}).length) setErrors(err.fields); else setFormError(err.message);
    }
    setBusy(false);
  }

  if (error && !profile) return <><PageHeader title="My profile" /><ErrorState error={error} onRetry={reload} /></>;
  if (!profile) return <><PageHeader title="My profile" /><Skeleton h={320} style={{ borderRadius: 16 }} /></>;

  const missing = missingFields(profile);

  return (
    <>
      <PageHeader title="My profile"
        subtitle={isAlumni ? "This is what classmates see when they find you in the directory." : "Students can add details here but don't appear in the alumni directory."}
        actions={!editing && (
          <>
            {isAlumni && <button className="btn btn-secondary" onClick={() => setPreview(true)}><Eye />See how others see it</button>}
            <button className="btn btn-primary" onClick={startEdit}><Pencil />Edit profile</button>
          </>
        )} />

      {welcome && editing && (
        <div className="callout"><Sparkles aria-hidden /><div><strong>Welcome to Alumni Nexus.</strong> Fill in what you can. A complete profile is much easier to find.</div></div>
      )}

      {!editing ? (
        <div className="profile-grid">
          <section className="panel profile-card">
            <div className="pc-head">
              <Avatar name={user.full_name} size={84} />
              <div>
                <h2>{profile.full_name}</h2>
                <p className="muted">{roleLine(profile) || "Add your job title and company"}</p>
                {profile.headline && <p className="pv-headline">{profile.headline}</p>}
              </div>
            </div>
            <div className="pv-facts">
              <span className="chip chip-batch"><GraduationCap aria-hidden />{classOf(profile.graduation_year)}</span>
              {profile.branch && <span className="chip">{profile.branch}</span>}
              {profile.location && <span className="chip"><MapPin aria-hidden />{profile.location}</span>}
            </div>

            <h3>About</h3>
            {profile.bio ? <p className="pre">{profile.bio}</p> : <p className="dim">You haven't written a bio yet.</p>}
            <h3>Skills</h3>
            {profile.skills.length ? <div className="pv-skills">{profile.skills.map((s) => <span key={s} className="chip">{s}</span>)}</div> : <p className="dim">No skills listed yet.</p>}
            <h3>Links</h3>
            <div className="pc-links">
              {profile.linkedin_url ? <a className="btn btn-secondary btn-sm" href={profile.linkedin_url} target="_blank" rel="noopener noreferrer">LinkedIn<ExternalLink /></a> : null}
              {profile.github_url ? <a className="btn btn-secondary btn-sm" href={profile.github_url} target="_blank" rel="noopener noreferrer">GitHub<ExternalLink /></a> : null}
              {!profile.linkedin_url && !profile.github_url && <p className="dim">No links added.</p>}
            </div>
          </section>

          <aside className="panel completeness">
            <h2>Profile strength</h2>
            <p className="big num">{profile.completeness}%</p>
            <div className={`meter ${profile.completeness < 60 ? "warn" : ""}`} role="img" aria-label={`${profile.completeness}% complete`}><span style={{ width: `${profile.completeness}%` }} /></div>
            {missing.length ? (
              <p className="muted">Add {missing.slice(0, 3).map((k) => MISSING_LABELS[k]).join(", ")}{missing.length > 3 ? ` and ${missing.length - 3} more` : ""} to finish your profile.</p>
            ) : <p className="muted">Your profile is complete.</p>}
            {isAlumni && (
              <ul className="status-list">
                <li><span className={`dot ${profile.is_public ? "on" : ""}`} />{profile.is_public ? "Visible in the directory" : "Hidden from the directory"}</li>
                <li><span className={`dot ${profile.open_to_mentor ? "on" : ""}`} />{profile.open_to_mentor ? "Open to mentoring" : "Not offering mentoring"}</li>
              </ul>
            )}
            <button className="btn btn-secondary btn-block" onClick={startEdit}><Pencil />Edit profile</button>
          </aside>
        </div>
      ) : (
        <form className="panel profile-form" onSubmit={save} noValidate>
          <FormError>{formError}</FormError>

          <fieldset>
            <legend>The basics</legend>
            <div className="form-grid">
              <TextField label="Full name" value={draft.full_name} onChange={set("full_name")} error={errors.full_name} />
              <TextField label="Headline" optional value={draft.headline} onChange={set("headline")} error={errors.headline} placeholder="One line about what you do" maxLength={160} />
              <TextField label={isAlumni ? "Graduation year" : "Expected graduation year"} optional inputMode="numeric" value={draft.graduation_year} onChange={set("graduation_year")} error={errors.graduation_year} />
              <div className="field">
                <label htmlFor="p-branch">Branch <span className="opt">(optional)</span></label>
                <input id="p-branch" className="input" list="p-branches" value={draft.branch} onChange={set("branch")} />
                <datalist id="p-branches">{BRANCHES.map((b) => <option key={b} value={b} />)}</datalist>
              </div>
            </div>
          </fieldset>

          <fieldset>
            <legend>Where you work</legend>
            <div className="form-grid">
              <TextField label="Company" optional value={draft.company} onChange={set("company")} />
              <TextField label="Job title" optional value={draft.job_title} onChange={set("job_title")} />
              <TextField wrapClass="span-2" label="Location" optional value={draft.location} onChange={set("location")} placeholder="City" />
            </div>
          </fieldset>

          <fieldset>
            <legend>About you</legend>
            <div className="form-grid">
              <TextAreaField wrapClass="span-2" label="Bio" optional rows={5} maxLength={2000} value={draft.bio} onChange={set("bio")} error={errors.bio}
                hint={`${draft.bio.length}/2000 characters`} />
              <div className="span-2"><TagsInput label="Skills" value={draft.skills} onChange={setVal("skills")} /></div>
              <TextField label="LinkedIn" optional value={draft.linkedin_url} onChange={set("linkedin_url")} error={errors.linkedin_url} placeholder="https://linkedin.com/in/you" />
              <TextField label="GitHub" optional value={draft.github_url} onChange={set("github_url")} error={errors.github_url} placeholder="https://github.com/you" />
            </div>
          </fieldset>

          {isAlumni && (
            <fieldset>
              <legend>Visibility</legend>
              <div className="switches">
                <Switch checked={draft.open_to_mentor} onChange={setVal("open_to_mentor")} title="Open to mentoring" description="Shows a badge on your card so students know they can reach out." />
                <Switch checked={draft.is_public} onChange={setVal("is_public")} title="Show me in the directory" description="Turn this off to hide your profile from other members." />
              </div>
            </fieldset>
          )}

          <div className="form-actions">
            <button type="button" className="btn btn-secondary" onClick={cancel}>Cancel</button>
            <button className="btn btn-primary" disabled={busy}>{busy && <span className="spinner" />}Save profile</button>
          </div>
        </form>
      )}

      {preview && <ProfilePreview person={profile} onClose={() => setPreview(false)} />}
    </>
  );
}

function toForm(p) {
  return {
    full_name: p.full_name, headline: p.headline, graduation_year: p.graduation_year ?? "", branch: p.branch,
    company: p.company, job_title: p.job_title, location: p.location, bio: p.bio, skills: p.skills,
    linkedin_url: p.linkedin_url, github_url: p.github_url, open_to_mentor: p.open_to_mentor, is_public: p.is_public,
  };
}
