import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { connectionConfig, type Profile } from '../collector/config.js';
import { dirname } from 'node:path';
import { analyst, isWeekendProcess, type CollectedDetail, type Detail, type Listing, type QueueEvent, type QueueItem, type Run, type Snapshot } from '../shared/domain.js';
export class Store {
  db: DatabaseSync;
  constructor(path = connectionConfig().databasePath) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS runs(id INTEGER PRIMARY KEY, startedAt TEXT NOT NULL, completedAt TEXT, status TEXT NOT NULL, total INTEGER, pages INTEGER DEFAULT 0, error TEXT, mode TEXT NOT NULL);
      CREATE UNIQUE INDEX IF NOT EXISTS one_running ON runs(status) WHERE status='running';
      CREATE TABLE IF NOT EXISTS items(runId INTEGER NOT NULL REFERENCES runs(id), protocol TEXT NOT NULL, listing TEXT NOT NULL, detail TEXT, detailStatus TEXT NOT NULL DEFAULT 'pending', detailError TEXT, detailReadAt TEXT, reused INTEGER DEFAULT 0, PRIMARY KEY(runId,protocol));
      CREATE INDEX IF NOT EXISTS items_protocol_run ON items(protocol,runId DESC);
      CREATE TABLE IF NOT EXISTS requirements(runId INTEGER NOT NULL, protocol TEXT NOT NULL, ordinal INTEGER NOT NULL, fields TEXT NOT NULL, PRIMARY KEY(runId,protocol,ordinal), FOREIGN KEY(runId,protocol) REFERENCES items(runId,protocol));
      CREATE TABLE IF NOT EXISTS environment(id INTEGER PRIMARY KEY CHECK(id=1), profile TEXT NOT NULL, origin TEXT);
      CREATE TABLE IF NOT EXISTS collector_lock(id INTEGER PRIMARY KEY CHECK(id=1));
      CREATE TABLE IF NOT EXISTS events(runId INTEGER NOT NULL REFERENCES runs(id), protocol TEXT NOT NULL, kind TEXT NOT NULL, beforeValue TEXT, afterValue TEXT);
    `);
    if (!this.db.prepare('PRAGMA table_info(collector_lock)').all().some(c => c.name === 'ownerPid')) this.db.exec('ALTER TABLE collector_lock ADD COLUMN ownerPid INTEGER');
    if (!this.db.prepare('PRAGMA table_info(runs)').all().some(c => c.name === 'detailWarning')) this.db.exec('ALTER TABLE runs ADD COLUMN detailWarning TEXT');
    if (!this.db.prepare('PRAGMA table_info(items)').all().some(c => c.name === 'historyReadAt')) this.db.exec('ALTER TABLE items ADD COLUMN historyReadAt TEXT');
  }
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
      this.db.prepare('INSERT INTO collector_lock(id,ownerPid) VALUES (1,?)').run(process.pid);
      const id = Number(this.db.prepare('INSERT INTO runs(startedAt,status,mode) VALUES (?,\'running\',?)').run(now, mode).lastInsertRowid);
      this.db.exec('COMMIT'); return id;
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  acquire() { this.db.prepare('INSERT INTO collector_lock(id,ownerPid) VALUES (1,?)').run(process.pid); }
  recoverInterrupted() {
    const lock = this.db.prepare('SELECT ownerPid FROM collector_lock WHERE id=1').get();
    if (!lock?.ownerPid) return false;
    try { process.kill(Number(lock.ownerPid), 0); return false; }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ESRCH') return false; }
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const removed = this.db.prepare('DELETE FROM collector_lock WHERE id=1 AND ownerPid=?').run(lock.ownerPid);
      if (removed.changes) this.db.prepare("UPDATE runs SET status='incomplete',completedAt=?,error=? WHERE status='running'").run(new Date().toISOString(),'Atualização interrompida porque o coletor foi encerrado. A última lista válida foi preservada.');
      this.db.exec('COMMIT');
      return Boolean(removed.changes);
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  finish() { this.db.exec('DELETE FROM collector_lock'); }
  warnDetails(id: number, warning: string | null) { this.db.prepare('UPDATE runs SET detailWarning=? WHERE id=?').run(warning,id); }
  progress(id: number, pages: number, total: number) { this.db.prepare('UPDATE runs SET pages=?,total=? WHERE id=?').run(pages,total,id); }
  incomplete(id: number, pages: number, error: string, now: string) { this.db.prepare("UPDATE runs SET status='incomplete',pages=?,error=?,completedAt=? WHERE id=?").run(pages,error,now,id); }
  publish(id: number, rows: Listing[], pages: number, now: string, details = new Map<string, CollectedDetail>(), detailWarning: string | null = null) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const previous = this.snapshot();
      const old = new Map(previous.items.map(i => [i.protocol, i]));
      const current = new Set(rows.map(r => r.protocol));
      const insert = this.db.prepare('INSERT INTO items(runId,protocol,listing,detail,detailStatus,detailError,detailReadAt,historyReadAt,reused) VALUES (?,?,?,?,?,?,?,?,?)');
      const event = (e: QueueEvent) => this.db.prepare('INSERT INTO events VALUES (?,?,?,?,?)').run(id,e.protocol,e.kind,e.before,e.after);
      for (const row of rows) {
        const prior = old.get(row.protocol);
        const result = details.get(row.protocol);
        const fresh = result && 'detail' in result ? result : null;
        const cached = !fresh && !prior?.detail ? this.latestDetail(row.protocol) : null;
        const detail = fresh?.detail ?? prior?.detail ?? cached?.detail;
        const status = fresh ? 'read' : result ? 'failed' : 'pending';
        const error = result && 'error' in result ? result.error : null;
        const readAt = fresh?.readAt ?? prior?.detailReadAt ?? cached?.readAt ?? null;
        const historyReadAt = fresh?.historyReadAt ?? fresh?.readAt ?? prior?.historyReadAt ?? prior?.detailReadAt ?? cached?.historyReadAt ?? null;
        const storedDetail = detail ? JSON.stringify({ ...detail, requirements: { ...detail.requirements, fields: [] } }) : null;
        insert.run(id,row.protocol,JSON.stringify(row),storedDetail,status,error,readAt,historyReadAt,detail && !fresh ? 1 : 0);
        if (detail) this.writeRequirements(id, row.protocol, detail);
        if (!prior) {
          const ever = this.db.prepare("SELECT 1 FROM items JOIN runs ON runs.id=items.runId WHERE protocol=? AND status='complete' LIMIT 1").get(row.protocol);
          // The current run remains running until the transaction is committed.
          event({ protocol: row.protocol, kind: ever ? 'return' : 'entry', before: null, after: analyst(row) });
        } else if (analyst(prior) !== analyst(row)) event({ protocol: row.protocol, kind: 'analyst', before: analyst(prior), after: analyst(row) });
      }
      for (const row of previous.items) if (!current.has(row.protocol)) event({ protocol: row.protocol, kind: 'exit', before: analyst(row), after: null });
      this.db.prepare("UPDATE runs SET status='complete',total=?,pages=?,completedAt=?,detailWarning=? WHERE id=?").run(rows.length,pages,now,detailWarning,id);
      this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  private currentId(): number { const r = this.db.prepare("SELECT id FROM runs WHERE status='complete' ORDER BY id DESC LIMIT 1").get(); if (!r) throw new Error('Sem lista válida'); return Number(r.id); }
  latestDetail(protocol: string): { detail: Detail; readAt: string; historyReadAt: string } | null {
    // Keep cached data for returning processes, including a previous detail retained after a history failure.
    const row = this.db.prepare("SELECT i.* FROM items i JOIN runs r ON r.id=i.runId WHERE r.status='complete' AND i.protocol=? AND i.detail IS NOT NULL AND i.detailReadAt IS NOT NULL ORDER BY i.runId DESC LIMIT 1").get(protocol);
    if (!row) return null;
    const detail: Detail = JSON.parse(String(row.detail));
    detail.requirements.fields = this.db.prepare('SELECT fields FROM requirements WHERE runId=? AND protocol=? ORDER BY ordinal').all(row.runId,protocol).map(r => JSON.parse(String(r.fields)));
    return { detail, readAt: String(row.detailReadAt), historyReadAt: String(row.historyReadAt ?? row.detailReadAt) };
  }
  private writeRequirements(id: number, protocol: string, detail: Detail) {
    this.db.prepare('DELETE FROM requirements WHERE runId=? AND protocol=?').run(id,protocol);
    detail.requirements.fields.forEach((fields, i) => this.db.prepare('INSERT INTO requirements VALUES (?,?,?,?)').run(id,protocol,i,JSON.stringify(fields)));
  }
  saveDetail(protocol: string, detail: Detail, now: string, fullReadAt = now) {
    const id = this.currentId();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.writeRequirements(id,protocol,detail);
      this.db.prepare("UPDATE items SET detail=?,detailStatus='read',detailError=NULL,detailReadAt=?,historyReadAt=?,reused=0 WHERE runId=? AND protocol=?").run(JSON.stringify({ ...detail, requirements: { ...detail.requirements, fields: [] } }),fullReadAt,now,id,protocol);
      this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  failDetail(protocol: string, message: string) { this.db.prepare("UPDATE items SET detailStatus='failed',detailError=? WHERE runId=? AND protocol=?").run(message,this.currentId(),protocol); }
  snapshot(): Snapshot {
    const run = this.db.prepare("SELECT * FROM runs WHERE status='complete' ORDER BY id DESC LIMIT 1").get() as unknown as Run | undefined;
    const latestAttempt = this.db.prepare('SELECT * FROM runs ORDER BY id DESC LIMIT 1').get() as unknown as Run | undefined;
    const items: QueueItem[] = run ? this.db.prepare('SELECT * FROM items WHERE runId=?').all(run.id).map(row => {
      const detail: Detail | null = row.detail ? JSON.parse(String(row.detail)) : null;
      if (detail) detail.requirements.fields = this.db.prepare('SELECT fields FROM requirements WHERE runId=? AND protocol=? ORDER BY ordinal').all(run.id,String(row.protocol)).map(r => JSON.parse(String(r.fields)));
      return { ...JSON.parse(String(row.listing)), detail, detailStatus: row.detailStatus, detailError: row.detailError, detailReadAt: row.detailReadAt, historyReadAt: row.historyReadAt ?? row.detailReadAt, reused: Boolean(row.reused) } as QueueItem;
    }) : [];
    const timezone = process.env.TIMEZONE || 'America/Fortaleza';
    let previousItems: QueueItem[] = [];
    const history = (this.db.prepare("SELECT * FROM runs WHERE status='complete' ORDER BY id").all() as unknown as Run[]).map(r => {
      const at = Date.parse(r.completedAt!);
      const historicalItems = this.db.prepare('SELECT listing,detail FROM items WHERE runId=?').all(r.id).map(row => ({ ...JSON.parse(String(row.listing)), detail: row.detail ? JSON.parse(String(row.detail)) : null }) as QueueItem);
      const mainProtocols = new Set(historicalItems.filter(item => !isWeekendProcess(item, at, timezone)).map(item => item.protocol));
      // Exits are classified using the previous list, at the time the exit was observed.
      const previousMain = new Set(previousItems.filter(item => !isWeekendProcess(item, at, timezone)).map(item => item.protocol));
      const events = this.db.prepare('SELECT protocol,kind,beforeValue AS before,afterValue AS after FROM events WHERE runId=?').all(r.id) as unknown as QueueEvent[];
      previousItems = historicalItems;
      return { ...r, events, mainTotal: mainProtocols.size, mainEvents: events.filter(event => (event.kind === 'exit' ? previousMain : mainProtocols).has(event.protocol)) };
    });
    const raw = process.env.WAIT_LIMIT_HOURS;
    const limit = raw?.trim() ? Number(raw) : null;
    return { collecting: Boolean(this.db.prepare('SELECT 1 FROM collector_lock').get()), run: run || null, latestAttempt: latestAttempt || null, items, history, timezone: process.env.TIMEZONE || 'America/Fortaleza', waitLimitHours: limit !== null && Number.isFinite(limit) && limit >= 0 ? limit : null, serverNow: new Date().toISOString() };
  }
  close() { this.db.close(); }
}
