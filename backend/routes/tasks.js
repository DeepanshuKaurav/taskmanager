const router = require('express').Router();
const db     = require('../db/pool');
const { auth, requireRole } = require('../middleware/auth');

// GET /api/tasks — list repeating tasks
router.get('/', auth, requireRole('md','admin','assignee'), async (req, res) => {
  try {
    let q, params;
    if (req.user.role === 'assignee') {
      q = `SELECT t.*, u.name AS assignee_name FROM tasks t
           JOIN users u ON u.id = t.assignee_id WHERE t.assignee_id = $1 ORDER BY t.created_at`;
      params = [req.user.id];
    } else {
      q = `SELECT t.*, u.name AS assignee_name FROM tasks t
           JOIN users u ON u.id = t.assignee_id ORDER BY t.created_at`;
      params = [];
    }
    const { rows } = await db.query(q, params);
    res.json(rows);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

// POST /api/tasks — create repeating task
router.post('/', auth, requireRole('md','admin'), async (req, res) => {
  const { name, assignee_id, freq, dow, dom, qm, dates, category } = req.body;
  if (!name || !assignee_id || !freq)
    return res.status(400).json({ error: 'name, assignee_id, freq required' });
  try {
    const { rows } = await db.query(
      `INSERT INTO tasks (name, assignee_id, created_by, freq, dow, dom, qm, dates, category)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [name, assignee_id, req.user.id, freq,
       dow ?? null, dom ?? null,
       qm ? qm : null,
       dates ? JSON.stringify(dates) : null,
       category || null]
    );
    await db.query(
      `INSERT INTO activity_log (actor_id, action, entity, entity_id, detail)
       VALUES ($1,'create_task','task',$2,$3)`,
      [req.user.id, rows[0].id, `Added repeating task "${name}"`]
    );
    res.status(201).json(rows[0]);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

// DELETE /api/tasks/:id
router.delete('/:id', auth, requireRole('md','admin'), async (req, res) => {
  try {
    const { rowCount } = await db.query('DELETE FROM tasks WHERE id = $1', [req.params.id]);
    if (!rowCount) return res.status(404).json({ error: 'Task not found' });
    res.json({ message: 'Task deleted' });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

// GET /api/tasks/completions?assignee_id=&from=&to=
router.get('/completions', auth, async (req, res) => {
  const { assignee_id, from, to } = req.query;
  const targetId = req.user.role === 'assignee' ? req.user.id : (assignee_id || null);
  try {
    let q = `SELECT tc.*, t.name, t.freq, t.assignee_id FROM task_completions tc
             JOIN tasks t ON t.id = tc.task_id WHERE 1=1`;
    const params = [];
    if (targetId) { params.push(targetId); q += ` AND t.assignee_id = $${params.length}`; }
    if (from)     { params.push(from);     q += ` AND tc.due_date >= $${params.length}`; }
    if (to)       { params.push(to);       q += ` AND tc.due_date <= $${params.length}`; }
    q += ' ORDER BY tc.due_date';
    const { rows } = await db.query(q, params);
    res.json(rows);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

// POST /api/tasks/:id/complete — mark occurrence done (assignee marks own)
router.post('/:id/complete', auth, async (req, res) => {
  const { due_date } = req.body;
  if (!due_date) return res.status(400).json({ error: 'due_date required (YYYY-MM-DD)' });
  try {
    // verify assignee owns this task
    const { rows: taskRows } = await db.query('SELECT assignee_id FROM tasks WHERE id = $1', [req.params.id]);
    if (!taskRows[0]) return res.status(404).json({ error: 'Task not found' });
    if (req.user.role === 'assignee' && taskRows[0].assignee_id !== req.user.id)
      return res.status(403).json({ error: 'Not your task' });

    const { rows } = await db.query(
      `INSERT INTO task_completions (task_id, due_date, completed_by)
       VALUES ($1, $2, $3)
       ON CONFLICT (task_id, due_date) DO UPDATE SET completed_by = $3, completed_at = NOW()
       RETURNING *`,
      [req.params.id, due_date, req.user.id]
    );
    res.json(rows[0]);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

// DELETE /api/tasks/:id/complete — unmark occurrence (assignee)
router.delete('/:id/complete', auth, async (req, res) => {
  const { due_date } = req.body;
  if (!due_date) return res.status(400).json({ error: 'due_date required' });
  try {
    await db.query(
      'DELETE FROM task_completions WHERE task_id = $1 AND due_date = $2',
      [req.params.id, due_date]
    );
    res.json({ message: 'Completion removed' });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

module.exports = router;
