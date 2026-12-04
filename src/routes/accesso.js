const router = require('express').Router();
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { testo, email, data, intero, parole, nomeCorrisponde, soloCifre, TAGLIE } = require('../lib');
const posta = require('../posta');
const { richiedeLogin } = require('../permessi');

// Freno ai tentativi di accesso: pensato solo per i programmi automatici, una persona non ci arriva.
// 60 errori in 5 minuti per indirizzo IP.
const MAX_ERRORI = 60;
const FINESTRA = 5 * 60 * 1000;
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
  const posta1 = email(req.body.email);
  if (!posta1) return sbagliato('Inserisci un indirizzo email valido: serve per recuperare la password.', false);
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
    const { lastInsertRowid } = db.prepare(`INSERT INTO utenti (username, password_hash, nome, telefono, email, ruolo, cambio_password, auto_attivato)
                                            VALUES (?, ?, ?, ?, ?, 'allenatore', 0, 1)`).run(username, bcrypt.hashSync(req.body.password, 10), nomeCompleto, telefono, posta1);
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
  const maglia = Number(req.body.numero_maglia);
  const taglia = TAGLIE.includes(req.body.taglia) ? req.body.taglia : null;
  if (!Number.isInteger(maglia) || maglia < 1 || maglia > 99) return sbagliato('Indica il numero di maglia di tuo figlio (da 1 a 99).', false);
  if (!taglia) return sbagliato('Scegli la taglia della maglia di tuo figlio.', false);

  // Secondo genitore: obbligatorio, a meno che la famiglia dichiari che ce n'è uno solo.
  const soloUno = req.body.solo_uno === '1';
  const nomeSecondo = soloUno ? null : maiuscole([testo(req.body.nome2, 60), testo(req.body.cognome2, 60)].filter(Boolean).join(' '));
  const telefonoSecondo = soloUno ? null : soloCifre(req.body.telefono2);
  if (!soloUno && (parole(nomeSecondo).length < 2 || telefonoSecondo.length < 8)) {
    return sbagliato('Inserisci nome, cognome e cellulare anche del secondo genitore, oppure indica che c’è un solo genitore.', false);
  }
  const posta1 = email(req.body.email);
  if (!posta1) return sbagliato('Inserisci un indirizzo email valido: serve per recuperare la password.', false);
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
    const { lastInsertRowid } = db.prepare(`INSERT INTO utenti (username, password_hash, nome, telefono, email, ruolo, cambio_password, auto_attivato)
                                            VALUES (?, ?, ?, ?, ?, 'genitore', 0, 1)`).run(username, bcrypt.hashSync(req.body.password, 10), nomeGenitore, telefono, posta1);
    figli.forEach((g) => db.prepare('INSERT INTO genitori_giocatori (utente_id, giocatore_id) VALUES (?, ?)').run(lastInsertRowid, g.id));
    // I contatti di emergenza finiscono sulla scheda di ogni figlio: li vedono gli allenatori.
    figli.forEach((g) => db.prepare(`UPDATE giocatori SET genitore1_nome = ?, genitore1_telefono = ?, genitore2_nome = ?, genitore2_telefono = ? WHERE id = ?`)
      .run(nomeGenitore, telefono, nomeSecondo, telefonoSecondo, g.id));
    // Numero e taglia della maglia: dichiarati dal genitore per il figlio indicato.
    db.prepare('UPDATE giocatori SET numero_maglia = ?, taglia = ? WHERE id = ?').run(maglia, taglia, trovato.id);
    return lastInsertRowid;
  })();
  tentativi.delete(req.ip);
  entra(req, res, next, id, username);
});

// --- password dimenticata: link via email, valido un'ora ---

const DURATA_LINK = 60 * 60 * 1000;
const impronta = (token) => crypto.createHash('sha256').update(token).digest('hex');

function recuperoValido(token) {
  if (typeof token !== 'string' || token.length !== 64) return null;
  const r = db.prepare('SELECT utente_id, scade FROM recuperi_password WHERE token_hash = ?').get(impronta(token));
  return r && r.scade > Date.now() ? r : null;
}

router.get('/password-dimenticata', (req, res) => {
  if (req.user) return res.redirect('/');
  res.render('password-dimenticata', { titolo: 'Password dimenticata', inviata: false, errore: null, postaAttiva: posta.attiva });
});

