import { assetManager, Button, director, Director, EventMouse, EventTouch, game, Label, Node, RichText, Sprite, sys, UITransform, Vec2 } from 'cc';
import type { AuthenticatedAccount } from '../../Login/Code/Auth/AuthTypes';
import type { RoleSession } from '../../Common/Code/Runtime/role/RoleTypes';
import { LegacyFormManager, type LegacyForm } from '../../Common/Code/Runtime/ui/LegacyFormManager';
import { createMsgDriftLifecycle } from '../../Common/Code/Runtime/ui/MsgDriftLifecycle';
import type { PresentationTransition } from '../../Common/Code/Runtime/ui/PresentationTransitionCoordinator';
import { ProtocolClient } from '../../Common/Code/Runtime/network/ProtocolClient';
import { JoinRoomController } from './JoinRoomController';
import { LobbySessionService } from './LobbySessionService';
import { LobbyTopBarController } from './LobbyTopBarController';
import { HallRoomGateway } from './HallRoomGateway';
import { PlaySelectorController } from '../../Modules/CreateRoom/Code/PlaySelectorController';
import { LobbyClubEntryController, SavedClubMembershipDenied, type PreparedLobbyClubRestore } from './ClubList/LobbyClubEntryController';
import {
    PdkSwitchCoordinator,
} from '../../Games/Poker/PDK/Common/Code/Runtime/PdkSwitchCoordinator';
import type {
    LegacyExternalSubgameHandoff,
    LegacySubgameTicket,
} from '../../Common/Code/Runtime/subgame/AuthoritativeSubgameHandoff';
import { PdkGameSceneLauncher } from '../../Games/Poker/PDK/Common/Code/Runtime/PdkGameSceneLauncher';
import { isPdkBusinessCode } from '../../Games/Poker/PDK/Common/Code/Regional/PdkBusinessCodes';
import { PdkRuntimeEntry } from '../../Games/Poker/PDK/Common/Code/Runtime/PdkRuntimeEntry';
import { createProductionGameRuntimeEntryRegistry } from '../../Games/Common/Code/Runtime/GameRuntimeEntries';
import type { GameRuntimeEntryRegistry } from '../../Games/Common/Code/Runtime/GameRuntimeEntryRegistry';
import { ScjymjSwitchCoordinator } from '../../Common/Code/Runtime/CompatibilityApp/scjymj/ScjymjSwitchCoordinator';
import { HzmjSwitchCoordinator } from '../../Games/Mahjong/Packs/Pack01/Code/Runtime/hzmj/HzmjSwitchCoordinator';
import { A3pkSwitchCoordinator } from '../../Common/Code/Runtime/CompatibilityApp/a3pk/A3pkSwitchCoordinator';
import { AfmjSwitchCoordinator } from '../../Common/Code/Runtime/CompatibilityApp/afmj/AfmjSwitchCoordinator';
import { AhhbmjSwitchCoordinator } from '../../Common/Code/Runtime/CompatibilityApp/ahhbmj/AhhbmjSwitchCoordinator';
import { AhhnmjSwitchCoordinator } from '../../Common/Code/Runtime/CompatibilityApp/ahhnmj/AhhnmjSwitchCoordinator';
import { AhmjSwitchCoordinator } from '../../Common/Code/Runtime/CompatibilityApp/ahmj/AhmjSwitchCoordinator';
import { Ak159mjSwitchCoordinator } from '../../Common/Code/Runtime/CompatibilityApp/ak159mj/Ak159mjSwitchCoordinator';
import { AqmjSwitchCoordinator } from '../../Common/Code/Runtime/CompatibilityApp/aqmj/AqmjSwitchCoordinator';
import { AsmjSwitchCoordinator } from '../../Common/Code/Runtime/CompatibilityApp/asmj/AsmjSwitchCoordinator';
import { AydssSwitchCoordinator } from '../../Common/Code/Runtime/CompatibilityApp/aydss/AydssSwitchCoordinator';
import { AycpSwitchCoordinator } from '../../Common/Code/Runtime/CompatibilityApp/aycp/AycpSwitchCoordinator';
import { AymjSwitchCoordinator } from '../../Common/Code/Runtime/CompatibilityApp/aymj/AymjSwitchCoordinator';
import { BamjSwitchCoordinator } from '../../Common/Code/Runtime/CompatibilityApp/bamj/BamjSwitchCoordinator';
import { BdjhmjSwitchCoordinator } from '../../Common/Code/Runtime/CompatibilityApp/bdjhmj/BdjhmjSwitchCoordinator';
import { ReplayCodeController } from '../../Modules/Records/Code/ReplayCodeController';
import type { LegacyUiInteractionPayload } from '../../Common/Code/Runtime/ui/LegacyPrefabRenderer';
import { legacyPlatformBridge } from '../../Common/Code/Runtime/platform/LegacyPlatformBridge';
import { LobbyModuleCoordinator } from './LobbyModuleCoordinator';
import { ProductionApiClient } from '../../Common/Code/Runtime/Activity/ProductionApiClient';
import { ProfileGateway } from '../../Common/Code/Runtime/Profile/ProfileGateway';
import { legacySocialService } from '../../Common/Code/Runtime/platform/LegacySocialService';
import { ProtocolHttpClient } from '../../Common/Code/Runtime/network/ProtocolHttpClient';
import { SocialGateway } from '../../Common/Code/Runtime/Social/SocialGateway';
import { SocialController } from '../../Modules/Activity/Social/Code/SocialController';
import { SpectatorGateway } from '../../Common/Code/Runtime/Spectator/SpectatorGateway';
import { SpectatorController } from '../../Common/Code/Runtime/Spectator/SpectatorController';
import { resolveRuntimeEndpoints } from '../../Common/Code/Runtime/config/RuntimeEndpoints';
import { GiftingClient } from '../../Common/Code/Runtime/Gifting/GiftingClient';
import { GiftRoomCardController } from '../../Modules/GiftRoomCard/Code/GiftRoomCardController';
import { ShareInviteGateway } from '../../Common/Code/Runtime/Share/ShareInviteGateway';
import { ShareInviteController } from '../../Common/Code/Runtime/Share/ShareInviteController';
import { InviteDeepLinkRuntime } from '../../Common/Code/Runtime/DeepLink/InviteDeepLinkRuntime';
import { RoomNetworkControllerMount } from '../../Games/Common/Code/Room/RoomNetworkControllerMount';
import { UserAvatarService } from '../../Common/Code/UI/UserAvatarService';
import {
    BrowserVoiceRecorder, type VoiceClientContext, type VoiceRecorder,
} from '../../Common/Code/Runtime/Voice/VoiceMediaClient';
import { RoomRecoveryStore } from '../../Common/Code/Runtime/room/RoomRecoveryStore';
import { hostRouteStore } from '../../Common/Code/Runtime/navigation/HostRouteStore';
import { resolveRoomReturnRoute, roomReturnOrigin, type ClubHostRoute, type RoomEntrySource,
    type RoomReturnRoute } from '../../Common/Code/Runtime/navigation/Route';
import { SettingsPanelController, type SettingsCategory } from '../../Modules/SettingsPanel/Code/SettingsPanelController';
import { AnnouncementController } from '../../Modules/Announcement/Code/AnnouncementController';
import { SharePanelController } from '../../Modules/Share/Code/SharePanelController';
import { performLobbyShare } from '../../Modules/Share/Code/LobbyShareRuntime';
import { classifyRefreshFailure, type SessionInvalidationReason } from '../../Login/Code/Network/SessionInvalidation';
import { roomEntryFailureMessage } from './RoomEntryFailureMessage';
import { rememberPresentedClubQuickStartVisit } from '../../Club/Code/Runtime/ClubQuickJoinIdentity';

export interface AooLobbyStartupOptions {
    readonly restoreClub?: ClubHostRoute;
    readonly recoveryOwnsPresentation?: boolean;
    readonly isMountedSessionCurrent?: () => boolean;
    readonly onSavedClubMembershipDenied?: (destination: ClubHostRoute) => boolean;
    readonly preparedClubRestore?: Promise<PreparedLobbyClubRestore>;
    readonly recoveredRoom?: LegacySubgameTicket;
    readonly preserveActiveRoomOnRestoreFailure?: boolean;
    readonly startupMessage?: string;
    readonly skipRoomRecovery?: boolean;
    readonly onAuthoritativeRoomPresented?: () => void;
}

interface PresentedClubDeskProof {
    readonly hallClubId?: number;
    readonly selectedDesk?: Record<string, unknown>;
}

type LobbyRegionName = 'Top' | 'Bottom' | 'Left' | 'Right' | 'Middle';

interface CommonRoomFormHost {
    readonly show: (path: string, ...args: readonly unknown[]) => Promise<LegacyForm | null>;
    readonly close: (path: string) => void;
}

type LobbyRoomRuntimeDependencies = (() => VoiceRecorder) & {
    readonly bearer: () => Promise<string>;
    readonly formHost: CommonRoomFormHost;
    readonly apiBaseUrl: string;
    readonly context: () => VoiceClientContext;
};

export class LobbyScreenController {
    private activeRoomReturn: { roomId: number; route: RoomReturnRoute } | null = null;
    private roomExitPresentationPending: { roomId: number; promise: Promise<void> } | null = null;
    private forms: LegacyFormManager | null = null;
    private formLoading = false;
    private formLoadingTimer = 0;
    private gameIds: string[] | null = null;
    private gameIdsPending: Promise<string[]> | null = null;
    private postPresentationScheduled = false;
    private expiredClubNoticePending = false;
    private pendingClubRoomPrewarm = 0;
    private pendingChengduDeskPrewarm = false;
    private scheduledChengduDeskPrewarm = false;
    private session: LobbySessionService | null = null;
    private playSelector: PlaySelectorController | null = null;
    private createRoomControllerReady = false;
    private createRoomOpenPending = false;
    private createRoomReadyPromise: Promise<void> | null = null;
    private resolveCreateRoomReady: (() => void) | null = null;
    private rejectCreateRoomReady: ((error: unknown) => void) | null = null;
    private joinRoomController: JoinRoomController | null = null;
    private hallRoomGateway: HallRoomGateway | null = null;
    private clubEntry: LobbyClubEntryController | null = null;
    private subgame: PdkSwitchCoordinator | null = null;
    private commonPdkSceneLauncher: PdkGameSceneLauncher | null = null;
    private commonPdkRuntimeEntry: PdkRuntimeEntry | null = null;
    private gameRuntimeEntries: GameRuntimeEntryRegistry | null = null;
    private scjymj: ScjymjSwitchCoordinator | null = null;
    private hzmj: HzmjSwitchCoordinator | null = null;
    private a3pk: A3pkSwitchCoordinator | null = null;
    private afmj: AfmjSwitchCoordinator | null = null;
    private ahhbmj: AhhbmjSwitchCoordinator | null = null;
    private ahhnmj: AhhnmjSwitchCoordinator | null = null;
    private ahmj: AhmjSwitchCoordinator | null = null;
    private ak159mj: Ak159mjSwitchCoordinator | null = null;
    private aqmj: AqmjSwitchCoordinator | null = null;
    private asmj: AsmjSwitchCoordinator | null = null;
    private aydss: AydssSwitchCoordinator | null = null;
    private aycp: AycpSwitchCoordinator | null = null;
    private aymj: AymjSwitchCoordinator | null = null;
    private bamj: BamjSwitchCoordinator | null = null;
    private bdjhmj: BdjhmjSwitchCoordinator | null = null;
    private readonly nodeDisposers: Array<() => void> = [];
    private readonly boundLegacyButtons = new WeakSet<Node>();
    private readonly viewportCapturedMainForms = new WeakSet<Node>();
    private readonly formScopedDisposers: Map<string, Array<() => void>> = new Map();
    private enteringRoom = false;
    private waitingReadyRoomId = 0;
    private waitingReadyAttempt = 0;
    private waitingReadyTimer = 0;
    private readonly mainButtonTapGuard = new Map<string, number>();
    private readonly backTapGuard = new Map<string, number>();
    private readonly systemCloseTapGuard = new Map<string, number>();
    private readonly mainActionBusy = new Set<string>();
    private productionBridge: LobbyModuleCoordinator | null = null;
    private socialController: SocialController | null = null;
    private socialApi: ProductionApiClient | null = null;
    private tokenRefreshPending: Promise<void> | null = null;
    private sessionInvalidated = false;
    private shareController: ShareInviteController | null = null;
    private deepLinkRuntime: InviteDeepLinkRuntime | null = null;
    private spectatorController: SpectatorController | null = null;
    private giftingController: GiftRoomCardController | null = null;
    private roomNetworkControllers: RoomNetworkControllerMount | null = null;
    private lobbySettings: SettingsPanelController | null = null;
    private announcement: AnnouncementController | null = null;
    private sharePanel: SharePanelController | null = null;
    private lobbyTop: LobbyTopBarController | null = null;
    private lifecycleEpoch = 0;
    private disposed = false;
    private avatarUrl = '';
    private readonly formAlias: Record<string, string> = {
        UIServer: 'UIServeice',
        UIServe: 'UIServeice',
        UIFuWuTiaoKuan: 'UIServeice',
        UILingJiang: 'UILingJiang',
        UIGameRecordDetail: 'UILobbyRecords',
        UIUserGameRecord: 'UILobbyRecords',
    };

    public constructor(
        private readonly account: AuthenticatedAccount,
        private readonly role: RoleSession,
        private readonly client: ProtocolClient,
        private readonly resetRuntime: () => void,
        private readonly roomRecovery?: RoomRecoveryStore,
        private readonly startupOptions: AooLobbyStartupOptions = {},
        private readonly invalidateSession: (reason: SessionInvalidationReason) => void = () => undefined,
        private readonly navigateToLobby?: (target?: {
            entryOrigin?: unknown;
            fromClub?: unknown;
            returnContext?: unknown;
            presentationTransition?: PresentationTransition;
            startupMessage?: string;
        }) => Promise<void>,
    ) {}

