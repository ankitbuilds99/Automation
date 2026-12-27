import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export const now = () => new Date().toISOString();
export const normalizeEmail = s => String(s || '').trim().toLowerCase();
export const validEmail = s => /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(s) && s.length <= 254;
export function domainOf(website) {
  const u = new URL(/^https?:\/\//i.test(website) ? website : 'https://' + website);
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname)) throw new Error('Invalid company website');
  return u.hostname.replace(/^www\./, '').toLowerCase();
}
export function openStore(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS companies (id INTEGER PRIMARY KEY, name TEXT NOT NULL, domain TEXT UNIQUE NOT NULL, research TEXT, score INTEGER, updated_at TEXT);
    CREATE TABLE IF NOT EXISTS contacts (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id), name TEXT NOT NULL, role TEXT NOT NULL, email TEXT UNIQUE NOT NULL, verified_at TEXT, eligibility TEXT, status TEXT NOT NULL DEFAULT 'new', thread_id TEXT, message_id TEXT, sent_at TEXT, next_at TEXT, step INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY, contact_id INTEGER NOT NULL REFERENCES contacts(id), step INTEGER NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft', approved_at TEXT, attempt_at TEXT, sent_at TEXT, gmail_id TEXT, thread_id TEXT, UNIQUE(contact_id,step));
    CREATE TABLE IF NOT EXISTS suppression (email TEXT PRIMARY KEY, reason TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS replies (gmail_id TEXT PRIMARY KEY, contact_id INTEGER REFERENCES contacts(id), classification TEXT NOT NULL, snippet TEXT, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, entity_id INTEGER, detail TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS experiments (contact_id INTEGER PRIMARY KEY REFERENCES contacts(id), variant TEXT NOT NULL CHECK(variant IN ('A','B')), assigned_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS outcomes (contact_id INTEGER PRIMARY KEY REFERENCES contacts(id), stage TEXT NOT NULL CHECK(stage IN ('meeting','won','lost')), revenue_cents INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS reply_drafts (gmail_id TEXT PRIMARY KEY REFERENCES replies(gmail_id), body TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS crm_sync (contact_id INTEGER PRIMARY KEY REFERENCES contacts(id), fingerprint TEXT NOT NULL, synced_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS social_tasks (contact_id INTEGER PRIMARY KEY REFERENCES contacts(id), profile_url TEXT NOT NULL, note TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending');
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);
  return db;
}
export function putCompany(db, name, website) {
  if (typeof name !== 'string' || !name.trim()) throw new Error('Company name required');
  const domain = domainOf(website);
  db.prepare('INSERT INTO companies(name,domain) VALUES(?,?) ON CONFLICT(domain) DO UPDATE SET name=excluded.name').run(name.trim().slice(0,200),domain);
  return db.prepare('SELECT * FROM companies WHERE domain=?').get(domain);
}
export function putContact(db, companyId, name, role, rawEmail) {
  const email = normalizeEmail(rawEmail);
  if (!validEmail(email)) throw new Error('Invalid email');
  db.prepare('INSERT INTO contacts(company_id,name,role,email) VALUES(?,?,?,?) ON CONFLICT(email) DO NOTHING').run(companyId,String(name || '').slice(0,200),String(role || '').slice(0,200),email);
  return db.prepare('SELECT * FROM contacts WHERE email=?').get(email);
}
export function event(db, kind, id, detail) { db.prepare('INSERT INTO events(kind,entity_id,detail,created_at) VALUES(?,?,?,?)').run(kind,id ?? null,String(detail).slice(0,500),now()); }
export function suppress(db, rawEmail, reason) {
  const email = normalizeEmail(rawEmail);
  if (!validEmail(email)) throw new Error('Invalid email');
  db.prepare('INSERT OR IGNORE INTO suppression VALUES(?,?,?)').run(email,reason,now());
  db.prepare("UPDATE contacts SET status='suppressed',next_at=NULL WHERE email=?").run(email);
  db.prepare("UPDATE messages SET status='cancelled' WHERE contact_id IN (SELECT id FROM contacts WHERE email=?) AND status IN ('draft','approved')").run(email);
}
export function halted(db) { return db.prepare("SELECT value FROM settings WHERE key='paused'").get()?.value === 'true'; }
export function setPaused(db, paused) { db.prepare("INSERT INTO settings VALUES('paused',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(String(paused)); }
export function markEligible(db,id,note) {
  if (typeof note !== 'string' || note.trim().length < 12) throw new Error('Document permission/lawful basis and source before outreach');
  if (!db.prepare("UPDATE contacts SET eligibility=? WHERE id=? AND status='new'").run(note.trim().slice(0,1000),id).changes) throw new Error('Contact unavailable or already contacted');
}
export function approve(db,id) {
  const r=db.prepare(`UPDATE messages SET status='approved', approved_at=? WHERE id=? AND status='draft' AND contact_id IN (SELECT id FROM contacts WHERE eligibility IS NOT NULL AND verified_at IS NOT NULL AND status IN ('new','sent') AND email NOT IN (SELECT email FROM suppression))`).run(now(),id);
  if (!r.changes) throw new Error('Draft missing or contact not eligible');
}
export function metrics(db) {
  const count = sql => db.prepare(sql).get().n;
  return {companies:count('SELECT count(*) n FROM companies'), researched:count('SELECT count(*) n FROM companies WHERE research IS NOT NULL'), contacts:count('SELECT count(*) n FROM contacts'), verified:count('SELECT count(*) n FROM contacts WHERE verified_at IS NOT NULL'), drafts:count("SELECT count(*) n FROM messages WHERE status='draft'"), approved:count("SELECT count(*) n FROM messages WHERE status='approved'"), sent:count("SELECT count(*) n FROM messages WHERE status='sent'"), uncertain:count("SELECT count(*) n FROM messages WHERE status IN ('sending','uncertain')"), replies:count('SELECT count(*) n FROM replies'), interested:count("SELECT count(*) n FROM replies WHERE classification='interested'"), suppressed:count('SELECT count(*) n FROM suppression'), paused:halted(db)};
}
