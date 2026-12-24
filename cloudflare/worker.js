const knowledge = [
  {
    title: "Booking and seat selection",
    text: "Choose a showtime and select up to 10 available seats. A seat is confirmed only after the booking confirmation step succeeds. Standard seats have no extra charge. Premium seats add the listed premium amount to the base ticket price.",
  },
  {
    title: "Cancellation policy",
    text: "This demo does not connect to real cinema ticketing systems. Demo bookings are mock reservations and do not collect payment. In a real service, cancellation and refund eligibility depend on the cinema and show; check the provider's terms before confirming.",
  },
  {
    title: "Arrival and admission",
    text: "Arrive before the show starts and keep your booking reference available. Age certificates shown on movie listings are informational; follow the cinema's admission rules and local regulations.",
  },
  {
    title: "The Last Lantern",
    text: "The Last Lantern is an English-language adventure, 128 minutes long, rated UA 13+. A young cartographer follows a trail of mysterious lights across a changing island.",
  },
  {
    title: "Monsoon Memories",
    text: "Monsoon Memories is a Hindi-language romance, 116 minutes long, rated U. Two childhood friends reconnect in their hometown during the first monsoon of the year.",
  },
  {
    title: "Orbit 9",
    text: "Orbit 9 is an English-language sci-fi movie, 142 minutes long, rated UA 13+. A small space crew races to solve a signal that could change humanity's future.",
  },
  {
    title: "The Missing Tiffin",
    text: "The Missing Tiffin is a Hindi-language comedy, 104 minutes long, rated U. A neighbourhood's lunchbox mix-up turns into an unexpectedly joyful city-wide mystery.",
  },
];

const systemMessage = {
  role: "system",
  content:
    "You are CineMate, an assistant for a demo movie-ticket booking app. Use tools for live demo showtime availability and for movie/policy facts. Never invent listings, prices, seat availability, or policy details. The app only creates mock bookings; do not claim a real ticket or payment.",
};

