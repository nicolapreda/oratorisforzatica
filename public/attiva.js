// Se c'è un solo genitore, i campi del secondo non sono più obbligatori.
const soloUno = document.getElementById('solo-uno');
function aggiorna() {
  document.querySelectorAll('[data-secondo]').forEach((campo) => {
    campo.required = !soloUno.checked;
    campo.disabled = soloUno.checked;
  });
}
soloUno.addEventListener('change', aggiorna);
aggiorna();
