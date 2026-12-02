import { camelToSnake, snakeToCamel } from '@shared/utils/zod';
import { z } from 'zod';

// 後台管理 API（/v1/admin/*）的資料層（前端開發規範五章）。
// 規格以 DinDon_BackEnd/docs/api.md 第 8 節為準；Raw 的欄位與能不能是 null 照後端的 Go 結構（controllers/admin_*.go、usage/、perks/）。
// Go 的 slice、map 沒有資料時會送 null：Raw 接受 null，Parser 在 snake_case 上補成空陣列／空物件，元件拿到的一定是陣列。

// #region [P] 共用列舉與小物件

/** 裝置現在實際的方案（api.md 第 8 節）。訂閱或權益到期會自動變回 free */
// 2026-10-08 方案變四個（溝通板 #0094、#0095）：加第四階 max（深度）。
// 讀的時候先收（後端一回 max，這裡不會整頁 ApiSchemaError）；手動改方案、建優惠碼的選單等 api.md 第 7 節寫好 max 再加
export const PlanTierSchema = z.enum(['free', 'lite', 'pro', 'max']);
export type PlanTier = z.infer<typeof PlanTierSchema>;

/** 方案是哪來的（api.md 第 2 節 `plan_source`）。beta 是 beta 期間的 beta 測試者，比照深度（「通用約定」的「Beta 期間」） */
export const PlanSourceSchema = z.enum(['subscription', 'perk', 'beta', 'free']);
export type PlanSource = z.infer<typeof PlanSourceSchema>;

/** 優惠碼送的方案：空字串 = 這組碼只送點數 */
export const PromoPlanTierSchema = z.enum(['', 'lite', 'pro', 'max']);

export const FeedbackStatusSchema = z.enum(['pending', 'accepted_bug', 'accepted_suggestion', 'rejected']);
export type FeedbackStatus = z.infer<typeof FeedbackStatusSchema>;

/**
 * 處理狀況（api.md 第 8 節「處理狀況與沒有綁定的回報者」，Flowsker #61）：處理到哪了，跟 status（採不採計、決定分數）分開。
 * 採計的 bug 可能還沒修，不採計的建議也可能照樣做了
 */
export const FeedbackProgressSchema = z.enum(['open', 'in_progress', 'done', 'wont_do']);
export type FeedbackProgress = z.infer<typeof FeedbackProgressSchema>;

/** 修在哪一版：英數開頭，只能有英數、點、加號、減號，最多 20 字（後端同一條規則，前端先擋） */
export const FIXED_IN_PATTERN = /^[A-Z0-9][A-Z0-9.+-]{0,19}$/i;

/** 沒綁定的回報者名稱，規則比照暱稱：1～20 字、不能有換行與控制字元（含零寬字元）、不能用「白老鼠」「拓荒者」開頭 */
export const REPORTER_NAME_MAX = 20;
export function reporterNameProblem(name: string): string {
    const trimmed = name.trim();
    if (!trimmed) return '名稱是空的';
    if ([...trimmed].length > REPORTER_NAME_MAX) return `名稱最多 ${REPORTER_NAME_MAX} 字`;
    if (/\p{C}/u.test(trimmed)) return '名稱不能有換行或看不見的字元';
    // 「白老鼠 #編號」「拓荒者 #編號」是 App 給沒設暱稱的人的名字（beta 測試者／正式版新裝置，後端 #750），
    // 用它開頭會跟排行榜上的人混在一起
    for (const prefix of ['白老鼠', '拓荒者']) {
        if (trimmed.startsWith(prefix)) return `名稱不能用「${prefix}」開頭`;
    }
    return '';
}

/** crash 是 App 當掉後自動產生、使用者按了才送的（溝通板 #39） */
export const FeedbackReportKindSchema = z.enum(['bug', 'suggestion', 'crash']);

/** 提示，不是判決；也不會擋任何請求。每一種都有正當的解釋（api.md 第 8 節，舊板溝通板 #47） */
export const UsageFlagSchema = z.enum(['heavy_today', 'burst', 'new_and_heavy', 'many_rejected']);
export type UsageFlag = z.infer<typeof UsageFlagSchema>;

/** 大頭貼（api.md 第 13 節）。upload 的 url 是相對路徑，而且要帶**裝置的** API key 才拿得到 */
export const AvatarSchema = z.object({
    kind: z.enum(['preset', 'upload', 'google']),
    preset: z.string().nullable(),
    url: z.string().nullable()
});
export type Avatar = z.infer<typeof AvatarSchema>;

/** 分布：平均與百分位數 */
export const DistSchema = z.object({ avg: z.number(), p50: z.number(), p90: z.number(), p95: z.number(), max: z.number() });
export type Dist = z.infer<typeof DistSchema>;

/** Go 的 nil slice 會送 null */
const nullableList = <T extends z.ZodType>(item: T) => z.array(item).nullish().transform(list => list ?? []);
/** Go 的 nil map 會送 null */
const nullableRecord = <T extends z.ZodType>(value: T) => z.record(z.string(), value).nullish().transform(record => record ?? {});

// #endregion

// #region [P] 裝置

/** 後台看到的一台裝置（api.md 第 8 節「裝置物件」） */
export const AdminDeviceSchema = z.object({
    id: z.number().int(),
    planTier: PlanTierSchema,
    tokens: z.number().int(),
    betaTesterSince: z.string().nullable(),
    linked: z.boolean(),
    email: z.string().nullable(),
    subscriptionExpiresAt: z.string().nullable(),
    frozen: z.boolean(),
    frozenAt: z.string().nullable(),
    createdAt: z.string(),
    updatedAt: z.string(),
    lastAiAt: z.string().nullable(),
    aiCalls30d: z.number().int(),
    nickname: z.string().nullable(),
    /** 使用者用徽章組出來的稱號，會顯示在**別人的**排行榜上（新板溝通板 #48） */
    title: z.string().nullable(),
    /** 排行榜上顯示的名字：暱稱，或「白老鼠 #編號」 */
    displayName: z.string(),
    /** 採計的件數，**已經含** bonus（後台手動加的） */
    bugs: z.number().int(),
    suggestions: z.number().int(),
    bonusBugs: z.number().int(),
    bonusSuggestions: z.number().int(),
    ironAchievedOn: z.string().nullable(),
    avatar: AvatarSchema.nullable(),
    /** 管理員替這台記的備註（#0070）：只有後台看得到。沒有是空字串 */
    adminNote: z.string(),
    /** 測試／開發用（#0074、#0086）：不進用量、排行榜、獎勵、投票的統計，用量算在開發成本。任何裝置都能在後台標 */
    isTest: z.boolean(),
    /** API 控制台建的（#0086）：只有它能重發 key，也不能取消測試標記。控制台找自己的裝置看這個，不看 isTest */
    isConsole: z.boolean(),
    /** 最後一次帶的 App 版本（#0076）；0.6.7 以前的 App 不帶，是空字串／0 */
    appVersion: z.string(),
    appBuild: z.number().int(),
    /** 最後一次帶 key 來的時間，最多差一小時；從沒來過是 null */
    lastSeenAt: z.string().nullable(),
    /** 最後一次打開 App（打卡）的日子，台灣時間 YYYY-MM-DD（#0081）；比 lastAiAt 準，只記帳不用 AI 的人也有 */
    lastCheckinDay: z.string().nullable(),
    // #region [P] 付款（api.md 第 8 節「裝置物件」，Flowsker #568）
    /** Play 訂閱的狀態（第 7.3 節）；沒從 Play 訂過是 null。不寫成列舉：Google 多一種狀態時整頁不該壞 */
    subscriptionState: z.string().nullable(),
    autoRenewing: z.boolean().nullable(),
    /** monthly／yearly；沒從 Play 訂過、或 000021 以前訂的是 null */
    subscriptionBasePlan: z.string().nullable(),
    subscriptionInTrial: z.boolean().nullable(),
    /** 贊助過（不算退款的） */
    supporter: z.boolean(),
    /** 不算退款的贊助筆數 */
    donations: z.number().int(),
    /** 買過哪幾階（去重、照級距由低到高、不算退款） */
    donatedTiers: z.array(z.string()),
    // #endregion
    /** 最長連續打開 App 幾天（第 20 節）。舊後端沒有這個欄位是 null，要自己讀打卡 */
    bestStreak: z.number().int().nullable(),
    /** App 上傳的已解鎖徽章（第 28 節）。沒上傳過是兩個空陣列；等級是 App 算的，只拿來看 */
    badges: z.object({
        badges: z.array(z.object({ id: z.string(), tier: z.string(), unlockedOn: z.string() })),
        memorials: z.array(z.object({ id: z.string(), unlockedOn: z.string() }))
    })
});
export type AdminDevice = z.infer<typeof AdminDeviceSchema>;

/** 備註上限（後端照字元數算） */
export const ADMIN_NOTE_MAX = 500;

const AdminDeviceRawSchema = z.object({
    id: z.number(),
    plan_tier: PlanTierSchema,
    tokens: z.number(),
    beta_tester_since: z.string().nullable(),
    linked: z.boolean(),
    email: z.string().nullish(),
    subscription_expires_at: z.string().nullish(),
    frozen: z.boolean(),
    frozen_at: z.string().nullish(),
    created_at: z.string(),
    updated_at: z.string(),
    last_ai_at: z.string().nullish(),
    ai_calls_30d: z.number(),
    nickname: z.string().nullish(),
    title: z.string().nullish(),
    display_name: z.string(),
    bugs: z.number(),
    suggestions: z.number(),
    bonus_bugs: z.number(),
    bonus_suggestions: z.number(),
    iron_achieved_on: z.string().nullish(),
    avatar: AvatarSchema.nullish(),
    // 2026-09-29 部署以前的後端沒有這兩個欄位
    admin_note: z.string().nullish(),
    is_test: z.boolean().nullish(),
    // 2026-10-03 部署以前的後端沒有（#0086）
    is_console: z.boolean().nullish(),
    // 2026-10-02 部署以前的後端沒有這四個欄位（#0076、#0081）
    app_version: z.string().nullish(),
    app_build: z.number().nullish(),
    last_seen_at: z.string().nullish(),
    last_checkin_day: z.string().nullish(),
    // 2026-11-05 部署以前的後端沒有這些（Flowsker #568）；subscription_state／auto_renewing 更早就有，但後台以前沒接
    subscription_state: z.string().nullish(),
    auto_renewing: z.boolean().nullish(),
    subscription_base_plan: z.string().nullish(),
    subscription_in_trial: z.boolean().nullish(),
    supporter: z.boolean().nullish(),
    donations: z.number().nullish(),
    donated_tiers: z.array(z.string()).nullish(),
    best_streak: z.number().nullish(),
    badges: z.object({
        badges: nullableList(z.object({ id: z.string(), tier: z.string(), unlocked_on: z.string() })),
        memorials: nullableList(z.object({ id: z.string(), unlocked_on: z.string() }))
    }).nullish()
});

export const AdminDeviceParser = AdminDeviceRawSchema
    .transform(data => ({
        ...data,
        email: data.email ?? null,
        subscription_expires_at: data.subscription_expires_at ?? null,
        frozen_at: data.frozen_at ?? null,
        last_ai_at: data.last_ai_at ?? null,
        nickname: data.nickname ?? null,
        title: data.title ?? null,
        iron_achieved_on: data.iron_achieved_on ?? null,
        avatar: data.avatar ?? null,
        admin_note: data.admin_note ?? '',
        is_test: data.is_test ?? false,
        is_console: data.is_console ?? false,
        app_version: data.app_version ?? '',
        app_build: data.app_build ?? 0,
        last_seen_at: data.last_seen_at ?? null,
        last_checkin_day: data.last_checkin_day ?? null,
        subscription_state: data.subscription_state ?? null,
        auto_renewing: data.auto_renewing ?? null,
        subscription_base_plan: data.subscription_base_plan ?? null,
        subscription_in_trial: data.subscription_in_trial ?? null,
        supporter: data.supporter ?? false,
        donations: data.donations ?? 0,
        donated_tiers: data.donated_tiers ?? [],
        best_streak: data.best_streak ?? null,
        badges: data.badges ?? { badges: [], memorials: [] }
    }))
    .transform(snakeToCamel)
    .pipe(AdminDeviceSchema);

/** 「免費用某個方案多久」的一筆權益（api.md 第 14 節，後端 perks.View） */
export const PerkSchema = z.object({
    id: z.number().int(),
    title: z.string(),
    // frontier 是拓荒季的賞金（api.md 29.5）、coins 是用金幣買的方案（30.4）；第 14 節的列舉還沒寫上它們，後端 models/perk.go 已經會發。
    // 少一個，買過的那台裝置頁就整頁格式不符
    source: z.enum(['beta-rank', 'beta-iron', 'promo', 'referral', 'admin', 'frontier', 'coins']),
    planTier: PlanTierSchema,
    months: z.number().int(),
    days: z.number().int(),
    status: z.enum(['waiting_launch', 'scheduled', 'active', 'ended', 'revoked']),
    startsOn: z.string().nullable(),
    endsOn: z.string().nullable()
});
export type Perk = z.infer<typeof PerkSchema>;

