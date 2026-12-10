import {
    Button,
    Color,
    EventTouch,
    instantiate,
    Label,
    Layout,
    Layers,
    Node,
    Prefab,
    Sprite,
    SpriteAtlas,
    Toggle,
    sp,
    UITransform,
    Vec3,
    Widget,
} from 'cc';
import { Chengdu1001TileArt, chengduXqpTileId } from './Chengdu1001TileArt';

export interface Chengdu1001SeatView {
    readonly playerId: string;
    readonly displayName?: string;
    readonly avatarUrl?: string;
    readonly cards: readonly number[];
    readonly cardCount: number;
}

export interface Chengdu1001GangCandidate {
    readonly type: 2 | 3 | 4;
    readonly mahjongId: number;
}

export interface Chengdu1001RoomSnapshot {
    readonly scoreScale?: number;
    readonly roomId: number;
    readonly gameId: number;
    readonly gameCode: string;
    readonly phase: 'LOBBY' | 'PLAYING' | 'SETTLED';
    readonly stateVersion: number;
    readonly lastDiscard?: number;
    readonly lastDiscardSeat?: number;
    readonly wallRemaining?: number;
    readonly lastDrawnTile?: number;
    readonly winningOrder?: readonly number[];
    readonly discardedTiles?: Readonly<Record<string, readonly number[]>>;
    readonly melds?: Readonly<Record<string, readonly { readonly operation: string; readonly tiles: readonly number[]; readonly sourceSeat: number }[]>>;
    readonly currentSeatHasDrawn?: boolean;
    readonly dissolved?: boolean;
    readonly dissolveReason?: string;
    readonly dissolveVote?: {
        readonly applicantId?: number | string;
        readonly deadlineEpochMillis?: number;
        readonly votes?: Readonly<Record<string, boolean>>;
    };
    readonly legalActions?: readonly string[];
    readonly gangCandidates: readonly Chengdu1001GangCandidate[];
    readonly readySeats?: readonly number[];
    readonly started: boolean;
    readonly currentSeat: number;
    readonly finished: boolean;
    readonly winners: readonly number[];
    readonly openingPhase: 'WAITING' | 'EXCHANGE' | 'DINGQUE' | 'PLAYING';
    readonly openingSelections?: {
        readonly exchanges: Readonly<Record<string, boolean>>;
        readonly missingSuits: Readonly<Record<string, boolean>>;
    };
    readonly seats: Readonly<Record<string, Chengdu1001SeatView>>;
    readonly createRules?: Readonly<Record<string, unknown>>;
    readonly roundNo: number;
    readonly roundScored: boolean;
    readonly completedRounds: number;
    readonly totalRounds: number;
    readonly roomFinished: boolean;
    readonly roundScoreDelta?: Readonly<Record<string, number>>;
    readonly totalScore: Readonly<Record<string, number>>;
    readonly continueSeats: readonly number[];
}

export interface Chengdu1001RoomActions {
    readonly draw: () => Promise<void>;
    readonly discard: (tile: number) => Promise<void>;
    readonly playDiscardSound?: (tile: number) => void;
    readonly playOperationSound?: (effect: string) => void;
    readonly hu: () => Promise<void>;
    readonly pass: () => Promise<void>;
    readonly peng: (tiles: readonly number[]) => Promise<void>;
    readonly gang: (candidate: Chengdu1001GangCandidate, stateVersion: number) => Promise<void>;
    readonly exchange: (tiles: readonly number[]) => Promise<void>;
    readonly dingque: (suit: 'WAN' | 'TIAO' | 'TONG') => Promise<void>;
    readonly refresh: () => Promise<void>;
}

const PHYSICAL_SEATS: Readonly<Record<number, readonly number[]>> = Object.freeze({
    2: [0, 2], 3: [0, 1, 3], 4: [0, 1, 2, 3],
});
const XQP_DISCARD_PREVIEW_MS = 800;
const TOUCH_MOVE_SLOP = 8;

type HandSlot = { readonly index: number; readonly tile: number; readonly node: Node; readonly restY: number };
type HandGesture = { readonly id: number; readonly slot: HandSlot; readonly startX: number; readonly startY: number;
    readonly selectedBefore: boolean; moved: boolean; };
type DiscardPreview = { readonly seat: number; readonly tile: number; readonly discardIndex: number };

/** Creator-native Chengdu1001 table. It projects authority state and emits intents only. */
export class Chengdu1001RoomView {
    public readonly root = new Node('Chengdu1001AuthoritativeRoom');
    private readonly backdrop = new Node('Chengdu1001TableBackdrop');
    private readonly selectedTiles = new Set<number>();
    private snapshot: Chengdu1001RoomSnapshot | null = null;
    private localSeat = -1;
    private localUserId = 0;
    private tableView: Node | null = null;
    private lastEffectVersion = -1;
    private readonly effectNodes = new Set<Node>();
    private readonly authoredHandPositions = new Map<Node, Vec3>();
    private readonly handSlots: HandSlot[] = [];
    private handGesture: HandGesture | null = null;
    private discardIntentPending = false;
    private observedRemoteDrawSeat = -1;
    private discardPreview: DiscardPreview | null = null;
    private exchangePresentationUntil = 0;
    private exchangePresentationTimer?: ReturnType<typeof globalThis.setTimeout>;
    private discardTimer: ReturnType<typeof globalThis.setTimeout> | undefined;
    private compassTimer?: ReturnType<typeof globalThis.setInterval>;
    private compassActiveSlot = -1;
    private compassPulse = false;

    public constructor(private readonly actions: Chengdu1001RoomActions,
        mahjongRoomPresentationPrefab: Prefab, private readonly tileAtlas: SpriteAtlas,
        private readonly actionSpines: ReadonlyMap<string, sp.SkeletonData> = new Map(),
        private readonly referenceArt?: Chengdu1001TileArt, private readonly readOnly = false) {
        this.root.layer = Layers.Enum.UI_2D;
        // The host already belongs to the scene Canvas. A second RenderRoot2D
        // registers this entire opaque table as another screen after CommonRoom,
        // covering its public controls regardless of sibling order.
        this.root.addComponent(UITransform).setContentSize(1600, 900);
        const widget = this.root.addComponent(Widget);
        widget.isAlignLeft = widget.isAlignRight = widget.isAlignTop = widget.isAlignBottom = true;
        widget.left = widget.right = widget.top = widget.bottom = 0;

        this.mountMahjongRoomPrefab(mahjongRoomPresentationPrefab);
        this.validateNativeTree();
        if (!this.readOnly) this.bindHandGestures();
    }

