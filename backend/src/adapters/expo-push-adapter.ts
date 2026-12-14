import type {
  PushDispatchPort,
  PushMessage,
  PushTicketErrorCode,
  PushTicketResult,
} from '../ports/push-dispatch-port.js';

export const EXPO_PUSH_API_URL = 'https://exp.host/--/api/v2/push/send';
export const EXPO_PUSH_MAX_BATCH_SIZE = 100;

interface ExpoTicketResponseItem {
  status?: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: {
    error?: string;
  };
}

interface ExpoPushApiResponse {
  data?: ExpoTicketResponseItem[];
}

const KNOWN_ERROR_CODES = new Set<PushTicketErrorCode>([
  'DeviceNotRegistered',
  'MessageTooBig',
  'MessageRateExceeded',
  'InvalidCredentials',
]);

function normalizeErrorCode(raw?: string): PushTicketErrorCode {
  if (raw && KNOWN_ERROR_CODES.has(raw as PushTicketErrorCode)) {
    return raw as PushTicketErrorCode;
  }
  return 'Unknown';
}

export class ExpoPushAdapter implements PushDispatchPort {
  constructor(
    private readonly fetchFn: typeof fetch = fetch,
    private readonly accessToken: string | undefined = process.env.EXPO_ACCESS_TOKEN,
  ) {}

  async sendBatch(messages: PushMessage[]): Promise<PushTicketResult[]> {
    if (messages.length === 0) {
      return [];
    }

    const results: PushTicketResult[] = [];

    for (let offset = 0; offset < messages.length; offset += EXPO_PUSH_MAX_BATCH_SIZE) {
      const chunk = messages.slice(offset, offset + EXPO_PUSH_MAX_BATCH_SIZE);
      const headers: Record<string, string> = {
        Accept: 'application/json',
        'Accept-Encoding': 'gzip, deflate',
        'Content-Type': 'application/json',
      };
      if (this.accessToken) {
        headers.Authorization = `Bearer ${this.accessToken}`;
      }

      const response = await this.fetchFn(EXPO_PUSH_API_URL, {
        method: 'POST',
        headers,
        body: JSON.stringify(chunk),
      });

      if (!response.ok) {
        throw new Error(`Expo push API failed (${response.status})`);
      }

      const json = (await response.json()) as ExpoPushApiResponse;
      const tickets = Array.isArray(json?.data) ? json.data : [];

      for (let i = 0; i < chunk.length; i++) {
        const message = chunk[i];
        const ticket = tickets[i];

        if (ticket?.status === 'ok') {
          results.push({
            to: message.to,
            ok: true,
            ...(ticket.id ? { id: ticket.id } : {}),
          });
        } else {
          const errorCode = normalizeErrorCode(ticket?.details?.error);
          results.push({
            to: message.to,
            ok: false,
            errorCode,
            errorMessage: ticket?.message ?? 'Expo push ticket error',
          });
        }
      }
    }

    return results;
  }
}
