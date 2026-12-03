import { Button, Label, Node } from 'cc';
import type { NoticeItem } from '../../../Common/Code/Runtime/Social/SocialGateway';
import type { LegacyForm, LegacyFormManager } from '../../../Common/Code/Runtime/ui/LegacyFormManager';

export const ANNOUNCEMENT_FORM = 'Announcement';

export class AnnouncementController {
    private form: LegacyForm | null = null;
    private items: readonly NoticeItem[] = [];
    private readonly listeners: Array<() => void> = [];
    private readonly update = (value: unknown): void => {
        this.items = (value as { items?: readonly NoticeItem[] } | undefined)?.items ?? [];
        this.render();
    };

    public constructor(private readonly forms: LegacyFormManager, private readonly lobby: Node) {
        lobby.on('legacy-notices-updated', this.update);
        forms.register(ANNOUNCEMENT_FORM, {
            zOrder: 20,
            layoutPolicy: 'AUTHORED',
            lifecycle: {
                onCreate: form => this.bind(form),
                onShow: form => { this.form = form; this.render(); },
                onClose: () => { this.form = null; },
                onDestroy: () => this.unbind(),
            },
        });
    }

    public async open(): Promise<void> { await this.forms.show(ANNOUNCEMENT_FORM); }

    public destroy(): void {
        if (this.lobby.isValid) this.lobby.off('legacy-notices-updated', this.update);
        this.unbind();
        this.form = null;
    }

    private bind(form: LegacyForm): void {
        this.unbind();
        for (const path of ['Popup/Btn_Close', 'Btn_Know']) {
            const node = form.find(path);
            if (!node) continue;
            const button = node.getComponent(Button) ?? node.addComponent(Button);
            const close = (): void => this.forms.closeAfterPointer(ANNOUNCEMENT_FORM);
            node.on(Button.EventType.CLICK, close);
            this.listeners.push(() => { if (node.isValid) node.off(Button.EventType.CLICK, close); });
        }
    }

    private unbind(): void { for (const off of this.listeners.splice(0)) off(); }

    private render(): void {
        const label = this.form?.find('Popup/Bg/Label')?.getComponent(Label);
        if (!label) return;
        const item = this.items[0];
        label.string = item ? `${item.title}\n${item.content}` : '暂无公告';
    }
}
