interface TauriInternals {
  invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  transformCallback: (callback: (payload: any) => void, once?: boolean) => number;
}

function getTauriInternals(): TauriInternals | null {
  if (typeof window === 'undefined') return null;
  const internals = (window as any).__TAURI_INTERNALS__;
  if (!internals || typeof internals.invoke !== 'function' || typeof internals.transformCallback !== 'function') {
    return null;
  }
  return internals as TauriInternals;
}

function tauriInvoke<T = any>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const internals = getTauriInternals();
  if (!internals) {
    return Promise.reject(new Error('Tauri runtime not available'));
  }
  return internals.invoke<T>(cmd, args);
}

function tauriSubscribe<T = any>(eventName: string, cb: (payload: T) => void): () => void {
  const internals = getTauriInternals();
  if (!internals) return () => {};
  let disposed = false;
  const handler = internals.transformCallback((evt: { payload?: T } | T) => {
    if (disposed) return;
    const payload =
      evt && typeof evt === 'object' && 'payload' in (evt as Record<string, unknown>)
        ? (evt as { payload: T }).payload
        : (evt as T);
    cb(payload);
  });
  const listenPromise = internals.invoke<number>('plugin:event|listen', {
    event: eventName,
    target: { kind: 'Any' },
    handler
  });
  return () => {
    disposed = true;
    listenPromise
      .then((eventId) =>
        internals.invoke('plugin:event|unlisten', {
          event: eventName,
          eventId
        })
      )
      .catch(() => {});
  };
}

export function isTauriRuntime(): boolean {
  return getTauriInternals() !== null;
}

