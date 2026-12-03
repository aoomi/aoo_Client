import { Label, Node, Tween, UITransform, Vec3, tween } from 'cc';
import type { LegacyForm, LegacyFormManager } from './LegacyFormManager';

interface BroadcastNotice {
    readonly id: number;
    readonly title: string;
    readonly content: string;
    readonly updatedAt: string;
}

interface BroadcastEntry {
    readonly key: string;
    readonly text: string;
}

const FORM = 'Broadcast';
const LABEL = 'Label';
const SPEED = 70;
const MIN_SECONDS = 4;

/** Owns the current authored Broadcast prefab and its notice queue. */
export class BroadcastController {
    private readonly queuedKeys = new Set<string>();
    private readonly shownKeys = new Set<string>();
    private readonly queue: BroadcastEntry[] = [];
    private active: BroadcastEntry | null = null;
    private form: LegacyForm | null = null;
    private labelOrigin: Vec3 | null = null;
    private generation = 0;
    private installed = false;

    public constructor(private readonly forms: LegacyFormManager, private readonly lobby: Node) {}

    public install(): void {
        if (this.installed) return;
        this.installed = true;
        this.forms.register(FORM, {
            zOrder: 5,
            modal: false,
            layoutPolicy: 'AUTHORED',
            lifecycle: {
                onCreate: form => {
                    const label = this.label(form);
                    if (!label) throw new Error('Broadcast.prefab requires Label');
                    this.labelOrigin = label.node.position.clone();
                },
                onShow: (form, value) => this.show(form, value),
                onClose: form => this.resetVisual(form),
                onDestroy: form => this.resetVisual(form),
            },
        });
        this.lobby.on('legacy-notices-updated', this.accept, this);
    }

    public destroy(): void {
        if (!this.installed) return;
        this.installed = false;
        this.generation += 1;
        if (this.lobby.isValid) this.lobby.off('legacy-notices-updated', this.accept, this);
        this.stopTween();
        this.queue.length = 0;
        this.queuedKeys.clear();
        this.shownKeys.clear();
        this.active = null;
        this.form = null;
        this.forms.close(FORM);
    }

    private readonly accept = (value: unknown): void => {
        if (!this.installed || !value || typeof value !== 'object') return;
        const items = (value as { items?: unknown }).items;
        if (!Array.isArray(items)) return;
        for (const item of items) {
            const entry = this.entry(item);
            if (!entry || entry.key === this.active?.key || this.queuedKeys.has(entry.key)
                || this.shownKeys.has(entry.key)) continue;
            this.queue.push(entry);
            this.queuedKeys.add(entry.key);
        }
        this.pump();
    };

    private entry(value: unknown): BroadcastEntry | null {
        if (!value || typeof value !== 'object') return null;
        const notice = value as Partial<BroadcastNotice>;
        if (!Number.isSafeInteger(notice.id) || Number(notice.id) <= 0
            || typeof notice.updatedAt !== 'string') return null;
        const title = typeof notice.title === 'string' ? notice.title.trim() : '';
        const content = typeof notice.content === 'string' ? notice.content.trim() : '';
        const text = [title, content].filter(Boolean).join('  ');
        if (!text) return null;
        return { key: `${notice.id}:${notice.updatedAt}`, text };
    }

    private pump(): void {
        if (!this.installed || this.active || this.queue.length === 0) return;
        const entry = this.queue.shift()!;
        this.queuedKeys.delete(entry.key);
        this.active = entry;
        const generation = ++this.generation;
        void this.forms.show(FORM, entry).then(form => {
            if (!form || !this.installed || generation !== this.generation || this.active?.key !== entry.key) return;
            this.form = form;
        }).catch(() => {
            if (generation === this.generation) this.finish(entry, false);
        });
    }

    private show(form: LegacyForm, value: unknown): void {
        const entry = value as BroadcastEntry | undefined;
        if (!entry || entry.key !== this.active?.key || typeof entry.text !== 'string') {
            this.forms.close(FORM);
            return;
        }
        this.form = form;
        const label = this.label(form);
        const rootTransform = form.node.getComponent(UITransform);
        const labelTransform = label?.node.getComponent(UITransform);
        if (!label || !rootTransform || !labelTransform) {
            this.finish(entry, false);
            return;
        }
        Tween.stopAllByTarget(label.node);
        label.string = entry.text;
        const origin = this.labelOrigin ?? label.node.position.clone();
        label.node.setPosition(origin);
        const estimatedWidth = Math.max(labelTransform.contentSize.width, entry.text.length * label.fontSize);
        const endX = -rootTransform.contentSize.width / 2 - estimatedWidth;
        const seconds = Math.max(MIN_SECONDS, (origin.x - endX) / SPEED);
        const generation = this.generation;
        tween(label.node)
            .to(seconds, { position: new Vec3(endX, origin.y, origin.z) })
            .call(() => {
                if (generation === this.generation && this.active?.key === entry.key) this.finish(entry, true);
            })
            .start();
    }

    private finish(entry: BroadcastEntry, shown: boolean): void {
        if (this.active?.key !== entry.key) return;
        this.generation += 1;
        this.stopTween();
        if (shown) {
            this.shownKeys.add(entry.key);
            if (this.shownKeys.size > 256) this.shownKeys.delete(this.shownKeys.values().next().value!);
        }
        this.active = null;
        this.form = null;
        this.forms.close(FORM);
        this.pump();
    }

    private resetVisual(form: LegacyForm): void {
        const label = this.label(form);
        if (!label) return;
        Tween.stopAllByTarget(label.node);
        label.string = '';
        if (this.labelOrigin) label.node.setPosition(this.labelOrigin);
    }

    private stopTween(): void {
        const label = this.form ? this.label(this.form) : null;
        if (label?.node.isValid) Tween.stopAllByTarget(label.node);
    }

    private label(form: LegacyForm): Label | null {
        return form.find(LABEL)?.getComponent(Label) ?? null;
    }
}
