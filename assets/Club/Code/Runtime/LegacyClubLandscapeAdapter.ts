import { Mask, Node, ScrollView, Sprite, UITransform, Vec3, view, Widget } from 'cc';

const DESIGN_WIDTH = 1280;
const DESIGN_HEIGHT = 720;
const HALF_WIDTH = DESIGN_WIDTH / 2;
const HALF_HEIGHT = DESIGN_HEIGHT / 2;
const VIEWPORT_MASK_OVERSCAN = 24;
const CLUB_MAIN_BACKGROUND_OVERSCAN = 24;
const clubMainBackgroundSizes = new WeakMap<Node, { width: number; height: number }>();

interface ScreenRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

export function adaptClubMainLandscape(root: Node): void {
    normalizeClubRoot(root);
    coverClubMainBackground(root);
    updateWidgets(root);
}

function coverClubMainBackground(root: Node): void {
    const background = root.getChildByName('Bg');
    const transform = background?.getComponent(UITransform);
    const sprite = background?.getComponent(Sprite);
    if (!background || !transform || !sprite) return;

    const size = clubMainBackgroundSizes.get(background) ?? {
        width: transform.width,
        height: transform.height,
    };
    clubMainBackgroundSizes.set(background, size);
    if (size.width <= 0 || size.height <= 0) return;

    const visible = view.getVisibleSize();
    const offsetY = Math.abs(background.position.y);
    const targetWidth = Math.max(DESIGN_WIDTH, visible.width) + CLUB_MAIN_BACKGROUND_OVERSCAN * 2;
    const targetHeight = Math.max(DESIGN_HEIGHT, visible.height + offsetY * 2)
        + CLUB_MAIN_BACKGROUND_OVERSCAN * 2;
    const scale = Math.max(1, targetWidth / size.width, targetHeight / size.height);

    sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    transform.setContentSize(Math.ceil(size.width * scale), Math.ceil(size.height * scale));
    background.setPosition(0, background.position.y, background.position.z);
}

export function adaptClubModalLandscape(root: Node, viewportOverlay?: string): void {
    normalizeClubRoot(root);
    const preserveViewportMask = root.name === 'UnionNone' || root.name === 'ClubRoomJoin';
    coverLargeBackgrounds(root, preserveViewportMask);
    updateWidgets(root);
    if (preserveViewportMask) coverViewportMask(root);
    if (viewportOverlay) coverClubViewportOverlay(root, viewportOverlay);
    clampScreenButton(root, 'btn_close', 20);
    clampScreenButton(root, 'bg/btn_close', 20);
    clampScreenButton(root, 'bg/bg_create/btn_close', 20);
}

function coverViewportMask(root: Node): void {
    coverClubViewportOverlay(root, 'Mask');
}

/** Covers the visible viewport with one authored full-screen Sprite overlay/background. */
export function coverClubViewportOverlay(root: Node, path: string): void {
    const node = findNode(root, path);
    const transform = node?.getComponent(UITransform);
    const sprite = node?.getComponent(Sprite);
    if (!node || !transform || !sprite || node.getComponent(Mask) || node.getComponent(ScrollView)) return;

    const visible = view.getVisibleSize();
    const parent = root.parent?.getComponent(UITransform);
    const targetWidth = Math.max(DESIGN_WIDTH, visible.width, parent?.width ?? 0)
        + VIEWPORT_MASK_OVERSCAN * 2;
    const targetHeight = Math.max(DESIGN_HEIGHT, visible.height, parent?.height ?? 0)
        + VIEWPORT_MASK_OVERSCAN * 2;
    const worldScaleX = Math.max(0.0001, absoluteWorldScale(node, 'x'));
    const worldScaleY = Math.max(0.0001, absoluteWorldScale(node, 'y'));

    disableWidget(node);
    sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    transform.setContentSize(
        Math.ceil(targetWidth / worldScaleX),
        Math.ceil(targetHeight / worldScaleY),
    );
    node.setPosition(0, 0, node.position.z);
}

function absoluteWorldScale(node: Node, axis: 'x' | 'y'): number {
    let scale = 1;
    for (let current: Node | null = node; current; current = current.parent) {
        scale *= Math.abs(axis === 'x' ? current.scale.x : current.scale.y);
    }
    return scale;
}

export function adaptClubMemberLandscape(root: Node): void {
    normalizeClubRoot(root);
    updateWidgets(root);
    clampScreenButton(root, 'btn_close', 20);
    clampScreenButton(root, 'bottom/btn_close', 20);
}

