// Task Manager Frontend — wired to REST API
// All state comes from the server; this file handles UI rendering and API calls.

const API = window.location.origin + '/api';

// ── State ──────────────────────────────────────────────────────────────────
let token = localStorage.getItem('tm_token') || null;
let currentUser = JSON.parse(localStorage.getItem('tm_user') || 'null');
let currentWeekStart = weekStartOf(new Date());
let selectedDayMs = null;
let isCalView = true;
let taskViewMode = 'repeating';
let parsedImportRows = [];

const MNAMES = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const FNAMES = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const DNAMES = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
const DNAMES_FULL = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
const FREQ_LABELS = {D:"Daily",W:"Weekly",M:"Monthly",Q:"Quarterly",HY:"Half-yearly",Y:"Yearly"};
const PILL_CLS = {D:"pill-D",W:"pill-W",M:"pill-M",Q:"pill-Q",HY:"pill-HY",Y:"pill-Y"};
const DOW_MAP = {monday:1,tuesday:2,wednesday:3,thursday:4,friday:5,saturday:6,sunday:0,mon:1,tue:2,wed:3,thu:4,fri:5,sat:6,sun:0};

// ── Utilities ──────────────────────────────────────────────────────────────
function fmtISO(d) { return d.toISOString().slice(0,10); }
function parseDate(s) { if (!s) return null; const d = new Date(s + 'T00:00:00'); return isNaN(d) ? null : d; }
function today0() { const t = new Date(); t.setHours(0,0,0,0); return t; }
function fmtShort(d) { if (!d) return '—'; return `${String(d.getDate()).padStart(2,'0')}-${MNAMES[d.getMonth()]}-${d.getFullYear()}`; }
function fmtDay(d) { return `${DNAMES[d.getDay()]} ${d.getDate()} ${MNAMES[d.getMonth()]}`; }
function sameDay(a, b) { return a.getFullYear()===b.getFullYear() && a.getMonth()===b.getMonth() && a.getDate()===b.getDate(); }
function weekStartOf(d) { const dt = new Date(d); dt.setHours(0,0,0,0); dt.setDate(dt.getDate()-dt.getDay()); return dt; }
function weekEndOf(d) { const we = new Date(weekStartOf(d)); we.setDate(we.getDate()+6); return we; }
function initials(n) { return n.split(' ').map(w=>w[0]).join('').toUpperCase().slice(0,2); }
const AV_COLORS = ["#E6F1FB:#0C447C","#E1F5EE:#085041","#FAEEDA:#633806","#FBEAF0:#72243E","#EEEDFE:#3C3489","#FCEBEB:#791F1F"];
function avColor(i) { const c = AV_COLORS[i % AV_COLORS.length].split(':'); return { bg: c[0], fg: c[1] }; }
function dueLabel(date) {
  const t = today0(); const d = Math.floor((date-t)/86400000);
  if (d<0) return {t:"Overdue",c:"due-past"}; if (d===0) return {t:"Today",c:"due-today"};
  if (d<=3) return {t:"In "+d+"d",c:"due-today"}; return {t:"Upcoming",c:""};
}
function scoreChip(s) {
  if (s==='G') return '<span class="score-g">Green</span>';
  if (s==='Y') return '<span class="score-y">Yellow</span>';
  if (s==='R') return '<span class="score-r">Red</span>';
  return '<span style="font-size:11px;color:#6b6b6b">Pending</span>';
}
function showMsg(elId, txt, ok) {
  const el = document.getElementById(elId);
  if (!el) return;
  el.textContent = txt;
  el.className = ok ? 'msg-ok' : 'msg-err';
  el.style.display = 'block';
  setTimeout(() => el.style.display='none', 4000);
}

// ── API helpers ────────────────────────────────────────────────────────────
async function api(method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer '+token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Server error');
  return data;
}
const GET    = (p)       => api('GET',    p);
const POST   = (p, body) => api('POST',   p, body);
const DELETE = (p)       => api('DELETE', p);

// ── Task expansion (client-side, mirrors server logic) ─────────────────────
function expandTask(task, from, to) {
  const results = [];
  const start = new Date(task.created_at); start.setHours(0,0,0,0);
  const year = start.getFullYear();
  const endOfYear = new Date(year, 11, 31);
  const rangeEnd = to && to < endOfYear ? to : endOfYear;
  function dim(m) { return new Date(year, m+1, 0).getDate(); }
  function add(d) { if ((!from || d >= from) && d <= rangeEnd && d >= start) results.push(new Date(d)); }
  if (task.freq === 'D') {
    const cur = new Date(Math.max(start.getTime(), from ? from.getTime() : 0));
    while (cur <= rangeEnd) { add(new Date(cur)); cur.setDate(cur.getDate()+1); }
  } else if (task.freq === 'W') {
    const dow = task.dow ?? 1;
    const cur = from ? new Date(from) : new Date(start);
    const diff = (dow - cur.getDay() + 7) % 7; cur.setDate(cur.getDate()+diff);
    while (cur <= rangeEnd) { add(new Date(cur)); cur.setDate(cur.getDate()+7); }
  } else if (task.freq === 'M') {
    const dom = task.dom ?? 1;
    for (let m = start.getMonth(); m <= 11; m++) add(new Date(year, m, Math.min(dom, dim(m))));
  } else if (task.freq === 'Q') {
    const qm = task.qm ?? [3,6,9,12];
    const dom = task.dom ?? 15;
    qm.forEach(mo => add(new Date(year, mo-1, Math.min(dom, dim(mo-1)))));
  } else if (task.freq === 'HY' || task.freq === 'Y') {
    const dates = typeof task.dates === 'string' ? JSON.parse(task.dates) : (task.dates ?? []);
    dates.forEach(({m,d}) => add(new Date(year, m-1, d)));
  }
  return results;
}

// ── AUTH ───────────────────────────────────────────────────────────────────
async function doLogin() {
  const username = document.getElementById('li-user').value.trim();
  const password = document.getElementById('li-pass').value;
  document.getElementById('li-err').style.display = 'none';
  try {
    const data = await POST('/auth/login', { username, password });
    token = data.token;
    currentUser = data.user;
    localStorage.setItem('tm_token', token);
    localStorage.setItem('tm_user', JSON.stringify(currentUser));
    route();
  } catch {
    document.getElementById('li-err').style.display = 'block';
  }
}

function logout() {
  token = null; currentUser = null;
  localStorage.removeItem('tm_token'); localStorage.removeItem('tm_user');
  showScreen('login-screen');
}

// ── Routing ────────────────────────────────────────────────────────────────
function showScreen(id) {
  document.getElementById('spinner').style.display = 'none';
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  const el = document.getElementById(id);
  if (el) el.classList.add('active');
}

async function route() {
  if (!token || !currentUser) { showScreen('login-screen'); return; }
  if (currentUser.role === 'assignee') await initAssignee();
  else await initAdmin();
}

