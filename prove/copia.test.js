// Prove della copia automatica di Routine verso il repository dei dati.
// Caricano app.js così com'è dentro un browser finto, con un GitHub finto:
// nessuna rete vera, nessuna chiave vera.
// Si lanciano dalla cartella dell'app con:  node --test prove/

const test = require('node:test');
const assert = require('node:assert');
const { creaAmbiente } = require('./ambiente.js');
const { creaGitHubFinto } = require('./github-finto.js');

// Record di esempio con la stessa forma di quelli veri di Routine
const SPESA = { id: '1764600000000', importoCent: 350, categoria: 'bar', nota: 'caffè e brioche', quando: '2026-12-01T07:30:00.000Z', fonte: 'mano', daRivedere: false };
const IMPEGNO = { id: '1764600000001', titolo: 'Dentista', data: '2026-12-05', ora: '10:00', nota: '', fatto: false, fattoIl: null, fonte: 'mano', daRivedere: false, avvisato: false };
const USCITA = {
  id: 'u1764500000000', spot: 'sabbioni', inizio: '2026-11-30T14:00:00.000Z', fine: '2026-11-30T17:00:00.000Z',
  spigole: 1, serra: 0, mangianze: true, acqua: 'velata', artificiale: 'minnow 12', nota: '',
  condizioni: { indiceSpigola: 62, indiceSerra: 48 }
};

// Gli oggetti creati dentro il browser finto vengono da un altro contesto: si confrontano come JSON
const normale = x => JSON.parse(JSON.stringify(x));

test('app.js si carica nel browser finto senza errori', async () => {
  const github = creaGitHubFinto();
  const amb = creaAmbiente({ github });
  await amb.aspetta();
  assert.equal(typeof amb.finestra.leggiJSON, 'function');
  assert.equal(amb.leggi('VERSIONE_SCHEMA'), 1);
});

test('creaBackup mette i cinque elenchi con app e versione di oggi', async () => {
  const amb = creaAmbiente({ github: creaGitHubFinto(), dati: { spese: [SPESA], agenda: [IMPEGNO], diarioPesca: [USCITA] } });
  const b = normale(amb.finestra.creaBackup(new Date('2026-12-01T10:00:00Z')));
  assert.equal(b.app, 'routine-giosambo');
  assert.equal(b.versione, 1);
  assert.equal(b.esportatoIl, '2026-12-01T10:00:00.000Z');
  assert.deepEqual(Object.keys(b.dati).sort(), ['agenda', 'allenamenti', 'diarioPesca', 'spese', 'svegliePreferite']);
  assert.equal(b.dati.spese[0].id, SPESA.id);
  assert.equal(b.dati.agenda[0].titolo, 'Dentista');
  assert.equal(b.dati.diarioPesca[0].condizioni.indiceSpigola, 62);
  assert.deepEqual(b.dati.allenamenti, []);
});

// ---------- Compito 3: invio automatico della copia ----------

const FILE_COPIA = 'export/routine-backup.json';
const SPESA2 = { id: '1764600000002', importoCent: 1200, categoria: 'pasti', nota: '', quando: '2026-12-01T12:30:00.000Z', fonte: 'voce', daRivedere: false };
const statoCopia = amb => JSON.parse(amb.memoria.get('copiaAutomatica') || 'null');
const registro = amb => JSON.parse(amb.memoria.get('registroEventi') || '[]');

async function ambienteConCopia(opzioni = {}) {
  const github = opzioni.github || creaGitHubFinto();
  const amb = creaAmbiente({ github, ...opzioni });
  await amb.aspetta();
  return { amb, github };
}

test('una spesa nuova arriva in export/routine-backup.json dopo 5 secondi', async () => {
  const { amb, github } = await ambienteConCopia();
  amb.finestra.scriviJSON('spese', [SPESA]);
  await amb.avanza(4000);
  assert.equal(github.put(), 0);
  await amb.avanza(1500);
  const copia = github.leggi(FILE_COPIA);
  assert.ok(copia, 'la copia non è arrivata');
  assert.equal(copia.app, 'routine-giosambo');
  assert.equal(copia.versione, 1);
  assert.equal(copia.copia, 'automatica');
  assert.equal(copia.dati.spese[0].id, SPESA.id);
  assert.equal(copia.dati.spese[0].nota, 'caffè e brioche');
});

