export interface ModulePrefabRoute {
    readonly bundle: string;
    readonly asset: string;
}

const MODULE_PREFAB_BY_FORM = Object.freeze<Record<string, ModulePrefabRoute>>({
    // Lobby/Prefab is no longer an independent Bundle. Both retained lobby
    // prefabs resolve from the parent lobby Bundle under its physical path.
    UILobbyMain: { bundle: 'lobby', asset: 'Prefab/LobbyMain' },
    UILobbyClubList: { bundle: 'lobby', asset: 'Prefab/ClubList' },
    UIJoinClub: { bundle: 'common', asset: 'Prefab/NumKey' },
    UIJoinUnion: { bundle: 'common', asset: 'Prefab/NumKey' },
    UIReplayCode: { bundle: 'common', asset: 'Prefab/NumKey' },
    UICreateRoom: { bundle: 'createroom-ui', asset: 'Prefab/CreateRoom' },
    UISettingsPanel: { bundle: 'settings-panel-ui', asset: 'Prefab/SettingsPanel' },
    UILobbyCheckIn: { bundle: 'activity-ui', asset: 'Prefab/CheckIn' },
    UILobbyDraw: { bundle: 'activity-ui', asset: 'Prefab/Draw' },
    UILobbyDrawHistory: { bundle: 'activity-ui', asset: 'Prefab/DrawHistory' },
    UILobbyDrawResult: { bundle: 'activity-ui', asset: 'Prefab/DrawResult' },
    UILobbyTasks: { bundle: 'activity-ui', asset: 'Prefab/Tasks' },
    UILobbyDownload: { bundle: 'download-ui', asset: 'Prefab/Download' },
    UILobbyProfile: { bundle: 'profile-ui', asset: 'Prefab/Profile' },
    UILobbyPhoneBind: { bundle: 'profile-ui', asset: 'Prefab/PhoneBind' },
    UILobbyRemark: { bundle: 'profile-ui', asset: 'Prefab/Remark' },
    UILobbyLeaderboard: { bundle: 'ranking-ui', asset: 'Prefab/Leaderboard' },
    UILobbyRecords: { bundle: 'records-ui', asset: 'Prefab/Records' },
    UIGameStats: { bundle: 'records-ui', asset: 'Prefab/GameStats' },
    UIMatchReplay: { bundle: 'records-ui', asset: 'Prefab/MatchReplay' },
    UIClubStats: { bundle: 'records-ui', asset: 'Prefab/ClubStats' },
    UILobbyRecordItem: { bundle: 'records-ui', asset: 'Prefab/RecordItem' },
    // The player record panel is shared by the lobby and club, but its
    // authoritative prefab is owned by the club bundle.
    UILobbyUserRecord: { bundle: 'club', asset: 'Prefab/UserRecord' },
    UIClubRecordUser: { bundle: 'club', asset: 'Prefab/UserRecord' },
    UILobbyMatchRecord: { bundle: 'records-ui', asset: 'Prefab/MatchRecord' },
    ClubUserLog: { bundle: 'records-ui', asset: 'Prefab/ClubUserLog' },
    UILobbyInviteRewards: { bundle: 'rewards-ui', asset: 'Prefab/InviteRewards' },
    UILobbyInviteTask: { bundle: 'rewards-ui', asset: 'Prefab/InviteTask' },
    // Social is physically nested under the activity-ui bundle root. Creator
    // emits an empty config for the nested social-ui declaration, while the
    // actual prefab paths live in activity-ui as Social/Prefab/*.
    UILobbyInvite: { bundle: 'activity-ui', asset: 'Social/Prefab/Invite' },
    UILobbyPromoBind: { bundle: 'activity-ui', asset: 'Social/Prefab/PromoBind' },
    Share: { bundle: 'share-ui', asset: 'Prefab/Share' },
    UILobbyShareImage: { bundle: 'activity-ui', asset: 'Social/Prefab/ShareImage' },
    Announcement: { bundle: 'announcement-ui', asset: 'Prefab/Announcement' },
    UILobbyRoomCopy: { bundle: 'activity-ui', asset: 'Social/Prefab/RoomCopy' },
    UILobbyFeedback: { bundle: 'support-ui', asset: 'Prefab/Feedback' },
    UILobbyService: { bundle: 'support-ui', asset: 'Prefab/Service' },
    UIServeice: { bundle: 'support-ui', asset: 'Prefab/Service' },
    UILobbyPractice: { bundle: 'tournament-ui', asset: 'Prefab/Practice' },
    UITop: { bundle: 'navigation-ui', asset: 'Prefab/ModalTopBar' },
    UIGameHelp: { bundle: 'help-ui', asset: 'Prefab/GameHelp' },
    UIStore: { bundle: 'store-ui', asset: 'Prefab/Store' },
    UnionCaptain: { bundle: 'club', asset: 'Prefab/UnionCaptain' },
    ClubBelong: { bundle: 'club', asset: 'Prefab/ClubBelong' },
    UIUnionCreate: { bundle: 'club', asset: 'Prefab/UnionCreate' },
    UIUnionNone: { bundle: 'club', asset: 'Prefab/UnionNone' },
    UnionRoomFee: { bundle: 'club', asset: 'Prefab/UnionRoomFee' },
    UnionMemberList: { bundle: 'club', asset: 'Prefab/UnionMemberList' },
    UIPromoterAllManager_2: { bundle: 'club', asset: 'Prefab/UnionCaptain' },
    ClubSelect: { bundle: 'club', asset: 'Prefab/ClubSelect' },
    ClubSet: { bundle: 'club', asset: 'Prefab/ClubSet' },
    ClubDynamic: { bundle: 'club', asset: 'Prefab/ClubDynamic' },
    ClubSafeBox: { bundle: 'club', asset: 'Prefab/UnionSafeBox' },
    ClubAddUser: { bundle: 'club', asset: 'Prefab/ClubAddUser' },
    ClubRoom: { bundle: 'club', asset: 'Prefab/ClubRoom' },
    ClubQuickJoinRoom: { bundle: 'club', asset: 'Prefab/ClubQuickJoinRoom' },
    UIPromoterAllReport: { bundle: 'club', asset: 'Prefab/x x x x x xPromoterAllReport' },
    UIPromoterPowerOp: { bundle: 'club', asset: 'Prefab/x x xPromoterPowerOp' },
    UIUserSetBaoMingFei: { bundle: 'club', asset: 'Prefab/UserSelfBaoMingFei' },
    UIUserSelfBaoMingFei: { bundle: 'club', asset: 'Prefab/UserSelfBaoMingFei' },
    ClubUsers: { bundle: 'club', asset: 'Prefab/ClubUsers' },
    ClubFindRoom: { bundle: 'club', asset: 'Prefab/ClubFindRoom' },
    ClubBanDeskMate: { bundle: 'club', asset: 'Prefab/ClubBanDeskMate' },
    UnionMgr: { bundle: 'club', asset: 'Prefab/UnionMgr' },
    UIUnionManager: { bundle: 'club', asset: 'Prefab/UnionMgr' },
    UIUnionManager_2: { bundle: 'club', asset: 'Prefab/UnionMgr' },
    UIUnionYaoQing: { bundle: 'club', asset: 'Prefab/UnionYaoQing' },
});

export function resolveModulePrefabAsset(formPath: string): ModulePrefabRoute | null {
    const formName = formPath.slice(formPath.lastIndexOf('/') + 1);
    return MODULE_PREFAB_BY_FORM[formName] ?? null;
}

/** Refresh warmup uses the same registry as runtime resolution. */
export function listModulePrefabForms(): readonly string[] {
    return Object.keys(MODULE_PREFAB_BY_FORM);
}
