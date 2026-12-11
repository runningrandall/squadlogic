export interface UrgentEmailRequest {
  fromEmail: string;
  fromName?: string;
  replyToEmail?: string;
  bccRecipients: string[];
  subject: string;
  title: string;
  message: string;
  urgent?: boolean;
  brandColor?: string;
  teamName?: string;
}

export interface UrgentEmailSendResult {
  recipientCount: number;
  batchCount: number;
  messageIds: string[];
}

export interface EmailGatewayPort {
  sendUrgentEmail(request: UrgentEmailRequest): Promise<UrgentEmailSendResult>;
}
