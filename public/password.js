// Aggiunge a ogni campo password il tasto "Mostra" per vedere cosa si sta scrivendo.
document.querySelectorAll('input[type=password]').forEach((campo) => {
  const riga = document.createElement('span');
  riga.className = 'con-occhio';
  campo.replaceWith(riga);
  const tasto = document.createElement('button');
  tasto.type = 'button';
  tasto.className = 'occhio';
  tasto.textContent = 'Mostra';
  tasto.setAttribute('aria-pressed', 'false');
  tasto.setAttribute('aria-label', 'Mostra la password');
  tasto.addEventListener('click', () => {
    const visibile = campo.type === 'password';
    campo.type = visibile ? 'text' : 'password';
    tasto.textContent = visibile ? 'Nascondi' : 'Mostra';
    tasto.setAttribute('aria-pressed', String(visibile));
    campo.focus();
  });
  riga.append(campo, tasto);
  // Prima dell'invio il campo torna nascosto, così il browser non lo ricorda come testo normale.
  campo.form?.addEventListener('submit', () => { campo.type = 'password'; });
});
