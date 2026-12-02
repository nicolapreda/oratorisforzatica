const router = require('express').Router();
const db = require('../db');
const { testo, statoVisita, oggi } = require('../lib');
const { richiedeRuolo, squadreGestite, puoGestireSquadra, filtroSquadre } = require('../permessi');

const staff = richiedeRuolo('admin', 'allenatore');
const soloAdmin = richiedeRuolo('admin');

function nonTrovata() {
  return Object.assign(new Error('Squadra non trovata'), { status: 404 });
}

function leggiForm(body) {
  return {
    nome: testo(body.nome, 80), categoria: testo(body.categoria, 80), stagione: testo(body.stagione, 20),
    responsabile: testo(body.responsabile, 120), telefono_responsabile: testo(body.telefono_responsabile, 30),
    aiutante: testo(body.aiutante, 120), orari: testo(body.orari, 600),
  };
}

router.get('/', staff, (req, res) => {
  const f = filtroSquadre(squadreGestite(req.user), 's.id');
  const squadre = db.prepare(`
    SELECT s.*,
      (SELECT COUNT(*) FROM giocatori g WHERE g.squadra_id = s.id) AS n_giocatori,
      (SELECT GROUP_CONCAT(u.nome, ', ') FROM allenatori_squadre a JOIN utenti u ON u.id = a.utente_id WHERE a.squadra_id = s.id) AS allenatori
    FROM squadre s WHERE ${f.sql} ORDER BY s.nome
  `).all(...f.parametri);
  const scadenze = db.prepare('SELECT squadra_id, scadenza_visita FROM giocatori WHERE squadra_id IS NOT NULL').all();
  for (const s of squadre) {
    s.visiteDaSistemare = scadenze.filter((g) => g.squadra_id === s.id && statoVisita(g.scadenza_visita).codice !== 'valida').length;
  }
  res.render('squadre', { titolo: req.user.ruolo === 'admin' ? 'Squadre' : 'Le mie squadre', squadre });
});

router.get('/nuova', soloAdmin, (req, res) => {
  res.render('squadra-form', { titolo: 'Nuova squadra', squadra: {}, errore: null });
});

router.post('/nuova', soloAdmin, (req, res) => {
  const s = leggiForm(req.body);
  if (!s.nome) return res.status(400).render('squadra-form', { titolo: 'Nuova squadra', squadra: s, errore: 'Il nome è obbligatorio.' });
  const { lastInsertRowid } = db.prepare(`INSERT INTO squadre (nome, categoria, stagione, responsabile, telefono_responsabile, aiutante, orari)
    VALUES (@nome, @categoria, @stagione, @responsabile, @telefono_responsabile, @aiutante, @orari)`).run(s);
  req.session.messaggio = 'Squadra creata.';
  res.redirect(`/squadre/${lastInsertRowid}`);
});

router.get('/:id', staff, (req, res, next) => {
  const squadra = db.prepare('SELECT * FROM squadre WHERE id = ?').get(req.params.id);
  // 404 anche quando la squadra esiste ma non è dell'allenatore: non si rivela che c'è.
  if (!squadra || !puoGestireSquadra(req.user, squadra.id)) return next(nonTrovata());

  const giocatori = db.prepare('SELECT * FROM giocatori WHERE squadra_id = ? ORDER BY cognome, nome').all(squadra.id)
    .map((g) => ({ ...g, visita: statoVisita(g.scadenza_visita) }));
  const allenatori = db.prepare(`
    SELECT u.nome, u.telefono, u.email FROM allenatori_squadre a
    JOIN utenti u ON u.id = a.utente_id WHERE a.squadra_id = ? ORDER BY u.nome
  `).all(squadra.id);
  const eventi = db.prepare('SELECT * FROM allenamenti WHERE squadra_id = ? AND data >= ? ORDER BY data, ora LIMIT 6').all(squadra.id, oggi());

  res.render('squadra', { titolo: squadra.nome, squadra, giocatori, allenatori, eventi });
});

router.get('/:id/modifica', soloAdmin, (req, res, next) => {
  const squadra = db.prepare('SELECT * FROM squadre WHERE id = ?').get(req.params.id);
  if (!squadra) return next(nonTrovata());
  res.render('squadra-form', { titolo: `Modifica ${squadra.nome}`, squadra, errore: null });
});

router.post('/:id/modifica', soloAdmin, (req, res, next) => {
  const squadra = db.prepare('SELECT * FROM squadre WHERE id = ?').get(req.params.id);
  if (!squadra) return next(nonTrovata());
  const s = leggiForm(req.body);
  if (!s.nome) {
    return res.status(400).render('squadra-form', { titolo: `Modifica ${squadra.nome}`, squadra: { ...s, id: squadra.id }, errore: 'Il nome è obbligatorio.' });
  }
  db.prepare(`UPDATE squadre SET nome=@nome, categoria=@categoria, stagione=@stagione, responsabile=@responsabile,
    telefono_responsabile=@telefono_responsabile, aiutante=@aiutante, orari=@orari WHERE id=@id`).run({ ...s, id: squadra.id });
  req.session.messaggio = 'Squadra aggiornata.';
  res.redirect(`/squadre/${squadra.id}`);
});

router.post('/:id/elimina', soloAdmin, (req, res) => {
  db.prepare('DELETE FROM squadre WHERE id = ?').run(req.params.id);
  req.session.messaggio = 'Squadra eliminata. I giocatori sono rimasti in anagrafica, senza squadra.';
  res.redirect('/squadre');
});

module.exports = router;
