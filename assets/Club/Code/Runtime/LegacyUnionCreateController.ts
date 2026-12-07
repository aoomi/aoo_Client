import { Button, EditBox, Node } from 'cc';
import { ProtocolClient } from '../../../Common/Code/Runtime/network/ProtocolClient';
import { LegacyForm, LegacyFormManager } from '../../../Common/Code/Runtime/ui/LegacyFormManager';

export class LegacyUnionCreateController {
    private readonly path = 'ui/club/UIUnionCreate';
    private readonly disposers: Array<() => void> = [];
    private form: LegacyForm | null = null;
    private clubId = 0;
    private onCreated: ((club: Record<string, unknown>, union: Record<string, unknown>) => void | Promise<void>) | null = null;
    private submitting = false;
    private session = 0;

    public constructor(private readonly forms: LegacyFormManager, private readonly client: ProtocolClient) {}
    public install(): void { this.forms.register(this.path, { zOrder: 12, lifecycle: { onCreate: (form) => this.bind(form), onShow: (form, clubId) => this.show(form, clubId), onClose: () => { this.session += 1; this.form = null; } }}); }
    public dispose(): void { this.session += 1; this.form = null; for (const dispose of this.disposers.splice(0)) dispose(); }
    private bind(form: LegacyForm): void {
        const close = this.requiredButton(form.node, 'Btn_Close');
        const confirm = this.requiredButton(form.node, 'Btn_Confirm');
        this.requiredEdit(form.node, 'EditBox');
        this.clickNode(close, () => this.forms.close(this.path));
        this.clickNode(confirm, () => { void this.create(); });
    }
    private show(form: LegacyForm, value: unknown): void {
        this.form = form;
        this.session += 1;
        this.submitting = false;
        const context = value && typeof value === 'object' ? value as {
            clubId?: number;
            onCreated?: (club: Record<string, unknown>, union: Record<string, unknown>) => void | Promise<void>;
        } : null;
        this.clubId = Number(context?.clubId ?? value ?? 0);
        this.onCreated = context?.onCreated ?? null;
        this.edit(form.node, 'EditBox', '');
    }
    private async create(): Promise<void> {
        const root = this.form?.node; if (!root || this.submitting) return;
        const name = this.text(root, 'EditBox').trim();
        if (!name) return void this.tip('联盟名称不能为空');
        if (name.length > 16) return void this.tip('联盟名称不能超过16个字符');
        if (this.clubId <= 0) return void this.tip('亲友圈身份无效，无法创建联盟');
        // The current authored form only exposes the alliance name. Keep the
        // historical defaults explicit instead of reading retired hidden fields.
        const packet = { clubId: this.clubId, unionName: name, join: 0, quit: 0, unionTotalScore: 2000, matchRate: 0, outSports: 0, prizeType: 2, ranking: 0, value: 0 };
        const session = this.session;
        const form = this.form;
        this.submitting = true;
        try {
            const union = await this.client.request<Record<string, unknown>>('union.CUnionCreate', packet);
            if (session !== this.session || this.form !== form) return;
            const club = await this.client.request<Record<string, unknown>>('club.CGetClubListById', { clubId: this.clubId });
            if (session !== this.session || this.form !== form) return;
            if (Number(club.unionId ?? union.unionId ?? 0) <= 0) throw new Error('联盟未实际创建，请重试');
            this.forms.close(this.path);
            this.forms.close('ui/club/UIUnionNone');
            await this.onCreated?.(club, union);
            await this.tip('联盟创建成功');
        }
        catch (error) { if (session === this.session && this.form === form) await this.tip(error instanceof Error ? error.message : '创建联盟失败'); }
        finally { if (session === this.session) this.submitting = false; }
    }
    private text(root: Node, name: string): string { return this.desc(root, name)?.getComponent(EditBox)?.string ?? ''; }
    private edit(root: Node, name: string, value: string): void { const edit = this.desc(root, name)?.getComponent(EditBox); if (edit) edit.string = value; }
    private clickNode(node: Node, action: () => void): void { const handler = () => action(); node.on(Button.EventType.CLICK, handler); this.disposers.push(() => node.off(Button.EventType.CLICK, handler)); }
    private requiredButton(root: Node, name: string): Node {
        const node = this.desc(root, name);
        if (!node?.getComponent(Button)) throw new Error(`[UnionCreate] 缺少当前必需控件 ${name}`);
        return node;
    }
    private requiredEdit(root: Node, name: string): Node {
        const node = this.desc(root, name);
        if (!node?.getComponent(EditBox)) throw new Error(`[UnionCreate] 缺少当前必需控件 ${name}`);
        return node;
    }
    private desc(root: Node, name: string): Node | null { if (root.name === name) return root; for (const child of root.children) { const found = this.desc(child, name); if (found) return found; } return null; }
    private async tip(message: string): Promise<void> {
        await this.forms.show('UIMessage_Drift', null, null, message);
    }
}
