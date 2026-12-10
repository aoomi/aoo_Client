import { assetManager, Color, instantiate, Label, Layout, Node, Prefab, UITransform } from 'cc';
import type { LegacyForm, LegacyFormManager } from '../../../Common/Code/Runtime/ui/LegacyFormManager';
import { COMMON_ASSET_BUNDLE, COMMON_HEAD_ASSET } from '../../../Common/Code/Runtime/ui/CommonPrefabRegistry';
import { CommonHeadController } from '../../../Common/Code/UI/CommonHeadController';
import { PdkCardPresenter } from '../../../Games/Poker/PDK/Common/Code/Runtime/Room/PdkCardPresenter';
import { createSeatEntries, type PdkSeatEntry } from '../../../Games/Poker/PDK/Common/Code/Runtime/Room/PdkSeatPresenter';
import { PdkAnimationResolver } from '../../../Games/Poker/PDK/Common/Code/Runtime/PdkAnimationResolver';
import { primeReplayAudio, ReplayAudio } from '../../../Common/Code/Runtime/Replay/ReplayAudio';
import { pdkReplaySoundCues } from './ReplaySoundCues';
import { PDK_GAME_AUDIO_BUNDLE } from '../../../Games/Poker/PDK/Common/Code/Runtime/Room/PdkGameAudioPresenter';
import type { ReplayGateway } from '../../../Common/Code/Runtime/Replay/ReplayGateway';
import { loadReplayControlsPrefab, mountReplayControls, type MountedReplayControls } from '../../../Common/Code/Runtime/Replay/ReplayControls';
import {
    isReplayTerminal, makeReplayTimeline, replayAction, replayCards, replayHand, replayTime,
    type ReplayEvent, type ReplayFrame, type ReplayOperation, type ReplaySeat, type ReplaySnapshot, type ReplayTimeline,
} from './PdkReplayTimeline';

export interface PdkReplayTarget {
    readonly roomId: string;
    readonly setId: string;
}

interface ReplayChunk {
    readonly events?: readonly ReplayEvent[];
    readonly nextSequence?: number;
    readonly hasMore?: boolean;
}

const FORM = 'pdk/AuthoritativeReplay';
const MAX_REPLAY_CHUNKS = 10_000;
const MAX_TIMEOUT_MS = 2_147_483_647;
const ACTIVE_PHASES = new Set(['PLAYING', 'COMPETE_DEALER', 'TRICK_OPEN', 'TRICK_ACTIVE']);
const PHASE_NAMES: Readonly<Record<string, string>> = {
    WAITING: '准备中', COMPETE_DEALER: '抢庄', PLAYING: '打牌中', TRICK_OPEN: '新一轮出牌',
    TRICK_ACTIVE: '打牌中', FINISHED: '本局结算', ROUND_SETTLEMENT: '本局结算',
    SETTLED: '本局结算', DIRECT_WIN: '直接获胜', DISSOLVED: '房间已解散',
};

interface SeatVisual {
    readonly head: Node;
    readonly controller: CommonHeadController;
    readonly hand: Node;
    readonly badge: Label;
    statKey: string;
    handKey: string;
    outKey: string;
    tableKey: string;
}

export class PdkReplayController {
    private form: LegacyForm | null = null;
    private readonly cards = new PdkCardPresenter();
    private readonly animations = new PdkAnimationResolver(path => this.node(path));
    private controls: MountedReplayControls | null = null;
    private audio: ReplayAudio | null = null;
    private frameAudio: readonly (readonly string[])[] = [];
    private headPrefab: Prefab | null = null;
    private readonly seats = new Map<number, SeatVisual>();
    private timeline: ReplayTimeline | null = null;
    private displayed = -1;
    private paused = true;
    private timer = 0;
    private clockTimer = 0;
    private playhead = 0;
    private resumeAt: number | null = null;
    private clockFrame: { at: number; elapsed: number; deadline: number } | null = null;
    private generation = 0;
    private rendering = false;
    private loading = false;
    private target: PdkReplayTarget | null = null;
    private loadingKey = '';

    public constructor(
        private readonly forms: LegacyFormManager,
        private readonly api: ReplayGateway,
        private readonly playerId: string,
        private readonly reportError: (failure: unknown) => void,
    ) {}

    public install(): void {
        this.forms.register(FORM, { zOrder: 20, modal: true, lifecycle: {
            onCreate: form => this.onCreate(form),
            onShow: (_form, target, first) => this.onShow(target as PdkReplayTarget, first as ReplayChunk | undefined),
            onClose: () => { this.loadingKey = ''; this.resetPlayback(); },
            onDestroy: () => this.destroy(),
        }});
    }

