# Secure in-app updater setup

PDF Studio does not embed a GitHub token or an updater private key. The private key must never be committed to this repository, placed in frontend code, or shared in chat.

## One-time signing key generation

On a trusted development machine, generate a Tauri updater key pair:

```sh
npm run tauri signer generate -- -w ~/.tauri/pdf-studio-updater.key
```

Keep the generated private key and its password in a secure password manager / backup. Copy only the public key into the Tauri updater configuration.

## GitHub Actions secrets

Add these repository Actions secrets:

- `TAURI_SIGNING_PRIVATE_KEY`: the full private key content (or supported key path in the runner).
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: the key password, if one was configured.

The release workflow must pass these secrets to Tauri builds. Never print them in workflow logs.

## Enable signed updater

1. Add the official Tauri v2 updater Rust and JavaScript plugins.
2. Register the updater plugin in the Rust app builder.
3. Add the updater permission to the desktop capability.
4. Configure `bundle.createUpdaterArtifacts`, the generated public key, and the stable release endpoint in `tauri.conf.json`.
5. Build signed update artifacts on all three operating systems.
6. Verify signatures and install/rollback behavior in clean virtual machines before enabling one-click updates for users.

## Private repository limitation

The current source repository is private. An installed app without a GitHub credential cannot read its Releases API or download private release assets. Do not embed a personal access token in the app. Before shipping the update checker to other users, choose one of these safe distribution models:

- Publish a public, read-only release feed and public signed installer assets.
- Host a public signed update manifest and installer assets on a trusted static host.
- Implement a proper authenticated GitHub App / OAuth flow if releases must remain private.

The PDF viewer and all document processing remain offline regardless of the chosen update distribution model. Only explicit update checks and user-selected downloads use the network.
