// ===================================================
// Funzioni di supporto
// ===================================================

// Legge un valore salvato in formato JSON (se manca o è rovinato, restituisce il predefinito)
function leggiJSON(chiave, predefinito) {
  try {
    const valore = localStorage.getItem(chiave);
    return valore ? JSON.parse(valore) : predefinito;
  } catch {
    return predefinito;
  }
}

// opzioni.importazione: i record che arrivano da un backup tengono la loro data di modifica (o nessuna)
function scriviJSON(chiave, valore, opzioni = {}) {
  if (TIPI_ELIMINATI.includes(chiave) && Array.isArray(valore)) registraCambiamenti(chiave, valore, opzioni);
  localStorage.setItem(chiave, JSON.stringify(valore));
  if (CHIAVI_DATI.includes(chiave)) segnalaCambioDati();
}

// ---------- Copia automatica: segnale di dati cambiati ----------
// Gli elenchi che finiscono nel backup (ognuno deve stare anche in creaBackup, sezione Backup).
// Quando uno cambia, dopo qualche secondo parte la copia automatica verso il repository dei dati.
// Più cambiamenti di fila partono in un solo invio.
const CHIAVI_DATI = ['allenamenti', 'svegliePreferite', 'spese', 'agenda', 'diarioPesca', 'diario', 'eliminati'];
const ATTESA_COPIA_MS = 5000;
let timerCopia = null;

function segnalaCambioDati() {
  clearTimeout(timerCopia);
  timerCopia = setTimeout(() => { inviaCopiaAutomatica(false); }, ATTESA_COPIA_MS);
}

// ---------- Modifiche e cancellazioni (per Aces) ----------
// Quando si scrive uno di questi elenchi, il vecchio si confronta con il nuovo: i record nuovi
// o cambiati ricevono modificatoIl, quelli spariti finiscono in "eliminati" (tenuti 180 giorni).
// Così ogni percorso (a mano, voce, Hevy, annulla, importazione) è coperto in un punto solo.
// Un record importato da un backup non riceve una data nuova: tiene la sua, o resta senza.
const CHIAVE_ELIMINATI = 'eliminati'; // [{ tipo, id, il }]
const GIORNI_ELIMINATI = 180;
const TIPI_ELIMINATI = ['spese', 'agenda', 'allenamenti', 'diarioPesca', 'diario'];

function registraCambiamenti(chiave, nuovo, opzioni = {}) {
  const vecchio = leggiJSON(chiave, []);
  const firma = r => JSON.stringify(Object.assign({}, r, { modificatoIl: undefined }));
  const prima = new Map((Array.isArray(vecchio) ? vecchio : []).filter(r => r && r.id)
    .map(r => [String(r.id), { firma: firma(r), modificatoIl: r.modificatoIl }]));
  const adesso = new Date().toISOString();
  const presenti = new Set();
  nuovo.forEach(r => {
    if (!r || !r.id) return;
    const id = String(r.id);
    presenti.add(id);
    const precedente = prima.get(id);
    if (!precedente) {
      if (!r.modificatoIl && !opzioni.importazione) r.modificatoIl = adesso;
    } else if (precedente.firma !== firma(r)) {
      r.modificatoIl = adesso;
    } else if (!r.modificatoIl && precedente.modificatoIl) {
      r.modificatoIl = precedente.modificatoIl; // riscritto uguale: la data di prima non si perde
    }
  });

  const limite = Date.now() - GIORNI_ELIMINATI * 86400000;
  const elenco = leggiJSON(CHIAVE_ELIMINATI, []);
  const tenuti = (Array.isArray(elenco) ? elenco : []).filter(e =>
    e && new Date(e.il).getTime() >= limite && !(e.tipo === chiave && presenti.has(String(e.id))));
  const gia = new Set(tenuti.map(e => e.tipo + '|' + e.id));
  [...prima.keys()].filter(id => !presenti.has(id) && !gia.has(chiave + '|' + id))
    .forEach(id => tenuti.push({ tipo: chiave, id, il: adesso }));
  if (JSON.stringify(tenuti) !== JSON.stringify(elenco)) localStorage.setItem(CHIAVE_ELIMINATI, JSON.stringify(tenuti));
}

// ---------- Versione dei dati salvati ----------
// Quando un giorno cambiera il modo di salvare qualcosa, qui si aggiunge
// un passo di conversione: all'avvio i dati vecchi vengono portati al formato nuovo.
const CHIAVE_VERSIONE_SCHEMA = 'versioneSchema';
const VERSIONE_SCHEMA = 1;

function migraDati() {
  const versione = Number(localStorage.getItem(CHIAVE_VERSIONE_SCHEMA) || 0);
  if (versione >= VERSIONE_SCHEMA) return;
  // Versione 1: punto di partenza, nessuna conversione necessaria.
  localStorage.setItem(CHIAVE_VERSIONE_SCHEMA, String(VERSIONE_SCHEMA));
}
migraDati();

// ---------- Registro eventi (visibile in Impostazioni) ----------
// Tiene le ultime frasi arrivate dalla voce e gli errori di collegamento,
// cosi se qualcosa "sparisce" si puo vedere cosa e successo.
const CHIAVE_REGISTRO = 'registroEventi';
const MAX_REGISTRO = 50;
const FONTI_REGISTRO = {
  voce: 'Voce', github: 'GitHub', intervals: 'Intervals.icu', riepilogo: 'Riepilogo',
  meteo: 'Meteo', backup: 'Backup', sistema: 'Sistema', hevy: 'Hevy', lavoro: 'Lavoro', pesca: 'Pesca'
};

// tipo: 'voce' (arrivo applicato), 'errore', 'info'
function registra(tipo, fonte, testo) {
  try {
    const voci = leggiJSON(CHIAVE_REGISTRO, []);
    const ultima = voci[voci.length - 1];
    // Lo stesso errore ripetuto (per esempio senza rete) si annota al massimo una volta l'ora
    if (ultima && ultima.tipo === tipo && ultima.testo === testo &&
        Date.now() - new Date(ultima.quando) < 3600000) return;
    voci.push({ quando: new Date().toISOString(), tipo, fonte, testo: String(testo).slice(0, 160) });
    scriviJSON(CHIAVE_REGISTRO, voci.slice(-MAX_REGISTRO));
    mostraRegistro();
  } catch {
    // Il registro non deve mai bloccare l'app
  }
}

function mostraRegistro() {
  const elenco = document.getElementById('registro-elenco');
  if (!elenco) return;
  const voci = leggiJSON(CHIAVE_REGISTRO, []).slice(-20).reverse();
  elenco.innerHTML = '';
  if (voci.length === 0) {
    const vuoto = document.createElement('li');
    vuoto.className = 'registro-vuoto';
    vuoto.textContent = 'Nessun evento registrato.';
    elenco.append(vuoto);
    return;
  }
  voci.forEach(v => {
    const riga = document.createElement('li');
    riga.className = 'registro-riga';
    const segno = document.createElement('span');
    segno.className = 'registro-segno tipo-' + v.tipo;
    const centro = document.createElement('div');
    centro.className = 'voce-centro';
    const testo = document.createElement('div');
    testo.className = 'registro-testo';
    testo.textContent = v.testo;
    const sotto = document.createElement('div');
    sotto.className = 'voce-sotto';
    sotto.textContent = formattaData(v.quando) + ' ' + formattaOra(v.quando) + ' \u00b7 ' + (FONTI_REGISTRO[v.fonte] || v.fonte);
    centro.append(testo, sotto);
    riga.append(segno, centro);
    elenco.append(riga);
  });
}

// Esegue un comando rapido, con un testo opzionale come input
function apriComando(nome, testo) {
  let indirizzo = 'shortcuts://run-shortcut?name=' + encodeURIComponent(nome);
  if (testo !== undefined) {
    indirizzo += '&input=text&text=' + encodeURIComponent(testo);
  }
  window.location.href = indirizzo;
}

// "1 h 12 min" oppure "45 min"
function formattaDurata(ms) {
  const minuti = Math.round(ms / 60000);
  const ore = Math.floor(minuti / 60);
  const resto = minuti % 60;
  return ore > 0 ? ore + ' h ' + resto + ' min' : resto + ' min';
}

// "01:05:09"
function formattaCronometro(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const hh = String(Math.floor(s / 3600)).padStart(2, '0');
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return hh + ':' + mm + ':' + ss;
}

// "ven 13 nov"
function formattaData(iso) {
  return new Date(iso).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' });
}

// "18:05"
function formattaOra(iso) {
  return new Date(iso).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
}

// "2026-11-13" (data locale: per nomi dei file e richieste per data)
function dataPerNomeFile(d) {
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const gg = String(d.getDate()).padStart(2, '0');
  return d.getFullYear() + '-' + mm + '-' + gg;
}

// "2026-11-13T18:05": il formato che vogliono i campi data e ora del modulo (ora locale)
function perCampoDataOra(iso) {
  const d = new Date(iso);
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return dataPerNomeFile(d) + 'T' + hh + ':' + mi;
}

// Lunedì della settimana corrente alle 00:00
function inizioSettimana() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  const giorniDaLunedi = (d.getDay() + 6) % 7; // getDay: 0 = domenica, 1 = lunedì
  d.setDate(d.getDate() - giorniDaLunedi);
  return d;
}

// Giorno 1 del mese corrente alle 00:00
function inizioMese() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

// Crea una riga di elenco con titolo e sottotitolo
function creaRiga(titoloTesto, sottoTesto) {
  const riga = document.createElement('li');
  riga.className = 'riga';
  const sinistra = document.createElement('div');
  const titolo = document.createElement('div');
  titolo.className = 'riga-titolo';
  titolo.textContent = titoloTesto;
  const sotto = document.createElement('div');
  sotto.className = 'riga-sotto';
  sotto.textContent = sottoTesto;
  sinistra.append(titolo, sotto);
  riga.append(sinistra);
  return { riga, sinistra };
}

// Scrive un valore con le unità di misura più piccole: "12,3 km" -> 12,3 + <span class="unita">km</span>.
// Le parti fatte di lettere, "%" o "/" (km, min, bpm, /km, km/h...) diventano unità.
function scriviValore(el, testo) {
  el.textContent = '';
  testo = String(testo);
  if (testo === 'n/d') {
    el.textContent = testo;
    return;
  }
  testo.split(/(\s?[A-Za-z%/]+)/).forEach(parte => {
    if (!parte) return;
    if (/^\s?[A-Za-z%/]+$/.test(parte)) {
      const unita = document.createElement('span');
      unita.className = 'unita';
      unita.textContent = parte.trim();
      el.append(unita);
    } else {
      el.append(parte.replace(/^\s+/, '')); // lo spazio lo dà già il margine dell'unità
    }
  });
}

// Griglia di "strumenti" del riquadro principale: voci = [[etichetta, valore, nota?], ...]
function creaStrumenti(voci) {
  const griglia = document.createElement('div');
  griglia.className = 'strumenti';
  voci.forEach(([nome, testo, nota]) => {
    const strumento = document.createElement('div');
    strumento.className = 'strumento';
    const etichetta = document.createElement('span');
    etichetta.className = 'strumento-etichetta';
    etichetta.textContent = nome;
    const valore = document.createElement('span');
    valore.className = 'strumento-valore';
    scriviValore(valore, testo);
    strumento.append(etichetta, valore);
    if (nota) {
      const elNota = document.createElement('span');
      elNota.className = 'strumento-nota';
      elNota.textContent = nota;
      strumento.append(elNota);
    }
    griglia.append(strumento);
  });
  return griglia;
}

// Riepilogo mattutino (vedi la scheda Oggi): qui in cima perche la giornata
// viene disegnata gia all'avvio, prima che si arrivi alla sezione Oggi.
const CHIAVE_RIEPILOGO = 'riepilogoOggi';
const FILE_RIEPILOGO = 'out/oggi.json';
const PAUSA_RIEPILOGO_MS = 10 * 60 * 1000; // non serve rileggerlo a ogni tocco

let ultimaLetturaRiepilogo = 0;
let schedaNotizie = 'italia';

// Data di oggi in cima a ogni scheda ("sab 14 nov", in maiuscolo grazie allo stile)
function mostraDataOggi() {
  const oggi = new Date().toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' });
  document.querySelectorAll('.data-oggi').forEach(el => { el.textContent = oggi; });
}

mostraDataOggi();
// L'app può restare aperta in sottofondo per giorni: quando torna in primo piano aggiorna la data
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) mostraDataOggi();
});


// ===================================================
// Navigazione tra le schede in basso
// ===================================================

const tabs = document.querySelectorAll('.tab');
const viste = document.querySelectorAll('.vista');
const sottoschede = document.querySelectorAll('.sottoscheda');
const sottoviste = document.querySelectorAll('.sottovista');

const VISTE = ['oggi', 'agenda', 'spese', 'salute', 'pesca'];
const SOTTOVISTE = ['sonno', 'corsa', 'palestra']; // dentro la scheda Salute
// Le schede sono cambiate: chi aveva la versione precedente viene portato su quella nuova
const VISTE_VECCHIE = { sveglia: 'oggi', impostazioni: 'oggi', sonno: 'salute', corsa: 'salute', palestra: 'salute' };

const CHIAVE_SOTTOVISTA = 'ultimaSottovista';
let sottovistaAttiva = SOTTOVISTE.includes(localStorage.getItem(CHIAVE_SOTTOVISTA))
  ? localStorage.getItem(CHIAVE_SOTTOVISTA)
  : 'sonno';
let vistaPrecedente = 'oggi'; // dove tornare chiudendo le impostazioni

// Sottoschede di Salute: Sonno, Corsa, Palestra
function mostraSottovista(nome) {
  sottovistaAttiva = nome;
  sottoviste.forEach(v => v.classList.toggle('attiva', v.id === 'sotto-' + nome));
  sottoschede.forEach(b => b.classList.toggle('attiva', b.dataset.sotto === nome));
  document.body.dataset.vista = nome; // dentro Salute il colore segue la sottoscheda
  localStorage.setItem(CHIAVE_SOTTOVISTA, nome);
}

function mostraVista(nome) {
  if (!VISTE.includes(nome) && nome !== 'impostazioni') nome = VISTE_VECCHIE[nome] || 'oggi';

  viste.forEach(v => v.classList.toggle('attiva', v.id === 'vista-' + nome));
  tabs.forEach(t => t.classList.toggle('attiva', t.dataset.vista === nome));

  // Lo stile usa questo valore per il colore della sezione.
  // Le impostazioni non ne hanno uno proprio: tengono quello della scheda da cui arrivi.
  if (nome !== 'impostazioni') document.body.dataset.vista = nome;

  if (nome === 'salute') mostraSottovista(sottovistaAttiva);
  // La scheda Pesca si calcola quando la apri (rimandato: all'avvio il suo codice e piu in basso)
  if (nome === 'pesca' && typeof mostraPesca === 'function') setTimeout(() => mostraPesca(), 0);

  // Le impostazioni non sono una scheda della barra: non diventano la vista da riaprire
  if (nome !== 'impostazioni') {
    vistaPrecedente = nome;
    localStorage.setItem('ultimaVista', nome);
  }
  window.scrollTo(0, 0);
}

tabs.forEach(t => {
  t.addEventListener('click', () => mostraVista(t.dataset.vista));
});

sottoschede.forEach(b => {
  b.addEventListener('click', () => mostraSottovista(b.dataset.sotto));
});

// Ingranaggio in alto a destra: apre le impostazioni; "Chiudi" torna alla scheda di prima
document.querySelectorAll('[data-impostazioni]').forEach(b => {
  b.addEventListener('click', () => mostraVista('impostazioni'));
});
document.getElementById('btn-chiudi-impostazioni')
  .addEventListener('click', () => mostraVista(vistaPrecedente));

mostraVista(localStorage.getItem('ultimaVista') || 'oggi');


// ===================================================
// Sveglia
// ===================================================

// Un comando rapido per ogni tipo di ripetizione.
// I nomi devono coincidere esattamente con quelli in Comandi Rapidi.
// Comandi rapidi che portano un impegno nelle app di sistema, per avere le notifiche
const COMANDO_CALENDARIO = 'Routine Calendario';

const COMANDI_SVEGLIA = {
  una: 'Routine Sveglia',
  feriali: 'Routine Sveglia Feriali',
  ogni: 'Routine Sveglia Ogni giorno',
  weekend: 'Routine Sveglia Weekend'
};
const ETICHETTE_RIPETI = {
  una: 'una volta',
  feriali: 'lun-ven',
  ogni: 'ogni giorno',
  weekend: 'weekend'
};
const CHIAVE_PREFERITE = 'svegliePreferite'; // elenco di { id, ora, nome, ripeti }

const formSveglia = document.getElementById('form-sveglia');
const campoOra = document.getElementById('sveglia-ora');
const campoNomeSveglia = document.getElementById('sveglia-nome');
// Il messaggio si vede sia nel riquadro di Oggi sia nel pannello
const esitoSveglia = {
  set textContent(testo) {
    document.getElementById('sveglia-esito').textContent = testo;
    document.getElementById('sveglia-esito-pannello').textContent = testo;
  }
};
const elPreferite = document.getElementById('preferite');
const elPreferiteVuoto = document.getElementById('preferite-vuoto');
const elPreferiteAiuto = document.getElementById('preferite-aiuto');

// Legge ora, nome e ripetizione dal modulo (null se manca l'ora)
function leggiModuloSveglia() {
  const ora = campoOra.value; // formato "HH:MM"
  if (!ora) {
    esitoSveglia.textContent = 'Scegli un orario.';
    return null;
  }
  // Il carattere | separa ora e nome, quindi non può comparire nel nome
  const nome = (campoNomeSveglia.value.trim() || 'Sveglia').replaceAll('|', ' ');
  const ripeti = formSveglia.elements.ripeti.value || 'una';
  return { ora, nome, ripeti };
}

// Esegue il comando rapido giusto per la ripetizione scelta
function impostaSveglia(sveglia) {
  esitoSveglia.textContent =
    'Inviata: ' + sveglia.ora + ' ' + sveglia.nome + ' (' + ETICHETTE_RIPETI[sveglia.ripeti] + ')';
  apriComando(COMANDI_SVEGLIA[sveglia.ripeti], sveglia.ora + '|' + sveglia.nome);
}

formSveglia.addEventListener('submit', evento => {
  evento.preventDefault(); // evita che la pagina si ricarichi
  const sveglia = leggiModuloSveglia();
  if (sveglia) impostaSveglia(sveglia);
});

document.getElementById('btn-salva-preferita').addEventListener('click', () => {
  const sveglia = leggiModuloSveglia();
  if (!sveglia) return;

  const preferite = leggiJSON(CHIAVE_PREFERITE, []);
  const doppione = preferite.some(p =>
    p.ora === sveglia.ora && p.nome === sveglia.nome && p.ripeti === sveglia.ripeti
  );
  if (doppione) {
    esitoSveglia.textContent = 'Questa sveglia è già tra le preferite.';
    return;
  }

  preferite.push({ id: Date.now().toString(), ...sveglia });
  scriviJSON(CHIAVE_PREFERITE, preferite);
  esitoSveglia.textContent = 'Salvata tra le preferite.';
  mostraPreferite();
});

// Disegna l'elenco delle preferite, in ordine di orario
function mostraPreferite() {
  const preferite = leggiJSON(CHIAVE_PREFERITE, []).slice().sort((a, b) => a.ora.localeCompare(b.ora));

  elPreferite.innerHTML = '';
  elPreferiteVuoto.hidden = preferite.length > 0;
  elPreferiteAiuto.hidden = preferite.length === 0;

  preferite.forEach(p => {
    const { riga } = creaRiga(p.nome, p.ora + ' · ' + ETICHETTE_RIPETI[p.ripeti]);

    const elimina = document.createElement('button');
    elimina.className = 'btn-elimina';
    elimina.textContent = '×';
    elimina.setAttribute('aria-label', 'Elimina');
    elimina.addEventListener('click', evento => {
      evento.stopPropagation(); // non attivare anche il tocco sulla riga
      if (!confirm('Eliminare la preferita "' + p.nome + '"?')) return;
      const rimanenti = leggiJSON(CHIAVE_PREFERITE, []).filter(x => x.id !== p.id);
      scriviJSON(CHIAVE_PREFERITE, rimanenti);
      mostraPreferite();
    });
    riga.append(elimina);

    riga.addEventListener('click', () => {
      const domanda = 'Impostare la sveglia "' + p.nome + '" alle ' + p.ora + ' (' + ETICHETTE_RIPETI[p.ripeti] + ')?';
      if (confirm(domanda)) impostaSveglia(p);
    });

    elPreferite.append(riga);
  });
  mostraSveglieRapide(); // il riquadro di Oggi mostra le stesse preferite
}

mostraPreferite();


// ===================================================
// Palestra
// ===================================================

const COMANDO_HEVY = 'Routine Hevy';
const CHIAVE_IN_CORSO = 'allenamentoInCorso'; // { inizio, fine? }
const CHIAVE_ALLENAMENTI = 'allenamenti';     // elenco degli allenamenti salvati

const elInattivo = document.getElementById('palestra-inattivo');
const elInCorso = document.getElementById('palestra-incorso');
const formSalva = document.getElementById('palestra-salva');
const elCronometro = document.getElementById('cronometro');
const elInizioAlle = document.getElementById('inizio-alle');
const elRiepilogoDurata = document.getElementById('riepilogo-durata');
const campoNomeAll = document.getElementById('allenamento-nome');
const campoNota = document.getElementById('allenamento-nota');
const elNomiAll = document.getElementById('nomi-allenamenti');
const elStorico = document.getElementById('storico');
const elStoricoVuoto = document.getElementById('storico-vuoto');
const elStoricoAiuto = document.getElementById('storico-aiuto');
const elStatSettNum = document.getElementById('stat-sett-num');
const elStatSettTempo = document.getElementById('stat-sett-tempo');
const elStatMeseNum = document.getElementById('stat-mese-num');
const elStatMedia = document.getElementById('stat-media');

let intervalloCronometro = null;

// Mostra lo stato giusto (inattivo, in corso, salvataggio) in base ai dati salvati
function aggiornaPalestra() {
  const inCorso = leggiJSON(CHIAVE_IN_CORSO, null);
  const terminato = inCorso && inCorso.fine;

  elInattivo.hidden = !!inCorso;
  elInCorso.hidden = !inCorso || !!terminato;
  formSalva.hidden = !terminato;

  clearInterval(intervalloCronometro);

  if (inCorso && !terminato) {
    elInizioAlle.textContent = 'Iniziato alle ' + formattaOra(inCorso.inizio);
    const aggiornaCronometro = () => {
      elCronometro.textContent = formattaCronometro(Date.now() - new Date(inCorso.inizio));
    };
    aggiornaCronometro();
    intervalloCronometro = setInterval(aggiornaCronometro, 1000);
  }

  if (terminato) {
    const durata = new Date(inCorso.fine) - new Date(inCorso.inizio);
    elRiepilogoDurata.textContent =
      formattaOra(inCorso.inizio) + ' → ' + formattaOra(inCorso.fine) + ' · ' + formattaDurata(durata);
  }

  const allenamenti = leggiJSON(CHIAVE_ALLENAMENTI, []);
  mostraRiepilogo(allenamenti);
  mostraStorico(allenamenti);
}

// Calcola e mostra i 4 numeri del riepilogo
function mostraRiepilogo(allenamenti) {
  const settimana = inizioSettimana();
  const mese = inizioMese();

  const diSettimana = allenamenti.filter(a => new Date(a.inizio) >= settimana);
  const diMese = allenamenti.filter(a => new Date(a.inizio) >= mese);

  const tempoSettimana = diSettimana.reduce((somma, a) => somma + a.durataMs, 0);
  const tempoMese = diMese.reduce((somma, a) => somma + a.durataMs, 0);
  const media = diMese.length > 0 ? tempoMese / diMese.length : 0;

  elStatSettNum.textContent = diSettimana.length;
  scriviValore(elStatSettTempo, formattaDurata(tempoSettimana));
  elStatMeseNum.textContent = diMese.length;
  scriviValore(elStatMedia, formattaDurata(media));
}

// Disegna l'elenco degli allenamenti salvati, dal più recente
function mostraStorico(allenamenti) {
  const ordinati = allenamenti.slice().sort((a, b) => b.inizio.localeCompare(a.inizio));

  elStorico.innerHTML = '';
  elStoricoVuoto.hidden = ordinati.length > 0;
  elStoricoAiuto.hidden = ordinati.length === 0;

  ordinati.forEach(a => {
    const { riga, sinistra } = creaRiga(a.nome, formattaData(a.inizio) + ' · ' + formattaOra(a.inizio));

    if (a.nota) {
      const nota = document.createElement('div');
      nota.className = 'riga-nota';
      nota.textContent = a.nota;
      sinistra.append(nota);
    }

    // Esercizi, volume e battito (la parte Hevy si carica dopo: al primo disegno puo mancare)
    let extra = '';
    try { extra = sottotitoloHevy(a); } catch { extra = ''; }
    if (extra) {
      const r = document.createElement('div');
      r.className = 'riga-sotto';
      r.textContent = extra;
      sinistra.append(r);
    }

    const destra = document.createElement('div');
    destra.className = 'riga-valore';
    destra.textContent = formattaDurata(a.durataMs);
    riga.append(destra);

    // Tocco sulla riga: apre il dettaglio (da li si puo modificare)
    riga.addEventListener('click', () => apriDettaglioAllenamento(a));

    elStorico.append(riga);
  });

  // Suggerimenti per il campo Nome: i nomi già usati
  elNomiAll.innerHTML = '';
  [...new Set(allenamenti.map(a => a.nome))].forEach(nome => {
    const opzione = document.createElement('option');
    opzione.value = nome;
    elNomiAll.append(opzione);
  });
}

// Inizia: salva l'ora di inizio e apre Hevy
document.getElementById('btn-inizia').addEventListener('click', () => {
  scriviJSON(CHIAVE_IN_CORSO, { inizio: new Date().toISOString() });
  aggiornaPalestra();
  apriComando(COMANDO_HEVY);
});

document.getElementById('btn-apri-hevy').addEventListener('click', () => {
  apriComando(COMANDO_HEVY);
});

// Termina: fissa subito l'ora di fine, poi chiede nome e nota
document.getElementById('btn-termina').addEventListener('click', () => {
  const inCorso = leggiJSON(CHIAVE_IN_CORSO, null);
  if (!inCorso) return;
  inCorso.fine = new Date().toISOString();
  scriviJSON(CHIAVE_IN_CORSO, inCorso);
  campoNomeAll.value = '';
  campoNota.value = '';
  aggiornaPalestra();
});

// Torna all'allenamento: annulla il "Termina"
document.getElementById('btn-riprendi').addEventListener('click', () => {
  const inCorso = leggiJSON(CHIAVE_IN_CORSO, null);
  if (!inCorso) return;
  delete inCorso.fine;
  scriviJSON(CHIAVE_IN_CORSO, inCorso);
  aggiornaPalestra();
});

document.getElementById('btn-annulla').addEventListener('click', () => {
  if (confirm("Annullare l'allenamento in corso? Non verrà salvato.")) {
    localStorage.removeItem(CHIAVE_IN_CORSO);
    aggiornaPalestra();
  }
});

// Salva: aggiunge l'allenamento allo storico
formSalva.addEventListener('submit', evento => {
  evento.preventDefault();
  const inCorso = leggiJSON(CHIAVE_IN_CORSO, null);
  const nome = campoNomeAll.value.trim();
  if (!inCorso || !inCorso.fine || !nome) return;

  const allenamenti = leggiJSON(CHIAVE_ALLENAMENTI, []);
  allenamenti.push({
    id: Date.now().toString(),
    nome: nome,
    inizio: inCorso.inizio,
    fine: inCorso.fine,
    durataMs: new Date(inCorso.fine) - new Date(inCorso.inizio),
    nota: campoNota.value.trim()
  });
  scriviJSON(CHIAVE_ALLENAMENTI, allenamenti);
  localStorage.removeItem(CHIAVE_IN_CORSO);
  aggiornaPalestra();
});


// ---------- Modifica di un allenamento salvato ----------

const veloModifica = document.getElementById('velo-modifica');
const formModifica = document.getElementById('form-modifica');
const campoModNome = document.getElementById('mod-nome');
const campoModInizio = document.getElementById('mod-inizio');
const campoModFine = document.getElementById('mod-fine');
const campoModNota = document.getElementById('mod-nota');
const esitoModifica = document.getElementById('mod-esito');

let idInModifica = null;

function apriModifica(allenamento) {
  idInModifica = allenamento.id;
  campoModNome.value = allenamento.nome;
  campoModInizio.value = perCampoDataOra(allenamento.inizio);
  campoModFine.value = perCampoDataOra(allenamento.fine);
  campoModNota.value = allenamento.nota || '';
  esitoModifica.textContent = '';
  veloModifica.hidden = false;
}

function chiudiModifica() {
  veloModifica.hidden = true;
  idInModifica = null;
}

formModifica.addEventListener('submit', evento => {
  evento.preventDefault();
  const nome = campoModNome.value.trim();
  const inizio = new Date(campoModInizio.value); // interpretato come ora locale
  const fine = new Date(campoModFine.value);

  if (!nome) {
    esitoModifica.textContent = 'Il nome non può essere vuoto.';
    return;
  }
  if (isNaN(inizio) || isNaN(fine)) {
    esitoModifica.textContent = 'Inserisci data e ora di inizio e fine.';
    return;
  }
  if (fine <= inizio) {
    esitoModifica.textContent = "La fine deve essere dopo l'inizio.";
    return;
  }

  // Aggiorna solo i campi modificati, lasciando intatti gli altri dati dell'allenamento
  const allenamenti = leggiJSON(CHIAVE_ALLENAMENTI, []).map(a => {
    if (a.id !== idInModifica) return a;
    return {
      ...a,
      nome: nome,
      inizio: inizio.toISOString(),
      fine: fine.toISOString(),
      durataMs: fine - inizio,
      nota: campoModNota.value.trim()
    };
  });
  scriviJSON(CHIAVE_ALLENAMENTI, allenamenti);
  chiudiModifica();
  aggiornaPalestra();
});

document.getElementById('btn-mod-elimina').addEventListener('click', () => {
  if (!confirm('Eliminare questo allenamento?')) return;
  const rimanenti = leggiJSON(CHIAVE_ALLENAMENTI, []).filter(a => a.id !== idInModifica);
  scriviJSON(CHIAVE_ALLENAMENTI, rimanenti);
  chiudiModifica();
  aggiornaPalestra();
});

document.getElementById('btn-mod-annulla').addEventListener('click', chiudiModifica);

// Tocco sulla zona scura fuori dal pannello: chiude senza salvare
veloModifica.addEventListener('click', evento => {
  if (evento.target === veloModifica) chiudiModifica();
});

aggiornaPalestra();


// ===================================================
// Intervals.icu: scarica i dati del Suunto (scheda Impostazioni)
// ===================================================

const CHIAVE_API_INTERVALS = 'intervalsChiaveApi'; // resta solo su questo iPhone, mai nel backup
const CHIAVE_DATI_SALUTE = 'datiSalute';           // { notti: { "AAAA-MM-GG": {...} }, attivita: { id: {...} } }
const CHIAVE_ULTIMA_SYNC = 'ultimaSincronizzazione';
const CHIAVE_VERSIONE_DATI = 'versioneDatiSalute';
const VERSIONE_DATI = '3'; // se cambia, alla prossima apertura si riscarica tutto (3: tempo di registrazione)
const GIORNI_DA_SCARICARE = 90;
const ORE_TRA_SYNC_AUTOMATICHE = 1;

const campoChiaveIntervals = document.getElementById('intervals-chiave');
const elStatoSync = document.getElementById('stato-sync');
const esitoSync = document.getElementById('esito-sync');