router.post('/password-dimenticata', async (req, res, next) => {
  try {
    if (req.user) return res.redirect('/');
    const mostra = (dati, status = 200) => res.status(status).render('password-dimenticata', { titolo: 'Password dimenticata', inviata: false, errore: null, postaAttiva: posta.attiva, ...dati });
    if (!posta.attiva) return mostra({}, 503);
    if (bloccato(req.ip)) return mostra({ errore: 'Troppi tentativi. Riprova tra qualche minuto.' }, 429);
    registraErrore(req.ip); // ogni richiesta conta: niente raffiche di email

    const scritto = testo(req.body.chi, 120) || '';
    const utenti = scritto.includes('@')
      ? db.prepare('SELECT id, username, nome, email FROM utenti WHERE email = ? COLLATE NOCASE').all(scritto)
      : db.prepare('SELECT id, username, nome, email FROM utenti WHERE username IN (?, ?)').all(scritto, parole(scritto).join('.'));

    db.prepare('DELETE FROM recuperi_password WHERE scade < ?').run(Date.now());
    const base = (process.env.INDIRIZZO_SITO || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
    for (const u of utenti.filter((x) => x.email)) {
      const token = crypto.randomBytes(32).toString('hex');
      db.prepare('DELETE FROM recuperi_password WHERE utente_id = ?').run(u.id);
      db.prepare('INSERT INTO recuperi_password (token_hash, utente_id, scade) VALUES (?, ?, ?)').run(impronta(token), u.id, Date.now() + DURATA_LINK);
      await posta.invia({
        a: u.email,
        oggetto: 'U.S.O. Sforzatica – nuova password',
        testo: `Ciao ${u.nome},\n\nper scegliere una nuova password del gestionale apri questo link entro un'ora:\n\n${base}/reimposta/${token}\n\nIl tuo nome utente è: ${u.username}\n\nSe non hai chiesto tu il recupero, ignora questa email: la password resta quella di prima.\n\nU.S.O. Sforzatica`,
      }).catch((err) => console.error('Invio email di recupero non riuscito:', err.message));
    }
    // Stessa risposta in ogni caso: non si rivela se un account esiste.
    mostra({ inviata: true });
  } catch (err) { next(err); }
});

router.get('/reimposta/:token', (req, res) => {
  res.render('reimposta', { titolo: 'Nuova password', valido: Boolean(recuperoValido(req.params.token)), errore: null });
});

router.post('/reimposta/:token', (req, res) => {
  const r = recuperoValido(req.params.token);
  if (!r) return res.status(400).render('reimposta', { titolo: 'Nuova password', valido: false, errore: null });
  const errore = controllaPassword(req.body.password, req.body.conferma);
  if (errore) return res.status(400).render('reimposta', { titolo: 'Nuova password', valido: true, errore });

  db.transaction(() => {
    db.prepare('UPDATE utenti SET password_hash = ?, cambio_password = 0 WHERE id = ?').run(bcrypt.hashSync(req.body.password, 10), r.utente_id);
    db.prepare('DELETE FROM recuperi_password WHERE utente_id = ?').run(r.utente_id);
    // Chi era dentro con la vecchia password viene fatto uscire.
    db.prepare("DELETE FROM sessioni WHERE json_extract(data, '$.utenteId') = ?").run(r.utente_id);
  })();
  req.session.messaggio = 'Password cambiata: ora puoi entrare.';
  res.redirect('/login');
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('sid');
    res.redirect('/login');
  });
});

router.get('/profilo', richiedeLogin, (req, res) => {
  res.render('profilo', { titolo: 'Il mio profilo', errore: null, erroreEmail: null });
});

router.post('/profilo/email', richiedeLogin, (req, res) => {
  const nuova = email(req.body.email);
  const cellulare = soloCifre(req.body.telefono);
  const hash = db.prepare('SELECT password_hash FROM utenti WHERE id = ?').get(req.user.id).password_hash;
  let errore = null;
  if (!nuova) errore = 'Scrivi un indirizzo email valido.';
  else if (cellulare.length < 8 || cellulare.length > 15) errore = 'Scrivi un numero di cellulare valido.';
  else if (!bcrypt.compareSync(String(req.body.attuale || ''), hash)) errore = 'La password non è corretta.';
  if (errore) return res.status(400).render('profilo', { titolo: 'Il mio profilo', errore: null, erroreEmail: errore });
  db.transaction(() => {
    db.prepare('UPDATE utenti SET email = ?, telefono = ? WHERE id = ?').run(nuova, cellulare, req.user.id);
    // Genitori: il cellulare è anche il numero di emergenza sulla scheda dei figli.
    const figli = db.prepare(`SELECT g.id, g.genitore1_nome, g.genitore2_nome FROM giocatori g
                              JOIN genitori_giocatori gg ON gg.giocatore_id = g.id WHERE gg.utente_id = ?`).all(req.user.id);
    for (const g of figli) {
      if (g.genitore2_nome && nomeCorrisponde(g.genitore2_nome, req.user.nome) && !(g.genitore1_nome && nomeCorrisponde(g.genitore1_nome, req.user.nome))) {
        db.prepare('UPDATE giocatori SET genitore2_telefono = ? WHERE id = ?').run(cellulare, g.id);
      } else if (!g.genitore1_nome || nomeCorrisponde(g.genitore1_nome, req.user.nome)) {
        db.prepare('UPDATE giocatori SET genitore1_nome = ?, genitore1_telefono = ? WHERE id = ?').run(g.genitore1_nome || req.user.nome, cellulare, g.id);
      } else if (!g.genitore2_nome) {
        db.prepare('UPDATE giocatori SET genitore2_nome = ?, genitore2_telefono = ? WHERE id = ?').run(req.user.nome, cellulare, g.id);
      }
    }
  })();
  req.session.messaggio = 'Cellulare ed email salvati.';
  res.redirect(req.user.cambio_password ? '/profilo' : '/');
});

router.post('/profilo', richiedeLogin, (req, res) => {
  const { attuale = '', nuova = '', conferma = '' } = req.body;
  const hash = db.prepare('SELECT password_hash FROM utenti WHERE id = ?').get(req.user.id).password_hash;
  let errore = null;
  if (!bcrypt.compareSync(String(attuale), hash)) errore = 'La password attuale non è corretta.';
  else if (String(nuova).length < 8) errore = 'La nuova password deve avere almeno 8 caratteri.';
  else if (nuova !== conferma) errore = 'Le due password nuove non coincidono.';
  else if (nuova === attuale) errore = 'Scegli una password diversa da quella attuale.';
  if (errore) return res.status(400).render('profilo', { titolo: 'Il mio profilo', errore, erroreEmail: null });

  db.prepare('UPDATE utenti SET password_hash = ?, cambio_password = 0 WHERE id = ?')
    .run(bcrypt.hashSync(String(nuova), 10), req.user.id);
  req.session.messaggio = 'Password aggiornata.';
  res.redirect(req.user.email && req.user.telefono ? '/' : '/profilo');
});

router.sbloccaAccessi = () => tentativi.clear();

module.exports = router;
