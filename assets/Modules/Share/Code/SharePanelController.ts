import { Button } from 'cc';
import type { LegacyForm, LegacyFormManager } from '../../../Common/Code/Runtime/ui/LegacyFormManager';

export const SHARE_FORM = 'Share';
export type LobbyShareTarget = 'friend' | 'timeline';

export class SharePanelController {
    private readonly listeners: Array<() => void> = [];
    private pending = false;
    private alive = true;

    public constructor(private readonly forms: LegacyFormManager,
        private readonly share: (target: LobbyShareTarget) => Promise<void>,
        private readonly report: (error: unknown) => void) {
        forms.register(SHARE_FORM, {
            zOrder: 20,
            layoutPolicy: 'AUTHORED',
            lifecycle: {
                onCreate: form => this.bind(form),
                onDestroy: () => this.unbind(),
            },
        });
    }

    public async open(): Promise<void> { await this.forms.show(SHARE_FORM); }
    public destroy(): void { this.alive = false; this.pending = false; this.unbind(); }

    private bind(form: LegacyForm): void {
        this.unbind();
        this.click(form, 'Popup/Btn_Close', () => this.forms.closeAfterPointer(SHARE_FORM));
        this.click(form, 'Btn_Friend', () => this.invoke('friend'));
        this.click(form, 'Btn_Timeline', () => this.invoke('timeline'));
    }

    private click(form: LegacyForm, path: string, action: () => void): void {
        const node = form.find(path);
        if (!node) return;
        node.getComponent(Button) ?? node.addComponent(Button);
        node.on(Button.EventType.CLICK, action);
        this.listeners.push(() => { if (node.isValid) node.off(Button.EventType.CLICK, action); });
    }

    private unbind(): void { for (const off of this.listeners.splice(0)) off(); }

    private invoke(target: LobbyShareTarget): void {
        if (!this.alive || this.pending) return;
        this.pending = true;
        void this.share(target).catch(error => { if (this.alive) this.report(error); }).finally(() => {
            if (this.alive) this.pending = false;
        });
    }
}