function mostraEsitoSync(testo, errore) {
  esitoSync.textContent = testo;
  esitoSync.classList.toggle('esito-errore', !!errore);
}

// Chiama un indirizzo dell'API di Intervals.icu per il proprio account (athlete/0)
async function chiamaIntervals(percorso) {
  const chiave = localStorage.getItem(CHIAVE_API_INTERVALS);
  if (!chiave) throw new Error('Chiave API mancante: incollala e tocca "Salva chiave".');

  const risposta = await fetch('https://intervals.icu/api/v1/athlete/0/' + percorso, {
    headers: { Authorization: 'Basic ' + btoa('API_KEY:' + chiave) }
  });
  if (risposta.status === 401 || risposta.status === 403) {
    throw new Error('Chiave API non valida: controllala su Intervals.icu.');
  }
  if (!risposta.ok) throw new Error('Intervals.icu ha risposto con errore ' + risposta.status + '.');
  return risposta.json();
}

// Scarica benessere (sonno, battiti a riposo, HRV...) e attività degli ultimi giorni
async function sincronizza() {
  const oggi = new Date();
  const inizio = new Date();
  inizio.setDate(inizio.getDate() - GIORNI_DA_SCARICARE);
  const intervallo = 'oldest=' + dataPerNomeFile(inizio) + '&newest=' + dataPerNomeFile(oggi);

  const [benessere, attivita] = await Promise.all([
    chiamaIntervals('wellness?' + intervallo),
    chiamaIntervals('activities?' + intervallo)
  ]);

  const dati = leggiJSON(CHIAVE_DATI_SALUTE, { notti: {}, attivita: {} });

  // Benessere: una voce per giorno. Teniamo solo i campi che ci servono.
  benessere.forEach(g => {
    const voce = {
      data: g.id,                 // giorno del risveglio, "AAAA-MM-GG"
      sonnoSec: g.sleepSecs,
      punteggioSonno: g.sleepScore,
      qualitaSonno: g.sleepQuality, // 1 eccellente, 2 buona, 3 discreta, 4 scarsa
      fcRiposo: g.restingHR,
      fcMediaSonno: g.avgSleepingHR,
      hrv: g.hrv,
      spo2: g.spO2,
      passi: g.steps
    };
    const haDati = Object.keys(voce).some(k => k !== 'data' && voce[k] !== null && voce[k] !== undefined);
    if (haDati) dati.notti[g.id] = voce;
  });

  // Attività registrate col Suunto
  attivita.forEach(a => {
    dati.attivita[a.id] = {
      id: a.id,
      nome: a.name,
      tipo: a.type,                     // es. "Run"
      inizio: a.start_date,             // orario UTC, confrontabile con gli allenamenti salvati
      durataSec: a.elapsed_time,        // tempo totale, pause comprese
      movimentoSec: a.moving_time,      // tempo in movimento ricalcolato da Intervals.icu dalla velocita
      registrazioneSec: a.icu_recording_time, // tempo con le pause tolte: e la "Durata" dell'app Suunto
      distanzaM: a.icu_distance || a.distance, // icu_distance e la distanza consigliata da Intervals.icu
      dislivelloM: a.total_elevation_gain,
      fcMedia: a.average_heartrate,
      fcMax: a.max_heartrate,
      calorie: a.calories,
      carico: a.icu_training_load,
      zoneFcSec: a.icu_hr_zone_times,   // secondi passati in ciascuna zona
      zoneFcLimiti: a.icu_hr_zones      // limite superiore (bpm) di ciascuna zona
    };
  });

  scriviJSON(CHIAVE_DATI_SALUTE, dati);
  localStorage.setItem(CHIAVE_ULTIMA_SYNC, new Date().toISOString());
  localStorage.setItem(CHIAVE_VERSIONE_DATI, VERSIONE_DATI);
  return dati;
}

// Aggiorna tutte le schede che mostrano dati scaricati
function aggiornaSchedeSalute() {
  mostraStatoSync();
  mostraCorsa();
  mostraSonno();
  aggiornaPalestra(); // il battito degli allenamenti arriva dalle attivita appena scaricate
}

// Sincronizzazione avviata da un pulsante: mostra l'esito in Impostazioni.
// Restituisce il messaggio d'errore, oppure null se è andata bene.
async function sincronizzaConEsito() {
  mostraEsitoSync('Sincronizzazione in corso...');
  let messaggioErrore = null;
  try {
    await sincronizza();
    mostraEsitoSync('Sincronizzazione completata.');
  } catch (errore) {
    messaggioErrore = errore.message || 'Sincronizzazione non riuscita: controlla la connessione.';
    mostraEsitoSync(messaggioErrore, true);
    registra('errore', 'intervals', messaggioErrore);
  }
  aggiornaSchedeSalute();
  return messaggioErrore;
}

function mostraStatoSync() {
  const haChiave = !!localStorage.getItem(CHIAVE_API_INTERVALS);
  campoChiaveIntervals.placeholder = haChiave ? 'Chiave salvata (incolla per sostituirla)' : 'Incolla la chiave API';

  const ultima = localStorage.getItem(CHIAVE_ULTIMA_SYNC);
  const dati = leggiJSON(CHIAVE_DATI_SALUTE, { notti: {}, attivita: {} });
  const nottiConSonno = Object.values(dati.notti).filter(n => n.sonnoSec).length;
  const numAttivita = Object.keys(dati.attivita).length;

  elStatoSync.textContent = ultima
    ? 'Ultima sincronizzazione: ' + formattaData(ultima) + ' alle ' + formattaOra(ultima) +
      ' · ' + nottiConSonno + ' notti con sonno · ' + numAttivita + ' attività'
    : 'Mai sincronizzato.';
}

document.getElementById('btn-salva-chiave').addEventListener('click', () => {
  const chiave = campoChiaveIntervals.value.trim();
  if (!chiave) {
    mostraEsitoSync('Incolla prima la chiave API.', true);
    return;
  }
  localStorage.setItem(CHIAVE_API_INTERVALS, chiave);
  campoChiaveIntervals.value = '';
  mostraEsitoSync('Chiave salvata.');
  mostraStatoSync();
});

document.getElementById('btn-sincronizza').addEventListener('click', sincronizzaConEsito);

// Sincronizzazione automatica all'apertura, se è passata almeno un'ora dall'ultima
// (oppure subito, se i dati salvati sono di una versione vecchia dell'app)
async function sincronizzaSeServe() {
  if (!localStorage.getItem(CHIAVE_API_INTERVALS) || !navigator.onLine) return;
  const ultima = localStorage.getItem(CHIAVE_ULTIMA_SYNC);
  const versioneOk = localStorage.getItem(CHIAVE_VERSIONE_DATI) === VERSIONE_DATI;
  if (versioneOk && ultima && Date.now() - new Date(ultima) < ORE_TRA_SYNC_AUTOMATICHE * 3600000) return;
  try {
    await sincronizza();
    aggiornaSchedeSalute();
  } catch (errore) {
    // In automatico l'errore non interrompe nulla: resta solo nel registro
    registra('errore', 'intervals', errore.message || 'Sincronizzazione automatica non riuscita.');
  }
}

mostraStatoSync();


// ===================================================
// Corsa: dati del Suunto scaricati da Intervals.icu
// ===================================================

const TIPI_CORSA = ['Run', 'TrailRun', 'VirtualRun'];
const PASSO_MIN_SEC = 150; // 2:30 /km: sotto è una registrazione anomala
const PASSO_MAX_SEC = 720; // 12:00 /km: sopra è una registrazione anomala
const SETTIMANE_GRAFICO = 8;
const CORSE_GRAFICO = 12;
const SVG_NS = 'http://www.w3.org/2000/svg';

const elCorsaVuoto = document.getElementById('corsa-vuoto');
const elCorsaContenuto = document.getElementById('corsa-contenuto');
const elCorsaUltima = document.getElementById('corsa-ultima');
const elCorsaStorico = document.getElementById('corsa-storico');
const elCorsaFonte = document.getElementById('corsa-fonte');

// Elenco delle corse salvate, dalla più recente
function leggiCorse() {
  const dati = leggiJSON(CHIAVE_DATI_SALUTE, { notti: {}, attivita: {} });
  return Object.values(dati.attivita)
    .filter(a => TIPI_CORSA.includes(a.tipo) && a.distanzaM > 0)
    .sort((a, b) => b.inizio.localeCompare(a.inizio));
}

// Il tempo su cui si calcola il passo: lo stesso dell'app Suunto (pause tolte),
// altrimenti il tempo in movimento, altrimenti il tempo totale
function tempoCorsaSec(corsa) {
  return corsa.registrazioneSec || corsa.movimentoSec || corsa.durataSec;
}

// Secondi per km
function passoSec(corsa) {
  return tempoCorsaSec(corsa) / (corsa.distanzaM / 1000);
}

function passoValido(corsa) {
  const p = passoSec(corsa);
  return p >= PASSO_MIN_SEC && p <= PASSO_MAX_SEC;
}

// "8,03" (km con due decimali e virgola)
function formattaKm(metri, decimali = 2) {
  return (metri / 1000).toFixed(decimali).replace('.', ',');
}

// "5:59 /km"
function formattaPasso(secondiAlKm) {
  const totale = Math.round(secondiAlKm);
  const min = Math.floor(totale / 60);
  const sec = String(totale % 60).padStart(2, '0');
  return min + ':' + sec + ' /km';
}

function valoreOnd(valore, suffisso) {
  return valore === null || valore === undefined ? 'n/d' : Math.round(valore) + suffisso;
}

// Crea un elemento SVG con i suoi attributi
function elementoSvg(tipo, attributi) {
  const el = document.createElementNS(SVG_NS, tipo);
  Object.entries(attributi).forEach(([k, v]) => el.setAttribute(k, v));
  return el;
}

// Grafico a colonne (una sola serie): punti = [{ etichetta, valore, dettaglio }]
function disegnaColonne(contenitore, info, punti, formattaAsse, testoIniziale, obiettivo) {
  const L = 340, A = 170, sx = 34, dx = 8, su = 10, giu = 24;
  const largh = L - sx - dx, alt = A - su - giu;
  // Con un obiettivo (es. 8 h di sonno) la scala lo comprende sempre
  const massimo = Math.max(...punti.map(p => p.valore), obiettivo || 0, 0);
  // Fondo scala arrotondato (numero pari sotto 20, decina sopra) così le tacche sono numeri tondi
  const scala = massimo <= 0 ? 2 : massimo < 20 ? Math.ceil(massimo / 2) * 2 : Math.ceil(massimo / 10) * 10;

  const svg = elementoSvg('svg', { viewBox: '0 0 ' + L + ' ' + A, role: 'img' });

  // Griglia orizzontale: base, metà, massimo
  [0, 0.5, 1].forEach(f => {
    const y = su + alt - f * alt;
    svg.append(elementoSvg('line', { class: 'griglia', x1: sx, x2: L - dx, y1: y, y2: y }));
    const testo = elementoSvg('text', { class: 'asse', x: sx - 6, y: y + 4, 'text-anchor': 'end' });
    testo.textContent = formattaAsse(f * scala);
    svg.append(testo);
  });

  const fascia = largh / punti.length;
  const spessore = Math.min(24, fascia - 6);
  const barre = [];

  punti.forEach((p, i) => {
    const cx = sx + fascia * i + fascia / 2;
    const h = (p.valore / scala) * alt;
    const x = cx - spessore / 2;
    const yBase = su + alt;
    const r = Math.min(4, h);

    // Colonna con angoli arrotondati solo in alto, base squadrata
    if (h > 0) {
      const d = 'M' + x + ',' + yBase +
        ' V' + (yBase - h + r) +
        ' Q' + x + ',' + (yBase - h) + ' ' + (x + r) + ',' + (yBase - h) +
        ' H' + (x + spessore - r) +
        ' Q' + (x + spessore) + ',' + (yBase - h) + ' ' + (x + spessore) + ',' + (yBase - h + r) +
        ' V' + yBase + ' Z';
      const barra = elementoSvg('path', { class: 'barra' + (obiettivo && p.valore >= obiettivo ? ' sopra' : ''), d });
      barre.push(barra);
      svg.append(barra);
    } else {
      barre.push(null);
    }

    const etichetta = elementoSvg('text', { class: 'asse', x: cx, y: A - 6, 'text-anchor': 'middle' });
    etichetta.textContent = p.etichetta;
    svg.append(etichetta);

    // Area di tocco grande quanto tutta la fascia
    const bersaglio = elementoSvg('rect', { class: 'bersaglio', x: sx + fascia * i, y: su, width: fascia, height: alt + giu });
    bersaglio.addEventListener('click', () => {
      barre.forEach(b => b && b.classList.remove('selezionata'));
      if (barre[i]) barre[i].classList.add('selezionata');
      info.textContent = p.dettaglio;
    });
    svg.append(bersaglio);
  });

  // Linea tratteggiata dell'obiettivo, sopra le colonne
  if (obiettivo) {
    const y = su + alt - (obiettivo / scala) * alt;
    svg.append(elementoSvg('line', { class: 'obiettivo', x1: sx, x2: L - dx, y1: y, y2: y }));
    const testo = elementoSvg('text', { class: 'asse obiettivo-testo', x: sx - 6, y: y + 4, 'text-anchor': 'end' });
    testo.textContent = formattaAsse(obiettivo);
    svg.append(testo);
  }

  contenitore.innerHTML = '';
  contenitore.append(svg);
  info.textContent = testoIniziale;
}

// Grafico a linea (una sola serie): punti = [{ etichetta, valore, dettaglio }].
// Con "invertito" i valori piccoli stanno in alto (per il passo: più veloce = più in alto).
function disegnaLinea(contenitore, info, punti, formattaAsse, invertito, testoIniziale) {
  const L = 340, A = 170, sx = 46, dx = 12, su = 12, giu = 24;
  const largh = L - sx - dx, alt = A - su - giu;
  const valori = punti.map(p => p.valore);
  let min = Math.min(...valori), max = Math.max(...valori);
  if (max - min < 1) { min -= 15; max += 15; }
  const margine = (max - min) * 0.1;
  min -= margine;
  max += margine;

  const yDi = v => {
    const f = (v - min) / (max - min);
    return invertito ? su + f * alt : su + alt - f * alt;
  };
  const xDi = i => punti.length === 1 ? sx + largh / 2 : sx + (largh * i) / (punti.length - 1);

  const svg = elementoSvg('svg', { viewBox: '0 0 ' + L + ' ' + A, role: 'img' });

  // Griglia: valore più alto, intermedio, più basso del grafico
  [0, 0.5, 1].forEach(f => {
    const y = su + f * alt;
    const valore = invertito ? min + f * (max - min) : max - f * (max - min);
    svg.append(elementoSvg('line', { class: 'griglia', x1: sx, x2: L - dx, y1: y, y2: y }));
    const testo = elementoSvg('text', { class: 'asse', x: sx - 6, y: y + 4, 'text-anchor': 'end' });
    testo.textContent = formattaAsse(valore);
    svg.append(testo);
  });

  const percorso = punti.map((p, i) => (i === 0 ? 'M' : 'L') + xDi(i) + ',' + yDi(p.valore)).join(' ');
  svg.append(elementoSvg('path', { class: 'linea', d: percorso }));

  // Etichette sull'asse orizzontale: prima e ultima data
  [0, punti.length - 1].forEach((i, n) => {
    if (n === 1 && i === 0) return;
    const testo = elementoSvg('text', {
      class: 'asse', x: xDi(i), y: A - 6,
      'text-anchor': punti.length === 1 ? 'middle' : (n === 0 ? 'start' : 'end')
    });
    testo.textContent = punti[i].etichetta;
    svg.append(testo);
  });

  const cerchi = [];
  punti.forEach((p, i) => {
    const cerchio = elementoSvg('circle', { class: 'punto', cx: xDi(i), cy: yDi(p.valore), r: 5 });
    cerchi.push(cerchio);
    svg.append(cerchio);
  });

  // Aree di tocco: strisce verticali attorno a ogni punto
  punti.forEach((p, i) => {
    const passo = punti.length === 1 ? largh : largh / (punti.length - 1);
    const bersaglio = elementoSvg('rect', {
      class: 'bersaglio', x: xDi(i) - passo / 2, y: 0, width: passo, height: A
    });
    bersaglio.addEventListener('click', () => {
      cerchi.forEach(c => c.classList.remove('selezionato'));
      cerchi[i].classList.add('selezionato');
      info.textContent = p.dettaglio;
    });
    svg.append(bersaglio);
  });

  contenitore.innerHTML = '';
  contenitore.append(svg);
  info.textContent = testoIniziale;
}

// Riquadro "ultima corsa"
function mostraUltimaCorsa(c) {
  elCorsaUltima.innerHTML = '';

  // Riga in alto: etichetta a sinistra, invito ai dettagli a destra
  const testa = document.createElement('div');
  testa.className = 'hero-testa';
  const etichetta = document.createElement('span');
  etichetta.className = 'etichetta';
  etichetta.textContent = 'Ultima corsa · ' + formattaData(c.inizio) + ' · ' + formattaOra(c.inizio);
  const link = document.createElement('span');
  link.className = 'hero-link';
  link.textContent = 'Dettagli ›';
  testa.append(etichetta, link);

  // Numero principale: i km
  const valore = document.createElement('div');
  valore.className = 'hero-valore';
  scriviValore(valore, formattaKm(c.distanzaM) + ' km');

  // Strumenti: passo, battiti, tempo
  const strumenti = creaStrumenti([
    ['Passo', formattaPasso(passoSec(c))],
    ['FC media', valoreOnd(c.fcMedia, ' bpm')],
    ['Tempo', formattaDurata(tempoCorsaSec(c) * 1000)]
  ]);

  elCorsaUltima.append(testa, valore, strumenti);
  const striscia = strisciaZone(c);
  if (striscia) elCorsaUltima.append(striscia);
  elCorsaUltima.onclick = () => apriDettaglioCorsa(c);
}

// Barra unica con il tempo nelle zone di battito (stessi colori del dettaglio), percentuali sotto
const COLORI_ZONE = ['#3b82f6', '#22c55e', '#eab308', '#f97316', '#ef4444', '#dc2626', '#b91c1c'];
function strisciaZone(c) {
  const zone = Array.isArray(c.zoneFcSec) ? c.zoneFcSec : [];
  const totale = zone.reduce((t, s) => t + (s || 0), 0);
  if (!totale) return null;
  const prevalente = zone.indexOf(Math.max(...zone));
  const box = document.createElement('div');
  box.className = 'zone-striscia';
  const barra = document.createElement('div');
  barra.className = 'zone-barra';
  const legenda = document.createElement('div');
  legenda.className = 'zone-legenda';
  zone.forEach((secondi, i) => {
    if (!secondi) return;
    const pezzo = document.createElement('div');
    pezzo.style.flex = String(secondi);
    pezzo.style.background = COLORI_ZONE[i] || COLORI_ZONE[COLORI_ZONE.length - 1];
    barra.append(pezzo);
    const quota = Math.round(secondi / totale * 100);
    if (quota < 1) return;
    const voce = document.createElement('span');
    voce.textContent = 'Z' + (i + 1) + ' ' + quota + '%';
    if (i === prevalente) voce.className = 'prevalente';
    legenda.append(voce);
  });
  box.append(barra, legenda);
  return box;
}

// I 6 numeri del riepilogo
function mostraRiepilogoCorsa(corse) {
  const settimana = inizioSettimana();
  const mese = inizioMese();
  const diSettimana = corse.filter(c => new Date(c.inizio) >= settimana);
  const diMese = corse.filter(c => new Date(c.inizio) >= mese);

  const somma = (elenco, campo) => elenco.reduce((t, c) => t + (c[campo] || 0), 0);

  scriviValore(document.getElementById('stat-corsa-sett-km'), formattaKm(somma(diSettimana, 'distanzaM'), 1) + ' km');
  document.getElementById('stat-corsa-sett-num').textContent = diSettimana.length;
  scriviValore(document.getElementById('stat-corsa-mese-km'), formattaKm(somma(diMese, 'distanzaM'), 1) + ' km');
  scriviValore(document.getElementById('stat-corsa-mese-disl'), Math.round(somma(diMese, 'dislivelloM')) + ' m');

  // Passo medio del mese: tempo totale / km totali (solo corse con passo plausibile)
  const valide = diMese.filter(passoValido);
  const km = somma(valide, 'distanzaM') / 1000;
  const tempo = valide.reduce((t, c) => t + tempoCorsaSec(c), 0);
  scriviValore(document.getElementById('stat-corsa-mese-passo'), km > 0 ? formattaPasso(tempo / km) : 'n/d');

  // FC media del mese, pesata sulla durata di ogni corsa
  const conFc = diMese.filter(c => c.fcMedia);
  const pesoTot = conFc.reduce((t, c) => t + tempoCorsaSec(c), 0);
  const fc = pesoTot > 0
    ? conFc.reduce((t, c) => t + c.fcMedia * tempoCorsaSec(c), 0) / pesoTot
    : null;
  scriviValore(document.getElementById('stat-corsa-mese-fc'), valoreOnd(fc, ' bpm'));
}

// Grafico dei km nelle ultime settimane (da lunedì a domenica)
function mostraGraficoKm(corse) {
  const lunedi = inizioSettimana();
  const punti = [];
  for (let i = SETTIMANE_GRAFICO - 1; i >= 0; i--) {
    const da = new Date(lunedi);
    da.setDate(da.getDate() - 7 * i);
    const a = new Date(da);
    a.setDate(a.getDate() + 7);
    const nella = corse.filter(c => new Date(c.inizio) >= da && new Date(c.inizio) < a);
    const metri = nella.reduce((t, c) => t + c.distanzaM, 0);
    punti.push({
      etichetta: da.getDate() + '/' + (da.getMonth() + 1),
      valore: metri / 1000,
      dettaglio: 'Settimana dal ' + da.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }) +
        ': ' + formattaKm(metri, 1) + ' km in ' + nella.length + (nella.length === 1 ? ' corsa' : ' corse')
    });
  }
  disegnaColonne(
    document.getElementById('grafico-km'),
    document.getElementById('info-km'),
    punti,
    v => (Math.round(v * 10) / 10).toString().replace('.', ','),
    'Tocca una colonna per i dettagli'
  );
}

// Grafico del passo medio delle ultime corse (in ordine di data)
function mostraGraficoPasso(corse) {
  const contenitore = document.getElementById('grafico-passo');
  const info = document.getElementById('info-passo');
  const scelte = corse.filter(passoValido).slice(0, CORSE_GRAFICO).reverse();

  if (scelte.length === 0) {
    contenitore.innerHTML = '';
    info.textContent = 'Nessuna corsa con passo valido.';
    return;
  }

  const punti = scelte.map(c => ({
    etichetta: new Date(c.inizio).toLocaleDateString('it-IT', { day: 'numeric', month: 'numeric' }),
    valore: passoSec(c),
    dettaglio: formattaData(c.inizio) + ': ' + formattaPasso(passoSec(c)) + ' · ' +
      formattaKm(c.distanzaM, 1) + ' km · FC ' + valoreOnd(c.fcMedia, ' bpm')
  }));
  disegnaLinea(contenitore, info, punti, v => formattaPasso(v).replace(' /km', ''), true, 'Tocca un punto per i dettagli');
}

// Storico: una riga per corsa
function mostraStoricoCorse(corse) {
  elCorsaStorico.innerHTML = '';
  corse.forEach(c => {
    const sotto = formattaData(c.inizio) + ' · ' + formattaKm(c.distanzaM) + ' km · ' + formattaPasso(passoSec(c));
    const { riga } = creaRiga(c.nome || 'Corsa', sotto);
    const destra = document.createElement('div');
    destra.className = 'riga-valore';
    destra.textContent = c.fcMedia ? Math.round(c.fcMedia) + ' bpm' : formattaDurata(c.durataSec * 1000);
    riga.append(destra);
    riga.addEventListener('click', () => apriDettaglioCorsa(c));
    elCorsaStorico.append(riga);
  });
}

// ---------- Dettaglio di una corsa ----------

const veloCorsa = document.getElementById('velo-corsa');

function apriDettaglioCorsa(c) {
  document.getElementById('corsa-dett-titolo').textContent = c.nome || 'Corsa';
  document.getElementById('corsa-dett-data').textContent =
    new Date(c.inizio).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }) +
    ' alle ' + formattaOra(c.inizio);

  const movimento = tempoCorsaSec(c);
  const voci = [
    ['Distanza', formattaKm(c.distanzaM) + ' km'],
    ['Durata', formattaDurata(movimento * 1000)],
    ['Passo medio', formattaPasso(passoSec(c))],
    ['Velocità media', ((c.distanzaM / 1000) / (movimento / 3600)).toFixed(1).replace('.', ',') + ' km/h'],
    ['FC media', valoreOnd(c.fcMedia, ' bpm')],
    ['FC massima', valoreOnd(c.fcMax, ' bpm')],
    ['Dislivello', valoreOnd(c.dislivelloM, ' m')],
    ['Calorie', valoreOnd(c.calorie, ' kcal')],
    ['Carico allenamento', valoreOnd(c.carico, '')],
    ['Tempo totale', formattaDurata(c.durataSec * 1000)]
  ];

  const elValori = document.getElementById('corsa-dett-valori');
  elValori.innerHTML = '';
  voci.forEach(([nome, testo]) => {
    const box = document.createElement('div');
    box.className = 'dettaglio';
    const e = document.createElement('span');
    e.className = 'dettaglio-etichetta';
    e.textContent = nome;
    const v = document.createElement('span');
    v.className = 'dettaglio-valore';
    scriviValore(v, testo);
    box.append(e, v);
    elValori.append(box);
  });

  // Zone di frequenza cardiaca (Z1 = più bassa)
  const elZone = document.getElementById('corsa-dett-zone');
  const titoloZone = document.getElementById('corsa-dett-zone-titolo');
  elZone.innerHTML = '';
  const zone = Array.isArray(c.zoneFcSec) ? c.zoneFcSec : [];
  const totaleZone = zone.reduce((t, s) => t + s, 0);
  titoloZone.hidden = totaleZone === 0;

  if (totaleZone > 0) {
    const limiti = Array.isArray(c.zoneFcLimiti) ? c.zoneFcLimiti : [];
    zone.forEach((secondi, i) => {
      const quota = secondi / totaleZone;
      const riga = document.createElement('div');
      riga.className = 'zona';

      const nome = document.createElement('span');
      const da = i === 0 ? null : limiti[i - 1];
      const fino = limiti[i];
      nome.textContent = 'Z' + (i + 1) + (fino ? (da ? ' ' + da + '-' + fino : ' <' + fino) : '');

      const traccia = document.createElement('div');
      traccia.className = 'zona-traccia';
      const riempimento = document.createElement('div');
      riempimento.className = 'zona-riempimento';
      riempimento.style.width = (quota * 100).toFixed(1) + '%';
      traccia.append(riempimento);

      const valore = document.createElement('span');
      valore.className = 'zona-valore';
      valore.textContent = Math.round(secondi / 60) + ' min';

      riga.append(nome, traccia, valore);
      elZone.append(riga);
    });
  }

  veloCorsa.hidden = false;
}

function chiudiDettaglioCorsa() {
  veloCorsa.hidden = true;
}

document.getElementById('btn-corsa-chiudi').addEventListener('click', chiudiDettaglioCorsa);
veloCorsa.addEventListener('click', evento => {
  if (evento.target === veloCorsa) chiudiDettaglioCorsa();
});

// Aggiorna tutta la scheda Corsa
function mostraCorsa() {
  const corse = leggiCorse();
  elCorsaVuoto.hidden = corse.length > 0;
  elCorsaContenuto.hidden = corse.length === 0;

  const ultima = localStorage.getItem(CHIAVE_ULTIMA_SYNC);
  elCorsaFonte.textContent = 'Dati del Suunto tramite Intervals.icu' +
    (ultima ? ' · aggiornati ' + formattaData(ultima) + ' alle ' + formattaOra(ultima) : '');

  if (corse.length === 0) return;
  mostraUltimaCorsa(corse[0]);
  mostraRiepilogoCorsa(corse);
  mostraGraficoKm(corse);
  mostraGraficoPasso(corse);
  mostraStoricoCorse(corse);
}

document.getElementById('btn-sync-corsa').addEventListener('click', async () => {
  elCorsaFonte.textContent = 'Sincronizzazione in corso...';
  const errore = await sincronizzaConEsito();
  if (errore) elCorsaFonte.textContent = errore;
});

mostraCorsa();


// ===================================================
// Sonno: dati notturni del Suunto scaricati da Intervals.icu
// ===================================================

const ETICHETTE_QUALITA = { 1: 'eccellente', 2: 'buona', 3: 'discreta', 4: 'scarsa' };
const NOTTI_GRAFICO_SONNO = 14;
const OBIETTIVO_SONNO_ORE = 8;
const NOTTI_GRAFICI_RECUPERO = 30;

const elSonnoVuoto = document.getElementById('sonno-vuoto');
const elSonnoContenuto = document.getElementById('sonno-contenuto');
const elSonnoUltima = document.getElementById('sonno-ultima');
const elSonnoStorico = document.getElementById('sonno-storico');
const elSonnoFonte = document.getElementById('sonno-fonte');

// "2026-11-10" -> data locale (a mezzogiorno, per evitare problemi di fuso orario)
function giornoLocale(testo) {
  const [a, m, g] = testo.split('-').map(Number);
  return new Date(a, m - 1, g, 12);
}

// Tutte le voci giornaliere scaricate, dalla più recente
function leggiNotti() {
  const dati = leggiJSON(CHIAVE_DATI_SALUTE, { notti: {}, attivita: {} });
  return Object.values(dati.notti).sort((a, b) => b.data.localeCompare(a.data));
}

// Media di un campo sulle voci che lo hanno (null se nessuna)
function mediaCampo(voci, campo) {
  const valide = voci.filter(v => typeof v[campo] === 'number');
  return valide.length ? valide.reduce((t, v) => t + v[campo], 0) / valide.length : null;
}

// Riquadro "ultima notte"
function mostraUltimaNotte(n) {
  elSonnoUltima.innerHTML = '';

  const etichetta = document.createElement('span');
  etichetta.className = 'etichetta';
  etichetta.textContent = 'Ultima notte · risveglio ' + formattaData(giornoLocale(n.data));

  // Numero principale: la durata, scritta come "6 h 33 min" con le unità più piccole
  const minuti = Math.round(n.sonnoSec / 60);
  const valore = document.createElement('div');
  valore.className = 'hero-valore';
  scriviValore(valore, Math.floor(minuti / 60) + ' h ' + (minuti % 60) + ' min');

  // Durata a sinistra, quadrante del punteggio a destra
  const riga = document.createElement('div');
  riga.className = 'hero-riga';
  riga.append(valore);
  if (n.punteggioSonno) riga.append(quadrantePunteggio(n.punteggioSonno, ETICHETTE_QUALITA[n.qualitaSonno]));

  // Strumenti: i valori di recupero
  const strumenti = creaStrumenti([
    ['HRV', valoreOnd(n.hrv, ' ms')],
    ['FC riposo', valoreOnd(n.fcRiposo, ' bpm')],
    ['FC sonno', valoreOnd(n.fcMediaSonno, ' bpm')],
    ['SpO2', valoreOnd(n.spo2, '%')]
  ]);

  strumenti.classList.add('quattro'); // quattro valori su una riga
  elSonnoUltima.append(etichetta, riga, strumenti);
}

