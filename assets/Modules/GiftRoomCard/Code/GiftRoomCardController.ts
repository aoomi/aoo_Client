import { Node } from 'cc';
import { GiftingClient } from '../../../Common/Code/Runtime/Gifting/GiftingClient';
import type { LegacyFormManager } from '../../../Common/Code/Runtime/ui/LegacyFormManager';
import {
    type NumKeyGiftHistoryEntry,
    type NumKeyHandle,
    NumKeyService,
} from '../../../Common/Code/Runtime/ui/NumKeyService';

/** The lobby gift entry is the authored Common/NumKey popup, never the retired standalone gift form. */
export class GiftRoomCardController {
    private readonly numKey = new NumKeyService();
    private keyboard: NumKeyHandle | null = null;
    private generation = 0;
    private keyboardEpoch = 0;
    private recipient = '';
    private quantity = '';
    private sending = false;

    public constructor(
        private readonly forms: LegacyFormManager,
        private readonly eventNode: Node,
        private readonly api: GiftingClient,
        private readonly playerId: number,
        private readonly reportError: (error: unknown) => void,
    ) {}

    public install(): void { this.generation += 1; }

    public async open(): Promise<void> {
        this.closeKeyboard();
        this.recipient = '';
        this.quantity = '';
        await this.openGift(this.generation);
    }

    public destroy(): void {
        this.generation += 1;
        this.closeKeyboard();
        this.api.destroy();
    }

    private async openGift(generation: number): Promise<void> {
        const epoch = ++this.keyboardEpoch;
        const handle = await this.numKey.open(this.eventNode, () => this.forms.loadCommonNumKey(), {
            close: () => this.closeKeyboard(),
            confirm: () => {
                if (!this.active(generation)) return;
                void this.send(generation);
            },
        }, {
            digitCount: 12,
            maxDigits: 12,
            value: () => this.recipient,
            setValue: value => { this.recipient = value; },
            alternate: {
                nodePath: 'Give/Display',
                valuePath: 'Give/Display/Value',
                digitCount: 8,
                maxDigits: 8,
                value: () => this.quantity,
                setValue: value => { this.quantity = value; },
            },
        }, { title: '赠送房卡' }, {
            mode: 'gift-room-card',
            lookupUser: false,
            loadGiftHistory: () => this.loadGiftHistory(),
            reportGiftHistoryError: this.reportError,
        });
        if (!handle) return;
        if (!this.active(generation) || epoch !== this.keyboardEpoch) {
            handle.dispose();
            return;
        }
        this.keyboard = handle;
    }

    private async send(generation: number): Promise<void> {
        if (this.sending || !this.active(generation)) return;
        const recipient = Number.parseInt(this.recipient, 10);
        const quantity = Number.parseInt(this.quantity, 10);
        if (!Number.isSafeInteger(recipient) || recipient <= 0 || recipient === this.playerId) {
            this.reportError(new Error(recipient === this.playerId ? '不能赠送给自己' : '请输入有效的玩家 ID'));
            return;
        }
        if (!Number.isSafeInteger(quantity) || quantity <= 0) {
            this.reportError(new Error('请输入有效的赠送数量'));
            return;
        }
        this.sending = true;
        try {
            const key = `client:gift:${Date.now()}:${recipient}:${quantity}`.slice(0, 128);
            const receipt = await this.api.send(recipient, 'ROOM_CARD', quantity, key);
            if (!this.active(generation)) return;
            this.eventNode.emit('legacy-gifting-sent', receipt);
            this.closeKeyboard();
        } catch (error: unknown) {
            if (this.active(generation)) {
                this.eventNode.emit('legacy-gifting-error', error);
                this.reportError(error);
            }
        } finally {
            this.sending = false;
        }
    }

    private async loadGiftHistory(): Promise<readonly NumKeyGiftHistoryEntry[]> {
        const rows = await this.api.ledger();
        return rows.filter(row => row.asset === 'ROOM_CARD').map(row => {
            const counterparty = String(row.counterpartyId);
            const self = String(this.playerId);
            return {
                sequence: row.sequence,
                senderId: row.direction === 'OUT' ? self : counterparty,
                recipientId: row.direction === 'OUT' ? counterparty : self,
                quantity: row.quantity,
                direction: row.direction,
                createdAt: row.createdAt,
            };
        });
    }

    private closeKeyboard(): void {
        this.keyboardEpoch += 1;
        this.keyboard?.dispose();
        this.keyboard = null;
    }

    private active(generation: number): boolean {
        return generation === this.generation && this.eventNode.isValid;
    }
}