    public async open(target: PdkReplayTarget, first?: ReplayChunk): Promise<void> {
        const roomId = String(target.roomId ?? ''), setId = String(target.setId ?? '');
        if (!/^[1-9]\d*$/.test(roomId) || !/^\d+$/.test(setId)) throw new Error('回放参数无效，请重新选择战绩');
        if (!await this.forms.show(FORM, { roomId, setId }, first)) throw new Error('回放界面加载失败，请稍后重试');
    }

    public destroy(): void {
        this.resetPlayback();
        this.animations.destroy();
        this.clearTable();
        this.controls?.destroy();
        this.controls = null;
        this.headPrefab = null;
        this.seats.clear();
        this.form = null;
    }

    private onCreate(form: LegacyForm): void {
        this.form = form;
        for (const name of ['Btn', 'Gps', 'Panel']) this.active(name, false);
        this.ensureLabel(form.node, 'ReplayHeadline', 327, 27, 940);
        const rules = this.ensureLabel(form.node, 'ReplayRules', 291, 19, 660);
        rules.node.setPosition(-155, 291, 0);
        this.ensureLabel(form.node, 'ReplayDetail', -150, 23, 900);
    }

    private onShow(target: PdkReplayTarget, first?: ReplayChunk): void {
        const key = target.roomId + ':' + target.setId;
        if (this.loadingKey === key) return;
        this.loadingKey = key;
        this.target = target;
        this.resetPlayback();
        this.clearTable();
        this.status('正在读取牌局记录…');
        this.loading = true;
        void this.load(target, ++this.generation, first);
    }

    private async load(target: PdkReplayTarget, generation: number, first?: ReplayChunk): Promise<void> {
        const form = this.form;
        if (!form) return;
        try {
            if (!this.controls) {
                const prefab = await loadReplayControlsPrefab();
                if (!this.current(generation)) return;
                this.controls = mountReplayControls(form.node, prefab, {
                    exit: () => this.forms.close(FORM),
                    play: () => { primeReplayAudio(); this.resume(); },
                    pause: () => this.setPaused(true),
                    stepBack: () => this.manualStep(-1),
                    stepForward: () => this.manualStep(1),
                    previousRound: () => { void this.changeRound(-1); },
                    nextRound: () => { void this.changeRound(1); },
                });
                this.positionControls();
                this.controls.setPaused(true);
            }
            const heads = this.headPrefab ?? await this.loadHeadPrefab();
            if (!this.current(generation)) return;
            this.headPrefab = heads;
            const timeline = await this.fetchTimeline(target, generation, first);
            if (!this.current(generation) || !timeline) return;
            this.timeline = timeline;
            this.audio = new ReplayAudio(form.node, PDK_GAME_AUDIO_BUNDLE);
            this.prepareFrameAudio(timeline);
            await this.beginTiming(generation);
            if (this.current(generation)) this.loading = false;
        } catch (failure: unknown) {
            if (!this.current(generation)) return;
            this.loading = false;
            if (!this.controls) {
                this.forms.close(FORM);
                this.reportError(new Error('回放控制条加载失败，请稍后重试', { cause: failure }));
                return;
            }
            this.status(this.message(failure, '回放加载失败，请稍后重试'), new Color(255, 205, 205, 255));
            this.reportError(failure);
        }
    }

    private async fetchTimeline(target: PdkReplayTarget, generation: number, first?: ReplayChunk): Promise<ReplayTimeline | null> {
        const events: ReplayEvent[] = [], cursors = new Set<number>();
        let afterSequence = 0;
        for (let page = 0; page < MAX_REPLAY_CHUNKS; page += 1) {
            if (cursors.has(afterSequence)) throw new Error('回放分页游标重复');
            cursors.add(afterSequence);
            const chunk = page === 0 && first ? first : await this.api.chunks(target.roomId, target.setId, afterSequence, 100) as ReplayChunk;
            if (!this.current(generation)) return null;
            if (Array.isArray(chunk.events)) events.push(...chunk.events);
            if (!chunk.hasMore) return makeReplayTimeline(events, target.setId);
            const next = Number(chunk.nextSequence ?? -1);
            if (!Number.isSafeInteger(next) || next <= afterSequence) throw new Error('回放分页数据无效');
            afterSequence = next;
        }
        throw new Error('回放分页超过安全上限');
    }