test('senza casella configurata non chiama GitHub', async () => {
  const { amb, github } = await ambienteConCopia({ configurato: false });
  amb.finestra.scriviJSON('spese', [SPESA]);
  await amb.avanza(6000);
  assert.equal(github.richieste.length, 0);
  assert.equal(statoCopia(amb), null); // niente errori finti: senza casella la copia semplicemente non parte
});

test('se i dati non sono cambiati la copia non viene riscritta', async () => {
  const { amb, github } = await ambienteConCopia();
  amb.finestra.scriviJSON('spese', [SPESA]);
  await amb.avanza(5100);
  assert.equal(github.put(), 1);
  await amb.finestra.inviaCopiaAutomatica(false);
  await amb.aspetta();
  assert.equal(github.put(), 1);
});

test('all apertura parte la copia se i dati sono diversi dall ultima', async () => {
  const vecchio = { quando: '2026-11-30T10:00:00.000Z', impronta: 'vecchia', totale: 1, conteggi: { spese: 1 }, pausa: null, errore: null, erroreIl: null };
  const { amb, github } = await ambienteConCopia({ dati: { spese: [SPESA, SPESA2], copiaAutomatica: vecchio } });
  await amb.avanza(5100);
  assert.equal(github.put(), 1);
  assert.equal(github.leggi(FILE_COPIA).dati.spese.length, 2);
});

test('un cambiamento durante un invio finisce nella copia finale', async () => {
  const { amb, github } = await ambienteConCopia();
  github.trattieni = true;
  amb.finestra.scriviJSON('spese', [SPESA]);
  await amb.avanza(5100);
  amb.finestra.scriviJSON('spese', [SPESA, SPESA2]);
  await amb.avanza(5100);
  github.trattieni = false;
  github.rilascia();
  await amb.aspetta();
  assert.equal(github.leggi(FILE_COPIA).dati.spese.length, 2);
  assert.equal(statoCopia(amb).errore, null);
});

test('conflitto di scrittura: rilegge lo sha e riprova una volta', async () => {
  const { amb, github } = await ambienteConCopia();
  github.guasto = 'conflittoUnaVolta';
  amb.finestra.scriviJSON('spese', [SPESA]);
  await amb.avanza(5100);
  assert.equal(github.put(), 2);
  assert.ok(github.leggi(FILE_COPIA));
  assert.equal(statoCopia(amb).errore, null);
});

test('chiave scaduta: errore nello stato e nel registro, nessun blocco', async () => {
  const github = creaGitHubFinto();
  github.guasto = 401;
  const { amb } = await ambienteConCopia({ github });
  amb.finestra.scriviJSON('spese', [SPESA]);
  await amb.avanza(5100);
  assert.match(statoCopia(amb).errore, /Chiave non valida/);
  const ultimaDelBackup = registro(amb).filter(v => v.fonte === 'backup').pop();
  assert.equal(ultimaDelBackup.tipo, 'errore');
  assert.match(ultimaDelBackup.testo, /Chiave non valida/);
});

test('senza rete la copia riparte al giro dopo', async () => {
  const github = creaGitHubFinto();
  github.guasto = 'rete';
  const { amb } = await ambienteConCopia({ github });
  amb.finestra.scriviJSON('spese', [SPESA]);
  await amb.avanza(5100);
  assert.match(statoCopia(amb).errore, /Nessuna rete/);
  github.guasto = null;
  await amb.finestra.inviaCopiaAutomatica(false);
  await amb.aspetta();
  assert.equal(github.leggi(FILE_COPIA).dati.spese[0].id, SPESA.id);
  assert.equal(statoCopia(amb).errore, null);
});

test('lo sha si prende dall elenco della cartella', async () => {
  const { amb, github } = await ambienteConCopia();
  amb.finestra.scriviJSON('spese', [SPESA]);
  await amb.avanza(5100);
  amb.finestra.scriviJSON('spese', [SPESA, SPESA2]);
  await amb.avanza(5100);
  assert.equal(github.put(), 2);
  assert.equal(github.leggi(FILE_COPIA).dati.spese.length, 2);
  assert.ok(github.richieste.some(r => r.metodo === 'GET' && r.percorso === 'export'));
  assert.ok(!github.richieste.some(r => r.metodo === 'GET' && r.percorso === FILE_COPIA));
});

// ---------- Compito 4: protezioni e ripristino ----------