const PerkParser = z
    .object({
        id: z.number(),
        title: z.string(),
        source: PerkSchema.shape.source,
        plan_tier: PlanTierSchema,
        months: z.number(),
        days: z.number(),
        status: PerkSchema.shape.status,
        starts_on: z.string().nullish(),
        ends_on: z.string().nullish()
    })
    .transform(data => ({ ...data, starts_on: data.starts_on ?? null, ends_on: data.ends_on ?? null }))
    .transform(snakeToCamel)
    .pipe(PerkSchema);

export const AuditEntrySchema = z.object({
    actor: z.string(),
    action: z.string(),
    before: z.record(z.string(), z.unknown()),
    after: z.record(z.string(), z.unknown()),
    createdAt: z.string()
});
export type AuditEntry = z.infer<typeof AuditEntrySchema>;

const AuditEntryParser = z
    .object({
        actor: z.string(),
        action: z.string(),
        before: z.record(z.string(), z.unknown()).nullish(),
        after: z.record(z.string(), z.unknown()).nullish(),
        created_at: z.string()
    })
    // before／after 是紀錄當下的原始值，裡面的 key 不轉
    .transform(data => ({ actor: data.actor, action: data.action, before: data.before ?? {}, after: data.after ?? {}, createdAt: data.created_at }))
    .pipe(AuditEntrySchema);

// #region [P] 列出裝置 GET /v1/admin/devices、POST /v1/admin/devices/search

export const GetDeviceListParser = z
    .object({
        devices: nullableList(AdminDeviceParser),
        total: z.number(),
        page: z.number(),
        per_page: z.number()
    })
    .transform(data => ({ devices: data.devices, total: data.total, page: data.page, perPage: data.per_page }));

export type DeviceList = z.output<typeof GetDeviceListParser>;
export type GetDeviceListOutput = z.input<typeof GetDeviceListParser>;

// #endregion

// #region [P] 裝置詳情 GET /v1/admin/devices/:id

/** 一筆贊助（api.md 第 8 節，Flowsker #568）。orderId 拿去 Play Console 的「訂單管理」對照、退款 */
export const DonationRecordSchema = z.object({
    productId: z.string(),
    orderId: z.string(),
    createdAt: z.string(),
    refundedAt: z.string().nullable()
});
export type DonationRecord = z.infer<typeof DonationRecordSchema>;

const DonationRecordParser = z
    .object({ product_id: z.string(), order_id: z.string(), created_at: z.string(), refunded_at: z.string().nullish() })
    .transform(data => ({ ...data, refunded_at: data.refunded_at ?? null }))
    .transform(snakeToCamel)
    .pipe(DonationRecordSchema);

export const GetDeviceDetailParser = z
    .object({
        device: AdminDeviceParser,
        audit: nullableList(AuditEntryParser),
        perks: nullableList(PerkParser),
        /** 現在實際的方案：訂閱、使用中的權益、beta 測試者取高的 */
        plan: z.object({ plan_tier: PlanTierSchema, plan_source: PlanSourceSchema }).nullish(),
        /** 邀請的狀態計數，沒有的狀態不會出現 */
        referrals: nullableRecord(z.number()),
        referral_code: z.string().nullish(),
        /** 這台全部的贊助，含退款的，新的在前（Flowsker #568）。舊後端沒有這個欄位 */
        donation_records: nullableList(DonationRecordParser)
    })
    .transform(data => ({
        device: data.device,
        donationRecords: data.donation_records,
        audit: data.audit,
        perks: data.perks,
        plan: data.plan ? { planTier: data.plan.plan_tier, planSource: data.plan.plan_source } : null,
        referrals: { pending: data.referrals.pending ?? 0, qualified: data.referrals.qualified ?? 0 },
        referralCode: data.referral_code ?? null
    }));

export type DeviceDetail = z.output<typeof GetDeviceDetailParser>;
export type GetDeviceDetailOutput = z.input<typeof GetDeviceDetailParser>;

// #endregion

// #region [P] 修改裝置 PATCH /v1/admin/devices/:id、清除身分 POST /v1/admin/devices/:id/erase-identity

export const UpdateDeviceFormSchema = z.object({
    tokens: z.number().int(),
    tokensDelta: z.number().int(),
    planTier: PlanTierSchema,
    betaTesterSince: z.string().nullable(),
    frozen: z.boolean(),
    /** 後台手動加的件數（寄信來的回報），0～1,000 */
    bonusBugs: z.number().int(),
    bonusSuggestions: z.number().int(),
    /** **只能給 null**：清掉不當的暱稱。清掉的暱稱會留在操作紀錄裡 */
    nickname: z.null(),
    /** 手動修正鐵人（打卡沒記到），或 null 取消 */
    ironAchievedOn: z.string().nullable(),
    /** **只能給 null**：清掉不當的大頭貼，不能替使用者換 */
    avatar: z.null(),
    /** **只能給 null**：清掉不當的稱號。操作紀錄會留下被清掉的字 */
    title: z.null(),
    /** 管理員備註。空字串是清掉（不收 null）。操作紀錄不記內容，改錯了救不回來 */
    adminNote: z.string(),
    /** 標成／取消測試／開發用（#0086）。標了就不進一般統計、從排行榜消失；控制台建的不能取消（409） */
    isTest: z.boolean()
}).partial();

export const UpdateDevicePayload = UpdateDeviceFormSchema.transform(camelToSnake);
export const UpdateDeviceParser = z.object({ device: AdminDeviceParser }).transform(data => data.device);

/**
 * 清除身分的回應（api.md 第 8 節 erase-identity，2026-11-19）。subscription_cancel_failed 是 true 時清除照樣完成，
 * 只是後端沒能向 Google 取消續扣，要轉告使用者自己取消。舊的後端沒有這個欄位，當成 false
 */
export const EraseIdentityParser = z
    .object({ device: AdminDeviceParser, subscription_cancel_failed: z.boolean().nullish() })
    .transform(data => ({ device: data.device, subscriptionCancelFailed: data.subscription_cancel_failed ?? false }));
export type EraseIdentityResult = z.output<typeof EraseIdentityParser>;

/** 建立測試裝置、重發測試裝置的 key（#0074）：key 只有這一次看得到 */
export const TestDeviceKeyParser = z
    .object({ api_key: z.string().min(1), device: AdminDeviceParser })
    .transform(data => ({ apiKey: data.api_key, device: data.device }));
export type TestDeviceKey = z.infer<typeof TestDeviceKeyParser>;

export type UpdateDeviceInput = z.input<typeof UpdateDevicePayload>;

// #endregion

// #endregion

// #region [P] 用量

const DeviceUsageRawSchema = z.object({
    device_id: z.number(),
    name: z.string(),
    plan_tier: z.string(),
    tokens: z.number(),
    linked: z.boolean(),
    frozen: z.boolean(),
    frozen_at: z.string().nullish(),
    device_created_at: z.string(),
    /** 真的打了 Gemini 的次數；被額度或每日上限擋下來的算在 failed */
    requests: z.number(),
    today: z.number(),
    /** 模型判定「這不是可以記帳的東西」 */
    rejected: z.number(),
    failed: z.number(),
    peak_hour: z.number(),
    /** 台灣時間的那一個小時，例如 2026-09-20 14:00 */
    peak_hour_at: z.string(),
    active_days: z.number(),
    /** beta 期間是「原本會扣的」，實際沒扣 */
    quota_points: z.number(),
    /** 用價目表估的，不是 Google 的實際帳單 */
    cost_usd: z.number(),
    by_feature: z.record(z.string(), z.number()).nullish(),
    first_at: z.string(),
    last_at: z.string(),
    flags: z.array(UsageFlagSchema).nullish()
});

/** 一台裝置的用量加上它的身分與狀態（後台「用量異常」頁） */
export const DeviceUsageParser = DeviceUsageRawSchema
    // by_feature 的 key 是功能名稱，原樣保留：snakeToCamel 會把名稱裡的底線也轉掉
    .transform(({ by_feature: byFeature, ...data }) => ({
        ...snakeToCamel({ ...data, frozen_at: data.frozen_at ?? null, flags: data.flags ?? [] }),
        byFeature: byFeature ?? {}
    }));

export type DeviceUsage = z.output<typeof DeviceUsageParser>;

// #region [P] 逐台用量 GET /v1/admin/usage/devices

export const GetUsageByDeviceParser = z.object({
    from: z.string(),
    to: z.string(),
    days: z.number(),
    devices: nullableList(DeviceUsageParser)
});

export type UsageByDevice = z.output<typeof GetUsageByDeviceParser>;

// #endregion

const DayFeatureParser = z
    .object({ requests: z.number(), ok: z.number(), rejected: z.number(), failed: z.number(), cost_usd: z.number() })
    .transform(snakeToCamel);

const FeatureStatsRawSchema = z.object({
    feature: z.string(),
    requests: z.number(),
    ok: z.number(),
    rejected: z.number(),
    failed: z.number(),
    quota_exceeded: z.number(),
    daily_limited: z.number(),
    quota_waived: z.number(),
    unique_devices: z.number(),
    quota_charged: z.number(),
    gemini_calls: z.number(),
    hedge_rate: z.number(),
    prompt_tokens_per_request: DistSchema,
    output_tokens_per_request: DistSchema,
    cost_usd_per_request: DistSchema,
    total_cost_usd: z.number(),
    latency_ms: DistSchema,
    cost_usd_per_quota_point: z.number()
});

// #region [P] 用量報表 GET /v1/admin/usage

const DayModelRawSchema = z.object({
    date: z.string(),
    model: z.string(),
    group: z.enum(['users', 'test']),
    calls: z.number(),
    canceled: z.number(),
    prompt_tokens: z.number(),
    output_tokens: z.number(),
    thoughts_tokens: z.number(),
    canceled_prompt_tokens_est: z.number(),
    cost_usd: z.number(),
    canceled_cost_est_usd: z.number()
});

/** 2026-11-27 以前的後端沒有 JEV 影子的欄位（Flowsker #918）：沒有就是沒問過，當成 0 */
const missingAsZero = z.number().nullish().transform(v => v ?? 0);

const TestUsageRawSchema = z.object({
    devices: z.number(),
    requests: z.number(),
    gemini_calls: z.number(),
    cost_usd: z.number(),
    canceled_cost_est_usd: z.number(),
    /** 測試裝置問 JEV 影子的次數與花費，不含在 cost_usd 裡（api.md 第 8 節，#918） */
    jev_calls: missingAsZero,
    jev_cost_usd: missingAsZero,
    models: nullableList(z.object({ model: z.string(), calls: z.number(), cost_usd: z.number() }).passthrough()),
    daily: nullableList(z.object({ date: z.string(), requests: z.number(), cost_usd: z.number(), canceled_cost_est_usd: z.number(), jev_cost_usd: missingAsZero }))
});

/** JEV 影子的一群來源：classify 是推播分類的影子（#918），notification_shadow 是規則擋掉的通知（#941） */
const JevSourceRawSchema = z.object({
    calls: z.number(),
    cache_hits: z.number(),
    p_yes_buckets: nullableList(z.number())
});

/**
 * 同一則分類 JEV 與 Gemini 兩票的比對（usage-analytics.md「JEV 影子」votes，#942）：JEV 以 P(是) ≥ 0.5 當「是」，
 * 含快取命中、照出現次數加權。both = agree + 兩種分歧
 */
const JevVotesRawSchema = z.object({
    both: z.number(),
    agree: z.number(),
    agree_rate: z.number(),
    jev_yes_gemini_no: z.number(),
    jev_no_gemini_yes: z.number()
});

/**
 * TypeSafe AI 的 JEV 影子（api.md 第 3 節「JEV 影子」、usage-analytics.md「JEV 影子」，#918）：不含測試裝置，
 * 任何 cost_usd 都不含它。late 是可能收了錢、拿不到 token 數的，估計值在 late_cost_est_usd、也不含在 cost_usd 裡
 */
const JevStatsRawSchema = z.object({
    model: z.string(),
    input_price_per_million_usd: z.number(),
    calls: z.number(),
    ok: z.number(),
    errors: z.number(),
    late: z.number(),
    input_tokens: z.number(),
    cost_usd: z.number(),
    late_cost_est_usd: z.number(),
    latency_ms: DistSchema,
    /** P(是) 落在 [0,0.1)…[0.9,1] 各幾次，固定十格。2026-12-01 起只放推播分類那群（含快取命中），規則擋掉的在 by_source */
    p_yes_buckets: nullableList(z.number()),
    // 以下 2026-12-01 起才有（#942、#943）。舊後端整個不送，轉成 null 讓畫面分得出「還不會算」與「算了是 0」
    /** 快取命中、沒問 JEV 的次數，不算進 calls 與花費；rate = cache_hits / (cache_hits + calls) */
    cache_hits: z.number().nullish().transform(v => v ?? null),
    cache_hit_rate: z.number().nullish().transform(v => v ?? null),
    /** 兩群的分布門檻要各自看，不能加總 */
    by_source: z.object({ classify: JevSourceRawSchema, notification_shadow: JevSourceRawSchema }).nullish().transform(v => v ?? null),
    votes: JevVotesRawSchema.nullish().transform(v => v ?? null)
});

