import { z } from 'zod';
import { supabase } from '@/lib/supabase';
import { deviceStorage } from './device-storage';
import { milestoneForXp, streakMultiplier } from '@/lib/xp/progression';
import type { EntryMilestone } from '@/lib/entry-milestones/celebration';
import { entryMilestoneSchema, xpCacheSchema, xpSnapshotSchema, xpTimeZoneSchema, xpUserIdSchema } from '@/lib/validations/xp';

export type XpCache = z.infer<typeof xpCacheSchema>;
const emptyCache = (): XpCache => ({ snapshot: null, fetchedAt: 0, pending: {} });
const key = (id: string) => `xp_v1_${id}`;
let lock: Promise<unknown> = Promise.resolve();
const generations = new Map<string, number>();
const timeZoneSyncs = new Map<string, Promise<XpCache>>();
function serialized<T>(operation: () => Promise<T>): Promise<T> {
  const next = lock.then(operation);
  lock = next.catch(() => undefined);
  return next;
}
async function read(userId: string): Promise<XpCache> {
  const parsed = xpCacheSchema.safeParse(await deviceStorage.getItem(key(userId)));
  return parsed.success ? parsed.data : emptyCache();
}
async function write(userId: string, value: XpCache) {
  await deviceStorage.setItem(key(userId), value);
  deviceStorage.emit('xpChanged', { userId, value });
}
export const XpService = {
  async cached(userId: string) { xpUserIdSchema.parse(userId); return read(userId); },
  async estimate(userId: string, entryId: string) {
    xpUserIdSchema.parse(userId); xpUserIdSchema.parse(entryId);
    return serialized(async () => {
      const cache = await read(userId);
      if (cache.pending[entryId] !== undefined) return;
      const snapshot = cache.snapshot;
      let streak = 1;
      if (snapshot?.last_entry_date) {
        const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || snapshot.time_zone || 'UTC';
        const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
        const datePart = (type: string) => parts.find(part => part.type === type)?.value;
        const today = `${datePart('year')}-${datePart('month')}-${datePart('day')}`;
        const difference = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${snapshot.last_entry_date}T00:00:00Z`)) / 86400000);
        if (difference === 0) streak = Math.max(1, snapshot.current_streak ?? 1);
        if (difference === 1) streak = (snapshot.current_streak ?? 0) + 1;
      }
      cache.pending[entryId] = Math.round(10 * streakMultiplier(streak));
      await write(userId, cache);
    });
  },
  async discard(userId: string, entryId: string) {
    return serialized(async () => { const cache = await read(userId); delete cache.pending[entryId]; await write(userId, cache); });
  },
  async refresh(userId: string) {
    xpUserIdSchema.parse(userId);
    const generation = generations.get(userId) ?? 0;
    const before = await read(userId);
    const pendingXp = before.pendingXpAcknowledgement;
    if (pendingXp && pendingXp > (before.snapshot?.acknowledged_milestone ?? 0)) {
      const { data: session } = await supabase.auth.getSession();
      if (session.session?.user.id !== userId) throw new Error('XP account mismatch');
      await (supabase.rpc as any)('acknowledge_xp_milestone', { p_milestone: pendingXp });
    }
    const pendingAck = before.pendingEntryAcknowledgement;
    if (pendingAck && pendingAck > (before.snapshot?.acknowledged_entry_milestone ?? 0)) {
      // Keep the acknowledgement queued until a snapshot confirms it.
      await (supabase.rpc as any)('acknowledge_entry_milestone', { p_user_id: userId, p_milestone: pendingAck });
    }
    const ids = Object.keys(before.pending).filter(id => xpUserIdSchema.safeParse(id).success);
    const { data, error } = await (supabase.rpc as any)('xp_progress', { p_pending_ids: ids });
    if (error) throw error;
    const snapshot = xpSnapshotSchema.parse(data);
    if (snapshot.user_id !== userId) throw new Error('XP account mismatch');
    return serialized(async () => {
      const current = await read(userId);
      if ((generations.get(userId) ?? 0) !== generation) return current;
      if (current.snapshot && current.snapshot.version > snapshot.version) return current;
      for (const id of snapshot.awarded_entry_ids) delete current.pending[id];
      if (current.pendingEntryAcknowledgement && (snapshot.acknowledged_entry_milestone ?? 0) >= current.pendingEntryAcknowledgement) {
        delete current.pendingEntryAcknowledgement;
      }
      if (current.pendingXpAcknowledgement && snapshot.acknowledged_milestone >= current.pendingXpAcknowledgement) {
        delete current.pendingXpAcknowledgement;
      }
      current.snapshot = snapshot;
      current.fetchedAt = Date.now();
      await write(userId, current);
      return current;
    });
  },
  async setTimeZone(userId: string, timeZone: string, initialize = false) {
    xpUserIdSchema.parse(userId); xpTimeZoneSchema.parse(timeZone);
    const { error } = await (supabase.rpc as any)('set_xp_time_zone', { p_time_zone: timeZone, p_initialize: initialize });
    if (error) throw error;
    return this.refresh(userId);
  },
  async syncDeviceTimeZone(userId: string): Promise<XpCache> {
    xpUserIdSchema.parse(userId);
    const existing = timeZoneSyncs.get(userId);
    if (existing) return existing;
    const sync = (async () => {
      const { data } = await supabase.auth.getSession();
      if (data.session?.user.id !== userId) throw new Error('XP account mismatch');
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (!zone) throw new Error('Unable to detect device time zone');
      xpTimeZoneSchema.parse(zone);
      const current = await this.refresh(userId);
      if (current.snapshot?.time_zone === zone) return current;
      const { data: latest } = await supabase.auth.getSession();
      if (latest.session?.user.id !== userId) throw new Error('XP account mismatch');
      return this.setTimeZone(userId, zone);
    })();
    timeZoneSyncs.set(userId, sync);
    try { return await sync; }
    finally { if (timeZoneSyncs.get(userId) === sync) timeZoneSyncs.delete(userId); }
  },
  async acknowledge(userId: string, level: number) {
    xpUserIdSchema.parse(userId); z.number().int().min(1).max(9).parse(level);
    const generation = generations.get(userId) ?? 0;
    const queued = await serialized(async () => {
      if ((generations.get(userId) ?? 0) !== generation) throw new Error('XP account changed');
      const cache = await read(userId);
      if (cache.snapshot?.user_id !== userId || level > milestoneForXp(cache.snapshot.total_xp, cache.snapshot.milestones.map(item => item.threshold))) {
        throw new Error('XP milestone has not been reached');
      }
      if (level <= Math.max(cache.pendingXpAcknowledgement ?? 0, cache.snapshot.acknowledged_milestone)) return false;
      await write(userId, { ...cache, pendingXpAcknowledgement: level });
      return true;
    });
    if (queued && (generations.get(userId) ?? 0) === generation) void this.refresh(userId).catch(() => undefined);
  },
  async acknowledgeEntry(userId: string, count: EntryMilestone) {
    xpUserIdSchema.parse(userId);
    entryMilestoneSchema.parse(count);
    const generation = generations.get(userId) ?? 0;
    const queued = await serialized(async () => {
      if ((generations.get(userId) ?? 0) !== generation) throw new Error('Entry milestone account changed');
      const cache = await read(userId);
      if (cache.snapshot?.user_id !== userId || count > (cache.snapshot.entry_count ?? 0)) {
        throw new Error('Entry milestone has not been reached');
      }
      if (count <= Math.max(cache.pendingEntryAcknowledgement ?? 0, cache.snapshot.acknowledged_entry_milestone ?? 0)) return false;
      await write(userId, { ...cache, pendingEntryAcknowledgement: count });
      return true;
    });
    if (queued && (generations.get(userId) ?? 0) === generation) void this.refresh(userId).catch(() => undefined);
  },
  async clear(userId: string) {
    generations.set(userId, (generations.get(userId) ?? 0) + 1);
    await serialized(() => deviceStorage.removeItem(key(userId)));
  },
};
