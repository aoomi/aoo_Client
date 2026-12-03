import type { KeyValueStorage } from '../../../Common/Code/Runtime/core/Storage';

const LAST_ACCOUNT_KEY = 'aoo.auth.last-account';
const MANUAL_LOGOUT_KEY = 'aoo.auth.manual-logout.v1';

export class LastAccountStore {
    public constructor(private readonly storage: KeyValueStorage) {}

    public load(): string {
        return this.storage.get(LAST_ACCOUNT_KEY)?.trim() ?? '';
    }

    public save(account: string): void {
        this.storage.set(LAST_ACCOUNT_KEY, account.trim());
    }

    public clear(): void {
        this.storage.remove(LAST_ACCOUNT_KEY);
    }

    public loadManualLogoutIntent(): boolean {
        return this.storage.get(MANUAL_LOGOUT_KEY) === '1';
    }

    public persistManualLogoutIntent(): void {
        this.storage.set(MANUAL_LOGOUT_KEY, '1');
    }

    public clearManualLogoutIntent(): void {
        this.storage.remove(MANUAL_LOGOUT_KEY);
    }
}