    private resetPlayback(): void {
        this.generation += 1;
        this.setPaused(true);
        this.audio?.destroy();
        this.audio = null;
        this.frameAudio = [];
        this.stopCountdown();
        this.timeline = null;
        this.loading = false;
        this.rendering = false;
        this.displayed = -1;
        this.playhead = 0;
        this.resumeAt = null;
    }

    private nowInReplay(): number {
        return this.playhead + (this.resumeAt === null ? 0 : performance.now() - this.resumeAt);
    }

    private setPaused(value: boolean, cancelAudio = true): void {
        if (value) {
            if (cancelAudio) this.audio?.cancel();
            this.playhead = this.nowInReplay();
            this.resumeAt = null;
            if (this.timer) globalThis.clearTimeout(this.timer);
            this.timer = 0;
            this.stopCountdown(false);
        } else if (this.resumeAt === null) {
            this.resumeAt = performance.now();
        }
        this.paused = value;
        this.controls?.setPaused(value);
        this.form?.node.emit('authoritative-replay-state', {
            roomId: this.target?.roomId, setId: this.target?.setId,
            frameIndex: this.displayed + 1, frameCount: this.timeline?.frames.length ?? 0, paused: value,
        });
        if (!value) { this.prefetchAudio(); this.startCountdown(); this.schedule(); }
        else this.updateCountdown();
    }

    private resume(): void {
        if (this.loading || this.rendering || !this.timeline) return;
        if (this.displayed >= this.timeline.frames.length - 1) {
            this.audio?.cancel();
            this.playhead = 0;
            this.displayed = -1;
            this.stopCountdown();
            void this.beginTiming(this.generation);
            return;
        }
        this.setPaused(false);
    }

    private async beginTiming(generation: number): Promise<void> {
        // The virtual clock starts once the first table frame is painted.
        // A first-use asset download is not part of the recorded play delay.
        await this.present(0, true);
        if (this.current(generation) && this.displayed === 0 && (this.timeline?.frames.length ?? 0) > 1) this.setPaused(false);
    }

    private schedule(): void {
        if (this.paused || this.timer || this.rendering) return;
        const next = this.timeline?.frames[this.displayed + 1];
        if (!next) { this.setPaused(true, false); return; }
        const wait = Math.max(0, next.elapsed - this.nowInReplay());
        const generation = this.generation;
        this.timer = globalThis.setTimeout(() => {
            this.timer = 0;
            if (!this.current(generation) || this.paused) return;
            if (next.elapsed - this.nowInReplay() > 2) this.schedule();
            else void this.present(this.displayed + 1, false);
        }, Math.min(MAX_TIMEOUT_MS, Math.ceil(wait)));
    }

    private manualStep(delta: -1 | 1): void {
        if (this.loading || this.rendering || !this.timeline) return;
        this.setPaused(true);
        const next = Math.max(0, Math.min(this.timeline.frames.length - 1, this.displayed + delta));
        if (next !== this.displayed) void this.present(next, true);
    }

    private async present(index: number, manual: boolean): Promise<void> {
        const timeline = this.timeline, frame = timeline?.frames[index], heads = this.headPrefab;
        if (!timeline || !frame || !heads || this.rendering) return;
        const generation = this.generation;
        this.rendering = true;
        try {
            if (manual) this.playhead = frame.elapsed;
            const seatIds = Object.keys(frame.snapshot.seats ?? {}).map(Number).sort((a, b) => a - b);
            const own = seatIds.find(id => String(frame.snapshot.seats?.[String(id)]?.playerId) === this.playerId);
            const configuredSeats = Number(frame.snapshot.playerCount ?? frame.snapshot.seatLimit);
            const count = [2, 3, 4].includes(configuredSeats) ? configuredSeats : Math.max(2, ...seatIds.map(id => id + 1));
            const layout = createSeatEntries(count, own ?? seatIds[0]);
            if (!await this.render(timeline, frame, heads, layout, generation)) return;
            this.displayed = index;
            this.renderClock(frame, layout);
            this.renderMeta(timeline, frame, index);
            this.form?.node.emit('authoritative-replay-frame', {
                roomId: this.target?.roomId, setId: this.target?.setId, frameIndex: index + 1,
                frameCount: timeline.frames.length, sequence: frame.sequence, messageId: frame.messageId,
                stateVersion: frame.snapshot.stateVersion, recordedAtEpochMillis: frame.at,
            });
            if (!manual && !this.paused) this.audio?.play(this.frameAudio[index] ?? []);
            this.prefetchAudio();
            if (index >= timeline.frames.length - 1) this.setPaused(true, false);
        } catch (failure: unknown) {
            if (!this.current(generation)) return;
            this.setPaused(true);
            this.status(this.message(failure, '此回放画面加载失败'), new Color(255, 205, 205, 255));
            this.reportError(failure);
        } finally {
            if (this.current(generation)) {
                this.rendering = false;
                if (!this.paused) this.schedule();
            }
        }
    }

