import { BlockInputEvents, Button, Color, instantiate, Label, Layout, Node, Prefab, Sprite, UITransform } from 'cc';
import { COMMON_ASSET_BUNDLE, NUM_KEY_ASSET } from './CommonPrefabRegistry';
import { NumKeyDotBridge, NUM_KEY_DECIMAL_EVENT } from './NumKeyDotBridge';
import { UserAvatarService } from '../../UI/UserAvatarService';

const NUM_KEY_NODE = Object.freeze({
    title: 'Popup/Title',
    close: 'Popup/Btn_Close',
    confirm: 'Keypad/Btn_Confirm',
    display: 'Keypad/Display/Value',
    keys: 'Keypad/Keys',
});

export interface NumKeyCallbacks {
    close(): void;
    confirm(): void;
}

/**
 * 页面只声明值和输入约束；数字、小数点、删除与显示状态全部由公共 NumKey 维护。
 * decimalPlaces 省略或为 0 时，小数点按键不产生任何输入。
 */
export interface NumKeyDigitDisplayConfig {
    digitCount: number;
    maxDigits: number;
    value(): string;
    setValue(value: string): void;
    decimalPlaces?: number;
    /** Optional authored second field sharing the same keypad (gift recipient + quantity). */
    alternate?: NumKeyAlternateDigitDisplayConfig;
}

export interface NumKeyAlternateDigitDisplayConfig {
    readonly nodePath: string;
    readonly valuePath: string;
    readonly digitCount: number;
    readonly maxDigits: number;
    value(): string;
    setValue(value: string): void;
    readonly decimalPlaces?: number;
}

export interface NumKeyTitleConfig {
    title: string | (() => string);
}

export type NumKeyMode = 'gift-room-card' | 'gift-points' | 'invite-player' | 'other';
export interface NumKeyAvatarResource {
    readonly url: string;
    readonly headers?: Readonly<Record<string, string>>;
}
export interface NumKeyUserInfo {
    readonly displayId: string;
    readonly nickname: string;
    readonly avatar?: NumKeyAvatarResource;
}
export interface NumKeyGiftHistoryEntry {
    readonly sequence: number;
    readonly senderId: string;
    readonly recipientId: string;
    readonly quantity: number;
    readonly direction: 'IN' | 'OUT';
    readonly createdAt: string;
}
export interface NumKeyContext {
    readonly mode?: NumKeyMode;
    readonly lookupUser?: boolean;
    readonly playerIdDigits?: number;
    readonly playerIdMinDigits?: number;
    readonly resolveUser?: (publicDisplayId: string) => Promise<NumKeyUserInfo>;
    readonly loadGiftHistory?: () => Promise<readonly NumKeyGiftHistoryEntry[]>;
    readonly reportGiftHistoryError?: (error: unknown) => void;
    readonly debounceMs?: number;
}

export interface NumKeyHandle {
    node: Node;
    refreshDigits(): void;
    refreshContext(): void;
    dispose(): void;
}

/**
 * 所有数字键盘共用同一资源和输入状态机。业务页面只能读写最终值并声明约束，
 * 禁止再次维护 digit/backspace/clear/decimal 等按键分支。
 */
export class NumKeyService {
    public async open(
        parent: Node,
        loadPrefab: () => Promise<Prefab | null>,
        callbacks: NumKeyCallbacks,
        display: NumKeyDigitDisplayConfig,
        titleConfig: NumKeyTitleConfig,
        context: NumKeyContext = {},
    ): Promise<NumKeyHandle | null> {
        const prefab = await loadPrefab();
        if (!prefab || !parent.isValid) return null;
        const node = instantiate(prefab);
        parent.addChild(node);
        return this.attach(node, callbacks, display, titleConfig, true, context);
    }

