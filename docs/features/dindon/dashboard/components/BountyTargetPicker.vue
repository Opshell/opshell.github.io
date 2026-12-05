<script setup lang="ts">
    import type { AdminTerritory, TerritoryMember } from '../schemas/admin.schema';
    import { computed, ref, watch } from 'vue';
    import { adminApi } from '../api';
    import { KIND_LABELS, MEMBER_STATUS_LABELS, memberCreateBody, membersOf, territoryOptionLabel, unusedSuggestions } from '../frontier';
    import { errorMessage, useAdminCall } from '../useAdminCall';

    // 懸賞對象（領地＋成員）的選擇，審核卡與賞金卡共用（api.md 第 8 節、29.5，Flowsker #871）。
    // 列全部領地：2026-11-24 起署名照回報送出時間最早的那位重算（29.3），已經有開拓者的那塊照樣能設懸賞。
    //
    // #1033（使用者 12-05）：銀行太多，下拉要捲很久 → 領地改成打字找（datalist，打「國泰」就剩那幾家）；
    // 選了領地再選這則是哪種通知。成員就是「這塊的哪種通知」（29.4），還沒有的建議類型當場加成通緝中的成員再選，
    // 不用先跑到拓荒季分頁建成員。
    interface Props {
        territories: AdminTerritory[];
        disabled?: boolean;
        /** 「不選領地」的說明字；空字串＝不能清空（已經有懸賞時，取消另外按） */
        noneLabel?: string;
    }
    const props = withDefaults(defineProps<Props>(), { disabled: false, noneLabel: '' });
    const emit = defineEmits<{ 'edited': []; 'territory-updated': [territory: AdminTerritory] }>();
    const territoryId = defineModel<string>('territoryId', { required: true });
    const memberId = defineModel<string>('memberId', { required: true });

    const call = useAdminCall();
    /** 審核卡與賞金卡同時在畫面上，datalist 的 id 不能撞 */
    const listId = `dd-target-${Math.random().toString(36).slice(2, 8)}`;

    // #region [P] 領地：打字找
    /** 選項的字：名字在前（打字從名字比對），種類放後面 */
    const optionText = (t: AdminTerritory) => `${territoryOptionLabel(t)} · ${KIND_LABELS[t.kind]}`;
    const chosen = computed(() => props.territories.find(t => String(t.id) === territoryId.value) ?? null);
    const query = ref('');
    // 外面換了一則、清單重抓：輸入框跟著選到的那塊
    watch(chosen, territory => (query.value = territory ? optionText(territory) : ''), { immediate: true });

    const pendingAdd = ref<{ code: string; name: string } | null>(null);
    const addError = ref('');

    /** 成員屬於原本那塊：換領地就清掉，不然送出去是 400 */
    function pick(id: string) {
        if (id === territoryId.value) return;
        territoryId.value = id;
        memberId.value = '';
        pendingAdd.value = null;
        addError.value = '';
        emit('edited');
    }

    /** 完全對上一個選項（從清單點、或打完整）才算選了；打一半不動原本的選擇 */
    function onQuery() {
        const text = query.value.trim();
        // 只打名字也算：名稱不會重複（29.4，撞名 409）
        const hit = props.territories.find(t => optionText(t) === text) ?? props.territories.find(t => t.name === text);
        if (hit) pick(String(hit.id));
        else if (!text && props.noneLabel) pick('');
    }

    /** 離開輸入框時打的不是任何一塊：放回原本選的，畫面上才不會看起來選了其實沒選 */
    function onBlur() {
        if (!query.value.trim() && props.noneLabel) return pick('');
        query.value = chosen.value ? optionText(chosen.value) : '';
    }
    // #endregion

    // #region [P] 通知類型（成員）
    const members = computed(() => membersOf(props.territories, territoryId.value));
    const suggestions = computed(() => unusedSuggestions(members.value));
    const adding = ref(false);

    function pickMember(member: TerritoryMember) {
        memberId.value = memberId.value === String(member.id) ? '' : String(member.id);
        emit('edited');
    }

    /** 已馴服的那塊加通緝中的成員，整塊會翻回通緝中（29.4）：先講清楚、再按一次才加 */
    function askAdd(suggestion: { code: string; name: string }) {
        addError.value = '';
        if (chosen.value?.status === 'tamed') pendingAdd.value = suggestion;
        else void addMember(suggestion);
    }

    async function addMember(suggestion: { code: string; name: string }) {
        const territory = chosen.value;
        if (!territory || adding.value) return;
        adding.value = true;
        pendingAdd.value = null;
        try {
            const saved = await call(token => adminApi.createMember(token, territory.id, memberCreateBody({ ...suggestion, status: 'wanted', tamedIn: '' })));
            emit('territory-updated', saved.territory);
            memberId.value = String(saved.member.id);
            emit('edited');
        } catch (e) {
            addError.value = errorMessage(e);
        } finally {
            adding.value = false;
        }
    }
    // #endregion
