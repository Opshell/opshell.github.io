import type { JevStats, JevVotes } from './schemas/admin.schema';

// 用量報表「JEV 影子」那張的純邏輯（usage-analytics.md「JEV 影子」，#918、#942、#943）

export const P_YES_LABELS = ['0～0.1', '0.1～0.2', '0.2～0.3', '0.3～0.4', '0.4～0.5', '0.5～0.6', '0.6～0.7', '0.7～0.8', '0.8～0.9', '0.9～1'];

/** 十格 P(是) 轉成橫條圖的列（形狀同 BarChart 的 BarRow） */
export function pYesRows(buckets: number[]) {
    return buckets.map((count, i) => ({ label: P_YES_LABELS[i] ?? `${i}`, values: { count } }));
}

/** 一致率寫到小數一位：九成上下的差一兩個百分點就是要不要切換的差別，四捨五入到整數會看不出來 */
export const formatAgreeRate = (rate: number) => `${(rate * 100).toFixed(1)}%`;

export type VoteKey = 'agree' | 'jevYesGeminiNo' | 'jevNoGeminiYes';

/**
 * 兩票比對的三段：一致、JEV 是 Gemini 否、JEV 否 Gemini 是。順序固定，顏色跟著段走不跟著大小換。
 * 比例自己用 both 算而不是拿 agree_rate：三段要一起加到 1，條才畫得滿
 */
export function voteSegments(votes: JevVotes): { key: VoteKey; count: number; share: number }[] {
    const parts: [VoteKey, number][] = [['agree', votes.agree], ['jevYesGeminiNo', votes.jevYesGeminiNo], ['jevNoGeminiYes', votes.jevNoGeminiYes]];
    return parts.map(([key, count]) => ({ key, count, share: votes.both ? count / votes.both : 0 }));
}

/**
 * 這段期間 JEV 有沒有任何東西可看。2026-12-01 起快取命中不算 calls，
 * 全部命中快取時 calls 是 0，但分布與兩票比對照樣有資料，不能只看 calls
 */
export function jevHasActivity(jev: JevStats): boolean {
    return jev.calls > 0 || (jev.cacheHits ?? 0) > 0 || (jev.votes?.both ?? 0) > 0;
}
