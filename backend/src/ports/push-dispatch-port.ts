export type PushTicketErrorCode =
  | 'DeviceNotRegistered'
  | 'MessageTooBig'
  | 'MessageRateExceeded'
  | 'InvalidCredentials'
  | 'Unknown';

export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  sound?: 'default';
  badge?: number;
}

export interface PushTicketResult {
  to: string;
  ok: boolean;
  id?: string;
  errorCode?: PushTicketErrorCode;
  errorMessage?: string;
}

export interface PushDispatchPort {
  sendBatch(messages: PushMessage[]): Promise<PushTicketResult[]>;
}
