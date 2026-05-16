const router = require('express').Router();
const db     = require('../db/pool');
const { auth, requireRole } = require('../middleware/auth');

router.get('/', auth, requireRole('md','admin'), async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT a.*, u.name AS actor_name FROM activity_log a
       LEFT JOIN users u ON u.id = a.actor_id
       ORDER BY a.created_at DESC LIMIT 100`
    );
    res.json(rows);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

module.exports = router;
