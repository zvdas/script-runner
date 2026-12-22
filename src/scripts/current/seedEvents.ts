import path from 'node:path';
import { readdir, readFile, writeFile, rename, rm } from 'node:fs/promises';

import { Timestamp } from 'firebase-admin/firestore';

import type { ScriptContext } from '../../interfaces/ScriptContext.js';
import type { EventDoc } from '../../interfaces/Event.js';

interface FileProblem {
    filePath: string;
    message: string;
}

interface FileRow {
    filePath: string;
    collectionName: string;
    events: Array<unknown>;
}

interface Validated {
    filePath: string;
    collectionName: string;
    events: Array<unknown>;
    docs: Array<EventDoc>;
    generatedIds: Array<GeneratedId>;
}

interface RowProblem {
    filePath: string;
    docId: string | undefined;
    row: number;
    message: string;
}

interface GeneratedId {
    ename: string;
    docId: string;
}

export const script = async ({ db, projectId, dryRun, reset, emulatorHost, dataDir }: ScriptContext) => {
    const dataDirectory = path.resolve(dataDir);

    // file handling
    const fileProblems: Array<FileProblem> = [];
    const fileNames = (await readdir(dataDirectory))
        .filter(name => name.endsWith('.json'))
        .sort();

    if (!fileNames.length) {
        console.error(`No json files found in ${dataDirectory}`);
        process.exit(1);
    }

    const seenCollections = new Map<string, string>();

    const fileArray: Array<FileRow> = [];

    for (const fileName of fileNames) {
        const tempFilePath = path.join(dataDirectory, fileName);
        console.log(`Validating ${fileName}`);

        let file: unknown;
        try {
            file = JSON.parse(await readFile(tempFilePath, 'utf-8'));
        } catch (error) {
            fileProblems.push({ filePath: tempFilePath, message: `Could not read or parse JSON: ${error instanceof Error ? error.message : String(error)}` });
            continue;
        }

        if (!isObject(file)) {
            fileProblems.push({ filePath: tempFilePath, message: `File is not an object` });
        } else {
            let collectionName: string | undefined;
            if (file.collectionName === "" || typeof file.collectionName !== "string") {
                fileProblems.push({ filePath: tempFilePath, message: `collection name ${JSON.stringify(file.collectionName)} is invalid` });
            } else {
                const collectionNameErrorMessage = checkFirestoreNamingRules(file.collectionName);
                if (typeof collectionNameErrorMessage === "string") {
                    fileProblems.push({ filePath: tempFilePath, message: `collection name ${JSON.stringify(file.collectionName)} ${collectionNameErrorMessage}` });
                } else if (seenCollections.has(file.collectionName)) {
                    fileProblems.push({ filePath: tempFilePath, message: `Duplicate collectionName "${file.collectionName}", already used in ${seenCollections.get(file.collectionName)}` });
                } else {
                    collectionName = file.collectionName;
                }
            }

            if (!Array.isArray(file.data)) {
                fileProblems.push({ filePath: tempFilePath, message: `"data" must be an array` });
            }

            if (collectionName !== undefined && Array.isArray(file.data)) {
                fileArray.push({ filePath: tempFilePath, collectionName, events: file.data });
                seenCollections.set(collectionName, fileName);
            }
        }
    }

    if (fileProblems.length > 0) {
        fileProblems.forEach((fileProblem: FileProblem) => {
            const { filePath, message } = fileProblem;
            console.error(`${filePath}: ${message}`);
        })
        process.exit(1);
    }

    // helper functions
    function checkFirestoreNamingRules(id: string): string | undefined {
        if (id.includes("/")) {
            return `must not contain "/"`;
        }

        if (id === "." || id === "..") {
            return `must not be "." or ".."`;
        }

        if (/^__.*__$/.test(id)) {
            return `must not match __...__ (reserved by firestore)`;
        }

        if (Buffer.byteLength(id, "utf-8") > 1500) {
            return `is longer than 1500 bytes`;
        }
    }

    function checkDocId(docId: unknown, cache: Map<string, number>, i: number, rowProblems: Array<RowProblem>, filePath: string) {
        if (docId === undefined || docId === "") return;

        if (typeof docId !== "string") {
            rowProblems.push({ filePath, docId: undefined, row: i + 1, message: `invalid id ${JSON.stringify(docId)}` })
            return;
        } else {
            const docIdErrorMessage = checkFirestoreNamingRules(docId);
            if (typeof docIdErrorMessage === "string") {
                rowProblems.push({ filePath, docId, row: i + 1, message: `docId ${JSON.stringify(docId)} ${docIdErrorMessage}` });
                return;
            }
        }

        if (cache.has(docId)) {
            rowProblems.push({ filePath, docId, row: i + 1, message: `Duplicate docId, "${docId}" already exists at row ${cache.get(docId)}` });
        } else {
            cache.set(docId, i + 1);
        }
    }

    function isObject(element: unknown): element is Record<string, unknown> {
        return (typeof element === 'object' && element !== null && !Array.isArray(element));
    }

    const validated: Array<Validated> = [];
    const rowProblems: Array<RowProblem> = [];

    for (const { filePath, collectionName, events } of fileArray) {
        const docs: Array<EventDoc> = [];

        // validations
        const generatedIds: Array<GeneratedId> = [];
        const docIdCache = new Map<string, number>();
        for (const [i, event] of events.entries()) {
            if (!isObject(event)) {
                rowProblems.push({ filePath, docId: undefined, row: i + 1, message: `row is not an object` });
                continue;
            }
            const before = rowProblems.length;
            const { docId, edate, ename, evenue, etype, edescription } = event;
            const safeId = typeof docId === "string" ? docId : undefined;

            checkDocId(docId, docIdCache, i, rowProblems, filePath);

            if (typeof ename !== "string" || !ename.length) {
                rowProblems.push({ filePath, docId: safeId, row: i + 1, message: `invalid name ${JSON.stringify(ename)}` });
            }

            if (typeof evenue !== "string" || !evenue.length) {
                rowProblems.push({ filePath, docId: safeId, row: i + 1, message: `invalid venue ${JSON.stringify(evenue)}` });
            }

            if (typeof edescription !== "string" || !edescription.length) {
                rowProblems.push({ filePath, docId: safeId, row: i + 1, message: `invalid description ${JSON.stringify(edescription)}` });
            }

            if (etype !== 'physical' && etype !== 'virtual') {
                rowProblems.push({ filePath, docId: safeId, row: i + 1, message: `invalid etype ${JSON.stringify(etype)}` });
            }

            if (typeof edate !== "string" || isNaN(new Date(edate).getTime())) {
                rowProblems.push({ filePath, docId: safeId, row: i + 1, message: `invalid edate ${JSON.stringify(edate)}` });
            } else {
                try {
                    Timestamp.fromDate(new Date(edate));
                    const originalDateSplit = edate.split('T')[0];
                    const originalDate = originalDateSplit + 'T00:00:00.000Z';
                    const convertedDate = new Date(originalDate).toISOString();
                    const convertedDateSplit = convertedDate.split('T')[0];
                    if (originalDateSplit !== convertedDateSplit) {
                        rowProblems.push({ filePath, docId: safeId, row: i + 1, message: `edate ${JSON.stringify(edate)} has rolled over to ${JSON.stringify(convertedDate)}` });
                    };
                } catch {
                    rowProblems.push({ filePath, docId: safeId, row: i + 1, message: `edate ${JSON.stringify(edate)} is outside Firestore's range (years 1-9999)` });
                }
            }

            if (rowProblems.length === before && (docId === undefined || typeof docId === "string") && typeof ename === "string" && typeof evenue === "string" && typeof edate === "string" && (etype === 'physical' || etype === 'virtual') && typeof edescription === "string") {
                const id = docId || db.collection(collectionName).doc().id;
                if (!docId) {
                    event.docId = id;
                    generatedIds.push({ ename, docId: id });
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
        validated.push({ filePath, collectionName, events, docs, generatedIds });
    }

    // error logging
    if (rowProblems.length > 0) {
        rowProblems.forEach(({ filePath, docId, row, message }) => {
            console.error(`${filePath}: ${docId}: ${row}: ${message}`);
        })
        process.exit(1);
    }

    // dry run
    if (dryRun) {
        console.log("DRY RUN - Nothing written");
        for (const { collectionName, docs, generatedIds, filePath } of validated) {
            console.log(`${collectionName}: ${docs.length} valid, ${generatedIds.length} new IDs would be written to ${filePath}`);
        }
        return;
    }

    for (const { filePath, collectionName, events, generatedIds } of validated) {
        // docId file updation
        if (generatedIds.length > 0) {
            const tempPath = filePath + ".tmp";
            try {
                await writeFile(tempPath, JSON.stringify({ collectionName, data: events }, null, 4));
                await rename(tempPath, filePath);
                console.log(`Updated ${generatedIds.length} new docIds back to ${filePath}`);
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
            generatedIds.forEach(({ ename, docId }) => {
                console.log(`Generated docId for "${ename}" : "${docId}"`);
            })
        }
    }

    // clear emulator
    if (reset) {
        if (!emulatorHost) {
            console.error("Emulator cannot be cleared on a live run");
            process.exit(1);
        }

        try {
            const response = await fetch(`http://${emulatorHost}/emulator/v1/projects/${projectId}/databases/(default)/documents`, { method: 'DELETE' });
            if (response.ok) {
                console.log('Emulator successfully cleared')
            } else {
                console.error(`FAIL: Emulator clear response failed with status ${response.status}`);
                process.exit(1);
            }
        } catch (error) {
            console.error(`FAIL: Emulator clear response failed: ${error instanceof Error ? error.message : String(error)}`);
            process.exit(1);
        }
    }

    for (const { collectionName, docs } of validated) {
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
                console.log(`Committed records ${start + 1} - ${start + chunk.length} of ${docs.length} to ${collectionName}`);
            } catch (error) {
                console.error(`FAILED records ${start + 1} - ${start + chunk.length} of ${docs.length} to ${collectionName} : ${error instanceof Error ? error.message : String(error)}`);
                process.exit(1);
            }
        }
    }
};