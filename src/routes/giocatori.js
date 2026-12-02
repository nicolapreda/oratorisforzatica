const router = require('express').Router();
const db = require('../db');
const { testo, intero, data, statoVisita, oggi, TAGLIE } = require('../lib');
const { richiedeRuolo, puoVedereGiocatore, filtroGiocatori, squadreGestite, filtroSquadre } = require('../permessi');

const staff = richiedeRuolo('admin', 'allenatore');
const soloAdmin = richiedeRuolo('admin');

function nonTrovato() {
  return Object.assign(new Error('Giocatore non trovato'), { status: 404 });
}

function tutteLeSquadre() {
  return db.prepare('SELECT id, nome FROM squadre ORDER BY nome').all();
}

function leggiForm(body) {
  const g = {
    nome: testo(body.nome, 60),
    cognome: testo(body.cognome, 60),
    data_nascita: data(body.data_nascita),
    squadra_id: intero(body.squadra_id),
    numero_maglia: intero(body.numero_maglia),
    taglia: TAGLIE.includes(body.taglia) ? body.taglia : null,
    scadenza_visita: data(body.scadenza_visita),
    tipo_visita: ['agonistica', 'non agonistica'].includes(body.tipo_visita) ? body.tipo_visita : null,
    note: testo(body.note, 1000),
  };
  let errore = null;
  if (!g.nome || !g.cognome) errore = 'Nome e cognome sono obbligatori.';
  else if (g.numero_maglia !== null && (g.numero_maglia < 0 || g.numero_maglia > 99)) errore = 'Il numero di maglia va da 0 a 99.';
  else if (g.squadra_id !== null && !db.prepare('SELECT 1 FROM squadre WHERE id = ?').get(g.squadra_id)) errore = 'Squadra non valida.';
  else if (g.squadra_id !== null && g.numero_maglia !== null) {
    const doppio = db.prepare('SELECT id, nome, cognome FROM giocatori WHERE squadra_id = ? AND numero_maglia = ? AND id IS NOT ?')
      .get(g.squadra_id, g.numero_maglia, intero(body._id));
    if (doppio) errore = `Il numero ${g.numero_maglia} in questa squadra è già di ${doppio.nome} ${doppio.cognome}.`;
  }
  return { g, errore };
}

router.get('/', staff, (req, res) => {
  const f = filtroGiocatori(req.user);
  const filtri = {
    q: testo(req.query.q, 60) || '',
    squadra: intero(req.query.squadra),
    visita: ['da_sistemare', 'valida'].includes(req.query.visita) ? req.query.visita : '',
  };
  const condizioni = [f.sql];
  const parametri = [...f.parametri];
  if (filtri.q) {
    condizioni.push("(g.nome || ' ' || g.cognome LIKE ? OR g.cognome || ' ' || g.nome LIKE ?)");
    parametri.push(`%${filtri.q}%`, `%${filtri.q}%`);
  }
  if (filtri.squadra) { condizioni.push('g.squadra_id = ?'); parametri.push(filtri.squadra); }

  let giocatori = db.prepare(`
    SELECT g.*, s.nome AS squadra_nome FROM giocatori g
    LEFT JOIN squadre s ON s.id = g.squadra_id
    WHERE ${condizioni.join(' AND ')} ORDER BY g.cognome, g.nome
  `).all(...parametri).map((g) => ({ ...g, visita: statoVisita(g.scadenza_visita) }));
  if (filtri.visita === 'valida') giocatori = giocatori.filter((g) => g.visita.codice === 'valida');
  if (filtri.visita === 'da_sistemare') giocatori = giocatori.filter((g) => g.visita.codice !== 'valida');

  const fs = filtroSquadre(squadreGestite(req.user), 'id');
  const squadre = db.prepare(`SELECT id, nome FROM squadre WHERE ${fs.sql} ORDER BY nome`).all(...fs.parametri);
  res.render('giocatori', { titolo: 'Giocatori', giocatori, squadre, filtri });
});

router.get('/nuovo', soloAdmin, (req, res) => {
  res.render('giocatore-form', {
    titolo: 'Nuovo giocatore', giocatore: { squadra_id: intero(req.query.squadra) }, squadre: tutteLeSquadre(), errore: null,
  });
});

