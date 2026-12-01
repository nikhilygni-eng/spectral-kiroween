# Kiro IDE install verification (2026-11-16, escanor)

- Source: official metadata at prod.download.desktop.kiro.dev (currentRelease 1.4.178, published 2026-11-13); copy in kiro-release-metadata.json
- Tarball: kiro-ide-1.4.178-stable-linux-x64.tar.gz, 283,404,681 bytes
- SHA-256: e0c2409589c495f2994ce3fd23aafb126a0cc93d149ae713af794fc59495d4e3
- Signer: subject=jurisdictionC=US, jurisdictionST=Delaware, businessCategory=Private Organization, serialNumber=2620453, C=US, ST=Washington, L=Seattle, O=Amazon.com, Inc., OU=AWS Kiro, CN=Amazon.com, Inc.
- Certificate chain (openssl verify): c1.pem: OK
- Signature (openssl dgst -sha256 -verify): Verified OK
- Installed to ~/.local/opt/kiro-1.4.178 (user-level, no sudo); symlink ~/.local/bin/kiro
- kiro --version: 1.4.178 5cce6a055314de3c7ceccf21ba521293b2c4dca9 x64 
