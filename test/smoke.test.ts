import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import test from "node:test";
import { promisify } from "node:util";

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