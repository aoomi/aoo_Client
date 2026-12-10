import { Button, Label, Layout, Node, Sprite, SpriteAtlas, Toggle, instantiate } from 'cc';
import { UserAvatarService } from '../../../../Common/Code/UI/UserAvatarService';
import { Chengdu1001TileArt, chengduXqpTileId } from './Chengdu1001TileArt';

const LOG_PREFIX = '[chengdu1001SmallSettlement]';

export interface Chengdu1001RoundSettlementUser {
    readonly playerId: string;
    readonly displayName: string;
    readonly avatarUrl?: string;
    readonly scoreDelta: number;
    readonly detailLines: readonly string[];
    readonly handTiles?: readonly number[];
    readonly melds?: readonly { readonly tiles: readonly number[]; readonly concealed: boolean }[];
    readonly winningSequence?: number;
}

/** Authoritative single-round settlement projection; this view never calculates scores. */
export interface Chengdu1001RoundSettlementData {
    readonly roomId: string;
    readonly stateVersion: number;
    readonly operationId?: string;
    readonly currentRound: number;
    readonly totalRounds: number;
    readonly settledAtText: string;
    readonly ruleText: string;
    readonly canContinue?: boolean;
    readonly players: readonly Chengdu1001RoundSettlementUser[];
}

export interface Chengdu1001SmallSettlementActions {
    readonly continueGame: () => void | Promise<void>;
    readonly exitRoom: () => void | Promise<void>;
    readonly share?: () => void | Promise<void>;
    readonly returnReplay?: () => void | Promise<void>;
}

interface SettlementPaging {
    readonly history?: readonly Chengdu1001RoundSettlementData[];
    readonly closeHistory?: () => void;
    readonly startAtFirst?: boolean;
    readonly showFinal?: () => void | Promise<void>;
    readonly historyPageChanged?: (data: Chengdu1001RoundSettlementData) => void;
}

type BoundButton = Readonly<{ button: Button; handler: () => void }>;

/**
 * 成都血战单局结算展示器，只消费服务端权威结算数据。
 * All displayed player and round values are supplied by the authoritative state push.
 */
export class Chengdu1001SmallSettlementAdapter {
    private readonly boundButtons: BoundButton[] = [];
    private readonly generatedUserItems: Node[] = [];
    private disposed = false;
    private pages: readonly Chengdu1001RoundSettlementData[] = [];
    private pageIndex = 0;
    private liveRound: Chengdu1001RoundSettlementData | null = null;
    private paging: SettlementPaging = {};

    constructor(
        private readonly root: Node,
        private readonly actions: Chengdu1001SmallSettlementActions,
        private readonly tileAtlas: SpriteAtlas,
        private readonly referenceArt?: Chengdu1001TileArt,
    ) {
        if (root.name !== 'SmallSettlement') {
            throw new Error(`${LOG_PREFIX} unexpected root name: ${root.name}`);
        }
        this.bindActions();
    }

    async render(data: Chengdu1001RoundSettlementData, paging: SettlementPaging = {}): Promise<void> {
        this.ensureActive();
        this.validate(data);
        const byRound = new Map<number, Chengdu1001RoundSettlementData>();
        for (const entry of paging.history ?? []) {
            if (entry.roomId === data.roomId) byRound.set(entry.currentRound, entry);
        }
        byRound.set(data.currentRound, data);
        this.pages = [...byRound.values()].sort((left, right) => left.currentRound - right.currentRound);
        this.liveRound = data;
        this.pageIndex = paging.startAtFirst ? 0 : this.pages.findIndex(entry => entry.currentRound === data.currentRound);
        this.paging = paging;
        this.show();
        await this.renderPage();
    }

    private async renderPage(): Promise<void> {
        const data = this.pages[this.pageIndex];
        if (!data || this.disposed) return;
        this.setLabel('Small/Top/Num', `局数:${data.currentRound}/${data.totalRounds}`);
        this.setLabel('Small/Top/Time', data.settledAtText);
        this.setLabel('Small/Top/RoomID', `房号:${data.roomId}`);
        this.setLabel('Small/Bottom/PageTurning/Num', `${this.pageIndex + 1}/${this.pages.length}`);
        this.setLabel('Small/Bottom/Rule/Label', data.ruleText);
        const pagePath = 'Small/Bottom/PageTurning';
        this.node(pagePath).active = this.pages.length > 1;
        const setEnabled = (path: string, value: boolean): void => {
            const btn = this.node(path).getComponent(Button);
            if (btn) btn.interactable = value;
        };
        setEnabled(`${pagePath}/LeftArrows`, this.pageIndex > 0);
        setEnabled(`${pagePath}/RightArrows`, this.pageIndex + 1 < this.pages.length);
        const live = !this.paging.closeHistory && !this.paging.showFinal;
        const browsing = Boolean(this.paging.closeHistory);
        if (this.paging.historyPageChanged) this.setLabel('Small/Bottom/Btns/Goon/Label', '返回');
        this.node('Small/Bottom/Btns/Goon').active = live || browsing;
        this.node('Small/Bottom/Btns/BigSettlement').active = Boolean(this.paging.showFinal) && !browsing;
        this.node('Small/Bottom/Btns/Return').active = Boolean(this.paging.showFinal) && !browsing;
        setEnabled('Small/Bottom/Btns/Goon', browsing || (live && this.liveRound === data && data.canContinue !== false));
        this.paging.historyPageChanged?.(data);
        await this.renderUsers(data.players);
    }

