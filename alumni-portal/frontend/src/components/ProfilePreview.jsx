import { ExternalLink, GraduationCap, HeartHandshake, MapPin } from "lucide-react";
import { classOf, roleLine } from "../lib/format";
import Avatar from "./Avatar";
import Dialog from "./Dialog";

export default function ProfilePreview({ person, onClose }) {
  return (
    <Dialog variant="drawer" label={`${person.full_name}'s profile`} onClose={onClose}
      footer={person.linkedin_url || person.github_url ? (
        <>
          {person.github_url && <a className="btn btn-secondary" href={person.github_url} target="_blank" rel="noopener noreferrer">GitHub<ExternalLink /></a>}
          {person.linkedin_url && <a className="btn btn-primary" href={person.linkedin_url} target="_blank" rel="noopener noreferrer">View on LinkedIn<ExternalLink /></a>}
        </>
      ) : null}>
      <div className="pv-head">
        <Avatar name={person.full_name} size={76} />
        <div>
          <h2>{person.full_name}</h2>
          <p className="muted">{roleLine(person) || "Profile not completed yet"}</p>
          {person.headline && person.job_title && <p className="pv-headline">{person.headline}</p>}
        </div>
      </div>

      <div className="pv-facts">
        <span className="chip chip-batch"><GraduationCap aria-hidden />{classOf(person.graduation_year)}</span>
        {person.branch && <span className="chip">{person.branch}</span>}
        {person.location && <span className="chip"><MapPin aria-hidden />{person.location}</span>}
      </div>

      {person.open_to_mentor && (
        <div className="pv-mentor">
          <HeartHandshake aria-hidden />
          <span>Happy to mentor students and recent graduates. Reach out on LinkedIn to start a conversation.</span>
        </div>
      )}

      <section className="pv-section">
        <h3>About</h3>
        {person.bio ? <p className="pre">{person.bio}</p> : <p className="dim">No bio yet.</p>}
      </section>

      <section className="pv-section">
        <h3>Skills</h3>
        {person.skills.length ? (
          <div className="pv-skills">{person.skills.map((s) => <span key={s} className="chip">{s}</span>)}</div>
        ) : <p className="dim">No skills listed.</p>}
      </section>
    </Dialog>
  );
}
