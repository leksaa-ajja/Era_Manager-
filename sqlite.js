const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

// SQLite is local, persistent storage. Override SQLITE_PATH if the host uses
// a dedicated persistent-volume mount.
const configuredPath = process.env.SQLITE_PATH || path.join(__dirname, 'storage', 'sonic.sqlite');
const databasePath = path.isAbsolute(configuredPath) ? configuredPath : path.join(__dirname, configuredPath);
fs.mkdirSync(path.dirname(databasePath), { recursive: true });

const database = new DatabaseSync(databasePath);
database.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS documents (
    collection TEXT NOT NULL,
    document_id TEXT NOT NULL,
    data TEXT NOT NULL,
    PRIMARY KEY (collection, document_id)
  );
  CREATE INDEX IF NOT EXISTS idx_documents_collection ON documents(collection);
  CREATE TABLE IF NOT EXISTS user_access (
    user_id TEXT NOT NULL,
    access_type TEXT NOT NULL CHECK (access_type IN ('no_prefix', 'special')),
    expires_at INTEGER NOT NULL,
    granted_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, access_type)
  );
  CREATE INDEX IF NOT EXISTS idx_user_access_expiry ON user_access(expires_at);
  CREATE TABLE IF NOT EXISTS music_request_setup (
    guild_id TEXT PRIMARY KEY,
    category_id TEXT NOT NULL,
    request_channel_id TEXT NOT NULL,
    panel_channel_id TEXT NOT NULL,
    panel_message_id TEXT
  );
  CREATE TABLE IF NOT EXISTS music_control_panel (\n    guild_id TEXT PRIMARY KEY,\n    channel_id TEXT NOT NULL,\n    message_id TEXT NOT NULL,\n    created_at TEXT NOT NULL\n  );\n  CREATE TABLE IF NOT EXISTS access_panel (
    panel_key TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL,
    message_id TEXT NOT NULL
  );
