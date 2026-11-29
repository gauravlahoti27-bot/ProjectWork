const menuToggle = document.getElementById("menuToggle");
const navMenu = document.getElementById("navMenu");

if (menuToggle && navMenu) {

    menuToggle.addEventListener("click", () => {
        navMenu.classList.toggle("active");
    });

}


// Close mobile menu after clicking a link

const navLinks = document.querySelectorAll(".nav-link");

navLinks.forEach(link => {

    link.addEventListener("click", () => {

        if (navMenu) {
            navMenu.classList.remove("active");
        }

    });

});


// =========================================
// ENHANCEMENTS
// =========================================

(function () {

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // Scroll progress bar + back-to-top button
    const progress = document.getElementById("scrollProgress");
    const backToTop = document.getElementById("backToTop");

    function onScroll() {
        const doc = document.documentElement;
        const max = doc.scrollHeight - doc.clientHeight;
        const ratio = max > 0 ? window.scrollY / max : 0;

        if (progress) {
            progress.style.transform = "scaleX(" + ratio + ")";
        }

        if (backToTop) {
            backToTop.classList.toggle("show", window.scrollY > 500);
        }
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();

    if (backToTop) {
        backToTop.addEventListener("click", () => {
            window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
        });
    }


    // Reveal-on-scroll
    const revealSelectors = [
        ".intro-card", ".project-preview", ".project-card", ".skill-category",
        ".timeline-item", ".journey-item", ".education-card", ".contact-link",
        ".resume-card", ".stat", ".stack-chips", ".cta-band", ".contact-form-wrapper"
    ].join(",");

    const revealEls = document.querySelectorAll(revealSelectors);

    if (!reduceMotion && "IntersectionObserver" in window) {

        const revealObserver = new IntersectionObserver((entries, observer) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    entry.target.classList.add("visible");
                    observer.unobserve(entry.target);
                }
            });
        }, { threshold: 0.12 });

        revealEls.forEach(el => {
            el.classList.add("reveal");
            revealObserver.observe(el);
        });

    }


    // Count-up for stats
    const counters = document.querySelectorAll("[data-count]");

    function runCounter(el) {
        const target = parseFloat(el.dataset.count);
        const decimals = parseInt(el.dataset.decimals || "0", 10);
        const duration = 1200;
        const start = performance.now();

        function tick(now) {
            const t = Math.min((now - start) / duration, 1);
            const eased = 1 - Math.pow(1 - t, 3);
            el.textContent = (target * eased).toFixed(decimals);
            if (t < 1) {
                requestAnimationFrame(tick);
            } else {
                el.textContent = target.toFixed(decimals);
            }
        }

        requestAnimationFrame(tick);
    }

    if (!reduceMotion && "IntersectionObserver" in window) {

        const counterObserver = new IntersectionObserver((entries, observer) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    runCounter(entry.target);
                    observer.unobserve(entry.target);
                }
            });
        }, { threshold: 0.6 });

        counters.forEach(el => counterObserver.observe(el));

    }


    // Contact form: opens the visitor's email app with the message pre-filled
    const form = document.getElementById("contactForm");
    const status = document.getElementById("formStatus");

    if (form) {

        form.addEventListener("submit", event => {
            event.preventDefault();

            const name = form.elements["name"].value.trim();
            const email = form.elements["email"].value.trim();
            const message = form.elements["message"].value.trim();

            const subject = "Portfolio message from " + name;
            const body = message + "\n\n" + name + "\n" + email;

            window.location.href =
                "mailto:gauravlahoti27@gmail.com" +
                "?subject=" + encodeURIComponent(subject) +
                "&body=" + encodeURIComponent(body);

            if (status) {
                status.textContent =
                    "Opening your email app. If nothing opens, email me at gauravlahoti27@gmail.com.";
            }

            form.reset();
        });

    }

})();

