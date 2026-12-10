import { Button, EventTouch, Label, Layout, Node, ScrollView, Toggle, UITransform, instantiate } from 'cc';
import { ProtocolClient } from '../../../Common/Code/Runtime/network/ProtocolClient';
import { LegacyForm, LegacyFormManager } from '../../../Common/Code/Runtime/ui/LegacyFormManager';
import { coverClubViewportOverlay } from './LegacyClubLandscapeAdapter';
import { clubQuickJoinConfigIdentity } from './ClubQuickJoinIdentity';
import { CATALOG_GAME_METADATA, getCatalogGameMetadata } from '../../../Games/Common/Code/Catalog/CatalogFamilyBindings';
import type { ClubRuleEditorHandoff } from '../../../Modules/CreateRoom/Code/PlaySelectorController';

type Mode = 'club' | 'union';
interface Context { mode?: Mode; roomFeeMode?: Mode; id?: number; clubId?: number; unionId?: number; minister?: number; unionPostType?: number; sourceRoute?: string; cfgData?: unknown; onTemplateSaved?: (value?: unknown) => void | Promise<void>; onTemplateChanged?: (enabledRoom?: unknown) => void | Promise<void> }
interface RoomConfig { id?: number; tagId?: number; configId?: number; gameIndex?: number; gameId?: number; gameType?: string; gameCode?: string; roomName?: string; name?: string; baseScore?: number; playingInfo?: string; wanfaDesc?: string; ruleDescription?: string; rules?: Record<string, unknown>; bRoomConfigure?: Record<string, unknown>; status?: number; sort?: number; isSelect?: boolean | number }

export function expandedRowHeight(
    rowAnchorY: number,
    collapsedHeight: number,
    childY: number,
    childAnchorY: number,
    childHeight: number,
): number {
    const childBottom = childY - childAnchorY * childHeight;
    const childTop = childY + (1 - childAnchorY) * childHeight;
    let required = collapsedHeight;
    if (rowAnchorY > 0) required = Math.max(required, -childBottom / rowAnchorY);
    if (rowAnchorY < 1) required = Math.max(required, childTop / (1 - rowAnchorY));
    return Math.ceil(required);
}

export class UnionRoomController {
    private readonly path = 'ui/club/ClubRoom';
    private form: LegacyForm | null = null;
    private context: Context = {};
    private rows: RoomConfig[] = [];
    private livePlayerCounts: Map<string, number> | null = null;
    private category = 0;
    private sortMode: 0 | 1 | 2 | 3 = 1;
    private session = 0;
    private loading: symbol | null = null;
    private mutation: symbol | null = null;
    private openingNewRuleEditor: ClubRuleEditorHandoff | null = null;
    private confirmation: symbol | null = null;
    private confirmationCleanup: (() => void) | null = null;
    private roomScrollGesture = false;
    private suppressMouseUntil = 0;
    private readonly disposers: Array<() => void> = [];
    private readonly rowDisposers: Array<() => void> = [];
    private readonly collapsedRowHeights = new WeakMap<Node, number>();

    public constructor(private readonly forms: LegacyFormManager, private readonly client: ProtocolClient) {}
    public install(): void { this.forms.register(this.path, { zOrder: 11, lifecycle: {
        onCreate: (form) => { this.bind(form); coverClubViewportOverlay(form.node, 'Mask'); },
        onShow: (form, value) => { this.bind(form); this.show(form, value); coverClubViewportOverlay(form.node, 'Mask'); },
        onClose: () => this.release(), onDestroy: () => this.release(),
    }}); }
    public dispose(): void { this.release(); }

    private bind(form: LegacyForm): void {
        this.releaseBindings();
        for (const path of ['Popup/Btn_Close', 'GameRule/Btn_Create']) this.require(form.node, path, Button);
        for (const path of ['GameRule/TypeSelect/All', 'GameRule/TypeSelect/MaJiang', 'GameRule/TypeSelect/Poker', 'GameRule/TypeSelect/LongCard']) this.require(form.node, path, Toggle);
        this.click(form.node.getChildByPath('Popup/Btn_Close')!, () => this.forms.close(this.path));
        this.click(form.node.getChildByPath('GameRule/Btn_Create')!, () => { void this.openNext(null); });
        const categories: Array<[string, number]> = [['All', 0], ['MaJiang', 1], ['Poker', 2], ['LongCard', 3]];
        for (const [name, value] of categories) { const toggle = form.node.getChildByPath(`GameRule/TypeSelect/${name}`)!.getComponent(Toggle)!; const change = (): void => { if (toggle.isChecked) { this.category = value; this.render(); } }; toggle.node.on(Toggle.EventType.TOGGLE, change); this.disposers.push(() => toggle.node.isValid && toggle.node.off(Toggle.EventType.TOGGLE, change)); }
        this.bindSort(form);
        this.bindOutsideCollapse(form);
    }

