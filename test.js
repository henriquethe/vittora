'use strict';
const { spawn } = require('child_process'), assert = require('assert');
const PORT = 3999, base = 'http://localhost:' + PORT;
const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...process.env, PORT, DB: ':memory:' }, stdio: 'inherit' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function login(name) {
  const r = await fetch(base + '/api/auth', { method: 'POST', body: JSON.stringify({ mode: 'register', name, pass: 'senha123' }) });
  const { token } = await r.json(); const ws = new WebSocket(`ws://localhost:${PORT}/ws?token=${token}`), log = [];
  ws.onmessage = e => log.push(JSON.parse(e.data)); await new Promise(r => ws.onopen = r); await sleep(100);
  return { ws, log, send: o => ws.send(JSON.stringify(o)), last: t => [...log].reverse().find(m => m.t === t) };
}
(async () => {
  await sleep(600);
  const bad = await fetch(base + '/api/auth', { method: 'POST', body: JSON.stringify({ mode: 'login', name: 'zz_nao', pass: 'xxxxxxx' }) });
  assert.equal(bad.status, 401, 'login inválido deve falhar');
  const a = await login('Ana'), b = await login('Bruno');
  assert.equal(a.last('room').me.cash, 250, 'saldo inicial');
  a.send({ t: 'chat', m: 'oi' }); await sleep(100);
  assert(b.log.some(m => m.t === 'chat' && m.m === 'oi'), 'chat chega ao outro jogador');
  a.send({ t: 'mv', x: 15, y: 15 }); await sleep(100);
  assert(a.last('pos'), 'teleporte deve ser rejeitado');
  a.send({ t: 'mv', x: 9, y: 10 }); await sleep(150);
  assert(b.log.some(m => m.t === 'mv' && m.x === 9 && m.y === 10), 'movimento válido é transmitido');
  a.send({ t: 'work' }); await sleep(100); assert(a.last('err').m.includes('não trabalha'), 'não trabalha na rua');
  a.send({ t: 'enter', room: 'police' }); await sleep(100);
  a.send({ t: 'apply' }); a.send({ t: 'work' }); await sleep(150);
  assert.equal(a.last('me').me.cash, 265, 'recruta recebe R$ 15'); assert.equal(a.last('me').me.job, 'police');
  a.send({ t: 'work' }); await sleep(100); assert(a.last('err').m.includes('Aguarde'), 'cooldown de 6s');
  a.send({ t: 'enter', room: 'bank' }); await sleep(100);
  a.send({ t: 'dep', amt: 100 }); await sleep(100); assert(a.last('me').me.bank === 100 && a.last('me').me.cash === 165, 'depósito');
  a.send({ t: 'wd', amt: 999 }); await sleep(100); assert(a.last('err').m.includes('insuficiente'), 'saque acima do saldo');
  a.send({ t: 'dep', amt: -5 }); a.send({ t: 'dep', amt: 1.5 }); await sleep(100); assert.equal(a.last('me').me.bank, 100, 'valores inválidos ignorados');
  console.log('OK: todos os testes passaram'); a.ws.close(); b.ws.close(); srv.kill(); process.exit(0);
})().catch(e => { console.error('FALHOU:', e.message); srv.kill(); process.exit(1); });
