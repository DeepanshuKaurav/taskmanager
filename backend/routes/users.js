const router = require('express').Router();
const bcrypt = require('bcryptjs');
const db     = require('../db/pool');
const { auth, requireRole } = require('../middleware/auth');

// GET /api/users — list assignees (admin+) or admins (md only)
router.get('/', auth, requireRole('md', 'admin'), async (req, res) => {
  const { role } = req.query;
  try {
    let q = 'SELECT id, name, username, role, role_title, created_at FROM users';
    const params = [];
    if (role) {
      q += ' WHERE role = $1';
      params.push(role);
    } else {
      // non-MD admins only see assignees
      if (req.user.role === 'admin') {
        q += ' WHERE role = $1';
        params.push('assignee');
      } else {
        q += " WHERE role IN ('admin','assignee')";
      }
    }
    q += ' ORDER BY created_at ASC';
    const { rows } = await db.query(q, params);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/users — create admin (md only) or assignee (md + admin)
router.post('/', auth, requireRole('md', 'admin'), async (req, res) => {
  const { name, username, password, role, role_title } = req.body;
  if (!name || !username || !password || !role)
    return res.status(400).json({ error: 'name, username, password, role required' });

  // admins can only create assignees
  if (req.user.role === 'admin' && role !== 'assignee')
    return res.status(403).json({ error: 'Admins can only create assignees' });

  // only md can create admins/md
  if (['admin','md'].includes(role) && req.user.role !== 'md')
    return res.status(403).json({ error: 'Only MD can create admin users' });

  try {
    const hash = await bcrypt.hash(password, 10);
    const { rows } = await db.query(
      `INSERT INTO users (name, username, password, role, role_title)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, name, username, role, role_title`,
      [name, username.trim().toLowerCase(), hash, role, role_title || null]
    );
    await db.query(
      `INSERT INTO activity_log (actor_id, action, entity, entity_id, detail)
       VALUES ($1, 'create_user', 'user', $2, $3)`,
      [req.user.id, rows[0].id, `Created ${role} "${name}"`]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Username already exists' });
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// DELETE /api/users/:id
router.delete('/:id', auth, requireRole('md', 'admin'), async (req, res) => {
  try {
    const { rows } = await db.query('SELECT role FROM users WHERE id = $1', [req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: 'User not found' });
    if (rows[0].role === 'md') return res.status(403).json({ error: 'Cannot delete MD' });
    if (req.user.role === 'admin' && rows[0].role !== 'assignee')
      return res.status(403).json({ error: 'Admins can only delete assignees' });

    await db.query('DELETE FROM users WHERE id = $1', [req.params.id]);
    res.json({ message: 'User deleted' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
