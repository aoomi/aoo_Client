import {
    AssetManager,
    Button,
    Director,
    EditBox,
    EventTouch,
    Label,
    Layout,
    Mask,
    Node,
    Prefab,
    RichText,
    ScrollView,
    Sprite,
    SpriteFrame,
    Toggle,
    ToggleContainer,
    Tween,
    UITransform,
    Widget,
    assetManager,
    director,
    instantiate,
    sys,
    tween,
    view,
} from 'cc';
import { ProtocolClient } from '../../../Common/Code/Runtime/network/ProtocolClient';
import { AppError } from '../../../Common/Code/Runtime/core/AppError';
import type { ClubHostRoute } from '../../../Common/Code/Runtime/navigation/Route';
import type { RoomLifecycleGateway } from '../../../Common/Code/Runtime/room/RoomLifecycleGateway';
import {
    CATALOG_GAME_METADATA,
    populateAuthoritativeGameNames,
} from '../../../Games/Common/Code/Catalog/CatalogFamilyBindings';
import {
    CANONICAL_RUNTIME_METADATA_MANIFEST_SHA256,
    CANONICAL_RUNTIME_METADATA_RELEASE_EDITION,
    CANONICAL_RUNTIME_METADATA_BINDINGS,
} from '../../../Games/Common/Code/Catalog/CanonicalRuntimeMetadataBindings';
import { requireCanonicalIdentityProjection } from '../../../Games/Common/Code/Catalog/CanonicalIdentityRuntimeGate';
import { LegacyForm, LegacyFormManager } from '../../../Common/Code/Runtime/ui/LegacyFormManager';
import type { HallCatalogGame, HallQuickStartMembership, HallRoomConfiguration, HallRoomRuleField } from '../../../Lobby/Code/HallRoomGateway';
import { xmlRoomCardQuote } from '../../../Modules/CreateRoom/Code/XmlRoomRuleGroups';
import { NumKeyService } from '../../../Common/Code/Runtime/ui/NumKeyService';
import type { NumKeyHandle } from '../../../Common/Code/Runtime/ui/NumKeyService';
import { LegacyClubRecordListController } from './LegacyClubRecordListController';
import type { ClubTopBarPort } from './ClubTopBarPort';
import { ClubUsersController } from './ClubUsersController';
import { ClubDynamicController } from './ClubDynamicController';
import {
    authoritativeQuickStartTemplateCode, quickStartRoomMatchesVisit, readClubQuickStartVisit,
    uniqueEnabledQuickStartTemplate, type ClubQuickStartVisit,
} from './ClubQuickJoinIdentity';
import { LegacyClubForbidController } from './LegacyClubForbidController';
import { ClubSetController } from './ClubSetController';
import { LegacyClubCentController } from './LegacyClubCentController';
import { UnionCaptainController } from './UnionCaptainController';
import { LegacyClubRoomManagementController } from './LegacyClubRoomManagementController';
import { LegacyClubRecordUserDayController } from './LegacyClubRecordUserDayController';
import { LegacyClubUserRecordController } from './LegacyClubUserRecordController';
import { LegacyClubRecordUserController } from './LegacyClubRecordUserController';
import { LegacyClubReportController } from './LegacyClubReportController';
import { LegacyUnionClubReportController } from './LegacyUnionClubReportController';
import { UnionMgrController } from './UnionMgrController';
import { ClubSelectController } from './ClubSelectController';
import { adaptClubMainLandscape, adaptClubModalLandscape } from './LegacyClubLandscapeAdapter';
import { ClubSafeBoxController } from './ClubBox/ClubSafeBoxController';
import type { ClubBoxOperation } from './ClubBox/ClubSafeBoxController';
import { ClubBoxGateway } from './ClubBox/ClubBoxGateway';
import { ClubAddUserController } from './ClubAddUserController';
import { UnionRoomController } from './UnionRoomController';
import { CommonHeadController } from '../../../Common/Code/UI/CommonHeadController';
import { AssetLoader } from '../../../Common/Code/UI/Infrastructure';
import { COMMON_ASSET_BUNDLE, COMMON_HEAD_ASSET } from '../../../Common/Code/Runtime/ui/CommonPrefabRegistry';
import { UnifiedScroll, UnifiedScrollDirection } from '../../../Common/Code/UI/UnifiedScroll';
import { setClubDynamicLabel } from './ClubDynamicLabel';

const CLUB_DESK_PREFAB = { bundle: 'club', path: 'Prefab/ClubDesk' } as const;
const CLUB_DESK_COLOR_FRAMES = {
    Long: [
        '19845413-f5d5-401e-ac9d-9ce7eeb85976@1e525',
        '19845413-f5d5-401e-ac9d-9ce7eeb85976@5a92c',
        '19845413-f5d5-401e-ac9d-9ce7eeb85976@7769a',
        '19845413-f5d5-401e-ac9d-9ce7eeb85976@29f14',
    ],
    Round: [
        '19845413-f5d5-401e-ac9d-9ce7eeb85976@fc636',
        '19845413-f5d5-401e-ac9d-9ce7eeb85976@40dac',
        '19845413-f5d5-401e-ac9d-9ce7eeb85976@1c107',
        '19845413-f5d5-401e-ac9d-9ce7eeb85976@fb2e2',
    ],
    // Desk.plist f_0 … f_3, using the same slot order as the room settings.
    Square: [
        '19845413-f5d5-401e-ac9d-9ce7eeb85976@72a6c',
        '19845413-f5d5-401e-ac9d-9ce7eeb85976@cd33b',
        '19845413-f5d5-401e-ac9d-9ce7eeb85976@73a1f',
        '19845413-f5d5-401e-ac9d-9ce7eeb85976@9eceb',
    ],
} as const;
const COMMON_HEAD_PREFAB = { bundle: COMMON_ASSET_BUNDLE, path: COMMON_HEAD_ASSET } as const;

// Keep a memory fallback for Creator contexts without browser storage; the selected
// ClubMain page is also persisted per player and club for refresh recovery.
const CLUB_GAME_TAB_SESSION_CACHE = new Map<string, string>();

interface ClubSkinSpriteSpec {
    label: string;
    bundlePath: string;
    spriteUuid: string;
}

const CLUB_SKIN_BUNDLE_FALLBACKS = ['club', 'main'];

const CLUB_BACKGROUND_SKINS: readonly ClubSkinSpriteSpec[] = [
    {
        label: 'bg_club_0',
        bundlePath: 'Texture/bg_club_0/spriteFrame',
        spriteUuid: 'b10f5b59-05fd-4f39-8781-d113f4d1d3bf@f9941',
    },
    {
        label: 'bg_club_1',
        bundlePath: 'Texture/bg_club_1/spriteFrame',
        spriteUuid: '941443a1-7000-4857-8e15-cbb0146c5416@f9941',
    },
    {
        label: 'bg_club_2',
        bundlePath: 'Texture/bg_club_2/spriteFrame',
        spriteUuid: '4d65807f-c65f-49c2-9aa1-9d10272cf827@f9941',
    },
    {
        label: 'bg_club_3',
        bundlePath: 'Texture/bg_club_3/spriteFrame',
        spriteUuid: 'a275791f-afce-420a-8cbb-574760ac2427@f9941',
    },
];

const CLUB_TABLE_SKINS: readonly ClubSkinSpriteSpec[] = [
    {
        label: 'img_mjz（01）',
        bundlePath: 'Legacy/assets/texture/clubhuanpi/img_mjz（01）/spriteFrame',
        spriteUuid: '313b7de4-853b-4c39-9685-7394e0e9003d@f9941',
    },
    {
        label: 'img_mjz（02）',
        bundlePath: 'Legacy/assets/texture/clubhuanpi/img_mjz（02）/spriteFrame',
        spriteUuid: 'f6064a47-8bee-4482-8f49-50e1442116f1@f9941',
    },
    {
        label: 'img_mjz（03）',
        bundlePath: 'Legacy/assets/texture/clubhuanpi/img_mjz（03）/spriteFrame',
        spriteUuid: 'abe8d72f-24e7-470a-bfaf-82e8bda3c89e@f9941',
    },
    {
        label: 'img_zz0402',
        bundlePath: 'Legacy/assets/texture/clubmain/img_zz0402/spriteFrame',
        spriteUuid: '469af7e6-e6fa-4899-a0a7-0254e23ecd3c@f9941',
    },
    {
        label: 'puke',
        bundlePath: 'Legacy/assets/texture/clubmain/xingyun/puke/spriteFrame',
        spriteUuid: '27353331-acc9-4e3f-849c-fcfb0d00aea8@f9941',
    },
    {
        label: 'desk_1_1_2',
        bundlePath: 'Legacy/assets/texture/clubhuanpi/desk_1_1_2/spriteFrame',
        spriteUuid: '04907eb8-7552-417d-bd30-fa0fa274289c@f9941',
    },
    {
        label: 'desk_1_2_2',
        bundlePath: 'Legacy/assets/texture/clubhuanpi/desk_1_2_2/spriteFrame',
        spriteUuid: '7dcda62f-1a29-42c7-8711-330d98e63bba@f9941',
    },
    {
        label: 'desk_1_2_3',
        bundlePath: 'Legacy/assets/texture/clubhuanpi/desk_1_2_3/spriteFrame',
        spriteUuid: '29c74841-4ebf-4472-9e57-6d6e3b487e46@f9941',
    },
];

export interface LegacyClubDetail {
    id?: number;
    clubId?: number;
    clubID?: number;
    clubsign?: number;
    name?: string;
    skinType?: number;
    skinTable?: number;
    skinBackColor?: number;
    unionId?: number;
    minister?: number;
    myisminister?: number;
    unionPostType?: number;
    isPromotionManage?: boolean | number;
    levelPromotion?: number;
    [key: string]: unknown;
}

interface ClubDetailRead {
    readonly form: LegacyForm;
    readonly clubId: number;
    readonly generation: number;
    readonly sequence: number;
}

interface ClubRoom {
    roomId?: number;
    roomID?: number;
    roomKey?: number | string;
    gameId?: number | string;
    gameType?: number | string;
    gameName?: string;
    gameCode?: string;
    game_code?: string;
    roomName?: string;
    setId?: number;
    setCount?: number;
    playerNum?: number;
    posList?: unknown[];
    [key: string]: unknown;
}

interface RoomRuleMetadataGateway extends RoomLifecycleGateway {
    readQuickStartMembership?: () => Promise<HallQuickStartMembership | null>;
    catalog?: (regionCode?: string) => Promise<HallCatalogGame[]>;
    configuration?: (game: HallCatalogGame, options?: { readonly refresh?: boolean }) => Promise<HallRoomConfiguration>;
}

/** Only an exact current identity tuple may cross the Club room-entry event. */
export function requireCanonicalClubRoomProjection(room: ClubRoom) {
    const gameId = Number(room.gameId);
    const primaryGameCode = String(room.gameCode ?? '').trim().toLowerCase();
    const secondaryGameCode = String(room.game_code ?? '').trim().toLowerCase();
    if (primaryGameCode && secondaryGameCode && primaryGameCode !== secondaryGameCode) {
        throw new Error('房间身份合同缺失或不匹配，已拒绝进入');
    }
    const gameCode = primaryGameCode || secondaryGameCode;
    const family = String(room.family ?? room.playFamily ?? '').trim();
    const playVersion = String(room.playVersion ?? '').trim();
    const binding = CANONICAL_RUNTIME_METADATA_BINDINGS.find(candidate =>
        candidate.gameId === gameId && candidate.gameCode === gameCode
        && candidate.family === family && candidate.playVersion === playVersion);
    if (!binding) throw new Error('房间身份合同缺失或不匹配，已拒绝进入');
    return requireCanonicalIdentityProjection(
        CANONICAL_RUNTIME_METADATA_MANIFEST_SHA256,
        CANONICAL_RUNTIME_METADATA_RELEASE_EDITION,
        binding,
    );
}

interface ClubMainContext {
    club: LegacyClubDetail;
    rooms: unknown;
    deferTemplateRestore?: boolean;
    preparedTemplateRestore?: boolean;
}

/** Reuse the freshly verified detail bound to this form only for its initial template read. */
export interface PreparedClubTemplates {
    readonly clubId: number;
    readonly unionId: number;
    readonly data: Promise<unknown>;
}

export function requestAuthoritativeClubTemplates(client: ProtocolClient, clubId: number, unionId: number): Promise<unknown> {
    const packet = unionId > 0 ? 'union.CUnionRoomConfigItemList' : 'club.CClubRoomConfigItemList';
    return client.request<unknown>(packet, { clubId, unionId: unionId || undefined });
}

interface QuickJoinSelection {
    roomKey: number | string;
    roomName: string;
    tagId?: number;
    configId?: number;
    templateCode?: string;
    gameId?: number | string;
    gameCode?: string;
}

const CLUB_QUICK_JOIN_PATH = 'ui/club/ClubQuickJoinRoom';

export interface ClubDeskVariantSelection {
    readonly shapeName: 'Square' | 'Round' | 'Long';
    readonly playersName: string;
}

export function resolveClubDeskColorFrame(
    shapeName: ClubDeskVariantSelection['shapeName'],
    deskColor: number,
): string | null {
    if (!Number.isInteger(deskColor) || deskColor < 0 || deskColor > 3) return null;
    return CLUB_DESK_COLOR_FRAMES[shapeName][deskColor];
}

export function resolveClubDeskVariant(gameCode: string, playerCount: number): ClubDeskVariantSelection | null {
    const metadata = CATALOG_GAME_METADATA[gameCode];
    const normalizedCount = Math.trunc(playerCount);
    if (!metadata || normalizedCount <= 0) return null;
    return {
        shapeName: metadata.category === 'MAHJONG' ? 'Square' : normalizedCount <= 5 ? 'Round' : 'Long',
        playersName: `Users_${normalizedCount}`,
    };
}

export class LegacyClubMainController {
    private readonly paths = [
        'ui/club/ClubMain',
        'ui/club_1/UIClubMain_1',
        'ui/club_2/UIClubMain_2',
    ];
    private readonly disposers: Array<() => void> = [];
    private readonly syncClubMainViewport = (): void => {
        if (this.activeForm && this.paths.includes(this.activePath)) {
            adaptClubMainLandscape(this.activeForm.node);
        }
    };
    private readonly roomDisposers: Array<() => void> = [];
    private readonly roomDetailDisposers: Array<() => void> = [];
    private readonly quickRoomDisposers: Array<() => void> = [];
    private readonly roomFilterDisposers: Array<() => void> = [];
    private readonly gameNames = new Map<number, string>();
    private activeForm: LegacyForm | null = null;
    private activePath = '';
    private retainedClubVerifiedUntil = 0;
    private retainedReturnRoleRefreshPending = false;
    private retainedReturnedClubForm: LegacyForm | null = null;
    private returnDeskProjectionRevision = 0;
    private closedReturnDesk: { roomId: number; epoch: number; expiresAt: number } | null = null;
    private club: LegacyClubDetail | null = null;
    private rooms: ClubRoom[] = [];
    private selectedGameFilter = '';
    private selectedRoomFilter: ClubRoom | null = null;
    private selectedRoomFilterKey = '';
    private favoriteTabsOpen = false;
    private favoriteTabsAnimationEpoch = 0;
    private readonly favoriteTabsClosedPositions = new WeakMap<Node, { favoriteX: number }>();
    private favoriteListClosedX = 0;
    private roomGamesVisible = false;
    private roomGamesAnimationEpoch = 0;
    private roomGamesShownY = 0;
    private roomGamesHiddenY = 0;
    private readonly roomGamesShownPositions = new WeakMap<Node, number>();
    private roomListScrollGesture = false;
    private roomListScrollEpoch = 0;
    private roomDetails: Node | null = null;
    private currentRoom: ClubRoom | null = null;
    private selectedBackground = -1;
    private backgroundRequest = 0;
    private readonly authoredClubBackgrounds = new WeakMap<Node, SpriteFrame | null>();
    private selectedTable = 7;
    private quickJoinEpoch = 0;
    private quickStartEpoch = 0;
    private quickStartPending = false;
    private hideFullRooms = true;
    private switchingClubId = 0;
    private clubSafeBoxController: ClubSafeBoxController | null = null;
    private clubBoxNumKey: NumKeyHandle | null = null;
    private clubBoxAmountResolver: ((value: number | null) => void) | null = null;
    private readonly clubBoxNumKeyService = new NumKeyService();
    private readonly roomDetailPending = new Set<string>();
    private readonly roomRuleMetadata = new Map<string, Promise<HallRoomConfiguration | null>>();
    private deskRoomInfo: Node | null = null;
    private roomDetailForm: LegacyForm | null = null;
    private roomDetailSourceRoom: ClubRoom | null = null;
    private roomDetailData: ClubRoom | null = null;
    private roomDetailClubId = 0;
    private roomDetailEntryRequested = false;
    private roomDetailPreviewGeneration = 0;
    private roomKickConfirmationPending = false;
    private readonly skinBundleLoading = new Map<string, Promise<AssetManager.Bundle | null>>();
    private readonly assets = new AssetLoader();
    private clubDeskPrefab: Prefab | null = null;
    private clubDeskPrefabLoading: Promise<Prefab | null> | null = null;
    private commonHeadPrefab: Prefab | null = null;
    private commonHeadPrefabLoading: Promise<Prefab | null> | null = null;
    private deskAvatarHydration: { form: LegacyForm; clubId: number; account: string } | null = null;
    private assetLoadGeneration = 0;
    private roomRenderEpoch = 0;
    private roomRenderWork: Promise<boolean> | null = null;
    private prewarmedClubId = 0;
    private chengduDeskPrewarmRequested = false;
    private templateRestoreGeneration = 0;
    private visualEpoch = 0;
    private currentRoomCheckGeneration = 0;
    private memberController: ClubUsersController | null = null;
    private messageController: ClubDynamicController | null = null;
    private forbidController: LegacyClubForbidController | null = null;
    private managementController: ClubSetController | null = null;
    private clubCentController: LegacyClubCentController | null = null;
    private promotionController: UnionCaptainController | null = null;
    private clubSwitchController: ClubSelectController | null = null;
    private roomManagementController: LegacyClubRoomManagementController | null = null;
    private clubAddUserController: ClubAddUserController | null = null;
    private unionRoomController: UnionRoomController | null = null;
    private clubCentRefreshTimer: ReturnType<typeof setInterval> | null = null;
    private clubCentRefreshPending: ClubDetailRead | null = null;
    private clubDetailGeneration = 0;
    private clubDetailReadSequence = 0;
    private clubRoleAppliedSequence = 0;
    private clubRoleRefreshFlight: { generation: number; dirty: boolean } | null = null;
    private activeRoomRefreshTimer: ReturnType<typeof setInterval> | null = null;
    private activeRoomRefreshPending = false;
    private waitingBackPending = false;
    private unionNoneBindings = new WeakSet<Node>();
    private clubFindRoomBindings = new WeakSet<Node>();
    private clubFindRoomRevision = 0;
    private clubFindRoomRequest: symbol | null = null;
    private moreMenuOutsideNode: Node | null = null;
    private moreMenuOutsideDispose: (() => void) | null = null;

    public constructor(
        private readonly forms: LegacyFormManager,
        private readonly client: ProtocolClient,
        private readonly hallRoomGateway: RoomLifecycleGateway,
        private readonly mainNode: Node,
        private readonly top: ClubTopBarPort,
        private readonly playerId: number,
        private readonly playerName: string,
        private readonly onReturnLobby: () => void = () => undefined,
        private readonly internalAccountId: number = playerId,
        private readonly internalAccountKey: string = String(playerId),
    ) {
        UnifiedScroll.ensureTree(this.mainNode);
    }

    public install(): void {
        view.on('canvas-resize', this.syncClubMainViewport);
        this.disposers.push(() => view.off('canvas-resize', this.syncClubMainViewport));
        this.registerClubActionForms();
        this.clubAddUserController = new ClubAddUserController(this.forms, this.client);
        this.clubAddUserController.install();
        this.unionRoomController = new UnionRoomController(this.forms, this.client);
        this.unionRoomController.install();
        this.memberController = new ClubUsersController(this.forms, this.client, this.internalAccountId);
        this.memberController.install();
        this.messageController = new ClubDynamicController(this.forms, this.client);
        this.messageController.install();
        this.forbidController = new LegacyClubForbidController(this.forms, this.client);
        this.forbidController.install();
        this.managementController = new ClubSetController(this.forms, this.client, this.playerId);
        this.managementController.install();
        this.clubCentController = new LegacyClubCentController(this.forms, this.client);
        this.clubCentController.install();
        this.promotionController = new UnionCaptainController(this.forms, this.client, this.internalAccountId, this.mainNode);
        this.promotionController.install();
        this.roomManagementController = new LegacyClubRoomManagementController(this.forms, this.client);
        this.roomManagementController.install();
        new LegacyClubRecordListController(this.forms, this.client, this.hallRoomGateway, this.playerId, this.mainNode).install();
        new LegacyClubRecordUserDayController(this.forms, this.client, this.hallRoomGateway, this.playerId, this.mainNode).install();
        new LegacyClubUserRecordController(this.forms, this.client).install();
        new LegacyClubRecordUserController(this.forms, this.hallRoomGateway, this.mainNode).install();
        new LegacyClubReportController(this.forms, this.client).install();
        new LegacyUnionClubReportController(this.forms, this.client).install();
        new UnionMgrController(this.forms, this.client).install();
        this.clubSwitchController = new ClubSelectController(this.forms, this.client,
            club => this.switchClub(club), (room, club) => {
                let identity;
                try { identity = requireCanonicalClubRoomProjection(room); }
                catch (error: unknown) {
                    void this.forms.show('UIMessage_Drift', null, null,
                        error instanceof Error ? error.message : '房间身份合同缺失，已拒绝进入');
                    return;
                }
                this.mainNode.emit('legacy-club-join-room', { ...room,
                    gameName: this.roomGameCode(room) || room.gameName,
                    clubId: club.id, unionId: club.unionId,
                    canonicalIdentity: identity.client, waitingEntry: this.isWaitingEntry(room) });
            }, this.mainNode);
        this.clubSwitchController.install();
        populateAuthoritativeGameNames(this.gameNames);
        this.registerQuickJoinForm();
        this.forms.register('ui/club/ClubSafeBox', {
            zOrder: 9,
            lifecycle: {
                onCreate: (form) => { adaptClubModalLandscape(form.node, 'Mask'); this.blockInput(form.node); },
                onShow: (form) => { adaptClubModalLandscape(form.node, 'Mask'); this.showClubBox(form); },
                onClose: () => this.closeClubBox(),
            },
        });
        for (const path of this.paths) {
            this.forms.register(path, {
                zOrder: 7,
                lifecycle: {
                    onCreate: (form) => { adaptClubMainLandscape(form.node); this.bind(form, path); },
                    onShow: (form, context) => {
                        adaptClubMainLandscape(form.node);
                        this.show(form, path, context as ClubMainContext);
                    },
                    onClose: () => {
                        // Leaving the club must cancel any club-only modal that is still loading.
                        // Otherwise a late ZhongZhi form request can resume after the hall is shown.
                        this.forms.close('ui/club_2/Skin2UnionManagerZhongZhi', true);
                        this.close(path);
                    },
                },
            });
        }
        for (const event of [
            'SClub_GetAllRoomMin', 'SUnion_GetAllRoomMin',
            'SClub_GetAllRoomGroup', 'SUnion_GetAllRoomGroup',
            'club.room_templates_changed',
        ]) this.disposers.push(this.client.on(event, (body) => this.refreshRoomsFromTemplatePush(body)));
        for (const event of [
            'SClub_RoomStatusChange', 'SUnion_RoomStatusChange',
            'SClub_RoomPlayerChange', 'SUnion_RoomPlayerChange',
            'SClub_RoomSetChange', 'SUnion_RoomSetChange',
        ]) this.disposers.push(this.client.on(event, (body) => this.updateRoom(body)));
        this.disposers.push(this.client.on('club.waiting_room_ready', (body) => {
            const ready = body && typeof body === 'object' ? body as Record<string, unknown> : {};
            const roomId = Number(ready.roomId ?? 0);
            if (!this.activeForm || roomId <= 0) return;
            // LobbyScreenController owns the single ticket/navigation transaction.
            // ClubMain only refreshes its presentation and must never issue a second
            // handoff for the same single-use ticket boundary.
            console.info('[ClubWaitingDesk] ready-observed', {
                clubId: this.clubId(), playerId: this.playerId, roomId,
            });
        }));
        const showCurrentRoomDetails = (body: unknown): void => {
            if (!this.activeForm || !body || typeof body !== 'object') return;
            const room = body as ClubRoom;
            this.mergeCurrentWaitingRoom(room);
            this.openCurrentRoomDetails(room);
        };
        this.mainNode.on('legacy-club-show-current-room', showCurrentRoomDetails);
        this.disposers.push(() => this.mainNode.isValid
            && this.mainNode.off('legacy-club-show-current-room', showCurrentRoomDetails));
        const refreshRooms = (body: unknown): void => this.replaceRooms(body);
        this.mainNode.on('legacy-club-rooms-refreshed', refreshRooms);
        this.disposers.push(() => {
            if (this.mainNode.isValid) this.mainNode.off('legacy-club-rooms-refreshed', refreshRooms);
        });
        this.disposers.push(this.client.on('club.permissions_changed', (body) => {
            if (!body || typeof body !== 'object') return;
            const event = body as { clubId?: unknown; accountId?: unknown; roleKind?: unknown };
            if (event.accountId !== this.internalAccountKey || event.clubId !== this.clubId()
                || (event.roleKind !== 'administrator' && event.roleKind !== 'captain')) return;
            this.queueClubRoleRefresh();
        }));
        this.disposers.push(this.client.onReconnect(() => this.restoreTemplatesAfterReconnect()));
    }

    public dispose(): void {
        this.invalidateClubDetailReads();
        this.assetLoadGeneration += 1;
        this.templateRestoreGeneration += 1;
        this.roomRenderEpoch += 1;
        this.quickJoinEpoch += 1;
        this.quickStartEpoch += 1;
        this.quickStartPending = false;
        this.switchingClubId = 0;
        this.stopClubCentRefresh();
        this.stopActiveRoomRefresh();
        this.closeClubBox();
        this.roomDetailPending.clear();
        this.roomRuleMetadata.clear();
        this.setDeskRoomInfo(null);
        if (this.roomDetailForm) this.clearRoomDetailPreview(this.roomDetailForm);
        this.roomDetailForm = null;
        this.roomDetailData = null;
        this.roomDetailSourceRoom = null;
        this.roomDetailClubId = 0;
        this.roomDetailEntryRequested = false;
        this.memberController?.dispose();
        this.memberController = null;
        this.messageController?.dispose();
        this.messageController = null;
        this.forbidController?.dispose();
        this.forbidController = null;
        this.managementController?.dispose();
        this.managementController = null;
        this.clubCentController?.dispose();
        this.clubCentController = null;
        this.promotionController?.dispose();
        this.promotionController = null;
        this.clubSwitchController?.dispose();
        this.clubSwitchController = null;
        this.roomManagementController?.dispose();
        this.roomManagementController = null;
        this.clubAddUserController?.dispose();
        this.clubAddUserController = null;
        this.unionRoomController?.dispose();
        this.unionRoomController = null;
        this.releaseMoreMenuOutsideDismiss();
        this.clearRoomListeners();
        this.clearQuickRoomListeners();
        this.clearRoomFilterListeners();
        for (const dispose of this.disposers.splice(0)) dispose();
        this.activeForm = null;
        this.club = null;
        this.rooms = [];
        this.roomDetails = null;
        this.currentRoom = null;
        this.clubDeskPrefab = null;
        this.clubDeskPrefabLoading = null;
        this.commonHeadPrefab = null;
        this.commonHeadPrefabLoading = null;
        this.assets.releaseAll();
    }

