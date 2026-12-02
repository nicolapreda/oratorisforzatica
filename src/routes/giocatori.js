const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const multer = require('multer');
const router = require('express').Router();
const db = require('../db');
const { testo, intero, data, statoVisita, oggi, fmtData, TAGLIE, PAGAMENTI } = require('../lib');
const { leggiCertificato } = require('../lettura-certificato');

// I certificati stanno fuori dalla cartella pubblica: si scaricano solo
// passando dal controllo dei permessi qui sotto.
const CARTELLA_CERTIFICATI = path.join(path.dirname(db.name), 'certificati');
fs.mkdirSync(CARTELLA_CERTIFICATI, { recursive: true });
const MAX_MB = 8;
const caricamento = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_MB * 1024 * 1024, files: 1 } }).single('file');

/** Riconosce il tipo dai primi byte del file, non dal nome o da quanto dichiara il browser. */
function tipoFile(buf) {
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return { mime: 'application/pdf', est: 'pdf' };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', est: 'png' };
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', est: 'jpg' };
  return null;
}

function cancellaFile(nome) {
  if (nome) fs.rmSync(path.join(CARTELLA_CERTIFICATI, path.basename(nome)), { force: true });
}

/** Il file del certificato lo vedono solo la segreteria e i genitori del ragazzo, non gli allenatori. */
function puoAprireCertificato(user, giocatore) {
  return user.ruolo !== 'allenatore' && puoVedereGiocatore(user, giocatore);
}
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
    luogo_nascita: testo(body.luogo_nascita, 80),
    residenza: testo(body.residenza, 80),
    indirizzo: testo(body.indirizzo, 120),
    telefono: testo(body.telefono, 30),
    genitore1_nome: testo(body.genitore1_nome, 120),
    genitore1_telefono: testo(body.genitore1_telefono, 30),
    genitore2_nome: testo(body.genitore2_nome, 120),
    genitore2_telefono: testo(body.genitore2_telefono, 30),
    pre_iscrizione: intero(body.pre_iscrizione),
    quota: intero(body.quota),
    pagamento: PAGAMENTI.includes(body.pagamento) ? body.pagamento : null,
  };
  let errore = null;
  if (!g.nome || !g.cognome) errore = 'Nome e cognome sono obbligatori.';
  else if ([g.pre_iscrizione, g.quota].some((e) => e !== null && (e < 0 || e > 5000))) errore = 'Importo non valido.';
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
    INSERT INTO giocatori (nome, cognome, data_nascita, squadra_id, numero_maglia, taglia, scadenza_visita, tipo_visita, note,
      luogo_nascita, residenza, indirizzo, telefono, pre_iscrizione, quota, pagamento,
      genitore1_nome, genitore1_telefono, genitore2_nome, genitore2_telefono)
    VALUES (@nome, @cognome, @data_nascita, @squadra_id, @numero_maglia, @taglia, @scadenza_visita, @tipo_visita, @note,
      @luogo_nascita, @residenza, @indirizzo, @telefono, @pre_iscrizione, @quota, @pagamento,
      @genitore1_nome, @genitore1_telefono, @genitore2_nome, @genitore2_telefono)
  `).run(g);
  req.session.messaggio = 'Giocatore aggiunto.';
  res.redirect(`/giocatori/${lastInsertRowid}`);
});

router.get('/:id', (req, res, next) => {
  const giocatore = db.prepare(`
    SELECT g.*, s.nome AS squadra_nome, s.orari AS squadra_orari, s.responsabile AS squadra_responsabile,
      s.telefono_responsabile AS squadra_telefono FROM giocatori g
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
    puoAprireCertificato: puoAprireCertificato(req.user, giocatore),
    maxMb: MAX_MB,
  });
});

// --- certificato medico (PDF o foto) ---

router.get('/:id/certificato', (req, res, next) => {
  const g = db.prepare('SELECT * FROM giocatori WHERE id = ?').get(req.params.id);
  if (!puoAprireCertificato(req.user, g) || !g.certificato_file) return next(nonTrovato());
  res.type(g.certificato_mime);
  res.set('Content-Disposition', `inline; filename="certificato-${g.id}.${path.extname(g.certificato_file).slice(1)}"`);
  res.sendFile(path.join(CARTELLA_CERTIFICATI, path.basename(g.certificato_file)), (err) => err && next(nonTrovato()));
});

