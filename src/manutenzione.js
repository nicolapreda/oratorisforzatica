// Operazioni di manutenzione sui dati, usate sia dagli script in scripts/
// sia dall'accesso di servizio (src/routes/assistente.js).

const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const db = require('./db');
const { oggi, piuGiorni, scadenzaDaVisita, email: emailValida, TAGLIE } = require('./lib');

const NOTA_FINTI = 'Giocatore di prova';
const PER_SQUADRA = 14;
const scadenza = scadenzaDaVisita;

/**
 * Importa squadre e giocatori. Si può rilanciare: chi esiste già (stesso nome, cognome e squadra)
 * viene aggiornato, senza toccare numero di maglia, taglia e certificati inseriti a mano.
 */
function importaRose(squadre) {
  if (!Array.isArray(squadre)) throw new Error('Manca l\'elenco "squadre".');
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
  return conteggio;
}

/** Sostituisce tutte le fasce orarie dei campi con quelle date. */
function importaCampi(fasce) {
  if (!Array.isArray(fasce)) throw new Error('Manca l\'elenco "fasce".');
  db.transaction(() => {
    db.prepare('DELETE FROM campo_orari').run();
    const ins = db.prepare(`INSERT INTO campo_orari (campo, tipo, giorno, turno, ora_inizio, ora_fine, occupante, nota)
                            VALUES (@campo, @tipo, @giorno, @turno, @ora_inizio, @ora_fine, @occupante, @nota)`);
    for (const f of fasce) ins.run({ turno: null, nota: null, ...f });
  })();
  return { fasce: fasce.length };
}

/** 14 giocatori di prova in ogni squadra vuota (si riconoscono dalla nota). */
function mettiFinti() {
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
          giovani ? 'non agonistica' : 'agonistica', NOTA_FINTI);
      }
    }
  })();
  return { squadre: vuote.map((s) => s.nome), perSquadra: PER_SQUADRA };
}

/** Toglie i giocatori di prova: tutti, oppure solo quelli di una squadra. */
function togliFinti(squadra) {
  const r = squadra
    ? db.prepare('DELETE FROM giocatori WHERE note = ? AND squadra_id IN (SELECT id FROM squadre WHERE nome = ?)').run(NOTA_FINTI, squadra)
    : db.prepare('DELETE FROM giocatori WHERE note = ?').run(NOTA_FINTI);
  return { cancellati: r.changes };
}

/** Password provvisoria nuova (da cambiare al primo accesso) ed eventuale correzione dell'email. */
function reimpostaUtente(username, nuovaEmail) {
  const u = db.prepare('SELECT id, username FROM utenti WHERE username = ?').get(String(username || ''));
  if (!u) throw new Error('Utente non trovato.');
  let posta;
  if (nuovaEmail !== undefined) {
    posta = nuovaEmail === null ? null : emailValida(nuovaEmail);
    if (nuovaEmail !== null && !posta) throw new Error('Email non valida.');
  }
  const provvisoria = crypto.randomBytes(6).toString('base64url');
  db.transaction(() => {
    db.prepare('UPDATE utenti SET password_hash = ?, cambio_password = 1 WHERE id = ?').run(bcrypt.hashSync(provvisoria, 10), u.id);
    if (nuovaEmail !== undefined) db.prepare('UPDATE utenti SET email = ? WHERE id = ?').run(posta, u.id);
    db.prepare("DELETE FROM sessioni WHERE json_extract(data, '$.utenteId') = ?").run(u.id);
  })();
  return { username: u.username, password_provvisoria: provvisoria };
}

/** Copia di sicurezza del database in data/backup/. */
async function copiaDiSicurezza(etichetta = 'copia') {
  const cartella = path.join(path.dirname(db.name), 'backup');
  fs.mkdirSync(cartella, { recursive: true });
  const nome = `${String(etichetta).replace(/[^a-z0-9-]/gi, '').slice(0, 30) || 'copia'}-${new Date().toISOString().replace(/[:.]/g, '-')}.db`;
  await db.backup(path.join(cartella, nome));
  return { file: nome };
}

function stato() {
  const conta = (sql) => db.prepare(sql).get().n;
  return {
    oggi: oggi(),
    squadre: db.prepare(`SELECT s.nome, s.responsabile, COUNT(g.id) AS giocatori,
      SUM(CASE WHEN g.note = '${NOTA_FINTI}' THEN 1 ELSE 0 END) AS di_prova
      FROM squadre s LEFT JOIN giocatori g ON g.squadra_id = s.id GROUP BY s.id ORDER BY s.nome`).all(),
    utenti: db.prepare('SELECT username, ruolo, cambio_password AS password_provvisoria, email IS NOT NULL AS ha_email, auto_attivato FROM utenti ORDER BY ruolo, username').all(),
    fasce_campi: conta('SELECT COUNT(*) AS n FROM campo_orari'),
    certificati_da_verificare: conta('SELECT COUNT(*) AS n FROM giocatori WHERE certificato_da_verificare = 1'),
  };
}

module.exports = { importaRose, importaCampi, mettiFinti, togliFinti, reimpostaUtente, copiaDiSicurezza, stato, NOTA_FINTI };