// Arco da 0 a 100, come uno strumento analogico, con il numero e la qualita al centro
function quadrantePunteggio(punteggio, qualita) {
  const cx = 60, cy = 64, r = 48;
  const p = Math.max(0, Math.min(100, punteggio)) / 100;
  const punto = f => [cx - r * Math.cos(Math.PI * f), cy - r * Math.sin(Math.PI * f)];
  const [x0, y0] = punto(0), [x1, y1] = punto(1), [xp, yp] = punto(p);
  const svg = elementoSvg('svg', { viewBox: '0 0 120 76', class: 'quadrante', role: 'img', 'aria-label': 'Punteggio ' + Math.round(punteggio) });
  svg.append(elementoSvg('path', { class: 'quadrante-traccia', d: 'M' + x0 + ',' + y0 + ' A' + r + ',' + r + ' 0 0 1 ' + x1 + ',' + y1 }));
  if (p > 0) svg.append(elementoSvg('path', { class: 'quadrante-valore', d: 'M' + x0 + ',' + y0 + ' A' + r + ',' + r + ' 0 0 1 ' + xp.toFixed(1) + ',' + yp.toFixed(1) }));
  [0.25, 0.5, 0.75].forEach(f => {
    const [a, b] = [cx - (r + 8) * Math.cos(Math.PI * f), cy - (r + 8) * Math.sin(Math.PI * f)];
    const [c, d] = [cx - (r + 13) * Math.cos(Math.PI * f), cy - (r + 13) * Math.sin(Math.PI * f)];
    svg.append(elementoSvg('line', { class: 'quadrante-tacca', x1: a, y1: b, x2: c, y2: d }));
  });
  const numero = elementoSvg('text', { class: 'quadrante-numero', x: cx, y: cy - 6, 'text-anchor': 'middle' });
  numero.textContent = Math.round(punteggio);
  svg.append(numero);
  if (qualita) {
    const testo = elementoSvg('text', { class: 'quadrante-testo', x: cx, y: cy + 9, 'text-anchor': 'middle' });
    testo.textContent = qualita;
    svg.append(testo);
  }
  return svg;
}

// Le 4 medie degli ultimi 7 giorni
function mostraMedieSonno(notti) {
  const limite = new Date();
  limite.setHours(0, 0, 0, 0);
  limite.setDate(limite.getDate() - 6);
  const recenti = notti.filter(n => giornoLocale(n.data) >= limite);

  const sonno = mediaCampo(recenti, 'sonnoSec');
  const punteggio = mediaCampo(recenti, 'punteggioSonno');
  scriviValore(document.getElementById('stat-sonno-media'), sonno ? formattaDurata(sonno * 1000) : 'n/d');
  document.getElementById('stat-sonno-punteggio').textContent = valoreOnd(punteggio, '');
  scriviValore(document.getElementById('stat-sonno-fc'), valoreOnd(mediaCampo(recenti, 'fcRiposo'), ' bpm'));
  scriviValore(document.getElementById('stat-sonno-hrv'), valoreOnd(mediaCampo(recenti, 'hrv'), ' ms'));

  const conSonno = recenti.filter(n => n.sonnoSec).length;
  document.getElementById('sonno-notti-7').textContent = 'Notti con dati di sonno: ' + conSonno + ' su 7.';
}

// Colonne con le ore di sonno delle ultime notti (anche quelle senza dati, a zero)
function mostraGraficoSonno(notti) {
  const perGiorno = {};
  notti.forEach(n => { perGiorno[n.data] = n; });

  const punti = [];
  for (let i = NOTTI_GRAFICO_SONNO - 1; i >= 0; i--) {
    const giorno = new Date();
    giorno.setDate(giorno.getDate() - i);
    const n = perGiorno[dataPerNomeFile(giorno)];
    const secondi = n && n.sonnoSec ? n.sonnoSec : 0;
    punti.push({
      etichetta: String(giorno.getDate()),
      valore: secondi / 3600,
      dettaglio: 'Risveglio ' + formattaData(giorno) + ': ' +
        (secondi ? formattaDurata(secondi * 1000) + (n.punteggioSonno ? ' · punteggio ' + Math.round(n.punteggioSonno) : '') : 'nessun dato')
    });
  }
  disegnaColonne(
    document.getElementById('grafico-sonno'),
    document.getElementById('info-sonno'),
    punti,
    v => (Math.round(v * 10) / 10).toString().replace('.', ',') + ' h',
    'Tocca una colonna per i dettagli',
    OBIETTIVO_SONNO_ORE
  );
  const conDati = punti.filter(p => p.valore > 0).length;
  const sopra = punti.filter(p => p.valore >= OBIETTIVO_SONNO_ORE).length;
  document.getElementById('sonno-obiettivo').textContent = conDati
    ? 'Sopra le ' + OBIETTIVO_SONNO_ORE + ' h: ' + sopra + (sopra === 1 ? ' notte' : ' notti') + ' su ' + conDati
    : '';
}

// Linea di un valore notturno (HRV o FC a riposo) nelle ultime notti che lo hanno
function mostraGraficoRecupero(notti, campo, idGrafico, idInfo, unita) {
  const contenitore = document.getElementById(idGrafico);
  const info = document.getElementById(idInfo);
  const scelte = notti.filter(n => typeof n[campo] === 'number').slice(0, NOTTI_GRAFICI_RECUPERO).reverse();

  if (scelte.length === 0) {
    contenitore.innerHTML = '';
    info.textContent = 'Ancora nessun dato.';
    return;
  }

  const punti = scelte.map(n => ({
    etichetta: giornoLocale(n.data).toLocaleDateString('it-IT', { day: 'numeric', month: 'numeric' }),
    valore: n[campo],
    dettaglio: 'Risveglio ' + formattaData(giornoLocale(n.data)) + ': ' + Math.round(n[campo]) + unita
  }));
  disegnaLinea(contenitore, info, punti, v => String(Math.round(v)), false, 'Tocca un punto per i dettagli');
}

// Storico: una riga per notte con dati di sonno
function mostraStoricoNotti(notti) {
  elSonnoStorico.innerHTML = '';
  notti.filter(n => n.sonnoSec).forEach(n => {
    const parti = [];
    if (n.punteggioSonno) parti.push('punteggio ' + Math.round(n.punteggioSonno));
    if (n.fcRiposo) parti.push('FC ' + Math.round(n.fcRiposo));
    if (n.hrv) parti.push('HRV ' + Math.round(n.hrv));
    const { riga } = creaRiga(formattaData(giornoLocale(n.data)), parti.join(' · ') || 'solo durata');
    const destra = document.createElement('div');
    destra.className = 'riga-valore';
    destra.textContent = formattaDurata(n.sonnoSec * 1000);
    riga.append(destra);
    elSonnoStorico.append(riga);
  });
}

// Aggiorna tutta la scheda Sonno
function mostraSonno() {
  const notti = leggiNotti();
  const conSonno = notti.filter(n => n.sonnoSec);

  elSonnoVuoto.hidden = conSonno.length > 0;
  elSonnoContenuto.hidden = conSonno.length === 0;

  const ultima = localStorage.getItem(CHIAVE_ULTIMA_SYNC);
  elSonnoFonte.textContent = 'Dati del Suunto tramite Intervals.icu' +
    (ultima ? ' · aggiornati ' + formattaData(ultima) + ' alle ' + formattaOra(ultima) : '');

  if (conSonno.length === 0) return;
  mostraUltimaNotte(conSonno[0]);
  mostraMedieSonno(notti);
  mostraGraficoSonno(notti);
  mostraGraficoRecupero(notti, 'hrv', 'grafico-hrv', 'info-hrv', ' ms');
  mostraGraficoRecupero(notti, 'fcRiposo', 'grafico-fc-riposo', 'info-fc-riposo', ' bpm');
  mostraStoricoNotti(notti);
}

document.getElementById('btn-sync-sonno').addEventListener('click', async () => {
  elSonnoFonte.textContent = 'Sincronizzazione in corso...';
  const errore = await sincronizzaConEsito();
  if (errore) elSonnoFonte.textContent = errore;
});

mostraSonno();


// ===================================================
// Agenda: appuntamenti e cose da fare
// ===================================================

const CHIAVE_AGENDA = 'agenda';
const GIORNI_FATTI = 90; // nell'archivio si tengono gli ultimi tre mesi

// Una voce: { id, titolo, data: 'AAAA-MM-GG' o null, ora: 'HH:MM' o null,
//             nota, fatto, fattoIl, fonte: 'mano' | 'voce', daRivedere }
// Con l'ora e un appuntamento, senza ora e una cosa da fare.

// Il giorno (locale, 'AAAA-MM-GG') in cui un impegno è stato fatto. A mano si salva già così;
// la voce, prima di dicembre 2026, salvava l'ora in UTC: si converte, altrimenti "Invalid Date".
function giornoDelFatto(v) {
  if (!v.fattoIl) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v.fattoIl)) return v.fattoIl;
  const d = new Date(v.fattoIl);
  return isNaN(d) ? null : giornoISO(d);
}

function leggiAgenda() {
  return leggiJSON(CHIAVE_AGENDA, []).filter(v => v && v.id && typeof v.titolo === 'string');
}

