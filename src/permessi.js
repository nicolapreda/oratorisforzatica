// Tutte le regole su "chi può vedere cosa" stanno qui.
//   admin      -> tutto
//   allenatore -> solo le squadre che gli sono assegnate
//   genitore   -> solo i figli collegati al suo account

const db = require('./db');

function richiedeLogin(req, res, next) {
  if (!req.user) return res.redirect('/login');
  next();
}

function richiedeRuolo(...ruoli) {
  return (req, res, next) => {
    if (!req.user) return res.redirect('/login');
    if (!ruoli.includes(req.user.ruolo)) return next(Object.assign(new Error('Accesso negato'), { status: 403 }));
    next();
  };
}

/** Id delle squadre gestite: null = tutte (admin), [] = nessuna (genitore). */
function squadreGestite(user) {
  if (user.ruolo === 'admin') return null;
  if (user.ruolo === 'allenatore') {
    if (user.anteprima) return user.anteprima.squadre || [];
    return db.prepare('SELECT squadra_id FROM allenatori_squadre WHERE utente_id = ?').all(user.id).map((r) => r.squadra_id);
  }
  return [];
}

function figli(user) {
  if (user.anteprima) return user.anteprima.figli || [];
  return db.prepare('SELECT giocatore_id FROM genitori_giocatori WHERE utente_id = ?').all(user.id).map((r) => r.giocatore_id);
}

/** Squadre di cui l'utente può vedere il calendario (i genitori: quelle dei figli). */
function squadreVisibili(user) {
  if (user.ruolo !== 'genitore') return squadreGestite(user);
  const ids = figli(user);
  if (!ids.length) return [];
  return db.prepare(`SELECT DISTINCT squadra_id FROM giocatori WHERE squadra_id IS NOT NULL AND id IN (${ids.map(() => '?').join(',')})`)
    .all(...ids).map((r) => r.squadra_id);
}

function puoGestireSquadra(user, squadraId) {
  const ids = squadreGestite(user);
  return ids === null || ids.includes(Number(squadraId));
}

function puoVedereGiocatore(user, giocatore) {
  if (!giocatore) return false;
  if (user.ruolo === 'admin') return true;
  if (user.ruolo === 'allenatore') {
    return giocatore.squadra_id !== null && squadreGestite(user).includes(giocatore.squadra_id);
  }
  return figli(user).includes(giocatore.id);
}

/**
 * Condizione SQL che limita una query ai giocatori visibili dall'utente.
 * Restituisce { sql, parametri }; `alias` è l'alias della tabella giocatori.
 */
function filtroGiocatori(user, alias = 'g') {
  if (user.ruolo === 'admin') return { sql: '1=1', parametri: [] };
  if (user.ruolo === 'allenatore') {
    const ids = squadreGestite(user);
    if (!ids.length) return { sql: '0=1', parametri: [] };
    return { sql: `${alias}.squadra_id IN (${ids.map(() => '?').join(',')})`, parametri: ids };
  }
  const ids = figli(user);
  if (!ids.length) return { sql: '0=1', parametri: [] };
  return { sql: `${alias}.id IN (${ids.map(() => '?').join(',')})`, parametri: ids };
}

/** Come sopra, ma per le tabelle che hanno una colonna squadra_id (calendario). */
function filtroSquadre(ids, colonna) {
  if (ids === null) return { sql: '1=1', parametri: [] };
  if (!ids.length) return { sql: '0=1', parametri: [] };
  return { sql: `${colonna} IN (${ids.map(() => '?').join(',')})`, parametri: ids };
}

module.exports = {
  richiedeLogin, richiedeRuolo, squadreGestite, squadreVisibili, figli,
  puoGestireSquadra, puoVedereGiocatore, filtroGiocatori, filtroSquadre,
};
