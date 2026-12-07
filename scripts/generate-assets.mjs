/** Export the approved two-device mark, app icons and Play graphics.
 * Source: docs/images/logo1.svg. Renderer: Python 3 + Pillow.
 * Font: docs/brand/Manrope.ttf (SIL OFL; site/assets/manrope-OFL.txt).
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const result = spawnSync('python3', [fileURLToPath(new URL('./generate-brand-assets.py', import.meta.url))], { stdio: 'inherit' });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
