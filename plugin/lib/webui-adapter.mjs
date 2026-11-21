/** Reuse this process's existing Host; each browser login owns a separate Peer. */
export function createWebUiAdapter(ctx) {
  const connection = ctx.get('connection'), web = ctx.get('webServer');
  const gateway = ctx.get('typertGateway'), modules = ctx.get('clientModules');
  const handler = connection.createSharedFetchHandler('/api');
  const peers = new Set();
  return {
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
