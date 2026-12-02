// Passo 3: il diario. Le note arrivano dalla voce o si scrivono a mano in Oggi,
// stanno nell'elenco "diario" e vanno ad Aces con la copia automatica.
// Si lanciano dalla cartella dell'app con:  node --test prove/*.test.js

const test = require('node:test');
const assert = require('node:assert');
const { FILE_COPIA, SPESA, IMPEGNO, USCITA, leggiDato, speseDelTelefono, copiaFinta, ambienteConCopia } = require('./esempi.js');

const diario = amb => leggiDato(amb, 'diario', []);
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const giornoLocale = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const vocale = (amb, ...azioni) => amb.finestra.applicaArrivo({ versione: 2, azioni });

test('la voce crea una nota di diario', async () => {
  const { amb } = await ambienteConCopia();
  vocale(amb, { tipo: 'diario', testo: 'Oggi corsa di 8 km e cena con mia sorella.' });
  const [nota] = diario(amb);
  assert.equal(nota.testo, 'Oggi corsa di 8 km e cena con mia sorella.');
  assert.equal(nota.fonte, 'voce');
  assert.match(nota.quando, ISO);
  assert.match(nota.modificatoIl, ISO);
});

test('una nota di un altro giorno vale alle 12 di quel giorno', async () => {
  const { amb } = await ambienteConCopia();
  const ieri = new Date(Date.now() - 86400000);
  vocale(amb, { tipo: 'diario', testo: 'Ieri sera pesca a Cortellazzo.', data: giornoLocale(ieri) });
  const quando = new Date(diario(amb)[0].quando);
  assert.equal(giornoLocale(quando), giornoLocale(ieri));
  assert.equal(quando.getHours(), 12);
});

test('una nota vuota viene scartata', async () => {
  const { amb } = await ambienteConCopia();
  vocale(amb, { tipo: 'diario', testo: '   ' });
  assert.deepEqual(diario(amb), []);
});

test('annulla diario toglie l ultima nota dalla voce e la mette negli eliminati', async () => {
  const { amb } = await ambienteConCopia();
  vocale(amb, { tipo: 'diario', testo: 'Prima nota.' });
  vocale(amb, { tipo: 'annulla', cosa: 'diario' });
  assert.deepEqual(diario(amb), []);
  assert.deepEqual(leggiDato(amb, 'eliminati', []).map(e => e.tipo), ['diario']);
});

test('annulla tutto toglie anche le note di diario dell ultimo vocale', async () => {
  const { amb } = await ambienteConCopia();
  vocale(amb, { tipo: 'diario', testo: 'Giornata al mare.' }, { tipo: 'spesa', importoEuro: 5, categoria: 'trasporti', nota: 'parcheggio' });
  vocale(amb, { tipo: 'annulla', cosa: 'tutto' });
  assert.deepEqual(diario(amb), []);
  assert.deepEqual(speseDelTelefono(amb), []);
});

test('la nota di diario entra nella copia per Aces', async () => {
  const { amb, github } = await ambienteConCopia();
  vocale(amb, { tipo: 'diario', testo: 'Nota per Aces.' });
  await amb.avanza(5100);
  assert.equal(github.leggi(FILE_COPIA).dati.diario[0].testo, 'Nota per Aces.');
});

test('scrivere a mano dal foglio salva la nota', async () => {
  const { amb } = await ambienteConCopia();
  await amb.scatena(amb.elemento('btn-mio-diario-scrivi'), 'click');
  assert.equal(amb.elemento('velo-nota-diario').hidden, false);
  amb.elemento('nota-diario-testo').value = '  Scritta a mano.  ';
  await amb.scatena(amb.elemento('form-nota-diario'), 'submit');
  const [nota] = diario(amb);
  assert.equal(nota.testo, 'Scritta a mano.');
  assert.equal(nota.fonte, 'mano');
  assert.equal(amb.elemento('velo-nota-diario').hidden, true);
});

