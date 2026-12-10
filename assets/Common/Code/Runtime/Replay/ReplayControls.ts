import { assetManager, Button, instantiate, Node, Prefab } from 'cc';
import { resolveModulePrefabAsset } from '../ui/ModulePrefabRegistry';

const BUTTONS = {
    exit: 'Btn_Return',
    play: 'Btn_Play',
    pause: 'Btn_Pause',
    stepBack: 'Btn_Back',
    stepForward: 'Btn_Forward',
    previousRound: 'Btn_Last',
    nextRound: 'Btn_Next',
} as const;

type ReplayControlAction = keyof typeof BUTTONS;
export type ReplayControlActions = Readonly<Record<ReplayControlAction, () => void>>;

export interface MountedReplayControls {
    readonly root: Node;
    setPaused(value: boolean): void;
    destroy(): void;
}

/** Shared UI only: each game adapter owns its replay frames and round transitions. */
export async function loadReplayControlsPrefab(): Promise<Prefab> {
    const route = resolveModulePrefabAsset('UIMatchReplay');
    if (!route) throw new Error('公共回放控制条未注册');
    const bundle = assetManager.getBundle(route.bundle) ?? await new Promise<import('cc').AssetManager.Bundle>((resolve, reject) => {
        assetManager.loadBundle(route.bundle, (error, loaded) => {
            if (error || !loaded) reject(error ?? new Error('战绩资源加载失败'));
            else resolve(loaded);
        });
    });
    return new Promise<Prefab>((resolve, reject) => {
        bundle.load(route.asset, Prefab, (error, loaded) => {
            if (error || !loaded) reject(error ?? new Error('回放控制条加载失败'));
            else resolve(loaded);
        });
    });
}

export function mountReplayControls(parent: Node, prefab: Prefab, actions: ReplayControlActions): MountedReplayControls {
    const root = instantiate(prefab);
    root.name = 'control';
    const nodes = new Map<ReplayControlAction, Node>();
    for (const key of Object.keys(BUTTONS) as ReplayControlAction[]) {
        const button = root.getChildByName(BUTTONS[key]);
        if (!button?.getComponent(Button)) {
            root.destroy();
            throw new Error(`回放控制条缺少按钮：${BUTTONS[key]}`);
        }
        nodes.set(key, button);
    }
    for (const [key, node] of nodes) node.on(Button.EventType.CLICK, actions[key]);
    parent.addChild(root);
    return {
        root,
        setPaused: value => {
            if (!root.isValid) return;
            nodes.get('play')!.active = value;
            nodes.get('pause')!.active = !value;
        },
        destroy: () => {
            if (!root.isValid) return;
            for (const [key, node] of nodes) {
                if (node.isValid) node.off(Button.EventType.CLICK, actions[key]);
            }
            root.destroy();
        },
    };
}
