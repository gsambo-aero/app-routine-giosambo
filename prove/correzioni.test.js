// Correzioni dopo la revisione dei passi 2, 3 e 4.
// Si lanciano dalla cartella dell'app con:  node --test prove/*.test.js

const test = require('node:test');
const assert = require('node:assert');
const { FILE_COPIA, SPESA, leggiDato, speseDelTelefono, copiaFinta, ambienteConCopia } = require('./esempi.js');

const giornoLocale = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const dentista = { tipo: 'impegno', titolo: 'Dentista', data: '2026-12-04', ora: '10:00', nota: '', certezza: 'alta', calendario: 'Dentista|04/12/2026 10:00' };
const vecchia = '2026-11-01T10:00:00.000Z';

// Un vocale che arriva dalla casella di arrivo, come dal Comando Rapido
async function arrivaVocale(amb, github, nome, azioni) {
  github.scrivi('in/' + nome + '.json', JSON.stringify({ versione: 2, riepilogo: '', azioni }));
  await amb.finestra.leggiCasella(true);
  await amb.aspetta();
  return amb.elemento('arrivi-testo').textContent;
}

test('annullare a voce un impegno già nel calendario: l avviso in Oggi dice di toglierlo da lì', async () => {
  const { amb, github } = await ambienteConCopia();
  await arrivaVocale(amb, github, 'primo', [dentista]);
  const avviso = await arrivaVocale(amb, github, 'secondo', [{ tipo: 'annulla', cosa: 'impegno' }]);
  assert.match(avviso, /Da togliere dal calendario: Dentista/);
});

test('annulla tutto: l avviso in Oggi dice di togliere dal calendario gli impegni avvisati', async () => {
  const { amb, github } = await ambienteConCopia();
  await arrivaVocale(amb, github, 'primo', [
    { tipo: 'diario', testo: 'Giornata al mare.' },
    { tipo: 'spesa', importoEuro: 5, categoria: 'trasporti', nota: 'parcheggio' },
    dentista
  ]);
  const avviso = await arrivaVocale(amb, github, 'secondo', [{ tipo: 'annulla', cosa: 'tutto' }]);
  assert.match(avviso, /Da togliere dal calendario: Dentista/);
  assert.deepEqual(leggiDato(amb, 'agenda', []), []);
});

test('il ripristino non mette la data di modifica ai record che non l avevano', async () => {
  const conData = { ...SPESA, id: 's-con-data', modificatoIl: vecchia };
  const senzaData = { ...SPESA, id: 's-senza-data', quando: '2025-06-01T08:00:00.000Z' };
  const { amb, github } = await ambienteConCopia();
  github.scrivi(FILE_COPIA, copiaFinta([conData, senzaData]));
  await amb.finestra.ripristinaDallaCopia();
  const spese = speseDelTelefono(amb);
  assert.equal(spese.find(s => s.id === 's-con-data').modificatoIl, vecchia);
  assert.equal(spese.find(s => s.id === 's-senza-data').modificatoIl, undefined);
});

test('un record riscritto uguale ma senza modificatoIl tiene la data di prima', async () => {
  const { amb } = await ambienteConCopia({ dati: { spese: [{ ...SPESA, modificatoIl: vecchia }] } });
  amb.finestra.scriviJSON('spese', [{ ...SPESA }]);
  assert.equal(speseDelTelefono(amb)[0].modificatoIl, vecchia);
});

test('l unione con Hevy aggiorna la data di modifica dell allenamento', async () => {
  const allenamento = { id: 'a1', nome: 'Spinta', inizio: '2026-11-22T17:00:00.000Z', fine: '2026-11-22T18:00:00.000Z', durataMs: 3600000, nota: '', modificatoIl: vecchia };
  const { amb } = await ambienteConCopia({ dati: { allenamenti: [allenamento] } });
  amb.finestra.importaAllenamentiHevy([{ chiave: 'k1', nome: 'Push', inizio: new Date('2026-11-22T17:05:00Z'), fine: new Date('2026-11-22T18:00:00Z'), nota: '', esercizi: [] }]);
  const [dopo] = leggiDato(amb, 'allenamenti', []);
  assert.ok(dopo.hevy);
  assert.notEqual(dopo.modificatoIl, vecchia);
});

test('un promemoria senza ora mandato al calendario alle 9 compare una volta sola nella giornata', async () => {
  const oggi = giornoLocale(new Date());
  const promemoria = { id: 'v1', titolo: 'Rinnovare l’assicurazione', data: oggi, ora: null, nota: '', fatto: false, fattoIl: null, fonte: 'voce', daRivedere: false, avvisato: true };
  const riepilogo = { perGiorno: oggi, impegni: [{ titolo: 'Rinnovare l’assicurazione', ora: '09:00' }] };
  const { amb } = await ambienteConCopia({ dati: { agenda: [promemoria], riepilogoOggi: riepilogo } });
  amb.finestra.mostraGiornata();
  assert.equal(amb.elemento('giornata-riassunto').textContent, '1 cosa da fare.');
});