    /** 业务表单本身就是 NumKey 时直接绑定，避免再实例化第二层键盘。 */
    public attach(
        node: Node,
        callbacks: NumKeyCallbacks,
        display: NumKeyDigitDisplayConfig,
        titleConfig: NumKeyTitleConfig,
        destroyOnDispose = false,
        context: NumKeyContext = {},
    ): NumKeyHandle {
        const contentRoot = this.findContentRoot(node);
        let disposed = false;
        const confirmNode = this.find(contentRoot, NUM_KEY_NODE.confirm);
        if (!confirmNode) throw new Error(`NumKey node contract is missing: ${NUM_KEY_NODE.confirm}`);
        const titleNode = this.find(contentRoot, NUM_KEY_NODE.title);
        if (!titleNode) throw new Error('NumKey title node contract is missing');
        for (const child of titleNode.children) child.active = false;
        const titleLabel = titleNode.getComponent(Label) ?? titleNode.addComponent(Label);
        titleNode.active = true;
        titleLabel.fontSize = 32;
        titleLabel.lineHeight = 40;
        titleLabel.color = new Color(63, 43, 28, 255);
        titleLabel.string = typeof titleConfig.title === 'function' ? titleConfig.title() : titleConfig.title;
        const disposers: Array<() => void> = [];
        let contextInputBlocked = false;
        let activeDisplay: NumKeyDigitDisplayConfig | NumKeyAlternateDigitDisplayConfig = display;
        const refreshDigits = this.createDigitRenderer(contentRoot, display, disposers, selected => {
            activeDisplay = selected;
        }, () => !contextInputBlocked);
        const contextController = this.attachContext(contentRoot, display, context, disposers,
            blocked => { contextInputBlocked = blocked; });
        for (let value = 0; value <= 9; value += 1) this.bind(contentRoot, `${NUM_KEY_NODE.keys}/Btn_${value}`, () => {
            if (contextInputBlocked) return;
            activeDisplay.setValue(this.appendDigit(activeDisplay.value(), value, activeDisplay)); refreshDigits(); contextController.refresh();
        }, disposers);
        this.bind(contentRoot, `${NUM_KEY_NODE.keys}/Btn_Delete`, () => {
            if (contextInputBlocked) return;
            activeDisplay.setValue(activeDisplay.value().slice(0, -1)); refreshDigits(); contextController.refresh();
        }, disposers);
        this.bind(contentRoot, NUM_KEY_NODE.close, () => { if (!contextInputBlocked) callbacks.close(); }, disposers);
        this.bind(contentRoot, NUM_KEY_NODE.confirm, () => {
            if (!contextInputBlocked && !disposed && node.isValid) callbacks.confirm();
        }, disposers);
        if ((display.decimalPlaces ?? 0) > 0 || (display.alternate?.decimalPlaces ?? 0) > 0) {
            const dotPath = `${NUM_KEY_NODE.keys}/Btn_Dot`;
            const dot = this.find(contentRoot, dotPath);
            if (!dot) throw new Error(`NumKey node contract is missing: ${dotPath}`);
            dot.getComponent(NumKeyDotBridge) ?? dot.addComponent(NumKeyDotBridge);
            const invokeDecimal = (): void => {
                if (contextInputBlocked) return;
                activeDisplay.setValue(this.appendDecimal(activeDisplay.value(), activeDisplay)); refreshDigits(); contextController.refresh();
            };
            contentRoot.on(NUM_KEY_DECIMAL_EVENT, invokeDecimal);
            disposers.push(() => { if (contentRoot.isValid) contentRoot.off(NUM_KEY_DECIMAL_EVENT, invokeDecimal); });
        }
        refreshDigits();
        contextController.refresh();
        return {
            node,
            refreshDigits,
            refreshContext: contextController.refresh,
            dispose: () => {
                if (disposed) return;
                disposed = true;
                for (const dispose of disposers.splice(0)) dispose();
                if (destroyOnDispose && node.isValid) node.destroy();
            },
        };
    }