    public mount(parent: Node): void {
        const table = this.requireTable();
        const background = this.requireNode(table, 'BG');
        if (this.readOnly) {
            // Unlike live play, replay has no separate CommonRoom layer.
            // Keep the backdrop and all tiles under one fixed native table.
            // The live Widget chain can re-align the table independently of
            // its centered replay host during device preview's resize pass.
            for (const node of [this.root, table, background]) {
                const widget = node.getComponent(Widget);
                if (widget) widget.enabled = false;
                node.getComponent(UITransform)?.setAnchorPoint(0.5, 0.5);
                node.setPosition(0, 0, node.position.z);
            }
            this.root.getComponent(UITransform)?.setContentSize(1280, 720);
            table.getComponent(UITransform)?.setContentSize(1280, 720);
            parent.addChild(this.root);
            return;
        }
        // Only the opaque board goes below CommonRoom. Keep tiles, effects and
        // settlements in their original foreground band above the shared shell.
        this.setLayerRecursively(this.backdrop);
        this.backdrop.addComponent(UITransform).setContentSize(1600, 900);
        const widget = this.backdrop.addComponent(Widget);
        widget.isAlignHorizontalCenter = widget.isAlignVerticalCenter = true;
        widget.horizontalCenter = table.position.x;
        widget.verticalCenter = table.position.y;
        background.setParent(this.backdrop);
        parent.addChild(this.backdrop);
        parent.addChild(this.root);
    }

    public render(snapshot: Chengdu1001RoomSnapshot, localUserId: number, animateTransitions = true): void {
        const previous = animateTransitions ? this.snapshot : null;
        const previousHand = previous?.seats[String(this.localSeat)]?.cards;
        const nextSeat = this.findLocalSeat(snapshot, localUserId);
        const nextHand = snapshot.seats[String(nextSeat)]?.cards;
        if (!previous || nextSeat !== this.localSeat || previous.roundNo !== snapshot.roundNo
            || previous.openingPhase !== snapshot.openingPhase || !previousHand || !nextHand
            || previousHand.length !== nextHand.length
            || previousHand.some((tile, index) => tile !== nextHand[index])) {
            this.selectedTiles.clear();
            this.handGesture = null;
        }
        if (!(snapshot.legalActions?.includes('DISCARD')) && snapshot.openingPhase !== 'EXCHANGE') {
            this.handGesture = null;
            this.selectedTiles.clear();
        }
        this.snapshot = snapshot;
        this.localUserId = localUserId;
        this.localSeat = nextSeat;
        if (!animateTransitions) {
            this.clearExchangePresentation();
            this.lastEffectVersion = -1;
            for (const node of this.effectNodes) if (node.isValid) node.destroy();
            this.effectNodes.clear();
        }
        this.updateRemoteDraw(previous, snapshot);
        this.updateDiscardPreview(previous, snapshot);
        this.updateExchangePresentation(previous, snapshot);
        this.renderSeats(snapshot);
        this.renderHand(snapshot);
        this.renderActions(snapshot);
        this.renderOperationEffects(previous, snapshot);
    }

    public showError(message: string): void {
        const status = this.requireLabel(this.requireTable(), 'Direction/Time');
        status.string = `失败：${message}`;
        status.color = new Color(255, 208, 150, 255);
    }

    public showRoomNotice(message: string): void {
        const status = this.requireLabel(this.requireTable(), 'Direction/Time');
        status.string = message;
        status.color = new Color(255, 255, 255, 255);
    }

    public destroy(): void {
        this.clearDiscardPreview();
        this.clearExchangePresentation();
        this.stopCompassPulse();
        this.handGesture = null;
        this.snapshot = null;
        this.tableView = null;
        if (this.root.isValid) this.root.destroy();
        if (this.backdrop.isValid) this.backdrop.destroy();
    }
    private renderOperationEffects(previous: Chengdu1001RoomSnapshot | null, next: Chengdu1001RoomSnapshot): void {
        if (!this.actionSpines?.size || next.stateVersion <= this.lastEffectVersion) return;
        this.lastEffectVersion = next.stateVersion;
        if (!previous || previous.roundNo !== next.roundNo) {
            for (const node of this.effectNodes) if (node.isValid) node.destroy();this.effectNodes.clear();return;
        }
        for (let physical = 0; physical < 4; physical++) {
            const seat = this.authoritySeat(next, physical);if (seat < 0) continue;
            const before = previous.melds?.[String(seat)] ?? [];
            const after = next.melds?.[String(seat)] ?? [];
            after.forEach((meld, index) => {
                if (JSON.stringify(meld) === JSON.stringify(before[index])) return;
                const action = meld.operation === 'PENG' ? 'peng' : 'gang';
                const anchor = action === 'gang' && before[index]?.operation !== 'PENG' ? 'DAGangSpine' : 'Spine';
                this.playOperationEffect(action, physical, anchor);
                if (anchor === 'DAGangSpine') this.playOperationEffect('guafeng', physical, anchor, 1);
                this.actions.playOperationSound?.(action);
            });
            if (next.winners.includes(seat) && !previous.winners.includes(seat)) {
                const action = previous.currentSeat === seat && previous.currentSeatHasDrawn ? 'zimo' : 'diaopao';
                this.playOperationEffect(action, physical);
                this.actions.playOperationSound?.(action);
            }
        }
    }
    private playOperationEffect(action: string, physical: number, anchorName = 'Spine', scale = 0.7): void {
        this.playReferenceEffect(action, action, this.seatPath(physical, anchorName), scale);
    }

