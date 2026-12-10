import { BlockInputEvents, Button, EditBox, Node, sys } from 'cc';
import { AppError } from '../../../Common/Code/Runtime/core/AppError';
import { ProtocolClient } from '../../../Common/Code/Runtime/network/ProtocolClient';
import { LegacyFormManager } from '../../../Common/Code/Runtime/ui/LegacyFormManager';
import { LegacyJoinClubController } from '../../../Club/Code/Runtime/LegacyJoinClubController';
import { LegacyClubMainController, requestAuthoritativeClubTemplates, type PreparedClubTemplates }
    from '../../../Club/Code/Runtime/LegacyClubMainController';
import type { ClubTopBarPort } from '../../../Club/Code/Runtime/ClubTopBarPort';
import { LobbyClubListController } from './LobbyClubListController';
import { LobbyClubListGateway, type LobbyClubSummary } from './LobbyClubListGateway';
import { hostRouteStore } from '../../../Common/Code/Runtime/navigation/HostRouteStore';
import { positiveRouteId, type ClubHostRoute } from '../../../Common/Code/Runtime/navigation/Route';
import { HallRoomGateway } from '../HallRoomGateway';

interface ClubDetail extends LobbyClubSummary {
    roomCard?: number;
    showUplevelId?: number;
    showClubSign?: number;
    skinType?: number;
    unionId?: number;
}

export interface PreparedLobbyClubRestore {
    readonly detail: ClubDetail;
    readonly templates: PreparedClubTemplates;
}

export class SavedClubMembershipDenied extends Error {
    public constructor(public readonly destination: ClubHostRoute) {
        super('该亲友圈已不可进入');
    }
}

function rethrowClubRestoreFailure(error: unknown, destination: ClubHostRoute): never {
    // The gateway maps all authenticated non-room SecurityExceptions to
    // 3007. Only these exact membership rejections on the scoped Club reads
    // prove the saved destination is no longer available.
    if (error instanceof AppError && error.code === 'PERMISSION_DENIED' && Number(error.legacyCode) === 3007
        && (error.message === 'active club membership required'
            || (destination.unionId !== undefined && error.message === 'active union membership required'))) {
        throw new SavedClubMembershipDenied(destination);
    }
    throw error;
}

export async function prepareLobbyClubRestore(client: ProtocolClient, destination: ClubHostRoute): Promise<PreparedLobbyClubRestore> {
    const start = Date.now();
    const clubId = destination.clubId;
    const detail = await client.request<ClubDetail>('club.CGetClubListById', { clubId })
        .catch((error: unknown) => rethrowClubRestoreFailure(error, destination));
    const unionId = Number(detail.unionId ?? 0);
    if (Number(detail.id) !== clubId || (destination.unionId !== undefined && unionId !== destination.unionId)) {
        throw new Error('原亲友圈或联盟入口已不可用');
    }
    console.info('[StartupTargetTiming]', { stage: 'CLUB_DETAIL', elapsedMs: Date.now() - start });
    // Once membership and scope are confirmed, overlap the template read with
    // scene/prefab loading. Neither result is retained across accounts or reloads.
    const templatesStartedAt = Date.now();
    const data = requestAuthoritativeClubTemplates(client, clubId, unionId).then(result => {
        console.info('[StartupTargetTiming]', { stage: 'CLUB_TEMPLATES', elapsedMs: Date.now() - templatesStartedAt });
        return result;
    }).catch((error: unknown) => rethrowClubRestoreFailure(error, destination));
    void data.catch(() => undefined);
    return { detail, templates: { clubId, unionId, data } };
}

/** Owns the lobby-facing club list and hands a selected club to the Club domain. */
export class LobbyClubEntryController {
    private readonly disposers: Array<() => void> = [];
    private readonly boundCreateForms = new WeakSet<Node>();
    private readonly enteringClubIds = new Set<number>();
    private listController: LobbyClubListController | null = null;
    private mainController: LegacyClubMainController | null = null;
    private createPending = false;
    private recoveryMountsPending = 0;

