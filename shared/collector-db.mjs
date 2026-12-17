let opening;
function db() {
  return opening ||= new Promise((resolve,reject) => {
    const r = indexedDB.open('site-dossier-collector',1);
    r.onupgradeneeded = () => r.result.createObjectStore('items', { keyPath:'id' });
    r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
  });
}
export async function items(scope) {
  if (scope === undefined) scope = (await libraryContext()).scope;
  const d = await db();
  return new Promise((resolve,reject) => { const r=d.transaction('items').objectStore('items').getAll(); r.onsuccess=()=>resolve(r.result.filter(item => (item.libraryScope || '') === scope).sort((a,b)=>a.created.localeCompare(b.created))); r.onerror=()=>reject(r.error); });
}
export async function changeItem(id, change) {
  const d = await db();
  return new Promise((resolve,reject) => {
    const tx=d.transaction('items','readwrite'), store=tx.objectStore('items'); let result;
    const r=store.get(id);
    r.onsuccess=()=>{ try { result=change(r.result); if (result) store.put(result); else store.delete(id); } catch(err) { tx.abort(); reject(err); } };
    tx.oncomplete=()=>{ const channel=new BroadcastChannel('site-dossier-tray'); channel.postMessage('changed'); channel.close(); resolve(result); };
    tx.onerror=()=>reject(tx.error); tx.onabort=()=>reject(tx.error || new Error('Tray update interrupted.'));
  });
}
export async function addItem(fields, scope) {
  if (scope === undefined) scope = (await libraryContext()).scope;
  const all = await items(scope);
  if (all.length >= 100 || all.reduce((n,i)=>n+(i.blob?.size||0),0)+(fields.blob?.size||0)>250*1024*1024) throw new Error('Save this tray before adding more (100 images or 250 MB).');
  const item = { id:crypto.randomUUID(), title:'Untitled reference', source:'', imageSource:'', note:'', tags:[], aspects:[], projects:[], category:'', history:[], created:new Date().toISOString(), ...fields, libraryScope:scope };
  await changeItem(item.id,()=>item); return item;
}
// A name is not a folder identity. Match handles locally even after a restart.
// The original folder keeps the unprefixed keys so pending work survives an upgrade.
export async function libraryContext(next) {
  return navigator.locks.request('site-dossier-folder', async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('design-capture', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('config');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const config = db.transaction('config', 'readonly').objectStore('config');
      const get = key => new Promise((resolve, reject) => {
        const request = config.get(key);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const [current, state] = await Promise.all([get('inspoDirHandle'), get('libraryScopes')]);
      if (!next) return { handle: current || null, scope: state?.active || '' };
      const known = state?.known || (current ? [{ handle: current, scope: '' }] : []);
      let match;
      for (const entry of known) {
        if (await next.isSameEntry(entry.handle)) { match = entry; break; }
      }
      if (!match) {
        match = { handle: next, scope: known.length ? crypto.randomUUID() : '' };
        known.push(match);
      }
      match.handle = next;
      await new Promise((resolve, reject) => {
        const tx = db.transaction('config','readwrite');
        const store = tx.objectStore('config');
        store.put(next,'inspoDirHandle');
        store.put({ active: match.scope, known }, 'libraryScopes');
        tx.oncomplete = resolve;
        tx.onerror = tx.onabort = () => reject(tx.error || new Error('Could not remember the library.'));
      });
      const channel = new BroadcastChannel('site-dossier-library-folder');
      channel.postMessage('changed');
      channel.close();
      return match;
    } finally { db.close(); }
  });
}

export async function folderHandle(next) {
  return (await libraryContext(next)).handle;
}