    async enrichHistoryPage(data: Chengdu1001RoundSettlementData): Promise<void> {
        if (this.disposed || !this.paging.closeHistory) return;
        this.validate(data);
        this.pages = this.pages.map(page => page.roomId === data.roomId && page.currentRound === data.currentRound ? data : page);
        const active = this.pages[this.pageIndex];
        if (active === data) await this.renderUsers(data.players);
    }

    private async turnPage(delta: number): Promise<void> {
        const next = this.pageIndex + delta;
        if (next < 0 || next >= this.pages.length) return;
        this.pageIndex = next;
        await this.renderPage();
    }

    show(): void {
        this.ensureActive();
        this.root.active = true;
    }

    hide(): void {
        this.ensureActive();
        this.root.active = false;
    }

    dispose(): void {
        if (this.disposed) {
            return;
        }
        for (const { button, handler } of this.boundButtons) {
            button.node.off('click', handler, this);
        }
        this.boundButtons.length = 0;
        this.clearUsers();
        this.disposed = true;
    }

    private async renderUsers(players: readonly Chengdu1001RoundSettlementUser[]): Promise<void> {
        const content = this.node('Small/Users/View/Content');
        const template = this.node('Small/Users/View/Content/Clone');
        template.active = false;
        this.clearUsers();

        await Promise.all(players.map(async (player) => {
            const item = instantiate(template);
            item.name = `Player_${player.playerId}`;
            item.active = true;
            content.addChild(item);
            this.generatedUserItems.push(item);

            this.setLabelFrom(item, 'Head/NickName/Name', player.displayName);
            const win = this.nodeFrom(item, 'Score/Win');
            const lose = this.nodeFrom(item, 'Score/Lose');
            win.active = player.scoreDelta >= 0;
            lose.active = player.scoreDelta < 0;
            this.setLabelFrom(item, player.scoreDelta >= 0 ? 'Score/Win' : 'Score/Lose',
                this.formatScore(player.scoreDelta));
            this.setLabelFrom(item, 'CardType/Label', player.detailLines.join(' '));
            this.renderTiles(item, player);
            await UserAvatarService.assign(this.nodeFrom(item, 'Head/Square/Mask/Avatar').getComponent(Sprite),
                Number(player.playerId), player.avatarUrl);
        }));
    }

    private bindActions(): void {
        this.bindButton('Small/Bottom/Btns/Goon', () =>
            this.paging.closeHistory ? this.paging.closeHistory() : this.actions.continueGame());
        this.bindButton('Small/Bottom/Btns/Return', this.actions.exitRoom);
        this.bindButton('Small/Bottom/Btns/BigSettlement', () => this.paging.showFinal?.());
        this.bindButton('Small/Bottom/PageTurning/LeftArrows', () => this.turnPage(-1));
        this.bindButton('Small/Bottom/PageTurning/RightArrows', () => this.turnPage(1));
    }

    private bindButton(path: string, action: () => void | Promise<void>): void {
        this.bindButtonNode(this.node(path), action);
    }

    private bindButtonNode(node: Node, action: () => void | Promise<void>): void {
        const button = node.getComponent(Button);
        if (!button) {
            throw new Error(`${LOG_PREFIX} missing Button: ${this.pathOf(node)}`);
        }
        const handler = (): void => {
            void Promise.resolve(action()).catch((error: unknown) => {
                console.error(LOG_PREFIX, 'action failed', {
                    node: this.pathOf(node),
                    error: error instanceof Error ? error.message : String(error),
                });
            });
        };
        node.on('click', handler, this);
        this.boundButtons.push({ button, handler });
    }

