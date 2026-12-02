const router = require('express').Router();
const bcrypt = require('bcryptjs');
const db = require('../db');
const { testo, data, intero, parole, nomeCorrisponde, soloCifre } = require('../lib');
const { richiedeLogin } = require('../permessi');

// Freno ai tentativi di accesso: 10 errori in 15 minuti per indirizzo IP.
const MAX_ERRORI = 10;
const FINESTRA = 15 * 60 * 1000;
const tentativi = new Map();

function bloccato(ip) {
  const t = tentativi.get(ip);
  if (!t) return false;
  if (Date.now() > t.fino) { tentativi.delete(ip); return false; }
  return t.errori >= MAX_ERRORI;
}

function registraErrore(ip) {
  const t = tentativi.get(ip);
  if (!t || Date.now() > t.fino) tentativi.set(ip, { errori: 1, fino: Date.now() + FINESTRA });
  else t.errori += 1;
}

// Hash usato quando l'utente non esiste, per non rivelarlo con i tempi di risposta.
const HASH_FINTO = bcrypt.hashSync('nessun-utente', 10);

router.get('/login', (req, res) => {
  if (req.user) return res.redirect('/');
  res.render('login', { titolo: 'Accedi', errore: null, username: '' });
});

router.post('/login', (req, res, next) => {
  const username = testo(req.body.username, 60) || '';
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const errore = (testoErrore, status) =>
    res.status(status).render('login', { titolo: 'Accedi', errore: testoErrore, username });

  if (bloccato(req.ip)) return errore('Troppi tentativi. Riprova tra qualche minuto.', 429);

  // Si può entrare anche scrivendo "Nome Cognome" al posto di nome.cognome.
  const utente = db.prepare('SELECT id, password_hash FROM utenti WHERE username = ?').get(username)
    || db.prepare('SELECT id, password_hash FROM utenti WHERE username = ?').get(parole(username).join('.'));
  const ok = bcrypt.compareSync(password, utente ? utente.password_hash : HASH_FINTO);
  if (!utente || !ok) {
    registraErrore(req.ip);
    return errore('Nome utente o password non corretti.', 401);
  }

  tentativi.delete(req.ip);
  req.session.regenerate((err) => {
    if (err) return next(err);
    req.session.utenteId = utente.id;
    res.redirect('/');
  });
});

// --- primo accesso: allenatori e genitori si attivano da soli ---
// L'account nasce solo se i dati coincidono con quelli già registrati dalla società.
// Oltre a nome e squadra (o nome e data di nascita del figlio), che molti conoscono,
// serve il cellulare lasciato alla società: è l'unico dato davvero "privato".

const NON_CORRISPONDE = 'I dati non corrispondono a quelli registrati in società. Controlla e riprova, oppure chiedi alla segreteria.';
const MAX_GENITORI_PER_FIGLIO = 3;

function squadreElenco() {
  return db.prepare('SELECT id, nome FROM squadre ORDER BY nome').all();
}

function usernameLibero(nomeCompleto) {
  const base = parole(nomeCompleto).join('.').slice(0, 36) || 'utente';
  for (let i = 1; ; i++) {
    const prova = i === 1 ? base : `${base}${i}`;
    if (!db.prepare('SELECT 1 FROM utenti WHERE username = ?').get(prova)) return prova;
  }
}

/** "mARIO de rossi" -> "Mario De Rossi" */
function maiuscole(nome) {
  return nome.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (m, sep, l) => sep + l.toUpperCase());
}

function controllaPassword(nuova, conferma) {
  if (String(nuova).length < 8) return 'La password deve avere almeno 8 caratteri.';
  if (nuova !== conferma) return 'Le due password non coincidono.';
  return null;
}

function mostraAttiva(req, res, tipo, errore = null, status = 200) {
  res.status(status).render('attiva', { titolo: 'Primo accesso', tipo, errore, squadre: squadreElenco(), v: req.body || {} });
}

function entra(req, res, next, id, username) {
  req.session.regenerate((err) => {
    if (err) return next(err);
    req.session.utenteId = id;
    req.session.messaggio = `Account attivato. Il tuo nome utente è ${username}: segnatelo, ti serve per rientrare (insieme alla password).`;
    res.redirect('/');
  });
}