router.post('/:id/certificato', (req, res, next) => {
  const g = db.prepare('SELECT * FROM giocatori WHERE id = ?').get(req.params.id);
  if (!puoAprireCertificato(req.user, g)) return next(nonTrovato());
  const torna = (messaggio) => { req.session.messaggio = messaggio; res.redirect(`/giocatori/${g.id}#certificato`); };

  caricamento(req, res, async (err) => {
    try {
      if (!req.verificaCsrf()) return next(Object.assign(new Error('Sessione scaduta, ricarica la pagina e riprova.'), { status: 403 }));
      if (err) return torna(err.code === 'LIMIT_FILE_SIZE' ? `File troppo grande: il massimo è ${MAX_MB} MB.` : 'Caricamento non riuscito, riprova.');
      if (!req.file) return torna('Scegli un file da caricare.');
      const tipo = tipoFile(req.file.buffer);
      if (!tipo) return torna('Formato non accettato: carica un PDF oppure una foto (JPG o PNG).');

      // La data si legge da sola dal certificato: se non si legge, il file non viene salvato e va rifatto.
      const lettura = await leggiCertificato(req.file.buffer, tipo.mime);
      if (lettura.esito === 'da_rifare') {
        return torna(`Certificato non caricato: ${lettura.motivo} ${tipo.mime === 'application/pdf' ? 'Carica un file più leggibile.' : 'Rifai la foto con buona luce, tutto il foglio inquadrato e la data ben a fuoco.'}`);
      }

      const nome = `${g.id}-${crypto.randomBytes(12).toString('hex')}.${tipo.est}`;
      fs.writeFileSync(path.join(CARTELLA_CERTIFICATI, nome), req.file.buffer, { mode: 0o600 });
      // Se lo carica un genitore, la segreteria dà comunque un'occhiata prima di considerarlo a posto.
      const daVerificare = req.user.ruolo === 'admin' ? 0 : 1;
      db.prepare(`UPDATE giocatori SET certificato_file = ?, certificato_mime = ?, certificato_caricato_il = ?, certificato_da_verificare = ? WHERE id = ?`)
        .run(nome, tipo.mime, oggi(), daVerificare, g.id);
      cancellaFile(g.certificato_file);

      if (lettura.esito === 'letto') {
        db.prepare('UPDATE giocatori SET scadenza_visita = ?, tipo_visita = COALESCE(?, tipo_visita) WHERE id = ?').run(lettura.scadenza, lettura.tipo, g.id);
        const quando = lettura.rilascio ? `visita del ${fmtData(lettura.rilascio)}, ` : '';
        return torna(`Certificato caricato: ${quando}valido fino al ${fmtData(lettura.scadenza)}.${daVerificare ? ' La segreteria fa un ultimo controllo.' : ' Controlla che la data sia giusta.'}`);
      }
      torna(req.user.ruolo === 'admin'
        ? 'Certificato caricato. La data non è stata letta in automatico: inseriscila da “Modifica scheda”.'
        : 'Certificato caricato: la segreteria lo controlla e aggiorna la scadenza.');
    } catch (errore) { next(errore); }
  });
});
router.post('/:id/certificato/elimina', soloAdmin, (req, res, next) => {
  const g = db.prepare('SELECT id, certificato_file FROM giocatori WHERE id = ?').get(req.params.id);
  if (!g) return next(nonTrovato());
  db.prepare(`UPDATE giocatori SET certificato_file = NULL, certificato_mime = NULL, certificato_caricato_il = NULL, certificato_da_verificare = 0 WHERE id = ?`).run(g.id);
  cancellaFile(g.certificato_file);
  req.session.messaggio = 'Certificato eliminato.';
  res.redirect(`/giocatori/${g.id}#certificato`);
});

router.get('/:id/modifica', soloAdmin, (req, res, next) => {
  const giocatore = db.prepare('SELECT * FROM giocatori WHERE id = ?').get(req.params.id);
  if (!giocatore) return next(nonTrovato());
  res.render('giocatore-form', { titolo: `Modifica ${giocatore.nome} ${giocatore.cognome}`, giocatore, squadre: tutteLeSquadre(), errore: null });
});

router.post('/:id/modifica', soloAdmin, (req, res, next) => {
  const esistente = db.prepare('SELECT id, nome, cognome, certificato_da_verificare FROM giocatori WHERE id = ?').get(req.params.id);
  if (!esistente) return next(nonTrovato());
  const { g, errore } = leggiForm({ ...req.body, _id: esistente.id });
  if (errore) {
    return res.status(400).render('giocatore-form', {
      titolo: `Modifica ${esistente.nome} ${esistente.cognome}`, giocatore: { ...g, id: esistente.id, certificato_da_verificare: esistente.certificato_da_verificare }, squadre: tutteLeSquadre(), errore,
    });
  }
  db.prepare(`
    UPDATE giocatori SET nome=@nome, cognome=@cognome, data_nascita=@data_nascita, squadra_id=@squadra_id,
      numero_maglia=@numero_maglia, taglia=@taglia, scadenza_visita=@scadenza_visita, tipo_visita=@tipo_visita, note=@note,
      luogo_nascita=@luogo_nascita, residenza=@residenza, indirizzo=@indirizzo, telefono=@telefono,
      genitore1_nome=@genitore1_nome, genitore1_telefono=@genitore1_telefono,
      genitore2_nome=@genitore2_nome, genitore2_telefono=@genitore2_telefono,
      pre_iscrizione=@pre_iscrizione, quota=@quota, pagamento=@pagamento,
      certificato_da_verificare = CASE WHEN @verificato = 1 THEN 0 ELSE certificato_da_verificare END
    WHERE id=@id
  `).run({ ...g, id: esistente.id, verificato: req.body.verificato === '1' ? 1 : 0 });
  req.session.messaggio = 'Scheda aggiornata.';
  res.redirect(`/giocatori/${esistente.id}`);
});

router.post('/:id/elimina', soloAdmin, (req, res) => {
  cancellaFile(db.prepare('SELECT certificato_file FROM giocatori WHERE id = ?').get(req.params.id)?.certificato_file);
  db.prepare('DELETE FROM giocatori WHERE id = ?').run(req.params.id);
  req.session.messaggio = 'Giocatore eliminato.';
  res.redirect('/giocatori');
});

module.exports = router;
