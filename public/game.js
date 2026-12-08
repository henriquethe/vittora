'use strict';
const $ = id => document.getElementById(id), c = $('c'), g = c.getContext('2d'), { N, B, byId, blocked, door } = MAP;
let ws, W, H, S = 1, ox, oy, room = 'city', myId, me = {}, P = new Map(), path = [], last = 0;
const hex = h => parseInt(h.slice(1), 16), sh = (h, f) => { const n = hex(h); return `rgb(${(n >> 16 & 255) * f | 0},${(n >> 8 & 255) * f | 0},${(n & 255) * f | 0})`; };
const hue = s => { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 360; return `hsl(${h} 45% 48%)`; };
const log = (t, k = '') => { const d = document.createElement('div'); d.textContent = t; d.className = k; $('messages').append(d); $('messages').scrollTop = 1e6; };
const send = o => ws && ws.readyState === 1 && ws.send(JSON.stringify(o));

// ---------- Login / rede ----------
async function auth(mode) {
  $('err').textContent = '';
  const r = await fetch('/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode, name: $('u').value, pass: $('pw').value }) });
  const j = await r.json(); if (!r.ok) return $('err').textContent = j.error;
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws?token=' + j.token);
  ws.onopen = () => $('login').remove();
  ws.onmessage = e => on(JSON.parse(e.data));
  ws.onclose = () => { log('Conexão perdida. Recarregue a página.', 'e'); };
}
$('in').onclick = () => auth('login'); $('reg').onclick = () => auth('register');
function on(m) {
  if (m.t === 'init') myId = m.id;
  else if (m.t === 'room') { room = m.room; P.clear(); m.players.forEach(add); const s = P.get(myId); if (s) { s.x = s.rx = m.x; s.y = s.ry = m.y; } path = []; setMe(m.me); place(); }
  else if (m.t === 'join') add(m.p);
  else if (m.t === 'leave') P.delete(m.id);
  else if (m.t === 'mv') { const p = P.get(m.id); if (p && m.id !== myId) { p.x = m.x; p.y = m.y; } }
  else if (m.t === 'pos') { const p = P.get(myId); if (p) { p.x = m.x; p.y = m.y; } path = []; }
  else if (m.t === 'job') { const p = P.get(m.id); if (p) p.job = m.job; }
  else if (m.t === 'chat') { log(m.name + ': ' + m.m); const p = P.get(m.id); if (p) { p.bub = m.m.slice(0, 32); p.until = Date.now() + 4000; } }
  else if (m.t === 'me') setMe(m.me);
  else if (m.t === 'err') log(m.m, 'e');
  else if (m.t === 'sys') log(m.m, 's');
  else if (m.t === 'duty') { const p = P.get(m.id); if (p) p.duty = m.duty; }
  else if (m.t === 'panel') panel(m);
}
function add(p) { P.set(p.id, { ...p, rx: p.x, ry: p.y }); }
function setMe(m) { me = m; $('name').textContent = m.name; $('cash').textContent = 'R$ ' + m.cash; $('bank').textContent = m.bank; $('en').textContent = m.energy;
  $('eb').style.width = m.energy + '%'; $('pbtn').hidden = !m.staff; $('job').textContent = m.job ? `${byId[m.job].name} • ${m.rank} (${m.shifts} turnos)` : 'Desempregado'; acts(); }
$('pbtn').onclick = () => send({ t: 'chat', m: ':panel' });
function panel(m) {
  const b = $('pbody'), cmd = s => send({ t: 'chat', m: s }), el = (t, x, f) => { const e = document.createElement(t); if (x) e.textContent = x; if (f) e.onclick = f; return e; };
  b.textContent = ''; b.append(el('h3', `Painel staff • ${me.duty ? 'EM SERVIÇO' : 'fora de serviço'}`));
  b.append(el('button', 'Alternar :onduty', () => { cmd(':onduty'); setTimeout(() => cmd(':panel'), 250); }), el('button', 'Fechar', () => $('panel').hidden = true));
  const tb = el('table'), lv = me.staff;
  for (const p of m.players) { const r = el('tr'), td = el('td'); td.append(`${p.name}${p.duty ? ' ★' : ''} • ${p.room} • ${p.job || '—'}`); r.append(td); const a = el('td');
    if (p.name !== me.name && p.staff < lv) { if (lv >= 4) a.append(el('button', 'Expulsar', () => cmd(':kick ' + p.name)), el('button', 'Silenciar 10m', () => cmd(':mute ' + p.name + ' 10')));
      if (lv >= 5) a.append(el('button', '+R$100', () => cmd(':give ' + p.name + ' 100')), el('button', 'Cargo', () => { const j = prompt('Corporação (' + B.map(x => x.id).join(', ') + ', none):'); if (j) cmd(':setjob ' + p.name + ' ' + j); }));
      if (lv >= 6) a.append(el('button', 'Nível', () => { const n = prompt('Novo nível staff (0-' + (lv - 1) + '):'); if (n !== null) cmd(':staff ' + p.name + ' ' + n); })); }
    r.append(a); tb.append(r); }
  b.append(tb, el('h4', 'Auditoria (últimas ações)')); const au = el('div'); au.className = 'aud';
  au.append(m.audit.length ? m.audit.map(x => `${new Date(x.ts).toLocaleTimeString()} ${x.actor} ${x.action} ${x.target || ''} ${x.detail || ''}`).join('\n') : 'Visível a partir de Administrador.'); au.style.whiteSpace = 'pre-wrap';
  b.append(au); $('panel').hidden = false;
}
function place() { const b = byId[room]; $('place').textContent = b ? b.name : 'Praça Central'; $('hint').textContent = b ? 'Use os botões à esquerda' : 'Clique em um prédio para entrar'; $('online').textContent = ''; acts(); }
function acts() {
  const a = $('acts'); a.textContent = ''; const b = byId[room];
  const btn = (t, f) => { const e = document.createElement('button'); e.textContent = t; e.onclick = f; a.append(e); };
  if (b) {
    if (me.job !== b.id) btn(`▸ Candidatar-se (${b.ranks[0][0]})`, () => send({ t: 'apply'}));
    else { btn('▸ Trabalhar', () => send({ t: 'work' })); btn('▸ Pedir demissão', () => send({ t: 'quit' })); }
    if (b.svc) btn(`▸ ${b.svc.label} (R$ ${b.svc.cost})`, () => send({ t: 'buy' }));
    if (b.bank) { btn('▸ Depositar', () => { const v = parseInt(prompt('Valor a depositar:'), 10); if (v > 0) send({ t: 'dep', amt: v }); });
      btn('▸ Sacar', () => { const v = parseInt(prompt('Valor a sacar:'), 10); if (v > 0) send({ t: 'wd', amt: v }); }); }
  }
  if (room !== 'city') btn('▸ Praça central', () => send({ t: 'enter', room: 'city' }));
}

// ---------- Desenho isométrico ----------
function resize() { const r = c.getBoundingClientRect(), d = devicePixelRatio || 1; W = c.width = r.width * d | 0; H = c.height = r.height * d | 0; S = Math.min(W / 1140, H / 700); ox = W / 2; oy = H * .1; }
const iso = (x, y, z = 0) => [ox + (x - y) * 28 * S, oy + (x + y) * 14 * S - z * S];
function poly(a, col, stroke) { g.fillStyle = col; g.beginPath(); a.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fill(); if (stroke) { g.strokeStyle = stroke; g.stroke(); } }
const tile = (x, y, col) => poly([iso(x, y), iso(x + 1, y), iso(x + 1, y + 1), iso(x, y + 1)], col, 'rgba(0,0,0,.07)');
function box(x, y, w, h, z, col) { const A = iso(x, y, z), Bq = iso(x + w, y, z), D = iso(x, y + h, z), E = iso(x + w, y + h, z);
  poly([D, E, iso(x + w, y + h), iso(x, y + h)], sh(col, .82)); poly([Bq, E, iso(x + w, y + h), iso(x + w, y)], sh(col, .62)); poly([A, Bq, E, D], sh(col, 1.1)); }
function label(x, y, z, t, col = '#fff', bg = 'rgba(12,24,20,.78)') { const [a, b] = iso(x, y, z); g.font = `bold ${Math.max(9, 11 * S)}px system-ui`; g.textAlign = 'center';
  const w = g.measureText(t).width; g.fillStyle = bg; g.beginPath(); g.roundRect(a - w / 2 - 5, b - 12 * S, w + 10, 17 * S, 4); g.fill(); g.fillStyle = col; g.fillText(t, a, b); }
const night = () => { const t = (Date.now() / 240000) % 1; return Math.max(0, Math.min(1, (Math.cos(t * 2 * Math.PI) * -1 + .1) * .9)); };
function building(b, n) {
  const Z = 78; box(b.x, b.y, b.w, b.h, Z, b.c); box(b.x - .1, b.y - .1, b.w + .2, b.h + .2, Z + 6, b.r);
  const lit = n > .3;
  for (let i = 0; i < b.w; i++) for (let j = 0; j < 3; j++) { const x0 = b.x + i + .22, y0 = b.y + b.h; poly([iso(x0, y0, 18 + j * 21), iso(x0 + .56, y0, 18 + j * 21), iso(x0 + .56, y0, 31 + j * 21), iso(x0, y0, 31 + j * 21)], lit ? '#ffe5a0' : '#37555e'); }
  for (let i = 0; i < b.h; i++) for (let j = 0; j < 3; j++) { const x0 = b.x + b.w, y0 = b.y + i + .22; poly([iso(x0, y0, 18 + j * 21), iso(x0, y0 + .56, 18 + j * 21), iso(x0, y0 + .56, 31 + j * 21), iso(x0, y0, 31 + j * 21)], lit ? '#d9b873' : '#2c4750'); }
  const d = door(b), dx = b.x + (b.w >> 1); poly([iso(dx + .15, d.y, 0), iso(dx + .85, d.y, 0), iso(dx + .85, d.y, 24), iso(dx + .15, d.y, 24)], '#26363a'); // porta
  poly([iso(dx - .1, d.y, 28), iso(dx + 1.1, d.y, 28), iso(dx + 1.1, d.y + .35, 24), iso(dx - .1, d.y + .35, 24)], b.r); // toldo
  label(b.x + b.w / 2, b.y + b.h, 100, b.name, '#fff', b.r);
}
function sprite(p, mine) {
  const [x, y] = iso(p.rx + .5, p.ry + .5), moving = Math.abs(p.rx - p.x) + Math.abs(p.ry - p.y) > .05, st = moving ? Math.sin(performance.now() / 80) * 3 : 0;
  g.save(); g.translate(x, y); g.scale(S, S); g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.ellipse(0, 0, 13, 5, 0, 0, 7); g.fill();
  const r = (a, b, w, h, col) => { g.fillStyle = col; g.fillRect(a, b, w, h); }, bd = byId[p.job], shirt = bd ? bd.r : hue(p.name);
  r(-8, -13 + st, 6, 13, '#26394d'); r(2, -13 - st, 6, 13, '#32485c'); r(-10, -2, 8, 4, '#171f1d'); r(2, -2, 8, 4, '#171f1d');
  r(-10, -29, 20, 18, shirt); r(-10, -29, 20, 4, 'rgba(255,255,255,.22)'); r(-14, -27, 5, 14, '#c08a63'); r(9, -27, 5, 14, '#c08a63');
  r(-8, -44, 16, 15, '#dca77e'); r(-9, -46, 18, 7, hue(p.name + 'h')); r(-5, -37, 3, 3, '#222'); r(3, -37, 3, 3, '#222'); g.restore();
  label(p.rx + .5, p.ry + .5, 64, p.name + (bd ? ' • ' + bd.name : ''), mine ? '#f0d68b' : '#fff');
  if (p.duty) label(p.rx + .5, p.ry + .5, 84, '★ STAFF • ' + p.duty, '#1b1400', '#e8c35a');
  if (p.bub && Date.now() < p.until) label(p.rx + .5, p.ry + .5, p.duty ? 106 : 86, p.bub, '#10201c', 'rgba(245,245,235,.95)');
}
function car(t, vert, off, col) { const k = ((t / 1500 + off) % 1) * (N + 4) - 2; const x = vert ? 10.1 : k, y = vert ? k : 9.1; return { d: x + y + 1, f: () => { box(x, y, vert ? .8 : 1.6, vert ? 1.6 : .8, 9, col); box(vert ? x + .1 : x + .4, vert ? y + .4 : y + .1, .6, .6, 17, '#9cc4cc'); } }; }
function draw() {
  const t = performance.now(), n = night(); g.clearRect(0, 0, W, H); const city = room === 'city', objs = [];
  g.fillStyle = '#1d2f2b'; g.fillRect(0, 0, W, H);
  for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) { const v = ((x * 7 + y * 13) % 5) / 90, road = x >= 9 && x <= 10 || y >= 9 && y <= 10;
    tile(x, y, city ? (road ? `rgb(${96 + v * 90},${108 + v * 90},${110 + v * 90})` : `rgb(${118 + v * 120},${150 + v * 120},${96 + v * 90})`) : ((x + y) % 2 ? '#a8a091' : '#b6ad9b')); }
  if (city) {
    for (let i = 0; i < N; i += 2) { tile(i, 9.45, 'rgba(240,230,160,.55)'); }
    for (const b of B) objs.push({ d: b.x + b.y + b.w + b.h, f: () => building(b, n) });
    for (const [x, y] of [[0, 8], [8, 0], [19, 8], [8, 19], [0, 11], [19, 11], [11, 6], [7, 6], [6, 11], [14, 8], [3, 9], [16, 10]]) objs.push({ d: x + y + 1, f: () => { box(x + .4, y + .4, .2, .2, 20, '#7a5c3a'); box(x + .1, y + .1, .8, .8, 46, '#5f9150'); box(x + .25, y + .25, .5, .5, 58, '#7cb35f'); } });
    for (const [x, y] of [[8, 8], [11, 8], [8, 11], [11, 11]]) objs.push({ d: x + y + 1, f: () => { box(x + .42, y + .42, .16, .16, 50, '#33403d'); box(x + .3, y + .3, .4, .4, 56, n > .3 ? '#ffe8a0' : '#e9e0b0'); } });
    objs.push(car(t, false, 0, '#c0463b'), car(t, false, .5, '#3b6fb0'), car(t, true, .25, '#e0b43c'), car(t, true, .75, '#4aa36a'));
  } else {
    for (let i = 0; i < N; i++) { box(i, 0, 1, .3, 48, '#e6e1d2'); box(0, i, .3, 1, 48, '#d6d2c4'); }
    const b = byId[room]; for (let x = 6; x <= 13; x++) objs.push({ d: x + 5, f: () => box(x, 4, 1, 1, 22, b.r) });
    for (const f of b.f) objs.push({ d: f[0] + f[1] + f[2] + f[3], f: () => box(f[0], f[1], f[2], f[3], f[4], f[5]) });
    label(10, 2, 52, b.name, '#fff', b.r); label(10, 19, 5, 'SAÍDA: botão Praça central');
  }
  for (const p of P.values()) { p.rx += (p.x - p.rx) * .22; p.ry += (p.y - p.ry) * .22; objs.push({ d: p.rx + p.ry + 1, f: () => sprite(p, p.id === myId) }); }
  objs.sort((a, b) => a.d - b.d).forEach(o => o.f());
  if (city && n > .05) { g.fillStyle = `rgba(8,16,48,${n * .5})`; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'lighter';
    for (const [x, y] of [[8, 8], [11, 8], [8, 11], [11, 11]]) { const [a, b] = iso(x + .5, y + .5, 56), r = g.createRadialGradient(a, b, 0, a, b, 90 * S); r.addColorStop(0, `rgba(255,210,120,${n * .6})`); r.addColorStop(1, 'rgba(255,210,120,0)'); g.fillStyle = r; g.fillRect(a - 90 * S, b - 90 * S, 180 * S, 180 * S); }
    g.globalCompositeOperation = 'source-over'; }
  $('online').textContent = P.size + ' jogador(es) aqui';
}

