import { NavLink, Outlet, useLocation } from "react-router-dom";
import { Briefcase, CalendarDays, LayoutDashboard, LogOut, UserRound, Users } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import Avatar from "./Avatar";
import Logo from "./Logo";
import ThemeToggle from "./ThemeToggle";

const NAV = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/alumni", label: "Directory", icon: Users },
  { to: "/jobs", label: "Jobs", icon: Briefcase },
  { to: "/events", label: "Events", icon: CalendarDays },
  { to: "/profile", label: "My profile", short: "Profile", icon: UserRound },
];

export default function Layout() {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();

  return (
    <div className="shell">
      <a href="#main" className="skip-link">Skip to content</a>
      <aside className="rail">
        <NavLink to="/dashboard" className="rail-brand" aria-label="Alumni Nexus home"><Logo /></NavLink>
        <nav className="rail-nav" aria-label="Main">
          <span className="rail-label">Menu</span>
          {NAV.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} className={({ isActive }) => `rail-link ${isActive ? "active" : ""}`}>
              <Icon aria-hidden />{label}
            </NavLink>
          ))}
        </nav>
        <div className="rail-foot">
          <div className="who">
            <Avatar name={user.full_name} size={40} />
            <div className="who-text">
              <strong>{user.full_name}</strong>
              <span className="dim">{user.role[0].toUpperCase() + user.role.slice(1)}</span>
            </div>
          </div>
          <div className="rail-actions">
            <ThemeToggle />
            <button className="btn btn-ghost btn-sm" onClick={logout}><LogOut />Log out</button>
          </div>
        </div>
      </aside>

      <header className="topbar">
        <NavLink to="/dashboard" aria-label="Alumni Nexus home"><Logo size={28} /></NavLink>
        <div className="topbar-actions">
          <ThemeToggle />
          <button className="btn btn-ghost btn-icon" onClick={logout} aria-label="Log out"><LogOut /></button>
        </div>
      </header>

      {/* key = pathname replays the entrance animation on every route change */}
      <main className="main page-enter" id="main" key={pathname}><Outlet /></main>

      <nav className="tabbar" aria-label="Main">
        {NAV.map(({ to, label, short, icon: Icon }) => (
          <NavLink key={to} to={to} className={({ isActive }) => `tab ${isActive ? "active" : ""}`}>
            <Icon aria-hidden /><span>{short || label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {subtitle && <p className="muted">{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}
