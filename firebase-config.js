// Buliamix Contech Firebase configuration.
// Dedicated Firebase project: smart-homes-buliamix.
// Keep this project's app data, Authentication users, Firestore rules and collections
// separate from ÀtẹMart and EazyLife. Firebase web config values identify the project;
// enforce access through Firebase Authentication and Firestore Security Rules.
const liveConfig = {
  apiKey: "AIzaSyDg3BtX-5K7MH4yv10oDbsmZIZZUXxKab4",
  authDomain: "smart-homes-buliamix.firebaseapp.com",
  databaseURL: "https://smart-homes-buliamix-default-rtdb.firebaseio.com",
  projectId: "smart-homes-buliamix",
  storageBucket: "smart-homes-buliamix.firebasestorage.app",
  messagingSenderId: "397418885314",
  appId: "1:397418885314:web:f28c9d44023432d3b94b5b",
  measurementId: "G-7PM9F03PKC"
};
const stagingConfig = null;
const onStaging = location.pathname.includes("/staging/");
export const firebaseConfig = onStaging && stagingConfig ? stagingConfig : liveConfig;
export const RECAPTCHA_SITE_KEY = "YOUR_RECAPTCHA_ENTERPRISE_SITE_KEY";
export const WHATSAPP = "2349152755918";
