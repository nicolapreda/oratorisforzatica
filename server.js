try { process.loadEnvFile(); } catch { /* nessun file .env: si usano le variabili d'ambiente */ }

const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const session = require('express-session');

const db = require('./src/db');
const lib = require('./src/lib');
const { richiedeLogin } = require('./src/permessi');

const haLogo = require('node:fs').existsSync(path.join(__dirname, 'public', 'logo.png'));
// Cambia a ogni avvio: obbliga i browser a riscaricare stile e logo dopo un aggiornamento.
const versione = Date.now().toString(36);
const produzione = process.env.NODE_ENV === 'production';
const SETTE_GIORNI = 7 * 24 * 60 * 60 * 1000;

if (produzione && (!process.env.SESSION_SECRET || process.env.SESSION_SECRET === 'cambiami')) {
  console.error('Imposta SESSION_SECRET nel file .env prima di avviare in produzione.');
  process.exit(1);
}

// Sessioni salvate su SQLite, così sopravvivono ai riavvii del server.
class SessioniSqlite extends session.Store {
  get(sid, cb) {
    const r = db.prepare('SELECT data, scade FROM sessioni WHERE sid = ?').get(sid);
    cb(null, r && r.scade > Date.now() ? JSON.parse(r.data) : null);
  }
  set(sid, sess, cb) {
    const scade = sess.cookie?.expires ? new Date(sess.cookie.expires).getTime() : Date.now() + SETTE_GIORNI;
    db.prepare(`INSERT INTO sessioni (sid, data, scade) VALUES (?, ?, ?)
                ON CONFLICT(sid) DO UPDATE SET data = excluded.data, scade = excluded.scade`)
      .run(sid, JSON.stringify(sess), scade);
    cb?.(null);
  }
  destroy(sid, cb) {
    db.prepare('DELETE FROM sessioni WHERE sid = ?').run(sid);
    cb?.(null);
  }
}
db.prepare('DELETE FROM sessioni WHERE scade < ?').run(Date.now());

const { menu, haAltro, ICONE } = require('./src/menu');
// Chi può usare l'anteprima "vedi come allenatore / genitore".
const CHI_ANTEPRIMA = (process.env.CHI_ANTEPRIMA || 'andrea,nicholas').split(',').map((x) => x.trim()).filter(Boolean);

const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.set('trust proxy', 1); // dietro nginx
app.disable('x-powered-by');

app.use(express.static(path.join(__dirname, 'public'), { maxAge: produzione ? '1h' : 0 }));
// Accesso di servizio per la manutenzione: ha la sua chiave, non usa sessioni né cookie.
app.use('/assistente', require('./src/routes/assistente'));
app.use(express.urlencoded({ extended: false, limit: '100kb' }));

app.use(session({
  name: 'sid',
  secret: process.env.SESSION_SECRET || 'solo-per-sviluppo',
  store: new SessioniSqlite(),
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: { httpOnly: true, sameSite: 'lax', secure: produzione, maxAge: SETTE_GIORNI },
}));

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Cache-Control': 'no-store',
  });

  // Utente corrente: riletto dal database a ogni richiesta, così un cambio
  // di ruolo o una cancellazione hanno effetto immediato.
  req.user = req.session.utenteId
    ? db.prepare('SELECT id, username, nome, email, telefono, ruolo, cambio_password FROM utenti WHERE id = ?').get(req.session.utenteId)
    : null;

  // Anteprima: alcuni amministratori possono guardare il gestionale come lo vede
  // un allenatore (di una squadra) o un genitore (di un atleta). Vale solo per la loro sessione.
  if (req.user) req.user.puoAnteprima = req.user.ruolo === 'admin' && CHI_ANTEPRIMA.includes(req.user.username);
  if (req.user?.puoAnteprima && req.session.anteprima) {
    const a = req.session.anteprima;
    req.user = { ...req.user, ruolo: a.ruolo, anteprima: a };
  }

  if (!req.session.csrf) req.session.csrf = crypto.randomBytes(24).toString('hex');
  res.locals.user = req.user;
  res.locals.csrf = req.session.csrf;
  res.locals.percorso = req.path;
  res.locals.lib = lib;
  res.locals.menu = req.user ? menu(req.user.ruolo) : [];
  res.locals.icone = ICONE;
  res.locals.haAltro = req.user ? haAltro(req.user.ruolo) : false;
  res.locals.haLogo = haLogo;
  res.locals.versione = versione;
  res.locals.messaggio = req.session.messaggio || null;
  delete req.session.messaggio;

  // Token anti-CSRF: ogni form lo include, ogni POST lo verifica.
  // L'unica eccezione è il caricamento del certificato: lì il form è multipart,
  // il corpo viene letto dopo, e la rotta richiama da sé req.verificaCsrf().
  req.verificaCsrf = () => {
    const inviato = Buffer.from(String(req.body?._csrf || ''));
    const atteso = Buffer.from(req.session.csrf);
    return inviato.length === atteso.length && crypto.timingSafeEqual(inviato, atteso);
  };
  const eCaricamento = /^\/giocatori\/\d+\/certificato$/.test(req.path) && req.is('multipart/form-data');
  if (req.method === 'POST' && !eCaricamento && !req.verificaCsrf()) {
    return next(Object.assign(new Error('Sessione scaduta, ricarica la pagina e riprova.'), { status: 403 }));
  }

  next();
});

