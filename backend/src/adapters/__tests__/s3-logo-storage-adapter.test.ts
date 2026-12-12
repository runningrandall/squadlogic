import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { S3Client } from '@aws-sdk/client-s3';

const mockSend = vi.fn();
const mockGetSignedUrl = vi.fn();
const mockPutObjectCommand = vi.fn((input) => ({ type: 'PutObject', input }));
const mockDeleteObjectCommand = vi.fn((input) => ({ type: 'DeleteObject', input }));

vi.mock('@aws-sdk/client-s3', () => ({
  S3Client: vi.fn(() => ({ send: mockSend })),
  PutObjectCommand: mockPutObjectCommand,
  DeleteObjectCommand: mockDeleteObjectCommand,
}));
vi.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: (...args: unknown[]) => mockGetSignedUrl(...args),
}));

const { S3LogoStorageAdapter } = await import('../s3-logo-storage-adapter.js');

describe('S3LogoStorageAdapter', () => {
  let adapter: InstanceType<typeof S3LogoStorageAdapter>;

  beforeEach(() => {
    vi.clearAllMocks();
    mockSend.mockResolvedValue({});
    mockGetSignedUrl.mockResolvedValue('https://presigned.example.com/upload');
    adapter = new S3LogoStorageAdapter({
      client: { send: mockSend } as unknown as S3Client,
      bucketName: 'test-logos-bucket',
    });
  });

  it('constructs with default S3 client and bucket when options are omitted', async () => {
    const defaultAdapter = new S3LogoStorageAdapter();
    const res = await defaultAdapter.createPresignedUploadUrl({
      key: 'logos/org-1/a.png',
      mimeType: 'image/png',
    });
    expect(res.uploadUrl).toBe('https://presigned.example.com/upload');
    expect(res.key).toBe('logos/org-1/a.png');
  });

  it('generates a presigned upload URL with default and custom expiration', async () => {
    const res = await adapter.createPresignedUploadUrl({
      key: 'logos/org-1/logo.png',
      mimeType: 'image/png',
      expiresInSeconds: 600,
    });

    expect(mockPutObjectCommand).toHaveBeenCalledWith({
      Bucket: 'test-logos-bucket',
      Key: 'logos/org-1/logo.png',
      ContentType: 'image/png',
    });
    expect(mockGetSignedUrl).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ type: 'PutObject' }),
      { expiresIn: 600 },
    );
    expect(res).toEqual({
      uploadUrl: 'https://presigned.example.com/upload',
      logoUrl: 'https://test-logos-bucket.s3.amazonaws.com/logos/org-1/logo.png',
      key: 'logos/org-1/logo.png',
    });
  });

  it('uploads a logo buffer directly to S3', async () => {
    const body = Buffer.from('png-bytes');
    const res = await adapter.uploadLogoDirect({
      key: 'logos/teams/org-1/team-1/crest.png',
      body,
      mimeType: 'image/png',
    });

    expect(mockPutObjectCommand).toHaveBeenCalledWith({
      Bucket: 'test-logos-bucket',
      Key: 'logos/teams/org-1/team-1/crest.png',
      Body: body,
      ContentType: 'image/png',
    });
    expect(mockSend).toHaveBeenCalledOnce();
    expect(res).toEqual({
      logoUrl: 'https://test-logos-bucket.s3.amazonaws.com/logos/teams/org-1/team-1/crest.png',
      key: 'logos/teams/org-1/team-1/crest.png',
    });
  });

  it('deletes an S3 object extracted from a logo URL and ignores S3 errors', async () => {
    await adapter.deleteLogoByUrl('https://test-logos-bucket.s3.amazonaws.com/logos/org-1/abc.png');
    expect(mockDeleteObjectCommand).toHaveBeenCalledWith({
      Bucket: 'test-logos-bucket',
      Key: 'logos/org-1/abc.png',
    });
    expect(mockSend).toHaveBeenCalledOnce();

    mockSend.mockRejectedValueOnce(new Error('S3 unavailable'));
    await expect(
      adapter.deleteLogoByUrl('https://test-logos-bucket.s3.amazonaws.com/logos/org-1/abc.png'),
    ).resolves.toBeUndefined();
  });

  it('skips S3 delete when extracted key is empty', async () => {
    await adapter.deleteLogoByUrl('https://test-logos-bucket.s3.amazonaws.com/');
    expect(mockSend).not.toHaveBeenCalled();
  });
});
