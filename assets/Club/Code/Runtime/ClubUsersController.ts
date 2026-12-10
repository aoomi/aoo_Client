import { BlockInputEvents, Button, EditBox, Label, Layout, Node, ScrollView, Toggle, UITransform, instantiate } from 'cc';
import { ProtocolClient } from '../../../Common/Code/Runtime/network/ProtocolClient';
import { LegacyForm, LegacyFormManager } from '../../../Common/Code/Runtime/ui/LegacyFormManager';
import { adaptClubMemberLandscape, coverClubViewportOverlay } from './LegacyClubLandscapeAdapter';
import { clubUserDisplayId, setClubDynamicLabel } from './ClubDynamicLabel';
import { UnifiedScroll, UnifiedScrollDirection } from '../../../Common/Code/UI/UnifiedScroll';
import { InfiniteScrollTrigger } from '../../../Common/Code/UI/InfiniteScrollTrigger';
import { RemarkController, applyRemarkChange, remarkUserContext } from '../../../Modules/Profile/Code/RemarkController';

interface MemberContext {
    id?: number; clubId?: number; unionId?: number; minister?: number;
    unionPostType?: number; levelPromotion?: number; unionName?: string; unionSign?: number; skinType?: number;
    captainSubordinates?: CaptainSubordinatesScope;
}
interface CaptainSubordinatesScope { readonly accountId: number; readonly displayId: string; readonly name: string }
interface SubordinateRow { accountId?: number; pid?: number; displayId?: number | string; name?: string }
interface MemberRow {
    status?: number; minister?: number; playerClubCard?: number; clubCent?: number;
    isBanGame?: boolean; isPromotionManage?: boolean;
    shortPlayer?: { pid?: number; displayId?: number | string; name?: string; playerName?: string; remarkName?: string };
    upShortUser?: { pid?: number; displayId?: number | string; name?: string };
}

// Map the legacy controller's contracts to the saved ClubUsers hierarchy.
const MEMBER_NODE_PATHS: Readonly<Record<string, string>> = {
    mark: 'User', 'mark/layout': 'User/View/Content', 'mark/user_demo': 'User/View/Demo',
    'bottom/btn_search': 'Bottom/Btn_Search', 'bottom/SearchBox/EditBox': 'Bottom/SearchBox/EditBox',
    'bottom/OnlineToggle': 'Bottom/OnlineToggle', 'bottom/FuToggle': 'Bottom/FuToggle',
    'bottom/SeeToggle': 'Bottom/SeeToggle', 'bottom/lb_OnlineCount': 'Bottom/OnlineNum',
    'top/ScoreTitle': 'Title/Cent', controlNode: 'OperateNode',
    name: 'UserInfo/Name', id: 'UserInfo/ID', head: 'UserInfo/Head', promoterName: 'BelongInfo/Name',
    promoterId: 'BelongInfo/ID', zhiwu: 'Identity', ClubCent: 'Cent', quanka: 'Cent',
    btn_tichu: 'Btn_KickOut', btn_qxgl: 'Btn_CancelMgr', btn_swgl: 'Btn_SetMgr',
    btn_swssgl: 'Btn_SetUnionMgr', btn_swtgygl: 'Btn_SetPromoterMgr', btn_qxtgygl: 'Btn_CancelPromoterMgr',
    btn_jzyx: 'Btn_BanGame', btn_qxjz: 'Btn_CancelBan', btn_jjdz: 'Btn_Dynamic',
    btn_csxg: 'Btn_ModifyBelong', btn_setClubCent: 'Btn_SetClubCent',
};

export class ClubUsersController {
    private readonly disposers: Array<() => void> = [];
    private readonly rowDisposers: Array<() => void> = [];
    private form: LegacyForm | null = null;
    private context: MemberContext = {};
    private page = 1;
    private loading = false;
    private pendingRefresh = false;
    private reachedEnd = false;
    private subordinateQuery = '';
    private readonly subordinateMask = new WeakMap<Node, BlockInputEvents>();
    private requestGeneration = 0;
    private cancelRoleConfirmation: (() => void) | null = null;
    private roleRemovalPending = false;

    private readonly remark: RemarkController;

    public constructor(
        private readonly forms: LegacyFormManager,
        private readonly client: ProtocolClient,
        private readonly accountId: number,
    ) { this.remark = new RemarkController(forms, client, () => this.clubId()); }

