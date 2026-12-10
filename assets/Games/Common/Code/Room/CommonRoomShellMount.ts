import { assetManager, Canvas, director, instantiate, Node, Prefab, UITransform, Widget } from 'cc';

const COMMON_ROOM_BUNDLE = 'games-common';
const COMMON_ROOM_PREFAB = 'Prefab/CommonRoom';
const pendingMounts = new WeakMap<Node, Promise<Node>>();
const roomPresentationHosts = new WeakSet<Node>();

let shellPrefab: Prefab | null = null;
let shellPrefabLoad: Promise<Prefab> | null = null;

/** Asset-only warmup; creates no scene, node, socket or room. */
export async function preloadCommonRoomShell(): Promise<void> {
    await loadCommonRoomShellPrefab();
}

function loadCommonRoomShellPrefab(): Promise<Prefab> {
    if (shellPrefab?.isValid) return Promise.resolve(shellPrefab);
    if (shellPrefabLoad) return shellPrefabLoad;
    const pending = new Promise<Prefab>((resolve, reject) => {
        const load = (bundle: ReturnType<typeof assetManager.getBundle>): void => {
            if (!bundle) return reject(new Error('COMMON_ROOM_BUNDLE_MISSING'));
            bundle.load(COMMON_ROOM_PREFAB, Prefab, (error, prefab) => error || !prefab
                ? reject(error ?? new Error('COMMON_ROOM_PREFAB_MISSING')) : resolve(prefab));
        };
        const bundle = assetManager.getBundle(COMMON_ROOM_BUNDLE);
        if (bundle) load(bundle);
        else assetManager.loadBundle(COMMON_ROOM_BUNDLE, (error, loaded) => error ? reject(error) : load(loaded));
    }).then(prefab => {
        shellPrefab = prefab;
        return prefab;
    }).finally(() => {
        if (shellPrefabLoad === pending) shellPrefabLoad = null;
    });
    shellPrefabLoad = pending;
    return pending;
}


/** A room-owned UI branch: the table, shell and effects share the same sibling order. */
export function createCommonRoomPresentationHost(source: Node): Node {
    const canvas = resolveActiveCanvas(source);
    if (!canvas) throw new Error('COMMON_ROOM_PARENT_INVALID');
    const host = new Node('CommonRoomPresentationHost');
    host.layer = canvas.layer;
    const size = canvas.getComponent(UITransform)!.contentSize;
    host.addComponent(UITransform).setContentSize(size.width, size.height);
    const widget = host.addComponent(Widget);
    widget.isAlignLeft = widget.isAlignRight = widget.isAlignTop = widget.isAlignBottom = true;
    widget.left = widget.right = widget.top = widget.bottom = 0;
    canvas.addChild(host);
    widget.updateAlignment();
    roomPresentationHosts.add(host);
    return host;
}

/** The only feature-facing mount point for the shared CommonRoom prefab. */
export function mountCommonRoomShell(parent: Node): Promise<Node> {
    const host = resolveCommonRoomHost(parent);
    if (!host) {
        return Promise.reject(new Error('COMMON_ROOM_PARENT_INVALID'));
    }
    const existing = host.children.find(child => child.isValid && child.name === 'CommonRoom');
    if (existing) {
        existing.active = true;
        placeShellInMiddle(host, existing);
        return Promise.resolve(existing);
    }
    const pending = pendingMounts.get(host);
    if (pending) return pending;

    const mounting = loadCommonRoomShellPrefab().then(prefab => {
        // A bundle callback may outlive the scene or the chosen Canvas.
        if (resolveCommonRoomHost(parent) !== host) throw new Error('COMMON_ROOM_PARENT_INVALID');
        const concurrent = host.children.find(child => child.isValid && child.name === 'CommonRoom');
        if (concurrent) {
            concurrent.active = true;
            placeShellInMiddle(host, concurrent);
            return concurrent;
        }
        const root = instantiate(prefab);
        try {
            host.addChild(root);
            placeShellInMiddle(host, root);
            return root;
        } catch (error) {
            if (root.isValid) root.destroy();
            throw error;
        }
    });
    pendingMounts.set(host, mounting);
    void mounting.then(() => {
        if (pendingMounts.get(host) === mounting) pendingMounts.delete(host);
    }, () => {
        if (pendingMounts.get(host) === mounting) pendingMounts.delete(host);
    });
    return mounting;
}

/** Keep public room controls above the table background but below cards/effects. */
function placeShellInMiddle(host: Node, root: Node): void {
    if (!host.isValid || !root.isValid) return;
    const children = host.children.filter(child => child.isValid && child !== root);
    const gameplayLayer = children.find(child => child.name === 'UserLayer'
        || child.name === 'OperationLayer' || child.name === 'EffectLayer'
        || child.name === 'PopupLayer' || child.name === 'ResultLayer');
    const authoritativeRoom = children.find(child => /AuthoritativeRoom$/i.test(child.name));
    const tableLayer = children.find(child => child.name === 'TableLayer');
    const backgroundLayer = children.find(child => child.name === 'BackgroundLayer');
    const indexOf = (node: Node | undefined): number => node ? children.indexOf(node) : -1;
    const gameplayIndex = indexOf(gameplayLayer);
    const tableIndex = indexOf(tableLayer);
    const backgroundIndex = indexOf(backgroundLayer);
    const authoritativeIndex = indexOf(authoritativeRoom);
    const target = gameplayIndex >= 0 ? gameplayIndex
        : authoritativeIndex >= 0 ? authoritativeIndex
        : tableIndex >= 0 ? tableIndex + 1 : backgroundIndex >= 0 ? backgroundIndex + 1 : children.length;
    // The root is intentionally never moved to the end of the Canvas. This
    // keeps CommonRoom buttons and CommonHead avatars in the middle UI band,
    // where gameplay cards/effects can render above them when required.
    root.setSiblingIndex(Math.max(0, Math.min(target, children.length)));
    const layer = host.layer;
    const apply = (node: Node): void => {
        node.layer = layer;
        for (const child of node.children) apply(child);
    };
    apply(root);
}

/**
 * Resolve a renderable, touch-enabled UI host at the point a room is entered.
 *
 * Locate the current scene's real Canvas component, not a node called Canvas.
 * The source node is also used as a lobby event bus and can legitimately be
 * inactive while a sibling Club form is shown. Its active Canvas ancestor is
 * still the correct UI host. Fall back only to an unambiguous active Canvas.
 */
export function resolveCommonRoomHost(parent: Node): Node | null {
    const canvas = resolveActiveCanvas(parent);
    if (!roomPresentationHosts.has(parent)) return canvas;
    return canvas && parent.parent === canvas && parent.isValid && parent.activeInHierarchy
        && parent.layer === canvas.layer && parent.getComponent(UITransform) ? parent : null;
}

function resolveActiveCanvas(parent: Node): Node | null {
    const scene = director.getScene();
    if (!scene?.isValid) return null;
    const isCanvas = (node: Node): boolean => node.isValid && node.activeInHierarchy
        && Boolean(node.getComponent(Canvas)?.enabledInHierarchy && node.getComponent(UITransform));

    if (parent?.isValid && parent.scene === scene) {
        for (let node: Node | null = parent; node && node !== scene; node = node.parent) {
            if (isCanvas(node)) return node;
        }
    }

    const candidates: Node[] = [];
    const visit = (root: Node): void => {
        for (const child of root.children) {
            if (!child.isValid || !child.activeInHierarchy) continue;
            if (isCanvas(child)) candidates.push(child);
            visit(child);
        }
    };
    visit(scene);
    return candidates.length === 1 ? candidates[0] : null;
}
