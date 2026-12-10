import { Button, Node } from 'cc';
import { ProtocolClient } from '../../../Common/Code/Runtime/network/ProtocolClient';
import { LegacyForm, LegacyFormManager } from '../../../Common/Code/Runtime/ui/LegacyFormManager';
import { coverClubViewportOverlay } from './LegacyClubLandscapeAdapter';

interface ManagementContext {
    id?: number;
    clubId?: number;
    unionId?: number;
    minister?: number;
    myisminister?: number;
    mode?: 'club' | 'union';
    unionPostType?: number;
    canSyncUnionBackground?: boolean;
    onApplySkin?: (index: number, scope: 'personal' | 'union') => void | Promise<void>;
}
export class ClubSetController {
    private readonly disposers: Array<() => void> = [];
    private context: ManagementContext = {};
    private generation = 0;
    private confirmationPending = false;
    private skinRequest: symbol | null = null;

    public constructor(
        private readonly forms: LegacyFormManager,
        private readonly client: ProtocolClient,
        private readonly playerId: number,
    ) {}

    public install(): void {
        this.forms.register('ui/club/ClubSet', { zOrder: 9, lifecycle: {
            onShow: (form, context) => { this.dispose(); this.showManager(form, context); this.bindManager(form); coverClubViewportOverlay(form.node, 'mask'); },
            onClose: () => this.dispose(), onDestroy: () => this.dispose(),
        }});

    }

    public dispose(): void { this.generation++; this.confirmationPending = false; this.skinRequest = null; for (const dispose of this.disposers.splice(0)) dispose(); }

    private bindManager(form: LegacyForm): void {
        for (const name of ['Btn_Close', 'Btn_OutClub', 'Btn_DissolveClub', '0', '1', '2', '3']) this.requiredButton(form.node, name);
        this.click(form.node, 'Btn_Close', () => this.forms.close('ui/club/ClubSet'));
        const clubId = this.clubId(this.context);
        if (clubId <= 0) {
            for (const name of ['Btn_OutClub', 'Btn_DissolveClub', '0', '1', '2', '3']) this.active(form.node, name, false);
            void this.tip('俱乐部身份无效，设置已停止');
            return;
        }
        this.click(form.node, 'Btn_OutClub', () => { void this.confirmExit(); });
        this.click(form.node, 'Btn_DissolveClub', () => {
            void this.confirmDissolveClub();
        });
        if (this.canSelectSkin()) for (let index = 0; index < 4; index += 1) {
            this.click(form.node, String(index), () => { void this.applySkinPreset(index); });
        }
    }

    private showManager(form: LegacyForm, value: unknown): void {
        this.context = this.asContext(value);
        const minister = Number(this.context.minister ?? this.context.myisminister ?? 0);
        this.active(form.node, 'Btn_OutClub', minister !== 2);
        this.active(form.node, 'Btn_DissolveClub', minister === 2);
        for (let index = 0; index < 4; index += 1) this.active(form.node, String(index), this.canSelectSkin());
    }

    private canSelectSkin(): boolean {
        return this.clubId(this.context) > 0 && typeof this.context.onApplySkin === 'function';
    }

    private async applySkinPreset(index: number): Promise<void> {
        if (!Number.isInteger(index) || index < 0 || index > 3 || this.skinRequest) return;
        const clubId = this.clubId(this.context);
        if (clubId <= 0 || !this.canSelectSkin() || !this.context.onApplySkin) return;
        const mode = this.context.mode;
        if (mode !== 'club' && mode !== 'union') return;
        const unionId = Number(this.context.unionId ?? 0);
        // The four choices are personal for every member except the existing
        // union-owner operation, which alone may change the union default.
        const canSyncUnion = mode === 'union' && this.context.canSyncUnionBackground === true
            && unionId > 0 && Number(this.context.unionPostType ?? 0) === 3;
        const scope = canSyncUnion ? 'union' : 'personal';
        const token = Symbol('club-set-skin');
        const generation = this.generation;
        this.skinRequest = token;
        try {
            if (canSyncUnion) {
                // The existing endpoint requires a complete pair. Re-read the
                // actual table setting and pass it through unchanged rather
                // than treating this background button as a table selector.
                const current = await this.client.request<{ clubId?: number; id?: number; unionId?: number; skinTable?: number }>(
                    'club.CGetClubListById', { clubId });
                if (generation !== this.generation || this.skinRequest !== token) return;
                if (Number(current.clubId ?? current.id) !== clubId || Number(current.unionId) !== unionId) {
                    throw new Error('当前位置已不属于原联盟，请重新打开设置');
                }
                const skinTable = current.skinTable;
                if (typeof skinTable !== 'number' || !Number.isInteger(skinTable) || skinTable < 0 || skinTable > 3) {
                    throw new Error('联盟还没有可保留的桌布配置，当前无法单独保存背景');
                }
                const saved = await this.client.request<{ clubId?: number; unionId?: number; skinBackColor?: number }>('union.CUnionChangeSkin', {
                    unionId,
                    clubId,
                    skinTable,
                    skinBackColor: index,
                });
                if (Number(saved.clubId) !== clubId || Number(saved.unionId) !== unionId || saved.skinBackColor !== index) {
                    throw new Error('联盟背景保存结果未确认');
                }
            }
            if (generation !== this.generation || this.skinRequest !== token) return;
            await this.context.onApplySkin(index, scope);
        } catch (error: unknown) {
            if (generation === this.generation && this.skinRequest === token) {
                await this.tip(this.error(error, scope === 'union' ? '联盟皮肤切换失败' : '个人背景切换失败'));
            }
        } finally {
            if (this.skinRequest === token) this.skinRequest = null;
        }
    }

