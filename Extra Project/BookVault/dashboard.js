function renderDashboard() {

    const books =
        getBooks();


    /* TOTALS */

    const totalValue =
        books.reduce(
            (sum, book) =>
                sum + Number(book.price),
            0
        );


    const totalStock =
        books.reduce(
            (sum, book) =>
                sum + Number(book.stock),
            0
        );


    const favorites =
        books.filter(
            book => book.favorite
        ).length;


    const attention =
        books.filter(
            book => book.stock <= 3
        ).length;


    $("totalBooks").textContent =
        books.length;


    $("totalStock").textContent =
        totalStock + " copies";


    $("inventoryValue").textContent =
        money(totalValue);


    $("favoriteBooks").textContent =
        favorites;


    $("attentionBooks").textContent =
        attention;



    /* RECENT BOOKS */

    const recent =
        [...books]
            .sort(
                (a, b) =>
                    new Date(b.createdAt) -
                    new Date(a.createdAt)
            )
            .slice(0, 5);


    $("recentList").innerHTML =

        recent.length

            ? recent.map(
                book => `

                <div class="recent">

                    <div class="mini-cover">

                        ${esc(
                            initials(book.title)
                        )}

                    </div>


                    <div class="recent-info">

                        <b>
                            ${esc(book.title)}
                        </b>

                        <span>
                            ${esc(book.author)}
                        </span>

                    </div>


                    <span class="recent-price">

                        ${money(book.price)}

                    </span>

                </div>

                `
            ).join("")

            :

            "<p>No books yet.</p>";



    /* CATEGORIES */

    const counts = {};


    books.forEach(
        book => {

            counts[book.category] =
                (counts[book.category] || 0) + 1;

        }
    );


    const categories =
        Object.entries(counts)
            .sort(
                (a, b) =>
                    b[1] - a[1]
            );


    $("categoryChart").innerHTML =

        categories
            .map(
                ([category, count]) => {

                    const percentage =
                        Math.round(
                            count /
                            books.length *
                            100
                        );


                    return `

                    <div class="category">

                        <div class="category-line">

                            <span>
                                ${esc(category)}
                            </span>

                            <span>
                                ${count}
                                ·
                                ${percentage}%
                            </span>

                        </div>


                        <div class="bar">

                            <i
                                style="width:${percentage}%"
                            ></i>

                        </div>

                    </div>

                    `;

                }
            )
            .join("");



    /* STOCK ALERTS */

    const alerts =
        books
            .filter(
                book =>
                    book.stock <= 3
            )
            .sort(
                (a, b) =>
                    a.stock - b.stock
            );


    $("stockAlerts").innerHTML =

        alerts.length

            ?

            alerts.map(
                book => `

                <div class="alert-row">

                    <i class="alert-dot"></i>


                    <div>

                        <b>
                            ${esc(book.title)}
                        </b>

                        <span>
                            ${esc(book.category)}
                        </span>

                    </div>


                    <strong>

                        ${
                            book.stock === 0
                                ? "OUT"
                                : book.stock + " left"
                        }

                    </strong>

                </div>

                `
            ).join("")

            :

            `

            <p
                style="
                    font-size:10px;
                    color:var(--muted)
                "
            >

                ✓ All books have healthy stock levels.

            </p>

            `;

}


renderDashboard();