    private playReferenceEffect(asset: string, animation: string, anchorPath: string, scale = 0.7): boolean {
        const data = this.actionSpines.get(asset);
        if (!data) return false;
        const table = this.requireTable();
        const parent = table.getChildByName('Effect') ?? table;
        const anchor = table.getChildByPath(anchorPath);
        if (!anchor) return false;
        const node = new Node(`ChengduEffect_${animation}`);
        this.setLayerRecursively(node);
        node.addComponent(UITransform).setContentSize(256, 256);
        parent.addChild(node);
        node.setPosition(parent.inverseTransformPoint(new Vec3(), anchor.worldPosition));
        node.setScale(scale, scale, 1);
        const skeleton = node.addComponent(sp.Skeleton);
        skeleton.skeletonData = data;
        this.effectNodes.add(node);
        skeleton.setCompleteListener(() => {
            this.effectNodes.delete(node);
            if (node.isValid) node.destroy();
        });
        skeleton.setAnimation(0, animation, false);
        return true;
    }

    private clearExchangePresentation(): void {
        if (this.exchangePresentationTimer !== undefined) globalThis.clearTimeout(this.exchangePresentationTimer);
        this.exchangePresentationTimer = undefined;
        this.exchangePresentationUntil = 0;
    }

    private updateExchangePresentation(previous: Chengdu1001RoomSnapshot | null, next: Chengdu1001RoomSnapshot): void {
        if (previous?.roundNo !== next.roundNo || next.finished) this.clearExchangePresentation();
        if (!previous || previous.roundNo !== next.roundNo || previous.stateVersion >= next.stateVersion
            || previous.openingPhase !== 'EXCHANGE' || !['DINGQUE', 'PLAYING'].includes(next.openingPhase)) return;
        // AOO passes toward the next indexed seat. XQP's same direction is
        // its exchange result type 1 (ni), or across the table for two seats.
        const twoSeats = Object.keys(next.seats).length === 2;
        if (!this.playReferenceEffect('exchange', twoSeats ? 'updown' : 'ni', 'ExchangeSpine')) return;
        this.clearExchangePresentation();
        const duration = twoSeats ? 2000 : 2134;
        this.exchangePresentationUntil = Date.now() + duration;
        this.exchangePresentationTimer = globalThis.setTimeout(() => {
            this.clearExchangePresentation();
            if (!this.tableView?.isValid || !this.snapshot) return;
            this.renderHand(this.snapshot);
            this.renderActions(this.snapshot);
        }, duration);
    }

    private clearDiscardPreview(): void {
        if (this.discardTimer !== undefined) globalThis.clearTimeout(this.discardTimer);
        this.discardTimer = undefined;
        this.discardPreview = null;
    }

    private updateDiscardPreview(previous: Chengdu1001RoomSnapshot | null, next: Chengdu1001RoomSnapshot): void {
        if (!previous || previous.roundNo !== next.roundNo || next.finished || next.phase !== 'PLAYING') {
            this.clearDiscardPreview();
            return;
        }
        const shown = this.discardPreview;
        if (shown && next.discardedTiles?.[String(shown.seat)]?.[shown.discardIndex] !== shown.tile) {
            this.clearDiscardPreview();
        }
        if (previous.stateVersion >= next.stateVersion) return;
        const seat = next.lastDiscardSeat;
        if (seat === undefined || seat < 0) return;
        const pile = next.discardedTiles?.[String(seat)] ?? [];
        const earlier = previous.discardedTiles?.[String(seat)] ?? [];
        const index = pile.length - 1;
        const tile = pile[index];
        // Snapshot growth, not the tile face, identifies a repeated discard.
        // Reconnect and a settle transition must never replay old table animations.
        if (pile.length <= earlier.length || !(tile > 0) || tile !== next.lastDiscard) return;
        this.clearDiscardPreview();
        this.discardPreview = { seat, tile, discardIndex: index };
        this.actions.playDiscardSound?.(tile);
        this.discardTimer = globalThis.setTimeout(() => {
            this.clearDiscardPreview();
            if (this.tableView?.isValid && this.snapshot) this.renderSeats(this.snapshot);
        }, XQP_DISCARD_PREVIEW_MS);
    }

    private updateRemoteDraw(previous: Chengdu1001RoomSnapshot | null, snapshot: Chengdu1001RoomSnapshot): void {
        const seat = snapshot.currentSeat;
        const before = previous?.seats[String(seat)]?.cardCount;
        const after = snapshot.seats[String(seat)]?.cardCount;
        if (!previous || snapshot.roundNo !== previous.roundNo || seat < 0 || seat === this.localSeat
            || snapshot.openingPhase !== 'PLAYING' || snapshot.finished || !snapshot.currentSeatHasDrawn) {
            this.observedRemoteDrawSeat = -1;
        } else if (after !== undefined && before !== undefined && after === before + 1) {
            // An observed extra tile is public; its face is not. A turn
            // after PENG loses cards and must not look like a draw.
            this.observedRemoteDrawSeat = seat;
        } else if (seat !== previous.currentSeat || after !== before) {
            this.observedRemoteDrawSeat = -1;
        }
    }

