import type { Firestore } from "firebase-admin/firestore";

export interface ScriptContext {
    db: Firestore;
    projectId: string;
    dryRun: boolean;
    reset: boolean;
    emulatorHost: string | undefined;
    dataDir: string;
}