// Data locale come 'AAAA-MM-GG': niente fusi orari, niente sorprese
function giornoISO(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function dataDaISO(iso) {
  const [a, m, g] = iso.split('-').map(Number);
  return new Date(a, m - 1, g);
}

function giorniDiDifferenza(iso) {
  const oggi = new Date(); oggi.setHours(0, 0, 0, 0);
  return Math.round((dataDaISO(iso) - oggi) / 86400000);
}

function etichettaGiorno(iso) {
  const d = giorniDiDifferenza(iso);
  if (d === 0) return 'oggi · ' + dataDaISO(iso).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric' });
  if (d === 1) return 'domani · ' + dataDaISO(iso).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric' });
  return dataDaISO(iso).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' });
}

function quantoFa(iso) {
  const d = -giorniDiDifferenza(iso);
  if (d === 1) return 'ieri';
  return d + ' giorni fa';
}

// Ordine dentro un giorno: prima gli orari in sequenza, poi le cose senza ora.
// Se le voci senza ora stessero sopra, un appuntamento potrebbe sfuggire.
function ordinaNelGiorno(a, b) {
  if (!!a.ora !== !!b.ora) return a.ora ? -1 : 1;
  if (a.ora && b.ora && a.ora !== b.ora) return a.ora < b.ora ? -1 : 1;
  return a.titolo.localeCompare(b.titolo);
}

function raggruppaAgenda(voci) {
  const oggi = giornoISO(new Date());
  const scadute = [], senzaData = [];
  const giorni = new Map();

  voci.forEach(v => {
    if (!v.data) { senzaData.push(v); return; }
    if (v.data < oggi) { scadute.push(v); return; }
    if (!giorni.has(v.data)) giorni.set(v.data, []);
    giorni.get(v.data).push(v);
  });

  scadute.sort((a, b) => a.data.localeCompare(b.data) || ordinaNelGiorno(a, b));
  senzaData.sort((a, b) => a.titolo.localeCompare(b.titolo));
  const ordinati = [...giorni.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  ordinati.forEach(([, lista]) => lista.sort(ordinaNelGiorno));
  return { scadute, giorni: ordinati, senzaData };
}


// ---------- Disegno delle righe ----------

function creaVoceAgenda(v, opzioni) {
  const riga = document.createElement('li');
  riga.className = 'voce' + (opzioni.scaduta ? ' scaduta' : '') + (v.fatto ? ' fatta' : '');

  if (v.ora && !v.fatto) {
    const ora = document.createElement('span');
    ora.className = 'voce-ora mono';
    ora.textContent = v.ora;
    riga.append(ora);
  } else {
    const cerchio = document.createElement('button');
    cerchio.type = 'button';
    cerchio.className = 'voce-cerchio' + (v.fatto ? ' fatto' : '');
    cerchio.setAttribute('aria-label', v.fatto ? 'Da rifare' : 'Segna come fatto');
    cerchio.addEventListener('click', e => { e.stopPropagation(); segnaFatto(v.id, !v.fatto); });
    riga.append(cerchio);
  }

  const centro = document.createElement('div');
  centro.className = 'voce-centro';
  const titolo = document.createElement('div');
  titolo.className = 'voce-titolo';
  titolo.textContent = v.titolo;
  if (v.daRivedere) {
    const segno = document.createElement('span');
    segno.className = 'da-rivedere';
    segno.textContent = 'DA RIVEDERE';
    titolo.append(segno);
  }
  if (v.avvisato && !v.fatto) {
    const campana = document.createElementNS(SVG_NS, 'svg');
    campana.setAttribute('class', 'segno-avviso');
    const uso = document.createElementNS(SVG_NS, 'use');
    uso.setAttribute('href', '#i-campana');
    campana.append(uso);
    titolo.append(campana);
  }
  centro.append(titolo);

  const dettagli = [];
  if (opzioni.scaduta) dettagli.push(etichettaGiorno(v.data) + ' · ' + quantoFa(v.data));
  if (opzioni.conGiorno && v.data) dettagli.push(etichettaGiorno(v.data));
  if (v.ora && (opzioni.scaduta || v.fatto)) dettagli.push(v.ora);
  if (v.nota) dettagli.push(v.nota);
  if (dettagli.length) {
    const sotto = document.createElement('div');
    sotto.className = 'voce-sotto';
    sotto.textContent = dettagli.join(' · ');
    centro.append(sotto);
  }
  riga.append(centro);

  // Sullo scaduto una freccia porta la voce a oggi, senza aprire niente
  if (opzioni.scaduta) {
    const aOggi = document.createElement('button');
    aOggi.type = 'button';
    aOggi.className = 'voce-azione';
    aOggi.setAttribute('aria-label', 'Sposta a oggi');
    aOggi.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" ' +
      'stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15"/><path d="M13 6l6 6-6 6"/></svg>';
    aOggi.addEventListener('click', e => { e.stopPropagation(); spostaAOggi(v.id); });
    riga.append(aOggi);
  }

  riga.addEventListener('click', () => apriImpegno(v));
  return riga;
}

function creaGruppo(contenitore, titolo, voci, opzioni) {
  const intestazione = document.createElement('div');
  intestazione.className = 'gruppo-giorno' + (opzioni.scaduta ? ' scaduto' : '');
  const nome = document.createElement('span');
  nome.textContent = titolo;
  const quante = document.createElement('span');
  quante.textContent = voci.length;
  intestazione.append(nome, quante);

  const lista = document.createElement('ul');
  lista.className = 'lista' + (opzioni.scaduta ? ' lista-scaduta' : '');
  voci.forEach(v => lista.append(creaVoceAgenda(v, opzioni)));

  contenitore.append(intestazione, lista);
}


// ---------- Le due sottoschede ----------

const elAgenda = document.getElementById('agenda-elenco');
const elAgendaVuoto = document.getElementById('agenda-vuoto');
const sottoschedeAgenda = document.querySelectorAll('.sottoscheda-agenda');
let vistaAgenda = 'dafare';

function mostraAgenda() {
  const voci = leggiAgenda();
  elAgenda.innerHTML = '';

  if (vistaAgenda === 'fatti') {
    const limite = giornoISO(new Date(Date.now() - GIORNI_FATTI * 86400000));
    const fatti = voci
      .filter(v => v.fatto && (giornoDelFatto(v) || '') >= limite)
      .sort((a, b) => (giornoDelFatto(b) || '').localeCompare(giornoDelFatto(a) || ''));
    elAgendaVuoto.textContent = 'Niente di fatto negli ultimi tre mesi.';
    elAgendaVuoto.hidden = fatti.length > 0;

    const perGiorno = new Map();
    fatti.forEach(v => {
      const g = giornoDelFatto(v) || 'senza';
      if (!perGiorno.has(g)) perGiorno.set(g, []);
      perGiorno.get(g).push(v);
    });
    perGiorno.forEach((lista, g) => {
      creaGruppo(elAgenda, g === 'senza' ? 'senza data' : etichettaGiorno(g), lista, { conGiorno: false });
    });
    return;
  }

  const { scadute, giorni, senzaData } = raggruppaAgenda(voci.filter(v => !v.fatto));
  const quante = scadute.length + senzaData.length + giorni.reduce((t, [, l]) => t + l.length, 0);
  elAgendaVuoto.textContent = 'Niente in programma. Tocca + per aggiungere un impegno.';
  elAgendaVuoto.hidden = quante > 0;

  if (scadute.length) creaGruppo(elAgenda, 'scaduto', scadute, { scaduta: true });
  giorni.forEach(([iso, lista]) => creaGruppo(elAgenda, etichettaGiorno(iso), lista, {}));
  if (senzaData.length) creaGruppo(elAgenda, 'senza data', senzaData, {});
}

function mostraSottoschedaAgenda(nome) {
  vistaAgenda = nome;
  sottoschedeAgenda.forEach(b => b.classList.toggle('attiva', b.dataset.agenda === nome));
  mostraAgenda();
}

sottoschedeAgenda.forEach(b => {
  b.addEventListener('click', () => mostraSottoschedaAgenda(b.dataset.agenda));
});

function aggiornaAgenda() {
  mostraAgenda();
  mostraGiornata();
}

function segnaFatto(id, fatto) {
  const voci = leggiAgenda().map(v => v.id !== id ? v : {
    ...v,
    fatto,
    fattoIl: fatto ? giornoISO(new Date()) : null
  });
  scriviJSON(CHIAVE_AGENDA, voci);
  aggiornaAgenda();
}

function spostaAOggi(id) {
  const voci = leggiAgenda().map(v => v.id !== id ? v : { ...v, data: giornoISO(new Date()) });
  scriviJSON(CHIAVE_AGENDA, voci);
  aggiornaAgenda();
}


// ---------- Pannello: nuovo impegno o modifica ----------

const veloImpegno = document.getElementById('velo-impegno');
const campoTitolo = document.getElementById('impegno-titolo');
const campoData = document.getElementById('impegno-data');
const campoOraImpegno = document.getElementById('impegno-ora');
const campoNotaImpegno = document.getElementById('impegno-nota');
const esitoImpegno = document.getElementById('impegno-esito');
const btnEliminaImpegno = document.getElementById('btn-impegno-elimina');
let impegnoInModifica = null;

function apriImpegno(voce) {
  impegnoInModifica = voce || null;
  document.getElementById('impegno-titolo-pannello').textContent = voce ? 'Modifica impegno' : 'Nuovo impegno';
  campoTitolo.value = voce ? voce.titolo : '';
  campoData.value = voce ? (voce.data || '') : giornoISO(new Date());
  campoOraImpegno.value = voce ? (voce.ora || '') : '';
  campoNotaImpegno.value = voce ? (voce.nota || '') : '';
  esitoImpegno.textContent = '';
  btnEliminaImpegno.hidden = !voce;
  veloImpegno.hidden = false;
  if (!voce) campoTitolo.focus();
}

function chiudiImpegno() {
  veloImpegno.hidden = true;
  impegnoInModifica = null;
}

document.getElementById('btn-nuovo-impegno').addEventListener('click', () => apriImpegno(null));
document.getElementById('btn-impegno-chiudi').addEventListener('click', chiudiImpegno);
veloImpegno.addEventListener('click', e => { if (e.target === veloImpegno) chiudiImpegno(); });

// Scorciatoie per il giorno
document.querySelectorAll('[data-giorno]').forEach(b => {
  b.addEventListener('click', () => {
    const scelta = b.dataset.giorno;
    if (scelta === 'niente') { campoData.value = ''; return; }
    const d = new Date();
    if (scelta === 'domani') d.setDate(d.getDate() + 1);
    if (scelta === 'settimana') d.setDate(d.getDate() + 7);
    campoData.value = giornoISO(d);
  });
});

// Salva quello che c'e nel pannello e restituisce la voce salvata, oppure null se manca qualcosa
function salvaImpegnoDalPannello() {
  const titolo = campoTitolo.value.trim();
  if (!titolo) {
    esitoImpegno.textContent = 'Scrivi che cosa devi fare.';
    return null;
  }
  if (campoOraImpegno.value && !campoData.value) {
    esitoImpegno.textContent = 'Con un orario serve anche il giorno.';
    return null;
  }

  const comuni = {
    titolo,
    data: campoData.value || null,
    ora: campoOraImpegno.value || null,
    nota: campoNotaImpegno.value.trim(),
    daRivedere: false // controllato a mano
  };

  const voci = leggiAgenda();
  let salvata;
  if (impegnoInModifica) {
    salvata = { ...impegnoInModifica, ...comuni };
    scriviJSON(CHIAVE_AGENDA, voci.map(v => v.id !== salvata.id ? v : salvata));
  } else {
    salvata = {
      id: Date.now().toString(),
      ...comuni,
      fatto: false,
      fattoIl: null,
      fonte: 'mano',
      avvisato: false
    };
    scriviJSON(CHIAVE_AGENDA, voci.concat(salvata));
    impegnoInModifica = salvata; // un secondo tocco aggiorna, non duplica
  }
  return salvata;
}

document.getElementById('form-impegno').addEventListener('submit', e => {
  e.preventDefault();
  if (!salvaImpegnoDalPannello()) return;
  chiudiImpegno();
  aggiornaAgenda();
});

// Routine non puo mandare notifiche: l'avviso lo crea l'app Calendario,
// tramite un Comando Rapido che riceve "titolo|GG/MM/AAAA HH:MM".
// L'azione Promemoria di iOS e stata scartata: rifiuta la data di avviso.
function mandaASistema() {
  // I controlli vengono prima del salvataggio, altrimenti un tentativo
  // fallito lascerebbe comunque una voce nell'agenda
  if (!campoData.value) {
    esitoImpegno.textContent = 'Serve almeno il giorno per creare un avviso.';
    return;
  }
  if (!campoOraImpegno.value) {
    esitoImpegno.textContent = "Per creare l'avviso serve anche un orario.";
    return;
  }

  const voce = salvaImpegnoDalPannello();
  if (!voce) return;

  const ora = voce.ora;
  // Si manda "titolo|GG/MM/AAAA HH:MM": due sole parti, cosi nel Comando Rapido
  // bastano il primo e l'ultimo elemento, senza indici da scrivere a mano.
  // La data va in formato italiano perche la legge l'iPhone, non il codice.
  const [anno, mese, giorno] = voce.data.split('-');
  const quando = giorno + '/' + mese + '/' + anno + ' ' + ora;

  scriviJSON(CHIAVE_AGENDA, leggiAgenda().map(v => v.id !== voce.id ? v : { ...v, avvisato: true }));
  chiudiImpegno();
  aggiornaAgenda();
  apriComando(COMANDO_CALENDARIO, voce.titolo + '|' + quando);
}

document.getElementById('btn-impegno-calendario')
  .addEventListener('click', () => mandaASistema());

btnEliminaImpegno.addEventListener('click', () => {
  if (!impegnoInModifica) return;
  if (!confirm('Eliminare "' + impegnoInModifica.titolo + '"?')) return;
  scriviJSON(CHIAVE_AGENDA, leggiAgenda().filter(v => v.id !== impegnoInModifica.id));
  chiudiImpegno();
  aggiornaAgenda();
});


// ===================================================
// Scheda Oggi: la giornata e la sveglia in breve
// ===================================================

// Testo confrontabile: stesso impegno scritto con maiuscole o spazi diversi
function normalizzaTitolo(t) {
  return String(t || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

// Impegni di oggi da Google Calendar (arrivano col riepilogo mattutino).
// Quelli gia presenti nell'agenda di Routine (stesso titolo e stessa ora) non si ripetono:
// succede per ogni impegno salvato con "Salva e avvisami".
function impegniCalendarioDiOggi(vociRoutine) {
  const r = riepilogoDiOggi();
  if (!r || !Array.isArray(r.impegni)) return [];
  const gia = new Set(vociRoutine.map(v => normalizzaTitolo(v.titolo) + '|' + (v.ora || '')));
  // Un promemoria a voce senza ora va nel calendario alle 09:00: è lo stesso, non un secondo impegno
  vociRoutine.filter(v => v.avvisato && !v.ora).forEach(v => gia.add(normalizzaTitolo(v.titolo) + '|09:00'));
  return r.impegni
    .filter(e => e && typeof e.titolo === 'string' && e.titolo.trim())
    .map(e => ({ titolo: e.titolo.trim(), ora: /^\d{2}:\d{2}$/.test(e.ora || '') ? e.ora : null, daCalendario: true }))
    .filter(e => !gia.has(normalizzaTitolo(e.titolo) + '|' + (e.ora || '')));
}

function mostraGiornata() {
  const voci = leggiAgenda().filter(v => !v.fatto);
  const oggi = giornoISO(new Date());
  const diRoutine = voci.filter(v => v.data === oggi);
  const diOggi = diRoutine.concat(impegniCalendarioDiOggi(diRoutine)).sort(ordinaNelGiorno);
  const scadute = voci.filter(v => v.data && v.data < oggi);

  const riassunto = document.getElementById('giornata-riassunto');
  const elenco = document.getElementById('giornata-elenco');
  elenco.innerHTML = '';

  if (diOggi.length === 0 && scadute.length === 0) {
    riassunto.textContent = 'Niente in programma per oggi.';
    return;
  }

  const parti = [];
  const appuntamenti = diOggi.filter(v => v.ora || v.daCalendario).length;
  const daFare = diOggi.length - appuntamenti;
  if (appuntamenti) parti.push(appuntamenti + (appuntamenti === 1 ? ' appuntamento' : ' appuntamenti'));
  if (daFare) parti.push(daFare + (daFare === 1 ? ' cosa da fare' : ' cose da fare'));
  if (scadute.length) parti.push(scadute.length + (scadute.length === 1 ? ' scaduta' : ' scadute'));
  riassunto.textContent = parti.join(', ') + '.';

  // Lo scaduto sta in una riga sola: in Oggi serve il colpo d'occhio
  if (scadute.length) {
    const riga = document.createElement('div');
    riga.className = 'giornata-riga scaduta';
    const segno = document.createElement('span');
    segno.className = 'giornata-ora mono';
    segno.textContent = '!';
    const centro = document.createElement('div');
    centro.className = 'voce-centro';
    const titolo = document.createElement('div');
    titolo.className = 'voce-titolo';
    titolo.textContent = scadute.length === 1 ? '1 cosa scaduta' : scadute.length + ' cose scadute';
    const sotto = document.createElement('div');
    sotto.className = 'voce-sotto';
    sotto.textContent = scadute.slice(0, 3).map(v => v.titolo).join(', ') + (scadute.length > 3 ? '...' : '');
    centro.append(titolo, sotto);
    riga.append(segno, centro);
    riga.addEventListener('click', () => mostraVista('agenda'));
    elenco.append(riga);
  }

  diOggi.forEach(v => {
    const riga = document.createElement('div');
    riga.className = 'giornata-riga' + (v.daCalendario ? ' calendario' : '');

    if (v.daCalendario && !v.ora) {
      const spazio = document.createElement('span');
      spazio.className = 'giornata-ora mono';
      spazio.textContent = 'tutto';
      riga.append(spazio);
    } else if (v.ora) {
      const ora = document.createElement('span');
      ora.className = 'giornata-ora mono';
      ora.textContent = v.ora;
      riga.append(ora);
    } else {
      const spazio = document.createElement('span');
      spazio.className = 'giornata-ora';
      const cerchio = document.createElement('button');
      cerchio.type = 'button';
      cerchio.className = 'voce-cerchio';
      cerchio.setAttribute('aria-label', 'Segna come fatto');
      cerchio.addEventListener('click', e => { e.stopPropagation(); segnaFatto(v.id, true); });
      spazio.append(cerchio);
      riga.append(spazio);
    }

    const centro = document.createElement('div');
    centro.className = 'voce-centro';
    const titolo = document.createElement('div');
    titolo.className = 'voce-titolo';
    titolo.textContent = v.titolo;
    centro.append(titolo);
    if (v.nota || v.daCalendario) {
      const sotto = document.createElement('div');
      sotto.className = 'voce-sotto';
      sotto.textContent = v.daCalendario ? 'Google Calendar' : v.nota;
      centro.append(sotto);
    }
    riga.append(centro);
    if (!v.daCalendario) riga.addEventListener('click', () => apriImpegno(v));
    elenco.append(riga);
  });
}

// Sveglie preferite in forma compatta: un tocco le imposta
function mostraSveglieRapide() {
  const preferite = leggiJSON(CHIAVE_PREFERITE, []);
  const elenco = document.getElementById('sveglia-rapide');
  elenco.innerHTML = '';
  document.getElementById('sveglia-rapide-vuoto').hidden = preferite.length > 0;

  preferite.slice(0, 3).forEach(p => {
    const riga = document.createElement('li');
    riga.className = 'rapida';
    const ora = document.createElement('span');
    ora.className = 'rapida-ora mono';
    ora.textContent = p.ora;
    const centro = document.createElement('div');
    centro.className = 'voce-centro';
    const nome = document.createElement('div');
    nome.className = 'voce-titolo';
    nome.textContent = p.nome;
    const sotto = document.createElement('div');
    sotto.className = 'voce-sotto';
    sotto.textContent = ETICHETTE_RIPETI[p.ripeti];
    centro.append(nome, sotto);
    const imposta = document.createElement('span');
    imposta.className = 'rapida-imposta';
    imposta.textContent = 'Imposta';
    riga.append(ora, centro, imposta);
    riga.addEventListener('click', () => impostaSveglia(p));
    elenco.append(riga);
  });
}

// Pannello della sveglia completa
const veloSveglia = document.getElementById('velo-sveglia');
document.getElementById('btn-apri-sveglia').addEventListener('click', () => { veloSveglia.hidden = false; });
document.getElementById('btn-chiudi-sveglia').addEventListener('click', () => { veloSveglia.hidden = true; });
veloSveglia.addEventListener('click', e => { if (e.target === veloSveglia) veloSveglia.hidden = true; });

// ---------- Riepilogo mattutino ----------
// Ogni mattina alle 6:40 un'attivita pianificata di Claude scrive out/oggi.json
// nel repository privato (lo stesso della casella di arrivo): frase del giorno,
// email da aprire (solo mittente e oggetto), impegni di Google Calendar, notizie.

// (le costanti del riepilogo stanno in cima al file: la giornata le usa gia all'avvio)

// Il riepilogo vale solo per il giorno per cui e stato scritto
function riepilogoDiOggi() {
  const r = leggiJSON(CHIAVE_RIEPILOGO, null);
  return r && r.perGiorno === giornoISO(new Date()) ? r : null;
}

async function leggiRiepilogo() {
  if (!configurazioneGitHub()) return;
  if (Date.now() - ultimaLetturaRiepilogo < PAUSA_RIEPILOGO_MS && riepilogoDiOggi()) return;
  try {
    const dati = await chiamaGitHub('/contents/' + FILE_RIEPILOGO, { cache: 'no-store' });
    ultimaLetturaRiepilogo = Date.now();
    if (!dati || !dati.content) return;
    const r = JSON.parse(daBase64(dati.content));
    if (!r || typeof r !== 'object') return;
    scriviJSON(CHIAVE_RIEPILOGO, r);
    mostraRiepilogoOggi();
    mostraGiornata();
  } catch (errore) {
    // Senza rete o senza file resta quello che c'era: il resto di Oggi funziona lo stesso
    registra('errore', 'riepilogo', 'Riepilogo non letto: ' + (errore.message || 'errore sconosciuto'));
  }
}

// Una riga cliccabile che apre un link fuori dall'app (Gmail, articolo)
function creaRigaLink(titoloTesto, sottoTesto, link, urgente) {
  const riga = document.createElement(link ? 'a' : 'div');
  riga.className = 'link-riga';
  if (link) {
    riga.href = link;
    riga.target = '_blank';
    riga.rel = 'noopener';
  }
  const segno = document.createElement('span');
  segno.className = 'link-segno' + (urgente ? ' urgente' : '');
  const centro = document.createElement('div');
  centro.className = 'voce-centro';
  const titolo = document.createElement('div');
  titolo.className = 'voce-titolo';
  titolo.textContent = titoloTesto;
  centro.append(titolo);
  if (sottoTesto) {
    const sotto = document.createElement('div');
    sotto.className = 'voce-sotto';
    sotto.textContent = sottoTesto;
    centro.append(sotto);
  }
  riga.append(segno, centro);
  if (link) {
    const freccia = document.createElement('span');
    freccia.className = 'link-freccia';
    freccia.textContent = '↗';
    riga.append(freccia);
  }
  return riga;
}

function testoValido(t) {
  return typeof t === 'string' && t.trim() !== '';
}

function mostraRiepilogoOggi() {
  const r = riepilogoDiOggi();

  // Frase della giornata
  const card = document.getElementById('riepilogo-card');
  card.hidden = !(r && testoValido(r.frase));
  if (!card.hidden) {
    document.getElementById('riepilogo-frase').textContent = r.frase;
    document.getElementById('riepilogo-ora').textContent = r.generato ? formattaOra(r.generato) : '';
  }

  // Email da aprire: urgenti in cima
  const email = r && Array.isArray(r.email) ? r.email.filter(e => e && testoValido(e.oggetto)) : [];
  email.sort((a, b) => (b.urgente ? 1 : 0) - (a.urgente ? 1 : 0));
  const cardEmail = document.getElementById('email-card');
  cardEmail.hidden = email.length === 0;
  const elencoEmail = document.getElementById('email-elenco');
  elencoEmail.innerHTML = '';
  email.forEach(e => {
    const link = /^https:\/\/mail\.google\.com\//.test(e.link || '') ? e.link : null;
    elencoEmail.append(creaRigaLink(e.oggetto, e.da || '', link, !!e.urgente));
  });
  document.getElementById('email-numero').textContent = email.length || '';

  mostraNotizie();
  mostraCitazione();
}

function mostraNotizie() {
  const r = riepilogoDiOggi();
  const notizie = r && r.notizie && typeof r.notizie === 'object' ? r.notizie : {};
  const perScheda = nome => (Array.isArray(notizie[nome]) ? notizie[nome] : []).filter(n => n && testoValido(n.titolo));
  const schede = ['italia', 'settore', 'locali'];
  const card = document.getElementById('notizie-card');
  card.hidden = schede.every(nome => perScheda(nome).length === 0);
  if (card.hidden) return;

  // Se la scheda scelta e vuota, passa alla prima che ha qualcosa
  if (perScheda(schedaNotizie).length === 0) schedaNotizie = schede.find(nome => perScheda(nome).length > 0);
  document.querySelectorAll('.sottoscheda-notizie').forEach(b => {
    b.classList.toggle('attiva', b.dataset.notizie === schedaNotizie);
    b.disabled = perScheda(b.dataset.notizie).length === 0; // scheda senza notizie fresche
  });

  const elenco = document.getElementById('notizie-elenco');
  elenco.innerHTML = '';
  perScheda(schedaNotizie).forEach(n => {
    const link = /^https?:\/\//.test(n.link || '') ? n.link : null;
    const sotto = [n.fonte, n.riassunto].filter(testoValido).join(' · ');
    elenco.append(creaRigaLink(n.titolo, sotto, link, false));
  });
}

document.querySelectorAll('.sottoscheda-notizie').forEach(b => {
  b.addEventListener('click', () => { schedaNotizie = b.dataset.notizie; mostraNotizie(); });
});


// ---------- Frase del giorno ----------
// Di solito la sceglie Claude nel riepilogo; se il riepilogo non c'e,
// Routine ne prende una da questo elenco, diversa ogni giorno.
const CITAZIONI = [
  ['Non è perché le cose sono difficili che non osiamo; è perché non osiamo che sono difficili.', 'Seneca'],
  ['Nessun vento è favorevole per chi non sa dove andare.', 'Seneca'],
  ['Mentre si rimanda, la vita passa.', 'Seneca'],
  ['Non è che abbiamo poco tempo: è che ne perdiamo molto.', 'Seneca'],
  ['Non perdere altro tempo a discutere di come debba essere un uomo buono. Sii uno.', 'Marco Aurelio'],
  ['Ciò che ostacola l’azione fa avanzare l’azione. Ciò che sta sulla via diventa la via.', 'Marco Aurelio'],
  ['Non sono le cose a turbare gli uomini, ma i giudizi che essi danno delle cose.', 'Epitteto'],
  ['Nessuno è libero se non è padrone di sé stesso.', 'Epitteto'],
  ['Chi poco pensa, molto erra.', 'Leonardo da Vinci'],
  ['Come il ferro s’arrugginisce senza esercizio, così l’ingegno senza esercizio si guasta.', 'Leonardo da Vinci'],
  ['Il modo più efficace per farlo è farlo.', 'Amelia Earhart'],
  ['Il primo principio è che non devi ingannare te stesso, e tu sei la persona più facile da ingannare.', 'Richard Feynman'],
  ['La vita è come andare in bicicletta: per restare in equilibrio devi continuare a muoverti.', 'Albert Einstein'],
  ['Non ho talenti speciali. Sono solo appassionatamente curioso.', 'Albert Einstein'],
  ['Con la forza d’animo vinciamo.', 'Ernest Shackleton'],
  ['Cogli l’attimo, confidando il meno possibile nel domani.', 'Orazio'],
  ['Possono, perché credono di potere.', 'Virgilio'],
  ['Un viaggio di mille miglia comincia con un passo.', 'Lao Tzu'],
  ['Fatti non foste a viver come bruti, ma per seguir virtute e canoscenza.', 'Dante Alighieri'],
  ['Nella vita non c’è nulla da temere, solo da capire.', 'Marie Curie'],
  ['Se ho visto più lontano, è perché stavo sulle spalle di giganti.', 'Isaac Newton'],
  ['È un piccolo passo per un uomo, ma un balzo gigantesco per l’umanità.', 'Neil Armstrong'],
  ['Finché c’è vita, c’è speranza.', 'Cicerone'],
  ['Il corpo faccia quello che vuole. Io non sono il corpo: io sono la mente.', 'Rita Levi-Montalcini'],
  ['Ancora imparo.', 'Michelangelo Buonarroti']
];

function mostraCitazione() {
  const r = riepilogoDiOggi();
  let testo, autore;
  if (r && r.motivazione && testoValido(r.motivazione.testo)) {
    testo = r.motivazione.testo;
    autore = r.motivazione.autore || '';
  } else {
    const oggi = new Date();
    const giornoAnno = Math.floor((oggi - new Date(oggi.getFullYear(), 0, 0)) / 86400000);
    [testo, autore] = CITAZIONI[giornoAnno % CITAZIONI.length];
  }
  document.getElementById('citazione-testo').textContent = '«' + testo.replace(/^[«"]+|[»"]+$/g, '') + '»';
  document.getElementById('citazione-autore').textContent = autore;
}


// ---------- Meteo dal vivo (Open-Meteo, nessuna chiave) ----------
const CHIAVE_METEO = 'meteoOggi';
const METEO_LUOGO = { nome: 'Mogliano Veneto', lat: 45.561, lon: 12.236 };
const PAUSA_METEO_MS = 20 * 60 * 1000;
const DIREZIONI_VENTO = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];

let meteoInCorso = false;

async function aggiornaMeteo(forza) {
  const salvato = leggiJSON(CHIAVE_METEO, null);
  if (meteoInCorso) return;
  if (!forza && salvato && Date.now() - salvato.quando < PAUSA_METEO_MS) return;
  meteoInCorso = true;
  try {
    const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + METEO_LUOGO.lat + '&longitude=' + METEO_LUOGO.lon +
      '&current=temperature_2m,wind_speed_10m,wind_direction_10m,pressure_msl' +
      '&hourly=pressure_msl&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max' +
      '&timezone=Europe%2FRome&forecast_days=1&past_days=1';
    const risposta = await fetch(url);
    if (!risposta.ok) throw new Error();
    const d = await risposta.json();

    // Tendenza della pressione: confronto con 3 ore prima
    let tendenza = null;
    const ore = d.hourly && d.hourly.time;
    if (ore && d.current) {
      const adesso = d.current.time.slice(0, 13);
      const i = ore.findIndex(t => t.slice(0, 13) === adesso);
      if (i >= 3) tendenza = d.hourly.pressure_msl[i] - d.hourly.pressure_msl[i - 3];
    }
    const ultimo = (d.daily.time || []).length - 1;
    scriviJSON(CHIAVE_METEO, {
      quando: Date.now(),
      giorno: giornoISO(new Date()),
      temp: d.current.temperature_2m,
      vento: d.current.wind_speed_10m,
      direzione: d.current.wind_direction_10m,
      pressione: d.current.pressure_msl,
      tendenza,
      min: d.daily.temperature_2m_min[ultimo],
      max: d.daily.temperature_2m_max[ultimo],
      pioggia: d.daily.precipitation_probability_max[ultimo]
    });
    mostraMeteo();
  } catch {
    // Senza rete resta l'ultimo dato salvato, con la sua ora
    registra('errore', 'meteo', 'Meteo non aggiornato: controlla la connessione.');
  } finally {
    meteoInCorso = false;
  }
}

function mostraMeteo() {
  const m = leggiJSON(CHIAVE_METEO, null);
  const card = document.getElementById('meteo-card');
  card.hidden = !m;
  if (!m) return;

  const tondo = v => (typeof v === 'number' ? Math.round(v) : null);
  const direzione = typeof m.direzione === 'number' ? DIREZIONI_VENTO[Math.round(m.direzione / 45) % 8] : '';
  let tendenza = 'stabile';
  if (typeof m.tendenza === 'number') {
    if (m.tendenza >= 1) tendenza = 'in salita';
    else if (m.tendenza <= -1) tendenza = 'in calo';
  }
  const odierno = m.giorno === giornoISO(new Date());

  const contenitore = document.getElementById('meteo-strumenti');
  contenitore.innerHTML = '';
  const griglia = creaStrumenti([
    ['Temp', tondo(m.temp) !== null ? tondo(m.temp) + '°' : 'n/d', odierno && tondo(m.min) !== null ? tondo(m.min) + ' / ' + tondo(m.max) + '°' : ''],
    ['Pioggia', odierno && tondo(m.pioggia) !== null ? tondo(m.pioggia) + '%' : 'n/d', 'oggi'],
    ['Vento', tondo(m.vento) !== null ? tondo(m.vento) + ' km/h' : 'n/d', direzione],
    ['Press.', tondo(m.pressione) !== null ? String(tondo(m.pressione)) : 'n/d', 'hPa ' + tendenza]
  ]);
  griglia.classList.add('quattro');
  contenitore.append(griglia);

  const minuti = Math.round((Date.now() - m.quando) / 60000);
  document.getElementById('meteo-ora').textContent = minuti < 2 ? 'adesso' : formattaOra(new Date(m.quando).toISOString());
}

// I pulsanti "vai a una scheda" dentro i riquadri di Oggi
document.querySelectorAll('[data-vai]').forEach(b => {
  b.addEventListener('click', e => { e.stopPropagation(); mostraVista(b.dataset.vai); });
});

mostraSottoschedaAgenda('dafare');
mostraGiornata();
mostraSveglieRapide();
mostraRiepilogoOggi();
mostraMeteo();


// ===================================================
// Spese
// ===================================================

const CHIAVE_SPESE = 'spese';
const MESI_NEL_GRAFICO = 12;
const CATEGORIE_IN_EVIDENZA = 6; // le altre si aprono con un tocco

// L'ordine conta: le prime quattro sono la "vita sociale", che ha un totale suo.
// Elenco in un punto solo: da qui si potra renderlo modificabile dalle Impostazioni.
const CATEGORIE_SPESA = [
  { id: 'bar',         breve: 'Bar',    nome: 'Bar e caffe',       icona: 'i-caffe',      sociale: true },
  { id: 'drink',       breve: 'Drink',  nome: 'Aperitivi e drink', icona: 'i-bicchiere',  sociale: true },
  { id: 'pasti',       breve: 'Pasti',  nome: 'Pasti fuori',       icona: 'i-piatto',     sociale: true },
  { id: 'feste',       breve: 'Feste',  nome: 'Feste e serate',    icona: 'i-coriandoli', sociale: true },
  { id: 'trasporti',   breve: 'Trasp.', nome: 'Trasporti',         icona: 'i-auto' },
  { id: 'pesca',       breve: 'Pesca',  nome: 'Pesca',             icona: 'i-pesce' },
  { id: 'sport',       breve: 'Sport',  nome: 'Sport e salute',    icona: 'i-manubrio' },
  { id: 'shopping',    breve: 'Shop',   nome: 'Shopping',          icona: 'i-borsa' },
  { id: 'abbonamenti', breve: 'Abbon.', nome: 'Abbonamenti',       icona: 'i-ricorrente' },
  { id: 'altro',       breve: 'Altro',  nome: 'Altro',             icona: 'i-punti' }
];
const CATEGORIA = {};
CATEGORIE_SPESA.forEach(c => { CATEGORIA[c.id] = c; });

// Gli importi sono salvati in centesimi: numeri interi, nessun errore di arrotondamento
function euroTesto(centesimi) {
  return (centesimi / 100).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Scrive un importo con il simbolo dell'euro piu piccolo
function scriviEuro(el, centesimi) {
  el.textContent = euroTesto(centesimi);
  const u = document.createElement('span');
  u.className = 'unita';
  u.textContent = '€';
  el.append(u);
}

function leggiSpese() {
  return leggiJSON(CHIAVE_SPESE, []).filter(s => s && s.id && typeof s.importoCent === 'number' && s.quando);
}

function primoDelMese(d) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

function nomeMese(d) {
  return d.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
}

function stessoMese(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
}

function speseDelMese(spese, mese) {
  return spese.filter(s => stessoMese(new Date(s.quando), mese));
}

function sommaCent(spese) {
  return spese.reduce((t, s) => t + s.importoCent, 0);
}


// ---------- Inserimento ----------

const elImporto = document.getElementById('spesa-importo');
const elQuando = document.getElementById('spesa-quando');
const campoNotaSpesa = document.getElementById('campo-spesa-nota');
const elNotaSpesa = document.getElementById('spesa-nota');
const elConferma = document.getElementById('spesa-conferma');
const elConfermaTesto = document.getElementById('spesa-conferma-testo');

let cifre = '';          // centesimi digitati, come testo
let ultimaSalvata = null; // per il pulsante Annulla
let timerConferma = null;

function mostraImporto() {
  const centesimi = cifre === '' ? 0 : parseInt(cifre, 10);
  scriviEuro(elImporto, centesimi);
  elImporto.classList.toggle('vuoto-valore', cifre === '');
  elQuando.textContent = 'oggi, ' + new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
}

function premiTasto(valore) {
  if (valore === 'canc') {
    cifre = cifre.slice(0, -1);
  } else {
    const prossime = (cifre + valore).replace(/^0+/, '');
    if (prossime.length > 7) return; // massimo 99.999,99
    cifre = prossime;
  }
  mostraImporto();
}

// Tastierino: 1-9, poi 00, 0 e cancella
const elTastierino = document.getElementById('tastierino');
['1','2','3','4','5','6','7','8','9','00','0','canc'].forEach(v => {
  const t = document.createElement('button');
  t.type = 'button';
  t.className = 'tasto' + (v === '00' || v === 'canc' ? ' piccolo' : '');
  if (v === 'canc') {
    t.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" ' +
      'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-4px">' +
      '<path d="M9 5h11a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9L2 12z"/><path d="M13 9.5l5 5M18 9.5l-5 5"/></svg>';
    t.setAttribute('aria-label', 'Cancella una cifra');
  } else {
    t.textContent = v;
  }
  t.addEventListener('click', () => premiTasto(v));
  elTastierino.append(t);
});

// Griglia delle categorie: la stessa serve anche nel pannello di modifica
function creaGrigliaCategorie(contenitore, alTocco) {
  contenitore.innerHTML = '';
  CATEGORIE_SPESA.forEach(c => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'categoria' + (c.sociale ? ' sociale' : '');
    b.dataset.categoria = c.id;
    b.innerHTML = '<svg><use href="#' + c.icona + '"/></svg>';
    const nome = document.createElement('span');
    nome.textContent = c.breve;
    b.append(nome);
    b.addEventListener('click', () => alTocco(c.id, contenitore));
    contenitore.append(b);
  });
}

document.getElementById('btn-spesa-nota').addEventListener('click', () => {
  campoNotaSpesa.hidden = !campoNotaSpesa.hidden;
  if (!campoNotaSpesa.hidden) elNotaSpesa.focus();
});

function salvaSpesa(categoriaId) {
  if (cifre === '') {
    mostraConferma("Scrivi prima l'importo.", false);
    return;
  }
  const spesa = {
    id: Date.now().toString(),
    importoCent: parseInt(cifre, 10),
    categoria: categoriaId,
    nota: elNotaSpesa.value.trim(),
    quando: new Date().toISOString(),
    fonte: 'mano',      // 'voce' quando arrivera dal comando vocale
    daRivedere: false   // vero se la categoria l'ha indovinata Claude
  };
  scriviJSON(CHIAVE_SPESE, leggiSpese().concat(spesa));
  ultimaSalvata = spesa.id;

  cifre = '';
  elNotaSpesa.value = '';
  campoNotaSpesa.hidden = true;
  mostraImporto();
  meseVisto = primoDelMese(new Date()); // il mese della spesa appena inserita
  mostraSpese();
  mostraConferma('Salvata: ' + euroTesto(spesa.importoCent) + ' € · ' + CATEGORIA[categoriaId].nome, true);
}

function mostraConferma(testo, conAnnulla) {
  clearTimeout(timerConferma);
  elConfermaTesto.textContent = testo;
  document.getElementById('btn-spesa-annulla').hidden = !conAnnulla;
  elConferma.hidden = false;
  timerConferma = setTimeout(() => { elConferma.hidden = true; ultimaSalvata = null; }, 6000);
}

document.getElementById('btn-spesa-annulla').addEventListener('click', () => {
  if (!ultimaSalvata) return;
  scriviJSON(CHIAVE_SPESE, leggiSpese().filter(s => s.id !== ultimaSalvata));
  ultimaSalvata = null;
  elConferma.hidden = true;
  mostraSpese();
});

creaGrigliaCategorie(document.getElementById('categorie-spesa'), salvaSpesa);
mostraImporto();


// ---------- Mese corrente ----------

let meseVisto = primoDelMese(new Date());
let tutteLeCategorie = false;

function mostraRiepilogoMese(spese) {
  const delMese = speseDelMese(spese, meseVisto);
  const totale = sommaCent(delMese);
  const oggi = new Date();
  const corrente = stessoMese(meseVisto, oggi);

  document.getElementById('spese-mese-nome').textContent = nomeMese(meseVisto);
  document.getElementById('btn-mese-succ').disabled = corrente;
  scriviEuro(document.getElementById('spese-totale'), totale);

  // Confronto con il mese prima: allo stesso giorno, altrimenti a meta mese
  // il confronto con un mese intero direbbe sempre che stai risparmiando
  const precedente = new Date(meseVisto.getFullYear(), meseVisto.getMonth() - 1, 1);
  const giornoLimite = corrente ? oggi.getDate() : 32;
  const delPrec = speseDelMese(spese, precedente).filter(s => new Date(s.quando).getDate() <= giornoLimite);
  const elConfronto = document.getElementById('spese-confronto');
  elConfronto.classList.remove('su', 'giu');
  if (delPrec.length === 0) {
    elConfronto.textContent = 'Nessuna spesa registrata a ' + precedente.toLocaleDateString('it-IT', { month: 'long' }) + '.';
  } else {
    const differenza = totale - sommaCent(delPrec);
    const quando = corrente ? ' allo stesso giorno' : '';
    if (differenza === 0) {
      elConfronto.textContent = 'Come ' + precedente.toLocaleDateString('it-IT', { month: 'long' }) + quando + '.';
    } else {
      elConfronto.classList.add(differenza > 0 ? 'su' : 'giu');
      elConfronto.textContent = (differenza > 0 ? '▲ ' : '▼ ') + euroTesto(Math.abs(differenza)) +
        ' € rispetto a ' + precedente.toLocaleDateString('it-IT', { month: 'long' }) + quando;
    }
  }

  // Media al giorno: sui giorni trascorsi se il mese e quello in corso
  const giorni = corrente ? oggi.getDate() : new Date(meseVisto.getFullYear(), meseVisto.getMonth() + 1, 0).getDate();
  scriviEuro(document.getElementById('spese-media'), Math.round(totale / giorni));
  scriviEuro(document.getElementById('spese-sociale'),
    sommaCent(delMese.filter(s => CATEGORIA[s.categoria] && CATEGORIA[s.categoria].sociale)));

  mostraCategorieMese(delMese, totale);
  mostraElencoSpese(delMese);
}

function mostraCategorieMese(delMese, totale) {
  const box = document.getElementById('spese-categorie');
  box.innerHTML = '';
  if (delMese.length === 0) {
    box.classList.add('vuoto');
    box.textContent = 'Nessuna spesa in questo mese.';
    return;
  }
  box.classList.remove('vuoto');

  const perCategoria = CATEGORIE_SPESA
    .map(c => ({ cat: c, totale: sommaCent(delMese.filter(s => s.categoria === c.id)) }))
    .filter(v => v.totale > 0)
    .sort((a, b) => b.totale - a.totale);

  const massimo = perCategoria[0].totale;
  const visibili = tutteLeCategorie ? perCategoria : perCategoria.slice(0, CATEGORIE_IN_EVIDENZA);

  visibili.forEach(v => {
    const riga = document.createElement('div');
    riga.className = 'barra-cat' + (v.cat.sociale ? ' sociale' : '');

    const nome = document.createElement('span');
    nome.className = 'barra-cat-nome';
    nome.textContent = v.cat.nome;

    const traccia = document.createElement('div');
    traccia.className = 'barra-cat-traccia';
    const riempimento = document.createElement('div');
    riempimento.className = 'barra-cat-riempimento';
    riempimento.style.width = Math.round((v.totale / massimo) * 100) + '%';
    traccia.append(riempimento);

    const valore = document.createElement('span');
    valore.className = 'barra-cat-valore';
    valore.textContent = euroTesto(v.totale);

    riga.append(nome, traccia, valore);
    box.append(riga);
  });

  const nascoste = perCategoria.length - visibili.length;
  if (nascoste > 0 || tutteLeCategorie) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'altre-cat';
    b.textContent = tutteLeCategorie
      ? 'Mostra solo le principali'
      : (nascoste === 1 ? 'un\'altra categoria' : 'altre ' + nascoste + ' categorie');
    b.addEventListener('click', () => { tutteLeCategorie = !tutteLeCategorie; mostraSpese(); });
    box.append(b);
  }
}

function mostraElencoSpese(delMese) {
  const elenco = document.getElementById('spese-elenco');
  elenco.innerHTML = '';
  document.getElementById('spese-elenco-vuoto').hidden = delMese.length > 0;

  // Prima quelle da controllare, poi le piu recenti
  const ordinate = delMese.slice().sort((a, b) => {
    if (!!b.daRivedere !== !!a.daRivedere) return b.daRivedere ? 1 : -1;
    return new Date(b.quando) - new Date(a.quando);
  });

  ordinate.forEach(s => {
    const cat = CATEGORIA[s.categoria];
    const quando = new Date(s.quando);
    const oggi = new Date();
    const giorno = quando.toDateString() === oggi.toDateString()
      ? 'oggi'
      : quando.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' });
    const ora = quando.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });

    const { riga, sinistra } = creaRiga(cat ? cat.nome : 'Altro', giorno + ' · ' + ora + (s.nota ? ' · ' + s.nota : ''));
    if (s.daRivedere) {
      const segno = document.createElement('span');
      segno.className = 'da-rivedere';
      segno.textContent = 'DA RIVEDERE';
      sinistra.querySelector('.riga-titolo').append(segno);
    }
    const destra = document.createElement('span');
    destra.className = 'riga-valore';
    destra.textContent = euroTesto(s.importoCent) + ' €';
    riga.append(destra);
    riga.addEventListener('click', () => apriModificaSpesa(s));
    elenco.append(riga);
  });
}

document.getElementById('btn-mese-prec').addEventListener('click', () => {
  meseVisto = new Date(meseVisto.getFullYear(), meseVisto.getMonth() - 1, 1);
  mostraSpese();
});
document.getElementById('btn-mese-succ').addEventListener('click', () => {
  if (stessoMese(meseVisto, new Date())) return;
  meseVisto = new Date(meseVisto.getFullYear(), meseVisto.getMonth() + 1, 1);
  mostraSpese();
});


// ---------- Resoconto di tutti i mesi ----------

function mesiConSpese(spese) {
  const mappa = new Map();
  spese.forEach(s => {
    const d = primoDelMese(new Date(s.quando));
    const chiave = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    if (!mappa.has(chiave)) mappa.set(chiave, { mese: d, totale: 0, numero: 0 });
    const voce = mappa.get(chiave);
    voce.totale += s.importoCent;
    voce.numero += 1;
  });
  return [...mappa.values()].sort((a, b) => b.mese - a.mese);
}

function mostraStoricoSpese(spese) {
  const mesi = mesiConSpese(spese);
  const totale = sommaCent(spese);

  scriviEuro(document.getElementById('spese-totale-tutto'), totale);
  scriviEuro(document.getElementById('spese-media-mese'), mesi.length ? Math.round(totale / mesi.length) : 0);
  document.getElementById('spese-mesi-num').textContent = mesi.length;

  const piuAlto = mesi.slice().sort((a, b) => b.totale - a.totale)[0];
  const elAlto = document.getElementById('spese-mese-alto');
  const elAltoNome = document.getElementById('spese-mese-alto-nome');
  if (piuAlto) {
    scriviEuro(elAlto, piuAlto.totale);
    elAltoNome.textContent = piuAlto.mese.toLocaleDateString('it-IT', { month: 'long' });
  } else {
    elAlto.textContent = 'n/d';
    elAltoNome.textContent = '';
  }

  // Grafico: ultimi 12 mesi, anche quelli senza spese, cosi i buchi si vedono
  const contenitore = document.getElementById('grafico-spese-mesi');
  const info = document.getElementById('info-spese-mesi');
  if (mesi.length === 0) {
    contenitore.innerHTML = '';
    info.textContent = '';
    document.getElementById('spese-mesi').innerHTML = '';
    document.getElementById('spese-mesi-vuoto').hidden = false;
    return;
  }
  document.getElementById('spese-mesi-vuoto').hidden = true;

  const oggi = primoDelMese(new Date());
  const punti = [];
  for (let i = MESI_NEL_GRAFICO - 1; i >= 0; i--) {
    const m = new Date(oggi.getFullYear(), oggi.getMonth() - i, 1);
    const voce = mesi.find(v => stessoMese(v.mese, m));
    punti.push({
      etichetta: m.toLocaleDateString('it-IT', { month: 'short' }).replace('.', ''),
      valore: voce ? voce.totale / 100 : 0,
      dettaglio: nomeMese(m) + ': ' + (voce ? euroTesto(voce.totale) + ' € in ' + voce.numero + ' spese' : 'niente')
    });
  }
  disegnaColonne(contenitore, info, punti, v => Math.round(v), 'Tocca una colonna per i dettagli');

  // Elenco dei mesi: un tocco apre quel mese
  const elenco = document.getElementById('spese-mesi');
  elenco.innerHTML = '';
  mesi.forEach(v => {
    const { riga } = creaRiga(nomeMese(v.mese), v.numero + (v.numero === 1 ? ' spesa' : ' spese'));
    const destra = document.createElement('span');
    destra.className = 'riga-valore';
    destra.textContent = euroTesto(v.totale) + ' €';
    riga.append(destra);
    riga.addEventListener('click', () => {
      meseVisto = v.mese;
      mostraSottoschedaSpese('mese');
      window.scrollTo(0, 0);
    });
    elenco.append(riga);
  });
}


// ---------- Mese / Tutti i mesi ----------

const sottoschedeSpese = document.querySelectorAll('.sottoscheda-spese');
let vistaSpese = 'mese';

function mostraSottoschedaSpese(nome) {
  vistaSpese = nome;
  sottoschedeSpese.forEach(b => b.classList.toggle('attiva', b.dataset.spese === nome));
  document.getElementById('spese-vista-mese').hidden = nome !== 'mese';
  document.getElementById('spese-vista-storico').hidden = nome !== 'storico';
  mostraSpese();
}

sottoschedeSpese.forEach(b => {
  b.addEventListener('click', () => mostraSottoschedaSpese(b.dataset.spese));
});

function mostraSpese() {
  const spese = leggiSpese();
  if (vistaSpese === 'mese') mostraRiepilogoMese(spese);
  else mostraStoricoSpese(spese);
}


// ---------- Modifica di una spesa ----------

const veloSpesa = document.getElementById('velo-spesa');
const modImporto = document.getElementById('mod-spesa-importo');
const modQuando = document.getElementById('mod-spesa-quando');
const modNota = document.getElementById('mod-spesa-nota');
const modEsito = document.getElementById('mod-spesa-esito');
const modCategorie = document.getElementById('mod-spesa-categorie');
let spesaInModifica = null;
let categoriaScelta = null;

creaGrigliaCategorie(modCategorie, id => {
  categoriaScelta = id;
  modCategorie.querySelectorAll('.categoria').forEach(b => {
    b.classList.toggle('scelta', b.dataset.categoria === id);
  });
});

function apriModificaSpesa(spesa) {
  spesaInModifica = spesa;
  categoriaScelta = spesa.categoria;
  modImporto.value = euroTesto(spesa.importoCent);
  modQuando.value = perCampoDataOra(spesa.quando);
  modNota.value = spesa.nota || '';
  modEsito.textContent = '';
  modCategorie.querySelectorAll('.categoria').forEach(b => {
    b.classList.toggle('scelta', b.dataset.categoria === spesa.categoria);
  });
  veloSpesa.hidden = false;
}

function chiudiModificaSpesa() {
  veloSpesa.hidden = true;
  spesaInModifica = null;
}

document.getElementById('btn-spesa-chiudi').addEventListener('click', chiudiModificaSpesa);
veloSpesa.addEventListener('click', e => { if (e.target === veloSpesa) chiudiModificaSpesa(); });

document.getElementById('form-spesa-mod').addEventListener('submit', e => {
  e.preventDefault();
  if (!spesaInModifica) return;

  const centesimi = Math.round(parseFloat(modImporto.value.replace(',', '.')) * 100);
  if (!isFinite(centesimi) || centesimi <= 0) {
    modEsito.textContent = 'Scrivi un importo valido.';
    return;
  }
  const quando = new Date(modQuando.value);
  if (isNaN(quando)) {
    modEsito.textContent = 'Scrivi una data valida.';
    return;
  }

  const spese = leggiSpese().map(s => s.id !== spesaInModifica.id ? s : {
    ...s,
    importoCent: centesimi,
    categoria: categoriaScelta,
    quando: quando.toISOString(),
    nota: modNota.value.trim(),
    daRivedere: false // controllata a mano: non serve piu il segnale
  });
  scriviJSON(CHIAVE_SPESE, spese);
  chiudiModificaSpesa();
  mostraSpese();
});

document.getElementById('btn-spesa-elimina').addEventListener('click', () => {
  if (!spesaInModifica) return;
  if (!confirm('Eliminare questa spesa?')) return;
  scriviJSON(CHIAVE_SPESE, leggiSpese().filter(s => s.id !== spesaInModifica.id));
  chiudiModificaSpesa();
  mostraSpese();
});

mostraSottoschedaSpese('mese');


// ===================================================
// Diario: note della giornata, dette a voce o scritte (riquadro in Oggi)
// ===================================================
// Le note vanno ad Aces con la copia automatica, nel diario del PC.

