"use client";
import { Button } from "@/components/ui/button";

import { useEffect } from "react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { notificationAdded, notificationRemoved } from "@/store/store";

export type SnackbarKind = "success" | "error" | "info";
export function notify(message: string, kind: SnackbarKind = "info") {
  window.dispatchEvent(new CustomEvent("nextrole:snackbar", { detail: { message, kind } }));
}

export function Snackbars() {
  const messages = useAppSelector(state => state.notifications);
  const dispatch = useAppDispatch();
  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const show = (message: string, kind: SnackbarKind) => {
      const action = notificationAdded(message, kind);
      dispatch(action);
      const key = action.payload.id;
      const timer = setTimeout(() => {
        dispatch(notificationRemoved(key));
        timers.delete(timer);
      }, kind === "error" ? 12000 : 6500);
      timers.add(timer);
    };
    const event = (event: Event) => {
      const { message, kind } = (event as CustomEvent).detail;
      show(message, kind);
    };
    // Existing components expose action results through accessible notices.
    const handled = new WeakMap<Element, string>();
    const notices = () => document.querySelectorAll('.notice[role="alert"], .notice[role="status"]').forEach(element => {
      const text = element.textContent?.trim();
      if (text && handled.get(element) !== text) {
        handled.set(element, text);
        show(text, element.getAttribute("role") === "alert" ? "error" : "success");
      }
    });
    const observer = new MutationObserver(notices);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    notices();
    const params = new URLSearchParams(location.search);
    for (const kind of ["success", "error"] as const) {
      const message = params.get(kind);
      if (message) {
        // Redirects without a page notice still receive feedback.
        if (![...document.querySelectorAll('.notice')].some(el => el.textContent?.trim() === message)) show(message, kind);
      }
    }
    const submitted = (event: Event) => {
      if (event.defaultPrevented) return;
      const form = event.target;
      if (form instanceof HTMLFormElement && form.method.toLowerCase() === "post") show("Working…", "info");
    };
    const invalid = () => show("Check the highlighted fields and try again.", "error");
    const offline = () => show("Connection lost. Check your internet before saving.", "error");
    const online = () => show("Connection restored.", "success");
    window.addEventListener("nextrole:snackbar", event);
    document.addEventListener("submit", submitted);
    document.addEventListener("invalid", invalid, true);
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    return () => {
      observer.disconnect();
      timers.forEach(clearTimeout);
      window.removeEventListener("nextrole:snackbar", event);
      document.removeEventListener("submit", submitted);
      document.removeEventListener("invalid", invalid, true);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
    };
  }, [dispatch]);
  return <div className="snackbar-stack" aria-label="Notifications">{messages.map(item => <div key={item.id} className={`snackbar ${item.kind}`} role={item.kind === "error" ? "alert" : "status"}>
    <span>{item.message}</span><Button type="button" aria-label="Dismiss notification" onClick={() => dispatch(notificationRemoved(item.id))}>×</Button>
  </div>)}</div>;
}
