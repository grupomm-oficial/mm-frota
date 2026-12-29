import { initializeApp, getApps } from "firebase/app";
import { connectAuthEmulator, getAuth } from "firebase/auth";
import { connectFirestoreEmulator, initializeFirestore } from "firebase/firestore";

// ⚠️ Configuração correta do SEU projeto Firebase
const productionConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

// Homologação nunca usa as credenciais, projeto ou serviços de produção.
export const isFleetEmulator = process.env.NEXT_PUBLIC_MM_FROTA_EMULATOR === "1";
if (isFleetEmulator && process.env.NODE_ENV !== "development") {
  throw new Error("O modo de homologação só pode ser usado no servidor de desenvolvimento.");
}
if (!isFleetEmulator && Object.values(productionConfig).some(value => !value)) {
  throw new Error("Configuração Firebase incompleta. Confira as variáveis do ambiente de build.");
}
const firebaseConfig = isFleetEmulator ? {
  apiKey: "demo-mm-frota-local",
  authDomain: "demo-mm-frota.firebaseapp.com",
  projectId: "demo-mm-frota",
  appId: "demo-mm-frota-local",
} : productionConfig;

const existingApp = getApps().find((candidate) => candidate.name === "[DEFAULT]");
const app = existingApp ?? initializeApp(firebaseConfig);
if (app.options.projectId !== firebaseConfig.projectId) {
  throw new Error("Projeto Firebase divergente do ambiente selecionado.");
}

export const auth = getAuth(app);
export const db = initializeFirestore(app, { experimentalForceLongPolling: true });
if (isFleetEmulator && !existingApp) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", 8085);
}

const existingSecondary = getApps().find((candidate) => candidate.name === "secondary");
const secondaryApp = existingSecondary ?? initializeApp(firebaseConfig, "secondary");
if (secondaryApp.options.projectId !== firebaseConfig.projectId) {
  throw new Error("Projeto Firebase secundário divergente do ambiente selecionado.");
}
export const secondaryAuth = getAuth(secondaryApp);
if (isFleetEmulator && !existingSecondary) {
  connectAuthEmulator(secondaryAuth, "http://127.0.0.1:9099", { disableWarnings: true });
}
