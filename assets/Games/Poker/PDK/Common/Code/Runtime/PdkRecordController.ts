import { Button, instantiate, isValid, Label, Node, UITransform, Vec3 } from 'cc';
import type { LegacyForm } from '../../../../../../Common/Code/Runtime/ui/LegacyFormManager';
import { GameRequestIdentity } from '../../../../../../Common/Code/Runtime/network/GameRequestIdentity';
import type { CommonRoomHeadPort } from '../../../../../Common/Code/Room/CommonRoomHeadMount';
import type { PdkRuntime } from './PdkRuntime';
import type { PdkShareController } from './PdkShareController';

export class PdkRecordController {
    private commonHeadPort: CommonRoomHeadPort | null = null;
    private form: LegacyForm | null = null;
    private terminalPayload: Record<string, unknown> = {};
    private continuing = false;
    private rematchOperationId = '';
    // A completed match remains an active room while players decide whether to
    // rematch. Returning must therefore execute the normal authoritative leave
    // path instead of pretending that Authority has already removed the room.
    private readonly returnLobby = (): void => this.requestLeave(
        this.terminalPayload.dissolved === true ? 'pdk-room-dissolved' : 'record-exit');
    private readonly continueMatch = (): void => { void this.continueRoom(); };
    private readonly shareMore = (): void => this.openShare();
    private readonly showDetails = (): void => this.shareController.shareLink();
    private readonly buttonDisposers: Array<() => void> = [];

    public constructor(
        private readonly runtime: PdkRuntime,
        private readonly requestLeave: (reason: string) => void,
        private readonly showMessage: (message: string) => void,
        private readonly shareController: PdkShareController,
        private readonly openShare: () => void,
        private readonly closeSettlement: () => void,
    ) {}

    public onCreate(form: LegacyForm): void {
        this.form = form;
        this.bindButtons();
        this.logRuntimeBinding(form);
    }

    /** Common injects the only CommonHead lifecycle owner after room mount. */
    public setCommonRoomHeadPort(headPort: CommonRoomHeadPort): void {
        this.commonHeadPort = headPort;
    }

    public onShow(form?: LegacyForm, roomEnd?: unknown): void {
        if (form) this.form = form;
        this.terminalPayload = this.record(roomEnd);
        this.rematchOperationId = '';
        this.bindButtons();
        this.render();
    }
    public destroy(): void { this.unbindButtons(); this.form = null; }

    private bindButtons(): void {
        this.unbindButtons();
        this.bindButton('BottomBar/NormalActions/Btn_ReturnLobby', this.returnLobby);
        this.bindButton('BottomBar/FinishedActions/Btn_ReturnLobby', this.returnLobby);
        this.bindButton('BottomBar/NormalActions/Btn_Continue', this.continueMatch);
        this.bindButton('BottomBar/NormalActions/Btn_ShareMore', this.shareMore);
        this.bindButton('BottomBar/FinishedActions/Btn_Details', this.showDetails);
    }

    private unbindButtons(): void {
        for (const dispose of this.buttonDisposers.splice(0)) dispose();
    }

    private bindButton(path: string, callback: () => void): void {
        const node = this.node(path);
        if (!node) return;
        node.on(Button.EventType.CLICK, callback, this);
        this.buttonDisposers.push(() => {
            if (isValid(node, true) && (node as unknown as { _eventProcessor?: unknown })._eventProcessor) {
                node.off(Button.EventType.CLICK, callback, this);
            }
        });
    }

