import { Link } from "react-router-dom";
import { ArrowUpRight, Briefcase, Building2, CalendarDays, Users } from "lucide-react";
import { alumniApi } from "../api/alumni";
import { eventsApi } from "../api/events";
import { jobsApi } from "../api/jobs";
import { statsApi } from "../api/stats";
import Avatar from "../components/Avatar";
import CountUp from "../components/CountUp";
import { PageHeader } from "../components/Layout";
import Reveal from "../components/Reveal";
import { Skeleton } from "../components/States";
import { useAuth } from "../context/AuthContext";
import { useQuery } from "../lib/hooks";
import { JOB_TYPES, classOf, eventParts, roleLine, timeAgo } from "../lib/format";

const STATS = [
  { key: "alumni", label: "Alumni", icon: Users, to: "/alumni" },
  { key: "companies", label: "Companies", icon: Building2, to: "/alumni" },
  { key: "open_jobs", label: "Open jobs", icon: Briefcase, to: "/jobs" },
  { key: "upcoming_events", label: "Upcoming events", icon: CalendarDays, to: "/events" },
];

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
};

export default function Dashboard() {
  const { user } = useAuth();
  const me = useQuery(() => alumniApi.me(), []);
  const stats = useQuery(() => statsApi.get(), []);
  const mine = useQuery(() => eventsApi.list({ registered: true, when: "upcoming", page_size: 3 }), []);
  const upcoming = useQuery(() => eventsApi.list({ when: "upcoming", page_size: 3 }), []);
  const jobs = useQuery(() => jobsApi.list({ page_size: 4 }), []);
  const year = me.data?.graduation_year;
  const branch = me.data?.branch;
  const isStudent = user.role === "student";
  // Students aren't listed in the directory, so show them alumni who offered to mentor (same branch first).
  const batch = useQuery(() => {
    if (!me.data) return Promise.resolve(null);
    if (isStudent) return alumniApi.list({ open_to_mentor: true, branch, page_size: 6 });
    return year ? alumniApi.list({ graduation_year: year, page_size: 6 }) : Promise.resolve(null);
  }, [me.data?.id, year, branch, isStudent]);

  const going = mine.data?.items || [];
  const events = going.length ? going : upcoming.data?.items || [];
  const batchmates = (batch.data?.items || []).filter((p) => p.user_id !== user.id).slice(0, 5);
  const firstName = user.full_name.split(" ")[0];

  return (
    <>
      <PageHeader title={`${greeting()}, ${firstName}`} subtitle="Here's what's happening in your network." />

      <section className="stat-row" aria-label="Network at a glance">
        {!stats.data
          ? Array.from({ length: 4 }, (_, i) => <Skeleton key={i} h={96} style={{ borderRadius: 18 }} />)
          : STATS.map(({ key, label, icon: Icon, to }, i) => (
            <Reveal key={key} delay={i * 70}>
              <Link to={to} className="stat-card glass lift">
                <span className="stat-ico" aria-hidden><Icon /></span>
                <span className="stat-body"><strong><CountUp value={stats.data[key]} /></strong><span className="dim">{label}</span></span>
              </Link>
            </Reveal>
          ))}
      </section>

      {me.data && me.data.completeness < 100 && (
        <Link to="/profile" className="nudge">
          <div>
            <strong>Your profile is {me.data.completeness}% complete.</strong>
            <span className="muted"> Finish it so classmates can find you.</span>
          </div>
          <div className="meter warn" aria-hidden><span style={{ width: `${me.data.completeness}%` }} /></div>
          <ArrowUpRight aria-hidden />
        </Link>
      )}

      <div className="dash-grid">
        <div className="dash-main">
          <section className="panel" aria-labelledby="ev-h">
            <div className="panel-head">
              <h2 id="ev-h">{going.length ? "Events you're going to" : "Coming up"}</h2>
              <Link to="/events" className="more">All events</Link>
            </div>
            {mine.loading || upcoming.loading ? <Skeleton h={120} /> : events.length === 0 ? (
              <p className="muted">No upcoming events yet.</p>
            ) : (
              <ul className="rows">
                {events.map((e) => {
                  const d = eventParts(e.start_time);
                  return (
                    <li key={e.id}>
                      <Link to="/events" className="row">
                        <span className="mini-date" aria-hidden><span>{d.month}</span><strong className="num">{d.day}</strong></span>
                        <span className="row-main"><strong>{e.title}</strong>
                          <span className="dim">{d.weekday}, {d.time}{e.venue ? `, ${e.venue}` : e.online_link ? ", Online" : ""}</span></span>
                        {e.is_registered && <span className="chip chip-ok">Going</span>}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="panel" aria-labelledby="jobs-h">
            <div className="panel-head">
              <h2 id="jobs-h">Newest jobs</h2>
              <Link to="/jobs" className="more">All jobs</Link>
            </div>
            {jobs.loading ? <Skeleton h={160} /> : !jobs.data?.items.length ? <p className="muted">No jobs posted yet.</p> : (
              <ul className="rows">
                {jobs.data.items.map((j) => (
                  <li key={j.id}>
                    <Link to="/jobs" className="row">
                      <Avatar name={j.company} size={40} />
                      <span className="row-main"><strong>{j.title}</strong>
                        <span className="dim">{j.company}{j.location ? `, ${j.location}` : ""}</span></span>
                      <span className="row-side"><span className="chip">{JOB_TYPES[j.job_type]}</span><span className="dim">{timeAgo(j.created_at)}</span></span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <aside className="dash-side">
          <section className="panel" aria-labelledby="batch-h">
            <div className="panel-head">
              <h2 id="batch-h">{isStudent ? "Alumni who can mentor you" : year ? classOf(year) : "Your batch"}</h2>
              {(isStudent || year) && <Link to={isStudent ? "/alumni?mentor=1" : `/alumni?year=${year}`} className="more">See all</Link>}
            </div>
            {!isStudent && !year ? (
              <p className="muted">Add your graduation year to see people from your batch. <Link to="/profile">Update profile</Link></p>
            ) : batch.loading ? <Skeleton h={150} /> : batchmates.length === 0 ? (
              <p className="muted">{isStudent ? "No alumni have offered to mentor yet." : `No one else from ${year} has joined yet.`}</p>
            ) : (
              <ul className="rows tight">
                {batchmates.map((p) => (
                  <li key={p.id}>
                    <Link to={`/alumni?q=${encodeURIComponent(p.full_name)}`} className="row">
                      <Avatar name={p.full_name} size={38} />
                      <span className="row-main"><strong>{p.full_name}</strong><span className="dim">{roleLine(p) || p.branch}</span></span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}