    private async confirmExit(): Promise<void> {
        const clubId = this.clubId(this.context);
        if (clubId <= 0) return;
        await this.confirmAction('确定退出当前俱乐部吗？', () => this.exitClub(clubId));
    }

    private async confirmAction(message: string, action: () => Promise<void>): Promise<void> {
        if (this.confirmationPending) return;
        const generation = this.generation;
        this.confirmationPending = true;
        const confirm = await this.forms.show('UIMessage', null, null, message);
        if (generation !== this.generation) return;
        if (!confirm || !confirm.node.isValid || !confirm.node.parent) { this.confirmationPending = false; return; }
        const sure = this.confirmButton(confirm.node, 'Btn_Sure');
        const cancel = this.confirmButton(confirm.node, 'Btn_Cancel');
        const close = this.confirmButton(confirm.node, 'Btn_Close');
        cancel.active = true;
        close.active = true;
        let settled = false;
        const cleanup = (): void => {
            if (settled) return;
            settled = true;
            sure.off(Button.EventType.CLICK, accept);
            cancel.off(Button.EventType.CLICK, dismiss);
            close.off(Button.EventType.CLICK, dismiss);
            confirm.node.off(Node.EventType.PARENT_CHANGED, detached);
            this.confirmationPending = false;
            const index = this.disposers.indexOf(cleanup);
            if (index >= 0) this.disposers.splice(index, 1);
        };
        const accept = (): void => {
            if (settled || generation !== this.generation) return;
            cleanup();
            this.forms.close('UIMessage');
            void action();
        };
        const dismiss = (): void => { cleanup(); this.forms.close('UIMessage'); };
        const detached = (): void => {
            // Shared message close handlers may detach during the same button dispatch.
            // Let that dispatch finish before retiring an unconfirmed action.
            void Promise.resolve().then(() => {
                if (!confirm.node.isValid || !confirm.node.parent) cleanup();
            });
        };
        sure.on(Button.EventType.CLICK, accept);
        cancel.on(Button.EventType.CLICK, dismiss);
        close.on(Button.EventType.CLICK, dismiss);
        confirm.node.on(Node.EventType.PARENT_CHANGED, detached);
        this.disposers.push(cleanup);
    }

    private async exitClub(clubId: number): Promise<void> {
        const generation = this.generation;
        try {
            const gate = await this.client.request<{ type?: number }>('club.CClubKickOutNeedConfirm', { clubId, pid: this.playerId });
            if (generation !== this.generation) return;
            if (Number(gate.type ?? 0) === 1) { await this.tip('您当前身上或保险箱有竞技点，无法申请退出'); return; }
            await this.client.request('club.CClubChangePlayerStatus', { clubId, status: 0x40, audit: false });
            if (generation === this.generation) { this.closeClubForms(); await this.tip('已退出俱乐部'); }
        } catch (error: unknown) { if (generation === this.generation) await this.tip(this.error(error, '退出俱乐部失败')); }
    }

    private async confirmDissolveClub(): Promise<void> {
        const clubId = this.clubId(this.context);
        if (clubId <= 0) return;
        await this.confirmAction('确定解散当前俱乐部吗？', () => this.dissolveClub(clubId));
    }

    private async dissolveClub(clubId: number): Promise<void> {
        const generation = this.generation;
        try {
            await this.client.request('club.CClubClose', { clubId });
            if (generation === this.generation) { this.closeClubForms(); await this.tip('俱乐部已解散'); }
        } catch (error: unknown) { if (generation === this.generation) await this.tip(this.error(error, '俱乐部解散失败')); }
    }

    private closeClubForms(): void {
        this.forms.close('ui/club/ClubSet');
        for (const path of ['ui/club/ClubMain', 'ui/club_1/UIClubMain_1', 'ui/club_2/UIClubMain_2']) this.forms.close(path);
    }
    private clubId(value: ManagementContext): number { return Number(value.id ?? value.clubId ?? 0); }
    private asContext(value: unknown): ManagementContext { return value && typeof value === 'object' ? value as ManagementContext : {}; }
    private active(root: Node, name: string, active: boolean): void { const node = this.requiredButton(root, name); node.active = active; }
    private click(root: Node, name: string, listener: () => void): void { const node = this.requiredButton(root, name); node.on(Button.EventType.CLICK, listener); this.disposers.push(() => node.off(Button.EventType.CLICK, listener)); }
    private requiredButton(root: Node, name: string): Node {
        const matches: Array<{ node: Node; path: string }> = [];
        const visit = (node: Node, path: string): void => {
            if (node.name === name && node.getComponent(Button)) matches.push({ node, path });
            for (const child of node.children) visit(child, `${path}/${child.name}`);
        };
        visit(root, root.name);
        if (matches.length !== 1) throw new Error(`[ClubSet] ${name} requires one Button; candidates: ${matches.map(item => item.path).join(', ') || '(none)'}`);
        return matches[0].node;
    }
    private confirmButton(root: Node, name: 'Btn_Sure' | 'Btn_Cancel' | 'Btn_Close'): Node {
        const node = root.getChildByName(name);
        if (!node?.getComponent(Button)) throw new Error(`[ClubSet] confirmation requires Button at ${root.name}/${name}`);
        return node;
    }
    private error(error: unknown, fallback: string): string { return error instanceof Error ? error.message : fallback; }
    private async tip(message: string): Promise<void> { await this.forms.show('UIMessage_Drift', null, null, message); }
}
