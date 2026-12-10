import { Button, Director, EventMouse, EventTouch, Label, Layout, Node, Toggle, UITransform, Vec2, director, game, instantiate, view } from 'cc';
import type { LegacyForm, LegacyFormManager } from '../../../Common/Code/Runtime/ui/LegacyFormManager';
import type { LobbyTopBarController } from '../../../Lobby/Code/LobbyTopBarController';
import {
    HallCatalogGame,
    HallPlayFilter,
    HallRoomConfiguration,
    type HallRoomRuleField,
    type HallRoomBaseScoreInput,
    HallRoomGateway,
    createRoomRuleFields,
    normalizeCreateRoomRules,
} from '../../../Lobby/Code/HallRoomGateway';
import { CreateRoomRulePresenter } from './CreateRoomRulePresenter';
import { jointDebuggingSelected, withJointDebuggingField, xmlRoomCardQuote } from './XmlRoomRuleGroups';
import {
    BrowserKeyValueStorage,
    ScopedPreferenceStore,
    type KeyValueStorage,
    type ScopedPreferenceIdentity,
} from '../../../Common/Code/Runtime/core/Storage';
import {
    DEFAULT_GAME_VISIBILITY, distinctPublishedGames, gamesInPublishedRegion, isGameVisible,
    migrateGameVisibility, readGameVisibility, withGameVisibility, type GameVisibility,
} from './PlaySelectorGameVisibility';
import { ProductionApiError } from '../../../Common/Code/Runtime/Activity/ProductionApiClient';
import { presentationTransition } from '../../../Common/Code/Runtime/ui/PresentationTransitionCoordinator';
import { NumKeyHandle, NumKeyService } from '../../../Common/Code/Runtime/ui/NumKeyService';
import { hostRouteStore } from '../../../Common/Code/Runtime/navigation/HostRouteStore';

interface ClubContext { clubId?: number; unionId?: number; gameIndex?: number; cfgData?: Record<string, unknown> | null; enableGameType?: string; templateRoomMode?: boolean; roomFeeMode?: 'union' | 'club'; onTemplateSaved?: (room?: unknown) => void | Promise<void>; }
/** Optional in-place navigation from the Club management popup. No room is created here. */
export interface ClubRuleEditorHandoff {
    readonly isSourceCurrent: () => boolean;
    readonly commitSource: () => boolean;
    readonly abandon: () => void;
}
type StagedClubRuleEditor = { readonly form: LegacyForm; readonly handoff: ClubRuleEditorHandoff; readonly hostWasActive: boolean };
const FORM_PATH = 'UICreateRoom';
const RULES_PATH = 'Create/Rules';
const CLOSE_BUTTON_PATH = 'Create/Btn/Btn_Close';
const CREATE_BUTTON_PATH = 'Create/Btn/Btn_Create';
const NEXT_BUTTON_PATH = 'Create/Btn/Btn_Next';
const RESET_BUTTON_PATH = 'Create/Btn/Btn_Reset';
const BASE_SCORE_BUTTON_PATH = 'Create/Btn/Ante/Btn_BaseScore';
const BASE_SCORE_LABEL_PATH = 'Create/Btn/Ante/Btn_BaseScore/Label';
const GAME_LIST_TEMPLATE_PATH = 'Create/GamePlay/GameList/ScrollView/Viewport/Btn_Game';
const GAME_LIST_CONTENT_PATH = 'Create/GamePlay/GameList/ScrollView/Viewport/Content';
const ADD_GAME_PATH = 'AddGame';
const ADD_GAME_CLOSE_PATH = 'AddGame/Btn_Close';
const ADD_GAME_REGION_TEMPLATE_PATH = 'AddGame/Region/RegionList/ScrollView/Viewport/Btn_Game';
const ADD_GAME_REGION_CONTENT_PATH = 'AddGame/Region/RegionList/ScrollView/Viewport/Content';
const ADD_GAME_TEMPLATE_PATH = 'AddGame/GameGrid/TemplateRoot/GameItem';
const ADD_GAME_CONTENT_PATH = 'AddGame/GameGrid/ScrollView/Viewport/Content';

