export interface SequentialPage<T> {
    items: readonly T[];
    done: boolean;
}

export interface SequentialPageBufferResult<T> {
    items: T[];
    lastPage: number;
    reachedEnd: boolean;
}

/** Loads pages strictly one after another until the visible buffer has enough rows or the server ends. */
export async function loadSequentialPageBuffer<T>(
    startPage: number,
    minimumRows: number,
    fetchPage: (page: number) => Promise<SequentialPage<T>>,
    keyOf: (item: T) => string,
    maximumPages = 50,
): Promise<SequentialPageBufferResult<T>> {
    const items: T[] = [];
    const seen = new Set<string>();
    let page = Math.max(1, Math.trunc(startPage));
    let lastPage = page - 1;
    let reachedEnd = false;
    let loadedPages = 0;
    while (items.length < Math.max(1, Math.trunc(minimumRows)) && !reachedEnd) {
        if (loadedPages >= Math.max(1, Math.trunc(maximumPages))) {
            throw new Error('分页响应超过安全页数，已停止继续加载');
        }
        const result = await fetchPage(page);
        loadedPages += 1;
        lastPage = page;
        const before = items.length;
        for (const item of result.items) {
            const key = keyOf(item);
            if (seen.has(key)) continue;
            seen.add(key);
            items.push(item);
        }
        reachedEnd = result.done;
        if (!reachedEnd && result.items.length > 0 && items.length === before) {
            throw new Error('分页响应没有新数据，已停止继续加载');
        }
        if (!reachedEnd && result.items.length === 0) reachedEnd = true;
        page += 1;
    }
    return { items, lastPage, reachedEnd };
}