const EMPTY_TEST_USAGE: z.input<typeof TestUsageRawSchema> = { devices: 0, requests: 0, gemini_calls: 0, cost_usd: 0, canceled_cost_est_usd: 0, jev_calls: 0, jev_cost_usd: 0, models: [], daily: [] };

export const GetUsageReportParser = z
    .object({
        from: z.string(),
        to: z.string(),
        features: nullableList(FeatureStatsRawSchema),
        /** 逐日（台灣時間）。沒有請求的日子不會出現，畫圖的那側自己補 0 */
        daily: nullableList(z.object({
            date: z.string(),
            requests: z.number(),
            ok: z.number(),
            rejected: z.number(),
            /** 含額度不足與撞到每日上限 */
            failed: z.number(),
            unique_devices: z.number(),
            cost_usd: z.number(),
            /** 這天被取消的加問估計的成本，不含在 cost_usd 裡（#0085；10-03 以前的後端沒有） */
            canceled_cost_est_usd: z.number().nullish().transform(v => v ?? 0),
            /** 這天的 JEV 影子，cost_usd 不含它（#918） */
            jev_calls: missingAsZero,
            jev_input_tokens: missingAsZero,
            jev_cost_usd: missingAsZero,
            features: nullableRecord(DayFeatureParser)
        // features 的 key 是功能名稱，原樣保留
        }).transform(({ features, ...day }) => ({ ...snakeToCamel(day), features }))),
        devices: z.object({
            active_devices: z.number(),
            requests_per_device: DistSchema,
            cost_usd_per_device: DistSchema,
            quota_charged_per_device: DistSchema,
            devices_hit_quota: z.number(),
            devices_hit_daily_limit: z.number()
        }),
        models: nullableList(z.object({
            model: z.string(),
            calls: z.number(),
            ok: z.number(),
            errors: z.number(),
            canceled: z.number(),
            prompt_tokens: z.number(),
            output_tokens: z.number(),
            thoughts_tokens: z.number(),
            cost_usd: z.number(),
            price_known: z.boolean(),
            canceled_prompt_tokens_est: z.number().nullish().transform(v => v ?? 0),
            canceled_cost_est_usd: z.number().nullish().transform(v => v ?? 0)
        })),
        /** 被取消的加問估計的成本（一般使用者；上面的成本都不含它）。同一題贏的那次的輸入 token × 被取消那個模型的價（#0085） */
        canceled_cost_est_usd: z.number().nullish().transform(v => v ?? 0),
        /** 每天 × 模型 × 群（users／test）的 token 與成本，含測試裝置：兩群加起來是後端看得到的全部（#0085） */
        daily_models: nullableList(DayModelRawSchema),
        /** 測試／開發用裝置的用量＝開發成本（#0086）。不混進其他任何數字 */
        // 先補空值再解析：補的是輸入型別，交給 schema 轉，jev_* 這些會轉換的欄位輸出才是 number（直接回空值會讓型別漏出 null）
        test: z.preprocess(v => v ?? EMPTY_TEST_USAGE, TestUsageRawSchema),
        /** 舊後端沒有這一塊是 null：畫面分得出「後端還不會算」與「開關沒開、一次都沒問」（calls 是 0） */
        jev: JevStatsRawSchema.nullish().transform(v => v ?? null),
        /** 估算用的價目表（模型 → 每一百萬 token 的美元）：拿來從帳單反推匯率（#0084 對帳） */
        prices_used: nullableRecord(z.object({ input_per_million_usd: z.number(), output_per_million_usd: z.number() })),
        notes: nullableList(z.string())
    })
    // daily 已經轉好（裡面有要保留原樣的 key），其他照常轉駝峰
    .transform(({ daily, ...report }) => ({ ...snakeToCamel(report), daily }));

export type UsageReport = z.output<typeof GetUsageReportParser>;
export type FeatureStats = UsageReport['features'][number];
export type UsageDay = UsageReport['daily'][number];
export type DayModel = UsageReport['dailyModels'][number];
export type JevStats = NonNullable<UsageReport['jev']>;
export type JevVotes = NonNullable<JevStats['votes']>;
export type JevSource = NonNullable<JevStats['bySource']>['classify'];

// #endregion

// #endregion

// #region [P] 拓荒季的賞金（api.md 29.5）：回報物件與發賞金的回應共用

export const FrontierBountySchema = z.object({
    id: z.number().int(),
    feedbackId: z.number().int(),
    /** 沒綁 App 的回報者是 0（只署名、沒有權益） */
    deviceId: z.number().int(),
    territoryId: z.number().int().nullable(),
    /** 這則是那塊領地哪個成員（哪種通知）的樣本（#839），沒記是 null */
    memberId: z.number().int().nullable(),
    /** 只署名沒發天數的是 null */
    perkId: z.number().int().nullable(),
    days: z.number().int(),
    createdBy: z.string(),
    createdAt: z.string()
});
export type FrontierBounty = z.infer<typeof FrontierBountySchema>;

const FrontierBountyRawSchema = z
    .object({
        id: z.number(),
        feedback_id: z.number(),
        device_id: z.number(),
        territory_id: z.number().nullish(),
        member_id: z.number().nullish(),
        perk_id: z.number().nullish(),
        days: z.number(),
        created_by: z.string(),
        created_at: z.string()
    })
    .transform(data => ({ ...data, territory_id: data.territory_id ?? null, member_id: data.member_id ?? null, perk_id: data.perk_id ?? null }))
    .transform(snakeToCamel)
    .pipe(FrontierBountySchema);

// #endregion

// #region [P] 審回報（api.md 第 8 節「審回報」）

/** 回報從哪來：app 是 App 送的；line／email 是後台替使用者建的（#0068） */
export const FeedbackSourceSchema = z.enum(['app', 'line', 'email']);
export type FeedbackSource = z.infer<typeof FeedbackSourceSchema>;

export const FeedbackReportSchema = z.object({
    id: z.number().int(),
    /** 沒綁定裝置的回報者是 0，這時 deviceName 就是 reporterName */
    deviceId: z.number().int(),
    deviceName: z.string(),
    /** 沒綁定裝置的回報者（LINE 上沒裝 App 的人）；有綁定是 null */
    reporterName: z.string().nullable(),
    progress: FeedbackProgressSchema,
    fixedIn: z.string().nullable(),
    kind: FeedbackReportKindSchema,
    source: FeedbackSourceSchema,
    status: FeedbackStatusSchema,
    description: z.string(),
    appVersion: z.string(),
    deviceModel: z.string(),
    androidVersion: z.string(),
    /** 截圖的 position，拿去組截圖網址 */
    screenshots: z.array(z.number().int()),
    reviewedBy: z.string().nullable(),
    reviewedAt: z.string().nullable(),
    /** 有值 = 內容已清除（描述是空的、沒有截圖） */
    contentPurgedAt: z.string().nullable(),
    createdAt: z.string(),
    issueId: z.number().int().nullable(),
    /** 最新一則送達的訊息是回報者寫的，開發者還沒回（Flowsker #600）。寄信中、寄失敗的不算回過 */
    awaitingReply: z.boolean(),
    /** missed_notification＝「回報漏抓的通知」，一般回報是 null（api.md 29.6）。後端只存認得的主題，這裡照收字串 */
    topic: z.string().nullable(),
    /** 發過的拓荒季賞金，沒發過是 null（api.md 29.5）。一則回報只能發一次 */
    bounty: FrontierBountySchema.nullable(),
    /** 只有單則才有，可能 32 KB */
    log: z.string().optional()
});
export type FeedbackReport = z.infer<typeof FeedbackReportSchema>;

const FeedbackReportParser = z
    .object({
        id: z.number(),
        device_id: z.number(),
        device_name: z.string(),
        kind: FeedbackReportKindSchema,
        // 2026-09-29 以前的後端沒有這個欄位，那時只有 App 送的
        source: FeedbackSourceSchema.nullish(),
        status: FeedbackStatusSchema,
        description: z.string(),
        log: z.string().nullish(),
        app_version: z.string(),
        device_model: z.string(),
        android_version: z.string(),
        screenshots: z.array(z.number()).nullish(),
        issue_id: z.number().nullish(),
        // 這三個 2026-10-14 起才有（Flowsker #61）；舊後端當成「還沒處理、有綁定」
        progress: FeedbackProgressSchema.nullish(),
        fixed_in: z.string().nullish(),
        reporter_name: z.string().nullish(),
        reviewed_by: z.string().nullish(),
        reviewed_at: z.string().nullish(),
        content_purged_at: z.string().nullish(),
        created_at: z.string(),
        // 2026-11-08 起才有（Flowsker #600）；舊後端沒有訊息，當成沒有等著回的
        awaiting_reply: z.boolean().nullish(),
        // 2026-11-17 起才有（Flowsker #705）
        topic: z.string().nullish(),
        bounty: FrontierBountyRawSchema.nullish()
    })
    .transform(({ log, ...data }) => ({
        ...data,
        ...(log == null ? {} : { log }),
        source: data.source ?? 'app',
        screenshots: data.screenshots ?? [],
        issue_id: data.issue_id ?? null,
        progress: data.progress ?? 'open',
        fixed_in: data.fixed_in || null,
        reporter_name: data.reporter_name || null,
        reviewed_by: data.reviewed_by ?? null,
        reviewed_at: data.reviewed_at ?? null,
        content_purged_at: data.content_purged_at ?? null,
        awaiting_reply: data.awaiting_reply ?? false,
        topic: data.topic || null,
        bounty: data.bounty ?? null
    }))
    .transform(snakeToCamel)
    .pipe(FeedbackReportSchema);

// #region [P] 列出回報 GET /v1/admin/feedback

export const GetFeedbackListParser = z
    .object({ reports: nullableList(FeedbackReportParser), total: z.number(), page: z.number(), per_page: z.number() })
    .transform(data => ({ reports: data.reports, total: data.total, page: data.page, perPage: data.per_page }));

export type FeedbackList = z.output<typeof GetFeedbackListParser>;

// #endregion

// #region [P] 單則回報 GET、審一則 PATCH /v1/admin/feedback/:id

export const GetFeedbackParser = z.object({ report: FeedbackReportParser }).transform(data => data.report);

/** 都選填、至少給一個。fixedIn 給 null 是清掉；deviceId 與 reporterName 擇一（改綁到裝置／改成沒有綁定，只有 LINE／信件建的能改） */
export const ReviewFeedbackPayload = z
    .object({
        status: FeedbackStatusSchema,
        issueId: z.number().int().nullable(),
        progress: FeedbackProgressSchema,
        fixedIn: z.string().nullable(),
        deviceId: z.number().int().positive(),
        reporterName: z.string(),
        /** 採計成懸賞（#855、#871）：null 是取消懸賞。組法與會被後端擋的組合在 frontier.ts 的 reviewBody */
        territoryId: z.number().int().positive().nullable(),
        /** 要跟 territoryId 一起給；null 是清掉成員 */
        memberId: z.number().int().positive().nullable()
    })
    .partial()
    .transform(camelToSnake);

export type ReviewFeedbackInput = z.input<typeof ReviewFeedbackPayload>;

// #endregion

// #region [P] 批次審 POST /v1/admin/feedback/batch

/**
 * `reportIds` 與 `deviceId` 擇一（溝通板 #0053）。勾選的可以改採計、處理狀況或兩個一起（Flowsker #61），fixedIn 要跟 progress 一起給；
 * 依裝置的只搭 status（「那台還在待審的」是審核的概念）
 */
export const BatchReviewFeedbackPayload = z
    .union([
        z.object({
            reportIds: z.array(z.number().int()).min(1),
            status: FeedbackStatusSchema.optional(),
            progress: FeedbackProgressSchema.optional(),
            fixedIn: z.string().nullable().optional()
        }).refine(body => body.status !== undefined || body.progress !== undefined, '採計與處理狀況至少要改一個'),
        z.object({ deviceId: z.number().int(), status: FeedbackStatusSchema })
    ])
    .transform(camelToSnake);

export const BatchReviewFeedbackParser = z.object({ updated: z.number() });

export type BatchReviewFeedbackInput = z.input<typeof BatchReviewFeedbackPayload>;

// #endregion

// #region [P] 統計 GET /v1/admin/feedback/stats

export const GetFeedbackStatsParser = z
    .object({
        total: z.number(),
        by_status: nullableRecord(z.number()),
        by_kind: nullableRecord(z.number()),
        per_day: nullableList(z.object({ date: z.string(), count: z.number() })),
        participants: z.number(),
        /** 採計了、還沒歸到任何問題的件數，也就是合併的待辦數量 */
        accepted_without_issue: z.number(),
        // 下面三個 2026-10-14 起才有（Flowsker #61）
        by_progress: nullableRecord(z.number()).optional(),
        /** 採計了、還沒處理的件數：修 bug、做建議的待辦 */
        accepted_open: z.number().optional(),
        /** 沒綁定裝置的回報者有幾位（同名算一個）；participants 不含他們 */
        unbound_reporters: z.number().optional(),
        /** 等你回的件數（Flowsker #616），含測試裝置，跟 status=all&awaiting_reply=true 的 total 一致 */
        awaiting_reply: z.number().optional()
    })
    // by_status 的 key 是狀態值（accepted_bug），不能轉駝峰：手動搬欄位
    .transform(data => ({
        total: data.total,
        byStatus: data.by_status,
        byKind: data.by_kind,
        perDay: data.per_day,
        participants: data.participants,
        acceptedWithoutIssue: data.accepted_without_issue,
        byProgress: data.by_progress ?? {},
        acceptedOpen: data.accepted_open ?? null,
        unboundReporters: data.unbound_reporters ?? 0,
        // 舊後端（#616 以前）沒有這個數字：當成沒有等著回的，紅點不亮
        awaitingReply: data.awaiting_reply ?? 0
    }));

