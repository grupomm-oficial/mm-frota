import { createUserWithEmailAndPassword as sdkCreateUser, deleteUser as sdkDeleteUser, updatePassword as sdkUpdatePassword, sendPasswordResetEmail as sdkResetEmail } from "firebase/auth";
import { guardMutation } from "./read-only-preview";

export * from "firebase/auth";
export const createUserWithEmailAndPassword = guardMutation(sdkCreateUser);
export const deleteUser = guardMutation(sdkDeleteUser);
export const updatePassword = guardMutation(sdkUpdatePassword);
export const sendPasswordResetEmail = guardMutation(sdkResetEmail);