    public install(): void {
        this.forms.register('ui/club/ClubUsers', {
            zOrder: 9,
            lifecycle: {
                onCreate: (form) => this.bind(form),
                onShow: (form, context) => this.show(form, context),
                onClose: (form) => {
                    this.cancelRoleConfirmation?.();
                    this.requestGeneration += 1; this.loading = false; this.form = null; this.pendingRefresh = false;
                    if (this.context.captainSubordinates !== undefined) this.renderSubordinates(form, [], true);
                    this.context = {};
                    this.clearRows();
                },
            },
        });
        this.remark.install();
        for (const event of ['SClub_PlayerNtf', 'OnClubPlayerNtf', 'SUnion_ClubCent']) {
            this.disposers.push(this.client.on(event, () => { if (this.form) void this.load(true); }));
        }
    }

    public dispose(): void {
        this.cancelRoleConfirmation?.();
        this.requestGeneration += 1;
        this.loading = false;
        this.clearRows();
        this.remark.destroy();
        for (const dispose of this.disposers.splice(0)) dispose();
        this.form = null;
    }

    private bind(form: LegacyForm): void {
        adaptClubMemberLandscape(form.node);
        coverClubViewportOverlay(form.node, 'Mask');
        this.click(form.find('Pop/Btn_Close'), () => this.forms.close(form.path));
        this.click(this.find(form.node, 'bottom/btn_search'), () => { this.requestGeneration += 1; this.loading = false; this.page = 0; this.reachedEnd = false; void this.load(true); });
        this.active(form.node, 'bottom/btn_next', false);
        this.active(form.node, 'bottom/btn_last', false);
        this.active(form.node, 'bottom/page', false);
        const view = UnifiedScroll.ensure(this.find(form.node, 'mark') ?? form.node, UnifiedScrollDirection.Vertical);
        this.disposers.push(InfiniteScrollTrigger.bind(view, () => {
            if (this.loading || this.reachedEnd) return;
            void this.load(false);
        }));
        for (const path of ['bottom/OnlineToggle', 'bottom/FuToggle']) {
            const toggle = this.find(form.node, path)?.getComponent(Toggle);
            if (!toggle) continue;
            const change = (): void => {
                this.requestGeneration += 1;
                this.loading = false;
                this.page = 0;
                this.reachedEnd = false;
                console.info('[ClubUsers] filter:change', {
                    clubId: this.clubId(), filter: path,
                    checked: toggle.isChecked,
                });
                void this.load(true);
            };
            toggle.node.on(Toggle.EventType.TOGGLE, change);
            this.disposers.push(() => toggle.node.off(Toggle.EventType.TOGGLE, change));
        }
        this.click(this.find(form.node, 'bottom/SeeToggle'), () => {
            if (this.context.captainSubordinates === undefined) void this.saveOnlineCountVisibility();
        });
    }

    private show(form: LegacyForm, context: unknown): void {
        this.cancelRoleConfirmation?.();
        adaptClubMemberLandscape(form.node);
        this.form = form;
        this.requestGeneration += 1;
        this.loading = false;
        this.context = context && typeof context === 'object' ? context as MemberContext : {};
        this.page = 0;
        this.pendingRefresh = false;
        this.reachedEnd = false;
        this.subordinateQuery = '';
        const input = this.find(form.node, 'bottom/SearchBox/EditBox')?.getComponent(EditBox);
        if (input) input.string = '';
        const scoped = this.context.captainSubordinates !== undefined;
        const mask = form.find('Mask');
        if (mask) {
            let ownBlocker = this.subordinateMask.get(mask);
            if (scoped && !mask.getComponent(BlockInputEvents)) {
                ownBlocker = mask.addComponent(BlockInputEvents);
                this.subordinateMask.set(mask, ownBlocker);
            }
            if (ownBlocker) ownBlocker.enabled = scoped;
        }
        this.label(form.node, 'Title/User', scoped ? '下级玩家' : '玩家信息');
        this.label(form.node, 'Title/Belong', scoped ? '所属队长' : '归属');
        for (const path of ['bottom/OnlineToggle', 'bottom/FuToggle', 'Title/Identity', 'Title/Operate']) {
            this.active(form.node, path, !scoped);
        }
        if (scoped) {
            this.active(form.node, 'bottom/SeeToggle', false);
            this.active(form.node, 'top/tip_pl', false);
            this.active(form.node, 'top/ScoreTitle', false);
            this.renderSubordinates(form, [], true);
            this.label(form.node, 'bottom/lb_OnlineCount', '正在加载直属下级…');
            void this.load(true);
            return;
        }
        this.label(form.node, 'bottom/lb_OnlineCount', '在线人数：');
        const canManage = Number(this.context.minister ?? 0) > 0;
        this.active(form.node, 'bottom/SeeToggle', canManage);
        this.active(form.node, 'top/tip_pl', Number(this.context.unionId ?? 0) > 0);
        this.active(form.node, 'top/ScoreTitle', Number(this.context.unionId ?? 0) > 0);
        if (canManage) void this.loadOnlineCountVisibility();
        void this.load(true);
        void this.loadOnlineCount();
    }

