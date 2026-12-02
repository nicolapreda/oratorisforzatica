// Importa squadre e giocatori da un file JSON (vedi data/import/, che non va su git).
//   node scripts/importa.js data/import/rose-2026-27.json
// Si può rilanciare: chi esiste già (stesso nome, cognome e squadra) viene aggiornato,
// senza toccare numero di maglia, taglia e certificati già inseriti a mano.

try { process.loadEnvFile(); } catch { /* nessun .env */ }

const fs = require('node:fs');
const db = require('../src/db');
const { scadenzaDaVisita } = require('../src/lib');

const file = process.argv[2];
if (!file) { console.error('Uso: node scripts/importa.js <file.json>'); process.exit(1); }
const { squadre } = JSON.parse(fs.readFileSync(file, 'utf8'));

// Il foglio riporta la data della visita: la scadenza è un anno meno un giorno dopo.
const scadenza = scadenzaDaVisita;

const conteggio = { squadre: 0, nuovi: 0, aggiornati: 0 };
const campi = ['data_nascita', 'luogo_nascita', 'residenza', 'indirizzo', 'telefono', 'pre_iscrizione', 'quota', 'pagamento', 'note', 'scadenza_visita'];

db.transaction(() => {
  for (const s of squadre) {
    // `gia` = nome con cui la squadra era stata inserita in precedenza (serve per rinominarla).
    let squadra = db.prepare('SELECT id FROM squadre WHERE nome = ?').get(s.nome)
      || (s.gia && db.prepare('SELECT id FROM squadre WHERE nome = ?').get(s.gia));
    if (!squadra) {
      squadra = { id: db.prepare('INSERT INTO squadre (nome) VALUES (?)').run(s.nome).lastInsertRowid };
      conteggio.squadre += 1;
    }
    // Aggiorna solo i dati della squadra presenti nel file.
    for (const c of ['nome', 'categoria', 'stagione', 'responsabile', 'telefono_responsabile', 'aiutante', 'orari']) {
      if (c in s) db.prepare(`UPDATE squadre SET ${c} = ? WHERE id = ?`).run(s[c], squadra.id);
    }
    for (const g of s.giocatori || []) {
      const dati = { ...g, scadenza_visita: scadenza(g.data_visita), squadra_id: squadra.id };
      const esiste = db.prepare('SELECT id FROM giocatori WHERE nome = ? AND cognome = ? AND squadra_id = ?').get(g.nome, g.cognome, squadra.id);
      if (esiste) {
        db.prepare(`UPDATE giocatori SET ${campi.map((c) => `${c} = @${c}`).join(', ')} WHERE id = @id`).run({ ...dati, id: esiste.id });
        conteggio.aggiornati += 1;
      } else {
        db.prepare(`INSERT INTO giocatori (nome, cognome, squadra_id, ${campi.join(', ')})
                    VALUES (@nome, @cognome, @squadra_id, ${campi.map((c) => `@${c}`).join(', ')})`).run(dati);
        conteggio.nuovi += 1;
      }
    }
  }
})();

console.log(`Squadre create: ${conteggio.squadre} · giocatori nuovi: ${conteggio.nuovi} · aggiornati: ${conteggio.aggiornati}`);
