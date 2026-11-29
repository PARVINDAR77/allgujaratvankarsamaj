const fs = require('fs');
const path = require('path');

const bundlePath = path.join(__dirname, '../application/build/web/main.dart.js');
const livePath = path.join(__dirname, '../main_dart_live.js');

function patchFile(targetPath) {
  if (!fs.existsSync(targetPath)) {
    console.log('Skipping missing file:', targetPath);
    return;
  }
  console.log('=== Patching', targetPath, '===');
  let content = fs.readFileSync(targetPath, 'utf8');
  let replacements = 0;

  function doReplace(pattern, replacement, desc) {
    if (typeof pattern === 'string') {
      if (content.includes(pattern)) {
        content = content.replace(pattern, replacement);
        replacements++;
        console.log(`[PASS] ${desc}`);
      } else {
        console.warn(`[WARN] Pattern not found: ${desc}`);
      }
    } else if (pattern instanceof RegExp) {
      if (pattern.test(content)) {
        content = content.replace(pattern, replacement);
        replacements++;
        console.log(`[PASS] ${desc}`);
      } else {
        console.warn(`[WARN] RegExp not found: ${desc}`);
      }
    }
  }

  // 1. Create Profile: Remove WhatsApp Field
  doReplace(
    'j.push(f.FR(u.cF,"Enter 10-digit WhatsApp / Alt Phone...",B.Ek,A.a([o,new A.iY(10,e)],n),B.f7,new A.aOn(f)))\n',
    '',
    'Create Profile: Remove WhatsApp field'
  );

  // 2. Edit Profile: Remove WhatsApp Field
  doReplace(
    'n=c1.b5\nif(n==null)n=c2.y1\nf.push(c1.Fy(u.cF,"Enter 10-digit WhatsApp / Alt Phone...",B.Ek,n,A.a([m,new A.iY(10,a0)],l),B.f7,new A.aSq(c1)))\n',
    '',
    'Edit Profile: Remove WhatsApp field'
  );

  // 3. Create Profile: Replace Area / Society / Landmark with Village / City
  doReplace(
    'j.push(f.h9(u.e_,"Enter Area / Society / Landmark...",B.EI,new A.aOp(f)))',
    'j.push(f.h9("Village / City (\\u0a97\\u0abe\\u0aae / \\u0ab6\\u0ab9\\u0ac7\\u0ab0)","Enter Village / City (\\u0a97\\u0abe\\u0aae \\u0a85\\u0aa5\\u0ab5\\u0abe \\u0ab6\\u0ab9\\u0ac7\\u0ab0\\u0aa8\\u0ac1\\u0a82 \\u0aa8\\u0abe\\u0aae)...",B.EI,new A.aOp(f)))',
    'Create Profile: Area -> Village / City'
  );

  // 4. Edit Profile: Replace Area / Society / Landmark with Village / City
  doReplace(
    'f.push(c1.il(u.e_,"Enter Area / Society / Landmark...",B.EI,c1.cb,new A.aSs(c1)))',
    'f.push(c1.il("Village / City (\\u0a97\\u0abe\\u0aae / \\u0ab6\\u0ab9\\u0ac7\\u0ab0)","Enter Village / City (\\u0a97\\u0abe\\u0aae \\u0a85\\u0aa5\\u0ab5\\u0abe \\u0ab6\\u0ab9\\u0ac7\\u0ab0\\u0aa8\\u0ac1\\u0a82 \\u0aa8\\u0abe\\u0aae)...",B.EI,c1.cb,new A.aSs(c1)))',
    'Edit Profile: Area -> Village / City'
  );

  // 5. Update constant string u.e_ to Village / City (ગામ / શહેર)
  doReplace(
    'e_:"Area / Society / Landmark (\\u0ab8\\u0acb\\u0ab8\\u0abe\\u0aaf\\u0a9f\\u0ac0 / \\u0ab5\\u0abf\\u0ab8\\u0acd\\u0aa4\\u0abe\\u0ab0 / \\u0ab2\\u0ac7\\u0aa8\\u0acd\\u0aa1\\u0aae\\u0abe\\u0ab0\\u0acd\\u0a95)"',
    'e_:"Village / City (\\u0a97\\u0abe\\u0aae / \\u0ab6\\u0ab9\\u0ac7\\u0ab0)"',
    'Global constant: u.e_ -> Village / City'
  );

  // 6. Create Profile: Remove Pincode field
  doReplace(
    'j.push(f.FR("Pincode / Zip Code (\\u0aaa\\u0ac0\\u0aa8\\u0a95\\u0acb\\u0aa1 - 6 \\u0a85\\u0a82\\u0a95)","Enter 6-digit Pincode",B.EO,A.a([o,new A.iY(6,e)],n),B.rz,new A.aOx(f)))\n',
    '',
    'Create Profile: Remove Pincode field'
  );

  // 7. Edit Profile: Remove Pincode field
  doReplace(
    'n=c1.aA\nif(n==null)n=c2.go\nf.push(c1.Fy("Pincode / Zip Code (\\u0aaa\\u0ac0\\u0aa8\\u0a95\\u0acb\\u0aa1 - 6 \\u0a85\\u0a82\\u0a95)","Enter 6-digit Pincode",B.EO,n,A.a([m,new A.iY(6,a0)],l),B.rz,new A.aSC(c1)))\n',
    '',
    'Edit Profile: Remove Pincode field'
  );

  // 8. Create Profile: Remove Mother\'s Name & Mother\'s Occupation
  doReplace(
    'j.push(f.h9(u.f2,u.d3,B.Fm,new A.aOQ(f)))\nj.push(f.h9("Mother\'s Occupation (\\u0aae\\u0abe\\u0aa4\\u0abe\\u0aa8\\u0acb \\u0ab5\\u0acd\\u0aaf\\u0ab5\\u0ab8\\u0abe\\u0aaf)",u.d,B.ey,new A.aOR(f)))\n',
    '',
    'Create Profile: Remove Mother Name & Mother Occupation'
  );

  // 9. Edit Profile: Remove Mother\'s Name & Mother\'s Occupation
  doReplace(
    'p=c1.dq\nif(p==null)p=c2.rx\nf.push(c1.il(u.f2,u.d3,B.Fm,p,new A.aSV(c1)))\np=c1.bI\nif(p==null)p=c2.ry\nf.push(c1.il("Mother\'s Occupation (\\u0aae\\u0abe\\u0aa4\\u0abe\\u0aa8\\u0acb \\u0ab5\\u0acd\\u0aaf\\u0ab5\\u0ab8\\u0abe\\u0aaf)",u.d,B.ey,p,new A.aSW(c1)))\n',
    '',
    'Edit Profile: Remove Mother Name & Mother Occupation'
  );

  // 10. Create Profile: Remove Siblings
  doReplace(
    'j.push(f.h9("Brothers & Sisters (\\u0aad\\u0abe\\u0a88-\\u0aac\\u0ab9\\u0ac7\\u0aa8\\u0aa8\\u0ac0 \\u0ab5\\u0abf\\u0a97\\u0aa4)","Enter Brothers & Sisters (\\u0aad\\u0abe\\u0a88-\\u0aac\\u0ab9\\u0ac7\\u0aa8\\u0aa8\\u0ac0 \\u0ab5\\u0abf\\u0a97\\u0aa4)",B.mO,new A.aOT(f)))\n',
    '',
    'Create Profile: Remove Siblings'
  );

  // 11. Edit Profile: Remove Siblings
  doReplace(
    'f.push(c1.ard())\n',
    '',
    'Edit Profile: Remove Siblings'
  );

  // 12. Create Profile: Remove Mama\'s Village
  doReplace(
    'j.push(f.h9(u.gl,"Enter Mama\'s Village / Mosal...",B.wu,new A.aOU(f)))\n',
    '',
    'Create Profile: Remove Mama\'s Village'
  );

  // 13. Edit Profile: Remove Mama\'s Village
  doReplace(
    'l=c1.bq\np=l==null?c2.x2:l\nf.push(c1.il(u.gl,"Enter Mama\'s Village / Mosal...",B.wu,p,new A.aSY(c1)))\n',
    '',
    'Edit Profile: Remove Mama\'s Village'
  );

  // 14. Document Verification Box: Remove ID Card Number from Create Profile
  doReplace(
    'return A.h(i,A.u(A.a([q,B.a0,B.TK,B.U,b,B.a0,a1,B.a3,r,B.U,a0,B.S,o,B.a0,A.r(',
    'return A.h(i,A.u(A.a([q,B.a0,B.TK,B.U,b,B.S,a0,B.S,o,B.a0,A.r(',
    'Create Profile: Document verification box remove ID card number field'
  );

  // 15. Document Verification Box: Remove ID Card Number from Edit Profile
  doReplace(
    'return A.h(a3,A.u(A.a([f,B.a0,B.TK,B.U,o,B.a0,l,B.a3,j,B.U,m,B.S,d,B.a0,A.r(',
    'return A.h(a3,A.u(A.a([f,B.a0,B.TK,B.U,o,B.S,m,B.S,d,B.a0,A.r(',
    'Edit Profile: Document verification box remove ID card number field'
  );

  // 16. Neutralize Alt Phone validation in Create Profile submit
  doReplace(
    'if(f4.length!==0){e=A.b9("^[6-9]\\d{9}$",!0,!1,!1)\ne=!e.b.test(f4)}else e=!1\nif(e){n.c.P(t.q).f.aY(B.RI)\ns=1\nbreak}',
    'if(!1){}',
    'Create Profile Submit: Neutralize Alt Phone validation'
  );

  // 17. Neutralize Alt Phone validation in Edit Profile submit
  doReplace(
    'if(J.bp(a7)!==0){c0=A.b9("^[6-9]\\d{9}$",!0,!1,!1)\nc0=!c0.b.test(a7)}else c0=!1\nif(c0){c3.P(t.q).f.aY(B.RI)\ns=1\nbreak}',
    'if(!1){}',
    'Edit Profile Submit: Neutralize Alt Phone validation'
  );

  // 18. Neutralize Pincode validation in Create Profile submit
  doReplace(
    'if(f7.length!==0){e=A.b9("^\\d{6}$",!0,!1,!1)\ne=!e.b.test(f7)}else e=!1\nif(e){n.c.P(t.q).f.aY(B.RM)\ns=1\nbreak}',
    'if(!1){}',
    'Create Profile Submit: Neutralize Pincode validation'
  );

  // 19. Neutralize Pincode validation in Edit Profile submit
  const editPincodePattern = /if\(J\.bp\((b0|a[0-9])\)!==0\)\{c0=A\.b9\("\^\\\\d\{6\}\$",!0,!1,!1\)\s*c0=!c0\.b\.test\(\1\)\}else c0=!1\s*if\(c0\)\{c3\.P\(t\.q\)\.f\.aY\(B\.RM\)\s*s=1\s*break\}/;
  doReplace(
    editPincodePattern,
    'if(!1){}',
    'Edit Profile Submit: Neutralize Pincode validation'
  );

  // 20. Neutralize ID Proof Number empty check in Create Profile submit
  const createIdNumValidation = /if\(B\.b\.D\(n\.Q\)\.length===0\)\{f1=n\.c\.P\(t\.q\)\.f\s*e=n\.z\s*f1\.aY\(A\.e1\(null,null,null,B\.df,null,B\.y,null,A\.l\("\\u0a95\\u0ac3\\u0aaa\\u0abe \\u0a95\\u0ab0\\u0ac0\\u0aa8\\u0ac7 "\+e\+" \\u0aa8\\u0acb \\u0aa8\\u0a82\\u0aac\\u0ab0 \\u0aa6\\u0abe\\u0a96\\u0ab2 \\u0a95\\u0ab0\\u0acb \(Please enter "\+e\+" number\)",null,null,null,null,null,null,null,null\),null,B\.al,null,null,null,null,null,null,null,null,null,null\)\)\s*s=1\s*break\}/;
  doReplace(
    createIdNumValidation,
    'if(!1){}',
    'Create Profile Submit: Neutralize ID Proof number check'
  );

  // Write patched content
  fs.writeFileSync(targetPath, content, 'utf8');
  console.log(`Saved ${targetPath} with ${replacements} replacements applied.\n`);
}

