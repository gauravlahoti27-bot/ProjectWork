const $ = id =>
    document.getElementById(id);


/* ESCAPE HTML */

function esc(value) {

    return String(value ?? "")
        .replace(
            /[&<>"']/g,
            char => ({

                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
                "'": "&#039;"

            }[char])
        );

}


/* MONEY */

function money(value) {

    return "$" +
        Number(value).toFixed(2);

}


/* INITIALS */

function initials(title) {

    return title
        .split(/\s+/)
        .slice(0, 2)
        .map(word => word[0])
        .join("")
        .toUpperCase();

}


/* DATE */

function dateText(date) {

    return new Date(date)
        .toLocaleDateString(
            undefined,
            {
                day: "2-digit",
                month: "short",
                year: "numeric"
            }
        );

}


/* TOAST */

function toast(message) {

    const element =
        $("toast");

    if (!element)
        return;


    element.textContent =
        message;


    element.classList.add(
        "show"
    );


    clearTimeout(
        window.toastTimer
    );


    window.toastTimer =
        setTimeout(
            () => {

                element.classList.remove(
                    "show"
                );

            },
            2300
        );

}


/* DARK MODE */

function refreshThemeButton() {

    const dark =
        document.body.classList.contains(
            "dark"
        );


    const button =
        $("themeBtn");


    if (!button)
        return;


    button.innerHTML =
        dark
            ? "☀ <span>Light mode</span>"
            : "☾ <span>Dark mode</span>";

}


function setTheme() {

    const dark =
        !document.body.classList.contains(
            "dark"
        );


    document.body.classList.toggle(
        "dark",
        dark
    );


    localStorage.setItem(
        "bookvault_theme",
        dark
            ? "dark"
            : "light"
    );


    refreshThemeButton();

}


if (
    localStorage.getItem(
        "bookvault_theme"
    ) === "dark"
) {

    document.body.classList.add(
        "dark"
    );

}


refreshThemeButton();


$("themeBtn")?.addEventListener(
    "click",
    setTheme
);


/* MOBILE MENU */

$("menuBtn")?.addEventListener(
    "click",
    () => {

        $("sidebar")
            .classList.toggle(
                "open"
            );

    }
);


/* EXPORT */

$("exportBtn")?.addEventListener(
    "click",
    () => {

        const books =
            getBooks();


        const blob =
            new Blob(
                [
                    JSON.stringify(
                        books,
                        null,
                        2
                    )
                ],
                {
                    type:
                        "application/json"
                }
            );


        const link =
            document.createElement(
                "a"
            );


        link.href =
            URL.createObjectURL(
                blob
            );


        link.download =
            "bookvault-library.json";


        link.click();


        URL.revokeObjectURL(
            link.href
        );


        toast(
            "Library exported as JSON."
        );

    }
);


/* IMPORT */

$("importBtn")?.addEventListener(
    "click",
    () =>
        $("importFile").click()
);


$("importFile")?.addEventListener(
    "change",
    event => {

        const file =
            event.target.files[0];


        if (!file)
            return;


        const reader =
            new FileReader();


        reader.onload =
            () => {

                try {

                    const imported =
                        JSON.parse(
                            reader.result
                        );


                    if (
                        !Array.isArray(
                            imported
                        )
                    ) {

                        throw new Error();

                    }


                    setBooks(
                        imported
                    );


                    location.reload();

                }

                catch {

                    toast(
                        "Invalid JSON library file."
                    );

                }

            };


        reader.readAsText(file);

    }
);


/* PRINT */

$("printBtn")?.addEventListener(
    "click",
    () =>
        window.print()
);