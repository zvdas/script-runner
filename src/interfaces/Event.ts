export interface Event {
    docId: string;
    ename: string;
    edate: Date | string;
    evenue: string;
    etype: 'physical' | 'virtual';
    edescription: string;
}
