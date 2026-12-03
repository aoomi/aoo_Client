import type { LegacySubgameTicket } from '../../../../Common/Code/Runtime/subgame/AuthoritativeSubgameHandoff';
import type { CommonRoomFormHost } from './RoomNetworkControllerMount';

export type CommonRoomSettingsCategory = 'general' | 'mahjong' | 'poker' | 'longcard';

/** Settings presentation belongs to CommonRoom; gameplay adapters provide no UI route. */
export function commonRoomSettingsCategory(handoff: LegacySubgameTicket): CommonRoomSettingsCategory {
    const family = String(handoff.playFamily ?? '').trim().toLowerCase().replace(/_/g, '-');
    if (family.startsWith('mahjong:') || family.startsWith('mahjong-')) return 'mahjong';
    if (family.startsWith('poker:') || family.startsWith('poker-')) return 'poker';
    if (family.includes('long-card') || family.includes('longcard')
        || family.includes('paohuzi') || family.includes('zi-pai')) return 'longcard';
    return 'general';
}

export function createCommonRoomSettingsAction(
    formHost: CommonRoomFormHost,
    category: CommonRoomSettingsCategory,
): () => Promise<void> {
    return async (): Promise<void> => {
        await formHost.show('UISettingsPanel', category);
    };
}
