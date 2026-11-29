import { Link } from "react-router-dom";
import { statsApi } from "../api/stats";
import { useQuery } from "../lib/hooks";
import BatchStrip from "./BatchStrip";
import Logo from "./Logo";

/** Two-column frame for login / register: story + live batch strip on the left, form on the right. */
export default function AuthShell({ title, subtitle, children, footer }) {
  const { data } = useQuery(() => statsApi.get(), []);
  return (
    <div className="auth">
      <aside className="auth-side">
        <Link to="/" className="auth-logo" aria-label="Alumni Nexus home"><Logo /></Link>
        <div>
          <h2>Your batch is still here.</h2>
          <p>Every bar is a graduating class. Sign in to see who is in yours, and who graduated before you.</p>
        </div>
        <div className="auth-strip">{data?.batches?.length ? <BatchStrip years={data.batches} compact /> : null}</div>
      </aside>
      <main className="auth-main">
        <div className="auth-card">
          <Link to="/" className="auth-logo-mobile" aria-label="Alumni Nexus home"><Logo size={28} /></Link>
          <h1>{title}</h1>
          <p className="muted">{subtitle}</p>
          {children}
          <p className="auth-foot muted">{footer}</p>
        </div>
      </main>
    </div>
  );
}
