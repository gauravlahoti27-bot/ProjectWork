const STORAGE_KEY = "bookvault_library_v2";


const SEED_BOOKS = [

    {
        id: "1",

        title: "The Great Gatsby",

        author: "F. Scott Fitzgerald",

        isbn: "978-0-7432-7356-5",

        price: 12.99,

        category: "Fiction",

        stock: 8,

        description:
            "A classic novel exploring wealth, ambition and the American Dream.",

        createdAt: "2026-08-18T10:00:00Z",

        favorite: true
    },


    {
        id: "2",

        title: "To Kill a Mockingbird",

        author: "Harper Lee",

        isbn: "978-0-06-112008-4",

        price: 14.99,

        category: "Fiction",

        stock: 4,

        description:
            "A coming-of-age story centered on empathy, justice and courage.",

        createdAt: "2026-08-21T10:00:00Z",

        favorite: false
    },


    {
        id: "3",

        title: "1984",

        author: "George Orwell",

        isbn: "978-0-452-28423-4",

        price: 13.99,

        category: "Science",

        stock: 2,

        description:
            "A dystopian novel about surveillance, propaganda and individual freedom.",

        createdAt: "2026-08-23T10:00:00Z",

        favorite: true
    },


    {
        id: "4",

        title: "Atomic Habits",

        author: "James Clear",

        isbn: "978-0-7352-1129-2",

        price: 18.99,

        category: "Self-Help",

        stock: 12,

        description:
            "A practical guide to building better habits through small, consistent changes.",

        createdAt: "2026-08-26T10:00:00Z",

        favorite: false
    },


    {
        id: "5",

        title: "The Pragmatic Programmer",

        author: "Andrew Hunt",

        isbn: "978-0-13-595705-9",

        price: 24.50,

        category: "Technology",

        stock: 1,

        description:
            "Practical principles for becoming a better software developer.",

        createdAt: "2026-08-29T10:00:00Z",

        favorite: false
    },


    {
        id: "6",

        title: "The Hobbit",

        author: "J. R. R. Tolkien",

        isbn: "978-0-261-10221-7",

        price: 10.50,

        category: "Fiction",

        stock: 6,

        description:
            "An adventurous fantasy journey through Middle-earth.",

        createdAt: "2026-08-30T10:00:00Z",

        favorite: false
    }

];


function getBooks() {

    try {

        const books =
            JSON.parse(
                localStorage.getItem(STORAGE_KEY)
            );

        return Array.isArray(books)
            ? books
            : SEED_BOOKS;

    }

    catch {

        return SEED_BOOKS;

    }

}


function setBooks(books) {

    localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(books)
    );

}


if (
    !localStorage.getItem(STORAGE_KEY)
) {

    setBooks(SEED_BOOKS);

}   