const tools = [
  {
    type: "function",
    function: {
      name: "search_showtimes",
      description: "Search the local movie showtime catalog using exact dates and optional filters.",
      parameters: {
        type: "object",
        properties: {
          city: { type: ["string", "null"] },
          date: { type: "string", description: "Date in YYYY-MM-DD format" },
          max_price: { type: ["number", "null"] },
          genre: { type: ["string", "null"] },
          movie_title: { type: ["string", "null"] },
        },
        required: ["date", "city", "max_price", "genre", "movie_title"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "retrieve_movie_and_policy_info",
      description: "Retrieve grounded movie facts and booking-policy documents. Use for questions, not live availability.",
      parameters: {
        type: "object",
        properties: { query: { type: "string" } },
        required: ["query"],
        additionalProperties: false,
      },
    },
  },
];

function jsonResponse(data, status = 200) {
  return Response.json(data, { status });
}

function errorResponse(status, detail) {
  return jsonResponse({ detail }, status);
}

async function all(db, sql, ...values) {
  const result = await db.prepare(sql).bind(...values).all();
  return result.results;
}

async function first(db, sql, ...values) {
  return db.prepare(sql).bind(...values).first();
}

async function showtimeRows(db, filters = {}) {
  const conditions = ["date(s.starts_at) >= date(?)"];
  const values = [filters.date || new Date().toISOString().slice(0, 10)];
  if (filters.city) {
    conditions.push("lower(c.city) = lower(?)");
    values.push(filters.city);
  }
  if (filters.max_price !== null && filters.max_price !== undefined) {
    conditions.push("s.base_price <= ?");
    values.push(filters.max_price);
  }
  if (filters.genre) {
    conditions.push("lower(m.genre) LIKE lower(?)");
    values.push(`%${filters.genre}%`);
  }
  if (filters.movie_title) {
    conditions.push("lower(m.title) LIKE lower(?)");
    values.push(`%${filters.movie_title}%`);
  }

  return all(
    db,
    `SELECT s.id, s.starts_at, s.screen, s.base_price,
            m.id AS movie_id, m.title AS movie_title, m.genre, m.language,
            m.duration_minutes, m.certificate, m.description, m.accent,
            c.id AS cinema_id, c.name AS cinema_name, c.city, c.address,
            (SELECT COUNT(*) FROM seats st WHERE st.showtime_id = s.id AND st.booked = 0) AS available_seats
     FROM showtimes s
     JOIN movies m ON m.id = s.movie_id
     JOIN cinemas c ON c.id = s.cinema_id
     WHERE ${conditions.join(" AND ")}
     ORDER BY s.starts_at, s.base_price
     LIMIT 100`,
    ...values,
  );
}

function retrieveKnowledge(query, limit = 3) {
  const terms = new Set(query.toLowerCase().match(/[a-z0-9]+/g) || []);
  return knowledge
    .map((doc) => {
      const docTerms = new Set(`${doc.title} ${doc.text}`.toLowerCase().match(/[a-z0-9]+/g) || []);
      return { doc, score: [...terms].filter((term) => docTerms.has(term)).length };
    })
    .filter((entry) => entry.score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, limit)
    .map(({ doc }) => doc);
}

function parseSearchFilters(message) {
  const lowered = message.toLowerCase();
  const cities = ["Bengaluru", "Mumbai", "Hyderabad"];
  const genres = ["comedy", "romance", "adventure", "sci-fi"];
  const titles = ["The Last Lantern", "Monsoon Memories", "Orbit 9", "The Missing Tiffin"];
  const city = cities.find((name) => lowered.includes(name.toLowerCase())) || null;
  const genre = genres.find((name) => lowered.includes(name)) || null;
  const movieTitle = titles.find((title) => lowered.includes(title.toLowerCase())) || null;
  const budgetMatch = lowered.match(/(?:under|below|less than|upto|up to)\s*(?:₹|rs\.?\s*)?(\d+)/);
  const dateMatch = message.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  let date = dateMatch ? dateMatch[1] : new Date().toISOString().slice(0, 10);
  const offset = lowered.includes("day after tomorrow") ? 2 : lowered.includes("tomorrow") ? 1 : 0;
  if (offset) {
    const tomorrow = new Date();
    tomorrow.setUTCDate(tomorrow.getUTCDate() + offset);
    date = tomorrow.toISOString().slice(0, 10);
  }
  return { city, date, max_price: budgetMatch ? Number(budgetMatch[1]) : null, genre, movie_title: movieTitle };
}

function formatShowtime(show) {
  const date = new Date(`${show.starts_at}Z`);
  return new Intl.DateTimeFormat("en", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "UTC",
  }).format(date);
}

async function localAssistant(db, message) {
  const lowered = message.toLowerCase();
  const searchIntent = [
    "showtime", "screening", "book", "find", "show", "tickets",
    "playing", "watch", "movie", "movies", "film",
  ].some((word) => lowered.includes(word));
  if (searchIntent) {
    const results = await showtimeRows(db, parseSearchFilters(message));
    if (!results.length) {
      return {
        answer: "I couldn't find a matching demo showtime. Try another date, city, movie, or budget.",
        sources: [],
        showtimes: [],
        mode: "local-agent",
      };
    }
    const options = results.slice(0, 5);
    const lines = options.map(
      (item) =>
        `${item.movie_title} at ${item.cinema_name} (${item.city}) — ${formatShowtime(item)}, from ₹${Math.trunc(item.base_price)}, ${item.available_seats} seats available.`,
    );
    return {
      answer: `Here are matching options from the demo listings:\n\n${lines.map((line) => `- ${line}`).join("\n")}`,
      sources: [],
      showtimes: options,
      mode: "local-agent",
    };
  }

  const documents = retrieveKnowledge(message);
  if (!documents.length) {
    return {
      answer: "I couldn't find that in the movie or booking information available in this demo. Try asking about a listed movie, seat selection, or the demo cancellation policy.",
      sources: [],
      showtimes: [],
      mode: "local-rag",
    };
  }
  return {
    answer: documents.map((doc) => `${doc.title}: ${doc.text}`).join("\n\n"),
    sources: documents.map((doc) => doc.title),
    showtimes: [],
    mode: "local-rag",
  };
}

async function executeAgentTool(db, name, args) {
  if (name === "search_showtimes") {
    return { showtimes: (await showtimeRows(db, { ...args, date: args.date || new Date().toISOString().slice(0, 10) })).slice(0, 10) };
  }
  if (name === "retrieve_movie_and_policy_info") {
    return { documents: retrieveKnowledge(args.query || "") };
  }
  throw new Error(`Unknown assistant tool: ${name}`);
}

async function assistantChat(db, message, env) {
  if (!env.OPENAI_API_KEY) return jsonResponse(await localAssistant(db, message));

  const messages = [systemMessage, { role: "user", content: message }];
  const foundShowtimes = [];
  const sources = [];
  for (let turn = 0; turn < 4; turn += 1) {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: env.OPENAI_MODEL || "gpt-4o-mini",
        messages,
        tools,
        tool_choice: "auto",
      }),
    });
    const responseText = await response.text();
    if (!response.ok) return errorResponse(502, `LLM provider returned ${response.status}: ${responseText.slice(0, 500)}`);
    const payload = JSON.parse(responseText);
    const choice = payload.choices[0].message;
    const toolCalls = choice.tool_calls || [];
    if (!toolCalls.length) {
      return jsonResponse({
        answer: choice.content || "I couldn't generate a response. Please try again.",
        sources: [...new Set(sources)],
        showtimes: foundShowtimes,
        mode: "llm-agent-rag",
      });
    }
    messages.push(choice);
    for (const toolCall of toolCalls) {
      const args = JSON.parse(toolCall.function.arguments || "{}");
      const result = await executeAgentTool(db, toolCall.function.name, args);
      if (toolCall.function.name === "search_showtimes") foundShowtimes.push(...result.showtimes);
      if (toolCall.function.name === "retrieve_movie_and_policy_info") {
        sources.push(...result.documents.map((doc) => doc.title));
      }
      messages.push({
        role: "tool",
        tool_call_id: toolCall.id,
        content: JSON.stringify(result),
      });
    }
  }
  return errorResponse(502, "The assistant exceeded its tool-call limit. Please try a simpler request.");
}