    private render(): void {
        const room = this.runtime.getRoom();
        const cachedRoomEnd = this.record(room.GetRoomProperty('roomEnd'));
        const payload = Object.keys(this.terminalPayload).length > 0 ? this.terminalPayload : cachedRoomEnd;
        const nestedRecord = this.record(payload.record);
        const record = Object.keys(nestedRecord).length > 0 ? nestedRecord : payload;
        const dissolved = payload.dissolved === true;
        const playersByPos = this.runtime.getRoomPosManager().GetRoomAllUserInfo() ?? {};
        const players: Array<Record<string, unknown>> = (dissolved && Array.isArray(record.players)
            ? record.players : Object.values(playersByPos)).filter((value): value is Record<string, unknown> =>
                Boolean(value && typeof value === 'object' && (!dissolved || Number(value.pid) > 0)))
            .sort((a, b) => Number(a.pos) - Number(b.pos));
        const infos = Array.isArray(record.recordPosInfosList) ? record.recordPosInfosList : [];
        const rows = players.map((player, index) => dissolved
            ? infos.find((item: any) => Number(item?.pid) === Number(player.pid)) ?? {}
            : infos[index] ?? {});
        const known = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
        const scores = rows.map((item: any) => dissolved
            ? known(item.point) ? item.point : undefined : Number(item.point ?? 0));
        const completeTotals = scores.length > 0 && scores.every(known);
        const maxPoint = completeTotals ? Math.max(...scores.filter(known)) : Number.NEGATIVE_INFINITY;
        const rounds = record.setCnt ?? room.GetRoomProperty('setID') ?? 0;
        this.text('TopBar/RoomIdLabel', '房间号:' + (record.roomKey ?? room.GetRoomProperty('key') ?? ''));
        this.text('TopBar/RoundCountLabel', '局数:' + rounds + (dissolved && Number.isSafeInteger(record.roundLimit)
            ? '/' + record.roundLimit : ''));
        this.text('TopBar/EndTimeLabel', dissolved
            ? '房间已解散' : '结束时间：' + this.date(record.endSec));
        this.active('BottomBar/NormalActions', !dissolved);
        this.active('BottomBar/FinishedActions', dissolved);
        // The old Details action sends an invitation; an ended room must not offer it.
        this.active('BottomBar/FinishedActions/Btn_Details', !dissolved);
        const bestIndex = !dissolved || Number(rounds) > 0 ? scores.findIndex(score => score === maxPoint) : -1;
        const bestUser = bestIndex >= 0 ? players[bestIndex] : undefined;
        this.active('BestWinnerPanel', !dissolved || Boolean(bestUser));
        const bestHead = this.node('BestWinnerPanel/BestWinnerHead');
        if (bestHead) bestHead.active = Boolean(bestUser);
        if (bestHead && bestUser) void this.renderUserHead(bestHead, bestUser, '大赢家');
        this.text('BestWinnerPanel/BestWinnerScoreLabel', Number.isFinite(maxPoint)
            ? (maxPoint > 0 ? `+${maxPoint}` : String(maxPoint)) : '');
        // FinalSettlement is only opened after the authority marks the match finished.
        // Every seated player may vote for an in-place rematch, regardless of room origin.
        this.active('BottomBar/NormalActions/Btn_Continue', !dissolved);
        this.text('BottomBar/NormalActions/Btn_Continue/ContinueLabel', '继续游戏');
        const content = this.node('UserList/UserListView/UserListContent');
        const template = this.node('UserList/UserListView/UserListContent/UserItemTemplate');
        const itemAt = (index: number): Node | null => {
            if (!content || !template) return null;
            if (index === 0) return template;
            const name = `UserItem${index + 1}`;
            let item = content.getChildByName(name);
            if (!item) {
                item = instantiate(template);
                item.name = name;
                content.addChild(item);
            }
            return item;
        };
        for (let index = 0; index < 4; index += 1) {
            const item = itemAt(index);
            const player = players[index];
            const info = rows[index] ?? {};
            if (item) item.active = Boolean(player);
            if (!player) continue;
            const root = item ? this.pathOf(item) : '';
            const point = scores[index];
            const headMount = item?.getChildByName('Head');
            if (!headMount) throw new Error(`BigSettlement 玩家条目缺少 Head 挂点: ${index}`);
            void this.renderUserHead(headMount, player, `玩家列表${index}`);
            this.text(root + '/Statistics/WinCount/WinCountLabel', String(info.winCount ?? (dissolved ? '—' : 0)));
            this.text(root + '/Statistics/LoseCount/LoseCountLabel', String(info.loseCount ?? (dissolved ? '—' : 0)));
            this.active(root + '/TotalScore/TotalWinScoreLabel', point !== undefined && point > 0);
            this.active(root + '/TotalScore/TotalLoseScoreLabel', point === undefined || point <= 0);
            this.text(root + '/TotalScore/TotalWinScoreLabel', point !== undefined && point > 0 ? '+' + point : '');
            this.text(root + '/TotalScore/TotalLoseScoreLabel', point === undefined ? '—' : point <= 0 ? String(point) : '');
        }
    }