    private renderSeats(snapshot: Chengdu1001RoomSnapshot): void {
        for (let physical = 0; physical < 4; physical += 1) {
            const player = this.requireNode(this.requireTable(), this.seatPath(physical));
            const seat = this.authoritySeat(snapshot, physical);
            const data = snapshot.seats[String(seat)];
            // Replay shows only actual faces returned by the authorized
            // archive. Zero/placeholder cards still use their normal backs.
            const revealed = snapshot.finished || snapshot.winners.includes(seat)
                || (this.readOnly && Boolean(data?.cards.length && data.cards.length === data.cardCount
                    && data.cards.every(tile => chengduXqpTileId(tile) >= 0)));
            const marker = player.getChildByName('OperationTipSpine');
            const showTurn = Boolean(data && snapshot.phase === 'PLAYING' && snapshot.openingPhase === 'PLAYING'
                && !snapshot.finished && seat === snapshot.currentSeat && !snapshot.winners.includes(seat));
            if (marker) {
                const wasActive = marker.active; marker.active = showTurn;
                if (showTurn && !wasActive) marker.getComponent(sp.Skeleton)?.setAnimation(0, 'animation', true);
            }
            const winningOrder = snapshot.winningOrder ?? snapshot.winners;
            const rank = winningOrder.indexOf(seat) + 1;
            const sequence = player.getChildByName('HuSequence');
            if (sequence) {
                sequence.active = Boolean(data && rank > 0);
                for (const child of sequence.getChildByName('Num')?.children ?? []) {
                    const toggle = child.getComponent(Toggle); if (toggle) toggle.isChecked = Number(child.name) === rank;
                }
            }
            this.requireNode(player, 'PutCard').active = Boolean(data);
            this.requireNode(player, 'PileCard').active = Boolean(data);
            this.requireNode(player, 'HandCardCover').active = false;
            const exchange = player.getChildByName('ExchangeCard');
            if (exchange) exchange.active = snapshot.openingPhase === 'EXCHANGE'
                && snapshot.openingSelections?.exchanges[String(seat)] === true;
            const lackDone = player.getChildByPath('OperationDisplay/Lack');
            if (lackDone) lackDone.active = snapshot.openingPhase === 'DINGQUE'
                && snapshot.openingSelections?.missingSuits[String(seat)] === true;
            const out = this.requireNode(player, 'OutCard');
            const preview = this.discardPreview;
            out.active = Boolean(data && preview?.seat === seat);
            if (preview && out.active && !this.referenceArt?.preview(out, preview.tile)) {
                const front = this.requireNode(out, 'Bg');
                this.setTile(front, preview.tile);
                this.requireNode(out, 'Icon').active = false;
            }
            if (physical !== 0) {
                const remoteHand = this.requireNode(player, 'HandCard');
                remoteHand.active = Boolean(data && data.cardCount > 0);
                for (const child of remoteHand.children) child.active = false;
                if (data && revealed) [...data.cards].sort((a, b) => this.xqpTileOrder(a) - this.xqpTileOrder(b))
                    .slice(0, 14).forEach((tile, index) => {
                        const child = this.requireNode(remoteHand, index === 13 ? 'Touch' : String(index));
                        child.active = tile > 0;
                        if (tile > 0) this.setTile(child, tile, this.facePrefix(physical));
                    });
                if (data && !revealed) {
                    const shownCount = Math.min(14, data.cardCount);
                    const separate = shownCount > 13 || (shownCount > 0 && seat === this.observedRemoteDrawSeat);
                    for (let index = 0; index < shownCount; index++) {
                        const drawn = separate && index === shownCount - 1;
                        const node = this.requireNode(remoteHand, drawn ? 'Touch' : String(index));
                        node.active = true;
                        if (!this.referenceArt?.handBack(node, physical, index, drawn)) {
                            this.setTile(node, 0, `${physical + 1}/hand`);
                        }
                    }
                }
            }
            const discards = snapshot.discardedTiles?.[String(seat)] ?? [];
            for (const child of this.requireNode(player, 'PileCard').children) {
                const index = Number(child.name);
                child.active = Number.isSafeInteger(index) && index < discards.length
                    && !(preview?.seat === seat && preview.discardIndex === index && discards[index] === preview.tile);
                if (child.active && !this.referenceArt?.discard(child, physical, index, discards[index])) {
                    this.setTile(child, discards[index], this.facePrefix(physical));
                }
            }
            const melds = snapshot.melds?.[String(seat)] ?? [];
            for (const group of this.requireNode(player, 'PutCard').children) {
                const groupIndex = Number(group.name);
                const meld = melds[groupIndex];
                group.active = Boolean(meld);
                if (!meld) continue;
                const concealedKong = meld.operation === 'GANG' && meld.sourceSeat === seat;
                for (const tileNode of group.children) {
                    if (tileNode.name === 'paibei') {
                        tileNode.active = false;
                        continue;
                    }
                    const index = Number(tileNode.name);
                    const tile = meld.tiles[index];
                    tileNode.active = Number.isInteger(index) && typeof tile === 'number' && tile >= 0;
                    if (!tileNode.active) continue;
                    const faceDown = tile === 0 || (concealedKong && index < 3);
                    if (!this.referenceArt?.meld(tileNode, physical, groupIndex, groupIndex * 4 + index, tile, faceDown)) {
                        this.setTile(tileNode, faceDown ? 0 : tile, this.facePrefix(physical));
                    }
                }
            }
        }
        this.renderCompass(snapshot);
        const phaseText = snapshot.phase === 'LOBBY' ? '等待准备'
            : snapshot.phase === 'SETTLED' ? '本局结束'
                : snapshot.openingPhase === 'EXCHANGE' ? '请选择换出的三张牌'
                    : snapshot.openingPhase === 'DINGQUE' ? '请选择定缺花色'
                        : snapshot.currentSeat === this.localSeat ? '轮到您操作' : '等待其他玩家';
        this.requireLabel(this.requireTable(), 'Direction/Time').string = phaseText;
        this.requireNode(this.requireTable(), 'ResidueCard').active = snapshot.started;
        this.requireLabel(this.requireTable(), 'ResidueCard/Num').string = String(snapshot.wallRemaining ?? '--');
        this.renderDiscardPointer(snapshot);
    }

    private renderCompass(snapshot: Chengdu1001RoomSnapshot): void {
        const active = snapshot.phase === 'PLAYING' && snapshot.openingPhase === 'PLAYING'
            && !snapshot.finished && snapshot.currentSeat >= 0 && !snapshot.winners.includes(snapshot.currentSeat);
        const slot = active ? [0, 1, 2, 3].find(physical =>
            this.authoritySeat(snapshot, physical) === snapshot.currentSeat) ?? -1 : -1;
        if (slot !== this.compassActiveSlot) {
            this.stopCompassPulse();
            this.compassActiveSlot = slot;
            if (slot >= 0) this.compassTimer = globalThis.setInterval(() => {
                if (!this.tableView?.isValid || !this.snapshot) return;
                this.compassPulse = !this.compassPulse;
                this.paintCompass(this.snapshot);
            }, 800);
        }
        this.paintCompass(snapshot);
    }

