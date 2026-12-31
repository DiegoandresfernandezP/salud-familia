/* Sincronización familiar con Firebase (Firestore + inicio de sesión con Google). */
window.CMF_createSync = async (config, app) => {
  const V = 'https://www.gstatic.com/firebasejs/13.5.0/';
  const [A, Au, F] = await Promise.all(['firebase-app.js', 'firebase-auth.js', 'firebase-firestore.js'].map(f => import(V + f)));
  const fb = A.initializeApp(config);
  const auth = Au.getAuth(fb);
  const db = F.initializeFirestore(fb, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) });
  const ref = (col, id) => F.doc(db, 'familia', 'datos', col, id);
  const all = col => F.collection(db, 'familia', 'datos', col);
  let stops = [], user = null;

  const sync = {
    ready: false,
    apply({ col, id, rec }) {
      const done = rec ? F.setDoc(ref(col, id), rec) : F.deleteDoc(ref(col, id));
      done.catch(() => app.status('⚠️ Un cambio no se pudo subir. Revise los permisos.', user));
      return done;
    },
    // Trozos de archivos: se piden solo al abrirlos.
    chunk: async id => (await F.getDoc(ref('chunks', id))).data()?.data,
    signIn: () => Au.signInWithPopup(auth, new Au.GoogleAuthProvider()).catch(() => app.status('No se pudo iniciar sesión.', null)),
    signOut: () => Au.signOut(auth)
  };

  async function start() {
    app.status('Conectando…', user);
    if (!app.linked()) {
      // Primera vez en este equipo: se consulta la nube antes de tocar nada.
      const snaps = await Promise.all(app.cols.map(c => F.getDocsFromServer(all(c))));
      const local = app.local();
      const missing = app.cols.flatMap((c, i) => {
        const ids = new Set(snaps[i].docs.map(d => d.id));
        return local[c].filter(r => !ids.has(r.id)).map(rec => ({ col: c, id: rec.id, rec }));
      });
      app.backup();
      if (missing.length) {
        // Si no acepta, no se vincula: así no se reemplaza nada de este equipo.
        if (!confirm(`Este equipo tiene ${missing.length} registros que no están en la nube. ¿Subirlos para la familia?`)) return sync.signOut();
        missing.forEach(sync.apply);
      }
      app.setLinked();
    }
    app.queue().forEach(sync.apply);
    app.clearQueue();
    sync.ready = true;
    app.ready();
    stops = app.cols.map(c => F.onSnapshot(all(c), { includeMetadataChanges: true }, snap => {
      // Solo se aplica lo confirmado por el servidor; sin internet manda la copia de este equipo.
      if (snap.metadata.fromCache) return app.status('Sin conexión: se sincroniza al volver internet', user);
      app.remote(c, snap.docs.map(d => d.data()));
      app.status('✓ Sincronizado con la familia', user);
    }, () => app.status('⚠️ Esta cuenta no tiene permiso para ver los datos.', user)));
  }

  const connect = () => start().catch(e => app.status(e?.code === 'permission-denied' ? '⚠️ Esta cuenta no tiene permiso.' : 'Sin conexión: se reintentará.', user));
  Au.onAuthStateChanged(auth, u => {
    stops.forEach(s => s()); stops = []; sync.ready = false; user = u;
    if (u) connect(); else app.status('Sin sesión: los cambios quedan en este equipo', null);
  });
  window.addEventListener('online', () => { if (user && !sync.ready) connect(); });
  return sync;
};
