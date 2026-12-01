// Browser finto per le prove: carica app.js così com'è dentro un contesto vm di Node,
// con il localStorage in memoria, timer che vanno avanti solo quando lo dice la prova
// e un DOM finto che accetta qualunque operazione e ricorda valori e ascoltatori.

const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const SCRIPT_APP = new vm.Script(fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8'), { filename: 'app.js' });

const REPO_FINTO = 'prova/routine-dati';
const CHIAVE_FINTA = 'chiave-finta';

function nuovoEvento(tipo, bersaglio) {
  return { type: tipo, target: bersaglio, currentTarget: bersaglio, preventDefault() {}, stopPropagation() {} };
}

// Un elemento che accetta tutto: ciò che si assegna si rilegge, il resto è un altro elemento finto
function creaElementoFinto() {
  const valori = new Map();
  const ascoltatori = new Map();
  let elemento = null;
  const metodi = {
    addEventListener(tipo, fn) {
      if (!ascoltatori.has(tipo)) ascoltatori.set(tipo, []);
      ascoltatori.get(tipo).push(fn);
    },
    removeEventListener(tipo, fn) {
      const lista = ascoltatori.get(tipo) || [];
      const i = lista.indexOf(fn);
      if (i >= 0) lista.splice(i, 1);
    },
    dispatchEvent(evento) {
      (ascoltatori.get(evento.type) || []).slice().forEach(fn => fn.call(elemento, evento));
      return true;
    },
    click() { metodi.dispatchEvent(nuovoEvento('click', elemento)); },
    focus() {},
    blur() {},
    querySelectorAll: () => [],
    querySelector: () => creaElementoFinto(),
    getElementsByTagName: () => [],
    getElementsByClassName: () => [],
    closest: () => null,
    contains: () => false,
    getBoundingClientRect: () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 })
  };
  const predefiniti = {
    value: '', textContent: '', innerHTML: '', innerText: '', className: '', id: '', type: '', name: '',
    hidden: false, checked: false, disabled: false,
    naturalWidth: 0, offsetWidth: 0, clientWidth: 0, scrollHeight: 0
  };
  const liste = ['children', 'childNodes', 'files', 'options'];
  elemento = new Proxy(function () {}, {
    get(bersaglio, nome) {
      if (nome === 'then') return undefined; // non è una promessa
      if (nome === Symbol.iterator) return function* () {};
      if (nome === Symbol.toPrimitive) return suggerimento => (suggerimento === 'number' ? 0 : '');
      if (typeof nome === 'symbol') return undefined;
      if (valori.has(nome)) return valori.get(nome);
      if (nome in metodi) return metodi[nome];
      if (nome in predefiniti) return predefiniti[nome];
      let nuovo;
      if (liste.includes(nome)) nuovo = [];
      else if (nome === 'dataset' || nome === 'style') nuovo = {};
      else if (nome === 'classList') {
        const classi = new Set();
        nuovo = {
          add: (...c) => c.forEach(x => classi.add(x)),
          remove: (...c) => c.forEach(x => classi.delete(x)),
          contains: c => classi.has(c),
          toggle(c, forza) {
            const si = forza === undefined ? !classi.has(c) : !!forza;
            if (si) classi.add(c); else classi.delete(c);
            return si;
          }
        };
      } else nuovo = creaElementoFinto();
      valori.set(nome, nuovo);
      return nuovo;
    },
    set(bersaglio, nome, valore) {
      valori.set(nome, valore);
      return true;
    },
    apply: () => creaElementoFinto(),
    construct: () => creaElementoFinto()
  });
  return elemento;
}

