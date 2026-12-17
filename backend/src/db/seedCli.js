import { getDb } from './database.js';
import { seedDemoDataIfEmpty } from './seed.js';

const db = getDb();
const result = seedDemoDataIfEmpty(db);
console.log(result.message);
