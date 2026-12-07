import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const controllerPath = new URL('../../assets/Club/Code/Runtime/LegacyClubMainController.ts', import.meta.url);

test('模板桌沿用 2.2.2 显式占位排布与标题优先级', () => {
    const source = fs.readFileSync(controllerPath, 'utf8');

    assert.match(source, /roomLayout\.enabled = true/,
        '运行时必须保留ClubMain预制体的两行自动Layout');
    assert.match(source, /roomLayout\?\.updateLayout\(\)/,
        '动态桌子添加后必须由预制体Layout重新排列并扩展Content');
    assert.match(source, /node\.setScale\(1, 1, 1\)/,
        'ClubMain中的桌子必须保持ClubDesk预制体原尺寸');
    assert.match(source, /const deskWidget = node\.getComponent\(Widget\)/,
        '模板桌根节点 Widget 必须由大厅接管，不能持续把所有实例拉回中心');
    assert.match(source, /if \(deskWidget\) deskWidget\.enabled = false/,
        '实例化模板桌后必须关闭根节点定位 Widget');
    assert.match(source, /nodeTransform\.setContentSize\(slotTransform\.contentSize\)/,
        '动态ClubDesk根槽位必须采用预制体Users的400x275尺寸');
    assert.match(source, /hitTarget\.on\(Node\.EventType\.TOUCH_END, listener\)/,
        '点击命中必须绑定当前桌型而不是620px根节点');
    assert.doesNotMatch(source, /node\.on\(Node\.EventType\.TOUCH_END, listener\)/,
        '相邻桌不得共享重叠的根节点命中区域');
    assert.doesNotMatch(source, /markTransform\.setContentSize\(roomListTransform\.contentSize\.width/,
        '桌面渲染不得把预制体 1600px 视口缩成 RoomList 的 1280px');
    assert.doesNotMatch(source, /viewTransform\.setContentSize\(\s*roomListTransform\.contentSize\.width/,
        '桌面渲染不得覆盖预制体 view 的权威宽度');
    assert.match(source, /if \(markWidget\) markWidget\.enabled = false/,
        '运行时仍须禁用旧 Widget，避免其偏移规则覆盖预制体尺寸');
    assert.match(source, /if \(roomName\) return roomName/,
        '模板有房间名时必须优先显示房间名');
    assert.match(source, /CATALOG_GAME_METADATA\[gameCode\]\?\.displayName/,
        '无房间名时必须显示 Catalog 中文名，不能直接显示 LS201 等业务编码');
    assert.match(source, /void this\.restoreAuthoritativeTemplates\(this\.clubId\(\), '进入俱乐部后的模板恢复'\)/,
        '每次进入大厅都必须像 2.2.2 InitNullTable 一样恢复全部启用模板');
});
