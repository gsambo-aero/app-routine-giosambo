// Passo 2: Routine tiene traccia di modifiche e cancellazioni, così Aces può seguirle.
// Ogni record nuovo o cambiato riceve modificatoIl; ciò che si cancella finisce in "eliminati".
// Si lanciano dalla cartella dell'app con:  node --test prove/*.test.js

const test = require('node:test');
const assert = require('node:assert');
const { FILE_COPIA, SPESA, SPESA2, IMPEGNO, leggiDato, speseDelTelefono, giorniFa, copiaFinta, ambienteConCopia } = require('./esempi.js');

const eliminati = amb => leggiDato(amb, 'eliminati', []);
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

test('una spesa nuova riceve modificatoIl', async () => {
  const { amb } = await ambienteConCopia();
  amb.finestra.scriviJSON('spese', [{ ...SPESA }]);
  assert.match(speseDelTelefono(amb)[0].modificatoIl, ISO);
});

test('modificare una spesa aggiorna modificatoIl, riordinare no', async () => {
  const vecchia = '2026-11-01T10:00:00.000Z';
  const { amb } = await ambienteConCopia({ dati: { spese: [{ ...SPESA, modificatoIl: vecchia }, { ...SPESA2, modificatoIl: vecchia }] } });
  const [a, b] = speseDelTelefono(amb);
  amb.finestra.scriviJSON('spese', [b, a]);
  assert.deepEqual(speseDelTelefono(amb).map(s => s.modificatoIl), [vecchia, vecchia]);
  amb.finestra.scriviJSON('spese', [{ ...a, importoCent: 400 }, b]);
  const dopo = speseDelTelefono(amb);
  assert.notEqual(dopo[0].modificatoIl, vecchia);
  assert.match(dopo[0].modificatoIl, ISO);
  assert.equal(dopo[1].modificatoIl, vecchia);
});

test('cancellare una spesa la mette negli eliminati con tipo, id e data', async () => {
  const { amb } = await ambienteConCopia({ dati: { spese: [SPESA, SPESA2] } });
  amb.finestra.scriviJSON('spese', [SPESA2]);
  const tolti = eliminati(amb);
  assert.equal(tolti.length, 1);
  assert.equal(tolti[0].tipo, 'spese');
  assert.equal(tolti[0].id, SPESA.id);
  assert.match(tolti[0].il, ISO);
});

test('cancellare un impegno dal pannello lo mette negli eliminati', async () => {
  const { amb } = await ambienteConCopia({ dati: { agenda: [IMPEGNO] } });
  amb.finestra.apriImpegno(normaleDa(amb, IMPEGNO));
  await amb.scatena(amb.elemento('btn-impegno-elimina'), 'click');
  assert.deepEqual(eliminati(amb).map(e => e.tipo + ':' + e.id), ['agenda:' + IMPEGNO.id]);
});

test('l annulla della voce mette la spesa negli eliminati', async () => {
  const { amb } = await ambienteConCopia();
  amb.finestra.applicaArrivo({ versione: 2, azioni: [{ tipo: 'spesa', importoEuro: 4, categoria: 'bar', nota: 'caffè' }] });
  const id = speseDelTelefono(amb)[0].id;
  amb.finestra.applicaArrivo({ versione: 2, azioni: [{ tipo: 'annulla', cosa: 'spesa' }] });
  assert.equal(speseDelTelefono(amb).length, 0);
  assert.deepEqual(eliminati(amb).map(e => e.tipo + ':' + e.id), ['spese:' + id]);
});

test('la copia contiene gli eliminati e i record con modificatoIl', async () => {
  const { amb, github } = await ambienteConCopia({ dati: { spese: [SPESA, SPESA2] } });
  amb.finestra.scriviJSON('spese', [SPESA2]);
  await amb.avanza(5100);
  const copia = github.leggi(FILE_COPIA);
  assert.equal(copia.versione, 1);
  assert.deepEqual(copia.dati.eliminati.map(e => e.id), [SPESA.id]);
  assert.equal(copia.dati.spese.length, 1);
});

test('importare un backup non riporta in vita un id cancellato', async () => {
  const { amb } = await ambienteConCopia({ dati: { spese: [SPESA, SPESA2] } });
  amb.finestra.scriviJSON('spese', [SPESA2]);
  const backup = JSON.parse(copiaFinta([SPESA, SPESA2]));
  const messaggio = amb.finestra.importaDaBackup(backup);
  assert.equal(messaggio, 'Niente di nuovo nel backup.');
  assert.deepEqual(speseDelTelefono(amb).map(s => s.id), [SPESA2.id]);
});

test('importare un backup unisce i suoi eliminati', async () => {
  const { amb } = await ambienteConCopia({ dati: { spese: [SPESA] } });
  const backup = JSON.parse(copiaFinta([SPESA2], { eliminati: [{ tipo: 'agenda', id: 'a-vecchio', il: giorniFa(3) }] }));
  amb.finestra.importaDaBackup(backup);
  assert.deepEqual(eliminati(amb).map(e => e.tipo + ':' + e.id), ['agenda:a-vecchio']);
});

test('gli eliminati più vecchi di 180 giorni si tolgono', async () => {
  const vecchi = [{ tipo: 'spese', id: 'antica', il: giorniFa(200) }, { tipo: 'spese', id: 'recente', il: giorniFa(10) }];
  const { amb } = await ambienteConCopia({ dati: { spese: [SPESA, SPESA2], eliminati: vecchi } });
  amb.finestra.scriviJSON('spese', [SPESA2]);
  assert.deepEqual(eliminati(amb).map(e => e.id).sort(), [SPESA.id, 'recente'].sort());
});

test('le sveglie preferite non finiscono negli eliminati', async () => {
  const { amb } = await ambienteConCopia({ dati: { svegliePreferite: [{ id: 'p1', ora: '06:30', nome: 'Corsa', ripeti: 'feriali' }] } });
  amb.finestra.scriviJSON('svegliePreferite', []);
  assert.deepEqual(eliminati(amb), []);
});

test('gli eliminati non contano nei totali della copia', async () => {
  const { amb } = await ambienteConCopia();
  const dati = { spese: [SPESA, SPESA2], agenda: [], eliminati: [{ tipo: 'spese', id: 'x', il: giorniFa(1) }] };
  assert.equal(amb.finestra.contaRecord(dati), 2);
});

// apriImpegno vuole un oggetto del browser finto: lo si prende dall'agenda salvata
function normaleDa(amb, voce) {
  return amb.finestra.leggiAgenda().find(v => v.id === voce.id);
}
