import { Button, Color, Graphics, instantiate, isValid, Label, Layout, Node, Toggle, ToggleContainer, UITransform, Vec3 } from 'cc';
import { primeReplayAudio } from '../../../Common/Code/Runtime/Replay/ReplayAudio';
import type { LegacyForm, LegacyFormManager } from '../../../Common/Code/Runtime/ui/LegacyFormManager';
import { archiveKind, readArchive, replayKind, type ArchiveChunk, type ReplayTarget } from '../../../Common/Code/Runtime/Replay/ReplayArchive';
import { ChengduReplayController, chengduArchiveFrames, loadChengduTileAssets } from './ChengduReplayController';
import { Chengdu1001SmallSettlementAdapter, type Chengdu1001RoundSettlementData } from '../../../Games/Mahjong/Chengdu1001/Code/Chengdu1001SmallSettlementAdapter';
import { ReplayGateway, type ClubMemberHistoryPage } from '../../../Common/Code/Runtime/Replay/ReplayGateway';
import { ProductionApiError } from '../../../Common/Code/Runtime/Activity/ProductionApiClient';
import { PdkReplayController, type PdkReplayTarget } from './PdkReplayController';
import { PdkCardPresenter } from '../../../Games/Poker/PDK/Common/Code/Runtime/Room/PdkCardPresenter';
import { StaticList } from '../../../Common/Code/UI/StaticList';
import { formatPdkRuleSummary } from '../../../Games/Poker/PDK/Common/Code/Rules/PdkRuleSummaryFormatter';

const MAHJONG_HISTORY_SETTLEMENT = 'history/mahjong/SmallSettlement';
const HISTORY_SMALL_SETTLEMENT = 'history/poker/SmallSettlement';
const HISTORY_PLAYED_HAND_GAP = 2;

interface HistoryEntry { readonly playerId?: number | string; readonly scoreDelta?: number; readonly name?: string;
    readonly remainingCards?: readonly number[]; readonly playedCards?: readonly number[];
    readonly playedHands?: ReadonlyArray<{ readonly playIndex?: number; readonly cards?: readonly number[] }> }
interface HistorySettlement { readonly roundNo?: number; readonly playVersion?: string; readonly entries?: readonly HistoryEntry[] }
interface HistoryItem { readonly roomId?: number | string; readonly lastSetId?: number; readonly playedAt?: string | number; readonly playVersion?: string; readonly settlement?: HistorySettlement | null }
interface HistoryPage { readonly items?: readonly HistoryItem[]; readonly nextBeforeRoomId?: number | string; readonly hasMore?: boolean;
    readonly totalCount?: number; readonly bigWinnerCount?: number }
interface HistoryRound { readonly roundNo?: number; readonly playVersion?: string; readonly settledAt?: string | number; readonly replayCode?: string; readonly settlement?: HistorySettlement | null }
interface HistoryDetail { readonly roomId?: number | string; readonly gameCode?: string; readonly playFamily?: string;
    readonly smallSettleTemplate?: string; readonly rounds?: ReadonlyArray<HistoryRound>;
    readonly ruleSnapshot?: Record<string, unknown>; readonly ruleFields?: readonly Record<string, unknown>[] }
interface HistoryOpenContext { readonly roomId?: number | string; readonly source?: 'HALL' | 'CLUB'; readonly returnForm?: string }
interface RecordsOpenContext { readonly source?: 'HALL' | 'CLUB' | 'CLUB_MEMBER'; readonly clubId?: number; readonly unionId?: number;
    readonly targetAccountId?: string; readonly targetDisplayId?: string; readonly targetName?: string }
interface MemberHistoryTarget { readonly clubId: number; readonly accountId: string; readonly displayId: string; readonly name: string }

/** Runtime binding for the 2.22 UILobbyRecords/Records prefab family. */
export class ReplayController {
    private readonly disposers: Array<() => void> = [];
    private form: LegacyForm | null = null;
    private pageIndex = 0;
    private cursors: number[] = [0];
    private currentPage: HistoryPage = {};
    private generation = 0;
    private loading = false;
    private selectedReplay: PdkReplayTarget | null = null;
    private replayLoading = false;
    private dateOffset = 0;
    private historyRoundIndex = -1;
    private historyDetail: HistoryDetail | null = null;
    private historyReplayTarget: PdkReplayTarget | null = null;
    private readonly replayUser: PdkReplayController;
    private readonly mahjongReplay: ChengduReplayController;
    private historyMahjong: Chengdu1001SmallSettlementAdapter | null = null;
    private mahjongHistoryGeneration = 0;
    private replayOpenGeneration = 0;
    private historyClubId = 0;
    private historyUnionId = 0;
    private memberHistoryTarget: MemberHistoryTarget | null = null;
    private memberHistoryReady = false;
    private recordsOpenPending = false;
    private readonly historyCards = new PdkCardPresenter();
    private recordsOpeningInputGated = false;
    private recordsOpeningInputToken = 0;
    private recordsOpeningInputTimer: ReturnType<typeof setTimeout> | null = null;

    public constructor(private readonly forms: LegacyFormManager, private readonly node: Node,
        private readonly api: ReplayGateway, private readonly playerId: string,
        private readonly error: (error: unknown) => void) {
        this.replayUser = new PdkReplayController(forms, api, playerId, error);
        this.mahjongReplay = new ChengduReplayController(forms, api, playerId, error);
    }

    public install(): void {
        this.replayUser.install();
        this.mahjongReplay.install();
        this.forms.register(MAHJONG_HISTORY_SETTLEMENT, { zOrder: 12, modal: true, lifecycle: {
            onShow: (form, detail) => { void this.renderMahjongHistory(form, this.object(detail) as HistoryDetail); },
            onClose: () => this.closeMahjongHistory(),
            onDestroy: () => this.closeMahjongHistory(),
        }});
        this.forms.register('UILobbyRecords', { zOrder: 10, lifecycle: {
            onCreate: form => this.bindRecords(form), onShow: form => {
                this.form = form; this.armRecordsOpeningInputGate();
                this.updateMemberPagination(form);
                if (this.memberHistoryTarget) {
                    this.renderMemberHeader(form, this.memberHistoryTarget);
                    this.renderState(form, '正在加载战绩…', Color.WHITE);
                } else {
                    const header = this.at(form.node, 'Top/Lb_Users')?.getComponent(Label);
                    if (header) {
                        header.overflow = Label.Overflow.NONE;
                        header.string = '大赢家次数:—';
                    }
                }
            },
            onLegacyEvent: (form, _payload, sourceNode, event) => this.onRecordsLegacyEvent(form, sourceNode, event),
            onClose: form => this.resetRecords(form), onDestroy: form => this.resetRecords(form),
        }});
        this.forms.register('UIGameStats', { zOrder: 11, lifecycle: {
            onCreate: form => this.clickAt(form.node, 'Popup/Btn_Close', () => this.forms.close('UIGameStats')),
        }});
        this.forms.register('UIMatchReplay', { zOrder: 11, lifecycle: {
            onCreate: form => this.clickAt(form.node, 'Btn_Return', () => this.forms.close('UIMatchReplay')),
        }});
        this.forms.register(HISTORY_SMALL_SETTLEMENT, { zOrder: 12, lifecycle: {
            onCreate: form => this.bindHistorySettlement(form),
            onShow: (form, detail) => { void this.renderHistorySettlement(form, this.object(detail) as HistoryDetail); },
        }});
        this.on('legacy-replay-room', value => { void this.room(value); });
        this.on('legacy-replay-play', value => { void this.play(value); });
        this.on('legacy-open-records', value => { void this.open(value); });
    }

