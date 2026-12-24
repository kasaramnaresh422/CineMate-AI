# CineMate AI

CineMate AI is a movie-ticket booking demo with movie and cinema browsing, showtime search, seat selection, a conversational assistant, RAG-based answers, and mock ticket confirmation.

## Features

- Browse movies, cinemas, and upcoming showtimes.
- Filter showtimes by city, date, and maximum ticket price.
- View live seat availability and select seats.
- Ask the assistant to find a movie or showtime using natural language.
- Ask movie and booking-policy questions; answers are grounded in retrieved knowledge documents.
- Create a mock booking and receive a ticket reference.
- Optionally connect an OpenAI-compatible chat-completions API for LLM-generated responses and tool calls. The app works without an API key using its local assistant.

## Requirements

- Python 3.10+
- Node.js 18+

## Run locally

### 1. Start the API

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app:app --reload
```

The API creates `backend/cinemate.db` and seeds demo movies, cinemas, showtimes, and seats on first startup. API docs are available at `http://127.0.0.1:8000/docs`.

### 2. Start the web app

In another terminal:

```powershell
cd frontend
npm install
npm run dev
```

Open the URL printed by Vite (normally `http://localhost:5173`).

## Deploy to Cloudflare

The Cloudflare Worker serves the built Vite frontend and its API together. It mirrors the local FastAPI endpoints, while D1 stores movies, showtimes, seats, and mock bookings.

Requirement: Node.js 18+.

1. Sign in to Cloudflare with Wrangler:

   ```powershell
   npx wrangler login
   ```

2. Create the D1 database and copy its `database_id` into `wrangler.jsonc`:

   ```powershell
   npx wrangler d1 create cinemate-ai
   ```

3. Apply the schema and seed demo data, build the frontend, then deploy:

   ```powershell
   npx wrangler d1 migrations apply cinemate-ai --remote
   npm --prefix frontend install
   npm --prefix frontend run build
   npx wrangler deploy
   ```

Wrangler prints the public `workers.dev` URL after deployment. To enable the optional LLM assistant, set its API key as a Worker secret with `npx wrangler secret put OPENAI_API_KEY`. Without it, the local assistant and knowledge retrieval remain available.

## Optional LLM setup

Set `OPENAI_API_KEY` and, optionally, `OPENAI_MODEL` in the environment where the API runs. The backend uses the OpenAI-compatible `/v1/chat/completions` endpoint and supports tool calls for searching showtimes and retrieving knowledge documents.

```powershell
$env:OPENAI_API_KEY = "your-key"
$env:OPENAI_MODEL = "gpt-4o-mini"
uvicorn app:app --reload
```

Do not commit API keys. When `OPENAI_API_KEY` is absent, the backend uses a local assistant flow with the same showtime search and knowledge retrieval tools.

## Demo notes

- All listings, prices, showtimes, and policies are sample data.
- Local bookings are stored in SQLite; deployed bookings are stored in Cloudflare D1. Neither flow charges a payment method.
- Seat availability is updated when a booking is confirmed.
- RAG uses a small local knowledge base and lexical relevance ranking; it is intended as an easy-to-run demo, not production-scale semantic search.
- The assistant only searches the local demo catalog. Do not rely on it for real-world showtimes or policies.
