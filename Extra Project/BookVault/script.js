// ==========================================
// BOOK INVENTORY SYSTEM
// ==========================================


// Initial books
let books = [
    {
        title: "The Great Gatsby",
        author: "F. Scott Fitzgerald",
        isbn: "978-0-7432-7356-5",
        price: 12.99
    },

    {
        title: "To Kill a Mockingbird",
        author: "Harper Lee",
        isbn: "978-0-06-112008-4",
        price: 14.99
    },

    {
        title: "1984",
        author: "George Orwell",
        isbn: "978-0-452-28423-4",
        price: 13.99
    }
];


// Current price filter
let currentFilter = "all";


// ==========================================
// ELEMENTS
// ==========================================

const bookContainer = document.getElementById("bookContainer");

const searchInput = document.getElementById("searchInput");

const bookCount = document.getElementById("bookCount");

const bookForm = document.getElementById("bookForm");

const catalogTab = document.getElementById("catalogTab");

const addTab = document.getElementById("addTab");

const catalogSection = document.getElementById("catalogSection");

const addSection = document.getElementById("addSection");


// ==========================================
// DISPLAY BOOKS
// ==========================================

function displayBooks() {

    // Clear existing books
    bookContainer.innerHTML = "";


    // Get search text
    const searchText = searchInput.value.toLowerCase();


    // Filter books
    const filteredBooks = books.filter(book => {

        // Search filter
        const matchesSearch =
            book.title.toLowerCase().includes(searchText) ||
            book.author.toLowerCase().includes(searchText) ||
            book.isbn.toLowerCase().includes(searchText);


        // Price filter
        let matchesPrice = true;


        if (currentFilter === "under10") {

            matchesPrice = book.price < 10;

        }

        else if (currentFilter === "10to20") {

            matchesPrice =
                book.price >= 10 &&
                book.price <= 20;

        }

        else if (currentFilter === "over20") {

            matchesPrice = book.price > 20;

        }


        return matchesSearch && matchesPrice;

    });


    // Update count
    bookCount.textContent =
        `Showing ${filteredBooks.length} of ${books.length} books`;


    // If no books
    if (filteredBooks.length === 0) {

        bookContainer.innerHTML = `
            <div class="no-books">
                No books found.
            </div>
        `;

        return;
    }


    // Create cards
    filteredBooks.forEach((book, index) => {

        const card = document.createElement("div");

        card.className = "book-card";


        card.innerHTML = `

            <button
                class="delete-btn"
                onclick="deleteBook(${books.indexOf(book)})"
                title="Delete book"
            >
                ♧
            </button>


            <div class="book-title">
                ${book.title}
            </div>


            <div class="book-author">
                ${book.author}
            </div>


            <div class="book-isbn-label">
                ISBN
            </div>


            <div class="book-isbn">
                ${book.isbn}
            </div>


            <div class="book-price">
                $${book.price.toFixed(2)}
            </div>

        `;


        bookContainer.appendChild(card);

    });

}


// ==========================================
// DELETE BOOK
// ==========================================

function deleteBook(index) {

    const bookName = books[index].title;


    const confirmation = confirm(
        `Are you sure you want to delete "${bookName}"?`
    );


    if (confirmation) {

        books.splice(index, 1);

        displayBooks();

    }

}


// ==========================================
// SEARCH
// ==========================================

searchInput.addEventListener("input", function () {

    displayBooks();

});


// ==========================================
// PRICE FILTER
// ==========================================

const filterButtons =
    document.querySelectorAll(".filter");


filterButtons.forEach(button => {

    button.addEventListener("click", function () {

        // Remove active class
        filterButtons.forEach(btn => {
            btn.classList.remove("active");
        });


        // Add active class
        this.classList.add("active");


        // Get selected filter
        currentFilter =
            this.getAttribute("data-filter");


        // Display books
        displayBooks();

    });

});


// ==========================================
// ADD NEW BOOK
// ==========================================

bookForm.addEventListener("submit", function (event) {

    event.preventDefault();


    // Get values
    const title =
        document.getElementById("title").value.trim();

    const author =
        document.getElementById("author").value.trim();

    const isbn =
        document.getElementById("isbn").value.trim();

    const price =
        parseFloat(document.getElementById("price").value);


    // Create book object
    const newBook = {

        title: title,

        author: author,

        isbn: isbn,

        price: price

    };


    // Add book
    books.push(newBook);


    // Clear form
    bookForm.reset();


    // Go back to catalogue
    showCatalog();


    // Refresh catalogue
    displayBooks();


    alert("Book added successfully!");

});


// ==========================================
// SHOW CATALOG
// ==========================================

function showCatalog() {

    catalogSection.classList.remove("hidden");

    addSection.classList.add("hidden");


    catalogTab.classList.add("active");

    addTab.classList.remove("active");

}


// ==========================================
// SHOW ADD BOOK
// ==========================================

function showAddBook() {

    catalogSection.classList.add("hidden");

    addSection.classList.remove("hidden");


    catalogTab.classList.remove("active");

    addTab.classList.add("active");

}


// ==========================================
// TAB EVENTS
// ==========================================

catalogTab.addEventListener("click", function () {

    showCatalog();

});


addTab.addEventListener("click", function () {

    showAddBook();

});


// ==========================================
// INITIAL DISPLAY
// ==========================================

displayBooks();