const CHIAVE_DIARIO = 'diario'; // [{ id, quando, testo, fonte: 'voce' | 'mano', modificatoIl }]
const MAX_TESTO_DIARIO = 5000;

const veloMioDiario = document.getElementById('velo-mio-diario');
const veloNotaDiario = document.getElementById('velo-nota-diario');
const formNotaDiario = document.getElementById('form-nota-diario');
const campoNotaDiario = document.getElementById('nota-diario-testo');
const esitoNotaDiario = document.getElementById('nota-diario-esito');
let notaInModifica = null;

function leggiDiario() {
  return leggiJSON(CHIAVE_DIARIO, []).filter(n => n && n.id && typeof n.testo === 'string' && n.quando);
}

function accorcia(testo, massimo) {
  return testo.length > massimo ? testo.slice(0, massimo - 1).trimEnd() + '…' : testo;
}

// Una riga del diario: inizio del testo e, sotto, ora e provenienza; il tocco apre la nota
function rigaDiario(nota) {
  const riga = document.createElement('button');
  riga.type = 'button';
  riga.className = 'diario-riga';
  const testo = document.createElement('div');
  testo.className = 'voce-titolo nota-diario-testo';
  testo.textContent = accorcia(nota.testo, 300);
  const sotto = document.createElement('div');
  sotto.className = 'voce-sotto';
  sotto.textContent = formattaOra(nota.quando) + ' · ' + (nota.fonte === 'voce' ? 'a voce' : 'scritta');
  riga.append(testo, sotto);
  riga.addEventListener('click', () => apriNotaDiario(nota));
  return riga;
}

function mostraDiarioOggi() {
  const oggi = giornoISO(new Date());
  const note = leggiDiario()
    .filter(n => giornoISO(new Date(n.quando)) === oggi)
    .sort((a, b) => a.quando.localeCompare(b.quando));
  const elenco = document.getElementById('mio-diario-oggi');
  elenco.innerHTML = '';
  note.forEach(n => elenco.append(rigaDiario(n)));
  document.getElementById('mio-diario-vuoto').hidden = note.length > 0;
}

// Tutto il diario, per giorno, dal più recente
function mostraTuttoIlDiario() {
  const note = leggiDiario().sort((a, b) => b.quando.localeCompare(a.quando));
  const elenco = document.getElementById('mio-diario-elenco');
  elenco.innerHTML = '';
  let giorno = null;
  note.forEach(n => {
    const suo = giornoISO(new Date(n.quando));
    if (suo !== giorno) {
      giorno = suo;
      const titolo = document.createElement('span');
      titolo.className = 'etichetta diario-giorno';
      titolo.textContent = etichettaGiorno(suo);
      elenco.append(titolo);
    }
    elenco.append(rigaDiario(n));
  });
  document.getElementById('mio-diario-elenco-vuoto').hidden = note.length > 0;
}

function apriNotaDiario(nota) {
  notaInModifica = nota || null;
  document.getElementById('nota-diario-titolo').textContent = nota ? 'Nota del diario' : 'Nuova nota';
  campoNotaDiario.value = nota ? nota.testo : '';
  esitoNotaDiario.textContent = '';
  document.getElementById('btn-nota-diario-elimina').hidden = !nota;
  veloMioDiario.hidden = true;
  veloNotaDiario.hidden = false;
  if (!nota) campoNotaDiario.focus();
}

function chiudiNotaDiario() {
  veloNotaDiario.hidden = true;
  notaInModifica = null;
}

function aggiornaDiario() {
  mostraDiarioOggi();
  if (!veloMioDiario.hidden) mostraTuttoIlDiario();
}

formNotaDiario.addEventListener('submit', evento => {
  evento.preventDefault();
  const testo = campoNotaDiario.value.trim().slice(0, MAX_TESTO_DIARIO);
  if (!testo) {
    esitoNotaDiario.textContent = 'Scrivi qualcosa prima di salvare.';
    return;
  }
  const note = leggiDiario();
  if (notaInModifica) {
    const id = notaInModifica.id;
    scriviJSON(CHIAVE_DIARIO, note.map(n => (n.id === id ? Object.assign({}, n, { testo }) : n)));
  } else {
    scriviJSON(CHIAVE_DIARIO, note.concat({ id: Date.now().toString(), quando: new Date().toISOString(), testo, fonte: 'mano' }));
  }
  chiudiNotaDiario();
  aggiornaDiario();
});

document.getElementById('btn-nota-diario-elimina').addEventListener('click', () => {
  if (!notaInModifica) return;
  if (!confirm('Eliminare questa nota del diario?')) return;
  const id = notaInModifica.id;
  scriviJSON(CHIAVE_DIARIO, leggiDiario().filter(n => n.id !== id));
  chiudiNotaDiario();
  aggiornaDiario();
});

document.getElementById('btn-nota-diario-chiudi').addEventListener('click', chiudiNotaDiario);
veloNotaDiario.addEventListener('click', evento => { if (evento.target === veloNotaDiario) chiudiNotaDiario(); });
document.getElementById('btn-mio-diario-scrivi').addEventListener('click', () => apriNotaDiario(null));
document.getElementById('btn-mio-diario-tutto').addEventListener('click', () => {
  mostraTuttoIlDiario();
  veloMioDiario.hidden = false;
});
document.getElementById('btn-mio-diario-chiudi').addEventListener('click', () => { veloMioDiario.hidden = true; });
veloMioDiario.addEventListener('click', evento => { if (evento.target === veloMioDiario) veloMioDiario.hidden = true; });

mostraDiarioOggi();


// ===================================================
// Backup: esporta e importa (scheda Impostazioni)
// ===================================================

const CHIAVE_ULTIMO_BACKUP = 'ultimoBackup';
const ID_APP = 'routine-giosambo';

const elUltimoBackup = document.getElementById('ultimo-backup');
const campoFileBackup = document.getElementById('file-backup');
const esitoBackup = document.getElementById('esito-backup');

function mostraUltimoBackup() {
  const ultimo = localStorage.getItem(CHIAVE_ULTIMO_BACKUP);
  elUltimoBackup.textContent = ultimo
    ? 'Ultimo backup: ' + formattaData(ultimo) + ' alle ' + formattaOra(ultimo)
    : 'Nessun backup ancora esportato.';
}

// Il backup si costruisce solo qui: lo usano l'esportazione a mano e la copia automatica.
// Forma e versione sono un accordo con l'adattatore di Aces: non cambiarle senza dirlo.
function creaBackup(adesso) {
  return {
    app: ID_APP,
    versione: 1,
    esportatoIl: adesso.toISOString(),
    dati: {
      allenamenti: leggiJSON(CHIAVE_ALLENAMENTI, []),
      svegliePreferite: leggiJSON(CHIAVE_PREFERITE, []),
      spese: leggiSpese(),
      agenda: leggiAgenda(),
      diarioPesca: leggiJSON('diarioPesca', []),
      diario: leggiDiario(),
      eliminati: leggiJSON(CHIAVE_ELIMINATI, [])
    }
  };
}

// Esporta: crea il file e apre il foglio di condivisione di iOS.
// Va chiamata direttamente da un tocco, altrimenti iOS non apre la condivisione.
async function esportaBackup() {
  const adesso = new Date();
  const backup = creaBackup(adesso);
  const nomeFile = 'routine-backup-' + dataPerNomeFile(adesso) + '.json';
  const file = new File([JSON.stringify(backup, null, 2)], nomeFile, { type: 'application/json' });

  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Backup Routine' });
    } else {
      // Alternativa per i browser senza condivisione di file (es. PC): scarica il file
      const link = document.createElement('a');
      link.href = URL.createObjectURL(file);
      link.download = nomeFile;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }
    localStorage.setItem(CHIAVE_ULTIMO_BACKUP, adesso.toISOString());
    esitoBackup.textContent = 'Backup esportato.';
    mostraUltimoBackup();
    mostraPromemoriaBackup();
    registra('info', 'backup', 'Backup esportato.');
  } catch (errore) {
    // AbortError = hai chiuso il foglio di condivisione senza scegliere nulla
    if (errore.name !== 'AbortError') {
      esitoBackup.textContent = 'Esportazione non riuscita.';
      registra('errore', 'backup', 'Esportazione non riuscita.');
    }
  }
}

document.getElementById('btn-esporta').addEventListener('click', esportaBackup);

// ---------- Copia automatica nel repository dei dati ----------
// Ogni volta che i dati cambiano, e all'apertura, Routine scrive il backup in
// routine-dati/export/routine-backup.json con la chiave della casella di arrivo.
// Aces lo scarica da lì. Si scrive solo se i dati sono diversi dall'ultima copia riuscita.
const FILE_COPIA = 'export/routine-backup.json';
const CARTELLA_COPIA = 'export';
const CHIAVE_COPIA = 'copiaAutomatica'; // { quando, impronta, totale, conteggi, sha, repoPrivato, pausa, pausaRecord, errore, erroreIl }
const SOGLIA_CALO_COPIA = 10;           // record in meno dall'ultima copia oltre i quali ci si ferma
const esitoCopia = document.getElementById('esito-copia');
let copiaInCorso = false;
let copiaDaRifare = false;

// Impronta dei dati (FNV-1a a 32 bit): serve solo a capire se sono cambiati
function improntaDati(dati) {
  const testo = JSON.stringify(dati);
  let h = 0x811c9dc5;
  for (let i = 0; i < testo.length; i++) {
    h ^= testo.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

// Quanti record per elenco; gli eliminati non sono dati e non contano
function conteggiRecord(dati) {
  const conteggi = {};
  Object.keys(dati).filter(k => k !== CHIAVE_ELIMINATI)
    .forEach(k => { conteggi[k] = Array.isArray(dati[k]) ? dati[k].length : 0; });
  return conteggi;
}

function contaRecord(dati) {
  return Object.values(conteggiRecord(dati)).reduce((t, n) => t + n, 0);
}

// Testo in base64 passando per UTF-8 (così gli accenti restano giusti), a pezzi per i file grandi
function aBase64(testo) {
  const byte = new TextEncoder().encode(testo);
  let binario = '';
  for (let i = 0; i < byte.length; i += 0x8000) {
    binario += String.fromCharCode.apply(null, byte.subarray(i, i + 0x8000));
  }
  return btoa(binario);
}

function leggiStatoCopia() {
  return leggiJSON(CHIAVE_COPIA, null);
}

function scriviStatoCopia(modifiche) {
  const vuoto = {
    quando: null, impronta: null, totale: null, conteggi: null, sha: null, repoPrivato: null,
    pausa: null, pausaRecord: null, errore: null, erroreIl: null
  };
  const stato = Object.assign(vuoto, leggiStatoCopia() || {}, modifiche);
  scriviJSON(CHIAVE_COPIA, stato);
  return stato;
}

// La copia che c'è su GitHub, dall'elenco della cartella (con lo sha): così non si scarica il file
async function voceCopia() {
  const elenco = await chiamaGitHub('/contents/' + CARTELLA_COPIA, { cache: 'no-store' });
  return Array.isArray(elenco) ? elenco.find(f => f.type === 'file' && f.path === FILE_COPIA) || null : null;
}

// Il contenuto della copia su GitHub (null se non c'è); lancia un SyntaxError se non è JSON
function scaricaCopia() {
  return chiamaGitHub('/contents/' + FILE_COPIA, { accept: 'application/vnd.github.raw+json', cache: 'no-store' });
}

const ERRORE_REPO_NON_TROVATO = 'Repository non trovato: controlla il nome e la chiave della casella.';

// Scrive la copia e restituisce lo sha del file scritto.
// Un 404 qui vuol dire che la chiave non arriva al repository: non è una copia riuscita.
async function scriviCopia(testo, messaggio, sha) {
  const risposta = await chiamaGitHub('/contents/' + FILE_COPIA, {
    method: 'PUT',
    body: JSON.stringify({ message: messaggio, content: aBase64(testo), ...(sha ? { sha } : {}) })
  });
  if (!risposta) throw new Error(ERRORE_REPO_NON_TROVATO);
  return risposta.content && risposta.content.sha ? risposta.content.sha : null;
}

// La copia parte solo verso un repository privato: si controlla una volta per ogni nome di repository
async function controllaRepoPrivato(stato) {
  const repo = configurazioneGitHub().repo;
  if (stato && stato.repoPrivato === repo) return;
  const info = await chiamaGitHub('');
  if (!info) throw new Error(ERRORE_REPO_NON_TROVATO);
  if (info.private !== true) throw new Error('Il repository della casella è pubblico: per sicurezza la copia non parte.');
  scriviStatoCopia({ repoPrivato: repo });
}

// Mette in pausa la copia (senza scrivere) e lo annota nel registro la prima volta
function pausaCopia(motivo, qui, copia) {
  const prima = leggiStatoCopia();
  scriviStatoCopia({ pausa: motivo, pausaRecord: { qui, copia } });
  if (!prima || prima.pausa !== motivo) {
    registra('errore', 'backup', motivo === 'calo'
      ? 'Copia automatica in pausa: qui ci sono ' + qui + ' record, nell’ultima copia ' + copia + '.'
      : 'Copia automatica in pausa: su GitHub c’è una copia con più dati (' + copia + ' record, qui ' + qui + ').');
  }
}

// manuale = vero quando arriva dal pulsante "Invia copia ora".
// Restituisce com'è andata: 'inviata', 'pausa', 'errore', 'uguale', 'rimandata', 'senza-casella', 'senza-rete'.
async function inviaCopiaAutomatica(manuale = false) {
  if (copiaInCorso) { copiaDaRifare = true; return 'rimandata'; }
  if (!configurazioneGitHub()) return 'senza-casella';
  if (!manuale && !navigator.onLine) return 'senza-rete';

  const backup = creaBackup(new Date());
  const impronta = improntaDati(backup.dati);
  const totale = contaRecord(backup.dati);
  const stato = leggiStatoCopia();
  if (!manuale && stato && stato.impronta === impronta) return 'uguale';

  copiaInCorso = true;
  let esito = 'inviata';
  let confermato = false; // con "Invia copia ora" la conferma si chiede una volta sola
  const conferma = domanda => confermato || (manuale && (confermato = confirm(domanda)));
  try {
    await controllaRepoPrivato(stato);
    const copia = { app: backup.app, versione: backup.versione, esportatoIl: backup.esportatoIl, copia: 'automatica', dati: backup.dati };
    const testo = JSON.stringify(copia);

    for (let tentativo = 1; ; tentativo++) {
      const voce = await voceCopia();
      // La copia su GitHub è quella che questo telefono ha scritto l'ultima volta?
      const copiaNostra = !!(voce && stato && stato.sha && voce.sha === stato.sha);

      // Protezione 1: su GitHub c'è una copia che non è la nostra ultima (telefono che non ricorda,
      // memoria vecchia, o copia scritta da altri). Se ha più record, non si sovrascrive.
      if (voce && !copiaNostra) {
        let totaleRemoto = 0;
        try {
          const remota = await scaricaCopia();
          totaleRemoto = remota && remota.dati ? contaRecord(remota.dati) : 0;
        } catch (errore) {
          if (errore.name !== 'SyntaxError') throw errore; // una copia rovinata non è "più ricca"
        }
        if (totaleRemoto > totale && !conferma('Su GitHub c’è una copia con ' + totaleRemoto +
            ' record, qui ce ne sono ' + totale + '. Sostituire la copia con i dati di questo telefono?')) {
          pausaCopia('copia-piu-ricca', totale, totaleRemoto);
          esito = 'pausa';
          return esito;
        }
      }

      // Protezione 2: i record sono calati molto dall'ultima copia
      if (stato && stato.quando && stato.totale - totale > SOGLIA_CALO_COPIA && !conferma('Nell’ultima copia c’erano ' +
          stato.totale + ' record, qui ce ne sono ' + totale + '. Mandare lo stesso la copia?')) {
        pausaCopia('calo', totale, stato.totale);
        esito = 'pausa';
        return esito;
      }

      try {
        const sha = await scriviCopia(testo, 'routine: copia automatica (' + totale + ' record)', voce ? voce.sha : null);
        scriviStatoCopia({
          quando: backup.esportatoIl, impronta, totale, conteggi: conteggiRecord(backup.dati), sha,
          pausa: null, pausaRecord: null, errore: null, erroreIl: null
        });
        return esito;
      } catch (errore) {
        // Il file è cambiato nel frattempo (409, 422): si rifanno i controlli, una volta sola
        if ((errore.stato === 409 || errore.stato === 422) && tentativo === 1) continue;
        throw errore;
      }
    }
  } catch (errore) {
    esito = 'errore';
    const messaggio = errore.message || 'errore sconosciuto';
    scriviStatoCopia({ errore: messaggio, erroreIl: new Date().toISOString() });
    registra('errore', 'backup', 'Copia automatica non riuscita: ' + messaggio);
  } finally {
    copiaInCorso = false;
    mostraStatoCopia();
    mostraPromemoriaBackup();
    if (copiaDaRifare) {
      copiaDaRifare = false;
      inviaCopiaAutomatica(false);
    }
  }
  return esito;
}

// "oggi alle 12:30" oppure "ven 27 nov alle 12:30"
function quandoCopia(iso) {
  const giorno = giornoISO(new Date(iso)) === giornoISO(new Date()) ? 'oggi' : formattaData(iso);
  return giorno + ' alle ' + formattaOra(iso);
}

// La riga di stato in Impostazioni, sezione Copia automatica
function mostraStatoCopia() {
  const el = document.getElementById('stato-copia');
  const stato = leggiStatoCopia();
  if (!configurazioneGitHub()) {
    el.textContent = 'Copia automatica: serve la casella di arrivo, qui sopra.';
  } else if (stato && stato.pausa) {
    const r = stato.pausaRecord || {};
    el.textContent = stato.pausa === 'calo'
      ? 'Copia automatica in pausa: qui ci sono ' + r.qui + ' record, ' + (r.copia - r.qui) +
        ' in meno dell’ultima copia. Se va bene così, tocca Invia copia ora.'
      : 'Copia automatica in pausa: su GitHub c’è una copia con più dati (' + r.copia + ' record, qui ' + r.qui +
        '). Tocca Ripristina dalla copia, oppure Invia copia ora per sostituirla.';
  } else if (stato && stato.errore) {
    el.textContent = 'Copia automatica non riuscita: ' + stato.errore +
      (stato.quando ? ' Ultima riuscita: ' + quandoCopia(stato.quando) + '.' : '');
  } else if (stato && stato.quando) {
    el.textContent = 'Copia automatica: ' + quandoCopia(stato.quando) + ' · ' + stato.totale + ' record.';
  } else {
    el.textContent = 'Copia automatica: non ancora inviata.';
  }
}

const MESSAGGI_INVIO = {
  inviata: 'Copia inviata.',
  pausa: 'Copia non inviata.',
  rimandata: 'Un invio è già in corso: la copia partirà appena finisce.',
  'senza-casella': 'Prima configura la casella di arrivo.'
};

document.getElementById('btn-invia-copia').addEventListener('click', async () => {
  esitoCopia.classList.remove('esito-errore');
  esitoCopia.textContent = 'Invio in corso...';
  const esito = await inviaCopiaAutomatica(true);
  const stato = leggiStatoCopia();
  esitoCopia.textContent = esito === 'errore' ? 'Copia non inviata: ' + stato.errore : MESSAGGI_INVIO[esito] || '';
  esitoCopia.classList.toggle('esito-errore', esito === 'errore');
});

document.getElementById('btn-ripristina-copia').addEventListener('click', async () => {
  await ripristinaDallaCopia();
  mostraStatoCopia();
});

// ---------- Promemoria del backup in Oggi ----------
// Compare se i dati non sono al sicuro fuori dal telefono da almeno 7 giorni:
// né con la copia automatica né con un backup esportato a mano.
const GIORNI_PROMEMORIA_BACKUP = 7;

function mostraPromemoriaBackup() {
  const elPromemoria = document.getElementById('promemoria-backup');
  const configurata = !!configurazioneGitHub();
  const stato = leggiStatoCopia();
  const ultimaCopia = stato && stato.quando;
  // La copia automatica corrisponde ai dati di adesso: sono al sicuro, qualunque sia la data
  if (configurata && ultimaCopia && stato.impronta === improntaDati(creaBackup(new Date()).dati)) {
    elPromemoria.hidden = true;
    return;
  }
  const momenti = [localStorage.getItem(CHIAVE_ULTIMO_BACKUP), ultimaCopia].filter(Boolean).map(d => new Date(d).getTime());
  const giorni = momenti.length ? Math.floor((Date.now() - Math.max(...momenti)) / 86400000) : null;
  elPromemoria.hidden = giorni !== null && giorni < GIORNI_PROMEMORIA_BACKUP;
  if (elPromemoria.hidden) return;
  const testo = document.getElementById('promemoria-backup-testo');
  if (configurata && ultimaCopia) {
    const giorniCopia = Math.floor((Date.now() - new Date(ultimaCopia)) / 86400000);
    testo.textContent = 'Copia automatica ferma da ' + giorniCopia + ' giorni: guarda in Impostazioni.';
  } else {
    testo.textContent = giorni === null
      ? 'Nessun backup dei tuoi dati: esportane uno.'
      : 'Ultimo backup ' + giorni + ' giorni fa: esportane uno nuovo.';
  }
}

document.getElementById('btn-backup-oggi').addEventListener('click', esportaBackup);

// ---------- Protezione dell'archivio ----------
// Chiede a iOS di non cancellare i dati di Routine quando il telefono e a corto di spazio.
const CHIAVE_PROTEZIONE = 'archivioProtetto';

async function proteggiArchivio() {
  const elStato = document.getElementById('stato-archivio');
  if (!navigator.storage || !navigator.storage.persist) {
    elStato.textContent = 'Protezione dell\u2019archivio non disponibile su questo dispositivo.';
    return;
  }
  try {
    const protetto = (await navigator.storage.persisted()) || (await navigator.storage.persist());
    elStato.textContent = protetto
      ? 'Archivio protetto: iOS non cancella i dati per fare spazio.'
      : 'Archivio non protetto da iOS: tieni aggiornato il backup.';
    if (localStorage.getItem(CHIAVE_PROTEZIONE) !== String(protetto)) {
      localStorage.setItem(CHIAVE_PROTEZIONE, String(protetto));
      registra('info', 'sistema', protetto ? 'Archivio protetto da iOS.' : 'iOS non ha concesso la protezione dell\u2019archivio.');
    }
  } catch {
    elStato.textContent = '';
  }
}

document.getElementById('btn-svuota-registro').addEventListener('click', () => {
  if (!confirm('Svuotare il registro eventi?')) return;
  scriviJSON(CHIAVE_REGISTRO, []);
  mostraRegistro();
});

// Importa: apre la scelta del file
document.getElementById('btn-importa').addEventListener('click', () => {
  campoFileBackup.click();
});

// Unisce un backup ai dati del telefono: aggiunge solo i record validi che mancano.
// Restituisce il messaggio da mostrare (null se annulli); lancia un errore se non è un backup di Routine.
// La usano "Importa backup" e "Ripristina dalla copia".
function importaDaBackup(backup) {
  if (!backup || backup.app !== ID_APP || !backup.dati) throw new Error('formato non valido');
  const elenco = nome => (Array.isArray(backup.dati[nome]) ? backup.dati[nome] : []);

  // Ciò che è stato cancellato, qui o nel telefono da cui viene il backup, non torna in vita
  const chiaveEliminato = e => e.tipo + '|' + e.id;
  const eliminatiQui = leggiJSON(CHIAVE_ELIMINATI, []);
  const giaEliminati = new Set(eliminatiQui.map(chiaveEliminato));
  const nuoviEliminati = elenco('eliminati').filter(e => e && e.tipo && e.id && e.il && !giaEliminati.has(chiaveEliminato(e)));
  const tolti = new Set(eliminatiQui.concat(nuoviEliminati).map(chiaveEliminato));
  const vivo = (tipo, r) => !tolti.has(tipo + '|' + r.id);

  // Allenamenti: aggiunge solo quelli validi e non già presenti
  const allenamenti = leggiJSON(CHIAVE_ALLENAMENTI, []);
  const idAll = new Set(allenamenti.map(a => a.id));
  const nuoviAll = elenco('allenamenti').filter(a =>
    a && a.id && typeof a.nome === 'string' && a.inizio &&
    typeof a.durataMs === 'number' && !idAll.has(a.id) && vivo('allenamenti', a)
  );

  // Sveglie preferite: stesso criterio
  const preferite = leggiJSON(CHIAVE_PREFERITE, []);
  const idPref = new Set(preferite.map(p => p.id));
  const nuovePref = elenco('svegliePreferite').filter(p =>
    p && p.id && typeof p.ora === 'string' && typeof p.nome === 'string' &&
    COMANDI_SVEGLIA[p.ripeti] && !idPref.has(p.id)
  );

  // Spese: stesso criterio
  const spese = leggiSpese();
  const idSpese = new Set(spese.map(s => s.id));
  const nuoveSpese = elenco('spese').filter(s =>
    s && s.id && typeof s.importoCent === 'number' && s.quando &&
    CATEGORIA[s.categoria] && !idSpese.has(s.id) && vivo('spese', s)
  );

  // Agenda: stesso criterio
  const agenda = leggiAgenda();
  const idAgenda = new Set(agenda.map(v => v.id));
  const nuoveVoci = elenco('agenda').filter(v =>
    v && v.id && typeof v.titolo === 'string' && !idAgenda.has(v.id) && vivo('agenda', v)
  );

  // Diario della pesca: stesso criterio
  const diarioPesca = leggiJSON('diarioPesca', []);
  const idUscite = new Set(diarioPesca.map(u => u.id));
  const nuoveUscite = elenco('diarioPesca').filter(u =>
    u && u.id && u.spot && u.inizio && !idUscite.has(u.id) && vivo('diarioPesca', u)
  );

  // Diario: stesso criterio
  const note = leggiDiario();
  const idNote = new Set(note.map(n => n.id));
  const nuoveNote = elenco('diario').filter(n =>
    n && n.id && typeof n.testo === 'string' && n.quando && !idNote.has(n.id) && vivo('diario', n)
  );

  const unisciEliminati = () => {
    if (nuoviEliminati.length) scriviJSON(CHIAVE_ELIMINATI, eliminatiQui.concat(nuoviEliminati));
  };

  const nuovi = nuoviAll.length + nuovePref.length + nuoveSpese.length + nuoveVoci.length + nuoveUscite.length + nuoveNote.length;
  if (nuovi === 0) {
    unisciEliminati();
    return 'Niente di nuovo nel backup.';
  }

  const domanda = 'Importare dal backup del ' + formattaData(backup.esportatoIl) + ': ' +
    nuoviAll.length + ' allenamenti, ' + nuovePref.length + ' sveglie preferite, ' +
    nuoveSpese.length + ' spese, ' + nuoveVoci.length + ' voci di agenda, ' + nuoveUscite.length + ' uscite di pesca e ' +
    nuoveNote.length + ' note di diario?';
  if (!confirm(domanda)) return null;

  unisciEliminati();
  const daBackup = { importazione: true }; // i record importati tengono la loro data di modifica
  scriviJSON(CHIAVE_ALLENAMENTI, allenamenti.concat(nuoviAll), daBackup);
  scriviJSON(CHIAVE_PREFERITE, preferite.concat(nuovePref), daBackup);
  scriviJSON(CHIAVE_SPESE, spese.concat(nuoveSpese), daBackup);
  scriviJSON(CHIAVE_AGENDA, agenda.concat(nuoveVoci), daBackup);
  scriviJSON('diarioPesca', diarioPesca.concat(nuoveUscite), daBackup);
  scriviJSON(CHIAVE_DIARIO, note.concat(nuoveNote), daBackup);
  aggiornaPalestra();
  mostraPreferite();
  mostraSpese();
  aggiornaAgenda();
  aggiornaDiario();
  return 'Importati ' + nuoviAll.length + ' allenamenti, ' +
    nuovePref.length + ' preferite, ' + nuoveSpese.length + ' spese, ' +
    nuoveVoci.length + ' voci di agenda, ' + nuoveUscite.length + ' uscite di pesca e ' +
    nuoveNote.length + ' note di diario.';
}

campoFileBackup.addEventListener('change', async () => {
  const file = campoFileBackup.files[0];
  campoFileBackup.value = ''; // permette di scegliere di nuovo lo stesso file
  if (!file) return;

  try {
    const messaggio = importaDaBackup(JSON.parse(await file.text()));
    if (messaggio) esitoBackup.textContent = messaggio;
  } catch {
    esitoBackup.textContent = 'File non valido: scegli un backup di Routine (.json).';
  }
});

// Ripristino dalla copia su GitHub (per esempio dopo che iOS ha perso i dati):
// stesse regole di "Importa backup", si aggiunge solo ciò che manca
async function ripristinaDallaCopia() {
  if (!configurazioneGitHub()) {
    esitoCopia.textContent = 'Prima configura la casella di arrivo.';
    return;
  }
  esitoCopia.textContent = 'Lettura della copia...';
  let copia;
  try {
    copia = await scaricaCopia();
  } catch (errore) {
    esitoCopia.textContent = errore.name === 'SyntaxError'
      ? 'Copia su GitHub non valida: nessun dato cambiato.'
      : 'Copia non letta: ' + errore.message;
    return;
  }
  if (!copia) {
    esitoCopia.textContent = 'Su GitHub non c’è ancora nessuna copia.';
    return;
  }
  try {
    esitoCopia.textContent = importaDaBackup(copia) || '';
  } catch {
    esitoCopia.textContent = 'Copia su GitHub non valida: nessun dato cambiato.';
  }
}

mostraUltimoBackup();
// mostraPromemoriaBackup e mostraStatoCopia si chiamano più in basso, dopo la casella di arrivo:
// leggono la sua configurazione, che all'avvio qui non è ancora pronta
mostraRegistro();
proteggiArchivio();


// ===================================================
// Casella di arrivo: le frasi dettate arrivano qui
// ===================================================
// Il Comando Rapido scrive un file JSON nella cartella "in/" di un repository
// privato su GitHub. Routine la legge all'apertura, applica e svuota.

const CHIAVE_GH_REPO = 'githubRepo';
const CHIAVE_GH_TOKEN = 'githubChiave';
const CHIAVE_ARRIVI_FATTI = 'arriviApplicati';
const CARTELLA_ARRIVI = 'in';
const PAUSA_TRA_LETTURE_MS = 30000; // evita di interrogare GitHub a ogni tocco

const campoRepo = document.getElementById('github-repo');
const campoChiaveGh = document.getElementById('github-chiave');
const statoGithub = document.getElementById('stato-github');
const esitoGithub = document.getElementById('esito-github');
const elArrivi = document.getElementById('arrivi');
const elArriviTesto = document.getElementById('arrivi-testo');

let ultimaLettura = 0;
let letturaInCorso = false;

function configurazioneGitHub() {
  const repo = (localStorage.getItem(CHIAVE_GH_REPO) || '').trim();
  const chiave = (localStorage.getItem(CHIAVE_GH_TOKEN) || '').trim();
  return repo && chiave ? { repo, chiave } : null;
}

// opzioni.accept cambia il formato della risposta (per esempio il file così com'è, senza base64)
async function chiamaGitHub(percorso, opzioni = {}) {
  const config = configurazioneGitHub();
  if (!config) throw new Error('Casella di arrivo non configurata.');

  const { accept, ...resto } = opzioni;
  let risposta;
  try {
    risposta = await fetch('https://api.github.com/repos/' + config.repo + percorso, {
    ...resto,
    headers: {
      Authorization: 'Bearer ' + config.chiave,
      Accept: accept || 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(resto.body ? { 'Content-Type': 'application/json' } : {})
    }
    });
  } catch {
    throw new Error('Nessuna rete: riprova quando sei collegato.');
  }

  if (risposta.status === 404) return null; // cartella o file non ancora creati
  if (risposta.status === 401) throw new Error('Chiave non valida o scaduta.');
  if (risposta.status === 403) throw new Error('Accesso negato: controlla i permessi della chiave.');
  if (!risposta.ok) {
    const errore = new Error('GitHub ha risposto ' + risposta.status + '.');
    errore.stato = risposta.status; // per riconoscere i conflitti di scrittura (409, 422)
    throw errore;
  }
  return risposta.status === 204 ? true : risposta.json();
}

// Claude a volte avvolge il JSON in testo o in un blocco di codice:
// si tiene solo la parte dalla prima graffa aperta all'ultima chiusa
function estraiJSON(testo) {
  try {
    return JSON.parse(testo);
  } catch {
    const inizio = testo.indexOf('{');
    const fine = testo.lastIndexOf('}');
    if (inizio < 0 || fine <= inizio) throw new Error('nessun JSON');
    return JSON.parse(testo.slice(inizio, fine + 1));
  }
}

// I file arrivano in base64: vanno letti come UTF-8, altrimenti gli accenti si rompono
function daBase64(testo) {
  const binario = atob(testo.replace(/\s/g, ''));
  const byte = Uint8Array.from(binario, c => c.charCodeAt(0));
  return new TextDecoder().decode(byte);
}


// ---------- Applicazione di cio che arriva ----------
// Formato 1 (vecchio, ancora accettato): un solo oggetto { tipo: 'spesa' | 'impegno', ... }
// Formato 2 (voce multipla): { versione: 2, riepilogo, azioni: [ ... ] }, dove ogni azione è:
//   spesa    { importoEuro, categoria, nota, data, certezza }
//   impegno  { titolo, data, ora, nota, certezza, calendario }   calendario: "titolo|GG/MM/AAAA HH:MM",
//            il Comando Rapido crea l'evento nel calendario e Routine segna l'impegno come avvisato
//   fatto    { titolo }   segna fatto un impegno ancora aperto dell'agenda
//   annulla  { cosa }     'spesa', 'impegno' o 'diario' (l'ultimo arrivato dalla voce), 'tutto' (l'ultimo vocale)
//   diario   { testo, data }   nota di diario, trascritta così com'è
//   nota     { testo }    ciò che Claude non ha capito: va in agenda, segnato da rivedere
// In testa c'è anche calendario: [ ... ], gli stessi testi degli impegni, per il ciclo del Comando Rapido
// (Routine non lo usa). Le istruzioni per Claude stanno in dati/istruzioni-voce.txt.

const CHIAVE_ULTIMO_VOCALE = 'ultimoVocale'; // cosa ha creato l'ultimo vocale, per poterlo annullare

let contatoreIdVoce = 0;
function nuovoIdVoce() {
  contatoreIdVoce += 1;
  return 'v' + Date.now() + '-' + contatoreIdVoce;
}

// Claude dichiara se e sicuro: "sicuro": false (formato 1) o "certezza": "bassa" (formato 2)
function arrivoIncerto(dato) {
  return dato.sicuro === false || dato.certezza === 'bassa';
}

// Il momento di una spesa: adesso se e di oggi, mezzogiorno se e di un altro giorno
function momentoSpesa(dato) {
  if (dato.quando && !isNaN(new Date(dato.quando))) return new Date(dato.quando);
  if (/^\d{4}-\d{2}-\d{2}$/.test(dato.data || '') && dato.data !== giornoISO(new Date())) {
    const [anno, mese, giorno] = dato.data.split('-').map(Number);
    return new Date(anno, mese - 1, giorno, 12, 0);
  }
  return new Date();
}

function applicaSpesaArrivata(dato) {
  const centesimi = Math.round(Number(String(dato.importoEuro).replace(',', '.')) * 100);
  if (!isFinite(centesimi) || centesimi <= 0) return null;

  const categoriaNota = CATEGORIA[dato.categoria] ? dato.categoria : 'altro';
  const quando = momentoSpesa(dato);
  const spesa = {
    id: nuovoIdVoce(),
    importoCent: centesimi,
    categoria: categoriaNota,
    nota: (dato.nota || '').toString().slice(0, 80),
    quando: quando.toISOString(),
    fonte: 'voce',
    // Se Claude non era sicuro, o ha scelto una categoria che non esiste,
    // la spesa resta segnalata invece di essere indovinata
    daRivedere: arrivoIncerto(dato) || !CATEGORIA[dato.categoria]
  };
  scriviJSON(CHIAVE_SPESE, leggiSpese().concat(spesa));
  const giorno = giornoISO(quando) === giornoISO(new Date()) ? '' : ', ' + formattaData(quando.toISOString());
  return {
    tipo: 'spesa', id: spesa.id,
    testo: 'Spesa ' + euroTesto(centesimi) + ' €, ' + CATEGORIA[categoriaNota].nome.toLowerCase() +
      (spesa.nota ? ' (' + spesa.nota + ')' : '') + giorno
  };
}

function applicaImpegnoArrivato(dato) {
  const titolo = (dato.titolo || '').toString().trim();
  if (!titolo) return null;

  const data = /^\d{4}-\d{2}-\d{2}$/.test(dato.data || '') ? dato.data : null;
  const ora = /^\d{2}:\d{2}$/.test(dato.ora || '') ? dato.ora : null;
  const voce = {
    id: nuovoIdVoce(),
    titolo: titolo.slice(0, 80),
    data: ora && !data ? giornoISO(new Date()) : data, // un orario senza giorno vale oggi
    ora,
    nota: (dato.nota || '').toString().slice(0, 120),
    fatto: false,
    fattoIl: null,
    fonte: 'voce',
    daRivedere: arrivoIncerto(dato),
    // Il Comando Rapido crea l'evento nel calendario per ogni impegno con il dato "calendario"
    avvisato: typeof dato.calendario === 'string' && dato.calendario.includes('|')
  };
  scriviJSON(CHIAVE_AGENDA, leggiAgenda().concat(voce));
  return {
    tipo: 'impegno', id: voce.id,
    testo: 'Impegno: ' + voce.titolo + (voce.data ? ', ' + formattaData(voce.data + 'T12:00:00') : '') + (ora ? ' ' + ora : '')
  };
}

// Cio che Claude non ha capito: non si perde e non si indovina
function applicaNotaArrivata(dato) {
  const testo = (dato.testo || dato.testo_originale || dato.titolo || '').toString().trim();
  if (!testo) return null;
  const voce = {
    id: nuovoIdVoce(),
    titolo: testo.slice(0, 80),
    data: null,
    ora: null,
    nota: 'Arrivata dalla voce: da rivedere',
    fatto: false,
    fattoIl: null,
    fonte: 'voce',
    daRivedere: true
  };
  scriviJSON(CHIAVE_AGENDA, leggiAgenda().concat(voce));
  return { tipo: 'rivedere', id: voce.id, testo: 'Da rivedere: ' + voce.titolo };
}

// Nota di diario: si salva così come Claude l'ha trascritta, senza indovinare niente.
// Un altro giorno vale alle 12 di quel giorno, come per le spese.
function applicaDiarioArrivato(dato) {
  const testo = (dato.testo || '').toString().trim();
  if (!testo) return null;
  const nota = {
    id: nuovoIdVoce(),
    quando: momentoSpesa(dato).toISOString(),
    testo: testo.slice(0, MAX_TESTO_DIARIO),
    fonte: 'voce'
  };
  scriviJSON(CHIAVE_DIARIO, leggiDiario().concat(nota));
  return { tipo: 'diario', id: nota.id, testo: 'Diario: ' + accorcia(testo, 60) };
}

// "Segna fatto ...": prima il titolo identico, poi uno che lo contiene
function applicaFattoArrivato(dato) {
  const cercato = normalizzaTitolo(dato.titolo || dato.testo);
  if (!cercato) return null;
  const voci = leggiAgenda();
  const aperte = voci.filter(v => !v.fatto && normalizzaTitolo(v.titolo));
  const trovata = aperte.find(v => normalizzaTitolo(v.titolo) === cercato) ||
    aperte.find(v => normalizzaTitolo(v.titolo).includes(cercato) || cercato.includes(normalizzaTitolo(v.titolo)));
  if (!trovata) {
    registra('errore', 'voce', 'Da segnare fatto, ma non trovato in agenda: ' + (dato.titolo || dato.testo));
    return null;
  }
  trovata.fatto = true;
  trovata.fattoIl = giornoISO(new Date()); // data locale, come quando lo si segna a mano
  scriviJSON(CHIAVE_AGENDA, voci);
  return { tipo: 'fatto', id: trovata.id, testo: 'Segnato fatto: ' + trovata.titolo };
}

// "Annulla ...": vale per cio che era arrivato PRIMA di questo vocale
function applicaAnnullaArrivato(dato) {
  const cosa = ['spesa', 'impegno', 'diario'].includes(dato.cosa) ? dato.cosa : 'tutto';

  if (cosa !== 'tutto') {
    const fonti = {
      spesa: { leggi: leggiSpese, chiave: CHIAVE_SPESE, nessuno: 'nessuna spesa arrivata dalla voce' },
      impegno: { leggi: leggiAgenda, chiave: CHIAVE_AGENDA, nessuno: 'nessun impegno arrivato dalla voce' },
      diario: { leggi: leggiDiario, chiave: CHIAVE_DIARIO, nessuno: 'nessuna nota di diario arrivata dalla voce' }
    };
    const fonte = fonti[cosa];
    const elenco = fonte.leggi();
    let i = elenco.length - 1;
    while (i >= 0 && elenco[i].fonte !== 'voce') i -= 1;
    if (i < 0) {
      registra('errore', 'voce', 'Niente da annullare: ' + fonte.nessuno + '.');
      return null;
    }
    const [tolto] = elenco.splice(i, 1);
    scriviJSON(fonte.chiave, elenco);
    let testo;
    if (cosa === 'spesa') {
      testo = 'Annullata la spesa ' + euroTesto(tolto.importoCent) + ' €, ' + (CATEGORIA[tolto.categoria] ? CATEGORIA[tolto.categoria].nome.toLowerCase() : tolto.categoria);
    } else if (cosa === 'impegno') {
      testo = 'Annullato l’impegno: ' + tolto.titolo + (tolto.avvisato ? ' (era nel calendario: toglilo anche da lì)' : '');
    } else {
      testo = 'Annullata la nota di diario: ' + accorcia(tolto.testo, 60);
    }
    // Gli eventi già creati nel calendario non si tolgono da qui: l'avviso in Oggi li elenca
    return { tipo: 'annullato', testo, daTogliere: cosa === 'impegno' && tolto.avvisato ? [tolto.titolo] : [] };
  }

  const ultimo = leggiJSON(CHIAVE_ULTIMO_VOCALE, null);
  if (!ultimo) {
    registra('errore', 'voce', 'Niente da annullare: nessun vocale recente.');
    return null;
  }
  const creati = new Set(ultimo.creati || []);
  const fatti = new Set(ultimo.fatti || []);
  const daTogliere = leggiAgenda().filter(v => creati.has(v.id) && v.avvisato).map(v => v.titolo);
  scriviJSON(CHIAVE_SPESE, leggiSpese().filter(s => !creati.has(s.id)));
  scriviJSON(CHIAVE_AGENDA, leggiAgenda()
    .filter(v => !creati.has(v.id))
    .map(v => (fatti.has(v.id) ? Object.assign({}, v, { fatto: false, fattoIl: null }) : v)));
  scriviJSON(CHIAVE_DIARIO, leggiDiario().filter(n => !creati.has(n.id)));
  localStorage.removeItem(CHIAVE_ULTIMO_VOCALE);
  return {
    tipo: 'annullato',
    testo: 'Annullato l’ultimo vocale (' + (creati.size + fatti.size) + ' voci).' +
      (daTogliere.length ? ' Da togliere dal calendario: ' + daTogliere.join(', ') + '.' : ''),
    daTogliere
  };
}

function applicaAzione(azione) {
  if (!azione || typeof azione !== 'object') return null;
  if (azione.tipo === 'spesa') return applicaSpesaArrivata(azione);
  if (azione.tipo === 'impegno' || azione.tipo === 'agenda') return applicaImpegnoArrivato(azione);
  if (azione.tipo === 'fatto') return applicaFattoArrivato(azione);
  if (azione.tipo === 'annulla') return applicaAnnullaArrivato(azione);
  if (azione.tipo === 'nota') return applicaNotaArrivata(azione);
  if (azione.tipo === 'diario') return applicaDiarioArrivato(azione);
  return null;
}

// Applica un file della casella. Restituisce l'elenco di cio che e stato fatto (vuoto se niente).
function applicaArrivo(dato) {
  if (!dato || typeof dato !== 'object') return [];
  const azioni = Array.isArray(dato.azioni) ? dato.azioni : [dato];
  // Prima gli "annulla", cosi agiscono su cio che c'era prima di questo vocale
  const ordinate = azioni.filter(a => a && a.tipo === 'annulla')
    .concat(azioni.filter(a => !a || a.tipo !== 'annulla'));

  const risultati = [];
  ordinate.forEach(azione => {
    let esito = null;
    try {
      esito = applicaAzione(azione);
    } catch {
      esito = null;
    }
    if (esito) {
      risultati.push(esito);
    } else if (azione && azione.tipo !== 'fatto' && azione.tipo !== 'annulla') {
      // "fatto" e "annulla" spiegano gia da soli nel registro perche non sono andati
      registra('errore', 'voce', 'Pezzo non applicato: ' + JSON.stringify(azione).slice(0, 120));
    }
  });

  // Memoria dell'ultimo vocale, per "annulla tutto"
  const creati = risultati.filter(r => ['spesa', 'impegno', 'rivedere', 'diario'].includes(r.tipo)).map(r => r.id);
  const fatti = risultati.filter(r => r.tipo === 'fatto').map(r => r.id);
  if (creati.length || fatti.length) {
    scriviJSON(CHIAVE_ULTIMO_VOCALE, { quando: new Date().toISOString(), creati, fatti });
  }
  return risultati;
}


// ---------- Lettura della casella ----------

// daTogliere: titoli degli impegni annullati che erano già nel calendario (vanno tolti a mano)
function mostraArrivi(conteggi, daTogliere = []) {
  const voci = [
    ['spesa', ' spesa', ' spese'],
    ['impegno', ' impegno', ' impegni'],
    ['fatto', ' segnato fatto', ' segnati fatti'],
    ['annullato', ' annullato', ' annullati'],
    ['rivedere', ' da rivedere', ' da rivedere'],
    ['diario', ' nota di diario', ' note di diario']
  ];
  const parti = voci.filter(([k]) => conteggi[k]).map(([k, uno, tanti]) => conteggi[k] + (conteggi[k] === 1 ? uno : tanti));
  if (!parti.length) return;
  elArriviTesto.textContent = 'Arrivati dalla voce: ' + parti.join(', ') + '.' +
    (daTogliere.length ? ' Da togliere dal calendario: ' + daTogliere.join(', ') + '.' : '');
  elArrivi.hidden = false;
}

document.getElementById('arrivi-chiudi').addEventListener('click', () => { elArrivi.hidden = true; });

async function leggiCasella(manuale) {
  if (letturaInCorso) return;
  if (!configurazioneGitHub()) {
    if (manuale) mostraEsitoGitHub('Prima scrivi repository e chiave.', true);
    return;
  }
  if (!manuale && Date.now() - ultimaLettura < PAUSA_TRA_LETTURE_MS) return;

  letturaInCorso = true;
  if (manuale) statoGithub.textContent = 'Lettura in corso...';

  try {
    const elenco = await chiamaGitHub('/contents/' + CARTELLA_ARRIVI);
    ultimaLettura = Date.now();

    const file = Array.isArray(elenco) ? elenco.filter(f => f.type === 'file' && f.name.endsWith('.json')) : [];
    if (file.length === 0) {
      if (manuale) {
        statoGithub.textContent = '';
        mostraEsitoGitHub('Casella vuota.', false);
      }
      return;
    }

    // I nomi dei file gia applicati restano in memoria: se la cancellazione
    // non riesce, al giro dopo il dato non viene inserito due volte
    const fatti = leggiJSON(CHIAVE_ARRIVI_FATTI, []);
    const conteggi = {};
    const daTogliere = [];
    let scartati = 0;

    for (const f of file) {
      if (fatti.includes(f.name)) { await eliminaDallaCasella(f); continue; }
      let risultati = [];
      try {
        const contenuto = await chiamaGitHub('/contents/' + CARTELLA_ARRIVI + '/' + encodeURIComponent(f.name));
        risultati = applicaArrivo(estraiJSON(daBase64(contenuto.content)));
      } catch {
        risultati = [];
      }
      if (risultati.length) {
        risultati.forEach(r => {
          conteggi[r.tipo] = (conteggi[r.tipo] || 0) + 1;
          if (Array.isArray(r.daTogliere)) daTogliere.push(...r.daTogliere);
          registra('voce', 'voce', r.testo);
        });
        fatti.push(f.name);
      } else {
        scartati += 1;
        registra('errore', 'voce', 'Frase non applicata: contenuto non valido (' + f.name + ').');
      }
      await eliminaDallaCasella(f);
    }

    scriviJSON(CHIAVE_ARRIVI_FATTI, fatti.slice(-100));
    aggiornaAgenda();
    mostraSpese();
    aggiornaDiario();
    mostraArrivi(conteggi, daTogliere);

    if (manuale) {
      statoGithub.textContent = '';
      const totale = Object.values(conteggi).reduce((a, b) => a + b, 0);
      mostraEsitoGitHub(
        totale === 0 ? 'Niente di valido nella casella.' : 'Applicati ' + totale + ' arrivi.' +
        (scartati ? ' ' + scartati + ' non letti.' : ''), false);
    }
  } catch (errore) {
    registra('errore', 'github', 'Casella non letta: ' + errore.message);
    if (manuale) {
      statoGithub.textContent = '';
      mostraEsitoGitHub(errore.message, true);
    }
  } finally {
    letturaInCorso = false;
  }
}


async function eliminaDallaCasella(file) {
  try {
    await chiamaGitHub('/contents/' + CARTELLA_ARRIVI + '/' + encodeURIComponent(file.name), {
      method: 'DELETE',
      body: JSON.stringify({ message: 'Routine: arrivo applicato', sha: file.sha })
    });
  } catch {
    // Se non riesce, il file resta: al giro dopo viene riconosciuto e saltato
  }
}

function mostraEsitoGitHub(testo, errore) {
  esitoGithub.textContent = testo;
  esitoGithub.classList.toggle('esito-errore', !!errore);
}


// ---------- Impostazioni ----------

campoRepo.value = localStorage.getItem(CHIAVE_GH_REPO) || '';
campoChiaveGh.value = localStorage.getItem(CHIAVE_GH_TOKEN) || '';

document.getElementById('btn-salva-github').addEventListener('click', async () => {
  const repo = campoRepo.value.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\/$/, '');
  const chiave = campoChiaveGh.value.trim();
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) {
    mostraEsitoGitHub('Scrivi il repository come utente/nome.', true);
    return;
  }
  if (!chiave) {
    mostraEsitoGitHub('Manca la chiave di accesso.', true);
    return;
  }
  localStorage.setItem(CHIAVE_GH_REPO, repo);
  localStorage.setItem(CHIAVE_GH_TOKEN, chiave);
  campoRepo.value = repo;

  statoGithub.textContent = 'Prova in corso...';
  try {
    const info = await chiamaGitHub('');
    statoGithub.textContent = '';
    if (!info) {
      mostraEsitoGitHub('Repository non trovato: controlla il nome e che la chiave arrivi a questo repository.', true);
      return;
    }
    mostraEsitoGitHub('Collegato a ' + info.full_name + (info.private ? ' (privato).' : '. Attenzione: e pubblico.'), false);
    // Con la casella sistemata (per esempio una chiave nuova) la copia automatica riparte subito
    mostraStatoCopia();
    mostraPromemoriaBackup();
    segnalaCambioDati();
  } catch (errore) {
    statoGithub.textContent = '';
    mostraEsitoGitHub(errore.message, true);
  }
});

