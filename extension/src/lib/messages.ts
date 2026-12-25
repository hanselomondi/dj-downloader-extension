/** Messages the side panel sends to the background service worker. */
export interface HelperStatusRequest {
  kind: 'helperStatus';
}

export type PanelRequest = HelperStatusRequest;

export function isPanelRequest(message: unknown): message is PanelRequest {
  return (
    typeof message === 'object' &&
    message !== null &&
    (message as Record<string, unknown>).kind === 'helperStatus'
  );
}