    private bind(form: LegacyForm, path: string): void {
        this.blockInput(form.node);
        this.fitButtonClickMasks(form.node);
        // ClubMain follows the lobby contract: interactive nodes are addressed by
        // unique semantic names, so artists may regroup them under any edge folder.
        const node = (name: string): Node | null => this.findMainNode(form, name);
        // Required controls must resolve before any listeners are attached. This
        // keeps a partially authored ClubMain from silently accepting input.
        const requiredControls = [
            'Btn_Back', 'Btn_More', 'Btn_Invite',
            'Btn_ClubList', 'Btn_Record', 'Btn_Modify',
            'Btn_Find', 'Btn_FindRoom', 'Btn_Event', 'Btn_Member', 'Btn_Set',
        ];
        const missingControls = requiredControls.filter((name) => {
            const control = node(name);
            return !control || !control.getComponent(Button);
        });
        if (missingControls.length > 0) {
            throw new Error(`[ClubMain] required controls missing; binding aborted: ${missingControls.join(', ')}`);
        }
        this.bindClubBack(node('Btn_Back'), path);
        const waitRoom = node('ClubWaitRoom');
        if (waitRoom) {
            waitRoom.active = false;
            this.bindCurrentRoom(waitRoom);
        }
        const show = (nodeName: string, formPath: string, ...args: unknown[]) => {
            this.onClick(node(nodeName), () => { void this.forms.show(formPath, ...args); });
        };
        this.onClick(node('Btn_ClubList'), () => { void this.forms.show('ui/club/ClubSelect', this.club ?? {}); });
        this.onClick(node('Btn_Member'), () => {
            void this.forms.show('ui/club/ClubUsers', this.club ?? {});
        });
        this.onClick(node('Btn_Set'), () => {
            const clubId = this.clubId();
            const unionId = Number(this.club?.unionId ?? 0);
            const unionPostType = Number(this.club?.unionPostType ?? 0);
            const mode = unionId > 0 ? 'union' : 'club';
            const visualEpoch = this.visualEpoch;
            void this.forms.show('ui/club/ClubSet', {
                ...(this.club ?? {}),
                clubId,
                mode,
                unionId,
                unionPostType,
                canSyncUnionBackground: mode === 'union' && unionPostType === 3,
                onApplySkin: async (index: number, scope: 'personal' | 'union') => {
                    if (this.visualEpoch !== visualEpoch || this.clubId() !== clubId
                        || Number(this.club?.unionId ?? 0) !== unionId) return;
                    await this.selectBackground(clubId, unionId, index, scope);
                },
            });
        });
        this.onClick(node('Btn_Captain'), () => {
            if (!this.canOpenCaptainList()) return;
            const path = Number(this.club?.skinType ?? 0) === 2 ? 'ui/club_2/UIPromoterAllManager_2' : 'ui/club/UnionCaptain';
            void this.forms.show(path, { ...(this.club ?? {}), pid: this.playerId });
        });
        this.onClick(node('Btn_Room'), () => { void this.forms.show('ui/club/ClubRoom', { ...this.currentClubContext(), mode: Number(this.club?.unionId ?? 0) > 0 ? 'union' : 'club', roomFeeMode: Number(this.club?.unionId ?? 0) > 0 ? 'union' : 'club', sourceRoute: path }); });
        this.onClick(node('Btn_Event'), () => {
            if (!this.canOpenUnionEntry()) return;
            void this.openUnionEntry();
        });
        this.onClick(node('Btn_More'), () => this.togglePanel(form, 'MoreMenu'));
        this.onClick(node('Btn_BanTable'), () => {
            if (!this.canManageAlliance()) return;
            void this.forms.show('ui/club/ClubBanDeskMate', this.club ?? {});
        });
        this.onClick(node('Btn_Invite'), () => { void this.forms.show('ui/club/ClubAddUser', { ...this.currentClubContext(), mode: 'user', selfPid: this.playerId }); });
        this.onClick(node('Btn_Msg'), () => {
            this.runMoreMenuAction(form, () => { void this.forms.show('ui/club/ClubMsg', this.club ?? {}); });
        });
        this.onClick(node('Btn_Find'), () => {
            this.runMoreMenuAction(form, () => {
                void this.forms.show('ui/club/ClubDynamic', { ...this.currentClubContext(), selfPid: this.playerId });
            });
        });
        this.onClick(node('Btn_FindRoom'), () => {
            void this.forms.show('ui/club/ClubFindRoom', this.currentClubContext());
        });
        this.onClick(node('Btn_Safe'), () => {
            if (Number(this.club?.unionId ?? 0) <= 0) return;
            void this.forms.show('ui/club/ClubSafeBox');
        });
        show('Btn_PromoterManage', 'ui/club/UIPromoterManager');
        this.onClick(node('Btn_Join'), () => { void this.startQuickJoin(); });
        this.onClick(node('Btn_Modify'), () => {
            const context = this.currentClubContext();
            const mode = context.unionId > 0 ? 'union' : 'club';
            void this.forms.show(CLUB_QUICK_JOIN_PATH, { ...context, mode, roomFeeMode: mode, sourceRoute: path });
        });
        this.onClick(node('Btn_Record'), () => this.openClubRecord());
        this.onClick(node('Btn_EventRecord'), () => this.openClubRecord());
        show('btn_shop', 'ui/club/UIClubStore');
        show('btn_addRoomCard', 'ui/club/UIClubStore');
        const hideRoomToggle = node('HideRoomToggle')?.getComponent(Toggle) ?? null;
        if (hideRoomToggle) {
            const noSelect = hideRoomToggle.node.getChildByName('NoSelect');
            const checkmark = hideRoomToggle.node.getChildByName('YesSelect');
            const checkmarkSprite = checkmark?.getComponent(Sprite) ?? null;
            if (checkmarkSprite) hideRoomToggle.checkMark = checkmarkSprite;
            // This filter is opt-in on every ClubMain opening. Keeping the reset here
            // also protects the authored default when an older prefab cache is loaded.
            hideRoomToggle.isChecked = false;
            this.hideFullRooms = hideRoomToggle.isChecked;
            if (noSelect) noSelect.active = !this.hideFullRooms;
            if (checkmark) checkmark.active = this.hideFullRooms;
            const change = () => {
                this.hideFullRooms = hideRoomToggle.isChecked;
                if (noSelect) noSelect.active = !this.hideFullRooms;
                if (checkmark) checkmark.active = this.hideFullRooms;
                console.info('[ClubRoomFilter] hide-opened-change', {
                    clubId: this.clubId(), checked: this.hideFullRooms,
                    fullRoomCount: this.rooms.filter((room) => this.isFullRoom(room)).length,
                });
                this.renderRooms();
            };
            hideRoomToggle.node.on(Toggle.EventType.TOGGLE, change);
            this.disposers.push(() => {
                if (hideRoomToggle.node?.isValid) hideRoomToggle.node.off(Toggle.EventType.TOGGLE, change);
            });
        }
        this.onClick(this.findDescendant(node('UserFilter') ?? form.node, 'Btn_Close'),
            () => this.active(form, 'UserFilter', false));
        this.onClick(node('btn_youxi'), () => this.markSelected(node('btn_youxi')));
        this.onClick(node('btn_difen'), () => this.markSelected(node('btn_difen')));
        this.onClick(node('btn_saixuan'), () => this.markSelected(node('btn_saixuan')));
        this.onClick(node('btn_paihangbang'), () => {
            void this.forms.show('ui/club_2/Skin2UnionRankZhongZhi', this.currentClubContext());
        });
        this.onClick(node('img_bjl'), () => {
            void this.forms.show('ui/club_2/Skin2UnionManagerZhongZhi', this.currentClubContext());
        });
        this.onClick(node('Btn_EventRoom'), () => {
            void this.forms.show('ui/club/UnionMgr', this.currentClubContext());
        });
        this.onClick(node('Btn_AllUser'), () => {
            const checkmark = node('Btn_AllUser')?.getChildByName('Checkmark') ?? null;
            if (checkmark) checkmark.active = !checkmark.active;
        });
        const tabsButton = node('Btn_Tabs');
        const favoriteList = node('FavoriteList');
        const roomTabs = node('RoomTabs');
        const roomGames = this.roomGamesNode(roomTabs);
        const gameTabs = node('GameTabs');
        const gameTabsButton = gameTabs?.getComponent(Button) ?? null;
        if (gameTabsButton) gameTabsButton.enabled = false;
        this.favoriteTabsOpen = false;
        this.setFavoriteTabsHint(tabsButton, false);
        if (favoriteList) {
            this.favoriteListClosedX = favoriteList.position.x;
            favoriteList.setPosition(this.favoriteListClosedX, favoriteList.position.y, favoriteList.position.z);
        }
        if (roomGames) {
            this.roomGamesShownY = roomGames.position.y;
            this.roomGamesHiddenY = this.roomGamesHiddenPosition(roomGames, this.roomGamesShownY);
            this.roomGamesShownPositions.set(form.node, this.roomGamesShownY);
            roomGames.setPosition(roomGames.position.x, this.roomGamesHiddenY, roomGames.position.z);
        }
        this.favoriteTabsClosedPositions.set(form.node, {
            favoriteX: this.favoriteListClosedX,
        });
        this.disposers.push(() => {
            this.favoriteTabsAnimationEpoch += 1;
            this.roomGamesAnimationEpoch += 1;
            if (favoriteList?.isValid) Tween.stopAllByTarget(favoriteList);
            if (roomGames?.isValid) Tween.stopAllByTarget(roomGames);
        });
        this.onClick(tabsButton, () => {
            this.showRoomTabs();
            this.setFavoriteTabsOpen(!this.favoriteTabsOpen);
        });
        const closeFavoriteTabs = (event: EventTouch): void => {
            // GameTabs owns FavoriteList, RoomTabs and Btn_Tabs. Interaction anywhere
            // inside that complete control remains open; only a true outside tap
            // dismisses the drawer. Btn_Tabs still toggles through its own listener.
            if (!this.favoriteTabsOpen || this.nodeContains(gameTabs, event.target as Node)) return;
            this.setFavoriteTabsOpen(false);
        };
        form.node.on(Node.EventType.TOUCH_END, closeFavoriteTabs, this, true);
        this.disposers.push(() => form.node.isValid
            && form.node.off(Node.EventType.TOUCH_END, closeFavoriteTabs, this, true));
        const roomListMark = node('RoomList')?.getChildByName('Mark') ?? null;
        this.bindRoomTabsVisibility(form, roomTabs, favoriteList, tabsButton, roomListMark);
        this.onClick(node('Btn_CloseTable'), () => this.active(form, 'TableList', false));
        this.onClick(node('btn_room_last'), () => this.scrollRooms(-1));
        this.onClick(node('btn_room_next'), () => this.scrollRooms(1));
    }

    private fitButtonClickMasks(root: Node): void {
        const fitButton = (buttonNode: Node): void => {
            if (buttonNode.getComponent(ScrollView)) return;
            const buttonTransform = buttonNode.getComponent(Button) ? buttonNode.getComponent(UITransform) : null;
            if (!buttonTransform) return;
            for (const maskNode of buttonNode.children) {
                if (!maskNode.getComponent(Mask) || maskNode.getComponent(ScrollView)) continue;
                const maskTransform = maskNode.getComponent(UITransform);
                if (!maskTransform) continue;
                const size = buttonTransform.contentSize;
                const buttonAnchor = buttonTransform.anchorPoint;
                const maskAnchor = maskTransform.anchorPoint;
                const position = maskNode.position;
                maskTransform.setContentSize(size.width, size.height);
                maskNode.setPosition(
                    (maskAnchor.x - buttonAnchor.x) * size.width,
                    (maskAnchor.y - buttonAnchor.y) * size.height,
                    position.z,
                );
            }
        };
        const visit = (node: Node): void => {
            fitButton(node);
            node.children.forEach(visit);
        };
        visit(root);
    }

    private registerClubActionForms(): void {
        const forms = [
            'ui/club/UIUnionNone',
            'ui/club/ClubFindRoom',
            'ui/club/UIClubStore',
            'ui/club_2/Skin2UnionRankZhongZhi',
            'ui/club/UIClubRoomJoin', 'ui/club/UIClubRoomPassword',
            'ui/club_2/Skin2UnionManagerZhongZhi',
        ];
        for (const path of forms) {
            this.forms.register(path, {
                zOrder: 9,
                lifecycle: {
                    onCreate: (form) => {
                        adaptClubModalLandscape(form.node, path === 'ui/club/ClubFindRoom' ? 'Mask' : undefined);
                        if (path === 'ui/club/UIUnionNone') this.bindUnionNone(form);
                        else if (path === 'ui/club/ClubFindRoom') this.bindClubFindRoom(form);
                        else if (path === 'ui/club/UIClubRoomJoin') this.bindRoomDetailModal(form);
                        else this.bindModalClose(form, path);
                    },
                    onShow: (form, ...args) => {
                        adaptClubModalLandscape(form.node, path === 'ui/club/ClubFindRoom' ? 'Mask' : undefined);
                        if (path === 'ui/club/UIUnionNone') {
                            const create = this.findDescendant(form.node, 'Btn_Create');
                            if (create) create.active = Number(this.club?.minister ?? 0) === 2;
                        }
                        if (path === 'ui/club/UIClubRoomJoin') {
                            this.roomDetailForm = form;
                            this.roomDetailData = args[0] && typeof args[0] === 'object'
                                ? args[0] as ClubRoom : null;
                            this.roomDetailSourceRoom = args[2] && typeof args[2] === 'object'
                                ? args[2] as ClubRoom : null;
                            this.roomDetailClubId = Number(this.roomDetailData?.clubId
                                ?? this.roomDetailSourceRoom?.clubId ?? this.club?.id ?? 0);
                            this.roomDetailEntryRequested = false;
                            this.renderRoomDetail(form, args[0], args[2], args[3]);
                            // RoomInfo belongs to the isolated detail preview. Never
                            // enable the source card in the hall behind this modal.
                            this.setDeskRoomInfo(null);
                        }
                    },
                    onClose: (form) => {
                        if (path === 'ui/club/UIClubRoomJoin') {
                            this.setDeskRoomInfo(null);
                            this.clearRoomDetailPreview(form);
                            if (this.roomDetailForm === form) this.roomDetailForm = null;
                            this.roomDetailData = null;
                            this.roomDetailSourceRoom = null;
                            this.roomDetailClubId = 0;
                            this.roomDetailEntryRequested = false;
                        }
                        if (path === 'ui/club/ClubFindRoom') { this.clubFindRoomRevision += 1; this.clubFindRoomRequest = null; }
                    },
                },
            });
        }
    }

    private readSkinSetting(key: string): number {
        const raw = sys.localStorage.getItem(key);
        const value = raw === null ? 7 : Number(raw);
        const normalized = Number.isInteger(value) && value >= 0 && value < 8 ? value : 7;
        if (raw === null || normalized !== value) sys.localStorage.setItem(key, String(normalized));
        return normalized;
    }

    private backgroundPreferenceKey(clubId: number): string {
        return `aoo.club.background.v2.account.${this.internalAccountKey}.${clubId}`;
    }

    private readClubBackground(clubId: number): number {
        try {
            // Keep older individual preferences for the same authenticated player.
            const saved = sys.localStorage.getItem(this.backgroundPreferenceKey(clubId))
                ?? sys.localStorage.getItem(`aoo.club.background.v1.${this.playerId}.${clubId}`);
            const index = saved === null || saved === '' ? -1 : Number(saved);
            return Number.isInteger(index) && index >= 0 && index <= 3 ? index : -1;
        } catch { return -1; }
    }

    private async selectBackground(clubId: number, unionId: number, index: number, scope: 'personal' | 'union'): Promise<void> {
        if (!await this.applyBackground(index)) return;
        if (this.clubId() !== clubId || Number(this.club?.unionId ?? 0) !== unionId) return;
        this.selectedBackground = index;
        if (scope === 'union') {
            // ClubSet invoked this only after the authority accepted the union default.
            if (this.club) this.club.skinBackColor = index;
        } else {
            try { sys.localStorage.setItem(this.backgroundPreferenceKey(clubId), String(index)); }
            catch { console.warn('[ClubSkin] club background preference could not be saved'); }
        }
    }

    private selectTable(index: number): void {
        this.selectedTable = index;
        sys.localStorage.setItem('ClubNewTb', String(index));
        sys.localStorage.setItem('ClubNewCuntom', '1');
        this.applyTable(index);
    }

    private applyAuthoritativeUnionSkin(detail: LegacyClubDetail): boolean {
        if (Number(detail.unionId ?? this.club?.unionId ?? 0) <= 0) return false;
        const background = Number(detail.skinBackColor ?? -1);
        const table = Number(detail.skinTable ?? -1);
        const unionBackground = Number.isInteger(background) && background >= 0 && background <= 3 ? background : -1;
        const personalBackground = Number(detail.unionPostType ?? 0) === 3 ? -1 : this.readClubBackground(this.clubId());
        this.selectedBackground = personalBackground >= 0 ? personalBackground : unionBackground;
        this.restoreBackground(this.selectedBackground);
        // Personal backgrounds have no effect on which table is supplied by the union.
        if (unionBackground >= 0 && Number.isInteger(table) && table >= 0 && table <= 3) {
            this.selectedTable = table;
            sys.localStorage.setItem('ClubNewTb', String(table));
            sys.localStorage.setItem('ClubNewCuntom', '1');
            this.applyTable(table);
        }
        return true;
    }

    private restoreBackground(index: number): void {
        void this.applyBackground(index).catch(error => console.warn('[ClubSkin] background restore failed', error));
    }

    private async applyBackground(index: number): Promise<boolean> {
        // ClubMain has three Bg nodes. Only the direct child is the backdrop;
        // descendants named Bg belong to the player filter controls.
        const background = this.activeForm?.node.getChildByName('Bg');
        const sprite = background?.getComponent(Sprite);
        if (!background || !sprite) throw new Error('亲友圈全屏背景节点缺失');
        if (!this.authoredClubBackgrounds.has(background)) this.authoredClubBackgrounds.set(background, sprite.spriteFrame);
        const request = ++this.backgroundRequest;
        const epoch = this.visualEpoch;
        const spec = index >= 0 && index <= 3 ? CLUB_BACKGROUND_SKINS[index] : undefined;
        const frame = spec ? await this.loadClubSkinSpriteFrameFromBundles(spec) : this.authoredClubBackgrounds.get(background);
        if (epoch !== this.visualEpoch || request !== this.backgroundRequest || !sprite.node.isValid) return false;
        if (!frame) throw new Error('对应的亲友圈背景图片加载失败');
        this.setSpriteFrame(sprite, frame);
        return true;
    }

    private applyTable(index: number): void {
        const roomList = this.activeForm ? this.findMainNode(this.activeForm, 'RoomList') : null;
        const sprite = roomList
            ? this.findDescendant(roomList, 'demo')?.getComponent(Sprite)
            : null;
        if (!sprite) {
            this.renderRooms();
            return;
        }
        const epoch = this.visualEpoch;
        const spec = CLUB_TABLE_SKINS[index];
        if (!spec) {
            this.renderRooms();
            return;
        }
        this.loadClubSkinSpriteFrame(spec, (frame) => {
            if (epoch !== this.visualEpoch || !sprite.node.isValid) return;
            if (frame) this.setSpriteFrame(sprite, frame);
            this.renderRooms();
        });
    }

    private loadClubSkinSpriteFrame(spec: ClubSkinSpriteSpec, onComplete: (frame: SpriteFrame | null) => void): void {
        void this.loadClubSkinSpriteFrameFromBundles(spec).then((frame) => {
            if (!frame) console.warn(`[ClubSkin] missing sprite frame: ${spec.label}`);
            onComplete(frame);
        });
    }

    private async loadClubSkinSpriteFrameFromBundles(spec: ClubSkinSpriteSpec): Promise<SpriteFrame | null> {
        for (const bundleName of CLUB_SKIN_BUNDLE_FALLBACKS) {
            const bundle = await this.loadSkinBundle(bundleName);
            if (!bundle) continue;
            const inClub = spec.bundlePath.startsWith('Texture/') ? spec.bundlePath : `Atlas/${spec.bundlePath}`;
            const assetPath = bundleName === 'club' ? inClub : `Club/${inClub}`;
            const frame = await this.loadSpriteFrameFromBundle(bundle, assetPath);
            if (frame) return frame;
        }
        return this.loadSpriteFrameByUuid(spec.spriteUuid);
    }

    private loadSkinBundle(name: string): Promise<AssetManager.Bundle | null> {
        const existing = assetManager.getBundle(name);
        if (existing) return Promise.resolve(existing);
        const pending = this.skinBundleLoading.get(name);
        if (pending) return pending;
        const task = new Promise<AssetManager.Bundle | null>((resolve) => {
            assetManager.loadBundle(name, (error, bundle) => {
                this.skinBundleLoading.delete(name);
                resolve(error || !bundle ? null : bundle);
            });
        });
        this.skinBundleLoading.set(name, task);
        return task;
    }

    private loadSpriteFrameFromBundle(bundle: AssetManager.Bundle, path: string): Promise<SpriteFrame | null> {
        return new Promise((resolve) => {
            bundle.load(path, SpriteFrame, (error, frame) => resolve(error || !frame ? null : frame));
        });
    }

    private loadSpriteFrameByUuid(uuid: string): Promise<SpriteFrame | null> {
        return new Promise((resolve) => {
            assetManager.loadAny<SpriteFrame>(uuid, (error, frame) => {
                resolve(error || !(frame instanceof SpriteFrame) ? null : frame);
            });
        });
    }

    private setSpriteFrame(sprite: Sprite, frame: SpriteFrame): void {
        const transform = sprite.node.getComponent(UITransform);
        const width = transform?.contentSize.width ?? 0;
        const height = transform?.contentSize.height ?? 0;
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.spriteFrame = frame;
        if (transform && width > 0 && height > 0) transform.setContentSize(width, height);
    }

    private bindModalClose(form: LegacyForm, path: string): void {
        this.blockInput(form.node);
        const visit = (node: Node): void => {
            if (['btn_close', 'btn_back', 'btn_closeshare', 'btn_bg'].includes(node.name)) {
                this.onClick(node, () => this.forms.close(path));
            }
            for (const child of node.children) visit(child);
        };
        visit(form.node);
    }

    private bindRoomDetailModal(form: LegacyForm): void {
        this.blockInput(form.node);
        const close = form.node.getChildByPath('Popup/Btn_Close');
        if (!close?.getComponent(Button)) {
            console.error('[ClubRoomJoin] missing Button at Popup/Btn_Close');
            return;
        }
        this.onClick(close, () => this.forms.closeAfterPointer('ui/club/UIClubRoomJoin'));
        const join = form.node.getChildByPath('Btns/Btn_Join');
        if (!join?.getComponent(Button)) {
            console.warn('[ClubRoomJoin] missing Button at Btns/Btn_Join');
        } else {
            this.onClick(join, () => this.joinRoomFromDetail());
        }
        const table = form.node.getChildByPath('TableNode');
        if (table) {
            const tableButton = table.getComponent(Button);
            if (tableButton) tableButton.enabled = false;
            const enterFromTable = (event: EventTouch): void => {
                let target = event.target instanceof Node ? event.target : null;
                while (target && target !== table) {
                    if (target.getComponent(Button)) return;
                    target = target.parent;
                }
                if (target === table) this.joinRoomFromDetail();
            };
            table.on(Node.EventType.TOUCH_END, enterFromTable);
            this.disposers.push(() => {
                if (table.isValid) table.off(Node.EventType.TOUCH_END, enterFromTable);
            });
        } else {
            console.warn('[ClubRoomJoin] missing TableNode for room entry');
        }
        const invite = form.node.getChildByPath('Btns/Btn_InviteUser');
        if (!invite?.getComponent(Button)) {
            console.warn('[ClubRoomJoin] missing Button at Btns/Btn_InviteUser');
        } else {
            this.onClick(invite, () => this.inviteRoomFromDetail());
        }
    }

    private bindClubFindRoom(form: LegacyForm): void {
        if (this.clubFindRoomBindings.has(form.node)) return;
        const popup = form.node.getChildByPath('Popup');
        const close = popup?.getChildByPath('Btn_Close') ?? null;
        const input = form.node.getChildByPath('Room/EditBox')?.getComponent(EditBox) ?? null;
        const find = form.node.getChildByPath('Btn_Find') ?? null;
        if (!close?.getComponent(Button) || !input || !find?.getComponent(Button)) {
            throw new Error('[ClubFindRoom] required current controls missing');
        }
        this.clubFindRoomBindings.add(form.node);
        this.blockInput(form.node);
        this.onPointerClose(close, 'ui/club/ClubFindRoom');
        this.onClick(find, () => { void this.findAuthoritativeClubRoom(input.string); });
    }

    private async findAuthoritativeClubRoom(raw: string): Promise<void> {
        const query = raw.trim();
        if (!query) { await this.forms.show('UIMessage_Drift', null, null, '请输入房间ID或备注'); return; }
        if (this.clubFindRoomRequest) return;
        const token = Symbol('club-find-room');
        const revision = ++this.clubFindRoomRevision;
        this.clubFindRoomRequest = token;
        try {
            const context = this.currentClubContext();
            const room = await this.client.request<ClubRoom>('club.CClubFindRoom', {
                clubId: this.clubId(), unionId: Number(context.unionId ?? 0), query,
            });
            if (this.clubFindRoomRequest !== token || this.clubFindRoomRevision !== revision) return;
            const roomId = Number(room?.roomId ?? room?.roomID ?? 0);
            const status = String(room?.state ?? room?.status ?? 'OPEN').toUpperCase();
            const positions = Array.isArray(room?.posList) ? room.posList.length : Number(room?.playerCount ?? room?.playingCount ?? 0);
            const capacity = Number(room?.maxPlayers ?? room?.playerNum ?? room?.size ?? 0);
            const joinable = Number.isSafeInteger(roomId) && roomId > 0
                && !room?.hidden && !room?.isHidden && !room?.isHide && !room?.isClose
                && (status === 'OPEN' || status === 'WAITING') && (capacity <= 0 || positions < capacity);
            if (!joinable) { await this.forms.show('UIMessage_Drift', null, null, '当前亲友圈未找到可加入的房间'); return; }
            this.forms.closeAfterPointer('ui/club/ClubFindRoom');
            this.mainNode.emit('legacy-club-join-room', { ...room, clubId: context.clubId,
                unionId: context.unionId, playerId: this.playerId, roomId });
        } catch (error: unknown) {
            if (this.clubFindRoomRequest === token && this.clubFindRoomRevision === revision) {
                const message = error && typeof error === 'object' && 'message' in error
                    ? String((error as { message?: unknown }).message ?? '') : '';
                await this.forms.show('UIMessage_Drift', null, null, message || '查找房间失败，请稍后重试');
            }
        } finally {
            if (this.clubFindRoomRequest === token) this.clubFindRoomRequest = null;
        }
    }