    public async open(context?: unknown): Promise<void> {
        if (this.recordsOpenPending || this.forms.isShown('UILobbyRecords')) return;
        const entry = this.object(context) as RecordsOpenContext;
        const source = String(entry.source ?? '').toUpperCase();
        const isMember = source === 'CLUB_MEMBER' || entry.targetAccountId !== undefined;
        const clubId = Number(entry.clubId ?? 0);
        const accountId = String(entry.targetAccountId ?? '');
        this.memberHistoryTarget = null;
        this.memberHistoryReady = false;
        if (isMember) {
            if (source !== 'CLUB_MEMBER' || !Number.isSafeInteger(clubId) || clubId <= 0 || !/^[1-9]\d{0,18}$/.test(accountId)) {
                await this.forms.show('UIMessage_Drift', null, null, '缺少原亲友圈或查看对象，未读取战绩');
                return;
            }
            this.memberHistoryTarget = Object.freeze({ clubId, accountId,
                displayId: String(entry.targetDisplayId ?? ''), name: String(entry.targetName ?? '') });
        }
        this.historyClubId = source === 'CLUB' ? Math.max(0, clubId) : 0;
        this.historyUnionId = this.historyClubId > 0 ? Math.max(0, Number(entry.unionId ?? 0)) : 0;
        this.recordsOpenPending = true;
        try {
            const form = await this.forms.show('UILobbyRecords');
            if (!form) return;
            this.form = form; this.pageIndex = 0; this.cursors = [0]; this.dateOffset = 0; this.currentPage = {};
            this.updateDatePagination(form);
            this.updateMemberPagination(form);
            await this.loadPage(0);
        } catch (failure: unknown) {
            this.error(failure);
        } finally { this.recordsOpenPending = false; }
    }

    public async openAuthoritativeReplay(target: ReplayTarget): Promise<void> {
        if (!/^[1-9]\d*$/.test(String(target.roomId)) || !/^\d+$/.test(String(target.setId))) {
            await this.forms.show('UIMessage_Drift', null, null, '回放参数无效，请重新选择战绩');
            return;
        }
        primeReplayAudio();
        const request = ++this.replayOpenGeneration;
        try {
            const first = await this.api.chunks(target.roomId, target.setId, 0, 100) as ArchiveChunk;
            if (request !== this.replayOpenGeneration) return;
            const kind = archiveKind(first);
            if (kind === 'chengdu1001') await this.mahjongReplay.open(target, first);
            else if (kind === 'pdk') await this.replayUser.open(target, first);
            else throw new Error(first.events?.length ? '暂不支持该玩法的回放，或档案缺少玩法信息' : '本小局没有可播放的回放');
        } catch (failure: unknown) {
            if (request !== this.replayOpenGeneration) return;
            await this.forms.show('UIMessage_Drift', null, null, this.message(failure, '回放加载失败，请稍后重试'));
        }
    }

    public destroy(): void {
        ++this.replayOpenGeneration;
        this.closeMahjongHistory();
        this.generation += 1; this.loading = false; this.form = null; this.cancelRecordsOpeningInputGate();
        if (isValid(this.node, true) && (this.node as unknown as { _eventProcessor?: unknown })._eventProcessor) {
            for (const dispose of this.disposers.splice(0)) dispose();
        } else this.disposers.length = 0;
    }

    private bindRecords(form: LegacyForm): void {
        const releaseOpeningInput = (): void => { this.releaseRecordsOpeningInputGate(); };
        form.node.on(Node.EventType.TOUCH_START, releaseOpeningInput, this, true);
        form.node.on(Node.EventType.MOUSE_DOWN, releaseOpeningInput, this, true);
        this.disposers.push(() => {
            if (!form.node.isValid) return;
            form.node.off(Node.EventType.TOUCH_START, releaseOpeningInput, this, true);
            form.node.off(Node.EventType.MOUSE_DOWN, releaseOpeningInput, this, true);
        });
        this.ensureRecordFilterSelection(form);
        const dateNavigation = 'Top/Page/Date';
        this.ensureButtonAt(form.node, `${dateNavigation}/Btn_Previous`);
        this.ensureButtonAt(form.node, `${dateNavigation}/Btn_Next`);
        this.updateDatePagination(form);
        this.active(form.node, 'Right/Btn_Stats', true);
    }

    private ensureRecordFilterSelection(form: LegacyForm): void {
        const left = this.at(form.node, 'Left');
        const content = this.at(form.node, 'Left/View/Content');
        const all = this.at(form.node, 'Left/Dome')?.getComponent(Toggle);
        if (!left || !content || !all) return;
        const leftContainer = left.getComponent(ToggleContainer) ?? left.addComponent(ToggleContainer);
        const contentContainer = content.getComponent(ToggleContainer) ?? content.addComponent(ToggleContainer);
        leftContainer.allowSwitchOff = false; contentContainer.allowSwitchOff = false;
        const dynamic = (): Toggle[] => content.children.map(child => child.getComponent(Toggle)).filter(Boolean) as Toggle[];
        const bindings = new Map<Toggle, () => void>();
        let current: Toggle = all;
        let applying = false;
        let disposed = false;
        const apply = (selected: Toggle): void => {
            applying = true;
            leftContainer.allowSwitchOff = true; contentContainer.allowSwitchOff = true;
            try {
                all.isChecked = selected === all;
                for (const toggle of dynamic()) toggle.isChecked = toggle === selected;
                current = selected;
            } finally {
                leftContainer.allowSwitchOff = false;
                contentContainer.allowSwitchOff = false;
                applying = false;
            }
        };
        const bindDynamic = (node: Node): void => {
            const toggle = node.getComponent(Toggle); if (!toggle || bindings.has(toggle)) return;
            const changed = (): void => {
                if (applying || disposed) return;
                queueMicrotask(() => {
                    if (applying || disposed || !bindings.has(toggle)) return;
                    try {
                        if (toggle.isChecked) apply(toggle);
                        else apply(current === toggle ? toggle : current);
                    } catch (error: unknown) {
                        console.error('[RecordsFilter] selection reconciliation failed', error);
                    }
                });
            };
            toggle.node.on(Toggle.EventType.TOGGLE, changed, this); bindings.set(toggle, changed);
            apply(current);
        };
        const unbindDynamic = (node: Node): void => {
            const toggle = node.getComponent(Toggle); if (!toggle) return;
            const changed = bindings.get(toggle);
            if (changed && toggle.node.isValid) toggle.node.off(Toggle.EventType.TOGGLE, changed, this);
            bindings.delete(toggle);
            if (current === toggle) apply(all); else apply(current);
        };
        const allChanged = (): void => {
            if (applying) return;
            if (all.isChecked) apply(all); else apply(current === all ? all : current);
        };
        all.node.on(Toggle.EventType.TOGGLE, allChanged, this);
        content.on(Node.EventType.CHILD_ADDED, bindDynamic, this);
        content.on(Node.EventType.CHILD_REMOVED, unbindDynamic, this);
        for (const child of content.children) bindDynamic(child);
        apply(all);
        this.disposers.push(() => {
            disposed = true;
            if (all.node.isValid) all.node.off(Toggle.EventType.TOGGLE, allChanged, this);
            if (content.isValid) {
                content.off(Node.EventType.CHILD_ADDED, bindDynamic, this);
                content.off(Node.EventType.CHILD_REMOVED, unbindDynamic, this);
            }
            for (const [toggle, changed] of bindings) if (toggle.node.isValid) toggle.node.off(Toggle.EventType.TOGGLE, changed, this);
            bindings.clear();
        });
    }