</script>

<template>
    <div class="dd-target">
        <label class="dd-target__row">
            <span class="dd-target__label">領地</span>
            <input
                v-model="query"
                type="search"
                class="dd-target__search"
                :list="listId"
                :placeholder="noneLabel ? `打字找；清空＝${noneLabel}` : '打字找銀行、支付、電信'"
                :disabled="disabled"
                autocomplete="off"
                @input="onQuery"
                @blur="onBlur"
            />
            <datalist :id="listId">
                <option v-for="t in territories" :key="t.id" :value="optionText(t)" />
            </datalist>
        </label>

        <div v-if="chosen" class="dd-target__row" role="group" aria-label="哪種通知">
            <span class="dd-target__label">類型</span>
            <div class="dd-target__chips">
                <button
                    v-for="m in members"
                    :key="m.id"
                    type="button"
                    class="dd-target__chip"
                    :class="{ 'is-active': memberId === String(m.id) }"
                    :aria-pressed="memberId === String(m.id)"
                    :title="MEMBER_STATUS_LABELS[m.status]"
                    :disabled="disabled || adding"
                    @click="pickMember(m)"
                >
                    {{ m.name }}<span v-if="m.status === 'tamed'" class="dd-target__tamed" aria-label="已緝拿">✓</span>
                </button>
                <button
                    v-for="s in suggestions"
                    :key="s.code"
                    type="button"
                    class="dd-target__chip is-new"
                    :title="`這塊還沒有「${s.name}」：按了加成通緝中的成員並選它`"
                    :disabled="disabled || adding"
                    @click="askAdd(s)"
                >
                    ＋{{ s.name }}
                </button>
            </div>
        </div>

        <p v-if="pendingAdd && chosen" class="dd-target__confirm" role="alert">
            「{{ chosen.name }}」現在是已馴服：加了通緝中的「{{ pendingAdd.name }}」，整塊會翻回通緝中。
            <button type="button" class="dd-admin__btn" :disabled="adding" @click="addMember(pendingAdd)">加</button>
            <button type="button" class="dd-admin__btn dd-admin__btn--ghost" :disabled="adding" @click="pendingAdd = null">不加</button>
        </p>
        <p v-if="addError" class="dd-admin__error">{{ addError }}</p>
    </div>
</template>

<style lang="scss">
    .dd-target {
        @include setFlex(flex-start, stretch, 8px, column);

        &__row {
            @include setFlex(flex-start, flex-start, 6px 8px);
            font-size: var(--font-size-s);
        }
        &__label {
            flex-shrink: 0;
            min-width: 3em;
            padding-top: 4px;
            color: var(--vp-c-text-2);
        }
        &__search {
            flex: 1 1 auto;
            background: var(--vp-c-bg);
            min-width: 0;
            padding: 4px 10px;
            border: 1px solid var(--vp-c-divider);
            border-radius: 8px;
            color: var(--vp-c-text-1);
            font-size: var(--font-size-s);
        }
        &__chips {
            @include setFlex(flex-start, center, 6px);
            flex-wrap: wrap;
        }

        // 純色塊：選到的換品牌色，還沒有的（＋）只留字
        &__chip {
            background: var(--vp-c-default-soft);
            padding: 3px 10px;
            border: 0;
            border-radius: 999px;
            color: var(--vp-c-text-1);
            font-size: var(--font-size-s);
            cursor: pointer;

            &:hover:not(:disabled) { background: var(--vp-c-default-2); }
            &:disabled {
                cursor: not-allowed;
                opacity: 0.6;
            }
            &.is-active {
                background: var(--vp-c-brand-1);
                color: var(--vp-c-white);
            }
            &.is-new {
                background: transparent;
                color: var(--vp-c-text-2);

                &:hover:not(:disabled) { background: var(--vp-c-default-soft); }
            }
        }
        &__tamed {
            margin-left: 4px;
            font-size: var(--font-size-xs);
        }
        &__confirm {
            @include setFlex(flex-start, center, 6px 8px);
            flex-wrap: wrap;
            background: var(--vp-c-warning-soft);
            padding: 6px 10px;
            border-radius: 8px;
            font-size: var(--font-size-s);
        }
    }
</style>
