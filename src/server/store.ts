import {readPanelConfig,validatePanelConfig,type PanelConfig} from '../config/panel.js';
import {advancePersistence,type PersistenceState,type QueuePersistence} from '../shared/management.js';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { connectionConfig, type Profile } from '../collector/config.js';
import { dirname } from 'node:path';
import { processIdentity } from './process-identity.js';
import { partialDetail, analyst, splitQueue, resolveQueueLinks, type IdentityReview, type CollectionIssue, type CollectedDetail, type Detail, type Listing, type QueueEvent, type QueueItem, type Run, type Snapshot } from '../shared/domain.js';
export class Store {
  db: DatabaseSync;
  constructor(path = connectionConfig().databasePath, private settings:PanelConfig=readPanelConfig()) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS runtime_settings(id INTEGER PRIMARY KEY CHECK(id=1), config TEXT NOT NULL, credentials TEXT);
      CREATE TABLE IF NOT EXISTS runs(id INTEGER PRIMARY KEY, startedAt TEXT NOT NULL, completedAt TEXT, status TEXT NOT NULL, total INTEGER, pages INTEGER DEFAULT 0, error TEXT, mode TEXT NOT NULL);
      CREATE UNIQUE INDEX IF NOT EXISTS one_running ON runs(status) WHERE status='running';
      CREATE TABLE IF NOT EXISTS items(runId INTEGER NOT NULL REFERENCES runs(id), protocol TEXT NOT NULL, listing TEXT NOT NULL, detail TEXT, detailStatus TEXT NOT NULL DEFAULT 'pending', detailError TEXT, detailReadAt TEXT, reused INTEGER DEFAULT 0, PRIMARY KEY(runId,protocol));
      CREATE INDEX IF NOT EXISTS items_protocol_run ON items(protocol,runId DESC);
      CREATE TABLE IF NOT EXISTS detail_work(protocol TEXT PRIMARY KEY, runId INTEGER NOT NULL REFERENCES runs(id), detail TEXT NOT NULL, readAt TEXT, historyReadAt TEXT, savedAt TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS collection_issues(id INTEGER PRIMARY KEY, runId INTEGER NOT NULL REFERENCES runs(id), protocol TEXT, stage TEXT NOT NULL, kind TEXT NOT NULL, message TEXT NOT NULL, attempt INTEGER NOT NULL, at TEXT NOT NULL, resolved INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS requirements(runId INTEGER NOT NULL, protocol TEXT NOT NULL, ordinal INTEGER NOT NULL, fields TEXT NOT NULL, PRIMARY KEY(runId,protocol,ordinal), FOREIGN KEY(runId,protocol) REFERENCES items(runId,protocol));
      CREATE TABLE IF NOT EXISTS environment(id INTEGER PRIMARY KEY CHECK(id=1), profile TEXT NOT NULL, origin TEXT);
      CREATE TABLE IF NOT EXISTS collector_lock(id INTEGER PRIMARY KEY CHECK(id=1));
      CREATE TABLE IF NOT EXISTS events(runId INTEGER NOT NULL REFERENCES runs(id), protocol TEXT NOT NULL, kind TEXT NOT NULL, beforeValue TEXT, afterValue TEXT);
    `);
    const saved=this.db.prepare('SELECT config FROM runtime_settings WHERE id=1').get();
    if(saved)this.settings=validatePanelConfig(JSON.parse(String(saved.config)),true);
    if (!this.db.prepare('PRAGMA table_info(collection_issues)').all().some(c=>c.name==='operation')) this.db.exec('ALTER TABLE collection_issues ADD COLUMN operation TEXT');
    if (!this.db.prepare('PRAGMA table_info(collection_issues)').all().some(c=>c.name==='httpStatus')) this.db.exec('ALTER TABLE collection_issues ADD COLUMN httpStatus INTEGER');
    if (!this.db.prepare('PRAGMA table_info(collector_lock)').all().some(c => c.name === 'ownerPid')) this.db.exec('ALTER TABLE collector_lock ADD COLUMN ownerPid INTEGER');
    if (!this.db.prepare('PRAGMA table_info(collector_lock)').all().some(c => c.name === 'ownerToken')) this.db.exec('ALTER TABLE collector_lock ADD COLUMN ownerToken TEXT');
    if (!this.db.prepare('PRAGMA table_info(runs)').all().some(c => c.name === 'detailWarning')) this.db.exec('ALTER TABLE runs ADD COLUMN detailWarning TEXT');
    if (!this.db.prepare('PRAGMA table_info(items)').all().some(c => c.name === 'notObservedCount')) this.db.exec('ALTER TABLE items ADD COLUMN notObservedCount INTEGER NOT NULL DEFAULT 0');
    if (!this.db.prepare('PRAGMA table_info(items)').all().some(c => c.name === 'lastObservedAt')) this.db.exec('ALTER TABLE items ADD COLUMN lastObservedAt TEXT');
    if (!this.db.prepare('PRAGMA table_info(items)').all().some(c => c.name === 'identityReview')) this.db.exec('ALTER TABLE items ADD COLUMN identityReview TEXT');
    if (!this.db.prepare('PRAGMA table_info(items)').all().some(c => c.name === 'historyReadAt')) this.db.exec('ALTER TABLE items ADD COLUMN historyReadAt TEXT');
  }
  get panelSettings(){return this.settings;}
  setPanelSettings(settings:PanelConfig){this.settings=settings;}
  bindEnvironment(profile: Profile, origin?: string) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const previous = this.db.prepare('SELECT profile,origin FROM environment WHERE id=1').get();
      const foreignRun = this.db.prepare('SELECT 1 FROM runs WHERE mode<>? LIMIT 1').get(profile);
      if (foreignRun || previous && (previous.profile !== profile || (origin && previous.origin && previous.origin !== origin))) throw new Error('Banco pertence a outra fonte; use um banco separado');
      if (!previous) this.db.prepare('INSERT INTO environment VALUES (1,?,?)').run(profile,origin || null);
      else if (origin && !previous.origin) this.db.prepare('UPDATE environment SET origin=? WHERE id=1').run(origin);
      this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  start(mode: Profile, now: string) {
    this.bindEnvironment(mode);
    const latest = this.snapshot().run;
    if (latest && latest.mode !== mode) throw new Error('Use bancos separados para demonstração e coleta real');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('INSERT INTO collector_lock(id,ownerPid,ownerToken) VALUES (1,?,?)').run(process.pid,processIdentity(process.pid));
      const id = Number(this.db.prepare('INSERT INTO runs(startedAt,status,mode) VALUES (?,\'running\',?)').run(now, mode).lastInsertRowid);
      this.db.exec('COMMIT'); return id;
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  acquire() { this.db.prepare('INSERT INTO collector_lock(id,ownerPid,ownerToken) VALUES (1,?,?)').run(process.pid,processIdentity(process.pid)); }
  recoverInterrupted() {
    const lock = this.db.prepare('SELECT ownerPid,ownerToken FROM collector_lock WHERE id=1').get();
    if (!lock?.ownerPid) return false;
    try {
      process.kill(Number(lock.ownerPid), 0);
      const identity=processIdentity(Number(lock.ownerPid));
      if(!lock.ownerToken||!identity||lock.ownerToken===identity)return false;
    }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ESRCH') return false; }
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const removed = this.db.prepare('DELETE FROM collector_lock WHERE id=1 AND ownerPid=? AND ownerToken IS ?').run(lock.ownerPid,lock.ownerToken);
      if (removed.changes) this.db.prepare("UPDATE runs SET status='incomplete',completedAt=?,error=? WHERE status='running'").run(new Date().toISOString(),'Atualização interrompida porque o coletor foi encerrado. A última lista válida foi preservada.');
      this.db.exec('COMMIT');
      return Boolean(removed.changes);
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  finish() { this.db.exec('DELETE FROM collector_lock'); }
  recordIssue(issue: CollectionIssue) {
    this.db.prepare('INSERT INTO collection_issues(runId,protocol,stage,kind,message,attempt,at,resolved,operation,httpStatus) VALUES (?,?,?,?,?,?,?,?,?,?)').run(issue.runId,issue.protocol,issue.stage,issue.kind,issue.message,issue.attempt,issue.at,issue.resolved?1:0,issue.operation??null,issue.httpStatus??null);
  }
  resolveIssues(runId: number, protocol: string, stage?: string) { this.db.prepare(`UPDATE collection_issues SET resolved=1 WHERE runId=? AND protocol=?${stage?' AND stage=?':''}`).run(...(stage?[runId,protocol,stage]:[runId,protocol])); }
  warnDetails(id: number, warning: string | null) { this.db.prepare('UPDATE runs SET detailWarning=? WHERE id=?').run(warning,id); }
  progress(id: number, pages: number, total: number) { this.db.prepare('UPDATE runs SET pages=?,total=? WHERE id=?').run(pages,total,id); }
  incomplete(id: number, pages: number, error: string, now: string) { this.db.prepare("UPDATE runs SET status='incomplete',pages=?,error=?,completedAt=? WHERE id=?").run(pages,error,now,id); }
  publish(id: number, rows: Listing[], pages: number, now: string, details = new Map<string, CollectedDetail>(), detailWarning: string | null = null) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const previous = this.snapshot();
      const old = new Map(previous.items.map(i => [i.protocol, i]));
      const current = new Set(rows.map(r => r.protocol));
      const insert = this.db.prepare('INSERT INTO items(runId,protocol,listing,detail,detailStatus,detailError,detailReadAt,historyReadAt,reused,identityReview,notObservedCount,lastObservedAt) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
      const event = (e: QueueEvent) => this.db.prepare('INSERT INTO events VALUES (?,?,?,?,?)').run(id,e.protocol,e.kind,e.before,e.after);
      for (const row of rows) {
        const prior = old.get(row.protocol);
        const result = details.get(row.protocol);
        const fresh = result && 'detail' in result ? result : null;
        const identityReview = result && 'error' in result ? result.identityReview : undefined;
        const cached = !fresh ? this.latestDetail(row.protocol) : null;
        const detail = identityReview ? null : fresh?.detail ?? cached?.detail ?? prior?.detail;
        const status = identityReview ? 'review' : fresh ? partialDetail(fresh.detail)?'partial':'read' : result ? 'failed' : 'pending';
        const error = result && 'error' in result ? result.error : fresh&&partialDetail(fresh.detail)?'Leitura parcial: consulte as seções pendentes e suas datas.':null;
        const readAt = identityReview ? null : fresh?fresh.readAt:cached?cached.readAt:prior?.detailReadAt??null;
        const historyReadAt = identityReview ? null : fresh?fresh.historyReadAt??null:cached?cached.historyReadAt:prior?.historyReadAt??prior?.detailReadAt??null;
        const storedDetail = detail ? JSON.stringify({ ...detail, requirements: { ...detail.requirements, fields: [] } }) : null;
        insert.run(id,row.protocol,JSON.stringify(row),storedDetail,status,error,readAt,historyReadAt,detail && !fresh ? 1 : 0,identityReview ? JSON.stringify(identityReview) : null,0,now);
        if (detail) this.writeRequirements(id, row.protocol, detail);
        if (!prior) {
          const ever = this.db.prepare("SELECT 1 FROM items JOIN runs ON runs.id=items.runId WHERE protocol=? AND status='complete' LIMIT 1").get(row.protocol);
          // The current run remains running until the transaction is committed.
          event({ protocol: row.protocol, kind: ever ? 'return' : 'entry', before: null, after: analyst(row) });
        } else if (analyst(prior) !== analyst(row)) event({ protocol: row.protocol, kind: 'analyst', before: analyst(prior), after: analyst(row) });
      }
      for (const prior of previous.items) if (!current.has(prior.protocol)) {
        event({protocol:prior.protocol,kind:'exit',before:analyst(prior),after:null});
      }
      const evaluated=resolveQueueLinks(this.db.prepare('SELECT protocol,detail,detailStatus,identityReview FROM items WHERE runId=?').all(id).map(row=>({protocol:String(row.protocol),detail:row.detail?JSON.parse(String(row.detail)):null,detailStatus:row.detailStatus,identityReview:row.identityReview?JSON.parse(String(row.identityReview)):null}) as QueueItem));
      for(const item of evaluated)if(item.detailStatus==='linked')this.resolveIssues(id,item.protocol);
      const reviewCount=evaluated.filter(item=>item.detailStatus==='review').length;
      const warning=[detailWarning,...(reviewCount?[`${reviewCount} processo(s) aguardam avaliação de vínculos.`]:[])].filter(Boolean).join(' ')||null;
      this.db.prepare("UPDATE runs SET status='complete',total=?,pages=?,completedAt=?,detailWarning=? WHERE id=?").run(rows.length,pages,now,warning,id);
      this.db.prepare('DELETE FROM detail_work WHERE runId=?').run(id);
      this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  private currentId(): number { const r = this.db.prepare("SELECT id FROM runs WHERE status='complete' ORDER BY id DESC LIMIT 1").get(); if (!r) throw new Error('Sem lista válida'); return Number(r.id); }
  stageDetail(runId:number,protocol:string,result:Extract<CollectedDetail,{detail:Detail}>,now:string){
    if(result.detail.protocol!==protocol||result.detail.process['Protocolo REDESIM']!==protocol)throw new Error('Identidade inválida para retomada');
    this.db.prepare('INSERT INTO detail_work(protocol,runId,detail,readAt,historyReadAt,savedAt) VALUES (?,?,?,?,?,?) ON CONFLICT(protocol) DO UPDATE SET runId=excluded.runId,detail=excluded.detail,readAt=excluded.readAt,historyReadAt=excluded.historyReadAt,savedAt=excluded.savedAt').run(protocol,runId,JSON.stringify(result.detail),result.readAt,result.historyReadAt??null,now);
  }
  latestDetail(protocol:string):{detail:Detail;readAt:string|null;historyReadAt:string|null}|null{
    const work=this.db.prepare('SELECT * FROM detail_work WHERE protocol=?').get(protocol);
    const row=this.db.prepare("SELECT i.*,r.completedAt FROM items i JOIN runs r ON r.id=i.runId WHERE r.status='complete' AND i.protocol=? AND i.detail IS NOT NULL ORDER BY i.runId DESC LIMIT 1").get(protocol);
    if(work&&(!row||String(work.savedAt)>=String(row.completedAt)))return {detail:JSON.parse(String(work.detail)),readAt:work.readAt?String(work.readAt):null,historyReadAt:work.historyReadAt?String(work.historyReadAt):null};
    if(!row)return null;
    const detail:Detail=JSON.parse(String(row.detail));
    detail.requirements.fields=this.db.prepare('SELECT fields FROM requirements WHERE runId=? AND protocol=? ORDER BY ordinal').all(row.runId,protocol).map(record=>JSON.parse(String(record.fields)));
    return {detail,readAt:row.detailReadAt?String(row.detailReadAt):null,historyReadAt:row.historyReadAt?String(row.historyReadAt):detail.sectionStates?.history?null:row.detailReadAt?String(row.detailReadAt):null};
  }
  private writeRequirements(id: number, protocol: string, detail: Detail) {
    this.db.prepare('DELETE FROM requirements WHERE runId=? AND protocol=?').run(id,protocol);
    detail.requirements.fields.forEach((fields, i) => this.db.prepare('INSERT INTO requirements VALUES (?,?,?,?)').run(id,protocol,i,JSON.stringify(fields)));
  }
  saveDetail(protocol: string, detail: Detail, now: string, fullReadAt: string | null = now) {
    const id = this.currentId();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.writeRequirements(id,protocol,detail);
      this.db.prepare("UPDATE items SET detail=?,detailStatus=?,detailError=?,identityReview=NULL,detailReadAt=?,historyReadAt=?,reused=0 WHERE runId=? AND protocol=?").run(JSON.stringify({ ...detail, requirements: { ...detail.requirements, fields: [] } }),partialDetail(detail)?'partial':'read',partialDetail(detail)?'Leitura parcial: consulte as seções pendentes.':null,fullReadAt,detail.sectionStates?.history?detail.sectionStates.history.readAt??null:now,id,protocol);
      this.db.prepare('DELETE FROM detail_work WHERE protocol=?').run(protocol);
      this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  failDetail(protocol: string, message: string, review?: IdentityReview) {
    const id = this.currentId();
    if (review) {
      this.db.exec('BEGIN IMMEDIATE');
      try {
        this.db.prepare('DELETE FROM requirements WHERE runId=? AND protocol=?').run(id,protocol);
        this.db.prepare("UPDATE items SET detailStatus='review',detailError=?,identityReview=?,detail=NULL,detailReadAt=NULL,historyReadAt=NULL,reused=0 WHERE runId=? AND protocol=?").run(message,JSON.stringify(review),id,protocol);
        this.db.exec('COMMIT');
      } catch (error) { this.db.exec('ROLLBACK'); throw error; }
    } else this.db.prepare("UPDATE items SET detailStatus='failed',detailError=? WHERE runId=? AND protocol=?").run(message,id,protocol);
  }
  snapshot(): Snapshot {
    const run = this.db.prepare("SELECT * FROM runs WHERE status='complete' ORDER BY id DESC LIMIT 1").get() as unknown as Run | undefined;
    const latestAttempt = this.db.prepare('SELECT * FROM runs ORDER BY id DESC LIMIT 1').get() as unknown as Run | undefined;
    const items: QueueItem[] = resolveQueueLinks(run ? this.db.prepare('SELECT * FROM items WHERE runId=? AND notObservedCount=0').all(run.id).map(row => {
      const detail: Detail | null = row.detail ? JSON.parse(String(row.detail)) : null;
      if (detail) detail.requirements.fields = this.db.prepare('SELECT fields FROM requirements WHERE runId=? AND protocol=? ORDER BY ordinal').all(run.id,String(row.protocol)).map(r => JSON.parse(String(r.fields)));
      return { ...JSON.parse(String(row.listing)), detail, notObservedCount:Number(row.notObservedCount || 0),lastObservedAt:row.lastObservedAt ?? run.completedAt, identityReview: row.identityReview ? JSON.parse(String(row.identityReview)) : null, detailStatus: row.detailStatus, detailError: row.detailError, detailReadAt: row.detailReadAt, historyReadAt: detail?.sectionStates?.history ? row.historyReadAt : row.historyReadAt ?? row.detailReadAt, reused: Boolean(row.reused) } as QueueItem;
    }) : []);
    const {timezone,calendar} = this.settings;
    let previousItems: QueueItem[] = [];
    let observations:PersistenceState=new Map();
    const persistence:QueuePersistence={points:[],current:[]};
    const history = (this.db.prepare("SELECT * FROM runs WHERE status='complete' ORDER BY id").all() as unknown as Run[]).map(r => {
      const at = Date.parse(r.completedAt!);
      const historicalItems = resolveQueueLinks(this.db.prepare('SELECT listing,detail,detailStatus,identityReview,detailReadAt,historyReadAt,reused FROM items WHERE runId=? AND notObservedCount=0').all(r.id).map(row => ({ ...JSON.parse(String(row.listing)), detail: row.detail ? JSON.parse(String(row.detail)) : null, detailStatus: row.detailStatus, detailReadAt:row.detailReadAt, historyReadAt:row.historyReadAt, reused:Boolean(row.reused), identityReview: row.identityReview ? JSON.parse(String(row.identityReview)) : null }) as QueueItem));
      const mainItems=splitQueue(historicalItems,at,timezone,calendar).mainItems;
      const tracked=advancePersistence(observations,r,mainItems,timezone,calendar);
      observations=tracked.state;persistence.points.push(tracked.point);persistence.current=tracked.records;
      const mainProtocols = new Set(mainItems.map(item => item.protocol));
      // Exits are classified using the previous list, at the time the exit was observed.
      const previousMain = new Set(splitQueue(previousItems, at, timezone,calendar).mainItems.map(item => item.protocol));
      const events = this.db.prepare('SELECT protocol,kind,beforeValue AS before,afterValue AS after FROM events WHERE runId=?').all(r.id) as unknown as QueueEvent[];
      previousItems = historicalItems;
      return { ...r, events, mainTotal: mainProtocols.size, mainEvents: events.filter(event => (event.kind === 'exit' ? previousMain : mainProtocols).has(event.protocol)) };
    });
    const raw = process.env.WAIT_LIMIT_HOURS;
    const limit = raw?.trim() ? Number(raw) : null;
    const diagnostics = latestAttempt ? this.db.prepare('SELECT * FROM collection_issues WHERE runId=? ORDER BY id').all(latestAttempt.id).map(row => ({...row,resolved:Boolean(row.resolved)})) as unknown as CollectionIssue[] : [];
    return { persistence, diagnostics, collecting: Boolean(this.db.prepare('SELECT 1 FROM collector_lock').get()), run: run || null, latestAttempt: latestAttempt || null, items, history, timezone, calendar, waitLimitHours: limit !== null && Number.isFinite(limit) && limit >= 0 ? limit : null, serverNow: new Date().toISOString() };
  }
  close() { this.db.close(); }
}
