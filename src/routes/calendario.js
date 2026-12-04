const router = require('express').Router();
const db = require('../db');
const { testo, intero, data, ora, oggi, TIPI_EVENTO } = require('../lib');
const { richiedeRuolo, squadreVisibili, squadreGestite, puoGestireSquadra, filtroSquadre } = require('../permessi');

const { appuntamenti, gareInCasa } = require('../agenda');

const staff = richiedeRuolo('admin', 'allenatore');

function pagina(req, res, { errore = null, bozza = {}, status = 200 } = {}) {
  // Tre settimane per chi segue poche squadre; una per la segreteria, che le vede tutte.
  const visibili = squadreVisibili(req.user);
  const eventi = appuntamenti(visibili, visibili === null ? 7 : 21);
  const gare = gareInCasa(visibili);

  let squadre = [];
  if (req.user.ruolo !== 'genitore') {
    const fs = filtroSquadre(squadreGestite(req.user), 'id');
    squadre = db.prepare(`SELECT id, nome FROM squadre WHERE ${fs.sql} ORDER BY nome`).all(...fs.parametri);
  }
  res.status(status).render('calendario', { titolo: 'Calendario', eventi, gare, squadre, errore, bozza });
}

router.get('/', (req, res) => pagina(req, res));

router.post('/', staff, (req, res) => {
  const e = {
    squadra_id: intero(req.body.squadra_id),
    tipo: Object.hasOwn(TIPI_EVENTO, req.body.tipo) ? req.body.tipo : 'allenamento',
    data: data(req.body.data),
    ora: ora(req.body.ora),
    luogo: testo(req.body.luogo, 120),
    note: testo(req.body.note, 300),
  };
  // Ripetizione settimanale: crea lo stesso evento per N settimane di fila.
  const settimane = Math.min(Math.max(intero(req.body.settimane) || 1, 1), 40);

  let errore = null;
  if (!e.squadra_id || !puoGestireSquadra(req.user, e.squadra_id) || !db.prepare('SELECT 1 FROM squadre WHERE id = ?').get(e.squadra_id)) {
    errore = 'Scegli una delle tue squadre.';
  } else if (!e.data) errore = 'Indica una data valida.';
  if (errore) return pagina(req, res, { errore, bozza: { ...e, settimane }, status: 400 });

  const inserisci = db.prepare(`INSERT INTO allenamenti (squadra_id, tipo, data, ora, luogo, note)
                                VALUES (@squadra_id, @tipo, date(@data, @sposta), @ora, @luogo, @note)`);
  db.transaction(() => {
    for (let i = 0; i < settimane; i++) inserisci.run({ ...e, sposta: `+${i * 7} days` });
  })();
  req.session.messaggio = settimane > 1 ? `Aggiunti ${settimane} appuntamenti.` : 'Appuntamento aggiunto.';
  res.redirect('/calendario');
});

router.post('/:id/elimina', staff, (req, res, next) => {
  const evento = db.prepare('SELECT * FROM allenamenti WHERE id = ?').get(req.params.id);
  if (!evento || !puoGestireSquadra(req.user, evento.squadra_id)) {
    return next(Object.assign(new Error('Appuntamento non trovato'), { status: 404 }));
  }
  db.prepare('DELETE FROM allenamenti WHERE id = ?').run(evento.id);
  req.session.messaggio = 'Appuntamento eliminato.';
  res.redirect('/calendario');
});

module.exports = router;