    private attachContext(root: Node, display: NumKeyDigitDisplayConfig, context: NumKeyContext,
        disposers: Array<() => void>, setInputBlocked: (blocked: boolean) => void): { refresh(): void } {
        const mode = context.mode ?? 'other';
        const gift = mode === 'gift-room-card' || mode === 'gift-points';
        const lookupUser = context.lookupUser ?? (gift || mode === 'invite-player');
        const give = this.find(root, 'Give');
        const head = this.find(root, 'Head');
        const giftList = this.find(root, 'GiftList');
        if (give) give.active = gift;
        if (head) head.active = false;
        if (giftList) giftList.active = false;
        const giftListTransform = giftList?.getComponent(UITransform) ?? null;
        const rootTransform = root.getComponent(UITransform);
        const originalGiftListSize = giftListTransform
            ? { width: giftListTransform.contentSize.width, height: giftListTransform.contentSize.height }
            : null;
        const authoredGiftListBlocker = giftList?.getComponent(BlockInputEvents) ?? null;
        const giftListBlocker = giftList
            ? authoredGiftListBlocker ?? giftList.addComponent(BlockInputEvents) : null;
        if (giftList && giftListTransform && rootTransform) {
            giftListTransform.setContentSize(rootTransform.contentSize.width, rootTransform.contentSize.height);
            giftList.setPosition(0, 0, giftList.position.z);
        }
        let generation = 0;
        let listGeneration = 0;
        let listLoading = false;
        let timer: ReturnType<typeof setTimeout> | null = null;
        let disposed = false;
        const hideHead = (): void => { if (head?.isValid) head.active = false; };
        const renderUser = (player: NumKeyUserInfo, current: number): void => {
            if (!head?.isValid) return;
            this.label(head, 'Lb_Id', player.displayId);
            this.label(head, 'Lb_Name', player.nickname);
            head.active = true;
            const sprite = this.find(head, 'AvatarClip/Mask/Icon_Avatar')?.getComponent(Sprite) ?? null;
            if (sprite && player.avatar) void UserAvatarService.frame(Number(player.displayId), player.avatar.url,
                player.avatar.headers).then(frame => {
                    if (!disposed && current === generation && head.isValid) sprite.spriteFrame = frame;
                }).catch(() => undefined);
        };
        const refresh = (): void => {
            generation += 1;
            if (timer !== null) globalThis.clearTimeout(timer);
            timer = null;
            hideHead();
            if (!lookupUser || !context.resolveUser) return;
            const value = display.value();
            const complete = context.playerIdDigits === undefined
                ? /^[1-9]\d*$/.test(value) && value.length >= (context.playerIdMinDigits ?? 6)
                : new RegExp(`^[1-9]\\d{${Math.max(0, context.playerIdDigits - 1)}}$`).test(value);
            if (!complete) return;
            const current = generation;
            timer = globalThis.setTimeout(() => {
                timer = null;
                void context.resolveUser!(value).then(player => {
                    if (disposed || current !== generation || display.value() !== value || player.displayId !== value) return;
                    renderUser(player, current);
                }).catch(() => { if (!disposed && current === generation) hideHead(); });
            }, Math.max(0, context.debounceMs ?? 250));
        };
        if (gift && give && giftList && context.loadGiftHistory) {
            const detail = this.find(root, 'Give/Btn_GiftDetail');
            const close = this.find(root, 'GiftList/Popup/Btn_Close');
            if (!detail || !close) {
                context.reportGiftHistoryError?.(new Error('赠送明细界面节点缺失，请重新进入后重试'));
            } else {
                this.bindNode(detail, () => {
                    if (listLoading) return;
                    listLoading = true;
                    setInputBlocked(true);
                    const current = ++listGeneration;
                    void this.openGiftList(context, giftList, () => !disposed && current === listGeneration)
                        .catch((error: unknown) => {
                            if (!disposed && current === listGeneration) {
                                if (giftList.isValid) giftList.active = false;
                                setInputBlocked(false);
                                context.reportGiftHistoryError?.(error);
                            }
                        }).finally(() => {
                            if (current === listGeneration) listLoading = false;
                        });
                }, disposers);
                this.bindNode(close, () => {
                    listGeneration += 1;
                    listLoading = false;
                    setInputBlocked(false);
                    if (giftList.isValid) giftList.active = false;
                }, disposers);
            }
        }
        disposers.push(() => {
            disposed = true;
            generation += 1;
            listGeneration += 1;
            setInputBlocked(false);
            if (giftList?.isValid) giftList.active = false;
            if (timer !== null) globalThis.clearTimeout(timer);
            timer = null;
            hideHead();
            if (giftList?.isValid && giftListTransform && originalGiftListSize) {
                giftListTransform.setContentSize(originalGiftListSize.width, originalGiftListSize.height);
            }
            if (!authoredGiftListBlocker && giftListBlocker?.isValid) giftListBlocker.destroy();
        });
        return { refresh };
    }

