'use strict';
const { spawn, execFileSync } = require('child_process'), assert = require('assert'), fs = require('fs');
const PORT = 3998, DB = '/tmp/vt-staff-' + Date.now() + '.db', base = 'http://localhost:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...process.env, PORT, DB }, stdio: 'inherit' });
const reg = async n => (await (await fetch(base + '/api/auth', { method: 'POST', body: JSON.stringify({ mode: 'register', name: n, pass: 'senha123' }) })).json()).token;
async function conn(token) { const ws = new WebSocket(`ws://localhost:${PORT}/ws?token=${token}`), log = []; ws.onmessage = e => log.push(JSON.parse(e.data));
  await new Promise(r => ws.onopen = r); await sleep(100); return { ws, log, say: m => ws.send(JSON.stringify({ t: 'chat', m })), last: t => [...log].reverse().find(x => x.t === t) }; }
(async () => {
  await sleep(600); const tc = await reg('Chefe'), tj = await reg('Joao');
  execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', 'make-staff.js', 'Chefe', '6'], { env: { ...process.env, DB } });
  const c = await conn(tc), j = await conn(tj);
  c.say(':give Joao 500'); await sleep(100); assert(c.last('err').m.includes('serviço'), 'staff precisa estar em serviço');
  c.say(':onduty'); await sleep(150); assert.equal(j.last('duty').duty, 'Gerente', 'outros jogadores veem a tag de staff');
  c.say(':give Joao 500'); await sleep(150); assert.equal(j.last('me').me.cash, 750, 'give funciona');
  j.say(':kick Chefe'); await sleep(100); assert(j.last('err'), 'jogador comum não usa comandos');
  c.say(':staff Joao 6'); await sleep(100); assert(c.last('err').m.includes('abaixo'), 'não promove ao próprio nível');
  c.say(':staff Joao 4'); await sleep(150); assert.equal(j.last('me').me.staff, 4, 'promove a Moderador');
  j.say(':give Chefe 1'); await sleep(100); assert(j.last('err').m.includes('permissão') || j.last('err').m.includes('Comando'), 'Moderador não dá dinheiro');
  c.say(':panel'); await sleep(150); assert(c.last('panel').audit.length >= 3, 'auditoria registrada');
  let closed = false; j.ws.onclose = () => closed = true; j.say(':onduty'); await sleep(100); c.say(':kick Joao'); await sleep(200); assert(closed, 'kick desconecta');
  console.log('OK: staff, hierarquia, onduty e auditoria'); c.ws.close(); srv.kill(); fs.rmSync(DB, { force: true }); process.exit(0);
})().catch(e => { console.error('FALHOU:', e.message); srv.kill(); process.exit(1); });
