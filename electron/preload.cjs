const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, cb) {
  if (typeof cb !== 'function') return () => {};
  const listener = (_event, payload) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('obsidianAPI', {
  isElectron: true,
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    maximize: () => ipcRenderer.invoke('window:maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    hideToTray: () => ipcRenderer.invoke('window:hideToTray'),
    showFromTray: () => ipcRenderer.invoke('window:showFromTray'),
    isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
    toggleDevTools: () => ipcRenderer.invoke('window:toggleDevTools'),
    onMaximizedChange: (cb) => subscribe('window:maximized', cb)
  },
  tray: {
    syncState: (snapshot) => ipcRenderer.send('tray:syncState', snapshot),
    onAction: (cb) => subscribe('tray:action', cb)
  },
  system: {
    getInfo: (force = false) => ipcRenderer.invoke('system:info', { force: Boolean(force) }),
    onJavaUpdated: (cb) => subscribe('java:updated', cb),
    pickJava: () => ipcRenderer.invoke('dialog:pickJava'),
    pickDir: () => ipcRenderer.invoke('dialog:pickDir'),
    pickExecutable: () => ipcRenderer.invoke('dialog:pickExecutable'),
    pickSkin: () => ipcRenderer.invoke('dialog:pickSkin'),
    pickImage: () => ipcRenderer.invoke('dialog:pickImage'),
    readMediaAsDataUrl: (url) => ipcRenderer.invoke('system:readMediaAsDataUrl', url),
    pickMrpack: () => ipcRenderer.invoke('dialog:pickMrpack'),
    pickAnyArchive: () => ipcRenderer.invoke('dialog:pickAnyArchive'),
    saveExportFile: (defaultName) => ipcRenderer.invoke('dialog:saveExportFile', defaultName),
    pickWorldArchive: () => ipcRenderer.invoke('dialog:pickWorldArchive'),
    pickWorldDir: () => ipcRenderer.invoke('dialog:pickWorldDir'),
    pickServerJars: () => ipcRenderer.invoke('dialog:pickServerJars'),
    saveWorldBackup: (defaultName) => ipcRenderer.invoke('dialog:saveWorldBackup', defaultName),
    openPath: (targetPath) => ipcRenderer.invoke('shell:openPath', targetPath),
    openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url)
  },
  store: {
    load: () => ipcRenderer.invoke('store:load'),
    save: (data) => ipcRenderer.invoke('store:save', data)
  },
  auth: {
    elyby: (payload) => ipcRenderer.invoke('auth:elyby', payload),
    microsoft: () => ipcRenderer.invoke('auth:microsoft'),
    microsoftRefresh: (payload) => ipcRenderer.invoke('auth:microsoftRefresh', payload),
    oauthCapabilities: () => ipcRenderer.invoke('auth:oauthCapabilities'),
    isOwnerSession: () => ipcRenderer.invoke('auth:isOwnerSession'),
    getOAuthConfig: () => ipcRenderer.invoke('auth:getOAuthConfig'),
    saveOAuthConfig: (payload) => ipcRenderer.invoke('auth:saveOAuthConfig', payload),
    googleReeId: (payload) => ipcRenderer.invoke('auth:googleReeId', payload),
    cloudSyncPull: (payload) => ipcRenderer.invoke('cloud:syncPull', payload),
    cloudSyncPush: (payload) => ipcRenderer.invoke('cloud:syncPush', payload),
    cloudSyncDelete: (payload) => ipcRenderer.invoke('cloud:syncDelete', payload),
    createGrantCode: (payload) => ipcRenderer.invoke('auth:createGrantCode', payload),
    redeemGrantCode: (payload) => ipcRenderer.invoke('auth:redeemGrantCode', payload),
    hasOwnerSigningKey: () => ipcRenderer.invoke('auth:hasOwnerSigningKey'),
    signAdminPayload: (canonicalString) => ipcRenderer.invoke('auth:signAdminPayload', canonicalString),
    exportOwnerSigningKey: (passphrase) => ipcRenderer.invoke('auth:exportOwnerSigningKey', passphrase),
    importOwnerSigningKey: (payload) => ipcRenderer.invoke('auth:importOwnerSigningKey', payload)
  },
  mc: {
    fetchVersions: () => ipcRenderer.invoke('mc:fetchVersions'),
    fetchLoaderVersions: (payload) => ipcRenderer.invoke('mc:fetchLoaderVersions', payload),
    fetchLoaderCompat: () => ipcRenderer.invoke('mc:fetchLoaderCompat'),
    installMrpack: (payload) => ipcRenderer.invoke('mc:installMrpack', payload),
    launch: (payload) => ipcRenderer.invoke('mc:launch', payload),
    kill: () => ipcRenderer.invoke('mc:kill'),
    listMods: (instanceDir) => ipcRenderer.invoke('mc:listMods', instanceDir),
    toggleMod: (payload) => ipcRenderer.invoke('mc:toggleMod', payload),
    deleteMod: (payload) => ipcRenderer.invoke('mc:deleteMod', payload),
    installMod: (payload) => ipcRenderer.invoke('mc:installMod', payload),
    deleteInstance: (payload) => ipcRenderer.invoke('mc:deleteInstance', payload),
    onProgress: (cb) => subscribe('mc:progress', cb),
    onLog: (cb) => subscribe('mc:log', cb),
    onClose: (cb) => subscribe('mc:close', cb)
  },
  horizon: {
    fetchReleases: (gameDir) => ipcRenderer.invoke('horizon:fetchReleases', gameDir),
    install: (payload) => ipcRenderer.invoke('horizon:install', payload),
    status: (gameDir) => ipcRenderer.invoke('horizon:status', gameDir),
    searchMods: (payload) => ipcRenderer.invoke('horizon:searchMods', payload)
  },
  tools: {
    inspectInstance: (instanceDir) => ipcRenderer.invoke('tools:inspectInstance', instanceDir),
    toggleAsset: (payload) => ipcRenderer.invoke('tools:toggleAsset', payload),
    deleteAsset: (payload) => ipcRenderer.invoke('tools:deleteAsset', payload),
    deleteWorld: (payload) => ipcRenderer.invoke('tools:deleteWorld', payload),
    repairInstance: (payload) => ipcRenderer.invoke('tools:repairInstance', payload),
    prepareSandbox: (payload) => ipcRenderer.invoke('tools:prepareSandbox', payload),
    scanJunk: (gameDir) => ipcRenderer.invoke('tools:scanJunk', gameDir),
    cleanJunk: (payload) => ipcRenderer.invoke('tools:cleanJunk', payload),
    exportInstance: (payload) => ipcRenderer.invoke('tools:exportInstance', payload),
    importBundle: (payload) => ipcRenderer.invoke('tools:importBundle', payload),
    startLocalServer: (payload) => ipcRenderer.invoke('tools:startLocalServer', payload),
    stopLocalServer: () => ipcRenderer.invoke('tools:stopLocalServer'),
    fetchMicrosoftProfile: (payload) => ipcRenderer.invoke('tools:fetchMicrosoftProfile', payload),
    setMicrosoftCape: (payload) => ipcRenderer.invoke('tools:setMicrosoftCape', payload),
    uploadMicrosoftSkin: (payload) => ipcRenderer.invoke('tools:uploadMicrosoftSkin', payload),
    installPackFile: (payload) => ipcRenderer.invoke('tools:installPackFile', payload),
    snapshotInstanceForCloud: (payload) => ipcRenderer.invoke('tools:snapshotInstanceForCloud', payload),
    restoreInstanceFromCloud: (payload) => ipcRenderer.invoke('tools:restoreInstanceFromCloud', payload),
    uploadWorldToCloud: (payload) => ipcRenderer.invoke('tools:uploadWorldToCloud', payload),
    syncInstanceWorldsToCloud: (payload) => ipcRenderer.invoke('tools:syncInstanceWorldsToCloud', payload),
    restoreWorldFromCloud: (payload) => ipcRenderer.invoke('tools:restoreWorldFromCloud', payload),
    deleteWorldFromCloud: (payload) => ipcRenderer.invoke('tools:deleteWorldFromCloud', payload),
    searchCurseForge: (payload) => ipcRenderer.invoke('catalog:searchCurseForge', payload),
    resolveCurseForgeFile: (payload) => ipcRenderer.invoke('catalog:resolveCurseForgeFile', payload),
    translateTexts: (payload) => ipcRenderer.invoke('catalog:translateTexts', payload),
    ensureDependencies: (payload) => ipcRenderer.invoke('tools:ensureDependencies', payload),
    publishPublicSkin: (payload) => ipcRenderer.invoke('tools:publishPublicSkin', payload),
    boostInstanceFps: (payload) => ipcRenderer.invoke('tools:boostInstanceFps', payload),
    installPvpPack: (payload) => ipcRenderer.invoke('tools:installPvpPack', payload),
    diagnoseCrash: (payload) => ipcRenderer.invoke('tools:diagnoseCrash', payload),
    syncGameOptions: (payload) => ipcRenderer.invoke('tools:syncGameOptions', payload),
    upsertInstanceServer: (payload) => ipcRenderer.invoke('tools:upsertInstanceServer', payload),
    reconcileInstanceMods: (payload) => ipcRenderer.invoke('tools:reconcileInstanceMods', payload),
    onServerLog: (cb) => subscribe('tools:serverLog', cb),
    onServerStatus: (cb) => subscribe('tools:serverStatus', cb)
  },
  bedrock: {
    fetchVersions: () => ipcRenderer.invoke('bedrock:fetchVersions'),
    getStatus: () => ipcRenderer.invoke('bedrock:getStatus'),
    installVersion: (payload) => ipcRenderer.invoke('bedrock:installVersion', payload),
    launch: (payload) => ipcRenderer.invoke('bedrock:launch', payload)
  },
  server: {
    inspect: (payload) => ipcRenderer.invoke('server:inspect', payload),
    saveProperties: (payload) => ipcRenderer.invoke('server:saveProperties', payload),
    importWorld: (payload) => ipcRenderer.invoke('server:importWorld', payload),
    installWorldUrl: (payload) => ipcRenderer.invoke('server:installWorldUrl', payload),
    backupWorld: (payload) => ipcRenderer.invoke('server:backupWorld', payload),
    resetWorld: (payload) => ipcRenderer.invoke('server:resetWorld', payload),
    installLocalAddons: (payload) => ipcRenderer.invoke('server:installLocalAddons', payload),
    installAddonUrl: (payload) => ipcRenderer.invoke('server:installAddonUrl', payload),
    toggleAddon: (payload) => ipcRenderer.invoke('server:toggleAddon', payload),
    deleteAddon: (payload) => ipcRenderer.invoke('server:deleteAddon', payload),
    start: (payload) => ipcRenderer.invoke('server:start', payload),
    stop: () => ipcRenderer.invoke('server:stop'),
    command: (cmd) => ipcRenderer.invoke('server:command', cmd),
    status: () => ipcRenderer.invoke('server:status'),
    waitReady: (payload) => ipcRenderer.invoke('server:waitReady', payload),
    deleteDir: (payload) => ipcRenderer.invoke('server:deleteDir', payload),
    startTunnel: (payload) => ipcRenderer.invoke('server:startTunnel', payload),
    stopTunnel: () => ipcRenderer.invoke('server:stopTunnel'),
    tunnelStatus: () => ipcRenderer.invoke('server:tunnelStatus'),
    prepareSkinSupport: (payload) => ipcRenderer.invoke('server:prepareSkinSupport', payload),
    syncClientModpack: (payload) => ipcRenderer.invoke('server:syncClientModpack', payload),
    onTunnelStatus: (cb) => subscribe('server:tunnelStatus', cb)
  },
  updates: {
    checkGithub: (payload) => ipcRenderer.invoke('app:checkGithubUpdate', payload),
    downloadAndInstall: (payload) => ipcRenderer.invoke('app:downloadAndInstallUpdate', payload),
    onProgress: (cb) => subscribe('update:downloadProgress', cb)
  },
  economy: {
    workerCall: (payload) => ipcRenderer.invoke('economy:workerCall', payload),
    onVersionBlocked: (cb) => subscribe('app:versionBlocked', cb)
  },
  overlay: {
    showDm: (payload) => ipcRenderer.invoke('overlay:showDm', payload),
    hideDm: () => ipcRenderer.invoke('overlay:hideDm'),
    showCall: (payload) => ipcRenderer.invoke('overlay:showCall', payload),
    hideCall: () => ipcRenderer.invoke('overlay:hideCall'),
    setHotkey: (payload) => ipcRenderer.invoke('overlay:setHotkey', payload),
    onAction: (cb) => subscribe('overlay:action', cb)
  }
});
