# Buliamix Contech Android app

Buliamix Contech is packaged as a lightweight Android WebView app. The live website remains the source of truth for products, prices, orders and storefront content.

## Website
The app opens:

https://raw.githack.com/EazyLife-electronics/Buliamixcontech/main/index.html

Website changes appear in the app when the page is refreshed or reopened. Changes to the native wrapper, app identity, permissions or native integrations require a new APK.

## Build
GitHub Actions builds an installable debug APK on pushes that change Android source or when manually dispatched.

1. Open the repository's **Actions** tab.
2. Select **Build Buliamix Android APK**.
3. Open the successful run.
4. Download the **buliamix-android-debug** artifact and extract the APK.

The debug APK is intended for testing and direct installation. A signed release build for wider distribution will be configured separately when the app is ready for release.

## Current scope
- Live website in Android WebView.
- JavaScript, local web storage and cookies enabled for the storefront and Firebase web session.
- Android back button follows website history.
- External phone, email and off-site links open in their relevant apps/browser.
- File picker support for website upload controls.
- Basic offline/retry screen.
- The Android package identity is `com.buliamixcontech.app`. The app uses Buliamix's dedicated Firebase project. Complete and verify the Buliamix media-worker/ImageKit configuration before release.

## Authentication note
Email/password Firebase authentication is expected to work through the website. Google OAuth popup flows are commonly blocked inside embedded WebViews by Google. Before public release, Google sign-in should be tested on-device and, if blocked, connected to native Android Google authentication or an external-browser sign-in flow. Do not treat the first debug APK as release-ready until both sign-in methods and checkout have been tested.