const speseFinte = (quante, prefisso) => Array.from({ length: quante }, (_, i) => ({
  id: prefisso + i, importoCent: 100 + i, categoria: 'bar', nota: '', quando: '2026-11-2' + (i % 9) + 'T08:00:00.000Z', fonte: 'mano', daRivedere: false
}));
const copiaFinta = spese => JSON.stringify({
  app: 'routine-giosambo', versione: 1, esportatoIl: '2026-11-30T10:00:00.000Z', copia: 'automatica',
  dati: { allenamenti: [], svegliePreferite: [], spese, agenda: [], diarioPesca: [] }
});
const speseDelTelefono = amb => JSON.parse(amb.memoria.get('spese') || '[]');
const statoCon25 = { quando: '2026-11-30T10:00:00.000Z', impronta: 'vecchia', totale: 25, conteggi: { spese: 25 }, pausa: null, errore: null, erroreIl: null };

test('prima copia con la cartella senza il file: la manda', async () => {
  const github = creaGitHubFinto();
  github.scrivi('export/lavoro-salvati.json', '{"versione":1,"salvati":[]}');
  const { amb } = await ambienteConCopia({ github, dati: { spese: [SPESA] } });
  await amb.avanza(5100);
  assert.equal(github.leggi(FILE_COPIA).dati.spese.length, 1);
  assert.equal(statoCopia(amb).pausa, null);
});

test('telefono senza memoria e copia più ricca su GitHub: pausa, nessuna scrittura', async () => {
  const github = creaGitHubFinto();
  github.scrivi(FILE_COPIA, copiaFinta(speseFinte(30, 'r')));
  const { amb } = await ambienteConCopia({ github, dati: { spese: speseFinte(2, 't') } });
  await amb.avanza(5100);
  assert.equal(github.put(), 0);
  assert.equal(github.leggi(FILE_COPIA).dati.spese.length, 30);
  assert.equal(statoCopia(amb).pausa, 'copia-piu-ricca');
  assert.ok(registro(amb).some(v => v.fonte === 'backup' && /pausa/.test(v.testo)));
});

test('record calati di più di 10: pausa finché non tocchi Invia copia ora', async () => {
  const github = creaGitHubFinto();
  github.scrivi(FILE_COPIA, copiaFinta(speseFinte(25, 't')));
  const { amb } = await ambienteConCopia({ github, dati: { spese: speseFinte(12, 't'), copiaAutomatica: { ...statoCon25, sha: github.sha(FILE_COPIA) } } });
  await amb.avanza(5100);
  assert.equal(github.put(), 0);
  assert.equal(statoCopia(amb).pausa, 'calo');
  await amb.finestra.inviaCopiaAutomatica(true);
  await amb.aspetta();
  assert.equal(github.put(), 1);
  assert.equal(github.leggi(FILE_COPIA).dati.spese.length, 12);
  assert.equal(statoCopia(amb).pausa, null);
  assert.equal(amb.domande.length, 1);
  assert.match(amb.domande[0], /25/);
  assert.match(amb.domande[0], /12/);
});

test('Invia copia ora con conferma negata non scrive', async () => {
  const github = creaGitHubFinto();
  github.scrivi(FILE_COPIA, copiaFinta(speseFinte(25, 't')));
  const { amb } = await ambienteConCopia({ github, conferma: () => false, dati: { spese: speseFinte(12, 't'), copiaAutomatica: { ...statoCon25, sha: github.sha(FILE_COPIA) } } });
  await amb.finestra.inviaCopiaAutomatica(true);
  await amb.aspetta();
  assert.equal(github.put(), 0);
  assert.equal(github.leggi(FILE_COPIA).dati.spese.length, 25);
  assert.equal(statoCopia(amb).pausa, 'calo');
});

test('Ripristina dalla copia aggiunge solo i record mancanti e poi la copia riparte', async () => {
  const github = creaGitHubFinto();
  const [s1, s2] = speseFinte(2, 's');
  github.scrivi(FILE_COPIA, copiaFinta([s1, s2]));
  const { amb } = await ambienteConCopia({ github, dati: { spese: [s1] } });
  await amb.finestra.ripristinaDallaCopia();
  await amb.aspetta();
  assert.deepEqual(speseDelTelefono(amb).map(s => s.id), ['s0', 's1']);
  await amb.avanza(5100);
  assert.equal(github.put(), 1);
  assert.equal(github.leggi(FILE_COPIA).dati.spese.length, 2);
});

test('Ripristina con una copia non valida non tocca i dati', async () => {
  const github = creaGitHubFinto();
  github.scrivi(FILE_COPIA, 'non json');
  const { amb } = await ambienteConCopia({ github, dati: { spese: [SPESA] } });
  await amb.finestra.ripristinaDallaCopia();
  await amb.aspetta();
  assert.match(amb.elemento('esito-copia').textContent, /non valida/);
  assert.deepEqual(speseDelTelefono(amb).map(s => s.id), [SPESA.id]);
});