function normalizeClubRoot(root: Node): void {
    const transform = root.getComponent(UITransform);
    if (transform) transform.setContentSize(DESIGN_WIDTH, DESIGN_HEIGHT);
    disableWidget(root);
    root.setPosition(0, 0, 0);
    root.setScale(1, 1, 1);
}

function coverLargeBackgrounds(root: Node, preserveViewportMask = false): void {
    const visit = (node: Node, depth: number): void => {
        if (depth > 2) return;
        for (const child of node.children) {
            const transform = child.getComponent(UITransform);
            const sprite = child.getComponent(Sprite);
            const isLarge = Boolean(transform)
                && transform!.width >= DESIGN_WIDTH * 0.9
                && transform!.height >= DESIGN_HEIGHT * 0.85;
            const viewportMask = preserveViewportMask && child.name === 'Mask';
            if (sprite && isLarge && looksLikeBackground(child.name) && !viewportMask) {
                sprite.sizeMode = Sprite.SizeMode.CUSTOM;
                transform!.setContentSize(DESIGN_WIDTH, DESIGN_HEIGHT);
                child.setPosition(0, 0, child.position.z);
                disableWidget(child);
            }
            visit(child, depth + 1);
        }
    };
    visit(root, 0);
}

function clampScreenButton(root: Node, path: string, padding: number): void {
    const node = findNode(root, path);
    const transform = node?.getComponent(UITransform);
    if (!node || !transform) return;
    const worldRect = transform.getBoundingBoxToWorld();
    const rootTransform = root.getComponent(UITransform);
    if (!rootTransform || !worldRect) return;
    const bottomLeft = rootTransform.convertToNodeSpaceAR(new Vec3(worldRect.x, worldRect.y, 0));
    const topRight = rootTransform.convertToNodeSpaceAR(
        new Vec3(worldRect.x + worldRect.width, worldRect.y + worldRect.height, 0),
    );
    const rect = {
        x: bottomLeft.x + HALF_WIDTH,
        y: bottomLeft.y + HALF_HEIGHT,
        width: topRight.x - bottomLeft.x,
        height: topRight.y - bottomLeft.y,
    };
    const width = Math.min(rect.width, DESIGN_WIDTH - padding * 2);
    const height = Math.min(rect.height, DESIGN_HEIGHT - padding * 2);
    setScreenRect(root, node, {
        x: clamp(rect.x, padding, DESIGN_WIDTH - padding - width),
        y: clamp(rect.y, padding, DESIGN_HEIGHT - padding - height),
        width,
        height,
    });
}

function setScreenRect(root: Node, pathOrNode: string | Node, rect: ScreenRect): void {
    const node = typeof pathOrNode === 'string' ? findNode(root, pathOrNode) : pathOrNode;
    const transform = node?.getComponent(UITransform);
    if (!node || !transform) return;
    disableWidget(node);
    transform.setContentSize(rect.width, rect.height);
    const rootTransform = root.getComponent(UITransform);
    const parentTransform = node.parent?.getComponent(UITransform);
    const rootCenter = new Vec3(
        rect.x + rect.width / 2 - HALF_WIDTH,
        rect.y + rect.height / 2 - HALF_HEIGHT,
        node.position.z,
    );
    if (rootTransform && parentTransform) {
        const worldCenter = rootTransform.convertToWorldSpaceAR(rootCenter);
        const localCenter = parentTransform.convertToNodeSpaceAR(worldCenter);
        node.setPosition(localCenter.x, localCenter.y, node.position.z);
        return;
    }
    node.setPosition(rootCenter.x, rootCenter.y, node.position.z);
}

function updateWidgets(root: Node): void {
    const visit = (node: Node): void => {
        const widget = node.getComponent(Widget);
        if (widget?.enabled) widget.updateAlignment();
        for (const child of node.children) visit(child);
    };
    visit(root);
}

function disableWidget(node: Node | null): void {
    const widget = node?.getComponent(Widget);
    if (widget) widget.enabled = false;
}

function findNode(root: Node, path: string): Node | null {
    let current: Node | null = root;
    for (const part of path.split('/')) current = current?.getChildByName(part) ?? null;
    return current;
}

function looksLikeBackground(name: string): boolean {
    return /^(bg|bj|background|beijing|di|mask|heidi|sprite|bg_bottom_popup)$/i.test(name);
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(Math.max(value, min), max);
}