    private bindUnionNone(form: LegacyForm): void {
        if (this.unionNoneBindings.has(form.node)) return;
        this.unionNoneBindings.add(form.node);
        this.blockInput(form.node);
        this.onPointerClose(this.findDescendant(form.node, 'Btn_Close'), 'ui/club/UIUnionNone');
        this.onClick(this.findDescendant(form.node, 'Btn_Create'), () => {
            if (Number(this.club?.minister ?? 0) !== 2) {
                void this.forms.show('UIMessage_Drift', null, null, '只有圈主可以创建联盟');
                return;
            }
            this.forms.closeAfterPointer('ui/club/UIUnionNone');
            void this.forms.show('ui/club/UIUnionCreate', {
                clubId: this.clubId(),
                onCreated: async (createdClub: Record<string, unknown>, union: Record<string, unknown>) => {
                    const club = createdClub as LegacyClubDetail;
                    if (this.club) Object.assign(this.club, createdClub);
                    if (this.activeForm) this.applyClubModeVisibility(this.activeForm);
                    await this.switchRoomScopeProjection('创建联盟后的房间作用域切换');
                    await this.forms.show('ui/club/UnionMgr', {
                        ...(this.club ?? club),
                        unionName: String(club.unionName ?? union.name ?? ''),
                        unionSign: Number(club.unionSign ?? union.unionSign ?? 0),
                    });
                },
            });
        });
        this.onClick(this.findDescendant(form.node, 'Btn_Join'), () => {
            this.forms.closeAfterPointer('ui/club/UIUnionNone');
            void this.forms.show('ui/club/UIJoinUnion', this.clubId());
        });
    }

    private async openUnionEntry(): Promise<void> {
        const clubId = this.clubId();
        if (clubId <= 0) return;
        try {
            const detail = await this.refreshCurrentClub(clubId);
            const context = this.currentClubContext();
            const path = context.unionId > 0 ? 'ui/club/UnionMgr' : 'ui/club/UIUnionNone';
            void this.forms.show(path, {
                ...detail,
                ...context,
                onDissolved: () => this.handleUnionDissolved(clubId),
            });
        } catch (error) {
            await this.forms.show('UIMessage_Drift', null, null,
                error instanceof Error ? error.message : '刷新联盟状态失败，请稍后重试');
        }
    }

    private async handleUnionDissolved(expectedClubId: number): Promise<void> {
        if (this.clubId() !== expectedClubId) return;
        // The dissolve command has committed already. Clear the routing fields first so
        // a delayed read projection can never reopen the obsolete union manager.
        if (this.club) Object.assign(this.club, { unionId: 0, unionSign: 0, unionName: '', unionPostType: 0 });
        if (this.activeForm) this.applyClubModeVisibility(this.activeForm);
        try {
            await this.refreshCurrentClub(expectedClubId);
            await this.switchRoomScopeProjection('解散联盟后的房间作用域切换');
        } catch {
            this.persistCurrentClub();
            await this.switchRoomScopeProjection('解散联盟后的房间作用域恢复');
        }
    }

    private async switchRoomScopeProjection(source: string): Promise<void> {
        if (!this.activeForm?.node.isValid) return;
        // Never render the previous mode while the new authoritative scope is loading.
        this.rooms = [];
        this.selectedGameFilter = '';
        this.selectedRoomFilter = null;
        this.renderRoomTabs();
        this.renderRooms();
        console.info('[ClubRoomScope] switch', {
            clubId: this.clubId(), unionId: Number(this.club?.unionId ?? 0), source,
        });
        await this.restoreAuthoritativeTemplates(this.clubId(), source);
    }

    private currentClubDetailRead(expectedClubId = this.clubId()): ClubDetailRead | null {
        const form = this.activeForm;
        if (!form?.node.isValid || !form.isShown() || expectedClubId <= 0 || this.clubId() !== expectedClubId) return null;
        return { form, clubId: expectedClubId, generation: this.clubDetailGeneration, sequence: ++this.clubDetailReadSequence };
    }

    private invalidateClubDetailReads(): void {
        this.clubDetailGeneration += 1;
        this.clubRoleRefreshFlight = null;
    }

    private currentClubDetailMatches(read: ClubDetailRead, detail: LegacyClubDetail): boolean {
        return Boolean(detail) && this.activeForm === read.form && read.form.node.isValid && read.form.isShown()
            && this.clubDetailGeneration === read.generation && this.clubId() === read.clubId
            && Number(detail.id ?? detail.clubId ?? detail.clubID ?? 0) === read.clubId;
    }

    private clubRoleSignature(): string {
        return `${this.clubMinister()}:${this.isCaptain()}:${Number(this.club?.unionPostType ?? 0)}`;
    }

    private commitClubDetail(read: ClubDetailRead, detail: LegacyClubDetail, mode: 'full' | 'balance' | 'roles'): void {
        if (!this.currentClubDetailMatches(read, detail)) return;
        if (this.retainedReturnRoleRefreshPending && Number(detail.unionId ?? 0) !== Number(this.club?.unionId ?? 0)) {
            this.leaveRevokedRetainedClub(read.form);
            return;
        }
        const previousRoles = this.clubRoleSignature();
        // A wake-up changes no template, skin, balance, room or seat projection.
        // Even a slower, older balance read must not restore old role flags.
        const { minister, myisminister, isPromotionManage, levelPromotion, unionPostType, ...other } = detail;
        if (mode !== 'roles') this.club = { ...(this.club ?? {}), ...other, id: read.clubId };
        let confirmedRetainedRoles = false;
        if (read.sequence > this.clubRoleAppliedSequence
            && (minister === 0 || minister === 1 || minister === 2 || minister === 3)
            && typeof isPromotionManage === 'boolean'
            && Number.isSafeInteger(levelPromotion) && Number(levelPromotion) >= 0
            && Number.isSafeInteger(unionPostType)) {
            this.clubRoleAppliedSequence = read.sequence;
            this.club = { ...(this.club ?? {}), minister, myisminister: myisminister ?? minister, isPromotionManage, levelPromotion, unionPostType };
            confirmedRetainedRoles = this.retainedReturnRoleRefreshPending;
            this.retainedReturnRoleRefreshPending = false;
        }
        if (mode === 'full' && this.club) this.applyAuthoritativeUnionSkin(this.club);
        if (mode === 'full' || confirmedRetainedRoles || previousRoles !== this.clubRoleSignature()) {
            this.persistCurrentClub();
            this.applyClubModeVisibility(read.form);
        }
        if (mode === 'balance') this.setClubCent(Number(detail.clubCent ?? 0));
    }

    private async refreshCurrentClub(expectedClubId: number): Promise<LegacyClubDetail> {
        const read = this.currentClubDetailRead(expectedClubId);
        const detail = await this.client.request<LegacyClubDetail>('club.CGetClubListById', { clubId: expectedClubId });
        if (read) this.commitClubDetail(read, detail, 'full');
        return detail;
    }

    private queueClubRoleRefresh(): void {
        const active = this.currentClubDetailRead();
        if (!active) return;
        if (this.clubRoleRefreshFlight?.generation === active.generation) {
            this.clubRoleRefreshFlight.dirty = true;
            return;
        }
        const flight = { generation: active.generation, dirty: false };
        this.clubRoleRefreshFlight = flight;
        void (async () => {
            let next: ClubDetailRead | null = active;
            do {
                flight.dirty = false;
                const read = next;
                if (!read || this.clubRoleRefreshFlight !== flight || read.generation !== flight.generation) return;
                try {
                    const detail = await this.client.request<LegacyClubDetail>('club.CGetClubListById', { clubId: read.clubId });
                    this.commitClubDetail(read, detail, 'roles');
                } catch {
                    // Leave the last authoritative projection; normal reconnect re-reads it.
                }
                next = flight.dirty ? this.currentClubDetailRead(active.clubId) : null;
            } while (next);
        })().finally(() => {
            if (this.clubRoleRefreshFlight === flight) this.clubRoleRefreshFlight = null;
        });
    }

    private persistCurrentClub(): void {
        if (!this.club) return;
        sys.localStorage.setItem(`legacy_last_club_${this.playerId}`, JSON.stringify(this.club));
    }

    private registerQuickJoinForm(): void {
        const path = CLUB_QUICK_JOIN_PATH;
        this.forms.register(path, { zOrder: 9, lifecycle: {
            onCreate: (form) => {
                adaptClubModalLandscape(form.node, 'mask');
                this.blockInput(form.node);
                const closeButton = form.find('Pop/Btn_Close');
                this.onClick(closeButton, () => this.forms.close(path));
            },
            onShow: (form, value) => {
                adaptClubModalLandscape(form.node, 'mask');
                void this.showQuickJoin(form, path, value as { id?: number; clubId?: number; unionId?: number });
            },
            onClose: () => { this.quickJoinEpoch += 1; this.clearQuickRoomListeners(); },
        }});
    }

    private async showQuickJoin(
        form: LegacyForm,
        formPath: string,
        context: { id?: number; clubId?: number; unionId?: number },
    ): Promise<void> {
        this.clearQuickRoomListeners();
        const setQuickJoinState = (state: 'loading' | 'content' | 'empty' | 'error'): void => {
            const content = form.find('Viwe/Content');
            if (content) content.active = state === 'content';
        };
        const epoch = ++this.quickJoinEpoch;
        setQuickJoinState('loading');
        const clubId = Number(context?.clubId ?? context?.id ?? this.clubId());
        const unionId = Number(context?.unionId ?? this.club?.unionId ?? 0);
        try {
            const packet = unionId > 0 ? 'union.CUnionRoomConfigItemList' : 'club.CClubRoomConfigItemList';
            const response = await this.client.request<unknown>(packet, {
                clubId, unionId: unionId || undefined,
            });
            if (epoch !== this.quickJoinEpoch || !form.node.isValid || !form.isShown()) return;
            const configs = this.templateRoomArray(response);
            const template = form.find('Viwe/Demo');
            const layout = form.find('Viwe/Content');
            if (!template || !layout) return;
            for (const child of [...layout.children]) child.destroy();
            template.active = false;
            const selected = unionId > 0
                ? String(sys.localStorage.getItem(`mywanfa_${unionId}_${clubId}`) ?? '')
                    .split(',').map(Number).filter((value) => value > 0)
                : [];
            let selectedConfigs = selected.length > 0
                ? configs.filter((config) => selected.includes(Number(config.tagId ?? 0)))
                : configs;
            setQuickJoinState(selectedConfigs.length > 0 ? 'content' : 'empty');
            const recentRoom = this.readRecentQuickJoinRoom(clubId, unionId);
            const visibleRecentConfigKey = recentRoom
                ? authoritativeQuickStartTemplateCode(uniqueEnabledQuickStartTemplate(configs, recentRoom)) : '';
            let selectedBadgeAssigned = false;
            for (const config of selectedConfigs) {
                const tagId = Number(config.tagId ?? 0);
                const node = instantiate(template);
                node.name = `quick_room_${tagId}`;
                node.active = true;
                const rowButtonPath = 'Btn_Rooom';
                const roomNamePath = `${rowButtonPath}/RoomName`;
                const roomInfoPath = `${rowButtonPath}/RoomInfo`;
                const tagPath = `${rowButtonPath}/Sort`;
                this.setLabel(node, roomNamePath,
                    String(config.name ?? config.roomName ?? this.gameNames.get(Number(config.gameId ?? 0)) ?? ''));
                this.setLabel(node, roomInfoPath,
                    this.quickRoomInfo(config));
                this.setLabel(node, tagPath, String(tagId));
                const sort = node.getChildByPath(tagPath);
                if (sort) {
                    const configKey = authoritativeQuickStartTemplateCode(config);
                    sort.active = Boolean(visibleRecentConfigKey)
                        && configKey === visibleRecentConfigKey && !selectedBadgeAssigned;
                    if (sort.active) selectedBadgeAssigned = true;
                }
                const button = node.getChildByName(rowButtonPath);
                const lock = button?.getChildByName('tip_lock');
                const password = String(config.password ?? '');
                if (lock) lock.active = password.length > 0;
                const listener = () => {
                    this.saveQuickJoinSelection(config, clubId);
                    this.refreshQuickJoinLabel();
                    if (password && !sys.localStorage.getItem(`password_${clubId}_${tagId}`)) {
                        void this.forms.show('ui/club/UIClubRoomPassword', config, clubId);
                        return;
                    }
                    this.emitQuickJoin(config, clubId, unionId);
                    this.forms.close(formPath);
                };
                if (button) {
                    button.on(Button.EventType.CLICK, listener);
                    this.quickRoomDisposers.push(() => {
                        if (button.isValid) button.off(Button.EventType.CLICK, listener);
                    });
                }
                layout.addChild(node);
            }
            layout.getComponent(Layout)?.updateLayout();
        } catch (error: unknown) {
            if (epoch !== this.quickJoinEpoch || !form.node.isValid || !form.isShown()) return;
            setQuickJoinState('error');
            await this.forms.show('UIMessage_Drift', null, null,
                error instanceof Error ? error.message : '快速加入玩法加载失败，请稍后重试');
        }
    }

    private async startQuickJoin(): Promise<void> {
        if (this.quickStartPending) return;
        const form = this.activeForm;
        const clubId = this.clubId();
        const unionId = Number(this.club?.unionId ?? 0);
        const visualEpoch = this.visualEpoch;
        if (!form?.isShown() || clubId <= 0) return;
        const epoch = ++this.quickStartEpoch;
        const current = (): boolean => this.activeForm === form && form.isShown() && this.visualEpoch === visualEpoch
            && this.quickStartEpoch === epoch && this.clubId() === clubId && Number(this.club?.unionId ?? 0) === unionId;
        this.quickStartPending = true;
        try {
            const recent = this.readRecentQuickJoinRoom(clubId, unionId);
            const gateway: RoomRuleMetadataGateway = this.hallRoomGateway;
            // Use our recently confirmed, same-scope desk snapshot on the common fast path.
            // The existing Lobby join still rechecks the user's real Hall membership.
            const cached = (!recent || this.closedReturnDesk?.roomId === recent.roomId
                || Date.now() >= this.retainedClubVerifiedUntil) ? [] : this.rooms.filter(room => quickStartRoomMatchesVisit(room, recent));
            if (cached.length === 1 && this.isOpenQuickStartDesk(cached[0]) && !this.isFullRoom(cached[0])
                && !this.isWaitingEntry(cached[0])) {
                this.emitQuickJoin(cached[0], clubId, unionId, false, true);
                return;
            }

            if (!gateway.readQuickStartMembership) throw new Error('大厅未确认当前房间，请稍后重试');
            const membership = await gateway.readQuickStartMembership();
            if (!current()) return;
            const packet = unionId > 0 ? 'union.CUnionGetAllRoomMin' : 'club.CClubGetAllRoomMin';
            const loadEntityDesks = async (): Promise<ClubRoom[]> => {
                const response = await this.client.request<unknown>(packet, { clubId, unionId: unionId || undefined });
                const values = response && typeof response === 'object' && !Array.isArray(response)
                    ? (response as Record<string, unknown>).roomList : response;
                if (!Array.isArray(values)) throw new Error('大厅未确认俱乐部房间列表，请稍后重试');
                return values.filter((value): value is ClubRoom => Boolean(value && typeof value === 'object'));
            };
            if (membership) {
                if (membership.scopeType !== 'CLUB' || membership.clubId !== clubId) {
                    throw new Error('你当前仍在其他房间，请先返回或退出原房');
                }
                // A union's shared list proves the seat belongs to this union surface;
                // a standalone club owns its Hall membership directly.
                const sameGame = (room: ClubRoom): boolean => Number(room.roomId ?? room.roomID ?? 0) === membership.roomId
                    && Number(room.gameId ?? 0) === membership.gameId && String(room.playVersion ?? '') === membership.playVersion;
                let matched = this.rooms.filter(sameGame);
                if (unionId > 0 && (matched.length !== 1 || Date.now() >= this.retainedClubVerifiedUntil)) {
                    matched = (await loadEntityDesks()).filter(sameGame);
                    if (!current()) return;
                }
                if (unionId > 0 && (matched.length !== 1 || this.isUnavailableQuickStartDesk(matched[0])
                    || Number(matched[0].unionId ?? unionId) !== unionId || Number(matched[0].clubId ?? clubId) !== clubId)) {
                    throw new Error('当前房间不属于此联盟的可进入桌卡');
                }
                const binding = CANONICAL_RUNTIME_METADATA_BINDINGS.filter(item => item.gameId === membership.gameId
                    && item.playVersion === membership.playVersion);
                if (binding.length !== 1) throw new Error('当前房间玩法身份未确认，请稍后重试');
                const currentRoom = { ...(matched.length === 1 ? matched[0] : {}), roomId: membership.roomId,
                    roomKey: membership.roomId, gameId: membership.gameId, gameCode: binding[0].gameCode,
                    game_code: binding[0].gameCode, family: binding[0].family, playVersion: membership.playVersion };
                this.setQuickStartLabel(matched.length === 1 ? this.roomDisplayName(matched[0]) : '快速开始');
                this.emitQuickJoin(currentRoom, clubId, unionId, true, true);
                return;
            }

            if (!recent) {
                await this.forms.show(CLUB_QUICK_JOIN_PATH, { clubId, unionId });
                return;
            }

            const matching = (await loadEntityDesks())
                .filter(room => Number(room.roomId ?? room.roomID ?? 0) === recent.roomId);
            if (!current()) return;
            if (matching.length > 1) throw new Error('最近房间身份不唯一，未进入房间');
            if (matching.length === 1) {
                const canonical = this.templateRoomArray(matching)[0];
                if (!canonical || !quickStartRoomMatchesVisit(canonical, recent)) {
                    throw new Error('最近房间身份已变化，未进入其他房间');
                }
                if (!this.isClosedQuickStartDesk(canonical)) {
                    if (!this.isOpenQuickStartDesk(canonical) || this.isFullRoom(canonical)) {
                        throw new Error('最近房间已满、已开始或暂不可加入，未进入其他房间');
                    }
                    this.emitQuickJoin(canonical, clubId, unionId, false, true);
                    return;
                }
            }

            // Only a confirmed visit with a stable template key may fall back to
            // a new desk. Check the current enabled list, never a similarly named table.
            const response = await requestAuthoritativeClubTemplates(this.client, clubId, unionId);
            if (!current()) return;
            const template = uniqueEnabledQuickStartTemplate(this.templateRoomArray(response), recent);
            if (!template) throw new Error('最近房间已关闭，原玩法不可用，请从选择入口重新选择');
            if (String(template.password ?? '').length > 0
                && !sys.localStorage.getItem(`password_${clubId}_${Number(template.tagId ?? 0)}`)) {
                await this.forms.show('ui/club/UIClubRoomPassword', template, clubId);
                return;
            }
            this.setQuickStartLabel(this.roomDisplayName(template));
            this.emitQuickJoin(template, clubId, unionId, false, true);
        } catch (error: unknown) {
            if (!current()) return;
            const message = error instanceof Error ? error.message : '快速开始房间加载失败，请稍后重试';
            await this.forms.show('UIMessage_Drift', null, null, message);
        } finally {
            if (epoch === this.quickStartEpoch) this.quickStartPending = false;
        }
    }

    private isUnavailableQuickStartDesk(room: ClubRoom): boolean {
        return this.isClosedQuickStartDesk(room) || Boolean(room.hidden || room.isHidden || room.isHide
            || room.disabled || room.isDisabled || room.enabled === false);
    }

    private isClosedQuickStartDesk(room: ClubRoom): boolean {
        return room.isClose === true || /^(?:CLOSED|DISSOLVED|EXPIRED|FINISHED)$/.test(String(room.state ?? room.status ?? '').trim().toUpperCase());
    }

    private isOpenQuickStartDesk(room: ClubRoom): boolean {
        return !this.isUnavailableQuickStartDesk(room) && /^(?:OPEN|WAITING)$/.test(String(room.state ?? room.status ?? '').trim().toUpperCase());
    }

    private openClubDynamic(): void {
        void this.forms.show('ui/club/ClubDynamic', {
            ...this.currentClubContext(), selfPid: this.playerId,
        });
    }

    /** Btn_Modify edits the authoritative template selected for quick join. */
    private async openQuickJoinRoomNameEditor(): Promise<void> {
        if (!this.canManageRooms()) {
            await this.forms.show('UIMessage_Drift', null, null, '当前账号没有修改房间配置的权限');
            return;
        }
        const selection = this.readQuickJoinSelection();
        if (!selection) {
            await this.forms.show('UIMessage_Drift', null, null, '请先选择快速加入的房间配置');
            return;
        }
        const template = this.findSelectedTemplate(selection);
        if (!template) {
            this.clearQuickJoinSelection();
            this.refreshQuickJoinLabel();
            await this.forms.show('UIMessage_Drift', null, null, '所选房间配置已失效，请重新选择');
            return;
        }
        const clubId = this.clubId();
        if (!Number.isSafeInteger(clubId) || clubId <= 0) {
            await this.forms.show('UIMessage_Drift', null, null, '俱乐部身份缺失，无法修改房间配置');
            return;
        }
        const gameIndex = this.firstPositiveInteger([
            template.gameIndex, template.configId, template.tagId, template.roomKey,
        ]);
        if (!gameIndex) {
            await this.forms.show('UIMessage_Drift', null, null, '房间配置身份缺失，无法修改');
            return;
        }
        let gameId: number;
        let gameCode: string;
        let family: string;
        let playVersion: string;
        try {
            const identity = requireCanonicalClubRoomProjection(template).client;
            gameId = identity.gameId;
            gameCode = identity.gameCode;
            family = identity.family;
            playVersion = identity.playVersion;
        } catch {
            await this.forms.show('UIMessage_Drift', null, null, '房间身份合同缺失或不匹配，无法修改');
            return;
        }
        const config = template.bRoomConfigure !== null && typeof template.bRoomConfigure === 'object'
            ? template.bRoomConfigure as Record<string, unknown>
            : template as Record<string, unknown>;
        const unionId = Number(this.club?.unionId ?? 0);
        try {
            await this.forms.show('ui/club/UnionRoomFee', {
                mode: unionId > 0 ? 'union' : 'club',
                clubId,
                unionId,
                roomKey: gameIndex,
                cfgData: { bRoomConfigure: { ...config, roomName: this.roomDisplayName(template) } },
                onTemplateSaved: async (savedRoom?: unknown) => {
                    const restored = await this.restoreAuthoritativeTemplates(
                        clubId, '修改快捷加入房间名称后的刷新', savedRoom,
                    );
                    if (!restored) return;
                    const current = this.findSelectedTemplate(selection);
                    if (current) this.saveQuickJoinSelection(current);
                    else this.clearQuickJoinSelection();
                    this.refreshQuickJoinLabel();
                },
            }, gameId, {
                ...config,
                gameIndex,
                gameId,
                gameCode,
                family,
                playVersion,
                roomName: this.roomDisplayName(template),
            });
        } catch (error: unknown) {
            await this.forms.show('UIMessage_Drift', null, null,
                error instanceof Error ? error.message : '房间名称编辑界面打开失败');
        }
    }

    private mostPopulatedRoomForTemplate(template: ClubRoom): ClubRoom | null {
        const candidates = this.rooms.filter((room) => Number(room.roomId ?? room.roomID ?? 0) > 0
            && this.sameRoomTemplate(room, template)
            && (Number(room.playerNum ?? 0) <= 0
                || this.occupiedRoomSeats(room) < Number(room.playerNum)));
        candidates.sort((left, right) => this.occupiedRoomSeats(right) - this.occupiedRoomSeats(left));
        return candidates[0] ?? null;
    }

    private occupiedRoomSeats(room: ClubRoom): number {
        return Array.isArray(room.posList)
            ? room.posList.filter((position) => Number((position as Record<string, unknown> | undefined)?.pid ?? 0) > 0).length
            : Number(room.occupiedCount ?? 0);
    }

    private isFullRoom(room: ClubRoom): boolean {
        const playerNum = Number(room.playerNum ?? 0);
        return Number(room.roomId ?? room.roomID ?? 0) > 0
            && playerNum > 0 && this.occupiedRoomSeats(room) >= playerNum;
    }

    private sameRoomTemplate(room: ClubRoom, template: ClubRoom): boolean {
        const roomTag = Number(room.tagId ?? room.configId ?? 0);
        const templateTag = Number(template.tagId ?? template.configId ?? 0);
        if (roomTag > 0 && templateTag > 0) return roomTag === templateTag;
        const roomCode = String(room.templateCode ?? room.clubTemplateCode ?? '').trim();
        const templateCode = String(template.templateCode ?? template.clubTemplateCode ?? '').trim();
        if (roomCode && templateCode) return roomCode === templateCode;
        return Number(room.gameId ?? 0) === Number(template.gameId ?? 0)
            && this.roomDisplayName(room) === this.roomDisplayName(template);
    }

    private findSelectedTemplate(selected: QuickJoinSelection): ClubRoom | null {
        const probe = selected as ClubRoom;
        return this.rooms.find((room) => Number(room.roomId ?? room.roomID ?? 0) <= 0
            && this.sameRoomTemplate(room, probe)) ?? null;
    }

    private quickJoinStorageKey(clubId = this.clubId()): string {
        return `club_quick_join_${this.playerId}_${clubId}`;
    }

    private readRecentQuickJoinRoom(clubId: number, unionId: number): ClubQuickStartVisit | null {
        return readClubQuickStartVisit(sys.localStorage, { accountId: this.internalAccountKey, clubId, unionId });
    }

    private saveQuickJoinSelection(config: ClubRoom, clubId = this.clubId()): void {
        const selection: QuickJoinSelection = {
            roomKey: String(config.roomKey ?? config.tagId ?? config.configId ?? ''),
            roomName: this.roomDisplayName(config),
            tagId: Number(config.tagId ?? 0) || undefined,
            configId: Number(config.configId ?? 0) || undefined,
            templateCode: String(config.templateCode ?? config.clubTemplateCode ?? '') || undefined,
            gameId: config.gameId,
            gameCode: this.roomGameCode(config) || undefined,
        };
        sys.localStorage.setItem(this.quickJoinStorageKey(clubId), JSON.stringify(selection));
    }