    private async load(refresh: boolean): Promise<void> {
        const form = this.form; if (!form) return;
        // A filter can change while the previous page is still in flight. Never
        // discard that intent; execute one fresh first-page request afterwards.
        if (this.loading) { this.pendingRefresh ||= refresh; return; }
        if (this.context.captainSubordinates !== undefined) {
            await this.loadSubordinates(form, this.context.captainSubordinates, refresh);
            return;
        }
        const query = this.find(form.node, 'bottom/SearchBox/EditBox')?.getComponent(EditBox)?.string.trim() ?? '';
        const online = Boolean(this.find(form.node, 'bottom/OnlineToggle')?.getComponent(Toggle)?.isChecked);
        const losePoint = Boolean(this.find(form.node, 'bottom/FuToggle')?.getComponent(Toggle)?.isChecked);
        const requestedPage = refresh ? 1 : this.page + 1;
        const generation = ++this.requestGeneration;
        this.loading = true;
        console.info('[ClubUsers] load:start', {
            clubId: this.clubId(), unionId: Number(this.context.unionId ?? 0),
            pageNum: requestedPage, onlineOnly: online, losePoint, queryPresent: query.length > 0,
        });
        try {
            const rows = await this.client.request<MemberRow[]>('club.CClubGetMemberManage', {
                clubId: this.clubId(), pageNum: requestedPage, query,
                // Both names are sent during the legacy protocol transition:
                // current dispatch reads `type`, inherited handlers expose `getType()`.
                type: online ? 1 : 0, getType: online ? 1 : 0,
                pageType: 0, losePoint: losePoint ? 1 : 0,
            });
            console.info('[ClubUsers] load:success', {
                clubId: this.clubId(), pageNum: requestedPage, onlineOnly: online, rowCount: rows.length,
            });
            if (generation !== this.requestGeneration || this.form !== form) return;
            if (!rows.length && requestedPage > 1) {
                this.reachedEnd = true;
                return;
            }
            if (query && rows.length === 0) {
                await this.forms.show('UIMessage_Drift', null, null, '此玩家不存在');
                return;
            }
            this.page = requestedPage;
            this.reachedEnd = rows.length < 20;
            this.render(rows, refresh);
        } catch (error: unknown) {
            console.error('[ClubUsers] load:failed', {
                clubId: this.clubId(), pageNum: requestedPage, onlineOnly: online,
                message: error instanceof Error ? error.message : String(error),
            });
            if (generation !== this.requestGeneration || this.form !== form) return;
            await this.forms.show('UIMessage_Drift', null, null,
                error instanceof Error ? error.message : '获取俱乐部成员列表失败');
        } finally {
            if (generation === this.requestGeneration) this.loading = false;
            if (this.pendingRefresh && this.form === form) {
                this.pendingRefresh = false;
                this.page = 0;
                this.reachedEnd = false;
                void this.load(true);
            }
        }
    }

