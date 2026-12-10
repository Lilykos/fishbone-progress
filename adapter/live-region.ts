// The body-level host for toast live regions, shared by the modal's inert
// background sync (modal.tsx) and the toast announcer (toast.tsx).
//
// Announcements must be heard while a dialog is open. #43 marks every body
// child but the top dialog's layer inert and aria-hidden, so the toast live
// regions live in this body-level layer, which syncModalBackground leaves
// alone. It is visually hidden, never display:none (#59 fix round 1).
export const LIVE_REGION_HOST_ID = "fishbone-progress-live-regions";

export function liveRegionHost(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  let host = document.getElementById(LIVE_REGION_HOST_ID);
  if (!host) {
    host = document.createElement("div");
    host.id = LIVE_REGION_HOST_ID;
    Object.assign(host.style, {
      position: "fixed",
      width: "1px",
      height: "1px",
      padding: "0",
      margin: "-1px",
      overflow: "hidden",
      clip: "rect(0 0 0 0)",
      whiteSpace: "nowrap",
      border: "0",
      pointerEvents: "none",
    });
    document.body.append(host);
  }
  return host;
}
