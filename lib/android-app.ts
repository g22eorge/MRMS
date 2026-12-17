import { isCareDomain } from "@/lib/org";

/**
 * The Duukar app on Google Play is the website in an Android wrapper (a
 * Trusted Web Activity). Android opens it full-screen, without a browser bar,
 * only when the site lists the app in /.well-known/assetlinks.json.
 *
 * The package name is fixed for good once the app is first uploaded to Play.
 * The fingerprints are the SHA-256 of the signing certificates: the "App
 * signing key certificate" from Play Console (Test and release > App
 * integrity), and the upload key's for builds installed outside Play. They are
 * public by design.
 */
export const DUUKAR_ANDROID_PACKAGE = "com.duukar.app";

export const DUUKAR_ANDROID_FINGERPRINTS: readonly string[] = [
  // Upload key (~/Duukar-Android/android.keystore, alias "android"), made 2026-12-17.
  // Add Play's app signing key here once the app is in Play Console.
  "4B:6C:75:F5:03:40:D4:D3:21:02:9E:0A:97:DF:21:49:0A:F1:EF:67:26:CA:5E:2C:71:2E:B0:90:AE:D9:38:13",
];

type AssetLink = {
  relation: string[];
  target: { namespace: "android_app"; package_name: string; sha256_cert_fingerprints: string[] };
};

/** What /.well-known/assetlinks.json answers for a host. Care has no app yet. */
export function assetLinksFor(
  host: string | null | undefined,
  fingerprints: readonly string[] = DUUKAR_ANDROID_FINGERPRINTS,
): AssetLink[] {
  if (isCareDomain(host) || fingerprints.length === 0) return [];
  return [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: DUUKAR_ANDROID_PACKAGE,
        sha256_cert_fingerprints: [...fingerprints],
      },
    },
  ];
}
