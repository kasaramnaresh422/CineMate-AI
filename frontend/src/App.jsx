import { useEffect, useMemo, useState } from "react";
import {
  ArrowDownRight,
  ArrowRight,
  Armchair,
  Bot,
  CalendarDays,
  Check,
  ChevronDown,
  Film,
  MapPin,
  Search,
  Send,
  Sparkles,
  Ticket,
  X,
} from "lucide-react";

const today = new Date();
const dateValue = (offset = 0) => {
  const date = new Date(today);
  date.setDate(date.getDate() + offset);
  return date.toISOString().slice(0, 10);
};
const dateOptions = Array.from({ length: 4 }, (_, index) => {
  const date = new Date(today);
  date.setDate(date.getDate() + index);
  return {
    value: dateValue(index),
    label: index === 0 ? "Today" : index === 1 ? "Tomorrow" : date.toLocaleDateString("en", { weekday: "short", day: "numeric", month: "short" }),
  };
});

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.detail || "Something went wrong");
  return data;
}

function posterStyle(movie) {
  return {
    background: `radial-gradient(ellipse at 75% 22%, ${movie.accent}cc, transparent 37%), linear-gradient(145deg, #242735, ${movie.accent}66 58%, #14151e)`,
  };
}

function formatTime(value) {
  return new Date(value).toLocaleTimeString("en", { hour: "numeric", minute: "2-digit" });
}

function MovieCard({ movie, onClick }) {
  return (
    <button className="movie-card" onClick={onClick} style={posterStyle(movie)}>
      <div className="poster-art"><Film size={42} strokeWidth={1.2} /></div>
      <span className="poster-cert">{movie.certificate}</span>
      <div className="poster-bottom">
        <span className="poster-genre">{movie.genre} · {movie.language}</span>
        <strong>{movie.title}</strong>
        <span className="poster-duration">{movie.duration_minutes} min</span>
      </div>
      <span className="poster-arrow"><ArrowDownRight size={17} /></span>
    </button>
  );
}

function ShowtimeCard({ show, onSelect }) {
  return (
    <article className="show-card">
      <div className="show-main">
        <div className="show-time">{formatTime(show.starts_at)}</div>
        <div>
          <h3>{show.movie_title}</h3>
          <p>{show.cinema_name} <span>·</span> {show.city}</p>
        </div>
      </div>
      <div className="show-details">
        <span><Armchair size={14} /> {show.available_seats} seats left</span>
        <span><Ticket size={14} /> From ₹{Math.round(show.base_price)}</span>
        <button className="button button-dark" onClick={() => onSelect(show)}>Select seats <ArrowRight size={15} /></button>
      </div>
    </article>
  );
}

