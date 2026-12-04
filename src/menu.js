// Voci del menu per ruolo. Sul telefono le prime quattro stanno nella barra in basso,
// le altre (con profilo e uscita) nella pagina "Altro".
const VOCI = {
    admin: [['/', 'Panoramica'], ['/squadre', 'Squadre'], ['/giocatori', 'Giocatori'], ['/calendario', 'Calendario'], ['/campi', 'Campi'], ['/richieste', 'Richieste'], ['/utenti', 'Utenti']],
    allenatore: [['/', 'Home'], ['/squadre', 'Le mie squadre'], ['/giocatori', 'Giocatori'], ['/calendario', 'Calendario'], ['/campi', 'Campi'], ['/richieste', 'Richieste']],
    genitore: [['/', 'I miei figli'], ['/calendario', 'Calendario'], ['/richieste', 'Richieste']],
  };
const CORTI = { 'Panoramica': 'Home', 'Le mie squadre': 'Squadre', 'I miei figli': 'I miei figli' };
const ICONE = {
    '/': '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h5v-6h4v6h5V9.5"/>',
    '/squadre': '<path d="M12 3 4.5 6v6c0 4.5 3.2 7.6 7.5 9 4.3-1.4 7.5-4.5 7.5-9V6L12 3z"/>',
    '/giocatori': '<circle cx="9" cy="8" r="3.2"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><circle cx="17.5" cy="9" r="2.4"/><path d="M17.5 14c2.3.2 3.7 1.7 4.2 4"/>',
    '/calendario': '<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    '/campi': '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M12 5v14"/><circle cx="12" cy="12" r="2.6"/>',
    '/richieste': '<path d="M4 8.5 12 4l8 4.5v8L12 21l-8-4.5v-8z"/><path d="M4 8.5l8 4.5 8-4.5M12 13v8"/>',
    '/utenti': '<circle cx="12" cy="8" r="3.6"/><path d="M4.5 20.5c.8-4 3.8-6 7.5-6s6.7 2 7.5 6"/>',
  '/altro': '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  '/profilo': '<circle cx="12" cy="8" r="3.6"/><path d="M4.5 20.5c.8-4 3.8-6 7.5-6s6.7 2 7.5 6"/>',
};

// Barra in basso sul telefono, per ruolo. Quello che non è qui finisce nella pagina "Altro".
// Il genitore ha poche sezioni: al posto di "Altro" trova direttamente "Profilo".
const BARRA = {
  admin: ['/', '/squadre', '/giocatori', '/calendario', '/campi', '/richieste'],
  allenatore: ['/', '/squadre', '/calendario', '/richieste'],
  genitore: ['/', '/calendario', '/richieste'],
};
const CORTI_RUOLO = { genitore: { '/': 'Home' }, allenatore: { '/giocatori': 'Tutti i giocatori' } };

function menu(ruolo) {
  const barra = BARRA[ruolo] || [];
  return (VOCI[ruolo] || []).map(([href, nome]) => ({ href, nome, corto: CORTI_RUOLO[ruolo]?.[href] || CORTI[nome] || nome, icona: ICONE[href], inBarra: barra.includes(href) }));
}
const haAltro = (ruolo) => ruolo !== 'genitore';
module.exports = { menu, haAltro, ICONE };
