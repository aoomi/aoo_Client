import { Button, EditBox, isValid, Label, Node, Sprite } from 'cc';
import type { LegacyForm, LegacyFormManager } from '../../../Common/Code/Runtime/ui/LegacyFormManager';
import { ProfileGateway, type ProfilePatch } from '../../../Common/Code/Runtime/Profile/ProfileGateway';
import { ProfileMediaGateway, type AvatarUpload } from '../../../Common/Code/Runtime/Profile/ProfileMediaGateway';
import { PlayerAvatarService } from '../../../Common/Code/UI/PlayerAvatarService';

export interface OwnProfile {
    readonly playerId: number;
    readonly displayId: string;
    readonly ipAddress: string;
    readonly nickname: string;
    readonly avatarAssetId: number | null;
    readonly gender: 'UNSPECIFIED' | 'FEMALE' | 'MALE' | 'NON_BINARY';
    readonly version: number;
}

export interface ProfilePresentationContext {
    readonly publicDisplayId?: () => string;
    readonly avatarUrl?: () => string;
}

interface PresentedProfile extends OwnProfile {
    readonly lobbyAvatarUrl: string;
}

function profileIp(value: unknown): string {
    if (value == null || value === '') return '';
    if (typeof value !== 'string') throw new Error('玩家资料响应无效');
    const ip = value.trim();
    if (validIpv4(ip)) return ip;
    if (!validIpv6(ip)) throw new Error('玩家资料响应无效');
    return ip;
}

function profileDisplayId(value: unknown): string {
    if (value == null || value === '') return '';
    if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) throw new Error('玩家资料响应无效');
    return value;
}

function validIpv4(value: string): boolean {
    const octets = value.split('.');
    return octets.length === 4 && octets.every(part => /^\d{1,3}$/.test(part) && Number(part) <= 255);
}

function validIpv6(value: string): boolean {
    if (!value.includes(':') || value.includes(':::') || !/^[0-9A-Fa-f:.]+$/.test(value)) return false;
    const compressed = value.indexOf('::');
    if (compressed !== value.lastIndexOf('::')) return false;
    if ((value.startsWith(':') && !value.startsWith('::')) || (value.endsWith(':') && !value.endsWith('::'))) return false;
    const halves = compressed >= 0 ? [value.slice(0, compressed), value.slice(compressed + 2)] : [value];
    const groups = halves.flatMap(half => half ? half.split(':') : []);
    if (groups.some(group => !group || !/^[0-9A-Fa-f]{1,4}$/.test(group))) {
        const tail = groups.at(-1) ?? '';
        if (!tail.includes('.') || !validIpv4(tail)
            || groups.slice(0, -1).some(group => !group || !/^[0-9A-Fa-f]{1,4}$/.test(group))) return false;
        groups.splice(-1, 1, '0', '0');
    }
    return compressed >= 0 ? groups.length < 8 : groups.length === 8;
}

export function parseOwnProfile(value: unknown): OwnProfile {
    if (!value || typeof value !== 'object') throw new Error('玩家资料响应无效');
    const data = value as Record<string, unknown>;
    const playerId = Number(data.playerId);
    const displayId = profileDisplayId(data.displayId);
    const ipAddress = profileIp(data.ipAddress);
    const version = Number(data.version);
    const avatarAssetId = data.avatarAssetId == null || data.avatarAssetId === '' ? null : data.avatarAssetId;
    if (!Number.isSafeInteger(playerId) || playerId <= 0 || !Number.isSafeInteger(version) || version < 0
        || typeof data.nickname !== 'string'
        || !(avatarAssetId == null || (typeof avatarAssetId === 'number' && Number.isSafeInteger(avatarAssetId) && avatarAssetId > 0))) {
        throw new Error('玩家资料响应无效');
    }
    return {
        playerId, displayId, ipAddress, nickname: data.nickname, avatarAssetId: avatarAssetId ?? null,
        gender: String(data.gender ?? 'UNSPECIFIED') as OwnProfile['gender'], version,
    };
}

const FORM = 'UILobbyProfile';
const CLOSE = 'Popup/Btn_Close';
const MASK = 'Mask';
const SAVE = 'Info/Btn_Save';
const NICKNAME = 'Info/Name/EditBox';
const PLAYER_ID = 'Info/ID/Label';
const IP = 'Info/IP/Label';
const GPS = 'Info/GPS/Label';
const AVATAR = 'Info/Head/icon';

