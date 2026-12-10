import { Button, EditBox, Label, Layout, Node, Toggle, instantiate } from 'cc';
import { ProtocolClient } from '../../../Common/Code/Runtime/network/ProtocolClient';
import { LegacyForm, LegacyFormManager } from '../../../Common/Code/Runtime/ui/LegacyFormManager';
import { NumKeyHandle, NumKeyService } from '../../../Common/Code/Runtime/ui/NumKeyService';
import { adaptClubModalLandscape } from './LegacyClubLandscapeAdapter';

interface FeeCondition { minWin: number; cost: number; bd: number }
interface FeeRule { type: 1 | 2 | 5; conditions: FeeCondition[] }
interface RoomConfig {
    roomName?: string;
    roomSportsThreshold?: number;
    JoinGamePoint?: number;
    autoDismiss?: number;
    deskColor?: number;
    roomSportsType?: number;
    roomSportsEveryoneConsume?: number;
    roomSportsPrizePool?: number;
    roomSportsPercentage?: number;
    roomSportsThresholdList?: Array<{ winScore?: number; cost?: number; prizePool?: number }>;
    rule?: FeeRule;
    [key: string]: unknown;
}
interface RoomFeeContext {
    mode?: RoomFeeMode;
    clubId?: number;
    unionId?: number;
    roomKey?: number;
    gameIndex?: number;
    cfgData?: { bRoomConfigure?: RoomConfig } | RoomConfig;
    onTemplateSaved?: (room?: unknown) => void | Promise<void>;
    [key: string]: unknown;
}
export type RoomFeeMode = 'union' | 'club';

const FeeProtocolTypes = [2, 5, 1] as const;

/** 创建或编辑俱乐部模板房时配置收费规则。 */
export class UnionRoomFeeController {
    private readonly path = 'ui/club/UnionRoomFee';
    private readonly disposers: Array<() => void> = [];
    private readonly rowDisposers: Array<() => void> = [];
    private readonly numKeyService = new NumKeyService();
    private numKey: NumKeyHandle | null = null;
    private numKeyGeneration = 0;
    private form: LegacyForm | null = null;
    private scopeRoot: Node | null = null;
    private mode: RoomFeeMode | null = null;
    private context: RoomFeeContext = {};
    private rulePacket: Record<string, unknown> = {};
    private feeType = 0;
    private saving = false;
    private session = 0;

    public constructor(private readonly forms: LegacyFormManager, private readonly client: ProtocolClient) {}

    public install(): void {
        this.forms.register(this.path, { zOrder: 13, lifecycle: {
            onCreate: (form) => { adaptClubModalLandscape(form.node); this.requiredNode(form.node, 'Union'); this.requiredNode(form.node, 'Club'); },
            onShow: (form, context, gameType, packet) => {
                adaptClubModalLandscape(form.node);
                this.show(form, context, gameType, packet);
            },
            onClose: () => { this.session += 1; this.form = null; this.clearStageNodes(this.scopeRoot); this.scopeRoot = null; this.mode = null; this.releaseBindings(); this.clearRows(); this.closeNumKey(); },
        }});
    }

    public dispose(): void {
        this.session += 1;
        this.form = null;
        this.clearStageNodes(this.scopeRoot);
        this.scopeRoot = null;
        this.mode = null;
        this.releaseBindings();
        this.clearRows();
        this.closeNumKey();
    }