// #endregion

// #region [P] 沒綁定的回報者 GET /v1/admin/feedback/reporters（Flowsker #61）

export const FeedbackReporterSchema = z.object({
    name: z.string(),
    /** 他的回報數（含還沒審、不採計的） */
    reports: z.number().int(),
    /** 其中採計的；至少一則就會出現在 App 的「特別感謝」 */
    accepted: z.number().int(),
    lastAt: z.string()
});
export type FeedbackReporter = z.infer<typeof FeedbackReporterSchema>;

/** 最近有回報的在前 */
export const GetFeedbackReportersParser = z
    .object({ reporters: nullableList(z.object({ name: z.string(), reports: z.number(), accepted: z.number(), last_at: z.string() })) })
    .transform(data => data.reporters.map(snakeToCamel))
    .pipe(z.array(FeedbackReporterSchema));

export type FeedbackStats = z.output<typeof GetFeedbackStatsParser>;

// #endregion

// #region [P] 回報的來往訊息 /v1/admin/feedback/:id/messages、寄信 /v1/admin/feedback/:id/emails（api.md 第 8 節，Flowsker #600、#456、#457）

/** 後端的上限，前端先擋；都照字元數算（Go 的 rune）。App 內回覆跟寄信同一個上限：同一段回覆可能先在 App 回、再改寄信 */
export const FEEDBACK_MESSAGE_BODY_MAX = 5_000;
export const FEEDBACK_EMAIL_SUBJECT_MAX = 120;

/** email：sending 多半是寄完之後記錄失敗，信可能已經寄出；app 的 out 一律 sent、in 一律 received */
export const FeedbackMessageStatusSchema = z.enum(['sending', 'sent', 'failed', 'received']);
export type FeedbackMessageStatus = z.infer<typeof FeedbackMessageStatusSchema>;
export const FeedbackChannelSchema = z.enum(['app', 'email']);
export type FeedbackChannel = z.infer<typeof FeedbackChannelSchema>;

export const FeedbackEmailSchema = z.object({
    id: z.number().int(),
    /** out 是後台寄出的，in 是對方回的 */
    direction: z.enum(['out', 'in']),
    /** in 是對方實際寄來的地址，可能不是他綁定的那個 */
    from: z.string(),
    to: z.string(),
    subject: z.string(),
    /** 純文字。in 是去掉引用舊信之後的，別人打的字，不用 v-html */
    body: z.string(),
    status: FeedbackMessageStatusSchema,
    actor: z.string().nullable(),
    /** 寄失敗的靠它重寄同一筆；對方回的信沒有。舊後端（#463 以前）不回，當成 null */
    draftId: z.string().nullable(),
    createdAt: z.string()
});
export type FeedbackEmail = z.infer<typeof FeedbackEmailSchema>;

const RawFeedbackEmail = z.object({
    id: z.number(),
    direction: z.string(),
    from: z.string(),
    to: z.string(),
    subject: z.string(),
    body: z.string(),
    status: z.string(),
    actor: z.string().nullish().transform(value => value ?? null),
    draft_id: z.string().nullish().transform(value => value ?? null),
    created_at: z.string()
});
const FeedbackEmailParser = RawFeedbackEmail.transform(snakeToCamel).pipe(FeedbackEmailSchema);

/** 舊的在前。canSend 是 false 時 cannotSendReason 寫原因；to 是會寄到的地址（裝置綁定的 Google email） */
export const GetFeedbackEmailsParser = z
    .object({
        emails: nullableList(RawFeedbackEmail),
        can_send: z.boolean(),
        to: z.string().nullish(),
        cannot_send_reason: z.string().nullish()
    })
    .transform(data => ({ ...data, to: data.to || null, cannot_send_reason: data.cannot_send_reason || null }))
    .transform(snakeToCamel)
    .pipe(z.object({
        emails: z.array(FeedbackEmailSchema),
        canSend: z.boolean(),
        to: z.string().nullable(),
        cannotSendReason: z.string().nullable()
    }));
export type FeedbackEmailThread = z.output<typeof GetFeedbackEmailsParser>;

/** subject 空字串由後端接主旨：第一封用預設的，之後接上一封加「Re: 」 */
export const SendFeedbackEmailPayload = z
    .object({ subject: z.string(), body: z.string(), draftId: z.string() })
    .transform(camelToSnake);
export type SendFeedbackEmailInput = z.input<typeof SendFeedbackEmailPayload>;

/** duplicate：這份草稿之前已經寄出，這次沒有再寄 */
export const SendFeedbackEmailParser = z.object({
    email: FeedbackEmailParser,
    duplicate: z.boolean().nullish().transform(value => value ?? false)
});

export const FeedbackMessageSchema = z.object({
    id: z.number().int(),
    channel: FeedbackChannelSchema,
    /** out 是開發者寫的，in 是回報者寫的 */
    direction: z.enum(['out', 'in']),
    /** 純文字，別人打的字，不用 v-html */
    body: z.string(),
    status: FeedbackMessageStatusSchema,
    actor: z.string().nullable(),
    draftId: z.string().nullable(),
    /** 回報者在 App 裡打開這則回報的時間，只有 out 會有值 */
    readAt: z.string().nullable(),
    createdAt: z.string(),
    /** 這三個只有 email 才有，app 是 null */
    from: z.string().nullable(),
    to: z.string().nullable(),
    subject: z.string().nullable()
});
export type FeedbackMessage = z.infer<typeof FeedbackMessageSchema>;

const RawFeedbackMessage = z
    .object({
        id: z.number(),
        channel: z.string(),
        direction: z.string(),
        body: z.string(),
        status: z.string(),
        actor: z.string().nullish(),
        draft_id: z.string().nullish(),
        read_at: z.string().nullish(),
        created_at: z.string(),
        from: z.string().nullish(),
        to: z.string().nullish(),
        subject: z.string().nullish()
    })
    // Go 的指標沒值送 null、也可能整個不送；空字串的地址當成沒有
    .transform(data => ({
        ...data,
        actor: data.actor ?? null,
        draft_id: data.draft_id ?? null,
        read_at: data.read_at ?? null,
        from: data.from || null,
        to: data.to || null,
        subject: data.subject ?? null
    }));
const FeedbackMessageParser = RawFeedbackMessage.transform(snakeToCamel).pipe(FeedbackMessageSchema);

/** App 與信件合在一起、舊的在前 */
export const GetFeedbackMessagesParser = z
    .object({
        messages: nullableList(FeedbackMessageParser),
        can_reply_in_app: z.boolean(),
        cannot_reply_in_app_reason: z.string().nullish()
    })
    .transform(data => ({ messages: data.messages, canReplyInApp: data.can_reply_in_app, cannotReplyInAppReason: data.cannot_reply_in_app_reason || null }));
export type FeedbackMessageThread = z.output<typeof GetFeedbackMessagesParser>;

/** 同一份草稿重送用同一個 draftId，後端看到就回 duplicate、不多一筆 */
export const SendFeedbackMessagePayload = z
    .object({ body: z.string(), draftId: z.string() })
    .transform(camelToSnake);
export type SendFeedbackMessageInput = z.input<typeof SendFeedbackMessagePayload>;

export const SendFeedbackMessageParser = z.object({
    message: FeedbackMessageParser,
    duplicate: z.boolean().nullish().transform(value => value ?? false)
});

// #endregion

// #region [P] 問題（合併回報）/v1/admin/feedback/issues

export const FeedbackIssueSchema = z.object({
    id: z.number().int(),
    title: z.string(),
    weight: z.number().int(),
    note: z.string(),
    createdBy: z.string(),
    createdAt: z.string(),
    /** 改問題的處理狀況會一併改掛在上面的回報（Flowsker #61） */
    progress: FeedbackProgressSchema,
    fixedIn: z.string().nullable(),
    /** 掛在這個問題上的回報數；剛建立的問題回應裡沒有，當 0 */
    reports: z.number().int(),
    /** 其中被採計的 */
    accepted: z.number().int()
});
export type FeedbackIssue = z.infer<typeof FeedbackIssueSchema>;

const FeedbackIssueParser = z
    .object({
        id: z.number(),
        title: z.string(),
        weight: z.number(),
        note: z.string(),
        created_by: z.string(),
        created_at: z.string(),
        progress: FeedbackProgressSchema.nullish(),
        fixed_in: z.string().nullish(),
        reports: z.number().optional(),
        accepted: z.number().optional()
    })
    .transform(data => ({ ...data, progress: data.progress ?? 'open', fixed_in: data.fixed_in || null, reports: data.reports ?? 0, accepted: data.accepted ?? 0 }))
    .transform(snakeToCamel)
    .pipe(FeedbackIssueSchema);

export const GetFeedbackIssueListParser = z.object({ issues: nullableList(FeedbackIssueParser) }).transform(data => data.issues);
export const CreateFeedbackIssueParser = z.object({ issue: FeedbackIssueParser }).transform(data => data.issue);

export const CreateFeedbackIssuePayload = z
    .object({ title: z.string(), weight: z.number().int(), note: z.string().optional(), reportIds: z.array(z.number().int()).optional() })
    .transform(camelToSnake);

/** 改 progress／fixedIn 會一併改掛在上面的全部回報，之後單則還能各自改 */
export const UpdateFeedbackIssuePayload = z
    .object({ title: z.string(), weight: z.number().int(), note: z.string(), progress: FeedbackProgressSchema, fixedIn: z.string().nullable() })
    .partial()
    .transform(camelToSnake);

/** reports_updated：跟著問題一起改了處理狀況的回報數（只改標題、權重時是 0） */
export const UpdateFeedbackIssueParser = z
    .object({ issue: FeedbackIssueParser, reports_updated: z.number().optional() })
    .transform(data => ({ issue: data.issue, reportsUpdated: data.reports_updated ?? 0 }));

export type CreateFeedbackIssueInput = z.input<typeof CreateFeedbackIssuePayload>;

// #region [P] 匯入 LINE 上的回報（api.md 第 8 節「匯入 LINE 上的回報」，溝通板 #0068）

/** 後端的上限，前端先擋 */
export const TRIAGE_TEXT_MAX = 20_000;
export const TRIAGE_IMAGE_MAX = 6;
export const TRIAGE_IMAGE_BYTES = 1024 * 1024;
export const REPORT_DESCRIPTION_MAX = 2_000;
/** said_at 最多幾天前 */
export const SAID_AT_MAX_DAYS = 90;

export const TriageKindSchema = z.enum(['bug', 'suggestion', 'not_feedback']);
export const TriageActionSchema = z.enum(['attach_issue', 'duplicate', 'new_issue', 'standalone']);
export type TriageAction = z.infer<typeof TriageActionSchema>;

/** AI 拆出來的一則。文字都是別人在 LINE 上打的字經過 AI 整理：照一般使用者輸入處理（不用 v-html） */
export const TriageItemSchema = z.object({
    kind: TriageKindSchema,
    /** 只給後台看，建立回報時沒有這個欄位 */
    title: z.string(),
    description: z.string(),
    /** 對話裡的名字；後端不知道是哪台裝置，要管理員選 */
    speaker: z.string(),
    /** 看不出來、未來、超過 90 天前都是 null */
    saidAt: z.string().nullable(),
    action: TriageActionSchema,
    /** 保證存在（AI 編的後端濾掉了） */
    issueId: z.number().int().nullable(),
    duplicateReportIds: z.array(z.number().int()),
    /** 同一批裡講同一件新事的幾則，標題一樣 */
    newIssueTitle: z.string().nullable(),
    reason: z.string(),
    confidence: z.enum(['high', 'medium', 'low'])
});
export type TriageItem = z.infer<typeof TriageItemSchema>;

const TriageItemParser = z
    .object({
        kind: TriageKindSchema,
        title: z.string(),
        description: z.string(),
        speaker: z.string().nullish(),
        said_at: z.string().nullish(),
        action: TriageActionSchema,
        issue_id: z.number().nullish(),
        duplicate_report_ids: z.array(z.number()).nullish(),
        new_issue_title: z.string().nullish(),
        reason: z.string(),
        confidence: z.enum(['high', 'medium', 'low'])
    })
    .transform(data => ({
        ...data,
        speaker: data.speaker ?? '',
        said_at: data.said_at ?? null,
        issue_id: data.issue_id ?? null,
        duplicate_report_ids: data.duplicate_report_ids ?? [],
        new_issue_title: data.new_issue_title || null
    }))
    .transform(snakeToCamel)
    .pipe(TriageItemSchema);

