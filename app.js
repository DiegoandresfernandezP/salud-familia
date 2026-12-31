(() => {
  const KEY = 'cmf_v4', OLD = 'control_medico_familiar_v3', PREFS = 'cmf_prefs', OUT = 'cmf_outbox', LINK = 'cmf_linked';
  const COLS = ['members', 'meds', 'apts', 'exams', 'vitals', 'takes', 'files', 'entries'];
  const MIMES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
  const CHUNK = 700000, MAX_MB = 5;
  const LABELS = { presion: 'Presión arterial', pulso: 'Pulso (lpm)', glucosa: 'Glucosa (mg/dL)', peso: 'Peso (kg)' };
  const STATUS = ['Pendiente', 'Resultado listo', 'Revisado por el médico'];
  const $ = id => document.getElementById(id);
  /* unidad, nombre del envase, aviso de poco inventario sugerido */
  const FORMS_MED = {
    tableta: { label: 'Tabletas o cápsulas', unit: 'tabletas', pack: 'caja', low: 7 },
    liquido: { label: 'Líquido o jarabe', unit: 'ml', pack: 'frasco', low: 20 },
    gotas: { label: 'Gotas', unit: 'gotas', pack: 'frasco', low: 40 },
    inhalador: { label: 'Inhalador', unit: 'puffs', pack: 'inhalador', low: 20 },
    inyeccion: { label: 'Inyección', unit: 'unidades', pack: 'envase', low: 20 },
    crema: { label: 'Crema, gel o ungüento', unit: '', pack: 'tubo', low: 0 }
  };
  const form = m => FORMS_MED[m.form] || FORMS_MED.tableta;
  const guessForm = t => /OFT|OTIC|ÓTIC|GOTAS/i.test(t) ? 'gotas' : /INHAL|AEROSOL|NEBULI/i.test(t) ? 'inhalador' : /INYECT|PARENTERAL/i.test(t) ? 'inyeccion'
    : /CREMA|UNG[UÜ]ENTO|POMADA|GEL|LOCI[OÓ]N/i.test(t) ? 'crema' : /JARABE|SUSPENSI|SOLUCI[OÓ]N|ELIXIR/i.test(t) ? 'liquido' : 'tableta';
  const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const pad = n => String(n).padStart(2, '0');
  const iso = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const hm = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { toast('⚠️ No se pudo guardar en este equipo. Descargue un respaldo.'); } };
  const empty = () => Object.fromEntries(COLS.map(c => [c, []]));

  /* ---------- Datos: limpieza y migración desde la versión anterior ---------- */
  const str = v => String(v ?? '').slice(0, 2000);
  const cid = v => String(v ?? '').replace(/[^\w-]/g, '') || uid('x');
  const date = v => /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';
  const time = v => /^\d{2}:\d{2}$/.test(v) ? v : '';
  const num = (v, d = 0) => Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : d;

  function parseTimes(text) {
    const out = [...String(text ?? '').matchAll(/(\d{1,2})[:h.](\d{2})\s*([ap])?/gi)].map(([, h, m, ap]) => {
      let H = +h;
      if (ap) H = (H % 12) + (ap.toLowerCase() === 'p' ? 12 : 0);
      return H < 24 && +m < 60 ? `${pad(H)}:${m}` : '';
    }).filter(Boolean);
    return out.length ? [...new Set(out)].sort() : ['08:00'];
  }

  const SHAPE = {
    members: r => ({ id: cid(r.id), name: str(r.name), role: str(r.role), bloodType: str(r.bloodType), eps: str(r.eps), allergies: str(r.allergies), conditions: str(r.conditions), emergencyContact: str(r.emergencyContact) }),
    meds: r => ({ id: cid(r.id), personId: cid(r.personId), name: str(r.name), dose: str(r.dose), times: (r.times || []).map(time).filter(Boolean).sort(), notes: str(r.notes), stock: num(r.stock), stockAt: num(r.stockAt), lowThreshold: num(r.lowThreshold, 7), perTake: num(r.perTake, 1) || 1, barcode: str(r.barcode).replace(/\D/g, '').slice(0, 14), boxUnits: num(r.boxUnits), generic: str(r.generic), purpose: str(r.purpose), watch: str(r.watch), form: ['tableta', 'liquido', 'gotas', 'inhalador', 'inyeccion', 'crema'].includes(r.form) ? r.form : 'tableta', invima: str(r.invima), drugClass: str(r.drugClass) }),
    entries: r => ({ id: cid(r.id), medId: cid(r.medId), qty: Number(r.qty) || 0, kind: ['inicial', 'compra', 'ajuste'].includes(r.kind) ? r.kind : 'ajuste', date: date(r.date), ts: num(r.ts) }),
    apts: r => ({ id: cid(r.id), personId: cid(r.personId), specialty: str(r.specialty), doctor: str(r.doctor), date: date(r.date), time: time(r.time), location: str(r.location), prep: str(r.prep), questions: str(r.questions), postNotes: str(r.postNotes), checklist: Object.fromEntries(['ayuno', 'orden', 'autorizacion', 'documento'].map(k => [k, !!r.checklist?.[k]])) }),
    exams: r => ({ id: cid(r.id), personId: cid(r.personId), title: str(r.title), date: date(r.date), status: STATUS.includes(r.status) ? r.status : STATUS[0], notes: str(r.notes) }),
    vitals: r => ({ id: cid(r.id), personId: cid(r.personId), type: LABELS[r.type] ? r.type : 'presion', value: str(r.value), date: date(r.date), note: str(r.note) }),
    takes: r => ({ id: cid(r.id), medId: cid(r.medId), date: date(r.date), slot: time(r.slot), at: str(r.at), ts: num(r.ts), counted: !!r.counted, qty: num(r.qty, 1) }),
    files: r => ({ id: cid(r.id), col: ['exams', 'apts', 'meds'].includes(r.col) ? r.col : 'exams', parentId: cid(r.parentId), name: str(r.name), mime: MIMES.includes(r.mime) ? r.mime : 'application/pdf', parts: Math.min(20, num(r.parts, 1)), ts: num(r.ts) })
  };

  function normalize(raw) {
    const out = empty();
    if (raw.version === 4) { COLS.forEach(c => out[c] = (raw[c] || []).map(SHAPE[c])); return out; }
    out.members = (raw.members || []).map(SHAPE.members);
    const pid = name => {
      let m = out.members.find(x => x.name === name);
      if (!m) out.members.push(m = SHAPE.members({ id: uid('mem'), name: name || 'Familiar' }));
      return m.id;
    };
    const conv = (list, col, extra) => (list || []).map(r => SHAPE[col]({ ...r, personId: pid(r.person), ...(extra ? extra(r) : {}) }));
    out.meds = conv(raw.medications, 'meds', r => ({ times: parseTimes(r.schedule), stockAt: Date.now() }));
    out.apts = conv(raw.appointments, 'apts');
    out.exams = conv(raw.exams, 'exams');
    out.vitals = conv(raw.vitals, 'vitals');
    Object.entries(raw.takenLog || {}).forEach(([d, map]) => Object.entries(map).forEach(([medId, at]) => {
      const med = out.meds.find(m => m.id === medId);
      if (med) out.takes.push(SHAPE.takes({ id: `${d}_${medId}_${med.times[0].replace(':', '')}`, medId, date: d, slot: med.times[0], at, ts: 0, counted: true }));
    }));
    return out;
  }

  function load() {
    const cur = read(KEY, null);
    if (cur) return normalize(cur);
    const old = read(OLD, null);
    return old ? normalize(old) : empty();
  }

  let data = load();
  const prefs = { person: 'all', tab: 'hoy', view: 'cuidador', font: 'normal', contrast: false, ...read(PREFS, {}) };
  const open = new Set();
  let cloud = null, user = null;

  const save = () => write(KEY, { version: 4, ...data });
  const savePrefs = () => write(PREFS, prefs);

  /* Todo cambio pasa por aquí: guarda en el equipo y envía a la nube (o lo deja en cola). */
  function send(op) {
    if (!window.CMF_CONFIG) return;
    if (cloud?.ready) cloud.apply(op);
    else if (localStorage.getItem(LINK)) write(OUT, [...read(OUT, []), op]);
  }
  function put(col, rec) {
    rec = SHAPE[col](rec);
    const i = data[col].findIndex(x => x.id === rec.id);
    if (i < 0) data[col].push(rec); else data[col][i] = rec;
    save(); send({ col, id: rec.id, rec });
    return rec;
  }
  function del(col, id) {
    const gone = data[col].find(x => x.id === id);
    data[col] = data[col].filter(x => x.id !== id);
    save(); send({ col, id, rec: null });
    if (col === 'files' && gone) dropContent(gone);
    else data.files.filter(f => f.col === col && f.parentId === id).forEach(f => del('files', f.id));
  }

  /* ---------- Adjuntos: el contenido va en IndexedDB y, en la nube, en trozos ---------- */
  const idb = new Promise((ok, no) => {
    const q = indexedDB.open('cmf_files', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('f');
    q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error);
  });
  const store = async (mode, fn) => {
    const tx = (await idb).transaction('f', mode), q = fn(tx.objectStore('f'));
    return new Promise((ok, no) => { tx.oncomplete = () => ok(q.result); tx.onabort = () => no(tx.error); });
  };
  const PEND = 'cmf_pending';
  const getContent = id => store('readonly', s => s.get(id));
  const slice = (text, n) => Array.from({ length: n }, (_, i) => text.slice(i * CHUNK, (i + 1) * CHUNK));

  async function addFile(col, parentId, name, dataUrl) {
    const [, mime, b64] = dataUrl.match(/^data:([^;]+);base64,(.*)$/) || [];
    if (!MIMES.includes(mime)) throw new Error('tipo');
    const rec = { id: uid('f'), col, parentId, name, mime, parts: Math.ceil(b64.length / CHUNK), ts: Date.now() };
    await store('readwrite', s => s.put(b64, rec.id));
    if (window.CMF_CONFIG) write(PEND, [...read(PEND, []), rec.id]);
    put('files', rec); flushFiles();
  }
  function flushFiles() {
    if (!cloud?.ready) return;
    read(PEND, []).forEach(async id => {
      const f = data.files.find(x => x.id === id), b64 = await getContent(id);
      const done = () => write(PEND, read(PEND, []).filter(x => x !== id));
      if (!f || !b64) return done();
      try { // se marca como subido solo cuando el servidor confirma todos los trozos
        await Promise.all(slice(b64, f.parts).map((d, i) => cloud.apply({ col: 'chunks', id: `${id}_${i}`, rec: { data: d } })));
        done();
      } catch {}
    });
  }
  function dropContent(f) {
    store('readwrite', s => s.delete(f.id)).catch(() => {});
    for (let i = 0; i < f.parts; i++) send({ col: 'chunks', id: `${f.id}_${i}`, rec: null });
  }
  async function loadContent(f) {
    let b64 = await getContent(f.id);
    if (!b64 && cloud?.ready) {
      const parts = await Promise.all([...Array(f.parts)].map((_, i) => cloud.chunk(`${f.id}_${i}`)));
      if (parts.every(Boolean)) { b64 = parts.join(''); await store('readwrite', s => s.put(b64, f.id)); }
    }
    return b64;
  }

  const readURL = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(blob); });
  async function shrink(file) {
    const img = await createImageBitmap(file);
    for (let side = 1800, q = 0.8; ; side *= 0.85, q = Math.max(0.6, q - 0.05)) {
      const k = Math.min(1, side / Math.max(img.width, img.height));
      const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      const url = c.toDataURL('image/jpeg', q);
      if (url.length < 900000 || side < 900) return url;
    }
  }

  let target = null, viewUrl = null;
  async function onPick(input) {
    const list = [...input.files];
    for (const file of list) {
      try {
        const pdf = file.type === 'application/pdf';
        if (!pdf && !file.type.startsWith('image/')) { toast('Solo se admiten fotos o PDF.'); continue; }
        if (pdf && file.size > MAX_MB * 1048576) { toast(`El PDF supera ${MAX_MB} MB. Tome foto de las páginas.`); continue; }
        await addFile(...target, file.name || 'foto.jpg', pdf ? await readURL(file) : await shrink(file));
        toast('Archivo adjuntado');
      } catch { toast('No se pudo adjuntar ese archivo.'); }
    }
    input.value = ''; renderAll();
  }

  async function viewFile(id) {
    const f = data.files.find(x => x.id === id);
    if (!f) return;
    let b64;
    try { b64 = await loadContent(f); } catch {}
    if (!b64) return toast('Todavía no está disponible. Revise la conexión y la sesión en ambos equipos.');
    URL.revokeObjectURL(viewUrl);
    viewUrl = URL.createObjectURL(new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], { type: f.mime }));
    $('file-title').textContent = f.name;
    $('file-image').classList.toggle('hidden', f.mime === 'application/pdf');
    if (f.mime !== 'application/pdf') $('file-image').src = viewUrl; else $('file-image').removeAttribute('src');
    Object.assign($('file-link'), { href: viewUrl, download: f.name });
    openModal('modal-file');
  }

  const attachments = (col, id) => {
    const list = data.files.filter(f => f.col === col && f.parentId === id).sort((a, b) => a.ts - b.ts);
    return `<div class="space-y-2 pt-2 border-t" style="border-color:var(--cm-border)">
      ${list.map(f => `<div class="flex items-center gap-2"><button type="button" data-view-file="${f.id}" class="cm-btn cm-btn-soft cm-btn-sm flex-1 min-w-0" style="justify-content:flex-start">${f.mime === 'application/pdf' ? '📄' : '🖼️'} <span class="truncate">${esc(f.name)}</span></button><button type="button" data-del="files:${f.id}" class="cm-btn cm-btn-danger cm-btn-sm" aria-label="Eliminar archivo">×</button></div>`).join('')}
      <div class="flex flex-wrap gap-2">${btn('photo', `${col}:${id}`, '📷 Tomar foto')}${btn('attach', `${col}:${id}`, '📎 Subir foto o PDF')}</div></div>`;
  };

  /* ---------- Ayudas ---------- */
  const member = id => data.members.find(m => m.id === id);
  const nameOf = id => member(id)?.name || 'Sin asignar';
  const visible = list => list.filter(x => prefs.person === 'all' || x.personId === prefs.person);
  const stockOf = med => Math.max(0, med.stock - data.takes.filter(t => t.medId === med.id && t.counted && t.ts > med.stockAt).reduce((s, t) => s + t.qty, 0));
  const fmt = n => Number(n.toFixed(2)).toLocaleString('es-CO');
  const addEntry = (medId, qty, kind) => qty && put('entries', { id: uid('e'), medId, qty, kind, date: iso(), ts: Date.now() });
  const takeId = (medId, slot, d = iso()) => `${d}_${medId}_${slot.replace(':', '')}`;
  const byWhen = (a, b) => (a.date + a.time).localeCompare(b.date + b.time);
  const isPast = a => `${a.date}T${a.time || '23:59'}` < `${iso()}T${hm()}`;
  const h12 = t => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${(h % 12) || 12}:${pad(m)} ${h < 12 ? 'a. m.' : 'p. m.'}`; };
  const human = d => d ? new Date(d + 'T12:00').toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const note = t => `<p class="text-sm italic py-3 text-center" style="color:var(--cm-muted)">${t}</p>`;
  const chip = t => `<span class="text-xs font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full" style="background:var(--cm-surface-alt)">${esc(t)}</span>`;
  const btn = (attr, val, text, kind = 'soft') => `<button type="button" data-${attr}="${esc(val)}" class="cm-btn cm-btn-${kind} cm-btn-sm">${text}</button>`;
  const del_ = (col, id) => btn('del', `${col}:${id}`, 'Eliminar', 'danger');

  function toast(msg) {
    const el = $('cm-toast');
    el.textContent = msg; el.classList.add('show');
    clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 3200);
  }
  const openModal = id => $(id).classList.remove('hidden');
  const closeModal = id => $(id).classList.add('hidden');

  function stockBadge(m) {
    if (!form(m).unit) return '';
    const n = stockOf(m), low = n <= m.lowThreshold;
    return `<span class="inline-flex px-2.5 py-1 rounded-full text-xs font-semibold" style="background:var(--cm-${low ? 'warn-soft' : 'surface-alt'});color:var(--cm-${low ? 'warn' : 'muted'})">Quedan ${fmt(n)} ${form(m).unit}${low ? ' · Reponer pronto' : ''}</span>`;
  }

  /* ---------- Pantallas ---------- */
  function renderHeader() {
    if (prefs.person !== 'all' && !member(prefs.person)) prefs.person = 'all';
    document.body.dataset.viewMode = prefs.view;
    document.documentElement.dataset.fontScale = prefs.font;
    document.documentElement.dataset.contrast = prefs.contrast ? 'high' : 'normal';
    const mark = (el, on) => { el.classList.toggle('cm-btn-primary', on); el.classList.toggle('cm-btn-soft', !on); el.setAttribute('aria-pressed', on); };
    mark($('btn-mode-paciente'), prefs.view === 'paciente');
    mark($('btn-mode-cuidador'), prefs.view === 'cuidador');
    mark($('btn-toggle-contrast'), prefs.contrast);
    document.querySelectorAll('[data-font]').forEach(b => mark(b, b.dataset.font === prefs.font));
    $('header-date').textContent = new Date().toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const pills = [['all', 'Todos'], ...data.members.map(m => [m.id, m.name])]
      .map(([id, n]) => `<button type="button" data-person="${id}" class="person-pill ${prefs.person === id ? 'active' : ''}">${esc(n)}</button>`);
    $('person-filter-bar').innerHTML = pills.join('') + '<button type="button" id="btn-add-member" class="person-pill caregiver-only" style="border-style:dashed">+ Familiar</button>';
    const opts = data.members.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('');
    ['med-person', 'apt-person', 'exam-person', 'vital-person'].forEach(id => {
      const sel = $(id), v = sel.value;
      sel.innerHTML = opts;
      if (member(v)) sel.value = v;
    });
  }

  function renderTabs() {
    const tab = prefs.view === 'paciente' ? 'hoy' : prefs.tab;
    document.querySelectorAll('.tab-btn').forEach(b => { const on = b.dataset.tab === tab; b.classList.toggle('active', on); b.setAttribute('aria-selected', on); });
    ['hoy', 'medicamentos', 'citas', 'examenes', 'signos'].forEach(id => $('panel-' + id).classList.toggle('hidden', id !== tab));
  }

  function renderToday() {
    const doses = visible(data.meds).flatMap(m => m.times.map(slot => ({ m, slot, take: data.takes.find(t => t.id === takeId(m.id, slot)) })))
      .sort((a, b) => a.slot.localeCompare(b.slot));
    $('today-meds-subtitle').textContent = prefs.person === 'all' ? 'Toda la familia, en orden de hora' : `Solo para ${nameOf(prefs.person)}`;
    $('today-meds-badge').textContent = `${doses.filter(d => d.take).length}/${doses.length} tomados`;
    $('today-meds-list').innerHTML = doses.map(({ m, slot, take }) => {
      const late = !take && slot < hm();
      return `<div class="p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3" style="background:var(--cm-${take ? 'accent-soft' : late ? 'warn-soft' : 'bg'});border-color:var(--cm-${take ? 'accent' : late ? 'warn' : 'border'})">
        <div class="space-y-1">
          <div class="flex flex-wrap items-center gap-2">${chip(nameOf(m.personId))}<span class="text-sm font-semibold tabular-nums">${h12(slot)}</span>${late ? '<strong class="text-sm" style="color:var(--cm-warn)">Atrasado</strong>' : ''}</div>
          <p class="font-serif-editorial text-xl font-semibold">${esc(m.name)} <span class="text-base font-normal" style="color:var(--cm-muted)">· ${esc(m.dose)}</span></p>
          ${form(m).unit ? `<p class="text-sm font-semibold">Tomar o aplicar: ${fmt(m.perTake)} ${form(m).unit}</p>` : ''}
          ${m.notes ? `<p class="text-sm" style="color:var(--cm-muted)">${esc(m.notes)}</p>` : ''}
          ${stockBadge(m)}
        </div>
        ${take ? `<div class="text-center"><p class="font-semibold" style="color:var(--cm-accent)">✓ Hecho · ${esc(take.at)}</p><button type="button" data-undo="${take.id}" class="text-sm underline p-2">Deshacer</button></div>`
          : `<button type="button" data-take="${m.id}|${slot}" class="cm-btn cm-btn-primary w-full sm:w-auto">${!m.form || m.form === 'tableta' || m.form === 'liquido' ? 'Ya lo tomé' : 'Ya lo usé'}</button>`}
      </div>`;
    }).join('') || note(data.members.length ? 'No hay medicamentos para hoy.' : 'Empiece con el botón “+ Familiar” o importe un respaldo en Ajustes.');

    const next = visible(data.apts).filter(a => !isPast(a)).sort(byWhen)[0];
    $('today-next-apt').innerHTML = next ? `<div class="p-4 rounded-xl space-y-2" style="background:var(--cm-info-soft)">
      <p class="text-xs font-bold uppercase" style="color:var(--cm-info)">${esc(nameOf(next.personId))} · ${human(next.date)} · ${h12(next.time)}</p>
      <p class="font-serif-editorial text-xl font-semibold">${esc(next.specialty)}${next.doctor ? ` — ${esc(next.doctor)}` : ''}</p>
      ${next.location ? `<p class="text-sm">${esc(next.location)}</p>` : ''}${next.prep ? `<p class="text-sm font-medium">Recordar: ${esc(next.prep)}</p>` : ''}
      <div class="flex flex-wrap gap-2">${btn('gcal-apt', next.id, 'Google Calendar')}${btn('ics-apt', next.id, 'Otro calendario (.ics)')}</div></div>` : note('No hay citas próximas.');

    const mem = data.members.filter(m => prefs.person === 'all' || m.id === prefs.person);
    $('emergency-card-section').innerHTML = `<div class="grid grid-cols-1 md:grid-cols-2 gap-3">${mem.map(m => `
      <div class="cm-card p-4 border-l-4 space-y-1 text-sm" style="border-left-color:var(--cm-danger)">
        <div class="flex items-start justify-between gap-2">
          <p class="font-serif-editorial text-lg font-semibold">🚑 ${esc(m.name)} <span class="text-sm font-normal">· ${esc(m.role || 'Familiar')}</span></p>
          <button type="button" data-edit-member="${m.id}" class="cm-btn cm-btn-soft cm-btn-sm caregiver-only">Editar</button>
        </div>
        <p>Sangre: <strong>${esc(m.bloodType || '—')}</strong> · EPS: <strong>${esc(m.eps || '—')}</strong></p>
        <p><strong>Alergias:</strong> ${esc(m.allergies || 'Sin registrar')}</p>
        ${m.conditions ? `<p><strong>Condiciones:</strong> ${esc(m.conditions)}</p>` : ''}
        <p><strong>Urgencias:</strong> ${esc(m.emergencyContact || 'Sin registrar')}</p>
      </div>`).join('')}</div>`;
  }

  function renderMeds() {
    $('meds-list').innerHTML = visible(data.meds).map(m => `<article class="cm-card p-5 space-y-2">
      <div class="flex justify-between gap-2">${chip(nameOf(m.personId))}<span class="text-sm font-semibold" style="color:var(--cm-accent)">${m.times.map(h12).join(' · ')}</span></div>
      <h3 class="font-serif-editorial text-xl font-semibold">${esc(m.name)}</h3>
      <p style="color:var(--cm-muted)">Dosis: ${esc(m.dose)}</p>${m.notes ? `<p class="text-sm">${esc(m.notes)}</p>` : ''}
      <div>${stockBadge(m)}</div>
      ${inventory(m)}
      <details class="text-sm"><summary class="underline py-2">ℹ️ Información del medicamento</summary>
        <div class="space-y-2">
          ${m.generic ? `<p><strong>Principio activo:</strong> ${esc(m.generic)}</p>` : ''}
          ${m.drugClass ? `<p><strong>Tipo de medicamento:</strong> ${esc(m.drugClass)}</p>` : ''}
          ${m.invima ? `<p><strong>Registro:</strong> ${esc(m.invima)}</p>` : ''}
          <p><strong>Para qué lo toma:</strong> ${esc(m.purpose || 'Sin registrar')}</p>
          <p><strong>Qué vigilar:</strong> ${esc(m.watch || 'Sin registrar. Pregunte al médico o farmacéutico.')}</p>
          <a class="cm-btn cm-btn-soft cm-btn-sm" target="_blank" rel="noopener" href="https://www.google.com/search?q=${encodeURIComponent('site:medlineplus.gov/spanish ' + (m.generic || m.name))}">Qué es y efectos secundarios (MedlinePlus)</a>
          <a class="cm-btn cm-btn-soft cm-btn-sm" target="_blank" rel="noopener" href="https://www.google.com/search?q=${encodeURIComponent('site:vademecum.es/colombia ' + m.name)}">Ficha en Vademécum Colombia</a>
          <p style="color:var(--cm-muted)">No suspenda ni cambie la dosis sin hablar con el médico.</p>
        </div></details>
      <div class="flex flex-wrap gap-2 pt-2">${btn('restock', m.id, '+ Reponer')}${btn('edit', 'meds:' + m.id, 'Editar')}${del_('meds', m.id)}</div>
      <details class="text-sm"><summary class="underline py-2">Poner recordatorio diario en el calendario</summary>
        <div class="flex flex-wrap gap-2 pt-1">${m.times.map(t => btn('gcal-med', `${m.id}|${t}`, `Google ${h12(t)}`)).join('')}${btn('ics-med', m.id, 'Archivo .ics')}</div></details>
      ${attachments('meds', m.id)}
    </article>`).join('') || note('No hay medicamentos registrados.');

    const ids = new Set(visible(data.meds).map(m => m.id));
    const days = [...Array(7)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - i); return iso(d); });
    $('history-list').innerHTML = days.map(d => {
      const list = data.takes.filter(t => t.date === d && ids.has(t.medId)).sort((a, b) => a.slot.localeCompare(b.slot));
      return list.length ? `<div><p class="font-semibold">${human(d)}</p>${list.map(t => { const m = data.meds.find(x => x.id === t.medId); return `<p>✓ ${esc(nameOf(m.personId))} · ${esc(m.name)} (toma de ${h12(t.slot)}), marcado ${esc(t.at)}</p>`; }).join('')}</div>` : '';
    }).join('') || note('Aún no hay tomas registradas.');
  }

  function renderApts() {
    if (document.activeElement?.matches('[data-field]')) return; // no interrumpir a quien escribe
    const all = visible(data.apts).sort(byWhen);
    $('apts-list').innerHTML = [...all.filter(a => !isPast(a)), ...all.filter(isPast).reverse()].map(a => `<article class="cm-card p-5 space-y-3" ${isPast(a) ? 'style="opacity:.75"' : ''}>
      <div class="flex flex-wrap items-center gap-2">${chip(nameOf(a.personId))}${isPast(a) ? chip('Pasada') : ''}<span class="text-sm font-semibold">${human(a.date)} · ${h12(a.time)}</span></div>
      <h3 class="font-serif-editorial text-xl font-semibold">${esc(a.specialty)}${a.doctor ? ` — ${esc(a.doctor)}` : ''}</h3>
      ${a.location ? `<p class="text-sm">${esc(a.location)}</p>` : ''}${a.prep ? `<p class="text-sm font-medium" style="color:var(--cm-accent)">Llevar: ${esc(a.prep)}</p>` : ''}
      <div class="flex flex-wrap gap-2">${btn('toggle', a.id, open.has(a.id) ? 'Ocultar notas' : 'Checklist y notas')}${btn('gcal-apt', a.id, 'Google Calendar')}${btn('ics-apt', a.id, '.ics')}${btn('edit', 'apts:' + a.id, 'Editar')}${del_('apts', a.id)}</div>
      ${open.has(a.id) ? `<div class="pt-3 border-t space-y-3" style="border-color:var(--cm-border)">
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">${[['ayuno', 'Ayuno'], ['orden', 'Orden médica'], ['autorizacion', 'Autorización'], ['documento', 'Cédula']].map(([k, l]) => `<label class="flex items-center gap-2 p-2.5 rounded-xl border"><input type="checkbox" data-check="${a.id}:${k}" ${a.checklist[k] ? 'checked' : ''} class="w-5 h-5"> ${l}</label>`).join('')}</div>
        ${[['questions', 'Preguntas para el doctor'], ['postNotes', 'Notas después de la consulta']].map(([k, l]) => `<label class="block text-sm font-semibold">${l}<textarea rows="3" data-field="${a.id}:${k}" class="cm-input mt-1">${esc(a[k])}</textarea></label>`).join('')}
      </div>` : ''}
      ${attachments('apts', a.id)}
    </article>`).join('') || note('No hay citas agendadas.');
  }

  function renderExams() {
    const color = s => s === STATUS[2] ? 'accent' : s === STATUS[1] ? 'info' : 'warn';
    $('exams-list').innerHTML = visible(data.exams).sort((a, b) => b.date.localeCompare(a.date)).map(e => `<article class="cm-card p-5 space-y-2">
      <div class="flex flex-wrap items-center gap-2">${chip(nameOf(e.personId))}<span class="text-sm">${human(e.date)}</span><span class="text-xs font-semibold px-2.5 py-1 rounded-full" style="background:var(--cm-${color(e.status)}-soft);color:var(--cm-${color(e.status)})">${e.status}</span></div>
      <h3 class="font-serif-editorial text-xl font-semibold">${esc(e.title)}</h3>${e.notes ? `<p class="text-sm">${esc(e.notes)}</p>` : ''}
      <div class="flex flex-wrap gap-2">${btn('cycle', e.id, 'Cambiar estado')}${btn('edit', 'exams:' + e.id, 'Editar')}${del_('exams', e.id)}</div>
      ${attachments('exams', e.id)}
    </article>`).join('') || note('No hay exámenes registrados.');
  }

  function renderVitals() {
    const type = $('vital-chart-type').value;
    $('vitals-history-list').innerHTML = visible(data.vitals).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10).map(v => `
      <div class="p-3 rounded-xl border flex items-center justify-between gap-3" style="border-color:var(--cm-border)">
        <div><p class="text-sm font-semibold">${esc(nameOf(v.personId))} · ${LABELS[v.type]}: ${esc(v.value)}</p><p class="text-xs">${human(v.date)}${v.note ? ` · ${esc(v.note)}` : ''}</p></div>
        ${del_('vitals', v.id)}
      </div>`).join('') || note('Aún no hay mediciones.');
    const series = visible(data.vitals).filter(v => v.type === type).map(v => ({ ...v, n: parseFloat(v.value.replace(',', '.')) })).filter(v => Number.isFinite(v.n)).sort((a, b) => a.date.localeCompare(b.date)).slice(-8);
    const box = $('vitals-chart-container');
    if (new Set(series.map(s => s.personId)).size > 1) return box.innerHTML = note('Elija una persona arriba para ver su tendencia.');
    if (series.length < 2) return box.innerHTML = note('Se necesitan al menos 2 mediciones de este tipo.');
    const W = 360, H = 190, P = 30, ys = series.map(s => s.n), lo = Math.min(...ys) - 4, hi = Math.max(...ys) + 4;
    const pts = series.map((s, i) => ({ ...s, x: P + i / (series.length - 1) * (W - 2 * P), y: H - P - (s.n - lo) / (hi - lo) * (H - 2 * P) }));
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" class="w-full h-auto" role="img" aria-label="Tendencia de ${LABELS[type]}">
      <polyline points="${pts.map(p => `${p.x},${p.y}`).join(' ')}" fill="none" stroke="var(--cm-accent)" stroke-width="3"/>
      ${pts.map(p => `<circle cx="${p.x}" cy="${p.y}" r="5" fill="var(--cm-accent)"/><text x="${p.x}" y="${p.y - 10}" text-anchor="middle" font-size="11" fill="var(--cm-text)">${esc(p.value)}</text><text x="${p.x}" y="${H - 8}" text-anchor="middle" font-size="10" fill="var(--cm-muted)">${p.date.slice(5)}</text>`).join('')}</svg>`;
  }

  function renderAll() { renderHeader(); renderTabs(); renderToday(); renderMeds(); renderApts(); renderExams(); renderVitals(); }

  /* ---------- Calendario ---------- */
  const stamp = (d, t) => d.replace(/-/g, '') + 'T' + t.replace(':', '') + '00';
  const plus = (d, t, min) => { const x = new Date(`${d}T${t}`); x.setMinutes(x.getMinutes() + min); return stamp(iso(x), hm(x)); };
  const icsText = s => String(s ?? '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
  const aptEvent = a => ({ id: a.id, title: `Cita ${a.specialty} - ${nameOf(a.personId)}`, d: a.date, t: a.time || '09:00', min: 60, place: a.location, desc: [a.prep, a.doctor && 'Médico: ' + a.doctor].filter(Boolean).join(' | '), alarms: ['-P1D', '-PT2H'] });
  const medEvent = (m, t) => ({ id: m.id + t.replace(':', ''), title: `${nameOf(m.personId)}: ${m.name} ${m.dose}`, d: iso(), t, min: 15, place: '', desc: m.notes, alarms: ['PT0M'], daily: true });

  function downloadFile(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function ics(name, events) {
    const now = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '');
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Control Medico Familiar//ES'];
    events.forEach(e => lines.push('BEGIN:VEVENT', `UID:${e.id}@control-medico`, `DTSTAMP:${now}`, `DTSTART:${stamp(e.d, e.t)}`, `DTEND:${plus(e.d, e.t, e.min)}`,
      ...(e.daily ? ['RRULE:FREQ=DAILY'] : []), `SUMMARY:${icsText(e.title)}`, `LOCATION:${icsText(e.place)}`, `DESCRIPTION:${icsText(e.desc)}`,
      ...e.alarms.flatMap(a => ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(e.title)}`, `TRIGGER:${a}`, 'END:VALARM']), 'END:VEVENT'));
    lines.push('END:VCALENDAR');
    downloadFile(name, lines.join('\r\n'), 'text/calendar;charset=utf-8');
  }
  function gcal(e) {
    const q = new URLSearchParams({ action: 'TEMPLATE', text: e.title, dates: `${stamp(e.d, e.t)}/${plus(e.d, e.t, e.min)}`, details: e.desc || '', location: e.place || '', ctz: Intl.DateTimeFormat().resolvedOptions().timeZone });
    if (e.daily) q.set('recur', 'RRULE:FREQ=DAILY');
    window.open('https://calendar.google.com/calendar/render?' + q, '_blank', 'noopener');
  }

  function summary() {
    const out = ['RESUMEN MÉDICO FAMILIAR', `Fecha: ${human(iso())}`, ''];
    const since = new Date(); since.setDate(since.getDate() - 6);
    data.members.filter(m => prefs.person === 'all' || m.id === prefs.person).forEach(p => {
      const of = col => data[col].filter(x => x.personId === p.id);
      out.push(`👤 ${p.name} (${p.role || 'Familiar'})`, `Sangre: ${p.bloodType || '—'} | EPS: ${p.eps || '—'} | Alergias: ${p.allergies || 'Sin registrar'}`);
      if (p.conditions) out.push(`Condiciones: ${p.conditions}`);
      of('meds').forEach(m => out.push(`- ${m.name} ${m.dose} (${m.times.map(h12).join(', ')}) · quedan ${stockOf(m)} · tomas marcadas en 7 días: ${data.takes.filter(t => t.medId === m.id && t.date >= iso(since)).length}`));
      of('apts').filter(a => !isPast(a)).sort(byWhen).forEach(a => out.push(`Cita: ${a.specialty}, ${human(a.date)} ${h12(a.time)}`));
      of('vitals').sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5).forEach(v => out.push(`${LABELS[v.type]}: ${v.value} (${human(v.date)})`));
      out.push('');
    });
    return out.join('\n').trim();
  }

  function inventory(m) {
    if (!form(m).unit) return '<p class="text-sm">Este tipo no lleva conteo; solo se registra cada aplicación.</p>';
    const list = data.entries.filter(e => e.medId === m.id).sort((a, b) => b.ts - a.ts);
    const bought = list.filter(e => e.kind !== 'ajuste').reduce((s, e) => s + e.qty, 0);
    const used = data.takes.filter(t => t.medId === m.id && t.counted).reduce((s, t) => s + t.qty, 0);
    const left = stockOf(m), daily = m.times.length * m.perTake;
    const names = { inicial: 'Inicial', compra: 'Entrada', ajuste: 'Ajuste' };
    return `<div class="text-sm space-y-1">
      <p>Entraron <strong>${fmt(bought)}</strong> · Usado <strong>${fmt(used)}</strong> · Quedan <strong>${fmt(left)}</strong> ${form(m).unit}${m.form === 'gotas' ? ' (aprox.)' : ''}</p>
      ${daily ? `<p>Alcanza para unos <strong>${Math.floor(left / daily + 1e-9)} días</strong>.</p>` : ''}
      ${list.length ? `<details><summary class="underline py-1">Ver entradas y ajustes</summary>${list.slice(0, 15).map(e => `<p>${human(e.date)} · ${names[e.kind]}: ${e.qty > 0 ? '+' : ''}${fmt(e.qty)}</p>`).join('')}</details>` : ''}
    </div>`;
  }

  function openRestock(id) {
    const m = data.meds.find(x => x.id === id);
    $('restock-med-id').value = m.id; $('restock-amount').value = stockOf(m);
    $('restock-med-name').textContent = `${m.name} (${nameOf(m.personId)}) · Quedan ${fmt(stockOf(m))} ${form(m).unit}`;
    $('btn-add-box').textContent = `Sumar un ${form(m).pack === 'caja' ? 'paquete (caja)' : form(m).pack} (+${fmt(m.boxUnits)} ${form(m).unit})`;
    $('btn-add-box').classList.toggle('hidden', !m.boxUnits);
    openModal('modal-restock');
  }

  /* ---------- Código de barras ---------- */
  let stream = null, scanMode = 'list';
  function stopScan() { stream?.getTracks().forEach(t => t.stop()); stream = null; closeModal('modal-scan'); }
  async function startScan(mode) {
    scanMode = mode;
    $('scan-code').value = '';
    $('scan-choices').innerHTML = '';
    openModal('modal-scan');
    const video = $('scan-video');
    video.classList.add('hidden');
    if (!('BarcodeDetector' in window) || !navigator.mediaDevices) return $('scan-msg').textContent = 'Este equipo no puede leer códigos con la cámara. Escriba los números.';
    try {
      const detector = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'itf', 'code_128'] });
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      if ($('modal-scan').classList.contains('hidden')) return s.getTracks().forEach(t => t.stop());
      stream = s; video.srcObject = s; video.classList.remove('hidden'); await video.play();
      $('scan-msg').textContent = 'Apunte al código de barras de la caja.';
      let last = '';
      while (stream === s) {
        const code = (await detector.detect(video).catch(() => []))[0]?.rawValue?.replace(/\D/g, '');
        // dos lecturas iguales seguidas para evitar errores
        if (code && code.length >= 8 && code === last && stream === s) return found(code);
        last = code || last;
        await new Promise(r => setTimeout(r, 200));
      }
    } catch { $('scan-msg').textContent = 'No se pudo usar la cámara. Revise el permiso o escriba los números.'; }
  }
  function found(code) {
    code = code.replace(/\D/g, '').slice(0, 14);
    if (code.length < 8) return toast('El código debe tener al menos 8 números.');
    stream?.getTracks().forEach(t => t.stop()); stream = null; $('scan-video').classList.add('hidden');
    navigator.vibrate?.(100);
    const same = data.meds.filter(m => m.barcode === code);
    if (scanMode === 'form') { closeModal('modal-scan'); return fill(code, same[0]); }
    if (!same.length) { closeModal('modal-scan'); openForm('meds'); return fill(code); }
    $('scan-msg').textContent = 'Este código ya está registrado. ¿Qué quiere hacer?';
    $('scan-choices').innerHTML = same.map(m => `<button type="button" data-scan-restock="${m.id}" class="cm-btn cm-btn-primary w-full">Entró una caja: ${esc(m.name)} ${esc(m.dose)} de ${esc(nameOf(m.personId))}</button>`).join('') +
      `<button type="button" data-scan-new="${code}" class="cm-btn cm-btn-soft w-full">Registrarlo para otra persona</button>`;
  }
  /* Completa el formulario con lo que la familia ya registró para ese código (sin tocar persona ni horarios). */
  function fill(code, known) {
    $('med-barcode').value = code;
    if (!known) return toast('Código nuevo: escriba el nombre y toque “Buscar en INVIMA”.');
    Object.entries({ name: 'name', dose: 'dose', box: 'boxUnits', form: 'form', per: 'perTake', generic: 'generic', invima: 'invima', class: 'drugClass', purpose: 'purpose', watch: 'watch' }).forEach(([el, k]) => { if (known[k]) $('med-' + el).value = known[k]; });
    if (!$('med-edit-id').value && known.boxUnits) $('med-stock').value = known.boxUnits;
    formLabels();
    toast('Datos completados. Verifique nombre y dosis con la caja.');
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden && stream) stopScan(); });

  /* ---------- Búsqueda en los datos abiertos del INVIMA (medicamentos con registro vigente) ---------- */
  const INVIMA = 'https://www.datos.gov.co/resource/i7cb-raxc.json';
  let found_invima = [];
  async function searchInvima() {
    const name = $('med-name').value.trim(), box = $('invima-results');
    if (name.length < 3) return toast('Escriba al menos 3 letras del nombre.');
    box.innerHTML = note('Buscando…');
    try {
      const res = await fetch(`${INVIMA}?${new URLSearchParams({ $q: name, $limit: 300 })}`);
      if (!res.ok) throw new Error(res.status);
      const groups = new Map();
      for (const r of await res.json()) {
        const key = `${r.expediente}|${r.registrosanitario}`;
        const g = groups.get(key) || { name: r.producto || '', invima: r.registrosanitario || '', form: r.formafarmaceutica || '', cls: r.descripcionatc || '', maker: r.titular || '', parts: new Set() };
        if (r.principioactivo) g.parts.add([r.principioactivo, r.cantidad, r.unidadmedida].filter(Boolean).join(' '));
        groups.set(key, g);
      }
      found_invima = [...groups.values()].slice(0, 12);
      if ($('med-name').value.trim() !== name) return;
      box.innerHTML = found_invima.map((g, i) => `<button type="button" data-pick="${i}" class="w-full text-left p-3 rounded-xl border text-sm" style="border-color:var(--cm-border)"><strong>${esc(g.name)}</strong><br>${esc([...g.parts].join(' + '))}<br><span style="color:var(--cm-muted)">${esc(g.form)} · ${esc(g.maker)} · ${esc(g.invima)}</span></button>`).join('')
        || note('No apareció. Revise la ortografía o busque por el principio activo.');
    } catch { box.innerHTML = note('No se pudo consultar el INVIMA. Revise internet o escriba los datos a mano.'); }
  }
  function pickInvima(i) {
    const g = found_invima[i];
    if (!g) return;
    const values = { name: g.name, generic: [...g.parts].join(' + '), invima: g.invima, class: [g.cls, g.form].filter(Boolean).join(' · ') };
    Object.entries(values).forEach(([el, v]) => $('med-' + el).value = v);
    $('med-form').value = guessForm(g.form); formLabels(!$('med-edit-id').value);
    $('invima-results').innerHTML = note('Datos completados. Compare con la caja y escriba la dosis que le formularon.');
  }

  /* Ajusta los textos (y los valores sugeridos en uno nuevo) según la presentación. */
  function formLabels(suggest) {
    const f = FORMS_MED[$('med-form').value];
    const set = (id, text) => document.querySelector(`label[for="${id}"]`).textContent = text;
    $('med-counting').classList.toggle('hidden', !f.unit);
    if (!f.unit) return;
    set('med-box', `${f.unit[0].toUpperCase() + f.unit.slice(1)} por ${f.pack}`);
    set('med-per', `${f.unit[0].toUpperCase() + f.unit.slice(1)} por toma`);
    set('med-stock', `Tengo ahora (${f.unit})`);
    set('med-threshold', `Avisar si quedan (${f.unit})`);
    $('med-hint').textContent = { gotas: '1 ml son unas 20 gotas, pero varía según el frasco: el conteo es aproximado.', inhalador: 'El número de puffs o dosis viene impreso en el inhalador.', inyeccion: 'Cuente en la misma unidad de la fórmula (por ejemplo, UI de insulina).', liquido: 'El contenido en ml viene en el frasco.' }[$('med-form').value] || '';
    if (suggest) { $('med-threshold').value = f.low; if ($('med-form').value !== 'tableta' && $('med-stock').value === '30' && !$('med-box').value) $('med-stock').value = ''; }
  }
  $('med-form').addEventListener('change', () => formLabels(!$('med-edit-id').value));

  /* ---------- Formularios ---------- */
  function addTime(v = '') {
    const row = document.createElement('div');
    row.className = 'flex gap-2';
    row.innerHTML = `<input type="time" required value="${time(v)}" aria-label="Hora de toma" class="cm-input"><button type="button" data-remove-time class="cm-btn cm-btn-soft" aria-label="Quitar hora">×</button>`;
    $('med-times').appendChild(row);
  }
  const FORMS = {
    meds: { modal: 'modal-med', form: 'form-med', k: 'med', title: ['Agregar medicamento', 'Editar medicamento'], fields: { person: 'personId', name: 'name', dose: 'dose', threshold: 'lowThreshold', notes: 'notes', barcode: 'barcode', box: 'boxUnits', per: 'perTake', generic: 'generic', purpose: 'purpose', watch: 'watch', invima: 'invima', class: 'drugClass', form: 'form' } },
    apts: { modal: 'modal-apt', form: 'form-apt', k: 'apt', title: ['Agendar cita médica', 'Editar cita'], fields: { person: 'personId', specialty: 'specialty', doctor: 'doctor', date: 'date', time: 'time', location: 'location', prep: 'prep' } },
    exams: { modal: 'modal-exam', form: 'form-exam', k: 'exam', title: ['Registrar examen', 'Editar examen'], fields: { person: 'personId', title: 'title', date: 'date', status: 'status', notes: 'notes' } }
  };
  function openForm(col, id) {
    if (!data.members.length) return toast('Primero agregue un familiar.');
    const f = FORMS[col], rec = data[col].find(x => x.id === id);
    $(f.form).reset(); $(f.k + '-edit-id').value = rec?.id || '';
    $(`modal-${f.k}-title`).textContent = f.title[rec ? 1 : 0];
    if (rec) Object.entries(f.fields).forEach(([el, key]) => $(`${f.k}-${el}`).value = rec[key]);
    else { if (prefs.person !== 'all') $(f.k + '-person').value = prefs.person; if (col !== 'meds') $(f.k + '-date').value = iso(); }
    if (col === 'meds') { $('med-stock').value = rec ? stockOf(rec) : 30; $('med-per').value = rec ? rec.perTake : 1; $('med-box').value = rec?.boxUnits || ''; $('invima-results').innerHTML = ''; $('med-form').value = rec?.form || 'tableta'; formLabels(); $('med-times').innerHTML = ''; (rec?.times || ['']).forEach(addTime); }
    openModal(f.modal);
  }
  Object.entries(FORMS).forEach(([col, f]) => $(f.form).addEventListener('submit', e => {
    e.preventDefault();
    const id = $(f.k + '-edit-id').value, old = data[col].find(x => x.id === id);
    const rec = { ...old, id: id || uid(f.k) };
    Object.entries(f.fields).forEach(([el, key]) => rec[key] = $(`${f.k}-${el}`).value.trim());
    if (col === 'meds') {
      rec.times = [...new Set([...$('med-times').querySelectorAll('input')].map(i => i.value).filter(Boolean))];
      if (!rec.times.length) return toast('Agregue al menos una hora.');
      const stock = num($('med-stock').value);
      if (!old || stock !== stockOf(old)) Object.assign(rec, { stock, stockAt: Date.now() });
    }
    const delta = col === 'meds' ? num($('med-stock').value) - (old ? stockOf(old) : 0) : 0;
    const saved = put(col, rec); closeModal(f.modal);
    if (col === 'meds') addEntry(saved.id, delta, old ? 'ajuste' : 'inicial'); renderAll(); toast('Guardado');
  }));

  function openMember(id) {
    const m = member(id);
    $('form-member').reset(); $('member-edit-id').value = m?.id || '';
    $('modal-member-title').textContent = m ? 'Editar ficha familiar' : 'Agregar familiar';
    $('btn-del-member').classList.toggle('hidden', !m);
    if (m) Object.entries({ name: 'name', role: 'role', blood: 'bloodType', eps: 'eps', allergies: 'allergies', conditions: 'conditions', emergency: 'emergencyContact' }).forEach(([el, k]) => $('member-' + el).value = m[k]);
    openModal('modal-member');
  }
  $('form-member').addEventListener('submit', e => {
    e.preventDefault();
    const v = k => $('member-' + k).value.trim();
    if (!v('name')) return;
    put('members', { id: $('member-edit-id').value || uid('mem'), name: v('name'), role: v('role'), bloodType: v('blood'), eps: v('eps'), allergies: v('allergies'), conditions: v('conditions'), emergencyContact: v('emergency') });
    closeModal('modal-member'); renderAll(); toast('Ficha guardada');
  });
  $('btn-del-member').addEventListener('click', () => {
    const id = $('member-edit-id').value;
    if (!confirm(`¿Eliminar a ${nameOf(id)} y TODOS sus medicamentos, citas, exámenes y mediciones?`)) return;
    data.meds.filter(m => m.personId === id).forEach(m => ['takes', 'entries'].forEach(c => data[c].filter(t => t.medId === m.id).forEach(t => del(c, t.id))));
    ['meds', 'apts', 'exams', 'vitals'].forEach(c => data[c].filter(x => x.personId === id).forEach(x => del(c, x.id)));
    del('members', id); closeModal('modal-member'); renderAll();
  });

  function restock(id, total, kind = 'ajuste') {
    const m = data.meds.find(x => x.id === id);
    if (!m) return;
    addEntry(id, total - stockOf(m), kind);
    put('meds', { ...m, stock: total, stockAt: Date.now() });
    closeModal('modal-restock'); renderAll(); toast(`Quedan ${total} unidades`);
  }
  $('form-restock').addEventListener('submit', e => { e.preventDefault(); restock($('restock-med-id').value, num($('restock-amount').value)); });

  $('form-vital').addEventListener('submit', e => {
    e.preventDefault();
    const personId = $('vital-person').value, type = $('vital-type').value, value = $('vital-value').value.trim();
    if (!personId) return toast('Primero agregue un familiar.');
    const ok = type === 'presion' ? /^\d{2,3}\s*\/\s*\d{2,3}$/ : /^\d+([.,]\d+)?$/;
    if (!ok.test(value)) return toast(type === 'presion' ? 'Escriba la presión así: 120/80' : 'Escriba solo el número.');
    put('vitals', { id: uid('v'), personId, type, value, date: $('vital-date').value, note: $('vital-note').value.trim() });
    $('vital-chart-type').value = type; $('vital-value').value = ''; $('vital-note').value = '';
    renderVitals(); toast('Medición guardada');
  });
  $('vital-chart-type').addEventListener('change', renderVitals);

  async function downloadBackup() {
    const blobs = {};
    let missing = 0;
    for (const f of data.files) {
      let b64; try { b64 = await loadContent(f); } catch {}
      if (b64) blobs[f.id] = b64; else missing++;
    }
    downloadFile(`respaldo-medico-familiar-${iso()}.json`, JSON.stringify({ version: 4, ...data, blobs }), 'application/json');
    toast(missing ? `Respaldo descargado, pero faltan ${missing} archivos adjuntos.` : 'Respaldo descargado');
  }
  $('input-photo').addEventListener('change', e => onPick(e.target));
  $('input-file').addEventListener('change', e => onPick(e.target));

  /* ---------- Clics ---------- */
  document.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.person) { prefs.person = d.person; savePrefs(); renderAll(); }
    else if (d.tab || d.jumpTab) { prefs.tab = d.tab || d.jumpTab; savePrefs(); renderTabs(); }
    else if (b.id === 'btn-add-member') openMember();
    else if (d.editMember) openMember(d.editMember);
    else if (d.closeModal) d.closeModal === 'modal-scan' ? stopScan() : closeModal(d.closeModal);
    else if (b.id === 'btn-invima') searchInvima();
    else if (d.pick) pickInvima(+d.pick);
    else if (b.id === 'btn-scan') startScan('list');
    else if (b.id === 'btn-scan-form') startScan('form');
    else if (b.id === 'btn-scan-ok') found($('scan-code').value);
    else if (d.scanRestock) {
      const m = data.meds.find(x => x.id === d.scanRestock);
      stopScan(); openRestock(m.id);
      if (!m.boxUnits) toast('Escriba el nuevo total; para sumar cajas, anote cuántas unidades trae en “Editar”.');
    } else if (d.scanNew) {
      const known = data.meds.find(m => m.barcode === d.scanNew);
      stopScan(); openForm('meds'); fill(d.scanNew, known);
    } else if (b.id === 'btn-add-box') {
      const m = data.meds.find(x => x.id === $('restock-med-id').value);
      if (m) restock(m.id, stockOf(m) + m.boxUnits, 'compra');
    }
    else if (b.id === 'btn-add-med') openForm('meds');
    else if (b.id === 'btn-add-apt') openForm('apts');
    else if (b.id === 'btn-add-exam') openForm('exams');
    else if (b.id === 'btn-add-time') addTime();
    else if ('removeTime' in d) b.parentElement.remove();
    else if (d.viewFile) viewFile(d.viewFile);
    else if (d.photo || d.attach) { target = (d.photo || d.attach).split(':'); $(d.photo ? 'input-photo' : 'input-file').click(); }
    else if (d.edit) openForm(...d.edit.split(':'));
    else if (d.del) {
      const [col, id] = d.del.split(':');
      if (!confirm('¿Eliminar este registro? No se puede deshacer.')) return;
      if (col === 'meds') ['takes', 'entries'].forEach(c => data[c].filter(t => t.medId === id).forEach(t => del(c, t.id)));
      del(col, id); renderAll(); toast('Eliminado');
    } else if (d.take) {
      const [medId, slot] = d.take.split('|'), m = data.meds.find(x => x.id === medId);
      if (!m) return;
      const used = Math.min(m.perTake, stockOf(m));
      put('takes', { id: takeId(medId, slot), medId, date: iso(), slot, at: h12(hm()), ts: Date.now(), counted: used > 0, qty: used });
      renderAll(); toast(`Registrado: ${m.name}`);
    } else if (d.undo) {
      const t = data.takes.find(x => x.id === d.undo), m = t && data.meds.find(x => x.id === t.medId);
      if (!m) return;
      if (t.counted && t.ts <= m.stockAt) put('meds', { ...m, stock: m.stock + t.qty });
      del('takes', t.id); renderAll(); toast('Toma deshecha');
    } else if (d.restock) {
      openRestock(d.restock);
    } else if (d.quickRestock) {
      const m = data.meds.find(x => x.id === $('restock-med-id').value);
      if (m) restock(m.id, stockOf(m) + Number(d.quickRestock), 'compra');
    } else if (d.toggle) { open.has(d.toggle) ? open.delete(d.toggle) : open.add(d.toggle); renderApts(); }
    else if (d.cycle) { const x = data.exams.find(v => v.id === d.cycle); put('exams', { ...x, status: STATUS[(STATUS.indexOf(x.status) + 1) % 3] }); renderExams(); }
    else if (d.gcalApt) gcal(aptEvent(data.apts.find(a => a.id === d.gcalApt)));
    else if (d.icsApt) ics('cita.ics', [aptEvent(data.apts.find(a => a.id === d.icsApt))]);
    else if (d.gcalMed) { const [id, t] = d.gcalMed.split('|'); gcal(medEvent(data.meds.find(m => m.id === id), t)); }
    else if (d.icsMed) { const m = data.meds.find(x => x.id === d.icsMed); ics('medicamento.ics', m.times.map(t => medEvent(m, t))); }
    else if (d.font) { prefs.font = d.font; savePrefs(); renderHeader(); }
    else if (b.id === 'btn-toggle-contrast') { prefs.contrast = !prefs.contrast; savePrefs(); renderHeader(); }
    else if (b.id === 'btn-mode-paciente' || b.id === 'btn-mode-cuidador') { prefs.view = b.id.slice(9); savePrefs(); renderAll(); }
    else if (b.id === 'btn-open-summary') { $('print-summary-area').textContent = summary(); openModal('modal-summary'); }
    else if (b.id === 'btn-copy-summary') navigator.clipboard.writeText($('print-summary-area').textContent).then(() => toast('Resumen copiado'), () => toast('No se pudo copiar'));
    else if (b.id === 'btn-whatsapp-summary') window.open('https://wa.me/?text=' + encodeURIComponent($('print-summary-area').textContent), '_blank', 'noopener');
    else if (b.id === 'btn-print-summary') window.print();
    else if (b.id === 'btn-download-backup') { downloadBackup(); }
    else if (b.id === 'btn-import-backup') { $('input-import-backup').value = ''; $('input-import-backup').click(); }
    else if (b.id === 'btn-login') cloud?.signIn();
    else if (b.id === 'btn-logout') cloud?.signOut();
  });

  document.addEventListener('change', e => {
    const { check, field } = e.target.dataset;
    if (!check && !field) return;
    const [id, key] = (check || field).split(':'), a = data.apts.find(x => x.id === id);
    if (!a) return;
    put('apts', check ? { ...a, checklist: { ...a.checklist, [key]: e.target.checked } } : { ...a, [key]: e.target.value });
  });

  $('input-import-backup').addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const raw = JSON.parse(await file.text());
      if (!Array.isArray(raw.members) || !Array.isArray(raw.version === 4 ? raw.meds : raw.medications)) return toast('El archivo no es un respaldo válido');
      const next = normalize(raw);
      if (!confirm('Importar REEMPLAZA los datos actuales' + (window.CMF_CONFIG ? ' para toda la familia' : '') + '. ¿Continuar?')) return;
      for (const f of next.files) {
        const b64 = raw.blobs?.[f.id];
        if (!b64) continue;
        await store('readwrite', s => s.put(String(b64), f.id));
        if (window.CMF_CONFIG) write(PEND, [...new Set([...read(PEND, []), f.id])]);
      }
      COLS.forEach(c => {
        const keep = new Set(next[c].map(x => x.id));
        data[c].filter(x => !keep.has(x.id)).forEach(x => del(c, x.id));
        next[c].forEach(x => put(c, x));
      });
      renderAll(); flushFiles(); toast('Respaldo restaurado');
    } catch { toast('No se pudo leer el archivo'); }
  });

  /* ---------- Sincronización e instalación ---------- */
  $('storage-note').textContent = window.CMF_CONFIG ? 'Los datos se guardan en este equipo y se sincronizan con su familia al iniciar sesión.' : 'Los datos se guardan solo en este equipo. Descargue un respaldo de vez en cuando.';
  if (window.CMF_CONFIG && window.CMF_createSync) {
    window.CMF_createSync(window.CMF_CONFIG, {
      cols: COLS,
      status(text, u) {
        user = u; $('sync-chip').textContent = text;
        $('btn-login').classList.toggle('hidden', !!u);
        $('btn-logout').classList.toggle('hidden', !u);
      },
      local: () => data,
      queue: () => read(OUT, []),
      clearQueue: () => localStorage.removeItem(OUT),
      linked: () => !!localStorage.getItem(LINK),
      setLinked() { write(LINK, 1); },
      backup() { write(KEY + '_antes_de_sincronizar', { version: 4, ...data }); },
      ready: () => setTimeout(flushFiles),
      remote(col, list) { data[col] = list.map(SHAPE[col]); save(); renderAll(); }
    }).then(c => { cloud = c; flushFiles(); }).catch(() => { $('sync-chip').textContent = 'Sin conexión con la nube: los cambios se guardan en este equipo.'; });
  }
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js');
  setInterval(() => { renderToday(); $('header-date').textContent = new Date().toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); }, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) renderAll(); });

  $('vital-date').value = iso();
  save(); renderAll();
})();
