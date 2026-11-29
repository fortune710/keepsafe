import { z } from 'zod';
import { ENTRY_MILESTONES } from '@/lib/entry-milestones/celebration';

export const entryMilestoneSchema = z.literal(ENTRY_MILESTONES);
export const xpSnapshotSchema = z.object({
  user_id: z.string().uuid(), total_xp: z.number().int().nonnegative(), version: z.number().int().nonnegative(),
  progression_version: z.literal(1), time_zone: z.string().nullable(), acknowledged_milestone: z.number().int().min(0).max(9),
  current_streak: z.number().int().nonnegative().nullable(), last_entry_date: z.string().nullable(),
  entry_count: z.number().int().nonnegative().optional(),
  acknowledged_entry_milestone: z.union([z.literal(0), entryMilestoneSchema]).optional(),
  awarded_entry_ids: z.array(z.string().uuid()),
  milestones: z.array(z.object({ name: z.string().min(1), threshold: z.number().int().nonnegative() })).length(10),
});
export const xpCacheSchema = z.object({
  snapshot: xpSnapshotSchema.nullable(),
  fetchedAt: z.number().nonnegative(),
  pending: z.record(z.string(), z.number().int().nonnegative()),
  pendingEntryAcknowledgement: entryMilestoneSchema.optional(),
  pendingXpAcknowledgement: z.number().int().min(1).max(9).optional(),
});
export const xpUserIdSchema = z.string().uuid();
export const xpTimeZoneSchema = z.string().min(1).max(128);
export const entryMilestonePhotoSchema = z.object({ user_id: xpUserIdSchema, content_url: z.httpUrl() });
