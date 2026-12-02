// Passo 4: le istruzioni per Claude stanno in dati/istruzioni-voce.txt (il Comando Rapido le legge da lì),
// gli impegni con il dato "calendario" arrivano già avvisati, "fatto" a voce scrive la data locale.
// Si lanciano dalla cartella dell'app con:  node --test prove/*.test.js

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { IMPEGNO, leggiDato, ambienteConCopia } = require('./esempi.js');

const ISTRUZIONI = path.join(__dirname, '..', 'dati', 'istruzioni-voce.txt');
const agenda = amb => leggiDato(amb, 'agenda', []);
const vocale = (amb, ...azioni) => amb.finestra.applicaArrivo({ versione: 2, azioni });
const giornoLocale = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const dentista = { tipo: 'impegno', titolo: 'Dentista', data: '2026-12-04', ora: '10:00', nota: '', certezza: 'alta', calendario: 'Dentista|04/12/2026 10:00' };

// Gli esempi di risposta scritti nelle istruzioni: le righe che cominciano con {"versione"
function esempiDelleIstruzioni() {
  return fs.readFileSync(ISTRUZIONI, 'utf8').split(/\r?\n/).filter(r => r.startsWith('{"versione"')).map(r => JSON.parse(r));
}

test('un impegno arrivato con il dato calendario è già avvisato', async () => {
  const { amb } = await ambienteConCopia();
  vocale(amb, dentista);
  assert.equal(agenda(amb)[0].avvisato, true);
});

test('un impegno senza dato calendario non è avvisato', async () => {
  const { amb } = await ambienteConCopia();
  const { calendario, ...senza } = dentista;
  vocale(amb, senza);
  assert.equal(agenda(amb)[0].avvisato, false);
});

test('annullare a voce un impegno già nel calendario ricorda di toglierlo da lì', async () => {
  const { amb } = await ambienteConCopia();
  vocale(amb, dentista);
  const [esito] = vocale(amb, { tipo: 'annulla', cosa: 'impegno' });
  assert.match(esito.testo, /Annullato l’impegno: Dentista/);
  assert.match(esito.testo, /calendario/);
});

test('fatto a voce scrive la data locale, come a mano', async () => {
  const { amb } = await ambienteConCopia({ dati: { agenda: [IMPEGNO] } });
  vocale(amb, { tipo: 'fatto', titolo: 'Dentista' });
  assert.equal(agenda(amb)[0].fattoIl, giornoLocale(new Date()));
});

test('la scheda Fatti legge il giorno giusto anche da un vecchio fattoIl con l ora', async () => {
  const { amb } = await ambienteConCopia();
  const vecchio = '2026-11-28T23:30:00.000Z';
  assert.equal(amb.finestra.giornoDelFatto({ fattoIl: vecchio }), giornoLocale(new Date(vecchio)));
  assert.equal(amb.finestra.giornoDelFatto({ fattoIl: '2026-11-28' }), '2026-11-28');
  assert.equal(amb.finestra.giornoDelFatto({ fattoIl: null }), null);
  assert.doesNotMatch(amb.finestra.etichettaGiorno(amb.finestra.giornoDelFatto({ fattoIl: vecchio })), /Invalid/);
});

test('le istruzioni nominano tutti i tipi di azione e tutte le categorie di spesa', async () => {
  const { amb } = await ambienteConCopia();
  const testo = fs.readFileSync(ISTRUZIONI, 'utf8');
  ['spesa', 'impegno', 'fatto', 'annulla', 'diario', 'nota'].forEach(tipo => {
    assert.ok(testo.includes('"tipo": "' + tipo + '"'), 'manca il tipo ' + tipo);
  });
  amb.leggi('CATEGORIE_SPESA').map(c => c.id).forEach(id => {
    assert.ok(new RegExp('^\\s*' + id + ' \\(', 'm').test(testo), 'manca la categoria ' + id);
  });
});

test('gli esempi delle istruzioni si applicano tutti in Routine senza scarti', async () => {
  const esempi = esempiDelleIstruzioni();
  assert.ok(esempi.length >= 4, 'servono almeno quattro esempi');
  for (const esempio of esempi) {
    // Un fatto ha bisogno dell'impegno aperto in agenda; un annulla di qualcosa dettato prima
    const daSegnare = esempio.azioni.filter(x => x.tipo === 'fatto')
      .map(x => ({ id: 'f-' + x.titolo, titolo: x.titolo, data: null, ora: null, nota: '', fatto: false, fattoIl: null, fonte: 'mano', daRivedere: false }));
    const { amb } = await ambienteConCopia({ dati: { agenda: daSegnare } });
    vocale(amb, { tipo: 'spesa', importoEuro: 1, categoria: 'bar', nota: 'per avere qualcosa da annullare' });
    const risultati = amb.finestra.applicaArrivo(esempio);
    assert.equal(risultati.length, esempio.azioni.length, 'esempio non applicato per intero: ' + esempio.riepilogo);
    const scarti = leggiDato(amb, 'registroEventi', []).filter(v => /non applicat/.test(v.testo));
    assert.deepEqual(scarti, []);
  }
});

test('il dato calendario degli esempi ha il formato che Routine Calendario accetta', () => {
  const calendari = esempiDelleIstruzioni().flatMap(e => e.azioni).filter(a => a.calendario).map(a => a.calendario);
  assert.ok(calendari.length >= 2);
  calendari.forEach(c => assert.match(c, /^[^|]+\|\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/));
});

test('ogni esempio ha in testa l elenco calendario per il Comando Rapido, uguale ai calendari degli impegni', () => {
  esempiDelleIstruzioni().forEach(e => {
    assert.ok(Array.isArray(e.calendario), 'manca l\'elenco calendario in testa: ' + e.riepilogo);
    assert.deepEqual(e.calendario, e.azioni.filter(a => a.calendario).map(a => a.calendario), e.riepilogo);
  });
});
