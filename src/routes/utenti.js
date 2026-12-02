const router = require('express').Router();
const bcrypt = require('bcryptjs');
const db = require('../db');
const { testo, listaId, RUOLI } = require('../lib');
const { richiedeRuolo } = require('../permessi');

router.use(richiedeRuolo('admin'));

function nonTrovato() {
  return Object.assign(new Error('Utente non trovato'), { status: 404 });
}

function opzioni() {
  return {
    squadre: db.prepare('SELECT id, nome FROM squadre ORDER BY nome').all(),
    giocatori: db.prepare(`SELECT g.id, g.nome, g.cognome, s.nome AS squadra_nome FROM giocatori g
                           LEFT JOIN squadre s ON s.id = g.squadra_id ORDER BY g.cognome, g.nome`).all(),
  };
}

function leggiForm(body, idEsistente) {
  const u = {
    username: testo(body.username, 40),
    nome: testo(body.nome, 80),
    email: testo(body.email, 120),
    telefono: testo(body.telefono, 30),
    ruolo: Object.hasOwn(RUOLI, body.ruolo) ? body.ruolo : null,
    squadre: listaId(body.squadre),
    figli: listaId(body.figli),
  };
  const password = typeof body.password === 'string' ? body.password : '';
  let errore = null;
  if (!u.username || !/^[a-zA-Z0-9._-]{3,40}$/.test(u.username)) errore = 'Nome utente: da 3 a 40 caratteri, solo lettere, numeri, punto, trattino.';
  else if (!u.nome) errore = 'Il nome è obbligatorio.';
  else if (!u.ruolo) errore = 'Scegli un ruolo.';
  else if (!idEsistente && password.length < 8) errore = 'La password iniziale deve avere almeno 8 caratteri.';
  else if (idEsistente && password && password.length < 8) errore = 'La nuova password deve avere almeno 8 caratteri.';
  else if (db.prepare('SELECT 1 FROM utenti WHERE username = ? AND id IS NOT ?').get(u.username, idEsistente ?? null)) errore = 'Questo nome utente esiste già.';
  return { u, password, errore };
}

/** Riscrive i collegamenti dell'utente: squadre se allenatore, figli se genitore. */
function salvaCollegamenti(id, u) {
  db.prepare('DELETE FROM allenatori_squadre WHERE utente_id = ?').run(id);
  db.prepare('DELETE FROM genitori_giocatori WHERE utente_id = ?').run(id);
  if (u.ruolo === 'allenatore') {
    const ins = db.prepare('INSERT OR IGNORE INTO allenatori_squadre (utente_id, squadra_id) SELECT ?, id FROM squadre WHERE id = ?');
    u.squadre.forEach((s) => ins.run(id, s));
  }
  if (u.ruolo === 'genitore') {
    const ins = db.prepare('INSERT OR IGNORE INTO genitori_giocatori (utente_id, giocatore_id) SELECT ?, id FROM giocatori WHERE id = ?');
    u.figli.forEach((g) => ins.run(id, g));
  }
}

function numeroAdmin() {
  return db.prepare("SELECT COUNT(*) AS n FROM utenti WHERE ruolo = 'admin'").get().n;
}

router.get('/', (req, res) => {
  const utenti = db.prepare(`
    SELECT u.id, u.username, u.nome, u.email, u.telefono, u.ruolo, u.cambio_password, u.auto_attivato, u.creato_il,
      (SELECT GROUP_CONCAT(s.nome, ', ') FROM allenatori_squadre a JOIN squadre s ON s.id = a.squadra_id WHERE a.utente_id = u.id) AS squadre,
      (SELECT GROUP_CONCAT(g.nome || ' ' || g.cognome, ', ') FROM genitori_giocatori gg JOIN giocatori g ON g.id = gg.giocatore_id WHERE gg.utente_id = u.id) AS figli
    FROM utenti u ORDER BY CASE u.ruolo WHEN 'admin' THEN 0 WHEN 'allenatore' THEN 1 ELSE 2 END, u.nome
  `).all();
  res.render('utenti', { titolo: 'Utenti', utenti });
});