// ── ADMIN / MD ─────────────────────────────────────────────────────────────
async function initAdmin() {
  const isMD = currentUser.role === 'md';
  const el = document.getElementById('admin-screen');
  el.innerHTML = `
    <div class="topbar">
      <div class="topbar-left">
        <div class="av" id="adm-av" style="background:#EEEDFE;color:#3C3489;width:28px;height:28px;">${initials(currentUser.name)}</div>
        <div><div style="font-weight:500;font-size:14px">${currentUser.name}</div><div style="font-size:11px;color:#6b6b6b">Task manager <span class="saving" id="saving-dot"></span></div></div>
      </div>
      <div class="topbar-right">
        <span class="role-badge" style="background:${isMD?'#EEEDFE':'#E6F1FB'};color:${isMD?'#3C3489':'#0C447C'}">${isMD?'MD':'Admin'}</span>
        <button class="btn" onclick="showAdminTab('changepw')" style="font-size:12px"><i class="ti ti-lock"></i> Password</button>
        <button class="btn" onclick="logout()" style="font-size:12px"><i class="ti ti-logout"></i> Sign out</button>
      </div>
    </div>
    <div class="tabs" id="adm-tabs">
      <button class="tab active" onclick="showAdminTab('oneoff',this)"><i class="ti ti-list-check"></i> One-off tasks</button>
      <button class="tab" onclick="showAdminTab('tasks',this)">Tasks</button>
      <button class="tab" onclick="showAdminTab('bulk',this)"><i class="ti ti-upload"></i> Bulk import</button>
      <button class="tab" onclick="showAdminTab('assignees',this)">Assignees</button>
      ${isMD ? '<button class="tab" onclick="showAdminTab(\'admins\',this)">Admins</button><button class="tab" onclick="showAdminTab(\'overview\',this)">Overview</button><button class="tab" onclick="showAdminTab(\'scores\',this)"><i class="ti ti-chart-bar"></i> Scores</button>' : ''}
      <button class="tab" onclick="showAdminTab('changepw',this)"><i class="ti ti-lock"></i> Password</button>
    </div>
    <div id="adm-content"></div>`;
  showScreen('admin-screen');
  await showAdminTab('oneoff');
}

async function showAdminTab(name, btn) {
  if (btn) { document.querySelectorAll('#adm-tabs .tab').forEach(t=>t.classList.remove('active')); btn.classList.add('active'); }
  const content = document.getElementById('adm-content');
  content.innerHTML = '<div class="spinner">Loading…</div>';
  try {
    if (name === 'oneoff')    await renderOneoffDashboard(content);
    if (name === 'tasks')     await renderAdminTasks(content);
    if (name === 'bulk')      renderBulkImport(content);
    if (name === 'assignees') await renderAssigneeMgmt(content);
    if (name === 'admins')    await renderAdminMgmt(content);
    if (name === 'overview')  await renderOverview(content);
    if (name === 'scores')    await renderScores(content);
    if (name === 'changepw')  renderChangePw(content, 'admin');
  } catch (err) { content.innerHTML = `<div class="empty-msg">Error: ${err.message}</div>`; }
}

async function renderOneoffDashboard(el) {
  const [tasks, assignees] = await Promise.all([GET('/oneoffs'), GET('/users?role=assignee')]);
  const t0 = today0();
  const total=tasks.length, done=tasks.filter(t=>t.done_at).length, overdue=tasks.filter(t=>!t.done_at&&parseDate(t.current_due)<t0).length;

  let rows = tasks.map(t => {
    const due=parseDate(t.current_due), orig=parseDate(t.original_due);
    const overdue_flag=!t.done_at&&due<t0;
    const score = getOoScore(t);
    return `<tr class="trow${t.done_at?' done-row':''}">
      <td title="${t.name}">${t.name}</td><td>${t.assignee_name||'—'}</td>
      <td style="font-size:11px;color:#6b6b6b">${fmtShort(orig)}</td>
      <td style="font-size:11px${overdue_flag?';color:#A32D2D;font-weight:500':''}">${fmtShort(due)}</td>
      <td style="text-align:center;color:#6b6b6b">${t.revisions||0}</td>
      <td>${t.done_at?'<span class="badge" style="background:#E1F5EE;color:#085041">Done</span>':'<span class="badge" style="background:#f0efe9;color:#444441">Pending</span>'}</td>
      <td>${scoreChip(score)}</td>
      <td style="display:flex;gap:4px">${!t.done_at?`<button class="btn btn-success" style="padding:3px 8px;font-size:11px" onclick="markOoDone('${t.id}')"><i class="ti ti-check"></i></button><button class="btn" style="padding:3px 8px;font-size:11px" onclick="showRevisePanel('${t.id}')"><i class="ti ti-calendar"></i></button>`:''}</td>
    </tr>`;
  }).join('');

  const assigneeOpts = assignees.map(a=>`<option value="${a.id}">${a.name}</option>`).join('');

  el.innerHTML = `
    <div class="stats-row">
      <div class="stat-card"><div class="n">${total}</div><div class="l">Total</div></div>
      <div class="stat-card"><div class="n" style="color:#1D9E75">${done}</div><div class="l">Done</div></div>
      <div class="stat-card"><div class="n">${total-done}</div><div class="l">Pending</div></div>
      <div class="stat-card"><div class="n" style="color:#A32D2D">${overdue}</div><div class="l">Overdue</div></div>
    </div>
    <div class="section" id="revise-panel" style="display:none;border-color:#EF9F27">
      <div class="section-head"><h3 id="revise-title">Revise due date</h3><button class="btn" onclick="hideRevisePanel()">✕</button></div>
      <div class="form-row">
        <div class="fld"><label>New due date</label><input id="revise-date" type="date"></div>
        <button class="btn btn-primary" style="align-self:flex-end" onclick="submitRevise()">Save revision</button>
      </div>
      <div id="revise-msg" style="font-size:12px;display:none"></div>
    </div>
    <div class="section">
      <div class="section-head"><h3>All one-off tasks</h3>
        <div style="display:flex;gap:6px">
          <select onchange="showAdminTab('oneoff')" style="font-size:12px;padding:4px 8px">
            <option>All assignees</option>${assigneeOpts}
          </select>
        </div>
      </div>
      <div class="tbl-wrap"><table><thead><tr><th>Task</th><th>Assignee</th><th>Original due</th><th>Current due</th><th>Revisions</th><th>Status</th><th>Score</th><th></th></tr></thead><tbody>${rows||'<tr><td colspan="8" class="empty-msg">No one-off tasks yet.</td></tr>'}</tbody></table></div>
    </div>`;
}

let reviseTaskId = null;
function showRevisePanel(id) { reviseTaskId=id; document.getElementById('revise-panel').style.display=''; }
function hideRevisePanel() { reviseTaskId=null; document.getElementById('revise-panel').style.display='none'; }
async function markOoDone(id) {
  await POST(`/oneoffs/${id}/done`);
  await showAdminTab('oneoff');
}
async function submitRevise() {
  const d = document.getElementById('revise-date').value;
  if (!d) return;
  try { await POST(`/oneoffs/${reviseTaskId}/revise`, { new_due: d }); hideRevisePanel(); await showAdminTab('oneoff'); }
  catch(e) { showMsg('revise-msg', e.message, false); }
}

function getOoScore(task) {
  if (!task.done_at) return null;
  const origDue=parseDate(task.original_due), doneDate=new Date(task.done_at); doneDate.setHours(0,0,0,0);
  const origWeekEnd=weekEndOf(origDue);
  if (doneDate>origWeekEnd) return 'R';
  if ((task.revisions||0)===0) return 'G';
  if ((task.revisions||0)===1) return 'Y';
  return 'R';
}

async function renderAdminTasks(el) {
  const assignees = await GET('/users?role=assignee');
  const assigneeOpts = assignees.map(a=>`<option value="${a.id}">${a.name}</option>`).join('');
  el.innerHTML = `
    <div style="display:flex;gap:4px;margin-bottom:12px">
      <button class="tab active" id="tt-rep" onclick="switchTaskView('repeating',this)">Repeating tasks</button>
      <button class="tab" id="tt-one" onclick="switchTaskView('oneoff',this)">One-off tasks</button>
    </div>
    <div id="task-add-form"></div>
    <div class="section">
      <div class="section-head"><h3 id="task-list-title">All repeating tasks</h3><span id="task-count" style="font-size:12px;color:#6b6b6b"></span></div>
      <div class="ctrl-row">
        <input type="search" id="ts-search" placeholder="Search…" oninput="filterTaskList()" style="min-width:140px">
        <select id="ts-assignee" onchange="filterTaskList()" style="width:auto"><option value="">All assignees</option>${assigneeOpts}</select>
      </div>
      <div id="task-list-body"></div>
    </div>
    <div id="task-msg" style="font-size:12px;display:none;margin-top:8px"></div>`;
  await switchTaskView('repeating', document.getElementById('tt-rep'));
}

