import { sys } from 'cc';
import { API_VERSION, API_VERSION_HEADER, httpGatewayUrl } from '../network/GatewayEntryPolicy';
import { ProtocolHttpClient } from '../network/ProtocolHttpClient';
import type { RuntimeEndpointConfig } from '../config/RuntimeEndpoints';
import type { BootstrapDecision } from './BootstrapTypes';

interface BootstrapHttpEnvelope {
    readonly code?: string | number;
    readonly message?: string;
    readonly msg?: string;
    readonly data?: BootstrapDecision;
    readonly traceId?: string;
}

export class BootstrapHttpError extends Error {
    public constructor(
        message: string,
        public readonly code: string | number,
        public readonly status: number,
        public readonly traceId?: string,
    ) {
        super(message);
        this.name = 'BootstrapHttpError';
    }
}

export class BootstrapGateway {
    public constructor(private readonly config: RuntimeEndpointConfig) {}

    public async resolve(preferredServerId: number | null): Promise<BootstrapDecision> {
        const controller = new AbortController();
        const timeout = globalThis.setTimeout(() => controller.abort(), 8000);
        try {
            const response = await ProtocolHttpClient.fetch(
                httpGatewayUrl('/api/v2/version/check', this.config.apiBaseUrl),
                {
                    method: 'POST', signal: controller.signal,
                    headers: {
                        'Content-Type': 'application/json', [API_VERSION_HEADER]: API_VERSION,
                        'X-Device-Id': this.config.deviceId,
                        ...(this.config.bootstrapToken ? { Authorization: `Bearer ${this.config.bootstrapToken}` } : {}),
                    },
                    body: JSON.stringify({
                    platform: this.platform(), channel: this.config.clientChannel,
                    currentVersion: this.config.clientVersion, resourceVersion: this.config.resourceVersion,
                    deviceId: this.config.deviceId, preferredServerId,
                    }),
                },
            );
            const envelope = await response.json() as BootstrapHttpEnvelope;
            if (!response.ok || (envelope.code !== 'OK' && envelope.code !== 0) || !envelope.data) {
                throw new BootstrapHttpError(
                    envelope.message ?? envelope.msg ?? `启动服务返回错误 (${response.status})`,
                    envelope.code ?? response.status,
                    response.status,
                    typeof envelope.traceId === 'string' && envelope.traceId ? envelope.traceId : undefined,
                );
            }
            const decision = envelope.data;
            if (!['CURRENT', 'UPDATE_AVAILABLE', 'FORCE_UPDATE', 'MAINTENANCE'].includes(decision.status)) {
                throw new Error('启动配置响应包含未知版本状态');
            }
            if (typeof decision.forceUpdate !== 'boolean') throw new Error('启动配置响应缺少强制更新标记');
            if (!decision.directory || !Array.isArray(decision.featureFlags)) throw new Error('启动配置响应缺少功能开关或服务器目录');
            return decision;
        } catch (error: unknown) {
            if (this.isTimeout(error)) throw new Error('启动服务响应超时，请检查网络后点击重试');
            const detail = error && typeof error === 'object' && 'message' in error ? String(error.message ?? '') : String(error ?? '');
            if (/fetch|load failed|network|failed to fetch/i.test(detail)) throw new Error('暂时无法连接启动服务，请检查服务器后点击重试');
            throw error;
        } finally {
            globalThis.clearTimeout(timeout);
        }
    }

    private isTimeout(error: unknown): boolean {
        let current: unknown = error;
        for (let depth = 0; depth < 4 && current; depth += 1) {
            if (current && typeof current === 'object') {
                const value = current as { name?: unknown; message?: unknown; cause?: unknown };
                if (value.name === 'AbortError' || /abort|timed?\s*out|timeout/i.test(String(value.message ?? ''))) return true;
                current = value.cause;
            } else current = undefined;
        }
        return false;
    }

    private platform(): string {
        if (sys.os === sys.OS.ANDROID) return 'android';
        if (sys.os === sys.OS.IOS) return 'ios';
        return 'web';
    }
}