    private onRecordsLegacyEvent(form: LegacyForm, sourceNode: Node, _event: unknown): void {
        if (this.recordsOpeningInputGated) return;
        if (sourceNode === this.at(form.node, 'Popup/Btn_Close')) this.forms.closeAfterPointer('UILobbyRecords');
        else if (sourceNode === this.at(form.node, 'Top/Page/Date/Btn_Previous')) void this.shiftDate(form, 1);
        else if (sourceNode === this.at(form.node, 'Top/Page/Date/Btn_Next')) void this.shiftDate(form, -1);
        else if (this.memberHistoryTarget) return; // Scoped member history has no private replay or personal stats controls.
        else if (sourceNode === this.at(form.node, 'Right/Btn_Replay')) void this.forms.show('UIReplayCode');
        else if (sourceNode === this.at(form.node, 'Right/Btn_Stats')) void this.forms.show('UIGameStats');
    }

    private armRecordsOpeningInputGate(): void {
        const token = ++this.recordsOpeningInputToken;
        if (this.recordsOpeningInputTimer !== null) clearTimeout(this.recordsOpeningInputTimer);
        this.recordsOpeningInputGated = true;
        this.recordsOpeningInputTimer = setTimeout(() => {
            if (token !== this.recordsOpeningInputToken) return;
            this.recordsOpeningInputTimer = null;
            this.recordsOpeningInputGated = false;
        }, 0);
    }
    private releaseRecordsOpeningInputGate(): void {
        if (this.recordsOpeningInputTimer !== null) clearTimeout(this.recordsOpeningInputTimer);
        this.recordsOpeningInputTimer = null;
        this.recordsOpeningInputGated = false;
    }
    private cancelRecordsOpeningInputGate(): void {
        this.recordsOpeningInputToken += 1;
        this.releaseRecordsOpeningInputGate();
    }

    private ensureButtonAt(root: Node, path: string): void {
        const node = this.at(root, path);
        if (!node) return;
        const button = node.getComponent(Button) ?? node.addComponent(Button);
        button.interactable = true;
    }
    private bindHistorySettlement(form: LegacyForm): void {
        const close = form.find('Bottom/Btn/Btn_Return') ?? this.desc(form.node, 'Btn_Return');
        close?.on(Button.EventType.CLICK, () => this.forms.close(form.path), this);
        this.clickAt(form.node, 'Bottom/Page/Btn_Previous', () => { void this.shiftHistoryRound(form, -1); });
        this.clickAt(form.node, 'Bottom/Page/Btn_Next', () => { void this.shiftHistoryRound(form, 1); });
        this.click(form.node, 'Btn_Replay', () => {
            if (this.historyReplayTarget) void this.openAuthoritativeReplay(this.historyReplayTarget);
            else this.error(new Error('当前小局回放码不可用'));
        });
    }
    private resetRecords(form: LegacyForm): void {
        this.generation += 1; this.loading = false; this.form = null; this.pageIndex = 0;
        this.cursors = [0]; this.currentPage = {}; this.selectedReplay = null; this.replayLoading = false;
        this.dateOffset = 0;
        this.cancelRecordsOpeningInputGate();
        this.historyClubId = 0; this.historyUnionId = 0;
        this.memberHistoryTarget = null; this.memberHistoryReady = false;
        this.updateMemberPagination(form);
        this.clearGenerated(form.node); this.replayButtonLabel(form, '查看他人回放');
    }

    private async nextPage(): Promise<void> {
        if (this.loading || !this.currentPage.hasMore) return;
        const next = Number(this.currentPage.nextBeforeRoomId ?? 0);
        if (!Number.isSafeInteger(next) || next <= 0) return;
        const target = this.pageIndex + 1; this.cursors[target] = next; await this.loadPage(target);
    }
    private async previousPage(): Promise<void> { if (!this.loading && this.pageIndex > 0) await this.loadPage(this.pageIndex - 1); }

    private async loadPage(index: number): Promise<void> {
        const form = this.form; if (!form?.isShown() || this.loading) return;
        const cursor = this.cursors[index]; if (!Number.isSafeInteger(cursor) || cursor < 0) return;
        const generation = ++this.generation; this.loading = true;
        const member = this.memberHistoryTarget;
        this.updateMemberPagination(form);
        if (member) this.renderMemberHeader(form, member);
        this.renderState(form, '正在加载战绩…', Color.WHITE);
        try {
            const range = member ? this.clubMemberDateRange() : this.dateRange();
            if (member) {
                const page = await this.api.clubMemberHistory(member.clubId, member.accountId, cursor, 20, range.startAt, range.endAt);
                if (!this.accept(generation, form) || this.memberHistoryTarget !== member) return;
                this.validateMemberPage(page, member, cursor);
                this.pageIndex = index;
                this.currentPage = { hasMore: page.hasMore, nextBeforeRoomId: page.nextBeforeRoomId };
                this.memberHistoryReady = true;
                this.renderMemberPage(form, member, page);
                return;
            }
            const page = this.object(await this.api.history(
                cursor, 20, range.startAt, range.endAt, this.historyClubId,
            )) as HistoryPage;
            if (!this.accept(generation, form)) return;
            this.pageIndex = index; this.currentPage = page;
            await this.renderPage(form, page, generation);
            if (!this.accept(generation, form)) return;
            this.node.emit('legacy-history-loaded', { page: index + 1,
                itemCount: Array.isArray(page.items) ? page.items.length : 0,
                hasMore: Boolean(page.hasMore), nextBeforeRoomId: Number(page.nextBeforeRoomId ?? 0) });
        } catch (failure: unknown) {
            if (!this.accept(generation, form)) return;
            this.currentPage = {};
            if (member) {
                this.memberHistoryReady = false;
                this.renderMemberHeader(form, member);
                this.renderState(form, this.memberHistoryError(failure), new Color(255, 205, 205, 255));
                return;
            }
            this.renderState(form, this.message(failure, '战绩加载失败，请稍后重试'), new Color(255, 205, 205, 255));
            this.node.emit('legacy-history-failed', { page: index + 1, message: this.message(failure, '战绩加载失败') });
            this.error(failure);
        } finally {
            if (generation === this.generation) {
                this.loading = false;
                this.updateMemberPagination(form);
            }
        }
    }