/** 创建房间只编排“权威目录 -> 权威 Schema -> 权威建房”，规则视图由独立 Presenter 管理。 */
export class PlaySelectorController {
    private form: LegacyForm | null = null;
    private stagedClubEditor: StagedClubRuleEditor | null = null;
    private selectedGame: HallCatalogGame | null = null;
    private presenter: CreateRoomRulePresenter | null = null;
    private club: ClubContext | null = null;
    private allowedGameKeys = new Set<string>();
    private submitting = false;
    private feedbackTimer: ReturnType<typeof setTimeout> | null = null;
    private schemaRefreshTimer: ReturnType<typeof setTimeout> | null = null;
    private activeSchemaHash = '';
    private activeConfiguration: HallRoomConfiguration | null = null;
    private rulesReady = false;
    private generation = 0;
    private selectionGeneration = 0;
    private disposed = false;
    private readonly gameItems: Node[] = [];
    private readonly gameItemDisposers: Array<() => void> = [];
    private readonly addGameRegionItems: Node[] = [];
    private readonly addGameItems: Node[] = [];
    private readonly addGameRegionDisposers: Array<() => void> = [];
    private readonly addGameGridDisposers: Array<() => void> = [];
    private readonly disposers: Array<() => void> = [];
    private currentDisposerGroup: Array<() => void> | null = null;
    private catalogGames: HallCatalogGame[] = [];
    private regionFilters: HallPlayFilter[] = [];
    private selectedRegionCode = 'ALL';
    private addGameGeneration = 0;
    private catalogLoadGeneration = 0;
    private gameVisibility: GameVisibility = DEFAULT_GAME_VISIBILITY;
    private unsavedGameVisibility: GameVisibility | null = null;
    private entryGameId = 0;
    private reportedUnavailableGames = '';
    private preferenceIdentity: ScopedPreferenceIdentity | null = null;
    private baseScore = 1;
    private baseScoreDraft = '';
    private numKey: NumKeyHandle | null = null;
    private readonly numKeyService = new NumKeyService();
    public constructor(private readonly forms: LegacyFormManager, private readonly host: Node,
        private readonly top: LobbyTopBarController, private readonly gateway: HallRoomGateway,
        private readonly onCreated: (packet: Record<string, unknown>) => Promise<void>,
        private readonly message: (text: string) => void, private readonly accountId: string,
        private readonly hasRuntimeForGame: (game: HallCatalogGame) => boolean,
        private readonly preferences = new ScopedPreferenceStore(),
        private readonly recentGameStorage: KeyValueStorage = new BrowserKeyValueStorage()) {}
    public async install(): Promise<void> {
        this.disposed = false;
        this.forms.register(FORM_PATH, { zOrder: 12, modal: false, lifecycle: {
            onCreate: form => this.bind(form),
            onShow: (form, serverPack, gameName, clubData, presentation) => {
                this.stagedClubEditor?.handoff.abandon();
                this.form = form;
                const handoff = presentation as ClubRuleEditorHandoff | undefined;
                const staged = handoff ? { form, handoff, hostWasActive: this.host.active } : null;
                this.stagedClubEditor = staged;
                if (staged) form.node.active = false;
                else this.host.active = false;
                const incoming = (clubData as ClubContext | null) ?? null;
                if (incoming?.templateRoomMode === true && Number(incoming.clubId ?? 0) <= 0) {
                    const route = hostRouteStore.load(this.accountId);
                    this.club = route?.name === 'club'
                        ? { ...incoming, clubId: route.clubId }
                        : incoming;
                } else this.club = incoming;
                this.allowedGameKeys = this.readAllowedGames(serverPack);
                const addGame = form.find(ADD_GAME_PATH); if (addGame) addGame.active = false;
                const create = form.find('Create'); if (create) create.active = true;
                this.rulesReady = false; this.setCreateButtonBusy(false);
                this.renderBaseScore();
                const loaded = staged && !staged.handoff.isSourceCurrent()
                    ? Promise.resolve(false) : this.load(String(gameName ?? ''));
                if (staged) void loaded.then(ready => this.finishClubRuleEditorPresentation(staged, ready));
            },
            onClose: form => {
                const staged = this.stagedClubEditor?.form === form ? this.stagedClubEditor : null;
                this.stagedClubEditor = null;
                staged?.handoff.abandon();
                this.host.active = staged?.hostWasActive ?? true;
                this.reset();
            },
            onDestroy: () => this.destroy(),
        }});
    }
    public open(gameName = '', serverPack: unknown = null, clubData: ClubContext | null = null): Promise<unknown> {
        console.info('[CreateRoomSelector]', {
            action: 'OPEN', gameName, disposed: this.disposed,
            formCached: Boolean(this.forms.get(FORM_PATH)?.node.isValid),
        });
        return this.forms.show(FORM_PATH, serverPack, gameName, clubData);
    }
    public destroy(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.stagedClubEditor?.handoff.abandon();
        this.stagedClubEditor = null;
        this.generation += 1;
        if (this.feedbackTimer !== null) clearTimeout(this.feedbackTimer);
        if (this.schemaRefreshTimer !== null) clearTimeout(this.schemaRefreshTimer);
        this.feedbackTimer = null;
        this.schemaRefreshTimer = null;
        this.numKey?.dispose(); this.numKey = null;
        for (const dispose of this.gameItemDisposers.splice(0)) dispose();
        this.clearAddGameItems();
        for (const dispose of this.disposers.splice(0)) dispose();
        this.presenter?.destroy(); this.presenter = null; this.form = null;
    }
    private bind(form: LegacyForm): void {
        this.form = form;
        this.presenter = new CreateRoomRulePresenter(this.requireNode(form, RULES_PATH));
        this.presenter.onChange = values => this.renderXmlRoomCardCost(values);
        this.onClick(this.requireNode(form, CLOSE_BUTTON_PATH), () => this.forms.close(FORM_PATH));
        this.onClick(this.requireNode(form, CREATE_BUTTON_PATH), () => { void this.submit(); }, form.node.scene ?? form.node);
        this.onClick(this.requireNode(form, NEXT_BUTTON_PATH), () => { void this.openRoomFeeSettings(); }, form.node.scene ?? form.node);
        this.onClick(this.requireNode(form, RESET_BUTTON_PATH), () => {
            this.presenter?.reset();
            const input = this.chengduBaseScoreInput();
            if (input) { this.baseScore = input.defaultValue; this.renderBaseScore(); }
        });
        this.onClick(this.requireNode(form, BASE_SCORE_BUTTON_PATH), () => { void this.openBaseScoreNumKey(); });
        this.onClick(this.requireNode(form, 'Create/GamePlay/Btn_AddSubtractGame'), () => { void this.openAddGame(); });
        this.onClick(this.requireNode(form, ADD_GAME_CLOSE_PATH), () => this.closeAddGame());
        this.renderBaseScore();
        const addGame = this.requireNode(form, ADD_GAME_PATH); addGame.active = false;
    }
    private finishClubRuleEditorPresentation(staged: StagedClubRuleEditor, ready: boolean): void {
        if (this.stagedClubEditor !== staged || this.disposed || !this.forms.isAlive()
            || this.form !== staged.form || !staged.form.isShown()) return;
        if (!ready || !staged.form.node.isValid || !staged.handoff.isSourceCurrent()) {
            this.forms.close(FORM_PATH);
            return;
        }
        // Both node changes happen before the next draw; there is no painted
        // frame containing a blank editor, generic cover, or reappearing lobby.
        staged.form.node.active = true;
        this.host.active = false;
        if (!staged.handoff.commitSource()) {
            this.forms.close(FORM_PATH);
            return;
        }
        console.info('[ClubRuleEditorPresentation]', { stage: 'RULES_READY_SWAP' });
    }

