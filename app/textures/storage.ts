// Keeps the current texture in this browser. Layers of a big texture don't fit in localStorage, so this uses IndexedDB.
import { isSize, type Texture } from "./engine";

const STORE = "textures", KEY = "current";

function withStore<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open("bfnry-textures", 1);
    opening.onupgradeneeded = () => { opening.result.createObjectStore(STORE); };
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const database = opening.result, change = database.transaction(STORE, mode), request = work(change.objectStore(STORE));
      change.oncomplete = () => { database.close(); resolve(request.result); };
      change.onabort = () => { database.close(); reject(change.error); };
    };
  });
}

export async function loadTexture(): Promise<Texture | null> {
  try {
    const saved = await withStore<Texture | undefined>("readonly", (store) => store.get(KEY));
    const good = saved && isSize(saved.w) && isSize(saved.h) && saved.layers.length && saved.layers.every((layer) => layer.pixels.length === saved.w * saved.h * 4);
    return good ? saved : null;
  } catch { return null; }
}
/** Says whether it worked. Private windows can refuse storage. */
export async function saveTexture(texture: Texture): Promise<boolean> {
  try { await withStore("readwrite", (store) => store.put(texture, KEY)); return true; } catch { return false; }
}