    public getFormManager(): LegacyFormManager | null {
        return this.forms;
    }

    public async mount(parent: Node): Promise<Node> {
        const epoch = ++this.lifecycleEpoch;
        this.rejectCreateRoomReady?.(this.createRoomReadinessError('LOBBY_CREATE_ROOM_INIT_CANCELLED'));
        this.disposed = false;
        this.createRoomControllerReady = false;
        this.createRoomOpenPending = false;
        this.createRoomReadyPromise = new Promise<void>((resolve, reject) => {
            this.resolveCreateRoomReady = resolve;
            this.rejectCreateRoomReady = reject;
        });
        // A failed mount is also surfaced through showProductionError below;
        // keep the readiness promise observed so a queued click cannot create
        // an unhandled rejection while the mount error is being propagated.
        void this.createRoomReadyPromise.catch(() => undefined);
        this.forms = new LegacyFormManager(parent, (loading) => this.onFormsLoadingChanged(loading), true);
        this.registerCommonSystemForms();
        this.forms.register('UILobbyMain', {
            zOrder: 0,
            // SceneRouter owns the initial/return-to-lobby presentation commit.
            // A nested form transition must not hold mount() behind its own
            // retained-frame/progress animation while that outer commit waits.
            presentationOwnedExternally: true,
            lifecycle: {
                onCreate: (form) => {
                    this.applyLegacyRuntimeVisibility(form.node);
                    this.setLobbyLabel(form.node, 'Top', ['User', 'UserName'], this.role.displayName || this.account.displayName);
                    this.setLobbyLabel(form.node, 'Top', ['User', 'UserId'], `ID:${this.role.playerId}`);
                    this.setLobbyLabel(form.node, 'Top', ['Balances', 'RoomCard', 'Value'], String(this.role.roomCard));
                    this.setLobbyLabel(form.node, 'Top', ['Balances', 'GoldBean', 'Value'], String(this.role.gold));
                    const clientVersion = globalThis.__aoo_RUNTIME_CONFIG__?.clientVersion?.trim() || '0.1.0';
                    this.setLobbyLabel(form.node, 'Top', ['Version'], `V${clientVersion}`);
                    this.updateAvatar(form.node, this.role.headImageUrl);
                    this.installProductionWeChatButton(form.node);
                    this.bindMainLegacyButtons(form.node);
                },
                // LegacyForm.show activates the root after onCreate. Hide the
                // interim lobby here before the engine can paint a startup Club.
                onShow: form => { if (this.startupOptions.restoreClub) form.node.active = false; },
                onLegacyEvent: (form, payload, sourceNode) => {
                    void this.routeLobbyMainButton(form.node, sourceNode, payload);
                },
            },
        });
        this.forms.addDefault('UILobbyMain');
        this.forms.register('UIMessage_Drift', {
            zOrder: 40,
            modal: false,
            layoutPolicy: 'AUTHORED',
            lifecycle: createMsgDriftLifecycle(() => this.forms?.close('UIMessage_Drift')),
        });
        const accessToken = () => this.account.accessToken || this.account.token;
        const refreshAccessToken = () => this.refreshAccessToken();
        const shouldRefreshAccessToken = () => this.shouldRefreshAccessToken();
        if (!accessToken()) throw new Error('登录会话缺少访问令牌，请重新登录');
        const hallRoomGateway = new HallRoomGateway(
            accessToken, String(this.role.playerId),
            () => {
                const deviceId = this.account.deviceId?.trim() ?? '';
                if (!deviceId) throw new Error('登录会话缺少设备标识，请重新登录');
                return deviceId;
            },
            refreshAccessToken,
            shouldRefreshAccessToken,
            String(this.account.accountId),
        );
        this.hallRoomGateway = hallRoomGateway;
        this.joinRoomController = new JoinRoomController(this.forms, hallRoomGateway, handoff => {
            this.forms?.close('common/NumKey');
            // The room's clubId describes ownership, not how this player reached it.
            // A room-number join from the game lobby must return to the game lobby even
            // when the selected room belongs to a club. Never infer navigation origin
            // from authoritative room metadata at this boundary.
            this.forms?.get('UILobbyMain')?.node.emit('open-authoritative-subgame', {
                ...handoff,
                entryOrigin: 'GAME_LOBBY',
                fromClub: false,
                returnContext: {},
            });
        });
        this.joinRoomController.install();
        await this.forms.onSceneDidEnter();
        const main = this.forms.get('UILobbyMain');
        if (!main) throw new Error('旧版大厅主界面创建失败');
        this.productionBridge = new LobbyModuleCoordinator(
            this.forms,
            main.node,
            accessToken,
            String(this.role.playerId),
            this.client,
            (error) => this.showProductionError(error),
            refreshAccessToken,
            shouldRefreshAccessToken,
            {
                publicDisplayId: () => String(this.role.playerId),
                avatarUrl: () => this.role.headImageUrl,
            },
        );
        this.lobbySettings = new SettingsPanelController(() => this.forms?.closeAfterPointer('UISettingsPanel'));
        this.announcement = new AnnouncementController(this.forms, main.node);
        this.sharePanel = new SharePanelController(this.forms,
            target => this.shareLobby(target), error => this.showProductionError(error));
        this.onNode(main.node, 'aoo-competition-room-ready', (payload) => {
            const room = payload as { roomId?: unknown; gameId?: unknown; route?: unknown };
            const roomId = Number(room.roomId ?? 0), gameId = Number(room.gameId ?? 0);
            if (!roomId || !gameId || !String(room.route ?? '')) {
                void this.forms?.show('UIMessage_Drift', null, null, '匹配房间路由无效，请重试');
                return;
            }
            main.node.emit('open-authoritative-subgame', { roomId, gameId,
                gameName: gameId === 629 ? 'pdk' : gameId === 628 ? 'scjymj' : '',
                authorityRoute: String(room.route), matchmaking: true });
        });
        const runtimeConfig = globalThis.__aoo_RUNTIME_CONFIG__ ?? {};
        this.giftingController = new GiftRoomCardController(
            this.forms,
            main.node,
            new GiftingClient(
                runtimeConfig.giftingHttpUrl || resolveRuntimeEndpoints().apiBaseUrl,
                async () => this.account.accessToken ?? this.account.token,
                () => this.account.deviceId ?? runtimeConfig.deviceId ?? 'legacy-cocos-client',
            ),
            Number(this.role.playerId),
            error => this.showProductionError(error),
        );
        this.giftingController.install();
        this.spectatorController = new SpectatorController(main.node,
            new SpectatorGateway(resolveRuntimeEndpoints().apiBaseUrl, accessToken()),
            error => this.showProductionError(error));
        this.spectatorController.install();
        this.socialApi = new ProductionApiClient(accessToken, String(this.role.playerId), undefined, undefined,
            refreshAccessToken, shouldRefreshAccessToken);
        this.socialController = new SocialController(main.node, new SocialGateway(this.socialApi), error => this.showProductionError(error));
        this.socialController.install();
        this.nodeDisposers.push(this.client.on('social.notice.changed', body => main.node.emit('social.notice.changed', body)));
        // A full waiting room is a Hall-session transition, not a ClubMain widget
        // transition. Keep one owner for ticket issuance and scene navigation so
        // server retries, desk refreshes and prefab lifecycles cannot race by
        // issuing several single-use tickets for the same player.
        this.nodeDisposers.push(this.client.on('club.waiting_room_ready', body => {
            const roomId = Number((body as { roomId?: unknown } | null)?.roomId ?? 0);
            if (roomId > 0) this.queueWaitingRoomReady(roomId);
        }));
        this.shareController = new ShareInviteController(main.node, new ShareInviteGateway(this.socialApi), error => this.showProductionError(error));
        this.shareController.install();
        this.deepLinkRuntime = new InviteDeepLinkRuntime(main.node, this.socialApi, () => true, () => true, () => undefined);
        const roomRuntimeDependencies = this.createRoomRuntimeDependencies(this.forms);
        this.roomNetworkControllers = new RoomNetworkControllerMount(
            main.node,
            this.client,
            roomRuntimeDependencies.bearer,
            roomRuntimeDependencies,
        );
        this.roomNetworkControllers.install();
        const onBack = (): void => {
            const handled = this.forms?.back() ?? false;
            if (!handled) {
                this.forms?.get('UILobbyMain')?.node.emit('legacy-lobby-back-empty');
            }
        };
        this.bindWindowBackHandler(onBack);
        this.onNode(main.node, 'legacy-back', onBack);
        main.node.emit('legacy-back-mounted');
        const top = new LobbyTopBarController(this.forms, {
            playerId: this.role.playerId,
            name: this.role.displayName || this.account.displayName,
            roomCard: this.role.roomCard,
            gold: this.role.gold,
        });
        top.install();
        this.lobbyTop = top;
        this.commonPdkSceneLauncher = new PdkGameSceneLauncher(
            this.account,
            this.role.playerId,
            roomId => hallRoomGateway.refreshRoomConnection(roomId),
            roomId => hallRoomGateway.leave(roomId),
            () => this.clearRoomNavigationContext(),
            this.navigateToLobby,
            async (roomId, setId) => (await hallRoomGateway.currentReplayCode(roomId, setId)).code,
            roomId => hallRoomGateway.historyDetail(roomId),
        );
        this.subgame = new PdkSwitchCoordinator(
            this.account, this.role.playerId, this.client, this.forms, main.node,
            roomId => hallRoomGateway.refreshRoomConnection(roomId),
            roomId => hallRoomGateway.leave(roomId),
            () => this.clearRoomNavigationContext(),
            async (roomId, setId) => (await hallRoomGateway.currentReplayCode(roomId, setId)).code,
            roomId => hallRoomGateway.historyDetail(roomId),
        );
        this.commonPdkRuntimeEntry = new PdkRuntimeEntry(this.commonPdkSceneLauncher, this.subgame);
        this.gameRuntimeEntries = createProductionGameRuntimeEntryRegistry({
            pdk: this.commonPdkRuntimeEntry,
            lobbyNode: main.node,
            stageRoomPresentation: host => {
                if (!this.forms) throw new Error('COMMON_ROOM_FORM_HOST_DESTROYED');
                return this.forms.stageRoomPresentation(host);
            },
            playerId: this.role.playerId,
            accountId: Number(this.account.accountId),
            refreshRoomConnection: roomId => hallRoomGateway.refreshRoomConnection(roomId),
            requestRoomExit: async roomId => {
                const startedAt = Date.now();
                const epoch = this.lifecycleEpoch;
                const source = this.activeRoomReturn;
                if (!source || source.roomId !== roomId) return;
                const target = this.roomReturnTarget(roomId);
                await hallRoomGateway.leave(roomId);
                if (!this.isActiveEpoch(epoch) || this.activeRoomReturn !== source) return;
                await this.finishLocalRoomExit(roomId, target, startedAt);
            },
            returnFromDissolvedRoom: async roomId => {
                if (this.activeRoomReturn?.roomId !== roomId) return;
                await this.finishLocalRoomExit(roomId, this.roomReturnTarget(roomId), Date.now(), '房间已解散', true);
            },
            onCD299ExitRequested: async roomId => {
                await hallRoomGateway.leave(roomId);
                this.clearRoomNavigationContext();
                this.gameRuntimeEntries?.all().find(entry => entry.id === 'cd299')?.destroy();
            },
        });
        this.playSelector = new PlaySelectorController(
            this.forms, main.node, top, hallRoomGateway,
            packet => this.enterAuthoritativeSubgame(packet as LegacySubgameTicket),
            message => { void this.forms?.show('UIMessage_Drift', null, null, message); },
            String(this.account.accountId),
            game => this.gameRuntimeEntries?.supportsPublishedConfiguration(game) === true,
        );
        try {
            await this.playSelector.install();
        } catch (cause: unknown) {
            const failure = this.createRoomReadinessError('LOBBY_CREATE_ROOM_INIT_FAILED', cause);
            this.createRoomControllerReady = false;
            this.createRoomOpenPending = false;
            this.rejectCreateRoomReady?.(failure);
            this.resolveCreateRoomReady = null;
            this.rejectCreateRoomReady = null;
            this.showProductionError(failure);
            throw failure;
        }
        if (!this.isActiveEpoch(epoch)) return main.node;
        this.createRoomControllerReady = true;
        this.resolveCreateRoomReady?.();
        this.resolveCreateRoomReady = null;
        this.rejectCreateRoomReady = null;
        if (this.createRoomOpenPending) {
            this.createRoomOpenPending = false;
            this.openCreateRoomSelector();
        }
        this.onNode(main.node, 'legacy-club-prewarm-room', (payload) => {
            const request = payload as { roomId?: unknown; gameCode?: unknown } | undefined;
            if (request?.gameCode === 'chengdu1001') {
                if (!this.postPresentationScheduled) this.pendingChengduDeskPrewarm = true;
                else this.scheduleChengduDeskAssets();
                return;
            }
            const roomId = Number(request?.roomId ?? 0);
            if (!Number.isSafeInteger(roomId) || roomId <= 0) return;
            if (!this.postPresentationScheduled) {
                this.pendingClubRoomPrewarm = roomId;
                return;
            }
            this.prewarmClubRoom(roomId);
        });
        this.clubEntry = new LobbyClubEntryController(
            this.forms, this.client, hallRoomGateway, main.node, top, this.role.playerId,
            this.role.displayName || this.account.displayName, String(this.account.accountId),
        );
        this.clubEntry.install();
        this.scjymj = new ScjymjSwitchCoordinator(
            this.account,
            this.client,
            main.node,
            (message) => { void this.forms?.show('UIMessage_Drift', null, null, message); },
        );
        this.hzmj = new HzmjSwitchCoordinator(
            this.account,
            this.client,
            main.node,
            (message) => { void this.forms?.show('UIMessage_Drift', null, null, message); },
        );
        this.a3pk = new A3pkSwitchCoordinator(
            this.account,
            this.client,
            main.node,
            (message) => { void this.forms?.show('UIMessage_Drift', null, null, message); },
        );
        this.afmj = new AfmjSwitchCoordinator(
            this.account,
            this.client,
            main.node,
            (message) => { void this.forms?.show('UIMessage_Drift', null, null, message); },
        );
        this.ahhbmj = new AhhbmjSwitchCoordinator(
            this.account,
            this.client,
            main.node,
            (message) => { void this.forms?.show('UIMessage_Drift', null, null, message); },
        );
        this.ahhnmj = new AhhnmjSwitchCoordinator(
            this.account, this.client, main.node,
            (message) => { void this.forms?.show('UIMessage_Drift', null, null, message); },
        );
        this.ahmj = new AhmjSwitchCoordinator(
            this.account, this.client, main.node,
            (message) => { void this.forms?.show('UIMessage_Drift', null, null, message); },
        );
        this.ak159mj = new Ak159mjSwitchCoordinator(
            this.account, this.client, main.node,
            (message) => { void this.forms?.show('UIMessage_Drift', null, null, message); },
        );
        this.aqmj = new AqmjSwitchCoordinator(
            this.account, this.client, main.node,
            (message) => { void this.forms?.show('UIMessage_Drift', null, null, message); },
        );
        this.asmj = new AsmjSwitchCoordinator(
            this.account, this.client, main.node,
            (message) => { void this.forms?.show('UIMessage_Drift', null, null, message); },
        );
        this.aydss = new AydssSwitchCoordinator(
            this.account, this.client, main.node,
            (message) => { void this.forms?.show('UIMessage_Drift', null, null, message); },
        );
        this.aycp = new AycpSwitchCoordinator(
            this.account, this.client, main.node,
            (message) => { void this.forms?.show('UIMessage_Drift', null, null, message); },
        );
        this.aymj = new AymjSwitchCoordinator(
            this.account, this.client, main.node,
            (message) => { void this.forms?.show('UIMessage_Drift', null, null, message); },
        );
        this.bdjhmj = new BdjhmjSwitchCoordinator(
            this.account, this.client, main.node,
            (message) => { void this.forms?.show('UIMessage_Drift', null, null, message); },
        );
        this.bamj = new BamjSwitchCoordinator(
            this.account, this.client, main.node,
            (message) => { void this.forms?.show('UIMessage_Drift', null, null, message); },
        );
        this.onNode(main.node, 'authoritative-subgame-handoff', (payload) => {
            const handoff = payload as LegacyExternalSubgameHandoff;
            if (this.scjymj?.accepts(handoff)) void this.scjymj.enter(handoff);
            else if (this.hzmj?.accepts(handoff)) void this.hzmj.enter(handoff);
            else if (this.a3pk?.accepts(handoff)) void this.a3pk.enter(handoff);
            else if (this.afmj?.accepts(handoff)) void this.afmj.enter(handoff);
            else if (this.ahhbmj?.accepts(handoff)) void this.ahhbmj.enter(handoff);
            else if (this.ahhnmj?.accepts(handoff)) void this.ahhnmj.enter(handoff);
            else if (this.ahmj?.accepts(handoff)) void this.ahmj.enter(handoff);
            else if (this.ak159mj?.accepts(handoff)) void this.ak159mj.enter(handoff);
            else if (this.aqmj?.accepts(handoff)) void this.aqmj.enter(handoff);
            else if (this.asmj?.accepts(handoff)) void this.asmj.enter(handoff);
            else if (this.aycp?.accepts(handoff)) void this.aycp.enter(handoff);
            else if (this.aydss?.accepts(handoff)) void this.aydss.enter(handoff);
            else if (this.aymj?.accepts(handoff)) void this.aymj.enter(handoff);
            else if (this.bamj?.accepts(handoff)) void this.bamj.enter(handoff);
            else if (this.bdjhmj?.accepts(handoff)) void this.bdjhmj.enter(handoff);
        });
        this.onNode(main.node, 'authoritative-replay-handoff', (payload) => {
            const handoff = payload as LegacyExternalSubgameHandoff;
            if (this.hzmj?.accepts(handoff)) void this.hzmj.enterReplay(handoff);
        });
        new ReplayCodeController(this.forms, this.client, value => hallRoomGateway.resolveReplayCode(value), (target) => {
            if (target.type === 'SHORT') void this.productionBridge?.replay.openAuthoritativeReplay(target);
            else if (target.gameName === 'pdk') void this.commonPdkRuntimeEntry?.enterReplay(target);
            else this.commonPdkRuntimeEntry?.enterExternalReplay(target);
        }).install();
        this.onNode(main.node, 'legacy-open-replay-code', () => { void this.forms?.show('UIReplayCode'); });
        this.onNode(main.node, 'legacy-club-open-replay', (target) => {
            const replay = target as { gameName?: unknown; playBackCode?: unknown };
            const gameName = String(replay.gameName ?? '').toLowerCase();
            const playBackCode = String(replay.playBackCode ?? '');
            if (gameName === 'pdk') void this.commonPdkRuntimeEntry?.enterReplay({ gameName, playBackCode });
            else this.commonPdkRuntimeEntry?.enterExternalReplay({ gameName, playBackCode });
        });
        this.onNode(main.node, 'open-authoritative-subgame', (ticket) => {
            if (this.enteringRoom) return;
            this.enteringRoom = true;
            void this.enterAuthoritativeSubgame(ticket as LegacySubgameTicket).catch((error: unknown) => {
                this.showProductionError(error);
            });
        });
        this.onNode(main.node, 'legacy-club-join-room', (ticket) => {
            const room = ticket as LegacySubgameTicket;
            void this.enterRoom(String(room.roomKey ?? ''), Number(room.gameId ?? 0),
                Number(room.clubId ?? 0), String(room.gameName ?? ''), Number(room.unionId ?? 0),
                Number(room.roomId ?? 0), Boolean((room as LegacySubgameTicket & { waitingEntry?: boolean }).waitingEntry),
                room as LegacySubgameTicket & Record<string, unknown>);
        });
        this.onNode(main.node, 'legacy-room-operation-failed', (packet) => {
            // An unrelated legacy push cannot release a live authoritative entry's mutex.
            if (this.enteringRoom) return;
            const result = packet as { msg?: unknown };
            void this.forms?.show('UIMessage_Drift', null, null, this.roomEntryMessage(result.msg));
        });
        this.onNode(main.node, 'aoo-room-auto-dissolved', (packet) => {
            const value = packet as { message?: unknown };
            this.clearRoomRecoveryIntent();
            main.node.active = true;
            void this.forms?.show('UIMessage_Drift', null, null,
                String(value?.message ?? '房间超过300秒未开始，已自动解散'));
        });
        this.onNode(main.node, 'legacy-player-changed', (body) => this.applyUserChanged(main.node, top, body));
        this.onNode(main.node, 'subgame-returned', (payload) => {
            const reason = String((payload as { reason?: unknown })?.reason ?? '');
            if (reason !== 'reconnect-room-failed') this.clearRoomRecoveryIntent();
            const destination = resolveRoomReturnRoute(payload as RoomEntrySource | undefined);
            if (destination.name === 'club' && this.clubEntry) {
                main.node.active = false;
                void this.clubEntry.restoreClub(destination).then(restored => {
                    if (!restored && main.node.isValid) {
                        main.node.active = true;
                        hostRouteStore.save(this.recoveryAccountId(), { name: 'lobby' });
                    }
                });
            }
        });
        this.session = new LobbySessionService(this.client, main.node);
        // Subscribe before any asynchronous target restore to avoid losing a
        // full-room or continuation push while Club or a game scene mounts.
        this.session.startListening();
        let startupMessage = this.startupOptions.startupMessage ?? '';
        if (this.startupOptions.restoreClub) {
            let restored: boolean;
            try {
                restored = await this.clubEntry.restoreClub(this.startupOptions.restoreClub,
                    this.startupOptions.preparedClubRestore, this.startupOptions.recoveryOwnsPresentation);
            } catch (error: unknown) {
                if (!this.isActiveEpoch(epoch)) return main.node;
                if (!(error instanceof SavedClubMembershipDenied)
                    || !this.startupOptions.onSavedClubMembershipDenied?.(error.destination)) throw error;
                this.expiredClubNoticePending = true;
                restored = false;
            }
            if (!this.isActiveEpoch(epoch)) return main.node;
            if (!restored) {
                if (this.startupOptions.preserveActiveRoomOnRestoreFailure) {
                    throw new Error('原亲友圈暂时无法恢复，仍保留房间座位，请重试');
                }
                main.node.active = true;
                if (!this.expiredClubNoticePending) hostRouteStore.save(this.recoveryAccountId(), { name: 'lobby' });
            } else startupMessage = '';
        }
        // Region/session initialization can replay serialized design-time
        // visibility. Reapply the 2.2.2 OnShow state after all startup work so
        // restored sessions expose exactly the same lobby controls as first entry.
        this.applyLegacyRuntimeVisibility(main.node);
        // 启动阶段目录、会话与区域数据会异步恢复旧界面显隐；Preview 中按钮可能在首次扫描后才变为可点。
        // 这里在最终可见态后幂等补装一次绑定，保证大厅“创建房间”入口真实点击不会静默丢失。
        this.bindMainLegacyButtons(main.node);
        // Lobby startup may overlap several asynchronous prefab loads. The old
        // client always closes its loading form after the final initialization
        // callback, so explicitly restore that terminal UI state here as well.
        this.formLoading = false;
        if (this.formLoadingTimer) globalThis.clearTimeout(this.formLoadingTimer);
        this.formLoadingTimer = 0;
        this.forms.close('UILobbyDownload');
        this.forms.close('UIWaitForm');
        if (!this.startupOptions.skipRoomRecovery) await this.restoreRoomAfterReload(hallRoomGateway);
        if (startupMessage) await this.forms.show('UIMessage_Drift', null, null, startupMessage);
        return main.node;
    }

