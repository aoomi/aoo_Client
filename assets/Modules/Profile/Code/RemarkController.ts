import { Button, EditBox, Label, Node, Sprite } from 'cc';
import type { LegacyForm, LegacyFormManager } from '../../../Common/Code/Runtime/ui/LegacyFormManager';
import type { ProtocolClient } from '../../../Common/Code/Runtime/network/ProtocolClient';
import { PlayerAvatarService } from '../../../Common/Code/UI/PlayerAvatarService';

export interface RemarkOpenContext {
    readonly pid?: number;
    readonly name?: string;
    readonly initialRemark?: string;
    readonly onChanged?: (remarkName: string) => void;
}

export interface RemarkPlayerFields {
    pid?: number;
    name?: string;
    playerName?: string;
    remarkName?: string;
}

/** Converts the authoritative Club wire fields without treating display name as a remark. */
export function remarkPlayerContext(player: RemarkPlayerFields): Pick<RemarkOpenContext, 'pid' | 'name' | 'initialRemark'> {
    return {
        pid: player.pid,
        name: player.playerName ?? player.name ?? '',
        initialRemark: player.remarkName ?? '',
    };
}

/** Mirrors ClubDispatchService legacy display semantics after a local save. */
export function remarkDisplayName(playerName: string | undefined, remarkName: string): string {
    return remarkName.trim() ? remarkName : playerName ?? '';
}

/** Applies a successful save exactly like a fresh ClubDispatchService row. */
export function applyRemarkChange(player: RemarkPlayerFields, remarkName: string): string {
    player.remarkName = remarkName;
    player.name = remarkDisplayName(player.playerName, remarkName);
    return player.name;
}

const FORM = 'UILobbyRemark';
const CLOSE = 'Popup/Btn_Close';
const MASK = 'Mask';
const SAVE = 'Info/Btn_Save';
const NAME_INPUT = 'Info/Name/EditBox';
const REMARK_INPUT = 'Info/Remark/EditBox';
const PLAYER_ID = 'Info/ID/Label';
const AVATAR = 'Info/Head/icon';

/** Current Remark.prefab presenter; club persistence remains protocol-owned. */
export class RemarkController {
    private readonly disposers: Array<() => void> = [];
    private form: LegacyForm | null = null;
    private context: RemarkOpenContext = {};
    private generation = 0;
    private saving = false;

    public constructor(
        private readonly forms: LegacyFormManager,
        private readonly client: ProtocolClient,
        private readonly clubId: () => number,
    ) {}

    public install(): void {
        this.forms.register(FORM, {
            zOrder: 11,
            layoutPolicy: 'AUTHORED',
            lifecycle: {
                onCreate: form => this.bind(form),
                onShow: (form, context) => this.show(form, context),
                onLegacyEvent: (form, _payload, sourceNode) => this.action(form, sourceNode),
                onClose: () => this.reset(),
                onDestroy: () => this.reset(),
            },
        });
    }

    public destroy(): void {
        this.reset();
        for (const dispose of this.disposers.splice(0)) dispose();
    }

    private bind(form: LegacyForm): void {
        const close = form.find(CLOSE);
        if (close && !close.getComponent(Button)) close.addComponent(Button);
        const action = (): void => this.forms.closeAfterPointer(FORM);
        close?.on(Button.EventType.CLICK, action, this);
        this.disposers.push(() => { if (close?.isValid) close.off(Button.EventType.CLICK, action, this); });
    }

    private show(form: LegacyForm, value: unknown): void {
        this.generation += 1;
        this.form = form;
        this.saving = false;
        this.context = value && typeof value === 'object' ? value as RemarkOpenContext : {};
        const name = form.find(NAME_INPUT)?.getComponent(EditBox);
        if (name) {
            name.string = String(this.context.name ?? '');
            name.enabled = false;
        }
        const remark = form.find(REMARK_INPUT)?.getComponent(EditBox);
        if (remark) remark.string = String(this.context.initialRemark ?? '');
        const label = form.find(PLAYER_ID)?.getComponent(Label);
        if (label) label.string = this.playerId() > 0 ? String(this.playerId()) : '';
        const avatar = form.find(AVATAR)?.getComponent(Sprite) ?? null;
        const version = this.generation;
        if (avatar && this.playerId() > 0) void PlayerAvatarService.frame(this.playerId()).then(frame => {
            if (version !== this.generation || !form.isShown() || !avatar.node.isValid) return;
            avatar.spriteFrame = frame;
        }).catch(() => undefined);
        this.setSaveEnabled(true);
    }

    private action(form: LegacyForm, sourceNode: Node): void {
        if (sourceNode === form.find(MASK)) this.forms.closeAfterPointer(FORM);
        else if (sourceNode === form.find(SAVE)) void this.save(form);
    }

    private async save(form: LegacyForm): Promise<void> {
        if (this.saving) return;
        const remarkName = form.find(REMARK_INPUT)?.getComponent(EditBox)?.string.trim() ?? '';
        const remarkID = this.playerId();
        if (remarkID <= 0) {
            await this.forms.show('UIMessage_Drift', null, null, '玩家信息无效');
            return;
        }
        const version = this.generation;
        this.saving = true;
        this.setSaveEnabled(false);
        try {
            await this.client.request('club.CClubChangePlayerRemarkName', {
                clubId: this.clubId(), remarkID, remarkName,
            });
            if (version !== this.generation || !form.isShown()) return;
            this.context.onChanged?.(remarkName);
            this.forms.closeAfterPointer(FORM);
        } catch (error: unknown) {
            if (version === this.generation && form.isShown()) {
                await this.forms.show('UIMessage_Drift', null, null,
                    error instanceof Error ? error.message : '备注失败，请稍后重试');
            }
        } finally {
            if (version === this.generation) {
                this.saving = false;
                this.setSaveEnabled(true);
            }
        }
    }

    private reset(): void {
        this.generation += 1;
        this.form = null;
        this.context = {};
        this.saving = false;
    }

    private setSaveEnabled(enabled: boolean): void {
        const button = this.form?.find(SAVE)?.getComponent(Button);
        if (button) button.interactable = enabled;
    }

    private playerId(): number {
        const value = Number(this.context.pid ?? 0);
        return Number.isSafeInteger(value) && value > 0 ? value : 0;
    }
}
