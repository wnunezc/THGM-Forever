import { nickname, nicknameBase, characterName, nameKey, validateSelection, accessState, SyncStatus, UserError } from './domain.js';
/** Use cases. Discord adapter, storage and roster are injected. */
export class RegistrationService {
  constructor(config, repo, discord, roster, combatRoles) {
    Object.assign(this, { config, repo, discord, roster, combatRoles });
    this.locks = new Map();
    this.flushing = null;
    this.sentReports = new Map();
    this.automaticNicknames = new Map();
  }
  async locked(user,work){const previous=this.locks.get(user)??Promise.resolve();const next=previous.catch(()=>{}).then(work);this.locks.set(user,next);try{return await next;}finally{if(this.locks.get(user)===next)this.locks.delete(user);}}
  async accept(member){return this.locked(member.id,async()=>{await this.repo.accept(this.config.guildId,member.id,member.displayName);await this.discord.grantRules(member);await this.reconcile(member.id);});}
  registrationState(member, characterId) {
    const guild = this.config.guildId;
    const stored = this.repo.member(guild, member.id);
    const manualNickname = stored?.manual_display_name != null;
    if (characterId !== undefined) {
      const character = this.repo.character(guild, member.id, characterId);
      if (!character) throw new UserError('Personaje no encontrado.');
      return { isMain: Boolean(character.is_main), base: stored.base, revision: character.revision, manualNickname };
    }
    const isMain = this.repo.list(guild, member.id).length === 0;
    return { isMain, base: isMain ? member.displayName : stored.base, manualNickname };
  }

  async preview(member, draft, first, last) {
    validateSelection(this.config.catalog, this.config.faction, draft);
    const name = characterName(first, last);
    const key = nameKey(name);
    const { race, className, combatRole, secondaryCombatRole, professions, characterId } = draft;
    const { base, isMain, revision, manualNickname } = this.registrationState(member, characterId);
    if (revision !== draft.revision) throw new UserError('El personaje cambió. Vuelve a abrirlo desde Ver mis personajes.');
    const duplicate = this.repo.find(this.config.guildId, key);
    if (duplicate && duplicate.id !== characterId) throw new UserError('El personaje ya está registrado.');
    return { race, className, combatRole, secondaryCombatRole, professions: [...(professions ?? [])], name, key, base, isMain,
      characterId, revision, manualNickname, preview: manualNickname ? member.displayName : nickname(base, name) };
  }

  async register(member, draft) {
    return this.locked(member.id, async () => {
      const current = await this.discord.member(member.id);
      if (!current?.roles.cache.has(this.config.rulesRole)) {
        throw new UserError('Debes aceptar las reglas antes de registrar un personaje.');
      }
      validateSelection(this.config.catalog, this.config.faction, draft);
      if (draft.key !== nameKey(draft.name)) throw new UserError('Nombre inválido.');
      const { base, isMain, revision, manualNickname } = this.registrationState(current, draft.characterId);
      if (revision !== draft.revision) throw new UserError('El personaje cambió. Vuelve a abrirlo desde Ver mis personajes.');
      if (base !== draft.base || isMain !== draft.isMain || manualNickname !== draft.manualNickname) {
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
      return await this.reconcile(user);
    } catch (error) {
      console.error('Sincronización pendiente:', error.message);
      return SyncStatus.Pending;
    }
  }

  async saveManualProfile(member, stored, main) {
    const displayName = member.displayName;
    if (displayName === stored.manual_display_name) return false;
    const base = nicknameBase(displayName, main.name) || stored.base || displayName;
    await this.repo.setMemberProfile(this.config.guildId, member.id, base, displayName);
    this.automaticNicknames.delete(member.id);
    return true;
  }

  nicknameChanged(user, observedNickname) {
    return this.locked(user, async () => {
      const { guildId } = this.config;
      const stored = this.repo.member(guildId, user);
      const main = this.repo.list(guildId, user).find(character => character.is_main);
      if (!stored || !main) return false;
      const member = await this.discord.member(user);
      if (!member || member.nickname !== observedNickname) return false;
      if (stored.manual_display_name == null && (member.nickname === this.automaticNicknames.get(user) ||
          member.nickname === nickname(stored.base, main.name))) return false;
      return this.saveManualProfile(member, stored, main);
    });
  }

  async reconcile(user) {
    const { guildId, rulesRole } = this.config;
    const member = await this.discord.member(user);
    let status = SyncStatus.Complete;
    if (member) {
      const stored = this.repo.member(guildId, user);
      const characters = this.repo.list(guildId, user);
      const main = characters.find(character => character.is_main);
      const accepted = member.roles.cache.has(rulesRole);
      await this.discord.setAccess(member, accessState(accepted, Boolean(main)), Boolean(main));
      if (main && stored?.manual_display_name != null) {
        await this.saveManualProfile(member, stored, main);
        status = SyncStatus.NicknamePreserved;
      } else if (main && accepted && stored) {
        const desired = nickname(stored.base, main.name);
        const updated = await this.discord.setNickname(member, desired);
        if (updated === false) status = SyncStatus.NicknameBlocked;
        else this.automaticNicknames.set(user, desired);
      }
      await this.combatRoles?.reconcile(member, characters);
    }
    this.repo.synced(guildId, user);
    return status;
  }
  flush() {
    this.flushing ??= this.flushPending().finally(() => { this.flushing = null; });
    return this.flushing;
  }
  async flushPending() {
    const guild = this.config.guildId;
    if (await this.combatRoles?.initialize()) {
      for (const { user } of this.repo.knownUsers(guild)) this.repo.queue(guild, user);
    }
    for (const { user } of this.repo.pendingSync(guild)) {
      try {
        await this.locked(user, () => this.reconcile(user));
      } catch (error) {
        console.error('Reintento de sincronización:', user, error.message);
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
