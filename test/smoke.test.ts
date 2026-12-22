import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";

const projectTmp = resolve(import.meta.dirname, '..', 'tmp');

const db = getFirestore(initializeApp({ projectId: 'demo-scriptrunner' }));

const run = promisify(execFile);

test('helloWorld runs against the emulator', async () => {
    const { stdout } = await run('npx', ['tsx', 'src/index.ts', '--script', 'helloWorld'], {
    });
    assert.match(stdout, /Hello World/);
});

test('live run without --confirm-live is refused', async () => {
    const env = { ...process.env };

    delete env.FIRESTORE_EMULATOR_HOST;

    await assert.rejects(
        run('npx', ['tsx', 'src/index.ts', '--script', 'seedEvents', '-p', 'eventfinderapp-2d94f'], { env }),
        (err: any) => {
            assert.equal(err.code, 1);
            assert.match(err.stderr, /confirm-live/);
            return true;
        }
    );
});

test('date rollover is refused', async () => {
    const fileContent = {
        collectionName: 'Events',
        data: [
            {
                "docId": "OhbVrpoiVgRV5IfLBcbf",
                "ename": "Indie Nights: Live at the Brewhouse",
                "edate": "2026-02-30T19:00:00+05:30",
                "evenue": "Toit, Indiranagar",
                "etype": "physical",
                "edescription": "Three Bengaluru indie bands play back-to-back sets of original music. Entry includes one craft beverage; doors open at 6:30 PM."
            },
            {
                "docId": "noGMbJmTPSIAoCLrZ3aW",
                "ename": "Cubbon Park Morning Sketch Walk",
                "edate": "2026-03-02T02:00:00+05:30",
                "evenue": "Cubbon Park, Central Library Gate",
                "etype": "physical",
                "edescription": "A guided two-hour urban sketching walk through Cubbon Park. Bring a sketchbook and pens; beginners welcome."
            },
            {
                "docId": "u8jzPde0IgxLd6GncfBA",
                "ename": "Home Chef Live: South Indian Breakfast Classics",
                "edate": "2026-12-17T19:30:00+05:30",
                "evenue": "Online (Zoom)",
                "etype": "virtual",
                "edescription": "Cook along with a home chef as she makes dosa, chutney and filter coffee from scratch. The ingredient list is shared a day before."
            },
        ]
    };
    let tempDir: string | undefined;
    try {
        await mkdir(projectTmp, { recursive: true });
        tempDir = await mkdtemp(join(projectTmp, 'sr-'));
        await writeFile(join(tempDir, 'events.json'), JSON.stringify(fileContent));
        await assert.rejects(
            run('npx', ['tsx', 'src/index.ts', '--script', 'seedEvents', '--data-dir', tempDir]),
            (err: any) => {
                assert.equal(err.code, 1);
                assert.match(err.stderr, /rolled over/);
                return true;
            }
        );
    } finally {
        if (tempDir) await rm(tempDir, { recursive: true, force: true });
    }
});

test('malformed file is refused', async () => {
    const correctFileContent = {
        "collectionName": "Events",
        "data": [
            {
                "docId": "",
                "ename": "Indie Nights: Live at the Brewhouse",
                "edate": "2026-12-12T19:00:00+05:30",
                "evenue": "Toit, Indiranagar",
                "etype": "physical",
                "edescription": "Three Bengaluru indie bands play back-to-back sets of original music. Entry includes one craft beverage; doors open at 6:30 PM."
            },
            {
                "docId": "noGMbJmTPSIAoCLrZ3aW",
                "ename": "Cubbon Park Morning Sketch Walk",
                "edate": "2026-12-13T10:00:00+05:30",
                "evenue": "Cubbon Park, Central Library Gate",
                "etype": "physical",
                "edescription": "A guided two-hour urban sketching walk through Cubbon Park. Bring a sketchbook and pens; beginners welcome."
            },
        ]
    }

    const brokenFileContent = `{
        "collectionName": "Venue",
        "data": [
            {
                "docId": "OhbVrpoiVgRV5IfLBcbf",
                "ename": "Indie Nights: Live at the Brewhouse",
                "edate": "2026-12-12T19:00:00+05:30",
                "evenue": "Toit, Indiranagar",
                "etype": "physical",
                "edescription": "Three Bengaluru indie bands play back-to-back sets of original music. Entry includes one craft beverage; doors open at 6:30 PM."
    }`

    let tempDir: string | undefined;
    try {
        await mkdir(projectTmp, { recursive: true });
        tempDir = await mkdtemp(join(projectTmp, 'sr-'));
        await writeFile(join(tempDir, 'events.json'), JSON.stringify(correctFileContent));
        await writeFile(join(tempDir, 'venue.json'), brokenFileContent);
        await assert.rejects(
            run('npx', ['tsx', 'src/index.ts', '--script', 'seedEvents', '--data-dir', tempDir]),
            (err: any) => {
                assert.equal(err.code, 1);
                assert.match(err.stderr, /parse JSON/);
                return true;
            }
        );
        const events = await readFile(join(tempDir, 'events.json'), 'utf-8');
        assert.equal(events, JSON.stringify(correctFileContent));
        const actualDocLength = (await db.collection(correctFileContent.collectionName).count().get()).data().count;
        const expectedDocLength = 0; // malformed file writes no documents
        assert.equal(actualDocLength, expectedDocLength);
    } finally {
        if (tempDir) await rm(tempDir, { recursive: true, force: true });
    }
});

test('seeding twice keeps the same count', async () => {
    const fileContent = {
        "collectionName": "Events",
        "data": [
            {
                "docId": "",
                "ename": "Indie Nights: Live at the Brewhouse",
                "edate": "2026-12-12T19:00:00+05:30",
                "evenue": "Toit, Indiranagar",
                "etype": "physical",
                "edescription": "Three Bengaluru indie bands play back-to-back sets of original music. Entry includes one craft beverage; doors open at 6:30 PM."
            },
            {
                "docId": "noGMbJmTPSIAoCLrZ3aW",
                "ename": "Cubbon Park Morning Sketch Walk",
                "edate": "2026-12-13T10:00:00+05:30",
                "evenue": "Cubbon Park, Central Library Gate",
                "etype": "physical",
                "edescription": "A guided two-hour urban sketching walk through Cubbon Park. Bring a sketchbook and pens; beginners welcome."
            },
        ]
    }

    let tempDir: string | undefined;
    try {
        await mkdir(projectTmp, { recursive: true });
        tempDir = await mkdtemp(join(projectTmp, 'sr-'));
        await writeFile(join(tempDir, 'events.json'), JSON.stringify(fileContent));
        await run('npx', ['tsx', 'src/index.ts', '--script', 'seedEvents', '--data-dir', tempDir]);
        const first = (await db.collection(fileContent.collectionName).count().get()).data().count;
        assert.equal(first, fileContent.data.length);
        await run('npx', ['tsx', 'src/index.ts', '--script', 'seedEvents', '--data-dir', tempDir]);
        const second = (await db.collection(fileContent.collectionName).count().get()).data().count;
        assert.equal(first, second);
    } finally {
        if (tempDir) await rm(tempDir, { recursive: true, force: true });
    }
});