let allAdminTasks = [], allAdminOneoffs = [];
async function switchTaskView(mode, btn) {
  taskViewMode = mode;
  document.querySelectorAll('#adm-content .tab').forEach(t=>t.classList.remove('active'));
  if (btn) btn.classList.add('active');
  const addForm = document.getElementById('task-add-form');
  const listTitle = document.getElementById('task-list-title');
  if (!addForm) return;
  const assignees = await GET('/users?role=assignee');
  const assigneeOpts = assignees.map(a=>`<option value="${a.id}">${a.name}</option>`).join('');
  if (mode === 'repeating') {
    listTitle.textContent = 'All repeating tasks';
    addForm.innerHTML = `<div class="section"><div class="section-head"><h3>Add repeating task</h3></div>
      <div class="form-row">
        <div class="fld" style="flex:2"><label>Task name</label><input id="t-name" type="text"></div>
        <div class="fld"><label>Assignee</label><select id="t-assignee"><option value="">Select…</option>${assigneeOpts}</select></div>
        <div class="fld"><label>Frequency</label><select id="t-freq" onchange="freqChange()"><option value="D">Daily</option><option value="W">Weekly</option><option value="M">Monthly</option><option value="Q">Quarterly</option><option value="HY">Half-yearly</option><option value="Y">Yearly</option></select></div>
      </div>
      <div class="form-row">
        <div class="fld" id="fd-dow" style="display:none"><label>Day of week</label><select id="t-dow"><option value="1">Monday</option><option value="2">Tuesday</option><option value="3">Wednesday</option><option value="4">Thursday</option><option value="5">Friday</option><option value="6">Saturday</option><option value="0">Sunday</option></select></div>
        <div class="fld" id="fd-dom" style="display:none"><label>Day of month</label><input id="t-dom" type="number" min="1" max="28" placeholder="1–28"></div>
        <div class="fld" id="fd-dates" style="display:none;flex:2"><label>Dates (e.g. 15-Jan;30-Jun)</label><input id="t-dates" type="text"></div>
        <div class="fld" id="fd-qm" style="display:none"><label>Quarter months</label><select id="t-qm" multiple style="height:56px"><option value="3" selected>March</option><option value="6" selected>June</option><option value="9" selected>September</option><option value="12" selected>December</option></select></div>
        <div class="fld"><label>Category</label><input id="t-cat" type="text" placeholder="Finance"></div>
        <button class="btn btn-primary" style="align-self:flex-end" onclick="addRepTask()"><i class="ti ti-plus"></i> Add</button>
      </div>
      <div id="add-rep-msg" style="font-size:12px;display:none"></div></div>`;
    allAdminTasks = await GET('/tasks');
    renderRepTaskList();
  } else {
    listTitle.textContent = 'All one-off tasks';
    addForm.innerHTML = `<div class="section"><div class="section-head"><h3>Add one-off task</h3></div>
      <div class="form-row">
        <div class="fld" style="flex:2"><label>Task name</label><input id="oo-name" type="text"></div>
        <div class="fld"><label>Assignee</label><select id="oo-assignee"><option value="">Select…</option>${assigneeOpts}</select></div>
        <div class="fld"><label>Due date</label><input id="oo-due" type="date"></div>
        <div class="fld"><label>Category</label><input id="oo-cat" type="text" placeholder="Compliance"></div>
        <button class="btn btn-primary" style="align-self:flex-end" onclick="addOOTask()"><i class="ti ti-plus"></i> Add</button>
      </div>
      <div id="add-oo-msg" style="font-size:12px;display:none"></div></div>`;
    allAdminOneoffs = await GET('/oneoffs');
    renderOOTaskList();
  }
}

function freqChange() {
  const f = document.getElementById('t-freq')?.value;
  if (!f) return;
  document.getElementById('fd-dow').style.display = f==='W' ? '' : 'none';
  document.getElementById('fd-dom').style.display = (f==='M'||f==='Q') ? '' : 'none';
  document.getElementById('fd-dates').style.display = (f==='HY'||f==='Y') ? '' : 'none';
  document.getElementById('fd-qm').style.display = f==='Q' ? '' : 'none';
}

function renderRepTaskList() {
  const srch = (document.getElementById('ts-search')?.value||'').toLowerCase();
  const fa   = document.getElementById('ts-assignee')?.value||'';
  const tasks = allAdminTasks.filter(t =>
    (!srch || t.name.toLowerCase().includes(srch)) &&
    (!fa   || t.assignee_id === fa)
  );
  document.getElementById('task-count').textContent = allAdminTasks.length + ' repeating tasks';
  const body = document.getElementById('task-list-body');
  if (!tasks.length) { body.innerHTML='<div class="empty-msg">No repeating tasks yet.</div>'; return; }
  body.innerHTML = `<div class="tbl-wrap"><table><thead><tr><th>Task</th><th>Assignee</th><th>Category</th><th>Freq.</th><th>Occ. left</th><th></th></tr></thead><tbody>
    ${tasks.map(t=>`<tr class="trow"><td title="${t.name}">${t.name}</td><td>${t.assignee_name||'—'}</td><td style="color:#6b6b6b">${t.category||'—'}</td><td><span class="badge f-${t.freq}">${FREQ_LABELS[t.freq]}</span></td><td style="color:#6b6b6b">${expandTask(t).length}</td><td><button class="btn btn-danger" style="padding:3px 7px;font-size:11px" onclick="deleteRepTask('${t.id}')"><i class="ti ti-trash"></i></button></td></tr>`).join('')}
  </tbody></table></div>`;
}
function renderOOTaskList() {
  const t0 = today0();
  const body = document.getElementById('task-list-body');
  document.getElementById('task-count').textContent = allAdminOneoffs.length + ' one-off tasks';
  if (!allAdminOneoffs.length) { body.innerHTML='<div class="empty-msg">No one-off tasks yet.</div>'; return; }
  body.innerHTML = `<div class="tbl-wrap"><table><thead><tr><th>Task</th><th>Assignee</th><th>Category</th><th>Original due</th><th>Current due</th><th>Rev.</th><th>Status</th><th>Score</th><th></th></tr></thead><tbody>
    ${allAdminOneoffs.map(t=>{
      const due=parseDate(t.current_due), od=!t.done_at&&due<t0;
      return`<tr class="trow${t.done_at?' done-row':''}"><td title="${t.name}">${t.name}</td><td>${t.assignee_name||'—'}</td><td style="color:#6b6b6b">${t.category||'—'}</td><td style="font-size:11px;color:#6b6b6b">${fmtShort(parseDate(t.original_due))}</td><td style="font-size:11px${od?';color:#A32D2D;font-weight:500':''}">${fmtShort(due)}</td><td style="text-align:center;color:#6b6b6b">${t.revisions||0}</td><td>${t.done_at?'<span class="badge" style="background:#E1F5EE;color:#085041">Done</span>':'<span class="badge" style="background:#f0efe9;color:#444441">Pending</span>'}</td><td>${scoreChip(getOoScore(t))}</td><td><button class="btn btn-danger" style="padding:3px 7px;font-size:11px" onclick="deleteOOTask('${t.id}')"><i class="ti ti-trash"></i></button></td></tr>`;
    }).join('')}
  </tbody></table></div>`;
}
function filterTaskList() { taskViewMode==='repeating' ? renderRepTaskList() : renderOOTaskList(); }

