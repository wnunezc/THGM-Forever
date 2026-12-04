import { nameKey, UserError } from './domain.js';

export const blizzardRegions = ['us', 'eu', 'kr', 'tw'];

export class BlizzardError extends UserError {
  constructor(status) {
    super('La consulta a Blizzard no respondió con datos válidos.');
    this.status = status;
  }
}

export function guildSlug(name) {
  return nameKey(name.trim()).replace(/['’]/gu, '').replace(/\s+/gu, '-');
}

export class BlizzardClient {
  constructor({ clientId, clientSecret, fetch = globalThis.fetch } = {}) {
    Object.assign(this, { clientId, clientSecret, fetch });
    this.classNames = new Map();
  }

  get configured() { return Boolean(this.clientId && this.clientSecret); }

  async json(url, options) {
    let response;
    try {
      response = await this.fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(8000) });
    } catch {
      throw new BlizzardError();
    }
    if (!response.ok) throw new BlizzardError(response.status);
    try { return await response.json(); } catch { throw new BlizzardError(); }
  }

  async authenticate() {
    const basic = Buffer.from(`${this.clientId}:${this.clientSecret}`).toString('base64');
    const body = await this.json('https://oauth.battle.net/token', {
      method: 'POST', headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=client_credentials',
    });
    if (typeof body?.access_token !== 'string' || !body.access_token || !Number.isFinite(body.expires_in)) {
      throw new BlizzardError();
    }
    return { value: body.access_token, expires: Date.now() + body.expires_in * 1000 };
  }

  async accessToken() {
    if (!this.configured) throw new BlizzardError('credentials');
    if (this.token?.expires > Date.now() + 30000) return this.token.value;
    this.authenticating ??= this.authenticate().finally(() => { this.authenticating = null; });
    this.token = await this.authenticating;
    return this.token.value;
  }

  async request(region, path, language, namespace = 'profile') {
    if (!blizzardRegions.includes(region)) throw new BlizzardError();
    const url = new URL(path, `https://${region}.api.blizzard.com`);
    url.search = new URLSearchParams({ namespace: `${namespace}-forever-${region}`, locale: language === 'en' ? 'en_US' : 'es_MX' });
    const token = await this.accessToken();
    try {
      return await this.json(url, { headers: { Authorization: `Bearer ${token}` } });
    } catch (error) {
      if (error.status !== 401) throw error;
      if (this.token?.value === token) this.token = null;
      return this.json(url, { headers: { Authorization: `Bearer ${await this.accessToken()}` } });
    }
  }

  guild(region, slug, language) {
    return this.request(region, `/data/wow/guild/${encodeURIComponent(slug)}`, language);
  }

  roster(region, slug, language) {
    return this.request(region, `/data/wow/guild/${encodeURIComponent(slug)}/roster`, language);
  }

  classes(region, language) {
    const key = `${region}/${language}`;
    if (!this.classNames.has(key)) {
      const pending = this.request(region, '/data/wow/playable-class/index', language, 'static')
        .then(data => new Map(data.classes.map(({ id, name }) => [id, name])))
        .catch(() => { this.classNames.delete(key); return new Map(); });
      this.classNames.set(key, pending);
    }
    return this.classNames.get(key);
  }
}