    private async openGiftList(context: NumKeyContext, list: Node, isCurrent: () => boolean): Promise<void> {
        const content = this.find(list, 'View/Content');
        const template = this.find(list, 'View/Dome');
        if (!content || !template || !context.loadGiftHistory) {
            throw new Error('赠送明细界面节点缺失，请重新进入后重试');
        }
        list.active = true;
        const rows = await context.loadGiftHistory();
        if (!list.isValid || !list.active || !isCurrent()) return;
        const players = new Map<string, Promise<NumKeyUserInfo>>();
        const player = (displayId: string): Promise<NumKeyUserInfo> => {
            const active = players.get(displayId);
            if (active) return active;
            const requested = context.resolveUser
                ? context.resolveUser(displayId)
                : Promise.resolve({ displayId, nickname: '' });
            players.set(displayId, requested);
            return requested;
        };
        for (const child of [...content.children]) if (child.name.startsWith('GiftHistory_')) child.destroy();
        template.active = false;
        for (let index = 0; index < rows.length; index += 1) {
            const entry = rows[index];
            const [sender, recipient] = await Promise.all([
                player(entry.senderId), player(entry.recipientId),
            ]);
            if (!list.isValid || !list.active || !isCurrent()) return;
            const row = instantiate(template);
            row.name = `GiftHistory_${entry.sequence}`;
            this.giftUser(row, 'History/Sender/User', sender, isCurrent);
            this.giftUser(row, 'History/Recipient/User', recipient, isCurrent);
            this.label(row, 'History/Amount/NumAdd', entry.direction === 'IN' ? `+${entry.quantity}` : '');
            this.label(row, 'History/Amount/NumDecrease', entry.direction === 'OUT' ? `-${entry.quantity}` : '');
            this.label(row, 'History/Time', entry.createdAt);
            const first = this.find(row, 'Bg_0'), following = this.find(row, 'Bg_1');
            if (first) first.active = index === 0;
            if (following) following.active = index > 0;
            row.active = true;
            content.addChild(row);
        }
        content.getComponent(Layout)?.updateLayout();
    }

    private giftUser(root: Node, path: string, player: NumKeyUserInfo, isCurrent: () => boolean): void {
        this.label(root, `${path}/Lb_Id`, player.displayId);
        this.label(root, `${path}/Lb_Name`, player.nickname);
        const sprite = this.find(root, `${path}/Head/AvatarClip/Mask/Icon_Avatar`)?.getComponent(Sprite) ?? null;
        if (sprite && player.avatar) void UserAvatarService.frame(Number(player.displayId), player.avatar.url,
            player.avatar.headers).then(frame => {
                if (root.isValid && isCurrent()) sprite.spriteFrame = frame;
            }).catch(() => undefined);
    }

    private label(root: Node, path: string, value: string): void {
        const label = this.find(root, path)?.getComponent(Label);
        if (label) label.string = value;
    }

    private appendDigit(current: string, digit: number, display: NumKeyDigitDisplayConfig): string {
        const [integer = '', fraction] = current.split('.');
        if (fraction !== undefined) {
            if (fraction.length >= (display.decimalPlaces ?? 0)) return current;
            return `${integer}.${fraction}${digit}`;
        }
        if (integer.length >= display.digitCount) return current;
        if (integer === '0') return digit === 0 ? '0' : String(digit);
        return `${integer}${digit}`;
    }

    private appendDecimal(current: string, display: NumKeyDigitDisplayConfig): string {
        if ((display.decimalPlaces ?? 0) <= 0 || current.includes('.')) return current;
        return current ? `${current}.` : '0.';
    }

    private bind(root: Node, path: string, action: () => void, disposers: Array<() => void>): void {
        const node = this.find(root, path);
        if (!node) throw new Error(`NumKey node contract is missing: ${path}`);
        this.bindNode(node, action, disposers);
    }