    private async loadSubordinates(form: LegacyForm, scope: CaptainSubordinatesScope, refresh: boolean): Promise<void> {
        const clubId = this.clubId();
        const pid = Number(scope?.accountId ?? 0);
        if (!Number.isSafeInteger(clubId) || clubId <= 0 || !Number.isSafeInteger(pid) || pid <= 0) {
            this.label(form.node, 'bottom/lb_OnlineCount', '缺少原亲友圈或队长信息');
            return; // Never fall back to the ordinary membership request.
        }
        if (refresh) this.subordinateQuery = this.find(form.node, 'bottom/SearchBox/EditBox')?.getComponent(EditBox)?.string.trim() ?? '';
        const query = this.subordinateQuery;
        const requestedPage = refresh ? 1 : this.page + 1;
        const generation = ++this.requestGeneration;
        this.loading = true;
        const current = (): boolean => this.form === form && form.node.isValid
            && this.context.captainSubordinates === scope && generation === this.requestGeneration;
        try {
            const result = await this.client.request<SubordinateRow[]>('club.CClubSubordinateList', {
                clubId, pid, pageNum: requestedPage, query,
            });
            if (!current()) return;
            if (!Array.isArray(result)) throw new Error('下级玩家列表格式不正确');
            // Authority includes the team's parent in the response. The player
            // list shows only direct children; its pagination uses the raw page.
            const rows = result.filter(row => Number.isSafeInteger(row.accountId)
                && Number(row.accountId) > 0 && Number(row.accountId) !== pid);
            this.page = requestedPage;
            this.reachedEnd = result.length < 20;
            const count = this.renderSubordinates(form, rows, refresh);
            const title = `队长：${scope.name || scope.displayId || '所选队长'}`;
            this.label(form.node, 'bottom/lb_OnlineCount', count > 0 || !this.reachedEnd ? title
                : `${title} · ${query ? '未找到符合条件的下级' : '暂无直属下级'}`);
        } catch (error: unknown) {
            if (!current()) return;
            if (refresh) this.renderSubordinates(form, [], true);
            this.label(form.node, 'bottom/lb_OnlineCount', '未能加载下级玩家');
            await this.forms.show('UIMessage_Drift', null, null,
                error instanceof Error ? error.message : '未能加载下级玩家');
        } finally {
            if (current()) {
                this.loading = false;
                if (this.pendingRefresh) {
                    this.pendingRefresh = false;
                    void this.load(true);
                }
            }
        }
    }

    private renderSubordinates(form: LegacyForm, rows: readonly SubordinateRow[], refresh: boolean): number {
        const layout = this.find(form.node, 'mark/layout');
        const demo = this.find(form.node, 'mark/user_demo');
        if (!layout || !demo) return 0;
        if (refresh) {
            this.clearRows();
            for (const child of [...layout.children]) {
                child.removeFromParent();
                child.destroy();
            }
        }
        demo.active = false;
        const scope = this.context.captainSubordinates;
        if (!scope) return 0;
        const disableButtons = (node: Node): void => {
            const button = node.getComponent(Button);
            if (button) button.enabled = false;
            for (const child of node.children) disableButtons(child);
        };
        for (const row of rows) {
            const key = String(row.accountId);
            if (layout.getChildByName(key)) continue;
            const node = instantiate(demo);
            node.name = key;
            node.active = true;
            this.label(node, 'name', String(row.name ?? ''));
            this.label(node, 'id', `ID:${clubUserDisplayId(row, row.accountId)}`);
            this.label(node, 'promoterName', scope.name);
            this.label(node, 'promoterId', scope.displayId ? `ID:${scope.displayId}` : '');
            this.setMemberRowExpanded(node, false);
            for (const key of ['Btn_Operate', 'Btn_ShowBtn', 'controlNode', 'zhiwu', 'ClubCent']) this.active(node, key, false);
            disableButtons(node);
            layout.addChild(node);
        }
        layout.getComponent(Layout)?.updateLayout();
        return layout.children.length;
    }

    private async loadOnlineCount(): Promise<void> {
        const form = this.form;
        const context = this.context;
        if (!form || context.captainSubordinates !== undefined) return;
        const current = (): boolean => this.form === form && this.context === context && form.node.isValid;
        try {
            const count = await this.client.request<number>('club.CClubOnlinePlayerCount', { clubId: this.clubId() });
            if (current()) this.label(form.node, 'bottom/lb_OnlineCount', `在线人数：${count >= 0 ? count : '**'}人`);
        } catch { if (current()) this.label(form.node, 'bottom/lb_OnlineCount', '在线人数：**人'); }
    }

    private async loadOnlineCountVisibility(): Promise<void> {
        const toggle = this.form && this.find(this.form.node, 'bottom/SeeToggle')?.getComponent(Toggle);
        if (!toggle) return;
        try {
            const result = await this.client.request<{ showOnlineUserNum?: number }>(
                'club.CClubGetShowOnlineUserNum', { clubId: this.clubId() });
            toggle.isChecked = Number(result.showOnlineUserNum ?? 1) === 0;
        } catch {
            toggle.isChecked = false;
        }
    }

    private async saveOnlineCountVisibility(): Promise<void> {
        const toggle = this.form && this.find(this.form.node, 'bottom/SeeToggle')?.getComponent(Toggle);
        if (!toggle) return;
        try {
            await this.client.request('club.CClubChangeShowOnlineUserNum', {
                clubId: this.clubId(), showOnlineUserNum: toggle.isChecked ? 0 : 1,
            });
        } catch (error: unknown) {
            await this.forms.show('UIMessage_Drift', null, null,
                error instanceof Error ? error.message : '设置在线人数显示失败');
        }
    }