test('importare un file di backup funziona come prima', async () => {
  const { amb } = await ambienteConCopia({ dati: { spese: [SPESA] } });
  const backup = JSON.parse(copiaFinta([SPESA, SPESA2]));
  const campo = amb.elemento('file-backup');
  campo.files = [new File([JSON.stringify(backup)], 'routine-backup-2026-11-30.json', { type: 'application/json' })];
  await amb.scatena(campo, 'change');
  assert.match(amb.elemento('esito-backup').textContent, /^Importati 0 allenamenti, 0 preferite, 1 spese/);
  assert.deepEqual(speseDelTelefono(amb).map(s => s.id), [SPESA.id, SPESA2.id]);
});

// ---------- Compito 5: Impostazioni e promemoria in Oggi ----------

const fs = require('node:fs');
const path = require('node:path');
const giorniFa = n => new Date(Date.now() - n * 86400000 - 60000).toISOString();

test('lo stato della copia dice ora e numero di record', async () => {
  const { amb } = await ambienteConCopia();
  amb.finestra.scriviJSON('spese', [SPESA]);
  await amb.avanza(5100);
  const testo = amb.elemento('stato-copia').textContent;
  assert.match(testo, /^Copia automatica: oggi alle \d\d:\d\d · 1 record\.$/);
});

test('senza casella lo stato invita a configurarla', async () => {
  const { amb } = await ambienteConCopia({ configurato: false });
  assert.equal(amb.elemento('stato-copia').textContent, 'Copia automatica: serve la casella di arrivo, qui sopra.');
});

test('in pausa lo stato dice i due numeri e cosa toccare', async () => {
  const github = creaGitHubFinto();
  github.scrivi(FILE_COPIA, copiaFinta(speseFinte(30, 'r')));
  const { amb } = await ambienteConCopia({ github, dati: { spese: speseFinte(2, 't') } });
  await amb.avanza(5100);
  const testo = amb.elemento('stato-copia').textContent;
  assert.match(testo, /in pausa/);
  assert.match(testo, /30 record, qui 2/);
  assert.match(testo, /Ripristina dalla copia/);
});

test('il pulsante Invia copia ora manda la copia e lo dice', async () => {
  const { amb, github } = await ambienteConCopia({ dati: { spese: [SPESA] } });
  await amb.scatena(amb.elemento('btn-invia-copia'), 'click');
  assert.equal(github.put(), 1);
  assert.equal(amb.elemento('esito-copia').textContent, 'Copia inviata.');
});

test('il promemoria resta nascosto se la copia è aggiornata, anche dopo 10 giorni', async () => {
  const { amb } = await ambienteConCopia({ dati: { spese: [SPESA] } });
  amb.finestra.scriviJSON('spese', [SPESA, SPESA2]);
  await amb.avanza(5100);
  const stato = statoCopia(amb);
  amb.memoria.set('copiaAutomatica', JSON.stringify({ ...stato, quando: giorniFa(10) }));
  amb.memoria.set('ultimoBackup', giorniFa(10));
  amb.finestra.mostraPromemoriaBackup();
  assert.equal(amb.elemento('promemoria-backup').hidden, true);
});

test('il promemoria segnala una copia ferma da 8 giorni', async () => {
  const vecchio = { quando: giorniFa(8), impronta: 'vecchia', totale: 1, conteggi: { spese: 1 }, pausa: null, errore: 'Chiave non valida o scaduta.', erroreIl: giorniFa(1) };
  const { amb } = await ambienteConCopia({ dati: { spese: [SPESA, SPESA2], copiaAutomatica: vecchio } });
  amb.finestra.mostraPromemoriaBackup();
  assert.equal(amb.elemento('promemoria-backup').hidden, false);
  assert.equal(amb.elemento('promemoria-backup-testo').textContent, 'Copia automatica ferma da 8 giorni: guarda in Impostazioni.');
});

test('nessun trattino lungo o medio nei file dell app', () => {
  const cartella = path.join(__dirname, '..');
  const file = ['app.js', 'index.html', 'style.css', 'sw.js']
    .concat(fs.readdirSync(__dirname).map(f => path.join('prove', f)));
  file.forEach(f => {
    const testo = fs.readFileSync(path.join(cartella, f), 'utf8');
    assert.ok(!testo.includes('\u2014'), 'trattino lungo in ' + f);
    assert.ok(!testo.includes('\u2013'), 'trattino medio in ' + f);
  });
});