    private show(form: LegacyForm, value: unknown): void {
        this.session += 1; this.form = form; this.context = value && typeof value === 'object' ? value as Context : {}; this.rows = []; this.livePlayerCounts = null; this.category = 0; this.sortMode = 1; this.loading = null;
        this.failClosedAuthoredControls(form.node);
        this.resetSort(form.node);
        const mode = this.context.mode; const clubId = Number(this.context.clubId ?? this.context.id ?? 0); const unionId = Number(this.context.unionId ?? 0);
        if ((mode !== 'club' && mode !== 'union') || clubId <= 0 || (mode === 'union' && unionId <= 0)) { this.disableActions(form); void this.tip('缺少明确的亲友圈或联盟房间身份'); return; }
        for (const name of ['All', 'MaJiang', 'Poker', 'LongCard']) form.node.getChildByPath(`GameRule/TypeSelect/${name}`)!.getComponent(Toggle)!.setIsCheckedWithoutNotify(name === 'All');
        form.node.getChildByPath('GameRule/Btn_Create')!.getComponent(Button)!.interactable = true;
        void this.load(form, this.session);
    }

    private async load(form: LegacyForm, session: number): Promise<void> {
        const token = Symbol('union-room-load'); this.loading = token;
        const mode = this.context.mode!; const packet = { clubId: Number(this.context.clubId ?? this.context.id), unionId: Number(this.context.unionId ?? 0) };
        try {
            const result = await this.client.request<RoomConfig[] | { clubCreateGameSets?: RoomConfig[] }>(
                mode === 'union' ? 'union.CUnionRoomConfigItemList' : 'club.CClubGetCreateGameSet', packet);
            if (!this.current(form, session) || this.loading !== token) return;
            this.rows = Array.isArray(result) ? result : result.clubCreateGameSets ?? [];
            this.livePlayerCounts = null;
            this.render();
            void this.refreshLivePlayerCounts(form, session, mode, packet);
        } catch (error) { if (this.current(form, session) && this.loading === token) await this.tip(error instanceof Error ? error.message : '获取房间配置失败'); }
        finally { if (this.loading === token) this.loading = null; }
    }

    private async refreshLivePlayerCounts(form: LegacyForm, session: number, mode: Mode, packet: { clubId: number; unionId: number }): Promise<void> {
        try {
            const response = await this.client.request<unknown>(
                mode === 'union' ? 'union.CUnionGetAllRoomMin' : 'club.CClubGetAllRoomMin', packet);
            if (!this.current(form, session)) return;
            this.livePlayerCounts = this.readLivePlayerCounts(response);
            this.render();
        } catch {
            // Live occupancy is supplementary; a failed request must not hide configured tables.
        }
    }

    private readLivePlayerCounts(response: unknown): Map<string, number> | null {
        const source = response && typeof response === 'object' && !Array.isArray(response)
            ? (response as Record<string, unknown>).roomList : response;
        if (!Array.isArray(source)) return null;
        const counts = new Map<string, number>();
        for (const value of source) {
            if (!value || typeof value !== 'object') return null;
            const room = value as Record<string, unknown>;
            if (room.isClose === true || Number(room.isClose ?? 0) === 1) continue;
            if (!Array.isArray(room.posList)) return null;
            const occupied = room.posList.filter(position => {
                if (!position || typeof position !== 'object') return false;
                return Number((position as Record<string, unknown>).pid ?? 0) > 0;
            }).length;
            if (occupied === 0) continue;
            const key = this.liveRoomConfigIdentity(room);
            if (!key || this.rows.filter(row => this.roomConfigIdentity(row) === key).length !== 1) return null;
            counts.set(key, (counts.get(key) ?? 0) + occupied);
        }
        return counts;
    }

    private liveRoomConfigIdentity(room: Record<string, unknown>): string {
        const direct = { ...room };
        delete direct.roomKey;
        const directIdentity = clubQuickJoinConfigIdentity(direct);
        if (directIdentity) return directIdentity;
        for (const value of [room.roomCfg, room.bRoomConfigure, room.rules]) {
            if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
            const config = value as Record<string, unknown>;
            const identity = clubQuickJoinConfigIdentity(config);
            if (identity) return identity;
            const id = Number(config.id ?? 0);
            if (Number.isSafeInteger(id) && id > 0) return `id:${id}`;
        }
        return '';
    }

    private roomConfigIdentity(room: RoomConfig): string {
        const identity = clubQuickJoinConfigIdentity(room);
        if (identity) return identity;
        const id = Number(room.id ?? 0);
        return Number.isSafeInteger(id) && id > 0 ? `id:${id}` : '';
    }