export const TriageFeedbackParser = z
    .object({ items: nullableList(TriageItemParser), compared: z.object({ issues: z.number(), reports: z.number() }) })
    .transform(data => ({ items: data.items, compared: data.compared }));

export type TriageResult = z.output<typeof TriageFeedbackParser>;

/** images 是 base64（標準編碼，不含 data: 前綴） */
export const TriageFeedbackPayload = z.object({ text: z.string(), images: z.array(z.string()) });
export type TriageFeedbackInput = z.input<typeof TriageFeedbackPayload>;

/**
 * 後台替使用者建一則回報。saidAt 會變成回報的 created_at：同一個問題最早那則拿全額權重。
 * deviceId 與 reporterName 擇一：沒裝 App 的人給名字，不進分數、名次，採計了列進 App 的「特別感謝」（Flowsker #61）
 */
export const CreateFeedbackPayload = z
    .object({
        deviceId: z.number().int().positive().optional(),
        reporterName: z.string().trim().optional(),
        kind: z.enum(['bug', 'suggestion']),
        description: z.string().trim().min(1, '描述不能空白').refine(value => [...value].length <= REPORT_DESCRIPTION_MAX, `描述最多 ${REPORT_DESCRIPTION_MAX} 字`),
        source: z.enum(['line', 'email']),
        status: FeedbackStatusSchema.optional(),
        issueId: z.number().int().optional(),
        saidAt: z.string().optional()
    })
    .refine(body => (body.deviceId === undefined) !== (body.reporterName === undefined), '裝置與沒綁定的名稱要擇一')
    .transform(camelToSnake);

export type CreateFeedbackInput = z.input<typeof CreateFeedbackPayload>;

export const CreateFeedbackParser = z.object({ report: FeedbackReportParser }).transform(data => data.report);

// #endregion
export type UpdateFeedbackIssueInput = z.input<typeof UpdateFeedbackIssuePayload>;

// #endregion

// #endregion

// #region [P] 清回報內容 POST /v1/admin/event/purge（api.md 第 8 節，Flowsker #767、#770）
// 沒有排程、沒有備份：描述、日誌、截圖、來往訊息整筆刪掉，回報那一列留著。後端照 created_at（匯入的是 said_at）挑

export const PurgeEventPayload = z
    .object({
        /** 一定要是 PURGE：後端沒帶就 400，前端讓管理員自己打這幾個字 */
        confirm: z.literal('PURGE'),
        /** 台灣時間的日期，清這一天 00:00 之前送出的。沒給＝只清 beta 截止前的（拓荒季的不動） */
        before: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        /** 範圍裡還有待審的、或拓荒季還沒結束時，第二次確認才帶 */
        force: z.boolean().optional()
    })
    .transform(camelToSnake);
export type PurgeEventInput = z.input<typeof PurgeEventPayload>;

export const PurgeEventParser = z
    .object({
        before: z.string().nullish(),
        /** 實際的界線，早於它送出的才清。只有後端的測試會是 null（沒有截止時間） */
        cutoff: z.string().nullish(),
        force: z.boolean().nullish(),
        /** 已經清過的不算，重複執行是 0 */
        reports_purged: z.number(),
        /** 清掉的裡面當時還是待審的，帶 force 才會大於 0 */
        pending_purged: z.number(),
        screenshots_deleted: z.number(),
        message_images_deleted: z.number(),
        messages_deleted: z.number(),
        emails_deleted: z.number()
    })
    .transform(data => snakeToCamel({ ...data, before: data.before ?? null, cutoff: data.cutoff ?? null, force: data.force ?? false }));
export type PurgeEventResult = z.output<typeof PurgeEventParser>;

/**
 * 409 的 body（給 AdminApiError.data 用）。範圍裡有待審的會帶件數；活動還開著、拓荒季還沒結束只有 error。
 * 件數也寫在 error 那句話裡，這裡拆出來是為了在畫面上分開顯示「人寫的」與「閃退紀錄」
 */
export const PurgeConflictParser = z
    .object({ error: z.string(), pending: z.number().nullish(), pending_crash: z.number().nullish() })
    .transform(data => ({ error: data.error, pending: data.pending ?? null, pendingCrash: data.pending_crash ?? null }));
export type PurgeConflict = z.output<typeof PurgeConflictParser>;

// #endregion

// #region [P] 優惠碼（api.md 第 8 節「優惠碼」，溝通板 #38）

export const PromoCodeSchema = z.object({
    code: z.string(),
    /** 空字串 = 這組碼不送方案時間，只送點數 */
    planTier: PromoPlanTierSchema,
    tokens: z.number().int(),
    months: z.number().int(),
    days: z.number().int(),
    /** null = 不限人數 */
    maxRedemptions: z.number().int().nullable(),
    redeemed: z.number().int(),
    /** null = 沒有期限 */
    expiresAt: z.string().nullable(),
    active: z.boolean(),
    note: z.string(),
    createdBy: z.string(),
    createdAt: z.string()
});
export type PromoCode = z.infer<typeof PromoCodeSchema>;

const PromoCodeParser = z
    .object({
        code: z.string(),
        plan_tier: PromoPlanTierSchema,
        tokens: z.number(),
        months: z.number(),
        days: z.number(),
        max_redemptions: z.number().nullish(),
        redeemed: z.number(),
        expires_at: z.string().nullish(),
        active: z.boolean(),
        note: z.string(),
        created_by: z.string(),
        created_at: z.string()
    })
    .transform(data => ({ ...data, max_redemptions: data.max_redemptions ?? null, expires_at: data.expires_at ?? null }))
    .transform(snakeToCamel)
    .pipe(PromoCodeSchema);

export const PromoRedemptionSchema = z.object({
    deviceId: z.number().int(),
    deviceName: z.string(),
    tokens: z.number().int(),
    perkId: z.number().int().nullable(),
    createdAt: z.string()
});
export type PromoRedemption = z.infer<typeof PromoRedemptionSchema>;

const PromoRedemptionParser = z
    .object({ device_id: z.number(), device_name: z.string(), tokens: z.number(), perk_id: z.number().nullish(), created_at: z.string() })
    .transform(data => ({ ...data, perk_id: data.perk_id ?? null }))
    .transform(snakeToCamel)
    .pipe(PromoRedemptionSchema);

export const GetPromoCodeListParser = z.object({ promo_codes: nullableList(PromoCodeParser) }).transform(data => data.promo_codes);

/** 單一組，附誰兌換過（最多 200 筆，新的在前） */
export const GetPromoCodeParser = z
    .object({ promo_code: PromoCodeParser, redemptions: nullableList(PromoRedemptionParser) })
    .transform(data => ({ promoCode: data.promo_code, redemptions: data.redemptions }));

export type PromoCodeDetail = z.output<typeof GetPromoCodeParser>;

/** 建立與修改共用的回應 */
export const SavePromoCodeParser = z.object({ promo_code: PromoCodeParser }).transform(data => data.promo_code);

/** 建立與修改共用。`maxRedemptions`／`expiresAt` 給 null 就是改回「不限」；`code` 只有建立時能給，不給由後端產生 10 碼 */
export const SavePromoCodePayload = z
    .object({
        code: z.string(),
        planTier: PromoPlanTierSchema,
        months: z.number().int(),
        days: z.number().int(),
        tokens: z.number().int(),
        maxRedemptions: z.number().int().nullable(),
        expiresAt: z.string().nullable(),
        active: z.boolean(),
        note: z.string()
    })
    .partial()
    .transform(camelToSnake);

export type SavePromoCodeInput = z.input<typeof SavePromoCodePayload>;

// #endregion

// #region [P] 新功能投票的候選（api.md 第 8 節「新功能投票的候選」、規則第 19 節，溝通板 #0061）

export const FeatureCandidateStatusSchema = z.enum(['voting', 'in_progress', 'shipped', 'dropped']);
export type FeatureCandidateStatus = z.infer<typeof FeatureCandidateStatusSchema>;

/** 候選屬於哪個活動（api.md 第 19 節「分活動」，Flowsker #849）。代碼跟權益的 source 同一套，只有這兩個，沒有活動清單的端點 */
export const FeatureEventSchema = z.enum(['beta', 'frontier']);
export type FeatureEvent = z.infer<typeof FeatureEventSchema>;

export const FeatureCandidateSchema = z.object({
    id: z.number().int(),
    title: z.string(),
    /** 可能是空字串，可能有換行 */
    description: z.string(),
    status: FeatureCandidateStatusSchema,
    event: FeatureEventSchema,
    /** 不含被停用裝置的票。看不到是誰投的，後台也一樣 */
    votes: z.number().int(),
    createdBy: z.string(),
    createdAt: z.string(),
    updatedAt: z.string()
});
export type FeatureCandidate = z.infer<typeof FeatureCandidateSchema>;

const FeatureCandidateParser = z
    .object({
        id: z.number(),
        title: z.string(),
        description: z.string().nullish(),
        status: FeatureCandidateStatusSchema,
        event: FeatureEventSchema,
        votes: z.number(),
        created_by: z.string(),
        created_at: z.string(),
        updated_at: z.string()
    })
    .transform(data => ({ ...data, description: data.description ?? '' }))
    .transform(snakeToCamel)
    .pipe(FeatureCandidateSchema);

/** 順序後端排好了（投票中、票多的在前），照著顯示。沒帶 ?event= 是全部活動混著排，max_votes 是每個活動各自的上限 */
export const GetFeatureCandidateListParser = z
    .object({ max_votes: z.number(), features: nullableList(FeatureCandidateParser) })
    .transform(data => ({ maxVotes: data.max_votes, features: data.features }));

export type FeatureCandidateList = z.output<typeof GetFeatureCandidateListParser>;

/** 建立與修改共用的回應 */
export const SaveFeatureCandidateParser = z.object({ feature: FeatureCandidateParser }).transform(data => data.feature);

/** 後端的上限（api.md），表單先擋。後端照字元數算（Go 的 rune），emoji 算一個字，不能用 .length */
export const FEATURE_TITLE_MAX = 40;
export const FEATURE_DESCRIPTION_MAX = 300;
export const countChars = (value: string) => [...value].length;

const FeatureTitleInput = z
    .string()
    .trim()
    .min(1, '標題不能空白')
    .refine(value => countChars(value) <= FEATURE_TITLE_MAX, `標題最多 ${FEATURE_TITLE_MAX} 字`)
    .refine(value => !/[\r\n]/.test(value), '標題不能換行');

const FeatureDescriptionInput = z
    .string()
    .trim()
    .refine(value => countChars(value) <= FEATURE_DESCRIPTION_MAX, `說明最多 ${FEATURE_DESCRIPTION_MAX} 字`);

/** 建立與修改共用，都是選填、只送有給的。標題不能換行；說明可以。控制字元由後端擋，它的錯誤訊息可以直接顯示 */
export const SaveFeatureCandidatePayload = z
    .object({ title: FeatureTitleInput, description: FeatureDescriptionInput, status: FeatureCandidateStatusSchema, event: FeatureEventSchema })
    .partial();

export type SaveFeatureCandidateInput = z.input<typeof SaveFeatureCandidatePayload>;

// #endregion

// #region [P] 打卡（打開 App 的紀錄）GET /v1/admin/devices/:id/checkins、…/grant、…/revoke（api.md 第 8、20 節，溝通板 #0067）
// App 0.6.7 起每天第一次打開就是當天的打卡（台灣時間）。Go 的 State.days 沒資料時是 null；entries 一定是陣列。

/** online 當天連線、offline 事後補送、admin 後台給的、imported 升級時從手機匯入（不算有獎勵的活動）。
 *  用字串不用列舉：後端多一種來源時，畫面照樣顯示（只是沒有中文名），不要整支 API 解析失敗 */
export const CheckinEntrySchema = z.object({
    day: z.string(),
    source: z.string(),
    /** 後端收到的時間；0.6.7 以前打的卡沒記，是 null */
    receivedAt: z.string().nullable()
});
export type CheckinEntry = z.infer<typeof CheckinEntrySchema>;

const CheckinEntryParser = z
    .object({ day: z.string(), source: z.string(), received_at: z.string().nullish() })
    .transform(data => ({ day: data.day, source: data.source, receivedAt: data.received_at ?? null }))
    .pipe(CheckinEntrySchema);

export const CheckinStateSchema = z.object({
    /** 後端認定的今天（台灣時間） */
    today: z.string(),
    checkedInToday: z.boolean(),
    /** 目前連續幾天：今天還沒打的話算到昨天 */
    streak: z.number(),
    bestStreak: z.number(),
    totalDays: z.number(),
    /** 有獎勵的活動看的連續（不含 imported） */
    eventStreak: z.number(),
    iron: z.boolean(),
    offlineLeft: z.number(),
    offlineQuota: z.number(),
    /** 這台匯入過手機上的舊紀錄了沒；false 多半是還在用 0.6.6 以前的 App */
    imported: z.boolean()
});
export type CheckinState = z.infer<typeof CheckinStateSchema>;