// Patch both bundles
patchFile(bundlePath);
patchFile(livePath);

// Bump Cache Buster
const BUMP_OLD = '20261117_remove_service_banner_v84';
const BUMP_NEW = '20261127_create_profile_simplify_v85';

const htmlAndJs = [
  path.join(__dirname, '../application/build/web/index.html'),
  path.join(__dirname, '../application/build/web/flutter_bootstrap.js'),
  path.join(__dirname, '../application/web/index.html'),
  path.join(__dirname, '../application/web/flutter_bootstrap.js')
];

for (const f of htmlAndJs) {
  if (fs.existsSync(f)) {
    let raw = fs.readFileSync(f, 'utf8');
    if (raw.includes(BUMP_OLD)) {
      raw = raw.replaceAll(BUMP_OLD, BUMP_NEW);
      fs.writeFileSync(f, raw, 'utf8');
      console.log(`[PASS] Bumped cache tag ${BUMP_OLD} -> ${BUMP_NEW} in ${f}`);
    } else {
      console.log(`[INFO] Cache tag ${BUMP_OLD} not found in ${f}`);
    }
  }
}

// Update version.json
const verFile = path.join(__dirname, '../application/build/web/version.json');
if (fs.existsSync(verFile)) {
  fs.writeFileSync(verFile, JSON.stringify({
    app_name: 'application',
    version: '1.0.17',
    build_number: '18',
    package_name: 'application'
  }, null, 2), 'utf8');
  console.log('[PASS] Updated version.json to 1.0.17+18');
}

console.log('=== All Profile Simplification Patches Complete ===');