    private paintCompass(snapshot: Chengdu1001RoomSnapshot): void {
        const direction = this.requireNode(this.requireTable(), 'Direction');
        for (let physical = 0; physical < 4; physical++) {
            const sector = this.requireNode(direction, String(physical));
            const seat = this.authoritySeat(snapshot, physical);
            const wind = seat >= 0 ? seat : (Math.max(0, this.localSeat) + physical) % 4;
            const isTurn = physical === this.compassActiveSlot && seat >= 0 && Boolean(snapshot.seats[String(seat)]);
            const pulse = isTurn && this.compassPulse;
            this.requireNode(sector, 'Bg').active = !pulse;
            for (const name of this.requireNode(sector, 'Name').children) {
                name.active = Number(name.name) === wind;
                if (name.active) name.getChildByName(pulse ? '0' : '1')?.getComponent(Toggle)?.setIsCheckedWithoutNotify(true);
            }
        }
    }

    private stopCompassPulse(): void {
        if (this.compassTimer !== undefined) globalThis.clearInterval(this.compassTimer);
        this.compassTimer = undefined;
        this.compassActiveSlot = -1;
        this.compassPulse = false;
    }

    private renderDiscardPointer(snapshot: Chengdu1001RoomSnapshot): void {
        const hint = this.requireTable().getChildByName('OutCardHint');
        if (!hint) return;
        hint.active = false;
        for (const child of hint.children) child.active = false;
        if (this.discardPreview || snapshot.finished || snapshot.phase !== 'PLAYING') return;
        for (let physical = 0; physical < 4; physical++) {
            const seat = this.authoritySeat(snapshot, physical);
            if (seat !== snapshot.lastDiscardSeat) continue;
            const cards = snapshot.discardedTiles?.[String(seat)] ?? [];
            if (!cards.length || cards[cards.length - 1] !== snapshot.lastDiscard) return;
            const tile = this.requireTable().getChildByPath(this.seatPath(physical, `PileCard/${cards.length - 1}`));
            const pointer = hint.getChildByName(String(physical));const transform = hint.getComponent(UITransform);
            if (tile && pointer && transform) { pointer.setPosition(transform.convertToNodeSpaceAR(tile.worldPosition));pointer.active = true;hint.active = true; }
            return;
        }
    }
    private authoritySeat(snapshot: Chengdu1001RoomSnapshot, physical: number): number {
        const configured = Number(snapshot.createRules?.playerCount ?? snapshot.createRules?.playerNum);
        const occupied = Object.keys(snapshot.seats).map(Number).filter(seat => Number.isInteger(seat) && seat >= 0 && seat < 4);
        const count = [2, 3, 4].includes(configured) ? configured : Math.max(2, ...occupied.map(seat => seat + 1));
        const offset = PHYSICAL_SEATS[count].indexOf(physical);
        if (offset < 0) return -1;
        return (Math.max(0, this.localSeat) + offset) % count;
    }

    private renderHand(snapshot: Chengdu1001RoomSnapshot): void {
        const own = this.localSeat >= 0 ? snapshot.seats[String(this.localSeat)] : undefined;
        // The native presentation keeps the local hand in the physical Seat_0
        // host; snapshot seat ids remain authoritative for player membership.
        const hand = this.requireNode(this.requireTable(), this.seatPath(0, 'HandCard'));
        const touchArea = this.requireNode(this.requireTable(), this.seatPath(0, 'HandTouchArea'));
        const cover = this.requireNode(this.requireTable(), this.seatPath(0, 'HandCardCover'));
        hand.active = Boolean(own?.cards.length);
        touchArea.active = Boolean(own?.cards.length) && this.canTouchHand(snapshot);
        this.handSlots.length = 0;
        cover.active = Boolean(own && own.cards.length === 0 && own.cardCount > 0);
        for (const child of hand.children) child.active = false;
        const tiles = own?.cards ?? [];
        const dealtDraw = Number(snapshot.lastDrawnTile);
        const drawnIndex = snapshot.currentSeat === this.localSeat && dealtDraw > 0
            ? tiles.lastIndexOf(dealtDraw) : -1;
        this.applyShortHandLayout(snapshot, hand, touchArea, tiles.length);
        const indexed = tiles.map((tile, index) => ({ tile, index }));
        const ordinary = indexed.filter(card => card.index !== drawnIndex)
            .sort((left, right) => this.xqpTileOrder(left.tile) - this.xqpTileOrder(right.tile)
                || left.index - right.index);
        // The authored regular slots run from right (0) to left (12).
        // XQP fills only the visible regular slots in reverse index order;
        // the just-drawn tile is a separate fixed right-hand slot.
        const drawn = drawnIndex >= 0 ? indexed[drawnIndex] : ordinary.length > 13 ? ordinary.pop() : undefined;
        const placements = ordinary.map((card, index) => ({ ...card, slotName: String(ordinary.length - 1 - index) }));
        if (drawn) placements.push({ ...drawn, slotName: 'Touch' });
        for (const { tile, index, slotName } of placements) {
            const card = this.requireNode(hand, slotName);
            const home = this.handHome(card);
            const selected = this.selectedTiles.has(index);
            card.active = true;
            // The authority uses -1 for a concealed/undisclosed tile in a
            // public snapshot.  That is a valid state, not a sprite id; keep
            // the prefab's card-back frame instead of rejecting the whole
            // snapshot while trying to resolve `1/hand/-1`.
            if (Number.isSafeInteger(tile) && tile > 0) {
                if (!this.referenceArt?.localHand(card, tile)) this.setTile(card, tile);
            } else if (this.readOnly && !this.referenceArt?.handBack(card, 0, Number(slotName), slotName === 'Touch')) {
                this.setTile(card, 0);
            }
            const restY = home.y;
            const slot: HandSlot = { index, tile, node: card, restY };
            if (tile > 0) this.handSlots.push(slot);
            if (this.handGesture?.slot.node !== card || !this.handGesture.moved) {
                card.setPosition(home.x, selected ? this.playLineIn(hand) : restY, home.z);
            }
        }
    }

    /** XQP renders by legacy suit order: tong, tiao, wan; AOO uses semantic tile IDs. */
    private xqpTileOrder(tile: number): number {
        const reference = chengduXqpTileId(tile);
        return reference >= 0 ? reference : tile + 40;
    }

