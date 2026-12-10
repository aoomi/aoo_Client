import { Button, EditBox, Label, Layout, Node, RichText, ScrollView, Toggle, instantiate } from 'cc';
import { ProtocolClient } from '../../../Common/Code/Runtime/network/ProtocolClient';
import { populateAuthoritativeGameNames } from '../../../Games/Common/Code/Catalog/CatalogFamilyBindings';
import { LegacyForm, LegacyFormManager } from '../../../Common/Code/Runtime/ui/LegacyFormManager';
import { UnionMemberListController } from './UnionMemberListController';
import { LegacyUnionZhongzhiRankController } from './LegacyUnionZhongzhiRankController';
import { LegacyUnionZhongzhiManagerController } from './LegacyUnionZhongzhiManagerController';
import { LegacyUnionInviteController } from './LegacyUnionInviteController';
import { setClubDynamicLabel } from './ClubDynamicLabel';
import { LegacyUnionInfoPopupController } from './LegacyUnionInfoPopupController';
import { LegacyJoinUnionController } from './LegacyJoinUnionController';
import { LegacyUnionCreateController } from './LegacyUnionCreateController';
import { UnionRoomFeeController } from './UnionRoomFeeController';
import { InfiniteScrollTrigger } from '../../../Common/Code/UI/InfiniteScrollTrigger';
import { UNION_TOTAL_SCORE_ERROR, parseUnionTotalScore } from './UnionTotalScore';
import { coverClubViewportOverlay } from './LegacyClubLandscapeAdapter';

interface UnionContext { id?: number; clubId?: number; unionId?: number; unionName?: string; unionPostType?: number; minister?: number; unionSign?: number; skinType?: number; defaultPage?: string; onTemplateSaved?: (room?: unknown) => void | Promise<void>; onDissolved?: () => void | Promise<void> }
interface UnionMember { clubId?: number; clubSign?: number; clubName?: string; createId?: number; createName?: string; unionPostType?: number; clubCent?: number; alivePoint?: number; sumClubCent?: number; zhongZhiTotalPoint?: number; zhongZhiEliminatePointSum?: number; shareType?: number; shareValue?: number; shareFixedValue?: number; scorePoint?: number; number?: number }
interface UnionBanUser { pid?: number; name?: string; headImageUrl?: string; iconUrl?: string }
interface UnionGroupUser { pid?: number; name?: string; iconUrl?: string }
interface UnionGroup { groupingId?: number; groupingSize?: number; playerList?: UnionGroupUser[] }
interface UnionExamine { type?: number; clubId?: number; clubName?: string; clubSign?: number; createId?: number; createName?: string; number?: number; clubCent?: number }
interface UnionConfig { name?: string; join?: number; quit?: number; joinClubSameUnion?: number; tableNum?: number; state?: number; unionTotalScore?: number | string; matchRate?: number; outSports?: number | string; prizeType?: number; ranking?: number | string; value?: number | string; unionDiamondsAttentionMinister?: number | string; unionDiamondsAttentionAll?: number | string }
interface ClubDynamicRow { execType?: number; execTime?: number | string; clubName?: string; clubSign?: number; name?: string; pid?: number; execName?: string; execPid?: number; value?: number | string; curValue?: number | string; preValue?: number | string; msg?: string }
interface UnionRoomCfg { id?: number; roomName?: string; gameId?: number; playingCount?: number; isSelect?: boolean; status?: number; bRoomConfigure?: Record<string, unknown> }
interface UnionManagementRow { tagId?: number | string; roomName?: string; dataJsonCfg?: string; gameId?: number; setCount?: number; roomSize?: number; consumeValue?: number; prizePool?: number }
interface UnionManagementCount { setCount?: number; roomSize?: number; consumeValue?: number; prizePool?: number; clubCentIncome?: number; xiPaiIncome?: number; unionAllMemberPointTotal?: number; finalAllMemberPointTotal?: number }
const ACTIVE_UNION_DISSOLVES = new Map<string, symbol>();
const CURRENT_UNION_PAGES = Object.freeze({
    Setting: { toggle: 'Btn_Set', panel: 'UnionSet' },
    Data: { toggle: 'Btn_Data', panel: 'Data' },
    Member: { toggle: 'Btn_Member', panel: 'UnionUser' },
    Message: { toggle: 'Btn_Message', panel: 'Message' },
    MemberCheck: { toggle: 'Btn_MemberCheck', panel: 'UnionAudit' },
    ForbidTable: { toggle: 'Btn_ForbidTable', panel: 'LimitGroup' },
    Management: { toggle: 'Btn_Management', panel: 'OperateData' },
    ForbidGame: { toggle: 'Btn_ForbidGame', panel: 'ForbidGame' },
} as const);
type CurrentUnionPage = keyof typeof CURRENT_UNION_PAGES;

interface UnionSportsInfo { clubCent?: number; allowClubCent?: number; alivePoint?: number; clubCentWarning?: number; alivePointWarning?: number; eliminatePoint?: number }

const DEFAULT_UNION_DIAMOND_REMINDERS = Object.freeze({ minister: 500, all: 200 });