    /** Run optional lobby work only after the router commits the actual target frame. */
    public completeInitialPresentation(): void {
        if (this.postPresentationScheduled || this.disposed) return;
        this.postPresentationScheduled = true;
        const epoch = this.lifecycleEpoch;
        const pendingClubRoom = this.pendingClubRoomPrewarm;
        this.pendingClubRoomPrewarm = 0;
        const pendingChengduDesk = this.pendingChengduDeskPrewarm;
        this.pendingChengduDeskPrewarm = false;
        globalThis.setTimeout(() => {
            if (!this.isActiveEpoch(epoch) || this.enteringRoom || this.activeRoomReturn
                || this.startupOptions.recoveredRoom) return;
            const expiredClub = this.expiredClubNoticePending;
            if (expiredClub) {
                this.expiredClubNoticePending = false;
                void this.forms?.show('UIMessage_Drift', null, null, '该亲友圈已不可进入').catch(() => undefined);
            }
            if (!this.startupOptions.restoreClub || expiredClub) {
                this.clubEntry?.prewarmDefaultSurface();
                void this.loadLobbyGameIds().catch(() => undefined);
            }
            this.prewarmClubRoom(pendingClubRoom);
            if (pendingChengduDesk) this.scheduleChengduDeskAssets();
            void this.forms?.preloadRefreshSurface(true, 1);
        }, 0);
    }

    private prewarmClubRoom(roomId: number): void {
        if (roomId <= 0 || this.disposed || this.enteringRoom || this.activeRoomReturn) return;
        void this.hallRoomGateway?.prepare(roomId)
            .then(preparation => this.commonPdkSceneLauncher?.prewarm(preparation))
            .catch(() => undefined);
    }

    private scheduleChengduDeskAssets(): void {
        if (this.scheduledChengduDeskPrewarm || this.disposed) return;
        this.scheduledChengduDeskPrewarm = true;
        const epoch = this.lifecycleEpoch;
        const warm = (): void => {
            if (!this.isActiveEpoch(epoch) || this.enteringRoom || this.activeRoomReturn) return;
            const clubVisible = ['ui/club/ClubMain', 'ui/club_1/UIClubMain_1', 'ui/club_2/UIClubMain_2']
                .some(path => {
                    const form = this.forms?.get(path);
                    return Boolean(form?.isShown() && form.node.activeInHierarchy);
                });
            if (clubVisible) this.startChengduDeskAssets();
        };
        const idle = globalThis as typeof globalThis & {
            requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
        };
        if (idle.requestIdleCallback) idle.requestIdleCallback(warm, { timeout: 500 });
        else globalThis.setTimeout(warm, 40);
    }

    private startChengduDeskAssets(): void {
        // Known local assets only. This must never create/join a room or ask Hall for a ticket.
        const known = this.gameRuntimeEntries?.all().find(entry => entry.id === 'chengdu1001');
        void known?.preload?.().catch(() => undefined);
    }

