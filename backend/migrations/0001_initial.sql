CREATE TABLE movies (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    genre TEXT NOT NULL,
    language TEXT NOT NULL,
    duration_minutes INTEGER NOT NULL,
    certificate TEXT NOT NULL,
    description TEXT NOT NULL,
    accent TEXT NOT NULL
);

CREATE TABLE cinemas (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    city TEXT NOT NULL,
    address TEXT NOT NULL
);

CREATE TABLE showtimes (
    id INTEGER PRIMARY KEY,
    movie_id INTEGER NOT NULL REFERENCES movies(id),
    cinema_id INTEGER NOT NULL REFERENCES cinemas(id),
    starts_at TEXT NOT NULL,
    screen TEXT NOT NULL,
    base_price REAL NOT NULL
);

CREATE INDEX showtimes_starts_at ON showtimes(starts_at);

CREATE TABLE seats (
    showtime_id INTEGER NOT NULL REFERENCES showtimes(id),
    label TEXT NOT NULL,
    category TEXT NOT NULL,
    extra_price REAL NOT NULL DEFAULT 0,
    booked INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (showtime_id, label)
);

CREATE TABLE bookings (
    id INTEGER PRIMARY KEY,
    booking_ref TEXT NOT NULL UNIQUE,
    showtime_id INTEGER NOT NULL REFERENCES showtimes(id),
    customer_name TEXT NOT NULL,
    email TEXT NOT NULL,
    total REAL NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE booking_seats (
    booking_id INTEGER NOT NULL REFERENCES bookings(id),
    seat_label TEXT NOT NULL,
    PRIMARY KEY (booking_id, seat_label)
);

INSERT INTO movies VALUES
    (1, 'The Last Lantern', 'Adventure', 'English', 128, 'UA 13+', 'A young cartographer follows a trail of mysterious lights across a changing island.', '#ef8354'),
    (2, 'Monsoon Memories', 'Romance', 'Hindi', 116, 'U', 'Two childhood friends reconnect in their hometown during the first monsoon of the year.', '#608b78'),
    (3, 'Orbit 9', 'Sci-Fi', 'English', 142, 'UA 13+', 'A small space crew races to solve a signal that could change humanity''s future.', '#6474bb'),
    (4, 'The Missing Tiffin', 'Comedy', 'Hindi', 104, 'U', 'A neighbourhood''s lunchbox mix-up turns into an unexpectedly joyful city-wide mystery.', '#d5a74a');

INSERT INTO cinemas VALUES
    (1, 'Starlight Cinemas', 'Bengaluru', '12 Residency Road'),
    (2, 'Metro Screenplex', 'Bengaluru', '88 Indiranagar Main Road'),
    (3, 'Riverside Picture House', 'Mumbai', '5 Bandra Reclamation'),
    (4, 'Central Movie Lounge', 'Mumbai', '41 Lower Parel'),
    (5, 'Lakeview Screens', 'Hyderabad', '20 Jubilee Hills Road');

WITH RECURSIVE
    days(day_offset) AS (
        SELECT 0
        UNION ALL
        SELECT day_offset + 1 FROM days WHERE day_offset < 3
    ),
    cinema_ids(cinema_id) AS (VALUES (1), (2), (3), (4), (5)),
    movie_ids(movie_id) AS (VALUES (1), (2), (3), (4))
INSERT INTO showtimes (id, movie_id, cinema_id, starts_at, screen, base_price)
SELECT
    days.day_offset * 20 + (cinema_ids.cinema_id - 1) * 4 + movie_ids.movie_id,
    movie_ids.movie_id,
    cinema_ids.cinema_id,
    date('now', printf('+%d days', days.day_offset)) || 'T' ||
        printf('%02d:%02d:00',
            12 + ((movie_ids.movie_id + days.day_offset + cinema_ids.cinema_id) % 8),
            CASE WHEN (movie_ids.movie_id + cinema_ids.cinema_id) % 2 = 1 THEN 30 ELSE 0 END
        ),
    'Screen ' || ((movie_ids.movie_id % 3) + 1),
    180 + (cinema_ids.cinema_id % 3) * 40 + (movie_ids.movie_id % 2) * 30
FROM days
CROSS JOIN cinema_ids
CROSS JOIN movie_ids;

WITH RECURSIVE
    seat_rows(row_index) AS (
        SELECT 0
        UNION ALL
        SELECT row_index + 1 FROM seat_rows WHERE row_index < 5
    ),
    seat_numbers(seat_number) AS (
        SELECT 1
        UNION ALL
        SELECT seat_number + 1 FROM seat_numbers WHERE seat_number < 8
    )
INSERT INTO seats (showtime_id, label, category, extra_price, booked)
SELECT
    showtimes.id,
    substr('ABCDEF', seat_rows.row_index + 1, 1) || seat_numbers.seat_number,
    CASE WHEN seat_rows.row_index >= 4 THEN 'Premium' ELSE 'Standard' END,
    CASE WHEN seat_rows.row_index >= 4 THEN 60 ELSE 0 END,
    0
FROM showtimes
CROSS JOIN seat_rows
CROSS JOIN seat_numbers;
