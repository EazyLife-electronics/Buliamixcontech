# BULIAMIX CONTECH

A dedicated application workspace for Buliamix Contech's technology retail and repair business.

This repository uses Buliamix Contech's own brand assets and the dedicated Firebase project `smart-homes-buliamix`. The Firebase web configuration is present; publish and verify the current Firestore rules, and finish the ImageKit and Cloudflare media-worker setup before production use.

## Foundation included

- Customer storefront, product catalogue, cart, checkout and order tracking
- Admin dashboard, product and order management
- Staff access, sales and delivery workflows
- Inventory, stock network, supplier transit and finance modules
- Seasonal themes and Android WebView application
- GitHub Pages and Android build workflows

## Setup and production checks

1. Use the existing dedicated Firebase project `smart-homes-buliamix`; do not create or substitute another project for this application.
2. The Buliamix web app configuration is stored in `firebase-config.js`. Keep it aligned with the Firebase project's Web App settings.
3. Confirm Email/Password and Google Authentication are enabled and the deployed Firestore database is the intended `default` database.
4. Review and publish `firestore.rules` to the existing Firestore database. Verify admin access, customer checkout, staff permissions and order tracking.
5. Complete the Buliamix ImageKit folder and Cloudflare media-worker configuration, including the private worker secret and public key. Never commit private keys.
6. Verify business contact details, product/repair workflows, app identity and deployment URLs before launch.
7. Use GitHub Pages through GitHub Actions and verify the live site and Android WebView after deployment.

## Important isolation rule

Do not connect this application to another business's Firebase project, Firestore database, ImageKit media folder, Cloudflare worker secrets, or Android package identity. This application has its own package identity.

## Development workflow

Work on feature branches, test the preview, and merge into `main` only after verification.
