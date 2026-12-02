// Carica gli orari dei campi da un file JSON: sostituisce tutte le fasce già presenti.
//   node scripts/importa-campi.js data/import/campi-2026-27.json

try { process.loadEnvFile(); } catch { /* nessun .env */ }

const fs = require('node:fs');
const { importaCampi } = require('../src/manutenzione');

const file = process.argv[2];
if (!file) { console.error('Uso: node scripts/importa-campi.js <file.json>'); process.exit(1); }
console.log(`Fasce caricate: ${importaCampi(JSON.parse(fs.readFileSync(file, 'utf8')).fasce).fasce}`);
