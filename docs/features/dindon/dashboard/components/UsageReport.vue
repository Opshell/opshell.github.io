<script setup lang="ts">
    import type { BarRow, BarSeries } from '../charts/BarChart.vue';
    import type { VoteKey } from '../jevUsage';
    import type { Dist, UsageReport } from '../schemas/admin.schema';
    import { computed, onMounted, ref } from 'vue';
    import { adminApi } from '../api';
    import BarChart from '../charts/BarChart.vue';
    import { FEATURE_LABELS, FEATURE_ORDER, formatDateTime, formatInt, formatMs, formatPercent, formatUsd } from '../format';
    import { formatAgreeRate, jevHasActivity, pYesRows, voteSegments } from '../jevUsage';
    import { errorMessage, useAdminCall } from '../useAdminCall';
    import { useCostCalibration } from '../useCostCalibration';
    import AdminActions from './AdminActions.vue';
    import GeminiBilling from './GeminiBilling.vue';

    // 報表格式與怎麼讀：DinDon_BackEnd/docs/usage-analytics.md 第 4 節
    const call = useAdminCall();
    const days = ref(30);
    const report = ref<UsageReport | null>(null);
    const loading = ref(false);
    const error = ref('');

    async function load() {
        loading.value = true;
        error.value = '';
        try {
            report.value = await call(token => adminApi.usage(token, days.value));
        } catch (e) {
            error.value = errorMessage(e);
        } finally {
            loading.value = false;
        }
    }

    // 功能固定照「分類 → 照片 → 語音」排，不跟著數字大小換位置
    const features = computed(() => [...(report.value?.features ?? [])]
        .sort((a, b) => FEATURE_ORDER.indexOf(a.feature) - FEATURE_ORDER.indexOf(b.feature)));

    /** 照價目表估的總成本（美元）；下面的「Google 實際帳單」是台幣、實際的，兩個分開標 */
    // 金額是資料庫的估算 × Google 帳單上的匯率（useCostCalibration）；後端量過，估算本身是準的（#0085）
    const { formatCost, costFormula, costNote } = useCostCalibration();
    const estimateUsd = computed(() => features.value.reduce((acc, f) => acc + f.totalCostUsd, 0));
    /** 使用者的成本：各功能加起來，再加被取消的加問估計（Google 照收輸入；後端量過估計對得上帳單） */
    const usersUsd = computed(() => estimateUsd.value + (report.value?.canceledCostEstUsd ?? 0));
    /** 開發成本：標成測試／開發用的裝置（#0086），不混進上面任何數字 */
    const test = computed(() => report.value?.test);
    const testUsd = computed(() => (test.value ? test.value.costUsd + test.value.canceledCostEstUsd : 0));

    // #region [P] JEV 影子（api.md 第 3 節「JEV 影子」、usage-analytics.md「JEV 影子」，#918）
    // TypeSafe AI 的花費，不在 Google 帳單上，所以一律寫美元、不乘 Google 的匯率；
    // 後端的 cost_usd 都不含它，這裡也不加進任何 Gemini 的數字，免得看起來像 Gemini 變貴了
    const jev = computed(() => report.value?.jev ?? null);
    /** 有問過 JEV 的日子（舊到新跟後端一樣）：開關沒開時整段期間都是 0，不列一整排空白 */
    const jevDays = computed(() => (report.value?.daily ?? []).filter(day => day.jevCalls > 0));
    const jevActive = computed(() => !!jev.value && jevHasActivity(jev.value));
    /** 舊後端（12-01 以前）沒有分群：只畫最上層那張，那時它就是推播分類一群 */
    const classifyRows = computed<BarRow[]>(() => pYesRows(jev.value?.pYesBuckets ?? []));
    /** 兩群各畫一張、不加總：一群是規則判成要記的、一群是判成不記的，門檻要各自定（#943） */
    const sources = computed(() => {
        const by = jev.value?.bySource;
        if (!by) return [];
        return [
            { key: 'classify', label: '推播分類', stats: by.classify, color: 'var(--dd-series-1)' },
            { key: 'shadow', label: '規則擋掉的通知', stats: by.notificationShadow, color: 'var(--dd-series-2)' }
        ].map(({ color, ...source }) => ({ ...source, rows: pYesRows(source.stats.pYesBuckets), series: [{ key: 'count', label: '次數', color }] }));
    });
    const pYesSeries: BarSeries[] = [{ key: 'count', label: '次數', color: 'var(--dd-series-1)' }];

    // 兩票比對（#942）：之後決定要不要讓 JEV 參與判斷就看這塊，放在 JEV 那張最上面
    const votes = computed(() => jev.value?.votes ?? null);
    const VOTE_STYLE: Record<VoteKey, { label: string; color: string }> = {
        agree: { label: '一致', color: 'var(--dd-series-2)' },
        jevYesGeminiNo: { label: 'JEV 是・Gemini 否', color: 'var(--dd-series-3)' },
        jevNoGeminiYes: { label: 'JEV 否・Gemini 是', color: 'var(--dd-series-1)' }
    };
    const segments = computed(() => (votes.value ? voteSegments(votes.value).map(seg => ({ ...seg, ...VOTE_STYLE[seg.key] })) : []));
    // #endregion

    const tiles = computed(() => {
        const r = report.value;
        if (!r) return [];
        const sum = (pick: (f: UsageReport['features'][number]) => number) => features.value.reduce((acc, f) => acc + pick(f), 0);
        return [
            { label: 'AI 請求', value: formatInt(sum(f => f.requests)), hint: `成功 ${formatInt(sum(f => f.ok))}` },
            { label: '活躍裝置', value: formatInt(r.devices.activeDevices), hint: '期間內至少用過一次 AI' },
            { label: 'Gemini 成本（使用者）', value: formatCost(usersUsd.value), hint: costFormula(usersUsd.value) },
            // 舊後端沒有 jev 就不放這張；JEV 分開一張，不跟 Gemini 加總（幣別也不同：JEV 不在 Google 帳單上）
            ...(r.jev
                ? [{ label: 'JEV 影子花費（另計）', value: formatUsd(r.jev.costUsd), usd: true, hint: `TypeSafe AI，問了 ${formatInt(r.jev.calls)} 次\n不含在 Gemini 成本裡${r.jev.late ? `\n另有 ${formatInt(r.jev.late)} 次 late，估 ${formatUsd(r.jev.lateCostEstUsd)}` : ''}` }]
                : []),
            // 一致率是 JEV 能不能參與判斷的主要依據，最上面也放一張；分歧的細節在下面 JEV 那張
            ...(r.jev?.votes?.both
                ? [{ label: 'JEV 與 Gemini 一致', value: formatAgreeRate(r.jev.votes.agreeRate), hint: `兩票都有的 ${formatInt(r.jev.votes.both)} 則` }]
                : []),
            { label: 'Beta 免扣點', value: formatInt(sum(f => f.quotaWaived)), hint: '原本會扣的請求數' },
            { label: '撞到付費牆', value: formatInt(r.devices.devicesHitQuota), hint: '台裝置' },
            { label: '撞到每日上限', value: formatInt(r.devices.devicesHitDailyLimit), hint: '台裝置' }
        ];
    });

    const distRows = computed(() => {
        const d = report.value?.devices;
        if (!d) return [];
        return [
            { label: '每台請求數', dist: d.requestsPerDevice, fmt: formatInt },
            { label: '每台額度點數', dist: d.quotaChargedPerDevice, fmt: formatInt },
            { label: '每台成本', dist: d.costUsdPerDevice, fmt: formatCost }
        ] satisfies { label: string; dist: Dist; fmt: (v: number) => string }[];
    });

    onMounted(load);
