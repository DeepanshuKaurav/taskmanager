// routes/scores.js
const router = require('express').Router();
const db     = require('../db/pool');
const { auth, requireRole } = require('../middleware/auth');

// GET /api/scores?week_start=YYYY-MM-DD&assignee_id=
// Returns green/yellow/red counts for repeating and one-off tasks in a given week
router.get('/', auth, requireRole('md'), async (req, res) => {
  const { week_start, assignee_id } = req.query;
  if (!week_start) return res.status(400).json({ error: 'week_start required (YYYY-MM-DD)' });

  // week_end = week_start + 6 days
  const ws = new Date(week_start + 'T00:00:00');
  const we = new Date(ws); we.setDate(we.getDate() + 6);
  const weStr = we.toISOString().slice(0, 10);

  try {
    // Get all assignees (or just the requested one)
    let assigneeQ = "SELECT id, name, role_title FROM users WHERE role = 'assignee'";
    const assigneeParams = [];
    if (assignee_id) { assigneeQ += ' AND id = $1'; assigneeParams.push(assignee_id); }
    const { rows: assignees } = await db.query(assigneeQ, assigneeParams);

    const result = [];

    for (const a of assignees) {
      // ── REPEATING SCORES ──
      // Fetch all tasks for assignee; we need completions within the week
      const { rows: tasks } = await db.query(
        'SELECT * FROM tasks WHERE assignee_id = $1', [a.id]
      );
      const { rows: completions } = await db.query(
        `SELECT task_id, due_date, completed_at FROM task_completions
         WHERE due_date BETWEEN $1 AND $2
         AND task_id = ANY($3::uuid[])`,
        [week_start, weStr, tasks.map(t => t.id)]
      );
      const compMap = {};
      completions.forEach(c => { compMap[c.task_id + '_' + c.due_date.toISOString().slice(0,10)] = c.completed_at; });

      // Expand tasks and find occurrences in the week
      const repScores = { G: 0, Y: 0, R: 0 };
      for (const t of tasks) {
        const occ = getOccurrencesInRange(t, ws, we);
        for (const d of occ) {
          const key = t.id + '_' + d.toISOString().slice(0,10);
          const completedAt = compMap[key] || null;
          const score = scoreRep(d, completedAt, we);
          if (score) repScores[score]++;
        }
      }

      // ── ONE-OFF SCORES ──
      const { rows: oneoffs } = await db.query(
        `SELECT * FROM oneoff_tasks WHERE assignee_id = $1
         AND (current_due BETWEEN $2 AND $3
              OR (done_at IS NOT NULL AND done_at::date BETWEEN $2 AND $3))`,
        [a.id, week_start, weStr]
      );
      const ooScores = { G: 0, Y: 0, R: 0 };
      for (const o of oneoffs) {
        const score = scoreOo(o, we);
        if (score) ooScores[score]++;
      }

      result.push({ assignee: a, repeating: repScores, oneoff: ooScores });
    }

    res.json(result);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

function scoreRep(dueDate, completedAt, weekEnd) {
  if (!completedAt) {
    const today = new Date(); today.setHours(0,0,0,0);
    return today > weekEnd ? 'R' : null;
  }
  const comp = new Date(completedAt); comp.setHours(0,0,0,0);
  const due  = new Date(dueDate);     due.setHours(0,0,0,0);
  return comp <= due ? 'G' : 'Y';
}

function scoreOo(task, weekEnd) {
  if (!task.done_at) return null;
  const origDue  = new Date(task.original_due + 'T00:00:00');
  const doneDate = new Date(task.done_at); doneDate.setHours(0,0,0,0);
  const origWeekEnd = new Date(origDue); origWeekEnd.setDate(origWeekEnd.getDate() + (6 - origWeekEnd.getDay()));
  if (doneDate > origWeekEnd) return 'R';
  if (task.revisions === 0)   return 'G';
  if (task.revisions === 1)   return 'Y';
  return 'R';
}

function getOccurrencesInRange(task, from, to) {
  const results = [];
  const start = new Date(task.created_at); start.setHours(0,0,0,0);
  const year  = start.getFullYear();
  const endOfYear = new Date(year, 11, 31);
  const rangeEnd  = to < endOfYear ? to : endOfYear;

  function add(d) {
    if (d >= from && d <= rangeEnd && d >= start) results.push(new Date(d));
  }
  function dim(m) { return new Date(year, m + 1, 0).getDate(); }

  if (task.freq === 'D') {
    const cur = new Date(Math.max(start, from));
    while (cur <= rangeEnd) { add(new Date(cur)); cur.setDate(cur.getDate() + 1); }
  } else if (task.freq === 'W') {
    const dow = task.dow ?? 1;
    const cur = new Date(from); const diff = (dow - cur.getDay() + 7) % 7; cur.setDate(cur.getDate() + diff);
    while (cur <= rangeEnd) { add(new Date(cur)); cur.setDate(cur.getDate() + 7); }
  } else if (task.freq === 'M') {
    const dom = task.dom ?? 1;
    for (let m = from.getMonth(); m <= 11; m++) {
      const d = new Date(year, m, Math.min(dom, dim(m))); add(d);
    }
  } else if (task.freq === 'Q') {
    const qm = task.qm ?? [3,6,9,12];
    const dom = task.dom ?? 15;
    qm.forEach(mo => { const d = new Date(year, mo-1, Math.min(dom, dim(mo-1))); add(d); });
  } else if (task.freq === 'HY' || task.freq === 'Y') {
    const dates = typeof task.dates === 'string' ? JSON.parse(task.dates) : (task.dates ?? []);
    dates.forEach(({ m, d }) => add(new Date(year, m-1, d)));
  }
  return results;
}

module.exports = router;


// ── Activity log ──────────────────────────────────────────────────────────
const activityRouter = require('express').Router();

activityRouter.get('/', auth, requireRole('md','admin'), async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT a.*, u.name AS actor_name FROM activity_log a
       LEFT JOIN users u ON u.id = a.actor_id
       ORDER BY a.created_at DESC LIMIT 100`
    );
    res.json(rows);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

module.exports.activityRouter = activityRouter;
