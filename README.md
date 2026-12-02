# Sforzatica Sport — gestionale

Gestionale per la parte sportiva dell'oratorio: squadre, giocatori, visite mediche,
calendario di allenamenti e partite, richieste di materiale.

Un solo accesso (nome utente + password); cosa si vede dipende dal ruolo:

| Ruolo | Cosa vede | Cosa può fare |
|---|---|---|
| **Amministratore** | Tutto | Gestisce squadre, giocatori, utenti, calendario, richieste |
| **Allenatore** | Solo le squadre assegnate | Consulta rosa e visite, gestisce il calendario, chiede materiale |
| **Genitore** | Solo i propri figli | Vede visita, maglia, taglia, appuntamenti; chiede materiale |

Le regole dei permessi sono tutte in `src/permessi.js`.

## Avvio in locale

```bash
npm install
npm run seed:demo   # admin + dati finti per provare (stampa la password provvisoria)
npm run dev         # http://127.0.0.1:3000
```

`npm run seed` (senza `:demo`) crea solo gli account amministratore.
Al primo accesso ognuno deve scegliere la propria password.

## Messa online (VPS, Node + nginx)

```bash
cp .env.example .env    # impostare SESSION_SECRET e NODE_ENV=production
npm ci --omit=dev
npm run seed
npm start               # da tenere vivo con systemd o pm2
```

nginx, dentro il `server {}` con HTTPS attivo (in produzione il cookie di sessione viaggia solo su HTTPS):

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

Il database è un unico file, `data/gestionale.db`: è l'unica cosa di cui fare il backup.

## Struttura

- `server.js` — avvio, sessioni, protezione CSRF
- `src/db.js` — schema SQLite
- `src/permessi.js` — chi può vedere cosa
- `src/routes/` — una rotta per sezione
- `views/` — pagine (EJS), `public/stile.css` — stile
- `scripts/seed.js` — utenti iniziali e dati demo
