const router = require('express').Router();
const db = require('../db');
const { oggi, piuGiorni, statoVisita } = require('../lib');
const { filtroGiocatori, filtroSquadre, squadreVisibili, squadreGestite } = require('../permessi');

function prossimiEventi(user, giorni) {
  const f = filtroSquadre(squadreVisibili(user), 'a.squadra_id');
  return db.prepare(`
    SELECT a.*, s.nome AS squadra_nome FROM allenamenti a
    JOIN squadre s ON s.id = a.squadra_id
    WHERE ${f.sql} AND a.data BETWEEN ? AND ?
    ORDER BY a.data, a.ora
  `).all(...f.parametri, oggi(), piuGiorni(oggi(), giorni));
}

router.get('/', (req, res) => {
  const user = req.user;
  const f = filtroGiocatori(user);
  const giocatori = db.prepare(`
    SELECT g.*, s.nome AS squadra_nome FROM giocatori g
    LEFT JOIN squadre s ON s.id = g.squadra_id
    WHERE ${f.sql} ORDER BY g.cognome, g.nome
  `).all(...f.parametri).map((g) => ({ ...g, visita: statoVisita(g.scadenza_visita) }));

  // Genitore: una scheda per ogni figlio.
  if (user.ruolo === 'genitore') {
    const eventi = prossimiEventi(user, 14);
    const richieste = giocatori.length
      ? db.prepare(`SELECT giocatore_id, COUNT(*) AS n FROM richieste
                    WHERE stato IN ('in_attesa','approvata') AND giocatore_id IN (${giocatori.map(() => '?').join(',')})
                    GROUP BY giocatore_id`).all(...giocatori.map((g) => g.id))
      : [];
    const aperte = Object.fromEntries(richieste.map((r) => [r.giocatore_id, r.n]));
    return res.render('home-genitore', {
      titolo: 'I miei figli',
      figli: giocatori.map((g) => ({
        ...g,
        richiesteAperte: aperte[g.id] || 0,
        eventi: eventi.filter((e) => e.squadra_id === g.squadra_id).slice(0, 3),
      })),
    });
  }

  // Admin e allenatori: stessa pagina, dati limitati alle proprie squadre.
  const daSistemare = giocatori
    .filter((g) => g.visita.codice !== 'valida')
    // prima le scadute da più tempo, poi quelle in scadenza, in fondo quelle mai registrate
    .sort((a, b) => (a.scadenza_visita || '9999') < (b.scadenza_visita || '9999') ? -1 : 1);

  const fr = filtroGiocatori(user);
  const richieste = db.prepare(`
    SELECT r.*, g.nome, g.cognome, s.nome AS squadra_nome FROM richieste r
    JOIN giocatori g ON g.id = r.giocatore_id
    LEFT JOIN squadre s ON s.id = g.squadra_id
    WHERE r.stato = 'in_attesa' AND ${fr.sql}
    ORDER BY r.creata_il
  `).all(...fr.parametri);

  const fs = filtroSquadre(squadreGestite(user), 'id');
  const nSquadre = db.prepare(`SELECT COUNT(*) AS n FROM squadre WHERE ${fs.sql}`).get(...fs.parametri).n;

  res.render('home-staff', {
    titolo: user.ruolo === 'admin' ? 'Panoramica' : 'Le mie squadre',
    numeri: {
      squadre: nSquadre,
      giocatori: giocatori.length,
      scadute: giocatori.filter((g) => ['scaduta', 'mancante'].includes(g.visita.codice)).length,
      inScadenza: giocatori.filter((g) => g.visita.codice === 'in_scadenza').length,
      richieste: richieste.length,
    },
    daSistemare,
    daVerificare: user.ruolo === 'admin' ? giocatori.filter((g) => g.certificato_da_verificare) : [],
    richieste,
    eventi: prossimiEventi(user, 7),
  });
});

module.exports = router;