/** Current Profile.prefab binding. Removed fields are intentionally not emulated. */
export class ProfileController {
    private readonly disposers: Array<() => void> = [];
    private form: LegacyForm | null = null;
    private profile: PresentedProfile | null = null;
    private avatarGeneration = 0;
    private saving = false;
    private opening: Promise<void> | null = null;
    private readonly recentErrors = new Map<string, number>();

    public constructor(
        private readonly forms: LegacyFormManager,
        private readonly node: Node,
        private readonly api: ProfileGateway,
        private readonly media: ProfileMediaGateway,
        private readonly error: (error: unknown) => void,
        private readonly presentation: ProfilePresentationContext = {},
    ) {}

    public install(): void {
        this.forms.register(FORM, {
            zOrder: 20,
            layoutPolicy: 'AUTHORED',
            lifecycle: {
                onCreate: form => this.bind(form),
                onShow: (form, value) => {
                    this.form = form;
                    this.render(form, this.readProfile(value));
                },
                onLegacyEvent: (form, _payload, sourceNode) => this.onAction(form, sourceNode),
                onClose: () => { this.form = null; this.avatarGeneration += 1; },
                onDestroy: () => { this.form = null; this.avatarGeneration += 1; },
            },
        });
        const save = (value: unknown): void => {
            try {
                void this.update(this.readPatch(value));
            } catch (error: unknown) {
                this.report(error);
            }
        };
        const avatar = (value: unknown): void => { void this.avatar(value); };
        this.node.on('legacy-profile-save', save);
        this.node.on('legacy-profile-avatar-selected', avatar);
        this.disposers.push(
            () => this.node.off('legacy-profile-save', save),
            () => this.node.off('legacy-profile-avatar-selected', avatar),
        );
    }

    public open(): Promise<void> {
        if (this.opening) return this.opening;
        const request = this.openOnce().finally(() => {
            if (this.opening === request) this.opening = null;
        });
        this.opening = request;
        return request;
    }

    private async openOnce(): Promise<void> {
        try {
            const data = this.readProfile(await this.api.own());
            await this.forms.show(FORM, data);
            this.node.emit('legacy-profile-loaded', data);
        } catch (error: unknown) {
            this.report(error);
        }
    }

    public destroy(): void {
        this.avatarGeneration += 1;
        this.form = null;
        if (isValid(this.node, true) && (this.node as unknown as { _eventProcessor?: unknown })._eventProcessor) {
            for (const dispose of this.disposers.splice(0)) dispose();
        } else {
            this.disposers.length = 0;
        }
        this.media.destroy();
    }

    private bind(form: LegacyForm): void {
        const close = this.at(form, CLOSE);
        if (close && !close.getComponent(Button)) close.addComponent(Button);
        const closeAction = (): void => this.forms.closeAfterPointer(FORM);
        close?.on(Button.EventType.CLICK, closeAction, this);
        this.disposers.push(() => {
            if (close?.isValid) close.off(Button.EventType.CLICK, closeAction, this);
        });
    }

    private onAction(form: LegacyForm, sourceNode: Node): void {
        if (sourceNode === this.at(form, MASK)) this.forms.closeAfterPointer(FORM);
        else if (sourceNode === this.at(form, SAVE)) void this.save(form);
    }

    private async save(form: LegacyForm): Promise<void> {
        if (this.saving || !this.profile) return;
        const edit = this.at(form, NICKNAME)?.getComponent(EditBox);
        if (!edit) return;
        const nickname = edit.string.trim();
        if (!nickname) {
            this.report(new Error('昵称不能为空'));
            return;
        }
        await this.update({ expectedVersion: this.profile.version, nickname });
    }

    private async update(patch: ProfilePatch): Promise<void> {
        if (this.saving) return;
        this.saving = true;
        this.setSaveEnabled(false);
        try {
            const data = this.readProfile(await this.api.update(patch));
            if (this.form?.isShown()) this.render(this.form, data);
            this.node.emit('legacy-profile-updated', data);
            this.node.emit('legacy-profile-loaded', data);
        } catch (error: unknown) {
            this.report(error);
        } finally {
            this.saving = false;
            this.setSaveEnabled(true);
        }
    }

