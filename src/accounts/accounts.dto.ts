import { z } from 'zod';
import { platformEnum } from '../database/schema';

export const createAccountSchema = z.object({
  platform: z.enum(platformEnum.enumValues),
  externalId: z.string().min(1),
  name: z.string().min(1),
  currency: z.string().length(3).default('USD'),
});
export type CreateAccountDto = z.infer<typeof createAccountSchema>;