function SeatPicker({ show, onClose, onBooked }) {
  const [seatData, setSeatData] = useState(null);
  const [selected, setSelected] = useState([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api(`/api/showtimes/${show.id}/seats`).then(setSeatData).catch((err) => setError(err.message));
  }, [show.id]);

  const total = useMemo(() => {
    if (!seatData) return 0;
    return selected.reduce((sum, label) => {
      const seat = seatData.seats.find((item) => item.label === label);
      return sum + Number(seatData.showtime.base_price) + Number(seat?.extra_price || 0);
    }, 0);
  }, [seatData, selected]);

  function toggleSeat(seat) {
    if (seat.booked) return;
    setSelected((current) => current.includes(seat.label)
      ? current.filter((label) => label !== seat.label)
      : current.length < 10 ? [...current, seat.label] : current);
  }

  async function book() {
    setError("");
    setLoading(true);
    try {
      const result = await api("/api/bookings", {
        method: "POST",
        body: JSON.stringify({ showtime_id: show.id, seats: selected, customer_name: name, email }),
      });
      onBooked(result.booking);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="seat-modal">
        <div className="modal-head">
          <div><span className="eyebrow">YOUR MOVIE NIGHT</span><h2>{show.movie_title}</h2><p>{show.cinema_name} · {formatTime(show.starts_at)}</p></div>
          <button className="icon-button" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </div>
        {!seatData ? <div className="loading">Loading seats…</div> : (
          <>
            <div className="screen"><div className="screen-line" />SCREEN</div>
            <div className="seat-grid">
              {Array.from("ABCDEF").map((row) => (
                <div className="seat-row" key={row}>
                  <span className="row-label">{row}</span>
                  {seatData.seats.filter((seat) => seat.label.startsWith(row)).map((seat) => (
                    <button
                      key={seat.label}
                      disabled={Boolean(seat.booked)}
                      title={`${seat.label} · ${seat.category}${seat.extra_price ? ` · +₹${seat.extra_price}` : ""}`}
                      className={`seat ${seat.booked ? "booked" : ""} ${selected.includes(seat.label) ? "selected" : ""} ${seat.category === "Premium" ? "premium" : ""}`}
                      onClick={() => toggleSeat(seat)}
                    >{seat.label.slice(1)}</button>
                  ))}
                  <span className="row-label">{row}</span>
                </div>
              ))}
            </div>
            <div className="seat-legend">
              <span><i className="legend-seat" /> Available</span>
              <span><i className="legend-seat selected" /> Selected</span>
              <span><i className="legend-seat booked" /> Booked</span>
              <span>Premium +₹60</span>
            </div>
            <div className="booking-form">
              <div className="form-fields">
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" aria-label="Your name" />
                <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email address" aria-label="Email address" type="email" />
              </div>
              {error && <p className="error">{error}</p>}
              <div className="booking-total">
                <div><span>{selected.length} seat{selected.length === 1 ? "" : "s"}</span><strong>₹{total}</strong></div>
                <button className="button button-primary" disabled={!selected.length || !name.trim() || !email.trim() || loading} onClick={book}>
                  {loading ? "Confirming…" : "Confirm mock booking"} <ArrowRight size={16} />
                </button>
              </div>
              <p className="demo-note">Demo reservation only · No payment is collected</p>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function BookingSuccess({ booking, onClose }) {
  return (
    <div className="overlay">
      <section className="success-card">
        <button className="icon-button close-success" onClick={onClose} aria-label="Close"><X size={20} /></button>
        <div className="success-icon"><Check size={26} /></div>
        <span className="eyebrow">BOOKING CONFIRMED</span>
        <h2>Your movie night is on.</h2>
        <p className="success-sub">This is a mock reservation. No payment was collected.</p>
        <div className="ticket-stub">
          <div className="ticket-title">{booking.movie_title}</div>
          <div className="ticket-info">{booking.cinema_name} · {booking.city}</div>
          <div className="ticket-info">{new Date(booking.starts_at).toLocaleString("en", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</div>
          <div className="ticket-seats">Seats: {booking.seats.join(", ")}</div>
          <div className="ticket-dash" />
          <div className="ticket-bottom"><span>REFERENCE</span><strong>{booking.booking_ref}</strong><b>₹{Math.round(booking.total)}</b></div>
        </div>
        <button className="button button-primary full-button" onClick={onClose}>Done <Check size={16} /></button>
      </section>
    </div>
  );
}

function Assistant({ onSelectShow }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState([
    { role: "assistant", text: "Hey, I'm CineMate. Tell me what you feel like watching, or ask about a movie or booking policy." },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);

  async function send(text = input) {
    const message = text.trim();
    if (!message || busy) return;
    setInput("");
    setMessages((items) => [...items, { role: "user", text: message }]);
    setBusy(true);
    try {
      const result = await api("/api/assistant/chat", { method: "POST", body: JSON.stringify({ message }) });
      setMessages((items) => [...items, { role: "assistant", text: result.answer, sources: result.sources, showtimes: result.showtimes }]);
    } catch (err) {
      setMessages((items) => [...items, { role: "assistant", text: `I couldn't complete that request: ${err.message}` }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {open && <aside className="assistant-panel">
        <div className="assistant-head">
          <div className="assistant-avatar"><Sparkles size={17} /></div>
          <div><strong>CineMate AI</strong><span>Movie-night copilot</span></div>
          <button className="icon-button" onClick={() => setOpen(false)} aria-label="Close assistant"><X size={18} /></button>
        </div>
        <div className="chat-messages">
          {messages.map((item, index) => (
            <div className={`message ${item.role}`} key={`${index}-${item.role}`}>
              {item.role === "assistant" && <span className="message-avatar"><Bot size={14} /></span>}
              <div className="message-content">
                <p>{item.text}</p>
                {item.sources?.length > 0 && <div className="source-list">Sources: {item.sources.join(" · ")}</div>}
                {item.showtimes?.slice(0, 3).map((show) => (
                  <button className="chat-show" key={show.id} onClick={() => onSelectShow(show)}>
                    <span><b>{show.movie_title}</b><small>{show.cinema_name} · {formatTime(show.starts_at)}</small></span><ArrowRight size={15} />
                  </button>
                ))}
              </div>
            </div>
          ))}
          {busy && <div className="typing">CineMate is checking listings…</div>}
        </div>
        <div className="suggestions">
          <button onClick={() => send("Find a comedy in Bengaluru tomorrow under ₹300")}>Comedy under ₹300</button>
          <button onClick={() => send("What is the cancellation policy?")}>Cancellation policy</button>
        </div>
        <form className="chat-input" onSubmit={(event) => { event.preventDefault(); send(); }}>
          <input value={input} onChange={(event) => setInput(event.target.value)} placeholder="Ask CineMate anything…" />
          <button disabled={!input.trim() || busy} aria-label="Send message"><Send size={17} /></button>
        </form>
        <div className="chat-disclaimer">Demo catalog · Confirm booking before reservation</div>
      </aside>}
      <button className={`assistant-launcher ${open ? "active" : ""}`} onClick={() => setOpen((value) => !value)} aria-label="Open CineMate assistant">
        {open ? <X size={21} /> : <><Sparkles size={19} /><span>Ask CineMate</span></>}
      </button>
    </>
  );
}

export default function App() {
  const [catalog, setCatalog] = useState({ movies: [], cinemas: [], showtimes: [], cities: [] });
  const [city, setCity] = useState("Bengaluru");
  const [showDate, setShowDate] = useState(dateValue());
  const [maxPrice, setMaxPrice] = useState(500);
  const [selectedMovie, setSelectedMovie] = useState(null);
  const [selectedShow, setSelectedShow] = useState(null);
  const [booking, setBooking] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadCatalog = () => {
    setLoading(true);
    setError("");
    const params = new URLSearchParams({ city, date: showDate, max_price: String(maxPrice) });
    api(`/api/catalog?${params}`).then(setCatalog).catch((err) => setError(err.message)).finally(() => setLoading(false));
  };

  useEffect(() => { loadCatalog(); }, [city, showDate, maxPrice]);

  const movieShows = selectedMovie
    ? catalog.showtimes.filter((show) => show.movie_id === selectedMovie.id)
    : catalog.showtimes;

  function chooseMovie(movie) {
    setSelectedMovie((current) => current?.id === movie.id ? null : movie);
    document.getElementById("showtimes")?.scrollIntoView({ behavior: "smooth" });
  }

  function finishBooking(result) {
    setSelectedShow(null);
    setBooking(result);
    loadCatalog();
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#"><span className="brand-icon"><Film size={19} /></span><span>cine<span className="brand-highlight">mate</span></span><small>AI</small></a>
        <nav><a href="#movies">Movies</a><a href="#cinemas">Cinemas</a><a href="#showtimes">Showtimes</a></nav>
        <div className="topbar-right"><span className="location-pill"><MapPin size={14} /> {city}</span><button className="avatar">N</button></div>
      </header>

      <main>
        <section className="hero">
          <div className="hero-copy">
            <span className="hero-kicker"><span className="live-dot" /> YOUR NEXT MOVIE NIGHT, SORTED</span>
            <h1>Find your<br />kind of <em>magic.</em></h1>
            <p>Discover stories worth stepping out for. Your AI movie copilot finds the right film, time, and seat.</p>
            <a className="hero-cta" href="#showtimes">Explore showtimes <ArrowRight size={17} /></a>
          </div>
          <div className="hero-art">
            <div className="orbit orbit-one" /><div className="orbit orbit-two" />
            <div className="hero-poster poster-a"><span>TONIGHT'S<br />BIG SCREEN</span><Film size={63} /></div>
            <div className="hero-poster poster-b"><Sparkles size={25} /><span>GOOD<br />STORIES<br />AHEAD</span></div>
            <div className="floating-note"><span className="note-icon"><Sparkles size={15} /></span><div><b>Your kind of night</b><small>Just one good prompt away</small></div></div>
          </div>
          <div className="hero-index">01 <span>/</span> 04</div>
        </section>

        <section className="filter-bar" aria-label="Showtime filters">
          <label><MapPin size={18} /><span>City</span><select value={city} onChange={(event) => setCity(event.target.value)}>{(catalog.cities.length ? catalog.cities : ["Bengaluru", "Hyderabad", "Mumbai"]).map((item) => <option key={item}>{item}</option>)}</select><ChevronDown size={14} /></label>
          <label><CalendarDays size={18} /><span>Date</span><select value={showDate} onChange={(event) => setShowDate(event.target.value)}>{dateOptions.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select><ChevronDown size={14} /></label>
          <label className="price-filter"><Ticket size={18} /><span>Max ticket</span><select value={maxPrice} onChange={(event) => setMaxPrice(Number(event.target.value))}><option value="250">₹250</option><option value="350">₹350</option><option value="500">₹500</option><option value="1000">Any price</option></select><ChevronDown size={14} /></label>
          <button className="filter-search" onClick={loadCatalog}><Search size={17} /> Find a show</button>
        </section>

        <section className="content-section movies-section" id="movies">
          <div className="section-heading">
            <div><span className="eyebrow">PICK YOUR PLOT</span><h2>Now showing<span className="heading-period">.</span></h2></div>
            <button className="text-link" onClick={() => { setSelectedMovie(null); document.getElementById("showtimes")?.scrollIntoView({ behavior: "smooth" }); }}>All showtimes <ArrowRight size={15} /></button>
          </div>
          <div className="movie-grid">
            {catalog.movies.map((movie) => <MovieCard key={movie.id} movie={movie} onClick={() => chooseMovie(movie)} />)}
          </div>
          {selectedMovie && <div className="selected-movie-note"><span>Showing times for <b>{selectedMovie.title}</b></span><button onClick={() => setSelectedMovie(null)}>Clear filter <X size={13} /></button></div>}
        </section>

        <section className="content-section showtimes-section" id="showtimes">
          <div className="section-heading">
            <div><span className="eyebrow">MAKE IT A PLAN</span><h2>Showtimes<span className="heading-period">.</span></h2></div>
            <span className="result-count">{movieShows.length} show{movieShows.length === 1 ? "" : "s"} · {city}</span>
          </div>
          {error && <div className="error-banner">{error} <button onClick={loadCatalog}>Try again</button></div>}
          {loading ? <div className="loading">Finding your next show…</div> : movieShows.length ? (
            <div className="showtime-list">{movieShows.map((show) => <ShowtimeCard key={show.id} show={show} onSelect={setSelectedShow} />)}</div>
          ) : <div className="empty-state"><Film size={25} /><h3>No showtimes found</h3><p>Try another date or increase your ticket-price limit.</p></div>}
        </section>

        <section className="cinema-strip" id="cinemas">
          <div><span className="eyebrow">THE BIG SCREEN, NEAR YOU</span><h2>Your local<br />movie houses.</h2><p>Browse cinemas in your city and see what’s playing today.</p></div>
          <div className="cinema-list">
            {catalog.cinemas.map((cinema, index) => (
              <button className="cinema-row" key={cinema.id} onClick={() => { setSelectedMovie(null); document.getElementById("showtimes")?.scrollIntoView({ behavior: "smooth" }); }}>
                <span className={`cinema-number shade-${index % 3}`}>0{index + 1}</span><span className="cinema-details"><b>{cinema.name}</b><small><MapPin size={12} /> {cinema.address}, {cinema.city}</small></span><ArrowRight size={17} />
              </button>
            ))}
            {!catalog.cinemas.length && <p className="muted">No cinemas found in this city.</p>}
          </div>
        </section>
      </main>

      <footer><a className="brand footer-brand" href="#"><span className="brand-icon"><Film size={17} /></span><span>cine<span className="brand-highlight">mate</span></span><small>AI</small></a><span>Made for movie people. Demo listings only.</span><a href="#movies">Back to top ↑</a></footer>

      <Assistant onSelectShow={(show) => { setSelectedShow(show); setSelectedMovie(null); }} />
      {selectedShow && <SeatPicker show={selectedShow} onClose={() => setSelectedShow(null)} onBooked={finishBooking} />}
      {booking && <BookingSuccess booking={booking} onClose={() => { setBooking(null); loadCatalog(); }} />}
    </div>
  );
}
