// Funzioni di utilità condivise da rotte e viste.

const GIORNI_PREAVVISO = 30;

const TAGLIE = ['5-6A', '7-8A', '9-10A', '11-12A', '13-14A', 'XS', 'S', 'M', 'L', 'XL', 'XXL'];
const ARTICOLI = ['Maglia gara', 'Pantaloncini', 'Calzettoni', 'Tuta', 'Felpa', 'Giubbotto', 'K-way', 'Borsa'];
const RUOLI = { admin: 'Amministratore', allenatore: 'Allenatore', genitore: 'Genitore' };
const STATI_RICHIESTA = {
  in_attesa: 'In attesa',
  approvata: 'Approvata',
  consegnata: 'Consegnata',
  rifiutata: 'Rifiutata',
};
const PAGAMENTI = ['Bonifico', 'Contanti'];
const GIORNI = ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'];
const TIPI_CAMPO = { allenamento: 'Allenamenti e affitto', gara: 'Gare di campionato' };
const TIPI_EVENTO = { allenamento: 'Allenamento', partita: 'Partita', altro: 'Altro' };

/** Data di oggi (YYYY-MM-DD) nel fuso italiano, a prescindere dal fuso del server. */
function oggi() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date());
}

function piuGiorni(iso, n) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Scadenza del certificato: un anno meno un giorno dalla data in cui è stata fatta la visita. */
function scadenzaDaVisita(dataVisita) {
  if (!dataVisita) return null;
  return piuGiorni(`${Number(dataVisita.slice(0, 4)) + 1}${dataVisita.slice(4)}`, -1);
}

function giorniTra(da, a) {
  return Math.round((Date.parse(a + 'T12:00:00Z') - Date.parse(da + 'T12:00:00Z')) / 86400000);
}

function fmtData(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

function fmtGiorno(iso) {
  if (!iso) return '—';
  const s = new Intl.DateTimeFormat('it-IT', {
    weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC',
  }).format(new Date(iso + 'T12:00:00Z'));
  const diff = giorniTra(oggi(), iso);
  if (diff === 0) return `Oggi · ${s}`;
  if (diff === 1) return `Domani · ${s}`;
  return s;
}

function eta(nascita) {
  if (!nascita) return null;
  const o = oggi();
  let anni = Number(o.slice(0, 4)) - Number(nascita.slice(0, 4));
  if (o.slice(5) < nascita.slice(5)) anni -= 1;
  return anni;
}

/** Stato della visita medica a partire dalla data di scadenza. */
function statoVisita(scadenza) {
  if (!scadenza) return { codice: 'mancante', etichetta: 'Mancante', dettaglio: 'Nessuna visita registrata' };
  const giorni = giorniTra(oggi(), scadenza);
  if (giorni < 0) {
    return { codice: 'scaduta', etichetta: 'Scaduta', giorni, dettaglio: `Scaduta il ${fmtData(scadenza)}` };
  }
  if (giorni <= GIORNI_PREAVVISO) {
    const quando = giorni === 0 ? 'oggi' : giorni === 1 ? 'domani' : `tra ${giorni} giorni`;
    return { codice: 'in_scadenza', etichetta: 'In scadenza', giorni, dettaglio: `Scade ${quando} (${fmtData(scadenza)})` };
  }
  return { codice: 'valida', etichetta: 'Valida', giorni, dettaglio: `Valida fino al ${fmtData(scadenza)}` };
}

// --- lettura dei campi dei form ---

function testo(v, max = 200) {
  if (typeof v !== 'string') return null;
  const t = v.trim().slice(0, max);
  return t === '' ? null : t;
}

/** Indirizzo email in minuscolo, oppure null se non è scritto bene. */
function email(v) {
  const t = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return t.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(t) ? t : null;
}

function intero(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isInteger(n) ? n : null;
}

function data(v) {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null;
}

function ora(v) {
  return typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : null;
}

/** Normalizza i campi a scelta multipla (checkbox) in un array di interi. */
function listaId(v) {
  if (v === undefined) return [];
  return [].concat(v).map(intero).filter((n) => n !== null);
}

// --- confronto di nomi e telefoni per il primo accesso ---

/** "D'Oleno  José" -> ['d', 'oleno', 'jose']: senza accenti, maiuscole e punteggiatura. */
function parole(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
}

/** Vero se tutte le parole del nome registrato compaiono in quello digitato (l'ordine non conta). */
function nomeCorrisponde(registrato, digitato) {
  const r = parole(registrato);
  const d = new Set(parole(digitato));
  return r.length > 0 && r.every((p) => d.has(p));
}

/** Solo cifre, senza prefisso italiano: "+39 333 12.34.567" -> "3331234567". */
function soloCifre(tel) {
  const c = String(tel || '').replace(/\D/g, '').replace(/^00/, '');
  return c.length > 10 && c.startsWith('39') ? c.slice(2) : c;
}

module.exports = {
  parole, nomeCorrisponde, soloCifre,
  GIORNI_PREAVVISO, TAGLIE, ARTICOLI, RUOLI, STATI_RICHIESTA, TIPI_EVENTO, PAGAMENTI, GIORNI, TIPI_CAMPO,
  oggi, piuGiorni, giorniTra, scadenzaDaVisita, fmtData, fmtGiorno, eta, statoVisita,
  testo, email, intero, data, ora, listaId,
};
