const router = require('express').Router();
const db = require('../db');
const { testo, intero, TAGLIE, STATI_RICHIESTA } = require('../lib');
const { richiedeRuolo, puoVedereGiocatore, filtroGiocatori } = require('../permessi');

function nonTrovata() {
  return Object.assign(new Error('Richiesta non trovata'), { status: 404 });
}

router.get('/', (req, res) => {
  const f = filtroGiocatori(req.user);
  const stato = Object.hasOwn(STATI_RICHIESTA, req.query.stato) ? req.query.stato : '';
  const richieste = db.prepare(`
    SELECT r.*, g.nome, g.cognome, s.nome AS squadra_nome, u.nome AS richiedente FROM richieste r
    JOIN giocatori g ON g.id = r.giocatore_id
    LEFT JOIN squadre s ON s.id = g.squadra_id
    LEFT JOIN utenti u ON u.id = r.utente_id
    WHERE ${f.sql} ${stato ? 'AND r.stato = ?' : ''}
    ORDER BY (r.stato = 'in_attesa') DESC, r.creata_il DESC LIMIT 300
  `).all(...f.parametri, ...(stato ? [stato] : []));
  const giocatori = db.prepare(`
    SELECT g.id, g.nome, g.cognome, g.taglia, s.nome AS squadra_nome FROM giocatori g
    LEFT JOIN squadre s ON s.id = g.squadra_id WHERE ${f.sql} ORDER BY g.cognome, g.nome
  `).all(...f.parametri);
  res.render('richieste', { titolo: 'Richieste di materiale', richieste, stato, giocatori });
});

// Chiunque veda la scheda di un giocatore può chiedere materiale per lui.
router.post('/', (req, res, next) => {
  const giocatore = db.prepare('SELECT * FROM giocatori WHERE id = ?').get(intero(req.body.giocatore_id));
  if (!puoVedereGiocatore(req.user, giocatore)) return next(Object.assign(new Error('Giocatore non trovato'), { status: 404 }));

  const torna = req.body.da === 'richieste' ? '/richieste' : `/giocatori/${giocatore.id}#richieste`;
  // "Altro": l'articolo si scrive a mano.
  const articolo = testo(req.body.articolo === 'Altro' ? req.body.articolo_altro : req.body.articolo, 80);
  const quantita = intero(req.body.quantita) || 1;
  if (!articolo || quantita < 1 || quantita > 20) {
    req.session.messaggio = 'Richiesta non inviata: indica l’articolo e una quantità da 1 a 20.';
    return res.redirect(torna);
  }
  db.prepare(`INSERT INTO richieste (giocatore_id, utente_id, articolo, taglia, quantita, note) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(giocatore.id, req.user.id, articolo, TAGLIE.includes(req.body.taglia) ? req.body.taglia : null, quantita, testo(req.body.note, 300));
  req.session.messaggio = 'Richiesta inviata alla segreteria.';
  res.redirect(torna);
});

router.post('/:id/stato', richiedeRuolo('admin'), (req, res, next) => {
  if (!Object.hasOwn(STATI_RICHIESTA, req.body.stato)) return next(Object.assign(new Error('Stato non valido'), { status: 400 }));
  const esito = db.prepare('UPDATE richieste SET stato = ?, risposta = ? WHERE id = ?')
    .run(req.body.stato, testo(req.body.risposta, 300), req.params.id);
  if (!esito.changes) return next(nonTrovata());
  req.session.messaggio = 'Richiesta aggiornata.';
  res.redirect('/richieste');
});

// Chi l'ha inviata può ritirarla finché è in attesa; l'admin può sempre eliminarla.
router.post('/:id/elimina', (req, res, next) => {
  const r = db.prepare('SELECT * FROM richieste WHERE id = ?').get(req.params.id);
  const propria = r && r.utente_id === req.user.id && r.stato === 'in_attesa';
  if (!r || !(req.user.ruolo === 'admin' || propria)) return next(nonTrovata());
  db.prepare('DELETE FROM richieste WHERE id = ?').run(r.id);
  req.session.messaggio = 'Richiesta annullata.';
  res.redirect(req.user.ruolo === 'admin' ? '/richieste' : `/giocatori/${r.giocatore_id}#richieste`);
});

module.exports = router;
