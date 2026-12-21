import { useSyncExternalStore } from 'react';

// The identity of the conversation with the team: a random id, tied to no
// address. It is kept in this page's localStorage, like the terminal's other
// own data, and only once the service has accepted a first message. Until
// then nothing is stored and nothing is requested.
const STORAGE_KEY = 'rabby:terminal:support-device-id';
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const listeners = new Set<() => void>();
/** The id of a first message that has not been accepted yet. */
let unsavedId: string | null = null;
/** The saved id where storage is blocked: it then lasts until reload. */
let memoryId: string | null = null;

export const readSupportDeviceId = (): string | null => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && UUID.test(saved)) return saved;
  } catch {
    // Storage is blocked.
  }
  return memoryId;
};

/** The id to send a message with: the saved one, or a new one. */
export const getSupportDeviceIdForSending = () => {
  const saved = readSupportDeviceId();
  if (saved) return saved;
  if (!unsavedId) unsavedId = crypto.randomUUID();
  return unsavedId;
};

/** Keeps the id the first message was accepted with. */
export const saveSupportDeviceId = (id: string) => {
  unsavedId = null;
  // Another tab started a conversation in the meantime: that one stays.
  if (readSupportDeviceId()) return;
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    memoryId = id;
  }
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
  // Another terminal tab started the conversation, or storage was cleared.
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) listener();
  };
  listeners.add(listener);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
};

/** The conversation's id, or null while the user has sent nothing. */
export const useSupportDeviceId = () =>
  useSyncExternalStore(subscribe, readSupportDeviceId);
