import { nickname, characterName, nameKey, validateSelection, accessState, UserError } from './domain.js';
/** Use cases. Discord adapter, storage and roster are injected. */
export class RegistrationService {
  constructor(config,repo,discord,roster){Object.assign(this,{config,repo,discord,roster});this.locks=new Map();this.flushing=null;this.sentReports=new Map();}
  async locked(user,work){const previous=this.locks.get(user)??Promise.resolve();const next=previous.catch(()=>{}).then(work);this.locks.set(user,next);try{return await next;}finally{if(this.locks.get(user)===next)this.locks.delete(user);}}
  async accept(member){return this.locked(member.id,async()=>{await this.repo.accept(this.config.guildId,member.id,member.displayName);await this.discord.grantRules(member);await this.reconcile(member.id);});}
  registrationState(member, characterId) {
    const guild = this.config.guildId;
    if (characterId !== undefined) {
      const character = this.repo.character(guild, member.id, characterId);
      if (!character) throw new UserError('Personaje no encontrado.');
      return { isMain: Boolean(character.is_main), base: this.repo.member(guild, member.id).base, revision: character.revision };
    }
    const isMain = this.repo.list(guild, member.id).length === 0;
    return { isMain, base: isMain ? member.displayName : this.repo.member(guild, member.id).base };
  }

  async preview(member, draft, first, last) {
    validateSelection(this.config.catalog, this.config.faction, draft);
    const name = characterName(first, last);
    const key = nameKey(name);
    const { race, className, combatRole, professions, characterId } = draft;
    const { base, isMain, revision } = this.registrationState(member, characterId);
    if (revision !== draft.revision) throw new UserError('El personaje cambió. Vuelve a abrirlo desde Ver mis personajes.');
    const duplicate = this.repo.find(this.config.guildId, key);
    if (duplicate && duplicate.id !== characterId) throw new UserError('El personaje ya está registrado.');
    return { race, className, combatRole, professions: [...(professions ?? [])], name, key, base, isMain,
      characterId, revision, preview: nickname(base, name) };
  }

  async register(member, draft) {
    return this.locked(member.id, async () => {
      const current = await this.discord.member(member.id);
      if (!current?.roles.cache.has(this.config.rulesRole)) {
        throw new UserError('Debes aceptar las reglas antes de registrar un personaje.');
      }
      validateSelection(this.config.catalog, this.config.faction, draft);
      if (draft.key !== nameKey(draft.name)) throw new UserError('Nombre inválido.');
      const { base, isMain, revision } = this.registrationState(current, draft.characterId);
      if (revision !== draft.revision) throw new UserError('El personaje cambió. Vuelve a abrirlo desde Ver mis personajes.');
      if (base !== draft.base || isMain !== draft.isMain) {
        throw new UserError('Los datos del registro cambiaron. Pulsa Corregir para actualizar la vista previa.');
      }
      nickname(base, draft.name);
      if (draft.characterId === undefined) {
        await this.repo.add(this.config.guildId, member.id, base, draft);
      } else {
        await this.repo.editCharacter(this.config.guildId, member.id, draft.characterId, draft, revision);
      }
      return this.syncAfterSave(member.id);
    });
  }

  async main(user, id) {
    return this.locked(user, async () => {
      const guild = this.config.guildId;
      const selected = this.repo.list(guild, user).find(character => character.id === id);
      if (!selected) throw new UserError('Personaje no encontrado.');
      nickname(this.repo.member(guild, user).base, selected.name);
      await this.repo.setMain(guild, user, id);
      return this.syncAfterSave(user);
    });
  }

  async syncAfterSave(user) {
    try {
      await this.reconcile(user);
      return true;
    } catch (error) {
      console.error('Sincronización pendiente:', error.message);
      return false;
    }
  }
  async reconcile(user){const c=this.config;const m=await this.discord.member(user);if(!m){this.repo.synced(c.guildId,user);return;}const stored=this.repo.member(c.guildId,user);const main=this.repo.list(c.guildId,user).find(v=>v.is_main);const accepted=m.roles.cache.has(c.rulesRole);const registered=Boolean(main);const allowed=accessState(accepted,registered);await this.discord.setAccess(m,allowed,registered);if(main&&accepted&&stored)await this.discord.setNickname(m,nickname(stored.base,main.name));this.repo.synced(c.guildId,user);}
  flush() {
    this.flushing ??= this.flushPending().finally(() => { this.flushing = null; });
    return this.flushing;
  }
  async flushPending() {
    const guild = this.config.guildId;
    for (const { user } of this.repo.pendingSync(guild)) {
      try {
        await this.locked(user, () => this.reconcile(user));
      } catch (error) {
        console.error('Reintento de roles:', user, error.message);
      }
    }
    if (this.config.recruitmentChannel === null && !this.config.commandsChannel) return;
    for (const row of this.repo.pendingReports(guild)) {
      const id = row.outbox_id;
      try {
        if (this.sentReports.get(id) !== row.revision) {
          const status = await this.roster.status(row.name);
          await this.discord.report(row, status);
          this.sentReports.set(id, row.revision);
        }
        await this.repo.reported(id, undefined, row.revision);
        this.sentReports.delete(id);
      } catch (error) {
        console.error('Reintento de aviso:', id, error.message);
      }
    }
  }
}