    /** 大结算与小结算共用 CommonHead/List，禁止再维护独立头像遮罩和地址加载链路。 */
    private async renderUserHead(mount: Node, player: Record<string, unknown>, source: string): Promise<void> {
        const headPort = this.commonHeadPort;
        if (!headPort) throw new Error('COMMON_ROOM_HEAD_PORT_REQUIRED');
        if (!mount.isValid) return;
        const mounted = await headPort.mount(mount, 'List', () => mount.isValid);
        if (!mount.isValid) return;
        const head = mounted.node;
        const listVariant = mounted.variant;
        const mountSize = mount.getComponent(UITransform)?.contentSize;
        const variantSize = listVariant.getComponent(UITransform)?.contentSize;
        const scale = mountSize && variantSize && variantSize.width > 0 && variantSize.height > 0
            ? Math.min(mountSize.width / variantSize.width, mountSize.height / variantSize.height)
            : 1;
        head.setScale(new Vec3(scale, scale, 1));
        head.setPosition(-listVariant.position.x * scale, -listVariant.position.y * scale, 0);
        this.textAt(head, 'List/Lb_UserName', String(player.name ?? player.nickName ?? ''));
        this.activeAt(head, 'List/Icon_Banker', Number(player.pid) === Number(this.runtime.getRoom().GetRoomProperty('ownerID')));
        await mounted.controller.showUserAvatar(Number(player.pid ?? 0), String(player.headImageUrl ?? ''));
        console.info('[PDK BigSettlement head]', {
            roomId: Number(this.runtime.getRoomManager().GetEnterRoomID()),
            playerId: Number(player.pid ?? 0), source,
        });
    }

    private async continueRoom(): Promise<void> {
        if (this.continuing || this.terminalPayload.dissolved === true) return;
        this.continuing = true;
        const button = this.node('BottomBar/NormalActions/Btn_Continue')?.getComponent(Button);
        if (button) button.interactable = false;
        try {
            const roomId = Number(this.runtime.getRoomManager().GetEnterRoomID());
            if (!this.rematchOperationId) this.rematchOperationId = new GameRequestIdentity('pdk-rematch', roomId).next();
            console.info('[PDK BigSettlement rematch]', {
                roomId,
                playerId: this.runtime.getUserId(),
                operationId: this.rematchOperationId,
            });
            await this.runtime.action('rematch', 'common.room.rematch_req', {
                roomID: roomId,
                operationId: this.rematchOperationId,
                idempotencyKey: this.rematchOperationId,
            });
            // Closing by changing node.active leaves LegacyFormManager's shown
            // stack and full-screen modal input mask alive. Always close through
            // the manager so the resumed room becomes interactive immediately.
            this.closeSettlement();
        } catch (error: any) {
            const interrupted = String(error?.message ?? '').includes('REQUEST_INTERRUPTED_NOT_REPLAYABLE');
            this.showMessage(interrupted ? '连接正在恢复，请稍后再次点击继续游戏'
                : error?.message ?? '无法继续游戏，请联系赛事举办方');
        } finally {
            this.continuing = false;
            if (button?.isValid) button.interactable = true;
        }
    }

    private date(value: unknown): string {
        const raw = Number(value ?? Date.now());
        const date = new Date(raw < 100000000000 ? raw * 1000 : raw);
        const pad = (number: number) => number < 10 ? `0${number}` : String(number);
        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
    }

    private node(path: string): Node | null {
        return this.form?.find(path) ?? this.form?.find(`FinalSettlementPanel/${path}`) ?? null;
    }
    private record(value: unknown): Record<string, any> {
        return value && typeof value === 'object' && !Array.isArray(value)
            ? value as Record<string, any> : {};
    }
    private logRuntimeBinding(form: LegacyForm): void {
        const prefab = (form.node as unknown as { _prefab?: { asset?: { uuid?: string } } })._prefab?.asset;
        const details = ['BottomBar/NormalActions/Btn_ReturnLobby', 'BottomBar/NormalActions/Btn_Continue'].map(path => {
            const node = this.node(path);
            const transform = node?.getComponent(UITransform);
            const button = node?.getComponent(Button);
            return { path: node ? `${form.node.name}/FinalSettlementPanel/${path}` : path, found: Boolean(node),
                interactable: button?.interactable ?? false, active: node?.activeInHierarchy ?? false,
                hitArea: transform?.getBoundingBoxToWorld() ?? null };
        });
        console.info('[PDK BigSettlement binding]', JSON.stringify({
            bundle: 'poker-common', asset: 'Prefab/BigSettlement_0', uuid: prefab?.uuid ?? '',
            instanceRoot: form.node.name, details,
        }));
    }
    private active(path: string, value: boolean): void { const node = this.node(path); if (node) node.active = value; }
    private text(path: string, value: string): void { const label = this.node(path)?.getComponent(Label); if (label) label.string = value; }
    private activeAt(root: Node, path: string, value: boolean): void {
        const node = root.getChildByPath(path);
        if (node) node.active = value;
    }
    private textAt(root: Node, path: string, value: string): void {
        const label = root.getChildByPath(path)?.getComponent(Label);
        if (label) label.string = value;
    }
    private pathOf(node: Node): string {
        const names: string[] = [];
        let current: Node | null = node;
        while (current && current !== this.form?.node) {
            names.unshift(current.name);
            current = current.parent;
        }
        return names.join('/');
    }
}