    private renderTiles(item: Node, player: Chengdu1001RoundSettlementUser): void {
        const hand = this.nodeFrom(item, 'HandCard');
        const handClone = this.nodeFrom(hand, 'Clone');
        handClone.active = false;
        const handTiles = [...(player.handTiles ?? [])].sort((left, right) => chengduXqpTileId(left) - chengduXqpTileId(right));
        for (const tile of handTiles) {
            const card = instantiate(handClone);
            hand.addChild(card);
            card.active = true;
            if (!this.referenceArt?.localHand(card, tile)) this.setTile(card, tile, '1/hand');
        }
        const meldHost = this.nodeFrom(item, 'PutCard');
        const open = this.nodeFrom(meldHost, 'Clone');
        const concealed = this.nodeFrom(meldHost, 'AnGang');
        open.active = concealed.active = false;
        for (const meld of player.melds ?? []) {
            const group = instantiate(meld.concealed ? concealed : open);
            meldHost.addChild(group);
            group.active = true;
            for (const card of group.children) {
                const index = Number(card.name);
                card.active = Number.isInteger(index) && index >= 0 && index < meld.tiles.length;
                if (card.active) {
                    const tile = meld.tiles[index];
                    const faceDown = (meld.concealed && index < 3) || tile === 0;
                    if (!this.referenceArt?.settlementMeld(card, tile, faceDown)) {
                        this.setTile(card, faceDown ? 0 : tile, '1/down');
                    }
                }
            }
        }
        hand.getComponent(Layout)?.updateLayout();
        meldHost.getComponent(Layout)?.updateLayout();
        // The sequence is public; the current authority does not publish the
        // settlement's exact winning-tile type or the detailed fan breakdown.
        const hu = this.nodeFrom(item, 'Hu');
        const seq = this.nodeFrom(hu, 'Sequence');
        const sequence = Number(player.winningSequence);
        hu.active = Number.isInteger(sequence) && sequence >= 1 && sequence <= seq.children.length;
        this.nodeFrom(hu, 'Type').active = false;
        seq.active = hu.active;
        for (const badge of seq.children) {
            badge.active = Number(badge.name) === sequence;
            const toggle = badge.getComponent(Toggle);
            if (toggle && badge.active) toggle.isChecked = true;
        }
        this.nodeFrom(item, 'Head/StatusIcon').active = false;
    }

    private setTile(node: Node, tile: number, prefix: string): void {
        const sprite = node.getComponent(Sprite);
        const frame = this.tileAtlas.getSpriteFrame(`${prefix}/${tile}`);
        if (sprite && frame) sprite.spriteFrame = frame;
        const icon = node.getChildByName('Icon');
        if (icon) icon.active = false;
        if (!frame) node.active = false;
    }

    private validate(data: Chengdu1001RoundSettlementData): void {
        if (!data.roomId || !Number.isInteger(data.stateVersion) || data.stateVersion < 0) {
            throw new Error(`${LOG_PREFIX} invalid authority identity`);
        }
        if (!Number.isInteger(data.currentRound) || !Number.isInteger(data.totalRounds)
            || data.currentRound < 1 || data.totalRounds < data.currentRound) {
            throw new Error(`${LOG_PREFIX} invalid round counters`);
        }
        if (data.players.length < 2 || data.players.length > 4) {
            throw new Error(`${LOG_PREFIX} invalid player count: ${data.players.length}`);
        }
        const playerIds = new Set<string>();
        for (const player of data.players) {
            if (!player.playerId || !player.displayName || !Number.isFinite(player.scoreDelta)) {
                throw new Error(`${LOG_PREFIX} invalid authoritative player settlement`);
            }
            if (playerIds.has(player.playerId)) {
                throw new Error(`${LOG_PREFIX} duplicate playerId: ${player.playerId}`);
            }
            playerIds.add(player.playerId);
        }
    }

    private setLabel(path: string, value: string): void {
        this.setLabelFrom(this.root, path, value);
    }

    private setLabelFrom(root: Node, path: string, value: string): void {
        const node = this.nodeFrom(root, path);
        const label = node.getComponent(Label);
        if (!label) {
            throw new Error(`${LOG_PREFIX} missing Label: ${this.pathOf(node)}`);
        }
        label.string = value;
    }

    private node(path: string): Node {
        return this.nodeFrom(this.root, path);
    }

    private nodeFrom(root: Node, path: string): Node {
        let cursor: Node | null = root;
        for (const segment of path.split('/')) {
            cursor = cursor.getChildByName(segment);
            if (!cursor) {
                throw new Error(`${LOG_PREFIX} missing node: ${path}`);
            }
        }
        return cursor;
    }

    private clearUsers(): void {
        for (const item of this.generatedUserItems) {
            item.removeFromParent();
            item.destroy();
        }
        this.generatedUserItems.length = 0;
    }

    private ensureActive(): void {
        if (this.disposed) {
            throw new Error(`${LOG_PREFIX} adapter already disposed`);
        }
    }

    private formatScore(value: number): string {
        return value > 0 ? `+${value}` : String(value);
    }

    private pathOf(node: Node): string {
        const segments: string[] = [];
        let cursor: Node | null = node;
        while (cursor) {
            segments.unshift(cursor.name);
            cursor = cursor.parent;
        }
        return segments.join('/');
    }
}
