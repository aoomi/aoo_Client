export interface InfinitePage<T, C = unknown> {
    readonly items: readonly T[];
    readonly nextCursor?: C;
    readonly done?: boolean;
}

export type InfinitePageLoader<T, C = unknown> = (cursor: C | undefined, limit: number) => Promise<InfinitePage<T, C>>;

/**
 * Shared paging owner for vertically scrolling lists. It preloads exactly one
 * 20-row page, starts the next page before the user reaches the end, and makes
 * reset/dispose stale-safe. Rendering remains owned by VirtualList or the
 * screen-specific adapter.
 */
export class InfinitePagedList<T, C = unknown> {
    public static readonly PAGE_SIZE = 20;
    public static readonly PREFETCH_REMAINING = 5;

    private values: T[] = [];
    private cursor: C | undefined;
    private done = false;
    private pending: Promise<boolean> | null = null;
    private generation = 0;
    private disposed = false;

    public constructor(
        private readonly loadPage: InfinitePageLoader<T, C>,
        private readonly render: (values: readonly T[]) => void,
    ) {}

    public snapshot(): readonly T[] { return this.values; }

    public async reset(): Promise<boolean> {
        if (this.disposed) return false;
        this.generation += 1;
        this.pending = null;
        this.values = [];
        this.cursor = undefined;
        this.done = false;
        this.render(this.values);
        return await this.loadNext(this.generation);
    }

    /** Call from SCROLLING with the last currently visible item index. */
    public onVisibleRange(lastVisibleIndex: number): void {
        if (this.disposed || this.done || this.pending || this.values.length === 0) return;
        if (lastVisibleIndex < this.values.length - InfinitePagedList.PREFETCH_REMAINING) return;
        void this.loadNext(this.generation);
    }

    public async retry(): Promise<boolean> {
        if (this.disposed || this.done) return false;
        return await this.loadNext(this.generation);
    }

    public dispose(): void {
        this.disposed = true;
        this.generation += 1;
        this.pending = null;
        this.values = [];
    }

    private loadNext(generation: number): Promise<boolean> {
        if (this.disposed || this.done || generation !== this.generation) return Promise.resolve(false);
        if (this.pending) return this.pending;
        const cursor = this.cursor;
        const request = this.loadPage(cursor, InfinitePagedList.PAGE_SIZE).then(page => {
            if (this.disposed || generation !== this.generation || this.pending !== request) return false;
            const items = Array.isArray(page.items) ? [...page.items] : [];
            this.values = [...this.values, ...items];
            this.cursor = page.nextCursor;
            this.done = page.done === true || items.length < InfinitePagedList.PAGE_SIZE || page.nextCursor === undefined;
            this.render(this.values);
            return true;
        }).finally(() => {
            if (this.pending === request) this.pending = null;
        });
        this.pending = request;
        return request;
    }
}