    private render(rows: MemberRow[], refresh: boolean): void {
        const form = this.form; if (!form) return;
        const mark = this.find(form.node, 'mark');
        const layout = this.find(form.node, 'mark/layout'); const template = this.find(form.node, 'mark/user_demo');
        if (!layout || !template) return;
        const scroll = mark?.getComponent(ScrollView);
        if (scroll) { scroll.vertical = true; scroll.horizontal = false; }
        if (refresh) {
            this.clearRows();
            // destroy() is deferred until the end of the frame. Detach first so the
            // ID de-duplication below cannot mistake stale rows for refreshed rows.
            for (const child of [...layout.children]) {
                child.removeFromParent();
                child.destroy();
            }
        }
        template.active = false;
        // Never trust transport/invalidation order for identity-sensitive lists.
        // Keep the authenticated account first while preserving every other row's
        // server order, including after search and realtime refreshes.
        const roleRank = (row: MemberRow): number => Number(row.minister ?? 0) === 2 ? 0
            : Number(row.minister ?? 0) > 0 ? 1 : Boolean(row.isPromotionManage) ? 2 : 3;
        const orderedRows = [...rows].sort((left, right) => roleRank(left) - roleRank(right));
        for (const row of orderedRows) {
            const pid = Number(row.shortPlayer?.pid ?? 0); if (layout.getChildByName(String(pid))) continue;
            const node = instantiate(template); node.name = String(pid); node.active = true;
            this.label(node, 'name', String(row.shortPlayer?.name ?? ''));
            this.label(node, 'id', `ID:${clubUserDisplayId(row.shortPlayer, pid)}`);
            this.label(node, 'promoterName', String(row.upShortUser?.name ?? ''));
            this.label(node, 'promoterId', `ID:${clubUserDisplayId(row.upShortUser)}`);
            const ownerTitle = Number(this.context.unionId ?? 0) > 0 ? '盟主' : '圈主';
            this.label(node, 'zhiwu', Boolean(row.isPromotionManage) && Number(row.minister ?? 0) > 0 ? '管理/队长'
                : Boolean(row.isPromotionManage) ? '队长'
                : Number(row.minister ?? 0) === 2 ? ownerTitle
                    : Number(row.minister ?? 0) > 0 ? '管理' : '成员');
            const isUnion = Number(this.context.unionId ?? 0) > 0;
            const activeCent = this.find(node, 'ClubCent');
            const roomCards = this.find(node, 'quanka');
            // The saved member row uses one shared Cent cell.
            if (activeCent && activeCent === roomCards) this.label(node, 'ClubCent', String(isUnion ? row.clubCent ?? 0 : row.playerClubCard ?? 0));
            else {
                this.label(node, 'quanka', isUnion ? '' : String(row.playerClubCard ?? 0));
                this.active(node, 'ClubCent', isUnion);
                if (isUnion) this.label(node, 'ClubCent', String(row.clubCent ?? 0));
            }
            this.setMemberRowExpanded(node, false);
            this.bindMemberActions(node, row);
            layout.addChild(node);
        }
        layout.getComponent(Layout)?.updateLayout();
        const empty = form?.find('nullNode'); if (empty) empty.active = layout.children.length === 0;
    }