function parseDateStr(s) {
  const out=[];
  String(s).split(';').forEach(part=>{
    const p=part.trim(),m1=p.match(/^(\d{1,2})[-\/]([A-Za-z]+)$/),m2=p.match(/^([A-Za-z]+)[-\/](\d{1,2})$/);
    if(m1){const mi=MNAMES.findIndex(x=>x.toLowerCase()===m1[2].toLowerCase().slice(0,3));if(mi>=0)out.push({m:mi+1,d:parseInt(m1[1])});}
    else if(m2){const mi=MNAMES.findIndex(x=>x.toLowerCase()===m2[1].toLowerCase().slice(0,3));if(mi>=0)out.push({m:mi+1,d:parseInt(m2[2])});}
  });return out;
}

async function addRepTask() {
  const name=document.getElementById('t-name')?.value.trim();
  const assignee_id=document.getElementById('t-assignee')?.value;
  const freq=document.getElementById('t-freq')?.value;
  const cat=document.getElementById('t-cat')?.value.trim();
  if (!name||!assignee_id) return showMsg('add-rep-msg','Name and assignee required.',false);
  const body={name,assignee_id,freq,category:cat};
  if(freq==='W')body.dow=parseInt(document.getElementById('t-dow').value);
  if(freq==='M')body.dom=parseInt(document.getElementById('t-dom').value)||1;
  if(freq==='Q'){body.dom=parseInt(document.getElementById('t-dom').value)||15;body.qm=[...document.getElementById('t-qm').selectedOptions].map(o=>parseInt(o.value));}
  if(freq==='HY'||freq==='Y'){body.dates=parseDateStr(document.getElementById('t-dates').value);if(!body.dates.length)return showMsg('add-rep-msg','Enter valid dates e.g. 15-Jan.',false);}
  try { await POST('/tasks', body); showMsg('add-rep-msg','Task added!',true); allAdminTasks=await GET('/tasks'); renderRepTaskList(); } catch(e){showMsg('add-rep-msg',e.message,false);}
}
async function addOOTask() {
  const name=document.getElementById('oo-name')?.value.trim();
  const assignee_id=document.getElementById('oo-assignee')?.value;
  const due_date=document.getElementById('oo-due')?.value;
  const category=document.getElementById('oo-cat')?.value.trim();
  if(!name||!assignee_id||!due_date)return showMsg('add-oo-msg','Name, assignee and due date required.',false);
  try { await POST('/oneoffs',{name,assignee_id,due_date,category}); showMsg('add-oo-msg','One-off task added!',true); allAdminOneoffs=await GET('/oneoffs'); renderOOTaskList(); } catch(e){showMsg('add-oo-msg',e.message,false);}
}
async function deleteRepTask(id){await DELETE('/tasks/'+id);allAdminTasks=await GET('/tasks');renderRepTaskList();}
async function deleteOOTask(id){await DELETE('/oneoffs/'+id);allAdminOneoffs=await GET('/oneoffs');renderOOTaskList();}

async function renderAssigneeMgmt(el) {
  const users = await GET('/users?role=assignee');
  el.innerHTML = `<div class="section"><div class="section-head"><h3>Add assignee</h3></div>
    <div class="form-row">
      <div class="fld"><label>Full name</label><input id="a-name" type="text"></div>
      <div class="fld"><label>Username</label><input id="a-user" type="text" autocomplete="off"></div>
      <div class="fld"><label>Password</label><input id="a-pass" type="password" autocomplete="new-password"></div>
      <div class="fld"><label>Role / title</label><input id="a-role-title" type="text" placeholder="e.g. Accountant"></div>
      <button class="btn btn-primary" style="align-self:flex-end" onclick="addUser('assignee')"><i class="ti ti-user-plus"></i> Add</button>
    </div>
    <div id="add-user-msg" style="font-size:12px;display:none"></div>
    </div>
    <div class="section">
      <div class="section-head"><h3>Assignees</h3><span style="font-size:12px;color:#6b6b6b">${users.length} assignees</span></div>
      <div class="user-grid">${users.map((u,i)=>{const c=avColor(i);const tc=0;return`<div class="user-card"><div class="av" style="width:34px;height:34px;flex-shrink:0;background:${c.bg};color:${c.fg}">${initials(u.name)}</div><div class="info"><div class="nm">${u.name}</div><div class="rl">${u.role_title||'Assignee'} · @${u.username}</div></div><button class="btn btn-danger" style="padding:4px 7px;font-size:11px" onclick="deleteUser('${u.id}','assignees')"><i class="ti ti-trash"></i></button></div>`;}).join('')||'<div style="color:#6b6b6b;font-size:12px">No assignees yet.</div>'}</div>
    </div>`;
}
async function renderAdminMgmt(el) {
  const users = await GET('/users?role=admin');
  el.innerHTML = `<div class="section"><div class="section-head"><h3>Add admin</h3></div>
    <div class="form-row">
      <div class="fld"><label>Full name</label><input id="adm-name" type="text"></div>
      <div class="fld"><label>Username</label><input id="adm-user" type="text" autocomplete="off"></div>
      <div class="fld"><label>Password</label><input id="adm-pass" type="password" autocomplete="new-password"></div>
      <button class="btn btn-primary" style="align-self:flex-end" onclick="addUser('admin')"><i class="ti ti-shield-plus"></i> Add</button>
    </div>
    <div id="add-admin-msg" style="font-size:12px;display:none"></div></div>
    <div class="section">
      <div class="section-head"><h3>Admins</h3><span style="font-size:12px;color:#6b6b6b">${users.length} admins</span></div>
      <div class="user-grid">${users.map((u,i)=>{const c=avColor(i+3);return`<div class="user-card"><div class="av" style="width:34px;height:34px;flex-shrink:0;background:${c.bg};color:${c.fg}">${initials(u.name)}</div><div class="info"><div class="nm">${u.name}</div><div class="rl">Admin · @${u.username}</div></div><button class="btn btn-danger" style="padding:4px 7px;font-size:11px" onclick="deleteUser('${u.id}','admins')"><i class="ti ti-trash"></i></button></div>`;}).join('')||'<div style="color:#6b6b6b;font-size:12px">No admins yet.</div>'}</div>
    </div>`;
}

async function addUser(role) {
  const prefix = role==='admin'?'adm':'a';
  const name=document.getElementById(prefix+'-name')?.value.trim();
  const username=document.getElementById(prefix+'-user')?.value.trim();
  const password=document.getElementById(prefix+'-pass')?.value;
  const role_title=role==='assignee'?document.getElementById('a-role-title')?.value.trim():null;
  const msgId=role==='admin'?'add-admin-msg':'add-user-msg';
  if(!name||!username||!password)return showMsg(msgId,'All fields required.',false);
  try { await POST('/users',{name,username,password,role,role_title}); showMsg(msgId,`${role} added!`,true); await showAdminTab(role==='admin'?'admins':'assignees'); }
  catch(e){showMsg(msgId,e.message,false);}
}
async function deleteUser(id, tab) { await DELETE('/users/'+id); await showAdminTab(tab); }

