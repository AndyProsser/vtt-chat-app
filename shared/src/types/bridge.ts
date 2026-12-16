/** `bridge.state` (protocol 7), to the whole table: whether an AI helper is connected to this campaign (0.9.4). */
export interface BridgeStateEvent {
  campaignId: string;
  connected: boolean;
}