    private async render(timeline: ReplayTimeline, frame: ReplayFrame, heads: Prefab, layout: readonly PdkSeatEntry[], generation: number): Promise<boolean> {
        const s = frame.snapshot, terminal = !frame.inferred && isReplayTerminal(s);
        const lastAction = replayAction(frame.operation), played = timeline.operations.slice(0, frame.operationCount);
        const occupied = new Set(layout.filter(entry => s.seats?.[String(entry.dataSeat)]).map(entry => entry.physicalSlot));
        for (let slot = 0; slot < 4; slot += 1) {
            this.active(this.seatPath(slot), occupied.has(slot));
            this.active(this.seatPath(slot, '/Clock'), false);
            this.active(this.seatPath(slot, '/Tip/Pass'), false);
        }
        const table = s.tableSnapshot, currentTurn = Number(table?.turnSeat ?? s.currentSeat ?? -1);
        const comparison = table?.comparison ?? s.currentTrick;
        const trick = frame.inferred ? played.filter(op => frame.operation?.trickId !== undefined && op.trickId === frame.operation.trickId)
            : table?.trickOperations ?? [];
        const allInOrder = (table?.displayMode ?? s.ruleOptions?.playedCardVisibility) === 'ALL_IN_ORDER';
        for (const entry of layout) {
            const seat = s.seats?.[String(entry.dataSeat)], slot = entry.physicalSlot;
            if (!seat) continue;
            const view = this.seatVisual(slot, heads);
            if (!view) continue;
            const stats = this.replayIdentity(seat, s, terminal, frame.inferred);
            const statKey = JSON.stringify(stats);
            if (view.statKey !== statKey) {
                view.statKey = statKey;
                view.controller.renderPublicSeat(stats);
            }
            const flags = [
                entry.dataSeat === Number(s.bankerSeat) ? '庄' : '',
                !frame.inferred && seat.hosting ? '托管' : '',
                !frame.inferred && seat.offline ? '离线' : '',
                terminal && entry.dataSeat === Number(s.winnerSeat) ? '赢家' : '',
                terminal && Number.isFinite(Number(seat.roundScore))
                    ? '本局 ' + this.formatDelta(Number(seat.roundScore) / this.scoreScale(s)) : '',
            ];
            view.badge.string = flags.filter(Boolean).join(' · ');
            view.badge.node.active = Boolean(view.badge.string);
            const hand = replayHand(timeline, frame, entry.dataSeat);
            const countPath = this.seatPath(slot, '/Head/RemainingCount');
            this.active(countPath, hand.count >= 0 && (frame.inferred || s.cardsDealt !== false) && s.started !== false);
            this.text(countPath + '/Count', hand.count >= 0 ? hand.count + '张' : '');
            const sort = [...hand.cards].sort((l, r) => r % 100 - l % 100 || r - l);
            const handKey = sort.join(':');
            if (view.handKey !== handKey) {
                if (!await this.renderCards(view.hand, sort, generation, ['Dome'])) return false;
                view.handKey = handKey;
            }

            const trickAction = [...trick].reverse().find(op => Number(op.seat) === entry.dataSeat);
            const wasPassed = !frame.inferred && (table?.passSeats ?? []).includes(entry.dataSeat);
            const isPass = lastAction === 'pass' && Number(frame.operation?.seat) === entry.dataSeat;
            this.active(this.seatPath(slot, '/Tip/Pass'), isPass || wasPassed
                || (replayAction(trickAction) === 'pass' && (frame.inferred || currentTurn !== entry.dataSeat)));
            const operation = isPass ? undefined
                : lastAction === 'play' && Number(frame.operation?.seat) === entry.dataSeat ? frame.operation
                    : allInOrder && (frame.inferred || terminal || currentTurn !== entry.dataSeat) && trickAction ? trickAction
                        : !frame.inferred && Number(comparison?.seat) === entry.dataSeat ? comparison : undefined;
            const outgoing = replayCards(operation?.cards), outKey = outgoing.join(':') + ':' + (allInOrder ? operation?.playIndex ?? '' : '');
            if (outKey !== view.outKey) {
                const host = this.node(this.seatPath(slot, '/Card/Out_Card'));
                if (!await this.renderCards(host, outgoing, generation, ['Demo', 'Count'])) return false;
                if (allInOrder && host) this.placePlayIndex(host, operation?.playIndex);
                view.outKey = outKey;
            }
            if (allInOrder && !await this.renderTableRecords(view, entry, played, operation, generation)) return false;
            if (!allInOrder) {
                this.active(this.seatPath(slot, '/Card/Table_Cards'), false);
                view.tableKey = '';
            }
        }
        const actor = frame.operation && layout.find(entry => entry.dataSeat === Number(frame.operation?.seat));
        const animation = lastAction === 'play' && this.animationKey(frame.operation?.cardType ?? frame.operation?.type);
        if (actor && animation) void this.animations.play(animation, actor.physicalSlot).catch(this.reportError);
        return this.current(generation);
    }

