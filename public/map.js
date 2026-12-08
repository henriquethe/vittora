// Mapa e corporações, compartilhado entre servidor e cliente.
(function (r) {
  const N = 20;
  const B = [
    { id: 'samu', f: [[3,8,2,1,14,'#e8e8e8'],[3,11,2,1,14,'#e8e8e8'],[15,8,2,1,14,'#e8e8e8'],[14,12,4,2,28,'#c0392b']], name: 'SAMU', x: 1, y: 1, w: 4, h: 4, c: '#e6e2d3', r: '#c0392b', ranks: [['Socorrista', 20], ['Supervisor', 30], ['Gerente', 45]] },
    { id: 'hospital', f: [[3,8,2,1,14,'#dfeff2'],[3,11,2,1,14,'#dfeff2'],[15,8,2,1,14,'#dfeff2'],[15,11,2,1,14,'#dfeff2'],[8,13,3,1,10,'#7fb7c9']], name: 'HOSPITAL', x: 5, y: 1, w: 3, h: 4, c: '#d7e6ea', r: '#2e86ab', ranks: [['Enfermeiro', 22], ['Médico', 40], ['Diretor', 60]], svc: { label: 'Tratamento', cost: 20, gain: 100 } },
    { id: 'police', f: [[2,10,4,1,30,'#555d66'],[14,10,4,1,30,'#555d66'],[8,9,3,1,16,'#6b4f2c']], name: 'POLÍCIA', x: 12, y: 1, w: 4, h: 4, c: '#8fa6bb', r: '#2c4a73', ranks: [['Recruta', 15], ['Policial', 22], ['Supervisor', 32], ['Comandante', 50]] },
    { id: 'fire', f: [[3,9,5,2,34,'#a12f2f'],[14,8,3,1,14,'#444b52'],[14,12,3,1,14,'#444b52']], name: 'BOMBEIROS', x: 16, y: 1, w: 3, h: 4, c: '#c98a7c', r: '#a12f2f', ranks: [['Bombeiro', 20], ['Sargento', 30], ['Capitão', 45]] },
    { id: 'bank', f: [[14,2,4,2,40,'#8d9199'],[3,9,3,1,12,'#6f5f3a'],[14,9,3,1,12,'#6f5f3a']], name: 'BANCO', x: 1, y: 12, w: 5, h: 4, c: '#cdb98f', r: '#6f5f3a', ranks: [['Caixa', 18], ['Gerente', 40]], bank: 1 },
    { id: 'cafe', f: [[3,8,1,1,16,'#8a5a3a'],[6,8,1,1,16,'#8a5a3a'],[3,12,1,1,16,'#8a5a3a'],[6,12,1,1,16,'#8a5a3a'],[14,10,3,1,14,'#6e4a34']], name: 'CAFÉ', x: 12, y: 12, w: 4, h: 4, c: '#c48c63', r: '#7a4a36', ranks: [['Atendente', 12], ['Gerente', 25]], svc: { label: 'Café', cost: 6, gain: 15 } }
    ,{ id: 'help', name: 'CENTRAL DE AJUDA', x: 16, y: 12, w: 3, h: 4, c: '#cfe0c6', r: '#3f8f5a', f: [[3,8,2,1,16,'#7aa98a'],[7,8,2,1,16,'#7aa98a'],[3,12,2,1,16,'#7aa98a'],[15,9,2,2,14,'#d8d3b8']], ranks: [['Ajudante', 14], ['Supervisor', 24], ['Gerente', 38]] }
  ];
  r.N = N; r.B = B;
  r.byId = Object.fromEntries(B.map(b => [b.id, b]));
  r.blocked = (room, x, y) => x < 0 || y < 0 || x >= N || y >= N ||
    (room === 'city' ? B.some(b => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h)
      : x === 0 || y === 0 || (y === 4 && x >= 6 && x <= 13) || r.byId[room].f.some(f => x >= f[0] && x < f[0] + f[2] && y >= f[1] && y < f[1] + f[3]));
  r.door = b => ({ x: b.x + (b.w >> 1), y: b.y + b.h });
  r.rank = (b, shifts) => Math.min(b.ranks.length - 1, Math.floor(shifts / 10));
})(typeof module !== 'undefined' ? module.exports : (window.MAP = {}));
