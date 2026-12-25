// Buliamix Contech Firebase configuration.
// Create a dedicated Firebase project and replace these placeholders before use.
// Never reuse another business's Firebase project configuration in this file.
const liveConfig = {
  apiKey: "YOUR_BULIAMIX_FIREBASE_API_KEY",
  authDomain: "YOUR_BULIAMIX_PROJECT.firebaseapp.com",
  projectId: "YOUR_BULIAMIX_PROJECT_ID",
  messagingSenderId: "YOUR_BULIAMIX_MESSAGING_SENDER_ID",
  appId: "YOUR_BULIAMIX_WEB_APP_ID"
};
const stagingConfig = null;
const onStaging = location.pathname.includes("/staging/");
export const firebaseConfig = onStaging && stagingConfig ? stagingConfig : liveConfig;
export const RECAPTCHA_SITE_KEY = "YOUR_RECAPTCHA_ENTERPRISE_SITE_KEY";
export const WHATSAPP = "YOUR_BUSINESS_WHATSAPP_NUMBER";
