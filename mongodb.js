const { MongoClient } = require('mongodb');
const config = require('./config.js');
require('dotenv').config();

let client;
const runtimeAutoplaySettings = new Map();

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
        return runtime;
    }
}

if (config.mongodbUri) {
    client = new MongoClient(config.mongodbUri);
} else {
    console.warn('\x1b[33m[ WARNING ]\x1b[0m MongoDB URI is not defined in the configuration.');
}

async function connectToDatabase() {
    if (!client) {
        console.warn('\x1b[33m[ WARNING ]\x1b[0m Skipping MongoDB connection: MONGODB_URI is not configured.');
        return false;
    }
    await client.connect();
    return true;
}

const db = client ? client.db('PrimeMusicSSRR') : null;
const playlistCollection = db ? db.collection('SongPlayLists') : null;
const autoplayCollection = db ? db.collection('AutoplaySettings') : null;
const languageCollection = db ? db.collection('GuildLanguages') : null;

function getLanguageCollection() {
    return languageCollection;
}

module.exports = { connectToDatabase, playlistCollection, autoplayCollection, getLanguageCollection, setAutoplaySetting, getAutoplaySettings };
