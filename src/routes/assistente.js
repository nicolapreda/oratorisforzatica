// Accesso di servizio: permette di fare manutenzione sui dati via internet, senza entrare nel server.
// È spento finché nel file .env non c'è CHIAVE_ASSISTENTE (almeno 40 caratteri casuali).
// Non esegue comandi liberi: solo le operazioni elencate qui sotto, e ognuna viene registrata.

const crypto = require('node:crypto');
const express = require('express');
const db = require('../db');
const man = require('../manutenzione');

const router = express.Router();
const CHIAVE = process.env.CHIAVE_ASSISTENTE || '';
const attivo = CHIAVE.length >= 40;

const errori = new Map(); // ip -> { n, fino }
const MAX_ERRORI = 5;
const FINESTRA = 60 * 60 * 1000;

function registra(azione, ip, esito) {
  db.prepare('INSERT INTO registro_assistente (azione, ip, esito) VALUES (?, ?, ?)').run(azione, ip, String(esito).slice(0, 300));
}

router.use((req, res, next) => {
  if (!attivo) return res.status(404).json({ errore: 'Non trovato' });
  const e = errori.get(req.ip);
  if (e && Date.now() < e.fino && e.n >= MAX_ERRORI) return res.status(429).json({ errore: 'Troppi tentativi' });
  const data = Buffer.from((req.get('authorization') || '').replace(/^Bearer /, ''));
  const attesa = Buffer.from(CHIAVE);
  if (data.length !== attesa.length || !crypto.timingSafeEqual(data, attesa)) {
    if (!e || Date.now() > e.fino) errori.set(req.ip, { n: 1, fino: Date.now() + FINESTRA });
    else e.n += 1;
    registra('accesso negato', req.ip, 'chiave sbagliata');
    return res.status(401).json({ errore: 'Non autorizzato' });
  }
  next();
});
router.use(express.json({ limit: '2mb' }));

const AZIONI = {
  stato: () => man.stato(),
  'copia-di-sicurezza': (b) => man.copiaDiSicurezza(b.etichetta),
  'importa-rose': (b) => man.importaRose(b.squadre),
  'importa-campi': (b) => man.importaCampi(b.fasce),
  'metti-finti': () => man.mettiFinti(),
  'togli-finti': (b) => man.togliFinti(b.squadra),
  'reimposta-utente': (b) => man.reimpostaUtente(b.username, b.email),
  'sblocca-accessi': (b, req) => { req.app.locals.sbloccaAccessi(); return { sbloccati: true }; },
  registro: () => db.prepare('SELECT quando, azione, ip, esito FROM registro_assistente ORDER BY id DESC LIMIT 50').all(),
};
// Prima di cambiare i dati si fa sempre una copia di sicurezza.
const CAMBIANO_I_DATI = ['importa-rose', 'importa-campi', 'metti-finti', 'togli-finti'];

router.post('/:azione', async (req, res) => {
  const nome = req.params.azione;
  if (!Object.hasOwn(AZIONI, nome)) return res.status(404).json({ errore: 'Azione sconosciuta', azioni: Object.keys(AZIONI) });
  try {
    if (CAMBIANO_I_DATI.includes(nome)) await man.copiaDiSicurezza(`prima-${nome}`);
    const risultato = await AZIONI[nome](req.body || {}, req);
    // Nel registro non finiscono mai password o dati personali.
    registra(nome, req.ip, nome === 'reimposta-utente' ? `ok ${risultato.username}` : 'ok');
    res.json({ ok: true, risultato });
  } catch (err) {
    registra(nome, req.ip, `errore: ${err.message}`);
    res.status(400).json({ errore: err.message });
  }
});

module.exports = router;
