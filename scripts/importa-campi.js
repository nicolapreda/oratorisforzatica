// Carica gli orari dei campi da un file JSON (vedi data/import/, che non va su git).
//   node scripts/importa-campi.js data/import/campi-2026-27.json
// Sostituisce tutte le fasce già presenti con quelle del file.

try { process.loadEnvFile(); } catch { /* nessun .env */ }

const fs = require('node:fs');
const db = require('../src/db');

const file = process.argv[2];
if (!file) { console.error('Uso: node scripts/importa-campi.js <file.json>'); process.exit(1); }
const { fasce } = JSON.parse(fs.readFileSync(file, 'utf8'));

db.transaction(() => {
  db.prepare('DELETE FROM campo_orari').run();
  const ins = db.prepare(`INSERT INTO campo_orari (campo, tipo, giorno, turno, ora_inizio, ora_fine, occupante, nota)
                          VALUES (@campo, @tipo, @giorno, @turno, @ora_inizio, @ora_fine, @occupante, @nota)`);
  for (const f of fasce) ins.run({ turno: null, nota: null, ...f });
})();
console.log(`Fasce caricate: ${fasce.length}`);