async function catalog(request, env) {
  const params = new URL(request.url).searchParams;
  const city = params.get("city") || null;
  const showDate = params.get("date") || null;
  const rawMaxPrice = params.get("max_price");
  const maxPrice = rawMaxPrice === null ? null : Number(rawMaxPrice);
  if (maxPrice !== null && (!Number.isFinite(maxPrice) || maxPrice < 0)) {
    return errorResponse(422, "max_price must be a non-negative number");
  }

  const movies = await all(env.DB, "SELECT * FROM movies ORDER BY title");
  const cinemasSql = city
    ? "SELECT * FROM cinemas WHERE lower(city) = lower(?) ORDER BY city, name"
    : "SELECT * FROM cinemas ORDER BY city, name";
  const cinemas = city ? await all(env.DB, cinemasSql, city) : await all(env.DB, cinemasSql);
  const showtimes = await showtimeRows(env.DB, { city, date: showDate, max_price: maxPrice });
  return jsonResponse({ movies, cinemas, showtimes, cities: ["Bengaluru", "Hyderabad", "Mumbai"] });
}

async function getSeats(showtimeId, env) {
  const show = await first(
    env.DB,
    `SELECT s.id, s.starts_at, s.base_price, m.title AS movie_title,
            c.name AS cinema_name, c.city
     FROM showtimes s
     JOIN movies m ON m.id = s.movie_id
     JOIN cinemas c ON c.id = s.cinema_id
     WHERE s.id = ?`,
    showtimeId,
  );
  if (!show) return errorResponse(404, "Showtime not found");
  const seats = await all(
    env.DB,
    "SELECT label, category, extra_price, booked FROM seats WHERE showtime_id = ? ORDER BY label",
    showtimeId,
  );
  return jsonResponse({ showtime: show, seats });
}