document.getElementById('btn-leggi-casella').addEventListener('click', () => leggiCasella(true));

// All'apertura e ogni volta che si torna sull'app
leggiCasella(false);
leggiRiepilogo();
aggiornaMeteo();
segnalaCambioDati(); // la copia automatica parte se i dati sono cambiati dall'ultima volta
mostraStatoCopia();
mostraPromemoriaBackup();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  leggiCasella(false);
  leggiRiepilogo();
  aggiornaMeteo();
  mostraGiornata();
  mostraCitazione();
  mostraDiarioOggi();
  segnalaCambioDati();
  mostraStatoCopia();
  mostraPromemoriaBackup();
});



// ===================================================
// Palestra: importazione da Hevy e battito dal Suunto
// ===================================================
// Hevy esporta un CSV con una riga per ogni serie (14 colonne, nessun battito).
// Routine raggruppa le righe in allenamenti, li unisce a quelli registrati con
// Inizia/Termina (stesso orario entro 20 minuti) e prende il battito dall'attivita
// Suunto di Intervals.icu che si sovrappone all'orario.

const CHIAVE_IMPORT_HEVY = 'ultimaImportazioneHevy';
const MINUTI_ABBINAMENTO = 20;
const MESI_HEVY = {
  gen: 0, feb: 1, mar: 2, apr: 3, mag: 4, giu: 5, lug: 6, ago: 7, set: 8, ott: 9, nov: 10, dic: 11,
  jan: 0, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, dec: 11
};

// Legge un CSV rispettando virgolette, virgole e a capo dentro i campi
function leggiCSV(testo) {
  const righe = [];
  let riga = [], campo = '', tra = false;
  testo = testo.replace(/^﻿/, '');
  for (let i = 0; i < testo.length; i++) {
    const c = testo[i];
    if (tra) {
      if (c === '"' && testo[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') tra = false;
      else campo += c;
    } else if (c === '"') tra = true;
    else if (c === ',') { riga.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && testo[i + 1] === '\n') i++;
      riga.push(campo); campo = '';
      if (riga.length > 1 || riga[0] !== '') righe.push(riga);
      riga = [];
    } else campo += c;
  }
  if (campo !== '' || riga.length) { riga.push(campo); righe.push(riga); }
  return righe;
}

// "13 nov 2026, 11:34" (o "13 Nov 2026, 11:34") -> Date in ora locale
function leggiDataHevy(testo) {
  const m = /^(\d{1,2})\s+([A-Za-z]+)\.?\s+(\d{4}),?\s+(\d{1,2}):(\d{2})/.exec((testo || '').trim());
  if (m) {
    const mese = MESI_HEVY[m[2].toLowerCase().slice(0, 3)];
    if (mese !== undefined) return new Date(Number(m[3]), mese, Number(m[1]), Number(m[4]), Number(m[5]));
  }
  const d = new Date(testo);
  return isNaN(d) ? null : d;
}

function numeroOnull(testo) {
  if (testo === undefined || testo === null || String(testo).trim() === '') return null;
  const n = Number(String(testo).replace(',', '.'));
  return isFinite(n) ? n : null;
}

// Dal CSV agli allenamenti: [{ chiave, nome, inizio, fine, nota, esercizi: [{ nome, serie: [...] }] }]
function allenamentiDaCSV(testo) {
  const righe = leggiCSV(testo);
  if (righe.length < 2) throw new Error('Il file non contiene allenamenti.');
  const col = {};
  righe[0].forEach((nome, i) => { col[nome.trim()] = i; });
  if (col.title === undefined || col.start_time === undefined || col.exercise_title === undefined) {
    throw new Error('Non sembra un’esportazione di Hevy: mancano le colonne attese.');
  }
  const libbre = col.weight_kg === undefined && col.weight_lbs !== undefined;
  const miglia = col.distance_km === undefined && col.distance_miles !== undefined;
  const valore = (r, nome) => (col[nome] === undefined ? '' : r[col[nome]]);

  const perAllenamento = new Map();
  righe.slice(1).forEach(r => {
    const inizio = leggiDataHevy(valore(r, 'start_time'));
    if (!inizio) return;
    const chiave = valore(r, 'start_time') + '|' + valore(r, 'title');
    if (!perAllenamento.has(chiave)) {
      const fine = leggiDataHevy(valore(r, 'end_time')) || inizio;
      perAllenamento.set(chiave, {
        chiave, nome: valore(r, 'title').trim() || 'Allenamento', inizio, fine,
        nota: valore(r, 'description').trim(), esercizi: []
      });
    }
    const allenamento = perAllenamento.get(chiave);
    const nomeEs = valore(r, 'exercise_title').trim();
    let esercizio = allenamento.esercizi[allenamento.esercizi.length - 1];
    // Un esercizio nuovo comincia quando cambia il nome (o riparte la numerazione delle serie)
    if (!esercizio || esercizio.nome !== nomeEs || numeroOnull(valore(r, 'set_index')) === 0) {
      esercizio = { nome: nomeEs, serie: [] };
      allenamento.esercizi.push(esercizio);
    }
    let kg = numeroOnull(valore(r, libbre ? 'weight_lbs' : 'weight_kg'));
    if (kg !== null && libbre) kg = Math.round(kg * 0.4536 * 10) / 10;
    let km = numeroOnull(valore(r, miglia ? 'distance_miles' : 'distance_km'));
    if (km !== null && miglia) km = Math.round(km * 1.609 * 100) / 100;
    const reps = numeroOnull(valore(r, 'reps'));
    esercizio.serie.push({
      tipo: valore(r, 'set_type') || 'normal',
      kg, reps, km,
      sec: numeroOnull(valore(r, 'duration_seconds')),
      // Un peso o un numero di ripetizioni fuori scala e quasi sempre un errore di battitura
      anomala: (kg !== null && kg > 500) || (reps !== null && reps > 200)
    });
  });
  return [...perAllenamento.values()];
}

// Volume = somma di peso x ripetizioni, senza riscaldamento e senza serie anomale
function riassuntoHevy(hevy) {
  let serie = 0, volume = 0, anomale = 0;
  (hevy && hevy.esercizi || []).forEach(e => e.serie.forEach(s => {
    serie += 1;
    if (s.anomala) { anomale += 1; return; }
    if (s.tipo !== 'warmup' && s.kg > 0 && s.reps > 0) volume += s.kg * s.reps;
  }));
  return { esercizi: (hevy && hevy.esercizi || []).length, serie, volume, anomale };
}

// Unisce gli allenamenti di Hevy allo storico di Routine. Restituisce i conteggi.
function importaAllenamentiHevy(daHevy) {
  const allenamenti = leggiJSON(CHIAVE_ALLENAMENTI, []);
  let nuovi = 0, uniti = 0, aggiornati = 0;
  daHevy.forEach((h, i) => {
    const hevy = { chiave: h.chiave, esercizi: h.esercizi };
    const gia = allenamenti.find(a => a.hevy && a.hevy.chiave === h.chiave);
    if (gia) {
      gia.hevy = hevy;
      aggiornati += 1;
      return;
    }
    const vicino = allenamenti.find(a => !a.hevy &&
      Math.abs(new Date(a.inizio) - h.inizio) <= MINUTI_ABBINAMENTO * 60000);
    if (vicino) {
      vicino.hevy = hevy;
      uniti += 1;
      return;
    }
    allenamenti.push({
      id: 'h' + h.inizio.getTime() + '-' + i,
      nome: h.nome.slice(0, 40),
      inizio: h.inizio.toISOString(),
      fine: h.fine.toISOString(),
      durataMs: Math.max(0, h.fine - h.inizio),
      nota: h.nota.slice(0, 300),
      fonte: 'hevy',
      hevy
    });
    nuovi += 1;
  });
  scriviJSON(CHIAVE_ALLENAMENTI, allenamenti);
  return { nuovi, uniti, aggiornati };
}

// Il battito: l'attivita Suunto (Intervals.icu) che si sovrappone di piu all'allenamento
function attivitaSuuntoPer(allenamento) {
  const dati = leggiJSON(CHIAVE_DATI_SALUTE, { notti: {}, attivita: {} });
  const inizio = new Date(allenamento.inizio).getTime();
  const fine = new Date(allenamento.fine || allenamento.inizio).getTime();
  let migliore = null, sovrapposizioneMax = 0;
  Object.values(dati.attivita || {}).forEach(att => {
    if (!att.fcMedia || !att.inizio) return;
    const aInizio = new Date(att.inizio).getTime();
    const aFine = aInizio + (att.durataSec || 0) * 1000;
    const sovrapposizione = Math.min(fine, aFine) - Math.max(inizio, aInizio);
    const vicini = Math.abs(aInizio - inizio) <= MINUTI_ABBINAMENTO * 60000;
    // Le corse si escludono: una corsa non e la seduta in palestra
    if ((sovrapposizione > 0 || vicini) && !TIPI_CORSA.includes(att.tipo) && sovrapposizione >= sovrapposizioneMax) {
      sovrapposizioneMax = Math.max(sovrapposizione, 0);
      migliore = att;
    }
  });
  return migliore;
}

function formattaTonnellate(kg) {
  return (kg / 1000).toFixed(1).replace('.', ',') + ' t';
}

function formattaKg(kg) {
  return String(Math.round(kg * 10) / 10).replace('.', ',');
}

// Una serie in breve: "60×8", "12 rip.", "3 km in 18:02"
function testoSerie(s) {
  if (s.km) return String(s.km).replace('.', ',') + ' km' + (s.sec ? ' in ' + formattaCronometro(s.sec * 1000).replace(/^00:/, '') : '');
  if (s.reps !== null && s.reps !== undefined) return s.kg ? formattaKg(s.kg) + '×' + s.reps : s.reps + ' rip.';
  if (s.sec) return formattaCronometro(s.sec * 1000).replace(/^00:/, '');
  return '-';
}

// La riga in piu nello storico: "7 esercizi · 22 serie · 4,1 t · 118 bpm"
function sottotitoloHevy(a) {
  const parti = [];
  if (a.hevy) {
    const r = riassuntoHevy(a.hevy);
    parti.push(r.esercizi + (r.esercizi === 1 ? ' esercizio' : ' esercizi'), r.serie + ' serie');
    if (r.volume > 0) parti.push(formattaTonnellate(r.volume));
  }
  const att = attivitaSuuntoPer(a);
  if (att) parti.push('♥ ' + Math.round(att.fcMedia) + ' bpm');
  else if (a.hevy) parti.push('battito non trovato');
  return parti.join(' · ');
}

// ---------- Dettaglio di un allenamento ----------
const veloAllenamento = document.getElementById('velo-allenamento');
let allenamentoInDettaglio = null;

function apriDettaglioAllenamento(a) {
  allenamentoInDettaglio = a;
  document.getElementById('all-dett-titolo').textContent = a.nome;
  document.getElementById('all-dett-data').textContent =
    new Date(a.inizio).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }) +
    ', ' + formattaOra(a.inizio) + (a.fine ? ' - ' + formattaOra(a.fine) : '');

  const r = riassuntoHevy(a.hevy);
  const att = attivitaSuuntoPer(a);
  const voci = [
    ['Durata', formattaDurata(a.durataMs || 0)],
    ['Volume', r.volume > 0 ? formattaTonnellate(r.volume) : 'n/d'],
    ['FC media', att ? Math.round(att.fcMedia) + ' bpm' : 'n/d'],
    ['FC massima', att && att.fcMax ? Math.round(att.fcMax) + ' bpm' : 'n/d']
  ];
  const elValori = document.getElementById('all-dett-valori');
  elValori.innerHTML = '';
  voci.forEach(([nome, testo]) => {
    const box = document.createElement('div');
    box.className = 'dettaglio';
    const e = document.createElement('span');
    e.className = 'dettaglio-etichetta';
    e.textContent = nome;
    const v = document.createElement('span');
    v.className = 'dettaglio-valore';
    scriviValore(v, testo);
    box.append(e, v);
    elValori.append(box);
  });

  document.getElementById('all-dett-fc').textContent = att
    ? 'Battito dall’attività Suunto delle ' + formattaOra(att.inizio) + '.'
    : 'Nessuna attività Suunto trovata in questo orario.';

  const elEsercizi = document.getElementById('all-dett-esercizi');
  const titoloEs = document.getElementById('all-dett-esercizi-titolo');
  elEsercizi.innerHTML = '';
  const esercizi = a.hevy ? a.hevy.esercizi : [];
  titoloEs.hidden = esercizi.length === 0;
  titoloEs.textContent = 'Esercizi · ' + r.serie + ' serie';
  esercizi.forEach(es => {
    const riga = document.createElement('li');
    riga.className = 'esercizio';
    const nome = document.createElement('div');
    nome.className = 'esercizio-nome';
    nome.textContent = es.nome;
    if (es.serie.some(s => s.anomala)) {
      const tag = document.createElement('span');
      tag.className = 'esercizio-tag';
      tag.textContent = 'da controllare';
      nome.append(tag);
    }
    const serie = document.createElement('div');
    serie.className = 'esercizio-serie';
    serie.textContent = es.serie.map(testoSerie).join(' · ');
    riga.append(nome, serie);
    if (es.serie.some(s => s.anomala)) {
      const nota = document.createElement('div');
      nota.className = 'voce-sotto';
      nota.textContent = 'Peso fuori scala: escluso dal volume. Correggilo in Hevy e reimporta.';
      riga.append(nota);
    }
    elEsercizi.append(riga);
  });
  document.getElementById('all-dett-solo-routine').hidden = !!a.hevy;
  veloAllenamento.hidden = false;
}