router.get('/attiva', (req, res) => {
  if (req.user) return res.redirect('/');
  mostraAttiva(req, res, req.query.tipo === 'allenatore' ? 'allenatore' : 'genitore');
});

router.post('/attiva/allenatore', (req, res, next) => {
  if (req.user) return res.redirect('/');
  const sbagliato = (msg = NON_CORRISPONDE, conta = true) => { if (conta) registraErrore(req.ip); mostraAttiva(req, res, 'allenatore', msg, 400); };
  if (bloccato(req.ip)) return mostraAttiva(req, res, 'allenatore', 'Troppi tentativi. Riprova tra qualche minuto.', 429);

  const nomeCompleto = maiuscole([testo(req.body.nome, 60), testo(req.body.cognome, 60)].filter(Boolean).join(' '));
  const telefono = soloCifre(req.body.telefono);
  const errPassword = controllaPassword(req.body.password, req.body.conferma);
  if (parole(nomeCompleto).length < 2 || telefono.length < 8) return sbagliato('Compila nome, cognome e cellulare.', false);
  if (errPassword) return sbagliato(errPassword, false);

  const scelta = db.prepare('SELECT * FROM squadre WHERE id = ?').get(intero(req.body.squadra_id));
  const eResponsabile = (sq) => String(sq.responsabile || '').split(',').some((n) => nomeCorrisponde(n, nomeCompleto))
    && soloCifre(sq.telefono_responsabile) === telefono;
  if (!scelta || !eResponsabile(scelta)) return sbagliato();

  // Chi è responsabile di più squadre (stesso nome e stesso cellulare) le riceve tutte.
  const sue = db.prepare('SELECT * FROM squadre').all().filter(eResponsabile);
  const giaAttivo = db.prepare(`SELECT u.nome FROM utenti u JOIN allenatori_squadre a ON a.utente_id = u.id WHERE a.squadra_id = ?`)
    .all(scelta.id).some((u) => nomeCorrisponde(u.nome, nomeCompleto));
  if (giaAttivo) return sbagliato('Questo account è già stato attivato: torna alla pagina di accesso. Se hai dimenticato la password chiedi alla segreteria.', false);

  const username = usernameLibero(nomeCompleto);
  const id = db.transaction(() => {
    const { lastInsertRowid } = db.prepare(`INSERT INTO utenti (username, password_hash, nome, telefono, ruolo, cambio_password, auto_attivato)
                                            VALUES (?, ?, ?, ?, 'allenatore', 0, 1)`).run(username, bcrypt.hashSync(req.body.password, 10), nomeCompleto, telefono);
    sue.forEach((sq) => db.prepare('INSERT INTO allenatori_squadre (utente_id, squadra_id) VALUES (?, ?)').run(lastInsertRowid, sq.id));
    return lastInsertRowid;
  })();
  tentativi.delete(req.ip);
  entra(req, res, next, id, username);
});

