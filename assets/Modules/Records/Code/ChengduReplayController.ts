import { assetManager, Canvas, director, Director, game, instantiate, isValid, Label, Layout, Node, Prefab, SpriteAtlas, UITransform, Vec3, Widget, sp, view as engineView } from 'cc';
import type { Asset, Constructor } from 'cc';
import { Chengdu1001RoomView, type Chengdu1001RoomSnapshot } from '../../../Games/Mahjong/Chengdu1001/Code/Chengdu1001RoomView';
import { Chengdu1001TileArt } from '../../../Games/Mahjong/Chengdu1001/Code/Chengdu1001TileArt';
import { archivePayload, readArchive, replayKind, type ArchiveChunk, type ReplayTarget } from '../../../Common/Code/Runtime/Replay/ReplayArchive';
import { loadReplayControlsPrefab, mountReplayControls, type MountedReplayControls } from '../../../Common/Code/Runtime/Replay/ReplayControls';
import { primeReplayAudio, ReplayAudio } from '../../../Common/Code/Runtime/Replay/ReplayAudio';
import { chengduReplaySoundCues } from './ReplaySoundCues';
import type { ReplayGateway } from '../../../Common/Code/Runtime/Replay/ReplayGateway';
import type { LegacyForm, LegacyFormManager } from '../../../Common/Code/Runtime/ui/LegacyFormManager';
import { COMMON_ASSET_BUNDLE, COMMON_HEAD_ASSET } from '../../../Common/Code/Runtime/ui/CommonPrefabRegistry';
import { CommonHeadController } from '../../../Common/Code/UI/CommonHeadController';

const FORM = 'mahjong/AuthoritativeReplay';
// Both the native table and its opaque background are authored at 1280×720.
const TABLE_WIDTH = 1280;
const TABLE_HEIGHT = 720;
const BUNDLE = 'games-mahjong';
const FALLBACK_INTERVAL_MS = 900;
const LOAD_TIMEOUT_MS = 15_000;
const SEAT_SLOTS: Record<number, number[]> = { 2: [0, 2], 3: [0, 1, 3], 4: [0, 1, 2, 3] };
const HEAD_POS = [[-550, -145], [550, 100], [360, 276], [-550, 100]];
const noAction = async (): Promise<void> => {};
type Frame = { snapshot: Chengdu1001RoomSnapshot; at?: number; audio?: readonly string[] };

export function chengduArchiveFrames(chunk: ArchiveChunk, target: ReplayTarget): Frame[] {
    const frames: Frame[] = [];
    let previous = -1;
    for (const event of chunk.events ?? []) {
        const data = archivePayload(event);
        if (!data?.seats || typeof data.seats !== 'object' || Array.isArray(data.seats) || !data.phase) continue;
        if (replayKind(data.gameCode, data.family, event.playVersion) !== 'chengdu1001'
            || String(data.roomId) !== target.roomId || Number(data.roundNo) !== Number(target.setId) + 1) continue;
        const sequence = Number(event.sequence);
        if (!Number.isSafeInteger(sequence) || sequence < previous) throw new Error('回放事件顺序无效');
        if (sequence === previous) continue;
        previous = sequence;
        const base = data as unknown as Chengdu1001RoomSnapshot;
        const hands = chunk.completedRoundHands?.[String(sequence)];
        const seats = hands ? Object.fromEntries(Object.entries(base.seats).map(([id, seat]) => {
            const cards = hands[id];
            return [id, Array.isArray(cards) && Number(seat.cardCount) === cards.length
                ? { ...seat, cards } : seat];
        })) : base.seats;
        const snapshot = seats === base.seats ? base : { ...base, seats };
        if (!Array.isArray(snapshot.winners) || !Object.keys(snapshot.seats).length) continue;
        const at = Number(data.occurredAtEpochMillis ?? data.serverEpochMillis ?? event.recordedAtEpochMillis);
        const before = frames.at(-1)?.snapshot;
        frames.push({ snapshot, at: Number.isFinite(at) && at > 0 ? at : undefined,
            audio: before ? chengduReplaySoundCues(before, snapshot) : undefined });
    }
    return frames;
}