    private bind(root: Node, mode: RoomFeeMode): void {
        this.click(this.requiredButton(root, 'Popup/Btn_Close'), () => {
            this.forms.close(this.path);
            this.forms.close('UICreateRoom');
        });
        this.click(this.requiredButton(root, 'Btn_Confirm'), () => { void this.save(); });
        this.requiredEdit(root, mode === 'union' ? 'Rules/Base/Basic/RoomName/EditBox' : 'RoomName/EditBox');
        for (let index = 0; index < 4; index += 1) {
            const toggle = this.requiredToggle(root, mode === 'union' ? `Rules/Base/DeskColor/Option_${index}` : `DeskColor/Option_${index}`);
            const change = () => { if (toggle.isChecked) this.context.deskColor = index; };
            toggle.node.on(Toggle.EventType.TOGGLE, change);
            this.disposers.push(() => toggle.node.off(Toggle.EventType.TOGGLE, change));
        }
        if (mode === 'club') return;
        for (const path of [
            'Rules/Base/Basic/EntryCent/EditBox',
            'Rules/Base/Basic/ExitCent/EditBox',
        ]) this.requiredEdit(root, path);
        this.requiredNode(root, 'Rules/RoomFree/List/View/Content');
        const template = this.requiredNode(root, 'Rules/RoomFree/FeeValue/Stage/RowTemplate');
        template.active = false;
        for (let index = 0; index < 3; index += 1) {
            const toggle = this.requiredToggle(root, `Rules/RoomFree/FeeType/Options/Option_${['Stage', 'AA', 'Ratio'][index]}`);
            const change = () => { if (toggle.isChecked) this.selectFeeType(index); };
            toggle.node.on(Toggle.EventType.TOGGLE, change);
            this.disposers.push(() => toggle.node.off(Toggle.EventType.TOGGLE, change));
        }
        this.bindValueButton(root, 'Rules/RoomFree/FeeValue/AA/Fee/Btn_Value', '每人扣除');
        this.bindValueButton(root, 'Rules/RoomFree/FeeValue/AA/Guarantee/Btn_Value', '圈主保底');
        this.bindValueButton(root, 'Rules/RoomFree/FeeValue/Ratio/WinnerRate/Btn_Value', '赢家比例');
        this.bindValueButton(root, 'Rules/RoomFree/FeeValue/Ratio/GuaranteeRate/Btn_Value', '圈主保底比例');
    }

