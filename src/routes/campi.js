// Occupazione dei campi: chi usa quale campo, in che giorno e a che ora.
// La vedono amministratori e allenatori; la modificano solo gli amministratori.

const router = require('express').Router();
const db = require('../db');
const { testo, intero, ora, GIORNI, TIPI_CAMPO } = require('../lib');
const { richiedeRuolo } = require('../permessi');

const staff = richiedeRuolo('admin', 'allenatore');
const soloAdmin = richiedeRuolo('admin');

/** Due fasce si accavallano se sono nello stesso giorno e turno e gli orari si intersecano. */
function accavallate(a, b) {
  return a.id !== b.id && (a.turno || '') === (b.turno || '') && a.ora_inizio < b.ora_fine && b.ora_inizio < a.ora_fine;
}

router.get('/', staff, (req, res) => {
  const fasce = db.prepare('SELECT * FROM campo_orari ORDER BY campo, giorno, turno, ora_inizio, ora_fine').all();
  const campi = [...new Set(fasce.map((f) => f.campo))];

  // Una tabella sola: una riga per giorno, una colonna per campo.
  const sezioni = Object.entries(TIPI_CAMPO).map(([tipo, titolo]) => {
    const del = fasce.filter((f) => f.tipo === tipo);
    const chiavi = new Map();
    // Per gli allenamenti si mostrano sempre da lunedì a venerdì, anche i giorni liberi.
    if (tipo === 'allenamento' && del.length) for (let g = 1; g <= 5; g += 1) chiavi.set(`${g}|`, { giorno: g, turno: null });
    for (const f of del) chiavi.set(`${f.giorno}|${f.turno || ''}`, { giorno: f.giorno, turno: f.turno });
    const righe = [...chiavi.values()]
      .sort((x, y) => x.giorno - y.giorno || String(x.turno || '').localeCompare(String(y.turno || '')))
      .map((r) => ({
        giorno: GIORNI[r.giorno - 1],
        turno: r.turno,
        celle: campi.map((campo) => {
          const qui = del.filter((f) => f.campo === campo && f.giorno === r.giorno && (f.turno || null) === (r.turno || null));
          for (const f of qui) f.condiviso = tipo === 'allenamento' && qui.some((g) => accavallate(f, g));
          return qui;
        }),
      }));
    return { tipo, titolo, righe };
  }).filter((s) => s.righe.length);

  res.render('campi', { titolo: 'Campi', campi, sezioni, fasce });
});

router.post('/', soloAdmin, (req, res) => {
  const f = {
    campo: testo(req.body.campo, 60),
    tipo: Object.hasOwn(TIPI_CAMPO, req.body.tipo) ? req.body.tipo : null,
    giorno: intero(req.body.giorno),
    turno: testo(req.body.turno, 10),
    ora_inizio: ora(req.body.ora_inizio),
    ora_fine: ora(req.body.ora_fine),
    occupante: testo(req.body.occupante, 80),
    nota: testo(req.body.nota, 80),
  };
  const valido = f.campo && f.tipo && f.giorno >= 1 && f.giorno <= 7 && f.ora_inizio && f.ora_fine && f.ora_inizio < f.ora_fine && f.occupante;
  if (!valido) {
    req.session.messaggio = 'Fascia non salvata: controlla campo, giorno, orari (la fine dopo l’inizio) e chi occupa.';
    return res.redirect('/campi');
  }
  db.prepare(`INSERT INTO campo_orari (campo, tipo, giorno, turno, ora_inizio, ora_fine, occupante, nota)
              VALUES (@campo, @tipo, @giorno, @turno, @ora_inizio, @ora_fine, @occupante, @nota)`).run(f);
  req.session.messaggio = 'Fascia aggiunta.';
  res.redirect('/campi');
});

router.post('/:id/elimina', soloAdmin, (req, res) => {
  db.prepare('DELETE FROM campo_orari WHERE id = ?').run(req.params.id);
  req.session.messaggio = 'Fascia eliminata.';
  res.redirect('/campi');
});

module.exports = router;