export async function loadChengduTileAssets(): Promise<{ atlas: SpriteAtlas; art?: Chengdu1001TileArt }> {
    const atlas = await loadAsset(BUNDLE, 'Common/Atlas/CDXZ_JDZ2D/mjAtlas', SpriteAtlas);
    const prefix = 'Chengdu1001/Reference/NewClient/Atlas/';
    const art = await Promise.all(['3D_MJBG_0Trends', '3D_MJPZTrends'].map(name => loadAsset(BUNDLE, prefix + name, SpriteAtlas)))
        .then(([bg, marks]) => new Chengdu1001TileArt(bg, marks), () => undefined);
    return { atlas, art };
}

async function loadAsset<T extends Asset>(name: string, path: string,
    type: Constructor<T>): Promise<T> {
    const bundle = assetManager.getBundle(name) ?? await new Promise<import('cc').AssetManager.Bundle>((resolve, reject) =>
        assetManager.loadBundle(name, (err, loaded) => err || !loaded ? reject(err) : resolve(loaded)));
    return new Promise<T>((resolve, reject) => bundle.load<T>(path, type, null,
        (err, loaded) => err || !loaded ? reject(err ?? new Error('资源缺失: ' + path)) : resolve(loaded)));
}

export class ChengduReplayController {
    private generation = 0;
    private target: ReplayTarget | null = null;
    private controls: MountedReplayControls | null = null;
    private host: Node | null = null;
    private releaseUnderlay: (() => void) | null = null;
    private releaseViewport: (() => void) | null = null;
    private syncViewport: (() => void) | null = null;
    private loadTimeout: ReturnType<typeof globalThis.setTimeout> | null = null;
    private view: Chengdu1001RoomView | null = null;
    private audio: ReplayAudio | null = null;
    private frames: Frame[] = [];
    private step = 0;
    private player = 0;
    private timer: ReturnType<typeof globalThis.setTimeout> | null = null;
    private deadline = 0;
    private delayLeft = 0;
    private paused = true;
    private headPrefab: Prefab | null = null;
    private readonly heads = new Map<number, CommonHeadController>();
    private status: Label | null = null;
    private header: Label | null = null;
    private timelineNotice = '';
    private currentOpen = false;
    public constructor(private readonly forms: LegacyFormManager, private readonly api: ReplayGateway,
        private readonly playerId: string, private readonly reportError: (failure: unknown) => void) {}

    public install(): void {
        this.forms.register(FORM, { zOrder: 20, modal: true, layoutPolicy: 'AUTHORED', lifecycle: {
            onCreate: form => {
                for (const child of form.node.children) child.active = false;
                const widget = form.node.getComponent(Widget); if (widget) widget.enabled = false;
                form.node.setPosition(0, 0, 0);
                form.node.setScale(1, 1, 1);
                form.node.getComponent(UITransform)?.setAnchorPoint(0.5, 0.5);
            },
            onShow: (form, target, first) => { this.currentOpen = true; void this.load(form, target as ReplayTarget, first as ArchiveChunk | undefined); },
            onClose: () => this.close(), onDestroy: () => this.close(),
        }});
    }

    public async open(target: ReplayTarget, first?: ArchiveChunk): Promise<void> {
        if (!await this.forms.show(FORM, target, first)) throw new Error('麻将回放界面加载失败');
    }

    private close(): void {
        this.currentOpen = false; this.reset();
    }

    private reset(): void {
        ++this.generation;
        this.pause();
        this.audio?.destroy(); this.audio = null;
        this.view?.destroy(); this.view = null;
        this.controls?.destroy(); this.controls = null;
        this.clearLoadTimeout();
        this.releaseViewport?.(); this.releaseViewport = this.syncViewport = null;
        this.releaseUnderlay?.(); this.releaseUnderlay = null;
        this.host?.removeFromParent(); this.host?.destroy(); this.host = null;
        this.heads.clear(); this.frames = []; this.step = 0; this.delayLeft = 0;
        this.status = this.header = null;
    }

