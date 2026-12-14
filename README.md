# Baagh Chal

## Project structure

- `frontend/` contains the browser game (HTML, CSS, and JavaScript).
- `backend/` contains the REST API, Socket.IO multiplayer server, and SQLite
  database setup.
- The backend serves the frontend for convenient local use. The frontend can
  also be deployed as a static site independently.

# Baagh Chal

## Project structure

- `frontend/` contains the browser game and its public API URL configuration.
- `backend/` contains the REST API, Socket.IO server, and SQLite setup.
- The backend serves the frontend for convenient local use.

## Run locally

Install Node.js 20 or newer. From the repository root, start the backend:

```powershell
cd backend
npm install
npm start
```

Open `http://localhost:3000`. The backend serves the frontend and handles its
`/api` and Socket.IO requests. Do not open `backend/index.js` as a browser URL;
it is the server entry point, not the backend URL.

`backend/.env` configures the server port and allowed frontend origins.
`frontend/.env` contains the frontend's public backend URL. Before deploying a
separately hosted frontend, set that URL and generate its browser config:

```powershell
cd frontend
npm run configure
```

The generated `config.js` is included with the static frontend. The backend
origin is a public setting, not a secret.

The backend stores guest profiles, coin balances, and completed match histories
in `backend/data/baagh-chal.sqlite`. Set `DATA_DIR` in `backend/.env` to a
persistent directory when deploying. Guest profiles are tied to the browser's
saved profile token; clearing that browser's site data loses access to the profile.

## Separate frontend and backend deployment

Deploy `frontend/` as a static site and `backend/` as a Node.js service. Set
`BAAGH_CHAL_API_URL` in `frontend/.env` to the backend's public origin, then run
`npm run configure` from `frontend/` before deploying it. Set `PORT`,
`FRONTEND_ORIGINS`, and a persistent `DATA_DIR` in `backend/.env`. The
`FRONTEND_ORIGINS` value must match the deployed frontend origin exactly; use
commas to allow more than one origin.

The backend exposes `GET /api/health`, `POST /api/players`, and `GET /api/me`.
Online match actions use Socket.IO on the backend origin. Active rooms and
matchmaking queues are held in memory, so this version expects a single backend
instance.

## Online features

- Global search matches two available players and randomly assigns opposite roles.
- Friend rooms use a six-digit code that expires after ten minutes. If both
  players choose the same role, the server randomly assigns opposite roles.
- The server validates moves, turn order, undo, lifelines, repetitions, and
  match results. A player may rewind one opponent move per match.
- A new profile receives 100 virtual coins. A player needs at least 20 to queue;
  the winner receives 49 coins, the loser pays 20, and a draw does not change
  either balance.
- Goat revive and Tiger teleport each cost 100 coins and are usable once per
  match. The wallet must retain 20 coins for match settlement, so 120 coins are
  required to use a lifeline.
- Coins have no cash value.

For internet matchmaking, deploy the backend to a public HTTPS host with a
persistent writable data directory. Set `FRONTEND_ORIGINS` to the exact frontend
origin (or `PUBLIC_ORIGIN` for compatibility). Active rooms and matchmaking
queues are held in server memory, so this version expects a single server
instance.