    private applyShortHandLayout(snapshot: Chengdu1001RoomSnapshot, hand: Node, touchArea: Node, count: number): void {
        const rule = snapshot.createRules?.chengduReferenceRules as {
            readonly valuesByType?: Readonly<Record<string, { readonly array?: readonly number[] }>>;
        } | undefined;
        // Same horizontal offset as XQP's seven-tile variant; the input
        // region moves with the hand, while all local slot coordinates stay authored.
        if (Number(rule?.valuesByType?.['10']?.array?.[1]) !== 7) return;
        const xByCount: Readonly<Record<number, number>> = { 0: 345, 8: 345, 7: 345, 5: 235, 4: 205, 2: 110, 1: 65 };
        const x = xByCount[count] ?? 0;
        hand.setPosition(x, hand.position.y, hand.position.z);
        touchArea.setPosition(x, touchArea.position.y, touchArea.position.z);
    }

    private handHome(card: Node): Vec3 {
        let home = this.authoredHandPositions.get(card);
        if (!home) {
            home = card.position.clone();
            this.authoredHandPositions.set(card, home);
        }
        return home;
    }

    private canTouchHand(snapshot: Chengdu1001RoomSnapshot): boolean {
        return Date.now() >= this.exchangePresentationUntil && !snapshot.finished && (snapshot.openingPhase === 'EXCHANGE'
            ? !this.hasSubmittedOpening(snapshot, 'exchanges')
            : snapshot.phase === 'PLAYING' && snapshot.legalActions?.includes('DISCARD') === true);
    }

    private playLineIn(hand: Node): number {
        const marker = this.requireNode(this.requireTable(), this.seatPath(0, 'PlayClickLine'));
        return hand.getComponent(UITransform)?.convertToNodeSpaceAR(marker.worldPosition).y ?? 18;
    }

    private handLocation(event: EventTouch, hand: Node): Vec3 | null {
        const transform = hand.getComponent(UITransform);
        const p = event.getUILocation();
        return transform?.convertToNodeSpaceAR(new Vec3(p.x, p.y, 0)) ?? null;
    }

    private bindHandGestures(): void {
        const area = this.requireNode(this.requireTable(), this.seatPath(0, 'HandTouchArea'));
        const hand = this.requireNode(this.requireTable(), this.seatPath(0, 'HandCard'));
        area.on(Node.EventType.TOUCH_START, (event: EventTouch) => {
            const snapshot = this.snapshot;
            if (!snapshot || !this.canTouchHand(snapshot) || this.discardIntentPending || this.handGesture) return;
            const point = this.handLocation(event, hand);
            if (!point) return;
            // Tiles overlap slightly. Honor the visible selected tile before the
            // authored sibling order, using the same hit boxes for UI scaling.
            const hit = (slot: HandSlot): boolean => {
                const size = slot.node.getComponent(UITransform);
                const pos = slot.node.position;
                return Boolean(size && Math.abs(point.x - pos.x) <= size.width / 2
                    && Math.abs(point.y - pos.y) <= size.height / 2);
            };
            const slot = this.handSlots.find(slot => this.selectedTiles.has(slot.index) && hit(slot))
                ?? this.handSlots.find(hit);
            if (!slot) { this.selectedTiles.clear(); this.renderHand(snapshot); this.renderActions(snapshot); return; }
            const pointScreen = event.getUILocation();
            const id = event.getID();
            if (id == null) return;
            this.handGesture = { id, slot, startX: pointScreen.x, startY: pointScreen.y,
                selectedBefore: this.selectedTiles.has(slot.index), moved: false };
            event.propagationStopped = true;
        }, this);
        area.on(Node.EventType.TOUCH_MOVE, (event: EventTouch) => {
            const gesture = this.handGesture;
            if (!gesture || gesture.id !== event.getID() || this.snapshot?.openingPhase === 'EXCHANGE') return;
            const p = event.getUILocation();
            gesture.moved ||= Math.hypot(p.x - gesture.startX, p.y - gesture.startY) > TOUCH_MOVE_SLOP;
            const pos = this.handLocation(event, hand);
            if (gesture.moved && pos) gesture.slot.node.setPosition(pos);
            event.propagationStopped = true;
        }, this);
        const finish = (event: EventTouch): void => {
            const gesture = this.handGesture;
            if (!gesture || gesture.id !== event.getID()) return;
            this.handGesture = null;
            const snapshot = this.snapshot;
            if (!snapshot) return;
            // Creator sends node TOUCH_CANCEL for a real release outside its
            // hit box. The original input code still identifies that release
            // as TOUCH_END. A true platform cancel must only reset the card.
            const releasedInside = event.type === Node.EventType.TOUCH_END;
            const released = releasedInside || event.getEventCode() === Node.EventType.TOUCH_END;
            const currentTile = snapshot.seats[String(this.localSeat)]?.cards[gesture.slot.index];
            if (released && this.canTouchHand(snapshot) && currentTile === gesture.slot.tile) {
                if (snapshot.openingPhase === 'EXCHANGE') {
                    if (releasedInside) this.toggleTile(gesture.slot.index);
                } else {
                    const point = event.getUILocation();
                    const dx = point.x - gesture.startX;
                    const dy = point.y - gesture.startY;
                    const moved = gesture.moved || Math.hypot(dx, dy) > TOUCH_MOVE_SLOP;
                    const pos = this.handLocation(event, hand);
                    const swipedUp = dy > TOUCH_MOVE_SLOP && pos !== null && pos.y >= this.playLineIn(hand);
                    if (swipedUp || (releasedInside && !moved && gesture.selectedBefore)) {
                        this.sendDiscard(gesture.slot.tile);
                    } else if (moved && gesture.selectedBefore && pos && pos.y < gesture.slot.restY) {
                        this.selectedTiles.clear();
                    } else if (releasedInside) {
                        this.selectedTiles.clear();
                        this.selectedTiles.add(gesture.slot.index);
                    }
                }
            }
            this.renderHand(snapshot);
            this.renderActions(snapshot);
            event.propagationStopped = true;
        };
        area.on(Node.EventType.TOUCH_END, finish, this);
        area.on(Node.EventType.TOUCH_CANCEL, finish, this);
    }

