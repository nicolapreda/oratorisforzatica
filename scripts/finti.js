// Riempie le squadre ancora vuote con giocatori di prova, per vedere il gestionale "pieno"
// in attesa degli elenchi veri.
//   node scripts/finti.js           -> 14 giocatori finti in ogni squadra senza giocatori
//   node scripts/finti.js --togli   -> cancella tutti i giocatori finti
// I finti si riconoscono dalla nota "Giocatore di prova".

try { process.loadEnvFile(); } catch { /* nessun .env */ }

const db = require('../src/db');
const { oggi, piuGiorni, TAGLIE } = require('../src/lib');

const NOTA = 'Giocatore di prova';
const PER_SQUADRA = 14;

if (process.argv.includes('--togli')) {
  const { changes } = db.prepare('DELETE FROM giocatori WHERE note = ?').run(NOTA);
  console.log(`Giocatori di prova cancellati: ${changes}`);
  process.exit(0);
}

const NOMI = ['Luca', 'Marco', 'Matteo', 'Andrea', 'Davide', 'Simone', 'Paolo', 'Giorgio', 'Stefano', 'Alberto', 'Nicolò', 'Pietro',
  'Tommaso', 'Leonardo', 'Edoardo', 'Filippo', 'Riccardo', 'Samuele', 'Elia', 'Mattia', 'Daniele', 'Michele', 'Fabio', 'Enrico'];
const COGNOMI = ['Prova', 'Esempio', 'Finto', 'Demo', 'Campione', 'Modello', 'Bozza', 'Fittizio', 'Provino', 'Saggio', 'Tipo', 'Segnaposto',
  'Provetti', 'Esempi', 'Fintoni', 'Demini', 'Modelli', 'Bozzetti'];

// Numeri "a caso" ma sempre uguali a ogni lancio.
let seme = 20262027;
function caso(n) {
  seme = (seme * 1103515245 + 12345) % 2147483648;
  return Math.floor((seme / 2147483648) * n);
}

/** Anni di nascita ricavati dalla categoria ("nati nel 2017/2018"); altrimenti adulti. */
function anni(categoria) {
  const trovati = String(categoria || '').match(/20\d\d/g);
  if (trovati) return trovati.map(Number);
  return Array.from({ length: 16 }, (_, i) => 1992 + i);
}

const vuote = db.prepare(`SELECT s.id, s.nome, s.categoria FROM squadre s
  WHERE NOT EXISTS (SELECT 1 FROM giocatori g WHERE g.squadra_id = s.id) ORDER BY s.id`).all();

const ins = db.prepare(`INSERT INTO giocatori (nome, cognome, data_nascita, squadra_id, numero_maglia, taglia, scadenza_visita, tipo_visita, note)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);

db.transaction(() => {
  for (const s of vuote) {
    const lista = anni(s.categoria);
    const giovani = lista[0] >= 2012;
    for (let i = 0; i < PER_SQUADRA; i += 1) {
      const nascita = `${lista[caso(lista.length)]}-${String(1 + caso(12)).padStart(2, '0')}-${String(1 + caso(28)).padStart(2, '0')}`;
      // Quasi tutte valide, qualcuna in scadenza e qualcuna scaduta, come capita davvero.
      const sorte = caso(10);
      const scadenza = piuGiorni(oggi(), sorte === 0 ? -(5 + caso(60)) : sorte === 1 ? 3 + caso(25) : 40 + caso(300));
      const taglia = giovani ? TAGLIE[caso(5)] : TAGLIE[6 + caso(4)];
      ins.run(NOMI[caso(NOMI.length)], COGNOMI[caso(COGNOMI.length)], nascita, s.id, i + 1, taglia, scadenza,
        giovani ? 'non agonistica' : 'agonistica', NOTA);
    }
  }
})();

console.log(vuote.length
  ? `Aggiunti ${PER_SQUADRA} giocatori di prova in: ${vuote.map((s) => s.nome).join(', ')}`
  : 'Nessuna squadra vuota: non ho aggiunto niente.');
