# BULIAMIX CONTECH

A dedicated application workspace for Buliamix Contech's technology retail and repair business.

This repository is configured with Buliamix Contech's own brand assets. Its Firebase project, ImageKit folders and Cloudflare media worker must be configured before production use.

## Foundation included

- Customer storefront, product catalogue, cart, checkout and order tracking
- Admin dashboard, product and order management
- Staff access, sales and delivery workflows
- Inventory, stock network, supplier transit and finance modules
- Seasonal themes and Android WebView application
- GitHub Pages and Android build workflows

## Setup before deployment

1. Create a dedicated Firebase project for Buliamix Contech.
2. Configure its own Firebase web app and authentication providers.
3. Update `firebase-config.js` with the new project's public web configuration.
4. Publish the adapted `firestore.rules` to the new Firestore database.
5. Configure a separate ImageKit folder and Cloudflare media worker. Do not reuse any other business's worker secrets or media folders.
6. Verify the business details, app identity and deployment URLs before launch.
7. Enable GitHub Pages using GitHub Actions after the deployment workflow and base paths have been reviewed.

## Important isolation rule

Do not connect this application to another business's Firebase project, Firestore database, ImageKit media folder, Cloudflare worker secrets, or Android package identity. This application has its own package identity.

## Development workflow

Work on feature branches, test the preview, and merge into `main` only after verification.