function chiudiDettaglioAllenamento() {
  veloAllenamento.hidden = true;
}

document.getElementById('btn-all-chiudi').addEventListener('click', chiudiDettaglioAllenamento);
document.getElementById('btn-all-modifica').addEventListener('click', () => {
  chiudiDettaglioAllenamento();
  if (allenamentoInDettaglio) apriModifica(allenamentoInDettaglio);
});
veloAllenamento.addEventListener('click', evento => {
  if (evento.target === veloAllenamento) chiudiDettaglioAllenamento();
});

// ---------- Pulsante "Importa da Hevy" ----------
const campoFileHevy = document.getElementById('file-hevy');
const esitoHevy = document.getElementById('esito-hevy');

function mostraUltimaImportazioneHevy() {
  const ultima = leggiJSON(CHIAVE_IMPORT_HEVY, null);
  document.getElementById('ultima-hevy').textContent = ultima
    ? 'Ultima importazione: ' + formattaData(ultima.quando) + ', ' + ultima.allenamenti + ' allenamenti nel file.'
    : 'Esporta da Hevy: Profilo, Impostazioni, Export & Import Data, Export Workouts.';
}

document.getElementById('btn-importa-hevy').addEventListener('click', () => campoFileHevy.click());

campoFileHevy.addEventListener('change', async () => {
  const file = campoFileHevy.files[0];
  campoFileHevy.value = '';
  if (!file) return;
  try {
    const daHevy = allenamentiDaCSV(await file.text());
    const esito = importaAllenamentiHevy(daHevy);
    scriviJSON(CHIAVE_IMPORT_HEVY, { quando: new Date().toISOString(), allenamenti: daHevy.length });
    const testo = 'Importati ' + esito.nuovi + ' allenamenti nuovi, ' + esito.uniti +
      ' uniti a quelli di Routine, ' + esito.aggiornati + ' già presenti.';
    esitoHevy.textContent = testo;
    esitoHevy.classList.remove('esito-errore');
    registra('info', 'hevy', testo);
    mostraUltimaImportazioneHevy();
    aggiornaPalestra();
  } catch (errore) {
    esitoHevy.textContent = errore.message || 'File non leggibile.';
    esitoHevy.classList.add('esito-errore');
    registra('errore', 'hevy', 'Importazione da Hevy non riuscita: ' + (errore.message || 'file non leggibile'));
  }
});

mostraUltimaImportazioneHevy();

// Ridisegna lo storico ora che la parte Hevy e pronta
aggiornaPalestra();


// ===================================================
// Lavoro: annunci di oggi dal Radar e annunci salvati
// ===================================================
// Il Radar (sul PC, ogni mattina) scrive routine-dati/out/lavoro.json con i soli annunci
// del giorno. Il cuore salva un annuncio: Routine lo tiene nei Salvati e lo manda al PC
// in routine-dati/export/lavoro-salvati.json; alla run dopo il Radar lo segna "Da valutare"
// e lo elenca in out/lavoro.json in "salvatiRicevuti", cosi qui compare "sul PC".

const CHIAVE_LAVORO = 'lavoroOggi';
const CHIAVE_LAVORO_SALVATI = 'lavoroSalvati';
const CHIAVE_LAVORO_DA_INVIARE = 'lavoroSalvatiDaInviare';
const FILE_LAVORO = 'out/lavoro.json';
const FILE_LAVORO_SALVATI = 'export/lavoro-salvati.json';
const PAUSA_LAVORO_MS = 10 * 60 * 1000;
let ultimaLetturaLavoro = 0;
let invioSalvatiTimer = null;

function lavoroDiOggi() {
  const l = leggiJSON(CHIAVE_LAVORO, null);
  return l && l.perGiorno === giornoISO(new Date()) && Array.isArray(l.annunci) ? l : null;
}

// Accetta solo link web veri (l'annuncio si apre fuori dall'app)
function linkWeb(testo) {
  return /^https:\/\//.test(testo || '') ? testo : null;
}

function idAnnuncio(a) {
  return String(a.id || a.link || (a.azienda + '|' + a.ruolo)).slice(0, 200);
}

function iniziali(nome) {
  const parole = String(nome || '?').replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean);
  const scelte = parole.filter(p => !/^(group|spa|s\.?p\.?a|srl|gmbh|ltd|inc|sa|the|di|de)$/i.test(p));
  return (scelte.length >= 2 ? scelte[0][0] + scelte[1][0] + (scelte[2] ? scelte[2][0] : '') : (scelte[0] || parole[0] || '?').slice(0, 2))
    .toUpperCase().slice(0, 3);
}

// Logo: icona del sito dell'azienda; se non arriva restano le iniziali
function creaLogo(a) {
  const box = document.createElement('div');
  box.className = 'lavoro-logo';
  box.textContent = iniziali(a.azienda);
  let dominio = '';
  try { dominio = new URL(linkWeb(a.sito) || '').hostname; } catch { dominio = ''; }
  if (dominio) {
    const img = document.createElement('img');
    img.alt = '';
    img.loading = 'lazy';
    img.src = 'https://www.google.com/s2/favicons?sz=64&domain=' + encodeURIComponent(dominio);
    // L'icona generica di Google e 16 px: in quel caso meglio le iniziali
    img.addEventListener('load', () => {
      if (img.naturalWidth >= 32) { box.textContent = ''; box.append(img); box.classList.add('con-immagine'); }
    });
    img.addEventListener('error', () => {});
  }
  return box;
}

function leggiSalvati() {
  return leggiJSON(CHIAVE_LAVORO_SALVATI, []);
}

function eSalvato(id) {
  return leggiSalvati().some(s => s.id === id);
}

function creaCuore(a, dopo) {
  const id = idAnnuncio(a);
  const pulsante = document.createElement('button');
  pulsante.type = 'button';
  pulsante.className = 'lavoro-cuore' + (eSalvato(id) ? ' salvato' : '');
  pulsante.setAttribute('aria-label', eSalvato(id) ? 'Togli dai salvati' : 'Salva annuncio');
  pulsante.innerHTML = '<svg class="ico"><use href="#i-cuore"/></svg>';
  pulsante.addEventListener('click', evento => {
    evento.preventDefault();
    evento.stopPropagation();
    cambiaSalvato(a);
    if (dopo) dopo();
  });
  return pulsante;
}

function cambiaSalvato(a) {
  const id = idAnnuncio(a);
  let salvati = leggiSalvati();
  if (salvati.some(s => s.id === id)) {
    salvati = salvati.filter(s => s.id !== id);
  } else {
    salvati.unshift({
      id, ruolo: a.ruolo || '', azienda: a.azienda || '', citta: a.citta || '', paese: a.paese || '',
      sito: a.sito || '', link: a.link || '', match: a.match ?? null,
      salvatoIl: new Date().toISOString(), sulPC: false
    });
  }
  scriviJSON(CHIAVE_LAVORO_SALVATI, salvati);
  localStorage.setItem(CHIAVE_LAVORO_DA_INVIARE, '1');
  mostraLavoro();
  // Piu tocchi di fila partono in un solo invio
  clearTimeout(invioSalvatiTimer);
  invioSalvatiTimer = setTimeout(inviaSalvati, 1500);
}

// Scrive l'elenco dei salvati in routine-dati (se manca la rete riprova al rientro)
async function inviaSalvati() {
  if (!localStorage.getItem(CHIAVE_LAVORO_DA_INVIARE) || !configurazioneGitHub()) return;
  const salvati = leggiSalvati().map(({ sulPC, ...resto }) => resto);
  const corpo = JSON.stringify({ versione: 1, aggiornato: new Date().toISOString(), salvati }, null, 1);
  try {
    const attuale = await chiamaGitHub('/contents/' + FILE_LAVORO_SALVATI, { cache: 'no-store' });
    const byte = new TextEncoder().encode(corpo);
    let binario = '';
    byte.forEach(b => { binario += String.fromCharCode(b); });
    const scritto = await chiamaGitHub('/contents/' + FILE_LAVORO_SALVATI, {
      method: 'PUT',
      body: JSON.stringify({
        message: 'routine: annunci salvati (' + salvati.length + ')',
        content: btoa(binario),
        ...(attuale && attuale.sha ? { sha: attuale.sha } : {})
      })
    });
    // Un 404 qui vuol dire che la chiave non arriva al repository: gli annunci restano da inviare
    if (!scritto) throw new Error(ERRORE_REPO_NON_TROVATO);
    localStorage.removeItem(CHIAVE_LAVORO_DA_INVIARE);
  } catch (errore) {
    registra('errore', 'lavoro', 'Annunci salvati non inviati: ' + (errore.message || 'errore sconosciuto'));
  }
}

async function leggiLavoro() {
  if (!configurazioneGitHub()) return;
  if (Date.now() - ultimaLetturaLavoro < PAUSA_LAVORO_MS && lavoroDiOggi()) return;
  try {
    const dati = await chiamaGitHub('/contents/' + FILE_LAVORO, { cache: 'no-store' });
    ultimaLetturaLavoro = Date.now();
    if (!dati || !dati.content) return;
    const l = JSON.parse(daBase64(dati.content));
    if (!l || typeof l !== 'object') return;
    scriviJSON(CHIAVE_LAVORO, l);
    // Il Radar conferma quali salvati ha segnato sul PC
    const ricevuti = new Set(Array.isArray(l.salvatiRicevuti) ? l.salvatiRicevuti : []);
    if (ricevuti.size) {
      const salvati = leggiSalvati();
      salvati.forEach(s => { if (ricevuti.has(s.id)) s.sulPC = true; });
      scriviJSON(CHIAVE_LAVORO_SALVATI, salvati);
    }
    mostraLavoro();
  } catch (errore) {
    registra('errore', 'lavoro', 'Annunci di oggi non letti: ' + (errore.message || 'errore sconosciuto'));
  }
}

function creaRigaAnnuncio(a, sotto, destra, dopoCuore) {
  const link = linkWeb(a.link);
  const riga = document.createElement(link ? 'a' : 'div');
  riga.className = 'lavoro-riga';
  if (link) { riga.href = link; riga.target = '_blank'; riga.rel = 'noopener'; }
  const centro = document.createElement('div');
  centro.className = 'voce-centro';
  const titolo = document.createElement('div');
  titolo.className = 'voce-titolo';
  titolo.textContent = a.ruolo || 'Annuncio';
  const sottoEl = document.createElement('div');
  sottoEl.className = 'voce-sotto';
  sottoEl.textContent = sotto;
  centro.append(titolo, sottoEl);
  riga.append(creaLogo(a), centro);
  if (destra) riga.append(destra);
  riga.append(creaCuore(a, dopoCuore));
  return riga;
}

function luogo(a) {
  return [a.citta, a.paese].filter(testoValido).join(', ');
}

function mostraLavoro() {
  const l = lavoroDiOggi();
  const annunci = l ? l.annunci.filter(a => a && testoValido(a.ruolo)) : [];
  annunci.sort((x, y) => (Number(y.match) || 0) - (Number(x.match) || 0));
  const salvati = leggiSalvati();
  const card = document.getElementById('lavoro-card');
  card.hidden = annunci.length === 0 && salvati.length === 0 && !l;

  document.getElementById('lavoro-numero').textContent = annunci.length ? 'Annunci di oggi · ' + annunci.length : 'Annunci di oggi';
  document.getElementById('lavoro-ora').textContent = l && l.generato ? 'Radar ' + formattaOra(l.generato) : '';
  const elenco = document.getElementById('lavoro-elenco');
  elenco.innerHTML = '';
  annunci.forEach(a => {
    const sotto = [a.azienda, luogo(a)].filter(testoValido).join(' · ') + (a.startup ? ' · startup' : '');
    let destra = null;
    if (Number.isFinite(Number(a.match)) && a.match !== null && a.match !== '') {
      destra = document.createElement('span');
      destra.className = 'lavoro-match';
      scriviValore(destra, Math.round(Number(a.match)) + ' %');
    }
    elenco.append(creaRigaAnnuncio(a, sotto, destra));
  });
  const vuoto = document.getElementById('lavoro-vuoto');
  vuoto.hidden = annunci.length > 0;
  vuoto.textContent = l
    ? 'Nessun annuncio nuovo oggi.'
    : 'Il Radar non ha ancora pubblicato gli annunci di oggi (passa alle 9:50, a PC acceso).';

  const pulsanteSalvati = document.getElementById('btn-lavoro-salvati');
  pulsanteSalvati.hidden = salvati.length === 0;
  document.getElementById('lavoro-salvati-numero').textContent = 'Salvati · ' + salvati.length;
  if (!veloSalvati.hidden) mostraSalvati();
}

// ---------- Pannello dei salvati ----------
const veloSalvati = document.getElementById('velo-salvati');

function quandoSalvato(iso) {
  const giorni = Math.round((new Date(giornoISO(new Date())) - new Date(giornoISO(new Date(iso)))) / 86400000);
  if (giorni <= 0) return 'salvato oggi';
  if (giorni === 1) return 'salvato ieri';
  return 'salvato ' + giorni + ' giorni fa';
}

function mostraSalvati() {
  const salvati = leggiSalvati();
  const elenco = document.getElementById('salvati-elenco');
  elenco.innerHTML = '';
  salvati.forEach(s => {
    const sotto = [s.azienda, s.citta, quandoSalvato(s.salvatoIl)].filter(testoValido).join(' · ');
    const stato = document.createElement('span');
    stato.className = 'lavoro-stato' + (s.sulPC ? ' sul-pc' : '');
    stato.textContent = s.sulPC ? 'sul PC' : 'in attesa';
    elenco.append(creaRigaAnnuncio(s, sotto, stato, () => mostraSalvati()));
  });
  document.getElementById('salvati-vuoto').hidden = salvati.length > 0;
}

document.getElementById('btn-lavoro-salvati').addEventListener('click', () => {
  mostraSalvati();
  veloSalvati.hidden = false;
});
document.getElementById('btn-salvati-chiudi').addEventListener('click', () => { veloSalvati.hidden = true; });
veloSalvati.addEventListener('click', evento => {
  if (evento.target === veloSalvati) veloSalvati.hidden = true;
});

mostraLavoro();
leggiLavoro();
inviaSalvati();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  leggiLavoro();
  inviaSalvati();
  mostraLavoro();
});


// ===================================================
// Pesca: indice per spigola e serra in tre spot sul mare
// ===================================================
// Marea: tavole astronomiche del Comune di Venezia (estremi in dati/maree-venezia.json,
// curva tra un estremo e l'altro a coseno). Meteo e mare: Open-Meteo dal vivo.
// Sole e luna: calcolati qui. MOSE: dal riepilogo mattutino (campo "mose").
// L'indice e una media pesata di fattori 0-1, per ogni quarto d'ora, da tarare con il diario.

const SPOT_PESCA = [
  { id: 'sabbioni', nome: 'Punta Sabbioni', breve: 'Punta Sabbioni', lat: 45.437, lon: 12.421,
    serie: 'puntaSalute', ritardoMin: -49, marea: 'Lido Diga Sud', mose: true, costa: false, foce: false },
  { id: 'jesolo', nome: 'Faro di Jesolo', breve: 'Faro Jesolo', lat: 45.483, lon: 12.581,
    serie: 'piattaforma', ritardoMin: 0, marea: 'Piattaforma CNR', mose: false, costa: true, foce: false },
  { id: 'cortellazzo', nome: 'Cortellazzo', breve: 'Cortellazzo', lat: 45.535, lon: 12.728,
    serie: 'piattaforma', ritardoMin: 0, marea: 'Piattaforma CNR', mose: false, costa: true, foce: true }
];
const CHIAVE_SPOT_PESCA = 'spotPesca';
const CHIAVE_SPECIE_PESCA = 'speciePesca';
const CHIAVE_METEO_PESCA = 'meteoPesca';
const CHIAVE_DIARIO_PESCA = 'diarioPesca';
const PAUSA_METEO_PESCA_MS = 30 * 60 * 1000;
const QUARTO_MS = 15 * 60000;
const ORA_MS = 3600000;
const SOGLIA_FINESTRA = 65;
// Pesi iniziali (dal report di ricerca): solidi luce e temperatura, da tarare marea, pressione, luna
const PESI_PESCA = {
  spigola: { marea: 30, luce: 20, mare: 15, vento: 10, pressione: 10, temp: 10, luna: 5 },
  serra: { luce: 25, marea: 20, mare: 20, foraggio: 15, vento: 10, pressione: 5, luna: 5 }
};
// Temperatura tipica del mare in Alto Adriatico, se Open-Meteo non la da
const SST_MESE = [10, 9, 10, 13, 18, 23, 26, 26, 23, 19, 15, 12];
const NOMI_VENTO = [
  [22.5, 'N', 'tramontana'], [67.5, 'NE', 'bora'], [112.5, 'E', 'levante'], [157.5, 'SE', 'scirocco'],
  [202.5, 'S', 'ostro'], [247.5, 'SW', 'libeccio'], [292.5, 'W', 'ponente'], [337.5, 'NW', 'maestrale'], [360, 'N', 'tramontana']
];

let mareeVenezia = null;
let spotPesca = localStorage.getItem(CHIAVE_SPOT_PESCA) || 'sabbioni';
let speciePesca = localStorage.getItem(CHIAVE_SPECIE_PESCA) || 'spigola';
let uscitaInModifica = null;

function spotDaId(id) {
  return SPOT_PESCA.find(s => s.id === id) || SPOT_PESCA[0];
}

function numIt(n, decimali = 1) {
  return Number(n).toFixed(decimali).replace('.', ',');
}

function conSegno(n, decimali = 0) {
  return (n > 0 ? '+' : '') + numIt(n, decimali);
}

// ---------- Marea ----------
async function caricaMaree() {
  if (mareeVenezia) return mareeVenezia;
  try {
    const r = await fetch('dati/maree-venezia.json');
    if (!r.ok) throw new Error('file non trovato');
    mareeVenezia = await r.json();
  } catch (errore) {
    registra('errore', 'pesca', 'Tavole di marea non caricate: ' + (errore.message || 'errore'));
  }
  return mareeVenezia;
}

const cacheEstremi = {};
function estremiSpot(spot) {
  if (cacheEstremi[spot.id]) return cacheEstremi[spot.id];
  const serie = mareeVenezia && mareeVenezia[spot.serie];
  if (!Array.isArray(serie)) return [];
  cacheEstremi[spot.id] = serie.map(([minuti, cm]) => ({ t: (minuti + spot.ritardoMin) * 60000, h: cm }));
  return cacheEstremi[spot.id];
}

// Livello e velocita (cm/h) a un istante, interpolando a coseno tra due estremi
function mareaIn(estremi, t) {
  let lo = 0, hi = estremi.length - 1;
  if (hi < 1 || t < estremi[0].t || t >= estremi[hi].t) return null;
  while (hi - lo > 1) {
    const mezzo = (lo + hi) >> 1;
    if (estremi[mezzo].t <= t) lo = mezzo; else hi = mezzo;
  }
  const a = estremi[lo], b = estremi[hi];
  const durata = b.t - a.t;
  const x = (t - a.t) / durata;
  return {
    h: a.h + (b.h - a.h) * (1 - Math.cos(Math.PI * x)) / 2,
    v: (b.h - a.h) * Math.PI / 2 * Math.sin(Math.PI * x) / (durata / ORA_MS),
    montante: b.h > a.h, daPrima: t - a.t, aDopo: b.t - t, prima: a, dopo: b
  };
}

// Velocita "forte" di riferimento: 90 percentile su un mese attorno al giorno
function velocitaRiferimento(estremi, t) {
  const valori = [];
  for (let s = t - 15 * 864e5; s < t + 15 * 864e5; s += QUARTO_MS) {
    const m = mareaIn(estremi, s);
    if (m) valori.push(Math.abs(m.v));
  }
  valori.sort((a, b) => a - b);
  return valori.length ? Math.max(5, valori[Math.floor(valori.length * 0.9)]) : 20;
}

// ---------- Sole e luna ----------
function altezzaSole(t, lat, lon) {
  const d = t / 864e5 - 10957.5; // giorni dal 1 gennaio 2000, 12:00 UTC
  const rad = Math.PI / 180;
  const g = (357.529 + 0.98560028 * d) * rad;
  const q = 280.459 + 0.98564736 * d;
  const l = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * rad;
  const e = (23.439 - 0.00000036 * d) * rad;
  const dec = Math.asin(Math.sin(e) * Math.sin(l));
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l));
  const gmst = ((18.697374558 + 24.06570982441908 * d) % 24 + 24) % 24;
  const h = (gmst * 15 + lon) * rad - ra;
  const la = lat * rad;
  return Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(h)) / rad;
}

const cacheSole = {};
function soleDelGiorno(t, spot) {
  const inizio = new Date(t); inizio.setHours(0, 0, 0, 0);
  const chiave = spot.id + inizio.getTime();
  if (cacheSole[chiave]) return cacheSole[chiave];
  let alba = null, tramonto = null, prec = altezzaSole(inizio.getTime(), spot.lat, spot.lon);
  for (let s = inizio.getTime() + 120000; s <= inizio.getTime() + 864e5; s += 120000) {
    const a = altezzaSole(s, spot.lat, spot.lon);
    if (prec < -0.833 && a >= -0.833 && alba === null) alba = s;
    if (prec >= -0.833 && a < -0.833) tramonto = s;
    prec = a;
  }
  cacheSole[chiave] = { alba, tramonto };
  return cacheSole[chiave];
}

function lunaIn(t) {
  const periodo = 29.530588853;
  const riferimento = Date.UTC(2000, 0, 6, 18, 14) / 864e5;
  const eta = ((t / 864e5 - riferimento) % periodo + periodo) % periodo;
  return { illuminata: (1 - Math.cos(2 * Math.PI * eta / periodo)) / 2, crescente: eta < periodo / 2 };
}

// ---------- Meteo e mare (Open-Meteo) ----------
async function meteoSpot(spot, forza) {
  const cache = leggiJSON(CHIAVE_METEO_PESCA, {});
  const vecchio = cache[spot.id];
  if (!forza && vecchio && Date.now() - vecchio.quando < PAUSA_METEO_PESCA_MS) return vecchio;
  if (!navigator.onLine) return vecchio || null;
  try {
    const base = 'latitude=' + spot.lat + '&longitude=' + spot.lon + '&timeformat=unixtime&timezone=GMT';
    const [m, s] = await Promise.all([
      fetch('https://api.open-meteo.com/v1/forecast?' + base +
        '&hourly=pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,cloud_cover,precipitation&past_days=3&forecast_days=3')
        .then(r => { if (!r.ok) throw new Error('meteo ' + r.status); return r.json(); }),
      fetch('https://marine-api.open-meteo.com/v1/marine?' + base +
        '&hourly=wave_height,sea_surface_temperature&past_days=1&forecast_days=3&cell_selection=sea')
        .then(r => (r.ok ? r.json() : null)).catch(() => null)
    ]);
    const o = m.hourly;
    const voce = {
      quando: Date.now(), ore: o.time.map(x => x * 1000), pressione: o.pressure_msl, vento: o.wind_speed_10m,
      dirVento: o.wind_direction_10m, raffiche: o.wind_gusts_10m, nuvole: o.cloud_cover, pioggia: o.precipitation,
      mare: s && s.hourly ? { ore: s.hourly.time.map(x => x * 1000), onda: s.hourly.wave_height, sst: s.hourly.sea_surface_temperature } : null
    };
    cache[spot.id] = voce;
    scriviJSON(CHIAVE_METEO_PESCA, cache);
    return voce;
  } catch (errore) {
    registra('errore', 'pesca', 'Meteo per la pesca non scaricato: ' + (errore.message || 'errore sconosciuto'));
    return vecchio || null;
  }
}

// Valore orario interpolato all'istante t (null se fuori dai dati)
function valoreA(ore, valori, t) {
  if (!ore || !valori || ore.length < 2 || t < ore[0] || t > ore[ore.length - 1]) return null;
  const i = Math.min(ore.length - 2, Math.floor((t - ore[0]) / ORA_MS));
  const a = valori[i], b = valori[i + 1];
  if (a == null) return b ?? null;
  if (b == null) return a;
  return a + (b - a) * Math.max(0, Math.min(1, (t - ore[i]) / ORA_MS));
}

function pioggia72(meteo, t) {
  if (!meteo) return null;
  let somma = 0, trovate = 0;
  meteo.ore.forEach((o, i) => {
    if (o <= t && o > t - 72 * ORA_MS && meteo.pioggia[i] != null) { somma += meteo.pioggia[i]; trovate += 1; }
  });
  return trovate ? somma : null;
}

// ---------- MOSE (dal riepilogo mattutino) ----------
function chiusureMose() {
  const r = leggiJSON(CHIAVE_RIEPILOGO, null);
  if (!r || !Array.isArray(r.mose) || !r.generato || Date.now() - new Date(r.generato) > 3 * 864e5) return [];
  return r.mose.filter(c => c && c.inizio && (!Array.isArray(c.bocche) || c.bocche.some(b => /lido|treporti/i.test(b))))
    .map(c => {
      const inizio = new Date(c.inizio).getTime();
      return { inizio, fine: c.fine ? new Date(c.fine).getTime() : inizio + 5 * ORA_MS };
    })
    .filter(c => isFinite(c.inizio));
}

function moseChiusoIn(t, chiusure) {
  return chiusure.some(c => t >= c.inizio && t <= c.fine);
}

// ---------- Fattori e indice ----------
function mangianzeRecenti(t) {
  return leggiJSON(CHIAVE_DIARIO_PESCA, []).some(u => u.mangianze && t - new Date(u.inizio) < 2 * 864e5 && t >= new Date(u.inizio));
}

function nomeVento(gradi) {
  const voce = NOMI_VENTO.find(([limite]) => gradi < limite) || NOMI_VENTO[0];
  return { sigla: voce[1], nome: voce[2] };
}

function fattoriPesca(spot, t, ctx) {
  const f = { spigola: {}, serra: {} };
  const info = {};
  const met = ctx.meteo;
  const mare = met && met.mare;

  // Marea: forza della corrente (70%) e fase preferita dello spot (30%)
  const m = mareaIn(ctx.estremi, t);
  info.marea = m;
  if (m) {
    const forza = Math.min(1, Math.abs(m.v) / ctx.vRif);
    const stanca = m.daPrima < 30 * 60000 || m.aDopo < 30 * 60000;
    let fase;
    if (stanca) fase = 0.2;
    else if (spot.foce) fase = m.montante ? 0.5 : 1;
    else fase = (m.montante && m.aDopo <= 2 * ORA_MS) || (!m.montante && m.daPrima <= 2 * ORA_MS) ? 1 : 0.6;
    info.forza = forza; info.stanca = stanca;
    f.spigola.marea = f.serra.marea = 0.7 * forza + 0.3 * fase;
  } else {
    f.spigola.marea = f.serra.marea = 0.5;
  }

  // Luce: alba e tramonto, notte, giorno (meglio se coperto)
  const sole = soleDelGiorno(t, spot);
  const altezza = altezzaSole(t, spot.lat, spot.lon);
  const nuvole = met ? valoreA(met.ore, met.nuvole, t) : null;
  const vicinoA = [sole.alba, sole.tramonto].filter(x => x !== null).map(x => Math.abs(t - x));
  info.crepuscolo = vicinoA.length && Math.min(...vicinoA) <= ORA_MS;
  info.notte = altezza < -6;
  info.sole = sole; info.nuvole = nuvole;
  f.spigola.luce = f.serra.luce = info.crepuscolo ? 1 : info.notte ? 0.7 : altezza < 0 ? 0.85 : (nuvole !== null && nuvole > 70 ? 0.6 : 0.4);

  // Mare: la spigola ama la scaduta, il serra il mare calmo
  const hs = mare ? valoreA(mare.ore, mare.onda, t) : null;
  const hs6 = mare ? valoreA(mare.ore, mare.onda, t - 6 * ORA_MS) : null;
  info.hs = hs; info.hsCalo = hs !== null && hs6 !== null ? hs - hs6 : null;
  if (hs === null) {
    f.spigola.mare = 0.6; f.serra.mare = 0.6;
  } else {
    const inCalo = info.hsCalo !== null && info.hsCalo <= -0.05;
    const inAumento = info.hsCalo !== null && info.hsCalo >= 0.1;
    if (hs > 1.5 && inAumento) f.spigola.mare = 0.2;
    else if (hs > 1.2) f.spigola.mare = 0.5;
    else if (hs >= 0.4) f.spigola.mare = inCalo ? 1 : 0.7;
    else if (hs >= 0.25) f.spigola.mare = 0.55;
    else f.spigola.mare = 0.4;
    f.serra.mare = hs <= 0.5 ? 1 : Math.max(0, 1 - (hs - 0.5));
  }
  if (spot.id === 'sabbioni' && hs !== null) {
    // In bocca di porto l'onda arriva smorzata: conta meno
    f.spigola.mare = 0.5 * f.spigola.mare + 0.35;
  }

  // Vento
  const vento = met ? valoreA(met.ore, met.vento, t) : null;
  const dir = met ? valoreA(met.ore, met.dirVento, t) : null;
  info.vento = vento; info.dirVento = dir;
  if (vento === null) {
    f.spigola.vento = f.serra.vento = 0.6;
  } else {
    const daMare = dir !== null && dir >= 80 && dir <= 200; // levante, scirocco, ostro sul litorale
    const daTerra = dir !== null && (dir <= 70 || dir >= 300); // bora e tramontana
    if (spot.costa) {
      if (vento > 35) f.spigola.vento = 0.3;
      else if (daMare && vento >= 10) f.spigola.vento = 0.9;
      else if (daTerra && vento > 25) f.spigola.vento = 0.4;
      else if (vento < 10) f.spigola.vento = 0.6;
      else f.spigola.vento = 0.7;
    } else {
      f.spigola.vento = vento < 20 ? 1 : vento <= 35 ? 0.6 : 0.2;
    }
    f.serra.vento = vento < 15 ? 1 : vento <= 30 ? 0.6 : 0.2;
  }

  // Pressione: conta la tendenza (calo prima del peggioramento)
  const p = met ? valoreA(met.ore, met.pressione, t) : null;
  const p3 = met ? valoreA(met.ore, met.pressione, t - 3 * ORA_MS) : null;
  const p24 = met ? valoreA(met.ore, met.pressione, t - 24 * ORA_MS) : null;
  info.pressione = p;
  info.d3 = p !== null && p3 !== null ? p - p3 : null;
  info.d24 = p !== null && p24 !== null ? p - p24 : null;
  let fp = 0.6;
  if (info.d3 !== null) {
    if (info.d3 <= -1 && info.d3 >= -4) fp = 1;
    else if (info.d3 < -4) fp = 0.7;
    else if (info.d3 > 2 || (info.d24 !== null && info.d24 > 8)) fp = 0.3;
    else if (Math.abs(info.d3) < 1) fp = 0.6;
    else fp = 0.5;
  }
  f.spigola.pressione = f.serra.pressione = fp;

  // Temperatura dell'acqua
  let sst = mare ? valoreA(mare.ore, mare.sst, t) : null;
  info.sstStimata = sst === null;
  if (sst === null) sst = SST_MESE[new Date(t).getMonth()];
  info.sst = sst;
  f.spigola.temp = sst >= 12 && sst <= 24 ? 1 : (sst >= 10 && sst <= 26 ? 0.7 : 0.4);

  // Luna: per la spigola conta di notte (meglio buio o coperto)
  const luna = lunaIn(t);
  info.luna = luna;
  if (!info.notte) f.spigola.luna = 1;
  else if (luna.illuminata < 0.3 || (nuvole !== null && nuvole > 70)) f.spigola.luna = 1;
  else if (luna.illuminata > 0.7 && (nuvole === null || nuvole < 30)) f.spigola.luna = 0.6;
  else f.spigola.luna = 0.8;
  f.serra.luna = 1;

  // Pesce foraggio: lo dice solo il diario
  info.mangianze = ctx.mangianze;
  f.serra.foraggio = ctx.mangianze ? 1 : 0.5;

  // Moltiplicatori: stagione, MOSE, sicurezza, piena del Piave
  const mese = new Date(t).getMonth();
  let mSpigola = (mese === 11 || mese <= 2) ? 1.1 : 1; // inverno: spigole grandi vicino a bocche e dighe
  let mSerra = sst < 15 ? 0.1 : sst < 20 ? 0.1 + 0.9 * (sst - 15) / 5 : 1;
  const raffiche = met ? valoreA(met.ore, met.raffiche, t) : null;
  info.mose = spot.mose && moseChiusoIn(t, ctx.mose);
  if (info.mose || (hs !== null && hs > 2.2) || (raffiche !== null && raffiche > 60)) { mSpigola = 0; mSerra = 0; }
  if (spot.foce) {
    const pioggia = pioggia72(met, t);
    info.pioggia72 = pioggia;
    if (pioggia !== null && pioggia > 50) { mSpigola *= 0.4; mSerra *= 0.6; }
    else if (pioggia !== null && pioggia > 15) { mSpigola *= 1.05; mSerra *= 0.8; }
  }
  return { f, info, molt: { spigola: mSpigola, serra: mSerra } };
}