async function createBooking(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(400, "Request body must be valid JSON");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return errorResponse(422, "Request body must be a JSON object");
  }
  if (!Number.isInteger(body.showtime_id)) return errorResponse(422, "showtime_id must be an integer");
  if (!Array.isArray(body.seats) || body.seats.length < 1 || body.seats.length > 10) {
    return errorResponse(422, "seats must contain between 1 and 10 labels");
  }
  if (typeof body.customer_name !== "string" || body.customer_name.trim().length < 1 || body.customer_name.length > 100) {
    return errorResponse(422, "customer_name must contain 1 to 100 characters");
  }
  if (typeof body.email !== "string" || body.email.length < 3 || body.email.length > 200) {
    return errorResponse(422, "email must contain 3 to 200 characters");
  }
  const seats = [...new Set(body.seats.map((label) => String(label).trim().toUpperCase()))];
  if (seats.length !== body.seats.length) {
    return errorResponse(400, "Seat selection contains duplicates or blank labels");
  }

  const show = await first(env.DB, "SELECT base_price FROM showtimes WHERE id = ?", body.showtime_id);
  if (!show) return errorResponse(404, "Showtime not found");
  const placeholders = seats.map(() => "?").join(",");
  const selected = await all(
    env.DB,
    `SELECT label, extra_price, booked FROM seats WHERE showtime_id = ? AND label IN (${placeholders})`,
    body.showtime_id,
    ...seats,
  );
  if (selected.length !== seats.length) return errorResponse(400, "One or more selected seats do not exist");
  if (selected.some((seat) => seat.booked)) {
    return errorResponse(409, "One or more selected seats have already been booked");
  }

  const total = selected.reduce((sum, seat) => sum + Number(show.base_price) + Number(seat.extra_price), 0);
  const reference = `CM-${crypto.randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase()}`;
  const createdAt = new Date().toISOString().slice(0, 19);
  const updateSql =
    `UPDATE seats SET booked = 1 WHERE showtime_id = ? AND label IN (${placeholders}) AND booked = 0 ` +
    `AND (SELECT COUNT(*) FROM seats WHERE showtime_id = ? AND label IN (${placeholders}) AND booked = 0) = ?`;
  const statements = [
    env.DB.prepare(updateSql).bind(
      body.showtime_id,
      ...seats,
      body.showtime_id,
      ...seats,
      seats.length,
    ),
    env.DB.prepare(
      `INSERT INTO bookings (booking_ref, showtime_id, customer_name, email, total, created_at)
       SELECT ?, ?, ?, ?, ?, ? WHERE changes() = ?`,
    ).bind(reference, body.showtime_id, body.customer_name.trim(), body.email.trim(), total, createdAt, seats.length),
    ...seats.map((label) =>
      env.DB.prepare(
        `INSERT INTO booking_seats (booking_id, seat_label)
         SELECT id, ? FROM bookings WHERE booking_ref = ?`,
      ).bind(label, reference),
    ),
  ];
  const results = await env.DB.batch(statements);
  if (results[0].meta.changes !== seats.length) {
    return errorResponse(409, "One or more selected seats have already been booked");
  }

  const booking = await first(
    env.DB,
    `SELECT b.booking_ref, b.customer_name, b.email, b.total, b.created_at,
            s.starts_at, s.screen, m.title AS movie_title,
            c.name AS cinema_name, c.city
     FROM bookings b
     JOIN showtimes s ON s.id = b.showtime_id
     JOIN movies m ON m.id = s.movie_id
     JOIN cinemas c ON c.id = s.cinema_id
     WHERE b.booking_ref = ?`,
    reference,
  );
  if (!booking) return errorResponse(500, "Booking confirmation could not be loaded");
  return jsonResponse({ booking: { ...booking, seats, mock: true } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/health" && request.method === "GET") {
      return jsonResponse({ status: "ok" });
    }
    if (url.pathname === "/api/catalog" && request.method === "GET") {
      return catalog(request, env);
    }
    const seatMatch = url.pathname.match(/^\/api\/showtimes\/(\d+)\/seats$/);
    if (seatMatch && request.method === "GET") {
      return getSeats(Number(seatMatch[1]), env);
    }
    if (url.pathname === "/api/bookings" && request.method === "POST") {
      return createBooking(request, env);
    }
    if (url.pathname === "/api/assistant/chat" && request.method === "POST") {
      let body;
      try {
        body = await request.json();
      } catch {
        return errorResponse(400, "Request body must be valid JSON");
      }
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return errorResponse(422, "Request body must be a JSON object");
      }
      if (typeof body.message !== "string" || body.message.trim().length < 1 || body.message.length > 2000) {
        return errorResponse(422, "message must contain 1 to 2000 characters");
      }
      return assistantChat(env.DB, body.message.trim(), env);
    }
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      return errorResponse(404, "Not found");
    }
    return env.ASSETS.fetch(request);
  },
};