    private async load(preselect: string): Promise<boolean> {
        const loadGeneration = ++this.catalogLoadGeneration;
        this.setStatus('正在读取可创建玩法...');
        try {
            const catalog = await this.gateway.catalog('ALL');
            if (this.disposed || loadGeneration !== this.catalogLoadGeneration
                || (this.stagedClubEditor && !this.stagedClubEditor.handoff.isSourceCurrent())) return false;
            const published = distinctPublishedGames(catalog);
            if (!published.length) throw new Error('服务端尚未发布可创建玩法');
            // Intersect the published rows with the live registry, not a generated
            // family map, before applying the entry's own permissions/scope.
            const eligible = published.filter(game => Boolean(game.displayName?.trim()) && this.hasRuntimeForGame(game));
            const unavailable = published.filter(game => !eligible.includes(game));
            const unavailableKey = unavailable.map(game => `${game.gameId}:${game.playVersion}`).join(',');
            if (unavailableKey && unavailableKey !== this.reportedUnavailableGames) {
                console.warn('[CreateRoomCatalog] published games missing a compatible client runtime or display name',
                    unavailable.map(({ gameId, gameCode, playVersion }) => ({ gameId, gameCode, playVersion })));
            }
            this.reportedUnavailableGames = unavailableKey;
            if (!eligible.length) throw new Error('服务端已发布玩法，但当前客户端没有可用入口');
            const games = eligible.filter(game => !this.allowedGameKeys.size || this.allowedGameKeys.has(String(game.gameId))
                || this.allowedGameKeys.has(game.gameCode.toUpperCase()));
            const recentGameCode = this.loadRecentGameCode();
            const orderedGames = this.prioritizeRecentGame(games, recentGameCode);
            // An explicit entry can open its authorized game even if the user
            // hid it in the general list; this does not alter saved preferences.
            const requested = this.findGame(orderedGames, preselect);
            const preselectKey = preselect.trim().toLowerCase();
            // The existing lobby "创建跑得快" shortcut passes a category hint
            // (`pdk`), not a published gameCode. Keep its established fallback.
            if (preselectKey && preselectKey !== 'pdk' && !requested) {
                throw new Error('指定玩法当前不可创建，请检查服务端目录和客户端版本');
            }
            if (!orderedGames.length) throw new Error('当前入口没有可创建玩法');
            // Editing an existing Club template passes a single allowed game and
            // no preselect; its editor must work even if that game is hidden in the general list.
            const explicit = requested ?? (this.club?.templateRoomMode && this.allowedGameKeys.size === 1
                && orderedGames.length === 1 ? orderedGames[0] : undefined);
            this.catalogGames = orderedGames;
            this.entryGameId = Number(explicit?.gameId ?? 0);
            this.gameVisibility = this.loadGameVisibility(eligible.map(game => Number(game.gameId)));
            const visible = this.visibleGames();
            const initial = explicit ?? this.findGame(orderedGames, recentGameCode)
                ?? orderedGames.find(game => game.gameCode === 'chengdu2004') ?? orderedGames[0];
            const selected = visible.includes(initial) ? initial : visible[0];
            this.renderGames(visible, selected);
            if (selected) await this.selectGame(selected);
            else this.clearFavoriteSelection();
            // A deliberately empty favorites list is also a complete screen;
            // keep its existing Add/Subtract action available.
            return loadGeneration === this.catalogLoadGeneration && (!selected || this.rulesReady);
        } catch (error: unknown) {
            if (!this.disposed && loadGeneration === this.catalogLoadGeneration) this.fail(error, '获取可创建玩法失败，请重试');
            return false;
        }
    }
    private async selectGame(game: HallCatalogGame): Promise<void> {
        if (this.schemaRefreshTimer !== null) clearTimeout(this.schemaRefreshTimer);
        this.schemaRefreshTimer = null; this.activeSchemaHash = ''; this.activeConfiguration = null;
        const selectionGeneration = ++this.selectionGeneration;
        this.numKey?.dispose(); this.numKey = null; this.baseScoreDraft = '';
        this.renderBaseScore();
        this.selectedGame = game; this.rulesReady = false; this.setCreateButtonBusy(false);
        for (const item of this.gameItems) {
            const selected = item.name === `Game_${game.gameId}`;
            const checked = item.getChildByName('Icon_Selected'); if (checked) checked.active = selected;
            const hot = item.getChildByName('Icon_Hot'); if (hot) hot.active = selected;
        }
        this.setStatus('正在读取房间规则...');
        console.info('[CreateRoomSelector]', {
            action: 'CONFIG_REQUEST', gameCode: game.gameCode, gameId: Number(game.gameId),
            playVersion: game.playVersion, selectionGeneration,
        });
        try {
            // The workbook watcher publishes a new immutable schema under the same
            // gameId/playVersion.  A normal metadata cache hit would hide that sourceHash
            // for up to one minute, so the one-second schema poll must explicitly bypass
            // the cache while the create-room panel is open.
            const configuration = await this.gateway.configuration(game, { refresh: true });
            if (this.disposed || selectionGeneration !== this.selectionGeneration) return;
            const publishedFields = Array.isArray(configuration.ui?.fields) ? configuration.ui.fields : [];
            console.info('[CreateRoomSelector]', {
                action: 'CONFIG_RESPONSE', gameCode: game.gameCode, gameId: Number(game.gameId),
                playVersion: game.playVersion, selectionGeneration, fieldCount: publishedFields.length,
                schemaHash: String(configuration.ui?.roomRuleSourceHash ?? ''),
            });
            if (!publishedFields.length) throw new Error('该玩法尚未发布创建房间规则');
            const fields = withJointDebuggingField(game.gameId, createRoomRuleFields(game.gameCode, publishedFields, configuration.ui?.configurationSource), configuration);
            const schemaHash = String(configuration.ui?.roomRuleSourceHash ?? '');
            this.activeSchemaHash = schemaHash;
            this.activeConfiguration = configuration;
            this.preferenceIdentity = { accountId: this.accountId, gameId: Number(game.gameId),
                playVersion: game.playVersion, schemaHash, selectionFormat: configuration.ui.xmlGroupFormat ? 'XML_GROUP_INDEX_V1' : undefined };
            const savedRules = this.preferences.load(this.preferenceIdentity);
            this.applyRuleSchema(fields, savedRules, game);
            this.rulesReady = true; this.setCreateButtonBusy(false);
            this.scheduleSchemaRefresh(game, selectionGeneration);
            this.setStatus(`${this.visibleGameName(game)} · ${game.playVersion}`);
        } catch (error: unknown) {
            if (this.disposed || selectionGeneration !== this.selectionGeneration) return;
            const production = error instanceof ProductionApiError ? error : null;
            console.error('[CreateRoomSelector]', {
                action: 'CONFIG_FAILED', gameCode: game.gameCode, gameId: Number(game.gameId),
                playVersion: game.playVersion, selectionGeneration,
                name: error instanceof Error ? error.name : typeof error,
                message: error instanceof Error ? error.message : String(error),
                code: production?.code ?? '', status: production?.status ?? 0,
                traceId: production?.traceId ?? '',
            });
            this.rulesReady = false; this.setCreateButtonBusy(false); this.presenter?.clear(); this.fail(error, '玩法规则加载失败');
        } finally {
            console.info('[CreateRoomSelector]', {
                action: 'CONFIG_FINALLY', gameCode: game.gameCode, gameId: Number(game.gameId),
                playVersion: game.playVersion, selectionGeneration,
                activeSelection: selectionGeneration === this.selectionGeneration,
                disposed: this.disposed, rulesReady: this.rulesReady,
            });
        }
    }
    private scheduleSchemaRefresh(game: HallCatalogGame, selectionGeneration: number): void {
        if (this.disposed || selectionGeneration !== this.selectionGeneration) return;
        this.schemaRefreshTimer = setTimeout(() => { void this.refreshSchema(game, selectionGeneration); }, 1000);
    }
    private async refreshSchema(game: HallCatalogGame, selectionGeneration: number): Promise<void> {
        try {
            const configuration = await this.gateway.configuration(game, { refresh: true });
            if (this.disposed || selectionGeneration !== this.selectionGeneration
                || Number(this.selectedGame?.gameId) !== Number(game.gameId)) return;
            const publishedFields = Array.isArray(configuration.ui?.fields) ? configuration.ui.fields : [];
            const fields = publishedFields.length ? withJointDebuggingField(game.gameId, createRoomRuleFields(game.gameCode, publishedFields, configuration.ui?.configurationSource), configuration) : [];
            const schemaHash = String(configuration.ui?.roomRuleSourceHash ?? '');
            const baseScoreInputChanged = JSON.stringify(configuration.ui?.baseScoreInput ?? null)
                !== JSON.stringify(this.activeConfiguration?.ui?.baseScoreInput ?? null);
            if (fields.length && schemaHash && (schemaHash !== this.activeSchemaHash || baseScoreInputChanged)) {
                this.activeSchemaHash = schemaHash;
                this.activeConfiguration = configuration;
                this.preferenceIdentity = { accountId: this.accountId, gameId: Number(game.gameId),
                    playVersion: game.playVersion, schemaHash, selectionFormat: configuration.ui.xmlGroupFormat ? 'XML_GROUP_INDEX_V1' : undefined };
                const savedRules = this.preferences.load(this.preferenceIdentity);
                this.applyRuleSchema(fields, savedRules, game);
                this.rulesReady = true; this.setCreateButtonBusy(false);
            }
            if (fields.length && schemaHash === this.activeSchemaHash) this.activeConfiguration = configuration;
        } catch {
        } finally {
            this.scheduleSchemaRefresh(game, selectionGeneration);
        }
    }
    private async submit(): Promise<void> {
        if (this.disposed || this.submitting) {
            return;
        }
        console.info('[CreateRoomSubmit] click', {
            gameCode: this.selectedGame?.gameCode ?? '',
            gameId: Number(this.selectedGame?.gameId ?? 0),
            rulesReady: this.rulesReady,
            formVisible: this.form?.isShown() === true,
        });
        if (!this.selectedGame || !this.presenter || !this.rulesReady) {
            this.message('房间规则尚未加载完成'); return;
        }
        const selectedGame = this.selectedGame;
        const validation = this.presenter.validate();
        if (!validation.ok) {
            this.showCreateFeedback(validation.message); return;
        }
        // 场景交接会销毁大厅 Presenter；成功记忆必须使用发请求前冻结的同一份规则，
        // 不能在 onCreated 返回后读取已清理的 UI 状态。
        if (this.isBaseScoreEditable() && !this.isValidBaseScore(this.baseScore)) {
            this.showCreateFeedback(this.baseScoreError());
            return;
        }
        const draftRules = this.roomDraftRules();
        const jointDebugging = jointDebuggingSelected(this.presenter.snapshot().jointDebugging);
        if (this.activeConfiguration?.ui.xmlGroupFormat && !xmlRoomCardQuote(this.activeConfiguration, draftRules)) {
            this.showCreateFeedback('当前人数和局数组合未配置房卡费用，请调整选择'); return;
        }
        let submittedRules: Record<string, unknown>;
        try {
            submittedRules = normalizeCreateRoomRules(selectedGame.gameCode, draftRules, this.activeConfiguration?.ui?.configurationSource);
        } catch (error: unknown) {
            this.showCreateFeedback(error instanceof Error ? error.message : '房间结束条件无效');
            return;
        }
        if (!Object.keys(submittedRules).length) {
            this.rulesReady = false; this.setCreateButtonBusy(false);
            this.message('房间规则尚未准备完成，请重新打开创建房间');
            return;
        }
        const preferenceIdentity = this.preferenceIdentity;
        const generation = this.generation;
        console.info('[CreateRoomSubmit] validated', {
            gameCode: selectedGame.gameCode,
            gameId: Number(selectedGame.gameId),
            playVersion: selectedGame.playVersion,
            scope: Number(this.club?.clubId ?? 0) > 0 ? 'CLUB' : 'PERSONAL',
            ruleKeys: Object.keys(submittedRules).sort(),
        });
        this.submitting = true; this.setCreateButtonBusy(true);
        const submittingForm = this.form;
        // 先抓取创建页已经绘制完成的最后一帧。真实创建节点会在本帧绘制后关闭，
        // 但大厅根节点保持隐藏，随后只允许房间首帧替换该画面。
        const transition = presentationTransition.begin({
            name: `create-room:${selectedGame.gameCode}`,
            message: '正在创建房间...',
            progress: 0.05,
            progressKind: 'STAGE',
            showAfterMs: 0,
            showDuringProgress: false,
            retainCurrentFrame: true,
            timeoutMs: 30_000,
        });
        let hidePending = true;
        let hideFallback: ReturnType<typeof globalThis.setTimeout> | null = null;
        const hideSubmittingForm = (): void => {
            if (!hidePending) return;
            hidePending = false;
            director.off(Director.EVENT_AFTER_DRAW, hideSubmittingForm);
            if (hideFallback !== null) globalThis.clearTimeout(hideFallback);
            hideFallback = null;
            if (submittingForm?.node.isValid) submittingForm.node.active = false;
        };
        director.once(Director.EVENT_AFTER_DRAW, hideSubmittingForm);
        hideFallback = globalThis.setTimeout(hideSubmittingForm, 50);
        try {
            const clubId = Number(this.club?.clubId ?? 0);
            const unionId = Number(this.club?.unionId ?? 0);
            const configurationRevision = this.activeConfiguration;
            if (!configurationRevision || String(configurationRevision.ui?.roomRuleSourceHash ?? '') !== this.activeSchemaHash) {
                throw new Error('房间规则版本尚未就绪，请等待规则刷新后重试');
            }
            const handoff = await this.gateway.create(selectedGame.gameCode, submittedRules, clubId > 0 ?
                { type: 'CLUB', clubId, templateCode: this.club?.gameIndex ? `template-${this.club.gameIndex}` : 'default' } :
                { type: 'PERSONAL' }, undefined, configurationRevision, jointDebugging);
            console.info('[CreateRoomSubmit] created', {
                gameCode: selectedGame.gameCode,
                gameId: Number(selectedGame.gameId),
                roomId: Number(handoff.roomId ?? 0),
                bundleName: String(handoff.bundleName ?? ''),
                sceneName: String(handoff.sceneName ?? ''),
            });
            // 服务端确认建房成功后立即保存；场景交接可能销毁大厅控制器，不能等进入
            // 房间后再写入。校验失败或 gateway.create 抛错时不会执行到这里。
            if (preferenceIdentity) this.preferences.save(preferenceIdentity, draftRules);
            this.saveRecentGameCode(selectedGame.gameCode);
            if (this.disposed || generation !== this.generation) {
                transition.cancel();
                return;
            }
            transition.update('房间已创建，正在加载房间资源...', 0.12, 'STAGE');
            // 服务端建房成功后关闭真实创建页；展示层仍只保留点击时的创建页末帧，
            // 由房间启动器直接以房间首帧替换，期间不暴露大厅。
            if (this.forms.isAlive()) this.forms.close(FORM_PATH);
            await this.onCreated({ ...handoff, gameId: selectedGame.gameId, gameName: selectedGame.gameCode,
                entryOrigin: clubId > 0 ? unionId > 0 ? 'UNION' : 'CLUB' : 'GAME_LOBBY',
                returnContext: clubId > 0 ? { clubId, unionId } : undefined,
                ...(clubId > 0 ? { clubId, unionId, fromClub: true } : {}) });
            console.info('[CreateRoomSubmit] entered', {
                gameCode: selectedGame.gameCode,
                roomId: Number(handoff.roomId ?? 0),
            });
            await transition.commitAfterPresentation();
            if (this.disposed || generation !== this.generation) return;
        } catch (error: unknown) {
            hidePending = false;
            director.off(Director.EVENT_AFTER_DRAW, hideSubmittingForm);
            if (hideFallback !== null) globalThis.clearTimeout(hideFallback);
            console.error('[CreateRoomSubmit] failed', {
                gameCode: selectedGame.gameCode,
                gameId: Number(selectedGame.gameId),
                error: error instanceof Error ? error.message : String(error),
            });
            transition.fail(error, () => { void this.submit(); });
            // 场景已经移交后旧大厅不再恢复；移交前失败则还原创建页供用户修正规则或重试。
            if (this.forms.isAlive() && submittingForm?.node.isValid) {
                submittingForm.node.active = true;
                this.fail(error, '创建房间失败，请重试');
            }
        }
        finally { this.submitting = false; this.setCreateButtonBusy(false); }
    }
    private onClick(node: Node | null, listener: () => void, captureRoot: Node | null = null,
        trackForController = true): (() => void) | undefined {
        if (!node) return; const button = node.getComponent(Button);
        if (!button) throw new Error(`创建房间预制体按钮组件缺失: ${node.name}`);
        let lastPointerAt = 0;
        const invokeOnce = (): void => {
            const currentForm = this.form;
            if (this.disposed || !currentForm?.isShown() || !currentForm.node.activeInHierarchy) {
                return;
            }
            // CreateButton 与 NextButton 共用同一布局位置。赛事模式只激活 NextButton，
            // 捕获层也必须遵守节点和按钮状态，否则一次真实点击会同时触发隐藏的创建按钮。
            if (!node.activeInHierarchy || !button.interactable) return;
            const now = Date.now();
            // Creator Web 在嵌套 ScrollView/遮罩下可能只派发原始指针结束事件；同时监听三种
            // 原生事件能保持鼠标与触屏一致。短守卫只合并同一次物理点击产生的重复事件，
            // 业务层仍由 submitting/requestId 提供真正的幂等保护。
            if (now - lastPointerAt < 250) return;
            lastPointerAt = now;
            listener();
        };
        node.on(Button.EventType.CLICK, invokeOnce, this);
        node.on(Node.EventType.TOUCH_END, invokeOnce, this);
        node.on(Node.EventType.MOUSE_UP, invokeOnce, this);
        const invokeWhenInside = (location: Vec2): void => {
            // Web 的 DOM click 晚于 Cocos TOUCH_END 到达。建房交接可能已经切换场景并销毁
            // 创建按钮，此时继续 getComponent 会进入引擎已释放的 _components 数组。
            // 这里按节点生命周期 fail-closed，既阻止迟到事件二次建房，也不掩盖协议数据错误。
            if (!node.isValid) return;
            const transform = node.getComponent(UITransform);
            if (transform?.getBoundingBoxToWorld().contains(location)) invokeOnce();
        };
        const captureTouch = (event: EventTouch): void => invokeWhenInside(event.getUILocation());
        const captureMouse = (event: EventMouse): void => invokeWhenInside(event.getUILocation());
        // 创建按钮位于可滚动遮罩的同级区域。浏览器命中透明遮罩时，按钮本身收不到
        // 冒泡事件；在场景根节点捕获并按按钮真实世界矩形判定，可避免修改用户 Prefab。
        captureRoot?.on(Node.EventType.TOUCH_END, captureTouch, this, true);
        captureRoot?.on(Node.EventType.MOUSE_UP, captureMouse, this, true);
        // DOM/Window 捕获只是提交按钮在 Creator 设备外壳下丢失原生事件时的定向补偿。
        // 普通按钮（尤其左侧动态玩法项）不得注册全局监听，否则模拟器缩放时 DOM 与
        // Cocos 坐标系的换算误差会把规则区点击判进玩法按钮热区。
        const canvas = captureRoot && typeof HTMLCanvasElement !== 'undefined' && game.canvas instanceof HTMLCanvasElement
            ? game.canvas : null;
        const captureDomClick = (event: MouseEvent): void => {
            if (!canvas) return;
            const bounds = canvas.getBoundingClientRect();
            if (bounds.width <= 0 || bounds.height <= 0) return;
            const viewport = view.getViewportRect();
            const scaleX = view.getScaleX();
            const scaleY = view.getScaleY();
            if (scaleX <= 0 || scaleY <= 0) return;
            invokeWhenInside(new Vec2(
                (event.clientX - bounds.left - viewport.x) / scaleX,
                (bounds.bottom - event.clientY - viewport.y) / scaleY,
            ));
        };
        // Creator Preview 外层会缩放 Canvas；个别浏览器下透明调试层会在 Cocos 事件系统
        // 之前截获底部指针。Web 仅在真实 Canvas 内按设计分辨率换算一次，不依赖任何
        // 预制体坐标常量；Native 仍完全走上面的 Cocos 原生事件。
        canvas?.addEventListener('click', captureDomClick, true);
        // Creator Preview 的设备外壳可能位于 Canvas 上方并截获最终 click，导致节点自身、
        // 场景捕获和 Canvas 监听均收不到事件。window 捕获阶段仍以真实 Canvas 边界过滤，
        // 因而只补偿 Preview/Web 的坐标链，不扩大按钮热区，也不改变 Native 行为。
        const captureWindowPointer = (event: MouseEvent): void => captureDomClick(event);
        if (canvas && typeof window !== 'undefined') {
            window.addEventListener('mouseup', captureWindowPointer, true);
            window.addEventListener('click', captureWindowPointer, true);
        }
        const dispose = (): void => {
            if (node.isValid && (node as unknown as { _eventProcessor?: unknown })._eventProcessor) {
                node.off(Button.EventType.CLICK, invokeOnce, this);
                node.off(Node.EventType.TOUCH_END, invokeOnce, this);
                node.off(Node.EventType.MOUSE_UP, invokeOnce, this);
            }
            if (captureRoot?.isValid && (captureRoot as unknown as { _eventProcessor?: unknown })._eventProcessor) {
                captureRoot.off(Node.EventType.TOUCH_END, captureTouch, this, true);
                captureRoot.off(Node.EventType.MOUSE_UP, captureMouse, this, true);
            }
            canvas?.removeEventListener('click', captureDomClick, true);
            if (canvas && typeof window !== 'undefined') {
                window.removeEventListener('mouseup', captureWindowPointer, true);
                window.removeEventListener('click', captureWindowPointer, true);
            }
        };
        if (trackForController) (this.currentDisposerGroup ?? this.disposers).push(dispose);
        return dispose;
    }
    private setCreateButtonBusy(busy: boolean): void {
        const form = this.form;
        if (!this.forms.isAlive() || !form || !form.node.isValid) return;
        const node = form.find(CREATE_BUTTON_PATH); const button = node?.getComponent(Button);
        if (button) button.interactable = this.rulesReady && !busy;
        this.setLabel(CREATE_BUTTON_PATH, busy ? '正在创建...' : this.rulesReady ? '创建房间' : '规则加载中...');
        this.updateSubmitButtons(busy);
    }
    private updateSubmitButtons(busy: boolean): void {
        const unionMode = this.club?.templateRoomMode === true;
        const create = this.form?.find(CREATE_BUTTON_PATH);
        const next = this.form?.find(NEXT_BUTTON_PATH);
        if (create) create.active = !unionMode;
        if (next) {
            next.active = unionMode;
            const button = next.getComponent(Button);
            if (button) button.interactable = this.rulesReady && !busy;
        }
    }
    private async openRoomFeeSettings(): Promise<void> {
        if (this.club?.templateRoomMode !== true) {
            this.message('当前不是俱乐部模板房创建流程');
            return;
        }
        if (!this.selectedGame || !this.presenter || !this.rulesReady) {
            this.message('房间规则尚未加载完成，请稍后再点下一步');
            return;
        }
        // 普通俱乐部没有赛事 unionId（合法值为 0），但仍使用同一套模板参数页。
        // clubId 才是两种保存流程共同且必须存在的上下文。
        if (Number(this.club.clubId ?? 0) <= 0) {
            this.message('俱乐部模板房上下文缺失，请返回俱乐部后重试');
            return;
        }
        if (this.club.roomFeeMode !== 'union' && this.club.roomFeeMode !== 'club') {
            this.message('房间配置入口身份缺失，请返回后重试');
            return;
        }
        const validation = this.presenter.validate();
        if (!validation.ok) { this.message(validation.message); return; }
        if (this.isBaseScoreEditable() && !this.isValidBaseScore(this.baseScore)) {
            this.message(this.baseScoreError()); return;
        }
        let rules: Record<string, unknown>;
        try {
            rules = normalizeCreateRoomRules(this.selectedGame.gameCode,
                this.roomDraftRules(),
                this.activeConfiguration?.ui?.configurationSource);
        } catch (error: unknown) {
            this.message(error instanceof Error ? error.message : '房间结束条件无效');
            return;
        }
        if (this.activeConfiguration?.ui.xmlGroupFormat === 'chess-groups-v1') {
            const quote = xmlRoomCardQuote(this.activeConfiguration, rules);
            if (!quote) { this.message('模板所选人数和局数没有有效的房卡配置'); return; }
            // These are Club display fields. Preserve the original XML choices
            // for Hall, which validates and derives the authoritative rules again.
            rules = { ...rules, playerNum: quote.players, setCount: quote.rounds };
        }
        await this.forms.show('ui/club/UnionRoomFee', { ...this.club, mode: this.club.roomFeeMode }, this.selectedGame.gameId, {
            ...rules,
            gameId: this.selectedGame.gameId,
            gameCode: this.selectedGame.gameCode,
            gameDisplayName: this.selectedGame.displayName,
            classificationName: this.selectedGame.classificationName,
            playVersion: this.selectedGame.playVersion,
        });
    }
    private showCreateFeedback(text: string): void {
        if (this.feedbackTimer !== null) clearTimeout(this.feedbackTimer);
        this.setLabel(CREATE_BUTTON_PATH, text);
        this.feedbackTimer = setTimeout(() => {
            this.feedbackTimer = null;
            if (!this.submitting) this.setLabel(CREATE_BUTTON_PATH, '创建房间');
        }, 1800);
    }
    private setStatus(text: string): void { if (text.includes('失败')) this.message(text); }
    private setLabel(path: string, text: string): void {
        const node = this.form?.find(path); const label = node?.getComponent(Label) ?? node?.getComponentInChildren(Label);
        if (label) label.string = text;
    }
    private fail(error: unknown, fallback: string): void {
        let text = error instanceof Error && error.message ? error.message : fallback;
        if (error instanceof ProductionApiError && error.code === 'HALL_ALREADY_IN_ANOTHER_ROOM') {
            const roomId = error.message.match(/\b(\d{6})\b/)?.[1];
            text = roomId ? `活动房间 ${roomId}，请先返回` : '已在其他活动房间，请先返回';
        }
        this.message(text);
    }
    private findGame(games: readonly HallCatalogGame[], value: string): HallCatalogGame | undefined {
        const expected = value.trim().toLowerCase();
        return expected ? games.find(game => game.gameCode.toLowerCase() === expected || game.displayName === value
            || String(game.gameId) === value) : undefined;
    }
    private prioritizeRecentGame(games: readonly HallCatalogGame[], recentGameCode: string): HallCatalogGame[] {
        const recent = this.findGame(games, recentGameCode);
        return recent ? [recent, ...games.filter(game => game !== recent)] : [...games];
    }
    private loadRecentGameCode(): string {
        return this.recentGameStorage.get(this.recentGameStorageKey())?.trim() ?? '';
    }
    private saveRecentGameCode(gameCode: string): void {
        const normalized = gameCode.trim();
        if (normalized) this.recentGameStorage.set(this.recentGameStorageKey(), normalized);
    }
    private recentGameStorageKey(): string {
        if (!/^[1-9]\d*$/.test(this.accountId)) throw new Error('最近创建玩法的账号作用域无效');
        return `lobby.recent-created-game.v1.${this.accountId}`;
    }
    private gameVisibilityStorageKey(version: 1 | 2): string {
        if (!/^[1-9]\d*$/.test(this.accountId)) throw new Error('玩法选择的账号作用域无效');
        return `lobby.favorite-game-ids.v${version}.${this.accountId}`;
    }
    private loadGameVisibility(eligibleIds: readonly number[]): GameVisibility {
        if (this.unsavedGameVisibility) return this.unsavedGameVisibility;
        try {
            const saved = readGameVisibility(this.recentGameStorage.get(this.gameVisibilityStorageKey(2)));
            if (saved) return saved;
            const migrated = migrateGameVisibility(this.recentGameStorage.get(this.gameVisibilityStorageKey(1)), eligibleIds);
            if (migrated) {
                this.saveGameVisibility(migrated);
                return migrated;
            }
        } catch { /* An unavailable browser store must not prevent opening the selector. */ }
        return DEFAULT_GAME_VISIBILITY;
    }
    private saveGameVisibility(visibility: GameVisibility): void {
        try {
            const key = this.gameVisibilityStorageKey(2);
            const serialized = JSON.stringify(visibility);
            this.recentGameStorage.set(key, serialized);
            if (this.recentGameStorage.get(key) !== serialized) throw new Error('本地存储不可用');
            this.unsavedGameVisibility = null;
        } catch {
            const firstFailure = this.unsavedGameVisibility === null;
            this.unsavedGameVisibility = visibility;
            if (firstFailure) this.message('本地存储不可用，玩法选择暂未保存');
        }
    }
    private visibleGames(): HallCatalogGame[] {
        return this.catalogGames.filter(game => Number(game.gameId) === this.entryGameId
            || isGameVisible(this.gameVisibility, Number(game.gameId)));
    }
    private hasCustomGameVisibility(): boolean {
        return !this.gameVisibility.defaultVisible || this.gameVisibility.overrides.length > 0;
    }
    private readAllowedGames(serverPack: unknown): Set<string> {
        if (!serverPack || typeof serverPack !== 'object') return new Set();
        const list = (serverPack as { gameList?: unknown[] }).gameList;
        return new Set((Array.isArray(list) ? list : []).flatMap((value) => {
            if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return [String(value)];
            if (typeof value !== 'string') return [];
            const key = value.trim();
            return key ? [/^\d+$/.test(key) ? key : key.toUpperCase()] : [];
        }));
    }
    private runtimeFamily(familyCode: string): string {
        const normalized = String(familyCode ?? '').trim().toLowerCase().replace(/_/g, '-');
        if (!normalized) return '';
        if (normalized.includes(':')) return normalized;
        const parts = normalized.split('-').filter(Boolean);
        if ((parts[0] === 'long' || parts[0] === 'word') && parts[1] === 'card') {
            return `${parts[0]}-card:${parts.slice(2).join('-')}`;
        }
        return `${parts[0]}:${parts.slice(1).join('-')}`;
    }
    private renderGames(games: readonly HallCatalogGame[], selected?: HallCatalogGame): void {
        for (const dispose of this.gameItemDisposers.splice(0)) dispose();
        for (const item of this.gameItems.splice(0)) if (item.isValid) item.destroy();
        const prototype = this.form?.find(GAME_LIST_TEMPLATE_PATH);
        const content = this.form?.find(GAME_LIST_CONTENT_PATH);
        if (!prototype || !content) throw new Error('创建房间玩法列表模板缺失');
        prototype.active = false;
        this.currentDisposerGroup = this.gameItemDisposers;
        try {
            for (const game of games) {
                const item = instantiate(prototype); item.name = `Game_${game.gameId}`; item.active = true;
                const label = item.getChildByName('Label')?.getComponent(Label);
                if (!label) throw new Error('创建房间玩法列表文字节点缺失');
                label.string = this.visibleGameName(game);
                const selectedNode = item.getChildByName('Icon_Selected');
                if (selectedNode) selectedNode.active = game.gameId === selected?.gameId;
                const hotNode = item.getChildByName('Icon_Hot');
                if (hotNode) hotNode.active = game.gameId === selected?.gameId;
                this.onClick(item, () => { void this.selectGame(game); });
                content.addChild(item); this.gameItems.push(item);
            }
        } finally { this.currentDisposerGroup = null; }
        // Cloned entries must have their serialized Layout positions committed before the
        // first pointer event. Otherwise labels render in rows while every Button still
        // shares the prototype hit rectangle and the first game captures all clicks.
        content.getComponent(Layout)?.updateLayout();
    }
    private async openAddGame(): Promise<void> {
        const form = this.form;
        if (!form?.isShown() || !form.node.isValid) return;
        const panel = this.requireNode(form, ADD_GAME_PATH);
        this.requireNode(form, 'Create').active = false;
        panel.active = true;
        this.clearAddGameItems();
        this.selectedRegionCode = 'ALL';
        const generation = ++this.addGameGeneration;
        try {
            this.regionFilters = await this.gateway.filters();
            if (!form.isShown() || !panel.isValid || generation !== this.addGameGeneration) return;
            if (!this.regionFilters.some(filter => filter.regionType === 'ALL' || filter.regionCode.toUpperCase() === 'ALL')) {
                this.regionFilters = [{ regionCode: 'ALL', regionType: 'ALL', displayName: '全部', depth: 0 }, ...this.regionFilters];
            }
            this.renderAddGameRegions();
            await this.renderAddGameItems();
        } catch (error: unknown) {
            panel.active = false;
            this.requireNode(form, 'Create').active = true;
            this.fail(error, '读取玩法地区失败，请重试');
        }
    }
    private closeAddGame(): void {
        this.addGameGeneration += 1;
        const panel = this.form?.find(ADD_GAME_PATH);
        if (panel) panel.active = false;
        this.clearAddGameItems();
        // Restore after the physical release has finished, so the overlapping
        // create-page return button cannot consume this same mouse/touch up.
        const form = this.form;
        setTimeout(() => {
            if (this.disposed || this.form !== form || !form?.isShown() || panel?.active) return;
            const create = form.find('Create'); if (create?.isValid) create.active = true;
        }, 0);
    }
    private clearAddGameItems(): void {
        for (const dispose of this.addGameRegionDisposers.splice(0)) dispose();
        for (const dispose of this.addGameGridDisposers.splice(0)) dispose();
        for (const item of this.addGameRegionItems.splice(0)) if (item.isValid) item.destroy();
        for (const item of this.addGameItems.splice(0)) if (item.isValid) item.destroy();
    }
    private renderAddGameRegions(): void {
        const form = this.form;
        const prototype = form?.find(ADD_GAME_REGION_TEMPLATE_PATH);
        const content = form?.find(ADD_GAME_REGION_CONTENT_PATH);
        if (!prototype || !content) throw new Error('新增玩法地区列表模板缺失');
        for (const dispose of this.addGameRegionDisposers.splice(0)) dispose();
        for (const item of this.addGameRegionItems.splice(0)) if (item.isValid) item.destroy();
        prototype.active = false;
        if (this.hasCustomGameVisibility()) {
            const reset = instantiate(prototype); reset.name = 'RestoreDefaultGames'; reset.active = true;
            const label = reset.getChildByName('Label')?.getComponent(Label);
            if (!label) throw new Error('新增玩法地区列表文字节点缺失');
            label.string = '恢复默认';
            const selected = reset.getChildByName('Icon_Selected'); if (selected) selected.active = false;
            const dispose = this.onClick(reset, () => {
                this.gameVisibility = DEFAULT_GAME_VISIBILITY;
                this.saveGameVisibility(this.gameVisibility);
                this.updateFavoriteGameList();
                this.renderAddGameRegions();
                void this.renderAddGameItems().catch((error: unknown) => this.fail(error, '读取地区玩法失败，请重试'));
            }, null, false);
            if (dispose) this.addGameRegionDisposers.push(dispose);
            content.addChild(reset); this.addGameRegionItems.push(reset);
        }
        for (const filter of this.regionFilters) {
            const item = instantiate(prototype); item.name = 'Region_' + filter.regionCode; item.active = true;
            const label = item.getChildByName('Label')?.getComponent(Label);
            if (!label) throw new Error('地区列表文字节点缺失: ' + filter.regionCode);
            label.string = filter.displayName;
            const selected = item.getChildByName('Icon_Selected');
            if (selected) selected.active = filter.regionCode.toUpperCase() === this.selectedRegionCode;
            const dispose = this.onClick(item, () => {
                this.selectedRegionCode = filter.regionCode.toUpperCase();
                for (const regionItem of this.addGameRegionItems) {
                    const icon = regionItem.getChildByName('Icon_Selected');
                    if (icon) icon.active = regionItem.name === 'Region_' + filter.regionCode;
                }
                void this.renderAddGameItems().catch((error: unknown) => this.fail(error, '读取地区玩法失败，请重试'));
            }, null, false);
            if (dispose) this.addGameRegionDisposers.push(dispose);
            content.addChild(item); this.addGameRegionItems.push(item);
        }
        content.getComponent(Layout)?.updateLayout(true);
    }
    private async renderAddGameItems(): Promise<void> {
        const form = this.form;
        const prototype = form?.find(ADD_GAME_TEMPLATE_PATH);
        const content = form?.find(ADD_GAME_CONTENT_PATH);
        if (!form || !prototype || !content) throw new Error('新增玩法网格模板缺失');
        for (const dispose of this.addGameGridDisposers.splice(0)) dispose();
        for (const item of this.addGameItems.splice(0)) if (item.isValid) item.destroy();
        prototype.active = false;
        const regionCode = this.selectedRegionCode.toUpperCase();
        const generation = this.addGameGeneration;
        const catalog = regionCode === 'ALL' ? this.catalogGames : await this.gateway.catalog(regionCode);
        if (!form.isShown() || generation !== this.addGameGeneration || regionCode !== this.selectedRegionCode.toUpperCase()) return;
        const games = regionCode === 'ALL' ? this.catalogGames : gamesInPublishedRegion(this.catalogGames, catalog);
        for (const game of games) {
            const item = instantiate(prototype); item.name = `Game_${game.gameId}`; item.active = true;
            const label = item.getChildByName('Label')?.getComponent(Label);
            const toggleNode = item.getChildByName('AddGameToggle');
            const toggle = toggleNode?.getComponent(Toggle);
            if (!label || !toggleNode || !toggle) throw new Error('新增玩法模板契约无效: ' + game.gameCode);
            label.string = this.visibleGameName(game);
            toggle.isChecked = isGameVisible(this.gameVisibility, Number(game.gameId));
            const updateSelection = (): void => {
                const wasCustom = this.hasCustomGameVisibility();
                const next = withGameVisibility(this.gameVisibility, Number(game.gameId), toggle.isChecked);
                if (next === this.gameVisibility) return;
                this.gameVisibility = next;
                this.saveGameVisibility(this.gameVisibility);
                this.updateFavoriteGameList();
                if (wasCustom !== this.hasCustomGameVisibility()) this.renderAddGameRegions();
            };
            toggleNode.on(Toggle.EventType.TOGGLE, updateSelection, this);
            this.addGameGridDisposers.push(() => {
                if (toggleNode.isValid) toggleNode.off(Toggle.EventType.TOGGLE, updateSelection, this);
            });
            content.addChild(item); this.addGameItems.push(item);
        }
        content.getComponent(Layout)?.updateLayout(true);
    }
    private updateFavoriteGameList(): void {
        const previousGameId = Number(this.selectedGame?.gameId ?? 0);
        const available = this.visibleGames();
        const selected = available.find(game => Number(game.gameId) === previousGameId) ?? available[0];
        this.renderGames(available, selected);
        if (!selected) {
            this.clearFavoriteSelection();
            return;
        }
        if (Number(selected.gameId) !== previousGameId) void this.selectGame(selected);
    }
    private clearFavoriteSelection(): void {
        this.selectionGeneration += 1;
        if (this.schemaRefreshTimer !== null) clearTimeout(this.schemaRefreshTimer);
        this.schemaRefreshTimer = null;
        this.activeSchemaHash = ''; this.activeConfiguration = null; this.preferenceIdentity = null;
        this.selectedGame = null; this.rulesReady = false; this.presenter?.clear();
        this.renderBaseScore();
        this.setCreateButtonBusy(false);
        this.message('请在「加减玩法」中勾选至少一个当前可建房的玩法');
    }
    private categoryFor(game: HallCatalogGame): string {
        const category = String(game.categoryCode ?? '').trim().toUpperCase();
        if (category === 'MAHJONG' || category === 'POKER' || category === 'LONG_CARD') {
            return category;
        }
        // WORD_CARD is a historical catalog value. Current room creation uses the LongCard carrier.
        if (category === 'WORD_CARD') return 'LONG_CARD';
        const family = this.runtimeFamily(game.familyCode);
        if (family.startsWith('mahjong:')) return 'MAHJONG';
        if (family.startsWith('long-card:')) return 'LONG_CARD';
        if (family.startsWith('word-card:')) return 'LONG_CARD';
        return 'POKER';
    }
    private requireNode(form: LegacyForm, path: string): Node {
        const node = form.find(path);
        if (!node) throw new Error(`创建房间预制体节点缺失: ${path}`);
        return node;
    }
    /** 技术代码只参与协议和资源定位，绝不能直接暴露给玩家。 */
    private visibleGameName(game: HallCatalogGame): string {
        if (!game.displayName?.trim()) throw new Error('玩法目录缺少显示名称');
        return game.displayName.trim();
    }
    private reset(): void {
        this.catalogLoadGeneration += 1;
        this.selectionGeneration += 1;
        if (this.feedbackTimer !== null) clearTimeout(this.feedbackTimer);
        if (this.schemaRefreshTimer !== null) clearTimeout(this.schemaRefreshTimer);
        this.feedbackTimer = null;
        this.schemaRefreshTimer = null; this.activeSchemaHash = ''; this.activeConfiguration = null;
        for (const dispose of this.gameItemDisposers.splice(0)) dispose();
        for (const item of this.gameItems.splice(0)) if (item.isValid) item.destroy();
        this.addGameGeneration += 1;
        this.clearAddGameItems();
        const addGame = this.form?.find(ADD_GAME_PATH); if (addGame) addGame.active = false;
        this.regionFilters = []; this.selectedRegionCode = 'ALL';
        this.catalogGames = []; this.entryGameId = 0;
        this.numKey?.dispose(); this.numKey = null; this.baseScoreDraft = ''; this.baseScore = 1;
        this.selectedGame = null; this.preferenceIdentity = null; this.presenter?.clear(); this.club = null; this.allowedGameKeys.clear(); this.submitting = false; this.rulesReady = false;
    }

