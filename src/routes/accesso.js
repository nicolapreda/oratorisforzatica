const router = require('express').Router();
const bcrypt = require('bcryptjs');
const db = require('../db');
const { testo } = require('../lib');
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

  const utente = db.prepare('SELECT id, password_hash FROM utenti WHERE username = ?').get(username);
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
