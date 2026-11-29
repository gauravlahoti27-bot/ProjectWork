const params =
    new URLSearchParams(
        location.search
    );


const editId =
    params.get("edit");


let books =
    getBooks();


/* LIVE PREVIEW */

function updatePreview() {

    const title =
        $("title").value.trim() ||
        "Your book title";


    const author =
        $("author").value.trim() ||
        "Author name";


    const category =
        $("category").value ||
        "Category";


    const price =
        Number(
            $("price").value
        ) || 0;


    const stock =
        Number(
            $("stock").value
        ) || 0;


    $("previewTitle").textContent =
        title;


    $("previewAuthor").textContent =
        author;


    $("previewCategory").textContent =
        category;


    $("previewPrice").textContent =
        money(price);


    $("previewStock").textContent =

        `${stock}
        ${stock === 1
            ? "copy"
            : "copies"
        }`;


    $("previewCover").textContent =
        initials(title);


    $("charCount").textContent =

        `${$("description").value.length}
        / 500`;

}


/* LOAD EDIT BOOK */

function loadEditBook() {

    if (!editId)
        return;


    const book =
        books.find(
            item =>
                item.id === editId
        );


    if (!book)
        return;


    $("pageHeading").textContent =
        "Edit Book";


    $("pageSubheading").textContent =
        "Update an existing inventory record";


    $("saveBtn").textContent =
        "Save Changes";


    $("title").value =
        book.title;


    $("author").value =
        book.author;


    $("isbn").value =
        book.isbn;


    $("price").value =
        book.price;


    $("category").value =
        book.category;


    $("stock").value =
        book.stock;


    $("description").value =
        book.description || "";


    updatePreview();

}


/* PREVIEW EVENTS */

[
    "title",
    "author",
    "price",
    "category",
    "stock",
    "description"
]

.forEach(
    id => {

        $(id)
            .addEventListener(
                "input",
                updatePreview
            );

    }
);


$("category")
    .addEventListener(
        "change",
        updatePreview
    );


/* FORM SUBMIT */

$("bookForm")
    .addEventListener(
        "submit",
        event => {

            event.preventDefault();


            const book = {

                title:
                    $("title")
                        .value
                        .trim(),

                author:
                    $("author")
                        .value
                        .trim(),

                isbn:
                    $("isbn")
                        .value
                        .trim(),

                price:
                    Number(
                        $("price")
                            .value
                    ),

                category:
                    $("category")
                        .value,

                stock:
                    Number(
                        $("stock")
                            .value
                    ),

                description:
                    $("description")
                        .value
                        .trim()

            };


            /* VALIDATION */

            if (
                !book.title ||
                !book.author ||
                !book.isbn ||
                !book.category
            ) {

                toast(
                    "Please complete all required fields."
                );

                return;

            }


            /* DUPLICATE ISBN */

            const duplicate =
                books.find(
                    item =>

                        item.isbn
                            .toLowerCase() ===
                        book.isbn
                            .toLowerCase() &&

                        item.id !== editId
                );


            if (duplicate) {

                toast(
                    "That ISBN already exists."
                );

                return;

            }


            /* EDIT */

            if (editId) {

                const index =
                    books.findIndex(
                        item =>
                            item.id ===
                            editId
                    );


                books[index] = {

                    ...books[index],

                    ...book

                };


                toast(
                    "Book updated successfully."
                );

            }


            /* ADD */

            else {

                books.push({

                    ...book,

                    id:
                        crypto.randomUUID
                        ? crypto.randomUUID()
                        : String(
                            Date.now()
                        ),

                    createdAt:
                        new Date()
                            .toISOString(),

                    favorite:
                        false

                });


                toast(
                    "Book added successfully."
                );

            }


            setBooks(
                books
            );


            setTimeout(
                () => {

                    location.href =
                        "catalog.html";

                },
                600
            );

        }
    );


loadEditBook();

updatePreview();