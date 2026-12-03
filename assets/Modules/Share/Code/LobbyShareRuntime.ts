import type { LobbyShareTarget } from './SharePanelController';

export async function performLobbyShare(target: LobbyShareTarget,
    showPreview: () => Promise<unknown | null>, configuredUrl: string | undefined,
    shareNative: (url: string, target: 0 | 1) => boolean): Promise<void> {
    if (!await showPreview()) throw new Error('分享图片加载失败，请重试');
    const raw = configuredUrl?.trim() ?? '';
    if (!raw) throw new Error('公共分享地址未配置');
    let url: URL;
    try { url = new URL(raw); }
    catch { throw new Error('公共分享地址配置无效'); }
    if (url.protocol !== 'https:') throw new Error('公共分享地址必须使用 HTTPS');
    const accepted = shareNative(url.toString(), target === 'friend' ? 0 : 1);
    if (!accepted) throw new Error('当前设备未能启动分享，请稍后重试');
}
