import { useId, useState } from "react";
import { AlertCircle, Eye, EyeOff, X } from "lucide-react";

const Err = ({ id, children }) =>
  children ? <p className="field-error" id={id}><AlertCircle aria-hidden />{children}</p> : null;

export function TextField({ label, optional, error, hint, className = "", wrapClass = "", type = "text", ...rest }) {
  const id = useId();
  return (
    <div className={`field ${wrapClass}`}>
      <label htmlFor={id}>{label}{optional && <span className="opt"> (optional)</span>}</label>
      <input id={id} type={type} className={`input ${error ? "is-invalid" : ""} ${className}`} aria-invalid={!!error}
        aria-describedby={error ? `${id}-e` : hint ? `${id}-h` : undefined} {...rest} />
      {hint && !error && <p className="hint" id={`${id}-h`}>{hint}</p>}
      <Err id={`${id}-e`}>{error}</Err>
    </div>
  );
}

export function PasswordField({ label = "Password", error, hint, ...rest }) {
  const id = useId();
  const [show, setShow] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="input-wrap">
        <input id={id} type={show ? "text" : "password"} className={`input ${error ? "is-invalid" : ""}`}
          aria-invalid={!!error} aria-describedby={error ? `${id}-e` : hint ? `${id}-h` : undefined} {...rest} />
        <button type="button" className="btn btn-ghost btn-icon reveal" onClick={() => setShow((s) => !s)}
          aria-label={show ? "Hide password" : "Show password"}>{show ? <EyeOff /> : <Eye />}</button>
      </div>
      {hint && !error && <p className="hint" id={`${id}-h`}>{hint}</p>}
      <Err id={`${id}-e`}>{error}</Err>
    </div>
  );
}

export function SelectField({ label, optional, error, children, wrapClass = "", ...rest }) {
  const id = useId();
  return (
    <div className={`field ${wrapClass}`}>
      <label htmlFor={id}>{label}{optional && <span className="opt"> (optional)</span>}</label>
      <select id={id} className={`select ${error ? "is-invalid" : ""}`} aria-invalid={!!error} {...rest}>{children}</select>
      <Err>{error}</Err>
    </div>
  );
}

export function TextAreaField({ label, optional, error, hint, wrapClass = "", ...rest }) {
  const id = useId();
  return (
    <div className={`field ${wrapClass}`}>
      <label htmlFor={id}>{label}{optional && <span className="opt"> (optional)</span>}</label>
      <textarea id={id} className={`textarea ${error ? "is-invalid" : ""}`} aria-invalid={!!error} {...rest} />
      {hint && !error && <p className="hint">{hint}</p>}
      <Err>{error}</Err>
    </div>
  );
}

export function Switch({ checked, onChange, title, description }) {
  return (
    <label className="switch">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="track" aria-hidden="true" />
      <span className="sw-text">
        <span className="sw-title">{title}</span>
        {description && <span className="sw-desc">{description}</span>}
      </span>
    </label>
  );
}

/** Type a skill, press Enter or comma to add it; Backspace on an empty box removes the last one. */
export function TagsInput({ label, value, onChange, max = 20, placeholder = "Type a skill and press Enter" }) {
  const id = useId();
  const [draft, setDraft] = useState("");

  const add = (raw) => {
    const t = raw.replace(/,/g, " ").trim();
    if (t && !value.some((v) => v.toLowerCase() === t.toLowerCase()) && value.length < max) onChange([...value, t.slice(0, 40)]);
    setDraft("");
  };
  const onKeyDown = (e) => {
    if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(draft); }
    else if (e.key === "Backspace" && !draft && value.length) onChange(value.slice(0, -1));
  };

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="tags-input">
        {value.map((t) => (
          <span key={t} className="chip chip-line">
            {t}
            <button type="button" onClick={() => onChange(value.filter((v) => v !== t))} aria-label={`Remove ${t}`}><X /></button>
          </span>
        ))}
        <input id={id} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKeyDown}
          onBlur={() => draft && add(draft)} placeholder={value.length ? "" : placeholder} />
      </div>
      <p className="hint">{value.length}/{max} skills</p>
    </div>
  );
}

export const FormError = ({ children }) =>
  children ? <div className="form-error" role="alert"><AlertCircle aria-hidden /><span>{children}</span></div> : null;
