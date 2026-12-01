// Mac sem conta de desenvolvedor Apple: assinatura "ad-hoc" (sem identidade).
// Sem isso, Macs com chip Apple (M1/M2/M3...) recusam abrir o app dizendo que está "danificado".
// Com conta Apple (CSC_LINK configurado), o electron-builder assina de verdade e isto não roda.
const { execFileSync } = require('child_process');
const path = require('path');

exports.default = async function adhocSign(context) {
  if (context.electronPlatformName !== 'darwin' || process.platform !== 'darwin' || process.env.CSC_LINK) return;
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  console.log(`  • assinatura ad-hoc  ${app}`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
};