    private show(form: LegacyForm, value: unknown, _gameType: unknown, packet: unknown): void {
        this.form = form;
        this.session += 1;
        this.saving = false;
        this.releaseBindings();
        this.clearRows();
        this.closeNumKey();
        const unionRoot = this.requiredNode(form.node, 'Union');
        const clubRoot = this.requiredNode(form.node, 'Club');
        unionRoot.active = false;
        clubRoot.active = false;
        this.scopeRoot = null;
        this.mode = null;
        this.rulePacket = {};
        this.clearStageNodes(unionRoot);
        this.context = value && typeof value === 'object' ? value as RoomFeeContext : {};
        if (this.context.mode !== 'union' && this.context.mode !== 'club') throw new Error('[UnionRoomFee] 缺少明确 mode: union | club');
        this.mode = this.context.mode;
        unionRoot.active = this.mode === 'union';
        clubRoot.active = this.mode === 'club';
        this.scopeRoot = this.mode === 'union' ? unionRoot : clubRoot;
        this.bind(this.scopeRoot, this.mode);
        this.rulePacket = packet && typeof packet === 'object' ? { ...(packet as Record<string, unknown>) } : {};
        const wrapped = this.context.cfgData;
        const config = wrapped && typeof wrapped === 'object' && 'bRoomConfigure' in wrapped
            ? (wrapped as { bRoomConfigure?: RoomConfig }).bRoomConfigure ?? {}
            : (wrapped as RoomConfig | undefined) ?? {};
        const feeDefaultBase = Math.max(1, Number(this.rulePacket.baseScore ?? 1));
        const customBase = Number(this.rulePacket.baseScoreDisplay);
        const baseScore = Number.isFinite(customBase) && customBase > 0 ? customBase : feeDefaultBase;
        const roomName = String(config.roomName ?? '').trim() || this.defaultRoomName(baseScore);
        this.edit(this.scopeRoot, this.mode === 'union' ? 'Rules/Base/Basic/RoomName/EditBox' : 'RoomName/EditBox', roomName);
        console.info('[UnionRoomFee] form-ready', {
            clubId: Number(this.context.clubId ?? 0),
            gameCode: String(this.rulePacket.gameCode ?? ''),
            baseScore,
            roomName,
            restoredName: Boolean(String(config.roomName ?? '').trim()),
        });
        const deskColor = Math.max(0, Math.min(3, Number(config.deskColor ?? 0)));
        this.context.deskColor = deskColor;
        for (let index = 0; index < 4; index += 1) {
            this.requiredToggle(this.scopeRoot, this.mode === 'union' ? `Rules/Base/DeskColor/Option_${index}` : `DeskColor/Option_${index}`).setIsCheckedWithoutNotify(index === deskColor);
        }
        if (this.mode === 'club') return;
        this.edit(this.scopeRoot, 'Rules/Base/Basic/EntryCent/EditBox', String(config.JoinGamePoint ?? config.roomSportsThreshold ?? feeDefaultBase * 100));
        this.edit(this.scopeRoot, 'Rules/Base/Basic/ExitCent/EditBox', String(config.autoDismiss ?? feeDefaultBase * 50));
        const rule = config.rule;
        const protocolType = Number(rule?.type ?? 0);
        this.feeType = protocolType ? Math.max(0, FeeProtocolTypes.indexOf(protocolType as 1 | 2 | 5)) : Math.max(0, Math.min(2, Number(config.roomSportsType ?? 0)));
        const conditions = rule?.conditions ?? this.conditionsFromConfig(config);
        this.renderStage(this.feeType === 0 ? conditions : []);
        if (this.feeType === 1) {
            this.value(this.scopeRoot, 'Rules/RoomFree/FeeValue/AA/Fee/Btn_Value', conditions[0]?.cost ?? config.roomSportsEveryoneConsume ?? 0);
            this.value(this.scopeRoot, 'Rules/RoomFree/FeeValue/AA/Guarantee/Btn_Value', conditions[0]?.bd ?? config.roomSportsPrizePool ?? 0);
        } else if (this.feeType === 2) {
            this.value(this.scopeRoot, 'Rules/RoomFree/FeeValue/Ratio/WinnerRate/Btn_Value', conditions[0]?.cost ?? config.roomSportsPercentage ?? 0);
            this.value(this.scopeRoot, 'Rules/RoomFree/FeeValue/Ratio/GuaranteeRate/Btn_Value', conditions[0]?.bd ?? config.roomSportsPrizePool ?? 0);
        }
        this.selectFeeType(this.feeType);
    }

    private defaultRoomName(baseScore: number): string {
        const displayName = String(this.rulePacket.gameDisplayName ?? '').trim();
        const classificationName = String(this.rulePacket.classificationName ?? '').trim();
        const playName = classificationName && displayName.startsWith(classificationName)
            ? displayName.slice(classificationName.length).trim()
            : displayName;
        return playName ? `${playName}${baseScore}分` : `${baseScore}分房`;
    }

    private conditionsFromConfig(config: RoomConfig): FeeCondition[] {
        return (config.roomSportsThresholdList ?? []).map((row) => ({
            minWin: Number(row.winScore ?? 0),
            cost: Number(row.cost ?? 0),
            bd: Number(row.prizePool ?? 0),
        }));
    }

    private selectFeeType(index: number): void {
        this.feeType = Math.max(0, Math.min(2, index));
        const root = this.scopeRoot;
        if (!root) return;
        const names = ['Stage', 'AA', 'Ratio'];
        names.forEach((name, current) => {
            const toggle = this.requiredToggle(root, `Rules/RoomFree/FeeType/Options/Option_${name}`);
            if (toggle.isChecked !== (current === this.feeType)) toggle.setIsCheckedWithoutNotify(current === this.feeType);
            this.active(root, `Rules/RoomFree/FeeValue/${name}`, current === this.feeType);
        });
        this.active(root, 'Rules/RoomFree/List', this.feeType === 0);
        if (this.feeType === 0 && this.stageRows(root).length === 0) this.appendStage({ minWin: 0, cost: 0, bd: 0 });
    }