`);

// One-time cleanup: discard legacy music-request setup records before the
// replacement single-panel setup is introduced. Other SQLite data is preserved.
database.exec('DELETE FROM music_request_setup');

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}
function matches(document, query = {}) {
  return Object.entries(query).every(([key, expected]) => {
    const actual = document?.[key];
    if (expected && typeof expected === 'object' && !Array.isArray(expected)) {
      if ('$in' in expected) return expected.$in.includes(actual);
      if ('$ne' in expected) return actual !== expected.$ne;
    }
    return actual === expected;
  });
}
function applyUpdate(document, update = {}) {
  const next = clone(document) || {};
  if (!Object.keys(update).some(key => key.startsWith('$'))) {
    return { ...next, ...clone(update) };
  }
  for (const [key, value] of Object.entries(update.$set || {})) next[key] = clone(value);
  for (const [key, value] of Object.entries(update.$push || {})) {
    if (!Array.isArray(next[key])) next[key] = [];
    if (value && typeof value === 'object' && Array.isArray(value.$each)) next[key].push(...clone(value.$each));
    else next[key].push(clone(value));
  }
  for (const [key, value] of Object.entries(update.$addToSet || {})) {
    if (!Array.isArray(next[key])) next[key] = [];
    const values = value && typeof value === 'object' && Array.isArray(value.$each) ? value.$each : [value];
    for (const candidate of values) {
      const serialized = JSON.stringify(candidate);
      if (!next[key].some(item => JSON.stringify(item) === serialized)) next[key].push(clone(candidate));
    }
  }
  for (const [key, value] of Object.entries(update.$pull || {})) {
    if (!Array.isArray(next[key])) continue;
    next[key] = next[key].filter(item => {
      if (value && typeof value === 'object' && !Array.isArray(value)) return !matches(item, value);
      return item !== value;
    });
  }
  for (const [key, value] of Object.entries(update.$inc || {})) next[key] = (Number(next[key]) || 0) + Number(value);
  for (const key of Object.keys(update.$unset || {})) delete next[key];
  return next;
}
class SQLiteCollection {
  constructor(name) { this.name = name; }
  async findOne(query = {}) {
    const rows = database.prepare('SELECT data FROM documents WHERE collection = ?').all(this.name);
    for (const row of rows) {
      const document = JSON.parse(row.data);
      if (matches(document, query)) return clone(document);
    }
    return null;
  }
  find(query = {}) {
    return {
      toArray: async () => database.prepare('SELECT data FROM documents WHERE collection = ?')
        .all(this.name).map(row => JSON.parse(row.data)).filter(doc => matches(doc, query)).map(clone)
    };
  }
  async insertOne(document) {
    const value = clone(document);
    value._id = value._id || require('node:crypto').randomUUID();
    database.prepare('INSERT INTO documents (collection, document_id, data) VALUES (?, ?, ?)')
      .run(this.name, String(value._id), JSON.stringify(value));
    return { acknowledged: true, insertedId: value._id };
  }
  async updateOne(query, update, options = {}) {
    const rows = database.prepare('SELECT document_id, data FROM documents WHERE collection = ?').all(this.name);
    const row = rows.find(item => matches(JSON.parse(item.data), query));
    if (!row && !options.upsert) return { acknowledged: true, matchedCount: 0, modifiedCount: 0 };
    const original = row ? JSON.parse(row.data) : { ...query };
    const next = applyUpdate(original, update);
    next._id = next._id || row?.document_id || require('node:crypto').randomUUID();
    database.prepare(`INSERT INTO documents (collection, document_id, data) VALUES (?, ?, ?)
      ON CONFLICT(collection, document_id) DO UPDATE SET data = excluded.data`)
      .run(this.name, String(next._id), JSON.stringify(next));
    return { acknowledged: true, matchedCount: row ? 1 : 0, modifiedCount: 1, upsertedId: row ? null : next._id };
  }
  async deleteOne(query = {}) {
    const rows = database.prepare('SELECT document_id, data FROM documents WHERE collection = ?').all(this.name);
    const row = rows.find(item => matches(JSON.parse(item.data), query));
    if (!row) return { acknowledged: true, deletedCount: 0 };
    database.prepare('DELETE FROM documents WHERE collection = ? AND document_id = ?').run(this.name, row.document_id);
    return { acknowledged: true, deletedCount: 1 };
  }
}

const playlistCollection = new SQLiteCollection('playlists');
const autoplayCollection = new SQLiteCollection('guild_settings');
const languageCollection = new SQLiteCollection('guild_settings');
const prefixUserCollection = new SQLiteCollection('prefix_users');

function getLanguageCollection() { return languageCollection; }
async function connectToDatabase() {
  database.prepare('SELECT 1').get();
  return true;
}
async function setAutoplaySetting(guildId, key, value) {
  await autoplayCollection.updateOne({ guildId }, { $set: { guildId, [key]: value } }, { upsert: true });
  return { persisted: true };
}
async function getAutoplaySettings(guildId) {
  return (await autoplayCollection.findOne({ guildId })) || {};
}
async function set247Settings(guildId, settings) {
  const current = await getAutoplaySettings(guildId);
  const next = {
    guildId: String(guildId),
    ...current,
    twentyfourseven: settings.enabled === true,
    twentyfoursevenChannelId: settings.enabled ? String(settings.voiceChannelId) : null,
    twentyfoursevenTextChannelId: settings.enabled ? String(settings.textChannelId || '') : null,
    twentyfoursevenUpdatedAt: new Date().toISOString()
  };
  await autoplayCollection.updateOne({ guildId: String(guildId) }, { $set: next }, { upsert: true });
  return next;
}
async function get247Settings(guildId) {
  const settings = await getAutoplaySettings(String(guildId));
  return settings?.twentyfourseven === true && settings?.twentyfoursevenChannelId
    ? settings : null;
}
async function getAll247Settings() {
  return (await autoplayCollection.find({ twentyfourseven: true }).toArray())
    .filter(settings => settings?.guildId && settings?.twentyfoursevenChannelId);
}
async function grantPrefixUser(guildId, userId) {
  await prefixUserCollection.updateOne({ guildId, userId }, {
    $set: { guildId, userId, grantedAt: new Date().toISOString() }
  }, { upsert: true });
  return { persisted: true };
}
async function hasPrefixAccess(guildId, userId) {
  return Boolean(await prefixUserCollection.findOne({ guildId, userId }));
}

const ACCESS_DURATION_MS = 21 * 24 * 60 * 60 * 1000;
function getClaimAccess(userId, accessType) {
  const row = database.prepare('SELECT user_id, access_type, expires_at, granted_at FROM user_access WHERE user_id = ? AND access_type = ?').get(String(userId), String(accessType));
  if (!row) return null;
  if (Number(row.expires_at) <= Date.now()) {
    database.prepare('DELETE FROM user_access WHERE user_id = ? AND access_type = ?').run(String(userId), String(accessType));
    return null;
  }
  return row;
}
function claimAccess(userId, accessType) {
  const existing = getClaimAccess(userId, accessType);
  if (existing) return { status: 'active', record: existing };
  const now = Date.now();
  const expiresAt = now + ACCESS_DURATION_MS;
  const result = database.prepare('INSERT OR IGNORE INTO user_access (user_id, access_type, expires_at, granted_at) VALUES (?, ?, ?, ?)').run(String(userId), String(accessType), expiresAt, now);
  const record = getClaimAccess(userId, accessType);
  if (!record) throw new Error('Could not persist access claim in SQLite');
  return { status: result.changes === 1 ? 'claimed' : 'active', record };
}
function getAccessPanel() {
  return database.prepare("SELECT channel_id, message_id FROM access_panel WHERE panel_key = 'main'").get() || null;
}
function saveAccessPanel(channelId, messageId) {
  database.prepare("INSERT INTO access_panel (panel_key, channel_id, message_id) VALUES ('main', ?, ?) ON CONFLICT(panel_key) DO UPDATE SET channel_id = excluded.channel_id, message_id = excluded.message_id").run(String(channelId), String(messageId));
}
function getMusicRequestSetup(guildId) {
  return database.prepare('SELECT guild_id, category_id, request_channel_id, panel_channel_id, panel_message_id FROM music_request_setup WHERE guild_id = ?').get(String(guildId)) || null;
}
function saveMusicRequestSetup(guildId, data) {
  database.prepare(`INSERT INTO music_request_setup (guild_id, category_id, request_channel_id, panel_channel_id, panel_message_id)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(guild_id) DO UPDATE SET category_id=excluded.category_id, request_channel_id=excluded.request_channel_id, panel_channel_id=excluded.panel_channel_id, panel_message_id=excluded.panel_message_id`)
    .run(String(guildId), String(data.categoryId), String(data.requestChannelId), String(data.panelChannelId), data.panelMessageId ? String(data.panelMessageId) : null);
  return getMusicRequestSetup(guildId);
}
function saveMusicControlPanel(guildId, channelId, messageId) {\n  database.prepare('INSERT INTO music_control_panel (guild_id, channel_id, message_id, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(guild_id) DO UPDATE SET channel_id=excluded.channel_id, message_id=excluded.message_id, created_at=excluded.created_at').run(String(guildId), String(channelId), String(messageId), new Date().toISOString());\n  return getMusicControlPanel(guildId);\n}\nfunction getMusicControlPanel(guildId) {\n  return database.prepare('SELECT guild_id, channel_id, message_id, created_at FROM music_control_panel WHERE guild_id = ?').get(String(guildId)) || null;\n}\nfunction deleteMusicControlPanel(guildId) {\n  return database.prepare('DELETE FROM music_control_panel WHERE guild_id = ?').run(String(guildId)).changes > 0;\n}\nfunction closeDatabase() { database.close(); }

module.exports = {
  connectToDatabase, playlistCollection, autoplayCollection,
  getLanguageCollection, setAutoplaySetting, getAutoplaySettings, set247Settings, get247Settings, getAll247Settings,
  grantPrefixUser, hasPrefixAccess, getClaimAccess, claimAccess, getAccessPanel, saveAccessPanel, getMusicRequestSetup, saveMusicRequestSetup, saveMusicControlPanel, getMusicControlPanel, deleteMusicControlPanel, closeDatabase, databasePath
};
