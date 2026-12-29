import { addDoc as sdkAddDoc, setDoc as sdkSetDoc, updateDoc as sdkUpdateDoc, deleteDoc as sdkDeleteDoc, runTransaction as sdkRunTransaction } from "firebase/firestore";
import { guardMutation } from "./read-only-preview";

export * from "firebase/firestore";
export const addDoc = guardMutation(sdkAddDoc);
export const setDoc = guardMutation(sdkSetDoc);
export const updateDoc = guardMutation(sdkUpdateDoc);
export const deleteDoc = guardMutation(sdkDeleteDoc);
export const runTransaction = guardMutation(sdkRunTransaction);