    private async enterAuthoritativeSubgame(handoff: LegacySubgameTicket, clubProof?: PresentedClubDeskProof): Promise<void> {
        const accountId = this.account.accountId;
        handoff = { ...handoff, ...roomReturnOrigin(resolveRoomReturnRoute(handoff)) };
        this.rememberRoomRecoveryIntent(handoff);
        try {
            const runtimeEntry = this.gameRuntimeEntries?.resolveUnique(handoff);
            if (runtimeEntry) {
                await runtimeEntry.enter(handoff);
                this.rememberPresentedRoom(handoff, runtimeEntry.id, accountId, clubProof);
                this.startupOptions.onAuthoritativeRoomPresented?.();
                return;
            }
            if (!this.subgame) throw new Error('游戏房间启动器尚未就绪，请重试');
            await this.subgame.enter(handoff);
            this.rememberPresentedRoom(handoff, String(handoff.gameName ?? '').trim(), accountId, clubProof);
            this.startupOptions.onAuthoritativeRoomPresented?.();
        } finally {
            this.enteringRoom = false;
        }
    }

    private queueWaitingRoomReady(roomId: number): void {
        if (!Number.isSafeInteger(roomId) || roomId <= 0) return;
        if (this.waitingReadyRoomId !== roomId) {
            this.waitingReadyRoomId = roomId;
            this.waitingReadyAttempt = 0;
        }
        if (this.waitingReadyTimer) return;
        const run = (): void => {
            this.waitingReadyTimer = 0;
            void this.consumeWaitingRoomReady(roomId);
        };
        this.waitingReadyTimer = globalThis.setTimeout(run, this.enteringRoom ? 100 : 0);
    }

    private async consumeWaitingRoomReady(roomId: number): Promise<void> {
        if (this.disposed || this.waitingReadyRoomId !== roomId) return;
        if (this.enteringRoom) {
            this.queueWaitingRoomReady(roomId);
            return;
        }
        this.enteringRoom = true;
        const attempt = ++this.waitingReadyAttempt;
        try {
            const handoff = await this.hallRoomGateway?.activeRoom();
            if (!handoff || Number(handoff.roomId) !== roomId) {
                this.waitingReadyRoomId = 0;
                return;
            }
            if (handoff.waitingFull !== true) throw new Error('权威满员状态尚未可见');
            console.info('[LobbyWaitingRoomReady] handoff-started', {
                roomId, playerId: this.role.playerId, attempt,
            });
            const accountId = this.recoveryAccountId();
            const intent = this.roomRecovery?.load(accountId);
            const current = hostRouteStore.load(accountId);
            const destination = intent?.roomId === roomId ? resolveRoomReturnRoute(intent)
                : current?.name === 'club' && current.clubId === Number(handoff.clubId) ? current
                    : { name: 'lobby' } as const;
            await this.enterAuthoritativeSubgame({
                ...handoff,
                roomKey: roomId,
                ...roomReturnOrigin(destination),
            });
            this.waitingReadyRoomId = 0;
            this.waitingReadyAttempt = 0;
        } catch (error: unknown) {
            console.warn('[LobbyWaitingRoomReady] handoff-retry', {
                roomId, playerId: this.role.playerId, attempt,
                reason: error instanceof Error ? error.message : String(error),
            });
            if (attempt < 10 && this.waitingReadyRoomId === roomId) {
                this.waitingReadyTimer = globalThis.setTimeout(() => {
                    this.waitingReadyTimer = 0;
                    void this.consumeWaitingRoomReady(roomId);
                }, Math.min(1000, attempt * 100));
            } else {
                this.waitingReadyRoomId = 0;
            }
        } finally {
            this.enteringRoom = false;
        }
    }

    private async restoreRoomAfterReload(hallRoomGateway: HallRoomGateway): Promise<void> {
        const intent = this.roomRecovery?.load(this.recoveryAccountId());
        if (this.enteringRoom) return;
        this.enteringRoom = true;
        try {
            // Local recovery intent is only navigation context. Hall/Authority own
            // membership. A cleared cache, reload, or scene reconstruction must not
            // expose an interactive lobby while the same account is still JOINED in
            // an authoritative room; that contradictory UI later causes
            // HALL_ALREADY_IN_ANOTHER_ROOM on the next join.
            const handoff: LegacySubgameTicket | null = this.startupOptions.recoveredRoom ?? await hallRoomGateway.activeRoom();
            if (!handoff) {
                if (intent) this.clearRoomRecoveryIntent();
                this.enteringRoom = false;
                return;
            }
            const roomId = Number(handoff.roomId ?? handoff.roomID ?? 0);
            const saved = hostRouteStore.load(this.recoveryAccountId());
            const matchingIntent = intent?.roomId === roomId ? intent : null;
            const destination = handoff.entryOrigin ? resolveRoomReturnRoute(handoff)
                : matchingIntent ? resolveRoomReturnRoute(matchingIntent)
                    : saved?.name === 'game' && saved.roomId === roomId ? saved.returnTo
                        : { name: 'lobby' } as const;
            console.info('[RoomMembershipBoundary] restoring-authoritative-room', {
                roomId,
                playerId: this.role.playerId,
                recoverySource: matchingIntent ? 'HALL_ACTIVE_ROOM_WITH_LOCAL_ORIGIN' : 'HALL_ACTIVE_ROOM',
                entryOrigin: roomReturnOrigin(destination).entryOrigin,
            });
            await this.enterAuthoritativeSubgame({
                ...handoff,
                roomKey: matchingIntent?.roomKey ?? handoff.roomId,
                ...roomReturnOrigin(destination),
            });
        } catch (error: unknown) {
            // A transient presentation failure is not a room exit. Keep the
            // recovery intent so refresh/retry still reconciles against Hall's
            // authoritative membership instead of stranding the player in an
            // interactive lobby that contradicts the server.
            console.error('[RoomMembershipBoundary] lobby-room-recovery-blocked', {
                roomId: Number(intent?.roomId ?? 0),
                playerId: this.role.playerId,
                operationId: 'LOBBY_ROOM_RECOVERY',
                stateVersion: 0,
                membershipAction: 'PRESERVED',
                error: error instanceof Error ? error.message : String(error),
            });
            if (this.startupOptions.recoveredRoom) throw error;
            await this.forms?.show('UIMessage_Drift', null, null,
                error instanceof Error ? error.message : '房间恢复失败，请刷新重试');
            this.enteringRoom = false;
        }
    }

    private rememberRoomRecoveryIntent(handoff: LegacySubgameTicket): void {
        this.roomRecovery?.save(this.recoveryAccountId(), handoff);
        const roomId = Number(handoff.roomId ?? handoff.roomID ?? 0);
        this.activeRoomReturn = { roomId, route: resolveRoomReturnRoute(handoff) };
    }

    private rememberPresentedRoom(handoff: LegacySubgameTicket, pluginId: string, accountId: string,
        clubProof?: PresentedClubDeskProof): void {
        const roomId = Number(handoff.roomId ?? handoff.roomID ?? 0);
        const destination = resolveRoomReturnRoute(handoff);
        if (pluginId && destination.name === 'club') {
            // A desk tap/seat alone is not a visit. This also survives a successful
            // scene switch which disposed the lobby before runtime.enter resolved.
            rememberPresentedClubQuickStartVisit(sys.localStorage, { accountId,
                clubId: destination.clubId, unionId: destination.unionId ?? 0 },
            clubProof?.hallClubId ?? handoff.clubId, handoff, clubProof?.selectedDesk);
        }
        // Cross-scene PDK records its position in its live launcher; a retired lobby
        // must not overwrite that position after a successful handoff.
        if (!this.disposed && pluginId && Number.isSafeInteger(roomId) && roomId > 0) {
            hostRouteStore.save(this.recoveryAccountId(), { name: 'game', pluginId, roomId,
                returnTo: destination });
        }
    }

    private roomReturnTarget(roomId: number): ReturnType<typeof roomReturnOrigin> {
        const active = this.activeRoomReturn;
        return roomReturnOrigin(active?.roomId === roomId ? active.route : { name: 'lobby' });
    }

    private finishLocalRoomExit(roomId: number, target: ReturnType<typeof roomReturnOrigin>,
        startedAt: number, startupMessage?: string, authorityDissolved = false,
    ): Promise<void> {
        const pending = this.roomExitPresentationPending;
        if (pending?.roomId === roomId) return pending.promise;
        const promise = this.performLocalRoomExit(roomId, target, startedAt, startupMessage, authorityDissolved).finally(() => {
            if (this.roomExitPresentationPending?.promise === promise) this.roomExitPresentationPending = null;
        });
        this.roomExitPresentationPending = { roomId, promise };
        return promise;
    }

    private async performLocalRoomExit(roomId: number, target: ReturnType<typeof roomReturnOrigin>,
        startedAt: number, startupMessage?: string, authorityDissolved = false,
    ): Promise<void> {
        if (this.disposed) return;
        const epoch = this.lifecycleEpoch;
        const route = resolveRoomReturnRoute(target);
        const accountId = this.recoveryAccountId();
        const source = this.activeRoomReturn;
        const saved = hostRouteStore.load(accountId);
        const lobby = this.forms?.get('UILobbyMain');
        const runtime = saved?.name === 'game' && saved.roomId === roomId && source?.roomId === roomId
            ? this.gameRuntimeEntries?.all().find(entry => entry.id === saved.pluginId && entry.id !== 'common-pdk') : undefined;
        const canReuse = Boolean(this.startupOptions.isMountedSessionCurrent?.()
            && lobby?.isShown() && lobby.node.isValid && lobby.node.parent && runtime
            && (route.name === 'club'
                ? this.clubEntry?.canResumeRetainedClub(route)
                : !this.clubEntry?.hasRetainedClubSurface()));
        const ready = canReuse && (route.name !== 'club'
            || await this.clubEntry?.prepareRetainedClubReturn(route, roomId, authorityDissolved) === true);
        if (!this.isActiveEpoch(epoch) || this.activeRoomReturn !== source) return;
        this.clearRoomNavigationContext();
        this.activeRoomReturn = null;
        if (ready && this.startupOptions.isMountedSessionCurrent?.() && lobby && runtime) {
            // The registry releases the existing room's presentation lease.
            // The exact previous form, filter and Hall session remain mounted.
            runtime.destroy();
            const presented = route.name === 'club' ? this.clubEntry?.finishRetainedClubReturn(route, roomId) : true;
            if (presented) {
                if (route.name === 'lobby') lobby.node.active = true;
                hostRouteStore.save(accountId, route);
                const epoch = this.lifecycleEpoch;
                director.once(Director.EVENT_AFTER_DRAW, () => {
                    if (!this.isActiveEpoch(epoch) || this.activeRoomReturn) return;
                    console.info('[RoomExitTiming]', { stage: 'ROOM_EXIT_RETAINED_FIRST_DRAW',
                        target: route.name, elapsedMs: Date.now() - startedAt });
                    if (startupMessage) void this.forms?.show('UIMessage_Drift', null, null, startupMessage).catch(() => undefined);
                });
                return;
            }
        }
        if (!this.navigateToLobby) throw new Error('房间退出缺少大厅导航能力');
        await this.navigateToLobby({ ...target, startupMessage });
    }

    private clearRoomRecoveryIntent(): void {
        this.roomRecovery?.clear(this.recoveryAccountId());
    }

    private clearRoomNavigationContext(): void {
        this.clearRoomRecoveryIntent();
        this.enteringRoom = false;
        this.joinRoomController?.cancelPending();
        // The lobby controller and its Hall gateway remain alive across an
        // in-place room return. Destroying the create-room selector here leaves
        // the still-visible CreateRoom button with no controller until a full
        // scene reconstruction. Lifetime cleanup belongs to destroy().
    }

    private recoveryAccountId(): string {
        return String(this.account.accountId ?? this.role.playerId);
    }

    private async ensureRequiredBundle(bundleName: string, failureMessage: string): Promise<void> {
        if (assetManager.getBundle(bundleName)) return;
        await new Promise<void>((resolve, reject) => {
            assetManager.loadBundle(bundleName, (error, bundle) => {
                if (error || !bundle) {
                    reject(new Error(`${failureMessage}: ${error?.message ?? bundleName}`));
                    return;
                }
                resolve();
            });
        });
    }

    private registerCommonSystemForms(): void {
        const registerMessageForm = (path: string): void => {
            this.forms?.register(path, {
                zOrder: 20,
                lifecycle: {
                    onShow: (form, ...args) => {
                        this.setSystemMessage(form, this.extractMessageArg(args));
                        this.bindSystemCloseButtons(form);
                    },
                    onClose: () => {
                        if (path === 'UILobbyDraw') this.forms?.get('UILobbyMain')?.node.emit('legacy-luck-draw-close');
                    },
                },
            });
        };
        for (const path of [
            'UILobbyInviteRewards',
            'UIInfo',
            'UIFuWuTiaoKuan',
            'UILobbyFeedback',
            'UIMessage',
            'UIMessageJoin',
            'UIMessageUpdate',
            'UIMessageLostConnect',
            'UIMessageGps',
            'UIMessageTip',
            'UIMessage02',
            'UILobbyLeaderboard',
            'UILobbyRecords',
            'UILobbyRecordItem',
            'UIServeice',
            'UILobbyService',
            'UIServer',
            'UIServe',
            'UILobbyTasks',
            'UILobbyCheckIn',
            'UIDaiLiCopy',
            'UILobbyPromoBind',
            'UILobbyPhoneBind',
            'UILingJiang',
            'UILobbyInviteTask',
            'UILobbyShareImage',
            'UIWaitForm',
            'UILuckyDrawShare',
            'UIDaiLiXieYi',
            'UILogin',
            'UILogin01',
            'UILogin02',
            'UIYinSiZhenCe',
            'UILobbyInvite',
            'UILobbyRoomCopy',
            'UILobbyPractice',
            'UILobbyUserRecord',
            'UIWenJuan',
            'UILobbyDraw',
        ]) {
            registerMessageForm(path);
        }

        this.forms?.register('UISettingsPanel', {
            zOrder: 20,
            layoutPolicy: 'AUTHORED',
            lifecycle: {
                onCreate: form => this.lobbySettings?.onCreate(form.node),
                onShow: (_form, category) => this.lobbySettings?.onShow(this.settingsCategory(category)),
                onDestroy: () => this.lobbySettings?.destroy(),
            },
        });
        for (const path of ['UIStore', 'UIGameHelp']) {
            this.forms?.register(path, {
                // These 2.2.2 page bodies use the shared top navigation form
                // for closing; neither page contains its own return button.
                zOrder: 10,
                lifecycle: {
                    onShow: form => {
                        if (path === 'UIGameHelp') this.productionBridge?.help.show(form);
                        void this.lobbyTop?.push(path);
                    },
                    onClose: () => this.lobbyTop?.pop(path),
                },
            });
        }

        this.forms?.register('UITanChuang', {
            zOrder: 24,
            lifecycle: {
                onShow: (form, ...args) => {
                    this.setSystemMessage(form, this.extractMessageArg(args));
                    this.bindSystemCloseButtons(form);
                },
            },
        });
        this.forms?.register('UILobbyDownload', {
            zOrder: 35,
            lifecycle: {
                onShow: (form, ...args) => {
                    this.setSystemMessage(form, this.extractMessageArg(args), ['LabelMessage', 'label', 'msg']);
                    this.bindSystemCloseButtons(form, ['btn_close', 'btn_cancel', 'btn_sure']);
                },
            },
        });
    }

