import { Button, EditBox, Label, Node } from 'cc';
import { ProtocolClient } from '../../../Common/Code/Runtime/network/ProtocolClient';
import { LegacyForm, LegacyFormManager } from '../../../Common/Code/Runtime/ui/LegacyFormManager';
import { coverClubViewportOverlay } from './LegacyClubLandscapeAdapter';

type AddMode = 'user' | 'captain';
interface Context { mode?: AddMode; id?: number; clubId?: number; unionId?: number; minister?: number; isPromotionManage?: boolean | number; levelPromotion?: number }
interface User { pid?: number; accountID?: number | string; displayId?: number | string; name?: string; playerName?: string; remarkName?: string }
interface SearchResult { player?: User; state?: number; type?: number }

export class ClubAddUserController {
    private readonly path = 'ui/club/ClubAddUser';
    private form: LegacyForm | null = null;
    private context: Context = {};
    private selectedDisplayId = '';
    private selectedAccountId = 0;
    private mode: AddMode = 'user';
    private session = 0;
    private searchRequest: symbol | null = null;
    private inviteRequest: symbol | null = null;
    private readonly disposers: Array<() => void> = [];

    public constructor(private readonly forms: LegacyFormManager, private readonly client: ProtocolClient) {}
    public install(): void { this.forms.register(this.path, { zOrder: 12, lifecycle: {
        onCreate: (form) => this.bind(form), onShow: (form, value) => { this.bind(form); this.show(form, value); },
        onClose: () => this.release(), onDestroy: () => this.release(),
    }}); }
    public dispose(): void { this.release(); }

    private bind(form: LegacyForm): void {
        this.releaseBindings();
        coverClubViewportOverlay(form.node, 'Mask');
        this.require(form.node, 'Popup/Btn_Close', Button);
        this.require(form.node, 'FindUser/EditBox', EditBox);
        this.require(form.node, 'FindUser/Btn_Find', Button);
        this.require(form.node, 'User/ID', Label);
        this.require(form.node, 'User/Name', Label);
        this.require(form.node, 'Btn_AddUser', Button);
        this.click(form.node.getChildByPath('Popup/Btn_Close')!, () => this.forms.close(this.path));
        this.click(form.node.getChildByPath('FindUser/Btn_Find')!, () => { void this.search(); });
        this.click(form.node.getChildByPath('Btn_AddUser')!, () => { void this.invite(); });
    }

    private show(form: LegacyForm, value: unknown): void {
        this.session += 1;
        this.form = form;
        this.context = value && typeof value === 'object' ? value as Context : {};
        this.mode = this.context.mode === 'captain' ? 'captain' : 'user';
        this.searchRequest = null; this.inviteRequest = null; this.selectedDisplayId = ''; this.selectedAccountId = 0;
        const clubId = Number(this.context.clubId ?? this.context.id ?? 0);
        const isCaptain = Boolean(this.context.isPromotionManage) || Number(this.context.levelPromotion ?? 0) > 0;
        const allowed = clubId > 0 && (this.mode === 'captain'
            ? Number(this.context.minister ?? 0) > 0
            : Number(this.context.minister ?? 0) > 0 || isCaptain);
        const edit = form.node.getChildByPath('FindUser/EditBox')!.getComponent(EditBox)!;
        edit.string = '';
        edit.enabled = allowed;
        form.node.getChildByPath('FindUser/Btn_Find')!.getComponent(Button)!.interactable = allowed;
        form.node.getChildByPath('Btn_AddUser')!.active = false;
        this.text(form.node, 'Popup/Title/Label', this.mode === 'captain' ? '添加队长' : '邀请玩家');
        this.text(form.node, 'Btn_AddUser/Label', this.mode === 'captain' ? '添加队长' : '邀请玩家');
        this.text(form.node, 'User/ID', ''); this.text(form.node, 'User/Name', '');
        if (!allowed) void this.tip(clubId > 0 ? '当前账号没有邀请成员权限' : '缺少亲友圈身份，无法邀请成员');
    }

