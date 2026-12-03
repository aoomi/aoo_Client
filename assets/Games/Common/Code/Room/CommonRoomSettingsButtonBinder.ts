import { Button, Node } from 'cc';

export interface CommonRoomSettingsButtonBinderOptions {
    readonly root: Node;
    readonly action: () => Promise<void> | void;
    readonly closeWindows: () => void;
    readonly report: (error: unknown) => void;
}

/** CommonRoom owns the authored settings button and its single guarded binding. */
export class CommonRoomSettingsButtonBinder {
    private installed = false;
    private destroyed = false;
    private pending = false;
    private lastDispatchAt = -Infinity;
    private node: Node | null = null;
    private button: Button | null = null;

    public constructor(private readonly options: CommonRoomSettingsButtonBinderOptions) {}

    public install(): void {
        if (this.installed) return;
        if (this.destroyed) throw new Error('COMMON_ROOM_SETTINGS_BINDER_DESTROYED');
        const node = this.options.root.getChildByPath('CardCounter/MoreMenu/MoreItems/Btn_Settings');
        const button = node?.getComponent(Button);
        if (!node?.isValid || !button) throw new Error('COMMON_ROOM_MENU_BUTTON_REQUIRED:settings');
        this.installed = true;
        this.node = node;
        this.button = button;
        node.active = true;
        button.interactable = true;
        node.on(Button.EventType.CLICK, this.dispatch, this);
        node.on(Node.EventType.TOUCH_END, this.dispatch, this, true);
        node.on(Node.EventType.MOUSE_UP, this.dispatch, this, true);
    }

    public destroy(): void {
        if (this.destroyed) return;
        this.destroyed = true;
        this.pending = false;
        const node = this.node;
        if (node?.isValid) {
            node.off(Button.EventType.CLICK, this.dispatch, this);
            node.off(Node.EventType.TOUCH_END, this.dispatch, this, true);
            node.off(Node.EventType.MOUSE_UP, this.dispatch, this, true);
        }
        this.node = null;
        this.button = null;
    }

    private readonly dispatch = (): void => {
        const node = this.node;
        const button = this.button;
        if (this.destroyed || this.pending || !node?.isValid || !button?.interactable) return;
        const now = Date.now();
        if (now - this.lastDispatchAt < 160) return;
        this.lastDispatchAt = now;
        this.pending = true;
        button.interactable = false;
        this.options.closeWindows();
        void Promise.resolve().then(this.options.action).catch(this.options.report).finally(() => {
            this.pending = false;
            if (!this.destroyed && node.isValid) button.interactable = true;
        });
    };
}
