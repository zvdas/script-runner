import path from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';

import { Timestamp } from 'firebase-admin/firestore';

import type { ScriptContext } from '../../interfaces/ScriptContext.js';
import type { Event } from '../../interfaces/Event.js';

const filePath = path.resolve('data/current/events.json');

export const script = async ({ db, projectId }: ScriptContext) => {
    const events = JSON.parse(await readFile(filePath, 'utf-8'));
    const collectionName = "events";
    const problems = [];

    // validations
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

    // error logging
    if (problems.length > 0) {
        console.error(problems);
        process.exit(1);
    }

    // error handling - docId generation
    let generated = 0;
    for (const event of events) {
        if (!event?.docId || !event?.docId?.length) {
            event.docId = db.collection(collectionName).doc().id;
            console.log(`Generated docId for "${event.ename}" : "${event.docId}`);
            generated++;
        }
    }

    // docId file updation
    if (generated > 0) {
        await writeFile(filePath, JSON.stringify(events, null, 2));
        console.log(`Updated ${generated} new docIds back to ${filePath}`);
    }
    
    // chunking
    const chunkSize = 500;
    for (let start = 0; start < events.length; start += chunkSize) {
        const chunk = events.slice(start, start + chunkSize);
        const batch = db.batch();
        
        // firestore batching
        for (const { docId, edate, ...rest } of chunk) {
            const eventsRef = db.collection(collectionName).doc(docId);
            const edateTimestamp = Timestamp.fromDate(new Date(edate));
            batch.set(eventsRef, { docId, edate: edateTimestamp, ...rest });
        }
        
        // batch execution
        try {
            await batch.commit();
            console.log(`Seeded ${chunk.length} events into ${collectionName}`);
        } catch (error) {
            console.error(`Error seeding ${chunk.length} events into ${collectionName} : ${(error as Error).message}`);
            process.exit(1);
        }
    }
};