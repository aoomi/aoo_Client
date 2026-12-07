import { ScrollView, UITransform } from 'cc';

/** Prefetches the next 20-row page while the final viewport is still visible. */
export class InfiniteScrollTrigger {
    public static bind(view: ScrollView, loadNext: () => void | Promise<void>): () => void {
        let armed = true;
        const check = (): void => {
            const maximum = view.getMaxScrollOffset().y;
            const current = view.getScrollOffset().y;
            const viewport = view.node.getComponent(UITransform)?.height ?? 0;
            const threshold = Math.max(1, viewport);
            const remaining = Math.max(0, maximum - current);
            if (remaining > threshold) { armed = true; return; }
            if (!armed) return;
            armed = false;
            void loadNext();
        };
        view.node.on(ScrollView.EventType.SCROLLING, check);
        view.node.on(ScrollView.EventType.SCROLL_TO_BOTTOM, check);
        return () => {
            if (!view.node.isValid) return;
            view.node.off(ScrollView.EventType.SCROLLING, check);
            view.node.off(ScrollView.EventType.SCROLL_TO_BOTTOM, check);
        };
    }
}
