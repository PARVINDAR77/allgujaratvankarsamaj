const fs = require('fs');
const path = require('path');

const NEW_TAG = '20261215_mobile_onetime_login_all_filters_v91';

const htmlFiles = [
  path.join(__dirname, '../application/build/web/index.html'),
  path.join(__dirname, '../application/web/index.html')
];

for (const f of htmlFiles) {
  if (fs.existsSync(f)) {
    let content = fs.readFileSync(f, 'utf8');
    // Replace CURRENT_BUILD
    content = content.replace(/var CURRENT_BUILD = '[^']+';/, `var CURRENT_BUILD = '${NEW_TAG}';`);
    // Replace bootstrap src
    content = content.replace(/flutter_bootstrap\.js\?v=[^"']*/, `flutter_bootstrap.js?v=${NEW_TAG}`);
    // Replace auto-reload session storage tag
    content = content.replace(/build_auto_reloaded_[a-zA-Z0-9_]+/g, `build_auto_reloaded_${NEW_TAG}`);
    fs.writeFileSync(f, content, 'utf8');
    console.log(`[PASS] Updated cache tags in ${f}`);
  }
}

const jsFiles = [
  path.join(__dirname, '../application/build/web/flutter_bootstrap.js'),
  path.join(__dirname, '../application/web/flutter_bootstrap.js')
];

for (const f of jsFiles) {
  if (fs.existsSync(f)) {
    let content = fs.readFileSync(f, 'utf8');
    content = content.replace(/main\.dart\.js\?v=[^"'\\]*/g, `main.dart.js?v=${NEW_TAG}`);
    if (!content.includes(`main.dart.js?v=${NEW_TAG}`)) {
      content = content.replace(/main\.dart\.js/g, `main.dart.js?v=${NEW_TAG}`);
    }
    fs.writeFileSync(f, content, 'utf8');
    console.log(`[PASS] Updated cache query in ${f}`);
  }
}

// Update version.json
const verFiles = [
  path.join(__dirname, '../application/build/web/version.json'),
  path.join(__dirname, '../application/web/version.json')
];

for (const f of verFiles) {
  fs.writeFileSync(f, JSON.stringify({
    app_name: 'application',
    version: '1.0.22',
    build_number: '23',
    package_name: 'application'
  }, null, 2), 'utf8');
  console.log(`[PASS] Updated ${f} to 1.0.22+23`);
}

// Copy main.dart.js to main_dart_live.js
const srcMain = path.join(__dirname, '../application/build/web/main.dart.js');
const dstMain = path.join(__dirname, '../main_dart_live.js');
if (fs.existsSync(srcMain)) {
  fs.copyFileSync(srcMain, dstMain);
  console.log(`[PASS] Synchronized ${srcMain} -> ${dstMain}`);
}

console.log('=== Web Cache Buster Successfully Bumped to ' + NEW_TAG + ' ===');
