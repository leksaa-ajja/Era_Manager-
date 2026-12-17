const { MongoClient } = require('mongodb');
const config = require('./config.js');
require('dotenv').config();

let client;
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

module.exports = { connectToDatabase, playlistCollection, autoplayCollection, getLanguageCollection };