const accesso = require('./src/routes/accesso');
app.locals.sbloccaAccessi = accesso.sbloccaAccessi;
app.use(accesso);

// Da qui in poi serve essere autenticati.
app.use(richiedeLogin);
app.use((req, res, next) => {
  // Password provvisoria da cambiare, email o cellulare mancanti: prima si sistema il profilo.
  if ((req.user.cambio_password || !req.user.email || !req.user.telefono) && !req.path.startsWith('/profilo') && req.path !== '/anteprima') return res.redirect('/profilo');
  next();
});

// Sul telefono: le sezioni che non stanno nella barra in basso, il profilo e l'uscita.
app.get('/altro', (req, res) => {
  const scelte = req.user.puoAnteprima && !req.user.anteprima ? {
    squadre: db.prepare('SELECT id, nome FROM squadre ORDER BY nome').all(),
    giocatori: db.prepare(`SELECT g.id, g.cognome, g.nome, s.nome AS squadra FROM giocatori g
                           LEFT JOIN squadre s ON s.id = g.squadra_id ORDER BY g.cognome, g.nome`).all(),
  } : null;
  res.render('altro', { titolo: 'Altro', scelte });
});
app.post('/anteprima', (req, res, next) => {
  if (!req.user.puoAnteprima) return next(Object.assign(new Error('Accesso negato'), { status: 403 }));
  if (req.body.come === 'allenatore') {
    const sq = db.prepare('SELECT id, nome FROM squadre WHERE id = ?').get(Number(req.body.squadra_id));
    if (sq) req.session.anteprima = { ruolo: 'allenatore', squadre: [sq.id], descrizione: `allenatore · ${sq.nome}` };
  } else if (req.body.come === 'genitore') {
    const g = db.prepare('SELECT id, nome, cognome FROM giocatori WHERE id = ?').get(Number(req.body.giocatore_id));
    if (g) req.session.anteprima = { ruolo: 'genitore', figli: [g.id], descrizione: `genitore di ${g.nome} ${g.cognome}` };
  } else {
    delete req.session.anteprima;
  }
  res.redirect('/');
});

app.use(require('./src/routes/home'));
app.use('/squadre', require('./src/routes/squadre'));
app.use('/giocatori', require('./src/routes/giocatori'));
app.use('/calendario', require('./src/routes/calendario'));
app.use('/campi', require('./src/routes/campi'));
app.use('/richieste', require('./src/routes/richieste'));
app.use('/utenti', require('./src/routes/utenti'));

app.use((req, res, next) => next(Object.assign(new Error('Pagina non trovata'), { status: 404 })));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).render('errore', {
    titolo: status === 404 ? 'Pagina non trovata' : status === 403 ? 'Accesso negato' : 'Errore',
    status,
    testo: status >= 500 ? 'Qualcosa è andato storto. Riprova tra poco.' : err.message,
  });
});

const porta = Number(process.env.PORT) || 3000;
// In locale si ascolta solo su 127.0.0.1; nel container serve HOST=0.0.0.0.
const host = process.env.HOST || '127.0.0.1';
app.listen(porta, host, () => console.log(`Gestionale attivo su http://${host}:${porta}`));