    private replayIdentity(seat: ReplaySeat, snapshot: ReplaySnapshot, terminal: boolean, inferred: boolean) {
        const playerId = Number(seat.playerId ?? 0);
        const score = Number(seat.totalScore);
        return {
            occupied: true, playerId, displayName: String(seat.displayName || seat.name || '').trim() || '玩家' + playerId,
            // Inferred frames may carry the terminal roster, not the terminal score.
            score: inferred ? '—' : Number.isFinite(score) ? score / this.scoreScale(snapshot) : '—',
            avatarUrl: seat.avatarUrl || seat.headImageUrl,
            ready: !inferred && !terminal && snapshot.phase === 'WAITING' && seat.ready === true,
        } as const;
    }

    private scoreScale(s: ReplaySnapshot): number { return s.scoreScale === 100 ? 100 : 1; }

    private async renderCards(parent: Node | null, cards: readonly number[], generation: number, preserve: readonly string[] = []): Promise<boolean> {
        if (!this.current(generation)) return false;
        if (!parent?.isValid) return true;
        this.cards.clearExcept(parent, preserve);
        for (const name of preserve) { const template = parent.getChildByName(name); if (template) template.active = false; }
        parent.active = cards.length > 0;
        // Creating a frame may yield while Creator loads its assets. A superseded
        // room generation must never attach cards into the next round.
        for (const value of cards) {
            const card = await this.cards.create(parent, value);
            if (!this.current(generation)) { card.destroy(); return false; }
        }
        parent.getComponent(Layout)?.updateLayout();
        return true;
    }

    private async renderTableRecords(view: SeatVisual, entry: PdkSeatEntry, operations: readonly ReplayOperation[], currentOp: ReplayOperation | undefined,
        generation: number): Promise<boolean> {
        const prior = operations.filter(op => replayAction(op) === 'play' && Number(op.seat) === entry.dataSeat
            && (currentOp?.playIndex === undefined || currentOp.playIndex !== op.playIndex));
        const key = prior.map(op => Number(op.playIndex)).join(':');
        if (view.tableKey === key) return this.current(generation);
        const parent = this.node(this.seatPath(entry.physicalSlot, '/Card/Table_Cards'));
        if (!parent) return true;
        this.cards.clearExcept(parent, ['Demo']);
        parent.active = prior.length > 0;
        const outer = parent.getComponent(Layout) ?? parent.addComponent(Layout);
        outer.type = Layout.Type.HORIZONTAL; outer.resizeMode = Layout.ResizeMode.CONTAINER; outer.spacingX = 2;
        for (const op of prior) {
            const hand = new Node('Play_' + Number(op.playIndex));
            hand.layer = parent.layer;
            hand.addComponent(UITransform).setContentSize(0, 0);
            const inner = hand.addComponent(Layout);
            inner.type = Layout.Type.HORIZONTAL; inner.resizeMode = Layout.ResizeMode.CONTAINER; inner.spacingX = -54;
            parent.addChild(hand);
            if (!await this.renderCards(hand, replayCards(op.cards), generation)) return false;
            inner.enabled = false;
            this.placePlayIndex(hand, op.playIndex);
        }
        outer.updateLayout();
        view.tableKey = key;
        return true;
    }