    private livePlayerCountLabel(room: RoomConfig): string {
        if (!this.livePlayerCounts) return '—';
        const key = this.roomConfigIdentity(room);
        if (!key || this.rows.filter(row => this.roomConfigIdentity(row) === key).length !== 1) return '—';
        return String(this.livePlayerCounts.get(key) ?? 0);
    }

    private setRoomToggleAppearance(toggle: Toggle, enabled: boolean): void {
        toggle.setIsCheckedWithoutNotify(enabled);
        const checked = toggle.node.getChildByName('YesSelect');
        const unchecked = toggle.node.getChildByName('NoSelect');
        if (checked) checked.active = enabled;
        if (unchecked) unchecked.active = !enabled;
    }

    private render(): void {
        const form = this.form; if (!form) return; const root = form.node; const content = root.getChildByPath('GameRule/Room/View/Content') ?? root.getChildByPath('GameRule/Room/View'); const demo = root.getChildByPath('GameRule/Room/View/Demo'); if (!content || !demo) throw new Error('[UnionRoom] 缺少当前房间列表节点');
        this.releaseRows(); for (const child of [...content.children]) if (child !== demo && child.name.startsWith('Room_')) child.destroy(); demo.active = false;
        const visible = this.sortRows(this.rows.filter(row => this.category === 0 || this.gameClass(row) === this.category));
        visible.forEach((row, index) => {
            const node = instantiate(demo); node.name = `Room_${Number(row.gameIndex ?? row.configId ?? row.tagId ?? index)}`; node.active = true;
            const roomInfo = node.getChildByPath('RoomInfo'); if (roomInfo) roomInfo.active = false;
            const rowTransform = node.getComponent(UITransform); if (rowTransform) this.collapsedRowHeights.set(node, rowTransform.contentSize.height);
            this.text(node, 'Title/RoomName/Label', String(row.roomName ?? row.name ?? row.gameCode ?? row.gameType ?? '玩法配置'));
            this.text(node, 'Sort/Num', String(index + 1)); this.text(node, 'Gaming/Num/Label', this.livePlayerCountLabel(row));
            this.renderRoomInfo(node, row);
            const selectRow = (): void => { this.expandRow(content, node); };
            const toggle = node.getChildByPath('SelectRoom')?.getComponent(Toggle);
            if (toggle) {
                toggle.node.active = true;
                toggle.interactable = this.canManage() && !this.mutation;
                this.setRoomToggleAppearance(toggle, this.isRoomEnabled(row));
                toggle.node.setSiblingIndex(node.children.length - 1);
                const changeStatus = (): void => {
                    if (this.canManage()) {
                        this.setRoomToggleAppearance(toggle, toggle.isChecked);
                        void this.updateRoom(row, toggle.isChecked ? 0 : 1);
                    } else this.setRoomToggleAppearance(toggle, this.isRoomEnabled(row));
                };
                toggle.node.on(Toggle.EventType.TOGGLE, changeStatus);
                this.rowDisposers.push(() => toggle.node.isValid && toggle.node.off(Toggle.EventType.TOGGLE, changeStatus));
            }
            const show = node.getChildByPath('Btn_Show'); if (show) this.rowClick(show, () => {
                if (roomInfo?.active) this.collapseRows(); else selectRow();
            });
            const change = node.getChildByPath('RoomInfo/Btn_EditRoom');
            if (change) { change.getComponent(Button)!.interactable = this.canManage() && !this.mutation; this.rowClick(change, () => { if (this.canManage() && !this.mutation) void this.openNext(row); }); }
            const disable = node.getChildByPath('RoomInfo/Btn_Disable');
            if (disable) { disable.getComponent(Button)!.interactable = this.canManage() && !this.mutation; this.rowClick(disable, () => { if (this.canManage() && !this.mutation) void this.updateRoom(row, 1); }); }
            const enable = node.getChildByPath('RoomInfo/Btn_Enable');
            if (enable) { enable.getComponent(Button)!.interactable = this.canManage() && !this.mutation; this.rowClick(enable, () => { if (this.canManage() && !this.mutation) void this.updateRoom(row, 0); }); }
            const remove = node.getChildByPath('RoomInfo/Btn_DelRoom');
            if (remove) { remove.getComponent(Button)!.interactable = this.canManage() && !this.mutation; this.rowClick(remove, () => { if (this.canManage() && !this.mutation) void this.confirmDelete(row); }); }
            content.addChild(node);
        });
        content.getComponent(Layout)?.updateLayout();
    }

