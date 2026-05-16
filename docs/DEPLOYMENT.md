# Task Manager — Deployment Guide
## Node.js + Express + PostgreSQL on Railway (recommended, free tier available)

---

## 1. Prerequisites
- Node.js 18+ installed locally
- Git installed
- A free account at railway.app

---

## 2. Project structure

```
taskmanager/
├── backend/
│   ├── server.js          ← Express entry point
│   ├── package.json
│   ├── .env.example       ← Copy to .env for local dev
│   ├── db/
│   │   ├── pool.js        ← PostgreSQL connection
│   │   └── schema.sql     ← Run once to create tables
│   ├── middleware/
│   │   └── auth.js        ← JWT middleware
│   └── routes/
│       ├── auth.js
│       ├── users.js
│       ├── tasks.js
│       ├── oneoffs.js
│       ├── scores.js
│       └── activity.js
└── frontend/
    ├── index.html         ← Served as the SPA
    └── app.js             ← All frontend logic
```

---

## 3. Local development

### Step 1 — Install dependencies
```bash
cd taskmanager/backend
npm install
```

### Step 2 — Create a local PostgreSQL database
```bash
# If you have PostgreSQL installed:
createdb taskmanager

# Or use Docker:
docker run -d \
  --name taskmanager-postgres \
  -e POSTGRES_DB=taskmanager \
  -e POSTGRES_PASSWORD=localpassword \
  -p 5432:5432 \
  postgres:16
```

### Step 3 — Configure environment
```bash
cp .env.example .env
# Edit .env with your local database URL and a JWT secret
```

`.env` values to set:
```
DATABASE_URL=postgres://postgres:localpassword@localhost:5432/taskmanager
JWT_SECRET=any-long-random-string-here
NODE_ENV=development
PORT=3000
```

### Step 4 — Initialise the database
```bash
# Run the schema file to create all tables
psql $DATABASE_URL -f db/schema.sql

# Or if psql isn't in PATH:
psql postgres://postgres:localpassword@localhost:5432/taskmanager -f db/schema.sql
```

### Step 5 — Start the server
```bash
npm run dev
# Server starts at http://localhost:3000
# Open your browser → the frontend is served automatically
```

Default login: **md** / **md123**

---

## 4. Deploy to Railway (production)

Railway gives you a managed PostgreSQL database and automatic deploys from GitHub.

### Step 1 — Push to GitHub
```bash
cd taskmanager
git init
git add .
git commit -m "Initial commit"
# Create a new repo at github.com and push
git remote add origin https://github.com/your-username/taskmanager.git
git push -u origin main
```

### Step 2 — Create Railway project
1. Go to railway.app → New Project
2. Choose "Deploy from GitHub repo" → select your repository
3. Railway auto-detects Node.js

### Step 3 — Add PostgreSQL
1. In your Railway project → click "New Service" → "PostgreSQL"
2. Railway creates a managed Postgres instance and sets `DATABASE_URL` automatically

### Step 4 — Set environment variables
In Railway → your web service → Variables, add:
```
JWT_SECRET      = (generate: node -e "console.log(require('crypto').randomBytes(48).toString('hex'))")
NODE_ENV        = production
FRONTEND_URL    = https://your-app.railway.app
```
`DATABASE_URL` is set automatically by Railway when you link the Postgres service.

### Step 5 — Configure root directory
In Railway → your service → Settings:
- **Root directory**: `backend`
- **Start command**: `node server.js`
- **Build command**: `npm install`

### Step 6 — Initialise database tables
In Railway → your Postgres service → Data tab → Query:
Paste the full contents of `backend/db/schema.sql` and run it.

Or connect remotely:
```bash
# Get the connection string from Railway → Postgres → Connect tab
psql "postgresql://..." -f backend/db/schema.sql
```

### Step 7 — Deploy
Railway auto-deploys on every push to `main`.
Your app will be available at `https://your-app.railway.app`.

---

## 5. Alternative: Deploy to Render (also free tier)

### Step 1 — Create a Render account at render.com

### Step 2 — New PostgreSQL database
Dashboard → New → PostgreSQL → Create
Copy the "Internal Database URL"

### Step 3 — New Web Service
Dashboard → New → Web Service → Connect GitHub repo
- **Root directory**: `backend`
- **Build command**: `npm install`
- **Start command**: `node server.js`

### Step 4 — Environment variables
Add in Render dashboard:
```
DATABASE_URL = (paste from step 2)
JWT_SECRET   = (generate a random string)
NODE_ENV     = production
```

### Step 5 — Initialise DB
Connect to your Render Postgres with psql and run schema.sql (same as Railway step 6).

---

## 6. Security checklist before going live

- [ ] Change the default MD password immediately after first login
- [ ] Generate a strong `JWT_SECRET` (48+ random bytes)
- [ ] Set `NODE_ENV=production` to enable SSL for PostgreSQL
- [ ] Enable HTTPS (automatic on Railway and Render)
- [ ] Set `FRONTEND_URL` to your exact domain to restrict CORS
- [ ] Consider adding rate limiting (`npm install express-rate-limit`)
- [ ] Review and remove the example seed data from schema.sql

---

## 7. API reference (quick summary)

| Method | Path | Role | Description |
|--------|------|------|-------------|
| POST | /api/auth/login | Public | Sign in, get JWT |
| POST | /api/auth/change-password | Any | Change own password |
| GET | /api/users | Admin+ | List users |
| POST | /api/users | Admin+ | Create user |
| DELETE | /api/users/:id | Admin+ | Delete user |
| GET | /api/tasks | Any | List repeating tasks |
| POST | /api/tasks | Admin+ | Create repeating task |
| DELETE | /api/tasks/:id | Admin+ | Delete repeating task |
| GET | /api/tasks/completions | Any | List completions |
| POST | /api/tasks/:id/complete | Any | Mark occurrence done |
| DELETE | /api/tasks/:id/complete | Any | Unmark occurrence |
| GET | /api/oneoffs | Any | List one-off tasks |
| POST | /api/oneoffs | Admin+ | Create one-off task |
| DELETE | /api/oneoffs/:id | Admin+ | Delete one-off task |
| POST | /api/oneoffs/:id/done | Admin+ | Mark one-off done |
| POST | /api/oneoffs/:id/revise | Admin+ | Revise due date |
| GET | /api/scores | MD | Weekly scorecard |
| GET | /api/activity | Admin+ | Activity log |
| GET | /api/health | Public | Health check |

---

## 8. Updating the app

```bash
# Make changes locally, test, then:
git add .
git commit -m "Your change description"
git push origin main
# Railway/Render auto-deploys within ~2 minutes
```