    private async openBaseScoreNumKey(): Promise<void> {
        const form = this.form;
        if (!form || this.numKey || !this.rulesReady || !this.isBaseScoreEditable()) return;
        const selectionGeneration = this.selectionGeneration;
        const input = this.chengduBaseScoreInput();
        const canEdit = (): boolean => this.form === form && form.isShown()
            && this.selectionGeneration === selectionGeneration && this.rulesReady && this.isBaseScoreEditable();
        this.baseScoreDraft = '';
        const close = (): void => { this.numKey?.dispose(); this.numKey = null; this.baseScoreDraft = ''; };
        const handle = await this.numKeyService.open(form.node, () => this.forms.loadCommonNumKey(), {
            close,
            confirm: () => {
                if (!canEdit()) { close(); return; }
                const value = Number(this.baseScoreDraft);
                if (!this.isValidBaseScore(value) || !/^\d+(?:\.\d{1,2})?$/.test(this.baseScoreDraft)) {
                    this.message(this.baseScoreError());
                    return;
                }
                this.baseScore = value; this.renderBaseScore(); close();
            },
        }, {
            digitCount: input?.maxCharacters ?? 6, maxDigits: input?.maxCharacters ?? 9,
            decimalPlaces: input?.decimalPlaces ?? 2, value: () => this.baseScoreDraft,
            setValue: value => {
                if (!input || value.length <= input.maxCharacters) this.baseScoreDraft = value;
            },
        }, { title: '设置房间底分' });
        if (canEdit()) this.numKey = handle;
        else handle?.dispose();
    }