async function renderOverview(el) {
  const [tasks, users, completions, activity] = await Promise.all([
    GET('/tasks'), GET('/users?role=assignee'), GET('/tasks/completions'), GET('/activity')
  ]);
  const assignees=users;
  el.innerHTML = `<div class="stats-row">
    <div class="stat-card"><div class="n">${assignees.length}</div><div class="l">Assignees</div></div>
    <div class="stat-card"><div class="n">${tasks.length}</div><div class="l">Task types</div></div>
    <div class="stat-card"><div class="n">${completions.length}</div><div class="l">Completed</div></div>
  </div>
  <div class="section"><div class="section-head"><h3>Recent activity</h3></div>
    ${activity.slice(0,15).map(a=>`<div style="padding:4px 0;border-bottom:0.5px solid rgba(0,0,0,0.1);font-size:12px">${a.detail} <span style="color:#6b6b6b">&nbsp;·&nbsp; ${new Date(a.created_at).toLocaleString()}</span></div>`).join('')||'<div class="empty-msg">No activity.</div>'}
  </div>`;
}

async function renderScores(el) {
  const weeks = buildWeekList();
  const curW = fmtISO(weekStartOf(today0()));
  el.innerHTML = `<div class="section">
    <div class="section-head"><h3>Weekly scorecard</h3>
      <div style="display:flex;gap:6px">
        <select id="score-week" onchange="loadScores()" style="font-size:12px;padding:4px 8px">
          ${weeks.map(w=>`<option value="${fmtISO(w)}"${fmtISO(w)===curW?' selected':''}>${fmtShort(w)} – ${fmtShort(weekEndOf(w))}</option>`).join('')}
        </select>
      </div>
    </div>
    <div id="score-board"><div class="empty-msg">Select a week above.</div></div>
  </div>`;
  await loadScores();
}

async function loadScores() {
  const week = document.getElementById('score-week')?.value; if(!week) return;
  const board = document.getElementById('score-board');
  board.innerHTML = '<div class="spinner">Loading…</div>';
  try {
    const data = await GET('/scores?week_start='+week);
    if (!data.length){board.innerHTML='<div class="empty-msg">No assignees.</div>';return;}
    function bar(g,y,r,tot){if(!tot)return'<div style="font-size:11px;color:#6b6b6b">No tasks this week</div>';return`<div class="score-bar"><div class="dot-g" style="flex:${g||0.001}"></div><div class="dot-y" style="flex:${y||0.001}"></div><div class="dot-r" style="flex:${r||0.001}"></div></div>`;}
    const pct=(v,t)=>t?Math.round(v/t*100)+'%':'—';
    board.innerHTML=data.map((d,i)=>{
      const col=avColor(i);const r=d.repeating,o=d.oneoff;const rT=r.G+r.Y+r.R,oT=o.G+o.Y+o.R;
      return`<div style="border:0.5px solid rgba(0,0,0,0.12);border-radius:12px;padding:12px;margin-bottom:10px">
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px"><div class="av" style="background:${col.bg};color:${col.fg};width:28px;height:28px">${initials(d.assignee.name)}</div><div><div style="font-size:13px;font-weight:500">${d.assignee.name}</div><div style="font-size:11px;color:#6b6b6b">${d.assignee.role_title||'Assignee'}</div></div></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
          <div style="background:#f7f7f5;border-radius:8px;padding:10px"><div style="font-size:11px;font-weight:500;color:#6b6b6b;margin-bottom:6px">Repeating (${rT})</div>${bar(r.G,r.Y,r.R,rT)}<div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap"><span class="score-g">${pct(r.G,rT)} green</span><span class="score-y">${pct(r.Y,rT)} yellow</span><span class="score-r">${pct(r.R,rT)} red</span></div></div>
          <div style="background:#f7f7f5;border-radius:8px;padding:10px"><div style="font-size:11px;font-weight:500;color:#633806;margin-bottom:6px"><i class="ti ti-star"></i> One-off (${oT})</div>${bar(o.G,o.Y,o.R,oT)}<div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap"><span class="score-g">${pct(o.G,oT)} green</span><span class="score-y">${pct(o.Y,oT)} yellow</span><span class="score-r">${pct(o.R,oT)} red</span></div></div>
        </div></div>`;
    }).join('');
  } catch(e){board.innerHTML=`<div class="empty-msg">Error: ${e.message}</div>`;}
}

function buildWeekList() {
  const year=new Date().getFullYear(),weeks=[],cur=new Date(year,0,1);
  cur.setDate(cur.getDate()-cur.getDay());
  while(cur.getFullYear()<=year){weeks.push(new Date(cur));cur.setDate(cur.getDate()+7);}
  return weeks;
}

