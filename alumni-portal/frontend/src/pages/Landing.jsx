import { Link } from "react-router-dom";
import { ArrowRight, Briefcase, Building2, CalendarDays, ChevronDown, GraduationCap, Search, ShieldCheck, Sparkles, Users } from "lucide-react";
import { statsApi } from "../api/stats";
import BatchStrip from "../components/BatchStrip";
import CountUp from "../components/CountUp";
import Logo from "../components/Logo";
import NetworkCanvas from "../components/NetworkCanvas";
import Reveal from "../components/Reveal";
import { Skeleton } from "../components/States";
import ThemeToggle from "../components/ThemeToggle";
import { useAuth } from "../context/AuthContext";
import { useQuery } from "../lib/hooks";
import { plural } from "../lib/format";

const FEATURES = [
  { icon: Search, title: "Find people by batch", text: "Search the directory by graduation year, branch, company or skill. Open any profile to see where they work now." },
  { icon: Briefcase, title: "Jobs from people who were there", text: "Alumni post openings and internships at their own companies. Filter by type and work mode, then apply directly." },
  { icon: CalendarDays, title: "Events worth showing up for", text: "Reunions, webinars, workshops and career sessions in one agenda. Register in one tap and see who else is going." },
  { icon: GraduationCap, title: "Mentorship, made visible", text: "Alumni can mark themselves open to mentor, and students can filter the directory for exactly those people." },
  { icon: ShieldCheck, title: "You control your profile", text: "Show or hide yourself in the directory whenever you like. Sign-in is protected with token-based authentication." },
  { icon: Sparkles, title: "Made for every screen", text: "A fast, responsive interface with a light and a dark theme, on desktop, tablet and phone." },
];

const STEPS = [
  ["Create your account", "Sign up as an alumnus or a current student with your email."],
  ["Complete your profile", "Add your batch, company and skills so people can find you."],
  ["Search, apply, register", "Browse the directory, apply for jobs and book your seat at events."],
];

const FAQ = [
  ["Who can join Alumni Nexus?", "Alumni and current students. Students can browse the directory, jobs and events and register for events. Only alumni appear in the directory."],
  ["How do I appear in the directory?", "Register as an alumnus and add your graduation year. Your profile is visible by default, and you can hide it any time from your profile settings."],
  ["Who can post jobs and create events?", "Alumni and administrators. Students can view and apply, and can register for events."],
  ["Can I register for events?", "Yes. Open the Events page and register in one tap. Some events have limited seats, and you can see how full they are."],
  ["Does it work on my phone?", "Yes. The whole portal is responsive, with a bottom navigation bar on small screens and a light and dark theme."],
];

const IMPACT = (s) => [
  { icon: Users, label: "Alumni in the directory", value: s.alumni },
  { icon: Building2, label: "Companies represented", value: s.companies },
  { icon: Briefcase, label: "Open jobs", value: s.open_jobs },
  { icon: CalendarDays, label: "Upcoming events", value: s.upcoming_events },
];

