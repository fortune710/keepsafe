import { z } from 'zod';

export const friendshipAccountIdSchema = z.string().uuid();