    private renderRoomInfo(node: Node, row: RoomConfig): void {
        const config = row.bRoomConfigure ?? row.rules ?? {};
        const roomName = String(config.roomName ?? row.roomName ?? row.name ?? row.gameCode ?? row.gameType ?? '');
        const nested = (value: unknown): Record<string, unknown> => value && typeof value === 'object' ? value as Record<string, unknown> : {};
        const baseCreateRoom = nested(config.baseCreateRoom);
        const rulePacket = nested(config.rulePacket);
        const baseScore = this.firstConfiguredNumber(config.baseScore, baseCreateRoom.baseScore, rulePacket.baseScore, row.baseScore, nested(row.rules).baseScore) ?? 1;
        const playingInfo = typeof (config.playingInfo ?? row.playingInfo) === 'string' ? String(config.playingInfo ?? row.playingInfo).trim() : '';
        const options = String(config.playOptions ?? config.playingOptions ?? config.selectedOptions
            ?? config.wanfaDesc ?? config.ruleDescription ?? config.playingInfo ?? row.wanfaDesc ?? row.ruleDescription ?? playingInfo).trim();
        const lines = [`底分:${baseScore}分`];
        if (this.context.mode === 'union') {
            const entry = this.firstConfiguredNumber(config.JoinGamePoint, config.roomSportsThreshold) ?? baseScore * 100;
            const exit = this.firstConfiguredNumber(config.autoDismiss) ?? baseScore * 50;
            const protocolFeeType = this.firstConfiguredNumber(nested(config.rule).type);
            const feeType = protocolFeeType === 2 ? 0 : protocolFeeType === 5 ? 1 : protocolFeeType === 1 ? 2
                : this.firstConfiguredNumber(config.roomSportsType) ?? 0;
            const conditions = this.feeConditions(config);
            const fee = feeType === 0
                ? (conditions.length ? conditions.map(condition => `阶梯超过${condition.minWin}分扣${condition.cost}分`).join('、') : '阶梯未配置')
                : feeType === 1
                    ? `每人扣${this.firstConfiguredNumber(config.roomSportsEveryoneConsume, conditions[0]?.cost) ?? '未配置'}分`
                    : `按比例扣${this.firstConfiguredNumber(config.percentage, config.roomSportsPercentage, conditions[0]?.cost) ?? '未配置'}%`;
            const guarantee = this.firstConfiguredNumber(config.roomSportsPrizePool, config.prizePool, config.guarantee, conditions[0]?.bd);
            lines.push(`入场:${entry}分`, `离场:${exit}分`, `收费方式:${fee}`, `保底:${guarantee ?? '未配置'}分`);
        }
        if (options) lines.push(`玩法选项:${options}`);

        const roomInfo = node.getChildByPath('RoomInfo');
        const gameRule = roomInfo?.getChildByPath('GameRule');
        const background = gameRule?.getChildByPath('Bg');
        const labelNode = background?.getChildByPath('Label');
        const label = labelNode?.getComponent(Label);
        const labelTransform = labelNode?.getComponent(UITransform);
        const backgroundTransform = background?.getComponent(UITransform);
        const gameRuleTransform = gameRule?.getComponent(UITransform);
        const roomInfoTransform = roomInfo?.getComponent(UITransform);
        if (label && labelTransform && backgroundTransform && gameRuleTransform && roomInfoTransform) {
            const text = lines.join('\n');
            label.string = text;
            label.enableWrapText = true;
            const fontSize = Math.max(1, label.fontSize || 26);
            const lineHeight = Math.max(fontSize, label.lineHeight || 30);
            const width = labelTransform.contentSize.width;
            const lineCount = this.wrappedLineCount(text, width, fontSize);
            const labelHeight = Math.max(lineHeight, lineCount * lineHeight);
            const bgHeight = Math.max(90, labelHeight + 24);
            const delta = bgHeight - backgroundTransform.contentSize.height;
            labelTransform.setContentSize(width, labelHeight);
            labelTransform.setAnchorPoint(0.5, 1);
            labelNode!.setPosition(0, bgHeight / 2 - 12, 0);
            backgroundTransform.setContentSize(backgroundTransform.contentSize.width, bgHeight);
            gameRuleTransform.setContentSize(backgroundTransform.contentSize.width, bgHeight);
            gameRule!.setPosition(gameRule!.position.x, gameRule!.position.y - delta / 2, gameRule!.position.z);
            roomInfoTransform.setContentSize(roomInfoTransform.contentSize.width, roomInfoTransform.contentSize.height + delta);
            this.layoutRoomInfoButtons(roomInfo!);
        }
        const disabled = node.getChildByPath('RoomInfo/Btn_Disable'); if (disabled) disabled.active = this.isRoomEnabled(row);
        const enabled = node.getChildByPath('RoomInfo/Btn_Enable'); if (enabled) enabled.active = !this.isRoomEnabled(row);
    }

    private firstConfiguredNumber(...values: unknown[]): number | null {
        for (const value of values) {
            if (value === null || value === undefined || value === '') continue;
            const number = Number(value);
            if (Number.isFinite(number)) return number;
        }
        return null;
    }