    private sendDiscard(tile: number): void {
        if (this.discardIntentPending || !this.snapshot?.legalActions?.includes('DISCARD')) return;
        this.discardIntentPending = true;
        this.selectedTiles.clear();
        this.run(async () => {
            try { await this.actions.discard(tile); }
            finally { this.discardIntentPending = false; }
        });
    }

    private renderActions(snapshot: Chengdu1001RoomSnapshot): void {
        if (this.readOnly) {
            this.requireNode(this.requireTable(), 'OperateBtn').active = false;
            return;
        }
        this.renderOperationButtons(snapshot);
    }

    private renderOperationButtons(snapshot: Chengdu1001RoomSnapshot): void {
        const bar = this.requireNode(this.requireTable(), 'OperateBtn');
        for (const child of [...bar.children]) {
            child.active = false;
            if (child.name.startsWith('ChengduGang_')) { child.removeFromParent(); child.destroy(); }
        }
        if (Date.now() < this.exchangePresentationUntil) {
            bar.active = false;
            return;
        }
        const available = new Set(snapshot.legalActions ?? []);
        const actions: Array<{ name: string; run: () => Promise<void>; candidate?: Chengdu1001GangCandidate }> = [];
        if (this.localSeat >= 0 && snapshot.openingPhase === 'EXCHANGE'
            && !this.hasSubmittedOpening(snapshot, 'exchanges')) {
            actions.push({ name: 'ExchangeCard', run: () => this.actions.exchange(this.exchangeTiles(snapshot)) });
        } else if (this.localSeat >= 0 && snapshot.openingPhase === 'DINGQUE'
            && !this.hasSubmittedOpening(snapshot, 'missingSuits')) {
            const lack = this.requireNode(bar, 'Lack');
            // Reference prefab slots are tong/tiao/wan; initialise every Spine
            // explicitly because the saved prefab animation is only a placeholder.
            const suits = ['TONG', 'TIAO', 'WAN'] as const;
            const counts = [0, 0, 0];
            for (const tile of snapshot.seats[String(this.localSeat)]?.cards ?? []) {
                const id = chengduXqpTileId(tile);
                if (id >= 0) counts[Math.floor(id / 9)]++;
            }
            const recommended = counts.indexOf(Math.min(...counts));
            const animations = ['tong', 'tiao', 'wan'].map((name, index) => name + (index === recommended ? '3' : '2'));
            suits.forEach((suit, index) => {
                const node = this.requireNode(lack, String(index));
                node.getComponent(sp.Skeleton)?.setAnimation(0, animations[index], true);
                this.bindNativeButton(node, () => this.actions.dingque(suit));
            });
            lack.active = true;
        } else if (snapshot.phase === 'PLAYING') {
            if (available.has('PENG')) actions.push({ name: 'Peng', run: () => this.actions.peng(this.pairTiles(snapshot, 2)) });
            if (available.has('GANG')) snapshot.gangCandidates.forEach(candidate => actions.push({ name: 'Gang',
                candidate, run: () => this.actions.gang(candidate, snapshot.stateVersion) }));
            if (available.has('HU')) {
                const selfDraw = snapshot.currentSeat === this.localSeat && snapshot.currentSeatHasDrawn;
                actions.push({ name: selfDraw ? 'ZiMo' : 'Hu', run: this.actions.hu });
            }
            if (available.has('PASS')) actions.push({ name: 'Pass', run: this.actions.pass });
            // Regular play uses the second tap or the authored drag threshold,
            // not XQP's optional special-rule confirm button.
        }
        let gangIndex = 0;
        actions.forEach(({ name, run, candidate }) => {
            let node = this.requireNode(bar, name);
            if (candidate && gangIndex++ > 0) {
                node = instantiate(node);
                node.name = `ChengduGang_${candidate.type}_${candidate.mahjongId}`;
                bar.addChild(node);
            }
            if (candidate) {
                const tileNode = node.getChildByName('Mahjong');
                if (!tileNode) throw new Error('[chengdu1001] MJ_CommonRoom_2D missing OperateBtn/Gang/Mahjong');
                tileNode.active = candidate.type === 3 || candidate.type === 4;
                if (tileNode.active) this.setTile(tileNode, candidate.mahjongId);
            }
            const buttonNode = this.findButtonTemplate(node) ?? node;
            this.bindNativeButton(buttonNode, run);
            if (name === 'ExchangeCard') buttonNode.getComponent(Button)!.interactable = this.selectedCardValues(snapshot).length === 3;
            node.active = true;
        });
        bar.active = bar.children.some(child => child.active);
        bar.getComponent(Layout)?.updateLayout(true);
    }

    private pairTiles(snapshot: Chengdu1001RoomSnapshot, count: number): readonly number[] {
        const cards = snapshot.seats[String(this.localSeat)]?.cards ?? [];
        const matching = cards.filter(tile => tile === snapshot.lastDiscard).slice(0, count);
        if (matching.length !== count) throw new Error('手牌不足，无法碰或杠');
        return matching;
    }

    private hasSubmittedOpening(snapshot: Chengdu1001RoomSnapshot, choice: 'exchanges' | 'missingSuits'): boolean {
        return this.localSeat >= 0 && snapshot.openingSelections?.[choice]?.[String(this.localSeat)] === true;
    }

    private mountMahjongRoomPrefab(presentationPrefab: Prefab): void {
        const table = instantiate(presentationPrefab);
        this.setLayerRecursively(table);
        // Authored animation samples are visible in the prefab. They are not
        // gameplay events; leave them hidden until an authority event owns them.
        for (const name of ['OutCardHint', 'PengGangHint', 'HuTips', 'ExchangeSpine', 'BaoZi']) {
            const node = table.getChildByName(name);
            if (node) node.active = false;
        }
        for (let physical = 0; physical < 4; physical += 1) {
            const seat = table.getChildByPath(this.seatPath(physical));
            for (const name of ['DanceShow', 'OperationDisplay', 'Spine', 'DAGangSpine', 'LackSpine', 'OperationTipSpine']) {
                const node = seat?.getChildByName(name);
                if (node) node.active = false;
            }
        }
        const operationBar = table.getChildByName('OperateBtn');
        if (operationBar) {
            operationBar.active = false;
        }
        this.tableView = table;
        this.root.addChild(table);
        table.setSiblingIndex(0);
        if (this.snapshot) this.render(this.snapshot, this.localUserId);
    }

