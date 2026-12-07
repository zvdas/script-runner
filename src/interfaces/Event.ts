export interface EventInput {
    docId?: string;
    ename?: string;
    edate?: string;
    evenue?: string;
    etype?: string;
    edescription?: string;
}

export interface EventDoc {
    docId: string;
    ename: string;
    edate: Date;
    evenue: string;
    etype: 'physical' | 'virtual';
    edescription: string;
}
