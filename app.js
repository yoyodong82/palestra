'use strict';
/* Schede palestra. Le schede stanno in schede.json: per cambiarle non serve toccare questo file. */

const COLORI = ['#8AB6FF', '#F2C84B', '#FF8A7A', '#7FD1A8', '#C9A6FF'];
const PASSO_KG = 2.5;
const ORE_CHIUSURA = 6;      // una seduta lasciata aperta si chiude da sola dopo queste ore
const GIORNI_EXPORT = 28;    // dopo quanti giorni ricordare l'export

/* ---------- memoria sul telefono ---------- */
function leggi(k, base) {
  try { const v = localStorage.getItem('palestra.' + k); return v === null ? base : JSON.parse(v); }
  catch (e) { return base; }
}
function scrivi(k, v) {
  try { localStorage.setItem('palestra.' + k, JSON.stringify(v)); return true; }
  catch (e) { avviso('Memoria non disponibile: i dati non sono stati salvati'); return false; }
}

let piano = leggi('piano', null);
let storico = leggi('storico', []);   // sedute concluse
let corso = leggi('corso', null);     // seduta aperta
let foglio = leggi('foglio', null);    // collegamento al Foglio Google: indirizzo e chiave
let inviate = leggi('inviate', []);   // sedute già arrivate nel Foglio
let erroreInvio = '';
let errorePiano = '';

/* ---------- utilità ---------- */
const $ = (id) => document.getElementById(id);
const app = $('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const due = (n) => String(n).padStart(2, '0');
const oggi = () => { const d = new Date(); return `${d.getFullYear()}-${due(d.getMonth() + 1)}-${due(d.getDate())}`; };
function giorno(iso, anno) {
  const [a, m, g] = iso.split('-').map(Number);
  const o = { weekday: 'short', day: 'numeric', month: 'long' };
  if (anno || a !== new Date().getFullYear()) o.year = 'numeric';
  const t = new Date(a, m - 1, g).toLocaleDateString('it-IT', o);
  return t[0].toUpperCase() + t.slice(1);
}
const num = (v) => {
  const t = String(v ?? '').trim().replace(',', '.');
  if (t === '' || !/^\d*\.?\d*$/.test(t) || t === '.') return null;
  return Math.round(parseFloat(t) * 100) / 100;
};
const mostra = (n) => (n === null || n === undefined ? '' : String(n).replace('.', ','));
const nuovoId = () => 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

let timerAvviso;
function avviso(t) {
  const a = $('avviso');
  a.textContent = t; a.classList.add('visibile');
  clearTimeout(timerAvviso);
  timerAvviso = setTimeout(() => a.classList.remove('visibile'), 3500);
}
function chiedi(testo, si) {
  return new Promise((ok) => {
    const d = $('dialogo');
    $('dialogo-testo').textContent = testo;
    $('dialogo-si').textContent = si;
    d.returnValue = '';
    $('dialogo-si').onclick = () => d.close('si');
    $('dialogo-no').onclick = () => d.close('');
    d.onclose = () => ok(d.returnValue === 'si');
    d.showModal();
  });
}

/* ---------- schede ---------- */
function controllaPiano(p) {
  if (!p || !Array.isArray(p.schede) || !p.schede.length) throw new Error('manca l\'elenco "schede"');
  if (!Number.isFinite(p.ciclo)) throw new Error('"ciclo" deve essere un numero');
  const ids = new Set();
  p.schede.forEach((s) => {
    if (typeof s.id !== 'string' || !s.id || !Array.isArray(s.esercizi) || !s.esercizi.length) throw new Error('una scheda è senza "id" o senza "esercizi"');
    if (ids.has(s.id)) throw new Error(`la scheda ${s.id} compare due volte`);
    ids.add(s.id);
    const nomi = new Set();
    s.esercizi.forEach((e) => {
      if (!e || !e.nome) throw new Error(`un esercizio della scheda ${s.id} è senza "nome"`);
      if (nomi.has(e.nome)) throw new Error(`"${e.nome}" compare due volte nella scheda ${s.id}`);
      nomi.add(e.nome);
      if (!['kg', 'rip', 'secondi', 'spunta'].includes(e.tipo)) throw new Error(`"${e.nome}": tipo non valido`);
      if (e.tipo !== 'spunta' && !(Number.isInteger(e.serie) && e.serie > 0)) throw new Error(`"${e.nome}": "serie" deve essere un numero intero`);
    });
  });
  return p;
}
async function aggiornaPiano() {
  let testo;
  try {
    const r = await fetch('schede.json', { cache: 'no-cache' });
    if (!r.ok) return;
    testo = await r.text();
  } catch (e) { return; }       // senza rete si usa l'ultima copia
  try {
    const p = controllaPiano(JSON.parse(testo));
    errorePiano = '';
    if (JSON.stringify(p) !== JSON.stringify(piano)) {
      const primo = !piano;
      piano = p; scrivi('piano', p);
      if (!primo) avviso('Schede aggiornate');
    }
  } catch (e) { errorePiano = e.message; }
}
const colore = (id) => {
  const i = piano ? piano.schede.findIndex((s) => s.id === id) : -1;
  return COLORI[(i < 0 ? 4 : i) % COLORI.length];
};
const trovaScheda = (id) => piano.schede.find((s) => s.id === id);

/* Le sedute sono ordinate per data; a pari data vale l'ordine di inserimento. */
function ordina() { storico.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0)); }
function prossima() {
  const u = storico[storico.length - 1];
  if (!u || u.ciclo < piano.ciclo) return piano.schede[0].id;
  const i = piano.schede.findIndex((s) => s.id === u.scheda);
  return piano.schede[(i + 1) % piano.schede.length].id;
}
/* Ultima volta: stessa scheda e stesso esercizio. Solo a ciclo nuovo si guarda anche nelle altre schede. */
function ultimaVolta(scheda, nome) {
  for (let i = storico.length - 1; i >= 0; i--) {
    const s = storico[i];
    if (s.scheda === scheda && s.esercizi[nome]) return { data: s.data, ...s.esercizi[nome] };
  }
  for (let i = storico.length - 1; i >= 0; i--) {
    const s = storico[i];
    if (s.ciclo < piano.ciclo && s.esercizi[nome]) return { data: s.data, ...s.esercizi[nome] };
  }
  return null;
}

