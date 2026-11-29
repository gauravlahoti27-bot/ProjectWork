"""Fill the database with realistic sample data for development.

    python -m app.seed            # adds data only if the database is empty
    python -m app.seed --reset    # wipes users/jobs/events first, then re-seeds

Every demo account uses the password  Password@123   (development only - never seed a real server).
"""
import random
import sys
from datetime import timedelta

from sqlalchemy import delete, select

from app.core.database import SessionLocal
from app.core.security import hash_password
from app.core.time import utcnow
from app.models import AlumniProfile, Event, EventRegistration, Job, User

PASSWORD = "Password@123"
CE, IT, EXTC, MECH, CHEM, BIO = ("Computer Engineering", "Information Technology", "Electronics & Telecom",
                                 "Mechanical Engineering", "Chemical Engineering", "Biomedical Engineering")

# name, batch, branch, company, job title, location, skills, headline, open to mentor
ALUMNI = [
    ("Asha Nair", 2018, CE, "Google", "Software Engineer", "Bengaluru", "Go, Distributed Systems, Kubernetes", "Building reliable infrastructure at scale", True),
    ("Rohan Mehta", 2019, CE, "Razorpay", "Senior Backend Engineer", "Bengaluru", "Python, FastAPI, PostgreSQL", "Payments APIs and the people who use them", True),
    ("Priya Iyer", 2020, IT, "Microsoft", "Product Manager", "Hyderabad", "Product Strategy, SQL, User Research", "Turning messy problems into shipped products", True),
    ("Karan Shah", 2017, MECH, "Tata Motors", "Design Engineer", "Pune", "CAD, EV Powertrain, FEA", "Making electric vehicles cheaper to build", False),
    ("Sneha Kulkarni", 2021, CE, "Amazon", "SDE II", "Bengaluru", "Java, AWS, System Design", "Backend engineer who loves clean APIs", True),
    ("Aditya Rao", 2016, EXTC, "Qualcomm", "Staff Engineer", "Hyderabad", "Embedded C, DSP, 5G", "Signals, silicon and the odd firmware bug", True),
    ("Meera Pillai", 2022, IT, "Deloitte", "Data Analyst", "Mumbai", "SQL, Power BI, Python", "Data storytelling for finance teams", False),
    ("Vikram Joshi", 2018, CHEM, "Reliance Industries", "Process Engineer", "Navi Mumbai", "Aspen Plus, Process Safety, Six Sigma", "Process optimisation in petrochemicals", False),
    ("Ananya Desai", 2023, CE, "Zomato", "Frontend Engineer", "Gurugram", "React, TypeScript, Accessibility", "Fast, accessible interfaces", True),
    ("Siddharth Patil", 2020, CE, "Goldman Sachs", "Analyst, Engineering", "Bengaluru", "Java, Kafka, Low Latency", "Trading systems and tight loops", False),
    ("Neha Sawant", 2019, BIO, "Philips Healthcare", "Clinical Applications Specialist", "Pune", "Medical Imaging, Regulatory, MATLAB", "Where hospitals meet hardware", True),
    ("Arjun Menon", 2024, IT, "Infosys", "Systems Engineer", "Mumbai", "Java, Spring Boot, SQL", "Early career, always learning", False),
    ("Divya Nambiar", 2017, CE, "Adobe", "Computer Scientist", "Noida", "Machine Learning, Python, Computer Vision", "ML for creative tools", True),
    ("Rahul Gupta", 2021, EXTC, "Texas Instruments", "Analog Design Engineer", "Bengaluru", "Analog IC, Cadence, Power Management", "Power management chips", False),
    ("Ishita Banerjee", 2022, CE, "Swiggy", "Data Scientist", "Bengaluru", "Python, Recommender Systems, Spark", "Better food recommendations, one model at a time", True),
    ("Manish Yadav", 2018, MECH, "Larsen & Toubro", "Project Engineer", "Mumbai", "Project Management, AutoCAD, Piping", "Delivering heavy engineering on time", False),
    ("Tanvi Kapoor", 2025, CE, "Atlassian", "Graduate Software Engineer", "Bengaluru", "TypeScript, Node.js, React", "Fresh graduate, shipping already", False),
    ("Harsh Vora", 2019, IT, "Paytm", "Engineering Manager", "Noida", "Leadership, Java, Microservices", "Growing engineers and platforms", True),
    ("Kavya Reddy", 2020, BIO, "Biocon", "Research Associate", "Bengaluru", "Bioinformatics, Python, R", "Computation for biologics", True),
    ("Nikhil Chavan", 2016, CE, "Flipkart", "Principal Engineer", "Bengaluru", "System Design, Scala, Search", "Search relevance at scale", True),
    ("Pooja Hegde", 2023, IT, "Accenture", "Cloud Consultant", "Pune", "Azure, Terraform, DevOps", "Helping teams move to the cloud", False),
    ("Yash Thakkar", 2021, CE, "Meesho", "Backend Engineer", "Bengaluru", "Python, Django, Redis", "Commerce backends for the next billion", True),
    ("Shruti Bhatt", 2018, EXTC, "Jio Platforms", "Network Architect", "Navi Mumbai", "5G, RAN, Telecom", "Networks that reach everyone", False),
    ("Aman Sharma", 2024, CE, "Postman", "Software Engineer", "Bengaluru", "Node.js, APIs, Testing", "APIs all the way down", True),
    ("Riya Fernandes", 2022, CHEM, "Asian Paints", "R&D Chemist", "Mumbai", "Formulation, Lab Automation, QA", "Colour chemistry", False),
    ("Dev Malhotra", 2017, IT, "Thoughtworks", "Tech Lead", "Pune", "Agile, Clean Code, Cloud Native", "Pragmatic software delivery", True),
    ("Simran Kaur", 2020, CE, "Stripe", "Software Engineer", "Bengaluru", "Ruby, Go, Payments", "Financial infrastructure", True),
    ("Omkar Gaikwad", 2019, MECH, "Mahindra", "Manufacturing Engineer", "Nashik", "Lean, CNC, Automation", "Factory floors and flow", False),
    ("Tara Dsouza", 2026, IT, "Capgemini", "Associate Consultant", "Mumbai", "SQL, Java, Testing", "Just graduated", False),
    ("Lakshya Jain", 2021, CE, "CRED", "Android Developer", "Bengaluru", "Kotlin, Android, Jetpack Compose", "Smooth mobile experiences", True),
]