test('il foglio non salva una nota vuota', async () => {
  const { amb } = await ambienteConCopia();
  await amb.scatena(amb.elemento('btn-mio-diario-scrivi'), 'click');
  amb.elemento('nota-diario-testo').value = '   ';
  await amb.scatena(amb.elemento('form-nota-diario'), 'submit');
  assert.deepEqual(diario(amb), []);
  assert.match(amb.elemento('nota-diario-esito').textContent, /Scrivi/);
});

test('correggere una nota cambia il testo, non l ora', async () => {
  const nota = { id: 'd1', quando: '2026-12-01T18:02:00.000Z', testo: 'Testo con un eror.', fonte: 'voce', modificatoIl: '2026-12-01T18:02:00.000Z' };
  const { amb } = await ambienteConCopia({ dati: { diario: [nota] } });
  amb.finestra.apriNotaDiario(amb.finestra.leggiDiario()[0]);
  assert.equal(amb.elemento('nota-diario-testo').value, 'Testo con un eror.');
  amb.elemento('nota-diario-testo').value = 'Testo con un errore.';
  await amb.scatena(amb.elemento('form-nota-diario'), 'submit');
  const [dopo] = diario(amb);
  assert.equal(dopo.testo, 'Testo con un errore.');
  assert.equal(dopo.quando, nota.quando);
  assert.notEqual(dopo.modificatoIl, nota.modificatoIl);
});

test('eliminare una nota la mette negli eliminati', async () => {
  const nota = { id: 'd1', quando: '2026-12-01T18:02:00.000Z', testo: 'Da togliere.', fonte: 'mano' };
  const { amb } = await ambienteConCopia({ dati: { diario: [nota] } });
  amb.finestra.apriNotaDiario(amb.finestra.leggiDiario()[0]);
  await amb.scatena(amb.elemento('btn-nota-diario-elimina'), 'click');
  assert.deepEqual(diario(amb), []);
  assert.deepEqual(leggiDato(amb, 'eliminati', []).map(e => e.tipo + ':' + e.id), ['diario:d1']);
});

test('il riquadro di oggi dice se ci sono note di oggi', async () => {
  const { amb } = await ambienteConCopia();
  assert.equal(amb.elemento('mio-diario-vuoto').hidden, false);
  vocale(amb, { tipo: 'diario', testo: 'Nota di oggi.' });
  amb.finestra.mostraDiarioOggi();
  assert.equal(amb.elemento('mio-diario-vuoto').hidden, true);
});

test('importare un backup aggiunge le note di diario mancanti', async () => {
  const { amb } = await ambienteConCopia();
  const nota = { id: 'd9', quando: '2026-11-30T20:00:00.000Z', testo: 'Dal backup.', fonte: 'voce' };
  const messaggio = amb.finestra.importaDaBackup(JSON.parse(copiaFinta([], { diario: [nota] })));
  assert.match(messaggio, /1 note di diario/);
  assert.deepEqual(diario(amb).map(n => n.id), ['d9']);
});

test('scrivere ogni elenco del backup fa partire la copia', async () => {
  const adesso = new Date().toISOString();
  const esempi = {
    allenamenti: [{ id: 'a1', nome: 'Spinta', inizio: adesso, fine: adesso, durataMs: 0, nota: '' }],
    svegliePreferite: [{ id: 'p1', ora: '06:30', nome: 'Corsa', ripeti: 'feriali' }],
    spese: [SPESA],
    agenda: [IMPEGNO],
    diarioPesca: [USCITA],
    diario: [{ id: 'd1', quando: adesso, testo: 'Nota.', fonte: 'mano' }],
    eliminati: [{ tipo: 'spese', id: 'vecchia', il: adesso }]
  };
  const { amb } = await ambienteConCopia();
  const chiavi = Object.keys(amb.finestra.creaBackup(new Date()).dati);
  for (const chiave of chiavi) {
    assert.ok(esempi[chiave], 'manca un esempio per l\'elenco ' + chiave + ' in questa prova');
    const { amb: altro, github } = await ambienteConCopia();
    await altro.avanza(5100); // prima copia, dati vuoti
    const prima = github.put();
    altro.finestra.scriviJSON(chiave, esempi[chiave]);
    await altro.avanza(5100);
    assert.equal(github.put(), prima + 1, 'scrivere ' + chiave + ' non fa partire la copia');
  }
});
