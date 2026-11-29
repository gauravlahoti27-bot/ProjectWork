import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import AuthShell from "../components/AuthShell";
import { FormError, PasswordField, TextField } from "../components/Fields";

const DEMOS = [
  { label: "Student", email: "student@alumni.demo" },
  { label: "Alumnus", email: "asha.nair@alumni.demo" },
  { label: "Admin", email: "admin@alumni.demo" },
];

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ email: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const redirectTo = location.state?.from?.pathname || "/dashboard";

  async function submit(e) {
    e.preventDefault();
    setError("");
    if (!form.email.trim() || !form.password) return setError("Enter your email and password.");
    setBusy(true);
    try {
      await login(form.email.trim(), form.password);
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title="Log in"
      subtitle="Welcome back. Pick up where you left off."
      footer={<>New here? <Link to="/register">Create an account</Link></>}
    >
      <form className="auth-form" onSubmit={submit} noValidate>
        <FormError>{error}</FormError>
        <TextField label="Email" type="email" autoComplete="email" value={form.email} onChange={set("email")} placeholder="you@example.com" autoFocus />
        <PasswordField label="Password" autoComplete="current-password" value={form.password} onChange={set("password")} />
        <button className="btn btn-primary btn-lg btn-block" disabled={busy}>
          {busy && <span className="spinner" />}Log in
        </button>
      </form>

      {import.meta.env.DEV && (
        <div className="demo-box">
          <p className="hint">Development only: fill a seeded demo account (password Password@123).</p>
          <div className="demo-btns">
            {DEMOS.map((d) => (
              <button key={d.email} type="button" className="btn btn-secondary btn-sm"
                onClick={() => setForm({ email: d.email, password: "Password@123" })}>{d.label}</button>
            ))}
          </div>
        </div>
      )}
    </AuthShell>
  );
}
