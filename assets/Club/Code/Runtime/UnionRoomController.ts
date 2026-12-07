import { Button, EventTouch, Label, Layout, Node, ScrollView, Toggle, UITransform, instantiate } from 'cc';
import { ProtocolClient } from '../../../Common/Code/Runtime/network/ProtocolClient';
import { LegacyForm, LegacyFormManager } from '../../../Common/Code/Runtime/ui/LegacyFormManager';
import { CATALOG_GAME_METADATA, getCatalogGameMetadata } from '../../../Games/Common/Code/Catalog/CatalogFamilyBindings';

type Mode = 'club' | 'union';
interface Context { mode?: Mode; roomFeeMode?: Mode; id?: number; clubId?: number; unionId?: number; minister?: number; unionPostType?: number; sourceRoute?: string; cfgData?: unknown; onTemplateSaved?: (value?: unknown) => void | Promise<void> }
interface RoomConfig { id?: number; tagId?: number; configId?: number; gameIndex?: number; gameId?: number; gameType?: string; gameCode?: string; roomName?: string; name?: string; rules?: Record<string, unknown>; bRoomConfigure?: Record<string, unknown>; playingCount?: number; roomCount?: number; status?: number; sort?: number; isSelect?: boolean | number }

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
    private selected: RoomConfig | null = null;
    private category = 0;
    private sortMode: 0 | 1 | 2 | 3 = 1;
    private session = 0;
    private loading: symbol | null = null;
    private mutation: symbol | null = null;
    private selectionMutation: symbol | null = null;
    private confirmation: symbol | null = null;
    private confirmationCleanup: (() => void) | null = null;
    private roomScrollGesture = false;
    private suppressMouseUntil = 0;
    private readonly disposers: Array<() => void> = [];
    private readonly rowDisposers: Array<() => void> = [];
    private readonly collapsedRowHeights = new WeakMap<Node, number>();

    public constructor(private readonly forms: LegacyFormManager, private readonly client: ProtocolClient) {}
    public install(): void { this.forms.register(this.path, { zOrder: 11, lifecycle: {
        onCreate: (form) => this.bind(form), onShow: (form, value) => { this.bind(form); this.show(form, value); },
        onClose: () => this.release(), onDestroy: () => this.release(),
    }}); }
    public dispose(): void { this.release(); }

    private bind(form: LegacyForm): void {
        this.releaseBindings();
        for (const path of ['Popup/Btn_Close', 'GameRule/Btn_Save', 'GameRule/Btn_Create']) this.require(form.node, path, Button);
        for (const path of ['GameRule/TypeSelect/All', 'GameRule/TypeSelect/MaJiang', 'GameRule/TypeSelect/Poker', 'GameRule/TypeSelect/LongCard']) this.require(form.node, path, Toggle);
        this.click(form.node.getChildByPath('Popup/Btn_Close')!, () => this.forms.close(this.path));
        this.click(form.node.getChildByPath('GameRule/Btn_Create')!, () => { void this.openNext(null); });
        this.click(form.node.getChildByPath('GameRule/Btn_Save')!, () => { void this.openNext(this.selected); });
        const categories: Array<[string, number]> = [['All', 0], ['MaJiang', 1], ['Poker', 2], ['LongCard', 3]];
        for (const [name, value] of categories) { const toggle = form.node.getChildByPath(`GameRule/TypeSelect/${name}`)!.getComponent(Toggle)!; const change = (): void => { if (toggle.isChecked) { this.category = value; this.render(); } }; toggle.node.on(Toggle.EventType.TOGGLE, change); this.disposers.push(() => toggle.node.isValid && toggle.node.off(Toggle.EventType.TOGGLE, change)); }
        this.bindSort(form);
        this.bindOutsideCollapse(form);
    }

    private show(form: LegacyForm, value: unknown): void {
        this.session += 1; this.form = form; this.context = value && typeof value === 'object' ? value as Context : {}; this.rows = []; this.selected = null; this.category = 0; this.sortMode = 1; this.loading = null;
        this.failClosedAuthoredControls(form.node);
        this.resetSort(form.node);
        const mode = this.context.mode; const clubId = Number(this.context.clubId ?? this.context.id ?? 0); const unionId = Number(this.context.unionId ?? 0);
        if ((mode !== 'club' && mode !== 'union') || clubId <= 0 || (mode === 'union' && unionId <= 0)) { this.disableActions(form); void this.tip('缺少明确的亲友圈或联盟房间身份'); return; }
        for (const name of ['All', 'MaJiang', 'Poker', 'LongCard']) form.node.getChildByPath(`GameRule/TypeSelect/${name}`)!.getComponent(Toggle)!.setIsCheckedWithoutNotify(name === 'All');
        form.node.getChildByPath('GameRule/Btn_Save')!.getComponent(Button)!.interactable = false;
        form.node.getChildByPath('GameRule/Btn_Create')!.getComponent(Button)!.interactable = true;
        void this.load(form, this.session);
    }

    private async load(form: LegacyForm, session: number): Promise<void> {
        const token = Symbol('union-room-load'); this.loading = token;
        const mode = this.context.mode!; const packet = { clubId: Number(this.context.clubId ?? this.context.id), unionId: Number(this.context.unionId ?? 0) };
        try {
            const result = await this.client.request<RoomConfig[] | { clubCreateGameSets?: RoomConfig[] }>(mode === 'union' ? 'union.CUnionRoomConfigItemList' : 'club.CClubGetCreateGameSet', packet);
            if (!this.current(form, session) || this.loading !== token) return;
            this.rows = Array.isArray(result) ? result : result.clubCreateGameSets ?? [];
            this.render();
        } catch (error) { if (this.current(form, session) && this.loading === token) await this.tip(error instanceof Error ? error.message : '获取房间配置失败'); }
        finally { if (this.loading === token) this.loading = null; }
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
            this.text(node, 'Sort/Num', String(index + 1)); this.text(node, 'Gaming/Num/Label', String(row.playingCount ?? row.roomCount ?? 0));
            this.renderRoomInfo(node, row);
            const selectRow = (): void => { this.selected = row; this.expandRow(content, node); this.updateSelection(); };
            const toggle = node.getChildByPath('SelectRoom')?.getComponent(Toggle);
            if (toggle) {
                toggle.node.active = this.context.mode === 'union';
                toggle.interactable = this.context.mode === 'union' && !this.selectionMutation;
                toggle.setIsCheckedWithoutNotify(this.preferred(row));
                toggle.node.setSiblingIndex(node.children.length - 1);
                const prefer = (): void => { void this.savePreferred(row, toggle); };
                toggle.node.on(Toggle.EventType.TOGGLE, prefer);
                this.rowDisposers.push(() => toggle.node.isValid && toggle.node.off(Toggle.EventType.TOGGLE, prefer));
            }
            const show = node.getChildByPath('Btn_Show'); if (show) this.rowClick(show, () => {
                if (roomInfo?.active) this.collapseRows(); else selectRow();
            });
            const change = node.getChildByPath('RoomInfo/Btn_EditRoom');
            if (change) { change.getComponent(Button)!.interactable = this.canManage(); this.rowClick(change, () => { if (this.canManage()) void this.openNext(row); }); }
            const disable = node.getChildByPath('RoomInfo/Btn_Disable');
            if (disable) { disable.getComponent(Button)!.interactable = this.canManage(); this.rowClick(disable, () => { if (this.canManage()) void this.updateRoom(row, 1); }); }
            const enable = node.getChildByPath('RoomInfo/Btn_Enable');
            if (enable) { enable.getComponent(Button)!.interactable = this.canManage(); this.rowClick(enable, () => { if (this.canManage()) void this.updateRoom(row, 0); }); }
            const remove = node.getChildByPath('RoomInfo/Btn_DelRoom');
            if (remove) { remove.getComponent(Button)!.interactable = this.canManage(); this.rowClick(remove, () => { if (this.canManage()) void this.confirmDelete(row); }); }
            content.addChild(node);
        });
        content.getComponent(Layout)?.updateLayout(); this.updateSelection();
    }

    private renderRoomInfo(node: Node, row: RoomConfig): void {
        const config = row.bRoomConfigure ?? row.rules ?? {};
        const roomName = String(config.roomName ?? config.playingInfo ?? row.roomName ?? row.name ?? row.gameCode ?? row.gameType ?? '');
        const threshold = Number(config.roomSportsThreshold ?? 0);
        const multiple = Number(config.beishu ?? 0);
        const pool = Number(config.prizePool ?? 0);
        const autoDismiss = Number(config.autoDismiss ?? 0);
        const consume = Number(config.roomSportsType ?? 0) === 0
            ? `大赢家消耗${Number(config.roomSportsBigWinnerConsume ?? 0)}`
            : `每人付${Number(config.roomSportsEveryoneConsume ?? 0)}`;
        this.text(node, 'RoomInfo/Cent/Bg/Label', `房间俱乐部积分门槛：${threshold}，俱乐部积分倍数：${multiple}，联盟成本：${pool}，${consume}，俱乐部积分低于${autoDismiss}自动解散`);
        this.text(node, 'RoomInfo/GamePlay/Bg/Label', roomName);
        const disabled = node.getChildByPath('RoomInfo/Btn_Disable'); if (disabled) disabled.active = Number(row.status ?? 0) === 0;
        const enabled = node.getChildByPath('RoomInfo/Btn_Enable'); if (enabled) enabled.active = Number(row.status ?? 0) === 1;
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

    private updateSelection(): void { const form = this.form; if (!form) return; form.node.getChildByPath('GameRule/Btn_Save')!.getComponent(Button)!.interactable = !!this.selected; }
    private canManage(): boolean { return this.context.mode === 'union' ? Number(this.context.unionPostType ?? 0) === 3 : Number(this.context.minister ?? 0) === 2; }
    private roomConfigId(room: RoomConfig): number { return Number(room.id ?? room.gameIndex ?? room.configId ?? room.tagId ?? 0); }
    private preferred(room: RoomConfig): boolean { return room.isSelect === undefined || room.isSelect === true || Number(room.isSelect) === 1; }
    private setPreferenceToggles(interactable: boolean): void {
        const content = this.form?.node.getChildByPath('GameRule/Room/View/Content');
        for (const row of content?.children.filter(child => child.name.startsWith('Room_')) ?? []) {
            const toggle = row.getChildByPath('SelectRoom')?.getComponent(Toggle);
            if (toggle) toggle.interactable = interactable;
        }
    }
    private async savePreferred(room: RoomConfig, toggle: Toggle): Promise<void> {
        const form = this.form; const session = this.session;
        if (!form || this.context.mode !== 'union') { toggle.setIsCheckedWithoutNotify(this.preferred(room)); return; }
        if (this.selectionMutation) { toggle.setIsCheckedWithoutNotify(this.preferred(room)); return; }
        const id = this.roomConfigId(room); const clubId = Number(this.context.clubId ?? this.context.id ?? 0); const unionId = Number(this.context.unionId ?? 0);
        if (id <= 0 || clubId <= 0 || unionId <= 0) { toggle.setIsCheckedWithoutNotify(this.preferred(room)); await this.tip('房间优选身份缺失'); return; }
        const previous = this.preferred(room); room.isSelect = toggle.isChecked;
        const unionGameList = this.rows.filter(item => this.preferred(item)).map(item => this.roomConfigId(item)).filter(value => value > 0);
        const token = Symbol('union-room-preference'); this.selectionMutation = token; this.setPreferenceToggles(false);
        try {
            await this.client.request('union.CUnionRoomCfgSave', { clubId, unionId, unionGameList });
            if (!this.current(form, session) || this.selectionMutation !== token) return;
            await this.load(form, session);
        } catch (error) {
            if (this.current(form, session) && this.selectionMutation === token) {
                room.isSelect = previous; toggle.setIsCheckedWithoutNotify(previous);
                await this.tip(error instanceof Error ? error.message : '保存房间优选失败');
            }
        } finally {
            if (this.selectionMutation === token) { this.selectionMutation = null; if (this.current(form, session)) this.setPreferenceToggles(true); }
        }
    }
    private async updateRoom(room: RoomConfig, status: 0 | 1 | 2): Promise<void> {
        const form = this.form; const configId = this.roomConfigId(room);
        if (!form || !this.canManage() || configId <= 0 || this.mutation) return;
        const token = Symbol('union-room-mutation'); const session = this.session; this.mutation = token;
        const mode = this.context.mode!;
        const packet = mode === 'union'
            ? { clubId: Number(this.context.clubId ?? this.context.id), unionId: Number(this.context.unionId), unionRoomCfgId: configId, status }
            : { clubId: Number(this.context.clubId ?? this.context.id), gameIndex: configId, status };
        try {
            const result = await this.client.request<RoomConfig[] | { clubCreateGameSets?: RoomConfig[] }>(
                mode === 'union' ? 'union.CUnionRoomCfgUpdate' : 'club.CClubCreateGameSetChangge', packet);
            if (!this.current(form, session) || this.mutation !== token) return;
            this.rows = Array.isArray(result) ? result : result.clubCreateGameSets ?? [];
            this.selected = null; this.render();
            await this.context.onTemplateSaved?.(result);
        } catch (error) {
            if (this.current(form, session) && this.mutation === token) await this.tip(error instanceof Error ? error.message : '更新房间配置失败');
        } finally { if (this.mutation === token) this.mutation = null; }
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
        const form = this.form; if (!form) return; const mode = this.context.mode!;
        const cfg = room?.bRoomConfigure ?? room?.rules ?? this.context.cfgData ?? null;
        try { await this.forms.show('UICreateRoom', { gameList: room?.gameCode || room?.gameType ? [room.gameCode ?? room.gameType] : [] }, '', { ...this.context, mode, roomFeeMode: mode, clubId: Number(this.context.clubId ?? this.context.id), unionId: Number(this.context.unionId ?? 0), roomKey: '0', gameIndex: Number(room?.gameIndex ?? room?.configId ?? room?.tagId ?? 0), enableGameType: String(room?.gameCode ?? room?.gameType ?? ''), cfgData: cfg, roomConfig: cfg, templateRoomMode: true }); if (this.form === form) this.forms.close(this.path); }
        catch (error) { if (this.form === form) await this.tip(error instanceof Error ? error.message : '打开创建房间失败'); }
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
    private disableActions(form: LegacyForm): void { for (const path of ['GameRule/Btn_Save', 'GameRule/Btn_Create']) form.node.getChildByPath(path)!.getComponent(Button)!.interactable = false; }
    private release(): void { this.session += 1; this.loading = null; this.mutation = null; this.selectionMutation = null; this.roomScrollGesture = false; this.suppressMouseUntil = 0; if (this.confirmationCleanup) { this.confirmationCleanup(); this.forms.close('UIMessage'); } this.form = null; this.context = {}; this.rows = []; this.selected = null; this.releaseRows(); this.releaseBindings(); }
    private releaseBindings(): void { for (const dispose of this.disposers.splice(0)) dispose(); }
    private releaseRows(): void { for (const dispose of this.rowDisposers.splice(0)) dispose(); }
    private click(node: Node, action: () => void): void { node.on(Button.EventType.CLICK, action); this.disposers.push(() => node.isValid && node.off(Button.EventType.CLICK, action)); }
    private rowClick(node: Node, action: () => void): void { node.on(Button.EventType.CLICK, action); this.rowDisposers.push(() => node.isValid && node.off(Button.EventType.CLICK, action)); }
    private current(form: LegacyForm, session: number): boolean { return this.form === form && this.session === session && form.node.isValid; }
    private require<T>(root: Node, path: string, type: new (...args: never[]) => T): T { const value = root.getChildByPath(path)?.getComponent(type as never); if (!value) throw new Error(`[UnionRoom] 缺少当前必需控件 ${path}`); return value as T; }
    private text(root: Node, path: string, value: string): void { const label = root.getChildByPath(path)?.getComponent(Label); if (label) label.string = value; }
    private async tip(message: string): Promise<void> { await this.forms.show('UIMessage_Drift', null, null, message); }
}
