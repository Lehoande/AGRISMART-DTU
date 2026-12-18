import * as FileSystem from 'expo-file-system/legacy';

export type DirectUploadRequest = <T>(
  path: string,
  payload?: object,
  token?: string,
  method?: string,
  timeoutMs?: number,
) => Promise<T>;

type UploadSession = {
  direct_upload: boolean;
  upload_id?: string;
  upload_url?: string;
  mime_type?: string;
};

export async function uploadDirectFile({
  request,
  token,
  signPath,
  context = {},
  uri,
  mimeType,
  size,
}: {
  request: DirectUploadRequest;
  token?: string;
  signPath: string;
  context?: Record<string, unknown>;
  uri: string;
  mimeType: string;
  size: number;
}): Promise<{ upload_id: string; mime_type: string; size: number } | null> {
  const session = await request<UploadSession>(signPath, {
    ...context, mime_type: mimeType, size,
  }, token);
  if (!session.direct_upload) return null;
  if (!session.upload_url || !session.upload_id || !session.mime_type) {
    throw new Error('Máy chủ không cấp được phiên tải tệp.');
  }
  const result = await FileSystem.uploadAsync(session.upload_url, uri, {
    httpMethod: 'PUT',
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    headers: { 'Content-Type': session.mime_type },
  });
  if (result.status < 200 || result.status >= 300) {
    throw new Error('Không tải được tệp lên kho lưu trữ. Vui lòng thử lại.');
  }
  return { upload_id: session.upload_id, mime_type: session.mime_type, size };
}