    private async avatar(value: unknown): Promise<void> {
        if (!value || typeof value !== 'object') {
            this.report(new Error('头像参数无效'));
            return;
        }
        try {
            this.node.emit('legacy-profile-avatar-uploading', value);
            await this.media.replaceAvatar(value as AvatarUpload,
                (sent, total) => this.node.emit('legacy-profile-avatar-progress', { sent, total }));
            const refreshed = this.readProfile(await this.api.own());
            if (this.form?.isShown()) this.render(this.form, refreshed);
            this.node.emit('legacy-profile-updated', refreshed);
            this.node.emit('legacy-profile-loaded', refreshed);
            this.node.emit('legacy-profile-avatar-ready', refreshed);
        } catch (error: unknown) {
            this.node.emit('legacy-profile-avatar-failed', error);
            this.report(error);
        }
    }

    private render(form: LegacyForm, profile: PresentedProfile): void {
        this.profile = profile;
        const edit = this.at(form, NICKNAME)?.getComponent(EditBox);
        if (edit) edit.string = profile.nickname;
        this.label(form, PLAYER_ID, profile.displayId || '—');
        this.label(form, IP, profile.ipAddress || '—');
        this.label(form, GPS, '—');
        const avatar = this.at(form, AVATAR)?.getComponent(Sprite) ?? null;
        const generation = ++this.avatarGeneration;
        if (!avatar) return;
        const resource = profile.avatarAssetId == null ? null : this.api.avatar(profile.avatarAssetId);
        void PlayerAvatarService.frame(profile.playerId, resource?.url ?? profile.lobbyAvatarUrl, resource?.headers).then(frame => {
            if (generation !== this.avatarGeneration || !form.isShown() || !avatar.node.isValid) return;
            avatar.spriteFrame = frame;
        }).catch(() => undefined);
    }

    private setSaveEnabled(enabled: boolean): void {
        const button = this.form ? this.at(this.form, SAVE)?.getComponent(Button) : null;
        if (button) button.interactable = enabled;
    }

    private label(form: LegacyForm, path: string, value: string): void {
        const label = this.at(form, path)?.getComponent(Label);
        if (label) label.string = value;
    }

    private at(form: LegacyForm, path: string): Node | null {
        return form.find(path);
    }

    private readProfile(value: unknown): PresentedProfile {
        const profile = parseOwnProfile(value);
        const lobbyDisplayId = this.presentation.publicDisplayId?.().trim() ?? '';
        const displayId = profile.displayId || (/^[1-9]\d*$/.test(lobbyDisplayId) ? lobbyDisplayId : '');
        return { ...profile, displayId, lobbyAvatarUrl: this.presentation.avatarUrl?.().trim() ?? '' };
    }

    private report(error: unknown): void {
        const key = error instanceof Error ? `${error.name}:${error.message}` : String(error);
        const now = Date.now();
        const previous = this.recentErrors.get(key) ?? 0;
        if (now - previous < 2_000) return;
        this.recentErrors.set(key, now);
        for (const [value, timestamp] of this.recentErrors) {
            if (now - timestamp >= 2_000) this.recentErrors.delete(value);
        }
        this.error(error);
    }

    private readPatch(value: unknown): ProfilePatch {
        if (!value || typeof value !== 'object') throw new Error('资料参数无效');
        const patch = value as Record<string, unknown>;
        const expectedVersion = Number(patch.expectedVersion);
        if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0) throw new Error('资料参数无效');
        const result: ProfilePatch = { expectedVersion };
        if (typeof patch.nickname === 'string') result.nickname = patch.nickname;
        if (patch.avatarAssetId === null) result.avatarAssetId = null;
        else if (Number.isSafeInteger(Number(patch.avatarAssetId)) && Number(patch.avatarAssetId) > 0) {
            result.avatarAssetId = Number(patch.avatarAssetId);
        }
        if (['UNSPECIFIED', 'FEMALE', 'MALE', 'NON_BINARY'].includes(String(patch.gender))) {
            result.gender = String(patch.gender) as ProfilePatch['gender'];
        }
        return result;
    }
}
