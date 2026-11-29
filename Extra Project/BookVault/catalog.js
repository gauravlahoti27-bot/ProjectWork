let filters = {

    price: "all",

    category: "all",

    stock: "all",

    sort: "newest",

    search: ""

};


let layout = "grid";

let selected = null;


/* URL FILTER */

const params =
    new URLSearchParams(
        location.search
    );


if (
    params.get("stock") === "low"
) {

    filters.stock = "low";

}


/* CATEGORIES */

function categories() {

    return [
        ...new Set(
            getBooks()
                .map(
                    book =>
                        book.category
                )
        )
    ].sort();

}


function fillCategories() {

    const select =
        $("category");


    select.innerHTML =
        '<option value="all">All categories</option>' +

        categories()
            .map(
                category =>
                    `<option>
                        ${esc(category)}
                    </option>`
            )
            .join("");


    select.value =
        filters.category;

}


/* FILTER BOOKS */

function filteredBooks() {

    let books =
        [...getBooks()];


    const query =
        filters.search
            .toLowerCase()
            .trim();


    /* SEARCH */

    if (query) {

        books =
            books.filter(
                book =>

                    [

                        book.title,

                        book.author,

                        book.isbn,

                        book.category

                    ]

                    .some(
                        value =>
                            String(value)
                                .toLowerCase()
                                .includes(query)
                    )

            );

    }


    /* PRICE */

    if (
        filters.price ===
        "under10"
    ) {

        books =
            books.filter(
                book =>
                    book.price < 10
            );

    }


    if (
        filters.price ===
        "10to20"
    ) {

        books =
            books.filter(
                book =>
                    book.price >= 10 &&
                    book.price <= 20
            );

    }


    if (
        filters.price ===
        "over20"
    ) {

        books =
            books.filter(
                book =>
                    book.price > 20
            );

    }


    /* CATEGORY */

    if (
        filters.category !==
        "all"
    ) {

        books =
            books.filter(
                book =>
                    book.category ===
                    filters.category
            );

    }


    /* STOCK */

    if (
        filters.stock ===
        "in"
    ) {

        books =
            books.filter(
                book =>
                    book.stock > 3
            );

    }


    if (
        filters.stock ===
        "low"
    ) {

        books =
            books.filter(
                book =>
                    book.stock > 0 &&
                    book.stock <= 3
            );

    }


    if (
        filters.stock ===
        "out"
    ) {

        books =
            books.filter(
                book =>
                    book.stock === 0
            );

    }


    /* SORT */

    const sorting = {

        newest:
            (a, b) =>
                new Date(b.createdAt) -
                new Date(a.createdAt),

        oldest:
            (a, b) =>
                new Date(a.createdAt) -
                new Date(b.createdAt),

        titleAsc:
            (a, b) =>
                a.title.localeCompare(
                    b.title
                ),

        titleDesc:
            (a, b) =>
                b.title.localeCompare(
                    a.title
                ),

        priceLow:
            (a, b) =>
                a.price - b.price,

        priceHigh:
            (a, b) =>
                b.price - a.price

    };


    return books.sort(
        sorting[filters.sort]
    );

}


/* STOCK TEXT */

function stockText(stock) {

    if (stock === 0)
        return "Out of stock";


    if (stock <= 3)
        return "Low · " + stock;


    return stock + " in stock";

}


/* BOOK CARD */

function createCard(book) {

    return `

    <article class="book-card">


        <div class="card-top">


            <div class="cover">

                ${esc(
                    initials(book.title)
                )}

            </div>


            <button

                class="
                    fav
                    ${book.favorite
                        ? "active"
                        : ""
                    }
                "

                data-act="fav"

                data-id="${book.id}"

            >

                ${
                    book.favorite
                        ? "♥"
                        : "♡"
                }

            </button>

        </div>


        <h3>

            ${esc(book.title)}

        </h3>


        <p class="author">

            ${esc(book.author)}

        </p>


        <div class="divider"></div>


        <div class="line">

            <span>
                ISBN
            </span>

            <b>
                ${esc(book.isbn)}
            </b>

        </div>


        <div class="line">

            <span>
                Category
            </span>

            <b>
                ${esc(book.category)}
            </b>

        </div>


        <div class="price-row">

            <b class="price">

                ${money(book.price)}

            </b>


            <span
                class="
                    stock

                    ${
                        book.stock === 0
                            ? "out"
                            : book.stock <= 3
                                ? "low"
                                : ""
                    }
                "
            >

                ${stockText(book.stock)}

            </span>

        </div>


        <div class="card-actions">


            <button
                data-act="details"
                data-id="${book.id}"
            >
                Details
            </button>


            <button
                data-act="edit"
                data-id="${book.id}"
            >
                Edit
            </button>


            <button
                data-act="delete"
                data-id="${book.id}"
            >
                Delete
            </button>


        </div>


    </article>

    `;

}


/* RENDER */

function render() {

    const books =
        filteredBooks();


    $("bookGrid").className =
        "book-grid " + layout;


    $("bookGrid").innerHTML =

        books.length

            ?

            books
                .map(createCard)
                .join("")

            :

            `

            <div class="empty">

                <b>
                    No matching books
                </b>

                Try a different search
                or filter.

            </div>

            `;


    $("resultText").textContent =

        `${books.length}
        result${books.length === 1 ? "" : "s"}`;


    $("meta").textContent =

        `Showing
        ${books.length}
        of
        ${getBooks().length}
        books`;


    $("clearSearch").style.display =

        filters.search
            ? "block"
            : "none";

}


