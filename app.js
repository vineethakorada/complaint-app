const express = require('express'), session = require('express-session'), multer = require('multer');
const openDb = require('./db'), bcrypt = require('bcryptjs'), crypto = require('crypto');
const fs = require('fs'), path = require('path');
const config = { port: process.env.PORT || 3000 };

const FLOW = ['Submitted', 'Assigned', 'In Progress', 'Resolved'];
const STATUSES = [...FLOW, 'Rejected'];
const UPLOADS = path.join(__dirname, 'uploads');
let db;

async function initDb() {
  db = await openDb();
  // The one and only admin. The password is stored as a hash.
  const email = 'vineetha.korada@sasi.ac.in', hash = '$2a$10$eCm4HWB7Zo9.j1L2BZptm.XD92BYZvyAs7sNXDlBB1ksikmHVKSWS';
  const [[found]] = await db.query('SELECT id FROM users WHERE email=?', [email]);
  if (found) await db.query("UPDATE users SET password=?, role='admin' WHERE id=?", [hash, found.id]);
  else await db.query("INSERT INTO users(name,email,password,role) VALUES('Vineetha Korada',?,?,'admin')", [email, hash]);
  await db.query("UPDATE users SET role='user' WHERE email<>?", [email]);
}

const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: false }));
app.use(session({ secret: crypto.randomBytes(32).toString('hex'), resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'strict', maxAge: 86400000 } }));
app.use((req, res, next) => {
  Object.assign(res.locals, { user: req.session.user, error: '', notice: '', FLOW, STATUSES });
  next();
});

const wrap = fn => (req, res, next) => fn(req, res, next).catch(next);
const auth = (req, res, next) => req.session.user ? next() : res.redirect('/login');
const fail = (res, code, text) => res.status(code).render('message', { text });

const upload = multer({
  storage: multer.diskStorage({ destination: UPLOADS,
    filename: (req, f, cb) => cb(null, crypto.randomUUID() + path.extname(f.originalname).toLowerCase()) }),
  limits: { fileSize: 5 * 1024 * 1024, files: 5 },
  fileFilter: (req, f, cb) => /\.(png|jpe?g|pdf|docx?|txt)$/i.test(f.originalname)
    ? cb(null, true) : cb(new Error('Only images, PDF, Word and text files are allowed.'))
});

app.get('/login', (req, res) => res.render('auth', { isNew: false, notice: req.query.created ? 'Account created. Sign in to continue.' : '' }));
app.get('/register', (req, res) => res.render('auth', { isNew: true }));

function signIn(req, res, next, u) {
  req.session.regenerate(err => {
    if (err) return next(err);
    req.session.user = { id: u.id, name: u.name, role: u.role };
    res.redirect('/');
  });
}

app.post('/register', wrap(async (req, res, next) => {
  const name = (req.body.name || '').trim(), email = (req.body.email || '').trim().toLowerCase(), pw = req.body.password || '';
  const retry = error => res.render('auth', { isNew: true, error });
  if (!name || !email.includes('@') || pw.length < 6) return retry('Enter a name, a valid email and a password of 6+ characters.');
  try {
    await db.query('INSERT INTO users(name,email,password) VALUES(?,?,?)', [name, email, await bcrypt.hash(pw, 10)]);
    res.redirect('/login?created=1');
  } catch (e) {
    if (!String(e.message).includes('UNIQUE')) throw e;
    retry('That email is already registered.');
  }
}));

app.post('/login', wrap(async (req, res, next) => {
  const [[u]] = await db.query('SELECT * FROM users WHERE email=?', [(req.body.email || '').trim().toLowerCase()]);
  if (!u || !await bcrypt.compare(req.body.password || '', u.password))
    return res.render('auth', { isNew: false, error: 'Email or password is incorrect.' });
  signIn(req, res, next, u);
}));
app.post('/logout', (req, res) => req.session.destroy(() => res.redirect('/login')));