    private feeConditions(config: Record<string, unknown>): Array<{ minWin: number; cost: number; bd: number }> {
        const rule = config.rule && typeof config.rule === 'object' ? config.rule as Record<string, unknown> : {};
        const raw = Array.isArray(rule.conditions) ? rule.conditions
            : Array.isArray(config.bigWinnerConsumeList) ? config.bigWinnerConsumeList
                : Array.isArray(config.roomSportsThresholdList) ? config.roomSportsThresholdList : [];
        return raw.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object').map(item => ({
            minWin: this.firstConfiguredNumber(item.minWin, item.winScore) ?? 0,
            cost: this.firstConfiguredNumber(item.cost, item.sportsPoint) ?? 0,
            bd: this.firstConfiguredNumber(item.bd, item.prizePool, item.sportsPointCost) ?? 0,
        }));
    }

    private wrappedLineCount(text: string, width: number, fontSize: number): number {
        let lines = 0;
        for (const paragraph of text.split('\n')) {
            let used = 0;
            let paragraphLines = 1;
            for (const character of paragraph) {
                const characterWidth = /[^\u0000-\u00ff]/u.test(character) ? fontSize : fontSize * 0.56;
                if (used > 0 && used + characterWidth > width) { paragraphLines += 1; used = 0; }
                used += characterWidth;
            }
            lines += paragraphLines;
        }
        return Math.max(1, lines);
    }

    private layoutRoomInfoButtons(roomInfo: Node): void {
        const transform = roomInfo.getComponent(UITransform);
        if (!transform) return;
        const buttonWidth = Math.min(200, transform.contentSize.width * 0.25);
        const buttonHeight = Math.min(70, buttonWidth * 0.35);
        const rule = roomInfo.getChildByPath('GameRule');
        const ruleBackground = rule?.getChildByName('Bg') ?? null;
        const ruleTransform = ruleBackground?.getComponent(UITransform);
        const ruleBottom = rule && ruleBackground && ruleTransform
            ? rule.position.y + ruleBackground.position.y
                - ruleTransform.anchorPoint.y * ruleTransform.contentSize.height
            : -transform.contentSize.height;
        const y = ruleBottom - buttonHeight / 2 - 5;
        const positions: Array<[string, number]> = [
            ['Btn_Enable', -transform.contentSize.width * 0.3125],
            ['Btn_Disable', -transform.contentSize.width * 0.3125],
            ['Btn_DelRoom', 0],
            ['Btn_EditRoom', transform.contentSize.width * 0.3125],
        ];
        for (const [path, x] of positions) {
            const button = roomInfo.getChildByPath(path);
            const buttonTransform = button?.getComponent(UITransform);
            if (!button || !buttonTransform) continue;
            buttonTransform.setContentSize(buttonWidth, buttonHeight);
            button.setPosition(x, y, button.position.z);
        }
    }

    private expandRow(content: Node, target: Node): void {
        for (const row of content.children.filter(child => child.name.startsWith('Room_'))) {
            const expanded = row === target;
            const roomInfo = row.getChildByPath('RoomInfo'); if (roomInfo) roomInfo.active = expanded;
            const transform = row.getComponent(UITransform); const infoTransform = roomInfo?.getComponent(UITransform);
            if (transform) {
                const collapsedHeight = this.collapsedRowHeights.get(row) ?? transform.contentSize.height;
                const height = expanded && roomInfo && infoTransform
                    ? expandedRowHeight(transform.anchorPoint.y, collapsedHeight, roomInfo.position.y,
                        infoTransform.anchorPoint.y, infoTransform.contentSize.height)
                    : collapsedHeight;
                transform.setContentSize(transform.contentSize.width, height);
            }
        }
        content.getComponent(Layout)?.updateLayout();
    }
    private collapseRows(): void {
        const content = this.form?.node.getChildByPath('GameRule/Room/View/Content'); if (!content) return;
        for (const row of content.children.filter(child => child.name.startsWith('Room_'))) {
            const roomInfo = row.getChildByPath('RoomInfo'); if (roomInfo) roomInfo.active = false;
            const transform = row.getComponent(UITransform); const collapsed = this.collapsedRowHeights.get(row);
            if (transform && collapsed !== undefined) transform.setContentSize(transform.contentSize.width, collapsed);
        }
        content.getComponent(Layout)?.updateLayout();
    }
    private bindOutsideCollapse(form: LegacyForm): void {
        const room = form.node.getChildByPath('GameRule/Room'); const scroll = room?.getComponent(ScrollView) ?? null;
        const markScroll = (): void => { this.roomScrollGesture = true; };
        if (scroll && room) {
            room.on(ScrollView.EventType.SCROLL_BEGAN, markScroll); room.on(ScrollView.EventType.SCROLLING, markScroll);
            this.disposers.push(() => { if (!room.isValid) return; room.off(ScrollView.EventType.SCROLL_BEGAN, markScroll); room.off(ScrollView.EventType.SCROLLING, markScroll); });
        }
        const outside = (event: EventTouch, mode: 'touch' | 'mouse'): void => {
            const now = this.pointerNow();
            if (mode === 'mouse' && now <= this.suppressMouseUntil) return;
            if (mode === 'touch') this.suppressMouseUntil = now + 400;
            if (this.roomScrollGesture) { this.roomScrollGesture = false; return; }
            const target = event.target as Node | null; if (!target) return;
            const content = form.node.getChildByPath('GameRule/Room/View/Content');
            for (const row of content?.children.filter(child => child.name.startsWith('Room_')) ?? []) {
                if (this.contains(row.getChildByPath('RoomInfo'), target)
                    || this.contains(row.getChildByPath('Btn_Show'), target) || this.contains(row.getChildByPath('SelectRoom'), target)) return;
            }
            this.collapseRows();
        };
        const touch = (event: EventTouch): void => outside(event, 'touch');
        const mouse = (event: EventTouch): void => outside(event, 'mouse');
        form.node.on(Node.EventType.TOUCH_END, touch, this, true); form.node.on(Node.EventType.MOUSE_UP, mouse, this, true);
        this.disposers.push(() => { if (!form.node.isValid) return; form.node.off(Node.EventType.TOUCH_END, touch, this, true); form.node.off(Node.EventType.MOUSE_UP, mouse, this, true); });
    }
    private pointerNow(): number { return Date.now(); }
    private contains(root: Node | null, target: Node): boolean { for (let node: Node | null = target; node; node = node.parent) if (node === root) return true; return false; }

    private canManage(): boolean { return this.context.mode === 'union' ? Number(this.context.unionPostType ?? 0) === 3 : Number(this.context.minister ?? 0) === 2; }
    private roomConfigId(room: RoomConfig): number { return Number(room.id ?? room.gameIndex ?? room.configId ?? room.tagId ?? 0); }
    private isRoomEnabled(room: RoomConfig): boolean { return Number(room.status ?? 0) === 0; }
    private async updateRoom(room: RoomConfig, status: 0 | 1 | 2): Promise<void> {
        const form = this.form; const configId = this.roomConfigId(room);
        if (!form || !this.canManage() || configId <= 0 || this.mutation) return;
        const token = Symbol('union-room-mutation'); const session = this.session; this.mutation = token;
        this.setRoomActionsInteractable(false);
        const mode = this.context.mode!;
        const packet = mode === 'union'
            ? { clubId: Number(this.context.clubId ?? this.context.id), unionId: Number(this.context.unionId), unionRoomCfgId: configId, status }
            : { clubId: Number(this.context.clubId ?? this.context.id), gameIndex: configId, status };
        try {
            const result = await this.client.request<unknown>(
                mode === 'union' ? 'union.CUnionRoomCfgUpdate' : 'club.CClubCreateGameSetChangge', packet);
            if (!this.current(form, session) || this.mutation !== token) return;
            const envelope = result && typeof result === 'object' ? result as { clubCreateGameSets?: RoomConfig[] } : null;
            if (Array.isArray(result)) this.rows = result as RoomConfig[];
            else if (Array.isArray(envelope?.clubCreateGameSets)) this.rows = envelope.clubCreateGameSets;
            else if (status === 2) this.rows = this.rows.filter(item => item !== room);
            else room.status = status;
            this.render();
            const refreshLobby = this.context.onTemplateChanged ?? this.context.onTemplateSaved;
            await refreshLobby?.(status === 0 ? { gameIndex: configId } : undefined);
        } catch (error) {
            if (this.current(form, session) && this.mutation === token) {
                this.render();
                await this.tip(error instanceof Error ? error.message : '更新房间配置失败');
            }
        } finally {
            if (this.mutation === token) {
                this.mutation = null;
                if (this.current(form, session)) this.setRoomActionsInteractable(true);
            }
        }
    }

    private setRoomActionsInteractable(enabled: boolean): void {
        const content = this.form?.node.getChildByPath('GameRule/Room/View/Content');
        const interactable = enabled && this.canManage();
        for (const row of content?.children.filter(child => child.name.startsWith('Room_')) ?? []) {
            const toggle = row.getChildByPath('SelectRoom')?.getComponent(Toggle);
            if (toggle) toggle.interactable = interactable;
            for (const path of ['RoomInfo/Btn_Enable', 'RoomInfo/Btn_Disable', 'RoomInfo/Btn_EditRoom', 'RoomInfo/Btn_DelRoom']) {
                const button = row.getChildByPath(path)?.getComponent(Button);
                if (button) button.interactable = interactable;
            }
        }
    }
    private async confirmDelete(room: RoomConfig): Promise<void> {
        if (this.confirmation || this.mutation) return;
        const owner = this.form; const session = this.session; if (!owner) return;
        const token = Symbol('union-room-delete-confirm'); this.confirmation = token;
        const confirm = await this.forms.show('UIMessage', null, null, '确定删除该房间配置吗？正在游戏中的房间不会被删除。');
        if (!this.current(owner, session) || this.confirmation !== token || !confirm?.node?.isValid) { if (this.confirmation === token) this.confirmation = null; return; }
        const sure = confirm.node.getChildByPath('Btn_Sure'); const cancel = confirm.node.getChildByPath('Btn_Cancel'); const close = confirm.node.getChildByPath('Btn_Close');
        if (!sure?.getComponent(Button) || !cancel?.getComponent(Button) || !close?.getComponent(Button)) { this.confirmation = null; await this.tip('删除确认窗口缺少操作按钮'); return; }
        const cleanup = (): void => { sure.off(Button.EventType.CLICK, accept); cancel.off(Button.EventType.CLICK, dismiss); close.off(Button.EventType.CLICK, dismiss); if (this.confirmation === token) this.confirmation = null; if (this.confirmationCleanup === cleanup) this.confirmationCleanup = null; };
        const dismiss = (): void => { cleanup(); this.forms.close('UIMessage'); };
        const accept = (): void => { cleanup(); this.forms.close('UIMessage'); void this.updateRoom(room, 2); };
        this.confirmationCleanup = cleanup;
        sure.on(Button.EventType.CLICK, accept); cancel.on(Button.EventType.CLICK, dismiss); close.on(Button.EventType.CLICK, dismiss);
    }
    private async openNext(room: RoomConfig | null): Promise<void> {
        const form = this.form;
        if (!form || this.openingNewRuleEditor) return;
        const mode = this.context.mode!;
        const cfg = room?.bRoomConfigure ?? room?.rules ?? this.context.cfgData ?? null;
        const pack = { gameList: room?.gameCode || room?.gameType ? [room.gameCode ?? room.gameType] : [] };
        const editorContext = {
            ...this.context, mode, roomFeeMode: mode, clubId: Number(this.context.clubId ?? this.context.id),
            unionId: Number(this.context.unionId ?? 0), roomKey: '0',
            gameIndex: Number(room?.gameIndex ?? room?.configId ?? room?.tagId ?? 0),
            enableGameType: String(room?.gameCode ?? room?.gameType ?? ''), cfgData: cfg, roomConfig: cfg, templateRoomMode: true,
        };
        if (room) {
            try {
                await this.forms.show('UICreateRoom', pack, '', editorContext);
                if (this.form === form) this.forms.close(this.path);
            } catch (error: unknown) {
                if (this.form === form) await this.tip(error instanceof Error ? error.message : '打开创建房间失败');
            }
            return;
        }
        const session = this.session;
        const handoff: ClubRuleEditorHandoff = {
            isSourceCurrent: () => this.current(form, session) && form.isShown() && this.openingNewRuleEditor === handoff,
            commitSource: () => {
                if (!handoff.isSourceCurrent()) return false;
                this.openingNewRuleEditor = null;
                this.forms.close(this.path);
                return true;
            },
            abandon: () => { if (this.openingNewRuleEditor === handoff) this.openingNewRuleEditor = null; },
        };
        this.openingNewRuleEditor = handoff;
        try {
            const editor = await this.forms.mountForRecovery('UICreateRoom', pack, '', editorContext, handoff);
            if (!editor?.isShown() && handoff.isSourceCurrent()) handoff.abandon();
        } catch (error: unknown) {
            if (handoff.isSourceCurrent()) {
                handoff.abandon();
                await this.tip(error instanceof Error ? error.message : '打开创建房间失败');
            }
        }
    }

    private gameClass(row: RoomConfig): number {
        const code = String(row.gameCode ?? row.gameType ?? '').trim().toLowerCase();
        const metadata = code ? getCatalogGameMetadata(code) : Object.values(CATALOG_GAME_METADATA)
            .find(value => value.gameId === Number(row.gameId ?? 0));
        if (metadata?.category === 'MAHJONG') return 1;
        if (metadata?.category === 'POKER') return 2;
        if (metadata?.category === 'LONG_CARD' || metadata?.category === 'WORD_CARD') return 3;
        return 0;
    }
    private bindSort(form: LegacyForm): void {
        const root = form.node; const sort = root.getChildByPath('GameRule/Sort'); if (!sort) return;
        const more = sort.getChildByName('Btn_More')!; this.require(root, 'GameRule/Sort/Btn_More', Button);
        const supported: Array<[string, 0 | 1 | 2 | 3]> = [['Sort_0', 1], ['Sort_1', 0], ['Sort_2', 3], ['Sort_3', 2]];
        for (const name of ['Sort_0', 'Sort_1', 'Sort_2', 'Sort_3']) this.require(root, `GameRule/Sort/${name}`, Button);
        this.click(more, () => this.setSortExpanded(sort, !sort.getChildByName('Sort_0')!.active));
        for (const [name, mode] of supported) this.click(sort.getChildByName(name)!, () => {
            this.sortMode = mode;
            const label = sort.getChildByPath(`${name}/Label`)?.getComponent(Label)?.string ?? '';
            this.text(sort, 'Btn_More/Label', label);
            this.setSortExpanded(sort, false);
            this.render();
        });
    }
    private resetSort(root: Node): void {
        const sort = root.getChildByPath('GameRule/Sort'); if (!sort) return;
        sort.active = true;
        this.sortMode = 1;
        const label = sort.getChildByPath('Sort_0/Label')?.getComponent(Label)?.string ?? '';
        this.text(sort, 'Btn_More/Label', label);
        this.setSortExpanded(sort, false);
    }
    private setSortExpanded(sort: Node, expanded: boolean): void {
        for (const name of ['Sort_0', 'Sort_1', 'Sort_2', 'Sort_3']) {
            const option = sort.getChildByName(name); if (option) option.active = expanded;
        }
    }
    private sortRows(rows: RoomConfig[]): RoomConfig[] {
        const mode = this.sortMode;
        const weight = (row: RoomConfig): number => {
            const state = Number(row.sort); const tagId = Number(row.tagId ?? row.configId ?? row.gameIndex ?? 0);
            if (!Number.isInteger(state) || state < 0 || state > 3) return Number.MAX_SAFE_INTEGER;
            if (mode === 0) return state === 0 ? 0 : state === 1 ? 120 : 200 - tagId;
            if (mode === 1) return state === 0 ? 150 : state === 1 ? 120 : tagId;
            if (mode === 2) return state === 0 || state === 1 ? 100 + tagId : state === 2 ? tagId : 200 + tagId;
            return state === 0 ? 150 + tagId : state === 1 ? 100 + tagId : state === 2 ? 0 : tagId;
        };
        return rows.map((row, index) => ({ row, index })).sort((left, right) =>
            weight(left.row) - weight(right.row) || left.index - right.index).map(({ row }) => row);
    }
    private failClosedAuthoredControls(root: Node): void {
        const demo = root.getChildByPath('GameRule/Room/View/Demo');
        if (!demo) return;
        demo.active = false;
        const roomInfo = demo.getChildByPath('RoomInfo');
        if (!roomInfo) return;
        roomInfo.active = false;
        const visit = (node: Node): void => {
            const button = node.getComponent(Button);
            if (button) button.interactable = false;
            for (const child of node.children) visit(child);
        };
        visit(roomInfo);
    }
    private disableActions(form: LegacyForm): void { form.node.getChildByPath('GameRule/Btn_Create')!.getComponent(Button)!.interactable = false; }
    private release(): void { this.session += 1; this.openingNewRuleEditor = null; this.loading = null; this.mutation = null; this.roomScrollGesture = false; this.suppressMouseUntil = 0; if (this.confirmationCleanup) { this.confirmationCleanup(); this.forms.close('UIMessage'); } this.form = null; this.context = {}; this.rows = []; this.releaseRows(); this.releaseBindings(); }
    private releaseBindings(): void { for (const dispose of this.disposers.splice(0)) dispose(); }
    private releaseRows(): void { for (const dispose of this.rowDisposers.splice(0)) dispose(); }
    private click(node: Node, action: () => void): void { node.on(Button.EventType.CLICK, action); this.disposers.push(() => node.isValid && node.off(Button.EventType.CLICK, action)); }
    private rowClick(node: Node, action: () => void): void { node.on(Button.EventType.CLICK, action); this.rowDisposers.push(() => node.isValid && node.off(Button.EventType.CLICK, action)); }
    private current(form: LegacyForm, session: number): boolean { return this.form === form && this.session === session && form.node.isValid; }
    private require<T>(root: Node, path: string, type: new (...args: never[]) => T): T { const value = root.getChildByPath(path)?.getComponent(type as never); if (!value) throw new Error(`[UnionRoom] 缺少当前必需控件 ${path}`); return value as T; }
    private text(root: Node, path: string, value: string): void { const label = root.getChildByPath(path)?.getComponent(Label); if (label) label.string = value; }
    private async tip(message: string): Promise<void> { await this.forms.show('UIMessage_Drift', null, null, message); }
}