    private bindMemberActions(node: Node, row: MemberRow): void {
        const control = this.find(node, 'controlNode'); if (!control) return;
        const owner = this.form;
        const context = this.context;
        const pid = Number(row.shortPlayer?.pid ?? 0);
        const selfMinister = Number(context.minister ?? 0);
        const targetMinister = Number(row.minister ?? -1);
        const canSelect = Number.isSafeInteger(this.accountId) && this.accountId > 0
            && Number.isSafeInteger(pid) && pid > 0 && pid !== this.accountId
            && (targetMinister === 0 || targetMinister === 1 || targetMinister === 3);
        const canManage = canSelect && selfMinister > 0;
        let permittedActions = 0;
        const set = (name: string, permitted: boolean, action: () => void): void => {
            const button = this.find(control, name);
            if (!button) return;
            button.active = canSelect && permitted && Boolean(button.getComponent(Button));
            if (button.active) {
                permittedActions += 1;
                this.bindRowClick(button, action);
            }
        };
        const openRemark = (): void => {
            const player = row.shortPlayer ?? {};
            void this.forms.show('UILobbyRemark', {
                ...remarkUserContext(player),
                onChanged: (remarkName: string) => {
                    this.label(node, 'name', applyRemarkChange(player, remarkName));
                },
            });
        };
        this.bindRowClick(this.find(node, 'name'), openRemark);
        this.bindRowClick(this.find(node, 'head'), openRemark);
        set('btn_tichu', canManage && targetMinister === 0, () => { void this.confirmKick(pid, String(row.shortPlayer?.name ?? '')); });
        set('btn_qxgl', canSelect && selfMinister === 2 && (targetMinister === 1 || targetMinister === 3),
            () => { void this.confirmRoleRemoval(node, row, 'club.CClubSetMinister', '管理员'); });
        set('btn_swgl', canSelect && selfMinister === 2 && targetMinister !== 1, () => { void this.setMinister(pid, 1); });
        // The standalone tournament-manager member role was removed. Club
        // administrators now share the union-management permissions.
        const tournamentManager = this.find(control, 'btn_swssgl');
        if (tournamentManager) tournamentManager.active = false;
        set('btn_swtgygl', Number(this.context.levelPromotion ?? 0) > 0 && !row.isPromotionManage && pid !== this.accountId, () => { void this.setPromotionMinister(pid, 1); });
        set('btn_qxtgygl', canSelect && Number(this.context.levelPromotion ?? 0) > 0 && Boolean(row.isPromotionManage),
            () => { void this.confirmRoleRemoval(node, row, 'club.CClubSetPromotionMinister', '圈管理'); });
        set('btn_jzyx', canManage && !row.isBanGame, () => { void this.forms.show('ui/club/UIForbidRoomCfg', { ...this.context, pid }); });
        set('btn_qxjz', canManage && Boolean(row.isBanGame), () => { void this.forms.show('ui/club/UIForbidRoomCfg', { ...this.context, pid }); });
        set('btn_jjdz', Number(this.context.unionId ?? 0) > 0, () => { void this.forms.show('ui/club/ClubScoreRecord', { ...this.context, pid }); });
        set('btn_csxg', selfMinister === 2 && targetMinister !== 2, () => { void this.openPromotionParent(pid); });
        set('btn_setClubCent', Number(this.context.unionId ?? 0) > 0, () => { void this.openClubCent(row); });
        this.bindMemberOperationButton(node, permittedActions > 0, () => {
            if (this.form !== owner || this.context !== context || !owner?.isShown()
                || !node.isValid || !node.activeInHierarchy || !node.parent) return;
            this.toggleMemberRow(node);
        });
    }

    private bindMemberOperationButton(row: Node, enabled: boolean, toggle: () => void): void {
        const visual = row.getChildByName('Btn_Operate');
        const proxy = row.getChildByName('Btn_ShowBtn');
        if (visual) visual.active = enabled;
        if (proxy) {
            const caption = visual?.getChildByName('Label') ?? null;
            const captionArea = caption?.getComponent(UITransform);
            const visualArea = visual?.getComponent(UITransform);
            const proxyArea = proxy.getComponent(UITransform);
            // The native transparent Button was the entire row and covered the
            // visual Button. Limit it to the larger, visible caption hit area.
            proxy.active = false;
            if (enabled && visual && caption && captionArea && visualArea && proxyArea && proxy.getComponent(Button)) {
                proxy.setPosition(visual.position.x + caption.position.x, visual.position.y + caption.position.y,
                    visual.position.z + caption.position.z);
                proxyArea.setAnchorPoint(captionArea.anchorPoint);
                proxyArea.setContentSize(Math.max(captionArea.width, visualArea.width),
                    Math.max(captionArea.height, visualArea.height));
                proxy.active = true;
                this.bindRowClick(proxy, toggle);
                return;
            }
        }
        if (enabled && visual?.getComponent(Button)) {
            this.bindRowClick(visual, toggle);
            return;
        }
        const legacyToggle = row.getChildByName('btn_ShowBtn') ?? row.getChildByName('btn_control');
        if (legacyToggle) {
            legacyToggle.active = enabled;
            if (enabled) this.bindRowClick(legacyToggle, toggle);
        }
    }

    /** 2.2.2 member rows use the same accordion behavior as captain rows. */
    private toggleMemberRow(row: Node): void {
        const expand = !this.find(row, 'controlNode')?.active;
        for (const sibling of row.parent?.children ?? []) this.setMemberRowExpanded(sibling, sibling === row && expand);
        row.parent?.getComponent(Layout)?.updateLayout();
    }

    private setMemberRowExpanded(row: Node, expanded: boolean): void {
        const control = this.find(row, 'controlNode');
        if (control) control.active = expanded;
        const transform = row.getComponent(UITransform);
        if (transform) transform.setContentSize(transform.contentSize.width, expanded ? 330 : 100);
    }

