import json
import os
import re
import sqlite3
import urllib.error
import urllib.request
import uuid
from datetime import date, datetime, time, timedelta
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field


BASE_DIR = Path(__file__).resolve().parent
DATABASE = BASE_DIR / "cinemate.db"

app = FastAPI(title="CineMate AI API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=2000)


class BookingRequest(BaseModel):
    showtime_id: int
    seats: list[str] = Field(min_length=1, max_length=10)
    customer_name: str = Field(min_length=1, max_length=100)
    email: str = Field(min_length=3, max_length=200)


def connect_db() -> sqlite3.Connection:
    db = sqlite3.connect(DATABASE, timeout=10)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    return db


def initialize_db() -> None:
    with connect_db() as db:
        db.executescript(
            """
            CREATE TABLE IF NOT EXISTS movies (
                id INTEGER PRIMARY KEY,
                title TEXT NOT NULL,
                genre TEXT NOT NULL,
                language TEXT NOT NULL,
                duration_minutes INTEGER NOT NULL,
                certificate TEXT NOT NULL,
                description TEXT NOT NULL,
                accent TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS cinemas (
                id INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                city TEXT NOT NULL,
                address TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS showtimes (
                id INTEGER PRIMARY KEY,
                movie_id INTEGER NOT NULL REFERENCES movies(id),
                cinema_id INTEGER NOT NULL REFERENCES cinemas(id),
                starts_at TEXT NOT NULL,
                screen TEXT NOT NULL,
                base_price REAL NOT NULL
            );
            CREATE TABLE IF NOT EXISTS seats (
                showtime_id INTEGER NOT NULL REFERENCES showtimes(id),
                label TEXT NOT NULL,
                category TEXT NOT NULL,
                extra_price REAL NOT NULL DEFAULT 0,
                booked INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (showtime_id, label)
            );
            CREATE TABLE IF NOT EXISTS bookings (
                id INTEGER PRIMARY KEY,
                booking_ref TEXT NOT NULL UNIQUE,
                showtime_id INTEGER NOT NULL REFERENCES showtimes(id),
                customer_name TEXT NOT NULL,
                email TEXT NOT NULL,
                total REAL NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS booking_seats (
                booking_id INTEGER NOT NULL REFERENCES bookings(id),
                seat_label TEXT NOT NULL,
                PRIMARY KEY (booking_id, seat_label)
            );
            """
        )
        if db.execute("SELECT COUNT(*) FROM movies").fetchone()[0]:
            return

        movies = [
            (1, "The Last Lantern", "Adventure", "English", 128, "UA 13+", "A young cartographer follows a trail of mysterious lights across a changing island.", "#ef8354"),
            (2, "Monsoon Memories", "Romance", "Hindi", 116, "U", "Two childhood friends reconnect in their hometown during the first monsoon of the year.", "#608b78"),
            (3, "Orbit 9", "Sci-Fi", "English", 142, "UA 13+", "A small space crew races to solve a signal that could change humanity's future.", "#6474bb"),
            (4, "The Missing Tiffin", "Comedy", "Hindi", 104, "U", "A neighbourhood's lunchbox mix-up turns into an unexpectedly joyful city-wide mystery.", "#d5a74a"),
        ]
        cinemas = [
            (1, "Starlight Cinemas", "Bengaluru", "12 Residency Road"),
            (2, "Metro Screenplex", "Bengaluru", "88 Indiranagar Main Road"),
            (3, "Riverside Picture House", "Mumbai", "5 Bandra Reclamation"),
            (4, "Central Movie Lounge", "Mumbai", "41 Lower Parel"),
            (5, "Lakeview Screens", "Hyderabad", "20 Jubilee Hills Road"),
        ]
        db.executemany("INSERT INTO movies VALUES (?, ?, ?, ?, ?, ?, ?, ?)", movies)
        db.executemany("INSERT INTO cinemas VALUES (?, ?, ?, ?)", cinemas)

        showtime_id = 1
        today = date.today()
        for day_offset in range(4):
            show_date = today + timedelta(days=day_offset)
            for cinema_id, city in [(1, "Bengaluru"), (2, "Bengaluru"), (3, "Mumbai"), (4, "Mumbai"), (5, "Hyderabad")]:
                for movie_id in range(1, 5):
                    start_hour = 12 + ((movie_id + day_offset + cinema_id) % 8)
                    start_minute = 30 if (movie_id + cinema_id) % 2 else 0
                    starts_at = datetime.combine(show_date, time(start_hour, start_minute))
                    base_price = 180 + (cinema_id % 3) * 40 + (movie_id % 2) * 30
                    db.execute(
                        "INSERT INTO showtimes VALUES (?, ?, ?, ?, ?, ?)",
                        (showtime_id, movie_id, cinema_id, starts_at.isoformat(), f"Screen {(movie_id % 3) + 1}", base_price),
                    )
                    for row in "ABCDEF":
                        for seat_number in range(1, 9):
                            category = "Premium" if row in "EF" else "Standard"
                            extra_price = 60 if category == "Premium" else 0
                            db.execute(
                                "INSERT INTO seats VALUES (?, ?, ?, ?, 0)",
                                (showtime_id, f"{row}{seat_number}", category, extra_price),
                            )
                    showtime_id += 1


@app.on_event("startup")
def startup() -> None:
    initialize_db()


def showtime_rows(
    city: str | None = None,
    show_date: str | None = None,
    max_price: float | None = None,
    genre: str | None = None,
    movie_title: str | None = None,
) -> list[dict[str, Any]]:
    conditions = ["date(s.starts_at) >= date(?)"]
    values: list[Any] = [show_date or date.today().isoformat()]
    if city:
        conditions.append("lower(c.city) = lower(?)")
        values.append(city)
    if max_price is not None:
        conditions.append("s.base_price <= ?")
        values.append(max_price)
    if genre:
        conditions.append("lower(m.genre) LIKE lower(?)")
        values.append(f"%{genre}%")
    if movie_title:
        conditions.append("lower(m.title) LIKE lower(?)")
        values.append(f"%{movie_title}%")

    sql = f"""
        SELECT s.id, s.starts_at, s.screen, s.base_price,
               m.id AS movie_id, m.title AS movie_title, m.genre, m.language,
               m.duration_minutes, m.certificate, m.description, m.accent,
               c.id AS cinema_id, c.name AS cinema_name, c.city, c.address,
               (SELECT COUNT(*) FROM seats st WHERE st.showtime_id = s.id AND st.booked = 0) AS available_seats
        FROM showtimes s
        JOIN movies m ON m.id = s.movie_id
        JOIN cinemas c ON c.id = s.cinema_id
        WHERE {" AND ".join(conditions)}
        ORDER BY s.starts_at, s.base_price
        LIMIT 100
    """
    with connect_db() as db:
        return [dict(row) for row in db.execute(sql, values).fetchall()]


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/catalog")
def catalog(
    city: str | None = None,
    show_date: str | None = Query(default=None, alias="date"),
    max_price: float | None = Query(default=None, ge=0),
) -> dict[str, Any]:
    with connect_db() as db:
        movies = [dict(row) for row in db.execute("SELECT * FROM movies ORDER BY title").fetchall()]
        cinemas_sql = "SELECT * FROM cinemas"
        values: list[Any] = []
        if city:
            cinemas_sql += " WHERE lower(city) = lower(?)"
            values.append(city)
        cinemas = [dict(row) for row in db.execute(cinemas_sql + " ORDER BY city, name", values).fetchall()]
    return {
        "movies": movies,
        "cinemas": cinemas,
        "showtimes": showtime_rows(city, show_date, max_price),
        "cities": ["Bengaluru", "Hyderabad", "Mumbai"],
    }


@app.get("/api/showtimes/{showtime_id}/seats")
def get_seats(showtime_id: int) -> dict[str, Any]:
    with connect_db() as db:
        show = db.execute(
            """SELECT s.id, s.starts_at, s.base_price, m.title AS movie_title,
                      c.name AS cinema_name, c.city
               FROM showtimes s JOIN movies m ON m.id = s.movie_id
               JOIN cinemas c ON c.id = s.cinema_id WHERE s.id = ?""",
            (showtime_id,),
        ).fetchone()
        if show is None:
            raise HTTPException(status_code=404, detail="Showtime not found")
        seats = [
            dict(row)
            for row in db.execute(
                "SELECT label, category, extra_price, booked FROM seats WHERE showtime_id = ? ORDER BY label",
                (showtime_id,),
            ).fetchall()
        ]
    return {"showtime": dict(show), "seats": seats}


KNOWLEDGE = [
    {
        "title": "Booking and seat selection",
        "text": "Choose a showtime and select up to 10 available seats. A seat is confirmed only after the booking confirmation step succeeds. Standard seats have no extra charge. Premium seats add the listed premium amount to the base ticket price.",
    },
    {
        "title": "Cancellation policy",
        "text": "This demo does not connect to real cinema ticketing systems. Demo bookings are mock reservations and do not collect payment. In a real service, cancellation and refund eligibility depend on the cinema and show; check the provider's terms before confirming.",
    },
    {
        "title": "Arrival and admission",
        "text": "Arrive before the show starts and keep your booking reference available. Age certificates shown on movie listings are informational; follow the cinema's admission rules and local regulations.",
    },
    {
        "title": "The Last Lantern",
        "text": "The Last Lantern is an English-language adventure, 128 minutes long, rated UA 13+. A young cartographer follows a trail of mysterious lights across a changing island.",
    },
    {
        "title": "Monsoon Memories",
        "text": "Monsoon Memories is a Hindi-language romance, 116 minutes long, rated U. Two childhood friends reconnect in their hometown during the first monsoon of the year.",
    },
    {
        "title": "Orbit 9",
        "text": "Orbit 9 is an English-language sci-fi movie, 142 minutes long, rated UA 13+. A small space crew races to solve a signal that could change humanity's future.",
    },
    {
        "title": "The Missing Tiffin",
        "text": "The Missing Tiffin is a Hindi-language comedy, 104 minutes long, rated U. A neighbourhood's lunchbox mix-up turns into an unexpectedly joyful city-wide mystery.",
    },
]


def retrieve_knowledge(query: str, limit: int = 3) -> list[dict[str, str]]:
    terms = set(re.findall(r"[a-z0-9]+", query.lower()))
    scored: list[tuple[int, dict[str, str]]] = []
    for doc in KNOWLEDGE:
        doc_terms = set(re.findall(r"[a-z0-9]+", f"{doc['title']} {doc['text']}".lower()))
        score = len(terms & doc_terms)
        if score:
            scored.append((score, doc))
    scored.sort(key=lambda pair: pair[0], reverse=True)
    return [doc for _, doc in scored[:limit]]


def parse_search_filters(message: str) -> dict[str, Any]:
    lowered = message.lower()
    city = next((name for name in ("Bengaluru", "Mumbai", "Hyderabad") if name.lower() in lowered), None)
    genre = next((name for name in ("comedy", "romance", "adventure", "sci-fi") if name in lowered), None)
    movie_title = next(
        (title for title in ("The Last Lantern", "Monsoon Memories", "Orbit 9", "The Missing Tiffin") if title.lower() in lowered),
        None,
    )
    budget_match = re.search(r"(?:under|below|less than|upto|up to)\s*(?:₹|rs\.?\s*)?(\d+)", lowered)
    max_price = float(budget_match.group(1)) if budget_match else None
    date_match = re.search(r"\b(20\d{2}-\d{2}-\d{2})\b", message)
    show_date = date_match.group(1) if date_match else date.today().isoformat()
    if "tomorrow" in lowered:
        show_date = (date.today() + timedelta(days=1)).isoformat()
    elif "day after tomorrow" in lowered:
        show_date = (date.today() + timedelta(days=2)).isoformat()
    return {
        "city": city,
        "date": show_date,
        "max_price": max_price,
        "genre": genre,
        "movie_title": movie_title,
    }


def answer_with_local_agent(message: str) -> dict[str, Any]:
    lowered = message.lower()
    search_intent = any(
        word in lowered
        for word in ("showtime", "screening", "book", "find", "show", "tickets", "playing", "watch", "movie", "movies", "film")
    )
    if search_intent:
        filters = parse_search_filters(message)
        results = showtime_rows(
            city=filters["city"],
            show_date=filters["date"],
            max_price=filters["max_price"],
            genre=filters["genre"],
            movie_title=filters["movie_title"],
        )
        if results:
            options = results[:5]
            lines = [
                f"{item['movie_title']} at {item['cinema_name']} ({item['city']}) — "
                f"{datetime.fromisoformat(item['starts_at']).strftime('%a %d %b, %I:%M %p')}, "
                f"from ₹{int(item['base_price'])}, {item['available_seats']} seats available."
                for item in options
            ]
            answer = "Here are matching options from the demo listings:\n\n" + "\n".join(f"- {line}" for line in lines)
            return {"answer": answer, "sources": [], "showtimes": options, "mode": "local-agent"}
        return {
            "answer": "I couldn't find a matching demo showtime. Try another date, city, movie, or budget.",
            "sources": [],
            "showtimes": [],
            "mode": "local-agent",
        }

    docs = retrieve_knowledge(message)
    if not docs:
        return {
            "answer": "I couldn't find that in the movie or booking information available in this demo. Try asking about a listed movie, seat selection, or the demo cancellation policy.",
            "sources": [],
            "showtimes": [],
            "mode": "local-rag",
        }
    answer = "\n\n".join(f"{doc['title']}: {doc['text']}" for doc in docs)
    return {
        "answer": answer,
        "sources": [doc["title"] for doc in docs],
        "showtimes": [],
        "mode": "local-rag",
    }


def execute_agent_tool(name: str, arguments: dict[str, Any]) -> dict[str, Any]:
    if name == "search_showtimes":
        results = showtime_rows(
            city=arguments.get("city"),
            show_date=arguments.get("date") or date.today().isoformat(),
            max_price=arguments.get("max_price"),
            genre=arguments.get("genre"),
            movie_title=arguments.get("movie_title"),
        )
        return {"showtimes": results[:10]}
    if name == "retrieve_movie_and_policy_info":
        docs = retrieve_knowledge(arguments.get("query", ""))
        return {"documents": docs}
    raise ValueError(f"Unknown assistant tool: {name}")


def call_llm_agent(message: str) -> dict[str, Any]:
    api_key = os.environ.get("OPENAI_API_KEY")
    if not api_key:
        return answer_with_local_agent(message)

    model = os.environ.get("OPENAI_MODEL", "gpt-4o-mini")
    tools = [
        {
            "type": "function",
            "function": {
                "name": "search_showtimes",
                "description": "Search the local movie showtime catalog using exact dates and optional filters.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "city": {"type": ["string", "null"]},
                        "date": {"type": "string", "description": "Date in YYYY-MM-DD format"},
                        "max_price": {"type": ["number", "null"]},
                        "genre": {"type": ["string", "null"]},
                        "movie_title": {"type": ["string", "null"]},
                    },
                    "required": ["date", "city", "max_price", "genre", "movie_title"],
                    "additionalProperties": False,
                },
            },
        },
        {
            "type": "function",
            "function": {
                "name": "retrieve_movie_and_policy_info",
                "description": "Retrieve grounded movie facts and booking-policy documents. Use for questions, not live availability.",
                "parameters": {
                    "type": "object",
                    "properties": {"query": {"type": "string"}},
                    "required": ["query"],
                    "additionalProperties": False,
                },
            },
        },
    ]
    messages: list[dict[str, Any]] = [
        {
            "role": "system",
            "content": (
                "You are CineMate, an assistant for a demo movie-ticket booking app. "
                "Use tools for live demo showtime availability and for movie/policy facts. "
                "Never invent listings, prices, seat availability, or policy details. "
                "The app only creates mock bookings; do not claim a real ticket or payment."
            ),
        },
        {"role": "user", "content": message},
    ]
    found_showtimes: list[dict[str, Any]] = []
    sources: list[str] = []

    for _ in range(4):
        body = json.dumps({"model": model, "messages": messages, "tools": tools, "tool_choice": "auto"}).encode("utf-8")
        request = urllib.request.Request(
            "https://api.openai.com/v1/chat/completions",
            data=body,
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=45) as response:
                payload = json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as error:
            detail = error.read().decode("utf-8", errors="replace")
            raise HTTPException(status_code=502, detail=f"LLM provider returned {error.code}: {detail[:500]}") from error
        except urllib.error.URLError as error:
            raise HTTPException(status_code=502, detail=f"Could not reach the LLM provider: {error.reason}") from error

        choice = payload["choices"][0]["message"]
        tool_calls = choice.get("tool_calls", [])
        if not tool_calls:
            return {
                "answer": choice.get("content") or "I couldn't generate a response. Please try again.",
                "sources": list(dict.fromkeys(sources)),
                "showtimes": found_showtimes,
                "mode": "llm-agent-rag",
            }

        messages.append(choice)
        for tool_call in tool_calls:
            function = tool_call["function"]
            arguments = json.loads(function.get("arguments") or "{}")
            result = execute_agent_tool(function["name"], arguments)
            if function["name"] == "search_showtimes":
                found_showtimes.extend(result["showtimes"])
            if function["name"] == "retrieve_movie_and_policy_info":
                sources.extend(doc["title"] for doc in result["documents"])
            messages.append(
                {
                    "role": "tool",
                    "tool_call_id": tool_call["id"],
                    "content": json.dumps(result),
                }
            )

    raise HTTPException(status_code=502, detail="The assistant exceeded its tool-call limit. Please try a simpler request.")


