import { READ_STAGES, type ReadStage, type FailureKind, type ReadOperation } from '../shared/domain.js';
export const PROTOCOL_MISMATCH_MESSAGE = 'Protocolo REDESIM do detalhe divergente';

export class ProtocolMismatchError extends Error {
  constructor(readonly expectedProtocol: string, readonly actualProtocol: string | null, readonly linkedProtocols: string[] = []) {
    super(PROTOCOL_MISMATCH_MESSAGE);
    this.name = 'ProtocolMismatchError';
  }
}
export function isProtocolMismatch(error: unknown) {
  return error instanceof ProtocolMismatchError || error instanceof Error && error.message === PROTOCOL_MISMATCH_MESSAGE;
}

const reasons: Record<FailureKind,string> = {
  timeout:'Tempo de espera excedido', session:'Sessão expirada', access:'Acesso geral indisponível',
  network:'Falha de comunicação', incomplete:'Conteúdo incompleto ou vazio sem confirmação',
  format:'Formato dos campos diferente do esperado', identity:'Protocolo divergente',
  pagination:'Paginação inválida ou repetida', read:'Falha de leitura',
};
export class ReadFailure extends Error {
  constructor(readonly stage: ReadStage, readonly kind: FailureKind, readonly operation?: ReadOperation, readonly httpStatus?: number) {
    super(`${READ_STAGES[stage]}: ${kind==='identity'&&stage==='company'?'Identificação da empresa incompatível com o processo':reasons[kind]}.${httpStatus ? ` HTTP ${httpStatus}.` : ''}`);
    this.name='ReadFailure';
  }
  get fatal() { return this.kind === 'session' || this.kind === 'access'; }
}
export function classifyReadError(error: unknown, stage: ReadStage = 'detail'): ReadFailure {
  if (error instanceof ReadFailure) return error;
  if (isProtocolMismatch(error)) return new ReadFailure('identity','identity');
  const message=error instanceof Error ? error.message : '';
  if (message === 'Sessão expirada') return new ReadFailure(stage,'session');
  if (/Target (?:page|browser|context).*closed|browser has been closed|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_CONNECTION_REFUSED/.test(message)) return new ReadFailure(stage,'access');
  if (error instanceof Error && (error.name === 'TimeoutError' || /Timeout \d+ms exceeded/.test(message))) return new ReadFailure(stage,'timeout');
  if (/net::ERR_|ECONNRESET|ETIMEDOUT|ENOTFOUND/.test(message)) return new ReadFailure(stage,'network');
  if (message === 'Formato observado não corresponde ao mapa') return new ReadFailure(stage,'format');
  if (/não confirmad|sem confirmação|ausente|ambígu|Seção sem/.test(message)) return new ReadFailure(stage,'incomplete');
  return new ReadFailure(stage,'read');
}
export async function atStage<T>(stage: ReadStage, operation: () => Promise<T>): Promise<T> {
  try { return await operation(); } catch(error) { if (isProtocolMismatch(error)) throw error; throw classifyReadError(error,stage); }
}

export async function atOperation<T>(stage: ReadStage, operation: ReadOperation, read:()=>Promise<T>):Promise<T>{
  try{return await read();}catch(error){if(isProtocolMismatch(error))throw error;const failure=classifyReadError(error,stage);throw new ReadFailure(failure.stage,failure.kind,failure.operation??operation,failure.httpStatus);}
}