    private bindNode(node: Node, action: () => void, disposers: Array<() => void>): void {
        const listener = (): void => action();
        node.on(Button.EventType.CLICK, listener);
        disposers.push(() => { if (node.isValid) node.off(Button.EventType.CLICK, listener); });
    }

    private find(root: Node, path: string): Node | null {
        let current: Node | null = root;
        for (const part of path.split('/')) current = current?.getChildByName(part) ?? null;
        return current;
    }

    /** Form hosts may wrap a shared control; resolve the authored NumKey root by structure. */
    private findContentRoot(root: Node): Node {
        if (this.isContentRoot(root)) return root;
        const pending = [...root.children];
        while (pending.length > 0) {
            const candidate = pending.shift()!;
            if (this.isContentRoot(candidate)) return candidate;
            pending.push(...candidate.children);
        }
        return root;
    }

    private isContentRoot(node: Node): boolean {
        return Boolean(this.find(node, NUM_KEY_NODE.title) && this.find(node, NUM_KEY_NODE.display));
    }

    private createDigitRenderer(root: Node, display: NumKeyDigitDisplayConfig, disposers: Array<() => void>,
        select: (display: NumKeyDigitDisplayConfig | NumKeyAlternateDigitDisplayConfig) => void,
        canFocus: () => boolean): () => void {
        if (!Number.isInteger(display.digitCount) || display.digitCount <= 0 || !Number.isInteger(display.maxDigits) || display.maxDigits <= 0) {
            throw new Error('NumKey digit display configuration is invalid');
        }
        const label = this.find(root, NUM_KEY_NODE.display)?.getComponent(Label);
        if (!label) throw new Error('NumKey number display contract is missing');
        const primaryNode = this.find(root, 'Keypad/Display');
        const alternate = display.alternate;
        const alternateNode = alternate ? this.find(root, alternate.nodePath) : null;
        const alternateLabel = alternate ? this.find(root, alternate.valuePath)?.getComponent(Label) ?? null : null;
        if (alternate && (!alternateNode || !alternateLabel || !Number.isInteger(alternate.maxDigits) || alternate.maxDigits <= 0)) {
            throw new Error('NumKey alternate display contract is invalid');
        }
        let active: NumKeyDigitDisplayConfig | NumKeyAlternateDigitDisplayConfig = display;
        const focus = (next: NumKeyDigitDisplayConfig | NumKeyAlternateDigitDisplayConfig): void => {
            active = next;
            select(next);
            const primarySprite = primaryNode?.getComponent(Sprite);
            const alternateSprite = alternateNode?.getComponent(Sprite);
            if (primarySprite) primarySprite.color = next === display ? Color.WHITE : new Color(210, 210, 210, 255);
            if (alternateSprite) alternateSprite.color = next === alternate ? Color.WHITE : new Color(210, 210, 210, 255);
        };
        if (alternate && primaryNode && alternateNode) {
            this.pointer(primaryNode, () => { if (canFocus()) focus(display); }, disposers);
            this.pointer(alternateNode, () => { if (canFocus()) focus(alternate); }, disposers);
        }
        focus(display);
        return () => {
            label.string = display.value().slice(0, display.maxDigits);
            if (alternate && alternateLabel) alternateLabel.string = alternate.value().slice(0, alternate.maxDigits);
        };
    }

    private pointer(node: Node, handler: () => void, disposers: Array<() => void>): void {
        let last = 0;
        const guarded = (): void => {
            const now = Date.now();
            if (now - last < 120) return;
            last = now;
            handler();
        };
        node.on(Node.EventType.TOUCH_END, guarded);
        node.on(Node.EventType.MOUSE_UP, guarded);
        disposers.push(() => {
            if (!node.isValid) return;
            node.off(Node.EventType.TOUCH_END, guarded);
            node.off(Node.EventType.MOUSE_UP, guarded);
        });
    }
}

/** Public bundle identity retained for legacy consumers. */
export const NUM_KEY_BUNDLE = COMMON_ASSET_BUNDLE;
export const NUM_KEY_KEY = NUM_KEY_ASSET;