    private async load(form: LegacyForm, target: ReplayTarget, first?: ArchiveChunk): Promise<void> {
        this.reset();
        const gen = this.generation;
        const valid = (): boolean => gen === this.generation && this.currentOpen && form.isShown();
        this.target = target;
        try {
            const host = this.host = new Node('ChengduReplayViewportStage');
            host.layer = form.node.layer;
            const stage = host.addComponent(UITransform);
            stage.setAnchorPoint(0.5, 0.5);
            stage.setContentSize(TABLE_WIDTH, TABLE_HEIGHT);
            form.node.addChild(host);
            this.header = this.caption(host, 'ReplayRoom', 331, '正在读取麻将回放…');
            this.bindViewport(form, host);
            this.loadTimeout = globalThis.setTimeout(() => {
                if (valid()) this.failOpen(new Error('麻将回放加载超时，请重试'));
            }, LOAD_TIMEOUT_MS);
            const prefab = await loadReplayControlsPrefab();
            if (!valid()) return;
            const controlsHost = new Node('ReplayControlsHost'); controlsHost.layer = host.layer;
            controlsHost.addComponent(UITransform).setContentSize(TABLE_WIDTH, TABLE_HEIGHT);
            host.addChild(controlsHost);
            this.controls = mountReplayControls(controlsHost, prefab, {
                exit: () => this.forms.close(FORM),
                play: () => { primeReplayAudio(); this.resume(); }, pause: () => this.pause(),
                stepBack: () => this.advance(-1, false), stepForward: () => this.advance(1, false),
                previousRound: () => { void this.shift(form, -1); },
                nextRound: () => { void this.shift(form, 1); },
            });
            this.controls.setPaused(true);
            this.centerReplayControlStrip(this.controls.root);
            const archived = await readArchive(this.api, target, first);
            if (!valid()) return;
            const frames = chengduArchiveFrames(archived, target);
            if (!frames.length) throw new Error('本小局没有可读取的麻将回放');
            const [board, tiles, heads, actionSpines] = await Promise.all([
                loadAsset(BUNDLE, 'Common/Prefab/MJ_CommonRoom_2D', Prefab),
                loadChengduTileAssets(),
                loadAsset(COMMON_ASSET_BUNDLE, COMMON_HEAD_ASSET, Prefab).catch(() => null),
                this.loadSpines(),
            ]);
            if (!valid()) return;
            this.headPrefab = heads;
            const candidate = Object.values(frames[0].snapshot.seats).find(seat => seat.cards?.some(tile => tile > 0));
            const current = Object.values(frames[0].snapshot.seats).find(seat => String(seat.playerId) === this.playerId);
            this.player = Number(archived.perspectivePlayerId || current?.playerId || candidate?.playerId || 0);
            this.frames = frames;
            this.audio = new ReplayAudio(host, BUNDLE);
            this.prefetchAudio();
            const view = this.view = new Chengdu1001RoomView({
                draw: noAction, discard: noAction, hu: noAction, pass: noAction, peng: noAction, gang: noAction,
                exchange: noAction, dingque: noAction, refresh: noAction,
            }, board, tiles.atlas, actionSpines, tiles.art, true);
            view.mount(host);
            this.pinReplayTable(view.root);
            this.syncViewport?.();
            this.header.node.setSiblingIndex(host.children.length - 1);
            controlsHost.setSiblingIndex(host.children.length - 1);
            this.status = this.caption(controlsHost, 'ReplayProgress', -215, '');
            this.timelineNotice = frames.some(frame => frame.at === undefined) ? ' · 部分时间为估算' : '';
            this.paint(false);
            // Do not obscure the existing results until the table and its
            // exit button are ready. No full-canvas drawing node to cover them.
            this.clearLoadTimeout();
            this.releaseUnderlay = this.forms.hideUnderlayFor(form);
            this.resume();
        } catch (failure: unknown) {
            if (valid()) this.failOpen(failure);
        }
    }

