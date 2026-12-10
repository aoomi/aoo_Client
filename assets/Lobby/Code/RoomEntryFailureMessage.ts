export interface RoomEntryFailureLike {
    readonly code?: unknown;
    readonly status?: unknown;
    readonly message?: unknown;
    readonly msg?: unknown;
    readonly data?: unknown;
}

function record(value: unknown): RoomEntryFailureLike | null {
    return value !== null && typeof value === 'object' ? value as RoomEntryFailureLike : null;
}

/** User-facing explanation for a failed Hall entry. Never converts a failure to success. */
export function roomEntryFailureMessage(reason: unknown): string {
    const failure = record(reason);
    const data = record(failure?.data);
    const code = String(failure?.code ?? '').trim();
    const status = Number(failure?.status ?? 0);
    const message = String(reason instanceof Error ? reason.message
        : failure?.message ?? failure?.msg ?? data?.message ?? data?.msg ?? reason ?? '').trim();

    if (code === 'HALL_ALREADY_IN_ANOTHER_ROOM') {
        const room = message.match(/\b(\d{6})\b/)?.[1];
        return room ? `你已在房间 ${room}，请先返回原房间` : '你已在其他房间，请先返回原房间';
    }
    if (code === 'HALL_ROOM_ENDED') return '这张桌已结束，请刷新桌子列表';
    if (code === 'WS_OPEN_FAILED') return '房间连接未建立，请重试原桌';
    if (code === 'HALL_RULE_DISABLED') return '该模板桌规则当前不可用，请联系管理员';
    if (message === 'missing confirmed room-card policy') {
        return '测试服房卡规则尚未配置，暂时无法进入模板桌，请联系管理员';
    }
    if ((status === 401 || status === 403) && /SESSION|TOKEN|AUTH/i.test(code)) {
        return '登录状态已失效，请重新登录';
    }
    if (/password/i.test(message)) return '房间密码错误';
    if (/full|人数已满/i.test(message)) return '房间人数已满';
    if (/started|playing|已开局/i.test(message)) return '房间已经开局';
    if (/disabled|stopped|停用/i.test(message)) return '该模板桌已停用';
    if (/NotEnough_(?:RoomCard|Currency)|owner room-card balance is insufficient/i.test(message)) {
        return '房主房卡不足，暂时无法进入';
    }
    if (/NotFind_Room|room not found/i.test(message)) return '房间暂不可用，请刷新后重试';
    if (/club manager role required to create rooms/i.test(message)) return '模板桌进入链异常，请刷新后重试';
    if (message && /[\u3400-\u9fff]/.test(message)) return message;
    return '进入房间失败，请稍后重试';
}