/* MODAL */

function openModal(id) {

    const book =
        getBooks()
            .find(
                item =>
                    item.id === id
            );


    if (!book)
        return;


    selected = id;


    $("mCover").textContent =
        initials(book.title);


    $("mCategory").textContent =
        book.category;


    $("mTitle").textContent =
        book.title;


    $("mAuthor").textContent =
        book.author;


    $("mDescription").textContent =

        book.description ||
        "No description provided.";


    $("mISBN").textContent =
        book.isbn;


    $("mPrice").textContent =
        money(book.price);


    $("mStock").textContent =
        stockText(book.stock);


    $("mDate").textContent =
        dateText(book.createdAt);


    $("editLink").href =
        `add-book.html?edit=${book.id}`;


    $("modal")
        .classList.add("show");

}


/* DELETE */

function removeBook(id) {

    if (
        !confirm(
            "Delete this book?"
        )
    )
        return;


    const books =
        getBooks()
            .filter(
                book =>
                    book.id !== id
            );


    setBooks(books);


    render();


    toast(
        "Book deleted."
    );


    if (selected === id) {

        $("modal")
            .classList.remove(
                "show"
            );

    }

}


/* INITIALIZE */

fillCategories();

$("stock").value =
    filters.stock;

render();


/* SEARCH */

$("search")
    .addEventListener(
        "input",
        event => {

            filters.search =
                event.target.value;

            render();

        }
    );


$("clearSearch")
    .addEventListener(
        "click",
        () => {

            $("search").value = "";

            filters.search = "";

            render();

        }
    );


/* PRICE CHIPS */

document
    .querySelectorAll(".chip")
    .forEach(
        chip => {

            chip.addEventListener(
                "click",
                () => {

                    document
                        .querySelectorAll(
                            ".chip"
                        )
                        .forEach(
                            item =>
                                item.classList.remove(
                                    "active"
                                )
                        );


                    chip.classList.add(
                        "active"
                    );


                    filters.price =
                        chip.dataset.price;


                    render();

                }
            );

        }
    );


/* CATEGORY */

$("category")
    .addEventListener(
        "change",
        event => {

            filters.category =
                event.target.value;

            render();

        }
    );


/* STOCK */

$("stock")
    .addEventListener(
        "change",
        event => {

            filters.stock =
                event.target.value;

            render();

        }
    );


/* SORT */

$("sort")
    .addEventListener(
        "change",
        event => {

            filters.sort =
                event.target.value;

            render();

        }
    );


/* RESET */

$("reset")
    .addEventListener(
        "click",
        () => {

            filters = {

                price: "all",

                category: "all",

                stock: "all",

                sort: "newest",

                search: ""

            };


            $("search").value = "";

            $("stock").value =
                "all";

            $("sort").value =
                "newest";


            document
                .querySelectorAll(
                    ".chip"
                )
                .forEach(
                    chip =>

                        chip.classList.toggle(
                            "active",
                            chip.dataset.price ===
                            "all"
                        )
                );


            fillCategories();

            render();

        }
    );


/* GRID / LIST */

document
    .querySelectorAll(".view-btn")
    .forEach(
        button => {

            button.addEventListener(
                "click",
                () => {

                    document
                        .querySelectorAll(
                            ".view-btn"
                        )
                        .forEach(
                            item =>
                                item.classList.remove(
                                    "active"
                                )
                        );


                    button.classList.add(
                        "active"
                    );


                    layout =
                        button.dataset.layout;


                    render();

                }
            );

        }
    );


/* CARD ACTIONS */

$("bookGrid")
    .addEventListener(
        "click",
        event => {

            const element =
                event.target.closest(
                    "[data-act]"
                );


            if (!element)
                return;


            const id =
                element.dataset.id;


            const action =
                element.dataset.act;


            if (
                action ===
                "details"
            ) {

                openModal(id);

            }


            if (
                action ===
                "edit"
            ) {

                location.href =
                    `add-book.html?edit=${id}`;

            }


            if (
                action ===
                "delete"
            ) {

                removeBook(id);

            }


            if (
                action ===
                "fav"
            ) {

                const books =
                    getBooks();


                const book =
                    books.find(
                        item =>
                            item.id === id
                    );


                book.favorite =
                    !book.favorite;


                setBooks(
                    books
                );


                render();


                toast(
                    book.favorite
                        ? "Added to favorites"
                        : "Removed from favorites"
                );

            }

        }
    );


/* MODAL CLOSE */

$("closeModal")
    .addEventListener(
        "click",
        () =>
            $("modal")
                .classList.remove(
                    "show"
                )
    );


$("modal")
    .addEventListener(
        "click",
        event => {

            if (
                event.target ===
                $("modal")
            ) {

                $("modal")
                    .classList.remove(
                        "show"
                    );

            }

        }
    );


$("deleteBtn")
    .addEventListener(
        "click",
        () =>
            removeBook(selected)
    );


/* KEYBOARD */

document.addEventListener(
    "keydown",
    event => {

        if (
            (event.ctrlKey ||
             event.metaKey) &&
            event.key.toLowerCase() ===
            "k"
        ) {

            event.preventDefault();

            $("search").focus();

        }


        if (
            event.key ===
            "Escape"
        ) {

            $("modal")
                .classList.remove(
                    "show"
                );

        }

    }
);