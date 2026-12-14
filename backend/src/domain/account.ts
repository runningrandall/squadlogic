import { z } from 'zod';

export const DeleteAccountSchema = z.object({
  confirmation: z.literal('DELETE', {
    message: 'Confirmation must equal DELETE',
  }),
});

export type DeleteAccountDto = z.infer<typeof DeleteAccountSchema>;

export interface DeleteAccountContext {
  userId: string;
  username: string;
  organizationId?: string;
  email?: string;
}

export interface DeleteAccountResult {
  deleted: true;
}