export function installTauriBridge(): void {
  if (typeof window === 'undefined') return;
  if ((window as any).obsidianAPI) return;
  if (!isTauriRuntime()) return;

  (window as any).obsidianAPI = {
    isElectron: true,
    isTauri: true,
    window: {
      minimize: () => tauriInvoke('window_minimize'),
      maximize: () => tauriInvoke('window_maximize'),
      close: () => tauriInvoke('window_close'),
      hideToTray: () => tauriInvoke('window_hide_to_tray'),
      showFromTray: () => tauriInvoke('window_show_from_tray'),
      isMaximized: () => tauriInvoke('window_is_maximized'),
      toggleDevTools: () => tauriInvoke('window_toggle_devtools'),
      onMaximizedChange: (cb: (isMaximized: boolean) => void) => tauriSubscribe('window:maximized', cb)
    },
    tray: {
      syncState: (snapshot: unknown) => {
        tauriInvoke('tray_sync_state', { snapshot }).catch(() => {});
      },
      onAction: (cb: (action: any) => void) => tauriSubscribe('tray:action', cb)
    },
    system: {
      getInfo: () => tauriInvoke('system_info'),
      pickJava: () => tauriInvoke('dialog_pick_java'),
      pickDir: () => tauriInvoke('dialog_pick_dir'),
      pickExecutable: () => tauriInvoke('dialog_pick_executable'),
      pickSkin: () => tauriInvoke('dialog_pick_skin'),
      pickImage: () => tauriInvoke('dialog_pick_image'),
      pickMrpack: () => tauriInvoke('dialog_pick_mrpack'),
      pickAnyArchive: () => tauriInvoke('dialog_pick_any_archive'),
      saveExportFile: (defaultName?: string) => tauriInvoke('dialog_save_export_file', { defaultName }),
      pickWorldArchive: () => tauriInvoke('dialog_pick_world_archive'),
      pickWorldDir: () => tauriInvoke('dialog_pick_world_dir'),
      pickServerJars: () => tauriInvoke('dialog_pick_server_jars'),
      saveWorldBackup: (defaultName?: string) => tauriInvoke('dialog_save_world_backup', { defaultName }),
      openPath: (targetPath: string) => tauriInvoke('shell_open_path', { targetPath }),
      openExternal: (url: string) => tauriInvoke('shell_open_external', { url })
    },
    store: {
      load: () => tauriInvoke('store_load'),
      save: (data: unknown) => tauriInvoke('store_save', { data })
    },
    auth: {
      elyby: (payload: unknown) => tauriInvoke('auth_elyby', { payload }),
      microsoft: () => tauriInvoke('auth_microsoft'),
      microsoftRefresh: (payload: unknown) => tauriInvoke('auth_microsoft_refresh', { payload }),
      oauthCapabilities: () => tauriInvoke('auth_oauth_capabilities'),
      isOwnerSession: () => tauriInvoke('auth_is_owner_session'),
      getOAuthConfig: () => tauriInvoke('auth_get_oauth_config'),
      saveOAuthConfig: (payload: unknown) => tauriInvoke('auth_save_oauth_config', { payload }),
      googleReeId: (payload?: unknown) => tauriInvoke('auth_google_ree_id', { payload }),
      cloudSyncPull: (payload: unknown) => tauriInvoke('cloud_sync_pull', { payload }),
      cloudSyncPush: (payload: unknown) => tauriInvoke('cloud_sync_push', { payload }),
      cloudSyncDelete: (payload: unknown) => tauriInvoke('cloud_sync_delete', { payload }),
      createGrantCode: (payload: unknown) => tauriInvoke('auth_create_grant_code', { payload }),
      redeemGrantCode: (payload: unknown) => tauriInvoke('auth_redeem_grant_code', { payload }),
      hasOwnerSigningKey: () => tauriInvoke('auth_has_owner_signing_key'),
      signAdminPayload: (canonicalString: string) => tauriInvoke('auth_sign_admin_payload', { canonicalString }),
      exportOwnerSigningKey: (passphrase: string) => tauriInvoke('auth_export_owner_signing_key', { passphrase }),
      importOwnerSigningKey: (payload: unknown) => tauriInvoke('auth_import_owner_signing_key', { payload })
    },
    mc: {
      fetchVersions: () => tauriInvoke('mc_fetch_versions'),
      fetchLoaderVersions: (payload: unknown) => tauriInvoke('mc_fetch_loader_versions', { payload }),
      fetchLoaderCompat: () => tauriInvoke('mc_fetch_loader_compat'),
      installMrpack: (payload: unknown) => tauriInvoke('mc_install_mrpack', { payload }),
      launch: (payload: unknown) => tauriInvoke('mc_launch', { payload }),
      kill: () => tauriInvoke('mc_kill'),
      listMods: (instanceDir: string) => tauriInvoke('mc_list_mods', { instanceDir }),
      toggleMod: (payload: unknown) => tauriInvoke('mc_toggle_mod', { payload }),
      deleteMod: (payload: unknown) => tauriInvoke('mc_delete_mod', { payload }),
      installMod: (payload: unknown) => tauriInvoke('mc_install_mod', { payload }),
      onProgress: (cb: (p: any) => void) => tauriSubscribe('mc:progress', cb),
      onLog: (cb: (line: any) => void) => tauriSubscribe('mc:log', cb),
      onClose: (cb: (code: any) => void) => tauriSubscribe('mc:close', cb)
    },
    horizon: {
      fetchReleases: (gameDir?: string) => tauriInvoke('horizon_fetch_releases', { gameDir }),
      install: (payload: unknown) => tauriInvoke('horizon_install', { payload }),
      status: (gameDir?: string) => tauriInvoke('horizon_status', { gameDir }),
      searchMods: (payload: unknown) => tauriInvoke('horizon_search_mods', { payload })
    },
    tools: {
      inspectInstance: (instanceDir: string) => tauriInvoke('tools_inspect_instance', { instanceDir }),
      toggleAsset: (payload: unknown) => tauriInvoke('tools_toggle_asset', { payload }),
      deleteAsset: (payload: unknown) => tauriInvoke('tools_delete_asset', { payload }),
      deleteWorld: (payload: unknown) => tauriInvoke('tools_delete_world', { payload }),
      repairInstance: (payload: unknown) => tauriInvoke('tools_repair_instance', { payload }),
      prepareSandbox: (payload: unknown) => tauriInvoke('tools_prepare_sandbox', { payload }),
      scanJunk: (gameDir?: string) => tauriInvoke('tools_scan_junk', { gameDir }),
      cleanJunk: (payload: unknown) => tauriInvoke('tools_clean_junk', { payload }),
      exportInstance: (payload: unknown) => tauriInvoke('tools_export_instance', { payload }),
      importBundle: (payload: unknown) => tauriInvoke('tools_import_bundle', { payload }),
      startLocalServer: (payload: unknown) => tauriInvoke('tools_start_local_server', { payload }),
      stopLocalServer: () => tauriInvoke('tools_stop_local_server'),
      fetchMicrosoftProfile: (payload: unknown) => tauriInvoke('tools_fetch_microsoft_profile', { payload }),
      setMicrosoftCape: (payload: unknown) => tauriInvoke('tools_set_microsoft_cape', { payload }),
      uploadMicrosoftSkin: (payload: unknown) => tauriInvoke('tools_upload_microsoft_skin', { payload }),
      installPackFile: (payload: unknown) => tauriInvoke('tools_install_pack_file', { payload }),
      searchCurseForge: (payload: unknown) => tauriInvoke('catalog_search_curseforge', { payload }),
      publishPublicSkin: (payload: unknown) => tauriInvoke('tools_publish_public_skin', { payload }),
      boostInstanceFps: (payload: unknown) => tauriInvoke('tools_boost_instance_fps', { payload }),
      installPvpPack: (payload: unknown) => tauriInvoke('tools_install_pvp_pack', { payload }),
      diagnoseCrash: (payload: unknown) => tauriInvoke('tools_diagnose_crash', { payload }),
      syncGameOptions: (payload: unknown) => tauriInvoke('tools_sync_game_options', { payload }),
      onServerLog: (cb: (line: any) => void) => tauriSubscribe('tools:serverLog', cb),
      onServerStatus: (cb: (status: any) => void) => tauriSubscribe('tools:serverStatus', cb)
    },
    bedrock: {
      fetchVersions: () => tauriInvoke('bedrock_fetch_versions'),
      getStatus: () => tauriInvoke('bedrock_get_status'),
      installVersion: (payload: unknown) => tauriInvoke('bedrock_install_version', { payload }),
      launch: (payload: unknown) => tauriInvoke('bedrock_launch', { payload })
    },
    server: {
      inspect: (payload: unknown) => tauriInvoke('server_inspect', { payload }),
      saveProperties: (payload: unknown) => tauriInvoke('server_save_properties', { payload }),
      importWorld: (payload: unknown) => tauriInvoke('server_import_world', { payload }),
      installWorldUrl: (payload: unknown) => tauriInvoke('server_install_world_url', { payload }),
      backupWorld: (payload: unknown) => tauriInvoke('server_backup_world', { payload }),
      resetWorld: (payload: unknown) => tauriInvoke('server_reset_world', { payload }),
      installLocalAddons: (payload: unknown) => tauriInvoke('server_install_local_addons', { payload }),
      installAddonUrl: (payload: unknown) => tauriInvoke('server_install_addon_url', { payload }),
      toggleAddon: (payload: unknown) => tauriInvoke('server_toggle_addon', { payload }),
      deleteAddon: (payload: unknown) => tauriInvoke('server_delete_addon', { payload }),
      start: (payload: unknown) => tauriInvoke('server_start', { payload }),
      stop: () => tauriInvoke('server_stop'),
      command: (cmd: string) => tauriInvoke('server_command', { cmd }),
      status: () => tauriInvoke('server_status'),
      deleteDir: (payload: unknown) => tauriInvoke('server_delete_dir', { payload }),
      startTunnel: (payload: unknown) => tauriInvoke('server_start_tunnel', { payload }),
      stopTunnel: () => tauriInvoke('server_stop_tunnel'),
      tunnelStatus: () => tauriInvoke('server_tunnel_status'),
      onTunnelStatus: (cb: (st: any) => void) => tauriSubscribe('server:tunnelStatus', cb)
    }
  };
}