</script>

<template>
    <section class="dd-usage">
        <div class="dd-usage__toolbar">
            <label>
                期間
                <select v-model.number="days" @change="load">
                    <option :value="7">近 7 天</option>
                    <option :value="30">近 30 天</option>
                    <option :value="90">近 90 天</option>
                    <option :value="365">近 1 年</option>
                </select>
            </label>
            <AdminActions>
                <button type="button" class="dd-admin__btn dd-admin__btn--ghost" :disabled="loading" @click="load">重新整理</button>
            </AdminActions>
            <span v-if="report" class="dd-usage__range">{{ formatDateTime(report.from) }} ～ {{ formatDateTime(report.to) }}</span>
            <span v-if="loading" class="dd-usage__range t-shimmer" data-text="載入中…">載入中…</span>
        </div>
        <p v-if="error" class="dd-admin__error" role="alert">{{ error }}</p>

        <template v-if="report">
            <ul class="dd-usage__tiles">
                <li v-for="tile in tiles" :key="tile.label" :class="{ usd: 'usd' in tile }">
                    <p class="label">{{ tile.label }}</p>
                    <p class="value">{{ tile.value }}</p>
                    <p class="hint">{{ tile.hint }}</p>
                </li>
            </ul>

            <GeminiBilling :days="days" :estimate-usd="estimateUsd" />

            <h2 class="dd-usage__title">各功能</h2>
            <p class="dd-usage__desc">「每點額度值」三個功能應該差不多；哪個明顯偏高，代表它的點數訂便宜了。延遲與成本看 P95，不看平均。金額{{ costNote }}。</p>
            <!-- 後端 usage-analytics.md「記錄的結果類型」（Flowsker #764）：被擋的一台一個功能一天只記一筆，數字是台·天，不是次數 -->
            <p class="dd-usage__desc">「付費牆」「每日上限」是<strong>幾台·天撞到</strong>，不是被擋了幾次：11-19 起被擋的一台裝置、一個功能一天只算 1，撞頂後又按幾下看不到。</p>
            <div class="dd-usage__scroll dd-table-scroll">
                <table class="dd-table dd-table--static">
                    <thead>
                        <tr>
                            <th scope="col">功能</th>
                            <th scope="col" class="num">請求</th>
                            <th scope="col" class="num">成功</th>
                            <th scope="col" class="num">拒絕</th>
                            <th scope="col" class="num">失敗</th>
                            <th scope="col" class="num" title="一台一個功能一天只算 1（台·天），不是被擋的次數">付費牆（台·天）</th>
                            <th scope="col" class="num" title="一台一個功能一天只算 1（台·天），不是被擋的次數">每日上限（台·天）</th>
                            <th scope="col" class="num">裝置</th>
                            <th scope="col" class="num">加問率</th>
                            <th scope="col" class="num">延遲 P50／P95</th>
                            <th scope="col" class="num">每次成本 P95</th>
                            <th scope="col" class="num">每點額度值</th>
                            <th scope="col" class="num">總成本</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr v-for="f in features" :key="f.feature">
                            <th scope="row">{{ FEATURE_LABELS[f.feature] ?? f.feature }}</th>
                            <td class="num">{{ formatInt(f.requests) }}</td>
                            <td class="num">{{ formatInt(f.ok) }}</td>
                            <td class="num">{{ formatInt(f.rejected) }}</td>
                            <td class="num">{{ formatInt(f.failed) }}</td>
                            <td class="num">{{ formatInt(f.quotaExceeded) }}</td>
                            <td class="num">{{ formatInt(f.dailyLimited) }}</td>
                            <td class="num">{{ formatInt(f.uniqueDevices) }}</td>
                            <td class="num">{{ formatPercent(f.hedgeRate) }}</td>
                            <td class="num">{{ formatMs(f.latencyMs.p50) }}／{{ formatMs(f.latencyMs.p95) }}</td>
                            <td class="num">{{ formatCost(f.costUsdPerRequest.p95) }}</td>
                            <td class="num key">{{ formatCost(f.costUsdPerQuotaPoint) }}</td>
                            <td class="num">{{ formatCost(f.totalCostUsd) }}</td>
                        </tr>
                        <tr v-if="!features.length">
                            <td colspan="13" class="dd-table__empty">這段期間沒有 AI 請求</td>
                        </tr>
                    </tbody>
                </table>
            </div>

            <h2 class="dd-usage__title">每台裝置的用量分布</h2>
            <p class="dd-usage__desc">免費額度看「每台額度點數」的 P50；訂閱價看「每台成本」的 P95（重度使用者）。</p>
            <div class="dd-usage__scroll dd-table-scroll">
                <table class="dd-table dd-table--static">
                    <thead>
                        <tr>
                            <th scope="col" />
                            <th scope="col" class="num">平均</th>
                            <th scope="col" class="num">P50</th>
                            <th scope="col" class="num">P90</th>
                            <th scope="col" class="num">P95</th>
                            <th scope="col" class="num">最大</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr v-for="row in distRows" :key="row.label">
                            <th scope="row">{{ row.label }}</th>
                            <td class="num">{{ row.fmt(row.dist.avg) }}</td>
                            <td class="num">{{ row.fmt(row.dist.p50) }}</td>
                            <td class="num">{{ row.fmt(row.dist.p90) }}</td>
                            <td class="num key">{{ row.fmt(row.dist.p95) }}</td>
                            <td class="num">{{ row.fmt(row.dist.max) }}</td>
                        </tr>
                    </tbody>
                </table>
            </div>

            <h2 class="dd-usage__title">模型</h2>
            <div class="dd-usage__scroll dd-table-scroll">
                <table class="dd-table dd-table--static">
                    <thead>
                        <tr>
                            <th scope="col">模型</th>
                            <th scope="col" class="num">呼叫</th>
                            <th scope="col" class="num">成功</th>
                            <th scope="col" class="num">錯誤</th>
                            <th scope="col" class="num">被取消</th>
                            <th scope="col" class="num">輸入 token</th>
                            <th scope="col" class="num">輸出 token</th>
                            <th scope="col" class="num">成本</th>
                            <th scope="col" class="num" title="被取消的那幾次：同一題贏的那次的輸入 token × 這個模型的價，不含在成本裡">取消的估計</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr v-for="m in report.models" :key="m.model">
                            <th scope="row">
                                {{ m.model }}
                                <span v-if="!m.priceKnown" class="dd-usage__warn">⚠ 價目表沒有這個模型，成本算成 0</span>
                            </th>
                            <td class="num">{{ formatInt(m.calls) }}</td>
                            <td class="num">{{ formatInt(m.ok) }}</td>
                            <td class="num">{{ formatInt(m.errors) }}</td>
                            <td class="num">{{ formatInt(m.canceled) }}</td>
                            <td class="num">{{ formatInt(m.promptTokens) }}</td>
                            <td class="num">{{ formatInt(m.outputTokens + m.thoughtsTokens) }}</td>
                            <td class="num">{{ formatCost(m.costUsd) }}</td>
                            <td class="num">{{ formatCost(m.canceledCostEstUsd) }}</td>
                        </tr>
                        <tr v-if="!report.models.length">
                            <td colspan="9" class="dd-table__empty">這段期間沒有呼叫 Gemini</td>
                        </tr>
                    </tbody>
                </table>
            </div>

            <!-- #region [P] JEV 影子（#918、#942、#943）：TypeSafe AI 的花費，跟 Gemini 分開列 -->
            <template v-if="jev">
                <h2 class="dd-usage__title">JEV 影子</h2>
                <p class="dd-usage__desc">
                    推播分類判成「交易憑據：無」、或規則判成不記但有金額的通知，另外問 TypeSafe AI 的 JEV「這是不是一筆已經發生的交易」，只記答案、不影響分類。
                    花費照輸入 token 估（每百萬 {{ formatUsd(jev.inputPricePerMillionUsd) }}），寫美元；<strong>不含在上面任何 Gemini 的成本裡</strong>。不含測試裝置。
                </p>
                <p v-if="!jevActive" class="dd-usage__desc">這段期間沒有問過 JEV（後端開關 <code>JEV_SHADOW_ACTIVE</code> 沒開，或沒有要問的通知）。</p>
                <template v-else>
                    <!-- 兩票比對（#942）：要不要讓 JEV 參與判斷看這塊。分歧分兩邊列，切換時看的是這兩格 -->
                    <div v-if="votes" class="dd-usage__votes">
                        <div class="rate">
                            <p class="value">{{ votes.both ? formatAgreeRate(votes.agreeRate) : '—' }}</p>
                            <p class="label">與 Gemini 一致・兩票 {{ formatInt(votes.both) }} 則</p>
                        </div>
                        <ul class="split">
                            <li v-for="seg in segments.slice(1)" :key="seg.key">
                                <span class="swatch" :style="{ background: seg.color }" aria-hidden="true" />
                                <span class="name">{{ seg.label }}</span>
                                <strong class="count">{{ formatInt(seg.count) }}</strong>
                            </li>
                        </ul>
                        <div
                            v-if="votes.both"
                            class="bar"
                            role="img"
                            :aria-label="segments.map(seg => `${seg.label} ${seg.count}`).join('，')"
                        >
                            <span
                                v-for="seg in segments.filter(item => item.count)"
                                :key="seg.key"
                                :style="{ flexGrow: seg.share * 1000, background: seg.color }"
                                :title="`${seg.label} ${formatInt(seg.count)}`"
                            />
                        </div>
                    </div>

                    <div class="dd-usage__scroll dd-table-scroll">
                        <table class="dd-table dd-table--static">
                            <thead>
                                <tr>
                                    <th scope="col">模型</th>
                                    <th scope="col" class="num">呼叫</th>
                                    <th scope="col" class="num">成功</th>
                                    <th scope="col" class="num">錯誤</th>
                                    <th scope="col" class="num" title="可能收了錢、拿不到 token 數的：還沒回、背景沒補上，或送出後逾時、斷線">late</th>
                                    <th v-if="jev.cacheHits !== null" scope="col" class="num" title="14 天內同一則通知用快取的答案：不算呼叫、不花錢">快取命中</th>
                                    <th scope="col" class="num">輸入 token</th>
                                    <th scope="col" class="num">延遲 P50／P95</th>
                                    <th scope="col" class="num">花費</th>
                                    <th scope="col" class="num" title="late 那幾次用成功的平均輸入 token 估，不含在花費裡">late 的估計</th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr>
                                    <th scope="row">{{ jev.model || 'JEV' }}</th>
                                    <td class="num">{{ formatInt(jev.calls) }}</td>
                                    <td class="num">{{ formatInt(jev.ok) }}</td>
                                    <td class="num">{{ formatInt(jev.errors) }}</td>
                                    <td class="num">{{ formatInt(jev.late) }}</td>
                                    <td v-if="jev.cacheHits !== null" class="num">{{ formatInt(jev.cacheHits) }}<span class="sub">{{ formatPercent(jev.cacheHitRate ?? 0) }}</span></td>
                                    <td class="num">{{ formatInt(jev.inputTokens) }}</td>
                                    <td class="num">{{ formatMs(jev.latencyMs.p50) }}／{{ formatMs(jev.latencyMs.p95) }}</td>
                                    <td class="num key">{{ formatUsd(jev.costUsd) }}</td>
                                    <td class="num">{{ formatUsd(jev.lateCostEstUsd) }}</td>
                                </tr>
                            </tbody>
                        </table>
                    </div>

                    <h3 class="dd-usage__subtitle">P(是) 的分布</h3>
                    <p class="dd-usage__desc">JEV 說「是交易」的機率落在哪一格，含快取命中。定門檻看這張：兩端越集中，越好切。</p>
                    <!-- 兩群各一張、不加總（#943）：規則判成要記的與判成不記的，門檻各自定 -->
                    <div v-if="sources.length" class="dd-usage__pair">
                        <section v-for="source in sources" :key="source.key">
                            <h4>
                                {{ source.label }}
                                <span class="meta">問 {{ formatInt(source.stats.calls) }}・快取 {{ formatInt(source.stats.cacheHits) }}</span>
                            </h4>
                            <BarChart :rows="source.rows" :series="source.series" unit=" 次" />
                        </section>
                    </div>
                    <BarChart v-else :rows="classifyRows" :series="pYesSeries" unit=" 次" />

                    <template v-if="jevDays.length">
                        <h3 class="dd-usage__subtitle">逐日：Gemini 與 JEV</h3>
                        <p class="dd-usage__desc">只列有問 JEV 的日子。Gemini 成本{{ costNote }}；JEV 是美元估算，兩欄不相加。</p>
                        <div class="dd-usage__scroll dd-table-scroll">
                            <table class="dd-table dd-table--static">
                                <thead>
                                    <tr>
                                        <th scope="col">日期</th>
                                        <th scope="col" class="num">AI 請求</th>
                                        <th scope="col" class="num">Gemini 成本</th>
                                        <th scope="col" class="num">JEV 次數</th>
                                        <th scope="col" class="num">JEV 輸入 token</th>
                                        <th scope="col" class="num">JEV 花費</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    <tr v-for="day in jevDays" :key="day.date">
                                        <th scope="row">{{ day.date }}</th>
                                        <td class="num">{{ formatInt(day.requests) }}</td>
                                        <td class="num">{{ formatCost(day.costUsd) }}</td>
                                        <td class="num">{{ formatInt(day.jevCalls) }}</td>
                                        <td class="num">{{ formatInt(day.jevInputTokens) }}</td>
                                        <td class="num">{{ formatUsd(day.jevCostUsd) }}</td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>
                    </template>
                </template>
            </template>
            <!-- #endregion -->

            <!-- #region [P] 開發成本（#0086）：標成測試／開發用的裝置，不算在上面任何數字裡 -->
            <h2 class="dd-usage__title">開發成本</h2>
            <p class="dd-usage__desc">
                標成測試／開發用的裝置（API 控制台建的，和在裝置詳情裡標的手機、模擬器）。不算在上面任何數字裡；
                本機直接打 Gemini、AI Studio 網頁的用量後端看不到，在「Google 實際帳單」的「其他」。
            </p>
            <ul v-if="test && test.requests" class="dd-usage__tiles">
                <li>
                    <p class="label">開發成本</p>
                    <p class="value">{{ formatCost(testUsd) }}</p>
                    <p class="hint">{{ costFormula(testUsd) }}</p>
                </li>
                <li>
                    <p class="label">測試裝置</p>
                    <p class="value">{{ formatInt(test.devices) }}</p>
                    <p class="hint">期間內有用 AI 的</p>
                </li>
                <li>
                    <p class="label">AI 請求</p>
                    <p class="value">{{ formatInt(test.requests) }}</p>
                    <p class="hint">呼叫 Gemini {{ formatInt(test.geminiCalls) }} 次</p>
                </li>
                <li v-if="jev" class="usd">
                    <p class="label">JEV 影子（另計）</p>
                    <p class="value">{{ formatUsd(test.jevCostUsd) }}</p>
                    <p class="hint">問了 {{ formatInt(test.jevCalls) }} 次，不含在開發成本裡</p>
                </li>
            </ul>
            <p v-else class="dd-usage__desc">這段期間測試／開發用的裝置沒有 AI 請求。自己測試用的手機記得在裝置詳情標起來，用量才會算到這裡。</p>
            <!-- #endregion -->

            <ul v-if="report.notes?.length" class="dd-usage__notes">
                <li v-for="note in report.notes" :key="note">{{ note }}</li>
            </ul>
        </template>
    </section>
