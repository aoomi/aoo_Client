import type { HallRoomConfiguration, HallRoomRuleField } from '../../../Lobby/Code/HallRoomGateway';

export interface XmlRoomCardQuote { players: number; rounds: number; key: number; amount: number; }
export function jointDebuggingSelected(value: unknown): boolean {
    return value === true || Array.isArray(value) && value.includes(true);
}

/** Indices are zero based, exactly as defaultIndex and the XML rule array. */
export function xmlRoomCardQuote(configuration: HallRoomConfiguration | null, values: Record<string, unknown>): XmlRoomCardQuote | null {
    if (configuration?.ui.xmlGroupFormat !== 'chess-groups-v1') return null;
    let players = 0, rounds = 0;
    for (const field of configuration.ui.fields ?? []) {
        const chosen = values[field.key] ?? field.defaultValue;
        const indices = Array.isArray(chosen) ? chosen : [chosen];
        for (const index of indices) {
            if (!Number.isInteger(index) || Number(index) < 0) continue;
            const option = field.options?.[Number(index)];
            if (!option || !Array.isArray(option.parameters)) continue;
            if (option.runtimeType === 10) players = Number(option.parameters[0]);
            if (option.runtimeType === 8) rounds = Number(option.parameters[0]);
        }
    }
    const key = players * 100 + rounds;
    const amount = configuration.ui.roomCardCosts?.[String(key)];
    return players > 0 && rounds > 0 && typeof amount === 'number' && Number.isSafeInteger(amount) && amount >= 0
        ? { players, rounds, key, amount } : null;
}

export function withJointDebuggingField(gameId: number, fields: HallRoomRuleField[], configuration?: HallRoomConfiguration): HallRoomRuleField[] {
    if (![1001, 2001].includes(Number(gameId))) return fields;
    const projected = fields.map(field => {
        if (!field.key.startsWith('xmlGroup_')) return field;
        const options = field.options?.map(option => {
            const a = option.parameters;if (!a?.length) return option;
            let label = option.label;
            switch (option.runtimeType) {
                case 8: label = `${a[0]}局`;break;
                case 10: {
                    const count = configuration?.xmlGroupData?.definitions[String(a[2])]?.array.length;
                    label = Number(gameId) === 1001 ? `${a[0]}人·${a[3]}门·${a[1]}张`
                        : `${a[0]}人${a[1]}张${count ? `·${count}张牌` : ''}`;break;
                }
                case 28: label = `${a[0]}倍`;break;
                case 51: case 52: label = `${a[0]}秒`;break;
                case 54: label = a[0] === 1 ? '自动准备' : '手动准备';break;
                case 64: label = a[0] === 0 ? '飘分' : '弹窗';break;
            }
            return { ...option, label };
        });
        return { ...field, label: options?.some(option => option.runtimeType === 10) ? '人数' : field.label, options };
    });
    return [{ key: 'jointDebugging', label: '联调', control: 'checkbox', order: -1,
        defaultValue: [], options: [{ value: true, label: '联调机器人（5秒后补位）' }] }, ...projected];
}
