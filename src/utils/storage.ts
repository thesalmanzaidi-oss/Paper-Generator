import type { PersistedProjectState, SavedPaper, StudentPaperResult } from '../types/paper';

const DB_NAME = 'auto_paper_generator_db';
const DB_VERSION = 2;
const PAPERS_STORE = 'saved_papers';
const RESULTS_STORE = 'student_results';
const PROJECT_STORE = 'project_state';

const LS_PAPERS_KEY = 'apg_saved_papers_v1';
const LS_RESULTS_KEY = 'apg_student_results_v1';
const LS_PROJECT_KEY = 'apg_project_state_v1';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PAPERS_STORE)) {
        db.createObjectStore(PAPERS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(RESULTS_STORE)) {
        const store = db.createObjectStore(RESULTS_STORE, { keyPath: 'id' });
        store.createIndex('paperId', 'paperId', { unique: false });
      }
      if (!db.objectStoreNames.contains(PROJECT_STORE)) {
        db.createObjectStore(PROJECT_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Failed to open IndexedDB'));
  });
}

function readLocalStorage<T>(key: string): T[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeLocalStorage<T>(key: string, items: T[]): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // ignore quota errors in fallback
  }
}

export async function getAllSavedPapers(): Promise<SavedPaper[]> {
  try {
    const db = await openDb();
    const papers = await new Promise<SavedPaper[]>((resolve, reject) => {
      const tx = db.transaction(PAPERS_STORE, 'readonly');
      const store = tx.objectStore(PAPERS_STORE);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as SavedPaper[]) || []);
      req.onerror = () => reject(req.error);
    });
    return papers.sort(
      (a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime()
    );
  } catch {
    return readLocalStorage<SavedPaper>(LS_PAPERS_KEY).sort(
      (a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime()
    );
  }
}

export async function savePaperToDb(saved: SavedPaper): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PAPERS_STORE, 'readwrite');
      tx.objectStore(PAPERS_STORE).put(saved);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const existing = readLocalStorage<SavedPaper>(LS_PAPERS_KEY);
    const filtered = existing.filter((p) => p.id !== saved.id);
    writeLocalStorage(LS_PAPERS_KEY, [saved, ...filtered]);
  }
}

export async function deleteSavedPaperFromDb(paperId: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([PAPERS_STORE, RESULTS_STORE], 'readwrite');
      tx.objectStore(PAPERS_STORE).delete(paperId);
      const resultsStore = tx.objectStore(RESULTS_STORE);
      const index = resultsStore.index('paperId');
      const cursorReq = index.openCursor(IDBKeyRange.only(paperId));
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          cursor.delete();
          cursor.continue();
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    writeLocalStorage(
      LS_PAPERS_KEY,
      readLocalStorage<SavedPaper>(LS_PAPERS_KEY).filter((p) => p.id !== paperId)
    );
    writeLocalStorage(
      LS_RESULTS_KEY,
      readLocalStorage<StudentPaperResult>(LS_RESULTS_KEY).filter(
        (r) => r.paperId !== paperId
      )
    );
  }
}

export async function getAllStudentResults(): Promise<StudentPaperResult[]> {
  try {
    const db = await openDb();
    const results = await new Promise<StudentPaperResult[]>((resolve, reject) => {
      const tx = db.transaction(RESULTS_STORE, 'readonly');
      const req = tx.objectStore(RESULTS_STORE).getAll();
      req.onsuccess = () => resolve((req.result as StudentPaperResult[]) || []);
      req.onerror = () => reject(req.error);
    });
    return results.sort(
      (a, b) => new Date(b.checkedAt).getTime() - new Date(a.checkedAt).getTime()
    );
  } catch {
    return readLocalStorage<StudentPaperResult>(LS_RESULTS_KEY).sort(
      (a, b) => new Date(b.checkedAt).getTime() - new Date(a.checkedAt).getTime()
    );
  }
}

export async function saveStudentResultToDb(result: StudentPaperResult): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(RESULTS_STORE, 'readwrite');
      tx.objectStore(RESULTS_STORE).put(result);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const existing = readLocalStorage<StudentPaperResult>(LS_RESULTS_KEY);
    const filtered = existing.filter((r) => r.id !== result.id);
    // Strip heavy images if falling back to small localStorage
    const lightCopy: StudentPaperResult = {
      ...result,
      subjectivePages: [],
    };
    writeLocalStorage(LS_RESULTS_KEY, [lightCopy, ...filtered]);
  }
}

export async function deleteStudentResultFromDb(resultId: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(RESULTS_STORE, 'readwrite');
      tx.objectStore(RESULTS_STORE).delete(resultId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    writeLocalStorage(
      LS_RESULTS_KEY,
      readLocalStorage<StudentPaperResult>(LS_RESULTS_KEY).filter((r) => r.id !== resultId)
    );
  }
}

export async function saveProjectStateToDb(state: PersistedProjectState): Promise<void> {
  const sanitized: PersistedProjectState = {
    ...state,
    uploadedFiles: state.uploadedFiles.map((f) => ({
      ...f,
      rawFile: undefined,
    })),
  };
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PROJECT_STORE, 'readwrite');
      tx.objectStore(PROJECT_STORE).put(sanitized);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    try {
      window.localStorage.setItem(LS_PROJECT_KEY, JSON.stringify(sanitized));
    } catch {
      // ignore localStorage quota errors
    }
  }
}

export async function loadProjectStateFromDb(): Promise<PersistedProjectState | null> {
  try {
    const db = await openDb();
    const record = await new Promise<PersistedProjectState | null>((resolve, reject) => {
      const tx = db.transaction(PROJECT_STORE, 'readonly');
      const req = tx.objectStore(PROJECT_STORE).get('active_project');
      req.onsuccess = () => resolve((req.result as PersistedProjectState) || null);
      req.onerror = () => reject(req.error);
    });
    if (record) return record;
  } catch {
    // fall through to localStorage
  }

  try {
    const raw = window.localStorage.getItem(LS_PROJECT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedProjectState;
    return parsed && parsed.id === 'active_project' ? parsed : null;
  } catch {
    return null;
  }
}