    private async search(): Promise<void> {
        const form = this.form; if (!form) return;
        const clubId = Number(this.context.clubId ?? this.context.id ?? 0);
        const query = form.node.getChildByPath('FindUser/EditBox')!.getComponent(EditBox)!.string.trim();
        if (clubId <= 0) { await this.tip('缺少亲友圈身份'); return; }
        if (!/^[1-9]\d*$/.test(query)) { await this.tip(query ? '请输入有效的玩家数字ID' : '请输入玩家数字ID'); return; }
        const token = Symbol('club-player-search'); const session = this.session; this.searchRequest = token;
        this.selectedDisplayId = ''; this.selectedAccountId = 0; form.node.getChildByPath('Btn_AddUser')!.active = false;
        try {
            const publicLookup = await this.client.request<SearchResult>('club.CClubFindPIDInfo', { clubId, pid: query });
            if (!this.current(form, session) || this.searchRequest !== token) return;
            const accountId = Number(publicLookup.player?.pid ?? 0);
            if (this.mode === 'captain' && (!Number.isSafeInteger(accountId) || accountId <= 0)) throw new Error('服务端未返回有效账号身份');
            const result = this.mode === 'captain'
                ? await this.client.request<SearchResult>('club.CClubPromotionLevelPidInfo', { clubId, pid: accountId })
                : publicLookup;
            if (!this.current(form, session) || this.searchRequest !== token) return;
            const player = result.player ?? {};
            const returnedAccountId = Number(player.pid ?? accountId);
            if (this.mode === 'captain' && returnedAccountId !== accountId) throw new Error('服务端返回的玩家身份不匹配');
            const displayId = String(publicLookup.player?.displayId ?? publicLookup.player?.accountID ?? '').trim();
            if (!/^[1-9]\d*$/.test(displayId)) throw new Error('服务端未返回有效玩家ID');
            this.selectedDisplayId = displayId;
            this.selectedAccountId = returnedAccountId;
            this.text(form.node, 'User/ID', `ID：${displayId}`);
            this.text(form.node, 'User/Name', String(player.remarkName ?? player.playerName ?? player.name ?? ''));
            if (this.mode === 'captain') {
                const type = Number(result.type);
                if (type !== 0 && type !== 2) throw new Error('服务端返回的队长候选状态无效');
                form.node.getChildByPath('Btn_AddUser')!.active = type === 0;
                if (type === 2) await this.tip('该玩家已经绑定队长，不能重复添加');
            } else {
                form.node.getChildByPath('Btn_AddUser')!.active = Number(result.state ?? 0) !== 1;
                if (Number(result.state ?? 0) === 1) await this.tip('该玩家已在亲友圈中');
            }
        } catch (error) { if (this.current(form, session) && this.searchRequest === token) await this.tip(error instanceof Error ? error.message : '未找到该玩家'); }
        finally { if (this.searchRequest === token) this.searchRequest = null; }
    }

    private async invite(): Promise<void> {
        const form = this.form; if (!form || this.inviteRequest || !this.selectedDisplayId
            || !form.node.getChildByPath('Btn_AddUser')!.active) return;
        const clubId = Number(this.context.clubId ?? this.context.id ?? 0); if (clubId <= 0) return;
        const token = Symbol('club-player-invite'); const session = this.session; const displayId = this.selectedDisplayId; this.inviteRequest = token;
        form.node.getChildByPath('Btn_AddUser')!.getComponent(Button)!.interactable = false;
        try {
            await this.client.request(this.mode === 'captain'
                ? 'club.CClubPromotionLevelPidAdd' : 'club.CClubFindPIDAdd', {
                    clubId, pid: this.mode === 'captain' ? this.selectedAccountId : displayId,
                });
            if (!this.current(form, session) || this.inviteRequest !== token) return;
            await this.tip(this.mode === 'captain' ? '队长添加成功' : '邀请成功'); this.forms.close(this.path);
        } catch (error) { if (this.current(form, session) && this.inviteRequest === token) await this.tip(error instanceof Error ? error.message : this.mode === 'captain' ? '添加队长失败' : '邀请失败'); }
        finally { if (this.inviteRequest === token) { this.inviteRequest = null; if (this.current(form, session)) form.node.getChildByPath('Btn_AddUser')!.getComponent(Button)!.interactable = true; } }
    }

    private release(): void { this.session += 1; this.form = null; this.context = {}; this.mode = 'user'; this.searchRequest = null; this.inviteRequest = null; this.selectedDisplayId = ''; this.selectedAccountId = 0; this.releaseBindings(); }
    private releaseBindings(): void { for (const dispose of this.disposers.splice(0)) dispose(); }
    private click(node: Node, action: () => void): void { node.on(Button.EventType.CLICK, action); this.disposers.push(() => node.isValid && node.off(Button.EventType.CLICK, action)); }
    private current(form: LegacyForm, session: number): boolean { return this.form === form && this.session === session && form.node.isValid; }
    private require<T>(root: Node, path: string, type: new (...args: never[]) => T): T { const value = root.getChildByPath(path)?.getComponent(type as never); if (!value) throw new Error(`[ClubAddUser] 缺少当前必需控件 ${path}`); return value as T; }
    private text(root: Node, path: string, value: string): void { const label = root.getChildByPath(path)?.getComponent(Label); if (label) label.string = value; }
    private async tip(message: string): Promise<void> { await this.forms.show('UIMessage_Drift', null, null, message); }
}