    private centerReplayControlStrip(control: Node): void {
        const authoredLayout = control.getComponent(Layout);
        const gap = authoredLayout?.spacingX ?? 50;
        // MatchReplay is built as a left-to-right Layout in a 300-unit root.
        // If left active it reapplies its left-anchored flow on the next draw
        // and whenever the visible Play/Pause sprite changes.
        if (authoredLayout) {
            authoredLayout.enabled = false;
            authoredLayout.destroy();
        }
        const controlWidget = control.getComponent(Widget);
        if (controlWidget) controlWidget.enabled = false;
        control.getComponent(UITransform)?.setAnchorPoint(0.5, 0.5);
        control.setPosition(0, -171, 0);
        control.setScale(0.78, 0.78, 1);

        // Preserve the visible prefab order and its spacing. The two play
        // states reserve one max-width slot and share its visible midpoint.
        const names = [['Btn_Last'], ['Btn_Back'], ['Btn_Play', 'Btn_Pause'],
            ['Btn_Forward'], ['Btn_Return'], ['Btn_Next']];
        const slots = names.map(variants => {
            const buttons = variants.map(name => {
                const node = control.getChildByName(name);
                const transform = node?.getComponent(UITransform);
                if (!node || !transform) throw new Error('麻将回放按钮缺少显示尺寸：' + name);
                const widget = node.getComponent(Widget);
                if (widget) widget.enabled = false;
                const width = transform.contentSize.width * Math.abs(node.scale.x);
                return { node, width, anchor: transform.anchorX };
            });
            return { buttons, width: Math.max(...buttons.map(button => button.width)) };
        });
        const width = slots.reduce((sum, slot) => sum + slot.width, (slots.length - 1) * gap);
        let left = -width * 0.5;
        for (const slot of slots) {
            const center = left + slot.width * 0.5;
            for (const button of slot.buttons) {
                button.node.setPosition(center + (button.anchor - 0.5) * button.width, 0, button.node.position.z);
            }
            left += slot.width + gap;
        }
    }

    private pinReplayTable(root: Node): void {
        const table = root.getChildByName('MJ_CommonRoom_2D');
        const backdrop = table?.getChildByName('BG');
        if (!table || !backdrop) throw new Error('麻将回放桌面缺少原生牌桌');
        // These are replay-only instances. Live widgets must never re-anchor the
        // native board independently of the stage where the controls are mounted.
        for (const node of [root, table, backdrop]) {
            const widget = node.getComponent(Widget);
            if (widget) {
                widget.enabled = false;
                widget.destroy();
            }
            const transform = node.getComponent(UITransform);
            transform?.setAnchorPoint(0.5, 0.5);
            transform?.setContentSize(TABLE_WIDTH, TABLE_HEIGHT);
            node.setPosition(0, 0, node.position.z);
            node.setScale(1, 1, 1);
        }
    }

