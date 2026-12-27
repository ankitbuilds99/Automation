import { readFileSync, writeFileSync } from 'node:fs';
import { config } from './config.mjs';
import { openStore, putCompany, putContact, markEligible, grantPermission, approve, suppress, setPaused, metrics, now, event } from './store.mjs';
import { providers } from './providers.mjs';
import { parseCsv,toCsv } from './csv.mjs';
const c=config(), db=openStore(c.db);
const [command,...args]=process.argv.slice(2);
const show=x=>console.log(JSON.stringify(x,null,2));
try {
  switch(command) {
    case 'import': {
      const rows=parseCsv(readFileSync(args[0],'utf8'));
      db.exec('BEGIN IMMEDIATE');
      try {
        for(const r of rows) {
          const company=putCompany(db,r.company,r.website);
          if(r.email) putContact(db,company.id,r.name,r.role,r.email);
        }
        db.exec('COMMIT');
      } catch(e){db.exec('ROLLBACK');throw e;}
      show({imported:rows.length});break;
    }
    case 'contacts': show(db.prepare('SELECT contacts.*,companies.name company FROM contacts JOIN companies ON companies.id=contacts.company_id ORDER BY contacts.id').all());break;
    case 'verify': {
      const contact=db.prepare("SELECT * FROM contacts WHERE id=? AND status='new'").get(Number(args[0]));
      if(!contact) throw new Error('Contact not found or unavailable');
      if(await providers(c).verify(contact.email)) db.prepare('UPDATE contacts SET verified_at=? WHERE id=?').run(now(),contact.id);
      else suppress(db,contact.email,'verification_failed');
      show(db.prepare('SELECT id,email,verified_at,status FROM contacts WHERE id=?').get(contact.id));break;
    }
    case 'eligible': grantPermission(db,Number(args[0]),{basis:args[1],expiresAt:args[2],source:args.slice(3).join(' ')});show({updated:true});break;
    case 'drafts': show(db.prepare("SELECT messages.*,contacts.email FROM messages JOIN contacts ON contacts.id=messages.contact_id WHERE messages.status IN ('draft','approved') ORDER BY messages.id").all());break;
    case 'approve': approve(db,Number(args[0]));show({approved:true});break;
    case 'reject': {
      if(!db.prepare("UPDATE messages SET status='cancelled' WHERE id=? AND status IN ('draft','approved')").run(Number(args[0])).changes) throw new Error('Draft not found');
      show({cancelled:true});break;
    }
    case 'suppress': suppress(db,args[0],args.slice(1).join(' ')||'manual');show({suppressed:true});break;
    case 'pause': setPaused(db,true);show({paused:true});break;
    case 'resume': setPaused(db,false);show({paused:false});break;
    case 'metrics': show(metrics(db));break;
    case 'events': show(db.prepare('SELECT * FROM events ORDER BY id DESC LIMIT 100').all());break;
    case 'uncertain': show(db.prepare("SELECT messages.*,contacts.email FROM messages JOIN contacts ON contacts.id=messages.contact_id WHERE messages.status IN ('sending','uncertain')").all());break;
    case 'cancel-uncertain': {
      if(args[1]!=='reviewed')throw new Error('Check Gmail Sent first, then pass reviewed');
      const id=Number(args[0]);
      if(!db.prepare("UPDATE messages SET status='cancelled' WHERE id=? AND status IN ('sending','uncertain')").run(id).changes)throw new Error('Unknown attempt not found');
      const m=db.prepare('SELECT contact_id FROM messages WHERE id=?').get(id);
      db.prepare("UPDATE contacts SET status='manual_review',next_at=NULL WHERE id=? AND status!='suppressed'").run(m.contact_id);
      event(db,'uncertain_cancelled',id,'Manual review, never retry');show({cancelled:true});break;
    }
    case 'export': {
      if(!args[0])throw new Error('Provide CSV output path');
      const rows=db.prepare("SELECT contacts.id,companies.name company,companies.domain,companies.score,contacts.name,contacts.role,contacts.email,contacts.status,contacts.step,contacts.sent_at,contacts.next_at FROM contacts JOIN companies ON companies.id=contacts.company_id ORDER BY contacts.id").all();
      writeFileSync(args[0],toCsv(rows),{mode:0o600});show({exported:rows.length});break;
    }
    default: console.error('Commands: import FILE | contacts | verify ID | eligible ID BASIS EXPIRY SOURCE | drafts | approve ID | reject ID | suppress EMAIL REASON | pause | resume | metrics | events | uncertain | cancel-uncertain ID reviewed | export FILE');process.exitCode=1;
  }
} catch(e){console.error(e.message);process.exitCode=1;} finally{db.close();}
