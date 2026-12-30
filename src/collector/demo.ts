import {readPanelConfig} from '../config/panel.js';
import { QUEUE_STATUS, type Listing, type Detail } from '../shared/domain.js';
import type { Source, PageResult } from './collector.js';
export const SCENARIOS = ['normal', 'changes', 'return', 'empty', 'pagination-error', 'expired', 'repeated', 'detail-error'] as const;
export type Scenario = typeof SCENARIOS[number];
export function demoSource(scenario: Scenario = 'normal', now = new Date()): Source {
  const timezone=readPanelConfig().timezone;
  const start = scenario === 'changes' ? 2 : 1;
  const count = scenario === 'empty' ? 0 : 70;
  const names = ['Ana Demo', 'Bruno Demo', 'Carla Demo', 'Daniel Demo', ''];
  const rows: Listing[] = Array.from({ length: count }, (_, idx) => {
    const i = start + idx;
    return { protocol: `DEMO${String(i).padStart(8,'0')}`, url: `https://interno.piauidigital.pi.gov.br/sigfacil/processo/DEMO${String(i).padStart(8,'0')}`, company: `Empresa Fictícia ${String(i).padStart(3,'0')} Ltda.`, filedAt: '01/12/2026', status: QUEUE_STATUS, analyst: scenario === 'changes' && i === 2 ? 'Carla Demo' : names[(i-1) % names.length] };
  });
  return { mode: 'demo', async reset() {}, async page(number): Promise<PageResult> {
    if (scenario === 'expired' && number === 2) throw new Error('Sessão expirada');
    if (scenario === 'pagination-error' && number === 3) throw new Error('Carregamento');
    const index = scenario === 'repeated' && number === 2 ? 0 : number-1;
    return { number, total: count, rows: rows.slice(index*10,index*10+10), hasNext: number*10 < count, confirmedEmpty: count === 0 };
  }, async detail(row): Promise<Detail> {
    const n = Number(row.protocol.slice(4));
    if (scenario === 'detail-error' && n % 9 === 0) throw new Error('Detalhe indisponível');
    const time = new Date(now.getTime() - (n * 1.9 + 0.5) * 3600000);
    const timestamp = new Intl.DateTimeFormat('pt-BR', { timeZone: timezone, dateStyle: 'short', timeStyle: 'medium' }).format(time).replace(',','');
    return { protocol: row.protocol, process: { 'Protocolo REDESIM': row.protocol, 'Protocolo de registro': `REG-DEMO-${n}`, 'Reaproveitado de': '', 'Nome empresarial': row.company, 'Evento REDESIM': 'Alteração cadastral fictícia', 'Ato/eventos': '002 — Alteração (fictício)', 'Data de assinatura': '01/12/2026', 'Tipo': 'Processo digital fictício', 'Status da entidade de registro': QUEUE_STATUS, 'Status do processo': 'Em Andamento' }, company: { state: 'read', fields: [{ 'Nome empresarial': row.company, 'Município': 'Teresina (fictício)', 'Identificador': `EMPRESA-DEMO-${n}` }] }, requirements: { state: n % 7 === 0 ? 'read' : 'empty', fields: n % 7 === 0 ? [{ 'Descrição': 'Registro fictício de exigência anterior', 'Data': '01/12/2026' }] : [] }, lastMovement: n % 17 === 0 ? null : { type: n % 2 ? 'Conferido em' : 'Recebido em', timestamp: n % 19 === 0 ? '31/02/2026 12:00:00' : timestamp }, lastAssignment: { name: n % 5 === 0 ? 'Analista Antigo Demo' : n % 11 === 0 ? 'Outro Analista Demo' : row.analyst, timestamp: '01/12/2026 08:00:00' } };
  } };
}
