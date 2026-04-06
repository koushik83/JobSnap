import { openDB } from 'idb';
import { DB_NAME, DB_VERSION, STORE_NAME } from '../utils/constants.js';

let dbPromise = null;

function getDB() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('url', 'url', { unique: true });
        store.createIndex('platform', 'platform');
        store.createIndex('status', 'status');
        store.createIndex('capturedAt', 'capturedAt');
        store.createIndex('company', 'company');
      },
    });
  }
  return dbPromise;
}

export async function init() {
  await getDB();
}

export async function put(job) {
  const db = await getDB();
  await db.put(STORE_NAME, job);
  return job;
}

export async function get(id) {
  const db = await getDB();
  return (await db.get(STORE_NAME, id)) || null;
}

export async function getByUrl(url) {
  const db = await getDB();
  return (await db.getFromIndex(STORE_NAME, 'url', url)) || null;
}

export async function getAll(filters = {}) {
  const db = await getDB();
  let jobs = await db.getAll(STORE_NAME);

  if (filters.status) {
    jobs = jobs.filter((j) => j.status === filters.status);
  }
  if (filters.platform) {
    jobs = jobs.filter((j) => j.platform === filters.platform);
  }
  if (filters.startDate) {
    jobs = jobs.filter((j) => j.capturedAt >= filters.startDate);
  }
  if (filters.endDate) {
    jobs = jobs.filter((j) => j.capturedAt < filters.endDate);
  }

  const sortBy = filters.sortBy || 'capturedAt';
  const sortOrder = filters.sortOrder || 'desc';
  jobs.sort((a, b) => {
    if (a[sortBy] < b[sortBy]) return sortOrder === 'asc' ? -1 : 1;
    if (a[sortBy] > b[sortBy]) return sortOrder === 'asc' ? 1 : -1;
    return 0;
  });

  const offset = filters.offset || 0;
  const limit = filters.limit || 50;
  return jobs.slice(offset, offset + limit);
}

export async function search(query) {
  const db = await getDB();
  const jobs = await db.getAll(STORE_NAME);
  const q = query.toLowerCase();
  return jobs.filter(
    (j) =>
      (j.title && j.title.toLowerCase().includes(q)) ||
      (j.company && j.company.toLowerCase().includes(q)) ||
      (j.description && j.description.toLowerCase().includes(q))
  );
}

export async function update(id, fields) {
  const db = await getDB();
  const job = await db.get(STORE_NAME, id);
  if (!job) return null;
  const updated = { ...job, ...fields };
  await db.put(STORE_NAME, updated);
  return updated;
}

export async function del(id) {
  const db = await getDB();
  await db.delete(STORE_NAME, id);
  return true;
}

export async function count() {
  const db = await getDB();
  return db.count(STORE_NAME);
}

export async function getStats() {
  const db = await getDB();
  const jobs = await db.getAll(STORE_NAME);
  const stats = { saved: 0, applied: 0, interview: 0, rejected: 0, offer: 0 };
  for (const job of jobs) {
    if (stats[job.status] !== undefined) {
      stats[job.status]++;
    }
  }
  return stats;
}