    private placePlayIndex(host: Node, ordinal: number | undefined): void {
        const end = host.children.filter(node => node.active).at(-1);
        const template = this.node('RoomCommon/PlayCount');
        if (!end || !template || !Number.isSafeInteger(ordinal) || Number(ordinal) <= 0) return;
        // Parent it under the poker card so Layout does not count the badge as a card.
        const count = instantiate(template);
        count.name = 'ReplayPlayIndex';
        end.addChild(count);
        count.active = true;
        count.setPosition(31, -91, 0);
        const label = count.getChildByName('Label')?.getComponent(Label);
        if (label) label.string = String(ordinal);
    }

    private seatVisual(slot: number, prefab: Prefab): SeatVisual | undefined {
        const existing = this.seats.get(slot);
        if (existing?.head.isValid && existing.hand.isValid) return existing;
        const host = this.node(this.seatPath(slot, '/Head')), cardHost = this.node(this.seatPath(slot, '/Card'));
        if (!host || !cardHost) return undefined;
        const head = instantiate(prefab);
        head.name = 'ReplayCommonHead';
        host.addChild(head);
        const controller = head.getComponent(CommonHeadController);
        if (!controller) { head.destroy(); throw new Error('回放头像预制体缺少公共组件'); }
        this.active(this.seatPath(slot, '/Head/Btn_CardSelection'), false);
        this.active(this.seatPath(slot, '/Head/Btn_DealQuality'), false);
        const badge = this.ensureLabel(host, 'ReplaySeatFlags', -81, 19, 185);
        const hand = slot === 0 ? cardHost.getChildByName('Hand_Cards') : this.createOpponentHand(cardHost, slot);
        if (!hand) { head.destroy(); return undefined; }
        const value: SeatVisual = { head, controller, hand, badge, statKey: '', handKey: 'initial', outKey: 'initial', tableKey: '' };
        this.seats.set(slot, value);
        return value;
    }

    private createOpponentHand(parent: Node, slot: number): Node {
        const existing = parent.getChildByName('ReplayHand');
        if (existing) return existing;
        const hand = new Node('ReplayHand');
        hand.layer = parent.layer;
        parent.addChild(hand);
        const [x, y] = slot === 1 ? [-96, 75] : slot === 2 ? [-155, 3] : [96, 75];
        hand.setPosition(x, y, 0);
        hand.setScale(.31, .31, 1);
        hand.addComponent(UITransform).setContentSize(170, 233);
        const layout = hand.addComponent(Layout);
        layout.type = Layout.Type.HORIZONTAL;
        layout.resizeMode = Layout.ResizeMode.CONTAINER;
        layout.spacingX = -118;
        return hand;
    }

    private async loadHeadPrefab(): Promise<Prefab> {
        const bundle = assetManager.getBundle(COMMON_ASSET_BUNDLE) ?? await new Promise<import('cc').AssetManager.Bundle>((resolve, reject) => {
            assetManager.loadBundle(COMMON_ASSET_BUNDLE, (error, asset) =>
                error || !asset ? reject(error ?? new Error('公共头像资源加载失败')) : resolve(asset));
        });
        return new Promise<Prefab>((resolve, reject) => bundle.load(COMMON_HEAD_ASSET, Prefab, (error, asset) =>
            error || !asset ? reject(error ?? new Error('回放头像加载失败')) : resolve(asset)));
    }

    private clearTable(): void {
        this.stopCountdown();
        this.active('Clock', false);
        for (let slot = 0; slot < 4; slot += 1) {
            this.active(this.seatPath(slot), false);
            this.active(this.seatPath(slot, '/Tip/Pass'), false);
            this.active(this.seatPath(slot, '/Head/RemainingCount'), false);
            this.cards.clearExcept(this.node(this.seatPath(slot, '/Card/Out_Card')), ['Demo', 'Count']);
            this.cards.clearExcept(this.node(this.seatPath(slot, '/Card/Table_Cards')), ['Demo']);
            const view = this.seats.get(slot);
            if (view) {
                this.cards.clearExcept(view.hand, ['Demo', 'Dome']);
                view.handKey = 'initial'; view.outKey = 'initial'; view.tableKey = '';
            }
        }
        this.text('ReplayDetail', '');
        this.text('ReplayRules', '');
    }

