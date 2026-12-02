import type { JevStats } from './schemas/admin.schema';
import { describe, expect, it } from 'vitest';
import { formatAgreeRate, jevHasActivity, pYesRows, voteSegments } from './jevUsage';

const votes = { both: 110, agree: 101, agreeRate: 0.918, jevYesGeminiNo: 3, jevNoGeminiYes: 6 };

describe('voteSegments', () => {
    it('三段順序固定、比例照 both 算，加起來是 1', () => {
        const segments = voteSegments(votes);
        expect(segments.map(s => s.key)).toEqual(['agree', 'jevYesGeminiNo', 'jevNoGeminiYes']);
        expect(segments.map(s => s.count)).toEqual([101, 3, 6]);
        expect(segments.reduce((sum, s) => sum + s.share, 0)).toBeCloseTo(1);
    });

    it('沒有兩票時比例都是 0，不除以 0', () => {
        const segments = voteSegments({ both: 0, agree: 0, agreeRate: 0, jevYesGeminiNo: 0, jevNoGeminiYes: 0 });
        expect(segments.every(s => s.share === 0)).toBe(true);
    });
});

describe('formatAgreeRate', () => {
    it('小數一位', () => {
        expect(formatAgreeRate(0.918)).toBe('91.8%');
        expect(formatAgreeRate(1)).toBe('100.0%');
        expect(formatAgreeRate(0)).toBe('0.0%');
    });
});

describe('pYesRows', () => {
    it('十格對到 0～0.1 … 0.9～1', () => {
        const rows = pYesRows([70, 3, 1, 0, 2, 1, 2, 3, 5, 30]);
        expect(rows).toHaveLength(10);
        expect(rows[0]).toEqual({ label: '0～0.1', values: { count: 70 } });
        expect(rows[9].label).toBe('0.9～1');
    });
});

describe('jevHasActivity', () => {
    const base = { calls: 0, cacheHits: null, votes: null } as unknown as JevStats;

    it('舊後端：只看 calls', () => {
        expect(jevHasActivity(base)).toBe(false);
        expect(jevHasActivity({ ...base, calls: 1 })).toBe(true);
    });

    it('全部命中快取：calls 是 0 也算有資料', () => {
        expect(jevHasActivity({ ...base, cacheHits: 5 })).toBe(true);
        expect(jevHasActivity({ ...base, votes: { ...votes, both: 2 } })).toBe(true);
    });
});
