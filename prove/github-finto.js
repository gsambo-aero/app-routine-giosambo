// GitHub finto per le prove: imita la parte della Contents API che Routine usa
// (leggere un file o una cartella, scrivere, cancellare). I file stanno in memoria,
// nessuna rete. Lo sha di un file è un'impronta del suo testo, come su GitHub.

const { createHash } = require('node:crypto');

function creaGitHubFinto({ repo = 'prova/routine-dati', chiave = 'chiave-finta', privato = true } = {}) {
  const base = 'https://api.github.com/repos/' + repo;
  const file = new Map();        // percorso -> testo
  const richieste = [];          // { metodo, percorso, accept }
  const trattenute = [];         // scritture in attesa di rilascia()
  let conflittoDato = false;
  let numeroPut = 0;

  const sha = testo => createHash('sha1').update(testo, 'utf8').digest('hex');
  const json = (dati, stato = 200) => new Response(JSON.stringify(dati), {
    status: stato, headers: { 'Content-Type': 'application/json' }
  });
  const errore = stato => new Response(JSON.stringify({ message: 'errore finto ' + stato }), { status: stato });
  const nomeDi = percorso => percorso.split('/').pop();

  function voceFile(percorso) {
    const testo = file.get(percorso);
    return { type: 'file', name: nomeDi(percorso), path: percorso, sha: sha(testo), size: Buffer.byteLength(testo, 'utf8') };
  }

  function elencoCartella(percorso) {
    const prefisso = percorso ? percorso.replace(/\/$/, '') + '/' : '';
    const voci = new Map();
    for (const p of file.keys()) {
      if (!p.startsWith(prefisso)) continue;
      const resto = p.slice(prefisso.length);
      const nome = resto.split('/')[0];
      if (resto.includes('/')) voci.set(nome, { type: 'dir', name: nome, path: prefisso + nome, sha: 'cartella', size: 0 });
      else voci.set(nome, voceFile(p));
    }
    return [...voci.values()];
  }

  function rispondi(url, init = {}) {
    const metodo = String(init.method || 'GET').toUpperCase();
    const intestazioni = init.headers || {};
    const accept = intestazioni.Accept || intestazioni.accept || '';
    if (typeof url !== 'string' || !url.startsWith(base)) {
      return Promise.reject(new TypeError('rete finta: indirizzo non previsto ' + url));
    }
    const resto = url.slice(base.length).split('?')[0];
    const contenuti = resto === '/contents' || resto.startsWith('/contents/');
    const percorso = contenuti ? decodeURIComponent(resto.replace(/^\/contents\/?/, '')) : resto;
    richieste.push({ metodo, percorso, accept });

    if (finto.guasto === 'rete') return Promise.reject(new TypeError('Failed to fetch'));
    if (finto.guasto === 401 || (intestazioni.Authorization || '') !== 'Bearer ' + chiave) {
      return Promise.resolve(errore(401));
    }
    if (resto === '') return Promise.resolve(json({ full_name: repo, private: privato }));
    if (!contenuti) return Promise.resolve(errore(404));

    if (metodo === 'GET') {
      if (file.has(percorso)) {
        const testo = file.get(percorso);
        if (accept.includes('raw')) return Promise.resolve(new Response(testo, { status: 200 }));
        const base64 = Buffer.from(testo, 'utf8').toString('base64').replace(/(.{60})/g, '$1\n');
        return Promise.resolve(json({ ...voceFile(percorso), encoding: 'base64', content: base64 }));
      }
      const voci = elencoCartella(percorso);
      return Promise.resolve(voci.length ? json(voci) : errore(404));
    }

    if (metodo === 'PUT') {
      numeroPut += 1;
      if (finto.primaDelPut) { const azione = finto.primaDelPut; finto.primaDelPut = null; azione(); }
      if (finto.guasto === 'scrittura404') return Promise.resolve(errore(404));
      const corpo = JSON.parse(init.body);
      const esiste = file.has(percorso);
      if (finto.guasto === 'conflittoUnaVolta' && !conflittoDato) {
        conflittoDato = true;
        return Promise.resolve(errore(409));
      }
      if (esiste && !corpo.sha) return Promise.resolve(errore(422));
      if (esiste && corpo.sha !== sha(file.get(percorso))) return Promise.resolve(errore(409));
      const testo = Buffer.from(corpo.content, 'base64').toString('utf8');
      const scrivi = () => {
        file.set(percorso, testo);
        return json({ content: voceFile(percorso), commit: { message: corpo.message } }, esiste ? 200 : 201);
      };
      if (finto.trattieni) return new Promise(risolvi => trattenute.push(() => risolvi(scrivi())));
      return Promise.resolve(scrivi());
    }

    if (metodo === 'DELETE') {
      const corpo = JSON.parse(init.body || '{}');
      if (!file.has(percorso)) return Promise.resolve(errore(404));
      if (corpo.sha !== sha(file.get(percorso))) return Promise.resolve(errore(409));
      file.delete(percorso);
      return Promise.resolve(json({ commit: { message: corpo.message } }));
    }

    return Promise.resolve(errore(405));
  }

  const finto = {
    fetch: (url, init) => rispondi(url, init),
    file,
    richieste,
    guasto: null,          // null | 'rete' | 401 | 'conflittoUnaVolta' | 'scrittura404'
    trattieni: false,      // vero: le scritture restano in attesa finché non chiami rilascia()
    primaDelPut: null,     // funzione eseguita una volta subito prima della prossima scrittura
    rilascia() { while (trattenute.length) trattenute.shift()(); },
    scrivi(percorso, testo) { file.set(percorso, testo); },
    leggi(percorso) { return file.has(percorso) ? JSON.parse(file.get(percorso)) : null; },
    sha(percorso) { return file.has(percorso) ? sha(file.get(percorso)) : null; },
    put() { return numeroPut; }
  };
  return finto;
}

module.exports = { creaGitHubFinto };