const CheckinStateParser = z
    .object({
        today: z.string(),
        checked_in_today: z.boolean(),
        streak: z.number(),
        best_streak: z.number(),
        total_days: z.number(),
        event: z.object({ streak: z.number(), iron: z.boolean() }),
        offline_left: z.number(),
        offline_quota: z.number(),
        imported: z.boolean()
    })
    .transform(data => ({
        today: data.today,
        checkedInToday: data.checked_in_today,
        streak: data.streak,
        bestStreak: data.best_streak,
        totalDays: data.total_days,
        eventStreak: data.event.streak,
        iron: data.event.iron,
        offlineLeft: data.offline_left,
        offlineQuota: data.offline_quota,
        imported: data.imported
    }))
    .pipe(CheckinStateSchema);

/** 三支回的都是這個形狀；給／收回另外多帶這次改了幾天 */
export const GetDeviceCheckinsParser = z
    .object({
        state: CheckinStateParser,
        checkins: nullableList(CheckinEntryParser),
        added: z.number().optional(),
        upgraded: z.number().optional(),
        removed: z.number().optional()
    })
    .transform(data => ({
        state: data.state,
        checkins: data.checkins,
        changed: { added: data.added ?? 0, upgraded: data.upgraded ?? 0, removed: data.removed ?? 0 }
    }));
export type DeviceCheckins = z.output<typeof GetDeviceCheckinsParser>;

/** 給或收回：from／to（含頭尾）與 days 擇一。一次最多 366 天、不能是未來、不能早於 2026-09-06 */
export const ChangeCheckinsPayload = z.union([
    z.object({ from: z.iso.date(), to: z.iso.date() }),
    z.object({ days: z.array(z.iso.date()).min(1).max(366) })
]);
export type ChangeCheckinsInput = z.input<typeof ChangeCheckinsPayload>;

// #endregion

// #region [P] 近幾天有打開 App 的裝置數 GET /v1/admin/active-devices（api.md 第 8 節，溝通板 #0081）

export const ActiveDevicesParser = z
    .object({ today: z.string(), windows: nullableList(z.object({ days: z.number(), devices: z.number() })) })
    .transform(data => ({ today: data.today, windows: data.windows }));
export type ActiveDevices = z.output<typeof ActiveDevicesParser>;

// #endregion

// #region [P] 付款總覽 GET /v1/admin/payments/summary（api.md 第 8 節，Flowsker #568）

/** 不算測試裝置；凍結的照算。沒有金額（後端不存，營收看 Play Console） */
export const PaymentsSummaryParser = z
    .object({
        subscriptions: z.object({
            subscribing: z.number(),
            by_state: nullableRecord(z.number()),
            by_base_plan: nullableRecord(z.number()),
            in_trial: z.number(),
            auto_renew_off: z.number()
        }),
        donations: z.object({ by_tier: nullableRecord(z.number()), refunded: z.number(), supporters: z.number() })
    })
    // by_state、by_base_plan、by_tier 的 key 是狀態與商品 ID，不轉 camelCase
    .transform(data => ({
        subscriptions: {
            subscribing: data.subscriptions.subscribing,
            byState: data.subscriptions.by_state,
            byBasePlan: data.subscriptions.by_base_plan,
            inTrial: data.subscriptions.in_trial,
            autoRenewOff: data.subscriptions.auto_renew_off
        },
        donations: { byTier: data.donations.by_tier, refunded: data.donations.refunded, supporters: data.donations.supporters }
    }));
export type PaymentsSummary = z.output<typeof PaymentsSummaryParser>;

// #endregion

// #region [P] 全域設定 GET／PATCH /v1/admin/global-settings（api.md 第 8 節「全域設定」，Flowsker #876、#885）
// 項目與分組都照後端回的畫，前端不寫死有哪幾項：後端加一項，這裡不用改。

/** 生效的值是哪一層來的：後台設的 → 環境變數 → 程式預設 */
export const SettingSourceSchema = z.enum(['admin', 'env', 'default']);
export type SettingSource = z.infer<typeof SettingSourceSchema>;

/** int 是數字框（min～max，含兩端），bool 是開關 */
const SettingScalarSchema = z.union([z.number(), z.boolean()]);

const GlobalSettingItemRaw = z.object({
    key: z.string(),
    name: z.string(),
    description: z.string().nullish(),
    group: z.string(),
    type: z.enum(['int', 'bool']),
    unit: z.string().nullish(),
    /** 照資料庫存的值算的；可能超出 min～max（環境變數那層不受範圍限制），不是錯誤 */
    value: SettingScalarSchema,
    source: SettingSourceSchema,
    admin_value: SettingScalarSchema.nullable(),
    /** 清掉後台的設定之後會回到的值 */
    fallback: SettingScalarSchema,
    fallback_source: SettingSourceSchema,
    default: SettingScalarSchema,
    min: z.number().nullable(),
    max: z.number().nullable(),
    env: z.string().nullish(),
    /** 只有 ai_daily_limit_total 有；查不到時欄位不見 */
    used_today: z.number().optional(),
    /** 只有 ai_daily_limit_total 有。估算，以 Google Cloud 帳單為準 */
    cost_estimate: z.object({
        typical_usd_per_1000: z.number(),
        worst_usd_per_1000: z.number(),
        note: z.string()
    }).optional()
});

const GlobalSettingReadonlyRaw = z.object({
    key: z.string(),
    name: z.string(),
    env: z.string(),
    /** 機密一律 null，只看 set；非機密的沒設時是程式的預設值或 null */
    value: z.union([z.string(), z.number(), z.boolean()]).nullable(),
    secret: z.boolean(),
    /** 那個環境變數有沒有設（不是有沒有值） */
    set: z.boolean(),
    reason: z.string()
});

export const GlobalSettingsParser = z
    .object({
        groups: z.array(z.object({ key: z.string(), name: z.string() })).nullable(),
        items: z.array(GlobalSettingItemRaw).nullable(),
        readonly: z.array(GlobalSettingReadonlyRaw).nullable(),
        updated_by: z.string().nullish(),
        updated_at: z.string().nullish(),
        cache_ttl_seconds: z.number()
    })
    .transform(data => snakeToCamel({
        ...data,
        groups: data.groups ?? [],
        items: (data.items ?? []).map(item => ({ ...item, description: item.description ?? '', unit: item.unit ?? '', env: item.env ?? '' })),
        readonly: data.readonly ?? [],
        updated_by: data.updated_by ?? '',
        updated_at: data.updated_at ?? null
    }));
export type GlobalSettings = z.output<typeof GlobalSettingsParser>;
export type GlobalSettingItem = GlobalSettings['items'][number];
export type GlobalSettingReadonly = GlobalSettings['readonly'][number];

/**
 * PATCH 的內容：key 就是後端的 snake_case 項目名，不用轉。沒送的不動、null 是清掉後台的設定。
 * 一項不對後端整份 400（error 是中文），這裡只擋型別
 */
export const UpdateGlobalSettingsPayload = z
    .record(z.string(), z.union([z.number().int(), z.boolean(), z.null()]))
    .refine(body => Object.keys(body).length > 0, '沒有要改的項目');
export type UpdateGlobalSettingsInput = z.input<typeof UpdateGlobalSettingsPayload>;

// #endregion

// #region [P] App 版本 GET /v1/admin/app-versions、GET／PUT /v1/admin/app-config（api.md 第 8 節，溝通板 #0076）

export const AppConfigSchema = z.object({
    /** 低於它、有帶版本的 App 除了 /v1/me 全部 426（0＝誰都不擋） */
    minAppBuild: z.number().int(),
    latestAppBuild: z.number().int(),
    latestAppVersion: z.string()
});
export type AppConfig = z.infer<typeof AppConfigSchema>;

export const AppConfigParser = z
    .object({
        min_app_build: z.number(),
        latest_app_build: z.number(),
        latest_app_version: z.string().nullish(),
        updated_by: z.string().nullish(),
        updated_at: z.string().nullish()
    })
    .transform(data => ({
        minAppBuild: data.min_app_build,
        latestAppBuild: data.latest_app_build,
        latestAppVersion: data.latest_app_version ?? '',
        updatedBy: data.updated_by ?? '',
        updatedAt: data.updated_at ?? null
    }));

export const SaveAppConfigPayload = AppConfigSchema.transform(camelToSnake);
export type SaveAppConfigInput = z.input<typeof SaveAppConfigPayload>;

export const AppVersionsParser = z
    .object({
        days: z.number(),
        total: z.number(),
        /** 沒帶版本的（0.6.7 以前） */
        unknown: z.number(),
        below_min: z.number(),
        below_latest: z.number(),
        min_app_build: z.number(),
        latest_app_build: z.number(),
        latest_app_version: z.string().nullish(),
        versions: nullableList(z.object({ app_version: z.string(), app_build: z.number(), devices: z.number() }))
    })
    .transform(data => ({
        days: data.days,
        total: data.total,
        unknown: data.unknown,
        belowMin: data.below_min,
        belowLatest: data.below_latest,
        minAppBuild: data.min_app_build,
        latestAppBuild: data.latest_app_build,
        latestAppVersion: data.latest_app_version ?? '',
        versions: data.versions.map(v => ({ appVersion: v.app_version, appBuild: v.app_build, devices: v.devices }))
    }));
export type AppVersions = z.output<typeof AppVersionsParser>;

// #endregion

// #region [P] 重要公告 /v1/admin/announcements（api.md 第 8 節，溝通板 #0080）

export const AnnouncementStateSchema = z.enum(['scheduled', 'active', 'ended', 'withdrawn']);
export type AnnouncementState = z.infer<typeof AnnouncementStateSchema>;

/** normal：App 開著時小精靈講；alert：示警，App 在背景收、跳系統通知（api.md 第 21 節，Flowsker #531） */
export const AnnouncementLevelSchema = z.enum(['normal', 'alert']);
export type AnnouncementLevel = z.infer<typeof AnnouncementLevelSchema>;

export const AnnouncementSchema = z.object({
    id: z.number().int(),
    message: z.string(),
    /** ""、https:// 網址，或 app:<頁面代號> */
    link: z.string(),
    startsAt: z.string(),
    endsAt: z.string(),
    /** 只給這個範圍的版本看；0＝不限 */
    minAppBuild: z.number().int(),
    maxAppBuild: z.number().int(),
    level: AnnouncementLevelSchema,
    /** 相關機構的常用短名，App 只在手機上比對使用者的帳戶與通知來源 */
    institutions: z.array(z.string()),
    /** 財金公司三碼，App 帳戶存的是代碼，比名稱準 */
    bankCodes: z.array(z.string()),
    state: AnnouncementStateSchema,
    withdrawnAt: z.string().nullable(),
    createdBy: z.string(),
    createdAt: z.string()
});
export type Announcement = z.infer<typeof AnnouncementSchema>;

const AnnouncementParser = z
    .object({
        id: z.number(),
        message: z.string(),
        link: z.string().nullish(),
        starts_at: z.string(),
        ends_at: z.string(),
        min_app_build: z.number().nullish(),
        max_app_build: z.number().nullish(),
        // 舊的後端沒有這三欄：當成一般公告
        level: AnnouncementLevelSchema.nullish(),
        institutions: nullableList(z.string()),
        bank_codes: nullableList(z.string()),
        state: AnnouncementStateSchema,
        withdrawn_at: z.string().nullish(),
        created_by: z.string().nullish(),
        created_at: z.string()
    })
    .transform(data => ({
        id: data.id,
        message: data.message,
        link: data.link ?? '',
        startsAt: data.starts_at,
        endsAt: data.ends_at,
        minAppBuild: data.min_app_build ?? 0,
        maxAppBuild: data.max_app_build ?? 0,
        level: data.level ?? 'normal',
        institutions: data.institutions,
        bankCodes: data.bank_codes,
        state: data.state,
        withdrawnAt: data.withdrawn_at ?? null,
        createdBy: data.created_by ?? '',
        createdAt: data.created_at
    }))
    .pipe(AnnouncementSchema);

export const GetAnnouncementListParser = z
    .object({ announcements: nullableList(AnnouncementParser), message_max: z.number().nullish() })
    .transform(data => ({ announcements: data.announcements, messageMax: data.message_max ?? 80 }));

/** 新增、修改都回一則（新增是 201） */
export const SaveAnnouncementParser = AnnouncementParser;

/** 新增：message、endsAt 必填；時間是 RFC3339、要帶時區。修改只送有變的欄位，加 withdrawn 下架／重新上架；陣列送 [] 是清空 */
export const SaveAnnouncementPayload = z
    .object({
        message: z.string(),
        link: z.string(),
        startsAt: z.string(),
        endsAt: z.string(),
        minAppBuild: z.number().int().min(0),
        maxAppBuild: z.number().int().min(0),
        level: AnnouncementLevelSchema,
        institutions: z.array(z.string()),
        bankCodes: z.array(z.string()),
        withdrawn: z.boolean()
    })
    .partial()
    .transform(camelToSnake);
export type SaveAnnouncementInput = z.input<typeof SaveAnnouncementPayload>;

// #endregion

// #region [P] 新聞示警草稿 /v1/admin/news（api.md 第 8 節、第 26 節，Flowsker #531）
// 排程每 30 分鐘抓新聞交 AI 擬草稿，一定要管理員按發佈才變成 level: alert 的公告：示警點名銀行，誤判會嚇到使用者