/* ---------- seduta aperta ---------- */
function apri(id) {
  corso = { scheda: id, ciclo: piano.ciclo, data: oggi(), dataScelta: false, esercizi: {}, bozze: {}, tocco: Date.now() };
}
const salvaCorso = () => { corso.tocco = Date.now(); return scrivi('corso', corso); };
const fatti = () => Object.keys(corso.esercizi).length;
function concludi() {
  const nuovo = storico.concat({ id: nuovoId(), data: corso.data, ciclo: corso.ciclo, scheda: corso.scheda, esercizi: corso.esercizi });
  if (!scrivi('storico', nuovo)) return false;
  storico = nuovo; ordina(); scrivi('storico', storico);
  apri(prossima());
  scrivi('corso', corso);
  return true;
}
/* All'apertura: riprende la seduta di oggi, chiude quella dimenticata, prepara la successiva. */
function preparaCorso() {
  if (!piano) return;
  const vecchia = corso && Date.now() - corso.tocco > ORE_CHIUSURA * 3600e3;
  if (corso && vecchia && fatti()) {
    const c = corso;
    if (concludi()) avviso(`Scheda ${c.scheda} del ${giorno(c.data).toLowerCase()} archiviata`);
    location.replace('#');
    return;
  }
  const vuota = corso && !fatti() && !Object.keys(corso.bozze).length;
  if (!corso || vecchia || !trovaScheda(corso.scheda) || (vuota && corso.ciclo !== piano.ciclo)) {
    apri(prossima()); scrivi('corso', corso);
  }
  if (!fatti() && !corso.dataScelta && corso.data !== oggi()) corso.data = oggi();
}

/* ---------- testi degli esercizi ---------- */
const unita = (e) => (e.tipo === 'secondi' ? '"' : '');
function sintesi(e) {
  if (e.tipo === 'spunta') return e.obiettivo || '';
  return (e.obiettivo || `${e.serie}x${e.rip}${unita(e)}`) + (e.coppia ? `, in coppia con ${e.coppia}` : '');
}
function serieTesto(s) {
  if (s.kg !== undefined) return `${s.kg === null ? '–' : mostra(s.kg)} x ${s.rip}`;
  return s.sec !== undefined ? `${s.sec}"` : `${s.rip}`;
}
function valoreRiga(e, dati) {
  if (!dati || !dati.serie.length) return '';
  if (e.tipo === 'kg') {
    const k = dati.serie.map((s) => s.kg).filter((x) => x !== null && x !== undefined);
    return k.length ? mostra(Math.max(...k)) + ' kg' : '';
  }
  return dati.serie.map((s) => s.sec ?? s.rip).join(' ') + unita(e);
}
function valoriIniziali(e) {
  const u = ultimaVolta(corso.scheda, e.nome);
  if (u && u.serie.length) return u.serie.map((s) => ({ kg: s.kg ?? null, rip: s.sec ?? s.rip ?? null }));
  const r = String(e.rip ?? '').split(',').map((x) => { const m = x.match(/\d+/); return m ? +m[0] : null; });
  return Array.from({ length: e.serie }, (_, i) => ({ kg: null, rip: r[Math.min(i, r.length - 1)] }));
}

