import {
    Button,
    Color,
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
    Widget,
} from 'cc';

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
    readonly hu: () => Promise<void>;
    readonly pass: () => Promise<void>;
    readonly peng: (tiles: readonly number[]) => Promise<void>;
    readonly gang: (candidate: Chengdu1001GangCandidate, stateVersion: number) => Promise<void>;
    readonly exchange: (tiles: readonly number[]) => Promise<void>;
    readonly dingque: (suit: 'WAN' | 'TIAO' | 'TONG') => Promise<void>;
    readonly refresh: () => Promise<void>;
}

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

    public constructor(private readonly actions: Chengdu1001RoomActions,
        mahjongRoomPresentationPrefab: Prefab, private readonly tileAtlas: SpriteAtlas,
        private readonly actionSpines: ReadonlyMap<string, sp.SkeletonData> = new Map()) {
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
    }

    public mount(parent: Node): void {
        const table = this.requireTable();
        const background = this.requireNode(table, 'BG');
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

    public render(snapshot: Chengdu1001RoomSnapshot, localUserId: number): void {
        const previous = this.snapshot;
        const previousHand = previous?.seats[String(this.localSeat)]?.cards;
        const nextSeat = this.findLocalSeat(snapshot, localUserId);
        const nextHand = snapshot.seats[String(nextSeat)]?.cards;
        if (!previous || nextSeat !== this.localSeat || previous.roundNo !== snapshot.roundNo
            || previous.openingPhase !== snapshot.openingPhase || !previousHand || !nextHand
            || previousHand.length !== nextHand.length
            || previousHand.some((tile, index) => tile !== nextHand[index])) this.selectedTiles.clear();
        this.snapshot = snapshot;
        this.localUserId = localUserId;
        this.localSeat = this.findLocalSeat(snapshot, localUserId);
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
                this.playOperationEffect(meld.operation === 'PENG' ? 'peng' : 'gang', physical);
            });
            if (next.winners.includes(seat) && !previous.winners.includes(seat)) {
                this.playOperationEffect(previous.currentSeat === seat && previous.currentSeatHasDrawn ? 'zimo' : 'diaopao', physical);
            }
        }
    }
    private playOperationEffect(action: string, physical: number): void {
        const data = this.actionSpines.get(action);if (!data) return;
        const table = this.requireTable();const parent = table.getChildByName('Effect') ?? table;
        const anchor = table.getChildByPath(this.seatPath(physical, 'Spine'));
        const transform = parent.getComponent(UITransform);if (!anchor || !transform) return;
        const node = new Node(`ChengduEffect_${action}_${physical}`);this.setLayerRecursively(node);
        node.addComponent(UITransform).setContentSize(256, 256);parent.addChild(node);
        node.setPosition(transform.convertToNodeSpaceAR(anchor.worldPosition));node.setScale(0.7, 0.7, 1);
        const skeleton = node.addComponent(sp.Skeleton);skeleton.skeletonData = data;
        this.effectNodes.add(node);skeleton.setCompleteListener(() => { this.effectNodes.delete(node);if (node.isValid) node.destroy(); });
        skeleton.setAnimation(0, action, false);
    }

    private renderSeats(snapshot: Chengdu1001RoomSnapshot): void {
        for (let physical = 0; physical < 4; physical += 1) {
            const player = this.requireNode(this.requireTable(), this.seatPath(physical));
            const seat = this.authoritySeat(snapshot, physical);
            const data = snapshot.seats[String(seat)];
            const revealed = snapshot.finished || snapshot.winners.includes(seat);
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
            const cover = this.requireNode(player, 'HandCardCover');
            cover.active = Boolean(data && seat !== this.localSeat && !revealed);
            for (const child of cover.children) {
                const index = Number(child.name);
                child.active = Boolean(data && Number.isSafeInteger(index) && index < data.cardCount);
                if (child.active) this.setTile(child, 0, physical === 0 ? '1/down' : `${physical + 1}/hand`);
            }
            const out = this.requireNode(player, 'OutCard');
            const lastDiscard = Number(snapshot.lastDiscard);
            out.active = Boolean(data && seat === (snapshot.lastDiscardSeat ?? snapshot.currentSeat)
                && Number.isSafeInteger(lastDiscard) && lastDiscard > 0);
            if (out.active && Number.isSafeInteger(lastDiscard) && lastDiscard > 0) this.setTile(out, lastDiscard, this.facePrefix(physical));
            if (seat !== this.localSeat) {
                const openHand = this.requireNode(player, 'HandCard');openHand.active = Boolean(data && revealed);
                for (const child of openHand.children) child.active = false;
                if (data && revealed) [...data.cards].sort((a, b) => a - b).forEach((tile, index) => {
                    const child = this.requireNode(openHand, index === 13 ? 'Touch' : String(index));
                    child.active = tile > 0;if (tile > 0) this.setTile(child, tile, this.facePrefix(physical));
                });
            }
            const discards = snapshot.discardedTiles?.[String(seat)] ?? [];
            for (const child of this.requireNode(player, 'PileCard').children) {
                const index = Number(child.name);child.active = Number.isSafeInteger(index) && index < discards.length;
                if (child.active) this.setTile(child, discards[index], this.facePrefix(physical));
            }
            const melds = snapshot.melds?.[String(seat)] ?? [];
            for (const group of this.requireNode(player, 'PutCard').children) {
                const meld = melds[Number(group.name)];group.active = Boolean(meld);
                if (!meld) continue;
                for (const tileNode of group.children) {
                    if (tileNode.name === 'paibei') {
                        tileNode.active = meld.tiles.every(tile => tile === 0);
                        if (tileNode.active) for (const back of tileNode.children) {
                            back.active = Number(back.name) < meld.tiles.length;
                            if (back.active) this.setTile(back, 0, this.facePrefix(physical));
                        }
                        continue;
                    }
                    const tile = meld.tiles[Number(tileNode.name)];tileNode.active = typeof tile === 'number' && tile > 0;
                    if (tileNode.active) this.setTile(tileNode, tile, this.facePrefix(physical));
                }
            }
        }
        const direction = this.requireNode(this.requireTable(), 'Direction');
        for (let seat = 0; seat < 4; seat += 1) this.requireNode(direction, String(seat)).active = this.authoritySeat(snapshot, seat) === snapshot.currentSeat;
        const phaseText = snapshot.phase === 'LOBBY' ? '等待准备'
            : snapshot.phase === 'SETTLED' ? '本局结束'
                : snapshot.openingPhase === 'EXCHANGE' ? '请选择换出的三张牌'
                    : snapshot.openingPhase === 'DINGQUE' ? '请选择定缺花色'
                        : snapshot.currentSeat === this.localSeat ? '轮到您操作' : '等待其他玩家';
        this.requireLabel(this.requireTable(), 'Direction/Time').string = phaseText;
        this.requireLabel(this.requireTable(), 'ResidueCard/Num').string = String(snapshot.wallRemaining ?? '--');
        this.renderDiscardPointer(snapshot);
    }
    private renderDiscardPointer(snapshot: Chengdu1001RoomSnapshot): void {
        const hint = this.requireTable().getChildByName('OutCardHint');
        if (!hint) return;
        hint.active = false;
        for (const child of hint.children) child.active = false;
        if (snapshot.finished || snapshot.phase !== 'PLAYING') return;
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
        const configured = Number(snapshot.createRules?.playerNum);
        const count = [2, 3, 4].includes(configured) ? configured
            : Math.max(2, ...Object.keys(snapshot.seats).map(seat => Number(seat) + 1));
        const positions = count === 2 ? [0, 2] : count === 3 ? [0, 1, 3] : [0, 1, 2, 3];
        const offset = positions.indexOf(physical);if (offset < 0) return -1;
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
        touchArea.active = Boolean(own?.cards.length);
        cover.active = Boolean(own && own.cards.length === 0 && own.cardCount > 0);
        for (const child of hand.children) child.active = false;
        const cards = (own?.cards ?? []).map((tile, index) => ({ tile, index }));
        const drawnIndex = snapshot.currentSeat === this.localSeat && Number(snapshot.lastDrawnTile) > 0
            ? cards.map(card => card.tile).lastIndexOf(Number(snapshot.lastDrawnTile)) : -1;
        cards.sort((left, right) => (left.index === drawnIndex ? 1 : 0) - (right.index === drawnIndex ? 1 : 0)
            || left.tile - right.tile || left.index - right.index);
        cards.forEach(({ tile, index }, displayIndex) => {
            const drawn = index === drawnIndex || displayIndex === 13;
            const card = this.requireNode(hand, drawn ? 'Touch' : String(displayIndex));
            if (drawn) {
                const first = this.requireNode(hand, '0'), second = this.requireNode(hand, '1');
                card.setPosition(first.position.x + (second.position.x - first.position.x) * displayIndex + 12,
                    card.position.y, card.position.z);
            }
            const selected = this.selectedTiles.has(index);
            card.active = true;
            // The authority uses -1 for a concealed/undisclosed tile in a
            // public snapshot.  That is a valid state, not a sprite id; keep
            // the prefab's card-back frame instead of rejecting the whole
            // snapshot while trying to resolve `1/hand/-1`.
            if (Number.isSafeInteger(tile) && tile > 0) this.setTile(card, tile);
            card.setPosition(card.position.x, selected ? 18 : 0, card.position.z);
            card.off(Node.EventType.TOUCH_END);
            card.on(Node.EventType.TOUCH_END, () => {
                this.toggleTile(index); this.renderHand(snapshot); this.renderActions(snapshot);
            }, this);
        });
    }

    private renderActions(snapshot: Chengdu1001RoomSnapshot): void {
        this.renderOperationButtons(snapshot);
    }

    private renderOperationButtons(snapshot: Chengdu1001RoomSnapshot): void {
        const bar = this.requireNode(this.requireTable(), 'OperateBtn');
        for (const child of [...bar.children]) {
            child.active = false;
            if (child.name.startsWith('ChengduGang_')) { child.removeFromParent(); child.destroy(); }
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
            const animations = ['tong2', 'tiao2', 'wan2'];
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
            if (available.has('DISCARD')) {
                actions.push({ name: 'Play', run: () => this.actions.discard(this.selectedCardValues(snapshot)[0]) });
            }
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
            if (name === 'Play') buttonNode.getComponent(Button)!.interactable = this.selectedCardValues(snapshot).length === 1;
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
