import { createTestStore, store, type Store } from './db/store.js';

let active: Store | null = null;

/** The process-wide database handle. Tests swap this for an in-memory store. */
export function db(): Store {
  if (!active) active = store();
  return active;
}

export function setDb(next: Store | null): void {
  active = next;
}

export function useTestDb(): Store {
  const testStore = createTestStore();
  active = testStore;
  return testStore;
}
