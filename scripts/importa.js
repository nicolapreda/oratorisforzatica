// Importa squadre e giocatori da un file JSON (vedi data/import/, che non va su git).
//   node scripts/importa.js data/import/rose-2026-27.json

try { process.loadEnvFile(); } catch { /* nessun .env */ }

const fs = require('node:fs');
const { importaRose } = require('../src/manutenzione');

const file = process.argv[2];
if (!file) { console.error('Uso: node scripts/importa.js <file.json>'); process.exit(1); }
const c = importaRose(JSON.parse(fs.readFileSync(file, 'utf8')).squadre);
console.log(`Squadre create: ${c.squadre} · giocatori nuovi: ${c.nuovi} · aggiornati: ${c.aggiornati}`);