    private bindRowClick(node: Node | null, action: () => void): void {
        if (!node) return; node.on(Button.EventType.CLICK, action); this.rowDisposers.push(() => node.off(Button.EventType.CLICK, action));
    }

    private async confirmKick(pid: number, name: string): Promise<void> {
        const confirm = await this.forms.show('UIMessage', null, null, `确定将“${name}”移出俱乐部吗？`); if (!confirm) return;
        const sure = this.find(confirm.node, 'image01/btnSure'); const cancel = this.find(confirm.node, 'image01/btnCancel');
        if (cancel) { cancel.active = true; cancel.once(Button.EventType.CLICK, () => this.forms.close('UIMessage')); }
        sure?.once(Button.EventType.CLICK, () => { this.forms.close('UIMessage'); void this.kickMember(pid, this.findRow(pid)); });
    }

    private findRow(pid: number): Node {
        return this.form ? this.find(this.form.node, 'mark/layout')?.getChildByName(String(pid)) ?? this.form.node : new Node();
    }

    private async confirmRoleRemoval(rowNode: Node, row: MemberRow,
        command: 'club.CClubSetMinister' | 'club.CClubSetPromotionMinister', role: string): Promise<void> {
        const owner = this.form; const context = this.context; const clubId = this.clubId();
        const pid = Number(row.shortPlayer?.pid ?? 0);
        if (!owner?.isShown() || this.roleRemovalPending || this.forms.isShown('UIMessage')
            || !Number.isSafeInteger(clubId) || clubId <= 0 || !Number.isSafeInteger(pid) || pid <= 0 || pid === this.accountId) return;
        const packet = Object.freeze({ clubId, pid, minister: 0 });
        const name = String(row.shortPlayer?.name ?? '').replace(/[<>&\r\n]/g, '').trim();
        const displayId = clubUserDisplayId(row.shortPlayer, pid);
        const isCurrent = (): boolean => this.form === owner && this.context === context && this.clubId() === clubId
            && owner.isShown() && rowNode.isValid && Boolean(rowNode.parent);
        this.roleRemovalPending = true;
        let confirm: LegacyForm | null = null;
        let settled = false;
        let detachListeners = (): void => undefined;
        const cleanup = (): void => {
            if (settled) return;
            settled = true;
            detachListeners();
            if (this.cancelRoleConfirmation === dismiss) this.cancelRoleConfirmation = null;
            this.roleRemovalPending = false;
        };
        const dismiss = (): void => {
            cleanup();
            if (confirm?.isShown()) this.forms.close('UIMessage');
        };
        this.cancelRoleConfirmation = dismiss;
        try {
            confirm = await this.forms.show('UIMessage', null, null,
                `确定取消${name ? `「${name}」` : '该成员'}（ID：${displayId}）的${role}权限吗？成员不会被移出亲友圈。`);
            if (settled || !isCurrent()) { if (confirm?.isShown()) this.forms.close('UIMessage'); cleanup(); return; }
            const sure = confirm?.find('Btn_Sure'); const cancel = confirm?.find('Btn_Cancel'); const close = confirm?.find('Btn_Close');
            if (!confirm || !sure?.getComponent(Button) || !cancel?.getComponent(Button) || !close?.getComponent(Button)) {
                dismiss();
                await this.forms.show('UIMessage_Drift', null, null, '撤权确认窗口未就绪，未执行操作');
                return;
            }
            const confirmationRoot = confirm.node;
            const detached = (): void => {
                // The shared dialog may close during the same click dispatch.
                void Promise.resolve().then(() => { if (!confirmationRoot.isValid || !confirmationRoot.parent) cleanup(); });
            };
            const accept = (): void => {
                if (settled) return;
                if (!isCurrent()) { dismiss(); return; }
                cleanup();
                this.roleRemovalPending = true;
                this.forms.close('UIMessage');
                void this.client.request(command, packet).then(() => {
                    if (this.form === owner && this.context === context && owner.isShown()) return this.load(true);
                }).catch(async (error: unknown) => {
                    if (this.form === owner && this.context === context && owner.isShown()) {
                        await this.forms.show('UIMessage_Drift', null, null, error instanceof Error ? error.message : '取消管理权限失败');
                    }
                }).finally(() => { this.roleRemovalPending = false; });
            };
            cancel.active = true; close.active = true;
            sure.on(Button.EventType.CLICK, accept); cancel.on(Button.EventType.CLICK, dismiss); close.on(Button.EventType.CLICK, dismiss);
            confirmationRoot.on(Node.EventType.PARENT_CHANGED, detached);
            detachListeners = () => {
                sure.off(Button.EventType.CLICK, accept); cancel.off(Button.EventType.CLICK, dismiss); close.off(Button.EventType.CLICK, dismiss);
                confirmationRoot.off(Node.EventType.PARENT_CHANGED, detached);
            };
        } catch (error: unknown) {
            dismiss();
            if (isCurrent()) await this.forms.show('UIMessage_Drift', null, null,
                error instanceof Error ? error.message : '无法打开撤权确认窗口');
        }
    }