    private onFormsLoadingChanged(loading: boolean): void {
        if (!this.isActiveEpoch(this.lifecycleEpoch)) return;
        if (!this.forms) return;
        if (loading) {
            if (this.formLoading) return;
            this.formLoading = true;
            const epoch = this.lifecycleEpoch;
            const forms = this.forms;
            this.formLoadingTimer = globalThis.setTimeout(() => {
                this.formLoadingTimer = 0;
                // 切换游戏场景或返回大厅会销毁旧 FormManager。定时器属于旧大厅实例，
                // 必须在访问 diagnostics/show 前同时校验代次、引用与存活状态。
                if (!this.isActiveEpoch(epoch) || this.forms !== forms || !forms.isAlive()
                    || !this.formLoading || !forms.diagnostics().loading) return;
                void forms.show('UIWaitForm');
            }, 120);
            return;
        }
        if (!this.formLoading) return;
        this.formLoading = false;
        if (this.formLoadingTimer) globalThis.clearTimeout(this.formLoadingTimer);
        this.formLoadingTimer = 0;
        this.forms.close('UIWaitForm');
        this.forms.close('UILobbyDownload');
    }

    private extractMessageArg(args: unknown[]): string {
        for (const arg of args) {
            if (typeof arg === 'string' && arg.trim()) return arg.trim();
            if (arg instanceof Error && arg.message.trim()) return arg.message.trim();
            if (typeof arg === 'object' && arg && 'msg' in arg && typeof (arg as { msg?: unknown }).msg === 'string') {
                return String((arg as { msg: string }).msg);
            }
            if (typeof arg === 'object' && arg && 'message' in arg && typeof (arg as { message?: unknown }).message === 'string') {
                return String((arg as { message: string }).message);
            }
        }
        return '';
    }

    private setSystemMessage(form: LegacyForm, message: string, candidates: string[] = ['LabelMessage', 'Label', 'msg', 'label', 'rich_message', 'message']): void {
        if (!message) return;
        const root = form.node;
        const priorityNodes = candidates.flatMap((path) => {
            const byPath = this.find(root, path);
            return byPath ? [byPath] : [];
        });
        const all = priorityNodes.length ? priorityNodes : this.findAll(root, (node) => Boolean(node.getComponent(Label) || node.getComponent(RichText)));
        for (const node of all) {
            const rich = node.getComponent(RichText);
            if (rich) {
                if (rich.string !== message) {
                    rich.string = message;
                    break;
                }
            }
            const label = node.getComponent(Label);
            if (label) {
                if (label.string !== message) {
                    label.string = message;
                    break;
                }
            }
        }
    }

    private bindSystemCloseButtons(form: LegacyForm, fallbackNames: string[] = []): void {
        const previous = this.formScopedDisposers.get(form.name);
        if (previous) {
            for (const dispose of previous) dispose();
        }

        const defaultCloseNames = [
            'btn_close', 'btn_cancel', 'btn_ok', 'btn_yes', 'btn_no', 'btn_sure',
            // Common/Prefab/Message uses Creator camelCase node names.
            'btnSure', 'btnCancel', 'btn_closeshare', 'btn_bg',
        ];
        const candidates = fallbackNames.length ? [...defaultCloseNames, ...fallbackNames] : defaultCloseNames;
        const scopedDisposers: Array<() => void> = [];

        const closeNodes = new Set<Node>();
        for (const name of candidates) {
            const found = this.findAll(form.node, (node) => node.name.toLowerCase().includes(name.toLowerCase()));
            for (const node of found) closeNodes.add(node);
        }
        for (const node of closeNodes) {
            if (!this.isActiveEpoch(this.lifecycleEpoch)) break;
            const closeKey = `${form.name}::${node.uuid ?? node.name}::close`;
            const closeOnce = (): void => {
                if (!this.isActiveEpoch(this.lifecycleEpoch)) return;
                const now = Date.now();
                const last = this.systemCloseTapGuard.get(closeKey) ?? 0;
                if (now - last < 260) return;
                this.systemCloseTapGuard.set(closeKey, now);
                this.forms?.closeAfterPointer(form.name);
            };
            node.on(Button.EventType.CLICK, closeOnce);
            const disposeClick = this.createNodeDisposer(node, Button.EventType.CLICK, closeOnce);
            scopedDisposers.push(disposeClick);
            this.nodeDisposers.push(disposeClick);
        }

        this.formScopedDisposers.set(form.name, scopedDisposers);
    }

    private bindWindowBackHandler(backHandler: () => void): void {
        if (typeof globalThis.window === 'undefined') return;
        const epoch = this.lifecycleEpoch;
        const keyHandler = (event: { key?: string; preventDefault?: () => void; stopPropagation?: () => void; }): void => {
            if (!this.isActiveEpoch(epoch)) return;
            if (event.key !== 'Escape') return;
            const now = Date.now();
            const guardKey = 'escape';
            const last = this.backTapGuard.get(guardKey) ?? 0;
            if (now - last < 180) return;
            this.backTapGuard.set(guardKey, now);
            event.preventDefault?.();
            event.stopPropagation?.();
            backHandler();
        };
        const onPopState = (): void => {
            if (!this.isActiveEpoch(epoch)) return;
            const now = Date.now();
            const guardKey = 'popstate';
            const last = this.backTapGuard.get(guardKey) ?? 0;
            if (now - last < 220) return;
            this.backTapGuard.set(guardKey, now);
            backHandler();
            history.replaceState(null, '', window.location.href);
        };
        window.addEventListener('keydown', keyHandler, false);
        window.addEventListener('popstate', onPopState, false);
        this.nodeDisposers.push(() => window.removeEventListener('keydown', keyHandler, false));
        this.nodeDisposers.push(() => window.removeEventListener('popstate', onPopState, false));
        history.replaceState(null, '', window.location.href);
    }

    private async refreshAccessToken(): Promise<void> {
        if (this.sessionInvalidated || this.disposed) throw new Error('登录会话已失效，请重新登录');
        if (this.tokenRefreshPending) return this.tokenRefreshPending;
        const refreshToken = (this.account.refreshToken || '').trim();
        if (!refreshToken) throw new Error('登录会话缺少刷新令牌，请重新登录');
        this.tokenRefreshPending = (async () => {
            const endpoints = resolveRuntimeEndpoints();
            const response = await ProtocolHttpClient.fetch(new URL('token/refresh', endpoints.accountHttpUrl.replace(/\/?$/, '/')), {
                method: 'POST',
                headers: {
                    'X-Aoo-Api-Version': '1',
                    'X-Device-Id': endpoints.deviceId,
                    'X-Client-Channel': endpoints.clientChannel,
                    'X-Client-Version': endpoints.clientVersion,
                    'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
                },
                body: new URLSearchParams({ refreshToken }).toString(),
            });
            const packet = await response.json().catch(() => ({})) as Record<string, unknown>;
            const data = packet.data && typeof packet.data === 'object' ? packet.data as Record<string, unknown> : packet;
            const access = typeof data.accessToken === 'string' ? data.accessToken : '';
            const refresh = typeof data.refreshToken === 'string' ? data.refreshToken : '';
            const accessExpiresAt = this.tokenExpiry(data.accessExpiresAt);
            const refreshExpiresAt = this.tokenExpiry(data.refreshExpiresAt);
            if (!response.ok || !access || !refresh) {
                const invalidation = classifyRefreshFailure(response.status, packet);
                if (invalidation) {
                    this.sessionInvalidated = true;
                    if (invalidation === 'SESSION_REPLACED') {
                        this.client.confirmSessionReplacement('refresh-401');
                    } else this.invalidateSession(invalidation);
                }
                throw new Error(String(packet.message ?? packet.error ?? '刷新登录会话失败'));
            }
            this.account.accessToken = access;
            this.account.token = access;
            this.account.refreshToken = refresh;
            this.account.accessExpiresAt = accessExpiresAt;
            this.account.refreshExpiresAt = refreshExpiresAt;
            this.account.onSessionRotated?.();
        })();
        try {
            await this.tokenRefreshPending;
        } finally {
            this.tokenRefreshPending = null;
        }
    }

    private shouldRefreshAccessToken(): boolean {
        const expiresAt = this.tokenExpiryMillis(this.account.accessExpiresAt);
        return Number.isFinite(expiresAt) && expiresAt - Date.now() < 120000;
    }

    private createRoomRuntimeDependencies(forms: LegacyFormManager): LobbyRoomRuntimeDependencies {
        const endpoints = resolveRuntimeEndpoints();
        const apiBaseUrl = String(endpoints.apiBaseUrl ?? '').trim();
        const deviceId = String(endpoints.deviceId ?? '').trim();
        const channel = String(endpoints.clientChannel ?? '').trim();
        const clientVersion = String(endpoints.clientVersion ?? '').trim();
        try {
            if (!apiBaseUrl) throw new Error('missing');
            new URL(apiBaseUrl);
        } catch {
            throw new Error('COMMON_ROOM_MEDIA_ENDPOINT_INVALID');
        }
        if (!deviceId || !channel || !clientVersion) throw new Error('COMMON_ROOM_CLIENT_CONTEXT_REQUIRED');

        const assertActive = (): void => {
            if (this.disposed || this.sessionInvalidated) throw new Error('COMMON_ROOM_SESSION_INVALID');
            if (this.forms !== forms || !forms.isAlive()) throw new Error('COMMON_ROOM_FORM_HOST_DESTROYED');
        };
        const bearer = async (): Promise<string> => {
            assertActive();
            if (this.shouldRefreshAccessToken()) await this.refreshAccessToken();
            assertActive();
            const current = String(this.account.accessToken || this.account.token || '').trim();
            if (!current) throw new Error('COMMON_ROOM_ACCESS_TOKEN_REQUIRED');
            return current;
        };
        const formHost: CommonRoomFormHost = Object.freeze({
            show: async (path: string, ...args: readonly unknown[]): Promise<LegacyForm | null> => {
                assertActive();
                const normalized = String(path ?? '').trim();
                if (!normalized) throw new Error('COMMON_ROOM_FORM_PATH_REQUIRED');
                return forms.show(normalized, ...args);
            },
            close: (path: string): void => {
                assertActive();
                const normalized = String(path ?? '').trim();
                if (!normalized) throw new Error('COMMON_ROOM_FORM_PATH_REQUIRED');
                forms.close(normalized);
            },
        });
        const browserRecorder = new BrowserVoiceRecorder();
        const recorder = (): VoiceRecorder => {
            assertActive();
            const injected = (globalThis as typeof globalThis & { aooVoiceRecorder?: VoiceRecorder }).aooVoiceRecorder;
            const selected = injected ?? browserRecorder;
            if (typeof selected.record !== 'function' || typeof selected.play !== 'function'
                || typeof selected.cancel !== 'function') throw new Error('COMMON_ROOM_VOICE_RECORDER_INVALID');
            return selected;
        };
        return Object.assign(recorder, {
            bearer,
            formHost,
            apiBaseUrl,
            context: (): VoiceClientContext => ({ deviceId, channel, clientVersion }),
        });
    }

    private tokenExpiry(value: unknown): string | number {
        if (typeof value === 'string' && value.length > 0) return value;
        if (typeof value === 'number' && Number.isFinite(value)) return value;
        return '';
    }

    private tokenExpiryMillis(value: unknown): number {
        if (typeof value === 'number' && Number.isFinite(value)) {
            return value > 100000000000 ? value : value * 1000;
        }
        if (typeof value === 'string' && value.length > 0) {
            const numeric = Number(value);
            if (Number.isFinite(numeric)) return numeric > 100000000000 ? numeric : numeric * 1000;
            const parsed = Date.parse(value);
            if (Number.isFinite(parsed)) return parsed;
        }
        return Number.NaN;
    }