    private renderClock(frame: ReplayFrame, layout: readonly PdkSeatEntry[]): void {
        const s = frame.snapshot, turn = Number(s.tableSnapshot?.turnSeat ?? s.currentSeat);
        const slot = layout.find(entry => entry.dataSeat === turn)?.physicalSlot;
        const visible = !frame.inferred && slot !== undefined && !isReplayTerminal(s) && ACTIVE_PHASES.has(String(s.phase));
        this.active('Clock', visible);
        this.active('Clock/Pointer', visible);
        this.stopCountdown();
        if (!visible || slot === undefined) return;
        this.node('Clock/Pointer')?.setRotationFromEuler(0, 0, 180 + 90 * slot);
        const deadline = replayTime(s.operationDeadline?.deadlineEpochMillis);
        const known = deadline !== undefined && frame.at !== undefined && s.operationDeadline?.unlimited !== true
            && Number(s.operationDeadline?.seatId ?? turn) === turn;
        this.active('Clock/Time', known);
        if (!known) return;
        this.clockFrame = { at: frame.at!, elapsed: frame.elapsed, deadline };
        this.startCountdown();
    }

    private startCountdown(): void {
        this.updateCountdown();
        if (!this.clockFrame || this.paused || this.clockTimer) return;
        this.clockTimer = globalThis.setInterval(() => this.updateCountdown(), 100);
    }

    private stopCountdown(clear = true): void {
        if (this.clockTimer) globalThis.clearInterval(this.clockTimer);
        this.clockTimer = 0;
        if (clear) this.clockFrame = null;
    }

    private updateCountdown(): void {
        if (!this.clockFrame) return;
        const { at, elapsed, deadline } = this.clockFrame;
        const time = at + Math.max(0, this.nowInReplay() - elapsed);
        this.text('Clock/Time', String(Math.max(0, Math.ceil((deadline - time) / 1000))));
    }

    private renderMeta(timeline: ReplayTimeline, frame: ReplayFrame, index: number): void {
        const s = frame.snapshot;
        const time = frame.at === undefined ? '未记录时间' : new Date(frame.at).toLocaleTimeString('zh-CN', { hour12: false });
        const room = s.roomId ?? this.target?.roomId ?? '-';
        const round = s.roundNo ?? Number(this.target?.setId ?? 0) + 1;
        this.status(['回放', '房号:' + room, '第' + round + '/' + (s.roundLimit ?? '-') + '局', index + 1 + '/' + timeline.frames.length, time].join(' · '));
        const rules = s.ruleOptions ?? {};
        const cardCount = Number(rules.cardsPerPlayer ?? 0), seatCount = Number(s.playerCount ?? s.seatLimit ?? 0);
        const visibility = String(s.tableSnapshot?.displayMode ?? rules.playedCardVisibility ?? '');
        this.text('ReplayRules', [seatCount > 0 ? seatCount + '人场' : '', cardCount > 0 ? cardCount + '张牌' : '',
            visibility === 'ALL_IN_ORDER' ? '依次显示出牌' : visibility === 'LAST_ONLY' ? '只显示当前牌' : '',
            rules.allowPassByRoomRule === true ? '允许不出' : '',
            typeof s.stockCount === 'number' && s.stockCount > 0 ? '余牌 ' + s.stockCount : ''].filter(Boolean).join('  ·  '));
        const seatName = (id: unknown): string => {
            const seat = s.seats?.[String(id)];
            return String(seat?.displayName || seat?.name || (seat?.playerId ? '玩家' + seat.playerId : ''));
        };
        const action = replayAction(frame.operation), actor = action ? seatName(frame.operation?.seat) : '';
        const phase = frame.inferred ? '历史操作' : PHASE_NAMES[String(s.phase)] ?? '';
        const turn = !frame.inferred && !isReplayTerminal(s) && ACTIVE_PHASES.has(String(s.phase))
            ? seatName(s.tableSnapshot?.turnSeat ?? s.currentSeat) : '';
        const terminal = !frame.inferred && isReplayTerminal(s);
        const extra = terminal && s.winnerSeat !== undefined ? seatName(s.winnerSeat)
            : s.phase === 'COMPETE_DEALER' ? seatName(s.competeDealerSeat) : '';
        const suffix = terminal && extra ? '赢家：' + extra : extra && s.phase === 'COMPETE_DEALER' ? extra + ' 抢庄' : '';
        const archived = timeline.missingTiming ? '旧档缺少部分操作时间'
            : timeline.missingDetails ? '旧档缺少部分过程画面' : '';
        this.text('ReplayDetail', [phase, actor ? actor + (action === 'pass' ? ' 不出' : ' 出牌') : '',
            turn ? '轮到 ' + turn : '', suffix, terminal && s.matchFinished ? '整场结束' : '', archived].filter(Boolean).join('  ·  '));
    }