    private findButtonTemplate(node: Node | null): Node | null {
        if (!node) return null;
        if (node.getComponent(Button)) return node;
        for (const child of node.children) {
            const found = this.findButtonTemplate(child);
            if (found) return found;
        }
        return null;
    }

    private run(action: () => Promise<void>): void {
        try {
            void action().catch(error => {
                this.showError(error instanceof Error ? error.message : String(error));
            });
        } catch (error) {
            this.showError(error instanceof Error ? error.message : String(error));
        }
    }

    private toggleTile(index: number): void {
        const snapshot = this.snapshot;
        const tile = snapshot?.seats[String(this.localSeat)]?.cards[index];
        if (!snapshot || typeof tile !== 'number' || !Number.isSafeInteger(tile) || tile <= 0) return;
        const exchange = snapshot.openingPhase === 'EXCHANGE'
            && !this.hasSubmittedOpening(snapshot, 'exchanges');
        if (!exchange && !(snapshot.phase === 'PLAYING' && snapshot.legalActions?.includes('DISCARD'))) return;
        if (this.selectedTiles.has(index)) { this.selectedTiles.delete(index); return; }
        if (!exchange) this.selectedTiles.clear();
        if (this.selectedTiles.size < (exchange ? 3 : 1)) this.selectedTiles.add(index);
    }

    private exchangeTiles(snapshot: Chengdu1001RoomSnapshot): readonly number[] {
        const tiles = this.selectedCardValues(snapshot);
        if (tiles.length !== 3) throw new Error('请选择三张手牌');
        const reference = snapshot.createRules?.chengduReferenceRules as {
            valuesByType?: Readonly<Record<string, { array?: readonly number[] }>>;
        } | undefined;
        const sameSuit = reference?.valuesByType?.['3']?.array?.[1] !== 1;
        if (sameSuit && new Set(tiles.map(tile => Math.floor(tile / 10))).size !== 1) {
            throw new Error('换三张必须选择相同花色');
        }
        return tiles;
    }

    private selectedCardValues(snapshot: Chengdu1001RoomSnapshot): readonly number[] {
        const own = this.localSeat >= 0 ? snapshot.seats[String(this.localSeat)] : undefined;
        if (!own) return [];
        return [...this.selectedTiles].sort((a, b) => a - b)
            .map(index => own.cards[index]).filter((tile): tile is number => Number.isSafeInteger(tile));
    }

    private findLocalSeat(snapshot: Chengdu1001RoomSnapshot, playerId: number): number {
        for (const [seat, data] of Object.entries(snapshot.seats)) {
            if (String(data.playerId) === String(playerId)) return Number(seat);
        }
        return -1;
    }

    private setLayerRecursively(node: Node): void {
        node.layer = Layers.Enum.UI_2D;
        for (const child of node.children) this.setLayerRecursively(child);
    }

    private requireTable(): Node {
        if (!this.tableView) throw new Error('[chengdu1001] MJ_CommonRoom_2D is not mounted');
        return this.tableView;
    }

    private seatPath(seat: number, child?: string): string {
        const base = `Users/Seat_${seat}`;
        return child ? `${base}/${child}` : base;
    }

    private requireNode(root: Node, path: string): Node {
        const node = root.getChildByPath(path);
        if (!node) throw new Error(`[chengdu1001] ${root.name} missing ${path}`);
        return node;
    }

    private requireLabel(root: Node, path: string): Label {
        const node = this.requireNode(root, path);
        const label = node.getComponent(Label);
        if (!label) throw new Error(`[chengdu1001] ${root.name} missing Label on ${path}`);
        return label;
    }

    private bindNativeButton(node: Node, action: () => Promise<void>): void {
        const button = node.getComponent(Button);
        if (!button) throw new Error(`[chengdu1001] ${node.name} missing native Button`);
        button.clickEvents = [];
        node.off(Button.EventType.CLICK);
        node.on(Button.EventType.CLICK, () => this.run(action), this);
    }

    private facePrefix(physical: number): string {
        return physical === 1 ? '2/out' : physical === 3 ? '4/out' : '1/down';
    }

    private setTile(node: Node, tile: number, prefix = '1/hand'): void {
        const sprite = node.getComponent(Sprite);
        const icon = node.getChildByName('Icon')?.getComponent(Sprite);
        const target = sprite ?? icon;
        if (!target) throw new Error(`[chengdu1001] ${node.name} missing native tile Sprite`);
        const frame = this.tileAtlas.getSpriteFrame(`${prefix}/${tile}`);
        if (!frame) throw new Error(`[chengdu1001] tile atlas missing ${prefix}/${tile}`);
        target.spriteFrame = frame;
        if (sprite && icon) icon.node.active = false;
    }

    private validateNativeTree(): void {
        const table = this.requireTable();
        for (const path of ['BG', 'Direction', 'ResidueCard/Num', this.seatPath(0, 'HandCard'),
            this.seatPath(0, 'HandCard/Touch'), this.seatPath(0, 'HandTouchArea'),
            this.seatPath(0, 'HandCardCover'), 'OutCardHint', 'PengGangHint',
            'HuTips', 'ExchangeSpine', 'OperateBtn/Peng', 'OperateBtn/Gang', 'OperateBtn/Hu',
            'OperateBtn/ZiMo', 'OperateBtn/Pass', 'OperateBtn/Play', 'OperateBtn/Lack',
            'OperateBtn/ExchangeCard']) this.requireNode(table, path);
        for (let seat = 0; seat < 4; seat += 1) {
            for (const child of ['PutCard', 'PileCard', 'OutCard']) {
                this.requireNode(table, this.seatPath(seat, child));
            }
        }
    }
}
