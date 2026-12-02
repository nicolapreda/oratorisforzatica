// Crea gli account amministratore iniziali.
//   npm run seed         -> solo gli admin
//   npm run seed:demo    -> admin + squadre, giocatori e utenti finti per provare
// È sicuro rilanciarlo: gli utenti già presenti non vengono toccati.

try { process.loadEnvFile(); } catch { /* nessun .env */ }

const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const db = require('../src/db');
const { oggi, piuGiorni } = require('../src/lib');

const demo = process.argv.includes('--demo');
const password = process.env.SEED_PASSWORD || crypto.randomBytes(6).toString('base64url');
const hash = bcrypt.hashSync(password, 10);

const ADMIN = [
  ['andrea', 'Andrea'], ['nicholas', 'Nicholas'], ['silvia', 'Silvia'], ['beppe', 'Beppe'], ['eliseo', 'Eliseo'],
];

const creati = [];
function utente(username, nome, ruolo) {
  const esiste = db.prepare('SELECT id FROM utenti WHERE username = ?').get(username);
  if (esiste) return esiste.id;
  creati.push(`${username} (${ruolo})`);
  return db.prepare('INSERT INTO utenti (username, password_hash, nome, ruolo) VALUES (?, ?, ?, ?)').run(username, hash, nome, ruolo).lastInsertRowid;
}

db.transaction(() => {
  ADMIN.forEach(([u, n]) => utente(u, n, 'admin'));
  if (!demo || db.prepare('SELECT COUNT(*) AS n FROM squadre').get().n) return;

  const o = oggi();
  const squadra = db.prepare('INSERT INTO squadre (nome, categoria, stagione) VALUES (?, ?, ?)');
  const giocatore = db.prepare(`INSERT INTO giocatori (nome, cognome, data_nascita, squadra_id, numero_maglia, taglia, scadenza_visita, tipo_visita)
                                VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  const u12 = squadra.run('Under 12', 'Calcio a 7', '2026/27').lastInsertRowid;
  const all = squadra.run('Allievi', 'Calcio a 7', '2026/27').lastInsertRowid;
  const open = squadra.run('Open', 'Calcio a 11', '2026/27').lastInsertRowid;

  // [nome, cognome, nascita, squadra, numero, taglia, giorni alla scadenza della visita (null = mancante)]
  const rosa = [
    ['Luca', 'Rossi', '2015-03-12', u12, 7, '11-12A', 200], ['Marco', 'Bianchi', '2015-08-30', u12, 10, '11-12A', 12],
    ['Tommaso', 'Rossi', '2016-01-22', u12, 4, '9-10A', -20], ['Pietro', 'Colombo', '2015-11-05', u12, 1, '13-14A', 150],
    ['Davide', 'Ferrari', '2015-06-17', u12, 9, '11-12A', null], ['Samuele', 'Locatelli', '2016-04-02', u12, 3, '9-10A', 310],
    ['Matteo', 'Galli', '2011-02-14', all, 8, 'S', 90], ['Andrea', 'Mazzoleni', '2010-09-09', all, 5, 'M', 5],
    ['Filippo', 'Carminati', '2011-07-21', all, 11, 'S', 240], ['Giorgio', 'Previtali', '2010-12-01', all, 2, 'M', -3],
    ['Simone', 'Belotti', '1998-05-19', open, 6, 'L', 120], ['Paolo', 'Cortinovis', '1995-10-10', open, 9, 'XL', 28],
    ['Stefano', 'Gritti', '2000-03-03', open, 1, 'L', 300],
  ].map(([n, c, nascita, s, num, taglia, giorni]) =>
    giocatore.run(n, c, nascita, s, num, taglia, giorni === null ? null : piuGiorni(o, giorni), s === open ? 'agonistica' : 'non agonistica').lastInsertRowid);

  const mister = utente('mister', 'Carlo Mister', 'allenatore');
  db.prepare('INSERT INTO allenatori_squadre VALUES (?, ?)').run(mister, u12);
  const genitore = utente('genitore', 'Paola Rossi', 'genitore');
  db.prepare('INSERT INTO genitori_giocatori VALUES (?, ?), (?, ?)').run(genitore, rosa[0], genitore, rosa[2]);

  const evento = db.prepare('INSERT INTO allenamenti (squadra_id, tipo, data, ora, luogo) VALUES (?, ?, ?, ?, ?)');
  for (let i = 0; i < 4; i++) {
    evento.run(u12, 'allenamento', piuGiorni(o, 1 + i * 7), '17:30', 'Campo dell’oratorio');
    evento.run(u12, 'allenamento', piuGiorni(o, 3 + i * 7), '17:30', 'Campo dell’oratorio');
    evento.run(all, 'allenamento', piuGiorni(o, 2 + i * 7), '18:45', 'Campo dell’oratorio');
    evento.run(open, 'allenamento', piuGiorni(o, 2 + i * 7), '20:30', 'Campo comunale');
  }
  evento.run(u12, 'partita', piuGiorni(o, 5), '15:00', 'In casa');
  db.prepare('INSERT INTO richieste (giocatore_id, utente_id, articolo, taglia, quantita, note) VALUES (?, ?, ?, ?, ?, ?)')
    .run(rosa[0], genitore, 'Calzettoni', '11-12A', 2, 'Quelli vecchi sono bucati');
})();

if (creati.length) {
  console.log(`Creati: ${creati.join(', ')}`);
  console.log(`Password provvisoria per tutti: ${password}`);
  console.log('Al primo accesso ognuno dovrà sceglierne una propria.');
} else {
  console.log('Nessun utente nuovo da creare.');
}
