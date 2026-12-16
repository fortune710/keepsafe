import { z } from 'zod';

export const musicSearchSchema = z.string().trim().min(1);