    private async renderPage(form: LegacyForm, page: HistoryPage, generation: number): Promise<void> {
        const content = form.find('Right/View/Content');
        if (!content) throw new Error('Records/Right/View/Content contract is missing');
        this.clearGenerated(form.node);
        const rows = Array.isArray(page.items) ? page.items : [];
        this.selectedReplay = null;
        const totalCount = Math.max(0, Number(page.totalCount ?? rows.length));
        const bigWinnerCount = Math.max(0, Number(page.bigWinnerCount ?? 0));
        this.textAt(form.node, 'Top/Lb_Users', `大赢家次数:${bigWinnerCount}`);
        if (!rows.length) { this.renderState(form, '暂无战绩', new Color(225, 235, 242, 255)); return; }
        const template = form.find('Right/View/Dome');
        if (!template) throw new Error('Records/Right/View/Dome contract is missing');
        rows.forEach((row, offset) => {
            const item = instantiate(template), roomId = Number(row.roomId ?? 0);
            item.name = `runtime-record-${roomId || offset}`;
            item.active = true;
            const settlement = this.object(row.settlement) as HistorySettlement;
            const entries = Array.isArray(settlement.entries) ? settlement.entries : [];
            const own = entries.find(entry => String(entry.playerId ?? '') === this.playerId);
            const score = Number(own?.scoreDelta ?? 0), played = this.date(row.playedAt);
            this.label(item, 'Lb_Date', played.date); this.label(item, 'Lb_Time', played.time);
            this.label(item, 'Lb_Users', entries.length ? entries.map(entry => `ID:${entry.playerId ?? ''}`).join('  ') : '对局成员');
            this.label(item, 'Lb_Version', `版本 ${row.playVersion ?? settlement.playVersion ?? '-'}`);
            this.label(item, 'Lb_Score', score > 0 ? `+${score}` : '');
            this.label(item, 'Lb_Detail', score < 0 ? String(score) : score === 0 ? '0' : '');
            this.label(item, 'Lb_Room', `房间:${roomId || '-'}`);
            const target = this.replayTarget(row);
            if (!this.selectedReplay && target) this.selectedReplay = target;
            this.click(item, 'Btn_Details', () => { if (target) this.selectedReplay = target;
                void this.room({ roomId, source: 'HALL', returnForm: 'UILobbyRecords' }); }, false);
            content.addChild(item);
        });
        content.getComponent(Layout)?.updateLayout();
    }

    private validateMemberPage(page: ClubMemberHistoryPage, target: MemberHistoryTarget, cursor: number): void {
        // An old or misconfigured server must not render the caller's personal
        // history as the selected member's record, even if the item shape matches.
        if (page?.scope !== 'CLUB_MEMBER' || page.clubId !== target.clubId || page.targetAccountId !== target.accountId
            || typeof page.player?.displayId !== 'string' || typeof page.player?.nickname !== 'string'
            || !Array.isArray(page.items) || page.items.length > 20 || typeof page.hasMore !== 'boolean'
            || !Number.isSafeInteger(page.totalCount) || page.totalCount < page.items.length
            || !Number.isSafeInteger(page.bigWinnerCount) || page.bigWinnerCount < 0 || page.bigWinnerCount > page.totalCount
            || !Number.isFinite(page.totalTargetScore)
            || page.items.some(row => !Number.isSafeInteger(row?.roomId) || row.roomId <= 0 || !Number.isFinite(row.targetScore))
            || (page.hasMore && (!Number.isSafeInteger(page.nextBeforeRoomId) || page.nextBeforeRoomId <= 0
                || (cursor > 0 && page.nextBeforeRoomId >= cursor)))) {
            throw new Error('亲友圈目标战绩未通过身份校验');
        }
    }

    private renderMemberHeader(form: LegacyForm, target: MemberHistoryTarget, page?: ClubMemberHistoryPage): void {
        const node = this.at(form.node, 'Top/Lb_Users');
        const label = node?.getComponent(Label);
        if (!node || !label) return;
        label.overflow = Label.Overflow.SHRINK;
        label.enableWrapText = false;
        node.getComponent(UITransform)?.setContentSize(510, 40);
        const displayId = page?.player.displayId || target.displayId;
        const name = page?.player.nickname || target.name || '所选玩家';
        label.string = `${name}${displayId ? `（ID:${displayId}）` : ''}${page
            ? ` · ${page.totalCount} 场 · 大赢家 ${page.bigWinnerCount} 次 · 总分 ${this.memberScore(page.totalTargetScore)}` : ' · 战绩'}`;
    }

    private renderMemberPage(form: LegacyForm, target: MemberHistoryTarget, page: ClubMemberHistoryPage): void {
        this.selectedReplay = null;
        this.renderMemberHeader(form, target, page);
        if (!page.items.length) {
            this.renderState(form, '该玩家在本亲友圈这天没有战绩', new Color(225, 235, 242, 255));
            return;
        }
        const content = form.find('Right/View/Content');
        const template = form.find('Right/View/Dome');
        if (!content || !template) throw new Error('Records 预制体缺少记录列表');
        this.clearGenerated(form.node);
        const { nickname, displayId } = page.player;
        for (const row of page.items) {
            const item = instantiate(template);
            item.name = `runtime-record-${row.roomId}`;
            item.active = true;
            const played = this.date(row.playedAt, 'Asia/Shanghai');
            this.label(item, 'Lb_Date', played.date);
            this.label(item, 'Lb_Time', played.time);
            this.label(item, 'Lb_Users', nickname || target.name || '所选玩家');
            this.label(item, 'Lb_Version', displayId ? `ID:${displayId}` : '本亲友圈');
            this.label(item, 'Lb_Room', String(row.roomId));
            this.label(item, 'Lb_Score', row.targetScore > 0 ? this.memberScore(row.targetScore) : '');
            this.label(item, 'Lb_Detail', row.targetScore <= 0 ? this.memberScore(row.targetScore) : '');
            this.active(item, 'Btn_Details', false);
            this.active(item, 'RoundBar', false);
            content.addChild(item);
        }
        content.getComponent(Layout)?.updateLayout();
    }

    private memberScore(score: number): string { return score > 0 ? `+${score}` : String(score); }

    private memberHistoryError(error: unknown): string {
        if (error instanceof ProductionApiError) {
            if (error.status === 403) return '你没有权限查看该玩家在本亲友圈的战绩';
            if (error.status === 404) return '当前服务尚未启用亲友圈成员战绩';
        }
        return '无法读取该玩家在本亲友圈的战绩，请稍后重试';
    }