function renderBulkImport(el) {
  el.innerHTML = `<div class="section">
    <div class="section-head"><h3>Upload Excel template</h3></div>
    <p style="font-size:11px;color:#6b6b6b;margin-bottom:10px;line-height:1.6">Upload task_import_template.xlsx. Tasks schedule from today. Columns: A=Task Name · B=Assignee Username · C=Frequency · D=Day/Date · E=Category</p>
    <div class="upload-zone" onclick="document.getElementById('xl-file').click()" ondragover="event.preventDefault()" ondrop="handleDrop(event)">
      <input type="file" id="xl-file" accept=".xlsx,.xls" onchange="handleXLFile(this.files[0])">
      <i class="ti ti-file-upload" style="font-size:26px;color:#6b6b6b;display:block;margin-bottom:6px"></i>
      <div style="font-size:13px;font-weight:500">Click to upload or drag & drop</div>
      <div style="font-size:12px;color:#6b6b6b;margin-top:3px">task_import_template.xlsx</div>
    </div>
    <div id="bulk-status" style="display:none;margin-top:12px">
      <div style="font-size:12px;font-weight:500;color:#6b6b6b;margin-bottom:6px" id="bulk-title"></div>
      <div style="margin-bottom:10px"><label style="font-size:11px;color:#6b6b6b;display:block;margin-bottom:4px">Override assignee (optional)</label>
        <select id="bulk-override" style="padding:6px 8px;font-size:12px"><option value="">Use assignee from file (column B)</option></select>
      </div>
      <div id="bulk-preview" style="border:0.5px solid rgba(0,0,0,0.12);border-radius:8px;padding:8px;max-height:200px;overflow-y:auto"></div>
      <div style="display:flex;gap:8px;margin-top:10px">
        <button class="btn btn-primary" onclick="commitBulk()"><i class="ti ti-check"></i> Import valid tasks</button>
        <span id="bulk-count" style="font-size:12px;color:#6b6b6b;align-self:center"></span>
      </div>
    </div>
    <div id="bulk-result" style="display:none;margin-top:8px"></div>
  </div>`;
  GET('/users?role=assignee').then(users => {
    const sel=document.getElementById('bulk-override');
    if(sel)users.forEach(u=>{const o=document.createElement('option');o.value=u.username;o.textContent=u.name;sel.appendChild(o);});
  });
}
function handleDrop(e){e.preventDefault();const f=e.dataTransfer.files[0];if(f)handleXLFile(f);}
function handleXLFile(file){
  if(!file)return;
  const reader=new FileReader();
  reader.onload=function(e){
    try{
      const wb=XLSX.read(new Uint8Array(e.target.result),{type:'array'});
      const ws=wb.Sheets[wb.SheetNames.find(n=>n.toLowerCase().includes('task'))||wb.SheetNames[0]];
      const raw=XLSX.utils.sheet_to_json(ws,{header:1,defval:''});
      let hdr=-1;for(let i=0;i<Math.min(raw.length,15);i++){if(raw[i].some(c=>String(c).toLowerCase().includes('task name'))){hdr=i;break;}}
      if(hdr===-1){showBulkResult('Cannot find header row.','fail');return;}
      parsedImportRows=raw.slice(hdr+1).filter(r=>r.some(c=>String(c).trim())).map(r=>parseXLRow(r)).filter(r=>!r.skip);
      document.getElementById('bulk-title').textContent=parsedImportRows.filter(r=>r.ok).length+' valid · '+parsedImportRows.filter(r=>!r.ok).length+' errors';
      document.getElementById('bulk-count').textContent='Will import '+parsedImportRows.filter(r=>r.ok).length+' tasks';
      document.getElementById('bulk-preview').innerHTML=parsedImportRows.map(r=>r.ok
        ?`<div style="display:flex;align-items:center;gap:6px;padding:4px 0;border-bottom:0.5px solid rgba(0,0,0,0.08);font-size:12px"><i class="ti ti-check" style="color:#1D9E75"></i><span style="flex:1">${r.task.name}</span><span class="badge f-${r.task.freq}">${FREQ_LABELS[r.task.freq]}</span></div>`
        :`<div style="display:flex;align-items:center;gap:6px;padding:4px 0;border-bottom:0.5px solid rgba(0,0,0,0.08);font-size:12px"><i class="ti ti-x" style="color:#E24B4A"></i><span style="flex:1;color:#6b6b6b">${r.name||'(blank)'}</span><span style="color:#E24B4A;font-size:11px">${r.err}</span></div>`
      ).join('');
      document.getElementById('bulk-status').style.display='';
    }catch(err){showBulkResult('Error reading file: '+err.message,'fail');}
  };
  reader.readAsArrayBuffer(file);
}
function parseXLRow(row){
  const name=String(row[0]||'').trim(),username=String(row[1]||'').trim(),freq=String(row[2]||'').trim().toUpperCase(),daydate=String(row[3]||'').trim(),cat=String(row[4]||'').trim();
  if(!name)return{ok:false,skip:true};if(!FREQ_LABELS[freq])return{ok:false,err:'Unknown freq',name};
  const task={name,freq,category:cat,username};
  if(freq==='W'){const d=DOW_MAP[daydate.toLowerCase()];if(d===undefined)return{ok:false,err:'Invalid day',name};task.dow=d;}
  else if(freq==='M'){const d=parseInt(daydate);if(!d||d<1||d>28)return{ok:false,err:'Day 1–28',name};task.dom=d;}
  else if(freq==='Q'){task.dom=parseInt(daydate)||15;task.qm=[3,6,9,12];}
  else if(freq==='HY'||freq==='Y'){if(!daydate)return{ok:false,err:'Dates required',name};const dates=parseDateStr(daydate);if(!dates.length)return{ok:false,err:'Bad dates',name};task.dates=dates;}
  return{ok:true,task};
}
async function commitBulk(){
  const override=document.getElementById('bulk-override').value;
  let imported=0;
  for(const r of parsedImportRows.filter(x=>x.ok)){
    const uname=override||r.task.username;
    const users=await GET('/users?role=assignee');
    const assignee=users.find(a=>a.username===uname);
    if(!assignee)continue;
    try{await POST('/tasks',{...r.task,assignee_id:assignee.id});imported++;}catch(e){}
  }
  showBulkResult(imported+' tasks imported from today!','ok');
  document.getElementById('bulk-status').style.display='none';
}
function showBulkResult(msg,type){const el=document.getElementById('bulk-result');el.innerHTML=`<div class="${type==='ok'?'import-ok':'import-fail'}">${msg}</div>`;el.style.display='';if(type==='ok')setTimeout(()=>el.style.display='none',5000);}

function renderChangePw(el, ctx) {
  el.innerHTML = `<div class="section" style="max-width:340px">
    <div class="section-head"><h3>Change password</h3></div>
    <div class="field"><label>Current password</label><input id="pw-cur" type="password"></div>
    <div class="field"><label>New password</label><input id="pw-new" type="password"></div>
    <div class="field"><label>Confirm new password</label><input id="pw-conf" type="password"></div>
    <div id="pw-msg" style="font-size:12px;display:none"></div>
    <button class="btn btn-primary" onclick="doChangePw()">Update password</button>
  </div>`;
}
async function doChangePw(){
  const cur=document.getElementById('pw-cur')?.value;
  const nw=document.getElementById('pw-new')?.value;
  const conf=document.getElementById('pw-conf')?.value;
  if(nw!==conf)return showMsg('pw-msg','Passwords do not match.',false);
  if((nw||'').length<4)return showMsg('pw-msg','Min 4 characters.',false);
  try{await POST('/auth/change-password',{currentPassword:cur,newPassword:nw});showMsg('pw-msg','Password updated!',true);}
  catch(e){showMsg('pw-msg',e.message,false);}
}

// ── ASSIGNEE VIEW ──────────────────────────────────────────────────────────
let myTasks = [], myOOTasks = [], myCompletions = [];

async function initAssignee() {
  const el = document.getElementById('assignee-screen');
  const col = avColor(0);
  el.innerHTML = `
    <div class="topbar">
      <div class="topbar-left">
        <div class="av" style="background:${col.bg};color:${col.fg};width:28px;height:28px">${initials(currentUser.name)}</div>
        <div><div style="font-weight:500;font-size:14px">${currentUser.name}</div><div style="font-size:11px;color:#6b6b6b">${currentUser.role_title||'Assignee'}</div></div>
      </div>
      <div class="topbar-right">
        <span class="role-badge">Assignee</span>
        <button class="btn" id="view-btn" onclick="toggleAssigneeView()" style="font-size:12px"><i class="ti ti-list"></i> List view</button>
        <button class="btn" onclick="showChangePwSection()" style="font-size:12px"><i class="ti ti-lock"></i> Password</button>
        <button class="btn" onclick="logout()" style="font-size:12px"><i class="ti ti-logout"></i> Sign out</button>
      </div>
    </div>
    <div class="stats-row" id="a-stats"></div>
    <div class="week-nav">
      <div style="display:flex;align-items:center;gap:6px">
        <button class="btn" onclick="navWeek(-1)" style="padding:5px 9px"><i class="ti ti-chevron-left"></i></button>
        <span class="week-label" id="week-lbl"></span>
        <button class="btn" onclick="navWeek(1)" style="padding:5px 9px"><i class="ti ti-chevron-right"></i></button>
      </div>
      <button onclick="goThisWeek()" style="font-size:12px;padding:4px 10px;border:0.5px solid rgba(0,0,0,0.15);border-radius:99px;background:#fff;color:#6b6b6b;cursor:pointer">This week</button>
      <div id="oo-banner" style="display:none" class="oo-week-banner"><i class="ti ti-star" style="color:#EF9F27"></i> <span id="oo-banner-txt"></span> one-off task(s) due this week</div>
    </div>
    <div id="cal-view"><div class="week-grid" id="week-grid"></div><div id="day-panel"></div></div>
    <div id="list-view" style="display:none"><div class="section"><div id="list-filter-row" style="margin-bottom:10px"><select id="as-filter" onchange="renderListView()" style="font-size:12px;padding:5px 8px"><option value="">All tasks</option><option value="rep">Repeating only</option><option value="oo">One-off only</option><option value="pending">Pending only</option><option value="done">Done only</option></select></div><div id="list-content"></div></div></div>
    <div id="pw-section" style="display:none"><div class="section" style="max-width:340px"><div class="section-head"><h3>Change password</h3><button class="btn" onclick="closePwSection()">✕</button></div><div class="field"><label>Current password</label><input id="a-pw-cur" type="password"></div><div class="field"><label>New password</label><input id="a-pw-new" type="password"></div><div class="field"><label>Confirm</label><input id="a-pw-conf" type="password"></div><div id="a-pw-msg" style="font-size:12px;display:none"></div><button class="btn btn-primary" onclick="doAssigneePw()">Update</button></div></div>`;
  showScreen('assignee-screen');
  await loadAssigneeData();
}

