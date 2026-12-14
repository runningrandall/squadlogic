import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const ANDROID_PACKAGE_NAME = 'io.squadlogic.app';

export function GET() {
  const rawFingerprints = process.env.ANDROID_SHA256_CERT_FINGERPRINTS ?? '';
  const sha256CertFingerprints = rawFingerprints
    .split(',')
    .map((fp) => fp.trim())
    .filter((fp) => fp.length > 0);

  return NextResponse.json(
    [
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: ANDROID_PACKAGE_NAME,
          sha256_cert_fingerprints: sha256CertFingerprints,
        },
      },
    ],
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=3600',
      },
    },
  );
}