    private updateMemberPagination(form: LegacyForm): void {
        const right = form.find('Right');
        if (!right) return;
        const scoped = this.memberHistoryTarget !== null;
        this.active(form.node, 'Right/Btn_Stats', !scoped);
        this.active(form.node, 'Right/Btn_Replay', !scoped);
        let pager = right.getChildByName('ClubMemberRecordsPager');
        if (!scoped) {
            if (pager) pager.active = false;
            return;
        }
        if (!pager) {
            pager = new Node('ClubMemberRecordsPager'); pager.layer = right.layer;
            pager.addComponent(UITransform).setContentSize(585, 60);
            pager.setPosition(0, -650, 0); right.addChild(pager);
            const addButton = (name: string, x: number, caption: string, action: () => void): void => {
                const node = new Node(name); node.layer = right.layer;
                node.addComponent(UITransform).setContentSize(150, 48);
                const graphic = node.addComponent(Graphics);
                graphic.fillColor = new Color(21, 108, 157, 255); graphic.roundRect(-75, -24, 150, 48, 10); graphic.fill();
                node.addComponent(Button);
                const text = new Node('Caption'); text.layer = right.layer;
                const label = text.addComponent(Label); label.string = caption; label.fontSize = 23; label.lineHeight = 27;
                node.addChild(text); pager!.addChild(node); node.setPosition(x, 0, 0);
                // The legacy page's authored Stats and Replay sprites contain
                // baked labels; don't repurpose or overlay those buttons.
                node.on(Button.EventType.CLICK, action, this);
            };
            addButton('Previous', -225, '上一页', () => { if (this.memberHistoryReady) void this.previousPage(); });
            addButton('Next', 225, '下一页', () => { if (this.memberHistoryReady) void this.nextPage(); });
            const indicator = new Node('PageLabel'); indicator.layer = right.layer;
            const label = indicator.addComponent(Label); label.fontSize = 21; label.lineHeight = 25;
            pager.addChild(indicator);
        }
        pager.active = true;
        const ready = this.memberHistoryReady && !this.loading;
        for (const [name, enabled] of [['Previous', ready && this.pageIndex > 0], ['Next', ready && this.currentPage.hasMore === true]] as const) {
            const node = pager.getChildByName(name);
            const button = node?.getComponent(Button);
            const label = node?.getChildByName('Caption')?.getComponent(Label);
            if (button) button.interactable = enabled;
            if (label) label.color = enabled ? Color.WHITE : new Color(160, 185, 203, 255);
        }
        this.textAt(pager, 'PageLabel', this.memberHistoryReady ? `第 ${this.pageIndex + 1} 页` : '');
    }

    private renderState(form: LegacyForm, text: string, color: Color): void {
        const content = form.find('Right/View/Content'); if (!content) return;
        this.clearGenerated(form.node);
        const node = new Node('runtime-record-state'); node.addComponent(UITransform).setContentSize(900, 120);
        const label = node.addComponent(Label); label.string = text; label.fontSize = 28; label.lineHeight = 36;
        label.color = color; label.horizontalAlign = Label.HorizontalAlign.CENTER; label.verticalAlign = Label.VerticalAlign.CENTER;
        content.addChild(node); content.getComponent(Layout)?.updateLayout();
    }

    private async room(value: unknown): Promise<void> {
        const context = this.object(value) as HistoryOpenContext;
        const roomId = String(context.roomId ?? ''); if (!/^\d+$/.test(roomId) || roomId === '0') return;
        try { const detail = this.object(await this.api.room(roomId)) as HistoryDetail;
            const play = detail.rounds?.[0]?.playVersion ?? detail.rounds?.[0]?.settlement?.playVersion;
            const formPath = replayKind(detail.gameCode, detail.playFamily, play) === 'chengdu1001'
                ? MAHJONG_HISTORY_SETTLEMENT : HISTORY_SMALL_SETTLEMENT;
            await this.forms.show(formPath, { ...detail, recordContext: {
                source: context.source ?? 'HALL', returnForm: context.returnForm ?? 'UILobbyRecords', roomId,
            }});
            this.node.emit('legacy-room-history-loaded', { roomId, source: context.source ?? 'HALL',
                gameCode: detail.gameCode ?? '', playFamily: detail.playFamily ?? '',
                settlementForm: formPath, templateId: 'SmallSettlement' }); }
        catch (failure: unknown) { this.error(failure); }
    }

    private closeMahjongHistory(): void {
        ++this.mahjongHistoryGeneration;
        this.historyMahjong?.dispose();
        this.historyMahjong = null;
    }

    private async renderMahjongHistory(form: LegacyForm, detail: HistoryDetail): Promise<void> {
        this.closeMahjongHistory();
        const generation = this.mahjongHistoryGeneration;
        const current = (): boolean => generation === this.mahjongHistoryGeneration && form.isShown();
        const top = form.find('Small/Top');
        const body = form.find('Small');
        if (body) body.active = false;
        if (!top || !body) {
            this.forms.close(form.path);
            this.error(new Error('麻将战绩预制体缺少内容节点'));
            return;
        }
        const roomId = String(detail.roomId ?? '');
        const rounds = (detail.rounds ?? []).filter(round => Number(round.roundNo) > 0);
        const roundLimit = Math.max(Number(detail.ruleSnapshot?.roundCount ?? detail.ruleSnapshot?.setCount ?? 0) || 0,
            ...rounds.map(round => Number(round.roundNo)));
        const summary = detail.ruleSnapshot?.referenceRuleSummary;
        const ruleText = Array.isArray(summary) ? summary.map(String).join(' · ') : '成都麻将';
        const pages = rounds.map(round => ({
            roomId, stateVersion: 0, currentRound: Number(round.roundNo), totalRounds: roundLimit,
            settledAtText: this.date(round.settledAt).full, ruleText, canContinue: false,
            players: (round.settlement?.entries ?? []).filter(entry => Number(entry.playerId) > 0 && Number.isFinite(entry.scoreDelta)).map(entry => ({
                playerId: String(entry.playerId), displayName: entry.name || `玩家${entry.playerId}`,
                scoreDelta: Number(entry.scoreDelta), detailLines: [],
            })),
        } satisfies Chengdu1001RoundSettlementData)).filter(page => page.players.length >= 2 && page.players.length <= 4);
        if (!pages.length) {
            this.forms.close(form.path);
            await this.forms.show('UIMessage_Drift', null, null, '没有可显示的麻将结算');
            return;
        }
        let selected: ReplayTarget | null = null;
        const headerPart = (name: string, x: number, width: number): Node => {
            const node = top.getChildByName(name) ?? new Node(name); node.layer = top.layer;
            if (!node.parent) top.addChild(node);
            (node.getComponent(UITransform) ?? node.addComponent(UITransform)).setContentSize(width, 44);
            node.setPosition(x, 0, 0);
            return node;
        };
        const caption = (node: Node): Label => {
            const label = node.getComponent(Label) ?? node.addComponent(Label);
            label.fontSize = 23; label.lineHeight = 31; label.horizontalAlign = Label.HorizontalAlign.CENTER;
            return label;
        };
        const codeText = caption(headerPart('HistoryReplayCode', 550, 240)); codeText.string = '';
        const replayNode = headerPart('HistoryReplayButton', 925, 160);
        const replayLabel = caption(replayNode); replayLabel.string = '查看回放';
        replayLabel.color = new Color(170, 255, 198, 255);
        const replayBtn = replayNode.getComponent(Button) ?? replayNode.addComponent(Button);
        replayBtn.interactable = false;
        replayNode.off(Button.EventType.CLICK, undefined, this);
        replayNode.on(Button.EventType.CLICK, () => { if (selected) void this.openAuthoritativeReplay(selected); }, this);
        const cached = new Map<number, Promise<ArchiveChunk>>();
        try {
            const { atlas, art } = await loadChengduTileAssets();
            if (!current()) return;
            const adapter = this.historyMahjong = new Chengdu1001SmallSettlementAdapter(form.node, {
                continueGame: () => this.forms.close(form.path), exitRoom: () => this.forms.close(form.path),
            }, atlas, art);
            const rendering = adapter.render(pages[0], {
                history: pages, closeHistory: () => this.forms.close(form.path), startAtFirst: true,
                historyPageChanged: page => {
                    if (!current()) return;
                    const info = rounds.find(round => Number(round.roundNo) === page.currentRound);
                    const target = selected = { roomId, setId: String(page.currentRound - 1) };
                    const code = String(info?.replayCode ?? '');
                    codeText.string = code ? `回放码:${code}` : '回放码:--';
                    replayBtn.interactable = true;
                    if (page.stateVersion > 0) return;
                    let request = cached.get(page.currentRound);
                    if (!request) {
                        request = readArchive(this.api, target);
                        cached.set(page.currentRound, request);
                    }
                    void request.then(archive => {
                        if (!current()) return;
                        const snapshot = chengduArchiveFrames(archive, target).reverse().find(frame => frame.snapshot.roundScored)?.snapshot;
                        if (!snapshot) return;
                        return adapter.enrichHistoryPage({
                            ...page, stateVersion: snapshot.stateVersion,
                            totalRounds: Math.max(page.totalRounds, snapshot.totalRounds),
                            players: Object.entries(snapshot.seats).map(([seatId, seat]) => {
                                const saved = page.players.find(player => player.playerId === String(seat.playerId));
                                const winIndex = (snapshot.winningOrder ?? []).indexOf(Number(seatId));
                                const raw = snapshot.roundScoreDelta?.[String(seat.playerId)];
                                return {
                                    playerId: String(seat.playerId), displayName: seat.displayName || saved?.displayName || `玩家${seat.playerId}`,
                                    avatarUrl: seat.avatarUrl,
                                    scoreDelta: Number(raw ?? saved?.scoreDelta ?? 0) / (snapshot.scoreScale === 100 ? 100 : 1),
                                    detailLines: [], handTiles: seat.cards?.filter(tile => tile > 0),
                                    melds: (snapshot.melds?.[seatId] ?? []).map(meld => ({
                                        tiles: meld.tiles, concealed: meld.operation === 'GANG' && meld.sourceSeat === Number(seatId),
                                    })),
                                    winningSequence: winIndex < 0 ? undefined : winIndex + 1,
                                };
                            }),
                        });
                    }).catch(() => { cached.delete(page.currentRound); });
                },
            });
            if (current()) body.active = true;
            await rendering;
        } catch (failure: unknown) {
            if (current()) { this.forms.close(form.path); this.error(failure); }
        }
    }

