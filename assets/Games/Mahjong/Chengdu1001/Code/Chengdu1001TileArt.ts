import { Node, Sprite, SpriteAtlas } from 'cc';

/** XQP default 成都 profile (3D-styled sprites on the same 2D table).
 * Frame prefixes and per-slot perspectives come from mahjongResMapping_11.
 */
const SEAT_ART = [
    {"back": "xia_cover_", "backOrder": ["15", "14", "13", "12", "11", "10", "9", "8", "7", "6", "5", "4", "3", "16"], "drop": "xia_out_", "dropOrder": ["6", "7", "8", "8", "10", "20", "21", "22", "23", "24", "25", "26", "34", "35", "36", "37", "38", "39", "40", "41", "42", "33", "33", "34", "35", "36", "37", "38", "39", "40", "41", "42", "43", "43", "33", "33", "34", "35", "36", "37", "38", "39", "40", "41", "42", "43", "43"], "dropMark": "xia_lie_", "meld": "xia_lie_", "meldOrder": ["11", "11", "11", "11", "11", "11", "11", "11", "11", "11", "11", "11", "11", "11", "11", "11"], "meldMark": "xia_lie_", "meldBack": "xia_cover_", "meldBackOrder": ["11", "11", "11", "11", "11", "11", "11", "11", "11", "11", "11", "11", "11", "11", "11", "11"]},
    {"back": "zuo_hand_", "backOrder": ["2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "2"], "drop": "zuo_out_", "dropOrder": ["5", "4", "3", "2", "1", "12", "11", "10", "9", "8", "7", "6", "21", "20", "19", "18", "17", "16", "15", "14", "13", "21", "21", "20", "19", "18", "17", "16", "15", "14", "13", "13", "13", "21", "21", "20", "19", "18", "17", "16", "15", "14", "13", "13"], "dropMark": "you_", "meld": "zuo_lie_", "meldOrder": ["12", "13", "14", "13", "9", "10", "11", "10", "5", "6", "7", "6", "2", "2", "3", "2"], "meldMark": "you_", "meldBack": "zuo_cover_", "meldBackOrder": ["12", "13", "14", "13", "9", "10", "11", "10", "5", "6", "7", "6", "1", "2", "3", "2"]},
    {"back": "top_hand_", "backOrder": ["13", "12", "11", "10", "9", "8", "7", "6", "5", "4", "3", "2", "1", "14"], "drop": "top_out_", "dropOrder": ["6", "7", "8", "9", "10", "20", "21", "22", "23", "24", "25", "26", "34", "35", "36", "37", "38", "39", "40", "41", "42", "33", "33", "34", "35", "36", "37", "38", "39", "40", "41", "42", "43", "43", "33", "33", "34", "35", "36", "37", "38", "39", "40", "41", "42", "43", "43"], "dropMark": "xia_lie_", "meld": "top_lie_", "meldOrder": ["8", "8", "8", "8", "8", "8", "8", "8", "8", "8", "8", "8", "8", "8", "8", "8"], "meldMark": "xia_lie_", "meldBack": "top_cover_", "meldBackOrder": ["8", "8", "8", "8", "8", "8", "8", "8", "8", "8", "8", "8", "8", "8", "8", "8"]},
    {"back": "zuo_hand_", "backOrder": ["13", "12", "11", "10", "9", "8", "7", "6", "5", "4", "3", "2", "2", "14"], "drop": "zuo_out_", "dropOrder": ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "16", "17", "18", "19", "20", "21", "13", "13", "14", "15", "16", "17", "18", "19", "20", "21", "21", "21", "13", "13", "14", "15", "16", "17", "18", "19", "20", "21", "21", "21"], "dropMark": "zuo_", "meld": "zuo_lie_", "meldOrder": ["12", "13", "14", "13", "9", "10", "11", "10", "5", "6", "7", "6", "2", "2", "3", "2"], "meldMark": "zuo_", "meldBack": "zuo_cover_", "meldBackOrder": ["12", "13", "14", "13", "9", "10", "11", "10", "5", "6", "7", "6", "1", "2", "3", "2"]},
] as const;

export function chengduXqpTileId(tile: number): number {
    const suit = Math.floor(tile / 10), rank = tile % 10;
    // AOO IDs: wan 1x, tiao 2x, tong 3x. XQP: tong 0..8, tiao 9..17, wan 18..26.
    return suit >= 1 && suit <= 3 && rank >= 1 && rank <= 9 ? (3 - suit) * 9 + rank - 1 : -1;
}

export class Chengdu1001TileArt {
    public constructor(private readonly backgrounds: SpriteAtlas, private readonly marks: SpriteAtlas) {}

    public preview(node: Node, tile: number): boolean {
        const background = node.getChildByName('Bg');
        return Boolean(background && this.apply(background, node.getChildByName('Icon'), '3d_front', 'xia_hand_', tile));
    }

    public discard(node: Node, seat: number, index: number, tile: number): boolean {
        const art = SEAT_ART[seat];
        const order = art?.dropOrder[index];
        return Boolean(order && this.apply(node, node.getChildByName('Icon'), art.drop + order, art.dropMark, tile));
    }

    public localHand(node: Node, tile: number): boolean {
        return this.apply(node, node.getChildByName('Icon'), '3d_front', 'xia_hand_', tile);
    }

    public handBack(node: Node, seat: number, index: number, drawn: boolean): boolean {
        const art = SEAT_ART[seat];
        const order = drawn ? art?.backOrder.at(-1) : art?.backOrder[index];
        return Boolean(order && this.apply(node, null, art.back + order));
    }

    public meld(node: Node, seat: number, groupIndex: number, cardOffset: number,
        tile: number, faceDown: boolean): boolean {
        const art = SEAT_ART[seat];
        if (!art) return false;
        const order = faceDown ? art.meldBackOrder[cardOffset] : art.meldOrder[groupIndex];
        if (!order) return false;
        return this.apply(node, node.getChildByName('Icon'), (faceDown ? art.meldBack : art.meld) + order,
            faceDown ? undefined : art.meldMark, tile);
    }

    public settlementMeld(node: Node, tile: number, faceDown: boolean): boolean {
        return this.apply(node, node.getChildByName('Icon'), faceDown ? 'xia_cover_10' : 'xia_lie_11',
            faceDown ? undefined : 'xia_hand_', tile);
    }

    private apply(node: Node, icon: Node | null, base: string, facePrefix?: string, tile?: number): boolean {
        const background = node.getComponent(Sprite);
        const backFrame = this.backgrounds.getSpriteFrame(base);
        const id = chengduXqpTileId(Number(tile));
        const markFrame = facePrefix && id >= 0 ? this.marks.getSpriteFrame(facePrefix + id) : null;
        const mark = icon?.getComponent(Sprite);
        if (!background || !backFrame || (facePrefix && (!mark || !markFrame))) return false;
        background.spriteFrame = backFrame;
        if (icon) icon.active = Boolean(mark && markFrame);
        if (mark && markFrame) mark.spriteFrame = markFrame;
        return true;
    }
}
