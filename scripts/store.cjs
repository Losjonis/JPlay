'use strict';
// Builds the Microsoft Store package: dist\JPlay <version>.appx
// Identity values come from Partner Center (Product management > Product identity).
const { build } = require('electron-builder');
const fs = require('node:fs');
const path = require('node:path');

// A Windows SDK makeappx.exe, if electron-builder's bundled one fails: own .tools or the Jonis View copy.
for (const kit of [
  path.resolve(__dirname, '../.tools/sdk/bin/10.0.26100.0/x64'),
  path.resolve(__dirname, '../../Jonis Video Capture/.tools/sdk/bin/10.0.26100.0/x64'),
]) {
  if (!process.env.ELECTRON_BUILDER_WINDOWS_KITS_PATH && fs.existsSync(path.join(kit, 'makeappx.exe'))) {
    process.env.ELECTRON_BUILDER_WINDOWS_KITS_PATH = kit;
  }
}

const identityName = process.env.STORE_IDENTITY_NAME || 'JonisApps.JPlay-ScreenMirroring';
const publisher = process.env.STORE_PUBLISHER || 'CN=93FF8E65-82B8-4D04-8685-07593E03BFD2';
const publisherDisplayName = process.env.STORE_PUBLISHER_DISPLAY_NAME || 'Jonis Apps';

build({ win: ['appx'], config: { appx: { identityName, publisher, publisherDisplayName } } })
  .catch((error) => { console.error(error); process.exitCode = 1; });
