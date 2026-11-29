import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import AuthShell from "../components/AuthShell";
import { FormError, PasswordField, TextField } from "../components/Fields";
import { BRANCHES } from "../lib/format";

const THIS_YEAR = new Date().getFullYear();

function validate(f, role) {
  const e = {};
  if (f.full_name.trim().length < 2) e.full_name = "Enter your full name.";
  if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) e.email = "Enter a valid email address.";
  if (f.password.length < 8) e.password = "Use at least 8 characters.";
  else if (new TextEncoder().encode(f.password).length > 72) e.password = "That password is too long (72 bytes max).";
  if (f.graduation_year) {
    const y = Number(f.graduation_year);
    const max = role === "student" ? THIS_YEAR + 8 : THIS_YEAR + 1;
    if (!Number.isInteger(y) || y < 1950 || y > max) e.graduation_year = `Enter a year between 1950 and ${max}.`;
  }
  return e;
}

export default function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [role, setRole] = useState("alumni");
  const [form, setForm] = useState({ full_name: "", email: "", password: "", graduation_year: "", branch: "" });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);

  const set = (k) => (e) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    if (errors[k]) setErrors((x) => ({ ...x, [k]: undefined }));
  };

  async function submit(e) {
    e.preventDefault();
    setFormError("");
    const found = validate(form, role);
    setErrors(found);
    if (Object.keys(found).length) return;

    setBusy(true);
    try {
      await register({
        full_name: form.full_name.trim(),
        email: form.email.trim(),
        password: form.password,
        role,
        graduation_year: form.graduation_year ? Number(form.graduation_year) : null,
        branch: form.branch.trim(),
      });
      navigate("/profile", { replace: true, state: { welcome: true } });
    } catch (err) {
      if (Object.keys(err.fields || {}).length) setErrors(err.fields);
      else setFormError(err.message);
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title="Create your account"
      subtitle="It takes a minute. You can finish your profile afterwards."
      footer={<>Already registered? <Link to="/login">Log in</Link></>}
    >
      <form className="auth-form" onSubmit={submit} noValidate>
        <FormError>{formError}</FormError>

        <div className="field">
          <span className="label" id="role-label">I am</span>
          <div className="segmented" role="group" aria-labelledby="role-label">
            <button type="button" aria-pressed={role === "alumni"} onClick={() => setRole("alumni")}>An alumnus</button>
            <button type="button" aria-pressed={role === "student"} onClick={() => setRole("student")}>A current student</button>
          </div>
        </div>

        <TextField label="Full name" autoComplete="name" value={form.full_name} onChange={set("full_name")} error={errors.full_name} />
        <TextField label="Email" type="email" autoComplete="email" value={form.email} onChange={set("email")} error={errors.email} />
        <PasswordField label="Password" autoComplete="new-password" value={form.password} onChange={set("password")}
          error={errors.password} hint="At least 8 characters." />

        <div className="form-grid">
          <TextField label={role === "student" ? "Expected graduation year" : "Graduation year"} optional inputMode="numeric"
            placeholder={String(role === "student" ? THIS_YEAR + 1 : THIS_YEAR - 3)} value={form.graduation_year}
            onChange={set("graduation_year")} error={errors.graduation_year} />
          <div className="field">
            <label htmlFor="branch">Branch <span className="opt">(optional)</span></label>
            <input id="branch" className="input" list="branches" value={form.branch} onChange={set("branch")} placeholder="Start typing" />
            <datalist id="branches">{BRANCHES.map((b) => <option key={b} value={b} />)}</datalist>
          </div>
        </div>

        <button className="btn btn-primary btn-lg btn-block" disabled={busy}>
          {busy && <span className="spinner" />}Create account
        </button>
      </form>
    </AuthShell>
  );
}
