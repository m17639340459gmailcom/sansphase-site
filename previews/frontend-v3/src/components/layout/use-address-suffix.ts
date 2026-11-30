"use client";

import { useSyncExternalStore } from "react";

export function readAddressSuffix() {
  return window.location.search + window.location.hash;
}

function subscribeToAddress(notify: () => void) {
  const navigation = (window as Window & { navigation?: EventTarget }).navigation;
  if (navigation) {
    navigation.addEventListener("currententrychange", notify);
    return () => navigation.removeEventListener("currententrychange", notify);
  }
  window.addEventListener("popstate", notify);
  window.addEventListener("hashchange", notify);
  return () => {
    window.removeEventListener("popstate", notify);
    window.removeEventListener("hashchange", notify);
  };
}

export function useAddressSuffix() {
  return useSyncExternalStore(subscribeToAddress, readAddressSuffix, () => "");
}
