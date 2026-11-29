import { HeartHandshake, MapPin } from "lucide-react";
import { classOf, roleLine } from "../lib/format";
import Avatar from "./Avatar";

export default function AlumniCard({ person, onOpen }) {
  const shown = person.skills.slice(0, 3);
  const extra = person.skills.length - shown.length;
  return (
    <button type="button" className="person" onClick={() => onOpen(person)} aria-label={`View ${person.full_name}'s profile`}>
      <span className="person-top">
        <Avatar name={person.full_name} size={52} />
        <span className="person-id">
          <span className="person-name">{person.full_name}</span>
          <span className="person-role">{roleLine(person) || "Profile not completed yet"}</span>
        </span>
      </span>

      <span className="person-meta">
        <span className="chip chip-batch">{classOf(person.graduation_year)}</span>
        {person.branch && <span className="person-branch">{person.branch}</span>}
      </span>

      {person.location && <span className="person-loc"><MapPin aria-hidden />{person.location}</span>}

      <span className="person-skills">
        {shown.map((s) => <span key={s} className="chip">{s}</span>)}
        {extra > 0 && <span className="chip chip-line">+{extra}</span>}
      </span>

      {person.open_to_mentor && <span className="chip chip-ok person-mentor"><HeartHandshake aria-hidden />Open to mentoring</span>}
    </button>
  );
}