    public constructor(
        private readonly forms: LegacyFormManager,
        private readonly client: ProtocolClient,
        private readonly hallRoomGateway: HallRoomGateway,
        private readonly mainNode: Node,
        private readonly top: ClubTopBarPort,
        private readonly playerId: number,
        private readonly playerName: string,
        private readonly accountId: string,
    ) {}

    public install(): void {
        new LegacyJoinClubController(this.forms, this.client).install();
        this.disposers.push(this.client.on('SClub_Join', body => { void this.handleJoinNotification(body); }));
        const openCreate = (): void => { void this.openCreate(); };
        this.mainNode.on('legacy-open-club-create', openCreate);
        this.disposers.push(() => {
            if (this.mainNode.isValid) this.mainNode.off('legacy-open-club-create', openCreate);
        });
        this.mainController = new LegacyClubMainController(
            this.forms, this.client, this.hallRoomGateway, this.mainNode, this.top, this.playerId, this.playerName,
            () => {
                // A denied or unfinished startup form has never been the last
                // page. Its teardown cannot overwrite the authenticated route.
                if (this.recoveryMountsPending === 0) hostRouteStore.save(this.accountId, { name: 'lobby' });
            },
            Number(this.accountId), this.accountId,
        );
        this.mainController.install();
        this.forms.register('UILobbyClubList', {
            // The list remains the painted source while a selected club hydrates
            // underneath it; the ready club surface is revealed atomically.
            zOrder: 8,
            lifecycle: {
                onCreate: form => {
                    this.blockInput(form.node);
                    this.bindCreateForm(form.node);
                    this.listController = new LobbyClubListController(
                        form.node,
                        new LobbyClubListGateway(this.client),
                        {
                            close: () => this.forms.closeAfterPointer('UILobbyClubList'),
                            create: () => this.openCreate(),
                            join: async () => { await this.forms.show('ui/club/UIJoinClub'); },
                            enter: async club => { await this.enterClub(club as ClubDetail, true); },
                            report: error => { void this.tip(error, '俱乐部数据加载失败，请稍后再试'); },
                        },
                    );
                    this.listController.install();
                },
                onShow: (form, showCreate) => {
                    this.mainNode.active = false;
                    this.bindCreateForm(form.node);
                    const createPanel = form.find('CreatecCub');
                    if (createPanel) createPanel.active = showCreate === true;
                    if (showCreate === true) this.prepareCreateForm(form.node);
                    void this.listController?.refresh();
                },
                onClose: () => {
                    this.mainNode.active = !this.isClubMainVisible();
                },
                onDestroy: () => {
                    this.listController?.dispose();
                    this.listController = null;
                },
            },
        });
    }

    public dispose(): void {
        this.createPending = false;
        this.enteringClubIds.clear();
        this.listController?.dispose();
        this.listController = null;
        this.mainController?.dispose();
        this.mainController = null;
        for (const dispose of this.disposers.splice(0)) dispose();
    }

    public async restoreClub(destination: ClubHostRoute, prepared?: Promise<PreparedLobbyClubRestore>,
        recoveryOwnsPresentation = false,
    ): Promise<boolean> {
        return await this.enterClub({ id: destination.clubId }, false, destination, prepared, recoveryOwnsPresentation);
    }

    public hasRetainedClubSurface(): boolean {
        return this.mainController?.hasRetainedClubSurface() === true;
    }

    public canResumeRetainedClub(destination: ClubHostRoute): boolean {
        return this.mainController?.canResumeRetainedClub(destination) === true;
    }

    public async prepareRetainedClubReturn(destination: ClubHostRoute, roomId: number, authorityDissolved: boolean): Promise<boolean> {
        return await this.mainController?.prepareRetainedClubReturn(destination, roomId, authorityDissolved) === true;
    }

    public finishRetainedClubReturn(destination: ClubHostRoute, roomId: number): boolean {
        return this.mainController?.finishRetainedClubReturn(destination, roomId) === true;
    }

