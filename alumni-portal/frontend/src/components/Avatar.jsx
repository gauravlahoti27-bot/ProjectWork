import { avatarColor, initials } from "../lib/format";

export default function Avatar({ name, size = 48 }) {
  return (
    <span className="avatar" style={{ "--size": `${size}px`, background: avatarColor(name) }} aria-hidden="true">
      {initials(name)}
    </span>
  );
}
