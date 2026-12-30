const DATABASE = "resume-match";

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("documents");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transaction(mode, operation) {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("documents", mode);
      const request = operation(tx.objectStore("documents"));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export const getResume = () => transaction("readonly", (store) => store.get("original"));
export const removeResume = () => transaction("readwrite", (store) => store.delete("original"));
export const saveResume = (resume) =>
  transaction("readwrite", (store) => store.put(resume, "original"));

export function downloadFile(file, name = file.name) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