function creaDocumento() {
  const perId = new Map();
  const documento = creaElementoFinto();
  documento.getElementById = id => {
    if (!perId.has(id)) perId.set(id, creaElementoFinto());
    return perId.get(id);
  };
  documento.querySelectorAll = () => [];
  documento.querySelector = () => creaElementoFinto();
  documento.createElement = () => creaElementoFinto();
  documento.createElementNS = () => creaElementoFinto();
  documento.createTextNode = () => creaElementoFinto();
  documento.createDocumentFragment = () => creaElementoFinto();
  documento.hidden = false;
  documento.visibilityState = 'visible';
  documento.body = creaElementoFinto();
  documento.head = creaElementoFinto();
  documento.documentElement = creaElementoFinto();
  return documento;
}

function creaMemoria(iniziale) {
  const mappa = new Map(iniziale);
  const archivio = {
    getItem: k => (mappa.has(String(k)) ? mappa.get(String(k)) : null),
    setItem: (k, v) => { mappa.set(String(k), String(v)); },
    removeItem: k => { mappa.delete(String(k)); },
    clear: () => mappa.clear(),
    key: i => [...mappa.keys()][i] ?? null,
    get length() { return mappa.size; }
  };
  return { mappa, archivio };
}

// Lascia girare promesse e risposte finte di fetch
async function aspetta() {
  for (let i = 0; i < 40; i++) await new Promise(risolvi => setImmediate(risolvi));
}

function creaAmbiente({ github, configurato = true, dati = {}, conferma = () => true } = {}) {
  const iniziale = Object.entries(dati).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]);
  if (configurato) iniziale.push(['githubRepo', REPO_FINTO], ['githubChiave', CHIAVE_FINTA]);
  const memoria = creaMemoria(iniziale);
  const documento = creaDocumento();
  const domande = [];

  // Timer finti: partono solo con avanza(ms)
  let orologio = 0;
  let prossimoId = 1;
  const timer = new Map();
  const setTimeoutFinto = (fn, ms = 0, ...argomenti) => {
    const id = prossimoId++;
    timer.set(id, { fn, quando: orologio + Math.max(0, Number(ms) || 0), argomenti });
    return id;
  };
  const clearTimeoutFinto = id => { timer.delete(id); };

  async function avanza(ms) {
    const fine = orologio + ms;
    for (;;) {
      await aspetta();
      let scelto = null;
      for (const [id, t] of timer) {
        if (t.quando <= fine && (!scelto || t.quando < scelto[1].quando)) scelto = [id, t];
      }
      if (!scelto) break;
      timer.delete(scelto[0]);
      orologio = scelto[1].quando;
      scelto[1].fn(...scelto[1].argomenti);
    }
    orologio = fine;
    await aspetta();
  }

  const contesto = {
    console, TextEncoder, TextDecoder, atob, btoa, URL, URLSearchParams, File, Blob, Response, Headers,
    structuredClone, queueMicrotask,
    setTimeout: setTimeoutFinto,
    clearTimeout: clearTimeoutFinto,
    setInterval: () => 0,
    clearInterval: () => {},
    localStorage: memoria.archivio,
    sessionStorage: creaMemoria([]).archivio,
    document: documento,
    navigator: { onLine: true, userAgent: 'prova', serviceWorker: { register: () => Promise.resolve() } },
    location: { href: 'http://localhost/', search: '', hash: '' },
    fetch: (url, init) => github.fetch(url, init),
    confirm: messaggio => { domande.push(String(messaggio)); return conferma(String(messaggio)); },
    alert: () => {},
    prompt: () => null,
    scrollTo: () => {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    Image: function Image() { return creaElementoFinto(); }
  };
  contesto.window = contesto;
  contesto.self = contesto;
  vm.createContext(contesto);
  SCRIPT_APP.runInContext(contesto);

  return {
    finestra: contesto,
    memoria: memoria.mappa,
    domande,
    elemento: id => documento.getElementById(id),
    documento,
    async scatena(bersaglio, tipo) {
      bersaglio.dispatchEvent(nuovoEvento(tipo, bersaglio));
      await aspetta();
    },
    avanza,
    aspetta,
    leggi: espressione => vm.runInContext(espressione, contesto)
  };
}

module.exports = { creaAmbiente, REPO_FINTO, CHIAVE_FINTA };
