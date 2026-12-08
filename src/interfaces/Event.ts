export interface EventInput {
    docId?: unknown;
    ename?: unknown;
    edate?: unknown;
    evenue?: unknown;
    etype?: unknown;
    edescription?: unknown;
}

export interface EventDoc {
    docId: string;
    ename: string;
    edate: Date;
    evenue: string;
    etype: 'physical' | 'virtual';
    edescription: string;
}