    private async renderHistorySettlement(form: LegacyForm, detail: HistoryDetail): Promise<void> {
        const rounds = Array.isArray(detail.rounds) ? detail.rounds : [];
        this.historyDetail = detail;
        this.historyRoundIndex = 0;
        await this.renderHistoryRound(form, detail, rounds, this.historyRoundIndex);
    }

    private async renderHistoryRound(form: LegacyForm, detail: HistoryDetail,
                                     rounds: readonly HistoryRound[], index: number): Promise<void> {
        const round = rounds[index];
        const settlement = round?.settlement ?? {};
        const entries = Array.isArray(settlement.entries) ? settlement.entries : [];
        this.label(form.node, 'Lb_RoomId', `房号:${detail.roomId ?? '-'}`);
        this.label(form.node, 'RoundLabel', `局数:${round?.roundNo ?? rounds.length}`);
        this.label(form.node, 'Lb_Time', this.date(round?.settledAt).full);
        const directCode = String(round?.replayCode ?? '');
        const hasDirectCode = /^(?:\d{6}|\d{7}|\d{8}|\d{11})$/.test(directCode);
        this.label(form.node, 'Lb_PlaybackCode', hasDirectCode
            ? `回放码:${directCode}` : '回放码:暂不可用');
        const configuredRoundCount = Number(detail.ruleSnapshot?.roundCount
            ?? detail.ruleSnapshot?.setCount ?? 0);
        const completedRoundNo = Number(round?.roundNo ?? 0);
        const roundLimit = Number.isSafeInteger(configuredRoundCount) && configuredRoundCount > 0
            ? configuredRoundCount
            : Math.max(0, ...rounds.map(value => Number(value.roundNo ?? 0)).filter(Number.isFinite));
        // Page labels describe the authoritative hand number, not the compacted
        // array index. An unfinished/corrupt settlement can be filtered out, but
        // that must never turn an 8-round room into a misleading "1/7" record.
        this.textAt(form.node, 'Bottom/Page/Label', completedRoundNo > 0 && roundLimit > 0
            ? `${completedRoundNo}/${roundLimit}` : '0/0');
        this.textAt(form.node, 'Bottom/Bg_Rule/Label', formatPdkRuleSummary(detail.ruleSnapshot, detail.ruleFields));
        const previousPage = this.at(form.node, 'Bottom/Page/Btn_Previous')?.getComponent(Button);
        const nextPage = this.at(form.node, 'Bottom/Page/Btn_Next')?.getComponent(Button);
        if (previousPage) previousPage.interactable = index > 0;
        if (nextPage) nextPage.interactable = index < rounds.length - 1;
        this.active(form.node, 'Btn_Continue', false);
        this.active(form.node, 'Btn_FinalSettlement', false);
        this.active(form.node, 'Btn_Final', false);
        this.active(form.node, 'Btn_ReturnLobby', false);
        this.active(form.node, 'Btn_Return', true);
        this.textAt(form.node, 'Bottom/Btn/Btn_Return/Label', '返 回');
        const roomId = String(detail.roomId ?? '');
        const roundNo = Number(round?.roundNo ?? index + 1);
        const setId = String(Math.max(0, roundNo - 1));
        // Replay chunks are addressed by roomId/setId. A short replay code is
        // display/share metadata and must never disable playback of a valid round.
        this.historyReplayTarget = /^\d+$/.test(roomId) && roomId !== '0'
            ? { roomId, setId } : null;
        this.active(form.node, 'Btn_Replay', true);
        const replayButton = this.desc(form.node, 'Btn_Replay')?.getComponent(Button);
        if (replayButton) replayButton.interactable = Boolean(this.historyReplayTarget);
        if (!hasDirectCode && /^\d+$/.test(roomId) && roomId !== '0') {
            try {
                const response = this.object(await this.api.currentReplayCode(roomId, setId));
                if (!form.isShown()) return;
                const code = String(response.code ?? '');
                if (/^(?:\d{6}|\d{7}|\d{8}|\d{11})$/.test(code)) {
                    this.label(form.node, 'Lb_PlaybackCode', `回放码:${code}`);
                    this.historyReplayTarget = { roomId, setId };
                    if (replayButton) replayButton.interactable = true;
                } else this.label(form.node, 'Lb_PlaybackCode', '回放码:暂不可用');
            } catch {
                if (form.isShown()) this.label(form.node, 'Lb_PlaybackCode', '回放码:暂不可用');
            }
        }
        this.label(form.node, 'ReturnLobbyLabel', '关闭');
        this.active(form.node, 'Btn_Share', false);
        const content = this.desc(form.node, 'Content');
        const list = content?.getComponent(StaticList);
        if (!list) throw new Error('历史小结算缺少 StaticList');
        list.setData(entries, (item, entry: HistoryEntry) => {
            const score = this.cumulativeScore(rounds, index, entry.playerId);
            this.label(item, 'Head/Label', String(entry.name ?? `玩家${entry.playerId ?? ''}`));
            this.active(item, 'Score/Lb_Lose', score < 0);
            this.active(item, 'Score/Lb_Win', score >= 0);
            this.label(item, 'Score/Lb_Lose', score < 0 ? String(score) : '');
            this.label(item, 'Score/Lb_Win', score >= 0 ? `+${score}` : '');
            const remaining = Array.isArray(entry.remainingCards) ? entry.remainingCards.map(Number).filter(Number.isFinite) : [];
            const playedHands = Array.isArray(entry.playedHands) ? entry.playedHands : [];
            this.active(item, 'RemCards', remaining.length > 0);
            this.label(item, 'RemCards/Count/Label', `余:${remaining.length}`);
            void this.renderHistoryRemainingCards(item, remaining);
            this.active(item, 'PlayedCards', playedHands.some(hand => Array.isArray(hand.cards) && hand.cards.length > 0));
            void this.renderHistoryPlayedCards(item, playedHands);
            this.active(item, 'Pattern', false);
            this.active(item, 'CloseDoor', false);
        });
    }