export class UnionMgrController {
    private readonly memberDetails: UnionMemberListController;
    private readonly zhongzhiRank: LegacyUnionZhongzhiRankController;
    private readonly zhongzhiManager: LegacyUnionZhongzhiManagerController;
    private readonly unionInvite: LegacyUnionInviteController;
    private readonly infoPopups: LegacyUnionInfoPopupController;
    private readonly joinUnion: LegacyJoinUnionController;
    private readonly createUnion: LegacyUnionCreateController;
    private readonly roomFee: UnionRoomFeeController;
    private readonly pages = Object.keys(CURRENT_UNION_PAGES) as CurrentUnionPage[];
    private form: LegacyForm | null = null; private path = ''; private context: UnionContext = {}; private page = 1; private checkType = 0; private messageDateType = 0; private messageLoading = false; private managementType = 0;
    private readonly disposers: Array<() => void> = []; private readonly rowDisposers: Array<() => void> = []; private readonly gameNames = new Map<number, string>(); private readonly boundSettingToggles = new WeakSet<Node>();
    public constructor(private readonly forms: LegacyFormManager, private readonly client: ProtocolClient) { this.memberDetails = new UnionMemberListController(forms, client); this.zhongzhiRank = new LegacyUnionZhongzhiRankController(forms, client); this.zhongzhiManager = new LegacyUnionZhongzhiManagerController(forms, client); this.unionInvite = new LegacyUnionInviteController(forms, client); this.infoPopups = new LegacyUnionInfoPopupController(forms, client); this.joinUnion = new LegacyJoinUnionController(forms, client); this.createUnion = new LegacyUnionCreateController(forms, client); this.roomFee = new UnionRoomFeeController(forms, client); populateAuthoritativeGameNames(this.gameNames); }
    private settingSession = 0;
    private messageRequest = 0;
    private managementRequest = 0;
    private groupRequest = 0;
    private groupMutation = false;
    private settingLoad = 0;
    private settingSaving = false;
    private settingSnapshot: UnionConfig = {};
    private dissolveConfirmEpoch = 0;
    private dissolveConfirming = false;
    private readonly roomCardFields = new WeakMap<Node, { admin: EditBox; all: EditBox; adminRoot: Node; allRoot: Node; ready: boolean }>();
    private bindRoomCardFields(root: Node): void {
        if (root.name !== 'UnionMgr') return;
        const unique = (scope: Node, name: string, edit = false): Node => {
            const candidates: Array<{ node: Node; path: string }> = [];
            const visit = (node: Node, path: string): void => { if (node.name === name && (!edit || node.getComponent(EditBox))) candidates.push({ node, path }); for (const child of node.children) visit(child, `${path}/${child.name}`); };
            visit(scope, scope.name);
            if (candidates.length !== 1) throw new Error(`[UnionMgr] ${name}: expected one ${edit ? 'EditBox' : 'node'}, found ${candidates.length}; candidates: ${candidates.map(value => value.path).join(', ') || '(none)'}`);
            return candidates[0].node;
        };
        const adminRoot = unique(root, 'AdminRoomCardTip');
        const allRoot = unique(root, 'UserRoomCardTip');
        const admin = unique(adminRoot, 'EditBox', true).getComponent(EditBox)!;
        const all = unique(allRoot, 'EditBox', true).getComponent(EditBox)!;
        admin.string = ''; all.string = '';
        this.roomCardFields.set(root, { admin, all, adminRoot, allRoot, ready: false });
    }
    private boundForms = new WeakSet<Node>();
    private releaseBindings(): void { this.settingSession += 1; this.settingLoad += 1; this.messageRequest += 1; this.managementRequest += 1; this.groupRequest += 1; this.groupMutation = false; this.dissolveConfirmEpoch += 1; this.dissolveConfirming = false; this.messageLoading = false; this.clearRows(); for (const dispose of this.disposers.splice(0)) dispose(); this.boundForms = new WeakSet<Node>(); }
    public install(): void { this.memberDetails.install(); this.zhongzhiRank.install(); this.zhongzhiManager.install(); this.unionInvite.install(); this.infoPopups.install(); this.joinUnion.install(); this.createUnion.install(); this.roomFee.install(); for (const path of ['ui/club/UIUnionManager', 'ui/club_2/UIUnionManager_2', 'ui/club/UnionMgr']) this.forms.register(path, { zOrder: 9, lifecycle: { onCreate: (form) => { this.bind(form, path); if (form.node.name === 'UnionMgr') coverClubViewportOverlay(form.node, 'Bg'); }, onShow: (form, value, unionId, unionName, unionPostType, minister, unionSign, defaultPage) => { this.bind(form, path); this.show(form, path, value, unionId, unionName, unionPostType, minister, unionSign, defaultPage); if (form.node.name === 'UnionMgr') coverClubViewportOverlay(form.node, 'Bg'); }, onClose: () => { this.form = null; this.releaseBindings(); }, onDestroy: (form) => { if (this.form === form) this.form = null; this.releaseBindings(); } }}); }
    public dispose(): void { this.roomFee.dispose(); this.createUnion.dispose(); this.joinUnion.dispose(); this.infoPopups.dispose(); this.unionInvite.dispose(); this.zhongzhiManager.dispose(); this.zhongzhiRank.dispose(); this.memberDetails.dispose(); this.form = null; this.releaseBindings(); }
    private bind(form: LegacyForm, path: string): void { this.boundForms ??= new WeakSet<Node>(); if (this.boundForms.has(form.node)) return; this.preflightAlliance(form.node); try { this.bindRoomCardFields(form.node); this.click(form.node, 'btn_close', () => this.forms.close(path)); this.bindNavigation(form.node); const setting = this.desc(form.node, 'btn_SettingNode'); if (setting) { this.click(setting, 'btn_SaveSetting', () => { void this.saveSetting(); }); this.click(setting, 'btn_ExitUnion', () => { void this.confirmQuit(); }); this.click(setting, 'btn_DissolveUnion', () => { void this.confirmDissolve(); }); this.click(setting, 'btn_help', () => this.toggleNode(setting, 'helpNode')); this.click(setting, 'btn_help_1', () => this.toggleNode(setting, 'helpNode_1')); }
        const help = form.node.getChildByPath('Popup/BtnHelp'); if (help) this.clickNode(help, () => { void this.tip('联盟管理可设置联盟信息、成员、审核、限制组和管理统计'); });
        const roomCardTip = setting?.getChildByPath('Btn_RoomCardTip'); if (roomCardTip) this.clickNode(roomCardTip, () => { void this.tip('房卡提醒达到设置值时会通知对应管理员或全部成员'); });
        const data = this.desc(form.node, 'btn_DataNode'); if (data) { for (const control of ['Title/btn_jushu_xl', 'Title/btn_win_xl', 'Title/btn_ClubCentMenu', 'Bottom/Btn_StartDate', 'Bottom/Btn_EndDate', 'Bottom/Btn_Search']) { const button = data.getChildByPath(control)?.getComponent(Button); if (button) button.interactable = false; } const hideOther = data.getChildByPath('Bottom/HideOtherToggle')?.getComponent(Toggle); if (hideOther) hideOther.interactable = false; const search = data.getChildByPath('Bottom/SearchUsers/EditBox')?.getComponent(EditBox); if (search) { search.string = ''; search.enabled = false; } }
        const member = this.desc(form.node, 'btn_MemberNode'); if (member) { const search = member.getChildByPath('SearchUsers/Btn_Search'); if (search) this.clickNode(search, () => { this.page = 1; void this.loadMembers(true); }); this.bindInfinitePage(member, 'memberScrollView', () => this.loadMembers(false)); const add = member.getChildByPath('Btn_AddUser'); if (add) this.clickNode(add, () => { void this.forms.show('ui/club/UIUnionYaoQing', this.packetBase()); }); }
        const check = this.desc(form.node, 'btn_MemberCheckNode'); if (check) { for (const [name, type] of [['JoinAudit', 0], ['ExitCheck', 1], ['QuitAudit', 2], ['RematchAudit', 3]] as Array<[string, number]>) { const toggle = check.getChildByPath(`Audit/${name}`)?.getComponent(Toggle); if (!toggle) continue; const change = (): void => { if (toggle.isChecked) this.selectCheck(type); }; toggle.node.on(Toggle.EventType.TOGGLE, change); this.disposers.push(() => toggle.node.isValid && toggle.node.off(Toggle.EventType.TOGGLE, change)); } this.click(check, 'Btn_AddUsers', () => { void this.forms.show('ui/club/UIUnionYaoQing', this.packetBase()); }); }
        const message = this.desc(form.node, 'btn_MessageNode'); if (message) { this.click(message, 'btn_msg_more', () => this.toggleMessageDates(message)); for (const [name, type] of [['btn_msg_today', 0], ['btn_msg_yesterday', 1], ['btn_msg_santian', 2], ['btn_msg_sanshitian', 3]] as Array<[string, number]>) this.click(message, name, () => this.selectMessageDate(type)); this.click(message, 'btn_search', () => { this.page = 1; void this.loadMessages(true); }); const scroll = this.desc(message, 'messageScrollView'); if (scroll) { const more = () => { if (this.messageLoading) return; this.page += 1; void this.loadMessages(false); }; const view = scroll.getComponent(ScrollView); if (view) this.disposers.push(InfiniteScrollTrigger.bind(view, more)); } }
        const management = this.desc(form.node, 'btn_ManagementNode'); if (management) { for (let day = 0; day < 7; day += 1) { const toggle = management.getChildByPath(`Audit/Day_${day}`)?.getComponent(Toggle); if (!toggle) continue; const change = (): void => { if (toggle.isChecked) this.selectManagementDay(day); }; toggle.node.on(Toggle.EventType.TOGGLE, change); this.disposers.push(() => toggle.node.isValid && toggle.node.off(Toggle.EventType.TOGGLE, change)); } const search = management.getChildByPath('SearchGame/btn_search'); if (search) this.clickNode(search, () => { this.page = 1; void this.loadManagement(true); }); }
        const forbidGame = this.desc(form.node, 'btn_ForbidGameNode'); if (forbidGame) { this.click(forbidGame, 'btn_search', () => { this.page = 1; void this.loadBanUsers(false); }); this.bindInfinitePage(forbidGame, 'memberScrollView', () => this.loadBanUsers(true)); this.click(forbidGame, 'btn_addMember', () => { void this.forms.show('ui/club/UIForbidGameAddUser', this.packetBase()); }); }
        const forbidTable = this.desc(form.node, 'btn_ForbidTableNode'); if (forbidTable) { const add = forbidTable.getChildByPath('Btn_AddGroup'); const search = forbidTable.getChildByPath('Btn_Search'); if (add) this.clickNode(add, () => { void this.addUnionGroup(); }); if (search) this.clickNode(search, () => { void this.loadUnionGroups(); }); } this.boundForms.add(form.node); } finally { if (!this.boundForms.has(form.node)) this.releaseBindings(); } }
    private clickNode(node: Node, fn: () => void): void { node.on(Button.EventType.CLICK, fn); this.disposers.push(() => node.isValid && node.off(Button.EventType.CLICK, fn)); }
    private show(form: LegacyForm, path: string, value: unknown, unionId?: unknown, unionName?: unknown, unionPostType?: unknown, minister?: unknown, unionSign?: unknown, defaultPage?: unknown): void { this.settingSession += 1; this.form = form; this.path = path; if (value && typeof value === 'object') this.context = value as UnionContext; else this.context = { clubId: Number(value ?? 0), unionId: Number(unionId ?? 0), unionName: String(unionName ?? ''), unionPostType: Number(unionPostType ?? 0), minister: Number(minister ?? 0), unionSign: Number(unionSign ?? 0) }; this.page = 1; this.configureNavigation(form.node); const requested = String(defaultPage ?? this.context.defaultPage ?? 'btn_Setting').replace(/^btn_/, '').replace(/Node$/, '') as CurrentUnionPage; const available = this.pages.includes(requested) && this.desc(form.node, `btn_${requested}`)?.active !== false && this.desc(form.node, `btn_${requested}Node`); const fallback = this.pages.find(page => this.desc(form.node, `btn_${page}`)?.active !== false) ?? 'Setting'; this.openPage(available ? requested : fallback); }
    private isAlternateSkin(): boolean { return this.path.includes('club_2') || Number(this.context.skinType ?? 0) === 2; }
    private configureNavigation(root: Node): void { const post = Number(this.context.unionPostType ?? 0); const minister = Number(this.context.minister ?? 0); const full = minister > 0 || post === 2 || post === 3; const clubOwner = post === 1; const visible = new Set<string>(); if (full) for (const name of this.pages) visible.add(name); else if (clubOwner) for (const name of ['Setting', 'Message', 'MemberCheck']) visible.add(name); for (const name of this.pages) this.active(root, `btn_${name}`, visible.has(name)); }
    private openPage(page: string): void { const form = this.form; if (!form) return; this.clearRows(); this.page = 1; for (const name of this.pages) { this.active(form.node, `btn_${name}Node`, name === page); if (form.node.name === 'UnionMgr') this.desc(form.node, `btn_${name}`)?.getComponent(Toggle)?.setIsCheckedWithoutNotify(name === page); } if (page === 'Setting') void this.loadSetting(); else if (page === 'Member') { const member = this.desc(form.node, 'btn_MemberNode'); const edit = member ? this.desc(member, 'searchEditBox')?.getComponent(EditBox) : null; if (edit) edit.string = ''; void this.loadMembers(true); void this.loadOnline(); } else if (page === 'MemberCheck') { const check = this.desc(form.node, 'btn_MemberCheckNode'); const join = check ? this.desc(check, 'btn_joinCheck') : null; this.selectCheck(join?.active === false ? 2 : 0); } else if (page === 'Message') { const root = this.desc(form.node, 'btn_MessageNode'); if (root) { this.edit(root, 'pidEditBox', ''); this.edit(root, 'execPidEditBox', ''); } this.selectMessageDate(0); } else if (page === 'Management') { const root = this.desc(form.node, 'btn_ManagementNode'); const search = root?.getChildByPath('SearchGame')?.getComponent(EditBox); if (search) search.string = ''; this.selectManagementDay(0); } else if (page === 'ForbidGame') { const node = this.desc(form.node, 'btn_ForbidGameNode'); const edit = node ? this.desc(node, 'searchEditBox')?.getComponent(EditBox) : null; if (edit) edit.string = ''; void this.loadBanUsers(); } else if (page === 'ForbidTable') { const node = this.desc(form.node, 'btn_ForbidTableNode'); for (const name of ['EditBox_0', 'EditBox_1']) { const edit = node?.getChildByPath(name)?.getComponent(EditBox); if (edit) edit.string = ''; } void this.loadUnionGroups(); } }
    private packetBase(): Record<string, unknown> { return { clubId: Number(this.context.id ?? this.context.clubId ?? 0), unionId: Number(this.context.unionId ?? 0) }; }
    private packet(): Record<string, unknown> { const member = this.form ? this.desc(this.form.node, 'btn_MemberNode') : null; const query = member ? this.desc(member, 'searchEditBox')?.getComponent(EditBox)?.string.trim() ?? '' : ''; return { clubId: Number(this.context.id ?? this.context.clubId ?? 0), unionId: Number(this.context.unionId ?? 0), pageNum: this.page, query }; }
    private async loadOnline(): Promise<void> { const member = this.form ? this.desc(this.form.node, 'btn_MemberNode') : null; if (!member) return; try { const count = await this.client.request<number>('union.CUnionOnlinePlayerCount', this.packet()); this.label(member, 'lb_OnlineCount', `当前联盟在线人数：${count}人`); } catch { this.label(member, 'lb_OnlineCount', ''); } }
    private async loadMembers(refresh: boolean): Promise<void> { const form = this.form; if (!form) return; const member = this.desc(form.node, 'btn_MemberNode'); if (!member) return; try { const rows = await this.client.request<UnionMember[]>('union.CUnionMemberList', this.packet()); if (!rows.length && this.page > 1) { this.page -= 1; this.pageLabel(member); return; } this.render(member, rows, refresh); this.pageLabel(member); } catch (e) { await this.tip(e instanceof Error ? e.message : '获取联盟成员失败'); } }
    private render(member: Node, rows: UnionMember[], refresh: boolean): void { const scroll = this.desc(member, 'memberScrollView'); const content = scroll ? this.desc(scroll, 'content') : null; const demo = this.desc(member, 'demo'); if (!content || !demo) return; if (refresh) { this.clearRows(); for (const child of [...content.children]) child.destroy(); } demo.active = false; const existing = new Set(content.children.map((node) => Number(node.name))); for (const row of rows) { const clubId = Number(row.clubId ?? 0); if (existing.has(clubId)) continue; const node = this.instantiateRow(demo); node.name = String(clubId); node.active = true; this.label(node, 'lb_clubName', this.short(row.clubName)); this.label(node, 'lb_clubId', `ID:${row.clubSign ?? ''}`); this.label(node, 'lb_clubCreatorName', this.short(row.createName)); this.label(node, 'lb_clubCreatorId', `ID:${row.createId ?? ''}`); this.label(node, 'CreatorClubCent', String(this.isAlternateSkin() ? row.alivePoint ?? '无' : row.clubCent ?? 0)); this.label(node, 'TotalClubCent', String(this.isAlternateSkin() ? row.zhongZhiTotalPoint ?? 0 : row.sumClubCent ?? 0)); this.label(node, 'lb_sumTaoTaiPoint', String(row.zhongZhiEliminatePointSum ?? 0)); this.label(node, 'lb_scorePercent', Number(row.shareType ?? 0) === 1 ? String(row.shareFixedValue ?? 0) : Number(row.shareType ?? 0) === 2 ? '区间' : `${row.shareValue ?? 0}%`); this.label(node, 'lb_score', String(row.scorePoint ?? 0)); this.label(node, 'lb_clubMemberNum', String(row.number ?? 0)); const control = this.desc(node, 'controlNode'); const roomCfg: UnionRoomCfg = { id: clubId }; if (control) control.active = false; this.rowClick(node, 'btn_ShowBtn', () => { if (!control) return; control.active = !control.active; if (control.active) void this.loadRoomInfo(clubId, control, roomCfg); }); this.rowClick(node, 'btn_changeRoom', () => { void this.openRoomEditor(roomCfg); }); this.rowClick(node, 'btn_wanfaDetail', () => { const help = control ? this.desc(control, 'helpNode') : null; if (help) help.active = true; }); this.rowClick(node, 'btn_helpHide', () => { const help = control ? this.desc(control, 'helpNode') : null; if (help) help.active = false; }); this.rowClick(node, 'btn_control', () => { if (control) control.active = !control.active; }); this.rowAction(control, 'btn_clubReport', () => { void this.forms.show(this.isAlternateSkin() ? 'ui/club_2/UIUnionClubReport_2' : 'ui/club/UIUnionClubReport', clubId, Number(row.createId ?? 0)); }); const ownClubId = Number(this.context.id ?? this.context.clubId ?? 0); const ownPost = Number(this.context.unionPostType ?? 0); const targetPost = Number(row.unionPostType ?? 0); const canOperate = clubId !== ownClubId && targetPost !== 3 && !(targetPost === 2 && ownPost === 2); if (control) { this.active(control, 'btn_setManager', canOperate && targetPost !== 2); this.active(control, 'btn_cancelManager', canOperate && targetPost === 2); this.active(control, 'btn_delClub', canOperate); } this.rowAction(control, 'btn_setClubCent', () => { void this.openMemberSports(row); }); this.rowAction(control, 'btn_setScore', () => { void this.openMemberPercent(row); }); this.rowAction(control, 'btn_setManager', () => { void this.setUnionManager(row, 1); }); this.rowAction(control, 'btn_cancelManager', () => { void this.setUnionManager(row, 0); }); this.rowAction(control, 'btn_clubMember', () => { void this.openMemberList(row); }); this.rowAction(control, 'btn_ClubCentWarning', () => { void this.openMemberWarning(row); }); this.rowAction(control, 'btn_delClub', () => { void this.removeUnionMember(row); }); this.rowClick(node, 'btn_scoreDetail', () => { void this.forms.show(this.isAlternateSkin() ? 'ui/club_2/UIUnionClubReport_2' : 'ui/club/UIUnionClubReport', clubId, Number(row.createId ?? 0)); }); content.addChild(node); } content.getComponent(Layout)?.updateLayout(); }
    private async setUnionManager(row: UnionMember, value: number): Promise<void> { try { await this.client.request('union.CUnionPostTypeUpdate', { ...this.packetBase(), opClubId: Number(row.clubId ?? 0), opPid: Number(row.createId ?? 0), value }); await this.loadMembers(true); await this.tip(value ? '成功设为联盟管理' : '成功取消联盟管理'); } catch (e) { await this.tip(e instanceof Error ? e.message : value ? '设为联盟管理失败' : '取消联盟管理失败'); } }
    private async removeUnionMember(row: UnionMember): Promise<void> { const name = String(row.clubName ?? '该成员俱乐部'); if (typeof window !== 'undefined' && !window.confirm(`确定将${name}移出联盟吗？`)) return; try { await this.client.request('union.CUnionRemoveMember', { ...this.packetBase(), opClubId: Number(row.clubId ?? 0), opPid: Number(row.createId ?? 0) }); await this.loadMembers(true); await this.loadOnline(); await this.tip('成功移除'); } catch (e) { await this.tip(e instanceof Error ? e.message : '移除失败'); } }
    private async openMemberSports(row: UnionMember): Promise<void> { try { const info = await this.client.request<UnionSportsInfo>('club.CClubMemberClubCentInfo', { clubId: Number(row.clubId ?? 0), opPid: Number(row.createId ?? 0), exeClubId: Number(this.context.id ?? this.context.clubId ?? 0) }); await this.forms.show('ui/club/UnionEditCent', { name: row.createName, pid: Number(row.createId ?? 0), opClubId: Number(row.clubId ?? 0), targetPL: Number(info.clubCent ?? 0), owerPL: Number(info.allowClubCent ?? 0), myisminister: 3, clubId: Number(this.context.id ?? this.context.clubId ?? 0), unionId: Number(this.context.unionId ?? 0), isUnion: true, onChanged: () => void this.loadMembers(true) }); } catch (e) { await this.tip(e instanceof Error ? e.message : '获取俱乐部积分失败'); } }
    private async openMemberPercent(row: UnionMember): Promise<void> { await this.forms.show('ui/club/UIUserSetPercent', { name: row.createName, pid: Number(row.createId ?? 0), opClubId: Number(row.clubId ?? 0), shareType: Number(row.shareType ?? 0), shareFixedValue: Number(row.shareFixedValue ?? 0), shareValue: Number(row.shareValue ?? 0), clubId: Number(this.context.id ?? this.context.clubId ?? 0), unionId: Number(this.context.unionId ?? 0), onChanged: () => void this.loadMembers(true) }); }
    private async openMemberList(row: UnionMember): Promise<void> { await this.forms.show(this.isAlternateSkin() ? 'ui/club_2/UIUnionClubUserList_2' : 'ui/club/UnionMemberList', Number(this.context.id ?? this.context.clubId ?? 0), Number(row.clubId ?? 0), Number(this.context.unionId ?? 0), String(this.context.unionName ?? ''), Number(this.context.unionSign ?? 0)); }
    private async openMemberWarning(row: UnionMember): Promise<void> { const skin2 = this.isAlternateSkin(); try { const info = await this.client.request<UnionSportsInfo>(skin2 ? 'union.CUnionAlivePointInfo' : 'union.CUnionClubCentWaningInfo', { ...this.packetBase(), opClubId: Number(row.clubId ?? 0), opPid: Number(row.createId ?? 0) }); await this.forms.show(skin2 ? 'ui/club_2/UISetClubCentWarning_2' : 'ui/club/UISetClubCentWarning', { ...info, ...this.packetBase(), createId: Number(row.createId ?? 0), opClubId: Number(row.clubId ?? 0), onChanged: () => void this.loadMembers(true) }); } catch (e) { await this.tip(e instanceof Error ? e.message : '获取预警设置失败'); } }
    private async loadBanUsers(append = false): Promise<void> {
 const form = this.form; const root = form ? this.desc(form.node, 'btn_ForbidGameNode') : null; if (!root) return; const query = this.desc(root, 'searchEditBox')?.getComponent(EditBox)?.string.trim() ?? ''; try { const rows = await this.client.request<UnionBanUser[]>('union.CUnionBanGameUserList', { ...this.packetBase(), pageNum: this.page, query }); if (!rows.length && this.page > 1) { this.page -= 1; this.pageLabel(root); return; } const scroll = this.desc(root, 'memberScrollView'); const content = scroll ? this.desc(scroll, 'content') : null; const demo = this.desc(root, 'demo'); if (!content || !demo) return; 
 if (!append) { this.clearRows(); for (const child of [...content.children]) child.destroy(); }
 demo.active = false; for (const player of rows) { const node = this.instantiateRow(demo); node.name = String(player.pid ?? 0); node.active = true; this.label(node, 'lb_userName', this.short(player.name)); this.label(node, 'lb_userId', String(player.pid ?? '')); this.rowClick(node, 'btn_cancelForbid', () => { void this.removeBanUser(Number(player.pid ?? 0)); }); content.addChild(node); } content.getComponent(Layout)?.updateLayout(); this.pageLabel(root); } catch (e) { await this.tip(e instanceof Error ? e.message : '获取禁止游戏成员列表失败'); } }
    private async removeBanUser(pid: number): Promise<void> { try { await this.client.request('union.CUnionBanGamePlayerDelete', { ...this.packetBase(), pid }); await this.loadBanUsers(); await this.tip('成功取消禁止游戏'); } catch (e) { await this.tip(e instanceof Error ? e.message : '取消禁止游戏失败'); } }
    private async loadUnionGroups(): Promise<void> {
        const form = this.form;
        const root = form ? this.desc(form.node, 'btn_ForbidTableNode') : null;
        if (!root) return;
        const pidOne = root.getChildByPath('EditBox_0')?.getComponent(EditBox)?.string.trim() ?? '';
        const pidTwo = root.getChildByPath('EditBox_1')?.getComponent(EditBox)?.string.trim() ?? '';
        if ((pidOne && !/^\d+$/.test(pidOne)) || (pidTwo && !/^\d+$/.test(pidTwo))) { await this.tip('限制组查询仅支持成员数字ID'); return; }
        const request = ++this.groupRequest;
        const session = this.settingSession;
        const current = (): boolean => !!form && request === this.groupRequest && session === this.settingSession && this.form === form && form.node.isValid && root.isValid;
        try {
            const groups = await this.client.request<UnionGroup[]>('union.CUnionGroupingList', { ...this.packetBase(), pidOne, pidTwo });
            if (!current()) return;
            const scroll = root.getChildByPath('Group')?.getComponent(ScrollView);
            const content = scroll?.content ?? null;
            const demo = root.getChildByPath('Group/View/Demo');
            if (!content || !demo) return;
            this.clearRows();
            for (const child of [...content.children]) child.destroy();
            demo.active = false;
            groups.forEach((group, index) => {
                const node = this.instantiateRow(demo);
                const groupingId = Number(group.groupingId ?? 0);
                node.name = `forbid_${groupingId}`;
                node.active = true;
                this.label(node.getChildByPath('renshu') ?? node, 'lb', `${index + 1}.限制人数：${group.groupingSize ?? group.playerList?.length ?? 0}/15`);
                const playerHost = node.getChildByPath('Content');
                const userDemo = playerHost?.getChildByPath('User') ?? null;
                if (userDemo && playerHost) {
                    userDemo.active = false;
                    for (const player of group.playerList ?? []) {
                        const userNode = this.instantiateRow(userDemo);
                        userNode.active = true;
                        this.label(userNode, 'Name', String(player.name ?? ''));
                        this.label(userNode, 'UserID', `ID:${player.pid ?? ''}`);
                        this.rowClick(userNode, 'DelUser', () => { void this.removeUnionGroupUser(groupingId, Number(player.pid ?? 0)); });
                        playerHost.addChild(userNode);
                    }
                    const add = playerHost.getChildByPath('Btn_AddUser');
                    if (add) this.rowClick(add, 'Btn_AddUser', () => { void this.forms.show('ui/club/UIForbidUserList', { ...this.packetBase(), groupingId, groupingScope: 'union', onChanged: () => void this.loadUnionGroups() }); });
                }
                this.rowClick(node, 'DelGroup', () => { void this.removeUnionGroup(groupingId); });
                this.rowClick(node, 'UsersMgr', () => { void this.forms.show('ui/club/UIForbidUserList', { ...this.packetBase(), groupingId, groupingScope: 'union', onChanged: () => void this.loadUnionGroups() }); });
                content.addChild(node);
            });
            content.getComponent(Layout)?.updateLayout();
        } catch (e) { if (current()) await this.tip(e instanceof Error ? e.message : '获取禁止同桌列表失败'); }
    }
    private async addUnionGroup(): Promise<void> { if (this.groupMutation) return; const form = this.form; if (!form) return; const session = this.settingSession; this.groupMutation = true; try { await this.client.request('union.CUnionGroupingAdd', this.packetBase()); if (this.form !== form || this.settingSession !== session || !form.node.isValid) return; await this.loadUnionGroups(); } catch (e) { if (this.form === form && this.settingSession === session) await this.tip(e instanceof Error ? e.message : '新增限制组失败'); } finally { if (this.form === form && this.settingSession === session) this.groupMutation = false; } }
    private async removeUnionGroup(groupingId: number): Promise<void> { try { await this.client.request('union.CUnionGroupingRemove', { ...this.packetBase(), groupingId }); await this.loadUnionGroups(); } catch (e) { await this.tip(e instanceof Error ? e.message : '删除限制组失败'); } }
    private async removeUnionGroupUser(groupingId: number, pid: number): Promise<void> { try { await this.client.request('union.CUnionGroupingPidRemove', { ...this.packetBase(), groupingId, pid }); await this.loadUnionGroups(); } catch (e) { await this.tip(e instanceof Error ? e.message : '移除限制组成员失败'); } }
    private selectCheck(type: number): void { this.checkType = type; this.page = 1; const root = this.form ? this.desc(this.form.node, 'btn_MemberCheckNode') : null; if (!root) return; const names = ['btn_joinCheck', 'btn_exitCheck', 'btn_outRaceCheck', 'btn_reRaceCheck']; names.forEach((name, index) => { const node = this.desc(root, name); if (!node) return; this.active(node, 'img_on', index === type); this.active(node, 'lb_on', index === type); this.active(node, 'img_off', index !== type); this.active(node, 'lb_off', index !== type); }); const title = this.desc(root, 'topTitle'); const labels = type < 2 ? ['俱乐部名称', '圈ID', '圈主名称', '圈主ID', '人数'] : ['成员昵称', '成员ID', '所属俱乐部', '俱乐部ID', '俱乐部积分']; labels.forEach((value, index) => { if (title) this.label(title, `lb_${index + 1}`, value); }); void this.loadChecks(); }
    private async loadChecks(): Promise<void> { const form = this.form; const root = form ? this.desc(form.node, 'btn_MemberCheckNode') : null; if (!form || !root) return; const session = this.settingSession; const page = this.page; const type = this.checkType; const packet = { ...this.packetBase(), pageNum: page, type }; const current = () => this.form === form && this.settingSession === session && form.node.isValid && this.page === page && this.checkType === type; try { const rows = await this.client.request<UnionExamine[]>('union.CUnionMemberExamineList', packet); if (!current()) return; const scroll = this.desc(root, 'memberScrollView'); const content = scroll ? this.desc(scroll, 'content') : null; const demo = this.desc(root, 'demo'); if (!content || !demo) return; this.clearRows(); for (const child of [...content.children]) child.destroy(); demo.active = false; rows.forEach((row, index) => { const node = this.instantiateRow(demo); node.name = `${row.clubId ?? 0}-${row.createId ?? 0}`; node.active = true; this.active(node, 'img_tiaowen01', index % 2 === 0); if (this.checkType < 2) { this.label(node, 'lb_clubName', this.short(row.clubName)); this.label(node, 'lb_clubId', String(row.clubSign ?? '')); this.label(node, 'lb_clubCreatorName', this.short(row.createName)); this.label(node, 'lb_clubCreatorId', String(row.createId ?? '')); this.label(node, 'lb_clubMemberNum', String(row.number ?? 0)); } else { this.label(node, 'lb_clubName', this.short(row.createName)); this.label(node, 'lb_clubId', String(row.createId ?? '')); this.label(node, 'lb_clubCreatorName', this.short(row.clubName)); this.label(node, 'lb_clubCreatorId', String(row.clubSign ?? '')); this.label(node, 'lb_clubMemberNum', String(row.clubCent ?? 0)); } this.active(node, 'btn_refuse', this.checkType !== 3); this.rowClick(node, 'btn_agree', () => { void this.confirmCheck(row); }); this.rowClick(node, 'btn_refuse', () => { void this.operateCheck(row, 1); }); content.addChild(node); }); content.getComponent(Layout)?.updateLayout(); } catch (e) { if (!current()) return; await this.tip(e instanceof Error ? e.message : '获取审核列表失败'); } }
    private async confirmCheck(row: UnionExamine): Promise<void> {
        if (this.checkType !== 2) { await this.operateCheck(row, 0); return; }
        const owner = this.form;
        if (!owner) return;
        const session = this.settingSession;
        const checkType = this.checkType;
        const current = () => this.form === owner && this.settingSession === session && owner.node.isValid && this.checkType === checkType;
        const form = await this.forms.show('UIMessage', null, null, '同意后该成员的俱乐部积分将清零，并且由您补足清零的差额，是否继续？');
        if (!form || !current()) return;
        const cancel = this.desc(form.node, 'btnCancel');
        if (cancel) { cancel.active = true; cancel.once(Button.EventType.CLICK, () => { if (current()) this.forms.close('UIMessage'); }); }
        this.desc(form.node, 'btnSure')?.once(Button.EventType.CLICK, () => {
            if (!current()) return;
            this.forms.close('UIMessage');
            void this.operateCheck(row, 0);
        });
    }
    private async operateCheck(row: UnionExamine, operate: number): Promise<void> { const form = this.form; if (!form) return; const session = this.settingSession; const type = this.checkType; const packet = { ...this.packetBase(), opClubId: Number(row.clubId ?? 0), opPid: Number(row.createId ?? 0), type, operate }; const current = () => this.form === form && this.settingSession === session && form.node.isValid && this.checkType === type; try { await this.client.request('union.CUnionMemberExamineOperate', packet); if (!current()) return; await this.loadChecks(); if (!current()) return; await this.tip('操作成功'); } catch (e) { if (!current()) return; await this.tip(e instanceof Error ? e.message : '审核操作失败'); } }
    private async loadSetting(): Promise<void> { const form = this.form; const root = form ? this.desc(form.node, 'btn_SettingNode') : null; if (!root || !form) return; const session = this.settingSession; const load = ++this.settingLoad; const current = () => this.form === form && this.settingSession === session && this.settingLoad === load; const reminders = this.roomCardFields.get(form.node); const creator = Number(this.context.unionPostType ?? 0) === 3; const manager = Number(this.context.minister ?? 0) === 3; this.active(root, 'btn_DissolveUnion', creator); this.active(root, 'btn_ExitUnion', !creator && !manager); this.active(root, 'btn_SaveSetting', creator || manager); if (reminders) { reminders.ready = false; reminders.adminRoot.active = creator || manager; reminders.allRoot.active = creator || manager; for (const edit of [reminders.admin, reminders.all]) { edit.string = ''; edit.enabled = false; } } try { const config = await this.client.request<UnionConfig>('union.CUnionGetConfig', this.packetBase()); if (!current()) return; this.settingSnapshot = { ...config }; if (reminders) { reminders.admin.string = String(config.unionDiamondsAttentionMinister ?? DEFAULT_UNION_DIAMOND_REMINDERS.minister); reminders.all.string = String(config.unionDiamondsAttentionAll ?? DEFAULT_UNION_DIAMOND_REMINDERS.all); reminders.ready = true; reminders.admin.enabled = creator || manager; reminders.all.enabled = creator || manager; } this.edit(root, 'NameEditBox', config.name); this.check(root, 'AllowToggle', Number(config.joinClubSameUnion ?? 0) + 1); const tableValue = Number(config.tableNum ?? 0); const tableIndex = [0, 5, 10, 20].indexOf(tableValue); this.check(root, 'tableToggle', tableIndex >= 0 ? tableIndex + 1 : Math.min(4, tableValue + 1)); this.check(root, 'StateToggle', Number(config.state ?? 0) + 1); this.edit(root, 'ClubCentEdit', config.unionTotalScore); this.check(root, 'Toggle', Number(config.matchRate ?? 0) + 1, 'MatchRateToggleContainer'); this.check(root, 'Toggle', Number(config.prizeType ?? 1) === 2 ? 1 : 2, 'prizeToggleContainer'); this.edit(root, 'prizeRankEditBox', config.ranking); this.edit(root, 'prizeValueEditBox', config.value); } catch (e) { if (!current()) return; await this.tip(e instanceof Error ? e.message : '获取联盟设置失败，请关闭界面重试'); } }
    private async saveSetting(): Promise<void> { const form = this.form; const root = form ? this.desc(form.node, 'btn_SettingNode') : null; if (!root || !form || this.settingSaving) return; if (Number(this.context.unionPostType ?? 0) !== 3 && Number(this.context.minister ?? 0) !== 3) return; const session = this.settingSession; const current = () => this.form === form && this.settingSession === session; const reminders = this.roomCardFields.get(form.node); if (reminders && !reminders.ready) { await this.tip('联盟设置尚未加载，请稍后重试'); return; } const name = this.editValue(root, 'NameEditBox'); if (!name) { await this.tip('联盟名称不能为空'); return; } if (name.length > 16) { await this.tip('联盟名称不能超过16个字符'); return; } const unionTotalScore = parseUnionTotalScore(this.editValue(root, 'ClubCentEdit')); const outSports = Number(this.settingSnapshot.outSports ?? 0); const ranking = this.numberValue(root, 'prizeRankEditBox'); const value = this.numberValue(root, 'prizeValueEditBox'); if (unionTotalScore === null) { await this.tip(UNION_TOTAL_SCORE_ERROR); return; } if (!Number.isFinite(outSports) || outSports > unionTotalScore && !this.isAlternateSkin()) { await this.tip('联盟淘汰值不能大于联盟总分'); return; } if (!Number.isFinite(ranking) || ranking < 0 || ranking > 50) { await this.tip('奖励排名必须是大于0小于等于50的纯数字'); return; } if (!Number.isFinite(value) || value < 0) { await this.tip('奖励数量必须是大于0的纯数字'); return; } const packet = { ...this.packetBase(), name, join: Number(this.settingSnapshot.join ?? 0), quit: Number(this.settingSnapshot.quit ?? 0), joinClubSameUnion: this.checked(root, 'AllowToggle', 2) - 1, tableNum: [0, 5, 10, 20][this.checked(root, 'tableToggle', 4) - 1] ?? 0, state: this.checked(root, 'StateToggle', 2) - 1, unionTotalScore, matchRate: this.checked(root, 'Toggle', 3, 'MatchRateToggleContainer') - 1, outSports, prizeType: this.checked(root, 'Toggle', 2, 'prizeToggleContainer') === 1 ? 2 : 1, ranking, value }; const reminderPacket = reminders ? { ...this.packetBase(), unionDiamondsAttentionMinister: reminders.admin.string, unionDiamondsAttentionAll: reminders.all.string } : null; this.settingSaving = true; let settingsSaved = false; try { await this.client.request('union.CUnionSetConfig', packet); settingsSaved = true; if (reminderPacket) await this.client.request('union.CUnionChangeDimondsAttention', reminderPacket); if (current()) { this.settingSnapshot = { ...this.settingSnapshot, ...packet }; await this.tip('修改成功'); } } catch (e) { if (current()) await this.tip(`${settingsSaved && reminderPacket ? '基础设置已保存，钻石提醒保存失败：' : ''}${e instanceof Error ? e.message : '修改联盟设置失败'}`); } finally { if (current()) this.settingSaving = false; } }
    private async confirmQuit(): Promise<void> {
        const owner = this.form;
        const session = this.settingSession;
        const current = () => this.form === owner && this.settingSession === session;
        const form = await this.forms.show('UIMessage', null, null, '确定退出当前联盟吗？');
        if (!current() || !form) return;
        const cancel = this.desc(form.node, 'btnCancel');
        if (cancel) {
            cancel.active = true;
            cancel.once(Button.EventType.CLICK, () => { if (current()) this.forms.close('UIMessage'); });
        }
        this.desc(form.node, 'btnSure')?.once(Button.EventType.CLICK, () => {
            if (!current()) return;
            this.forms.close('UIMessage');
            void this.quitUnion();
        });
    }
    private async quitUnion(): Promise<void> {
        const form = this.form;
        const session = this.settingSession;
        const packet = this.packetBase();
        const current = () => this.form === form && this.settingSession === session;
        try {
            const result = await this.client.request<number>('union.CUnionQuit', packet);
            if (!current()) return;
            await this.tip(result === 9 ? '申请退出成功' : '退出成功');
            if (current() && result !== 9) this.forms.close(this.path);
        } catch (e) {
            if (current()) await this.tip(e instanceof Error ? e.message : '退出失败');
        }
    }
    private async confirmDissolve(): Promise<void> {
        if (Number(this.context.unionPostType ?? 0) !== 3) {
            await this.tip('只有盟主可以解散联盟');
            return;
        }
        const scope = this.dissolveScope();
        if (!scope) {
            await this.tip('联盟身份缺失，无法执行解散');
            return;
        }
        if (ACTIVE_UNION_DISSOLVES.has(scope)) {
            await this.tip('联盟解散请求处理中，请勿重复操作');
            return;
        }
        if (this.dissolveConfirming) return;
        this.dissolveConfirming = true;
        const owner = this.form;
        const session = this.settingSession;
        const epoch = ++this.dissolveConfirmEpoch;
        const current = () => this.form === owner && this.settingSession === session
            && this.dissolveConfirmEpoch === epoch;
        const form = await this.forms.show('UIMessage', null, null, '确定解散当前联盟吗？');
        if (!current() || !form) {
            if (this.dissolveConfirmEpoch === epoch) this.dissolveConfirming = false;
            return;
        }
        const cancel = this.findDescendant(form.node, 'Btn_Cancel');
        const confirm = this.findDescendant(form.node, 'Btn_Sure');
        const unbind = (): void => {
            cancel?.off(Button.EventType.CLICK, onCancel);
            confirm?.off(Button.EventType.CLICK, onConfirm);
        };
        const onCancel = (): void => {
            if (!current()) return;
            this.dissolveConfirming = false;
            unbind();
            this.forms.closeAfterPointer('UIMessage');
        };
        const onConfirm = (): void => {
            if (!current()) return;
            this.dissolveConfirming = false;
            unbind();
            this.forms.closeAfterPointer('UIMessage');
            void this.dissolveUnion();
        };
        if (!cancel || !confirm) {
            this.dissolveConfirming = false;
            await this.tip('确认界面按钮缺失，请关闭后重试');
            return;
        }
        cancel.active = true;
        cancel.on(Button.EventType.CLICK, onCancel);
        confirm.on(Button.EventType.CLICK, onConfirm);
        this.disposers.push(unbind);
    }
    private async dissolveUnion(): Promise<void> {
        if (Number(this.context.unionPostType ?? 0) !== 3) {
            await this.tip('只有盟主可以解散联盟');
            return;
        }
        const scope = this.dissolveScope();
        if (!scope) {
            await this.tip('联盟身份缺失，无法执行解散');
            return;
        }
        if (ACTIVE_UNION_DISSOLVES.has(scope)) return;
        const requestToken = Symbol(scope);
        ACTIVE_UNION_DISSOLVES.set(scope, requestToken);
        const form = this.form;
        const session = this.settingSession;
        const packet = this.packetBase();
        const onDissolved = this.context.onDissolved;
        const current = () => this.form === form && this.settingSession === session;
        try {
            await this.client.request('union.CUnionDissolve', packet);
            if (!current()) return;
            await this.tip('联盟已解散');
            if (!current()) return;
            this.forms.close(this.path);
            await onDissolved?.();
        } catch (e) {
            if (current()) await this.tip(e instanceof Error ? e.message : '联盟解散失败');
        } finally {
            if (ACTIVE_UNION_DISSOLVES.get(scope) === requestToken) {
                ACTIVE_UNION_DISSOLVES.delete(scope);
            }
        }
    }
    private dissolveScope(): string | null {
        const packet = this.packetBase();
        const clubId = Number(packet.clubId ?? 0);
        const unionId = Number(packet.unionId ?? 0);
        return Number.isSafeInteger(clubId) && clubId > 0
            && Number.isSafeInteger(unionId) && unionId > 0 ? `${clubId}:${unionId}` : null;
    }
    private edit(root: Node, name: string, value: unknown): void { const edit = this.desc(root, name)?.getComponent(EditBox); if (edit) edit.string = String(value ?? ''); }
    private editValue(root: Node, name: string): string { return this.desc(root, name)?.getComponent(EditBox)?.string.trim() ?? ''; }
    private numberValue(root: Node, name: string, signed = false): number { const text = this.editValue(root, name); if (!(signed ? /^-?\d+(\.\d+)?$/ : /^\d+(\.\d+)?$/).test(text)) return Number.NaN; return Number(text); }
    private check(root: Node, prefix: string, index: number, containerName?: string): void { const container = containerName ? this.desc(root, containerName) : root; const toggles: Toggle[] = []; for (let i = 1; i <= 4; i += 1) { const toggle = container ? this.desc(container, `${prefix}${i}`)?.getComponent(Toggle) : null; if (toggle) { toggle.isChecked = i === index; toggles.push(toggle); } } this.bindExclusiveToggles(toggles); }
    private bindExclusiveToggles(toggles: Toggle[]): void { for (const selected of toggles) { if (this.boundSettingToggles.has(selected.node)) continue; this.boundSettingToggles.add(selected.node); const change = (): void => { if (selected.isChecked) { for (const other of toggles) if (other !== selected) other.isChecked = false; return; } if (!toggles.some(toggle => toggle.isChecked)) selected.isChecked = true; }; selected.node.on(Toggle.EventType.TOGGLE, change); this.disposers.push(() => { if (selected.node.isValid) selected.node.off(Toggle.EventType.TOGGLE, change); this.boundSettingToggles.delete(selected.node); }); } }
    private checked(root: Node, prefix: string, count: number, containerName?: string): number { const container = containerName ? this.desc(root, containerName) : root; for (let i = 1; i <= count; i += 1) if (container && this.desc(container, `${prefix}${i}`)?.getComponent(Toggle)?.isChecked) return i; return 1; }
    private toggleNode(root: Node, name: string): void { const node = this.desc(root, name); if (node) node.active = !node.active; }
    private toggleMessageDates(root: Node): void { for (const name of ['btn_msg_today', 'btn_msg_yesterday', 'btn_msg_santian', 'btn_msg_sanshitian']) this.toggleNode(root, name); }
    private selectMessageDate(type: number): void { this.messageDateType = type; this.page = 1; const root = this.form ? this.desc(this.form.node, 'btn_MessageNode') : null; if (!root) return; const titles = ['今  天', '昨  天', '近三天', '近三十天']; this.label(this.desc(root, 'btn_msg_more') ?? root, 'label', titles[type] ?? '今  天'); for (const name of ['btn_msg_today', 'btn_msg_yesterday', 'btn_msg_santian', 'btn_msg_sanshitian']) this.active(root, name, false); void this.loadMessages(true); }
    private async loadMessages(refresh: boolean): Promise<void> { const form = this.form; const root = form ? this.desc(form.node, 'btn_MessageNode') : null; if (!root || (this.messageLoading && !refresh)) return; const parsePid = (name: string) => { const text = this.editValue(root, name); return text ? /^\d+$/.test(text) ? Number(text) : -1 : 0; }; const pid = parsePid('pidEditBox'); const execPid = parsePid('execPidEditBox'); if (pid < 0 || execPid < 0) { await this.tip('请输入纯数字的成员id'); return; } const request = ++this.messageRequest; const session = this.settingSession; const page = this.page; const dateType = this.messageDateType; const current = () => request === this.messageRequest && session === this.settingSession && this.form === form && root.isValid && this.page === page && this.messageDateType === dateType; this.messageLoading = true; try { const rows = await this.client.request<ClubDynamicRow[]>('union.CUnionDynamic', { ...this.packetBase(), pageNum: page, getType: dateType, pid, execPid }); if (!current()) return; if (!rows.length && !refresh && this.page > 1) { this.page -= 1; return; } const scroll = this.desc(root, 'messageScrollView'); const content = scroll ? this.desc(scroll, 'content') : null; const demo = this.desc(root, 'demo'); if (!content || !demo) return; if (refresh) { this.clearRows(); for (const child of [...content.children]) child.destroy(); } demo.active = false; rows.forEach((row, index) => { const node = this.instantiateRow(demo); node.active = true; this.active(node, 'img_tiaowen01', index % 2 === 0); this.label(node, 'lb_time', this.dateTime(row.execTime)); this.rich(node, 'lb_message', this.dynamicText(row)); content.addChild(node); }); content.getComponent(Layout)?.updateLayout(); } catch (e) { if (!current()) return; if (!refresh && this.page > 1) this.page -= 1; await this.tip(e instanceof Error ? e.message : '获取消息列表失败'); } finally { if (request === this.messageRequest && session === this.settingSession) this.messageLoading = false; } }
    private dynamicText(row: ClubDynamicRow): string { const club = row.clubName ? `俱乐部<color=#fa59bc>${row.clubName}[${row.clubSign ?? ''}]</color>` : ''; const player = row.name ? `成员<color=#67b619>${row.name}[${row.pid ?? ''}]</color>` : ''; const exec = row.execName ? `成员<color=#67b619>${row.execName}[${row.execPid ?? ''}]</color>` : ''; const value = `<color=#e6910b>${row.value ?? ''}</color>`; const action = (text: string) => `<color=#e94817>${text}</color>`; const current = row.curValue === undefined ? '' : `，当前俱乐部积分为${row.curValue}`; const previous = row.preValue === undefined ? '' : `，修改前为${row.preValue}`; switch (Number(row.execType ?? 0)) { case 1: return `${club}${player}被${exec}${action('增加')}了俱乐部积分${value}${current}`; case 2: return `${club}${player}被${exec}${action('减少')}了俱乐部积分${value}${current}`; case 3: return `${club}${player}被${exec}${action('修改')}了活跃度计算为${value}${previous}`; case 4: return `${club}${player}被${exec}${action('审核加入')}了联盟`; case 5: return `${club}${player}被${exec}${action('审核退出')}了联盟`; case 6: return `${club}${player}被${exec}${action('踢出')}了联盟`; case 7: return `${club}${player}被${exec}${action('邀请加入')}了联盟`; case 8: return `${player}${action('创建')}了联盟，联盟总分为${value}`; case 9: return `${player}${action('解散')}了联盟`; case 10: return `${player}${action('启用')}了联盟`; case 11: return `${player}${action('停用')}了联盟`; case 14: return `${player}被${exec}${action('设为')}联盟管理`; case 15: return `${player}被${exec}${action('取消')}联盟管理`; case 16: return `${player}${action('创建')}了联盟房间`; case 17: return `${player}${action('修改')}了联盟房间${value}`; case 18: return `${player}${action('解散')}了联盟房间`; case 19: return `${player}${action('开启')}了加入审核`; case 20: return `${player}${action('关闭')}了加入审核`; case 21: return `${player}${action('开启')}了退出审核`; case 22: return `${player}${action('关闭')}了退出审核`; case 27: return `${player}${action('修改')}联盟名称为${value}`; case 30: return `${club}${player}${action('加入')}了联盟`; case 31: return `${club}${player}${action('退出')}了联盟`; case 32: return `${player}${action('修改')}联盟总分为${value}${previous}`; case 35: return `${player}${action('修改')}淘汰值为${value}${previous}`; case 36: case 44: return `${player}被${exec}${action('禁止游戏')}`; case 37: case 45: return `${player}被${exec}${action('取消禁止游戏')}`; case 49: return `${club}${player}被${exec}${action('修改')}为区间分成`; case 116: return `${player}被${exec}${action('同意')}复赛申请，申请时俱乐部积分为${value}`; case 117: return `${player}被${exec}${action('同意')}退赛申请，申请时俱乐部积分为${value}`; case 118: return `${player}被${exec}${action('拒绝')}退赛申请`; case 122: case 124: return `${club}${player}被${exec}${action(Number(row.execType) === 122 ? '授权增加' : '异常补偿')}俱乐部积分${value}${current}`; case 123: case 125: return `${club}${player}被${exec}${action(Number(row.execType) === 123 ? '授权减少' : '异常处罚')}俱乐部积分${value}${current}`; case 1007: return `${action('修改开局桌子最多显示')} ${value}张`; case 1017: return `${exec}${action('修改')}了${player}的生存分为${row.curValue ?? ''}${previous}`; default: return row.msg || `未知消息类型:${row.execType ?? 0}`; } }
    private dateTime(value: unknown): string { const raw = Number(value ?? 0); if (!raw) return ''; const date = new Date(raw < 100000000000 ? raw * 1000 : raw); const pad = (number: number) => String(number).padStart(2, '0'); return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`; }
    private rich(root: Node, name: string, value: string): void { const rich = this.desc(root, name)?.getComponent(RichText); if (rich) rich.string = value; else this.label(root, name, value.replace(/<[^>]+>/g, '')); }
    private selectManagementDay(type: number): void { this.managementType = type; this.page = 1; const root = this.form ? this.desc(this.form.node, 'btn_ManagementNode') : null; if (!root) return; for (let index = 0; index < 7; index += 1) { const toggle = root.getChildByPath(`Audit/Day_${index}`)?.getComponent(Toggle); if (!toggle) continue; toggle.setIsCheckedWithoutNotify(index === type); const date = new Date(Date.now() - index * 86400000); const text = index === 0 ? '今天' : index === 1 ? '昨天' : `${date.getMonth() + 1}月${date.getDate()}日`; this.label(toggle.node.getChildByPath('NoSelect') ?? toggle.node, 'Label', text); this.label(toggle.node.getChildByPath('YesSelect') ?? toggle.node, 'Label', text); } void this.loadManagement(true); }
    private async loadManagement(refresh: boolean): Promise<void> {
 const form = this.form;
 const root = form ? this.desc(form.node, 'btn_ManagementNode') : null;
 if (!form || !root) return;
 const request = ++this.managementRequest;
 const session = this.settingSession;
 const page = this.page;
 const type = this.managementType;
 const query = root.getChildByPath('SearchGame')?.getComponent(EditBox)?.string.trim() ?? '';
 const countPacket = { ...this.packetBase(), type, query };
 const packet = { ...countPacket, pageNum: page };
 const current = () => request === this.managementRequest && session === this.settingSession && this.form === form && root.isValid && this.page === page && this.managementType === type && (root.getChildByPath('SearchGame')?.getComponent(EditBox)?.string.trim() ?? '') === query;
 try { const rows = await this.client.request<UnionManagementRow[]>('union.CUnionRoomConfigPrizePoolList', packet); if (!current()) return; if (!rows.length && this.page > 1) { this.page -= 1; return; } const scroll = root.getChildByPath('Data')?.getComponent(ScrollView); const content = scroll?.content ?? null; const demo = root.getChildByPath('Data/View/Demo'); if (!content || !demo) return; 
 if (refresh) { this.clearRows(); for (const child of [...content.children]) child.destroy(); }
 demo.active = false; for (const [index, row] of rows.entries()) { const node = this.instantiateRow(demo); node.active = true; this.label(node, 'RoomName', String(row.roomName ?? '')); this.label(node, 'GameNum', String(row.setCount ?? 0)); this.label(node, 'RoomNum', String(row.roomSize ?? 0)); this.label(node, 'RoomCount', String(row.consumeValue ?? 0)); this.label(node, 'Cost', String(row.prizePool ?? 0)); this.label(node.getChildByPath('Sort') ?? node, 'key', String(index + 1)); content.addChild(node); } content.getComponent(Layout)?.updateLayout(); if (refresh) await this.loadManagementCount(root, countPacket, current); } catch (e) { if (current()) await this.tip(e instanceof Error ? e.message : '获取管理统计列表失败'); } }
    private async loadManagementCount(root: Node, packet: Record<string, unknown>, current: () => boolean): Promise<void> { try { const count = await this.client.request<UnionManagementCount>('union.CUnionRoomConfigPrizePoolCount', packet); if (!current()) return; const values: Record<string, string> = { GameNum: `总局数：${count.setCount ?? 0}`, AllRoomNum: `总开房数：${count.roomSize ?? 0}`, AllRoomCount: `总消耗钻石：${count.consumeValue ?? 0}`, AllPrizePool: `总奖池：${count.prizePool ?? 0}`, UserAllCent: `成员总积分总和：${count.unionAllMemberPointTotal ?? count.clubCentIncome ?? 0}`, FinalAll: `最终积分总和：${count.finalAllMemberPointTotal ?? count.xiPaiIncome ?? 0}` }; for (const [name, value] of Object.entries(values)) { const label = root.getChildByPath(name)?.getComponent(Label); if (label) setClubDynamicLabel(label, name, value); } } catch (e) { if (current()) await this.tip(e instanceof Error ? e.message : '获取管理统计汇总失败'); } }
    private async openRoomEditor(room?: UnionRoomCfg): Promise<void> { const cfg = room?.bRoomConfigure ?? null; try { await this.forms.show('ui/club/ClubRoom', { ...this.context, ...this.packetBase(), mode: 'union', roomFeeMode: 'union', roomKey: Number(room?.id ?? 0), cfgData: cfg, templateRoomMode: true, onTemplateSaved: this.context.onTemplateSaved, sourceRoute: this.path }); } catch (e) { await this.tip(e instanceof Error ? e.message : '打开玩法配置失败'); } }
    private async loadRoomInfo(id: number, control: Node, row: UnionRoomCfg): Promise<void> { const owner = this.form; const session = this.settingSession; const packet = this.packetBase(); const current = (): boolean => !!owner && this.form === owner && this.settingSession === session && owner.node.isValid && control.isValid; if (!current()) return; try { const info = await this.client.request<UnionRoomCfg>('union.CUnionRoomCfgInfo', { ...packet, unionRoomCfgId: id }); if (!current()) return; row.bRoomConfigure = info.bRoomConfigure; row.gameId = info.gameId ?? row.gameId; row.status = info.status; const cfg = info.bRoomConfigure ?? {}; const threshold = cfg.roomSportsThreshold ?? 0; const multiple = cfg.beishu ?? 0; const pool = cfg.prizePool ?? 0; const autoDismiss = cfg.autoDismiss ?? 0; const consume = Number(cfg.roomSportsType ?? 0) === 0 ? `大赢家消耗${cfg.roomSportsBigWinnerConsume ?? 0}` : `每人付${cfg.roomSportsEveryoneConsume ?? 0}`; const detail = `房间俱乐部积分门槛：${threshold}，俱乐部积分倍数：${multiple}，联盟成本：${pool}，${consume}，俱乐部积分低于${autoDismiss}自动解散`; this.label(control, 'ClubCentDesc', detail.length > 95 ? `${detail.slice(0, 95)}...` : detail); this.label(control, 'lb_wanfa', String(cfg.roomName ?? cfg.playingInfo ?? this.gameNames.get(Number(info.gameId ?? row.gameId ?? 0)) ?? '')); this.active(control, 'btn_unUseing', Number(info.status ?? 0) === 0); this.active(control, 'btn_useing', Number(info.status ?? 0) === 1); this.active(control, 'btn_wanfaDetail', true); const help = this.desc(control, 'helpNode'); if (help) { help.active = false; this.label(help, 'lb_tip_1', detail); } } catch (e) { if (!current()) return; await this.tip(e instanceof Error ? e.message : '获取房间配置信息失败'); } }
    private pageLabel(member: Node): void { this.label(this.desc(member, 'page') ?? member, 'lb_page', String(this.page)); }
    private bindInfinitePage(root: Node, scrollName: string, loadMore: () => void | Promise<void>): void {
        this.active(root, 'btn_next', false);
        this.active(root, 'btn_last', false);
        this.active(root, 'page', false);
        const view = this.desc(root, scrollName)?.getComponent(ScrollView);
        if (!view) return;
        this.disposers.push(InfiniteScrollTrigger.bind(view, () => { this.page += 1; void loadMore(); }));
    }
    private short(value?: string): string { const text = String(value ?? ''); return text.length >= 4 ? `${text.slice(0, 4)}...` : text; }
    private bindNavigation(root: Node): void {
        for (const page of this.pages) {
            if (root.name !== 'UnionMgr') { this.click(root, `btn_${page}`, () => this.openPage(page)); continue; }
            const toggle = this.desc(root, `btn_${page}`)?.getComponent(Toggle);
            if (!toggle) continue;
            const change = (): void => { if (toggle.isChecked) this.openPage(page); else if (this.desc(root, `btn_${page}Node`)?.active) toggle.setIsCheckedWithoutNotify(true); };
            toggle.node.on(Toggle.EventType.TOGGLE, change);
            this.disposers.push(() => { if (toggle.node.isValid) toggle.node.off(Toggle.EventType.TOGGLE, change); });
        }
    }
    private click(root: Node, name: string, fn: () => void): void { const node = this.desc(root, name); if (!node) { if (this.allianceRoot(root)) console.warn(`[UnionMgr] optional action missing: ${root.name}/${name}`); return; } node.on(Button.EventType.CLICK, fn); this.disposers.push(() => node.off(Button.EventType.CLICK, fn)); }
    private rowClick(root: Node, name: string, fn: () => void): void { const node = this.desc(root, name); if (!node) { if (this.allianceRoot(root)) console.warn(`[UnionMgr] optional action missing: ${root.name}/${name}`); return; } node.on(Button.EventType.CLICK, fn); this.rowDisposers.push(() => node.off(Button.EventType.CLICK, fn)); }
    private rowAction(root: Node | null, name: string, fn: () => void): void { if (!root) return; const node = this.desc(root, name); if (!node) return; node.active = true; this.rowClick(root, name, fn); }
    private clearRows(): void { for (const dispose of this.rowDisposers.splice(0)) dispose(); }
    private modernRows = new WeakSet<Node>();
    private instantiateRow(demo: Node): Node { const row = instantiate(demo); if (this.allianceRoot(demo)) this.modernRows.add(row); return row; }
    private allianceRoot(node: Node): Node | null {
        for (let current: Node | null = node; current; current = current.parent) {
            if (current.name === 'UnionMgr' || this.modernRows.has(current)) return current;
        }
        return null;
    }
    private uniqueNode(root: Node, name: string, accepts: (node: Node) => boolean = () => true, required = false): Node | null {
        const matches: Node[] = [];
        const visit = (node: Node): void => { if (node.name === name && accepts(node)) matches.push(node); for (const child of node.children) visit(child); };
        visit(root);
        const path = (node: Node): string => { if (node === root) return root.name; const parts = [node.name]; for (let parent = node.parent; parent; parent = parent.parent) { parts.unshift(parent.name); if (parent === root) break; } return parts.join('/'); };
        if (matches.length > 1) throw new Error(`[UnionMgr] ambiguous ${name}: ${matches.map(path).join(', ')}`);
        if (!matches.length && required) throw new Error(`[UnionMgr] missing ${name} within ${path(root)}`);
        return matches[0] ?? null;
    }
    private preflightAlliance(root: Node): void {
        if (root.name !== 'UnionMgr') return;
        const back = root.getChildByPath('Popup/Btn_Back');
        if (!back?.getComponent(Button)) throw new Error('[UnionMgr] missing Popup/Btn_Back');
        for (const page of this.pages) {
            const current = CURRENT_UNION_PAGES[page];
            if (!root.getChildByPath(`Left/Btn/${current.toggle}`)?.getComponent(Toggle)) throw new Error(`[UnionMgr] missing Left/Btn/${current.toggle}`);
            if (!root.getChildByPath(`Right/${current.panel}`)) throw new Error(`[UnionMgr] missing Right/${current.panel}`);
        }
        const setting = root.getChildByPath('Right/UnionSet')!;
        for (const name of ['btn_SaveSetting', 'btn_ExitUnion', 'btn_DissolveUnion', 'NameEditBox', 'ClubCentEdit', 'prizeRankEditBox', 'prizeValueEditBox']) {
            if (!this.desc(setting, name)) throw new Error(`[UnionMgr] missing setting ${name}`);
        }
        for (const group of ['StateToggle', 'AllowToggle', 'tableToggle']) {
            for (let index = 1; index <= (group === 'tableToggle' ? 4 : 2); index += 1) {
                if (!this.desc(setting, `${group}${index}`)) throw new Error(`[UnionMgr] missing setting ${group}${index}`);
            }
        }
    }
    private desc(root: Node, name: string): Node | null {
        const alliance = this.allianceRoot(root);
        if (!alliance) return this.findDescendant(root, name);
        if (root.name === 'UnionMgr') {
            if (name === 'btn_close') return root.getChildByPath('Popup/Btn_Back');
            const page = /^btn_(.+?)(Node)?$/.exec(name);
            if (page && this.pages.includes(page[1] as CurrentUnionPage)) {
                const current = CURRENT_UNION_PAGES[page[1] as CurrentUnionPage];
                return root.getChildByPath(page[2] ? `Right/${current.panel}` : `Left/Btn/${current.toggle}`);
            }
        }
        if (root.name === 'UnionSet') {
            const aliases: Record<string, string> = { btn_SaveSetting: 'Btn_Save', btn_ExitUnion: 'Btn_Exit', btn_DissolveUnion: 'Btn_Dismiss' };
            if (aliases[name]) return this.uniqueNode(root, aliases[name], node => !!node.getComponent(Button));
            if (name === 'btn_help' || name === 'btn_help_1') return this.uniqueNode(alliance, name, node => !!node.getComponent(Button));
            const edits: Record<string, string> = { NameEditBox: 'AllianceName', ClubCentEdit: 'AllianceTotalScore' };
            if (edits[name]) {
                const group = this.uniqueNode(root, edits[name]);
                return group ? this.uniqueNode(group, 'EditBox', node => !!node.getComponent(EditBox)) : null;
            }
            const toggle = /^(JoinToggle|ExitToggle|StateToggle|AllowToggle|tableToggle)([1-4])$/.exec(name);
            if (toggle) {
                const groups: Record<string, string> = { StateToggle: 'Status', AllowToggle: 'allowToggleContainer', tableToggle: 'tableToggleContainer' };
                const group = this.uniqueNode(root, groups[toggle[1]]);
                const child = toggle[1] === 'StateToggle' ? (toggle[2] === '1' ? 'Yes' : toggle[2] === '2' ? 'No' : '') : toggle[1] === 'AllowToggle' ? `AllowToggle${toggle[2]}` : name;
                return group && child ? this.uniqueNode(group, child, node => !!node.getComponent(Toggle)) : null;
            }
        }
        if (root.name === 'UnionUser') {
            const exact: Record<string, string> = {
                btn_search: 'SearchUsers/Btn_Search', searchEditBox: 'SearchUsers/EditBox',
                memberScrollView: 'Users', demo: 'Users/View/demo',
            };
            if (exact[name]) return root.getChildByPath(exact[name]);
        }
        if (root.name === 'UnionAudit') {
            const exact: Record<string, string> = {
                btn_joinCheck: 'Audit/JoinAudit', btn_exitCheck: 'Audit/ExitCheck',
                btn_outRaceCheck: 'Audit/QuitAudit', btn_reRaceCheck: 'Audit/RematchAudit',
                memberScrollView: 'Users', demo: 'Users/View/Demo',
                btn_refuse: 'Btn_Refuse', btn_agree: 'Btn_Agree',
            };
            if (exact[name]) return root.getChildByPath(exact[name]);
        }
        if (this.modernRows.has(root)) {
            if (name === 'btn_refuse') return root.getChildByPath('Btn_Refuse');
            if (name === 'btn_agree') return root.getChildByPath('Btn_Agree');
        }
        const component = name.includes('EditBox') || ['ClubCentEdit', 'OutSportsEditBox'].includes(name)
            ? (node: Node): boolean => !!node.getComponent(EditBox)
            : name.startsWith('btn_') ? (node: Node): boolean => !!node.getComponent(Button)
            : name.startsWith('lb_') ? (node: Node): boolean => !!node.getComponent(Label)
            : (): boolean => true;
        return this.uniqueNode(root, name, component);
    }
    private findDescendant(root: Node, name: string): Node | null { if (root.name === name) return root; for (const child of root.children) { const result = this.findDescendant(child, name); if (result) return result; } return null; }
    private label(root: Node, name: string, value: string): void { setClubDynamicLabel(this.desc(root, name)?.getComponent(Label) ?? null, name, value); }
    private active(root: Node, name: string, value: boolean): void { const node = this.desc(root, name); if (node) node.active = value; }
    private async tip(message: string): Promise<void> { await this.forms.show('UIMessage_Drift', null, null, message); }
}
