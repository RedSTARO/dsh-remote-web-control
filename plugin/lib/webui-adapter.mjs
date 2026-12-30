import { AsyncLocalStorage } from 'node:async_hooks';

/** Reuse this process's existing Host; each browser login owns a separate Peer. */
export function createWebUiAdapter(ctx) {
  const connection = ctx.get('connection'), web = ctx.get('webServer');
  const gateway = ctx.get('typertGateway'), modules = ctx.get('clientModules');
  const handler = connection.createSharedFetchHandler('/api');
  const peers = new Set();
  // The same Host also renders the Desktop UI. Mark only this listener's Peers
  // through the normal index boot pipeline, before any Client plugin activates.
  ctx.on('webserver/index-inject', (table, peer) => {
    if (peers.has(peer)) table.push({ kind: 'global', name: '__DSH_REMOTE_WEB__', value: true });
  });
  return {
    registerListener(register) {
      // Only listen() creates an independent event source. Do not detach an RPC,
      // configuration write, or the caller that is still activating the plugin.
      const hmr = ctx.get('hmr');
      if (typeof hmr?.withoutTransaction === 'function') return hmr.withoutTransaction(register);
      if (typeof hmr?.runExclusive !== 'function') return register(); // No transactional hot reload.
      // Stock DSH uses this store for runExclusive's nesting check. As in its
      // own watchConfig(), exit just that store while registering the listener.
      // Delaying listen() would still inherit the transaction, even after commit.
      const transaction = hmr.executing;
      if (transaction instanceof AsyncLocalStorage) return transaction.exit(register);
      throw new Error('DSH HMR 不支持隔离远程监听器，请检查插件兼容性');
    },
    createPeer() {
      const peer = connection.createPeer({ principal: { kind: 'owner' }, interactions: 'answer' });
      peers.add(peer); return peer;
    },
    async releasePeer(peer) { peers.delete(peer); await peer.dispose(); },
    requestBodyMode: request => handler.requestBodyMode(request),
    fetch: (request, peer) => handler.fetch(request, peer),
    readResource: (request, peer) => web.readResource(request, peer),
    openStream: (endpoint, payload, uplink, peer, signal) => gateway.wireStream.open(endpoint, payload, uplink, peer, signal),
    failure: error => gateway.wireStream.failure(error),
    graph: () => modules.graph(),
    onGraphChanged: fn => modules.onGraphChanged(fn),
    onRebuilt: fn => modules.onRebuilt(fn),
    async dispose() { await Promise.allSettled([...peers].map(peer => peer.dispose())); peers.clear(); },
  };
}