    private readQuickJoinSelection(clubId = this.clubId()): QuickJoinSelection | null {
        const raw = sys.localStorage.getItem(this.quickJoinStorageKey(clubId));
        if (!raw) return null;
        try {
            const selection = JSON.parse(raw) as QuickJoinSelection;
            return selection && selection.roomKey !== undefined && selection.roomName ? selection : null;
        } catch {
            return null;
        }
    }

    private clearQuickJoinSelection(): void {
        sys.localStorage.removeItem(this.quickJoinStorageKey());
    }

    private refreshQuickJoinLabel(): void {
        const visit = this.readRecentQuickJoinRoom(this.clubId(), Number(this.club?.unionId ?? 0));
        this.setQuickStartLabel(visit?.roomName || '快速开始');
    }

    private setQuickStartLabel(label: string): void {
        if (!this.activeForm) return;
        this.setDescendantLabel(this.findMainNode(this.activeForm, 'Btn_QuickJoin') ?? this.activeForm.node,
            'Lb_RoomName', label);
    }

    private emitQuickJoin(config: ClubRoom, clubId: number, unionId: number,
        resumeSeat = false, quickStart = false): boolean {
        const tagId = Number(config.tagId ?? 0);
        const storedPassword = sys.localStorage.getItem(`password_${clubId}_${tagId}`) ?? '';
        try {
            const canonicalIdentity = requireCanonicalClubRoomProjection(config);
            this.mainNode.emit('legacy-club-join-room', {
                ...config,
                gameName: this.roomGameCode(config) || config.gameName,
                clubId, unionId, password: storedPassword, quickJoin: true, quickStart, quickJoinResumeSeat: resumeSeat,
                canonicalIdentity: canonicalIdentity.client,
                waitingEntry: !resumeSeat && this.isWaitingEntry(config),
            });
            return true;
        } catch (error: unknown) {
            void this.forms.show('UIMessage_Drift', null, null,
                error instanceof Error ? error.message : '房间身份合同缺失或不匹配，已拒绝进入');
            return false;
        }
    }

    private quickRoomInfo(config: ClubRoom): string {
        const size = Number(config.size ?? config.playerNum ?? 0);
        const setCount = Number(config.setCount ?? 0);
        if (setCount > 100 && setCount < 200) return `${size}人/${size * (setCount % 100)}庄`;
        if (setCount === 201) return `${size}人/1拷`;
        if (setCount === 310) return `${size}人/1课:10分`;
        if (setCount === 311) return `${size}人/1课:100分`;
        if (setCount === 312) return `${size}人/局麻`;
        return `${size}人/${setCount}局`;
    }

    private showClubBox(form: LegacyForm): void {
        this.closeClubBox();
        this.clubSafeBoxController = new ClubSafeBoxController(
            form.node,
            new ClubBoxGateway(this.client, this.clubId()),
            { id: this.playerId, name: this.playerName },
            {
                close: () => this.forms.close('ui/club/ClubSafeBox'),
                requestAmount: (operation, maximum) => this.requestClubBoxAmount(form, operation, maximum),
                notify: async (message) => {
                    await this.forms.show('UIMessage_Drift', null, null, message);
                },
                report: (error) => {
                    void this.forms.show('UIMessage_Drift', null, null,
                        error instanceof Error ? error.message : '保险箱操作失败');
                },
            },
        );
        this.clubSafeBoxController.install();
    }

    private requestClubBoxAmount(
        form: LegacyForm,
        operation: ClubBoxOperation,
        maximum: number,
    ): Promise<number | null> {
        this.cancelClubBoxAmount();
        let value = '';
        return new Promise((resolve) => {
            let settled = false;
            const finish = (result: number | null): void => {
                if (settled) return;
                settled = true;
                this.clubBoxAmountResolver = null;
                this.clubBoxNumKey?.dispose();
                this.clubBoxNumKey = null;
                resolve(result);
            };
            this.clubBoxAmountResolver = finish;
            const maxDigits = Math.max(1, Math.min(12, String(Math.max(0, Math.trunc(maximum))).length));
            void this.clubBoxNumKeyService.open(form.node, () => this.forms.loadCommonNumKey(), {
                close: () => finish(null),
                confirm: () => finish(value ? Number(value) : null),
            }, {
                digitCount: maxDigits,
                maxDigits,
                value: () => value,
                setValue: next => { value = next; },
            }, {
                title: `${operation === 'store' ? '存入' : '取出'}积分（最多${maximum}）`,
            }).then((handle) => {
                if (settled) {
                    handle?.dispose();
                    return;
                }
                if (!handle) {
                    finish(null);
                    return;
                }
                this.clubBoxNumKey = handle;
            }).catch((error: unknown) => {
                finish(null);
                void this.forms.show('UIMessage_Drift', null, null,
                    error instanceof Error ? error.message : '数字键盘加载失败');
            });
        });
    }

    private cancelClubBoxAmount(): void {
        const resolve = this.clubBoxAmountResolver;
        this.clubBoxAmountResolver = null;
        if (resolve) resolve(null);
        this.clubBoxNumKey?.dispose();
        this.clubBoxNumKey = null;
    }

    private closeClubBox(): void {
        this.cancelClubBoxAmount();
        this.clubSafeBoxController?.dispose();
        this.clubSafeBoxController = null;
    }

    private openRoomManagement(): void {
        if (!this.canManageRooms()) return;
        const clubId = this.clubId();
        const unionId = Number(this.club?.unionId ?? 0);
        if (unionId <= 0) {
            const path = 'ui/club/ClubRooms';
            void this.forms.show(path, {
                ...(this.club ?? {}), id: clubId, clubId,
                onTemplateSaved: async (savedRoom?: unknown) => {
                    this.forms.close(path);
                    await this.restoreAuthoritativeTemplates(clubId, '保存俱乐部模板后的刷新', savedRoom);
                },
                onTemplateChanged: async (enabledRoom?: unknown) => {
                    await this.restoreAuthoritativeTemplates(clubId, '俱乐部模板状态刷新', enabledRoom);
                },
            });
            return;
        }
        const path = 'ui/club/UnionMgr';
        void this.forms.show(path, {
            ...(this.club ?? {}),
            id: clubId,
            clubId,
            unionId,
            defaultPage: 'btn_Wanfa',
            onTemplateSaved: async (savedRoom?: unknown) => {
                this.forms.close(path);
                await this.restoreAuthoritativeTemplates(clubId, '保存联盟模板后的刷新', savedRoom);
            },
        });
    }

    public async restoreAuthoritativeTemplates(
        expectedClubId = this.clubId(),
        source = '俱乐部模板恢复',
        savedRoom?: unknown,
        waitForPresentation?: { unionId?: number; preparedTemplates?: PreparedClubTemplates },
    ): Promise<boolean> {
        const clubId = this.clubId();
        if (!this.activeForm?.node.isValid || clubId <= 0 || clubId !== expectedClubId) return false;
        const generation = ++this.templateRestoreGeneration;
        const previousUnionId = Number(this.club?.unionId ?? 0);
        const roomList = this.findMainNode(this.activeForm, 'RoomList');
        const mark = roomList?.getChildByName('Mark') ?? null;
        const hasRenderedSnapshot = this.rooms.length > 0;
        // Reconnect refreshes must not blank the last authoritative desk snapshot.
        // The replacement is rendered atomically after both club and template reads succeed.
        if (mark && !hasRenderedSnapshot) this.setCollectionState(mark, 'loading');
        try {
            // A return/reconnect can carry an older unionId from local storage. Resolve
            // current club membership first so the snapshot packet and unionId agree.
            const prepared = waitForPresentation?.preparedTemplates;
            const usePrepared = prepared?.clubId === clubId && prepared.unionId === previousUnionId
                && Number(this.club?.id) === clubId;
            const detail = usePrepared ? this.club!
                : await this.client.request<LegacyClubDetail>('club.CGetClubListById', { clubId });
            if (generation !== this.templateRestoreGeneration || this.clubId() !== clubId
                || !this.activeForm?.node.isValid) return false;
            if (waitForPresentation?.unionId !== undefined && Number(detail.unionId ?? 0) !== waitForPresentation.unionId) {
                throw new Error('原联盟入口已不可用');
            }
            this.club = { ...(this.club ?? {}), ...detail, id: clubId };
            this.applyClubModeVisibility(this.activeForm);
            const unionId = Number(this.club.unionId ?? 0);
            const result = await (usePrepared ? prepared.data
                : requestAuthoritativeClubTemplates(this.client, clubId, unionId));
            if (generation !== this.templateRestoreGeneration || this.clubId() !== clubId
                || !this.activeForm?.node.isValid) return false;
            // Only the enabled room-config projection can supply idle desks. An
            // empty list is valid; management/save responses may contain disabled rows.
            const templates = await Promise.all(this.templateRoomArray(result).map(room => this.withXmlTemplateDimensions(room)));
            if (generation !== this.templateRestoreGeneration || this.clubId() !== clubId
                || Number(this.club?.unionId ?? 0) !== unionId || !this.activeForm?.node.isValid) return false;
            const cachedActive = previousUnionId === unionId
                ? this.rooms.filter(room => Number(room.roomId ?? room.roomID ?? 0) > 0) : [];
            this.rooms = this.mergeLobbyRooms(templates, cachedActive);
            const saved = this.templateRoomArray(savedRoom)[0];
            const visible = saved && templates.find(room => String(room.roomKey) === String(saved.roomKey));
            if (visible && !this.roomsForCurrentFilter().includes(visible)) {
                this.selectedGameFilter = this.gameFilterKey(visible);
                this.selectedRoomFilter = null;
                this.saveGameTabSelection(this.selectedGameFilter);
                this.saveRoomTabSelection('');
            }
            this.renderRoomTabs();
            this.renderRooms();
            if (waitForPresentation) {
                const ready = await this.waitForClubDesks();
                if (!ready || !this.activeForm?.node.isValid || this.clubId() !== clubId
                    || Number(this.club?.unionId ?? 0) !== unionId) return false;
                if (prepared) this.startClubCentRefresh(false);
            }
            // Publish the idle desks now. The existing live-room refresh fills
            // in the separate Hall projection without blanking known same-scope desks.
            void this.refreshActiveRooms();
            return true;
        } catch (error: unknown) {
            if (generation !== this.templateRestoreGeneration || this.clubId() !== clubId
                || !this.activeForm?.node.isValid) return false;
            if (mark?.isValid) this.setCollectionState(mark, hasRenderedSnapshot ? 'content' : 'error');
            await this.forms.show('UIMessage_Drift', null, null,
                error instanceof Error ? error.message : `${source}失败，请稍后重试`);
            return false;
        }
    }

    private restoreTemplatesAfterReconnect(): void {
        const expectedClubId = this.clubId();
        const generation = this.clubDetailGeneration;
        // StableTransportFacade invokes reconnect listeners while the candidate is
        // still RECOVERING. Defer this UI projection read until the slot commits READY;
        // otherwise a transient recovery-phase query failure leaves no later refresh.
        globalThis.setTimeout(() => {
            if (generation === this.clubDetailGeneration && this.clubId() === expectedClubId) this.queueClubRoleRefresh();
            void this.restoreAuthoritativeTemplates(expectedClubId, '断线重连后的俱乐部模板恢复');
        }, 0);
    }