JOBS = [
    ("Backend Engineer (Python)", "Razorpay", "Bengaluru", "full-time", "hybrid", "₹18-30 LPA",
     "Own services that move money for millions of merchants. You will design FastAPI services, tune PostgreSQL queries, and work with a small team that reviews each other's code carefully.\n\nWe like: Python, SQL, clear writing."),
    ("Software Engineering Intern", "Google", "Bengaluru", "internship", "onsite", "₹80,000 / month",
     "A 12-week internship on a real product team. Open to final- and pre-final-year students with strong data structures and one project they can walk us through."),
    ("Frontend Engineer", "Zomato", "Gurugram", "full-time", "hybrid", "₹15-25 LPA",
     "Build the ordering experience used by millions every day. React and TypeScript, obsessive about performance and accessibility."),
    ("Data Analyst", "Deloitte", "Mumbai", "full-time", "onsite", "₹7-11 LPA",
     "Work with finance clients to turn raw data into dashboards and decisions. SQL, Power BI, and curiosity required."),
    ("Product Management Intern", "Microsoft", "Hyderabad", "internship", "hybrid", "₹70,000 / month",
     "Spend a summer on a product team defining a small feature end to end. Great for students who like both design and engineering."),
    ("Process Engineer", "Reliance Industries", "Navi Mumbai", "full-time", "onsite", "₹8-12 LPA",
     "Improve throughput and safety on a petrochemical line. Chemical or Mechanical Engineering background preferred."),
    ("Embedded Software Engineer", "Qualcomm", "Hyderabad", "full-time", "onsite", "₹20-35 LPA",
     "Firmware for next-generation modems. C, RTOS experience and strong debugging instincts."),
    ("DevOps Engineer", "Thoughtworks", "Pune", "contract", "remote", "₹1.2 lakh / month",
     "Six-month contract to set up CI/CD and infrastructure as code for a retail client. Terraform and Kubernetes."),
    ("Machine Learning Engineer", "Adobe", "Noida", "full-time", "hybrid", "₹25-40 LPA",
     "Ship computer-vision features inside creative tools. Strong Python, PyTorch, and experience taking a model to production."),
    ("Part-time Content Writer, Tech", "Postman", "Remote", "part-time", "remote", "₹40,000 / month",
     "Write clear tutorials and API guides for developers. Ideal for a student or recent graduate who enjoys explaining things."),
]