    public destroy(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.lifecycleEpoch += 1;
        this.tokenRefreshPending = null;
        if (this.waitingReadyTimer) globalThis.clearTimeout(this.waitingReadyTimer);
        this.waitingReadyTimer = 0;
        this.waitingReadyRoomId = 0;
        for (const cleanup of this.formScopedDisposers.values()) {
            for (const dispose of cleanup) dispose();
        }
        this.formScopedDisposers.clear();
        for (const dispose of this.nodeDisposers.splice(0)) dispose();
        this.mainButtonTapGuard.clear();
        this.backTapGuard.clear();
        this.systemCloseTapGuard.clear();
        this.mainActionBusy.clear();
        const readinessReject = this.rejectCreateRoomReady;
        this.createRoomControllerReady = false;
        this.createRoomOpenPending = false;
        this.resolveCreateRoomReady = null;
        this.rejectCreateRoomReady = null;
        this.createRoomReadyPromise = null;
        readinessReject?.(this.createRoomReadinessError('LOBBY_CREATE_ROOM_INIT_CANCELLED'));
        this.joinRoomController?.destroy();
        this.joinRoomController = null;
        this.playSelector?.destroy();
        this.playSelector = null;
        this.socialController?.destroy();
        this.shareController?.destroy();
        this.deepLinkRuntime?.destroy();
        this.shareController = null;
        this.deepLinkRuntime = null;
        this.socialApi?.destroy();
        this.spectatorController?.destroy();
        this.giftingController?.destroy();
        this.roomNetworkControllers?.destroy();
        this.roomNetworkControllers = null;
        this.giftingController = null;
        this.spectatorController = null;
        this.announcement?.destroy();
        this.announcement = null;
        this.sharePanel?.destroy();
        this.sharePanel = null;
        this.lobbyTop = null;
        this.lobbySettings?.destroy();
        this.lobbySettings = null;
        this.productionBridge?.destroy();
        this.productionBridge = null;
        this.gameRuntimeEntries?.destroy();
        this.gameRuntimeEntries = null;
        this.commonPdkRuntimeEntry = null;
        this.subgame = null;
        this.commonPdkSceneLauncher = null;
        this.scjymj?.destroy();
        this.scjymj = null;
        this.hzmj?.destroy();
        this.hzmj = null;
        this.a3pk?.destroy();
        this.a3pk = null;
        this.afmj?.destroy();
        this.afmj = null;
        this.ahhbmj?.destroy();
        this.ahhbmj = null;
        this.ahhnmj?.destroy();
        this.ahhnmj = null;
        this.ahmj?.destroy();
        this.ahmj = null;
        this.ak159mj?.destroy();
        this.ak159mj = null;
        this.aqmj?.destroy();
        this.aqmj = null;
        this.asmj?.destroy();
        this.asmj = null;
        this.aydss?.destroy();
        this.aydss = null;
        this.aycp?.destroy();
        this.aycp = null;
        this.aymj?.destroy();
        this.aymj = null;
        this.bamj?.destroy();
        this.bamj = null;
        this.bdjhmj?.destroy();
        this.bdjhmj = null;
        this.clubEntry?.dispose();
        this.clubEntry = null;
        this.session?.destroy();
        this.session = null;
        this.avatarUrl = '';
        if (this.formLoadingTimer) globalThis.clearTimeout(this.formLoadingTimer);
        this.formLoadingTimer = 0;
        this.formLoading = false;
        this.forms?.destroy();
        this.forms = null;
    }

    private async enterRoom(
        roomKey: string,
        gameType: number,
        clubId = 0,
        gameName = '',
        unionId = 0,
        existingRoomId = 0,
        waitingEntry = false,
        selectedDesk?: LegacySubgameTicket & Record<string, unknown>,
    ): Promise<void> {
        const epoch = this.lifecycleEpoch;
        if (!roomKey) return;
        if (this.enteringRoom) return;
        const stableGameCode = gameName.trim().toUpperCase();
        const isRegionalPdk = isPdkBusinessCode(stableGameCode);
        // The runtime registry is the source of truth for room-entry routing.
        // Falling back to the historical numeric game-type allowlist lets a
        // newly registered game (notably chengdu1001) escape through the legacy
        // external boundary before the shared CommonRoom lifecycle is ever
        // installed.  Registered codes must always take the authoritative
        // handoff path, regardless of which legacy numeric id the Hall sends.
        const hasRegisteredRuntime = Boolean(this.gameRuntimeEntries?.all().some(entry =>
            entry.canonicalGameCodes.some(code => code.trim().toUpperCase() === stableGameCode)));
        // Native Mahjong runtimes (chengdu1001/516 and SCJYMJ/628) must execute
        // the authoritative hall enter-room request before the one-time handoff.
        if (!isRegionalPdk && !hasRegisteredRuntime && gameType !== 629 && gameType !== 628 && gameType !== 516 && gameType !== 399 && gameType !== 376 && gameType !== 308 && gameType !== 272 && gameType !== 174 && gameType !== 254 && gameType !== 232 && gameType !== 407 && gameType !== 0) {
            if (!this.isActiveEpoch(epoch)) return;
            this.forms?.close('common/NumKey');
            this.subgame && this.mainNodeExternalBoundary(gameType, gameName, roomKey);
            return;
        }
        this.enteringRoom = true;
        const entryOrigin = unionId > 0 ? 'UNION' : clubId > 0 ? 'CLUB' : 'GAME_LOBBY';
        const chengduClubTapAt = clubId > 0 && stableGameCode === 'CHENGDU1001' ? Date.now() : 0;
        if (chengduClubTapAt) this.startChengduDeskAssets();
        const returnTarget: ReturnType<typeof roomReturnOrigin> = {
            entryOrigin,
            fromClub: clubId > 0,
            returnContext: { clubId, unionId },
        };
        try {
            if (waitingEntry && this.hallRoomGateway) {
                const active = await this.hallRoomGateway.activeRoom();
                const current = active
                    ? await this.hallRoomGateway.roomDetails(active.roomId).catch(() => active as unknown as Record<string, unknown>)
                    : null;
                const currentRoomId = Number(current?.roomID ?? current?.roomId ?? 0);
                const sameSelectedDesk = currentRoomId > 0
                    && this.sameWaitingDesk((current ?? {}) as unknown as Record<string, unknown>, selectedDesk);
                const enterCurrentWaitingRoom = currentRoomId > 0
                    && (currentRoomId === existingRoomId || sameSelectedDesk);
                if (enterCurrentWaitingRoom && existingRoomId <= 0) existingRoomId = currentRoomId;
                console.info('[ClubWaitingDesk] tap-routing', {
                    clubId, playerId: this.role.playerId,
                    currentRoomId, selectedRoomId: existingRoomId,
                    sameSelectedDesk, action: enterCurrentWaitingRoom ? 'ENTER' : currentRoomId > 0 ? 'SWITCH' : 'SEAT',
                });
                if (!enterCurrentWaitingRoom) {
                    const changedDesk = currentRoomId > 0 && !sameSelectedDesk;
                    if (changedDesk) {
                        await this.hallRoomGateway.leaveWaiting(currentRoomId);
                    }
                    let waitingRoomId = existingRoomId;
                    if (existingRoomId > 0) {
                        await this.hallRoomGateway.joinWaiting(existingRoomId);
                    } else {
                        waitingRoomId = await this.hallRoomGateway.createClubTemplateRoom(roomKey, clubId);
                    }
                    this.roomRecovery?.save(this.recoveryAccountId(), { roomId: waitingRoomId, roomKey,
                        gameId: gameType, gameName, ...returnTarget });
                    if (changedDesk) {
                        await this.forms?.show('UIMessage_Drift', null, null, '换桌成功');
                    }
                    // Waiting entry keeps the player in the club after seating.
                    // RoomDetails now belongs to ClubMain, so ask its controller to
                    // reveal the embedded node instead of loading a second prefab.
                    try {
                        const waitingRoom = await this.hallRoomGateway.roomDetails(waitingRoomId);
                        if (Number(waitingRoom.roomID ?? waitingRoom.roomId ?? waitingRoomId) > 0) {
                            const mainNode = this.forms?.get('UILobbyMain')?.node;
                            if (mainNode) mainNode.emit('legacy-club-show-current-room', waitingRoom);
                        }
                    } catch {
                        // The seat has already been committed. A transient detail
                        // read must not turn a successful wait into an entry failure;
                        // club restoration retries the authoritative room query.
                    }
                    this.enteringRoom = false;
                    return;
                }
                if (currentRoomId > 0 && currentRoomId !== existingRoomId) {
                    await this.hallRoomGateway.leaveWaiting(currentRoomId);
                }
            }
            if (this.hallRoomGateway) {
                // Quick Start can reopen a seat already proven by authenticated
                // Hall membership. Complete the single handoff, never repeat JOIN.
                const resumeQuickStartSeat = selectedDesk?.quickStart === true && selectedDesk.quickJoinResumeSeat === true
                    && existingRoomId > 0 && clubId > 0;
                const handoff = resumeQuickStartSeat
                    ? await this.hallRoomGateway.resumeCommittedRoom(existingRoomId)
                    : existingRoomId <= 0 && clubId > 0
                        ? await this.hallRoomGateway.enterClubTemplateRoom(roomKey, clubId)
                        : await this.hallRoomGateway.join(existingRoomId);
                const roomId = handoff.roomId;
                if (selectedDesk?.quickStart === true && (Number(handoff.clubId) !== clubId
                    || (existingRoomId > 0 && roomId !== existingRoomId)
                    || handoff.gameId !== gameType || handoff.gameCode.toUpperCase() !== stableGameCode
                    || handoff.playVersion !== selectedDesk.playVersion)) {
                    throw new Error('大厅确认的房间与快速开始记录不符，请返回后重试');
                }
                const hallConfirmedAt = chengduClubTapAt ? Date.now() : 0;
                await this.enterAuthoritativeSubgame({
                    ...handoff,
                    roomKey: roomId,
                    clubId,
                    unionId,
                    fromClub: clubId > 0,
                    entryOrigin,
                    // 2.2.2 的亲友圈/联盟返回链始终保留入口俱乐部。房间 handoff
                    // 只描述游戏连接，不能覆盖大厅返回所需的联盟上下文。
                    returnContext: returnTarget.returnContext,
                }, { hallClubId: Number(handoff.clubId ?? 0), selectedDesk });
                if (chengduClubTapAt && this.isActiveEpoch(epoch)) {
                    const roomReadyAt = Date.now();
                    director.once(Director.EVENT_AFTER_DRAW, () => {
                        if (!this.isActiveEpoch(epoch) || this.activeRoomReturn?.roomId !== roomId) return;
                        console.info('[ClubRoomEntryTiming]', {
                            type: existingRoomId > 0 ? 'entity' : 'template',
                            hallMs: hallConfirmedAt - chengduClubTapAt,
                            runtimeReadyMs: roomReadyAt - hallConfirmedAt,
                            firstGameFrameMs: Date.now() - chengduClubTapAt,
                        });
                    });
                }
            }
        } catch (error: unknown) {
            if (!this.isActiveEpoch(epoch)) return;
            this.enteringRoom = false;
            const message = this.roomEntryMessage(error);
            if (clubId > 0) console.warn('[ClubRoomEntry] failed', {
                clubId, roomId: existingRoomId || undefined, deskKey: roomKey,
                code: error && typeof error === 'object' && 'code' in error ? error.code : '',
                reason: error instanceof Error ? error.message : String(error),
            });
            await this.forms?.show('UIMessage_Drift', null, null,
                message);
            return;
        }
        if (!this.isActiveEpoch(epoch)) return;
        this.enteringRoom = false;
    }


    /** A template desk and its instantiated waiting room are the same clickable desk. */
    private sameWaitingDesk(current: Record<string, unknown>,
        selected?: LegacySubgameTicket & Record<string, unknown>): boolean {
        if (!selected) return false;
        const currentTag = Number(current.tagId ?? current.configId ?? 0);
        const selectedTag = Number(selected.tagId ?? selected.configId ?? 0);
        if (currentTag > 0 && selectedTag > 0) return currentTag === selectedTag;
        const currentTemplate = String(current.templateCode ?? current.clubTemplateCode ?? '').trim();
        const selectedTemplate = String(selected.templateCode ?? selected.clubTemplateCode ?? '').trim();
        if (currentTemplate && selectedTemplate) return currentTemplate === selectedTemplate;
        return Number(current.gameId ?? 0) === Number(selected.gameId ?? 0)
            && String(current.roomName ?? '').trim() === String(selected.roomName ?? '').trim();
    }

    private roomEntryMessage(reason: unknown): string {
        return roomEntryFailureMessage(reason);
    }

    private normalizeGameIds(gameIds: readonly string[]): string[] {
        const normalized = [...new Set(gameIds.map(String).filter(Boolean))];
        return normalized;
    }

    private isActiveEpoch(epoch: number): boolean {
        return !this.disposed && this.lifecycleEpoch === epoch;
    }

    private mainNodeExternalBoundary(gameType: number, gameName: string, roomKey: string): void {
        // Preserve the old external-subgame boundary without pretending that an
        // unavailable external package is PDK.
        this.forms?.get('UILobbyMain')?.node.emit('authoritative-subgame-handoff', {
            gameId: gameType, gameName, roomKey,
        });
    }

    private routeLobbyMainButton(
        formRoot: Node,
        sourceNode: Node | null,
        payload: LegacyUiInteractionPayload,
    ): void {
        if (!this.isActiveEpoch(this.lifecycleEpoch)) return;
        const buttonName = this.getLegacyButtonName(sourceNode, payload);
        this.routeMainButton(formRoot, buttonName, payload);
    }