export const NewsDraftStatusSchema = z.enum(['pending', 'published', 'discarded']);
export type NewsDraftStatus = z.infer<typeof NewsDraftStatusSchema>;

export const NewsSourceSchema = z.object({
    title: z.string(),
    url: z.string(),
    /** 媒體名 */
    source: z.string(),
    publishedAt: z.string().nullable()
});
export type NewsSource = z.infer<typeof NewsSourceSchema>;

const NewsSourceParser = z
    .object({ title: z.string(), url: z.string(), source: z.string().nullish(), published_at: z.string().nullish() })
    .transform(data => ({ title: data.title, url: data.url, source: data.source ?? '', publishedAt: data.published_at ?? null }))
    .pipe(NewsSourceSchema);

export const NewsDraftSchema = z.object({
    id: z.number().int(),
    message: z.string(),
    institutions: z.array(z.string()),
    bankCodes: z.array(z.string()),
    /** 同一件事的幾篇報導，最多 10 篇 */
    sources: z.array(NewsSourceSchema),
    /** AI 判斷要示警的理由 */
    reason: z.string(),
    status: NewsDraftStatusSchema,
    suggestedEndsAt: z.string().nullable(),
    announcementId: z.number().int().nullable(),
    decidedBy: z.string(),
    decidedAt: z.string().nullable(),
    /** 發佈或丟掉之後才出現的同一件事的報導；丟掉的一直漲代表還在發酵 */
    laterReports: z.number().int(),
    laterSources: z.array(NewsSourceSchema),
    createdAt: z.string(),
    updatedAt: z.string()
});
export type NewsDraft = z.infer<typeof NewsDraftSchema>;

const NewsDraftParser = z
    .object({
        id: z.number(),
        message: z.string(),
        institutions: nullableList(z.string()),
        bank_codes: nullableList(z.string()),
        sources: nullableList(NewsSourceParser),
        reason: z.string().nullish(),
        status: NewsDraftStatusSchema,
        suggested_ends_at: z.string().nullish(),
        announcement_id: z.number().nullish(),
        decided_by: z.string().nullish(),
        decided_at: z.string().nullish(),
        later_reports: z.number().nullish(),
        later_sources: nullableList(NewsSourceParser),
        created_at: z.string(),
        updated_at: z.string()
    })
    .transform(data => ({
        id: data.id,
        message: data.message,
        institutions: data.institutions,
        bankCodes: data.bank_codes,
        sources: data.sources,
        reason: data.reason ?? '',
        status: data.status,
        suggestedEndsAt: data.suggested_ends_at ?? null,
        announcementId: data.announcement_id ?? null,
        decidedBy: data.decided_by ?? '',
        decidedAt: data.decided_at ?? null,
        laterReports: data.later_reports ?? 0,
        laterSources: data.later_sources,
        createdAt: data.created_at,
        updatedAt: data.updated_at
    }))
    .pipe(NewsDraftSchema);

/** pendingCount 不管篩什麼都是全部待處理的數量 */
export const GetNewsDraftListParser = z
    .object({ drafts: nullableList(NewsDraftParser), pending_count: z.number().nullish(), message_max: z.number().nullish() })
    .transform(data => ({ drafts: data.drafts, pendingCount: data.pending_count ?? 0, messageMax: data.message_max ?? 80 }));

export const PublishNewsDraftParser = z
    .object({ draft: NewsDraftParser, announcement: AnnouncementParser });

export const DiscardNewsDraftParser = z.object({ draft: NewsDraftParser });

/** 每欄都選填，沒給的用草稿的；link 沒給是第一篇來源的網址，送 "" 才是不帶連結 */
export const PublishNewsDraftPayload = z
    .object({
        message: z.string(),
        institutions: z.array(z.string()),
        bankCodes: z.array(z.string()),
        link: z.string(),
        endsAt: z.string()
    })
    .partial()
    .transform(camelToSnake);
export type PublishNewsDraftInput = z.input<typeof PublishNewsDraftPayload>;

/** 手動掃一輪的結果（26.1 的 report）。502 時後端也附 report，但 call 遇到錯誤狀態就拋 AdminApiError，畫面只顯示錯誤訊息 */
export const NewsScanParser = z
    .object({
        report: z.object({
            fetched: z.number().nullish(),
            new: z.number().nullish(),
            judged: z.number().nullish(),
            alerts: z.number().nullish(),
            drafts_created: nullableList(z.number()),
            drafts_merged: z.number().nullish(),
            later_reports: z.number().nullish(),
            waiting: z.number().nullish()
        })
    })
    .transform(({ report }) => ({
        fetched: report.fetched ?? 0,
        new: report.new ?? 0,
        judged: report.judged ?? 0,
        alerts: report.alerts ?? 0,
        draftsCreated: report.drafts_created,
        draftsMerged: report.drafts_merged ?? 0,
        laterReports: report.later_reports ?? 0,
        waiting: report.waiting ?? 0
    }));
export type NewsScanReport = z.output<typeof NewsScanParser>;

// #endregion

// #region [P] Google 實際帳單與 Play 當機率（api.md 第 8 節，溝通板 #0084）
// 後端用 dindon-run 讀 Google 的資料，快取 3 小時；?refresh=true 重查。Google 拒絕時回 502（帶 google_status／google_message）

const MoneyParser = z.object({ cost: z.number(), credits: z.number(), paid: z.number() });

const BillingItemParser = z
    .object({ sku: z.string(), amount: z.number(), unit: z.string(), cost: z.number(), credits: z.number(), paid: z.number() });

export const GeminiBillingParser = z
    .object({
        report: z.object({
            days: z.number(),
            since: z.string(),
            /** 帳單帳戶的幣別（現在 TWD）；用量報表的 cost_usd 是美元而且是估的 */
            currency: z.string(),
            /** 1 美元換多少帳單幣別：期間內最新那天帳單上 Google 自己用的匯率（#0085；10-03 以前的後端沒有，是 0） */
            usd_rate: z.number().nullish(),
            /** 帳單匯出最晚有資料的那天：之後的日子是「還沒匯出」，不是沒花錢 */
            data_through: z.string().nullish(),
            exported_at: z.string().nullish(),
            total: MoneyParser,
            daily: nullableList(MoneyParser.extend({ date: z.string(), items: nullableList(BillingItemParser) })),
            skus: nullableList(BillingItemParser)
        }),
        cached_at: z.string().nullish()
    })
    .transform(({ report, cached_at }) => ({
        days: report.days,
        since: report.since,
        currency: report.currency,
        usdRate: report.usd_rate ?? 0,
        dataThrough: report.data_through ?? null,
        exportedAt: report.exported_at ?? null,
        total: report.total,
        daily: report.daily,
        skus: report.skus,
        cachedAt: cached_at ?? null
    }));
export type GeminiBilling = z.output<typeof GeminiBillingParser>;

const VitalsSetParser = z
    .object({
        metric_set: z.string().nullish(),
        /** Play 有資料的最後一天（美國太平洋時間） */
        through: z.string().nullish(),
        /** 使用者太少的日子不出現，或那個指標不在 metrics 裡 */
        days: nullableList(z.object({ date: z.string(), metrics: nullableRecord(z.number()) }))
    })
    .transform(data => ({ through: data.through ?? null, days: data.days }));

export const PlayVitalsParser = z
    .object({ crash: VitalsSetParser, anr: VitalsSetParser, cached_at: z.string().nullish() })
    .transform(data => ({ crash: data.crash, anr: data.anr, cachedAt: data.cached_at ?? null }));
export type PlayVitals = z.output<typeof PlayVitalsParser>;

export const PlayReportsParser = z
    .object({
        bucket: z.string(),
        objects: nullableList(z.object({ name: z.string(), size: z.number(), updated: z.string() })),
        cached_at: z.string().nullish()
    })
    .transform(data => ({ bucket: data.bucket, objects: data.objects, cachedAt: data.cached_at ?? null }));
export type PlayReports = z.output<typeof PlayReportsParser>;

// #endregion

// #region [P] 拓荒季（api.md 第 29 節，Flowsker #705、#706）

/** 季的起訖（29.1）。OFFICIAL_LAUNCH_DATE 與 FRONTIER_SEASON_START 都沒設時整個是 null */
export const FrontierSeasonStateSchema = z.enum(['upcoming', 'active', 'ended']);
export type FrontierSeasonState = z.infer<typeof FrontierSeasonStateSchema>;

export const FrontierSeasonSchema = z.object({
    /** 第一天、最後一天（含），台灣時間的日期，顯示用 */
    startsOn: z.string(),
    endsOn: z.string(),
    /** 第一天 00:00、最後一天的隔天 00:00（不含），比對用 */
    startsAt: z.string(),
    endsAt: z.string(),
    days: z.number().int(),
    /** 伺服器回應當下算的 */
    state: FrontierSeasonStateSchema
});
export type FrontierSeason = z.infer<typeof FrontierSeasonSchema>;

const FrontierSeasonParser = z
    .object({ starts_on: z.string(), ends_on: z.string(), starts_at: z.string(), ends_at: z.string(), days: z.number(), state: FrontierSeasonStateSchema })
    .transform(snakeToCamel)
    .pipe(FrontierSeasonSchema);

export const TerritoryKindSchema = z.enum(['bank', 'payment', 'telecom']);
export type TerritoryKind = z.infer<typeof TerritoryKindSchema>;
export const TerritoryStatusSchema = z.enum(['tamed', 'wanted']);
export type TerritoryStatus = z.infer<typeof TerritoryStatusSchema>;

/**
 * 領地底下的成員（29.2「成員」，#839）：一種通知一個。後台形狀（29.4）多了排序與時間；
 * 時間在畫面上用不到就不收，排序是調順序（#840）要的
 */
export const TerritoryMemberSchema = z.object({
    id: z.number().int(),
    /** 建了不能改（App 拿它挑圖示）；要換就刪掉重建 */
    code: z.string(),
    name: z.string(),
    status: TerritoryStatusSchema,
    tamedIn: z.string().nullable(),
    /** 小的在前，同一塊領地裡排 */
    sortOrder: z.number().int()
});
export type TerritoryMember = z.infer<typeof TerritoryMemberSchema>;

const TerritoryMemberParser = z
    .object({ id: z.number(), code: z.string(), name: z.string(), status: TerritoryStatusSchema, tamed_in: z.string().nullish(), sort_order: z.number() })
    .transform(data => ({ id: data.id, code: data.code, name: data.name, status: data.status, tamedIn: data.tamed_in || null, sortOrder: data.sort_order }))
    .pipe(TerritoryMemberSchema);

/** 後台看到的一塊領地（29.4）：比 App 的多了署名從哪來、排序與時間 */
export const AdminTerritorySchema = z.object({
    id: z.number().int(),
    name: z.string(),
    kind: TerritoryKindSchema,
    status: TerritoryStatusSchema,
    /** 哪一版 App 馴服的；beta 期間就驗過的是 null */
    tamedIn: z.string().nullable(),
    /** 給使用者看的備註，沒有是空字串 */
    note: z.string(),
    /** 開拓者署名，沒有是 null */
    pioneer: z.string().nullable(),
    /** 署名是哪台；手打的或沒綁 App 的是 null */
    pioneerDeviceId: z.number().int().nullable(),
    /** 從哪則回報來的；手動設的是 null */
    pioneerFeedbackId: z.number().int().nullable(),
    pioneerSetAt: z.string().nullable(),
    sortOrder: z.number().int(),
    createdAt: z.string(),
    updatedAt: z.string(),
    /** 沒有成員是 [] */
    members: z.array(TerritoryMemberSchema)
});
export type AdminTerritory = z.infer<typeof AdminTerritorySchema>;

const AdminTerritoryParser = z
    .object({
        id: z.number(),
        name: z.string(),
        kind: TerritoryKindSchema,
        status: TerritoryStatusSchema,
        tamed_in: z.string().nullish(),
        note: z.string().nullish(),
        pioneer: z.string().nullish(),
        pioneer_device_id: z.number().nullish(),
        pioneer_feedback_id: z.number().nullish(),
        pioneer_set_at: z.string().nullish(),
        sort_order: z.number(),
        created_at: z.string(),
        updated_at: z.string(),
        members: nullableList(TerritoryMemberParser)
    })
    .transform(data => ({
        ...data,
        tamed_in: data.tamed_in || null,
        note: data.note ?? '',
        pioneer: data.pioneer || null,
        pioneer_device_id: data.pioneer_device_id ?? null,
        pioneer_feedback_id: data.pioneer_feedback_id ?? null,
        pioneer_set_at: data.pioneer_set_at ?? null
    }))
    .transform(snakeToCamel)
    .pipe(AdminTerritorySchema);

/**
 * 全體進度（29.2）。members_tamed／members_total 照成員算、沒有成員的領地算一個（#839）；
 * 那之前的後端沒有這兩個欄位，那時還沒有成員，每塊都算一個，所以等於 tamed／total
 */
export const FrontierProgressSchema = z.object({
    tamed: z.number().int(),
    total: z.number().int(),
    membersTamed: z.number().int(),
    membersTotal: z.number().int()
});
export type FrontierProgress = z.infer<typeof FrontierProgressSchema>;