async function loadAssigneeData() {
  const ws = weekStartOf(currentWeekStart);
  const we = weekEndOf(ws);
  [myTasks, myOOTasks, myCompletions] = await Promise.all([
    GET('/tasks'),
    GET('/oneoffs'),
    GET('/tasks/completions?from='+fmtISO(ws)+'&to='+fmtISO(we))
  ]);
  renderAssigneeStats();
  renderWeekView();
}

function renderAssigneeStats() {
  const allRows = myTasks.flatMap(t => expandTask(t));
  const compSet = new Set(myCompletions.map(c => c.task_id+'_'+c.due_date.slice(0,10)));
  const done = allRows.filter(d => compSet.has(myTasks.find(t=>expandTask(t).some(r=>sameDay(r,d)))?.id+'_'+fmtISO(d))).length;
  const t0 = today0();
  const overdue = allRows.filter(d => d<t0 && !compSet.has(myTasks.find(t=>expandTask(t).some(r=>sameDay(r,d)))?.id+'_'+fmtISO(d))).length;
  const ooPending = myOOTasks.filter(t=>!t.done_at).length;
  const ooOverdue = myOOTasks.filter(t=>!t.done_at&&parseDate(t.current_due)<t0).length;
  document.getElementById('a-stats').innerHTML = `
    <div class="stat-card"><div class="n">${allRows.length}</div><div class="l">Rep. occurrences</div></div>
    <div class="stat-card"><div class="n" style="color:#1D9E75">${done}</div><div class="l">Rep. completed</div></div>
    <div class="stat-card"><div class="n" style="color:#A32D2D">${overdue}</div><div class="l">Rep. overdue</div></div>
    <div class="stat-card"><div class="n" style="color:#633806">${ooPending}</div><div class="l">One-off pending</div></div>
    <div class="stat-card"><div class="n" style="color:#A32D2D">${ooOverdue}</div><div class="l">One-off overdue</div></div>`;
}

function renderWeekView() {
  const ws = weekStartOf(currentWeekStart); const we = weekEndOf(ws);
  const weLbl = `${MNAMES[ws.getMonth()]} ${ws.getDate()} – ${MNAMES[we.getMonth()]} ${we.getDate()}, ${ws.getFullYear()}`;
  document.getElementById('week-lbl').textContent = weLbl;
  const t0 = today0();
  const compMap = {};
  myCompletions.forEach(c => { compMap[c.task_id+'_'+c.due_date.slice(0,10)] = true; });
  const ooThisWeek = myOOTasks.filter(t => { const d=parseDate(t.current_due); return d&&d>=ws&&d<=we; });
  const ooBanner = document.getElementById('oo-banner');
  if (ooThisWeek.length) { ooBanner.style.display=''; document.getElementById('oo-banner-txt').textContent=ooThisWeek.length; }
  else ooBanner.style.display='none';

  const days=[]; for(let i=0;i<7;i++){const d=new Date(ws);d.setDate(d.getDate()+i);days.push(d);}
  const grid = document.getElementById('week-grid');
  grid.innerHTML = days.map(day=>{
    const isToday=sameDay(day,t0), isSel=selectedDayMs&&day.getTime()===selectedDayMs;
    const repOcc = myTasks.flatMap(t=>expandTask(t).filter(d=>sameDay(d,day)).map(d=>({task:t,date:d,key:t.id+'_'+fmtISO(d),done:!!compMap[t.id+'_'+fmtISO(d)]})));
    const ooOcc = myOOTasks.filter(t=>{ const d=parseDate(t.current_due); return d&&sameDay(d,day); }).map(t=>({task:t,date:parseDate(t.current_due),isOO:true,done:!!t.done_at}));
    const all=[...ooOcc,...repOcc]; const done=all.filter(x=>x.done).length;
    const MAX=4; let pills='';
    ooOcc.slice(0,2).forEach(x=>{pills+=`<span class="wpill oo-wpill${x.done?' done':''}" title="${x.task.name}"><i class="ti ti-star" style="font-size:10px"></i> ${x.task.name}</span>`;});
    repOcc.slice(0,MAX-Math.min(ooOcc.length,2)).forEach(x=>{pills+=`<span class="wpill ${PILL_CLS[x.task.freq]}${x.done?' done':''}" title="${x.task.name}">${x.task.name}</span>`;});
    const rem=all.length-MAX; if(rem>0)pills+=`<span style="font-size:10px;color:#6b6b6b;padding:1px 2px;display:block">+${rem} more</span>`;
    const ooInd=ooOcc.length?`<span style="font-size:10px;background:#FAEEDA;color:#633806;border:0.5px solid #EF9F27;border-radius:3px;padding:1px 4px;margin-left:3px"><i class="ti ti-star" style="font-size:9px"></i>${ooOcc.length}</span>`:'';
    const bar=all.length?`<div style="position:absolute;bottom:0;left:0;right:0;height:2px;background:#e0e0e0"><div style="height:100%;background:#1D9E75;width:${Math.round(done/all.length*100)}%"></div></div>`:'';
    return`<div class="week-day-col${isSel?' selected':''}" onclick="clickDay(${day.getTime()})"><div class="wday-hdr${isToday?' today-hdr':''}"><div class="dow">${DNAMES[day.getDay()]}${ooInd}</div><div class="dom">${day.getDate()}</div></div><div class="wday-body" style="position:relative;padding-bottom:6px">${pills}${bar}</div></div>`;
  }).join('');
  renderDayPanel();
  if (!isCalView) renderListView();
}

function clickDay(ms) { selectedDayMs=selectedDayMs===ms?null:ms; renderWeekView(); }

function renderDayPanel() {
  const panel = document.getElementById('day-panel'); if (!panel) return;
  if (!selectedDayMs) { panel.style.display='none'; return; }
  const day = new Date(selectedDayMs);
  const compMap={}; myCompletions.forEach(c=>{compMap[c.task_id+'_'+c.due_date.slice(0,10)]=true;});
  const repOcc=myTasks.flatMap(t=>expandTask(t).filter(d=>sameDay(d,day)).map(d=>({task:t,date:d,key:t.id+'_'+fmtISO(d),done:!!compMap[t.id+'_'+fmtISO(d)]})));
  const ooOcc=myOOTasks.filter(t=>{const d=parseDate(t.current_due);return d&&sameDay(d,day);}).map(t=>({task:t,done:!!t.done_at,isOO:true}));
  const all=[...ooOcc,...repOcc]; const done=all.filter(x=>x.done).length;
  const label=`${DNAMES_FULL[day.getDay()]}, ${day.getDate()} ${MNAMES[day.getMonth()]} ${day.getFullYear()}`;
  let rows='';
  if(ooOcc.length){
    rows+=`<div style="font-size:11px;font-weight:500;color:#633806;background:#FAEEDA30;border:0.5px solid rgba(239,159,39,0.3);border-radius:8px;padding:5px 8px;margin-bottom:8px"><i class="ti ti-star" style="color:#EF9F27"></i> One-off tasks due today</div>`;
    ooOcc.forEach(x=>{rows+=`<div class="day-task-row oo-task"><span style="display:flex;align-items:center;justify-content:center;width:14px;height:14px;background:#FAEEDA;border:0.5px solid #EF9F27;border-radius:3px;flex-shrink:0"><i class="ti ti-star" style="font-size:10px;color:#EF9F27"></i></span><span class="badge f-ONE" style="flex-shrink:0">One-off</span><span style="flex:1;font-size:13px${x.done?';text-decoration:line-through;opacity:0.5':''}">${x.task.name}</span>${!x.done?`<button class="btn" style="font-size:11px;padding:3px 8px;flex-shrink:0;background:#FAEEDA;border-color:#EF9F27;color:#633806">Contact admin to mark done</button>`:'<span class="score-g" style="flex-shrink:0">Done</span>'}</div>`;});
  }
  if(repOcc.length){
    if(ooOcc.length)rows+=`<div style="font-size:11px;font-weight:500;color:#6b6b6b;margin:10px 0 6px">Repeating tasks</div>`;
    repOcc.forEach(x=>{rows+=`<div class="day-task-row"><input type="checkbox" class="cb" ${x.done?'checked':''} onchange="toggleRep('${x.key}','${x.task.id}','${fmtISO(x.date)}',this)"><span class="badge ${PILL_CLS[x.task.freq]||'f-D'}" style="flex-shrink:0">${FREQ_LABELS[x.task.freq]}</span><span style="flex:1;font-size:13px${x.done?';text-decoration:line-through;opacity:0.5':''}">${x.task.name}</span>${x.task.category?`<span style="font-size:11px;color:#6b6b6b">${x.task.category}</span>`:''}</div>`;});
  }
  if(!all.length)rows='<div style="font-size:12px;color:#6b6b6b">No tasks this day.</div>';
  panel.style.display='';
  panel.innerHTML=`<div class="day-panel"><div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;flex-wrap:wrap;gap:6px"><span style="font-size:13px;font-weight:500">${label}</span><span style="font-size:12px;color:#6b6b6b">${done}/${all.length} done</span></div>${rows}</div>`;
}