router.post('/nuovo', soloAdmin, (req, res) => {
  const { g, errore } = leggiForm(req.body);
  if (errore) return res.status(400).render('giocatore-form', { titolo: 'Nuovo giocatore', giocatore: g, squadre: tutteLeSquadre(), errore });
  const { lastInsertRowid } = db.prepare(`
    INSERT INTO giocatori (nome, cognome, data_nascita, squadra_id, numero_maglia, taglia, scadenza_visita, tipo_visita, note)
    VALUES (@nome, @cognome, @data_nascita, @squadra_id, @numero_maglia, @taglia, @scadenza_visita, @tipo_visita, @note)
  `).run(g);
  req.session.messaggio = 'Giocatore aggiunto.';
  res.redirect(`/giocatori/${lastInsertRowid}`);
});

router.get('/:id', (req, res, next) => {
  const giocatore = db.prepare(`
    SELECT g.*, s.nome AS squadra_nome FROM giocatori g
    LEFT JOIN squadre s ON s.id = g.squadra_id WHERE g.id = ?
  `).get(req.params.id);
  // 404 (non 403) anche quando esiste ma non è visibile: non si rivela che c'è.
  if (!puoVedereGiocatore(req.user, giocatore)) return next(nonTrovato());

  const eStaff = req.user.ruolo !== 'genitore';
  res.render('giocatore', {
    titolo: `${giocatore.nome} ${giocatore.cognome}`,
    giocatore: { ...giocatore, visita: statoVisita(giocatore.scadenza_visita) },
    richieste: db.prepare(`
      SELECT r.*, u.nome AS richiedente FROM richieste r
      LEFT JOIN utenti u ON u.id = r.utente_id
      WHERE r.giocatore_id = ? ORDER BY r.creata_il DESC
    `).all(giocatore.id),
    eventi: giocatore.squadra_id
      ? db.prepare('SELECT * FROM allenamenti WHERE squadra_id = ? AND data >= ? ORDER BY data, ora LIMIT 4').all(giocatore.squadra_id, oggi())
      : [],
    // Contatti dei genitori e note interne: solo per admin e allenatori.
    genitori: eStaff
      ? db.prepare(`SELECT u.nome, u.telefono, u.email FROM genitori_giocatori gg
                    JOIN utenti u ON u.id = gg.utente_id WHERE gg.giocatore_id = ? ORDER BY u.nome`).all(giocatore.id)
      : [],
    eStaff,
  });
});

router.get('/:id/modifica', soloAdmin, (req, res, next) => {
  const giocatore = db.prepare('SELECT * FROM giocatori WHERE id = ?').get(req.params.id);
  if (!giocatore) return next(nonTrovato());
  res.render('giocatore-form', { titolo: `Modifica ${giocatore.nome} ${giocatore.cognome}`, giocatore, squadre: tutteLeSquadre(), errore: null });
});

router.post('/:id/modifica', soloAdmin, (req, res, next) => {
  const esistente = db.prepare('SELECT id, nome, cognome FROM giocatori WHERE id = ?').get(req.params.id);
  if (!esistente) return next(nonTrovato());
  const { g, errore } = leggiForm({ ...req.body, _id: esistente.id });
  if (errore) {
    return res.status(400).render('giocatore-form', {
      titolo: `Modifica ${esistente.nome} ${esistente.cognome}`, giocatore: { ...g, id: esistente.id }, squadre: tutteLeSquadre(), errore,
    });
  }
  db.prepare(`
    UPDATE giocatori SET nome=@nome, cognome=@cognome, data_nascita=@data_nascita, squadra_id=@squadra_id,
      numero_maglia=@numero_maglia, taglia=@taglia, scadenza_visita=@scadenza_visita, tipo_visita=@tipo_visita, note=@note
    WHERE id=@id
  `).run({ ...g, id: esistente.id });
  req.session.messaggio = 'Scheda aggiornata.';
  res.redirect(`/giocatori/${esistente.id}`);
});

router.post('/:id/elimina', soloAdmin, (req, res) => {
  db.prepare('DELETE FROM giocatori WHERE id = ?').run(req.params.id);
  req.session.messaggio = 'Giocatore eliminato.';
  res.redirect('/giocatori');
});

module.exports = router;
