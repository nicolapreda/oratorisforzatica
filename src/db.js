const path = require('node:path');
const fs = require('node:fs');
const Database = require('better-sqlite3');

const file = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'gestionale.db');
fs.mkdirSync(path.dirname(file), { recursive: true });

const db = new Database(file);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS utenti (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  nome TEXT NOT NULL,
  email TEXT,
  telefono TEXT,
  ruolo TEXT NOT NULL CHECK (ruolo IN ('admin','allenatore','genitore')),
  cambio_password INTEGER NOT NULL DEFAULT 1,
  creato_il TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS squadre (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL,
  categoria TEXT,
  stagione TEXT
);

CREATE TABLE IF NOT EXISTS allenatori_squadre (
  utente_id INTEGER NOT NULL REFERENCES utenti(id) ON DELETE CASCADE,
  squadra_id INTEGER NOT NULL REFERENCES squadre(id) ON DELETE CASCADE,
  PRIMARY KEY (utente_id, squadra_id)
);

CREATE TABLE IF NOT EXISTS giocatori (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL,
  cognome TEXT NOT NULL,
  data_nascita TEXT,
  squadra_id INTEGER REFERENCES squadre(id) ON DELETE SET NULL,
  numero_maglia INTEGER,
  taglia TEXT,
  scadenza_visita TEXT,
  tipo_visita TEXT,
  note TEXT
);

CREATE TABLE IF NOT EXISTS genitori_giocatori (
  utente_id INTEGER NOT NULL REFERENCES utenti(id) ON DELETE CASCADE,
  giocatore_id INTEGER NOT NULL REFERENCES giocatori(id) ON DELETE CASCADE,
  PRIMARY KEY (utente_id, giocatore_id)
);

CREATE TABLE IF NOT EXISTS allenamenti (
  id INTEGER PRIMARY KEY,
  squadra_id INTEGER NOT NULL REFERENCES squadre(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL DEFAULT 'allenamento' CHECK (tipo IN ('allenamento','partita','altro')),
  data TEXT NOT NULL,
  ora TEXT,
  luogo TEXT,
  note TEXT
);

CREATE TABLE IF NOT EXISTS richieste (
  id INTEGER PRIMARY KEY,
  giocatore_id INTEGER NOT NULL REFERENCES giocatori(id) ON DELETE CASCADE,
  utente_id INTEGER REFERENCES utenti(id) ON DELETE SET NULL,
  articolo TEXT NOT NULL,
  taglia TEXT,
  quantita INTEGER NOT NULL DEFAULT 1,
  note TEXT,
  stato TEXT NOT NULL DEFAULT 'in_attesa' CHECK (stato IN ('in_attesa','approvata','consegnata','rifiutata')),
  risposta TEXT,
  creata_il TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sessioni (
  sid TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  scade INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS recuperi_password (
  token_hash TEXT PRIMARY KEY,
  utente_id INTEGER NOT NULL REFERENCES utenti(id) ON DELETE CASCADE,
  scade INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS registro_assistente (
  id INTEGER PRIMARY KEY,
  quando TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  azione TEXT NOT NULL,
  ip TEXT,
  esito TEXT
);

CREATE TABLE IF NOT EXISTS campo_orari (
  id INTEGER PRIMARY KEY,
  campo TEXT NOT NULL,
  tipo TEXT NOT NULL DEFAULT 'allenamento' CHECK (tipo IN ('allenamento','gara')),
  giorno INTEGER NOT NULL CHECK (giorno BETWEEN 1 AND 7),
  turno TEXT,
  ora_inizio TEXT NOT NULL,
  ora_fine TEXT NOT NULL,
  occupante TEXT NOT NULL,
  nota TEXT
);

CREATE INDEX IF NOT EXISTS idx_giocatori_squadra ON giocatori(squadra_id);
CREATE INDEX IF NOT EXISTS idx_allenamenti_data ON allenamenti(data);
`);

// Colonne aggiunte dopo la prima versione: si creano solo se mancano.
const COLONNE_GIOCATORI = {
  luogo_nascita: 'TEXT',
  residenza: 'TEXT',
  indirizzo: 'TEXT',
  telefono: 'TEXT',
  pre_iscrizione: 'INTEGER',
  quota: 'INTEGER',
  pagamento: 'TEXT',
  certificato_file: 'TEXT',
  certificato_mime: 'TEXT',
  certificato_caricato_il: 'TEXT',
  certificato_da_verificare: 'INTEGER NOT NULL DEFAULT 0',
  genitore1_nome: 'TEXT',
  genitore1_telefono: 'TEXT',
  genitore2_nome: 'TEXT',
  genitore2_telefono: 'TEXT',
};
const COLONNE_SQUADRE = {
  responsabile: 'TEXT',
  telefono_responsabile: 'TEXT',
  aiutante: 'TEXT',
  orari: 'TEXT',
};
const COLONNE_UTENTI = { auto_attivato: 'INTEGER NOT NULL DEFAULT 0' };
for (const [tabella, colonne] of [['giocatori', COLONNE_GIOCATORI], ['squadre', COLONNE_SQUADRE], ['utenti', COLONNE_UTENTI]]) {
  const presenti = db.prepare(`PRAGMA table_info(${tabella})`).all().map((c) => c.name);
  for (const [nome, tipo] of Object.entries(colonne)) {
    if (!presenti.includes(nome)) db.exec(`ALTER TABLE ${tabella} ADD COLUMN ${nome} ${tipo}`);
  }
}

module.exports = db;
