export type Role = 'praktikan' | 'asisten' | 'aslab';

export type User = {
  id: string;
  name: string;
  email?: string;
  role: Role;
  identityNumber: string;
  program: string;
};

export type Schedule = {
  id: string;
  classId?: string;
  labGroupId?: string;
  praktikum: string;
  kelas: string;
  ruang: string;
  laboratoryId?: string;
  date: string;
  startTime: string;
  endTime: string;
  assistantId: string;
  status?: 'scheduled' | 'rescheduled' | 'cancelled';
  seriesId?: string;
  seriesActive?: boolean;
  seriesIndex?: number;
  seriesCount?: number;
  originalScheduleId?: string;
  replacementScheduleId?: string;
};

export type SessionStatus = 'scheduled' | 'open' | 'closed';

export type Session = {
  id: string;
  scheduleId: string;
  status: SessionStatus;
  openedAt: string | null;
  closedAt: string | null;
};

export type AttendanceRecord = {
  id: string;
  sessionId: string;
  userId: string;
  status: 'present' | 'absent' | 'excused';
  checkedInAt: string | null;
  excusedAt: string | null;
  permissionRequestId: string | null;
  manualReason?: 'izin' | 'sakit' | null;
  manualBy?: string | null;
  manualAt?: string | null;
  punctuality?: 'on-time' | 'late' | null;
};

export type PermissionRequestStatus = 'pending' | 'approved' | 'rejected';

export type ReasonAssessmentLabel = 'negatif' | 'netral' | 'positif';

export type PermissionAiPrediction = {
  label: ReasonAssessmentLabel | null;
  status:
    | 'predicted'
    | 'unknown_vocabulary'
    | 'empty_input'
    | 'error';
  experimental: boolean;
  scoreType: 'none' | 'decision_margin' | 'log_score';
  modelVersion: 'edom-sentiment-v1' | 'permission-reason-v1';
};

export type PermissionDecision = 'approved' | 'rejected';

export type PermissionRequest = {
  id: string;
  sessionId: string;
  userId: string;
  userName: string;
  reason: string;
  aiPrediction: PermissionAiPrediction | null;
  status: PermissionRequestStatus;
  submittedAt: string | null;
  decisionBy: string | null;
  decisionAt: string | null;
};

export type CheckInFailureReason =
  | 'unknown-session'
  | 'not-open'
  | 'outside-window'
  | 'excused'
  | 'already-checked-in'
  | 'unauthorized'
  | 'invalid-role'
  | 'invalid-qr'
  | 'outside-radius'
  | 'location-unavailable'
  | 'location-inaccurate'
  | 'laboratory-unconfigured';

export type Coordinates = { latitude: number; longitude: number };

export type CheckInLocation = Coordinates & { accuracy: number };

export type LaboratoryLocation = Coordinates & {
  id: string;
  name: string;
  radius: number;
};

export type Laboratory = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  radius: number;
  description?: string;
  createdAt?: string;
  updatedAt?: string;
};

/** Mata kuliah yang dapat dipilih Aslab saat membuat lab kelas. */
export type Course = {
  id: string;
  name: string;
  /** Jumlah pertemuan praktikum standar untuk mata kuliah ini. */
  meetingCount?: number;
  createdAt?: string;
};

/**
 * Laboratorium di dalam sebuah kelas.
 * Radius presensi mengikuti ruang laboratorium pada jadwal praktikum.
 */
export type LabGroup = {
  id: string;
  course: string;
  className: string;
  name: string;
  description?: string;
  /** Batas toleransi keterlambatan presensi dalam menit (SRS-33). */
  gracePeriodMinutes?: number;
  createdAt?: string;
  updatedAt?: string;
};

/**
 * Peran anggota lab
 */
export type LabMemberRole = 'praktikan' | 'asprak';

/**
 * Praktikan/asprak yang menjadi anggota lab kelas.
 */
export type LabMember = {
  id: string;
  labGroupId: string;
  userId: string;
  course: string;
  role: LabMemberRole;
  name: string;
  identityNumber: string;
  addedBy?: string;
  createdAt?: string;
};

/** Status satu baris hasil bulk insert*/
export type BulkImportRowStatus = 'pending' | 'accepted' | 'denied' | 'incomplete';

/**
 * Satu baris hasil tempelan Excel pada proses bulk insert. Baris disimpan dulu
 * sebagai daftar menunggu, Aslab memutuskan per baris: terima, tolak, atau
 * lengkapi data yang masih kosong.
 */
export type BulkImportRow = {
  id: string;
  importId: string;
  lineNumber: number;
  name: string;
  identityNumber: string;
  userId: string | null;
  status: BulkImportRowStatus;
  errors: string[];
  reviewedBy?: string;
  reviewedAt?: string;
};

/** Satu sesi bulk insert untuk sebuah lab kelas. */
export type BulkImport = {
  id: string;
  course: string;
  labGroupId: string;
  labName: string;
  className: string;
  kind: LabMemberRole;
  createdBy?: string;
  createdAt?: string;
  rowCount: number;
};

/** Catatan pemindahan anggota antar lab dalam satu mata kuliah*/
export type LabMemberMove = {
  id: string;
  userId: string;
  name: string;
  identityNumber: string;
  course: string;
  role: LabMemberRole;
  fromLabGroupId: string;
  fromLabName: string;
  fromClassName: string;
  toLabGroupId: string;
  toLabName: string;
  toClassName: string;
  movedBy?: string;
  movedAt: string;
};

/**
 * Tagihan denda praktikum.
 */
export type FineStatus = 'unpaid' | 'pending' | 'paid' | 'failed';

export type Fine = {
  id: string;
  userId: string;
  userName?: string;
  sessionId?: string;
  labId?: string;
  labName?: string;
  course?: string;
  className?: string;
  amount: number;
  status: FineStatus;
  createdAt?: string;
  paidAt?: string | null;
};

/** Transaksi pembayaran.*/
export type PaymentStatus = 'pending' | 'success' | 'failed';

export type Payment = {
  id: string;
  fineId: string;
  userId: string;
  amount: number;
  status: PaymentStatus;
  createdAt?: string;
  paidAt?: string | null;
};

export type CheckInResult =
  | { ok: true; record: AttendanceRecord }
  | { ok: false; reason: CheckInFailureReason };

export type LateFine = {
  attendanceId: string;
  sessionId?: string;
  amount: number;
  status: 'unpaid' | 'paid' | 'waived';
  paymentStatus?: PaymentStatus | null;
  createdAt?: string | null;
};

export type PaymentTransaction = {
  id: string;
  attendanceId: string;
  sessionId: string;
  amount: number;
  status: PaymentStatus;
  billCreatedAt: string | null;
  createdAt: string | null;
  transactionTime: string | null;
  paymentType: string | null;
};