@app.post("/api/assistant/chat")
def assistant_chat(request: ChatRequest) -> dict[str, Any]:
    return call_llm_agent(request.message.strip())


@app.post("/api/bookings")
def create_booking(request: BookingRequest) -> dict[str, Any]:
    seats = list(dict.fromkeys(label.strip().upper() for label in request.seats))
    if len(seats) != len(request.seats):
        raise HTTPException(status_code=400, detail="Seat selection contains duplicates or blank labels")
    reference = "CM-" + uuid.uuid4().hex[:8].upper()
    now = datetime.now().isoformat(timespec="seconds")
    with connect_db() as db:
        show = db.execute("SELECT base_price FROM showtimes WHERE id = ?", (request.showtime_id,)).fetchone()
        if show is None:
            raise HTTPException(status_code=404, detail="Showtime not found")
        db.execute("BEGIN IMMEDIATE")
        placeholders = ",".join("?" for _ in seats)
        selected = db.execute(
            f"SELECT label, extra_price, booked FROM seats WHERE showtime_id = ? AND label IN ({placeholders})",
            [request.showtime_id, *seats],
        ).fetchall()
        if len(selected) != len(seats):
            raise HTTPException(status_code=400, detail="One or more selected seats do not exist")
        if any(row["booked"] for row in selected):
            raise HTTPException(status_code=409, detail="One or more selected seats have already been booked")
        total = sum(float(show["base_price"]) + float(row["extra_price"]) for row in selected)
        cursor = db.execute(
            "INSERT INTO bookings (booking_ref, showtime_id, customer_name, email, total, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            (reference, request.showtime_id, request.customer_name.strip(), request.email.strip(), total, now),
        )
        booking_id = cursor.lastrowid
        db.executemany(
            "UPDATE seats SET booked = 1 WHERE showtime_id = ? AND label = ? AND booked = 0",
            [(request.showtime_id, label) for label in seats],
        )
        if db.total_changes < len(seats) + 1:
            raise HTTPException(status_code=409, detail="One or more selected seats have already been booked")
        db.executemany(
            "INSERT INTO booking_seats (booking_id, seat_label) VALUES (?, ?)",
            [(booking_id, label) for label in seats],
        )
        booking = db.execute(
            """SELECT b.booking_ref, b.customer_name, b.email, b.total, b.created_at,
                      s.starts_at, s.screen, m.title AS movie_title,
                      c.name AS cinema_name, c.city
               FROM bookings b JOIN showtimes s ON s.id = b.showtime_id
               JOIN movies m ON m.id = s.movie_id
               JOIN cinemas c ON c.id = s.cinema_id
               WHERE b.id = ?""",
            (booking_id,),
        ).fetchone()
    return {"booking": {**dict(booking), "seats": seats, "mock": True}}
