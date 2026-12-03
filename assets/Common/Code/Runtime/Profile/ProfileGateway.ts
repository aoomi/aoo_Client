import { ProductionApiClient } from '../Activity/ProductionApiClient';
export interface ProfilePatch {
    expectedVersion: number;
    nickname?: string;
    avatarAssetId?: number | null;
    gender?: 'UNSPECIFIED' | 'FEMALE' | 'MALE' | 'NON_BINARY';
}
export class ProfileGateway {
    public constructor(private readonly api: ProductionApiClient) {}
    public own(): Promise<unknown> { return this.api.get('/api/v2/player-profile/me'); }
    public view(playerId: string): Promise<unknown> { return this.api.get('/api/v2/player-profile/view', { playerId }); }
    public update(patch: ProfilePatch): Promise<unknown> { return this.api.mutate('PUT', '/api/v2/player-profile/profile', patch, ProductionApiClient.operationKey('profile')); }
    public avatar(assetId: number): { url: string; headers: Readonly<Record<string, string>> } {
        if (!Number.isSafeInteger(assetId) || assetId <= 0) throw new Error('avatarAssetId must be positive');
        return this.api.authorizedResource(`/api/v2/media/assets/${assetId}/content`);
    }
}
