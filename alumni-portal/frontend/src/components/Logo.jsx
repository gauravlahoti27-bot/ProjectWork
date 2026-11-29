export function LogoMark({ size = 30 }) {
  return (
    <span className="logo-mark" style={{ "--s": `${size}px` }} aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="5" cy="6" r="2" /><circle cx="19" cy="6" r="2" /><circle cx="12" cy="18" r="2" />
        <path d="M6.7 7.3 10.5 16M17.3 7.3 13.5 16M7 6h10" />
      </svg>
    </span>
  );
}

export default function Logo({ size }) {
  return (
    <span className="logo">
      <LogoMark size={size} />
      <span className="logo-word">Alumni <span className="logo-accent">Nexus</span></span>
    </span>
  );
}
