// Everything that identifies the license scheme lives here. HAK apps keep this file as is.
// Repos outside HAK get a generated brand.js with their own prefixes, domains and issuer key
// (see src/standalone-licensing.js) so nothing is shared with HAK licensing.
export const BRAND=Object.freeze({
 name:'HAK',
 requestPrefix:'HAK4.',
 responsePrefix:'HAKA4.',
 fileFormat:'haksetup-ed25519-v4',
 setupDomain:'hak-setup-v4\n',
 unlockDomain:'hak-unlock-v4\n',
 hkdfInfo:'hak-company-v4',
 deviceDomain:'hak-device-v1\n',
 stateInfo:'hak-local-state-v1',
 vendorFolder:'HAK',
 fileExt:'.haksetup',
 licenseFile:'license.haklic',
 accountFile:'account.hakaccount',
 companyFile:'company.hakcompany',
 pendingFile:'pending.hakreq',
 envPrefix:'HAK_LICENSE',
 cookie:'hak_session',
 // Ed25519 public key (x) of the issuer; HAK = official shared key from config/licensing/HAK-PublicKey.jwk
 issuerX:'aS9Vy_CfraLPjzI_TEcJWjDoccAnhxdN_E54iPQOE_E',
 issuerSha256:'d30874bfa60984599b21222284e9b1a14bcd41146f947771531b99b3cf07b34a'
});
