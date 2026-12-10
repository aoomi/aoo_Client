/** Stable identity shared by the quick-join card and successful room records. */
export function clubQuickJoinConfigIdentity(value: unknown): string {
    if (!value || typeof value !== 'object') return '';
    const source = value as Record<string, unknown>;

    for (const field of ['tagId', 'configId', 'gameIndex']) {
        const id = Number(source[field] ?? 0);
        if (Number.isSafeInteger(id) && id > 0) return `${field}:${id}`;
    }

    const templateCode = String(source.templateCode ?? source.clubTemplateCode ?? '').trim();
    if (templateCode) return `template:${templateCode}`;

    const roomKey = String(source.roomKey ?? '').trim();
    return roomKey ? `roomKey:${roomKey}` : '';
}
