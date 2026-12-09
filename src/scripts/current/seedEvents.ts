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
    function checkDocId(docId: unknown, cache: Map<string, number>, i: number, problems: Array<Problem>) {
        if (docId === undefined || docId === "") return;
        if (typeof docId !== "string") {
            problems.push({ docId: undefined, row: i + 1, message: `invalid id ${JSON.stringify(docId)}` })
            return;
        }
        if (docId.includes("/")) {
            problems.push({ docId, row: i + 1, message: `docId ${JSON.stringify(docId)} must not contain "/"` });
        }
        if (docId === "." || docId === "..") {
            problems.push({ docId, row: i + 1, message: `docId ${JSON.stringify(docId)} must not be "." or ".."` });
        }
        if (/^__.*__$/.test(docId)) {
            problems.push({ docId, row: i + 1, message: `docId ${JSON.stringify(docId)} must not match __...__ (reserved by firestore)` });
        }
        if (Buffer.byteLength(docId, "utf-8") > 1500) {
            problems.push({ docId, row: i + 1, message: `docId is longer than 1500 bytes` });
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
        const safeId = typeof docId === "string" ? docId : undefined;
        checkDocId(docId, docIdCache, i, problems);
        if (typeof ename !== "string" || !ename.length) {
            problems.push({ docId: safeId, row: i + 1, message: `invalid name ${JSON.stringify(ename)}` });
        }
        if (typeof evenue !== "string" || !evenue.length) {
            problems.push({ docId: safeId, row: i + 1, message: `invalid venue ${JSON.stringify(evenue)}` });
        }
        if (typeof edescription !== "string" || !edescription.length) {
            problems.push({ docId: safeId, row: i + 1, message: `invalid description ${JSON.stringify(edescription)}` });
        }
        if (etype !== 'physical' && etype !== 'virtual') {
            problems.push({ docId: safeId, row: i + 1, message: `invalid etype ${JSON.stringify(etype)}` });
        }
        if (typeof edate !== "string" || isNaN(new Date(edate).getTime())) {
            problems.push({ docId: safeId, row: i + 1, message: `invalid edate ${JSON.stringify(edate)}` });
        }
        if (problems.length === before && (docId === undefined || typeof docId === "string") && typeof ename === "string" && typeof evenue === "string" && typeof edate === "string" && (etype === 'physical' || etype === 'virtual') && typeof edescription === "string") {
            const id = docId || db.collection(collectionName).doc().id;
            if (!docId) {
                event.docId = id;
                console.log(`Generated docId for "${event.ename}" : "${event.docId}"`);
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
            console.error(`FAILED: could not save new docIds to ${filePath}. Nothing was seeded and ${filePath} is unchanged. Fix the error below, then run the script again.`);
            console.error(error instanceof Error ? error.message : String(error));
            try {
                await rm(tempPath, { force: true });
                console.log(`Deleted temporary file ${tempPath}`);
            } catch (cleanupError) {
                console.error(`FAILED: could not remove the temporary file ${tempPath}. Delete it manually.`);
                console.error(cleanupError instanceof Error ? cleanupError.message : String(cleanupError));
            }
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