    public prewarmDefaultSurface(): void {
        void this.forms.preload('ui/club/ClubMain').catch(() => undefined);
    }

    public async openAll(): Promise<void> {
        try {
            await this.forms.show('UILobbyClubList', false);
        } catch (error: unknown) {
            await this.tip(error, '俱乐部数据加载失败，请稍后再试');
        }
    }

    private async openCreate(): Promise<void> {
        await this.forms.show('UILobbyClubList', true);
    }

    private bindCreateForm(root: Node): void {
        if (this.boundCreateForms.has(root)) return;
        this.boundCreateForms.add(root);
        const createPanel = root.getChildByName('CreatecCub');
        if (!createPanel) return;
        createPanel.active = false;
        this.onClick(createPanel.getChildByPath('Popup/Close'), () => { createPanel.active = false; });
        this.onClick(createPanel.getChildByPath('Create/Confirm'), () => { void this.createClub(root); });
    }

    private prepareCreateForm(root: Node): void {
        const editBox = root.getChildByPath('CreatecCub/Create/Found/EditBox')?.getComponent(EditBox);
        if (!editBox) return;
        editBox.inputMode = EditBox.InputMode.ANY;
        editBox.inputFlag = EditBox.InputFlag.DEFAULT;
        editBox.maxLength = -1;
        editBox.string = '';
    }

    private async createClub(root: Node): Promise<void> {
        if (this.createPending) return;
        const name = root.getChildByPath('CreatecCub/Create/Found/EditBox')?.getComponent(EditBox)?.string ?? '';
        if (!name.trim()) {
            await this.forms.show('UIMessage_Drift', null, null, '请输入俱乐部名称');
            return;
        }
        this.createPending = true;
        try {
            const club = await this.client.request<ClubDetail>('club.CClubCreate', { clubName: name });
            const balance = Number(club.roomCard);
            if (Number.isFinite(balance)) this.top.setRoomCard(balance);
            await this.forms.show('UIMessage_Drift', null, null, '俱乐部创建成功');
            this.forms.close('UILobbyClubList');
            this.mainNode.emit('legacy-club-created', club);
            await this.enterClub(club);
        } catch (error: unknown) {
            await this.tip(error, '俱乐部创建失败，请稍后再试');
        } finally {
            this.createPending = false;
        }
    }

    private async handleJoinNotification(body: unknown): Promise<void> {
        const packet = body && typeof body === 'object' ? body as Record<string, unknown> : {};
        const messages: Readonly<Record<number, string>> = {
            1: '加入俱乐部申请正在等待管理员审批', 2: '加入俱乐部申请已被拒绝',
            4: '加入俱乐部申请已通过', 8: '您已被移出俱乐部', 64: '您已退出俱乐部',
        };
        const state = Number(packet.state ?? packet.status ?? packet.joinStatus ?? 0);
        if (messages[state]) await this.forms.show('UIMessage_Drift', null, null, messages[state]);
        if ([2, 4, 8, 64].includes(state)) await this.listController?.refresh();
    }

