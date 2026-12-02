// Diario della pesca: le condizioni di un'uscita non si perdono quando la modifichi.
// Si lanciano dalla cartella dell'app con:  node --test prove/*.test.js

const test = require('node:test');
const assert = require('node:assert');
const { USCITA, normale, ambienteConCopia } = require('./esempi.js');

const spotDi = (amb, id) => amb.finestra.spotDaId(id);

test('modificare catture o nota di un uscita lascia le condizioni salvate', async () => {
  const { amb } = await ambienteConCopia({ dati: { diarioPesca: [USCITA] } });
  const condizioni = amb.finestra.condizioniPerUscita(USCITA, spotDi(amb, 'sabbioni'), new Date(USCITA.inizio), new Date(USCITA.fine));
  assert.deepEqual(normale(condizioni), USCITA.condizioni);
});

test('cambiando gli orari le condizioni si ricalcolano, senza il meteo di oggi per un giorno passato', async () => {
  const { amb } = await ambienteConCopia({ dati: { diarioPesca: [USCITA] } });
  // Meteo in memoria solo attorno a oggi, come dopo un'apertura della scheda Pesca
  const adesso = Math.floor(Date.now() / 3600000) * 3600000;
  const ore = Array.from({ length: 48 }, (_, i) => adesso - 24 * 3600000 + i * 3600000);
  amb.memoria.set('meteoPesca', JSON.stringify({ sabbioni: {
    quando: Date.now(), ore, pressione: ore.map(() => 1015), vento: ore.map(() => 12), dirVento: ore.map(() => 45),
    raffiche: ore.map(() => 20), nuvole: ore.map(() => 50), pioggia: ore.map(() => 0), mare: null
  } }));
  const inizio = new Date('2026-10-10T15:00:00.000Z'), fine = new Date('2026-10-10T18:00:00.000Z');
  const c = normale(amb.finestra.condizioniPerUscita(USCITA, spotDi(amb, 'sabbioni'), inizio, fine));
  assert.notDeepEqual(c, USCITA.condizioni);
  assert.equal(c.meteoDisponibile, false);
  assert.equal(c.pressione, null);
  assert.equal(c.vento, null);
});

test('un uscita nuova di oggi prende il meteo in memoria', async () => {
  const { amb } = await ambienteConCopia();
  const adesso = Math.floor(Date.now() / 3600000) * 3600000;
  const ore = Array.from({ length: 48 }, (_, i) => adesso - 24 * 3600000 + i * 3600000);
  amb.memoria.set('meteoPesca', JSON.stringify({ jesolo: {
    quando: Date.now(), ore, pressione: ore.map(() => 1012), vento: ore.map(() => 18), dirVento: ore.map(() => 120),
    raffiche: ore.map(() => 25), nuvole: ore.map(() => 80), pioggia: ore.map(() => 0), mare: null
  } }));
  const c = normale(amb.finestra.condizioniPerUscita(null, spotDi(amb, 'jesolo'), new Date(adesso - 3 * 3600000), new Date(adesso - 3600000)));
  assert.equal(c.meteoDisponibile, true);
  assert.equal(Math.round(c.pressione), 1012);
});
