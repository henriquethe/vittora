'use strict';
// Servidor Vittora: HTTP + WebSocket (sem dependências), SQLite embutido, servidor autoritativo.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');
const M = require('./public/map.js');
const PORT = +process.env.PORT || 3000, PUB = path.join(__dirname, 'public');
const db = new DatabaseSync(process.env.DB || 'vittora.db');
db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,name TEXT UNIQUE COLLATE NOCASE,salt TEXT,hash TEXT,
 cash INTEGER NOT NULL DEFAULT 250 CHECK(cash>=0),bank INTEGER NOT NULL DEFAULT 0 CHECK(bank>=0),
 energy INTEGER NOT NULL DEFAULT 100,job TEXT,shifts INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS ledger(id INTEGER PRIMARY KEY,uid INTEGER,dcash INTEGER,dbank INTEGER,reason TEXT,ts INTEGER);`);
const q = {
  byName: db.prepare('SELECT * FROM users WHERE name=?'),
  ins: db.prepare('INSERT INTO users(name,salt,hash) VALUES(?,?,?)'),
  upd: db.prepare('UPDATE users SET cash=?,bank=?,energy=?,job=?,shifts=? WHERE id=?'),
  led: db.prepare('INSERT INTO ledger(uid,dcash,dbank,reason,ts) VALUES(?,?,?,?,?)')
};
if (!db.prepare('PRAGMA table_info(users)').all().some(c => c.name === 'staff')) db.exec('ALTER TABLE users ADD COLUMN staff INTEGER NOT NULL DEFAULT 0');
db.exec('CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,actor TEXT,action TEXT,target TEXT,detail TEXT,ts INTEGER)'); // somente inserção
q.aud = db.prepare('INSERT INTO audit(actor,action,target,detail,ts) VALUES(?,?,?,?,?)');
q.audList = db.prepare('SELECT actor,action,target,detail,ts FROM audit ORDER BY id DESC LIMIT 25');
q.setStaff = db.prepare('UPDATE users SET staff=? WHERE id=?');
// Hierarquia (do BrasilRP): índice = nível. A ordem não concede nada sozinha: cada comando exige nível mínimo.
const STAFF = [null, 'Promotor de Eventos', 'Jornalista', 'Embaixador', 'Moderador', 'Administrador', 'Gerente', 'CEO', 'Desenvolvedor'];
const NEED = { onduty: 1, panel: 1, alert: 1, kick: 4, mute: 4, give: 5, setjob: 5, staff: 6 };
const hash = (p, s) => crypto.scryptSync(p, s, 32).toString('hex');
const sessions = new Map(), online = new Map(), fails = new Map();

// ---------- WebSocket mínimo (RFC 6455, texto) ----------
const frame = s => { const b = Buffer.from(s), l = b.length;
  const h = l < 126 ? Buffer.from([0x81, l]) : Buffer.from([0x81, 126, l >> 8, l & 255]); return Buffer.concat([h, b]); };
const send = (p, o) => { if (!p.sock.destroyed) p.sock.write(frame(JSON.stringify(o))); };
const bc = (room, o, except) => { for (const p of online.values()) if (p.room === room && p !== except) send(p, o); };
function parse(p) {
  for (;;) {
    const b = p.buf; if (b.length < 2) return;
    const op = b[0] & 15, masked = b[1] & 128; let len = b[1] & 127, off = 2;
    if (!masked || len === 127) return p.sock.destroy();
    if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
    if (len > 4096) return p.sock.destroy();
    if (b.length < off + 4 + len) return;
    const mk = b.subarray(off, off + 4), d = Buffer.from(b.subarray(off + 4, off + 4 + len));
    for (let i = 0; i < len; i++) d[i] ^= mk[i & 3];
    p.buf = b.subarray(off + 4 + len);
    if (op === 1) onMsg(p, d.toString()); else if (op === 8) return p.sock.end();
    else if (op === 9) p.sock.write(Buffer.concat([Buffer.from([0x8a, len]), d])); else if (op !== 10) return p.sock.destroy();
  }
}

// ---------- Regras do jogo (tudo decidido aqui) ----------
const pub = p => ({ id: p.uid, name: p.name, x: p.x, y: p.y, job: p.u.job, duty: p.duty ? STAFF[p.u.staff] : null });
const meOf = p => { const u = p.u, b = M.byId[u.job];
  return { name: p.name, cash: u.cash, bank: u.bank, energy: u.energy, job: u.job, rank: b ? b.ranks[M.rank(b, u.shifts)][0] : null, shifts: u.shifts, room: p.room, staff: u.staff, duty: p.duty }; };
const err = (p, m) => send(p, { t: 'err', m });
function save(p) { const u = p.u; q.upd.run(u.cash, u.bank, u.energy, u.job, u.shifts, u.id); }
function tx(p, d, reason) { // transação atômica: saldo + extrato
  const u = p.u, n = { cash: u.cash + (d.cash || 0), bank: u.bank + (d.bank || 0),
    energy: Math.max(0, Math.min(100, u.energy + (d.energy || 0))), shifts: u.shifts + (d.shifts || 0) };
  if (n.cash < 0 || n.bank < 0) return false;
  db.exec('BEGIN');
  try { q.upd.run(n.cash, n.bank, n.energy, u.job, n.shifts, u.id);
    q.led.run(u.id, d.cash || 0, d.bank || 0, reason, Date.now()); db.exec('COMMIT'); }
  catch (e) { db.exec('ROLLBACK'); return false; }
  Object.assign(u, n); send(p, { t: 'me', me: meOf(p) }); return true;
}
const find = n => [...online.values()].find(o => o.name.toLowerCase() === String(n).toLowerCase());
const sys = (p, m) => send(p, { t: 'sys', m });
const audit = (p, a, t, d) => q.aud.run(p.name, a, t || null, d || null, Date.now());
function cmd(p, s) {
  const [c, ...a] = s.slice(1).trim().split(/\s+/), lv = p.u.staff;
  if (!NEED[c] || lv < NEED[c]) return err(p, 'Comando desconhecido ou sem permissão.');
  if (c === 'onduty') { p.duty = !p.duty; audit(p, p.duty ? 'onduty' : 'offduty'); bc(p.room, { t: 'duty', id: p.uid, duty: p.duty ? STAFF[lv] : null });
    sys(p, p.duty ? 'Você entrou em serviço como ' + STAFF[lv] + '.' : 'Você saiu de serviço.'); return send(p, { t: 'me', me: meOf(p) }); }
  if (!p.duty) return err(p, 'Entre em serviço com :onduty.');
  const t = find(a[0]);
  if (c === 'panel') return send(p, { t: 'panel', players: [...online.values()].map(o => ({ name: o.name, room: o.room, job: o.u.job, staff: o.u.staff, duty: o.duty })), audit: lv >= 5 ? q.audList.all() : [] });
  if (c === 'alert') { const m = a.join(' ').slice(0, 150); if (!m) return; audit(p, 'alert', null, m); for (const o of online.values()) sys(o, '[AVISO • ' + p.name + '] ' + m); return; }
  if (c === 'staff') { const L = +a[1], row = q.byName.get(String(a[0]));
    if (!row || !Number.isInteger(L) || L < 0 || L >= lv || row.staff >= lv || row.id === p.uid) return err(p, 'Só é possível definir níveis abaixo do seu, em quem está abaixo de você.');
    q.setStaff.run(L, row.id); audit(p, 'staff', row.name, row.staff + '->' + L); const o = online.get(row.id);
    if (o) { o.u.staff = L; if (!L) o.duty = false; send(o, { t: 'me', me: meOf(o) }); } return sys(p, row.name + ' agora é ' + (STAFF[L] || 'jogador') + '.'); }
  if (!t) return err(p, 'Jogador não encontrado (precisa estar online).');
  if (c === 'give') { const v = +a[1]; if (!Number.isInteger(v) || v < 1 || v > 100000) return err(p, 'Valor de 1 a 100000.');
    audit(p, 'give', t.name, String(v)); return void tx(t, { cash: v }, 'staff:' + p.name); }
  if (c === 'setjob') { const j = a[1] === 'none' ? null : M.byId[a[1]] && a[1]; if (j === undefined) return err(p, 'Use :setjob nome corp|none');
    t.u.job = j; t.u.shifts = 0; save(t); audit(p, 'setjob', t.name, String(j)); bc(t.room, { t: 'job', id: t.uid, job: j }); return void send(t, { t: 'me', me: meOf(t) }); }
  if (t === p || t.u.staff >= lv) return err(p, 'Você não pode agir sobre este jogador.');
  if (c === 'kick') { audit(p, 'kick', t.name); sys(t, 'Você foi expulso por ' + p.name + '.'); return void t.sock.end(); }
  if (c === 'mute') { const min = Math.max(1, Math.min(120, +a[1] || 10)); t.mute = Date.now() + min * 60000; audit(p, 'mute', t.name, min + 'min'); sys(t, 'Você foi silenciado por ' + min + ' min.'); }
}
function moveRoom(p, r) {
  const old = p.room, ob = M.byId[old]; bc(old, { t: 'leave', id: p.uid }, p);
  if (r === 'city') { const d = ob ? M.door(ob) : { x: 9, y: 9 }; p.x = d.x; p.y = d.y; } else { p.x = 10; p.y = 16; }
  p.room = r;
  send(p, { t: 'room', room: r, x: p.x, y: p.y, players: [...online.values()].filter(o => o.room === r).map(pub), me: meOf(p) });
  bc(r, { t: 'join', p: pub(p) }, p);
}
function onMsg(p, raw) {
  let m; try { m = JSON.parse(raw); } catch { return; }
  const now = Date.now(), u = p.u, b = M.byId[p.room];
  p.bk = Math.min(30, p.bk + (now - p.bt) / 50); p.bt = now; if (--p.bk < 0) return; // ~20 msg/s
  switch (m.t) {
    case 'mv': { const x = m.x, y = m.y;
      if (!Number.isInteger(x) || !Number.isInteger(y) || Math.abs(x - p.x) + Math.abs(y - p.y) !== 1 || M.blocked(p.room, x, y) || now - p.lm < 100)
        return send(p, { t: 'pos', x: p.x, y: p.y });
      p.x = x; p.y = y; p.lm = now; return bc(p.room, { t: 'mv', id: p.uid, x, y }); }
    case 'chat': { const s = String(m.m || '').trim().slice(0, 120); if (s[0] === ':') return cmd(p, s); if (p.mute > now) return err(p, 'Você está silenciado.'); if (s) bc(p.room, { t: 'chat', id: p.uid, name: p.name, m: s }); return; }
    case 'enter': if (m.room === 'city' || M.byId[m.room]) moveRoom(p, m.room); return;
    case 'apply': if (!b) return err(p, 'Vá até uma corporação.'); u.job = b.id; u.shifts = 0; save(p);
      bc(p.room, { t: 'job', id: p.uid, job: b.id }); return send(p, { t: 'me', me: meOf(p) });
    case 'quit': u.job = null; save(p); bc(p.room, { t: 'job', id: p.uid, job: null }); return send(p, { t: 'me', me: meOf(p) });
    case 'work': if (!b || u.job !== b.id) return err(p, 'Você não trabalha aqui.');
      if (now - p.lw < 6000) return err(p, 'Aguarde alguns segundos.'); if (u.energy < 8) return err(p, 'Sem energia. Descanse ou tome um café.');
      p.lw = now; return void tx(p, { cash: b.ranks[M.rank(b, u.shifts)][1], energy: -8, shifts: 1 }, 'salario:' + b.id);
    case 'buy': if (!b || !b.svc) return; if (!tx(p, { cash: -b.svc.cost, energy: b.svc.gain }, 'servico:' + b.id)) err(p, 'Saldo insuficiente.'); return;
    case 'dep': case 'wd': { const a = m.amt; if (!b || !b.bank || !Number.isInteger(a) || a < 1 || a > 1e9) return;
      const s = m.t === 'dep' ? 1 : -1; if (!tx(p, { cash: -s * a, bank: s * a }, m.t)) err(p, 'Saldo insuficiente.'); return; }
  }
}

// ---------- HTTP ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };
const srv = http.createServer((req, res) => {
  const H = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
  if (req.method === 'POST' && req.url === '/api/auth') {
    let body = ''; req.on('data', d => { body += d; if (body.length > 2048) req.destroy(); });
    return req.on('end', () => {
      const ip = process.env.TRUST_PROXY && req.headers['x-forwarded-for'] ? req.headers['x-forwarded-for'].split(',')[0].trim() : req.socket.remoteAddress, f = fails.get(ip) || { n: 0, t: Date.now() };
      if (Date.now() - f.t > 60000) { f.n = 0; f.t = Date.now(); }
      const out = (c, o) => { res.writeHead(c, { ...H, 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (f.n >= 10) return out(429, { error: 'Muitas tentativas. Aguarde um minuto.' });
      let a; try { a = JSON.parse(body); } catch { return out(400, { error: 'Pedido inválido.' }); }
      const name = String(a.name || ''), pass = String(a.pass || '');
      if (!/^[A-Za-z0-9_]{3,16}$/.test(name) || pass.length < 6 || pass.length > 64) return out(400, { error: 'Nome: 3-16 letras/números. Senha: mínimo 6.' });
      let u = q.byName.get(name);
      if (a.mode === 'register') {
        if (u) return out(409, { error: 'Nome já existe.' });
        const salt = crypto.randomBytes(16).toString('hex'); q.ins.run(name, salt, hash(pass, salt)); u = q.byName.get(name);
      } else {
        const ok = u && crypto.timingSafeEqual(Buffer.from(hash(pass, u.salt)), Buffer.from(u.hash));
        if (!ok) { fails.set(ip, { n: f.n + 1, t: f.t }); return out(401, { error: 'Nome ou senha incorretos.' }); }
      }
      const token = crypto.randomBytes(24).toString('hex'); sessions.set(token, u.id); out(200, { token });
    });
  }
  const f = path.join(PUB, req.url.split('?')[0] === '/' ? 'index.html' : decodeURIComponent(req.url.split('?')[0]));
  if (!f.startsWith(PUB + path.sep) || !TYPES[path.extname(f)]) { res.writeHead(404, H); return res.end('404'); }
  fs.readFile(f, (e, d) => { if (e) { res.writeHead(404, H); return res.end('404'); } res.writeHead(200, { ...H, 'Content-Type': TYPES[path.extname(f)] }); res.end(d); });
});
srv.on('upgrade', (req, sock) => {
  const url = new URL(req.url, 'http://x'), uid = sessions.get(url.searchParams.get('token')), key = req.headers['sec-websocket-key'];
  if (url.pathname !== '/ws' || !uid || !key) return sock.destroy();
  const row = db.prepare('SELECT * FROM users WHERE id=?').get(uid); if (!row) return sock.destroy();
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' +
    crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64') + '\r\n\r\n');
  const old = online.get(uid); if (old) old.sock.destroy();
  const p = { uid, name: row.name, u: { ...row }, sock, buf: Buffer.alloc(0), room: 'city', x: 9, y: 9, lm: 0, lw: 0, duty: false, mute: 0, bk: 30, bt: Date.now() };
  online.set(uid, p);
  send(p, { t: 'init', id: uid }); send(p, { t: 'room', room: 'city', x: 9, y: 9, players: [...online.values()].filter(o => o.room === 'city').map(pub), me: meOf(p) });
  bc('city', { t: 'join', p: pub(p) }, p);
  sock.on('data', d => { p.buf = Buffer.concat([p.buf, d]); parse(p); });
  const bye = () => { if (online.get(uid) === p) { save(p); online.delete(uid); bc(p.room, { t: 'leave', id: uid }); } };
  sock.on('close', bye); sock.on('error', () => sock.destroy());
});
setInterval(() => { for (const p of online.values()) if (p.u.energy < 100) { p.u.energy++; send(p, { t: 'me', me: meOf(p) }); } }, 3000);
srv.listen(PORT, () => console.log('Vittora online em http://localhost:' + PORT));