    private bindViewport(form: LegacyForm, host: Node): void {
        const parent = form.node.parent;
        let canvas: Canvas | null = null;
        for (let node: Node | null = parent; node && !canvas; node = node.parent) canvas = node.getComponent(Canvas);
        const camera = canvas?.cameraComponent;
        const parentTransform = (canvas?.node ?? parent)?.getComponent(UITransform);
        const formTransform = form.node.getComponent(UITransform);
        const sync = (): void => {
            if (!isValid(host, true) || !isValid(form.node, true)
                || !isValid(parentTransform, true) || !isValid(formTransform, true)) return;

            const size = parentTransform.contentSize;
            if (!size || size.width <= 0 || size.height <= 0) return;
            const local = (x: number, y: number): Vec3 =>
                formTransform.convertToNodeSpaceAR(parentTransform.convertToWorldSpaceAR(new Vec3(x, y, 0)));
            const normX = parentTransform.anchorX, normY = parentTransform.anchorY;
            let lower = local(-size.width * normX, -size.height * normY);
            let upper = local(size.width * (1 - normX), size.height * (1 - normY));
            let pixelWidth = size.width, pixelHeight = size.height;
            const render = camera?.camera;
            if (camera && render && isValid(camera, true) && render.width > 0 && render.height > 0) {
                const { x, y, width, height } = camera.rect;
                // Camera projection size can lag behind the actual preview
                // framebuffer, especially when switching preview-device modes.
                const surface = render.window;
                const rotated = (render.surfaceTransform % 2) !== 0;
                const surfaceWidth = (rotated ? surface?.height : surface?.width) || render.width;
                const surfaceHeight = (rotated ? surface?.width : surface?.height) || render.height;
                const left = x * surfaceWidth, bottom = y * surfaceHeight;
                const right = (x + width) * surfaceWidth, top = (y + height) * surfaceHeight;
                const depth = camera.worldToScreen(form.node.worldPosition, new Vec3()).z;
                const project = (px: number, py: number): Vec3 =>
                    formTransform.convertToNodeSpaceAR(camera.screenToWorld(new Vec3(px, py, depth), new Vec3()));
                const a = project(left, bottom), b = project(right, top);
                if (right > left && top > bottom && Number.isFinite(a.x + a.y + b.x + b.y)
                    && Math.abs(a.x - b.x) > 0 && Math.abs(a.y - b.y) > 0) {
                    lower = a; upper = b;
                    pixelWidth = right - left; pixelHeight = top - bottom;
                }
            }

            // Only the stage is fitted, in the form's local space. This avoids
            // adding the form origin/widget offset to an already-centered board.
            // Convert the single pixel scale back through both axes so a host
            // with an inherited scale still produces a physical 16:9 board.
            const fitted = Math.min(pixelWidth / TABLE_WIDTH, pixelHeight / TABLE_HEIGHT);
            host.setPosition((lower.x + upper.x) * 0.5, (lower.y + upper.y) * 0.5, 0);
            host.setScale(fitted * Math.abs(upper.x - lower.x) / pixelWidth,
                fitted * Math.abs(upper.y - lower.y) / pixelHeight, 1);
        };
        let queued = false;
        const afterDraw = (): void => { queued = false; sync(); };
        const resync = (): void => {
            if (queued) return;
            queued = true;
            // Cocos finalizes the preview camera and Canvas/widget bounds during
            // draw. Run again after the native board is mounted as well as on resize.
            director.once(Director.EVENT_AFTER_DRAW, afterDraw);
        };
        this.syncViewport = () => { sync(); resync(); };
        parentTransform?.node.on(Node.EventType.SIZE_CHANGED, resync);
        camera?.node.on(Node.EventType.TRANSFORM_CHANGED, resync);
        engineView.on('canvas-resize', resync);
        engineView.on('design-resolution-changed', resync);
        const observer = game.canvas && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resync) : null;
        if (observer && game.canvas) observer.observe(game.canvas);
        this.releaseViewport = () => {
            if (parentTransform && isValid(parentTransform, true)) parentTransform.node.off(Node.EventType.SIZE_CHANGED, resync);
            if (camera && isValid(camera, true)) camera.node.off(Node.EventType.TRANSFORM_CHANGED, resync);
            engineView.off('canvas-resize', resync);
            engineView.off('design-resolution-changed', resync);
            director.off(Director.EVENT_AFTER_DRAW, afterDraw);
            observer?.disconnect();
        };
        this.syncViewport();
    }

    private clearLoadTimeout(): void {
        if (this.loadTimeout === null) return;
        globalThis.clearTimeout(this.loadTimeout);
        this.loadTimeout = null;
    }

    private failOpen(failure: unknown): void {
        this.forms.close(FORM);
        this.reportError(failure instanceof Error ? failure : new Error('麻将回放加载失败，请重试'));
    }

    private async loadSpines(): Promise<ReadonlyMap<string, sp.SkeletonData>> {
        const paths = { peng: 'peng/peng', gang: 'gang/gang', zimo: 'zimo/zimo',
            diaopao: 'diaopao/diaopao', guafeng: 'guafeng/guafeng', exchange: 'huanpai/mj_game_effect_updown_ani' };
        const pairs = await Promise.all(Object.entries(paths).map(async ([name, path]) => {
            try { return [name, await loadAsset(BUNDLE, 'Chengdu1001/Reference/NewClient/Spine/Actions/' + path, sp.SkeletonData)] as const; }
            catch { return null; }
        }));
        return new Map(pairs.filter((pair): pair is NonNullable<typeof pair> => pair !== null));
    }

    private caption(parent: Node, name: string, y: number, text: string): Label {
        const node = new Node(name); node.layer = parent.layer;
        node.addComponent(UITransform).setContentSize(1200, 40); node.setPosition(0, y, 0);
        const label = node.addComponent(Label); label.fontSize = 25; label.lineHeight = 30;
        label.horizontalAlign = Label.HorizontalAlign.CENTER; label.string = text;
        parent.addChild(node); return label;
    }

    private paint(animate: boolean): void {
        const snapshot = this.frames[this.step]?.snapshot;
        if (!snapshot || !this.view || !this.status || !this.header) return;
        this.view.render(snapshot, this.player, animate);
        this.paintHeads(snapshot);
        this.header.string = `麻将回放   房号:${snapshot.roomId}   局数:${snapshot.roundNo}/${snapshot.totalRounds}`;
        this.status.string = `${this.step + 1}/${this.frames.length}${this.timelineNotice}`;
        const here = this.frames[this.step].at, next = this.frames[this.step + 1]?.at;
        this.delayLeft = here !== undefined && next !== undefined ? Math.max(0, next - here) : FALLBACK_INTERVAL_MS;
    }

    private paintHeads(snapshot: Chengdu1001RoomSnapshot): void {
        if (!this.headPrefab || !this.view) return;
        const ids = Object.keys(snapshot.seats).map(Number).sort((a, b) => a - b);
        const local = ids.findIndex(id => Number(snapshot.seats[id].playerId) === this.player);
        const physical = SEAT_SLOTS[ids.length];
        if (!physical) return;
        for (const head of this.heads.values()) head.node.active = false;
        for (let offset = 0; offset < ids.length; offset += 1) {
            const seat = ids[(Math.max(0, local) + offset) % ids.length];
            const player = snapshot.seats[seat];
            let head = this.heads.get(seat);
            if (!head) {
                const node = instantiate(this.headPrefab);
                head = node.getComponent(CommonHeadController) ?? node.addComponent(CommonHeadController);
                this.view.root.addChild(node);
                this.heads.set(seat, head);
            }
            head.node.active = true;
            const [x, y] = HEAD_POS[physical[offset]];
            head.node.setPosition(x, y, 0);
            const score = snapshot.totalScore?.[String(player.playerId)];
            head.renderPublicSeat({ occupied: true, playerId: Number(player.playerId), avatarUrl: player.avatarUrl,
                displayName: player.displayName || `玩家${player.playerId}`,
                score: score === undefined ? '' : score / (snapshot.scoreScale === 100 ? 100 : 1) });
        }
    }

    private prefetchAudio(): void {
        this.audio?.prefetch(this.frames.slice(this.step + 1, this.step + 9).flatMap(frame => frame.audio ?? []));
    }

    private pause(cancelAudio = true): void {
        if (cancelAudio) this.audio?.cancel();
        if (this.timer !== null) {
            this.delayLeft = Math.max(0, this.deadline - performance.now());
            globalThis.clearTimeout(this.timer); this.timer = null;
        }
        this.paused = true; this.controls?.setPaused(true);
    }

    private resume(): void {
        if (!this.frames.length || !this.paused) return;
        if (this.step === this.frames.length - 1) {
            if (this.frames.length === 1) return;
            this.audio?.cancel();
            this.step = 0; this.paint(false);
        }
        this.prefetchAudio();
        this.paused = false; this.controls?.setPaused(false); this.schedule();
    }

    private schedule(): void {
        if (this.paused || this.timer !== null) return;
        if (this.step + 1 >= this.frames.length) { this.pause(false); return; }
        this.deadline = performance.now() + this.delayLeft;
        this.timer = globalThis.setTimeout(() => {
            this.timer = null;
            if (this.paused) return;
            const remaining = this.deadline - performance.now();
            if (remaining > 2) { this.delayLeft = remaining; this.schedule(); return; }
            this.advance(1, true);
        }, Math.min(2_147_483_647, Math.ceil(this.delayLeft)));
    }

    private advance(delta: -1 | 1, autoplay: boolean): void {
        if (!this.frames.length) return;
        if (!autoplay) this.pause();
        const next = this.step + delta;
        if (next >= 0 && next < this.frames.length) {
            this.step = next; this.paint(delta === 1 && autoplay);
            if (autoplay) this.audio?.play(this.frames[next].audio ?? []);
            this.prefetchAudio();
        }
        if (autoplay) this.schedule();
    }

    private async shift(form: LegacyForm, delta: -1 | 1): Promise<void> {
        if (!this.target || !this.frames.length) return;
        const setId = Number(this.target.setId) + delta;
        if (setId < 0 || setId >= this.frames[0].snapshot.totalRounds) return;
        const target = { roomId: this.target.roomId, setId: String(setId) };
        const gen = this.generation;
        this.pause();
        try {
            const first = await this.api.chunks(target.roomId, target.setId, 0, 100) as ArchiveChunk;
            if (!chengduArchiveFrames(first, target).length) throw new Error('这一局没有可播放的麻将回放');
            if (gen === this.generation && this.currentOpen) await this.load(form, target, first);
        } catch {
            if (gen === this.generation && this.currentOpen) void this.forms.show('UIMessage_Drift', null, null, '这一局没有可播放的麻将回放');
        }
    }
}
