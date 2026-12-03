import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  query,
  setDoc,
  deleteDoc,
  writeBatch,
  where,
  type Unsubscribe,
} from 'firebase/firestore';

import { getFirebaseDb } from '@/services/firebase';
import type { LabGroup, LabMember, LabMemberMove, LabMemberRole } from '@/types';

export type LabMemberCandidate = {
  name: string;
  identityNumber: string;
  lineNumber?: number;
};

export type LabMemberBulkResult = {
  added: number;
  skipped: number;
  errors: string[];
};

type MemberProfile = {
  id: string;
  name: string;
  identityNumber: string;
};

const ROLE_LABEL: Record<LabMemberRole, string> = {
  praktikan: 'praktikan',
  asprak: 'asprak',
};

function normalizeName(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

function normalizeIdentity(value: string): string {
  return value.trim().replace(/\s/g, '').toLocaleUpperCase();
}

function parseLabMember(id: string, data: Record<string, unknown>): LabMember | null {
  if (
    typeof data.labGroupId !== 'string' ||
    typeof data.userId !== 'string' ||
    typeof data.course !== 'string'
  ) {
    return null;
  }

  return {
    id,
    labGroupId: data.labGroupId,
    userId: data.userId,
    course: data.course,
    // tidak punya role dan dianggap praktikan.
    role: data.role === 'asprak' ? 'asprak' : 'praktikan',
    name: typeof data.name === 'string' ? data.name : '',
    identityNumber: typeof data.identityNumber === 'string' ? data.identityNumber : '',
    addedBy: typeof data.addedBy === 'string' ? data.addedBy : undefined,
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : undefined,
  };
}

export function subscribeLabMembers(
  callback: (members: LabMember[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    collection(getFirebaseDb(), 'labMembers'),
    (snapshot) => {
      callback(
        snapshot.docs
          .map((item) => parseLabMember(item.id, item.data()))
          .filter((item): item is LabMember => item !== null),
      );
    },
    (error) => {
      console.warn('Gagal berlangganan anggota lab:', error);
      callback([]);
      onError?.(error);
    },
  );
}

/** Mengikuti daftar keanggotaan lab milik satu pengguna (praktikan/asprak). */
export function subscribeLabMembersForUser(
  userId: string,
  callback: (members: LabMember[]) => void,
  onError?: (error: Error) => void,
  identityNumber?: string,
): Unsubscribe {
  const db = getFirebaseDb();
  let byUid: LabMember[] = [];
  let byNim: LabMember[] = [];

  const emit = () => {
    const merged = new Map<string, LabMember>();
    [...byUid, ...byNim].forEach((member) => merged.set(member.id, member));
    callback([...merged.values()]);
  };

  const unsubUid = onSnapshot(
    query(collection(db, 'labMembers'), where('userId', '==', userId)),
    (snapshot) => {
      byUid = snapshot.docs
        .map((item) => parseLabMember(item.id, item.data()))
        .filter((item): item is LabMember => item !== null);
      emit();
    },
    (error) => {
      console.warn('Gagal berlangganan keanggotaan lab pengguna:', error);
      byUid = [];
      emit();
      onError?.(error);
    },
  );

  const trimmedNim = identityNumber?.trim();
  if (!trimmedNim) {
    return unsubUid;
  }

  const unsubNim = onSnapshot(
    query(collection(db, 'labMembers'), where('identityNumber', '==', trimmedNim)),
    (snapshot) => {
      byNim = snapshot.docs
        .map((item) => parseLabMember(item.id, item.data()))
        .filter((item): item is LabMember => item !== null);
      emit();
    },
    (error) => {
      console.warn('Gagal berlangganan keanggotaan lab berdasarkan NIM:', error);
      byNim = [];
      emit();
    },
  );

  return () => {
    unsubUid();
    unsubNim();
  };
}

async function fetchProfilesByRole(role: LabMemberRole): Promise<MemberProfile[]> {
  const firestoreRole = role === 'asprak' ? 'asisten' : 'praktikan';
  const snapshot = await getDocs(
    query(collection(getFirebaseDb(), 'users'), where('role', '==', firestoreRole)),
  );

  return snapshot.docs.flatMap((item) => {
    const data = item.data();
    if (typeof data.name !== 'string' || typeof data.identityNumber !== 'string') {
      return [];
    }

    return [
      {
        id: item.id,
        name: data.name,
        identityNumber: data.identityNumber,
      },
    ];
  });
}

function findProfileByNim(
  profiles: MemberProfile[],
  identityNumber: string,
): MemberProfile | null {
  const target = normalizeIdentity(identityNumber);
  if (!target) return null;

  return (
    profiles.find((profile) => normalizeIdentity(profile.identityNumber) === target) ??
    null
  );
}

export type PreparedLabMember = {
  userId: string;
  name: string;
  identityNumber: string;
};

/**
 * Mencocokkan daftar nama + NIM ke akun yang sudah terdaftar, sesuai peran.
 */
export async function resolveLabMemberCandidates(
  candidates: LabMemberCandidate[],
  role: LabMemberRole = 'praktikan',
): Promise<{ resolved: PreparedLabMember[]; errors: string[] }> {
  const profiles = await fetchProfilesByRole(role);
  const resolved: PreparedLabMember[] = [];
  const errors: string[] = [];
  const roleLabel = ROLE_LABEL[role];

  candidates.forEach((candidate, index) => {
    const identityNumber = candidate.identityNumber.trim();
    const label = `Baris ${candidate.lineNumber ?? index + 1}`;

    if (!identityNumber) {
      errors.push(`${label}: NIM wajib diisi.`);
      return;
    }

    const profile = findProfileByNim(profiles, identityNumber);

    if (!profile) {
      errors.push(
        `${label}: NIM ${identityNumber} belum punya akun ${roleLabel}.`,
      );
      return;
    }

    if (candidate.name.trim() && normalizeName(candidate.name) !== normalizeName(profile.name)) {
      errors.push(
        `${label}: NIM ${identityNumber} terdaftar atas nama ${profile.name}, bukan ${candidate.name.trim()}.`,
      );
      return;
    }

    resolved.push({
      userId: profile.id,
      name: profile.name,
      identityNumber: profile.identityNumber,
    });
  });

  return { resolved, errors };
}

/**
 * Aturan: satu praktikan hanya boleh mengikuti satu lab pada satu mata kuliah,
 * tetapi boleh mengikuti beberapa mata kuliah berbeda. Asprak mengampu beberapa
 * kelas.
 */
async function findConflicts(
  course: string,
  members: PreparedLabMember[],
  labGroupId: string,
): Promise<Map<string, LabMember>> {
  const snapshot = await getDocs(
    query(collection(getFirebaseDb(), 'labMembers'), where('course', '==', course)),
  );
  const conflicts = new Map<string, LabMember>();

  snapshot.docs.forEach((item) => {
    const member = parseLabMember(item.id, item.data());
    if (!member || member.labGroupId === labGroupId) return;
    if (member.role !== 'praktikan') return;
    if (members.some((candidate) => candidate.userId === member.userId)) {
      conflicts.set(member.userId, member);
    }
  });

  return conflicts;
}

export async function addLabMembersToLab(
  labGroupId: string,
  course: string,
  members: PreparedLabMember[],
  role: LabMemberRole = 'praktikan',
  addedBy?: string,
): Promise<LabMemberBulkResult> {
  if (members.length === 0) {
    return { added: 0, skipped: 0, errors: ['Tidak ada anggota yang dipilih.'] };
  }

  const db = getFirebaseDb();
  const existingSnapshot = await getDocs(
    query(collection(getFirebaseDb(), 'labMembers'), where('labGroupId', '==', labGroupId)),
  );
  const existingUserIds = new Set(
    existingSnapshot.docs
      .map((item) => parseLabMember(item.id, item.data()))
      .filter((member) => member?.role === role)
      .map((member) => member?.userId)
      .filter((value): value is string => typeof value === 'string'),
  );

  const toAdd = members.filter((member) => !existingUserIds.has(member.userId));
  const skipped = members.length - toAdd.length;
  const conflicts =
    role === 'praktikan' ? await findConflicts(course, toAdd, labGroupId) : new Map();
  const errors: string[] = [];

  const finalMembers = toAdd.filter((member) => {
    const conflict = conflicts.get(member.userId);
    if (!conflict) return true;
    errors.push(
      `${member.name} sudah terdaftar di ${conflict.course} kelas lain. ${ROLE_LABEL[role]} hanya boleh mengikuti satu lab per mata kuliah.`,
    );
    return false;
  });

  const now = new Date().toISOString();
  await Promise.all(
    finalMembers.map((member) =>
      setDoc(doc(db, 'labMembers', `${labGroupId}_${member.userId}`), {
        labGroupId,
        userId: member.userId,
        course,
        role,
        name: member.name,
        identityNumber: member.identityNumber,
        addedBy: addedBy ?? null,
        createdAt: now,
      }),
    ),
  );

  return { added: finalMembers.length, skipped, errors };
}

export async function removeLabMember(labGroupId: string, userId: string): Promise<void> {
  await deleteDoc(doc(getFirebaseDb(), 'labMembers', `${labGroupId}_${userId}`));
}

/**
 * Memindahkan anggota ke lab lain dalam mata kuliah yang sama.
 */
export async function moveLabMember(
  member: LabMember,
  origin: LabGroup,
  target: LabGroup,
  movedBy?: string,
): Promise<LabMemberMove> {
  if (member.labGroupId === target.id) {
    throw new Error('Lab tujuan sama dengan lab asal.');
  }

  if (normalizeName(member.course) !== normalizeName(target.course)) {
    throw new Error('Pemindahan hanya boleh dalam mata kuliah yang sama.');
  }

  const db = getFirebaseDb();
  const targetRef = doc(db, 'labMembers', `${target.id}_${member.userId}`);
  const existing = await getDocs(
    query(collection(db, 'labMembers'), where('labGroupId', '==', target.id)),
  );
  const alreadyThere = existing.docs.some((item) => {
    const parsed = parseLabMember(item.id, item.data());
    return parsed?.userId === member.userId && parsed.role === member.role;
  });

  if (alreadyThere) {
    throw new Error(
      `${member.name} sudah terdaftar di ${target.course} kelas ${target.className} · ${target.name}.`,
    );
  }

  const movedAt = new Date().toISOString();
  const record: LabMemberMove = {
    id: `${member.userId}_${target.id}_${Date.now()}`,
    userId: member.userId,
    name: member.name,
    identityNumber: member.identityNumber,
    course: target.course,
    role: member.role,
    fromLabGroupId: member.labGroupId,
    fromLabName: origin.name,
    fromClassName: origin.className,
    toLabGroupId: target.id,
    toLabName: target.name,
    toClassName: target.className,
    movedBy,
    movedAt,
  };

  const batch = writeBatch(db);
  batch.delete(doc(db, 'labMembers', member.id));
  batch.set(targetRef, {
    labGroupId: target.id,
    userId: member.userId,
    course: target.course,
    role: member.role,
    name: member.name,
    identityNumber: member.identityNumber,
    addedBy: movedBy ?? null,
    createdAt: member.createdAt ?? movedAt,
    movedAt,
  });
  batch.set(doc(db, 'labMemberMoves', record.id), record);
  await batch.commit();

  return record;
}

export function subscribeLabMemberMoves(
  callback: (moves: LabMemberMove[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    collection(getFirebaseDb(), 'labMemberMoves'),
    (snapshot) => {
      const moves = snapshot.docs
        .flatMap((item): LabMemberMove[] => {
          const data = item.data();
          if (typeof data.userId !== 'string' || typeof data.movedAt !== 'string') {
            return [];
          }

          return [
            {
              id: item.id,
              userId: data.userId,
              name: typeof data.name === 'string' ? data.name : '',
              identityNumber:
                typeof data.identityNumber === 'string' ? data.identityNumber : '',
              course: typeof data.course === 'string' ? data.course : '',
              role: data.role === 'asprak' ? 'asprak' : 'praktikan',
              fromLabGroupId:
                typeof data.fromLabGroupId === 'string' ? data.fromLabGroupId : '',
              fromLabName: typeof data.fromLabName === 'string' ? data.fromLabName : '',
              fromClassName:
                typeof data.fromClassName === 'string' ? data.fromClassName : '',
              toLabGroupId: typeof data.toLabGroupId === 'string' ? data.toLabGroupId : '',
              toLabName: typeof data.toLabName === 'string' ? data.toLabName : '',
              toClassName: typeof data.toClassName === 'string' ? data.toClassName : '',
              movedBy: typeof data.movedBy === 'string' ? data.movedBy : undefined,
              movedAt: data.movedAt,
            },
          ];
        })
        .sort((a, b) => b.movedAt.localeCompare(a.movedAt));

      callback(moves);
    },
    (error) => {
      console.warn('Gagal berlangganan riwayat pemindahan anggota:', error);
      callback([]);
      onError?.(error);
    },
  );
}