router.get('/nuovo', (req, res) => {
  res.render('utente-form', { titolo: 'Nuovo utente', utente: { ruolo: 'genitore', squadre: [], figli: [] }, ...opzioni(), errore: null });
});

router.post('/nuovo', (req, res) => {
  const { u, password, errore } = leggiForm(req.body, null);
  if (errore) return res.status(400).render('utente-form', { titolo: 'Nuovo utente', utente: u, ...opzioni(), errore });
  db.transaction(() => {
    const { lastInsertRowid } = db.prepare('INSERT INTO utenti (username, password_hash, nome, email, telefono, ruolo) VALUES (?, ?, ?, ?, ?, ?)')
      .run(u.username, bcrypt.hashSync(password, 10), u.nome, u.email, u.telefono, u.ruolo);
    salvaCollegamenti(lastInsertRowid, u);
  })();
  req.session.messaggio = `Utente ${u.username} creato. Al primo accesso dovrà scegliere una nuova password.`;
  res.redirect('/utenti');
});

router.get('/:id/modifica', (req, res, next) => {
  const utente = db.prepare('SELECT id, username, nome, email, telefono, ruolo FROM utenti WHERE id = ?').get(req.params.id);
  if (!utente) return next(nonTrovato());
  utente.squadre = db.prepare('SELECT squadra_id FROM allenatori_squadre WHERE utente_id = ?').all(utente.id).map((r) => r.squadra_id);
  utente.figli = db.prepare('SELECT giocatore_id FROM genitori_giocatori WHERE utente_id = ?').all(utente.id).map((r) => r.giocatore_id);
  res.render('utente-form', { titolo: `Modifica ${utente.nome}`, utente, ...opzioni(), errore: null });
});

router.post('/:id/modifica', (req, res, next) => {
  const esistente = db.prepare('SELECT id, nome, ruolo FROM utenti WHERE id = ?').get(req.params.id);
  if (!esistente) return next(nonTrovato());
  let { u, password, errore } = leggiForm(req.body, esistente.id);
  if (!errore && esistente.ruolo === 'admin' && u.ruolo !== 'admin' && numeroAdmin() <= 1) {
    errore = 'Deve restare almeno un amministratore.';
  }
  if (errore) {
    return res.status(400).render('utente-form', { titolo: `Modifica ${esistente.nome}`, utente: { ...u, id: esistente.id }, ...opzioni(), errore });
  }
  db.transaction(() => {
    db.prepare('UPDATE utenti SET username = ?, nome = ?, email = ?, telefono = ?, ruolo = ? WHERE id = ?')
      .run(u.username, u.nome, u.email, u.telefono, u.ruolo, esistente.id);
    if (password) {
      db.prepare('UPDATE utenti SET password_hash = ?, cambio_password = 1 WHERE id = ?').run(bcrypt.hashSync(password, 10), esistente.id);
    }
    salvaCollegamenti(esistente.id, u);
  })();
  req.session.messaggio = 'Utente aggiornato.';
  res.redirect('/utenti');
});

router.post('/:id/elimina', (req, res, next) => {
  const utente = db.prepare('SELECT id, ruolo FROM utenti WHERE id = ?').get(req.params.id);
  if (!utente) return next(nonTrovato());
  if (utente.id === req.user.id) req.session.messaggio = 'Non puoi eliminare il tuo stesso account.';
  else if (utente.ruolo === 'admin' && numeroAdmin() <= 1) req.session.messaggio = 'Deve restare almeno un amministratore.';
  else {
    db.prepare('DELETE FROM utenti WHERE id = ?').run(utente.id);
    req.session.messaggio = 'Utente eliminato.';
  }
  res.redirect('/utenti');
});

module.exports = router;
