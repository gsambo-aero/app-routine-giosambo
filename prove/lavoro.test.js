// Annunci di lavoro salvati col cuore: Routine li manda al PC in routine-dati/export/lavoro-salvati.json.
// Si lanciano dalla cartella dell'app con:  node --test prove/*.test.js

const test = require('node:test');
const assert = require('node:assert');
const { creaGitHubFinto } = require('./github-finto.js');
const { leggiDato, ambienteConCopia } = require('./esempi.js');

const ANNUNCIO = {
  id: 'https://esempio.it/annuncio/1', ruolo: 'Ingegnere strutturista', azienda: 'Azienda di prova', citta: 'Venezia',
  paese: 'Italia', sito: '', link: 'https://esempio.it/annuncio/1', match: 80, salvatoIl: '2026-12-02T08:00:00.000Z', sulPC: false
};

test('una scrittura degli annunci salvati che risponde 404 non vale come invio riuscito', async () => {
  const github = creaGitHubFinto();
  github.guasto = 'scrittura404';
  const { amb } = await ambienteConCopia({ github, dati: { lavoroSalvati: [ANNUNCIO], lavoroSalvatiDaInviare: '1' } });
  await amb.finestra.inviaSalvati();
  await amb.aspetta();
  assert.equal(amb.memoria.get('lavoroSalvatiDaInviare'), '1', 'l\'annuncio deve restare da inviare');
  const errori = leggiDato(amb, 'registroEventi', []).filter(v => v.fonte === 'lavoro' && v.tipo === 'errore');
  assert.ok(errori.some(v => /Annunci salvati non inviati: Repository non trovato/.test(v.testo)));
});

test('gli annunci salvati arrivano in export/lavoro-salvati.json e non restano da inviare', async () => {
  const { amb, github } = await ambienteConCopia({ dati: { lavoroSalvati: [ANNUNCIO], lavoroSalvatiDaInviare: '1' } });
  await amb.finestra.inviaSalvati();
  await amb.aspetta();
  assert.equal(amb.memoria.get('lavoroSalvatiDaInviare'), undefined);
  const inviati = github.leggi('export/lavoro-salvati.json');
  assert.equal(inviati.salvati[0].id, ANNUNCIO.id);
  assert.equal(inviati.salvati[0].sulPC, undefined, 'il segno "sul PC" resta solo sul telefono');
});
