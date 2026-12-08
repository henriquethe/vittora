'use strict';
// Uso local: node make-staff.js <nome> <nivel 0-8>   (1 Promotor ... 8 Desenvolvedor). Único jeito de criar o primeiro staff.
const { DatabaseSync } = require('node:sqlite'), [, , name, lv] = process.argv, L = +lv;
const db = new DatabaseSync(process.env.DB || 'vittora.db');
if (!name || !Number.isInteger(L) || L < 0 || L > 8) { console.log('Uso: node make-staff.js <nome> <0-8>'); process.exit(1); }
const u = db.prepare('SELECT id,name FROM users WHERE name=?').get(name); if (!u) { console.log('Conta não existe.'); process.exit(1); }
db.prepare('UPDATE users SET staff=? WHERE id=?').run(L, u.id);
db.prepare('INSERT INTO audit(actor,action,target,detail,ts) VALUES(?,?,?,?,?)').run('CLI-local', 'staff', u.name, '->' + L, Date.now());
console.log(u.name + ' agora tem nível ' + L);
