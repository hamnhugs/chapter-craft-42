// Opens the model picker from anywhere, over whatever is on screen. Its own
// tiny module so the chip in Chat doesn't pull the picker's chunk in with it.
import { useSyncExternalStore } from "react";

export interface PickerState { open: boolean; connect: boolean }
let state: PickerState = { open: false, connect: false };
const subs = new Set<() => void>();
const set = (s: PickerState) => { state = s; subs.forEach((f) => f()); };

/** `connect` starts on the OpenRouter sign-in instead of a model's page. */
export const openModelPicker = (opts: { connect?: boolean } = {}) => set({ open: true, connect: !!opts.connect });
export const closeModelPicker = () => set({ open: false, connect: false });
export const useModelPicker = () =>
  useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => state, () => state);