</template>

<style lang="scss">
    .dd-usage {
        &__toolbar {
            @include setFlex(flex-start, center, 12px);
            flex-wrap: wrap;
            font-size: var(--font-size-s);

            select {
                background: var(--vp-c-bg-soft);
                padding: 6px 12px;
                border: 1px solid var(--vp-c-divider);
                border-radius: 8px;
                margin-left: 6px;
                color: var(--vp-c-text-1);
            }
        }
        &__range { color: var(--vp-c-text-2); }

        // 數字卡片：標題、數字、說明都用文字色，不用系列色
        &__tiles {
            display: grid;
            grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
            gap: 12px;
            padding: 0;
            margin: 20px 0 8px;
            list-style: none;

            li {
                padding: 16px;
                border: 1px solid var(--vp-c-divider);
                border-radius: 12px;
            }
            .label {
                color: var(--vp-c-text-2);
                font-size: var(--font-size-s);
            }
            .value {
                font-size: var(--font-size-xl);
                font-weight: 700;
                line-height: 1.4;
            }
            .hint {
                color: var(--vp-c-text-3);
                font-size: var(--font-size-xs);
                white-space: pre-line;
            }

            // JEV 的花費一次只有幾十萬分之一美元，小數寫到六位：字小一級、不折行，數字才不會從中間斷開。
            // 不叫 __tile--usd：後台把 class 含「__tile」的都當卡片改圓角（DashboardApp），會跟這裡的圓角打架
            .usd .value {
                font-size: var(--font-size-l);
                white-space: nowrap;
            }
        }
        &__title {
            margin-top: 32px !important;
            font-size: var(--font-size-l);
        }
        &__subtitle {
            margin-top: 20px !important;
            font-size: var(--font-size-m);
        }
        &__desc {
            margin: 4px 0 12px !important;
            color: var(--vp-c-text-2);
            font-size: var(--font-size-s);
        }
        &__warn {
            display: block;
            color: var(--vp-c-warning-1);
            font-size: var(--font-size-xs);
            font-weight: 400;
        }

        // 兩票比對：大數字是一致率，旁邊兩格分歧，底下一條三段比例。顏色與條上的段一一對應，不另寫圖例
        &__votes {
            display: grid;
            grid-template-columns: auto 1fr;
            gap: 12px 24px;
            align-items: center;
            padding: 16px;
            border: 1px solid var(--vp-c-divider);
            border-radius: 12px;
            margin: 12px 0 16px;

            .rate .value {
                font-size: var(--font-size-xxl);
                font-weight: 700;
                line-height: 1.2;
            }
            .rate .label {
                color: var(--vp-c-text-2);
                font-size: var(--font-size-s);
            }
            .split {
                @include setFlex(flex-start, center, 8px 20px);
                flex-wrap: wrap;
                padding: 0;
                margin: 0;
                list-style: none;

                li {
                    @include setFlex(flex-start, center, 8px);
                }
            }
            .swatch {
                @include setSize(10px, 10px);
                border-radius: 2px;
            }
            .name {
                color: var(--vp-c-text-2);
                font-size: var(--font-size-s);
            }
            .count {
                font-size: var(--font-size-l);
                font-variant-numeric: tabular-nums;
            }
            .bar {
                @include setFlex(flex-start, stretch, 2px);
                grid-column: 1 / -1;
                height: 10px;

                span {
                    flex-basis: 0;
                    border-radius: 2px;
                }
            }
            @include setRWD(640px) {
                grid-template-columns: 1fr;
            }
        }

        // P(是) 兩群並排；窄螢幕上下疊
        &__pair {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
            gap: 24px;

            h4 {
                @include setFlex(space-between, baseline, 8px);
                margin: 0 0 8px;
                font-size: var(--font-size-s);
            }
            .meta {
                color: var(--vp-c-text-3);
                font-size: var(--font-size-xs);
                font-weight: 400;
            }
        }
        &__notes {
            padding-left: 18px;
            margin-top: 24px;
            color: var(--vp-c-text-2);
            font-size: var(--font-size-s);
        }

        // 報表表格不能點，拿掉列表那套游標與 hover
        .dd-table--static {
            tbody tr {
                cursor: default;

                &:hover { background: transparent !important; }
            }
            tbody th { font-weight: 600; }
            .key { font-weight: 700; }

            // 數字後面跟著比例，字小一級、淡一點
            .sub {
                margin-left: 6px;
                color: var(--vp-c-text-3);
                font-size: var(--font-size-xs);
            }
        }
    }
</style>