    private renderStage(rows: FeeCondition[]): void {
        const root = this.scopeRoot;
        if (!root) return;
        const content = this.requiredNode(root, 'Rules/RoomFree/List/View/Content');
        this.clearRows();
        for (const child of [...content.children]) child.destroy();
        for (const row of rows.slice(0, 10)) this.appendStage(row);
        if (rows.length === 0) this.appendStage({ minWin: 0, cost: 0, bd: 0 });
        content.getComponent(Layout)?.updateLayout();
    }

    private appendStage(condition: FeeCondition): void {
        const root = this.scopeRoot;
        if (!root) return;
        const template = this.requiredNode(root, 'Rules/RoomFree/FeeValue/Stage/RowTemplate');
        const content = this.requiredNode(root, 'Rules/RoomFree/List/View/Content');
        if (content.children.length >= 10) return;
        template.active = false;
        const row = instantiate(template);
        row.name = `Row_${content.children.length}`;
        row.active = true;
        this.value(row, 'Threshold/Btn_Value', condition.minWin);
        this.value(row, 'Cost/Btn_Value', condition.cost);
        this.value(row, 'Guarantee/Btn_Value', condition.bd);
        for (const [path, title] of [['Threshold/Btn_Value', '超过分数'], ['Cost/Btn_Value', '扣除分数'], ['Guarantee/Btn_Value', '保底分数']] as const) {
            this.bindRowValueButton(row, path, title);
        }
        const add = this.requiredButton(row, 'Btn_Add');
        const remove = this.requiredButton(row, 'Btn_Del');
        const first = content.children.length === 0;
        add.active = first;
        remove.active = !first;
        this.rowClick(add, () => {
            if (content.children.length >= 10) return void this.tip('最多只能设置10个阶梯');
            this.appendStage({ minWin: 0, cost: 0, bd: 0 });
            content.getComponent(Layout)?.updateLayout();
        });
        this.rowClick(remove, () => {
            if (content.children.length <= 1) return;
            row.destroy();
            content.getComponent(Layout)?.updateLayout();
        });
        content.addChild(row);
    }

    private bindValueButton(root: Node, path: string, title: string): void {
        const button = this.requiredButton(root, path);
        this.clickNode(button, () => { void this.openNumKey(button, title); }, this.disposers);
    }

    private bindRowValueButton(root: Node, path: string, title: string): void {
        const button = this.requiredButton(root, path);
        this.clickNode(button, () => { void this.openNumKey(button, title); }, this.rowDisposers);
    }

    private async openNumKey(button: Node, title: string): Promise<void> {
        const form = this.form;
        const label = button.getComponentInChildren(Label);
        if (!form || !label) return;
        this.closeNumKey();
        const generation = this.numKeyGeneration;
        const session = this.session;
        let text = label.string === '0' ? '' : label.string;
        const close = () => this.closeNumKey();
        const handle = await this.numKeyService.open(form.node, () => this.forms.loadCommonNumKey(), {
            close,
            confirm: close,
        }, { digitCount: 10, maxDigits: 13, decimalPlaces: 2, value: () => text, setValue: value => { text = value; label.string = value || '0'; } }, { title });
        if (!handle) return;
        if (generation !== this.numKeyGeneration || session !== this.session || this.form !== form || !button.isValid) {
            handle.dispose();
            return;
        }
        this.numKey = handle;
    }

    private closeNumKey(): void { this.numKeyGeneration += 1; this.numKey?.dispose(); this.numKey = null; }