const SELECT = `SELECT c.*, u.name user_name, d.name department FROM complaints c
JOIN users u ON u.id=c.user_id LEFT JOIN departments d ON d.id=c.department_id`;
async function find(req, id) {
  const [[c]] = await db.query(SELECT + ' WHERE c.id=?', [id]);
  const u = req.session.user;
  return c && (u.role === 'admin' || c.user_id === u.id) ? c : null;
}

app.get('/', auth, wrap(async (req, res) => {
  const u = req.session.user, filter = req.query.status || 'All', search = String(req.query.q || '');
  const [all] = await db.query(SELECT + (u.role === 'admin' ? '' : ' WHERE c.user_id=?') + ' ORDER BY c.id DESC', u.role === 'admin' ? [] : [u.id]);
  const items = all.filter(c => (filter === 'All' || c.status === filter) &&
    `#${c.id} ${c.title} ${c.user_name} ${c.department}`.toLowerCase().includes(search.toLowerCase()));
  res.render('list', { all, items, filter, search });
}));

app.get('/new', auth, (req, res) => res.render('new'));
app.post('/complaints', auth, upload.array('files'), wrap(async (req, res) => {
  const title = (req.body.title || '').trim(), description = (req.body.description || '').trim();
  if (!title || !description || title.length > 150) {
    (req.files || []).forEach(f => fs.unlink(f.path, () => {}));
    return res.render('new', { error: 'Add a title (up to 150 characters) and a description.' });
  }
  const [r] = await db.query('INSERT INTO complaints(user_id,title,description) VALUES(?,?,?)', [req.session.user.id, title, description]);
  for (const f of req.files || []) {
    const name = Buffer.from(f.originalname, 'latin1').toString('utf8').slice(-200);
    await db.query('INSERT INTO attachments(complaint_id,original_name,stored_name) VALUES(?,?,?)', [r.insertId, name, f.filename]);
  }
  await db.query("INSERT INTO history(complaint_id,status,note) VALUES(?,'Submitted','Complaint received')", [r.insertId]);
  res.redirect('/complaints/' + r.insertId);
}));

app.get('/complaints/:id', auth, wrap(async (req, res) => {
  const c = await find(req, req.params.id);
  if (!c) return fail(res, 404, 'Complaint not found.');
  const [files] = await db.query('SELECT * FROM attachments WHERE complaint_id=?', [c.id]);
  const [history] = await db.query('SELECT * FROM history WHERE complaint_id=? ORDER BY id', [c.id]);
  const [departments] = await db.query('SELECT * FROM departments ORDER BY name');
  res.render('detail', { c, files, history, departments });
}));

app.post('/complaints/:id', auth, wrap(async (req, res) => {
  if (req.session.user.role !== 'admin') return fail(res, 403, 'Admins only.');
  const c = await find(req, req.params.id), { status, department_id, note } = req.body;
  if (!c || !STATUSES.includes(status)) return fail(res, 400, 'Choose a valid complaint and status.');
  await db.query('UPDATE complaints SET status=?, department_id=? WHERE id=?', [status, department_id || null, c.id]);
  await db.query('INSERT INTO history(complaint_id,status,note) VALUES(?,?,?)', [c.id, status, (note || '').trim()]);
  res.redirect('/complaints/' + c.id);
}));

app.get('/files/:id', auth, wrap(async (req, res) => {
  const [[a]] = await db.query('SELECT * FROM attachments WHERE id=?', [req.params.id]);
  if (!a || !await find(req, a.complaint_id)) return fail(res, 404, 'File not found.');
  res.download(path.join(UPLOADS, a.stored_name), a.original_name);
}));

app.use((err, req, res, next) => {
  console.error(err);
  fail(res, 400, err.message.startsWith('Only') ? err.message : err.code === 'LIMIT_FILE_SIZE' ? 'Each file must be under 5 MB.' : 'Something went wrong. Please try again.');
});
initDb().then(() => {
    app.listen(config.port, '0.0.0.0', () => {
        console.log(`Server running on port ${config.port}`);
    });
}).catch(e => {
    console.error('Could not start:', e);
    process.exit(1);
});
