import { Platform } from 'react-native';

export type TemplateDownloadResult = 'downloaded' | 'shared' | 'unavailable';

const CSV_MIME_TYPE = 'text/csv';

function downloadOnWeb(fileName: string, content: string): void {
  const blob = new Blob([content], { type: `${CSV_MIME_TYPE};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');

  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

/**
 * Menyediakan file template untuk pengguna
 */
export async function downloadTemplate(
  fileName: string,
  content: string,
): Promise<TemplateDownloadResult> {
  if (Platform.OS === 'web') {
    downloadOnWeb(fileName, content);
    return 'downloaded';
  }

  const Sharing = await import('expo-sharing');
  const { File, Paths } = await import('expo-file-system');

  if (!(await Sharing.isAvailableAsync())) {
    return 'unavailable';
  }

  const file = new File(Paths.cache, fileName);

  if (file.exists) {
    file.delete();
  }

  file.create();
  await file.write(content);

  await Sharing.shareAsync(file.uri, {
    mimeType: CSV_MIME_TYPE,
    dialogTitle: 'Simpan template',
    UTI: 'public.comma-separated-values-text',
  });

  return 'shared';
}
