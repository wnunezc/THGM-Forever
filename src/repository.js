import { DatabaseSync } from 'node:sqlite';
import { UserError, nicknameBase } from './domain.js';
/** In-memory projection and transactional notification outbox. */
export class Repository {
  constructor() {
    this.db = new DatabaseSync(':memory:');
    this.db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS members(guild TEXT NOT NULL,user TEXT NOT NULL,base TEXT NOT NULL,accepted_at TEXT,manual_display_name TEXT,PRIMARY KEY(guild,user));
      CREATE TABLE IF NOT EXISTS characters(id INTEGER PRIMARY KEY,guild TEXT NOT NULL,user TEXT NOT NULL,name TEXT NOT NULL,name_key TEXT NOT NULL,race TEXT NOT NULL,class_name TEXT NOT NULL,combat_role TEXT NOT NULL,secondary_combat_role TEXT,professions TEXT NOT NULL,is_main INTEGER NOT NULL,created_at TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 0,UNIQUE(guild,name_key),FOREIGN KEY(guild,user) REFERENCES members(guild,user));
      CREATE UNIQUE INDEX IF NOT EXISTS one_main ON characters(guild,user) WHERE is_main=1;
      CREATE TABLE IF NOT EXISTS outbox(id INTEGER PRIMARY KEY,character_id INTEGER NOT NULL UNIQUE REFERENCES characters(id),sent_at TEXT);
      CREATE TABLE IF NOT EXISTS sync_queue(guild TEXT NOT NULL,user TEXT NOT NULL,PRIMARY KEY(guild,user));
      CREATE TABLE IF NOT EXISTS panels(guild TEXT NOT NULL,kind TEXT NOT NULL,message TEXT NOT NULL,PRIMARY KEY(guild,kind));`);
  }
  transaction(fn){this.db.exec('BEGIN IMMEDIATE');try{const result=fn();this.db.exec('COMMIT');return result;}catch(e){this.db.exec('ROLLBACK');throw e;}}
  member(g,u){return this.db.prepare('SELECT * FROM members WHERE guild=? AND user=?').get(g,u);}
  ensureMember(g,u,base){this.db.prepare('INSERT OR IGNORE INTO members(guild,user,base) VALUES(?,?,?)').run(g,u,base);return this.member(g,u);}
  accept(g,u,base,at=new Date().toISOString()){return this.transaction(()=>{this.ensureMember(g,u,base);this.db.prepare('UPDATE members SET accepted_at=COALESCE(accepted_at,?) WHERE guild=? AND user=?').run(at,g,u);this.queue(g,u);});}
  list(g,u){return this.db.prepare('SELECT * FROM characters WHERE guild=? AND user=? ORDER BY is_main DESC,id').all(g,u);}
  find(g,key){return this.db.prepare('SELECT * FROM characters WHERE guild=? AND name_key=?').get(g,key);}
  character(guild, user, id) {
    return this.db.prepare(`SELECT c.*, m.base FROM characters c JOIN members m USING (guild, user)
      WHERE c.guild=? AND c.user=? AND c.id=?`).get(guild, user, id);
  }

  setMemberProfile(guild, user, base, displayName) {
    return this.transaction(() => {
      const result = this.db.prepare('UPDATE members SET base=?, manual_display_name=? WHERE guild=? AND user=?')
        .run(base, displayName, guild, user);
      if (!result.changes) throw new Error('Perfil de personaje ausente en el historial.');
      this.db.prepare('UPDATE characters SET revision=revision+1 WHERE guild=? AND user=?').run(guild, user);
      this.db.prepare('UPDATE outbox SET sent_at=NULL WHERE character_id IN (SELECT id FROM characters WHERE guild=? AND user=?)')
        .run(guild, user);
    });
  }
  validateEdit(guild, user, id, draft, revision) {
    const character = this.character(guild, user, id);
    if (!character) throw new UserError('Personaje no encontrado.');
    if (character.revision !== revision) throw new UserError('El personaje cambió. Vuelve a abrirlo desde Ver mis personajes.');
    const duplicate = this.find(guild, draft.key);
    if (duplicate && duplicate.id !== id) throw new UserError('El personaje ya está registrado en este servidor.');
  }
  editCharacter(guild, user, id, draft, revision) {
    return this.transaction(() => {
      this.validateEdit(guild, user, id, draft, revision);
      this.db.prepare(`UPDATE characters SET name=?, name_key=?, race=?, class_name=?, combat_role=?, secondary_combat_role=?, professions=?, revision=revision+1
        WHERE guild=? AND user=? AND id=?`).run(draft.name, draft.key, draft.race, draft.className, draft.combatRole,
        draft.secondaryCombatRole ?? null, JSON.stringify(draft.professions), guild, user, id);
      this.db.prepare('UPDATE outbox SET sent_at=NULL WHERE character_id=?').run(id);
      this.queue(guild, user);
    });
  }
  add(guild, user, base, draft, at = new Date().toISOString()) {
    return this.transaction(() => {
      this.ensureMember(guild, user, base);
      if (this.find(guild, draft.key)) throw new UserError('El personaje ya está registrado en este servidor.');
      const first = this.list(guild, user).length === 0;
      if (first) {
        this.db.prepare('UPDATE members SET base=? WHERE guild=? AND user=?').run(nicknameBase(base, draft.name), guild, user);
      }
      const result = this.db.prepare(`INSERT INTO characters(
        guild,user,name,name_key,race,class_name,combat_role,secondary_combat_role,professions,is_main,created_at
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(guild, user, draft.name, draft.key, draft.race, draft.className, draft.combatRole,
        draft.secondaryCombatRole ?? null, JSON.stringify(draft.professions), Number(first), at);
      const id = Number(result.lastInsertRowid);
      this.db.prepare('INSERT INTO outbox(character_id) VALUES(?)').run(id);
      this.queue(guild, user);
      return id;
    });
  }
  setMain(g,u,id){return this.transaction(()=>{if(!this.list(g,u).some(c=>c.id===id))throw new Error('Personaje no encontrado.');this.db.prepare('UPDATE characters SET is_main=0 WHERE guild=? AND user=?').run(g,u);this.db.prepare('UPDATE characters SET is_main=1 WHERE guild=? AND user=? AND id=?').run(g,u,id);this.queue(g,u);});}
  queue(g,u){this.db.prepare('INSERT OR IGNORE INTO sync_queue VALUES(?,?)').run(g,u);}
  knownUsers(g){return this.db.prepare('SELECT user FROM members WHERE guild=?').all(g);}
  pendingSync(g){return this.db.prepare('SELECT user FROM sync_queue WHERE guild=?').all(g);}
  synced(g,u){this.db.prepare('DELETE FROM sync_queue WHERE guild=? AND user=?').run(g,u);}
  pendingReports(guild) {
    return this.db.prepare(`SELECT o.id AS outbox_id, c.*, m.base FROM outbox o
      JOIN characters c ON c.id=o.character_id JOIN members m ON m.guild=c.guild AND m.user=c.user
      WHERE o.sent_at IS NULL AND c.guild=? ORDER BY o.id LIMIT 20`).all(guild);
  }
  reported(id, at = new Date().toISOString(), revision = 0) {
    this.db.prepare(`UPDATE outbox SET sent_at=? WHERE id=?
      AND EXISTS (SELECT 1 FROM characters WHERE id=outbox.character_id AND revision=?)`).run(at, id, revision);
  }
  panel(g,k){return this.db.prepare('SELECT message FROM panels WHERE guild=? AND kind=?').get(g,k)?.message;}
  savePanel(g,k,id){this.db.prepare('INSERT INTO panels VALUES(?,?,?) ON CONFLICT(guild,kind) DO UPDATE SET message=excluded.message').run(g,k,id);}
  close(){this.db.close();}
}
