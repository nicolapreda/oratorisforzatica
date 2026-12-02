// Legge la data dal certificato medico caricato (foto o PDF) con Claude.
// Serve ANTHROPIC_API_KEY nel file .env: senza, il certificato viene accettato
// com'è e la scadenza la inserisce la segreteria, come prima.

const Anthropic = require('@anthropic-ai/sdk');
const { jsonSchemaOutputFormat } = require('@anthropic-ai/sdk/helpers/json-schema');
const sharp = require('sharp');
const { oggi, piuGiorni, giorniTra, data: dataValida } = require('./lib');

const MODELLO = process.env.MODELLO_CERTIFICATI || 'claude-opus-5-5';
const attiva = Boolean(process.env.ANTHROPIC_API_KEY);
const client = attiva ? new Anthropic({ timeout: 60_000, maxRetries: 1 }) : null;

const SCHEMA = {
  type: 'object',
  properties: {
    e_certificato: { type: 'boolean', description: 'Vero se il documento è un certificato medico di idoneità sportiva.' },
    leggibile: { type: 'boolean', description: 'Vero solo se la data di rilascio (o di scadenza) si legge con certezza, cifra per cifra.' },
    data_rilascio: { type: ['string', 'null'], description: 'Data in cui il certificato è stato rilasciato, formato AAAA-MM-GG. null se non si legge con certezza.' },
    data_scadenza: { type: ['string', 'null'], description: 'Data di scadenza, formato AAAA-MM-GG, solo se è scritta esplicitamente sul certificato. Altrimenti null.' },
    tipo: { type: ['string', 'null'], enum: ['agonistica', 'non agonistica', null], description: 'Tipo di idoneità indicato sul certificato, se si capisce.' },
    motivo: { type: 'string', description: 'Una frase breve in italiano, rivolta al genitore, che spiega cosa non va (foto mossa, tagliata, buia, documento sbagliato…). Stringa vuota se è tutto a posto.' },
  },
  required: ['e_certificato', 'leggibile', 'data_rilascio', 'data_scadenza', 'tipo', 'motivo'],
  additionalProperties: false,
};

const ISTRUZIONI = `Ti mando un certificato medico di idoneità sportiva italiano, caricato dal genitore di un atleta di una società sportiva d'oratorio. Mi serve la data per calcolare la scadenza della visita.

Leggi la data di rilascio del certificato (di solito in fondo, vicino a luogo, timbro e firma del medico; spesso è scritta a mano) e, solo se è scritta esplicitamente, la data di scadenza o di validità. Non confonderle con la data di nascita dell'atleta.

Le date italiane sono nel formato giorno/mese/anno. Oggi è il {OGGI}: un certificato rilasciato nel futuro o molti anni fa è quasi certamente una lettura sbagliata.

La scadenza che ne ricavo blocca o autorizza un ragazzo a scendere in campo, quindi una data inventata è peggio di nessuna data: se anche una sola cifra è incerta (foto mossa, sfocata, buia, tagliata, calligrafia ambigua), indica leggibile = false e spiega nel motivo cosa rifare. Se il documento non è un certificato medico sportivo, indica e_certificato = false.`;

/** Le foto dei telefoni sono pesanti: si riducono prima di inviarle. */
async function preparaImmagine(buffer) {
  const ridotta = await sharp(buffer).rotate().resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 85 }).toBuffer();
  return { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: ridotta.toString('base64') } };
}

/**
 * Esito possibile:
 *   { esito: 'non_attiva' }                         lettura automatica non configurata
 *   { esito: 'errore' }                             servizio non raggiungibile: si accetta il file, controlla la segreteria
 *   { esito: 'da_rifare', motivo }                  foto illeggibile o documento sbagliato: va ricaricato
 *   { esito: 'letto', rilascio, scadenza, tipo }    date lette
 */
async function leggiCertificato(buffer, mime) {
  if (!attiva) return { esito: 'non_attiva' };
  let risposta;
  try {
    const documento = mime === 'application/pdf'
      ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: buffer.toString('base64') } }
      : await preparaImmagine(buffer);
    risposta = await client.beta.messages.parse({
      model: MODELLO,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: jsonSchemaOutputFormat(SCHEMA) },
      messages: [{ role: 'user', content: [documento, { type: 'text', text: ISTRUZIONI.replace('{OGGI}', oggi()) }] }],
    });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) console.error('Lettura certificati: ANTHROPIC_API_KEY non valida.');
    else if (err instanceof Anthropic.RateLimitError) console.error('Lettura certificati: limite di richieste raggiunto.');
    else if (err instanceof Anthropic.APIError) console.error(`Lettura certificati: errore ${err.status} ${err.message}`);
    else console.error('Lettura certificati:', err.message);
    return { esito: 'errore' };
  }

  const letto = risposta.parsed_output;
  if (risposta.stop_reason !== 'end_turn' || !letto) {
    console.error(`Lettura certificati: risposta non utilizzabile (${risposta.stop_reason}).`);
    return { esito: 'errore' };
  }
  if (!letto.e_certificato) {
    return { esito: 'da_rifare', motivo: letto.motivo || 'Il file non sembra un certificato medico sportivo.' };
  }

  const rilascio = dataValida(letto.data_rilascio);
  const scadenzaScritta = dataValida(letto.data_scadenza);
  if (!letto.leggibile || (!rilascio && !scadenzaScritta)) {
    return { esito: 'da_rifare', motivo: letto.motivo || 'La data del certificato non si legge bene.' };
  }
  // Un certificato vale un anno dalla data di rilascio, salvo scadenza scritta.
  const scadenza = scadenzaScritta || piuGiorni(`${Number(rilascio.slice(0, 4)) + 1}${rilascio.slice(4)}`, 0);
  const oggiIso = oggi();
  const assurda = (rilascio && (giorniTra(rilascio, oggiIso) < 0 || giorniTra(rilascio, oggiIso) > 800))
    || giorniTra(oggiIso, scadenza) > 800 || giorniTra(scadenza, oggiIso) > 800;
  if (assurda) return { esito: 'da_rifare', motivo: 'La data che si legge sul certificato non è plausibile: forse la foto non è nitida.' };

  return { esito: 'letto', rilascio, scadenza, tipo: letto.tipo };
}

module.exports = { leggiCertificato, attiva };