    private async enterClub(club: ClubDetail, detailLoaded = false, destination?: ClubHostRoute,
        prepared?: Promise<PreparedLobbyClubRestore>, recoveryOwnsPresentation = false): Promise<boolean> {
        const clubId = Number(club.id ?? 0);
        if (!Number.isSafeInteger(clubId) || clubId <= 0 || this.enteringClubIds.has(clubId)) return false;
        this.enteringClubIds.add(clubId);
        if (recoveryOwnsPresentation) this.recoveryMountsPending += 1;
        let pendingClubPath: string | undefined;
        try {
            const restoration = destination ? await (prepared ?? prepareLobbyClubRestore(this.client, destination)) : undefined;
            const selected = restoration?.detail ?? (detailLoaded ? club
                : { ...club, ...await this.client.request<ClubDetail>('club.CGetClubListById', { clubId }) });
            if (!this.mainController || !this.mainNode.isValid || !this.forms.isAlive()) return false;
            if (destination && (Number(selected.id) !== clubId || destination.unionId !== undefined
                && Number(selected.unionId ?? 0) !== destination.unionId)) {
                throw new Error('原亲友圈或联盟入口已不可用');
            }
            const skin = Number(selected.skinType ?? 0);
            const path = skin === 1 ? 'ui/club_1/UIClubMain_1'
                : skin === 2 ? 'ui/club_2/UIClubMain_2' : 'ui/club/ClubMain';
            if (restoration) this.mainController.prewarmDeskPresentation();
            const context = {
                club: selected, rooms: [], deferTemplateRestore: true, preparedTemplateRestore: Boolean(restoration),
            };
            pendingClubPath = path;
            const clubForm = recoveryOwnsPresentation && restoration
                // Surface a permission denial even if the desktop prefab is
                // still loading; ordinary navigation keeps its existing path.
                ? (await Promise.all([this.forms.mountForRecovery(path, context), restoration.templates.data]))[0]
                : await this.forms.show(path, context);
            if (!clubForm?.isShown()) throw new Error('俱乐部界面未完成挂载');
            const restored = await this.mainController?.restoreAuthoritativeTemplates(clubId, '进入俱乐部后的模板恢复',
                undefined, destination ? { unionId: destination.unionId, preparedTemplates: restoration?.templates } : undefined);
            if (destination && !restored) {
                this.forms.close(path);
                throw new Error('原亲友圈未完成加载，请稍后重试');
            }
            // Keep the higher list layer painted until the target's authoritative
            // desks are ready. Closing before hydration reveals an empty club frame.
            this.forms.close('UILobbyClubList');
            sys.localStorage.setItem(`legacy_last_club_${this.playerId}`, JSON.stringify({
                id: selected.id, clubsign: selected.clubsign, name: selected.name,
                showUplevelId: selected.showUplevelId ?? 0, showClubSign: selected.showClubSign ?? 0,
                skinType: selected.skinType ?? 0, unionId: selected.unionId ?? 0,
            }));
            hostRouteStore.save(this.accountId, { name: 'club', clubId, unionId: positiveRouteId(selected.unionId) });
            this.mainNode.emit('legacy-club-enter', { club: selected });
            return true;
        } catch (error: unknown) {
            // A failed startup target stays behind the recovery retry cover;
            // ordinary Club entry continues to keep the source and show a toast.
            if (recoveryOwnsPresentation) {
                // Abort a denied target's pending form before the authorized
                // fallback can paint; a late prefab must not reactivate it.
                if (pendingClubPath && this.forms.isAlive()) this.forms.close(pendingClubPath);
                throw error;
            }
            await this.tip(error, '俱乐部数据加载失败，请稍后再试');
            return false;
        } finally {
            if (recoveryOwnsPresentation) this.recoveryMountsPending -= 1;
            this.enteringClubIds.delete(clubId);
        }
    }

    private async tip(error: unknown, fallback: string): Promise<void> {
        const message = error instanceof Error && error.message ? error.message : fallback;
        await this.forms.show('UIMessage_Drift', null, null, message);
    }

    private isClubMainVisible(): boolean {
        return [
            'ui/club/ClubMain',
            'ui/club_1/UIClubMain_1',
            'ui/club_2/UIClubMain_2',
        ].some(path => this.forms.get(path)?.isShown() === true);
    }

    private onClick(node: Node | null, listener: () => void): void {
        if (!node) return;
        node.on(Button.EventType.CLICK, listener);
        this.disposers.push(() => {
            if (node.isValid && (node as Node & { _eventProcessor?: unknown })._eventProcessor) {
                node.off(Button.EventType.CLICK, listener);
            }
        });
    }

    private blockInput(node: Node): void {
        // Button provides the hit area and visual state; BlockInputEvents owns
        // modal event consumption so background presses cannot reach the lobby.
        if (!node.getComponent(BlockInputEvents)) node.addComponent(BlockInputEvents);
        const background = node.getChildByName('Bg');
        if (background && !background.getComponent(BlockInputEvents)) {
            background.addComponent(BlockInputEvents);
        }
    }
}