    private async save(): Promise<void> {
        const root = this.scopeRoot;
        const mode = this.mode;
        if (!root || !mode || this.saving) return;
        const roomNameEdit = this.requiredEdit(root, mode === 'union' ? 'Rules/Base/Basic/RoomName/EditBox' : 'RoomName/EditBox');
        const roomName = roomNameEdit.string.trim();
        if (!roomName) return void this.tip('房间名称不能为空');
        if (roomName.length > roomNameEdit.maxLength) return void this.tip(`房间名称不能超过${roomNameEdit.maxLength}个字符`);
        if (Number(this.context.clubId ?? 0) <= 0) return void this.tip('俱乐部身份无效，无法保存房间收费规则');
        const session = this.session;
        const form = this.form;
        const common = {
            ...this.currentRulePacket(mode),
            clubId: Number(this.context.clubId ?? 0),
            gameIndex: Number(this.context.gameIndex ?? this.context.roomKey ?? 0),
            roomName,
            deskColor: Number(this.context.deskColor ?? 0),
        };
        let protocol = 'club.CClubCreateGameSet';
        let packet: Record<string, unknown> = common;
        if (mode === 'union') {
            const unionId = Number(this.context.unionId ?? 0);
            if (unionId <= 0) return void this.tip('联盟身份无效，无法保存房间收费规则');
            const entry = this.number(root, 'Rules/Base/Basic/EntryCent/EditBox');
            const exit = this.number(root, 'Rules/Base/Basic/ExitCent/EditBox');
        if (!Number.isFinite(entry) || entry <= 0) return void this.tip('入场分数必须大于0');
        if (!Number.isFinite(exit) || exit < 0 || exit >= entry) return void this.tip('离场分数必须大于等于0且小于入场分数');
        const conditions = this.collectConditions(root);
        if (!conditions) return;
        const rule: FeeRule = { type: FeeProtocolTypes[this.feeType], conditions };
        const stageList = this.feeType === 0 ? conditions.map((row) => ({ winScore: row.minWin, sportsPoint: row.cost, sportsPointCost: row.bd })) : [];
            protocol = 'union.CUnionCreateRoom';
            packet = {
                ...common, unionId, roomSportsThreshold: entry, JoinGamePoint: entry, autoDismiss: exit,
                roomSportsType: this.feeType,
                roomSportsEveryoneConsume: this.feeType === 1 ? conditions[0]?.cost ?? 0 : 0,
                percentage: this.feeType === 2 ? conditions[0]?.cost ?? 0 : 0,
                prizePool: this.feeType === 0 ? 0 : conditions[0]?.bd ?? 0,
                bigWinnerConsumeList: stageList, rule,
            };
        }
        this.saving = true;
        try {
            const savedRoom = await this.client.request(protocol, packet);
            if (session !== this.session || this.form !== form) return;
            this.forms.close(this.path);
            this.forms.close('UICreateRoom');
            await this.context.onTemplateSaved?.(savedRoom);
        } catch (error) {
            if (session === this.session && this.form === form) await this.tip(error instanceof Error ? error.message : '保存房间费用失败');
        } finally {
            if (session === this.session) this.saving = false;
        }
    }

    private currentRulePacket(mode: RoomFeeMode): Record<string, unknown> {
        if (mode === 'union') return { ...this.rulePacket };
        const packet = { ...this.rulePacket };
        for (const key of ['unionId', 'roomSportsThreshold', 'JoinGamePoint', 'autoDismiss', 'roomSportsType',
            'roomSportsEveryoneConsume', 'percentage', 'prizePool', 'bigWinnerConsumeList', 'rule']) delete packet[key];
        return packet;
    }

