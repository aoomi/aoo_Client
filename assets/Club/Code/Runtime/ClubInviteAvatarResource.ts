import type { NumKeyAvatarResource } from '../../../Common/Code/Runtime/ui/NumKeyService';

export function resolveClubInviteAvatar(value: unknown,
    authorizedAsset: (assetId: number) => NumKeyAvatarResource | null): NumKeyAvatarResource | null {
    const text = typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
    if (/^https?:\/\//i.test(text)) return { url: text };
    if (!/^[1-9]\d*$/.test(text)) return null;
    const assetId = Number(text);
    return Number.isSafeInteger(assetId) ? authorizedAsset(assetId) : null;
}