// ---------- Correzioni dopo la revisione del passo 1 ----------

test('una scrittura che risponde 404 non vale come copia riuscita', async () => {
  const github = creaGitHubFinto();
  github.guasto = 'scrittura404';
  const { amb } = await ambienteConCopia({ github, dati: { spese: [SPESA] } });
  await amb.avanza(5100);
  assert.equal(statoCopia(amb).quando, null);
  assert.match(statoCopia(amb).errore, /Repository non trovato/);
  amb.finestra.mostraPromemoriaBackup();
  assert.equal(amb.elemento('promemoria-backup').hidden, false);
});

test('con la memoria vecchia e una copia più ricca scritta da altri: pausa', async () => {
  const github = creaGitHubFinto();
  github.scrivi(FILE_COPIA, copiaFinta(speseFinte(30, 'r')));
  const memoria = { quando: '2026-11-20T10:00:00.000Z', impronta: 'vecchia', totale: 5, conteggi: { spese: 5 }, sha: 'sha-di-una-copia-vecchia', pausa: null, errore: null, erroreIl: null };
  const { amb } = await ambienteConCopia({ github, dati: { spese: speseFinte(6, 't'), copiaAutomatica: memoria } });
  await amb.avanza(5100);
  assert.equal(github.put(), 0);
  assert.equal(github.leggi(FILE_COPIA).dati.spese.length, 30);
  assert.equal(statoCopia(amb).pausa, 'copia-piu-ricca');
});

test('se la copia su GitHub è quella scritta da noi non la riscarica', async () => {
  const { amb, github } = await ambienteConCopia();
  amb.finestra.scriviJSON('spese', [SPESA]);
  await amb.avanza(5100);
  amb.finestra.scriviJSON('spese', [SPESA, SPESA2]);
  await amb.avanza(5100);
  assert.equal(github.put(), 2);
  assert.ok(!github.richieste.some(r => r.metodo === 'GET' && r.percorso === FILE_COPIA));
});

test('conflitto perché altri hanno scritto una copia più ricca: rifà il controllo e va in pausa', async () => {
  const { amb, github } = await ambienteConCopia();
  amb.finestra.scriviJSON('spese', [SPESA]);
  await amb.avanza(5100);
  github.primaDelPut = () => github.scrivi(FILE_COPIA, copiaFinta(speseFinte(30, 'r')));
  amb.finestra.scriviJSON('spese', [SPESA, SPESA2]);
  await amb.avanza(5100);
  assert.equal(github.leggi(FILE_COPIA).dati.spese.length, 30);
  assert.equal(statoCopia(amb).pausa, 'copia-piu-ricca');
});

test('salvare la casella aggiorna lo stato e fa partire la copia', async () => {
  const { amb, github } = await ambienteConCopia({ configurato: false, dati: { spese: [SPESA] } });
  assert.match(amb.elemento('stato-copia').textContent, /serve la casella/);
  amb.elemento('github-repo').value = 'prova/routine-dati';
  amb.elemento('github-chiave').value = 'chiave-finta';
  await amb.scatena(amb.elemento('btn-salva-github'), 'click');
  assert.equal(amb.elemento('stato-copia').textContent, 'Copia automatica: non ancora inviata.');
  await amb.avanza(5100);
  assert.equal(github.leggi(FILE_COPIA).dati.spese[0].id, SPESA.id);
});

test('verso un repository pubblico la copia non parte', async () => {
  const github = creaGitHubFinto({ privato: false });
  const { amb } = await ambienteConCopia({ github, dati: { spese: [SPESA] } });
  await amb.avanza(5100);
  assert.equal(github.put(), 0);
  assert.match(statoCopia(amb).errore, /pubblico/);
});

test('nella copia non finiscono chiavi né impostazioni della casella', async () => {
  const { amb, github } = await ambienteConCopia({ dati: { spese: [SPESA], intervalsChiaveApi: 'chiave-intervals-finta' } });
  await amb.avanza(5100);
  const testo = github.file.get(FILE_COPIA);
  assert.ok(testo, 'la copia non è arrivata');
  ['chiave-finta', 'chiave-intervals-finta', 'githubChiave', 'githubRepo', 'intervalsChiaveApi'].forEach(parola => {
    assert.ok(!testo.includes(parola), 'nella copia c\'è ' + parola);
  });
});
