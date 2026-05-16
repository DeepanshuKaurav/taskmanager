require('dotenv').config();
const express = require('express');
const cors    = require('cors');
const path    = require('path');

const authRoutes     = require('./routes/auth');
const userRoutes     = require('./routes/users');
const taskRoutes     = require('./routes/tasks');
const oneoffRoutes   = require('./routes/oneoffs');
const scoreRoutes    = require('./routes/scores');
const activityRoutes = require('./routes/activity');

const app  = express();
const PORT = process.env.PORT || 3000;

app.use(cors({ origin: process.env.FRONTEND_URL || '*' }));
app.use(express.json());

// Serve frontend static files from the public/ folder inside backend/
app.use(express.static(path.join(__dirname, 'public')));

// API routes
app.use('/api/auth',     authRoutes);
app.use('/api/users',    userRoutes);
app.use('/api/tasks',    taskRoutes);
app.use('/api/oneoffs',  oneoffRoutes);
app.use('/api/scores',   scoreRoutes);
app.use('/api/activity', activityRoutes);

// Health check
app.get('/api/health', (_req, res) => res.json({ status: 'ok', ts: new Date() }));

// All other routes serve the frontend SPA
app.get('*', (_req, res) =>
  res.sendFile(path.join(__dirname, 'public', 'index.html'))
);

app.listen(PORT, () => console.log(`Task Manager running on port ${PORT}`));
