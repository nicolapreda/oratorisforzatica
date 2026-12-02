// Giocatori di prova per le squadre ancora vuote.
//   node scripts/finti.js           -> 14 giocatori finti in ogni squadra senza giocatori
//   node scripts/finti.js --togli   -> cancella tutti i giocatori finti

try { process.loadEnvFile(); } catch { /* nessun .env */ }

const { mettiFinti, togliFinti } = require('../src/manutenzione');

if (process.argv.includes('--togli')) {
  console.log(`Giocatori di prova cancellati: ${togliFinti().cancellati}`);
} else {
  const r = mettiFinti();
  console.log(r.squadre.length ? `Aggiunti ${r.perSquadra} giocatori di prova in: ${r.squadre.join(', ')}` : 'Nessuna squadra vuota: non ho aggiunto niente.');
}
