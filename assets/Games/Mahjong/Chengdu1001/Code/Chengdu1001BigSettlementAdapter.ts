import { Button, Component, Label, Node, Sprite, instantiate } from 'cc';
import { UserAvatarService } from '../../../../Common/Code/UI/UserAvatarService';

const LOG_PREFIX = '[chengdu1001BigSettlement]';

export interface Chengdu1001BigSettlementUser {
    readonly playerId: string;
    readonly displayName: string;
    readonly avatarUrl?: string;
    /** Omitted when the authority does not publish aggregate win/loss counts. */
    readonly winCount?: number;
    readonly loseCount?: number;
    readonly totalScore?: number;
}

/**
 * Display-only projection of the authoritative final-settlement payload.
 * Scoring, winner selection and room completion must be supplied by the server path.
 */
export interface Chengdu1001BigSettlementData {
    readonly roomId: string;
    readonly stateVersion: number;
    readonly operationId?: string;
    readonly currentRound: number;
    readonly totalRounds: number;
    readonly endedAtText: string;
    readonly roomFinished: boolean;
    readonly hasRoundDetails?: boolean;
    readonly bestWinnerUserId?: string;
    readonly players: readonly Chengdu1001BigSettlementUser[];
}

export interface Chengdu1001BigSettlementActions {
    readonly returnLobby: () => void | Promise<void>;
    readonly continueGame: () => void | Promise<void>;
    readonly shareMore?: () => void | Promise<void>;
    readonly showDetails?: () => void | Promise<void>;
}

type BoundButton = Readonly<{ button: Button; handler: () => void }>;

export class Chengdu1001BigSettlementAdapter {
    private readonly boundButtons: BoundButton[] = [];
    private readonly generatedUserItems: Node[] = [];
    private disposed = false;

    constructor(
        private readonly root: Node,
        private readonly actions: Chengdu1001BigSettlementActions,
    ) {
        if (root.name !== 'BigSettlement_0') {
            throw new Error(`${LOG_PREFIX} unexpected root name: ${root.name}`);
        }
        this.bindActions();
    }

    async render(data: Chengdu1001BigSettlementData): Promise<void> {
        this.ensureActive();
        this.validate(data);
        this.root.active = true;

        this.setLabel('FinalSettlementPanel/TopBar/RoomIdLabel', `房号:${data.roomId}`);
        this.setLabel('FinalSettlementPanel/TopBar/RoundCountLabel', `局数:${data.currentRound}/${data.totalRounds}`);
        this.setLabel('FinalSettlementPanel/TopBar/EndTimeLabel', data.endedAtText);

        this.node('FinalSettlementPanel/BottomBar/NormalActions').active = !data.roomFinished;
        this.node('FinalSettlementPanel/BottomBar/FinishedActions').active = data.roomFinished;
        this.node('FinalSettlementPanel/BottomBar/FinishedActions/Btn_Details').active =
            Boolean(this.actions.showDetails) && data.hasRoundDetails !== false;

        await Promise.all([
            this.renderBestWinner(data),
            this.renderUsers(data),
        ]);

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
        this.clearGeneratedUsers();
        this.disposed = true;
    }

    private async renderBestWinner(data: Chengdu1001BigSettlementData): Promise<void> {
        const panel = this.node('FinalSettlementPanel/BestWinnerPanel');
        const winner = data.bestWinnerUserId
            ? data.players.find((player) => player.playerId === data.bestWinnerUserId)
            : undefined;
        panel.active = Boolean(winner);
        if (!winner) {
            return;
        }

        this.setLabel('FinalSettlementPanel/BestWinnerPanel/BestWinnerHead/NickNameBackground/BestWinnerNameLabel', winner.displayName);
        this.setLabel('FinalSettlementPanel/BestWinnerPanel/BestWinnerScoreLabel', this.formatScore(winner.totalScore));
        await this.setAvatar(
            this.node('FinalSettlementPanel/BestWinnerPanel/BestWinnerHead/AvatarSquare/AvatarMask/AvatarImage'),
            winner,
        );
    }