router.post('/attiva/genitore', (req, res, next) => {
  if (req.user) return res.redirect('/');
  const sbagliato = (msg = NON_CORRISPONDE, conta = true) => { if (conta) registraErrore(req.ip); mostraAttiva(req, res, 'genitore', msg, 400); };
  if (bloccato(req.ip)) return mostraAttiva(req, res, 'genitore', 'Troppi tentativi. Riprova tra qualche minuto.', 429);

  const figlio = [testo(req.body.figlio_nome, 60), testo(req.body.figlio_cognome, 60)].filter(Boolean).join(' ');
  const nascita = data(req.body.data_nascita);
  const nomeGenitore = maiuscole([testo(req.body.nome, 60), testo(req.body.cognome, 60)].filter(Boolean).join(' '));
  const telefono = soloCifre(req.body.telefono);
  const errPassword = controllaPassword(req.body.password, req.body.conferma);
  if (parole(figlio).length < 2 || !nascita || parole(nomeGenitore).length < 2 || telefono.length < 8) return sbagliato('Compila tutti i campi.', false);

  // Secondo genitore: obbligatorio, a meno che la famiglia dichiari che ce n'è uno solo.
  const soloUno = req.body.solo_uno === '1';
  const nomeSecondo = soloUno ? null : maiuscole([testo(req.body.nome2, 60), testo(req.body.cognome2, 60)].filter(Boolean).join(' '));
  const telefonoSecondo = soloUno ? null : soloCifre(req.body.telefono2);
  if (!soloUno && (parole(nomeSecondo).length < 2 || telefonoSecondo.length < 8)) {
    return sbagliato('Inserisci nome, cognome e cellulare anche del secondo genitore, oppure indica che c’è un solo genitore.', false);
  }
  if (errPassword) return sbagliato(errPassword, false);

  // Basta che uno dei due cellulari sia quello lasciato alla società.
  const numeri = [telefono, telefonoSecondo].filter(Boolean);
  const stessoNome = (g) => nomeCorrisponde(`${g.nome} ${g.cognome}`, figlio) && nomeCorrisponde(figlio, `${g.nome} ${g.cognome}`);
  const trovato = db.prepare('SELECT * FROM giocatori WHERE data_nascita = ?').all(nascita)
    .find((g) => stessoNome(g) && numeri.includes(soloCifre(g.telefono)));
  if (!trovato) return sbagliato();

  // Fratelli: stesso cognome e stesso cellulare registrato.
  const figli = db.prepare('SELECT id, cognome, telefono FROM giocatori').all()
    .filter((g) => soloCifre(g.telefono) === soloCifre(trovato.telefono) && parole(g.cognome).join(' ') === parole(trovato.cognome).join(' '));
  const collegati = db.prepare(`SELECT u.nome FROM utenti u JOIN genitori_giocatori gg ON gg.utente_id = u.id WHERE gg.giocatore_id = ?`).all(trovato.id);
  if (collegati.some((u) => nomeCorrisponde(u.nome, nomeGenitore))) {
    return sbagliato('Hai già attivato il tuo account: torna alla pagina di accesso. Se hai dimenticato la password chiedi alla segreteria.', false);
  }
  if (collegati.length >= MAX_GENITORI_PER_FIGLIO) return sbagliato('Per questo atleta ci sono già tutti gli accessi previsti: chiedi alla segreteria.', false);

  const username = usernameLibero(nomeGenitore);
  const id = db.transaction(() => {
    const { lastInsertRowid } = db.prepare(`INSERT INTO utenti (username, password_hash, nome, telefono, ruolo, cambio_password, auto_attivato)
                                            VALUES (?, ?, ?, ?, 'genitore', 0, 1)`).run(username, bcrypt.hashSync(req.body.password, 10), nomeGenitore, telefono);
    figli.forEach((g) => db.prepare('INSERT INTO genitori_giocatori (utente_id, giocatore_id) VALUES (?, ?)').run(lastInsertRowid, g.id));
    // I contatti di emergenza finiscono sulla scheda di ogni figlio: li vedono gli allenatori.
    figli.forEach((g) => db.prepare(`UPDATE giocatori SET genitore1_nome = ?, genitore1_telefono = ?, genitore2_nome = ?, genitore2_telefono = ? WHERE id = ?`)
      .run(nomeGenitore, telefono, nomeSecondo, telefonoSecondo, g.id));
    return lastInsertRowid;
  })();
  tentativi.delete(req.ip);
  entra(req, res, next, id, username);
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('sid');
    res.redirect('/login');
  });
});

router.get('/profilo', richiedeLogin, (req, res) => {
  res.render('profilo', { titolo: 'Il mio profilo', errore: null });
});

router.post('/profilo', richiedeLogin, (req, res) => {
  const { attuale = '', nuova = '', conferma = '' } = req.body;
  const hash = db.prepare('SELECT password_hash FROM utenti WHERE id = ?').get(req.user.id).password_hash;
  let errore = null;
  if (!bcrypt.compareSync(String(attuale), hash)) errore = 'La password attuale non è corretta.';
  else if (String(nuova).length < 8) errore = 'La nuova password deve avere almeno 8 caratteri.';
  else if (nuova !== conferma) errore = 'Le due password nuove non coincidono.';
  else if (nuova === attuale) errore = 'Scegli una password diversa da quella attuale.';
  if (errore) return res.status(400).render('profilo', { titolo: 'Il mio profilo', errore });

  db.prepare('UPDATE utenti SET password_hash = ?, cambio_password = 0 WHERE id = ?')
    .run(bcrypt.hashSync(String(nuova), 10), req.user.id);
  req.session.messaggio = 'Password aggiornata.';
  res.redirect('/');
});

module.exports = router;
