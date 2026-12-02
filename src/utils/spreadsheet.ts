export type SpreadsheetRow = {
  name: string;
  identityNumber: string;
  lineNumber?: number;
};

export type SpreadsheetParseResult = {
  rows: SpreadsheetRow[];
  skipped: number;
  error: string | null;
};

function splitLine(line: string): string[] {
  if (line.includes('\t')) {
    return line.split('\t');
  }

  if (line.includes(';')) {
    return line.split(';');
  }

  if (line.includes(',')) {
    return line.split(',');
  }

  return line.split(/\s{2,}/);
}

function cleanCell(value: string): string {
  return value.replace(/^"+|"+$/g, '').trim();
}

/**
 * Membaca dua kolom hasil salin dari Excel/Google Sheets, nim lalu nama
 */
export function parseSpreadsheet(text: string): SpreadsheetParseResult {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return { rows: [], skipped: 0, error: 'Belum ada data yang ditempel.' };
  }

  const rows: SpreadsheetRow[] = [];
  let skipped = 0;

  lines.forEach((line, lineIndex) => {
    const cells = splitLine(line).map(cleanCell);
    const identityNumber = cells[0] ?? '';
    const name = cells[1] ?? '';

    const isHeader =
      /^(nim|nip|identity ?number)$/i.test(identityNumber) || /^(nama|name)$/i.test(name);

    if (isHeader) {
      return;
    }

    if (!name && !identityNumber) {
      skipped += 1;
      return;
    }

    rows.push({ name, identityNumber, lineNumber: lineIndex + 1 });
  });

  if (rows.length === 0) {
    return {
      rows: [],
      skipped,
      error: 'Tidak ada baris berisi NIM dan nama yang bisa dibaca.',
    };
  }

  return { rows, skipped, error: null };
}

export const LAB_MEMBER_TEMPLATE =
  'nim\tnama\n24060122140001\tBudi Santoso\n24060122140002\tSiti Aminah';

export type TemplateKind = 'labMember' | 'labGroup';

/**
 * Isi file template yang bisa diunduh lalu bisa diisi di Excel/Sheets */
export function buildTemplateCsv(kind: TemplateKind): string {
  if (kind === 'labGroup') {
    return [
      'mata_kuliah,kelas,nama_lab',
      'DASPRO,A,A1',
      'DASPRO,A,A2',
      'DASPRO,B,B1',
    ].join('\n');
  }

  return ['nim,nama', '24060122140001,Budi Santoso', '24060122140002,Siti Aminah'].join(
    '\n',
  );
}

export function templateFileName(kind: TemplateKind): string {
  return kind === 'labGroup' ? 'template-lab-kelas.csv' : 'template-anggota-lab.csv';
}