    private async renderUsers(data: Chengdu1001BigSettlementData): Promise<void> {
        const content = this.node('FinalSettlementPanel/UserList/UserListView/UserListContent');
        const template = this.node('FinalSettlementPanel/UserList/UserListView/UserListContent/UserItemTemplate');
        template.active = false;
        this.clearGeneratedUsers();

        // XQP keeps the received player order; the best-winner panel is separate.
        await Promise.all(data.players.map(async (player, rank) => {
            const item = instantiate(template);
            item.name = `Rank_${rank + 1}_Player_${player.playerId}`;
            item.active = true;
            content.addChild(item);
            this.generatedUserItems.push(item);

            this.setLabelFrom(item, 'Head/NickNameBackground/UserNameLabel', player.displayName);
            this.setLabelFrom(item, 'Statistics/WinCount/WinCountLabel', player.winCount === undefined ? '--' : String(player.winCount));
            this.setLabelFrom(item, 'Statistics/LoseCount/LoseCountLabel', player.loseCount === undefined ? '--' : String(player.loseCount));
            const score = player.totalScore;
            this.setLabelFrom(item, 'TotalScore/TotalWinScoreLabel',
                score === undefined || score >= 0 ? this.formatScore(score) : '');
            this.setLabelFrom(item, 'TotalScore/TotalLoseScoreLabel',
                score !== undefined && score < 0 ? this.formatScore(score) : '');
            await this.setAvatar(this.nodeFrom(item, 'Head/AvatarSquare/AvatarMask/AvatarImage'), player);
        }));
    }

    private bindActions(): void {
        this.bindButton('FinalSettlementPanel/BottomBar/NormalActions/Btn_ReturnLobby', this.actions.returnLobby);
        this.bindButton('FinalSettlementPanel/BottomBar/NormalActions/Btn_Continue', this.actions.continueGame);
        this.bindOptionalButton('FinalSettlementPanel/BottomBar/NormalActions/Btn_ShareMore', this.actions.shareMore);
        this.bindButton('FinalSettlementPanel/BottomBar/FinishedActions/Btn_ReturnLobby', this.actions.returnLobby);
        this.bindOptionalButton('FinalSettlementPanel/BottomBar/FinishedActions/Btn_Details', this.actions.showDetails);
    }

    private bindOptionalButton(path: string, action: (() => void | Promise<void>) | undefined): void {
        const node = this.node(path);
        node.active = Boolean(action);
        if (action) {
            this.bindButton(path, action);
        }
    }

    private bindButton(path: string, action: () => void | Promise<void>): void {
        const button = this.component(this.node(path), Button, path);
        const handler = (): void => {
            Promise.resolve(action()).catch((error: unknown) => {
                console.error(LOG_PREFIX, 'action failed', { path, error });
            });
        };
        button.node.on('click', handler, this);
        this.boundButtons.push({ button, handler });
    }

    private async setAvatar(node: Node, player: Chengdu1001BigSettlementUser): Promise<void> {
        const sprite = this.component(node, Sprite, node.name);
        await UserAvatarService.assign(sprite, Number(player.playerId), player.avatarUrl);
    }

    private validate(data: Chengdu1001BigSettlementData): void {
        if (!data.roomId || !Number.isInteger(data.stateVersion) || data.stateVersion < 0) {
            throw new Error(`${LOG_PREFIX} invalid roomId/stateVersion`);
        }
        if (!Number.isInteger(data.currentRound) || !Number.isInteger(data.totalRounds)
            || data.currentRound < 0 || data.totalRounds < data.currentRound) {
            throw new Error(`${LOG_PREFIX} invalid round summary`);
        }
        const playerIds = new Set(data.players.map((player) => player.playerId));
        if (playerIds.size !== data.players.length || [...playerIds].some((playerId) => !playerId)) {
            throw new Error(`${LOG_PREFIX} duplicate or empty playerId`);
        }
        if (data.bestWinnerUserId && !playerIds.has(data.bestWinnerUserId)) {
            throw new Error(`${LOG_PREFIX} bestWinnerUserId is absent from players`);
        }
    }

    private clearGeneratedUsers(): void {
        for (const item of this.generatedUserItems) {
            item.removeFromParent();
            item.destroy();
        }
        this.generatedUserItems.length = 0;
    }

    private setLabel(path: string, value: string): void {
        this.setLabelFrom(this.root, path, value);
    }

    private setLabelFrom(root: Node, path: string, value: string): void {
        this.component(this.nodeFrom(root, path), Label, path).string = value;
    }

    private node(path: string): Node {
        return this.nodeFrom(this.root, path);
    }

    private nodeFrom(root: Node, path: string): Node {
        let current: Node | null = root;
        for (const segment of path.split('/')) {
            current = current.getChildByName(segment);
            if (!current) {
                throw new Error(`${LOG_PREFIX} missing node: ${path}`);
            }
        }
        return current;
    }

    private component<T extends Component>(node: Node, type: new (...args: any[]) => T, context: string): T {
        const component = node.getComponent(type);
        if (!component) {
            throw new Error(`${LOG_PREFIX} missing component at ${context}`);
        }
        return component;
    }

    private formatScore(score: number | undefined): string {
        if (score === undefined) return '—';
        return score > 0 ? `+${score}` : String(score);
    }

    private ensureActive(): void {
        if (this.disposed) {
            throw new Error(`${LOG_PREFIX} adapter is disposed`);
        }
    }
}