function indiceDa(fattori, specie) {
  const pesi = PESI_PESCA[specie];
  let somma = 0, totale = 0;
  Object.entries(pesi).forEach(([nome, peso]) => {
    somma += peso * (fattori.f[specie][nome] ?? 0.5);
    totale += peso;
  });
  // Media pesata riscalata: 0,3 (tutto contro) vale 0, 0,9 (quasi tutto a favore) vale 100,
  // cosi le giornate qualunque stanno attorno a 40-50 e le finestre buone si distinguono
  const media = somma / totale;
  return Math.max(0, Math.min(100, Math.round(100 * fattori.molt[specie] * (media - 0.3) / 0.6)));
}

// Calcolo per tre giorni (da oggi), ogni quarto d'ora, con media mobile di un'ora
function calcolaPesca(spot, meteo) {
  const estremi = estremiSpot(spot);
  const oggi = new Date(); oggi.setHours(0, 0, 0, 0);
  const inizio = oggi.getTime();
  const ctx = {
    estremi, meteo, mose: chiusureMose(), mangianze: mangianzeRecenti(Date.now()),
    vRif: velocitaRiferimento(estremi, Date.now())
  };
  const punti = [];
  for (let t = inizio; t < inizio + 3 * 864e5; t += QUARTO_MS) {
    const fattori = fattoriPesca(spot, t, ctx);
    punti.push({ t, fattori, grezzo: { spigola: indiceDa(fattori, 'spigola'), serra: indiceDa(fattori, 'serra') } });
  }
  punti.forEach((p, i) => {
    p.indice = {};
    ['spigola', 'serra'].forEach(sp => {
      const vicini = punti.slice(Math.max(0, i - 2), i + 3).map(q => q.grezzo[sp]);
      p.indice[sp] = Math.round(vicini.reduce((a, b) => a + b, 0) / vicini.length);
    });
  });
  return { spot, inizio, punti, ctx };
}

// Finestre sopra soglia in un giorno, ordinate per "area"; se nessuna, il picco
function finestreGiorno(calcolo, giorno, specie) {
  const da = calcolo.inizio + giorno * 864e5, a = da + 864e5;
  const punti = calcolo.punti.filter(p => p.t >= da && p.t < a);
  const finestre = [];
  let corrente = null;
  punti.forEach(p => {
    if (p.indice[specie] >= SOGLIA_FINESTRA) {
      if (!corrente) corrente = { inizio: p.t, fine: p.t + QUARTO_MS, area: 0, max: 0, tMax: p.t };
      corrente.fine = p.t + QUARTO_MS;
      corrente.area += p.indice[specie];
      if (p.indice[specie] > corrente.max) { corrente.max = p.indice[specie]; corrente.tMax = p.t; }
    } else if (corrente) { finestre.push(corrente); corrente = null; }
  });
  if (corrente) finestre.push(corrente);
  finestre.sort((x, y) => y.area - x.area);
  const picco = punti.reduce((m, p) => (!m || p.indice[specie] > m.indice[specie] ? p : m), null);
  return { finestre, picco, punti };
}

function testoFinestra(f) {
  return formattaOra(new Date(f.inizio).toISOString()) + '-' + formattaOra(new Date(f.fine).toISOString());
}

// ---------- Disegno ----------
function segnoFattore(valore) {
  return valore >= 0.85 ? '++' : valore >= 0.65 ? '+' : valore >= 0.45 ? '=' : '-';
}

function descriviFattore(nome, specie, punto, spot) {
  const info = punto.fattori.info;
  switch (nome) {
    case 'marea': {
      const m = info.marea;
      if (!m) return 'Marea non disponibile';
      if (info.stanca) return 'Stanca di marea';
      const forza = info.forza >= 0.7 ? 'Corrente forte' : info.forza >= 0.4 ? 'Corrente media' : 'Corrente debole';
      return forza + ', ' + (m.montante ? 'montante' : 'calante') + (spot.foce && !m.montante ? ' alla foce' : '');
    }
    case 'luce': {
      if (info.crepuscolo) {
        const vicinoAlba = info.sole.alba !== null && Math.abs(punto.t - info.sole.alba) <= ORA_MS;
        const quando = vicinoAlba ? info.sole.alba : info.sole.tramonto;
        return (vicinoAlba ? 'Alba ' : 'Tramonto ') + formattaOra(new Date(quando).toISOString());
      }
      if (info.notte) return 'Notte';
      return 'Pieno giorno' + (info.nuvole !== null && info.nuvole > 70 ? ', coperto' : '');
    }
    case 'mare':
      if (info.hs === null) return 'Onda non disponibile';
      if (specie === 'serra') return (info.hs <= 0.5 ? 'Mare calmo, ' : 'Mare mosso, ') + numIt(info.hs) + ' m';
      return (info.hs >= 0.4 && info.hsCalo !== null && info.hsCalo <= -0.05 ? 'Mare in scaduta, ' : info.hs < 0.25 ? 'Mare piatto, ' : 'Onda ') +
        numIt(info.hs) + ' m' + (info.hsCalo !== null && info.hsCalo <= -0.05 ? ' in calo' : '');
    case 'vento': {
      if (info.vento === null) return 'Vento non disponibile';
      const nv = info.dirVento !== null ? nomeVento(info.dirVento) : null;
      return Math.round(info.vento) + ' km/h' + (nv ? ' da ' + nv.sigla + ' (' + nv.nome + ')' : '');
    }
    case 'pressione':
      if (info.d3 === null) return 'Pressione non disponibile';
      return 'Pressione ' + (info.d3 <= -1 ? 'in calo' : info.d3 >= 1 ? 'in rialzo' : 'stabile') + ', ' + conSegno(info.d3, 1) + ' in 3 h';
    case 'temp':
      return 'Acqua ' + numIt(info.sst) + ' °C' + (info.sstStimata ? ' (stimata)' : '');
    case 'luna':
      return 'Luna ' + Math.round(info.luna.illuminata * 100) + ' %' + (info.notte ? '' : ', di giorno non conta');
    case 'foraggio':
      return info.mangianze ? 'Mangianze segnate di recente' : 'Nessuna mangianza segnata';
    default:
      return nome;
  }
}

function disegnaGraficoMarea(calcolo, specie) {
  const contenitore = document.getElementById('pesca-grafico');
  const w = 318, h = 132, alto = 8, basso = 104;
  const da = calcolo.inizio, a = da + 864e5;
  const punti = calcolo.punti.filter(p => p.t >= da && p.t <= a && p.fattori.info.marea);
  if (punti.length < 2) {
    contenitore.innerHTML = '<p class="testo-sec">Tavole di marea non disponibili per oggi.</p>';
    return;
  }
  const livelli = punti.map(p => p.fattori.info.marea.h);
  const min = Math.min(...livelli) - 8, max = Math.max(...livelli) + 8;
  const x = t => ((t - da) / 864e5) * w;
  const y = v => alto + (max - v) / (max - min) * (basso - alto);
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
  svg.setAttribute('class', 'pesca-svg');
  const el = (tag, attr) => { const e = document.createElementNS(ns, tag); Object.entries(attr).forEach(([k, v]) => e.setAttribute(k, v)); svg.append(e); return e; };

  finestreGiorno(calcolo, 0, specie).finestre.forEach(f => {
    el('rect', { x: x(f.inizio), y: alto - 4, width: Math.max(2, x(f.fine) - x(f.inizio)), height: basso - alto + 8, rx: 3, class: 'pesca-finestra' });
  });
  el('line', { x1: 0, x2: w, y1: y(0), y2: y(0), class: 'pesca-zero' });
  el('path', { d: punti.map((p, i) => (i ? 'L' : 'M') + x(p.t).toFixed(1) + ',' + y(p.fattori.info.marea.h).toFixed(1)).join(' '), class: 'pesca-curva' });

  const adesso = Date.now();
  if (adesso >= da && adesso <= a) {
    const m = mareaIn(calcolo.ctx.estremi, adesso);
    el('line', { x1: x(adesso), x2: x(adesso), y1: 2, y2: basso + 4, class: 'pesca-adesso' });
    if (m) el('circle', { cx: x(adesso), cy: y(m.h), r: 3.5, class: 'pesca-punto' });
  }
  let ultimaX = -100;
  calcolo.ctx.estremi.filter(e => e.t >= da && e.t < a).forEach(e => {
    // Due estremi vicini (marea di quadratura) non si scrivono uno sopra l'altro
    if (x(e.t) - ultimaX < 58) return;
    ultimaX = x(e.t);
    const testo = el('text', { x: Math.min(w - 26, Math.max(26, x(e.t))), y: e.h > (max + min) / 2 ? y(e.h) - 6 : y(e.h) + 13, class: 'pesca-etichetta' });
    testo.textContent = formattaOra(new Date(e.t).toISOString()) + ' ' + conSegno(e.h);
  });
  [0, 6, 12, 18, 24].forEach(ora => {
    const testo = el('text', { x: Math.min(w - 8, Math.max(8, ora / 24 * w)), y: h - 2, class: 'pesca-asse' });
    testo.textContent = String(ora).padStart(2, '0');
  });
  contenitore.innerHTML = '';
  contenitore.append(svg);
}

function escursioneTesto(calcolo) {
  const da = calcolo.inizio, a = da + 864e5;
  const oggi = calcolo.ctx.estremi.filter(e => e.t >= da && e.t < a).map(e => e.h);
  if (oggi.length < 2) return '';
  const escursione = Math.max(...oggi) - Math.min(...oggi);
  return 'Escursione ' + escursione + ' cm: ' + (escursione >= 90 ? 'ampia (sizigie).' : escursione <= 50 ? 'ridotta (quadrature).' : 'media.');
}

function puntoAdesso(calcolo) {
  return calcolo.punti.reduce((m, p) => (Math.abs(p.t - Date.now()) < Math.abs(m.t - Date.now()) ? p : m), calcolo.punti[0]);
}

function mostraRisultatoPesca(calcolo) {
  const spot = calcolo.spot;
  const adesso = puntoAdesso(calcolo);

  // MOSE nelle prossime 48 ore (solo per lo spot in bocca di porto)
  const avviso = document.getElementById('pesca-mose');
  const prossime = spot.mose ? calcolo.ctx.mose.filter(c => c.fine >= Date.now() && c.inizio <= Date.now() + 48 * ORA_MS) : [];
  avviso.hidden = prossime.length === 0;
  // Il MOSE non viene piu controllato in automatico: link alla pagina dell'Autorita per la Laguna
  document.getElementById('pesca-mose-link').hidden = !spot.mose;
  if (prossime.length) {
    const c = prossime[0];
    const differenza = Math.round((new Date(giornoISO(new Date(c.inizio))) - new Date(giornoISO(new Date()))) / 864e5);
    const giorno = differenza <= 0 ? 'oggi' : differenza === 1 ? 'domani' : new Date(c.inizio).toLocaleDateString('it-IT', { weekday: 'long' });
    avviso.textContent = (c.inizio <= Date.now() ? 'MOSE alzato ora' : 'MOSE alzato ' + giorno + ' alle ' + formattaOra(new Date(c.inizio).toISOString())) +
      ' alla bocca di Lido: niente corrente fino alla riapertura.';
  }

  // Indici: massimo di oggi, valore di adesso, finestra migliore
  ['spigola', 'serra'].forEach(sp => {
    const g = finestreGiorno(calcolo, 0, sp);
    const massimo = g.picco ? g.picco.indice[sp] : 0;
    const bottone = document.querySelector('.pesca-indice[data-specie="' + sp + '"]');
    bottone.classList.toggle('attivo', sp === speciePesca);
    bottone.classList.toggle('basso', massimo < 40);
    document.getElementById('pesca-num-' + sp).textContent = massimo;
    let sotto = 'Ora: ' + adesso.indice[sp];
    if (g.finestre.length) sotto += ' · meglio ' + testoFinestra(g.finestre[0]);
    else if (g.picco) sotto += ' · picco alle ' + formattaOra(new Date(g.picco.t).toISOString());
    if (sp === 'serra' && adesso.fattori.molt.serra < 0.3 && !adesso.fattori.info.mose) {
      sotto = 'Acqua ' + numIt(adesso.fattori.info.sst) + ' °C: fuori stagione';
    }
    document.getElementById('pesca-sotto-' + sp).textContent = sotto;
  });

  // Marea di oggi
  document.getElementById('pesca-marea-titolo').textContent = 'Marea · ' + spot.marea;
  disegnaGraficoMarea(calcolo, speciePesca);
  const m = adesso.fattori.info.marea;
  document.getElementById('pesca-marea-nota').textContent = m
    ? 'Ora: ' + (m.montante ? 'montante' : 'calante') + ', ' + Math.round(m.h) + ' cm. ' + escursioneTesto(calcolo)
    : 'Marea non disponibile oltre le tavole caricate.';

  // Perche: i fattori al momento migliore di oggi
  const g = finestreGiorno(calcolo, 0, speciePesca);
  const riferimento = g.picco || adesso;
  document.getElementById('pesca-perche-titolo').textContent =
    'Perché ' + riferimento.indice[speciePesca] + ' alle ' + formattaOra(new Date(riferimento.t).toISOString());
  const elenco = document.getElementById('pesca-perche');
  elenco.innerHTML = '';
  // Marea sempre in cima (pesa piu di tutte), poi le tre condizioni che spostano di piu il punteggio.
  // A destra i punti presi sul massimo della condizione (es. 12/30).
  const pesi = PESI_PESCA[speciePesca];
  const voci = Object.keys(pesi).map(nome => ({ nome, valore: riferimento.fattori.f[speciePesca][nome] ?? 0.5, peso: pesi[nome] }));
  const altre = voci.filter(v => v.nome !== 'marea')
    .sort((x, y) => y.peso * Math.abs(y.valore - 0.5) - x.peso * Math.abs(x.valore - 0.5))
    .slice(0, 3);
  [voci.find(v => v.nome === 'marea'), ...altre].forEach(v => {
    const riga = document.createElement('div');
    riga.className = 'pesca-motivo' + (v.valore < 0.45 ? ' contro' : v.valore < 0.65 ? ' neutro' : '');
    const testo = document.createElement('span');
    testo.textContent = descriviFattore(v.nome, speciePesca, riferimento, spot);
    const punti = document.createElement('span');
    punti.className = 'pesca-segno';
    punti.textContent = String(Math.round(v.peso * v.valore)).padStart(2, '\u2007') + '/' + v.peso;
    riga.append(testo, punti);
    elenco.append(riga);
  });
  const totale = voci.reduce((t, v) => t + v.peso * v.valore, 0);
  const somma = document.createElement('div');
  somma.className = 'pesca-somma';
  const molt = riferimento.fattori.molt[speciePesca];
  somma.textContent = 'Tutte le ' + voci.length + ' condizioni: ' + Math.round(totale) + ' su 100' +
    (molt !== 1 ? ', per ' + numIt(molt, molt < 0.2 ? 2 : 1) + (speciePesca === 'serra' ? ' (temperatura)' : molt > 1 ? ' (inverno)' : '') : '') +
    ', riscalato ' + riferimento.grezzo[speciePesca] +
    (riferimento.grezzo[speciePesca] !== riferimento.indice[speciePesca] ? ', ' + riferimento.indice[speciePesca] + ' con la media dell\u2019ora.' : '.');
  elenco.append(somma);
  if (riferimento.fattori.info.mose) {
    const riga = document.createElement('div');
    riga.className = 'pesca-motivo contro';
    riga.innerHTML = '<span>MOSE alzato: niente corrente</span><span class="pesca-segno">0</span>';
    elenco.prepend(riga);
  }

  // Strumenti: condizioni di adesso
  const i = adesso.fattori.info;
  const nv = i.dirVento !== null ? nomeVento(i.dirVento) : null;
  const sole = soleDelGiorno(Date.now(), spot);
  const ora = t => (t ? formattaOra(new Date(t).toISOString()) : '--:--');
  const strumenti = document.getElementById('pesca-strumenti');
  strumenti.innerHTML = '';
  strumenti.append(creaStrumenti([
    ['Pressione', i.pressione !== null ? Math.round(i.pressione) + ' hPa' : 'n/d', i.d3 !== null ? conSegno(i.d3, 1) + ' in 3 h' : ''],
    ['Vento', i.vento !== null ? Math.round(i.vento) + ' km/h' : 'n/d', nv ? nv.sigla + ', ' + nv.nome : ''],
    ['Onda', i.hs !== null ? numIt(i.hs) + ' m' : 'n/d', i.hsCalo !== null ? (i.hsCalo <= -0.05 ? 'in calo' : i.hsCalo >= 0.05 ? 'in aumento' : 'stabile') : ''],
    ['Acqua', numIt(i.sst) + ' °C', i.sstStimata ? 'stimata' : 'mare'],
    ['Sole', ora(sole.alba) + ' / ' + ora(sole.tramonto), 'alba / tramonto'],
    ['Luna', Math.round(i.luna.illuminata * 100) + ' %', i.luna.crescente ? 'crescente' : 'calante']
  ]));
  strumenti.firstChild.classList.add('due');

  // Prossimi giorni
  const giorni = document.getElementById('pesca-giorni');
  giorni.innerHTML = '';
  [0, 1, 2].forEach(n => {
    const gg = finestreGiorno(calcolo, n, speciePesca);
    if (!gg.picco) return;
    const riga = document.createElement('div');
    riga.className = 'pesca-giorno';
    const nome = document.createElement('span');
    nome.textContent = n === 0 ? 'Oggi' : n === 1 ? 'Domani' :
      new Date(calcolo.inizio + n * 864e5).toLocaleDateString('it-IT', { weekday: 'long' }).replace(/^./, c => c.toUpperCase());
    const valore = document.createElement('span');
    valore.className = 'pesca-giorno-valore';
    const conMose = spot.mose && gg.punti.some(p => p.fattori.info.mose);
    valore.textContent = (conMose ? 'MOSE · ' : '') + gg.picco.indice[speciePesca] +
      (gg.finestre.length ? ' · ' + testoFinestra(gg.finestre[0]) : ' · picco ' + formattaOra(new Date(gg.picco.t).toISOString()));
    if (conMose) valore.classList.add('avviso');
    riga.append(nome, valore);
    giorni.append(riga);
  });
  const fuori = calcolo.punti.some(p => p.t > Date.now() && !p.fattori.info.marea);
  document.getElementById('pesca-dati-nota').textContent = fuori
    ? 'Le tavole di marea finiscono presto: vanno aggiornate.'
    : (calcolo.ctx.meteo ? 'Meteo aggiornato alle ' + formattaOra(new Date(calcolo.ctx.meteo.quando).toISOString()) + '.' : 'Meteo non disponibile: indice solo con marea, sole e luna.');
  document.getElementById('btn-apri-diario').textContent = 'Diario · ' + leggiJSON(CHIAVE_DIARIO_PESCA, []).length;
}

let ultimoCalcoloPesca = null;
let pescaInCorso = false;

async function mostraPesca(forzaMeteo) {
  if (pescaInCorso) return;
  pescaInCorso = true;
  try {
    document.querySelectorAll('.sottoscheda-pesca').forEach(b => b.classList.toggle('attiva', b.dataset.spot === spotPesca));
    await caricaMaree();
    const spot = spotDaId(spotPesca);
    const vecchio = leggiJSON(CHIAVE_METEO_PESCA, {})[spot.id] || null;
    ultimoCalcoloPesca = calcolaPesca(spot, vecchio);
    mostraRisultatoPesca(ultimoCalcoloPesca);
    const nuovo = await meteoSpot(spot, forzaMeteo);
    if (nuovo && (!vecchio || nuovo.quando !== vecchio.quando) && spot.id === spotPesca) {
      ultimoCalcoloPesca = calcolaPesca(spot, nuovo);
      mostraRisultatoPesca(ultimoCalcoloPesca);
    }
  } catch (errore) {
    registra('errore', 'pesca', 'Scheda Pesca: ' + (errore.message || 'errore sconosciuto'));
  } finally {
    pescaInCorso = false;
  }
}

document.querySelectorAll('.sottoscheda-pesca').forEach(b => {
  b.addEventListener('click', () => {
    spotPesca = b.dataset.spot;
    localStorage.setItem(CHIAVE_SPOT_PESCA, spotPesca);
    mostraPesca();
  });
});
document.querySelectorAll('.pesca-indice').forEach(b => {
  b.addEventListener('click', () => {
    speciePesca = b.dataset.specie;
    localStorage.setItem(CHIAVE_SPECIE_PESCA, speciePesca);
    if (ultimoCalcoloPesca) mostraRisultatoPesca(ultimoCalcoloPesca);
  });
});

// ---------- Diario delle uscite ----------
const veloUscita = document.getElementById('velo-uscita');
const formUscita = document.getElementById('form-uscita');
const veloDiario = document.getElementById('velo-diario');

function oraLocale(d) {
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

function apriUscita(u) {
  uscitaInModifica = u || null;
  document.getElementById('uscita-titolo').textContent = u ? 'Modifica uscita' : 'Nuova uscita';
  const inizio = u ? new Date(u.inizio) : new Date(Date.now() - 2 * ORA_MS);
  const fine = u ? new Date(u.fine) : new Date();
  document.getElementById('uscita-spot').value = u ? u.spot : spotPesca;
  document.getElementById('uscita-data').value = giornoISO(inizio);
  document.getElementById('uscita-dalle').value = oraLocale(inizio);
  document.getElementById('uscita-alle').value = oraLocale(fine);
  document.getElementById('uscita-spigole').value = u ? u.spigole : 0;
  document.getElementById('uscita-serra').value = u ? u.serra : 0;
  formUscita.querySelector('input[name="uscita-mangianze"][value="' + (u && u.mangianze ? 'si' : 'no') + '"]').checked = true;
  formUscita.querySelector('input[name="uscita-acqua"][value="' + (u ? u.acqua : 'velata') + '"]').checked = true;
  document.getElementById('uscita-artificiale').value = u ? u.artificiale || '' : '';
  document.getElementById('uscita-nota').value = u ? u.nota || '' : '';
  document.getElementById('btn-uscita-elimina').hidden = !u;
  document.getElementById('uscita-esito').textContent = '';
  veloDiario.hidden = true;
  veloUscita.hidden = false;
}

function chiudiUscita() {
  veloUscita.hidden = true;
  uscitaInModifica = null;
}

// Le condizioni a meta uscita, salvate con l'uscita per tarare l'indice
function condizioniUscita(spot, t) {
  const meteo = leggiJSON(CHIAVE_METEO_PESCA, {})[spot.id] || null;
  const estremi = estremiSpot(spot);
  const ctx = { estremi, meteo, mose: chiusureMose(), mangianze: false, vRif: velocitaRiferimento(estremi, t) };
  const fattori = fattoriPesca(spot, t, ctx);
  const i = fattori.info;
  return {
    indiceSpigola: indiceDa(fattori, 'spigola'), indiceSerra: indiceDa(fattori, 'serra'),
    fattori: fattori.f,
    marea: i.marea ? { h: Math.round(i.marea.h), v: Math.round(i.marea.v * 10) / 10, montante: i.marea.montante } : null,
    onda: i.hs, acqua: i.sst, pressione: i.pressione, tendenza3h: i.d3, vento: i.vento, dirVento: i.dirVento,
    luna: Math.round(i.luna.illuminata * 100) / 100,
    // Il meteo in memoria copre solo da 3 giorni fa a 3 giorni avanti: fuori da li non c'e
    meteoDisponibile: i.pressione !== null || i.vento !== null || i.hs !== null,
    calcolateIl: new Date().toISOString()
  };
}

// Le condizioni di un'uscita si fissano quando la registri. In modifica restano quelle salvate,
// a meno che cambino spot o orari: solo allora si ricalcolano (e il meteo vale solo se copre quell'ora).
function condizioniPerUscita(precedente, spot, inizio, fine) {
  const uguali = precedente && precedente.condizioni && precedente.spot === spot.id &&
    new Date(precedente.inizio).getTime() === inizio.getTime() &&
    new Date(precedente.fine).getTime() === fine.getTime();
  if (uguali) return precedente.condizioni;
  return condizioniUscita(spot, (inizio.getTime() + fine.getTime()) / 2);
}

formUscita.addEventListener('submit', evento => {
  evento.preventDefault();
  const esito = document.getElementById('uscita-esito');
  const data = document.getElementById('uscita-data').value;
  const dalle = document.getElementById('uscita-dalle').value;
  const alle = document.getElementById('uscita-alle').value;
  if (!data || !dalle || !alle) { esito.textContent = 'Inserisci giorno e orari.'; return; }
  const inizio = new Date(data + 'T' + dalle);
  let fine = new Date(data + 'T' + alle);
  if (fine <= inizio) fine = new Date(fine.getTime() + 864e5); // uscita a cavallo della mezzanotte
  const spot = spotDaId(document.getElementById('uscita-spot').value);
  const numero = id => Math.max(0, Math.min(99, parseInt(document.getElementById(id).value, 10) || 0));
  const uscita = {
    id: uscitaInModifica ? uscitaInModifica.id : 'u' + Date.now(),
    spot: spot.id, inizio: inizio.toISOString(), fine: fine.toISOString(),
    spigole: numero('uscita-spigole'), serra: numero('uscita-serra'),
    mangianze: formUscita.querySelector('input[name="uscita-mangianze"]:checked').value === 'si',
    acqua: formUscita.querySelector('input[name="uscita-acqua"]:checked').value,
    artificiale: document.getElementById('uscita-artificiale').value.trim().slice(0, 60),
    nota: document.getElementById('uscita-nota').value.trim().slice(0, 200),
    condizioni: condizioniPerUscita(uscitaInModifica, spot, inizio, fine)
  };
  const diario = leggiJSON(CHIAVE_DIARIO_PESCA, []).filter(u => u.id !== uscita.id);
  diario.push(uscita);
  diario.sort((a, b) => new Date(b.inizio) - new Date(a.inizio));
  scriviJSON(CHIAVE_DIARIO_PESCA, diario);
  chiudiUscita();
  mostraPesca();
});

document.getElementById('btn-uscita-elimina').addEventListener('click', () => {
  if (!uscitaInModifica) return;
  if (!confirm('Eliminare questa uscita dal diario?')) return;
  scriviJSON(CHIAVE_DIARIO_PESCA, leggiJSON(CHIAVE_DIARIO_PESCA, []).filter(u => u.id !== uscitaInModifica.id));
  chiudiUscita();
  mostraPesca();
});
document.getElementById('btn-uscita-chiudi').addEventListener('click', chiudiUscita);
veloUscita.addEventListener('click', evento => { if (evento.target === veloUscita) chiudiUscita(); });
document.getElementById('btn-registra-uscita').addEventListener('click', () => apriUscita(null));

function mostraDiario() {
  const diario = leggiJSON(CHIAVE_DIARIO_PESCA, []);
  const elenco = document.getElementById('diario-elenco');
  elenco.innerHTML = '';
  diario.forEach(u => {
    const riga = document.createElement('button');
    riga.type = 'button';
    riga.className = 'diario-riga';
    const catture = [u.spigole ? u.spigole + (u.spigole === 1 ? ' spigola' : ' spigole') : '', u.serra ? u.serra + ' serra' : '']
      .filter(Boolean).join(', ') || 'nessuna cattura';
    const titolo = document.createElement('div');
    titolo.className = 'voce-titolo';
    titolo.textContent = spotDaId(u.spot).nome + ' · ' + catture;
    const sotto = document.createElement('div');
    sotto.className = 'voce-sotto';
    const c = u.condizioni || {};
    sotto.textContent = formattaData(u.inizio) + ', ' + formattaOra(u.inizio) + '-' + formattaOra(u.fine) +
      (c.indiceSpigola !== undefined ? ' · indice ' + c.indiceSpigola + '/' + c.indiceSerra : '') +
      ' · ' + u.acqua + (u.mangianze ? ' · mangianze' : '');
    riga.append(titolo, sotto);
    riga.addEventListener('click', () => apriUscita(u));
    elenco.append(riga);
  });
  document.getElementById('diario-vuoto').hidden = diario.length > 0;
}

document.getElementById('btn-apri-diario').addEventListener('click', () => { mostraDiario(); veloDiario.hidden = false; });
document.getElementById('btn-diario-chiudi').addEventListener('click', () => { veloDiario.hidden = true; });
veloDiario.addEventListener('click', evento => { if (evento.target === veloDiario) veloDiario.hidden = true; });

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && document.body.dataset.vista === 'pesca') mostraPesca();
});
if (document.body.dataset.vista === 'pesca') mostraPesca();

// Sincronizzazione automatica con Intervals.icu (dopo che tutte le schede sono pronte)
sincronizzaSeServe();

// Registra il service worker per il funzionamento offline
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});