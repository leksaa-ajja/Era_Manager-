const { MongoClient } = require('mongodb');
const config = require('./config.js');
require('dotenv').config();

let client;
const runtimeAutoplaySettings = new Map();
const runtimePrefixUsers = new Set();
const databaseWarningTimes = new Map();

function warnDatabaseFallback(operation, error) {
    const now = Date.now();
    const lastWarning = databaseWarningTimes.get(operation) || 0;
    if (now - lastWarning < 60000) return;
    databaseWarningTimes.set(operation, now);
    console.warn(`[ DATABASE ] ${operation} is using runtime fallback: ${error?.message || error}`);
}

function withDatabaseTimeout(promise, timeoutMs = 2000) {
    let timer;
    return Promise.race([
        promise,
        new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('MongoDB operation timed out; using runtime settings.')), timeoutMs);
        })
    ]).finally(() => clearTimeout(timer));
}

async function setAutoplaySetting(guildId, key, value) {
    const current = runtimeAutoplaySettings.get(guildId) || {};
    runtimeAutoplaySettings.set(guildId, { ...current, [key]: value });
    if (!autoplayCollection) return { persisted: false };
    try {
        await withDatabaseTimeout(autoplayCollection.updateOne(
            { guildId }, { $set: { [key]: value } }, { upsert: true }
        ));
        return { persisted: true };
    } catch (error) {
        console.warn(`[ DATABASE ] ${key} saved in runtime memory only for guild ${guildId}: ${error.message}`);
        return { persisted: false };
    }
}

async function getAutoplaySettings(guildId) {
    const runtime = runtimeAutoplaySettings.get(guildId) || {};
    if (!autoplayCollection) return runtime;
    try {
        const stored = await withDatabaseTimeout(autoplayCollection.findOne({ guildId }));
        return { ...(stored || {}), ...runtime };
    } catch (error) {
        warnDatabaseFallback('Autoplay settings lookup', error);
        return runtime;
    }
}

function prefixUserKey(guildId, userId) {
    return `${guildId}:${userId}`;
}

async function grantPrefixUser(guildId, userId) {
    const key = prefixUserKey(guildId, userId);
    runtimePrefixUsers.add(key);
    if (!prefixUserCollection) return { persisted: false };
    try {
        await withDatabaseTimeout(prefixUserCollection.updateOne(
            { guildId, userId },
            { $set: { guildId, userId, grantedAt: new Date() } },
            { upsert: true }
        ));
        return { persisted: true };
    } catch (error) {
        console.warn(`[ DATABASE ] No-prefix access is runtime-only for ${userId} in ${guildId}: ${error.message}`);
        return { persisted: false };
    }
}

async function hasPrefixAccess(guildId, userId) {
    const key = prefixUserKey(guildId, userId);
    if (runtimePrefixUsers.has(key)) return true;
    if (!prefixUserCollection) return false;
    try {
        const record = await withDatabaseTimeout(prefixUserCollection.findOne({ guildId, userId }, { projection: { _id: 1 } }));
        if (record) runtimePrefixUsers.add(key);
        return Boolean(record);
    } catch (error) {
        warnDatabaseFallback('No-prefix access lookup', error);
        return false;
    }
}

if (config.mongodbUri) {
    client = new MongoClient(config.mongodbUri);
} else {
    console.warn('\\x1b[33m[ WARNING ]\\x1b[0m MongoDB URI is not defined in the configuration.');
}

async function connectToDatabase() {
    if (!client) {
        console.warn('\\x1b[33m[ WARNING ]\\x1b[0m Skipping MongoDB connection: MONGODB_URI is not configured.');
        return false;
    }
    await client.connect();
    return true;
}

const db = client ? client.db('PrimeMusicSSRR') : null;
const playlistCollection = db ? db.collection('SongPlayLists') : null;
const autoplayCollection = db ? db.collection('AutoplaySettings') : null;
const languageCollection = db ? db.collection('GuildLanguages') : null;
const prefixUserCollection = db ? db.collection('PrefixUsers') : null;

function getLanguageCollection() {
    return languageCollection;
}

module.exports = {
    connectToDatabase,
    playlistCollection,
    autoplayCollection,
    getLanguageCollection,
    setAutoplaySetting,
    getAutoplaySettings,
    grantPrefixUser,
    hasPrefixAccess
};