    private routeMainButton(
        formRoot: Node,
        buttonName: string,
        payload?: LegacyUiInteractionPayload,
    ): void {
        if (!this.isActiveEpoch(this.lifecycleEpoch)) return;
        const normalized = buttonName.trim();
        if (!normalized) return;
        const routeGuardKey = `main-route:${normalized}`;
        const routeNow = Date.now();
        const lastRoute = this.mainButtonTapGuard.get(routeGuardKey) ?? 0;
        if (routeNow - lastRoute < 220) return;
        this.mainButtonTapGuard.set(routeGuardKey, routeNow);
        if (payload?.handler === 'CloseForm' || payload?.handler === 'OnClick_Close') {
            this.forms?.closeAfterPointer(formRoot.name);
            return;
        }
        switch (normalized) {
            case 'logo':
                return;
            case 'btn_club':
                void this.clubEntry?.openAll();
                return;
            case 'ClubList':
                void this.clubEntry?.openAll();
                return;
            case 'LsPDK':
            case 'NN':
            case 'XZMJ':
            case 'GDYX':
                void this.forms?.show('UIMessage_Drift', null, null, '暂未开放');
                return;
            case 'JoinRoom':
                console.info('[LobbyJoinRoomEntry]', {
                    action: 'OPEN_NUM_KEY',
                    controllerReady: Boolean(this.joinRoomController),
                    disposed: this.disposed,
                    lifecycleEpoch: this.lifecycleEpoch,
                    scene: director.getScene()?.name ?? '',
                });
                void this.forms?.show('common/NumKey').then(form => {
                    console.info('[LobbyJoinRoomEntry]', {
                        action: form?.isShown() ? 'NUM_KEY_SHOWN' : 'NUM_KEY_UNAVAILABLE',
                        lifecycleEpoch: this.lifecycleEpoch,
                    });
                });
                return;
            case 'CreateRoom':
                this.openCreateRoomSelector();
                return;
            case 'Practice':
                this.safeShowForm('UILobbyPractice');
                return;
            case 'Avatar':
                this.runMainAction(normalized, () => this.productionBridge?.profile.open());
                return;
            case 'More':
                void this.toggleMorePanel(formRoot);
                return;
            case 'Balances':
            case 'Shop':
                this.runMainAction(normalized, () => this.productionBridge?.store.open());
                return;
            case 'record':
            case 'Record':
            case 'Records':
                this.runMainAction(normalized, () => this.productionBridge?.replay.open());
                return;
            case 'btn_paihang':
                this.runMainAction(normalized, () => this.productionBridge?.rank.open());
                return;
            case 'BindPromotion':
                this.safeShowForm('UILobbyPromoBind');
                return;
            case 'Feedback':
                this.openFeedback();
                return;
            case 'Share':
                this.runMainAction(normalized, () => this.sharePanel?.open());
                return;
            case 'CheckIn':
                this.runMainAction(normalized, () => this.productionBridge?.task.open('UILobbyCheckIn'));
                return;
            case 'Settings':
            case 'btn_shezhi':
                this.runMainAction(normalized, () => this.openSharedSettings());
                return;
            case 'Notice':
                this.runMainAction(normalized, () => this.announcement?.open());
                return;
            case 'Agent':
                this.safeShowForm('UIDaiLiCopy');
                return;
            case 'Rebate':
                this.runMainAction(normalized, () => this.productionBridge?.task.open());
                return;
            case 'Support':
                this.runMainAction(normalized, async () => { this.productionBridge?.support.open(); });
                return;
            case 'Help':
                this.safeShowForm('UIGameHelp', 'pdk');
                return;
            case 'Report':
                this.runMainAction(normalized, async () => { this.productionBridge?.roomSafety.open(); });
                return;
            case 'BindPhone':
            case 'Bind':
                this.runMainAction(normalized, () => this.productionBridge?.identity.openPhone());
                return;
            case 'BindWeChat':
                this.forms?.get('UILobbyMain')?.node.emit('aoo-wechat-bind');
                return;
            case 'GiftRoomCard':
                if (!this.giftingController) {
                    const runtimeConfig = globalThis.__aoo_RUNTIME_CONFIG__ ?? {};
                    this.showProductionError(new Error(
                        runtimeConfig.giftingUnavailableMessage ?? '赠送功能当前未启用，请稍后再试',
                    ));
                    return;
                }
                this.runMainAction(normalized, () => this.giftingController?.open());
                return;
            case 'InviteRewards':
                this.runMainAction(normalized, () => this.productionBridge?.task.open('UILobbyInviteRewards'));
                return;
            case 'LuckyDraw':
                this.productionBridge?.luckDraw.open();
                return;
            case 'Bounty':
                this.runMainAction(normalized, () => this.productionBridge?.task.open());
                return;
            case 'btn_uploadImg_test':
                this.handleUploadImgTest();
                return;
            case 'Logout':
                void this.confirmAccountLogout();
                return;
            case 'btn_location':
                this.runMainAction(normalized, () => this.productionBridge?.location.open());
                return;
            case 'btn_pdk':
                this.openCreateGame('pdk');
                return;
            default:
                break;
        }
        // Do not treat every legacy btn_* asset name as a game entry. 2.2 UI
        // sprites such as the Records icon report their source name (`btn_zj`)
        // through the compatibility event path; routing those names here opens
        // the room selector on top of the intended form. Serialized game entry
        // `btn_pdk` is handled explicitly above.
    }

    private async openSharedSettings(): Promise<void> {
        await this.forms?.show('UISettingsPanel', 'general');
    }

    private async shareLobby(target: 'friend' | 'timeline'): Promise<void> {
        await performLobbyShare(target,
            () => this.forms?.show('UILobbyShareImage') ?? Promise.resolve(null),
            globalThis.__aoo_RUNTIME_CONFIG__?.publicShareUrl,
            (url, nativeTarget) => legacySocialService.share('wechat', {
                title: 'Aoo', description: '邀请好友一起游戏', url, target: nativeTarget,
            }));
    }

    private settingsCategory(value: unknown): SettingsCategory {
        return value === 'mahjong' || value === 'poker' || value === 'longcard' ? value : 'general';
    }

    private runMainAction(key: string, action: () => Promise<unknown> | undefined): void {
        if (this.mainActionBusy.has(key) || !this.isActiveEpoch(this.lifecycleEpoch)) return;
        const pending = action();
        if (!pending) return;
        this.mainActionBusy.add(key);
        void pending.then(
            () => this.mainActionBusy.delete(key),
            () => this.mainActionBusy.delete(key),
        );
    }

    private bindMainLegacyButtons(formRoot: Node): void {
        const supportIcon = this.lobbyNode(formRoot, 'Left', 'Support', 'icon');
        this.bindSingleLegacyButton(supportIcon, formRoot, () => this.routeMainButton(formRoot, 'Support'));
        // These entries are withdrawn from LobbyMain; their feature routes remain available.
        const withdrawnEntries = new Set([
            'Practice', 'Agent', 'Bounty', 'Rebate', 'LuckyDraw', 'InviteRewards',
        ]);
        for (const node of this.findAll(formRoot, (candidate) => {
            return !withdrawnEntries.has(candidate.name) && this.isLobbyMainInteractiveNode(candidate);
        })) {
            this.bindSingleLegacyButton(node, formRoot, candidate => this.routeMainButton(formRoot, candidate.name));
        }
        this.installMainEntryViewportCapture(formRoot);
    }

    private installMainEntryViewportCapture(formRoot: Node): void {
        if (this.viewportCapturedMainForms.has(formRoot)) {
            return;
        }
        this.viewportCapturedMainForms.add(formRoot);
        const supportedEntryNames = new Set(['CreateRoom', 'JoinRoom', 'record', 'Record', 'Records']);
        const invokeWhenInside = (location: Vec2): boolean => {
            if (!formRoot.isValid) return false;
            const matched = this.findAll(formRoot, candidate => supportedEntryNames.has(candidate.name))
                .flatMap(node => {
                    if (!node.activeInHierarchy) return [];
                    const bounds = node.getComponent(UITransform)?.getBoundingBoxToWorld();
                    return bounds?.contains(location) ? [{ node, area: bounds.width * bounds.height }] : [];
                })
                .sort((left, right) => left.area - right.area)[0];
            if (!matched) return false;
            // 旧大厅存在透明或重叠热区；同一点命中多个入口时，以面积最小的实际按钮为准。
            // 捕获层仍只在入口自身世界矩形内转发，并继续走统一路由与防重入守卫。
            this.routeMainButton(formRoot, matched.node.name);
            return true;
        };
        const invokeEventTarget = (target: unknown): 'handled' | 'overlay' | 'miss' => {
            if (!(target instanceof Node)) return 'miss';
            let current: Node | null = target;
            let matchedName = '';
            while (current) {
                if (!matchedName && supportedEntryNames.has(current.name)) matchedName = current.name;
                if (current === formRoot) {
                    if (!matchedName) return 'miss';
                    this.routeMainButton(formRoot, matchedName);
                    return 'handled';
                }
                current = current.parent;
            }
            // The event belongs to an overlay form rather than LobbyMain.
            // Never project that coordinate back through the covered lobby buttons.
            return 'overlay';
        };
        const captureTouch = (event: EventTouch): void => {
            const result = invokeEventTarget(event.target);
            if (result === 'handled' || (result === 'miss' && invokeWhenInside(event.getUILocation()))) {
                event.propagationStopped = true;
                event.propagationImmediateStopped = true;
            }
        };
        const captureMouse = (event: EventMouse): void => {
            const result = invokeEventTarget(event.target);
            if (result === 'handled' || (result === 'miss' && invokeWhenInside(event.getUILocation()))) {
                event.propagationStopped = true;
                event.propagationImmediateStopped = true;
            }
        };
        const roots = [...new Set([formRoot, formRoot.scene].filter((node): node is Node => !!node))];
        for (const root of roots) {
            if (!(root instanceof Node) || typeof root.on !== 'function' || !root.isValid) continue;
            root.on(Node.EventType.TOUCH_END, captureTouch, this, true);
            root.on(Node.EventType.MOUSE_UP, captureMouse, this, true);
            this.nodeDisposers.push(this.createNodeDisposer(root, Node.EventType.TOUCH_END, captureTouch, this, true));
            this.nodeDisposers.push(this.createNodeDisposer(root, Node.EventType.MOUSE_UP, captureMouse, this, true));
        }
    }

    private installProductionWeChatButton(formRoot: Node): void {
        if (this.findDescendant(formRoot, 'BindWeChat')) return;
        const buttonNode = new Node('BindWeChat');
        buttonNode.addComponent(UITransform).setContentSize(150, 46);
        buttonNode.setPosition(-430, 5.5, 0);
        buttonNode.addComponent(Button);
        const textNode = new Node('Label');
        textNode.addComponent(UITransform).setContentSize(150, 46);
        const label = textNode.addComponent(Label);
        label.string = '绑定微信';
        label.fontSize = 24;
        label.lineHeight = 30;
        buttonNode.addChild(textNode);
        this.lobbyNode(formRoot, 'Bottom').addChild(buttonNode);
    }

    private bindSingleLegacyButton(
        node: Node,
        formRoot: Node,
        routeName: (buttonNode: Node) => void,
    ): void {
        // Ignore stale deserialized entries during a Creator prefab reimport
        // instead of aborting the entire lobby mount.
        if (!(node instanceof Node) || typeof node.on !== 'function' || !node.isValid) return;
        if (this.boundLegacyButtons.has(node)) {
            return;
        }
        this.boundLegacyButtons.add(node);
        const epoch = this.lifecycleEpoch;
        const target = `${formRoot.name}/${node.uuid ?? node.name}`;
        const eventGuardKey = `legacy-btn:${target}`;
        const targetHandler = (): void => {
            if (!this.isActiveEpoch(epoch)) return;
            const now = Date.now();
            const lastFire = this.mainButtonTapGuard.get(target) ?? 0;
            if (now - lastFire < 220) return;
            this.mainButtonTapGuard.set(target, now);
            routeName(node);
        };
        node.on(Button.EventType.CLICK, targetHandler);
        node.on(Node.EventType.TOUCH_END, targetHandler);
        node.on(Node.EventType.MOUSE_UP, targetHandler);
        this.nodeDisposers.push(this.createNodeDisposer(node, Button.EventType.CLICK, targetHandler));
        this.nodeDisposers.push(this.createNodeDisposer(node, Node.EventType.TOUCH_END, targetHandler));
        this.nodeDisposers.push(this.createNodeDisposer(node, Node.EventType.MOUSE_UP, targetHandler));
        const listener = (): void => {
            if (!this.isActiveEpoch(epoch)) return;
            const now = Date.now();
            const lastFire = this.mainButtonTapGuard.get(eventGuardKey) ?? 0;
            if (now - lastFire < 220) return;
            this.mainButtonTapGuard.set(eventGuardKey, now);
            targetHandler();
        };
        const legacyListener = (_payload: unknown): void => listener();
        node.on('legacy-ui-event', legacyListener);
        this.nodeDisposers.push(this.createNodeDisposer(node, 'legacy-ui-event', legacyListener));
    }

    private isLobbyMainInteractiveNode(node: Node): boolean {
        if (!node.getComponent(Button)) return false;
        return node.name !== 'JoinRoomGlow';
    }

    private getLegacyButtonName(sourceNode: Node | null, payload: LegacyUiInteractionPayload): string {
        if (sourceNode?.name) return sourceNode.name;
        if (payload.sourceName) return payload.sourceName;
        return '';
    }

    private loadLobbyGameIds(): Promise<string[]> {
        if (this.gameIds !== null) return Promise.resolve(this.gameIds);
        if (this.gameIdsPending) return this.gameIdsPending;
        const gateway = this.hallRoomGateway;
        if (!gateway) return Promise.reject(new Error('玩法目录暂不可用'));
        const epoch = this.lifecycleEpoch;
        const pending = gateway.catalog('ALL').then(catalog => {
            const gameIds = this.normalizeGameIds(catalog.map(game => String(game.gameId)).filter(Boolean));
            if (this.isActiveEpoch(epoch)) this.gameIds = gameIds;
            return gameIds;
        }).finally(() => {
            if (this.gameIdsPending === pending) this.gameIdsPending = null;
        });
        this.gameIdsPending = pending;
        return pending;
    }