    private cumulativeScore(rounds: readonly HistoryRound[], index: number,
                            playerId: number | string | undefined): number {
        const key = String(playerId ?? '');
        let total = 0;
        for (let roundIndex = 0; roundIndex <= index && roundIndex < rounds.length; roundIndex += 1) {
            const entries = rounds[roundIndex]?.settlement?.entries;
            if (!Array.isArray(entries)) continue;
            const entry = entries.find(candidate => String(candidate.playerId ?? '') === key);
            const delta = Number(entry?.scoreDelta ?? 0);
            if (Number.isFinite(delta)) total += delta;
        }
        return total;
    }

    private async renderHistoryRemainingCards(item: Node, values: readonly number[]): Promise<void> {
        const parent = this.at(item, 'RemCards/Cards'); if (!parent) return;
        const template = parent.getChildByName('Card');
        const layout = parent.getComponent(Layout);
        const step = this.historyCardStep(parent, template);
        const origin = template?.position.clone() ?? new Vec3();
        const sorted = this.sortedHistoryCards(values);
        for (const child of [...parent.children]) if (child.name.startsWith('HistoryRemain_')) child.destroy();
        if (template) template.active = false;
        if (layout) layout.enabled = false;
        for (const [index, value] of sorted.entries()) {
            const slot = await this.createHistoryCardSlot(parent, template, value, `HistoryRemain_${index}`);
            if (!slot) return;
            slot.setPosition(origin.x - (sorted.length - 1 - index) * step, origin.y, origin.z);
        }
    }

    private async renderHistoryPlayedCards(item: Node,
        source: ReadonlyArray<{ readonly playIndex?: number; readonly cards?: readonly number[] }>): Promise<void> {
        const parent = this.at(item, 'PlayedCards'); if (!parent) return;
        const cardTemplate = parent.getChildByName('Card');
        const countTemplate = parent.getChildByName('Count');
        const layout = parent.getComponent(Layout);
        const step = this.historyCardStep(parent, cardTemplate);
        const origin = cardTemplate?.position.clone() ?? new Vec3();
        const countOffset = countTemplate
            ? new Vec3(countTemplate.position.x - origin.x, countTemplate.position.y - origin.y,
                countTemplate.position.z - origin.z) : new Vec3();
        for (const child of [...parent.children]) {
            if (child.name.startsWith('HistoryPlayed_') || child.name.startsWith('HistoryPlayCount_')) child.destroy();
        }
        if (cardTemplate) cardTemplate.active = false;
        if (countTemplate) countTemplate.active = false;
        if (layout) layout.enabled = false;
        const hands = source.map((hand, order) => ({
            playIndex: Number.isSafeInteger(Number(hand.playIndex)) && Number(hand.playIndex) > 0
                ? Number(hand.playIndex) : order + 1,
            cards: Array.isArray(hand.cards) ? hand.cards.map(Number).filter(Number.isFinite) : [],
        })).filter(hand => hand.cards.length > 0).sort((left, right) => left.playIndex - right.playIndex);
        let nextHandX = origin.x;
        const renderedWidth = (cardTemplate?.getComponent(UITransform)?.contentSize.width ?? step)
            * Math.abs(cardTemplate?.scale.x ?? 1);
        for (const hand of hands) {
            const cards = this.sortedHistoryCards(hand.cards);
            let lastCardX = nextHandX;
            for (const [index, value] of cards.entries()) {
                const slot = await this.createHistoryCardSlot(parent, cardTemplate, value,
                    `HistoryPlayed_${hand.playIndex}_${index}`);
                if (!slot) return;
                lastCardX = nextHandX + index * step;
                slot.setPosition(lastCardX, origin.y, origin.z);
            }
            if (countTemplate) {
                const count = instantiate(countTemplate);
                count.name = `HistoryPlayCount_${hand.playIndex}`;
                count.active = true;
                count.setPosition(lastCardX + countOffset.x, origin.y + countOffset.y, origin.z + countOffset.z);
                parent.addChild(count);
                this.label(count, 'Label', String(hand.playIndex));
            }
            nextHandX = lastCardX + renderedWidth + HISTORY_PLAYED_HAND_GAP;
        }
    }

    private async createHistoryCardSlot(parent: Node, template: Node | null,
        value: number, name: string): Promise<Node | null> {
        if (!template || !parent.isValid) return null;
        const slot = instantiate(template); slot.name = name; slot.active = true;
        const card = await this.historyCards.create(slot, value);
        if (!parent.isValid || !slot.isValid) { if (slot.isValid) slot.destroy(); return null; }
        parent.addChild(slot);
        const target = slot.getComponent(UITransform)?.contentSize;
        const source = card.getComponent(UITransform)?.contentSize;
        card.setPosition(0, 0, 0);
        card.setScale(target && source && source.width > 0 ? target.width / source.width : 1,
            target && source && source.height > 0 ? target.height / source.height : 1, 1);
        return slot;
    }

    private historyCardStep(parent: Node, template: Node | null): number {
        const width = template?.getComponent(UITransform)?.contentSize.width ?? 0;
        const step = width + (parent.getComponent(Layout)?.spacingX ?? 0);
        return step > 0 ? step : Math.max(1, width * 0.3);
    }

    private sortedHistoryCards(values: readonly number[]): number[] {
        return [...values].sort((left, right) => {
            const rank = (card: number): number => {
                const value = card > 500 ? card - 500 : card;
                return value >= 100 ? value % 100 : value & 0x0f;
            };
            const color = (card: number): number => {
                const value = card > 500 ? card - 500 : card;
                return value >= 100 ? Math.floor(value / 100) : value & 0xf0;
            };
            return rank(right) - rank(left) || color(right) - color(left);
        });
    }

