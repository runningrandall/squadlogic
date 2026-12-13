import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { LogoStoragePort, PresignedLogoUpload } from '../ports/logo-storage.js';

const DEFAULT_LOGO_BUCKET = process.env.LOGO_BUCKET_NAME ?? 'squadlogic-team-logos-dev';

/* v8 ignore next 10 */
function createDefaultS3Client(): S3Client {
  return new S3Client(
    process.env.DYNAMODB_ENDPOINT
      ? {
          endpoint: process.env.DYNAMODB_ENDPOINT.replace('8000', '4566'),
          region: 'us-east-1',
          credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
          forcePathStyle: true,
        }
      : {},
  );
}

export class S3LogoStorageAdapter implements LogoStoragePort {
  private readonly client: S3Client;
  private readonly bucketName: string;

  constructor(options?: { client?: S3Client; bucketName?: string }) {
    this.client = options?.client ?? createDefaultS3Client();
    this.bucketName = options?.bucketName ?? DEFAULT_LOGO_BUCKET;
  }

  async createPresignedUploadUrl(params: {
    key: string;
    mimeType: string;
    expiresInSeconds?: number;
  }): Promise<PresignedLogoUpload> {
    const command = new PutObjectCommand({
      Bucket: this.bucketName,
      Key: params.key,
      ContentType: params.mimeType,
    });

    const uploadUrl = await getSignedUrl(this.client, command, {
      expiresIn: params.expiresInSeconds ?? 300,
    });
    const logoUrl = `https://${this.bucketName}.s3.amazonaws.com/${params.key}`;

    return { uploadUrl, logoUrl, key: params.key };
  }

  async uploadLogoDirect(params: {
    key: string;
    body: Buffer;
    mimeType: string;
  }): Promise<{ logoUrl: string; key: string }> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucketName,
        Key: params.key,
        Body: params.body,
        ContentType: params.mimeType,
      }),
    );

    const logoUrl = `https://${this.bucketName}.s3.amazonaws.com/${params.key}`;
    return { logoUrl, key: params.key };
  }

  async deleteLogoByUrl(logoUrl: string): Promise<void> {
    const key = logoUrl.split('.amazonaws.com/').pop();
    if (!key) return;

    await this.client
      .send(new DeleteObjectCommand({ Bucket: this.bucketName, Key: key }))
      .catch(() => {});
  }
}
