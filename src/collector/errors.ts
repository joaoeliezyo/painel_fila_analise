export const PROTOCOL_MISMATCH_MESSAGE = 'Protocolo REDESIM do detalhe divergente';

export class ProtocolMismatchError extends Error {
  constructor(readonly expectedProtocol: string, readonly actualProtocol: string | null) {
    super(PROTOCOL_MISMATCH_MESSAGE);
    this.name = 'ProtocolMismatchError';
  }
}
export function isProtocolMismatch(error: unknown) {
  return error instanceof ProtocolMismatchError || error instanceof Error && error.message === PROTOCOL_MISMATCH_MESSAGE;
}
