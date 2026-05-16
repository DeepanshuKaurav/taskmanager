const router = require('express').Router();
const db     = require('../db/pool');
const { auth, requireRole } = require('../middleware/auth');

// GET /api/oneoffs
router.get('/', auth, async (req, res) => {
  try {
    let q, params;
    if (req.user.role === 'assignee') {
      q = `SELECT o.*, u.name AS assignee_name FROM oneoff_tasks o
           JOIN users u ON u.id = o.assignee_id
           WHERE o.assignee_id = $1 ORDER BY o.current_due`;
      params = [req.user.id];
    } else {
      const { assignee_id, status } = req.query;
      let where = '1=1';
      params = [];
      if (assignee_id) { params.push(assignee_id); where += ` AND o.assignee_id = $${params.length}`; }
      if (status === 'pending') where += ' AND o.done_at IS NULL';
      if (status === 'done')    where += ' AND o.done_at IS NOT NULL';
      q = `SELECT o.*, u.name AS assignee_name FROM oneoff_tasks o
           JOIN users u ON u.id = o.assignee_id
           WHERE ${where} ORDER BY o.done_at NULLS FIRST, o.current_due`;
    }
    const { rows } = await db.query(q, params);
    res.json(rows);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

// POST /api/oneoffs
router.post('/', auth, requireRole('md','admin'), async (req, res) => {
  const { name, assignee_id, due_date, category } = req.body;
  if (!name || !assignee_id || !due_date)
    return res.status(400).json({ error: 'name, assignee_id, due_date required' });
  try {
    const { rows } = await db.query(
      `INSERT INTO oneoff_tasks (name, assignee_id, created_by, category, original_due, current_due)
       VALUES ($1,$2,$3,$4,$5,$5) RETURNING *`,
      [name, assignee_id, req.user.id, category || null, due_date]
    );
    await db.query(
      `INSERT INTO activity_log (actor_id, action, entity, entity_id, detail)
       VALUES ($1,'create_oneoff','oneoff',$2,$3)`,
      [req.user.id, rows[0].id, `Added one-off "${name}" due ${due_date}`]
    );
    res.status(201).json(rows[0]);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

// DELETE /api/oneoffs/:id
router.delete('/:id', auth, requireRole('md','admin'), async (req, res) => {
  try {
    const { rowCount } = await db.query('DELETE FROM oneoff_tasks WHERE id = $1', [req.params.id]);
    if (!rowCount) return res.status(404).json({ error: 'Task not found' });
    res.json({ message: 'Task deleted' });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

// POST /api/oneoffs/:id/done — admin marks done
router.post('/:id/done', auth, requireRole('md','admin'), async (req, res) => {
  try {
    const { rows } = await db.query(
      `UPDATE oneoff_tasks SET done_at = NOW(), done_by = $1
       WHERE id = $2 AND done_at IS NULL RETURNING *`,
      [req.user.id, req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Task not found or already done' });
    await db.query(
      `INSERT INTO activity_log (actor_id, action, entity, entity_id, detail)
       VALUES ($1,'complete_oneoff','oneoff',$2,$3)`,
      [req.user.id, rows[0].id, `Marked "${rows[0].name}" done`]
    );
    res.json(rows[0]);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

// POST /api/oneoffs/:id/revise — admin revises due date
router.post('/:id/revise', auth, requireRole('md','admin'), async (req, res) => {
  const { new_due } = req.body;
  if (!new_due) return res.status(400).json({ error: 'new_due required (YYYY-MM-DD)' });
  try {
    const { rows: cur } = await db.query(
      'SELECT current_due, done_at FROM oneoff_tasks WHERE id = $1', [req.params.id]
    );
    if (!cur[0]) return res.status(404).json({ error: 'Task not found' });
    if (cur[0].done_at) return res.status(400).json({ error: 'Task already completed' });
    if (new Date(new_due) <= new Date(cur[0].current_due))
      return res.status(400).json({ error: 'new_due must be after current due date' });

    const { rows } = await db.query(
      `UPDATE oneoff_tasks SET current_due = $1, revisions = revisions + 1
       WHERE id = $2 RETURNING *`,
      [new_due, req.params.id]
    );
    await db.query(
      `INSERT INTO oneoff_revisions (oneoff_task_id, revised_by, old_due, new_due)
       VALUES ($1,$2,$3,$4)`,
      [req.params.id, req.user.id, cur[0].current_due, new_due]
    );
    await db.query(
      `INSERT INTO activity_log (actor_id, action, entity, entity_id, detail)
       VALUES ($1,'revise_oneoff','oneoff',$2,$3)`,
      [req.user.id, req.params.id, `Revised due date to ${new_due} (revision #${rows[0].revisions})`]
    );
    res.json(rows[0]);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

module.exports = router;