export default function Landing() {
  const { user } = useAuth();
  const { data: stats, loading, error } = useQuery(() => statsApi.get(), []);

  return (
    <div className="landing">
      <header className="l-nav-wrap">
        <div className="l-nav">
          <Link to="/" aria-label="Alumni Nexus home"><Logo /></Link>
          <nav className="l-links" aria-label="Sections">
            <a href="#features">Features</a>
            <a href="#how">How it works</a>
            <a href="#faq">FAQ</a>
          </nav>
          <div className="l-nav-actions">
            <ThemeToggle />
            {user ? (
              <Link className="btn btn-primary" to="/dashboard">Open dashboard</Link>
            ) : (
              <>
                <Link className="btn btn-ghost" to="/login">Log in</Link>
                <Link className="btn btn-primary" to="/register">Get started</Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main id="main">
        <section className="l-hero-wrap">
          <NetworkCanvas className="hero-net" />
          <div className="l-hero">
            <div className="l-hero-copy">
              <span className="eyebrow"><span className="live-dot" aria-hidden />The alumni network for your college</span>
              <h1>Find your batch. <span className="text-grad">Find your next step.</span></h1>
              <p className="l-lead">
                Look people up by graduation year, discover jobs posted by alumni, and join the events that
                bring everyone back together.
              </p>
              <div className="l-cta">
                <Link className="btn btn-primary btn-lg" to={user ? "/alumni" : "/register"}>
                  {user ? "Browse the directory" : "Create your account"}<ArrowRight />
                </Link>
                {!user && <Link className="btn btn-secondary btn-lg" to="/login">Log in</Link>}
              </div>
              <ul className="l-trust">
                <li><ShieldCheck aria-hidden />Secure sign-in</li>
                <li><Users aria-hidden />Alumni and students</li>
                <li><Sparkles aria-hidden />Light and dark themes</li>
              </ul>
            </div>

            <div className="l-visual">
              <figure className="l-strip glass">
                <figcaption>
                  <strong>Alumni by graduation year</strong>
                  <span className="muted">Each bar is one batch. The taller the bar, the more of them are here.</span>
                </figcaption>
                {loading && !stats ? <Skeleton h={190} /> : stats?.batches?.length ? <BatchStrip years={stats.batches} compact /> : (
                  <p className="muted">Batches will appear here as alumni join.</p>
                )}
                {stats && (
                  <p className="l-strip-foot">
                    {plural(stats.alumni, "alumnus", "alumni")} at {plural(stats.companies, "company", "companies")}, with{" "}
                    {plural(stats.open_jobs, "open job")} and {plural(stats.upcoming_events, "upcoming event")}.
                  </p>
                )}
              </figure>

              <aside className="match-card glass" aria-label="Illustration: how mentor suggestions look">
                <div className="match-head">
                  <span className="match-ico" aria-hidden><Sparkles /></span>
                  <div><strong>Mentors in your branch</strong><span className="dim">Illustration</span></div>
                </div>
                <div className="match-row">
                  <span className="avatar" style={{ "--size": "40px", background: "linear-gradient(135deg, #5b52f0, #8b3dff)" }} aria-hidden>AN</span>
                  <div><strong>Alumnus, open to mentor</strong><span className="dim">Same branch, a few batches ahead</span></div>
                </div>
                <div className="match-chips"><span className="chip chip-ok">Open to mentor</span><span className="chip chip-batch">Same branch</span></div>
              </aside>
            </div>
          </div>
        </section>

        {!error && (
          <section className="l-section l-impact" aria-labelledby="impact">
            <Reveal><h2 id="impact">The network, <span className="text-grad">by the numbers</span></h2></Reveal>
            <div className="l-stats">
              {loading && !stats
                ? Array.from({ length: 4 }, (_, i) => <Skeleton key={i} h={118} style={{ borderRadius: 18 }} />)
                : IMPACT(stats).map(({ icon: Icon, label, value }, i) => (
                  <Reveal key={label} delay={i * 80} className="l-stat glass">
                    <span className="l-stat-ico" aria-hidden><Icon /></span>
                    <strong><CountUp value={value} /></strong>
                    <span className="muted">{label}</span>
                  </Reveal>
                ))}
            </div>
          </section>
        )}

        <section className="l-section" id="features" aria-labelledby="what">
          <Reveal><h2 id="what">Everything a college network <span className="text-grad">should do</span></h2></Reveal>
          <div className="l-features">
            {FEATURES.map(({ icon: Icon, title, text }, i) => (
              <Reveal as="article" key={title} delay={(i % 3) * 90} className="l-feature glass lift">
                <span className="l-feature-ico" aria-hidden><Icon /></span>
                <h3>{title}</h3>
                <p className="muted">{text}</p>
              </Reveal>
            ))}
          </div>
        </section>

        <section className="l-section l-steps" id="how" aria-labelledby="how-h">
          <Reveal><h2 id="how-h">Up and running in <span className="text-grad">three steps</span></h2></Reveal>
          <ol>
            {STEPS.map(([title, text], i) => (
              <Reveal as="li" key={title} delay={i * 110}>
                <span className="step-n num" aria-hidden="true">{i + 1}</span>
                <div><h3>{title}</h3><p className="muted">{text}</p></div>
              </Reveal>
            ))}
          </ol>
        </section>

        <section className="l-section l-faq" id="faq" aria-labelledby="faq-h">
          <Reveal><h2 id="faq-h">Questions, <span className="text-grad">answered</span></h2></Reveal>
          <Reveal className="faq-list">
            {FAQ.map(([q, a]) => (
              <details key={q} className="faq glass">
                <summary>{q}<ChevronDown aria-hidden /></summary>
                <p className="muted">{a}</p>
              </details>
            ))}
          </Reveal>
        </section>

        {!user && (
          <Reveal as="section" className="l-final">
            <div>
              <h2>Your classmates are already in the directory.</h2>
              <p>Create your account, add your batch, and see who is here.</p>
            </div>
            <Link className="btn btn-lg btn-light" to="/register">Join Alumni Nexus<ArrowRight /></Link>
          </Reveal>
        )}
      </main>

      <footer className="l-foot-wrap">
        <div className="l-foot">
          <div className="l-foot-brand">
            <Logo size={26} />
            <p className="dim">A college alumni portal: directory, jobs and events in one place.</p>
          </div>
          <nav className="l-foot-links" aria-label="Footer">
            <a href="#features">Features</a>
            <a href="#how">How it works</a>
            <a href="#faq">FAQ</a>
            {user ? <Link to="/dashboard">Dashboard</Link> : <><Link to="/login">Log in</Link><Link to="/register">Get started</Link></>}
          </nav>
          <p className="dim l-copy">© {new Date().getFullYear()} Alumni Nexus</p>
        </div>
      </footer>
    </div>
  );
}