EVENTS = [
    ("Annual Alumni Meet 2026", "reunion", "College Auditorium", "", 28, 6, 400,
     "Our biggest reunion of the year. Meet your batch, hear from the principal, and join the evening dinner on the lawns."),
    ("Break Into Backend: FastAPI + PostgreSQL", "webinar", "", "https://meet.example.com/backend-night", 6, 2, 150,
     "Two alumni engineers walk through designing a production API from scratch and answer your questions live."),
    ("Resume Clinic with Hiring Managers", "career", "Seminar Hall 2", "", 12, 3, 40,
     "Bring a printed resume. Alumni hiring managers will review it one-on-one in 15-minute slots."),
    ("Alumni Football League", "meetup", "College Ground", "", 19, 4, None,
     "Friendly 7-a-side matches between batches. Teams are formed on the day, so just show up."),
    ("Startup Stories: From Campus to Cap Table", "webinar", "", "https://meet.example.com/startup-stories", 33, 2, 300,
     "Three alumni founders on what they got wrong, what worked, and how they raised their first round."),
    ("Mentorship Mixer", "meetup", "Alumni Lounge", "", 41, 3, 60,
     "Speed-mentoring for final-year students. Eight mentors, ten-minute rounds, no slides."),
    ("Cloud Workshop: Deploy Your First App", "workshop", "Computer Lab 3", "", -9, 4, 50,
     "Hands-on session from the previous term. Slides and recording are shared with attendees."),
    ("Batch of 2016 Ten-Year Reunion", "reunion", "Juhu Beach Hotel", "", -21, 5, 80,
     "A decade on. Photos from the evening are in the shared album."),
]


def wipe(db):
    for model in (EventRegistration, Event, Job, AlumniProfile, User):
        db.execute(delete(model))
    db.commit()


def main(reset: bool = False) -> None:
    rnd = random.Random(7)
    with SessionLocal() as db:
        if reset:
            wipe(db)
        elif db.scalar(select(User.id).limit(1)):
            print("Database already has data - nothing to do. Use --reset to start over.")
            return

        pw = hash_password(PASSWORD)  # hash once; every demo user shares the same password

        admin = User(email="admin@alumni.demo", hashed_password=pw, full_name="Portal Admin", role="admin")
        admin.profile = AlumniProfile(headline="Alumni Cell coordinator", company="College Alumni Cell",
                                      location="Mumbai", is_public=False)
        student = User(email="student@alumni.demo", hashed_password=pw, full_name="Sam Student", role="student")
        student.profile = AlumniProfile(headline="Looking for a backend internship", graduation_year=2027,
                                        branch=CE, location="Mumbai", skills_text="Python, SQL, React",
                                        bio="Third-year Computer Engineering student building full-stack projects.")
        users = [admin, student]

        alumni_users: list[User] = []
        for name, year, branch, company, title, loc, skills, headline, mentor in ALUMNI:
            slug = name.lower().replace(" ", ".")
            u = User(email=f"{slug}@alumni.demo", hashed_password=pw, full_name=name, role="alumni")
            u.profile = AlumniProfile(
                headline=headline, graduation_year=year, branch=branch, company=company, job_title=title,
                location=loc, skills_text=skills, open_to_mentor=mentor,
                bio=f"Class of {year}, {branch}. Currently {title} at {company} in {loc}. "
                    f"Happy to chat about {skills.split(',')[0].strip()} and life after college.",
                linkedin_url=f"https://www.linkedin.com/in/{slug.replace('.', '-')}",
                github_url=f"https://github.com/{slug.replace('.', '')}" if "Engineer" in title or "Developer" in title else "",
            )
            alumni_users.append(u)
            users.append(u)
        db.add_all(users)
        db.flush()

        by_company = {u.profile.company: u for u in alumni_users}
        for title, company, loc, jtype, mode, salary, desc in JOBS:
            poster = by_company.get(company) or rnd.choice(alumni_users)
            db.add(Job(posted_by_id=poster.id, title=title, company=company, location=loc, job_type=jtype,
                       work_mode=mode, salary_range=salary, description=desc,
                       apply_url=f"https://careers.example.com/{company.lower().replace(' ', '-')}",
                       created_at=utcnow() - timedelta(days=rnd.randint(0, 25), hours=rnd.randint(0, 20))))

        now = utcnow()
        events = []
        for title, etype, venue, link, days, hours, cap, desc in EVENTS:
            start = (now + timedelta(days=days)).replace(hour=17, minute=30, second=0, microsecond=0)
            ev = Event(created_by_id=rnd.choice(alumni_users).id, title=title, event_type=etype, venue=venue,
                       online_link=link, start_time=start, end_time=start + timedelta(hours=hours),
                       capacity=cap, description=desc)
            db.add(ev)
            events.append(ev)
        db.flush()

        for ev in events:
            limit = min(ev.capacity or 99, 20)
            for u in rnd.sample([student] + alumni_users, k=rnd.randint(3, min(limit, 14))):
                db.add(EventRegistration(event_id=ev.id, user_id=u.id))
        db.commit()

    print(f"Seeded {len(ALUMNI)} alumni, 1 student, 1 admin, {len(JOBS)} jobs, {len(EVENTS)} events.")
    print("Log in with any of these (password: Password@123):")
    print("  student@alumni.demo   admin@alumni.demo   asha.nair@alumni.demo")


if __name__ == "__main__":
    main(reset="--reset" in sys.argv)