    private applyRuleSchema(fields: readonly HallRoomRuleField[], savedRules: Record<string, unknown> | null,
        game: HallCatalogGame): void {
        const fixed = this.fixedXmlBaseScore();
        const draft = this.chengduBaseScoreInput() && this.club?.templateRoomMode === true
            ? this.savedChengduTemplateRules(game) : savedRules;
        this.baseScore = this.readBaseScore(draft);
        // The footer's separate room input does not replace the XML option id.
        const remembered = fixed ? { ...draft, [fixed.key]: fixed.index } : draft;
        this.presenter?.setSchema(fields, remembered, this.categoryFor(game) === 'MAHJONG', fixed?.key);
        this.renderBaseScore();
    }

    private fixedXmlBaseScore(): Readonly<{ key: string; index: number; amount: number }> | null {
        if (!this.isXmlConfiguration() || this.activeConfiguration?.ui.xmlGroupFormat !== 'chess-groups-v1') return null;
        const fields = (this.activeConfiguration.ui.fields ?? []).filter(field => field.key.startsWith('xmlGroup_')
            && field.visible !== false && !field.disabled && field.options?.some(option => option.runtimeType === 28));
        if (fields.length !== 1) return null;
        const field = fields[0];
        // Optional and multi-tier groups keep their existing XML rule-list control.
        const option = field.options?.[0];
        if (field.control !== 'radio' || field.options?.length !== 1 || !option || option.disabled
            || option.runtimeType !== 28 || option.value !== 0 || field.defaultValue !== option.value) return null;
        const amount = option.parameters?.[0];
        return typeof amount === 'number' && Number.isFinite(amount) && amount > 0
            ? { key: field.key, index: option.value, amount } : null;
    }

