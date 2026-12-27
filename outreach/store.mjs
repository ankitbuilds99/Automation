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
    CREATE TABLE IF NOT EXISTS jobs (kind TEXT NOT NULL,entity_id INTEGER NOT NULL,state TEXT NOT NULL,attempts INTEGER NOT NULL,available_at TEXT NOT NULL,lease_until TEXT,lease_token TEXT,PRIMARY KEY(kind,entity_id));
    CREATE TABLE IF NOT EXISTS reply_checks (contact_id INTEGER PRIMARY KEY REFERENCES contacts(id),checked_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS evidence_history (id INTEGER PRIMARY KEY,company_id INTEGER NOT NULL REFERENCES companies(id),research TEXT NOT NULL,score INTEGER NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS draft_quality (message_id INTEGER PRIMARY KEY REFERENCES messages(id),score INTEGER NOT NULL,grounded INTEGER NOT NULL,notes TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS permissions (contact_id INTEGER PRIMARY KEY REFERENCES contacts(id),basis TEXT NOT NULL,source TEXT NOT NULL,reviewed_at TEXT NOT NULL,expires_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS attribution (contact_id INTEGER PRIMARY KEY REFERENCES contacts(id),score INTEGER,signal_type TEXT,variant TEXT,recorded_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS outcome_history (id INTEGER PRIMARY KEY,contact_id INTEGER REFERENCES contacts(id),stage TEXT NOT NULL,revenue_cents INTEGER NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS provider_usage (id INTEGER PRIMARY KEY,provider TEXT NOT NULL,operation TEXT NOT NULL,success INTEGER NOT NULL,duration_ms INTEGER NOT NULL,input_tokens INTEGER,output_tokens INTEGER,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS audit_log (id INTEGER PRIMARY KEY,actor TEXT NOT NULL,action TEXT NOT NULL,result TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS companies_score_idx ON companies(score,updated_at);
    CREATE INDEX IF NOT EXISTS contacts_company_status_idx ON contacts(company_id,status);
    CREATE INDEX IF NOT EXISTS contacts_status_next_idx ON contacts(status,next_at);
    CREATE INDEX IF NOT EXISTS messages_status_idx ON messages(status,id);
    CREATE INDEX IF NOT EXISTS messages_attempt_idx ON messages(attempt_at);
    CREATE INDEX IF NOT EXISTS replies_contact_idx ON replies(contact_id,created_at);
    CREATE INDEX IF NOT EXISTS events_kind_idx ON events(kind,entity_id);
    CREATE INDEX IF NOT EXISTS jobs_ready_idx ON jobs(kind,state,available_at);
    CREATE INDEX IF NOT EXISTS provider_usage_time_idx ON provider_usage(created_at);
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
export function grantPermission(db,id,{basis,source,expiresAt}){
  if(!['consent','existing_relationship','other_documented_permission'].includes(basis)||typeof source!=='string'||source.trim().length<12||source.length>1000)throw new Error('Document actual permission basis and source');
  const expiry=Date.parse(expiresAt);
  if(!Number.isFinite(expiry)||expiry<=Date.now()||expiry>Date.now()+366*86400000)throw new Error('Permission review expiry must be within one year');
  const contact=db.prepare('SELECT * FROM contacts WHERE id=?').get(id);
  if(!contact||contact.status==='suppressed'||db.prepare('SELECT 1 FROM suppression WHERE email=?').get(contact.email))throw new Error('Contact suppressed or unavailable');
  db.prepare('INSERT INTO permissions VALUES(?,?,?,?,?) ON CONFLICT(contact_id) DO UPDATE SET basis=excluded.basis,source=excluded.source,reviewed_at=excluded.reviewed_at,expires_at=excluded.expires_at').run(id,basis,source.trim(),now(),new Date(expiry).toISOString());
  db.prepare('UPDATE contacts SET eligibility=? WHERE id=?').run(basis+': '+source.trim(),id);
}
export function hasPermission(db,id){return Boolean(db.prepare('SELECT 1 FROM permissions WHERE contact_id=? AND expires_at>?').get(id,now()));}
export function approve(db,id) {
  const r=db.prepare(`UPDATE messages SET status='approved', approved_at=? WHERE id=? AND status='draft' AND contact_id IN (SELECT id FROM contacts WHERE eligibility IS NOT NULL AND verified_at IS NOT NULL AND status IN ('new','sent') AND email NOT IN (SELECT email FROM suppression))`).run(now(),id);
  if (!r.changes) throw new Error('Draft missing or contact not eligible');
}
export function metrics(db) {
  const count = sql => db.prepare(sql).get().n;
  return {companies:count('SELECT count(*) n FROM companies'), researched:count('SELECT count(*) n FROM companies WHERE research IS NOT NULL'), contacts:count('SELECT count(*) n FROM contacts'), verified:count('SELECT count(*) n FROM contacts WHERE verified_at IS NOT NULL'), drafts:count("SELECT count(*) n FROM messages WHERE status='draft'"), approved:count("SELECT count(*) n FROM messages WHERE status='approved'"), sent:count("SELECT count(*) n FROM messages WHERE status='sent'"), uncertain:count("SELECT count(*) n FROM messages WHERE status IN ('sending','uncertain')"), replies:count('SELECT count(*) n FROM replies'), interested:count("SELECT count(*) n FROM replies WHERE classification='interested'"), suppressed:count('SELECT count(*) n FROM suppression'), paused:halted(db)};
}