    private collectConditions(root: Node): FeeCondition[] | null {
        if (this.feeType === 1) {
            const cost = this.number(root, 'Rules/RoomFree/FeeValue/AA/Fee/Btn_Value');
            const bd = this.number(root, 'Rules/RoomFree/FeeValue/AA/Guarantee/Btn_Value');
            if (!Number.isFinite(cost) || !Number.isFinite(bd) || cost < 0 || bd < 0) { void this.tip('AA房费不能小于0'); return null; }
            return [{ minWin: -9999999, cost, bd }];
        }
        if (this.feeType === 2) {
            const cost = this.number(root, 'Rules/RoomFree/FeeValue/Ratio/WinnerRate/Btn_Value');
            const bd = this.number(root, 'Rules/RoomFree/FeeValue/Ratio/GuaranteeRate/Btn_Value');
            if (cost < 0 || cost > 100 || bd < 0 || bd > 100) { void this.tip('比例必须在0到100之间'); return null; }
            return [{ minWin: -9999999, cost, bd }];
        }
        const conditions = this.stageRows(root).map((row) => ({
            minWin: this.number(row, 'Threshold/Btn_Value'),
            cost: this.number(row, 'Cost/Btn_Value'),
            bd: this.number(row, 'Guarantee/Btn_Value'),
        }));
        if (conditions.some((row) => !Object.values(row).every(Number.isFinite) || row.cost < 0 || row.bd < 0)) {
            void this.tip('阶梯房费数值格式不正确'); return null;
        }
        for (let index = 1; index < conditions.length; index += 1) {
            if (conditions[index]!.minWin <= conditions[index - 1]!.minWin) {
                void this.tip('阶梯超过分数必须依次递增'); return null;
            }
        }
        return conditions;
    }

    private stageRows(root: Node): Node[] { return this.desc(root, 'Rules/RoomFree/List/View/Content')?.children ?? []; }
    private number(root: Node, path: string): number {
        const node = this.desc(root, path);
        return Number(node?.getComponent(EditBox)?.string ?? node?.getComponentInChildren(Label)?.string ?? Number.NaN);
    }
    private value(root: Node, path: string, value: unknown): void { const label = this.desc(root, path)?.getComponentInChildren(Label); if (label) label.string = String(value ?? 0); }
    private edit(root: Node, path: string, value: string): void { const edit = this.desc(root, path)?.getComponent(EditBox); if (edit) edit.string = value; }
    private active(root: Node, path: string, value: boolean): void { this.requiredNode(root, path).active = value; }
    private clearRows(): void { for (const dispose of this.rowDisposers.splice(0)) dispose(); }
    private clearStageNodes(root: Node | null): void {
        const content = root ? this.desc(root, 'Rules/RoomFree/List/View/Content') : null;
        if (content) for (const child of [...content.children]) child.destroy();
    }
    private click(node: Node, action: () => void): void { this.clickNode(node, action, this.disposers); }
    private rowClick(node: Node, action: () => void): void { this.clickNode(node, action, this.rowDisposers); }
    private clickNode(node: Node, action: () => void, disposers: Array<() => void>): void {
        node.on(Button.EventType.CLICK, action);
        disposers.push(() => { if (node.isValid) node.off(Button.EventType.CLICK, action); });
    }
    private desc(root: Node, path: string): Node | null {
        let current: Node | null = root;
        for (const part of path.split('/')) {
            if (!part) continue;
            if (current?.name === part) continue;
            current = current?.getChildByName(part) ?? null;
        }
        return current;
    }
    private requiredNode(root: Node, path: string): Node {
        const node = this.desc(root, path);
        if (!node) throw new Error(`[UnionRoomFee] 缺少当前必需节点 ${path}`);
        return node;
    }
    private requiredButton(root: Node, path: string): Node {
        const node = this.requiredNode(root, path);
        if (!node.getComponent(Button)) throw new Error(`[UnionRoomFee] 当前节点缺少 Button ${path}`);
        return node;
    }
    private requiredEdit(root: Node, path: string): EditBox {
        const node = this.requiredNode(root, path); const edit = node.getComponent(EditBox);
        if (!edit) throw new Error(`[UnionRoomFee] 当前节点缺少 EditBox ${path}`);
        return edit;
    }
    private requiredToggle(root: Node, path: string): Toggle {
        const node = this.requiredNode(root, path); const toggle = node.getComponent(Toggle);
        if (!toggle) throw new Error(`[UnionRoomFee] 当前节点缺少 Toggle ${path}`);
        return toggle;
    }
    private async tip(message: string): Promise<void> { await this.forms.show('UIMessage_Drift', null, null, message); }
    private releaseBindings(): void { for (const dispose of this.disposers.splice(0)) dispose(); }
}