async function toggleRep(key, taskId, dueDate, el) {
  try {
    if (el.checked) {
      await POST(`/tasks/${taskId}/complete`, { due_date: dueDate });
    } else {
      await api('DELETE', `/tasks/${taskId}/complete`, { due_date: dueDate });
    }
    myCompletions = await GET('/tasks/completions?from='+fmtISO(weekStartOf(currentWeekStart))+'&to='+fmtISO(weekEndOf(currentWeekStart)));
    renderWeekView();
    renderAssigneeStats();
  } catch(e) { el.checked = !el.checked; alert(e.message); }
}

function renderListView() {
  const filter=(document.getElementById('as-filter')?.value)||'';
  const ws=weekStartOf(currentWeekStart),we=weekEndOf(ws);
  const compMap={}; myCompletions.forEach(c=>{compMap[c.task_id+'_'+c.due_date.slice(0,10)]=true;});
  const repRows=myTasks.flatMap(t=>expandTask(t,ws,we).map(d=>({date:d,task:t,key:t.id+'_'+fmtISO(d),done:!!compMap[t.id+'_'+fmtISO(d)],isOO:false})));
  const ooRows=myOOTasks.filter(t=>{const d=parseDate(t.current_due);return d&&d>=ws&&d<=we;}).map(t=>({date:parseDate(t.current_due),task:t,done:!!t.done_at,isOO:true}));
  let all=[...repRows,...ooRows].filter(r=>{
    if(filter==='rep')return!r.isOO;if(filter==='oo')return r.isOO;
    if(filter==='pending')return!r.done;if(filter==='done')return r.done;return true;
  });
  all.sort((a,b)=>a.date-b.date||(a.isOO?-1:1));
  const content=document.getElementById('list-content');if(!content)return;
  if(!all.length){content.innerHTML='<div class="empty-msg">No tasks this week match your filter.</div>';return;}
  let lastDay=-1,html='',no=0;
  const t0=today0();
  all.forEach(r=>{
    const dayMs=r.date.getTime();
    if(dayMs!==lastDay){const isToday=sameDay(r.date,t0);html+=`<div class="week-day-section"><span class="week-day-section-label">${DNAMES_FULL[r.date.getDay()]}, ${r.date.getDate()} ${MNAMES[r.date.getMonth()]}${isToday?' · Today':''}</span><span class="week-day-section-line"></span></div>`;lastDay=dayMs;}
    no++;
    if(r.isOO){
      const overdue=!r.done&&r.date<t0;
      html+=`<div style="display:flex;align-items:center;gap:8px;padding:7px 8px;margin-bottom:4px;background:rgba(239,159,39,0.07);border:0.5px solid rgba(239,159,39,0.35);border-radius:8px${r.done?';opacity:0.5':''}"><span style="display:flex;align-items:center;justify-content:center;width:14px;height:14px;background:#FAEEDA;border:0.5px solid #EF9F27;border-radius:3px;flex-shrink:0"><i class="ti ti-star" style="font-size:10px;color:#EF9F27"></i></span><span style="flex:1;font-size:13px${r.done?';text-decoration:line-through':''}">${r.task.name}</span>${r.task.category?`<span style="font-size:11px;color:#633806">${r.task.category}</span>`:''}<span class="badge f-ONE">One-off</span>${overdue?'<span class="due-past" style="font-size:11px">Overdue</span>':''}</div>`;
    } else {
      const due=dueLabel(r.date);
      html+=`<div style="display:flex;align-items:center;gap:8px;padding:6px 4px;border-bottom:0.5px solid rgba(0,0,0,0.08)${r.done?';opacity:0.45':''}"><input type="checkbox" class="cb" ${r.done?'checked':''} onchange="toggleRep('${r.key}','${r.task.id}','${fmtISO(r.date)}',this)"><span style="flex:1;font-size:13px${r.done?';text-decoration:line-through':''}">${r.task.name}</span>${r.task.category?`<span style="font-size:11px;color:#6b6b6b">${r.task.category}</span>`:''}<span class="badge ${PILL_CLS[r.task.freq]||'f-D'}">${FREQ_LABELS[r.task.freq]}</span><span style="font-size:11px" class="${due.c}">${due.t}</span></div>`;
    }
  });
  content.innerHTML=html;
}

function navWeek(dir){currentWeekStart=new Date(currentWeekStart);currentWeekStart.setDate(currentWeekStart.getDate()+dir*7);selectedDayMs=null;loadAssigneeData();}
function goThisWeek(){currentWeekStart=weekStartOf(today0());selectedDayMs=null;loadAssigneeData();}
function toggleAssigneeView(){isCalView=!isCalView;document.getElementById('cal-view').style.display=isCalView?'':'none';document.getElementById('list-view').style.display=isCalView?'none':'';document.getElementById('view-btn').innerHTML=isCalView?'<i class="ti ti-list"></i> List view':'<i class="ti ti-calendar"></i> Calendar view';if(!isCalView)renderListView();}
function showChangePwSection(){document.getElementById('pw-section').style.display='';document.getElementById('cal-view').style.display='none';document.getElementById('list-view').style.display='none';}
function closePwSection(){document.getElementById('pw-section').style.display='none';isCalView=true;document.getElementById('cal-view').style.display='';renderWeekView();}
async function doAssigneePw(){const cur=document.getElementById('a-pw-cur')?.value,nw=document.getElementById('a-pw-new')?.value,conf=document.getElementById('a-pw-conf')?.value;if(nw!==conf)return showMsg('a-pw-msg','Passwords do not match.',false);if((nw||'').length<4)return showMsg('a-pw-msg','Min 4 characters.',false);try{await POST('/auth/change-password',{currentPassword:cur,newPassword:nw});showMsg('a-pw-msg','Updated!',true);}catch(e){showMsg('a-pw-msg',e.message,false);}}

// ── Boot ───────────────────────────────────────────────────────────────────
document.getElementById('spinner').style.display = '';
route().catch(() => showScreen('login-screen'));
