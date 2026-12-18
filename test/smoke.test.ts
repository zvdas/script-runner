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