    private ensureLabel(root: Node, name: string, y: number, font: number, width: number): Label {
        const existing = root.getChildByName(name)?.getComponent(Label);
        if (existing) return existing;
        const node = new Node(name);
        node.layer = root.layer;
        node.setPosition(0, y, 0);
        node.addComponent(UITransform).setContentSize(width, font + 10);
        const label = node.addComponent(Label);
        label.fontSize = font; label.lineHeight = font + 4; label.color = Color.WHITE;
        label.horizontalAlign = Label.HorizontalAlign.CENTER; label.overflow = Label.Overflow.SHRINK;
        root.addChild(node);
        return label;
    }

    private positionControls(): void {
        const control = this.node('control');
        if (!control) return;
        const layout = control.getComponent(Layout);
        if (layout) layout.enabled = false;
        control.setPosition(0, -104, 0);
        control.setScale(.67, .67, 1);
        const positions: Readonly<Record<string, number>> = {
            Btn_Last: -380, Btn_Back: -228, Btn_Play: -84, Btn_Pause: -84,
            Btn_Forward: 57, Btn_Next: 205, Btn_Return: 376,
        };
        for (const node of control.children) node.setPosition(positions[node.name] ?? 0, 0, 0);
    }

    private async changeRound(delta: -1 | 1): Promise<void> {
        const current = Number(this.target?.setId ?? -1), next = current + delta;
        if (this.loading || this.rendering || !this.target) return;
        if (next < 0) { this.showMessage('当前已经是第一局'); return; }
        const target = { roomId: this.target.roomId, setId: String(next) };
        this.setPaused(true);
        const generation = ++this.generation;
        this.loading = true;
        this.status('正在加载第' + (next + 1) + '局…');
        try {
            const timeline = await this.fetchTimeline(target, generation);
            if (!timeline || !this.current(generation)) return;
            this.timeline = timeline; this.target = target; this.loadingKey = target.roomId + ':' + target.setId;
            this.displayed = -1; this.playhead = 0;
            this.prepareFrameAudio(timeline);
            this.clearTable();
            await this.beginTiming(generation);
        } catch (failure: unknown) {
            if (this.current(generation)) this.status(this.message(failure, delta < 0 ? '当前已经是第一局' : '当前已经是最后一局'));
        } finally {
            if (this.current(generation)) this.loading = false;
        }
    }

    private prepareFrameAudio(timeline: ReplayTimeline): void {
        this.frameAudio = timeline.frames.map((frame, index) => index > 0
            ? pdkReplaySoundCues(timeline.frames[index - 1], frame, this.playerId) : []);
        this.prefetchAudio();
    }

    private prefetchAudio(): void {
        this.audio?.prefetch(this.frameAudio.slice(this.displayed + 1, this.displayed + 9).flat());
    }

    private formatDelta(n: number): string { return n > 0 ? '+' + n : String(n); }
    private animationKey(type: string | undefined): string {
        const keys: Readonly<Record<string, string>> = {
            BOMB: 'Bomb', STRAIGHT: 'Straight', CONSECUTIVE_PAIRS: 'ConsecutivePairs',
            TRIPLE: 'TripleWithoutAttachment', TRIPLE_WITH_SINGLE: 'TripleWithSingle',
            TRIPLE_WITH_SINGLES: 'TripleWithTwo', TRIPLE_WITH_PAIR: 'TripleWithPair',
            FOUR_WITH_SINGLE: 'FourWithSingle', FOUR_WITH_TWO: 'FourWithTwo',
            FOUR_WITH_PAIR: 'FourWithPair', FOUR_WITH_THREE: 'FourWithThree',
            AIRPLANE: 'Airplane', CONSECUTIVE_AIRPLANE: 'ConsecutiveAirplane',
        };
        return keys[String(type ?? '').toUpperCase()] ?? '';
    }
    private seatPath(slot: number, tail = ''): string { return 'Users/Seat_' + slot + tail; }
    private current(generation: number): boolean { return generation === this.generation && this.form?.isShown() === true; }
    private status(value: string, color = Color.WHITE): void {
        const label = this.node('ReplayHeadline')?.getComponent(Label);
        if (label) { label.string = value; label.color = color; }
    }
    private showMessage(message: string): void { void this.forms.show('UIMessage_Drift', null, null, message); }
    private node(path: string): Node | null { return this.form?.find(path) ?? null; }
    private active(path: string, value: boolean): void { const node = this.node(path); if (node) node.active = value; }
    private text(path: string, value: string): void { const label = this.node(path)?.getComponent(Label); if (label) label.string = value; }
    private message(e: unknown, fallback: string): string { return e instanceof Error && e.message.trim() ? e.message : fallback; }
}
