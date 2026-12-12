import { z } from 'zod';

export const entriesUserIdSchema = z.string().uuid();