// ---------- Entrada ----------
function go(x, y) { const m = P.get(myId); if (!m || blocked(room, x, y)) return; const sx = m.x, sy = m.y, q = [[sx, sy, []]], seen = new Set([sx + ',' + sy]);
  while (q.length) { const [a, b, s] = q.shift(); if (a === x && b === y) { path = s; return; }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const u = a + dx, v = b + dy, k = u + ',' + v; if (!blocked(room, u, v) && !seen.has(k)) { seen.add(k); q.push([u, v, [...s, [u, v]]]); } } } }
c.addEventListener('pointerdown', e => { const r = c.getBoundingClientRect(), k = c.width / r.width, px = (e.clientX - r.left) * k, py = (e.clientY - r.top) * k,
  a = (px - ox) / (28 * S), b = (py - oy) / (14 * S), x = Math.floor((a + b) / 2), y = Math.floor((b - a) / 2);
  if (room === 'city') { const hit = [...B].reverse().find(v => { const rb = (py - oy + 78 * S) / (14 * S), rx = (a + rb) / 2, ry = (rb - a) / 2;
    return rx >= v.x && rx < v.x + v.w && ry >= v.y && ry < v.y + v.h || x >= v.x && x < v.x + v.w && y >= v.y && y < v.y + v.h; }); if (hit) return send({ t: 'enter', room: hit.id }); }
  go(x, y); });
addEventListener('keydown', e => { if (e.target.tagName === 'INPUT') return; const m = P.get(myId), d = { ArrowUp: [-1, 0], w: [-1, 0], ArrowDown: [1, 0], s: [1, 0], ArrowLeft: [0, 1], a: [0, 1], ArrowRight: [0, -1], d: [0, -1] }[e.key];
  if (d && m) { e.preventDefault(); go(m.x + d[0], m.y + d[1]); } });
$('chat').onsubmit = e => { e.preventDefault(); const t = $('msg').value.trim(); if (t) send({ t: 'chat', m: t }); $('msg').value = ''; };
function tick(t) { const m = P.get(myId); if (m && path.length && t - last > 140) { const [x, y] = path.shift(); m.x = x; m.y = y; send({ t: 'mv', x, y }); last = t; } draw(); requestAnimationFrame(tick); }
addEventListener('resize', resize); resize(); requestAnimationFrame(tick);