    private renderBaseScore(): void {
        if (!this.form) return;
        const legacyBaseScore = this.form?.find('Create/Btn/Ante');
        if (legacyBaseScore) legacyBaseScore.active = true;
        const fixed = this.fixedXmlBaseScore();
        const editable = this.isBaseScoreEditable();
        const baseButton = this.form?.find(BASE_SCORE_BUTTON_PATH);
        if (baseButton) {
            baseButton.active = editable || Boolean(fixed);
            const button = baseButton.getComponent(Button);
            if (button) button.interactable = editable;
        }
        const baseTitle = this.form?.find('Create/Btn/Ante/Label');
        if (baseTitle) baseTitle.active = editable || Boolean(fixed);
        if (!editable && !fixed) return;
        const label = this.form?.find(BASE_SCORE_LABEL_PATH)?.getComponent(Label);
        if (!label) throw new Error(`创建房间预制体节点缺失: ${BASE_SCORE_LABEL_PATH}`);
        label.string = fixed && !editable ? `${fixed.amount} 固定` : String(this.baseScore);
    }
    private isXmlConfiguration(): boolean {
        return this.activeConfiguration?.ui?.configurationSource === 'NEWSERVER_XML';
    }
    private roomDraftRules(): Record<string, unknown> {
        const { jointDebugging: _jointDebugging, ...values } = this.presenter?.snapshot() ?? {};
        const input = this.chengduBaseScoreInput();
        if (input) return { ...values, [input.key]: this.baseScore };
        return this.isXmlConfiguration() ? { ...values } : { ...values, baseScore: this.baseScore };
    }
    private renderXmlRoomCardCost(values: Record<string, unknown>): void {
        if (!this.activeConfiguration?.ui.xmlGroupFormat) return;
        const label = this.form?.find('Create/Btn/Ante/RoomCard/Label')?.getComponent(Label);
        const quote = xmlRoomCardQuote(this.activeConfiguration, values);
        if (label) label.string = quote ? String(quote.amount) : '未配置';
    }

