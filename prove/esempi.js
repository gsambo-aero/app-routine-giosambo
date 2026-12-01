// Esempi e aiuti condivisi dalle prove: record con la stessa forma di quelli veri di Routine
// e scorciatoie per leggere lo stato dal browser finto.

const { creaAmbiente } = require('./ambiente.js');
const { creaGitHubFinto } = require('./github-finto.js');

const FILE_COPIA = 'export/routine-backup.json';

const SPESA = { id: '1764600000000', importoCent: 350, categoria: 'bar', nota: 'caffè e brioche', quando: '2026-12-01T07:30:00.000Z', fonte: 'mano', daRivedere: false };
const SPESA2 = { id: '1764600000002', importoCent: 1200, categoria: 'pasti', nota: '', quando: '2026-12-01T12:30:00.000Z', fonte: 'voce', daRivedere: false };
const IMPEGNO = { id: '1764600000001', titolo: 'Dentista', data: '2026-12-05', ora: '10:00', nota: '', fatto: false, fattoIl: null, fonte: 'mano', daRivedere: false, avvisato: false };
const USCITA = {
  id: 'u1764500000000', spot: 'sabbioni', inizio: '2026-11-30T14:00:00.000Z', fine: '2026-11-30T17:00:00.000Z',
  spigole: 1, serra: 0, mangianze: true, acqua: 'velata', artificiale: 'minnow 12', nota: '',
  condizioni: { indiceSpigola: 62, indiceSerra: 48 }
};

// Gli oggetti creati dentro il browser finto vengono da un altro contesto: si confrontano come JSON
const normale = x => JSON.parse(JSON.stringify(x));
const leggiDato = (amb, chiave, predefinito = null) => JSON.parse(amb.memoria.get(chiave) || JSON.stringify(predefinito));
const statoCopia = amb => leggiDato(amb, 'copiaAutomatica');
const registro = amb => leggiDato(amb, 'registroEventi', []);
const speseDelTelefono = amb => leggiDato(amb, 'spese', []);
const giorniFa = n => new Date(Date.now() - n * 86400000 - 60000).toISOString();

const speseFinte = (quante, prefisso) => Array.from({ length: quante }, (_, i) => ({
  id: prefisso + i, importoCent: 100 + i, categoria: 'bar', nota: '', quando: '2026-11-2' + (i % 9) + 'T08:00:00.000Z', fonte: 'mano', daRivedere: false
}));

const copiaFinta = (spese, altro = {}) => JSON.stringify({
  app: 'routine-giosambo', versione: 1, esportatoIl: '2026-11-30T10:00:00.000Z', copia: 'automatica',
  dati: { allenamenti: [], svegliePreferite: [], spese, agenda: [], diarioPesca: [], ...altro }
});

async function ambienteConCopia(opzioni = {}) {
  const github = opzioni.github || creaGitHubFinto();
  const amb = creaAmbiente({ github, ...opzioni });
  await amb.aspetta();
  return { amb, github };
}

module.exports = {
  FILE_COPIA, SPESA, SPESA2, IMPEGNO, USCITA,
  normale, leggiDato, statoCopia, registro, speseDelTelefono, giorniFa, speseFinte, copiaFinta, ambienteConCopia
};
