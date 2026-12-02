# U.S.O. Sforzatica — gestionale sportivo

Gestionale per la parte sportiva dell'oratorio: squadre, giocatori, visite mediche,
calendario di allenamenti e partite, richieste di materiale.

Un solo accesso (nome utente + password); cosa si vede dipende dal ruolo:

| Ruolo | Cosa vede | Cosa può fare |
|---|---|---|
| **Amministratore** | Tutto | Gestisce squadre, giocatori, utenti, calendario, richieste |
| **Allenatore** | Solo le squadre assegnate | Consulta rosa e visite, gestisce il calendario, chiede materiale |
| **Genitore** | Solo i propri figli | Vede visita, maglia, taglia, appuntamenti; carica il certificato medico (PDF o foto); chiede materiale |

Le regole dei permessi sono tutte in `src/permessi.js`.

## Avvio in locale

```bash
npm install
npm run seed:demo   # admin + dati finti per provare (stampa la password provvisoria)
npm run dev         # http://127.0.0.1:3000
```

`npm run seed` (senza `:demo`) crea solo gli account amministratore.
Al primo accesso ognuno deve scegliere la propria password.

## Messa online (VPS con nginx, dominio gratuito DuckDNS)

1. Su duckdns.org creare il sottodominio `usosforzatica` e scriverci l'IP del VPS.
2. Sul VPS (i percorsi sono quelli usati nei file della cartella `deploy/`):

```bash
git clone https://github.com/nicolapreda/oratorisforzatica.git /var/www/oratorisforzatica
cd /var/www/oratorisforzatica
npm ci --omit=dev
cp .env.example .env        # PORT=3040, NODE_ENV=production, SESSION_SECRET casuale
npm run seed                # crea gli admin e stampa la password provvisoria
chown -R www-data:www-data data
cp deploy/usosforzatica.service /etc/systemd/system/
systemctl enable --now usosforzatica
cp deploy/nginx.conf /etc/nginx/sites-available/usosforzatica
ln -s /etc/nginx/sites-available/usosforzatica /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
certbot --nginx -d usosforzatica.duckdns.org
```

In produzione il cookie di accesso viaggia solo su HTTPS: senza l'ultimo passo (certbot) non si riesce a entrare.

Per aggiornare dopo una modifica: `git pull && npm ci --omit=dev && systemctl restart usosforzatica`.

Tutti i dati veri stanno nella cartella `data/` (database `gestionale.db` e certificati in `certificati/`):
è l'unica cosa di cui fare il backup e **non va mai su git**, perché il repository è pubblico.

## Importare le rose

```bash
node scripts/importa.js data/import/rose-2026-27.json
```

Il file JSON con i nominativi va copiato a mano sul server (non è nel repository).
Lo script si può rilanciare: aggiorna chi esiste già senza toccare maglia, taglia e certificati.

## Logo

Mettere il logo della società in `public/logo.png`: compare da solo nel menu, nella pagina di accesso e come icona.

## Struttura

- `server.js` — avvio, sessioni, protezione CSRF
- `src/db.js` — schema SQLite
- `src/permessi.js` — chi può vedere cosa
- `src/routes/` — una rotta per sezione
- `views/` — pagine (EJS), `public/stile.css` — stile
- `scripts/seed.js` — utenti iniziali e dati demo