    private chengduBaseScoreInput(): HallRoomBaseScoreInput | null {
        const configuration = this.activeConfiguration;
        const input = configuration?.ui.baseScoreInput;
        if (configuration?.gameId !== 1001 || configuration.ui.xmlGroupFormat !== 'chess-groups-v1'
            || input?.key !== 'baseScoreDisplay' || input.decimalPlaces !== 2
            || !Number.isInteger(input.maxCharacters) || input.maxCharacters < 1
            || !Number.isFinite(input.min) || input.min <= 0 || !Number.isFinite(input.max) || input.max < input.min
            || !Number.isFinite(input.defaultValue) || input.defaultValue < input.min || input.defaultValue > input.max) return null;
        return input;
    }

    private isBaseScoreEditable(): boolean {
        return Boolean(this.activeConfiguration && (!this.isXmlConfiguration() || this.chengduBaseScoreInput()));
    }

    private savedChengduTemplateRules(game: HallCatalogGame): Record<string, unknown> | null {
        const config = this.club?.cfgData;
        if (!config || Number(this.club?.gameIndex ?? 0) <= 0) return null;
        const nested = config.bRoomConfigure;
        const draft = nested && typeof nested === 'object' && !Array.isArray(nested)
            ? nested as Record<string, unknown> : config;
        const gameCode = String(draft.gameCode ?? this.club?.enableGameType ?? '').trim().toLowerCase();
        const gameId = Number(draft.gameId ?? 0);
        if ((!gameCode && !gameId) || (gameCode && gameCode !== game.gameCode.toLowerCase()) || (gameId && gameId !== game.gameId))
            return null;
        return draft;
    }

    private readBaseScore(savedRules: Record<string, unknown> | null): number {
        const input = this.chengduBaseScoreInput();
        const fallback = input?.defaultValue ?? 1;
        const value = Number(savedRules?.[input?.key ?? 'baseScore'] ?? fallback);
        return this.isValidBaseScore(value) ? value : fallback;
    }

    private isValidBaseScore(value: number): boolean {
        const input = this.chengduBaseScoreInput();
        return Number.isFinite(value) && value > 0 && Number(value.toFixed(input?.decimalPlaces ?? 2)) === value
            && (!input || value >= input.min && value <= input.max);
    }

    private baseScoreError(): string {
        const input = this.chengduBaseScoreInput();
        return input ? '房间底分须为 ' + input.min + ' 到 ' + input.max + '，最多两位小数'
            : '房间底分必须是正数，最多保留两位小数';
    }
}
