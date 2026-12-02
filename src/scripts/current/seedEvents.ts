import path from 'node:path';
import { readFile } from 'node:fs/promises';

import { Timestamp } from 'firebase-admin/firestore';

import type { ScriptContext } from '../../interfaces/ScriptContext.js';
import type { Event } from '../../interfaces/Event.js';

const filePath = path.resolve('data/current/events.json');

export const script = async ({ db, projectId }: ScriptContext) => {
    const events = JSON.parse(await readFile(filePath, 'utf-8'));
    const collectionName = "events";
    const batch = db.batch();
    const problems = [];
    for (let i = 0; i < events.length; i++) {
        const { docId, edate, ename, evenue, etype, edescription }: Event = events[i];
        if (!ename || !ename?.length) {
            problems.push({ docId, message: `invalid ename "${ename}"` });
        }
        if (!evenue || !evenue?.length) {
            problems.push({ docId, message: `invalid evenue "${evenue}"` });
        }
        if (!etype || !etype?.length || !['physical', 'virtual'].includes(etype)) {
            problems.push({ docId, message: `invalid etype "${etype}"` });
        }
        if (isNaN(new Date(edate).getTime())) {
            problems.push({ docId, message: `invalid edate "${edate}"` });
        }
    }
    if (problems.length > 0) {
        console.error(problems);
        process.exit(1);
    }
    for (const { docId, edate, ...rest } of events) {
        const eventsRef = db.collection(collectionName).doc(docId);
        const edateTimestamp = Timestamp.fromDate(new Date(edate));
        batch.set(eventsRef, { docId, edate: edateTimestamp, ...rest });
    }
    try {
        await batch.commit();
        console.log(`Seeded ${events.length} events into ${collectionName}`);
    } catch (error) {
        console.error(`Error seeding ${events.length} events into ${collectionName} : ${(error as Error).message}`);
        process.exit(1);
    }
};