    private async shiftHistoryRound(form: LegacyForm, delta: number): Promise<void> {
        const detail = this.historyDetail;
        if (!detail) return;
        const rounds = Array.isArray(detail.rounds) ? detail.rounds : [];
        const next = Math.max(0, Math.min(rounds.length - 1, this.historyRoundIndex + delta));
        if (!rounds.length || next === this.historyRoundIndex) return;
        this.historyRoundIndex = next;
        await this.renderHistoryRound(form, detail, rounds, next);
    }

    private async play(value: unknown): Promise<void> {
        const packet = this.object(value);
        try { this.node.emit('legacy-replay-loaded', await this.api.chunks(String(packet.roomId ?? ''), String(packet.setId ?? ''), Number(packet.afterSequence ?? 0))); }
        catch (failure: unknown) { this.error(failure); }
    }

    private async playSelected(form: LegacyForm): Promise<void> {
        if (this.replayLoading) return;
        const target = this.selectedReplay;
        if (!target) { await this.forms.show('UIMessage_Drift', null, null, '当前页没有可回放的战绩'); return; }
        this.replayLoading = true;
        this.interactable(form.node, 'Btn_Replay', false);
        this.replayButtonLabel(form, '正在加载…');
        try {
            await this.openAuthoritativeReplay(target);
            this.node.emit('legacy-authoritative-replay-opened', target);
        } catch (failure: unknown) {
            await this.forms.show('UIMessage_Drift', null, null, this.message(failure, '回放加载失败，请稍后重试'));
            this.error(failure);
        } finally {
            this.replayLoading = false;
            if (form.isShown()) { this.interactable(form.node, 'Btn_Replay', true); this.replayButtonLabel(form, '查看他人回放'); }
        }
    }

    private replayTarget(row: HistoryItem): PdkReplayTarget | null {
        const roomId = Number(row.roomId ?? 0), setId = Number(row.lastSetId ?? 0);
        if (!row.settlement || !Number.isSafeInteger(roomId) || roomId <= 0
            || !Number.isSafeInteger(setId) || setId < 0) return null;
        return { roomId: String(roomId), setId: String(setId) };
    }

    private replayButtonLabel(form: LegacyForm, value: string): void {
        const button = this.desc(form.node, 'Btn_Replay');
        if (button) this.label(button, 'Label', value);
    }

    private clearGenerated(root: Node): void {
        for (const name of ['Right/View/Content', 'mj_layout_player', 'poker_layout_player']) { const parent = name.includes('/') ? this.at(root, name) : this.desc(root, name); if (!parent) continue;
            for (const child of [...parent.children]) if (child.name.startsWith('runtime-record-') || child.name.startsWith('runtime-result-')) {
                child.removeFromParent(); child.destroy();
            } }
    }
    private accept(generation: number, form: LegacyForm): boolean { return generation === this.generation && this.form === form && form.isShown(); }
    private async shiftDate(form: LegacyForm, delta: number): Promise<void> {
        if (this.loading) return;
        const nextOffset = Math.max(0, Math.min(2, this.dateOffset + delta));
        if (nextOffset === this.dateOffset) return;
        this.dateOffset = nextOffset;
        this.updateDatePagination(form);
        this.pageIndex = 0;
        this.cursors = [0];
        this.currentPage = {};
        await this.loadPage(0);
    }
    private updateDatePagination(form: LegacyForm): void {
        const dateNavigation = 'Top/Page/Date';
        this.textAt(form.node, `${dateNavigation}/Time`, ['今天', '昨天', '前天'][this.dateOffset]);
        const previous = this.at(form.node, `${dateNavigation}/Btn_Previous`)?.getComponent(Button);
        const next = this.at(form.node, `${dateNavigation}/Btn_Next`)?.getComponent(Button);
        if (previous) previous.interactable = this.dateOffset < 2;
        if (next) next.interactable = this.dateOffset > 0;
    }
    private dateRange(): { startAt: number; endAt: number } {
        const start = new Date();
        start.setHours(0, 0, 0, 0);
        start.setDate(start.getDate() - this.dateOffset);
        const end = new Date(start);
        end.setDate(end.getDate() + 1);
        return { startAt: start.getTime(), endAt: end.getTime() };
    }
    private clubMemberDateRange(): { startAt: number; endAt: number } {
        // The server's club day is Asia/Shanghai. Match that boundary even if
        // the reviewing phone or computer is set to a different time zone.
        const day = 86_400_000, offset = 8 * 3_600_000;
        const startAt = Math.floor((Date.now() + offset) / day) * day - offset - this.dateOffset * day;
        return { startAt, endAt: startAt + day };
    }
    private active(root: Node, name: string, value: boolean): void { const node = name.includes('/') ? this.at(root, name) : this.desc(root, name); if (node) node.active = value; }
    private interactable(root: Node, name: string, value: boolean): void { const button = this.desc(root, name)?.getComponent(Button); if (button) button.interactable = value; }
    private label(root: Node, name: string, value: string): void { const node = name.includes('/') ? this.at(root, name) : this.desc(root, name); const label = node?.getComponent(Label); if (label) label.string = value; }
    private textAt(root: Node, path: string, value: string): void { const label = this.at(root, path)?.getComponent(Label); if (label) label.string = value; }
    private click(root: Node, name: string, action: () => void, persistent = true): void { const target = this.desc(root, name); if (!target) return;
        target.on(Button.EventType.CLICK, action); if (persistent) this.disposers.push(() => { if (isValid(target, true)) target.off(Button.EventType.CLICK, action); }); }
    private clickAt(root: Node, path: string, action: () => void): void {
        const target = this.at(root, path); if (!target) return;
        let lastPointerAt = 0;
        const invokeOnce = (): void => {
            const now = Date.now();
            if (now - lastPointerAt < 250) return;
            lastPointerAt = now; action();
        };
        target.on(Button.EventType.CLICK, invokeOnce);
        target.on(Node.EventType.TOUCH_END, invokeOnce);
        target.on(Node.EventType.MOUSE_UP, invokeOnce);
        this.disposers.push(() => {
            if (!isValid(target, true)) return;
            target.off(Button.EventType.CLICK, invokeOnce);
            target.off(Node.EventType.TOUCH_END, invokeOnce);
            target.off(Node.EventType.MOUSE_UP, invokeOnce);
        });
    }
    private on(name: string, action: (value: unknown) => void): void { this.node.on(name, action); this.disposers.push(() => this.node.off(name, action)); }
    private desc(root: Node, name: string): Node | null { if (root.name === name) return root; for (const child of root.children) { const found = this.desc(child, name); if (found) return found; } return null; }
    private at(root: Node, path: string): Node | null { let node: Node | null = root; for (const name of path.split('/')) node = node?.getChildByName(name) ?? null; return node; }
    private object(value: unknown): Record<string, unknown> { return value && typeof value === 'object' ? value as Record<string, unknown> : {}; }
    private message(failure: unknown, fallback: string): string { return failure instanceof Error && failure.message.trim() ? failure.message : fallback; }
    private date(value: unknown, timeZone?: string): { date: string; time: string; full: string } { const parsed = new Date(typeof value === 'number' && value < 100000000000 ? value * 1000 : String(value ?? ''));
        if (!Number.isFinite(parsed.getTime())) return { date: '-', time: '', full: '' };
        const date = parsed.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit', timeZone }); const time = parsed.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone });
        return { date, time, full: `${date} ${time}` }; }
}
