import path from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';

import { Timestamp } from 'firebase-admin/firestore';

import type { ScriptContext } from '../../interfaces/ScriptContext.js';
import type { EventDoc, EventInput } from '../../interfaces/Event.js';

const filePath = path.resolve('data/current/events.json');

interface Problem {
    docId: string | undefined;
    row: number;
    message: string;
}

export const script = async ({ db, projectId }: ScriptContext) => {
    const events = JSON.parse(await readFile(filePath, 'utf-8'));
    const collectionName = "events";
    const problems: Array<Problem> = [];
    const docs: Array<EventDoc> = [];

    // helper functions
    function checkDocId(docId: string | undefined, cache: Map<string, number>, i: number, problems: Array<Problem>) {
        if (!docId) return;
        if (/[^a-zA-z0-9]/d.test(docId)) {
            problems.push({ docId, row: i + 1, message: `Special characters not allowed in id "${docId}"` });
        }
        if (cache.has(docId)) {
            problems.push({ docId, row: i + 1, message: `Duplicate docId, "${docId}" already exists at row ${cache.get(docId)}` });
        } else {
            cache.set(docId, i + 1);
        }
    }

    if (!Array.isArray(events)) {
        console.error("Events is not an array.");
        process.exit(1);
    }

    // validations
    const docIdCache = new Map<string, number>();
    for (let i = 0; i < events.length; i++) {
        const { docId, edate, ename, evenue, etype }: EventInput = events[i];
        checkDocId(docId, docIdCache, i, problems);
        if (!ename || !ename?.length) {
            problems.push({ docId, row: i + 1, message: `invalid name "${ename}"` });
        }
        if (!evenue || !evenue?.length) {
            problems.push({ docId, row: i + 1, message: `invalid venue "${evenue}"` });
        }
        if (!etype || !etype?.length || !['physical', 'virtual'].includes(etype)) {
            problems.push({ docId, row: i + 1, message: `invalid etype "${etype}"` });
        }
        if (!edate || isNaN(new Date(edate).getTime())) {
            problems.push({ docId, row: i + 1, message: `invalid edate "${edate}"` });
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