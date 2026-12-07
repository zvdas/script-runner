import path from 'node:path';
import { readFile, writeFile, rename, rm } from 'node:fs/promises';

import type { ScriptContext } from '../../interfaces/ScriptContext.js';
import type { EventDoc, EventInput } from '../../interfaces/Event.js';

const filePath = path.resolve('data/current/events.json');

interface Problem {
    docId: string | undefined;
    row: number;
    message: string;
}

export const script = async ({ db, projectId }: ScriptContext) => {
    const events: Array<EventInput> = JSON.parse(await readFile(filePath, 'utf-8'));

    if (!Array.isArray(events)) {
        console.error(`${filePath} must contain a JSON array of event objects`);
        process.exit(1);
    }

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

    function isObject(element: unknown) {
        return (typeof element === 'object' && element !== null && !Array.isArray(element));
    }

    // validations
    let generated = 0;
    const docIdCache = new Map<string, number>();
    for (const [i, event] of events.entries()) {
        if (!isObject(event)) {
            problems.push({ docId: undefined, row: i + 1, message: `row is not an object` });
            continue;
        }
        const before = problems.length;
        const { docId, edate, ename, evenue, etype, edescription } = event;
        checkDocId(docId, docIdCache, i, problems);
        if (!ename || !ename?.length) {
            problems.push({ docId, row: i + 1, message: `invalid name "${ename}"` });
        }
        if (!evenue || !evenue?.length) {
            problems.push({ docId, row: i + 1, message: `invalid venue "${evenue}"` });
        }
        if (!edescription || !edescription?.length) {
            problems.push({ docId, row: i + 1, message: `invalid description "${edescription}"` });
        }
        if (!etype || !etype?.length || !(etype === 'physical' || etype === 'virtual')) {
            problems.push({ docId, row: i + 1, message: `invalid etype "${etype}"` });
        }
        if (!edate || isNaN(new Date(edate).getTime())) {
            problems.push({ docId, row: i + 1, message: `invalid edate "${edate}"` });
        }
        if (problems.length === before && ename && evenue && edate && (etype === 'physical' || etype === 'virtual') && edescription) {
            const id = docId || db.collection(collectionName).doc().id;
            if (!docId) {
                event.docId = id;
                console.log(`Generated docId for "${event.ename}" : "${event.docId}`);
                generated++;
            }
            docs.push({
                docId: id,
                ename,
                edate: new Date(edate),
                edescription,
                etype,
                evenue
            })
        }
    }

    // error logging
    if (problems.length > 0) {
        console.error(problems);
        process.exit(1);
    }

    // docId file updation
    if (generated > 0) {
        const tempPath = filePath + ".tmp";
        try {
            await writeFile(tempPath, JSON.stringify(events, null, 4));
            await rename(tempPath, filePath);
            console.log(`Updated ${generated} new docIds back to ${filePath}`);
        } catch (error) {
            await rm(tempPath, { force: true });
            console.error(error instanceof Error ? error.message : String(error));
            process.exit(1);
        }
    }

    // chunking
    const chunkSize = 500;
    for (let start = 0; start < docs.length; start += chunkSize) {
        const chunk = docs.slice(start, start + chunkSize);
        const batch = db.batch();

        // firestore batching
        for (const part of chunk) {
            const eventsRef = db.collection(collectionName).doc(part.docId);
            batch.set(eventsRef, part);
        }

        // batch execution
        try {
            await batch.commit();
            console.log(`Committed records ${start + 1} - ${start + chunk.length} of ${docs.length}`);
        } catch (error) {
            console.error(`FAILED records ${start + 1} - ${start + chunk.length} of ${docs.length} : ${error instanceof Error ? error.message : String(error)}`);
            process.exit(1);
        }
    }
};