/* ---------- schermate ---------- */
const freccia = '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2.2"/></svg>';
function segno(stato) {
  if (stato === 'fatto') return '<svg width="24" height="24" viewBox="0 0 24 24" role="img" aria-label="Salvato"><circle cx="12" cy="12" r="12" fill="var(--accento)"/><path d="M6.5 12.5l3.7 3.7 7.3-8" fill="none" stroke="#10151F" stroke-width="2.6"/></svg>';
  return `<svg width="24" height="24" viewBox="0 0 24 24" role="img" aria-label="${stato === 'bozza' ? 'Iniziato, da salvare' : 'Da fare'}"><circle cx="12" cy="12" r="11" fill="none" stroke="#7A8292" stroke-width="2"/>${stato === 'bozza' ? '<circle cx="12" cy="12" r="5" fill="var(--accento)"/>' : ''}</svg>`;
}

function serveExport() {
  if (!storico.length || (foglio && !inAttesa().length)) return false;
  const da = leggi('export', null) || new Date(storico[0].data + 'T12:00').getTime();
  const nuove = !leggi('exportId', '') || storico[storico.length - 1].id !== leggi('exportId', '');
  return nuove && Date.now() - da > GIORNI_EXPORT * 864e5;
}

function vistaScheda() {
  const s = trovaScheda(corso.scheda);
  const prec = [...storico].reverse().find((x) => x.scheda === s.id);
  app.innerHTML = `
    <div class="barra">
      <label class="data"><span>${esc(giorno(corso.data))}</span><input type="date" id="data" aria-label="Data dell'allenamento" value="${corso.data}" max="${oggi()}"></label>
      <button type="button" class="link" id="vai-storico">Storico</button>
    </div>
    <div class="testata">
      <div class="disco" aria-hidden="true">${esc(s.id)}</div>
      <div><h1>Scheda ${esc(s.id)}</h1><div class="tenue">${esc(s.nome)}<br>${prec ? 'Ultima volta: ' + esc(giorno(prec.data).toLowerCase()) : 'Prima volta'}</div></div>
      <div class="altre">${piano.schede.filter((x) => x.id !== s.id).map((x) => `<button type="button" data-scheda="${esc(x.id)}" style="--c:${colore(x.id)}" aria-label="Passa alla scheda ${esc(x.id)}">${esc(x.id)}</button>`).join('')}</div>
    </div>
    ${errorePiano ? `<div class="errore">schede.json contiene un errore: ${esc(errorePiano)}. Uso l'ultima versione valida.</div>` : ''}
    ${serveExport() ? '<div class="promemoria"><span>Sono passate 4 settimane: esporta una copia dei dati.</span><button type="button" class="secondario" id="esporta">Esporta</button></div>' : ''}
    <ul class="elenco">${s.esercizi.map((e, i) => {
      const f = corso.esercizi[e.nome];
      const stato = f ? 'fatto' : corso.bozze[e.nome] ? 'bozza' : 'da fare';
      return `<li><button type="button" class="riga" data-es="${i}">${segno(stato)}<span class="centro"><strong>${esc(e.nome)}</strong><span class="tenue">${esc(sintesi(e))}</span></span><span class="valore">${esc(valoreRiga(e, f || ultimaVolta(s.id, e.nome)))}</span></button></li>`;
    }).join('')}</ul>
    <div class="fondo"><button type="button" class="primario" id="termina" ${fatti() ? '' : 'disabled'}>Termina scheda</button></div>`;

  $('data').onclick = (ev) => { try { ev.target.showPicker(); } catch (e) { /* apre comunque il campo */ } };
  $('data').onchange = (ev) => { if (ev.target.value) { corso.data = ev.target.value; corso.dataScelta = true; salvaCorso(); disegna(); } };
  $('vai-storico').onclick = () => vai('storico');
  if ($('esporta')) $('esporta').onclick = esporta;
  app.querySelectorAll('[data-es]').forEach((b) => { b.onclick = () => apriEsercizio(s, +b.dataset.es); });
  app.querySelectorAll('[data-scheda]').forEach((b) => { b.onclick = () => cambiaScheda(b.dataset.scheda); });
  $('termina').onclick = termina;
}

function apriEsercizio(s, i) {
  const e = s.esercizi[i];
  if (e.tipo !== 'spunta') return vai('es/' + i);
  if (corso.esercizi[e.nome]) delete corso.esercizi[e.nome];
  else corso.esercizi[e.nome] = { serie: [], nota: '' };
  salvaCorso(); disegna();
}
async function cambiaScheda(id) {
  if (fatti()) {
    if (!await chiedi(`Hai già salvato ${fatti() === 1 ? 'un esercizio' : fatti() + ' esercizi'} nella scheda ${corso.scheda}. La chiudo e apro la ${id}?`, `Apri la ${id}`)) return;
    if (!concludi()) return;
  } else if (Object.keys(corso.bozze).length && !await chiedi(`I valori non salvati della scheda ${corso.scheda} andranno persi.`, `Apri la ${id}`)) return;
  apri(id); scrivi('corso', corso); disegna(); scrollTo(0, 0);
  invia();
}
async function termina() {
  const s = trovaScheda(corso.scheda);
  const m = s.esercizi.filter((e) => !corso.esercizi[e.nome]).length;
  if (m && !await chiedi(`${m === 1 ? 'Un esercizio non è stato salvato' : m + ' esercizi non sono stati salvati'}. Termino lo stesso la scheda ${s.id}?`, 'Termina')) return;
  if (!concludi()) return;
  const dopo = `La prossima è la ${corso.scheda}`;
  avviso(`Scheda ${s.id} salvata. ${dopo}`);
  disegna(); scrollTo(0, 0);
  if (foglio) avviso(await invia() ? `Scheda ${s.id} salvata e inviata al Foglio. ${dopo}` : `Scheda ${s.id} salvata sul telefono, da inviare al Foglio. ${dopo}`);
}

function vistaEsercizio(i) {
  const s = trovaScheda(corso.scheda);
  const e = s.esercizi[i];
  if (!e || e.tipo === 'spunta') return location.replace('#');
  const u = ultimaVolta(s.id, e.nome);
  const salvato = corso.esercizi[e.nome];
  const b = corso.bozze[e.nome] || (salvato
    ? { serie: salvato.serie.map((x) => ({ kg: x.kg ?? null, rip: x.sec ?? x.rip ?? null })), nota: salvato.nota }
    : { serie: valoriIniziali(e), nota: '' });
  const kg = e.tipo === 'kg';
  const nomeRip = e.tipo === 'secondi' ? 'Secondi' : 'Ripetizioni';
  const passo = (n, campo, v, et) => `<div class="passo"><button type="button" data-n="${n}" data-campo="${campo}" data-verso="-1" aria-label="${et}, serie ${n + 1}: meno">−</button><input type="text" inputmode="${campo === 'kg' ? 'decimal' : 'numeric'}" autocomplete="off" maxlength="6" data-n="${n}" data-campo="${campo}" value="${mostra(v)}" placeholder="–" aria-label="${et}, serie ${n + 1}"><button type="button" data-n="${n}" data-campo="${campo}" data-verso="1" aria-label="${et}, serie ${n + 1}: più">+</button></div>`;

  app.innerHTML = `
    <div class="barra"><button type="button" class="link" id="indietro">${freccia}Scheda ${esc(s.id)}</button></div>
    <div><h1>${esc(e.nome)}</h1>
      <p class="obiettivo">${e.obiettivo ? esc(e.obiettivo) : `${e.serie} serie da ${esc(e.rip)}${e.tipo === 'secondi' ? ' secondi' : ''}`}${e.pausa ? ', pausa ' + esc(e.pausa) : ''}${e.nota ? '<br>' + esc(e.nota) : ''}${e.coppia ? '<br>In coppia con ' + esc(e.coppia) : ''}</p></div>
    <div class="ultima"><div class="tenue">${u ? 'Ultima volta, ' + esc(giorno(u.data).toLowerCase()) : 'Nessun dato precedente'}</div>
      ${u ? `<div class="serie">${u.serie.map((x) => `<span>${esc(serieTesto(x))}</span>`).join('')}</div>${u.nota ? `<p class="nota">${esc(u.nota)}</p>` : ''}` : ''}</div>
    <div class="campi">
      <div class="serie-riga titoli tenue ${kg ? '' : 'uno'}"><span></span>${kg ? '<span>Kg</span>' : ''}<span>${nomeRip}</span></div>
      ${b.serie.map((x, n) => `<div class="serie-riga ${kg ? '' : 'uno'}"><span class="numero">${n + 1}</span>${kg ? passo(n, 'kg', x.kg, 'Kg') : ''}${passo(n, 'rip', x.rip, nomeRip)}</div>`).join('')}
      <div class="quante"><button type="button" class="secondario" id="togli" ${b.serie.length > 1 ? '' : 'disabled'}>Togli serie</button><button type="button" class="secondario" id="aggiungi" ${b.serie.length < 10 ? '' : 'disabled'}>Aggiungi serie</button></div>
    </div>
    <div class="campo-nota"><label for="nota" class="tenue">Nota (facoltativa)</label><input id="nota" type="text" maxlength="200" autocomplete="off" value="${esc(b.nota)}"></div>
    <div class="fondo"><button type="button" class="primario" id="salva">Salva</button></div>`;

  const tieni = () => { corso.bozze[e.nome] = b; salvaCorso(); };
  $('indietro').onclick = indietro;
  app.querySelectorAll('.passo button').forEach((t) => {
    t.onclick = () => {
      const { n, campo, verso } = t.dataset;
      const d = campo === 'kg' ? PASSO_KG : e.tipo === 'secondi' ? 5 : 1;
      const v = Math.max(0, (b.serie[n][campo] ?? 0) + d * verso);
      b.serie[n][campo] = Math.round(v * 100) / 100;
      t.parentNode.querySelector('input').value = mostra(b.serie[n][campo]);
      tieni();
    };
  });
  app.querySelectorAll('.passo input').forEach((t) => {
    t.onfocus = () => t.select();
    t.oninput = () => {
      const v = num(t.value);
      b.serie[t.dataset.n][t.dataset.campo] = v === null ? null : t.dataset.campo === 'kg' ? v : Math.round(v);
      tieni();
    };
    t.onblur = () => { t.value = mostra(b.serie[t.dataset.n][t.dataset.campo]); };
  });
  $('nota').oninput = (ev) => { b.nota = ev.target.value; tieni(); };
  $('togli').onclick = () => { b.serie.pop(); tieni(); disegna(); };
  $('aggiungi').onclick = () => { b.serie.push({ ...b.serie[b.serie.length - 1] }); tieni(); disegna(); };
  $('salva').onclick = async () => {
    const buone = b.serie.filter((x) => x.rip);
    if (!buone.length) return avviso(`Inserisci almeno una serie con ${nomeRip.toLowerCase()}`);
    if (kg && buone.some((x) => x.kg === null) && !await chiedi('In alcune serie mancano i kg. Salvo lo stesso?', 'Salva')) return;
    corso.esercizi[e.nome] = {
      serie: buone.map((x) => (kg ? { kg: x.kg, rip: x.rip } : e.tipo === 'secondi' ? { sec: x.rip } : { rip: x.rip })),
      nota: b.nota.trim()
    };
    delete corso.bozze[e.nome];
    if (salvaCorso()) indietro();
  };
}

function vistaStorico() {
  const attesa = new Set(foglio ? inAttesa().map((s) => s.id) : []);
  app.innerHTML = `
    <div class="barra"><button type="button" class="link" id="indietro">${freccia}Scheda del giorno</button></div>
    <h1>Storico</h1>
    ${storico.length ? `<ul class="elenco">${[...storico].reverse().map((s) => {
      const n = Object.keys(s.esercizi).length;
      return `<li><button type="button" class="riga" data-id="${esc(s.id)}"><span class="disco piccolo" style="--c:${colore(s.scheda)}">${esc(s.scheda)}</span><span class="centro"><strong>${esc(giorno(s.data))}</strong><span class="tenue">${n === 1 ? '1 esercizio' : n + ' esercizi'}, ciclo ${s.ciclo}${attesa.has(s.id) ? ', da inviare' : ''}</span></span></button></li>`;
    }).join('')}</ul>` : '<p class="tenue">Qui compariranno gli allenamenti terminati.</p>'}
    <div class="fondo">
      <button type="button" class="primario" id="vai-foglio">${!foglio ? 'Collega Foglio Google' : attesa.size ? `Foglio Google: ${attesa.size} da inviare` : 'Foglio Google: tutto inviato'}</button>
      <button type="button" class="secondario" id="esporta" ${storico.length ? '' : 'disabled'}>Esporta CSV</button>
      <button type="button" class="secondario" id="ripristina">Ripristina da un file</button>
    </div>`;
  $('indietro').onclick = indietro;
  $('vai-foglio').onclick = () => vai('foglio');
  $('esporta').onclick = esporta;
  $('ripristina').onclick = () => { $('file').value = ''; $('file').click(); };
  app.querySelectorAll('[data-id]').forEach((b) => { b.onclick = () => vai('seduta/' + b.dataset.id); });
}

function vistaSeduta(id) {
  const s = storico.find((x) => x.id === id);
  if (!s) return location.replace('#storico');
  app.innerHTML = `
    <div class="barra"><button type="button" class="link" id="indietro">${freccia}Storico</button></div>
    <div><h1>Scheda ${esc(s.scheda)}</h1><p class="obiettivo">${esc(giorno(s.data, true))}, ciclo ${s.ciclo}</p></div>
    <div>${Object.entries(s.esercizi).map(([n, d]) => `<div class="dettaglio"><strong>${esc(n)}</strong>${d.serie.length ? `<div class="serie">${d.serie.map((x) => `<span>${esc(serieTesto(x))}</span>`).join('')}</div>` : '<div class="tenue">Fatto</div>'}${d.nota ? `<div class="tenue">${esc(d.nota)}</div>` : ''}</div>`).join('')}</div>
    <div class="fondo"><button type="button" class="secondario" id="elimina">Elimina questa seduta</button></div>`;
  $('indietro').onclick = indietro;
  $('elimina').onclick = async () => {
    if (!await chiedi(`Elimino la scheda ${s.scheda} del ${giorno(s.data).toLowerCase()}? Non si può annullare.${foglio && inviate.includes(id) ? ' Nel Foglio Google le righe vanno cancellate a mano.' : ''}`, 'Elimina')) return;
    const resto = storico.filter((x) => x.id !== id);
    if (!scrivi('storico', resto)) return;
    storico = resto;
    if (!fatti() && !Object.keys(corso.bozze).length) { apri(prossima()); scrivi('corso', corso); }
    indietro();
  };
}

/* ---------- Foglio Google ---------- */
const inAttesa = () => { const f = new Set(inviate); return storico.filter((s) => !f.has(s.id)); };
const ERRORI = {
  chiave: 'la chiave non è quella giusta',
  prepara: 'nello script va eseguita la funzione "prepara"',
  rete: 'nessuna connessione, riprovo più tardi',
  risposta: 'risposta non valida: controlla che l\'accesso allo script sia "Chiunque"'
};
async function spedisci(dove, sedute) {
  const stop = new AbortController();
  const t = setTimeout(() => stop.abort(), 40000);
  let testo;
  try {
    // text/plain evita la richiesta preliminare che lo script di Google non sa gestire
    const r = await fetch(dove.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ chiave: dove.chiave, sedute }), signal: stop.signal });
    testo = await r.text();
  } catch (e) { throw new Error('rete'); } finally { clearTimeout(t); }
  let o;
  try { o = JSON.parse(testo); } catch (e) { throw new Error('risposta'); }
  if (!o.ok) throw new Error(o.errore || 'risposta');
  return o.ricevute || [];
}
let invioInCorso = null;
function invia() {
  if (!foglio || !inAttesa().length) return Promise.resolve(true);
  if (!invioInCorso) {
    invioInCorso = (async () => {
      const dove = foglio;
      try {
        let coda;
        while (foglio === dove && (coda = inAttesa()).length) {
          const ok = await spedisci(dove, coda.slice(0, 20));
          if (foglio !== dove) return false;
          const prima = coda.length;
          inviate = [...new Set(inviate.concat(ok))];
          scrivi('inviate', inviate);
          if (inAttesa().length >= prima) throw new Error('risposta');
        }
        erroreInvio = '';
        return true;
      } catch (e) {
        erroreInvio = ERRORI[e.message] || 'il Foglio non ha risposto correttamente, riprovo più tardi';
        return false;
      } finally {
        invioInCorso = null;
        if (/^#(storico|foglio)$/.test(location.hash) && !($('codice') && $('codice').value)) disegna();
      }
    })();
  }
  return invioInCorso;
}
function vistaFoglio() {
  const n = inAttesa().length;
  app.innerHTML = `
    <div class="barra"><button type="button" class="link" id="indietro">${freccia}Storico</button></div>
    <h1>Foglio Google</h1>
    ${foglio ? `<div class="ultima"><strong>Collegato</strong><br>${n ? (n === 1 ? 'Una seduta' : n + ' sedute') + ' da inviare' : 'Tutte le sedute sono state inviate'}${erroreInvio ? '<br>Ultimo invio non riuscito: ' + esc(erroreInvio) : ''}</div>
    <p class="tenue">Le sedute partono da sole quando termini una scheda. Senza rete restano in attesa.</p>
    <div class="fondo">
      ${n ? '<button type="button" class="primario" id="ora">Invia ora</button>' : ''}
      <button type="button" class="secondario" id="tutto" ${storico.length ? '' : 'disabled'}>Invia di nuovo tutto</button>
      <button type="button" class="secondario" id="scollega">Scollega</button>
    </div>` : `<div class="campo-nota"><label for="codice">Incolla qui l'indirizzo dello script e la chiave, anche insieme</label><textarea id="codice" rows="6" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://script.google.com/macros/s/.../exec&#10;pal-..."></textarea></div>
    <p class="tenue">Restano solo su questo telefono. Al collegamento vengono inviate anche le sedute già presenti nello Storico.</p>
    <div class="fondo"><button type="button" class="primario" id="collega">Collega</button></div>`}`;
  $('indietro').onclick = indietro;
  if ($('collega')) $('collega').onclick = async (ev) => {
    const t = $('codice').value;
    const url = t.match(/https:\/\/script\.google\.com\/(?:a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec/);
    const chiave = t.match(/pal-[0-9a-f]{32}/i);
    if (!url) return avviso('Manca l\'indirizzo: deve finire con /exec');
    if (!chiave) return avviso('Manca la chiave: inizia con pal-');
    const nuovo = { url: url[0], chiave: chiave[0].toLowerCase() };
    const b = ev.target; b.disabled = true; b.textContent = 'Controllo...';
    try { await spedisci(nuovo, []); } catch (e) {
      b.disabled = false; b.textContent = 'Collega';
      return avviso('Non collegato: ' + (ERRORI[e.message] || 'il Foglio non risponde'));
    }
    if (!scrivi('foglio', nuovo)) return;
    foglio = nuovo; inviate = []; scrivi('inviate', inviate); erroreInvio = '';
    const quante = inAttesa().length;
    const ok = await invia();
    avviso(!ok ? 'Collegato, ma invio non riuscito' : quante ? `Collegato: ${quante === 1 ? 'una seduta inviata' : quante + ' sedute inviate'}` : 'Collegato');
    if (location.hash === '#foglio') { if ($('codice')) $('codice').value = ''; disegna(); }
  };
  if ($('ora')) $('ora').onclick = inviaOra;
  if ($('tutto')) $('tutto').onclick = async () => {
    if (!await chiedi('Rimando tutto lo Storico? Le sedute già presenti nel Foglio non vengono duplicate.', 'Invia')) return;
    inviate = []; scrivi('inviate', inviate); inviaOra();
  };
  if ($('scollega')) $('scollega').onclick = async () => {
    if (!await chiedi('Scollego il Foglio? I dati già inviati restano lì. Per ricollegarlo servono indirizzo e chiave.', 'Scollega')) return;
    foglio = null; inviate = []; erroreInvio = '';
    scrivi('foglio', null); scrivi('inviate', []); disegna();
  };
}
async function inviaOra() {
  avviso('Invio in corso...');
  avviso(await invia() ? 'Dati inviati al Foglio' : 'Non inviato: ' + erroreInvio);
}

/* ---------- CSV ---------- */
const COLONNE = ['Data', 'Ciclo', 'Scheda', 'Esercizio', 'Serie', 'Kg', 'Ripetizioni', 'Secondi', 'Note', 'Seduta'];
function creaCsv() {
  // L'apostrofo evita che Excel legga come formula una nota che inizia con = + - @
  const cella = (v) => { let t = String(v ?? ''); if (/^[=+\-@']/.test(t)) t = "'" + t; return /[;"\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  const righe = [COLONNE.join(';')];
  storico.forEach((s) => Object.entries(s.esercizi).forEach(([nome, d]) => {
    (d.serie.length ? d.serie : [{}]).forEach((x, i) => righe.push([s.data, s.ciclo, s.scheda, nome, d.serie.length ? i + 1 : '', mostra(x.kg), x.rip ?? '', x.sec ?? '', i ? '' : d.nota, s.id].map(cella).join(';')));
  }));
  return '\uFEFF' + righe.join('\r\n') + '\r\n';
}
function esporta() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([creaCsv()], { type: 'text/csv;charset=utf-8' }));
  a.download = `allenamenti-${oggi()}.csv`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  scrivi('export', Date.now());
  scrivi('exportId', storico[storico.length - 1].id);
  avviso('File CSV creato: controlla nei Download');
  disegna();
}
function leggiCsv(testo) {
  testo = testo.replace(/^\uFEFF/, '');
  const prima = testo.split(/\r?\n/, 1)[0];
  const sep = [';', '\t', ','].sort((a, b) => prima.split(b).length - prima.split(a).length)[0];
  const righe = []; let r = [], c = '', dentro = false;
  for (let i = 0; i < testo.length; i++) {
    const ch = testo[i];
    if (dentro) { if (ch !== '"') c += ch; else if (testo[i + 1] === '"') { c += '"'; i++; } else dentro = false; }
    else if (ch === '"') dentro = true;
    else if (ch === sep) { r.push(c); c = ''; }
    else if (ch === '\n') { r.push(c); righe.push(r); r = []; c = ''; }
    else if (ch !== '\r') c += ch;
  }
  if (c || r.length) { r.push(c); righe.push(r); }
  const t = righe.shift().map((x) => x.trim());
  if (['Data', 'Scheda', 'Esercizio', 'Seduta'].some((x) => !t.includes(x))) throw new Error('colonne');
  const sedute = new Map();
  righe.forEach((v) => {
    if (!v.some((x) => x.trim())) return;
    const g = (k) => (v[t.indexOf(k)] ?? '').trim().replace(/^'(?=[=+\-@'])/, '');
    let data = g('Data'); const m = data.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/);
    if (m) data = `${m[3]}-${due(m[2])}-${due(m[1])}`;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || !g('Seduta') || !g('Esercizio') || !g('Scheda')) throw new Error('riga');
    const id = g('Seduta').replace(/[^\w-]/g, '');
    if (!sedute.has(id)) sedute.set(id, { id, data, ciclo: num(g('Ciclo')) ?? 1, scheda: g('Scheda'), esercizi: {} });
    const es = (sedute.get(id).esercizi[g('Esercizio')] ??= { serie: [], nota: '' });
    if (g('Note')) es.nota = g('Note');
    const rip = num(g('Ripetizioni')), sec = num(g('Secondi')), kg = num(g('Kg'));
    if (sec !== null) es.serie.push({ sec });
    else if (rip !== null) {
      const e = piano.schede.flatMap((x) => x.esercizi).find((x) => x.nome === g('Esercizio'));
      es.serie.push(kg !== null || (e && e.tipo === 'kg') ? { kg, rip } : { rip });
    }
  });
  return [...sedute.values()];
}
$('file').onchange = async (ev) => {
  const f = ev.target.files[0];
  if (!f) return;
  let lette;
  try {
    const b = await f.arrayBuffer(); let testo;
    try { testo = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { testo = new TextDecoder('windows-1252').decode(b); }
    lette = leggiCsv(testo);
  } catch (e) { return avviso('Questo file non è un export dell\'app o è stato modificato'); }
  const ci = new Set(storico.map((s) => s.id));
  const nuove = lette.filter((s) => !ci.has(s.id));
  if (!nuove.length) return avviso('Tutte le sedute del file sono già presenti');
  if (!await chiedi(`Aggiungo ${nuove.length === 1 ? 'una seduta' : nuove.length + ' sedute'} dal file? Quelle già presenti non cambiano.`, 'Aggiungi')) return;
  const tutto = storico.concat(nuove);
  if (!scrivi('storico', tutto)) return;
  storico = tutto; ordina(); scrivi('storico', storico);
  if (!fatti() && !Object.keys(corso.bozze).length) { apri(prossima()); scrivi('corso', corso); }
  avviso('Dati ripristinati'); disegna(); invia();
};

/* ---------- navigazione: funziona anche il tasto indietro del telefono ---------- */
let passi = 0;
function vai(h) { passi++; location.hash = h; }
function indietro() {
  if (passi > 0) { passi--; history.back(); } else { location.replace('#' + (/^#(seduta|foglio)/.test(location.hash) ? 'storico' : '')); }
}
function disegna() {
  if (!piano || !corso) {
    app.innerHTML = `<h1>Schede palestra</h1><p>${errorePiano ? 'schede.json contiene un errore: ' + esc(errorePiano) : 'Per il primo avvio serve la connessione a internet.'}</p>`;
    return;
  }
  document.documentElement.style.setProperty('--accento', colore(corso.scheda));
  const [v, x] = location.hash.slice(1).split('/');
  if (v === 'es') vistaEsercizio(+x);
  else if (v === 'storico') vistaStorico();
  else if (v === 'foglio') vistaFoglio();
  else if (v === 'seduta') vistaSeduta(x);
  else { passi = 0; vistaScheda(); }
}
addEventListener('hashchange', () => { disegna(); scrollTo(0, 0); });
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !piano) return;
  const prima = JSON.stringify(corso);
  preparaCorso();
  if (JSON.stringify(corso) !== prima) disegna();
  invia();
});
addEventListener('online', () => { invia(); });

(async function avvio() {
  if (location.hash && !piano) location.replace('#');
  if (piano) { preparaCorso(); disegna(); }
  const prima = JSON.stringify(piano) + errorePiano;
  await aggiornaPiano();
  if (JSON.stringify(piano) + errorePiano !== prima || !corso) {
    preparaCorso();
    // non ridisegnare sotto le dita se si sta già compilando un esercizio
    if (!location.hash.startsWith('#es')) disegna();
  }
  invia();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
