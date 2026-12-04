// "Altro" nell'elenco degli articoli: compare il campo per scriverlo a mano.
(() => {
  const scelta = document.getElementById('articolo-scelta');
  const altro = document.getElementById('articolo-altro');
  if (!scelta || !altro) return;
  const aggiorna = () => {
    const serve = scelta.value === 'Altro';
    altro.hidden = !serve;
    altro.querySelector('input').required = serve;
  };
  scelta.addEventListener('change', aggiorna);
  aggiorna();
})();