    private openCreateGame(gameName: string): void {
        const selector = this.playSelector;
        if (!gameName || !selector || !this.createRoomControllerReady) return;
        const epoch = this.lifecycleEpoch;
        void this.loadLobbyGameIds().then(gameIds => {
            if (!this.isActiveEpoch(epoch) || this.enteringRoom || this.activeRoomReturn || selector !== this.playSelector) return;
            return selector.open(gameName, { gameList: gameIds });
        }).catch((error: unknown) => {
            if (this.isActiveEpoch(epoch)) this.showProductionError(error);
        });
    }

    private openCreateRoomSelector(): void {
        const selector = this.playSelector;
        console.info('[LobbyCreateRoomEntry]', {
            action: 'CLICK',
            controllerReady: this.createRoomControllerReady,
            disposed: this.disposed,
            lifecycleEpoch: this.lifecycleEpoch,
            scene: director.getScene()?.name ?? '',
        });
        if (!this.createRoomControllerReady) {
            if (!this.createRoomReadyPromise) {
                this.showProductionError(this.createRoomReadinessError('LOBBY_CREATE_ROOM_NOT_MOUNTED'));
                return;
            }
            if (this.createRoomOpenPending) return;
            this.createRoomOpenPending = true;
            void this.forms?.show('UIMessage_Drift', null, null, '创建房间功能正在初始化，请稍候');
            void this.createRoomReadyPromise.catch((error: unknown) => {
                if (!this.createRoomOpenPending) return;
                this.createRoomOpenPending = false;
                this.showProductionError(error);
            });
            return;
        }
        if (!selector) {
            this.showProductionError(this.createRoomReadinessError('LOBBY_CREATE_ROOM_SELECTOR_UNAVAILABLE'));
            return;
        }
        void selector.open().catch((error: unknown) => this.showProductionError(error));
    }

    private createRoomReadinessError(code: string, cause?: unknown): Error & { readonly code: string; readonly cause?: unknown } {
        const error = new Error(code) as Error & { readonly code: string; readonly cause?: unknown };
        Object.defineProperty(error, 'code', { value: code, enumerable: true });
        if (cause !== undefined) Object.defineProperty(error, 'cause', { value: cause, enumerable: false });
        return error;
    }

    private openFeedback(): void {
        this.runMainAction('Feedback', () => this.productionBridge?.feedback.open());
    }

    private showProductionError(error: unknown): void {
        const record = error && typeof error === 'object' ? error as { message?: unknown; code?: unknown } : {};
        const message = String(record.message ?? record.code ?? error ?? '服务暂不可用，请稍后重试');
        console.error('[LobbyScreenController]', message, error);
        if (this.disposed || !this.forms?.isAlive()) return;
        void this.forms?.show('UIMessage_Drift', null, null, message);
    }

    private applyUserChanged(root: Node, top: LobbyTopBarController, body: unknown): void {
        if (!body || typeof body !== 'object') return;
        const packet = body as Record<string, unknown>;
        const property = String(packet.Property ?? packet.property ?? '');
        const value = packet.Value ?? packet.value ?? packet[property];
        if (property === 'gold') {
            this.setLobbyLabel(root, 'Top', ['Balances', 'GoldBean', 'Value'], String(value ?? 0));
            top.setGold(Number(value ?? 0));
        }
        if (property === 'roomCard') {
            this.setLobbyLabel(root, 'Top', ['Balances', 'RoomCard', 'Value'], String(value ?? 0));
            top.setRoomCard(Number(value ?? 0));
        }
        if (property === 'name') this.setLobbyLabel(root, 'Top', ['User', 'UserName'], String(value ?? '').slice(0, 9));
        if (property === 'headimg') {
            const preferred = String(value ?? '').trim();
            if (preferred) this.role.headImageUrl = preferred;
            this.updateAvatar(root, this.role.headImageUrl);
        }
    }

    private updateAvatar(root: Node, url: string): void {
        const resolvedUrl = UserAvatarService.url(this.role.playerId, url);
        if (!resolvedUrl || resolvedUrl === this.avatarUrl) return;
        this.avatarUrl = resolvedUrl;
        const epoch = this.lifecycleEpoch;
        // Resolve the actual Sprite inside the saved AvatarMask hierarchy.
        const sprite = this.lobbyNode(root, 'Top', 'User', 'AvatarMask', 'Avatar').getComponent(Sprite);
        void UserAvatarService.frame(this.role.playerId, url).then((frame) => {
            if (!sprite?.node.isValid || !this.isActiveEpoch(epoch) || this.avatarUrl !== resolvedUrl) return;
            sprite.spriteFrame = frame;
        }).catch(() => undefined);
    }

    private async confirmAccountLogout(): Promise<void> {
        const form = await this.forms?.show(
            'UIMessage',
            'UIMoreQieHuanZhangHao',
            [],
            '确定要切换账号吗？',
            '切换账号',
            '退出游戏',
        );
        if (!form) return;
        this.setSystemMessage(form, '确定要切换账号吗？');
        // The unified Message template promotes the selected template's
        // controls to its root; older standalone prefabs kept image01.
        const sure = form.find('btnSure') ?? form.find('image01/btnSure');
        const cancel = form.find('btnCancel') ?? form.find('image01/btnCancel');
        let handled = false;
        const confirm = (): void => {
            if (handled) return;
            handled = true;
            this.forms?.close('UIMessage');
            this.requestAccountLogout();
        };
        const exit = (): void => {
            if (handled) return;
            handled = true;
            this.forms?.close('UIMessage');
            game.end();
        };
        sure?.once(Button.EventType.CLICK, confirm);
        cancel?.once(Button.EventType.CLICK, exit);
        const deferPointerAction = (action: () => void) => (event: EventTouch): void => {
            if (handled) return;
            event.propagationStopped = true;
            event.propagationImmediateStopped = true;
            globalThis.setTimeout(action, 0);
        };
        sure?.once(Node.EventType.TOUCH_END, deferPointerAction(confirm));
        cancel?.once(Node.EventType.TOUCH_END, deferPointerAction(exit));
    }

    private requestAccountLogout(): void {
        this.clearRoomRecoveryIntent();
        this.resetRuntime();
    }

    private safeShowForm(formPath: string, ...args: unknown[]): void {
        const epoch = this.lifecycleEpoch;
        void (async () => {
            if (!this.isActiveEpoch(epoch)) return;
            try {
                const normalizedFormPath = this.formAlias[formPath] ?? formPath;
                if (normalizedFormPath !== formPath) {
                    if (!this.isActiveEpoch(epoch)) return;
                    await this.forms?.show(normalizedFormPath, ...args);
                    return;
                }
                await this.forms?.show(formPath, ...args);
            } catch {
                if (!this.isActiveEpoch(epoch)) return;
                const alias = this.formAlias[formPath];
                if (alias && alias !== formPath) {
                    await this.forms?.show(alias, ...args);
                    return;
                }
                await this.forms?.show('UIMessage_Drift', null, null, `未迁移界面: ${formPath}`);
            }
        })();
    }

    private toggleMorePanel(root: Node): void {
        const epoch = this.lifecycleEpoch;
        const target = this.lobbyNode(root, 'Bottom', 'MoreMenu');
        if (!this.isActiveEpoch(epoch)) return;
        if (target) target.active = !target.active;
    }

    private onNode(node: Node, event: string, listener: (body: unknown) => void): void {
        const epoch = this.lifecycleEpoch;
        const wrapped = (body: unknown): void => {
            if (!this.isActiveEpoch(epoch)) return;
            listener(body);
        };
        node.on(event, wrapped);
        this.nodeDisposers.push(this.createNodeDisposer(node, event, wrapped));
    }

    private createNodeDisposer(node: Node, event: string, callback: (...args: any[]) => void, target?: unknown, useCapture = false): () => void {
        let disposed = false;
        return (): void => {
            if (disposed) return;
            disposed = true;
            const eventProcessor = (node as unknown as { _eventProcessor?: unknown })._eventProcessor;
            if (!node.isValid || !eventProcessor) return;
            if (target === undefined) node.off(event, callback);
            else node.off(event, callback, target, useCapture);
        };
    }

    private applyLegacyRuntimeVisibility(root: Node): void {
        // LobbyMain.prefab 只保存设计器默认状态；UILobbyMain.OnShow 会在运行时
        // 打开大厅入口。3.8 迁移后必须显式恢复，否则这些按钮永远保持隐藏。
        // `Bottom` itself is also disabled in the serialized prefab. Enabling
        // only its descendants has no visible effect in Creator 3, so restore
        // the bar first while keeping MoreMenu/Actions (the expanded More
        // panel) under its original toggle lifecycle.
        this.lobbyNode(root, 'Bottom').active = true;
        // Use the saved prefab hierarchy: some entries now have a container
        // and an interactive child with the same name.
        const visibleNodePaths: ReadonlyArray<readonly [LobbyRegionName, ...string[]]> = [
            ['Top', 'Balances'],
            ['Right', 'ClubList'], ['Right', 'CreateRoom'], ['Right', 'JoinRoom'],
            ['Bottom', 'Navigation', 'More'],
            ['Bottom', 'Navigation', 'Settings'],
            ['Bottom', 'MoreMenu', 'Report'], ['Bottom', 'MoreMenu', 'Help'],
            ['Bottom', 'MoreMenu', 'Feedback'], ['Bottom', 'MoreMenu', 'Bind'],
            ['Bottom', 'Navigation', 'Notice'],
            ['Left', 'GiftRoomCard'],
            ['Bottom', 'MoreMenu', 'BindPromotion'],
            ['Left', 'Support'], ['Bottom', 'MoreMenu', 'CheckIn'],
            ['Bottom', 'Navigation', 'Records'], ['Bottom', 'Navigation', 'Share'],
            ['Bottom', 'Shop'], ['Top', 'Logout'],
            ['Top', 'User', 'AvatarMask', 'Avatar'],
        ];
        for (const [region, ...path] of visibleNodePaths) this.lobbyNode(root, region, ...path).active = true;
        // The serialized legacy button remains in LobbyMain for layout stability,
        // but its retired identity form must never expose a dead entry.
        this.lobbyNode(root, 'Bottom', 'MoreMenu', 'VerifyIdentity').active = false;
        // Production-only controls are added after the serialized 2.2 lobby is
        // instantiated. Do not let the temporary matchmaking entry cover the
        // user's authoritative Records placement; its event API remains mounted
        // for layouts that provide a dedicated entry.
        const records = this.findDescendant(root, 'Records');
        const matchmaking = this.findDescendant(root, 'btn_matchmaking');
        const recordsBounds = records?.getComponent(UITransform)?.getBoundingBoxToWorld();
        const matchmakingBounds = matchmaking?.getComponent(UITransform)?.getBoundingBoxToWorld();
        if (matchmaking && recordsBounds && matchmakingBounds) {
            const overlaps = recordsBounds.x < matchmakingBounds.x + matchmakingBounds.width
                && recordsBounds.x + recordsBounds.width > matchmakingBounds.x
                && recordsBounds.y < matchmakingBounds.y + matchmakingBounds.height
                && recordsBounds.y + recordsBounds.height > matchmakingBounds.y;
            if (overlaps) matchmaking.active = false;
        }
    }

    private findDescendant(root: Node, name: string): Node | null {
        if (root.name === name) return root;
        for (const child of root.children) {
            const result = this.findDescendant(child, name);
            if (result) return result;
        }
        return null;
    }

    private handleUploadImgTest(): void {
        const config = (globalThis as Record<string, unknown>).app;
        const uploadImgURL = this.readUploadImgUrl(config);
        legacyPlatformBridge.callNative('openPhotoAlbum', [
            { Name: 'uploadImgURL', Value: uploadImgURL ?? '' },
        ]);
        void this.forms?.show('UIMessage_Drift', null, null,
            `btn_uploadImg_test 暂未接入原生桥接${uploadImgURL ? '' : ' (缺失 uploadImgURL)'}`);
    }

    private readUploadImgUrl(config: unknown): string | null {
        if (!config || typeof config !== 'object') return null;
        const candidates = [
            (config as Record<string, unknown>).uploadImgURL,
            (config as Record<string, unknown>).UploadImgURL,
            (config as Record<string, unknown>).url,
        ];
        for (const candidate of candidates) {
            if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
        }
        return null;
    }

    private setLabel(root: Node, path: string, text: string): void {
        const label = this.find(root, path)?.getComponent(Label);
        if (label) label.string = text;
    }

    private setLobbyLabel(root: Node, region: LobbyRegionName, path: readonly string[], text: string): void {
        const node = this.lobbyNode(root, region, ...path);
        const label = node.getComponent(Label);
        if (!label) throw new Error(`大厅语义节点缺少 Label: ${region}/${path.join('/')}`);
        label.string = text;
    }

    private lobbyNode(root: Node, region: LobbyRegionName, ...path: string[]): Node {
        let current: Node | null = root.getChildByName(region);
        if (!current) throw new Error(`大厅缺少方向容器: ${region}`);
        for (const part of path) {
            const child: Node | null = current.getChildByName(part);
            if (!child) throw new Error(`大厅缺少语义节点: ${region}/${path.join('/')}`);
            current = child;
        }
        return current as Node;
    }

    private find(root: Node, path: string): Node | null {
        let current: Node | null = root;
        for (const part of path.split('/')) current = current?.getChildByName(part) ?? null;
        return current;
    }

    private findAll(root: Node, predicate: (node: Node) => boolean): Node[] {
        const result: Node[] = [];
        const visit = (node: Node): void => {
            if (predicate(node)) result.push(node);
            for (const child of node.children) visit(child);
        };
        visit(root);
        return result;
    }
}