    private async setMinister(pid: number, minister: number): Promise<void> {
        try { await this.client.request('club.CClubSetMinister', { clubId: this.clubId(), pid, minister }); await this.load(true); }
        catch (error: unknown) { await this.forms.show('UIMessage_Drift', null, null, error instanceof Error ? error.message : '设置管理员失败'); }
    }

    private async setPromotionMinister(pid: number, minister: number): Promise<void> {
        try { await this.client.request('club.CClubSetPromotionMinister', { clubId: this.clubId(), pid, minister }); await this.load(true); }
        catch (error: unknown) { await this.forms.show('UIMessage_Drift', null, null, error instanceof Error ? error.message : '设置圈管理失败'); }
    }

    private async openPromotionParent(pid: number): Promise<void> {
        try { const result = await this.client.request<{ player?: unknown }>('club.CClubGetUplevelPromotion', { clubId: this.clubId(), pid }); await this.forms.show('ui/club/ClubBelong', { ...this.context, pid, player: result.player }); }
        catch (error: unknown) { await this.forms.show('UIMessage_Drift', null, null, error instanceof Error ? error.message : '获取上级队长失败'); }
    }

    private async openClubCent(row: MemberRow): Promise<void> {
        const pid = Number(row.shortPlayer?.pid ?? 0);
        try {
            const info = await this.client.request<{ clubCent?: number; allowClubCent?: number }>('club.CClubMemberClubCentInfo', { clubId: this.clubId(), opPid: pid });
            const path = Number(this.context.skinType ?? 0) === 2 ? 'ui/club_2/UIUserSetPL_2' : 'ui/club/UIUserSetPL';
            await this.forms.show(path, { ...this.context, clubId: this.clubId(), opClubId: this.clubId(), pid,
                name: row.shortPlayer?.name ?? '', targetPL: Number(info.clubCent ?? 0), owerPL: Number(info.allowClubCent ?? 0),
                myisminister: Number(row.minister ?? 0), isUnion: Number(this.context.unionId ?? 0) > 0, isPromoter: false,
                onChanged: (changedValue: number) => this.label(this.findRow(pid), 'ClubCent', String(changedValue)) });
        } catch (error: unknown) { await this.forms.show('UIMessage_Drift', null, null, error instanceof Error ? error.message : '获取成员俱乐部积分失败'); }
    }

    private async kickMember(pid: number, row: Node): Promise<void> {
        try {
            const gate = await this.client.request<{ type?: number }>('club.CClubKickOutNeedConfirm', { clubId: this.clubId(), pid });
            if (Number(gate?.type ?? 0) === 1) {
                await this.forms.show('UIMessage_Drift', null, null, '该成员身上或保险箱有竞技点，无法操作'); return;
            }
            await this.client.request('club.CClubChangePlayerStatus', { clubId: this.clubId(), pid, status: 8 });
            row.destroy();
        } catch (error: unknown) {
            await this.forms.show('UIMessage_Drift', null, null,
                error instanceof Error ? error.message : '成员状态修改失败');
        }
    }

    private clubId(): number { return Number(this.context.id ?? this.context.clubId ?? 0); }
    private click(node: Node | null, listener: () => void): void {
        if (!node) return; node.on(Button.EventType.CLICK, listener);
        this.disposers.push(() => node.off(Button.EventType.CLICK, listener));
    }
    private clearRows(): void { for (const dispose of this.rowDisposers.splice(0)) dispose(); }
    private active(root: Node, path: string, value: boolean): void { const node = this.find(root, path); if (node) node.active = value; }
    private label(root: Node, path: string, value: string): void {
        setClubDynamicLabel(this.find(root, path)?.getComponent(Label) ?? null, path, value);
    }
    private find(root: Node, path: string): Node | null {
        return root.getChildByPath(path) ?? (MEMBER_NODE_PATHS[path] ? root.getChildByPath(MEMBER_NODE_PATHS[path]) : null);
    }
}
