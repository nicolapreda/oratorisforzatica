// Prossimi appuntamenti di una o più squadre: quelli inseriti a mano nel calendario
// più gli allenamenti fissi della settimana, ricavati dagli orari dei campi.
const db = require('./db');
const { oggi, piuGiorni } = require('./lib');
const { filtroSquadre } = require('./permessi');

const pulito = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Le fasce dei campi che riguardano una squadra ("Primi Calci e Mini Pulcini" vale per entrambe). */
function fasceDi(nomeSquadra, fasce) {
  return fasce.filter((f) => pulito(f.occupante).split(' e ').includes(pulito(nomeSquadra)));
}

/** ids: null = tutte le squadre, [] = nessuna. */
function appuntamenti(ids, giorni, limite = 200) {
  const f = filtroSquadre(ids, 'a.squadra_id');
  const dal = oggi();
  const al = piuGiorni(dal, giorni);
  const manuali = db.prepare(`
    SELECT a.*, s.nome AS squadra_nome FROM allenamenti a JOIN squadre s ON s.id = a.squadra_id
    WHERE ${f.sql} AND a.data BETWEEN ? AND ?
  `).all(...f.parametri, dal, al);

  const fs = filtroSquadre(ids, 'id');
  const squadre = db.prepare(`SELECT id, nome FROM squadre WHERE ${fs.sql}`).all(...fs.parametri);
  const fasce = db.prepare("SELECT * FROM campo_orari WHERE tipo = 'allenamento'").all();
  const fissi = [];
  for (const s of squadre) {
    const sue = fasceDi(s.nome, fasce);
    for (let i = 0; i <= giorni; i++) {
      const giorno = piuGiorni(dal, i);
      const settimana = ((new Date(giorno + 'T12:00:00Z').getUTCDay() + 6) % 7) + 1; // 1 = lunedì
      for (const o of sue.filter((x) => x.giorno === settimana)) {
        // Se per quel giorno e quell'ora c'è già un appuntamento scritto a mano, vale quello.
        if (manuali.some((m) => m.squadra_id === s.id && m.data === giorno && (m.ora || '').slice(0, 5) === o.ora_inizio)) continue;
        fissi.push({
          id: null, squadra_id: s.id, squadra_nome: s.nome, data: giorno,
          tipo: o.nota === 'campionato' ? 'partita' : 'allenamento',
          ora: `${o.ora_inizio}–${o.ora_fine}`, luogo: o.campo, note: o.nota === 'campionato' ? 'Campionato' : null,
        });
      }
    }
  }
  return [...manuali, ...fissi]
    .sort((a, b) => (a.data + (a.ora || '')).localeCompare(b.data + (b.ora || '')))
    .slice(0, limite);
}

/** Orari fissi delle partite in casa (per turno), per le squadre indicate. */
function gareInCasa(ids) {
  const fs = filtroSquadre(ids, 'id');
  const squadre = db.prepare(`SELECT id, nome FROM squadre WHERE ${fs.sql} ORDER BY nome`).all(...fs.parametri);
  const fasce = db.prepare("SELECT * FROM campo_orari WHERE tipo = 'gara' ORDER BY giorno, ora_inizio").all();
  return squadre.flatMap((s) => fasceDi(s.nome, fasce).map((o) => ({ ...o, squadra_nome: s.nome })));
}

module.exports = { appuntamenti, gareInCasa };