    private templateRoomArray(body: unknown): ClubRoom[] {
        let source: unknown = body;
        if (body && typeof body === 'object' && !Array.isArray(body)) {
            const packet = body as Record<string, unknown>;
            source = packet.clubCreateGameSets ?? packet.roomList ?? packet.data ?? packet.result ?? [body];
            if (source !== body && source && typeof source === 'object' && !Array.isArray(source)) {
                return this.templateRoomArray(source);
            }
        }
        if (!Array.isArray(source)) return [];
        return source.flatMap((value): ClubRoom[] => {
            if (!value || typeof value !== 'object') return [];
            const room = value as Record<string, unknown>;
            const config = room.bRoomConfigure && typeof room.bRoomConfigure === 'object'
                ? room.bRoomConfigure as Record<string, unknown> : {};
            let rules: Record<string, unknown> = {};
            if (room.rules && typeof room.rules === 'object') rules = room.rules as Record<string, unknown>;
            else if (typeof room.rules === 'string') {
                try {
                    const decoded = JSON.parse(room.rules) as unknown;
                    if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) {
                        rules = decoded as Record<string, unknown>;
                    }
                } catch {
                    rules = {};
                }
            }
            const base = config.baseCreateRoom && typeof config.baseCreateRoom === 'object'
                ? config.baseCreateRoom as Record<string, unknown> : {};
            const clubConfig = config.clubRoomCfg && typeof config.clubRoomCfg === 'object'
                ? config.clubRoomCfg as Record<string, unknown> : {};
            // Legacy CClubGetCreateGameSet wraps the playable fields in
            // bRoomConfigure.baseCreateRoom. Flatten that authoritative packet before
            // selecting a desk variant; otherwise playerNum becomes 0 and the desk is discarded.
            const normalized = { ...rules, ...clubConfig, ...base, ...config, ...room } as ClubRoom;
            const roomKey = [room.roomKey, room.configId, room.id, room.gameIndex,
                base.gameIndex, config.gameIndex, clubConfig.roomKey, room.tagId]
                .find((candidate) => this.isUsableTemplateKey(candidate));
            if (roomKey === undefined) return [];
            const primaryGameCode = this.firstNonEmptyString([
                room.gameCode, config.gameCode, base.gameCode, rules.gameCode,
            ]).toLowerCase();
            const secondaryGameCode = this.firstNonEmptyString([
                room.game_code, config.game_code, base.game_code, rules.game_code,
            ]).toLowerCase();
            let gameCode = primaryGameCode || secondaryGameCode;
            let gameId = this.firstPositiveInteger([
                room.gameId, config.gameId, base.gameId, rules.gameId,
            ]) ?? 0;
            // Explicit identity fields are evidence and are never rewritten. Only
            // a genuinely absent side may be completed from the generated runtime
            // authority: exact code -> id, or a uniquely mapped explicit id -> code.
            if (gameId <= 0 && gameCode) gameId = CATALOG_GAME_METADATA[gameCode]?.gameId ?? 0;
            if (!gameCode && gameId > 0) {
                const codeMatches = Object.entries(CATALOG_GAME_METADATA)
                    .filter(([, candidate]) => candidate.gameId === gameId);
                if (codeMatches.length === 1) gameCode = codeMatches[0][0];
            }
            // The lightweight Club template projection is allowed to omit runtime
            // routing metadata, but it may not invent or contradict it. Complete
            // only absent fields from the generated runtime registry after the exact
            // gameId/gameCode pair is known. Explicit mismatches remain untouched so
            // requireCanonicalClubRoomProjection still rejects them at the boundary.
            const codeConflict = Boolean(primaryGameCode && secondaryGameCode
                && primaryGameCode !== secondaryGameCode);
            const canonicalBinding = codeConflict ? undefined
                : CANONICAL_RUNTIME_METADATA_BINDINGS.find(candidate =>
                    candidate.gameId === gameId && candidate.gameCode === gameCode);
            return [{
                ...normalized,
                roomKey: roomKey as number | string,
                roomName: String(room.roomName ?? room.name ?? base.roomName ?? config.roomName ?? ''),
                gameCode: gameCode || undefined,
                game_code: secondaryGameCode || undefined,
                gameName: gameCode || String(room.gameName ?? room.gameType ?? config.gameType ?? ''),
                gameId,
                family: this.firstNonEmptyString([normalized.family, normalized.playFamily])
                    || canonicalBinding?.family,
                playVersion: this.firstNonEmptyString([normalized.playVersion])
                    || canonicalBinding?.playVersion,
                playerNum: this.firstPositiveInteger([
                    room.playerNum, room.size, room.playerCount, room.renshu, room.maxPlayers,
                    base.playerNum, base.playerCount, base.renshu, base.maxPlayers,
                    config.playerNum, config.playerCount, config.renshu, config.maxPlayers,
                    rules.playerNum, rules.playerCount, rules.renshu, rules.maxPlayers,
                ]) ?? 0,
                setCount: Number(room.setCount ?? base.setCount ?? base.jushu
                    ?? config.setCount ?? config.roundCount ?? 0),
            }];
        });
    }

    private activeRoomArray(body: unknown): ClubRoom[] {
        const source = body && typeof body === 'object' && !Array.isArray(body)
            ? (body as Record<string, unknown>).roomList : body;
        if (!Array.isArray(source)) return [];
        return source.filter((value): value is ClubRoom => Boolean(value && typeof value === 'object'));
    }

    private mergeLobbyRooms(templates: ClubRoom[], activeRooms: ClubRoom[]): ClubRoom[] {
        const active = activeRooms.filter(room => !this.isClosedDeskProjection(room)).map((room) => {
            const templateLabel = String(room.templateCode ?? room.clubTemplateCode ?? room.roomName ?? '');
            const exactTemplate = this.exactDeskTemplate(room, templates);
            const template = exactTemplate
                ?? templates.find((item) => String(item.templateCode ?? '') === templateLabel)
                ?? templates.find((item) => Number(item.gameId ?? 0) === Number(room.gameId ?? 0));
            const merged = { ...(template ?? {}), ...room };
            // The Hall projection historically used zero as "field omitted". Do not
            // let those placeholders erase the template fields required to select
            // the desk shape, exactly as 2.2.2 kept the room configuration attached.
            merged.playerNum = Number(room.playerNum ?? 0) > 0
                ? Number(room.playerNum) : Number(template?.playerNum ?? 0);
            merged.setCount = Number(room.setCount ?? 0) > 0
                ? Number(room.setCount) : Number(template?.setCount ?? 0);
            if (template && (!room.roomName || String(room.roomName) === templateLabel)) {
                merged.roomName = template.roomName;
            }
            // The same game can have several templates of different colours.
            // Only the exact saved template can supply an instantiated desk's colour.
            merged.deskColor = this.roomDeskColor(exactTemplate) ?? this.roomDeskColor(room);
            return { ...merged, roomId: Number(room.roomId ?? room.roomKey ?? 0),
                quickStartAuthorityTemplateCode: authoritativeQuickStartTemplateCode(room) };
        });
        // An occupied/playing room does not consume its template desk. As in 2.2.2,
        // members see the real room plus one idle desk for every enabled template.
        return [...active, ...templates];
    }

    private exactDeskTemplate(room: ClubRoom, templates: readonly ClubRoom[]): ClubRoom | undefined {
        const templateCode = String(room.templateCode ?? room.clubTemplateCode ?? '').trim();
        if (templateCode) {
            return templates.find(item =>
                String(item.templateCode ?? item.clubTemplateCode ?? '').trim() === templateCode);
        }
        const index = this.firstPositiveInteger([room.gameIndex, room.tagId, room.configId]);
        if (index === null) return undefined;
        const matches = templates.filter(item =>
            this.firstPositiveInteger([item.gameIndex, item.tagId, item.configId]) === index);
        return matches.length === 1 ? matches[0] : undefined;
    }

    private roomDeskColor(room?: ClubRoom): number | undefined {
        if (!room) return undefined;
        const cfg = this.roomRuleRecord(room.roomCfg);
        const templateCfg = this.roomRuleRecord(room.bRoomConfigure);
        for (const raw of [room.deskColor, room.tableColor, cfg?.deskColor, templateCfg?.deskColor]) {
            if (typeof raw !== 'number' && (typeof raw !== 'string' || !raw.trim())) continue;
            const color = Number(raw);
            if (Number.isInteger(color) && color >= 0 && color <= 3) return color;
        }
        return undefined;
    }

    private togglePanel(form: LegacyForm, semanticName: string): void {
        const node = this.findMainNode(form, semanticName);
        if (!node) return;
        node.active = !node.active;
        if (node.active) {
            if (semanticName === 'MoreMenu') this.refreshMoreMenuLayout(form, 'open');
            // The menu descends into the bottom toolbar's screen area. Keep the
            // owning top layer above that toolbar so visible menu buttons receive
            // the pointer instead of the quick-join button underneath.
            const top = this.findMainNode(form, 'Top');
            if (top?.parent) top.setSiblingIndex(top.parent.children.length - 1);
        }
    }

    private closeMoreMenu(form: LegacyForm): void {
        const menu = this.findMainNode(form, 'MoreMenu');
        if (menu) menu.active = false;
    }

    private runMoreMenuAction(form: LegacyForm, action: () => void): void {
        this.closeMoreMenu(form);
        action();
    }

    private bindMoreMenuOutsideDismiss(form: LegacyForm): void {
        if (this.moreMenuOutsideNode === form.node && this.moreMenuOutsideDispose) return;
        this.releaseMoreMenuOutsideDismiss();
        const dismiss = (event: EventTouch): void => {
            const menu = this.findMainNode(form, 'MoreMenu');
            if (!menu?.active) return;
            const target = event.target instanceof Node ? event.target : null;
            const more = this.findMainNode(form, 'Btn_More');
            const find = this.findMainNode(form, 'Btn_Find');
            if (this.nodeContains(menu, target)
                || this.nodeContains(more, target)
                || this.nodeContains(find, target)) return;
            menu.active = false;
        };
        form.node.on(Node.EventType.TOUCH_END, dismiss, this, true);
        this.moreMenuOutsideNode = form.node;
        this.moreMenuOutsideDispose = () => {
            if (form.node.isValid) form.node.off(Node.EventType.TOUCH_END, dismiss, this, true);
            if (this.moreMenuOutsideNode === form.node) this.moreMenuOutsideNode = null;
            this.moreMenuOutsideDispose = null;
        };
    }

    private releaseMoreMenuOutsideDismiss(): void {
        const dispose = this.moreMenuOutsideDispose;
        this.moreMenuOutsideDispose = null;
        dispose?.();
        this.moreMenuOutsideNode = null;
    }

    private async switchClub(summary: LegacyClubDetail): Promise<boolean> {
        const clubId = Number(summary.id ?? 0);
        if (clubId <= 0 || clubId === this.clubId()) {
            return clubId > 0;
        }
        if (this.switchingClubId !== 0) return false;
        this.switchingClubId = clubId;
        try {
            const detail = await this.client.request<LegacyClubDetail>('club.CGetClubListById', { clubId });
            const selected = { ...summary, ...detail };
            sys.localStorage.setItem(`legacy_last_club_${this.playerId}`, JSON.stringify(selected));
            const skin = Number(selected.skinType ?? 0);
            const path = skin === 1 ? 'ui/club_1/UIClubMain_1'
                : skin === 2 ? 'ui/club_2/UIClubMain_2' : 'ui/club/ClubMain';
            // Reusing the same skin is an in-place club switch. Closing the form here
            // runs the real "leave club" lifecycle and races the immediately reopened
            // form with lobby navigation and duplicate room restoration.
            if (this.activePath && this.activePath !== path) this.forms.close(this.activePath);
            const opened = await this.forms.show(path, { club: selected, rooms: [] });
            if (!opened) return false;
            this.mainNode.emit('legacy-club-enter', { club: selected });
            return true;
        } catch (error: unknown) {
            await this.forms.show('UIMessage_Drift', null, null,
                error instanceof Error ? error.message : '切换俱乐部失败，请稍后再试');
            return false;
        } finally {
            if (this.switchingClubId === clubId) this.switchingClubId = 0;
        }
    }

    private active(form: LegacyForm, path: string, active: boolean): void {
        const semanticName = path.slice(path.lastIndexOf('/') + 1);
        const target = this.findMainNode(form, semanticName);
        if (target) target.active = active;
    }

    private markSelected(node: Node | null): void {
        if (!node) return;
        const on = node.getChildByName('on');
        if (on) on.active = true;
        for (const sibling of node.parent?.children ?? []) {
            if (sibling !== node) {
                const other = sibling.getChildByName('on');
                if (other) other.active = false;
            }
        }
    }

    private scrollRooms(delta: number): void {
        const roomList = this.activeForm ? this.findMainNode(this.activeForm, 'RoomList') : null;
        const mark = roomList?.getChildByName('Mark') ?? null;
        if (!mark) return;
        const unifiedScroll = mark.getComponent(UnifiedScroll);
        if (unifiedScroll) {
            unifiedScroll.scrollByPage(delta);
            return;
        }
        const scroll = mark.getComponent(ScrollView);
        const viewport = mark.getChildByName('View')?.getComponent(UITransform) ?? mark.getComponent(UITransform);
        if (!scroll?.content || !viewport) return;
        const offset = scroll.getScrollOffset();
        const maximum = scroll.getMaxScrollOffset();
        offset.x = Math.max(0, Math.min(maximum.x, offset.x + delta * viewport.width));
        scroll.scrollToOffset(offset, 0.16, true);
    }

    private show(form: LegacyForm, path: string, context: ClubMainContext): void {
        this.invalidateClubDetailReads();
        this.templateRestoreGeneration += 1;
        this.visualEpoch += 1;
        this.mainNode.active = false;
        this.activeForm = form;
        this.activePath = path;
        this.resetFavoriteTabsForShow(form);
        this.closeMoreMenu(form);
        this.bindMoreMenuOutsideDismiss(form);
        this.club = context?.club ?? {};
        this.retainedClubVerifiedUntil = this.clubId() > 0 ? Date.now() + 5_000 : 0;
        this.retainedReturnRoleRefreshPending = false;
        this.retainedReturnedClubForm = null;
        this.rooms = this.templateRoomArray(context?.rooms);
        if (!this.applyAuthoritativeUnionSkin(this.club)) {
            this.selectedBackground = this.readClubBackground(this.clubId());
            this.selectedTable = this.readSkinSetting('ClubNewTb');
            this.restoreBackground(this.selectedBackground);
        }
        this.setDescendantLabel(form.node, 'Lab_ClubName', String(this.club.name ?? ''));
        this.setDescendantLabel(form.node, 'Lab_ClubId', `ID:${this.club.clubsign ?? ''}`);
        const userInfo = this.findMainNode(form, 'User');
        if (userInfo) {
            this.setDescendantLabel(userInfo, userInfo.getChildByName('Lb_Name') ? 'Lb_Name' : 'lb_name', this.playerName);
            this.setDescendantLabel(userInfo, userInfo.getChildByName('Lb_Id') ? 'Lb_Id' : 'lb_id', `ID:${this.playerId}`);
        }
        this.applyClubModeVisibility(form);
        this.setClubCent(Number(this.club.clubCent ?? 0));
        // Startup already has current club detail; repeated balance polling
        // must not contend with the initial authoritative template snapshot.
        if (context?.preparedTemplateRestore) this.stopClubCentRefresh();
        else this.startClubCentRefresh();
        this.startActiveRoomRefresh();
        if (Number(this.club?.unionId ?? 0) <= 0) this.applyTable(this.selectedTable);
        this.refreshQuickJoinLabel();
        this.selectedGameFilter = this.cachedGameTabSelection();
        this.selectedRoomFilter = null;
        this.selectedRoomFilterKey = this.cachedRoomTabSelection();
        console.info('[ClubRoomTabs] restore-game-selection', {
            clubId: this.clubId(), playerId: this.playerId,
            selectedGame: this.selectedGameFilter || 'all',
        });
        this.renderRoomTabs();
        this.renderRooms();
        // The entry context is only the currently instantiated room projection. In
        // 2.2.2 Event_InitClubRoom always followed it with InitNullTable, which reads
        // every enabled template. Restore that authoritative snapshot on every entry
        // so idle templates are not replaced by the last active/created room.
        if (!context?.deferTemplateRestore) {
            void this.restoreAuthoritativeTemplates(this.clubId(), '进入俱乐部后的模板恢复');
        }
        void this.checkCurrentRoom();
    }

    private openClubRecord(): void {
        // Records owns its loading lifecycle; route through the module controller
        // instead of mounting its prefab directly from Club.
        this.mainNode.emit('legacy-open-records', { source: 'CLUB', clubId: this.clubId() });
    }

    private applyClubModeVisibility(form: LegacyForm): void {
        const isUnion = Number(this.club?.unionId ?? 0) > 0;
        const minister = this.clubMinister();
        const isCaptain = this.isCaptain();
        const canManageRooms = this.canManageRooms();
        this.active(form, 'RoomFilter', false);
        this.active(form, 'GameTabs', true);
        this.active(form, 'TableList', false);
        this.active(form, 'Event', isUnion);
        this.active(form, 'Btn_Record', !isUnion);
        this.active(form, 'Btn_Event', this.canOpenUnionEntry());
        // 2.2.2: managers see the member list; captain identities also see it even
        // when their club minister role is still the ordinary-member value.
        this.active(form, 'Btn_Member', minister !== 0 || isCaptain);
        this.active(form, 'Btn_Room', canManageRooms);
        this.active(form, 'Btn_Captain', this.canOpenCaptainList());
        this.active(form, 'Btn_BanTable', this.canManageAlliance());
        this.active(form, 'Btn_Invite', minister !== 0 || isCaptain);
        this.active(form, 'Btn_Msg', minister !== 0);
        // ClubSet is the single current entry for local skin selection and club management.
        this.active(form, 'Btn_Set', true);
        this.active(form, 'Btn_More', true);
        // Insurance-box points belong to the alliance economy. A standalone
        // family club must not expose this entrance.
        this.active(form, 'Btn_Safe', isUnion);
        this.refreshMoreMenuLayout(form, 'mode');
    }

    private refreshMoreMenuLayout(form: LegacyForm, source: 'mode' | 'open'): void {
        const menu = this.findMainNode(form, 'MoreMenu');
        if (!menu) return;
        const safe = this.findMainNode(form, 'Btn_Safe');
        const isUnion = Number(this.club?.unionId ?? 0) > 0;
        // Forms survive hot refreshes and mode switches. Re-assert the real node
        // whenever the menu opens so an old cached active state cannot leak through.
        if (safe) safe.active = isUnion;
        // Alliance menus can contain more actions than fit vertically. Keep the
        // visible safe-box entry at the top instead of leaving it under the toolbar.
        if (isUnion && safe?.parent === menu) safe.setSiblingIndex(0);
        menu.getComponent(Layout)?.updateLayout();
        console.info('[ClubSafeBox] menu-visibility', {
            clubId: this.clubId(), source, isUnion,
            safeActive: safe?.active ?? false, safeY: safe?.position.y ?? null,
        });
    }

    /**
     * The club owner remains the same principal after this club creates an alliance:
     * minister=2 therefore means club owner before creation and alliance owner after it.
     * unionPostType is still accepted for alliance administrators and legacy snapshots.
     */
    private canOpenUnionEntry(): boolean {
        const unionId = Number(this.club?.unionId ?? 0);
        const allianceRole = Number(this.club?.unionPostType ?? 0);
        // 2.2.2 keeps this entry visible for the club creator before alliance
        // creation as well; it opens the create-alliance panel in that state.
        return this.isClubOwner() || (unionId > 0 && (allianceRole === 2 || allianceRole === 3));
    }

    private canManageRooms(): boolean {
        const unionId = Number(this.club?.unionId ?? 0);
        if (unionId <= 0) return this.clubMinister() > 0;
        const allianceRole = Number(this.club?.unionPostType ?? 0);
        return this.isClubOwner() || allianceRole === 2 || allianceRole === 3;
    }

    /** Room dismissal uses only role values from the authenticated club detail. */
    private canDismissRoom(): boolean {
        if (!this.club) return false;
        const unionId = Number(this.club.unionId);
        if (!Number.isSafeInteger(unionId) || unionId < 0) return false;

        const rawMinister = this.club.minister ?? this.club.myisminister;
        const minister = Number(rawMinister);
        const hasMinister = rawMinister !== undefined && Number.isSafeInteger(minister);
        const rawUnionRole = this.club.unionPostType;
        const unionRole = Number(rawUnionRole);
        const hasUnionRole = rawUnionRole !== undefined && Number.isSafeInteger(unionRole);

        // Club role codes: 1=圈管理, 2=圈主.
        const isClubOwnerOrManager = hasMinister && (minister === 1 || minister === 2);
        if (unionId === 0) return isClubOwnerOrManager;

        // AllianceRole codes: 2=联盟管理, 3=盟主. Unknown values fail closed.
        const isAllianceOwnerOrManager = hasUnionRole && (unionRole === 2 || unionRole === 3);
        return isClubOwnerOrManager || isAllianceOwnerOrManager;
    }

    private canManageAlliance(): boolean {
        return Number(this.club?.unionId ?? 0) > 0
            && (this.isClubOwner() || [2, 3].includes(Number(this.club?.unionPostType ?? 0)));
    }

    private canOpenCaptainList(): boolean {
        return this.isClubOwnerOrCaptain();
    }

    private isClubOwnerOrCaptain(): boolean {
        return this.isClubOwnerOrAllianceOwner()
            || this.isCaptain();
    }

    private isClubOwnerOrAllianceOwner(): boolean {
        return this.isClubOwner() || Number(this.club?.unionPostType ?? 0) === 3;
    }

    private isClubOwner(): boolean {
        return this.clubMinister() === 2;
    }

    private isCaptain(): boolean {
        return this.club?.isPromotionManage === true
            || Number(this.club?.isPromotionManage ?? 0) > 0
            || Number(this.club?.levelPromotion ?? 0) > 0;
    }

    private clubMinister(): number {
        return Number(this.club?.minister ?? this.club?.myisminister ?? 0);
    }

    private clubId(): number {
        for (const value of [this.club?.id, this.club?.clubId, this.club?.clubID]) {
            const candidate = Number(value ?? 0);
            if (candidate > 0) return candidate;
        }
        return 0;
    }

    private gameTabSessionKey(): string {
        return `${this.playerId}:${this.clubId()}`;
    }

    private gameTabStorageKey(): string {
        return `legacy_club_game_tab_${this.playerId}_${this.clubId()}`;
    }

    private roomTabStorageKey(): string {
        return `legacy_club_room_tab_${this.playerId}_${this.clubId()}`;
    }

    private cachedGameTabSelection(): string {
        try {
            const stored = sys.localStorage.getItem(this.gameTabStorageKey());
            if (stored !== null) return stored;
        } catch { /* Keep in-memory restoration available when storage is unavailable. */ }
        return CLUB_GAME_TAB_SESSION_CACHE.get(this.gameTabSessionKey()) ?? '';
    }

    private cachedRoomTabSelection(): string {
        try { return sys.localStorage.getItem(this.roomTabStorageKey()) ?? ''; }
        catch { return ''; }
    }

    private saveRoomTabSelection(roomKey: string): void {
        this.selectedRoomFilterKey = roomKey;
        try {
            if (roomKey) sys.localStorage.setItem(this.roomTabStorageKey(), roomKey);
            else sys.localStorage.removeItem(this.roomTabStorageKey());
        } catch { /* The visible selection remains valid for this session. */ }
    }

    private saveGameTabSelection(gameCode: string): void {
        if (this.selectedGameFilter !== gameCode) {
            this.selectedRoomFilter = null;
            this.saveRoomTabSelection('');
        }
        this.selectedGameFilter = gameCode;
        CLUB_GAME_TAB_SESSION_CACHE.set(this.gameTabSessionKey(), gameCode);
        try { sys.localStorage.setItem(this.gameTabStorageKey(), gameCode); }
        catch { /* The visible selection remains valid for this session. */ }
        console.info('[ClubRoomTabs] cache-game-selection', {
            clubId: this.clubId(), playerId: this.playerId,
            selectedGame: gameCode || 'all',
        });
    }

    public hasRetainedClubSurface(): boolean {
        return Boolean(this.activeForm?.isShown() && this.activeForm.node.isValid && this.activeForm.node.parent);
    }

    public canResumeRetainedClub(destination: ClubHostRoute): boolean {
        return this.hasRetainedClubSurface() && this.clubId() === destination.clubId
            && Number(this.club?.unionId ?? 0) === (destination.unionId ?? 0)
            && Date.now() < this.retainedClubVerifiedUntil;
    }

    public async prepareRetainedClubReturn(destination: ClubHostRoute, roomId: number, authorityDissolved: boolean): Promise<boolean> {
        if (!this.canResumeRetainedClub(destination)) return false;
        const epoch = this.visualEpoch;
        const revision = ++this.returnDeskProjectionRevision;
        this.currentRoomCheckGeneration += 1;
        const current = (): boolean => epoch === this.visualEpoch && revision === this.returnDeskProjectionRevision
            && this.canResumeRetainedClub(destination);
        const known = this.rooms.find(room => Number(room.roomId ?? room.roomID ?? 0) === roomId);
        if (authorityDissolved || (known && this.isClosedDeskProjection(known))) {
            this.removeConfirmedClosedReturnDesk(roomId);
            return current();
        }
        if (!known) return current();
        const account = this.internalAccountKey;
        const occupiedByAnother = Array.isArray(known.posList) && known.posList.some(position => {
            if (!position || typeof position !== 'object') return false;
            const pid = (position as { pid?: unknown }).pid;
            return (typeof pid === 'string' && /^[1-9]\d*$/.test(pid) && pid !== account)
                || (typeof pid === 'number' && Number.isSafeInteger(pid) && pid > 0 && String(pid) !== account);
        });
        if (occupiedByAnother) return current();
        // A LEFT receipt does not say whether the last seat dissolved the real
        // desk. Confirm this one uncertain desk before revealing the cached
        // lounge, without replaying layout, tiles, templates, or balance reads.
        try {
            const unionId = destination.unionId ?? 0;
            const packet = unionId > 0 ? 'union.CUnionGetAllRoomMin' : 'club.CClubGetAllRoomMin';
            const response = await this.client.request<unknown>(packet,
                { clubId: destination.clubId, unionId: unionId || undefined }, 1_000);
            if (!current()) return false;
            const rows = Array.isArray(response) ? response
                : response && typeof response === 'object' ? (response as { roomList?: unknown }).roomList : undefined;
            if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== 'object'
                || !Number.isSafeInteger(Number(row.roomId ?? row.roomID)))) return true;
            const real = (rows as ClubRoom[]).find(room => Number(room.roomId ?? room.roomID ?? 0) === roomId);
            if (!real || this.isClosedDeskProjection(real)) this.removeConfirmedClosedReturnDesk(roomId);
        } catch (error: unknown) {
            if (!current()) return false;
            if (this.isDefinitiveClubMembershipDenied(error)) {
                this.retainedClubVerifiedUntil = 0;
                return false;
            }
            // Timeout or malformed authority data cannot prove the room ended.
            // Retain the last known desk; background polling will reconcile it.
        }
        return current();
    }

    private isClosedDeskProjection(room: ClubRoom): boolean {
        return room.isClose === true || /^(DISSOLVED|EXPIRED|CLOSED|FINISHED)$/.test(String(room.state ?? '').toUpperCase());
    }

    private removeConfirmedClosedReturnDesk(roomId: number): void {
        this.rooms = this.rooms.filter(room => Number(room.roomId ?? room.roomID ?? 0) !== roomId);
        this.closedReturnDesk = { roomId, epoch: this.visualEpoch, expiresAt: Date.now() + 8_000 };
        const form = this.activeForm;
        const content = form && this.findMainNode(form, 'RoomList')
            ?.getChildByName('Mark')?.getChildByName('View')?.getChildByName('Content');
        const desk = content?.getChildByName(`join_room_room:${roomId}`);
        if (desk?.isValid) {
            desk.removeFromParent();
            desk.destroy();
            content?.getComponent(Layout)?.updateLayout();
        }
    }

    public finishRetainedClubReturn(destination: ClubHostRoute, roomId: number): boolean {
        const form = this.activeForm;
        if (!form || !this.canResumeRetainedClub(destination)) return false;
        // Ignore an older waiting-room reply already in flight before the leave.
        this.currentRoomCheckGeneration += 1;
        const transientRoomId = Number(this.currentRoom?.roomId ?? this.currentRoom?.roomID ?? 0);
        if (!transientRoomId || transientRoomId === roomId) this.closeCurrentRoomDetails();
        this.forms.close('ui/club/UIClubRoomJoin');
        this.invalidateClubDetailReads();
        this.retainedReturnRoleRefreshPending = true;
        this.retainedReturnedClubForm = form;
        // Restore the surface immediately, but never expose saved manager or
        // captain controls while the current session's roles are revalidated.
        if (this.club) Object.assign(this.club, {
            minister: 0, myisminister: 0, isPromotionManage: false, levelPromotion: 0, unionPostType: -1,
        });
        this.applyClubModeVisibility(form);
        this.active(form, 'Btn_Set', false);
        this.mainNode.active = false;
        form.node.active = true;
        this.refreshQuickJoinLabel();
        const epoch = this.visualEpoch;
        director.once(Director.EVENT_AFTER_DRAW, () => {
            globalThis.setTimeout(() => {
                if (epoch !== this.visualEpoch || this.activeForm !== form || !form.node.isValid
                    || !form.node.activeInHierarchy) return;
                void this.refreshRetainedClubRoles(destination, form, epoch);
                void this.refreshActiveRooms();
            }, 0);
        });
        return true;
    }

    private async refreshRetainedClubRoles(destination: ClubHostRoute, form: LegacyForm, epoch: number): Promise<void> {
        const current = (): boolean => epoch === this.visualEpoch && this.activeForm === form
            && form.node.isValid && form.node.activeInHierarchy && this.clubId() === destination.clubId;
        const read = this.currentClubDetailRead(destination.clubId);
        if (!read || !current()) return;
        try {
            const detail = await this.client.request<LegacyClubDetail>('club.CGetClubListById', { clubId: destination.clubId });
            if (!current() || !this.currentClubDetailMatches(read, detail)) return;
            if (Number(detail.unionId ?? 0) !== (destination.unionId ?? 0)) {
                this.leaveRevokedRetainedClub(form);
                return;
            }
            this.commitClubDetail(read, detail, 'roles');
        } catch (error: unknown) {
            if (current() && this.isDefinitiveClubMembershipDenied(error)) this.leaveRevokedRetainedClub(form);
        }
    }

    private isDefinitiveClubMembershipDenied(error: unknown): boolean {
        return error instanceof AppError && error.code === 'PERMISSION_DENIED' && Number(error.legacyCode) === 3007
            && (error.message === 'active club membership required' || error.message === 'active union membership required');
    }

    private leaveRevokedRetainedClub(form: LegacyForm): void {
        if (this.retainedReturnedClubForm !== form || this.activeForm !== form || !form.node.activeInHierarchy) return;
        this.forms.close(this.activePath);
        void this.forms.show('UIMessage_Drift', null, null, '该亲友圈已不可进入').catch(() => undefined);
    }

    private currentClubContext(): LegacyClubDetail & { id: number; clubId: number; unionId: number } {
        const clubId = this.clubId();
        return { ...(this.club ?? {}), id: clubId, clubId, unionId: Number(this.club?.unionId ?? 0) };
    }

    private close(path: string): void {
        if (this.activePath !== path) return;
        this.invalidateClubDetailReads();
        if (this.activeForm) this.closeMoreMenu(this.activeForm);
        this.releaseMoreMenuOutsideDismiss();
        const internalSwitch = this.switchingClubId !== 0;
        this.templateRestoreGeneration += 1;
        this.visualEpoch += 1;
        this.stopClubCentRefresh();
        this.stopActiveRoomRefresh();
        this.closeCurrentRoomDetails();
        this.activeForm = null;
        this.activePath = '';
        this.retainedClubVerifiedUntil = 0;
        this.retainedReturnRoleRefreshPending = false;
        this.retainedReturnedClubForm = null;
        this.club = null;
        this.rooms = [];
        if (!internalSwitch) {
            this.mainNode.active = true;
            this.onReturnLobby();
            void this.client.request<unknown>('player.CPlayerSignInterface', { sign: 0 }).catch(() => undefined);
        }
    }

    private setClubCent(value: number): void {
        if (!this.activeForm) return;
        const normalized = Number.isFinite(value) ? value : 0;
        const event = this.findMainNode(this.activeForm, 'Event');
        const label = event ? this.find(event, 'Btn_EventInfo/Score/Lab_Value') : null;
        if (label) this.setDescendantLabel(label, label.name, String(normalized));
    }

    private startClubCentRefresh(readImmediately = true): void {
        this.stopClubCentRefresh();
        if (readImmediately) void this.refreshClubCent();
        this.clubCentRefreshTimer = setInterval(() => { void this.refreshClubCent(); }, 1000);
    }

    private stopClubCentRefresh(): void {
        if (this.clubCentRefreshTimer !== null) clearInterval(this.clubCentRefreshTimer);
        this.clubCentRefreshTimer = null;
        this.clubCentRefreshPending = null;
    }

    private async refreshClubCent(): Promise<void> {
        if (this.clubCentRefreshPending) return;
        const read = this.currentClubDetailRead();
        if (!read) return;
        this.clubCentRefreshPending = read;
        try {
            const detail = await this.client.request<LegacyClubDetail>('club.CGetClubListById', { clubId: read.clubId });
            this.commitClubDetail(read, detail, 'balance');
        } catch {
            // Keep the last confirmed value during a transient reconnect.
        } finally {
            if (this.clubCentRefreshPending === read) this.clubCentRefreshPending = null;
        }
    }

    private startActiveRoomRefresh(): void {
        this.stopActiveRoomRefresh();
        this.activeRoomRefreshTimer = setInterval(() => { void this.refreshActiveRooms(); }, 1000);
    }

    private stopActiveRoomRefresh(): void {
        if (this.activeRoomRefreshTimer !== null) clearInterval(this.activeRoomRefreshTimer);
        this.activeRoomRefreshTimer = null;
        this.activeRoomRefreshPending = false;
    }

    private async refreshActiveRooms(): Promise<void> {
        const clubId = this.clubId();
        const form = this.activeForm;
        const epoch = this.visualEpoch;
        const revision = this.returnDeskProjectionRevision;
        if (!form || clubId <= 0 || this.activeRoomRefreshPending) return;
        this.activeRoomRefreshPending = true;
        try {
            // Waiting clients must use their own authoritative room membership as
            // the handoff source. Relying only on the shared desk snapshot made the
            // last joiner enter while an earlier waiter could remain in the lobby.
            if (!this.activeForm || this.clubId() !== clubId) return;
            const unionId = Number(this.club?.unionId ?? 0);
            const packet = unionId > 0 ? 'union.CUnionGetAllRoomMin' : 'club.CClubGetAllRoomMin';
            const result = await this.client.request<unknown>(packet, { clubId, unionId: unionId || undefined });
            if (this.activeForm !== form || this.visualEpoch !== epoch || this.clubId() !== clubId
                || Number(this.club?.unionId ?? 0) !== unionId || revision !== this.returnDeskProjectionRevision) return;
            this.closedReturnDesk = null;
            this.retainedClubVerifiedUntil = Date.now() + 5_000;
            const templates = this.rooms.filter((room) => Number(room.roomId ?? room.roomID ?? 0) <= 0);
            const next = this.mergeLobbyRooms(templates, this.activeRoomArray(result));
            if (this.roomSnapshotKey(next) === this.roomSnapshotKey(this.rooms)) return;
            this.rooms = next;
            this.renderRooms();
        } catch (error: unknown) {
            if (this.activeForm === form && this.visualEpoch === epoch && revision === this.returnDeskProjectionRevision
                && error instanceof AppError && error.code === 'PERMISSION_DENIED') {
                this.retainedClubVerifiedUntil = 0;
                if (this.isDefinitiveClubMembershipDenied(error)) this.leaveRevokedRetainedClub(form);
            }
            // Pushes remain the primary path. Preserve the last confirmed desk list
            // while the authoritative polling fallback is temporarily unavailable.
        } finally {
            this.activeRoomRefreshPending = false;
        }
    }

    private roomSnapshotKey(rooms: ClubRoom[]): string {
        return JSON.stringify(rooms.map((room) => ({
            roomId: Number(room.roomId ?? 0),
            roomKey: String(room.roomKey ?? ''),
            templateCode: String(room.templateCode ?? room.clubTemplateCode ?? ''),
            quickStartAuthorityTemplateCode: authoritativeQuickStartTemplateCode(room),
            state: String(room.state ?? ''),
            setId: Number(room.setId ?? 0),
            setCount: Number(room.setCount ?? 0),
            playerNum: Number(room.playerNum ?? 0),
            baseScore: this.roomBaseScore(room),
            deskColor: this.roomDeskColor(room),
            posList: Array.isArray(room.posList) ? room.posList.map((position) => {
                const value = position && typeof position === 'object'
                    ? position as Record<string, unknown> : {};
                return { pid: Number(value.pid ?? 0), pos: Number(value.pos ?? -1), name: String(value.name ?? '') };
            }) : [],
        })));
    }

    private async checkCurrentRoom(): Promise<void> {
        const form = this.activeForm;
        const clubId = this.clubId();
        const visualEpoch = this.visualEpoch;
        const generation = ++this.currentRoomCheckGeneration;
        const isCurrent = (): boolean => this.activeForm === form && form !== null
            && this.visualEpoch === visualEpoch && this.clubId() === clubId
            && this.currentRoomCheckGeneration === generation;
        try {
            const active = await this.hallRoomGateway.activeRoom();
            if (!isCurrent()) return;
            if (!active) {
                this.closeCurrentRoomDetails();
                return;
            }
            const room = await this.hallRoomGateway.roomDetails(active.roomId) as ClubRoom;
            if (!isCurrent()) return;
            // ClubWaitRoom is the waiting-entry seat panel embedded in ClubMain.
            // Direct-entry games navigate straight to their game scene and must
            // never reveal this node.
            if (Number(room.roomID ?? room.roomId ?? 0) > 0
                && this.isWaitingEntry(room)) {
                this.mergeCurrentWaitingRoom(room);
                this.openCurrentRoomDetails(room);
                this.mainNode.emit('legacy-club-current-room', room);
            }
        } catch { /* The normal not-in-room response is intentionally silent. */ }
    }

    private replaceRooms(body: unknown): void {
        if (!this.activeForm || !this.matchesClub(body)) return;
        void this.restoreAuthoritativeTemplates(this.clubId(), '俱乐部模板推送刷新');
    }

    /** Immediately project a committed waiting seat onto its desk; do not wait for the next poll/push. */
    private mergeCurrentWaitingRoom(room: ClubRoom): void {
        const roomId = Number(room.roomId ?? room.roomID ?? 0);
        if (roomId <= 0) return;
        const templates = this.rooms.filter((item) => Number(item.roomId ?? item.roomID ?? 0) <= 0);
        const active = this.rooms.filter((item) => Number(item.roomId ?? item.roomID ?? 0) > 0
            && Number(item.roomId ?? item.roomID ?? 0) !== roomId);
        this.rooms = this.mergeLobbyRooms(templates, [room, ...active]);
        console.info('[ClubWaitingDesk] seated-room-projected', {
            clubId: this.clubId(), playerId: this.playerId, roomId,
            occupiedCount: this.occupiedRoomSeats(room),
        });
        this.renderRooms();
    }

    private refreshRoomsFromTemplatePush(body: unknown): void {
        if (!this.activeForm || !this.matchesClub(body)) return;
        // Room-status pushes contain only currently instantiated rooms. The hall is a
        // template desk list, so replacing it with that payload would erase every idle template.
        void this.restoreAuthoritativeTemplates(this.clubId(), '俱乐部模板推送刷新');
    }

    private updateRoom(body: unknown): void {
        if (!this.activeForm || !body || typeof body !== 'object') return;
        const packet = body as Record<string, unknown>;
        const hasScope = packet.clubId !== undefined || packet.unionId !== undefined;
        if (!hasScope) {
            // Unscoped legacy events cannot safely mutate a newly restored club. Re-read
            // the current club's authoritative snapshot instead.
            void this.restoreAuthoritativeTemplates(this.clubId(), '俱乐部房间状态刷新');
            return;
        }
        if (!this.matchesClub(body)) return;
        const candidate = (packet.roomInfoItem ?? packet.roomInfo ?? packet) as ClubRoom;
        const roomKey = candidate?.roomKey ?? packet.roomKey;
        const roomId = Number(candidate.roomId ?? candidate.roomID ?? packet.roomId ?? 0);
        if (roomKey === undefined && roomId <= 0) return;
        const closed = this.closedReturnDesk;
        if (closed && closed.roomId === roomId && closed.epoch === this.visualEpoch
            && Date.now() < closed.expiresAt && !this.isClosedDeskProjection(candidate)) return;
        const entities = this.rooms.filter(room => Number(room.roomId ?? room.roomID ?? 0) > 0
            && (roomId > 0 ? Number(room.roomId ?? room.roomID) === roomId : String(room.roomKey) === String(roomKey)));
        if (entities.length > 1) {
            void this.restoreAuthoritativeTemplates(this.clubId(), '俱乐部桌编号待刷新');
            return;
        }
        const index = entities.length === 1 ? this.rooms.indexOf(entities[0]) : -1;
        if (this.isClosedDeskProjection(candidate)) {
            // Only the instantiated room disappears. Its idle template is a separate
            // row and must remain available for the next click, as it did in 2.2.2.
            if (index >= 0) this.rooms.splice(index, 1);
        } else if (packet.pos && typeof packet.pos === 'object') {
            if (index < 0) {
                // A player event may race the room-created event. A partial packet has
                // no rules/shape data, so recover the authoritative room snapshot.
                void this.restoreAuthoritativeTemplates(this.clubId(), '俱乐部玩家进出房间刷新');
                return;
            }
            const room = this.rooms[index];
            const position = packet.pos as Record<string, unknown>;
            const seat = Math.trunc(Number(position.pos ?? -1));
            const positions = Array.isArray(room.posList) ? [...room.posList] : [];
            if (seat >= 0) {
                if (Number(position.pid ?? 0) > 0) positions[seat] = position;
                else positions[seat] = undefined;
            }
            this.rooms[index] = { ...room, ...candidate, posList: positions };
        } else if (index >= 0) {
            this.rooms[index] = { ...this.rooms[index], ...candidate };
        } else {
            // Room-created pushes contain the full 2.2.2 room item. If a migrated
            // backend sends only identifiers, use the authoritative projection.
            const hasRoomShape = Number(candidate.playerNum ?? 0) > 0 || Number(candidate.gameId ?? 0) > 0;
            if (roomId <= 0 || !hasRoomShape) {
                void this.restoreAuthoritativeTemplates(this.clubId(), '俱乐部房间状态刷新');
                return;
            }
            this.rooms.push(candidate);
        }
        if (this.currentRoom && (roomId > 0 ? Number(this.currentRoom.roomId ?? this.currentRoom.roomID) === roomId
            : String(this.currentRoom.roomKey) === String(roomKey))) {
            if (this.isClosedDeskProjection(candidate)) this.closeCurrentRoomDetails();
            else if (this.roomDetails) this.showCurrentRoom(this.roomDetails, { ...this.currentRoom, ...candidate });
        }
        this.renderRooms();
    }

    private renderRooms(): void {
        const roomList = this.activeForm ? this.findMainNode(this.activeForm, 'RoomList') : null;
        const mark = roomList?.getChildByName('Mark') ?? null;
        const content = mark?.getChildByName('View')?.getChildByName('Content') ?? null;
        if (!mark || !content) {
            this.roomRenderWork = null;
            console.error('[ClubRoomList] current prefab path missing', {
                roomList: Boolean(roomList), mark: Boolean(mark), content: Boolean(content),
            });
            return;
        }
        const epoch = ++this.roomRenderEpoch;
        this.setCollectionState(mark, 'loading');
        // CommonHead/Stat is only needed for occupied seats. Never put this optional
        // resource on the critical path of idle/template desk rendering.
        this.roomRenderWork = this.loadClubDeskPrefab().then((prefab) => {
            if (epoch !== this.roomRenderEpoch || !this.activeForm?.node.isValid || !mark.isValid || !content.isValid) return false;
            if (!prefab) {
                this.setCollectionState(mark, 'error');
                return false;
            }
            this.renderClubDesks(mark, content, prefab, this.commonHeadPrefab?.isValid ? this.commonHeadPrefab : null);
            if (!this.commonHeadPrefab?.isValid) this.hydrateCurrentDeskAvatars();
            return true;
        }).catch((error: unknown) => {
            if (epoch === this.roomRenderEpoch && mark.isValid) this.setCollectionState(mark, 'error');
            console.error('[ClubRoomList] desk presentation failed', error);
            return false;
        });
    }

    private hydrateCurrentDeskAvatars(): void {
        const form = this.activeForm;
        const clubId = this.clubId();
        const account = this.internalAccountKey;
        if (!form?.node.isValid || !form.isShown() || clubId <= 0) return;
        const pending = this.deskAvatarHydration;
        if (pending?.form === form && pending.clubId === clubId && pending.account === account) return;
        const scope = { form, clubId, account };
        this.deskAvatarHydration = scope;
        void this.loadCommonHeadPrefab().then(prefab => {
            if (!prefab?.isValid || this.deskAvatarHydration !== scope || this.activeForm !== form
                || !form.node.isValid || !form.isShown() || this.clubId() !== clubId || this.internalAccountKey !== account) return;
            // A newer desk render may already have replaced the one that started
            // loading CommonHead. Repaint only the current visible, occupied entity desks.
            const hasVisibleOccupant = this.roomsForCurrentFilter().some(room =>
                Number(room.roomId ?? room.roomID ?? 0) > 0 && this.occupiedRoomSeats(room) > 0
                && (!this.hideFullRooms || !this.isFullRoom(room)));
            if (hasVisibleOccupant) this.renderRooms();
        }).finally(() => {
            if (this.deskAvatarHydration === scope) this.deskAvatarHydration = null;
        });
    }

    private async waitForClubDesks(): Promise<boolean> {
        // A live desk update may replace the scheduled render. Wait for the
        // newest desk commit, but don't block on optional player-avatar assets.
        for (let attempt = 0; attempt < 4; attempt += 1) {
            const work = this.roomRenderWork;
            if (!work) return false;
            const ready = await work;
            if (work === this.roomRenderWork) return ready;
        }
        return false;
    }

    private renderClubDesks(mark: Node, content: Node, prefab: Prefab, commonHeadPrefab: Prefab | null): void {
        // ClubMain.prefab owns the desk viewport size. Its 1600px width deliberately
        // extends beyond the 1280px interaction area so the rightmost desk remains
        // complete; rendering must not shrink it to the RoomList parent width.
        const markWidget = mark.getComponent(Widget);
        if (markWidget) markWidget.enabled = false;
        const viewWidget = mark.getChildByName('View')?.getComponent(Widget) ?? null;
        if (viewWidget) viewWidget.enabled = false;
        UnifiedScroll.ensure(mark, UnifiedScrollDirection.Horizontal);
        const unifiedScroll = mark.getComponent(UnifiedScroll);
        const roomLayout = content.getComponent(Layout);
        if (roomLayout) {
            // ClubMain.prefab is authoritative: its vertical-first Grid lays out
            // 400x275 desk slots in two rows and expands Content horizontally.
            roomLayout.enabled = true;
        }
        this.clearRoomListeners();
        // destroy() is deferred until the end of the frame. Detach first so Layout
        // never counts stale desks together with the freshly restored snapshot.
        for (const child of [...content.children]) {
            child.removeFromParent();
            child.destroy();
        }
        const seen = new Set<string>();
        const filteredRooms = this.roomsForCurrentFilter();
        // The authored toggle says “隐藏已满房间”. Waiting entity desks must remain
        // visible so their occupied seats and avatars are actionable from the club.
        const visibleRooms = this.hideFullRooms
            ? filteredRooms.filter((room) => !this.isFullRoom(room))
            : filteredRooms;
        for (const room of visibleRooms) {
            const key = Number(room.roomId ?? room.roomID ?? 0) > 0
                ? `room:${Number(room.roomId ?? room.roomID)}`
                : `template:${this.templateDeskIdentity(room)}`;
            if (!key || seen.has(key)) continue;
            const roomId = Number(room.roomId ?? room.roomID ?? 0);
            const activeClubId = this.clubId();
            // Only the first authoritative room in a club primes the shared room
            // family. Every desk of the same family resolves to the same bundles;
            // warming all entity rooms on each one-second refresh saturated both
            // the Hall API and Creator's decode queue and delayed the actual tap.
            const chengduDesk = this.roomGameCode(room) === 'CHENGDU1001';
            if (!chengduDesk && activeClubId > 0 && this.prewarmedClubId !== activeClubId
                && Number.isSafeInteger(roomId) && roomId > 0) {
                this.prewarmedClubId = activeClubId;
                this.mainNode.emit('legacy-club-prewarm-room', { roomId });
            }
            const node = instantiate(prefab);
            UnifiedScroll.ensureTree(node);
            if (!this.selectClubDeskVariant(node, room)) {
                node.destroy();
                continue;
            }
            if (chengduDesk && !this.chengduDeskPrewarmRequested) {
                // A visible, locally supported Chengdu template has the same
                // static resources as an entity desk. Do not use a room ID or reserve a seat.
                this.chengduDeskPrewarmRequested = true;
                this.mainNode.emit('legacy-club-prewarm-room', { gameCode: 'chengdu1001' });
            }
            const roomInfo = this.findActiveDescendant(node, 'RoomInfo');
            if (roomInfo) roomInfo.active = false;
            for (const info of this.findAllDescendants(node, 'RoomInfo')) {
                for (const kickButton of info.children) {
                    if (/^Btn_Del_\d+$/.test(kickButton.name)) kickButton.active = false;
                }
            }
            seen.add(key);
            node.name = `join_room_${key}`;
            node.active = true;
            // ClubDesk was authored as a standalone full-panel preview and its root
            // Widget recenters the node every frame. In the hall it is a repeated
            // item, so placement belongs exclusively to ClubMain's horizontal grid below.
            const deskWidget = node.getComponent(Widget);
            if (deskWidget) deskWidget.enabled = false;
            node.setScale(1, 1, 1);
            const slot = this.activeClubDeskUsers(node);
            const slotTransform = slot?.getComponent(UITransform) ?? null;
            const nodeTransform = node.getComponent(UITransform);
            if (!slot || !slotTransform || !nodeTransform) {
                node.destroy();
                continue;
            }
            nodeTransform.setContentSize(slotTransform.contentSize);
            this.setDescendantLabel(node, 'RoomName', this.roomDisplayName(room));
            this.setDescendantLabel(node, 'RoundInfo', `${room.setId ?? 0}/${room.setCount ?? 0}`);
            this.setDescendantLabel(node, 'Ante', this.roomBaseScore(room));
            this.renderDeskUsers(node, room, commonHeadPrefab, slot);
            const hitTarget = slot;
            // ClubDesk keeps Long/Round/Square variants in one prefab. Searching the
            // whole tree returns Long's hidden detail node even when Round/Square is
            // displayed, which makes the visible label inert.
            const detail = this.findActiveDescendant(node, 'Btn_Detail');
            let lastPointerAt = 0;
            const listener = (event?: EventTouch) => {
                // The 2.2.2 desk prefab binds the detail label separately from the
                // desk join surface.  A root Button in Creator 3 receives the same
                // bubbled gesture and turns a detail tap into a room join, so keep
                // the join surface as a touch listener and exclude the detail tree.
                let target = event?.target instanceof Node ? event.target : null;
                while (target) {
                    if (target === detail) return;
                    if (target === hitTarget) break;
                    target = target.parent;
                }
                if (unifiedScroll?.shouldSuppressClick()) return;
                const now = Date.now();
                if (now - lastPointerAt < 250) return;
                lastPointerAt = now;
                this.emitClubDeskEntry(room);
            };
            const deskButton = node.getComponent(Button);
            if (deskButton) deskButton.enabled = false;
            hitTarget.on(Node.EventType.TOUCH_END, listener);
            this.roomDisposers.push(() => {
                if (!hitTarget.isValid) return;
                hitTarget.off(Node.EventType.TOUCH_END, listener);
            });
            if (detail) {
                const showDetail = (event?: { propagationStopped?: boolean }) => {
                    if (event) event.propagationStopped = true;
                    void this.openRoomDetail(room, roomInfo);
                };
                // Two of the three migrated ClubDesk variants contain only a Label
                // here.  2.2.2 treated that node as a clickable item; Creator 3 does
                // not emit Button.CLICK until a Button component exists.
                const detailButton = detail.getComponent(Button) ?? detail.addComponent(Button);
                detailButton.transition = Button.Transition.NONE;
                detail.on(Button.EventType.CLICK, showDetail);
                this.roomDisposers.push(() => {
                    if (detail.isValid) detail.off(Button.EventType.CLICK, showDetail);
                });
            }
            content.addChild(node);
        }
        roomLayout?.updateLayout();
        mark.getComponent(ScrollView)?.scrollToLeft(0, false);
        this.setCollectionState(mark, seen.size > 0 ? 'content' : 'empty');
    }

    private renderRoomTabs(): void {
        const form = this.activeForm;
        if (!form) return;
        const gameTabs = this.findMainNode(form, 'GameTabs');
        const roomTabs = this.findMainNode(form, 'RoomTabs');
        const favoriteList = gameTabs ? this.findDescendant(gameTabs, 'FavoriteList') : null;
        const favoriteScroll = favoriteList?.getChildByName('ScrollView') ?? null;
        const favoriteViewport = favoriteScroll?.getChildByName('Viewport') ?? null;
        const gameTemplate = favoriteViewport?.getChildByName('Dome') ?? null;
        const gameContent = favoriteViewport?.getChildByName('Content') ?? null;
        const roomView = roomTabs?.getChildByName('View') ?? null;
        const roomContent = roomView?.getChildByName('Content') ?? null;
        const roomAll = roomContent?.getChildByName('All') ?? null;
        const gameViewport = roomView?.getChildByName('GameViewport') ?? null;
        const roomGames = gameViewport?.getChildByName('Games') ?? null;
        const roomTemplate = roomGames?.getChildByName('Dome') ?? null;
        if (!gameTabs || !roomTabs || !gameTemplate || !gameContent
            || !roomView || !roomContent || !roomAll || !gameViewport || !roomGames || !roomTemplate) {
            console.error('[ClubRoomTabs] missing-node', {
                clubId: this.clubId(), gameTabs: Boolean(gameTabs), roomTabs: Boolean(roomTabs),
                gameTemplate: Boolean(gameTemplate), gameContent: Boolean(gameContent),
                roomView: Boolean(roomView), roomContent: Boolean(roomContent),
                roomAll: Boolean(roomAll), gameViewport: Boolean(gameViewport),
                roomGames: Boolean(roomGames), roomTemplate: Boolean(roomTemplate),
            });
            return;
        }
        this.clearRoomFilterListeners();
        for (const child of [...gameContent.children]) child.destroy();
        for (const child of [...roomGames.children]) {
            if (child !== roomTemplate) child.destroy();
        }
        gameTemplate.active = false;
        const gameToggleContainer = gameContent.getComponent(ToggleContainer);
        if (gameToggleContainer) gameToggleContainer.allowSwitchOff = false;
        roomTemplate.active = false;
        roomAll.active = true;
        this.alignRoomGamesViewport(roomView, roomAll, gameViewport);
        this.setGameTabLabel(roomAll, '全部');
        const selectAllRooms = () => this.showAllRoomsForSelectedGame();
        roomAll.on(Button.EventType.CLICK, selectAllRooms);
        this.roomFilterDisposers.push(() => roomAll.isValid
            && roomAll.off(Button.EventType.CLICK, selectAllRooms));
        const templates = this.rooms.filter((room) => Number(room.roomId ?? room.roomID ?? 0) <= 0);
        const games = new Map<string, ClubRoom>();
        for (const room of templates) games.set(this.gameFilterKey(room), room);
        if (templates.length > 0 && this.selectedGameFilter && !games.has(this.selectedGameFilter)) {
            this.saveGameTabSelection('');
        }
        const allGame = instantiate(gameTemplate);
        allGame.name = 'Btn_Game_All';
        allGame.active = true;
        this.setGameTabLabel(allGame, '全部');
        const allGameToggle = allGame.getComponent(Toggle);
        const selectAllGames = () => {
            if (allGameToggle && !allGameToggle.isChecked) return;
            this.showRoomTabs();
            this.saveGameTabSelection('');
            this.selectedRoomFilter = null;
            this.saveRoomTabSelection('');
            this.renderRoomTabs();
            this.renderRooms();
        };
        allGame.on(Toggle.EventType.TOGGLE, selectAllGames);
        this.roomFilterDisposers.push(() => allGame.isValid
            && allGame.off(Toggle.EventType.TOGGLE, selectAllGames));
        gameContent.addChild(allGame);
        this.setTabSelected(allGame, !this.selectedGameFilter);
        for (const [key, room] of games) {
            const item = instantiate(gameTemplate);
            item.name = `Btn_Game_${key.replace(/[^A-Za-z0-9]/g, '')}`;
            item.active = true;
            this.setGameTabLabel(item, this.gameDisplayName(room));
            const itemToggle = item.getComponent(Toggle);
            const listener = () => {
                if (itemToggle && !itemToggle.isChecked) return;
                this.showRoomTabs();
                this.saveGameTabSelection(key);
                this.selectedRoomFilter = null;
                this.saveRoomTabSelection('');
                this.renderRoomTabs();
                this.renderRooms();
            };
            item.on(Toggle.EventType.TOGGLE, listener);
            this.roomFilterDisposers.push(() => item.isValid && item.off(Toggle.EventType.TOGGLE, listener));
            gameContent.addChild(item);
            this.setTabSelected(item, key === this.selectedGameFilter);
        }
        gameContent.getComponent(Layout)?.updateLayout();

        const unique = new Map<string, ClubRoom>();
        for (const room of templates) {
            if (!this.selectedGameFilter || this.gameFilterKey(room) === this.selectedGameFilter) {
                unique.set(this.roomFilterKey(room), room);
            }
        }
        const selectedKey = this.selectedRoomFilter ? this.roomFilterKey(this.selectedRoomFilter) : this.selectedRoomFilterKey;
        this.selectedRoomFilter = selectedKey ? unique.get(selectedKey) ?? null : null;
        this.selectedRoomFilterKey = this.selectedRoomFilter || templates.length === 0 ? selectedKey : '';
        if (selectedKey && templates.length > 0 && !this.selectedRoomFilter) this.saveRoomTabSelection('');
        for (const [key, room] of unique) {
            const item = instantiate(roomTemplate);
            item.name = `Btn_Play_${key.replace(/[^A-Za-z0-9]/g, '')}`;
            item.active = true;
            this.setGameTabLabel(item, this.roomDisplayName(room));
            const listener = () => {
                this.showRoomTabs();
                this.selectedRoomFilter = room;
                this.saveRoomTabSelection(key);
                this.renderRoomTabs();
                this.renderRooms();
            };
            item.on(Button.EventType.CLICK, listener);
            this.roomFilterDisposers.push(() => {
                if (item.isValid) item.off(Button.EventType.CLICK, listener);
            });
            roomGames.addChild(item);
            this.setTabSelected(item, key === selectedKey);
        }
        this.setTabSelected(roomAll, !this.selectedRoomFilter);
        roomContent.getComponent(Layout)?.updateLayout();
        roomGames.getComponent(Layout)?.updateLayout();
        this.roomGamesHiddenY = this.roomGamesHiddenPosition(roomGames, this.roomGamesShownY);
        if (!this.roomGamesVisible) {
            this.roomGamesAnimationEpoch += 1;
            Tween.stopAllByTarget(roomGames);
            roomGames.setPosition(roomGames.position.x, this.roomGamesHiddenY, roomGames.position.z);
        }
        console.info('[ClubRoomTabs] rendered', {
            clubId: this.clubId(), gameCount: games.size, roomCount: unique.size,
            selectedGame: this.selectedGameFilter || 'all',
            selectedRoom: this.selectedRoomFilter ? this.roomFilterKey(this.selectedRoomFilter) : 'all',
        });
    }

    private setTabSelected(node: Node, selected: boolean): void {
        const indicator = node.getChildByName('Icon_Selected') ?? node.getChildByName('on');
        if (indicator) indicator.active = selected;
        if (node.name === 'Dome' || node.name.startsWith('Btn_Game_')) {
            const noSelect = node.getChildByName('NoSelect');
            const yesSelect = node.getChildByName('YesSelect');
            const selectToggle = node.getComponent(Toggle);
            if (noSelect) noSelect.active = !selected;
            if (yesSelect) yesSelect.active = selected;
            if (selectToggle && selectToggle.isChecked !== selected) {
                selectToggle.setIsCheckedWithoutNotify(selected);
            }
        } else if (node.name === 'All' || node.name.startsWith('Btn_Play_')) {
            // The two authored children are the replaceable visual contract.
            const noSelect = node.getChildByName('NoSelect');
            const yesSelect = node.getChildByName('YesSelect');
            const selectToggle = node.getComponent(Toggle);
            if (noSelect) noSelect.active = !selected;
            if (yesSelect) yesSelect.active = selected;
            if (selectToggle && selectToggle.isChecked !== selected) {
                selectToggle.setIsCheckedWithoutNotify(selected);
            }
        }
    }

    private setGameTabLabel(node: Node, value: string): void {
        this.setLabel(node, 'NoSelect/Label', value);
        this.setLabel(node, 'YesSelect/Label', value);
    }

    private showAllRoomsForSelectedGame(): void {
        this.showRoomTabs();
        this.selectedRoomFilter = null;
        this.saveRoomTabSelection('');
        const roomCount = this.selectedGameFilter
            ? this.rooms.filter((room) => this.gameFilterKey(room) === this.selectedGameFilter).length
            : this.rooms.length;
        console.info('[ClubRoomTabs] select-all-rooms', {
            clubId: this.clubId(), selectedGame: this.selectedGameFilter || 'all', roomCount,
        });
        this.renderRoomTabs();
        this.renderRooms();
    }

    private bindRoomTabsVisibility(
        form: LegacyForm,
        roomTabs: Node | null,
        favoriteList: Node | null,
        tabsButton: Node | null,
        roomListMark: Node | null,
    ): void {
        const roomView = roomTabs?.getChildByName('View') ?? null;
        const roomAll = roomView?.getChildByName('Content')?.getChildByName('All') ?? null;
        const roomGames = roomView?.getChildByName('GameViewport')?.getChildByName('Games') ?? null;
        const routePointer = (event: EventTouch): void => {
            const target = event.target as Node | null;
            if (this.roomListScrollGesture) {
                this.roomListScrollGesture = false;
                this.showRoomTabs();
                return;
            }
            const button = this.closestButton(target, form.node);
            if (this.nodeContains(tabsButton, target)
                || Boolean(button && (this.nodeContains(favoriteList, button)
                    || this.nodeContains(roomAll, button)
                    || this.nodeContains(roomGames, button)))) {
                this.showRoomTabs();
                return;
            }
            if (button) {
                this.hideRoomTabs();
                return;
            }
            this.hideRoomTabs();
        };
        form.node.on(Node.EventType.TOUCH_END, routePointer, this, true);
        form.node.on(Node.EventType.MOUSE_UP, routePointer, this, true);
        this.disposers.push(() => {
            if (!form.node.isValid) return;
            form.node.off(Node.EventType.TOUCH_END, routePointer, this, true);
            form.node.off(Node.EventType.MOUSE_UP, routePointer, this, true);
        });

        const showWhileScrolling = (): void => {
            this.roomListScrollGesture = true;
            this.roomListScrollEpoch += 1;
            this.showRoomTabs();
        };
        const finishScrolling = (): void => {
            const epoch = this.roomListScrollEpoch;
            this.showRoomTabs();
            void Promise.resolve().then(() => {
                if (epoch === this.roomListScrollEpoch) this.roomListScrollGesture = false;
            });
        };
        if (!roomListMark) return;
        roomListMark.on(ScrollView.EventType.SCROLL_BEGAN, showWhileScrolling);
        roomListMark.on(ScrollView.EventType.SCROLLING, showWhileScrolling);
        roomListMark.on(ScrollView.EventType.SCROLL_ENDED, finishScrolling);
        this.disposers.push(() => {
            this.roomListScrollEpoch += 1;
            this.roomListScrollGesture = false;
            if (!roomListMark.isValid) return;
            roomListMark.off(ScrollView.EventType.SCROLL_BEGAN, showWhileScrolling);
            roomListMark.off(ScrollView.EventType.SCROLLING, showWhileScrolling);
            roomListMark.off(ScrollView.EventType.SCROLL_ENDED, finishScrolling);
        });
    }

    private setFavoriteTabsOpen(open: boolean): void {
        const form = this.activeForm;
        if (!form) return;
        if (open) {
            this.closeMoreMenu(form);
            this.showRoomTabs();
        }
        const favoriteList = this.findMainNode(form, 'FavoriteList');
        if (!favoriteList) return;
        const width = favoriteList.getComponent(UITransform)?.width ?? 250;
        const epoch = ++this.favoriteTabsAnimationEpoch;
        this.favoriteTabsOpen = open;
        Tween.stopAllByTarget(favoriteList);
        tween(favoriteList).to(0.2, {
            position: favoriteList.position.clone().set(this.favoriteListClosedX + (open ? width : 0),
                favoriteList.position.y, favoriteList.position.z),
        }, { easing: 'quadOut' }).call(() => {
            if (epoch !== this.favoriteTabsAnimationEpoch || this.activeForm !== form
                || this.favoriteTabsOpen !== open) return;
            this.setFavoriteTabsHint(this.findMainNode(form, 'Btn_Tabs'), open);
        }).start();
        console.info('[ClubRoomTabs] favorite-list', {
            clubId: this.clubId(), open, offsetX: open ? width : 0,
        });
    }

    private showRoomTabs(): void {
        this.setRoomTabsVisible(true);
    }

    private hideRoomTabs(): void {
        this.setRoomTabsVisible(false);
    }

    private setRoomTabsVisible(visible: boolean): void {
        const form = this.activeForm;
        if (!form) return;
        const roomTabs = this.findMainNode(form, 'RoomTabs');
        const roomGames = this.roomGamesNode(roomTabs);
        if (!roomGames) return;
        const targetY = visible ? this.roomGamesShownY : this.roomGamesHiddenY;
        if (this.roomGamesVisible === visible) return;
        const epoch = ++this.roomGamesAnimationEpoch;
        this.roomGamesVisible = visible;
        Tween.stopAllByTarget(roomGames);
        tween(roomGames).to(0.2, {
            position: roomGames.position.clone().set(roomGames.position.x, targetY, roomGames.position.z),
        }, { easing: 'quadOut' }).call(() => {
            if (epoch !== this.roomGamesAnimationEpoch || this.activeForm !== form
                || this.roomGamesVisible !== visible) return;
        }).start();
    }

    private resetFavoriteTabsForShow(form: LegacyForm): void {
        this.favoriteTabsAnimationEpoch += 1;
        const favoriteList = this.findMainNode(form, 'FavoriteList');
        const roomTabs = this.findMainNode(form, 'RoomTabs');
        const roomGames = this.roomGamesNode(roomTabs);
        if (favoriteList) Tween.stopAllByTarget(favoriteList);
        if (roomGames) Tween.stopAllByTarget(roomGames);
        const positions = this.favoriteTabsClosedPositions.get(form.node);
        if (positions) {
            this.favoriteListClosedX = positions.favoriteX;
        } else {
            const width = favoriteList?.getComponent(UITransform)?.width ?? 0;
            this.favoriteListClosedX = (favoriteList?.position.x ?? 0) - (this.favoriteTabsOpen ? width : 0);
            this.favoriteTabsClosedPositions.set(form.node, {
                favoriteX: this.favoriteListClosedX,
            });
        }
        this.favoriteTabsOpen = false;
        this.roomGamesVisible = false;
        if (favoriteList) favoriteList.setPosition(this.favoriteListClosedX,
            favoriteList.position.y, favoriteList.position.z);
        const shownY = this.roomGamesShownPositions.get(form.node) ?? roomGames?.position.y ?? 0;
        this.roomGamesShownY = shownY;
        this.roomGamesHiddenY = roomGames ? this.roomGamesHiddenPosition(roomGames, shownY) : shownY - 110;
        this.roomGamesAnimationEpoch += 1;
        if (roomGames) roomGames.setPosition(roomGames.position.x,
            this.roomGamesHiddenY, roomGames.position.z);
        this.setFavoriteTabsHint(this.findMainNode(form, 'Btn_Tabs'), false);
    }

    private setFavoriteTabsHint(button: Node | null, open: boolean): void {
        const select = button?.getChildByName('Lab_Select') ?? null;
        const collapse = button?.getChildByName('Lab_Collapse') ?? null;
        if (select) select.active = !open;
        if (collapse) collapse.active = open;
    }

    private roomGamesHiddenPosition(roomGames: Node, shownY: number): number {
        const viewTransform = roomGames.parent?.getComponent(UITransform) ?? null;
        const dynamicTops = roomGames.children.map((child) => {
            const transform = child.getComponent(UITransform);
            return child.position.y + (transform?.height ?? 0) * (1 - (transform?.anchorY ?? 0.5));
        });
        const dynamicTop = dynamicTops.length > 0 ? Math.max(...dynamicTops) : 0;
        if (!viewTransform) return shownY - dynamicTop - 110;
        const visibleBottom = -viewTransform.height * viewTransform.anchorY;
        return visibleBottom - dynamicTop - 10;
    }

    private roomGamesNode(roomTabs: Node | null): Node | null {
        return roomTabs?.getChildByName('View')
            ?.getChildByName('GameViewport')
            ?.getChildByName('Games') ?? null;
    }

    private alignRoomGamesViewport(roomView: Node, roomAll: Node, gameViewport: Node): void {
        const viewTransform = roomView.getComponent(UITransform);
        const allTransform = roomAll.getComponent(UITransform);
        const viewportTransform = gameViewport.getComponent(UITransform);
        if (!viewTransform || !allTransform || !viewportTransform) return;
        const allRight = this.localXWithin(roomAll, roomView)
            + allTransform.width * (1 - allTransform.anchorX);
        const left = allRight + 20;
        gameViewport.setPosition(left, gameViewport.position.y, gameViewport.position.z);
        viewportTransform.width = Math.max(0, viewTransform.width - left);
        const widget = gameViewport.getComponent(Widget);
        if (widget) {
            widget.left = left;
            widget.right = 0;
            widget.updateAlignment();
        }
    }

    private localXWithin(node: Node, ancestor: Node): number {
        let x = 0;
        for (let current: Node | null = node; current && current !== ancestor; current = current.parent) {
            x += current.position.x;
        }
        return x;
    }

    private nodeContains(root: Node | null, target: Node | null): boolean {
        for (let current = target; current; current = current.parent) {
            if (current === root) return true;
        }
        return false;
    }

    private closestButton(target: Node | null, boundary: Node): Node | null {
        for (let current = target; current; current = current.parent) {
            if (current.getComponent(Button)) return current;
            if (current === boundary) break;
        }
        return null;
    }

    private gameFilterKey(room: ClubRoom): string {
        // Active-room projections may only carry the shared numeric gameId. Regional
        // variants such as CD201 and LS201 can therefore not be distinguished from
        // that field alone. Resolve the active desk through its authoritative room
        // template first so a selected gameplay never absorbs another region's desks.
        if (Number(room.roomId ?? room.roomID ?? 0) > 0) {
            const template = this.rooms.find((candidate) =>
                Number(candidate.roomId ?? candidate.roomID ?? 0) <= 0
                && this.sameRoomTemplate(room, candidate));
            if (template) {
                const templateGameCode = this.resolveCatalogGameCode(template);
                if (templateGameCode) return templateGameCode;
            }
        }
        const gameCode = this.resolveCatalogGameCode(room);
        return gameCode || `Game${Number(room.gameId ?? 0)}`;
    }

    private gameDisplayName(room: ClubRoom): string {
        const gameCode = this.resolveCatalogGameCode(room);
        const catalogName = gameCode ? CATALOG_GAME_METADATA[gameCode]?.displayName : undefined;
        return String(catalogName ?? this.gameNames.get(Number(room.gameId ?? 0))
            ?? room.gameName ?? room.gameCode ?? '');
    }

    private roomFilterKey(room: ClubRoom): string {
        const tagId = Number(room.tagId ?? room.configId ?? 0);
        if (tagId > 0) return `Tag${tagId}`;
        const templateCode = String(room.templateCode ?? room.clubTemplateCode ?? '').trim();
        if (templateCode) return `Template${templateCode}`;
        return `Game${Number(room.gameId ?? 0)}-${this.roomDisplayName(room)}`;
    }

    private roomsForCurrentFilter(): ClubRoom[] {
        const gameRooms = this.selectedGameFilter
            ? this.rooms.filter((room) => this.gameFilterKey(room) === this.selectedGameFilter)
            : this.rooms;
        return this.selectedRoomFilter
            ? gameRooms.filter((room) => this.sameRoomTemplate(room, this.selectedRoomFilter as ClubRoom))
            : gameRooms;
    }

    private isUsableTemplateKey(candidate: unknown): boolean {
        if (candidate === undefined || candidate === null) return false;
        const value = String(candidate).trim();
        if (!value) return false;
        const numeric = Number(value);
        return !Number.isFinite(numeric) || numeric > 0;
    }

    private firstPositiveInteger(candidates: readonly unknown[]): number | null {
        for (const candidate of candidates) {
            if (typeof candidate !== 'number' && typeof candidate !== 'string') continue;
            if (typeof candidate === 'string' && candidate.trim() === '') continue;
            const value = typeof candidate === 'number' ? candidate : Number(candidate.trim());
            if (Number.isSafeInteger(value) && value > 0) return value;
        }
        return null;
    }

    private firstNonEmptyString(candidates: readonly unknown[]): string {
        for (const candidate of candidates) {
            if (typeof candidate !== 'string') continue;
            const value = candidate.trim();
            if (value) return value;
        }
        return '';
    }

    /** Route one rendered desk through the Hall boundary; templates are not entity rooms. */
    private emitClubDeskEntry(room: ClubRoom): boolean {
        const gameCode = this.roomGameCode(room);
        let canonicalIdentity;
        try {
            canonicalIdentity = requireCanonicalClubRoomProjection(room);
        } catch (error: unknown) {
            void this.forms.show('UIMessage_Drift', null, null,
                error instanceof Error ? error.message : '房间身份合同缺失或不匹配，已拒绝进入');
            return false;
        }
        this.saveQuickJoinSelection(room);
        this.refreshQuickJoinLabel();
        this.mainNode.emit('legacy-club-join-room', {
            ...room,
            gameName: gameCode || room.gameName,
            clubId: this.club?.id,
            unionId: this.club?.unionId,
            canonicalIdentity: canonicalIdentity.client,
            waitingEntry: this.isWaitingEntry(room),
        });
        return true;
    }

    private templateDeskIdentity(room: ClubRoom): string {
        if (this.isUsableTemplateKey(room.roomKey)) return String(room.roomKey).trim();
        return this.roomFilterKey(room);
    }

    private clearRoomFilterListeners(): void {
        for (const dispose of this.roomFilterDisposers.splice(0)) dispose();
    }

    /** Waiting entry is opt-in by stable business code; every unlisted game stays direct. */
    private isWaitingEntry(room: ClubRoom): boolean {
        // Hall room details may return only roomId/tagId and the shared numeric
        // gameId after the player has occupied a seat. Resolve that compact
        // projection through its club template as well; otherwise LS201 is
        // mistaken for a direct-entry game and RoomDetails stays hidden.
        return this.gameFilterKey(room) === 'liangshan2003';
    }

    private roomGameCode(room: ClubRoom): string {
        const explicit = String(room.gameCode ?? room.game_code ?? '').trim().toUpperCase();
        if (explicit) return explicit;
        return String(this.gameNames.get(Number(room.gameId ?? 0)) ?? room.gameName ?? '').trim().toUpperCase();
    }


    private renderDeskUsers(root: Node, room: ClubRoom, commonHeadPrefab: Prefab | null, avatarLayerParent?: Node): void {
        const seats: Node[] = [];
        const visit = (node: Node): void => {
            // The desk is populated before it is attached to the scroll content, so
            // activeInHierarchy is false even for the selected prefab branch.
            if (!node.active) return;
            if (node.name === 'ClubDeskSeat') seats.push(node);
            for (const child of node.children) visit(child);
        };
        visit(root);
        // Templates are not rooms. Only an entity room's authoritative, explicitly
        // indexed occupied positions may light up a seat.
        const positions = Number(room.roomId ?? room.roomID ?? 0) > 0 && Array.isArray(room.posList)
            ? room.posList as Array<Record<string, unknown> | undefined>
            : [];
        const seatIndex = (value: unknown): number | null => {
            if (typeof value !== 'number' && (typeof value !== 'string' || !/^(0|[1-9]\d*)$/.test(value))) return null;
            const index = Number(value);
            return Number.isSafeInteger(index) && index >= 0 ? index : null;
        };
        let avatarLayer: Node | null = null;
        for (const seat of seats) {
            const seatNo = seatIndex(seat.parent?.name);
            const player = seatNo === null ? undefined : positions.find(value => seatIndex(value?.pos) === seatNo);
            const playerId = Number(player?.pid ?? 0);
            const occupied = Number.isSafeInteger(playerId) && playerId > 0;
            const emptyState = seat.getChildByName('EmptyState');
            const playerAnchor = seat.getChildByName('Direction')?.getChildByName('UserAnchor');
            let commonHead = playerAnchor?.getChildByName('CommonHead') ?? null;
            if (occupied && playerAnchor && !commonHead && commonHeadPrefab) {
                commonHead = instantiate(commonHeadPrefab);
                commonHead.name = 'CommonHead';
                commonHead.setPosition(0, 0, 0);
                playerAnchor.addChild(commonHead);
            }
            if (occupied && commonHead && avatarLayerParent) {
                if (!avatarLayer) {
                    // A per-desk presentation layer, not a reorder of Desk, seats or chairs.
                    // Keep RoomInfo above it and all touches inside the existing desk slot.
                    avatarLayer = new Node('OccupiedDeskAvatars');
                    avatarLayer.layer = avatarLayerParent.layer;
                    avatarLayerParent.addChild(avatarLayer);
                    const roomInfo = avatarLayerParent.getChildByName('RoomInfo');
                    if (roomInfo) avatarLayer.setSiblingIndex(roomInfo.getSiblingIndex());
                }
                commonHead.setParent(avatarLayer, true);
            }
            const headController = commonHead ? commonHead.getComponent(CommonHeadController) : null;
            if (commonHead && !headController) throw new Error('CommonHead 缺少 CommonHeadController');
            const playerState = headController ? headController.useVariant('Stat') : null;
            if (emptyState) emptyState.active = !occupied;
            if (playerState) {
                playerState.active = occupied;
                if (occupied) {
                    this.setDescendantLabel(playerState, 'Lb_UserName', String(player?.name ?? ''));
                    const onlineState = this.findDescendant(playerState, 'OnlineState');
                    const online = player?.online ?? player?.isOnline ?? false;
                    if (onlineState) onlineState.active = online === true || Number(online) === 1;
                    if (!headController) throw new Error('已占用座位缺少 CommonHeadController');
                    void headController.showUserAvatar(playerId,
                        String(player?.headImageUrl ?? player?.iconUrl ?? player?.avatarUrl ?? ''));
                }
            }
        }
    }

    private roomDisplayName(room: ClubRoom): string {
        const roomName = String(room.roomName ?? '').trim();
        if (roomName) return roomName;
        const gameCode = this.resolveCatalogGameCode(room);
        const catalogName = gameCode ? CATALOG_GAME_METADATA[gameCode]?.displayName : undefined;
        return String(catalogName ?? room.gameName ?? room.gameCode ?? room.game_code ?? '');
    }

    private roomBaseScore(room: ClubRoom): string {
        const value = Number(room.baseScore);
        return Number.isFinite(value) ? String(value) : '';
    }

    public prewarmDeskPresentation(): void {
        void this.loadClubDeskPrefab().catch(() => undefined);
    }

    private loadClubDeskPrefab(): Promise<Prefab | null> {
        if (this.clubDeskPrefab?.isValid) return Promise.resolve(this.clubDeskPrefab);
        if (this.clubDeskPrefabLoading) return this.clubDeskPrefabLoading;
        const pending = this.loadPrefab(CLUB_DESK_PREFAB.bundle, CLUB_DESK_PREFAB.path)
            .then((prefab) => { this.clubDeskPrefab = prefab; return prefab; })
            .finally(() => { this.clubDeskPrefabLoading = null; });
        this.clubDeskPrefabLoading = pending;
        return pending;
    }

    private loadCommonHeadPrefab(): Promise<Prefab | null> {
        if (this.commonHeadPrefab?.isValid) return Promise.resolve(this.commonHeadPrefab);
        if (this.commonHeadPrefabLoading) return this.commonHeadPrefabLoading;
        const pending = this.loadPrefab(COMMON_HEAD_PREFAB.bundle, COMMON_HEAD_PREFAB.path)
            .then((prefab) => { this.commonHeadPrefab = prefab; return prefab; })
            .finally(() => { this.commonHeadPrefabLoading = null; });
        this.commonHeadPrefabLoading = pending;
        return pending;
    }

    private async loadPrefab(bundleName: string, assetPath: string): Promise<Prefab | null> {
        const generation = this.assetLoadGeneration;
        try {
            const bundle = await this.assets.bundle(bundleName);
            const prefab = await this.assets.load(assetPath, Prefab, bundle);
            if (generation !== this.assetLoadGeneration) {
                this.assets.release(prefab);
                return null;
            }
            return prefab;
        } catch {
            return null;
        }
    }

    private clubDeskShapes(root: Node): Node[] | null {
        const shapes: Node[] = [];
        for (const name of ['Long', 'Round', 'Square']) {
            const matches = this.findAllDescendants(root, name)
                .filter((node) => Boolean(node.getComponent(UITransform)));
            if (matches.length !== 1) {
                console.error('[ClubDesk] expected one shape', name, root.getPathInHierarchy(),
                    matches.map((node) => node.getPathInHierarchy()));
                return null;
            }
            shapes.push(matches[0]);
        }
        return shapes;
    }

    private clubDeskUsers(shape: Node): Node[] | null {
        const players: Node[] = [];
        const visit = (node: Node): void => {
            if (node.name.startsWith('Users_') && node.getComponent(UITransform)) players.push(node);
            for (const child of node.children) visit(child);
        };
        visit(shape);
        for (const name of new Set(players.map((node) => node.name))) {
            const matches = players.filter((node) => node.name === name);
            if (matches.length > 1) {
                console.error('[ClubDesk] duplicate player layout', name,
                    matches.map((node) => node.getPathInHierarchy()));
                return null;
            }
        }
        return players;
    }

    private selectClubDeskVariant(root: Node, room: ClubRoom): boolean {
        const gameCode = this.resolveCatalogGameCode(room);
        const playerCount = Math.trunc(Number(room.playerNum ?? 0));
        const selection = gameCode ? resolveClubDeskVariant(gameCode, playerCount) : null;
        if (!selection) return false;
        const shapes = this.clubDeskShapes(root);
        if (!shapes) return false;
        const shape = shapes.find((node) => node.name === selection.shapeName)!;
        const players = this.clubDeskUsers(shape);
        if (!players) return false;
        if (!players.some((node) => node.name === selection.playersName)) {
            console.error('[ClubDesk] required player layout missing', selection.playersName,
                shape.getPathInHierarchy());
            return false;
        }
        for (const candidate of shapes) candidate.active = candidate === shape;
        for (const candidate of players) candidate.active = candidate.name === selection.playersName;
        const activeUsers = players.find((candidate) => candidate.name === selection.playersName)!;
        const template = Number(room.roomId ?? room.roomID ?? 0) > 0
            ? this.exactDeskTemplate(room, this.rooms.filter(item => Number(item.roomId ?? item.roomID ?? 0) <= 0))
            : undefined;
        this.applyClubDeskColor(activeUsers, selection.shapeName,
            this.roomDeskColor(template) ?? this.roomDeskColor(room) ?? 0);
        return true;
    }

    private applyClubDeskColor(
        players: Node,
        shapeName: ClubDeskVariantSelection['shapeName'],
        deskColor: number,
    ): void {
        const frameUuid = resolveClubDeskColorFrame(shapeName, deskColor);
        const sprite = players.getChildByName('Desk')?.getComponent(Sprite) ?? null;
        if (!frameUuid || !sprite) return;
        const epoch = this.visualEpoch;
        void this.loadSpriteFrameByUuid(frameUuid).then((frame) => {
            if (epoch !== this.visualEpoch || !players.isValid || !sprite.node.isValid || !frame) return;
            this.setSpriteFrame(sprite, frame);
        });
    }

    private activeClubDeskUsers(root: Node): Node | null {
        const shapes = this.clubDeskShapes(root);
        const activeShapes = shapes?.filter((node) => node.active) ?? [];
        if (activeShapes.length !== 1) return null;
        const players = this.clubDeskUsers(activeShapes[0])?.filter((node) => node.active) ?? [];
        return players.length === 1 ? players[0] : null;
    }

    private resolveCatalogGameCode(room: ClubRoom): string {
        // Template packets vary between stable code, catalog id and catalog display name.
        // Every representation is resolved through the one authoritative Catalog; no aliases
        // or numeric-range classification are introduced here.
        for (const value of [room.gameCode, room.game_code, room.gameId, room.gameType, room.gameName]) {
            const text = String(value ?? '').trim();
            if (!text) continue;
            if (CATALOG_GAME_METADATA[text]) return text;
            const gameId = Number(text);
            const match = Object.entries(CATALOG_GAME_METADATA).find(([, metadata]) =>
                (Number.isSafeInteger(gameId) && gameId > 0 && metadata.gameId === gameId)
                || metadata.displayName === text);
            if (match) return match[0];
        }
        return '';
    }

    private async openRoomDetail(room: ClubRoom, roomInfo: Node | null): Promise<void> {
        const key = String(room.roomKey ?? '');
        if (!key || this.roomDetailPending.has(key)) return;
        this.roomDetailPending.add(key);
        try {
            const unionId = Number(this.club?.unionId ?? 0);
            const packet = unionId > 0 ? 'union.CUnionRoomInfoDetails' : 'club.CClubRoomInfoDetails';
            const detailRequest = this.client.request<unknown>(packet, {
                clubId: this.club?.id,
                unionId: unionId || undefined,
                roomKey: room.roomKey,
            });
            const [detail, listedRoomFields] = await Promise.all([detailRequest, this.loadRoomRuleFields(room)]);
            const detailRoom = detail && typeof detail === 'object' && !Array.isArray(detail)
                ? detail as ClubRoom : {};
            const ruleFields = listedRoomFields ?? await this.loadRoomRuleFields({ ...room, ...detailRoom });
            await this.forms.show('ui/club/UIClubRoomJoin', detail, roomInfo, room, ruleFields);
        } catch {
            await this.forms.show('UIMessage_Drift', null, null, '获取房间详细配置失败');
        } finally {
            this.roomDetailPending.delete(key);
        }
    }

    private setDeskRoomInfo(node: Node | null): void {
        if (this.deskRoomInfo?.isValid) this.deskRoomInfo.active = false;
        let previewOwned = false;
        for (let current = node; current; current = current.parent) {
            if (current.name === 'RoomDetailDeskPreview') { previewOwned = true; break; }
        }
        this.deskRoomInfo = node?.isValid && previewOwned ? node : null;
        if (this.deskRoomInfo) this.deskRoomInfo.active = true;
    }

    private loadRoomRuleFields(room: ClubRoom): Promise<readonly HallRoomRuleField[] | null> {
        return this.loadRoomRuleConfiguration(room).then(configuration => {
            const fields = configuration?.ui?.fields;
            return Array.isArray(fields) ? fields : null;
        });
    }

    private async withXmlTemplateDimensions(room: ClubRoom): Promise<ClubRoom> {
        if ((Number(room.playerNum) > 0 && Number(room.setCount) > 0)
            || !Object.keys(room).some(key => key.startsWith('xmlGroup_'))) return room;
        const configuration = await this.loadRoomRuleConfiguration(room);
        const savedVersion = String(room.playVersion ?? '').trim();
        const savedHash = String(room.roomRuleSourceHash ?? '').trim();
        if (!configuration || (savedVersion && configuration.playVersion !== savedVersion)
            || (savedHash && configuration.ui.roomRuleSourceHash !== savedHash)) return room;
        const fields = configuration.ui.fields ?? [];
        // Historical rows must use their saved selections, not whichever values
        // the current release happens to set as defaults.
        const hasSavedSelection = (runtimeType: number): boolean => fields.some(field => {
            const selected = room[field.key];
            const indices = Array.isArray(selected) ? selected : [selected];
            return indices.some(index =>
                Number.isInteger(index) && field.options?.[Number(index)]?.runtimeType === runtimeType);
        });
        if (!hasSavedSelection(10) || !hasSavedSelection(8)) return room;
        const quote = xmlRoomCardQuote(configuration, room);
        return quote ? {
            ...room,
            playerNum: Number(room.playerNum) > 0 ? room.playerNum : quote.players,
            setCount: Number(room.setCount) > 0 ? room.setCount : quote.rounds,
        } : room;
    }

    private loadRoomRuleConfiguration(room: ClubRoom): Promise<HallRoomConfiguration | null> {
        const gateway = this.hallRoomGateway as RoomRuleMetadataGateway;
        if (typeof gateway.catalog !== 'function' || typeof gateway.configuration !== 'function') {
            return Promise.resolve(null);
        }
        const gameId = Number(room.gameId ?? room.gameType);
        if (!Number.isSafeInteger(gameId) || gameId <= 0) return Promise.resolve(null);
        const gameCode = String(room.gameCode ?? room.game_code ?? '').trim().toLowerCase();
        const cacheKey = `${gameId}:${gameCode}`;
        let request = this.roomRuleMetadata.get(cacheKey);
        if (!request) {
            const getCatalog = gateway.catalog.bind(gateway);
            const getConfiguration = gateway.configuration.bind(gateway);
            request = getCatalog('ALL').then(async (games) => {
                const matches = games.filter((game) => Number(game.gameId) === gameId
                    && (!gameCode || game.gameCode.trim().toLowerCase() === gameCode));
                if (matches.length !== 1) return null;
                const game = matches[0];
                const configuration = await getConfiguration(game);
                if (Number(configuration.gameId) !== gameId
                    || configuration.playVersion !== game.playVersion
                    || configuration.classificationRegionCode !== game.classificationRegionCode) return null;
                return configuration;
            }).catch((error: unknown) => {
                this.roomRuleMetadata.delete(cacheKey);
                console.warn('[ClubRoomJoin] rule schema unavailable', {
                    gameId, gameCode, error: error instanceof Error ? error.message : String(error),
                });
                return null;
            });
            this.roomRuleMetadata.set(cacheKey, request);
        }
        return request;
    }

    /** Render the authoritative detail packet into the original 2.2.2 room-detail prefab. */
    private renderRoomDetail(
        form: LegacyForm,
        body: unknown,
        sourceRoom?: unknown,
        ruleFieldsValue?: unknown,
    ): void {
        const room = body && typeof body === 'object' ? body as Record<string, unknown> : {};
        const rawConfig = room.roomCfg ?? room.bRoomConfigure ?? room.rules;
        const rawCfg = this.roomRuleRecord(rawConfig) ?? {};
        const base = this.roomRuleRecord(rawCfg.baseCreateRoom) ?? {};
        const clubConfig = this.roomRuleRecord(rawCfg.clubRoomCfg) ?? {};
        const cfg = { ...clubConfig, ...base, ...rawCfg };
        const ruleFields = Array.isArray(ruleFieldsValue)
            ? ruleFieldsValue.filter((field): field is HallRoomRuleField => Boolean(field
                && typeof field === 'object' && typeof (field as HallRoomRuleField).key === 'string'))
            : [];
        const hasRuleSchema = Array.isArray(ruleFieldsValue);
        const positions = Array.isArray(room.posList)
            ? room.posList.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
            : [];
        const playerNum = Math.max(2, Number(room.playerNum ?? cfg.playerNum ?? cfg.playerCount ?? 4));
        const setCount = Number(room.setCount ?? cfg.setCount ?? cfg.roundCount ?? 0);
        const setId = Number(room.setId ?? 0);
        const gameId = Number(room.gameId ?? cfg.gameId ?? 0);
        const joinList = this.findDescendant(form.node, playerNum > 4 ? 'join_list' : 'join_list2');
        const otherList = this.findDescendant(form.node, playerNum > 4 ? 'join_list2' : 'join_list');
        if (joinList) joinList.active = true;
        if (otherList) otherList.active = false;

        const occupiedCount = positions.filter((item) => Number(item.pid ?? 0) > 0).length;
        const gameName = this.gameNames.get(gameId) ?? String(room.gameName ?? cfg.gameName ?? room.gameType ?? '玩法名称未配置');
        const rawDescription = String(room.wanfaDesc ?? room.ruleDescription ?? cfg.wanfaDesc ?? cfg.ruleDescription ?? cfg.playingInfo ?? '').trim();
        const description = rawDescription === '玩法规则未配置' ? '' : rawDescription;
        const baseScore = room.baseScore ?? cfg.baseScore ?? base.baseScore;
        const entry = cfg.JoinGamePoint ?? cfg.roomSportsThreshold;
        const exit = cfg.autoDismiss;
        const selectedRules = this.selectedRoomRules(ruleFields, [
            this.roomRuleRecord(room.rules), this.roomRuleRecord(rawCfg.rules), clubConfig, base, rawCfg, cfg, room,
        ].filter((source): source is Record<string, unknown> => source !== null));
        this.setLabel(form.node, 'GameRule/View/Content/GameName', gameName);
        this.setLabel(form.node, 'GameRule/View/Content/RoomID', `房间号:${String(room.roomKey ?? '未配置')}`);
        const ruleNode = form.node.getChildByPath('GameRule/View/Content/Rule');
        const ruleText = ruleNode?.getComponent(RichText);
        if (ruleText && ruleNode) {
            const ruleTransform = ruleNode.getComponent(UITransform);
            const fontSize = Math.max(1, Number(ruleText.fontSize) || 25);
            const lineHeight = Math.max(28, Math.ceil(fontSize * 1.25));
            ruleText.lineHeight = lineHeight;
            const text = [
                `底分:${baseScore ?? '未配置'}分  入场:${entry ?? '未配置'}分  离场:${exit ?? '未配置'}分`,
                description,
                selectedRules.length ? `玩法规则：${selectedRules.join('，')}` : '',
                !description && !selectedRules.length
                    ? (hasRuleSchema ? '暂无已勾选的玩法规则' : '玩法规则标签暂不可用')
                    : '',
            ].filter(Boolean).join('\n');
            ruleText.string = text;
            if (ruleTransform) {
                const width = Math.max(1, ruleTransform.width);
                ruleText.maxWidth = width;
                ruleTransform.setContentSize(width, this.estimateRichTextHeight(text, width, fontSize, lineHeight));
            }
            form.node.getChildByPath('GameRule/View/Content')?.getComponent(Layout)?.updateLayout();
        }
        const dismissButton = form.node.getChildByPath('Btns/Btn_DismissRoom');
        if (dismissButton) {
            dismissButton.active = occupiedCount > 0 && this.canDismissRoom();
            const button = dismissButton.getComponent(Button);
            // The current client/server protocol exposes no waiting-room disband
            // command. Keep the correctly permission-gated control visible but inert.
            if (button) button.interactable = false;
        }
        this.centerRoomDetailButtons(form.node);
        if (joinList) {
            this.setLabel(joinList, 'zhuozi/lb_state', setId > 0 ? '游戏中...' : '等待中...');
            for (let index = 0; index < 10; index += 1) {
                const user = joinList.getChildByName(`user${index}`);
                if (!user) continue;
                user.active = index < playerNum;
                const player = positions.find((item) => Number(item.pos ?? -1) === index)
                    ?? positions.find((item, positionIndex) => positionIndex === index);
                const occupied = Number(player?.pid ?? 0) > 0;
                const join = user.getChildByName('btn_join');
                if (join) join.active = !occupied;
                this.setLabel(user, 'lb_username', occupied ? String(player?.name ?? `玩家${player?.pid}`) : '');
            }
        }
        void this.renderRoomDetailDesk(form, room, sourceRoom);
    }

    private roomRuleRecord(value: unknown): Record<string, unknown> | null {
        if (value && typeof value === 'object' && !Array.isArray(value)) {
            return value as Record<string, unknown>;
        }
        if (typeof value !== 'string' || !value.trim()) return null;
        try {
            const decoded = JSON.parse(value) as unknown;
            return decoded && typeof decoded === 'object' && !Array.isArray(decoded)
                ? decoded as Record<string, unknown> : null;
        } catch {
            return null;
        }
    }

    private decodeRoomRuleValue(value: unknown): unknown {
        if (typeof value !== 'string' || !value.trim().startsWith('[')) return value;
        try {
            const decoded = JSON.parse(value) as unknown;
            return Array.isArray(decoded) ? decoded : value;
        } catch {
            return value;
        }
    }

    private selectedRoomRules(
        fields: readonly HallRoomRuleField[],
        sources: readonly Record<string, unknown>[],
    ): string[] {
        const excludedKeys = new Set(['baseScore', 'JoinGamePoint', 'roomSportsThreshold', 'autoDismiss']);
        const summaries: string[] = [];
        for (const field of fields) {
            const key = String(field.key ?? '').trim();
            if (!key || excludedKeys.has(key) || field.visible === false) continue;
            const source = sources.find(candidate => Object.prototype.hasOwnProperty.call(candidate, key)
                && candidate[key] !== undefined && candidate[key] !== null);
            if (!source) continue;
            const rawValue = source[key];
            const value = this.decodeRoomRuleValue(rawValue);
            const options = Array.isArray(field.options) ? field.options : [];
            const optionValue = (option: unknown): unknown => option && typeof option === 'object'
                ? (option as Record<string, unknown>).value : option;
            const optionLabel = (option: unknown): string => option && typeof option === 'object'
                ? String((option as Record<string, unknown>).label ?? (option as Record<string, unknown>).value ?? '')
                : String(option ?? '');
            const matches = (left: unknown, right: unknown): boolean =>
                typeof left === 'boolean' && typeof right === 'boolean'
                    ? left === right : String(left) === String(right);
            const label = String(field.label ?? field.key).trim();
            const control = String(field.control ?? '').trim().toLowerCase();
            if (control === 'number') {
                if (typeof value === 'number' || typeof value === 'string') summaries.push(`${label}:${String(value)}`);
                continue;
            }
            if (control === 'checkbox' || control === 'multi_select') {
                if (options.length === 1 && typeof optionValue(options[0]) === 'boolean') {
                    const checked = value === true || (Array.isArray(value) && value.some(item => item === true));
                    if (checked) summaries.push(`${label}:${optionLabel(options[0])}`);
                    continue;
                }
                const selected = Array.isArray(value) ? value : value === false ? [] : [value];
                if (!selected.length) continue;
                const matched = options.filter(option => selected.some(item => matches(item, optionValue(option))));
                const knownValues = matched.map(optionValue);
                const labels = matched.map(optionLabel).filter(Boolean);
                const unknown = selected.filter(item => !knownValues.some(known => matches(item, known)))
                    .filter(item => typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean')
                    .map(String);
                labels.push(...unknown);
                if (labels.length) summaries.push(`${label}:${labels.join('、')}`);
                continue;
            }
            if (control === 'radio' || control === 'single_select') {
                if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') continue;
                const selected = options.find(option => matches(value, optionValue(option)));
                summaries.push(`${label}:${selected ? optionLabel(selected) : String(value)}`);
            }
        }
        return summaries;
    }

    private estimateRichTextHeight(text: string, width: number, fontSize: number, lineHeight: number): number {
        let lineCount = 0;
        for (const paragraph of text.split('\n')) {
            let usedWidth = 0;
            let paragraphLines = 1;
            for (const character of Array.from(paragraph)) {
                const characterWidth = /[^\u0000-\u00ff]/u.test(character) ? fontSize : fontSize * 0.58;
                if (usedWidth > 0 && usedWidth + characterWidth > width) {
                    paragraphLines += 1;
                    usedWidth = 0;
                }
                usedWidth += characterWidth;
            }
            lineCount += paragraphLines;
        }
        return Math.max(lineHeight, lineCount * lineHeight);
    }

    private centerRoomDetailButtons(root: Node): void {
        const container = root.getChildByPath('Btns');
        const containerTransform = container?.getComponent(UITransform);
        const layout = container?.getComponent(Layout);
        if (!container || !containerTransform || !layout) return;
        const invite = container.getChildByName('Btn_InviteUser');
        const join = container.getChildByName('Btn_Join');
        const inviteTransform = invite?.getComponent(UITransform);
        const joinTransform = join?.getComponent(UITransform);
        if (!invite || !join || !inviteTransform || !joinTransform) return;

        // The invite/join pair is centered as one group. The optional dismiss
        // control stays at the container's left edge and does not shift that pair.
        layout.enabled = false;
        const gap = Math.max(0, layout.spacingX);
        const groupWidth = inviteTransform.width + gap + joinTransform.width;
        const inviteX = -groupWidth / 2 + inviteTransform.width / 2;
        const joinX = groupWidth / 2 - joinTransform.width / 2;
        invite.setPosition(inviteX, invite.position.y, invite.position.z);
        join.setPosition(joinX, join.position.y, join.position.z);

        const dismiss = container.getChildByName('Btn_DismissRoom');
        const dismissTransform = dismiss?.getComponent(UITransform);
        if (dismiss?.active && dismissTransform) {
            const leftX = -containerTransform.width / 2 + dismissTransform.width / 2;
            dismiss.setPosition(leftX, dismiss.position.y, dismiss.position.z);
        }
    }

    private async renderRoomDetailDesk(
        form: LegacyForm,
        room: Record<string, unknown>,
        sourceRoom?: unknown,
    ): Promise<void> {
        const generation = this.clearRoomDetailPreview(form);
        const tableNode = form.find('TableNode');
        if (!tableNode) return;
        const summary = sourceRoom && typeof sourceRoom === 'object'
            ? sourceRoom as ClubRoom : {};
        const rawCfg = room.roomCfg && typeof room.roomCfg === 'object'
            ? room.roomCfg as Record<string, unknown> : {};
        const base = rawCfg.baseCreateRoom && typeof rawCfg.baseCreateRoom === 'object'
            ? rawCfg.baseCreateRoom as Record<string, unknown> : {};
        const cfg = { ...base, ...rawCfg };
        const previewRoom: ClubRoom = {
            ...summary,
            ...cfg,
            ...room,
            gameId: this.firstPositiveInteger([room.gameId, cfg.gameId, summary.gameId]) ?? 0,
            gameCode: this.firstNonEmptyString([room.gameCode, cfg.gameCode, summary.gameCode]),
            game_code: this.firstNonEmptyString([room.game_code, cfg.game_code, summary.game_code]),
            gameName: this.firstNonEmptyString([room.gameName, cfg.gameName, summary.gameName,
                room.gameType, cfg.gameType, summary.gameType]),
            playerNum: this.firstPositiveInteger([
                room.playerNum, room.size, room.playerCount, room.renshu, room.maxPlayers,
                cfg.playerNum, cfg.playerCount, cfg.renshu, cfg.maxPlayers, summary.playerNum,
            ]) ?? 0,
            posList: Array.isArray(room.posList) ? room.posList : summary.posList,
            deskColor: this.roomDeskColor(room) ?? this.roomDeskColor(summary),
        };
        const prefab = await this.loadClubDeskPrefab();
        if (generation !== this.roomDetailPreviewGeneration || !form.isShown()
            || !tableNode.isValid || !prefab?.isValid) return;

        const preview = instantiate(prefab);
        UnifiedScroll.ensureTree(preview);
        preview.name = 'RoomDetailDeskPreview';
        if (!this.selectClubDeskVariant(preview, previewRoom)) {
            preview.destroy();
            return;
        }
        const detailRoomInfo = this.configureRoomInfoForDetailPreview(preview, previewRoom);
        this.setDeskRoomInfo(detailRoomInfo);
        const detailButton = this.findAllDescendants(preview, 'Btn_Detail');
        for (const button of detailButton) button.active = false;
        const previewRootButton = preview.getComponent(Button);
        if (previewRootButton) previewRootButton.enabled = false;
        const previewWidget = preview.getComponent(Widget);
        if (previewWidget) previewWidget.enabled = false;
        const targetTransform = tableNode.getComponent(UITransform);
        const previewTransform = preview.getComponent(UITransform);
        if (targetTransform && previewTransform) {
            previewTransform.setContentSize(targetTransform.contentSize);
        }
        preview.setPosition(0, 0, 0);
        preview.setScale(1, 1, 1);
        this.setDescendantLabel(preview, 'RoomName', this.roomDisplayName(previewRoom));
        this.setDescendantLabel(preview, 'RoundInfo', `${previewRoom.setId ?? 0}/${previewRoom.setCount ?? 0}`);
        this.setDescendantLabel(preview, 'Ante', this.roomBaseScore(previewRoom));
        this.renderDeskUsers(preview, previewRoom, this.commonHeadPrefab?.isValid ? this.commonHeadPrefab : null);
        if (generation !== this.roomDetailPreviewGeneration || !tableNode.isValid || !form.isShown()) {
            preview.destroy();
            return;
        }
        tableNode.addChild(preview);
    }

    private clearRoomDetailPreview(form: LegacyForm): number {
        const generation = ++this.roomDetailPreviewGeneration;
        for (const dispose of this.roomDetailDisposers.splice(0)) dispose();
        const preview = form.find('TableNode/RoomDetailDeskPreview');
        if (preview?.isValid) {
            preview.removeFromParent();
            preview.destroy();
        }
        return generation;
    }

    private configureRoomInfoForDetailPreview(root: Node, room: ClubRoom): Node | null {
        const occupiedPlayers = new Map<number, { pid: number; name: string }>();
        for (const raw of Array.isArray(room.posList) ? room.posList : []) {
            if (!raw || typeof raw !== 'object') continue;
            const position = raw as Record<string, unknown>;
            const seat = Number(position.pos);
            const pid = Number(position.pid ?? 0);
            if (Number.isSafeInteger(seat) && seat >= 0 && Number.isSafeInteger(pid) && pid > 0) {
                occupiedPlayers.set(seat, { pid, name: String(position.name ?? '').trim() });
            }
        }
        const roomInfo = this.findActiveDescendant(root, 'RoomInfo');
        if (!roomInfo) return null;
        roomInfo.active = true;
        for (const child of roomInfo.children) {
            if (!/^Btn_Del_\d+$/.test(child.name)) continue;
            const seat = Number(child.name.slice('Btn_Del_'.length));
            const player = occupiedPlayers.get(seat);
            child.active = Boolean(player);
            if (!player) continue;
            // The current server has no room_kick route on club.dispatch and the
            // detail packet has no stateVersion. Keep the visible occupied-seat
            // control confirm-only; confirming reports that no action was sent.
            const button = child.getComponent(Button) ?? child.addComponent(Button);
            button.transition = Button.Transition.NONE;
            button.interactable = true;
            const listener = (): void => { void this.confirmUnavailableRoomKick(player); };
            child.on(Button.EventType.CLICK, listener);
            this.roomDetailDisposers.push(() => {
                if (child.isValid) child.off(Button.EventType.CLICK, listener);
            });
        }
        return roomInfo;
    }

    private async confirmUnavailableRoomKick(player: { pid: number; name: string }): Promise<void> {
        if (this.roomKickConfirmationPending) return;
        this.roomKickConfirmationPending = true;
        const nickname = player.name || '该玩家';
        const confirm = await this.forms.show('UIMessage', null, null,
            `确定将${nickname}(${player.pid})踢出房间吗？`);
        if (!confirm?.node?.isValid || !confirm.node.parent) {
            this.roomKickConfirmationPending = false;
            return;
        }
        const sure = confirm.node.getChildByPath('Btn_Sure')?.getComponent(Button) ?? null;
        const cancel = confirm.node.getChildByPath('Btn_Cancel')?.getComponent(Button) ?? null;
        const close = confirm.node.getChildByPath('Btn_Close')?.getComponent(Button) ?? null;
        if (!sure || !cancel || !close) {
            this.roomKickConfirmationPending = false;
            this.forms.close('UIMessage');
            await this.forms.show('UIMessage_Drift', null, null, '踢出确认窗口缺少操作按钮，未执行任何操作');
            return;
        }
        cancel.node.active = true;
        close.node.active = true;
        let settled = false;
        const cleanup = (): void => {
            if (settled) return;
            settled = true;
            sure.node.off(Button.EventType.CLICK, accept);
            cancel.node.off(Button.EventType.CLICK, dismiss);
            close.node.off(Button.EventType.CLICK, dismiss);
            confirm.node.off(Node.EventType.PARENT_CHANGED, detached);
            this.roomKickConfirmationPending = false;
        };
        const dismiss = (): void => { cleanup(); this.forms.close('UIMessage'); };
        const accept = (): void => {
            if (settled) return;
            cleanup();
            this.forms.close('UIMessage');
            void this.forms.show('UIMessage_Drift', null, null,
                '当前服务端未提供亲友圈房间踢人接口，未发送踢人请求');
        };
        const detached = (): void => {
            void Promise.resolve().then(() => {
                if (!confirm.node.isValid || !confirm.node.parent) cleanup();
            });
        };
        sure.node.on(Button.EventType.CLICK, accept);
        cancel.node.on(Button.EventType.CLICK, dismiss);
        close.node.on(Button.EventType.CLICK, dismiss);
        confirm.node.on(Node.EventType.PARENT_CHANGED, detached);
    }

    private joinRoomFromDetail(): void {
        if (this.roomDetailEntryRequested) return;
        const room = this.roomDetailSourceRoom;
        if (!room) {
            void this.forms.show('UIMessage_Drift', null, null, '当前房间信息缺失，无法加入');
            return;
        }
        this.roomDetailEntryRequested = true;
        if (!this.emitClubDeskEntry(room)) {
            this.roomDetailEntryRequested = false;
            return;
        }
        this.forms.closeAfterPointer('ui/club/UIClubRoomJoin');
    }

    private inviteRoomFromDetail(): void {
        const detail = this.roomDetailData;
        const source = this.roomDetailSourceRoom;
        const roomId = Number(detail?.roomId ?? detail?.roomID ?? source?.roomId ?? source?.roomID ?? 0);
        if (!Number.isSafeInteger(roomId) || roomId <= 0) {
            void this.forms.show('UIMessage_Drift', null, null, '当前房间缺少有效房间ID，无法邀请玩家');
            return;
        }
        if (this.roomDetailClubId <= 0) {
            void this.forms.show('UIMessage_Drift', null, null, '当前亲友圈身份缺失，无法创建房间邀请');
            return;
        }

        const roomKey = String(detail?.roomKey ?? source?.roomKey ?? '');
        const clubName = String(detail?.name ?? this.club?.name ?? '');
        const gameId = Number(detail?.gameId ?? source?.gameId ?? 0);
        const description = String(detail?.wanfaDesc ?? detail?.ruleDescription
            ?? source?.wanfaDesc ?? source?.ruleDescription ?? this.gameNames.get(gameId) ?? '').trim();
        this.mainNode.emit('share-invite-create', {
            kind: 'ROOM',
            targetId: roomId,
            channel: 'wechat',
            title: `[${clubName}]亲友团,${roomKey}`,
            description,
        });
    }

    private matchesClub(body: unknown): boolean {
        if (!body || typeof body !== 'object' || !this.club?.id) return true;
        const packet = body as { clubId?: unknown; unionId?: unknown };
        if (packet.clubId !== undefined && String(packet.clubId) !== String(this.club.id)) return false;
        if (packet.unionId !== undefined && this.club.unionId !== undefined
            && String(packet.unionId) !== String(this.club.unionId)) return false;
        return true;
    }

    private bindCurrentRoom(root: Node): void {
        this.blockInput(root);
        this.onClick(this.find(root, 'Btn_ExitRoom'), () => { void this.exitCurrentRoom(); });
        this.onClick(this.find(root, 'Btn_RoRoom'), () => this.goCurrentRoom());
        this.onClick(this.find(root, 'BtnShowMore'), () => {
            const userList = this.find(root, 'Users');
            if (userList) userList.active = !userList.active;
        });
        const userList = this.find(root, 'Users');
        if (userList) userList.active = false;
    }

    private openCurrentRoomDetails(room: ClubRoom): void {
        const root = this.activeForm ? this.findMainNode(this.activeForm, 'ClubWaitRoom') : null;
        if (!root) {
            console.error('[ClubWaitRoom] missing-node', {
                clubId: this.clubId(), roomId: Number(room.roomId ?? room.roomID ?? 0),
            });
            return;
        }
        root.active = true;
        this.showCurrentRoom(root, room);
    }

    private closeCurrentRoomDetails(): void {
        if (this.roomDetails?.isValid) this.roomDetails.active = false;
        this.roomDetails = null;
        this.currentRoom = null;
    }

    private showCurrentRoom(root: Node, room: ClubRoom): void {
        this.roomDetails = root;
        this.currentRoom = room;
        const userList = this.find(root, 'Users');
        if (userList) userList.active = false;
        this.setLabel(root, 'Table/DeskInfo/RoomName', String(room.roomName ?? ''));
        this.setLabel(root, 'Table/DeskInfo/GameName',
            String(room.gameName ?? this.gameNames.get(Number(room.gameId ?? 0)) ?? room.gameId ?? ''));
        this.setLabel(root, 'Table/DeskInfo/BaseScore/Ante', String(room.tagId ?? room.roomKey ?? ''));
        this.setLabel(root, 'Table/DeskInfo/RoundInfo',
            `第${room.setId ?? 0}/${room.setCount ?? 0}局  ${room.playerNum ?? 0}人`);
        const positions = Array.isArray(room.posList) ? room.posList as Array<Record<string, unknown>> : [];
        let seated = 0;
        for (let index = 0; index < 8; index += 1) {
            const player = positions[index];
            const user = this.find(root, `Users/List/user_${index}`);
            const occupied = Number(player?.pid ?? 0) > 0;
            if (user) user.active = occupied;
            if (occupied) {
                seated += 1;
                this.setLabel(root, `Users/List/user_${index}/lb_name`, String(player?.name ?? ''));
            }
        }
        const words = ['', '一', '两', '三', '四', '五', '六', '七', '八'];
        this.setLabel(root, 'BtnShowMore/UserNum',
            seated === Number(room.playerNum ?? 0) ? '满座' : `${words[seated] ?? seated}人落座`);
    }

    private async exitCurrentRoom(): Promise<void> {
        const room = this.currentRoom;
        if (!room) return;
        if (Number(room.setId ?? 0) > 0) {
            await this.forms.show('UIMessage_Drift', null, null, '房间已经开始，请加入游戏发起解散');
            return;
        }
        try {
            await this.hallRoomGateway.leave(Number(room.roomId));
            this.closeCurrentRoomDetails();
            this.mainNode.emit('legacy-out-room', {});
        } catch {
            await this.forms.show('UIMessage_Drift', null, null, '退出房间失败,请进入房间操作：error02');
        }
    }

    private goCurrentRoom(): void {
        const room = this.currentRoom;
        if (!room) return;
        const gameId = Number(room.gameId ?? room.gameType ?? 0);
        const clubId = Number(this.club?.id ?? room.clubId ?? 0);
        const unionId = Number(this.club?.unionId ?? room.unionId ?? 0);
        const entryOrigin = unionId > 0 ? 'UNION' : 'CLUB';
        let canonicalIdentity;
        try {
            canonicalIdentity = requireCanonicalClubRoomProjection(room);
        } catch (error: unknown) {
            void this.forms.show('UIMessage_Drift', null, null,
                error instanceof Error ? error.message : '房间身份合同缺失或不匹配，已拒绝进入');
            return;
        }
        this.saveQuickJoinSelection(room);
        this.refreshQuickJoinLabel();
        // The current-room popup describes an existing seat, not a complete game
        // handoff. Route it through Hall join so the one-time game ticket, route,
        // bundle and scene are resolved before the game runtime is opened.
        this.mainNode.emit('legacy-club-join-room', {
            ...room,
            gameId,
            gameName: this.gameNames.get(gameId) ?? room.gameName ?? room.gameCode,
            roomId: Number(room.roomId ?? room.roomID ?? 0),
            roomKey: room.roomKey,
            clubId,
            unionId,
            canonicalIdentity: canonicalIdentity.client,
            fromClub: true,
            entryOrigin,
            returnContext: { clubId, unionId },
        });
    }

    private clearRoomListeners(): void {
        for (const dispose of this.roomDisposers.splice(0)) dispose();
    }

    private clearQuickRoomListeners(): void {
        for (const dispose of this.quickRoomDisposers.splice(0)) dispose();
    }

    private setCollectionState(root: Node, state: 'loading' | 'content' | 'empty' | 'error'): void {
        const aliases: Record<typeof state, string[]> = {
            loading: ['loading', 'node_loading', 'loadingNode'],
            content: ['layout', 'view', 'content'],
            empty: ['empty', 'node_empty', 'emptyNode', 'noData'],
            error: ['error', 'node_error', 'errorNode'],
        };
        for (const [kind, names] of Object.entries(aliases)) {
            for (const name of names) {
                const node = this.findDescendant(root, name);
                if (node) node.active = kind === state;
            }
        }
    }

    private setLabel(root: Node, path: string, text: string): void {
        setClubDynamicLabel(this.find(root, path)?.getComponent(Label) ?? null, path, text);
    }

    private setDescendantLabel(root: Node, name: string, text: string): void {
        if (root.name === name) {
            const label = root.getComponent(Label);
            if (label) label.string = text;
        }
        for (const child of root.children) this.setDescendantLabel(child, name, text);
    }

    private find(root: Node, path: string): Node | null {
        let current: Node | null = root;
        for (const part of path.split('/')) current = current?.getChildByName(part) ?? null;
        return current;
    }

    private findMainNode(form: LegacyForm, semanticName: string): Node | null {
        const names = [semanticName];
        const matches = names.flatMap((name) => this.findAllDescendants(form.node, name))
            .filter((candidate) => !semanticName.startsWith('Btn_') || Boolean(candidate.getComponent(Button)));
        if (matches.length > 1) {
            console.error('[ClubMain] duplicate semantic control', semanticName,
                matches.map((candidate) => candidate.getPathInHierarchy()));
            return null;
        }
        if (!matches.length && semanticName.startsWith('Btn_')) console.warn('[ClubMain] optional control missing', semanticName, form.node.getPathInHierarchy());
        return matches[0] ?? null;
    }

    private findDescendant(root: Node, name: string): Node | null {
        if (root.name === name) return root;
        for (const child of root.children) {
            const match = this.findDescendant(child, name);
            if (match) return match;
        }
        return null;
    }

    private findAllDescendants(root: Node, name: string, matches: Node[] = []): Node[] {
        if (root.name === name) matches.push(root);
        for (const child of root.children) this.findAllDescendants(child, name, matches);
        return matches;
    }

    private findActiveDescendant(root: Node, name: string): Node | null {
        if (!root.active) return null;
        if (root.name === name) return root;
        for (const child of root.children) {
            const match = this.findActiveDescendant(child, name);
            if (match) return match;
        }
        return null;
    }

    private onClick(node: Node | null, listener: () => void): void {
        if (!node) return;
        this.listenClick(node, listener, this.disposers);
    }

    /** Node may be destroyed by form teardown before controller disposal. */
    private listenClick(node: Node, listener: () => void, bucket: Array<() => void>): void {
        node.on(Button.EventType.CLICK, listener);
        let active = true;
        bucket.push(() => {
            if (!active) return;
            active = false;
            if (node.isValid) node.off(Button.EventType.CLICK, listener);
        });
    }

    private onPointerClose(node: Node | null, path: string): void {
        if (!node) return;
        const close = (): void => this.forms.closeAfterPointer(path);
        node.on(Node.EventType.TOUCH_END, close);
        node.on(Node.EventType.MOUSE_UP, close);
        node.on(Button.EventType.CLICK, close);
        this.disposers.push(() => {
            if (!node.isValid) return;
            node.off(Node.EventType.TOUCH_END, close);
            node.off(Node.EventType.MOUSE_UP, close);
            node.off(Button.EventType.CLICK, close);
        });
    }

    private bindClubBack(node: Node | null, path: string): void {
        if (!node) return;
        this.onClick(node, () => { void this.handleClubBack(path); });
    }

    private async handleClubBack(path: string): Promise<void> {
        if (this.waitingBackPending) return;
        this.waitingBackPending = true;
        let current: ClubRoom;
        try {
            const active = await this.hallRoomGateway.activeRoom();
            if (!active) {
                this.waitingBackPending = false;
                this.forms.closeAfterPointer(path);
                return;
            }
            current = await this.hallRoomGateway.roomDetails(active.roomId) as ClubRoom;
        } catch (configError: unknown) {
            this.waitingBackPending = false;
            console.error('[ClubBack] active-room-query-failed', {
                clubId: this.clubId(), playerId: this.playerId, error: configError,
            });
            await this.forms.show('UIMessage_Drift', null, null, '房间状态查询失败，请重试');
            return;
        }
        const roomId = Number(current.roomId ?? current.roomID ?? 0);
        console.info('[ClubBack] active-room-checked', {
            clubId: this.clubId(), playerId: this.playerId, roomId,
        });
        // Club back owns the current membership regardless of how much game
        // identity the compact room projection retained after returning from play.
        if (roomId > 0) {
            try {
                await this.hallRoomGateway.leave(roomId);
                await this.restoreAuthoritativeTemplates(this.clubId(), '退出等待房间后的桌面刷新');
                console.info('[ClubBack] room-exited', {
                    clubId: this.clubId(), playerId: this.playerId, roomId,
                });
                this.forms.closeAfterPointer(path);
            } catch (error: unknown) {
                console.error('[ClubBack] room-exit-failed', {
                    clubId: this.clubId(), playerId: this.playerId, roomId, error,
                });
                await this.forms.show('UIMessage_Drift', null, null,
                    error instanceof Error ? error.message : '退出等待房间失败，请重试');
            } finally {
                this.waitingBackPending = false;
            }
            return;
        }
        this.waitingBackPending = false;
        console.info('[ClubBack] no-active-room', {
            clubId: this.clubId(), playerId: this.playerId,
        });
        this.forms.closeAfterPointer(path);
    }

    private blockInput(node: Node): void {
        const stop = (event: EventTouch): void => { event.propagationStopped = true; };
        for (const type of [Node.EventType.TOUCH_START, Node.EventType.TOUCH_MOVE,
            Node.EventType.TOUCH_END, Node.EventType.TOUCH_CANCEL]) node.on(type, stop);
        this.disposers.push(() => {
            if (!node.isValid) return;
            for (const type of [Node.EventType.TOUCH_START, Node.EventType.TOUCH_MOVE,
                Node.EventType.TOUCH_END, Node.EventType.TOUCH_CANCEL]) node.off(type, stop);
        });
    }
}
