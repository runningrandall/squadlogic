export interface PresignedLogoUpload {
  uploadUrl: string;
  logoUrl: string;
  key: string;
}

export interface LogoStoragePort {
  createPresignedUploadUrl(params: {
    key: string;
    mimeType: string;
    expiresInSeconds?: number;
  }): Promise<PresignedLogoUpload>;
  uploadLogoDirect(params: {
    key: string;
    body: Buffer;
    mimeType: string;
  }): Promise<{ logoUrl: string; key: string }>;
  deleteLogoByUrl(logoUrl: string): Promise<void>;
}
