#!/bin/sh
# === CONTEXT ===
# Purpose:     Fetches three.js and Rapier into site/vendor/. Run by hand to update; the result is committed.
# Decisions:   three.js is reduced to the parts named here (about a third of the download). A part used in
#              tray.js but missing below fails in the browser, not here.
#              Rapier 0.21.0 ("compat" = one file with the WebAssembly inside); 0.19.3 has half the
#              size but left 2 of 300 throws of 30 dice unsettled.
# Constraints: needs npm and network. The page itself has no build step.
# === END CONTEXT ===
set -e
here=$(cd "$(dirname "$0")/.." && pwd); tmp=$(mktemp -d); cd "$tmp"
npm init -y >/dev/null
npm i three@0.188.0 @dimforge/rapier3d-compat@0.21.0 esbuild@0.25.0 >/dev/null
cat > three.js <<'JS'
export {
  AmbientLight, BoxGeometry, BufferGeometry, CanvasTexture, Color, DirectionalLight, Float32BufferAttribute,
  Group, HemisphereLight, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PCFShadowMap, PMREMGenerator,
  PerspectiveCamera, PlaneGeometry, Quaternion, Raycaster, RepeatWrapping, RingGeometry, SRGBColorSpace, Scene,
  Vector2, Vector3, WebGLRenderer,
} from 'three';
JS
npx esbuild three.js --bundle --minify --format=esm --legal-comments=inline --outfile="$here/site/vendor/three.js"
cp node_modules/@dimforge/rapier3d-compat/dist/rapier.mjs "$here/site/vendor/rapier.js"
sed -i '/^\/\/# sourceMappingURL/d' "$here/site/vendor/rapier.js"
cp node_modules/three/LICENSE "$here/site/vendor/three.LICENSE.txt"
cp node_modules/@dimforge/rapier3d-compat/LICENSE "$here/site/vendor/rapier.LICENSE.txt"
rm -rf "$tmp"