const FrontierProgressParser = z
    .object({ tamed: z.number(), total: z.number(), members_tamed: z.number().nullish(), members_total: z.number().nullish() })
    .transform(data => ({ tamed: data.tamed, total: data.total, membersTamed: data.members_tamed ?? data.tamed, membersTotal: data.members_total ?? data.total }))
    .pipe(FrontierProgressSchema);

// #region [P] 列出領地 GET /v1/admin/frontier/territories

/** 順序是後端排好的（sort_order、id），照著顯示 */
export const GetFrontierTerritoriesParser = z
    .object({
        season: FrontierSeasonParser.nullish(),
        progress: FrontierProgressParser,
        territories: nullableList(AdminTerritoryParser)
    })
    .transform(data => ({ season: data.season ?? null, progress: data.progress, territories: data.territories }));
export type FrontierTerritories = z.output<typeof GetFrontierTerritoriesParser>;

// #endregion

// #region [P] 新增 POST、修改 PATCH /v1/admin/frontier/territories(/:id)

export const SaveTerritoryParser = z.object({ territory: AdminTerritoryParser }).transform(data => data.territory);

/** 欄位規則在 frontier.ts（給人看的錯誤訊息），這裡只管形狀；後端不認得的欄位回 400，所以不多送 */
export const CreateTerritoryPayload = z
    .object({
        name: z.string(),
        kind: TerritoryKindSchema,
        status: TerritoryStatusSchema.optional(),
        tamedIn: z.string().nullable().optional(),
        note: z.string().optional(),
        sortOrder: z.number().int().optional()
    })
    .transform(camelToSnake);
export type CreateTerritoryInput = z.input<typeof CreateTerritoryPayload>;

/** 都選填、至少一個。開拓者：pioneerDeviceId（照那台現在的名字）與 pioneerName（手打）擇一，給 null 是清掉 */
export const UpdateTerritoryPayload = z
    .object({
        name: z.string(),
        kind: TerritoryKindSchema,
        status: TerritoryStatusSchema,
        tamedIn: z.string().nullable(),
        note: z.string(),
        sortOrder: z.number().int(),
        pioneerDeviceId: z.number().int().positive().nullable(),
        pioneerName: z.string().nullable()
    })
    .partial()
    .refine(data => Object.keys(data).length > 0, '沒有要改的欄位')
    .transform(camelToSnake);
export type UpdateTerritoryInput = z.input<typeof UpdateTerritoryPayload>;

// #endregion

// #region [P] 成員 POST、PATCH、DELETE /v1/admin/frontier/territories/:id/members(/:member_id)（29.4，#840）

/** 成功回改好的成員與整塊領地（含 members、重算過的 status）：畫面拿 territory 直接換掉那一塊 */
export const SaveMemberParser = z
    .object({ member: TerritoryMemberParser, territory: AdminTerritoryParser })
    .transform(data => ({ member: data.member, territory: data.territory }));
export type SavedMember = z.output<typeof SaveMemberParser>;

/** 欄位規則在 frontier.ts；不認得的欄位後端回 400，所以選填的空值不送 */
export const CreateMemberPayload = z
    .object({
        code: z.string(),
        name: z.string(),
        status: TerritoryStatusSchema.optional(),
        tamedIn: z.string().nullable().optional(),
        sortOrder: z.number().int().optional()
    })
    .transform(camelToSnake);
export type CreateMemberInput = z.input<typeof CreateMemberPayload>;

/** code 建了不能改（給了回 400），所以這裡沒有；只有 tamedIn 能給 null（清掉） */
export const UpdateMemberPayload = z
    .object({
        name: z.string(),
        status: TerritoryStatusSchema,
        tamedIn: z.string().nullable(),
        sortOrder: z.number().int()
    })
    .partial()
    .refine(data => Object.keys(data).length > 0, '沒有要改的欄位')
    .transform(camelToSnake);
export type UpdateMemberInput = z.input<typeof UpdateMemberPayload>;

// #endregion

// #region [P] 採計時發賞金 POST /v1/admin/feedback/:id/bounty（29.5）

/** 2026-11-20 起採計的獎勵是金幣（30.1，後端自動算），days 只留給特例：0 天就不送，body 只有 territory_id */
export const BountyPayload = z
    .object({
        days: z.number().int().min(1).optional(),
        territoryId: z.number().int().positive().optional(),
        /** 要跟 territoryId 一起給（#839）；null 是清掉成員，不給是沿用原本的（#855 第 5 點） */
        memberId: z.number().int().positive().nullable().optional(),
        title: z.string().optional()
    })
    .transform(camelToSnake);
export type BountyInput = z.input<typeof BountyPayload>;

/** 回應裡的權益是後端的資料列本身（models.Perk），不是第 14 節的 perks.View：沒有 status 與 ends_on */
export const BountyPerkSchema = z.object({
    id: z.number().int(),
    deviceId: z.number().int(),
    source: z.string(),
    sourceRef: z.string(),
    title: z.string(),
    planTier: z.string(),
    months: z.number().int(),
    days: z.number().int(),
    startsOn: z.string().nullable(),
    revokedAt: z.string().nullable(),
    createdAt: z.string()
});
export type BountyPerk = z.infer<typeof BountyPerkSchema>;

const BountyPerkParser = z
    .object({
        id: z.number(),
        device_id: z.number(),
        source: z.string(),
        source_ref: z.string(),
        title: z.string(),
        plan_tier: z.string(),
        months: z.number(),
        days: z.number(),
        starts_on: z.string().nullish(),
        revoked_at: z.string().nullish(),
        created_at: z.string()
    })
    .transform(data => ({ ...data, starts_on: data.starts_on ?? null, revoked_at: data.revoked_at ?? null }))
    .transform(snakeToCamel)
    .pipe(BountyPerkSchema);

/** perk 在 days 0 時是 null；territory 沒給 territory_id 時是 null；pioneerSet false＝那塊已經有人了 */
export const BountyParser = z
    .object({
        bounty: FrontierBountyRawSchema,
        perk: BountyPerkParser.nullish(),
        territory: AdminTerritoryParser.nullish(),
        pioneer_set: z.boolean()
    })
    .transform(data => ({ bounty: data.bounty, perk: data.perk ?? null, territory: data.territory ?? null, pioneerSet: data.pioneer_set }));
export type BountyResult = z.output<typeof BountyParser>;

// #endregion

// #endregion

// #region [P] 金幣與商店（api.md 第 30 節，Flowsker #791）

export const CoinItemKindSchema = z.enum(['plan', 'badge', 'title_prefix', 'title_suffix']);
export type CoinItemKind = z.infer<typeof CoinItemKindSchema>;
/** 方案商品的等級（30.7）。free 不能賣 */
export const CoinPlanTierSchema = z.enum(['lite', 'pro', 'max']);
export type CoinPlanTier = z.infer<typeof CoinPlanTierSchema>;

/** 後台看到的一樣商品（30.7）：比 App 的多了上下架、排序與時間 */
export const AdminCoinItemSchema = z.object({
    id: z.number().int(),
    /** App 認得的代號，建了就不能改 */
    code: z.string(),
    kind: CoinItemKindSchema,
    name: z.string(),
    price: z.number().int(),
    /** 只有 plan 有，其他是 null */
    planTier: CoinPlanTierSchema.nullable(),
    /** 只有 plan 有，其他是 0 */
    days: z.number().int(),
    active: z.boolean(),
    sortOrder: z.number().int(),
    createdAt: z.string(),
    updatedAt: z.string()
});
export type AdminCoinItem = z.infer<typeof AdminCoinItemSchema>;

const AdminCoinItemParser = z
    .object({
        id: z.number(),
        code: z.string(),
        kind: CoinItemKindSchema,
        name: z.string(),
        price: z.number(),
        plan_tier: CoinPlanTierSchema.nullish(),
        days: z.number(),
        active: z.boolean(),
        sort_order: z.number(),
        created_at: z.string(),
        updated_at: z.string()
    })
    .transform(data => ({ ...data, plan_tier: data.plan_tier ?? null }))
    .transform(snakeToCamel)
    .pipe(AdminCoinItemSchema);

// #region [P] 商品 GET、POST、PATCH /v1/admin/coins/items(/:id)

/** 全部（含下架的），後端照 sort_order、id 排好 */
export const GetCoinItemsParser = z.object({ items: nullableList(AdminCoinItemParser) }).transform(data => data.items);
export const SaveCoinItemParser = z.object({ item: AdminCoinItemParser }).transform(data => data.item);

/** 欄位規則在 coins.ts（給人看的錯誤訊息），這裡只管形狀；後端不認得的欄位回 400 */
export const CreateCoinItemPayload = z
    .object({
        code: z.string(),
        kind: CoinItemKindSchema,
        name: z.string(),
        price: z.number().int(),
        planTier: CoinPlanTierSchema.optional(),
        days: z.number().int().optional(),
        active: z.boolean().optional(),
        sortOrder: z.number().int().optional()
    })
    .transform(camelToSnake);
export type CreateCoinItemInput = z.input<typeof CreateCoinItemPayload>;

/** 至少一個；code 與 kind 改不了（給了回 400），所以這裡沒有 */
export const UpdateCoinItemPayload = z
    .object({
        name: z.string(),
        price: z.number().int(),
        active: z.boolean(),
        sortOrder: z.number().int(),
        planTier: CoinPlanTierSchema,
        days: z.number().int()
    })
    .partial()
    .refine(data => Object.keys(data).length > 0, '沒有要改的欄位')
    .transform(camelToSnake);
export type UpdateCoinItemInput = z.input<typeof UpdateCoinItemPayload>;

// #endregion

// #region [P] 一台的帳 GET /v1/admin/devices/:id/coins

/** balance＝earned＋adjusted－spent，可能是負的（30.1：賺到的是動態算的，改判、合併問題會變） */
export const CoinSummarySchema = z.object({
    balance: z.number().int(),
    earned: z.number().int(),
    adjusted: z.number().int(),
    spent: z.number().int(),
    seasonEarned: z.number().int()
});
export type CoinSummary = z.infer<typeof CoinSummarySchema>;

const CoinSummaryParser = z
    .object({ balance: z.number(), earned: z.number(), adjusted: z.number(), spent: z.number(), season_earned: z.number() })
    .transform(snakeToCamel)
    .pipe(CoinSummarySchema);

export const CoinOwnedSchema = z.object({ code: z.string(), kind: CoinItemKindSchema, name: z.string(), acquiredAt: z.string() });
export type CoinOwned = z.infer<typeof CoinOwnedSchema>;

const CoinOwnedParser = z
    .object({ code: z.string(), kind: CoinItemKindSchema, name: z.string(), acquired_at: z.string() })
    .transform(snakeToCamel)
    .pipe(CoinOwnedSchema);

export const CoinLedgerKindSchema = z.enum(['purchase', 'adjust']);
export type CoinLedgerKind = z.infer<typeof CoinLedgerKindSchema>;

/** 帳本一筆：只記花掉的與手動調整的，賺到的不在帳本裡（30.1） */
export const AdminCoinLedgerEntrySchema = z.object({
    id: z.number().int(),
    kind: CoinLedgerKindSchema,
    /** 購買是負的價格 */
    amount: z.number().int(),
    countsForRank: z.boolean(),
    /** 商品當時的名稱，或調整的原因（App 看得到） */
    note: z.string(),
    itemCode: z.string().nullable(),
    requestId: z.string().nullable(),
    perkId: z.number().int().nullable(),
    /** 調整的管理員；購買是空字串 */
    createdBy: z.string(),
    createdAt: z.string()
});
export type AdminCoinLedgerEntry = z.infer<typeof AdminCoinLedgerEntrySchema>;

const AdminCoinLedgerEntryParser = z
    .object({
        id: z.number(),
        kind: CoinLedgerKindSchema,
        amount: z.number(),
        counts_for_rank: z.boolean(),
        note: z.string(),
        item_code: z.string().nullish(),
        request_id: z.string().nullish(),
        perk_id: z.number().nullish(),
        created_by: z.string().nullish(),
        created_at: z.string()
    })
    .transform(data => ({
        ...data,
        item_code: data.item_code ?? null,
        request_id: data.request_id ?? null,
        perk_id: data.perk_id ?? null,
        created_by: data.created_by ?? ''
    }))
    .transform(snakeToCamel)
    .pipe(AdminCoinLedgerEntrySchema);

/** 形狀同 30.2，但 ledger 是全部（新的在前），沒有 season */
export const GetDeviceCoinsParser = z.object({
    coins: CoinSummaryParser,
    owned: nullableList(CoinOwnedParser),
    ledger: nullableList(AdminCoinLedgerEntryParser)
});
export type DeviceCoins = z.output<typeof GetDeviceCoinsParser>;

// #endregion

// #region [P] 手動調整 POST /v1/admin/devices/:id/coins/adjustments

export const AdjustCoinsPayload = z
    .object({ amount: z.number().int(), reason: z.string(), countsForRank: z.boolean() })
    .transform(camelToSnake);
export type AdjustCoinsInput = z.input<typeof AdjustCoinsPayload>;

export const AdjustCoinsParser = z.object({ entry: AdminCoinLedgerEntryParser }).transform(data => data.entry);

// #endregion

// #endregion
